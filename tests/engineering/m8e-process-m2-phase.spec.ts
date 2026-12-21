import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `scripts/m2/phase.ts` is one process of the M2 cross-process experiment: it
 * reads M2_MODE/M2_DB/M2_STATE/M2_OUT at module scope and performs exactly one
 * mode per process. These cases import a fresh instance per mode with those
 * variables set, against real SQLite files in temp directories, so the durable
 * seed/verify/crash/Stop paths and the single-writer lock refusals are the
 * production persistence core. Only the two self-termination calls are
 * captured: a SIGKILLed process cannot be a test runner.
 */
const COORDINATOR_MODULE = fileURLToPath(new URL('../../packages/host/src/coordinator.ts', import.meta.url))
const DATABASE_MODULE = fileURLToPath(new URL('../../packages/host/src/infrastructure/persistence/sqlite/database.ts', import.meta.url))

const temporary: string[] = []
const kills: NodeJS.Signals[] = []
const reports: string[] = []
const realKill = process.kill
const realWrite = process.stdout.write
const envKeys = ['M2_MODE', 'M2_DB', 'M2_STATE', 'M2_OUT', 'M2_STATE_TEXT', 'M2_HOLD_LOCK_MS'] as const
let savedEnv: Record<string, string | undefined> = {}

beforeAll(() => {
  process.kill = ((pid: number, signal?: NodeJS.Signals | number) => {
    if (pid === process.pid && signal !== 0) {
      kills.push(typeof signal === 'string' ? signal : String(signal))
      return true
    }
    return realKill(pid, signal as NodeJS.Signals)
  }) as typeof process.kill
  process.stdout.write = ((chunk: unknown) => {
    reports.push(String(chunk))
    return true
  }) as typeof process.stdout.write
})

afterAll(() => {
  process.kill = realKill
  process.stdout.write = realWrite
})

beforeEach(() => {
  savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]))
  kills.length = 0
  reports.length = 0
})

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  vi.restoreAllMocks()
  vi.useRealTimers()
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m2-phase-'))
  temporary.push(dir)
  return dir
}

type Scenario = { dir: string; db: string; state: string }

function scenario(): Scenario {
  const dir = tempDir()
  return { dir, db: join(dir, 'state.sqlite'), state: join(dir, 'state.json') }
}

let caseCounter = 0

type CoordinatorScript = {
  boundaries?: unknown[]
  prepareStart?: unknown
  markStartSent?: unknown
  settlement?: unknown
  markReportSent?: unknown
  snapshot?: Record<string, unknown>
  stop?: Record<string, unknown>
}

/**
 * Run one phase instance with a controlled coordinator: the guards under test
 * are refusals of coordinator outcomes that no legal production flow produces,
 * so the phase's own decision is observed while the database stays real.
 */
async function runWithCoordinatorScript(mode: string, paths: Scenario, script: CoordinatorScript = {}): Promise<{ error: unknown }> {
  const state: Required<CoordinatorScript> = {
    boundaries: [
      { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } },
      { kind: 'none', reason: 'the completion is not a start' },
    ],
    prepareStart: { activationId: 'a-1' },
    markStartSent: { effectId: 'e-1', activationId: 'a-1', sessionId: 's-1' },
    settlement: { kind: 'deliver-report', plan: { effectId: 'e-1' } },
    markReportSent: { effectId: 'e-1' },
    snapshot: {
      continuationId: 'c-1',
      continuations: [{ continuationId: 'c-1' }],
      collaboration: { epoch: 1, phase: 'lead-active' },
      communications: [],
      handoffs: [],
      activations: [],
      effects: [],
      audit: [],
    },
    stop: { persisted: true },
  }
  Object.assign(state, script)
  const boundaries = [...(state.boundaries as unknown[])]
  vi.resetModules()
  // The guard cases observe the phase's own decisions; the production modules
  // are doubles here so the unit stays isolated from the coordinator graph.
  vi.doMock(DATABASE_MODULE, () => ({
    FusionDatabase: class {
      static open(): Record<string, unknown> { return { close: () => undefined } }
    },
    StorageUnavailableError: class StorageUnavailableError extends Error {},
  }))
  vi.doMock(COORDINATOR_MODULE, () => {
    class FusionCoordinator {
      recover(): Record<string, number> { return { clean: 1, uncertain: 0, stopped: 0 } }
      ensureLeadDomain(): void {}
      leadTurnStarted(): void {}
      authorityOf(): Record<string, unknown> { return { epoch: 1 } }
      async communicate(): Promise<Record<string, unknown>> { return { recordRef: 'ref-1', seq: 1 } }
      async prepareHandoff(): Promise<Record<string, unknown>> { return { handoffId: 'handoff-1' } }
      async resolveBoundary(): Promise<unknown> {
        return boundaries.length > 0 ? boundaries.shift() : { kind: 'none' }
      }
      async prepareActivationStart(): Promise<unknown> { return state.prepareStart }
      markStartSentSync(): unknown { return state.markStartSent }
      async activationStarted(): Promise<void> {}
      async settleActivation(): Promise<unknown> { return state.settlement }
      markReportSentSync(): unknown { return state.markReportSent }
      async reportDelivered(): Promise<void> {}
      snapshot(): Record<string, unknown> { return state.snapshot }
      stop(): Record<string, unknown> { return state.stop }
    }
    return { FusionCoordinator }
  })
  try {
    return await runPhase(mode, paths)
  } finally {
    vi.doUnmock(COORDINATOR_MODULE)
    vi.doUnmock(DATABASE_MODULE)
    vi.resetModules()
  }
}

/** Import one fresh phase instance with the documented environment. */
async function runPhase(mode: string, paths: Scenario, extra: Record<string, string> = {}): Promise<{ module: unknown; error: unknown }> {
  process.env.M2_MODE = mode
  process.env.M2_DB = paths.db
  process.env.M2_STATE = paths.state
  process.env.M2_OUT = paths.dir
  for (const [key, value] of Object.entries(extra)) process.env[key] = value
  caseCounter += 1
  try {
    const module = await import('../../scripts/m2/phase.ts?case=' + String(caseCounter))
    return { module, error: null }
  } catch (error) {
    return { module: null, error }
  }
}

function reportsOf(): Array<Record<string, unknown>> {
  return reports
    .filter(entry => entry.startsWith('M2_REPORT:'))
    .map(entry => JSON.parse(entry.slice('M2_REPORT:'.length)) as Record<string, unknown>)
}

describe('M2 cross-process phase', () => {
  it('refuses to run without the documented environment', async () => {
    delete process.env.M2_MODE
    delete process.env.M2_DB
    delete process.env.M2_OUT
    caseCounter += 1
    const error = await import('../../scripts/m2/phase.ts?case=' + String(caseCounter)).then(() => null, reason => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('M2_MODE, M2_DB and M2_OUT are required')
  })

  it('seeds and verifies one durable domain across two process instances', async () => {
    const paths = scenario()
    const seeded = await runPhase('seed', paths)
    expect(seeded.error).toBeNull()
    const state = readFileSync(paths.state, 'utf8')
    expect(reportsOf()[0]?.ok).toBe(true)

    const verified = await runPhase('verify', paths, { M2_STATE_TEXT: state })
    expect(verified.error).toBeNull()
    const report = reportsOf().at(-1) as { ok: boolean; checks: Array<{ name: string; ok: boolean }> }
    expect(report.ok).toBe(true)
    expect(report.checks.every(entry => entry.ok)).toBe(true)
    expect(process.exitCode ?? 0).toBe(0)
  })

  it('leaves no state file when the state path is empty', async () => {
    const paths = scenario()
    const seeded = await runPhase('seed', { ...paths, state: '' })
    expect(seeded.error).toBeNull()
    expect(reportsOf()[0]?.ok).toBe(true)
  })

  it('refuses verification without the observed state text', async () => {
    const paths = scenario()
    await runPhase('seed', paths)
    const verified = await runPhase('verify', paths)
    expect(verified.error).toBeInstanceOf(Error)
    expect((verified.error as Error).message).toContain('M2_STATE_TEXT is required')
  })

  it('reports a failing verification instead of silently passing', async () => {
    const paths = scenario()
    const before = process.exitCode
    await runPhase('seed', paths)
    const observed = JSON.parse(readFileSync(paths.state, 'utf8')) as Record<string, unknown>
    const tampered = JSON.stringify({ ...observed, counts: { communications: 99, handoffs: 99, activations: 99, effects: 99 } })
    const verified = await runPhase('verify', paths, { M2_STATE_TEXT: tampered })
    expect(verified.error).toBeNull()
    const report = reportsOf().at(-1) as { ok: boolean }
    expect(report.ok).toBe(false)
    expect(process.exitCode).toBe(1)

    // A state text without any recorded counts is a different (still failing)
    // comparison branch of the same check.
    const withoutCounts = JSON.parse(readFileSync(paths.state, 'utf8')) as Record<string, unknown>
    delete withoutCounts.counts
    const compared = await runPhase('verify', paths, { M2_STATE_TEXT: JSON.stringify(withoutCounts) })
    expect(compared.error).toBeNull()
    expect((reportsOf().at(-1) as { ok: boolean }).ok).toBe(false)
    process.exitCode = before
  })

  it('dies between the sent effect and its receipt and freezes the next process', async () => {
    const paths = scenario()
    const crashed = await runPhase('crash', paths)
    expect(crashed.error).toBeNull()
    expect(kills).toEqual(['SIGKILL'])
    expect(reportsOf().at(-1)?.phase).toBe('about-to-die')
    expect(JSON.parse(readFileSync(paths.state, 'utf8'))).toMatchObject({ lead: 'lead-cross-process' })

    const verified = await runPhase('verify-uncertain', paths, { M2_STATE_TEXT: readFileSync(paths.state, 'utf8') })
    expect(verified.error).toBeNull()
    const report = reportsOf().at(-1) as { ok: boolean; recovery: { uncertain: number; unknownEffects: number }; checks: Array<{ ok: boolean }> }
    expect(report.ok).toBe(true)
    expect(report.recovery.uncertain).toBe(1)
    expect(report.recovery.unknownEffects).toBe(1)
    expect(report.checks.every(entry => entry.ok)).toBe(true)
  })

  it('reports a failing uncertain verification on a domain that is not frozen', async () => {
    const paths = scenario()
    const before = process.exitCode
    await runPhase('seed', paths)
    const verified = await runPhase('verify-uncertain', paths, { M2_STATE_TEXT: readFileSync(paths.state, 'utf8') })
    expect(verified.error).toBeNull()
    expect((reportsOf().at(-1) as { ok: boolean }).ok).toBe(false)
    expect(process.exitCode).toBe(1)
    process.exitCode = before
  })

  it('keeps a Stop latch across a crash', async () => {
    const paths = scenario()
    const crashed = await runPhase('stop-then-crash', paths)
    expect(crashed.error).toBeNull()
    expect(kills).toEqual(['SIGKILL'])
    expect(reportsOf().at(-1)?.phase).toBe('about-to-die')

    const verified = await runPhase('verify-stopped', paths, { M2_STATE_TEXT: readFileSync(paths.state, 'utf8') })
    expect(verified.error).toBeNull()
    const report = reportsOf().at(-1) as { ok: boolean; recovery: { stopped: number }; checks: Array<{ ok: boolean }> }
    expect(report.ok).toBe(true)
    expect(report.recovery.stopped).toBe(1)
    expect(report.checks.every(entry => entry.ok)).toBe(true)
  })

  it('reports a failing stopped verification on a domain that never stopped', async () => {
    const paths = scenario()
    const before = process.exitCode
    await runPhase('seed', paths)
    const verified = await runPhase('verify-stopped', paths, { M2_STATE_TEXT: readFileSync(paths.state, 'utf8') })
    expect(verified.error).toBeNull()
    expect((reportsOf().at(-1) as { ok: boolean }).ok).toBe(false)
    expect(process.exitCode).toBe(1)
    process.exitCode = before
  })

  it('refuses an unknown phase mode', async () => {
    const paths = scenario()
    const failed = await runPhase('not-a-mode', paths, { M2_STATE_TEXT: '{}' })
    expect(failed.error).toBeInstanceOf(Error)
    expect((failed.error as Error).message).toContain('unknown M2_MODE: not-a-mode')
  })

  it('holds the single-writer lock for a second process and refuses it', async () => {
    const paths = scenario()
    const realSetTimeout = globalThis.setTimeout
    vi.stubGlobal('setTimeout', ((callback: () => void, delay?: number, ...args: unknown[]) => realSetTimeout(callback, delay === 4000 ? 0 : delay, ...args)) as typeof setTimeout)
    const held = await runPhase('hold-lock', paths, { M2_HOLD_LOCK_MS: '4000' })
    vi.unstubAllGlobals()
    expect(held.error).toBeNull()
    const phases = reportsOf().map(entry => entry.phase)
    expect(phases).toEqual(['holding-lock', 'released'])

    // A live holder is refused: the lock names this running process.
    writeFileSync(paths.db + '.lock', JSON.stringify({ pid: process.pid, nonce: 'live', startedAt: new Date().toISOString(), databasePath: paths.db }))
    const refused = await runPhase('try-open', paths)
    expect(refused.error).toBeNull()
    expect(reportsOf().at(-1)).toMatchObject({ locked: true, reason: 'locked' })
  })

  it('opens the database when no writer holds the lock', async () => {
    const paths = scenario()
    const opened = await runPhase('try-open', paths)
    expect(opened.error).toBeNull()
    expect(reportsOf().at(-1)).toMatchObject({ locked: false })
  })

  it('refuses every impossible coordinator outcome instead of continuing', async () => {
    const guards = [
      { mode: 'seed', script: { boundaries: [{ kind: 'none' }] }, message: 'the delegation did not reach its start boundary' },
      { mode: 'seed', script: { prepareStart: null }, message: 'the activation is no longer startable' },
      { mode: 'seed', script: { markStartSent: null }, message: 'the start effect was not sent' },
      { mode: 'seed', script: { boundaries: [{ kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } }, { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } }] }, message: 'a completion boundary must not start a native activation' },
      { mode: 'seed', script: { settlement: { kind: 'none' } }, message: 'the settled activation did not require delivery' },
      { mode: 'seed', script: { markReportSent: null }, message: 'the report delivery could not be sent' },
      { mode: 'crash', script: { boundaries: [{ kind: 'none' }] }, message: 'the delegation did not reach its start boundary' },
      { mode: 'crash', script: { prepareStart: null }, message: 'the activation is no longer startable' },
      { mode: 'crash', script: { markStartSent: null }, message: 'the start effect was not sent' },
      { mode: 'stop-then-crash', script: { stop: { persisted: false } }, message: 'the Stop latch was not persisted' },
    ]
    for (const guard of guards) {
      const paths = scenario()
      const outcome = await runWithCoordinatorScript(guard.mode, paths, guard.script)
      expect(outcome.error, guard.message).toBeInstanceOf(Error)
      expect((outcome.error as Error).message).toContain(guard.message)
    }
  })

  it('records the seeded continuation identity and an empty one when absent', async () => {
    const present = scenario()
    const seeded = await runWithCoordinatorScript('seed', present)
    expect(seeded.error).toBeNull()
    expect((JSON.parse(readFileSync(present.state, 'utf8')) as Record<string, unknown>).continuationId).toBe('c-1')

    const absent = scenario()
    const withoutContinuation = await runWithCoordinatorScript('seed', absent, {
      snapshot: {
        continuations: [],
        collaboration: { epoch: 1, phase: 'lead-active' },
        communications: [],
        handoffs: [],
        activations: [],
        effects: [],
        audit: [],
      },
    })
    expect(withoutContinuation.error).toBeNull()
    expect((JSON.parse(readFileSync(absent.state, 'utf8')) as Record<string, unknown>).continuationId).toBe('')
  })

  it('reports an unexpected storage fault with its unknown reason', async () => {
    const paths = scenario()
    vi.resetModules()
    vi.doMock(DATABASE_MODULE, () => ({
      FusionDatabase: class {
        static open(): never { throw new Error('unexpected storage fault') }
      },
      StorageUnavailableError: class StorageUnavailableError extends Error {},
    }))
    try {
      const outcome = await runPhase('try-open', paths)
      expect(outcome.error).toBeNull()
      expect(reportsOf().at(-1)).toMatchObject({ locked: true })
      expect(String((reportsOf().at(-1) as { reason: string }).reason)).toContain('unexpected storage fault')
    } finally {
      vi.doUnmock(DATABASE_MODULE)
      vi.resetModules()
    }
  })
})
