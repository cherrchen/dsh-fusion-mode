import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FusionCoordinator, FusionDatabase, FusionStore } from '../../packages/host/dist/index.js'

/**
 * `scripts/e2e/m7-recovery-child.mjs` is the real OS process child of the M7
 * two-fault recovery evidence (PF-12). These cases import one fresh child
 * instance per role with the documented argv against a real built-package
 * SQLite database. A `crash` child really confirms a native start, leaves one
 * pending approval and SIGKILLs itself; a later `recover` child runs the
 * shipped recovery pass and reports the durable outcome. Only the self-SIGKILL
 * and the process exit are captured, because the test runner must survive.
 */
const HOST_MODULE = fileURLToPath(new URL('../../packages/host/dist/index.js', import.meta.url))

const temporary: string[] = []
const kills: string[] = []
const reports: Array<Record<string, unknown>> = []
const realKill = process.kill
const realExit = process.exit
const realArgv = process.argv
let caseCounter = 0

beforeAll(() => {
  process.kill = ((pid: number, signal?: NodeJS.Signals | number) => {
    if (pid === process.pid && signal !== 0) {
      kills.push(typeof signal === 'string' ? signal : String(signal))
      return true
    }
    return realKill(pid, signal as NodeJS.Signals)
  }) as typeof process.kill
  process.exit = ((code?: number) => { throw new Error('EXIT:' + String(code ?? 0)) }) as typeof process.exit
})

afterAll(() => {
  process.kill = realKill
  process.exit = realExit
  process.argv = realArgv
})

beforeEach(() => {
  kills.length = 0
  reports.length = 0
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    const line = args.map(String).join(' ')
    if (line.startsWith('[recovery-child] ')) {
      reports.push(JSON.parse(line.slice('[recovery-child] '.length)) as Record<string, unknown>)
    }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  process.argv = realArgv
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m7-child-'))
  temporary.push(dir)
  return dir
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object')
  return value as Record<string, unknown>
}

async function importChild(args: string[]): Promise<{ error: unknown }> {
  process.argv = ['node', 'm7-recovery-child.mjs', ...args]
  caseCounter += 1
  try {
    await import('../../scripts/e2e/m7-recovery-child.mjs?case=' + String(caseCounter))
    return { error: null }
  } catch (error) {
    return { error }
  }
}

function lastReport(): Record<string, unknown> {
  const report = reports.at(-1)
  if (report === undefined) throw new Error('the recovery child printed no report')
  return report
}

function crashChild(db: string, progress: string): Promise<{ error: unknown }> {
  return importChild(['crash', db, progress])
}

function seedCleanDomain(db: string): void {
  const database = FusionDatabase.open({ path: db })
  try {
    const store = new FusionStore(database)
    const coordinator = new FusionCoordinator({ store, sidekickPreset: null, routing: {} })
    coordinator.ensureLeadDomain('lead-m7-two-faults')
    coordinator.leadTurnStarted('lead-m7-two-faults')
  } finally {
    database.close()
  }
}

type HostScript = {
  authority?: unknown
  boundary?: Record<string, unknown>
  markStartSent?: unknown
  snapshot?: Record<string, unknown>
  recovery?: Record<string, unknown>
  cases?: Array<Record<string, unknown>>
  token?: unknown
}

/** Mount a controlled host double and import one child instance. */
async function importWithHost(args: string[], script: HostScript): Promise<{ error: unknown }> {
  vi.resetModules()
  vi.doMock(HOST_MODULE, () => ({
    FusionCoordinator: class {
      recover(): Record<string, unknown> {
        return script.recovery ?? { scanned: 0, uncertain: 0, unknownEffects: 0, stopped: 0, details: [] }
      }
      ensureLeadDomain(): void {}
      leadTurnStarted(): void {}
      noteUserInput(): void {}
      openStartupRecoveryCase(): unknown { return script.cases?.[0] ?? null }
      authorityOf(): unknown { return script.authority }
      async prepareHandoff(): Promise<Record<string, unknown>> { return { handoffId: 'handoff-1' } }
      async resolveBoundary(): Promise<Record<string, unknown>> { return script.boundary ?? { kind: 'none' } }
      markStartSentSync(): unknown { return script.markStartSent }
      async activationStarted(): Promise<void> {}
      snapshot(): Record<string, unknown> {
        return script.snapshot ?? { collaboration: { phase: 'uncertain', convergence: 'uncertain', reasonCode: 'fault' }, activations: [], effects: [], bindings: [] }
      }
      observationTokenOf(): unknown { return script.token }
      recordApprovalRequest(): void {}
      confirmRecovery(): Record<string, unknown> { return { confirmed: false, replayed: false, reason: 'refused' } }
      beginApprovalDecision(): Record<string, unknown> { return { settle: false, state: 'uncertain', reason: 'refused' } }
    },
    FusionDatabase: class {
      static open(): Record<string, unknown> { return { close: () => undefined } }
    },
    FusionStore: class {
      listApprovals(): Array<Record<string, unknown>> {
        return [{ approvalId: 'approval_occurrence_crash_1', nativeRequestId: 'occurrence-crash-1', state: 'uncertain', epoch: 1 }]
      }
    },
    deriveOperationKey: () => 'operation-key',
    hashPayload: () => 'payload-hash',
  }))
  try {
    return await importChild(args)
  } finally {
    vi.doUnmock(HOST_MODULE)
    vi.resetModules()
  }
}

describe('M7 two-fault recovery child', () => {
  it('refuses an incomplete invocation with exit code 2', async () => {
    process.argv = ['node', 'm7-recovery-child.mjs', 'crash']
    caseCounter += 1
    const error = await import('../../scripts/e2e/m7-recovery-child.mjs?case=' + String(caseCounter)).then(() => null, reason => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('EXIT:2')
  })

  it('leaves one confirmed start, one pending approval and a crash marker', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    const progress = join(dir, 'progress-1.json')
    const crashed = await crashChild(db, progress)
    expect(crashed.error).toBeNull()
    expect(kills).toEqual(['SIGKILL'])
    const written = record(JSON.parse(readFileSync(progress, 'utf8')) as unknown)
    expect(written).toMatchObject({ run: '1', activationId: expect.any(String), effectId: expect.any(String), sidekickSessionId: expect.any(String) })
    const database = FusionDatabase.open({ path: db })
    try {
      const approvals = new FusionStore(database).listApprovals('lead-m7-two-faults')
      expect(approvals.map(approval => approval.approvalId)).toEqual(['approval_occurrence_crash_1'])
      expect(approvals[0]?.state).toBe('pending')
    } finally {
      database.close()
    }
  })

  it('opens, reuses and confirms the recovery case of the first fault', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    await crashChild(db, join(dir, 'progress-1.json'))
    const recovered = await importChild(['recover', db])
    expect(recovered.error).toBeNull()
    const report = lastReport()
    expect(report.report).toMatchObject({ uncertain: 1, stopped: 0 })
    const cases = report.cases as Array<Record<string, unknown>>
    expect(cases).toHaveLength(1)
    expect(report.reused).toEqual([true])
    expect(record(report.stale)).toMatchObject({ confirmed: false, replayed: false })
    expect(record(report.confirmed)).toMatchObject({ confirmed: true, replayed: false })
    expect(record(report.approval)).toMatchObject({ state: 'uncertain', nativeRequestId: 'occurrence-crash-1' })
    expect(record(report.approvalDecision)).toMatchObject({ settle: false })
    expect(record(report.afterConfirm).phase).not.toBe('uncertain')
  })

  it('reports a late confirmation of an earlier occurrence as refused', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    await crashChild(db, join(dir, 'progress-1.json'))
    const first = await importChild(['recover', db])
    expect(first.error).toBeNull()
    const knownCase = record((lastReport().cases as unknown[])[0]).caseId
    const later = await importChild(['recover', db, 'progress-ignored', String(knownCase)])
    expect(later.error).toBeNull()
    const report = lastReport()
    expect(record(report.late).confirmed).toBe(false)
    expect(report.cases).toEqual([])
    expect(report.confirmed).toBeNull()
  })

  it('starts a second fault after the first was confirmed and reports both runs', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    await crashChild(db, join(dir, 'progress-1.json'))
    await importChild(['recover', db])
    const second = await crashChild(db, join(dir, 'progress-2.json'))
    expect(second.error).toBeNull()
    expect(kills).toEqual(['SIGKILL', 'SIGKILL'])
    expect(JSON.parse(readFileSync(join(dir, 'progress-2.json'), 'utf8'))).toMatchObject({ run: '2' })
    const recovered = await importChild(['recover', db])
    expect(recovered.error).toBeNull()
    const report = lastReport()
    expect((report.cases as unknown[]).length).toBeGreaterThan(0)
  })

  it('reports an empty database without inventing a case or approval', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    const recovered = await importChild(['recover', db])
    expect(recovered.error).toBeNull()
    const report = lastReport()
    expect(report.report).toMatchObject({ uncertain: 0, unknownEffects: 0 })
    expect(report.cases).toEqual([])
    expect(report.reused).toEqual([])
    expect(report.stale).toBeNull()
    expect(report.late).toBeNull()
    expect(report.confirmed).toBeNull()
    expect(report.approval).toBeNull()
    expect(report.approvalDecision).toBeNull()
  })

  it('refuses a boundary that is not a start and a start effect that cannot be sent', async () => {
    const dir = tempDir()
    const guards = [
      { boundary: { kind: 'none' }, markStartSent: { effectId: 'e-1' }, message: 'expected start-activation' },
      { boundary: { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } }, markStartSent: null, message: 'the start effect was not finalized as sent' },
    ]
    for (const guard of guards) {
      const outcome = await importWithHost(['crash', join(dir, 'state.sqlite'), join(dir, 'progress.json')], guard)
      expect(outcome.error).toBeInstanceOf(Error)
      expect((outcome.error as Error).message).toContain(guard.message)
    }
    // A start that can be sent records the progress of a binding-less activation.
    const sent = await importWithHost(['crash', join(dir, 'state.sqlite'), join(dir, 'progress-1.json')], {
      boundary: { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } },
      markStartSent: { effectId: 'e-1', activationId: 'a-1', sessionId: 's-1' },
    })
    expect(sent.error).toBeNull()
    expect(kills).toContain('SIGKILL')
    expect(JSON.parse(readFileSync(join(dir, 'progress-1.json'), 'utf8'))).toMatchObject({ run: '1', activationId: 'a-1' })
  })

  it('tolerates an absent authority, case and observation token', async () => {
    const dir = tempDir()
    const outcome = await importWithHost(['recover', join(dir, 'state.sqlite'), join(dir, 'progress.json'), 'recovery-unknown'], {
      recovery: {
        scanned: 2,
        uncertain: 1,
        unknownEffects: 1,
        stopped: 0,
        details: [
          { leadSessionId: 'lead-m7-two-faults', previousPhase: 'lead-active', nextPhase: 'lead-active', actions: [] },
          { leadSessionId: 'lead-m7-two-faults', previousPhase: 'uncertain', nextPhase: 'uncertain', actions: ['native cancellation'] },
        ],
      },
      cases: [],
      token: undefined,
    })
    expect(outcome.error).toBeNull()
    const report = lastReport()
    expect(report.cases).toEqual([])
    expect(report.reused).toEqual([])
    expect(report.stale).toBeNull()
    expect(record(report.late).confirmed).toBe(false)
    expect(record(report.approvalDecision)).toMatchObject({ settle: false })
    expect(report.stateVersion).toBeUndefined()
  })

  it('records an opened case and a pending approval without an authority observation', async () => {
    const dir = tempDir()
    const opened = await importWithHost(['recover', join(dir, 'state.sqlite'), join(dir, 'progress.json')], {
      recovery: {
        scanned: 1,
        uncertain: 1,
        unknownEffects: 0,
        stopped: 0,
        details: [{ leadSessionId: 'lead-m7-two-faults', previousPhase: 'uncertain', nextPhase: 'uncertain', actions: [] }],
      },
      cases: ['recovery-1'],
      authority: undefined,
    })
    expect(opened.error).toBeNull()
    const report = lastReport()
    expect(record((report.cases as unknown[])[0])).toMatchObject({ caseId: 'recovery-1', stateVersion: 0 })
    expect(record(report.stale).confirmed).toBe(false)
    expect(record(report.confirmed).confirmed).toBe(false)

    // The crash role records a pending approval under a binding even when the
    // authority observation is unavailable.
    const crashed = await importWithHost(['crash', join(dir, 'state2.sqlite'), join(dir, 'progress-1.json')], {
      authority: undefined,
      boundary: { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } },
      markStartSent: { effectId: 'e-1', activationId: 'a-1', sessionId: 's-1' },
      snapshot: { bindings: [{ role: 'sidekick', nativeSessionId: 's-1', activationId: 'a-1', userTaskId: 'task-1', batchId: 'batch-1' }] },
    })
    expect(crashed.error).toBeNull()
    expect(kills).toContain('SIGKILL')
  })

  it('scans a healthy domain without opening a recovery case', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    seedCleanDomain(db)
    const recovered = await importChild(['recover', db])
    expect(recovered.error).toBeNull()
    const report = lastReport()
    expect(report.cases).toEqual([])
    expect(record(report.report).scanned).toBeGreaterThan(0)
    expect(report.phase).toBe('lead-active')
    expect(report.confirmed).toBeNull()
  })
})
