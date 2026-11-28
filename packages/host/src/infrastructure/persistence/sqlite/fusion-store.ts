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
 * @module @dsh-fusion-mode/host/infrastructure/persistence/sqlite/fusion-store
 */

import type { SQLInputValue } from 'node:sqlite'
import type {
  AcceptanceRecord,
  ActivationIntentRecord,
  ActivationState,
  ApprovalRequestMetadata,
  AuditEventRecord,
  BatchRecord,
  BatchStatus,
  CollaborationRecord,
  CommunicationRecord,
  ContinuationRecord,
  ContinuationState,
  EffectRecord,
  EffectState,
  EffectType,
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
  PlanStatus,
  PlanTaskRecord,
  PlanTaskStatus,
  RepairSupplementRecord,
  RoleBindingRecord,
  RoleLifecycle,
  UserTaskId,
  UserTaskRecord,
} from '@dsh-fusion-mode/contracts'
import { brandAs } from '@dsh-fusion-mode/contracts'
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
function maybeText(row: Row, key: string): string | null {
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
    stopReason: maybeText(row, 'stop_reason'),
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
    planRevision: integer(row, 'plan_revision'),
    revision: integer(row, 'revision'),
    objective: text(row, 'objective'),
    constraints: json<readonly string[]>(row, 'constraints_json'),
    criteria: json<readonly unknown[]>(row, 'criteria_json'),
    taskIds: json<readonly string[]>(row, 'task_ids_json') as BatchRecord['taskIds'],
    sidekickSessionId: maybeText(row, 'sidekick_session_id') as NativeSessionId | null,
    status: text(row, 'status') as BatchStatus,
    createdAt: text(row, 'created_at'),
    updatedAt: text(row, 'updated_at'),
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
    criteria: json<readonly unknown[]>(row, 'criteria_json'),
    status: text(row, 'status') as PlanStatus,
    updatedAt: text(row, 'updated_at'),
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
    criteria: json<readonly unknown[]>(row, 'criteria_json'),
    status: text(row, 'status') as PlanTaskStatus,
  }
}

/** Map an acceptance row. */
function acceptanceOf(row: Row): AcceptanceRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    acceptanceId: text(row, 'acceptance_id'),
    userTaskId: brandAs<'UserTaskId'>(text(row, 'user_task_id')),
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    revision: integer(row, 'revision'),
    verdict: text(row, 'verdict') as AcceptanceRecord['verdict'],
    criteria: json<readonly unknown[]>(row, 'criteria_json'),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    createdAt: text(row, 'created_at'),
  }
}

/** Map an approval-metadata row. */
function approvalOf(row: Row): ApprovalRequestMetadata {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(text(row, 'lead_session_id')),
    approvalId: text(row, 'approval_id'),
    nativeApprovalId: text(row, 'native_approval_id'),
    sourceSessionId: brandAs<'NativeSessionId'>(text(row, 'source_session_id')),
    role: text(row, 'role') as FusionRole,
    userTaskId: maybeText(row, 'user_task_id') as UserTaskId | null,
    batchId: maybeText(row, 'batch_id') as BatchRecord['batchId'] | null,
    epoch: integer(row, 'epoch'),
    operationFingerprint: text(row, 'operation_fingerprint'),
    state: text(row, 'state') as ApprovalRequestMetadata['state'],
    title: text(row, 'title'),
    summary: text(row, 'summary'),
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

  /** Read one domain's plan tasks. */
  listPlanTasks(leadSessionId: LeadSessionId): readonly PlanTaskRecord[] {
    const rows = this.database.prepare('SELECT * FROM plan_tasks WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(planTaskOf)
  }

  /** Read one domain's acceptances. */
  listAcceptances(leadSessionId: LeadSessionId): readonly AcceptanceRecord[] {
    const rows = this.database.prepare('SELECT * FROM acceptances WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(acceptanceOf)
  }

  /** Read one domain's approval metadata. */
  listApprovals(leadSessionId: LeadSessionId): readonly ApprovalRequestMetadata[] {
    const rows = this.database.prepare('SELECT * FROM approvals WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(approvalOf)
  }

  /** Read one domain's repair supplements. */
  listRepairSupplements(leadSessionId: LeadSessionId): readonly RepairSupplementRecord[] {
    const rows = this.database.prepare('SELECT * FROM repair_supplements WHERE lead_session_id = ?').all(leadSessionId) as Row[]
    return rows.map(repairOf)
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
      stop_reason: orNull(record.stopReason),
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
      stop_reason: orNull(record.stopReason),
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
      created_at: record.createdAt,
      expires_at: orNull(record.expiresAt),
    })
  }

  /** Update one continuation state. */
  updateContinuation(continuationId: string, state: ContinuationState): void {
    this.update('continuations', { lead_session_id: this.leadSessionId, continuation_id: continuationId }, { state })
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
      plan_revision: record.planRevision,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),
      criteria_json: jsonText(record.criteria),
      task_ids_json: jsonText(record.taskIds),
      sidekick_session_id: orNull(record.sidekickSessionId),
      status: record.status,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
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

  /** Insert one Global Plan (contract groundwork for M5). */
  insertPlan(record: GlobalPlanRecord): void {
    this.insert('plans', {
      lead_session_id: record.leadSessionId,
      plan_id: record.planId,
      user_task_id: record.userTaskId,
      revision: record.revision,
      objective: record.objective,
      constraints_json: jsonText(record.constraints),      status: record.status,
      updated_at: record.updatedAt,
    })
  }

  /** Insert one plan task (contract groundwork for M5). */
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
    })
  }

  /** Insert one acceptance conclusion (contract groundwork for M5). */
  insertAcceptance(record: AcceptanceRecord): void {
    this.insert('acceptances', {
      lead_session_id: record.leadSessionId,
      acceptance_id: record.acceptanceId,
      user_task_id: record.userTaskId,
      batch_id: orNull(record.batchId),
      revision: record.revision,
      verdict: record.verdict,
      criteria_json: jsonText(record.criteria),
      source_session_id: record.sourceSessionId,
      created_at: record.createdAt,
    })
  }

  /** Insert one approval metadata record (association/audit only). */
  insertApproval(record: ApprovalRequestMetadata): void {
    this.insert('approvals', {
      lead_session_id: record.leadSessionId,
      approval_id: record.approvalId,
      native_approval_id: record.nativeApprovalId,
      source_session_id: record.sourceSessionId,
      role: record.role,
      user_task_id: orNull(record.userTaskId),
      batch_id: orNull(record.batchId),
      epoch: record.epoch,
      operation_fingerprint: record.operationFingerprint,
      state: record.state,
      title: record.title,
      summary: record.summary,
      created_at: record.createdAt,
    })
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
      created_at: record.createdAt,
    })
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
