/**
 * Scoped repository of the durable collaboration domain.
 *
 * Every read and every transaction is bound to one `lead_session_id`. The only
 * unscoped read is {@link FusionStore.listCollaborations}, which exists for
 * startup recovery and the in-process authority projection; it is never exposed
 * to a model-facing tool, a client projection, or cross-domain query code.
 *
 * All SQL of the collaboration domain lives in this module. Business code
 * receives typed records, never statements or row objects.
 *
 * @module @dsh-fusion-preset/host/infrastructure/persistence/sqlite/fusion-store
 */

import type { SQLInputValue } from 'node:sqlite'
import type {
  AcceptanceRecord,
  ActivationContextRecord,
  ActivationIntentRecord,
  ActivationState,
  ActivationStrategy,
  ArtifactRecord,
  ApprovalRequestMetadata,
  AuditEventRecord,
  BatchDefinitionKind,
  BatchRecord,
  BatchRevisionRecord,
  BatchStatus,
  BatchTaskRecord,
  BatchTaskSnapshot,
  CollaborationRecord,
  CommunicationRecord,
  ContinuationRecord,
  ContinuationState,
  ControlCommandRecord,
  ConvergenceStatus,
  CriterionRecord,
  EffectRecord,
  EffectState,
  EffectType,
  EvidenceCategory,
  EvidenceCompleteness,
  EvidenceResultStatus,
  ExecutionPhase,
  FusionRole,
  GlobalPlanRecord,
  HandoffId,
  HandoffKind,
  HandoffPhase,
  HandoffRecord,
  LeadSessionId,
  ModelRoute,
  NativeSessionId,
  OperationKey,
  PlanRevisionRecord,
  PlanStatus,
  PlanTaskRecord,
  PlanTaskStatus,
  RecoveryCaseRecord,
  RepairSupplementRecord,
  RoleBindingRecord,
  RoleLifecycle,
  RouteOverrideRecord,
  RuntimeFaultClass,
  RuntimeInterventionRecord,
  SteeringRecord,
  TaskProgressRecord,
  ToolEvidenceRecord,
  UserTaskId,
  UserTaskRecord,
} from '@dsh-fusion-preset/contracts'
import { brandAs } from '@dsh-fusion-preset/contracts'
import type { FusionDatabase } from './database.ts'

/** A JSON-serializable value or null, as passed to SQLite. */
type SqlValue = SQLInputValue

/** One SQLite row as returned by the driver. */
type Row = Record<string, unknown>

/** Read a required string column. */
function text(row: Row, key: string): string {
  return row[key] as string
}

/** Read an optional string column. */
/** @internal Testability mapper; behavior is part of the row contract. */
export function maybeText(row: Row, key: string): string | null {
  const value = row[key]
  return value === null || value === undefined ? null : String(value)
}

/** Read a required integer column. */
function integer(row: Row, key: string): number {
  return Number(row[key])
}

/** Read a boolean stored as 0/1. */
function boolean(row: Row, key: string): boolean {
  return Number(row[key]) === 1
}

/** Read a JSON text column. */
function json<T>(row: Row, key: string): T {
  return JSON.parse(text(row, key)) as T
}

/** Serialize a JSON column value. */
function jsonText(value: unknown): string {
  return JSON.stringify(value)
}

/** Normalize an optional string for SQLite. */
function orNull(value: string | null | undefined): SqlValue {
  return value === undefined ? null : value
}

/** Normalize an optional number for SQLite. */
function numberOrNull(value: number | null | undefined): SqlValue {
  return value === undefined ? null : value
}

/** Map one durable routing override row. */
function routeOverrideOf(row: Row): RouteOverrideRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    role: text(row, 'role') as FusionRole,
    provider: text(row, 'provider'),
    model: text(row, 'model'),
    reasoningEffort: maybeText(row, 'reasoning_effort'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map a collaboration row. */
function collaborationOf(row: Row): CollaborationRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    enabled: boolean(row, 'enabled'),
    stateVersion: integer(row, 'state_version'),
    seq: integer(row, 'seq'),
    epoch: integer(row, 'epoch'),
    phase: text(row, 'phase') as ExecutionPhase,
    ownerSessionId: maybeText(row, 'owner_session_id') as NativeSessionId | null,
    activeUserTaskId: maybeText(row, 'active_user_task_id') as UserTaskId | null,
    activeBatchId: maybeText(row, 'active_batch_id') as BatchRecord['batchId'] | null,
    pendingHandoffId: maybeText(row, 'pending_handoff_id') as HandoffId | null,
    stopRequested: boolean(row, 'stop_requested'),
    pauseRequested: boolean(row, 'pause_requested'),
    stopReason: maybeText(row, 'stop_reason'),
    pauseReason: maybeText(row, 'pause_reason'),
    convergence: text(row, 'convergence') as ConvergenceStatus,
    convergenceReason: maybeText(row, 'convergence_reason'),
    reasonCode: maybeText(row, 'reason_code'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map a role-binding row. */
function bindingOf(row: Row): RoleBindingRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    nativeSessionId: brandAs<'NativeSessionId'>(text(row, 'native_session_id')),
    role: text(row, 'role') as FusionRole,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    activationId: maybeText(row, 'activation_id') as ActivationIntentRecord['activationId'] | null,
    route: json<ModelRoute>(row, 'route_json'),
    lifecycle: text(row, 'lifecycle') as RoleLifecycle,
    boundAt: text(row, 'bound_at'),
    endedAt: maybeText(row, 'ended_at'),
  }
}

/** Map an activation row. */
function activationOf(row: Row): ActivationIntentRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    activationId: brandAs<'ActivationId'>(text(row, 'activation_id')),
    nativeSessionId: brandAs<'NativeSessionId'>(text(row, 'native_session_id')),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    role: 'sidekick',
    strategy: text(row, 'strategy') as ActivationIntentRecord['strategy'],
    route: json<ModelRoute>(row, 'route_json'),
    continuationId: maybeText(row, 'continuation_id') as ContinuationRecord['continuationId'] | null,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    handoffId: maybeText(row, 'handoff_id') as HandoffId | null,
    epoch: integer(row, 'epoch'),
    contextSnapshotId: maybeText(row, 'context_snapshot_id'),
    state: text(row, 'state') as ActivationState,
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map a handoff row. */
function handoffOf(row: Row): HandoffRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    handoffId: brandAs<'HandoffId'>(text(row, 'handoff_id')),
    operationKey: brandAs<'OperationKey'>(text(row, 'operation_key')),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    sourceRole: text(row, 'source_role') as FusionRole,
    kind: text(row, 'kind') as HandoffKind,
    targetSessionId: maybeText(row, 'target_session_id') as NativeSessionId | null,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    epoch: integer(row, 'epoch'),
    strategy: text(row, 'strategy') as HandoffRecord['strategy'],
    payloadHash: text(row, 'payload_hash'),
    message: text(row, 'message'),
    communicationRefs: json<readonly string[]>(row, 'communication_refs_json') as CommunicationRecord['recordId'][],
    selectedEvidenceRefs: json<readonly string[]>(row, 'selected_evidence_refs_json'),
    requestedStrategy: maybeText(row, 'requested_strategy') as ActivationStrategy | null,
    effectiveStrategy: maybeText(row, 'effective_strategy') as ActivationStrategy | null,
    fallbackReason: maybeText(row, 'fallback_reason'),
    contextSnapshotId: maybeText(row, 'context_snapshot_id'),
    selectedRepairIds: json<readonly string[]>(row, 'selected_repair_ids_json'),
    phase: text(row, 'phase') as HandoffPhase,
    activationId: maybeText(row, 'activation_id') as ActivationIntentRecord['activationId'] | null,
    continuationId: maybeText(row, 'continuation_id') as ContinuationRecord['continuationId'] | null,
    reason: maybeText(row, 'reason'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map an effect row. */
function effectOf(row: Row): EffectRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    effectId: brandAs<'EffectId'>(text(row, 'effect_id')),
    operationKey: brandAs<'OperationKey'>(text(row, 'operation_key')),
    handoffId: maybeText(row, 'handoff_id') as HandoffId | null,
    activationId: maybeText(row, 'activation_id') as ActivationIntentRecord['activationId'] | null,
    effectType: text(row, 'effect_type') as EffectType,
    targetSessionId: maybeText(row, 'target_session_id') as NativeSessionId | null,
    expectedEpoch: integer(row, 'expected_epoch'),
    payloadHash: text(row, 'payload_hash'),
    payloadText: maybeText(row, 'payload_text'),
    state: text(row, 'state') as EffectState,
    nativeReceipt: maybeText(row, 'native_receipt'),
    failureReason: maybeText(row, 'failure_reason'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map a communication row. */
function communicationOf(row: Row): CommunicationRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    recordId: brandAs<'CommunicationId'>(text(row, 'record_id')),
    operationKey: brandAs<'OperationKey'>(text(row, 'operation_key')),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    sourceRole: text(row, 'source_role') as FusionRole,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    seq: integer(row, 'seq'),
    content: text(row, 'content'),
    tags: json<readonly string[]>(row, 'tags_json'),
    contentBytes: integer(row, 'content_bytes'),
    integrity: text(row, 'integrity') as EvidenceCompleteness,
    scopeTag: text(row, 'scope_tag'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map a continuation row. */
function continuationOf(row: Row): ContinuationRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    continuationId: brandAs<'ContinuationId'>(text(row, 'continuation_id')),
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    version: integer(row, 'version'),
    prompt: text(row, 'prompt'),
    evidenceRefs: json<readonly string[]>(row, 'evidence_refs_json'),
    createdByHandoffId: maybeText(row, 'created_by_handoff_id') as HandoffId | null,
    state: text(row, 'state') as ContinuationState,
    stateReason: maybeText(row, 'state_reason'),
    supersededBy: maybeText(row, 'superseded_by') as ContinuationRecord['continuationId'] | null,
    promptBytes: integer(row, 'prompt_bytes'),
    integrity: text(row, 'integrity') as EvidenceCompleteness,
    scopeTag: text(row, 'scope_tag'),
    createdAt: text(row, 'created_at'),
    expiresAt: maybeText(row, 'expires_at'),
  }
}

/** Map a user-task row. */
function userTaskOf(row: Row): UserTaskRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    status: text(row, 'status') as UserTaskRecord['status'],
    objective: maybeText(row, 'objective'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map a batch row. */
function batchOf(row: Row): BatchRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    batchId: brandAs<'BatchId'>(text(row, 'batch_id')),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    planId: maybeText(row, 'plan_id'),
    planRevision: integer(row, 'plan_revision'),
    revision: integer(row, 'revision'),
    objective: text(row, 'objective'),
    constraints: json<readonly string[]>(row, 'constraints_json'),
    criteria: json<readonly CriterionRecord[]>(row, 'criteria_json'),
    taskIds: json<readonly string[]>(row, 'task_ids_json') as BatchRecord['taskIds'],
    sidekickSessionId: maybeText(row, 'sidekick_session_id') as NativeSessionId | null,
    status: text(row, 'status') as BatchStatus,
    definitionKind: text(row, 'definition_kind') as BatchDefinitionKind,
    reason: maybeText(row, 'reason'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one immutable batch-revision snapshot row. */
function batchRevisionOf(row: Row): BatchRevisionRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    batchId: brandAs<'BatchId'>(text(row, 'batch_id')),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    planId: maybeText(row, 'plan_id'),
    planRevision: integer(row, 'plan_revision'),
    revision: integer(row, 'revision'),
    objective: text(row, 'objective'),
    constraints: json<readonly string[]>(row, 'constraints_json'),
    criteria: json<readonly CriterionRecord[]>(row, 'criteria_json'),
    tasks: json<readonly BatchTaskSnapshot[]>(row, 'tasks_json'),
    reason: maybeText(row, 'reason'),
    operationKey: maybeText(row, 'operation_key') as OperationKey | null,
    payloadHash: maybeText(row, 'payload_hash'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map one batch–task relation row. */
function batchTaskOf(row: Row): BatchTaskRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    batchId: brandAs<'BatchId'>(text(row, 'batch_id')),
    planTaskId: brandAs<'PlanTaskId'>(text(row, 'plan_task_id')),
    position: integer(row, 'position'),
    snapshot: json<BatchTaskSnapshot>(row, 'snapshot_json'),
  }
}

/** Map an audit row. */
function auditOf(row: Row): AuditEventRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    seq: integer(row, 'seq'),
    eventType: text(row, 'event_type'),
    actorSessionId: maybeText(row, 'actor_session_id') as NativeSessionId | null,
    handoffId: maybeText(row, 'handoff_id') as HandoffId | null,
    detail: row.payload_json === null || row.payload_json === undefined ? null : JSON.parse(text(row, 'payload_json')) as unknown,
    createdAt: text(row, 'created_at'),
  }
}

/** Map a plan row. */
function planOf(row: Row): GlobalPlanRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    planId: text(row, 'plan_id'),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    revision: integer(row, 'revision'),
    objective: text(row, 'objective'),
    constraints: json<readonly string[]>(row, 'constraints_json'),
    criteria: json<readonly CriterionRecord[]>(row, 'criteria_json'),
    status: text(row, 'status') as PlanStatus,
    reason: maybeText(row, 'reason'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one immutable plan-revision snapshot row. */
function planRevisionOf(row: Row): PlanRevisionRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    planId: text(row, 'plan_id'),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    revision: integer(row, 'revision'),
    objective: text(row, 'objective'),
    constraints: json<readonly string[]>(row, 'constraints_json'),
    criteria: json<readonly CriterionRecord[]>(row, 'criteria_json'),
    tasks: json<readonly BatchTaskSnapshot[]>(row, 'tasks_json'),
    status: text(row, 'status') as PlanStatus,
    reason: maybeText(row, 'reason'),
    operationKey: maybeText(row, 'operation_key') as OperationKey | null,
    payloadHash: maybeText(row, 'payload_hash'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map a plan-task row. */
function planTaskOf(row: Row): PlanTaskRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    planTaskId: brandAs<'PlanTaskId'>(text(row, 'plan_task_id')),
    planId: text(row, 'plan_id'),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    title: text(row, 'title'),
    description: text(row, 'description'),
    assignee: text(row, 'assignee') as PlanTaskRecord['assignee'],
    dependsOn: json<readonly string[]>(row, 'depends_on_json') as PlanTaskRecord['dependsOn'],
    criteria: json<readonly CriterionRecord[]>(row, 'criteria_json'),
    status: text(row, 'status') as PlanTaskStatus,
    revision: integer(row, 'revision'),
    contentRevision: row.content_revision === null || row.content_revision === undefined ? null : Number(row.content_revision),
    position: integer(row, 'position'),
    supersededBy: maybeText(row, 'superseded_by') as PlanTaskRecord['supersededBy'],
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one task-progress transition row. */
function taskProgressOf(row: Row): TaskProgressRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    operationKey: brandAs<'OperationKey'>(text(row, 'operation_key')),
    planId: text(row, 'plan_id'),
    planTaskId: brandAs<'PlanTaskId'>(text(row, 'plan_task_id')),
    batchId: maybeText(row, 'batch_id') as TaskProgressRecord['batchId'],
    fromStatus: text(row, 'from_status') as PlanTaskStatus,
    toStatus: text(row, 'to_status') as PlanTaskStatus,
    actorSessionId: brandAs<'NativeSessionId'>(text(row, 'actor_session_id')),
    actorRole: text(row, 'actor_role') as FusionRole,
    note: maybeText(row, 'note'),
    evidenceRefs: json<readonly string[]>(row, 'evidence_refs_json'),
    batchRevision: row.batch_revision === null || row.batch_revision === undefined ? null : Number(row.batch_revision),
    taskRevision: row.task_revision === null || row.task_revision === undefined ? null : Number(row.task_revision),
    contentRevision: row.content_revision === null || row.content_revision === undefined ? null : Number(row.content_revision),
    payloadHash: text(row, 'payload_hash'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map an acceptance row. */
function acceptanceOf(row: Row): AcceptanceRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    acceptanceId: text(row, 'acceptance_id'),
    kind: text(row, 'kind') as AcceptanceRecord['kind'],
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    planId: maybeText(row, 'plan_id'),
    planRevision: row.plan_revision === null || row.plan_revision === undefined ? null : Number(row.plan_revision),
    batchRevision: row.batch_revision === null || row.batch_revision === undefined ? null : Number(row.batch_revision),
    revision: integer(row, 'revision'),
    verdict: text(row, 'verdict') as AcceptanceRecord['verdict'],
    criteria: json<readonly AcceptanceRecord['criteria'][number][]>(row, 'criteria_json'),
    taskContent: row.task_content_json === null || row.task_content_json === undefined
      ? null
      : json<NonNullable<AcceptanceRecord['taskContent']>>(row, 'task_content_json'),
    note: maybeText(row, 'note'),
    summary: maybeText(row, 'summary'),
    operationKey: maybeText(row, 'operation_key') as OperationKey | null,
    payloadHash: maybeText(row, 'payload_hash'),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    createdAt: text(row, 'created_at'),
  }
}

/** Map an approval-metadata row. */
function approvalOf(row: Row): ApprovalRequestMetadata {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    approvalId: text(row, 'approval_id'),
    nativeRequestId: maybeText(row, 'native_request_id'),
    requestSeq: row.request_seq === null || row.request_seq === undefined ? null : Number(row.request_seq),
    nativeApprovalId: text(row, 'native_approval_id'),
    activationId: maybeText(row, 'activation_id') as ActivationIntentRecord['activationId'] | null,
    toolName: text(row, 'tool_name'),
    callId: maybeText(row, 'call_id'),
    nativeTurn: maybeText(row, 'native_turn'),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    role: text(row, 'role') as FusionRole,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    epoch: integer(row, 'epoch'),
    operationFingerprint: text(row, 'operation_fingerprint'),
    operationSummary: text(row, 'operation_summary'),
    state: text(row, 'state') as ApprovalRequestMetadata['state'],
    title: text(row, 'title'),
    summary: text(row, 'summary'),
    createdAt: text(row, 'created_at'),
    stateUpdatedAt: text(row, 'state_updated_at') === '' ? text(row, 'created_at') : text(row, 'state_updated_at'),
    decisionCommandId: maybeText(row, 'decision_command_id'),
    decidedAt: maybeText(row, 'decided_at'),
  }
}

/** Map one control command row. */
function controlCommandOf(row: Row): ControlCommandRecord {
  return {
    leadSessionId: text(row, 'lead_session_id'),
    commandId: text(row, 'command_id'),
    kind: text(row, 'kind') as ControlCommandRecord['kind'],
    payloadHash: text(row, 'payload_hash'),
    state: text(row, 'state') as ControlCommandRecord['state'],
    reasonCode: maybeText(row, 'reason_code'),
    message: maybeText(row, 'message'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one steering row. */
function steeringOf(row: Row): SteeringRecord {
  return {
    leadSessionId: text(row, 'lead_session_id'),
    steeringId: text(row, 'steering_id'),
    userTaskId: text(row, 'user_task_id'),
    ordinal: integer(row, 'ordinal'),
    textHash: text(row, 'text_hash'),
    text: text(row, 'text'),
    state: text(row, 'state') as SteeringRecord['state'],
    epoch: integer(row, 'epoch'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map one recovery case row. */
function recoveryCaseOf(row: Row): RecoveryCaseRecord {
  return {
    leadSessionId: text(row, 'lead_session_id'),
    caseId: text(row, 'case_id'),
    stateVersion: integer(row, 'state_version'),
    phase: text(row, 'phase') as RecoveryCaseRecord['phase'],
    convergence: text(row, 'convergence') as RecoveryCaseRecord['convergence'],
    reasonCode: text(row, 'reason_code'),
    summaryJson: text(row, 'summary_json'),
    state: text(row, 'state') as RecoveryCaseRecord['state'],
    confirmationCommandId: maybeText(row, 'confirmation_command_id'),
    confirmationNote: maybeText(row, 'confirmation_note'),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one Runtime intervention row. */
function interventionOf(row: Row): RuntimeInterventionRecord {
  return {
    leadSessionId: text(row, 'lead_session_id'),
    interventionId: text(row, 'intervention_id'),
    fault: text(row, 'fault') as RuntimeFaultClass,
    scopeKey: text(row, 'scope_key'),
    triggerJson: text(row, 'trigger_json'),
    action: text(row, 'action') as RuntimeInterventionRecord['action'],
    state: text(row, 'state') as RuntimeInterventionRecord['state'],
    createdAt: text(row, 'created_at'),
  }
}

/** Map a repair supplement row. */
function repairOf(row: Row): RepairSupplementRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    supplementId: text(row, 'supplement_id'),
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    baseContinuationId: maybeText(row, 'base_continuation_id') as ContinuationRecord['continuationId'] | null,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    revision: integer(row, 'revision'),
    facts: text(row, 'facts'),
    evidenceRefs: json<readonly string[]>(row, 'evidence_refs_json'),
    baseContinuationVersion: row.base_continuation_version === null || row.base_continuation_version === undefined ? null : Number(row.base_continuation_version),
    operationKey: maybeText(row, 'operation_key') as RepairSupplementRecord['operationKey'],
    payloadHash: maybeText(row, 'payload_hash'),
    baseBatchId: maybeText(row, 'base_batch_id') as RepairSupplementRecord['baseBatchId'],
    baseUserTaskId: maybeText(row, 'base_user_task_id') as RepairSupplementRecord['baseUserTaskId'],
    baseSourceSessionId: maybeText(row, 'base_source_session_id') as RepairSupplementRecord['baseSourceSessionId'],
    scopeTag: text(row, 'scope_tag'),
    factsBytes: integer(row, 'facts_bytes'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map one raw tool evidence row. */
/** @internal Testability mapper; behavior is part of the evidence row contract. */
export function toolEvidenceOf(row: Row): ToolEvidenceRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    evidenceId: text(row, 'evidence_id'),
    nativeSessionId: brandAs<'NativeSessionId'>(text(row, 'native_session_id')),
    nativeCallId: text(row, 'native_call_id'),
    rootCallId: maybeText(row, 'root_call_id'),
    parentCallId: maybeText(row, 'parent_call_id'),
    subCallId: maybeText(row, 'sub_call_id'),
    callEventSeq: row.call_event_seq === null || row.call_event_seq === undefined ? null : Number(row.call_event_seq),
    resultEventSeq: row.result_event_seq === null || row.result_event_seq === undefined ? null : Number(row.result_event_seq),
    occurrenceSeq: integer(row, 'occurrence_seq'),
    toolName: text(row, 'tool_name'),
    category: text(row, 'category') as EvidenceCategory,
    argumentsJson: maybeText(row, 'arguments_json'),
    resultJson: maybeText(row, 'result_json'),
    errorText: maybeText(row, 'error_text'),
    resultStatus: text(row, 'result_status') as EvidenceResultStatus,
    completeness: text(row, 'completeness') as EvidenceCompleteness,
    contentHash: maybeText(row, 'content_hash'),
    bytes: integer(row, 'bytes'),
    sourceRole: maybeText(row, 'source_role') as FusionRole | null,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    activationId: maybeText(row, 'activation_id') as ActivationIntentRecord['activationId'] | null,
    originKnown: boolean(row, 'origin_known'),
    causalVerified: row.causal_verified === null || row.causal_verified === undefined ? false : Number(row.causal_verified) !== 0,
    observedPlanRevision: row.observed_plan_revision === null || row.observed_plan_revision === undefined ? null : Number(row.observed_plan_revision),
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
  }
}

/** Map one activation-context snapshot row. */
function activationContextOf(row: Row): ActivationContextRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    contextId: text(row, 'context_id'),
    activationId: brandAs<'ActivationId'>(text(row, 'activation_id')),
    requestedStrategy: text(row, 'requested_strategy') as ActivationStrategy,
    effectiveStrategy: text(row, 'effective_strategy') as ActivationStrategy,
    fallbackReason: maybeText(row, 'fallback_reason'),
    continuationId: maybeText(row, 'continuation_id') as ContinuationRecord['continuationId'] | null,
    continuationVersion: row.continuation_version === null || row.continuation_version === undefined ? null : Number(row.continuation_version),
    repairIds: json<readonly string[]>(row, 'repair_ids_json'),
    contentHash: text(row, 'content_hash'),
    budgetJson: text(row, 'budget_json'),
    createdAt: text(row, 'created_at'),
  }
}

/** Map one artifact row. */
function artifactOf(row: Row): ArtifactRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    artifactId: text(row, 'artifact_id'),
    contentHash: text(row, 'content_hash'),
    bytes: integer(row, 'bytes'),
    relativePath: text(row, 'relative_path'),
    mediaType: maybeText(row, 'media_type'),
    state: text(row, 'state') as ArtifactRecord['state'],
    createdAt: text(row, 'created_at'),
  }
}

/** Deterministic current-activation read (global, used only by the trusted agent/created claim path). */
const CURRENT_ACTIVATION_SQL = `SELECT * FROM activation_intents WHERE native_session_id = ?
  ORDER BY CASE state WHEN 'starting' THEN 0 WHEN 'prepared' THEN 1 WHEN 'started' THEN 2 ELSE 3 END,
    created_at DESC, activation_id DESC LIMIT 1`

/** Deterministic current-activation read scoped to one domain. */
const CURRENT_ACTIVATION_SCOPED_SQL = `SELECT * FROM activation_intents WHERE lead_session_id = ? AND native_session_id = ?
  ORDER BY CASE state WHEN 'starting' THEN 0 WHEN 'prepared' THEN 1 WHEN 'started' THEN 2 ELSE 3 END,
    created_at DESC, activation_id DESC LIMIT 1`

/** One evidence row of the M2 evidence store. */
export interface StoredEvidenceRecord {
  /** Session that owns the call. */
  readonly sessionId: string
  /** Owning collaboration domain, when trustworthy at ingest time. */
  readonly leadSessionId: string | null
  /** Root `run_code` call identity. */
  readonly rootCallId: string
  /** Parent call identity. */
  readonly parentCallId: string
  /** Nested call identity. */
  readonly subCallId: string
  /** Native tool name. */
  readonly toolName: string
  /** Current status. */
  readonly status: 'pending' | 'success' | 'failure'
  /** Arguments JSON. */
  readonly argumentsJson: string | null
  /** Rendered content JSON. */
  readonly contentJson: string | null
  /** Failure text. */
  readonly errorText: string | null
  /** Session sequence of the start event. */
  readonly startedSeq: number
  /** Session sequence of the settle event. */
  readonly settledSeq: number | null
}

/** One bounded communication-pool page request. */
export interface CommunicationPageRequest {
  /** Case-insensitive substring filter. */
  readonly query?: string
  /** Batch attribution filter. */
  readonly batchId?: string
  /** User-task attribution filter. */
  readonly userTaskId?: string
  /** Author role filter. */
  readonly sourceRole?: FusionRole
  /** Exclusive lower bound of the domain sequence. */
  readonly afterSeq: number
  /** Maximum rows to return. */
  readonly limit: number
}

/** One bounded raw tool evidence page request. */
export interface ToolEvidencePageRequest {
  /** Case-insensitive substring filter over tool name, arguments and result. */
  readonly query?: string
  /** Exact native tool name filter. */
  readonly toolName?: string
  /** Business result status filter. */
  readonly status?: EvidenceResultStatus
  /** Batch attribution filter. */
  readonly batchId?: string
  /** Issuing role filter. */
  readonly sourceRole?: FusionRole
  /** Exclusive keyset lower bound: `(occurrenceSeq, evidenceId)`. */
  readonly afterSeq: number
  /** Evidence identity tie-break of the keyset lower bound. */
  readonly afterEvidenceId: string
  /** Maximum rows to return. */
  readonly limit: number
}

/** One page of stored rows plus whether the view may continue. */
export interface StorePage<T> {
  /** Rows of this page. */
  readonly rows: readonly T[]
  /** Rows examined while filling the page. */
  readonly scanned: number
}

/**
 * The scoped repository. Construct once per open database and share it across
 * the coordinator; it holds no business state of its own.
 */
export class FusionStore {
  constructor(private readonly database: FusionDatabase) {}

  /** The underlying database (used by recovery for lifecycle only). */
  get db(): FusionDatabase {
    return this.database
  }

  // ---------------------------------------------------------------- reads

  /**
   * Read one collaboration aggregate.
   * @param leadSessionId - domain key.
   * @returns the record, or undefined when the domain was never created.
   */
  getCollaboration(leadSessionId: LeadSessionId): CollaborationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM collaborations WHERE lead_session_id = ?').get(leadSessionId) as Row | undefined
    return row === undefined ? undefined : collaborationOf(row)
  }

  /**
   * Read every collaboration aggregate. Startup recovery and the authority
   * projection use this; no model- or client-reachable surface may.
   * @returns all domains in creation order.
   */
  listCollaborations(): readonly CollaborationRecord[] {
    const rows = this.database.prepare('SELECT * FROM collaborations ORDER BY created_at ASC, lead_session_id ASC').all() as Row[]
    return rows.map(collaborationOf)
  }

  /**
   * Read one domain's role bindings.
   * @param leadSessionId - domain key.
   * @returns bindings in creation order.
   */
  listRoleBindings(leadSessionId: LeadSessionId): readonly RoleBindingRecord[] {
    const rows = this.database.prepare('SELECT * FROM role_bindings WHERE lead_session_id = ? ORDER BY bound_at ASC').all(leadSessionId) as Row[]
    return rows.map(bindingOf)
  }

  /**
   * Resolve the binding of one native Session. The lookup is global only
   * because Session identity itself is globally unique; the returned record
   * still carries its owning domain.
   * @param sessionId - native Session id.
   * @returns the binding, or undefined when the Session is not bound.
   */
  findRoleBindingBySession(sessionId: NativeSessionId): RoleBindingRecord | undefined {
    const row = this.database.prepare('SELECT * FROM role_bindings WHERE native_session_id = ?').get(sessionId) as Row | undefined
    return row === undefined ? undefined : bindingOf(row)
  }

  /** Read one domain's activations. */
  listActivations(leadSessionId: LeadSessionId): readonly ActivationIntentRecord[] {
    const rows = this.database.prepare('SELECT * FROM activation_intents WHERE lead_session_id = ? ORDER BY created_at ASC').all(leadSessionId) as Row[]
    return rows.map(activationOf)
  }

  /** Read one activation. */
  getActivation(leadSessionId: LeadSessionId, activationId: string): ActivationIntentRecord | undefined {
    const row = this.database.prepare('SELECT * FROM activation_intents WHERE lead_session_id = ? AND activation_id = ?').get(leadSessionId, activationId) as Row | undefined
    return row === undefined ? undefined : activationOf(row)
  }

  /**
   * Resolve the current Activation of one native Session deterministically.
   *
   * A Session may accumulate delivered history; "current" prefers an effective
   * state and then the newest creation. It never returns an arbitrary row.
   * @param sessionId - reserved or bound native Session id.
   * @returns the current activation, or undefined when the Session has none.
   */
  findActivationBySession(sessionId: NativeSessionId): ActivationIntentRecord | undefined {
    const row = this.database.prepare(CURRENT_ACTIVATION_SQL).get(sessionId) as Row | undefined
    return row === undefined ? undefined : activationOf(row)
  }

  /**
   * List every Activation of one native Session in creation order.
   * @param sessionId - native Session id.
   * @returns the activation history.
   */
  listActivationsBySession(sessionId: NativeSessionId): readonly ActivationIntentRecord[] {
    const rows = this.database.prepare('SELECT * FROM activation_intents WHERE native_session_id = ? ORDER BY created_at ASC, activation_id ASC').all(sessionId) as Row[]
    return rows.map(activationOf)
  }

  /**
   * Read the role binding of one batch, if the batch has one.
   * @param batchId - batch identity.
   * @returns the binding, or undefined.
   */
  findBindingByBatch(batchId: string): RoleBindingRecord | undefined {
    const row = this.database.prepare('SELECT * FROM role_bindings WHERE batch_id = ? ORDER BY bound_at DESC LIMIT 1').get(batchId) as Row | undefined
    return row === undefined ? undefined : bindingOf(row)
  }

  /** Read one handoff. */
  getHandoff(leadSessionId: LeadSessionId, handoffId: string): HandoffRecord | undefined {
    const row = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? AND handoff_id = ?').get(leadSessionId, handoffId) as Row | undefined
    return row === undefined ? undefined : handoffOf(row)
  }

  /** Read one domain's handoffs in creation order. */
  listHandoffs(leadSessionId: LeadSessionId): readonly HandoffRecord[] {
    const rows = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? ORDER BY created_at ASC, handoff_id ASC').all(leadSessionId) as Row[]
    return rows.map(handoffOf)
  }

  /** Read one domain's effects in creation order. */
  listEffects(leadSessionId: LeadSessionId): readonly EffectRecord[] {
    const rows = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? ORDER BY created_at ASC, effect_id ASC').all(leadSessionId) as Row[]
    return rows.map(effectOf)
  }

  /** Read one communication record by its stable operation identity. */
  getCommunicationByOperationKey(leadSessionId: LeadSessionId, operationKey: string): CommunicationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM communications WHERE lead_session_id = ? AND operation_key = ?').get(leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : communicationOf(row)
  }

  /** Read one domain's communication records in sequence order. */
  listCommunications(leadSessionId: LeadSessionId): readonly CommunicationRecord[] {
    const rows = this.database.prepare('SELECT * FROM communications WHERE lead_session_id = ? ORDER BY seq ASC').all(leadSessionId) as Row[]
    return rows.map(communicationOf)
  }

  /** Read one continuation of one domain. */
  getContinuation(leadSessionId: LeadSessionId, continuationId: string): ContinuationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM continuations WHERE lead_session_id = ? AND continuation_id = ?').get(leadSessionId, continuationId) as Row | undefined
    return row === undefined ? undefined : continuationOf(row)
  }

  /** Read one journaled effect by its operation identity inside one domain. */
  getEffectByOperationKey(leadSessionId: LeadSessionId, operationKey: string): EffectRecord | undefined {
    const row = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND operation_key = ?').get(leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : effectOf(row)
  }

  /**
   * Resolve the domain of one activation id. Trusted native receipts use this
   * global lookup; no model- or client-reachable surface may.
   * @param activationId - activation identity.
   * @returns the owning domain, or undefined.
   */
  findActivationDomain(activationId: string): LeadSessionId | undefined {
    const row = this.database.prepare('SELECT lead_session_id FROM activation_intents WHERE activation_id = ?').get(activationId) as { lead_session_id?: string } | undefined
    return row?.lead_session_id === undefined ? undefined : brandAs<'LeadSessionId'>(row.lead_session_id)
  }

  /**
   * Resolve the domain of one effect id. Trusted native receipts use this global
   * lookup; no model- or client-reachable surface may.
   * @param effectId - effect identity.
   * @returns the owning domain, or undefined.
   */
  findEffectDomain(effectId: string): LeadSessionId | undefined {
    const row = this.database.prepare('SELECT lead_session_id FROM effects WHERE effect_id = ?').get(effectId) as { lead_session_id?: string } | undefined
    return row?.lead_session_id === undefined ? undefined : brandAs<'LeadSessionId'>(row.lead_session_id)
  }

  /** Read one domain's continuations. */
  listContinuations(leadSessionId: LeadSessionId): readonly ContinuationRecord[] {
    const rows = this.database.prepare('SELECT * FROM continuations WHERE lead_session_id = ? ORDER BY created_at ASC').all(leadSessionId) as Row[]
    return rows.map(continuationOf)
  }

  /** Read one domain's user tasks. */
  listUserTasks(leadSessionId: LeadSessionId): readonly UserTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM user_tasks WHERE lead_session_id = ? ORDER BY created_at ASC').all(leadSessionId) as Row[]
    return rows.map(userTaskOf)
  }

  /** Read one domain's audit events in sequence order. */
  listAuditEvents(leadSessionId: LeadSessionId): readonly AuditEventRecord[] {
    const rows = this.database.prepare('SELECT * FROM audit_events WHERE lead_session_id = ? ORDER BY seq ASC').all(leadSessionId) as Row[]
    return rows.map(auditOf)
  }

  /** Read only the first-initialization boundary facts of one domain. */
  listInitializationAuditEvents(leadSessionId: LeadSessionId): readonly AuditEventRecord[] {
    const rows = this.database.prepare("SELECT * FROM audit_events WHERE lead_session_id = ? AND event_type IN ('route.initialization-intent', 'route.initialization-completed') ORDER BY seq ASC").all(leadSessionId) as Row[]
    return rows.map(auditOf)
  }

  /** Read one domain's batches. */
  listBatches(leadSessionId: LeadSessionId): readonly BatchRecord[] {
    const rows = this.database.prepare('SELECT * FROM batches WHERE lead_session_id = ? ORDER BY created_at ASC').all(leadSessionId) as Row[]
    return rows.map(batchOf)
  }

  /** Read one domain's plans. */
  listPlans(leadSessionId: LeadSessionId): readonly GlobalPlanRecord[] {
    const rows = this.database.prepare('SELECT * FROM plans WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(planOf)
  }

  /**
   * Read the newest user task of one domain.
   *
   * The projection only needs the last row of the creation order; reading the
   * whole task history on every publication would scale with cold history.
   * @param leadSessionId - domain key.
   * @returns the newest task, or undefined when none exists.
   */
  latestUserTask(leadSessionId: LeadSessionId): UserTaskRecord | undefined {
    const row = this.database.prepare('SELECT * FROM user_tasks WHERE lead_session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(leadSessionId) as Row | undefined
    return row === undefined ? undefined : userTaskOf(row)
  }

  /** Read one batch of one domain. */
  getBatch(leadSessionId: LeadSessionId, batchId: string): BatchRecord | undefined {
    const row = this.database.prepare('SELECT * FROM batches WHERE lead_session_id = ? AND batch_id = ?').get(leadSessionId, batchId) as Row | undefined
    return row === undefined ? undefined : batchOf(row)
  }

  /**
   * Read the newest plan of one domain without materializing the plan history.
   * @param leadSessionId - domain key.
   * @returns the newest plan row, or undefined when none exists.
   */
  latestPlan(leadSessionId: LeadSessionId): GlobalPlanRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plans WHERE lead_session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(leadSessionId) as Row | undefined
    return row === undefined ? undefined : planOf(row)
  }

  /**
   * Read the newest `limit` handoffs in their durable presentation order.
   * @param leadSessionId - domain key.
   * @param limit - maximum rows to read.
   * @returns rows oldest first, exactly the tail of the full handoff order.
   */
  listRecentHandoffs(leadSessionId: LeadSessionId, limit: number): readonly HandoffRecord[] {
    const rows = this.database.prepare(
      'SELECT * FROM handoffs WHERE lead_session_id = ? ORDER BY created_at DESC, handoff_id DESC LIMIT ?',
    ).all(leadSessionId, limit) as Row[]
    return rows.map(handoffOf).reverse()
  }

  /**
   * Read the oldest recovery case that still needs the user, without reading
   * the resolved history.
   * @param leadSessionId - domain key.
   * @returns the open/awaiting case, or undefined when none exists.
   */
  openRecoveryCase(leadSessionId: LeadSessionId): RecoveryCaseRecord | undefined {
    const row = this.database.prepare(
      "SELECT * FROM recovery_cases WHERE lead_session_id = ? AND state IN ('open', 'awaiting-user') ORDER BY created_at ASC, case_id ASC LIMIT 1",
    ).get(leadSessionId) as Row | undefined
    return row === undefined ? undefined : recoveryCaseOf(row)
  }

  /**
   * Read the highest audit sequence of one domain.
   *
   * The task-decision fold is a pure function of these journal rows, so its
   * cache can use this O(log n) key instead of re-reading the journal on every
   * projection publication.
   * @param leadSessionId - domain key.
   * @returns the highest sequence, or zero when the domain has no audit row.
   */
  latestAuditSeq(leadSessionId: LeadSessionId): number {
    // COALESCE always yields one row, so the aggregate never returns undefined.
    const row = this.database.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM audit_events WHERE lead_session_id = ?').get(leadSessionId) as { readonly seq: number }
    return Number(row.seq)
  }

  /**
   * Read only the audit rows the task-decision fold consumes.
   *
   * The decision state is reconstructed from four event types; every other
   * audit row is cold history and must not be materialized on a projection or
   * a control-path read.
   * @param leadSessionId - domain key.
   * @returns the decision journal in sequence order.
   */
  listTaskDecisionAuditEvents(leadSessionId: LeadSessionId): readonly AuditEventRecord[] {
    const rows = this.database.prepare(
      "SELECT * FROM audit_events WHERE lead_session_id = ? AND event_type IN ('collaboration.stopped', 'task-decision.admitted', 'task-decision.request-started', 'task-decision.selected') ORDER BY seq ASC",
    ).all(leadSessionId) as Row[]
    return rows.map(auditOf)
  }

  /** Read one domain's plan tasks. */
  listPlanTasks(leadSessionId: LeadSessionId): readonly PlanTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM plan_tasks WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(planTaskOf)
  }

  /** List every steering record of one domain in creation order. */
  listSteering(leadSessionId: LeadSessionId): readonly SteeringRecord[] {
    const rows = this.database.prepare('SELECT * FROM steering_records WHERE lead_session_id = ? ORDER BY created_at ASC, steering_id ASC').all(leadSessionId) as Row[]
    return rows.map(steeringOf)
  }

  /** List every control command of one domain in creation order. */
  listControlCommands(leadSessionId: LeadSessionId): readonly ControlCommandRecord[] {
    const rows = this.database.prepare('SELECT * FROM control_commands WHERE lead_session_id = ? ORDER BY created_at ASC, command_id ASC').all(leadSessionId) as Row[]
    return rows.map(controlCommandOf)
  }

  /** List every runtime intervention of one domain in creation order. */
  listInterventions(leadSessionId: LeadSessionId): readonly RuntimeInterventionRecord[] {
    const rows = this.database.prepare('SELECT * FROM runtime_interventions WHERE lead_session_id = ? ORDER BY created_at ASC, intervention_id ASC').all(leadSessionId) as Row[]
    return rows.map(interventionOf)
  }

  /**
   * List the approval records of one domain in the given states.
   * @param leadSessionId - domain key.
   * @param states - durable states to include.
   * @returns records in creation order.
   */
  listApprovalsInStates(leadSessionId: LeadSessionId, states: readonly ApprovalRequestMetadata['state'][]): readonly ApprovalRequestMetadata[] {
    if (states.length === 0) return []
    const placeholders = states.map(() => '?').join(', ')
    const rows = this.database.prepare(
      `SELECT * FROM approvals WHERE lead_session_id = ? AND state IN (${placeholders}) ORDER BY created_at ASC, approval_id ASC`,
    ).all(leadSessionId, ...states) as Row[]
    return rows.map(approvalOf)
  }

  /** List every recovery case of one domain in creation order. */
  listRecoveryCases(leadSessionId: LeadSessionId): readonly RecoveryCaseRecord[] {
    const rows = this.database.prepare('SELECT * FROM recovery_cases WHERE lead_session_id = ? ORDER BY created_at ASC, case_id ASC').all(leadSessionId) as Row[]
    return rows.map(recoveryCaseOf)
  }

  /** Read the routing preference of one role, when the domain has one. */
  getRouteOverride(leadSessionId: LeadSessionId, role: FusionRole): RouteOverrideRecord | undefined {
    const row = this.database.prepare('SELECT * FROM route_overrides WHERE lead_session_id = ? AND role = ?').get(leadSessionId, role) as Row | undefined
    return row === undefined ? undefined : routeOverrideOf(row)
  }

  /** Read every routing preference of one domain. */
  listRouteOverrides(leadSessionId: LeadSessionId): readonly RouteOverrideRecord[] {
    const rows = this.database.prepare('SELECT * FROM route_overrides WHERE lead_session_id = ? ORDER BY role ASC').all(leadSessionId) as Row[]
    return rows.map(routeOverrideOf)
  }

  /** Read one domain's acceptances in creation order. */
  listAcceptances(leadSessionId: LeadSessionId): readonly AcceptanceRecord[] {
    const rows = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ? ORDER BY created_at ASC, acceptance_id ASC').all(leadSessionId) as Row[]
    return rows.map(acceptanceOf)
  }

  /** Read one domain's plan-revision snapshots of one plan. */
  listPlanRevisions(leadSessionId: LeadSessionId, planId: string): readonly PlanRevisionRecord[] {
    const rows = this.database.prepare('SELECT * FROM plan_revisions WHERE lead_session_id = ? AND plan_id = ? ORDER BY revision ASC').all(leadSessionId, planId) as Row[]
    return rows.map(planRevisionOf)
  }

  /** Read one domain's batch-revision snapshots of one batch. */
  listBatchRevisions(leadSessionId: LeadSessionId, batchId: string): readonly BatchRevisionRecord[] {
    const rows = this.database.prepare('SELECT * FROM batch_revisions WHERE lead_session_id = ? AND batch_id = ? ORDER BY revision ASC').all(leadSessionId, batchId) as Row[]
    return rows.map(batchRevisionOf)
  }

  /** Read one domain's batch–task relations of one batch in presentation order. */
  listBatchTasks(leadSessionId: LeadSessionId, batchId: string): readonly BatchTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM batch_tasks WHERE lead_session_id = ? AND batch_id = ? ORDER BY position ASC').all(leadSessionId, batchId) as Row[]
    return rows.map(batchTaskOf)
  }

  /** Read one domain's recorded task-progress transitions. */
  listTaskProgress(leadSessionId: LeadSessionId): readonly TaskProgressRecord[] {
    const rows = this.database.prepare('SELECT * FROM task_progress WHERE lead_session_id = ? ORDER BY created_at ASC, operation_key ASC').all(leadSessionId) as Row[]
    return rows.map(taskProgressOf)
  }

  /** Read one domain's approval metadata. */
  listApprovals(leadSessionId: LeadSessionId): readonly ApprovalRequestMetadata[] {
    const rows = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(approvalOf)
  }

  /** Read one domain's repair supplements. */
  listRepairSupplements(leadSessionId: LeadSessionId): readonly RepairSupplementRecord[] {
    const rows = this.database.prepare('SELECT * FROM repair_supplements WHERE lead_session_id = ? ORDER BY created_at ASC, supplement_id ASC').all(leadSessionId) as Row[]
    return rows.map(repairOf)
  }

  /** Read one domain's indexed raw tool evidence in discovery order. */
  listToolEvidence(leadSessionId: LeadSessionId): readonly ToolEvidenceRecord[] {
    const rows = this.database.prepare('SELECT * FROM tool_evidence WHERE lead_session_id = ? ORDER BY occurrence_seq ASC, evidence_id ASC').all(leadSessionId) as Row[]
    return rows.map(toolEvidenceOf)
  }

  /** Read one durable activation-context snapshot of one domain. */
  getActivationContext(leadSessionId: LeadSessionId, contextId: string): ActivationContextRecord | undefined {
    const row = this.database.prepare('SELECT * FROM activation_contexts WHERE lead_session_id = ? AND context_id = ?').get(leadSessionId, contextId) as Row | undefined
    return row === undefined ? undefined : activationContextOf(row)
  }

  /** Read one domain's large-object reference. */
  getArtifact(leadSessionId: LeadSessionId, artifactId: string): ArtifactRecord | undefined {
    const row = this.database.prepare('SELECT * FROM artifacts WHERE lead_session_id = ? AND artifact_id = ?').get(leadSessionId, artifactId) as Row | undefined
    return row === undefined ? undefined : artifactOf(row)
  }

  /** Find a stored large object of one domain by its content hash. */
  findArtifactByHash(leadSessionId: LeadSessionId, contentHash: string): ArtifactRecord | undefined {
    const row = this.database.prepare('SELECT * FROM artifacts WHERE lead_session_id = ? AND content_hash = ? ORDER BY created_at ASC LIMIT 1').get(leadSessionId, contentHash) as Row | undefined
    return row === undefined ? undefined : artifactOf(row)
  }

  /** Read one domain's large-object references. */
  listArtifacts(leadSessionId: LeadSessionId): readonly ArtifactRecord[] {
    const rows = this.database.prepare('SELECT * FROM artifacts WHERE lead_session_id = ? ORDER BY created_at ASC, artifact_id ASC').all(leadSessionId) as Row[]
    return rows.map(artifactOf)
  }

  /**
   * Read the evidence rows attributed to one domain. Rows retained from M1
   * without a trustworthy owner are not returned to any domain.
   * @param leadSessionId - domain key.
   * @returns attributed rows.
   */
  listEvidence(leadSessionId: LeadSessionId): readonly StoredEvidenceRecord[] {
    const rows = this.database.prepare('SELECT * FROM ptc_tool_calls WHERE lead_session_id = ? ORDER BY started_seq ASC').all(leadSessionId) as Row[]
    return rows.map(row => ({
      sessionId: text(row, 'session_id'),
      leadSessionId: maybeText(row, 'lead_session_id'),
      rootCallId: text(row, 'root_call_id'),
      parentCallId: text(row, 'parent_call_id'),
      subCallId: text(row, 'sub_call_id'),
      toolName: text(row, 'tool_name'),
      status: text(row, 'status') as StoredEvidenceRecord['status'],
      argumentsJson: maybeText(row, 'arguments_json'),
      contentJson: maybeText(row, 'content_json'),
      errorText: maybeText(row, 'error_text'),
      startedSeq: integer(row, 'started_seq'),
      settledSeq: maybeText(row, 'settled_seq') === null ? null : Number(row.settled_seq),
    }))
  }

  // ------------------------------------------------------------ evidence

  /**
   * Append a PTC dispatch start event. A repeated start is ignored so a
   * duplicated native event never rewrites a settled row.
   * @param record - normalized evidence.
   * @param leadSessionId - trustworthy domain attribution, or null.
   */
  insertEvidenceStart(record: StoredEvidenceRecord, leadSessionId: string | null): void {
    this.database.transaction(() => {
      this.database.prepare(`INSERT INTO ptc_tool_calls (
          session_id, lead_session_id, sub_call_id, root_call_id, parent_call_id, tool_name, status,
          arguments_json, content_json, error_text, started_seq, settled_seq
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, NULL, ?, NULL)
        ON CONFLICT (session_id, sub_call_id) DO NOTHING`).run(
        record.sessionId,
        leadSessionId,
        record.subCallId,
        record.rootCallId,
        record.parentCallId,
        record.toolName,
        record.argumentsJson,
        record.startedSeq,
      )
    })
  }

  /**
   * Record the settle event of one nested call. A repeated settle is
   * idempotent; it never resurrects a pending row as pending.
   * @param record - normalized evidence with its settled fields.
   * @param leadSessionId - trustworthy domain attribution, or null.
   */
  settleEvidence(record: StoredEvidenceRecord, leadSessionId: string | null): void {
    this.database.transaction(() => {
      this.database.prepare(`INSERT INTO ptc_tool_calls (
          session_id, lead_session_id, sub_call_id, root_call_id, parent_call_id, tool_name, status,
          arguments_json, content_json, error_text, started_seq, settled_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (session_id, sub_call_id) DO UPDATE SET
          status = excluded.status,
          content_json = excluded.content_json,
          error_text = excluded.error_text,
          settled_seq = excluded.settled_seq,
          lead_session_id = COALESCE(ptc_tool_calls.lead_session_id, excluded.lead_session_id)`).run(
        record.sessionId,
        leadSessionId,
        record.subCallId,
        record.rootCallId,
        record.parentCallId,
        record.toolName,
        record.status,
        record.argumentsJson,
        record.contentJson,
        record.errorText,
        record.startedSeq,
        record.settledSeq,
      )
    })
  }

  // -------------------------------------------------------- transactions

  /**
   * Run one scoped synchronous transaction.
   * @param leadSessionId - domain the transaction may read and write.
   * @param body - synchronous state changes.
   * @returns the body's value after commit.
   */
  transaction<T>(leadSessionId: LeadSessionId, body: (tx: FusionTransaction) => T): T {
    return this.database.transaction(() => body(new FusionTransaction(this.database, leadSessionId)))
  }
}

/**
 * A transaction bound to exactly one collaboration domain.
 *
 * The transaction re-reads the state it validates after acquiring the write
 * lock, so a concurrent command for the same domain observes a consistent
 * snapshot. It must never await: the database write lock is held for the whole
 * body by design.
 */
export class FusionTransaction {
  constructor(private readonly database: FusionDatabase, readonly leadSessionId: LeadSessionId) {}

  /** Read the domain aggregate inside the transaction. */
  collaboration(): CollaborationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM collaborations WHERE lead_session_id = ?').get(this.leadSessionId) as Row | undefined
    return row === undefined ? undefined : collaborationOf(row)
  }

  /** Read one binding by native Session inside the transaction. */
  bindingBySession(sessionId: NativeSessionId): RoleBindingRecord | undefined {
    const row = this.database.prepare('SELECT * FROM role_bindings WHERE lead_session_id = ? AND native_session_id = ?').get(this.leadSessionId, sessionId) as Row | undefined
    return row === undefined ? undefined : bindingOf(row)
  }

  /** Read the current activation of one reserved Session inside the transaction. */
  activationBySession(sessionId: NativeSessionId): ActivationIntentRecord | undefined {
    const row = this.database.prepare(CURRENT_ACTIVATION_SCOPED_SQL).get(this.leadSessionId, sessionId) as Row | undefined
    return row === undefined ? undefined : activationOf(row)
  }

  /** List every activation of one Session inside the transaction. */
  activationsBySession(sessionId: NativeSessionId): readonly ActivationIntentRecord[] {
    const rows = this.database.prepare('SELECT * FROM activation_intents WHERE lead_session_id = ? AND native_session_id = ? ORDER BY created_at ASC, activation_id ASC').all(this.leadSessionId, sessionId) as Row[]
    return rows.map(activationOf)
  }

  /** Read the activation that owns one delivered report, if any. */
  handoffOfActivation(activationId: string, kind: HandoffKind): HandoffRecord | undefined {
    const row = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? AND activation_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1').get(this.leadSessionId, activationId, kind) as Row | undefined
    return row === undefined ? undefined : handoffOf(row)
  }

  /** Read one role binding of one batch inside the transaction. */
  bindingByBatch(batchId: string): RoleBindingRecord | undefined {
    const row = this.database.prepare('SELECT * FROM role_bindings WHERE lead_session_id = ? AND batch_id = ? ORDER BY bound_at DESC LIMIT 1').get(this.leadSessionId, batchId) as Row | undefined
    return row === undefined ? undefined : bindingOf(row)
  }

  /** Read one activation by id inside the transaction. */
  activationById(activationId: string): ActivationIntentRecord | undefined {
    const row = this.database.prepare('SELECT * FROM activation_intents WHERE lead_session_id = ? AND activation_id = ?').get(this.leadSessionId, activationId) as Row | undefined
    return row === undefined ? undefined : activationOf(row)
  }

  /** Read one handoff inside the transaction. */
  handoff(handoffId: string): HandoffRecord | undefined {
    const row = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? AND handoff_id = ?').get(this.leadSessionId, handoffId) as Row | undefined
    return row === undefined ? undefined : handoffOf(row)
  }

  /** Read one handoff by its operation identity. */
  handoffByOperationKey(operationKey: string): HandoffRecord | undefined {
    const row = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : handoffOf(row)
  }

  /** Read one effect by its operation identity. */
  effectByOperationKey(operationKey: string): EffectRecord | undefined {
    const row = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : effectOf(row)
  }

  /** Read the completion handoff of one activation inside the transaction. */
  completionHandoffOf(activationId: string): HandoffRecord | undefined {
    const row = this.database.prepare("SELECT * FROM handoffs WHERE lead_session_id = ? AND activation_id = ? AND kind = 'complete' ORDER BY created_at DESC LIMIT 1").get(this.leadSessionId, activationId) as Row | undefined
    return row === undefined ? undefined : handoffOf(row)
  }

  /** Read one communication by its operation identity. */
  communicationByOperationKey(operationKey: string): CommunicationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM communications WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : communicationOf(row)
  }

  /** Read one communication record by id inside the transaction. */
  communication(recordId: string): CommunicationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM communications WHERE lead_session_id = ? AND record_id = ?').get(this.leadSessionId, recordId) as Row | undefined
    return row === undefined ? undefined : communicationOf(row)
  }

  /** List one batch's continuations inside the transaction. */
  continuationsOfBatch(batchId: string): readonly ContinuationRecord[] {
    const rows = this.database.prepare('SELECT * FROM continuations WHERE lead_session_id = ? AND batch_id = ? ORDER BY version ASC').all(this.leadSessionId, batchId) as Row[]
    return rows.map(continuationOf)
  }

  /** Read one batch inside the transaction. */
  batch(batchId: string): BatchRecord | undefined {
    const row = this.database.prepare('SELECT * FROM batches WHERE lead_session_id = ? AND batch_id = ?').get(this.leadSessionId, batchId) as Row | undefined
    return row === undefined ? undefined : batchOf(row)
  }

  /** Read one plan inside the transaction. */
  plan(planId: string): GlobalPlanRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plans WHERE lead_session_id = ? AND plan_id = ?').get(this.leadSessionId, planId) as Row | undefined
    return row === undefined ? undefined : planOf(row)
  }

  /** Read the plan of one user task inside the transaction. */
  planOfUserTask(userTaskId: string): GlobalPlanRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plans WHERE lead_session_id = ? AND user_task_id = ?').get(this.leadSessionId, userTaskId) as Row | undefined
    return row === undefined ? undefined : planOf(row)
  }

  /** Read the plans of one domain inside the transaction. */
  plans(): readonly GlobalPlanRecord[] {
    const rows = this.database.prepare('SELECT * FROM plans WHERE lead_session_id = ? ORDER BY updated_at ASC').all(this.leadSessionId) as Row[]
    return rows.map(planOf)
  }

  /** Read one plan task inside the transaction. */
  planTask(planId: string, planTaskId: string): PlanTaskRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plan_tasks WHERE lead_session_id = ? AND plan_id = ? AND plan_task_id = ?').get(this.leadSessionId, planId, planTaskId) as Row | undefined
    return row === undefined ? undefined : planTaskOf(row)
  }

  /** Read the tasks of one plan inside the transaction. */
  planTasksOf(planId: string): readonly PlanTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM plan_tasks WHERE lead_session_id = ? AND plan_id = ? ORDER BY position ASC, rowid ASC').all(this.leadSessionId, planId) as Row[]
    return rows.map(planTaskOf)
  }

  /** Read one plan revision snapshot inside the transaction. */
  planRevision(planId: string, revision: number): PlanRevisionRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plan_revisions WHERE lead_session_id = ? AND plan_id = ? AND revision = ?').get(this.leadSessionId, planId, revision) as Row | undefined
    return row === undefined ? undefined : planRevisionOf(row)
  }

  /** Read the plan revision written by one native operation, if any. */
  planRevisionByOperationKey(operationKey: string): PlanRevisionRecord | undefined {
    const row = this.database.prepare('SELECT * FROM plan_revisions WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : planRevisionOf(row)
  }

  /** Read one batch revision snapshot inside the transaction. */
  batchRevision(batchId: string, revision: number): BatchRevisionRecord | undefined {
    const row = this.database.prepare('SELECT * FROM batch_revisions WHERE lead_session_id = ? AND batch_id = ? AND revision = ?').get(this.leadSessionId, batchId, revision) as Row | undefined
    return row === undefined ? undefined : batchRevisionOf(row)
  }

  /** Read the batch revision written by one native operation, if any. */
  batchRevisionByOperationKey(operationKey: string): BatchRevisionRecord | undefined {
    const row = this.database.prepare('SELECT * FROM batch_revisions WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : batchRevisionOf(row)
  }

  /** Read the batch–task relations of one batch inside the transaction. */
  batchTasks(batchId: string): readonly BatchTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM batch_tasks WHERE lead_session_id = ? AND batch_id = ? ORDER BY position ASC').all(this.leadSessionId, batchId) as Row[]
    return rows.map(batchTaskOf)
  }

  /** Read the recorded progress transition of one native operation, if any. */
  taskProgressByOperationKey(operationKey: string): TaskProgressRecord | undefined {
    const row = this.database.prepare('SELECT * FROM task_progress WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : taskProgressOf(row)
  }

  /** Read the recorded progress transitions of one task, newest last. */
  taskProgressOf(planId: string, planTaskId: string): readonly TaskProgressRecord[] {
    // Rowid alone is the true insertion order: the "latest" transition is a
    // physical fact even when the wall clock runs backward, never an artifact
    // of how timestamps or operation keys happen to sort.
    const rows = this.database.prepare('SELECT * FROM task_progress WHERE lead_session_id = ? AND plan_id = ? AND plan_task_id = ? ORDER BY rowid ASC').all(this.leadSessionId, planId, planTaskId) as Row[]
    return rows.map(taskProgressOf)
  }

  /** Read one acceptance conclusion inside the transaction. */
  acceptance(acceptanceId: string): AcceptanceRecord | undefined {
    const row = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ? AND acceptance_id = ?').get(this.leadSessionId, acceptanceId) as Row | undefined
    return row === undefined ? undefined : acceptanceOf(row)
  }

  /** Read the acceptance conclusion written by one native operation, if any. */
  acceptanceByOperationKey(operationKey: string): AcceptanceRecord | undefined {
    const row = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ? AND operation_key = ?').get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : acceptanceOf(row)
  }

  /** Read the acceptances of one user task inside the transaction. */
  acceptancesOfUserTask(userTaskId: string): readonly AcceptanceRecord[] {
    const rows = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ? AND user_task_id = ? ORDER BY created_at ASC, acceptance_id ASC').all(this.leadSessionId, userTaskId) as Row[]
    return rows.map(acceptanceOf)
  }

  /** Read the acceptance conclusions of one batch inside the transaction. */
  acceptancesOfBatch(batchId: string): readonly AcceptanceRecord[] {
    const rows = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ? AND batch_id = ? ORDER BY created_at ASC, acceptance_id ASC').all(this.leadSessionId, batchId) as Row[]
    return rows.map(acceptanceOf)
  }

  /** Read one user task inside the transaction. */
  userTask(userTaskId: string): UserTaskRecord | undefined {
    const row = this.database.prepare('SELECT * FROM user_tasks WHERE lead_session_id = ? AND user_task_id = ?').get(this.leadSessionId, userTaskId) as Row | undefined
    return row === undefined ? undefined : userTaskOf(row)
  }

  /** List handoffs in one phase inside the transaction. */
  handoffsInPhase(phase: HandoffPhase): readonly HandoffRecord[] {
    const rows = this.database.prepare('SELECT * FROM handoffs WHERE lead_session_id = ? AND phase = ?').all(this.leadSessionId, phase) as Row[]
    return rows.map(handoffOf)
  }

  /** List effects in one state inside the transaction. */
  effectsInState(state: EffectState): readonly EffectRecord[] {
    const rows = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND state = ?').all(this.leadSessionId, state) as Row[]
    return rows.map(effectOf)
  }

  /** List effects of one activation inside the transaction. */
  effectsOfActivation(activationId: string): readonly EffectRecord[] {
    const rows = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND activation_id = ?').all(this.leadSessionId, activationId) as Row[]
    return rows.map(effectOf)
  }

  /** Read one continuation inside the transaction. */
  continuation(continuationId: string): ContinuationRecord | undefined {
    const row = this.database.prepare('SELECT * FROM continuations WHERE lead_session_id = ? AND continuation_id = ?').get(this.leadSessionId, continuationId) as Row | undefined
    return row === undefined ? undefined : continuationOf(row)
  }

  /** Read one effect by id. */
  effect(effectId: string): EffectRecord | undefined {
    const row = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND effect_id = ?').get(this.leadSessionId, effectId) as Row | undefined
    return row === undefined ? undefined : effectOf(row)
  }

  /** Next monotonic communication sequence of the domain. */
  nextCommunicationSeq(): number {
    const row = this.database.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM communications WHERE lead_session_id = ?').get(this.leadSessionId) as { next: number }
    return Number(row.next)
  }

  /** Next continuation version of one batch. */
  nextContinuationVersion(batchId: string): number {
    const row = this.database.prepare('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM continuations WHERE lead_session_id = ? AND batch_id = ?').get(this.leadSessionId, batchId) as { next: number }
    return Number(row.next)
  }

  /** List the domain's continuations inside the transaction. */
  continuations(): readonly ContinuationRecord[] {
    const rows = this.database.prepare('SELECT * FROM continuations WHERE lead_session_id = ?').all(this.leadSessionId) as Row[]
    return rows.map(continuationOf)
  }

  /** List the domain's activation intents inside the transaction. */
  activations(): readonly ActivationIntentRecord[] {
    const rows = this.database.prepare('SELECT * FROM activation_intents WHERE lead_session_id = ?').all(this.leadSessionId) as Row[]
    return rows.map(activationOf)
  }

  /** List the domain's effects of one type inside the transaction. */
  effectsOfType(effectType: EffectType): readonly EffectRecord[] {
    const rows = this.database.prepare('SELECT * FROM effects WHERE lead_session_id = ? AND effect_type = ?').all(this.leadSessionId, effectType) as Row[]
    return rows.map(effectOf)
  }

  /** List the domain's role bindings inside the transaction. */
  bindings(): readonly RoleBindingRecord[] {
    const rows = this.database.prepare('SELECT * FROM role_bindings WHERE lead_session_id = ?').all(this.leadSessionId) as Row[]
    return rows.map(bindingOf)
  }

  /** List the domain's user tasks inside the transaction. */
  userTasks(): readonly UserTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM user_tasks WHERE lead_session_id = ? ORDER BY created_at ASC').all(this.leadSessionId) as Row[]
    return rows.map(userTaskOf)
  }

  /** List the domain's batches inside the transaction. */
  batches(): readonly BatchRecord[] {
    const rows = this.database.prepare('SELECT * FROM batches WHERE lead_session_id = ?').all(this.leadSessionId) as Row[]
    return rows.map(batchOf)
  }

  /**
   * Read one bounded, deterministic communication-pool page.
   *
   * The page is ordered by the domain sequence, which is unique per domain, so a
   * keyset boundary never repeats or skips a record of the same view.
   * @param request - filters and keyset boundary.
   * @returns rows in ascending sequence order.
   */
  communicationPage(request: CommunicationPageRequest): readonly CommunicationRecord[] {
    const predicates = ['lead_session_id = ?', 'seq > ?']
    const values: SqlValue[] = [this.leadSessionId, request.afterSeq]
    if (request.batchId !== undefined) { predicates.push('batch_id = ?'); values.push(request.batchId) }
    if (request.userTaskId !== undefined) { predicates.push('user_task_id = ?'); values.push(request.userTaskId) }
    if (request.sourceRole !== undefined) { predicates.push('source_role = ?'); values.push(request.sourceRole) }
    if (request.query !== undefined && request.query.length > 0) {
      predicates.push("instr(lower(content || ' ' || tags_json), lower(?)) > 0")
      values.push(request.query)
    }
    values.push(request.limit)
    const rows = this.database.prepare(
      'SELECT * FROM communications WHERE ' + predicates.join(' AND ') + ' ORDER BY seq ASC LIMIT ?',
    ).all(...values) as Row[]
    return rows.map(communicationOf)
  }

  /**
   * Read the named communications of this domain.
   * @param recordIds - record identities to read.
   * @returns the records that exist in this domain, in request order.
   */
  communicationsByRefs(recordIds: readonly string[]): readonly CommunicationRecord[] {
    if (recordIds.length === 0) return []
    const placeholders = recordIds.map(() => '?').join(', ')
    const rows = this.database.prepare(
      'SELECT * FROM communications WHERE lead_session_id = ? AND record_id IN (' + placeholders + ')',
    ).all(this.leadSessionId, ...recordIds) as Row[]
    const byId = new Map(rows.map(row => {
      const record = communicationOf(row)
      return [String(record.recordId), record] as const
    }))
    return recordIds.flatMap(id => {
      const record = byId.get(id)
      return record === undefined ? [] : [record]
    })
  }

  /**
   * Read one bounded, deterministic raw tool evidence page.
   * @param request - filters and keyset boundary.
   * @returns rows in ascending `(occurrence_seq, evidence_id)` order.
   */
  toolEvidencePage(request: ToolEvidencePageRequest): readonly ToolEvidenceRecord[] {
    const predicates = ['lead_session_id = ?', "category = 'work'", '(occurrence_seq > ? OR (occurrence_seq = ? AND evidence_id > ?))']
    const values: SqlValue[] = [this.leadSessionId, request.afterSeq, request.afterSeq, request.afterEvidenceId]
    if (request.toolName !== undefined) { predicates.push('tool_name = ?'); values.push(request.toolName) }
    if (request.status !== undefined) { predicates.push('result_status = ?'); values.push(request.status) }
    if (request.batchId !== undefined) { predicates.push('batch_id = ?'); values.push(request.batchId) }
    if (request.sourceRole !== undefined) { predicates.push('source_role = ?'); values.push(request.sourceRole) }
    if (request.query !== undefined && request.query.length > 0) {
      predicates.push("instr(lower(tool_name || ' ' || COALESCE(arguments_json, '') || ' ' || COALESCE(result_json, '') || ' ' || COALESCE(error_text, '')), lower(?)) > 0")
      values.push(request.query)
    }
    values.push(request.limit)
    const rows = this.database.prepare(
      'SELECT * FROM tool_evidence WHERE ' + predicates.join(' AND ') + ' ORDER BY occurrence_seq ASC, evidence_id ASC LIMIT ?',
    ).all(...values) as Row[]
    return rows.map(toolEvidenceOf)
  }

  /**
   * Read the named raw tool evidence records of this domain.
   * @param evidenceIds - evidence identities to read.
   * @returns the records that exist in this domain, in request order.
   */
  toolEvidenceByRefs(evidenceIds: readonly string[]): readonly ToolEvidenceRecord[] {
    if (evidenceIds.length === 0) return []
    const placeholders = evidenceIds.map(() => '?').join(', ')
    const rows = this.database.prepare(
      'SELECT * FROM tool_evidence WHERE lead_session_id = ? AND evidence_id IN (' + placeholders + ')',
    ).all(this.leadSessionId, ...evidenceIds) as Row[]
    const byId = new Map(rows.map(row => {
      const record = toolEvidenceOf(row)
      return [record.evidenceId, record] as const
    }))
    return evidenceIds.flatMap(id => {
      const record = byId.get(id)
      return record === undefined ? [] : [record]
    })
  }

  /**
   * Read the occurrence that already carries one native result event.
   *
   * A native result event has its own durable identity (Session, Call ID and
   * result sequence). Finding it before pairing a result with a pending call is
   * what stops a replayed or late result from completing a *different* call that
   * happens to reuse the same Call ID.
   * @param nativeSessionId - Session the result belongs to.
   * @param nativeCallId - native Call ID the result carries.
   * @param resultEventSeq - Session sequence of the result event.
   * @returns the occurrence already settled by this exact result event, if any.
   */
  evidenceOfResultEvent(nativeSessionId: string, nativeCallId: string, resultEventSeq: number): ToolEvidenceRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM tool_evidence WHERE lead_session_id = ? AND native_session_id = ? AND native_call_id = ? AND result_event_seq = ? LIMIT 1',
    ).get(this.leadSessionId, nativeSessionId, nativeCallId, resultEventSeq) as Row | undefined
    return row === undefined ? undefined : toolEvidenceOf(row)
  }

  /** Read one durable activation-context snapshot by its activation. */
  activationContextOf(activationId: string): ActivationContextRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM activation_contexts WHERE lead_session_id = ? AND activation_id = ?',
    ).get(this.leadSessionId, activationId) as Row | undefined
    return row === undefined ? undefined : activationContextOf(row)
  }

  /** Read one repair supplement by the real native operation that recorded it. */
  repairSupplementByOperationKey(operationKey: string): RepairSupplementRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM repair_supplements WHERE lead_session_id = ? AND operation_key = ?',
    ).get(this.leadSessionId, operationKey) as Row | undefined
    return row === undefined ? undefined : repairOf(row)
  }

  /**
   * Read the unsettled occurrence of one proven call event inside the transaction.
   *
   * A result may only settle the exact call occurrence the Session log proved:
   * the lookup is scoped to the durable `call_event_seq` the causality proof
   * produced, so a `NULL` call sequence or a different reused identity can
   * never match. A late result continues the attribution its proven call was
   * recorded under, never the attribution the domain happens to have when the
   * result arrives.
   * @param nativeSessionId - Session that issued the call.
   * @param nativeCallId - native call identity.
   * @param callEventSeq - proven Session sequence of the call event.
   * @returns the unsettled call occurrence, or undefined when none exists.
   */
  pendingEvidenceAt(nativeSessionId: string, nativeCallId: string, callEventSeq: number): ToolEvidenceRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM tool_evidence WHERE lead_session_id = ? AND native_session_id = ? AND native_call_id = ? AND call_event_seq = ? AND result_event_seq IS NULL',
    ).get(this.leadSessionId, nativeSessionId, nativeCallId, callEventSeq) as Row | undefined
    return row === undefined ? undefined : toolEvidenceOf(row)
  }

  /** Read one repair supplement by its identity inside the transaction. */
  repairSupplement(supplementId: string): RepairSupplementRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM repair_supplements WHERE lead_session_id = ? AND supplement_id = ?',
    ).get(this.leadSessionId, supplementId) as Row | undefined
    return row === undefined ? undefined : repairOf(row)
  }

  /** Read every repair supplement that refines one continuation, in revision order. */
  repairsOfBase(baseContinuationId: string): readonly RepairSupplementRecord[] {
    const rows = this.database.prepare(
      'SELECT * FROM repair_supplements WHERE lead_session_id = ? AND base_continuation_id = ? ORDER BY revision ASC, created_at ASC',
    ).all(this.leadSessionId, baseContinuationId) as Row[]
    return rows.map(repairOf)
  }

  /** Next monotonic repair revision of one batch. */
  nextRepairRevision(batchId: string): number {
    const row = this.database.prepare(
      'SELECT MAX(revision) AS revision FROM repair_supplements WHERE lead_session_id = ? AND batch_id = ?',
    ).get(this.leadSessionId, batchId) as { revision: number | null } | undefined
    return (row?.revision ?? 0) + 1
  }

  /** Read one large-object reference inside the transaction. */
  artifact(artifactId: string): ArtifactRecord | undefined {
    const row = this.database.prepare(
      'SELECT * FROM artifacts WHERE lead_session_id = ? AND artifact_id = ?',
    ).get(this.leadSessionId, artifactId) as Row | undefined
    return row === undefined ? undefined : artifactOf(row)
  }

  /** Read every large-object reference of this domain inside the transaction. */
  artifacts(): readonly ArtifactRecord[] {
    const rows = this.database.prepare(
      'SELECT * FROM artifacts WHERE lead_session_id = ? ORDER BY created_at ASC, artifact_id ASC',
    ).all(this.leadSessionId) as Row[]
    return rows.map(artifactOf)
  }

  /** Insert one collaboration aggregate. */
  insertCollaboration(record: CollaborationRecord): void {
    this.insert('collaborations', {
      lead_session_id: record.leadSessionId,
      enabled: record.enabled ? 1 : 0,
      state_version: record.stateVersion,
      seq: record.seq,
      epoch: record.epoch,
      phase: record.phase,
      owner_session_id: orNull(record.ownerSessionId),
      active_user_task_id: orNull(record.activeUserTaskId),
      active_batch_id: orNull(record.activeBatchId),
      pending_handoff_id: orNull(record.pendingHandoffId),
      stop_requested: record.stopRequested ? 1 : 0,
      pause_requested: record.pauseRequested ? 1 : 0,
      stop_reason: orNull(record.stopReason),
      pause_reason: orNull(record.pauseReason),
      convergence: record.convergence,
      convergence_reason: orNull(record.convergenceReason),
      reason_code: orNull(record.reasonCode),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Replace the mutable columns of one collaboration aggregate. */
  updateCollaboration(record: CollaborationRecord): void {
    this.update('collaborations', { lead_session_id: record.leadSessionId }, {
      enabled: record.enabled ? 1 : 0,
      state_version: record.stateVersion,
      seq: record.seq,
      epoch: record.epoch,
      phase: record.phase,
      owner_session_id: orNull(record.ownerSessionId),
      active_user_task_id: orNull(record.activeUserTaskId),
      active_batch_id: orNull(record.activeBatchId),
      pending_handoff_id: orNull(record.pendingHandoffId),
      stop_requested: record.stopRequested ? 1 : 0,
      pause_requested: record.pauseRequested ? 1 : 0,
      stop_reason: orNull(record.stopReason),
      pause_reason: orNull(record.pauseReason),
      convergence: record.convergence,
      convergence_reason: orNull(record.convergenceReason),
      reason_code: orNull(record.reasonCode),
      updated_at: record.updatedAt,
    })
  }

  /** Insert one user task. */
  insertUserTask(record: UserTaskRecord): void {
    this.insert('user_tasks', {
      lead_session_id: record.leadSessionId,
      user_task_id: record.userTaskId,
      status: record.status,
      objective: orNull(record.objective),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Update one user task's status. */
  updateUserTaskStatus(userTaskId: string, status: UserTaskRecord['status'], updatedAt: string, objective?: string): void {
    this.update('user_tasks', { lead_session_id: this.leadSessionId, user_task_id: userTaskId }, {
      status,
      updated_at: updatedAt,
      ...objective === undefined ? {} : { objective },
    })
  }

  /** Insert one role binding. */
  insertRoleBinding(record: RoleBindingRecord): void {
    this.insert('role_bindings', {
      lead_session_id: record.leadSessionId,
      native_session_id: record.nativeSessionId,
      role: record.role,
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      activation_id: orNull(record.activationId),
      route_json: jsonText(record.route),
      lifecycle: record.lifecycle,
      bound_at: record.boundAt,
      ended_at: orNull(record.endedAt),
    })
  }

  /** Update one binding's lifecycle. */
  updateRoleBinding(sessionId: NativeSessionId, lifecycle: RoleLifecycle, endedAt: string | null): void {
    this.update('role_bindings', { lead_session_id: this.leadSessionId, native_session_id: sessionId }, {
      lifecycle,
      ended_at: orNull(endedAt),
    })
  }

  /** Update one binding's lifecycle, current activation and route snapshot. */
  updateRoleBindingIdentity(
    sessionId: NativeSessionId,
    fields: {
      readonly lifecycle?: RoleLifecycle
      readonly activationId?: string | null
      readonly route?: ModelRoute
      readonly endedAt?: string | null
    },
  ): void {
    const values: Record<string, SqlValue> = {}
    if (fields.lifecycle !== undefined) values.lifecycle = fields.lifecycle
    if (fields.activationId !== undefined) values.activation_id = orNull(fields.activationId)
    if (fields.route !== undefined) values.route_json = jsonText(fields.route)
    if (fields.endedAt !== undefined) values.ended_at = orNull(fields.endedAt)
    if (Object.keys(values).length === 0) return
    this.update('role_bindings', { lead_session_id: this.leadSessionId, native_session_id: sessionId }, values)
  }

  /** Insert one activation intent. */
  insertActivation(record: ActivationIntentRecord): void {
    this.insert('activation_intents', {
      lead_session_id: record.leadSessionId,
      activation_id: record.activationId,
      native_session_id: record.nativeSessionId,
      source_session_id: record.sourceSessionId,
      role: record.role,
      strategy: record.strategy,
      route_json: jsonText(record.route),
      continuation_id: orNull(record.continuationId),
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      handoff_id: orNull(record.handoffId),
      epoch: record.epoch,
      context_snapshot_id: orNull(record.contextSnapshotId),
      state: record.state,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /**
   * Update one activation intent state.
   * @param activationId - activation to update.
   * @param state - new lifecycle state.
   * @param updatedAt - timestamp.
   * @param epoch - execution generation the state belongs to, when it changed.
   */
  updateActivation(activationId: string, state: ActivationState, updatedAt: string, epoch?: number): void {
    this.update('activation_intents', { lead_session_id: this.leadSessionId, activation_id: activationId }, {
      state,
      updated_at: updatedAt,
      ...epoch === undefined ? {} : { epoch },
    })
  }

  /** Insert one handoff intent. */
  insertHandoff(record: HandoffRecord): void {
    this.insert('handoffs', {
      lead_session_id: record.leadSessionId,
      handoff_id: record.handoffId,
      operation_key: record.operationKey,
      source_session_id: record.sourceSessionId,
      source_role: record.sourceRole,
      kind: record.kind,
      target_session_id: orNull(record.targetSessionId),
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      epoch: record.epoch,
      strategy: record.strategy,
      payload_hash: record.payloadHash,
      message: record.message,
      communication_refs_json: jsonText(record.communicationRefs),
      selected_evidence_refs_json: jsonText(record.selectedEvidenceRefs),
      requested_strategy: orNull(record.requestedStrategy),
      effective_strategy: orNull(record.effectiveStrategy),
      fallback_reason: orNull(record.fallbackReason),
      context_snapshot_id: orNull(record.contextSnapshotId),
      selected_repair_ids_json: jsonText(record.selectedRepairIds),
      phase: record.phase,
      activation_id: orNull(record.activationId),
      continuation_id: orNull(record.continuationId),
      reason: orNull(record.reason),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Replace the mutable columns of one handoff. */
  updateHandoff(record: HandoffRecord): void {
    this.update('handoffs', { lead_session_id: this.leadSessionId, handoff_id: record.handoffId }, {
      target_session_id: orNull(record.targetSessionId),
      epoch: record.epoch,
      strategy: record.strategy,
      phase: record.phase,
      activation_id: orNull(record.activationId),
      continuation_id: orNull(record.continuationId),
      requested_strategy: orNull(record.requestedStrategy),
      effective_strategy: orNull(record.effectiveStrategy),
      fallback_reason: orNull(record.fallbackReason),
      context_snapshot_id: orNull(record.contextSnapshotId),
      selected_repair_ids_json: jsonText(record.selectedRepairIds),
      reason: orNull(record.reason),
      updated_at: record.updatedAt,
    })
  }

  /** Insert one effect journal entry. */
  insertEffect(record: EffectRecord): void {
    this.insert('effects', {
      lead_session_id: record.leadSessionId,
      effect_id: record.effectId,
      operation_key: record.operationKey,
      handoff_id: orNull(record.handoffId),
      activation_id: orNull(record.activationId),
      effect_type: record.effectType,
      target_session_id: orNull(record.targetSessionId),
      expected_epoch: record.expectedEpoch,
      payload_hash: record.payloadHash,
      payload_text: orNull(record.payloadText),
      state: record.state,
      native_receipt: orNull(record.nativeReceipt),
      failure_reason: orNull(record.failureReason),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Replace one effect's durable text payload. */
  updateEffectPayload(effectId: string, payloadText: string): void {
    this.update('effects', { lead_session_id: this.leadSessionId, effect_id: effectId }, { payload_text: payloadText })
  }

  /** Update one effect's durable state. */
  updateEffect(effectId: string, state: EffectState, nativeReceipt: string | null, failureReason: string | null, updatedAt: string): void {
    this.update('effects', { lead_session_id: this.leadSessionId, effect_id: effectId }, {
      state,
      native_receipt: orNull(nativeReceipt),
      failure_reason: orNull(failureReason),
      updated_at: updatedAt,
    })
  }

  /** Insert one communication record. */
  insertCommunication(record: CommunicationRecord): void {
    this.insert('communications', {
      lead_session_id: record.leadSessionId,
      record_id: record.recordId,
      operation_key: record.operationKey,
      source_session_id: record.sourceSessionId,
      source_role: record.sourceRole,
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      seq: record.seq,
      content: record.content,
      tags_json: jsonText(record.tags),
      content_bytes: record.contentBytes,
      integrity: record.integrity,
      scope_tag: record.scopeTag,
      created_at: record.createdAt,
    })
  }

  /** Insert one continuation snapshot. */
  insertContinuation(record: ContinuationRecord): void {
    this.insert('continuations', {
      lead_session_id: record.leadSessionId,
      continuation_id: record.continuationId,
      batch_id: orNull(record.batchId),
      source_session_id: record.sourceSessionId,
      user_task_id: orNull(record.userTaskId),
      version: record.version,
      prompt: record.prompt,
      evidence_refs_json: jsonText(record.evidenceRefs),
      created_by_handoff_id: orNull(record.createdByHandoffId),
      state: record.state,
      state_reason: orNull(record.stateReason),
      superseded_by: orNull(record.supersededBy),
      prompt_bytes: record.promptBytes,
      integrity: record.integrity,
      scope_tag: record.scopeTag,
      created_at: record.createdAt,
      expires_at: orNull(record.expiresAt),
    })
  }

  /**
   * Update one continuation state.
   * @param continuationId - continuation to update.
   * @param state - new publication state.
   * @param stateReason - why it left the previous state, when known.
   * @param supersededBy - replacement version, when superseded.
   */
  updateContinuation(continuationId: string, state: ContinuationState, stateReason?: string | null, supersededBy?: string | null): void {
    this.update('continuations', { lead_session_id: this.leadSessionId, continuation_id: continuationId }, {
      state,
      ...stateReason === undefined ? {} : { state_reason: orNull(stateReason) },
      ...supersededBy === undefined ? {} : { superseded_by: orNull(supersededBy) },
    })
  }

  /** Insert one audit event. */
  insertAuditEvent(record: AuditEventRecord): void {
    this.insert('audit_events', {
      lead_session_id: record.leadSessionId,
      seq: record.seq,
      event_type: record.eventType,
      actor_session_id: orNull(record.actorSessionId),
      handoff_id: orNull(record.handoffId),
      payload_json: record.detail === null || record.detail === undefined ? null : jsonText(record.detail),
      created_at: record.createdAt,
    })
  }

  /** Insert one batch. */
  insertBatch(record: BatchRecord): void {
    this.insert('batches', {
      lead_session_id: record.leadSessionId,
      batch_id: record.batchId,
      user_task_id: record.userTaskId,
      plan_id: orNull(record.planId),
      plan_revision: record.planRevision,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      task_ids_json: jsonText(record.taskIds),
      sidekick_session_id: orNull(record.sidekickSessionId),
      status: record.status,
      definition_kind: record.definitionKind,
      reason: orNull(record.reason),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Replace one batch's contract fields after a legal batch revision. */
  updateBatchContract(record: BatchRecord): void {
    this.update('batches', { lead_session_id: this.leadSessionId, batch_id: String(record.batchId) }, {
      plan_id: orNull(record.planId),
      plan_revision: record.planRevision,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      task_ids_json: jsonText(record.taskIds),
      reason: orNull(record.reason),
      updated_at: record.updatedAt,
    })
  }

  /** Insert one immutable batch-revision snapshot. */
  insertBatchRevision(record: BatchRevisionRecord): void {
    this.insert('batch_revisions', {
      lead_session_id: record.leadSessionId,
      batch_id: record.batchId,
      user_task_id: record.userTaskId,
      plan_id: orNull(record.planId),
      plan_revision: record.planRevision,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      tasks_json: jsonText(record.tasks),
      reason: orNull(record.reason),
      operation_key: orNull(record.operationKey),
      payload_hash: orNull(record.payloadHash),
      created_at: record.createdAt,
    })
  }

  /** Insert one batch–task relation. */
  insertBatchTask(record: BatchTaskRecord): void {
    this.insert('batch_tasks', {
      lead_session_id: record.leadSessionId,
      batch_id: record.batchId,
      plan_task_id: record.planTaskId,
      position: record.position,
      snapshot_json: jsonText(record.snapshot),
    })
  }

  /** Drop every batch–task relation of one batch before a legal revision rewrites them. */
  deleteBatchTasks(batchId: string): void {
    this.database.prepare('DELETE FROM batch_tasks WHERE lead_session_id = ? AND batch_id = ?').run(this.leadSessionId, batchId)
  }

  /** Bind the reserved Sidekick Session of one batch and move it to delegating. */
  updateBatchAssignment(batchId: string, sidekickSessionId: NativeSessionId, status: BatchStatus, updatedAt: string): void {
    this.update('batches', { lead_session_id: this.leadSessionId, batch_id: batchId }, {
      sidekick_session_id: sidekickSessionId,
      status,
      updated_at: updatedAt,
    })
  }

  /** Update one batch's status. */
  updateBatchStatus(batchId: string, status: BatchStatus, updatedAt: string): void {
    this.update('batches', { lead_session_id: this.leadSessionId, batch_id: batchId }, { status, updated_at: updatedAt })
  }

  /** Update one batch's status and sidekick binding. */
  updateBatch(batchId: string, status: BatchStatus, sidekickSessionId: NativeSessionId | null, updatedAt: string): void {
    this.update('batches', { lead_session_id: this.leadSessionId, batch_id: batchId }, {
      status,
      sidekick_session_id: orNull(sidekickSessionId),
      updated_at: updatedAt,
    })
  }

  /** Insert one Global Plan. */
  insertPlan(record: GlobalPlanRecord): void {
    this.insert('plans', {
      lead_session_id: record.leadSessionId,
      plan_id: record.planId,
      user_task_id: record.userTaskId,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      status: record.status,
      reason: orNull(record.reason),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Update one Global Plan's current content revision. */
  updatePlan(record: GlobalPlanRecord): void {
    this.update('plans', { lead_session_id: this.leadSessionId, plan_id: record.planId }, {
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      status: record.status,
      reason: orNull(record.reason),
      updated_at: record.updatedAt,
    })
  }

  /** Update only one plan's status. */
  updatePlanStatus(planId: string, status: PlanStatus, updatedAt: string): void {
    this.update('plans', { lead_session_id: this.leadSessionId, plan_id: planId }, { status, updated_at: updatedAt })
  }

  /** Insert one immutable plan-revision snapshot. */
  insertPlanRevision(record: PlanRevisionRecord): void {
    this.insert('plan_revisions', {
      lead_session_id: record.leadSessionId,
      plan_id: record.planId,
      user_task_id: record.userTaskId,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      tasks_json: jsonText(record.tasks),
      status: record.status,
      reason: orNull(record.reason),
      operation_key: orNull(record.operationKey),
      payload_hash: orNull(record.payloadHash),
      created_at: record.createdAt,
    })
  }

  /** Insert one plan task. */
  insertPlanTask(record: PlanTaskRecord): void {
    this.insert('plan_tasks', {
      lead_session_id: record.leadSessionId,
      plan_task_id: record.planTaskId,
      plan_id: record.planId,
      user_task_id: record.userTaskId,
      title: record.title,
      description: record.description,
      assignee: record.assignee,
      depends_on_json: jsonText(record.dependsOn),
      criteria_json: jsonText(record.criteria),
      status: record.status,
      revision: record.revision,
      content_revision: numberOrNull(record.contentRevision),
      position: record.position,
      superseded_by: orNull(record.supersededBy),
      updated_at: record.updatedAt,
    })
  }

  /** Update one plan task's content and status. */
  updatePlanTask(record: PlanTaskRecord): void {
    this.update('plan_tasks', { lead_session_id: this.leadSessionId, plan_id: record.planId, plan_task_id: String(record.planTaskId) }, {
      title: record.title,
      description: record.description,
      assignee: record.assignee,
      depends_on_json: jsonText(record.dependsOn),
      criteria_json: jsonText(record.criteria),
      status: record.status,
      revision: record.revision,
      content_revision: numberOrNull(record.contentRevision),
      position: record.position,
      superseded_by: orNull(record.supersededBy),
      updated_at: record.updatedAt,
    })
  }

  /** Update only one plan task's status and revision. */
  updatePlanTaskStatus(planId: string, planTaskId: string, status: PlanTaskStatus, revision: number, updatedAt: string): void {
    this.update('plan_tasks', { lead_session_id: this.leadSessionId, plan_id: planId, plan_task_id: planTaskId }, { status, revision, updated_at: updatedAt })
  }

  /** Insert one acceptance conclusion. */
  insertAcceptance(record: AcceptanceRecord): void {
    this.insert('acceptances', {
      lead_session_id: record.leadSessionId,
      acceptance_id: record.acceptanceId,
      kind: record.kind,
      user_task_id: record.userTaskId,
      batch_id: orNull(record.batchId),
      plan_id: orNull(record.planId),
      plan_revision: record.planRevision,
      batch_revision: record.batchRevision,
      revision: record.revision,
      verdict: record.verdict,
      criteria_json: jsonText(record.criteria),
      task_content_json: record.taskContent === undefined || record.taskContent === null ? null : jsonText(record.taskContent),
      note: orNull(record.note),
      summary: orNull(record.summary),
      operation_key: orNull(record.operationKey),
      payload_hash: orNull(record.payloadHash),
      source_session_id: record.sourceSessionId,
      created_at: record.createdAt,
    })
  }

  /** Insert one recorded task-progress transition. */
  insertTaskProgress(record: TaskProgressRecord): void {
    this.insert('task_progress', {
      lead_session_id: record.leadSessionId,
      operation_key: record.operationKey,
      plan_id: record.planId,
      plan_task_id: record.planTaskId,
      batch_id: orNull(record.batchId),
      from_status: record.fromStatus,
      to_status: record.toStatus,
      actor_session_id: record.actorSessionId,
      actor_role: record.actorRole,
      note: orNull(record.note),
      evidence_refs_json: jsonText(record.evidenceRefs),
      batch_revision: record.batchRevision,
      task_revision: record.taskRevision,
      content_revision: numberOrNull(record.contentRevision),
      payload_hash: record.payloadHash,
      created_at: record.createdAt,
    })
  }

  /** Insert one approval metadata record (association/audit only). */
  insertApproval(record: ApprovalRequestMetadata): void {
    this.insert('approvals', {
      lead_session_id: record.leadSessionId,
      approval_id: record.approvalId,
      native_request_id: orNull(record.nativeRequestId),
      request_seq: record.requestSeq,
      native_approval_id: record.nativeApprovalId,
      source_session_id: record.sourceSessionId,
      role: record.role,
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      epoch: record.epoch,
      operation_fingerprint: record.operationFingerprint,
      operation_summary: record.operationSummary,
      state: record.state,
      title: record.title,
      summary: record.summary,
      activation_id: orNull(record.activationId),
      tool_name: record.toolName,
      call_id: orNull(record.callId),
      native_turn: orNull(record.nativeTurn),
      state_updated_at: record.stateUpdatedAt,
      decision_command_id: orNull(record.decisionCommandId),
      decided_at: orNull(record.decidedAt),
      created_at: record.createdAt,
    })
  }

  /**
   * Advance one approval record to its next durable state.
   * @param approvalId - approval identity.
   * @param state - next state.
   * @param stateUpdatedAt - UTC ISO settlement time.
   * @param decisionCommandId - control command that decided it, when one did.
   * @param decidedAt - UTC ISO decision time, when one settled it.
   */
  updateApprovalState(
    approvalId: string,
    state: ApprovalRequestMetadata['state'],
    stateUpdatedAt: string,
    decisionCommandId: string | null = null,
    decidedAt: string | null = null,
  ): void {
    this.update('approvals', { lead_session_id: this.leadSessionId, approval_id: approvalId }, {
      state,
      state_updated_at: stateUpdatedAt,
      decision_command_id: orNull(decisionCommandId),
      decided_at: orNull(decidedAt),
    })
  }

  /** Read one approval record inside the transaction. */
  approval(approvalId: string): ApprovalRequestMetadata | undefined {
    const row = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ? AND approval_id = ?').get(this.leadSessionId, approvalId) as Row | undefined
    return row === undefined ? undefined : approvalOf(row)
  }

  /**
   * Read one approval record by its historical native association.
   *
   * The association is the asker's Call ID (or the literal `request`), which is
   * not unique across requests; only audit and migration checks may use it.
   * @param nativeApprovalId - historical association value.
   * @returns the newest matching record, when one exists.
   */
  approvalByNative(nativeApprovalId: string): ApprovalRequestMetadata | undefined {
    const row = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ? AND native_approval_id = ? ORDER BY created_at DESC LIMIT 1').get(this.leadSessionId, nativeApprovalId) as Row | undefined
    return row === undefined ? undefined : approvalOf(row)
  }

  /**
   * Read one approval record by its native occurrence identity.
   * @param nativeRequestId - service-issued `ApprovalRequestId` of the ask.
   * @returns the record, when this domain recorded that occurrence.
   */
  approvalByNativeRequest(nativeRequestId: string): ApprovalRequestMetadata | undefined {
    const row = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ? AND native_request_id = ?').get(this.leadSessionId, nativeRequestId) as Row | undefined
    return row === undefined ? undefined : approvalOf(row)
  }

  /** List the approvals of one domain in one state. */
  approvalsInState(state: ApprovalRequestMetadata['state']): readonly ApprovalRequestMetadata[] {
    const rows = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ? AND state = ? ORDER BY created_at ASC, approval_id ASC').all(this.leadSessionId, state) as Row[]
    return rows.map(approvalOf)
  }

  /** Insert one control command record. */
  insertControlCommand(record: ControlCommandRecord): void {
    this.insert('control_commands', {
      lead_session_id: record.leadSessionId,
      command_id: record.commandId,
      kind: record.kind,
      payload_hash: record.payloadHash,
      state: record.state,
      reason_code: orNull(record.reasonCode),
      message: orNull(record.message),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Read one control command by identity. */
  controlCommand(commandId: string): ControlCommandRecord | undefined {
    const row = this.database.prepare('SELECT * FROM control_commands WHERE lead_session_id = ? AND command_id = ?').get(this.leadSessionId, commandId) as Row | undefined
    return row === undefined ? undefined : controlCommandOf(row)
  }

  /** Insert one steering record and return its ordinal inside the task. */
  insertSteering(record: SteeringRecord): void {
    this.insert('steering_records', {
      lead_session_id: record.leadSessionId,
      steering_id: record.steeringId,
      user_task_id: record.userTaskId,
      ordinal: record.ordinal,
      text_hash: record.textHash,
      text: record.text,
      state: record.state,
      epoch: record.epoch,
      created_at: record.createdAt,
    })
  }

  /** List the steering records of one user task in order. */
  steeringOfTask(userTaskId: string): readonly SteeringRecord[] {
    const rows = this.database.prepare('SELECT * FROM steering_records WHERE lead_session_id = ? AND user_task_id = ? ORDER BY ordinal ASC').all(this.leadSessionId, userTaskId) as Row[]
    return rows.map(steeringOf)
  }

  /** Insert one recovery case. */
  insertRecoveryCase(record: RecoveryCaseRecord): void {
    this.insert('recovery_cases', {
      lead_session_id: record.leadSessionId,
      case_id: record.caseId,
      state_version: record.stateVersion,
      phase: record.phase,
      convergence: record.convergence,
      reason_code: record.reasonCode,
      summary_json: record.summaryJson,
      state: record.state,
      confirmation_command_id: orNull(record.confirmationCommandId),
      confirmation_note: orNull(record.confirmationNote),
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
  }

  /** Read one recovery case. */
  recoveryCase(caseId: string): RecoveryCaseRecord | undefined {
    const row = this.database.prepare('SELECT * FROM recovery_cases WHERE lead_session_id = ? AND case_id = ?').get(this.leadSessionId, caseId) as Row | undefined
    return row === undefined ? undefined : recoveryCaseOf(row)
  }

  /** List recovery cases in one durable state inside the transaction. */
  recoveryCasesInState(state: RecoveryCaseRecord['state']): readonly RecoveryCaseRecord[] {
    const rows = this.database.prepare('SELECT * FROM recovery_cases WHERE lead_session_id = ? AND state = ? ORDER BY created_at ASC, case_id ASC').all(this.leadSessionId, state) as Row[]
    return rows.map(recoveryCaseOf)
  }

  /** List the open recovery cases of one domain. */
  openRecoveryCases(): readonly RecoveryCaseRecord[] {
    const rows = this.database.prepare("SELECT * FROM recovery_cases WHERE lead_session_id = ? AND state IN ('open','awaiting-user') ORDER BY created_at ASC").all(this.leadSessionId) as Row[]
    return rows.map(recoveryCaseOf)
  }

  /** Advance one recovery case to its next durable state. */
  updateRecoveryCase(caseId: string, change: { state: RecoveryCaseRecord['state']; updatedAt: string; confirmationCommandId?: string | null; confirmationNote?: string | null }): void {
    this.update('recovery_cases', { lead_session_id: this.leadSessionId, case_id: caseId }, {
      state: change.state,
      updated_at: change.updatedAt,
      confirmation_command_id: orNull(change.confirmationCommandId ?? null),
      confirmation_note: orNull(change.confirmationNote ?? null),
    })
  }

  /** Insert or replace one role's routing preference. */
  upsertRouteOverride(record: RouteOverrideRecord): void {
    this.database.prepare(`INSERT INTO route_overrides
      (lead_session_id, role, provider, model, reasoning_effort, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(lead_session_id, role) DO UPDATE SET
        provider = excluded.provider,
        model = excluded.model,
        reasoning_effort = excluded.reasoning_effort,
        updated_at = excluded.updated_at
    `).run(record.leadSessionId, record.role, record.provider, record.model, record.reasoningEffort, record.updatedAt)
  }

  /** Insert one Runtime intervention record. */
  insertIntervention(record: RuntimeInterventionRecord): void {
    this.insert('runtime_interventions', {
      lead_session_id: record.leadSessionId,
      intervention_id: record.interventionId,
      fault: record.fault,
      scope_key: record.scopeKey,
      trigger_json: record.triggerJson,
      action: record.action,
      state: record.state,
      created_at: record.createdAt,
    })
  }

  /** List the interventions of one fault scope in order. */
  interventionsOf(scopeKey: string, fault: RuntimeFaultClass): readonly RuntimeInterventionRecord[] {
    const rows = this.database.prepare('SELECT * FROM runtime_interventions WHERE lead_session_id = ? AND fault = ? AND scope_key = ? ORDER BY created_at ASC').all(this.leadSessionId, fault, scopeKey) as Row[]
    return rows.map(interventionOf)
  }

  /** Insert one repair supplement (contract groundwork for M4). */
  insertRepairSupplement(record: RepairSupplementRecord): void {
    this.insert('repair_supplements', {
      lead_session_id: record.leadSessionId,
      supplement_id: record.supplementId,
      batch_id: orNull(record.batchId),
      source_session_id: record.sourceSessionId,
      base_continuation_id: orNull(record.baseContinuationId),
      user_task_id: orNull(record.userTaskId),
      revision: record.revision,
      facts: record.facts,
      evidence_refs_json: jsonText(record.evidenceRefs),
      base_continuation_version: record.baseContinuationVersion,
      operation_key: orNull(record.operationKey),
      payload_hash: orNull(record.payloadHash),
      base_batch_id: orNull(record.baseBatchId),
      base_user_task_id: orNull(record.baseUserTaskId),
      base_source_session_id: orNull(record.baseSourceSessionId),
      scope_tag: record.scopeTag,
      facts_bytes: record.factsBytes,
      created_at: record.createdAt,
    })
  }

  /**
   * Insert one indexed raw tool evidence occurrence.
   *
   * A repeated call event for the same occurrence is ignored, so a replayed or
   * duplicated native event never rewrites what the first observation recorded.
   * @param record - indexed occurrence.
   */
  insertToolEvidence(record: ToolEvidenceRecord): void {
    this.database.prepare(`INSERT INTO tool_evidence (
        lead_session_id, evidence_id, native_session_id, native_call_id, root_call_id, parent_call_id, sub_call_id,
        call_event_seq, result_event_seq, occurrence_seq, tool_name, category, arguments_json, result_json, error_text,
        result_status, completeness, content_hash, bytes, source_role, user_task_id, batch_id, activation_id,
        origin_known, causal_verified, observed_plan_revision, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (lead_session_id, native_session_id, native_call_id, occurrence_seq) DO NOTHING`).run(
      record.leadSessionId,
      record.evidenceId,
      record.nativeSessionId,
      record.nativeCallId,
      orNull(record.rootCallId),
      orNull(record.parentCallId),
      orNull(record.subCallId),
      record.callEventSeq,
      record.resultEventSeq,
      record.occurrenceSeq,
      record.toolName,
      record.category,
      orNull(record.argumentsJson),
      orNull(record.resultJson),
      orNull(record.errorText),
      record.resultStatus,
      record.completeness,
      orNull(record.contentHash),
      record.bytes,
      orNull(record.sourceRole),
      orNull(record.userTaskId),
      orNull(record.batchId),
      orNull(record.activationId),
      record.originKnown ? 1 : 0,
      record.causalVerified === true ? 1 : 0,
      record.observedPlanRevision ?? null,
      record.createdAt,
      record.updatedAt,
    )
  }

  /**
   * Record the settle event of one evidence occurrence.
   *
   * The settle creates the occurrence when the result arrived before its call
   * event, and otherwise fills the settlement exactly once: a repeated or late
   * result never rewrites a recorded outcome, and a late call event never
   * downgrades a settled occurrence back to `pending`.
   * @param record - settled evidence record.
   */
  settleToolEvidence(record: ToolEvidenceRecord): void {
    this.database.prepare(`INSERT INTO tool_evidence (
        lead_session_id, evidence_id, native_session_id, native_call_id, root_call_id, parent_call_id, sub_call_id,
        call_event_seq, result_event_seq, occurrence_seq, tool_name, category, arguments_json, result_json, error_text,
        result_status, completeness, content_hash, bytes, source_role, user_task_id, batch_id, activation_id,
        origin_known, causal_verified, observed_plan_revision, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (lead_session_id, native_session_id, native_call_id, occurrence_seq) DO UPDATE SET
        result_event_seq = excluded.result_event_seq,
        result_json = excluded.result_json,
        error_text = excluded.error_text,
        result_status = excluded.result_status,
        completeness = excluded.completeness,
        content_hash = excluded.content_hash,
        bytes = excluded.bytes,
        causal_verified = excluded.causal_verified,
        updated_at = excluded.updated_at
      WHERE tool_evidence.result_event_seq IS NULL`).run(
      record.leadSessionId,
      record.evidenceId,
      record.nativeSessionId,
      record.nativeCallId,
      orNull(record.rootCallId),
      orNull(record.parentCallId),
      orNull(record.subCallId),
      record.callEventSeq,
      record.resultEventSeq,
      record.occurrenceSeq,
      record.toolName,
      record.category,
      orNull(record.argumentsJson),
      orNull(record.resultJson),
      orNull(record.errorText),
      record.resultStatus,
      record.completeness,
      orNull(record.contentHash),
      record.bytes,
      orNull(record.sourceRole),
      orNull(record.userTaskId),
      orNull(record.batchId),
      orNull(record.activationId),
      record.originKnown ? 1 : 0,
      record.causalVerified === true ? 1 : 0,
      record.observedPlanRevision ?? null,
      record.createdAt,
      record.updatedAt,
    )
  }
  /** Insert one durable activation-context snapshot. */
  insertActivationContext(record: ActivationContextRecord): void {
    this.insert('activation_contexts', {
      lead_session_id: record.leadSessionId,
      context_id: record.contextId,
      activation_id: record.activationId,
      requested_strategy: record.requestedStrategy,
      effective_strategy: record.effectiveStrategy,
      fallback_reason: orNull(record.fallbackReason),
      continuation_id: orNull(record.continuationId),
      continuation_version: record.continuationVersion,
      repair_ids_json: jsonText(record.repairIds),
      content_hash: record.contentHash,
      budget_json: record.budgetJson,
      created_at: record.createdAt,
    })
  }

  /** Insert one large-object reference. */
  insertArtifact(record: ArtifactRecord): void {
    this.insert('artifacts', {
      lead_session_id: record.leadSessionId,
      artifact_id: record.artifactId,
      content_hash: record.contentHash,
      bytes: record.bytes,
      relative_path: record.relativePath,
      media_type: orNull(record.mediaType),
      state: record.state,
      created_at: record.createdAt,
    })
  }

  /** Update one large-object integrity state. */
  updateArtifactState(artifactId: string, state: ArtifactRecord['state']): void {
    this.update('artifacts', { lead_session_id: this.leadSessionId, artifact_id: artifactId }, { state })
  }

  /** Insert one row from a column map. Table and column names are code constants, never input. */
  private insert(table: string, values: Record<string, SqlValue>): void {
    const columns = Object.keys(values)
    const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    this.database.prepare(sql).run(...columns.map(column => values[column] as SqlValue))
  }

  /** Update one row selected by a code-constant key map. */
  private update(table: string, key: Record<string, SqlValue>, values: Record<string, SqlValue>): void {
    const assignments = Object.keys(values)
    const predicates = Object.keys(key)
    const sql = `UPDATE ${table} SET ${assignments.map(column => `${column} = ?`).join(', ')} WHERE ${predicates.map(column => `${column} = ?`).join(' AND ')}`
    this.database.prepare(sql).run(
      ...assignments.map(column => values[column] as SqlValue),
      ...predicates.map(column => key[column] as SqlValue),
    )
  }
}

/** Re-export the branded-row helper for tests that assert stored identities. */
export { brandAs, numberOrNull }
