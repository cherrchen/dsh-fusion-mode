/**
 * Coverage for the targeted reaper: lease ownership proof, the joint closure
 * outcome, artifact removal, per-lease outcomes and the registry scan guards.
 *
 * A fake process inspector and signal sink stand in for the OS; lease and
 * profile fixtures are real temporary paths. No real process is signalled.
 *
 * @module tests/engineering/m8e-eng-browser-reaper
 */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeInspector, createFakeSignalSink } from '../fixtures/e2e-chrome/fake-process-inspector.mjs'
import { blockMutations } from '../fixtures/mutation-block.mjs'
import { makeLink } from '../fixtures/link.mjs'
import {
  CleanupOutcome,
  proveLeaseOwnership,
  reapRunDir,
  reapStaleBrowserRuns,
} from '../../scripts/e2e/browser.mjs'

const dirs: string[] = []

beforeEach(() => { dirs.length = 0 })

afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) {
    try { chmodSync(dir, 0o755) } catch { /* already gone */ }
    try {
      for (const entry of existsSync(dir) ? readdirSync(dir) : []) {
        try { chmodSync(join(dir, entry), 0o755) } catch { /* not a directory */ }
      }
    } catch { /* best effort */ }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

function makeRoot(prefix = 'reaper'): string {
  const root = mkdtempSync(join(tmpdir(), prefix + '-'))
  dirs.push(root)
  return root
}

interface LeaseOptions {
  pid?: number | null
  pgid?: number | null
  port?: number | null
  runId?: string
  schemaVersion?: number
  state?: string
  markerRunId?: string | null
  createdAt?: string
  skipCreate?: boolean
  profileDir?: string
  browserWsPath?: string | null
  mainProcess?: Record<string, unknown> | null
  processes?: Array<Record<string, unknown> | null>
  extra?: Record<string, unknown>
}

/** Create one real lease directory, profile marker and lease file. */
function makeLease(options: LeaseOptions = {}) {
  const root = options.profileDir === undefined ? makeRoot() : ''
  const profileDir = options.profileDir ?? join(root, 'chrome', options.runId ?? 'run-1')
  if (options.skipCreate !== true) mkdirSync(profileDir, { recursive: true })
  if (options.skipCreate !== true && options.markerRunId !== null) {
    writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({
      schemaVersion: 1,
      runId: options.markerRunId ?? options.runId ?? 'run-1',
      rootRunId: options.runId ?? 'run-1',
      ownerPid: 999999,
    }))
  }
  const runDir = join(options.profileDir === undefined ? root : makeRoot('reaper-runs'), 'registry', 'run-' + (options.runId ?? 'run-1'))
  mkdirSync(runDir, { recursive: true })
  const pid = options.pid === null ? null : options.pid ?? 900
  const lease = {
    schemaVersion: options.schemaVersion ?? 3,
    state: options.state ?? 'ready',
    runId: options.runId ?? 'run-1',
    label: 'browser',
    rootRunId: options.runId ?? 'run-1',
    rootRunDir: runDir,
    ownerPid: 999999,
    pid,
    pgid: options.pgid === null ? null : options.pgid ?? pid,
    port: options.port === undefined ? 9222 : options.port,
    endpoint: options.port === null ? null : 'http://127.0.0.1:' + String(options.port ?? 9222),
    profileDir,
    browserWsPath: options.browserWsPath === undefined ? '/devtools/browser/abc' : options.browserWsPath,
    chromeCommand: 'chrome',
    mainProcess: options.mainProcess === undefined
      ? (pid === null ? null : { pid, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', token: profileDir, origin: 'child', proof: null })
      : options.mainProcess,
    processes: options.processes ?? (pid === null ? [] : [{ pid, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', token: profileDir, origin: 'child', proof: null }]),
    knownPids: pid === null ? [] : [pid],
    createdAt: options.createdAt ?? new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...options.extra,
  }
  const leasePath = join(runDir, 'browser.lease.json')
  writeFileSync(leasePath, JSON.stringify(lease))
  return { root, runDir, profileDir, leasePath, lease }
}

/** A fake inspector with a dead main and an empty group by default. */
function deadInspector() {
  const fake = createFakeInspector()
  return fake
}

describe('proveLeaseOwnership', () => {
  it('defaults to the real process inspector when none is injected', () => {
    const lease = makeLease({ pid: 2_000_000 })
    ;(lease.lease as any).__leasePath = lease.leasePath
    const proof = proveLeaseOwnership(lease.lease)
    expect(proof.ok).toBe(true)
    expect(proof.mainVerification.status).toBe('exited')
  })

  it('proves a stale lease whose process instance is gone', () => {
    const lease = makeLease()
    ;(lease.lease as any).__leasePath = lease.leasePath
    const proof = proveLeaseOwnership(lease.lease, { processInspector: deadInspector().inspector })
    expect(proof).toMatchObject({ ok: true, mainAlive: false, groupAvailable: true, port: 9222, problems: [] })
    expect(proof.mainVerification.status).toBe('exited')
  })

  it('rejects every malformed lease fact', () => {
    const cases: Array<{ options: LeaseOptions; reason: RegExp }> = [
      { options: { schemaVersion: 9 }, reason: /unsupported lease schema version 9/ },
      { options: { pid: null, state: 'ready' }, reason: /no recorded process identity yet/ },
      { options: { mainProcess: { pid: 901 }, pgid: 900 }, reason: /disagrees with the lease pid/ },
      { options: { pgid: 902 }, reason: /is not the detached lease pid/ },
      { options: { port: null, state: 'ready' }, reason: /no valid DevTools port/ },
      { options: { markerRunId: null }, reason: /ownership marker is missing/ },
      { options: { markerRunId: 'other' }, reason: /ownership marker names a different run id/ },
    ]
    for (const { options, reason } of cases) {
      const lease = makeLease(options)
      ;(lease.lease as any).__leasePath = lease.leasePath
      const proof = proveLeaseOwnership(lease.lease, { processInspector: deadInspector().inspector })
      expect(proof.ok, String(reason)).toBe(false)
      expect(proof.problems.join('; ')).toMatch(reason)
    }
  })

  it('accepts a launch intent without an endpoint and rejects a lease outside its run directory', () => {
    const launching = makeLease({ port: null, state: 'launching' })
    ;(launching.lease as any).__leasePath = launching.leasePath
    expect(proveLeaseOwnership(launching.lease, { processInspector: deadInspector().inspector }).ok).toBe(true)

    const misplaced = makeLease()
    ;(misplaced.lease as any).__leasePath = join(makeRoot('elsewhere'), 'browser.lease.json')
    const proof = proveLeaseOwnership(misplaced.lease, { processInspector: deadInspector().inspector })
    expect(proof.problems.join('; ')).toContain('registered outside its root run directory')
  })

  it('validates the temporary root and the DevToolsActivePort agreement', () => {
    const outside = makeLease({ profileDir: '/etc', markerRunId: null })
    ;(outside.lease as any).__leasePath = outside.leasePath
    expect(proveLeaseOwnership(outside.lease, { processInspector: deadInspector().inspector }).problems.join('; '))
      .toContain('profile directory is outside the temporary root')

    const missing = makeLease({ profileDir: join(makeRoot('missing'), 'not-created') })
    rmSync(missing.profileDir, { recursive: true, force: true })
    ;(missing.lease as any).__leasePath = missing.leasePath
    expect(proveLeaseOwnership(missing.lease, { processInspector: deadInspector().inspector }).problems.join('; '))
      .toContain('ownership marker is missing')

    const fileProfile = join(makeRoot('file-profile'), 'profile')
    writeFileSync(fileProfile, 'x')
    const file = makeLease({ profileDir: fileProfile, markerRunId: null, skipCreate: true })
    ;(file.lease as any).__leasePath = file.leasePath
    expect(proveLeaseOwnership(file.lease, { processInspector: deadInspector().inspector }).problems.join('; '))
      .toContain('outside the temporary root')

    const symlinkRoot = makeRoot('symlink-profile')
    const real = join(symlinkRoot, 'real')
    mkdirSync(real)
    writeFileSync(join(real, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'run-1' }))
    const link = join(symlinkRoot, 'link')
    makeLink(real, link)
    const linked = makeLease({ profileDir: link, markerRunId: null, skipCreate: true })
    ;(linked.lease as any).__leasePath = linked.leasePath
    expect(proveLeaseOwnership(linked.lease, { processInspector: deadInspector().inspector }).problems.join('; '))
      .toContain('outside the temporary root')

    const mismatch = makeLease()
    writeFileSync(join(mismatch.profileDir, 'DevToolsActivePort'), '9223\n/devtools/browser/other\n')
    ;(mismatch.lease as any).__leasePath = mismatch.leasePath
    const mismatched = proveLeaseOwnership(mismatch.lease, { processInspector: deadInspector().inspector })
    expect(mismatched.problems.join('; ')).toContain('DevToolsActivePort names port 9223')
    expect(mismatched.problems.join('; ')).toContain('DevToolsActivePort names WebSocket path /devtools/browser/other')
  })

  it('reports an unavailable group and a live main that is not the group leader', () => {
    const unavailable = makeLease()
    ;(unavailable.lease as any).__leasePath = unavailable.leasePath
    const failing = createFakeInspector({ groupFailure: 'pgrep is not permitted' })
    const missingGroup = proveLeaseOwnership(unavailable.lease, { processInspector: failing.inspector })
    expect(missingGroup.ok).toBe(false)
    expect(missingGroup.unavailableProblems).toContain('pgrep is not permitted')

    const leader = makeLease()
    ;(leader.lease as any).__leasePath = leader.leasePath
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + leader.profileDir] })
    fake.setGroup(900, [])
    const proof = proveLeaseOwnership(leader.lease, { processInspector: fake.inspector })
    expect(proof.mainAlive).toBe(true)
    expect(proof.problems.join('; ')).toContain('not the recorded process group leader')
  })

  it('requires every remaining group member to prove or be a known census record', () => {
    const unknownLease = makeLease()
    ;(unknownLease.lease as any).__leasePath = unknownLease.leasePath
    const unknown = createFakeInspector()
    unknown.setProcess(888, { alive: true, startTime: 'S2', instanceId: 'i2', argv: ['foreign'] })
    unknown.setGroup(900, [888])
    expect(proveLeaseOwnership(unknownLease.lease, { processInspector: unknown.inspector }).problems.join('; '))
      .toContain('no process group member proves this profile directory')

    // A census-only descendant from a legacy lease is reported as UNKNOWN but
    // still counts as a known group member.
    const knownLease = makeLease({
      schemaVersion: 2,
      processes: [{ pid: 888, startTime: 'S2', token: unknownLease.profileDir, origin: 'descendant', proof: null }],
    })
    ;(knownLease.lease as any).__leasePath = knownLease.leasePath
    const known = createFakeInspector()
    known.setProcess(888, { alive: true, startTime: 'S2', argv: ['helper'] })
    known.setGroup(900, [888])
    expect(proveLeaseOwnership(knownLease.lease, { processInspector: known.inspector }).ok).toBe(true)
  })

  it('accepts fallback inspector, token, lineage and start-time shapes', () => {
    const lineage = makeLease({
      mainProcess: { pid: 900, startTime: 'S', instanceId: 'i', proof: 'lineage' },
      processes: [{ pid: 901, startTime: 5, instanceId: 'i2', proof: 'lineage' }],
    })
    ;(lineage.lease as any).__leasePath = lineage.leasePath
    const proof = proveLeaseOwnership(lineage.lease, { inspector: deadInspector().inspector })
    expect(proof.ownership.records[0]).toMatchObject({ origin: 'main', proof: 'lineage' })
    expect(proof.ownership.records[1]).toMatchObject({ origin: 'descendant', startTime: null })

    const emptyPath = makeLease({ profileDir: '', skipCreate: true, markerRunId: null, pid: null, port: null, state: 'launching' })
    ;(emptyPath.lease as any).__leasePath = emptyPath.leasePath
    const empty = proveLeaseOwnership(emptyPath.lease, { processInspector: deadInspector().inspector })
    expect(empty.problems.join('; ')).toContain('profile directory is outside the temporary root')
    expect(empty.ownership.records).toEqual([])

    const nonString = makeLease({ pid: null, port: null, state: 'launching' })
    ;(nonString.lease as any).profileDir = 7
    ;(nonString.lease as any).__leasePath = nonString.leasePath
    expect(proveLeaseOwnership(nonString.lease, { processInspector: deadInspector().inspector }).problems.join('; '))
      .toContain('profile directory is outside the temporary root')

    const fromDevTools = makeLease({ port: null, state: 'launching', browserWsPath: null })
    writeFileSync(join(fromDevTools.profileDir, 'DevToolsActivePort'), '9333\n/devtools/browser/from-file\n')
    ;(fromDevTools.lease as any).__leasePath = fromDevTools.leasePath
    expect(proveLeaseOwnership(fromDevTools.lease, { processInspector: deadInspector().inspector })).toMatchObject({
      ok: true,
      port: 9333,
      browserWsPath: '/devtools/browser/from-file',
    })

    const reasonless = makeLease()
    ;(reasonless.lease as any).__leasePath = reasonless.leasePath
    const failing = {
      isAlive: () => true,
      listGroup: () => ({ available: false, pids: [], reason: null }),
      listMatching: () => ({ available: false, matches: [], reason: null }),
      listeningPids: () => ({ available: false, pids: [], reason: null }),
      readIdentity: () => ({ available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }),
    }
    const unavailable = proveLeaseOwnership(reasonless.lease, { processInspector: failing })
    expect(unavailable.unavailableProblems).toContain('process group enumeration is unavailable')
    expect(unavailable.problems.join('; ')).toContain('the process could not be inspected')

    const zeroPgid = makeLease({ pgid: null })
    ;(zeroPgid.lease as any).__leasePath = zeroPgid.leasePath
    expect(proveLeaseOwnership(zeroPgid.lease, { processInspector: deadInspector().inspector }).ok).toBe(true)
  })

  it('skips null and invalid durable process entries', () => {
    const lease = makeLease({ processes: [null, { pid: 'bad' }, { pid: -1 }, { pid: 901, startTime: 'S9' }] })
    ;(lease.lease as any).__leasePath = lease.leasePath
    const proof = proveLeaseOwnership(lease.lease, { processInspector: deadInspector().inspector })
    expect(proof.ok).toBe(true)
    expect(proof.ownership.records.map((record: any) => record.pid)).toEqual([900, 901])
  })
})

describe('reapRunDir', () => {
  it('returns no results for a missing or unreadable run directory', async () => {
    expect(await reapRunDir(join(makeRoot('missing'), 'run-x'))).toEqual([])
    const file = join(makeRoot('run-file'), 'run.json')
    writeFileSync(file, '{}')
    expect(await reapRunDir(file)).toEqual([])
  })

  it('reports invalid JSON, young and live-owner leases without touching them', async () => {
    const root = makeRoot('reap-skip')
    const invalidDir = join(root, 'run-invalid')
    mkdirSync(invalidDir)
    writeFileSync(join(invalidDir, 'bad.lease.json'), '{')
    const invalid = await reapRunDir(invalidDir)
    expect(invalid[0]).toMatchObject({ status: 'unverified', reason: 'the lease file is not valid JSON' })

    const young = makeLease({ createdAt: new Date().toISOString() })
    const youngResult = await reapRunDir(young.runDir, { maxAgeMs: 60_000, processInspector: deadInspector().inspector })
    expect(youngResult[0]).toMatchObject({ status: 'skipped', reason: 'younger than maxAgeMs' })

    const live = makeLease({ extra: { ownerPid: process.pid } })
    const liveResult = await reapRunDir(live.runDir, { processInspector: deadInspector().inspector })
    expect(liveResult[0]).toMatchObject({ status: 'skipped', reason: 'owning run ' + String(process.pid) + ' is still alive' })
    const forced = await reapRunDir(live.runDir, { force: true, processInspector: deadInspector().inspector })
    expect(forced[0]?.status).toBe('reaped')
  })

  it('reaps a proven lease and removes the profile and lease only after closure', async () => {
    const lease = makeLease()
    const result = await reapRunDir(lease.runDir, { processInspector: deadInspector().inspector, signalSink: createFakeSignalSink() })
    expect(result[0]).toMatchObject({ status: 'reaped', outcome: CleanupOutcome.VERIFIED_CLEAN })
    expect(existsSync(lease.profileDir)).toBe(false)
    expect(existsSync(lease.leasePath)).toBe(false)
  })

  it('rejects cleanup artifacts swapped after the proof', async () => {
    const symlinked = makeLease()
    const backup = symlinked.profileDir + '-real'
    const sink = createFakeSignalSink({
      onSignal: () => {
        // The proof already read the marker; replace the directory before the
        // removal re-validation runs.
        try { renameSyncCompat(symlinked.profileDir, backup) } catch { /* ignore */ }
        try { makeLink(backup, symlinked.profileDir) } catch { /* ignore */ }
      },
    })
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + symlinked.profileDir] })
    fake.setGroup(900, [900])
    const symlinkResult = await reapRunDir(symlinked.runDir, {
      processInspector: fake.inspector,
      signalSink: createFakeSignalSink({ onSignal: (pid, signal) => {
        sink.sendPid(pid, signal)
        if (signal === 'SIGTERM') {
          fake.removeProcess(pid)
          fake.setGroup(pid, [])
        }
      } }),
      termTimeoutMs: 50,
      killTimeoutMs: 50,
    })
    expect(symlinkResult[0].errors.join(' ')).toContain('no longer provably inside the temporary root')

    const marker = makeLease()
    const markerResult = await reapRunDir(marker.runDir, {
      processInspector: deadInspector().inspector,
      signalSink: createFakeSignalSink({ onSignal: () => {
        writeFileSync(join(marker.profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'other' }))
      } }),
      termTimeoutMs: 50,
    })
    // No live pid to signal, so the mutator never ran; the clean path wins.
    expect(markerResult[0].status).toBe('reaped')
  })

  it('reports a profile removal failure and keeps the lease as proof', async () => {
    const lease = makeLease()
    const parent = lease.profileDir.split('/').slice(0, -1).join('/')
    const result = await reapRunDir(lease.runDir, {
      processInspector: deadInspector().inspector,
      signalSink: createFakeSignalSink(),
      termTimeoutMs: 50,
    })
    // The profile is removed cleanly; now force a removal error by restoring
    // the profile and making its parent read-only before a second reap.
    const restored = makeLease()
    const chromeRoot = dirname(restored.profileDir)
    const unblock = blockMutations({ directory: chromeRoot, lockedFile: join(restored.profileDir, '.fusion-e2e-owner.json') })
    const failed = await reapRunDir(restored.runDir, { processInspector: deadInspector().inspector, signalSink: createFakeSignalSink() })
    unblock()
    expect(result[0].status).toBe('reaped')
    expect(failed[0].status).toBe('residual')
    expect(failed[0].outcome).toBe(CleanupOutcome.CLEANUP_ERROR)
    expect(failed[0].errors.join(' ')).toContain('still exists after its removal was attempted')
    expect(existsSync(restored.leasePath)).toBe(true)
    void parent
  })

  it('reports an unverifiable listener enumeration and a lease that vanishes before preservation', async () => {
    const unavailable = makeLease()
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + unavailable.profileDir] })
    fake.setGroup(900, [900])
    const result = await reapRunDir(unavailable.runDir, {
      processInspector: fake.inspector,
      signalSink: createFakeSignalSink({ onSignal: (pid, signal) => {
        fake.failListener('lsof denied')
        if (signal === 'SIGTERM') fake.removeProcess(pid)
      } }),
      termTimeoutMs: 50,
      killTimeoutMs: 50,
    })
    expect(result[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(result[0].errors).toEqual([])

    const vanishing = makeLease()
    const live = createFakeInspector()
    live.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + vanishing.profileDir] })
    live.setGroup(900, [900])
    const vanished = await reapRunDir(vanishing.runDir, {
      processInspector: live.inspector,
      signalSink: createFakeSignalSink({ onSignal: () => { rmSync(vanishing.leasePath, { force: true }) } }),
      termTimeoutMs: 20,
      killTimeoutMs: 20,
    })
    expect(vanished[0].outcome).toBe(CleanupOutcome.RESIDUAL)
  })

  it('reports an unavailable group at closure and a live main that outlives TERM/KILL', async () => {
    const unavailable = makeLease()
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + unavailable.profileDir] })
    fake.setGroup(900, [900])
    const result = await reapRunDir(unavailable.runDir, {
      processInspector: fake.inspector,
      signalSink: createFakeSignalSink({ onSignal: () => { fake.failGroup('pgrep lost the group') } }),
      termTimeoutMs: 10,
      killTimeoutMs: 10,
    })
    expect(result[0].outcome).toBe(CleanupOutcome.UNVERIFIABLE)

    const alive = makeLease()
    const live = createFakeInspector()
    live.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + alive.profileDir] })
    live.setGroup(900, [900])
    const residual = await reapRunDir(alive.runDir, {
      processInspector: live.inspector,
      signalSink: createFakeSignalSink(),
      termTimeoutMs: 10,
      killTimeoutMs: 10,
    })
    expect(residual[0].outcome).toBe(CleanupOutcome.RESIDUAL)
    expect(residual[0].status).toBe('residual')
  })

  it('rejects a marker rewritten after the proof and a lease that cannot be unlinked', async () => {
    const marker = makeLease()
    const markerFake = createFakeInspector()
    markerFake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + marker.profileDir] })
    markerFake.setGroup(900, [900])
    const markerResult = await reapRunDir(marker.runDir, {
      processInspector: markerFake.inspector,
      signalSink: createFakeSignalSink({ onSignal: (pid, signal) => {
        if (signal !== 'SIGTERM') return
        writeFileSync(join(marker.profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'other' }))
        markerFake.removeProcess(pid)
        markerFake.setGroup(pid, [])
      } }),
      termTimeoutMs: 20,
      killTimeoutMs: 20,
    })
    expect(markerResult[0].errors.join(' ')).toContain('no longer names run')
    expect(markerResult[0].outcome).toBe(CleanupOutcome.CLEANUP_ERROR)

    const lease = makeLease()
    const leaseFake = createFakeInspector()
    leaseFake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + lease.profileDir] })
    leaseFake.setGroup(900, [900])
    let unblock = () => {}
    const leaseResult = await reapRunDir(lease.runDir, {
      processInspector: leaseFake.inspector,
      signalSink: createFakeSignalSink({ onSignal: (pid, signal) => {
        if (signal !== 'SIGTERM') return
        unblock()
        unblock = blockMutations({ directory: lease.runDir, lockedFile: lease.leasePath })
        leaseFake.removeProcess(pid)
        leaseFake.setGroup(pid, [])
      } }),
      termTimeoutMs: 20,
      killTimeoutMs: 20,
    })
    unblock()
    expect(leaseResult[0].errors.join(' ')).toMatch(/EACCES|EPERM|Permission denied|operation not permitted/)
    expect(leaseResult[0].outcome).toBe(CleanupOutcome.CLEANUP_ERROR)
  })

  it('skips removal when the profile is already gone after the proof', async () => {
    const lease = makeLease()
    const fake = createFakeInspector()
    fake.setProcess(900, { alive: true, startTime: 'Mon Dec 1 18:00:00 2026', instanceId: 'i1', argv: ['chrome', '--user-data-dir=' + lease.profileDir] })
    fake.setGroup(900, [900])
    const result = await reapRunDir(lease.runDir, {
      processInspector: fake.inspector,
      signalSink: createFakeSignalSink({ onSignal: (pid, signal) => {
        if (signal !== 'SIGTERM') return
        rmSync(lease.profileDir, { recursive: true, force: true })
        fake.removeProcess(pid)
        fake.setGroup(pid, [])
      } }),
      termTimeoutMs: 20,
      killTimeoutMs: 20,
    })
    expect(result[0].status).toBe('reaped')
    expect(existsSync(lease.leasePath)).toBe(false)
  })

  it('reports a matching DevTools path that keeps the endpoint residual', async () => {
    const lease = makeLease()
    const { createServer } = await import('node:http')
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + (lease.lease.browserWsPath ?? '') }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    try {
      const portLease = makeLease({ port, browserWsPath: '/devtools/browser/abc' })
      const result = await reapRunDir(portLease.runDir, {
        processInspector: deadInspector().inspector,
        signalSink: createFakeSignalSink(),
        termTimeoutMs: 20,
        killTimeoutMs: 20,
      })
      expect(result[0].outcome).toBe(CleanupOutcome.RESIDUAL)
      expect(result[0].status).toBe('residual')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})

/** Rename helper kept explicit for the symlink swap test. */
function renameSyncCompat(from: string, to: string): void {
  rmSync(to, { recursive: true, force: true })
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { renameSync } = require('node:fs') as typeof import('node:fs')
  renameSync(from, to)
}

describe('reapStaleBrowserRuns', () => {
  it('returns an empty summary for a missing or unreadable registry root', async () => {
    const missing = await reapStaleBrowserRuns({ registryRoot: join(makeRoot('missing'), 'registry') })
    expect(missing).toMatchObject({ scannedRuns: 0, reaped: [], ok: true })
    const file = join(makeRoot('registry-file'), 'registry')
    writeFileSync(file, 'x')
    const unreadable = await reapStaleBrowserRuns({ registryRoot: file })
    expect(unreadable).toMatchObject({ scannedRuns: 0, ok: true })
  })

  it('skips unrelated entries, young runs and live owners', async () => {
    const root = makeRoot('registry-scan')
    mkdirSync(join(root, 'not-a-run'))
    const young = join(root, 'run-young')
    mkdirSync(young)
    writeFileSync(join(young, 'run.json'), JSON.stringify({ runId: 'young', ownerPid: 999999, startedAt: new Date().toISOString() }))
    const live = join(root, 'run-live')
    mkdirSync(live)
    writeFileSync(join(live, 'run.json'), JSON.stringify({ runId: 'live', ownerPid: process.pid, startedAt: new Date(0).toISOString() }))
    const summary = await reapStaleBrowserRuns({ registryRoot: root, maxAgeMs: 60_000 })
    expect(summary.scannedRuns).toBe(2)
    expect(summary.skipped.map(entry => entry.reason)).toEqual(expect.arrayContaining(['younger than maxAgeMs', 'owning run ' + String(process.pid) + ' is alive']))
    expect(await reapStaleBrowserRuns({ registryRoot: root, maxAgeMs: 0, force: true })).toMatchObject({ ok: true })
  })

  it('uses the default registry root and tolerates a run without startedAt', async () => {
    const root = makeRoot('registry-default')
    const previous = process.env.FUSION_E2E_REGISTRY_ROOT
    try {
      process.env.FUSION_E2E_REGISTRY_ROOT = join(root, 'missing')
      expect(await reapStaleBrowserRuns({})).toMatchObject({ scannedRuns: 0, ok: true })
    } finally {
      if (previous === undefined) delete process.env.FUSION_E2E_REGISTRY_ROOT
      else process.env.FUSION_E2E_REGISTRY_ROOT = previous
    }
    const registry = join(root, 'registry')
    const runDir = join(registry, 'run-undated')
    mkdirSync(runDir, { recursive: true })
    writeFileSync(join(runDir, 'run.json'), JSON.stringify({ runId: 'undated', ownerPid: 999999 }))
    const summary = await reapStaleBrowserRuns({ registryRoot: registry, maxAgeMs: 60_000 })
    expect(summary.scannedRuns).toBe(1)
    expect(summary.removedRunDirs).toContain(runDir)
  })

  it('reaps a lease whose process group falls back to the lease pid', async () => {
    const lease = makeLease({ pgid: null })
    const result = await reapRunDir(lease.runDir, { processInspector: deadInspector().inspector, signalSink: createFakeSignalSink() })
    expect(result[0]).toMatchObject({ status: 'reaped', pgid: lease.lease.pid })
  })

  it('reaps a stale run and removes an empty run directory', async () => {
    const root = makeRoot('registry-reap')
    const runDir = join(root, 'run-stale')
    mkdirSync(runDir)
    writeFileSync(join(runDir, 'run.json'), JSON.stringify({ runId: 'stale', ownerPid: 999999, startedAt: new Date(0).toISOString() }))
    const lease = makeLease()
    // Move the prepared lease into the scanned run directory.
    writeFileSync(join(runDir, 'browser.lease.json'), JSON.stringify({ ...lease.lease, rootRunDir: runDir }))
    const summary = await reapStaleBrowserRuns({
      registryRoot: root,
      maxAgeMs: 0,
      processInspector: deadInspector().inspector,
      signalSink: createFakeSignalSink(),
    })
    expect(summary.reaped).toHaveLength(1)
    expect(summary.removedRunDirs).toContain(runDir)
    expect(existsSync(runDir)).toBe(false)
  })
})
