/**
 * Process-level lifecycle tests for the managed Chrome used by the E2E tiers.
 *
 * Every case runs real OS processes (the fake DevTools fixture speaks the
 * minimal HTTP + WebSocket protocol Chrome does) so the guarantees are proven
 * at the process boundary, not by mocking: dynamic DevTools port ownership,
 * graceful Browser.close, SIGTERM/SIGKILL escalation, idempotent disposal,
 * startup failure, parent-runner recovery after a driver SIGKILL, the
 * SIGKILL-of-parent targeted reaper, and the rule that unprovable leftovers are
 * reported but never signalled.
 *
 * The fake Chrome modes are documented in
 * tests/fixtures/e2e-chrome/fake-chrome.mjs.
 *
 * @module tests/unit/e2e-browser-lifecycle
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertCleanReport,
  BrowserCleanupError,
  BrowserLaunchError,
  CleanupOutcome,
  createRunContext,
  createSystemProcessInspector,
  isPidAlive,
  launchManagedBrowser,
  reapStaleBrowserRuns,
  summarizeCleanupReport,
} from '../../scripts/e2e/browser.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const FAKE = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'fake-chrome.mjs')
const DRIVER_CHILD = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'driver-child.mjs')
const RUNNER_CHILD = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'runner-child.mjs')
const DECOY_PROCESS = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'decoy-process.mjs')

const browsers: Array<{ dispose: (options?: Record<string, unknown>) => Promise<Record<string, unknown>> }> = []
const children: ChildProcess[] = []
const directories: string[] = []
const foreignPids: number[] = []

afterEach(async () => {
  for (const pid of foreignPids.splice(0)) {
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
  for (const child of children.splice(0)) {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    } catch { /* already gone */ }
  }
  for (const browser of browsers.splice(0)) {
    try { await browser.dispose() } catch { /* the test already checked cleanup */ }
  }
  for (const directory of directories.splice(0)) {
    try { rmSync(directory, { recursive: true, force: true }) } catch { /* already removed */ }
  }
})

/** Create one isolated registry/chrome root pair for a test. */
function makeRoots() {
  const dir = mkdtempSync(join(tmpdir(), 'fc07-lifecycle-'))
  directories.push(dir)
  return { dir, registryRoot: join(dir, 'registry'), chromeRoot: join(dir, 'chrome') }
}

/** Shared launch options with short, bounded lifecycle timeouts. */
function optionsFor(roots, overrides = {}) {
  return {
    label: 'lifecycle-test',
    chromeLauncher: { command: process.execPath, args: [FAKE] },
    registryRoot: roots.registryRoot,
    chromeRoot: roots.chromeRoot,
    startupTimeoutMs: laneBudget(3000),
    cleanupTimeoutMs: laneBudget(8000),
    gracefulTimeoutMs: laneBudget(800),
    termTimeoutMs: laneBudget(800),
    killTimeoutMs: laneBudget(800),
    verifyTimeoutMs: laneBudget(800),
    ...overrides,
  }
}

/** Launch one fake-Chrome browser in one mode and track it for teardown. */
async function launch(roots, mode, overrides = {}) {
  const browser = await launchManagedBrowser(optionsFor(roots, { env: { FAKE_CHROME_MODE: mode }, ...overrides }))
  browsers.push(browser)
  return browser
}

/** Spawn one fixture child with piped stdio and track it for teardown. */
function spawnFixture(script, args, env = {}) {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: REPO,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.push(child)
  return child
}

/** Wait for one marker line on a child's stdout and return everything from the marker on. */
function waitForLine(child, marker, timeoutMs = 20000) {
  return new Promise((resolveLine, rejectLine) => {
    let buffer = ''
    const timer = setTimeout(() => {
      cleanup()
      rejectLine(new Error('timed out waiting for ' + marker + ' in: ' + buffer.slice(-1000)))
    }, timeoutMs)
    const onData = (chunk) => {
      buffer += String(chunk)
      const index = buffer.indexOf(marker)
      if (index < 0) return
      cleanup()
      resolveLine(buffer.slice(index))
    }
    const onExit = (code, signal) => {
      cleanup()
      rejectLine(new Error('the child exited before ' + marker + ' code=' + String(code) + ' signal=' + String(signal) + ' output=' + buffer.slice(-1200)))
    }
    function cleanup() {
      clearTimeout(timer)
      child.stdout?.removeListener('data', onData)
      child.removeListener('exit', onExit)
    }
    child.stdout?.on('data', onData)
    child.once('exit', onExit)
  })
}

/**
 * Per-platform lane budget: every Windows process/table/listener observation
 * spawns one PowerShell (~2 s), so lanes built from several sequential
 * observations need roughly 4× the POSIX deadline for the same work.
 */
function laneBudget(posixMs: number): number {
  return process.platform === 'win32' ? posixMs * 4 : posixMs
}

/** Parse the JSON payload that follows a marker on one stdout line. */
function parseAfter(text, marker) {
  const line = text.split('\n').find(entry => entry.includes(marker)) ?? text
  return JSON.parse(line.slice(line.indexOf(marker) + marker.length).trim())
}

/** Wait for one child to exit. */
function waitExit(child, timeoutMs = 20000) {
  return new Promise((resolveExit, rejectExit) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolveExit({ code: child.exitCode, signal: child.signalCode })
      return
    }
    const timer = setTimeout(() => rejectExit(new Error('timed out waiting for the child to exit')), timeoutMs)
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolveExit({ code, signal })
    })
  })
}

/** Poll one predicate until it is true. */
async function waitFor(predicate, label, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(resolveSleep => setTimeout(resolveSleep, 50))
  }
  throw new Error('timed out waiting for ' + label)
}

/** Whether one pid is gone. */
function expectPidGone(pid) {
  return waitFor(() => !isPidAlive(pid), 'pid ' + String(pid) + ' to exit')
}

/** Probe one DevTools endpoint; null means the endpoint is gone. */
async function probeVersion(port) {
  try {
    const response = await fetch('http://127.0.0.1:' + String(port) + '/json/version', { signal: AbortSignal.timeout(500) })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

/** List the ownership lease files under one registry root. */
function findLeases(registryRoot) {
  if (!existsSync(registryRoot)) return []
  const leases = []
  for (const entry of readdirSync(registryRoot)) {
    const runDir = join(registryRoot, entry)
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    for (const file of readdirSync(runDir)) {
      if (file.endsWith('.lease.json')) leases.push(join(runDir, file))
    }
  }
  return leases
}

describe('managed browser lifecycle', () => {
  it('T01 launches with a dynamic verified endpoint and releases every resource gracefully', async () => {
    const roots = makeRoots()
    const browser = await launch(roots, 'normal')
    expect(browser.port).toBeGreaterThan(0)
    expect(browser.browserWsPath.startsWith('/devtools/browser/')).toBe(true)
    expect(existsSync(join(browser.profileDir, 'DevToolsActivePort'))).toBe(true)
    const session = await browser.connectPage({ timeoutMs: 3000 })
    await session.send('Page.enable')
    expect(await session.evaluate('1 + 1')).toBe(2)
    const report = await browser.dispose()
    expect(report.ok, summarizeCleanupReport(report)).toBe(true)
    expect(report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(report.strategy).toBe('browser-close')
    expect(report.mainExited).toBe(true)
    expect(report.processGroupEmpty).toBe(true)
    expect(report.endpointReleased).toBe(true)
    expect(report.profileRemoved).toBe(true)
    expect(report.leaseRemoved).toBe(true)
    expect(report.residualPids).toEqual([])
    expect(isPidAlive(browser.pid)).toBe(false)
    expect(await probeVersion(browser.port)).toBeNull()
    expect(existsSync(browser.profileDir)).toBe(false)
    expect(findLeases(roots.registryRoot)).toEqual([])
  }, laneBudget(30_000))

  it('T02 dispose is idempotent and returns the same proven report every time', async () => {
    const roots = makeRoots()
    const browser = await launch(roots, 'normal')
    const session = await browser.connectPage({ timeoutMs: 3000 })
    await session.send('Page.enable')
    const first = await browser.dispose()
    const second = await browser.dispose()
    expect(second).toBe(first)
    expect(first.ok).toBe(true)
    expect(browser.sessionCount).toBe(0)
    expect(existsSync(browser.profileDir)).toBe(false)
  }, laneBudget(30_000))

  it('T03 a startup failure leaves no process, profile or lease behind', async () => {
    const roots = makeRoots()
    const profileDir = join(roots.chromeRoot, 'explicit-exit-early')
    let failure = null
    try {
      await launchManagedBrowser(optionsFor(roots, { profileDir, env: { FAKE_CHROME_MODE: 'exit-early' } }))
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(BrowserLaunchError)
    // A fast-exiting Chrome is observed at one of three points (before the port
    // appears, during ownership verification, or right after the lease write);
    // every path must report the exit rather than a generic launch failure.
    expect(String(failure.message)).toMatch(/Chrome exited/)
    expect(failure.details.report.ok, summarizeCleanupReport(failure.details.report)).toBe(true)
    expect(failure.details.report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(existsSync(profileDir)).toBe(false)
    expect(findLeases(roots.registryRoot)).toEqual([])
  }, laneBudget(30_000))

  it('T04 a DevTools readiness timeout fails loudly and cleans the process it started', async () => {
    const roots = makeRoots()
    const profileDir = join(roots.chromeRoot, 'explicit-no-devtools')
    const startedAt = Date.now()
    let failure = null
    try {
      await launchManagedBrowser(optionsFor(roots, { profileDir, env: { FAKE_CHROME_MODE: 'no-devtools' }, startupTimeoutMs: 600 }))
    } catch (error) {
      failure = error
    }
    const elapsed = Date.now() - startedAt
    expect(failure).toBeInstanceOf(BrowserLaunchError)
    expect(String(failure.message)).toContain('did not expose a DevTools endpoint')
    expect(elapsed).toBeGreaterThanOrEqual(500)
    // Each Windows process/table/listener observation costs one PowerShell
    // spawn (~2 s); the cleanup proof chains several of them, so the POSIX
    // 8 s bound is unreachable on win32 while the cleanup itself still works.
    expect(elapsed).toBeLessThan(process.platform === 'win32' ? 30000 : 8000)
    expect(failure.details.report.ok, summarizeCleanupReport(failure.details.report)).toBe(true)
    expect(failure.details.report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(failure.details.report.processGroupEmpty).toBe(true)
    expect(existsSync(profileDir)).toBe(false)
    expect(findLeases(roots.registryRoot)).toEqual([])
  }, laneBudget(30_000))

  it('T04b launch readiness records the bounded unreadable-argv fallback and still cleans up', async () => {
    const roots = makeRoots()
    const inspector = createSystemProcessInspector()
    let hideArgv = true
    const launchInspector = {
      ...inspector,
      readIdentity(pid: number) {
        const identity = inspector.readIdentity(pid)
        if (hideArgv && identity.alive === true) return { ...identity, argv: null, commandLine: null }
        return identity
      },
    }
    const browser = await launch(roots, 'normal', { processInspector: launchInspector })
    hideArgv = false
    const report = await browser.dispose()
    expect(report.ok, summarizeCleanupReport(report)).toBe(true)
    expect(report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(report.warnings.join(' ')).toContain('native argv of pid')
    expect(report.warnings.join(' ')).toContain('verified socket path and the expected listener')
  }, laneBudget(30_000))

  it('T04c a launch whose endpoint disappears after ownership verification fails loudly and cleans up', async () => {
    const roots = makeRoots()
    const profileDir = join(roots.chromeRoot, 'explicit-close-after-version')
    let failure = null
    try {
      await launchManagedBrowser(optionsFor(roots, { profileDir, env: { FAKE_CHROME_MODE: 'close-after-version' } }))
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(BrowserLaunchError)
    // POSIX finishes the ownership probe inside the fake Chrome's 20 ms
    // post-version grace, so the disappearing endpoint surfaces as
    // "exited before ready". Each Windows observation costs a PowerShell
    // spawn, so the endpoint is always gone by verification time there and
    // the same terminal condition is reported by the verification branch.
    expect(String(failure.message)).toContain(process.platform === 'win32'
      ? 'failed ownership verification'
      : 'Chrome exited before the managed endpoint was ready')
    expect(failure.details.report.ok, summarizeCleanupReport(failure.details.report)).toBe(true)
    expect(failure.details.report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(failure.details.report.endpointReleased).toBe(true)
    expect(existsSync(profileDir)).toBe(false)
    expect(findLeases(roots.registryRoot)).toEqual([])
  }, laneBudget(30_000))

  it('T05 CDP anomalies reject without leaving the browser behind', async () => {
    const roots = makeRoots()
    // The endpoint answers HTTP but refuses the page WebSocket upgrade.
    const badSocket = await launch(roots, 'bad-ws')
    let connectFailure = null
    try {
      await badSocket.connectPage({ timeoutMs: 2000, connectTimeoutMs: 1500 })
    } catch (error) {
      connectFailure = error
    }
    expect(connectFailure).not.toBeNull()
    const badSocketReport = await badSocket.dispose()
    expect(badSocketReport.ok, summarizeCleanupReport(badSocketReport)).toBe(true)
    expect(badSocketReport.endpointReleased).toBe(true)
    // A reachable endpoint that serves a foreign WebSocket path is refused at launch.
    const wrongRoots = makeRoots()
    const profileDir = join(wrongRoots.chromeRoot, 'explicit-wrong-ws')
    let ownershipFailure = null
    try {
      await launchManagedBrowser(optionsFor(wrongRoots, { profileDir, env: { FAKE_CHROME_MODE: 'wrong-ws' } }))
    } catch (error) {
      ownershipFailure = error
    }
    expect(ownershipFailure).toBeInstanceOf(BrowserLaunchError)
    expect(String(ownershipFailure.message)).toContain('ownership verification')
    expect(existsSync(profileDir)).toBe(false)
    expect(findLeases(wrongRoots.registryRoot)).toEqual([])
  }, laneBudget(40_000))

  it('T06 falls back to SIGTERM when Browser.close is refused', async () => {
    const roots = makeRoots()
    const browser = await launch(roots, 'fail-close')
    const session = await browser.connectPage({ timeoutMs: 3000 })
    await session.send('Page.enable')
    const report = await browser.dispose()
    expect(report.ok, summarizeCleanupReport(report)).toBe(true)
    expect(report.strategy).toBe('sigterm')
    expect(report.attempts.some(attempt => attempt.signal === 'SIGTERM')).toBe(true)
    expect(report.endpointReleased).toBe(true)
  }, laneBudget(30_000))

  it('T07 escalates to SIGKILL when SIGTERM is ignored', async () => {
    const roots = makeRoots()
    const browser = await launch(roots, 'ignore-term')
    const session = await browser.connectPage({ timeoutMs: 3000 })
    await session.send('Page.enable')
    const report = await browser.dispose()
    expect(report.ok, summarizeCleanupReport(report)).toBe(true)
    // Windows has no deliverable per-process POSIX TERM/KILL pair:
    // ChildProcess.kill() forcefully terminates for either spelling, so the
    // first escalation already ends the fixture. POSIX still proves the real
    // TERM-ignored -> KILL escalation.
    expect(report.strategy).toBe(process.platform === 'win32' ? 'sigterm' : 'sigkill')
    expect(report.processGroupEmpty).toBe(true)
    expect(report.endpointReleased).toBe(true)
    expect(report.errors).toEqual([])
  }, laneBudget(30_000))

  it('T08 an unprovable cleanup fails explicitly and never kills the unowned endpoint', async () => {
    const roots = makeRoots()
    const browser = await launch(roots, 'orphan-endpoint', { termTimeoutMs: 2000, verifyTimeoutMs: 800 })
    const profileDir = browser.profileDir
    const session = await browser.connectPage({ timeoutMs: 3000 })
    await session.send('Page.enable')
    const report = await browser.dispose()
    expect(report.ok).toBe(false)
    expect(report.outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(report.endpointReleased).toBe(false)
    // The residual outcome preserves the minimal ownership proof for a later
    // re-verified reap instead of deleting the evidence.
    expect(report.preserved).not.toBeNull()
    expect(existsSync(report.leasePath)).toBe(true)
    expect(JSON.parse(readFileSync(report.leasePath, 'utf8')).state).toBe('residual')
    expect(existsSync(profileDir)).toBe(true)
    expect(report.errors.join(' ')).toContain('cleanup verification timed out')
    expect(report.summary).toContain('endpointReleased=false')
    expect(() => assertCleanReport(report)).toThrow(BrowserCleanupError)
    const orphanPidFile = profileDir + '.orphan.pid'
    const orphanPid = existsSync(orphanPidFile) ? Number(readFileSync(orphanPidFile, 'utf8')) : null
    expect(typeof orphanPid).toBe('number')
    foreignPids.push(orphanPid)
    expect(isPidAlive(orphanPid)).toBe(true)
    // A second browser proves dispose({ throwOnFailure: true }) rejects instead of passing.
    const failingBrowser = await launch(roots, 'orphan-endpoint', { termTimeoutMs: 2000, verifyTimeoutMs: 600 })
    const failingPidFile = failingBrowser.profileDir + '.orphan.pid'
    await failingBrowser.connectPage({ timeoutMs: 3000 })
    let cleanupFailure = null
    try {
      await failingBrowser.dispose({ throwOnFailure: true })
    } catch (error) {
      cleanupFailure = error
    }
    expect(cleanupFailure).toBeInstanceOf(BrowserCleanupError)
    expect(cleanupFailure.report.ok).toBe(false)
    const secondOrphan = existsSync(failingPidFile) ? Number(readFileSync(failingPidFile, 'utf8')) : null
    if (typeof secondOrphan === 'number') foreignPids.push(secondOrphan)
  }, laneBudget(40_000))

  it('T09 the parent runner reaps the browser it owns after the driver is SIGKILLed', async () => {
    const roots = makeRoots()
    const context = createRunContext({ label: 't09-runner', registryRoot: roots.registryRoot, summaryPath: join(roots.dir, 't09-summary.json') })
    const browser = await context.launchBrowser('drive', optionsFor(roots, { env: { FAKE_CHROME_MODE: 'normal' } }))
    const child = spawnFixture(DRIVER_CHILD, ['attach-driver', '--hang'], {
      ...context.envForBrowser(browser),
      FAKE_CHROME_SCRIPT: FAKE,
      FAKE_CHROME_MODE: 'normal',
    })
    const ready = await waitForLine(child, 'DRIVER-READY')
    const readyData = parseAfter(ready, 'DRIVER-READY')
    expect(readyData.owned).toBe(false)
    child.kill('SIGKILL')
    await waitExit(child)
    const result = await context.shutdown()
    expect(result.ok, JSON.stringify(result.reports.map(report => report.summary))).toBe(true)
    expect(isPidAlive(browser.pid)).toBe(false)
    expect(existsSync(browser.profileDir)).toBe(false)
    expect(existsSync(context.runDir)).toBe(false)
    expect(findLeases(roots.registryRoot)).toEqual([])
    const summary = JSON.parse(readFileSync(join(roots.dir, 't09-summary.json'), 'utf8'))
    expect(summary.ok).toBe(true)
    expect(summary.reports[0].strategy === 'browser-close' || summary.reports[0].strategy === 'sigterm' || (process.platform === 'win32' && summary.reports[0].strategy === 'sigkill')).toBe(true)
  }, laneBudget(40_000))

  it('T10 a cleanup failure is appended to the original driver failure, never swallowed', async () => {
    const roots = makeRoots()
    const child = spawnFixture(DRIVER_CHILD, ['cleanup-failure-driver', '--fail'], {
      FAKE_CHROME_SCRIPT: FAKE,
      FAKE_CHROME_MODE: 'orphan-endpoint',
      FUSION_E2E_REGISTRY_ROOT: roots.registryRoot,
      FUSION_E2E_CHROME_ROOT: roots.chromeRoot,
      DRIVER_CLEANUP_TIMEOUT_MS: '8000',
      DRIVER_TERM_TIMEOUT_MS: '2000',
      DRIVER_VERIFY_TIMEOUT_MS: '600',
    })
    let stderr = ''
    child.stderr?.on('data', (chunk) => { stderr += String(chunk) })
    const exit = await waitExit(child, laneBudget(30_000))
    expect(exit.code).toBe(1)
    expect(stderr).toContain('ORIGINAL-DRIVER-FAILURE')
    expect(stderr).toContain('DRIVER-CLEANUP-FAILED')
    expect(stderr).toContain('cleanup verification timed out')
    for (const entry of existsSync(roots.chromeRoot) ? readdirSync(roots.chromeRoot) : []) {
      if (!entry.endsWith('.orphan.pid')) continue
      const pid = Number(readFileSync(join(roots.chromeRoot, entry), 'utf8'))
      if (Number.isInteger(pid)) foreignPids.push(pid)
    }
  }, laneBudget(40_000))

  it('T11 two managed browsers stay isolated, including when one is disposed', async () => {
    const roots = makeRoots()
    const first = await launch(roots, 'normal')
    const second = await launch(roots, 'normal')
    expect(first.port).not.toBe(second.port)
    expect(first.profileDir).not.toBe(second.profileDir)
    const firstSession = await first.connectPage({ timeoutMs: 3000 })
    const secondSession = await second.connectPage({ timeoutMs: 3000 })
    await firstSession.send('Page.enable')
    await secondSession.send('Page.enable')
    const firstReport = await first.dispose()
    expect(firstReport.ok, summarizeCleanupReport(firstReport)).toBe(true)
    expect(isPidAlive(first.pid)).toBe(false)
    expect(isPidAlive(second.pid)).toBe(true)
    expect(await secondSession.evaluate('2 + 2')).toBe(2)
    expect(secondSession.closed).toBe(false)
    const secondReport = await second.dispose()
    expect(secondReport.ok).toBe(true)
    expect(isPidAlive(second.pid)).toBe(false)
  }, laneBudget(40_000))

  it('T12 never signals a process that cannot be proven owned', async () => {
    const roots = makeRoots()
    const decoyProfile = join(roots.chromeRoot, 'decoy-profile')
    mkdirSync(decoyProfile, { recursive: true })
    writeFileSync(join(decoyProfile, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId: 'forged', rootRunId: 'forged', ownerPid: 999999 }))
    const decoy = spawn(process.execPath, [DECOY_PROCESS, '--user-data-dir=' + decoyProfile], { stdio: 'ignore' })
    children.push(decoy)
    const decoyPid = decoy.pid
    expect(typeof decoyPid).toBe('number')
    expect(isPidAlive(decoyPid)).toBe(true)
    // A normal owned lifecycle must not disturb the foreign process.
    const browser = await launch(roots, 'normal')
    await browser.connectPage({ timeoutMs: 3000 })
    const report = await browser.dispose()
    expect(report.ok).toBe(true)
    expect(isPidAlive(decoyPid)).toBe(true)
    // A forged lease whose pid is not the recorded process-group leader is
    // reported as unverified and the foreign process is left running.
    const forgedRunDir = join(roots.registryRoot, 'run-forged-run')
    mkdirSync(forgedRunDir, { recursive: true })
    writeFileSync(join(forgedRunDir, 'run.json'), JSON.stringify({ schemaVersion: 1, runId: 'forged', ownerPid: 999999, label: 'forged', startedAt: new Date(0).toISOString() }))
    writeFileSync(join(forgedRunDir, 'forged.lease.json'), JSON.stringify({
      schemaVersion: 1,
      runId: 'forged',
      label: 'forged',
      rootRunId: 'forged',
      rootRunDir: forgedRunDir,
      ownerPid: 999999,
      pid: decoyPid,
      pgid: decoyPid,
      port: 1,
      endpoint: 'http://127.0.0.1:1',
      profileDir: decoyProfile,
      browserWsPath: '/devtools/browser/forged',
      knownPids: [decoyPid],
      createdAt: new Date(0).toISOString(),
    }))
    const summary = await reapStaleBrowserRuns({ registryRoot: roots.registryRoot, maxAgeMs: 0 })
    expect(summary.unverified.length).toBeGreaterThan(0)
    if (process.platform === 'win32') expect(summary.unverified[0].reason).toMatch(/creation time|ownership marker/)
    else expect(summary.unverified[0].reason).toContain('process group leader')
    expect(summary.unverified[0].outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(isPidAlive(decoyPid)).toBe(true)
    expect(existsSync(decoyProfile)).toBe(true)
    decoy.kill('SIGKILL')
    await waitExit(decoy).catch(() => undefined)
  }, laneBudget(40_000))

  it.skipIf(process.platform === 'win32')('T13 a parent runner cleans every owned browser and child on SIGTERM/SIGINT', async () => {
    for (const scenario of [{ signal: 'SIGTERM', expectedCode: 143 }, { signal: 'SIGINT', expectedCode: 130 }]) {
      const roots = makeRoots()
      const summaryPath = join(roots.dir, scenario.signal.toLowerCase() + '-summary.json')
      const child = spawnFixture(RUNNER_CHILD, ['--hang'], {
        FAKE_CHROME_SCRIPT: FAKE,
        FAKE_CHROME_MODE: 'normal',
        FUSION_E2E_REGISTRY_ROOT: roots.registryRoot,
        FUSION_E2E_CHROME_ROOT: roots.chromeRoot,
        RUNNER_SUMMARY_PATH: summaryPath,
      })
      const ready = await waitForLine(child, 'RUNNER-READY', laneBudget(25_000))
      const readyData = parseAfter(ready, 'RUNNER-READY')
      expect(readyData.browserPids.length).toBe(2)
      child.kill(scenario.signal)
      const exit = await waitExit(child, laneBudget(30_000))
      if (process.platform === 'win32') expect(exit.code).toBeNull()
      else expect(exit.code).toBe(scenario.expectedCode)
      for (const pid of readyData.browserPids) {
        await expectPidGone(pid)
      }
      await expectPidGone(readyData.dummyPid)
      for (const profileDir of readyData.profileDirs) {
        expect(existsSync(profileDir)).toBe(false)
      }
      expect(existsSync(readyData.runDir)).toBe(false)
      expect(findLeases(roots.registryRoot)).toEqual([])
      const summary = JSON.parse(readFileSync(summaryPath, 'utf8'))
      expect(summary.ok).toBe(true)
      expect(summary.terminated.length).toBe(1)
      expect(summary.terminated[0].exited).toBe(true)
    }
  }, laneBudget(90_000))

  it('T14 after a parent SIGKILL the targeted reaper recovers the owned run', async () => {
    const roots = makeRoots()
    const child = spawnFixture(DRIVER_CHILD, ['standalone-driver', '--hang'], {
      FAKE_CHROME_SCRIPT: FAKE,
      FAKE_CHROME_MODE: 'normal',
      FUSION_E2E_REGISTRY_ROOT: roots.registryRoot,
      FUSION_E2E_CHROME_ROOT: roots.chromeRoot,
    })
    const ready = await waitForLine(child, 'DRIVER-READY', laneBudget(25_000))
    const readyData = parseAfter(ready, 'DRIVER-READY')
    expect(readyData.owned).toBe(true)
    child.kill('SIGKILL')
    await waitExit(child)
    if (process.platform !== 'win32') expect(isPidAlive(readyData.pid)).toBe(true)
    const summary = await reapStaleBrowserRuns({ registryRoot: roots.registryRoot, maxAgeMs: 0 })
    expect(summary.unverified).toEqual([])
    expect(summary.reaped.length).toBeGreaterThanOrEqual(1)
    expect(summary.reaped[0].status).toBe('reaped')
    expect(summary.reaped[0].outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    await expectPidGone(readyData.pid)
    expect(existsSync(readyData.profileDir)).toBe(false)
    expect(await probeVersion(readyData.port)).toBeNull()
    expect(findLeases(roots.registryRoot)).toEqual([])
    const standaloneDirs = existsSync(roots.registryRoot) ? readdirSync(roots.registryRoot).filter(entry => entry.startsWith('standalone-')) : []
    expect(standaloneDirs).toEqual([])
  }, laneBudget(60_000))

  it('T15 partial startup failure and a later stage still clean everything', async () => {
    const roots = makeRoots()
    const child = spawnFixture(RUNNER_CHILD, ['--stage-fail'], {
      FAKE_CHROME_SCRIPT: FAKE,
      FAKE_CHROME_MODE: 'normal',
      FUSION_E2E_REGISTRY_ROOT: roots.registryRoot,
      FUSION_E2E_CHROME_ROOT: roots.chromeRoot,
      RUNNER_SUMMARY_PATH: join(roots.dir, 'stage-fail-summary.json'),
    })
    let stdout = ''
    child.stdout?.on('data', (chunk) => { stdout += String(chunk) })
    const exit = await waitExit(child, laneBudget(40_000))
    expect(exit.code).toBe(0)
    expect(stdout).toContain('STAGE-FAILURE')
    expect(stdout).toContain('RUNNER-SHUTDOWN')
    const result = parseAfter(stdout, 'RUNNER-SHUTDOWN')
    expect(result.ok).toBe(true)
    expect(result.stageFailure).toBe(true)
    expect(result.reports.every(report => report.ok)).toBe(true)
    expect(result.reports.length).toBeGreaterThanOrEqual(2)
    expect(findLeases(roots.registryRoot)).toEqual([])
    const dirs = existsSync(roots.registryRoot) ? readdirSync(roots.registryRoot) : []
    expect(dirs).toEqual([])
  }, laneBudget(60_000))
})
