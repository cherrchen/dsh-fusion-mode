import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  analyzeHistoricalScope,
  baselineScopeManifestFingerprint,
  runCheck,
} from '../../scripts/coverage/check.mjs'
import {
  acceptCandidateBaseline, buildCandidateBaseline, writeCandidateBaseline,
} from '../../scripts/coverage/baseline.mjs'
import {
  historicalObjectUniverseFingerprint,
  resolveScopeIdentity,
  scopePolicyFingerprint,
  sha256,
  startRun,
  sealRun,
  classifyTestPlan,
} from '../../scripts/coverage/run-manifest.mjs'
import { loadManifest, resolveScope } from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []
const MANIFEST_PATH = 'scripts/coverage/scope.manifest.json'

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
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

/** Build one synthetic scope manifest over the given product includes. */
function scopeManifest(includes: string[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manifestVersion: 2,
    description: 'synthetic historical scope identity',
    measurement: {
      provider: 'v8',
      tool: '@vitest/coverage-v8',
      reportsDirectory: 'coverage',
      reporters: ['json', 'json-summary'],
      sourceMaps: true,
      includeUnloadedFiles: true,
    },
    domains: [{ id: 'product', label: 'Product Coverage', roots: ['src'], includes, excludes: [] }],
    outOfLanguageScope: [],
    nonSourceContent: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore', 'c8 ignore'] },
    ...overrides,
  }
}

interface TreeOptions {
  manifest?: Record<string, unknown>
  git?: boolean
  gitignore?: string
}

/** Create one scratch coverage target. */
function createTree(files: Record<string, string>, options: TreeOptions = {}): { tree: string, base: string | null } {
  const tree = scratch('coverage-historical-scope-')
  write(tree, MANIFEST_PATH, JSON.stringify(options.manifest ?? scopeManifest(['src/**/*.ts']), null, 2))
  // Root-anchored so the scratch tree tracks scripts/coverage/, exactly like
  // the real repository; the manifest must be reconstructible at the base
  // revision through Git.
  write(tree, '.gitignore', options.gitignore ?? '/coverage/\n')
  for (const [file, text] of Object.entries(files)) write(tree, file, text)
  if (options.git === true) {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: tree })
    execFileSync('git', ['config', 'user.email', 'scope@example.com'], { cwd: tree })
    execFileSync('git', ['config', 'user.name', 'Scope Test'], { cwd: tree })
    execFileSync('git', ['add', '-A'], { cwd: tree })
    execFileSync('git', ['commit', '-q', '-m', 'base'], { cwd: tree })
    return { tree, base: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: tree, encoding: 'utf8' }).trim() }
  }
  return { tree, base: null }
}

function span(startLine: number, endLine = startLine, startColumn = 0, endColumn = 10) {
  return { start: { line: startLine, column: startColumn }, end: { line: endLine, column: endColumn } }
}

interface CoverageSpec {
  statements?: Array<{ span: ReturnType<typeof span>, count: number }>
  branches?: Array<{ line: number, type?: string, locations: Array<{ span: ReturnType<typeof span>, count: number }> }>
}

/** Build one synthetic Istanbul file entry. */
function fileCoverage(spec: CoverageSpec = {}) {
  const statementMap: Record<string, unknown> = {}
  const s: Record<string, number> = {}
  for (const [index, statement] of (spec.statements ?? []).entries()) {
    statementMap[String(index)] = statement.span
    s[String(index)] = statement.count
  }
  const branchMap: Record<string, unknown> = {}
  const b: Record<string, number[]> = {}
  for (const [index, branch] of (spec.branches ?? []).entries()) {
    branchMap[String(index)] = { line: branch.line, type: branch.type ?? 'binary-expr', locations: branch.locations.map(location => location.span) }
    b[String(index)] = branch.locations.map(location => location.count)
  }
  return { path: 'synthetic', statementMap, s, branchMap, b, fnMap: {}, f: {} }
}

/** Derive a provider summary entry from one synthetic file entry. */
function summaryOf(entry: ReturnType<typeof fileCoverage>) {
  const statementIds = Object.keys(entry.statementMap)
  const branchIds = Object.keys(entry.branchMap)
  const lines = new Map<number, number>()
  for (const id of statementIds) {
    const line = (entry.statementMap[id] as ReturnType<typeof span>).start.line
    lines.set(line, Math.max(lines.get(line) ?? 0, entry.s[id] ?? 0))
  }
  let branchCovered = 0
  let branchTotal = 0
  for (const id of branchIds) {
    const branch = entry.branchMap[id] as { locations: unknown[] }
    const counts = entry.b[id] ?? []
    branchTotal += branch.locations.length
    branchCovered += counts.filter(count => count > 0).length
  }
  return {
    statements: { covered: statementIds.filter(id => (entry.s[id] ?? 0) > 0).length, total: statementIds.length, skipped: 0 },
    branches: { covered: branchCovered, total: branchTotal, skipped: 0 },
    functions: { covered: 0, total: 0, skipped: 0 },
    lines: { covered: [...lines.values()].filter(count => count > 0).length, total: lines.size, skipped: 0 },
  }
}

const COUNTS = { testFiles: 1, testSuites: 1, total: 4, passed: 4, failed: 0, skipped: 0, todo: 0, success: true }

/** Open and seal one synthetic formal run against a scratch tree. */
function sealTreeRun(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>) {
  const plan = classifyTestPlan([])
  startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic vitest', argv: ['run', '--coverage'], plan })
  const reportDir = join(tree, 'coverage')
  mkdirSync(reportDir, { recursive: true })
  const final: Record<string, unknown> = {}
  const summary: Record<string, unknown> = {}
  for (const [file, entry] of Object.entries(files)) {
    final[join(tree, file)] = entry
    summary[join(tree, file)] = summaryOf(entry)
  }
  writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify(final))
  writeFileSync(join(reportDir, 'coverage-summary.json'), JSON.stringify(summary))
  writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({
    numTotalTestSuites: 1,
    numTotalTests: 4,
    numPassedTests: 4,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    success: true,
    testResults: [{ name: 'synthetic.spec.ts', status: 'passed' }],
  }))
  return sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts: COUNTS, plan })
}

const candidatePath = (tree: string): string => join(tree, 'scripts/coverage/baseline.candidate.json')
const acceptedPath = (tree: string): string => join(tree, 'scripts/coverage/baseline.accepted.json')

/** Seal one baseline run and accept its object-level baseline. */
function acceptBaseline(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>) {
  const manifest = sealTreeRun(tree, files)
  const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
  const coverage = Object.fromEntries(Object.entries(files).map(([file, entry]) => [join(tree, file), entry]))
  const providerFiles = new Map(Object.entries(files).map(([file, entry]) => [file, summaryOf(entry)]))
  const baseline = buildCandidateBaseline({ manifest, scope, coverage, providerFiles, repoRoot: tree, generatedAt: '2026-12-03T00:00:00.000Z' })
  writeCandidateBaseline(baseline, { path: candidatePath(tree) })
  acceptCandidateBaseline({
    candidatePath: candidatePath(tree),
    acceptedPath: acceptedPath(tree),
    reference: 'SYNTHETIC-MAINTAINER-APPROVAL',
    approvedBy: 'maintainer',
    approvedAt: '2026-12-03T00:00:00.000Z',
  })
  return { manifest, baseline }
}

/** Run the check against one scratch tree. */
function check(tree: string) {
  return runCheck({ repoRoot: tree, manifestPath: join(tree, MANIFEST_PATH) })
}

const ONE_FILE: Record<string, ReturnType<typeof fileCoverage>> = {
  'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }, { span: span(2), count: 1 }] }),
}

describe('DEC-B3-16 scope identity split', () => {
  it('reports the policy, resolved and historical universe identities separately', () => {
    const manifest = scopeManifest(['src/**/*.ts'])
    const policy = scopePolicyFingerprint(manifest)
    expect(policy).toMatch(/^[0-9a-f]{64}$/u)
    expect(scopePolicyFingerprint(scopeManifest(['src/**/*.ts']))).toBe(policy)
    expect(scopePolicyFingerprint(scopeManifest(['src/*.ts']))).not.toBe(policy)
    expect(scopePolicyFingerprint(scopeManifest(['src/**/*.ts'], {
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore'] },
    }))).not.toBe(policy)

    const tree = scratch('scope-identity-files-')
    write(tree, 'src/a.ts', 'alpha\n')
    const resolvedBefore = resolveScopeIdentity({ manifest: manifest as never, repoRoot: tree })
    write(tree, 'src/b.ts', 'beta\n')
    const resolvedAfter = resolveScopeIdentity({ manifest: manifest as never, repoRoot: tree })
    expect(resolvedBefore.fingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(resolvedAfter.fingerprint).not.toBe(resolvedBefore.fingerprint)
    expect(resolvedAfter.fileCounts.product).toBe(2)
  })

  it('allows a legal new file without invalidating the historical comparison', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    acceptBaseline(tree, ONE_FILE)
    // A new engineering file and the additive declaration that classifies it.
    // The declaration is placed beside the historical rule instead of being
    // absorbed by it, so it is a genuinely new policy entry and not a stale one.
    const manifest = scopeManifest(['src/**/*.ts', 'test-src/b.ts'])
    ;(manifest.domains as Array<{ roots: string[] }>)[0].roots = ['src', 'test-src']
    write(tree, 'test-src/b.ts', 'beta\n')
    write(tree, MANIFEST_PATH, JSON.stringify(manifest, null, 2))
    sealTreeRun(tree, { ...ONE_FILE, 'test-src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) })
    const result = check(tree)
    expect(result.pairing.mode).toBe('changed')
    expect(result.pairing.scope.policy.same).toBe(false)
    expect(result.pairing.scope.policy.additive.includes.map(entry => entry.pattern)).toContain('test-src/b.ts')
    expect(result.pairing.notes.map(note => note.code)).toContain('scope-policy-additive-change')
    expect(result.verdict).toBe('PASS')
    const scopeCodes = result.identity.problems.map(problem => problem.code)
    expect(scopeCodes).not.toContain('pairing-scope-manifest-drift')
    expect(scopeCodes).toEqual([])
  })

  it('records a legal historical deletion instead of refusing the comparison', () => {
    const files = {
      'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
      'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
    }
    const { tree } = createTree({ 'src/a.ts': 'alpha\n', 'src/b.ts': 'beta\n' }, { git: true })
    acceptBaseline(tree, files)
    rmSync(join(tree, 'src/b.ts'))
    execFileSync('git', ['add', '-A'], { cwd: tree })
    sealTreeRun(tree, { 'src/a.ts': files['src/a.ts'] })
    const result = check(tree)
    expect(result.pairing.mode).toBe('changed')
    expect(result.pairing.scope.historical.provenDeleted).toContain('src/b.ts')
    expect(result.pairing.scope.historical.missing).toEqual([])
    expect(result.coverage.deletedFiles.map(entry => entry.file)).toEqual(['src/b.ts'])
    expect(result.verdict).toBe('PASS')
  })

  it('detects an include-rule modification that no longer declares the historical rule', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    acceptBaseline(tree, ONE_FILE)
    // The rule is rewritten while the historical file still exists, and the
    // source itself moves so the comparison runs in changed-source mode.
    write(tree, MANIFEST_PATH, JSON.stringify(scopeManifest(['src/*.ts']), null, 2))
    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, ONE_FILE)
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.map(problem => problem.code)).toContain('scope-policy-rule-removed')
    expect(result.pairing.problems.find(problem => problem.code === 'scope-policy-rule-removed')).toMatchObject({ pattern: 'src/**/*.ts', domain: 'product' })
  })

  it('refuses a new exclusion that hides a historical file', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    acceptBaseline(tree, ONE_FILE)
    const manifest = scopeManifest(['src/**/*.ts'])
    ;(manifest.domains as Array<{ excludes: unknown[] }>)[0].excludes = [{ pattern: 'src/a.ts', reason: 'synthetic exclusion' }]
    write(tree, MANIFEST_PATH, JSON.stringify(manifest, null, 2))
    write(tree, 'src/b.ts', 'beta\n')
    sealTreeRun(tree, { 'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) })
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.map(problem => problem.code)).toContain('historical-file-excluded')
  })

  it('refuses a newly approved coverage ignore as a weakened obligation', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    acceptBaseline(tree, ONE_FILE)
    write(tree, MANIFEST_PATH, JSON.stringify(scopeManifest(['src/**/*.ts'], {
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore', 'istanbul ignore', 'c8 ignore'] },
    }), null, 2))
    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, ONE_FILE)
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.map(problem => problem.code)).toContain('scope-ignore-policy-expanded')
  })

  it('refuses a removed historical file that is no longer classified by the policy', () => {
    const files = {
      'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
      'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
    }
    const { tree } = createTree({ 'src/a.ts': 'alpha\n', 'src/b.ts': 'beta\n' }, { manifest: scopeManifest(['src/a.ts', 'src/b.ts']), git: true })
    acceptBaseline(tree, files)
    write(tree, MANIFEST_PATH, JSON.stringify(scopeManifest(['src/a.ts']), null, 2))
    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, { 'src/a.ts': files['src/a.ts'] })
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    const codes = result.pairing.problems.map(problem => problem.code)
    expect(codes).toContain('scope-policy-rule-removed')
  })

  it('refuses a tampered baseline scope fingerprint instead of trusting the baseline', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    acceptBaseline(tree, ONE_FILE)
    const accepted = JSON.parse(readFileSync(acceptedPath(tree), 'utf8'))
    accepted.sourceIdentity.scopeManifestFingerprint = 'f'.repeat(64)
    accepted.scope.scopeManifestFingerprint = 'f'.repeat(64)
    writeFileSync(acceptedPath(tree), JSON.stringify(accepted, null, 2))
    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, ONE_FILE)
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.map(problem => problem.code)).toContain('baseline-scope-manifest-tampered')
  })

  it('refuses a baseline scope policy that cannot be reconstructed at its revision', () => {
    // A local ignore rule kept the manifest untracked, so the base revision has
    // no manifest bytes; the changed current manifest then cannot prove which
    // policy the baseline measured.
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true, gitignore: 'coverage/\n' })
    acceptBaseline(tree, ONE_FILE)
    // Rewrite the current manifest so the current bytes no longer reproduce the
    // recorded fingerprint; the synthetic base commit never tracked a manifest.
    write(tree, MANIFEST_PATH, JSON.stringify(scopeManifest(['src/**/*.ts', 'src/b.ts']), null, 2))
    write(tree, 'src/b.ts', 'beta\n')
    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, { ...ONE_FILE, 'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) })
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.map(problem => problem.code)).toContain('baseline-scope-manifest-missing')
  })

  it('keeps the historical object universe fingerprint stable while the resolved set grows', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    const { baseline } = acceptBaseline(tree, ONE_FILE)
    const before = historicalObjectUniverseFingerprint(baseline)
    const manifest = loadManifest(join(tree, MANIFEST_PATH))
    const resolvedBefore = resolveScopeIdentity({ manifest, repoRoot: tree }).fingerprint
    write(tree, 'src/b.ts', 'beta\n')
    write(tree, MANIFEST_PATH, JSON.stringify(scopeManifest(['src/**/*.ts', 'src/b.ts']), null, 2))
    const resolvedAfter = resolveScopeIdentity({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree }).fingerprint
    expect(resolvedAfter).not.toBe(resolvedBefore)
    expect(historicalObjectUniverseFingerprint(baseline)).toBe(before)
    const analysis = analyzeHistoricalScope({
      baseline,
      baselineManifest: scopeManifest(['src/**/*.ts']) as never,
      currentManifest: loadManifest(join(tree, MANIFEST_PATH)),
      currentScope: resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree }),
      sourceChanges: { files: new Map([['src/b.ts', { status: 'added', basePath: null, addedLines: new Set([1]), deletedLines: new Set(), hunks: [] }]]) },
    })
    expect(analysis.problems).toEqual([])
    expect(analysis.historical.universeFingerprint).toBe(before)
    expect(analysis.historical.present).toBe(1)
    expect(analysis.notes.map(note => note.code)).toContain('scope-policy-additive-change')
  })

  it('binds the accepted baseline scope fingerprint into the historical universe check', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    const { baseline } = acceptBaseline(tree, ONE_FILE)
    expect(baselineScopeManifestFingerprint(baseline)).toBe(sha256(readFileSync(join(tree, MANIFEST_PATH))))
  })
})
