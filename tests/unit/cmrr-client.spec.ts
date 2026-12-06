/**
 * CMRR UI-DEF-02/03/04 client statistics identity (E1).
 *
 * The statistics store must count every Native Session exactly once, read the
 * real rc.5 token-usage wire, and never present a configured-but-unused model as
 * the model a request used. The expectations come from an independent
 * per-Session ledger, not from the aggregate under test.
 *
 * @module tests/unit/cmrr-client
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView, FusionSidekickEntry, FusionStatsAggregate } from '../../packages/contracts/src/index.ts'
import {
  FusionStatsStore,
  cacheHitRatioOf,
  figuresOf,
  generationRateOf,
  type FusionStatsSnapshot,
} from '../../packages/client/src/stats.ts'

/** One fake observable projection face. */
interface FakeFace {
  readonly face: { getSnapshot(): unknown; subscribe(listener: () => void): () => void }
  push(value: unknown): void
}

/** Build one fake projection face. */
function fakeFace(initial: unknown): FakeFace {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    face: {
      getSnapshot: () => value,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    push(next: unknown): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** One fake Native Session with its three statistics projections. */
function fakeSession(initial: { stats?: unknown; usage?: unknown; model?: unknown } = {}) {
  const stats = fakeFace(initial.stats)
  const usage = fakeFace(initial.usage)
  const model = fakeFace(initial.model)
  return {
    stats,
    usage,
    model,
    projections: {
      faceOf: (key: string) => key === 'sessionStats' ? stats.face : key === 'tokenUsage' ? usage.face : model.face,
    },
  }
}

/** One fake Session controller with the list and binding surfaces the store reads. */
function fakeSessions() {
  const bindings = new Map<string, unknown>()
  const listListeners = new Set<() => void>()
  let listState: { ids: string[]; byId: Record<string, unknown>; phase: 'ready'; projectionsBySession: Record<string, never> } = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
  return {
    sessions: {
      binding: (sessionId: string) => bindings.get(sessionId),
      list: { getSnapshot: () => listState, subscribe: (listener: () => void) => { listListeners.add(listener); return () => { listListeners.delete(listener) } } },
    } as never,
    bind(sessionId: string, session: ReturnType<typeof fakeSession>): void {
      const disposers: (() => void)[] = []
      bindings.set(sessionId, {
        session,
        ctx: { effect: (callback: () => () => void) => { disposers.push(callback()) } },
      })
    },
    setSummary(sessionId: string, projectionValues: Record<string, unknown>): void {
      listState = {
        ...listState,
        ids: [...new Set([...listState.ids, sessionId])],
        byId: { ...listState.byId, [sessionId]: { id: sessionId, displayTitle: sessionId, running: false, retainedBy: {}, blank: false, updatedAt: 0, projectionValues } },
      }
    },
    refreshList(): void { for (const listener of [...listListeners]) listener() },
  }
}

/** Flush the store's microtask-batched recompute. */
async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

/** One native sessionStats projection value. */
function sessionStats(turns: number, steps = turns): Record<string, unknown> {
  return { turns, steps, decodeTokens: turns * 10, decodeMs: turns * 100, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 }
}

/** All-null Host-folded totals. */
function emptyTotals(): FusionStatsAggregate['totals'] {
  return { turns: null, steps: null, inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, decodeTokens: null, decodeMs: null }
}

/** One Host-folded aggregate. */
function aggregate(overrides: Partial<FusionStatsAggregate> = {}): FusionStatsAggregate {
  return { sessions: 0, counted: 0, sessionStats: true, statsComplete: true, tokensComplete: true, totals: emptyTotals(), models: [], ...overrides }
}

/** One bounded Sidekick history entry. */
function historyEntry(sessionId: string, state: FusionSidekickEntry['state']): FusionSidekickEntry {
  return { sessionId, batchId: null, state, boundAt: '2026-12-01T00:00:00.000Z', endedAt: state === 'retained' || state === 'ended' ? '2026-12-01T00:05:00.000Z' : null }
}

/** One projection with the fields a statistics test needs. */
function view(overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId: 'lead-1',
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'idle',
    convergence: 'idle',
    stopRequested: false,
    pauseRequested: false,
    epoch: 1,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    sidekickHistory: [],
    leadActivity: 'idle',
    sidekickActivity: null,
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: ['status'],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('CMRR UI-DEF-02 — one Native Session has exactly one counting owner (E1)', () => {
  it('counts a displayed retained Sidekick once, from the Host aggregate only', async () => {
    const fixture = fakeSessions()
    const retained = fakeSession({ stats: sessionStats(2) })
    fixture.bind('kick-1', retained)
    // The Host reports the identity as retained and folds exactly this Session.
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    try {
      store.setView(view({
        sidekickSessionId: 'kick-1',
        sidekickHistory: [historyEntry('kick-1', 'retained')],
        statsAggregate: aggregate({ sessions: 1, counted: 1, totals: { ...emptyTotals(), turns: 2 } }),
      }))
      await flush()
      const snapshot: FusionStatsSnapshot = store.getSnapshot()
      // Independent ledger: one Sidekick Session, two turns.
      expect(snapshot.sidekickSessions).toBe(1)
      expect(snapshot.sidekick.turns).toBe(2)
      expect(snapshot.overall.turns).toBe(2)
    } finally {
      store.dispose()
    }
  })

  it('counts a live Sidekick from its own faces and a retained one from the aggregate', async () => {
    const fixture = fakeSessions()
    const live = fakeSession({ stats: sessionStats(3) })
    fixture.bind('kick-live', live)
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    try {
      store.setView(view({
        sidekickSessionId: 'kick-live',
        sidekickHistory: [historyEntry('kick-live', 'live'), historyEntry('kick-old', 'ended')],
        statsAggregate: aggregate({ sessions: 1, counted: 1, totals: { ...emptyTotals(), turns: 5 } }),
      }))
      await flush()
      const snapshot = store.getSnapshot()
      // Two distinct Sessions: the live one read locally (3), the ended one from
      // the Host fold (5). Nothing is counted twice.
      expect(snapshot.sidekickSessions).toBe(2)
      expect(snapshot.sidekick.turns).toBe(8)
    } finally {
      store.dispose()
    }
  })

  it('does not double count when a retained identity becomes live again', async () => {
    const fixture = fakeSessions()
    const session = fakeSession({ stats: sessionStats(4) })
    fixture.bind('kick-1', session)
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    try {
      store.setView(view({
        sidekickSessionId: 'kick-1',
        sidekickHistory: [historyEntry('kick-1', 'retained')],
        statsAggregate: aggregate({ sessions: 1, counted: 1, totals: { ...emptyTotals(), turns: 4 } }),
      }))
      await flush()
      expect(store.getSnapshot().sidekick.turns).toBe(4)
      // The same Session is resumed: the Host fold now covers nothing and the
      // client reads it live.
      store.setView(view({
        sidekickSessionId: 'kick-1',
        sidekickHistory: [historyEntry('kick-1', 'live')],
        statsAggregate: aggregate({ sessions: 0, counted: 0 }),
      }))
      await flush()
      expect(store.getSnapshot().sidekick.turns).toBe(4)
      expect(store.getSnapshot().sidekickSessions).toBe(1)
    } finally {
      store.dispose()
    }
  })
})

describe('CMRR UI-DEF-03 — the real rc.5 token wire is read, not an invented shell (E1)', () => {
  it('reads the flat wire view and the nested live state with one rule', () => {
    const flat = figuresOf(null, { uncachedInputTokens: 11, outputTokens: 7, cacheReadTokens: 5, cacheWriteTokens: 3 }, null)
    const nested = figuresOf(null, { totals: { uncachedInputTokens: 11, outputTokens: 7, cacheReadTokens: 5, cacheWriteTokens: 3 } }, null)
    expect(flat.inputTokens).toBe(11)
    expect(flat.outputTokens).toBe(7)
    expect(flat.cacheReadTokens).toBe(5)
    expect(flat.cacheWriteTokens).toBe(3)
    expect(nested).toEqual(flat)
  })

  it('keeps a genuinely missing counter unknown instead of zero', () => {
    const partial = figuresOf(null, { uncachedInputTokens: 11 }, null)
    expect(partial.inputTokens).toBe(11)
    expect(partial.outputTokens).toBeUndefined()
    expect(partial.cacheReadTokens).toBeUndefined()
  })

  it('computes the cache ratio and decode rate only over matched raw coverage', () => {
    const figures = figuresOf(sessionStats(2), { uncachedInputTokens: 30, outputTokens: 10, cacheReadTokens: 10, cacheWriteTokens: 0 }, null)
    expect(cacheHitRatioOf(figures.cacheReadTokens, figures.inputTokens, figures.cacheWriteTokens)).toBeCloseTo(10 / 40)
    // 2 turns carry 20 decode tokens over 200 ms of decode time.
    expect(generationRateOf(figures.decodeTokens, figures.decodeMs)).toBeCloseTo(100)
    // A missing raw counter makes the rate unknown instead of zero.
    const partial = figuresOf(null, { uncachedInputTokens: 30 }, null)
    expect(cacheHitRatioOf(partial.cacheReadTokens, partial.inputTokens, partial.cacheWriteTokens)).toBeNull()
  })
})

describe('CMRR UI-DEF-04 — the actual model comes from real requests only (E1)', () => {
  it('keeps the actual model empty while only a pending selection exists', () => {
    expect(figuresOf(null, null, { lastUsed: null, pending: { provider: 'mock', model: 'future' } }).model).toBeNull()
    expect(figuresOf(null, null, { lastUsed: null, next: { provider: 'mock', model: 'future' } }).model).toBeNull()
  })

  it('reports the model a request really used, and keeps the previous one until a new request', () => {
    expect(figuresOf(null, null, { lastUsed: { provider: 'mock', model: 'a' }, next: { provider: 'mock', model: 'b' } }).model).toBe('mock/a')
    expect(figuresOf(null, null, { lastUsed: { provider: 'mock', model: 'b' }, next: null }).model).toBe('mock/b')
  })
})
