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

import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CleanupOutcome,
  ManagedBrowser,
  ProcessOwnership,
  createSystemProcessInspector,
  launchManagedBrowser,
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
    schemaVersion: 2,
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
    mainProcess: { pid, startTime, token: profileDir },
    processes: [{ pid, startTime, token: profileDir, origin: 'child' }],
    knownPids: [pid],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }))
  return { roots, pid, profileDir, rootRunDir, leasePath, fake, sink, child, browser }
}

describe('process instance identity', () => {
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
    fake.setProcess(900, { alive: true, startTime: 'S1', commandLine: 'owned --user-data-dir=/tmp/marker' })
    fake.setGroup(900, [900])
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector: fake.inspector, signalSink: sink, pgid: 900, token: '/tmp/marker' })
    ownership.adoptMain({ pid: 900, startTime: 'S1', token: '/tmp/marker' })
    const term = ownership.escalate('SIGTERM')
    expect(term.groupSignalled).toBe(true)
    expect(sink.signals.filter(entry => entry.signal === 'SIGTERM').length).toBe(1)
    fake.setProcess(900, { alive: true, startTime: 'S2', commandLine: 'foreign' })
    const kill = ownership.escalate('SIGKILL')
    expect(kill.signalledPids).toEqual([])
    expect(sink.signals.filter(entry => entry.signal === 'SIGKILL')).toEqual([])
  })

  it('S03 an unverified member that appears after the leader exited is not adopted and not signalled', () => {
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'S1', commandLine: 'owned --user-data-dir=/tmp/marker' })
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
    fake.setProcess(900, { alive: true, startTime: 'S1', commandLine: 'owned --user-data-dir=/tmp/marker' })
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
      fake.setProcess(fixture.pid, { alive: true, startTime: fixture.startTime, commandLine: 'owned --user-data-dir=' + fixture.profileDir })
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
      chromeLauncher: { command: process.execPath, args: [FAKE] },
      env: { FAKE_CHROME_MODE: 'normal' },
      startupTimeoutMs: 3000,
      cleanupTimeoutMs: 8000,
      gracefulTimeoutMs: 800,
      termTimeoutMs: 800,
      killTimeoutMs: 800,
      verifyTimeoutMs: 800,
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
  }, 40000)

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
        chromeLauncher: { command: process.execPath, args: [FAKE] },
        env: { FAKE_CHROME_MODE: 'no-devtools' },
        startupTimeoutMs: 500,
        cleanupTimeoutMs: 5000,
        gracefulTimeoutMs: 500,
        termTimeoutMs: 500,
        killTimeoutMs: 500,
        verifyTimeoutMs: 500,
      })
    } catch (error) {
      failure = error
    }
    expect(failure).not.toBeNull()
    expect(failure.details.report.outcome).toBe(CleanupOutcome.VERIFIED_CLEAN)
    expect(findLeases(roots.registryRoot)).toEqual([])
    expect(existsSync(join(roots.chromeRoot, runId))).toBe(false)
  }, 30000)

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
  }, 30000)
})
