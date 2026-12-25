/**
 * The Fusion Host projection provider (M7-A1).
 *
 * Fusion business state is authoritative in the private SQLite domain, and the
 * client must consume a bounded, versioned, scoped projection instead of
 * parsing human-readable text. The Host therefore registers one Session
 * projection under the plugin's own key and mirrors the durable view into a
 * durable plugin record at every safety boundary; the projection key folds those
 * records, and the native control stream delivers the wired value to the
 * browser. No new Remote endpoint, forwarded event, HTTP route or RPC prefix is
 * involved.
 *
 * Plugin records are log-only, ignorable events: they are never model-visible
 * and never become released persistence schema beyond the record envelope. The
 * view they carry is validated against the shared wire contract again when a
 * replayed record seeds a fold, and the fold refuses a foreign Lead, an older
 * revision, or a same-revision conflict instead of trusting the newest append.
 *
 * @module @dsh-fusion-preset/host/projection
 */

import { z } from 'zod'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import {
  parseFusionProjectionView,
  type FusionHandoffEvent,
  type FusionProjectionView,
} from '@dsh-fusion-preset/contracts'
import type { SessionHeader } from '@deepseek-ai/dsh-session'

// Bind the native writer only after a coherent installation passes the gate.
// Projection and handoff writes must stay synchronous at their commit boundary.
let appendPluginRecord: typeof import('@deepseek-ai/dsh-session-store').appendPluginRecord = () => {
  throw new Error('Fusion Session publication requires the compatibility gate')
}

/** Resolve the installation's Session writer before Cordis admits the Host rows. */
export async function loadSessionWriter(): Promise<void> {
  const store = await import('@deepseek-ai/dsh-session-store')
  if (typeof store.appendPluginRecord !== 'function') throw new Error('dsh-session-store does not export appendPluginRecord')
  appendPluginRecord = store.appendPluginRecord
}

/** Projection key owned by this plugin. */
export const FUSION_PROJECTION_KEY = 'fusion'

/** Durable plugin record that carries one published projection value. */
export const FUSION_PROJECTION_RECORD = 'plugin:fusion/projection'

/** Durable plugin record that carries one published handoff occurrence. */
export const FUSION_HANDOFF_RECORD = 'plugin:fusion/handoff'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:fusion/projection': FusionProjectionView
    'plugin:fusion/handoff': FusionHandoffEvent
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    fusion: FusionProjectionView
  }
}

/**
 * Validate one projection value read from durable state or a replayed record.
 * @param value - candidate value.
 * @param expectedLeadSessionId - Lead Session the value must belong to.
 * @returns the value when it is a well-formed, correctly scoped projection.
 */
export function parseProjectionView(value: unknown, expectedLeadSessionId?: string): FusionProjectionView | null {
  return parseFusionProjectionView(value, expectedLeadSessionId)
}

/** Schema validating a persisted projection before it seeds a fold. */
export const fusionProjectionSchema = z.custom<FusionProjectionView>(value => parseProjectionView(value) !== null)

/**
 * Build the empty view of one Session that is not a Fusion domain.
 * @param header - immutable Session metadata.
 * @returns the not-present projection.
 */
export function emptyProjection(header: SessionHeader): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: false,
    leadSessionId: String(header.id),
    projectionRevision: 0,
    stateVersion: 0,
    phase: 'idle',
    convergence: 'idle',
    stopRequested: false,
    pauseRequested: false,
    sessionArchived: false,
    epoch: 0,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    sidekickHistory: [],
    leadActivity: 'unknown',
    sidekickActivity: null,
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: [],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: new Date(0).toISOString(),
  }
}

/** The projection unit: fold published records, ignore everything else. */
export const fusionProjectionDefinition = {
  key: FUSION_PROJECTION_KEY,
  stateSchema: fusionProjectionSchema,
  stateVersion: 1,
  init: (header: SessionHeader): FusionProjectionView => emptyProjection(header),
  apply: (state: FusionProjectionView, event: { readonly type: string; readonly data: unknown }): FusionProjectionView => {
    if (event.type !== FUSION_PROJECTION_RECORD) return state
    const parsed = parseProjectionView(event.data, state.leadSessionId)
    if (parsed === null) return state
    // A projection never regresses to "not a Fusion domain" once it presented
    // one: an absent record belongs to an earlier, unrelated Session identity.
    if (state.present && !parsed.present) return state
    if (parsed.projectionRevision < state.projectionRevision) return state
    // A same-revision frame with different content has no defined order. Keep
    // the value already folded; the Host must publish a strictly newer revision
    // for a real change.
    if (parsed.projectionRevision === state.projectionRevision) return state
    return parsed
  },
  wire: {
    viewSchema: fusionProjectionSchema,
    view: (state: FusionProjectionView): FusionProjectionView => state,
  },
} as const

/**
 * Register the Fusion projection on the calling fiber.
 * @param registry - the native Session projection registry.
 * @returns the ready projection handle.
 */
export function registerFusionProjection(registry: SessionProjectionRegistry): Promise<ProjectionHandle<FusionProjectionView>> {
  return registry.register(fusionProjectionDefinition)
}

/**
 * Append one published projection value to the Lead Session log.
 *
 * The record is durable and log-only; folding it onto the Session projection is
 * what makes the value reach the browser through the native control stream.
 * @param session - Lead Session whose projection is being published.
 * @param view - the whole current projection value.
 */
export function appendFusionProjection(session: Session, view: FusionProjectionView): void {
  appendPluginRecord(session, FUSION_PROJECTION_RECORD, view)
}

/**
 * Append one published handoff occurrence to the Lead Session log.
 *
 * The record is durable, log-only and idempotent by handoff identity: the
 * client Definition folds later records for the same id into one card, and a
 * refresh rebuilds the card from this log instead of from live state.
 * @param session - Lead Session that owns the conversation.
 * @param event - bounded handoff occurrence.
 */
export function appendFusionHandoff(session: Session, event: FusionHandoffEvent): void {
  appendPluginRecord(session, FUSION_HANDOFF_RECORD, event)
}
