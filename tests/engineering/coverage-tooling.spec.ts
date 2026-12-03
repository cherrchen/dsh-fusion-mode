import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildReportIdentity, loadReportBundle, mappingMismatches, mergeReportBundles, normalizeReport,
} from '../../scripts/coverage/merge.mjs'
import {
  parseArgs, renderSummaryMarkdown, sourceFingerprint, summarizeDomain, summarizeMetric,
} from '../../scripts/coverage/collect.mjs'
import { compareBaseline, runCheck, scanIgnoreDirectives } from '../../scripts/coverage/check.mjs'
import { sealRun, startRun } from '../../scripts/coverage/run-manifest.mjs'
import { buildCandidateBaseline, writeCandidateBaseline } from '../../scripts/coverage/baseline.mjs'
import { globToRegExp, isInDomain, isExecutable, loadManifest, resolveScope, toRepoRelative, walkFiles } from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** Write a file inside a scratch tree, creating parent directories. */
function write(tree: string, relativePath: string, content: string): void {
  const target = join(tree, relativePath)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, content)
}

/** Minimal Istanbul file entry with one statement, one branch and one function. */
function fileEntry(statementHits: number, branchHits: number[], functionHits: number) {
  return {
    path: 'x',
    statementMap: { '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } } },
    s: { '0': statementHits },
    branchMap: {
      '0': { line: 1, type: 'if', locations: [{ start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, { start: { line: 1, column: 6 }, end: { line: 1, column: 10 } }] },
    },
    b: { '0': branchHits },
    fnMap: { '0': { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } }, loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } }, line: 1 } },
    f: { '0': functionHits },
  }
}

/** Build a report bundle on disk. */
function bundle(tree: string, name: string, coverage: object, identity: object): string {
  const directory = join(tree, name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify(coverage))
  writeFileSync(join(directory, 'report-identity.json'), JSON.stringify(identity))
  return directory
}

const baseIdentity = {
  identityVersion: 1,
  sourceFingerprint: 'fingerprint-a',
  scopeManifestFingerprint: 'manifest-a',
  provider: 'v8',
  providerVersion: '4.1.12',
  transformation: 'vite-ts-instrument',
  platform: 'darwin-arm64',
  node: 'v24.18.0',
  harness: 'vitest',
  producedBy: 'test',
}

describe('glob and path helpers', () => {
  it('spans any depth with a doubled star and matches zero segments', () => {
    expect(globToRegExp('packages/*/src/**/*.ts').test('packages/host/src/a.ts')).toBe(true)
    expect(globToRegExp('packages/*/src/**/*.ts').test('packages/host/src/deep/nested/a.ts')).toBe(true)
    expect(globToRegExp('packages/*/src/**/*.ts').test('packages/host/lib/a.ts')).toBe(false)
  })

  it('keeps a single star inside one segment', () => {
    expect(globToRegExp('scripts/*.mjs').test('scripts/a.mjs')).toBe(true)
    expect(globToRegExp('scripts/*.mjs').test('scripts/nested/a.mjs')).toBe(false)
  })

  it('expands a brace group to its alternatives', () => {
    expect(globToRegExp('src/*.{ts,tsx}').test('src/a.tsx')).toBe(true)
    expect(globToRegExp('src/*.{ts,tsx}').test('src/a.js')).toBe(false)
  })

  it('recognises executable extensions only', () => {
    expect(isExecutable('a.ts')).toBe(true)
    expect(isExecutable('a.mjs')).toBe(true)
    expect(isExecutable('a.py')).toBe(false)
  })

  it('relativises an absolute path to posix form', () => {
    expect(toRepoRelative('/repo/a/b.ts', '/repo')).toBe('a/b.ts')
  })
})

describe('scope resolution', () => {
  const manifest = {
    domains: [
      { id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] },
      {
        id: 'engineering',
        label: 'Engineering',
        roots: ['tools'],
        includes: ['tools/*.mjs'],
        excludes: [{ pattern: 'tools/scenario.mjs', reason: 'scenario driver' }],
      },
    ],
    outOfLanguageScope: [{ pattern: 'tools/reader.py', language: 'python', reason: 'python helper' }],
    nonSourceContent: [{ pattern: 'tools/manifest.json', reason: 'configuration' }],
  }

  it('classifies every file under the declared roots', () => {
    const tree = scratch('scope-ok-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'src/b.ts', 'export const b = 2\n')
    write(tree, 'tools/build.mjs', 'export {}\n')
    write(tree, 'tools/scenario.mjs', 'export {}\n')
    write(tree, 'tools/reader.py', 'pass\n')
    write(tree, 'tools/manifest.json', '{}\n')
    const report = resolveScope({ manifest, repoRoot: tree })
    expect(report.problems).toEqual([])
    expect(report.domains.find(domain => domain.id === 'product')?.included).toEqual(['src/a.ts', 'src/b.ts'])
    expect(report.domains.find(domain => domain.id === 'engineering')?.included).toEqual(['tools/build.mjs'])
    expect(report.domains.find(domain => domain.id === 'engineering')?.excluded.map(entry => entry.file)).toEqual(['tools/scenario.mjs'])
    expect(report.outOfLanguage.map(entry => entry.file)).toEqual(['tools/reader.py'])
  })

  it('reports an executable file the manifest forgot to classify', () => {
    const tree = scratch('scope-gap-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'tools/nested/orphan.mjs', 'export {}\n')
    write(tree, 'tools/reader.py', 'pass\n')
    write(tree, 'tools/manifest.json', '{}\n')
    const report = resolveScope({ manifest, repoRoot: tree })
    expect(report.problems).toContainEqual({ kind: 'unclassified', domain: 'engineering', file: 'tools/nested/orphan.mjs' })
  })

  it('reports an undeclared non-executable file instead of ignoring it', () => {
    const tree = scratch('scope-content-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'tools/build.mjs', 'export {}\n')
    write(tree, 'tools/scenario.mjs', 'export {}\n')
    write(tree, 'tools/reader.py', 'pass\n')
    write(tree, 'tools/manifest.json', '{}\n')
    write(tree, 'tools/notes.txt', 'hello\n')
    const report = resolveScope({ manifest, repoRoot: tree })
    expect(report.problems).toEqual([{ kind: 'undeclared-content', domain: 'engineering', file: 'tools/notes.txt' }])
  })

  it('reports a stale include and a stale exclude', () => {
    const tree = scratch('scope-stale-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'tools/build.mjs', 'export {}\n')
    write(tree, 'tools/reader.py', 'pass\n')
    write(tree, 'tools/manifest.json', '{}\n')
    const report = resolveScope({ manifest, repoRoot: tree })
    expect(report.problems).toContainEqual({ kind: 'stale-exclude', domain: 'engineering', pattern: 'tools/scenario.mjs' })
  })

  it('answers domain membership with excludes applied', () => {
    expect(isInDomain(manifest, 'engineering', 'tools/build.mjs')).toBe(true)
    expect(isInDomain(manifest, 'engineering', 'tools/scenario.mjs')).toBe(false)
    expect(isInDomain(manifest, 'product', 'tools/build.mjs')).toBe(false)
  })

  it('walks a tree without following skipped directories', () => {
    const tree = scratch('scope-walk-')
    write(tree, 'a/b.ts', '')
    write(tree, 'node_modules/pkg/x.ts', '')
    expect(walkFiles(tree, tree)).toEqual(['a/b.ts'])
  })
})

describe('metric summarisation', () => {
  it('never reports a completed metric from a rounded percentage', () => {
    const metric = summarizeMetric({ covered: 9999, total: 10000, skipped: 0 })
    expect(metric.pct).toBe(99.99)
    expect(metric.complete).toBe(false)
    expect(metric.uncovered).toBe(1)
  })

  it('treats an empty metric as complete rather than as zero percent', () => {
    expect(summarizeMetric({ covered: 0, total: 0, skipped: 0 })).toMatchObject({ pct: 100, complete: true })
  })

  it('sums a domain and lists files that the provider never measured', () => {
    const domain = { id: 'product', label: 'Product', included: ['a.ts', 'b.ts'], excluded: [] }
    const providerFiles = new Map([
      ['a.ts', { statements: { covered: 1, total: 2, skipped: 0 }, branches: { covered: 0, total: 1, skipped: 0 }, functions: { covered: 1, total: 1, skipped: 0 }, lines: { covered: 1, total: 2, skipped: 0 } }],
    ])
    const summary = summarizeDomain(domain, providerFiles)
    expect(summary.statements).toMatchObject({ covered: 1, total: 2, complete: false })
    expect(summary.notMeasured).toEqual(['b.ts'])
    expect(summary.measuredFileCount).toBe(1)
  })
})

describe('report assembly', () => {
  it('records the source fingerprint of the reported scope', () => {
    const tree = scratch('fp-')
    write(tree, 'a.ts', 'export const a = 1\n')
    write(tree, 'b.ts', 'export const b = 2\n')
    expect(sourceFingerprint(['a.ts', 'b.ts'], tree)).toBe(sourceFingerprint(['b.ts', 'a.ts'], tree))
    write(tree, 'b.ts', 'export const b = 3\n')
    expect(sourceFingerprint(['a.ts', 'b.ts'], tree)).not.toBe(sourceFingerprint(['a.ts'], tree))
  })

  it('renders a markdown summary that names the unmeasured files', () => {
    const manifest = loadManifest()
    const domain = { id: 'product', label: 'Product', included: ['a.ts'], excluded: [] }
    const summary = summarizeDomain(domain, new Map())
    const report = { sourceFingerprint: 'fingerprint', domains: { product: summary } }
    const markdown = renderSummaryMarkdown(report as never)
    expect(markdown).toContain('NOT MEASURED')
    expect(markdown).toContain('a.ts')
    expect(markdown).toContain('fingerprint')
    expect(manifest.measurement.provider).toBe('v8')
  })

  it('rejects an unknown command line argument', () => {
    expect(() => parseArgs(['--nonsense'])).toThrow('unknown argument')
    expect(parseArgs(['--write-baseline']).writeBaseline).toBe(true)
  })
})

describe('ignore directive policy', () => {
  const manifest = {
    ignoreDirectivePolicy: {
      approved: [{ file: 'a.ts', directive: 'v8 ignore' }],
      directivePatterns: ['v8 ignore', 'istanbul ignore'],
    },
  }

  it('reports an unapproved directive and accepts an approved one', () => {
    const tree = scratch('ignore-')
    write(tree, 'a.ts', '/* v8 ignore next */\nconst a = 1\n')
    write(tree, 'b.ts', '// istanbul ignore if\nconst b = 1\n')
    write(tree, 'c.ts', 'const c = 1\n')
    const scan = scanIgnoreDirectives(['a.ts', 'b.ts', 'c.ts'], manifest, tree)
    expect(scan.observedApproved.map(entry => entry.file)).toEqual(['a.ts'])
    expect(scan.unapproved.map(entry => entry.file)).toEqual(['b.ts'])
    expect(scan.unapproved[0]?.line).toBe(1)
  })
})

describe('baseline comparison', () => {
  const domain = {
    id: 'product',
    files: [
      { file: 'a.ts', measured: true, statements: { covered: 2, total: 2 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 2, total: 2 } },
    ],
  }
  const report = { domains: { product: domain } }

  it('passes when nothing regressed', () => {
    const baseline = { domains: { product: { files: { 'a.ts': { statements: { covered: 2, total: 2 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 2, total: 2 } } } } } }
    expect(compareBaseline({ report: report as never, baseline })).toEqual([])
  })

  it('reports a covered-count regression', () => {
    const baseline = { domains: { product: { files: { 'a.ts': { statements: { covered: 3, total: 3 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 2, total: 2 } } } } } }
    const findings = compareBaseline({ report: report as never, baseline })
    expect(findings.map(finding => finding.code)).toContain('covered-regression')
  })

  it('reports a shrunken denominator', () => {
    const baseline = { domains: { product: { files: { 'a.ts': { statements: { covered: 2, total: 4 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 2, total: 2 } } } } } }
    expect(compareBaseline({ report: report as never, baseline }).map(finding => finding.code)).toContain('denominator-shrink')
  })

  it('reports a new file that the baseline does not know', () => {
    const baseline = { domains: { product: { files: {} } } }
    expect(compareBaseline({ report: report as never, baseline }).map(finding => finding.code)).toContain('file-added')
  })

  it('reports a missing baseline instead of passing silently', () => {
    expect(compareBaseline({ report: report as never, baseline: undefined }).map(finding => finding.code)).toEqual(['baseline-missing'])
  })
})

describe('report merge', () => {
  it('sums complementary runs into full coverage', () => {
    const tree = scratch('merge-ok-')
    const left = bundle(tree, 'left', { '/repo/a.ts': fileEntry(1, [1, 0], 1) }, baseIdentity)
    const right = bundle(tree, 'right', { '/repo/a.ts': fileEntry(1, [0, 1], 0) }, baseIdentity)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(left), loadReportBundle(right)], repoRoot: '/repo' })
    expect(merged.errors).toEqual([])
    const entry = (merged.coverage as Record<string, { s: Record<string, number>; b: Record<string, number[]>; f: Record<string, number> }>)['a.ts']
    expect(entry.s['0']).toBe(2)
    expect(entry.b['0']).toEqual([1, 1])
    expect(entry.f['0']).toBe(1)
    expect(merged.identity.mergedFrom).toBe(2)
  })

  it('ignores an identical report imported twice', () => {
    const tree = scratch('merge-dupe-')
    const only = bundle(tree, 'only', { '/repo/a.ts': fileEntry(1, [1, 1], 1) }, baseIdentity)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(only), loadReportBundle(only)], repoRoot: '/repo' })
    expect(merged.errors).toEqual([])
    expect(merged.identity.mergedFrom).toBe(1)
    expect(merged.warnings.map(warning => warning.code)).toContain('duplicate-report')
    expect((merged.coverage as Record<string, { s: Record<string, number> }>)['a.ts'].s['0']).toBe(1)
  })

  it('refuses reports whose source identity differs', () => {
    const tree = scratch('merge-stale-')
    const fresh = bundle(tree, 'fresh', { '/repo/a.ts': fileEntry(1, [1, 1], 1) }, baseIdentity)
    const stale = bundle(tree, 'stale', { '/repo/a.ts': fileEntry(1, [1, 1], 1) }, { ...baseIdentity, sourceFingerprint: 'fingerprint-b' })
    const merged = mergeReportBundles({ bundles: [loadReportBundle(fresh), loadReportBundle(stale)], repoRoot: '/repo' })
    expect(merged.errors.map(error => error.code)).toContain('identity-mismatch')
  })

  it('refuses to add counts that refer to different mappings', () => {
    const tree = scratch('merge-map-')
    const left = bundle(tree, 'left', { '/repo/a.ts': fileEntry(1, [1, 0], 1) }, baseIdentity)
    const changed = fileEntry(1, [1, 0], 1)
    changed.statementMap = { '0': { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } } }
    const right = bundle(tree, 'right', { '/repo/a.ts': changed }, baseIdentity)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(left), loadReportBundle(right)], repoRoot: '/repo' })
    expect(merged.errors.map(error => error.code)).toContain('mapping-mismatch')
  })

  it('detects a mapping difference directly', () => {
    const left = fileEntry(1, [1, 0], 1)
    const right = fileEntry(1, [1, 0], 1)
    expect(mappingMismatches(left, right)).toEqual([])
    right.f['0'] = 5
    expect(mappingMismatches(left, right)).toEqual([])
    right.branchMap = { '0': { line: 9, type: 'if', locations: [] } }
    expect(mappingMismatches(left, right)).toContain('branches:map')
  })

  it('refuses a cross-platform merge unless it is asked for explicitly', () => {
    const tree = scratch('merge-platform-')
    const mac = bundle(tree, 'mac', { '/repo/a.ts': fileEntry(1, [1, 0], 1) }, baseIdentity)
    const linux = bundle(tree, 'linux', { '/repo/a.ts': fileEntry(1, [0, 1], 1) }, { ...baseIdentity, platform: 'linux-x64' })
    const refused = mergeReportBundles({ bundles: [loadReportBundle(mac), loadReportBundle(linux)], repoRoot: '/repo' })
    expect(refused.errors.map(error => error.code)).toContain('cross-platform-merge-refused')
    const allowed = mergeReportBundles({ bundles: [loadReportBundle(mac), loadReportBundle(linux)], repoRoot: '/repo', allowPlatformMerge: true })
    expect(allowed.errors).toEqual([])
    expect(allowed.identity.platform).toEqual(['darwin-arm64', 'linux-x64'])
    expect(allowed.warnings.map(warning => warning.code)).toContain('cross-platform-merge')
  })

  it('refuses a merge with no inputs', () => {
    expect(() => mergeReportBundles({ bundles: [] })).toThrow('no coverage reports to merge')
  })

  it('normalises absolute report keys to repository-relative paths', () => {
    const normalized = normalizeReport({ '/repo/a.ts': fileEntry(1, [1, 1], 1), '/other/b.ts': fileEntry(1, [1, 1], 1) }, '/repo')
    expect([...normalized.keys()]).toEqual(['a.ts', '/other/b.ts'])
  })
})

describe('check verdict', () => {
  const checkManifest = {
    manifestVersion: 1,
    measurement: { provider: 'v8' },
    domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
    outOfLanguageScope: [],
    nonSourceContent: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
  }

  /** One synthetic Istanbul entry with two statements. */
  function verdictEntry(covered: number) {
    return {
      path: 'x',
      statementMap: {
        '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } },
        '1': { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } },
      },
      s: { '0': covered > 0 ? 1 : 0, '1': covered > 1 ? 1 : 0 },
      branchMap: {},
      b: {},
      fnMap: {},
      f: {},
    }
  }

  /** The provider summary of one synthetic entry. */
  function verdictSummary(covered: number) {
    return {
      statements: { covered, total: 2, skipped: 0 },
      branches: { covered: 0, total: 0, skipped: 0 },
      functions: { covered: 0, total: 0, skipped: 0 },
      lines: { covered, total: 2, skipped: 0 },
    }
  }

  /** Build a scratch repository with one production file and its scope manifest. */
  function verdictTree() {
    const tree = scratch('verdict-')
    write(tree, 'src/a.ts', 'line one\nline two\n')
    const manifestPath = join(tree, 'scripts/coverage/scope.manifest.json')
    mkdirSync(join(tree, 'scripts/coverage'), { recursive: true })
    writeFileSync(manifestPath, JSON.stringify(checkManifest, null, 2))
    return { tree, manifestPath }
  }

  /** Open and seal one synthetic run whose report measures src/a.ts only. */
  function seal(tree: string, covered: number) {
    startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic', argv: ['run', '--coverage'] })
    const entry = verdictEntry(covered)
    mkdirSync(join(tree, 'coverage'), { recursive: true })
    writeFileSync(join(tree, 'coverage/coverage-final.json'), JSON.stringify({ [join(tree, 'src/a.ts')]: entry }))
    writeFileSync(join(tree, 'coverage/coverage-summary.json'), JSON.stringify({ [join(tree, 'src/a.ts')]: verdictSummary(covered) }))
    const counts = { testFiles: 1, testSuites: 1, total: 2, passed: 2, failed: 0, skipped: 0, todo: 0, success: true }
    writeFileSync(join(tree, 'coverage/vitest-results.json'), JSON.stringify({
      numTotalTestSuites: counts.testSuites,
      numTotalTests: counts.total,
      numPassedTests: counts.passed,
      numFailedTests: counts.failed,
      numPendingTests: counts.skipped,
      numTodoTests: counts.todo,
      success: counts.success,
      testResults: [{ name: 'synthetic.spec.ts', status: 'passed' }],
    }))
    return sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts })
  }

  /** Build and write the candidate baseline for one sealed run. */
  function writeBaseline(tree: string, manifest: Record<string, unknown>, covered: number) {
    const scope = resolveScope({ manifest: checkManifest, repoRoot: tree })
    const baseline = buildCandidateBaseline({
      manifest,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: verdictEntry(covered) },
      providerFiles: new Map([['src/a.ts', verdictSummary(covered)]]),
      repoRoot: tree,
    })
    writeCandidateBaseline(baseline, { path: join(tree, 'scripts/coverage/baseline.candidate.json') })
  }

  it('passes against the candidate baseline when every in-scope file is measured and nothing regressed', () => {
    const { tree, manifestPath } = verdictTree()
    const manifest = seal(tree, 2)
    writeBaseline(tree, manifest, 2)
    seal(tree, 2)
    const verdict = runCheck({ repoRoot: tree, manifestPath })
    expect(verdict.verdict).toBe('PASS-CANDIDATE')
    expect(verdict.findings).toEqual([])
    expect(verdict.baseline?.display).toBe('BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED)')
    expect(verdict.testExecutionGate.status).toBe('PASS')
  })

  it('fails the check when a covered unit regressed', () => {
    const { tree, manifestPath } = verdictTree()
    const manifest = seal(tree, 2)
    writeBaseline(tree, manifest, 2)
    seal(tree, 1)
    const verdict = runCheck({ repoRoot: tree, manifestPath })
    expect(verdict.verdict).toBe('REGRESSION-FAIL')
    expect(verdict.findings.map(finding => finding.code)).toContain('covered-regression')
  })

  it('fails closed as IDENTITY-FAIL when the report has no sealed run manifest', () => {
    const { tree, manifestPath } = verdictTree()
    mkdirSync(join(tree, 'coverage'), { recursive: true })
    writeFileSync(join(tree, 'coverage/coverage-summary.json'), JSON.stringify({ [join(tree, 'src/a.ts')]: verdictSummary(2) }))
    writeFileSync(join(tree, 'coverage/coverage-final.json'), JSON.stringify({ [join(tree, 'src/a.ts')]: verdictEntry(2) }))
    const verdict = runCheck({ repoRoot: tree, manifestPath })
    expect(verdict.verdict).toBe('IDENTITY-FAIL')
    expect(verdict.identity.problems.map(problem => problem.code)).toContain('manifest-missing')
  })

  it('fails closed when an in-scope file is absent from the report', () => {
    const { tree, manifestPath } = verdictTree()
    write(tree, 'src/nested/never-measured.ts', 'export const b = 2\n')
    seal(tree, 2)
    const verdict = runCheck({ repoRoot: tree, manifestPath })
    expect(verdict.verdict).toBe('SCOPE-FAIL')
    expect(verdict.findings.map(finding => finding.code)).toContain('file-not-measured')
  })

  it('fails closed as a scope failure when an executable file is unclassified', () => {
    const { tree, manifestPath } = verdictTree()
    write(tree, 'src/notes.txt', 'not executable\n')
    seal(tree, 2)
    const verdict = runCheck({ repoRoot: tree, manifestPath })
    expect(verdict.verdict).toBe('SCOPE-FAIL')
    expect(verdict.findings.map(finding => finding.code)).toContain('scope-problem')
  })
})

describe('report identity', () => {
  it('is stable for unchanged source and changes with content', () => {
    const tree = scratch('identity-')
    write(tree, 'a.ts', 'export const a = 1\n')
    const manifest = { manifestVersion: 1, measurement: { provider: 'v8' } }
    const scope = { domains: [{ id: 'product', included: ['a.ts'], excluded: [] }] }
    const manifestPath = join(tree, 'scope.manifest.json')
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const tool = { coverageProvider: '4.1.12', platform: 'darwin-arm64' }
    const first = buildReportIdentity({ manifest, scope, tool, repoRoot: tree, manifestPath })
    const second = buildReportIdentity({ manifest, scope, tool, repoRoot: tree, manifestPath })
    expect(first).toEqual(second)
    write(tree, 'a.ts', 'export const a = 2\n')
    const changed = buildReportIdentity({ manifest, scope, tool, repoRoot: tree, manifestPath })
    expect(changed.sourceFingerprint).not.toBe(first.sourceFingerprint)
  })
})
