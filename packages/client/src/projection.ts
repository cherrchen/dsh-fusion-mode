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
 * @module @dsh-fusion-preset/client/projection
 */

import { useCallback, useSyncExternalStore } from 'react'
import { parseFusionProjectionView, type FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { ISessions, SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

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
 * The Host already validates before it publishes, but a replayed record from
 * an older build or a foreign value must never be treated as authoritative UI
 * state. This is the same wire validator the Host uses, so the two faces cannot
 * drift into different acceptance rules.
 * @param value - candidate projection value.
 * @param leadSessionId - Session the value must belong to.
 * @returns the validated view or a refusal reason.
 */
export function parseFusionView(value: unknown, leadSessionId: string): ParsedFusionView {
  const view = parseFusionProjectionView(value, leadSessionId)
  return view === null
    ? { view: null, reason: 'invalid, foreign or unsupported projection' }
    : { view, reason: null }
}

/** One Lead's read-only projection store. */
export class FusionLeadStore {
  private current: FusionProjectionView | null = null

  private lastRevision = -1

  /** Number of frames refused because their publication revision moved backward. */
  private rejectedStale = 0

  /** Number of same-revision frames with different content. */
  private rejectedConflict = 0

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
      const raw = face.getSnapshot()
      const parsed = parseFusionView(raw, leadSessionId)
      if (parsed.view === null) {
        if (raw !== undefined) this.rejectedInvalid += 1
        return
      }
      const serialized = JSON.stringify(parsed.view)
      if (this.current !== null && JSON.stringify(this.current) === serialized) return
      if (parsed.view.projectionRevision < this.lastRevision) {
        this.rejectedStale += 1
        return
      }
      if (parsed.view.projectionRevision === this.lastRevision && this.current !== null) {
        // The Host must publish a strictly newer revision for a change. Two
        // different frames under one revision have no defined order, so the
        // accepted value stays and the conflict is diagnostic only.
        this.rejectedConflict += 1
        return
      }
      this.lastRevision = parsed.view.projectionRevision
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
  get diagnostics(): { readonly staleRejected: number; readonly conflictRejected: number; readonly invalidRejected: number } {
    return { staleRejected: this.rejectedStale, conflictRejected: this.rejectedConflict, invalidRejected: this.rejectedInvalid }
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
  }, 'dsh-fusion-preset:projection-store')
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
