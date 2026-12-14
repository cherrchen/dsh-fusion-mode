/**
 * Generic `node-command` L2 collection lane.
 *
 * The legacy scenario lanes know one packed driver each. Engineering scripts
 * (build, pack, smoke, compat, docs, hooks, release) are ordinary Node entry
 * points, so the lane contract is descriptor-driven instead:
 *
 *   <layer-dir>/lane.json   the lane descriptor (or `--descriptor <path>`)
 *   <layer-dir>/raw/        raw V8 reports written by Node (NODE_V8_COVERAGE)
 *   <layer-dir>/runtime/    pids.json, plus any driver-owned evidence
 *   <layer-dir>/coverage-final.json, execution.log, layer-manifest.json
 *
 * Two execution modes exist and both admit only the launcher's DIRECT child
 * Node processes:
 *
 *   - `driver`: a trusted in-scope Node driver is spawned under
 *     NODE_V8_COVERAGE with COVERAGE_LANE_EVIDENCE pointing at `runtime/`; it
 *     spawns the target commands itself and writes `runtime/pids.json`, which
 *     records every direct child (name, pid, argv, exit). The driver's own raw
 *     report is admitted as well, because the driver is engineering source.
 *   - `commands`: without a driver the collector is the launcher and spawns
 *     each declared command in turn.
 *
 * Admission rules:
 *   - a declared source that is not in the repository coverage scope is
 *     refused (the descriptor cannot widen the denominator);
 *   - raw reports are mapped only for declared sources; every declared source
 *     appears under its own repository path through the pinned AST provider;
 *   - a declared source that the provider cannot map, or whose V8 snapshot has
 *     no function ranges, is refused;
 *   - raw reports for descendant processes are never admitted (they are
 *     recorded as `unadmitted` diagnostics; `rejectUnrecorded` makes their
 *     presence fatal for lanes that prove a single process level);
 *   - a recorded direct child without a raw report is refused unless the
 *     descriptor/driver records an explicit `noRawReason`;
 *   - `requiredSources` must have at least one positive statement hit, so a
 *     lane can prove a specific script really ran.
 *
 * The lane manifest records the descriptor digest, every command with its pid
 * and exit code, the raw report digests and the coverage digest; `admitLayer`
 * re-derives all of it before any count is merged.
 *
 * Descriptor schema (schemaVersion 1):
 * {
 *   "schemaVersion": 1,
 *   "name": "build",                    // stable lane token; refuses "vitest"
 *   "description": "...",               // optional
 *   "driver": "scripts/coverage/lanes/build-driver.mjs",   // optional
 *   "commands": [                        // required without a driver; with a
 *     {                                // driver these declare expectations
 *       "name": "build",               // unique token
 *       "argv": ["node", "scripts/build.mjs", "--check"],
 *       "cwd": ".",                    // repo-relative, optional
 *       "env": { "KEY": "VALUE" },     // optional; NODE_V8_COVERAGE/NODE_OPTIONS reserved
 *       "timeoutMs": 600000,           // optional
 *       "expectExit": 0                // optional, default 0
 *     }
 *   ],
 *   "cwd": ".", "env": {}, "timeoutMs": 600000, "expectExit": 0,  // lane defaults
 *   "admittedFiles": ["scripts/build.mjs"],  // repo-relative, must be in scope
 *   "roots": ["scripts/build/"],             // scope files under the prefix
 *   "requiredSources": ["scripts/build.mjs"],// subset of admitted sources
 *   "rejectUnrecorded": false                 // refuse raw reports from unrecorded pids
 * }
 *
 * `pids.json` schema (written by the driver, or by the collector in direct
 * mode): {schemaVersion: 1, lane: "<name>", children: [recorded command]}
 * where one recorded command is
 * {name, pid, argv, cwd, exitCode, signal, durationMs?, noRawReason?}.
 *
 * @module scripts/coverage/layers/node-command
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { normalizeLayerReport, withCoverageProvider } from '../canonical-registry.mjs'
import { findSourceMappingUrl } from './script-source.mjs'
import { RAW_DIRECTORY, fileDigest, rawDocuments, readJson, writeJson } from './v8-raw.mjs'

/** Layer name recorded on every node-command manifest. */
export const NODE_COMMAND_LAYER = 'node-command'

/** Collector contract recorded on every node-command manifest. */
export const NODE_COMMAND_CONTRACT = 'node-v8/direct-command/v1'

/** Descriptor file name inside a layer directory. */
export const LANE_DESCRIPTOR_FILE = 'lane.json'

/** Descriptor schema version understood by this collector. */
export const LANE_DESCRIPTOR_VERSION = 1

/** Driver-written process record file, relative to the layer directory. */
export const LANE_PID_FILE = 'runtime/pids.json'

/** Runtime evidence directory inside a layer directory. */
export const LANE_RUNTIME_DIRECTORY = 'runtime'

/** Human-readable execution log of the lane. */
export const LANE_EXECUTION_LOG = 'execution.log'

/** Layer manifest file name. */
export const LANE_MANIFEST = 'layer-manifest.json'

/** Default command timeout when the descriptor declares none. */
export const DEFAULT_TIMEOUT_MS = 600_000

/** Lane names reserved by the sealed single-run contract. */
const RESERVED_LANE_NAMES = ['vitest']

/** Environment variables the collector owns and a descriptor may never set. */
const RESERVED_ENVIRONMENT = ['NODE_V8_COVERAGE', 'NODE_OPTIONS', 'COVERAGE_LANE_EVIDENCE']

/** Stable lane/command token. */
const LANE_TOKEN = /^[a-z0-9][a-z0-9._-]*$/

/** Whether one value is a plain object. */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Convert backslashes so one descriptor is portable across platforms. */
function toPosix(value) {
  return String(value).split('\\').join('/')
}

/**
 * Normalize one repository-relative lane path.
 *
 * Absolute paths, drive letters and traversal are refused: a descriptor may
 * only name files of the checkout that produced it.
 * @param value - declared path.
 * @param field - descriptor field name for the error message.
 * @returns the normalized posix path.
 */
export function repoRelativeLanePath(value, field) {
  if (typeof value !== 'string' || value.length === 0) throw new Error('lane descriptor ' + field + ' must be a non-empty string')
  const path = toPosix(value)
  if (isAbsolute(value) || /^[A-Za-z]:\//.test(path) || path.startsWith('/')) throw new Error('lane descriptor ' + field + ' must be repository-relative: ' + value)
  if (path.split('/').includes('..')) throw new Error('lane descriptor ' + field + ' must not traverse: ' + value)
  const normalized = path.split('/').filter(segment => segment !== '' && segment !== '.').join('/')
  if (normalized.length === 0) throw new Error('lane descriptor ' + field + ' names no file: ' + value)
  return normalized
}

/**
 * Normalize a lane working directory.
 *
 * `.` is the repository root, which is also the implicit default; any other
 * value follows the repository-relative rules. Without this, an explicit
 * `cwd: "."` would normalize to the empty path and be refused even though it
 * is exactly the documented default.
 * @param value - declared cwd.
 * @param field - descriptor field name for the error message.
 * @returns the normalized cwd (`.` for the repository root).
 */
function laneCwd(value, field) {
  if (typeof value !== 'string') throw new Error('lane descriptor ' + field + ' must be a non-empty string')
  const path = toPosix(value)
  if (path === '' || path === '.' || path === './') return '.'
  return repoRelativeLanePath(value, field)
}

/** Validate one environment block and refuse collector-owned variables. */
function validateEnvironment(env, field) {
  if (env === undefined) return {}
  if (!isPlainObject(env)) throw new Error('lane descriptor ' + field + ' must be an object')
  const result = {}
  for (const [name, value] of Object.entries(env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error('lane descriptor ' + field + ' has an invalid variable name: ' + name)
    if (typeof value !== 'string') throw new Error('lane descriptor ' + field + '.' + name + ' must be a string')
    if (RESERVED_ENVIRONMENT.includes(name)) throw new Error('lane descriptor ' + field + ' may not override ' + name)
    result[name] = value
  }
  return result
}

/** Validate a positive integer field. */
function positiveInteger(value, field, fallback) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value <= 0) throw new Error('lane descriptor ' + field + ' must be a positive integer')
  return value
}

/** Validate an integer exit expectation. */
function exitExpectation(value, field, fallback) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value)) throw new Error('lane descriptor ' + field + ' must be an integer exit code')
  return value
}

/** Whether one argv[0] is a Node launcher the collector can run under V8 coverage. */
function nodeLauncher(value) {
  const base = posix.basename(toPosix(value)).toLowerCase()
  return base === 'node' || base === 'node.exe' || base === 'nodejs' || base === 'nodejs.exe'
}

/**
 * Normalize one declared command.
 * @param entry - declared command object.
 * @param index - position in the descriptor.
 * @param defaults - lane-level cwd/env/timeout/expectExit.
 * @returns the normalized command.
 */
export function normalizeLaneCommand(entry, index, defaults = {}) {
  if (!isPlainObject(entry)) throw new Error('lane descriptor commands[' + String(index) + '] must be an object')
  const name = entry.name
  if (typeof name !== 'string' || !LANE_TOKEN.test(name)) throw new Error('lane descriptor commands[' + String(index) + '].name must be a stable token')
  const argv = entry.argv
  if (!Array.isArray(argv) || argv.length === 0) throw new Error('lane descriptor command ' + name + ' needs a non-empty argv array')
  for (const argument of argv) {
    if (typeof argument !== 'string' || argument.length === 0) throw new Error('lane descriptor command ' + name + ' has a non-string argv element')
  }
  if (!nodeLauncher(argv[0])) throw new Error('lane descriptor command ' + name + ' must run a Node launcher under NODE_V8_COVERAGE, found ' + argv[0])
  return {
    name,
    argv: [...argv],
    cwd: entry.cwd === undefined ? (defaults.cwd ?? '.') : laneCwd(entry.cwd, 'commands[' + String(index) + '].cwd'),
    env: validateEnvironment(entry.env, 'commands[' + String(index) + '].env'),
    timeoutMs: positiveInteger(entry.timeoutMs, 'commands[' + String(index) + '].timeoutMs', defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    expectExit: exitExpectation(entry.expectExit, 'commands[' + String(index) + '].expectExit', defaults.expectExit ?? 0),
  }
}

/**
 * Validate one lane descriptor into its normalized form.
 *
 * Validation deliberately happens before any process is spawned, so a
 * descriptor that cannot be admitted never produces a half-collected layer.
 * @param descriptor - parsed descriptor JSON.
 * @param options - validation inputs.
 * @param options.source - descriptor origin for error messages.
 * @returns the normalized descriptor.
 */
export function validateLaneDescriptor(descriptor, { source = LANE_DESCRIPTOR_FILE } = {}) {
  const refuse = detail => {
    throw new Error('lane descriptor refused (' + source + '): ' + detail)
  }
  if (!isPlainObject(descriptor)) refuse('the descriptor must be an object')
  if (descriptor.schemaVersion !== LANE_DESCRIPTOR_VERSION) refuse('schemaVersion must be ' + String(LANE_DESCRIPTOR_VERSION))
  if (typeof descriptor.name !== 'string' || !LANE_TOKEN.test(descriptor.name)) refuse('name must be a stable lane token')
  if (RESERVED_LANE_NAMES.includes(descriptor.name)) refuse('the lane name ' + descriptor.name + ' is reserved by the sealed run contract')
  const cwd = descriptor.cwd === undefined ? '.' : laneCwd(descriptor.cwd, 'cwd')
  const env = validateEnvironment(descriptor.env, 'env')
  const timeoutMs = positiveInteger(descriptor.timeoutMs, 'timeoutMs', DEFAULT_TIMEOUT_MS)
  const expectExit = exitExpectation(descriptor.expectExit, 'expectExit', 0)
  const defaults = { cwd, env, timeoutMs, expectExit }
  const declared = descriptor.commands ?? (descriptor.command === undefined ? [] : [{ name: descriptor.name, argv: descriptor.command }])
  if (!Array.isArray(declared)) refuse('commands must be an array')
  const commands = declared.map((entry, index) => normalizeLaneCommand(entry, index, defaults))
  const names = new Set()
  for (const command of commands) {
    if (names.has(command.name)) refuse('duplicate command name ' + command.name)
    names.add(command.name)
  }
  const driver = descriptor.driver === undefined ? null : repoRelativeLanePath(descriptor.driver, 'driver')
  if (driver === null && commands.length === 0) refuse('a lane needs a driver, a command or a commands list')
  const admittedFiles = Array.isArray(descriptor.admittedFiles) ? descriptor.admittedFiles.map(file => repoRelativeLanePath(file, 'admittedFiles')) : []
  if (descriptor.admittedFiles !== undefined && !Array.isArray(descriptor.admittedFiles)) refuse('admittedFiles must be an array')
  const roots = Array.isArray(descriptor.roots) ? descriptor.roots.map(root => repoRelativeLanePath(root, 'roots')) : []
  if (descriptor.roots !== undefined && !Array.isArray(descriptor.roots)) refuse('roots must be an array')
  const requiredSources = Array.isArray(descriptor.requiredSources) ? descriptor.requiredSources.map(file => repoRelativeLanePath(file, 'requiredSources')) : []
  if (descriptor.requiredSources !== undefined && !Array.isArray(descriptor.requiredSources)) refuse('requiredSources must be an array')
  if (descriptor.rejectUnrecorded !== undefined && typeof descriptor.rejectUnrecorded !== 'boolean') refuse('rejectUnrecorded must be boolean')
  if (descriptor.description !== undefined && typeof descriptor.description !== 'string') refuse('description must be a string')
  return {
    schemaVersion: LANE_DESCRIPTOR_VERSION,
    name: descriptor.name,
    description: descriptor.description ?? '',
    driver,
    commands,
    cwd,
    env,
    timeoutMs,
    expectExit,
    admittedFiles: [...new Set(admittedFiles)].sort(),
    roots: [...new Set(roots)].sort(),
    requiredSources: [...new Set(requiredSources)].sort(),
    rejectUnrecorded: descriptor.rejectUnrecorded === true,
  }
}

/**
 * Expand the declared sources against the repository coverage scope.
 *
 * A descriptor may not widen the denominator: every admitted file must already
 * be in the scope, and a root that matches nothing is a declaration error, not
 * an empty lane.
 * @param descriptor - normalized descriptor.
 * @param options - expansion inputs.
 * @param options.repoRoot - repository root.
 * @param options.files - in-scope repository-relative files.
 * @returns the sorted admitted files and required sources.
 */
export function expandLaneSources(descriptor, { repoRoot, files }) {
  const scope = new Set(files)
  const admitted = new Set()
  if (descriptor.driver !== null && !scope.has(descriptor.driver)) {
    throw new Error('lane driver is not in the coverage scope: ' + descriptor.driver)
  }
  for (const file of descriptor.admittedFiles) {
    if (!scope.has(file)) throw new Error('lane descriptor admits a file outside the coverage scope: ' + file)
    if (!existsSync(join(repoRoot, file))) throw new Error('lane descriptor admits a missing file: ' + file)
    admitted.add(file)
  }
  for (const root of descriptor.roots) {
    const matches = files.filter(file => file === root || file.startsWith(root + '/'))
    if (matches.length === 0) throw new Error('lane descriptor root admits no scope file: ' + root)
    for (const file of matches) admitted.add(file)
  }
  if (admitted.size === 0) throw new Error('lane descriptor declares no admitted sources')
  for (const source of descriptor.requiredSources) {
    if (!admitted.has(source)) throw new Error('required source is not admitted: ' + source)
  }
  return { admittedFiles: [...admitted].sort(), requiredSources: [...descriptor.requiredSources].sort() }
}

/**
 * Validate one recorded direct child written by a driver (or the collector).
 * @param record - recorded command.
 * @param index - position in the record list.
 * @returns the normalized record.
 */
export function normalizeCommandRecord(record, index) {
  const field = 'children[' + String(index) + ']'
  if (!isPlainObject(record)) throw new Error('pids.json ' + field + ' must be an object')
  if (typeof record.name !== 'string' || !LANE_TOKEN.test(record.name)) throw new Error('pids.json ' + field + '.name must be a stable token')
  if (!Number.isInteger(record.pid) || record.pid <= 0) throw new Error('pids.json ' + field + '.pid must be a positive integer')
  if (!Array.isArray(record.argv) || record.argv.some(argument => typeof argument !== 'string')) throw new Error('pids.json ' + field + '.argv must be a string array')
  if (!Number.isInteger(record.exitCode)) throw new Error('pids.json ' + field + '.exitCode must be an integer')
  if (record.signal !== null && typeof record.signal !== 'string') throw new Error('pids.json ' + field + '.signal must be null or a string')
  if (record.noRawReason !== undefined && record.noRawReason !== null && (typeof record.noRawReason !== 'string' || record.noRawReason.length === 0)) throw new Error('pids.json ' + field + '.noRawReason must be a non-empty string')
  return {
    name: record.name,
    pid: record.pid,
    argv: [...record.argv],
    cwd: record.cwd === undefined ? null : String(record.cwd),
    exitCode: record.exitCode,
    signal: record.signal,
    durationMs: Number.isInteger(record.durationMs) ? record.durationMs : null,
    expectedExit: Number.isInteger(record.expectedExit) ? record.expectedExit : null,
    noRawReason: record.noRawReason ?? null,
  }
}

/**
 * Read and validate the driver-written process record file.
 * @param options - read inputs.
 * @param options.directory - layer directory.
 * @param options.lane - expected lane name.
 * @returns the validated child records.
 */
export function readPidRecords({ directory, lane }) {
  const path = join(directory, LANE_PID_FILE)
  if (!existsSync(path)) throw new Error('the lane driver did not write ' + LANE_PID_FILE)
  let document
  try {
    document = readJson(path)
  } catch (error) {
    throw new Error('cannot read ' + LANE_PID_FILE + ': ' + String(error))
  }
  if (!isPlainObject(document) || document.schemaVersion !== 1) throw new Error(LANE_PID_FILE + ' has an unsupported schema')
  if (document.lane !== lane) throw new Error(LANE_PID_FILE + ' belongs to lane ' + String(document.lane) + ', not ' + lane)
  if (!Array.isArray(document.children) || document.children.length === 0) throw new Error(LANE_PID_FILE + ' records no direct child')
  const records = document.children.map((record, index) => normalizeCommandRecord(record, index))
  const pids = new Set()
  const names = new Set()
  for (const record of records) {
    if (pids.has(record.pid)) throw new Error(LANE_PID_FILE + ' records pid ' + record.pid + ' twice')
    if (names.has(record.name)) throw new Error(LANE_PID_FILE + ' records command ' + record.name + ' twice')
    pids.add(record.pid)
    names.add(record.name)
  }
  return records
}

/**
 * Split raw reports into admitted direct-child evidence and unadmitted
 * descendant diagnostics, refusing an incomplete child record.
 * @param options - admission inputs.
 * @param options.directory - layer directory.
 * @param options.recorded - every recorded direct process (driver and children).
 * @param options.rejectUnrecorded - refuse raw reports whose pid was not recorded.
 * @returns the raw inventory, the admitted reports and the unadmitted ones.
 */
export function admitRawDocuments({ directory, recorded, rejectUnrecorded = false }) {
  const raw = rawDocuments(directory)
  const byPid = new Map(recorded.map(record => [record.pid, record]))
  const admitted = []
  const unadmitted = []
  for (const document of raw) {
    if (byPid.has(document.pid)) admitted.push(document)
    else unadmitted.push(document)
  }
  if (rejectUnrecorded && unadmitted.length > 0) {
    throw new Error('raw V8 report from an unrecorded pid: ' + unadmitted.map(document => document.pid).join(', '))
  }
  for (const record of recorded) {
    const owned = admitted.filter(document => document.pid === record.pid)
    if (owned.length > 1) throw new Error('multiple raw V8 reports for recorded pid ' + record.pid)
    if (owned.length === 0 && (record.noRawReason === null || record.noRawReason === undefined)) {
      throw new Error('recorded command produced no raw V8 report: ' + record.name + ' pid=' + record.pid)
    }
    if (owned.length > 0 && record.noRawReason !== null && record.noRawReason !== undefined) {
      throw new Error('recorded command declares no raw V8 report but produced one: ' + record.name)
    }
  }
  if (admitted.length === 0) throw new Error('no direct child V8 report was admitted')
  return { raw, admitted, unadmitted }
}

/** Stable representation of one provider map for cross-process comparison. */
function canonicalMap(map) {
  if (!isPlainObject(map)) return 'null'
  return JSON.stringify(Object.keys(map).sort().map(key => [key, map[key]]))
}

/**
 * Combine the same file's counts from two admitted direct processes.
 *
 * Provider numbering is a pure function of source content, so the maps must be
 * identical; counts combine by maximum, which is the same rule the canonical
 * registry merge uses.
 * @param file - repository-relative file.
 * @param left - first entry.
 * @param right - second entry.
 * @returns the combined entry.
 */
export function combineCommandEntries(file, left, right) {
  for (const field of ['statementMap', 'fnMap', 'branchMap']) {
    if (canonicalMap(left[field]) !== canonicalMap(right[field])) throw new Error('inconsistent provider maps across admitted processes: ' + file + ' ' + field)
  }
  const combined = { ...left, s: { ...left.s }, f: { ...left.f }, b: {} }
  for (const [id, value] of Object.entries(left.b ?? {})) {
    combined.b[id] = [...value].map((count, index) => Math.max(count, right.b?.[id]?.[index] ?? 0))
  }
  for (const [id, value] of Object.entries(right.s ?? {})) combined.s[id] = Math.max(combined.s[id] ?? 0, value)
  for (const [id, value] of Object.entries(right.f ?? {})) combined.f[id] = Math.max(combined.f[id] ?? 0, value)
  return combined
}

/**
 * Merge per-process coverages into one layer coverage.
 * @param reports - `{coverage}` objects returned by `convertDirectCommandReport`.
 * @returns coverage keyed by repository-relative file.
 */
export function mergeCommandReports(reports) {
  const merged = {}
  for (const report of reports) {
    for (const [file, entry] of Object.entries(report.coverage)) {
      merged[file] = merged[file] === undefined ? entry : combineCommandEntries(file, merged[file], entry)
    }
  }
  return merged
}

/**
 * Assert that every required source has at least one positive statement count.
 * @param options - assertion inputs.
 * @param options.coverage - merged layer coverage.
 * @param options.requiredSources - declared required sources.
 */
export function assertRequiredSources({ coverage, requiredSources }) {
  for (const file of requiredSources) {
    const entry = coverage[file]
    if (entry === undefined || !Object.values(entry.s ?? {}).some(count => count > 0)) {
      throw new Error('required source has no positive hit: ' + file)
    }
  }
}

/**
 * Map one raw V8 snapshot onto the declared sources.
 *
 * Only declared files are converted; other in-scope files are recorded as
 * ignored (they executed but belong to another lane), and files outside the
 * repository scope are not evidence for this lane. A declared file that the
 * provider cannot map, that carries a source map (generated code is not source
 * coverage) or that produced no function ranges is refused.
 *
 * @param options - conversion inputs.
 * @param options.directory - layer directory.
 * @param options.raw - admitted raw report `{name}`.
 * @param options.files - in-scope repository-relative files.
 * @param options.admittedFiles - declared files of this lane.
 * @param options.repoRoot - repository root.
 * @param options.platform - producing platform.
 * @returns the mapped coverage and the in-scope files that were not admitted.
 */
export async function convertDirectCommandReport({ directory, raw, files, admittedFiles, repoRoot, root = repoRoot, platform = process.platform }, useProvider = withCoverageProvider) {
  const document = readJson(join(directory, RAW_DIRECTORY, raw.name))
  if (!Array.isArray(document.result)) throw new Error('raw V8 report has no result array: ' + raw.name)
  const fold = (value) => platform === 'win32' ? value.toLowerCase() : value
  const rootPath = root.replaceAll('\\', '/').replace(/\/$/, '')
  const declared = new Map(admittedFiles.map(file => [fold(file), file]))
  const scope = new Set(files.map(file => fold(file)))
  return useProvider(repoRoot, async (provider) => {
    const coverage = {}
    const ignored = new Set()
    for (const script of document.result) {
      if (typeof script.url !== 'string' || !script.url.startsWith('file:')) continue
      const url = new URL(script.url)
      if (url.host || url.search || url.hash) throw new Error('raw V8 report carries an unrecognized file URL: ' + script.url)
      let absolute = decodeURIComponent(url.pathname)
      if (platform === 'win32') absolute = absolute.replace(/^\/(?=[A-Za-z]:\/)/, '')
      if (!fold(absolute).startsWith(fold(rootPath + '/'))) throw new Error('raw V8 report contains a script outside the recorded checkout: ' + script.url)
      const file = absolute.slice(rootPath.length + 1)
      const declaredFile = declared.get(fold(file))
      if (declaredFile === undefined) {
        if (scope.has(fold(file))) ignored.add(file)
        continue
      }
      if (Object.hasOwn(coverage, declaredFile)) throw new Error('duplicate script in direct V8 snapshot: ' + declaredFile)
      const code = readFileSync(join(repoRoot, declaredFile), 'utf8')
      if (findSourceMappingUrl(code) !== null) throw new Error('admitted node-command source carries a source map: ' + declaredFile)
      if (!Array.isArray(script.functions) || script.functions.length === 0) throw new Error('no function ranges for executed source: ' + declaredFile)
      const mapped = await provider.remapCoverage(pathToFileURL(join(repoRoot, declaredFile)).href, 0, { code }, script.functions)
      const entries = normalizeLayerReport(JSON.parse(JSON.stringify(mapped ?? {})), { files: [declaredFile], root: repoRoot, platform })
      if (!entries.has(declaredFile)) throw new Error('provider did not map admitted source: ' + declaredFile)
      coverage[declaredFile] = entries.get(declaredFile)
    }
    return { coverage, ignored: [...ignored].sort() }
  })
}

/** Spawn one Node process and wait for its close event. */
function runProcess({ executable, argv, cwd, env, stdio, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(executable, argv, { cwd, env, stdio })
    } catch (error) {
      reject(error)
      return
    }
    const started = Date.now()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    once(child, 'close').then(([exitCode, signal]) => {
      clearTimeout(timer)
      resolve({ pid: child.pid, exitCode, signal, timedOut, durationMs: Date.now() - started })
    }, (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/** Describe one executed command for the manifest. */
function commandManifest(command, result) {
  return {
    name: command.name,
    pid: result.pid,
    argv: [...command.argv],
    cwd: command.cwd,
    exitCode: result.exitCode,
    signal: result.signal,
    durationMs: result.durationMs,
    expectedExit: command.expectExit,
    noRawReason: null,
  }
}

/** Refuse a command whose execution did not match its declared expectation. */
function assertExpectation(label, result, expectExit) {
  if (result.timedOut) throw new Error(label + ' timed out after ' + String(result.durationMs) + 'ms')
  if (result.exitCode !== expectExit || result.signal !== null) {
    throw new Error(label + ' failed: exit=' + String(result.exitCode) + ' signal=' + String(result.signal) + ' expected=' + String(expectExit))
  }
}

/**
 * Collect one descriptor-driven node-command lane.
 *
 * @param options - collection inputs.
 * @param options.repoRoot - repository root.
 * @param options.directory - new layer directory (created when absent).
 * @param options.descriptorPath - descriptor path; defaults to `<directory>/lane.json`.
 * @param options.files - in-scope repository-relative files.
 * @param options.target - coverage target identity recorded on the manifest.
 * @returns the layer manifest.
 */
export async function collectNodeCommand({ repoRoot = process.cwd(), directory, descriptorPath = undefined, files, target }) {
  const root = realpathSync(repoRoot)
  const source = descriptorPath === undefined
    ? join(directory, LANE_DESCRIPTOR_FILE)
    : isAbsolute(descriptorPath) ? descriptorPath : join(root, descriptorPath)
  if (!existsSync(source)) throw new Error('no lane descriptor at ' + source)
  const descriptor = validateLaneDescriptor(readJson(source), { source: toPosix(source) })
  const expanded = expandLaneSources(descriptor, { repoRoot: root, files })
  mkdirSync(directory, { recursive: true })
  // The layer directory must be self-contained: an evidence set that cannot
  // restate the lane contract is not verifiable later.
  const layeredDescriptor = join(directory, LANE_DESCRIPTOR_FILE)
  if (!existsSync(layeredDescriptor)) copyFileSync(source, layeredDescriptor)
  else if (realpathSync(source) !== realpathSync(layeredDescriptor)) throw new Error('lane descriptor already exists in the layer directory')
  const descriptorSha256 = fileDigest(layeredDescriptor)
  mkdirSync(join(directory, RAW_DIRECTORY))
  mkdirSync(join(directory, LANE_RUNTIME_DIRECTORY))
  const log = openSync(join(directory, LANE_EXECUTION_LOG), 'wx')
  const environment = {
    ...process.env,
    NODE_OPTIONS: '',
    NODE_V8_COVERAGE: join(directory, RAW_DIRECTORY),
    COVERAGE_LANE_EVIDENCE: join(directory, LANE_RUNTIME_DIRECTORY),
    ...descriptor.env,
  }
  const stdio = ['ignore', log, log]
  try {
    const driverRecord = await runDriver({ root, descriptor, environment, stdio })
    const commands = descriptor.driver === null
      ? (await runCommands({ root, descriptor, environment, stdio })).map((record, index) => normalizeCommandRecord(record, index))
      : readPidRecords({ directory, lane: descriptor.name })
    if (descriptor.driver === null) {
      writeJson(join(directory, LANE_PID_FILE), { schemaVersion: 1, lane: descriptor.name, children: commands })
    }
    const recorded = driverRecord === null ? commands : [driverRecord, ...commands]
    const { raw, admitted, unadmitted } = admitRawDocuments({ directory, recorded, rejectUnrecorded: descriptor.rejectUnrecorded })
    const converted = []
    const ignored = new Set()
    for (const document of admitted) {
      const report = await convertDirectCommandReport({
        directory, raw: document, files, admittedFiles: expanded.admittedFiles, repoRoot: root, platform: process.platform,
      })
      for (const file of report.ignored) ignored.add(file)
      converted.push(report)
    }
    const coverage = mergeCommandReports(converted)
    if (Object.keys(coverage).length === 0) throw new Error('node-command lane mapped no admitted source')
    assertRequiredSources({ coverage, requiredSources: expanded.requiredSources })
    writeJson(join(directory, 'coverage-final.json'), coverage)
    const evidence = {
      'coverage-final.json': fileDigest(join(directory, 'coverage-final.json')),
      [LANE_EXECUTION_LOG]: fileDigest(join(directory, LANE_EXECUTION_LOG)),
      [LANE_PID_FILE]: fileDigest(join(directory, LANE_PID_FILE)),
    }
    const manifest = {
      schemaVersion: 1,
      layerId: randomUUID(),
      layer: NODE_COMMAND_LAYER,
      lane: descriptor.name,
      scenario: descriptor.name,
      collector: NODE_COMMAND_CONTRACT,
      provider: target.identity.transformationContract,
      root,
      target,
      descriptor: {
        file: LANE_DESCRIPTOR_FILE,
        sha256: descriptorSha256,
        name: descriptor.name,
        driver: descriptor.driver,
        commands: descriptor.commands,
        cwd: descriptor.cwd,
        admittedFiles: expanded.admittedFiles,
        roots: descriptor.roots,
        requiredSources: expanded.requiredSources,
        rejectUnrecorded: descriptor.rejectUnrecorded,
      },
      execution: {
        mode: descriptor.driver === null ? 'direct' : 'driver',
        driver: driverRecord,
        commands,
        log: LANE_EXECUTION_LOG,
      },
      environment: { platform: process.platform, arch: process.arch, node: process.version, v8: process.versions.v8 },
      candidate: null,
      evidence,
      raw,
      admitted: Object.keys(coverage).sort(),
      ignored: [...ignored].sort(),
      unadmitted,
      limitations: [
        'Raw reports of descendants of direct children are retained as unadmitted diagnostics and never merged',
        'Admitted sources must be plain JavaScript; generated or source-mapped code is refused',
      ],
    }
    writeJson(join(directory, LANE_MANIFEST), manifest)
    return manifest
  } finally {
    closeSync(log)
  }
}

/** Run the trusted driver, if the descriptor declares one. */
async function runDriver({ root, descriptor, environment, stdio }) {
  if (descriptor.driver === null) return null
  const argv = [join(root, descriptor.driver)]
  const result = await runProcess({
    executable: process.execPath, argv, cwd: join(root, descriptor.cwd), env: environment, stdio, timeoutMs: descriptor.timeoutMs,
  })
  assertExpectation('lane driver ' + descriptor.driver, result, descriptor.expectExit)
  return {
    name: 'driver',
    pid: result.pid,
    argv,
    cwd: descriptor.cwd,
    exitCode: result.exitCode,
    signal: result.signal,
    durationMs: result.durationMs,
    expectedExit: descriptor.expectExit,
    noRawReason: null,
    driver: true,
  }
}

/** Run every declared command in order, recording its direct-child identity. */
async function runCommands({ root, descriptor, environment, stdio }) {
  const records = []
  for (const command of descriptor.commands) {
    const executable = process.execPath
    const argv = command.argv.slice(1)
    const result = await runProcess({
      executable, argv, cwd: join(root, command.cwd), env: { ...environment, ...command.env }, stdio, timeoutMs: command.timeoutMs,
    })
    assertExpectation('command ' + command.name, result, command.expectExit)
    records.push(commandManifest(command, result))
  }
  return records
}
