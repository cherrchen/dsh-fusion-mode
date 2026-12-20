import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildComparisonPlane, buildResult, compareBaseline, compareTotalsPairs, currentTotalsByFile, evaluateCoverageHistory, main, parseArgs, renderVerdict, runCheck, selectBaseline,
  translateObjectKey, verifyBaselinePairing,
} from '../../scripts/coverage/check.mjs'
import { classifyTestPlan, sealRun, startRun } from '../../scripts/coverage/run-manifest.mjs'
import { buildCandidateBaseline, writeCandidateBaseline } from '../../scripts/coverage/baseline.mjs'
import { buildCoverageSummary } from '../../scripts/coverage/merge.mjs'
import { resolveScope } from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })

/** One Istanbul entry. */
function entry(count = 1) {
  return {
    path: 'src/a.ts',
    statementMap: { 0: span(1, 0) }, s: { 0: count },
    branchMap: {}, b: {},
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } }, f: { 0: count },
  }
}

const manifest = {
  manifestVersion: 1,
  measurement: { provider: 'v8' },
  domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
  outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
  ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
}

/** A scratch checkout with a sealed run. */
function tree(options: { covered?: number, partial?: boolean, extraReport?: boolean, ignore?: boolean } = {}): { root: string, manifestPath: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'check-cli-')))
  temporary.push(root)
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/a.ts'), options.ignore === true ? '// v8 ignore next\nconst a = 1\n' : 'line one\nline two\n')
  mkdirSync(join(root, 'tests'))
  writeFileSync(join(root, 'tests/x.spec.ts'), 'export const t = 1\n')
  const manifestPath = join(root, 'scripts/coverage/scope.manifest.json')
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(manifestPath, JSON.stringify(manifest))
  const coverage: Record<string, unknown> = { [join(root, 'src/a.ts')]: entry(options.covered ?? 1) }
  if (options.extraReport === true) coverage[join(root, 'src/extra.ts')] = entry()
  startRun({ repoRoot: root, reportDir: 'coverage', command: 'synthetic', argv: ['run', '--coverage'], plan: options.partial === true ? classifyTestPlan(['tests/x.spec.ts']) : undefined })
  mkdirSync(join(root, 'coverage'), { recursive: true })
  const summary = buildCoverageSummary(coverage as never)
  writeFileSync(join(root, 'coverage/coverage-final.json'), JSON.stringify(coverage))
  writeFileSync(join(root, 'coverage/coverage-summary.json'), JSON.stringify(Object.fromEntries(Object.entries(summary).filter(([file]) => file !== 'total'))))
  const counts = { testFiles: 1, testSuites: 1, total: 1, passed: 1, failed: 0, skipped: 0, todo: 0, success: true }
  writeFileSync(join(root, 'coverage/vitest-results.json'), JSON.stringify({
    numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true,
    testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
  }))
  sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0, counts, plan: options.partial === true ? classifyTestPlan(['tests/x.spec.ts']) : undefined })
  return { root, manifestPath }
}

/** Write the candidate baseline of one sealed checkout. */
function baseline(root: string, options: { allowDiagnostic?: boolean } = {}): void {
  const sealed = JSON.parse(readFileSync(join(root, 'coverage/run-manifest.json'), 'utf8'))
  const coverage = JSON.parse(readFileSync(join(root, 'coverage/coverage-final.json'), 'utf8'))
  const relativeCoverage = Object.fromEntries(Object.entries(coverage).map(([file, value]) => [relative(root, file).split(sep).join('/'), value]))
  const summary = buildCoverageSummary(relativeCoverage)
  const providerFiles = new Map(Object.entries(summary).filter(([file]) => file !== 'total'))
  const scope = resolveScope({ manifest, repoRoot: root })
  writeCandidateBaseline(buildCandidateBaseline({
    manifest: sealed, scope, coverage, providerFiles, repoRoot: root, allowDiagnostic: options.allowDiagnostic,
  }), { path: join(root, 'scripts/coverage/baseline.candidate.json') })
}

describe('check argument parsing and selection', () => {
  it('parses base and baseline overrides in both forms', () => {
    expect(parseArgs(['--base', 'HEAD~1', '--baseline', 'b.json'])).toMatchObject({ baseRevision: 'HEAD~1', baselinePath: 'b.json' })
    expect(parseArgs(['--base=HEAD', '--baseline=b.json'])).toMatchObject({ baseRevision: 'HEAD', baselinePath: 'b.json' })
    expect(() => parseArgs(['--base'])).toThrow(/--base requires a revision/)
    expect(() => parseArgs(['--base', '--json'])).toThrow(/--base requires a revision/)
    expect(() => parseArgs(['--baseline'])).toThrow(/--baseline requires a path/)
    expect(() => parseArgs(['--baseline', '--json'])).toThrow(/--baseline requires a path/)
  })

  it('parses the repository and manifest overrides and refuses missing values', () => {
    expect(parseArgs(['--repo-root', '/repo', '--manifest', 'scope.json'])).toMatchObject({ repoRoot: '/repo', manifestPath: 'scope.json' })
    expect(() => parseArgs(['--repo-root'])).toThrow(/--repo-root requires a path/)
    expect(() => parseArgs(['--repo-root', '--json'])).toThrow(/--repo-root requires a path/)
    expect(() => parseArgs(['--manifest'])).toThrow(/--manifest requires a path/)
    expect(() => parseArgs(['--manifest', '--json'])).toThrow(/--manifest requires a path/)
  })

  it('selects an explicit baseline path before discovery', () => {
    expect(selectBaseline({ baselinePath: 'explicit.json' })).toEqual({ path: 'explicit.json', label: 'EXPLICIT', accepted: false })
  })
})

describe('current provider totals', () => {
  it('admits measured files only so unmeasured zeros cannot regress', () => {
    const metric = () => ({ covered: 1, total: 1 })
    const zero = () => ({ covered: 0, total: 0 })
    const totals = currentTotalsByFile({ domains: { product: { files: [
      { file: 'measured.ts', measured: true, statements: metric(), branches: metric(), functions: metric(), lines: metric() },
      { file: 'unmeasured.ts', measured: false, statements: zero(), branches: zero(), functions: zero(), lines: zero() },
    ] } } })
    expect([...totals.keys()]).toEqual(['measured.ts'])
  })
})

describe('legacy baseline comparison', () => {
  const metric = (covered: number, total: number) => ({ covered, total, skipped: 0, pct: 0, complete: false })
  const report = {
    domains: {
      product: {
        files: [
          { file: 'ok.ts', measured: true, statements: metric(1, 1), branches: metric(0, 0), functions: metric(1, 1), lines: metric(1, 1) },
          { file: 'regressed.ts', measured: true, statements: metric(0, 2), branches: metric(0, 0), functions: metric(1, 1), lines: metric(0, 0) },
          { file: 'unmeasured.ts', measured: false, statements: metric(0, 0), branches: metric(0, 0), functions: metric(0, 0), lines: metric(0, 0) },
          { file: 'added.ts', measured: true, statements: metric(1, 1), branches: metric(0, 0), functions: metric(1, 1), lines: metric(1, 1) },
        ],
      },
    },
  }

  it('names missing domains, added/removed files and unprepared metrics', () => {
    const findings = compareBaseline({
      report,
      baseline: {
        domains: {
          product: {
            files: {
              'ok.ts': { statements: metric(1, 1), branches: metric(0, 0), functions: metric(1, 1), lines: metric(1, 1) },
              'regressed.ts': { statements: metric(2, 2), branches: metric(1, 1), functions: metric(1, 1), lines: metric(2, 2) },
              'unmeasured.ts': { statements: metric(1, 1) },
              'removed.ts': { statements: metric(1, 1) },
            },
          },
          absent: { files: {} },
        },
      },
    })
    const codes = findings.map(finding => finding.code)
    expect(codes, JSON.stringify(codes)).toEqual(expect.arrayContaining([
      'file-added', 'file-removed', 'file-not-measured', 'covered-regression', 'denominator-shrink',
    ]))
    expect(findings).toContainEqual(expect.objectContaining({ code: 'covered-regression', metric: 'statements' }))
    expect(findings).toContainEqual(expect.objectContaining({ code: 'denominator-shrink', metric: 'branches' }))
    const missing = compareBaseline({ report, baseline: { domains: {} } })
    const noFiles = compareBaseline({ report, baseline: { domains: { product: {} } } })
    expect(noFiles.map(finding => finding.code)).toEqual(expect.arrayContaining(['file-added']))
    const partialPrior = compareBaseline({
      report: { domains: { product: { files: [report.domains.product.files[0]!] } } },
      baseline: { domains: { product: { files: { 'ok.ts': { statements: metric(1, 1) } } } } },
    })
    expect(partialPrior.map(finding => finding.code)).toEqual([])
    expect(missing).toEqual([{ code: 'baseline-domain-missing', domain: 'product' }])
    expect(compareBaseline({ report, baseline: undefined })).toEqual([expect.objectContaining({ code: 'baseline-missing' })])
  })
})

describe('object key translation', () => {
  const insertion = [{ oldStart: 2, oldCount: 0, newStart: 3, newCount: 1 }]
  const rewrite = [{ oldStart: 2, oldCount: 2, newStart: 2, newCount: 1 }]
  it('translates statements, branches and lines through insertions', () => {
    expect(translateObjectKey('1:0:1:1', 'statements', insertion)).toEqual({ mapped: true, key: '1:0:1:1' })
    expect(translateObjectKey('2:if:0:2:4', 'branches', insertion)).toEqual({ mapped: true, key: '2:if:0:2:4' })
    expect(translateObjectKey('2:if:0:null:4', 'branches', insertion)).toEqual({ mapped: true, key: '2:if:0:null:4' })
    expect(translateObjectKey('2', 'lines', insertion)).toEqual({ mapped: true, key: '2' })
    expect(translateObjectKey('3', 'lines', insertion)).toEqual({ mapped: true, key: '4' })
  })

  it('refuses rewritten, unparsable and unknown metrics with stable reasons', () => {
    expect(translateObjectKey('2:0:2:1', 'statements', rewrite)).toEqual({ mapped: false, rewritten: true, reason: 'object-inside-rewritten-code' })
    expect(translateObjectKey('2:0', 'statements', [])).toEqual({ mapped: false, rewritten: false, reason: 'key-unparsable' })
    expect(translateObjectKey('x', 'lines', [])).toEqual({ mapped: false, rewritten: false, reason: 'key-unparsable' })
    expect(translateObjectKey('2:if', 'branches', [])).toEqual({ mapped: false, rewritten: false, reason: 'key-unparsable' })
    expect(translateObjectKey('2:if:0:', 'branches', [])).toEqual({ mapped: false, rewritten: false, reason: 'key-unparsable' })
    expect(translateObjectKey('2:if:0:2:4', 'branches', rewrite)).toEqual({ mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' })
    expect(translateObjectKey('2:if:0:x:4', 'branches', rewrite)).toEqual({ mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' })
    expect(translateObjectKey('2', 'lines', rewrite)).toEqual({ mapped: false, rewritten: true, reason: 'line-inside-rewritten-code' })
    expect(translateObjectKey('2:3', 'lines', [])).toEqual({ mapped: false, rewritten: false, reason: 'key-unparsable' })
    expect(translateObjectKey('2', 'unknown', [])).toEqual({ mapped: false, rewritten: false, reason: 'unknown-metric' })
  })
})

describe('pairing and comparison plane', () => {
  const metric = { covered: 1, total: 1 }
  const baselineObject = (files: Record<string, unknown>) => ({
    baselineVersion: 2, kind: 'candidate',
    measurementContext: { identity: { coverageSourceFingerprint: 'base', transformationContract: { provider: 'v8' } }, execution: { formalBaselineEligibility: 'PASS' } },
    domains: { product: { files, totals: { statements: metric, branches: metric, functions: metric, lines: metric } } },
  })

  it('covers a ghost baseline file at the base and refuses an unresolving diff', () => {
    const diagnostic = verifyBaselinePairing({
      baseline: { measurementContext: { execution: { formalBaselineEligibility: 'FAIL', testExecutionGate: 'FAIL' } } },
      manifest: {},
    })
    expect(diagnostic.diagnostic).toBe(true)
    expect(diagnostic.notes).toEqual([expect.objectContaining({ code: 'baseline-diagnostic' })])
    expect(diagnostic.mode).toBe('strict')
    const drift = verifyBaselinePairing({
      baseline: { measurementContext: { identity: { transformationContract: { provider: 'v8' } }, execution: { formalBaselineEligibility: 'PASS' } } },
      manifest: { identity: { transformationContract: { provider: 'other' } } },
    })
    expect(drift.problems).toEqual([expect.objectContaining({ code: 'mapping-contract-drift' })])
    expect(drift.mode).toBe('refused')
    const unavailable = verifyBaselinePairing({
      baseline: { measurementContext: { identity: { coverageSourceFingerprint: 'base', transformationContract: { provider: 'v8' } }, execution: { formalBaselineEligibility: 'PASS' } } },
      manifest: { identity: { coverageSourceFingerprint: 'current', transformationContract: { provider: 'v8' } } },
      repoRoot: process.cwd(), baseRevision: 'not-a-revision',
    })
    expect(unavailable.problems).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'base-unresolvable' })]))
    const ghost = verifyBaselinePairing({
      baseline: { measurementContext: { identity: { coverageSourceFingerprint: 'base', transformationContract: { provider: 'v8' } }, execution: { formalBaselineEligibility: 'PASS' } }, domains: { product: { files: { 'ghost.ts': { sourceSha256: 'x', objects: { covered: { statements: [], branches: [], functions: [], lines: [] }, fingerprints: {} }, totals: {} } } } } },
      manifest: { identity: { coverageSourceFingerprint: 'current', transformationContract: { provider: 'v8' } } },
      repoRoot: process.cwd(), baseRevision: 'HEAD',
    })
    expect(ghost.mode).not.toBe('strict')
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'check-diff-')))
    temporary.push(repo)
    execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.test', 'init', '-q'], { cwd: repo })
    writeFileSync(join(repo, 'a.ts'), 'export const a = 1\n')
    execFileSync('git', ['add', '.'], { cwd: repo })
    execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.test', 'commit', '-q', '-m', 'base'], { cwd: repo })
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
    // POSIX: a self-referential symlink makes the untracked walk throw ELOOP.
    // Windows resolves junctions before git ever sees a cycle, and index.lock
    // only blocks index writes — so the refused diff is produced by corrupting
    // the index file after the base commit instead.
    if (process.platform === 'win32') writeFileSync(join(repo, '.git', 'index'), 'not-an-index')
    else execFileSync('ln', ['-s', '.', join(repo, 'loop')])
    const broken = verifyBaselinePairing({
      baseline: { measurementContext: { identity: { coverageSourceFingerprint: 'base', transformationContract: { provider: 'v8' } }, execution: { formalBaselineEligibility: 'PASS' } }, domains: {} },
      manifest: { identity: { coverageSourceFingerprint: 'current', transformationContract: { provider: 'v8' } } },
      repoRoot: repo, baseRevision: base,
    })
    expect(broken.problems).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'source-diff-unavailable' })]))
  })

  it('skips a totals pair with no current objects and falls back to empty prior totals', () => {
    const baseline = baselineObject({
      'a.ts': { file: 'a.ts', sourceSha256: 'a'.repeat(64), totals: { statements: metric, branches: metric, functions: metric, lines: metric }, objects: { covered: { statements: [], branches: [], functions: [], lines: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } } },
    })
    const plane = buildComparisonPlane({
      baseline,
      currentObjects: new Map(),
      pairing: { mode: 'strict', changes: null, fileProblems: new Map(), totalsPairs: [] },
      currentTotals: new Map([['a.ts', { statements: metric, branches: metric, functions: metric, lines: metric }]]),
    })
    expect(plane.totalsPairs).toEqual([])
    expect(plane.comparable.size).toBe(0)
    expect(plane.totalsPairs).toEqual([])
  })

  it('maps copies to additions and records renamed translation facts', () => {
    const baseline = baselineObject({
      'old.ts': {
        file: 'new.ts', sourceSha256: 'a'.repeat(64),
        totals: { statements: metric, branches: metric, functions: metric, lines: metric },
        objects: { covered: { statements: ['1:0:1:1'], branches: ['2:if:0:2:4'], functions: ['1:0:1:1'], lines: ['1'] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } },
      },
    })
    const pairing = {
      mode: 'changed',
      changes: {
        files: new Map([
          ['new.ts', { file: 'new.ts', status: 'copied', basePath: 'old.ts', addedLines: new Set([1]), deletedLines: new Set(), hunks: [] }],
        ]),
      },
      fileProblems: new Map(),
    }
    const plane = buildComparisonPlane({
      baseline,
      currentObjects: new Map([['new.ts', { statements: { objects: [{ key: '1:0:1:1', covered: true }] }, branches: { objects: [] }, functions: { objects: [] }, lines: { objects: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } }]]),
      pairing,
      currentTotals: new Map(),
    })
    expect(plane.findings).toContainEqual(expect.objectContaining({ code: 'file-removed-unproven' }))
    expect(plane.comparable.size).toBe(0)
    expect(plane.totalsPairs).toEqual([])
    const rewrittenBaseline = baselineObject({
      'new.ts': {
        file: 'new.ts', sourceSha256: 'a'.repeat(64),
        totals: { statements: metric, branches: metric, functions: metric, lines: metric },
        objects: { covered: { statements: ['1:0:1:1'], branches: [], functions: [], lines: ['1'] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } },
      },
    })
    const rewritten = buildComparisonPlane({
      baseline: rewrittenBaseline,
      currentObjects: new Map([['new.ts', { statements: { objects: [] }, branches: { objects: [] }, functions: { objects: [] }, lines: { objects: [] }, fingerprints: { statements: 'x', branches: 'h', functions: 'h' } }]]),
      pairing: {
        mode: 'changed',
        changes: { files: new Map([['new.ts', { file: 'new.ts', status: 'modified', basePath: null, addedLines: new Set(), deletedLines: new Set(), hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1 }] }]]) },
        fileProblems: new Map(),
      },
      currentTotals: new Map(),
    })
    expect(rewritten.deletedObjects.length).toBeGreaterThan(0)
    const unparsable = buildComparisonPlane({
      baseline: baselineObject({ 'new.ts': { file: 'new.ts', sourceSha256: 'a'.repeat(64), totals: { statements: metric, branches: metric, functions: metric, lines: metric }, objects: { covered: { statements: ['bad-key'], branches: [], functions: [], lines: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } } } }),
      currentObjects: new Map([['new.ts', { statements: { objects: [] }, branches: { objects: [] }, functions: { objects: [] }, lines: { objects: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } }]]),
      pairing: { mode: 'changed', changes: { files: new Map([['new.ts', { file: 'new.ts', status: 'modified', basePath: null, addedLines: new Set(), deletedLines: new Set(), hunks: [] }]]) }, fileProblems: new Map() },
      currentTotals: new Map(),
    })
    expect(unparsable.unverified).toEqual([expect.objectContaining({ reason: 'key-unparsable' })])
  })

  it('skips current totals that are absent and defaults missing prior totals', () => {
    const baseline = baselineObject({
      'a.ts': {
        file: 'a.ts', sourceSha256: 'a'.repeat(64),
        totals: { statements: metric, branches: metric, functions: metric, lines: metric },
        objects: { covered: { statements: [], branches: [], functions: [], lines: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } },
      },
    })
    const missingCurrent = buildComparisonPlane({
      baseline,
      currentObjects: new Map(),
      pairing: { mode: 'strict', changes: null, fileProblems: new Map() },
      currentTotals: new Map([['a.ts', { statements: { covered: 1, total: 1 } }]]),
    })
    expect(missingCurrent.comparable.size).toBe(0)
    const partialPrior = buildComparisonPlane({
      baseline: baselineObject({ 'a.ts': { file: 'a.ts', sourceSha256: 'a'.repeat(64), totals: { statements: { covered: 1, total: 1 } }, objects: { covered: { statements: [], branches: [], functions: [], lines: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } } } }),
      currentObjects: new Map([['a.ts', { statements: { objects: [] }, branches: { objects: [] }, functions: { objects: [] }, lines: { objects: [] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } }]]),
      pairing: { mode: 'strict', changes: null, fileProblems: new Map() },
      currentTotals: new Map([['a.ts', { statements: { covered: 1, total: 1 }, branches: { covered: 1, total: 1 }, functions: { covered: 1, total: 1 }, lines: { covered: 1, total: 1 } }]]),
    })
    expect(partialPrior.findings).toEqual([])
    const pairs = compareTotalsPairs({
      totalsPairs: [
        { domain: 'product', baselineFile: 'a.ts', candidateFile: 'a.ts', entry: { totals: { statements: { covered: 2, total: 2 } } } },
        { domain: 'product', baselineFile: 'b.ts', candidateFile: 'b.ts', entry: { totals: {} } },
      ],
      currentTotals: new Map([['a.ts', { statements: { covered: 1, total: 1 }, branches: { covered: 0, total: 0 }, functions: { covered: 0, total: 0 }, lines: { covered: 0, total: 0 } }]]),
    })
    expect(pairs).toContainEqual(expect.objectContaining({ code: 'covered-regression', metric: 'statements' }))
    expect(pairs).toContainEqual(expect.objectContaining({ code: 'denominator-shrink', metric: 'statements' }))
  })
})

describe('check result assembly', () => {
  it('renders unknown verdicts, candidate labels and accepted displays', () => {
    const coverage = { regressions: [], deletedObjects: [], addedObjects: [], unverified: [], anomalies: [], deletedFiles: [], addedFiles: [] }
    const base = {
      identityProblems: [], findings: [], verification: { manifest: {} }, pairing: { mode: 'not-run', problems: [], base: null, unverifiedFiles: [] },
      coverage, report: null, observedApprovedIgnores: [],
    }
    const unknown = buildResult({ ...base, verdict: 'SOMETHING', baseline: null } as never)
    expect(unknown.exitCode).toBe(1)
    const candidate = buildResult({ ...base, verdict: 'PASS-CANDIDATE', baseline: { path: 'b', label: 'CANDIDATE', accepted: false }, baselineLabel: 'CANDIDATE' } as never)
    expect(candidate.baseline?.display).toContain('CANDIDATE')
    const accepted = buildResult({ ...base, verdict: 'PASS', baseline: { path: 'b', label: 'ACCEPTED', accepted: true } } as never)
    expect(accepted.baseline?.display).toBe('BASELINE = ACCEPTED')
  })
})

describe('check command line and run evaluation', () => {
  it('refuses malformed arguments and unreadable reports with stable codes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const previous = process.exitCode
    const empty = realpathSync(mkdtempSync(join(tmpdir(), 'check-empty-')))
    temporary.push(empty)
    try {
      process.exitCode = undefined
      main(['--bogus-option'])
      expect(process.exitCode).toBe(2)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('coverage check refused')
      process.exitCode = undefined
      main(['--policy', 'missing-policy'])
      expect(process.exitCode).toBe(2)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('coverage check could not run')
      process.exitCode = undefined
      main(['--json', '--repo-root', empty])
      main(['--json', '--manifest', join(empty, 'scripts/coverage/scope.manifest.json'), '--repo-root', empty])
      expect(log).toHaveBeenCalled()
      process.exitCode = previous
    } finally {
      error.mockRestore()
      log.mockRestore()
      process.exitCode = previous
    }
    const unreadable = evaluateCoverageHistory({
      repoRoot: empty, reportDir: 'coverage', verification: { ok: true, formal: true, problems: [], manifest: { identity: {}, layers: ['vitest'] } },
    })
    expect(unreadable.verdict).toBe('IDENTITY-FAIL')
    expect(unreadable.identity.problems).toContainEqual(expect.objectContaining({ code: 'report-unreadable' }))
  })

  it('refuses an invalid baseline and requires lanes only when layers are recorded', () => {
    const { root, manifestPath } = tree()
    baseline(root)
    const invalidPath = join(root, 'scripts/coverage/baseline.candidate.json')
    writeFileSync(invalidPath, '{}')
    const invalid = runCheck({ repoRoot: root, manifestPath })
    expect(invalid.verdict).toBe('IDENTITY-FAIL')
    expect(invalid.identity.problems).toContainEqual(expect.objectContaining({ code: 'baseline-invalid' }))

    baseline(root)
    const complete = runCheck({ repoRoot: root, manifestPath, requireComplete: true })
    expect(complete.completionGate).toMatchObject({ requiredLanes: ['vitest'], presentLanes: ['vitest'] })
  })

  it('reports out-of-scope measurements and unapproved ignore directives', () => {
    const extra = tree({ extraReport: true })
    baseline(extra.root)
    const outOfScope = runCheck({ repoRoot: extra.root, manifestPath: extra.manifestPath })
    expect(outOfScope.findings).toContainEqual(expect.objectContaining({ code: 'out-of-scope-file', file: 'src/extra.ts' }))
    const ignored = tree({ ignore: true })
    baseline(ignored.root)
    const directive = runCheck({ repoRoot: ignored.root, manifestPath: ignored.manifestPath })
    expect(directive.findings).toContainEqual(expect.objectContaining({ code: 'unapproved-ignore', file: 'src/a.ts' }))
  })

  it('marks a diagnostic baseline pairing and records its note', () => {
    const { root, manifestPath } = tree({ partial: true })
    baseline(root, { allowDiagnostic: true })
    const result = runCheck({ repoRoot: root, manifestPath })
    expect(result.verdict).not.toBe('PASS')
    expect(result.findings).toContainEqual(expect.objectContaining({ code: 'baseline-diagnostic' }))
  })

  it('renders coverage, completion, unverified and mapping diagnostics', () => {
    const report = { domains: { product: { id: 'product', fileCount: 1, measuredFileCount: 1, statements: { covered: 1, total: 1, pct: 100, complete: true }, branches: { covered: 0, total: 0, pct: 100, complete: true }, functions: { covered: 1, total: 1, pct: 100, complete: true }, lines: { covered: 1, total: 1, pct: 100, complete: true } } } }
    const result = buildResult({
      verdict: 'DIAGNOSTIC-ONLY',
      baseline: { path: 'b.json', label: 'CANDIDATE', accepted: false, display: 'BASELINE = b.json' },
      identityProblems: [{ code: 'x' }],
      findings: [{ code: 'f' }],
      verification: { manifest: { execution: { plan: 'partial' } } },
      pairing: { mode: 'changed', verified: true, problems: [{ code: 'pair' }], base: 'base', unverifiedFiles: ['a.ts'], unverified: [], scope: { policy: { same: true, currentFingerprint: 'p' }, historical: { universeFingerprint: 'u', files: 1, present: 1, provenDeleted: [], provenRenamed: [], missing: [] } } },
      coverage: { regressions: [], deletedObjects: [{ file: 'a.ts', metric: 'statements', key: '1' }], addedObjects: [], unverified: [{ file: 'a.ts', metric: 'statements', key: '1', reason: 'r' }], anomalies: [], deletedFiles: [{ file: 'b.ts' }], addedFiles: [{ file: 'c.ts' }] },
      report,
      observedApprovedIgnores: [],
      completion: { verdict: 'FAIL', zeroDenominator: false, lanes: { required: ['vitest'], present: ['vitest'], missing: [] }, problems: [{ code: 'completion-problem' }], domains: [{ id: 'product', files: { measured: 1, total: 1 }, metrics: { statements: { covered: 1, total: 2 } } }] },
      historicalMappings: [{ file: 'a.ts', metric: 'statements', baselineKey: '1', targetKey: '2', count: 1 }],
    })
    const lines = renderVerdict(result).join('\n')
    expect(lines).toContain('completion completion-problem')
    expect(lines).toContain('UNVERIFIED objects: 1')
    expect(lines).toContain('recorded deletion: file b.ts')
    expect(lines).toContain('recorded deleted/rewritten objects: 1')
    expect(lines).toContain('recorded added files: c.ts')
    expect(lines).toContain('pairing problem')
    expect(lines).toContain('unverifiedFiles=1')
    expect(lines).toContain('exact historical mappings: 1')
    expect(lines).toContain('statements 1/1 (100.00%) COMPLETE')
    const incomplete = { domains: { product: { id: 'product', fileCount: 1, measuredFileCount: 1, statements: { covered: 0, total: 1, pct: 0, complete: false }, branches: { covered: 0, total: 0, pct: 100, complete: true }, functions: { covered: 0, total: 1, pct: 0, complete: false }, lines: { covered: 0, total: 1, pct: 0, complete: false } } } }
    expect(renderVerdict({ ...result, report: incomplete } as never).join('\n')).toContain('statements 0/1 (0.00%) INCOMPLETE')
  })

  it('evaluates completion with no recorded layers and a parse failure after an identity problem', () => {
    const { root, manifestPath } = tree()
    const coveragePath = join(root, 'coverage/coverage-final.json')
    const valid = readFileSync(coveragePath, 'utf8')
    const coverage = JSON.parse(valid)
    const relativeCoverage = Object.fromEntries(Object.entries(coverage).map(([file, value]) => [relative(root, file).split(sep).join('/'), value]))
    const providerFiles = new Map(Object.entries(buildCoverageSummary(relativeCoverage as never)).map(([file, value]) => [file, value]))
    const admittedReport = { providerFiles, tool: {}, run: {} }
    const verification = { ok: true, formal: true, problems: [{ code: 'preexisting' }], manifest: { identity: {}, reportDir: 'coverage' } }
    const unreadable = evaluateCoverageHistory({ repoRoot: root, reportDir: 'coverage', manifestPath, verification, admittedReport, requireComplete: true })
    expect(unreadable.identity.problems).toContainEqual(expect.objectContaining({ code: 'preexisting' }))
    writeFileSync(coveragePath, '{')
    const malformed = evaluateCoverageHistory({ repoRoot: root, reportDir: 'coverage', manifestPath, verification, admittedReport, requireComplete: true })
    expect(malformed.identity.problems).toContainEqual(expect.objectContaining({ code: 'preexisting' }))
    const inconsistent = evaluateCoverageHistory({ repoRoot: root, reportDir: 'coverage', manifestPath, verification, admittedReport: { ...admittedReport, coverage: {} }, requireComplete: true })
    expect(inconsistent.identity.problems).toContainEqual(expect.objectContaining({ code: 'preexisting' }))
    expect(inconsistent.verdict).toBe('IDENTITY-FAIL')
  })

  it('runs the module bootstrap in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/check.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--bogus']
      vi.resetModules()
      await import('../../scripts/coverage/check.mjs')
      expect(process.exitCode).toBe(2)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('coverage check refused')
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      error.mockRestore()
    }
  })
})
