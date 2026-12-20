import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { coverageOptions } from '../../scripts/coverage/vitest-coverage-options.mjs'
import {
  CANONICAL_MAPPING_CONTRACT, GENERATED_BUNDLE_MAPPING_CONTRACT, LAYER_IDENTITY_VERSION, buildLayerIdentity,
  fileContentIdentity, layerSourceFingerprint, readLayerIdentity, toRepoRelative, writeLayerBundle,
} from '../../scripts/coverage/layers/contract.mjs'
import {
  ScriptSourceError, findSourceMappingUrl, loadScriptSourceMap, resolveMappedSource,
} from '../../scripts/coverage/layers/script-source.mjs'
import { SourceMapError, decodeVlqSegment, parseSourceMap } from '../../scripts/coverage/layers/source-map.mjs'
import {
  changedLineSet, compareCoverageObjects, deserializeObjectIndex, extractCoverageIndex, extractCoverageObjects,
  keyIntersectsLines, serializeObjectIndex,
} from '../../scripts/coverage/coverage-objects.mjs'
import { globToRegExp, isExecutable, isInDomain, resolveScope, toRepoRelative as scopeRelative, walkFiles } from '../../scripts/coverage/scope.mjs'
import { parseArgs as parseCheckArgs, renderJson, renderVerdict } from '../../scripts/coverage/check.mjs'
import {
  classifyTestPlan, computeRunIdentity, invalidateRun, sealRun, validateTestCounts, verifyRunManifest, writeRunManifest,
} from '../../scripts/coverage/run-manifest.mjs'
import { parseArgs as parseCollectArgs } from '../../scripts/coverage/collect.mjs'
import { makeLink } from '../fixtures/link.mjs'

const temporary: string[] = []

/** Create an isolated scratch directory removed after the test. */
function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** Write one file of the scratch tree. */
function write(root: string, name: string, content: string): void {
  const path = join(root, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

/** One valid minimal Source Map v3 document. */
function sourceMap(overrides: Record<string, unknown> = {}) {
  return { version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA', ...overrides }
}

describe('vitest coverage options bridge', () => {
  it('expands the declared scope into provider include and exclude patterns', () => {
    const options = coverageOptions()
    expect(options.provider).toBe('v8')
    expect(options.reportsDirectory).toBe('./coverage')
    expect(options.include).toContain('packages/*/src/**/*.ts')
    expect(options.include).toContain('scripts/coverage/layers/*.mjs')
    expect(options.exclude).toContain('scripts/e2e/m1-web.mjs')
    expect(options).toMatchObject({ clean: true, reportOnFailure: true, allowExternal: false, skipFull: false, thresholds: undefined })
    const withoutExcludes = coverageOptions({ measurement: { provider: 'v8', reportsDirectory: 'coverage', reporters: ['json'] }, domains: [{ includes: ['src/**'], label: 'P' }] } as never)
    expect(withoutExcludes.exclude).toEqual([])
  })
})

describe('layer contract', () => {
  it('normalizes checkout-relative paths across separators', () => {
    expect(toRepoRelative('/repo/scripts/a.mjs', '/repo')).toBe('scripts/a.mjs')
    expect(toRepoRelative('scripts/a.mjs', '/repo')).toBe('scripts/a.mjs')
    expect(toRepoRelative('/other/a.mjs', '/repo/')).toBe('/other/a.mjs')
  })

  it('fingerprints content and file sets independent of ordering', () => {
    const root = scratch('contract-')
    write(root, 'a.mjs', 'export const a = 1\n')
    write(root, 'b.mjs', 'export const b = 2\n')
    expect(fileContentIdentity('a.mjs', root)).toEqual({ file: 'a.mjs', sha256: expect.stringMatching(/^[a-f0-9]{64}$/), bytes: 19 })
    expect(layerSourceFingerprint(['a.mjs', 'b.mjs'], root)).toBe(layerSourceFingerprint(['b.mjs', 'a.mjs'], root))
    write(root, 'b.mjs', 'export const b = 3\n')
    expect(layerSourceFingerprint(['a.mjs', 'b.mjs'], root)).not.toBe(layerSourceFingerprint(['a.mjs'], root))
  })

  it('builds an identity that names the mapping contract and provenance', () => {
    const root = scratch('contract-identity-')
    write(root, 'a.mjs', 'export const a = 1\n')
    const identity = buildLayerIdentity({
      files: ['a.mjs'], repoRoot: root, layer: 'node-v8', provider: 'v8', providerVersion: '4.1.12',
      transformation: 'direct', mappingContract: CANONICAL_MAPPING_CONTRACT, metadata: { lane: 'test' },
    })
    expect(identity).toMatchObject({
      identityVersion: LAYER_IDENTITY_VERSION, provider: 'v8', providerVersion: '4.1.12', transformation: 'direct',
      mappingContract: CANONICAL_MAPPING_CONTRACT, sourceMaps: false, includeUnloadedFiles: false,
      harness: 'node-v8', producedBy: 'scripts/coverage/layers/node-v8', metadata: { lane: 'test' },
      platform: process.platform + '-' + process.arch, node: process.version,
    })
    expect(identity.transformationContract).toEqual({
      provider: 'v8', providerVersion: '4.1.12', transformation: 'direct', sourceMaps: false,
      includeUnloadedFiles: false, mappingContract: CANONICAL_MAPPING_CONTRACT,
    })
    expect(identity.scopeManifestFingerprint).toMatch(/^[a-f0-9]{64}$/)
    const explicit = buildLayerIdentity({
      files: ['a.mjs'], repoRoot: root, layer: 'browser', provider: 'cdp', providerVersion: '1', transformation: 'map',
      mappingContract: GENERATED_BUNDLE_MAPPING_CONTRACT, sourceMaps: true, includeUnloadedFiles: true, scopeManifestFingerprint: 'f'.repeat(64),
    })
    expect(explicit).toMatchObject({ sourceMaps: true, includeUnloadedFiles: true, scopeManifestFingerprint: 'f'.repeat(64) })
  })

  it('writes and reads a layer bundle atomically', () => {
    const root = scratch('contract-bundle-')
    const reportDir = join(root, 'report')
    const identity = { identityVersion: 1, sourceFingerprint: 'a'.repeat(64) }
    expect(writeLayerBundle({ reportDir, coverage: { 'a.mjs': { s: { 0: 1 } } }, identity }))
      .toEqual(['coverage-final.json', 'report-identity.json'])
    expect(JSON.parse(readFileSync(join(reportDir, 'coverage-final.json'), 'utf8'))).toEqual({ 'a.mjs': { s: { 0: 1 } } })
    expect(readLayerIdentity(reportDir)).toEqual(identity)
    expect(readLayerIdentity(join(root, 'absent'))).toBeNull()
    const corrupt = join(root, 'corrupt')
    mkdirSync(corrupt)
    writeFileSync(join(corrupt, 'report-identity.json'), '{')
    expect(readLayerIdentity(corrupt)).toBeNull()
  })
})

describe('script source discovery', () => {
  it('finds the last sourceMappingURL reference only in script comments', () => {
    expect(findSourceMappingUrl('const a = 1\n')).toBeNull()
    expect(findSourceMappingUrl(42 as never)).toBeNull()
    expect(findSourceMappingUrl('//# sourceMappingURL=a.js.map\n')).toBe('a.js.map')
    expect(findSourceMappingUrl('/*# sourceMappingURL=b.js.map */\n')).toBe('b.js.map')
    expect(findSourceMappingUrl('//# sourceMappingURL=first.map\n//# sourceMappingURL=second.map\n')).toBe('second.map')
    expect(findSourceMappingUrl('const url = "sourceMappingURL=not-a-comment"\n')).toBeNull()
  })

  it('loads an inline or sibling map and refuses every unmappable declaration', () => {
    const root = scratch('script-source-')
    const scriptPath = join(root, 'a.mjs')
    expect(loadScriptSourceMap({ scriptPath, source: 'const a = 1\n' })).toMatchObject({ ok: false, code: 'no-source-map' })

    const base64 = Buffer.from(JSON.stringify(sourceMap())).toString('base64')
    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=data:application/json;base64,' + base64 }))
      .toMatchObject({ ok: true, inline: true })
    const encoded = encodeURIComponent(JSON.stringify(sourceMap({ sources: ['b.ts'] })))
    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=data:application/json,' + encoded })).toMatchObject({ ok: true })
    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=data:application/json' }))
      .toMatchObject({ ok: false, code: 'source-map-invalid' })
    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=data:application/json;base64,%%%' }))
      .toMatchObject({ ok: false, code: 'source-map-invalid' })

    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=missing.map' })).toMatchObject({ ok: false, code: 'source-map-missing' })
    write(root, 'broken.map', '{')
    expect(loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=broken.map' })).toMatchObject({ ok: false, code: 'source-map-invalid' })
    write(root, 'good.map', JSON.stringify(sourceMap()))
    const sibling = loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=good.map?cache=1#x' })
    expect(sibling).toMatchObject({ ok: true, inline: false })
    expect(sibling.ok && sibling.mapPath).toBe(join(root, 'good.map'))
    const fileUrl = loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=' + new URL('file://' + join(root, 'good.map')).href })
    expect(fileUrl).toMatchObject({ ok: true })
  })

  it('resolves map sources to local paths without guessing a scheme', () => {
    const mapDir = join(resolve('/repo'), 'dist')
    const mapPath = join(mapDir, 'a.js.map')
    const local = (relative: string) => join(resolve('/repo'), relative)
    expect(resolveMappedSource({ source: '', mapPath })).toBeNull()
    expect(resolveMappedSource({ source: 'https://cdn/a.ts', mapPath })).toBeNull()
    expect(resolveMappedSource({ source: 'webpack://x/a.ts', mapPath })).toBeNull()
    expect(resolveMappedSource({ source: resolve('/abs/a.ts'), mapPath })).toBe(resolve('/abs/a.ts'))
    expect(resolveMappedSource({ source: pathToFileURL(local('src/a.ts')).href, mapPath })).toBe(local('src/a.ts'))
    expect(resolveMappedSource({ source: 'file://host/a.ts', mapPath })).toBe(process.platform === 'win32' ? '\\\\host\\a.ts' : null)
    expect(resolveMappedSource({ source: 'a.ts', mapPath })).toBe(join(mapDir, 'a.ts'))
    expect(resolveMappedSource({ source: 'a.ts', sourceRoot: '../src', mapPath })).toBe(local('src/a.ts'))
    expect(resolveMappedSource({ source: 'a.ts', sourceRoot: pathToFileURL(local('src')).href, mapPath })).toBe(local('src/a.ts'))
    expect(resolveMappedSource({ source: 'a.ts', sourceRoot: 'file://host/src', mapPath })).toBe(process.platform === 'win32' ? '\\\\host\\src\\a.ts' : null)
    expect(resolveMappedSource({ source: 'a.ts', sourceRoot: '', mapPath })).toBe(join(mapDir, 'a.ts'))
  })

  it('exposes a structured script-source failure', () => {
    const error = new ScriptSourceError('source-map-missing', 'missing')
    expect(error).toMatchObject({ name: 'ScriptSourceError', code: 'source-map-missing', message: 'missing' })
  })
})

describe('source map decoder guards', () => {
  it('parses a minimal map and refuses malformed or unsupported documents', () => {
    const map = parseSourceMap(JSON.stringify(sourceMap({ sourcesContent: ['const a = 1'] })))
    expect(map).toMatchObject({ version: 3, file: null, sourceRoot: null, sources: ['a.ts'], names: [], sourcesContent: ['const a = 1'] })
    expect(() => parseSourceMap('{')).toThrow(SourceMapError)
    expect(() => parseSourceMap('[]')).toThrow(/must be a JSON object/)
    expect(() => parseSourceMap({ version: 3, sections: [] })).toThrow(/index maps/)
    expect(() => parseSourceMap({ version: 2, sources: [] })).toThrow(/expected version 3/)
    expect(() => parseSourceMap({ version: 3, sources: [1] })).toThrow(/every source must be a string/)
    expect(() => parseSourceMap({ version: 3, sources: [], names: [1] })).toThrow(/every name must be a string/)
    expect(() => parseSourceMap({ version: 3, sources: ['a'], sourcesContent: ['x', 'y'], mappings: '' })).toThrow(/sourcesContent/)
    expect(() => parseSourceMap({ version: 3 })).toThrow(/mappings|sources/)
  })

  it('decodes VLQ values and refuses invalid segments', () => {
    expect(decodeVlqSegment('AAAA')).toEqual([0, 0, 0, 0])
    expect(decodeVlqSegment('D')).toEqual([-1])
    expect(() => decodeVlqSegment('g')).toThrow(/truncated VLQ/)
    expect(() => decodeVlqSegment('!')).toThrow(/invalid base64 character/)
    expect(() => decodeVlqSegment('gggggggggggggggg')).toThrow(/exceeds the supported range/)
  })
})

describe('coverage object serialization helpers', () => {
  const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })
  const entry = {
    statementMap: { 0: span(1, 0), 1: span(2, 0) },
    s: { 0: 1, 1: 0 },
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } },
    f: { 0: 1 },
    branchMap: { 0: { type: 'if', line: 1, loc: span(1, 0), locations: [span(1, 1), span(1, 2)] } },
    b: { 0: [1, 0] },
  }

  it('extracts and serializes a whole report index, then restores covered keys', () => {
    const index = extractCoverageIndex({ total: {}, '/repo/a.mjs': entry, '/repo/b.mjs': { ...entry, s: { 0: 0, 1: 0 } } }, key => key.replace('/repo/', ''))
    expect([...index.keys()]).toEqual(['a.mjs', 'b.mjs'])
    const files = serializeObjectIndex(index)
    expect(Object.keys(files)).toEqual(['a.mjs', 'b.mjs'])
    expect(files['a.mjs']!.covered.statements).toHaveLength(1)
    expect(files['a.mjs']!.totals.statements).toEqual({ covered: 1, total: 2 })
    const restored = deserializeObjectIndex(files)
    expect(restored.get('a.mjs')!.covered.statements.size).toBe(1)
    expect(deserializeObjectIndex(undefined).size).toBe(0)
    expect(deserializeObjectIndex({}).size).toBe(0)
    const legacy = deserializeObjectIndex({ 'x.mjs': {} })
    expect(legacy.get('x.mjs')).toEqual({ covered: { statements: new Set(), branches: new Set(), functions: new Set(), lines: new Set() }, totals: {}, fingerprints: {} })
  })

  it('extracts empty and sparse coverage without manufacturing objects', () => {
    const empty = extractCoverageObjects({})
    expect(empty).toMatchObject({ statements: { total: 0 }, branches: { total: 0 }, functions: { total: 0 }, lines: { total: 0 } })
    const sparse = extractCoverageObjects({
      statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } },
      branchMap: { 0: { type: 'if', line: 1 } },
      fnMap: { 0: { decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } } },
    })
    expect(sparse.statements.objects[0]).toMatchObject({ count: 0, covered: false })
    expect(sparse.branches.objects).toEqual([])
    expect(sparse.functions.objects[0]).toMatchObject({ name: null, count: 0 })
    expect(sparse.fingerprints.statements).toMatch(/^[a-f0-9]{64}$/)
    const indexed = extractCoverageIndex({ a: { s: {}, statementMap: {}, fnMap: {}, branchMap: {}, f: {}, b: {} } })
    expect([...indexed.keys()]).toEqual(['a'])
  })

  it('records deleted, renamed and unexplained missing baseline files', () => {
    const covered = (key: string) => ({
      covered: { statements: new Set([key]), branches: new Set<string>(), functions: new Set<string>(), lines: new Set<string>() },
      fingerprints: { statements: 'h', branches: 'h', functions: 'h' },
    })
    const current = (key: string) => ({
      statements: { objects: [{ key, covered: true }] }, branches: { objects: [] }, functions: { objects: [] }, lines: { objects: [] },
      fingerprints: { statements: 'h', branches: 'h', functions: 'h' },
    })
    const deleted = compareCoverageObjects({ baseline: new Map([['gone.ts', covered('1:0:1:1')]]), current: new Map(), changes: new Map([['gone.ts', { status: 'deleted' }]] as never) })
    expect(deleted.deletedFiles).toEqual([{ file: 'gone.ts' }])
    const unexplained = compareCoverageObjects({ baseline: new Map([['lost.ts', covered('1:0:1:1')]]), current: new Map() })
    expect(unexplained.deletedFiles[0]).toMatchObject({ file: 'lost.ts', detail: expect.stringContaining('no delete record') })
    const renamed = compareCoverageObjects({
      baseline: new Map([['old.ts', covered('1:0:1:1')]]),
      current: new Map([['new.ts', current('1:0:1:1')]]),
      changes: new Map([['new.ts', { status: 'renamed', basePath: 'old.ts' }]] as never),
    })
    expect(renamed.deletedFiles).toEqual([])
    const absent = compareCoverageObjects({ baseline: new Map(), current: new Map() })
    expect(absent.deletedFiles).toEqual([])
  })

  it('M8E-F17: a five-part branch key never uses statement-range semantics', () => {
    // 'line:type:locationIndex:locationLine:locationColumn'
    expect(keyIntersectsLines('2:if:0:5:3', new Set([2]))).toBe(true) // branch line
    expect(keyIntersectsLines('2:if:0:5:3', new Set([5]))).toBe(true) // its own location line
    expect(keyIntersectsLines('2:if:0:5:3', new Set([4]))).toBe(false) // would be true if treated as range 2..5
    expect(keyIntersectsLines('2:0:5:10', new Set([4]))).toBe(true) // a real statement range still intersects
  })

  it('treats unparsable keys as intersecting and handles all key shapes', () => {
    const lines = new Set([2, 5])
    expect(keyIntersectsLines('2:0:2:10', lines)).toBe(true)
    expect(keyIntersectsLines('1:0:1:10', lines)).toBe(false)
    expect(keyIntersectsLines('2:0:5:10', lines)).toBe(true)
    expect(keyIntersectsLines('2:if:0:5:3', lines)).toBe(true)
    expect(keyIntersectsLines('3:if:0:4:0', lines)).toBe(false)
    expect(keyIntersectsLines('not-a-key', lines)).toBe(true)
    expect(keyIntersectsLines('9', new Set([5]))).toBe(false)
    expect(keyIntersectsLines('2:0', new Set([2]))).toBe(true)
    expect(keyIntersectsLines('9', new Set())).toBe(false)
    const added = new Set([7])
    expect(changedLineSet(added)).toBe(added)
    expect(changedLineSet(undefined)).toEqual(new Set())
  })
})

describe('scope glob and filesystem helpers', () => {
  it('compiles globs with wildcards, braces and escapes', () => {
    expect(globToRegExp('scripts/*.mjs').test('scripts/a.mjs')).toBe(true)
    expect(globToRegExp('scripts/*.mjs').test('scripts/nested/a.mjs')).toBe(false)
    expect(globToRegExp('scripts/**/*.mjs').test('scripts/a.mjs')).toBe(true)
    expect(globToRegExp('scripts/**/*.mjs').test('scripts/a/b.mjs')).toBe(true)
    expect(globToRegExp('packages/*/src/**').test('packages/host/src/x.ts')).toBe(true)
    expect(globToRegExp('src/?.ts').test('src/a.ts')).toBe(true)
    expect(globToRegExp('src/?.ts').test('src/ab.ts')).toBe(false)
    expect(globToRegExp('src/{a,b}.ts').test('src/b.ts')).toBe(true)
    expect(globToRegExp('src/{a,b}.ts').test('src/c.ts')).toBe(false)
    expect(globToRegExp('src/{unclosed.ts').test('src/{unclosed.ts')).toBe(true)
    expect(globToRegExp('src/[ab].ts').test('src/[ab].ts')).toBe(true)
    expect(globToRegExp('src/[ab].ts').test('src/a.ts')).toBe(false)
    expect(globToRegExp('src/a+b.ts').test('src/a+b.ts')).toBe(true)
    expect(globToRegExp('src/a+b.ts').test('src/aab.ts')).toBe(false)
  })

  it('walks only regular repository files and skips dependency directories', () => {
    const root = scratch('scope-walk-')
    write(root, 'scripts/a.mjs', 'export const a = 1\n')
    write(root, 'packages/host/src/b.ts', 'export const b = 1\n')
    write(root, 'node_modules/pkg/index.js', 'module.exports = 1\n')
    mkdirSync(join(root, 'scripts', 'nested'))
    expect(walkFiles(root, root)).toEqual(['packages/host/src/b.ts', 'scripts/a.mjs'])
    expect(walkFiles(join(root, 'absent'), root)).toEqual([])
    expect(isExecutable('a.mjs')).toBe(true)
    expect(isExecutable('a.tsx')).toBe(true)
    expect(isExecutable('a.json')).toBe(false)
    expect(scopeRelative(join(root, 'scripts/a.mjs'), root)).toBe('scripts/a.mjs')
  })
})

describe('command line parsing for collect and check', () => {
  it('parses the collect flags and refuses malformed ones', () => {
    expect(parseCollectArgs(['--write-baseline', '--allow-diagnostic', '--scope-only', '--report-dir', 'out'])).toEqual({
      reportDir: 'out', writeBaseline: true, scopeOnly: true, allowDiagnostic: true,
    })
    expect(parseCollectArgs(['--report-dir=out']).reportDir).toBe('out')
    expect(() => parseCollectArgs(['--report-dir'])).toThrow(/requires a value/)
    expect(() => parseCollectArgs(['--bogus'])).toThrow(/unknown argument/)
  })

  it('parses the check flags in both space and equals forms', () => {
    expect(parseCheckArgs(['--base', 'HEAD', '--baseline', 'b.json'])).toMatchObject({ baseRevision: 'HEAD', baselinePath: 'b.json' })
    expect(parseCheckArgs(['--base=HEAD~1', '--baseline=b.json'])).toMatchObject({ baseRevision: 'HEAD~1', baselinePath: 'b.json' })
    expect(() => parseCheckArgs(['--base'])).toThrow(/requires a revision/)
    expect(() => parseCheckArgs(['--base', '--json'])).toThrow(/requires a revision/)
    expect(() => parseCheckArgs(['--baseline'])).toThrow(/requires a path/)
    expect(() => parseCheckArgs(['--baseline', '--json'])).toThrow(/requires a path/)
  })
})

describe('check result rendering', () => {
  /** One synthetic result with every optional rendering branch populated. */
  function result() {
    return {
      verdict: 'REGRESSION-FAIL',
      exitCode: 1,
      baseline: { display: 'BASELINE = ACCEPTED', runId: 'run-1', path: 'baseline.json', accepted: true, label: 'ACCEPTED' },
      coverageGate: { verdict: 'REGRESSION-FAIL', recorded: { regressions: 1 } },
      completionGate: {
        verdict: 'FAIL', zeroDenominator: 'domain', requiredLanes: ['vitest'], presentLanes: ['vitest'], missingLanes: [],
        domains: [{ id: 'product', files: { total: 1, measured: 1 }, metrics: { statements: { covered: 1, total: 2 } } }],
        problems: [{ code: 'file-metric-deficit', file: 'a.ts', metric: 'statements', detail: '1 covered' }],
        reportedSeparately: true, neverSubstituted: true,
      },
      testExecutionGate: { status: 'PASS', exitCode: 0, counts: { total: 1 }, formal: true, reportedSeparately: true, neverSubstituted: true },
      identity: { status: 'sealed', runId: 'run-1', manifestPath: 'coverage/run-manifest.json', problems: [{ code: 'identity-mismatch' }] },
      pairing: {
        mode: 'base', base: 'abc', verified: true, problems: [{ code: 'pairing-note' }], unverifiedFiles: ['a.ts'],
        scope: { policy: { same: true, currentFingerprint: 'p' }, historical: { universeFingerprint: 'u', files: 1, present: 1, provenDeleted: [], provenRenamed: [], missing: [] } },
      },
      report: {
        domains: {
          product: {
            id: 'product', fileCount: 1, measuredFileCount: 1,
            statements: { covered: 1, total: 2, pct: 50, complete: false },
            branches: { covered: 0, total: 0, pct: 100, complete: true },
            functions: { covered: 1, total: 1, pct: 100, complete: true },
            lines: { covered: 1, total: 2, pct: 50, complete: false },
          },
        },
      },
      historicalMappings: [{ file: 'a.ts', metric: 'statements', baselineKey: '1:0:1:1', targetKey: '2:0:2:1', count: 1 }],
      coverage: {
        regressions: [], anomalies: [], unverified: [{ file: 'a.ts', metric: 'statements', key: '1:0:1:1', reason: 'rewritten' }],
        deletedObjects: [{ file: 'a.ts', metric: 'statements', key: '1:0:1:1' }], deletedFiles: [{ file: 'b.ts' }],
        addedFiles: [{ file: 'c.ts' }], addedObjects: [],
      },
      findings: [{ code: 'object-regression' }],
    }
  }

  it('renders every gate, problem and coverage detail without conflating gates', () => {
    const lines = renderVerdict(result() as never)
    const text = lines.join('\n')
    expect(text).toContain('product: files=1 measured=1')
    expect(text).toContain('statements 1/2 (50.00%)')
    expect(text).toContain('BASELINE = ACCEPTED')
    expect(text).toContain('completion gate (exact 100%): FAIL')
    expect(text).toContain('completion file-metric-deficit')
    expect(text).toContain('UNVERIFIED objects: 1')
    expect(text).toContain('exact historical mappings: 1')
    expect(text).toContain('recorded deletion: file b.ts')
    expect(text).toContain('recorded deleted/rewritten objects: 1')
    expect(text).toContain('recorded added files: c.ts')
    expect(text).toContain('identity problem:')
    expect(text).toContain('pairing problem:')
    expect(text).toContain('scope policy identity: UNCHANGED')
    expect(text).toContain('verdict: REGRESSION-FAIL (exit 1)')
    const json = JSON.parse(renderJson(result() as never))
    expect(json).toMatchObject({
      verdict: 'REGRESSION-FAIL', exitCode: 1, coverageCounts: { regressions: 1 },
      completionGate: { verdict: 'FAIL' },
    })
    expect(json.acceptedInvalidHistoricalAnchors).toEqual([])
    expect(json.unverified).toHaveLength(1)
  })

  it('renders a result with no baseline and no pairing', () => {
    const bare = result()
    bare.baseline = null
    bare.pairing = { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: 0 }
    bare.completionGate = null
    bare.identity.problems = []
    bare.coverage.unverified = []
    bare.coverage.deletedObjects = []
    bare.coverage.deletedFiles = []
    bare.coverage.addedFiles = []
    bare.historicalMappings = []
    const text = renderVerdict(bare as never).join('\n')
    expect(text).toContain('BASELINE = NONE')
    expect(text).not.toContain('completion gate (exact 100%)')
    expect(text).not.toContain('UNVERIFIED objects')
    expect(text).not.toContain('baseline pairing')
  })
})


describe('scope resolution problems', () => {
  /** A scratch checkout with a minimal audit block for resolveScope. */
  function tree(files: string[]): string {
    const root = scratch('scope-resolve-')
    for (const file of files) write(root, file, 'export const value = 1\n')
    return root
  }

  /** A manifest whose single product domain owns src. */
  function manifest(overrides: Record<string, unknown> = {}) {
    return {
      manifestVersion: 1,
      measurement: { provider: 'v8' },
      domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/*.ts'], excludes: [] }],
      outOfLanguageScope: [], nonSourceContent: [],
      plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: { executableExtensions: [], exclusions: [], categories: [{ id: 'content', label: 'C', kind: 'both', patterns: ['**'], reason: 'fixture' }] },
      ...overrides,
    }
  }

  it('refuses overlapping domains and unclassified executable files', () => {
    const root = tree(['src/a.ts'])
    const overlap = resolveScope({
      manifest: manifest({
        domains: [
          { id: 'product', label: 'P', roots: ['src'], includes: ['src/*.ts'], excludes: [] },
          { id: 'engineering', label: 'E', roots: ['src'], includes: ['src/*.ts'], excludes: [] },
        ],
      }),
      repoRoot: root,
    })
    expect(overlap.problems).toContainEqual(expect.objectContaining({ kind: 'domain-overlap', file: 'src/a.ts', domains: ['product', 'engineering'] }))
    const unclassified = resolveScope({ manifest: manifest(), repoRoot: tree(['src/a.mjs']) })
    expect(unclassified.problems).toContainEqual(expect.objectContaining({ kind: 'unclassified', file: 'src/a.mjs' }))
  })

  it('refuses invalid and stale planned declarations', () => {
    const root = tree(['src/a.ts'])
    const invalid = resolveScope({ manifest: manifest({ plannedScopeDeclarations: [{ kind: 'bogus', pattern: 'src/x.ts' }] }), repoRoot: root })
    expect(invalid.problems).toContainEqual(expect.objectContaining({ kind: 'invalid-planned-declaration' }))
    const stale = resolveScope({ manifest: manifest({ plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/absent.ts' }] }), repoRoot: root })
    expect(stale.problems).toContainEqual(expect.objectContaining({ kind: 'stale-planned-declaration', pattern: 'src/absent.ts' }))
    const planned = resolveScope({
      manifest: manifest({
        domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/*.ts', 'src/future.ts'], excludes: [] }],
        plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/future.ts' }],
      }),
      repoRoot: root,
    })
    expect(planned.problems).toEqual([])
  })

  it('answers domain membership and refuses an unknown domain', () => {
    const scope = manifest()
    expect(isInDomain(scope, 'product', 'src/a.ts')).toBe(true)
    expect(isInDomain(scope, 'product', 'scripts/a.mjs')).toBe(false)
    const excluded = manifest({ domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/*.ts'], excludes: [{ pattern: 'src/skip.ts', reason: 'x' }] }] })
    expect(isInDomain(excluded, 'product', 'src/skip.ts')).toBe(false)
    expect(() => isInDomain(scope, 'absent', 'src/a.ts')).toThrow(/unknown coverage domain/)
  })

  it('does not follow symbolic links while walking the tree', () => {
    const root = tree(['src/a.ts', 'src/nested/b.ts'])
    writeFileSync(join(root, 'src', 'target.txt'), 'x')
    if (process.platform === 'win32') makeLink(join(root, 'src', 'target.txt'), join(root, 'src', 'link.txt'))
    else execFileSync('ln', ['-s', join(root, 'src', 'target.txt'), join(root, 'src', 'link.txt')])
    const files = walkFiles(join(root, 'src'), root)
    expect(files).toContain('src/target.txt')
    expect(files).not.toContain('src/link.txt')
  })
})

describe('run manifest refusals', () => {
  /** A scratch Git checkout with the identity inputs computeRunIdentity needs. */
  function checkout(): string {
    const root = scratch('manifest-refusals-')
    execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify({
      manifestVersion: 1, measurement: { provider: 'v8' }, domains: [],
      outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: [] },
      wholeRepositoryAudit: { executableExtensions: [], exclusions: [], categories: [{ id: 'c', label: 'C', kind: 'both', patterns: ['**'], reason: 'fixture' }] },
    }))
    return root
  }

  it('classifies forwarded selectors and refuses malformed ones', () => {
    expect(classifyTestPlan([])).toMatchObject({ kind: 'full-suite', reasons: [] })
    expect(classifyTestPlan([''])).toMatchObject({ kind: 'unsupported', reasons: [{ code: 'empty-forwarded-argument' }] })
    expect(classifyTestPlan(['--only'])).toMatchObject({ kind: 'partial', reasons: [{ code: 'only-selection' }] })
    expect(classifyTestPlan(['--bail=1'])).toMatchObject({ kind: 'partial', reasons: [{ code: 'early-exit' }] })
    expect(classifyTestPlan(['--setupFiles=x'])).toMatchObject({ kind: 'unsupported', reasons: [{ code: 'harness-override' }] })
    expect(classifyTestPlan(['--environment=jsdom'])).toMatchObject({ kind: 'unsupported' })
    expect(classifyTestPlan(['--pool=forks'])).toMatchObject({ kind: 'unsupported' })
    expect(classifyTestPlan(['--globalSetup=x'])).toMatchObject({ kind: 'unsupported' })
    expect(classifyTestPlan(['-c', 'other.config.ts'])).toMatchObject({ kind: 'partial', reasons: [{ code: 'config-replacement' }, { code: 'test-file-selection' }] })
    expect(classifyTestPlan(['--reporter=json'])).toMatchObject({ kind: 'unsupported' })
    expect(classifyTestPlan(['--watch'])).toMatchObject({ kind: 'unsupported' })
    expect(classifyTestPlan(['--mystery'])).toMatchObject({ kind: 'unsupported', reasons: [{ code: 'unclassified-forwarded-argument' }] })
    expect(classifyTestPlan(['tests/x.spec.ts'])).toMatchObject({ kind: 'partial' })
  })

  it('validates self-consistent test counts', () => {
    const valid = { testFiles: 1, testSuites: 1, total: 1, passed: 1, failed: 0, skipped: 0, todo: 0, success: true }
    expect(validateTestCounts(valid)).toEqual([])
    expect(validateTestCounts(null)).toEqual([expect.objectContaining({ code: 'test-counts-unavailable' })])
    expect(validateTestCounts({ ...valid, testFiles: 0 })).toContainEqual(expect.objectContaining({ code: 'test-counts-empty' }))
    expect(validateTestCounts({ ...valid, total: 0, passed: 0 })).toContainEqual(expect.objectContaining({ code: 'test-counts-empty' }))
    expect(validateTestCounts({ ...valid, total: 2 })).toContainEqual(expect.objectContaining({ code: 'test-counts-inconsistent' }))
    expect(validateTestCounts({ ...valid, success: 'yes' })).toContainEqual(expect.objectContaining({ code: 'test-counts-inconsistent' }))
    expect(validateTestCounts({ ...valid, success: false })).toContainEqual(expect.objectContaining({ code: 'test-counts-inconsistent' }))
    expect(validateTestCounts({ ...valid, passed: -1 })).toContainEqual(expect.objectContaining({ code: 'test-counts-inconsistent' }))
  })

  it('refuses sealing without a start manifest and invalidating an absent run', () => {
    const root = checkout()
    expect(() => sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0 })).toThrow(/without its start manifest/)
    expect(invalidateRun({ repoRoot: root, reportDir: 'coverage', code: 'x' })).toBeNull()
  })

  it('refuses unsupported, invalidated and report-less manifests', () => {
    const root = checkout()
    const identity = computeRunIdentity({ repoRoot: root })
    writeRunManifest(join(root, 'v2'), { manifestVersion: 2, status: 'sealed', identity, reports: {} })
    expect(verifyRunManifest({ repoRoot: root, reportDir: 'v2' }).problems).toContainEqual(expect.objectContaining({ code: 'manifest-version-unsupported' }))
    writeRunManifest(join(root, 'invalid'), { manifestVersion: 1, status: 'invalidated', identity, reports: {}, invalidatedReason: { code: 'aborted' } })
    expect(verifyRunManifest({ repoRoot: root, reportDir: 'invalid' }).problems)
      .toContainEqual(expect.objectContaining({ code: 'manifest-invalidated' }))
    writeRunManifest(join(root, 'sealed'), { manifestVersion: 1, status: 'sealed', identity, reports: {} })
    expect(verifyRunManifest({ repoRoot: root, reportDir: 'sealed' }).problems)
      .toEqual(expect.arrayContaining([expect.objectContaining({ code: 'report-missing', file: 'coverage-final.json' })]))
  })

  it('walks the harness roots without entering dependency or Git directories', () => {
    const root = checkout()
    write(root, 'tests/a.spec.ts', 'export const a = 1\n')
    write(root, 'tests/nested/b.spec.ts', 'export const b = 1\n')
    write(root, 'tests/node_modules/pkg/index.js', 'module.exports = 1\n')
    write(root, 'tests/.git/config', '[core]\n')
    mkdirSync(join(root, 'tests', 'empty-dir'))
    const identity = computeRunIdentity({ repoRoot: root })
    expect(identity.testHarnessFingerprint).toMatch(/^[a-f0-9]{64}$/)
    write(root, 'tests/nested/b.spec.ts', 'export const b = 2\n')
    expect(computeRunIdentity({ repoRoot: root }).testHarnessFingerprint).not.toBe(identity.testHarnessFingerprint)
  })
})
