/**
 * M8-E coordinator plan, batch, task-progress and acceptance coverage.
 *
 * Every command runs the real coordinator against a real SQLite domain. The
 * tests assert durable state, stable error codes and the side effects that must
 * not happen on a refusal.
 *
 * @module tests/unit/m8e-coordinator-plan-batch.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type BatchDecisionOutcome,
  type BatchDefineInput,
  type BatchDefineOutput,
  type BatchId,
  type CollabBatchAcceptInput,
  type CollabGlobalAcceptInput,
  type CollabLeadTaskAcceptInput,
  type CollabLeadTaskAcceptOutput,
  type GlobalAcceptOutcome,
  type OperationKey,
  type PlanSetInput,
  type PlanSetOutput,
  type TaskProgressInput,
  type TaskProgressOutput,
  type ToolEvidenceRecord,
  type UserTaskId,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const mounted: Mounted[] = []

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-plan-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const result = { dir, database, store, coordinator }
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

function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  return undefined
}

function actorAt(world: Mounted, lead = 'lead'): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function sidekickActorOf(world: Mounted, lead = 'lead'): TrustedActor {
  const actor = actorAt(world, lead)
  const snapshot = world.coordinator.snapshot(actor.leadSessionId)
  const binding = snapshot.bindings.find(entry => entry.role === 'sidekick' && entry.lifecycle === 'live')
  if (binding === undefined) throw new Error('no live sidekick')
  return {
    leadSessionId: actor.leadSessionId,
    sessionId: binding.nativeSessionId,
    role: 'sidekick',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function operation(seed: string, kind: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

const CRITERIA = [{ criterionId: 'CG', description: 'the task is delivered', required: true, evidenceRequired: false }]

function planInput(overrides: Partial<PlanSetInput> = {}): PlanSetInput {
  return {
    objective: 'deliver the increment',
    constraints: ['no regressions'],
    criteria: CRITERIA,
    tasks: [{ taskId: 'T1', title: 'work', description: 'do the work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'initial plan',
    ...overrides,
  }
}

function planSet(world: Mounted, actor: TrustedActor, seed: string, input: PlanSetInput): PlanSetOutput {
  const op = operation(seed, 'plan')
  return world.coordinator.planSet({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function batchInput(overrides: Partial<BatchDefineInput> = {}): BatchDefineInput {
  return {
    planRevision: 1,
    taskIds: ['T1'],
    objective: 'implement T1',
    constraints: ['keep it small'],
    criteria: [{ criterionId: 'B1', description: 'the batch work is done', required: true, evidenceRequired: false }],
    reason: 'first batch',
    ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): BatchDefineOutput {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function openTask(world: Mounted, actor: TrustedActor): UserTaskId {
  const id = world.coordinator.noteUserInput({
    leadSessionId: actor.leadSessionId,
    sessionId: actor.sessionId,
    nativeMessageId: 'native-1',
    text: 'original objective',
  })
  if (id === null) throw new Error('expected an open task')
  return id
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): string {
  const lead = brandAs<'LeadSessionId'>('lead')
  const record: ToolEvidenceRecord = {
    leadSessionId: lead,
    nativeSessionId: brandAs<'NativeSessionId'>('lead'),
    nativeCallId: 'call-' + overrides.evidenceId,
    rootCallId: 'root-' + overrides.evidenceId,
    parentCallId: null,
    subCallId: null,
    callEventSeq: 1,
    resultEventSeq: 2,
    occurrenceSeq: 1,
    toolName: 'fixture_work',
    category: 'work',
    argumentsJson: '{}',
    resultJson: '"ok"',
    errorText: null,
    resultStatus: 'success',
    completeness: 'full',
    contentHash: null,
    bytes: 4,
    sourceRole: 'lead',
    userTaskId: null,
    batchId: null,
    activationId: null,
    originKnown: true,
    causalVerified: true,
    observedPlanRevision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
  world.store.transaction(lead, tx => tx.insertToolEvidence(record))
  return mintRef(referenceScopeOf(String(lead)), record.evidenceId)
}

/** Create a user task, one formal plan, its first batch and a live Sidekick. */
async function plannedBatch(world: Mounted, options: { readonly tasks?: PlanSetInput['tasks']; readonly batchCriteria?: BatchDefineInput['criteria'] } = {}): Promise<{
  lead: TrustedActor
  planId: string
  batchId: BatchId
  sessionId: string
  activationId: string
}> {
  const lead = actorAt(world)
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan-' + String(world.store.listAuditEvents(lead.leadSessionId).length), planInput({
    tasks: options.tasks ?? [{ taskId: 'T1', title: 'work', description: 'do the work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
  }))
  const batch = batchDefine(world, lead, 'batch-' + String(world.store.listAuditEvents(lead.leadSessionId).length), batchInput({
    planRevision: plan.revision,
    ...options.batchCriteria === undefined ? {} : { criteria: options.batchCriteria },
  }))
  const acceptance = await world.coordinator.prepareHandoff({
    actor: lead,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'implement the batch' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation('delegate-' + batch.batchId, 'handoff'),
  })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({
    leadSessionId: lead.leadSessionId,
    activationId: acceptance.activation!.activationId,
    receipt: 'receipt-' + batch.batchId,
  })
  return {
    lead,
    planId: plan.planId,
    batchId: batch.batchId as unknown as BatchId,
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}

function progress(world: Mounted, actor: TrustedActor, seed: string, input: TaskProgressInput): TaskProgressOutput {
  const op = operation(seed, 'progress')
  return world.coordinator.taskProgress({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

/** Report the legal running -> implemented pair for one task. */
function implement(
  world: Mounted,
  actor: TrustedActor,
  seed: string,
  taskId: string,
  extra: Partial<TaskProgressInput> = {},
): TaskProgressOutput {
  progress(world, actor, seed + '-running', { taskId, status: 'running', ...extra })
  return progress(world, actor, seed + '-implemented', { taskId, status: 'implemented', ...extra })
}

/** Complete the live Sidekick and commit its report boundary. */
async function reportAndCommit(world: Mounted, sidekick: TrustedActor, seed: string, kind: 'complete' | 'escalate' = 'complete'): Promise<void> {
  const acceptance = await world.coordinator.prepareHandoff({
    actor: sidekick,
    input: { kind, message: 'work finished' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation(seed, 'handoff'),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  expect(boundary.kind).toBe('none')
  const snapshot = world.coordinator.snapshot(sidekick.leadSessionId)
  const activation = snapshot.activations.at(-1)!
  await world.coordinator.settleActivation({
    leadSessionId: sidekick.leadSessionId,
    activationId: activation.activationId,
    report: 'closing report',
    stopReason: 'normal',
  })
}

function acceptBatch(world: Mounted, actor: TrustedActor, seed: string, input: CollabBatchAcceptInput): BatchDecisionOutcome {
  const op = operation(seed, 'accept')
  return world.coordinator.acceptBatch({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function globalAccept(world: Mounted, actor: TrustedActor, seed: string, input: CollabGlobalAcceptInput): GlobalAcceptOutcome {
  const op = operation(seed, 'global')
  return world.coordinator.globalAccept({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function acceptLeadTask(world: Mounted, actor: TrustedActor, seed: string, input: CollabLeadTaskAcceptInput): CollabLeadTaskAcceptOutput {
  const op = operation(seed, 'task-accept')
  return world.coordinator.acceptLeadTask({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

describe('plan creation and revision', () => {
  it('refuses every structurally illegal plan write with its stable code', () => {
    const world = mount()
    const actor = actorAt(world)
    expect(errorCodeOf(() => planSet(world, actor, 'no-task', planInput()))).toBe('INVALID_STATE')
    openTask(world, actor)
    expect(errorCodeOf(() => planSet(world, actor, 'empty-objective', planInput({ objective: '   ' })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => planSet(world, actor, 'no-criteria', planInput({ criteria: [] })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => planSet(world, actor, 'no-tasks', planInput({ tasks: [] })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => planSet(world, actor, 'stale-create', planInput({ expectedRevision: 1 })))).toBe('STALE_REVISION')
    const created = planSet(world, actor, 'create', planInput())
    expect(created).toMatchObject({ revision: 1, status: 'active' })
    expect(errorCodeOf(() => planSet(world, actor, 'missing-expected', planInput()))).toBe('STALE_REVISION')
    expect(errorCodeOf(() => planSet(world, actor, 'wrong-expected', planInput({ expectedRevision: 9 })))).toBe('STALE_REVISION')
    expect(errorCodeOf(() => planSet(world, actor, 'no-reason', planInput({ expectedRevision: 1, reason: '' })))).toBe('INVALID_ARGUMENT')
    const revised = planSet(world, actor, 'revise', planInput({ expectedRevision: 1, objective: 'new objective' }))
    expect(revised.revision).toBe(2)
    // The same native operation replays its immutable revision.
    const replayOp = operation('revise', 'plan')
    expect(world.coordinator.planSet({ actor, operationKey: replayOp.operationKey, payloadHash: replayOp.payloadHash, input: planInput({ expectedRevision: 1, objective: 'new objective' }) }))
      .toEqual(revised)
    expect(errorCodeOf(() => world.coordinator.planSet({ actor, operationKey: replayOp.operationKey, payloadHash: 'different', input: planInput({ expectedRevision: 1 }) })))
      .toBe('CONFLICT')
    expect(world.coordinator.planGet({ actor, input: {} }).plan?.tasks.map(task => task.status)).toEqual(['pending'])
  })

  it('supersedes omitted tasks and refuses to revive a cancelled task', () => {
    const world = mount()
    const actor = actorAt(world)
    openTask(world, actor)
    planSet(world, actor, 'two-tasks', planInput({
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [] },
      ],
    }))
    planSet(world, actor, 'drop-t2', planInput({
      expectedRevision: 1,
      tasks: [{ taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    }))
    const tasks = world.coordinator.planGet({ actor, input: {} }).plan!.tasks
    expect(tasks.find(task => task.taskId === 'T2')!.status).toBe('superseded')
    // A cancelled task can never be revived by a later revision.
    world.database.prepare("UPDATE plan_tasks SET status = 'cancelled' WHERE plan_task_id = 'T1'").run()
    expect(errorCodeOf(() => planSet(world, actor, 'revive', planInput({ expectedRevision: 2 })))).toBe('INVALID_STATE')
  })

  it('freezes accepted content only while its acceptance still qualifies', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'lead-plan', planInput({
      tasks: [{ taskId: 'T1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    implement(world, lead, 'lead-implemented', 'T1', {})
    acceptLeadTask(world, lead, 'lead-pass', {
      taskId: 'T1', planRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'verified by the Lead' }],
    })
    // The accepted content is frozen against a semantic rewrite.
    expect(errorCodeOf(() => planSet(world, lead, 'rewrite', planInput({
      expectedRevision: 1,
      tasks: [{ taskId: 'T1', title: 'changed', description: 'changed', assignee: 'lead', dependsOn: [], criteria: [] }],
    })))).toBe('INVALID_STATE')
    void lead
  })
})

describe('plan reads and projections', () => {
  it('reads the plan per role, validates batches, and refuses a stopped or frozen domain', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(world.coordinator.planGet({ actor: lead, input: {} })).toEqual({ plan: null, batch: null })
    openTask(world, lead)
    const plan = planSet(world, lead, 'read-plan', planInput())
    const batch = batchDefine(world, lead, 'read-batch', batchInput({ planRevision: plan.revision }))
    const read = world.coordinator.planGet({ actor: lead, input: { batchId: batch.batchId } })
    expect(read.plan?.planId).toBe(plan.planId)
    expect(read.batch?.batchId).toBe(batch.batchId)
    expect(errorCodeOf(() => world.coordinator.planGet({ actor: lead, input: { batchId: 'missing-batch' } }))).toBe('INVALID_ARGUMENT')
    // A batch of another user task is refused.
    const otherTask = world.coordinator.noteUserInput({
      leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, nativeMessageId: 'native-2', text: 'other',
    })
    void otherTask
    world.database.prepare("UPDATE batches SET user_task_id = 'other-task' WHERE batch_id = ?").run(batch.batchId)
    expect(errorCodeOf(() => world.coordinator.planGet({ actor: lead, input: { batchId: batch.batchId } }))).toBe('NOT_AUTHORIZED')
    // A stopped domain cannot be read as a task decision.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(errorCodeOf(() => world.coordinator.planGet({ actor: lead, input: {} }))).toBe('STOPPED')
  })

  it('projects qualified task status without rewriting durable rows', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'qualified', planInput())
    world.database.prepare("UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?").run(plan.planId)
    const tasks = world.coordinator.qualifiedPlanTasks(lead.leadSessionId, plan.planId)
    expect(tasks[0]!.status).toBe('pending')
    expect(world.store.listPlanTasks(lead.leadSessionId)[0]!.status).toBe('accepted')
  })

  it('refuses a read on a frozen uncertain domain with the dedicated code', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    await world.coordinator.activationUncertain({
      leadSessionId: run.lead.leadSessionId,
      activationId: brandAs<'ActivationId'>(run.activationId),
      reason: 'unknown',
    })
    expect(errorCodeOf(() => world.coordinator.planGet({ actor: actorAt(world), input: {} }))).toBe('UNCERTAIN_EFFECT')
  })
})

describe('batch definition and revision', () => {
  it('refuses illegal batch definitions and revisions', () => {
    const world = mount()
    const lead = actorAt(world)
    expect(errorCodeOf(() => batchDefine(world, lead, 'no-task', batchInput()))).toBe('INVALID_STATE')
    openTask(world, lead)
    expect(errorCodeOf(() => batchDefine(world, lead, 'no-plan', batchInput()))).toBe('INVALID_STATE')
    const plan = planSet(world, lead, 'batch-plan', planInput({
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [] },
      ],
    }))
    expect(errorCodeOf(() => batchDefine(world, lead, 'stale-plan', batchInput({ planRevision: 99 })))).toBe('STALE_REVISION')
    const batch = batchDefine(world, lead, 'batch-one', batchInput({ planRevision: plan.revision }))
    expect(batch).toMatchObject({ revision: 1, status: 'planned' })
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-unknown-revise', batchInput({ planRevision: plan.revision, batchId: 'missing' })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-no-expected', batchInput({ planRevision: plan.revision, batchId: batch.batchId })))).toBe('STALE_REVISION')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-wrong-expected', batchInput({ planRevision: plan.revision, batchId: batch.batchId, expectedBatchRevision: 9 })))).toBe('STALE_REVISION')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-empty-tasks', batchInput({ planRevision: plan.revision, taskIds: [] })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-unknown-task', batchInput({ planRevision: plan.revision, taskIds: ['NOPE'] })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-lead-task', batchInput({ planRevision: plan.revision, taskIds: ['L1'] })))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-no-criteria', batchInput({ planRevision: plan.revision, taskIds: ['T2'], criteria: [] })))).toBe('INVALID_ARGUMENT')
    // Revising keeps the batch identity and advances its revision.
    const revised = batchDefine(world, lead, 'batch-revise', batchInput({ planRevision: plan.revision, batchId: batch.batchId, expectedBatchRevision: 1, taskIds: ['T1', 'T2'] }))
    expect(revised).toMatchObject({ batchId: batch.batchId, revision: 2, taskIds: ['T1', 'T2'] })
    // The same native operation replays its immutable revision.
    const replayOp = operation('batch-revise', 'batch')
    expect(world.coordinator.batchDefine({ actor: lead, operationKey: replayOp.operationKey, payloadHash: replayOp.payloadHash, input: batchInput({ planRevision: plan.revision, batchId: batch.batchId, expectedBatchRevision: 1, taskIds: ['T1', 'T2'] }) }))
      .toEqual(revised)
    expect(errorCodeOf(() => world.coordinator.batchDefine({ actor: lead, operationKey: replayOp.operationKey, payloadHash: 'x', input: batchInput({}) }))).toBe('CONFLICT')
    // A task already held by an open batch cannot join a second one.
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-conflict-task', batchInput({ planRevision: plan.revision, taskIds: ['T1'] })))).toBe('INVALID_STATE')
    // A dependency that became terminal can never back a new batch.
    const dependencyPlan = planSet(world, lead, 'dependency-plan', planInput({
      expectedRevision: 1,
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T3', title: 'dep', description: 'dep', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'D1', title: 'dependent', description: 'dependent', assignee: 'sidekick', dependsOn: ['T3'], criteria: [] },
      ],
    }))
    world.database.prepare("UPDATE plan_tasks SET status = 'cancelled' WHERE plan_task_id = 'T3'").run()
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch-terminal-dependency', batchInput({ planRevision: dependencyPlan.revision, taskIds: ['D1'] })))).toBe('INVALID_STATE')
  })

  it('refuses to revise a delegated batch and to start a batch over an accepted task', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'accepted-task-plan', planInput())
    world.database.prepare("UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?").run(plan.planId)
    // An accepted row without qualified proof is explicitly reopened.
    const reopened = batchDefine(world, lead, 'reopen', batchInput({ planRevision: plan.revision }))
    expect(reopened.status).toBe('planned')
    expect(world.coordinator.planGet({ actor: lead, input: {} }).plan!.tasks[0]!.status).toBe('pending')
    // A delegated batch cannot be revised.
    world.database.prepare("UPDATE batches SET status = 'delegating' WHERE batch_id = ?").run(reopened.batchId)
    expect(errorCodeOf(() => batchDefine(world, lead, 'revise-delegating', batchInput({ planRevision: 1, batchId: reopened.batchId, expectedBatchRevision: 1 })))).toBe('INVALID_STATE')
  })

  it('derives the batch criteria from the assigned tasks and refuses conflicting meanings', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'union-plan', planInput({
      tasks: [
        {
          taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [],
          criteria: [{ criterionId: 'C1', description: 'clamp works', required: true, evidenceRequired: false }],
        },
      ],
    }))
    const derived = batchDefine(world, lead, 'union-batch', { planRevision: 1, taskIds: ['T1'], objective: 'do it', constraints: [], reason: 'union' })
    expect(derived.status).toBe('planned')
    const snapshot = world.coordinator.snapshot(lead.leadSessionId)
    expect(snapshot.batches[0]!.criteria.map(criterion => criterion.criterionId)).toEqual(['C1'])
    world.coordinator.abandonBatch({ actor: lead, input: { batchId: derived.batchId, reason: 'free the task' } })
    // Two tasks with the same criterion id meaning different things cannot merge.
    const second = planSet(world, lead, 'union-plan-2', planInput({
      expectedRevision: 1,
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [{ criterionId: 'C1', description: 'clamp works', required: true, evidenceRequired: false }] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [{ criterionId: 'C1', description: 'different meaning', required: true, evidenceRequired: false }] },
      ],
    }))
    expect(second.revision).toBe(2)
    expect(errorCodeOf(() => batchDefine(world, lead, 'union-conflict', { planRevision: 2, taskIds: ['T1', 'T2'], reason: 'union' }))).toBe('CONFLICT')
  })
})

describe('task progress', () => {
  it('refuses illegal progress updates with stable codes', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    expect(errorCodeOf(() => implement(world, sidekick, 'unknown-task', 'NOPE', {}))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => progress(world, sidekick, 'illegal-transition', { taskId: 'T1', status: 'pending' }))).toBe('INVALID_STATE')
    // The recorded transition owns its immutable result.
    const first = implement(world, sidekick, 'implemented', 'T1', { expectedBatchRevision: 1})
    const replay = operation('implemented-implemented', 'progress')
    expect(world.coordinator.taskProgress({ actor: sidekick, operationKey: replay.operationKey, payloadHash: replay.payloadHash, input: { taskId: 'T1', status: 'implemented' } })).toEqual(first)
    expect(errorCodeOf(() => world.coordinator.taskProgress({ actor: sidekick, operationKey: replay.operationKey, payloadHash: 'x', input: { taskId: 'T1', status: 'implemented' } }))).toBe('CONFLICT')
    expect(errorCodeOf(() => progress(world, sidekick, 'late', { taskId: 'T1', status: 'running', expectedBatchRevision: 9 }))).toBe('STALE_REVISION')
    void run
  })

  it('refuses a Sidekick progress update outside its own batch or after the batch closes', async () => {
    const world = mount()
    const run = await plannedBatch(world, {
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [] },
      ],
      batchCriteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    })
    const sidekick = sidekickActorOf(world)
    // T2 exists in the plan but was never assigned to this batch.
    expect(errorCodeOf(() => implement(world, sidekick, 'other-task', 'T2', {}))).toBe('NOT_AUTHORIZED')
    // A content generation newer than the batch freeze invalidates the snapshot.
    world.database.prepare("UPDATE plan_tasks SET description = 'changed content', content_revision = 2 WHERE plan_task_id = 'T1'").run()
    expect(errorCodeOf(() => progress(world, sidekickActorOf(world), 'stale', { taskId: 'T1', status: 'running' }))).toBe('STALE_REVISION')
    void run
  })

  it('refuses progress when frozen snapshot content changed without a generation advance (M12)', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    // The generation does not advance past batch.planRevision; only the frozen
    // content mutation can prove the task no longer matches the snapshot.
    world.database.prepare("UPDATE plan_tasks SET title = 'tampered title', content_revision = 1 WHERE plan_task_id = 'T1'").run()
    expect(errorCodeOf(() => progress(world, sidekickActorOf(world), 'snapshot-tampered', { taskId: 'T1', status: 'running' }))).toBe('STALE_REVISION')
    expect(world.store.listTaskProgress(run.lead.leadSessionId)).toHaveLength(0)
    expect(world.store.listBatches(run.lead.leadSessionId)[0]!.status).toBe('active')
    void run
  })

  it('refuses acceptance when frozen snapshot content changed without a generation advance (M12)', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})
    await reportAndCommit(world, sidekick, 'report')
    const lead = actorAt(world)
    world.database.prepare("UPDATE plan_tasks SET title = 'tampered title', content_revision = 1 WHERE plan_task_id = 'T1'").run()
    expect(errorCodeOf(() => acceptBatch(world, lead, 'tampered-snapshot', {
      batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
    }))).toBe('INVALID_STATE')
    expect(world.store.listAcceptances(lead.leadSessionId)).toHaveLength(0)
    expect(world.store.listBatches(lead.leadSessionId)[0]!.status).toBe('awaiting-review')
  })

  it('refuses progress without an active task, plan or batch attribution', () => {
    const world = mount()
    const lead = actorAt(world)
    expect(errorCodeOf(() => implement(world, lead, 'no-user-task', 'T1', {}))).toBe('INVALID_STATE')
    openTask(world, lead)
    expect(errorCodeOf(() => implement(world, lead, 'no-plan', 'T1', {}))).toBe('INVALID_STATE')
  })

  it('records a Lead generation for legacy Lead-owned work and projects the note', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'legacy-plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [] }],
    }))
    // Legacy rows carry no content generation; the Lead starts it at the plan head.
    world.database.prepare("UPDATE plan_tasks SET content_revision = NULL WHERE plan_task_id = 'L1'").run()
    const done = progress(world, lead, 'lead-legacy', { taskId: 'L1', status: 'running', note: '  started  ' })
    expect(done.status).toBe('running')
    const stored = world.store.listTaskProgress(lead.leadSessionId).at(-1)!
    expect(stored.note).toBe('started')
    expect(stored.contentRevision).toBe(1)
  })
})

describe('batch acceptance and abandonment', () => {
  it('persists a failed conclusion and keeps the batch awaiting review', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})
    await reportAndCommit(world, sidekick, 'report')
    const lead = actorAt(world)
    const failed = acceptBatch(world, lead, 'fail', {
      batchId: run.batchId,
      expectedBatchRevision: 1,
      verdict: 'fail',
      criteriaResults: [{ criterionId: 'B1', result: 'fail', explanation: 'the oracle failed' }],
    })
    expect(failed).toMatchObject({ status: 'awaiting-review', verdict: 'fail', failedCriteria: ['B1'] })
    const snapshot = world.coordinator.snapshot(lead.leadSessionId)
    expect(snapshot.batches[0]!.status).toBe('awaiting-review')
    expect(snapshot.acceptances[0]!.verdict).toBe('fail')
    // The exact replay is answered from the recorded conclusion.
    const replay = operation('fail', 'accept')
    expect(world.coordinator.acceptBatch({ actor: lead, operationKey: replay.operationKey, payloadHash: replay.payloadHash, input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'fail', explanation: 'the oracle failed' }] } }))
      .toEqual(failed)
    expect(errorCodeOf(() => world.coordinator.acceptBatch({ actor: lead, operationKey: replay.operationKey, payloadHash: 'x', input: { batchId: run.batchId } }))).toBe('CONFLICT')
    // A replayed rejection is not replayable as another acceptance kind.
    world.database.prepare("UPDATE acceptances SET kind = 'global' WHERE batch_id = ?").run(run.batchId)
    expect(errorCodeOf(() => world.coordinator.acceptBatch({ actor: lead, operationKey: replay.operationKey, payloadHash: replay.payloadHash, input: { batchId: run.batchId } }))).toBe('CONFLICT')
  })

  it('refuses acceptance in every illegal batch state', async () => {
    const planned = mount()
    const plannedLead = actorAt(planned)
    openTask(planned, plannedLead)
    const plannedPlan = planSet(planned, plannedLead, 'planned-plan', planInput())
    const plannedBatchId = batchDefine(planned, plannedLead, 'planned-batch', batchInput({ planRevision: plannedPlan.revision }))
    expect(errorCodeOf(() => acceptBatch(planned, plannedLead, 'missing', { batchId: 'missing-batch', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => acceptBatch(planned, plannedLead, 'not-under-review', { batchId: plannedBatchId.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})

    await reportAndCommit(world, sidekick, 'report')
    const leadNow = actorAt(world)
    expect(errorCodeOf(() => acceptBatch(world, leadNow, 'stale', { batchId: run.batchId, expectedBatchRevision: 9, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'done' }] }))).toBe('STALE_REVISION')
    // A batch without formal criteria is not acceptable.
    world.database.prepare("UPDATE batches SET criteria_json = '[]' WHERE batch_id = ?").run(run.batchId)
    expect(errorCodeOf(() => acceptBatch(world, leadNow, 'no-criteria', { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
  })

  it('refuses a pass before the batch work is implemented', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    await reportAndCommit(world, sidekick, 'report')
    const lead = actorAt(world)
    expect(errorCodeOf(() => acceptBatch(world, lead, 'not-implemented', {
      batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'done' }],
    }))).toBe('INVALID_STATE')
  })

  it('accepts a formally implemented batch and terminates its Sidekick', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})
    await reportAndCommit(world, sidekick, 'report')
    const lead = actorAt(world)
    const accepted = acceptBatch(world, lead, 'pass', {
      batchId: run.batchId,
      expectedBatchRevision: 1,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
    })
    expect(accepted).toMatchObject({ status: 'accepted', verdict: 'pass' })
    const snapshot = world.coordinator.snapshot(lead.leadSessionId)
    expect(snapshot.batches[0]!.status).toBe('accepted')
    expect(snapshot.planTasks[0]!.status).toBe('accepted')
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(snapshot.acceptances[0]!.taskContent).toEqual([{ taskId: 'T1', contentRevision: 1 }])
    expect(world.coordinator.planGet({ actor: lead, input: {} }).plan!.status).toBe('awaiting-global-review')
  })

  it('abandons a decided batch and refuses an active one', async () => {
    const planned = mount()
    const plannedLead = actorAt(planned)
    openTask(planned, plannedLead)
    expect(errorCodeOf(() => planned.coordinator.abandonBatch({ actor: plannedLead, input: { batchId: 'missing', reason: 'x' } }))).toBe('INVALID_ARGUMENT')
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    await reportAndCommit(world, sidekick, 'report')
    const leadNow = actorAt(world)
    world.database.prepare("UPDATE batches SET status = 'active' WHERE batch_id = ?").run(run.batchId)
    expect(errorCodeOf(() => world.coordinator.abandonBatch({ actor: actorAt(world), input: { batchId: run.batchId, reason: 'x' } }))).toBe('INVALID_STATE')
    world.database.prepare("UPDATE batches SET status = 'awaiting-review' WHERE batch_id = ?").run(run.batchId)
    const abandoned = world.coordinator.abandonBatch({ actor: leadNow, input: { batchId: run.batchId, reason: 'user abandoned it' } })
    expect(abandoned).toMatchObject({ status: 'abandoned' })
    const snapshot = world.coordinator.snapshot(leadNow.leadSessionId)
    expect(snapshot.batches[0]!.status).toBe('abandoned')
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
  })
})

describe('global acceptance', () => {
  it('refuses structurally illegal global conclusions', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(errorCodeOf(() => globalAccept(world, lead, 'no-task', { verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
    openTask(world, lead)
    expect(errorCodeOf(() => globalAccept(world, lead, 'no-plan-fail', { verdict: 'fail', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'looks done' }] }))).toBe('INVALID_ARGUMENT')
    const pass = globalAccept(world, lead, 'minimal-pass', { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'delivered' }] })
    expect(pass).toMatchObject({ status: 'accepted', verdict: 'pass' })
    // Replays report the immutable conclusion.
    const replay = operation('minimal-pass', 'global')
    expect(world.coordinator.globalAccept({ actor: lead, operationKey: replay.operationKey, payloadHash: replay.payloadHash, input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'delivered' }] } })).toEqual(pass)
    expect(errorCodeOf(() => world.coordinator.globalAccept({ actor: lead, operationKey: replay.operationKey, payloadHash: 'x', input: { verdict: 'pass', criteriaResults: [] } }))).toBe('CONFLICT')
    expect(errorCodeOf(() => globalAccept(world, lead, 'already-accepted', { verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
  })

  it('refuses open batches, missing revisions, implementation gaps and empty criteria', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const lead = actorAt(world)
    expect(errorCodeOf(() => globalAccept(world, lead, 'open-batch', { planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] }))).toBe('INVALID_STATE')
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})
    await reportAndCommit(world, sidekick, 'report')
    const leadNow = actorAt(world)
    expect(errorCodeOf(() => globalAccept(world, leadNow, 'no-revision', { verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => globalAccept(world, leadNow, 'stale-revision', { planRevision: 9, verdict: 'pass', criteriaResults: [] }))).toBe('STALE_REVISION')
    // The batch is still awaiting review, so its task is not finished.
    expect(errorCodeOf(() => globalAccept(world, leadNow, 'unfinished', { planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] }))).toBe('INVALID_STATE')
    acceptBatch(world, actorAt(world), 'accept-batch', {
      batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
    })
    world.database.prepare("UPDATE plans SET criteria_json = '[]' WHERE plan_id = ?").run(run.planId)
    expect(errorCodeOf(() => globalAccept(world, actorAt(world), 'no-global-criteria', { planRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
  })

  it('records a failed global conclusion and moves the plan to review', async () => {
    const world = mount()
    const run = await plannedBatch(world)
    const sidekick = sidekickActorOf(world)
    implement(world, sidekick, 'done', 'T1', { expectedBatchRevision: 1})
    await reportAndCommit(world, sidekick, 'report')
    acceptBatch(world, actorAt(world), 'accept-batch', {
      batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
    })
    const failed = globalAccept(world, actorAt(world), 'global-fail', {
      planRevision: 1, verdict: 'fail',
      criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'a regression remains' }],
    })
    expect(failed).toMatchObject({ status: 'active', verdict: 'fail', failedCriteria: ['CG'] })
    expect(world.store.listPlans(actorAt(world).leadSessionId)[0]!.status).toBe('awaiting-global-review')
  })
})

describe('Lead task acceptance', () => {
  it('refuses task acceptance outside a planned Lead-owned implemented task', () => {
    const world = mount()
    const lead = actorAt(world)
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'no-task', { taskId: 'T1', planRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
    openTask(world, lead)
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'no-plan', { taskId: 'T1', planRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_STATE')
    planSet(world, lead, 'task-plan', planInput({
      tasks: [
        { taskId: 'L1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [] },
        { taskId: 'S1', title: 'sidekick work', description: 'sidekick work', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'L2', title: 'dependent', description: 'dependent', assignee: 'lead', dependsOn: ['S1'], criteria: [] },
      ],
    }))
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'stale-plan', { taskId: 'L1', planRevision: 9, verdict: 'pass', criteriaResults: [] }))).toBe('STALE_REVISION')
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'unknown-task', { taskId: 'NOPE', planRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'sidekick-task', { taskId: 'S1', planRevision: 1, verdict: 'pass', criteriaResults: [] }))).toBe('NOT_AUTHORIZED')
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'not-implemented', { taskId: 'L1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] }))).toBe('INVALID_STATE')
    implement(world, lead, 'implemented', 'L1', {})
    // A pass still needs every dependency accepted.
    implement(world, lead, 'dependent-implemented', 'L2', {})
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'dependent', { taskId: 'L2', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] }))).toBe('INVALID_STATE')
  })

  it('records a failed task conclusion without minting a pass', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'fail-plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    implement(world, lead, 'implemented', 'L1', {})
    const failed = acceptLeadTask(world, lead, 'fail', {
      taskId: 'L1', planRevision: 1, verdict: 'fail',
      criteriaResults: [{ criterionId: 'CG', result: 'unverified', explanation: 'not proven' }],
    })
    expect(failed).toMatchObject({ status: 'implemented', verdict: 'fail', unverifiedCriteria: ['CG'] })
    expect(world.store.listPlanTasks(lead.leadSessionId)[0]!.status).toBe('implemented')
    // A later pass produces the accepted state; a further conclusion is refused.
    acceptLeadTask(world, lead, 'pass', {
      taskId: 'L1', planRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'verified' }],
    })
    expect(errorCodeOf(() => acceptLeadTask(world, lead, 'already', { taskId: 'L1', planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'late' }] }))).toBe('INVALID_STATE')
    // The recorded nonterminal conclusion replays exactly.
    const replay = operation('fail', 'task-accept')
    expect(world.coordinator.acceptLeadTask({ actor: lead, operationKey: replay.operationKey, payloadHash: replay.payloadHash, input: { taskId: 'L1', planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'unverified', explanation: 'not proven' }] } }))
      .toEqual(failed)
    expect(errorCodeOf(() => world.coordinator.acceptLeadTask({ actor: lead, operationKey: replay.operationKey, payloadHash: 'x', input: { taskId: 'L1', planRevision: 1, verdict: 'fail', criteriaResults: [] } }))).toBe('CONFLICT')
  })

  it('refuses task conclusions whose cited evidence cannot prove Lead work', () => {
    const world = mount()
    const lead = actorAt(world)
    const userTask = openTask(world, lead)
    planSet(world, lead, 'evidence-plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    implement(world, lead, 'implemented', 'L1', {})
    const missing = mintRef(referenceScopeOf('lead'), 'ev-missing')
    const control = seedEvidence(world, { evidenceId: 'ev-control', category: 'control' })
    const unknownOrigin = seedEvidence(world, { evidenceId: 'ev-unknown', originKnown: false })
    const otherTask = seedEvidence(world, { evidenceId: 'ev-other-task', userTaskId: brandAs<'UserTaskId'>('other') })
    const pruned = seedEvidence(world, { evidenceId: 'ev-pruned', completeness: 'pruned', userTaskId: userTask })
    const cases: Array<[string, string, string]> = [
      ['missing', missing, 'EVIDENCE_UNAVAILABLE'],
      ['control', control, 'INVALID_ARGUMENT'],
      ['unknown', unknownOrigin, 'EVIDENCE_UNAVAILABLE'],
      ['other', otherTask, 'NOT_AUTHORIZED'],
      ['pruned', pruned, 'EVIDENCE_UNAVAILABLE'],
    ]
    for (const [seed, ref, code] of cases) {
      const actual = errorCodeOf(() => acceptLeadTask(world, lead, seed, {
        taskId: 'L1', planRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'CG', result: 'pass', evidenceRefs: [ref], explanation: 'with evidence' }],
      }))
      expect([seed, actual]).toEqual([seed, code])
    }
  })
})
