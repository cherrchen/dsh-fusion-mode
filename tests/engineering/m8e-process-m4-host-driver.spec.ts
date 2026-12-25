import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { scopeTagOf } from '../../packages/contracts/src/index.ts'
import * as driver from '../../scripts/e2e/m4-host-driver.mjs'

/**
 * The M4 real-Host driver is a plugin module: the Host mounts it through
 * `apply(ctx, config)`. These cases mount it with the exact public services it
 * declares (`sessionController`, `dshFusionPreset`, `loader`) and a REAL SQLite
 * evidence database that the driver reads through its own read-only connection,
 * so the wait/satisfaction and scoped-reference logic is observed against
 * persisted rows. Only the native `process.exit` hand-off is captured, because
 * the test runner must survive the driver's own exit.
 *
 * Two wait targets are deadline-bound (60s/240s) and two more are error
 * branches; those cases advance the driver's observed clock instead of sleeping
 * for the real deadline, so the test stays bounded while the code under test
 * still decides the outcome.
 */
const temporary: string[] = []

/**
 * The driver hand off by calling `process.exit`; capture the code for the whole
 * file so a late timer can never terminate the test runner.
 */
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

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m4-driver-'))
  temporary.push(dir)
  return dir
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

/** One verified object result (the driver writes JSON evidence files). */
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object result')
  return value as Record<string, unknown>
}

function readResult(path: string): Record<string, unknown> {
  return record(JSON.parse(readFileSync(path, 'utf8')) as unknown)
}

function table(database: DatabaseSync, name: string, columns: string): void {
  database.exec(`CREATE TABLE IF NOT EXISTS ${name} (${columns})`)
}

const EVIDENCE_TABLES: ReadonlyArray<readonly [string, string]> = [
  ['batches', 'status TEXT NOT NULL'],
  ['user_tasks', 'status TEXT NOT NULL'],
  ['effects', 'state TEXT NOT NULL'],
  ['continuations', 'continuation_id TEXT, state TEXT, lead_session_id TEXT, version INTEGER'],
  ['communications', 'record_id TEXT, lead_session_id TEXT, seq INTEGER'],
  ['tool_evidence', 'evidence_id TEXT, lead_session_id TEXT, category TEXT, tool_name TEXT, occurrence_seq INTEGER'],
]

/** A real SQLite file; `only` restricts it to the reference tables. */
function evidenceDatabase(dir: string, only?: ReadonlyArray<string>): { path: string; database: DatabaseSync } {
  const path = join(dir, 'fusion.sqlite')
  const database = new DatabaseSync(path)
  for (const [name, columns] of EVIDENCE_TABLES) {
    if (only !== undefined && !only.includes(name)) continue
    table(database, name, columns)
  }
  return { path, database }
}

/** Persist one complete reference set for the first domain. */
function insertReferences(database: DatabaseSync, lead: string): void {
  database.exec(`INSERT INTO continuations (continuation_id, state, lead_session_id, version) VALUES ('cont-1', 'valid', '${lead}', 1)`)
  database.exec(`INSERT INTO communications (record_id, lead_session_id, seq) VALUES ('comm-1', '${lead}', 1)`)
  database.exec(`INSERT INTO tool_evidence (evidence_id, lead_session_id, category, tool_name, occurrence_seq) VALUES ('ev-1', '${lead}', 'work', 'write', 1)`)
}

function scenario(dir: string, prompts: unknown[]): string {
  const path = join(dir, 'scenario.json')
  writeFileSync(path, JSON.stringify({ prompts }))
  return path
}

function spyExit(): number[] {
  return exitCodes
}

/** Control the clock the driver observes, without faking timers. */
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

function snapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    communications: [{ recordId: '0123456789ab~comm-1', content: 'hello', scopeTag: '0123456789ab' }],
    continuations: [{ continuationId: 'cont-1', state: 'valid', version: 1 }],
    batches: [{ batchId: 'batch-1', status: 'accepted' }],
    handoffs: [{ kind: 'delegate', strategy: 'fresh' }],
    toolEvidence: [
      { toolName: 'write', category: 'work', batchId: null },
      { toolName: 'read', category: 'observation', batchId: 'batch-1' },
    ],
    ...overrides,
  }
}

type ControllerOptions = {
  sessions?: Array<{ sessionId: string; agentPreset?: string }>
  waitReason?: string
  promptError?: unknown
  onCreate?: (args: unknown) => void
}

function controller(options: ControllerOptions = {}): Record<string, unknown> {
  const sessions = [...(options.sessions ?? [{ sessionId: 'session-1', agentPreset: 'fusion' }])]
  return {
    create: async (args: unknown) => {
      options.onCreate?.(args)
      const next = sessions.shift()
      if (next === undefined) throw new Error('unexpected create')
      return next
    },
    prompt: async () => {
      if (options.promptError !== undefined) throw options.promptError
    },
    wait: async () => ({ reason: options.waitReason ?? 'idle' }),
  }
}

function context(services: Record<string, unknown>): { get: (name: string) => unknown } {
  return { get: (name: string) => services[name] }
}

describe('M4 real-Host driver', () => {
  it('drives the two-Session chain and waits on the real durable counters', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    const result = join(dir, 'result.json')
    const exits = spyExit()
    database.exec("INSERT INTO batches (status) VALUES ('accepted')")
    database.exec("INSERT INTO user_tasks (status) VALUES ('accepted')")
    database.exec("INSERT INTO effects (state) VALUES ('confirmed')")
    insertReferences(database, 'session-1')

    const created: unknown[] = []
    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: controller({
        sessions: [{ sessionId: 'session-1', agentPreset: 'fusion' }, { sessionId: 'session-2' }],
        onCreate: args => { created.push(args) },
      }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      mode: 'chain',
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'first step', await: { batches: 1, tasks: 1, allEffectsConfirmed: true } }]),
      result,
    })

    await until(() => exits.length > 0)
    expect(exits).toEqual([0])
    const written = readResult(result)
    expect(written.sessionId).toBe('session-1')
    expect(written.preset).toBe('fusion')
    expect(written.secondarySessionId).toBe('session-2')
    expect(written.secondaryPreset).toBeNull()
    expect(created).toEqual([{ cwd: dir, agentPreset: 'fusion' }, { cwd: dir, agentPreset: 'fusion' }])
    const summary = record(written.primarySnapshot)
    expect(summary.batches).toEqual([{ id: 'batch-1', status: 'accepted' }])
    expect(summary.toolEvidence).toEqual([
      { toolName: 'write', category: 'work', batchId: null },
      { toolName: 'read', category: 'observation', batchId: 'batch-1' },
    ])
    database.close()
  })

  it('treats an unconfirmed effect as unsatisfied until it is confirmed', () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    database.exec("INSERT INTO effects (state) VALUES ('sent')")
    expect(driver.satisfied(path, { allEffectsConfirmed: true })).toBe(false)
    database.exec("UPDATE effects SET state = 'confirmed'")
    expect(driver.satisfied(path, { allEffectsConfirmed: true })).toBe(true)
    database.close()
  })

  it('really polls until every durable expectation holds', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    const result = join(dir, 'result.json')
    const exits = spyExit()
    // One stage per poll: batch, task, an unconfirmed effect, its confirmation,
    // then the three scoped references.
    setTimeout(() => { database.exec("INSERT INTO batches (status) VALUES ('accepted')") }, 60)
    setTimeout(() => { database.exec("INSERT INTO user_tasks (status) VALUES ('accepted')") }, 260)
    setTimeout(() => { database.exec("INSERT INTO effects (state) VALUES ('sent')") }, 100)
    setTimeout(() => { database.exec("UPDATE effects SET state = 'confirmed'") }, 420)
    setTimeout(() => { insertReferences(database, 'session-staged') }, 460)

    driver.apply(context({
      sessionController: controller({ sessions: [{ sessionId: 'session-staged' }, { sessionId: 'session-staged-2' }] }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [
        { text: 'staged counters', await: { batches: 1, tasks: 1 } },
        { text: 'staged effects', await: { allEffectsConfirmed: true } },
      ]),
      result,
    })

    await until(() => exits.length > 0, 8000)
    expect(exits).toEqual([0])
    expect(readResult(result).sessionId).toBe('session-staged')
    database.close()
  })

  it('reads the first domain references stage by stage and scopes them with the real tag', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    const result = join(dir, 'result.json')
    const exits = spyExit()
    const lead = 'session-refs'
    setTimeout(() => { database.exec(`INSERT INTO continuations (continuation_id, state, lead_session_id, version) VALUES ('cont-1', 'valid', '${lead}', 1)`) }, 60)
    setTimeout(() => { database.exec(`INSERT INTO communications (record_id, lead_session_id, seq) VALUES ('comm-1', '${lead}', 1)`) }, 260)
    setTimeout(() => { database.exec(`INSERT INTO tool_evidence (evidence_id, lead_session_id, category, tool_name, occurrence_seq) VALUES ('ev-1', '${lead}', 'work', 'write', 1)`) }, 460)

    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: controller({ sessions: [{ sessionId: lead, agentPreset: 'fusion' }, { sessionId: 'session-refs-2' }] }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'only step', await: {} }]),
      result,
    })

    await until(() => exits.length > 0)
    const tag = scopeTagOf(lead)
    expect(readResult(result).refs).toEqual({
      continuationRawId: 'cont-1',
      communicationRef: tag + '~comm-1',
      evidenceRef: tag + '~ev-1',
      continuationRef: tag + '~cont-1',
    })
    database.close()
  })

  it('treats an unreadable counter projection as empty instead of failing the chain', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir, ['continuations', 'communications', 'tool_evidence'])
    insertReferences(database, 'session-catch')
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({
      sessionController: controller({ sessions: [{ sessionId: 'session-catch' }, { sessionId: 'session-catch-2' }] }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'no durable expectations', await: {} }]),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([0])
    expect(readResult(result).sessionId).toBe('session-catch')
    database.close()
  })

  it('reports a reserved projection when the Host has no dshFusionPreset service', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    insertReferences(database, 'session-null')
    const result = join(dir, 'result.json')
    const exits = spyExit()
    const clock = controlClock()
    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: controller({ sessions: [{ sessionId: 'session-null' }, { sessionId: 'session-null-2' }] }),
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await wait(400)
    clock.advance(60_000)
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
    expect(readResult(result).error).toMatch(/second Fusion Lead evidence projection/u)
    database.close()
  })

  it('renders a null and an undefined snapshot as a null projection', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    insertReferences(database, 'session-projection')
    const result = join(dir, 'result.json')
    const exits = spyExit()
    let calls = 0
    const service = {
      snapshot: () => {
        calls += 1
        if (calls === 1) return null
        if (calls === 2) return snapshot({ toolEvidence: [] })
        return snapshot()
      },
    }
    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: controller({ sessions: [{ sessionId: 'session-projection' }, { sessionId: 'session-projection-2' }] }),
      dshFusionPreset: service,
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([0])
    const written = readResult(result)
    expect(written.primarySnapshot).toBeNull()
    expect(record(written.secondarySnapshot).handoffs).toEqual([{ kind: 'delegate', strategy: 'fresh' }])
    database.close()
  })

  it('waits for the second projection to show work evidence across an undefined snapshot', async () => {
    const dir = tempDir()
    const { path, database } = evidenceDatabase(dir)
    insertReferences(database, 'session-undefined')
    const result = join(dir, 'result.json')
    const exits = spyExit()
    let calls = 0
    const service = {
      snapshot: () => {
        calls += 1
        // primary snapshot (undefined), not yet, then the projection with work.
        if (calls <= 2) return undefined
        return snapshot()
      },
    }
    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: controller({ sessions: [{ sessionId: 'session-undefined' }, { sessionId: 'session-undefined-2' }] }),
      dshFusionPreset: service,
    }), {
      workspace: dir,
      databasePath: path,
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([0])
    const written = readResult(result)
    expect(written.primarySnapshot).toBeNull()
    expect(record(written.secondarySnapshot).continuations).toEqual([{ id: 'cont-1', state: 'valid', version: 1 }])
    database.close()
  })

  it('fails closed when the Host has no sessionController service', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({}), {
      workspace: dir,
      databasePath: join(dir, 'missing.sqlite'),
      scenario: scenario(dir, []),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
    expect(readResult(result).error).toContain('sessionController')
  })

  it('reports a non-Error rejection without losing the failure', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({
      sessionController: controller({ promptError: 'plain failure' }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: join(dir, 'missing.sqlite'),
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
    expect(readResult(result)).toEqual({ error: 'plain failure' })
  })

  it('reports a satisfaction timeout and never claims success', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    const clock = controlClock()
    driver.apply(context({
      sessionController: controller(),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: join(dir, 'missing.sqlite'),
      scenario: scenario(dir, [{ text: 'step', await: { batches: 99 } }]),
      result,
    })
    await wait(60)
    clock.advance(200_000)
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
    expect(readResult(result).error).toMatch(/timed out waiting for step 1/u)
  })

  it('refuses to continue when the native Session is not idle', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({
      sessionController: controller({ waitReason: 'busy' }),
      dshFusionPreset: { snapshot: () => snapshot() },
    }), {
      workspace: dir,
      databasePath: join(dir, 'missing.sqlite'),
      scenario: scenario(dir, [{ text: 'step', await: {} }]),
      result,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
    expect(readResult(result).error).toMatch(/reason busy/u)
  })

  it('survives a failure whose result path cannot be written', async () => {
    const dir = tempDir()
    const exits = spyExit()
    driver.apply(context({}), {
      workspace: dir,
      databasePath: join(dir, 'missing.sqlite'),
      scenario: scenario(dir, []),
      result: dir,
    })
    await until(() => exits.length > 0)
    expect(exits).toEqual([1])
  })

  it('probes one explicit preset and waits for the turn to settle', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    const trigger = join(dir, 'trigger')
    writeFileSync(trigger, 'go')
    let requested: unknown
    driver.apply(context({
      loader: { await: async () => undefined },
      sessionController: {
        create: async (args: unknown) => { requested = args; return { sessionId: 'probe-1' } },
        prompt: async () => undefined,
        wait: async () => ({ reason: 'idle' }),
      },
    }), {
      mode: 'preset-probe',
      workspace: dir,
      trigger,
      agentPreset: 'fusion',
      prompt: 'probe the composition',
      result,
    })
    await until(() => readFileSync(result, 'utf8').length > 0, 2000)
    expect(exits).toEqual([])
    expect(requested).toEqual({ cwd: dir, agentPreset: 'fusion' })
    expect(readResult(result)).toEqual({ sessionId: 'probe-1', preset: null, prompt: 'probe the composition' })
  })

  it('waits for the preset-probe trigger file to appear', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const trigger = join(dir, 'trigger')
    setTimeout(() => { writeFileSync(trigger, 'go') }, 60)
    driver.apply(context({
      sessionController: {
        create: async () => ({ sessionId: 'probe-2', agentPreset: 'fusion' }),
        prompt: async () => undefined,
        wait: async () => ({ reason: 'idle' }),
      },
    }), {
      mode: 'preset-probe',
      workspace: dir,
      trigger,
      agentPreset: 'fusion',
      prompt: 'probe',
      result,
    })
    await until(() => readFileSync(result, 'utf8').length > 0, 3000)
    expect(readResult(result)).toEqual({ sessionId: 'probe-2', preset: 'fusion', prompt: 'probe' })
  })

  it('probes without any trigger gate when none is configured', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({
      sessionController: {
        create: async () => ({ sessionId: 'probe-3' }),
        prompt: async () => undefined,
        wait: async () => ({ reason: 'idle' }),
      },
    }), {
      mode: 'preset-probe',
      workspace: dir,
      agentPreset: 'fusion',
      prompt: 'probe',
      result,
    })
    await until(() => readFileSync(result, 'utf8').length > 0, 2000)
    expect(exits).toEqual([])
    expect(readResult(result)).toEqual({ sessionId: 'probe-3', preset: null, prompt: 'probe' })
  })

  it('gives up on a preset-probe trigger that never appears', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    const clock = controlClock()
    driver.apply(context({
      sessionController: {
        create: async () => ({ sessionId: 'never-created' }),
        prompt: async () => undefined,
        wait: async () => ({ reason: 'idle' }),
      },
    }), {
      mode: 'preset-probe',
      workspace: dir,
      trigger: join(dir, 'never'),
      agentPreset: 'fusion',
      prompt: 'probe',
      result,
    })
    await wait(60)
    clock.advance(400_000)
    await until(() => readFileSync(result, 'utf8').length > 0, 2000)
    expect(exits).toEqual([])
    expect(readResult(result).error).toMatch(/preset-probe trigger/u)
  })

  it('reports a preset-probe failure without the chain exit hand-off', async () => {
    const dir = tempDir()
    const result = join(dir, 'result.json')
    const exits = spyExit()
    driver.apply(context({}), {
      mode: 'preset-probe',
      workspace: dir,
      agentPreset: 'fusion',
      prompt: 'probe',
      result,
    })
    await until(() => readFileSync(result, 'utf8').length > 0, 2000)
    expect(exits).toEqual([])
    expect(readResult(result).error).toContain('sessionController')
  })

  it('publishes the public mount contract', () => {
    expect(driver.name).toBe('fusion-m4-host-driver')
    expect(driver.inject).toEqual(['sessionController', 'dshFusionPreset'])
    expect(typeof driver.apply).toBe('function')
  })
})
