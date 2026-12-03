import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { judgeDiffCoverage, parseDiffArgs, emptyDiffResult, renderDiffCoverage, DIFF_EXIT_CODES } from '../../scripts/coverage/diff-coverage.mjs'
import { offsetToPosition, parseSourceMap } from '../../scripts/coverage/layers/source-map.mjs'
import { startRun, sealRun } from '../../scripts/coverage/run-manifest.mjs'

const DIFF_CLI = fileURLToPath(new URL('../../scripts/coverage/diff-coverage.mjs', import.meta.url))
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

function write(tree: string, relativePath: string, content: string): string {
  const target = join(tree, relativePath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  return target
}

/** Build one change evidence map from `[file, status, addedLines]` triples. */
function changesOf(entries: Array<[string, string, number[]]>) {
  const map = new Map<string, { status: string; basePath: string | null; addedLines: Set<number>; deletedLines: Set<number> }>()
  for (const [file, status, addedLines] of entries) {
    map.set(file, { status, basePath: null, addedLines: new Set(addedLines), deletedLines: new Set() })
  }
  return map
}

/** Istanbul entry with one statement per `[startLine, endLine, count]` triple. */
function statementsEntry(triples: Array<[number, number, number]>) {
  const statementMap: Record<string, unknown> = {}
  const s: Record<string, number> = {}
  triples.forEach(([startLine, endLine, count], index) => {
    statementMap[String(index)] = { start: { line: startLine, column: 0 }, end: { line: endLine, column: 10 } }
    s[String(index)] = count
  })
  return { statementMap, s, branchMap: {}, b: {}, fnMap: {}, f: {} }
}

/** Istanbul entry with one branch and the supplied per-location counts on one line. */
function sameLineBranches(line: number, counts: number[]) {
  return {
    statementMap: {},
    s: {},
    branchMap: {
      '0': {
        line,
        type: 'cond-expr',
        locations: counts.map((_, index) => ({ start: { line, column: index * 10 }, end: { line, column: index * 10 + 5 } })),
      },
    },
    b: { '0': counts },
    fnMap: {},
    f: {},
  }
}

describe('changed-code judgement', () => {
  it('owes every object of an added file', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/added.ts', 'added', [1, 2, 3]]]),
      coverage: { 'src/added.ts': statementsEntry([[1, 1, 1], [2, 2, 0], [3, 3, 1]]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/added.ts']),
    })
    expect(result.verdict).toBe('UNCOVERED')
    expect(result.exitCode).toBe(DIFF_EXIT_CODES.UNCOVERED)
    expect(result.totals.statements).toEqual({ total: 3, covered: 2, uncovered: 1 })
    expect(result.uncovered.statements.map((entry: { start: { line: number } }) => entry.start.line)).toEqual([2])
  })

  it('judges only objects that intersect the added lines of a modified file', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/modified.ts', 'modified', [3]]]),
      coverage: {
        'src/modified.ts': { ...statementsEntry([[1, 1, 0], [3, 3, 0], [9, 9, 0]]), branchMap: {}, b: {}, fnMap: {}, f: {} },
      },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/modified.ts']),
    })
    expect(result.verdict).toBe('UNCOVERED')
    expect(result.totals.statements).toEqual({ total: 1, covered: 0, uncovered: 1 })
  })

  it('judges a multi-line statement by range intersection, not by its start line', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/multi.ts', 'modified', [4]]]),
      coverage: { 'src/multi.ts': statementsEntry([[2, 5, 0]]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/multi.ts']),
    })
    expect(result.totals.statements).toEqual({ total: 1, covered: 0, uncovered: 1 })
  })

  it('does not owe a changed line that the statement only ends at with column zero', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/end.ts', 'modified', [6]]]),
      coverage: {
        'src/end.ts': {
          statementMap: { '0': { start: { line: 1, column: 0 }, end: { line: 6, column: 0 } } },
          s: { '0': 0 },
          branchMap: {}, b: {}, fnMap: {}, f: {},
        },
      },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/end.ts']),
    })
    expect(result.totals.statements).toEqual({ total: 0, covered: 0, uncovered: 0 })
    expect(result.zeroDenominator).toBe(true)
    expect(result.verdict).toBe('CLEAN')
  })

  it('judges a multi-line function by range intersection', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/fn.ts', 'modified', [12]]]),
      coverage: {
        'src/fn.ts': {
          statementMap: {},
          s: {},
          branchMap: {},
          b: {},
          fnMap: { '0': { name: 'f', decl: { start: { line: 10, column: 0 }, end: { line: 15, column: 1 } }, loc: { start: { line: 10, column: 0 }, end: { line: 15, column: 1 } }, line: 10 } },
          f: { '0': 0 },
        },
      },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/fn.ts']),
    })
    expect(result.totals.functions).toEqual({ total: 1, covered: 0, uncovered: 1 })
  })

  it('judges several branch locations on one line independently', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/branch.ts', 'modified', [2]]]),
      coverage: { 'src/branch.ts': sameLineBranches(2, [1, 0, 0]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/branch.ts']),
    })
    expect(result.totals.branches).toEqual({ total: 3, covered: 1, uncovered: 2 })
    expect(result.uncovered.branches).toHaveLength(2)
    expect(result.verdict).toBe('UNCOVERED')
  })

  it('records a deleted file as a deletion fact without an uncovered object', () => {
    const changes = new Map([['src/gone.ts', { status: 'deleted', basePath: null, addedLines: new Set<number>(), deletedLines: new Set([1, 2, 3]) }]])
    const result = judgeDiffCoverage({ changes, coverage: {}, repoRoot: '/repo', scopeFiles: new Set(['src/gone.ts']) })
    expect(result.verdict).toBe('CLEAN')
    expect(result.exitCode).toBe(DIFF_EXIT_CODES.CLEAN)
    expect(result.deletions).toEqual([{ file: 'src/gone.ts', basePath: null, deletedLines: 3 }])
    expect(result.totals.statements).toEqual({ total: 0, covered: 0, uncovered: 0 })
    expect(result.zeroDenominator).toBe(true)
  })

  it('reports no obligations as no denominator instead of 100 percent', () => {
    const result = judgeDiffCoverage({ changes: new Map(), coverage: {}, repoRoot: '/repo' })
    expect(result.verdict).toBe('CLEAN')
    expect(result.zeroDenominator).toBe(true)
    expect(result.percentages.statements).toBeNull()
    expect(result.percentages.lines).toBeNull()
  })

  it('marks a changed executable file without coverage as UNVERIFIED', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/unmeasured.ts', 'modified', [4]]]),
      coverage: {},
      repoRoot: '/repo',
      scopeFiles: new Set(['src/unmeasured.ts']),
    })
    expect(result.verdict).toBe('UNVERIFIED')
    expect(result.exitCode).toBe(2)
    expect(result.unverified.map((entry: { code: string }) => entry.code)).toContain('missing-coverage-entry')
  })

  it('skips an out-of-scope or non-executable changed file instead of judging it', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['docs/readme.md', 'modified', [1]], ['scripts/notes.txt', 'modified', [1]]]),
      coverage: { 'docs/readme.md': statementsEntry([[1, 1, 0]]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/a.ts', 'docs/readme.md']),
    })
    expect(result.skipped.map((entry: { reason: string }) => entry.reason).sort()).toEqual(['non-executable-file', 'out-of-scope-file'])
    expect(result.verdict).toBe('CLEAN')
  })

  it('invalidates the judgement when the coverage entry is structurally broken', () => {
    const broken = statementsEntry([[1, 1, 1]]) as Record<string, Record<string, unknown>>
    broken.s['9'] = 1
    const result = judgeDiffCoverage({
      changes: changesOf([['src/broken.ts', 'modified', [1]]]),
      coverage: { 'src/broken.ts': broken },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/broken.ts']),
    })
    expect(result.verdict).toBe('INVALID')
    expect(result.invalid.some((entry: { code: string }) => entry.code === 'invalid-count-structure')).toBe(true)
  })

  it('invalidates the judgement when a deleted file is still measured', () => {
    const changes = new Map([['src/gone.ts', { status: 'deleted', basePath: null, addedLines: new Set<number>(), deletedLines: new Set([1]) }]])
    const result = judgeDiffCoverage({
      changes,
      coverage: { 'src/gone.ts': statementsEntry([[1, 1, 1]]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/gone.ts']),
    })
    expect(result.verdict).toBe('INVALID')
    expect(result.invalid.map((entry: { code: string }) => entry.code)).toContain('deleted-file-present-in-report')
  })

  it('invalidates the judgement on report identity problems', () => {
    const result = judgeDiffCoverage({
      changes: changesOf([['src/a.ts', 'modified', [1]]]),
      coverage: { 'src/a.ts': statementsEntry([[1, 1, 1]]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/a.ts']),
      identityProblems: [{ code: 'identity-mismatch', field: 'sourceFingerprint' }],
    })
    expect(result.verdict).toBe('INVALID')
  })
})

// ---------------------------------------------------------------------------
// Source-map based judgement

const TS_SAMPLE = "export function classify(value: number): string {\n  if (value > 0) {\n    return 'positive'\n  }\n  return 'non-positive'\n}\nexport const result = classify(1)\n"

/** Compile the TypeScript sample and return the generated text plus its real map. */
function compileSample() {
  const result = ts.transpileModule(TS_SAMPLE, {
    fileName: 'src/sample.ts',
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, sourceMap: true },
  })
  const output = (result.outputText ?? '').replace(/\n\/\/# sourceMappingURL=.*\n?/u, '\n')
  const mapText = result.sourceMapText ?? ''
  return { output, map: parseSourceMap(mapText) }
}

/** Istanbul statement entry at one generated offset span. */
function generatedStatementEntry(source: string, spans: Array<{ token: string; count: number }>) {
  const statementMap: Record<string, unknown> = {}
  const s: Record<string, number> = {}
  spans.forEach(({ token, count }, index) => {
    const offset = source.indexOf(token)
    expect(offset).toBeGreaterThanOrEqual(0)
    const start = offsetToPosition(source, offset)
    const end = offsetToPosition(source, Math.min(source.length, offset + token.length))
    statementMap[String(index)] = { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } }
    s[String(index)] = count
  })
  return { statementMap, s, branchMap: {}, b: {}, fnMap: {}, f: {} }
}

describe('source-map aware changed-code judgement', () => {
  it('judges the original TypeScript line instead of the generated bundle line', () => {
    const compiled = compileSample()
    const sourceMaps = new Map([['dist/sample.js', { map: compiled.map, resolveSource: () => 'src/sample.ts' }]])
    const result = judgeDiffCoverage({
      changes: changesOf([['src/sample.ts', 'modified', [3]]]),
      coverage: { 'dist/sample.js': generatedStatementEntry(compiled.output, [{ token: "'positive'", count: 0 }]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/sample.ts']),
      sourceMaps,
    })
    expect(result.verdict).toBe('UNCOVERED')
    expect(result.totals.statements).toEqual({ total: 1, covered: 0, uncovered: 1 })
    expect(result.uncovered.statements[0]).toMatchObject({ file: 'src/sample.ts', start: { line: 3 } })
  })

  it('does not judge a generated object that maps outside the added lines', () => {
    const compiled = compileSample()
    const sourceMaps = new Map([['dist/sample.js', { map: compiled.map, resolveSource: () => 'src/sample.ts' }]])
    const result = judgeDiffCoverage({
      changes: changesOf([['src/sample.ts', 'modified', [7]]]),
      coverage: { 'dist/sample.js': generatedStatementEntry(compiled.output, [{ token: "'positive'", count: 0 }]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/sample.ts']),
      sourceMaps,
    })
    expect(result.totals.statements).toEqual({ total: 0, covered: 0, uncovered: 0 })
    expect(result.verdict).toBe('CLEAN')
  })

  it('blocks a clean verdict when a generated object is unmappable', () => {
    const emptyMap = parseSourceMap({ version: 3, sources: ['src/sample.ts'], names: [], mappings: '' })
    const result = judgeDiffCoverage({
      changes: changesOf([['src/sample.ts', 'modified', [3]]]),
      coverage: { 'dist/sample.js': generatedStatementEntry('const a = 1\n', [{ token: 'a', count: 1 }]) },
      repoRoot: '/repo',
      scopeFiles: new Set(['src/sample.ts']),
      sourceMaps: new Map([['dist/sample.js', { map: emptyMap, resolveSource: () => 'src/sample.ts' }]]),
    })
    expect(result.verdict).toBe('UNVERIFIED')
    expect(result.unverified.map((entry: { code: string }) => entry.code)).toContain('unmappable-position')
    expect(result.exitCode).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// CLI contract

describe('diff coverage command line', () => {
  /** Build a scratch Git repository whose candidate worktree adds two statements. */
  function diffRepository(): { tree: string; entryFor: (secondCount: number) => object } {
    const tree = scratch('diff-cli-')
    const git = (...args: string[]) => execFileSync('git', args, { cwd: tree, encoding: 'utf8' })
    git('init', '-q')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    const manifest = {
      manifestVersion: 1,
      measurement: { provider: 'v8', tool: '@vitest/coverage-v8', sourceMaps: true, includeUnloadedFiles: true },
      domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
      outOfLanguageScope: [],
      nonSourceContent: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
    }
    write(tree, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest, null, 2))
    write(tree, 'src/a.ts', 'export const a = 1\n')
    git('add', '-A')
    git('commit', '-qm', 'base')
    write(tree, 'src/a.ts', 'export const a = 1\nexport function f() {\n  return 1\n}\n')
    return {
      tree,
      entryFor: (secondCount: number) => ({
        'src/a.ts': {
          path: 'src/a.ts',
          statementMap: {
            '0': { start: { line: 2, column: 0 }, end: { line: 4, column: 1 } },
            '1': { start: { line: 3, column: 2 }, end: { line: 3, column: 10 } },
          },
          s: { '0': 1, '1': secondCount },
          branchMap: {}, b: {}, fnMap: {}, f: {},
        },
      }),
    }
  }

  /** Seal a report over the current worktree and return the report directory. */
  function sealReport(tree: string, coverage: object): string {
    const reportDir = join(tree, 'coverage')
    mkdirSync(reportDir, { recursive: true })
    writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify(coverage))
    writeFileSync(join(reportDir, 'coverage-summary.json'), JSON.stringify({ total: {} }))
    const counts = { testFiles: 1, testSuites: 1, total: 2, passed: 2, failed: 0, skipped: 0, todo: 0, success: true }
    writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({
      numTotalTestSuites: counts.testSuites,
      numTotalTests: counts.total,
      numPassedTests: counts.passed,
      numFailedTests: counts.failed,
      numPendingTests: counts.skipped,
      numTodoTests: counts.todo,
      success: counts.success,
      testResults: [{ name: 'synthetic.spec.ts', status: 'passed' }],
    }))
    startRun({ repoRoot: tree, reportDir: 'coverage', command: 'test', argv: [] })
    sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts })
    return reportDir
  }

  function runCli(tree: string, args: string[]) {
    const child = spawnSync(process.execPath, [DIFF_CLI, ...args, '--json'], { cwd: tree, encoding: 'utf8' })
    let payload: Record<string, unknown> | null = null
    try {
      payload = JSON.parse(child.stdout)
    } catch {
      payload = null
    }
    return { status: child.status, payload, stdout: child.stdout, stderr: child.stderr }
  }

  it('exits 0 for a clean change, 1 for uncovered changed code and 2 for an invalid report', () => {
    const { tree, entryFor } = diffRepository()
    sealReport(tree, entryFor(1))
    const clean = runCli(tree, ['--base', 'HEAD'])
    expect(clean.status).toBe(0)
    expect(clean.payload).toMatchObject({ verdict: 'CLEAN', exitCode: 0 })
    expect(clean.payload?.manifest).toMatchObject({ ok: true, formal: true })

    sealReport(tree, entryFor(0))
    const uncovered = runCli(tree, ['--base', 'HEAD'])
    expect(uncovered.status).toBe(1)
    expect(uncovered.payload).toMatchObject({ verdict: 'UNCOVERED', exitCode: 1 })
    expect(uncovered.payload?.uncovered).toMatchObject({ statements: [{ file: 'src/a.ts' }] })

    writeFileSync(join(tree, 'coverage', 'coverage-final.json'), JSON.stringify(entryFor(1), null, 2))
    const tampered = runCli(tree, ['--base', 'HEAD'])
    expect(tampered.status).toBe(2)
    expect(tampered.payload).toMatchObject({ verdict: 'INVALID', exitCode: 2 })
    const tamperedInvalid = ((tampered.payload?.invalid ?? []) as Array<{ code: string }>).map(entry => entry.code)
    expect(tamperedInvalid).toContain('report-digest-mismatch')
  })

  it('rejects an unverifiable invocation explicitly', () => {
    const { tree } = diffRepository()
    const noBase = runCli(tree, [])
    expect(noBase.status).toBe(2)
    expect(noBase.payload).toMatchObject({ verdict: 'INVALID' })
    const noBaseInvalid = ((noBase.payload?.invalid ?? []) as Array<{ code: string }>).map(entry => entry.code)
    expect(noBaseInvalid).toContain('invalid-argument')
  })

  it('parses the stable command contract', () => {
    const options = parseDiffArgs(['--base', 'HEAD~1', '--candidate', 'origin/main', '--report-dir', 'cov', '--json', '--source-map', 'dist/a.js=dist/a.js.map'])
    expect(options).toMatchObject({ base: 'HEAD~1', candidate: 'origin/main', reportDir: 'cov', json: true })
    expect(options.sourceMaps).toEqual([{ generatedPath: 'dist/a.js', mapPath: 'dist/a.js.map' }])
    expect(() => parseDiffArgs(['--nonsense'])).toThrow('unknown argument')
  })

  it('parses the explicit diagnostic flag without changing the default', () => {
    expect(parseDiffArgs(['--base', 'HEAD']).allowDiagnostic).toBe(false)
    expect(parseDiffArgs(['--base', 'HEAD', '--allow-diagnostic']).allowDiagnostic).toBe(true)
  })

  it('renders the four diagnostic gates without a ReferenceError and keeps exit 3', () => {
    const { tree, entryFor } = diffRepository()
    sealReport(tree, entryFor(1))
    const failedCounts = { testFiles: 1, testSuites: 1, total: 2, passed: 1, failed: 1, skipped: 0, todo: 0, success: false }
    writeFileSync(join(tree, 'coverage', 'vitest-results.json'), JSON.stringify({
      numTotalTestSuites: failedCounts.testSuites,
      numTotalTests: failedCounts.total,
      numPassedTests: failedCounts.passed,
      numFailedTests: failedCounts.failed,
      numPendingTests: failedCounts.skipped,
      numTodoTests: failedCounts.todo,
      success: failedCounts.success,
      testResults: [{ name: 'synthetic.spec.ts', status: 'failed' }],
    }))
    sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 1, counts: failedCounts })

    const human = spawnSync(process.execPath, [DIFF_CLI, '--base', 'HEAD', '--allow-diagnostic'], { cwd: tree, encoding: 'utf8' })
    expect(human.status).toBe(3)
    expect(human.stderr).not.toContain('ReferenceError')
    expect(human.stdout).toContain('diagnostic only: the coverage run is not formal-baseline eligible')
    expect(human.stdout).toContain('test execution gate FAIL')
    expect(human.stdout).toContain('test suite completeness PASS')
    expect(human.stdout).toContain('coverage evidence integrity PASS')
    expect(human.stdout).toContain('formal baseline eligibility FAIL')
    expect(human.stdout).toContain('verdict: DIAGNOSTIC (exit 3)')

    const json = runCli(tree, ['--base', 'HEAD', '--allow-diagnostic'])
    expect(json.status).toBe(3)
    expect(json.payload).toMatchObject({
      verdict: 'DIAGNOSTIC',
      exitCode: 3,
      manifest: {
        testExecutionGate: 'FAIL',
        testSuiteCompleteness: 'PASS',
        coverageEvidenceIntegrity: 'PASS',
        formalBaselineEligibility: 'FAIL',
      },
    })
  })

  it('renders an invalid judgement as zero obligations instead of a malformed result', () => {
    const result = emptyDiffResult({ invalid: [{ code: 'report-missing' }] })
    expect(result.totals.statements).toEqual({ total: 0, covered: 0, uncovered: 0 })
    expect(result.percentages.lines).toBeNull()
    expect(result.exitCode).toBe(DIFF_EXIT_CODES.INVALID)
    const lines = renderDiffCoverage(result)
    expect(lines.join('\n')).toContain('INVALID')
    expect(lines.join('\n')).toContain('verdict: INVALID (exit 2)')
  })
})
