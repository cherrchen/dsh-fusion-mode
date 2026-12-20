import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeLink } from '../fixtures/link.mjs'
import {
  classifyTestPlan, computeRunIdentity, evaluateTestResults, main, renderVerifyVerdict, sealRun, startRun, verifyRunManifest,
} from '../../scripts/coverage/run-manifest.mjs'

const temporary: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

const scopeManifest = { manifestVersion: 1, domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [], ignoreDirectivePolicy: { approved: [], directivePatterns: [] } }

function repo(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'manifest-cli-')))
  temporary.push(root)
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify(scopeManifest))
  mkdirSync(join(root, 'tests'), { recursive: true })
  writeFileSync(join(root, 'tests/one.spec.ts'), 'export const t = 1\n')
  return root
}

describe('identity walking and evaluation', () => {
  it('skips dangling links and unreadable harness directories and honors an explicit manifest path', () => {
    const root = repo()
    makeLink(join(root, 'missing-target'), join(root, 'tests/dangling'))
    mkdirSync(join(root, 'tests/locked'))
    writeFileSync(join(root, 'tests/locked/x.ts'), 'x\n')
    chmodSync(join(root, 'tests/locked'), 0o000)
    try {
      const identity = computeRunIdentity({ repoRoot: root })
      expect(identity.testHarnessFingerprint).toMatch(/^[0-9a-f]{64}$/)
      const explicit = join(root, 'explicit.json')
      writeFileSync(explicit, JSON.stringify(scopeManifest))
      expect(computeRunIdentity({ repoRoot: root, manifestPath: explicit }).testHarnessFingerprint).toBe(identity.testHarnessFingerprint)
    } finally {
      chmodSync(join(root, 'tests/locked'), 0o755)
    }
  })

  it('records CI from the environment and parses malformed or partial test results', () => {
    const root = repo()
    const original = process.env.CI
    try {
      process.env.CI = '1'
      const started = startRun({ repoRoot: root, reportDir: 'ci-check', command: 'c', argv: [], plan: classifyTestPlan([]) })
      expect(started.environment.ci).toBe(true)
    } finally {
      if (original === undefined) delete process.env.CI
      else process.env.CI = original
    }
    const reportDir = join(root, 'coverage')
    mkdirSync(reportDir)
    writeFileSync(join(reportDir, 'vitest-results.json'), '{')
    const malformed = evaluateTestResults({ reportDir })
    expect(malformed.problems).toContainEqual(expect.objectContaining({ code: 'test-results-malformed' }))
    writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({}))
    const partial = evaluateTestResults({ reportDir })
    expect(partial.parsedCounts).toMatchObject({ total: null, passed: null, failed: null })
  })

  it('invalidates a seal when a required report is missing and falls back to the recorded plan', () => {
    const root = repo()
    startRun({ repoRoot: root, reportDir: 'coverage', command: 'c', argv: [], plan: classifyTestPlan([]) })
    const manifestPath = join(root, 'coverage/run-manifest.json')
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
    delete parsed.execution
    writeFileSync(manifestPath, JSON.stringify(parsed))
    const missing = sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0 })
    expect(missing.status).toBe('invalidated')
    expect(missing.invalidatedReason).toMatchObject({ code: 'report-missing' })
    expect(missing.execution.plan.kind).toBe(classifyTestPlan([]).kind)
    const unsupported = sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0, plan: classifyTestPlan(['--unknown-flag']) })
    expect(unsupported.execution.testSuiteCompleteness).toBe('FAIL')
    expect(unsupported.execution.formalEligibilityProblems).toContainEqual(expect.objectContaining({ code: 'test-plan-unsupported' }))
  })

  it('verifies crafted manifests across status, identity, report and formal branches', () => {
    const root = repo()
    const current = computeRunIdentity({ repoRoot: root })
    const base = { manifestVersion: 1, status: 'sealed', identity: current, reports: {}, execution: { plan: classifyTestPlan([]), testExecutionGate: 'PASS', counts: null } }
    const running = verifyRunManifest({ repoRoot: root, manifest: { ...base, status: 'running' } })
    expect(running.problems.map(problem => problem.code)).toContain('manifest-not-sealed')
    const invalidated = verifyRunManifest({ repoRoot: root, manifest: { ...base, status: 'invalidated', invalidatedReason: { code: 'x' } } })
    expect(invalidated.problems.map(problem => problem.code)).toContain('manifest-invalidated')
    const drifted = verifyRunManifest({ repoRoot: root, manifest: { ...base, identity: { ...current, productSourceFingerprint: 'other' } } })
    expect(drifted.problems.map(problem => problem.code)).toContain('identity-mismatch')
    const noReports = verifyRunManifest({ repoRoot: root, manifest: { ...base, reports: undefined } })
    expect(noReports.problems.map(problem => problem.code)).toContain('report-missing')
    const unsupported = verifyRunManifest({ repoRoot: root, manifest: { ...base, execution: { ...base.execution, plan: classifyTestPlan(['--unknown-flag']) } }, requireFormal: true })
    expect(unsupported.formalProblems).toContainEqual(expect.objectContaining({ code: 'test-plan-unsupported' }))
    const partial = verifyRunManifest({ repoRoot: root, manifest: { ...base, identity: undefined, reports: {}, execution: { ...base.execution, plan: classifyTestPlan(['tests/one.spec.ts']) } }, requireFormal: true })
    expect(partial.formal).toBe(false)
    expect(partial.problems.map(problem => problem.code)).toContain('test-plan-partial')
    expect(partial.identity).toBeNull()
  })
})

describe('verification verdict rendering', () => {
  it('renders verdicts with and without a formal-problem list', () => {
    const base = { ok: false, usable: false, formal: false, problems: [{ code: 'manifest-missing' }], testExecutionGate: 'NOT_RUN', testSuiteCompleteness: 'NOT_RUN', coverageEvidenceIntegrity: 'NOT_RUN', formalBaselineEligibility: 'NOT_RUN' }
    const absent = renderVerifyVerdict(base)
    expect(absent).toContain('problem: {"code":"manifest-missing"}')
    expect(absent.some(line => line.startsWith('formal problem:'))).toBe(false)
    expect(absent).toContain('usable: false formal: false')
    const present = renderVerifyVerdict({ ...base, formalProblems: [{ code: 'test-plan-partial' }] })
    expect(present).toContain('formal problem: {"code":"test-plan-partial"}')
  })
})

describe('run-manifest CLI', () => {
  it('prints identity, verifies reports and refuses to run without a mode', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const previous = process.exitCode
    const root = repo()
    try {
      process.exitCode = undefined
      main(['--print-identity'], { repoRoot: root })
      main(['--print-identity', '--json'], { repoRoot: root })
      process.exitCode = undefined
      main(['--verify', '--json'], { repoRoot: root })
      expect(process.exitCode).toBe(2)
      process.exitCode = undefined
      main(['--verify'], { repoRoot: root })
      expect(process.exitCode).toBe(2)
      process.exitCode = undefined
      main(['--verify', '--report-dir', 'coverage', '--json'], { repoRoot: root })
      expect(process.exitCode).toBe(2)
      process.exitCode = undefined
      main(['--verify', '--report-dir'], { repoRoot: root })
      expect(process.exitCode).toBe(2)
      process.exitCode = undefined
      main([])
      expect(process.exitCode).toBe(2)
      expect(error).toHaveBeenCalled()
      expect(log).toHaveBeenCalled()
    } finally {
      log.mockRestore()
      error.mockRestore()
      process.exitCode = previous
    }
  })

  it('prints formal problems and exits zero for a verified sealed run', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const previous = process.exitCode
    const root = repo()
    mkdirSync(join(root, 'coverage'), { recursive: true })
    writeFileSync(join(root, 'coverage/coverage-final.json'), '{}')
    writeFileSync(join(root, 'coverage/coverage-summary.json'), '{}')
    writeFileSync(join(root, 'coverage/vitest-results.json'), JSON.stringify({ testResults: [], numTotalTestSuites: 0, numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true }))
    startRun({ repoRoot: root, reportDir: 'coverage', command: 'c', argv: [], plan: classifyTestPlan([]) })
    sealRun({ repoRoot: root, reportDir: 'coverage', exitCode: 0, counts: { testFiles: 0, testSuites: 0, total: 0, passed: 0, failed: 0, skipped: 0, todo: 0, success: true } })
    try {
      expect(verifyRunManifest({ repoRoot: root, reportDir: 'coverage' }).problems).toEqual([])
      process.exitCode = undefined
      main(['--verify', '--report-dir', 'coverage'], { repoRoot: root })
      expect(process.exitCode).toBe(0)
      const formal = verifyRunManifest({ repoRoot: root, reportDir: 'coverage', requireFormal: true })
      expect(formal.formalProblems.length).toBeGreaterThan(0)
      process.exitCode = 2
      const partialRoot = repo()
      mkdirSync(join(partialRoot, 'coverage'), { recursive: true })
      writeFileSync(join(partialRoot, 'coverage/run-manifest.json'), JSON.stringify({ manifestVersion: 1, status: 'running', identity: computeRunIdentity({ repoRoot: partialRoot }), reports: {} }))
      main(['--verify', '--report-dir', 'coverage'], { repoRoot: partialRoot })
      expect(log.mock.calls.some(call => String(call[0]).includes('formal problem'))).toBe(true)
    } finally { log.mockRestore(); process.exitCode = previous }
  })

  it('executes the module bootstrap in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/run-manifest.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--print-identity', '--json']
      vi.resetModules()
      await import('../../scripts/coverage/run-manifest.mjs')
      expect(log).toHaveBeenCalled()
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      log.mockRestore()
    }
  })
})
