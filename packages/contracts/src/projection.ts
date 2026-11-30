/**
 * Structured client projection of one Fusion collaboration domain (M7-A).
 *
 * This is the wire contract the Host publishes and the browser reads. It is a
 * bounded, read-only view of the durable authoritative state — never a token,
 * never a source of execution authority, and never a substitute for the Host
 * control transaction. It carries no communication pool, continuation prompt,
 * effect journal or raw tool payload.
 *
 * @module @dsh-fusion-mode/contracts/projection
 */

import type { ApprovalView, RecoveryCaseView } from './control.ts'
import type { ConvergenceStatus, ExecutionPhase, HandoffKind, HandoffPhase, ModelRoute } from './domain.ts'

/** Activity of one role as the Host actually observes it. */
export type FusionRoleActivity = 'idle' | 'running' | 'waiting-approval' | 'ended' | 'unknown'

/** Bounded read-only summary of one handoff occurrence. */
export interface FusionHandoffSummary {
  /** Handoff identity. */
  readonly handoffId: string
  /** Handoff kind. */
  readonly kind: HandoffKind
  /** Durable handoff phase. */
  readonly phase: HandoffPhase
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Read-only completion counts of the active Global Plan. */
export interface FusionPlanSummary {
  /** Plan identity. */
  readonly planId: string
  /** Plan content revision the counts were taken from. */
  readonly revision: number
  /** Tasks formally accepted under this plan revision. */
  readonly accepted: number
  /** Active tasks counted in the denominator. */
  readonly total: number
}

/** Routing the Host would use for the next legal request of each role. */
export interface FusionRoutingView {
  /** Lead route, when one is known. */
  readonly lead: ModelRoute | null
  /** Sidekick route, when one is known. */
  readonly sidekick: ModelRoute | null
}

/** One legal trusted control action the current domain state admits. */
export type FusionLegalAction = 'status' | 'stop' | 'pause' | 'resume' | 'approve' | 'deny' | 'recover'

/**
 * The whole client-facing projection of one collaboration domain.
 *
 * `present` is false for a Session that is not a Fusion Lead: the projection key
 * exists on every Session, so the view must say "not a Fusion domain" instead of
 * being absent.
 */
export interface FusionProjectionView {
  /** Wire schema version of this view. */
  readonly schemaVersion: 1
  /** Whether this Session is a Fusion Lead with a durable domain. */
  readonly present: boolean
  /** Lead Session the domain is scoped to. */
  readonly leadSessionId: string
  /** Aggregate state version of the durable domain. */
  readonly stateVersion: number
  /** Durable execution phase. */
  readonly phase: ExecutionPhase
  /** Native convergence of the last control action. */
  readonly convergence: ConvergenceStatus
  /** Whether the permanent Stop latch is set. */
  readonly stopRequested: boolean
  /** Whether the reversible Pause latch is set. */
  readonly pauseRequested: boolean
  /** Execution generation. */
  readonly epoch: number
  /** Active user task, when one is open. */
  readonly userTaskId: string | null
  /** Active batch, when one is delegated. */
  readonly batchId: string | null
  /** Native Session of the current Sidekick, when one exists. */
  readonly sidekickSessionId: string | null
  /** Activation of the current Sidekick, when one exists. */
  readonly activationId: string | null
  /** Activity of the Lead role. */
  readonly leadActivity: FusionRoleActivity
  /** Activity of the Sidekick role, when one exists. */
  readonly sidekickActivity: FusionRoleActivity | null
  /** Pending approval occurrences of this domain, in creation order. */
  readonly approvals: readonly ApprovalView[]
  /** The open recovery case the user must resolve, when one exists. */
  readonly recovery: RecoveryCaseView | null
  /** Read-only Global Plan counts, when a plan exists. */
  readonly plan: FusionPlanSummary | null
  /** Most recent handoff occurrences, oldest first, bounded by the Host. */
  readonly handoffs: readonly FusionHandoffSummary[]
  /** Trusted actions the current durable state admits. */
  readonly legalActions: readonly FusionLegalAction[]
  /** Routing of the next legal request of each role. */
  readonly routing: FusionRoutingView
  /** UTC ISO time the Host published this view. */
  readonly updatedAt: string
}
