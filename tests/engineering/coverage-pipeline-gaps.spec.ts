import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addedLinesByFile, collectSourceChanges, compareChanges, mapBaseLineToCandidate, parseNameStatus, parseUnifiedHunks,
  resolveCommit,
} from '../../scripts/coverage/source-diff.mjs'
import {
  loadReportBundle, mappingMismatches, normalizePathKey, normalizeReport, normalizeReportForMerge, reportIdentityView,
  resolveTargetIdentity, validateCoverageEntry,
} from '../../scripts/coverage/merge.mjs'
import {
  normalizeCoverageKey, prepareCoverage, readBaselineFile, summaryTotals, validateFileCoverage, validateReportConsistency,
  writeCandidateBaseline,
} from '../../scripts/coverage/baseline.mjs'
import {
  digestReportFiles, evaluateTestResults, installedVersion, readRunManifest, sha256, writeRunManifest,
} from '../../scripts/coverage/run-manifest.mjs'
import {
  buildReportIdentityFromManifest, collectionFailure, collectionRefusalDetail, collectionReportContext, loadProviderReport,
  main as collectMain, readCoverageFinal, readCoverageFinalOrThrow, renderCollectionSummary, renderSummaryMarkdown,
  resolveCollectionManifest, runCollection, summarizeDomain,
} from '../../scripts/coverage/collect.mjs'
import { executeRun } from '../../scripts/coverage/run.mjs'
import { vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { makeLink } from '../fixtures/link.mjs'

const temporary: string[] = []

/** Create an isolated scratch directory removed after the test. */
function scratch(prefix: string): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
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

/** A valid statement/function/branch entry used by the validators. */
function validEntry() {
  const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })
  return {
    path: 'a.ts',
    statementMap: { 0: span(1, 0) },
    s: { 0: 1 },
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } },
    f: { 0: 1 },
    branchMap: { 0: { type: 'if', line: 1, loc: span(1, 0), locations: [span(1, 1), span(1, 2)] } },
    b: { 0: [1, 0] },
  }
}

describe('source diff evidence', () => {
  /** Create a Git checkout with one committed base state. */
  function repository(): { root: string, base: string } {
    const root = scratch('source-diff-')
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    git('init', '-q')
    write(root, 'a.mjs', 'export const a = 1\nexport const b = 2\n')
    write(root, 'old.mjs', 'export const gone = 1\n')
    write(root, 'stable.mjs', 'export const stable = 1\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    return { root, base: git('rev-parse', 'HEAD').trim() }
  }

  it('parses name-status records including renames, copies and malformed lines', () => {
    const statuses = parseNameStatus([
      'R100\told/a.mjs\tnew/a.mjs',
      'C75\tb.mjs\tcopy.mjs',
      'A\tadded.mjs',
      'D\tdeleted.mjs',
      'M\tmodified.mjs',
      'T\ttype.mjs',
      'R100\tonly-one-path',
      'X\tskipped.mjs',
      '',
    ].join('\n'))
    expect(statuses.get('new/a.mjs')).toEqual({ status: 'renamed', basePath: 'old/a.mjs' })
    expect(statuses.get('copy.mjs')).toEqual({ status: 'copied', basePath: 'b.mjs' })
    expect(statuses.get('added.mjs')).toEqual({ status: 'added', basePath: null })
    expect(statuses.get('deleted.mjs')).toEqual({ status: 'deleted', basePath: null })
    expect(statuses.get('modified.mjs')).toEqual({ status: 'modified', basePath: null })
    expect(statuses.get('type.mjs')).toEqual({ status: 'modified', basePath: null })
    expect(statuses.has('skipped.mjs')).toBe(false)
  })

  it('parses unified hunks, added files and deleted files', () => {
    const hunks = parseUnifiedHunks([
      'diff --git a/a.mjs b/a.mjs',
      '--- a/a.mjs',
      '+++ b/a.mjs',
      '@@ -1,2 +1,3 @@',
      '@@ -10 +11,0 @@',
      'diff --git a/new.mjs b/new.mjs',
      '--- /dev/null',
      '+++ b/new.mjs',
      '@@ -0,0 +1,2 @@',
      'diff --git a/gone.mjs b/gone.mjs',
      '--- a/gone.mjs',
      '+++ /dev/null',
      'unexpected line',
    ].join('\n'))
    expect(hunks.get('a.mjs')).toMatchObject({ basePath: null, hunks: [{ oldStart: 1, oldCount: 2, newStart: 1, newCount: 3 }, { oldStart: 10, oldCount: 1, newStart: 11, newCount: 0 }] })
    expect([...hunks.get('a.mjs')!.deletedLines]).toEqual([1, 2, 10])
    expect([...hunks.get('a.mjs')!.addedLines]).toEqual([1, 2, 3])
    expect([...hunks.get('new.mjs')!.addedLines]).toEqual([1, 2])
    expect(hunks.has('gone.mjs')).toBe(false)
  })

  it('maps base lines through insertions and replacements', () => {
    expect(mapBaseLineToCandidate([], 5)).toBe(5)
    expect(mapBaseLineToCandidate([{ oldStart: 10, oldCount: 1, newStart: 10, newCount: 2 }], 5)).toBe(5)
    expect(mapBaseLineToCandidate([{ oldStart: 10, oldCount: 1, newStart: 10, newCount: 2 }], 11)).toBe(12)
    expect(mapBaseLineToCandidate([{ oldStart: 10, oldCount: 0, newStart: 11, newCount: 3 }], 10)).toBe(10)
    expect(mapBaseLineToCandidate([{ oldStart: 10, oldCount: 0, newStart: 11, newCount: 3 }], 12)).toBe(15)
    expect(mapBaseLineToCandidate([{ oldStart: 3, oldCount: 2, newStart: 3, newCount: 1 }], 3)).toBeNull()
    expect(mapBaseLineToCandidate([{ oldStart: 3, oldCount: 2, newStart: 3, newCount: 1 }], 5)).toBe(4)
  })

  it('collects worktree changes, untracked additions and per-file line sets', () => {
    const { root, base } = repository()
    write(root, 'a.mjs', 'export const a = 1\nexport const b = 20\nexport const c = 3\n')
    write(root, 'new.mjs', 'export const n = 1\nexport const m = 2')
    rmSync(join(root, 'old.mjs'))
    const changes = collectSourceChanges({ repoRoot: root, base })
    expect(changes.base).toBe(base)
    expect(changes.candidate).toBe('worktree')
    expect(changes.files.get('a.mjs')).toMatchObject({ status: 'modified', basePath: null })
    expect(changes.files.get('old.mjs')).toMatchObject({ status: 'deleted' })
    expect(changes.files.get('new.mjs')!.addedLines).toEqual(new Set([1, 2]))
    expect(changes.files.has('stable.mjs')).toBe(false)
    const compared = compareChanges(changes)
    expect(compared.get('a.mjs')!.status).toBe('modified')
    expect(addedLinesByFile(changes).has('old.mjs')).toBe(false)
    expect(addedLinesByFile(changes).get('new.mjs')).toEqual(new Set([1, 2]))
    const withoutUntracked = collectSourceChanges({ repoRoot: root, base, includeUntracked: false })
    expect(withoutUntracked.files.has('new.mjs')).toBe(false)
    expect(resolveCommit(root, 'HEAD')).toBe(base)
    expect(() => collectSourceChanges({ repoRoot: root, base: '' })).toThrow(/base revision is required/)
  })
})

describe('merge path normalization and entry validation', () => {
  it('normalizes report keys and refuses unsafe or ambiguous paths', () => {
    expect(normalizePathKey('scripts/a.mjs', { repoRoot: '/repo' })).toEqual({ ok: true, path: 'scripts/a.mjs' })
    expect(normalizePathKey('/repo/scripts/a.mjs', { repoRoot: '/repo' })).toEqual({ ok: true, path: 'scripts/a.mjs' })
    expect(normalizePathKey('a//b/./c.mjs', { repoRoot: '/repo' })).toEqual({ ok: true, path: 'a/b/c.mjs' })
    expect(normalizePathKey('', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path' })
    expect(normalizePathKey('a\u0000b', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path' })
    expect(normalizePathKey('//server/share/a.mjs', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path' })
    expect(normalizePathKey('../a.mjs', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'path-traversal' })
    expect(normalizePathKey('/repo', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path' })
    expect(normalizePathKey('/other/a.mjs', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'absolute-outside-root' })
    expect(normalizePathKey('/other/a.mjs', { repoRoot: '/repo', strict: false })).toEqual({ ok: true, path: 'other/a.mjs' })
    expect(normalizePathKey('/other/pkg/a.mjs', { repoRoot: '/repo', knownFiles: ['pkg/a.mjs'] })).toEqual({ ok: true, path: 'pkg/a.mjs' })
    expect(normalizePathKey('/other/x/a.mjs', { repoRoot: '/repo', knownFiles: ['a.mjs', 'x/a.mjs'] })).toMatchObject({ ok: false, code: 'ambiguous-path' })
    expect(normalizePathKey('/other/z.mjs', { repoRoot: '/repo', knownFiles: ['a.mjs'] })).toMatchObject({ ok: false, code: 'absolute-outside-root' })
    expect(normalizePathKey('/repo/./', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path' })
    expect(normalizePathKey('C:/repo/a.mjs', { repoRoot: '/repo' })).toEqual({ ok: true, path: 'a.mjs' })
    expect(normalizePathKey('C:/elsewhere/a.mjs', { repoRoot: '/repo', strict: false })).toEqual({ ok: true, path: 'elsewhere/a.mjs' })
  })

  it('normalizes whole reports and reports duplicate or invalid keys', () => {
    expect(normalizeReportForMerge(null).problems).toEqual([expect.objectContaining({ code: 'invalid-coverage-report' })])
    const normalized = normalizeReportForMerge({ total: {}, '/repo/a.mjs': validEntry(), 'b.mjs': validEntry() }, { repoRoot: '/repo' })
    expect([...normalized.files.keys()]).toEqual(['a.mjs', 'b.mjs'])
    expect(normalized.problems).toEqual([])
    const duplicate = normalizeReportForMerge({ '/repo/a.mjs': validEntry(), 'a.mjs': validEntry() }, { repoRoot: '/repo' })
    expect(duplicate.problems).toEqual([expect.objectContaining({ code: 'duplicate-file-entry' })])
    const unsafe = normalizeReportForMerge({ '../x.mjs': validEntry(), '/outside/y.mjs': validEntry() }, { repoRoot: '/repo' })
    expect(unsafe.problems.map(problem => problem.code)).toEqual(['path-traversal', 'absolute-outside-root'])
    expect([...normalizeReport({ '/repo/a.mjs': validEntry(), total: {} }, '/repo').keys()]).toEqual(['a.mjs'])
    expect(() => normalizeReport({ '/repo/a.mjs': validEntry(), 'a.mjs': validEntry() }, '/repo')).toThrow(/duplicate file entry/)
  })

  it('refuses malformed count structures with precise codes', () => {
    const base = validEntry()
    const problems = (entry: unknown) => validateCoverageEntry('a.ts', entry)
    expect(problems(null)).toEqual([expect.objectContaining({ detail: 'a file coverage entry must be an object' })])
    expect(problems({ ...base, statementMap: null }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, s: null }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, statementMap: { 0: base.statementMap['0'], 1: base.statementMap['0'] } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, statementMap: { 0: { start: {}, end: {} } } }).map(p => p.code)).toEqual(['invalid-location'])
    expect(problems({ ...base, statementMap: { 0: 'nope' } }).some(p => p.code === 'invalid-location')).toBe(true)
    expect(problems({ ...base, branchMap: { 0: null } }).map(p => p.code)).toEqual(['invalid-count-structure', 'invalid-count-structure'])
    expect(problems({ ...base, branchMap: { 0: { type: '', line: 0, locations: 'x' } }, b: { 0: [] } }).map(p => p.code))
      .toEqual(['invalid-location', 'invalid-location', 'invalid-location'])
    expect(problems({ ...base, fnMap: { 0: { name: 'f' } } }).map(p => p.code)).toEqual(['invalid-location'])
    expect(problems({ ...base, fnMap: { 0: null } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, s: { 0: 1, 9: 1 } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, s: { 0: -1 } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, b: { 0: 3 } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, b: { 0: [1] } }).map(p => p.code)).toEqual(['invalid-count-structure'])
    expect(problems({ ...base, b: { 0: [1, -1] } }).map(p => p.code)).toEqual(['invalid-count-structure'])
  })

  it('compares mappings and report identities', () => {
    const left = validEntry()
    expect(mappingMismatches(left, structuredClone(left))).toEqual([])
    expect(mappingMismatches({ ...left, f: {} }, left)).toEqual(['functions:count-keys'])
    const moved = structuredClone(left)
    moved.statementMap = { 0: { start: { line: 9, column: 0 }, end: { line: 9, column: 1 } } }
    expect(mappingMismatches(moved, left)).toEqual(['statements:map'])
    expect(reportIdentityView(null)).toBeNull()
    expect(reportIdentityView({})).toBeNull()
    const report = { sourceFingerprint: 'f', scopeManifestFingerprint: 's', transformationContract: { provider: 'v8' }, platform: 'darwin-arm64', node: 'v24', harness: 'vitest', layer: 'node-v8' }
    expect(reportIdentityView(report)).toMatchObject({ form: 'report', sourceFingerprint: 'f', layer: 'node-v8' })
    const run = { coverageSourceFingerprint: 'c', tool: { platform: 'linux', node: 'v24', harness: 'vitest' }, transformationContract: { provider: 'v8' } }
    expect(reportIdentityView(run)).toMatchObject({ form: 'run', sourceFingerprint: 'c', platform: 'linux' })
    expect(resolveTargetIdentity({})).toMatchObject({ ok: false, problems: [{ code: 'target-identity-missing' }] })
    expect(resolveTargetIdentity({ targetIdentity: {} })).toMatchObject({ ok: false, problems: [{ code: 'target-identity-invalid' }] })
    expect(resolveTargetIdentity({ targetManifest: { manifestVersion: 1, status: 'started', identity: report } , kind: 'x' }))
      .toMatchObject({ ok: false, problems: [{ code: 'target-manifest-not-sealed' }] })
    expect(resolveTargetIdentity({ targetManifest: { status: 'sealed', runId: 'r', identity: report } })).toMatchObject({ ok: true, kind: 'run-manifest', runId: 'r' })
    expect(resolveTargetIdentity({ targetManifest: { status: 'sealed' } })).toMatchObject({ ok: false, problems: [{ code: 'target-identity-invalid' }] })
    expect(resolveTargetIdentity({ targetIdentity: report })).toMatchObject({ ok: true, kind: 'explicit' })
  })

  it('loads report bundles and refuses every unreadable form', () => {
    const root = scratch('merge-bundle-')
    expect(() => loadReportBundle(join(root, 'absent'))).toThrow(/missing coverage report/)
    mkdirSync(join(root, 'bad'))
    writeFileSync(join(root, 'bad', 'coverage-final.json'), '{')
    expect(() => loadReportBundle(join(root, 'bad'))).toThrow(/not valid JSON/)
    mkdirSync(join(root, 'no-identity'))
    writeFileSync(join(root, 'no-identity', 'coverage-final.json'), '{}')
    expect(() => loadReportBundle(join(root, 'no-identity'))).toThrow(/missing report identity sidecar/)
    mkdirSync(join(root, 'bad-identity'))
    writeFileSync(join(root, 'bad-identity', 'coverage-final.json'), '{}')
    writeFileSync(join(root, 'bad-identity', 'report-identity.json'), '{')
    expect(() => loadReportBundle(join(root, 'bad-identity'))).toThrow(/report identity is not valid JSON/)
    mkdirSync(join(root, 'run'))
    writeFileSync(join(root, 'run', 'coverage-final.json'), '{}')
    writeRunManifest(join(root, 'run'), { manifestVersion: 1, status: 'sealed', identity: { sourceFingerprint: 'f' }, layers: ['vitest'] })
    const loaded = loadReportBundle(join(root, 'run'))
    expect(loaded).toMatchObject({ identitySource: 'run-manifest', layer: 'vitest' })
    expect(loadReportBundle(join(root, 'run'), { identity: { sourceFingerprint: 'explicit', metadata: { lane: 'x' } }, layer: 'custom' }))
      .toMatchObject({ identitySource: 'explicit', layer: 'custom', metadata: { lane: 'x' } })
  })
})

describe('baseline validation and collection', () => {
  it('normalizes keys and validates file coverage', () => {
    const repo = process.platform === 'win32' ? 'C:\\repo' : '/repo'
    expect(normalizeCoverageKey(join(repo, 'src', 'a.ts'), repo)).toBe('src/a.ts')
    expect(normalizeCoverageKey('src' + sep + 'a.ts', repo)).toBe('src/a.ts')
    if (process.platform !== 'win32') expect(normalizeCoverageKey('src\\a.ts', repo)).toBe('src\\a.ts')
    expect(validateFileCoverage('a.ts', null)).toEqual([expect.objectContaining({ code: 'invalid-file-entry' })])
    const base = validEntry()
    expect(validateFileCoverage('a.ts', {})).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'incomplete-map' })]))
    expect(validateFileCoverage('a.ts', { ...base, s: { 9: 1 } }).map(p => p.code)).toContain('count-map-key-mismatch')
    expect(validateFileCoverage('a.ts', { ...base, branchMap: { 0: { line: 1, locations: [null] } } }).map(p => p.code)).toContain('invalid-branch-locations')
    expect(validateFileCoverage('a.ts', { ...base, branchMap: { 0: { locations: [base.branchMap['0'].locations[0]] } } }).map(p => p.code)).toContain('invalid-location')
    expect(validateFileCoverage('a.ts', { ...base, b: { 0: [] } }).map(p => p.code)).toContain('incomplete-branch-counts')
    expect(validateFileCoverage('a.ts', { ...base, b: { 0: [1, -2] } }).map(p => p.code)).toContain('invalid-count')
    expect(validateFileCoverage('a.ts', { ...base, statementMap: { 0: {} } }).map(p => p.code)).toContain('invalid-location')
    expect(validateFileCoverage('a.ts', { ...base, s: { 0: 1.5 } }).map(p => p.code)).toContain('invalid-count')
    expect(validateFileCoverage('a.ts', { ...base, fnMap: { 0: {} } }).map(p => p.code)).toContain('invalid-location')
    expect(validateFileCoverage('a.ts', base)).toEqual([])
  })

  it('prepares coverage and refuses out-of-root or duplicate keys', () => {
    const base = validEntry()
    const repo = process.platform === 'win32' ? 'C:\\repo' : '/repo'
    const prepared = prepareCoverage({ coverage: { total: {}, [join(repo, 'a.ts')]: base, [join(repo, 'b.ts')]: base }, repoRoot: repo })
    expect([...prepared.entries.keys()]).toEqual(['a.ts', 'b.ts'])
    expect(prepared.problems).toEqual([])
    const unsafe = prepareCoverage({ coverage: { '/outside/a.ts': base, 'a.ts': base, [join(repo, 'a.ts')]: base }, repoRoot: repo })
    expect(unsafe.problems.map(problem => problem.code)).toEqual(['out-of-scope-file', 'duplicate-file-entry'])
    expect(summaryTotals({}).statements).toEqual({ covered: 0, total: 0 })
    expect(summaryTotals({ statements: { covered: 1, total: 2 } }).statements).toEqual({ covered: 1, total: 2 })
  })

  it('proves summary/object consistency, including line-only excess', () => {
    const objects = new Map([['a.ts', { statements: { covered: 1, total: 1 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 1, total: 1 } }]])
    const summary = (overrides = {}) => new Map([['a.ts', {
      statements: { covered: 1, total: 1 }, branches: { covered: 0, total: 0 }, functions: { covered: 1, total: 1 }, lines: { covered: 1, total: 1 }, ...overrides,
    }]])
    expect(validateReportConsistency({ objects, providerFiles: summary() })).toEqual([])
    expect(validateReportConsistency({ objects, providerFiles: summary({ statements: { covered: 0, total: 1 } }) })[0]).toMatchObject({ code: 'summary-object-mismatch', metric: 'statements' })
    expect(validateReportConsistency({ objects, providerFiles: summary({ lines: { covered: 0, total: 1 } }) })[0]).toMatchObject({ metric: 'lines' })
    expect(validateReportConsistency({ objects, providerFiles: new Map() })).toEqual([])
    expect(validateReportConsistency({ objects, providerFiles: new Map([['a.ts', {}]]) })).toEqual([])
  })

  it('reads and writes baselines safely', () => {
    const root = scratch('baseline-io-')
    expect(() => readBaselineFile(join(root, 'absent.json'))).toThrow(expect.objectContaining({ code: 'baseline-missing' }))
    writeFileSync(join(root, 'broken.json'), '{')
    expect(() => readBaselineFile(join(root, 'broken.json'))).toThrow(expect.objectContaining({ code: 'baseline-unreadable' }))
    expect(() => writeCandidateBaseline({ kind: 'candidate' }, { path: join(root, 'baseline.accepted.json') })).toThrow(/never be written to the accepted baseline path/)
    expect(() => writeCandidateBaseline({ kind: 'accepted' }, { path: join(root, 'candidate.json') })).toThrow(/only a candidate/)
  })
})

describe('run manifest helpers and collection identity', () => {
  it('reads, writes and digests manifests without trusting unreadable content', () => {
    const root = scratch('run-manifest-')
    expect(readRunManifest(join(root, 'absent'))).toBeNull()
    mkdirSync(join(root, 'corrupt'))
    writeFileSync(join(root, 'corrupt', 'run-manifest.json'), '{')
    expect(readRunManifest(join(root, 'corrupt'))).toBeNull()
    writeRunManifest(join(root, 'good'), { manifestVersion: 1, runId: 'r' })
    expect(readRunManifest(join(root, 'good'))).toEqual({ manifestVersion: 1, runId: 'r' })
    expect(digestReportFiles(join(root, 'good'))).toEqual({})
    writeFileSync(join(root, 'good', 'coverage-final.json'), '{}')
    writeFileSync(join(root, 'good', 'lcov.info'), 'TN:\n')
    expect(Object.keys(digestReportFiles(join(root, 'good')))).toEqual(['coverage-final.json', 'lcov.info'])
    const results = join(root, 'vitest-results.json')
    expect(evaluateTestResults({ reportDir: root }).problems).toEqual([expect.objectContaining({ code: 'test-results-missing' })])
    writeFileSync(results, '{')
    expect(evaluateTestResults({ reportDir: root }).problems).toContainEqual(expect.objectContaining({ code: 'test-results-malformed' }))
    writeFileSync(results, JSON.stringify({ testResults: [], numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true }))
    expect(evaluateTestResults({ reportDir: root, reports: { 'vitest-results.json': { sha256: 'deadbeef' } } }).problems.map(problem => problem.code))
      .toEqual(expect.arrayContaining(['test-results-digest-mismatch', 'test-counts-inconsistent']))
    expect(installedVersion('@deepseek-ai/dsh', root)).toBe('missing')
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ version: '1.2.3' }))
    expect(installedVersion('@deepseek-ai/dsh', root)).toBe('1.2.3')
    write(root, 'pnpm/node_modules/pkg/package.json', JSON.stringify({ version: '4.5.6' }))
    write(root, 'node_modules/.pnpm/node_modules/pkg/package.json', JSON.stringify({ version: '4.5.6' }))
    expect(installedVersion('pkg', root)).toBe('4.5.6')
  })

  it('refuses provider reports and manifests without a readable identity', () => {
    const root = scratch('collect-identity-')
    expect(() => loadProviderReport(join(root, 'absent'), root)).toThrow(expect.objectContaining({ code: 'report-missing' }))
    mkdirSync(join(root, 'bad'))
    writeFileSync(join(root, 'bad', 'coverage-summary.json'), '{')
    expect(() => loadProviderReport(join(root, 'bad'), root)).toThrow(expect.objectContaining({ code: 'report-unreadable' }))
    writeFileSync(join(root, 'bad', 'coverage-summary.json'), JSON.stringify({ total: {}, [join(root, 'a.ts')]: {} }))
    expect([...loadProviderReport(join(root, 'bad'), root).keys()]).toEqual(['a.ts'])

    const scope = { domains: [{ id: 'product', included: ['a.ts'] }] }
    expect(() => buildReportIdentityFromManifest({ manifest: { identity: null }, scope, repoRoot: root }))
      .toThrow(expect.objectContaining({ code: 'run-identity-missing' }))
    const identity = { coverageSourceFingerprint: 'f', fileCounts: { coverageSource: 2 }, tool: {}, transformationContract: {} }
    expect(() => buildReportIdentityFromManifest({ manifest: { identity }, scope, repoRoot: root }))
      .toThrow(expect.objectContaining({ code: 'scope-drift' }))
    identity.fileCounts.coverageSource = 1
    const built = buildReportIdentityFromManifest({ manifest: { runId: 'r', status: 'sealed', identity }, scope, repoRoot: root })
    expect(built).toMatchObject({ runId: 'r', fileCount: 1, sourceFingerprint: 'f', provider: 'unknown', providerVersion: 'unknown' })
  })

  it('collects a sealed report into a candidate baseline', async () => {
    const root = scratch('collect-run-')
    execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
    const manifest = {
      manifestVersion: 1, measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
      domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
      wholeRepositoryAudit: {
        executableExtensions: [], exclusions: [],
        categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
      },
    }
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest))
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
    write(root, 'tests/x.spec.ts', 'export const synthetic = true\n')
    const counts = { numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true, testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }] }
    await executeRun({
      repoRoot: root, reportDir: 'coverage',
      spawnVitest: async ({ reportDir }) => {
        writeFileSync(join(reportDir, 'coverage-final.json'), '{}\n')
        writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
        writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(counts))
        return { exitCode: 0, signal: null, spawnError: null }
      },
    })
    const collection = runCollection({
      repoRoot: root,
      reportDir: 'coverage',
      scopeManifestPath: join(root, 'scripts/coverage/scope.manifest.json'),
      writeBaseline: true,
      candidateBaselinePath: join(root, 'scripts/coverage/baseline.candidate.json'),
      producedAt: '2026-01-01T00:00:00.000Z',
    })
    expect(collection.report.domains).toEqual({})
    expect(collection.baseline?.candidate.kind).toBe('candidate')
    expect(sha256(JSON.stringify(collection.report))).toMatch(/^[a-f0-9]{64}$/)
  })
})


describe('collect command line', () => {
  /** A checkout whose scope manifest classifies every fixture file. */
  function scopeCheckout(): { root: string, manifestPath: string } {
    const root = scratch('collect-cli-')
    execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
    write(root, 'src/a.ts', 'export const a = 1\n')
    write(root, 'src/skip.ts', 'export const skip = 1\n')
    write(root, 'src/plugin.py', 'print(1)\n')
    write(root, 'src/data.json', '{}\n')
    const manifest = {
      manifestVersion: 1,
      measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
      domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/*.ts'], excludes: [{ pattern: 'src/skip.ts', reason: 'fixture exclusion' }] }],
      outOfLanguageScope: [{ pattern: 'src/*.py', language: 'Python' }],
      nonSourceContent: [{ pattern: 'src/*.json', reason: 'fixture data' }],
      plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
      wholeRepositoryAudit: {
        executableExtensions: [], exclusions: [],
        categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
      },
    }
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest))
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
    write(root, 'tests/x.spec.ts', 'export const synthetic = true\n')
    return { root, manifestPath: join(root, 'scripts/coverage/scope.manifest.json') }
  }

  /** A checkout whose empty scope can seed a candidate baseline. */
  function runCheckout(): { root: string, manifestPath: string } {
    const root = scratch('collect-run-cli-')
    execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
    const manifest = {
      manifestVersion: 1, measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
      domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
      wholeRepositoryAudit: {
        executableExtensions: [], exclusions: [],
        categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
      },
    }
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest))
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
    write(root, 'tests/x.spec.ts', 'export const synthetic = true\n')
    return { root, manifestPath: join(root, 'scripts/coverage/scope.manifest.json') }
  }

  /** Seal one synthetic run into the checkout. */
  async function seal(root: string, { partial = false, results }: { partial?: boolean, results?: Record<string, unknown> } = {}) {
    const counts = results ?? {
      numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
      numPendingTests: 0, numTodoTests: 0, success: true,
      testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
    }
    return executeRun({
      repoRoot: root, reportDir: 'coverage', extraArgs: partial ? ['tests/x.spec.ts'] : [],
      spawnVitest: async ({ reportDir }) => {
        writeFileSync(join(reportDir, 'coverage-final.json'), '{}\n')
        writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
        writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(counts))
        return { exitCode: 0, signal: null, spawnError: null }
      },
    })
  }

  it('prints the scope classification without executing a provider', async () => {
    const { root, manifestPath } = scopeCheckout()
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(collectMain(['--scope-only'], { repoRoot: root, manifestPath })).toBe(0)
      const text = log.mock.calls.map(call => String(call[0])).join('\n')
      expect(text).toContain('product: in-scope=1 excluded=1')
      expect(text).toContain('excluded src/skip.ts — fixture exclusion')
      expect(text).toContain('out-of-language src/plugin.py [Python]')
      expect(text).toContain('non-source src/data.json')
      expect(text).toContain('scope: OK (')
    } finally {
      log.mockRestore()
    }
  })

  it('refuses an unknown argument and an unidentified run', () => {
    const { root, manifestPath } = runCheckout()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(collectMain(['--bogus'], { repoRoot: root, manifestPath })).toBe(2)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('coverage collect refused')
      expect(collectMain([], { repoRoot: root, manifestPath })).toBe(3)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('coverage collection refused [identity-fail]')
    } finally {
      error.mockRestore()
    }
  })

  it('prints a sealed collection and writes an explicitly requested candidate', async () => {
    const { root, manifestPath } = runCheckout()
    await seal(root)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(collectMain([], { repoRoot: root, manifestPath })).toBe(0)
      let text = log.mock.calls.map(call => String(call[0])).join('\n')
      expect(text).toContain('coverage evidence identity: SEALED')
      expect(text).toContain('test execution gate: PASS')
      expect(text).toContain('baseline: none written')

      expect(collectMain(['--write-baseline'], { repoRoot: root, manifestPath })).toBe(0)
      text = log.mock.calls.map(call => String(call[0])).join('\n')
      expect(text).toContain('baseline: CANDIDATE written to')
      expect(text).toContain('BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED)')
    } finally {
      log.mockRestore()
    }
  })

  it('refuses a non-formal baseline and warns when a diagnostic candidate is explicitly allowed', async () => {
    const { root, manifestPath } = runCheckout()
    await seal(root, { partial: true })
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(collectMain(['--write-baseline'], { repoRoot: root, manifestPath })).toBe(2)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('coverage collection refused [not-formal-run]')
      expect(collectMain(['--write-baseline', '--allow-diagnostic'], { repoRoot: root, manifestPath })).toBe(0)
      const text = log.mock.calls.map(call => String(call[0])).join('\n')
      expect(text).toContain('WARNING: diagnostic candidate written')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('summarizes a provider entry that omits some metric families', () => {
    const summary = summarizeDomain(
      { id: 'product', label: 'Product', included: ['a.ts'], excluded: [] },
      new Map([['a.ts', { statements: { covered: 1, total: 1 } }]]),
    )
    expect(summary.branches).toMatchObject({ covered: 0, total: 0 })
    expect(summary.statements).toMatchObject({ covered: 1, total: 1 })
  })
})


describe('source diff edge evidence', () => {
  /** A Git checkout with one committed base. */
  function repository(): { root: string, base: string } {
    const root = scratch('source-diff-edge-')
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.test', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    git('init', '-q')
    write(root, 'base.mjs', 'export const base = 1\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    return { root, base: git('rev-parse', 'HEAD').trim() }
  }

  it('skips nameless status lines and records a repeated old-path header', () => {
    expect(parseNameStatus('M\nA\n')).toEqual(new Map())
    expect([...parseNameStatus('M\nA\ta.mjs')]).toEqual([['a.mjs', { status: 'added', basePath: null }]])
    const hunks = parseUnifiedHunks([
      'diff --git a/a.mjs b/a.mjs',
      '+++ b/a.mjs',
      '@@ -1 +1 @@',
      '--- a/redirected.mjs',
      '@@ -2 +2 @@',
    ].join('\n'))
    expect(hunks.get('a.mjs')!.basePath).toBe('redirected.mjs')
  })

  it('records an empty untracked file and a binary file with no unified hunk', () => {
    const { root, base } = repository()
    write(root, 'empty.mjs', '')
    writeFileSync(join(root, 'binary.bin'), Buffer.from([0, 1, 2, 3]))
    execFileSync('git', ['add', 'binary.bin'], { cwd: root, stdio: 'ignore' })
    const changes = collectSourceChanges({ repoRoot: root, base })
    expect(changes.files.get('empty.mjs')!.addedLines.size).toBe(0)
    const binary = changes.files.get('binary.bin')!
    expect(binary.status).toBe('added')
    expect([...binary.addedLines]).toEqual([1])
  })

  it('ignores an untracked entry that no longer exists on disk', () => {
    const { root, base } = repository()
    makeLink(join(root, 'missing-target.mjs'), join(root, 'dangling.mjs'))
    const changes = collectSourceChanges({ repoRoot: root, base })
    expect(changes.files.has('dangling.mjs')).toBe(false)
  })
})


describe('collect helpers and CLI residuals', () => {
  it('reads a required coverage report and resolves the collection manifest', () => {
    const root = scratch('collect-helpers-')
    expect(readCoverageFinal(root)).toMatchObject({ coverage: null, error: expect.stringContaining('missing coverage-final.json') })
    expect(() => readCoverageFinalOrThrow(root)).toThrow(expect.objectContaining({ code: 'report-missing' }))
    write(root, 'bad/coverage-final.json', '{')
    expect(readCoverageFinal(join(root, 'bad')).error).toMatch(/cannot parse/)
    write(root, 'good/coverage-final.json', '{"a":1}')
    expect(readCoverageFinal(join(root, 'good')).coverage).toEqual({ a: 1 })
    expect(readCoverageFinalOrThrow(join(root, 'good'))).toEqual({ a: 1 })

    const manifestPath = join(root, 'scope.json')
    writeFileSync(manifestPath, JSON.stringify({ manifestVersion: 1, measurement: { provider: 'v8' }, domains: [] }))
    expect(resolveCollectionManifest({ scopeManifestPath: manifestPath, repoRoot: root }).manifestVersion).toBe(1)
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify({ manifestVersion: 1, measurement: { provider: 'v8' }, domains: [] }))
    expect(resolveCollectionManifest({ repoRoot: root }).domains).toEqual([])
  })

  it('derives report context and refusal detail with every fallback', () => {
    const manifest = { measurement: { provider: 'v8' } }
    const full = collectionReportContext({
      runId: 'r', status: 'sealed', startedAt: 's', finishedAt: 'f',
      identity: { tool: { vitest: '4', coverageProvider: '4.1.12', node: 'v24', platform: 'linux', arch: 'x64' }, transformationContract: { provider: 'v8' } },
      execution: { testExecutionGate: 'PASS', testSuiteCompleteness: 'PASS', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'PASS', plan: { kind: 'full-suite' } },
    }, manifest, '/repo/coverage')
    expect(full).toMatchObject({ tool: { vitest: '4', provider: 'v8', platform: 'linux-x64' }, run: { testPlan: 'full-suite', testExecutionGate: 'PASS' } })
    const empty = collectionReportContext({}, manifest, '/repo/coverage')
    expect(empty.tool).toMatchObject({ vitest: 'unknown', coverageProvider: 'unknown', provider: 'v8', node: process.version })
    expect(empty.tool.platform).toBe(process.platform + '-' + process.arch)
    expect(empty.run).toMatchObject({
      testExecutionGate: 'NOT_RUN', testSuiteCompleteness: 'NOT_RUN', coverageEvidenceIntegrity: 'NOT_RUN',
      formalBaselineEligibility: 'NOT_RUN', testPlan: 'unclassified',
    })
    expect(collectionRefusalDetail({
      verification: { testExecutionGate: 'FAIL', testSuiteCompleteness: 'FAIL', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'FAIL' },
      manifest: {},
    })).toEqual({
      testExecutionGate: 'FAIL', testSuiteCompleteness: 'FAIL', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'FAIL',
      testPlan: null, formalProblems: [], counts: null,
    })
    expect(collectionRefusalDetail({
      verification: { testExecutionGate: 'PASS', testSuiteCompleteness: 'PASS', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'PASS', formalProblems: [{ code: 'x' }] },
      manifest: { execution: { plan: { kind: 'partial' }, counts: { total: 1 } } },
    })).toMatchObject({ testPlan: { kind: 'partial' }, counts: { total: 1 }, formalProblems: [{ code: 'x' }] })
  })

  it('renders the collection summary and markdown with missing counters', () => {
    const metric = (covered: number, total: number) => ({ covered, total, skipped: 0, uncovered: total - covered, pct: total === 0 ? 100 : (covered / total) * 100, complete: covered === total })
    const domain = {
      id: 'product', label: 'Product', fileCount: 1, measuredFileCount: 1, notMeasured: [],
      statements: metric(0, 1), branches: metric(0, 0), functions: metric(0, 1), lines: metric(0, 1),
      files: [{ file: 'src/a.ts', measured: true, statements: metric(0, 1), branches: metric(0, 0), functions: metric(0, 1), lines: metric(0, 1) }],
    }
    const report = { domains: { product: domain }, sourceFingerprint: 'f' }
    const baseline = { path: '/repo/baseline.candidate.json', runId: 'run-1', candidate: { diagnosticOnly: true, testExecutionGate: 'FAIL' } }
    const rendered = renderCollectionSummary({
      report, identity: { sourceFingerprint: 'f' }, manifest: {}, absoluteReportDir: '/repo/coverage', identityPath: '/repo/coverage/report-identity.json',
      baseline, writeBaselineRequested: true,
    })
    expect(rendered.join('\n')).toContain('product: files=1/1 measured')
    expect(rendered.join('\n')).toContain('statements: 0/1')
    expect(rendered.join('\n')).toContain('NOT_RUN')
    expect(rendered.join('\n')).toContain('baseline: CANDIDATE written to /repo/baseline.candidate.json')

    const withoutBaseline = renderCollectionSummary({
      report, identity: { sourceFingerprint: 'f' }, manifest: { execution: { plan: { kind: 'partial' } } },
      absoluteReportDir: '/repo/coverage', identityPath: '/repo/coverage/report-identity.json', baseline: null, writeBaselineRequested: false,
    })
    expect(withoutBaseline.join('\n')).toContain('baseline: none written')
    expect(withoutBaseline.join('\n')).toContain('test plan: partial')
    const markdown = renderSummaryMarkdown(report as never)
    expect(markdown).toContain('| statements | 0 | 1 | 1 | 0.00% | no |')
    expect(markdown).toContain('| branches | 0 | 0 | 0 | 100.00% | yes |')
  })

  it('refuses an unclassified scope and an unscoped scope-only listing', () => {
    const root = scratch('collect-scope-')
    const manifestPath = join(root, 'scripts/coverage/scope.manifest.json')
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify({
      manifestVersion: 1, measurement: { provider: 'v8' },
      domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/*.ts'], excludes: [] }],
      outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: [] },
    }))
    write(root, 'src/a.js', 'export const a = 1\n')
    expect(() => runCollection({ repoRoot: root, manifestPath, scopeManifestPath: manifestPath, reportDir: 'coverage' } as never))
      .toThrow(expect.objectContaining({ code: 'scope-problem' }))

    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(collectMain(['--scope-only'], { repoRoot: root, manifestPath })).toBe(2)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('scope problems:')
      // The default manifest is repository-relative and resolves in this checkout.
      write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify({
        manifestVersion: 1, measurement: { provider: 'v8' }, domains: [],
        outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
        ignoreDirectivePolicy: { approved: [], directivePatterns: [] },
      }))
      expect(collectMain(['--scope-only'], { repoRoot: root })).toBe(0)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('scope: OK')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('runs the module CLI guard in-process', async () => {
    const modulePath = new URL('../../scripts/coverage/collect.mjs', import.meta.url)
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, fileURLToPath(modulePath), '--bogus']
      vi.resetModules()
      await import('../../scripts/coverage/collect.mjs')
      expect(process.exitCode).toBe(2)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('coverage collect refused')
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      error.mockRestore()
    }
  })

  it('describes refusals from coded, generic and non-Error throws', () => {
    const coded = Object.assign(new Error('coded failure'), { code: 'identity-fail', detail: { reason: 'x' } })
    expect(collectionFailure(coded)).toEqual({ code: 'identity-fail', message: 'coded failure', detail: { reason: 'x' } })
    expect(collectionFailure(new Error('plain failure'))).toEqual({ code: 'collection-error', message: 'plain failure', detail: undefined })
    expect(collectionFailure('text failure')).toEqual({ code: 'collection-error', message: 'text failure', detail: undefined })
  })

  it('omits the baseline line when a write was requested but no candidate exists', () => {
    const rendered = renderCollectionSummary({
      manifest: { runId: 'r', execution: {} }, identity: { sourceFingerprint: 'f' }, absoluteReportDir: '/tmp/report',
      identityPath: '/tmp/report/report-identity.json', report: { domains: {} }, baseline: null, writeBaselineRequested: true,
    } as never)
    expect(rendered.join('\n')).not.toContain('baseline: none written')
  })

  it('reports a manifest parse failure without a structured detail block', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'collect-broken-manifest-')))
    temporary.push(root)
    mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
    writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), '{')
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(collectMain([], { repoRoot: root })).toBe(2)
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('coverage collection refused')
    } finally { error.mockRestore() }
  })

  it('counts partial metric families and missing provider fields', () => {
    const summary = summarizeDomain({ id: 'p', label: 'P', included: ['a.ts'], excluded: [] }, new Map([['a.ts', { statements: {} }]]))
    expect(summary.statements).toMatchObject({ covered: 0, total: 0 })
    expect(summary.branches).toMatchObject({ covered: 0, total: 0 })
  })
})
