import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as driver from '../../scripts/e2e/m5-host-driver.mjs'

/**
 * The M5 real-Host driver is mounted through `apply(ctx, config)`. These cases
 * mount it with its declared public services and a scripted native session
 * controller, so every wait target is observed through the real polling loop.
 * The driver's own `process.exit` hand-off is captured for the whole file: a
 * late timer must never terminate the test runner.
 */
const temporary: string[] = []
const exitCodes: number[] = []
const realExit = process.exit

beforeAll(() => {
  process.exit = ((code?: number) => { exitCodes.push(code ?? 0) }) as typeof process.exit
})

afterAll(() => {
  process.exit = realExit
})

beforeEach(() => {
  exitCodes.length = 0
})

afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m5-driver-'))
  temporary.push(dir)
  return dir
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object result')
  return value as Record<string, unknown>
}

function readResult(path: string): Record<string, unknown> {
  return record(JSON.parse(readFileSync(path, 'utf8')) as unknown)
}

function scenario(dir: string, prompts: unknown[]): string {
  const path = join(dir, 'scenario.json')
  writeFileSync(path, JSON.stringify({ prompts }))
  return path
}

function controlClock(): { advance: (ms: number) => void } {
  let current = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => current)
  return { advance: (ms: number) => { current += ms } }
}

const wait = async (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, ms)
  await promise
}

async function until(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now()
  while (true) {
    try {
      if (predicate()) return
    } catch {
      // The driver may not have written the evidence file yet.
    }
    if (Date.now() - started > timeoutMs) throw new Error('the driver did not settle')
    await wait(10)
  }
}

/** One complete M5 durable projection with both null and set foreign keys. */
function snapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userTasks: [
      { userTaskId: 'task-1', status: 'accepted' },
      { userTaskId: 'task-2', status: 'open' },
    ],
    plans: [{ planId: 'plan-1', revision: 2, status: 'active', criteria: [{ criterionId: 'c-1' }] }],
    planRevisions: [{ revision: 2, reason: 'scope', tasks: [{ taskId: 'task-1' }] }],
    planTasks: [{ planTaskId: 'plan-task-1', status: 'accepted', revision: 2 }],
    batches: [
      {
        batchId: 'batch-1',
        status: 'accepted',
        revision: 1,
        definitionKind: 'formal',
        planRevision: 2,
        sidekickSessionId: null,
        criteria: [{ criterionId: 'c-1' }],
      },
      {
        batchId: 'batch-2',
        status: 'accepted',
        revision: 2,
        definitionKind: 'formal',
        planRevision: 2,
        sidekickSessionId: 'sidekick-2',
        criteria: [],
      },
    ],
    batchRevisions: [{ batchId: 'batch-1', revision: 1, tasks: [{ taskId: 'plan-task-1' }] }],
    batchTasks: [{ batchId: 'batch-1', planTaskId: 'plan-task-1', position: 1 }],
    acceptances: [
      { kind: 'batch', verdict: 'pass', batchId: null, planRevision: 2, batchRevision: 1, criteria: [{ criterionId: 'c-1', result: 'pass' }] },
      { kind: 'global', verdict: 'pass', batchId: 'batch-2', planRevision: 2, batchRevision: 2, criteria: [] },
    ],
    repairSupplements: [
      { supplementId: 'supp-1', batchId: null, baseContinuationId: 'cont-1', baseContinuationVersion: 1, baseBatchId: 'batch-1', revision: 1, facts: ['fact'] },
      { supplementId: 'supp-2', batchId: 'batch-2', baseContinuationId: 'cont-2', baseContinuationVersion: 2, baseBatchId: 'batch-2', revision: 2, facts: [] },
    ],
    continuations: [
      { batchId: null, version: 1, state: 'valid' },
      { batchId: 'batch-2', version: 2, state: 'superseded' },
    ],
    taskProgress: [{ planTaskId: 'plan-task-1', fromStatus: 'open', toStatus: 'accepted', actorRole: 'lead' }],
    handoffs: [
      { kind: 'delegate', phase: 'delivered', strategy: 'fresh', effectiveStrategy: 'fresh', batchId: null },
      { kind: 'complete', phase: 'rejected', strategy: 'fresh', effectiveStrategy: 'continue', batchId: 'batch-2' },
    ],
    activations: [{ activationId: 'act-1', nativeSessionId: 'sidekick-1', strategy: 'fresh', state: 'delivered' }],
    bindings: [
      { nativeSessionId: 'sidekick-1', role: 'sidekick', lifecycle: 'active', batchId: null },
      { nativeSessionId: 'sidekick-2', role: 'sidekick', lifecycle: 'retired', batchId: 'batch-2' },
    ],
    toolEvidence: [
      { toolName: 'write', category: 'work', resultStatus: 'ok', completeness: 'complete', batchId: null, sourceRole: 'sidekick' },
      { toolName: 'read', category: 'observation', resultStatus: 'failed', completeness: 'partial', batchId: 'batch-2', sourceRole: 'lead' },
    ],
    ...overrides,
  }
}

/** One accepted two-batch projection usable for the wait targets. */
function accepted(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return snapshot({
    userTasks: [{ userTaskId: 'task-1', status: 'accepted' }],
    batches: [
      { batchId: 'batch-1', status: 'accepted', revision: 1, definitionKind: 'formal', planRevision: 1, sidekickSessionId: null, criteria: [] },
      { batchId: 'batch-2', status: 'accepted', revision: 1, definitionKind: 'formal', planRevision: 1, sidekickSessionId: null, criteria: [] },
    ],
    handoffs: [{ kind: 'delegate', phase: 'delivered', strategy: 'fresh', effectiveStrategy: 'fresh', batchId: null }],
    ...overrides,
  })
}

type ChainServices = {
  dshFusionPreset: Record<string, unknown>
  sessionController: Record<string, unknown>
  loader?: Record<string, unknown>
}

function services(snapshotImpl: () => unknown, waitReason = 'idle'): ChainServices {
  return {
    loader: { await: async () => undefined },
    sessionController: {
      create: async () => ({ sessionId: 'session-1', agentPreset: 'fusion' }),
      prompt: async () => undefined,
      wait: async () => ({ reason: waitReason }),
    },
    dshFusionPreset: { snapshot: snapshotImpl },
  }
}

function context(provided: Record<string, unknown>): { get: (name: string) => unknown } {
  return { get: (name: string) => provided[name] }
}

function driveChain(dir: string, provided: Record<string, unknown>, overrides: Record<string, unknown> = {}): { result: string; exits: number[] } {
  const result = join(dir, 'result.json')
  driver.apply(context(provided), {
    workspace: dir,
    scenario: scenario(dir, [{ text: 'step', await: {} }]),
    result,
    ...overrides,
  })
  return { result, exits: exitCodes }
}

describe('M5 real-Host driver', () => {
  it('drives the two-batch chain and summarizes the durable projection', async () => {
    const dir = tempDir()
    const { result } = driveChain(dir, services(() => snapshot()))
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([0])
    const written = readResult(result)
    expect(written.sessionId).toBe('session-1')
    expect(written.preset).toBe('fusion')
    const summary = record(written.snapshot)
    expect(summary.batches).toEqual([
      { id: 'batch-1', status: 'accepted', revision: 1, kind: 'formal', planRevision: 2, sidekickSessionId: null, criteria: ['c-1'] },
      { id: 'batch-2', status: 'accepted', revision: 2, kind: 'formal', planRevision: 2, sidekickSessionId: 'sidekick-2', criteria: [] },
    ])
    expect(summary.userTasks).toEqual([{ id: 'task-1', status: 'accepted' }, { id: 'task-2', status: 'open' }])
    expect(summary.acceptances).toEqual([
      { kind: 'batch', verdict: 'pass', batchId: null, planRevision: 2, batchRevision: 1, criteria: [{ id: 'c-1', result: 'pass' }] },
      { kind: 'global', verdict: 'pass', batchId: 'batch-2', planRevision: 2, batchRevision: 2, criteria: [] },
    ])
    expect(summary.repairSupplements).toEqual([
      { supplementId: 'supp-1', batchId: null, baseContinuationId: 'cont-1', baseContinuationVersion: 1, baseBatchId: 'batch-1', revision: 1, facts: ['fact'] },
      { supplementId: 'supp-2', batchId: 'batch-2', baseContinuationId: 'cont-2', baseContinuationVersion: 2, baseBatchId: 'batch-2', revision: 2, facts: [] },
    ])
    expect(summary.toolEvidence).toEqual([
      { toolName: 'write', category: 'work', status: 'ok', completeness: 'complete', batchId: null, sourceRole: 'sidekick' },
      { toolName: 'read', category: 'observation', status: 'failed', completeness: 'partial', batchId: 'batch-2', sourceRole: 'lead' },
    ])
    expect(summary.taskProgress).toEqual([{ taskId: 'plan-task-1', from: 'open', to: 'accepted', role: 'lead' }])
  })

  it('waits through each incomplete chain projection before succeeding', async () => {
    const variants: unknown[] = [
      null,
      snapshot({ userTasks: [{ userTaskId: 'task-1', status: 'open' }] }),
      snapshot({ batches: [{ batchId: 'batch-1', status: 'accepted', revision: 1, definitionKind: 'formal', planRevision: 1, sidekickSessionId: null, criteria: [] }] }),
      snapshot({ batches: [
        { batchId: 'batch-1', status: 'accepted', revision: 1, definitionKind: 'formal', planRevision: 1, sidekickSessionId: null, criteria: [] },
        { batchId: 'batch-2', status: 'running', revision: 1, definitionKind: 'formal', planRevision: 1, sidekickSessionId: null, criteria: [] },
      ] }),
      accepted(),
    ]
    const dir = tempDir()
    let index = 0
    const { result } = driveChain(dir, services(() => {
      const value = variants[Math.min(index, variants.length - 1)]
      index += 1
      return value
    }))
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([0])
    expect(readResult(result).sessionId).toBe('session-1')
  })

  it('accepts every terminal handoff phase as settled', async () => {
    for (const phase of ['delivered', 'rejected', 'uncertain']) {
      exitCodes.length = 0
      const dir = tempDir()
      let calls = 0
      const { result } = driveChain(dir, services(() => {
        calls += 1
        // Call 1 settles the two-batch target; call 2 is the first poll of the
        // terminal-handoff target, which is the one under test.
        if (calls === 2) return accepted({ handoffs: [{ kind: 'complete', phase, strategy: 'fresh', effectiveStrategy: 'fresh', batchId: null }] })
        return accepted()
      }))
      await until(() => exitCodes.length > 0)
      expect(exitCodes).toEqual([0])
      expect(readResult(result).preset).toBe('fusion')
    }
  })

  it('retries a projection read that throws before the durable state settles', async () => {
    const dir = tempDir()
    let calls = 0
    const { result } = driveChain(dir, services(() => {
      calls += 1
      if (calls === 1) throw new Error('the projection is mid-write')
      return accepted()
    }))
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([0])
    expect(readResult(result).sessionId).toBe('session-1')
  })

  it('records a null projection when the final snapshot read is absent', async () => {
    for (const missing of [null, undefined]) {
      exitCodes.length = 0
      const dir = tempDir()
      let calls = 0
      const { result } = driveChain(dir, services(() => {
        calls += 1
        // Call 1 and 2 satisfy both wait targets; the final read is the one
        // written to the evidence file.
        if (calls >= 3) return missing
        return accepted()
      }))
      await until(() => exitCodes.length > 0)
      expect(exitCodes).toEqual([0])
      expect(readResult(result).snapshot).toBeNull()
    }
  })

  it('publishes a null preset when the native Session has none', async () => {
    const dir = tempDir()
    const provided = services(() => accepted())
    const { result } = driveChain(dir, {
      ...provided,
      sessionController: {
        create: async () => ({ sessionId: 'no-preset' }),
        prompt: async () => undefined,
        wait: async () => ({ reason: 'idle' }),
      },
    })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([0])
    expect(readResult(result).preset).toBeNull()
  })

  it('reports a chain timeout instead of publishing a partial snapshot', async () => {
    const dir = tempDir()
    const clock = controlClock()
    driveChain(dir, services(() => null), { databasePath: join(dir, 'unused.sqlite') })
    await wait(60)
    clock.advance(300_000)
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(join(dir, 'result.json')).error).toMatch(/two-batch chain and the global acceptance/u)
  })

  it('refuses to continue when the native Session is not idle', async () => {
    const dir = tempDir()
    driveChain(dir, services(() => accepted(), 'busy'))
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(join(dir, 'result.json')).error).toMatch(/reason busy/u)
  })

  it('fails closed when the Host has no sessionController service', async () => {
    const dir = tempDir()
    driveChain(dir, { loader: { await: async () => undefined }, dshFusionPreset: { snapshot: () => accepted() } })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(join(dir, 'result.json')).error).toContain('sessionController')
  })

  it('fails closed when the Host has no dshFusionPreset service', async () => {
    const dir = tempDir()
    const { sessionController } = services(() => accepted())
    driveChain(dir, { loader: { await: async () => undefined }, sessionController })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(join(dir, 'result.json')).error).toContain('dshFusionPreset')
  })

  it('reports a non-Error rejection without losing the failure', async () => {
    const dir = tempDir()
    const { sessionController, dshFusionPreset } = services(() => accepted())
    const result = join(dir, 'result.json')
    const failing = { ...sessionController, prompt: () => Promise.reject('plain failure') }
    driver.apply(context({ sessionController: failing, dshFusionPreset }), {
      workspace: dir,
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(result)).toEqual({ error: 'plain failure' })
  })

  it('survives a failure whose result path cannot be written', async () => {
    const dir = tempDir()
    driveChain(dir, {}, { result: dir })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
  })

  it('snapshots a browser-created chain once the Session id file appears', async () => {
    const dir = tempDir()
    const sessionIdFile = join(dir, 'session-id')
    const result = join(dir, 'result.json')
    setTimeout(() => { writeFileSync(sessionIdFile, ' browser-session \n') }, 60)
    driver.apply(context(services(() => accepted())), {
      mode: 'snapshot',
      workspace: dir,
      sessionIdFile,
      result,
    })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([0])
    expect(readResult(result)).toEqual({ sessionId: 'browser-session', preset: 'fusion', snapshot: expect.any(Object) })
  })

  it('fails a snapshot run when the Host has no dshFusionPreset service', async () => {
    const dir = tempDir()
    const sessionIdFile = join(dir, 'session-id')
    writeFileSync(sessionIdFile, 'browser-session')
    const { sessionController } = services(() => accepted())
    driver.apply(context({ loader: { await: async () => undefined }, sessionController }), {
      mode: 'snapshot',
      workspace: dir,
      sessionIdFile,
      result: join(dir, 'result.json'),
    })
    await until(() => exitCodes.length > 0)
    expect(exitCodes).toEqual([1])
    expect(readResult(join(dir, 'result.json')).error).toContain('dshFusionPreset')
  })

  it('publishes the public mount contract', () => {
    expect(driver.name).toBe('fusion-m5-host-driver')
    expect(driver.inject).toEqual(['sessionController', 'dshFusionPreset'])
    expect(typeof driver.apply).toBe('function')
  })
})
