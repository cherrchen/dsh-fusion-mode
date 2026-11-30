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
 * view they carry is validated again when a replayed record seeds a fold, so an
 * old or foreign payload is ignored rather than trusted.
 *
 * @module @dsh-fusion-mode/host/projection
 */

import { z } from 'zod'
import { appendPluginRecord, type Session } from '@deepseek-ai/dsh-session'
import type { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import type { SessionHeader } from '@deepseek-ai/dsh-session'

/** Projection key owned by this plugin. */
export const FUSION_PROJECTION_KEY = 'fusion'

/** Durable plugin record that carries one published projection value. */
export const FUSION_PROJECTION_RECORD = 'plugin:fusion/projection'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:fusion/projection': FusionProjectionView
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    fusion: FusionProjectionView
  }
}

const PHASES = ['idle', 'lead-active', 'handoff-pending', 'sidekick-active', 'waiting-approval', 'interrupting', 'stopping', 'stopped', 'paused', 'uncertain'] as const
const CONVERGENCES = ['idle', 'cancel-requested', 'settled', 'uncertain'] as const
const ACTIVITIES = ['idle', 'running', 'waiting-approval', 'ended', 'unknown'] as const
const ACTIONS = ['status', 'stop', 'pause', 'resume', 'approve', 'deny', 'recover'] as const
const HANDOFF_KINDS = ['delegate', 'escalate', 'return_to_batch', 'rework', 'complete', 'interrupt', 'forced'] as const
const HANDOFF_PHASES = ['prepared', 'committed', 'delivered', 'rejected', 'cancelled', 'uncertain'] as const

/** Whether a value is one plain JSON object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether an unknown value is one of the closed string vocabularies. */
function isMember<T extends string>(value: unknown, vocabulary: readonly T[]): value is T {
  return typeof value === 'string' && (vocabulary as readonly string[]).includes(value)
}

/**
 * Narrow an unknown value to a well-formed projection.
 * @param value - candidate value.
 * @returns whether the value is a well-formed projection.
 */
function isProjectionView(value: unknown): value is FusionProjectionView {
  if (!isRecord(value)) return false
  if (value.schemaVersion !== 1 || typeof value.present !== 'boolean') return false
  if (typeof value.leadSessionId !== 'string' || typeof value.updatedAt !== 'string') return false
  if (!Number.isInteger(value.stateVersion) || !Number.isInteger(value.epoch)) return false
  if (!isMember(value.phase, PHASES) || !isMember(value.convergence, CONVERGENCES)) return false
  if (typeof value.stopRequested !== 'boolean' || typeof value.pauseRequested !== 'boolean') return false
  if (!isMember(value.leadActivity, ACTIVITIES)) return false
  if (value.sidekickActivity !== null && !isMember(value.sidekickActivity, ACTIVITIES)) return false
  for (const key of ['userTaskId', 'batchId', 'sidekickSessionId', 'activationId'] as const) {
    if (value[key] !== null && typeof value[key] !== 'string') return false
  }
  if (!Array.isArray(value.approvals) || !value.approvals.every(entry => isRecord(entry))) return false
  if (value.recovery !== null && !isRecord(value.recovery)) return false
  if (value.plan !== null && !isRecord(value.plan)) return false
  if (!Array.isArray(value.handoffs) || !value.handoffs.every(entry => isRecord(entry) && isMember(entry.kind, HANDOFF_KINDS) && isMember(entry.phase, HANDOFF_PHASES))) return false
  if (!Array.isArray(value.legalActions) || !value.legalActions.every(entry => isMember(entry, ACTIONS))) return false
  if (!isRecord(value.routing)) return false
  return true
}

/**
 * Validate one projection value read from durable state or a replayed record.
 * @param value - candidate value.
 * @returns the value when it is a well-formed projection, else null.
 */
export function parseProjectionView(value: unknown): FusionProjectionView | null {
  return isProjectionView(value) ? value : null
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
    schemaVersion: 1,
    present: false,
    leadSessionId: String(header.id),
    stateVersion: 0,
    phase: 'idle',
    convergence: 'idle',
    stopRequested: false,
    pauseRequested: false,
    epoch: 0,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    leadActivity: 'unknown',
    sidekickActivity: null,
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: [],
    routing: { lead: null, sidekick: null },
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
    const parsed = parseProjectionView(event.data)
    return parsed === null ? state : parsed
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
