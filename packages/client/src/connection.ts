/**
 * Fusion client readiness: transport, authoritative projection synchronization
 * and a bounded liveness probe.
 *
 * A native connection generation only proves the browser reached the Host: it
 * says nothing about the projection the user is looking at, and the native
 * Session controller clears every projection store when a generation is
 * established. A Fusion decision surface therefore may write only after its
 * Session's projections were read authoritatively in the *current* generation and
 * a validated `fusion` face was observed. This module composes the three facts
 * into one readiness snapshot:
 *
 * - transport and generation state from the native connection service;
 * - per-Session projection synchronization: `refreshProjections` under a bound,
 *   then `state === 'ready'`, a live binding and a validated `fusion` face;
 * - a bounded, read-only liveness probe. A failed probe only ever removes
 *   readiness; it never grants it.
 *
 * The synchronization proof is a revocable credential, not a one-time boolean: it
 * carries the connection generation, the native Session binding identity and a
 * per-Session synchronization epoch. DSH `0.2.2-rc.5` does not tie a binding
 * replacement to a new connection generation (bindings are local reference-counted
 * Session instances, re-created on re-retention while the manager keeps the
 * per-Session projection store), so a replaced binding, a projection read that
 * leaves `ready`, an unresponsive Host, a new generation or a late result from an
 * older binding withdraws the credential; only an authoritative read in the
 * current epoch restores it. Liveness recovery alone restores no write access.
 *
 * A missing connection service is not permission: readiness fails closed and
 * nothing queues, retries or replays a command. The Host stays the only authority
 * for every decision; this module only decides whether the client may offer one.
 *
 * @module @dsh-fusion-preset/client/connection
 */

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { FUSION_PROJECTION_KEY, parseFusionView } from './projection.ts'

/** Native connection state as the browser wire service reports it. */
export type FusionConnectionState = 'connected' | 'disconnected' | 'connecting' | undefined

/**
 * Whether one connection state alone proves the Host is reachable.
 *
 * This is only the transport half of readiness: a connected state can exist one
 * synchronous window before the generation is published, so callers that gate a
 * command use {@link FusionReadinessSnapshot.canWrite} instead.
 * @param state - current connection state.
 * @returns true only while the transport reports a connection.
 */
export function connectionAllowsDecisions(state: FusionConnectionState): boolean {
  return state === 'connected'
}

/**
 * Connection-service capabilities the readiness controller consumes.
 *
 * It is the published connection handle subset, so the real browser service is
 * accepted without a cast while a test can provide a deterministic fake. Both
 * members are observable sources: `state` is the recovery lifecycle and
 * `generation` is undefined before readiness and while reconnecting.
 */
export type ConnectionLike = Pick<ConnectionHandle, 'state' | 'generation'>

/** Lifecycle of one watched Session relative to the current generation. */
export type FusionReadinessPhase = 'unknown' | 'disconnected' | 'connecting' | 'synchronizing' | 'ready' | 'unresponsive'

/** Immutable readiness of one watched Fusion Session. */
export interface FusionReadinessSnapshot {
  /** Current lifecycle phase; `ready` is the only phase that may write. */
  readonly phase: FusionReadinessPhase
  /** Native connection generation the snapshot describes, or null without one. */
  readonly generation: number | null
  /** Session this snapshot was read for, or null before a surface watches one. */
  readonly sessionId: string | null
  /** Whether this Session's projection credential is current for the generation, binding and epoch. */
  readonly synchronized: boolean
  /** Whether a decision surface may submit a command; true only in `ready`. */
  readonly canWrite: boolean
}

/** Constructor input of one readiness controller. */
export interface FusionReadinessInput {
  /** Native connection service, or undefined when the wire root is absent. */
  readonly connection: ConnectionLike | undefined
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Cheap, model-free read resolving true only when the Host answered. */
  readonly probe: () => Promise<boolean>
  /** Probe cadence while at least one decision surface is mounted; defaults to 5000 ms. */
  readonly probeIntervalMs?: number
  /** Upper bound of one probe; a timeout is unresponsive immediately. Defaults to 4000 ms. */
  readonly probeTimeoutMs?: number
  /** Upper bound of one authoritative projection read. Defaults to 10000 ms. */
  readonly syncTimeoutMs?: number
}

/** Default probe cadence while a decision surface is mounted. */
const DEFAULT_PROBE_INTERVAL_MS = 5000

/** Default upper bound of one liveness probe. */
const DEFAULT_PROBE_TIMEOUT_MS = 4000

/** Default upper bound of one authoritative projection read. */
const DEFAULT_SYNC_TIMEOUT_MS = 10_000

/** The fail-closed snapshot: no generation observed, nothing executable. */
const UNKNOWN_SNAPSHOT: FusionReadinessSnapshot = Object.freeze({
  phase: 'unknown',
  generation: null,
  sessionId: null,
  synchronized: false,
  canWrite: false,
})

/** Identity of the native Session binding a synchronization proof was read from. */
type SessionBindingIdentity = NonNullable<ReturnType<ISessions['binding']>>

/** Revocable synchronization credential of one Session binding. */
interface SessionSyncState {
  /** Connection generation the proof belongs to. */
  readonly generation: number
  /** Native Session binding identity that was current when the acceptance rule passed. */
  readonly binding: SessionBindingIdentity
  /** Per-Session synchronization epoch the proof belongs to; an older epoch is invalid. */
  readonly epoch: number
}

/** One settled authoritative projection read whose native list lifecycle is still catching up. */
interface PendingConfirm {
  /** Generation captured before the read. */
  readonly generation: number
  /** Synchronization epoch captured before the read. */
  readonly epoch: number
  /** Native Session binding identity captured before the read. */
  readonly binding: SessionBindingIdentity
}

/** One in-flight authoritative projection read. */
interface SyncAttempt {
  /** Generation captured before the read. */
  readonly generation: number
  /** Per-Session synchronization epoch captured before the read; an older epoch is discarded. */
  readonly epoch: number
  /**
   * Native Session binding identity captured before the read, or undefined while
   * the Session has no live binding yet. A late result is discarded when the
   * current binding is a different one.
   */
  readonly binding: SessionBindingIdentity | undefined
}

/** Outcome of one bounded liveness probe. */
type ProbeOutcome = 'answered' | 'failed' | 'timed-out'

/** One bounded operation plus its cancellation handle. */
interface BoundedOperation<T> {
  /** Settles with the operation or rejects with the timeout error. */
  readonly promise: Promise<T>
  /** Clear the bound when the operation settled first. */
  cancel(): void
}

/** A probe that did not settle inside its bound. */
class FusionProbeTimeout extends Error {
  constructor() {
    super('fusion readiness: liveness probe timed out')
  }
}

/** An authoritative projection read that did not settle inside its bound. */
class FusionSyncTimeout extends Error {
  constructor() {
    super('fusion readiness: projection synchronization timed out')
  }
}

/**
 * Plugin-level readiness controller for the Fusion decision surfaces.
 *
 * One instance is created in `apply` and shared by every mounted surface: the
 * probe runs while at least one surface is acquired, one surface unmounting never
 * stops it, and the last release (or {@link dispose}) stops everything. Sessions
 * are tracked independently, so a confirmation for one Lead never makes a
 * different Lead writable.
 */
export class FusionReadiness {
  private readonly connection: ConnectionLike | undefined

  private readonly sessions: ISessions

  private readonly probe: () => Promise<boolean>

  private readonly probeIntervalMs: number

  private readonly probeTimeoutMs: number

  private readonly syncTimeoutMs: number

  private readonly listeners = new Set<() => void>()

  private readonly syncStates = new Map<string, SessionSyncState>()

  private readonly syncInFlight = new Map<string, SyncAttempt>()

  /** Per-Session synchronization epoch; every invalidation advances it. */
  private readonly sessionEpochs = new Map<string, number>()

  /** Settled reads waiting for the native list lifecycle to publish `ready`. */
  private readonly pendingConfirms = new Map<string, PendingConfirm>()

  private readonly timeouts = new Set<ReturnType<typeof setTimeout>>()

  private readonly snapshotCache = new Map<string, { readonly version: number; readonly snapshot: FusionReadinessSnapshot }>()

  private unsubscribeState: (() => void) | undefined

  private unsubscribeGeneration: (() => void) | undefined

  private unsubscribeList: (() => void) | undefined

  private snapshot: FusionReadinessSnapshot = UNKNOWN_SNAPSHOT

  private activeSessionId: string | null = null

  private observedGeneration: number | undefined

  private references = 0

  private timer: ReturnType<typeof setInterval> | null = null

  private disposed = false

  private version = 0

  private probeAttempt = 0

  private probeInFlight = false

  private probeFailures = 0

  private unresponsive = false

  /**
   * @param input - connection, Session controller, probe and optional bounds.
   */
  constructor(input: FusionReadinessInput) {
    this.connection = input.connection
    this.sessions = input.sessions
    this.probe = input.probe
    this.probeIntervalMs = input.probeIntervalMs ?? DEFAULT_PROBE_INTERVAL_MS
    this.probeTimeoutMs = input.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
    this.syncTimeoutMs = input.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS
    this.observedGeneration = this.connection?.generation.getSnapshot()?.id
    if (this.connection !== undefined) {
      this.unsubscribeState = this.connection.state.subscribe(() => { this.bump() })
      this.unsubscribeGeneration = this.connection.generation.subscribe(() => { this.onGenerationChanged() })
    }
    this.unsubscribeList = this.sessions.list.subscribe(() => { this.onListChanged() })
    this.bump()
    if (this.observedGeneration !== undefined) this.scheduleSync()
  }

  /**
   * Read the readiness of the currently watched Session.
   *
   * The reference is stable until a readiness change, so it can be subscribed
   * through `useSyncExternalStore` directly.
   * @returns the current immutable snapshot; the same reference until a change.
   */
  getSnapshot(): FusionReadinessSnapshot {
    return this.snapshot
  }

  /**
   * Read the readiness of one Session.
   *
   * Readiness is per watched Session: a confirmed generation for one Lead never
   * makes another Lead writable.
   * @param sessionId - Session whose readiness to read.
   * @returns the current immutable snapshot; the same reference until a change.
   */
  snapshotFor(sessionId: string): FusionReadinessSnapshot {
    if (this.disposed) return UNKNOWN_SNAPSHOT
    const cached = this.snapshotCache.get(sessionId)
    if (cached !== undefined && cached.version === this.version) return cached.snapshot
    const snapshot = this.derive(sessionId)
    this.snapshotCache.set(sessionId, { version: this.version, snapshot })
    return snapshot
  }

  /**
   * Subscribe to readiness invalidation.
   * @param listener - called after any readiness change, never after dispose.
   * @returns the unsubscribe function.
   */
  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Hold the liveness probe open for one mounted decision surface.
   *
   * The probe runs while at least one reference exists; a single release never
   * stops it, the last release stops it. In-flight results are discarded on
   * release so a stale probe cannot report on a later mount.
   * @returns an idempotent release function.
   */
  acquire(): () => void {
    if (this.disposed) return () => undefined
    this.references += 1
    if (this.references === 1) this.startProbing()
    let released = false
    return () => {
      if (released) return
      released = true
      if (this.disposed) return
      this.references = Math.max(0, this.references - 1)
      if (this.references === 0) this.stopProbing()
    }
  }

  /**
   * Follow one Session: the current generation is synchronized for it after an
   * authoritative read confirms its projections.
   * @param sessionId - Fusion Lead Session whose decision surfaces mounted.
   */
  watch(sessionId: string): void {
    if (this.disposed) return
    if (this.activeSessionId !== sessionId) {
      this.activeSessionId = sessionId
      this.bump()
    }
    const generation = this.generationId()
    if (generation === undefined) return
    if (this.synchronizedIn(sessionId, generation)) return
    // Returning to a Session whose binding was replaced while it was not watched
    // must not follow the old credential.
    this.invalidateSession(sessionId)
    this.bump()
    this.scheduleSync()
  }

  /** Release every subscription and timer, and discard in-flight results. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.references = 0
    this.stopProbing()
    this.probeAttempt += 1
    this.syncInFlight.clear()
    this.syncStates.clear()
    this.pendingConfirms.clear()
    this.sessionEpochs.clear()
    this.activeSessionId = null
    for (const timer of this.timeouts) clearTimeout(timer)
    this.timeouts.clear()
    this.unsubscribeState?.()
    this.unsubscribeGeneration?.()
    this.unsubscribeList?.()
    this.unsubscribeState = undefined
    this.unsubscribeGeneration = undefined
    this.unsubscribeList = undefined
    this.listeners.clear()
    this.snapshotCache.clear()
    this.version += 1
    this.snapshot = UNKNOWN_SNAPSHOT
  }

  /** Compose the snapshot of one Session from the transport and synchronization facts. */
  private derive(sessionId: string | null): FusionReadinessSnapshot {
    if (this.disposed) return UNKNOWN_SNAPSHOT
    const connection = this.connection
    if (connection === undefined) {
      return { phase: 'unknown', generation: null, sessionId, synchronized: false, canWrite: false }
    }
    const generation = connection.generation.getSnapshot()
    if (generation === undefined) {
      const state = connection.state.getSnapshot()
      const phase: FusionReadinessPhase = state === 'disconnected'
        ? 'disconnected'
        : state === 'connecting' ? 'connecting' : 'unknown'
      return { phase, generation: null, sessionId, synchronized: false, canWrite: false }
    }
    const synchronized = sessionId !== null && this.synchronizedIn(sessionId, generation.id)
    const phase: FusionReadinessPhase = this.unresponsive
      ? 'unresponsive'
      : synchronized ? 'ready' : 'synchronizing'
    return { phase, generation: generation.id, sessionId, synchronized, canWrite: phase === 'ready' && synchronized }
  }

  /** Invalidate cached snapshots and notify every subscriber of one change. */
  private bump(): void {
    if (this.disposed) return
    this.version += 1
    this.snapshotCache.clear()
    this.snapshot = this.activeSessionId === null ? this.derive(null) : this.snapshotFor(this.activeSessionId)
    for (const listener of [...this.listeners]) listener()
  }

  /** Current native generation id, or undefined before readiness and while reconnecting. */
  private generationId(): number | undefined {
    return this.connection?.generation.getSnapshot()?.id
  }

  /** Per-Session synchronization epoch, advanced by every invalidation of that Session's proof. */
  private epochOf(sessionId: string): number {
    return this.sessionEpochs.get(sessionId) ?? 0
  }

  /**
   * Withdraw one Session's synchronization credential and its in-flight read.
   *
   * The epoch advance fences late results: a read started for the previous epoch
   * can never write a proof again, even when its facts would still validate.
   * @param sessionId - Session whose proof to withdraw.
   */
  private invalidateSession(sessionId: string): void {
    this.sessionEpochs.set(sessionId, this.epochOf(sessionId) + 1)
    this.syncStates.delete(sessionId)
    this.syncInFlight.delete(sessionId)
    this.pendingConfirms.delete(sessionId)
  }

  /** Withdraw every synchronization credential; one liveness proof covers every Session. */
  private invalidateAllSessions(): void {
    const sessionIds = new Set<string>([
      ...this.syncStates.keys(),
      ...this.syncInFlight.keys(),
      ...this.pendingConfirms.keys(),
    ])
    for (const sessionId of sessionIds) this.invalidateSession(sessionId)
  }

  /** Whether one read was started for the current generation, epoch and binding. */
  private attemptMatches(
    attempt: SyncAttempt,
    generation: number,
    epoch: number,
    binding: SessionBindingIdentity | undefined,
  ): boolean {
    return attempt.generation === generation && attempt.epoch === epoch && attempt.binding === binding
  }

  /** Whether one settled read waited for the current generation, epoch and binding. */
  private pendingMatches(pending: PendingConfirm, generation: number, epoch: number, binding: SessionBindingIdentity): boolean {
    return pending.generation === generation && pending.epoch === epoch && pending.binding === binding
  }

  /**
   * Whether a current, unrevoked synchronization credential exists for one
   * Session and generation.
   *
   * The credential is revalidated against the live facts on every read, so a
   * cached snapshot can never outlive the binding, projection lifecycle or face
   * it was derived from.
   * @param sessionId - Session to validate.
   * @param generation - Connection generation the caller is deriving for.
   * @returns true only for a credential of this generation and epoch whose binding still passes acceptance.
   */
  private synchronizedIn(sessionId: string, generation: number): boolean {
    const state = this.syncStates.get(sessionId)
    if (state === undefined || state.generation !== generation || state.epoch !== this.epochOf(sessionId)) return false
    const binding = this.acceptance(sessionId)
    return binding !== null && binding === state.binding
  }

  /**
   * React to a generation establishment or loss.
   *
   * A new generation invalidates every previous confirmation: the native Session
   * controller cleared its projection stores for it, so the same generation must be
   * read again before any Session becomes writable. The read is deferred one
   * microtask so it starts after the current synchronous generation dispatch
   * (including the native invalidation) completed.
   */
  private onGenerationChanged(): void {
    if (this.disposed) return
    const generation = this.generationId()
    if (generation === this.observedGeneration) {
      this.bump()
      return
    }
    this.observedGeneration = generation
    this.syncInFlight.clear()
    this.syncStates.clear()
    this.pendingConfirms.clear()
    this.sessionEpochs.clear()
    this.unresponsive = false
    this.probeFailures = 0
    this.bump()
    if (generation !== undefined) this.scheduleSync()
  }

  /**
   * Revalidate the watched Session's credential on a Session-list update.
   *
   * The native list is the only publication of binding replacement and of the
   * projection read lifecycle, so this path withdraws a credential whose facts
   * no longer hold and finishes the confirmation of a settled read whose `ready`
   * publication landed after its promise resolved. It never confirms a binding
   * that no authoritative read was started for.
   */
  private onListChanged(): void {
    if (this.disposed) return
    const sessionId = this.activeSessionId
    const generation = this.generationId()
    if (sessionId === null || generation === undefined) return
    const binding = this.acceptance(sessionId)
    const state = this.syncStates.get(sessionId)
    if (state !== undefined) {
      if (binding !== null && state.generation === generation && state.binding === binding
        && state.epoch === this.epochOf(sessionId)) return
      this.invalidateSession(sessionId)
      this.bump()
      this.scheduleSync()
      return
    }
    if (binding === null || this.unresponsive) return
    const epoch = this.epochOf(sessionId)
    const attempt = this.syncInFlight.get(sessionId)
    const pending = this.pendingConfirms.get(sessionId)
    // A read that started before the Session had any binding may attribute the
    // first binding that appears; a read that captured another binding may not.
    const readForBinding = (attempt !== undefined && attempt.generation === generation
      && attempt.epoch === epoch && (attempt.binding === undefined || attempt.binding === binding))
      || (pending !== undefined && this.pendingMatches(pending, generation, epoch, binding))
    if (!readForBinding) {
      // A live binding appeared after the last read started; read again before
      // any write. This is bounded to the unsynchronized window.
      this.scheduleSync()
      return
    }
    this.syncInFlight.delete(sessionId)
    this.pendingConfirms.delete(sessionId)
    this.syncStates.set(sessionId, { generation, binding, epoch })
    this.bump()
  }

  /** Start the authoritative read for one Session unless the same read is in flight. */
  private startSync(sessionId: string, generation: number): void {
    if (this.disposed || this.unresponsive) return
    // A read may run before the Session is retained; its result only becomes a
    // credential once a live binding exists for it.
    const binding = this.sessions.binding(sessionId as SessionId)
    const epoch = this.epochOf(sessionId)
    const existing = this.syncInFlight.get(sessionId)
    if (existing !== undefined && this.attemptMatches(existing, generation, epoch, binding)) return
    const attempt: SyncAttempt = { generation, epoch, binding }
    this.syncInFlight.set(sessionId, attempt)
    void this.completeSync(sessionId, attempt)
  }

  /** Defer a synchronization attempt until the current synchronous dispatch completed. */
  private scheduleSync(): void {
    if (this.disposed) return
    queueMicrotask(() => {
      if (this.disposed) return
      const sessionId = this.activeSessionId
      const generation = this.generationId()
      if (sessionId === null || generation === undefined) return
      if (this.synchronizedIn(sessionId, generation)) return
      this.startSync(sessionId, generation)
    })
  }

  /** Run one bounded authoritative read, then apply the acceptance rule. */
  private async completeSync(sessionId: string, attempt: SyncAttempt): Promise<void> {
    const bounded = this.bounded(
      this.sessions.refreshProjections(sessionId as SessionId),
      this.syncTimeoutMs,
      () => new FusionSyncTimeout(),
    )
    let settled = false
    try {
      await bounded.promise
      settled = true
    } catch {
      // refreshProjections reports a Host error as a resolved void; only a thrown
      // call or the bound reaches here, and both leave the Session unsynchronized
      // until the next reset or probe tick retries it.
      settled = false
    } finally {
      bounded.cancel()
    }
    // A superseded or revoked read never writes a credential: its Session epoch
    // advanced while the read was in flight, so its result is late.
    if (this.syncInFlight.get(sessionId) !== attempt) return
    this.syncInFlight.delete(sessionId)
    if (this.disposed || !settled || this.unresponsive) return
    if (this.generationId() !== attempt.generation || this.epochOf(sessionId) !== attempt.epoch) return
    const current = this.sessions.binding(sessionId as SessionId)
    if (current === undefined) return
    if (attempt.binding !== undefined && current !== attempt.binding) {
      // The binding was replaced before the native list publication reached us.
      this.invalidateSession(sessionId)
      this.bump()
      this.scheduleSync()
      return
    }
    const binding = this.acceptance(sessionId)
    if (binding === null) {
      // The read settled before the native list published `ready`; the list-update
      // path finishes this same read's confirmation.
      this.pendingConfirms.set(sessionId, { generation: attempt.generation, epoch: attempt.epoch, binding: current })
      return
    }
    this.pendingConfirms.delete(sessionId)
    this.syncStates.set(sessionId, { generation: attempt.generation, binding, epoch: attempt.epoch })
    this.bump()
  }

  /**
   * Apply the synchronization acceptance rule to one Session.
   *
   * The native list reports the projection read lifecycle, and only `ready` means
   * a read completed in the current generation. The binding must still be live and
   * the `fusion` face must pass the shared wire validator; a probe result never
   * participates.
   * @param sessionId - Session whose live facts to validate.
   * @returns the current native binding identity when the rule holds, otherwise null.
   */
  private acceptance(sessionId: string): SessionBindingIdentity | null {
    if (this.generationId() === undefined) return null
    const projections = this.sessions.list.getSnapshot().projectionsBySession
    const record = projections[sessionId as SessionId]
    if (record === undefined || record.state !== 'ready') return null
    const binding = this.sessions.binding(sessionId as SessionId)
    if (binding === undefined) return null
    const face = binding.session.projections.faceOf(FUSION_PROJECTION_KEY)
    return parseFusionView(face.getSnapshot(), sessionId).view === null ? null : binding
  }

  /** Start the probe interval for the first acquired surface. */
  private startProbing(): void {
    if (this.disposed || this.timer !== null) return
    this.tick()
    this.timer = setInterval(() => { this.tick() }, this.probeIntervalMs)
  }

  /** Stop the probe interval and discard an in-flight probe result. */
  private stopProbing(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.probeAttempt += 1
    this.probeInFlight = false
  }

  /** One probe tick: refresh liveness and retry an unconfirmed synchronization. */
  private tick(): void {
    if (this.disposed) return
    const generation = this.generationId()
    if (generation !== undefined) void this.runProbe()
    const sessionId = this.activeSessionId
    if (sessionId !== null && generation !== undefined && !this.unresponsive
      && !this.synchronizedIn(sessionId, generation)) {
      this.startSync(sessionId, generation)
    }
  }

  /** Run one bounded probe; a settlement from an older generation is discarded. */
  private async runProbe(): Promise<void> {
    if (this.disposed || this.probeInFlight) return
    this.probeInFlight = true
    const attempt = ++this.probeAttempt
    const generationBefore = this.generationId()
    const bounded = this.bounded(this.invokeProbe(), this.probeTimeoutMs, () => new FusionProbeTimeout())
    let outcome: ProbeOutcome
    try {
      outcome = (await bounded.promise) === true ? 'answered' : 'failed'
    } catch (error) {
      outcome = error instanceof FusionProbeTimeout ? 'timed-out' : 'failed'
    } finally {
      bounded.cancel()
      if (attempt === this.probeAttempt) this.probeInFlight = false
    }
    if (this.disposed || attempt !== this.probeAttempt) return
    if (this.generationId() !== generationBefore) return
    this.applyProbeOutcome(outcome)
  }

  /** Invoke the probe, folding a synchronous throw into a failed answer. */
  private invokeProbe(): Promise<boolean> {
    try {
      return Promise.resolve(this.probe())
    } catch {
      return Promise.resolve(false)
    }
  }

  /**
   * Fold one probe outcome into liveness.
   *
   * Two consecutive failures or one timeout mark the view unresponsive; success
   * only clears that mark. It can never establish readiness.
   */
  private applyProbeOutcome(outcome: ProbeOutcome): void {
    if (outcome === 'answered') {
      this.probeFailures = 0
      if (!this.unresponsive) return
      this.unresponsive = false
      this.bump()
      // Recovering liveness never restores the withdrawn credential: a fresh
      // authoritative read in the current epoch has to prove the projections again.
      this.scheduleSync()
      return
    }
    this.probeFailures += 1
    if (outcome === 'failed' && this.probeFailures < 2) return
    if (this.unresponsive) return
    this.unresponsive = true
    this.invalidateAllSessions()
    this.bump()
  }

  /** Race one operation against a bound, keeping the timer disposable. */
  private bounded<T>(operation: Promise<T>, timeoutMs: number, timeoutError: () => Error): BoundedOperation<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const promise = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        dropOwnedTimer(this.timeouts, timer)
        timer = undefined
        reject(timeoutError())
      }, timeoutMs)
      this.timeouts.add(timer)
      operation.then(resolve, reject)
    })
    return {
      promise,
      cancel: () => {
        if (timer === undefined) return
        clearTimeout(timer)
        this.timeouts.delete(timer)
        timer = undefined
      },
    }
  }
}

/**
 * Drop one owned bounded-operation timer after it fired.
 *
 * Exported for the defensive arm where the handle was already cleared: the
 * refusal path shares the same callback and must still settle.
 * @internal
 * @param timeouts - owned handle set of the controller.
 * @param timer - handle captured by the timeout callback.
 */
export function dropOwnedTimer(
  timeouts: Set<ReturnType<typeof setTimeout>>,
  timer: ReturnType<typeof setTimeout> | undefined,
): void {
  if (timer === undefined) return
  timeouts.delete(timer)
}

/** Stable no-op subscription for a missing controller. */
const NOOP_SUBSCRIBE = (): void => undefined

/**
 * Read the readiness of one Fusion Session, re-rendering on change.
 *
 * The hook watches the Session and holds the shared probe open for its mounted
 * lifetime, so the last decision surface unmounting stops the probe. A missing
 * controller reads as the fail-closed unknown snapshot.
 * @param readiness - the plugin readiness controller, when the wire services exist.
 * @param sessionId - Session of the mounted decision surface.
 * @returns the current readiness of that Session.
 */
export function useFusionReadiness(readiness: FusionReadiness | undefined, sessionId: string): FusionReadinessSnapshot {
  const fallback = useMemo((): FusionReadinessSnapshot => ({
    phase: 'unknown',
    generation: null,
    sessionId,
    synchronized: false,
    canWrite: false,
  }), [sessionId])
  const subscribe = useCallback(
    (listener: () => void) => readiness?.subscribe(listener) ?? NOOP_SUBSCRIBE,
    [readiness],
  )
  const getSnapshot = useCallback(
    () => readiness?.snapshotFor(sessionId) ?? fallback,
    [readiness, sessionId, fallback],
  )
  useEffect(() => {
    if (readiness === undefined) return undefined
    const release = readiness.acquire()
    readiness.watch(sessionId)
    return () => { release() }
  }, [readiness, sessionId])
  return useSyncExternalStore(subscribe, getSnapshot, () => fallback)
}
