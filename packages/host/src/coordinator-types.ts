/** Number of handoffs the client projection presents (shared with the store tail read). */
export const RECENT_HANDOFF_LIMIT = 20

/**
 * Application-level types of the durable collaboration coordinator.
 *
 * These types describe commands the host hands to the domain core, native
 * effects the core asks the host to execute outside a transaction, and the
 * snapshots used by tests and the client projection. Native handles (Agents,
 * AbortControllers, promises, approval callbacks) never appear here.
 *
 * @module @dsh-fusion-preset/host/coordinator-types
 */

import type {
  ApprovalRequestMetadata,
  RuntimeFaultClass,
  RuntimeInterventionRecord,
  AcceptanceRecord,
  ActivationId,
  ActivationIntentRecord,
  ActivationStrategy,
  AuditEventRecord,
  BatchDefineInput,
  BatchDefineOutput,
  BatchId,
  BatchRecord,
  BatchRevisionRecord,
  BatchTaskRecord,
  CollaborationRecord,
  CollabBatchAbandonInput,
  CollabBatchAcceptInput,
  CollabCommunicateInput,
  CollabGlobalAcceptInput,
  CollabGlobalAcceptOutput,
  CollabHandoffInput,
  CollabLeadTaskAcceptInput,
  CommunicationRecord,
  ContextSection,
  ContinuationRecord,
  EffectId,
  EffectRecord,
  EffectType,
  ExecutionAuthority,
  FusionHandoffKind,
  FusionRole,
  FusionRoutingConfig,
  GlobalPlanRecord,
  RecoveryCaseRecord,
  UserTaskRecord,
  HandoffId,
  HandoffRecord,
  LeadSessionId,
  ModelRoute,
  NativeSessionId,
  OperationKey,
  PlanGetInput,
  PlanGetOutput,
  PlanRevisionRecord,
  PlanSetInput,
  PlanSetOutput,
  PlanTaskRecord,
  RoleBindingRecord,
  TaskProgressInput,
  TaskProgressRecord,
  UserTaskId,
} from '@dsh-fusion-preset/contracts'
import type { ArtifactStore } from './infrastructure/artifacts/artifact-store.ts'
import type { FusionStore } from './infrastructure/persistence/sqlite/fusion-store.ts'

/** Minimal logger the coordinator and database use. */
export interface FusionLogger {
  /** Record a recoverable problem. */
  warn(message: string): void
  /** Record an informational lifecycle fact. */
  info(message: string): void
  /** Record a failure that blocks durable collaboration. */
  error(message: string): void
}

/** A host-resolved actor: role, scope and generation come from the host, never the model. */
export interface TrustedActor {
  /** Collaboration domain. */
  readonly leadSessionId: LeadSessionId
  /** Native Session performing the command. */
  readonly sessionId: NativeSessionId
  /** Role the mounted preset composes. */
  readonly role: FusionRole
  /** Execution generation observed when the command was accepted. */
  readonly epoch: number
}

/** The trusted identity of one real native tool invocation. */
export interface HandoffOperationContext {
  /** Stable operation key derived from the native call occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the model-supplied payload. */
  readonly payloadHash: string
  /** Root model-requested call owning the execution tree. */
  readonly rootCallId: string
  /** Native call identity of this invocation. */
  readonly callId: string
}

/** One communication-pool command. */
export interface CommunicateRequest {
  /** Trusted actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: CollabCommunicateInput
  /** Operation identity. */
  readonly operationKey: OperationKey
}

/** One model-autonomous handoff command. */
export interface PrepareHandoffRequest {
  /** Trusted actor. */
  readonly actor: TrustedActor
  /** Validated handoff arguments. */
  readonly input: CollabHandoffInput
  /** Operation identity. */
  readonly context: HandoffOperationContext
  /** Route a fresh Sidekick activation must run under. */
  readonly route: ModelRoute
}

/** The native dispatch of one accepted handoff. */
export type ActivationPlan = ActivationStartPlan | ResumeActivationPlan

/** The activation a delegation or return accepted. */
/** The deterministic initialization material one activation must run under. */
export interface ActivationContextPlan {
  /** Durable snapshot identity. */
  readonly contextId: string
  /** Hash of the exact assembled material; a mismatch refuses the start. */
  readonly contentHash: string
  /** Sections to register into the child Session's system prompt, in render order. */
  readonly sections: readonly ContextSection[]
}

export interface ActivationAcceptance {
  /** Activation identity. */
  readonly activationId: ActivationId
  /** Reserved native Session id. */
  readonly sessionId: NativeSessionId
  /** Context strategy. */
  readonly strategy: ActivationStrategy
  /** Model route. */
  readonly route: ModelRoute
  /** User task attribution. */
  readonly userTaskId: UserTaskId | null
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Continuation material injected into the child system prompt. */
  readonly continuation: string | null
}

/** The model-facing acceptance of one handoff. */
export interface HandoffAcceptance {
  /** Durable handoff identity. */
  readonly handoffId: HandoffId
  /** Accepted kind. */
  readonly kind: FusionHandoffKind
  /** A rejected handoff never transfers control. */
  readonly accepted: true
  /** Activation prepared by the handoff. */
  readonly activation: ActivationAcceptance | null
  /** Batch attribution, when the handoff belongs to one. */
  readonly batchId: BatchId | null
  /** Session the handoff addresses, when it addresses one. */
  readonly targetSessionId: NativeSessionId | null
}

/** The native start effect one committed first activation requires. */
export interface ActivationStartPlan {
  /** Discriminant: this plan starts a fresh or continuation-seeded child. */
  readonly kind: 'start'
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Activation to start. */
  readonly activationId: ActivationId
  /** Committed handoff. */
  readonly handoffId: HandoffId
  /** Journaled effect that must be confirmed with the native receipt. */
  readonly effectId: EffectId
  /** Execution generation the start is valid under. */
  readonly expectedEpoch: number
  /** Reserved native Session id. */
  readonly sessionId: NativeSessionId
  /** Source Session that delegated. */
  readonly sourceSessionId: NativeSessionId
  /** Route the child must run under. */
  readonly route: ModelRoute
  /** Continuation material to inject, when any. */
  readonly continuation: string | null
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Context strategy. */
  readonly strategy: ActivationStrategy
  /** The delegation message the Sidekick must execute. */
  readonly objective: string
  /** Deterministic batch contract of the delegation snapshot, when the batch has one. */
  readonly batchBrief: string | null
  /** Selected same-domain communication records rendered for the target. */
  readonly materials: readonly string[]
  /** Deterministic initialization material frozen by the handoff. */
  readonly context: ActivationContextPlan
}

/** The native resume effect one committed same-batch handoff requires. */
export interface ResumeActivationPlan {
  /** Discriminant: this plan resumes an existing Sidekick Session. */
  readonly kind: 'resume'
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Activation to resume. */
  readonly activationId: ActivationId
  /** Committed handoff. */
  readonly handoffId: HandoffId
  /** Journaled effect that must be confirmed with the native receipt. */
  readonly effectId: EffectId
  /** Execution generation the resume is valid under. */
  readonly expectedEpoch: number
  /** Existing Sidekick native Session. */
  readonly sessionId: NativeSessionId
  /** Sidekick preset the resumed Agent must mount, when the deployment has one. */
  readonly preset: string | null
  /** Route snapshot the resumed Agent keeps. */
  readonly route: ModelRoute
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Handoff kind that requested the resume. */
  readonly handoffKind: 'return_to_batch' | 'rework'
  /** The Lead instruction the Sidekick receives. */
  readonly instruction: string
  /** Selected same-domain communication records rendered for the target. */
  readonly materials: readonly string[]
}

/** The native delivery effect one settled report requires. */
export interface ReportDeliveryPlan {
  /** Discriminant: this plan delivers a Sidekick report to the Lead. */
  readonly kind: 'deliver-report'
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Journaled effect that must be confirmed with the native receipt. */
  readonly effectId: EffectId
  /** Report handoff. */
  readonly handoffId: HandoffId
  /** Activation that settled. */
  readonly activationId: ActivationId
  /** Execution generation the delivery is valid under. */
  readonly expectedEpoch: number
  /** Report kind. A forced report is an objective runtime fallback, never an acceptance. */
  readonly reportKind: 'escalate' | 'complete' | 'forced'
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Durable text delivered to the Lead. */
  readonly text: string
}

/** What a safety boundary requires next. */
export type BoundaryOutcome =
  | { readonly kind: 'none'; readonly reason: string }
  | { readonly kind: 'start-activation'; readonly plan: ActivationStartPlan }
  | { readonly kind: 'resume-activation'; readonly plan: ResumeActivationPlan }

/** What an activation settlement requires next. */
export type SettlementOutcome =
  | { readonly kind: 'none'; readonly reason: string }
  | { readonly kind: 'deliver-report'; readonly plan: ReportDeliveryPlan }

/** One live activation the host must cancel on Stop. */
export interface StoppedActivation {
  /** Activation identity. */
  readonly activationId: ActivationId
  /** Native Session that must be cancelled. */
  readonly sessionId: NativeSessionId
}

/** Scope of one direct-Sidekick-input refusal. */
export type SidekickInputRefusalScope =
  /** The addressed Session owned the current generation; the domain was withdrawn. */
  | 'domain-withdrawal'
  /** Only the addressed (non-current) Session was quarantined; current work kept. */
  | 'session-quarantine'
  /** The Session was already retired; nothing was written. */
  | 'refused'

/** Result of refusing a direct user message delivered to a Sidekick Session. */
export interface SidekickInputRefusal {
  /** Native activations the caller must cancel, when any are still live. */
  readonly liveActivations: readonly StoppedActivation[]
  /** How far the refusal reached. */
  readonly scope: SidekickInputRefusalScope
}

/** Result of one Stop command. */
export interface StopOutcome {
  /** Whether the durable Stop latch committed. */
  readonly persisted: boolean
  /** Whether the domain was already stopped. */
  readonly alreadyStopped: boolean
  /** Authority after the write. */
  readonly authority: ExecutionAuthority | null
  /** Activations the host must cancel natively. */
  readonly liveActivations: readonly StoppedActivation[]
  /** Why the durable latch could not be written, when it could not. */
  readonly failure: string | null
}

/** Objective facts the runtime observed before a forced handoff. */
export interface ForcedFallbackFacts {
  /** Classified fault of the abnormal end. */
  readonly fault: RuntimeFaultClass
  /** Stable signature of the native error, when one was observed. */
  readonly errorSignature: string
  /** Bounded evidence references of the activation, for retrieval. */
  readonly evidenceRefs: readonly string[]
}

/** Evaluation of one Session's business execution authority. */
export interface ExecutionDecision {
  /** Whether business tools may execute. */
  readonly allowed: boolean
  /** Stable refusal code when not allowed. */
  readonly code?: 'NOT_AUTHORIZED' | 'INVALID_STATE' | 'STOPPED' | 'UNCERTAIN_EFFECT'
  /** Human-readable refusal. */
  readonly reason?: string
}

/** One freshly created child Session's identity claim. */
export interface SidekickClaimRequest {
  /** Child Session id. */
  readonly sessionId: NativeSessionId
  /** Session header preset, when the composition records one. */
  readonly sessionPreset: string | undefined
  /** Session header parent Session, when recorded. */
  readonly parentSessionId: string | undefined
  /** Preset this deployment mounts for Sidekicks, or null in a presetless test composition. */
  readonly expectedPreset: string | null
  /** Why the Agent was created: a first activation or a same-batch resume. */
  readonly source: 'startup' | 'resume' | 'clear' | 'compact'
}

/** A verified Sidekick binding. */
export interface SidekickClaim {
  /** Role binding of the child. */
  readonly binding: RoleBindingRecord
  /** Current activation intent of the child. */
  readonly activation: ActivationIntentRecord
  /** Continuation material of the activation, when any. */
  readonly continuation: string | null
  /** Deterministic initialization material of the activation. */
  readonly context: ActivationContextPlan
  /** Whether this claim resumed an existing binding instead of binding a new Session. */
  readonly resumed: boolean
}

/** One Lead Session observation reported by `agent/created`. */
export interface LeadSessionObservation {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Native Session that was created or resumed. */
  readonly sessionId: NativeSessionId
  /** Session header preset. */
  readonly preset: string | undefined
  /** Header parent Session, when this Session is a child of another. */
  readonly parentSessionId: string | undefined
  /** Native creation source. */
  readonly source: 'startup' | 'resume' | 'clear' | 'compact'
  /** Effective route of the live Agent, when the host resolved one. */
  readonly route: ModelRoute | undefined
}

/** One batch decision outcome the Lead requested. */
export interface BatchDecisionOutcome {
  /** Batch the decision applied to. */
  readonly batchId: BatchId
  /** Resulting status. */
  readonly status: 'accepted' | 'abandoned' | 'awaiting-review'
  /** Recorded acceptance identity, when the call recorded a conclusion. */
  readonly acceptanceId?: string
  /** Recorded verdict, when the call recorded a conclusion. */
  readonly verdict?: 'pass' | 'fail'
  /** Criteria that failed or stayed unverified. */
  readonly failedCriteria?: readonly string[]
  /** Criteria that stayed unverified. */
  readonly unverifiedCriteria?: readonly string[]
}

/** One global acceptance outcome. */
export interface GlobalAcceptanceOutcome {
  /** User task judged. */
  readonly userTaskId: UserTaskId
  /** Resulting user-task status. */
  readonly status: 'accepted' | 'active' | 'awaiting-acceptance'
  /** Durable acceptance identity. */
  readonly acceptanceId: string
  /** Recorded verdict. */
  readonly verdict: 'pass' | 'fail'
  /** Criteria that failed. */
  readonly failedCriteria: readonly string[]
  /** Criteria that stayed unverified. */
  readonly unverifiedCriteria: readonly string[]
}

/** Result of one plan create/revise command. */
export type PlanSetOutcome = PlanSetOutput
/** Result of one batch definition command. */
export type BatchDefineOutcome = BatchDefineOutput
/** Result of one plan read. */
export type PlanGetOutcome = PlanGetOutput
/** Result of one global acceptance command. */
export type GlobalAcceptOutcome = CollabGlobalAcceptOutput

/** The user-task completion outcome. */
export interface UserTaskCompletion {
  /** Completed task. */
  readonly userTaskId: UserTaskId
  /** Resulting status. */
  readonly status: 'accepted'
}

/** Read-only snapshot of one domain for tests and the projection. */
export interface DomainSnapshot {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Aggregate, when the domain exists. */
  readonly collaboration: CollaborationRecord | null
  /** Role bindings. */
  readonly bindings: readonly RoleBindingRecord[]
  /** User tasks. */
  readonly userTasks: readonly import('@dsh-fusion-preset/contracts').UserTaskRecord[]
  /** Batches. */
  readonly batches: readonly BatchRecord[]
  /** Activation intents. */
  readonly activations: readonly ActivationIntentRecord[]
  /** Handoff intents. */
  readonly handoffs: readonly HandoffRecord[]
  /** Effect journal entries. */
  readonly effects: readonly EffectRecord[]
  /** Communication records. */
  readonly communications: readonly CommunicationRecord[]
  /** Continuation snapshots. */
  readonly continuations: readonly ContinuationRecord[]
  /** Indexed raw tool evidence. */
  readonly toolEvidence: readonly import('@dsh-fusion-preset/contracts').ToolEvidenceRecord[]
  /** Lead repair supplements. */
  readonly repairSupplements: readonly import('@dsh-fusion-preset/contracts').RepairSupplementRecord[]
  /** Global plans. */
  readonly plans: readonly GlobalPlanRecord[]
  /** Plan tasks. */
  readonly planTasks: readonly PlanTaskRecord[]
  /** Immutable plan revision snapshots. */
  readonly planRevisions: readonly PlanRevisionRecord[]
  /** Immutable batch delegation snapshots. */
  readonly batchRevisions: readonly BatchRevisionRecord[]
  /** Formal batch–task relations. */
  readonly batchTasks: readonly BatchTaskRecord[]
  /** Acceptance conclusions. */
  readonly acceptances: readonly AcceptanceRecord[]
  /** Recorded task-progress transitions. */
  readonly taskProgress: readonly TaskProgressRecord[]
  /** Open recovery cases that still need the user's confirmation. */
  readonly recoveryCases: readonly import('@dsh-fusion-preset/contracts').RecoveryCaseRecord[]
  /** Recorded user corrections of this domain. */
  readonly steering: readonly import('@dsh-fusion-preset/contracts').SteeringRecord[]
  /** Recorded control commands of this domain. */
  readonly controlCommands: readonly import('@dsh-fusion-preset/contracts').ControlCommandRecord[]
  /** Recorded runtime observations and interventions of this domain. */
  readonly interventions: readonly RuntimeInterventionRecord[]
  /** Audit events. */
  readonly audit: readonly AuditEventRecord[]
}

/**
 * The narrow read model the high-frequency client projection consumes.
 *
 * This is deliberately not a {@link DomainSnapshot}: it carries only the rows a
 * projection publication actually reads, so cold history (audit, communication
 * pool, raw tool evidence, effect/control journals) never enters the hot path.
 * Every field is a durable row read directly from SQLite; the full snapshot
 * remains the diagnostic, recovery and audit surface.
 */
export interface ProjectionFacts {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Aggregate, when the domain exists. */
  readonly collaboration: CollaborationRecord | null
  /** Role bindings in creation order. */
  readonly bindings: readonly RoleBindingRecord[]
  /** The batch the collaboration aggregate currently names, when it exists. */
  readonly activeBatch?: BatchRecord
  /** The newest durable user task, when one exists. */
  readonly latestUserTask?: UserTaskRecord
  /** The newest durable plan, when one exists. */
  readonly latestPlan?: GlobalPlanRecord
  /**
   * The Activation of the Sidekick the projection will present.
   *
   * Resolved with the same bound-Sidekick rule the projection uses: the active
   * batch's Sidekick, else the newest live Sidekick binding.
   */
  readonly boundActivation?: ActivationIntentRecord
  /** The newest 20 handoffs in durable presentation order. */
  readonly recentHandoffs: readonly HandoffRecord[]
  /** The oldest open/awaiting-user recovery case, when one exists. */
  readonly openRecoveryCase?: RecoveryCaseRecord
}

/** One effect the coordinator must execute natively. */
export interface PendingEffect {
  /** Effect journal entry. */
  readonly effectId: EffectId
  /** Effect kind. */
  readonly effectType: EffectType
}

/** Options of the durable coordinator. */
export interface FusionCoordinatorOptions {
  /** Opened scoped repository. */
  readonly store: FusionStore
  /** Clock override for tests. */
  readonly now?: () => Date
  /** Logger. */
  readonly logger?: FusionLogger
  /** Reserved Sidekick Session id generator override for tests. */
  readonly nextSessionId?: () => string
  /** Entity id generator override for tests. */
  readonly generateId?: (prefix: string) => string
  /** Declared model routing of the two roles. */
  readonly routing?: FusionRoutingConfig
  /** Sidekick preset the host mounts for a fresh or resumed child. */
  readonly sidekickPreset?: string | null
  /**
   * Lifetime of a published continuation in milliseconds.
   *
   * `null` (the default) means the material does not expire on its own; the
   * deployment opts in explicitly, and expiry is always judged against the
   * trusted host clock rather than a model-reported time.
   */
  readonly continuationTtlMs?: number | null
  /** Resolve the private artifact root of one domain; required for user-authorized cleanup. */
  readonly artifactRootOf?: (leadSessionId: LeadSessionId) => string
  /** Artifact-store factory used by production composition and deterministic cleanup fault injection tests. */
  readonly artifactStoreOf?: (leadSessionId: LeadSessionId, root: string) => ArtifactStore
}

/** Inputs of the Lead-only batch acceptance command. */
export interface AcceptBatchRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: CollabBatchAcceptInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of the Lead-only global acceptance command. */
export interface GlobalAcceptRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: CollabGlobalAcceptInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of the Lead-only independent task acceptance command. */
export interface LeadTaskAcceptRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: CollabLeadTaskAcceptInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of one Global Plan read. */
export interface PlanGetRequest {
  /** Trusted caller. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: PlanGetInput
}

/** Inputs of one Global Plan create/revise command. */
export interface PlanSetRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: PlanSetInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of one batch definition command. */
export interface BatchDefineRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: BatchDefineInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of one task-progress command. */
export interface TaskProgressRequest {
  /** Trusted actor of either role. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: TaskProgressInput
  /** Stable identity of the real native operation occurrence. */
  readonly operationKey: OperationKey
  /** Hash of the complete model-supplied payload. */
  readonly payloadHash: string
}

/** Inputs of the Lead-only batch abandonment command. */
export interface AbandonBatchRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Validated tool arguments. */
  readonly input: CollabBatchAbandonInput
}

/** Inputs of the Lead-only user-task completion command. */
export interface CompleteUserTaskRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Short delivery summary. */
  readonly summary: string
}

/** One trusted user input observed on the Lead Session. */
export interface UserInputObservation {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Lead Session that received the input. */
  readonly sessionId: NativeSessionId
  /** Short objective recorded from the input. */
  readonly text: string
  /** Exact native user/message identity; mandatory for post-Stop admission. */
  readonly nativeMessageId?: string | undefined
  /**
   * Every still-pending proven user occurrence at one trusted new user send,
   * in native claim order and including {@link nativeMessageId}.
   *
   * The Host proves each identity from the native prompt request id; the
   * coordinator admits the whole ordered list in one durable transaction so a
   * newer user send can re-authorise the older queued occurrences instead of
   * leaving them unauthorised at the FIFO head.
   */
  readonly pendingNativeMessageIds?: readonly string[] | undefined
}

/** Lead task selection committed after one admitted native user occurrence. */
export interface TaskSelectRequest {
  /** Trusted current Lead actor. */
  readonly actor: TrustedActor
  /** Native tool operation identity used for idempotent replay. */
  readonly operationKey: OperationKey
  /** Hash of the model-supplied selection. */
  readonly payloadHash: string
  /** Root model-requested call owning the invocation. */
  readonly rootCallId: string
  /** Native call identity of this invocation. */
  readonly callId: string
  /** Continue the retained task or create a new task. */
  readonly input: import('@dsh-fusion-preset/contracts').CollabTaskSelectInput
}

/** Task-decision facts reconstructed from the audit journal. */
export type TaskDecision =
  | { readonly status: 'stopped'; readonly stoppedEpoch: number | null }
  | { readonly status: 'invalid'; readonly stoppedEpoch: number | null; readonly reason: string }
  | { readonly status: 'awaiting'; readonly stoppedEpoch: number; readonly admissionId: string; readonly nativeMessageIds: readonly string[]; readonly requestTurn: number | null }
  | { readonly status: 'selected'; readonly stoppedEpoch: number; readonly admissionId: string; readonly nativeMessageIds: readonly string[]; readonly requestTurn: number; readonly userTaskId: UserTaskId; readonly epoch: number }

/** Identity of one trusted user control command. */
export interface ControlCommandRequest {
  /** Host-assigned command identity used as the domain idempotency key. */
  readonly commandId: string
  /** Hash of the complete user request. */
  readonly payloadHash: string
}

/** Outcome of one Pause request. */
export interface PauseOutcome {
  /** Whether the durable Pause latch committed. */
  readonly persisted: boolean
  /** Whether the domain was already paused. */
  readonly alreadyPaused: boolean
  /** Whether the request was refused because the domain is stopped. */
  readonly stopped: boolean
  /** Authority after the write. */
  readonly authority: ExecutionAuthority | null
  /** Activations the host must cancel natively. */
  readonly liveActivations: readonly StoppedActivation[]
  /** Why the durable latch could not be written, when it could not. */
  readonly failure: string | null
}

/** Native Lead wake-up one accepted Resume must deliver. */
export interface ResumeDeliveryPlan {
  /** Discriminant: this plan delivers trusted resume control state to the Lead. */
  readonly kind: 'deliver-resume'
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Journaled interrupt effect that must be confirmed with the native receipt. */
  readonly effectId: EffectId
  /** Trusted interrupt handoff. */
  readonly handoffId: HandoffId
  /** Execution generation the delivery is valid under. */
  readonly expectedEpoch: number
  /** Batch attribution. */
  readonly batchId: BatchId | null
  /** Durable control text delivered to the Lead. */
  readonly text: string
}

/** Outcome of one Resume request. */
export interface ResumeOutcome {
  /** Whether the domain returned to an active phase. */
  readonly resumed: boolean
  /** Whether the request replayed an already applied command. */
  readonly replayed: boolean
  /** Whether the domain is stopped and can never resume this way. */
  readonly stopped: boolean
  /** Authority after the write. */
  readonly authority: ExecutionAuthority | null
  /** Why the request was refused. */
  readonly reason: string | null
  /** Journaled Lead wake-up the host must deliver after the latch write. */
  readonly delivery?: ResumeDeliveryPlan
}

/** Outcome of one steering correction. */
export interface SteeringOutcome {
  /** Steering identity. */
  readonly steeringId: string
  /** User task the correction belongs to. */
  readonly userTaskId: UserTaskId
  /** Order of the correction inside the task. */
  readonly ordinal: number
  /** Execution generation the correction invalidated. */
  readonly previousEpoch: number
  /** Execution generation the correction established. */
  readonly epoch: number
  /** Native activations the host must cancel. */
  readonly liveActivations: readonly StoppedActivation[]
  /** Whether a new user task was opened instead (a non-steering input). */
  readonly openedTask: boolean
}

/** One request to settle a held approval with a user decision. */
export interface ApprovalDecisionRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Approval identity shown to the user. */
  readonly approvalId: string
  /** Opaque token binding the occurrence, operation and generation the user observed. */
  readonly observationToken: string
  /** Native approval occurrence identity the user was looking at. */
  readonly nativeRequestId: string
  /** Decision the user made. */
  readonly decision: 'allow-once' | 'deny'
  /** Approval state the user was looking at. */
  readonly expectedState: ApprovalRequestMetadata['state']
  /** Execution generation the user was looking at. */
  readonly expectedEpoch: number
  /** Command identity of the user action. */
  readonly command: ControlCommandRequest
  /** Optional note retained for audit. */
  readonly note?: string
}

/**
 * Native settlement outcome of one approval request, as reported by the
 * approval service's own `approval/decided` audit event.
 */
export type NativeApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

/** Outcome of registering one native approval occurrence. */
export interface ApprovalRegistrationOutcome {
  /** Whether the request may now create the one resolvable hold. */
  readonly registered: boolean
  /**
   * `created` is a new occurrence; `duplicate`/`terminal` are the same
   * occurrence that already has (or had) a hold; `conflict` is a different
   * request reusing the occurrence identity; `foreign` is another domain.
   */
  readonly status: 'created' | 'duplicate' | 'terminal' | 'conflict' | 'foreign'
  /** Bounded explanation retained in diagnostics. */
  readonly reason: string | null
}

/** One approval decision prepared for native settlement. */
export interface ApprovalDecisionOutcome {
  /** Whether the in-process hold exists and may be settled now. */
  readonly settle: boolean
  /** Whether this call replayed an already decided approval. */
  readonly replayed: boolean
  /** Durable state after the decision transaction. */
  readonly state: ApprovalRequestMetadata['state']
  /** Why the decision was refused, when it was. */
  readonly reason: string | null
}

/** One request to confirm an open recovery case. */
export interface RecoveryConfirmationRequest {
  /** Trusted Lead actor. */
  readonly actor: TrustedActor
  /** Recovery case identity. */
  readonly caseId: string
  /** Aggregate version the user was looking at. */
  readonly expectedStateVersion: number
  /** Command identity of the user action. */
  readonly command: ControlCommandRequest
  /** What the user confirmed, bounded. */
  readonly note: string
}

/** Outcome of one recovery confirmation. */
export interface RecoveryConfirmationOutcome {
  /** Whether the case moved to confirmed. */
  readonly confirmed: boolean
  /** Whether this call replayed an already confirmed case. */
  readonly replayed: boolean
  /** Why the confirmation was refused, when it was. */
  readonly reason: string | null
}

/** One observed Runtime fault candidate. */
export interface RuntimeObservationRequest {
  /** Domain the observation belongs to. */
  readonly leadSessionId: LeadSessionId
  /** Fault class the classifier decided. */
  readonly fault: RuntimeFaultClass
  /** Scope key of the detection state (batch, activation generation). */
  readonly scopeKey: string
  /** Bounded objective trigger facts. */
  readonly trigger: Record<string, unknown>
  /** Action the coordinator decided to take, when it acts. */
  readonly action: RuntimeInterventionRecord['action']
}
