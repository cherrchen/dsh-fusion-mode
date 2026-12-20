/**
 * Ownership, cleanup-outcome and durable-recovery tests for the E2E resources.
 *
 * Every case drives a fake process inspector and a fake signal sink (or a real
 * fixture Chrome this test itself spawned); no unrelated process is observed or
 * signalled. The cases pin the process-instance identity model, the explicit
 * cleanup outcome, and the rule that only a verified clean cleanup may delete
 * ownership material.
 *
 * @module tests/unit/e2e-process-ownership
 */

import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CleanupOutcome,
  ManagedBrowser,
  ProcessOwnership,
  createSystemProcessInspector,
  decodeWmicOutput,
  launchManagedBrowser,
  parseWindowsNetstatTcpListeners,
  parseWmicProcessList,
  windowsCimDateTimeTicks,
} from '../../scripts/e2e/browser.mjs'
import { reapStaleBrowserRuns } from '../../scripts/e2e/browser.mjs'
import { createFakeInspector, createFakeSignalSink } from '../fixtures/e2e-chrome/fake-process-inspector.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const FAKE = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'fake-chrome.mjs')
const dirs: string[] = []
const realPids: number[] = []

afterEach(() => {
  for (const pid of realPids.splice(0)) {
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
  for (const dir of dirs.splice(0)) {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
  }
})

/** One isolated registry/chrome root pair under the platform temporary root. */
function makeRoots() {
  const dir = mkdtempSync(join(tmpdir(), 'wp07-ownership-'))
  dirs.push(dir)
  return { dir, registryRoot: join(dir, 'registry'), chromeRoot: join(dir, 'chrome') }
}

/**
 * Per-platform lane budget: every Windows process/table/listener observation
 * spawns one PowerShell (~2 s), so lanes built from several sequential
 * observations need roughly 4× the POSIX deadline for the same work.
 */
function laneBudget(posixMs: number): number {
  return process.platform === 'win32' ? posixMs * 4 : posixMs
}

/** Read one JSON file, failing the test when it is absent. */
function readJsonFile(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** List every lease file under one registry root. */
function findLeases(registryRoot: string) {
  if (!existsSync(registryRoot)) return []
  const leases: string[] = []
  for (const entry of readdirSync(registryRoot)) {
    const runDir = join(registryRoot, entry)
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    for (const file of readdirSync(runDir)) {
      if (file.endsWith('.lease.json')) leases.push(join(runDir, file))
    }
  }
  return leases
}

/** A ChildProcess stand-in: EventEmitter with pid, exit status and piped stdio. */
class FakeChild extends EventEmitter {
  pid: number
  exitCode: number | null = null
  signalCode: string | null = null
  stdout = new EventEmitter()
  stderr = new EventEmitter()

  constructor(pid: number) {
    super()
    this.pid = pid
  }

  /** Emit the exit event once, exactly like Node's ChildProcess. */
  exit(code: number | null = null, signal: string | null = 'SIGTERM') {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }
}

/** Build one writable fake browser state around the fake inspector/sink. */
function makeFakeBrowser(options: any = {}) {
  const roots = makeRoots()
  const pid = options.pid ?? 4242
  const startTime = options.startTime ?? 'Mon Dec 1 18:00:00 2026'
  const runId = options.runId ?? 'run-a'
  const profileDir = options.profileDir ?? join(roots.chromeRoot, 'profile')
  const rootRunDir = options.rootRunDir ?? join(roots.registryRoot, 'run-' + runId)
  mkdirSync(profileDir, { recursive: true })
  mkdirSync(rootRunDir, { recursive: true })
  writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId, rootRunId: runId, ownerPid: process.pid }))
  const leasePath = join(rootRunDir, 'fake-' + runId + '.lease.json')
  const fake = createFakeInspector()
  fake.setProcess(pid, {
    alive: true,
    startTime,
    argv: ['fake-process', '--user-data-dir=' + profileDir],
    commandLine: 'fake-process --user-data-dir=' + profileDir,
  })
  fake.setGroup(pid, options.groupPids ?? [pid])
  const child = new FakeChild(pid)
  const sink = createFakeSignalSink({
    onSignal: (id: number, signal: string, isGroup: boolean) => {
      if (typeof options.onSignal === 'function') options.onSignal({ id, signal, isGroup, child, inspector: fake, pid })
      if (options.exitOnSignal === true && !isGroup) child.exit(null, signal)
    },
  })
  const browser = new ManagedBrowser({
    label: 'fake-browser',
    runId,
    rootRunId: runId,
    rootRunDir,
    ownerPid: process.pid,
    ownerStartedAt: new Date().toISOString(),
    chromeLauncher: { command: 'fake-process', args: [] },
    cleanupTimeoutMs: options.cleanupTimeoutMs ?? 700,
    gracefulTimeoutMs: 80,
    termTimeoutMs: 80,
    killTimeoutMs: 80,
    verifyTimeoutMs: 80,
    profileDir,
    leasePath,
    child,
    ownsRunDir: options.ownsRunDir ?? true,
    port: options.port ?? 4242,
    endpoint: '',
    browserWsPath: '',
    pid,
    processInspector: fake.inspector,
    signalSink: sink,
  })
  writeFileSync(leasePath, JSON.stringify({
    schemaVersion: 3,
    state: 'ready',
    runId,
    label: 'fake-browser',
    rootRunId: runId,
    rootRunDir,
    ownerPid: process.pid,
    ownerStartedAt: new Date().toISOString(),
    pid,
    pgid: pid,
    port: options.port ?? 4242,
    endpoint: null,
    profileDir,
    browserWsPath: null,
    chromeCommand: 'fake-process',
    mainProcess: { pid, startTime, token: profileDir, origin: 'child', proof: null },
    processes: [{ pid, startTime, token: profileDir, origin: 'child', proof: null }],
    knownPids: [pid],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }))
  return { roots, pid, profileDir, rootRunDir, leasePath, fake, sink, child, browser }
}

describe('process instance identity', () => {
  it('recognizes a reaped direct child without looking up its now reusable PID', async () => {
    const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] })
    const closed = once(child, 'close')
    try {
      const pid = child.pid
      if (pid === undefined) throw new Error('could not spawn the owned process')
      const inspector = createSystemProcessInspector()
      const readIdentity = vi.spyOn(inspector, 'readIdentity')
      const ownership = new ProcessOwnership({
        inspector,
        isMainChildExited: () => child.exitCode !== null || child.signalCode !== null,
      })
      const record = ownership.observeChild(pid)
      expect(ownership.verify(pid)).toEqual({ status: 'verified', record, reason: null })

      child.stdin.end()
      expect(await closed).toEqual([0, null])
      readIdentity.mockClear()
      expect(ownership.verify(pid)).toEqual({ status: 'exited', record, reason: null })
      expect(readIdentity).not.toHaveBeenCalled()
    } finally {
      child.stdin.destroy()
      if (child.exitCode === null && child.signalCode === null) child.kill()
      await closed
    }
  })

  it('S01 a historical pid whose creation time changed is never signalled and keeps its pending record', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', commandLine: 'foreign --user-data-dir=/tmp/x' })
    fake.setGroup(900, [900])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/run-marker' })
    ownership.adoptMain({ pid: 900, startTime: 'Mon Dec 1 17:00:00 2026', token: '/tmp/run-marker' })
    // The kernel recycled the pid: same number, different instance.
    const decision = ownership.escalate('SIGTERM')
    expect(sink.signals).toEqual([])
    expect(decision.unverifiedPids).toContain(900)
    expect(decision.warnings.join(' ')).toContain('different process instance')
    expect(ownership.records.map(record => record.pid)).toContain(900)
    expect(ownership.audit().unverifiedPids).toContain(900)
  })

  it('S02 a creation-time change between TERM and KILL suppresses the KILL', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, {
      alive: true,
      startTime: 'S1',
      argv: ['owned', '--user-data-dir=/tmp/marker'],
      commandLine: 'owned --user-data-dir=/tmp/marker',
    })
    fake.setGroup(900, [900])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/marker' })
    ownership.adoptMain({ pid: 900, startTime: 'S1', token: '/tmp/marker' })
    const term = ownership.escalate('SIGTERM')
    expect(term.groupSignalled).toBe(false)
    expect(term.signalledPids).toEqual([900])
    expect(sink.signals.filter(entry => entry.signal === 'SIGTERM').length).toBe(1)
    fake.setProcess(900, { alive: true, startTime: 'S2', commandLine: 'foreign' })
    const kill = ownership.escalate('SIGKILL')
    expect(kill.signalledPids).toEqual([])
    expect(sink.signals.filter(entry => entry.signal === 'SIGKILL')).toEqual([])
  })

  it('S03 an unverified member that appears after the leader exited is not adopted and not signalled', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, {
      alive: true,
      startTime: 'S1',
      argv: ['owned', '--user-data-dir=/tmp/marker'],
      commandLine: 'owned --user-data-dir=/tmp/marker',
    })
    fake.setGroup(900, [900])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/marker' })
    ownership.adoptMain({ pid: 900, startTime: 'S1', token: '/tmp/marker' })
    ownership.escalate('SIGTERM')
    const signalsAfterTerm = sink.signals.length
    fake.removeProcess(900)
    fake.setGroup(900, [777])
    fake.setProcess(777, { alive: true, startTime: 'S9', commandLine: 'unrelated process' })
    const decision = ownership.escalate('SIGKILL')
    expect(sink.signals.length).toBe(signalsAfterTerm)
    expect(decision.unknownPids).toContain(777)
    expect(ownership.records.map(record => record.pid)).not.toContain(777)
    expect(ownership.audit().groupPids).toContain(777)
  })

  it('S04 an unknown group member is reported and never signalled while the owned member is signalled individually', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, {
      alive: true,
      startTime: 'S1',
      argv: ['owned', '--user-data-dir=/tmp/marker'],
      commandLine: 'owned --user-data-dir=/tmp/marker',
    })
    fake.setProcess(888, { alive: true, startTime: 'S2', commandLine: 'foreign process' })
    fake.setGroup(900, [900, 888])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/marker' })
    ownership.adoptMain({ pid: 900, startTime: 'S1', token: '/tmp/marker' })
    const decision = ownership.escalate('SIGTERM')
    expect(decision.groupSignalled).toBe(false)
    expect(sink.signals).toEqual([{ target: 'pid', id: 900, signal: 'SIGTERM', isGroup: false }])
    expect(decision.unknownPids).toContain(888)
    expect(decision.warnings.join(' ')).toContain('never signalled')
  })

  it('S24 only the exact-profile root is signalled when a group mixes lookalike and unreadable members', () => {
    const profile = "/fixture/run 1's"
    const fake = createFakeInspector()
    fake.setProcess(4100, {
      alive: true,
      startTime: 'S0',
      parentPid: 1,
      argv: ['fake-process', '--user-data-dir=' + profile],
      commandLine: 'fake-process --user-data-dir=' + profile,
    })
    // Decoys a flattened command line could not separate from the owned run:
    // near-prefix paths, a --user-data-dir string inside another argument,
    // and one member whose argv cannot be read at all.
    fake.setProcess(4101, { alive: true, startTime: 'S1', parentPid: 1, argv: ['helper', '--user-data-dir=' + profile + '0'] })
    fake.setProcess(4102, { alive: true, startTime: 'S2', parentPid: 1, argv: ['helper', '--user-data-dir=' + profile + '-other'] })
    fake.setProcess(4103, { alive: true, startTime: 'S3', parentPid: 1, argv: ['helper', '--label=--user-data-dir=' + profile] })
    fake.setProcess(4104, { alive: true, startTime: 'S4', parentPid: 1, argv: null })
    fake.setGroup(4100, [4100, 4101, 4102, 4103, 4104])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 4100, token: profile })
    ownership.observeChild(4100)
    const term = ownership.escalate('SIGTERM')
    expect(term.groupSignalled).toBe(false)
    expect(term.signalledPids).toEqual([4100])
    expect(sink.signals).toEqual([{ target: 'pid', id: 4100, signal: 'SIGTERM', isGroup: false }])
    expect(term.unknownPids).toEqual(expect.arrayContaining([4101, 4102, 4103, 4104]))
    expect(ownership.records.map(record => record.pid)).toEqual([4100])
  })

  it('S25 a lineage-proven helper is kept and signalled after the root exits, but a replacement is never targeted', () => {
    const profile = '/fixture/run 2'
    const fake = createFakeInspector()
    fake.setProcess(4200, {
      alive: true,
      startTime: 'S0',
      parentPid: 1,
      argv: ['fake-process', '--user-data-dir=' + profile],
      commandLine: 'fake-process --user-data-dir=' + profile,
    })
    fake.setProcess(4201, { alive: true, startTime: 'S1', parentPid: 4200, argv: ['helper', '--type=utility'] })
    fake.setGroup(4200, [4200, 4201])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 4200, token: profile })
    ownership.observeChild(4200)
    // The explicit live capture while the verified root still runs records
    // the helper's lineage; it carries no --user-data-dir at all.
    const captured = ownership.snapshotVerified()
    expect(captured.map(record => record.pid)).toContain(4201)
    const lineage = ownership.records.find(record => record.pid === 4201)
    expect(lineage?.proof).toBe('lineage')
    // The root dies; the recorded helper stays signallable.
    fake.markExited(4200)
    fake.setGroup(4200, [4201])
    const kill = ownership.escalate('SIGKILL')
    expect(kill.groupSignalled).toBe(false)
    expect(kill.signalledPids).toEqual([4201])
    // A replacement process instance under the same pid is never targeted.
    fake.setProcess(4201, { alive: true, startTime: 'S9', parentPid: 4200, argv: ['helper', '--type=utility'] })
    const again = ownership.escalate('SIGKILL')
    expect(again.signalledPids).toEqual([])
    expect(again.unverifiedPids).toContain(4201)
    // A replacement sharing the one-second start time but carrying a different
    // strong instance id is still a different instance — never targeted.
    fake.setProcess(4201, { alive: true, startTime: 'S1', parentPid: 4200, argv: ['helper', '--type=utility'], instanceId: 'fake:other-instance' })
    const third = ownership.escalate('SIGKILL')
    expect(third.signalledPids).toEqual([])
    expect(third.unverifiedPids).toContain(4201)
    // And a descendant whose strong id becomes unobservable refuses too.
    fake.setProcess(4201, { alive: true, startTime: 'S1', parentPid: 4200, argv: ['helper', '--type=utility'], instanceId: null })
    expect(ownership.verify(4201).status).not.toBe('VERIFIED')
  })

  it('S26 snapshot re-verifies a recorded root even when the current group enumeration is empty', () => {
    const profile = '/fixture/run 3'
    const fake = createFakeInspector()
    fake.setProcess(4300, {
      alive: true,
      startTime: 'S0',
      instanceId: 'fake:stable-root',
      argv: ['fake-process', '--user-data-dir=' + profile],
      commandLine: 'fake-process --user-data-dir=' + profile,
    })
    fake.setGroup(4300, [])
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: createFakeSignalSink(), pgid: 4300, token: profile })
    ownership.adoptMain({ pid: 4300, startTime: 'S0', instanceId: 'fake:stable-root', token: profile })
    const captured = ownership.snapshotVerified()
    expect(captured.map(record => record.pid)).toEqual([4300])
    expect(captured[0]?.origin).toBe('main')
  })

  it('S33 the real inspector refuses launchd argv it cannot prove instead of substituting ps text', () => {
    if (process.platform !== 'darwin') return
    const inspector = createSystemProcessInspector()
    const identity = inspector.readIdentity(1)
    expect(identity.available).toBe(true)
    expect(identity.alive).toBe(true)
    expect(identity.argv).toBeNull()
    expect(identity.instanceId).toBeNull()
    expect(identity.reason).toContain('native argv')
  })

  it('S32 the real inspector exposes a non-null strong instance id for this process', () => {
    if (process.platform !== 'darwin' && process.platform !== 'linux' && process.platform !== 'win32') return
    const inspector = createSystemProcessInspector()
    const identity = inspector.readIdentity(process.pid)
    expect(identity.available).toBe(true)
    expect(identity.alive).toBe(true)
    expect(identity.instanceId).not.toBeNull()
    expect(typeof identity.instanceId).toBe('string')
    expect(identity.parentPid).toBe(process.ppid)
  })

  it('S05 an unreadable process identity sends zero signals', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'S1', commandLine: 'owned --user-data-dir=/tmp/marker' })
    fake.setGroup(900, [900])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/marker' })
    ownership.adoptMain({ pid: 900, startTime: 'S1', token: '/tmp/marker' })
    fake.failIdentity('ps is not permitted in this sandbox')
    const decision = ownership.escalate('SIGKILL')
    expect(sink.signals).toEqual([])
    expect(decision.unverifiedPids).toContain(900)
    expect(ownership.audit().enumerationAvailable).toBe(true)
    expect(ownership.audit().unverifiedPids).toContain(900)
  })

  it('S06 process enumeration being unavailable is reported as such, never as an empty group', () => {
    const fake = createFakeInspector()
    fake.failGroup('pgrep is not permitted in this sandbox')
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: createFakeSignalSink(), pgid: 900, token: '/tmp/marker' })
    const group = ownership.listGroup()
    expect(group.available).toBe(false)
    expect(group.reason).toContain('not permitted')
    expect(ownership.audit().enumerationAvailable).toBe(false)
  })
})

describe('cleanup outcome and preserved ownership material', () => {
  it('S07 a verified clean disposal deletes the lease, the profile and the run directory', async () => {
    let inspectorRef: any = null
    const fixture = makeFakeBrowser({
      exitOnSignal: false,
      onSignal: ({ child, inspector, pid }: any) => {
        inspectorRef = inspector
        inspector.removeProcess(pid)
        inspector.setGroup(pid, [])
        child.exit(null, 'SIGTERM')
      },
    })
    const report = await fixture.browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(report.ok).toBe(true)
    expect(report.mainExited).toBe(true)
    expect(report.processGroupEmpty).toBe(true)
    expect(report.profileRemoved).toBe(true)
    expect(report.leaseRemoved).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(false)
    expect(existsSync(fixture.rootRunDir)).toBe(false)
    expect(findLeases(fixture.roots.registryRoot)).toEqual([])
    expect(inspectorRef).not.toBeNull()
  })

  it('S08 a residual disposal preserves the lease and the profile as ownership evidence', async () => {
    const fixture = makeFakeBrowser({ cleanupTimeoutMs: 700 })
    const report = await fixture.browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(report.ok).toBe(false)
    expect(report.residualPids).toContain(fixture.pid)
    expect(report.preserved).not.toBeNull()
    expect(report.remaining.profileDir).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    expect(existsSync(fixture.leasePath)).toBe(true)
    const lease = readJsonFile(fixture.leasePath)
    expect(lease.state).toBe('residual')
    expect(lease.cleanup.outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(lease.cleanup.residualPids).toContain(fixture.pid)
    expect(lease.mainProcess.pid).toBe(fixture.pid)
    expect(report.remaining.leasePath).toBe(true)
    expect(report.pending.reap).toContain('reap-browsers.mjs')
  })

  it('S08b a cleanup that exhausts its budget before the main exit is explicitly timed out', async () => {
    const fixture = makeFakeBrowser({ cleanupTimeoutMs: 1 })
    const report = await fixture.browser.dispose()
    expect(report.timedOut).toBe(true)
    expect(report.errors.join(' ')).toContain('cleanup exceeded its 1ms budget before the main process exited')
    expect(report.ok).toBe(false)
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
  })

  it('S09 a preserved residual lease is reaped by a later re-verified reap', async () => {
    const fixture = makeFakeBrowser({ cleanupTimeoutMs: 700 })
    const residual = await fixture.browser.dispose()
    expect(residual.outcome).toBe(CleanupOutcome.RESIDUAL)
    // The leftover owned process finally exits; the next reap can prove it.
    fixture.fake.removeProcess(fixture.pid)
    fixture.fake.setGroup(fixture.pid, [])
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: fixture.roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fixture.fake.inspector,
      signalSink: sink,
    })
    expect(summary.ok).toBe(true)
    expect(summary.unverified).toEqual([])
    expect(summary.reaped.length).toBe(1)
    expect(summary.reaped[0].status).toBe('reaped')
    expect(summary.reaped[0].outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(findLeases(fixture.roots.registryRoot)).toEqual([])
    expect(existsSync(fixture.profileDir)).toBe(false)
  })

  it('S10 an unavailable enumeration makes the disposal UNVERIFIABLE and preserves the evidence', async () => {
    const fixture = makeFakeBrowser({
      onSignal: ({ child, inspector, pid }: any) => {
        inspector.removeProcess(pid)
        inspector.setGroup(pid, [])
        child.exit(null, 'SIGTERM')
      },
    })
    fixture.fake.failGroup('pgrep is not permitted in this sandbox')
    const report = await fixture.browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(report.ok).toBe(false)
    expect(report.enumerationAvailable).toBe(false)
    expect(report.errors.join(' ')).toContain('could not be enumerated')
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    const lease = readJsonFile(fixture.leasePath)
    expect(lease.state).toBe('unverifiable')
    expect(lease.cleanup.outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    // A lease whose ownership cannot be proven is never killed by a reaper.
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: fixture.roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fixture.fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBeGreaterThan(0)
    expect(existsSync(fixture.profileDir)).toBe(true)
  })

  it('S11 a historical pid reused by a different instance yields zero signals and preserved diagnostics', async () => {
    const fixture = makeFakeBrowser({ startTime: 'Mon Dec 1 18:00:00 2026' })
    // The kernel recycles the pid: same number, different creation time.
    fixture.fake.setProcess(fixture.pid, {
      alive: true,
      startTime: 'Mon Dec 1 19:00:00 2026',
      commandLine: 'foreign process',
    })
    const report = await fixture.browser.dispose()
    expect(fixture.sink.signals).toEqual([])
    expect(report.outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(report.unverifiedPids).toContain(fixture.pid)
    expect(report.errors.join(' ')).toContain('cannot be re-proven')
    const lease = readJsonFile(fixture.leasePath)
    expect(lease.cleanup.errors.join(' ')).toContain('cannot be re-proven')
    expect(lease.processes.map((record: any) => record.pid)).toContain(fixture.pid)
  })

  it('S12 the leader exit followed by an unverified new group member reports residue without adopting it', async () => {
    const fixture = makeFakeBrowser({
      onSignal: ({ child, inspector, pid }: any) => {
        inspector.removeProcess(pid)
        // A foreign process joins the (now leaderless) group after the leader exits.
        inspector.setGroup(pid, [777])
        inspector.setProcess(777, { alive: true, startTime: 'S9', commandLine: 'unrelated process' })
        child.exit(null, 'SIGTERM')
      },
    })
    const report = await fixture.browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(report.residualPids).toContain(777)
    expect(report.unknownPids).toContain(777)
    expect(fixture.browser.processRecords.map((record: any) => record.pid)).not.toContain(777)
    for (const signal of fixture.sink.signals) {
      expect(signal.id).not.toBe(777)
    }
    expect(existsSync(fixture.leasePath)).toBe(true)
  })

  it('S13 duplicate dispose returns the same report without a second signal', async () => {
    const fixture = makeFakeBrowser({
      onSignal: ({ child, inspector, pid }: any) => {
        inspector.removeProcess(pid)
        inspector.setGroup(pid, [])
        child.exit(null, 'SIGTERM')
      },
    })
    const first = await fixture.browser.dispose()
    const signalCount = fixture.sink.signals.length
    const second = await fixture.browser.dispose()
    expect(second).toBe(first)
    expect(fixture.sink.signals.length).toBe(signalCount)
    expect(second.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
  })

  it('S14 an unexpected cleanup error reports CLEANUP_ERROR and preserves the evidence', async () => {
    const fixture = makeFakeBrowser({ cleanupTimeoutMs: 500 })
    fixture.fake.throwOnIdentity(true)
    const report = await fixture.browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.CLEANUP_ERROR)
    expect(report.errors.join(' ')).toContain('forced identity inspection failure')
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    expect(readJsonFile(fixture.leasePath).state).toBe('cleanup-error')
  })

  it('S15 a corrupted lease is reported and preserved, never guessed', async () => {
    const roots = makeRoots()
    const runDir = join(roots.registryRoot, 'run-corrupt')
    mkdirSync(runDir, { recursive: true })
    const leasePath = join(runDir, 'corrupt.lease.json')
    writeFileSync(leasePath, '{ not json')
    const fixture = makeFakeBrowser({ roots })
    void fixture
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: createFakeInspector().inspector,
      signalSink: createFakeSignalSink(),
    })
    expect(summary.ok).toBe(false)
    expect(summary.unverified.length).toBeGreaterThan(0)
    expect(summary.unverified.some((entry: any) => String(entry.reason).includes('not valid JSON'))).toBe(true)
    expect(existsSync(leasePath)).toBe(true)
  })

  it('S16 a lease younger than the age guard is skipped and left untouched', async () => {
    const fixture = makeFakeBrowser()
    const summary = await reapStaleBrowserRuns({
      registryRoot: fixture.roots.registryRoot,
      maxAgeMs: 60 * 60 * 1000,
      processInspector: fixture.fake.inspector,
      signalSink: fixture.sink,
    })
    expect(summary.reaped).toEqual([])
    expect(summary.skipped.length).toBeGreaterThan(0)
    expect(fixture.sink.signals).toEqual([])
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
  })

  it('S23 an expired lease is processed while a young lease is skipped', async () => {
    const roots = makeRoots()
    const expired = makeLeaseFixture(roots, { runId: 'run-expired', pid: 3100, ownerPid: 999999, startTime: 'SE' })
    const young = makeLeaseFixture(roots, { runId: 'run-young', pid: 3200, ownerPid: 999999, startTime: 'SY' })
    // The expired lease is old and has no live process left; the young one is
    // inside the age guard and must not be touched.
    const expiredLease = JSON.parse(readFileSync(expired.leasePath, 'utf8'))
    expiredLease.createdAt = new Date(0).toISOString()
    writeFileSync(expired.leasePath, JSON.stringify(expiredLease))
    const youngLease = JSON.parse(readFileSync(young.leasePath, 'utf8'))
    youngLease.createdAt = new Date().toISOString()
    writeFileSync(young.leasePath, JSON.stringify(youngLease))
    const fake = createFakeInspector()
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 10_000,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(summary.skipped.some((entry: any) => String(entry.reason).includes('younger than maxAgeMs'))).toBe(true)
    expect(summary.reaped.some((entry: any) => entry.runId === 'run-expired')).toBe(true)
    expect(existsSync(young.profileDir)).toBe(true)
    expect(existsSync(young.leasePath)).toBe(true)
    expect(existsSync(expired.profileDir)).toBe(false)
    expect(existsSync(expired.leasePath)).toBe(false)
    expect(sink.signals).toEqual([])
  })

  it('S17 a lease from a different Runner using a similar path is not claimed', async () => {
    const roots = makeRoots()
    const runDir = join(roots.registryRoot, 'run-run-a')
    const otherDir = join(roots.registryRoot, 'run-run-b')
    mkdirSync(runDir, { recursive: true })
    mkdirSync(otherDir, { recursive: true })
    // The profile belongs to run-b, but the lease is registered under run-a.
    const profileDir = join(roots.chromeRoot, 'profile-b')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId: 'run-b', rootRunId: 'run-b', ownerPid: process.pid }))
    writeFileSync(join(runDir, 'run-a.lease.json'), JSON.stringify({
      schemaVersion: 2,
      state: 'ready',
      runId: 'run-a',
      label: 'run-a',
      rootRunId: 'run-a',
      rootRunDir: otherDir,
      ownerPid: 999999,
      pid: 4242,
      pgid: 4242,
      port: 4242,
      profileDir,
      mainProcess: { pid: 4242, startTime: 'S1', token: profileDir },
      processes: [{ pid: 4242, startTime: 'S1', token: profileDir }],
      createdAt: new Date(0).toISOString(),
    }))
    const fake = createFakeInspector()
    fake.setProcess(4242, { alive: true, startTime: 'S1', commandLine: 'foreign --user-data-dir=' + profileDir })
    fake.setGroup(4242, [4242])
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBeGreaterThan(0)
    const reason = summary.unverified.map((entry: any) => entry.reason).join(' ')
    expect(reason).toContain('outside its root run directory')
    expect(existsSync(profileDir)).toBe(true)
  })

  it('S18 a healthy owned fixture belonging to a different run is untouched', async () => {
    const roots = makeRoots()
    const fixtureA = makeLeaseFixture(roots, { runId: 'run-a', pid: 1000, ownerPid: process.pid, startTime: 'SA' })
    const fixtureB = makeLeaseFixture(roots, { runId: 'run-b', pid: 2000, ownerPid: 999999, startTime: 'SB' })
    const fake = createFakeInspector()
    for (const fixture of [fixtureA, fixtureB]) {
      fake.setProcess(fixture.pid, {
        alive: true,
        startTime: fixture.startTime,
        argv: ['owned', '--user-data-dir=' + fixture.profileDir],
        commandLine: 'owned --user-data-dir=' + fixture.profileDir,
      })
      fake.setGroup(fixture.pid, [fixture.pid])
    }
    const sink = createFakeSignalSink({
      onSignal: (id: number, _signal: string, _isGroup: boolean) => {
        if (id !== 2000) return
        fake.removeProcess(2000)
        fake.setGroup(2000, [])
      },
    })
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(summary.reaped.length).toBe(1)
    expect(summary.reaped[0].runId).toBe('run-b')
    expect(existsSync(fixtureA.profileDir)).toBe(true)
    expect(existsSync(fixtureA.leasePath)).toBe(true)
    expect(fixtureA.pid).toBe(1000)
    expect(sink.signals.every(entry => entry.id !== 1000)).toBe(true)
    expect(existsSync(fixtureB.profileDir)).toBe(false)
    expect(existsSync(fixtureB.leasePath)).toBe(false)
  })

  it('S26 an unrecognized listener on the recorded port retains all material and receives no signal', async () => {
    const roots = makeRoots()
    const fixture = makeLeaseFixture(roots, { runId: 'run-unknown-listener', pid: 5100, ownerPid: 999999, startTime: 'S0' })
    const fake = createFakeInspector()
    // The recorded main is gone and the recorded group is empty, but a process
    // nobody recorded — carrying only a --profile= lookalike — holds the port.
    fake.setGroup(5100, [])
    fake.setProcess(5101, { alive: true, startTime: 'S9', parentPid: 1, argv: ['other', '--profile=' + fixture.profileDir] })
    fake.setListener(4242, [5101])
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBeGreaterThan(0)
    expect(summary.unverified[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    const lease = readJsonFile(fixture.leasePath)
    expect(lease.state).toBe('unverifiable')
    expect(lease.cleanup.unverifiedPids).toContain(5101)
  })

  it('S27 a recorded escaped instance is signalled outside its group and the lease is removed only after process and port are gone', async () => {
    const roots = makeRoots()
    const fixture = makeLeaseFixture(roots, { runId: 'run-escaped', pid: 5200, ownerPid: 999999, startTime: 'S0' })
    // A schema 3 lease carrying a lineage-proven descendant that escaped the
    // recorded process group while staying alive.
    const lease = JSON.parse(readFileSync(fixture.leasePath, 'utf8'))
    lease.schemaVersion = 3
    lease.processes = [
      { pid: 5200, startTime: 'S0', token: fixture.profileDir, instanceId: 'inst-5200', origin: 'child', proof: null },
      { pid: 5201, startTime: 'S1', token: fixture.profileDir, instanceId: 'inst-5201', origin: 'descendant', proof: 'lineage' },
    ]
    writeFileSync(fixture.leasePath, JSON.stringify(lease))
    const fake = createFakeInspector()
    fake.setGroup(5200, [])
    fake.setProcess(5201, { alive: true, startTime: 'S1', parentPid: 5200, argv: ['helper'], instanceId: 'inst-5201' })
    fake.setListener(4242, [5201])
    const sink = createFakeSignalSink({
      onSignal: (id: number, signal: string) => {
        if (id === 5201 && signal === 'SIGKILL') fake.markExited(5201)
      },
    })
    let summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    // Both rounds of the escalation land on the recorded instance even though
    // the recorded process group is empty.
    expect(sink.signals).toEqual([
      { target: 'pid', id: 5201, signal: 'SIGTERM', isGroup: false },
      { target: 'pid', id: 5201, signal: 'SIGKILL', isGroup: false },
    ])
    // The process is gone but the port still lists it: not clean, lease kept.
    expect(summary.unverified.length).toBe(1)
    expect(summary.unverified[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    fake.setListener(4242, [])
    summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(summary.reaped.length).toBe(1)
    expect(summary.reaped[0].outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(existsSync(fixture.leasePath)).toBe(false)
    expect(existsSync(fixture.profileDir)).toBe(false)
  })

  it('S28 an unavailable listener enumeration stays unverifiable with zero signals', async () => {
    const roots = makeRoots()
    const fixture = makeLeaseFixture(roots, { runId: 'run-listener-down', pid: 5300, ownerPid: 999999, startTime: 'S0' })
    const fake = createFakeInspector()
    fake.setGroup(5300, [])
    fake.failListener('lsof is not permitted in this sandbox')
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBeGreaterThan(0)
    expect(summary.unverified[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
  })

  it('S33 group and listener empty but the main instance unproven is never VERIFIED_CLEAN', async () => {
    const roots = makeRoots()
    const fixture = makeLeaseFixture(roots, { runId: 'run-main-unproven', pid: 6200, ownerPid: 999999, startTime: 'S0' })
    // The recorded main is still alive and escaped its group, but no strong
    // instance id is observable: nothing proves this process is the recorded
    // browser, and nothing proves it is gone either. An empty group and a
    // released port must never add up to VERIFIED_CLEAN here.
    const fake = createFakeInspector()
    fake.setProcess(6200, {
      alive: true,
      startTime: 'S0',
      instanceId: null,
      argv: ['fake-process', '--user-data-dir=' + fixture.profileDir],
      commandLine: 'fake-process --user-data-dir=' + fixture.profileDir,
    })
    fake.setGroup(6200, [])
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
      termTimeoutMs: 120,
      killTimeoutMs: 120,
    })
    expect(summary.ok).toBe(false)
    const entry = summary.unverified.find((result: any) => result.runId === 'run-main-unproven') as any
    expect(entry).toBeDefined()
    // Never a positive cleanup: the unproven instance keeps the lease and the
    // profile as the ownership evidence a later re-verified reap needs.
    expect(entry.outcome).not.toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(entry.outcome === CleanupOutcome.UNVERIFIABLE || entry.outcome === CleanupOutcome.RESIDUAL).toBe(true)
    // The unproven process was never signalled and every proof material survives.
    expect(sink.signals.filter((signal: any) => signal.id === 6200)).toEqual([])
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
  })

  it('S29 mismatched observations keep a lease unverified and untouched', async () => {
    const roots = makeRoots()
    // The recorded pid now names a different instance: proof fails, no signal.
    const replaced = makeLeaseFixture(roots, { runId: 'run-replaced', pid: 5400, ownerPid: 999999, startTime: 'S0' })
    // DevToolsActivePort disagrees with the lease port: proof fails.
    const mismatched = makeLeaseFixture(roots, { runId: 'run-mismatched', pid: 5401, ownerPid: 999999, startTime: 'S1' })
    writeFileSync(join(mismatched.profileDir, 'DevToolsActivePort'), '9999\n/devtools/browser/elsewhere\n')
    const fake = createFakeInspector()
    fake.setProcess(5400, { alive: true, startTime: 'S9', parentPid: 1, argv: ['foreign', '--user-data-dir=' + replaced.profileDir] })
    fake.setGroup(5400, [5400])
    fake.setGroup(5401, [])
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBe(2)
    const reasons = summary.unverified.map((entry: any) => String(entry.reason)).join(' ')
    expect(reasons).toContain('different process instance')
    expect(reasons).toContain('DevToolsActivePort')
    expect(existsSync(replaced.leasePath)).toBe(true)
    expect(existsSync(mismatched.leasePath)).toBe(true)
    expect(fake.inspector.isAlive(5400)).toBe(true)
  })

  it('S30 a census-only legacy descendant outside its group is never signalled and keeps the lease unverified', async () => {
    const roots = makeRoots()
    const fixture = makeLeaseFixture(roots, { runId: 'run-legacy-escaped', pid: 6100, ownerPid: 999999, startTime: 'S0' })
    // A schema 2 lease: descendant records are census material — reported
    // while they live, never signal-authorized, and their survival outside the
    // recorded group keeps the whole closure unverified instead of vanishing.
    const lease = JSON.parse(readFileSync(fixture.leasePath, 'utf8'))
    lease.processes = [
      { pid: 6100, startTime: 'S0', token: fixture.profileDir },
      { pid: 6101, startTime: 'S1', token: fixture.profileDir },
    ]
    writeFileSync(fixture.leasePath, JSON.stringify(lease))
    const fake = createFakeInspector()
    fake.setGroup(6100, [])
    // The descendant lives outside the recorded group and holds no port.
    fake.setProcess(6101, { alive: true, startTime: 'S1', parentPid: 6100, argv: ['helper'] })
    const sink = createFakeSignalSink()
    let summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBe(1)
    expect(summary.unverified[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(existsSync(fixture.leasePath)).toBe(true)
    expect(existsSync(fixture.profileDir)).toBe(true)
    const preserved = readJsonFile(fixture.leasePath)
    expect(preserved.cleanup.unverifiedPids).toContain(6101)
    // Once the recorded descendant is provably gone the same lease reaps clean.
    fake.markExited(6101)
    summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(summary.reaped.length).toBe(1)
    expect(summary.reaped[0].outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(existsSync(fixture.leasePath)).toBe(false)
    expect(existsSync(fixture.profileDir)).toBe(false)
  })

  it('S31 a profile reached through a symlinked parent outside the temporary root is never claimed or deleted', async () => {
    const roots = makeRoots()
    // Only directories this test creates are involved, and nothing outside is
    // ever deleted: the real path must simply fail the containment proof.
    const outside = mkdtempSync(join(REPO, '.tmp-outside-'))
    dirs.push(outside)
    const outsideProfile = join(outside, 'profile')
    mkdirSync(outsideProfile, { recursive: true })
    writeFileSync(join(outsideProfile, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId: 'run-linked', rootRunId: 'run-linked', ownerPid: 999999 }))
    const linkParent = join(roots.dir, 'chrome-link')
    symlinkSync(outside, linkParent, process.platform === 'win32' ? 'junction' : 'dir')
    const profileDir = join(linkParent, 'profile')
    const runDir = join(roots.registryRoot, 'run-linked')
    mkdirSync(runDir, { recursive: true })
    const leasePath = join(runDir, 'linked.lease.json')
    writeFileSync(leasePath, JSON.stringify({
      schemaVersion: 2,
      state: 'ready',
      runId: 'run-linked',
      label: 'run-linked',
      rootRunId: 'run-linked',
      rootRunDir: runDir,
      ownerPid: 999999,
      pid: 6400,
      pgid: 6400,
      port: 4242,
      profileDir,
      mainProcess: { pid: 6400, startTime: 'S0', token: profileDir },
      processes: [{ pid: 6400, startTime: 'S0', token: profileDir }],
      createdAt: new Date(0).toISOString(),
    }))
    const fake = createFakeInspector()
    const sink = createFakeSignalSink()
    const summary = await reapStaleBrowserRuns({
      registryRoot: roots.registryRoot,
      maxAgeMs: 0,
      force: true,
      processInspector: fake.inspector,
      signalSink: sink,
    })
    expect(sink.signals).toEqual([])
    expect(summary.unverified.length).toBe(1)
    expect(String(summary.unverified[0].reason)).toContain('outside the temporary root')
    expect(existsSync(outsideProfile)).toBe(true)
    expect(existsSync(join(outsideProfile, '.fusion-e2e-owner.json'))).toBe(true)
    expect(existsSync(leasePath)).toBe(true)
  })
})

/** Write one live ownership lease with a profile marker for a reaper test. */
function makeLeaseFixture(roots: any, options: any) {
  const runDir = join(roots.registryRoot, 'run-' + options.runId)
  mkdirSync(runDir, { recursive: true })
  const profileDir = join(roots.chromeRoot, 'profile-' + options.runId)
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ schemaVersion: 1, runId: options.runId, rootRunId: options.runId, ownerPid: options.ownerPid }))
  const leasePath = join(runDir, options.runId + '.lease.json')
  writeFileSync(leasePath, JSON.stringify({
    schemaVersion: 2,
    state: 'ready',
    runId: options.runId,
    label: options.runId,
    rootRunId: options.runId,
    rootRunDir: runDir,
    ownerPid: options.ownerPid,
    pid: options.pid,
    pgid: options.pid,
    port: 4242,
    profileDir,
    mainProcess: { pid: options.pid, startTime: options.startTime, token: profileDir },
    processes: [{ pid: options.pid, startTime: options.startTime, token: profileDir }],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  }))
  return { ...options, runDir, profileDir, leasePath }
}

describe('launch window', () => {
  it('S19 a durable launch intent exists before the spawn and the process identity is registered before readiness', async () => {
    const roots = makeRoots()
    const runId = 'intent-run'
    const rootRunDir = join(roots.registryRoot, 'run-' + runId)
    const leasePath = join(rootRunDir, 'launch-intent-' + runId + '.lease.json')
    const system = createSystemProcessInspector()
    const snapshots: any[] = []
    const inspector = {
      ...system,
      readIdentity(pid: number) {
        if (snapshots.length === 0 && existsSync(leasePath)) {
          snapshots.push(JSON.parse(readFileSync(leasePath, 'utf8')))
        }
        return system.readIdentity(pid)
      },
    }
    const browser = await launchManagedBrowser({
      label: 'launch-intent',
      runId,
      rootRunId: runId,
      rootRunDir,
      registryRoot: roots.registryRoot,
      chromeRoot: roots.chromeRoot,
      chromeLauncher: { command: process.execPath, args: [FAKE] },
      env: { FAKE_CHROME_MODE: 'normal' },
      startupTimeoutMs: laneBudget(3000),
      cleanupTimeoutMs: laneBudget(8000),
      gracefulTimeoutMs: laneBudget(800),
      termTimeoutMs: laneBudget(800),
      killTimeoutMs: laneBudget(800),
      verifyTimeoutMs: laneBudget(800),
      processInspector: inspector as any,
    })
    expect(snapshots.length).toBeGreaterThan(0)
    expect(snapshots[0].state).toBe('launching')
    expect(snapshots[0].pid).toBeNull()
    const lease = readJsonFile(leasePath)
    expect(lease.state).toBe('ready')
    expect(lease.mainProcess.pid).toBe(browser.pid)
    expect(lease.mainProcess.token).toBe(browser.profileDir)
    const report = await browser.dispose()
    expect(report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
  }, laneBudget(40_000))

  it('S20 a spawn failure leaves no lease, profile or run directory behind', async () => {
    const roots = makeRoots()
    const runId = 'spawn-failure'
    let failure: any = null
    try {
      await launchManagedBrowser({
        label: 'spawn-failure',
        runId,
        rootRunId: runId,
        registryRoot: roots.registryRoot,
        chromeRoot: roots.chromeRoot,
        chromeLauncher: { command: '/nonexistent/wp07-absent-chrome', args: [] },
        startupTimeoutMs: 1000,
        cleanupTimeoutMs: 2000,
      })
    } catch (error) {
      failure = error
    }
    expect(failure).not.toBeNull()
    expect(String(failure.message)).toContain('could not be spawned')
    expect(findLeases(roots.registryRoot)).toEqual([])
    expect(existsSync(join(roots.chromeRoot, runId))).toBe(false)
    expect(existsSync(join(roots.registryRoot, 'standalone-' + runId))).toBe(false)
  }, 20000)

  it('S21 a failure after Chrome started but before the lease finalized is cleaned and leaves no evidence', async () => {
    const roots = makeRoots()
    const runId = 'devtools-failure'
    const rootRunDir = join(roots.registryRoot, 'standalone-' + runId)
    let failure: any = null
    try {
      await launchManagedBrowser({
        label: 'devtools-failure',
        runId,
        rootRunId: runId,
        rootRunDir,
        registryRoot: roots.registryRoot,
        chromeRoot: roots.chromeRoot,
        chromeLauncher: { command: process.execPath, args: [FAKE] },
        env: { FAKE_CHROME_MODE: 'no-devtools' },
        startupTimeoutMs: laneBudget(500),
        cleanupTimeoutMs: laneBudget(5000),
        gracefulTimeoutMs: laneBudget(500),
        termTimeoutMs: laneBudget(500),
        killTimeoutMs: laneBudget(500),
        verifyTimeoutMs: laneBudget(500),
      })
    } catch (error) {
      failure = error
    }
    expect(failure).not.toBeNull()
    expect(failure.details.report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(findLeases(roots.registryRoot)).toEqual([])
    expect(existsSync(join(roots.chromeRoot, runId))).toBe(false)
  }, laneBudget(30_000))

  it('S22 a residual launch failure preserves the proof and refuses profile reuse', async () => {
    const roots = makeRoots()
    const profileDir = join(roots.chromeRoot, 'preserved-profile')
    const registryRoot = roots.registryRoot
    const runDir = join(registryRoot, 'standalone-preserved')
    let failure: any = null
    const sink = createFakeSignalSink()
    try {
      await launchManagedBrowser({
        label: 'preserved',
        runId: 'preserved',
        rootRunId: 'preserved',
        rootRunDir: runDir,
        registryRoot,
        profileDir,
        chromeLauncher: { command: process.execPath, args: [FAKE] },
        env: { FAKE_CHROME_MODE: 'no-devtools' },
        startupTimeoutMs: 500,
        cleanupTimeoutMs: 700,
        gracefulTimeoutMs: 100,
        termTimeoutMs: 100,
        killTimeoutMs: 100,
        verifyTimeoutMs: 100,
        signalSink: sink as any,
      })
    } catch (error) {
      failure = error
    }
    expect(failure).not.toBeNull()
    expect(failure.details.report.outcome).toBe(CleanupOutcome.RESIDUAL)
    const pid = failure.details.report.pid
    realPids.push(pid)
    expect(existsSync(profileDir)).toBe(true)
    const leases = findLeases(registryRoot)
    expect(leases.length).toBe(1)
    const lease = readJsonFile(leases[0])
    expect(lease.state).toBe('residual')
    // The preserved profile is ownership evidence; a new run must not reuse it.
    let reuseFailure: any = null
    try {
      await launchManagedBrowser({
        label: 'reuse',
        runId: 'reuse',
        rootRunId: 'reuse',
        rootRunDir: join(registryRoot, 'standalone-reuse'),
        registryRoot,
        profileDir,
        chromeLauncher: { command: process.execPath, args: [FAKE] },
        env: { FAKE_CHROME_MODE: 'normal' },
        startupTimeoutMs: 500,
      })
    } catch (error) {
      reuseFailure = error
    }
    expect(reuseFailure).not.toBeNull()
    expect(String(reuseFailure.message)).toContain('preserved as ownership evidence')
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }, laneBudget(30_000))
})


describe('Windows process inspection parsers', () => {
  it('decodes WMIC UTF-16LE redirected output and UTF-8-compatible output', () => {
    const text = 'CommandLine=node.exe\r\nProcessId=4242\r\n\r\n'
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
    expect(decodeWmicOutput(utf16)).toBe(text)
    expect(decodeWmicOutput(Buffer.from(text, 'utf8'))).toBe(text)
  })

  it('converts WMI CIM datetimes to the same UTC tick identity across time-zone offsets', () => {
    const epochTicks = '621355968000000000'
    expect(windowsCimDateTimeTicks('19700101000000.000000+000')).toBe(epochTicks)
    expect(windowsCimDateTimeTicks('19700101080000.000000+480')).toBe(epochTicks)
    expect(windowsCimDateTimeTicks('19691231190000.000000-300')).toBe(epochTicks)
    expect(windowsCimDateTimeTicks('19700101000000.123456+000')).toBe('621355968001234560')
    expect(windowsCimDateTimeTicks('not-a-date')).toBeNull()
  })

  it('parses WMIC list rows with command lines, parents and creation identity', () => {
    const commandLine = String.raw`"C:\node.exe" --user-data-dir=C:\tmp\profile`
    const rows = parseWmicProcessList([
      '',
      `CommandLine=${commandLine}`,
      'CreationDate=19700101000000.000000+000',
      'ParentProcessId=100',
      'ProcessId=4242',
      '',
    ].join('\r\n'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      processId: 4242,
      parentProcessId: 100,
      commandLine,
      creationTicks: '621355968000000000',
    })
  })

  it('parses netstat listeners by peer-port-zero shape without depending on localized state text', () => {
    const output = [
      '  TCP    127.0.0.1:49200        0.0.0.0:0              LISTENING       4242',
      '  TCP    127.0.0.1:49201        127.0.0.1:54321        ESTABLISHED     5555',
      '  TCP    [::]:49200             [::]:0                 LISTENING       4243',
    ].join('\n')
    expect(parseWindowsNetstatTcpListeners(output, 49200)).toEqual({ parseableRows: 2, pids: [4242, 4243] })
    expect(parseWindowsNetstatTcpListeners(output, 49201).pids).toEqual([])
  })
})
