/** Collect a native scenario with per-process V8 coverage. */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, realpathSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { normalizeLayerReport, withCoverageProvider } from '../canonical-registry.mjs'
import { sha256 } from '../run-manifest.mjs'
import { findSourceMappingUrl } from './script-source.mjs'

export const NODE_LAYER = 'node-subprocess'
export const NODE_CONTRACT = 'node-v8/direct-js/vitest-ast/v1'
const PACKED_SOURCES = ['scripts/e2e/browser.mjs', 'scripts/e2e/session-log.mjs']
export const NODE_SCENARIOS = Object.freeze({
  'm7-stop': { driver: 'scripts/e2e/m7-web.mjs', environment: { M7_SCENARIO: 'stop' }, required: PACKED_SOURCES, packed: true },
  'm6-sandbox': { driver: 'scripts/e2e/m6-web.mjs', environment: { M6_SCENARIO: 'sandbox' }, required: PACKED_SOURCES, packed: true },
  'm2-cross-process': { driver: 'scripts/m2/cross-process.mjs', environment: {}, required: ['scripts/m2/cross-process.mjs'], packed: false },
  'm3-lock': { driver: 'scripts/m3/lock-process.mjs', environment: {}, required: ['scripts/m3/lock-process.mjs'], packed: false },
})
export const LAYER_MANIFEST = 'layer-manifest.json'
export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
export const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value) + '\n', { flag: 'wx' })
export const fileDigest = (file) => sha256(readFileSync(file))

function rawDocuments(directory) {
  return readdirSync(join(directory, 'raw')).sort().map((name) => {
    const match = /^coverage-(\d+)-\d+-\d+\.json$/.exec(name)
    if (match === null) throw new Error('unexpected V8 evidence file: ' + name)
    return { name, pid: Number(match[1]), sha256: fileDigest(join(directory, 'raw', name)) }
  })
}

/** Reconvert only the PID observed by the launcher. Descendant files are retained for audit. */
export async function convertDirectNodeReport({ directory, raw, files, root, repoRoot, platform, required = PACKED_SOURCES }, useProvider = withCoverageProvider) {
  const document = readJson(join(directory, 'raw', raw.name))
  const fold = (value) => platform === 'win32' ? value.toLowerCase() : value
  const rootPath = root.replaceAll('\\', '/').replace(/\/$/, '')
  const originals = new Map(files.filter(file => /\.[cm]?js$/.test(file))
    .map(file => [fold((platform === 'win32' ? '/' : '') + rootPath + '/' + file), file]))
  return useProvider(repoRoot, async (provider) => {
    const coverage = {}
    const seen = new Set()
    for (const script of document.result) {
      if (!script.url.startsWith('file:///')) continue
      const file = originals.get(fold(decodeURIComponent(new URL(script.url).pathname)))
      if (!file) continue
      if (seen.has(file)) throw new Error('duplicate script in direct V8 snapshot: ' + file)
      seen.add(file)
      const absolute = join(repoRoot, file)
      const code = readFileSync(absolute, 'utf8')
      if (findSourceMappingUrl(code) !== null) continue
      if (script.functions.length === 0) throw new Error('no function ranges for executed source: ' + file)
      // Use the pinned provider's AST remapper. Structural admission into the
      // independent inventory still applies after the provider converts.
      const mapped = await provider.remapCoverage(pathToFileURL(absolute).href, 0, { code }, script.functions)
      const entries = normalizeLayerReport(JSON.parse(JSON.stringify(mapped)), { files: [file], root: repoRoot, platform: process.platform })
      if (!entries.has(file)) throw new Error('provider did not map direct source: ' + file)
      coverage[file] = entries.get(file)
    }
    if (required.some(file => !Object.hasOwn(coverage, file))) throw new Error('no in-scope direct scripts were collected')
    return Object.fromEntries(Object.entries(coverage).sort(([left], [right]) => left.localeCompare(right, 'en')))
  })
}

export async function collectNodeSubprocess({ repoRoot, directory, files, scenario, target }) {
  const root = realpathSync(repoRoot)
  const lane = NODE_SCENARIOS[scenario]
  mkdirSync(directory)
  mkdirSync(join(directory, 'raw'))
  const log = openSync(join(directory, 'execution.log'), 'wx')
  const driver = join(repoRoot, lane.driver)
  let child
  try {
    child = spawn(process.execPath, [driver], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_OPTIONS: '',
        NODE_V8_COVERAGE: join(directory, 'raw'),
        ...lane.environment,
        M2_COVERAGE_EVIDENCE: join(directory, 'runtime'),
        M3_LOCK_EVIDENCE: join(directory, 'runtime'),
        DSH_FUSION_E2E_EVIDENCE: join(directory, 'runtime'),
        FUSION_E2E_REGISTRY_ROOT: join(directory, 'registry'),
      },
      stdio: ['ignore', log, log],
    })
    const [exitCode, signal] = await once(child, 'close')
    if (exitCode !== 0 || signal !== null) throw new Error('E2E execution failed: ' + JSON.stringify({ exitCode, signal }))
  } finally {
    closeSync(log)
  }
  const raw = rawDocuments(directory)
  const owned = raw.filter(item => item.pid === child.pid)
  if (owned.length !== 1) throw new Error('expected one direct subprocess V8 report for pid ' + child.pid)
  const checks = verifyScenario(directory, scenario, process.platform)
  if (lane.packed) {
    copyFileSync(checks.packed.file, join(directory, 'candidate.tgz'))
    if (fileDigest(join(directory, 'candidate.tgz')) !== checks.packed.sha256) throw new Error('candidate artifact digest mismatch')
  }
  const report = await convertDirectNodeReport({ directory, raw: owned[0], files, root, repoRoot, platform: process.platform, required: lane.required })
  writeJson(join(directory, 'coverage-final.json'), report)
  const evidence = Object.fromEntries(nodeEvidenceFiles(scenario)
    .map(file => [file, fileDigest(join(directory, file))]))
  const manifest = {
    schemaVersion: 1, layerId: randomUUID(), layer: NODE_LAYER, scenario,
    collector: NODE_CONTRACT, provider: target.identity.transformationContract, root, target,
    execution: { executable: process.execPath, argv: [driver], pid: child.pid, parentPid: process.pid, exitCode: 0, checks: checks.checks, cleanup: 'PASS' },
    environment: { platform: process.platform, arch: process.arch, node: process.version, v8: process.versions.v8 },
    candidate: checks.packed?.sha256 ?? null, evidence, raw,
    limitations: ['Descendant raw coverage retained without process admission', 'Packed/generated code is not admitted by the direct-source mapping contract'],
  }
  return manifest
}

export function verifyRawDocuments(directory, recorded) {
  const raw = rawDocuments(directory)
  if (JSON.stringify(raw) !== JSON.stringify(recorded)) throw new Error('raw V8 evidence digest mismatch')
  return raw
}

export function nodeEvidenceFiles(scenario) {
  if (scenario === 'm2-cross-process' || scenario === 'm3-lock') return ['coverage-final.json', 'runtime/summary.json', 'execution.log']
  const files = ['coverage-final.json', 'candidate.tgz', 'runtime/checks.json', 'runtime/browser-run.json', 'execution.log']
  if (scenario === 'm6-sandbox') files.push('runtime/sandbox-driver.json', 'runtime/capture.jsonl')
  return files
}

export function verifyScenario(directory, scenario, platform) {
  if (scenario === 'm2-cross-process') {
    const { checks, processes } = readJson(join(directory, 'runtime', 'summary.json'))
    const modes = ['seed', 'verify', 'crash', 'verify-uncertain', 'stop-then-crash', 'verify-stopped', 'try-open', 'hold-lock', 'try-open']
    if (checks.length !== 19 || checks.some(check => check.ok !== true) || new Set(checks.map(check => check.name)).size !== 19
      || processes.length !== modes.length || new Set(processes.map(record => record.pid)).size !== modes.length
      || processes.some((record, index) => record.mode !== modes[index] || !Number.isInteger(record.pid) || record.pid <= 0
        || !completedM2Phase(record, platform))) throw new Error('m2 cross-process assertions or process evidence failed')
    return { checks: checks.length }
  }
  if (scenario === 'm3-lock') {
    const summary = readJson(join(directory, 'runtime', 'summary.json'))
    const expectedScenarios = [
      'concurrent startup', 'unreadable lock record', 'stale main lock', 'wrong owner release', 'SIGKILL recovery',
      'normal release', 'stale takeover marker', 'active takeover marker', 'crash during takeover cleanup', 'absent main lock with takeover marker',
    ]
    if (summary.total !== 41 || summary.failures !== 0 || summary.passed !== 41
      || summary.checks.length !== 41 || summary.checks.some(check => check.ok !== true)
      || JSON.stringify(summary.scenarios) !== JSON.stringify(expectedScenarios)) throw new Error('m3 lock assertions or scenario evidence failed')
    return { checks: summary.total }
  }
  const checks = readJson(join(directory, 'runtime', 'checks.json'))
  const browser = readJson(join(directory, 'runtime', 'browser-run.json'))
  if (checks.failures.length !== 0 || checks.checks <= 0 || browser.ok !== true) throw new Error('E2E assertions or cleanup failed')
  if (scenario === 'm6-sandbox') {
    const driver = readJson(join(directory, 'runtime', 'sandbox-driver.json'))
    const capture = readFileSync(join(directory, 'runtime', 'capture.jsonl'), 'utf8')
    const expected = platform === 'win32' ? /"enforcement":\s*"(?:partial|full)"/ : /"enforcement":\s*"full"/
    if (!expected.test(capture.replaceAll('\\"', '"')) || driver.outsideBeforeApproval !== 'M6S-OUTSIDE-ORIGINAL\n'
      || driver.outsideAfterBeforeApproval !== 'M6S-OUTSIDE-AFTER-ORIGINAL\n' || driver.outsideAfterApproval !== 'M6S-APPROVED-ONCE\n' || driver.outsideAfterFinal !== 'M6S-OUTSIDE-AFTER-ORIGINAL\n') {
      throw new Error('missing native sandbox enforcement proof')
    }
  }
  return checks
}

function completedM2Phase(record, platform) {
  if (record.mode === 'crash' || record.mode === 'stop-then-crash') {
    if (platform === 'win32') return record.signal === null && Number.isInteger(record.exitCode) && record.exitCode !== 0
    return record.signal === 'SIGKILL' && record.exitCode === null
  }
  return record.exitCode === 0 && record.signal === null
}
