/**
 * Run-owned Web Host lifecycle tests.
 *
 * Each case walks a Runner child that owns a fake Host through context.startHost
 * and context.shutdown. The fixture only spawns its own short-lived child
 * process: no real DSH Host is booted, and no unrelated process is observed or
 * signalled. The cases pin the pre-spawn run context, the immediate ChildProcess
 * registration, the interrupt-safe ready wait, the always-released ready timer,
 * and the process/port/temporary-state confirmation on every failure.
 *
 * @module tests/unit/e2e-host-lifecycle
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { CleanupOutcome, createRunContext, freeTcpPort, isPidAlive } from '../../scripts/e2e/browser.mjs'
import { createFakeInspector } from '../fixtures/e2e-chrome/fake-process-inspector.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const FAKE_HOST = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'fake-host.mjs')
const HOST_RUNNER = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'host-runner-child.mjs')

const children: ChildProcess[] = []
const directories: string[] = []
const foreignPids: number[] = []

afterEach(() => {
  for (const pid of foreignPids.splice(0)) {
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
  for (const child of children.splice(0)) {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    } catch { /* already gone */ }
  }
  for (const dir of directories.splice(0)) {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
  }
})

/** One isolated state/registry root pair for a runner fixture. */
function makeRoots() {
  const dir = mkdtempSync(join(tmpdir(), 'wp07-host-'))
  directories.push(dir)
  return {
    dir,
    registryRoot: join(dir, 'registry'),
    stateDir: join(dir, 'state'),
    tempDir: join(dir, 'runner-temp'),
    hostStateDir: join(dir, 'host-state'),
  }
}

/** Spawn one runner fixture and track it for teardown. */
function spawnRunner(roots: any, mode: string, extraEnv: Record<string, string> = {}) {
  const child = spawn(process.execPath, [HOST_RUNNER], {
    cwd: REPO,
    env: {
      ...process.env,
      FAKE_HOST_SCRIPT: FAKE_HOST,
      HOST_RUNNER_MODE: mode,
      HOST_RUNNER_STATE_DIR: roots.stateDir,
      HOST_RUNNER_TEMP_DIR: roots.tempDir,
      FAKE_HOST_STATE_DIR: roots.hostStateDir,
      FUSION_E2E_REGISTRY_ROOT: roots.registryRoot,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.push(child)
  return child
}

/** Collect a child's stdout and stderr into one string. */
function collect(child: ChildProcess) {
  const state = { stdout: '', stderr: '' }
  child.stdout?.on('data', chunk => { state.stdout += String(chunk) })
  child.stderr?.on('data', chunk => { state.stderr += String(chunk) })
  return state
}

/** Wait for one marker line and return the parsed JSON payload after it. */
function waitForMarker(child: ChildProcess, state: any, marker: string, timeoutMs = 15000) {
  return new Promise<any>((resolveMarker, rejectMarker) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const index = state.stdout.indexOf(marker + ' ')
      if (index >= 0) {
        clearInterval(timer)
        clearTimeout(deadline)
        const line = state.stdout.slice(index).split('\n')[0]
        resolveMarker(JSON.parse(line.slice(line.indexOf(marker + ' ') + marker.length + 1)))
        return
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        clearTimeout(deadline)
        rejectMarker(new Error('timed out waiting for ' + marker + ' in: ' + state.stdout.slice(-2000) + state.stderr.slice(-2000)))
      }
    }, 25)
    const deadline = setTimeout(() => {
      clearInterval(timer)
      rejectMarker(new Error('timed out waiting for ' + marker + ' in: ' + state.stdout.slice(-2000) + state.stderr.slice(-2000)))
    }, timeoutMs + 1000)
  })
}

/** Wait for one child to exit and return its code/signal. */
function waitExit(child: ChildProcess, timeoutMs = 20000) {
  return new Promise<{ code: number | null, signal: string | null }>((resolveExit, rejectExit) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolveExit({ code: child.exitCode, signal: child.signalCode })
      return
    }
    const timer = setTimeout(() => rejectExit(new Error('timed out waiting for the runner fixture to exit')), timeoutMs)
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolveExit({ code, signal })
    })
  })
}

/** Read the fake Host state file, waiting until it exists. */
async function waitForHostState(roots: any, timeoutMs = 10000) {
  const file = join(roots.hostStateDir, 'host.json')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      try {
        return JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        // The state file may be mid-write; retry.
      }
    }
    await new Promise(resolveSleep => setTimeout(resolveSleep, 25))
  }
  throw new Error('timed out waiting for the fake host state file')
}

/** Wait until one pid is gone. */
async function waitForPidGone(pid: number, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true
    await new Promise(resolveSleep => setTimeout(resolveSleep, 25))
  }
  return !isPidAlive(pid)
}

/** Render one release report as bounded failure evidence. */
function reportEvidence(report: any) {
  return 'release report: ' + JSON.stringify(report)
}

/** Probe whether one loopback port currently refuses connections. */
async function portReleased(port: number) {
  const { isPortListening } = await import('../../scripts/e2e/browser.mjs')
  return !await isPortListening(port, 200)
}

function expectTerminateExit(exit: { code: number | null; signal: string | null }, posixCode: number) {
  if (process.platform === 'win32') expect(exit.code).toBeNull()
  else expect(exit.code).toBe(posixCode)
}

/** Windows may release the final file handle shortly after process exit. */
async function waitForPathRemoved(path: string, timeoutMs = process.platform === 'win32' ? 2000 : 0) {
  const deadline = Date.now() + timeoutMs
  while (true) {
    if (!existsSync(path)) return true
    if (Date.now() >= deadline) return false
    await new Promise(resolveSleep => setTimeout(resolveSleep, 25))
  }
}

describe('run-owned Host lifecycle', () => {
  it.skipIf(process.platform === 'win32')('H01 registers the Host before readiness and releases it on SIGTERM', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'ready-hang')
    const state = collect(child)
    const ready = await waitForMarker(child, state, 'HOST-RUNNER-READY')
    const hostState = await waitForHostState(roots)
    expect(hostState.ready).toBe(true)
    expect(hostState.pid).toBe(ready.pid)
    child.kill('SIGTERM')
    const exit = await waitExit(child)
    expectTerminateExit(exit, 143)
    expect(await waitForPidGone(ready.pid)).toBe(true)
    expect(await portReleased(ready.port)).toBe(true)
    expect(await waitForPathRemoved(ready.tempDir)).toBe(true)
    expect(await waitForPathRemoved(ready.runDir)).toBe(true)
    expect(existsSync(roots.registryRoot) ? readdirSync(roots.registryRoot).filter(entry => entry.startsWith('run-')) : []).toEqual([])
  }, 30000)

  it('H02 a Host that never prints ready fails loudly and releases the process, port and temporary state', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'never-ready', { HOST_RUNNER_TIMEOUT_MS: '500' })
    const state = collect(child)
    const started = Date.now()
    const failure = await waitForMarker(child, state, 'HOST-RUNNER-FAILURE')
    const elapsed = Date.now() - started
    expect(failure.message).toContain('did not print a tokenized URL within')
    expect(failure.outcome, reportEvidence(failure.report)).toBe('VERIFIED_CLEAN')
    expect(failure.report.processExited).toBe(true)
    expect(failure.report.portReleased).toBe(true)
    const shutdown = await waitForMarker(child, state, 'HOST-RUNNER-SHUTDOWN')
    expect(shutdown.ok).toBe(true)
    const exit = await waitExit(child)
    expect(exit.code).toBe(1)
    expect(elapsed).toBeLessThan(10000)
    expect(await waitForPathRemoved(failure.tempDir)).toBe(true)
    expect(await waitForPathRemoved(failure.runDir)).toBe(true)
    expect(existsSync(roots.registryRoot) ? readdirSync(roots.registryRoot).filter(entry => entry.startsWith('run-')) : []).toEqual([])
  }, 30000)

  it('H03 a Host that exits before ready reports the exit instead of a timeout', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'exit-early', { HOST_RUNNER_TIMEOUT_MS: '10000' })
    const state = collect(child)
    const failure = await waitForMarker(child, state, 'HOST-RUNNER-FAILURE')
    expect(failure.message).toContain('exited before printing its tokenized URL')
    expect(failure.message).toContain('code=3')
    expect(failure.outcome, reportEvidence(failure.report)).toBe('VERIFIED_CLEAN')
    const exit = await waitExit(child)
    expect(exit.code).toBe(1)
    expect(await waitForPathRemoved(failure.tempDir)).toBe(true)
  }, 30000)

  it.skipIf(process.platform === 'win32')('H04 SIGTERM before ready releases the Host, the port and the temporary state', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'never-ready', { HOST_RUNNER_TIMEOUT_MS: '60000' })
    const state = collect(child)
    const wait = await waitForMarker(child, state, 'HOST-RUNNER-WAIT')
    const hostState = await waitForHostState(roots)
    expect(hostState.ready).toBe(false)
    child.kill('SIGTERM')
    const exit = await waitExit(child)
    expectTerminateExit(exit, 143)
    expect(await waitForPidGone(hostState.pid)).toBe(true)
    expect(await portReleased(wait.port)).toBe(true)
    expect(await waitForPathRemoved(wait.tempDir)).toBe(true)
    expect(await waitForPathRemoved(wait.runDir)).toBe(true)
  }, 30000)

  it.skipIf(process.platform === 'win32')('H05 SIGINT before ready releases the Host, the port and the temporary state', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'never-ready', { HOST_RUNNER_TIMEOUT_MS: '60000' })
    const state = collect(child)
    const wait = await waitForMarker(child, state, 'HOST-RUNNER-WAIT')
    const hostState = await waitForHostState(roots)
    child.kill('SIGINT')
    const exit = await waitExit(child)
    expectTerminateExit(exit, 130)
    expect(await waitForPidGone(hostState.pid)).toBe(true)
    expect(await portReleased(wait.port)).toBe(true)
    expect(await waitForPathRemoved(wait.tempDir)).toBe(true)
    expect(await waitForPathRemoved(wait.runDir)).toBe(true)
  }, 30000)

  it('H06 the ready timeout timer is released when the Host becomes ready first', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'ready-stop', { HOST_RUNNER_TIMEOUT_MS: '2500' })
    const state = collect(child)
    const started = Date.now()
    const ready = await waitForMarker(child, state, 'HOST-RUNNER-READY')
    expect(ready.url).toContain('token=')
    const stopped = await waitForMarker(child, state, 'HOST-RUNNER-STOPPED')
    expect(stopped.ok).toBe(true)
    expect(stopped.portReleased).toBe(true)
    const shutdown = await waitForMarker(child, state, 'HOST-RUNNER-SHUTDOWN')
    expect(shutdown.ok).toBe(true)
    const exit = await waitExit(child)
    const elapsed = Date.now() - started
    expect(exit.code).toBe(0)
    // A leaked ready timer would keep the fixture alive for the full 2500ms.
    expect(elapsed).toBeLessThan(2000)
    expect(state.stdout).not.toContain('did not print a tokenized URL')
    expect(await waitForPathRemoved(ready.tempDir)).toBe(true)
  }, 30000)

  it('H07 a ready URL arriving after the timeout is a timeout, never a ready', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'ready', {
      HOST_RUNNER_TIMEOUT_MS: '300',
      FAKE_HOST_MODE: 'ready-late',
      FAKE_HOST_DELAY_MS: '900',
    })
    const state = collect(child)
    const failure = await waitForMarker(child, state, 'HOST-RUNNER-FAILURE')
    expect(failure.message).toContain('did not print a tokenized URL within')
    expect(failure.report.outcome, reportEvidence(failure.report)).toBe('VERIFIED_CLEAN')
    const exit = await waitExit(child)
    expect(exit.code).toBe(1)
    expect(state.stdout).not.toContain('HOST-RUNNER-READY')
    expect(await waitForPathRemoved(failure.tempDir), reportEvidence(failure.report)).toBe(true)
  }, 30000)

  it('H08 a failure before the browser starts still releases the Host and the temporary state', async () => {
    const roots = makeRoots()
    const child = spawnRunner(roots, 'stage-fail')
    const state = collect(child)
    const ready = await waitForMarker(child, state, 'HOST-RUNNER-READY')
    const stageFailure = await waitForMarker(child, state, 'HOST-RUNNER-STAGE-FAILURE')
    expect(stageFailure.message).toContain('could not be spawned')
    const shutdown = await waitForMarker(child, state, 'HOST-RUNNER-SHUTDOWN')
    expect(shutdown.ok).toBe(true)
    const exit = await waitExit(child)
    expect(exit.code).toBe(1)
    expect(await waitForPidGone(ready.pid)).toBe(true)
    expect(await portReleased(ready.port)).toBe(true)
    expect(await waitForPathRemoved(ready.tempDir)).toBe(true)
    expect(await waitForPathRemoved(ready.runDir)).toBe(true)
  }, 40000)

  it('H09 a pre-existing Host belonging to another run is never touched', async () => {
    const roots = makeRoots()
    const preexisting = spawn(process.execPath, [FAKE_HOST, '--port=0'], {
      cwd: REPO,
      env: { ...process.env, FAKE_HOST_MODE: 'ready', FAKE_HOST_STATE_DIR: join(roots.dir, 'preexisting-state') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.push(preexisting)
    const preexistingState = await waitForHostState({ hostStateDir: join(roots.dir, 'preexisting-state') })
    foreignPids.push(preexistingState.pid)
    const child = spawnRunner(roots, 'never-ready', { HOST_RUNNER_TIMEOUT_MS: '400' })
    const state = collect(child)
    await waitForMarker(child, state, 'HOST-RUNNER-FAILURE')
    const exit = await waitExit(child)
    expect(exit.code).toBe(1)
    expect(isPidAlive(preexistingState.pid)).toBe(true)
    expect(await portReleased(preexistingState.port)).toBe(false)
    try { process.kill(preexistingState.pid, 'SIGTERM') } catch { /* already gone */ }
    await waitForPidGone(preexistingState.pid)
  }, 30000)

  it('H10 an unrecognized port listener makes the release unverified and keeps material for retry', async () => {
    const roots = makeRoots()
    const tempDir = join(roots.tempDir, 'host-temp')
    mkdirSync(tempDir, { recursive: true })
    writeFileSync(join(tempDir, 'marker.txt'), 'temporary state\n')
    const fake = createFakeInspector()
    const context = createRunContext({
      label: 'host-listener-test',
      registryRoot: roots.registryRoot,
      processInspector: fake.inspector,
    })
    try {
      const port = await freeTcpPort()
      const host = await context.startHost({
        label: 'fake-host',
        port,
        command: process.execPath,
        args: [FAKE_HOST, '--port=' + String(port)],
        env: { ...process.env, FAKE_HOST_MODE: 'ready', FAKE_HOST_STATE_DIR: roots.hostStateDir },
        readyTimeoutMs: 10000,
        cleanupPaths: [tempDir],
      })
      // A listener nobody owns holds the recorded port: the joint release
      // proof fails, nothing is signalled, and every temporary path stays.
      fake.setListener(port, [999999])
      const first = await context.stopHost(host, { cleanupPaths: [tempDir] })
      expect(first.outcome).toBe(CleanupOutcome.RESIDUAL)
      expect(first.ok).toBe(false)
      expect(first.processExited).toBe(true)
      expect(first.portReleased).toBe(false)
      expect(first.errors.join(' ')).toContain('999999')
      expect(first.removedPaths).toEqual([])
      expect(existsSync(tempDir)).toBe(true)
      // The caller may retry against the same registered Host: each retry is a
      // fresh release attempt, not a stale report.
      const retry = await context.stopHost(host, { cleanupPaths: [tempDir] })
      expect(retry).not.toBe(first)
      expect(retry.outcome).toBe(CleanupOutcome.RESIDUAL)
      expect(existsSync(tempDir)).toBe(true)
      // Once the port is provably empty the retry finishes the release.
      fake.setListener(port, [])
      const second = await context.stopHost(host, { cleanupPaths: [tempDir] })
      expect(second.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
      expect(second.ok).toBe(true)
      expect(second.portReleased).toBe(true)
      expect(second.removedPaths).toEqual([tempDir])
      expect(existsSync(tempDir)).toBe(false)
      // A further call is idempotent through the terminal report.
      const third = await context.stopHost(host)
      expect(third).toBe(second)
      const shutdown = await context.shutdown()
      expect(shutdown.ok).toBe(true)
    } finally {
      if (!context.closed) await context.shutdown()
    }
  }, 30000)

  it('H11 a normal stop preserves the DSH Home for restart and evidence; only an explicit registered subset is terminal', async () => {
    const roots = makeRoots()
    const homeDir = join(roots.tempDir, 'dsh-home')
    mkdirSync(homeDir, { recursive: true })
    writeFileSync(join(homeDir, 'marker.txt'), 'durable evidence\n')
    const fake = createFakeInspector()
    const context = createRunContext({
      label: 'host-home-retention-test',
      registryRoot: roots.registryRoot,
      processInspector: fake.inspector,
    })
    try {
      const port = await freeTcpPort()
      const host = await context.startHost({
        label: 'fake-host',
        port,
        command: process.execPath,
        args: [FAKE_HOST, '--port=' + String(port)],
        env: { ...process.env, FAKE_HOST_MODE: 'ready', FAKE_HOST_STATE_DIR: roots.hostStateDir },
        readyTimeoutMs: 10000,
        cleanupPaths: [homeDir],
      })
      // A normal stop is a mid-scenario restart/evidence operation: the process
      // and port are provably released, yet nothing registered is removed —
      // VERIFIED_CLEAN here means process+port only, never "the Home is gone".
      const first = await context.stopHost(host)
      expect(first.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
      expect(first.ok).toBe(true)
      expect(first.processExited).toBe(true)
      expect(first.portReleased).toBe(true)
      expect(first.removedPaths).toEqual([])
      expect(existsSync(join(homeDir, 'marker.txt'))).toBe(true)
      // A repeated normal stop is idempotent through the same terminal report
      // and still removes nothing.
      const second = await context.stopHost(host)
      expect(second).toBe(first)
      expect(second.removedPaths).toEqual([])
      expect(existsSync(join(homeDir, 'marker.txt'))).toBe(true)
      // The retained Home serves a real restart on the same evidence.
      const port2 = await freeTcpPort()
      const restarted = await context.startHost({
        label: 'fake-host-restarted',
        port: port2,
        command: process.execPath,
        args: [FAKE_HOST, '--port=' + String(port2)],
        env: { ...process.env, FAKE_HOST_MODE: 'ready', FAKE_HOST_STATE_DIR: join(roots.dir, 'host-state-2') },
        readyTimeoutMs: 10000,
        cleanupPaths: [homeDir],
      })
      expect(restarted.url.length).toBeGreaterThan(0)
      expect(readFileSync(join(homeDir, 'marker.txt'), 'utf8')).toBe('durable evidence\n')
      // Only an explicit registered subset is terminal: the first stop of the
      // restarted Host carries it and removes exactly that subset.
      const restartedStop = await context.stopHost(restarted, { cleanupPaths: [homeDir] })
      expect(restartedStop.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
      expect(restartedStop.ok).toBe(true)
      expect(restartedStop.removedPaths).toEqual([homeDir])
      expect(existsSync(homeDir)).toBe(false)
      const shutdown = await context.shutdown()
      expect(shutdown.ok).toBe(true)
    } finally {
      if (!context.closed) await context.shutdown()
    }
  }, 30000)
})
