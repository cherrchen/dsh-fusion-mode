import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FusionCoordinator, FusionDatabase, FusionStore, deriveOperationKey, hashPayload } from '../../packages/host/dist/index.js'

/**
 * `scripts/e2e/m6-crash-child.mjs` is a real OS process child of the M6 crash
 * evidence: `crash` journals a start effect SENT and then SIGKILLs itself, and
 * `recover` is a NEW process that runs the shipped recovery pass. These cases
 * import one fresh child instance per role with the documented argv against a
 * real built-package SQLite database, capturing only the self-SIGKILL and the
 * process exit (a test runner cannot die), then assert the durable
 * before/after state through the same shipped coordinator.
 */
const HOST_MODULE = fileURLToPath(new URL('../../packages/host/dist/index.js', import.meta.url))

const temporary: string[] = []
const kills: string[] = []
const consoleLines: string[] = []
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
  consoleLines.length = 0
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(' ')) })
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
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m6-child-'))
  temporary.push(dir)
  return dir
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object')
  return value as Record<string, unknown>
}

async function importChild(args: string[]): Promise<{ error: unknown }> {
  process.argv = ['node', 'm6-crash-child.mjs', ...args]
  caseCounter += 1
  try {
    await import('../../scripts/e2e/m6-crash-child.mjs?case=' + String(caseCounter))
    return { error: null }
  } catch (error) {
    return { error }
  }
}

function crashReport(): Record<string, unknown> | null {
  const line = consoleLines.find(entry => entry.startsWith('[crash-child] '))
  return line === undefined ? null : record(JSON.parse(line.slice('[crash-child] '.length)) as unknown)
}

/** Read the durable state with the shipped coordinator, as a later process does. */
function durableState(dbPath: string): Record<string, unknown> {
  const database = FusionDatabase.open({ path: dbPath })
  try {
    const store = new FusionStore(database)
    const coordinator = new FusionCoordinator({ store, sidekickPreset: null, routing: {} })
    const snapshot = coordinator.snapshot('lead-m6-crash')
    return record(snapshot as unknown)
  } finally {
    database.close()
  }
}

function crashOne(dir: string): { db: string; marker: string; progress: string } {
  const db = join(dir, 'state.sqlite')
  const marker = join(dir, 'native-marker')
  const progress = join(dir, 'progress.json')
  return { db, marker, progress }
}

describe('M6 crash child', () => {
  it('refuses an incomplete invocation with exit code 2', async () => {
    process.argv = ['node', 'm6-crash-child.mjs']
    caseCounter += 1
    const error = await import('../../scripts/e2e/m6-crash-child.mjs?case=' + String(caseCounter)).then(() => null, reason => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('EXIT:2')
  })

  it('journals the start effect as sent and dies before any native call', async () => {
    const dir = tempDir()
    const { db, marker, progress } = crashOne(dir)
    const crashed = await importChild(['crash', db, marker, progress])
    expect(crashed.error).toBeNull()
    expect(kills).toEqual(['SIGKILL'])
    expect(existsSync(marker + '.would-have-started')).toBe(true)
    const written = record(JSON.parse(readFileSync(progress, 'utf8')) as unknown)
    expect(written).toMatchObject({ activationId: expect.any(String), effectId: expect.any(String) })
    // Durable before the crash: exactly one start effect, marked sent.
    const state = durableState(db)
    const effects = state.effects as Array<{ effectType: string; state: string }>
    expect(effects.filter(effect => effect.effectType === 'start-activation').map(effect => effect.state)).toEqual(['sent'])
  })

  it('omits the progress file when no path is given', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    const crashed = await importChild(['crash', db, join(dir, 'native-marker')])
    expect(crashed.error).toBeNull()
    expect(kills).toEqual(['SIGKILL'])
    expect(existsSync(join(dir, 'progress.json'))).toBe(false)
  })

  it('freezes the unknown effect in a later independent process', async () => {
    const dir = tempDir()
    const { db, marker, progress } = crashOne(dir)
    await importChild(['crash', db, marker, progress])
    kills.length = 0
    const recovered = await importChild(['recover', db, marker, progress])
    expect(recovered.error).toBeNull()
    expect(kills).toEqual([])
    expect(crashReport()).toMatchObject({
      uncertainDomains: 1,
      unknownEffects: 1,
      phase: 'uncertain',
      startEffectStates: ['uncertain'],
      nativeMarkerExists: false,
    })
    // The recovery pass never replayed the effect.
    const state = durableState(db)
    expect((state.effects as Array<{ state: string }>).every(effect => effect.state === 'uncertain')).toBe(true)
    expect((state.activations as unknown[]).length).toBe(1)
  })

  it('reports an empty domain as having no collaboration state', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    const recovered = await importChild(['recover', db, join(dir, 'marker')])
    expect(recovered.error).toBeNull()
    expect(crashReport()).toMatchObject({
      uncertainDomains: 0,
      unknownEffects: 0,
      phase: null,
      convergence: null,
      startEffectStates: [],
    })
  })

  it('refuses a replay of an already delivered delegation instead of starting a second activation', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    // Seed the fixed operation key this child uses, and resolve it once, so the
    // replayed intent can no longer reach a start boundary.
    const database = FusionDatabase.open({ path: db })
    try {
      const store = new FusionStore(database)
      const coordinator = new FusionCoordinator({ store, sidekickPreset: null, routing: {} })
      coordinator.ensureLeadDomain('lead-m6-crash')
      coordinator.leadTurnStarted('lead-m6-crash')
      const authority = coordinator.authorityOf('lead-m6-crash')
      const actor = { leadSessionId: 'lead-m6-crash', sessionId: 'lead-m6-crash', role: 'lead' as const, epoch: authority?.epoch ?? 0 }
      const acceptance = await coordinator.prepareHandoff({
        actor,
        input: { kind: 'delegate', strategy: 'fresh', message: 'start before the crash' },
        context: {
          operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead-m6-crash', sourceSessionId: 'lead-m6-crash', rootCallId: 'root-m6-crash', callId: 'call-m6-crash' }),
          payloadHash: hashPayload({ seed: 'm6-crash' }),
        },
        route: { provider: 'mock', model: 'mock-sidekick' },
      })
      await coordinator.resolveBoundary({ leadSessionId: 'lead-m6-crash', handoffId: acceptance.handoffId, success: true, reason: null })
    } finally {
      database.close()
    }
    const refused = await importChild(['crash', db, join(dir, 'native-marker'), join(dir, 'progress.json')])
    expect(refused.error).toBeInstanceOf(Error)
    expect((refused.error as Error).message).toMatch(/does not own the collaboration domain/u)
  })

  it('refuses a boundary that is not a start and a start effect that cannot be sent', async () => {
    const guards = [
      { resolveBoundary: { kind: 'none', reason: 'stale-epoch' }, markStartSentSync: { effectId: 'e-1' } },
      { resolveBoundary: { kind: 'start-activation', plan: { activationId: 'a-1', sessionId: 's-1' } }, markStartSentSync: null },
    ]
    for (const guard of guards) {
      vi.resetModules()
      vi.doMock(HOST_MODULE, () => ({
        FusionCoordinator: class {
          ensureLeadDomain(): void {}
          leadTurnStarted(): void {}
          noteUserInput(): void {}
          authorityOf(): undefined { return undefined }
          async prepareHandoff(): Promise<Record<string, unknown>> { return { handoffId: 'handoff-1' } }
          async resolveBoundary(): Promise<Record<string, unknown>> { return guard.resolveBoundary }
          markStartSentSync(): unknown { return guard.markStartSentSync }
        },
        FusionDatabase: class {
          static open(): Record<string, unknown> { return { close: () => undefined } }
        },
        FusionStore: class {},
        deriveOperationKey: () => 'operation-key',
        hashPayload: () => 'payload-hash',
      }))
      process.argv = ['node', 'm6-crash-child.mjs', 'crash', join(tempDir(), 'state.sqlite'), join(tempDir(), 'marker')]
      caseCounter += 1
      const error = await import('../../scripts/e2e/m6-crash-child.mjs?case=' + String(caseCounter)).then(() => null, reason => reason)
      vi.doUnmock(HOST_MODULE)
      vi.resetModules()
      expect(error, String(guard.resolveBoundary)).toBeInstanceOf(Error)
      expect((error as Error).message).toMatch(/expected a start-activation boundary|the start effect was not finalized as sent/u)
    }
  })
})
