/**
 * M8-E remaining branch-arm coverage for the coordinator.
 *
 * Public commands cover most branches; the residual arms are conditional
 * expressions whose other side only appears with a specific nullable/legacy
 * durable state. Private helpers are called directly (TypeScript `private` is
 * compile-time only) with crafted records/stores. The coordinator is never
 * mocked.
 *
 * @module tests/unit/m8e-coordinator-branches.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type AuditEventRecord,
  type BatchDefineInput,
  type BatchDefineOutput,
  type CollaborationRecord,
  type ContinuationRecord,
  type LeadSessionId,
  type PlanSetInput,
  type PlanSetOutput,
  type RoleBindingRecord,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import {
  FusionCoordinator,
  openCleanupIntents,
} from '../../packages/host/src/coordinator.ts'
import type { ControlCommandRequest, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { referenceScopeOf } from '../../packages/host/src/domain/references.ts'

import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, type FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

type Whitebox = Record<string, (...args: readonly unknown[]) => unknown>
type OperationKeyValue = ReturnType<typeof deriveOperationKey>

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
  readonly whitebox: Whitebox
}

const mounted: Mounted[] = []
const LEAD = brandAs<'LeadSessionId'>('lead')

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-branches-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: 'fusion-sidekick',
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const result = { dir, database, store, coordinator, whitebox: coordinator as unknown as Whitebox }
  mounted.push(result)
  return result
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try { entry.database.close() } catch { /* already closed */ }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function sql(world: Mounted, statement: string, ...args: readonly unknown[]): void {
  world.database.prepare(statement).run(...args)
}

function actorAt(world: Mounted): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
  return { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', epoch: world.coordinator.authorityOf('lead')!.epoch }
}

function sidekickActorOf(world: Mounted): TrustedActor {
  actorAt(world)
  const binding = world.coordinator.snapshot(LEAD).bindings.find(entry => entry.role === 'sidekick' && entry.lifecycle === 'live')
  if (binding === undefined) throw new Error('no live sidekick')
  return { leadSessionId: LEAD, sessionId: binding.nativeSessionId, role: 'sidekick', epoch: world.coordinator.authorityOf('lead')!.epoch }
}

function operation(seed: string, kind: string): { operationKey: OperationKeyValue; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }), rootCallId: 'root-' + seed, callId: 'call-' + seed,
  }
}

function control(id: string): ControlCommandRequest {
  return { commandId: id, payloadHash: hashPayload({ id }) }
}

function planInput(overrides: Partial<PlanSetInput> = {}): PlanSetInput {
  return {
    objective: 'deliver', constraints: [],
    criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'plan', ...overrides,
  }
}

function planSet(world: Mounted, actor: TrustedActor, seed: string, input: PlanSetInput): PlanSetOutput {
  const op = operation(seed, 'plan')
  return world.coordinator.planSet({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function batchInput(overrides: Partial<BatchDefineInput> = {}): BatchDefineInput {
  return {
    planRevision: 1, taskIds: ['T1'], objective: 'work', constraints: [],
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }], reason: 'batch', ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): BatchDefineOutput {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function handoff(world: Mounted, actor: TrustedActor, seed: string, input: { kind: 'delegate'; strategy: 'fresh'; message: string; batchId?: string }, route = { provider: 'mock', model: 'mock-sidekick' }) {
  return world.coordinator.prepareHandoff({ actor, input, route, context: operation(seed, 'handoff') })
}

async function liveBatch(world: Mounted): Promise<{ lead: TrustedActor; planId: string; batchId: string; sessionId: string; activationId: string }> {
  const lead = actorAt(world)
  world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

function setCollaboration(world: Mounted, update: Partial<CollaborationRecord>): void {
  const record = world.store.getCollaboration(LEAD)!
  world.store.transaction(LEAD, tx => tx.updateCollaboration({ ...record, ...update }))
}

function bindingOf(overrides: Partial<RoleBindingRecord> = {}): RoleBindingRecord {
  return {
    leadSessionId: LEAD, nativeSessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', userTaskId: null,
    batchId: null, activationId: null, route: {}, lifecycle: 'live', boundAt: 'now', endedAt: null, ...overrides,
  }
}

function collaborationOf(overrides: Partial<CollaborationRecord> = {}): CollaborationRecord {
  return {
    leadSessionId: LEAD, enabled: true, stateVersion: 1, seq: 1, epoch: 1, phase: 'lead-active',
    ownerSessionId: brandAs<'NativeSessionId'>('lead'), activeUserTaskId: null, activeBatchId: null,
    pendingHandoffId: null, stopRequested: false, pauseRequested: false, stopReason: null, pauseReason: null,
    convergence: 'idle', convergenceReason: null, reasonCode: null, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function evidenceOf(overrides: Partial<ToolEvidenceRecord> = {}): ToolEvidenceRecord {
  return {
    leadSessionId: LEAD, evidenceId: 'ev-1', nativeSessionId: brandAs<'NativeSessionId'>('lead'), nativeCallId: 'call-1',
    rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
    toolName: 'fixture', category: 'work', argumentsJson: '{}', resultJson: '"ok"', errorText: null,
    resultStatus: 'success', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'lead',
    userTaskId: null, batchId: null, activationId: null, originKnown: true, causalVerified: true,
    observedPlanRevision: 1, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

describe('cleanup helper branch arms', () => {
  it('ignores an unrelated audit event that carries a preview digest', () => {
    const events = [{
      leadSessionId: LEAD, seq: 1, eventType: 'unrelated.event', actorSessionId: null, handoffId: null,
      detail: { previewDigest: 'digest' }, createdAt: 'now',
    }] as unknown as readonly AuditEventRecord[]
    expect(openCleanupIntents(events).size).toBe(0)
  })
})

describe('task decision and selection arms', () => {
  it('ignores a stopped event without a numeric epoch', () => {
    const world = mount()
    actorAt(world)
    const decision = world.whitebox.taskDecisionFromAudit!([{
      leadSessionId: LEAD, seq: 1, eventType: 'collaboration.stopped', actorSessionId: null, handoffId: null,
      detail: { reason: 'no epoch' }, createdAt: 'now',
    }] as unknown as readonly AuditEventRecord[])
    expect(decision).toMatchObject({ status: 'stopped', stoppedEpoch: null })
  })

  function selectionWorld(activeTaskId: string | null): Mounted {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const collaboration = world.store.getCollaboration(LEAD)!
    world.store.transaction(LEAD, tx => tx.updateCollaboration({
      ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead'),
      reasonCode: 'awaiting-task-decision', convergence: 'settled', activeUserTaskId: activeTaskId as never,
    }))
    const lastSeq = Number((world.database.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM audit_events WHERE lead_session_id = ?').get('lead') as { seq: number }).seq)
    world.store.transaction(LEAD, tx => [
      { eventType: 'collaboration.stopped', detail: { epoch: world.store.getCollaboration(LEAD)!.epoch } },
      { eventType: 'task-decision.admitted', detail: { admissionId: 'a1', stoppedEpoch: world.store.getCollaboration(LEAD)!.epoch, nativeMessageIds: ['m1'] } },
      { eventType: 'task-decision.request-started', detail: { admissionId: 'a1', turn: 1 } },
    ].forEach((event, index) => tx.insertAuditEvent({
      leadSessionId: LEAD, seq: lastSeq + index + 1, eventType: event.eventType,
      actorSessionId: null, handoffId: null, detail: event.detail, createdAt: 'now',
    })))
    const current = world.store.getCollaboration(LEAD)!
    world.store.transaction(LEAD, tx => tx.updateCollaboration({ ...current, seq: lastSeq + 3, stateVersion: current.stateVersion + 3 }))
    return world
  }

  it('starts a new task when there is no active task to cancel', () => {
    const world = selectionWorld(null)
    const lead = actorAt(world)
    const result = world.coordinator.selectTask({
      actor: lead,
      operationKey: brandAs<'OperationKey'>('select-none'),
      payloadHash: 'h',
      rootCallId: 'r',
      callId: 'c',
      input: { choice: 'start-new', objective: 'new objective' },
    })
    expect(result.choice).toBe('start-new')
  })

  it('starts a new task when the recorded active task row vanished', () => {
    const world = selectionWorld('ghost-task')
    const lead = actorAt(world)
    const result = world.coordinator.selectTask({
      actor: lead,
      operationKey: brandAs<'OperationKey'>('select-ghost'),
      payloadHash: 'h',
      rootCallId: 'r',
      callId: 'c',
      input: { choice: 'start-new', objective: 'new objective' },
    })
    expect(result.choice).toBe('start-new')
  })
})

describe('approval and refusal nullable arms', () => {
  it('evaluates an approval binding with no batch or user-task association', async () => {
    const world = mount()
    const run = await liveBatch(world)
    sql(world, 'UPDATE role_bindings SET batch_id = NULL, user_task_id = NULL WHERE native_session_id = ?', run.sessionId)
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const decision = world.coordinator.evaluateApprovalRequest(run.sessionId)
    expect(decision.allowed).toBe(false)
  })

  it('quarantines a historical Sidekick with no batch or live activation', async () => {
    const world = mount()
    const run = await liveBatch(world)
    sql(world, 'UPDATE role_bindings SET batch_id = NULL, lifecycle = \'ended\' WHERE native_session_id = ?', run.sessionId)
    sql(world, 'UPDATE activation_intents SET state = \'cancelled\' WHERE native_session_id = ?', run.sessionId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.refuseSidekickInput(LEAD, brandAs<'NativeSessionId'>(run.sessionId), 'late')).toEqual({ liveActivations: [], scope: 'refused' })
  })

  it('withdraws a live generation that has no active user task', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { activeUserTaskId: null })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const refusal = world.coordinator.refuseSidekickInput(LEAD, brandAs<'NativeSessionId'>(run.sessionId), 'input')
    expect(refusal.scope).toBe('domain-withdrawal')
    expect(world.coordinator.collaborationOf(LEAD)!.phase).toBe('idle')
    expect(world.coordinator.collaborationOf(LEAD)!.ownerSessionId).toBeNull()
  })

  it('moves an idle domain into lead-active on the first communication', async () => {
    const world = mount()
    const lead = actorAt(world)
    setCollaboration(world, { phase: 'idle', ownerSessionId: null })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    await world.coordinator.communicate({ actor: actorAt(world), input: { content: 'x' }, operationKey: brandAs<'OperationKey'>('idle-comm') })
    expect(world.coordinator.collaborationOf(LEAD)!.phase).toBe('lead-active')
    void lead
  })
})

describe('claim and route nullable arms', () => {
  it('returns a null continuation when the recorded continuation row vanished', () => {
    const world = mount()
    const activation = {
      leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act'), nativeSessionId: brandAs<'NativeSessionId'>('s'),
      sourceSessionId: brandAs<'NativeSessionId'>('lead'), role: 'sidekick', strategy: 'fresh', route: {},
      continuationId: brandAs<'ContinuationId'>('ghost'), userTaskId: null, batchId: brandAs<'BatchId'>('b'),
      handoffId: null, epoch: 1, contextSnapshotId: null, state: 'prepared', createdAt: 'now', updatedAt: 'now',
    }
    const coordinator = new FusionCoordinator({
      store: {
        findActivationBySession: () => activation,
        getCollaboration: () => collaborationOf(),
        listRoleBindings: () => [bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('s'), activationId: brandAs<'ActivationId'>('act'), batchId: brandAs<'BatchId'>('b') })],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => collaborationOf(),
          activationBySession: () => activation,
          bindingBySession: () => bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('s'), activationId: brandAs<'ActivationId'>('act'), batchId: brandAs<'BatchId'>('b') }),
          continuation: () => undefined,
          updateRoleBindingIdentity: () => {},
          updateCollaboration: () => {},
          insertAuditEvent: () => {},
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    const claim = coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>('s'), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: null, source: 'startup',
    })
    expect(claim!.continuation).toBeNull()
    void world
  })

  it('freezes a route without a reasoning effort', () => {
    const world = mount()
    actorAt(world)
    world.coordinator.freezeSessionRoutes(LEAD, { sidekick: { provider: 'mock', model: 'm' } }, 'configured')
    expect(world.coordinator.sessionRouteOf(LEAD, 'sidekick')).toEqual({ provider: 'mock', model: 'm' })
  })

  it('uses the caller aggregate when the transaction returns none', () => {
    const world = mount()
    const calls: string[] = []
    const tx = {
      collaboration: () => undefined,
      updateCollaboration: () => calls.push('update'),
      insertAuditEvent: () => calls.push('audit'),
    } as unknown as FusionTransaction
    world.whitebox.recordEvent!(tx, collaborationOf(), 'event', null, null, {})
    expect(calls).toEqual(['update', 'audit'])
  })
})

describe('resume and plan nullable arms', () => {
  it('refuses resume delivery for an activation without a handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    const live = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await world.coordinator.prepareHandoff({ actor: sidekick, input: { kind: 'escalate', message: 'x' }, route: { provider: 'mock', model: 'mock-sidekick' }, context: operation('rep', 'handoff') })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'n' })
    const resume = await world.coordinator.prepareHandoff({
      actor: actorAt(world), input: { kind: 'return_to_batch', batchId: live.batchId, message: 'x' },
      route: { provider: 'mock', model: 'mock-sidekick' }, context: operation('ret', 'handoff'),
    })
    sql(world, 'UPDATE activation_intents SET handoff_id = NULL WHERE activation_id = ?', String(resume.activation!.activationId))
    expect(world.coordinator.confirmResumeDeliverySync(resume.activation!.activationId).allowed).toBe(false)
    void lead
  })

  it('projects no batch for a Sidekick whose binding names a vanished batch', async () => {
    const world = mount()
    const run = await liveBatch(world)
    sql(world, 'UPDATE role_bindings SET batch_id = \'ghost-batch\' WHERE native_session_id = ?', run.sessionId)
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const read = world.coordinator.planGet({ actor: sidekickActorOf(world), input: {} })
    expect(read.batch).toBeNull()
  })

  it('projects an unqualified accepted task as pending in the plan read', async () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const plan = planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    const read = world.coordinator.planGet({ actor: lead, input: {} })
    expect(read.plan!.tasks[0]!.status).toBe('pending')
  })

  it('defaults the batch objective and constraints to the plan', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', {
      planRevision: plan.revision, taskIds: ['T1'], objective: '', criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    })
    const record = world.store.listBatches(LEAD)[0]!
    expect(batch.status).toBe('planned')
    expect(record.objective).toBe('deliver')
    expect(record.constraints).toEqual([])
  })
})

describe('delegation active-batch and task-opening arms', () => {
  it('ignores a vanished active batch pointer and still delegates', async () => {
    const world = mount()
    const lead = actorAt(world)
    await handoff(world, lead, 'minimal', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    sql(world, "UPDATE collaborations SET active_batch_id = 'ghost-batch', pending_handoff_id = NULL, phase = 'lead-active', owner_session_id = 'lead'")
    // The prepared handoff never reaches a boundary; the domain is restored for the next delegation.
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const next = await handoff(world, actorAt(world), 'next', { kind: 'delegate', strategy: 'fresh', message: 'more' })
    expect(next.accepted).toBe(true)
  })

  it('opens a new task when the recorded active task is not active', async () => {
    const world = mount()
    const lead = actorAt(world)
    const taskId = world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    sql(world, "UPDATE user_tasks SET status = 'cancelled' WHERE user_task_id = ?", String(taskId))
    const acceptance = await handoff(world, lead, 'open', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    expect(acceptance.activation).not.toBeNull()
  })
})

describe('approval decision and recovery arms', () => {
  it('records a decision without a note', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.listUserTasks(LEAD)[0]!
    const record = {
      leadSessionId: LEAD, approvalId: 'no-note', nativeRequestId: 'native-no-note', requestSeq: 1, nativeApprovalId: 'na',
      activationId: brandAs<'ActivationId'>(run.activationId), toolName: 'shell', callId: 'call', nativeTurn: 'turn',
      sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId), role: 'sidekick' as const, userTaskId: task.userTaskId,
      batchId: brandAs<'BatchId'>(run.batchId), epoch, operationFingerprint: 'fp', operationSummary: 'run', state: 'pending' as const,
      title: 'Approve', summary: 's', createdAt: 'now', stateUpdatedAt: 'now', decisionCommandId: null, decidedAt: null,
    }
    world.coordinator.recordApprovalRequest(record)
    const token = world.coordinator.observationTokenOf(world.store.listApprovals(LEAD)[0]!)!
    const outcome = world.coordinator.beginApprovalDecision({
      actor: actorAt(world), approvalId: 'no-note', observationToken: token, nativeRequestId: 'native-no-note',
      decision: 'allow-once', expectedState: 'pending', expectedEpoch: epoch, command: control('no-note-decision'),
    })
    expect(outcome.settle).toBe(true)
  })

  it('reuses a matched open occurrence and searches with all filters', async () => {
    const world = mount()
    const lead = actorAt(world)
    const first = world.coordinator.openStartupRecoveryCase(LEAD, 'uncertain', ['first'])
    const second = world.coordinator.openStartupRecoveryCase(LEAD, 'uncertain', ['second'])
    expect(second).toBe(first)
    await world.coordinator.communicate({ actor: lead, input: { content: 'filtered' }, operationKey: brandAs<'OperationKey'>('filter-comm') })
    const filtered = await world.coordinator.searchCommunications(lead, {
      batchId: 'none', userTaskId: 'none', sourceRole: 'lead',
    })
    expect(filtered.records).toEqual([])
    await world.coordinator.searchToolCalls(lead, { status: 'success', batchId: 'none', sourceRole: 'lead', toolName: 'none' })
  })
})

describe('context rebuild and qualification arms', () => {
  it('rebuilds an activation context with a continuation and a repair', () => {
    const world = mount()
    const record = {
      contextId: 'ctx', leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act'), requestedStrategy: 'continue',
      effectiveStrategy: 'continue', fallbackReason: null, continuationId: brandAs<'ContinuationId'>('cont'), repairIds: ['rep-1'],
    }
    const continuation: ContinuationRecord = {
      leadSessionId: LEAD, continuationId: brandAs<'ContinuationId'>('cont'), batchId: null, sourceSessionId: brandAs<'NativeSessionId'>('sk'),
      userTaskId: null, version: 1, prompt: 'body', evidenceRefs: [], createdByHandoffId: brandAs<'HandoffId'>('h'),
      state: 'valid', stateReason: null, supersededBy: null, promptBytes: 4, integrity: 'full',
      scopeTag: referenceScopeOf('lead').scopeTag, createdAt: 'now', expiresAt: null,
    }
    const repair = {
      supplementId: 'rep-1', leadSessionId: LEAD, batchId: null, sourceSessionId: brandAs<'NativeSessionId'>('lead'),
      baseContinuationId: null, userTaskId: null, revision: 1, facts: 'fact', evidenceRefs: [], baseContinuationVersion: null,
      operationKey: brandAs<'OperationKey'>('op'), payloadHash: 'h', baseBatchId: null, baseUserTaskId: null,
      baseSourceSessionId: null, scopeTag: referenceScopeOf('lead').scopeTag, factsBytes: 4, createdAt: 'now',
    }
    const tx = {
      continuation: () => continuation,
      repairSupplement: () => repair,
    } as unknown as FusionTransaction
    const rebuilt = world.whitebox.rebuildAssembledContext!(tx, record)
    expect(rebuilt.sections.length).toBeGreaterThan(0)
  })
})

describe('cursor, agreement and preview arms', () => {
  it('covers a missing search page position and an empty filtered page', async () => {
    const world = mount()
    const lead = actorAt(world)
    const empty = await world.coordinator.searchToolCalls(lead, { query: 'nothing-matches' })
    expect(empty.hits).toEqual([])
    expect(empty.nextCursor).toBeNull()
  })

  it('accepts a global conclusion with an unqualified accepted task message', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const plan = planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE plans SET status = 'active' WHERE plan_id = ?", plan.planId)
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    const op = operation('global-unqualified', 'global')
    expect(() => world.coordinator.globalAccept({
      actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: { planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }] },
    })).toThrow(/accepted but unqualified|not finished/u)
  })

  it('previews evidence with a null arguments payload', async () => {
    const world = mount()
    const lead = actorAt(world)
    world.store.transaction(LEAD, tx => tx.insertToolEvidence(evidenceOf({ argumentsJson: null })))
    const page = await world.coordinator.searchToolCalls(lead, {})
    expect(page.hits[0]!.preview).toBe('fixture')
  })
})

describe('note and modern-content acceptance arms', () => {
  it('records an approval decision note and a failed task conclusion note', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.listUserTasks(LEAD)[0]!
    const record = {
      leadSessionId: LEAD, approvalId: 'noted', nativeRequestId: 'native-noted', requestSeq: 1, nativeApprovalId: 'na',
      activationId: brandAs<'ActivationId'>(run.activationId), toolName: 'shell', callId: 'call', nativeTurn: 'turn',
      sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId), role: 'sidekick' as const, userTaskId: task.userTaskId,
      batchId: brandAs<'BatchId'>(run.batchId), epoch, operationFingerprint: 'fp', operationSummary: 'run', state: 'pending' as const,
      title: 'Approve', summary: 's', createdAt: 'now', stateUpdatedAt: 'now', decisionCommandId: null, decidedAt: null,
    }
    world.coordinator.recordApprovalRequest(record)
    const token = world.coordinator.observationTokenOf(world.store.listApprovals(LEAD)[0]!)!
    const outcome = world.coordinator.beginApprovalDecision({
      actor: actorAt(world), approvalId: 'noted', observationToken: token, nativeRequestId: 'native-noted',
      decision: 'allow-once', expectedState: 'pending', expectedEpoch: epoch, command: control('noted-decision'), note: 'reviewed',
    })
    expect(outcome.settle).toBe(true)
  })

  it('records a failed lead task with a legacy content revision and a note', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    const started = operation('legacy-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: started.operationKey, payloadHash: started.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('legacy-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    const failOp = operation('legacy-fail', 'task-accept')
    const failed = world.coordinator.acceptLeadTask({
      actor: lead, operationKey: failOp.operationKey, payloadHash: failOp.payloadHash,
      input: { taskId: 'L1', planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }], note: 'retry later' },
    })
    expect(failed.status).toBe('implemented')
    expect(world.store.listAcceptances(LEAD)[0]!.note).toBe('retry later')
  })

  it('does not qualify a lead pass whose recorded content subset is null', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const plan = planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    const started = operation('legacy2-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: started.operationKey, payloadHash: started.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('legacy2-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    const passOp = operation('legacy2-pass', 'task-accept')
    world.coordinator.acceptLeadTask({
      actor: lead, operationKey: passOp.operationKey, payloadHash: passOp.payloadHash,
      input: { taskId: 'L1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'x' }] },
    })
    sql(world, 'UPDATE acceptances SET task_content_json = NULL WHERE kind = \'task\'')
    expect(world.store.listAcceptances(LEAD)[0]!.taskContent).toBeNull()
    expect(world.coordinator.qualifiedPlanTasks(LEAD, plan.planId)[0]!.status).toBe('pending')
  })
})
