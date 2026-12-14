/**
 * Durable repository behaviour over a real `node:sqlite` database.
 *
 * Every read and write below runs against an actual migrated Fusion database;
 * no statement is mocked. The spec covers the scoped readers and writers the
 * coordinator uses, the conservative startup recovery branches that convert
 * durable facts into frozen outcomes, and the recovery-authority predicate
 * that decides which unknown identities still block convergence.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ActivationIntentRecord,
  BatchRecord,
  CommunicationRecord,
  ContinuationRecord,
  GlobalPlanRecord,
  HandoffRecord,
  LeadSessionId,
  PlanTaskRecord,
  RoleBindingRecord,
  ToolEvidenceRecord,
  UserTaskRecord,
} from '../../packages/contracts/src/index.ts'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { deriveEffectKey } from '../../packages/host/src/domain/identity.ts'
import { recoveryAuthority } from '../../packages/host/src/domain/recovery-facts.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, maybeText, toolEvidenceOf } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { MIGRATIONS, runMigrations } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'
import { recoverDomain, recoverFusionState } from '../../packages/host/src/infrastructure/persistence/sqlite/recovery.ts'
import { DatabaseSync } from 'node:sqlite'

const dirs: string[] = []
const handles: FusionDatabase[] = []

function world(): { database: FusionDatabase; store: FusionStore; lead: LeadSessionId } {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-store-m8e-'))
  dirs.push(dir)
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  handles.push(database)
  return { database, store: new FusionStore(database), lead: brandAs<'LeadSessionId'>('lead-1') }
}

afterEach(() => {
  while (handles.length > 0) {
    try {
      handles.pop()!.close()
    } catch {
      // already closed
    }
  }
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function openWorldDatabase(path: string): FusionDatabase {
  const database = FusionDatabase.open({ path })
  handles.push(database)
  return database
}

const at = '2026-12-13T00:00:00.000Z'

const collaboration = (lead: string, over: Record<string, unknown> = {}) => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  enabled: true,
  stateVersion: 1,
  seq: 1,
  epoch: 1,
  phase: 'lead-active' as const,
  ownerSessionId: brandAs<'NativeSessionId'>(lead),
  activeUserTaskId: null,
  activeBatchId: null,
  pendingHandoffId: null,
  stopRequested: false,
  pauseRequested: false,
  stopReason: null,
  pauseReason: null,
  convergence: 'idle' as const,
  convergenceReason: null,
  reasonCode: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const bindingRecord = (lead: string, native: string, over: Partial<RoleBindingRecord> = {}): RoleBindingRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  nativeSessionId: brandAs<'NativeSessionId'>(native),
  role: 'lead',
  userTaskId: null,
  batchId: null,
  activationId: null,
  route: { provider: 'p', model: 'm' },
  lifecycle: 'live',
  boundAt: at,
  endedAt: null,
  ...over,
})

const userTaskRecord = (lead: string, over: Partial<UserTaskRecord> = {}): UserTaskRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  userTaskId: brandAs<'UserTaskId'>('task-1'),
  status: 'active',
  objective: 'deliver',
  createdAt: at,
  updatedAt: at,
  ...over,
})

const activationRecord = (lead: string, over: Partial<ActivationIntentRecord> = {}): ActivationIntentRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  activationId: brandAs<'ActivationId'>('act-1'),
  nativeSessionId: brandAs<'NativeSessionId'>('sk-1'),
  sourceSessionId: brandAs<'NativeSessionId'>(lead),
  role: 'sidekick',
  strategy: 'fresh',
  route: { provider: 'p', model: 'm' },
  continuationId: null,
  userTaskId: null,
  batchId: null,
  handoffId: null,
  epoch: 1,
  contextSnapshotId: null,
  state: 'prepared',
  createdAt: at,
  updatedAt: at,
  ...over,
})

const handoffRecord = (lead: string, over: Partial<HandoffRecord> = {}): HandoffRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  handoffId: brandAs<'HandoffId'>('handoff-1'),
  operationKey: brandAs<'OperationKey'>('op-1'),
  sourceSessionId: brandAs<'NativeSessionId'>(lead),
  sourceRole: 'lead',
  kind: 'delegate',
  targetSessionId: null,
  userTaskId: null,
  batchId: null,
  epoch: 1,
  strategy: 'fresh',
  payloadHash: 'hash',
  message: 'do it',
  communicationRefs: [],
  selectedEvidenceRefs: [],
  requestedStrategy: 'fresh',
  effectiveStrategy: 'fresh',
  fallbackReason: null,
  contextSnapshotId: null,
  selectedRepairIds: [],
  phase: 'prepared',
  activationId: null,
  continuationId: null,
  reason: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const effectRecord = (lead: string, over: Record<string, unknown> = {}) => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  effectId: brandAs<'EffectId'>('effect-1'),
  operationKey: brandAs<'OperationKey'>('op-1'),
  handoffId: null,
  activationId: null,
  effectType: 'start-activation' as const,
  targetSessionId: brandAs<'NativeSessionId'>('sk-1'),
  expectedEpoch: 1,
  payloadHash: 'hash',
  payloadText: null,
  state: 'intended' as const,
  nativeReceipt: null,
  failureReason: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const communicationRecord = (lead: string, over: Partial<CommunicationRecord> = {}): CommunicationRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  recordId: brandAs<'CommunicationId'>('comm_1'),
  operationKey: brandAs<'OperationKey'>('op-comm-1'),
  sourceSessionId: brandAs<'NativeSessionId'>(lead),
  sourceRole: 'lead',
  userTaskId: null,
  batchId: null,
  seq: 1,
  content: 'the first note',
  tags: ['design'],
  contentBytes: 14,
  integrity: 'full',
  scopeTag: 'abcdef012345',
  createdAt: at,
  ...over,
})

const continuationRecord = (lead: string, over: Partial<ContinuationRecord> = {}): ContinuationRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  continuationId: brandAs<'ContinuationId'>('cont-1'),
  batchId: brandAs<'BatchId'>('batch-1'),
  sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
  userTaskId: null,
  version: 1,
  prompt: 'successor context',
  evidenceRefs: [],
  createdByHandoffId: null,
  state: 'valid',
  stateReason: null,
  supersededBy: null,
  promptBytes: 17,
  integrity: 'full',
  scopeTag: 'abcdef012345',
  createdAt: at,
  expiresAt: null,
  ...over,
})

const planRecord = (lead: string, over: Partial<GlobalPlanRecord> = {}): GlobalPlanRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  planId: 'plan-1',
  userTaskId: brandAs<'UserTaskId'>('task-1'),
  revision: 1,
  objective: 'ship',
  constraints: [],
  criteria: [],
  status: 'active',
  reason: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const planTaskRecord = (lead: string, over: Partial<PlanTaskRecord> = {}): PlanTaskRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  planTaskId: brandAs<'PlanTaskId'>('T1'),
  planId: 'plan-1',
  userTaskId: brandAs<'UserTaskId'>('task-1'),
  title: 'one',
  description: '',
  assignee: 'lead',
  dependsOn: [],
  criteria: [],
  status: 'pending',
  revision: 1,
  contentRevision: 1,
  position: 0,
  supersededBy: null,
  updatedAt: at,
  ...over,
})

const batchRecord = (lead: string, over: Partial<BatchRecord> = {}): BatchRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  batchId: brandAs<'BatchId'>('batch-1'),
  userTaskId: brandAs<'UserTaskId'>('task-1'),
  planId: null,
  planRevision: 0,
  revision: 1,
  objective: 'do it',
  constraints: [],
  criteria: [],
  taskIds: [],
  sidekickSessionId: null,
  status: 'active',
  definitionKind: 'minimal',
  reason: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const evidenceRecord = (lead: string, over: Partial<ToolEvidenceRecord> = {}): ToolEvidenceRecord => ({
  leadSessionId: brandAs<'LeadSessionId'>(lead),
  evidenceId: 'ev-1',
  nativeSessionId: brandAs<'NativeSessionId'>('sk-1'),
  nativeCallId: 'call-1',
  rootCallId: 'root-1',
  parentCallId: null,
  subCallId: null,
  callEventSeq: 5,
  resultEventSeq: null,
  occurrenceSeq: 5,
  toolName: 'bash',
  category: 'work',
  argumentsJson: '{"command":"pnpm test"}',
  resultJson: null,
  errorText: null,
  resultStatus: 'pending',
  completeness: 'full',
  contentHash: null,
  bytes: 0,
  sourceRole: 'sidekick',
  userTaskId: null,
  batchId: null,
  activationId: null,
  originKnown: true,
  causalVerified: false,
  observedPlanRevision: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

describe('row mapping guards', () => {
  it('maps a fabricated evidence row with no causal proof to causalVerified false', () => {
    const row = (causalVerified: unknown) => ({
      lead_session_id: 'lead-1',
      evidence_id: 'ev-fabricated',
      native_session_id: 'sk-1',
      native_call_id: 'call-1',
      root_call_id: null,
      parent_call_id: null,
      sub_call_id: null,
      call_event_seq: 1,
      result_event_seq: 2,
      occurrence_seq: 1,
      tool_name: 'bash',
      category: 'work',
      arguments_json: null,
      result_json: null,
      error_text: null,
      result_status: 'success',
      completeness: 'full',
      content_hash: null,
      bytes: 0,
      source_role: null,
      user_task_id: null,
      batch_id: null,
      activation_id: null,
      origin_known: 1,
      causal_verified: causalVerified,
      observed_plan_revision: null,
      created_at: at,
      updated_at: at,
    })
    // A NULL/absent proof column is read as "not causally verified", never as true.
    expect(toolEvidenceOf(row(null)).causalVerified).toBe(false)
    expect(toolEvidenceOf(row(undefined)).causalVerified).toBe(false)
    expect(toolEvidenceOf(row(0)).causalVerified).toBe(false)
    expect(toolEvidenceOf(row(1)).causalVerified).toBe(true)
  })

  it('normalizes absent, null and present text columns', () => {
    expect(maybeText({} as never, 'missing')).toBeNull()
    expect(maybeText({ column: null } as never, 'column')).toBeNull()
    expect(maybeText({ column: 'value' } as never, 'column')).toBe('value')
  })
})

describe('scoped repository readers', () => {
  it('reads every durable record family inside one domain', () => {
    const { store, lead } = world()
    const leadId = String(lead)
    store.transaction(lead, tx => {
      tx.insertCollaboration(collaboration(leadId))
      tx.insertUserTask(userTaskRecord(leadId))
      tx.insertRoleBinding(bindingRecord(leadId, leadId))
      tx.insertRoleBinding(bindingRecord(leadId, 'sk-1', { role: 'sidekick', batchId: brandAs<'BatchId'>('batch-1'), activationId: brandAs<'ActivationId'>('act-1') }))
      tx.insertActivation(activationRecord(leadId, { batchId: brandAs<'BatchId'>('batch-1'), handoffId: brandAs<'HandoffId'>('handoff-1') }))
      tx.insertHandoff(handoffRecord(leadId, { batchId: brandAs<'BatchId'>('batch-1'), activationId: brandAs<'ActivationId'>('act-1'), phase: 'committed' }))
      tx.insertHandoff(handoffRecord(leadId, { handoffId: brandAs<'HandoffId'>('handoff-2'), operationKey: brandAs<'OperationKey'>('op-2'), kind: 'complete', sourceRole: 'sidekick', phase: 'committed', activationId: brandAs<'ActivationId'>('act-1') }))
      tx.insertEffect(effectRecord(leadId, { activationId: brandAs<'ActivationId'>('act-1') }))
      tx.insertCommunication(communicationRecord(leadId, { batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('task-1') }))
      tx.insertCommunication(communicationRecord(leadId, {
        recordId: brandAs<'CommunicationId'>('comm_2'), operationKey: brandAs<'OperationKey'>('op-comm-2'), seq: 2,
        sourceRole: 'sidekick', sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), content: 'the second note', tags: ['review'], contentBytes: 15,
      }))
      tx.insertContinuation(continuationRecord(leadId))
      tx.insertPlan(planRecord(leadId))
      tx.insertPlanTask(planTaskRecord(leadId))
      tx.insertAcceptance({
        leadSessionId: lead, acceptanceId: 'acc-1', kind: 'batch', userTaskId: brandAs<'UserTaskId'>('task-1'),
        batchId: brandAs<'BatchId'>('batch-1'), planId: null, planRevision: null, batchRevision: 1, revision: 1,
        verdict: 'fail', criteria: [{ criterionId: 'c1', result: 'fail', evidenceRefs: [], explanation: 'x' }],
        note: null, summary: null, operationKey: null, payloadHash: null, sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), createdAt: at,
      })
      tx.insertBatch(batchRecord(leadId))
      tx.insertRepairSupplement({
        leadSessionId: lead, supplementId: 'rep-1', batchId: brandAs<'BatchId'>('batch-1'), sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
        baseContinuationId: brandAs<'ContinuationId'>('cont-1'), userTaskId: brandAs<'UserTaskId'>('task-1'), revision: 1,
        facts: 'the API changed', evidenceRefs: [], baseContinuationVersion: 1, operationKey: brandAs<'OperationKey'>('op-rep-1'),
        payloadHash: null, baseBatchId: null, baseUserTaskId: null, baseSourceSessionId: null, scopeTag: 'abcdef012345', factsBytes: 14, createdAt: at,
      })
      tx.insertActivationContext({
        leadSessionId: lead, contextId: 'ctx-1', activationId: brandAs<'ActivationId'>('act-1'), requestedStrategy: 'continue',
        effectiveStrategy: 'fresh', fallbackReason: 'missing', continuationId: null, continuationVersion: null, repairIds: [],
        contentHash: 'ch', budgetJson: '{}', createdAt: at,
      })
      tx.insertArtifact({
        leadSessionId: lead, artifactId: 'artifact-1', contentHash: 'hash-1', bytes: 3,
        relativePath: 'sha256/ha/hash-1.txt', mediaType: 'text/plain', state: 'stored', createdAt: at,
      })
      tx.insertApproval({
        leadSessionId: lead, approvalId: 'approval-1', nativeRequestId: 'request-1', requestSeq: 3,
        nativeApprovalId: 'call-1', activationId: null, toolName: 'bash', callId: 'call-1', nativeTurn: '1',
        sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick', userTaskId: null, batchId: null,
        epoch: 1, operationFingerprint: 'fp', operationSummary: 'run tests', state: 'pending',
        title: 'Approve', summary: 'reason', createdAt: at, stateUpdatedAt: at, decisionCommandId: null, decidedAt: null,
      })
      tx.insertControlCommand({
        leadSessionId: leadId, commandId: 'cmd-1', kind: 'stop', payloadHash: 'ph', state: 'accepted',
        reasonCode: null, message: null, createdAt: at, updatedAt: at,
      })
      tx.insertSteering({
        leadSessionId: leadId, steeringId: 'steer-1', userTaskId: 'task-1', ordinal: 1, textHash: 'th',
        text: 'use the other file', state: 'recorded', epoch: 1, createdAt: at,
      })
      tx.insertRecoveryCase({
        leadSessionId: leadId, caseId: 'case-1', stateVersion: 2, phase: 'uncertain', convergence: 'uncertain',
        reasonCode: 'unknown-native-effect', summaryJson: '{"occurrence":{"effects":["effect-1"],"activations":["act-1"]}}',
        state: 'open', confirmationCommandId: null, confirmationNote: null, createdAt: at, updatedAt: at,
      })
      tx.insertIntervention({
        leadSessionId: leadId, interventionId: 'int-1', fault: 'unknown-effect', scopeKey: 'batch-1',
        triggerJson: '{}', action: 'observe', state: 'recorded', createdAt: at,
      })
      tx.upsertRouteOverride({
        leadSessionId: lead, role: 'sidekick', provider: 'p', model: 'm2', reasoningEffort: 'high', updatedAt: at,
      })
      tx.insertToolEvidence(evidenceRecord(leadId, { batchId: brandAs<'BatchId'>('batch-1') }))
    })

    // Unscoped readers.
    expect(store.findRoleBindingBySession(brandAs<'NativeSessionId'>('sk-1'))?.role).toBe('sidekick')
    expect(store.findBindingByBatch('batch-1')?.nativeSessionId).toBe('sk-1')
    expect(store.getCommunicationByOperationKey(lead, 'op-comm-2')?.content).toBe('the second note')
    expect(store.getContinuation(lead, 'cont-1')?.prompt).toBe('successor context')
    expect(store.listApprovalsInStates(lead, [])).toEqual([])
    expect(store.listApprovalsInStates(lead, ['pending'])).toHaveLength(1)
    expect(store.listRouteOverrides(lead)).toEqual([expect.objectContaining({ role: 'sidekick', model: 'm2' })])
    expect(store.getArtifact(lead, 'artifact-1')?.state).toBe('stored')
    expect(store.findArtifactByHash(lead, 'hash-1')?.artifactId).toBe('artifact-1')
    expect(store.listArtifacts(lead)).toHaveLength(1)
    expect(store.findActivationDomain(brandAs<'ActivationId'>('act-1'))).toBe(lead)
    expect(store.findEffectDomain(brandAs<'EffectId'>('effect-1'))).toBe(lead)
    expect(store.listRecentHandoffs(lead, 1).map(row => row.handoffId)).toEqual(['handoff-2'])
    expect(store.latestPlan(lead)?.planId).toBe('plan-1')
    expect(store.latestUserTask(lead)?.userTaskId).toBe('task-1')
    expect(store.listTaskDecisionAuditEvents(lead)).toEqual([])
    expect(store.latestAuditSeq(lead)).toBe(0)
    expect(store.getBatch(lead, 'batch-1')?.objective).toBe('do it')
    expect(store.listPlans(lead)).toHaveLength(1)
    expect(store.listBatchRevisions(lead, 'batch-1')).toEqual([])
    expect(store.listBatchTasks(lead, 'batch-1')).toEqual([])
    expect(store.listTaskProgress(lead)).toEqual([])
    expect(store.listRepairSupplements(lead)).toHaveLength(1)
    expect(store.listToolEvidence(lead)).toHaveLength(1)
    expect(store.getActivationContext(lead, 'ctx-1')?.contextId).toBe('ctx-1')
    expect(store.listRecoveryCases(lead)).toHaveLength(1)
    expect(store.listInterventions(lead)).toHaveLength(1)

    // Scoped transaction readers.
    const txValues = store.transaction(lead, tx => ({
      bindingByBatch: tx.bindingByBatch('batch-1')?.nativeSessionId,
      activationsBySession: tx.activationsBySession(brandAs<'NativeSessionId'>('sk-1')).length,
      completion: tx.completionHandoffOf(brandAs<'ActivationId'>('act-1'))?.handoffId,
      handoffOfActivation: tx.handoffOfActivation(brandAs<'ActivationId'>('act-1'), 'complete')?.handoffId,
      communication: tx.communication('comm_2')?.content,
      plans: tx.plans().length,
      acceptance: tx.acceptance('acc-1')?.acceptanceId,
      acceptanceByOperationKey: tx.acceptanceByOperationKey('missing'),
      acceptancesOfBatch: tx.acceptancesOfBatch('batch-1').length,
      acceptancesOfUserTask: tx.acceptancesOfUserTask('task-1').length,
      effectsOfActivation: tx.effectsOfActivation(brandAs<'ActivationId'>('act-1')).length,
      effectsOfType: tx.effectsOfType('start-activation').length,
      userTasks: tx.userTasks().length,
      bindings: tx.bindings().length,
      batches: tx.batches().length,
      communicationPage: tx.communicationPage({ afterSeq: 0, limit: 10 }).length,
      communicationBatch: tx.communicationPage({ afterSeq: 0, limit: 10, batchId: 'batch-1' }).length,
      communicationTask: tx.communicationPage({ afterSeq: 0, limit: 10, userTaskId: 'task-1' }).length,
      communicationRole: tx.communicationPage({ afterSeq: 0, limit: 10, sourceRole: 'sidekick' }).length,
      communicationQuery: tx.communicationPage({ afterSeq: 0, limit: 10, query: 'SECOND' }).length,
      communicationsByRefs: tx.communicationsByRefs(['comm_2', 'comm_1']).map(row => String(row.recordId)),
      toolEvidenceByRefsEmpty: tx.toolEvidenceByRefs([]).length,
      toolEvidenceByRefs: tx.toolEvidenceByRefs(['ev-1']).length,
      toolEvidencePage: tx.toolEvidencePage({ afterSeq: 0, afterEvidenceId: '', limit: 10 }).length,
      toolEvidenceFilters: tx.toolEvidencePage({ afterSeq: 0, afterEvidenceId: '', limit: 10, toolName: 'bash', status: 'pending', batchId: 'batch-1', sourceRole: 'sidekick', query: 'pnpm' }).length,
      evidenceOfResultEvent: tx.evidenceOfResultEvent('sk-1', 'call-1', 6),
      pendingEvidenceAt: tx.pendingEvidenceAt('sk-1', 'call-1', 5)?.evidenceId,
      repairSupplement: tx.repairSupplement('rep-1')?.facts,
      repairsOfBase: tx.repairsOfBase('cont-1').length,
      nextRepairRevision: tx.nextRepairRevision('batch-1'),
      artifact: tx.artifact('artifact-1')?.artifactId,
      artifacts: tx.artifacts().length,
      approval: tx.approval('approval-1')?.title,
      approvalByNative: tx.approvalByNative('call-1')?.approvalId,
      approvalByNativeRequest: tx.approvalByNativeRequest('request-1')?.approvalId,
      approvalsInState: tx.approvalsInState('pending').length,
      controlCommand: tx.controlCommand('cmd-1')?.kind,
      steeringOfTask: tx.steeringOfTask('task-1').length,
      recoveryCase: tx.recoveryCase('case-1')?.caseId,
      recoveryCasesInState: tx.recoveryCasesInState('open').length,
      openRecoveryCases: tx.openRecoveryCases().length,
      interventionsOf: tx.interventionsOf('batch-1', 'unknown-effect').length,
      plan: tx.plan('plan-1')?.revision,
      planOfUserTask: tx.planOfUserTask('task-1')?.planId,
      planTask: tx.planTask('plan-1', 'T1')?.title,
      planTasksOf: tx.planTasksOf('plan-1').length,
      planRevision: tx.planRevision('plan-1', 1),
      planRevisionByOperationKey: tx.planRevisionByOperationKey('missing'),
      batchRevision: tx.batchRevision('batch-1', 1),
      batchRevisionByOperationKey: tx.batchRevisionByOperationKey('missing'),
      batchTasks: tx.batchTasks('batch-1').length,
      taskProgressByOperationKey: tx.taskProgressByOperationKey('missing'),
      taskProgressOf: tx.taskProgressOf('plan-1', 'T1').length,
      continuation: tx.continuation('cont-1')?.version,
      continuations: tx.continuations().length,
      continuationsOfBatch: tx.continuationsOfBatch('batch-1').length,
      nextContinuationVersion: tx.nextContinuationVersion('batch-1'),
      nextCommunicationSeq: tx.nextCommunicationSeq(),
      handoffsInPhase: tx.handoffsInPhase('committed').length,
      effectsInState: tx.effectsInState('intended').length,
      effect: tx.effect(brandAs<'EffectId'>('effect-1'))?.state,
      effectByOperationKey: tx.effectByOperationKey('op-1')?.effectId,
      handoff: tx.handoff('handoff-1')?.kind,
      handoffByOperationKey: tx.handoffByOperationKey('op-2')?.handoffId,
      activationById: tx.activationById('act-1')?.state,
      activationBySession: tx.activationBySession(brandAs<'NativeSessionId'>('sk-1'))?.activationId,
      userTask: tx.userTask('task-1')?.objective,
      activationContext: tx.activationContextOf(brandAs<'ActivationId'>('act-1'))?.contextId,
      repairByOperationKey: tx.repairSupplementByOperationKey('op-rep-1')?.supplementId,
      collaboration: tx.collaboration()?.phase,
    }))
    expect(txValues).toMatchObject({
      bindingByBatch: 'sk-1',
      activationsBySession: 1,
      completion: 'handoff-2',
      handoffOfActivation: 'handoff-2',
      communication: 'the second note',
      plans: 1,
      acceptance: 'acc-1',
      acceptanceByOperationKey: undefined,
      acceptancesOfBatch: 1,
      acceptancesOfUserTask: 1,
      effectsOfActivation: 1,
      effectsOfType: 1,
      userTasks: 1,
      bindings: 2,
      batches: 1,
      communicationPage: 2,
      communicationBatch: 1,
      communicationTask: 1,
      communicationRole: 1,
      communicationQuery: 1,
      communicationsByRefs: ['comm_2', 'comm_1'],
      toolEvidenceByRefsEmpty: 0,
      toolEvidenceByRefs: 1,
      toolEvidencePage: 1,
      toolEvidenceFilters: 1,
      evidenceOfResultEvent: undefined,
      pendingEvidenceAt: 'ev-1',
      repairSupplement: 'the API changed',
      repairsOfBase: 1,
      nextRepairRevision: 2,
      artifact: 'artifact-1',
      artifacts: 1,
      approval: 'Approve',
      approvalByNative: 'approval-1',
      approvalByNativeRequest: 'approval-1',
      approvalsInState: 1,
      controlCommand: 'stop',
      steeringOfTask: 1,
      recoveryCase: 'case-1',
      recoveryCasesInState: 1,
      openRecoveryCases: 1,
      interventionsOf: 1,
      plan: 1,
      planOfUserTask: 'plan-1',
      planTask: 'one',
      planTasksOf: 1,
      planRevision: undefined,
      planRevisionByOperationKey: undefined,
      batchRevision: undefined,
      batchRevisionByOperationKey: undefined,
      batchTasks: 0,
      taskProgressByOperationKey: undefined,
      taskProgressOf: 0,
      continuation: 1,
      continuations: 1,
      continuationsOfBatch: 1,
      nextContinuationVersion: 2,
      nextCommunicationSeq: 3,
      handoffsInPhase: 2,
      effectsInState: 1,
      effect: 'intended',
      effectByOperationKey: 'effect-1',
      handoff: 'delegate',
      handoffByOperationKey: 'handoff-2',
      activationById: 'prepared',
      activationBySession: 'act-1',
      userTask: 'deliver',
      activationContext: 'ctx-1',
      repairByOperationKey: 'rep-1',
      collaboration: 'lead-active',
    })
  })

  it('writes and re-reads every mutable record family', () => {
    const { store, lead } = world()
    store.transaction(lead, tx => {
      tx.insertCollaboration(collaboration(String(lead)))
      tx.insertUserTask(userTaskRecord(String(lead)))
      tx.insertPlan(planRecord(String(lead)))
      tx.insertPlanTask(planTaskRecord(String(lead)))
      // An omitted optional generation normalizes to SQL NULL instead of being bound as undefined.
      tx.insertPlanTask({ ...planTaskRecord(String(lead), { planTaskId: brandAs<'PlanTaskId'>('T-optional'), position: 1 }), contentRevision: undefined } as never)
      tx.insertBatch(batchRecord(String(lead)))
      tx.insertRoleBinding(bindingRecord(String(lead), String(lead)))
      tx.insertContinuation(continuationRecord(String(lead)))
      tx.insertArtifact({
        leadSessionId: lead, artifactId: 'artifact-1', contentHash: 'hash-1', bytes: 3,
        relativePath: 'sha256/ha/hash-1.txt', mediaType: 'text/plain', state: 'stored', createdAt: at,
      })
      tx.insertRecoveryCase({
        leadSessionId: String(lead), caseId: 'case-1', stateVersion: 2, phase: 'uncertain', convergence: 'uncertain',
        reasonCode: 'unknown-native-effect', summaryJson: '{}', state: 'open', confirmationCommandId: null,
        confirmationNote: null, createdAt: at, updatedAt: at,
      })
      tx.insertEffect(effectRecord(String(lead)))
    })

    store.transaction(lead, tx => {
      tx.updateCollaboration(collaboration(String(lead), { stateVersion: 2, seq: 2, phase: 'paused', pauseRequested: true, pauseReason: 'user' }))
      tx.updateUserTaskStatus('task-1', 'awaiting-acceptance', '2026-12-13T00:00:01.000Z', 'updated objective')
      tx.updateRoleBinding(brandAs<'NativeSessionId'>(String(lead)), 'retained', '2026-12-13T00:00:01.000Z')
      tx.updateRoleBindingIdentity(brandAs<'NativeSessionId'>(String(lead)), {})
      tx.updateRoleBindingIdentity(brandAs<'NativeSessionId'>(String(lead)), { lifecycle: 'live', activationId: 'act-1', route: { provider: 'q', model: 'n' }, endedAt: null })
      tx.updatePlan({ ...planRecord(String(lead)), revision: 2, objective: 'revised' })
      tx.updatePlanStatus('plan-1', 'paused', '2026-12-13T00:00:01.000Z')
      tx.updatePlanTask({ ...planTaskRecord(String(lead)), title: 'renamed', status: 'running' })
      tx.updatePlanTaskStatus('plan-1', 'T1', 'blocked', 3, '2026-12-13T00:00:01.000Z')
      tx.updateBatchContract({ ...batchRecord(String(lead)), revision: 2, objective: 'revised batch' })
      tx.updateBatchAssignment('batch-1', brandAs<'NativeSessionId'>('sk-1'), 'delegating', '2026-12-13T00:00:01.000Z')
      tx.updateBatchStatus('batch-1', 'active', '2026-12-13T00:00:02.000Z')
      tx.updateBatch('batch-1', 'awaiting-review', brandAs<'NativeSessionId'>('sk-1'), '2026-12-13T00:00:03.000Z')
      tx.insertPlanRevision({
        leadSessionId: lead, planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('task-1'), revision: 2, objective: 'revised',
        constraints: [], criteria: [], tasks: [], status: 'paused', reason: 'change', operationKey: null, payloadHash: null, createdAt: at,
      })
      tx.insertBatchRevision({
        leadSessionId: lead, batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('task-1'), planId: null,
        planRevision: 0, revision: 2, objective: 'revised batch', constraints: [], criteria: [], tasks: [], reason: null,
        operationKey: brandAs<'OperationKey'>('op-br'), payloadHash: null, createdAt: at,
      })
      tx.insertBatchTask({
        leadSessionId: lead, batchId: brandAs<'BatchId'>('batch-1'), planTaskId: brandAs<'PlanTaskId'>('T1'), position: 0,
        snapshot: { taskId: 'T1', title: 'one', description: '', assignee: 'lead', dependsOn: [], criteria: [] },
      })
      tx.insertTaskProgress({
        leadSessionId: lead, operationKey: brandAs<'OperationKey'>('op-progress-1'), planId: 'plan-1', planTaskId: brandAs<'PlanTaskId'>('T1'),
        batchId: brandAs<'BatchId'>('batch-1'), fromStatus: 'pending', toStatus: 'running', actorSessionId: brandAs<'NativeSessionId'>('sk-1'),
        actorRole: 'sidekick', note: 'started', evidenceRefs: [], taskRevision: 2, contentRevision: 1, batchRevision: 2,
        payloadHash: 'ph', createdAt: at,
      })
      tx.updateEffectPayload(brandAs<'EffectId'>('effect-1'), 'payload text')
      tx.updateContinuation(brandAs<'ContinuationId'>('cont-1'), 'superseded', 'replaced', 'cont-2')
      tx.updateRecoveryCase('case-1', { state: 'confirmed', updatedAt: at, confirmationCommandId: 'cmd-1', confirmationNote: 'reviewed' })
      tx.updateArtifactState('artifact-1', 'corrupt')
      tx.upsertRouteOverride({ leadSessionId: lead, role: 'sidekick', provider: 'q', model: 'n2', reasoningEffort: null, updatedAt: at })
    })

    const after = store.transaction(lead, tx => ({
      collaboration: tx.collaboration(),
      userTask: tx.userTask('task-1'),
      binding: tx.bindingBySession(brandAs<'NativeSessionId'>(String(lead))),
      plan: tx.plan('plan-1'),
      planTask: tx.planTask('plan-1', 'T1'),
      planRevisions: tx.planRevision('plan-1', 2)?.revision,
      planRevisionByOperationKey: tx.planRevisionByOperationKey('missing'),
      batch: tx.batch('batch-1'),
      batchRevisions: tx.batchRevision('batch-1', 2)?.revision,
      batchRevisionByOperationKey: tx.batchRevisionByOperationKey('op-br')?.revision,
      batchTasks: tx.batchTasks('batch-1').length,
      progress: tx.taskProgressByOperationKey('op-progress-1'),
      progressOf: tx.taskProgressOf('plan-1', 'T1').length,
      continuation: tx.continuation('cont-1'),
      recoveryCase: tx.recoveryCase('case-1'),
      artifact: tx.artifact('artifact-1'),
      updatedUserTasks: tx.userTasks().length,
    }))
    expect(after.collaboration).toMatchObject({ stateVersion: 2, phase: 'paused', pauseRequested: true })
    expect(after.userTask).toMatchObject({ status: 'awaiting-acceptance', objective: 'updated objective' })
    expect(after.binding).toMatchObject({ lifecycle: 'live', activationId: 'act-1', route: { provider: 'q', model: 'n' } })
    expect(after.plan).toMatchObject({ revision: 2, objective: 'revised' })
    expect(after.planTask).toMatchObject({ title: 'renamed', status: 'blocked', revision: 3 })
    expect(store.transaction(lead, tx => tx.planTask('plan-1', 'T-optional'))?.contentRevision).toBeNull()
    expect(store.getRouteOverride(lead, 'sidekick')?.model).toBe('n2')
    expect(after.planRevisions).toBe(2)
    expect(after.planRevisionByOperationKey).toBeUndefined()
    expect(after.batch).toMatchObject({ status: 'awaiting-review', revision: 2, objective: 'revised batch' })
    expect(after.batchRevisions).toBe(2)
    expect(after.batchRevisionByOperationKey).toBe(2)
    expect(after.batchTasks).toBe(1)
    expect(after.progress).toMatchObject({ toStatus: 'running', taskRevision: 2, contentRevision: 1 })
    expect(after.progressOf).toBe(1)
    expect(store.listRouteOverrides(lead)).toEqual([expect.objectContaining({ role: 'sidekick', model: 'n2' })])
    expect(after.continuation).toMatchObject({ state: 'superseded', stateReason: 'replaced', supersededBy: 'cont-2' })
    expect(after.recoveryCase).toMatchObject({ state: 'confirmed', confirmationCommandId: 'cmd-1', confirmationNote: 'reviewed' })
    expect(after.artifact?.state).toBe('corrupt')
    expect(after.updatedUserTasks).toBe(1)
  })

  it('returns no record for every missing identity instead of inventing one', () => {
    const { store, lead } = world()
    store.transaction(lead, tx => tx.insertCollaboration(collaboration(String(lead))))
    expect(store.getCollaboration(brandAs<'LeadSessionId'>('missing'))).toBeUndefined()
    expect(store.listRoleBindings(lead)).toEqual([])
    expect(store.listActivations(lead)).toEqual([])
    expect(store.getActivation(lead, 'missing')).toBeUndefined()
    expect(store.findRoleBindingBySession(brandAs<'NativeSessionId'>('missing'))).toBeUndefined()
    expect(store.findActivationBySession(brandAs<'NativeSessionId'>('missing'))).toBeUndefined()
    expect(store.listActivationsBySession(brandAs<'NativeSessionId'>('missing'))).toEqual([])
    expect(store.findBindingByBatch('missing')).toBeUndefined()
    expect(store.getHandoff(lead, 'missing')).toBeUndefined()
    expect(store.listHandoffs(lead)).toEqual([])
    expect(store.listEffects(lead)).toEqual([])
    expect(store.getCommunicationByOperationKey(lead, 'missing')).toBeUndefined()
    expect(store.listCommunications(lead)).toEqual([])
    expect(store.getContinuation(lead, 'missing')).toBeUndefined()
    expect(store.getEffectByOperationKey(lead, 'missing')).toBeUndefined()
    expect(store.findActivationDomain(brandAs<'ActivationId'>('missing'))).toBeUndefined()
    expect(store.findEffectDomain(brandAs<'EffectId'>('missing'))).toBeUndefined()
    expect(store.listContinuations(lead)).toEqual([])
    expect(store.listUserTasks(lead)).toEqual([])
    expect(store.listAuditEvents(lead)).toEqual([])
    expect(store.listInitializationAuditEvents(lead)).toEqual([])
    expect(store.listBatches(lead)).toEqual([])
    expect(store.openRecoveryCase(lead)).toBeUndefined()
    expect(store.listPlanTasks(lead)).toEqual([])
    expect(store.listSteering(lead)).toEqual([])
    expect(store.listControlCommands(lead)).toEqual([])
    expect(store.listInterventions(lead)).toEqual([])
    expect(store.listApprovalsInStates(lead, ['pending'])).toEqual([])
    expect(store.listRecoveryCases(lead)).toEqual([])
    expect(store.getRouteOverride(lead, 'sidekick')).toBeUndefined()
    expect(store.listRouteOverrides(lead)).toEqual([])
    expect(store.listAcceptances(lead)).toEqual([])
    expect(store.listPlanRevisions(lead, 'missing')).toEqual([])
    expect(store.listBatchRevisions(lead, 'missing')).toEqual([])
    expect(store.listBatchTasks(lead, 'missing')).toEqual([])
    expect(store.listTaskProgress(lead)).toEqual([])
    expect(store.listApprovals(lead)).toEqual([])
    expect(store.listRepairSupplements(lead)).toEqual([])
    expect(store.listToolEvidence(lead)).toEqual([])
    expect(store.getActivationContext(lead, 'missing')).toBeUndefined()
    expect(store.getArtifact(lead, 'missing')).toBeUndefined()
    expect(store.findArtifactByHash(lead, 'missing')).toBeUndefined()
    expect(store.listArtifacts(lead)).toEqual([])
    expect(store.listEvidence(lead)).toEqual([])

    const misses = store.transaction(lead, tx => ({
      activationBySession: tx.activationBySession(brandAs<'NativeSessionId'>('missing')),
      bindingByBatch: tx.bindingByBatch('missing'),
      activationById: tx.activationById('missing'),
      handoff: tx.handoff('missing'),
      handoffByOperationKey: tx.handoffByOperationKey('missing'),
      completionHandoffOf: tx.completionHandoffOf(brandAs<'ActivationId'>('missing')),
      communication: tx.communication('missing'),
      batch: tx.batch('missing'),
      plan: tx.plan('missing'),
      planOfUserTask: tx.planOfUserTask('missing'),
      planTask: tx.planTask('missing', 'missing'),
      planRevision: tx.planRevision('missing', 1),
      planRevisionByOperationKey: tx.planRevisionByOperationKey('missing'),
      batchRevision: tx.batchRevision('missing', 1),
      batchRevisionByOperationKey: tx.batchRevisionByOperationKey('missing'),
      taskProgressByOperationKey: tx.taskProgressByOperationKey('missing'),
      acceptance: tx.acceptance('missing'),
      userTask: tx.userTask('missing'),
      continuation: tx.continuation('missing'),
      effect: tx.effect(brandAs<'EffectId'>('missing')),
      effectByOperationKey: tx.effectByOperationKey('missing'),
      evidenceOfResultEvent: tx.evidenceOfResultEvent('missing', 'missing', 1),
      pendingEvidenceAt: tx.pendingEvidenceAt('missing', 'missing', 1),
      activationContext: tx.activationContextOf(brandAs<'ActivationId'>('missing')),
      repairSupplement: tx.repairSupplement('missing'),
      repairSupplementByOperationKey: tx.repairSupplementByOperationKey('missing'),
      artifact: tx.artifact('missing'),
      approval: tx.approval('missing'),
      approvalByNative: tx.approvalByNative('missing'),
      approvalByNativeRequest: tx.approvalByNativeRequest('missing'),
      controlCommand: tx.controlCommand('missing'),
      recoveryCase: tx.recoveryCase('missing'),
      communicationsByRefs: tx.communicationsByRefs(['missing']),
      toolEvidenceByRefs: tx.toolEvidenceByRefs(['missing']),
      collaboration: tx.collaboration(),
    }))
    expect(misses).toMatchObject({
      activationBySession: undefined,
      bindingByBatch: undefined,
      activationById: undefined,
      handoff: undefined,
      handoffByOperationKey: undefined,
      completionHandoffOf: undefined,
      communication: undefined,
      batch: undefined,
      plan: undefined,
      planOfUserTask: undefined,
      planTask: undefined,
      planRevision: undefined,
      planRevisionByOperationKey: undefined,
      batchRevision: undefined,
      batchRevisionByOperationKey: undefined,
      taskProgressByOperationKey: undefined,
      acceptance: undefined,
      userTask: undefined,
      continuation: undefined,
      effect: undefined,
      effectByOperationKey: undefined,
      evidenceOfResultEvent: undefined,
      pendingEvidenceAt: undefined,
      activationContext: undefined,
      repairSupplement: undefined,
      repairSupplementByOperationKey: undefined,
      artifact: undefined,
      approval: undefined,
      approvalByNative: undefined,
      approvalByNativeRequest: undefined,
      controlCommand: undefined,
      recoveryCase: undefined,
      communicationsByRefs: [],
      toolEvidenceByRefs: [],
    })
    expect(misses.collaboration?.phase).toBe('lead-active')
  })

  it('reads legacy column defaults without inventing state', () => {
    const { store, lead } = world()
    store.transaction(lead, tx => {
      tx.insertCollaboration(collaboration(String(lead), { enabled: false, pauseRequested: true, pauseReason: 'user pause' }))
      tx.insertAuditEvent({
        leadSessionId: lead, seq: 1, eventType: 'recovery.completed', actorSessionId: null, handoffId: null,
        detail: null, createdAt: at,
      })
      tx.insertAuditEvent({
        leadSessionId: lead, seq: 2, eventType: 'recovery.completed', actorSessionId: null, handoffId: null,
        detail: { actions: ['x'] }, createdAt: at,
      })
      tx.insertApproval({
        leadSessionId: lead, approvalId: 'approval-legacy', nativeRequestId: null, requestSeq: null,
        nativeApprovalId: 'call-legacy', activationId: null, toolName: 'bash', callId: null, nativeTurn: null,
        sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick', userTaskId: null, batchId: null,
        epoch: 1, operationFingerprint: 'fp', operationSummary: '', state: 'pending', title: 'legacy', summary: '',
        createdAt: at, stateUpdatedAt: '', decisionCommandId: null, decidedAt: null,
      })
      tx.insertRepairSupplement({
        leadSessionId: lead, supplementId: 'rep-legacy', batchId: null, sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
        baseContinuationId: null, userTaskId: null, revision: 1, facts: 'legacy facts', evidenceRefs: [],
        baseContinuationVersion: null, operationKey: null, payloadHash: null, baseBatchId: null, baseUserTaskId: null,
        baseSourceSessionId: null, scopeTag: '', factsBytes: 12, createdAt: at,
      })
      tx.insertActivationContext({
        leadSessionId: lead, contextId: 'ctx-versioned', activationId: brandAs<'ActivationId'>('act-versioned'),
        requestedStrategy: 'continue', effectiveStrategy: 'continue', fallbackReason: null,
        continuationId: brandAs<'ContinuationId'>('cont-1'), continuationVersion: 3, repairIds: [],
        contentHash: 'ch', budgetJson: '{}', createdAt: at,
      })
      tx.insertRecoveryCase({
        leadSessionId: String(lead), caseId: 'case-legacy', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
        reasonCode: 'unknown-native-effect', summaryJson: '{}', state: 'open', confirmationCommandId: null,
        confirmationNote: null, createdAt: at, updatedAt: at,
      })
      tx.insertToolEvidence(evidenceRecord(String(lead), { evidenceId: 'ev-unknown-origin', originKnown: false }))
      // A runtime caller may omit an optional column value; SQL normalization writes NULL.
      tx.insertArtifact({
        leadSessionId: lead, artifactId: 'artifact-undefined', contentHash: 'h', bytes: 1,
        relativePath: 'sha256/h/h.bin', state: 'stored', createdAt: at, mediaType: undefined,
      } as never)
      tx.settleToolEvidence(evidenceRecord(String(lead), { evidenceId: 'ev-settle-unknown-origin', occurrenceSeq: 6, callEventSeq: 6, resultEventSeq: 7, resultStatus: 'success', originKnown: false }))
      tx.updateRecoveryCase('case-legacy', { state: 'confirmed', updatedAt: at })
    })

    const rows = store.transaction(lead, tx => ({
      collaboration: tx.collaboration(),
      approval: tx.approval('approval-legacy'),
      repair: tx.repairSupplement('rep-legacy'),
      context: tx.activationContextOf(brandAs<'ActivationId'>('act-versioned')),
      recovery: tx.recoveryCase('case-legacy'),
      evidence: tx.toolEvidenceByRefs(['ev-unknown-origin', 'ev-settle-unknown-origin']),
    }))
    expect(rows.collaboration).toMatchObject({ enabled: false, pauseRequested: true, pauseReason: 'user pause' })
    expect(store.listAuditEvents(lead).map(event => event.detail)).toEqual([null, { actions: ['x'] }])
    expect(rows.approval).toMatchObject({ stateUpdatedAt: at, decisionCommandId: null })
    expect(rows.repair).toMatchObject({ baseContinuationVersion: null })
    expect(rows.context).toMatchObject({ continuationVersion: 3 })
    expect(rows.recovery).toMatchObject({ state: 'confirmed', confirmationCommandId: null, confirmationNote: null })
    expect(rows.evidence.map(row => row.originKnown)).toEqual([false, false])
    expect(rows.evidence.map(row => row.evidenceId).sort()).toEqual(['ev-settle-unknown-origin', 'ev-unknown-origin'])
    expect(store.getArtifact(lead, 'artifact-undefined')?.mediaType).toBeNull()

    store.transaction(lead, tx => tx.updateCollaboration(collaboration(String(lead), { enabled: false, stateVersion: 3 })))
    expect(store.transaction(lead, tx => tx.collaboration())?.enabled).toBe(false)
  })

  it('records and settles PTC evidence idempotently', () => {
    const { store, lead } = world()
    const start = {
      sessionId: 'lead-1', leadSessionId: 'lead-1', rootCallId: 'root-1', parentCallId: 'root-1',
      subCallId: 'root-1:ptc:1', toolName: 'bash', status: 'pending' as const, argumentsJson: '{"command":"ls"}',
      contentJson: null, errorText: null, startedSeq: 4, settledSeq: null,
    }
    store.insertEvidenceStart(start, 'lead-1')
    // A repeated start never rewrites the row.
    store.insertEvidenceStart({ ...start, argumentsJson: '{"command":"other"}' }, 'lead-1')
    expect(store.listEvidence(lead)).toEqual([{
      sessionId: 'lead-1', leadSessionId: 'lead-1', rootCallId: 'root-1', parentCallId: 'root-1',
      subCallId: 'root-1:ptc:1', toolName: 'bash', status: 'pending', argumentsJson: '{"command":"ls"}',
      contentJson: null, errorText: null, startedSeq: 4, settledSeq: null,
    }])
    store.settleEvidence({ ...start, status: 'success', contentJson: '[]', settledSeq: 5 }, 'lead-1')
    const settled = store.listEvidence(lead)[0]!
    expect(settled).toMatchObject({ status: 'success', contentJson: '[]', settledSeq: 5 })
    // A result arriving before its call creates the settled occurrence directly.
    store.settleEvidence({
      ...start, subCallId: 'root-1:ptc:2', status: 'failure', contentJson: null, errorText: 'boom', startedSeq: 7, settledSeq: 8,
    }, 'lead-1')
    expect(store.listEvidence(lead).map(row => row.subCallId)).toEqual(['root-1:ptc:1', 'root-1:ptc:2'])
  })

  it('records indexed tool evidence idempotently and reads result occurrences', () => {
    const { store, lead } = world()
    const record = evidenceRecord(String(lead), { nativeSessionId: brandAs<'NativeSessionId'>(String(lead)) })
    store.transaction(lead, tx => {
      tx.insertCollaboration(collaboration(String(lead)))
      tx.insertToolEvidence(record)
      // A replay of the same occurrence is ignored.
      tx.insertToolEvidence({ ...record, evidenceId: 'ev-replay', toolName: 'other' })
    })
    const inserted = store.transaction(lead, tx => tx.toolEvidenceByRefs(['ev-1']))
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({ toolName: 'bash', resultStatus: 'pending' })

    store.transaction(lead, tx => {
      tx.settleToolEvidence({ ...record, resultEventSeq: 6, resultJson: '{"ok":true}', resultStatus: 'success', completeness: 'full', bytes: 11, causalVerified: true })
    })
    const settled = store.transaction(lead, tx => ({
      row: tx.toolEvidenceByRefs(['ev-1'])[0],
      byResult: tx.evidenceOfResultEvent(String(lead), 'call-1', 6)?.evidenceId,
      pending: tx.pendingEvidenceAt(String(lead), 'call-1', 5),
    }))
    expect(settled.row).toMatchObject({ resultEventSeq: 6, resultStatus: 'success', causalVerified: true })
    expect(settled.byResult).toBe('ev-1')
    expect(settled.pending).toBeUndefined()
    // A late settle never rewrites an already settled occurrence.
    store.transaction(lead, tx => {
      tx.settleToolEvidence({ ...record, resultEventSeq: 9, resultStatus: 'failure', resultJson: null, errorText: 'late' })
    })
    expect(store.transaction(lead, tx => tx.toolEvidenceByRefs(['ev-1'])[0])).toMatchObject({ resultEventSeq: 6, resultStatus: 'success' })
  })
})

describe('conservative startup recovery', () => {
  /** Create one domain row with no other facts. */
  function domain(store: FusionStore, lead: string, over: Record<string, unknown> = {}): LeadSessionId {
    const id = brandAs<'LeadSessionId'>(lead)
    store.transaction(id, tx => tx.insertCollaboration(collaboration(lead, over)))
    return id
  }

  function insertHandoff(store: FusionStore, lead: string, record: Partial<HandoffRecord>): void {
    store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.insertHandoff(handoffRecord(lead, record)))
  }

  function insertEffect(store: FusionStore, lead: string, record: Record<string, unknown>): void {
    store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.insertEffect(effectRecord(lead, record)))
  }

  it('fails an intended effect that provably never left and freezes an unknown activation', () => {
    const { store } = world()
    domain(store, 'lead-intended', { phase: 'lead-active' })
    insertEffect(store, 'lead-intended', { effectId: brandAs<'EffectId'>('effect-intended'), state: 'intended' })
    insertEffect(store, 'lead-intended', { effectId: brandAs<'EffectId'>('effect-sent'), operationKey: brandAs<'OperationKey'>('op-sent'), state: 'sent' })
    store.transaction(brandAs<'LeadSessionId'>('lead-intended'), tx => tx.insertActivation(activationRecord('lead-intended', {
      activationId: brandAs<'ActivationId'>('act-started'), nativeSessionId: brandAs<'NativeSessionId'>('sk-started'), state: 'started',
    })))

    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.scanned).toBe(1)
    expect(report.uncertain).toBe(1)
    expect(report.abandonedEffects).toBe(1)
    expect(report.unknownEffects).toBe(1)
    const effects = store.transaction(brandAs<'LeadSessionId'>('lead-intended'), tx => tx.effectsInState('failed').concat(tx.effectsInState('uncertain')))
    expect(effects.map(effect => [String(effect.effectId), effect.state]).sort()).toEqual([
      ['effect-intended', 'failed'],
      ['effect-sent', 'uncertain'],
    ])
    const activation = store.transaction(brandAs<'LeadSessionId'>('lead-intended'), tx => tx.activationById('act-started'))
    expect(activation?.state).toBe('uncertain')
  })

  it('cancels an undelivered interrupt wake-up and keeps a confirmed one', () => {
    const { store } = world()
    for (const [lead, effectState] of [['lead-interrupt-none', null], ['lead-interrupt-intended', 'intended'], ['lead-interrupt-failed', 'failed'], ['lead-interrupt-confirmed', 'confirmed']] as const) {
      domain(store, lead, { phase: 'handoff-pending' })
      const operationKey = brandAs<'OperationKey'>('op-' + lead)
      insertHandoff(store, lead, {
        handoffId: brandAs<'HandoffId'>('handoff-' + lead), operationKey, kind: 'interrupt', phase: 'committed',
      })
      if (effectState !== null) {
        insertEffect(store, lead, {
          effectId: brandAs<'EffectId'>('effect-' + lead),
          operationKey: brandAs<'OperationKey'>(deriveEffectKey(String(operationKey), 'interrupt')),
          effectType: 'interrupt', state: effectState,
        })
      }
    }
    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.cancelledHandoffs).toBe(3)
    for (const lead of ['lead-interrupt-none', 'lead-interrupt-intended', 'lead-interrupt-failed']) {
      const handoff = store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.handoffsInPhase('cancelled'))
      expect(handoff).toHaveLength(1)
    }
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-interrupt-confirmed'), tx => tx.handoffsInPhase('committed'))).toHaveLength(1)
  })

  it('cancels an undelivered completion report and leaves an unrelated committed kind untouched', () => {
    const { store } = world()
    domain(store, 'lead-complete', { phase: 'awaiting-review' })
    insertHandoff(store, 'lead-complete', { handoffId: brandAs<'HandoffId'>('handoff-complete'), operationKey: brandAs<'OperationKey'>('op-complete'), kind: 'complete', sourceRole: 'sidekick', phase: 'committed' })
    domain(store, 'lead-escalate', { phase: 'awaiting-decision' })
    insertHandoff(store, 'lead-escalate', { handoffId: brandAs<'HandoffId'>('handoff-escalate'), operationKey: brandAs<'OperationKey'>('op-escalate'), kind: 'escalate', sourceRole: 'sidekick', phase: 'committed' })

    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.cancelledHandoffs).toBe(1)
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-complete'), tx => tx.handoffsInPhase('cancelled'))).toHaveLength(1)
    // An escalation is not a completion delivery; recovery does not rewrite it.
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-escalate'), tx => tx.handoffsInPhase('committed'))).toHaveLength(1)
  })

  it('freezes a domain that was restarting while stopping', () => {
    const { store } = world()
    domain(store, 'lead-stopping', { phase: 'stopping', convergence: 'cancel-requested' })
    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.uncertain).toBe(1)
    const recovered = store.transaction(brandAs<'LeadSessionId'>('lead-stopping'), tx => tx.collaboration())!
    expect(recovered.phase).toBe('uncertain')
    expect(recovered.reasonCode).toBe('restarted-while-stopping')
    expect(recovered.convergence).toBe('uncertain')
    expect(recovered.ownerSessionId).toBeNull()
    expect(recovered.epoch).toBe(2)
  })

  it('reports a clean domain without inventing an action', () => {
    const { store } = world()
    domain(store, 'lead-clean', { phase: 'lead-active' })
    store.transaction(brandAs<'LeadSessionId'>('lead-clean'), tx => tx.insertHandoff(handoffRecord('lead-clean', {
      handoffId: brandAs<'HandoffId'>('handoff-delivered'), operationKey: brandAs<'OperationKey'>('op-delivered'), phase: 'delivered',
    })))
    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report).toMatchObject({ scanned: 1, clean: 1, stopped: 0, uncertain: 0, details: [] })
  })

  it('rejects a prepared handoff, cancels its prepared activation and batch, and ends the dead binding', () => {
    const { store } = world()
    const lead = 'lead-prepared'
    domain(store, lead, { phase: 'interrupted', activeBatchId: brandAs<'BatchId'>('batch-prepared') })
    store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      tx.insertBatch(batchRecord(lead, {
        batchId: brandAs<'BatchId'>('batch-prepared'), status: 'active', sidekickSessionId: brandAs<'NativeSessionId'>('sk-prepared'),
      }))
      tx.insertActivation(activationRecord(lead, {
        activationId: brandAs<'ActivationId'>('act-prepared'), nativeSessionId: brandAs<'NativeSessionId'>('sk-prepared'),
        batchId: brandAs<'BatchId'>('batch-prepared'), handoffId: brandAs<'HandoffId'>('handoff-prepared'), state: 'prepared',
      }))
      tx.insertRoleBinding(bindingRecord(lead, 'sk-prepared', {
        role: 'sidekick', lifecycle: 'live', activationId: brandAs<'ActivationId'>('act-prepared'), batchId: brandAs<'BatchId'>('batch-prepared'),
      }))
      tx.insertHandoff(handoffRecord(lead, {
        handoffId: brandAs<'HandoffId'>('handoff-prepared'), operationKey: brandAs<'OperationKey'>('op-prepared'),
        kind: 'delegate', phase: 'prepared', activationId: brandAs<'ActivationId'>('act-prepared'), batchId: brandAs<'BatchId'>('batch-prepared'),
      }))
      tx.insertApproval({
        leadSessionId: brandAs<'LeadSessionId'>(lead), approvalId: 'approval-lost', nativeRequestId: null, requestSeq: null,
        nativeApprovalId: 'call-lost', activationId: null, toolName: 'bash', callId: 'call-lost', nativeTurn: null,
        sourceSessionId: brandAs<'NativeSessionId'>('sk-prepared'), role: 'sidekick', userTaskId: null, batchId: null,
        epoch: 1, operationFingerprint: 'fp', operationSummary: '', state: 'pending', title: 'lost', summary: '',
        createdAt: at, stateUpdatedAt: at, decisionCommandId: null, decidedAt: null,
      })
    })

    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.cancelledHandoffs).toBe(1)
    expect(report.endedSidekickBindings).toBe(1)
    const after = store.transaction(brandAs<'LeadSessionId'>(lead), tx => ({
      handoff: tx.handoff('handoff-prepared'),
      activation: tx.activationById('act-prepared'),
      batch: tx.batch('batch-prepared'),
      binding: tx.bindingBySession(brandAs<'NativeSessionId'>('sk-prepared')),
      approval: tx.approval('approval-lost'),
    }))
    expect(after.handoff).toMatchObject({ phase: 'rejected' })
    expect(after.activation?.state).toBe('cancelled')
    expect(after.batch?.status).toBe('cancelled')
    expect(after.binding?.lifecycle).toBe('ended')
    expect(after.approval?.state).toBe('uncertain')
  })

  it('freezes a committed delegation, a live Sidekick phase and a pending activation', () => {
    const { store } = world()
    for (const [lead, phase] of [['lead-delegate', 'lead-active'], ['lead-sidekick', 'sidekick-active'], ['lead-approval', 'waiting-approval']] as const) {
      domain(store, lead, { phase })
    }
    store.transaction(brandAs<'LeadSessionId'>('lead-delegate'), tx => tx.insertBatch(batchRecord('lead-delegate', {
      batchId: brandAs<'BatchId'>('batch-live'), status: 'delegating', sidekickSessionId: brandAs<'NativeSessionId'>('sk-live'),
    })))
    insertHandoff(store, 'lead-delegate', {
      handoffId: brandAs<'HandoffId'>('handoff-delegate'), operationKey: brandAs<'OperationKey'>('op-delegate'), kind: 'delegate', phase: 'committed',
    })
    store.transaction(brandAs<'LeadSessionId'>('lead-approval'), tx => tx.insertActivation(activationRecord('lead-approval', {
      activationId: brandAs<'ActivationId'>('act-pending'), nativeSessionId: brandAs<'NativeSessionId'>('sk-pending'), state: 'prepared',
    })))

    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.uncertain).toBe(2)
    expect(report.clean).toBe(1)
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-delegate'), tx => tx.handoffsInPhase('uncertain'))).toHaveLength(1)
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-delegate'), tx => tx.batch('batch-live'))?.status).toBe('cancelled')
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-sidekick'), tx => tx.collaboration())).toMatchObject({
      phase: 'uncertain', reasonCode: 'restarted-with-active-sidekick', convergence: 'uncertain',
    })
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-approval'), tx => tx.activationById('act-pending'))?.state).toBe('cancelled')
  })

  it('keeps a stopped domain frozen and counts it', () => {
    const { store } = world()
    domain(store, 'lead-stopped', { phase: 'lead-active', stopRequested: true, reasonCode: 'user-stop' })
    domain(store, 'lead-stopped-uncertain', { phase: 'uncertain', stopRequested: true })
    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.stopped).toBe(1)
    expect(report.uncertain).toBe(1)
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-stopped'), tx => tx.collaboration())).toMatchObject({ phase: 'stopped', reasonCode: 'user-stop' })
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-stopped-uncertain'), tx => tx.collaboration())).toMatchObject({ phase: 'uncertain', reasonCode: 'user-stop' })
  })

  it('honours the conservative skip branches of a restart', () => {
    const { store } = world()
    domain(store, 'lead-skip-a', { phase: 'interrupted' })
    insertHandoff(store, 'lead-skip-a', {
      handoffId: brandAs<'HandoffId'>('handoff-skip-a'), operationKey: brandAs<'OperationKey'>('op-skip-a'), kind: 'delegate', phase: 'prepared',
    })

    domain(store, 'lead-skip-b', { phase: 'interrupted' })
    store.transaction(brandAs<'LeadSessionId'>('lead-skip-b'), tx => {
      tx.insertBatch(batchRecord('lead-skip-b', {
        batchId: brandAs<'BatchId'>('batch-review'), status: 'awaiting-review', sidekickSessionId: brandAs<'NativeSessionId'>('sk-b'),
      }))
      tx.insertActivation(activationRecord('lead-skip-b', {
        activationId: brandAs<'ActivationId'>('act-delivered'), nativeSessionId: brandAs<'NativeSessionId'>('sk-b'), state: 'delivered',
      }))
      tx.insertHandoff(handoffRecord('lead-skip-b', {
        handoffId: brandAs<'HandoffId'>('handoff-skip-b'), operationKey: brandAs<'OperationKey'>('op-skip-b'), kind: 'delegate',
        phase: 'prepared', activationId: brandAs<'ActivationId'>('act-delivered'), batchId: brandAs<'BatchId'>('batch-review'),
      }))
    })

    domain(store, 'lead-skip-c', { phase: 'awaiting-review' })
    const completeKey = brandAs<'OperationKey'>('op-skip-c')
    insertHandoff(store, 'lead-skip-c', {
      handoffId: brandAs<'HandoffId'>('handoff-skip-c'), operationKey: completeKey, kind: 'complete', sourceRole: 'sidekick', phase: 'committed',
    })
    insertEffect(store, 'lead-skip-c', {
      effectId: brandAs<'EffectId'>('effect-skip-c'),
      operationKey: brandAs<'OperationKey'>(deriveEffectKey(String(completeKey), 'deliver-completion')),
      effectType: 'deliver-completion', state: 'sent',
    })

    domain(store, 'lead-skip-d', { phase: 'lead-active' })
    store.transaction(brandAs<'LeadSessionId'>('lead-skip-d'), tx => tx.insertActivation(activationRecord('lead-skip-d', {
      activationId: brandAs<'ActivationId'>('act-skip-d'), nativeSessionId: brandAs<'NativeSessionId'>('sk-d'), state: 'uncertain',
    })))

    domain(store, 'lead-skip-e', { phase: 'paused', convergence: 'cancel-requested' })
    domain(store, 'lead-skip-f', { phase: 'uncertain', ownerSessionId: null, convergence: 'uncertain', convergenceReason: 'restarted-with-active-sidekick', reasonCode: 'restarted-with-active-sidekick' })

    const report = recoverFusionState(store, { now: () => new Date(at) })
    expect(report.scanned).toBe(6)
    // A delivered activation and a batch awaiting review are not resumable, not cancellable facts.
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-skip-b'), tx => tx.batch('batch-review'))?.status).toBe('awaiting-review')
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-skip-b'), tx => tx.activationById('act-delivered'))?.state).toBe('delivered')
    // A sent completion delivery is not proven undelivered, so the handoff stays committed.
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-skip-c'), tx => tx.handoffsInPhase('committed'))).toHaveLength(1)
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-skip-d'), tx => tx.collaboration())).toMatchObject({
      phase: 'uncertain', reasonCode: 'unknown-native-activation',
    })
    expect(store.transaction(brandAs<'LeadSessionId'>('lead-skip-e'), tx => tx.collaboration())).toMatchObject({ convergence: 'settled' })
    // An already-uncertain domain with nothing new to resolve is left as it is.
    const untouched = store.transaction(brandAs<'LeadSessionId'>('lead-skip-f'), tx => tx.collaboration())!
    expect(untouched).toMatchObject({ phase: 'uncertain', convergence: 'uncertain', stateVersion: 1, seq: 1 })
  })

  it('derives the recovery authority from explicit acknowledged facts only', () => {
    const { store, lead } = world()
    store.transaction(lead, tx => {
      tx.insertCollaboration(collaboration(String(lead)))
      tx.insertActivation(activationRecord(String(lead), { activationId: brandAs<'ActivationId'>('act-uncertain'), nativeSessionId: brandAs<'NativeSessionId'>('sk-u'), state: 'uncertain' }))
      tx.insertActivation(activationRecord(String(lead), { activationId: brandAs<'ActivationId'>('act-known'), nativeSessionId: brandAs<'NativeSessionId'>('sk-k'), state: 'uncertain' }))
      tx.insertActivation(activationRecord(String(lead), { activationId: brandAs<'ActivationId'>('act-started'), nativeSessionId: brandAs<'NativeSessionId'>('sk-s'), state: 'started' }))
      tx.insertEffect(effectRecord(String(lead), { effectId: brandAs<'EffectId'>('effect-uncertain'), state: 'uncertain' }))
      tx.insertEffect(effectRecord(String(lead), { effectId: brandAs<'EffectId'>('effect-sent'), operationKey: brandAs<'OperationKey'>('op-sent'), state: 'sent' }))
      tx.insertRecoveryCase({
        leadSessionId: String(lead), caseId: 'case-known', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
        reasonCode: 'unknown-native-activation', summaryJson: JSON.stringify({ occurrence: { effects: [], activations: ['act-known'] } }),
        state: 'confirmed', confirmationCommandId: 'cmd', confirmationNote: 'reviewed', createdAt: at, updatedAt: at,
      })
      // A confirmed case that names no explicit facts acknowledges nothing.
      tx.insertRecoveryCase({
        leadSessionId: String(lead), caseId: 'case-empty', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
        reasonCode: 'unknown-native-activation', summaryJson: '{}', state: 'confirmed', confirmationCommandId: null,
        confirmationNote: null, createdAt: at, updatedAt: at,
      })
    })
    const authority = store.transaction(lead, tx => recoveryAuthority(tx))
    expect(authority.unknown.effects).toEqual(['effect-uncertain'])
    // Only the explicitly acknowledged activation leaves the unknown set.
    expect(authority.unknown.activations).toEqual(['act-uncertain'])
    expect(authority.effective).toBe(true)
    expect(authority.sent).toBe(true)
  })
})

describe('recovery guards', () => {
  it('reports no action for a transaction whose collaboration row is absent', () => {
    const result = recoverDomain({ collaboration: () => undefined } as never, () => new Date(at))
    expect(result).toEqual({
      detail: undefined,
      cancelledHandoffs: 0,
      abandonedEffects: 0,
      unknownEffects: 0,
      endedSidekickBindings: 0,
    })
  })
})

describe('migration entry points', () => {
  it('applies pending migrations in order with the default clock and is idempotent', () => {
    const raw = new DatabaseSync(':memory:')
    try {
      expect(runMigrations(raw)).toEqual(MIGRATIONS.map(migration => migration.version))
      expect(runMigrations(raw)).toEqual([])
    } finally {
      raw.close()
    }
  })

  it('gives a real pre-v7 approvals table the occurrence uniqueness index without re-identifying legacy rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-pre-v7-'))
    dirs.push(dir)
    const path = join(dir, 'state.sqlite')
    const raw = new DatabaseSync(path)
    try {
      raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
      for (const migration of MIGRATIONS) {
        if (migration.version > 6) continue
        migration.apply(raw)
        raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, at)
      }
      raw.prepare('INSERT INTO collaborations (lead_session_id, state_version, seq, epoch, phase, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('lead-pre-v7', 2, 2, 1, 'waiting-approval', at, at)
      const insert = raw.prepare(`INSERT INTO approvals (
          lead_session_id, approval_id, native_approval_id, source_session_id, role,
          epoch, operation_fingerprint, state, title, summary, created_at,
          activation_id, tool_name, call_id, native_turn, state_updated_at
        ) VALUES (?, ?, ?, ?, 'sidekick', 1, ?, 'pending', ?, ?, ?, NULL, 'bash', ?, NULL, ?)`)
      insert.run('lead-pre-v7', 'approval-legacy-a', 'call-a', 'sk-a', 'fp-a', 'legacy a', 'reason a', at, 'call-a', at)
      insert.run('lead-pre-v7', 'approval-legacy-b', 'call-b', 'sk-b', 'fp-b', 'legacy b', 'reason b', at, 'call-b', at)
    } finally {
      raw.close()
    }

    const database = openWorldDatabase(path)
    expect(database.appliedMigrations).toEqual([7, 8, 9, 10, 11, 12])
    const index = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'approvals_request_unique'").get() as { sql?: string } | undefined
    expect(index?.sql).toContain('native_request_id')
    expect(index?.sql).toContain('UNIQUE')

    const store = new FusionStore(database)
    const lead = brandAs<'LeadSessionId'>('lead-pre-v7')
    const legacy = store.listApprovals(lead)
    expect(legacy.map(row => row.approvalId).sort()).toEqual(['approval-legacy-a', 'approval-legacy-b'])
    // Historical rows keep their association but never gain an occurrence identity.
    expect(legacy.every(row => row.nativeRequestId === null && row.requestSeq === null)).toBe(true)
    expect(legacy.map(row => row.nativeApprovalId).sort()).toEqual(['call-a', 'call-b'])

    store.transaction(lead, tx => tx.insertApproval({
      leadSessionId: lead, approvalId: 'approval-occurrence', nativeRequestId: 'request-occurrence', requestSeq: 30,
      nativeApprovalId: 'call-occurrence', activationId: null, toolName: 'bash', callId: 'call-occurrence', nativeTurn: '2',
      sourceSessionId: brandAs<'NativeSessionId'>('sk-occurrence'), role: 'sidekick', userTaskId: null, batchId: null,
      epoch: 1, operationFingerprint: 'fp-occurrence', operationSummary: '', state: 'pending', title: 'occurrence', summary: '',
      createdAt: at, stateUpdatedAt: at, decisionCommandId: null, decidedAt: null,
    }))
    // The real unique index rejects a second occurrence with the same request id.
    expect(() => store.transaction(lead, tx => tx.insertApproval({
      leadSessionId: lead, approvalId: 'approval-duplicate', nativeRequestId: 'request-occurrence', requestSeq: 31,
      nativeApprovalId: 'call-duplicate', activationId: null, toolName: 'bash', callId: 'call-duplicate', nativeTurn: '2',
      sourceSessionId: brandAs<'NativeSessionId'>('sk-duplicate'), role: 'sidekick', userTaskId: null, batchId: null,
      epoch: 1, operationFingerprint: 'fp-duplicate', operationSummary: '', state: 'pending', title: 'duplicate', summary: '',
      createdAt: at, stateUpdatedAt: at, decisionCommandId: null, decidedAt: null,
    }))).toThrow()
    expect(store.listApprovals(lead)).toHaveLength(3)
    // NULL legacy associations remain unconstrained and readable.
    expect(store.listApprovals(lead).filter(row => row.nativeRequestId === null)).toHaveLength(2)
  })
})
