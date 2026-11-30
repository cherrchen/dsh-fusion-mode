/**
 * Structured projection access for the Fusion client.
 *
 * The browser reads the native Session projection face; the plugin registers no
 * transport of its own. A per-Lead store validates the wire value, ignores a
 * frame whose aggregate version is older than the accepted one, and notifies
 * React subscribers. The private collaboration domain and the native runtime remain the
 * authority: this module is a read-only cache, and every command still goes
 * through the trusted command path.
 *
 * @module @dsh-fusion-mode/client/projection
 */

import { useCallback, useSyncExternalStore } from 'react'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import type { ISessions, SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { isPlainRecord } from './guards.ts'

/** Projection key registered by the Fusion Host. */
export const FUSION_PROJECTION_KEY = 'fusion'

/** Result of one defensive wire read. */
export interface ParsedFusionView {
  /** The validated view, or null when the value is not a Fusion projection. */
  readonly view: FusionProjectionView | null
  /** Why an unreadable value was refused, for diagnostics only. */
  readonly reason: string | null
}

/**
 * Validate the bounded projection shape the client may render.
 *
 * The Host already validates before it publishes, but a replayed record from an
 * older build or a foreign value must never be treated as authoritative UI
 * state. Only the fields the client renders are required here; nested approval
 * and handoff entries stay typed by the contract and are read defensively.
 * @param value - candidate projection value.
 * @param leadSessionId - Session the value must belong to.
 * @returns the validated view or a refusal reason.
 */
export function parseFusionView(value: unknown, leadSessionId: string): ParsedFusionView {
  if (!isPlainRecord(value)) return { view: null, reason: 'not an object' }
  if (value.schemaVersion !== 1) return { view: null, reason: 'unsupported schema version' }
  if (typeof value.present !== 'boolean') return { view: null, reason: 'missing presence flag' }
  if (value.leadSessionId !== leadSessionId) return { view: null, reason: 'foreign lead session' }
  if (typeof value.stateVersion !== 'number' || !Number.isInteger(value.stateVersion) || value.stateVersion < 0) {
    return { view: null, reason: 'invalid aggregate version' }
  }
  if (typeof value.epoch !== 'number' || !Number.isInteger(value.epoch)) return { view: null, reason: 'invalid epoch' }
  if (typeof value.phase !== 'string' || typeof value.convergence !== 'string') return { view: null, reason: 'missing phase' }
  if (typeof value.stopRequested !== 'boolean' || typeof value.pauseRequested !== 'boolean') return { view: null, reason: 'missing latches' }
  if (!Array.isArray(value.approvals) || !value.approvals.every(isPlainRecord)) return { view: null, reason: 'invalid approvals' }
  if (!Array.isArray(value.handoffs) || !value.handoffs.every(isPlainRecord)) return { view: null, reason: 'invalid handoffs' }
  if (!Array.isArray(value.legalActions) || !value.legalActions.every(action => typeof action === 'string')) {
    return { view: null, reason: 'invalid legal actions' }
  }
  if (value.recovery !== null && !isPlainRecord(value.recovery)) return { view: null, reason: 'invalid recovery' }
  if (value.plan !== null && !isPlainRecord(value.plan)) return { view: null, reason: 'invalid plan' }
  if (!isPlainRecord(value.routing)) return { view: null, reason: 'invalid routing' }
  return { view: value as unknown as FusionProjectionView, reason: null }
}

/** One Lead's read-only projection store. */
export class FusionLeadStore {
  private current: FusionProjectionView | null = null

  private lastVersion = -1

  /** Number of frames refused because their aggregate version moved backward. */
  private rejectedStale = 0

  /** Number of frames refused because they were not a readable Fusion view. */
  private rejectedInvalid = 0

  private disposed = false

  private readonly listeners = new Set<() => void>()

  private readonly unsubscribe: () => void

  /**
   * @param sessions - client Session controller.
   * @param leadSessionId - Fusion Lead the store is scoped to.
   */
  constructor(
    sessions: ISessions,
    readonly leadSessionId: string,
  ) {
    const binding = sessions.binding(leadSessionId as SessionId)
    const face = binding?.session.projections.faceOf(FUSION_PROJECTION_KEY)
    if (face === undefined) {
      this.unsubscribe = () => undefined
      return
    }
    const accept = (): void => {
      const parsed = parseFusionView(face.getSnapshot(), leadSessionId)
      if (parsed.view === null) {
        if (face.getSnapshot() !== undefined) this.rejectedInvalid += 1
        return
      }
      if (parsed.view.stateVersion < this.lastVersion) {
        this.rejectedStale += 1
        return
      }
      if (this.current !== null && JSON.stringify(this.current) === JSON.stringify(parsed.view)) return
      this.lastVersion = parsed.view.stateVersion
      this.current = parsed.view
      for (const listener of this.listeners) listener()
    }
    this.unsubscribe = face.subscribe(accept)
    accept()
  }

  /** Read the latest accepted view. */
  getSnapshot = (): FusionProjectionView | null => this.current

  /** Subscribe to accepted changes. */
  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Diagnostics of this store; never business state. */
  get diagnostics(): { readonly staleRejected: number; readonly invalidRejected: number } {
    return { staleRejected: this.rejectedStale, invalidRejected: this.rejectedInvalid }
  }

  /** Stop following the native projection face. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.unsubscribe()
    this.listeners.clear()
  }
}

const stores = new WeakMap<SessionBinding, FusionLeadStore>()

/**
 * Resolve the projection store of one Lead, creating it on first use.
 * @param sessions - client Session controller.
 * @param leadSessionId - Fusion Lead identity.
 * @returns the store, or undefined while the Session has no binding.
 */
export function leadStoreOf(sessions: ISessions, leadSessionId: string): FusionLeadStore | undefined {
  const binding = sessions.binding(leadSessionId as SessionId)
  if (binding === undefined) return undefined
  const existing = stores.get(binding)
  if (existing !== undefined) return existing
  const store = new FusionLeadStore(sessions, leadSessionId)
  stores.set(binding, store)
  binding.ctx.effect(() => () => {
    store.dispose()
    stores.delete(binding)
  }, 'dsh-fusion-mode:projection-store')
  return store
}

const noopSubscribe = (): (() => void) => () => undefined
const emptySnapshot = (): null => null

/**
 * Read one Lead's validated projection, re-rendering on accepted changes.
 * @param sessions - client Session controller.
 * @param sessionId - current Session.
 * @returns the projection, or null for a non-Fusion Session.
 */
export function useFusionLead(sessions: ISessions, sessionId: string): FusionProjectionView | null {
  const store = leadStoreOf(sessions, sessionId)
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.getSnapshot ?? emptySnapshot, emptySnapshot)
}

/**
 * Read one foreign Session's projection key (for example a Sidekick's stats).
 * @param sessions - client Session controller.
 * @param sessionId - Session to read, or null.
 * @param key - projection key.
 * @returns the current value, or undefined.
 */
export function useForeignProjection(sessions: ISessions, sessionId: string | null, key: string): unknown {
  const binding = sessionId === null ? undefined : sessions.binding(sessionId as SessionId)
  const face = binding?.session.projections.faceOf(key)
  const subscribe = useCallback((listener: () => void) => face?.subscribe(listener) ?? (() => undefined), [face])
  const getSnapshot = useCallback(() => face?.getSnapshot(), [face])
  return useSyncExternalStore(subscribe, getSnapshot, () => undefined)
}
