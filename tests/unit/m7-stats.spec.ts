/**
 * Statistics store responsiveness and complete history aggregation (E1).
 *
 * The store is the only place that turns native Session projections into the
 * product's statistics. These tests use deterministic fake Sessions, bindings
 * and projection faces, not a transport, so the behavior under test is exactly
 * the store's: a native face change recomputes one immutable snapshot, the Lead
 * is always subscribed, the bounded history plus the Host-folded aggregate is
 * folded without double counting, a replaced binding rebuilds its faces, and
 * missing native counters stay missing instead of becoming zero.
 *
 * @module tests/unit/m7-stats
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView, FusionSidekickEntry, FusionStatsAggregate } from '../../packages/contracts/src/index.ts'
import {
  FusionStatsStore,
  cacheHitRatioOf,
  figuresOf,
  foldFigures,
  generationRateOf,
  statsStoreOf,
  type FusionStatsSnapshot,
} from '../../packages/client/src/stats.ts'

/** One fake observable projection face with push and late-delivery handles. */
interface FakeFace {
  readonly face: {
    getSnapshot(): unknown
    subscribe(listener: () => void): () => void
  }
  /** Replace the value and notify the current subscribers. */
  push(value: unknown): void
  /** Deliver the callback to every listener ever registered, as a stale face could. */
  deliverLate(): void
  /** Number of currently attached listeners. */
  listenerCount(): number
}

/** Build one fake projection face. */
function fakeFace(initial: unknown): FakeFace {
  let value = initial
  const listeners = new Set<() => void>()
  const everRegistered = new Set<() => void>()
  return {
    face: {
      getSnapshot: () => value,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        everRegistered.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    push(next: unknown): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
    deliverLate(): void {
      for (const listener of [...everRegistered]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

/** One fake Native Session whose three statistics projections are separate faces. */
interface FakeSession {
  readonly stats: FakeFace
  readonly usage: FakeFace
  readonly model: FakeFace
  readonly projections: { faceOf(key: string): FakeFace['face'] }
}

/** Build one fake Native Session with optional initial projection values. */
function fakeSession(initial: { stats?: unknown; usage?: unknown; model?: unknown } = {}): FakeSession {
  const stats = fakeFace(initial.stats)
  const usage = fakeFace(initial.usage)
  const model = fakeFace(initial.model)
  return {
    stats,
    usage,
    model,
    projections: {
      faceOf: (key: string) => {
        if (key === 'sessionStats') return stats.face
        if (key === 'tokenUsage') return usage.face
        return model.face
      },
    },
  }
}

/** One fake Session binding with a Cordis-style effect scope. */
interface FakeBinding {
  readonly session: FakeSession
  readonly ctx: { effect(callback: () => () => void, label?: string): void }
  /** Run every scope disposer registered through `ctx.effect`. */
  disposeScope(): void
}

/** Build one fake Session binding. */
function fakeBinding(session: FakeSession): FakeBinding {
  const disposers: (() => void)[] = []
  return {
    session,
    ctx: {
      effect: (callback: () => () => void) => { disposers.push(callback()) },
    },
    disposeScope: () => { for (const dispose of disposers.splice(0)) dispose() },
  }
}

/** The Session-list state shape the store reads. */
interface FakeListState {
  ids: string[]
  byId: Record<string, { id: string; displayTitle: string; running: boolean; retainedBy: Record<string, never>; blank: boolean; updatedAt: number; projectionValues?: Record<string, unknown> }>
  phase: 'ready'
  projectionsBySession: Record<string, never>
}

/** One fake client Session controller (binding resolution plus the list source). */
interface FakeSessions {
  /** The controller value passed to the store; the fakes are not a full ISessions. */
  readonly sessions: never
  bind(sessionId: string, binding: FakeBinding): void
  unbind(sessionId: string): void
  setSummary(sessionId: string, projectionValues: Record<string, unknown>): void
  /** Publish a list change, which is the store's list trigger. */
  refreshList(): void
  listListenerCount(): number
}

/** Build one fake Session controller. */
function fakeSessions(): FakeSessions {
  const bindings = new Map<string, FakeBinding>()
  const listListeners = new Set<() => void>()
  let listState: FakeListState = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
  return {
    sessions: {
      binding: (sessionId: string) => bindings.get(sessionId),
      list: {
        getSnapshot: () => listState,
        subscribe: (listener: () => void) => {
          listListeners.add(listener)
          return () => { listListeners.delete(listener) }
        },
      },
    } as never,
    bind: (sessionId, binding) => { bindings.set(sessionId, binding) },
    unbind: (sessionId) => { bindings.delete(sessionId) },
    setSummary: (sessionId, projectionValues) => {
      listState = {
        ...listState,
        ids: [...new Set([...listState.ids, sessionId])],
        byId: {
          ...listState.byId,
          [sessionId]: { id: sessionId, displayTitle: sessionId, running: false, retainedBy: {}, blank: false, updatedAt: 0, projectionValues },
        },
      }
    },
    refreshList: () => { for (const listener of [...listListeners]) listener() },
    listListenerCount: () => listListeners.size,
  }
}

/** Flush the store's microtask-batched recompute. */
async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

/** One native `sessionStats` projection value. */
function sessionStats(turns: number, steps: number, decodeTokens: number, decodeMs: number): Record<string, unknown> {
  return { turns, steps, decodeTokens, decodeMs, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 }
}

/** One native `tokenUsage` projection value. */
function tokenUsage(uncachedInputTokens: number, outputTokens: number, cacheReadTokens: number, cacheWriteTokens: number): Record<string, unknown> {
  return { totals: { uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } }
}

/** All-null Host-folded totals. */
function emptyTotals(): FusionStatsAggregate['totals'] {
  return {
    turns: null,
    steps: null,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    decodeTokens: null,
    decodeMs: null,
  }
}

/** Build one Host-folded statistics aggregate. */
function aggregate(overrides: Partial<FusionStatsAggregate> = {}): FusionStatsAggregate {
  return {
    sessions: 0,
    counted: 0,
    sessionStats: true,
    tokensComplete: true,
    totals: emptyTotals(),
    models: [],
    ...overrides,
  }
}

/** One bounded Sidekick history entry. */
function historyEntry(sessionId: string): FusionSidekickEntry {
  return {
    sessionId,
    batchId: null,
    state: 'ended',
    boundAt: '2026-12-01T00:00:00.000Z',
    endedAt: '2026-12-01T00:05:00.000Z',
  }
}

/** Build one projection with the fields a statistics test needs. */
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

describe('M7 statistics store (E1)', () => {
  it('recomputes on a face change only after the batched microtask flush', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    const initial = store.getSnapshot()
    let notifications = 0
    const notified: FusionStatsSnapshot[] = []
    const unsubscribe = store.subscribe(() => {
      notifications += 1
      notified.push(store.getSnapshot())
    })
    lead.stats.push(sessionStats(2, 5, 40, 1000))
    lead.usage.push(tokenUsage(100, 20, 300, 5))
    // The recompute is batched: no synchronous rebuild, no stale notification.
    expect(store.getSnapshot()).toBe(initial)
    expect(notifications).toBe(0)
    await flush()
    const next = store.getSnapshot()
    expect(next).not.toBe(initial)
    expect(next.lead).toMatchObject({
      turns: 2,
      steps: 5,
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 300,
      cacheWriteTokens: 5,
      decodeTokens: 40,
      decodeMs: 1000,
      hasData: true,
    })
    expect(notifications).toBe(1)
    expect(notified).toEqual([next])
    unsubscribe()
  })

  it('keeps the snapshot reference stable when a recompute produces the same content', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    lead.stats.push(sessionStats(1, 1, 10, 100))
    await flush()
    const stable = store.getSnapshot()
    let notifications = 0
    store.subscribe(() => { notifications += 1 })
    fixture.refreshList()
    await flush()
    expect(store.getSnapshot()).toBe(stable)
    expect(notifications).toBe(0)
  })

  it('subscribes the Lead unconditionally and folds the current Sidekick', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'kick-1' }))
    lead.stats.push(sessionStats(1, 2, 10, 500))
    lead.usage.push(tokenUsage(100, 5, 0, 0))
    sidekick.stats.push(sessionStats(3, 4, 30, 1500))
    sidekick.usage.push(tokenUsage(200, 7, 50, 1))
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.lead.turns).toBe(1)
    expect(snapshot.lead.inputTokens).toBe(100)
    expect(snapshot.sidekick.turns).toBe(3)
    expect(snapshot.sidekick.inputTokens).toBe(200)
    expect(snapshot.overall.turns).toBe(4)
    expect(snapshot.overall.inputTokens).toBe(300)
    expect(snapshot.sidekickSessions).toBe(1)
  })

  it('completes a history identity beyond the navigation list through the aggregate', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    lead.stats.push(sessionStats(2, 3, 20, 400))
    lead.usage.push(tokenUsage(10, 2, 5, 1))
    store.setView(view({
      statsAggregate: aggregate({
        sessions: 4,
        counted: 4,
        totals: {
          turns: 9,
          steps: 12,
          inputTokens: 4000,
          outputTokens: 300,
          cacheReadTokens: 1000,
          cacheWriteTokens: 40,
          decodeTokens: 500,
          decodeMs: 10000,
        },
        models: ['mock/old-model'],
      }),
    }))
    const snapshot = store.getSnapshot()
    expect(snapshot.sidekick.turns).toBe(9)
    expect(snapshot.sidekick.inputTokens).toBe(4000)
    expect(snapshot.sidekickSessions).toBe(4)
    expect(snapshot.overall.turns).toBe(11)
    expect(snapshot.overall.inputTokens).toBe(4010)
    expect(snapshot.models).toContain('mock/old-model')
    expect(snapshot.coverage).toBe('complete')
    expect(snapshot.partial).toBe(false)
  })

  it('folds durable identity through the aggregate and counts only the live Sidekick locally', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const live = fakeSession()
    const durable = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-live', fakeBinding(live))
    fixture.bind('kick-old', fakeBinding(durable))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    live.stats.push(sessionStats(2, 4, 30, 1000))
    live.usage.push(tokenUsage(50, 3, 10, 1))
    durable.stats.push(sessionStats(7, 9, 80, 3000))
    durable.usage.push(tokenUsage(500, 4, 200, 2))
    store.setView(view({
      sidekickSessionId: 'kick-live',
      sidekickHistory: [historyEntry('kick-old'), { ...historyEntry('kick-live'), state: 'live' }],
      statsAggregate: aggregate({
        sessions: 1,
        counted: 1,
        totals: { turns: 7, steps: 9, inputTokens: 500, outputTokens: 4, cacheReadTokens: 200, cacheWriteTokens: 2, decodeTokens: 80, decodeMs: 3000 },
        models: ['mock/old-model'],
      }),
    }))
    const snapshot = store.getSnapshot()
    // The live Sidekick is read from its Face; the durable one is counted exactly
    // once through the aggregate, never twice.
    expect(snapshot.sidekick.turns).toBe(9)
    expect(snapshot.sidekick.inputTokens).toBe(550)
    expect(snapshot.sidekickSessions).toBe(2)
    expect(snapshot.overall.turns).toBe(9)
    expect(snapshot.coverage).toBe('complete')
  })
  it('marks partial coverage and never fabricates zeros for unreadable counters', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.setSummary('kick-old', { tokenUsage: tokenUsage(100, 20, 50, 5) })
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'kick-old', statsAggregate: aggregate() }))
    const snapshot = store.getSnapshot()
    expect(snapshot.coverage).toBe('partial')
    expect(snapshot.partial).toBe(true)
    expect(snapshot.sidekick.inputTokens).toBe(100)
    expect(snapshot.sidekick.turns).toBeUndefined()
    expect(snapshot.overall.turns).toBeUndefined()
    expect(snapshot.missing.sessions).toBe(1)
    expect(snapshot.missing.metrics).toContain('turns')
  })

  it('reports unavailable when no native counter exists anywhere', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession()))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view())
    const snapshot = store.getSnapshot()
    expect(snapshot.coverage).toBe('unavailable')
    expect(snapshot.partial).toBe(false)
    expect(snapshot.overall.hasData).toBe(false)
    expect(snapshot.missing.sessions).toBe(0)
  })

  it('keeps the cache ratio null on mismatched counter coverage', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'kick-1' }))
    lead.stats.push(sessionStats(1, 1, 10, 100))
    lead.usage.push(tokenUsage(100, 5, 300, 0))
    sidekick.stats.push(sessionStats(1, 1, 10, 100))
    // The Sidekick reports an input count but no cache read count.
    sidekick.usage.push({ totals: { uncachedInputTokens: 500 } })
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.overall.cacheReadTokens).toBe(300)
    expect(snapshot.overall.inputTokens).toBe(600)
    expect(snapshot.cacheHitRatio).toBeNull()
  })

  it('weights the cache ratio and generation rate over matching raw counters', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({
      sidekickSessionId: 'kick-1',
      statsAggregate: aggregate({
        sessions: 2,
        counted: 2,
        totals: {
          turns: 3,
          steps: 4,
          inputTokens: 1000,
          outputTokens: 100,
          cacheReadTokens: 400,
          cacheWriteTokens: 10,
          decodeTokens: 60,
          decodeMs: 1200,
        },
      }),
    }))
    lead.stats.push(sessionStats(1, 1, 100, 1000))
    lead.usage.push(tokenUsage(100, 10, 300, 5))
    sidekick.stats.push(sessionStats(2, 2, 300, 1000))
    sidekick.usage.push(tokenUsage(900, 20, 100, 0))
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.coverage).toBe('complete')
    // (300 + 100 + 400) read over the same read-plus-input scope, never a mean of rates.
    expect(snapshot.cacheHitRatio).toBeCloseTo(800 / 2800, 10)
    // (100 + 300 + 60) tokens over (1000 + 1000 + 1200) ms, never a sum of rates.
    expect(snapshot.generationRate).toBeCloseTo((460 / 3200) * 1000, 10)
  })

  it('keeps the generation rate null when a contributing session lacks decode timing', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'kick-1', statsAggregate: aggregate() }))
    lead.stats.push(sessionStats(1, 1, 100, 1000))
    lead.usage.push(tokenUsage(10, 1, 0, 0))
    // Decoded tokens without a decode duration would distort a weighted rate.
    sidekick.stats.push({ turns: 2, steps: 2, decodeTokens: 300 })
    sidekick.usage.push(tokenUsage(10, 1, 0, 0))
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.overall.decodeTokens).toBe(400)
    expect(snapshot.overall.decodeMs).toBe(1000)
    expect(snapshot.generationRate).toBeNull()
  })

  it('subscribes one face set per identity and folds a repeated identity once', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const first = fakeSession()
    const second = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(first))
    fixture.bind('kick-2', fakeBinding(second))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    const projection = view({
      sidekickSessionId: 'kick-1',
      sidekickHistory: [historyEntry('kick-2'), historyEntry('kick-1')],
    })
    store.setView(projection)
    store.setView(projection)
    let notifications = 0
    store.subscribe(() => { notifications += 1 })
    store.subscribe(() => { notifications += 1 })
    expect(first.stats.listenerCount()).toBe(1)
    expect(second.stats.listenerCount()).toBe(1)
    expect(store.getSnapshot().sidekickSessions).toBe(2)
    first.stats.push(sessionStats(2, 2, 20, 200))
    first.usage.push(tokenUsage(20, 2, 0, 0))
    second.stats.push(sessionStats(3, 3, 30, 300))
    second.usage.push(tokenUsage(30, 3, 0, 0))
    await flush()
    expect(store.getSnapshot().sidekick.turns).toBe(5)
    expect(store.getSnapshot().sidekickSessions).toBe(2)
    // Two subscribers, one batched recompute: each listener fires exactly once.
    expect(notifications).toBe(2)
  })

  it('rebuilds the Lead faces when the Session binding object is replaced', async () => {
    const fixture = fakeSessions()
    const firstSession = fakeSession()
    fixture.bind('lead-1', fakeBinding(firstSession))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    firstSession.stats.push(sessionStats(1, 1, 10, 100))
    firstSession.usage.push(tokenUsage(10, 1, 0, 0))
    await flush()
    expect(store.getSnapshot().lead.turns).toBe(1)
    const secondSession = fakeSession()
    fixture.bind('lead-1', fakeBinding(secondSession))
    // A Session-list change is an ordinary reconcile trigger.
    fixture.refreshList()
    await flush()
    expect(firstSession.stats.listenerCount()).toBe(0)
    expect(store.getSnapshot().lead.turns).toBeUndefined()
    // A late delivery from the released face cannot leak its old counters.
    firstSession.stats.push(sessionStats(99, 99, 99, 99))
    firstSession.stats.deliverLate()
    await flush()
    expect(store.getSnapshot().lead.turns).toBeUndefined()
    secondSession.stats.push(sessionStats(7, 7, 70, 700))
    await flush()
    expect(store.getSnapshot().lead.turns).toBe(7)
    expect(store.getSnapshot().lead.decodeTokens).toBe(70)
  })

  it('releases the faces of a history identity that leaves the projection', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickHistory: [historyEntry('kick-1')] }))
    expect(sidekick.stats.listenerCount()).toBe(1)
    store.setView(view())
    expect(sidekick.stats.listenerCount()).toBe(0)
    expect(store.getSnapshot().sidekickSessions).toBe(0)
  })

  it('ignores a projection that belongs to another Lead', () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession()))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({
      statsAggregate: aggregate({ sessions: 2, counted: 2 }),
    }))
    const before = store.getSnapshot()
    expect(before.sidekickSessions).toBe(2)
    store.setView(view({
      leadSessionId: 'other-lead',
      sidekickSessionId: null,
      statsAggregate: null,
    }))
    expect(store.getSnapshot()).toBe(before)
    expect(store.getSnapshot().leadSessionId).toBe('lead-1')
  })

  it('releases every face and listener on dispose', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const sidekick = fakeSession()
    fixture.bind('lead-1', fakeBinding(lead))
    fixture.bind('kick-1', fakeBinding(sidekick))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'kick-1' }))
    let notifications = 0
    store.subscribe(() => { notifications += 1 })
    lead.stats.push(sessionStats(1, 1, 10, 100))
    await flush()
    expect(notifications).toBe(1)
    const last = store.getSnapshot()
    store.dispose()
    expect(lead.stats.listenerCount()).toBe(0)
    expect(sidekick.stats.listenerCount()).toBe(0)
    expect(fixture.listListenerCount()).toBe(0)
    lead.stats.push(sessionStats(2, 2, 20, 200))
    sidekick.stats.push(sessionStats(2, 2, 20, 200))
    fixture.refreshList()
    await flush()
    expect(notifications).toBe(1)
    expect(store.getSnapshot()).toBe(last)
    const unsubscribe = store.subscribe(() => { notifications += 1 })
    unsubscribe()
    expect(notifications).toBe(1)
  })

  it('keys the store by the live Session binding and releases it with the binding scope', () => {
    const fixture = fakeSessions()
    const lead = fakeSession()
    const binding = fakeBinding(lead)
    fixture.bind('lead-1', binding)
    const first = statsStoreOf(fixture.sessions, 'lead-1')
    expect(first).toBeDefined()
    expect(statsStoreOf(fixture.sessions, 'lead-1')).toBe(first)
    expect(statsStoreOf(fixture.sessions, 'missing-lead')).toBeUndefined()
    expect(lead.stats.listenerCount()).toBe(1)
    binding.disposeScope()
    expect(lead.stats.listenerCount()).toBe(0)
    const replacement = statsStoreOf(fixture.sessions, 'lead-1')
    expect(replacement).not.toBe(first)
    expect(lead.stats.listenerCount()).toBe(1)
  })

  it('keeps the native token and model semantics in figuresOf', () => {
    const empty = figuresOf(null, null, null)
    expect(empty.hasData).toBe(false)
    expect(empty.turns).toBeUndefined()
    expect(empty.inputTokens).toBeUndefined()
    expect(cacheHitRatioOf(empty.cacheReadTokens, empty.inputTokens)).toBeNull()
    expect(generationRateOf(empty.decodeTokens, empty.decodeMs)).toBeNull()

    const figures = figuresOf(
      sessionStats(3, 7, 200, 4000),
      tokenUsage(100, 50, 300, 0),
      { lastUsed: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' }, next: null },
    )
    expect(figures).toMatchObject({
      turns: 3,
      steps: 7,
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 300,
      cacheWriteTokens: 0,
      decodeTokens: 200,
      decodeMs: 4000,
      model: 'mock/mock-lead',
      hasData: true,
    })
    // A bare selection value is still accepted (Session-summary fallback shape).
    expect(figuresOf(null, null, { provider: 'mock', model: 'flat' }).model).toBe('mock/flat')
    expect(figuresOf(null, null, { lastUsed: null, next: { provider: 'mock', model: 'next' } }).model).toBe('mock/next')

    const partial = figuresOf({ turns: 2 }, null, null)
    const folded = foldFigures(figures, partial)
    expect(folded.turns).toBe(5)
    expect(folded.inputTokens).toBe(100)
    expect(folded.decodeTokens).toBe(200)
    const without = foldFigures(figuresOf(null, null, null), figuresOf(null, null, null))
    expect(without.hasData).toBe(false)
    expect(without.turns).toBeUndefined()
    expect(without.cacheReadTokens).toBeUndefined()
  })

  it('recomputes weighted cache and generation aggregates from raw counters', () => {
    const lead = figuresOf(
      sessionStats(1, 1, 100, 1000),
      tokenUsage(100, 10, 300, 0),
      null,
    )
    const sidekick = figuresOf(
      sessionStats(2, 2, 300, 1000),
      tokenUsage(900, 20, 100, 0),
      null,
    )
    const overall = foldFigures(lead, sidekick)
    expect(cacheHitRatioOf(overall.cacheReadTokens, overall.inputTokens)).toBeCloseTo(400 / 1400, 10)
    expect(generationRateOf(overall.decodeTokens, overall.decodeMs)).toBeCloseTo(200, 10)
    expect(overall.turns).toBe(3)
  })
})
