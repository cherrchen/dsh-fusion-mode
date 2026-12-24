import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildVitestArgs, executeRun, main, readTestResultCounts, renderIdentitySummary, renderRunSummary, resetReportDir,
  spawnInstalledVitest, verifyIdentity,
} from '../../scripts/coverage/run.mjs'
import { MANIFEST_FILENAME } from '../../scripts/coverage/run-manifest.mjs'

const temporary: string[] = []

/** Create an isolated Git checkout with the minimal coverage identity inputs. */
function checkout(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coverage-run-')))
  temporary.push(root)
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  const manifest = {
    manifestVersion: 1,
    measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
    domains: [],
    outOfLanguageScope: [],
    nonSourceContent: [],
    plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
    wholeRepositoryAudit: {
      executableExtensions: [], exclusions: [],
      categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
    },
  }
  write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest))
  write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.4' }))
  write(root, 'tests/x.spec.ts', 'export const synthetic = true\n')
  return root
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** Write one file of the scratch checkout. */
function write(root: string, name: string, content: string): void {
  const path = join(root, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

/** Provider result counts of a fully passing run. */
function passingResults(root: string, overrides: Record<string, unknown> = {}) {
  return {
    numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
    numPendingTests: 0, numTodoTests: 0, success: true,
    testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
    ...overrides,
  }
}

/** A spawn implementation that writes the reports a real Vitest would. */
function fakeVitest(root: string, options: { results?: unknown, exitCode?: number } = {}) {
  return async ({ reportDir }: { reportDir: string }) => {
    writeFileSync(join(reportDir, 'coverage-final.json'), '{}\n')
    writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
    writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(options.results ?? passingResults(root)))
    return { exitCode: options.exitCode ?? 0, signal: null, spawnError: null }
  }
}

describe('coverage run lifecycle', () => {
  it('builds the identified provider argument vector', () => {
    const repo = process.platform === 'win32' ? 'C:\\repo' : '/repo'
    const args = buildVitestArgs({ repoRoot: repo, reportDir: 'coverage', extraArgs: ['tests/a.spec.ts'] })
    expect(args[0]).toBe('run')
    expect(args[1]).toBe('tests/a.spec.ts')
    expect(args).toContain('--coverage')
    expect(args).toContain('--coverage.clean=false')
    expect(args).toContain('--coverage.reportsDirectory=' + join(repo, 'coverage'))
    expect(args).toContain('--outputFile=' + join(repo, 'coverage', 'vitest-results.json'))
  })

  it('executes, seals and reports a successful run while clearing stale reports', async () => {
    const root = checkout()
    mkdirSync(join(root, 'coverage'))
    writeFileSync(join(root, 'coverage', 'stale.json'), '{}')
    const result = await executeRun({ repoRoot: root, reportDir: 'coverage', spawnVitest: fakeVitest(root) })
    expect(existsSync(join(root, 'coverage', 'stale.json'))).toBe(false)
    expect(result).toMatchObject({ exitCode: 0, spawnError: null, plan: { kind: 'full-suite' } })
    expect(result.counts).toMatchObject({ testFiles: 1, total: 1, passed: 1, failed: 0, success: true })
    expect(result.manifest?.status).toBe('sealed')
    expect(result.verification?.formal).toBe(true)
    const lines = renderRunSummary(result)
    expect(lines.join('\n')).toContain('coverage evidence identity: SEALED')
    expect(lines.join('\n')).toContain('test execution gate: PASS')
    expect(lines.join('\n')).toContain('formal baseline eligibility: PASS')
    expect(lines.join('\n')).toContain('test plan: full-suite')
    expect(lines.join('\n')).not.toContain('spawn failure')
    expect(verifyIdentity({ repoRoot: root, reportDir: 'coverage', requireFormal: true }).exitCode).toBe(0)
  })

  it('seals a failed provider execution but reports the gates separately', async () => {
    const root = checkout()
    const result = await executeRun({
      repoRoot: root, reportDir: 'coverage', extraArgs: ['tests/x.spec.ts'],
      spawnVitest: fakeVitest(root, { exitCode: 1, results: passingResults(root, { numPassedTests: 0, numFailedTests: 1, success: false }) }),
    })
    expect(result.exitCode).toBe(1)
    expect(result.plan).toMatchObject({ kind: 'partial' })
    expect(result.manifest?.status).toBe('sealed')
    expect(result.verification?.formal).toBe(false)
    const lines = renderRunSummary(result).join('\n')
    expect(lines).toContain('test execution gate: FAIL')
    expect(lines).toContain('plan selector: {"code":"test-file-selection","argument":"tests/x.spec.ts"}')
    expect(lines).toContain('verification problem:')
    expect(verifyIdentity({ repoRoot: root, reportDir: 'coverage' }).exitCode).toBe(4)
  })

  it('invalidates a run whose provider never started', async () => {
    const root = checkout()
    const result = await executeRun({
      repoRoot: root, reportDir: 'coverage',
      spawnVitest: async () => ({ exitCode: 1, signal: null, spawnError: new Error('synthetic spawn failure') }),
    })
    expect(result).toMatchObject({ exitCode: 1, spawnError: 'synthetic spawn failure', verification: null })
    expect(result.manifest?.status).toBe('invalidated')
    const lines = renderRunSummary(result).join('\n')
    expect(lines).toContain('coverage evidence identity: INVALIDATED')
    expect(lines).toContain('spawn failure: synthetic spawn failure')
    expect(lines).toContain('invalidation:')
    expect(readFileSync(join(root, 'coverage', MANIFEST_FILENAME), 'utf8')).toContain('spawn-failed')
  })

  it('refuses unusable report directories and counts malformed provider reports', async () => {
    const root = checkout()
    await expect(executeRun({ repoRoot: root, reportDir: '..', spawnVitest: fakeVitest(root) })).rejects.toThrow(/must not escape/)
    await expect(executeRun({ repoRoot: root, reportDir: join(root, 'abs'), spawnVitest: fakeVitest(root) })).rejects.toThrow(/relative/)
    const results = join(root, 'results.json')
    expect(readTestResultCounts(join(root, 'absent.json'))).toEqual({ counts: null, error: null })
    writeFileSync(results, '{')
    expect(readTestResultCounts(results).error).toMatch(/cannot parse/)
    writeFileSync(results, JSON.stringify({ numTotalTests: -1 }))
    expect(readTestResultCounts(results).error).toMatch(/invalid test count/)
    writeFileSync(results, JSON.stringify({ numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true }))
    expect(readTestResultCounts(results).counts).toMatchObject({ total: 1, passed: 1 })

    const malformed = await executeRun({ repoRoot: root, reportDir: 'coverage2', spawnVitest: fakeVitest(root, { results: { numTotalTests: -1 } }) })
    expect(malformed.counts).toBeNull()
    expect(renderRunSummary(malformed).join('\n')).toContain('WARNING: invalid test count')
  })

  it('verifies a missing manifest and reports the identity gate', async () => {
    const root = checkout()
    const missing = verifyIdentity({ repoRoot: root, reportDir: 'absent' })
    expect(missing.exitCode).toBe(3)
    const lines = renderIdentitySummary(missing).join('\n')
    expect(lines).toContain('coverage evidence identity: REFUSED')
    expect(lines).toContain('manifest: missing')
    expect(lines).toContain('formal baseline eligibility: NOT_RUN (formal: false)')
    expect(spawnInstalledVitest({ repoRoot: root, args: [] })).resolves.toMatchObject({ exitCode: 1, spawnError: expect.any(Error) })
  })

  it('resets a report directory and parses the run command line', async () => {
    const root = checkout()
    const directory = join(root, 'reset')
    mkdirSync(directory)
    writeFileSync(join(directory, 'old.json'), '{}')
    resetReportDir(directory)
    expect(existsSync(join(directory, 'old.json'))).toBe(false)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await main(['--help'])).toBe(0)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('usage: node scripts/coverage/run.mjs')
      expect(await main(['--bogus'])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('coverage run refused')
      expect(await main(['--print-identity', '--report-dir', '.work/wg01-absent'])).toBe(3)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('coverage evidence identity: REFUSED')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  }, 60_000)
})
