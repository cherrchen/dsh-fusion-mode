/**
 * Coverage for the pure helpers extracted from browser.mjs and cdp.mjs.
 *
 * Every helper keeps the exact body and is called from the original site; these
 * cases feed the guard inputs that a live OS/browser cannot produce (non-Error
 * throws, absent optional fields, already-recorded pending pids, synthetic
 * closure samples) without changing production behavior.
 *
 * @module tests/engineering/m8e-eng-browser-extracted
 */

import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blockMutations } from '../fixtures/mutation-block.mjs'
import {
  addUniquePid,
  attemptForDecision,
  auditMainStatus,
  cdpConnectFailureReason,
  CleanupOutcome,
  clearIntervalIfSet,
  clearTimerIfSet,
  cleanReapedArtifacts,
  closureOutcome,
  endpointReleaseFailure,
  errorText,
  hostEntryLabel,
  launchFailureMessage,
  leaseChromeCommand,
  mainProofProblem,
  mergeHostFailureDetails,
  nullableValue,
  outcomeForEvidence,
  appendHostLivenessError,
  parseDevToolsActivePortParts,
  reapedStatusClean,
  runHostReadyFinish,
  runHostReadyScan,
  pendingSnapshotRecorded,
  pushUnverifiedReason,
  preserveLeaseCleanup,
  realpathInsideTemporaryRoot,
  recordedDevToolsPort,
  registryRootOf,
  serverPortOf,
  signalDecisionFor,
  terminateTrackedChild,
} from '../../scripts/e2e/browser.mjs'
import { closedSessionMessage } from '../../scripts/e2e/cdp.mjs'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try { chmodSync(dir, 0o755) } catch { /* gone */ }
    rmSync(dir, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
})

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix + '-'))
  dirs.push(dir)
  return dir
}

describe('error and option helpers', () => {
  it('renders Error, non-Error and empty throws', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('string failure')).toBe('string failure')
    expect(errorText({ code: 'E' })).toBe('[object Object]')
    expect(errorText(null)).toBe('null')
    expect(errorText(undefined)).toBe('undefined')
  })

  it('appends a pid once', () => {
    const list: number[] = []
    expect(addUniquePid(list, 1)).toEqual([1])
    expect(addUniquePid(list, 1)).toEqual([1])
    addUniquePid(list, 2)
    expect(list).toEqual([1, 2])
  })

  it('renders ports, timers and nullable evidence fields', () => {
    expect(serverPortOf({ port: 1234 })).toBe(1234)
    expect(serverPortOf(null)).toBe(0)
    expect(serverPortOf(1)).toBe(0)
    const timer = setTimeout(() => undefined, 1000)
    expect(clearTimerIfSet(timer)).toBeUndefined()
    expect(clearTimerIfSet(null)).toBeUndefined()
    const poll = setInterval(() => undefined, 1000)
    expect(clearIntervalIfSet(poll)).toBeUndefined()
    expect(clearIntervalIfSet(null)).toBeUndefined()
    expect(nullableValue(undefined)).toBeNull()
    expect(nullableValue(0)).toBe(0)
  })

  it('selects the lease chrome command', () => {
    expect(leaseChromeCommand(undefined)).toBeNull()
    expect(leaseChromeCommand({})).toBeNull()
    expect(leaseChromeCommand({ command: 'chrome' })).toBe('chrome')
  })

  it('renders failure messages for Error and non-Error causes', () => {
    expect(launchFailureMessage('phase', new Error('boom'))).toBe('the managed Chrome for phase failed to start: boom')
    expect(launchFailureMessage('phase', 'raw')).toBe('the managed Chrome for phase failed to start: raw')
    expect(cdpConnectFailureReason(new Error('refused'))).toBe('the browser-level CDP socket could not connect: refused')
    expect(cdpConnectFailureReason('raw')).toBe('the browser-level CDP socket could not connect: raw')
  })

  it('merges Host failure details, labels and proof problems', () => {
    const report = { ok: false, outcome: 'RESIDUAL' }
    expect(mergeHostFailureDetails({ details: { cause: 'x' } }, report)).toEqual({ cause: 'x', report, outcome: 'RESIDUAL' })
    expect(mergeHostFailureDetails({}, report)).toEqual({ report, outcome: 'RESIDUAL' })
    expect(hostEntryLabel({ label: 'web' }, { label: 'meta' })).toBe('web')
    expect(hostEntryLabel({ label: undefined }, { label: 'meta' })).toBe('meta')
    expect(mainProofProblem(null)).toBe('the recorded process instance cannot be re-proven')
    expect(mainProofProblem('changed')).toBe('changed')
    expect(registryRootOf({})).toContain('fusion-e2e-runs')
    expect(registryRootOf({ registryRoot: '/tmp/x' })).toBe('/tmp/x')
  })

  it('reports the recorded main audit status with an empty fallback', () => {
    expect(auditMainStatus(new Map(), 10)).toBe('unknown')
    expect(auditMainStatus(new Map([[10, { status: 'exited' }]]), 10)).toBe('exited')
  })

  it('runs Host-ready finish and scan actions exactly once', () => {
    const state = { finished: false }
    const actions: string[] = []
    runHostReadyFinish(state, () => actions.push('finish'))
    runHostReadyFinish(state, () => actions.push('finish-again'))
    runHostReadyScan(state, () => actions.push('scan'))
    expect(actions).toEqual(['finish'])
    const fresh = { finished: false }
    runHostReadyScan(fresh, () => actions.push('scan-first'))
    expect(fresh.finished).toBe(false)
    expect(actions).toEqual(['finish', 'scan-first'])
  })

  it('records a Host liveness error only for a survivor and classifies reaped statuses', () => {
    const survivor: any = { processExited: false, errors: [] }
    appendHostLivenessError(survivor, { label: 'web', pid: 7 })
    expect(survivor.errors).toEqual(['the web Host process 7 is still alive after TERM and KILL'])
    const exited: any = { processExited: true, errors: [] }
    appendHostLivenessError(exited, { label: 'web', pid: 7 })
    expect(exited.errors).toEqual([])
    expect(reapedStatusClean('reaped')).toBe(true)
    expect(reapedStatusClean('metadata-only')).toBe(true)
    expect(reapedStatusClean('residual')).toBe(false)
  })

  it('drops an already-recorded pending pid and keeps an unrecorded one', () => {
    const pending = new Set([1, 2])
    const records = new Map([[1, { pid: 1 }]])
    expect(pendingSnapshotRecorded(pending, records, 1)).toBe(true)
    expect(pending.has(1)).toBe(false)
    expect(pendingSnapshotRecorded(pending, records, 2)).toBe(false)
    expect(pending.has(2)).toBe(true)
  })

  it('records an unverified reason only when the platform supplied one', () => {
    const decision: any = { unverifiedPids: [], warnings: [] }
    pushUnverifiedReason(decision, 'pg', 5, { reason: 'changed' })
    expect(decision.unverifiedPids).toEqual([5])
    expect(decision.warnings).toEqual(['[pg] refusing to signal pid 5: changed'])
    pushUnverifiedReason(decision, 'pg', 6, { reason: null })
    expect(decision.unverifiedPids).toEqual([5, 6])
    expect(decision.warnings).toHaveLength(1)
  })

  it('renders the empty and group ownership decisions', () => {
    const empty = signalDecisionFor('SIGTERM', undefined, () => { throw new Error('must not escalate') })
    expect(empty).toEqual({ signal: 'SIGTERM', mode: 'none', groupSignalled: false, signalledPids: [], unknownPids: [], unverifiedPids: [], exitedPids: [], enumerationAvailable: true, warnings: [], errors: [] })
    const escalated = signalDecisionFor('SIGKILL', 7, () => ({ signal: 'SIGKILL', mode: 'known-pids' }))
    expect(escalated).toEqual({ signal: 'SIGKILL', mode: 'known-pids' })
    expect(attemptForDecision({ signal: 'SIGTERM', groupSignalled: true, mode: 'none' }, 9)).toEqual({ signal: 'SIGTERM', mode: 'process-group', pgid: 9 })
    expect(attemptForDecision({
      signal: 'SIGTERM', groupSignalled: false, mode: 'known-pids', signalledPids: [1], unknownPids: [2], unverifiedPids: [3], enumerationAvailable: true,
    }, 9)).toEqual({ signal: 'SIGTERM', mode: 'known-pids', pids: [1], unknownPids: [2], unverifiedPids: [3], enumerationAvailable: true })
  })

  it('classifies every endpoint release deadline shape', () => {
    const report: any = { enumerationAvailable: true, unknownPids: [], unverifiedPids: [], errors: [] }
    const base = { available: true, released: false, verifiedPids: [], unverifiedPids: [] }
    expect(endpointReleaseFailure(report, 1, { ...base, verifiedPids: [4] }, '/ws', false)).toBe(false)
    expect(report.errors.at(-1)).toContain('by pid(s) 4')
    expect(endpointReleaseFailure(report, 1, { ...base }, '/ws', true)).toBe(false)
    expect(report.errors.at(-1)).toContain('original WebSocket path still answers')
    const unavailable: any = { enumerationAvailable: true, unknownPids: [], unverifiedPids: [], errors: [] }
    expect(endpointReleaseFailure(unavailable, 1, { available: false, released: false, verifiedPids: [], unverifiedPids: [], reason: 'denied' }, '/ws', false)).toBe(false)
    expect(unavailable.enumerationAvailable).toBe(false)
    const unverified: any = { enumerationAvailable: true, unknownPids: [], unverifiedPids: [], errors: [] }
    expect(endpointReleaseFailure(unverified, 1, { available: true, released: false, verifiedPids: [], unverifiedPids: [5, 6] }, '/ws', false)).toBe(false)
    expect(unverified.unverifiedPids).toEqual([5, 6])
    const fallback: any = { enumerationAvailable: true, unknownPids: [], unverifiedPids: [5], errors: [] }
    expect(endpointReleaseFailure(fallback, 1, { available: true, released: false, verifiedPids: [], unverifiedPids: [] }, '/served', false)).toBe(false)
    expect(fallback.errors.at(-1)).toContain('/served')
  })

  it('reads the recorded port from the profile only for an unset endpoint', () => {
    expect(recordedDevToolsPort(1, '/p', () => { throw new Error('must not read') })).toBeNull()
    expect(recordedDevToolsPort(0, '', () => { throw new Error('must not read') })).toBeNull()
    expect(recordedDevToolsPort(0, '/p', dir => ({ port: 9, dir }))).toEqual({ port: 9, dir: '/p' })
  })

  it('parses the two DevToolsActivePort parts including absent lines', () => {
    expect(parseDevToolsActivePortParts(undefined, undefined, '')).toBeNull()
    expect(parseDevToolsActivePortParts('9222', undefined, '9222')).toBeNull()
    expect(parseDevToolsActivePortParts('9222', '/devtools/browser/x', 'raw')).toEqual({ port: 9222, browserWsPath: '/devtools/browser/x', raw: 'raw' })
    expect(parseDevToolsActivePortParts('0', '/devtools/browser/x', '')).toBeNull()
    expect(parseDevToolsActivePortParts('70000', '/devtools/browser/x', '')).toBeNull()
    expect(parseDevToolsActivePortParts('9222', '/json', '')).toBeNull()
  })

  it('resolves a path against the temporary root with a throwing realpath', () => {
    const root = makeDir('realpath-root')
    expect(realpathInsideTemporaryRoot(root, join(root, 'x'), p => p)).toBe(true)
    expect(realpathInsideTemporaryRoot(root, root, p => p)).toBe(false)
    expect(realpathInsideTemporaryRoot(root, '/elsewhere', p => p)).toBe(false)
    expect(realpathInsideTemporaryRoot(root, join(root, 'x'), () => { throw new Error('EACCES') })).toBe(false)
  })

  it('renders a closed CDP send message with and without a recorded reason', () => {
    expect(closedSessionMessage('Page.enable', 'gone')).toBe('cannot send Page.enable: gone')
    expect(closedSessionMessage('Page.enable', null)).toBe('cannot send Page.enable: session already closed')
    expect(closedSessionMessage('Page.enable', undefined)).toBe('cannot send Page.enable: session already closed')
  })
})

class FakeChild extends EventEmitter {
  pid: number | undefined
  exitCode: number | null = null
  signalCode: string | null = null
  kills: string[] = []
  onKill: ((signal: string) => void) | null = null
  constructor(pid: number | undefined) { super(); this.pid = pid }
  kill(signal: string): boolean {
    this.kills.push(signal)
    if (this.onKill !== null) this.onKill(signal)
    else this.exit(null, signal)
    return true
  }
  exit(code: number | null, signal: string | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }
}

describe('terminateTrackedChild', () => {
  it('handles absent, failed and already-exited children', async () => {
    expect(await terminateTrackedChild(null)).toMatchObject({ exited: true, forced: false, code: null })
    expect(await terminateTrackedChild(undefined)).toMatchObject({ exited: true })
    expect(await terminateTrackedChild(new FakeChild(undefined))).toMatchObject({ exited: true, spawnFailed: true })
    const exited = new FakeChild(10)
    exited.exit(3, null)
    expect(await terminateTrackedChild(exited)).toEqual({ label: 'child', exited: true, forced: false, code: 3, signal: null })
  })

  it('escalates TERM through KILL and reports a survivor', async () => {
    const term = new FakeChild(11)
    term.onKill = signal => { if (signal === 'SIGTERM') term.exit(null, 'SIGTERM') }
    expect(await terminateTrackedChild(term, { label: 'phase', timeoutMs: 100 })).toMatchObject({ label: 'phase', exited: true, code: null, signal: 'SIGTERM' })
    const stubborn = new FakeChild(12)
    stubborn.onKill = () => {}
    const report = await terminateTrackedChild(stubborn, { timeoutMs: 0 })
    expect(report).toMatchObject({ exited: false, forced: true })
    expect(stubborn.kills).toContain('SIGTERM')
    expect(stubborn.kills).toContain('SIGKILL')
  })
})

describe('outcome helpers', () => {
  it('maps every evidence shape to one cleanup outcome', () => {
    const base = { enumerationAvailable: true, unverifiedPids: [], mainExited: true, groupPids: [], endpointReleased: true }
    expect(outcomeForEvidence({ ...base, unexpected: true })).toBe(CleanupOutcome.CLEANUP_ERROR)
    expect(outcomeForEvidence({ ...base, enumerationAvailable: false })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(outcomeForEvidence({ ...base, unverifiedPids: [1] })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(outcomeForEvidence({ ...base, mainExited: false })).toBe(CleanupOutcome.RESIDUAL)
    expect(outcomeForEvidence({ ...base, groupPids: [1] })).toBe(CleanupOutcome.RESIDUAL)
    expect(outcomeForEvidence({ ...base, endpointReleased: false })).toBe(CleanupOutcome.RESIDUAL)
    expect(outcomeForEvidence({ ...base, timedOut: true })).toBe(CleanupOutcome.RESIDUAL)
    expect(outcomeForEvidence({ ...base, removalFailed: true })).toBe(CleanupOutcome.CLEANUP_ERROR)
    expect(outcomeForEvidence(base)).toBe(CleanupOutcome.VERIFIED_CLEAN)
  })

  it('maps every synthetic closure sample to one outcome', () => {
    const process = { mainStatus: 'exited', groupPids: [], verifiedPids: [], unknownPids: [], unverifiedPids: [], enumerationAvailable: true }
    const listener = { released: true, available: true, verifiedPids: [], unverifiedPids: [] }
    const base = { process, listener, residualPids: [], unverifiedPids: [], matchingCdp: false, enumerationAvailable: true, clean: true }
    expect(closureOutcome({ ...base, enumerationAvailable: false })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(closureOutcome({ ...base, unverifiedPids: [1] })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(closureOutcome({ ...base, process: { ...process, mainStatus: 'unknown' } })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(closureOutcome({ ...base, process: { ...process, mainStatus: 'unverifiable' } })).toBe(CleanupOutcome.UNVERIFIABLE)
    expect(closureOutcome({ ...base, process: { ...process, mainStatus: 'verified' } })).toBe(CleanupOutcome.RESIDUAL)
    expect(closureOutcome({ ...base, clean: false })).toBe(CleanupOutcome.RESIDUAL)
    expect(closureOutcome({ ...base, residualPids: [1] })).toBe(CleanupOutcome.RESIDUAL)
    expect(closureOutcome({ ...base, matchingCdp: true })).toBe(CleanupOutcome.RESIDUAL)
    expect(closureOutcome({ ...base, listener: { ...listener, released: false } })).toBe(CleanupOutcome.RESIDUAL)
    expect(closureOutcome(base)).toBe(CleanupOutcome.VERIFIED_CLEAN)
  })
})

describe('artifact cleanup helpers', () => {
  it('removes a verified profile and lease, and tolerates a lease without a path', () => {
    const root = makeDir('clean-artifacts')
    const profileDir = join(root, 'profile')
    mkdirSync(profileDir)
    writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'run-1' }))
    const leasePath = join(root, 'browser.lease.json')
    writeFileSync(leasePath, '{}')
    expect(cleanReapedArtifacts({ runId: 'run-1', profileDir, __leasePath: leasePath })).toEqual([])
    expect(existsSync(profileDir)).toBe(false)
    expect(existsSync(leasePath)).toBe(false)
    expect(cleanReapedArtifacts({ runId: 'run-1', profileDir: join(root, 'missing') })).toEqual([])
  })

  it('refuses a swapped marker and a read-only profile, and reports a lease unlink failure', () => {
    const root = makeDir('clean-artifacts-errors')
    const profileDir = join(root, 'profile')
    mkdirSync(profileDir)
    writeFileSync(join(profileDir, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'other' }))
    const leasePath = join(root, 'browser.lease.json')
    writeFileSync(leasePath, '{}')
    const markerErrors = cleanReapedArtifacts({ runId: 'run-1', profileDir, __leasePath: leasePath })
    expect(markerErrors.join(' ')).toContain('no longer names run run-1')
    expect(markerErrors.join(' ')).toContain('still exists after its removal was attempted')

    const readOnlyRoot = makeDir('clean-artifacts-readonly')
    const readOnlyProfile = join(readOnlyRoot, 'profile')
    mkdirSync(readOnlyProfile)
    writeFileSync(join(readOnlyProfile, '.fusion-e2e-owner.json'), JSON.stringify({ runId: 'run-1' }))
    const unblock = blockMutations({ directory: readOnlyRoot, lockedFile: join(readOnlyProfile, '.fusion-e2e-owner.json') })
    const errors = cleanReapedArtifacts({ runId: 'run-1', profileDir: readOnlyProfile, __leasePath: leasePath })
    unblock()
    expect(errors.length).toBeGreaterThan(0)

    const leaseDirRoot = makeDir('clean-artifacts-lease')
    const leaseDir = join(leaseDirRoot, 'lease.json')
    mkdirSync(leaseDir)
    writeFileSync(join(leaseDir, 'nested'), 'x')
    chmodSync(leaseDirRoot, 0o500)
    const leaseErrors = cleanReapedArtifacts({ runId: 'run-1', profileDir: join(leaseDirRoot, 'missing'), __leasePath: leaseDir })
    chmodSync(leaseDirRoot, 0o755)
    expect(leaseErrors.join(' ')).toMatch(/EACCES|Permission denied|EISDIR/)
  })

  it('preserves leave material only when the lease exists and names a run', () => {
    const root = makeDir('preserve-lease')
    const leasePath = join(root, 'browser.lease.json')
    expect(preserveLeaseCleanup({}, { outcome: CleanupOutcome.RESIDUAL })).toBeUndefined()
    expect(preserveLeaseCleanup({ __leasePath: leasePath }, { outcome: CleanupOutcome.RESIDUAL })).toBeUndefined()
    writeFileSync(leasePath, JSON.stringify({ runId: 'run-1', state: 'ready' }))
    preserveLeaseCleanup({ __leasePath: leasePath }, {
      outcome: CleanupOutcome.RESIDUAL,
      reason: 'residual',
      residualPids: [1],
      unverifiedPids: [],
      attempts: [],
      errors: [],
    })
    expect(JSON.parse(readFileSync(leasePath, 'utf8'))).toMatchObject({ state: 'residual' })
    preserveLeaseCleanup({ __leasePath: leasePath }, { outcome: CleanupOutcome.UNVERIFIABLE })
    expect(JSON.parse(readFileSync(leasePath, 'utf8')).state).toBe('unverifiable')
    preserveLeaseCleanup({ __leasePath: leasePath }, { outcome: CleanupOutcome.CLEANUP_ERROR })
    expect(JSON.parse(readFileSync(leasePath, 'utf8')).state).toBe('cleanup-error')
    // A missing residualPids field is preserved as undefined, matching the
    // caller contract that only a residual closure supplies it.
    preserveLeaseCleanup({ __leasePath: leasePath }, { outcome: CleanupOutcome.RESIDUAL })
    expect(JSON.parse(readFileSync(leasePath, 'utf8')).cleanup.residualPids).toEqual([])
  })
})
