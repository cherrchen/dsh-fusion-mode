import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TIMEOUT_MS, LANE_DESCRIPTOR_FILE, LANE_MANIFEST, LANE_PID_FILE, admitRawDocuments, assertRequiredSources,
  collectNodeCommand, combineCommandEntries, convertDirectCommandReport, expandLaneSources, mergeCommandReports,
  normalizeCommandRecord, normalizeLaneCommand, readPidRecords, repoRelativeLanePath, validateLaneDescriptor,
} from '../../scripts/coverage/layers/node-command.mjs'
import { admitLayer, collectFederatedLayer, main as formalMain, parseMainOptions } from '../../scripts/coverage/formal-evidence.mjs'
import { fileDigest, rawDocuments } from '../../scripts/coverage/layers/v8-raw.mjs'

const temporary: string[] = []

/** An isolated scratch checkout; `/tmp` is a symlink on macOS so realpath first. */
function checkout(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'node-command-')))
  temporary.push(root)
  return root
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** Write one file of the scratch checkout. */
function write(root: string, name: string, content: string): void {
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

const TRANSFORMATION = {
  provider: 'v8', providerVersion: '4.1.12', transformation: 'vite-ts-instrument',
  sourceMaps: false, includeUnloadedFiles: false, mappingContract: 'vite-ts-instrument/source-map',
}

/** Synthetic coverage target accepted by admission. */
function target() {
  return { revision: null, program: 'synthetic', dsh: '0.2.2-rc.5', identity: { transformationContract: TRANSFORMATION } }
}

/** A checkout with two admitted scripts and a driver. */
function sampleCheckout(): { root: string, files: string[] } {
  const root = checkout()
  write(root, 'scripts/alpha.mjs', [
    'export function classify(value) {',
    '  if (value > 10) return "large"',
    '  return "small"',
    '}',
    'console.log(classify(11), classify(1))',
  ].join('\n'))
  write(root, 'scripts/beta.mjs', [
    'export function join(left, right) {',
    '  return left + right',
    '}',
    'console.log(join("a", "b"))',
  ].join('\n'))
  write(root, 'scripts/driver.mjs', [
    "import { spawnSync } from 'node:child_process'",
    "import { mkdirSync, writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    'const evidence = process.env.COVERAGE_LANE_EVIDENCE',
    'const children = []',
    "for (const name of ['alpha', 'beta']) {",
    '  const child = spawnSync(process.execPath, ["scripts/" + name + ".mjs"], { cwd: process.cwd(), env: process.env, encoding: "utf8" })',
    '  children.push({ name, pid: child.pid, argv: ["node", "scripts/" + name + ".mjs"], cwd: ".", exitCode: child.status, signal: child.signal, durationMs: 1 })',
    '}',
    '// One unrecorded direct child: its raw report must never be admitted.',
    'spawnSync(process.execPath, ["scripts/alpha.mjs"], { cwd: process.cwd(), env: process.env })',
    'mkdirSync(evidence, { recursive: true })',
    'writeFileSync(join(evidence, "pids.json"), JSON.stringify({ schemaVersion: 1, lane: "probe", children }))',
  ].join('\n'))
  return { root, files: ['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'] }
}

/** Descriptor for the direct (collector-launched) mode. */
function directDescriptor(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    name: 'probe',
    commands: [{ name: 'probe', argv: ['node', '-e', "await import('./scripts/alpha.mjs')"] }],
    admittedFiles: ['scripts/alpha.mjs'],
    requiredSources: ['scripts/alpha.mjs'],
    ...overrides,
  }
}

/** Write one lane descriptor into the scratch checkout. */
function writeDescriptor(root: string, descriptor: unknown, name = 'lane.json'): string {
  const path = join(root, name)
  writeFileSync(path, JSON.stringify(descriptor))
  return path
}

describe('lane descriptor validation', () => {
  it('normalizes defaults and the singular command form', () => {
    const descriptor = validateLaneDescriptor({
      schemaVersion: 1, name: 'build', command: ['node', 'scripts/build.mjs'], admittedFiles: ['a.mjs'], roots: ['b/'],
      env: { BUILD_MODE: 'strict' },
    })
    expect(descriptor.env).toEqual({ BUILD_MODE: 'strict' })
    expect(descriptor).toMatchObject({
      name: 'build', driver: null, cwd: '.', timeoutMs: DEFAULT_TIMEOUT_MS, expectExit: 0,
      admittedFiles: ['a.mjs'], roots: ['b'], requiredSources: [], rejectUnrecorded: false,
    })
    expect(descriptor.commands).toEqual([{ name: 'build', argv: ['node', 'scripts/build.mjs'], cwd: '.', env: {}, timeoutMs: DEFAULT_TIMEOUT_MS, expectExit: 0 }])
    expect(validateLaneDescriptor({ schemaVersion: 1, name: 'x', driver: 'scripts/driver.mjs', admittedFiles: ['a.mjs'] }).driver).toBe('scripts/driver.mjs')
    const withCommandEnv = validateLaneDescriptor({
      schemaVersion: 1, name: 'x', commands: [{ name: 'run', argv: ['node', 'a.mjs'], env: { PROBE: '1' }, cwd: 'scripts', timeoutMs: 2000, expectExit: 2 }],
    })
    expect(withCommandEnv.commands[0]).toMatchObject({ env: { PROBE: '1' }, cwd: 'scripts', timeoutMs: 2000, expectExit: 2 })
    expect(validateLaneDescriptor({ schemaVersion: 1, name: 'x', cwd: '.', command: ['node', 'a.mjs'], admittedFiles: ['a.mjs'] })).toMatchObject({ cwd: '.' })
    expect(validateLaneDescriptor({ schemaVersion: 1, name: 'x', commands: [{ name: 'run', argv: ['node', 'a.mjs'], cwd: '.' }] }).commands[0]!.cwd).toBe('.')
    expect(normalizeLaneCommand({ name: 'run', argv: ['node', 'a.mjs'] }, 0)).toMatchObject({ cwd: '.', timeoutMs: DEFAULT_TIMEOUT_MS, expectExit: 0 })
  })

  it('refuses malformed descriptors before any process is spawned', () => {
    const base = { schemaVersion: 1, name: 'lane', command: ['node', 'scripts/a.mjs'], admittedFiles: ['scripts/a.mjs'] }
    const cases: [string, unknown, RegExp][] = [
      ['object', null, /must be an object/],
      ['schema', { ...base, schemaVersion: 2 }, /schemaVersion/],
      ['name', { ...base, name: 'Upper' }, /name must be a stable lane token/],
      ['reserved name', { ...base, name: 'vitest' }, /reserved/],
      ['cwd absolute', { ...base, cwd: '/tmp' }, /must be repository-relative/],
      ['cwd traversal', { ...base, cwd: '../outside' }, /must not traverse/],
      ['cwd traversal to root', { ...base, cwd: 'scripts/..' }, /must not traverse/],
      ['env type', { ...base, env: [] }, /env must be an object/],
      ['env name', { ...base, env: { 'bad name': 'x' } }, /invalid variable name/],
      ['env value', { ...base, env: { GOOD: 7 } }, /must be a string/],
      ['env reserved', { ...base, env: { NODE_OPTIONS: '--x' } }, /may not override NODE_OPTIONS/],
      ['timeout', { ...base, timeoutMs: 0 }, /timeoutMs must be a positive integer/],
      ['exit', { ...base, expectExit: '0' }, /expectExit must be an integer/],
      ['commands type', { ...base, commands: 'node a.mjs' }, /commands must be an array/],
      ['command object', { ...base, commands: ['x'] }, /commands\[0\] must be an object/],
      ['command name', { ...base, commands: [{ name: 'Bad', argv: ['node', 'a.mjs'] }] }, /name must be a stable token/],
      ['argv empty', { ...base, commands: [{ name: 'ok', argv: [] }] }, /non-empty argv/],
      ['argv element', { ...base, commands: [{ name: 'ok', argv: ['node', 7] }] }, /non-string argv/],
      ['launcher', { ...base, commands: [{ name: 'ok', argv: ['bash', 'a.sh'] }] }, /Node launcher/],
      ['duplicate command', { ...base, commands: [{ name: 'ok', argv: ['node', 'a.mjs'] }, { name: 'ok', argv: ['node', 'b.mjs'] }] }, /duplicate command name/],
      ['no execution', { schemaVersion: 1, name: 'lane', admittedFiles: ['scripts/a.mjs'] }, /needs a driver/],
      ['admitted type', { ...base, admittedFiles: 'a.mjs' }, /admittedFiles must be an array/],
      ['admitted absolute', { ...base, admittedFiles: ['/tmp/a.mjs'] }, /repository-relative/],
      ['roots type', { ...base, roots: 'scripts/' }, /roots must be an array/],
      ['required type', { ...base, requiredSources: 'a.mjs' }, /requiredSources must be an array/],
      ['reject type', { ...base, rejectUnrecorded: 'yes' }, /rejectUnrecorded must be boolean/],
      ['description type', { ...base, description: 7 }, /description must be a string/],
    ]
    for (const [label, value, pattern] of cases) {
      expect(() => validateLaneDescriptor(value, { source: 'test.json' }), label).toThrow(pattern)
    }
    expect(() => repoRelativeLanePath('', 'x')).toThrow(/non-empty string/)
    expect(() => repoRelativeLanePath('.', 'x')).toThrow(/names no file/)
    expect(() => validateLaneDescriptor({ schemaVersion: 1, name: 'lane', cwd: 42, command: ['node', 'a.mjs'] })).toThrow(/cwd must be a non-empty string/)
    expect(() => repoRelativeLanePath('C:\\repo\\a.mjs', 'x')).toThrow(/repository-relative/)
  })

  it('expands declared roots against the scope and refuses widening or empty declarations', () => {
    const root = checkout()
    write(root, 'scripts/a.mjs', 'export const a = 1\n')
    write(root, 'scripts/build/b.mjs', 'export const b = 1\n')
    write(root, 'scripts/build/c.mjs', 'export const c = 1\n')
    const files = ['scripts/a.mjs', 'scripts/build/b.mjs', 'scripts/build/c.mjs', 'scripts/driver.mjs']
    write(root, 'scripts/driver.mjs', 'export const driver = 1\n')
    const descriptor = validateLaneDescriptor({
      schemaVersion: 1, name: 'lane', driver: 'scripts/driver.mjs',
      admittedFiles: ['scripts/a.mjs'], roots: ['scripts/build'], requiredSources: ['scripts/build/b.mjs'],
    })
    expect(expandLaneSources(descriptor, { repoRoot: root, files })).toEqual({
      admittedFiles: ['scripts/a.mjs', 'scripts/build/b.mjs', 'scripts/build/c.mjs'],
      requiredSources: ['scripts/build/b.mjs'],
    })
    const widened = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', command: ['node', 'a.mjs'], admittedFiles: ['scripts/outside.mjs'] })
    expect(() => expandLaneSources(widened, { repoRoot: root, files })).toThrow(/outside the coverage scope/)
    const missing = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', command: ['node', 'a.mjs'], admittedFiles: ['scripts/a.mjs'] })
    expect(() => expandLaneSources(missing, { repoRoot: join(root, 'absent'), files })).toThrow(/admits a missing file/)
    const emptyRoot = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', command: ['node', 'a.mjs'], roots: ['scripts/absent'] })
    expect(() => expandLaneSources(emptyRoot, { repoRoot: root, files })).toThrow(/root admits no scope file/)
    const noSources = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', command: ['node', 'a.mjs'] })
    expect(() => expandLaneSources(noSources, { repoRoot: root, files })).toThrow(/declares no admitted sources/)
    const notAdmitted = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', command: ['node', 'a.mjs'], admittedFiles: ['scripts/a.mjs'], requiredSources: ['scripts/build/b.mjs'] })
    expect(() => expandLaneSources(notAdmitted, { repoRoot: root, files })).toThrow(/required source is not admitted/)
    const driverOutside = validateLaneDescriptor({ schemaVersion: 1, name: 'lane', driver: 'scripts/other.mjs', admittedFiles: ['scripts/a.mjs'] })
    expect(() => expandLaneSources(driverOutside, { repoRoot: root, files })).toThrow(/driver is not in the coverage scope/)
  })
})

describe('direct child process records', () => {
  it('normalizes and refuses malformed records', () => {
    expect(normalizeCommandRecord({ name: 'pack', pid: 5, argv: ['node'], exitCode: 0, signal: null, noRawReason: 'in-process stub' }, 0))
      .toEqual({ name: 'pack', pid: 5, argv: ['node'], cwd: null, exitCode: 0, signal: null, durationMs: null, expectedExit: null, noRawReason: 'in-process stub' })
    const cases: [unknown, RegExp][] = [
      [null, /must be an object/],
      [{ name: 'Bad', pid: 1, argv: [], exitCode: 0, signal: null }, /name must be a stable token/],
      [{ name: 'ok', pid: 0, argv: [], exitCode: 0, signal: null }, /pid must be a positive integer/],
      [{ name: 'ok', pid: 1, argv: [7], exitCode: 0, signal: null }, /argv must be a string array/],
      [{ name: 'ok', pid: 1, argv: [], exitCode: '0', signal: null }, /exitCode must be an integer/],
      [{ name: 'ok', pid: 1, argv: [], exitCode: 0, signal: 9 }, /signal must be null or a string/],
      [{ name: 'ok', pid: 1, argv: [], exitCode: 0, signal: null, noRawReason: '' }, /noRawReason must be a non-empty string/],
    ]
    for (const [record, pattern] of cases) expect(() => normalizeCommandRecord(record, 0)).toThrow(pattern)
  })

  it('reads only a well-formed pids.json for the declared lane', () => {
    const root = checkout()
    mkdirSync(join(root, 'runtime'))
    const write = (value: unknown) => writeFileSync(join(root, LANE_PID_FILE), JSON.stringify(value))
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/did not write/)
    writeFileSync(join(root, LANE_PID_FILE), '{')
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/cannot read runtime\/pids.json/)
    write({ schemaVersion: 2, lane: 'probe', children: [] })
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/unsupported schema/)
    write({ schemaVersion: 1, lane: 'other', children: [] })
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/belongs to lane other/)
    write({ schemaVersion: 1, lane: 'probe', children: [] })
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/records no direct child/)
    const record = { name: 'a', pid: 10, argv: ['node'], exitCode: 0, signal: null }
    write({ schemaVersion: 1, lane: 'probe', children: [record] })
    expect(readPidRecords({ directory: root, lane: 'probe' })).toHaveLength(1)
    write({ schemaVersion: 1, lane: 'probe', children: [record, record] })
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/records pid 10 twice/)
    write({ schemaVersion: 1, lane: 'probe', children: [record, { ...record, pid: 11 }] })
    expect(() => readPidRecords({ directory: root, lane: 'probe' })).toThrow(/records command a twice/)
  })

  it('admits only recorded pids and requires every recorded child to be accounted for', () => {
    const root = checkout()
    mkdirSync(join(root, 'raw'))
    const rawFile = (pid: number) => writeFileSync(join(root, 'raw', 'coverage-' + pid + '-1-0.json'), '{}')
    rawFile(1)
    rawFile(2)
    rawFile(3)
    const recorded = [{ name: 'a', pid: 1, noRawReason: null }, { name: 'b', pid: 2, noRawReason: null }]
    const result = admitRawDocuments({ directory: root, recorded })
    expect(result.admitted.map(document => document.pid)).toEqual([1, 2])
    expect(result.unadmitted.map(document => document.pid)).toEqual([3])
    expect(() => admitRawDocuments({ directory: root, recorded, rejectUnrecorded: true })).toThrow(/unrecorded pid: 3/)
    expect(() => admitRawDocuments({ directory: root, recorded: [...recorded, { name: 'c', pid: 4, noRawReason: null }] }))
      .toThrow(/produced no raw V8 report: c/)
    expect(admitRawDocuments({ directory: root, recorded: [...recorded, { name: 'c', pid: 4, noRawReason: 'spawn failed before Node started' }] }).admitted)
      .toHaveLength(2)
    expect(() => admitRawDocuments({ directory: root, recorded: [{ name: 'a', pid: 1, noRawReason: 'should not exist' }] }))
      .toThrow(/declares no raw V8 report but produced one/)
    writeFileSync(join(root, 'raw', 'coverage-2-2-0.json'), '{}')
    expect(() => admitRawDocuments({ directory: root, recorded })).toThrow(/multiple raw V8 reports for recorded pid 2/)
    const emptyRaw = checkout()
    mkdirSync(join(emptyRaw, 'raw'))
    expect(() => admitRawDocuments({ directory: emptyRaw, recorded: [] })).toThrow(/no direct child V8 report was admitted/)
  })

  it('combines identical provider maps by maximum and refuses drifting maps', () => {
    const span = (column: number) => ({ start: { line: 1, column }, end: { line: 1, column: column + 1 } })
    const entry = {
      path: 'a.mjs',
      statementMap: { 0: span(0) }, s: { 0: 1 },
      fnMap: { 0: { name: 'f', decl: span(0), loc: span(0), line: 1 } }, f: { 0: 0 },
      branchMap: { 0: { type: 'if', line: 1, loc: span(0), locations: [span(1), span(2)] } }, b: { 0: [1, 0] },
    }
    const combined = combineCommandEntries('a.mjs', entry, { ...entry, s: { 0: 4 }, f: { 0: 2 }, b: { 0: [0, 3] } })
    expect(combined).toMatchObject({ s: { 0: 4 }, f: { 0: 2 }, b: { 0: [1, 3] } })
    expect(combineCommandEntries('a.mjs', entry, structuredClone(entry))).toEqual(entry)
    const bare = { path: 'a.mjs', statementMap: { 0: span(0) }, s: { 0: 1 } }
    expect(combineCommandEntries('a.mjs', bare, { ...bare, s: { 0: 3 } })).toMatchObject({ s: { 0: 3 }, f: {}, b: {} })
    const sparseCounts = { ...bare, statementMap: { 0: span(0), 1: span(2) }, s: { 0: 1 }, fnMap: { 0: { name: 'f', decl: span(0), loc: span(0), line: 1 } }, f: {} }
    expect(combineCommandEntries('a.mjs', sparseCounts, { ...sparseCounts, s: { 0: 3, 1: 2 }, f: { 0: 2 } })).toMatchObject({ s: { 0: 3, 1: 2 }, f: { 0: 2 } })
    expect(combineCommandEntries('a.mjs', { ...entry, b: { 0: [1, 2] } }, { ...entry, b: { 0: [3] } })).toMatchObject({ b: { 0: [3, 2] } })
    expect(combineCommandEntries('a.mjs', { ...entry, b: { 0: [1, 1] } }, { ...entry, b: {} })).toMatchObject({ b: { 0: [1, 1] } })
    expect(combineCommandEntries('a.mjs', entry, { ...entry, s: undefined, f: undefined })).toMatchObject({ s: { 0: 1 }, f: { 0: 0 } })
    const drifted = { ...entry, statementMap: { 0: span(9) } }
    expect(() => combineCommandEntries('a.mjs', entry, drifted)).toThrow(/inconsistent provider maps/)
    expect(mergeCommandReports([{ coverage: { 'a.mjs': entry } }, { coverage: { 'a.mjs': { ...entry, s: { 0: 5 } } } }])['a.mjs']).toMatchObject({ s: { 0: 5 } })
  })

  it('asserts required sources have a positive statement hit', () => {
    const coverage = { 'a.mjs': { s: { 0: 0, 1: 2 } }, 'b.mjs': { s: { 0: 0 } } }
    expect(() => assertRequiredSources({ coverage, requiredSources: ['a.mjs'] })).not.toThrow()
    expect(() => assertRequiredSources({ coverage, requiredSources: ['b.mjs'] })).toThrow(/no positive hit: b.mjs/)
    expect(() => assertRequiredSources({ coverage, requiredSources: ['absent.mjs'] })).toThrow(/no positive hit: absent.mjs/)
    expect(() => assertRequiredSources({ coverage: { 'c.mjs': {} }, requiredSources: ['c.mjs'] })).toThrow(/no positive hit: c.mjs/)
  })
})

describe('direct report conversion', () => {
  const span = (column: number) => ({ start: { line: 1, column }, end: { line: 1, column: column + 1 } })
  const providerEntry = (path: string) => ({
    path,
    statementMap: { 0: span(0) }, s: { 0: 1 },
    fnMap: { 0: { name: 'f', decl: span(0), loc: span(0), line: 1 } }, f: { 0: 1 },
    branchMap: {}, b: {},
  })

  /** Write one raw V8 document and return its descriptor. */
  function raw(root: string, scripts: unknown[], name = 'coverage-99-1-0.json') {
    mkdirSync(join(root, 'raw'), { recursive: true })
    writeFileSync(join(root, 'raw', name), JSON.stringify({ result: scripts }))
    return { name }
  }

  it('maps declared scripts, ignores other in-scope scripts and refuses every unmappable source', async () => {
    const root = checkout()
    write(root, 'scripts/alpha.mjs', 'export const a = 1\n')
    write(root, 'scripts/beta.mjs', 'export const b = 1\n')
    write(root, 'scripts/mapped.mjs', 'export const m = 1\n')
    write(root, 'scripts/legacy.mjs', '//# sourceMappingURL=legacy.js.map\nexport const l = 1\n')
    const files = ['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/mapped.mjs', 'scripts/legacy.mjs']
    const url = (file: string) => pathToFileURL(join(root, file)).href
    const fake = (result: unknown) => async (_root: string, use: (provider: { remapCoverage: () => unknown }) => Promise<unknown>) =>
      use({ remapCoverage: () => result })
    const run = (document: { name: string }, admittedFiles = ['scripts/mapped.mjs'], useProvider = fake({ [pathToFileURL(join(root, 'scripts/mapped.mjs')).href]: providerEntry('scripts/mapped.mjs') })) =>
      convertDirectCommandReport({ directory: root, raw: document, files, admittedFiles, repoRoot: root }, useProvider as never)

    const ignored = await run(raw(root, [{ url: url('scripts/alpha.mjs'), functions: [] }, { url: url('scripts/mapped.mjs'), functions: [{}] }]))
    expect(Object.keys(ignored.coverage)).toEqual(['scripts/mapped.mjs'])
    expect(ignored.ignored).toEqual(['scripts/alpha.mjs'])

    await expect(run(raw(root, [{ url: url('scripts/mapped.mjs'), functions: [{}] }, { url: url('scripts/mapped.mjs'), functions: [{}] }])))
      .rejects.toThrow(/duplicate script/)
    await expect(run(raw(root, [{ url: 'file:///elsewhere/scripts/mapped.mjs', functions: [] }]))).rejects.toThrow(/outside the recorded checkout/)
    await expect(run(raw(root, [{ url: 'file://host/' + root.split(sep).join('/') + '/scripts/mapped.mjs', functions: [] }]))).rejects.toThrow(/unrecognized file URL/)
    await expect(run(raw(root, [{ url: url('scripts/mapped.mjs'), functions: [] }]))).rejects.toThrow(/no function ranges/)
    await expect(run(raw(root, [{ url: url('scripts/legacy.mjs'), functions: [{}] }]), ['scripts/legacy.mjs'])).rejects.toThrow(/carries a source map/)
    await expect(run(raw(root, [{ url: url('scripts/mapped.mjs'), functions: [{}] }]), ['scripts/mapped.mjs'], fake({}))).rejects.toThrow(/provider did not map admitted source/)
    await expect(run(raw(root, [{ url: url('scripts/mapped.mjs'), functions: [{}] }]), ['scripts/mapped.mjs'], fake(null))).rejects.toThrow(/provider did not map admitted source/)
    mkdirSync(join(root, 'raw'), { recursive: true })
    writeFileSync(join(root, 'raw', 'coverage-98-1-0.json'), '{}')
    await expect(run({ name: 'coverage-98-1-0.json' })).rejects.toThrow(/no result array/)
  })

  it('folds a Windows drive-letter URL onto the recorded checkout', async () => {
    const repoRoot = realpathSync(process.cwd())
    const root = checkout()
    const file = 'scripts/coverage/policies/m8-d.mjs'
    const raw = rawDocument(root, [{ url: 'file:///C:/work/repo/' + file, functions: [{}] }])
    const entry = providerEntry(file)
    const mapped = await convertDirectCommandReport({
      directory: root, raw, files: [file], admittedFiles: [file], repoRoot, root: 'C:/work/repo', platform: 'win32',
    }, (async (_root: string, use: (provider: { remapCoverage: () => unknown }) => Promise<unknown>) =>
      use({ remapCoverage: () => ({ [pathToFileURL(join(repoRoot, file)).href]: entry }) })) as never)
    expect(Object.keys(mapped.coverage)).toEqual([file])
    expect(mapped.coverage[file]!.path).toBe(file)
  })
})

/** Write one raw V8 document into a scratch directory. */
function rawDocument(root: string, scripts: unknown[], name = 'coverage-97-1-0.json'): { name: string } {
  mkdirSync(join(root, 'raw'), { recursive: true })
  writeFileSync(join(root, 'raw', name), JSON.stringify({ result: scripts }))
  return { name }
}

describe('node-command collection', () => {
  it('collects a real direct lane and writes a self-contained manifest', async () => {
    const { root, files } = sampleCheckout()
    const descriptorPath = writeDescriptor(root, directDescriptor())
    const directory = join(root, 'layer')
    const manifest = await collectNodeCommand({ repoRoot: root, directory, descriptorPath, files, target: target() })
    expect(manifest).toMatchObject({ schemaVersion: 1, layer: 'node-command', lane: 'probe', scenario: 'probe', collector: 'node-v8/direct-command/v1', candidate: null })
    expect(manifest.execution.mode).toBe('direct')
    expect(manifest.execution.commands).toHaveLength(1)
    expect(manifest.execution.commands[0]).toMatchObject({ name: 'probe', exitCode: 0, expectedExit: 0 })
    expect(manifest.admitted).toEqual(['scripts/alpha.mjs'])
    expect(manifest.raw).toHaveLength(1)
    expect(manifest.raw[0]!.pid).toBe(manifest.execution.commands[0]!.pid)
    expect(Object.keys(manifest.evidence)).toEqual(['coverage-final.json', 'execution.log', LANE_PID_FILE])
    for (const [file, digest] of Object.entries(manifest.evidence)) expect(fileDigest(join(directory, file))).toBe(digest)
    expect(JSON.parse(readFileSync(join(directory, 'coverage-final.json'), 'utf8'))).toHaveProperty('scripts/alpha.mjs')
    expect(JSON.parse(readFileSync(join(directory, LANE_DESCRIPTOR_FILE), 'utf8')).name).toBe('probe')
    expect(readPidRecords({ directory, lane: 'probe' })).toHaveLength(1)

    const admitted = await admitLayer({ directory, expected: fileDigest(join(directory, LANE_MANIFEST)), repoRoot: root, target: target(), files, candidate: null })
    expect(admitted).toMatchObject({ kind: 'node-command', lane: 'probe', runtime: true, complete: false })
    expect([...admitted.report.keys()]).toEqual(['scripts/alpha.mjs'])
    expect(admitted.commands).toEqual([{ name: 'probe', exitCode: 0 }])
  })

  it('treats an explicit cwd: "." as the repository root', async () => {
    const { root, files } = sampleCheckout()
    const descriptorPath = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', 'scripts/alpha.mjs'], cwd: '.' }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    const manifest = await collectNodeCommand({ repoRoot: root, directory: join(root, 'layer'), descriptorPath, files, target: target() })
    expect(manifest.execution.commands[0]).toMatchObject({ cwd: '.', exitCode: 0 })
    expect(manifest.admitted).toEqual(['scripts/alpha.mjs'])
  })

  it('accepts a descriptor inside the layer directory and a relative descriptor path', async () => {
    const { root, files } = sampleCheckout()
    const inLayer = join(root, 'in-layer')
    mkdirSync(inLayer)
    writeFileSync(join(inLayer, LANE_DESCRIPTOR_FILE), JSON.stringify(directDescriptor()))
    const fromLayer = await collectNodeCommand({ repoRoot: root, directory: inLayer, files, target: target() })
    expect(fromLayer.lane).toBe('probe')

    const { root: second, files: secondFiles } = sampleCheckout()
    writeDescriptor(second, directDescriptor(), 'relative.json')
    const relativeManifest = await collectNodeCommand({
      repoRoot: second, directory: join(second, 'relative-layer'), descriptorPath: 'relative.json', files: secondFiles, target: target(),
    })
    expect(relativeManifest.lane).toBe('probe')
  })

  it('collects a driver lane, admits every recorded direct child and keeps unrecorded pids diagnostic', async () => {
    const { root, files } = sampleCheckout()
    const descriptorPath = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe', driver: 'scripts/driver.mjs',
      admittedFiles: ['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'],
    })
    const directory = join(root, 'layer')
    const manifest = await collectNodeCommand({ repoRoot: root, directory, descriptorPath, files, target: target() })
    expect(manifest.execution.mode).toBe('driver')
    expect(manifest.execution.driver).toMatchObject({ name: 'driver', exitCode: 0, driver: true })
    expect(manifest.execution.commands.map((command: { name: string }) => command.name)).toEqual(['alpha', 'beta'])
    expect(manifest.admitted).toEqual(['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'])
    expect(manifest.unadmitted).toHaveLength(1)
    const unadmittedPid = manifest.unadmitted[0]!.pid
    expect(manifest.raw.some((document: { pid: number }) => document.pid === unadmittedPid)).toBe(true)
    expect(manifest.execution.commands.some((command: { pid: number }) => command.pid === unadmittedPid)).toBe(false)
    expect(manifest.execution.driver!.pid).not.toBe(unadmittedPid)
    const admitted = await admitLayer({ directory, expected: fileDigest(join(directory, LANE_MANIFEST)), repoRoot: root, target: target(), files, candidate: null })
    expect(admitted.kind).toBe('node-command')
    expect([...admitted.report.keys()].sort()).toEqual(['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'])
  })

  it('refuses a lane when a recorded child has no raw report, a required source never ran, or the exit differs', async () => {
    const { root, files } = sampleCheckout()
    const directory = join(root, 'layer')
    const missingRaw = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe', driver: 'scripts/driver.mjs',
      admittedFiles: ['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'],
    })
    // A driver that records a child it never spawns proves the admission rule.
    write(root, 'scripts/driver.mjs', [
      "import { mkdirSync, writeFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      'const evidence = process.env.COVERAGE_LANE_EVIDENCE',
      'mkdirSync(evidence, { recursive: true })',
      'writeFileSync(join(evidence, "pids.json"), JSON.stringify({ schemaVersion: 1, lane: "probe", children: [{ name: "ghost", pid: 999999, argv: ["node"], cwd: ".", exitCode: 0, signal: null }] }))',
    ].join('\n'))
    await expect(collectNodeCommand({ repoRoot: root, directory, descriptorPath: missingRaw, files, target: target() }))
      .rejects.toThrow(/produced no raw V8 report: ghost/)

    const { root: second, files: secondFiles } = sampleCheckout()
    const required = writeDescriptor(second, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', 'scripts/alpha.mjs'] }],
      admittedFiles: ['scripts/alpha.mjs', 'scripts/beta.mjs'], requiredSources: ['scripts/beta.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: second, directory: join(second, 'layer'), descriptorPath: required, files: secondFiles, target: target() }))
      .rejects.toThrow(/required source has no positive hit: scripts\/beta.mjs/)

    const { root: third, files: thirdFiles } = sampleCheckout()
    const failure = writeDescriptor(third, { ...directDescriptor(), expectExit: 3 })
    await expect(collectNodeCommand({ repoRoot: third, directory: join(third, 'layer'), descriptorPath: failure, files: thirdFiles, target: target() }))
      .rejects.toThrow(/failed: exit=0 signal=null expected=3/)

    const { root: fourth, files: fourthFiles } = sampleCheckout()
    const timeout = writeDescriptor(fourth, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', '-e', 'setTimeout(() => {}, 5000)'], timeoutMs: 100 }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: fourth, directory: join(fourth, 'layer'), descriptorPath: timeout, files: fourthFiles, target: target() }))
      .rejects.toThrow(/timed out/)

    const { root: fifth, files: fifthFiles } = sampleCheckout()
    await expect(collectNodeCommand({ repoRoot: fifth, directory: join(fifth, 'layer'), descriptorPath: join(fifth, 'absent.json'), files: fifthFiles, target: target() }))
      .rejects.toThrow(/no lane descriptor/)
  })

  it('records in-scope files that executed outside the declared sources as ignored', async () => {
    const { root, files } = sampleCheckout()
    const descriptorPath = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', '-e', "await import('./scripts/alpha.mjs'); await import('./scripts/beta.mjs')"] }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    const manifest = await collectNodeCommand({ repoRoot: root, directory: join(root, 'layer'), descriptorPath, files, target: target() })
    expect(manifest.admitted).toEqual(['scripts/alpha.mjs'])
    expect(manifest.ignored).toEqual(['scripts/beta.mjs'])
  })

  it('refuses a spawn that throws or fails before Node starts', async () => {
    const { root, files } = sampleCheckout()
    const throwing = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', '-e', 'bad\u0000argument'] }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: root, directory: join(root, 'layer'), descriptorPath: throwing, files, target: target() }))
      .rejects.toThrow(/null bytes/)

    const { root: second, files: secondFiles } = sampleCheckout()
    const failing = writeDescriptor(second, {
      schemaVersion: 1, name: 'probe', commands: [{ name: 'probe', argv: ['node', 'scripts/alpha.mjs'], cwd: 'scripts/absent' }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: second, directory: join(second, 'layer'), descriptorPath: failing, files: secondFiles, target: target() }))
      .rejects.toThrow(/ENOENT|spawn/)
  })

  it('refuses to reuse a layer directory whose descriptor differs', async () => {
    const { root, files } = sampleCheckout()
    writeDescriptor(root, directDescriptor({ name: 'other' }), 'other.json')
    const directory = join(root, 'layer')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, LANE_DESCRIPTOR_FILE), JSON.stringify(directDescriptor({ name: 'first' })))
    await expect(collectNodeCommand({ repoRoot: root, directory, descriptorPath: join(root, 'other.json'), files, target: target() }))
      .rejects.toThrow(/descriptor already exists/)
  })

  it('refuses strict lanes that produce an unrecorded raw report and lanes that map nothing', async () => {
    const { root, files } = sampleCheckout()
    const strict = writeDescriptor(root, {
      schemaVersion: 1, name: 'probe', driver: 'scripts/driver.mjs', rejectUnrecorded: true,
      admittedFiles: ['scripts/alpha.mjs', 'scripts/beta.mjs', 'scripts/driver.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: root, directory: join(root, 'layer'), descriptorPath: strict, files, target: target() }))
      .rejects.toThrow(/raw V8 report from an unrecorded pid/)

    const { root: second, files: secondFiles } = sampleCheckout()
    const empty = writeDescriptor(second, {
      schemaVersion: 1, name: 'probe',
      commands: [{ name: 'probe', argv: ['node', '-e', 'console.log("no imports")'] }],
      admittedFiles: ['scripts/beta.mjs'],
    })
    await expect(collectNodeCommand({ repoRoot: second, directory: join(second, 'layer'), descriptorPath: empty, files: secondFiles, target: target() }))
      .rejects.toThrow(/mapped no admitted source/)
  })

  it('refuses a lane manifest whose descriptor, reports or identity were altered', async () => {
    const { root, files } = sampleCheckout()
    const descriptorPath = writeDescriptor(root, directDescriptor())
    const directory = join(root, 'layer')
    await collectNodeCommand({ repoRoot: root, directory, descriptorPath, files, target: target() })
    const manifestPath = join(directory, LANE_MANIFEST)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const admit = async () => admitLayer({ directory, expected: fileDigest(manifestPath), repoRoot: root, target: target(), files, candidate: null })
    expect((await admit()).kind).toBe('node-command')

    expect(await (async () => {
      const drifted = { ...manifest, target: { ...manifest.target, revision: 'deadbeef' } }
      writeFileSync(manifestPath, JSON.stringify(drifted))
      return admit().catch((error: Error) => error.message)
    })()).toMatch(/source revision mismatch/)
    writeFileSync(manifestPath, JSON.stringify(manifest))

    writeFileSync(join(directory, LANE_DESCRIPTOR_FILE), JSON.stringify({ ...directDescriptor(), name: 'other' }))
    expect(await admit().catch((error: Error) => error.message)).toMatch(/descriptor digest mismatch/)
    writeFileSync(join(directory, LANE_DESCRIPTOR_FILE), JSON.stringify(directDescriptor()))

    const coverage = readFileSync(join(directory, 'coverage-final.json'))
    writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify({ 'scripts/alpha.mjs': { s: {} } }))
    expect(await admit().catch((error: Error) => error.message)).toMatch(/evidence digest mismatch/)
    writeFileSync(join(directory, 'coverage-final.json'), coverage)

    const pidFile = readFileSync(join(directory, LANE_PID_FILE))
    writeFileSync(join(directory, LANE_PID_FILE), JSON.stringify({ schemaVersion: 1, lane: 'probe', children: [] }))
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, evidence: { ...manifest.evidence, [LANE_PID_FILE]: fileDigest(join(directory, LANE_PID_FILE)) } }))
    expect(await admit().catch((error: Error) => error.message)).toMatch(/records no direct child/)
    writeFileSync(join(directory, LANE_PID_FILE), pidFile)
    writeFileSync(manifestPath, JSON.stringify(manifest))

    const raw = readFileSync(join(directory, 'raw', manifest.raw[0]!.name))
    writeFileSync(join(directory, 'raw', manifest.raw[0]!.name), '{}')
    expect(await admit().catch((error: Error) => error.message)).toMatch(/raw evidence digest mismatch/)
    writeFileSync(join(directory, 'raw', manifest.raw[0]!.name), raw)

    const packed = { ...manifest, candidate: 'a'.repeat(64) }
    writeFileSync(manifestPath, JSON.stringify(packed))
    expect(await admit().catch((error: Error) => error.message)).toMatch(/cannot attest to a packed candidate/)
    writeFileSync(manifestPath, JSON.stringify(manifest))

    const expectedLane = await admitLayer({ directory, expected: fileDigest(manifestPath), repoRoot: root, target: target(), files, candidate: null, expectedLane: 'probe' })
    expect(expectedLane.lane).toBe('probe')
    expect(await admitLayer({ directory, expected: fileDigest(manifestPath), repoRoot: root, target: target(), files, candidate: null, expectedLane: 'build' })
      .catch((error: Error) => error.message)).toMatch(/lane mismatch/)
  })
})

describe('engine CLI options', () => {
  it('extracts the policy in space form and forwards it to evaluation', async () => {
    expect(parseMainOptions(['inspect', 'index.json', 'x.tgz', '--policy', 'm8-e'])).toEqual({
      positionals: ['inspect', 'index.json', 'x.tgz'], policySpec: 'm8-e', descriptorPath: undefined,
    })
    let captured: Record<string, unknown> | undefined
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      await formalMain(['inspect', 'index.json', 'x.tgz', '--policy', 'm8-e'], {
        evaluate: async (input: Record<string, unknown>) => {
          captured = input
          return {
            manifest: { verdict: 'INCOMPLETE', eligibility: 'INCOMPLETE' },
            history: { coverageGate: { verdict: 'REGRESSION-FAIL', recorded: {}, findings: [] }, historicalMappings: [] },
            changed: {},
          } as never
        },
      })
    } finally {
      log.mockRestore()
    }
    expect(captured).toMatchObject({ policySpec: 'm8-e' })
  })

  it('collects a node-command lane through the federated entry point', async () => {
    const root = checkout()
    execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.test', 'init', '-q'], { cwd: root })
    write(root, 'scripts/alpha.mjs', 'console.log("alpha")\n')
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify({
      manifestVersion: 1, measurement: { provider: 'v8' },
      domains: [{ id: 'engineering', label: 'Engineering', roots: ['scripts'], includes: ['scripts/**/*.mjs'], excludes: [] }],
      outOfLanguageScope: [], nonSourceContent: [{ pattern: 'scripts/**/*.json', reason: 'fixture data' }], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: {
        executableExtensions: ['.mjs', '.ts', '.cjs', '.js', '.jsx', '.tsx'], exclusions: [],
        categories: [
          { id: 'engineering-source', label: 'Engineering', kind: 'executable', patterns: ['scripts/**/*.mjs'], statisticalDomain: { domain: 'engineering', role: 'included' } },
          { id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'fixture' },
        ],
      },
    }))
    const descriptorPath = writeDescriptor(root, {
      schemaVersion: 1, name: 'build',
      commands: [{ name: 'build', argv: ['node', 'scripts/alpha.mjs'] }],
      admittedFiles: ['scripts/alpha.mjs'],
    })
    const manifest = await collectFederatedLayer({ lane: 'build', directory: join(root, 'layer'), descriptorPath, repoRoot: root })
    expect(manifest).toMatchObject({ layer: 'node-command', lane: 'build' })
    await expect(collectFederatedLayer({ lane: 'other', directory: join(root, 'layer2'), descriptorPath, repoRoot: root }))
      .rejects.toThrow(/declares build, not other/)
  })

  it('extracts policy and descriptor options without consuming positional arguments', () => {
    expect(parseMainOptions(['collect', 'build', 'layer', '--descriptor', 'lane.json', '--policy=m8-e'])).toEqual({
      positionals: ['collect', 'build', 'layer'], policySpec: 'm8-e', descriptorPath: 'lane.json',
    })
    expect(parseMainOptions(['inspect', 'index.json', 'candidate.tgz'])).toEqual({
      positionals: ['inspect', 'index.json', 'candidate.tgz'], policySpec: undefined, descriptorPath: undefined,
    })
    expect(() => parseMainOptions(['collect', 'build', 'layer', '--descriptor'])).toThrow(/requires a value/)
    expect(() => parseMainOptions(['collect', 'build', 'layer', '--policy', '--x'])).toThrow(/requires a value/)
    expect(() => parseMainOptions(['collect', 'build', 'layer', '--descriptor='])).toThrow(/--descriptor requires a value/)
    expect(() => parseMainOptions(['collect', 'build', 'layer', '--policy='])).toThrow(/--policy requires a value/)
  })
})

// `rawDocuments` is exercised through the collector, but the CLI test above
// imports the engine which imports the same helper; assert the shared surface
// stays importable for lane consumers.
it('exposes the shared raw evidence inventory', () => {
  const root = checkout()
  mkdirSync(join(root, 'raw'))
  writeFileSync(join(root, 'raw', 'coverage-7-1-0.json'), '{}')
  expect(rawDocuments(root)).toEqual([{ name: 'coverage-7-1-0.json', pid: 7, sha256: fileDigest(join(root, 'raw', 'coverage-7-1-0.json')) }])
  writeFileSync(join(root, 'raw', 'coverage-8-1-0.tmp'), '{}')
  expect(() => rawDocuments(root)).toThrow(/unexpected V8 evidence file/)
  expect(execFileSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' })).toBe('ok')
})
