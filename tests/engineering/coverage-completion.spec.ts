import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMPLETION_PROBLEM_CODES, evaluateCompletion, summarizeCompletion,
} from '../../scripts/coverage/completion.mjs'
import { parseArgs, decideVerdict, main, renderJson, renderVerdict, runCheck } from '../../scripts/coverage/check.mjs'
import { buildCandidateBaseline, writeCandidateBaseline } from '../../scripts/coverage/baseline.mjs'
import { buildCoverageSummary } from '../../scripts/coverage/merge.mjs'
import { classifyTestPlan, sealRun, startRun } from '../../scripts/coverage/run-manifest.mjs'
import { resolveScope } from '../../scripts/coverage/scope.mjs'
import { executionMatrix, gradeEvidenceSet, uniqueInputs } from '../../scripts/coverage/formal-evidence.mjs'
import { loadPolicySync } from '../../scripts/coverage/policy.mjs'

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

const metric = (covered: number, total: number) => ({ covered, total, skipped: 0, pct: total === 0 ? 100 : (covered / total) * 100, complete: covered === total })

/** One synthetic report domain with a single fully covered file. */
function completeReport() {
  const file = {
    file: 'src/a.ts', measured: true,
    statements: metric(2, 2), branches: metric(2, 2), functions: metric(1, 1), lines: metric(2, 2),
  }
  return {
    domains: {
      product: {
        id: 'product', label: 'Product', fileCount: 1, measuredFileCount: 1, notMeasured: [], files: [file],
        statements: metric(2, 2), branches: metric(2, 2), functions: metric(1, 1), lines: metric(2, 2),
      },
    },
  }
}

describe('exact completion gate', () => {
  it('passes only when every domain and file is exactly complete', () => {
    const completion = evaluateCompletion({ report: completeReport(), requiredLanes: ['vitest'], layers: ['vitest'] })
    expect(completion).toMatchObject({ required: true, verdict: 'PASS', zeroDenominator: 'domain' })
    expect(completion.problems).toEqual([])
    expect(completion.domains[0]).toMatchObject({ id: 'product', files: { total: 1, measured: 1 } })
    expect(completion.domains[0]?.metrics.statements).toEqual({ covered: 2, total: 2, complete: true, vacuous: false })
  })

  it('fails on a single uncovered branch or statement', () => {
    const report = completeReport()
    report.domains.product.files[0]!.branches = metric(1, 2)
    report.domains.product.branches = metric(1, 2)
    const completion = evaluateCompletion({ report, requiredLanes: ['vitest'], layers: ['vitest'] })
    expect(completion.verdict).toBe('FAIL')
    expect(completion.problems).toContainEqual(expect.objectContaining({ code: 'metric-deficit', domain: 'product', metric: 'branches', uncovered: 1 }))
    expect(completion.problems).toContainEqual(expect.objectContaining({ code: 'file-metric-deficit', file: 'src/a.ts', metric: 'branches', uncovered: 1 }))
    expect(summarizeCompletion(completion)).toMatchObject({ verdict: 'FAIL', exact: false, uncovered: { branches: 2 } })
  })

  it('treats a domain zero denominator as invalid and keeps per-file zeros configurable', () => {
    const report = completeReport()
    report.domains.product.branches = metric(0, 0)
    expect(evaluateCompletion({ report, layers: ['vitest'] }).problems).toContainEqual(expect.objectContaining({ code: 'zero-denominator', domain: 'product', metric: 'branches' }))
    expect(evaluateCompletion({ report, layers: ['vitest'], zeroDenominator: 'none' }).verdict).toBe('PASS')

    const file = { file: 'src/b.ts', measured: true, statements: metric(1, 1), branches: metric(0, 0), functions: metric(0, 0), lines: metric(1, 1) }
    const mixed = completeReport()
    mixed.domains.product.files.push(file)
    mixed.domains.product.fileCount = 2
    mixed.domains.product.measuredFileCount = 2
    mixed.domains.product.statements = metric(3, 3)
    mixed.domains.product.functions = metric(1, 1)
    expect(evaluateCompletion({ report: mixed, layers: ['vitest'] }).verdict).toBe('PASS')
    const strict = evaluateCompletion({ report: mixed, layers: ['vitest'], zeroDenominator: 'domain-and-file' })
    expect(strict.verdict).toBe('FAIL')
    expect(strict.problems).toContainEqual(expect.objectContaining({ code: 'zero-denominator', file: 'src/b.ts', metric: 'branches' }))
  })

  it('fails closed on a missing report, missing lanes, unmeasured files and malformed metrics', () => {
    expect(evaluateCompletion({}).problems).toContainEqual(expect.objectContaining({ code: 'report-missing' }))
    expect(evaluateCompletion({ report: { domains: {} }, requiredLanes: ['vitest'], layers: [] }).problems)
      .toContainEqual(expect.objectContaining({ code: 'required-lane-missing', lane: 'vitest' }))
    expect(evaluateCompletion({ report: { domains: {} } }).problems).toContainEqual(expect.objectContaining({ code: 'domain-missing' }))

    const report = completeReport()
    report.domains.product.notMeasured = ['src/missing.ts']
    report.domains.product.fileCount = 2
    expect(evaluateCompletion({ report, layers: ['vitest'] }).problems).toContainEqual(expect.objectContaining({ code: 'file-not-measured', domain: 'product' }))
    report.domains.product.files.push({ file: 'src/missing.ts', measured: false } as never)
    report.domains.product.files.push({ measured: true } as never)
    const completion = evaluateCompletion({ report, layers: ['vitest'] })
    expect(completion.problems.filter(problem => problem.code === 'file-not-measured')).toHaveLength(3)
    expect(completion.verdict).toBe('FAIL')

    const invalid = completeReport()
    invalid.domains.product.statements = { covered: Number.NaN, total: 2 } as never
    invalid.domains.product.files[0]!.lines = { covered: 0, total: Number.POSITIVE_INFINITY } as never
    invalid.domains.product.files.push({ file: 'src/absent-metrics.ts', measured: true } as never)
    const invalidCompletion = evaluateCompletion({ report: invalid, layers: ['vitest'] })
    expect(invalidCompletion.problems.filter(problem => problem.code === 'invalid-metric')).toHaveLength(6)
    const malformedDomain = evaluateCompletion({ report: { domains: { product: null } }, layers: ['vitest'] })
    expect(malformedDomain.problems).toContainEqual(expect.objectContaining({ code: 'domain-missing', domain: 'product' }))
    expect(malformedDomain.verdict).toBe('FAIL')
    expect(summarizeCompletion(malformedDomain).uncovered.statements).toBe(0)
    expect(() => evaluateCompletion({ report: completeReport(), zeroDenominator: 'partial' })).toThrow(/unknown zeroDenominator/)
    expect(COMPLETION_PROBLEM_CODES).toContain('metric-deficit')
  })

  it('refuses the archived M8-A bootstrap exception profile for M8-E', () => {
    // The one-time M8-A exception is a recorded historical deficit, not an
    // exclusion: the exact gate must reject the same numbers it recorded.
    const ledger = JSON.parse(readFileSync(new URL('../../scripts/coverage/bootstrap-exception-gaps.json', import.meta.url), 'utf8')) as {
      files: Record<string, { totals: Record<string, { covered: number, total: number }> }>
      totals: Record<string, { uncovered: number }>
    }
    const files = Object.entries(ledger.files).map(([file, entry]) => ({
      file, measured: true,
      statements: metric(entry.totals.statements!.covered, entry.totals.statements!.total),
      branches: metric(entry.totals.branches!.covered, entry.totals.branches!.total),
      functions: metric(entry.totals.functions!.covered, entry.totals.functions!.total),
      lines: metric(entry.totals.lines!.covered, entry.totals.lines!.total),
    }))
    const filesWithGaps = files.filter(file => file.statements.covered !== file.statements.total)
    expect(filesWithGaps.length).toBeGreaterThan(0)
    const completion = evaluateCompletion({
      report: {
        domains: {
          engineering: {
            id: 'engineering', label: 'Engineering', fileCount: files.length, measuredFileCount: files.length,
            notMeasured: [], files,
            statements: metric(files.reduce((sum, file) => sum + file.statements.covered, 0), files.reduce((sum, file) => sum + file.statements.total, 0)),
            branches: metric(files.reduce((sum, file) => sum + file.branches.covered, 0), files.reduce((sum, file) => sum + file.branches.total, 0)),
            functions: metric(files.reduce((sum, file) => sum + file.functions.covered, 0), files.reduce((sum, file) => sum + file.functions.total, 0)),
            lines: metric(files.reduce((sum, file) => sum + file.lines.covered, 0), files.reduce((sum, file) => sum + file.lines.total, 0)),
          },
        },
      },
      requiredLanes: ['vitest'],
      layers: ['vitest'],
      zeroDenominator: 'domain',
    })
    expect(completion.verdict).toBe('FAIL')
    expect(completion.problems).toContainEqual(expect.objectContaining({ code: 'metric-deficit', domain: 'engineering' }))
    expect(completion.problems.filter(problem => problem.code === 'file-metric-deficit').length).toBeGreaterThan(0)
    expect(summarizeCompletion(completion).uncovered.statements).toBeGreaterThan(0)
    expect(summarizeCompletion(completion).uncovered).toEqual({
      statements: expect.any(Number), branches: expect.any(Number), functions: expect.any(Number), lines: expect.any(Number),
    })
    expect(ledger.totals.statements!.uncovered).toBeGreaterThan(0)
  })

  it('orders multiple domains deterministically and tolerates absent counters', () => {
    const report = completeReport()
    report.domains.engineering = { ...structuredClone(report.domains.product), id: 'engineering', label: 'Engineering' }
    const completion = evaluateCompletion({ report, layers: ['vitest'] })
    expect(completion.domains.map(domain => domain.id)).toEqual(['engineering', 'product'])
    expect(completion.verdict).toBe('PASS')

    const sparse = { domains: { product: { files: 'not-an-array', statements: metric(1, 1), branches: metric(1, 1), functions: metric(1, 1), lines: metric(1, 1) } } }
    const sparseCompletion = evaluateCompletion({ report: sparse, layers: [] })
    expect(sparseCompletion.domains[0]).toMatchObject({ files: { total: 0, measured: 0 } })
    expect(sparseCompletion.verdict).toBe('PASS')
  })
})

describe('coverage:check --require-complete', () => {
  const checkManifest = {
    manifestVersion: 1,
    measurement: { provider: 'v8' },
    domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
    outOfLanguageScope: [],
    nonSourceContent: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
  }

  /** One Istanbul entry with two statements, one function and two branch arms. */
  function entry(options: { statements?: [number, number], branch?: [number, number] } = {}) {
    const [s0, s1] = options.statements ?? [1, 1]
    const [b0, b1] = options.branch ?? [1, 1]
    const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })
    return {
      path: 'x',
      statementMap: { '0': span(1, 0), '1': span(2, 0) },
      s: { '0': s0, '1': s1 },
      branchMap: { '0': { type: 'if', line: 1, loc: span(1, 0), locations: [span(1, 1), span(1, 2)] } },
      b: { '0': [b0, b1] },
      fnMap: { '0': { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } },
      f: { '0': 1 },
    }
  }

  /** Build a scratch checkout with one or two production files and its scope manifest. */
  function tree(files: { name: string, entry: ReturnType<typeof entry> }[]): { root: string, manifestPath: string } {
    const root = scratch('completion-check-')
    for (const file of files) {
      mkdirSync(join(root, 'src'), { recursive: true })
      writeFileSync(join(root, file.name), 'line one\nline two\n')
    }
    const manifestPath = join(root, 'scripts', 'coverage', 'scope.manifest.json')
    mkdirSync(join(root, 'scripts', 'coverage'), { recursive: true })
    writeFileSync(manifestPath, JSON.stringify(checkManifest, null, 2))
    return { root, manifestPath }
  }

  /** Seal one synthetic Vitest run over the given coverage object. */
  function seal(root: string, coverage: Record<string, unknown>, options: { partial?: boolean, plan?: string } = {}) {
    startRun({ repoRoot: root, reportDir: 'coverage', command: 'synthetic', argv: ['run', '--coverage'], plan: options.plan === undefined ? undefined : classifyTestPlan(options.partial === true ? ['tests/x.spec.ts'] : []) })
    mkdirSync(join(root, 'coverage'), { recursive: true })
    const summary = buildCoverageSummary(coverage as never)
    writeFileSync(join(root, 'coverage/coverage-final.json'), JSON.stringify(coverage))
    writeFileSync(join(root, 'coverage/coverage-summary.json'), JSON.stringify(Object.fromEntries(Object.entries(summary).filter(([file]) => file !== 'total'))))
    const counts = { testFiles: 1, testSuites: 1, total: 2, passed: 2, failed: 0, skipped: 0, todo: 0, success: true }
    writeFileSync(join(root, 'coverage/vitest-results.json'), JSON.stringify({
      numTotalTestSuites: counts.testSuites, numTotalTests: counts.total, numPassedTests: counts.passed,
      numFailedTests: counts.failed, numPendingTests: counts.skipped, numTodoTests: counts.todo, success: counts.success,
      testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
    }))
    return sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0, counts, plan: options.partial === true ? classifyTestPlan(['tests/x.spec.ts']) : undefined })
  }

  /** Write the candidate baseline for the current sealed coverage. */
  function baseline(root: string, manifest: ReturnType<typeof seal> | Record<string, unknown>, coverage: Record<string, unknown>) {
    const scope = resolveScope({ manifest: checkManifest, repoRoot: root })
    const relativeCoverage = Object.fromEntries(Object.entries(coverage).map(([file, entry]) => [relative(root, file).split(sep).join('/'), entry]))
    const summary = buildCoverageSummary(relativeCoverage as never)
    const providerFiles = new Map(Object.entries(summary).filter(([file]) => file !== 'total'))
    writeCandidateBaseline(buildCandidateBaseline({
      manifest: manifest as never, scope, coverage, providerFiles, repoRoot: root,
    }), { path: join(root, 'scripts/coverage/baseline.candidate.json') })
  }

  /** Keep a compiled copy of one file pair so the baseline can be built from either report. */
  function absoluteCoverage(root: string, files: { name: string, entry: ReturnType<typeof entry> }[]) {
    return Object.fromEntries(files.map(file => [join(root, file.name), { ...file.entry, path: join(root, file.name) }]))
  }

  it('parses the completion flags and keeps the gate separate from the test execution gate', () => {
    expect(parseArgs(['--require-complete'])).toMatchObject({ requireComplete: true })
    expect(parseArgs(['--policy', 'm8-e'])).toMatchObject({ policySpec: 'm8-e' })
    expect(parseArgs(['--policy=m8-e', '--require-complete'])).toMatchObject({ policySpec: 'm8-e', requireComplete: true })
    expect(() => parseArgs(['--policy'])).toThrow(/--policy requires/)
    expect(() => parseArgs(['--policy', '--json'])).toThrow(/--policy requires/)

    const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: entry() }])
    const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: entry() }])
    const sealed = seal(root, coverage)
    baseline(root, sealed, coverage)
    const result = runCheck({ repoRoot: root, manifestPath, requireComplete: true })
    expect(result.verdict).toBe('PASS-CANDIDATE')
    expect(result.completionGate).toMatchObject({ verdict: 'PASS', requiredLanes: ['vitest'], presentLanes: ['vitest'], reportedSeparately: true })
    expect(result.testExecutionGate.status).toBe('PASS')
    expect(result.testExecutionGate.reportedSeparately).toBe(true)
    const lines = renderVerdict(result)
    expect(lines.some(line => line.startsWith('completion gate (exact 100%): PASS'))).toBe(true)
    expect(lines.some(line => line.includes('none substitutes for another'))).toBe(true)
    expect(JSON.parse(renderJson(result)).completionGate).toMatchObject({ verdict: 'PASS' })
  })

  it('fails COMPLETION-FAIL when one branch is uncovered even though nothing regressed', () => {
    const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: entry({ branch: [1, 0] }) }])
    const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: entry({ branch: [1, 0] }) }])
    const sealed = seal(root, coverage)
    baseline(root, sealed, coverage)
    const result = runCheck({ repoRoot: root, manifestPath, requireComplete: true })
    expect(result.verdict).toBe('COMPLETION-FAIL')
    expect(result.exitCode).toBe(1)
    expect(result.findings.some(finding => finding.code === 'completion-file-metric-deficit')).toBe(true)
    expect(result.completionGate?.problems).toContainEqual(expect.objectContaining({ code: 'file-metric-deficit', metric: 'branches' }))
  })

  it('fails on a zero domain denominator and refuses a missing required lane', () => {
    const emptyEntry = { ...entry(), branchMap: {}, b: {} }
    const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: emptyEntry }])
    const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: emptyEntry }])
    const sealed = seal(root, coverage)
    baseline(root, sealed, coverage)
    const zero = runCheck({ repoRoot: root, manifestPath, requireComplete: true })
    expect(zero.verdict).toBe('COMPLETION-FAIL')
    expect(zero.completionGate?.problems).toContainEqual(expect.objectContaining({ code: 'zero-denominator', metric: 'branches' }))

    const policyPath = join(root, 'lane-policy.json')
    const policy = loadPolicySync({ spec: 'm8-e' })
    writeFileSync(policyPath, JSON.stringify({ ...policy, requiredLanes: ['vitest', 'm7-stop'] }))
    const missingLane = runCheck({ repoRoot: root, manifestPath, requireComplete: true, policySpec: policyPath })
    expect(missingLane.completionGate?.missingLanes).toEqual(['m7-stop'])
    expect(missingLane.completionGate?.problems).toContainEqual(expect.objectContaining({ code: 'required-lane-missing' }))
    expect(missingLane.verdict).toBe('COMPLETION-FAIL')
  })

  it('fails a per-file empty metric only under the strict denominator policy', () => {
    const { root, manifestPath } = tree([
      { name: 'src/a.ts', entry: entry() },
      { name: 'src/b.ts', entry: { ...entry(), branchMap: {}, b: {}, fnMap: {}, f: {} } },
    ])
    const coverage = absoluteCoverage(root, [
      { name: 'src/a.ts', entry: entry() },
      { name: 'src/b.ts', entry: { ...entry(), branchMap: {}, b: {}, fnMap: {}, f: {} } },
    ])
    const sealed = seal(root, coverage)
    baseline(root, sealed, coverage)
    const lenient = runCheck({ repoRoot: root, manifestPath, requireComplete: true, policySpec: 'm8-e' })
    expect(lenient.completionGate?.verdict).toBe('PASS')

    const strictPolicy = join(root, 'strict-policy.json')
    writeFileSync(strictPolicy, JSON.stringify({ ...loadPolicySync({ spec: 'm8-e' }), completion: { ...loadPolicySync({ spec: 'm8-e' }).completion, zeroDenominator: 'domain-and-file' } }))
    const strict = runCheck({ repoRoot: root, manifestPath, requireComplete: true, policySpec: strictPolicy })
    expect(strict.verdict).toBe('COMPLETION-FAIL')
    expect(strict.completionGate?.problems).toContainEqual(expect.objectContaining({ code: 'zero-denominator', file: 'src/b.ts' }))
  })

  it('never reports PASS from a diagnostic-only partial run', () => {
    const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: entry() }])
    const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: entry() }])
    const formal = seal(root, coverage)
    baseline(root, formal, coverage)
    seal(root, coverage, { partial: true })
    const result = runCheck({ repoRoot: root, manifestPath, requireComplete: true })
    expect(result.completionGate?.verdict).toBe('PASS')
    expect(result.testExecutionGate.status).toBe('PASS')
    expect(result.testExecutionGate.formal).toBe(false)
    expect(result.verdict).toBe('DIAGNOSTIC-ONLY')
    expect(result.exitCode).toBe(4)
  })

  it('reports the completion gate through the CLI and exits non-zero on a deficit', () => {
    const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: entry({ statements: [1, 0] }) }])
    const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: entry({ statements: [1, 0] }) }])
    const sealed = seal(root, coverage)
    baseline(root, sealed, coverage)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const previous = process.exitCode
    try {
      main(['--require-complete', '--json'], { repoRoot: root, manifestPath })
      expect(process.exitCode).toBe(1)
      const printed = JSON.parse(String(log.mock.calls.at(-1)?.[0]))
      expect(printed.verdict).toBe('COMPLETION-FAIL')
      expect(printed.completionGate.verdict).toBe('FAIL')
      expect(printed.testExecutionGate.reportedSeparately).toBe(true)
    } finally {
      process.exitCode = previous
      log.mockRestore()
    }
  })

  it('runs the coverage:gate CI command against a synthetic checkout', () => {
    const checkScript = fileURLToPath(new URL('../../scripts/coverage/check.mjs', import.meta.url))
    const runGate = (branch: [number, number]) => {
      const { root, manifestPath } = tree([{ name: 'src/a.ts', entry: entry({ branch }) }])
      const coverage = absoluteCoverage(root, [{ name: 'src/a.ts', entry: entry({ branch }) }])
      const sealed = seal(root, coverage)
      baseline(root, sealed, coverage)
      return spawnSync(process.execPath, [
        checkScript, '--repo-root', root, '--manifest', manifestPath, '--policy', 'm8-e', '--require-complete', '--json',
      ], { encoding: 'utf8' })
    }
    const pass = runGate([1, 1])
    expect(pass.status, String(pass.stderr) + String(pass.stdout)).toBe(0)
    expect(JSON.parse(pass.stdout)).toMatchObject({ verdict: 'PASS-CANDIDATE', completionGate: { verdict: 'PASS' } })

    const fail = runGate([1, 0])
    expect(fail.status).toBe(1)
    const printed = JSON.parse(fail.stdout)
    expect(printed.verdict).toBe('COMPLETION-FAIL')
    expect(printed.exitCode).toBe(1)
    expect(printed.completionGate.verdict).toBe('FAIL')
    expect(printed.completionGate.problems).toContainEqual(expect.objectContaining({ code: 'file-metric-deficit', metric: 'branches', uncovered: 1 }))
    expect(printed.testExecutionGate.status).toBe('PASS')
  })

  it('exposes the exact completion gate as a package script', () => {
    const packagePath = fileURLToPath(new URL('../../package.json', import.meta.url))
    const pkg = JSON.parse(readFileSync(packagePath, 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['coverage:check']).toBe('node scripts/coverage/check.mjs')
    expect(pkg.scripts['coverage:gate']).toBe('node scripts/coverage/check.mjs --policy m8-e --require-complete')
  })

  it('orders identity, scope, regression, completion and diagnostic verdicts explicitly', () => {
    const base = { identityProblems: [], findings: [], formal: true, unverifiedCount: 0, accepted: false }
    expect(decideVerdict({ ...base, completionFailed: true })).toBe('COMPLETION-FAIL')
    expect(decideVerdict({ ...base, formal: false, completionFailed: false })).toBe('DIAGNOSTIC-ONLY')
    expect(decideVerdict({ ...base, completionFailed: false })).toBe('PASS-CANDIDATE')
    expect(decideVerdict({ ...base, identityProblems: [{ code: 'x' }], completionFailed: true })).toBe('IDENTITY-FAIL')
    expect(decideVerdict({ ...base, findings: [{ code: 'scope-problem' }], completionFailed: true })).toBe('SCOPE-FAIL')
  })

  it('rejects a missing matrix lane and passes only a complete synthetic set', () => {
    const policy = loadPolicySync({ spec: 'm8-e' })
    const history = { verdict: 'PASS', coverageGate: { recorded: { exactHistoricalMappings: 11 } } }
    const changed = { incremental: { exact: true }, cumulative: { exact: true } }
    const obligations = policy.obligations.map(rule => ({ verdict: 'PASS', id: rule.id }))
    const partial = executionMatrix([{ platform: 'darwin', lane: 'vitest', digest: 'a', kind: 'sealed-run' }], policy.matrix)
    expect(partial.map(row => row.verdict)).toEqual(['PASS', 'INCOMPLETE', 'INCOMPLETE'])
    expect(gradeEvidenceSet({ matrix: partial, obligations, changed, history, complete: { verdict: 'PASS', required: true } }))
      .toMatchObject({ eligibility: 'INCOMPLETE', verdict: 'INCOMPLETE', gates: { matrix: 'INCOMPLETE', complete: 'PASS' } })

    const complete = executionMatrix(policy.matrix.map(row => ({ ...row, digest: row.platform + '-digest', kind: 'sealed-run' })), policy.matrix)
    expect(gradeEvidenceSet({ matrix: complete, obligations, changed, history, complete: { verdict: 'PASS', required: true } }))
      .toMatchObject({ eligibility: 'ELIGIBLE', verdict: 'PASS', gates: { matrix: 'PASS', complete: 'PASS' } })
    expect(gradeEvidenceSet({ matrix: complete, obligations, changed, history, complete: { verdict: 'FAIL', required: true } }))
      .toMatchObject({ eligibility: 'ELIGIBLE', verdict: 'FAIL', gates: { complete: 'FAIL' } })
  })

  it('deduplicates identical layers and refuses conflicting identities', () => {
    const layer = { id: 'layer-1', digest: 'a'.repeat(64), lane: 'vitest', platform: 'darwin' }
    expect(uniqueInputs([layer, { ...layer }])).toEqual([layer])
    expect(() => uniqueInputs([layer, { ...layer, digest: 'b'.repeat(64) }])).toThrow(/conflicting layer identity/)
    expect(uniqueInputs([{ ...layer, id: 'layer-2', digest: 'b'.repeat(64) }, layer]).map(input => input.id)).toEqual(['layer-1', 'layer-2'])
  })

  it('gates the evidence set verdict on completion only when the policy requires it', () => {
    const pass = { verdict: 'PASS' }
    const inputs = {
      matrix: [pass], obligations: [pass], changed: { incremental: { exact: true }, cumulative: { exact: true } },
      history: { verdict: 'PASS', coverageGate: { recorded: { exactHistoricalMappings: 11 } } },
    }
    expect(gradeEvidenceSet({ ...inputs, complete: { verdict: 'FAIL', required: true } })).toMatchObject({ verdict: 'FAIL', gates: { complete: 'FAIL' } })
    expect(gradeEvidenceSet({ ...inputs, complete: { verdict: 'FAIL', required: false } })).toMatchObject({ verdict: 'PASS', gates: { complete: 'NOT_REQUIRED' } })
    expect(gradeEvidenceSet({ ...inputs, complete: { verdict: 'PASS', required: true } })).toMatchObject({ verdict: 'PASS', gates: { complete: 'PASS' } })
    expect(gradeEvidenceSet({ ...inputs, complete: { verdict: 'PASS', required: false } })).toMatchObject({ verdict: 'PASS', gates: { complete: 'PASS' } })
    expect(gradeEvidenceSet(inputs).gates.complete).toBe('NOT_REQUIRED')
  })
})
