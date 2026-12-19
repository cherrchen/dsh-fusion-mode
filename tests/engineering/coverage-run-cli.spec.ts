import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  main, parseRunArgs, readTestResultCounts, renderIdentitySummary, renderRunSummary, spawnInstalledVitest,
  executeRun, verificationProblems, verifyIdentity, USAGE_EXIT_CODE,
} from '../../scripts/coverage/run.mjs'

const temporary: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

function repo(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'run-cli-')))
  temporary.push(root)
  mkdirSync(join(root, 'node_modules/vitest'), { recursive: true })
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify({ manifestVersion: 1, domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [], ignoreDirectivePolicy: { approved: [], directivePatterns: [] } }))
  return root
}

describe('run command-line parsing and counts', () => {
  it('validates report directories and accepts both forms', () => {
    expect(parseRunArgs(['--report-dir', 'out', '--print-identity', '--require-formal'])).toMatchObject({ reportDir: 'out', printIdentity: true, requireFormal: true })
    expect(parseRunArgs(['--report-dir=out', '--help', '--', '--run'])).toMatchObject({ reportDir: 'out', help: true, extraArgs: ['--run'] })
    expect(() => parseRunArgs(['--report-dir'])).toThrow(/requires a value/)
    expect(() => parseRunArgs(['--report-dir', '--print-identity'])).toThrow(/requires a value/)
    expect(() => parseRunArgs(['--report-dir='])).toThrow(/non-empty/)
    expect(() => parseRunArgs(['--report-dir', '/abs'])).toThrow(/relative/)
    expect(() => parseRunArgs(['--report-dir', '..'])).toThrow(/escape/)
    expect(() => parseRunArgs(['--report-dir', '../x'])).toThrow(/escape/)
    expect(() => parseRunArgs(['--report-dir', ''])).toThrow(/non-empty/)
    expect(() => parseRunArgs(['--bogus'])).toThrow(/unknown argument/)
  })

  it('reads absent, malformed and partial Vitest JSON reports', () => {
    const root = repo()
    expect(readTestResultCounts(join(root, 'missing.json'))).toEqual({ counts: null, error: null })
    writeFileSync(join(root, 'results.json'), '{')
    expect(readTestResultCounts(join(root, 'results.json')).error).toContain('cannot parse')
    writeFileSync(join(root, 'results.json'), JSON.stringify({ numTotalTests: 2 }))
    writeFileSync(join(root, 'results-null.json'), JSON.stringify({ numTotalTests: null }))
    expect(readTestResultCounts(join(root, 'results-null.json')).counts?.total).toBeNull()
    const partial = readTestResultCounts(join(root, 'results.json'))
    expect(partial.counts).toMatchObject({ testFiles: null, testSuites: null, total: 2, passed: null, failed: null, skipped: null, todo: null, success: undefined })
    writeFileSync(join(root, 'results.json'), JSON.stringify({ numTotalTests: -1 }))
    expect(readTestResultCounts(join(root, 'results.json')).error).toContain('invalid test count')
  })
})

describe('run process execution', () => {
  it('reports a missing Vitest entry without spawning', async () => {
    const root = repo()
    const result = await spawnInstalledVitest({ repoRoot: root, args: [] })
    expect(result).toMatchObject({ exitCode: USAGE_EXIT_CODE, signal: null })
    expect(String(result.spawnError)).toContain('missing')
  })

  it('captures exit codes, signals and synchronous spawn failures', async () => {
    const root = repo()
    const entry = join(root, 'node_modules/vitest/vitest.mjs')
    writeFileSync(entry, 'process.exitCode = 5\n')
    expect(await spawnInstalledVitest({ repoRoot: root, args: [], stdio: 'ignore' })).toMatchObject({ exitCode: 5, signal: null })
    writeFileSync(entry, "process.kill(process.pid, 'SIGKILL')\n")
    const killed = await spawnInstalledVitest({ repoRoot: root, args: [], stdio: 'ignore' })
    expect(killed.exitCode).toBe(USAGE_EXIT_CODE)
    expect(killed.signal).toBe(process.platform === 'win32' ? null : 'SIGKILL')
    const failed = await spawnInstalledVitest({ repoRoot: root, args: [], stdio: 'not-a-mode' as never })
    expect(failed.exitCode).toBe(USAGE_EXIT_CODE)
    expect(failed.spawnError).toBeDefined()
  })

  it('drains duplicate child events and a non-Error synchronous spawn failure', async () => {
    const root = repo()
    writeFileSync(join(root, 'node_modules/vitest/vitest.mjs'), '')
    vi.resetModules()
    vi.doMock('node:child_process', () => ({
      spawn: () => {
        const child = new EventEmitter()
        queueMicrotask(() => {
          child.emit('error', new Error('spawn error'))
          child.emit('close', 1, null)
        })
        return child
      },
    }))
    const first = await import('../../scripts/coverage/run.mjs')
    expect(await first.spawnInstalledVitest({ repoRoot: root, args: [] })).toMatchObject({ exitCode: USAGE_EXIT_CODE, signal: null })
    vi.resetModules()
    // A literal throw exercises the non-Error fallback; production spawn only throws Error objects.
    // eslint-disable-next-line no-throw-literal
    vi.doMock('node:child_process', () => ({ spawn: () => { throw 'boom' } }))
    const second = await import('../../scripts/coverage/run.mjs')
    const thrown = await second.spawnInstalledVitest({ repoRoot: root, args: [] })
    expect(String(thrown.spawnError)).toContain('boom')
    vi.doUnmock('node:child_process')
    vi.resetModules()
  })

  it('invalidates a run when the injected spawn reports a string failure', async () => {
    const root = repo()
    const result = await executeRun({ repoRoot: root, reportDir: 'cov', spawnVitest: async () => ({ spawnError: 'plain failure' }) })
    expect(result.spawnError).toBe('plain failure')
    expect(result.manifest.status).toBe('invalidated')
    expect(result.exitCode).toBe(USAGE_EXIT_CODE)
  })
})

describe('run rendering and entry points', () => {
  const sealed = {
    status: 'sealed', runId: 'r1', reportDir: 'coverage', startedAt: 's', finishedAt: 'f',
    identity: { platform: 'darwin', node: 'v24', dsh: 'x', provider: 'v8', sourceFingerprint: 'abc', transformationContract: { provider: 'v8' } },
    reports: { 'coverage-final.json': { bytes: 2, sha256: 'h' } },
    execution: {
      plan: { kind: 'partial', reasons: [{ selector: '--x' }] }, testExecutionGate: 'PASS', exitCode: 0,
      counts: { testFiles: 1, total: 2, passed: 1, failed: 0, skipped: 1, todo: 0 },
      testSuiteCompleteness: 'PASS', coverageEvidenceIntegrity: 'PASS', formalBaselineEligibility: 'PASS',
      formalEligibilityProblems: [{ code: 'e' }],
    },
  }
  it('renders a sealed run and all diagnostics', () => {
    const lines = renderRunSummary({
      manifest: sealed, reportManifest: 'm.json', spawnError: 'boom', countsError: 'warn',
      verification: { formalProblems: [{ code: 'vp' }] },
    } as never).join('\n')
    expect(lines).toContain('coverage evidence identity: SEALED')
    expect(lines).toContain('report coverage-final.json: 2 B')
    expect(lines).toContain('plan selector')
    expect(lines).toContain('formal eligibility problem')
    expect(lines).toContain('WARNING: warn')
    expect(lines).toContain('verification problem')
    expect(lines).toContain('2 tests: 1 passed')
  })

  it('renders a missing manifest and identity fallbacks', () => {
    const lines = renderRunSummary({ manifest: null, reportManifest: 'm.json', spawnError: null, countsError: null, verification: undefined } as never).join('\n')
    expect(lines).toContain('coverage evidence identity: INVALIDATED')
    expect(lines).toContain('test plan: unclassified')
    const identity = renderIdentitySummary({ verification: { ok: true, formal: true, problems: [] }, manifest: { reportDir: undefined } } as never).join('\n')
    expect(identity).toContain('manifest:')
    expect(identity).toContain('sealed reports: ')
  })

  it('renders invalidated and partially populated manifests', () => {
    const lines = renderRunSummary({
      manifest: { status: 'invalidated', invalidatedReason: { code: 'spawn-failed' }, execution: { counts: {} } },
      reportManifest: 'm.json', spawnError: null, countsError: null, verification: { formalProblems: [] },
    } as never).join('\n')
    expect(lines).toContain('coverage evidence identity: INVALIDATED')
    expect(lines).toContain('invalidation:')
    expect(lines).toContain('test plan: unclassified')
    expect(lines).toContain('? files / ? tests')
  })

  it('extracts formal problems from every verification shape', () => {
    expect(verificationProblems(undefined)).toEqual([])
    expect(verificationProblems({})).toEqual([])
    expect(verificationProblems({ formalProblems: [] })).toEqual([])
    expect(verificationProblems({ formalProblems: [{ code: 'x' }] })).toEqual([{ code: 'x' }])
  })

  it('renders a run whose verification has no formal problems', () => {
    const lines = renderRunSummary({ manifest: sealed, reportManifest: 'm.json', spawnError: null, countsError: null, verification: { formalProblems: [] } } as never).join('\n')
    expect(lines).toContain('coverage evidence identity: SEALED')
  })

  it('renders identity summaries with and without a manifest', () => {
    const present = renderIdentitySummary({
      verification: { ok: true, formal: true, problems: [{ code: 'p' }], formalProblems: [{ code: 'fp' }], testExecutionGate: 'PASS' },
      manifest: sealed,
    } as never).join('\n')
    expect(present).toContain('SEALED')
    expect(present).toContain('sealed reports: coverage-final.json')
    expect(present).toContain('problem:')
    expect(present).toContain('formal problem:')
    const missing = renderIdentitySummary({ verification: { ok: false, formal: false, problems: [] }, manifest: null } as never).join('\n')
    expect(missing).toContain('REFUSED')
    expect(missing).toContain('manifest: missing')
  })

  it('prints identity, help and executes via the injected executor', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const previous = process.exitCode
    const root = repo()
    try {
      expect(await main(['--help'])).toBe(0)
      expect(await main(['--print-identity', '--report-dir', 'coverage'], { repoRoot: root })).toBe(3)
      expect(await main([], { execute: async () => ({ exitCode: 4, manifest: sealed, reportManifest: 'm.json', spawnError: null, countsError: null, verification: null }) })).toBe(4)
      expect(await main([], { execute: async () => { throw new Error('cannot start') } })).toBe(USAGE_EXIT_CODE)
      expect(error.mock.calls.some(call => String(call[0]).includes('could not start'))).toBe(true)
      expect(await main(['--bogus'])).toBe(USAGE_EXIT_CODE)
      process.exitCode = previous
    } finally { log.mockRestore(); error.mockRestore(); process.exitCode = previous }
  })

  it('executes the module bootstrap in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/run.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--help']
      vi.resetModules()
      await import('../../scripts/coverage/run.mjs')
      expect(process.exitCode).toBe(0)
      expect(log).toHaveBeenCalled()
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      log.mockRestore()
    }
  })

  it('verifies identity and reports the exit class', () => {
    const root = repo()
    expect(verifyIdentity({ repoRoot: root, reportDir: 'missing' }).exitCode).toBe(3)
  })
})
