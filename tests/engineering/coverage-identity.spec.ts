import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { sha256, classifyTestPlan, startRun, sealRun, verifyRunManifest } from '../../scripts/coverage/run-manifest.mjs'
import { buildVitestArgs, executeRun, parseRunArgs, renderRunSummary, verifyIdentity } from '../../scripts/coverage/run.mjs'
import { runCollection } from '../../scripts/coverage/collect.mjs'
import {
  acceptCandidateBaseline, buildCandidateBaseline, diffBaselines, renderBaselineDiff, validateBaseline, writeCandidateBaseline,
} from '../../scripts/coverage/baseline.mjs'
import { CANDIDATE_BASELINE_LABEL, renderJson, runCheck, selectBaseline, translateObjectKey } from '../../scripts/coverage/check.mjs'
import { loadManifest, resolveScope } from '../../scripts/coverage/scope.mjs'
import { mapBaseLineToCandidate, parseUnifiedHunks } from '../../scripts/coverage/source-diff.mjs'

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

const SCOPE_MANIFEST = {
  manifestVersion: 2,
  description: 'synthetic coverage identity scope',
  measurement: {
    provider: 'v8',
    tool: '@vitest/coverage-v8',
    reportsDirectory: 'coverage',
    reporters: ['json', 'json-summary'],
    sourceMaps: true,
    includeUnloadedFiles: true,
  },
  domains: [
    { id: 'product', label: 'Product Coverage', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] },
  ],
  outOfLanguageScope: [],
  nonSourceContent: [],
  ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore', 'c8 ignore'] },
}

/**
 * Create a scratch coverage target: scope manifest, source files and an
 * optional real Git repository whose base commit is returned.
 */
function createTree(files: Record<string, string>, options: { git?: boolean } = {}): { tree: string, base: string | null } {
  const tree = scratch('coverage-identity-')
  write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
  write(tree, '.gitignore', 'coverage/\n')
  for (const [file, text] of Object.entries(files)) write(tree, file, text)
  if (options.git === true) return { tree, base: initGit(tree) }
  return { tree, base: null }
}

/** Run one Git command in a scratch repository. */
function git(tree: string, args: string[]): string {
  return execFileSync('git', args, { cwd: tree, encoding: 'utf8' }).trim()
}

/** Initialize a scratch Git repository with one base commit. */
function initGit(tree: string): string {
  git(tree, ['init', '-q', '-b', 'main'])
  git(tree, ['config', 'user.email', 'coverage@example.com'])
  git(tree, ['config', 'user.name', 'Coverage Test'])
  git(tree, ['add', '-A'])
  git(tree, ['commit', '-q', '-m', 'base'])
  return git(tree, ['rev-parse', 'HEAD'])
}

/** One mapped language span. */
function span(startLine: number, endLine = startLine, startColumn = 0, endColumn = 10) {
  return { start: { line: startLine, column: startColumn }, end: { line: endLine, column: endColumn } }
}

interface CoverageSpec {
  statements?: Array<{ span: ReturnType<typeof span>, count: number }>
  branches?: Array<{ line: number, type?: string, locations: Array<{ span: ReturnType<typeof span>, count: number }> }>
  functions?: Array<{ decl: ReturnType<typeof span>, count: number }>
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
    branchMap[String(index)] = {
      line: branch.line,
      type: branch.type ?? 'if',
      locations: branch.locations.map(location => location.span),
    }
    b[String(index)] = branch.locations.map(location => location.count)
  }
  const fnMap: Record<string, unknown> = {}
  const f: Record<string, number> = {}
  for (const [index, fn] of (spec.functions ?? []).entries()) {
    fnMap[String(index)] = { name: 'f' + String(index), decl: fn.decl, loc: fn.decl, line: fn.decl.start.line }
    f[String(index)] = fn.count
  }
  return { path: 'synthetic', statementMap, s, branchMap, b, fnMap, f }
}

/** Derive a provider summary entry from one synthetic file entry. */
function summaryOf(entry: { statementMap: Record<string, { start: { line: number } }>, s: Record<string, number>, branchMap: Record<string, { locations: unknown[] }>, b: Record<string, number[]>, fnMap: Record<string, unknown>, f: Record<string, number> }) {
  const statementIds = Object.keys(entry.statementMap)
  const branchIds = Object.keys(entry.branchMap)
  const functionIds = Object.keys(entry.fnMap)
  const lines = new Map<number, number>()
  for (const id of statementIds) {
    const line = entry.statementMap[id].start.line
    lines.set(line, Math.max(lines.get(line) ?? 0, entry.s[id] ?? 0))
  }
  let branchCovered = 0
  let branchTotal = 0
  for (const id of branchIds) {
    const counts = entry.b[id] ?? []
    branchTotal += (entry.branchMap[id].locations ?? []).length
    branchCovered += counts.filter(count => count > 0).length
  }
  return {
    statements: { covered: statementIds.filter(id => (entry.s[id] ?? 0) > 0).length, total: statementIds.length, skipped: 0 },
    branches: { covered: branchCovered, total: branchTotal, skipped: 0 },
    functions: { covered: functionIds.filter(id => (entry.f[id] ?? 0) > 0).length, total: functionIds.length, skipped: 0 },
    lines: { covered: [...lines.values()].filter(count => count > 0).length, total: lines.size, skipped: 0 },
  }
}

/** Build absolute-keyed final and summary reports for a scratch tree. */
function reports(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>) {
  const final: Record<string, unknown> = {}
  const summary: Record<string, unknown> = {}
  for (const [file, entry] of Object.entries(files)) {
    final[join(tree, file)] = entry
    summary[join(tree, file)] = summaryOf(entry)
  }
  return { final, summary }
}

/** Write the provider reports into one report directory. */
function writeReports(reportDir: string, tree: string, files: Record<string, ReturnType<typeof fileCoverage>>): void {
  const { final, summary } = reports(tree, files)
  mkdirSync(reportDir, { recursive: true })
  writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify(final))
  writeFileSync(join(reportDir, 'coverage-summary.json'), JSON.stringify(summary))
}

const DEFAULT_COUNTS = { testFiles: 1, testSuites: 1, total: 4, passed: 4, failed: 0, skipped: 0, todo: 0, success: true }

/** Write the provider JSON test report a formal run must prove. */
function writeTestResults(reportDir: string, counts: Record<string, unknown> = DEFAULT_COUNTS): void {
  mkdirSync(reportDir, { recursive: true })
  const testFiles = Number(counts.testFiles ?? 0)
  writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({
    numTotalTestSuites: counts.testSuites,
    numTotalTests: counts.total,
    numPassedTests: counts.passed,
    numFailedTests: counts.failed,
    numPendingTests: counts.skipped,
    numTodoTests: counts.todo,
    success: counts.success,
    testResults: Array.from({ length: testFiles }, (_, index) => ({
      name: 'synthetic-' + String(index) + '.spec.ts',
      status: Number(counts.failed ?? 0) === 0 ? 'passed' : 'failed',
    })),
  }))
}

/** Open and seal one synthetic run against a scratch tree. */
function sealTreeRun(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>, options: { exitCode?: number, counts?: Record<string, number>, summaryOverride?: Record<string, unknown>, plan?: Record<string, unknown>, results?: 'default' | 'missing' | 'corrupt' } = {}) {
  const plan = options.plan ?? classifyTestPlan([])
  startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic vitest', argv: ['run', '--coverage'], plan })
  const { final, summary } = reports(tree, files)
  const reportDir = join(tree, 'coverage')
  mkdirSync(reportDir, { recursive: true })
  writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify(final))
  writeFileSync(join(reportDir, 'coverage-summary.json'), JSON.stringify(options.summaryOverride ?? summary))
  if (options.results === 'corrupt') writeFileSync(join(reportDir, 'vitest-results.json'), '{"numTotalTests":')
  else if (options.results !== 'missing') writeTestResults(reportDir, options.counts ?? DEFAULT_COUNTS)
  return sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: options.exitCode ?? 0, counts: options.counts ?? DEFAULT_COUNTS, plan })
}

/** Build and write the candidate baseline for one sealed run. */
function baselineFor(tree: string, manifest: Record<string, unknown>, files: Record<string, ReturnType<typeof fileCoverage>>, path = candidatePath(tree)) {
  const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
  const providerFiles = new Map(Object.entries(files).map(([file, entry]) => [file, summaryOf(entry)]))
  const coverage = Object.fromEntries(Object.entries(files).map(([file, entry]) => [join(tree, file), entry]))
  const baseline = buildCandidateBaseline({ manifest, scope, coverage, providerFiles, repoRoot: tree, generatedAt: '2026-12-03T00:00:00.000Z' })
  writeCandidateBaseline(baseline, { path })
  return baseline
}

const candidatePath = (tree: string): string => join(tree, 'scripts/coverage/baseline.candidate.json')
const acceptedPath = (tree: string): string => join(tree, 'scripts/coverage/baseline.accepted.json')

/** Run the check against one scratch tree. */
function check(tree: string, options: Record<string, unknown> = {}) {
  return runCheck({ repoRoot: tree, manifestPath: join(tree, MANIFEST_PATH), ...options })
}

/** Capture one expected failure. */
function expectFailure(action: () => unknown): Error & { code?: string, detail?: unknown } {
  try {
    action()
  } catch (error) {
    return error as Error & { code?: string, detail?: unknown }
  }
  throw new Error('expected the operation to fail')
}

const BASE_SOURCE = 'export function safety(x: number): number {\n  if (x > 0) return 1\n  return 0\n}\n'

describe('FC-01 run identity lifecycle', () => {
  it('parses the run command line and builds the identified provider arguments', () => {
    expect(parseRunArgs(['--report-dir', 'cov', '--', '--reporter=verbose'])).toMatchObject({ reportDir: 'cov', extraArgs: ['--reporter=verbose'] })
    expect(parseRunArgs(['--print-identity', '--require-formal'])).toMatchObject({ printIdentity: true, requireFormal: true })
    expect(() => parseRunArgs(['--nonsense'])).toThrow('unknown argument')
    expect(() => parseRunArgs(['--report-dir', '/absolute/coverage'])).toThrow('relative to the repository root')
    expect(() => parseRunArgs(['--report-dir', '../escape'])).toThrow('must not escape the repository root')
    const args = buildVitestArgs({ repoRoot: '/repo', reportDir: 'cov' })
    expect(args).toContain('run')
    expect(args).toContain('--coverage')
    expect(args).toContain('--coverage.reportsDirectory=' + join('/repo', 'cov'))
    expect(args).toContain('--coverage.clean=false')
    expect(args).toContain('--reporter=default')
    expect(args).toContain('--reporter=json')
    expect(args).toContain('--outputFile=' + join('/repo', 'cov', 'vitest-results.json'))
  })

  it('records the identity before the provider runs and seals the report digests', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const started = startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic vitest', argv: ['run', '--coverage'] })
    expect(started.status).toBe('started')
    expect(started.runId).toMatch(/^[0-9a-f-]{36}$/u)
    expect(started.identity.coverageSourceFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(started.identity.testHarnessFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(started.execution.exitCode).toBeNull()
    expect(started.execution.testExecutionGate).toBe('NOT_RUN')

    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    writeReports(join(tree, 'coverage'), tree, files)
    writeTestResults(join(tree, 'coverage'), DEFAULT_COUNTS)
    const finalDigest = sha256(readFileSync(join(tree, 'coverage/coverage-final.json')))
    const sealed = sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts: DEFAULT_COUNTS })
    expect(sealed.status).toBe('sealed')
    expect(sealed.execution.testExecutionGate).toBe('PASS')
    expect(sealed.reports['coverage-final.json'].sha256).toBe(finalDigest)
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage', requireFormal: true })
    expect(verified.ok).toBe(true)
    expect(verified.formal).toBe(true)

    writeFileSync(join(tree, 'coverage/coverage-summary.json'), '{}')
    const tampered = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(tampered.ok).toBe(false)
    expect(tampered.problems.map(problem => problem.code)).toContain('report-digest-mismatch')
  })

  it('records the scope policy and resolved scope identities and detects policy drift during a run', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const started = startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic vitest', argv: ['run', '--coverage'] })
    expect(started.identity.scopePolicyFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(started.identity.scopeResolvedFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(started.identity.scopePolicyFingerprint).not.toBe(started.identity.scopeResolvedFingerprint)

    // An additive policy change while the provider is running moves the policy
    // identity; the seal must invalidate the run instead of accepting the report.
    const manifest = JSON.parse(readFileSync(join(tree, MANIFEST_PATH), 'utf8')) as { domains: Array<{ includes: string[] }> }
    manifest.domains[0].includes.push('src/b.ts')
    write(tree, 'src/b.ts', 'export const b = 1\n')
    write(tree, MANIFEST_PATH, JSON.stringify(manifest, null, 2))
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    writeReports(join(tree, 'coverage'), tree, files)
    writeTestResults(join(tree, 'coverage'))
    const sealed = sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts: DEFAULT_COUNTS })
    expect(sealed.status).toBe('invalidated')
    expect(sealed.invalidatedReason.code).toBe('identity-drift')
    const fields = (sealed.invalidatedReason.changes as Array<{ field: string }>).map(change => change.field)
    expect(fields).toContain('scopeManifestFingerprint')
    expect(fields).toContain('scopePolicyFingerprint')
    expect(fields).toContain('scopeResolvedFingerprint')
  })

  it('invalidates a run whose measured source moves during execution', async () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    const result = await executeRun({
      repoRoot: tree,
      reportDir: 'coverage',
      spawnVitest: async ({ reportDir }) => {
        writeFileSync(join(tree, 'src/a.ts'), 'export const a = 2\n')
        writeReports(reportDir, tree, files)
        writeTestResults(reportDir, DEFAULT_COUNTS)
        return { exitCode: 0, signal: null }
      },
    })
    expect(result.manifest.status).toBe('invalidated')
    expect(result.manifest.invalidatedReason.code).toBe('identity-drift')
    expect(result.exitCode).toBe(0)
    const summary = renderRunSummary(result).join('\n')
    expect(summary).toContain('coverage evidence identity: INVALIDATED')
    // The test execution gate is the provider exit status; it stays PASS while
    // the coverage evidence identity is refused, and the two are never merged.
    expect(summary).toContain('test execution gate: PASS')
    expect(summary).toContain('reported separately')
  })

  it('invalidates the manifest when the provider cannot be spawned', async () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const result = await executeRun({
      repoRoot: tree,
      reportDir: 'coverage',
      spawnVitest: async () => ({ exitCode: 1, signal: null, spawnError: new Error('spawn ENOENT') }),
    })
    expect(result.manifest.status).toBe('invalidated')
    expect(result.manifest.invalidatedReason.code).toBe('spawn-failed')
    expect(result.exitCode).toBe(1)
    expect(result.verification).toBeNull()
  })

  it('parses the JSON test report and reports the two gates separately', async () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    let capturedArgs: string[] = []
    const result = await executeRun({
      repoRoot: tree,
      reportDir: 'coverage',
      spawnVitest: async ({ args, reportDir }) => {
        capturedArgs = args
        writeReports(reportDir, tree, files)
        writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({
          numTotalTestSuites: 2,
          numTotalTests: 5,
          numPassedTests: 4,
          numFailedTests: 1,
          numPendingTests: 0,
          numTodoTests: 0,
          success: false,
          testResults: [{ assertionResults: [] }, { assertionResults: [] }],
        }))
        return { exitCode: 1, signal: null }
      },
    })
    expect(capturedArgs).toContain('run')
    expect(capturedArgs).toContain('--coverage')
    expect(capturedArgs).toContain('--reporter=default')
    expect(capturedArgs).toContain('--reporter=json')
    expect(capturedArgs.some(argument => argument.startsWith('--coverage.reportsDirectory='))).toBe(true)
    expect(capturedArgs.some(argument => argument.startsWith('--outputFile=') && argument.endsWith('vitest-results.json'))).toBe(true)
    expect(result.manifest.status).toBe('sealed')
    expect(result.manifest.execution.counts).toEqual({ testFiles: 2, testSuites: 2, total: 5, passed: 4, failed: 1, skipped: 0, todo: 0, success: false })
    expect(result.manifest.execution.testExecutionGate).toBe('FAIL')
    expect(result.verification.formal).toBe(false)
    const summary = renderRunSummary(result).join('\n')
    expect(summary).toContain('coverage evidence identity: SEALED')
    expect(summary).toContain('test execution gate: FAIL')
    expect(summary).toContain('2 files / 5 tests: 4 passed, 1 failed')
  })

  it('derives the report identity from the run manifest and refuses post-hoc reassignment', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    const manifest = sealTreeRun(tree, files)
    const collection = runCollection({ repoRoot: tree, reportDir: 'coverage', scopeManifestPath: join(tree, MANIFEST_PATH) })
    expect(collection.identity.sourceFingerprint).toBe(manifest.identity.coverageSourceFingerprint)
    expect(collection.identity.coverageSourceFingerprint).toBe(manifest.identity.coverageSourceFingerprint)
    expect(collection.identity.harness).toBe('vitest')
    expect(collection.identity.producedBy).toBe('scripts/coverage/run.mjs')
    expect(collection.identity.runId).toBe(manifest.runId)
    expect(collection.identity.testExecutionGate).toBe('PASS')
    const identityPath = join(tree, 'coverage/report-identity.json')
    const writtenBefore = readFileSync(identityPath, 'utf8')

    writeFileSync(join(tree, 'src/a.ts'), 'export const a = 999\n')
    const refused = expectFailure(() => runCollection({ repoRoot: tree, reportDir: 'coverage', scopeManifestPath: join(tree, MANIFEST_PATH) }))
    expect(refused.code).toBe('identity-fail')
    expect(JSON.stringify(refused.detail)).toContain('identity-mismatch')
    expect(readFileSync(identityPath, 'utf8')).toBe(writtenBefore)
  })

  it('refuses to write a baseline from a run whose test execution gate failed', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    sealTreeRun(tree, files, { exitCode: 1, counts: { ...DEFAULT_COUNTS, failed: 1, passed: 3, success: false } })
    write(tree, 'scripts/coverage/baseline.json', '{"historical":true}\n')
    const refused = expectFailure(() => runCollection({
      repoRoot: tree,
      reportDir: 'coverage',
      scopeManifestPath: join(tree, MANIFEST_PATH),
      writeBaseline: true,
      candidateBaselinePath: candidatePath(tree),
    }))
    expect(refused.code).toBe('not-formal-run')
    expect(readFileSync(join(tree, 'scripts/coverage/baseline.json'), 'utf8')).toBe('{"historical":true}\n')
    let candidateExists = true
    try {
      readFileSync(candidatePath(tree))
    } catch {
      candidateExists = false
    }
    expect(candidateExists).toBe(false)
  })

  it('refuses missing reports, a missing manifest and an empty verification mode honestly', () => {
    const empty = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const verification = verifyIdentity({ repoRoot: empty.tree, reportDir: 'coverage' })
    expect(verification.verification.ok).toBe(false)
    expect(verification.verification.problems.map(problem => problem.code)).toContain('manifest-missing')
    expect(verification.exitCode).toBe(3)

    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    sealTreeRun(tree, files)
    rmSync(join(tree, 'coverage/coverage-final.json'))
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.ok).toBe(false)
    expect(verified.problems.map(problem => problem.code)).toContain('report-missing')
    const refused = expectFailure(() => runCollection({ repoRoot: tree, reportDir: 'coverage', scopeManifestPath: join(tree, MANIFEST_PATH) }))
    expect(refused.code).toBe('identity-fail')
  })
})

describe('FC-02 object-level anti-regression', () => {
  it('detects an object swap that leaves every total unchanged', () => {
    const { tree } = createTree({ 'src/a.ts': 'line one\nline two\nline three\nline four\n' })
    const baselineEntry = fileCoverage({
      statements: [
        { span: span(1), count: 1 }, { span: span(2), count: 1 }, { span: span(3), count: 0 }, { span: span(4), count: 0 },
      ],
    })
    const baselineManifest = sealTreeRun(tree, { 'src/a.ts': baselineEntry })
    const baseline = baselineFor(tree, baselineManifest, { 'src/a.ts': baselineEntry })
    expect(baseline.domains.product.totals.statements).toEqual({ covered: 2, total: 4 })

    const swapped = fileCoverage({
      statements: [
        { span: span(1), count: 0 }, { span: span(2), count: 1 }, { span: span(3), count: 1 }, { span: span(4), count: 0 },
      ],
    })
    sealTreeRun(tree, { 'src/a.ts': swapped })
    const result = check(tree)
    expect(result.report?.domains.product.statements.covered).toBe(2)
    expect(result.report?.domains.product.statements.total).toBe(4)
    expect(result.verdict).toBe('REGRESSION-FAIL')
    expect(result.coverage.regressions.some(regression => regression.metric === 'statements' && regression.key === '1:0:1:10')).toBe(true)
    expect(result.baseline?.display).toBe('BASELINE = ' + CANDIDATE_BASELINE_LABEL)
  })

  it('detects a safety branch regression offset by ordinary branch gains', () => {
    const { tree, base } = createTree({ 'src/a.ts': BASE_SOURCE }, { git: true })
    const baselineEntry = fileCoverage({
      statements: [{ span: span(1), count: 1 }, { span: span(2), count: 1 }, { span: span(3), count: 1 }],
      branches: [{
        line: 2,
        locations: [{ span: span(2, 2, 2, 20), count: 1 }, { span: span(2, 2, 21, 30), count: 1 }],
      }],
    })
    const baselineManifest = sealTreeRun(tree, { 'src/a.ts': baselineEntry })
    const baseline = baselineFor(tree, baselineManifest, { 'src/a.ts': baselineEntry })
    expect(baseline.domains.product.totals.branches).toEqual({ covered: 2, total: 2 })

    write(tree, 'src/a.ts', BASE_SOURCE + 'export const ordinary1 = 1\nexport const ordinary2 = 2\n')
    const currentEntry = fileCoverage({
      statements: [
        { span: span(1), count: 1 }, { span: span(2), count: 1 }, { span: span(3), count: 1 }, { span: span(5), count: 1 },
      ],
      branches: [
        { line: 2, locations: [{ span: span(2, 2, 2, 20), count: 0 }, { span: span(2, 2, 21, 30), count: 1 }] },
        { line: 5, locations: [{ span: span(5, 5, 2, 20), count: 1 }, { span: span(5, 5, 21, 30), count: 1 }] },
      ],
    })
    sealTreeRun(tree, { 'src/a.ts': currentEntry })
    const result = check(tree)
    expect(result.pairing.mode).toBe('changed')
    expect(result.pairing.base).toBe(base)
    expect(result.report?.domains.product.branches.covered).toBeGreaterThan(2)
    expect(result.verdict).toBe('REGRESSION-FAIL')
    expect(result.coverage.regressions.some(regression => regression.metric === 'branches' && regression.key === '2:if:0:2:2')).toBe(true)
  })

  it('detects a shrunken denominator instead of trusting equal covered counts', () => {
    const { tree } = createTree({ 'src/a.ts': 'line one\nline two\nline three\n' })
    const baselineEntry = fileCoverage({
      statements: [{ span: span(1), count: 1 }, { span: span(2), count: 0 }, { span: span(3), count: 1 }],
    })
    const baselineManifest = sealTreeRun(tree, { 'src/a.ts': baselineEntry })
    baselineFor(tree, baselineManifest, { 'src/a.ts': baselineEntry })

    const shrunken = fileCoverage({ statements: [{ span: span(1), count: 1 }, { span: span(2), count: 1 }] })
    sealTreeRun(tree, { 'src/a.ts': shrunken })
    const result = check(tree)
    expect(result.verdict).toBe('REGRESSION-FAIL')
    const codes = result.findings.map(finding => finding.code)
    expect(codes).toContain('denominator-shrink')
    expect(codes).toContain('mapping-anomaly')
    expect(result.coverage.anomalies.some(anomaly => anomaly.code === 'object-vanished' && anomaly.metric === 'statements' && anomaly.key === '3:0:3:10')).toBe(true)
  })

  it('records file deletion and rename as change facts instead of silent pairings', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n', 'src/b.ts': 'beta\n' }, { git: true })
    const baselineFiles = {
      'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
      'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
    }
    const baselineManifest = sealTreeRun(tree, baselineFiles)
    baselineFor(tree, baselineManifest, baselineFiles)

    rmSync(join(tree, 'src/a.ts'))
    execFileSync('git', ['mv', 'src/b.ts', 'src/c.ts'], { cwd: tree })
    const currentFiles = { 'src/c.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    sealTreeRun(tree, currentFiles)
    const result = check(tree)
    expect(result.pairing.mode).toBe('changed')
    expect(result.verdict).toBe('PASS-CANDIDATE')
    expect(result.coverage.deletedFiles.map(entry => entry.file)).toEqual(['src/a.ts'])
    expect(result.coverage.deletedObjects.length).toBeGreaterThan(0)
    expect(result.coverage.regressions).toEqual([])
  })

  it('refuses invalid counts and incomplete mapping when a baseline is derived', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const good = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const manifest = sealTreeRun(tree, { 'src/a.ts': good })
    const broken = fileCoverage({
      branches: [{ line: 1, locations: [{ span: span(1), count: 1 }, { span: span(1, 1, 21, 30), count: 1 }] }],
    })
    ;(broken.b as Record<string, number[]>)['0'] = [1]
    const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
    const refused = expectFailure(() => buildCandidateBaseline({
      manifest,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: broken },
      providerFiles: new Map([['src/a.ts', summaryOf(good)]]),
      repoRoot: tree,
    }))
    expect(refused.code).toBe('invalid-report')
    expect(JSON.stringify(refused.detail)).toContain('incomplete-branch-counts')
  })

  it('refuses a sealed report whose summary and object counts disagree', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const entry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    sealTreeRun(tree, { 'src/a.ts': entry }, {
      summaryOverride: {
        [join(tree, 'src/a.ts')]: {
          statements: { covered: 2, total: 2, skipped: 0 },
          branches: { covered: 0, total: 0, skipped: 0 },
          functions: { covered: 0, total: 0, skipped: 0 },
          lines: { covered: 2, total: 2, skipped: 0 },
        },
      },
    })
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.identity.problems.some(problem => problem.code === 'invalid-report-data')).toBe(true)
  })

  it('refuses a sealed report with an incomplete Istanbul mapping', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const entry = { path: 'synthetic', s: { 0: 1 }, statementMap: {}, branchMap: {}, b: {}, fnMap: {}, f: {} }
    sealTreeRun(tree, { 'src/a.ts': entry as never })
    const result = check(tree)
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.identity.problems.some(problem => problem.code === 'invalid-report-data')).toBe(true)
  })

  it('refuses a cross-version pairing with unrelated source lineage', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    const baselineEntry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const baselineManifest = sealTreeRun(tree, { 'src/a.ts': baselineEntry })
    baselineFor(tree, baselineManifest, { 'src/a.ts': baselineEntry })

    git(tree, ['checkout', '-q', '-b', 'other'])
    write(tree, 'src/a.ts', 'other lineage\n')
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'other'])
    const otherCommit = git(tree, ['rev-parse', 'HEAD'])
    git(tree, ['checkout', '-q', 'main'])

    write(tree, 'src/a.ts', 'alpha changed\n')
    sealTreeRun(tree, { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) })
    const result = check(tree, { baseRevision: otherCommit })
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.pairing.problems.some(problem => problem.code === 'base-not-ancestor')).toBe(true)
  })

  it('marks objects unverified when the base revision cannot prove the measured source', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' }, { git: true })
    const baselineEntry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const baselineManifest = sealTreeRun(tree, { 'src/a.ts': baselineEntry })
    baselineFor(tree, baselineManifest, { 'src/a.ts': baselineEntry })

    write(tree, 'src/a.ts', 'alpha changed\n')
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'change'])
    const changedCommit = git(tree, ['rev-parse', 'HEAD'])
    sealTreeRun(tree, { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }, { span: span(2), count: 1 }] }) })
    const result = check(tree, { baseRevision: changedCommit })
    expect(result.verdict).toBe('DIAGNOSTIC-ONLY')
    expect(result.pairing.unverifiedFiles).toContain('src/a.ts')
    expect(result.coverage.unverified.length).toBeGreaterThan(0)
    expect(result.coverage.unverified[0].reason).toBe('baseline-source-not-proven-at-base')
    const rendered = JSON.parse(renderJson(result))
    expect(rendered.unverified).toEqual(result.coverage.unverified)
    expect(rendered.unverified[0]).toEqual({
      domain: 'product',
      file: 'src/a.ts',
      metric: 'statements',
      key: '1:0:1:10',
      reason: 'baseline-source-not-proven-at-base',
    })
    expect(rendered.coverageCounts.unverified).toBe(rendered.unverified.length)
    expect(rendered.verdict).toBe(result.verdict)
    expect(rendered.exitCode).toBe(result.exitCode)
  })

  it('never passes without a baseline or with a failed test execution gate', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const entry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    sealTreeRun(tree, { 'src/a.ts': entry })
    const missing = check(tree)
    expect(missing.verdict).toBe('REGRESSION-FAIL')
    expect(missing.findings.map(finding => finding.code)).toContain('baseline-missing')
    const missingJson = JSON.parse(renderJson(missing))
    expect(missingJson.unverified).toEqual([])
    expect(missingJson.coverageCounts.unverified).toBe(0)
    expect(missingJson.exitCode).toBe(1)

    const withBaseline = createTree({ 'src/a.ts': 'alpha\n' })
    const manifest = sealTreeRun(withBaseline.tree, { 'src/a.ts': entry })
    baselineFor(withBaseline.tree, manifest, { 'src/a.ts': entry })
    sealTreeRun(withBaseline.tree, { 'src/a.ts': entry }, {
      exitCode: 1,
      counts: { ...DEFAULT_COUNTS, failed: 1, passed: 3, success: false },
    })
    const diagnostic = check(withBaseline.tree)
    expect(diagnostic.verdict).toBe('DIAGNOSTIC-ONLY')
    expect(diagnostic.testExecutionGate.status).toBe('FAIL')
    expect(diagnostic.coverage.regressions).toEqual([])
  })

  it('never lets a candidate overwrite an accepted baseline', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const entry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const manifest = sealTreeRun(tree, { 'src/a.ts': entry })
    const baseline = baselineFor(tree, manifest, { 'src/a.ts': entry })

    const accepted = acceptCandidateBaseline({
      candidatePath: candidatePath(tree),
      acceptedPath: acceptedPath(tree),
      reference: 'MAINTAINER-APPROVAL-2026-12-03',
      approvedBy: 'maintainer',
      approvedAt: '2026-12-03T00:00:00.000Z',
    })
    expect(accepted.kind).toBe('accepted')
    expect(accepted.approval).toMatchObject({ reference: 'MAINTAINER-APPROVAL-2026-12-03', approvedBy: 'maintainer' })
    expect(accepted.approval.candidateRunId).toBe(manifest.runId)
    expect(selectBaseline({ repoRoot: tree })).toMatchObject({ label: 'ACCEPTED', accepted: true })

    const protectedWrite = expectFailure(() => writeCandidateBaseline(baseline, { path: acceptedPath(tree) }))
    expect(protectedWrite.code).toBe('accepted-baseline-protected')
    const noReference = expectFailure(() => acceptCandidateBaseline({ candidatePath: candidatePath(tree), acceptedPath: acceptedPath(tree) }))
    expect(noReference.code).toBe('approval-reference-required')
    const acceptedBefore = readFileSync(acceptedPath(tree), 'utf8')
    const existing = expectFailure(() => acceptCandidateBaseline({
      candidatePath: candidatePath(tree), acceptedPath: acceptedPath(tree), reference: 'SECOND-APPROVAL',
    }))
    expect(existing.code).toBe('accepted-baseline-exists')
    expect(readFileSync(acceptedPath(tree), 'utf8')).toBe(acceptedBefore)

    const replaced = acceptCandidateBaseline({
      candidatePath: candidatePath(tree),
      acceptedPath: acceptedPath(tree),
      reference: 'SECOND-APPROVAL',
      replace: true,
      approvedBy: 'maintainer',
    })
    expect(replaced.approval.replaces.runId).toBe(manifest.runId)
    expect(replaced.approval.reference).toBe('SECOND-APPROVAL')

    const pass = check(tree)
    expect(pass.verdict).toBe('PASS')
    expect(pass.baseline?.display).toBe('BASELINE = ACCEPTED')

    rmSync(acceptedPath(tree))
    const candidateOnly = check(tree)
    expect(candidateOnly.verdict).toBe('PASS-CANDIDATE')
    expect(candidateOnly.baseline?.display).toBe('BASELINE = ' + CANDIDATE_BASELINE_LABEL)
  })

  it('copies the real measurement context from the sealed manifest', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n' })
    const entry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const manifest = sealTreeRun(tree, { 'src/a.ts': entry })
    const baseline = baselineFor(tree, manifest, { 'src/a.ts': entry })
    expect(validateBaseline(baseline)).toEqual([])
    expect(baseline.measurementContext.runId).toBe(manifest.runId)
    expect(baseline.measurementContext.startedAt).toBe(manifest.startedAt)
    expect(baseline.measurementContext.finishedAt).toBe(manifest.finishedAt)
    expect(baseline.measurementContext.execution).toEqual(manifest.execution)
    expect(baseline.measurementContext.environment).toEqual(manifest.environment)
    expect(baseline.measurementContext.identity).toEqual(manifest.identity)
    expect(baseline.measurementContext.tool).toEqual(manifest.identity.tool)
    expect(baseline.measurementContext.identity.coverageSourceFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(baseline.sourceIdentity.coverageSourceFingerprint).toBe(manifest.identity.coverageSourceFingerprint)
    expect(Object.keys(baseline.domains.product.files)).toEqual(['src/a.ts'])
  })

  it('produces a reviewable object diff between two baselines', () => {
    const { tree } = createTree({ 'src/a.ts': 'alpha\n', 'src/b.ts': 'beta\n' })
    const files = {
      'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }, { span: span(2), count: 1 }] }),
      'src/b.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }),
    }
    const manifest = sealTreeRun(tree, files)
    const base = baselineFor(tree, manifest, files)
    const candidate = JSON.parse(JSON.stringify(base)) as typeof base
    candidate.measurementContext.runId = 'later-candidate-run'
    candidate.domains.product.files['src/a.ts'].objects.covered.statements = ['2:0:2:10']
    delete candidate.domains.product.files['src/b.ts']
    const diff = diffBaselines(base, candidate)
    expect(diff.summary.objectsLost).toBe(1)
    expect(diff.domains.product.filesRemoved).toEqual(['src/b.ts'])
    expect(diff.domains.product.objectsLost[0]).toMatchObject({ file: 'src/a.ts', metric: 'statements' })
    const rendered = renderBaselineDiff(diff).join('\n')
    expect(rendered).toContain('baseline diff')
    expect(rendered).toContain('removed files: src/b.ts')
  })
})

describe('baseline object translation', () => {
  it('maps real unified-diff insertions after their anchor and before later lines', () => {
    const afterFourth = parseUnifiedHunks([
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -4,0 +5,2 @@',
      '+insert one',
      '+insert two',
    ].join('\n')).get('src/a.ts')!
    expect(afterFourth.hunks).toEqual([{ oldStart: 4, oldCount: 0, newStart: 5, newCount: 2 }])
    expect(mapBaseLineToCandidate(afterFourth.hunks, 4)).toBe(4)
    expect(mapBaseLineToCandidate(afterFourth.hunks, 5)).toBe(7)

    const beforeFirst = parseUnifiedHunks([
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -0,0 +1,2 @@',
      '+insert one',
      '+insert two',
    ].join('\n')).get('src/a.ts')!
    expect(mapBaseLineToCandidate(beforeFirst.hunks, 1)).toBe(3)
  })

  it('maps a statement key through an insertion while refusing rewritten regions', () => {
    const hunks = [{ oldStart: 4, oldCount: 0, newStart: 4, newCount: 2 }]
    expect(translateObjectKey('2:0:2:10', 'statements', hunks)).toEqual({ mapped: true, key: '2:0:2:10' })
    expect(translateObjectKey('5:0:5:10', 'statements', hunks)).toEqual({ mapped: true, key: '7:0:7:10' })
    // A zero-count hunk inserts after its old-start line; that line stays put.
    expect(translateObjectKey('4:0:4:10', 'statements', hunks)).toEqual({ mapped: true, key: '4:0:4:10' })
    expect(mapBaseLineToCandidate(hunks, 3)).toBe(3)
    expect(mapBaseLineToCandidate(hunks, 4)).toBe(4)
    expect(mapBaseLineToCandidate(hunks, 5)).toBe(7)
    expect(mapBaseLineToCandidate(hunks, 6)).toBe(8)
    const rewrite = [{ oldStart: 2, oldCount: 1, newStart: 2, newCount: 1 }]
    expect(translateObjectKey('2:0:2:10', 'statements', rewrite)).toMatchObject({ mapped: false, rewritten: true })
    expect(translateObjectKey('2:if:0:2:0', 'branches', rewrite).rewritten).toBe(true)
    expect(translateObjectKey('3:if:0:3:0', 'branches', rewrite)).toEqual({ mapped: true, key: '3:if:0:3:0' })
    expect(translateObjectKey('3:if:0:undefined:undefined', 'branches', rewrite)).toEqual({ mapped: true, key: '3:if:0:undefined:undefined' })
    expect(translateObjectKey('not-a-key', 'lines', rewrite)).toMatchObject({ mapped: false, reason: 'key-unparsable' })
  })
})

describe('formal run eligibility', () => {
  const files = () => ({ 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) })

  it('accepts a complete test plan as formal-baseline eligible', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files())
    expect(manifest.execution.plan.kind).toBe('full-suite')
    expect(manifest.execution.testExecutionGate).toBe('PASS')
    expect(manifest.execution.testSuiteCompleteness).toBe('PASS')
    expect(manifest.execution.coverageEvidenceIntegrity).toBe('PASS')
    expect(manifest.execution.formalBaselineEligibility).toBe('PASS')
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.usable).toBe(true)
    expect(verified.formal).toBe(true)
    expect(verified.formalProblems).toEqual([])
  })

  it('marks a single-file partial run as diagnostic even when every executed test passes', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files(), { plan: classifyTestPlan(['tests/unit/a.spec.ts']) })
    expect(manifest.execution.testExecutionGate).toBe('PASS')
    expect(manifest.execution.testSuiteCompleteness).toBe('FAIL')
    expect(manifest.execution.formalBaselineEligibility).toBe('FAIL')
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.usable).toBe(true)
    expect(verified.formal).toBe(false)
    expect(verified.formalProblems.map(problem => problem.code)).toContain('test-plan-partial')
  })

  it('marks a test-name filter as diagnostic instead of a complete plan', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files(), { plan: classifyTestPlan(['tests/unit/a.spec.ts', '-t', 'declares']) })
    expect(manifest.execution.testExecutionGate).toBe('PASS')
    expect(manifest.execution.formalBaselineEligibility).toBe('FAIL')
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.formal).toBe(false)
    expect(verified.formalProblems.map(problem => problem.code)).toContain('test-plan-partial')
  })

  it('classifies every forwarded selector instead of trusting a hard-coded test count', () => {
    expect(classifyTestPlan([]).kind).toBe('full-suite')
    for (const args of [['tests/a.spec.ts'], ['-t', 'x'], ['--testNamePattern=x'], ['--shard', '1/2'], ['--project', 'host'], ['--exclude', 'x'], ['--config', 'other.ts'], ['--changed'], ['--dir', 'tests']]) {
      expect(classifyTestPlan(args).kind).toBe('partial')
    }
    for (const args of [['--reporter=dot'], ['--outputFile=/tmp/x'], ['--watch'], ['--coverage.reportsDirectory=/tmp/x'], ['--unknown-flag']]) {
      expect(classifyTestPlan(args).kind).toBe('unsupported')
    }
  })

  it('refuses formal eligibility when a zero exit code leaves no JSON test report', async () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const payload = files()
    const result = await executeRun({
      repoRoot: tree,
      reportDir: 'coverage',
      spawnVitest: async ({ reportDir }) => {
        writeReports(reportDir, tree, payload)
        return { exitCode: 0, signal: null }
      },
    })
    expect(result.exitCode).toBe(0)
    expect(result.manifest.execution.counts).toBeNull()
    expect(result.manifest.execution.testExecutionGate).toBe('FAIL')
    expect(result.manifest.execution.formalBaselineEligibility).toBe('FAIL')
    expect(result.verification.formal).toBe(false)
    expect(result.verification.formalProblems.map(problem => problem.code)).toContain('test-results-missing')
    expect(result.verification.usable).toBe(true)
  })

  it('refuses formal eligibility when the JSON test report is corrupt', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files(), { results: 'corrupt' })
    // The sealed counts say the executed tests passed, so the execution gate is
    // PASS; the unreadable results file is a completeness failure.
    expect(manifest.execution.testExecutionGate).toBe('PASS')
    expect(manifest.execution.testSuiteCompleteness).toBe('FAIL')
    expect(manifest.execution.formalBaselineEligibility).toBe('FAIL')
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.usable).toBe(true)
    expect(verified.formal).toBe(false)
    expect(verified.formalProblems.map(problem => problem.code)).toContain('test-results-malformed')
  })

  it('refuses formal eligibility when the sealed test report digest does not match', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    sealTreeRun(tree, files())
    writeFileSync(join(tree, 'coverage/vitest-results.json'), JSON.stringify({ numTotalTests: 0 }))
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.usable).toBe(true)
    expect(verified.formal).toBe(false)
    expect(verified.formalProblems.map(problem => problem.code)).toContain('test-results-digest-mismatch')
  })

  it('treats a failed execution with valid coverage as diagnostic evidence that can never be accepted', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const counts = { ...DEFAULT_COUNTS, passed: 3, failed: 1, success: false }
    const manifest = sealTreeRun(tree, files(), { exitCode: 1, counts })
    expect(manifest.execution.testExecutionGate).toBe('FAIL')
    expect(manifest.execution.testSuiteCompleteness).toBe('PASS')
    expect(manifest.execution.formalBaselineEligibility).toBe('FAIL')
    const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
    const baseline = buildCandidateBaseline({
      manifest,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: files()['src/a.ts'] },
      providerFiles: new Map([['src/a.ts', summaryOf(files()['src/a.ts'])]]),
      repoRoot: tree,
      generatedAt: '2026-12-03T00:00:00.000Z',
      allowDiagnostic: true,
    })
    expect(baseline.diagnosticOnly).toBe(true)
    writeCandidateBaseline(baseline, { path: candidatePath(tree) })
    const refused = expectFailure(() => acceptCandidateBaseline({ candidatePath: candidatePath(tree), acceptedPath: acceptedPath(tree), reference: 'M8A-R01-F1 test' }))
    expect(refused.code).toBe('diagnostic-candidate-not-acceptable')
  })

  it('refuses a partial run as a formal baseline through collection and acceptance', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files(), { plan: classifyTestPlan(['tests/unit/a.spec.ts']) })
    const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
    const refusedBuild = expectFailure(() => buildCandidateBaseline({
      manifest,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: files()['src/a.ts'] },
      providerFiles: new Map([['src/a.ts', summaryOf(files()['src/a.ts'])]]),
      repoRoot: tree,
    }))
    expect(refusedBuild.code).toBe('not-formal-run')
    const refusedCollection = expectFailure(() => runCollection({
      repoRoot: tree,
      reportDir: 'coverage',
      scopeManifestPath: join(tree, MANIFEST_PATH),
      writeBaseline: true,
      candidateBaselinePath: candidatePath(tree),
    }))
    expect(refusedCollection.code).toBe('not-formal-run')
    const diagnostic = buildCandidateBaseline({
      manifest,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: files()['src/a.ts'] },
      providerFiles: new Map([['src/a.ts', summaryOf(files()['src/a.ts'])]]),
      repoRoot: tree,
      generatedAt: '2026-12-03T00:00:00.000Z',
      allowDiagnostic: true,
    })
    expect(diagnostic.diagnosticOnly).toBe(true)
    writeCandidateBaseline(diagnostic, { path: candidatePath(tree) })
    const refusedAccept = expectFailure(() => acceptCandidateBaseline({ candidatePath: candidatePath(tree), acceptedPath: acceptedPath(tree), reference: 'M8A-R01-F1 test' }))
    expect(refusedAccept.code).toBe('diagnostic-candidate-not-acceptable')
  })

  it('keeps partial diagnostic collection and verification usable', () => {
    const { tree } = createTree({ 'src/a.ts': 'export const a = 1\n' })
    const manifest = sealTreeRun(tree, files(), { plan: classifyTestPlan(['tests/unit/a.spec.ts']) })
    const verified = verifyRunManifest({ repoRoot: tree, reportDir: 'coverage' })
    expect(verified.usable).toBe(true)
    expect(verified.formal).toBe(false)
    const collection = runCollection({ repoRoot: tree, reportDir: 'coverage', scopeManifestPath: join(tree, MANIFEST_PATH) })
    expect(collection.identity.runId).toBe(manifest.runId)
    const summary = renderRunSummary({
      exitCode: 0,
      reportDir: 'coverage',
      reportManifest: join(tree, 'coverage/run-manifest.json'),
      started: manifest,
      manifest,
      verification: verified,
      counts: manifest.execution.counts,
      countsError: null,
      plan: manifest.execution.plan,
      durationMs: 1,
      spawnError: null,
    }).join('\n')
    expect(summary).toContain('test plan: partial')
    expect(summary).toContain('test suite completeness: FAIL')
    expect(summary).toContain('formal baseline eligibility: FAIL')
  })
})
