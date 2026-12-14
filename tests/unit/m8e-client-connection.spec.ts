// @vitest-environment jsdom

/**
 * M8-E readiness lifecycle edges (E-04).
 *
 * Readiness is a revocable credential. These tests cover the paths the happy
 * path never reaches: a probe that throws synchronously, a third consecutive
 * failure while already unresponsive, a read that settles after disposal or
 * after its epoch was revoked, a Session whose binding appears mid-read, and
 * the React hook's acquire/watch/release symmetry.
 *
 * @module tests/unit/m8e-client-connection
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionGeneration, ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionReadiness, dropOwnedTimer, useFusionReadiness, type FusionReadinessSnapshot } from '../../packages/client/src/connection.ts'

/** One push-based observable source. */
interface PushSource<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  push(next: T): void
}

/** Build one observable source. */
function source<T>(initial: T): PushSource<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    push(next: T): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** One connection generation carrying the required Host facts. */
function generationOf(id: number): ConnectionGeneration {
  return { id, host: { home: '/tmp/dsh-home' } }
}

/** One valid projection value of a Fusion Lead. */
function viewOf(leadSessionId: string): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'lead-active',
    convergence: 'settled',
    stopRequested: false,
    pauseRequested: false,
    sessionArchived: false,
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
    updatedAt: '2026-12-13T00:00:00.000Z',
  }
}

/** Projection read lifecycle the native Session list publishes. */
type ProjectionState = 'idle' | 'loading' | 'ready' | 'error'

/** One fake native Session binding. */
interface FakeBinding {
  readonly session: { readonly projections: { faceOf(key: string): PushSource<unknown> | undefined } }
}

/** Deterministic stand-in for the client Session controller. */
class FakeSessions {
  readonly states = new Map<string, ProjectionState>()

  readonly faces = new Map<string, PushSource<unknown>>()

  readonly bindings = new Map<string, FakeBinding>()

  readonly syncCalls: string[] = []

  refresh: (sessionId: string) => Promise<void> = async () => undefined

  private readonly listListeners = new Set<() => void>()

  readonly list = {
    getSnapshot: () => ({
      projectionsBySession: Object.fromEntries([...this.states].map(([id, state]) => [id, { state }])),
    }),
    subscribe: (listener: () => void) => {
      this.listListeners.add(listener)
      return () => { this.listListeners.delete(listener) }
    },
  }

  binding(sessionId: string): FakeBinding | undefined {
    return this.bindings.get(String(sessionId))
  }

  asSessions(): never { return this as never }

  bind(sessionId: string, value: unknown = viewOf(sessionId)): void {
    if (!this.faces.has(sessionId)) this.faces.set(sessionId, source(value))
    this.bindings.set(sessionId, this.bindingOf(sessionId))
    this.notifyList()
  }

  ready(sessionId: string): void {
    this.bind(sessionId)
    this.setState(sessionId, 'ready')
  }

  unbind(sessionId: string): void {
    this.bindings.delete(sessionId)
    this.notifyList()
  }

  /** Replace a binding identity without publishing the list update. */
  replaceBindingSilently(sessionId: string): void {
    this.bindings.set(sessionId, this.bindingOf(sessionId))
  }

  setState(sessionId: string, state: ProjectionState): void {
    this.states.set(sessionId, state)
    this.notifyList()
  }

  notifyList(): void {
    for (const listener of [...this.listListeners]) listener()
  }

  refreshProjections(sessionId: string): Promise<void> {
    this.syncCalls.push(sessionId)
    return this.refresh(sessionId)
  }

  private bindingOf(sessionId: string): FakeBinding {
    return { session: { projections: { faceOf: () => this.faces.get(sessionId) } } }
  }
}

/** Let queued microtasks and promise continuations settle. */
async function flush(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

/** Test-only reach into the private lifecycle methods that have no public trigger. */
interface ReadinessInternals {
  onGenerationChanged(): void
  onListChanged(): void
  startSync(sessionId: string, generation: number): void
  scheduleSync(): void
  startProbing(): void
  tick(): void
  bump(): void
  acceptance(sessionId: string): unknown
  derive(sessionId: string | null): FusionReadinessSnapshot
}

/** Read the private lifecycle surface of one controller. */
function internalsOf(readiness: FusionReadiness): ReadinessInternals {
  // The lifecycle methods are private by API design, not by behavior; the
  // disposal guards they carry are only observable by calling them directly.
  return readiness as unknown as ReadinessInternals
}

let container: HTMLDivElement
let root: Root

// React reads this test-only global, which lib.dom does not declare.
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

describe('M8-E bounded timer guard (E-04)', () => {
  it('drops exactly the fired handle and leaves another live one owned', () => {
    expect.hasAssertions()
    const fired = setTimeout(() => undefined, 60_000)
    const stillLive = setTimeout(() => undefined, 60_000)
    const timeouts = new Set([fired, stillLive])
    dropOwnedTimer(timeouts, fired)
    // A blanket clear() would pass the old test but is wrong: only the fired
    // handle may leave the owned set.
    expect(timeouts.has(fired)).toBe(false)
    expect(timeouts.has(stillLive)).toBe(true)
    expect(timeouts.size).toBe(1)
    clearTimeout(fired)
    clearTimeout(stillLive)
    // The defensive arm: the callback runs after its handle was cleared.
    dropOwnedTimer(timeouts, undefined)
    expect(timeouts.has(stillLive)).toBe(true)
    expect(timeouts.size).toBe(1)
  })
})

describe('M8-E readiness transport edges (E-04)', () => {
  it('reports the connecting and disconnected transport phases before a generation exists', () => {
    const state = source<ConnectionState | undefined>('connecting')
    const generation = source<ConnectionGeneration | undefined>(undefined)
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: new FakeSessions().asSessions(),
      probe: async () => true,
    })
    readiness.watch('lead-1')
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'connecting', generation: null })
    state.push('disconnected')
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'disconnected', generation: null })
    state.push(undefined)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unknown', generation: null })
    readiness.dispose()
  })

  it('bumps without re-confirming when the same generation is republished', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(1))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    // A list update before any mounted surface has no watched Session.
    internalsOf(readiness).onListChanged()
    readiness.watch('lead-1')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    const reads = sessions.syncCalls.length
    generation.push(generationOf(1))
    expect(reads).toBe(sessions.syncCalls.length)
    expect(readiness.getSnapshot().canWrite).toBe(true)
    readiness.dispose()
  })
})

describe('M8-E readiness probe edges (E-04)', () => {
  it('folds a synchronous probe throw into a failed answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(2))
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: new FakeSessions().asSessions(),
      probe: () => { throw new Error('probe exploded') },
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    await flush()
    expect(readiness.getSnapshot().phase).not.toBe('unresponsive')
    await vi.advanceTimersByTimeAsync(1000)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    release()
    readiness.dispose()
  })

  it('folds a rejected probe into a failed answer and keeps a third failure quiet', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(3))
    let calls = 0
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: new FakeSessions().asSessions(),
      probe: async () => { calls += 1; throw new Error('wire down') },
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    let notifications = 0
    readiness.subscribe(() => { notifications += 1 })
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    const settled = notifications
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(3)
    // Already unresponsive: the third failure does not publish again.
    expect(notifications).toBe(settled)
    release()
    readiness.dispose()
  })
})

describe('M8-E readiness fencing edges (E-04)', () => {
  it('confirms a settled read once the native list publishes ready', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(4))
    const sessions = new FakeSessions()
    sessions.bind('lead-1')
    sessions.setState('lead-1', 'loading')
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-1')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(false)
    sessions.setState('lead-1', 'ready')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    readiness.dispose()
  })

  it('attributes the first binding that appears to a read started without one', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(5))
    const sessions = new FakeSessions()
    sessions.faces.set('lead-1', source(viewOf('lead-1')))
    sessions.states.set('lead-1', 'ready')
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-1')
    await flush()
    // The read settles while the Session has no binding yet.
    expect(readiness.getSnapshot().canWrite).toBe(false)
    sessions.bind('lead-1')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    readiness.dispose()
  })

  it('discards a late read whose Session epoch advanced', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(6))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const reads: Promise<void>[] = []
    const gates: (() => void)[] = []
    sessions.refresh = () => {
      const box = Promise.withResolvers<void>()
      reads.push(box.promise)
      gates.push(box.resolve)
      return box.promise
    }
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 60_000,
    })
    readiness.watch('lead-1')
    await flush()
    expect(reads).toHaveLength(1)
    // Watching the same Session withdraws the in-flight read's epoch.
    readiness.watch('lead-1')
    await flush()
    expect(reads).toHaveLength(2)
    gates[0]!()
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(false)
    gates[1]!()
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    readiness.dispose()
  })

  it('confirms a settled read whose binding was replaced before the list update', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(11))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const gate = Promise.withResolvers<void>()
    sessions.refresh = () => gate.promise
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 60_000,
    })
    readiness.watch('lead-1')
    await flush()
    const reads = sessions.syncCalls.length
    sessions.replaceBindingSilently('lead-1')
    gate.resolve()
    await flush()
    // The replacement needs its own authoritative read; the settled read is
    // discarded and a fresh one restores the credential.
    expect(sessions.syncCalls.length).toBe(reads + 1)
    expect(readiness.getSnapshot().canWrite).toBe(true)
    readiness.dispose()
  })

  it('discards a read whose generation moved without a dispatch', async () => {
    let generationId: number | undefined = 12
    const connection = {
      state: source<ConnectionState | undefined>('connected'),
      generation: {
        getSnapshot: (): ConnectionGeneration | undefined => generationId === undefined ? undefined : generationOf(generationId),
        subscribe: () => () => undefined,
      },
    }
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const gate = Promise.withResolvers<void>()
    sessions.refresh = () => gate.promise
    const readiness = new FusionReadiness({ connection, sessions: sessions.asSessions(), probe: async () => true, syncTimeoutMs: 60_000 })
    readiness.watch('lead-1')
    await flush()
    generationId = 13
    gate.resolve()
    await flush()
    // The late read wrote no credential for either generation.
    expect(readiness.getSnapshot().canWrite).toBe(false)
    readiness.watch('lead-1')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ generation: 13, canWrite: true })
    readiness.dispose()
  })

  it('drops a read that settles after disposal', async () => {
  expect.hasAssertions()
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(7))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const gate = Promise.withResolvers<void>()
    sessions.refresh = () => gate.promise
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 60_000,
    })
    readiness.watch('lead-1')
    await flush()
    readiness.dispose()
    gate.resolve()
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unknown', canWrite: false })
  })
})

describe('M8-E readiness disposal guards (E-04)', () => {
  it('fails closed for every public call after disposal', () => {
  expect.hasAssertions()
    const readiness = new FusionReadiness({
      connection: undefined,
      sessions: new FakeSessions().asSessions(),
      probe: async () => true,
    })
    readiness.dispose()
    expect(readiness.snapshotFor('lead-1')).toMatchObject({ phase: 'unknown', canWrite: false })
    expect(readiness.subscribe(() => undefined)()).toBeUndefined()
    expect(readiness.acquire()()).toBeUndefined()
    expect(() => { readiness.watch('lead-1') }).not.toThrow()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unknown' })
  })

  it('ignores every lifecycle callback after disposal', () => {
  expect.hasAssertions()
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(8))
    const sessions = new FakeSessions()
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    const internals = internalsOf(readiness)
    readiness.dispose()
    expect(() => { internals.onGenerationChanged() }).not.toThrow()
    expect(() => { internals.onListChanged() }).not.toThrow()
    expect(() => { internals.scheduleSync() }).not.toThrow()
    expect(() => { internals.startSync('lead-1', 8) }).not.toThrow()
    expect(() => { internals.tick() }).not.toThrow()
    expect(internals.derive('lead-1')).toMatchObject({ phase: 'unknown', canWrite: false })
    expect(sessions.syncCalls).toEqual([])
  })

  it('revalidates an unchanged credential without re-reading', async () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(14))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    // A list update before any mounted surface has no watched Session.
    internalsOf(readiness).onListChanged()
    readiness.watch('lead-1')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    const reads = sessions.syncCalls.length
    // A list update with unchanged facts keeps the credential.
    sessions.notifyList()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    // Watching an already-synchronized Session schedules nothing.
    readiness.watch('lead-1')
    internalsOf(readiness).scheduleSync()
    await flush()
    expect(sessions.syncCalls).toHaveLength(reads)
    // A list update before any watch has no Session to reconcile.
    readiness.dispose()
    readiness.dispose()
    expect(() => { internalsOf(readiness).onListChanged() }).not.toThrow()
    expect(() => { internalsOf(readiness).bump() }).not.toThrow()
  })

  it('reports no acceptance once the generation is gone', async () => {
    let generationId: number | undefined = 15
    const connection = {
      state: source<ConnectionState | undefined>('connected'),
      generation: {
        getSnapshot: (): ConnectionGeneration | undefined => generationId === undefined ? undefined : generationOf(generationId),
        subscribe: () => () => undefined,
      },
    }
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const readiness = new FusionReadiness({ connection, sessions: sessions.asSessions(), probe: async () => true })
    expect(internalsOf(readiness).acceptance('lead-1')).not.toBeNull()
    generationId = undefined
    expect(internalsOf(readiness).acceptance('lead-1')).toBeNull()
    readiness.dispose()
  })

  it('stops the probe tick when no generation exists', () => {
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(undefined)
    const sessions = new FakeSessions()
    let calls = 0
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: sessions.asSessions(),
      probe: async () => { calls += 1; return true },
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    // A second start while the interval exists is a no-op.
    internalsOf(readiness).startProbing()
    internalsOf(readiness).tick()
    expect(calls).toBe(0)
    expect(sessions.syncCalls).toEqual([])
    release()
    readiness.dispose()
  })

  it('does not start a synchronization read while unresponsive', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(9))
    const sessions = new FakeSessions()
    const readiness = new FusionReadiness({
      connection: { state, generation },
      sessions: sessions.asSessions(),
      probe: async () => false,
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    readiness.watch('lead-1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    const reads = sessions.syncCalls.length
    await vi.advanceTimersByTimeAsync(5000)
    expect(sessions.syncCalls).toEqual(sessions.syncCalls.slice(0, reads))
    release()
    readiness.dispose()
  })
})

describe('M8-E readiness hook (E-04)', () => {
  it('reads the fail-closed snapshot without a controller', () => {
    const phases: string[] = []
    const Probe = () => {
      phases.push(useFusionReadiness(undefined, 'lead-1').phase)
      return null
    }
    act(() => { root.render(createElement(Probe)) })
    expect(phases.at(-1)).toBe('unknown')
  })

  it('renders the hook server snapshot without a controller', () => {
    const Server = () => {
      useFusionReadiness(undefined, 'lead-1')
      return createElement('span', { 'data-server': '' })
    }
    expect(renderToStaticMarkup(createElement(Server))).toContain('data-server')
  })

  it('acquires the shared probe, watches the Session and releases on unmount', async () => {
  expect.hasAssertions()
    const state = source<ConnectionState | undefined>('connected')
    const generation = source<ConnectionGeneration | undefined>(generationOf(10))
    const sessions = new FakeSessions()
    sessions.ready('lead-1')
    const readiness = new FusionReadiness({ connection: { state, generation }, sessions: sessions.asSessions(), probe: async () => true })
    const acquire = vi.spyOn(readiness, 'acquire')
    const release = vi.fn()
    acquire.mockImplementation(() => release)
    const watch = vi.spyOn(readiness, 'watch')
    let writable = false
    const Probe = () => {
      writable = useFusionReadiness(readiness, 'lead-1').canWrite
      return null
    }
    await act(async () => {
      root.render(createElement(Probe))
      await flush()
    })
    expect(acquire).toHaveBeenCalledTimes(1)
    expect(watch).toHaveBeenCalledWith('lead-1')
    expect(writable).toBe(true)
    act(() => { root.unmount() })
    expect(release).toHaveBeenCalledTimes(1)
    root = createRoot(container)
    readiness.dispose()
  })
})
