/**
 * User control, steering, recovery and runtime-intervention contracts (M6).
 *
 * These records describe what the user asked the collaboration domain to do,
 * what the Runtime observed, and what remains unconfirmed. They are audit and
 * idempotency records, never authorization tokens: the native permission,
 * sandbox and approval layers stay the only authority that may execute a tool.
 *
 * @module @dsh-fusion-preset/contracts/control
 */

import type { ApprovalMetadataState, ConvergenceStatus, ExecutionPhase, FusionRole } from './domain.ts'

/** One user control action understood by the Host control path. */
export type ControlCommandKind = 'stop' | 'pause' | 'resume' | 'recover' | 'approval-decision' | 'cleanup-preview' | 'cleanup-confirm'

/** Outcome of one control command, in declaration order of acceptance. */
export type ControlCommandState = 'accepted' | 'rejected' | 'conflict' | 'not-authorized' | 'stale'

/** One durable record of a trusted user control command. */
export interface ControlCommandRecord {
  /** Owning domain. */
  readonly leadSessionId: string
  /** Host-assigned command identity (idempotency key inside the domain). */
  readonly commandId: string
  /** Action requested. */
  readonly kind: ControlCommandKind
  /** Hash of the complete request payload. */
  readonly payloadHash: string
  /** Whether it was applied and why not, when it was not. */
  readonly state: ControlCommandState
  /** Machine-readable reason code of a rejected command. */
  readonly reasonCode: string | null
  /** Human-readable outcome retained for audit. */
  readonly message: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO settlement time. */
  readonly updatedAt: string
}

/** One trusted user correction inside one user task. */
export interface SteeringRecord {
  /** Owning domain. */
  readonly leadSessionId: string
  /** Steering identity. */
  readonly steeringId: string
  /** User task the correction belongs to; a steering never opens a new task. */
  readonly userTaskId: string
  /** Monotonic order of corrections inside that user task. */
  readonly ordinal: number
  /** Hash of the user text; the text itself is retained bounded. */
  readonly textHash: string
  /** Bounded copy of the user's own words. */
  readonly text: string
  /** Whether the domain already converged the old generation for it. */
  readonly state: 'recorded' | 'converging' | 'converged' | 'superseded'
  /** Execution generation the correction invalidated. */
  readonly epoch: number
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Lifecycle of one conservative recovery case. */
export type RecoveryCaseState = 'open' | 'awaiting-user' | 'confirmed' | 'withdrawn' | 'superseded'

/** One conservative recovery case created by startup recovery. */
export interface RecoveryCaseRecord {
  /** Owning domain. */
  readonly leadSessionId: string
  /** Case identity. */
  readonly caseId: string
  /** Aggregate version the case was opened against. */
  readonly stateVersion: number
  /** Phase observed at recovery time. */
  readonly phase: ExecutionPhase
  /** Convergence observed at recovery time. */
  readonly convergence: ConvergenceStatus
  /** Machine-readable reason the case exists. */
  readonly reasonCode: string
  /** Bounded JSON summary of the facts the user must review. */
  readonly summaryJson: string
  /** Whether the user has confirmed the facts yet. */
  readonly state: RecoveryCaseState
  /** Command identity of the user confirmation, when one exists. */
  readonly confirmationCommandId: string | null
  /** What the user confirmed, bounded. */
  readonly confirmationNote: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** One conservative fault class the Runtime can observe. */
export type RuntimeFaultClass =
  | 'normal'
  | 'user-control'
  | 'awaiting-approval'
  | 'network'
  | 'rate-limit'
  | 'budget'
  | 'compaction'
  | 'abnormal-end'
  | 'equivalent-failure'
  | 'handoff-oscillation'
  | 'unknown-effect'

/** One observed Runtime intervention. */
export interface RuntimeInterventionRecord {
  /** Owning domain. */
  readonly leadSessionId: string
  /** Intervention identity. */
  readonly interventionId: string
  /** Fault class that triggered it. */
  readonly fault: RuntimeFaultClass
  /** Scope key the detection state belongs to (batch/activation generation). */
  readonly scopeKey: string
  /** Bounded JSON of the objective trigger facts. */
  readonly triggerJson: string
  /** What the Runtime did; `observe` records a candidate without acting. */
  readonly action: 'observe' | 'nudge' | 'forced-handoff' | 'suspend'
  /** Whether the intervention was applied, refused by a control state, or superseded. */
  readonly state: 'recorded' | 'applied' | 'suppressed' | 'superseded'
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One user approval decision, as submitted through the trusted control path. */
export interface ApprovalDecisionInput {
  /** Approval identity shown to the user. */
  readonly approvalId: string
  /**
   * Opaque observation token the Host published with exactly this occurrence,
   * operation and generation. The client must submit the token it observed; the
   * Host recomputes it from the durable row and refuses a mismatch.
   */
  readonly observationToken: string
  /** Native approval occurrence identity the user was looking at. */
  readonly nativeRequestId: string
  /** Decision the user made. */
  readonly decision: 'allow-once' | 'deny'
  /** Approval state the user was looking at. */
  readonly expectedState: ApprovalMetadataState
  /** Execution generation the user was looking at. */
  readonly expectedEpoch: number
  /** Optional free-form note retained for audit. */
  readonly note?: string
}

/** Result of deciding one approval. */
export interface ApprovalDecisionResult {
  /** Approval identity. */
  readonly approvalId: string
  /** Whether the native request was settled by this call. */
  readonly settled: boolean
  /** Durable state after the call. */
  readonly state: ApprovalMetadataState
  /** Whether this call replayed an already applied decision. */
  readonly replayed: boolean
  /** Why the decision was refused, when it was. */
  readonly reason?: string
}

/** One bounded recovery case projection for the client control surface. */
export interface RecoveryCaseView {
  /** Recovery occurrence identity. */
  readonly caseId: string
  /** Aggregate version the case was opened against. */
  readonly stateVersion: number
  /** Phase observed when the case was opened. */
  readonly phase: ExecutionPhase
  /** Convergence observed when the case was opened. */
  readonly convergence: ConvergenceStatus
  /** Machine-readable reason the case exists. */
  readonly reasonCode: string
  /** Bounded human-readable facts the user must review. */
  readonly summary: string
  /** Case lifecycle state. */
  readonly state: RecoveryCaseState
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One bounded approval projection for the client control surface. */
export interface ApprovalView {
  /** Approval identity. */
  readonly approvalId: string
  /** Native approval occurrence identity, when this row has one. */
  readonly nativeRequestId: string | null
  /** Activation that issued the request, when it belongs to one. */
  readonly activationId: string | null
  /** Native tool the request is about. */
  readonly toolName: string
  /** Role that asked. */
  readonly role: FusionRole
  /** Session that asked. */
  readonly sessionId: string
  /** Batch attribution, when known. */
  readonly batchId: string | null
  /** Execution generation the request was issued under. */
  readonly epoch: number
  /** Bounded user-facing title. */
  readonly title: string
  /** Bounded operation facts the user is actually approving. */
  readonly operationSummary: string
  /** The asker's bounded explanation; never a substitute for the operation facts. */
  readonly summary: string
  /**
   * Opaque token binding the exact occurrence, operation, activation, batch,
   * user task, Session and epoch the user observed. A decision must carry it;
   * legacy rows without a provable occurrence expose `null` and are not
   * decidable.
   */
  readonly observationToken: string | null
  /**
   * Whether this Host process still owns the native callback for the
   * occurrence. A durable row without a live callback is shown for audit but is
   * never actionable; a decision cannot settle a request the process no longer
   * holds.
   */
  readonly decidable: boolean
  /**
   * Whether the displayed operation facts are a complete, unmodified view of
   * the real operation. `true` is required for Allow; a missing value (a
   * historical record) fails closed and permits only Deny or Stop.
   */
  readonly operationComplete?: boolean
  /** Durable state. */
  readonly state: ApprovalMetadataState
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One control projection for the client control surface. */
export interface CollaborationControlView {
  /** Aggregate version the projection was derived from. */
  readonly stateVersion: number
  /** Durable phase. */
  readonly phase: ExecutionPhase
  /** Native convergence of the last control action. */
  readonly convergence: ConvergenceStatus
  /** Whether the permanent Stop latch is set. */
  readonly stopRequested: boolean
  /** Whether the reversible Pause latch is set. */
  readonly pauseRequested: boolean
  /** Why the domain is frozen, when it is. */
  readonly reasonCode: string | null
  /** Active user task, when one is open. */
  readonly userTaskId: string | null
  /** Active batch, when one is delegated. */
  readonly batchId: string | null
  /** Execution generation. */
  readonly epoch: number
  /**
   * Whether the native approval seam this domain depends on is composed.
   *
   * `unavailable` means the Host is configured to hold Sidekick approvals but
   * no native approval service is mounted, so a Sidekick operation that needs a
   * decision fails closed instead of being silently allowed.
   */
  readonly approvalChannel: 'available' | 'unavailable'
  /** Whether a recovery case still needs the user's confirmation. */
  readonly recoveryPending: boolean
  /** The open recovery case this domain needs the user to resolve, if any. */
  readonly recovery: RecoveryCaseView | null
  /** Pending approval requests of this domain, in creation order. */
  readonly approvals: readonly ApprovalView[]
}
