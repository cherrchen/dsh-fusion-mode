import { describe, expect, it } from 'vitest'
import {
  DIFF_VERDICTS, emptyDiffResult, judgeDiffCoverage, mapEntryToOriginal, normalizeChanges, parseDiffArgs, renderDiffCoverage,
} from '../../scripts/coverage/diff-coverage.mjs'
import { parseSourceMap } from '../../scripts/coverage/layers/source-map.mjs'

const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })

/** One Istanbul entry whose objects sit on the requested lines. */
function entry(options: { statementLines?: number[], branchLines?: number[], functionLines?: number[], covered?: boolean } = {}) {
  const covered = options.covered ?? true
  const statementLines = options.statementLines ?? [2]
  const branchLines = options.branchLines ?? []
  const functionLines = options.functionLines ?? []
  const count = covered ? 1 : 0
  const result: Record<string, unknown> = {
    path: 'x',
    statementMap: Object.fromEntries(statementLines.map((line, index) => [index, span(line, 0)])),
    s: Object.fromEntries(statementLines.map((_, index) => [index, count])),
    branchMap: Object.fromEntries(branchLines.map((line, index) => [index, { type: 'if', line, loc: span(line, 0), locations: [span(line, 1), span(line, 2)] }])),
    b: Object.fromEntries(branchLines.map((_, index) => [index, [count, count]])),
    fnMap: Object.fromEntries(functionLines.map((line, index) => [index, { name: 'f', decl: span(line, 0), loc: span(line, 0), line }])),
    f: Object.fromEntries(functionLines.map((_, index) => [index, count])),
  }
  return result
}

describe('change normalization', () => {
  it('accepts a Map, a collected result and a plain object', () => {
    const fromMap = normalizeChanges(new Map([['a.ts', { status: 'added', addedLines: [1, '2', -1, 1.5] }]]))
    expect(fromMap.get('a.ts')).toMatchObject({ status: 'added', addedLines: new Set([1, 2]), basePath: null, hunks: [] })
    const collected = normalizeChanges({ files: new Map([['b.ts', { status: 'modified', basePath: 'old.ts', addedLines: new Set([3]), deletedLines: [4], hunks: [{ oldStart: 1 }] }]]) })
    expect(collected.get('b.ts')).toMatchObject({ basePath: 'old.ts', addedLines: new Set([3]), deletedLines: new Set([4]), hunks: [{ oldStart: 1 }] })
    const plain = normalizeChanges({ 'c.ts': { addedLines: [5] }, '': { addedLines: [6] } })
    expect([...plain.keys()]).toEqual(['c.ts'])
    expect(plain.get('c.ts')).toMatchObject({ status: 'modified', addedLines: new Set([5]) })
    expect(() => normalizeChanges(null)).toThrow(/change evidence must be/)
  })
})

describe('generated to original mapping', () => {
  const map = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA,CAAC' })
  const multi = parseSourceMap({ version: 3, sources: ['a.ts', 'b.ts'], names: [], mappings: 'AAAA,CCAA' })

  it('maps statements, branch arms and functions onto source positions', () => {
    const result = mapEntryToOriginal({
      generatedKey: 'dist/a.js',
      entry: {
        statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 },
        branchMap: { 0: { type: 'if', line: 1, locations: [{ start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }] } }, b: { 0: [0] },
        fnMap: { 0: { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }, loc: span(1, 0), line: 1 } }, f: { 0: 1 },
      },
      map,
      resolveSource: (index: number) => map.sources[index] ?? null,
    })
    expect(result.unmappable).toEqual([])
    expect(result.files.get('a.ts')).toMatchObject({ statements: [{ covered: true }], lines: [{ line: 1, covered: true }] })
    expect(result.files.get('a.ts')!.branches[0]).toMatchObject({ line: 1, covered: false })
    expect(result.files.get('a.ts')!.functions[0]).toMatchObject({ covered: true })
  })

  it('tolerates absent maps and counters while mapping generated positions', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA,CAAC' })
    const bare = mapEntryToOriginal({ generatedKey: 'dist/a.js', entry: {}, map, resolveSource: () => 'a.ts' })
    expect(bare.files.size).toBe(0)
    const sparse = mapEntryToOriginal({
      generatedKey: 'dist/a.js',
      entry: {
        statementMap: { 0: { start: { line: 1 }, end: { line: 1, column: 1 } } },
        branchMap: { 0: { type: 'if', line: 1, locations: [{ start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }] } },
        fnMap: { 0: { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } } },
      },
      map,
      resolveSource: () => 'a.ts',
    })
    expect(sparse.files.get('a.ts')).toMatchObject({ statements: [{ count: 0 }], branches: [{ count: 0 }], functions: [{ count: 0 }] })
    const noLocations = mapEntryToOriginal({
      generatedKey: 'dist/a.js',
      entry: { statementMap: {}, s: {}, branchMap: { 0: { type: 'if', line: 1 } }, b: { 0: [1] }, fnMap: {}, f: {} },
      map,
      resolveSource: () => 'a.ts',
    })
    expect(noLocations.files.size).toBe(0)
  })

  it('reports unmappable, cross-source and unresolvable objects instead of guessing', () => {
    const result = mapEntryToOriginal({
      generatedKey: 'dist/a.js',
      entry: {
        statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }, 1: { start: { line: 3, column: 0 }, end: { line: 3, column: 0 } } }, s: { 0: 1, 1: 1 },
        branchMap: { 0: { type: 'if', line: 1, locations: [] } }, b: { 0: [] },
        fnMap: { 0: { decl: undefined }, 1: { name: 'g', decl: { start: { line: 3, column: 0 }, end: { line: 3, column: 0 } } } }, f: { 1: 1 },
      },
      map,
      resolveSource: () => null,
    })
    expect(result.unmappable.length).toBeGreaterThan(0)
    const cross = mapEntryToOriginal({
      generatedKey: 'dist/a.js',
      entry: { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} },
      map: multi,
      resolveSource: (index: number) => multi.sources[index] ?? null,
    })
    expect(cross.unmappable).toEqual([expect.objectContaining({ kind: 'statement', reason: 'no-reliable-original-range' })])
  })
})

describe('changed-code judgement', () => {
  it('passes an added file whose objects are all covered', () => {
    const result = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added', addedLines: [1, 2] } },
      coverage: { 'src/a.ts': entry({ statementLines: [1, 2], branchLines: [2], functionLines: [1] }) },
    })
    expect(result).toMatchObject({ verdict: DIFF_VERDICTS.CLEAN, exitCode: 0, zeroDenominator: false })
    expect(result.totals.statements).toEqual({ total: 2, covered: 2, uncovered: 0 })
    expect(result.changeCounts.added).toBe(1)
  })

  it('rejects one uncovered branch arm on an added line', () => {
    const result = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'modified', addedLines: [2] } },
      coverage: { 'src/a.ts': { ...entry({ statementLines: [2], branchLines: [2], covered: false }) } },
    })
    expect(result.verdict).toBe(DIFF_VERDICTS.UNCOVERED)
    expect(result.exitCode).toBe(1)
    expect(result.uncovered.branches[0]).toMatchObject({ file: 'src/a.ts', line: 2 })
  })

  it('records deletions, skips non-executable/out-of-scope files and refuses unknown statuses', () => {
    const clean = judgeDiffCoverage({
      changes: {
        'src/gone.ts': { status: 'deleted', deletedLines: [1, 2] },
        'docs/readme.md': { status: 'modified', addedLines: [1] },
        'src/outside.ts': { status: 'modified', addedLines: [1] },
        'src/weird.ts': { status: 'mystery', addedLines: [1] },
      },
      coverage: { 'src/a.ts': entry() },
      scopeFiles: new Set(['src/a.ts', 'src/gone.ts', 'src/weird.ts']),
    })
    expect(clean.deletions).toEqual([{ file: 'src/gone.ts', basePath: null, deletedLines: 2 }])
    expect(clean.skipped).toEqual([
      { file: 'docs/readme.md', reason: 'out-of-scope-file' },
      { file: 'src/outside.ts', reason: 'out-of-scope-file' },
    ])
    const nonExecutable = judgeDiffCoverage({
      changes: { 'docs/readme.md': { status: 'modified', addedLines: [1] } },
      coverage: {},
      scopeFiles: new Set(['docs/readme.md']),
    })
    expect(nonExecutable.skipped).toEqual([{ file: 'docs/readme.md', reason: 'non-executable-file' }])
    expect(clean.invalid).toContainEqual(expect.objectContaining({ code: 'unknown-change-status', status: 'mystery' }))
    expect(clean.verdict).toBe(DIFF_VERDICTS.INVALID)
    expect(clean.exitCode).toBe(2)
  })

  it('marks a missing coverage entry and a deleted-but-measured file invalid or unverified', () => {
    const missing = judgeDiffCoverage({
      changes: { 'src/missing.ts': { status: 'modified', addedLines: [1] } },
      coverage: { 'src/a.ts': entry() },
    })
    expect(missing.unverified).toEqual([expect.objectContaining({ file: 'src/missing.ts', code: 'missing-coverage-entry' })])
    expect(missing.verdict).toBe(DIFF_VERDICTS.UNVERIFIED)
    expect(missing.exitCode).toBe(2)
    const deleted = judgeDiffCoverage({
      changes: { 'src/gone.ts': { status: 'deleted' } },
      coverage: { 'src/gone.ts': entry() },
    })
    expect(deleted.invalid).toEqual([expect.objectContaining({ code: 'deleted-file-present-in-report', file: 'src/gone.ts' })])
    expect(deleted.verdict).toBe(DIFF_VERDICTS.INVALID)
  })

  it('refuses invalid identity, invalid report structure and diagnostic-only evidence', () => {
    const identity = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'src/a.ts': entry({ covered: true }) },
      identityProblems: [{ code: 'identity-mismatch' }],
    })
    expect(identity.verdict).toBe(DIFF_VERDICTS.INVALID)
    expect(identity.invalid).toContainEqual({ code: 'identity-mismatch' })
    const structure = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'src/a.ts': { s: {} } },
    })
    expect(structure.invalid.some(problem => problem.code === 'invalid-count-structure')).toBe(true)
    expect(structure.verdict).toBe(DIFF_VERDICTS.INVALID)
    const diagnostic = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'src/a.ts': entry() },
      forceDiagnostic: true,
    })
    expect(diagnostic.verdict).toBe(DIFF_VERDICTS.DIAGNOSTIC)
    expect(diagnostic.exitCode).toBe(3)
  })

  it('reports a zero denominator when no changed line carries an obligation', () => {
    const result = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'modified', addedLines: [9] } },
      coverage: { 'src/a.ts': entry({ statementLines: [2], branchLines: [2] }) },
    })
    expect(result.zeroDenominator).toBe(true)
    expect(result.verdict).toBe(DIFF_VERDICTS.CLEAN)
    expect(result.percentages.statements).toBeNull()
  })

  it('maps generated coverage through a source map before judging', () => {
    const map = parseSourceMap({ version: 3, sources: ['src/a.ts'], names: [], mappings: 'AAAA,CAAC' })
    const mapped = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added', addedLines: [1] } },
      coverage: { 'dist/a.js': { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} } },
      sourceMaps: new Map([['dist/a.js', { map, resolveSource: () => 'src/a.ts' }]]),
      scopeFiles: new Set(['dist/a.js', 'src/a.ts']),
    })
    expect(mapped.files[0]).toMatchObject({ file: 'src/a.ts', totals: { statements: { total: 1, covered: 1 } } })
    expect(mapped.verdict).toBe(DIFF_VERDICTS.CLEAN)

    const unmappable = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'dist/b.js': { statementMap: { 0: { start: { line: 3, column: 0 }, end: { line: 3, column: 0 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} } },
      sourceMaps: new Map([['dist/b.js', { map }]]),
      scopeFiles: new Set(['dist/b.js']),
    })
    expect(unmappable.unverified).toEqual([expect.objectContaining({ file: 'dist/b.js', code: 'unmappable-position' })])
    expect(unmappable.verdict).toBe(DIFF_VERDICTS.UNVERIFIED)
  })
})

describe('diff coverage rendering and CLI', () => {
  it('renders uncovered, deleted, unverified, invalid, skipped and diagnostic lines', () => {
    const base = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'modified', addedLines: [2] } },
      coverage: { 'src/a.ts': entry({ statementLines: [2], branchLines: [2], covered: false }) },
    })
    base.deletions.push({ file: 'src/gone.ts', basePath: null, deletedLines: 3 })
    base.unverified.push({ file: 'src/u.ts', code: 'missing-coverage-entry' }, { file: 'src/v.ts', code: 'missing-coverage-entry', detail: 'no entry' })
    base.invalid.push({ code: 'synthetic-invalid' })
    base.skipped.push({ file: 'src/s.md', reason: 'non-executable-file' })
    const text = renderDiffCoverage(base).join('\n')
    expect(text).toContain('changed-code coverage')
    expect(text).toContain('UNCOVERED src/a.ts')
    expect(text).toContain('line 2')
    expect(text).toContain('DELETED src/gone.ts (3 lines removed; no coverage obligation)')
    expect(text).toContain('UNVERIFIED src/u.ts: missing-coverage-entry')
    expect(text).toContain('INVALID {"code":"synthetic-invalid"}')
    expect(text).toContain('SKIPPED src/s.md: non-executable-file')
    expect(text).toContain('verdict: UNCOVERED (exit 1)')

    const diagnostic = renderDiffCoverage({
      ...base, verdict: DIFF_VERDICTS.DIAGNOSTIC,
      manifest: { testExecutionGate: 'FAIL', testSuiteCompleteness: 'FAIL', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'FAIL' },
    }).join('\n')
    expect(diagnostic).toContain('diagnostic only: the coverage run is not formal-baseline eligible')
    expect(diagnostic).toContain('test execution gate FAIL')
  })

  it('truncates more than fifty uncovered objects and reports the remainder', () => {
    const lines = Array.from({ length: 55 }, (_, index) => index + 1)
    const result = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'src/a.ts': entry({ statementLines: lines, covered: false }) },
    })
    const text = renderDiffCoverage(result).join('\n')
    expect(text).toContain('... 5 more')
  })

  it('renders an empty invalid judgement', () => {
    const empty = emptyDiffResult({ invalid: [{ code: 'report-unreadable' }] })
    expect(empty).toMatchObject({ verdict: DIFF_VERDICTS.INVALID, zeroDenominator: false, files: [], changeCounts: { added: 0 } })
    expect(empty.totals.statements).toEqual({ total: 0, covered: 0, uncovered: 0 })
    expect(renderDiffCoverage(empty).join('\n')).toContain('INVALID {"code":"report-unreadable"}')
  })

  it('parses the diff command line in both forms', () => {
    expect(parseDiffArgs([])).toEqual({ base: null, candidate: 'worktree', reportDir: 'coverage', json: false, sourceMaps: [], allowDiagnostic: false })
    expect(parseDiffArgs(['--base', 'HEAD~1', '--candidate', 'HEAD', '--report-dir', 'out', '--json', '--allow-diagnostic']))
      .toMatchObject({ base: 'HEAD~1', candidate: 'HEAD', reportDir: 'out', json: true, allowDiagnostic: true })
    expect(parseDiffArgs(['--source-map', 'dist/a.js=a.js.map']).sourceMaps).toEqual([{ generatedPath: 'dist/a.js', mapPath: 'a.js.map' }])
    expect(parseDiffArgs(['--base']).base).toBeNull()
    expect(parseDiffArgs(['--candidate']).candidate).toBe('worktree')
    expect(parseDiffArgs(['--report-dir']).reportDir).toBe('coverage')
    expect(() => parseDiffArgs(['--source-map', 'no-separator'])).toThrow(/expects <generatedPath>=<mapFile>/)
    expect(() => parseDiffArgs(['--source-map', '=a.map'])).toThrow(/expects/)
    expect(() => parseDiffArgs(['--bogus'])).toThrow(/unknown argument/)
  })
})
