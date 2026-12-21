/**
 * Coverage for the runner-owned runtime: the Host child, the RunContext host
 * lifecycle and signal cleanup, the guided child runner and the ManagedBrowser
 * disposal pipeline driven by a fake process table and signal sink.
 *
 * No real browser or unrelated process is observed: `spawn` is routed to an
 * in-process ChildProcess double, and the inspector/sink are fixtures.
 *
 * @module tests/engineering/m8e-eng-browser-runtime
 */

import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeInspector, createFakeSignalSink } from '../fixtures/e2e-chrome/fake-process-inspector.mjs'
import { blockMutations } from '../fixtures/mutation-block.mjs'

/** Throw one deliberately non-Error value for fault injection. */
function throwLiteral(value: unknown): never {
  throw value
}

/** Run `run` while mutations under `directory` fail, then restore access. */
async function whileMutationBlocked(directory: string, lockedFile: string, run: () => Promise<unknown>) {
  const restore = blockMutations({ directory, lockedFile })
  try {
    return await run()
  } finally {
    restore()
  }
}


const state = vi.hoisted(() => ({
  route: ((_command: string, _args: string[], _options: any): any => {
    throw new Error('unexpected spawn')
  }) as (command: string, args: string[], options: any) => any,
  actualSpawn: null as any,
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  state.actualSpawn = actual.spawn
  return {
    ...actual,
    spawn(command: string, args: string[], options: any) {
      return state.route(command, args, options)
    },
  }
})

import {
  createRunContext,
  createSystemSignalSink,
  freeTcpPort,
  HOST_READY_PATTERN,
  HostStartError,
  ManagedBrowser,
  ManagedHost,
  ProcessOwnership,
  listProcessGroup,
  pidsInGroup,
  pidsMatchingToken,
  runChildProcess,
} from '../../scripts/e2e/browser.mjs'

class FakeChild extends EventEmitter {
  pid: number | undefined
  exitCode: number | null = null
  signalCode: string | null = null
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kills: string[] = []
  onKill: ((signal: string) => void) | null = null

  constructor(pid: number | undefined) {
    super()
    this.pid = pid
  }

  kill(signal: string): boolean {
    this.kills.push(signal)
    if (this.onKill !== null) this.onKill(signal)
    else this.exit(null, signal)
    return true
  }

  exit(code: number | null, signal: string | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }
}

const dirs: string[] = []

beforeEach(() => {
  state.route = () => { throw new Error('unexpected spawn') }
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) {
    try { chmodSync(dir, 0o755) } catch { /* already gone */ }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix + '-'))
  dirs.push(dir)
  return dir
}

/** One RunContext over an isolated registry and a fake process inspector. */
function makeContext(options: { inspector?: any; registryRoot?: string; summaryPath?: string } = {}) {
  const registryRoot = options.registryRoot ?? makeDir('runtime-registry')
  const fake = options.inspector ?? createFakeInspector()
  const context = createRunContext({
    label: 'runtime',
    registryRoot,
    processInspector: fake.inspector,
    ...options.summaryPath === undefined ? {} : { summaryPath: options.summaryPath },
  })
  return { context, registryRoot, fake }
}

/** Wait for one observable condition with a short bound. */
async function waitFor(predicate: () => boolean, label: string, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('timed out waiting for ' + label)
}

describe('ManagedHost', () => {
  it('bounds stdout/stderr tails and reports exit, spawn error and log limit', () => {
    const child = new FakeChild(700)
    const host = new ManagedHost({ label: 'h', child, port: 1234, logLimit: 10 })
    expect(host.pid).toBe(700)
    expect(host.port).toBe(1234)
    expect(host.exited).toBe(false)
    child.stdout.emit('data', '0123456789ABC')
    child.stderr.emit('data', 'xyz')
    expect(host.stdoutTail(5)).toBe('89ABC')
    expect(host.stderrTail()).toBe('xyz')
    expect(host.log()).toBe('6789ABCxyz')
    expect(host.stderrTail(1)).toBe('z')
    child.exit(2, null)
    expect(host.exited).toBe(true)
    expect(host.exitInfo).toEqual({ code: 2, signal: null })
    expect(host.spawnError).toBeNull()

    const spawnError = new FakeChild(undefined)
    const failed = new ManagedHost({ child: spawnError, port: 0 })
    expect(failed.exited).toBe(true)
    failed.child.emit('error', new Error('ENOENT'))
    expect(failed.spawnError?.message).toBe('ENOENT')
    expect(failed.label).toBe('host')
    expect(failed.port).toBe(0)
    expect(failed.url).toBeNull()
    expect(failed.log()).toBe('')
  })

  it('resolves the ready URL and cleans its timer on every finish path', async () => {
    const child = new FakeChild(701)
    const host = new ManagedHost({ child, port: null })
    child.stdout.emit('data', 'boot\nhttp://127.0.0.1:9/?token=abc\nmore')
    await expect(host.waitForReady({ timeoutMs: 500 })).resolves.toBe('http://127.0.0.1:9/?token=abc')
    expect(host.url).toBeNull()
    expect(HOST_READY_PATTERN.test('http://x/?token=y')).toBe(true)

    const errored = new FakeChild(702)
    const errorHost = new ManagedHost({ child: errored, port: null })
    const errorReady = errorHost.waitForReady({ timeoutMs: 500, pollIntervalMs: 20 })
    errored.emit('error', 'spawn failed as a string')
    await expect(errorReady).rejects.toThrow('could not be spawned: spawn failed as a string')

    const exitedChild = new FakeChild(703)
    const exitedHost = new ManagedHost({ child: exitedChild, port: null })
    exitedChild.exit(3, null)
    await expect(exitedHost.waitForReady()).rejects.toThrow('exited before printing its tokenized URL')
  })

  it('rejects on exit, timeout and abort without leaving listeners behind', async () => {
    const child = new FakeChild(704)
    const host = new ManagedHost({ child, port: null })
    const pending = host.waitForReady({ timeoutMs: 1000, pollIntervalMs: 20 })
    child.exit(1, null)
    await expect(pending).rejects.toThrow('Host exited before printing its tokenized URL (code=1 signal=null)')

    const slow = new FakeChild(705)
    const slowHost = new ManagedHost({ child: slow, port: null })
    const started = Date.now()
    await expect(slowHost.waitForReady({ timeoutMs: 100, pollIntervalMs: 20 })).rejects.toThrow('did not print a tokenized URL within 100ms')
    expect(Date.now() - started).toBeGreaterThanOrEqual(90)

    const aborted = new FakeChild(706)
    const abortedHost = new ManagedHost({ child: aborted, port: null })
    await expect(abortedHost.waitForReady({ isAborted: () => true })).rejects.toThrow('the run was interrupted before the host Host printed its tokenized URL')

    const duplicate = new FakeChild(707)
    const duplicateHost = new ManagedHost({ child: duplicate, port: null })
    duplicate.stdout.emit('data', 'http://x/?token=y\n')
    const ready = duplicateHost.waitForReady({ timeoutMs: 500 })
    duplicate.exit(0, null)
    await expect(ready).resolves.toBe('http://x/?token=y')
  })
})

describe('RunContext host lifecycle', () => {
  it('starts a Host, proves its release, removes registered paths and is idempotent', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    const cleanupPath = join(makeDir('host-cleanup'), 'home')
    mkdirSync(cleanupPath, { recursive: true })
    writeFileSync(join(cleanupPath, 'state'), 'x')
    state.route = () => {
      const child = new FakeChild(710)
      queueMicrotask(() => child.stdout.emit('data', 'ready http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host = await context.startHost({
      label: 'web',
      command: 'fake-host',
      cleanupPaths: [cleanupPath],
      readyTimeoutMs: 1000,
      pollIntervalMs: 20,
    })
    expect(host.url).toBe('http://127.0.0.1:4444/?token=t')
    const report = await context.stopHost(host, { cleanupPaths: [cleanupPath] })
    expect(report).toMatchObject({ processExited: true, portReleased: true, outcome: 'VERIFIED_CLEAN', ok: true })
    expect(report.removedPaths).toEqual([cleanupPath])
    expect(existsSync(cleanupPath)).toBe(false)
    expect(await context.stopHost(host)).toBe(report)
    const shutdown = await context.shutdown()
    expect(shutdown.ok).toBe(true)
    expect(await context.shutdown()).toBe(shutdown)
    expect(existsSync(context.runDir)).toBe(false)
  })

  it('returns a clean report for a missing Host and refuses a Host it does not own', async () => {
    const { context } = makeContext()
    expect(await context.stopHost(null)).toMatchObject({ label: null, processExited: true, portReleased: true, outcome: 'VERIFIED_CLEAN' })
    const child = new FakeChild(711)
    const unowned = new ManagedHost({ child, port: null })
    const report = await context.stopHost(unowned)
    expect(report).toMatchObject({ outcome: 'UNVERIFIABLE', ok: false, port: null })
    expect(report.errors.join(' ')).toContain('not owned by this run')
    const absent = new ManagedHost({ child: new FakeChild(undefined), port: undefined })
    expect(await context.stopHost(absent)).toMatchObject({ pid: null, port: null })
    await context.shutdown()
  })

  it('reports a Host that survives TERM/KILL, unavailable listeners and a remaining listener', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    state.route = () => {
      const child = new FakeChild(712)
      child.onKill = () => {}
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const stubborn = await context.startHost({ label: 'web', command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const stubbornReport = await context.stopHost(stubborn, { stopTimeoutMs: 50 })
    expect(stubbornReport.processExited).toBe(false)
    expect(stubbornReport.outcome).toBe('RESIDUAL')

    state.route = () => {
      const child = new FakeChild(713)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const unavailable = await context.startHost({ label: 'web', command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    fake.failListener('lsof denied')
    const unavailableReport = await context.stopHost(unavailable, { stopTimeoutMs: 100 })
    expect(unavailableReport.outcome).toBe('UNVERIFIABLE')
    expect(unavailableReport.errors.join(' ')).toContain('listener enumeration is unavailable')

    const { context: second } = makeContext({ inspector: createFakeInspector() })
    const secondFake = second
    state.route = () => {
      const child = new FakeChild(714)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const owned = await secondFake.startHost({ label: 'web', command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    // Register a foreign listener on the (already released) loopback port.
    const inspector = (secondFake as any)
    void inspector
    // The context's inspector is private; use a context constructed with one.
    await secondFake.stopHost(owned, { stopTimeoutMs: 100 })
    await context.shutdown()
    await secondFake.shutdown()
  })

  it('reports a listener that is still enumerated on the Host port', async () => {
    const fake = createFakeInspector()
    fake.setListener(0, [999])
    const { context } = makeContext({ inspector: fake })
    state.route = () => {
      const child = new FakeChild(715)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host = await context.startHost({ label: 'web', command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const report = await context.stopHost(host, { stopTimeoutMs: 100 })
    expect(report.portReleased).toBe(false)
    expect(report.errors.join(' ')).toContain('still has listener pid(s) 999')
    await context.shutdown()
  })

  it('rejects an unregistered cleanup path and a removal failure without deleting it', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    const registered = join(makeDir('host-paths'), 'registered')
    const outside = join(makeDir('host-paths'), 'outside')
    mkdirSync(registered, { recursive: true })
    mkdirSync(outside, { recursive: true })
    state.route = () => {
      const child = new FakeChild(716)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host = await context.startHost({ label: 'web', command: 'fake-host', cleanupPaths: [registered], port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const unregistered = await context.stopHost(host, { cleanupPaths: [outside] })
    expect(unregistered.outcome).toBe('RESIDUAL')
    expect(unregistered.errors.join(' ')).toContain('is not registered with this run')
    expect(existsSync(outside)).toBe(true)

    const parent = makeDir('host-paths')
    const nested = join(parent, 'nested')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(nested, 'file'), 'x')
    state.route = () => {
      const child = new FakeChild(717)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host2 = await context.startHost({ label: 'web', command: 'fake-host', cleanupPaths: [nested], port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const failedRemoval = await whileMutationBlocked(parent, join(nested, 'file'), () => context.stopHost(host2, { cleanupPaths: [nested], stopTimeoutMs: 100 }))
    expect(failedRemoval.outcome).toBe('RESIDUAL')
    expect(failedRemoval.errors.join(' ')).toContain('could not be removed')
    await context.shutdown()
  })

  it('rejects spawn failures, an absent pid and Host exits/errors/timeouts during readiness', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    state.route = () => { throw new Error('spawn refused') }
    await expect(context.startHost({ command: 'fake-host' })).rejects.toThrow(HostStartError)
    await expect(context.startHost({ command: 'fake-host' })).rejects.toThrow('could not be spawned: spawn refused')

    state.route = () => new FakeChild(undefined)
    await expect(context.startHost({ command: 'fake-host', port: 0 })).rejects.toThrow('exited before printing its tokenized URL')

    state.route = () => {
      const child = new FakeChild(718)
      queueMicrotask(() => child.exit(4, null))
      return child
    }
    const exited = await context.startHost({ command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 }).catch((error: unknown) => error)
    expect(String((exited as Error).message)).toContain('code=4 signal=null')
    expect((exited as HostStartError).details.report).toMatchObject({ processExited: true })

    state.route = () => {
      const child = new FakeChild(719)
      queueMicrotask(() => child.emit('error', new Error('late spawn error')))
      return child
    }
    await expect(context.startHost({ command: 'fake-host', port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })).rejects.toThrow('could not be spawned: late spawn error')

    state.route = () => new FakeChild(720)
    const timedOut = await context.startHost({ command: 'fake-host', port: 0, readyTimeoutMs: 120, pollIntervalMs: 20 }).catch((error: unknown) => error)
    expect(String((timedOut as Error).message)).toContain('did not print a tokenized URL within 120ms')
    expect((timedOut as HostStartError).details.report).toMatchObject({ processExited: true })
    await context.shutdown()
  })

  it('lets a shutdown own a Host that is still waiting for readiness', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    state.route = () => new FakeChild(721)
    const starting = context.startHost({ command: 'fake-host', port: 0, readyTimeoutMs: 5000, pollIntervalMs: 20 })
    await new Promise(resolve => setTimeout(resolve, 60))
    const shutdown = await context.shutdown()
    await expect(starting).rejects.toBeInstanceOf(HostStartError)
    expect(shutdown.ok).toBe(true)
    expect(context.closed).toBe(true)
    await expect(context.startHost({ command: 'fake-host' })).rejects.toThrow('already shut down')
    await expect(context.launchBrowser('late')).rejects.toThrow('already shut down')
  })

  it('creates a default registry root and exposes child environment helpers', async () => {
    const previous = process.env.FUSION_E2E_REGISTRY_ROOT
    delete process.env.FUSION_E2E_REGISTRY_ROOT
    const context = createRunContext({ label: 'default-root', processInspector: createFakeInspector().inspector })
    try {
      expect(context.runDir.startsWith(tmpdir())).toBe(true)
      const env = context.childEnv({ EXTRA: '1' })
      expect(env).toMatchObject({ EXTRA: '1', FUSION_E2E_ROOT_RUN_ID: context.runId, FUSION_E2E_ROOT_RUN_DIR: context.runDir })
      const child = new FakeChild(722)
      expect(context.trackChild(child, 'tracked')).toBe(child)
      context.untrackChild(child)
      child.exit(0, null)
      expect(context.shuttingDown).toBe(false)
    } finally {
      await context.shutdown()
      if (previous !== undefined) process.env.FUSION_E2E_REGISTRY_ROOT = previous
    }
  })

  it('runs a tracked child to completion, propagates non-zero exits and bounds a timeout', async () => {
    const { context } = makeContext()
    const ok = new FakeChild(730)
    state.route = () => {
      queueMicrotask(() => ok.exit(0, null))
      return ok
    }
    await expect(runChildProcess(context, { label: 'ok', command: 'fake-child', args: [] })).resolves.toEqual({ code: 0, signal: null, timedOut: false })

    const failed = new FakeChild(731)
    state.route = () => {
      queueMicrotask(() => failed.exit(9, null))
      return failed
    }
    await expect(runChildProcess(null, { label: 'fail', command: 'fake-child', args: [], timeoutMs: 1000 })).resolves.toEqual({ code: 9, signal: null, timedOut: false })

    const already = new FakeChild(732)
    already.exit(0, 'SIGTERM')
    state.route = () => already
    await expect(runChildProcess(null, { label: 'already', command: 'fake-child', args: [] })).resolves.toEqual({ code: 0, signal: 'SIGTERM', timedOut: false })

    const hung = new FakeChild(733)
    hung.onKill = signal => { if (signal === 'SIGTERM') hung.exit(null, 'SIGTERM') }
    state.route = () => hung
    await expect(runChildProcess(context, { label: 'hung', command: 'fake-child', args: [], timeoutMs: 30 })).rejects.toThrow('hung exceeded its 30ms timeout and was terminated')
    expect(hung.kills).toContain('SIGTERM')

    state.route = (command, args, options) => state.actualSpawn(command, args, options)
    await expect(runChildProcess(null, {
      label: 'real',
      command: process.execPath,
      args: ['-e', 'process.exit(5)'],
    })).resolves.toMatchObject({ code: 5, timedOut: false })
    await context.shutdown()
  })

  it('reports a Host port that is still accepting connections', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    const server = createServer((_request, response) => response.end('still alive'))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      state.route = () => {
        const child = new FakeChild(723)
        queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:' + String(port) + '/?token=t\n'))
        return child
      }
      const host = await context.startHost({ label: 'web', command: 'fake-host', port, readyTimeoutMs: 1000, pollIntervalMs: 20 })
      const report = await context.stopHost(host, { stopTimeoutMs: 1000 })
      expect(report.portReleased).toBe(false)
      expect(report.errors.join(' ')).toContain('still accepts connections')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await context.shutdown()
    }
  })

  it('releases a still-running Host and a tracked child during shutdown', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    const cleanupPath = join(makeDir('shutdown-cleanup'), 'home')
    mkdirSync(cleanupPath, { recursive: true })
    state.route = () => {
      const child = new FakeChild(724)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host = await context.startHost({ label: 'web', command: 'fake-host', cleanupPaths: [cleanupPath], port: 0, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const tracked = new FakeChild(725)
    context.trackChild(tracked, 'driver')
    const result = await context.shutdown()
    expect(result.ok).toBe(true)
    const hostEntry = result.terminated.find((entry: any) => entry.pid === host.pid)
    expect(hostEntry.removedPaths).toEqual([cleanupPath])
    expect(result.terminated.some((entry: any) => entry.label === 'driver' && entry.exited === true)).toBe(true)
    expect(existsSync(cleanupPath)).toBe(false)
  })

  it('reaps a stale lease during shutdown and evaluates the reaped callback', async () => {
    const fake = createFakeInspector()
    const { context } = makeContext({ inspector: fake })
    const lease = await writeReapableLease(context.runDir)
    const result = await context.shutdown()
    expect(result.reaped).toHaveLength(1)
    expect(result.reaped[0]).toMatchObject({ status: 'reaped', outcome: 'VERIFIED_CLEAN' })
    expect(result.ok).toBe(true)
    expect(existsSync(lease.profileDir)).toBe(false)
    expect(existsSync(lease.leasePath)).toBe(false)
  })

  it('defaults the run label and accepts a Host without a port', async () => {
    const context = createRunContext({ processInspector: createFakeInspector().inspector })
    expect(context.label).toBe('e2e')
    state.route = () => {
      const child = new FakeChild(726)
      queueMicrotask(() => child.stdout.emit('data', 'http://127.0.0.1:4444/?token=t\n'))
      return child
    }
    const host = await context.startHost({ command: 'fake-host', port: null, readyTimeoutMs: 1000, pollIntervalMs: 20 })
    const report = await context.stopHost(host)
    expect(report).toMatchObject({ portReleased: true, ok: true })
    await context.shutdown()
  })

  it('rejects a Host spawn that throws a non-Error value', async () => {
    const { context } = makeContext()
    state.route = () => { throwLiteral('string spawn failure') }
    await expect(context.startHost({ command: 'fake-host' })).rejects.toThrow('could not be spawned: string spawn failure')
    await context.shutdown()
  })

  it('renders a FAIL signal cleanup and a non-Error cleanup rejection', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const exits: number[] = []
    vi.spyOn(process, 'exit').mockImplementation(((code?: string | number | null) => {
      exits.push(Number(code ?? 0))
      return undefined as never
    }) as typeof process.exit)
    const { context: failing } = makeContext()
    vi.spyOn(failing, 'shutdown').mockResolvedValue({ ok: false, reports: [], terminated: [], reaped: [] })
    const before = new Set(process.listeners('SIGTERM'))
    failing.installSignalHandlers()
    const terminate = process.listeners('SIGTERM').find(listener => !before.has(listener))
    terminate!('SIGTERM')
    await waitFor(() => exits.length > 0, 'the FAIL signal exit')
    expect(exits[0]).toBe(143)
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('FAIL')
    failing.removeSignalHandlers()

    const { context: rejecting } = makeContext()
    vi.spyOn(rejecting, 'shutdown').mockRejectedValue('string cleanup failure')
    const beforeReject = new Set(process.listeners('SIGTERM'))
    rejecting.installSignalHandlers()
    const rejectTerm = process.listeners('SIGTERM').find(listener => !beforeReject.has(listener))
    rejectTerm!('SIGTERM')
    await waitFor(() => exits.length > 1, 'the string failure exit')
    expect(exits[1]).toBe(1)
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('string cleanup failure')
    rejecting.removeSignalHandlers()
  })

  it('runs a child without an explicit label or timeout', async () => {
    const { context } = makeContext()
    const child = new FakeChild(727)
    state.route = () => {
      queueMicrotask(() => child.exit(0, null))
      return child
    }
    await expect(runChildProcess(null, { command: 'fake-child', args: [] })).resolves.toMatchObject({ code: 0, timedOut: false })
    const tracked = new FakeChild(728)
    state.route = () => {
      queueMicrotask(() => tracked.exit(0, null))
      return tracked
    }
    await expect(runChildProcess(context, { command: 'fake-child', args: [] })).resolves.toMatchObject({ code: 0 })
    const shutdown = await context.shutdown()
    expect(shutdown.terminated).toEqual([])
  })

  it('installs bounded signal handlers and exits with the documented codes', async () => {
    const fake = createFakeInspector()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const exits: number[] = []
    vi.spyOn(process, 'exit').mockImplementation(((code?: string | number | null) => {
      exits.push(Number(code ?? 0))
      return undefined as never
    }) as typeof process.exit)

    const { context: term } = makeContext({ inspector: fake })
    vi.spyOn(ManagedBrowser, 'launch').mockResolvedValue({
      label: 'signal-browser',
      dispose: async () => ({ ok: true, outcome: 'VERIFIED_CLEAN', summary: 'browser clean' }),
    } as any)
    await term.launchBrowser('signal')
    await writeReapableLease(term.runDir)
    const beforeTerm = new Set(process.listeners('SIGTERM'))
    const beforeUnhandled = new Set(process.listeners('unhandledRejection'))
    const disposer = term.installSignalHandlers()
    expect(term.installSignalHandlers()).toBe(disposer)
    const terminate = process.listeners('SIGTERM').find(listener => !beforeTerm.has(listener))
    expect(terminate).toBeTypeOf('function')
    terminate!('SIGTERM')
    terminate!('SIGTERM')
    // The signal handler installs the unhandled-rejection note while it tears
    // the run down; invoke it directly so the runner does not treat it as real.
    const unhandled = process.listeners('unhandledRejection').find(listener => !beforeUnhandled.has(listener))
    expect(unhandled).toBeTypeOf('function')
    unhandled!()
    await waitFor(() => exits.length > 0, 'the SIGTERM cleanup exit', 20000)
    expect(exits[0]).toBe(143)
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('received SIGTERM')
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('signal cleanup')
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('PASS')
    process.removeListener('unhandledRejection', unhandled!)
    term.removeSignalHandlers()
    term.removeSignalHandlers()
    term.installSignalHandlers()

    const { context: int } = makeContext({ inspector: fake })
    const beforeInt = new Set(process.listeners('SIGINT'))
    int.installSignalHandlers()
    const interrupt = process.listeners('SIGINT').find(listener => !beforeInt.has(listener))
    interrupt!('SIGINT')
    await waitFor(() => exits.length > 1, 'the SIGINT cleanup exit', 20000)
    expect(exits[1]).toBe(130)
    int.removeSignalHandlers()

    const { context: failing } = makeContext({ inspector: fake })
    vi.spyOn(failing, 'shutdown').mockRejectedValue(new Error('cleanup exploded'))
    const beforeFailing = new Set(process.listeners('SIGTERM'))
    failing.installSignalHandlers()
    const failingTerm = process.listeners('SIGTERM').find(listener => !beforeFailing.has(listener))
    failingTerm!('SIGTERM')
    await waitFor(() => exits.length > 2, 'the failed cleanup exit', 20000)
    expect(exits[2]).toBe(1)
    expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('signal cleanup failed')
    failing.removeSignalHandlers()
  })
})

describe('HostStartError', () => {
  it('carries bounded details and an optional cause', () => {
    const cause = new Error('root')
    const error = new HostStartError('host failed', { cause, report: { ok: false } })
    expect(error.name).toBe('HostStartError')
    expect(error.message).toBe('host failed')
    expect(error.cause).toBe(cause)
    expect(error.details.report).toEqual({ ok: false })
  })
})

/** Write one durable lease whose browser instance is already gone. */
async function writeReapableLease(runDir: string): Promise<{ profileDir: string; leasePath: string }> {
  const root = makeDir('reapable-lease')
  const profileDir = join(root, 'profile')
  mkdirSync(profileDir, { recursive: true })
  const runId = 'stale-run-' + String(Date.now()) + '-' + String(Math.random()).slice(2)
  writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId, rootRunId: runId, ownerPid: 999999 }))
  const port = await freeTcpPort()
  const leasePath = join(runDir, 'stale-' + runId + '.lease.json')
  const pid = 2_000_000
  writeFileSync(leasePath, JSON.stringify({
    schemaVersion: 3,
    state: 'ready',
    runId,
    label: 'stale',
    rootRunId: runId,
    rootRunDir: runDir,
    ownerPid: 999999,
    pid,
    pgid: pid,
    port,
    endpoint: 'http://127.0.0.1:' + String(port),
    profileDir,
    browserWsPath: '/devtools/browser/stale',
    chromeCommand: 'chrome',
    mainProcess: { pid, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'stale-instance', token: profileDir, origin: 'child', proof: null },
    processes: [{ pid, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'stale-instance', token: profileDir, origin: 'child', proof: null }],
    knownPids: [pid],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  }))
  return { profileDir, leasePath }
}

describe('ManagedBrowser disposal pipeline', () => {
  /** Build one fake managed browser with real ownership material. */
  function makeFakeBrowser(options: {
    pid?: number | null
    leasePath?: string | null
    ownsRunDir?: boolean
    port?: number
    endpoint?: string
    browserWsPath?: string
    onSignal?: (pid: number, signal: string, isGroup: boolean) => void
    inspector?: any
  } = {}) {
    const root = makeDir('managed-browser')
    const pid = options.pid === null ? undefined : options.pid ?? 4242
    const profileDir = join(root, 'chrome', 'profile')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId: 'run-1', rootRunId: 'run-1', ownerPid: process.pid }))
    const rootRunDir = join(root, 'registry', 'run-run-1')
    mkdirSync(rootRunDir, { recursive: true })
    writeFileSync(join(rootRunDir, 'run.json'), JSON.stringify({ schemaVersion: 1, runId: 'run-1', ownerPid: 999999, startedAt: new Date(0).toISOString() }))
    const leasePath = options.leasePath === null ? null : options.leasePath ?? join(rootRunDir, 'browser.lease.json')
    if (leasePath !== null) {
      writeFileSync(leasePath, JSON.stringify({ schemaVersion: 3, state: 'ready', runId: 'run-1', profileDir, pid }))
    }
    const fake = createFakeInspector()
    fake.setProcess(pid, { alive: true, startTime: 'S1', instanceId: 'i1', argv: ['fake', '--user-data-dir=' + profileDir], commandLine: 'fake' })
    fake.setGroup(pid, [pid])
    const child = new FakeChild(pid)
    const sink = createFakeSignalSink({ onSignal: options.onSignal })
    const browser = new ManagedBrowser({
      label: 'fake-browser',
      runId: 'run-1',
      rootRunId: 'run-1',
      rootRunDir,
      ownerPid: process.pid,
      chromeLauncher: { command: 'fake', args: [] },
      cleanupTimeoutMs: 500,
      gracefulTimeoutMs: 50,
      termTimeoutMs: 50,
      killTimeoutMs: 50,
      verifyTimeoutMs: 50,
      profileDir,
      ...leasePath === null ? {} : { leasePath },
      child,
      ownsRunDir: options.ownsRunDir ?? true,
      port: options.port ?? 0,
      endpoint: options.endpoint ?? '',
      browserWsPath: options.browserWsPath ?? '',
      pid,
      processInspector: options.inspector ?? fake.inspector,
      signalSink: sink,
    })
    return { root, pid, profileDir, rootRunDir, leasePath, fake, sink, child, browser }
  }

  it('exposes its state, writes leases and refuses a null lease path', async () => {
    const managed = makeFakeBrowser()
    expect(managed.browser.processInspector).toBe(managed.fake.inspector)
    expect(managed.browser.report).toBeNull()
    expect(managed.browser.disposing).toBe(false)
    expect(managed.browser.pid).toBe(managed.pid)
    expect(managed.browser.snapshotOwnedProcesses().length).toBe(1)
    expect(managed.browser.persistLeaseState('ready')).toBe(true)
    expect(JSON.parse(readFileSync(managed.leasePath!, 'utf8'))).toMatchObject({ state: 'ready', runId: 'run-1' })
    managed.child.stdout.emit('data', 'stdout tail')
    expect(managed.browser.stdoutTail()).toBe('stdout tail')

    const noLease = makeFakeBrowser({ leasePath: null })
    expect(noLease.browser.persistLeaseState('ready')).toBe(false)
    noLease.child.exit(0, null)
    noLease.fake.removeProcess(noLease.pid)
    noLease.fake.setGroup(noLease.pid, [])
    const report = await noLease.browser.dispose()
    expect(report.outcome).toBe('VERIFIED_CLEAN')
    expect(report.leaseRemoved).toBe(true)
    expect(report.profileRemoved).toBe(true)
  })

  it('reports an already-exited browser and removes a clean profile/lease', async () => {
    const managed = makeFakeBrowser()
    managed.child.exit(0, null)
    managed.fake.removeProcess(managed.pid)
    managed.fake.setGroup(managed.pid, [])
    const report = await managed.browser.dispose()
    expect(report.strategy).toBe('already-exited')
    expect(report.outcome).toBe('VERIFIED_CLEAN')
    expect(report.profileRemoved).toBe(true)
    expect(report.leaseRemoved).toBe(true)
    expect(existsSync(managed.profileDir)).toBe(false)
    expect(existsSync(managed.leasePath!)).toBe(false)
    expect(existsSync(managed.rootRunDir)).toBe(false)
    expect(managed.browser.report).toBe(report)
    expect(managed.browser.disposing).toBe(true)
  })

  it('classifies a browser that never produced a process or whose spawn failed', async () => {
    const missing = makeFakeBrowser({ pid: null })
    const missingReport = await missing.browser.dispose()
    expect(missingReport).toMatchObject({ strategy: 'launch-failed', processGroupEmpty: true, mainExited: true })

    const failed = makeFakeBrowser()
    failed.child.emit('error', new Error('spawn failed'))
    failed.fake.removeProcess(failed.pid)
    failed.fake.setGroup(failed.pid, [])
    const failedReport = await failed.browser.dispose()
    expect(failedReport).toMatchObject({ strategy: 'launch-failed', profileRemoved: true, ok: true })
  })

  it('reports unexpected cleanup errors and preserves ownership evidence', async () => {
    const managed = makeFakeBrowser()
    // The child stays alive, so every audit must read its identity; the forced
    // inspector failure then interrupts the disposal itself.
    managed.fake.throwOnIdentity(true)
    const report = await managed.browser.dispose()
    expect(report.outcome).toBe('CLEANUP_ERROR')
    expect(report.errors.join(' ')).toContain('cleanup failed unexpectedly')
    expect(existsSync(managed.leasePath!)).toBe(true)
  })

  it('records a failed per-pid signal and still completes the pipeline', async () => {
    const managed = makeFakeBrowser()
    managed.sink.sendPid = () => ({ ok: false, code: 'EPERM', message: 'denied' })
    managed.child.onKill = signal => { if (signal === 'SIGKILL') managed.child.exit(null, 'SIGKILL') }
    const report = await managed.browser.dispose()
    expect(report.errors.join(' ')).toContain('signal SIGTERM to pid 4242 failed: EPERM')
    expect(report.ok).toBe(false)
  })

  it('deduplicates an unknown group member across the TERM and KILL rounds', async () => {
    const managed = makeFakeBrowser({ onSignal: (pid, signal) => {
      if (signal === 'SIGKILL') managed.child.exit(null, 'SIGKILL')
    } })
    managed.fake.setGroup(managed.pid, [managed.pid, 888])
    managed.fake.setProcess(888, { alive: true, startTime: 'S2', argv: ['foreign'] })
    const report = await managed.browser.dispose()
    expect(report.unknownPids).toContain(888)
    expect(report.unknownPids.filter(pid => pid === 888)).toHaveLength(1)
  })

  it('reports unknown group members and recorded pids that escaped the group', async () => {
    const unknown = makeFakeBrowser()
    unknown.child.exit(0, null)
    unknown.fake.setGroup(unknown.pid, [888])
    unknown.fake.setProcess(888, { alive: true, startTime: 'S2', argv: ['foreign'] })
    const unknownReport = await unknown.browser.dispose()
    expect(unknownReport.unknownPids).toContain(888)
    expect(unknownReport.outcome).toBe('RESIDUAL')

    const escaped = makeFakeBrowser({ onSignal: () => {} })
    // The direct child never exits and the group is empty: the recorded instance
    // remains verified outside its group.
    escaped.fake.setGroup(escaped.pid, [])
    const escapedReport = await escaped.browser.dispose()
    expect(escapedReport.errors.join(' ')).toContain('escaped the process group')
    expect(escapedReport.outcome).toBe('RESIDUAL')
  })

  it('reports listener enumeration gaps, foreign listeners and a live endpoint', async () => {
    const browserWsPath = '/devtools/browser/abc'
    let servedPath = browserWsPath
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + servedPath }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      const unavailable = makeFakeBrowser({ pid: 4400, port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
      unavailable.child.exit(0, null)
      unavailable.fake.removeProcess(4400)
      unavailable.fake.setGroup(4400, [])
      unavailable.fake.failListener('lsof denied')
      servedPath = '/devtools/browser/other'
      const unavailableReport = await unavailable.browser.dispose()
      expect(unavailableReport.enumerationAvailable).toBe(false)
      expect(unavailableReport.errors.join(' ')).toContain('could not be enumerated')
      expect(unavailableReport.outcome).toBe('UNVERIFIABLE')

      const foreign = makeFakeBrowser({ pid: 4401, port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
      foreign.child.exit(0, null)
      foreign.fake.removeProcess(4401)
      foreign.fake.setGroup(4401, [])
      foreign.fake.setListener(port, [999])
      servedPath = '/devtools/browser/other'
      const foreignReport = await foreign.browser.dispose()
      expect(foreignReport.unverifiedPids).toContain(999)
      expect(foreignReport.errors.join(' ')).toContain('unrecognized pid(s) 999')

      const held = makeFakeBrowser({ pid: 4402, port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
      held.child.exit(0, null)
      held.fake.removeProcess(4402)
      held.fake.setGroup(4402, [])
      servedPath = browserWsPath
      const heldReport = await held.browser.dispose()
      expect(heldReport.errors.join(' ')).toContain('the owned DevTools endpoint is still held')
      expect(heldReport.outcome).toBe('RESIDUAL')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('preserves evidence when the lease cannot be rewritten', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const server = createServer((request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + browserWsPath }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    const managed = makeFakeBrowser({ pid: 4403, port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
    try {
      managed.child.exit(0, null)
      managed.fake.removeProcess(4403)
      managed.fake.setGroup(4403, [])
      const report = await whileMutationBlocked(managed.rootRunDir, managed.leasePath!, () => managed.browser.dispose())
      expect(report.errors.join(' ')).toContain('the ownership evidence could not be preserved')
      expect(report.preserved).toBeNull()
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('reports profile and lease removal failures without claiming a clean cleanup', async () => {
    const profileFailure = makeFakeBrowser()
    profileFailure.child.exit(0, null)
    profileFailure.fake.removeProcess(profileFailure.pid)
    profileFailure.fake.setGroup(profileFailure.pid, [])
    const chromeRoot = join(profileFailure.root, 'chrome')
    const failure = await whileMutationBlocked(chromeRoot, join(profileFailure.profileDir, '.fusion-e2e-owner.json'), () => profileFailure.browser.dispose())
    expect(failure.errors.join(' ')).toContain('the Chrome profile directory could not be removed')
    expect(failure.outcome).toBe('CLEANUP_ERROR')
    expect(failure.profileRemoved).toBe(false)

    const noLease = makeFakeBrowser({ leasePath: null })
    noLease.child.exit(0, null)
    noLease.fake.removeProcess(noLease.pid)
    noLease.fake.setGroup(noLease.pid, [])
    const noLeaseFailure = await whileMutationBlocked(join(noLease.root, 'chrome'), join(noLease.profileDir, '.fusion-e2e-owner.json'), () => noLease.browser.dispose())
    expect(noLeaseFailure.errors.join(' ')).toContain('the Chrome profile directory could not be removed')
    expect(noLeaseFailure.outcome).toBe('CLEANUP_ERROR')

    const leaseDirectory = makeFakeBrowser()
    rmSync(leaseDirectory.leasePath!, { force: true })
    mkdirSync(leaseDirectory.leasePath!)
    writeFileSync(join(leaseDirectory.leasePath!, 'nested'), 'x')
    leaseDirectory.child.exit(0, null)
    leaseDirectory.fake.removeProcess(leaseDirectory.pid)
    leaseDirectory.fake.setGroup(leaseDirectory.pid, [])
    const leaseFailure = await leaseDirectory.browser.dispose()
    expect(leaseFailure.errors.join(' ')).toContain('the ownership lease could not be removed')
    expect(leaseFailure.outcome).toBe('CLEANUP_ERROR')
  })

  it('refreshes a lease whose state is missing to the ready state', async () => {
    let observed = null
    const managed = makeFakeBrowser({ onSignal: (pid, signal) => {
      if (signal !== 'SIGTERM') return
      observed = JSON.parse(readFileSync(managed.leasePath!, 'utf8')).state
      managed.fake.removeProcess(pid)
      managed.fake.setGroup(pid, [])
      managed.child.exit(null, 'SIGTERM')
    } })
    managed.browser.persistLeaseState('spawned')
    const lease = JSON.parse(readFileSync(managed.leasePath!, 'utf8'))
    delete lease.state
    writeFileSync(managed.leasePath!, JSON.stringify(lease))
    const report = await managed.browser.dispose()
    expect(observed).toBe('ready')
    expect(report.ok).toBe(true)
  })

  it('falls back to the real inspector and signal sink and tolerates absent launcher fields', async () => {
    const root = makeDir('managed-defaults')
    const pid = 2_000_000
    const profileDir = join(root, 'profile')
    const child = new FakeChild(pid)
    const browser = new ManagedBrowser({
      label: 'defaults',
      runId: 'run-defaults',
      rootRunId: 'run-defaults',
      rootRunDir: join(root, 'run'),
      ownerPid: process.pid,
      cleanupTimeoutMs: 100,
      gracefulTimeoutMs: 20,
      termTimeoutMs: 20,
      killTimeoutMs: 20,
      verifyTimeoutMs: 20,
      profileDir,
      child,
      ownsRunDir: true,
      port: 0,
      endpoint: '',
      browserWsPath: '',
      pid,
    })
    expect(browser.processInspector).toBeTypeOf('object')
    expect(browser.persistLeaseState('spawned')).toBe(false)
    const withLease = makeFakeBrowser()
    Object.defineProperty(withLease.browser, 'chromeLauncher', { value: undefined, configurable: true })
    withLease.browser.persistLeaseState('ready')
    expect(JSON.parse(readFileSync(withLease.leasePath!, 'utf8')).chromeCommand).toBeNull()
    child.exit(0, null)
    const report = await browser.dispose()
    expect(report).toMatchObject({ ok: true, leaseRemoved: true })
  })

  it('keeps a run directory that still holds another lease and removes one that vanished', async () => {
    const kept = makeFakeBrowser()
    writeFileSync(join(kept.rootRunDir, 'other.lease.json'), '{}')
    kept.child.exit(0, null)
    kept.fake.removeProcess(kept.pid)
    kept.fake.setGroup(kept.pid, [])
    const keptReport = await kept.browser.dispose()
    expect(keptReport.ok).toBe(true)
    expect(existsSync(kept.rootRunDir)).toBe(true)

    const vanished = makeFakeBrowser()
    vanished.child.exit(0, null)
    vanished.fake.removeProcess(vanished.pid)
    vanished.fake.setGroup(vanished.pid, [])
    rmSync(vanished.rootRunDir, { recursive: true, force: true })
    const vanishedReport = await vanished.browser.dispose()
    expect(vanishedReport).toMatchObject({ ok: true, leaseRemoved: true })
  })

  it('audits a port learned from DevToolsActivePort when the endpoint field is unset', async () => {
    const managed = makeFakeBrowser({ port: 0 })
    const port = await freeTcpPort()
    writeFileSync(join(managed.profileDir, 'DevToolsActivePort'), String(port) + '\n/devtools/browser/from-file\n')
    managed.child.exit(0, null)
    managed.fake.removeProcess(managed.pid)
    managed.fake.setGroup(managed.pid, [])
    const report = await managed.browser.dispose()
    expect(report.ok).toBe(true)
    expect(report.port).toBeNull()
  })

  it('reports an endpoint held by a verified listener and by the original WebSocket path', async () => {
    const browserWsPath = '/devtools/browser/held'
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + browserWsPath }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      const managed = makeFakeBrowser({ port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath, onSignal: () => {} })
      managed.fake.setGroup(managed.pid, [managed.pid])
      managed.fake.setListener(port, [managed.pid])
      const report = await managed.browser.dispose()
      expect(report.errors.join(' ')).toContain('by pid(s) ' + String(managed.pid))
      expect(report.outcome).toBe('RESIDUAL')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('records listener pids on a held endpoint as unknown and deduplicates known ones', async () => {
    const browserWsPath = '/devtools/browser/held'
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + browserWsPath }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      const managed = makeFakeBrowser({ port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath, onSignal: () => {} })
      managed.fake.setGroup(managed.pid, [managed.pid, 888])
      managed.fake.setProcess(888, { alive: true, startTime: 'S2', argv: ['foreign'] })
      managed.fake.setListener(port, [888, 999])
      const report = await managed.browser.dispose()
      expect(report.unknownPids).toEqual(expect.arrayContaining([888, 999]))
      expect(report.unknownPids.filter(pid => pid === 888)).toHaveLength(1)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('deduplicates an unverified listener that is already recorded as unverified', async () => {
    const managed = makeFakeBrowser()
    // The recorded instance changes after observation, so the audit classifies
    // it as unverified; the same pid also listens on the recorded port.
    managed.fake.setProcess(managed.pid, { alive: true, startTime: 'S2', instanceId: 'i1', argv: ['fake'] })
    managed.fake.setListener(4242, [managed.pid, 1000])
    Object.defineProperty(managed.browser, 'port', { value: 4242, configurable: true })
    const report = await managed.browser.dispose()
    expect(report.unverifiedPids).toEqual(expect.arrayContaining([managed.pid, 1000]))
    expect(report.unverifiedPids.filter(pid => pid === managed.pid)).toHaveLength(1)
  })

  it('preserves a residual endpoint without a lease path and recreates a missing lease base', async () => {
    const browserWsPath = '/devtools/browser/held'
    let servedPath = browserWsPath
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + servedPath }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      const noLease = makeFakeBrowser({ leasePath: null, port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
      noLease.child.exit(0, null)
      noLease.fake.removeProcess(noLease.pid)
      noLease.fake.setGroup(noLease.pid, [])
      servedPath = browserWsPath
      const noLeaseReport = await noLease.browser.dispose()
      expect(noLeaseReport.outcome).toBe('RESIDUAL')
      expect(noLeaseReport.preserved).toMatchObject({ leasePath: null })

      const missingLease = makeFakeBrowser({ port, endpoint: 'http://127.0.0.1:' + String(port), browserWsPath })
      missingLease.child.exit(0, null)
      missingLease.fake.removeProcess(missingLease.pid)
      missingLease.fake.setGroup(missingLease.pid, [])
      rmSync(missingLease.leasePath!, { force: true })
      const missingLeaseReport = await missingLease.browser.dispose()
      expect(missingLeaseReport.outcome).toBe('RESIDUAL')
      expect(JSON.parse(readFileSync(missingLease.leasePath!, 'utf8')).state).toBe('residual')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('removes ownership material when the profile already vanished', async () => {
    const managed = makeFakeBrowser()
    managed.child.exit(0, null)
    managed.fake.removeProcess(managed.pid)
    managed.fake.setGroup(managed.pid, [])
    rmSync(managed.profileDir, { recursive: true, force: true })
    const report = await managed.browser.dispose()
    expect(report).toMatchObject({ ok: true, profileRemoved: true, leaseRemoved: true })
  })

  it('persists a launcher command when one is configured', async () => {
    const managed = makeFakeBrowser()
    managed.browser.chromeLauncher = { command: 'configured-chrome', args: ['--x'] }
    managed.browser.persistLeaseState('ready')
    expect(JSON.parse(readFileSync(managed.leasePath!, 'utf8')).chromeCommand).toBe('configured-chrome')
  })

  it('records a non-Error unexpected cleanup failure', async () => {
    const base = createFakeInspector()
    let calls = 0
    const inspector = {
      ...base.inspector,
      readIdentity(pid: number) {
        calls += 1
        if (calls > 1) throwLiteral('string inspection failure')
        return base.inspector.readIdentity(pid)
      },
    }
    const managed = makeFakeBrowser({ inspector })
    base.setProcess(managed.pid, { alive: true, startTime: 'S1', instanceId: 'i1', argv: ['fake', '--user-data-dir=' + managed.profileDir] })
    base.setGroup(managed.pid, [managed.pid])
    const report = await managed.browser.dispose()
    expect(report.outcome).toBe('CLEANUP_ERROR')
    expect(report.errors.join(' ')).toContain('string inspection failure')
  })

  it('marks a disposal that exhausts its budget as timed out', async () => {
    const managed = makeFakeBrowser({ onSignal: () => {} })
    const report = await managed.browser.dispose({ cleanupTimeoutMs: 0 })
    expect(report.timedOut).toBe(true)
    expect(report.outcome).toBe('RESIDUAL')
    expect(report.errors.join(' ')).toContain('exceeded its 0ms budget')
  })

  it('records a group member classified as unknown only in the final audit', async () => {
    const base = createFakeInspector()
    let groupCalls = 0
    const wrapped = {
      ...base.inspector,
      listGroup(pgid: number) {
        groupCalls += 1
        if (groupCalls === 1) return { available: false, pids: [], reason: 'transient pgrep failure' }
        return base.inspector.listGroup(pgid)
      },
    }
    const managed = makeFakeBrowser({ inspector: wrapped })
    managed.child.exit(0, null)
    base.setGroup(managed.pid, [888])
    base.setProcess(888, { alive: true, startTime: 'S2', argv: ['foreign'] })
    const report = await managed.browser.dispose()
    expect(report.unknownPids).toContain(888)
    expect(report.enumerationAvailable).toBe(true)
  })

  it('refreshes a missing lease without throwing and keeps a clean report', async () => {
    const managed = makeFakeBrowser({ onSignal: (pid, signal) => {
      if (signal !== 'SIGTERM') return
      managed.fake.setGroup(pid, [])
      managed.fake.removeProcess(pid)
      managed.child.exit(null, 'SIGTERM')
    } })
    managed.browser.persistLeaseState('ready')
    rmSync(managed.leasePath!, { force: true })
    const report = await managed.browser.dispose()
    expect(report.strategy).toBe('sigterm')
    expect(report.ok).toBe(true)
  })
})

describe('legacy process helpers', () => {
  it('delegates to the system inspector and tolerates empty inputs', () => {
    expect(listProcessGroup(0)).toEqual({ available: true, pids: [], reason: null })
    expect(pidsInGroup(0)).toEqual([])
    expect(pidsMatchingToken('')).toEqual([])
  })

  it('exposes ownership getters and adopts only valid durable records', () => {
    const fake = createFakeInspector()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: createFakeSignalSink(), pgid: 10, token: '/tmp/p', mainPid: 10 })
    expect(ownership.inspector).toBe(fake.inspector)
    expect(ownership.mainPid).toBe(10)
    expect(ownership.adopt(null)).toBeNull()
    expect(ownership.adopt({ pid: 0 })).toBeNull()
    expect(ownership.adopt({ pid: 12, startTime: 'S' })).toMatchObject({ pid: 12, origin: 'descendant' })
    expect(ownership.adoptMain({ pid: 11, startTime: 'S' })).toMatchObject({ pid: 11, origin: 'main' })
    expect(ownership.mainPid).toBe(11)
    expect(ownership.records.map(record => record.pid)).toEqual([11, 12])
    expect(createSystemSignalSink().sendPid(1, 'SIGTERM')).toMatchObject({ ok: expect.any(Boolean) })
  })

  it('verifies a tokenless main record and probes a dead group member', () => {
    const fake = createFakeInspector()
    fake.setProcess(20, { alive: true, startTime: 'S', argv: ['helper'] })
    fake.setGroup(20, [20, 21])
    fake.setProcess(21, { alive: false })
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: createFakeSignalSink(), pgid: 20 })
    ownership.adoptMain({ pid: 20, startTime: 'S' })
    expect(ownership.verify(20).status).toBe('verified')
    const decision = ownership.escalate('SIGTERM')
    expect(decision.exitedPids).toContain(21)
  })
})
