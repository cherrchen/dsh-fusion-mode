/**
 * Fusion client readiness: generation, projection synchronization and liveness (E1).
 *
 * The decision surfaces gate every write on this controller, so the tests pin the
 * three facts it composes without a browser: an absent generation is never
 * permission, a transport connection alone is not synchronization, a projection
 * read is bounded and generation-fenced, the shared probe has a reference-counted
 * lifecycle, and per-Session confirmations stay isolated.
 *
 * @module tests/unit/m7-connection
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionGeneration, ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { FusionProjectionView, FusionRoutingView } from '../../packages/contracts/src/index.ts'
import { FusionReadiness, connectionAllowsDecisions, type ConnectionLike, type FusionReadinessSnapshot } from '../../packages/client/src/connection.ts'
import { effortMenuItemId, modelMenuCommandOf, modelMenuItemId } from '../../packages/client/src/menu.ts'
import { recoveryDecisionOf } from '../../packages/client/src/recovery.ts'

/** One push-based observable source with stable subscriptions. */
interface PushSource<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  push(next: T): void
  listenerCount(): number
}

/** Build one push-based observable source. */
function source<T>(initial: T): PushSource<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: (): T => value,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    push: (next: T): void => {
      value = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: (): number => listeners.size,
  }
}

/** Fake native connection service with independent state and generation sources. */
function fakeConnection(): {
  readonly connection: ConnectionLike
  readonly state: PushSource<ConnectionState | undefined>
  readonly generation: PushSource<ConnectionGeneration | undefined>
} {
  const state = source<ConnectionState | undefined>(undefined)
  const generation = source<ConnectionGeneration | undefined>(undefined)
  return { connection: { state, generation }, state, generation }
}

/** One connection generation carrying the required Host facts. */
function generationOf(id: number): ConnectionGeneration {
  return { id, host: { home: '/tmp/dsh-home' } }
}

/** One valid Fusion projection view of the named Lead. */
function view(leadSessionId: string): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'idle',
    convergence: 'idle',
    stopRequested: false,
    sessionArchived: false,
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
    statsAggregate: null,
    defaultRouting: { lead: null, sidekick: null },
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

/** Projection read lifecycle the native Session list publishes. */
type FakeProjectionState = 'idle' | 'loading' | 'ready' | 'error'

/** One live native Session binding exposed to the readiness controller. */
interface FakeBinding {
  readonly session: {
    readonly projections: {
      faceOf(key: string): PushSource<unknown>
    }
  }
}

/**
 * Deterministic stand-in for the client Session controller.
 *
 * The readiness controller only reads the Session list snapshot, the live binding
 * and `refreshProjections`; the class exposes exactly those three plus test
 * helpers. The real controller is injected through a cast because the full
 * `ISessions` face is far wider than this controller consumes.
 *
 * A binding keeps an object identity until replaced, exactly like the native
 * controller: the same retained Session generation returns the same binding, and
 * a re-retained generation is a new object over the same projection store.
 */
class FakeSessions {
  /** Projection read lifecycle per Session. */
  readonly states = new Map<string, FakeProjectionState>()

  /** Validated `fusion` face per Session; absent means no live projection. */
  readonly faces = new Map<string, PushSource<unknown>>()

  /** Live binding identity per Session; absent means the Session is not retained. */
  private readonly bindings = new Map<string, FakeBinding>()

  /** Session ids `refreshProjections` was called for, in call order. */
  readonly syncCalls: string[] = []

  /** Replacement behavior of one projection read; resolved by default. */
  refresh: (sessionId: string) => Promise<void> = async () => undefined

  private readonly listListeners = new Set<() => void>()

  readonly list = {
    getSnapshot: (): { readonly projectionsBySession: Record<string, { readonly state: FakeProjectionState }> } => ({
      projectionsBySession: Object.fromEntries(
        [...this.states].map(([sessionId, state]) => [sessionId, { state }]),
      ),
    }),
    subscribe: (listener: () => void): (() => void) => {
      this.listListeners.add(listener)
      return () => { this.listListeners.delete(listener) }
    },
  }

  /** Return the full controller face for the constructor. */
  asSessions() {
    return this as never
  }

  /** Register one live binding with a valid projection face, without marking its read ready. */
  bind(sessionId: string, value: unknown = view(sessionId)): void {
    this.faces.set(sessionId, source(value))
    this.bindings.set(sessionId, this.bindingOf(sessionId))
    this.notifyList()
  }

  /** Register one valid projection face and mark its read ready. */
  ready(sessionId: string, value: unknown = view(sessionId)): void {
    this.bind(sessionId, value)
    this.setState(sessionId, 'ready')
  }

  /** Replace one Session's native binding identity while its projection read stays ready. */
  rebind(sessionId: string): void {
    this.bindings.set(sessionId, this.bindingOf(sessionId))
    this.notifyList()
  }

  /** Drop one Session's native binding without changing the generation. */
  unbind(sessionId: string): void {
    this.bindings.delete(sessionId)
    this.notifyList()
  }

  /** Replace one Session's projection read lifecycle. */
  setState(sessionId: string, state: FakeProjectionState): void {
    this.states.set(sessionId, state)
    this.notifyList()
  }

  /** Live binding of one Session, as the controller reads it. */
  binding(sessionId: string): FakeBinding | undefined {
    return this.bindings.get(sessionId)
  }

  /** Publish one Session-list update (retention, lifecycle or face change). */
  notifyList(): void {
    for (const listener of [...this.listListeners]) listener()
  }

  /** New binding identity over the Session's current projection face. */
  private bindingOf(sessionId: string): FakeBinding {
    const face = this.faces.get(sessionId)
    if (face === undefined) throw new Error('fake binding requires a face')
    return { session: { projections: { faceOf: () => face } } }
  }

  /** One authoritative projection read. */
  refreshProjections(sessionId: string): Promise<void> {
    this.syncCalls.push(sessionId)
    return this.refresh(sessionId)
  }
}

/** Let queued microtasks and promise continuations settle. */
async function flush(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

/** A controllable promise for probe orderings. */
function deferredProbe(): { readonly promise: Promise<boolean>; resolve(value: boolean): void } {
  const box: { resolve: (value: boolean) => void } = { resolve: () => undefined }
  const promise = new Promise<boolean>((resolve) => { box.resolve = resolve })
  return { promise, resolve: value => { box.resolve(value) } }
}


/** A controllable completion of one projection read. */
function deferredRead(): { readonly promise: Promise<void>; resolve(): void } {
  const box: { resolve: (value: undefined) => void } = { resolve: () => undefined }
  const promise = new Promise<void>((resolve) => { box.resolve = resolve })
  return { promise, resolve: () => { box.resolve(undefined) } }
}

/** Assert the snapshot is the fail-closed shape. */
function expectNotWritable(snapshot: FusionReadinessSnapshot): void {
  expect(snapshot.canWrite).toBe(false)
  expect(snapshot.phase).not.toBe('ready')
}

/** Configured routes the model-menu command mapping consumes. */
const ROUTING: FusionRoutingView = {
  lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'medium' },
  sidekick: { provider: 'mock', model: 'mock-sidekick' },
}

/** Resolve one model-menu entry into the trusted command line it submits. */
function commandLineOf(id: string): string {
  const command = modelMenuCommandOf(id, ROUTING)
  if (command.kind !== 'command') throw new Error('expected a command for ' + id)
  return command.line
}

afterEach(() => {
  vi.useRealTimers()
})

describe('M7 client readiness (E1)', () => {
  it('keeps the transport helper honest without treating it as readiness', () => {
    expect(connectionAllowsDecisions('connected')).toBe(true)
    expect(connectionAllowsDecisions('connecting')).toBe(false)
    expect(connectionAllowsDecisions('disconnected')).toBe(false)
    expect(connectionAllowsDecisions(undefined)).toBe(false)
  })

  it('fails closed while no native generation is observed', () => {
    const withoutWire = new FusionReadiness({ connection: undefined, sessions: new FakeSessions().asSessions(), probe: async () => true })
    withoutWire.watch('lead-none')
    expect(withoutWire.getSnapshot()).toMatchObject({ phase: 'unknown', generation: null, sessionId: 'lead-none', synchronized: false })
    expectNotWritable(withoutWire.getSnapshot())
    withoutWire.dispose()

    const fake = fakeConnection()
    const early = new FusionReadiness({ connection: fake.connection, sessions: new FakeSessions().asSessions(), probe: async () => true })
    early.watch('lead-early')
    // A connected transport one window before the generation exists is still
    // unknown: the generation is the only proof the Host is ready.
    fake.state.push('connected')
    expect(early.getSnapshot()).toMatchObject({ phase: 'unknown', generation: null, synchronized: false })
    expectNotWritable(early.getSnapshot())
    early.dispose()
  })

  it('reaches synchronizing but not ready when the generation is not synchronized', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    fake.state.push('connected')
    fake.generation.push(generationOf(4))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-sync')
    await flush()
    expect(sessions.syncCalls).toEqual(['lead-sync'])
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', generation: 4, sessionId: 'lead-sync', synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    readiness.dispose()
  })

  it('becomes writable only after an authoritative read confirms the fusion face', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-ready')
    fake.state.push('connected')
    fake.generation.push(generationOf(7))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-ready')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', generation: 7, sessionId: 'lead-ready', synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('refuses a ready projection whose fusion face is foreign or malformed', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-foreign', view('lead-other'))
    fake.state.push('connected')
    fake.generation.push(generationOf(8))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-foreign')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    readiness.dispose()
  })

  it('stays synchronizing when the authoritative read times out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.refresh = () => new Promise(() => undefined)
    fake.state.push('connected')
    fake.generation.push(generationOf(9))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 100,
    })
    readiness.watch('lead-slow')
    await flush()
    expect(sessions.syncCalls).toEqual(['lead-slow'])
    await vi.advanceTimersByTimeAsync(100)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', generation: 9, synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    readiness.dispose()
  })

  it('keeps the shared probe running until the last surface is released', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(11))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: async () => { calls += 1; return true },
      probeIntervalMs: 1000,
    })
    const releaseFirst = readiness.acquire()
    const releaseSecond = readiness.acquire()
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(2)
    releaseFirst()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(3)
    releaseSecond()
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(3)
    readiness.dispose()
  })

  it('stops probing when the last surface is released', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(12))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: async () => { calls += 1; return true },
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    expect(calls).toBe(1)
    release()
    release()
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(1)
    readiness.dispose()
  })

  it('discards a probe settlement from an older generation', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    const probe = deferredProbe()
    fake.state.push('connected')
    fake.generation.push(generationOf(1))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: () => probe.promise,
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    fake.generation.push(generationOf(2))
    probe.resolve(false)
    await flush()
    expect(readiness.getSnapshot().phase).toBe('synchronizing')
    expect(readiness.getSnapshot().phase).not.toBe('unresponsive')
    release()
    readiness.dispose()
  })

  it('lets a timed-out probe tick again instead of blocking later checks', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(3))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: () => {
        calls += 1
        return calls === 1 ? new Promise<boolean>(() => undefined) : Promise.resolve(true)
      },
      probeIntervalMs: 1000,
      probeTimeoutMs: 200,
    })
    const release = readiness.acquire()
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(2)
    expect(readiness.getSnapshot().phase).not.toBe('unresponsive')
    release()
    readiness.dispose()
  })

  it('flips to disconnected and withdraws write access on generation loss', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-live')
    fake.state.push('connected')
    fake.generation.push(generationOf(5))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-live')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    fake.state.push('disconnected')
    fake.generation.push(undefined)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'disconnected', generation: null, synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    readiness.dispose()
  })

  it('stops timers, listeners and in-flight results after dispose', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(6))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: async () => { calls += 1; return true },
      probeIntervalMs: 1000,
    })
    let notifications = 0
    readiness.subscribe(() => { notifications += 1 })
    const release = readiness.acquire()
    await flush()
    expect(calls).toBe(1)
    readiness.dispose()
    const afterDispose = notifications
    fake.state.push('disconnected')
    fake.generation.push(undefined)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toBe(1)
    expect(notifications).toBe(afterDispose)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unknown', canWrite: false })
    release()
    expect(calls).toBe(1)
  })

  it('retries a timed-out authoritative read on the next probe tick', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    let reads = 0
    sessions.refresh = () => {
      reads += 1
      return reads === 1 ? new Promise(() => undefined) : Promise.resolve()
    }
    fake.state.push('connected')
    fake.generation.push(generationOf(21))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: async () => true,
      probeIntervalMs: 1000,
      syncTimeoutMs: 100,
    })
    const release = readiness.acquire()
    readiness.watch('lead-retry')
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toBe(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    await vi.advanceTimersByTimeAsync(900)
    expect(reads).toBe(2)
    expect(readiness.getSnapshot().phase).toBe('synchronizing')
    release()
    readiness.dispose()
  })

  it('stays synchronizing when the authoritative read rejects', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.refresh = () => Promise.reject(new Error('session projections unavailable'))
    fake.state.push('connected')
    fake.generation.push(generationOf(22))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-failed')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    readiness.dispose()
  })

  it('restarts for a newer generation and discards the older read', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    const reads: ReturnType<typeof deferredRead>[] = []
    sessions.refresh = () => {
      const read = deferredRead()
      reads.push(read)
      return read.promise
    }
    fake.state.push('connected')
    fake.generation.push(generationOf(31))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 60_000,
    })
    readiness.watch('lead-generation')
    await flush()
    expect(reads).toHaveLength(1)
    fake.generation.push(generationOf(32))
    await flush()
    expect(reads).toHaveLength(2)
    const [stale, current] = reads
    stale?.resolve()
    await flush()
    // The read that resolved after the generation changed must not confirm.
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', generation: 32, synchronized: false })
    // The projection revision is unchanged across the reconnect: authority, not a
    // revision bump, is what confirms the same value in the newer generation.
    sessions.ready('lead-generation')
    current?.resolve()
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', generation: 32, synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('keeps one probe in flight until its bound settles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(41))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: () => { calls += 1; return new Promise<boolean>(() => undefined) },
      probeIntervalMs: 100,
      probeTimeoutMs: 1000,
    })
    const release = readiness.acquire()
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    await vi.advanceTimersByTimeAsync(100)
    expect(calls).toBe(2)
    release()
    readiness.dispose()
  })

  it('downgrades the view after two consecutive probe failures', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    let calls = 0
    fake.state.push('connected')
    fake.generation.push(generationOf(42))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: async () => { calls += 1; return false },
      probeIntervalMs: 1000,
    })
    const release = readiness.acquire()
    expect(calls).toBe(1)
    expect(readiness.getSnapshot().phase).not.toBe('unresponsive')
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(2)
    expect(readiness.getSnapshot().phase).toBe('unresponsive')
    release()
    readiness.dispose()
  })

  it('never turns a probe answer into readiness', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    fake.state.push('connected')
    fake.generation.push(generationOf(43))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: new FakeSessions().asSessions(),
      probe: async () => true,
      probeIntervalMs: 1000,
    })
    readiness.watch('lead-probe-only')
    const release = readiness.acquire()
    await vi.advanceTimersByTimeAsync(3000)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    release()
    readiness.dispose()
  })

  it('keeps per-Session synchronization isolated across watched Leads', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-two')
    fake.state.push('connected')
    fake.generation.push(generationOf(13))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-one')
    await flush()
    expect(readiness.snapshotFor('lead-one')).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.snapshotFor('lead-one'))
    // The second Lead synchronizes normally, but that confirmation belongs to it.
    readiness.watch('lead-two')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', sessionId: 'lead-two', synchronized: true, canWrite: true })
    // Watching the first Lead again must not inherit the other Lead's readiness.
    readiness.watch('lead-one')
    await flush()
    expect(readiness.snapshotFor('lead-one')).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.snapshotFor('lead-one'))
    expect(readiness.getSnapshot()).toMatchObject({ sessionId: 'lead-one', canWrite: false })
    // Its own earlier confirmation remains valid for the same generation.
    expect(readiness.snapshotFor('lead-two')).toMatchObject({ phase: 'ready', synchronized: true })
    readiness.dispose()
  })
})

/**
 * Synchronization fencing of the decision surfaces (E1).
 *
 * The proof a write depends on is a revocable credential carrying the connection
 * generation, the native Session binding identity and a per-Session epoch. DSH
 * `0.2.2-rc.5` does not open a new connection generation for a binding
 * replacement (bindings are local reference-counted Session instances), so every
 * one of these invalidation paths is exercised here without a browser.
 */
describe('M7 client readiness fencing (E1)', () => {
  it('withdraws the credential when the native binding is replaced in the same generation', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-rebind')
    fake.state.push('connected')
    fake.generation.push(generationOf(51))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-rebind')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', generation: 51, synchronized: true, canWrite: true })
    const readsBefore = sessions.syncCalls.length
    // Same connection generation and same projection read lifecycle: only the
    // native Session binding object identity changed.
    sessions.rebind('lead-rebind')
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    expectNotWritable(readiness.getSnapshot())
    await flush()
    // The replacement needs its own authoritative read before any write.
    expect(sessions.syncCalls.length).toBe(readsBefore + 1)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', generation: 51, synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('withdraws the credential when the binding disappears and needs a new read after it returns', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-unbound')
    fake.state.push('connected')
    fake.generation.push(generationOf(52))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-unbound')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    sessions.unbind('lead-unbound')
    expectNotWritable(readiness.getSnapshot())
    await flush()
    // No live binding: a read can run but never becomes a credential.
    expectNotWritable(readiness.getSnapshot())
    sessions.bind('lead-unbound')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('discards a late authoritative result from a replaced binding', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-late')
    const reads: ReturnType<typeof deferredRead>[] = []
    sessions.refresh = () => {
      const read = deferredRead()
      reads.push(read)
      return read.promise
    }
    fake.state.push('connected')
    fake.generation.push(generationOf(53))
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: async () => true,
      syncTimeoutMs: 60_000,
    })
    readiness.watch('lead-late')
    await flush()
    expect(reads).toHaveLength(1)
    // The read of the original binding is still in flight when the binding is
    // replaced; the replacement starts its own read.
    sessions.rebind('lead-late')
    await flush()
    expect(reads).toHaveLength(2)
    const [stale, current] = reads
    stale?.resolve()
    await flush()
    expectNotWritable(readiness.getSnapshot())
    current?.resolve()
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', generation: 53, synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('never restores write access from liveness recovery alone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-live')
    fake.state.push('connected')
    fake.generation.push(generationOf(54))
    let probeHangs = false
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: () => probeHangs ? new Promise<boolean>(() => undefined) : Promise.resolve(true),
      probeIntervalMs: 1000,
      probeTimeoutMs: 300,
    })
    const release = readiness.acquire()
    readiness.watch('lead-live')
    await vi.advanceTimersByTimeAsync(0)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    probeHangs = true
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(300)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unresponsive', synchronized: false, canWrite: false })
    // The Host answers the probe again, but no fresh projection read has settled
    // yet; recovery alone must not restore the withdrawn credential.
    const gate = deferredRead()
    sessions.refresh = () => gate.promise
    probeHangs = false
    await vi.advanceTimersByTimeAsync(1000)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false, canWrite: false })
    gate.resolve()
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    release()
    readiness.dispose()
  })

  it('drops an in-flight read when liveness is lost and re-synchronizes after recovery', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-sync-loss')
    const reads: ReturnType<typeof deferredRead>[] = []
    sessions.refresh = () => {
      const read = deferredRead()
      reads.push(read)
      return read.promise
    }
    fake.state.push('connected')
    fake.generation.push(generationOf(55))
    let probeHangs = false
    const readiness = new FusionReadiness({
      connection: fake.connection,
      sessions: sessions.asSessions(),
      probe: () => probeHangs ? new Promise<boolean>(() => undefined) : Promise.resolve(true),
      probeIntervalMs: 1000,
      probeTimeoutMs: 300,
      syncTimeoutMs: 60_000,
    })
    const release = readiness.acquire()
    readiness.watch('lead-sync-loss')
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toHaveLength(1)
    expectNotWritable(readiness.getSnapshot())
    probeHangs = true
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(300)
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'unresponsive', canWrite: false })
    // The result of the read started before the outage arrives late.
    reads[0]?.resolve()
    await flush()
    expectNotWritable(readiness.getSnapshot())
    probeHangs = false
    await vi.advanceTimersByTimeAsync(1000)
    // Recovery started a fresh authoritative read; the late one wrote nothing.
    expect(reads).toHaveLength(2)
    expectNotWritable(readiness.getSnapshot())
    reads[1]?.resolve()
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    release()
    readiness.dispose()
  })

  it('refuses writes before the projection read is ready and revokes it when the lifecycle regresses', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.bind('lead-gate')
    sessions.setState('lead-gate', 'loading')
    fake.state.push('connected')
    fake.generation.push(generationOf(56))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-gate')
    await flush()
    expectNotWritable(readiness.getSnapshot())
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'synchronizing', synchronized: false })
    sessions.setState('lead-gate', 'ready')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    // A projection read lifecycle regression inside one generation withdraws the
    // credential instead of leaving the cached ready snapshot writable.
    sessions.setState('lead-gate', 'loading')
    expectNotWritable(readiness.getSnapshot())
    sessions.setState('lead-gate', 'ready')
    await flush()
    expect(readiness.getSnapshot()).toMatchObject({ phase: 'ready', synchronized: true, canWrite: true })
    readiness.dispose()
  })

  it('keeps Approval, Recovery, Model, Effort and Reset closed while the credential is invalid', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-actions')
    fake.state.push('connected')
    fake.generation.push(generationOf(57))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-actions')
    await flush()
    expect(readiness.getSnapshot().canWrite).toBe(true)
    const lines = [
      '/fusion approve approval-1 token-1',
      '/fusion deny approval-1 token-1',
      '/fusion recover case-1 7',
      commandLineOf(modelMenuItemId('sidekick', 'mock', 'mock-sidekick')),
      commandLineOf(effortMenuItemId('sidekick', 'high')),
      commandLineOf('reset'),
    ]
    const executed: string[] = []
    // Mirrors the production executor: every surface (approval, recovery, model,
    // effort, reset) submits through this gate at command time.
    const submit = (line: string): boolean => {
      if (!readiness.snapshotFor('lead-actions').canWrite) return false
      executed.push(line)
      return true
    }
    expect(lines.every(line => submit(line))).toBe(true)
    expect(executed).toEqual(lines)
    // A same-generation binding replacement invalidates the snapshot every one of
    // those affordances reads, without any command being replayed.
    sessions.rebind('lead-actions')
    expect(lines.every(line => submit(line) === false)).toBe(true)
    expect(recoveryDecisionOf('case-1', 7, { caseId: 'case-1', stateVersion: 7 }, readiness.snapshotFor('lead-actions').canWrite).canConfirm).toBe(false)
    expect(executed).toEqual(lines)
    await flush()
    expect(submit('/fusion stop')).toBe(true)
    expect(executed).toEqual([...lines, '/fusion stop'])
    readiness.dispose()
  })

  it('keeps one Lead credential isolated from another Lead bound in the same generation', async () => {
    const fake = fakeConnection()
    const sessions = new FakeSessions()
    sessions.ready('lead-first')
    sessions.ready('lead-second')
    fake.state.push('connected')
    fake.generation.push(generationOf(58))
    const readiness = new FusionReadiness({ connection: fake.connection, sessions: sessions.asSessions(), probe: async () => true })
    readiness.watch('lead-first')
    await flush()
    readiness.watch('lead-second')
    await flush()
    expect(readiness.snapshotFor('lead-second').canWrite).toBe(true)
    // Replacing the second Lead's binding must not revoke the first credential.
    sessions.rebind('lead-second')
    expect(readiness.snapshotFor('lead-second').canWrite).toBe(false)
    expect(readiness.snapshotFor('lead-first').canWrite).toBe(true)
    await flush()
    expect(readiness.snapshotFor('lead-second').canWrite).toBe(true)
    readiness.dispose()
  })
})
