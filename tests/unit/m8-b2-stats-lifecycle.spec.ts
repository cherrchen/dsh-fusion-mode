/**
 * Statistics store resource lifecycle and cache-ratio scope correctness (M8-B2).
 *
 * One FusionStatsStore exists per Lead binding no matter how often the pill
 * mounts, unmounting releases listeners without touching the store, dispose
 * releases every native face and the list subscription, a view of another Lead
 * is discarded, and the cache hit ratio is computed only from summed raw
 * counters over a complete token scope — never an average of ratios and never
 * with a silently zero cache-write denominator.
 *
 * @module tests/unit/m8-b2-stats-lifecycle
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView, FusionSidekickEntry, FusionStatsAggregate } from '../../packages/contracts/src/index.ts'
import { FusionStatsStore, cacheHitRatioOf, statsStoreOf } from '../../packages/client/src/stats.ts'

/** One fake observable projection face. */
interface FakeFace {
  readonly face: { getSnapshot(): unknown; subscribe(listener: () => void): () => void }
  push(value: unknown): void
  deliverLate(): void
  listenerCount(): number
}

/** Build one fake projection face. */
function fakeFace(initial: unknown): FakeFace {
  let value = initial
  const listeners = new Set<() => void>()
  const ever = new Set<() => void>()
  return {
    face: {
      getSnapshot: () => value,
      subscribe: (listener) => {
        listeners.add(listener)
        ever.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    push(next) { value = next; for (const listener of [...listeners]) listener() },
    deliverLate() { for (const listener of [...ever]) listener() },
    listenerCount: () => listeners.size,
  }
}

/** One fake Native Session with the three statistics projections. */
function fakeSession(initial: { stats?: unknown; usage?: unknown; model?: unknown } = {}) {
  const stats = fakeFace(initial.stats)
  const usage = fakeFace(initial.usage)
  const model = fakeFace(initial.model)
  return {
    stats, usage, model,
    projections: {
      faceOf: (key: string) => key === 'sessionStats' ? stats.face : key === 'tokenUsage' ? usage.face : model.face,
    },
  }
}

/** One fake Session binding with a Cordis-style effect scope. */
function fakeBinding(session: ReturnType<typeof fakeSession>) {
  const disposers: (() => void)[] = []
  return {
    session,
    ctx: { effect: (callback: () => () => void) => { disposers.push(callback()) } },
    disposeScope: () => { for (const dispose of disposers.splice(0)) dispose() },
  }
}

/** One fake client Session controller. */
function fakeSessions() {
  const bindings = new Map<string, ReturnType<typeof fakeBinding>>()
  const listListeners = new Set<() => void>()
  const listState: unknown = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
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
    bind: (id: string, binding: ReturnType<typeof fakeBinding>) => { bindings.set(id, binding) },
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
  return { turns: null, steps: null, inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, decodeTokens: null, decodeMs: null }
}

/** Build one Host-folded statistics aggregate. */
function aggregate(overrides: Partial<FusionStatsAggregate> = {}): FusionStatsAggregate {
  return { sessions: 0, counted: 0, sessionStats: true, statsComplete: true, tokensComplete: true, totals: emptyTotals(), models: [], ...overrides }
}

/** One bounded Sidekick history entry. */
function historyEntry(sessionId: string): FusionSidekickEntry {
  return { sessionId, batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-01T00:05:00.000Z' }
}

/** Build one projection view. */
function view(overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2, present: true, leadSessionId: 'lead-1', projectionRevision: 1, stateVersion: 1,
    phase: 'idle', convergence: 'idle', stopRequested: false, pauseRequested: false, epoch: 1,
    userTaskId: null, batchId: null, sidekickSessionId: null, activationId: null, sidekickHistory: [],
    leadActivity: 'idle', sidekickActivity: null, approvals: [], recovery: null, plan: null, handoffs: [],
    legalActions: ['status'], routing: { lead: null, sidekick: null }, defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null, updatedAt: '2026-12-01T00:00:00.000Z', ...overrides,
  }
}

describe('M8-B2 statistics lifecycle', () => {
  it('resolves exactly one store per Lead binding across repeated mounts', () => {
    const fixture = fakeSessions()
    const binding = fakeBinding(fakeSession())
    fixture.bind('lead-1', binding)
    const first = statsStoreOf(fixture.sessions, 'lead-1')
    const second = statsStoreOf(fixture.sessions, 'lead-1')
    const third = statsStoreOf(fixture.sessions, 'lead-1')
    expect(first).toBeDefined()
    expect(second).toBe(first)
    expect(third).toBe(first)
    // Exactly one list subscription exists no matter how many resolutions ran.
    expect(fixture.listListenerCount()).toBe(1)
    binding.disposeScope()
  })

  it('keeps the store alive across pill unmounts and never duplicates subscriptions', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession({ stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 5, 5, 0) })
    const binding = fakeBinding(lead)
    fixture.bind('lead-1', binding)
    const store = statsStoreOf(fixture.sessions, 'lead-1')!
    // Simulate two mount/unmount cycles of a pill: listeners come and go but the
    // store, its faces and the single list subscription stay.
    const unmount1 = store.subscribe(() => undefined)
    const unmount2 = store.subscribe(() => undefined)
    unmount1()
    unmount2()
    const statsListenersBefore = lead.stats.listenerCount()
    const unmount3 = store.subscribe(() => undefined)
    expect(statsStoreOf(fixture.sessions, 'lead-1')).toBe(store)
    expect(fixture.listListenerCount()).toBe(1)
    expect(lead.stats.listenerCount()).toBe(statsListenersBefore)
    unmount3()
    binding.disposeScope()
    await flush()
  })

  it('discards a view belonging to another Lead instead of mixing scopes', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({ usage: tokenUsage(10, 5, 5, 0) })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickHistory: [historyEntry('sidekick-1')], statsAggregate: aggregate({ sessions: 1, counted: 1 }) }))
    await flush()
    const before = store.getSnapshot()
    expect(before.sidekickSessions).toBe(1)
    // A stale view of another Lead arriving after a Session switch is ignored.
    store.setView(view({ leadSessionId: 'lead-2', sidekickHistory: [], statsAggregate: null }))
    await flush()
    expect(store.getSnapshot().sidekickSessions).toBe(1)
    expect(store.getSnapshot()).toBe(before)
    store.dispose()
  })

  it('dispose releases every face, the list subscription and silences late deliveries', async () => {
    const fixture = fakeSessions()
    const lead = fakeSession({ stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 5, 5, 0) })
    const binding = fakeBinding(lead)
    fixture.bind('lead-1', binding)
    const store = statsStoreOf(fixture.sessions, 'lead-1')!
    let notified = 0
    store.subscribe(() => { notified += 1 })
    await flush()
    const notifiedBeforeDispose = notified
    binding.disposeScope()
    expect(fixture.listListenerCount()).toBe(0)
    expect(lead.stats.listenerCount()).toBe(0)
    expect(lead.usage.listenerCount()).toBe(0)
    // A stale face delivery after dispose must not recompute or notify.
    lead.stats.deliverLate()
    fixture.refreshList()
    await flush()
    expect(notified).toBe(notifiedBeforeDispose)
    // A second dispose is a no-op.
    store.dispose()
  })

  it('computes the cache ratio from summed raw counters including cache writes', () => {
    // read 30 over (10 uncached + 30 read + 10 write) = 0.6: writes join the denominator.
    expect(cacheHitRatioOf(30, 10, 10)).toBeCloseTo(0.6, 10)
    // A missing cache write is unknown, never a silent zero.
    expect(cacheHitRatioOf(30, 10, undefined)).toBeNull()
    // A real zero write degenerates to the two-term formula.
    expect(cacheHitRatioOf(30, 10, 0)).toBeCloseTo(0.75, 10)
    // A zero denominator is unknown.
    expect(cacheHitRatioOf(0, 0, 0)).toBeNull()
    expect(cacheHitRatioOf(undefined, 10, 0)).toBeNull()
    expect(cacheHitRatioOf(30, undefined, 0)).toBeNull()
  })

  it('sums raw counters across sessions instead of averaging ratios', async () => {
    const fixture = fakeSessions()
    // Lead: read 90 / (10 + 90) = 90%; Sidekick: read 10 / (990 + 10) = 1%.
    // The summed ratio is 100/1100 ≈ 9.1%, not the 45.5% mean of the two ratios.
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 5, 90, 0),
    })))
    fixture.bind('sidekick-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(990, 5, 10, 0),
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'sidekick-1', statsAggregate: aggregate() }))
    fixture.refreshList()
    await flush()
    const ratio = store.getSnapshot().cacheHitRatio
    expect(ratio).not.toBeNull()
    expect(ratio!).toBeCloseTo(100 / 1100, 10)
    expect(ratio!).not.toBeCloseTo((0.9 + 0.01) / 2, 5)
    store.dispose()
  })

  it('keeps the ratio unknown when a scope session misses the write counter', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 5, 90, 0),
    })))
    // This Sidekick exposes token usage but no cacheWriteTokens counter.
    const sidekickUsage = { totals: { uncachedInputTokens: 100, outputTokens: 5, cacheReadTokens: 10 } }
    fixture.bind('sidekick-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: sidekickUsage,
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ sidekickSessionId: 'sidekick-1', statsAggregate: aggregate() }))
    fixture.refreshList()
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.cacheHitRatio).toBeNull()
    expect(snapshot.coverage).not.toBe('complete')
    store.dispose()
  })

  it('keeps the ratio unknown when the Host aggregate lacks write totals', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 5, 90, 0),
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({
      sidekickHistory: [],
      statsAggregate: aggregate({
        sessions: 1, counted: 1,
        totals: { ...emptyTotals(), inputTokens: 100, cacheReadTokens: 10, cacheWriteTokens: null },
      }),
    }))
    await flush()
    expect(store.getSnapshot().cacheHitRatio).toBeNull()
    // A complete aggregate with real write counters yields the summed ratio.
    store.setView(view({
      sidekickHistory: [],
      statsAggregate: aggregate({
        sessions: 1, counted: 1,
        totals: { ...emptyTotals(), inputTokens: 100, outputTokens: 5, cacheReadTokens: 10, cacheWriteTokens: 100, decodeTokens: 10, decodeMs: 100, turns: 1, steps: 1 },
      }),
    }))
    await flush()
    // Lead read 90/(10+90+0)=0.9, aggregate read 10/(100+10+100): summed read 100 over (110 + 100 + 100) writes+inputs.
    expect(store.getSnapshot().cacheHitRatio).toBeCloseTo(100 / (10 + 100 + 90 + 10 + 0 + 100), 10)
    store.dispose()
  })

  it('keeps exact zero timings and uses the Host identity count only when published', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(0, 0, 0, 0), usage: tokenUsage(0, 0, 0, 0),
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({ statsAggregate: aggregate() }))
    await flush()
    const legacy = store.getSnapshot()
    expect(legacy.lead.llmMs).toBe(0)
    expect(legacy.lead.toolMs).toBe(0)
    expect(legacy.lead.ttftMs).toBe(0)
    expect(legacy.lead.ttftSteps).toBe(0)
    expect(legacy.sidekickIdentityCount).toBeUndefined()
    expect(legacy.sidekickSessions).toBe(0)

    // The Host may know more durable identities than the bounded history and an
    // unstamped aggregate disclose locally; the exact count is still authoritative.
    store.setView(view({ sidekickIdentityCount: 21, statsAggregate: aggregate() }))
    await flush()
    const counted = store.getSnapshot()
    expect(counted.sidekickIdentityCount).toBe(21)
    expect(counted.sidekickSessions).toBe(0)
    expect(counted.performanceCoverage?.lead).toEqual({ llmMs: true, toolMs: true, ttft: true })
    expect(counted.performanceCoverage?.sidekick).toEqual({ llmMs: false, toolMs: false, ttft: false })

    store.setView(view({ sidekickIdentityCount: 1, statsAggregate: null }))
    await flush()
    const incomplete = store.getSnapshot()
    expect(incomplete.sidekickIdentityCount).toBe(1)
    expect(incomplete.performanceCoverage?.sidekick).toEqual({ llmMs: false, toolMs: false, ttft: false })

    store.setView(view({ sidekickIdentityCount: 0, statsAggregate: aggregate() }))
    await flush()
    const empty = store.getSnapshot()
    expect(empty.sidekickIdentityCount).toBe(0)
    expect(empty.performanceCoverage?.sidekick).toEqual({ llmMs: true, toolMs: true, ttft: true })

    store.setView(view({ present: false }))
    await flush()
    const absent = store.getSnapshot()
    expect(absent.sidekickIdentityCount).toBeUndefined()
    expect(absent.performanceCoverage?.sidekick).toEqual({ llmMs: false, toolMs: false, ttft: false })
    store.dispose()
  })

  it('folds the weighted TTFT pair across one live Sidekick and the Host aggregate', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 1, 0, 0),
    })))
    fixture.bind('kick-live', fakeBinding(fakeSession({
      stats: { ...sessionStats(1, 1, 10, 100), llmMs: 10, toolMs: 5, ttftMs: 30, ttftSteps: 1 },
      usage: tokenUsage(10, 1, 0, 0),
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({
      sidekickSessionId: 'kick-live',
      sidekickIdentityCount: 3,
      sidekickHistory: [historyEntry('kick-old-1'), historyEntry('kick-old-2')],
      statsAggregate: aggregate({
        sessions: 2,
        counted: 2,
        totals: {
          ...emptyTotals(), turns: 2, steps: 2, inputTokens: 20, outputTokens: 2,
          decodeTokens: 20, decodeMs: 200, llmMs: 20, toolMs: 10, ttftMs: 210, ttftSteps: 3,
        },
        timingCoverage: { llmMs: 2, toolMs: 2, ttft: 2 },
      }),
    }))
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.sidekick.ttftMs).toBe(240)
    expect(snapshot.sidekick.ttftSteps).toBe(4)
    expect(snapshot.sidekick.llmMs).toBe(30)
    expect(snapshot.sidekick.toolMs).toBe(15)
    expect(snapshot.performanceCoverage?.sidekick).toEqual({ llmMs: true, toolMs: true, ttft: true })
    store.dispose()
  })

  it('keeps timing coverage independent and treats a legacy aggregate as unknown', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 1, 0, 0),
    })))
    const liveStats = sessionStats(1, 1, 10, 100)
    delete liveStats.toolMs
    fixture.bind('kick-live', fakeBinding(fakeSession({
      stats: { ...liveStats, llmMs: 10, ttftMs: 30, ttftSteps: 1 },
      usage: tokenUsage(10, 1, 0, 0),
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    const base = {
      sidekickSessionId: 'kick-live' as const,
      sidekickIdentityCount: 2,
      sidekickHistory: [historyEntry('kick-old')],
    }
    store.setView(view({
      ...base,
      statsAggregate: aggregate({
        sessions: 1,
        counted: 1,
        totals: { ...emptyTotals(), llmMs: 20, toolMs: null, ttftMs: 210, ttftSteps: 3 },
        timingCoverage: { llmMs: 1, toolMs: 0, ttft: 1 },
      }),
    }))
    await flush()
    expect(store.getSnapshot().performanceCoverage?.sidekick).toEqual({ llmMs: true, toolMs: false, ttft: true })

    // An aggregate published before inclusion counts existed can carry totals,
    // but it cannot prove that every folded Session contributed them.
    store.setView(view({
      ...base,
      statsAggregate: aggregate({
        sessions: 1,
        counted: 1,
        totals: { ...emptyTotals(), llmMs: 20, toolMs: 10, ttftMs: 210, ttftSteps: 3 },
      }),
    }))
    await flush()
    expect(store.getSnapshot().performanceCoverage?.sidekick).toEqual({ llmMs: false, toolMs: false, ttft: false })
    store.dispose()
  })

  it('attributes actual-used models to the Sidekick role without borrowing the Lead model', async () => {
    const fixture = fakeSessions()
    fixture.bind('lead-1', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 1, 0, 0),
      model: { lastUsed: { provider: 'mock', model: 'shared' }, next: { provider: 'mock', model: 'pending' } },
    })))
    fixture.bind('kick-live', fakeBinding(fakeSession({
      stats: sessionStats(1, 1, 10, 100), usage: tokenUsage(10, 1, 0, 0),
      model: { lastUsed: { provider: 'mock', model: 'shared' }, next: { provider: 'mock', model: 'pending' } },
    })))
    const store = new FusionStatsStore(fixture.sessions, 'lead-1')
    store.setView(view({
      sidekickSessionId: 'kick-live',
      sidekickIdentityCount: 2,
      sidekickHistory: [historyEntry('kick-old')],
      statsAggregate: aggregate({
        sessions: 1, counted: 1, models: ['mock/historical'],
        totals: { ...emptyTotals(), turns: 1, steps: 1, inputTokens: 10, outputTokens: 1,
          cacheReadTokens: 0, cacheWriteTokens: 0, decodeTokens: 10, decodeMs: 100 },
      }),
    }))
    await flush()
    const snapshot = store.getSnapshot()
    expect(snapshot.lead.model).toBe('mock/shared')
    expect(snapshot.sidekickModels).toEqual(['mock/shared', 'mock/historical'])
    expect(snapshot.models).toEqual(['mock/shared', 'mock/historical'])
    expect(snapshot.models).not.toContain('mock/pending')
    store.dispose()
  })
})
