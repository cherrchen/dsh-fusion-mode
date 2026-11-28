/**
 * Application-level types of the durable collaboration coordinator.
 *
 * These types describe commands the host hands to the domain core, native
 * effects the core asks the host to execute outside a transaction, and the
 * snapshots used by tests and the client projection. Native handles (Agents,
 * AbortControllers, promises, approval callbacks) never appear here.
 *
 * @module @dsh-fusion-mode/host/coordinator-types
 */

import type {
  ActivationId,
  ActivationIntentRecord,
  AuditEventRecord,
  BatchId,
  CollaborationRecord,
  CollabCommunicateInput,
  CollabHandoffInput,
  CollabHandoffKind,
  CommunicationRecord,
  ContinuationRecord,
  EffectId,
  EffectRecord,
  ExecutionAuthority,
  FusionActivationStrategy,
  FusionRole,
  HandoffId,
  HandoffRecord,
  LeadSessionId,
  ModelRoute,
  NativeSessionId,
  OperationKey,
  RoleBindingRecord,
  UserTaskId,
} from '@dsh-fusion-mode/contracts'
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

/** One Lead delegation command. */
export interface PrepareDelegateRequest {
  /** Trusted actor. */
  readonly actor: TrustedActor
  /** Validated handoff arguments. */
  readonly input: CollabHandoffInput
  /** Route the child must run under. */
  readonly route: ModelRoute
  /** Context strategy. */
  readonly strategy: FusionActivationStrategy
  /** Operation identity. */
  readonly context: HandoffOperationContext
}

/** One Sidekick completion command. */
export interface PrepareCompleteRequest {
  /** Trusted actor. */
  readonly actor: TrustedActor
  /** Validated handoff arguments. */
  readonly input: CollabHandoffInput
  /** Operation identity. */
  readonly context: HandoffOperationContext
}

/** The activation a delegation accepted. */
export interface ActivationAcceptance {
  /** Activation identity. */
  readonly activationId: ActivationId
  /** Reserved native Session id. */
  readonly sessionId: NativeSessionId
  /** Context strategy. */
  readonly strategy: FusionActivationStrategy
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
  readonly kind: CollabHandoffKind
  /** A rejected handoff never transfers control. */
  readonly accepted: true
  /** Activation prepared by a delegation. */
  readonly activation: ActivationAcceptance | null
}

/** The native start effect one committed delegation requires. */
export interface ActivationStartPlan {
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
}

/** The native delivery effect one settled activation requires. */
export interface CompletionDeliveryPlan {
  /** Owning domain. */
  readonly leadSessionId: LeadSessionId
  /** Journaled effect that must be confirmed with the native receipt. */
  readonly effectId: EffectId
  /** Completion handoff, when the Sidekick produced one. */
  readonly handoffId: HandoffId | null
  /** Activation that settled. */
  readonly activationId: ActivationId
  /** Execution generation the delivery is valid under. */
  readonly expectedEpoch: number
  /** Report text to deliver to the Lead. */
  readonly text: string
}

/** What a safety boundary requires next. */
export type BoundaryOutcome =
  | { readonly kind: 'none'; readonly reason: string }
  | { readonly kind: 'start-activation'; readonly plan: ActivationStartPlan }

/** What an activation settlement requires next. */
export type SettlementOutcome =
  | { readonly kind: 'none'; readonly reason: string }
  | { readonly kind: 'deliver-completion'; readonly plan: CompletionDeliveryPlan }

/** One live activation the host must cancel on Stop. */
export interface StoppedActivation {
  /** Activation identity. */
  readonly activationId: ActivationId
  /** Native Session that must be cancelled. */
  readonly sessionId: NativeSessionId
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
}

/** A verified Sidekick binding. */
export interface SidekickClaim {
  /** Role binding of the child. */
  readonly binding: RoleBindingRecord
  /** Activation intent of the child. */
  readonly activation: ActivationIntentRecord
  /** Continuation material of the activation, when any. */
  readonly continuation: string | null
}

/** Read-only snapshot of one domain for tests and the projection. */
export interface DomainSnapshot {
  /** Domain key. */
  readonly leadSessionId: LeadSessionId
  /** Aggregate, when the domain exists. */
  readonly collaboration: CollaborationRecord | null
  /** Role bindings. */
  readonly bindings: readonly RoleBindingRecord[]
  /** Batches. */
  readonly batches: readonly import('@dsh-fusion-mode/contracts').BatchRecord[]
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
  /** Audit events. */
  readonly audit: readonly AuditEventRecord[]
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
}
