/**
 * The durable collaboration domain model (M2).
 *
 * These records describe plugin business state only. DSH remains authoritative
 * for Sessions, messages, native tool events and approvals; runtime handles
 * (Agents, AbortControllers, promises, approval callbacks, tool guards) are
 * never represented here because they cannot be persisted.
 *
 * Version fields are deliberately distinct and must never be interchanged:
 * - `stateVersion` — collaboration aggregate compare-and-set version.
 * - `planRevision` — Global Plan revision.
 * - `batchRevision` — batch objective/constraint revision.
 * - `epoch` — execution eligibility and cancellation generation.
 * - `seq` — monotonic per-domain audit/event sequence.
 *
 * @module @dsh-fusion-preset/contracts/domain
 */

import type {
  ActivationId,
  BatchId,
  CommunicationId,
  ContinuationId,
  EffectId,
  HandoffId,
  LeadSessionId,
  NativeSessionId,
  OperationKey,
  PlanTaskId,
  UserTaskId,
} from './ids.ts'
import type { CriterionRecord, CriterionResultRecord } from './criteria.ts'

/** Full execution state of one collaboration domain. */
export type ExecutionPhase =
  | 'idle'
  | 'lead-active'
  | 'sidekick-active'
  | 'handoff-pending'
  | 'interrupting'
  | 'waiting-approval'
  | 'paused'
  | 'stopping'
  | 'stopped'
  | 'uncertain'

/**
 * Native convergence of one control action.
 *
 * A Stop or Pause is durable before any native call: `cancel-requested` means
 * the domain is frozen and cancellation was issued, `settled` means every live
 * native activation reported its end, and `uncertain` means an operation could
 * not be confirmed. The phase never claims more than this field proves.
 */
export type ConvergenceStatus = 'idle' | 'cancel-requested' | 'settled' | 'uncertain'

/** The collaboration roles. */
export type FusionRole = 'lead' | 'sidekick'

/** One resolved model route. */
export interface ModelRoute {
  /** Provider route key. */
  readonly provider?: string
  /** Exact model id. */
  readonly model?: string
  /** Reasoning effort the route advertises. */
  readonly reasoningEffort?: string
}

/**
 * Durable per-domain routing preference of one role.
 *
 * The deployment routing config is the global default; this record is the
 * Lead Session's explicit choice of the next legal request of one role. It is
 * business configuration, never an execution authority: the Host still
 * validates the provider/model/effort through the native LLM registry before
 * anything is applied, and an in-flight request is never rewritten.
 */
export interface RouteOverrideRecord {
  /** Collaboration domain the preference belongs to. */
  readonly leadSessionId: LeadSessionId
  /** Role the preference configures. */
  readonly role: FusionRole
  /** Provider route key. */
  readonly provider: string
  /** Exact model id. */
  readonly model: string
  /** Explicit reasoning effort, or null when the adapter default applies. */
  readonly reasoningEffort: string | null
  /** UTC ISO time the preference was last changed. */
  readonly updatedAt: string
}

/** Lifecycle of one native Session's role binding. */
export type RoleLifecycle = 'created' | 'live' | 'retained' | 'ended'

/** Durable identity binding of one native Session inside one collaboration domain. */
export interface RoleBindingRecord {
  /** Collaboration domain the binding belongs to. */
  readonly leadSessionId: LeadSessionId
  /** Bound native Session. */
  readonly nativeSessionId: NativeSessionId
  /** Trusted role of that Session. */
  readonly role: FusionRole
  /** User task the binding was created for, when known. */
  readonly userTaskId: UserTaskId | null
  /** Batch the binding was created for, when known. */
  readonly batchId: BatchId | null
  /** Activation that created this binding (Sidekick only). */
  readonly activationId: ActivationId | null
  /** Route the native Agent runs under. */
  readonly route: ModelRoute
  /** Current lifecycle. `activationId` is the currently effective activation, if any. */
  readonly lifecycle: RoleLifecycle
  /** UTC ISO creation time. */
  readonly boundAt: string
  /** UTC ISO time the binding stopped being live. */
  readonly endedAt: string | null
}

/** One user task (one business turn; steering stays in the same task). */
export interface UserTaskRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Task identity. */
  readonly userTaskId: UserTaskId
  /** Lifecycle of the task. */
  readonly status: 'active' | 'awaiting-acceptance' | 'accepted' | 'cancelled'
  /** Short objective recorded when the task opened. */
  readonly objective: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** The aggregate record of one collaboration domain. */
export interface CollaborationRecord {
  /** Lead Session identity; it is the domain key. */
  readonly leadSessionId: LeadSessionId
  /** Whether collaboration is enabled for the Session. */
  readonly enabled: boolean
  /** Aggregate compare-and-set version. */
  readonly stateVersion: number
  /** Monotonic per-domain audit sequence of the last write. */
  readonly seq: number
  /** Execution eligibility generation. */
  readonly epoch: number
  /** Current execution state. */
  readonly phase: ExecutionPhase
  /** The single Session allowed to execute business tools, or null. */
  readonly ownerSessionId: NativeSessionId | null
  /** Active user task, when one is open. */
  readonly activeUserTaskId: UserTaskId | null
  /** Active batch, when one is delegated. */
  readonly activeBatchId: BatchId | null
  /** Handoff intent awaiting its safety boundary, when one is prepared. */
  readonly pendingHandoffId: HandoffId | null
  /** The permanent user Stop latch. */
  readonly stopRequested: boolean
  /** The reversible user Pause latch. */
  readonly pauseRequested: boolean
  /** Operator-facing stop reason retained for audit. */
  readonly stopReason: string | null
  /** Operator-facing pause reason retained for audit. */
  readonly pauseReason: string | null
  /** Whether the native cancellation of the last control action is confirmed. */
  readonly convergence: ConvergenceStatus
  /** Why the convergence ended in its current state, when it did. */
  readonly convergenceReason: string | null
  /** Machine-readable reason the domain is frozen, when it is. */
  readonly reasonCode: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Activation context strategy of one Sidekick activation. */
export type ActivationStrategy = 'fresh' | 'continue' | 'resume'

/** Handoff kinds the domain contract understands. M3 implements every model-autonomous kind. */
export type HandoffKind =
  | 'delegate'
  | 'complete'
  | 'return_to_batch'
  | 'rework'
  | 'escalate'
  | 'forced'
  | 'interrupt'

/** Durable lifecycle of one handoff intent. */
export type HandoffPhase = 'prepared' | 'committed' | 'delivered' | 'rejected' | 'cancelled' | 'uncertain'

/** One durable handoff intent. */
export interface HandoffRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Handoff identity. */
  readonly handoffId: HandoffId
  /** Stable identity of the real native operation that produced this intent. */
  readonly operationKey: OperationKey
  /** Native Session that handed off. */
  readonly sourceSessionId: NativeSessionId
  /** Role of the handing-off Session. */
  readonly sourceRole: FusionRole
  /** Requested kind. */
  readonly kind: HandoffKind
  /** Reserved or actual target native Session. */
  readonly targetSessionId: NativeSessionId | null
  /** User task the handoff belongs to. */
  readonly userTaskId: UserTaskId | null
  /** Batch the handoff belongs to. */
  readonly batchId: BatchId | null
  /** Execution generation observed when the intent was accepted. */
  readonly epoch: number
  /** Activation strategy this handoff applies (fresh/continue/resume). */
  readonly strategy: ActivationStrategy
  /** Hash of the model-supplied payload, used to detect idempotency conflicts. */
  readonly payloadHash: string
  /** Human-readable instruction or result summary. */
  readonly message: string
  /** Selected communication records. */
  readonly communicationRefs: readonly CommunicationId[]
  /** Selected raw evidence references, as model-visible scoped refs. */
  readonly selectedEvidenceRefs: readonly string[]
  /** Strategy the caller requested, for cross-batch delegation. */
  readonly requestedStrategy: ActivationStrategy | null
  /** Strategy that actually took effect. */
  readonly effectiveStrategy: ActivationStrategy | null
  /** Why the effective strategy differs from the requested one. */
  readonly fallbackReason: string | null
  /** Activation context snapshot this handoff froze, when it froze one. */
  readonly contextSnapshotId: string | null
  /** Lead repair supplements assembled into the activation, oldest first. */
  readonly selectedRepairIds: readonly string[]
  /** Current durable phase. */
  readonly phase: HandoffPhase
  /** Activation prepared by a delegation, when the kind delegates. */
  readonly activationId: ActivationId | null
  /** Continuation submitted with a completion, when one was provided. */
  readonly continuationId: ContinuationId | null
  /** Failure or rejection reason. */
  readonly reason: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Lifecycle of one activation intent. */
export type ActivationState = 'prepared' | 'starting' | 'started' | 'delivered' | 'failed' | 'cancelled' | 'uncertain'

/** The deterministic prebinding of one Sidekick activation. */
export interface ActivationIntentRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Activation identity. */
  readonly activationId: ActivationId
  /** Reserved native Sidekick Session id, bound before the child Agent exists. */
  readonly nativeSessionId: NativeSessionId
  /** Session that requested the delegation. */
  readonly sourceSessionId: NativeSessionId
  /** Activation role; M2 only creates Sidekick activations. */
  readonly role: 'sidekick'
  /** Context strategy: a fresh child, a continuation-seeded child, or a same-Session resume. */
  readonly strategy: ActivationStrategy
  /** Route the child must run under. */
  readonly route: ModelRoute
  /** Continuation snapshot injected into the child's system prompt. */
  readonly continuationId: ContinuationId | null
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Handoff intent that created this activation. */
  readonly handoffId: HandoffId | null
  /** Execution generation the activation is valid under. */
  readonly epoch: number
  /** Deterministic initialization snapshot the activation must run under. */
  readonly contextSnapshotId: string | null
  /** Current lifecycle. */
  readonly state: ActivationState
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Kinds of native side effects the journal understands. */
export type EffectType = 'start-activation' | 'resume-activation' | 'deliver-completion' | 'interrupt' | 'cancel' | 'stop-cancellation'

/**
 * Durable lifecycle of one native effect.
 *
 * `sent` has no receipt yet; `uncertain` lost its receipt; `acknowledged` is
 * the same unknown objective outcome after the user confirmed the recovery case
 * for it. Acknowledging resolves the decision, never the native fact.
 */
export type EffectState = 'intended' | 'sent' | 'confirmed' | 'failed' | 'uncertain' | 'acknowledged'

/** One native effect journal entry. */
export interface EffectRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Effect identity. */
  readonly effectId: EffectId
  /** Stable identity of the real native operation that produced this effect. */
  readonly operationKey: OperationKey
  /** Handoff that required the effect. */
  readonly handoffId: HandoffId | null
  /** Activation the effect belongs to. */
  readonly activationId: ActivationId | null
  /** Effect kind. */
  readonly effectType: EffectType
  /** Native target Session, when the effect addresses one. */
  readonly targetSessionId: NativeSessionId | null
  /** Execution generation the effect is valid under. */
  readonly expectedEpoch: number
  /** Hash of the effect payload. */
  readonly payloadHash: string
  /** Durable text payload of a delivery effect, when the effect delivers a report. */
  readonly payloadText: string | null
  /** Current durable state. */
  readonly state: EffectState
  /** Native receipt identity, once confirmed. */
  readonly nativeReceipt: string | null
  /** Failure or uncertainty reason. */
  readonly failureReason: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Business outcome of one native tool call. `pending` and `cancelled` are never success. */
export type EvidenceResultStatus = 'pending' | 'success' | 'failure' | 'cancelled' | 'unknown'

/** Completeness of the retained copy of one native event payload. */
export type EvidenceCompleteness = 'full' | 'truncated' | 'pruned' | 'preview' | 'unavailable'

/** Whether an indexed native call is ordinary work evidence or a collaboration control call. */
export type EvidenceCategory = 'work' | 'control'

/** One communication-pool record, permanently scoped to one Lead Session. */
export interface CommunicationRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Record identity (`comm_<uuid>`). */
  readonly recordId: CommunicationId
  /** Stable identity of the real native operation that wrote it. */
  readonly operationKey: OperationKey
  /** Authoring native Session. */
  readonly sourceSessionId: NativeSessionId
  /** Authoring role. */
  readonly sourceRole: FusionRole
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Monotonic per-domain sequence. */
  readonly seq: number
  /** Retained content; semantic duplicates are allowed. */
  readonly content: string
  /** Retained labels. */
  readonly tags: readonly string[]
  /** UTF-8 byte length of the retained content. */
  readonly contentBytes: number
  /** Completeness of the retained copy. */
  readonly integrity: EvidenceCompleteness
  /** Scope tag of the owning domain, stamped at write time. */
  readonly scopeTag: string
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Lifecycle of one continuation snapshot. */
export type ContinuationState = 'candidate' | 'valid' | 'superseded' | 'expired' | 'revoked'

/** One continuation snapshot submitted with a completion handoff. */
export interface ContinuationRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Continuation identity. */
  readonly continuationId: ContinuationId
  /** Batch the material belongs to. */
  readonly batchId: BatchId | null
  /** Native Session that produced the material. */
  readonly sourceSessionId: NativeSessionId
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Monotonic version within the batch. */
  readonly version: number
  /** The continuation prompt text. */
  readonly prompt: string
  /** Evidence references selected by the producer. */
  readonly evidenceRefs: readonly string[]
  /** Completion handoff that committed this snapshot. */
  readonly createdByHandoffId: HandoffId | null
  /** Publication state; only `valid` may be consumed by a later activation. */
  readonly state: ContinuationState
  /** Why the snapshot left `candidate`, when it did. */
  readonly stateReason: string | null
  /** Version that replaced this one, when it was superseded. */
  readonly supersededBy: ContinuationId | null
  /** UTF-8 byte length of the stored prompt. */
  readonly promptBytes: number
  /** Completeness of the stored prompt. */
  readonly integrity: EvidenceCompleteness
  /** Scope tag of the owning domain, stamped at write time. */
  readonly scopeTag: string
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** Optional UTC ISO expiry. */
  readonly expiresAt: string | null
}

/** One Lead repair supplement recorded after a direct Lead fix. */
export interface RepairSupplementRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Supplement identity. */
  readonly supplementId: string
  /** Batch the supplement applies to. */
  readonly batchId: BatchId | null
  /** Native Session that recorded the supplement. */
  readonly sourceSessionId: NativeSessionId
  /** Base continuation the supplement refines. */
  readonly baseContinuationId: ContinuationId | null
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Monotonic revision. */
  readonly revision: number
  /** Facts the next Sidekick must know. */
  readonly facts: string
  /** Evidence references. */
  readonly evidenceRefs: readonly string[]
  /** Version of the base continuation the supplement refines, when known. */
  readonly baseContinuationVersion: number | null
  /** Stable identity of the real native operation that recorded it, for idempotency. */
  readonly operationKey: OperationKey | null
  /** Hash of the complete repair payload, used to refuse a reused key with different content. */
  readonly payloadHash: string | null
  /** Source batch of the base continuation, when one was refined. */
  readonly baseBatchId: BatchId | null
  /** Source user task of the base continuation, when one was refined. */
  readonly baseUserTaskId: UserTaskId | null
  /** Source Sidekick Session of the base continuation, when one was refined. */
  readonly baseSourceSessionId: NativeSessionId | null
  /** Scope tag of the owning domain, stamped at write time. */
  readonly scopeTag: string
  /** UTF-8 byte length of the recorded facts. */
  readonly factsBytes: number
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One acceptance conclusion bound to exact plan and batch revisions. */
export interface AcceptanceRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Acceptance identity. */
  readonly acceptanceId: string
  /** Whether this conclusion judged a batch, one Lead-owned task, or the whole user task. */
  readonly kind: 'batch' | 'task' | 'global'
  /** User task accepted or judged. */
  readonly userTaskId: UserTaskId
  /** Batch judged, when the conclusion is batch-scoped. */
  readonly batchId: BatchId | null
  /** Plan identity judged, when one existed. */
  readonly planId: string | null
  /** Plan revision the conclusion applies to. */
  readonly planRevision: number | null
  /** Batch revision the conclusion applies to. */
  readonly batchRevision: number | null
  /** Generic revision retained for compatibility with the M2 record. */
  readonly revision: number
  /** Verdict. */
  readonly verdict: 'pass' | 'fail'
  /** Per-criterion results. */
  readonly criteria: readonly CriterionResultRecord[]
  /**
   * Content-generation subset this particular conclusion proved —
   * `{taskId, contentRevision}` per judged task. It is not a plan counter or a
   * summary: only the task identities and generations this pass actually
   * verified. Null on records written before schema v12 and on conclusions
   * that judged no task content.
   */
  readonly taskContent?: readonly { readonly taskId: string; readonly contentRevision: number }[] | null
  /** Lead note retained with the conclusion. */
  readonly note: string | null
  /** Delivery summary of a global conclusion. */
  readonly summary: string | null
  /** Stable identity of the real native operation that wrote it. */
  readonly operationKey: OperationKey | null
  /** Hash of the payload that wrote it. */
  readonly payloadHash: string | null
  /** Native Session that produced the conclusion. */
  readonly sourceSessionId: NativeSessionId
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** State of one approval request metadata record. M2 stores association/audit only. */
export type ApprovalMetadataState = 'pending' | 'resolving' | 'allowed' | 'denied' | 'cancelled' | 'expired' | 'uncertain'

/** Durable association of one native approval request. Never an authorization token. */
export interface ApprovalRequestMetadata {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Association identity. */
  readonly approvalId: string
  /**
   * Native approval occurrence identity: the service-issued
   * `ApprovalRequestId` of the `approval/asked` event this row was recorded
   * from. Fresh per request, durable in the native Session log, and the only
   * identity a decision may target.
   */
  readonly nativeRequestId: string | null
  /**
   * Native Session event sequence of the `approval/asked` that opened this
   * occurrence, when the Host observed it.
   */
  readonly requestSeq: number | null
  /**
   * Historical association recorded before the occurrence identity existed:
   * the asker's Call ID, or the literal `request`. Never an occurrence identity.
   */
  readonly nativeApprovalId: string
  /** Activation that issued the request, when it belongs to one. */
  readonly activationId: ActivationId | null
  /** Native tool the request is about. */
  readonly toolName: string
  /** Native tool-call identity of the request, when the asker had one. */
  readonly callId: string | null
  /** Native turn the request was issued in, when the harness exposes it. */
  readonly nativeTurn: string | null
  /** Session that asked. */
  readonly sourceSessionId: NativeSessionId
  /** Role of the asking Session. */
  readonly role: FusionRole
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Execution generation the approval is valid under. */
  readonly epoch: number
  /** Fingerprint of the operation being approved. */
  readonly operationFingerprint: string
  /**
   * Bounded, redacted account of the operation the native request is about.
   *
   * It is derived from the native tool-call event of the exact `callId`, never
   * from the model's free-form justification. When the pinned native contract
   * exposes no operation facts, it stays empty and the approval surface must
   * say so instead of presenting the justification as the operation.
   */
  readonly operationSummary: string
  /** Current durable state. */
  readonly state: ApprovalMetadataState
  /** User-facing title. */
  readonly title: string
  /** The asker's bounded explanation; distinct from {@link operationSummary}. */
  readonly summary: string
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last state change time. */
  readonly stateUpdatedAt: string
  /** Control command identity of the user decision, when one settled it. */
  readonly decisionCommandId: string | null
  /** UTC ISO time the user decision was applied. */
  readonly decidedAt: string | null
}

/** Status of one Global Plan. */
export type PlanStatus = 'draft' | 'active' | 'awaiting-global-review' | 'accepted' | 'paused' | 'cancelled'

/** One Global Plan record. M5 owns the workflow; one plan exists per user task. */
export interface GlobalPlanRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Plan identity. */
  readonly planId: string
  /** User task the plan belongs to. */
  readonly userTaskId: UserTaskId
  /** Plan content revision; a task progress update never changes it. */
  readonly revision: number
  /** Objective. */
  readonly objective: string
  /** Constraints. */
  readonly constraints: readonly string[]
  /** Plan-level exit criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Plan status. */
  readonly status: PlanStatus
  /** Why the latest revision was made. */
  readonly reason: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** One immutable snapshot of one plan revision. */
export interface PlanRevisionRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Plan identity. */
  readonly planId: string
  /** User task the plan belongs to. */
  readonly userTaskId: UserTaskId
  /** Revision this snapshot records. */
  readonly revision: number
  /** Objective at that revision. */
  readonly objective: string
  /** Constraints at that revision. */
  readonly constraints: readonly string[]
  /** Plan-level criteria at that revision. */
  readonly criteria: readonly CriterionRecord[]
  /** Task snapshots at that revision, in plan order. */
  readonly tasks: readonly BatchTaskSnapshot[]
  /** Status at that revision. */
  readonly status: PlanStatus
  /** Why the revision was made. */
  readonly reason: string | null
  /** Stable identity of the real native operation that wrote it. */
  readonly operationKey: OperationKey | null
  /** Hash of the payload that wrote it. */
  readonly payloadHash: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Status of one plan task. */
export type PlanTaskStatus = 'pending' | 'running' | 'implemented' | 'accepted' | 'blocked' | 'cancelled' | 'superseded'

/** One Global Plan task. M5 owns the workflow. */
export interface PlanTaskRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Task identity. */
  readonly planTaskId: PlanTaskId
  /** Plan identity. */
  readonly planId: string
  /** User task attribution. */
  readonly userTaskId: UserTaskId
  /** Title. */
  readonly title: string
  /** Description. */
  readonly description: string
  /** Assignee. */
  readonly assignee: FusionRole | 'undecided'
  /** Dependency ids. */
  readonly dependsOn: readonly PlanTaskId[]
  /** Task criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Task status. */
  readonly status: PlanTaskStatus
  /** Task content revision; progress writes advance it, plan revisions may too. */
  readonly revision: number
  /**
   * Plan revision that produced the current semantic content (title,
   * description, assignee, dependencies and criteria). A semantic edit advances
   * it to that revision; an unrelated edit leaves it untouched. Null on rows
   * written before schema v12 — a null generation can never back a new proof.
   */
  readonly contentRevision?: number | null
  /** Presentation order inside the plan. */
  readonly position: number
  /** Task that superseded this one during a plan revision, when one did. */
  readonly supersededBy: PlanTaskId | null
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Status of one batch. */
export type BatchStatus =
  | 'planned'
  | 'delegating'
  | 'active'
  | 'awaiting-decision'
  | 'interrupted'
  | 'awaiting-review'
  | 'rework'
  | 'accepted'
  | 'abandoned'
  | 'cancelled'

/** Whether a batch came from a formal plan or the bounded lightweight path. */
export type BatchDefinitionKind = 'formal' | 'minimal'

/** One task entry of an immutable plan or delegation snapshot. */
export interface BatchTaskSnapshot {
  /** Task identity at snapshot time. */
  readonly taskId: string
  /** Task title at snapshot time. */
  readonly title: string
  /** Task description at snapshot time. */
  readonly description: string
  /** Assigned role at snapshot time. */
  readonly assignee: FusionRole | 'undecided'
  /** Dependency task ids at snapshot time. */
  readonly dependsOn: readonly string[]
  /** Task criteria at snapshot time. */
  readonly criteria: readonly CriterionRecord[]
}

/** One batch: the control-handoff unit bound to one Sidekick. */
export interface BatchRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Batch identity. */
  readonly batchId: BatchId
  /** User task attribution. */
  readonly userTaskId: UserTaskId
  /** Source plan identity, or null for a lightweight batch. */
  readonly planId: string | null
  /** Plan revision the snapshot was taken from. */
  readonly planRevision: number
  /** Batch objective/constraint revision. */
  readonly revision: number
  /** Objective. */
  readonly objective: string
  /** Constraints. */
  readonly constraints: readonly string[]
  /** Batch exit criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Task ids in this batch. */
  readonly taskIds: readonly PlanTaskId[]
  /** Bound Sidekick Session, once delegated. */
  readonly sidekickSessionId: NativeSessionId | null
  /** Batch status. */
  readonly status: BatchStatus
  /** Whether the batch came from a formal plan or the lightweight path. */
  readonly definitionKind: BatchDefinitionKind
  /** Why the batch was defined or last revised. */
  readonly reason: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** One immutable delegation snapshot of one batch revision. */
export interface BatchRevisionRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Batch identity. */
  readonly batchId: BatchId
  /** User task attribution. */
  readonly userTaskId: UserTaskId
  /** Source plan identity, or null. */
  readonly planId: string | null
  /** Plan revision the snapshot was taken from. */
  readonly planRevision: number
  /** Revision this snapshot records. */
  readonly revision: number
  /** Objective at that revision. */
  readonly objective: string
  /** Constraints at that revision. */
  readonly constraints: readonly string[]
  /** Exit criteria at that revision. */
  readonly criteria: readonly CriterionRecord[]
  /** Assigned task snapshots at that revision. */
  readonly tasks: readonly BatchTaskSnapshot[]
  /** Why the revision was made. */
  readonly reason: string | null
  /** Stable identity of the real native operation that wrote it. */
  readonly operationKey: OperationKey | null
  /** Hash of the payload that wrote it. */
  readonly payloadHash: string | null
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One formal batch–task relation with its immutable task snapshot. */
export interface BatchTaskRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Batch identity. */
  readonly batchId: BatchId
  /** Task identity. */
  readonly planTaskId: PlanTaskId
  /** Presentation order inside the batch. */
  readonly position: number
  /** Task definition frozen at delegation time. */
  readonly snapshot: BatchTaskSnapshot
}

/** One recorded task-progress transition. */
export interface TaskProgressRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Stable identity of the real native operation that wrote it. */
  readonly operationKey: OperationKey
  /** Plan the task belongs to. */
  readonly planId: string
  /** Task whose status changed. */
  readonly planTaskId: PlanTaskId
  /** Batch the caller worked in, when known. */
  readonly batchId: BatchId | null
  /** Status before the transition. */
  readonly fromStatus: PlanTaskStatus
  /** Status after the transition. */
  readonly toStatus: PlanTaskStatus
  /** Native Session that reported the progress. */
  readonly actorSessionId: NativeSessionId
  /** Trusted role of that Session. */
  readonly actorRole: FusionRole
  /** Short factual note. */
  readonly note: string | null
  /** Scope-bound raw evidence references. */
  readonly evidenceRefs: readonly string[]
  /**
   * Task content revision the transition produced, so replaying the operation
   * returns its original result instead of the current task head. Null on rows
   * written before the field existed.
   */
  readonly taskRevision: number | null
  /**
   * Content generation this transition observed. An `implemented` row counts
   * as proof only when it names the task's current generation; null on rows
   * written before schema v12 grants no positive inference.
   */
  readonly contentRevision?: number | null
  /** Batch revision the caller declared, when it declared one. */
  readonly batchRevision: number | null
  /** Hash of the payload that wrote it. */
  readonly payloadHash: string
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One immutable audit event of a collaboration domain. */
export interface AuditEventRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Monotonic per-domain sequence. */
  readonly seq: number
  /** Event type (`collaboration.created`, `handoff.committed`, ...). */
  readonly eventType: string
  /** Native Session that caused the event, when one did. */
  readonly actorSessionId: NativeSessionId | null
  /** Related handoff, when one is involved. */
  readonly handoffId: HandoffId | null
  /** Structured detail. */
  readonly detail: unknown
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Latest durable execution authority of one domain, as resolved by the host. */
export interface ExecutionAuthority {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Session currently allowed to execute business tools, or null. */
  readonly ownerSessionId: NativeSessionId | null
  /** Execution generation. */
  readonly epoch: number
  /** Current phase. */
  readonly phase: ExecutionPhase
  /** Whether the permanent Stop latch is set. */
  readonly stopRequested: boolean
  /** Aggregate version the projection was read at. */
  readonly stateVersion: number
}
/** One indexed real native tool call occurrence of one collaboration domain. */
export interface ToolEvidenceRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Stable evidence identity derived from the real call occurrence. */
  readonly evidenceId: string
  /** Native Session that issued the call. */
  readonly nativeSessionId: NativeSessionId
  /** Native call identity inside that Session; never assumed globally unique. */
  readonly nativeCallId: string
  /** Root call identity of the execution tree. */
  readonly rootCallId: string | null
  /** Parent call identity of a nested PTC call. */
  readonly parentCallId: string | null
  /** Opaque nested call identity of a PTC call. */
  readonly subCallId: string | null
  /** Session sequence of the call event. */
  readonly callEventSeq: number | null
  /** Session sequence of the result event. */
  readonly resultEventSeq: number | null
  /** First observed event sequence; part of the occurrence identity. */
  readonly occurrenceSeq: number
  /** Native tool name. */
  readonly toolName: string
  /** Work or control classification. */
  readonly category: EvidenceCategory
  /** Raw arguments JSON. */
  readonly argumentsJson: string | null
  /** Raw result JSON. */
  readonly resultJson: string | null
  /** Native failure text. */
  readonly errorText: string | null
  /** Business result status. */
  readonly resultStatus: EvidenceResultStatus
  /** Completeness of the retained payloads. */
  readonly completeness: EvidenceCompleteness
  /** Content hash of the retained payloads. */
  readonly contentHash: string | null
  /** UTF-8 byte length of the retained payloads. */
  readonly bytes: number
  /** Role of the issuing Session, when trustworthy. */
  readonly sourceRole: FusionRole | null
  /** User task attribution, when trustworthy. */
  readonly userTaskId: UserTaskId | null
  /** Batch attribution, when trustworthy. */
  readonly batchId: BatchId | null
  /** Activation attribution, when trustworthy. */
  readonly activationId: ActivationId | null
  /** Whether the historical attribution could be recovered. */
  readonly originKnown: boolean
  /**
   * Whether the result was causally paired to its exact call inside the same
   * native Turn and the row carries the call's own proven attribution. False
   * on every row written before this proof existed — legacy rows are never
   * backfilled. Optional only for compatibility with fixtures and the public
   * type; absence reads as unproven.
   */
  readonly causalVerified?: boolean
  /**
   * Plan revision of the owning user task observable when the *call* was
   * recorded, or null when the call had no plan attribution. Ownership and
   * timing always follow the original call; a late result never rewrites it.
   * Optional only for compatibility with fixtures and the public type.
   */
  readonly observedPlanRevision?: number | null
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Durable deterministic initialization snapshot of one activation. */
export interface ActivationContextRecord {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Snapshot identity. */
  readonly contextId: string
  /** Activation initialized by this snapshot. */
  readonly activationId: ActivationId
  /** Strategy the caller requested. */
  readonly requestedStrategy: ActivationStrategy
  /** Strategy that actually takes effect. */
  readonly effectiveStrategy: ActivationStrategy
  /** Why the effective strategy differs from the requested one. */
  readonly fallbackReason: string | null
  /** Continuation injected, when any. */
  readonly continuationId: ContinuationId | null
  /** Version of that continuation. */
  readonly continuationVersion: number | null
  /** Repair supplements assembled, oldest first. */
  readonly repairIds: readonly string[]
  /** Hash over the exact assembled material. */
  readonly contentHash: string
  /** Serialized budget accounting of the material. */
  readonly budgetJson: string
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Lifecycle of one plugin-private large object. */
export type ArtifactState = 'stored' | 'missing' | 'corrupt'

/** One content-addressed large object of one collaboration domain. */
export interface ArtifactRecord {
  /** Owning domain; content addressing is not an access grant. */
  readonly leadSessionId: LeadSessionId
  /** Artifact identity. */
  readonly artifactId: string
  /** SHA-256 of the exact stored bytes. */
  readonly contentHash: string
  /** Byte length of the stored object. */
  readonly bytes: number
  /** Path relative to the domain's artifact directory. */
  readonly relativePath: string
  /** IANA media type when known. */
  readonly mediaType: string | null
  /** Current integrity state. */
  readonly state: ArtifactState
  /** UTC ISO creation time. */
  readonly createdAt: string
}
