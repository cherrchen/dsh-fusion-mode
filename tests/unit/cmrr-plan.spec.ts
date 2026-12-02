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
    causalVerified: true,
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

/** Lead-attributed raw work evidence with the causal proof and observed generation of a real paired call. */
function leadEvidence(world: Mounted, lead: string, options: { userTaskId: string; seed: string; observedPlanRevision?: number }): string {
  const scope = referenceScopeOf(lead)
  const nativeCallId = 'call-' + options.seed
  const evidenceId = deriveEvidenceId(lead, lead, nativeCallId, 1)
  const stamp = new Date().toISOString()
  const record: ToolEvidenceRecord = {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    evidenceId,
    nativeSessionId: brandAs<'NativeSessionId'>(lead),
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
    sourceRole: 'lead',
    userTaskId: brandAs<'UserTaskId'>(options.userTaskId),
    batchId: null,
    activationId: null,
    originKnown: true,
    causalVerified: true,
    observedPlanRevision: options.observedPlanRevision ?? 1,
    createdAt: stamp,
    updatedAt: stamp,
  }
  world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.insertToolEvidence(record))
  return mintRef(scope, evidenceId)
}

function leadProgress(world: Mounted, lead: string, seed: string, taskId: string, status: 'running' | 'implemented'): void {
  const actor = leadActor(world, lead)
  world.coordinator.taskProgress({ actor, ...op(seed, lead, lead, 'progress'), input: { taskId, status } })
}

function acceptLeadTask(world: Mounted, lead: string, seed: string, taskId: string, planRevision: number, evidenceRefs: readonly string[]): void {
  const actor = leadActor(world, lead)
  world.coordinator.acceptLeadTask({
    actor,
    operationKey: deriveOperationKey({ kind: 'task-accept', leadSessionId: lead, sourceSessionId: lead, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    input: { taskId, planRevision, verdict: 'pass', criteriaResults: [{ criterionId: 'LT1', result: 'pass', evidenceRefs: [...evidenceRefs] }] },
  })
}

const LEAD_TASK_CRITERIA = [{ criterionId: 'LT1', description: 'the lead work holds with real output', required: true, evidenceRequired: true }]

describe('CMRR CC-F5 — dependencies are enforced at acceptance time, not at scheduling (E1)', () => {
  it('F5-A: a Sidekick task depending on a Lead task passes only after the independent Lead acceptance, inside one open batch', async () => {
    const world = mount()
    const lead = 'lead-f5a'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'f5a-plan', {
      ...definition('lead groundwork'),
      tasks: [
        { taskId: 'T1', title: 'lead groundwork', description: 'lead groundwork', assignee: 'lead' as const, dependsOn: [], criteria: [...LEAD_TASK_CRITERIA] },
        { taskId: 'T2', title: 'sidekick build', description: 'sidekick build', assignee: 'sidekick' as const, dependsOn: ['T1'], criteria: [] },
      ],
    })
    const batch = defineBatch(world, lead, plan.revision, 'f5a-batch', ['T2'])
    const started = await delegate(world, lead, 'f5a-delegate', String(batch.batchId))
    progress(world, lead, started.sessionId, 'f5a-p1', 'T2', 'implemented', 1)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: 'f5a-evidence' })
    await complete(world, lead, started.sessionId, started.activationId, 'f5a-complete')
    // The dependency T1 has no qualified acceptance yet: the batch pass is refused.
    expect(() => passBatch(world, lead, 'f5a-pass-early', String(batch.batchId), evidenceRef)).toThrow(/depends on T1/)
    // The Lead accepts its own task independently while the batch is still open.
    leadProgress(world, lead, 'f5a-lead-run', 'T1', 'running')
    leadProgress(world, lead, 'f5a-lead-impl', 'T1', 'implemented')
    const leadRef = leadEvidence(world, lead, { userTaskId, seed: 'f5a-lead-ev', observedPlanRevision: 1 })
    acceptLeadTask(world, lead, 'f5a-accept-t1', 'T1', plan.revision, [leadRef])
    // Now the batch passes, then the global conclusion, then the close.
    passBatch(world, lead, 'f5a-pass', String(batch.batchId), evidenceRef)
    const actor = leadActor(world, lead)
    const global = world.coordinator.globalAccept({
      actor,
      ...op('f5a-global', lead),
      input: { planRevision: plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'integration verified' }] },
    })
    expect(global.status).toBe('accepted')
    const closed = world.coordinator.completeUserTask({ actor, summary: 'delivered' })
    expect(closed.status).toBe('accepted')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.acceptances.map(record => record.kind).sort()).toEqual(['batch', 'global', 'task'])
    // Exactly one activation ever existed: the original delegation.
    expect(snapshot.activations).toHaveLength(1)
  })

  it('F5-inverse: a Lead task depending on a Sidekick task is refused before the batch pass and accepted after it', async () => {
    const world = mount()
    const lead = 'lead-f5inv'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'f5i-plan', {
      ...definition('sidekick groundwork'),
      tasks: [
        { taskId: 'T1', title: 'sidekick groundwork', description: 'sidekick groundwork', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'lead integration', description: 'lead integration', assignee: 'lead' as const, dependsOn: ['T1'], criteria: [...LEAD_TASK_CRITERIA] },
      ],
    })
    const batch = defineBatch(world, lead, plan.revision, 'f5i-batch', ['T1'])
    const started = await delegate(world, lead, 'f5i-delegate', String(batch.batchId))
    progress(world, lead, started.sessionId, 'f5i-p1', 'T1', 'implemented', 1)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: 'f5i-evidence' })
    await complete(world, lead, started.sessionId, started.activationId, 'f5i-complete')
    leadProgress(world, lead, 'f5i-lead-run', 'T2', 'running')
    leadProgress(world, lead, 'f5i-lead-impl', 'T2', 'implemented')
    const leadRef = leadEvidence(world, lead, { userTaskId, seed: 'f5i-lead-ev', observedPlanRevision: 1 })
    // Before the batch pass the dependency is unproven.
    expect(() => acceptLeadTask(world, lead, 'f5i-accept-early', 'T2', plan.revision, [leadRef])).toThrow(/depends on T1/)
    passBatch(world, lead, 'f5i-pass', String(batch.batchId), evidenceRef)
    acceptLeadTask(world, lead, 'f5i-accept-t2', 'T2', plan.revision, [leadRef])
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.planTasks.find(task => String(task.planTaskId) === 'T2')?.status).toBe('accepted')
  })

  it('F5-B: a Lead task rejects evidence that is only Sidekick work of the same user task', async () => {
    const world = mount()
    const lead = 'lead-f5b'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'f5b-plan', {
      ...definition('lead task'),
      tasks: [
        { taskId: 'T1', title: 'lead task', description: 'lead task', assignee: 'lead' as const, dependsOn: [], criteria: [...LEAD_TASK_CRITERIA] },
        { taskId: 'T2', title: 'sidekick task', description: 'sidekick task', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
      ],
    })
    const sidekickRef = evidence(world, lead, { sessionId: 'sk-f5b', batchId: 'batch-f5b', userTaskId, seed: 'f5b-sk-ev' })
    leadProgress(world, lead, 'f5b-lead-run', 'T1', 'running')
    leadProgress(world, lead, 'f5b-lead-impl', 'T1', 'implemented')
    expect(() => acceptLeadTask(world, lead, 'f5b-accept', 'T1', plan.revision, [sidekickRef])).toThrow(/not raw Lead work/)
  })
})

describe('CMRR CC-R02-C — a semantic revision owes a fresh implementation and fresh evidence (E1)', () => {
  it('rejects acceptance of revised Lead content on the old implementation, accepts the fresh one, and preserves qualification across an unrelated revision', async () => {
    const world = mount()
    const lead = 'lead-r02c'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'r02c-plan', {
      ...definition('lead content A'),
      tasks: [
        { taskId: 'T1', title: 'lead content A', description: 'lead content A', assignee: 'lead' as const, dependsOn: [], criteria: [...LEAD_TASK_CRITERIA] },
        { taskId: 'T2', title: 'unrelated sidekick task', description: 'unrelated', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
      ],
    })
    leadProgress(world, lead, 'r02c-run-1', 'T1', 'running')
    leadProgress(world, lead, 'r02c-impl-1', 'T1', 'implemented')
    const staleRef = leadEvidence(world, lead, { userTaskId, seed: 'r02c-ev-old', observedPlanRevision: 1 })
    // A semantic rewrite of T1 starts a new content generation.
    createPlanRevision(world, lead, 'r02c-revise', {
      ...definition('lead content A'),
      tasks: [
        { taskId: 'T1', title: 'lead content B', description: 'lead content B', assignee: 'lead' as const, dependsOn: [], criteria: [...LEAD_TASK_CRITERIA] },
        { taskId: 'T2', title: 'unrelated sidekick task', description: 'unrelated', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
      ],
    }, 1)
    // The durable row still claims `implemented` — the revision never rewrites
    // it — yet the projection honestly reads the unproven current content as
    // pending, because no generation-2 implementation exists.
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).planTasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('implemented')
    expect(world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), plan.planId).find(task => String(task.planTaskId) === 'T1')?.status).toBe('pending')
    // The old implementation proves nothing about the new content.
    expect(() => acceptLeadTask(world, lead, 'r02c-accept-stale', 'T1', 2, [staleRef])).toThrow(/no implementation record for its current content/)
    // Re-implement the new content; the pre-revision evidence still cannot prove it.
    leadProgress(world, lead, 'r02c-run-2', 'T1', 'running')
    leadProgress(world, lead, 'r02c-impl-2', 'T1', 'implemented')
    expect(() => acceptLeadTask(world, lead, 'r02c-accept-stale-ev', 'T1', 2, [staleRef])).toThrow(/predates the current content/)
    const freshRef = leadEvidence(world, lead, { userTaskId, seed: 'r02c-ev-fresh', observedPlanRevision: 2 })
    acceptLeadTask(world, lead, 'r02c-accept-fresh', 'T1', 2, [freshRef])
    expect(world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), plan.planId).find(task => String(task.planTaskId) === 'T1')?.status).toBe('accepted')
    // An unrelated revision (only T2 changes) preserves the qualified acceptance.
    createPlanRevision(world, lead, 'r02c-revise-unrelated', {
      ...definition('lead content A'),
      tasks: [
        { taskId: 'T1', title: 'lead content B', description: 'lead content B', assignee: 'lead' as const, dependsOn: [], criteria: [...LEAD_TASK_CRITERIA] },
        { taskId: 'T2', title: 'unrelated sidekick task revised', description: 'unrelated revised', assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
      ],
    }, 2)
    expect(world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), plan.planId).find(task => String(task.planTaskId) === 'T1')?.status).toBe('accepted')
  })
})

describe('CMRR CC-LEGACY — historical rows without generation provenance (E1, synthetic v10 shape)', () => {
  /** Strip the v12 provenance columns of one sample, exactly as a pre-v12 writer shaped them. */
  function stripToLegacy(world: Mounted, lead: string): void {
    world.database.prepare('UPDATE plan_tasks SET content_revision = NULL WHERE lead_session_id = ?').run(lead)
    world.database.prepare('UPDATE acceptances SET task_content_json = NULL WHERE lead_session_id = ?').run(lead)
    world.database.prepare('UPDATE tool_evidence SET causal_verified = 0, observed_plan_revision = NULL WHERE lead_session_id = ?').run(lead)
    world.database.prepare('UPDATE task_progress SET content_revision = NULL WHERE lead_session_id = ?').run(lead)
  }

  async function legacyBatchPassed(world: Mounted, lead: string, seed: string, options: { readonly evidenceRequired: boolean; readonly citeEvidence: boolean }): Promise<{ batchId: string; userTaskId: string; planRevision: number }> {
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, seed + '-plan')
    const batch = defineBatch(world, lead, plan.revision, seed + '-batch', ['T1', 'T2'], [{ criterionId: 'B1', description: 'the increment passes', required: true, evidenceRequired: options.evidenceRequired }])
    const started = await delegate(world, lead, seed + '-delegate', String(batch.batchId))
    progress(world, lead, started.sessionId, seed + '-p1', 'T1', 'implemented', 1)
    progress(world, lead, started.sessionId, seed + '-p2', 'T2', 'implemented', 1)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: seed + '-evidence' })
    await complete(world, lead, started.sessionId, started.activationId, seed + '-complete')
    const actor = leadActor(world, lead)
    world.coordinator.acceptBatch({
      actor,
      ...op(seed + '-accept', lead),
      input: {
        batchId: String(batch.batchId),
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', ...(options.citeEvidence ? { evidenceRefs: [evidenceRef] } : { explanation: 'verified by inspection' }) }],
      },
    })
    return { batchId: String(batch.batchId), userTaskId, planRevision: plan.revision }
  }

  it('positive: an evidence-optional historical batch pass keeps its qualification through its recorded explanation', async () => {
    const world = mount()
    const lead = 'lead-legacy-pos'
    await legacyBatchPassed(world, lead, 'leg-pos', { evidenceRequired: false, citeEvidence: false })
    stripToLegacy(world, lead)
    const tasks = world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).plans[0]!.planId)
    expect(tasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('accepted')
    expect(tasks.find(task => String(task.planTaskId) === 'T2')?.status).toBe('accepted')
  })

  it('negative: a semantic revision after the freeze strips the unprovable historical qualification', async () => {
    const world = mount()
    const lead = 'lead-legacy-neg'
    await legacyBatchPassed(world, lead, 'leg-neg', { evidenceRequired: true, citeEvidence: true })
    stripToLegacy(world, lead)
    createPlanRevision(world, lead, 'leg-neg-revise', definition('revised content the batch never implemented'), 1)
    const tasks = world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).plans[0]!.planId)
    // The mismatched snapshot can no longer prove the current content: the
    // historical row stays, but the projection reads the honest pending work.
    expect(tasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('pending')
  })

  it('negative: legacy cited evidence without the causal proof never revalidates the historical pass', async () => {
    const world = mount()
    const lead = 'lead-legacy-ev'
    await legacyBatchPassed(world, lead, 'leg-ev', { evidenceRequired: true, citeEvidence: true })
    stripToLegacy(world, lead)
    const tasks = world.coordinator.qualifiedPlanTasks(brandAs<'LeadSessionId'>(lead), world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).plans[0]!.planId)
    expect(tasks.find(task => String(task.planTaskId) === 'T1')?.status).toBe('pending')
    // The raw evidence itself stays readable and auditable.
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.toolEvidence.length).toBeGreaterThan(0)
    expect(snapshot.toolEvidence[0]?.originKnown).toBe(true)
  })
})

describe('CMRR CC-DELEGATE — a frozen batch never delegates content revised after its freeze (E1)', () => {
  it('A→B→A: delegation is refused with STALE_REVISION and zero activations or effects; a batch revision at the current plan revision delegates', async () => {
    const world = mount()
    const lead = 'lead-aba'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'aba-plan')
    const batch = defineBatch(world, lead, plan.revision, 'aba-batch')
    const revise = (seed: string, title: string, expected: number) => createPlanRevision(world, lead, seed, {
      ...definition(title),
      tasks: [
        { taskId: 'T1', title, description: title, assignee: 'sidekick' as const, dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'test the increment', description: 'cover the feature', assignee: 'sidekick' as const, dependsOn: ['T1'], criteria: [] },
      ],
    }, expected)
    // A→B then B→A: the content shape returns to the frozen text, but the
    // content generation advanced past the batch's plan revision twice.
    revise('aba-revise-b', 'implement aba-plan B', 1)
    revise('aba-revise-a', 'implement aba-plan', 2)
    await expect(delegate(world, lead, 'aba-delegate-stale', String(batch.batchId))).rejects.toThrow(/revised after the batch froze its snapshot/)
    const stalled = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(stalled.activations).toHaveLength(0)
    expect(stalled.effects).toHaveLength(0)
    // Revising the same batch onto the current plan revision restores a legal delegation.
    world.coordinator.batchDefine({
      actor: leadActor(world, lead),
      ...op('aba-batch-revise', lead, lead, 'batch'),
      input: {
        planRevision: 3,
        batchId: String(batch.batchId),
        expectedBatchRevision: 1,
        taskIds: ['T1', 'T2'],
        objective: 'deliver the increment',
        criteria: [{ criterionId: 'B1', description: 'the increment passes with real command output', required: true, evidenceRequired: true }],
        reason: 'redefine at the current revision',
      },
    })
    const started = await delegate(world, lead, 'aba-delegate', String(batch.batchId))
    expect(started.activationId.length).toBeGreaterThan(0)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.activations).toHaveLength(1)
  })
})

describe('CMRR CC-GLOBAL-REPLAY — a replayed global acceptance is canonical from its own record (E1)', () => {
  it('fail then pass then replay: the replayed pass returns the original outcome exactly and neither replay adds a row nor reads live state', () => {
    const world = mount()
    const lead = 'lead-gr'
    const userTaskId = openTask(world, lead)
    const actor = leadActor(world, lead)
    // An unplanned user task uses the minimal criterion from the coordinator.
    const failOp = op('gr-fail', lead)
    const failed = world.coordinator.globalAccept({
      actor,
      ...failOp,
      input: { verdict: 'fail', criteriaResults: [{ criterionId: 'delivery', result: 'fail', explanation: 'integration missing' }] },
    })
    expect(failed.status).toBe('active')
    expect(failed.verdict).toBe('fail')
    const passOp = op('gr-pass', lead)
    const passed = world.coordinator.globalAccept({
      actor,
      ...passOp,
      input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'integration verified' }] },
    })
    expect(passed.status).toBe('accepted')
    const before = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const acceptancesBefore = before.acceptances.length
    const effectsBefore = before.effects.length
    // Replaying the pass operation returns the full original outcome exactly.
    const replayPass = world.coordinator.globalAccept({ actor, ...passOp, input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'integration verified' }] } })
    expect(replayPass).toEqual(passed)
    // Replaying the original fail after the task was accepted still reports
    // the nonterminal conclusion it produced — never the live task state.
    const replayFail = world.coordinator.globalAccept({ actor, ...failOp, input: { verdict: 'fail', criteriaResults: [{ criterionId: 'delivery', result: 'fail', explanation: 'integration missing' }] } })
    expect(replayFail).toEqual(failed)
    expect(replayFail.status).toBe('active')
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(after.acceptances.length).toBe(acceptancesBefore)
    expect(after.effects.length).toBe(effectsBefore)
    expect(String(failed.userTaskId)).toBe(userTaskId)
  })
})
