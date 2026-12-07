/**
 * Client projection store: version fence, scope and teardown (E1).
 *
 * The browser consumes the native projection face through this store. These
 * tests use a deterministic fake face, not a transport, so the contract under
 * test is exactly the store's: validate, refuse an older aggregate version,
 * scope to one Lead, and stop on dispose.
 *
 * @module tests/unit/m7-client-projection
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionLeadStore, parseFusionView } from '../../packages/client/src/projection.ts'

/** One valid projection value of a Fusion Lead. */
function view(leadSessionId: string, stateVersion: number, projectionRevision = stateVersion): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision,
    stateVersion,
    phase: 'lead-active',
    convergence: 'settled',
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
    legalActions: ['status', 'stop'],
    routing: { lead: null, sidekick: null },
    updatedAt: new Date(0).toISOString(),
  }
}

/** One fake observable projection face plus its push handle. */
function faceOf(initial: unknown) {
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
    push(next: unknown) {
      value = next
      for (const listener of listeners) listener()
    },
    count: () => listeners.size,
  }
}

/** Minimal Session controller shape the store reads. */
function sessionsOf(face: ReturnType<typeof faceOf>['face']) {
  return {
    binding: () => ({ session: { projections: { faceOf: () => face } } }),
  } as never
}

describe('M7 client projection store (E1)', () => {
  it('accepts the newest aggregate version and refuses a stale frame', () => {
    const fixture = faceOf(view('lead-store', 1))
    const store = new FusionLeadStore(sessionsOf(fixture.face), 'lead-store')
    let notifications = 0
    const unsubscribe = store.subscribe(() => { notifications += 1 })
    fixture.push(view('lead-store', 2))
    expect(store.getSnapshot()?.stateVersion).toBe(2)
    fixture.push(view('lead-store', 1))
    expect(store.getSnapshot()?.stateVersion).toBe(2)
    expect(store.diagnostics.staleRejected).toBe(1)
    fixture.push(view('lead-store', 3))
    expect(store.getSnapshot()?.stateVersion).toBe(3)
    expect(notifications).toBe(2)
    unsubscribe()
    store.dispose()
  })

  it('refuses a foreign Lead, a malformed value and stops after dispose', () => {
    const fixture = faceOf(view('lead-scope', 4))
    const store = new FusionLeadStore(sessionsOf(fixture.face), 'lead-scope')
    fixture.push(view('lead-other', 5))
    expect(store.getSnapshot()?.leadSessionId).toBe('lead-scope')
    expect(store.diagnostics.invalidRejected).toBeGreaterThan(0)
    fixture.push({ schemaVersion: 99 })
    expect(store.getSnapshot()?.leadSessionId).toBe('lead-scope')
    const listeners = fixture.count()
    store.dispose()
    const before = store.getSnapshot()
    fixture.push(view('lead-scope', 6))
    expect(store.getSnapshot()).toBe(before)
    expect(fixture.count()).toBeLessThanOrEqual(listeners)
  })

  it('refuses a same-revision conflict and accepts the next revision', () => {
    const fixture = faceOf(view('lead-conflict', 1, 1))
    const store = new FusionLeadStore(sessionsOf(fixture.face), 'lead-conflict')
    fixture.push(view('lead-conflict', 2, 1))
    expect(store.getSnapshot()?.stateVersion).toBe(1)
    expect(store.diagnostics.conflictRejected).toBe(1)
    fixture.push(view('lead-conflict', 3, 2))
    expect(store.getSnapshot()?.stateVersion).toBe(3)
    store.dispose()
  })

  it('parses only a well-formed Fusion wire value', () => {
    expect(parseFusionView(view('lead-parse', 1), 'lead-parse').view).not.toBeNull()
    expect(parseFusionView(view('lead-parse', 1), 'lead-other').view).toBeNull()
    expect(parseFusionView({ ...view('lead-parse', 1), schemaVersion: 3 }, 'lead-parse').view).toBeNull()
    expect(parseFusionView({ ...view('lead-parse', 1), approvals: 'none' }, 'lead-parse').view).toBeNull()
  })

  it('reads a legacy statistics aggregate without the completeness flag as incomplete', () => {
    const aggregate = {
      sessions: 1,
      counted: 1,
      sessionStats: true,
      tokensComplete: true,
      totals: {
        turns: 1, steps: 1, inputTokens: 1, outputTokens: 1,
        cacheReadTokens: 1, cacheWriteTokens: 1, decodeTokens: 1, decodeMs: 1,
      },
      models: [],
    }
    const legacy = parseFusionView({ ...view('lead-parse', 1), statsAggregate: aggregate } as never, 'lead-parse').view
    expect(legacy!.statsAggregate).not.toBeNull()
    // A record published before the flag existed cannot prove complete coverage.
    expect(legacy!.statsAggregate!.statsComplete).toBe(false)
    const current = parseFusionView({
      ...view('lead-parse', 1),
      statsAggregate: { ...aggregate, statsComplete: true },
    } as never, 'lead-parse').view
    expect(current!.statsAggregate!.statsComplete).toBe(true)
    // A malformed flag refuses the whole value instead of guessing.
    expect(parseFusionView({
      ...view('lead-parse', 1),
      statsAggregate: { ...aggregate, statsComplete: 'yes' },
    } as never, 'lead-parse').view).toBeNull()
  })

  it('validates optional timing counters, inclusion counts and the identity count', () => {
    const aggregate = {
      sessions: 1,
      counted: 1,
      sessionStats: true,
      statsComplete: true,
      tokensComplete: true,
      totals: {
        turns: 1, steps: 1, inputTokens: 1, outputTokens: 1,
        cacheReadTokens: 1, cacheWriteTokens: 1, decodeTokens: 1, decodeMs: 1,
        llmMs: 70, toolMs: 14, ttftMs: 25, ttftSteps: 2,
      },
      timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 },
      models: [],
    }
    const parse = (statsAggregate: unknown, extra: Record<string, unknown> = {}) => parseFusionView({
      ...view('lead-parse', 1),
      ...extra,
      statsAggregate,
    }, 'lead-parse').view

    expect(parse(aggregate)?.statsAggregate?.totals.llmMs).toBe(70)
    expect(parse({ ...aggregate, counted: -1 })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: undefined })?.statsAggregate).not.toBeNull()
    expect(parse({ ...aggregate, timingCoverage: false })).toBeNull()
    expect(parse({ ...aggregate, totals: { ...aggregate.totals, turns: -1 } })).toBeNull()
    expect(parse({ ...aggregate, totals: { ...aggregate.totals, llmMs: Number.NaN } })).toBeNull()
    expect(parse({ ...aggregate, totals: { ...aggregate.totals, toolMs: -1 } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 1.5, toolMs: 1, ttft: 1 } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 2, toolMs: 1, ttft: 1 } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { ...aggregate.timingCoverage, toolMs: 2 } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { ...aggregate.timingCoverage, ttft: 2 } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 }, totals: { ...aggregate.totals, llmMs: null } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 }, totals: { ...aggregate.totals, toolMs: null } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 }, totals: { ...aggregate.totals, ttftMs: null } })).toBeNull()
    expect(parse({ ...aggregate, timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 }, totals: { ...aggregate.totals, ttftSteps: null } })).toBeNull()

    const unsafe = Number.MAX_SAFE_INTEGER + 1
    const unsafeAggregate = {
      ...aggregate,
      sessions: unsafe,
      counted: unsafe,
      timingCoverage: { llmMs: unsafe, toolMs: 1, ttft: 1 },
    }
    expect(parse(unsafeAggregate)).toBeNull()
    expect(parse(aggregate, { sidekickIdentityCount: 1 })?.sidekickIdentityCount).toBe(1)
    expect(parse(aggregate, { sidekickIdentityCount: 1.5 })).toBeNull()
    expect(parse(aggregate, { sidekickIdentityCount: unsafe })).toBeNull()
    expect(parse(aggregate)?.sidekickIdentityCount).toBeUndefined()
  })
})
