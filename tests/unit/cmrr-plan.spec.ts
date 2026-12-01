/**
 * CMRR PLAN-01…05 plan, batch and acceptance integrity (E1).
 *
 * The nine original independent counterexamples are converted here into positive
 * correctness contracts: acceptance binds the task content a batch implemented, a
 * Lead can formally accept its own share of the plan, a planned batch may revise
 * its own membership, one batch revision names one source plan revision, and an
 * idempotent replay returns its original result.
 *
 * @module tests/unit/cmrr-plan
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import type { ToolEvidenceRecord } from '../../packages/contracts/src/domain.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { deriveEvidenceId } from '../../packages/host/src/evidence/index.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-cmrr-plan-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({ store, nextSessionId: () => 'sk-' + String(++counter), generateId: prefix => prefix + '-' + String(++counter) })
  const world = { dir, database, store, coordinator }
  mounted.push(world)
  return world
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try {
      entry.database.close()
    } catch {
      // already closed
    }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function leadActor(world: Mounted, lead: string): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function sidekickActor(world: Mounted, lead: string, session: string): TrustedActor {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(session),
    role: 'sidekick',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function op(seed: string, lead: string, source = lead, kind = 'command'): { operationKey: OperationKey; payloadHash: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: source, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
  }
}

function openTask(world: Mounted, lead: string): string {
  leadActor(world, lead)
  const userTaskId = world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>(lead), sessionId: brandAs<'NativeSessionId'>(lead), text: 'build the feature' })
  if (userTaskId === null) throw new Error('expected an open user task')
  return String(userTaskId)
}

/** A two-task sidekick plan with one evidence free plan criterion. */
function definition(title: string, options: { readonly assignee?: 'lead' | 'sidekick'; readonly taskCriteria?: readonly { criterionId: string; description: string; required?: boolean; evidenceRequired?: boolean }[]; readonly secondTitle?: string } = {}) {
  return {
    objective: 'deliver the increment',
    constraints: [],
    criteria: [{ criterionId: 'C1', description: 'the delivered tree contains the increment', required: true, evidenceRequired: false }],
    tasks: [
      { taskId: 'T1', title, description: title, assignee: options.assignee ?? 'sidekick', dependsOn: [], criteria: options.taskCriteria === undefined ? [] : [...options.taskCriteria] },
      { taskId: 'T2', title: options.secondTitle ?? 'test the increment', description: 'cover the feature', assignee: 'sidekick', dependsOn: ['T1'], criteria: [] },
    ],
  }
}

function createPlan(world: Mounted, lead: string, seed: string, input = definition('implement ' + seed)) {
  const actor = leadActor(world, lead)
  return world.coordinator.planSet({ actor, ...op(seed + '-plan', lead, lead, 'plan'), input: { ...input, reason: 'initial plan' } })
}

function defineBatch(world: Mounted, lead: string, planRevision: number, seed: string, taskIds: readonly string[] = ['T1', 'T2'], criteria = [{ criterionId: 'B1', description: 'the increment passes with real command output', required: true, evidenceRequired: true }]) {
  const actor = leadActor(world, lead)
  return world.coordinator.batchDefine({
    actor,
    ...op(seed + '-batch', lead, lead, 'batch'),
    input: { planRevision, taskIds: [...taskIds], objective: 'deliver the increment', criteria, reason: 'first batch' },
  })
}

async function delegate(world: Mounted, lead: string, seed: string, batchId: string): Promise<{ sessionId: string; activationId: string }> {
  const actor = leadActor(world, lead)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'execute the batch', batchId },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: op(seed + '-delegate', lead),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  if (boundary.kind !== 'start-activation') throw new Error('expected a start activation')
  world.coordinator.markStartSentSync(boundary.plan.activationId)
  await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'receipt-' + seed })
  return { sessionId: String(acceptance.activation!.sessionId), activationId: String(boundary.plan.activationId) }
}

async function complete(world: Mounted, lead: string, session: string, activationId: string, seed: string): Promise<void> {
  const actor = sidekickActor(world, lead, session)
  const acceptance = await world.coordinator.prepareHandoff({ actor, input: { kind: 'complete', message: 'batch finished ' + seed }, route: {}, context: op(seed + '-complete', lead, session, 'handoff') })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  expect(boundary.kind).toBe('none')
  const settlement = await world.coordinator.settleActivation({ leadSessionId: actor.leadSessionId, activationId: brandAs<'ActivationId'>(activationId), report: 'closing output', stopReason: 'completed' })
  if (settlement.kind !== 'deliver-report') throw new Error('expected a report delivery: ' + settlement.reason)
  expect(world.coordinator.markReportSentSync(settlement.plan.effectId)).not.toBeNull()
  await world.coordinator.reportDelivered({ leadSessionId: actor.leadSessionId, effectId: settlement.plan.effectId, receipt: 'delivery-' + seed })
}

function progress(world: Mounted, lead: string, session: string, seed: string, taskId: string, status: 'running' | 'implemented', expectedBatchRevision?: number): void {
  world.coordinator.taskProgress({
    actor: sidekickActor(world, lead, session),
    ...op(seed, lead, session, 'progress'),
    input: { taskId, status, ...expectedBatchRevision === undefined ? {} : { expectedBatchRevision } },
  })
}

function evidence(world: Mounted, lead: string, options: { sessionId: string; batchId: string; userTaskId: string; seed: string }): string {
  const scope = referenceScopeOf(lead)
  const nativeCallId = 'call-' + options.seed
  const evidenceId = deriveEvidenceId(lead, options.sessionId, nativeCallId, 1)
  const stamp = new Date().toISOString()
  const record: ToolEvidenceRecord = {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    evidenceId,
    nativeSessionId: brandAs<'NativeSessionId'>(options.sessionId),
    nativeCallId,
    rootCallId: 'root-' + options.seed,
    parentCallId: null,
    subCallId: nativeCallId,
    callEventSeq: 10,
    resultEventSeq: 11,
    occurrenceSeq: 1,
    toolName: 'bash',
    category: 'work',
    argumentsJson: '{"command":"pnpm test"}',
    resultJson: '{"exitCode":0,"stdout":"tests passed"}',
    errorText: null,
    resultStatus: 'success',
    completeness: 'full',
    contentHash: null,
    bytes: 32,
    sourceRole: 'sidekick',
    userTaskId: brandAs<'UserTaskId'>(options.userTaskId),
    batchId: brandAs<'BatchId'>(options.batchId),
    activationId: null,
    originKnown: true,
    createdAt: stamp,
    updatedAt: stamp,
  }
  world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.insertToolEvidence(record))
  return mintRef(scope, evidenceId)
}

/** Shortest path to one formal batch awaiting review, with all tasks implemented. */
async function reviewedBatch(world: Mounted, lead: string, seed: string): Promise<{ batchId: string; sessionId: string; userTaskId: string; planRevision: number; evidenceRef: string }> {
  const userTaskId = openTask(world, lead)
  const plan = createPlan(world, lead, seed + '-plan')
  const batch = defineBatch(world, lead, plan.revision, seed + '-batch')
  const started = await delegate(world, lead, seed + '-delegate', String(batch.batchId))
  progress(world, lead, started.sessionId, seed + '-p1', 'T1', 'implemented', 1)
  progress(world, lead, started.sessionId, seed + '-p2', 'T2', 'implemented', 1)
  const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: seed + '-evidence' })
  await complete(world, lead, started.sessionId, started.activationId, seed + '-complete')
  return { batchId: String(batch.batchId), sessionId: started.sessionId, userTaskId, planRevision: plan.revision, evidenceRef }
}

function passBatch(world: Mounted, lead: string, seed: string, batchId: string, evidenceRef: string): void {
  world.coordinator.acceptBatch({
    actor: leadActor(world, lead),
    ...op(seed, lead),
    input: {
      batchId,
      expectedBatchRevision: 1,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [evidenceRef] }],
    },
  })
}

describe('CMRR PLAN-01 — acceptance binds the task content the batch implemented (E1)', () => {
  it('refuses to accept task content that was revised after the batch froze its snapshot', async () => {
    const world = mount()
    const lead = 'lead-plan01'
    const reviewed = await reviewedBatch(world, lead, 'p1')
    // The old batch froze "implement p1-plan"; the plan then rewrites the same
    // taskId with different content the batch never implemented.
    createPlanRevision(world, lead, 'p1-revise', definition('a completely new mandatory behaviour'), 1)
    expect(() => passBatch(world, lead, 'p1-pass', reviewed.batchId, reviewed.evidenceRef)).toThrow(/revised after batch|frozen content/)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.acceptances).toHaveLength(0)
    expect(snapshot.planTasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('implemented')
  })

  it('still accepts an old batch when an unrelated task was revised', async () => {
    const world = mount()
    const lead = 'lead-plan01-unrelated'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'p2-plan')
    const batch = defineBatch(world, lead, plan.revision, 'p2-batch', ['T1'])
    const started = await delegate(world, lead, 'p2-delegate', String(batch.batchId))
    progress(world, lead, started.sessionId, 'p2-p1', 'T1', 'implemented', 1)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: 'p2-evidence' })
    await complete(world, lead, started.sessionId, started.activationId, 'p2-complete')
    // Only the unrelated T2 changes; the batch never contained it.
    createPlanRevision(world, lead, 'p2-revise', {
      ...definition('implement p2-plan'),
      tasks: [
        { taskId: 'T1', title: 'implement p2-plan', description: 'implement p2-plan', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'an unrelated rewrite', description: 'the other task changed', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
      ],
    }, 1)
    passBatch(world, lead, 'p2-pass', String(batch.batchId), evidenceRef)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.acceptances).toHaveLength(1)
    expect(snapshot.planTasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('accepted')
    // The unrelated task keeps its own progress and is not silently accepted.
    expect(snapshot.planTasks.find(task => String(task.planTaskId) === 'T2')?.status).toBe('pending')
  })
})

/** Revise the plan to new content with an explicit expected revision. */
function createPlanRevision(world: Mounted, lead: string, seed: string, input: ReturnType<typeof definition>, expectedRevision: number) {
  const actor = leadActor(world, lead)
  return world.coordinator.planSet({ actor, ...op(seed, lead, lead, 'plan'), input: { ...input, expectedRevision, reason: 'scope changed' } })
}

describe('CMRR PLAN-02 — the Lead can formally accept its own assigned work (E1)', () => {
  it('accepts a Lead-owned implemented task through the global acceptance transaction', async () => {
    const world = mount()
    const lead = 'lead-plan02'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'p3-plan', {
      ...definition('lead implements the harness', { assignee: 'lead' }),
      tasks: [{ taskId: 'T1', title: 'lead implements the harness', description: 'write the harness', assignee: 'lead' as const, dependsOn: [], criteria: [] }],
    })
    const actor = leadActor(world, lead)
    world.coordinator.taskProgress({ actor, ...op('p3-run', lead), input: { taskId: 'T1', status: 'running' } })
    world.coordinator.taskProgress({ actor, ...op('p3-impl', lead), input: { taskId: 'T1', status: 'implemented' } })
    // Without the structured task acceptance the global conclusion cannot pass.
    expect(() => world.coordinator.globalAccept({
      actor,
      ...op('p3-global-1', lead),
      input: { planRevision: plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the harness is present' }] },
    })).toThrow(/not accepted|taskAcceptances/)
    const accepted = world.coordinator.globalAccept({
      actor,
      ...op('p3-global-2', lead),
      input: {
        planRevision: plan.revision,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the harness is present' }],
        taskAcceptances: [{ taskId: 'T1', verdict: 'pass', criteriaResults: [] }],
      },
    })
    expect(accepted.status).toBe('accepted')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.planTasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('accepted')
    expect(snapshot.acceptances.filter(record => record.kind === 'task')).toHaveLength(1)
    expect(String(snapshot.userTasks[0]?.userTaskId)).toBe(userTaskId)
    // No extra Sidekick, activation or batch was created for it.
    expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(0)
    expect(snapshot.batches).toHaveLength(0)
  })

  it('refuses a task acceptance for a Sidekick-assigned task', async () => {
    const world = mount()
    const lead = 'lead-plan02-neg'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p4-plan')
    const actor = leadActor(world, lead)
    expect(() => world.coordinator.globalAccept({
      actor,
      ...op('p4-global', lead),
      input: {
        planRevision: plan.revision,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'verified' }],
        taskAcceptances: [{ taskId: 'T1', verdict: 'pass', criteriaResults: [] }],
      },
    })).toThrow(/not assigned to the Lead/)
  })
})

describe('CMRR PLAN-03 — a planned batch may revise its own membership (E1)', () => {
  it('keeps, partially replaces and fully replaces its own task set', () => {
    const world = mount()
    const lead = 'lead-plan03'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p5-plan')
    const batch = defineBatch(world, lead, plan.revision, 'p5-batch')
    const actor = leadActor(world, lead)
    const revise = (seed: string, taskIds: string[], expected: number) => world.coordinator.batchDefine({
      actor,
      ...op(seed, lead, lead, 'batch'),
      input: { planRevision: plan.revision, batchId: String(batch.batchId), expectedBatchRevision: expected, taskIds, objective: 'deliver', criteria: [{ criterionId: 'B1', description: 'tests pass', required: true, evidenceRequired: true }], reason: 'revise' },
    })
    // Keep the same members.
    expect(revise('p5-r1', ['T1', 'T2'], 1).revision).toBe(2)
    // Drop one member.
    expect(revise('p5-r2', ['T1'], 2).revision).toBe(3)
    // Fully replace.
    expect(revise('p5-r3', ['T2'], 3).revision).toBe(4)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]?.taskIds.map(String)).toEqual(['T2'])
  })

  it('still refuses a task held by another open batch', () => {
    const world = mount()
    const lead = 'lead-plan03-neg'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p6-plan')
    defineBatch(world, lead, plan.revision, 'p6-batch-a', ['T1'])
    expect(() => defineBatch(world, lead, plan.revision, 'p6-batch-b', ['T1'])).toThrow(/already belongs to an open batch/)
  })
})

describe('CMRR PLAN-04 — one batch revision names one source plan revision (E1)', () => {
  it('keeps the current row and its immutable revision on the same plan revision', () => {
    const world = mount()
    const lead = 'lead-plan04'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p7-plan')
    const batch = defineBatch(world, lead, plan.revision, 'p7-batch', ['T1'])
    createPlanRevision(world, lead, 'p7-revise', {
      ...definition('implement p7-plan'),
      tasks: [
        { taskId: 'T1', title: 'implement p7-plan', description: 'implement p7-plan', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'test the increment', description: 'cover the feature', assignee: 'sidekick' as const, dependsOn: ['T1'], criteria: [] },
      ],
    }, 1)
    const revised = world.coordinator.batchDefine({
      actor: leadActor(world, lead),
      ...op('p7-batch-2', lead, lead, 'batch'),
      input: {
        planRevision: 2,
        batchId: String(batch.batchId),
        expectedBatchRevision: 1,
        taskIds: ['T2'],
        objective: 'deliver the increment',
        criteria: [{ criterionId: 'B1', description: 'the increment passes with real command output', required: true, evidenceRequired: true }],
        reason: 'revise after the plan change',
      },
    })
    expect(revised.revision).toBe(2)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const current = snapshot.batches.find(entry => String(entry.batchId) === String(batch.batchId))!
    const revisionRow = snapshot.batchRevisions.find(entry => String(entry.batchId) === String(batch.batchId) && entry.revision === 2)!
    expect(current.planRevision).toBe(revisionRow.planRevision)
    expect(revisionRow.planRevision).toBe(2)
  })
})

describe('CMRR PLAN-05 — an idempotent replay returns the original result (E1)', () => {
  it('returns the plan revision the original operation produced', () => {
    const world = mount()
    const lead = 'lead-plan05-plan'
    openTask(world, lead)
    const actor = leadActor(world, lead)
    const first = op('p8-plan', lead, lead, 'plan')
    const created = world.coordinator.planSet({ actor, ...first, input: { ...definition('first content'), reason: 'initial plan' } })
    expect(created.revision).toBe(1)
    createPlanRevision(world, lead, 'p8-revise', definition('second content'), 1)
    // A delayed retry of the first operation returns revision 1, not the head.
    const replay = world.coordinator.planSet({ actor, ...first, input: { ...definition('first content'), reason: 'initial plan' } })
    expect(replay.revision).toBe(1)
    expect(replay.taskIds).toEqual(['T1', 'T2'])
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.plans[0]?.revision).toBe(2)
    expect(snapshot.planRevisions).toHaveLength(2)
  })

  it('returns the batch revision the original definition produced', () => {
    const world = mount()
    const lead = 'lead-plan05-batch'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p9-plan')
    const actor = leadActor(world, lead)
    const original = op('p9-batch', lead, lead, 'batch')
    const input = { planRevision: plan.revision, taskIds: ['T1'], objective: 'deliver', criteria: [{ criterionId: 'B1', description: 'tests pass', required: true, evidenceRequired: true }], reason: 'define' }
    const defined = world.coordinator.batchDefine({ actor, ...original, input })
    expect(defined.revision).toBe(1)
    world.coordinator.batchDefine({
      actor,
      ...op('p9-revise', lead, lead, 'batch'),
      input: { ...input, batchId: String(defined.batchId), expectedBatchRevision: 1, taskIds: ['T2'], reason: 'revised' },
    })
    const replay = world.coordinator.batchDefine({ actor, ...original, input })
    expect(replay.revision).toBe(1)
    expect(replay.taskIds).toEqual(['T1'])
    expect(replay.status).toBe('planned')
  })

  it('returns the task revision the original progress transition produced', () => {
    const world = mount()
    const lead = 'lead-plan05-progress'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'p10-plan')
    const actor = leadActor(world, lead)
    const first = op('p10-run', lead, lead, 'progress')
    const run = world.coordinator.taskProgress({ actor, ...first, input: { taskId: 'T1', status: 'running' } })
    expect(run.revision).toBe(2)
    world.coordinator.taskProgress({ actor, ...op('p10-impl', lead), input: { taskId: 'T1', status: 'implemented' } })
    const replay = world.coordinator.taskProgress({ actor, ...first, input: { taskId: 'T1', status: 'running' } })
    expect(replay.revision).toBe(2)
    expect(replay.status).toBe('running')
    expect(plan.revision).toBe(1)
  })

  it('rejects the same operation key with a different payload', () => {
    const world = mount()
    const lead = 'lead-plan05-conflict'
    openTask(world, lead)
    const actor = leadActor(world, lead)
    const original = op('p11-plan', lead, lead, 'plan')
    world.coordinator.planSet({ actor, ...original, input: { ...definition('first content'), reason: 'initial plan' } })
    expect(() => world.coordinator.planSet({
      actor,
      operationKey: original.operationKey,
      payloadHash: hashPayload({ different: true }),
      input: { ...definition('different content'), reason: 'initial plan' },
    })).toThrow(/different plan payload/)
  })
})
