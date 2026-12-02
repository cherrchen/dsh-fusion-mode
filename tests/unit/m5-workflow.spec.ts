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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m5-'))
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

function op(seed: string, lead: string, source = lead, kind = 'command'): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: source, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

/** Open one user task on the Lead Session. */
function openTask(world: Mounted, lead: string, text = 'build the feature'): string {
  leadActor(world, lead)
  const userTaskId = world.coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    text,
  })
  if (userTaskId === null) throw new Error('expected an open user task')
  return String(userTaskId)
}

/** Create a two-task plan with one evidence-free integration criterion. */
function createPlan(world: Mounted, lead: string, seed: string): { planId: string; revision: number } {
  const actor = leadActor(world, lead)
  const context = op(seed, lead, lead, 'plan')
  const result = world.coordinator.planSet({
    actor,
    operationKey: context.operationKey,
    payloadHash: context.payloadHash,
    input: {
      objective: 'ship the increment ' + seed,
      constraints: ['do not touch the upstream checkout'],
      criteria: [{ criterionId: 'C1', description: 'the delivered tree contains the increment', required: true, evidenceRequired: false }],
      tasks: [
        { taskId: 'T1', title: 'implement the increment', description: 'write the feature', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'test the increment', description: 'cover the feature', assignee: 'sidekick', dependsOn: ['T1'], criteria: [] },
      ],
      reason: 'initial plan',
    },
  })
  return { planId: result.planId, revision: result.revision }
}

/** Define one formal batch over both plan tasks. */
function defineBatch(world: Mounted, lead: string, planRevision: number, seed: string): string {
  const actor = leadActor(world, lead)
  const context = op(seed, lead, lead, 'batch')
  const result = world.coordinator.batchDefine({
    actor,
    operationKey: context.operationKey,
    payloadHash: context.payloadHash,
    input: {
      planRevision,
      taskIds: ['T1', 'T2'],
      objective: 'deliver the increment',
      criteria: [{ criterionId: 'B1', description: 'the increment tests pass with real command output', required: true, evidenceRequired: true }],
      reason: 'first batch',
    },
  })
  return String(result.batchId)
}

/** Delegate one defined batch and record the native start receipt. */
async function delegate(world: Mounted, lead: string, seed: string, batchId?: string): Promise<{ batchId: string; sessionId: string; activationId: string; brief: string | null }> {
  const actor = leadActor(world, lead)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: {
      kind: 'delegate',
      strategy: 'fresh',
      message: 'execute the batch',
      ...batchId === undefined ? {} : { batchId },
    },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: op(seed, lead),
  })
  const boundary = await world.coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: acceptance.handoffId,
    success: true,
    reason: null,
  })
  if (boundary.kind !== 'start-activation') throw new Error('expected a start activation')
  const plan = world.coordinator.markStartSentSync(boundary.plan.activationId)
  if (plan === null) throw new Error('expected a start plan')
  await world.coordinator.activationStarted({
    leadSessionId: actor.leadSessionId,
    activationId: boundary.plan.activationId,
    receipt: 'receipt-' + seed,
  })
  return {
    batchId: String(acceptance.batchId),
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
    brief: plan.batchBrief,
  }
}

/** Report a completion handoff and settle the Lead delivery. */
async function complete(world: Mounted, lead: string, session: string, seed: string, continuation?: string, activationId?: string): Promise<void> {
  const actor = sidekickActor(world, lead, session)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: {
      kind: 'complete',
      message: 'batch finished ' + seed,
      ...continuation === undefined ? {} : { continuation: { prompt: continuation } },
    },
    route: {},
    context: op(seed, lead, session, 'handoff'),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  expect(boundary.kind).toBe('none')
  const targetActivation = activationId === undefined
    ? world.coordinator.snapshot(actor.leadSessionId).activations.at(-1)!.activationId
    : brandAs<'ActivationId'>(activationId)
  const settlement = await world.coordinator.settleActivation({
    leadSessionId: actor.leadSessionId,
    activationId: targetActivation,
    report: 'closing output',
    stopReason: 'completed',
  })
  if (settlement.kind !== 'deliver-report') throw new Error('expected a report delivery: ' + settlement.reason)
  expect(world.coordinator.markReportSentSync(settlement.plan.effectId)).not.toBeNull()
  await world.coordinator.reportDelivered({ leadSessionId: actor.leadSessionId, effectId: settlement.plan.effectId, receipt: 'delivery-' + seed })
}

/** Record one piece of raw work evidence and return its scoped reference. */
function evidence(world: Mounted, lead: string, options: { sessionId: string; batchId: string; userTaskId: string; status?: 'pending' | 'success' | 'failure' | 'cancelled' | 'unknown'; completeness?: 'full' | 'truncated' | 'pruned' | 'unavailable'; seed: string; role?: 'lead' | 'sidekick' }): string {
  const leadId = brandAs<'LeadSessionId'>(lead)
  const scope = referenceScopeOf(lead)
  const nativeCallId = 'call-' + options.seed
  const evidenceId = deriveEvidenceId(lead, options.sessionId, nativeCallId, 1)
  const stamp = new Date().toISOString()
  const record: ToolEvidenceRecord = {
    leadSessionId: leadId,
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
    resultStatus: options.status ?? 'success',
    completeness: options.completeness ?? 'full',
    contentHash: null,
    bytes: 32,
    sourceRole: options.role ?? 'sidekick',
    userTaskId: brandAs<'UserTaskId'>(options.userTaskId),
    batchId: brandAs<'BatchId'>(options.batchId),
    activationId: null,
    originKnown: true,
    causalVerified: true,
    createdAt: stamp,
    updatedAt: stamp,
  }
  world.store.transaction(leadId, tx => tx.insertToolEvidence(record))
  return mintRef(scope, evidenceId)
}

/** Read the current user-task identity of one domain. */
function userTaskOf(world: Mounted, lead: string): string {
  return String(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).userTasks[0]!.userTaskId)
}

/** Run the shortest path to a reviewed formal batch. */
async function reviewedBatch(world: Mounted, lead: string, seed: string): Promise<{ planRevision: number; batchId: string; sessionId: string; userTaskId: string; evidenceRef: string }> {
  const userTaskId = openTask(world, lead)
  const plan = createPlan(world, lead, seed + '-plan')
  const batchId = defineBatch(world, lead, plan.revision, seed + '-batch')
  const started = await delegate(world, lead, seed + '-delegate', batchId)
  const skActor = sidekickActor(world, lead, started.sessionId)
  world.coordinator.taskProgress({
    actor: skActor,
    operationKey: op(seed + '-progress-1', lead, started.sessionId, 'progress').operationKey,
    payloadHash: hashPayload({ taskId: 'T1' }),
    input: { taskId: 'T1', status: 'implemented', expectedBatchRevision: 1 },
  })
  world.coordinator.taskProgress({
    actor: skActor,
    operationKey: op(seed + '-progress-2', lead, started.sessionId, 'progress').operationKey,
    payloadHash: hashPayload({ taskId: 'T2' }),
    input: { taskId: 'T2', status: 'implemented', expectedBatchRevision: 1 },
  })
  const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId, userTaskId, seed: seed + '-evidence' })
  await complete(world, lead, started.sessionId, seed + '-complete', 'CONTINUATION-' + seed.toUpperCase(), started.activationId)
  return { planRevision: plan.revision, batchId, sessionId: started.sessionId, userTaskId, evidenceRef }
}

describe('M5 Global Plan and batch definition (E1)', () => {
  it('creates, reads and revises one plan with stale-revision refusal', () => {
    const world = mount()
    const lead = 'lead-plan'
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, 'one')
    expect(plan.revision).toBe(1)

    const read = world.coordinator.planGet({ actor: leadActor(world, lead), input: {} })
    expect(read.plan?.planId).toBe(plan.planId)
    expect(read.plan?.tasks.map(task => task.taskId)).toEqual(['T1', 'T2'])
    expect(read.plan?.status).toBe('active')

    const revised = world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: op('revise', lead, lead, 'plan').operationKey,
      payloadHash: hashPayload({ revise: 2 }),
      input: {
        expectedRevision: 1,
        objective: 'ship the increment one',
        constraints: ['do not touch the upstream checkout'],
        criteria: [{ criterionId: 'C1', description: 'the delivered tree contains the increment', required: true, evidenceRequired: false }],
        tasks: [
          { taskId: 'T1', title: 'implement the increment', description: 'write the feature', assignee: 'sidekick', dependsOn: [], criteria: [] },
          { taskId: 'T2', title: 'test the increment', description: 'cover the feature', assignee: 'sidekick', dependsOn: ['T1'], criteria: [] },
          { taskId: 'T3', title: 'document the change', description: 'note it', assignee: 'lead', dependsOn: ['T2'], criteria: [] },
        ],
        reason: 'documentation is required too',
      },
    })
    expect(revised.revision).toBe(2)
    expect(revised.taskIds).toEqual(['T1', 'T2', 'T3'])
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).planRevisions.map(revision => revision.revision)).toEqual([1, 2])
    expect(String(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).planTasks[0]!.userTaskId)).toBe(userTaskId)

    expect(() => world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: op('stale', lead, lead, 'plan').operationKey,
      payloadHash: hashPayload({ revise: 1 }),
      input: {
        expectedRevision: 1,
        objective: 'stale write',
        constraints: [],
        criteria: [{ criterionId: 'C1', description: 'x', required: true }],
        tasks: [{ taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] }],
        reason: 'stale',
      },
    })).toThrow(/STALE_REVISION|revision/i)
  })

  it('refuses duplicate criteria, unknown dependencies, cycles and missing reasons', () => {
    const world = mount()
    const lead = 'lead-invalid'
    openTask(world, lead)
    const base = {
      criteria: [{ criterionId: 'C1', description: 'done', required: true }],
      constraints: [],
      reason: 'initial',
    }
    expect(() => world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: op('dup', lead, lead, 'plan').operationKey,
      payloadHash: hashPayload({ dup: 1 }),
      input: {
        ...base,
        objective: 'x',
        criteria: [{ criterionId: 'C1', description: 'a' }, { criterionId: 'C1', description: 'b' }],
        tasks: [{ taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] }],
      },
    })).toThrow(/twice/i)
    expect(() => world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: op('dep', lead, lead, 'plan').operationKey,
      payloadHash: hashPayload({ dep: 1 }),
      input: {
        ...base,
        objective: 'x',
        tasks: [{ taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: ['T9'], criteria: [] }],
      },
    })).toThrow(/unknown task/i)
    expect(() => world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: op('cycle', lead, lead, 'plan').operationKey,
      payloadHash: hashPayload({ cycle: 1 }),
      input: {
        ...base,
        objective: 'x',
        tasks: [
          { taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: ['T2'], criteria: [] },
          { taskId: 'T2', title: 't', description: 'd', assignee: 'sidekick', dependsOn: ['T1'], criteria: [] },
        ],
      },
    })).toThrow(/cycle/i)
  })

  it('freezes a delegation snapshot that a later plan revision cannot mutate', async () => {
    const world = mount()
    const lead = 'lead-snapshot'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'snap')
    const batchId = defineBatch(world, lead, plan.revision, 'snap-batch')
    const started = await delegate(world, lead, 'snap-delegate', batchId)
    expect(started.brief).toContain('deliver the increment')
    expect(started.brief).toContain('B1')
    expect(started.brief).toContain('T1')

    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batchRevisions).toHaveLength(1)
    expect(snapshot.batchRevisions[0]!.tasks.map(task => task.taskId)).toEqual(['T1', 'T2'])
    expect(snapshot.batchRevisions[0]!.criteria.map(criterion => criterion.criterionId)).toEqual(['B1'])

    // The batch runs; its snapshot never changes even if the plan is revised later.
    const before = JSON.stringify(snapshot.batchRevisions[0])
    expect(JSON.stringify(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).batchRevisions[0])).toBe(before)
  })

  it('rejects a delegation without a batch once a plan exists', async () => {
    const world = mount()
    const lead = 'lead-guard'
    openTask(world, lead)
    createPlan(world, lead, 'guard')
    await expect(world.coordinator.prepareHandoff({
      actor: leadActor(world, lead),
      input: { kind: 'delegate', strategy: 'fresh', message: 'skip the plan' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: op('guard-delegate', lead),
    })).rejects.toThrow(/Global Plan|collab_batch_define/i)
  })

  it('refuses an acceptance requested by a Sidekick', async () => {
    const world = mount()
    const lead = 'lead-guard2'
    const reviewed = await reviewedBatch(world, lead, 'guard2')
    expect(() => world.coordinator.acceptBatch({
      actor: sidekickActor(world, lead, reviewed.sessionId),
      operationKey: op('sk-accept', lead, reviewed.sessionId, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 1 }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }],
      },
    })).toThrow(/NOT_AUTHORIZED|Lead|retained|binding/i)
  })
})

describe('M5 task progress and formal acceptance (E1)', () => {
  it('keeps implemented separate from accepted and records a failed acceptance', async () => {
    const world = mount()
    const lead = 'lead-accept'
    const reviewed = await reviewedBatch(world, lead, 'accept')
    const before = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(before.batches[0]!.status).toBe('awaiting-review')
    expect(before.planTasks.map(task => task.status)).toEqual(['implemented', 'implemented'])
    expect(before.acceptances).toHaveLength(0)

    const failed = world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('accept-fail', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 'fail' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'fail',
        criteriaResults: [{ criterionId: 'B1', result: 'fail', evidenceRefs: [reviewed.evidenceRef], explanation: 'the reported suite did not cover the second task' }],
      },
    })
    expect(failed.verdict).toBe('fail')
    expect(failed.status).toBe('awaiting-review')
    const afterFail = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(afterFail.batches[0]!.status).toBe('awaiting-review')
    expect(afterFail.acceptances[0]!.verdict).toBe('fail')
    expect(afterFail.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).not.toBe('ended')
    expect(afterFail.planTasks.map(task => task.status)).toEqual(['implemented', 'implemented'])
  })

  it('requires every criterion, rejects not-applicable for required criteria and pending evidence', async () => {
    const world = mount()
    const lead = 'lead-criteria'
    const reviewed = await reviewedBatch(world, lead, 'criteria')
    const accept = (criteriaResults: unknown[], verdict: 'pass' | 'fail' = 'pass') => world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('criteria-' + String(criteriaResults.length) + verdict, lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ criteriaResults, verdict }),
      input: { batchId: reviewed.batchId, expectedBatchRevision: 1, verdict, criteriaResults: criteriaResults as never },
    })
    expect(() => accept([])).toThrow(/does not report criteria|INVALID_ARGUMENT/i)
    expect(() => accept([{ criterionId: 'B1', result: 'not-applicable', explanation: 'not needed' }])).toThrow(/not-applicable/i)
    expect(() => accept([{ criterionId: 'B1', result: 'pass' }])).toThrow(/evidence/i)
    expect(() => accept([{ criterionId: 'B9', result: 'pass' }])).toThrow(/does not belong/i)

    // The evidence must be a settled successful work result.
    const pending = evidence(world, lead, { sessionId: reviewed.sessionId, batchId: reviewed.batchId, userTaskId: reviewed.userTaskId, status: 'pending', seed: 'pending-case' })
    expect(() => accept([{ criterionId: 'B1', result: 'pass', evidenceRefs: [pending] }])).toThrow(/pending|EVIDENCE_UNAVAILABLE/i)
    const pruned = evidence(world, lead, { sessionId: reviewed.sessionId, batchId: reviewed.batchId, userTaskId: reviewed.userTaskId, completeness: 'pruned', seed: 'pruned-case' })
    expect(() => accept([{ criterionId: 'B1', result: 'pass', evidenceRefs: [pruned] }])).toThrow(/pruned|EVIDENCE_UNAVAILABLE/i)

    const accepted = accept([{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }])
    expect(accepted.status).toBe('accepted')
    expect(accepted.verdict).toBe('pass')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]!.status).toBe('accepted')
    expect(snapshot.planTasks.map(task => task.status)).toEqual(['accepted', 'accepted'])
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(snapshot.acceptances[0]!.criteria[0]!.criterionId).toBe('B1')
  })

  it('records the Lead repair supplement with its real base continuation and refuses a foreign base', async () => {
    const world = mount()
    const lead = 'lead-repair'
    const reviewed = await reviewedBatch(world, lead, 'repair')
    const before = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const continuation = before.continuations[0]!
    expect(continuation.state).toBe('valid')
    const ref = mintRef(referenceScopeOf(lead), String(continuation.continuationId))

    const accepted = world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('repair-accept', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 'repair' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }],
        repairSupplement: { facts: 'the Lead added the missing assertion', evidenceRefs: [reviewed.evidenceRef], baseContinuationRef: ref },
      },
    })
    expect(accepted.status).toBe('accepted')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const supplement = snapshot.repairSupplements[0]!
    expect(supplement.baseContinuationId).toBe(continuation.continuationId)
    expect(supplement.baseContinuationVersion).toBe(1)
    expect(String(supplement.baseBatchId)).toBe(reviewed.batchId)
    expect(supplement.operationKey).toBeTruthy()
    expect(supplement.payloadHash).toBeTruthy()
    // The audit event references the stored supplement, not a fabricated id.
    const audit = snapshot.audit.find(event => event.eventType === 'repair-supplement.recorded')
    expect((audit!.detail as { supplementId: string }).supplementId).toBe(supplement.supplementId)
  })

  it('runs a same-batch rework that restores the Sidekick Session and produces a new continuation', async () => {
    const world = mount()
    const lead = 'lead-rework'
    const reviewed = await reviewedBatch(world, lead, 'rework')
    const failed = world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('rework-fail', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 'rework-fail' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'fail',
        criteriaResults: [{ criterionId: 'B1', result: 'unverified', explanation: 'the suite was not run against the final tree' }],
      },
    })
    expect(failed.verdict).toBe('fail')
    // The rework evidence must be provably newer than the failed acceptance.
    await new Promise(resolve => setTimeout(resolve, 5))

    const actor = leadActor(world, lead)
    const rework = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'rework', batchId: reviewed.batchId, message: 'run the suite again and fix it' },
      route: {},
      context: op('rework-handoff', lead),
    })
    const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: rework.handoffId, success: true, reason: null })
    expect(boundary.kind).toBe('resume-activation')
    if (boundary.kind !== 'resume-activation') throw new Error('expected resume')
    expect(String(boundary.plan.sessionId)).toBe(reviewed.sessionId)
    expect(world.coordinator.markResumeSentSync(boundary.plan.activationId)).not.toBeNull()
    await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'rework-receipt' })

    const skActor = sidekickActor(world, lead, reviewed.sessionId)
    world.coordinator.taskProgress({
      actor: skActor,
      operationKey: op('rw-progress-1', lead, reviewed.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ reopen: 1 }),
      input: { taskId: 'T2', status: 'running', expectedBatchRevision: 1 },
    })
    // A fresh observation with its own occurrence identity proves the rework.
    const evidenceRef = evidence(world, lead, { sessionId: reviewed.sessionId, batchId: reviewed.batchId, userTaskId: reviewed.userTaskId, seed: 'rework-fresh-evidence' })
    world.coordinator.taskProgress({
      actor: sidekickActor(world, lead, reviewed.sessionId),
      operationKey: op('rw-progress-2', lead, reviewed.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ reopen: 2 }),
      input: { taskId: 'T2', status: 'implemented', expectedBatchRevision: 1, evidenceRefs: [evidenceRef] },
    })
    await complete(world, lead, reviewed.sessionId, 'rw-complete', 'CONTINUATION-REWORKED', String(boundary.plan.activationId))
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.continuations.map(item => item.version)).toEqual([1, 2])
    expect(snapshot.continuations.filter(item => item.state === 'valid').map(item => item.version)).toEqual([2])
    expect(snapshot.activations.filter(item => String(item.nativeSessionId) === reviewed.sessionId)).toHaveLength(2)

    const accepted = world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('rework-accept', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 'rework-pass' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [evidenceRef] }],
        repairSupplement: { facts: 'the Lead re-ran the suite', evidenceRefs: [evidenceRef] },
      },
    })
    expect(accepted.status).toBe('accepted')
  })
})

describe('M5 global acceptance and lightweight tasks (E1)', () => {
  it('refuses to accept the whole task before the plan tasks are accepted', async () => {
    const world = mount()
    const lead = 'lead-global'
    const reviewed = await reviewedBatch(world, lead, 'global')
    expect(() => world.coordinator.globalAccept({
      actor: leadActor(world, lead),
      operationKey: op('global-early', lead, lead, 'global-accept').operationKey,
      payloadHash: hashPayload({ early: 1 }),
      input: { planRevision: reviewed.planRevision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'looks done' }] },
    })).toThrow(/not finished|still open|INVALID_STATE/i)
    expect(() => world.coordinator.completeUserTask({ actor: leadActor(world, lead), summary: 'done' })).toThrow(/live batch|Global Plan|collab_global_accept/i)
  })

  it('accepts the whole task only after the batch and then allows the explicit close', async () => {
    const world = mount()
    const lead = 'lead-global2'
    const reviewed = await reviewedBatch(world, lead, 'global2')
    world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('global2-accept-batch', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ batch: 'global2' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }],
      },
    })
    const global = world.coordinator.globalAccept({
      actor: leadActor(world, lead),
      operationKey: op('global2-accept', lead, lead, 'global-accept').operationKey,
      payloadHash: hashPayload({ global: 2 }),
      input: {
        planRevision: reviewed.planRevision,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the integrated tree was inspected and the plan is delivered' }],
        summary: 'delivered the increment',
      },
    })
    expect(global.verdict).toBe('pass')
    expect(global.status).toBe('accepted')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.plans[0]!.status).toBe('accepted')
    expect(snapshot.userTasks[0]!.status).toBe('accepted')
    const closed = world.coordinator.completeUserTask({ actor: leadActor(world, lead), summary: 'delivered' })
    expect(closed.status).toBe('accepted')
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration!.activeUserTaskId).toBeNull()
  })

  it('keeps the lightweight path available and bounded for a task without a plan', async () => {
    const world = mount()
    const lead = 'lead-minimal'
    openTask(world, lead, 'quick fix')
    const started = await delegate(world, lead, 'minimal-delegate')
    expect(started.brief).toContain('exit')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]!.definitionKind).toBe('minimal')
    expect(snapshot.batches[0]!.planId).toBeNull()
    expect(snapshot.batches[0]!.criteria.map(criterion => criterion.criterionId)).toEqual(['exit'])
    // A plan-less task has no plan tasks, so progress on one is refused.
    expect(() => world.coordinator.taskProgress({
      actor: sidekickActor(world, lead, started.sessionId),
      operationKey: op('minimal-progress', lead, started.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ minimal: 1 }),
      input: { taskId: 'T1', status: 'running' },
    })).toThrow(/Global Plan|no Global Plan|INVALID_STATE/i)
    const rejected = await (async () => {
      try {
        await complete(world, lead, started.sessionId, 'minimal-complete')
        return null
      } catch (error) {
        return error as Error
      }
    })()
    expect(rejected).toBeNull()
  })
})
describe('M5 repair supplement binding and idempotency (E1)', () => {
  /** Run one formal batch over the given tasks and return its reviewed state. */
  async function reviewedBatchOver(world: Mounted, lead: string, seed: string, taskIds: string[]): Promise<{ batchId: string; sessionId: string; userTaskId: string; evidenceRef: string; activationId: string }> {
    const actor = leadActor(world, lead)
    const batchContext = op(seed + '-batch', lead, lead, 'batch')
    const batch = world.coordinator.batchDefine({
      actor,
      operationKey: batchContext.operationKey,
      payloadHash: hashPayload({ batch: seed }),
      input: {
        planRevision: 1,
        taskIds,
        objective: 'deliver ' + seed,
        criteria: [{ criterionId: 'B-' + seed, description: 'the oracle passes for ' + seed, required: true, evidenceRequired: true }],
        reason: 'batch ' + seed,
      },
    })
    const started = await delegate(world, lead, seed + '-delegate', String(batch.batchId))
    const skActor = sidekickActor(world, lead, started.sessionId)
    for (const taskId of taskIds) {
      world.coordinator.taskProgress({
        actor: skActor,
        operationKey: op(seed + '-progress-' + taskId, lead, started.sessionId, 'progress').operationKey,
        payloadHash: hashPayload({ taskId, seed }),
        input: { taskId, status: 'implemented', expectedBatchRevision: 1 },
      })
    }
    const userTaskId = userTaskOf(world, lead)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: seed + '-evidence' })
    await complete(world, lead, started.sessionId, seed + '-complete', 'CONT-' + seed.toUpperCase(), started.activationId)
    return { batchId: String(batch.batchId), sessionId: started.sessionId, userTaskId, evidenceRef, activationId: started.activationId }
  }

  it('refuses a repair supplement bound to another batch continuation', async () => {
    const world = mount()
    const lead = 'lead-repair-cross'
    openTask(world, lead)
    leadActor(world, lead)
    const context = op('cross-plan', lead, lead, 'plan')
    world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: context.operationKey,
      payloadHash: hashPayload({ plan: 'cross' }),
      input: {
        objective: 'two independent batches',
        constraints: [],
        criteria: [{ criterionId: 'C1', description: 'all modules delivered', required: true, evidenceRequired: false }],
        tasks: [
          { taskId: 'T1', title: 'one', description: 'first', assignee: 'sidekick', dependsOn: [], criteria: [] },
          { taskId: 'T2', title: 'two', description: 'second', assignee: 'sidekick', dependsOn: [], criteria: [] },
        ],
        reason: 'initial',
      },
    })
    const first = await reviewedBatchOver(world, lead, 'one', ['T1'])
    world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('cross-first-accept', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ first: 1 }),
      input: {
        batchId: first.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B-one', result: 'pass', evidenceRefs: [first.evidenceRef] }],
      },
    })
    const second = await reviewedBatchOver(world, lead, 'two', ['T2'])
    const firstContinuation = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).continuations.find(item => String(item.batchId) === first.batchId)!
    const foreignRef = mintRef(referenceScopeOf(lead), String(firstContinuation.continuationId))
    expect(() => world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op('cross-accept', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ cross: 1 }),
      input: {
        batchId: second.batchId,
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId: 'B-two', result: 'pass', evidenceRefs: [second.evidenceRef] }],
        repairSupplement: { facts: 'cross batch repair', evidenceRefs: [second.evidenceRef], baseContinuationRef: foreignRef },
      },
    })).toThrow(/another batch|NOT_AUTHORIZED/i)
  })

  it('replays one acceptance idempotently and refuses a reused key with a different payload', async () => {
    const world = mount()
    const lead = 'lead-idempotent'
    const reviewed = await reviewedBatch(world, lead, 'idem')
    const actor = leadActor(world, lead)
    const context = op('idem-accept', lead, lead, 'accept')
    const input = {
      batchId: reviewed.batchId,
      expectedBatchRevision: 1,
      verdict: 'pass' as const,
      criteriaResults: [{ criterionId: 'B1', result: 'pass' as const, evidenceRefs: [reviewed.evidenceRef] }],
    }
    const first = world.coordinator.acceptBatch({ actor, operationKey: context.operationKey, payloadHash: context.payloadHash, input })
    const replay = world.coordinator.acceptBatch({ actor, operationKey: context.operationKey, payloadHash: context.payloadHash, input })
    expect(replay.acceptanceId).toBe(first.acceptanceId)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).acceptances).toHaveLength(1)
    expect(() => world.coordinator.acceptBatch({
      actor,
      operationKey: context.operationKey,
      payloadHash: hashPayload({ different: true }),
      input,
    })).toThrow(/CONFLICT|different acceptance payload/i)

    // The same native operation replays a progress update without a second row.
    const other = mount()
    const otherLead = 'lead-idem-progress'
    const openTaskId = openTask(other, otherLead)
    const otherPlan = createPlan(other, otherLead, 'idem-progress-plan')
    const otherBatch = defineBatch(other, otherLead, otherPlan.revision, 'idem-progress-batch')
    const started = await delegate(other, otherLead, 'idem-progress-delegate', otherBatch)
    void openTaskId
    const progressContext = op('idem-progress', otherLead, started.sessionId, 'progress')
    const progressInput = { taskId: 'T1', status: 'running' as const, expectedBatchRevision: 1 }
    const progress = other.coordinator.taskProgress({
      actor: sidekickActor(other, otherLead, started.sessionId),
      operationKey: progressContext.operationKey,
      payloadHash: progressContext.payloadHash,
      input: progressInput,
    })
    const progressReplay = other.coordinator.taskProgress({
      actor: sidekickActor(other, otherLead, started.sessionId),
      operationKey: progressContext.operationKey,
      payloadHash: progressContext.payloadHash,
      input: progressInput,
    })
    expect(progressReplay.taskId).toBe(progress.taskId)
    expect(other.coordinator.snapshot(brandAs<'LeadSessionId'>(otherLead)).taskProgress.filter(record => String(record.operationKey) === String(progressContext.operationKey))).toHaveLength(1)
  })

  it('refuses a stale batch revision and an out-of-scope task progress report', async () => {
    const world = mount()
    const lead = 'lead-stale'
    openTask(world, lead)
    const plan = createPlan(world, lead, 'stale-plan')
    const batchId = defineBatch(world, lead, plan.revision, 'stale-batch')
    const started = await delegate(world, lead, 'stale-delegate', batchId)
    expect(() => world.coordinator.taskProgress({
      actor: sidekickActor(world, lead, started.sessionId),
      operationKey: op('stale-progress', lead, started.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ stale: 1 }),
      input: { taskId: 'T1', status: 'running', expectedBatchRevision: 99 },
    })).toThrow(/STALE_REVISION|revision/i)
    expect(() => world.coordinator.taskProgress({
      actor: sidekickActor(world, lead, started.sessionId),
      operationKey: op('foreign-task', lead, started.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ foreign: 1 }),
      input: { taskId: 'T9', status: 'running', expectedBatchRevision: 1 },
    })).toThrow(/does not belong|INVALID_ARGUMENT/i)
  })
})

describe('M5 acceptance cannot be bypassed by stale or unrelated evidence (E1)', () => {
  /** Let the clock move so an acceptance is provably newer than prior evidence. */
  const pause = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 5))

  /** Run one formal batch over one plan task and return its evidence reference. */
  async function runBatch(world: Mounted, lead: string, seed: string, taskId: string, planRevision: number, criterionId: string): Promise<string> {
    const actor = leadActor(world, lead)
    const batchContext = op(seed + '-batch', lead, lead, 'batch')
    const batch = world.coordinator.batchDefine({
      actor,
      operationKey: batchContext.operationKey,
      payloadHash: batchContext.payloadHash,
      input: {
        planRevision,
        taskIds: [taskId],
        objective: 'deliver ' + taskId,
        criteria: [{ criterionId, description: 'the slice works with real command output', required: true, evidenceRequired: true }],
        reason: 'batch for ' + taskId,
      },
    })
    const started = await delegate(world, lead, seed + '-delegate', String(batch.batchId))
    world.coordinator.taskProgress({
      actor: sidekickActor(world, lead, started.sessionId),
      operationKey: op(seed + '-progress', lead, started.sessionId, 'progress').operationKey,
      payloadHash: hashPayload({ progress: seed }),
      input: { taskId, status: 'implemented', expectedBatchRevision: 1 },
    })
    const userTaskId = userTaskOf(world, lead)
    const evidenceRef = evidence(world, lead, { sessionId: started.sessionId, batchId: String(batch.batchId), userTaskId, seed: seed + '-evidence' })
    await complete(world, lead, started.sessionId, seed + '-complete', 'CONT-' + seed.toUpperCase(), started.activationId)
    world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op(seed + '-accept', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: seed }),
      input: {
        batchId: String(batch.batchId),
        expectedBatchRevision: 1,
        verdict: 'pass',
        criteriaResults: [{ criterionId, result: 'pass', evidenceRefs: [evidenceRef] }],
      },
    })
    return evidenceRef
  }

  /** Create the two-batch plan whose global criterion requires integration evidence. */
  function twoBatchPlan(world: Mounted, lead: string, seed: string): number {
    const context = op(seed + '-plan', lead, lead, 'plan')
    const plan = world.coordinator.planSet({
      actor: leadActor(world, lead),
      operationKey: context.operationKey,
      payloadHash: context.payloadHash,
      input: {
        objective: 'ship two slices',
        constraints: [],
        criteria: [{ criterionId: 'C1', description: 'the integrated tree passes the independent oracle', required: true, evidenceRequired: true }],
        tasks: [
          { taskId: 'T1', title: 'first slice', description: 'first slice', assignee: 'sidekick', dependsOn: [], criteria: [] },
          { taskId: 'T2', title: 'second slice', description: 'second slice', assignee: 'sidekick', dependsOn: [], criteria: [] },
        ],
        reason: 'two slices',
      },
    })
    return plan.revision
  }

  it('keeps the user task open when the integrated verification fails after both batches passed', async () => {
    const world = mount()
    const lead = 'lead-global-negative'
    const userTaskId = openTask(world, lead)
    const planRevision = twoBatchPlan(world, lead, 'negative')
    const oldSuccessRef = await runBatch(world, lead, 'slice-one', 'T1', planRevision, 'B1')
    await runBatch(world, lead, 'slice-two', 'T2', planRevision, 'B2')

    const ready = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(ready.plans[0]!.status).toBe('awaiting-global-review')
    expect(ready.planTasks.map(task => task.status)).toEqual(['accepted', 'accepted'])
    expect(ready.userTasks[0]!.status).toBe('active')

    const globalCall = (input: Record<string, unknown>) => world.coordinator.globalAccept({
      actor: leadActor(world, lead),
      operationKey: op('global-negative-' + String(input.verdict) + String(input.planRevision), lead, lead, 'global-accept').operationKey,
      payloadHash: hashPayload(input),
      input: input as never,
    })
    // Coverage and revision rules still refuse an incomplete or stale conclusion.
    expect(() => globalCall({ planRevision: planRevision + 1, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [oldSuccessRef] }] })).toThrow(/STALE_REVISION|revision/i)
    expect(() => globalCall({ planRevision, verdict: 'pass', criteriaResults: [] })).toThrow(/does not report criteria/i)
    expect(() => globalCall({ planRevision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'unverified', explanation: 'not run' }] })).toThrow(/required criteria that are not passed|unverified/i)

    // The independent integration run fails after both batches passed.
    await pause()
    const failingRef = evidence(world, lead, { sessionId: lead, batchId: 'batch-integration', userTaskId, status: 'failure', seed: 'integration-failure' })
    const failed = globalCall({
      planRevision,
      verdict: 'fail',
      criteriaResults: [{ criterionId: 'C1', result: 'fail', evidenceRefs: [failingRef], explanation: 'the integrated oracle failed on the merged tree' }],
    })
    expect(failed.verdict).toBe('fail')
    expect(failed.status).toBe('active')
    const afterFail = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(afterFail.userTasks[0]!.status).toBe('active')
    expect(afterFail.plans[0]!.status).toBe('awaiting-global-review')
    expect(afterFail.planTasks.map(task => task.status)).toEqual(['accepted', 'accepted'])
    expect(afterFail.acceptances.filter(record => record.kind === 'global').map(record => record.verdict)).toEqual(['fail'])
    expect(() => world.coordinator.completeUserTask({ actor: leadActor(world, lead), summary: 'done anyway' })).toThrow(/Global Plan|Global Acceptance|accepted/i)

    // Pre-failure success evidence cannot be replayed as the re-verification.
    await pause()
    expect(() => globalCall({ planRevision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [oldSuccessRef] }] })).toThrow(/re-verification|pre-failure evidence/i)

    // A real new integration run after the fix is accepted.
    const passingRef = evidence(world, lead, { sessionId: lead, batchId: 'batch-integration', userTaskId, seed: 'integration-success' })
    const passed = globalCall({ planRevision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [passingRef] }], summary: 'delivered after fixing the integration failure' })
    expect(passed.verdict).toBe('pass')
    expect(passed.status).toBe('accepted')
    const closed = world.coordinator.completeUserTask({ actor: leadActor(world, lead), summary: 'delivered' })
    expect(closed.status).toBe('accepted')
  })

  it('refuses stale, old and unrelated evidence when re-verifying a failed batch', async () => {
    const world = mount()
    const lead = 'lead-reverify'
    const reviewed = await reviewedBatch(world, lead, 'reverify')
    const actor = leadActor(world, lead)
    const accept = (seed: string, input: Record<string, unknown>) => world.coordinator.acceptBatch({
      actor,
      operationKey: op(seed, lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ seed, input }),
      input: { batchId: reviewed.batchId, ...input } as never,
    })
    await pause()
    world.coordinator.acceptBatch({
      actor,
      operationKey: op('reverify-fail', lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ accept: 'reverify-fail' }),
      input: {
        batchId: reviewed.batchId,
        expectedBatchRevision: 1,
        verdict: 'fail',
        criteriaResults: [{ criterionId: 'B1', result: 'fail', evidenceRefs: [reviewed.evidenceRef], explanation: 'the suite failed against the current tree' }],
      },
    })
    const failed = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(failed.acceptances[0]!.verdict).toBe('fail')
    expect(failed.batches[0]!.status).toBe('awaiting-review')
    expect(failed.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).not.toBe('ended')

    await pause()
    // A stale batch revision is refused before any evidence is read.
    expect(() => accept('reverify-stale', { expectedBatchRevision: 99, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }] })).toThrow(/STALE_REVISION|revision/i)
    // The pre-failure success evidence alone cannot prove the re-verification.
    expect(() => accept('reverify-old', { expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [reviewed.evidenceRef] }] })).toThrow(/re-verification|pre-failure evidence/i)
    // A successful work record from another user task is not acceptance evidence.
    const unrelated = evidence(world, lead, { sessionId: reviewed.sessionId, batchId: 'batch-unrelated', userTaskId: 'ut-unrelated', seed: 'unrelated-evidence' })
    expect(() => accept('reverify-unrelated', { expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [unrelated] }] })).toThrow(/another user task|NOT_AUTHORIZED/i)
    // Missing and unverified criteria never become a pass.
    expect(() => accept('reverify-missing', { expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [] })).toThrow(/does not report criteria/i)
    expect(() => accept('reverify-unverified', { expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'unverified', explanation: 'not run' }] })).toThrow(/required criteria that are not passed|unverified/i)

    // Only evidence produced after the failed acceptance completes the re-verification.
    const fresh = evidence(world, lead, { sessionId: reviewed.sessionId, batchId: reviewed.batchId, userTaskId: reviewed.userTaskId, seed: 'reverified-evidence' })
    const accepted = accept('reverify-pass', { expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [fresh] }] })
    expect(accepted.status).toBe('accepted')
    expect(accepted.verdict).toBe('pass')
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(after.planTasks.map(task => task.status)).toEqual(['accepted', 'accepted'])
    expect(after.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(after.acceptances.map(record => record.verdict)).toEqual(['fail', 'pass'])
  })
})

describe('PF-07 criterion-level re-verification (E1)', () => {
  /** Let the ISO clock advance so a conclusion never shares the evidence millisecond. */
  const pause = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 4))

  /** Define one reviewable batch over both plan tasks with two evidenced criteria. */
  async function twoCriterionBatch(world: Mounted, lead: string, seed: string): Promise<{ batchId: string; sessionId: string; userTaskId: string; activationId: string }> {
    const userTaskId = openTask(world, lead)
    const plan = createPlan(world, lead, seed + '-plan')
    const actor = leadActor(world, lead)
    const context = op(seed + '-batch', lead, lead, 'batch')
    const batch = world.coordinator.batchDefine({
      actor,
      operationKey: context.operationKey,
      payloadHash: hashPayload({ batch: seed }),
      input: {
        planRevision: plan.revision,
        taskIds: ['T1', 'T2'],
        objective: 'deliver ' + seed,
        criteria: [
          { criterionId: 'BA', description: 'unit suite passes', required: true, evidenceRequired: true },
          { criterionId: 'BB', description: 'integration suite passes', required: true, evidenceRequired: true },
        ],
        reason: 'batch ' + seed,
      },
    })
    const started = await delegate(world, lead, seed + '-delegate', String(batch.batchId))
    const skActor = sidekickActor(world, lead, started.sessionId)
    for (const taskId of ['T1', 'T2']) {
      world.coordinator.taskProgress({
        actor: skActor,
        operationKey: op(seed + '-progress-' + taskId, lead, started.sessionId, 'progress').operationKey,
        payloadHash: hashPayload({ taskId, seed }),
        input: { taskId, status: 'implemented', expectedBatchRevision: 1 },
      })
    }
    await complete(world, lead, started.sessionId, seed + '-complete', 'CONT-' + seed.toUpperCase(), started.activationId)
    return { batchId: String(batch.batchId), sessionId: started.sessionId, userTaskId, activationId: started.activationId }
  }

  /** Insert one raw work evidence record with an explicit observation clock. */
  function stampedEvidence(world: Mounted, lead: string, options: {
    sessionId: string
    batchId: string
    userTaskId: string
    seed: string
    createdAt: string
    updatedAt?: string
    callEventSeq?: number | null
    role?: 'lead' | 'sidekick'
  }): string {
    const leadId = brandAs<'LeadSessionId'>(lead)
    const scope = referenceScopeOf(lead)
    const nativeCallId = 'call-' + options.seed
    const evidenceId = deriveEvidenceId(lead, options.sessionId, nativeCallId, 1)
    const record: ToolEvidenceRecord = {
      leadSessionId: leadId,
      evidenceId,
      nativeSessionId: brandAs<'NativeSessionId'>(options.sessionId),
      nativeCallId,
      rootCallId: 'root-' + options.seed,
      parentCallId: null,
      subCallId: nativeCallId,
      callEventSeq: options.callEventSeq === undefined ? 10 : options.callEventSeq,
      resultEventSeq: 11,
      occurrenceSeq: 1,
      toolName: 'bash',
      category: 'work',
      argumentsJson: '{"command":"pnpm test"}',
      resultJson: '{"exitCode":0}',
      errorText: null,
      resultStatus: 'success',
      completeness: 'full',
      contentHash: null,
      bytes: 16,
      sourceRole: options.role ?? 'sidekick',
      userTaskId: brandAs<'UserTaskId'>(options.userTaskId),
      batchId: brandAs<'BatchId'>(options.batchId),
      activationId: null,
      originKnown: true,
      causalVerified: true,
      createdAt: options.createdAt,
      updatedAt: options.updatedAt ?? options.createdAt,
    }
    world.store.transaction(leadId, tx => tx.insertToolEvidence(record))
    return mintRef(scope, evidenceId)
  }

  /** Submit one batch conclusion under a unique native operation identity. */
  function acceptBatch(world: Mounted, lead: string, seed: string, batchId: string, input: Record<string, unknown>) {
    return world.coordinator.acceptBatch({
      actor: leadActor(world, lead),
      operationKey: op(seed, lead, lead, 'accept').operationKey,
      payloadHash: hashPayload({ seed, input }),
      input: { batchId, expectedBatchRevision: 1, ...input } as never,
    })
  }

  it('re-verifies only the criteria an earlier conclusion failed', async () => {
    const world = mount()
    const lead = 'lead-pf07-scoped'
    const reviewed = await twoCriterionBatch(world, lead, 'scoped')
    const beforeFailure = new Date(Date.now() - 60_000).toISOString()
    const oldA = stampedEvidence(world, lead, { ...reviewed, seed: 'old-a', createdAt: beforeFailure })
    const oldB = stampedEvidence(world, lead, { ...reviewed, seed: 'old-b', createdAt: beforeFailure })
    await pause()
    // First conclusion: BA fails, BB passes.
    const failed = acceptBatch(world, lead, 'pf07-fail', reviewed.batchId, {
      verdict: 'fail',
      criteriaResults: [
        { criterionId: 'BA', result: 'fail', evidenceRefs: [oldA], explanation: 'unit suite failed' },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })
    expect(failed.verdict).toBe('fail')

    await pause()
    const freshB = stampedEvidence(world, lead, { ...reviewed, seed: 'fresh-b', createdAt: new Date().toISOString() })
    // A new pass that only re-verifies the unaffected criterion is refused: BA
    // still points at its pre-failure evidence.
    expect(() => acceptBatch(world, lead, 'pf07-a-old', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [oldA] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [freshB] },
      ],
    })).toThrow(/BA[\s\S]*re-verification|criterion[\s\S]*re-verification/i)

    await pause()
    const freshA = stampedEvidence(world, lead, { ...reviewed, seed: 'fresh-a', createdAt: new Date().toISOString() })
    // The unaffected criterion may keep its already valid evidence; the failed
    // one must carry its own new evidence.
    const accepted = acceptBatch(world, lead, 'pf07-a-fresh', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [freshA] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })
    expect(accepted.verdict).toBe('pass')
  })

  it('never counts a pre-failure call whose result settled after the failure', async () => {
    const world = mount()
    const lead = 'lead-pf07-late'
    const reviewed = await twoCriterionBatch(world, lead, 'late')
    const beforeFailure = new Date(Date.now() - 60_000).toISOString()
    const old = stampedEvidence(world, lead, { ...reviewed, seed: 'late-old', createdAt: beforeFailure, updatedAt: beforeFailure })
    const other = stampedEvidence(world, lead, { ...reviewed, seed: 'late-other', createdAt: beforeFailure })
    await pause()
    acceptBatch(world, lead, 'pf07-late-fail', reviewed.batchId, {
      verdict: 'fail',
      criteriaResults: [
        { criterionId: 'BA', result: 'fail', evidenceRefs: [old], explanation: 'unit suite failed' },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [other] },
      ],
    })
    await pause()
    // The row is completed after the failure, but the call itself happened
    // before it: the update clock must not be read as a new execution.
    const completedLate = stampedEvidence(world, lead, {
      ...reviewed, seed: 'late-old', createdAt: beforeFailure, updatedAt: new Date().toISOString(),
    })
    expect(completedLate).not.toBe('')
    expect(() => acceptBatch(world, lead, 'pf07-late-pass', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [completedLate] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [other] },
      ],
    })).toThrow(/BA[\s\S]*re-verification|criterion[\s\S]*re-verification/i)
  })

  it('refuses evidence whose call occurrence was never observed, and foreign-batch evidence', async () => {
    const world = mount()
    const lead = 'lead-pf07-identity'
    const reviewed = await twoCriterionBatch(world, lead, 'identity')
    const beforeFailure = new Date(Date.now() - 60_000).toISOString()
    const oldA = stampedEvidence(world, lead, { ...reviewed, seed: 'id-old-a', createdAt: beforeFailure })
    const oldB = stampedEvidence(world, lead, { ...reviewed, seed: 'id-old-b', createdAt: beforeFailure })
    await pause()
    acceptBatch(world, lead, 'pf07-id-fail', reviewed.batchId, {
      verdict: 'fail',
      criteriaResults: [
        { criterionId: 'BA', result: 'fail', evidenceRefs: [oldA], explanation: 'unit suite failed' },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })
    await pause()
    const now = new Date().toISOString()
    // A result-first record: the call event was never observed, so the work
    // cannot be placed after the failed conclusion.
    const resultFirst = stampedEvidence(world, lead, { ...reviewed, seed: 'id-result-first', createdAt: now, callEventSeq: null })
    expect(() => acceptBatch(world, lead, 'pf07-id-result-first', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [resultFirst] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })).toThrow(/re-verification/i)

    // Evidence of another batch of the same user task is a fact the Lead may
    // read, but sharing the user task does not make it work done for this batch:
    // Sidekick evidence proves a batch only when it belongs to that exact batch.
    await pause()
    const foreignBatch = stampedEvidence(world, lead, { ...reviewed, seed: 'id-foreign-batch', batchId: 'batch-other', createdAt: now })
    expect(() => acceptBatch(world, lead, 'pf07-id-foreign', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [foreignBatch] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })).toThrow(/belongs to another user task or batch/)

    // The Lead's own work after the failure does answer the criterion.
    await pause()
    const leadWork = stampedEvidence(world, lead, { ...reviewed, seed: 'id-lead-work', batchId: 'batch-other', role: 'lead', sessionId: lead, createdAt: new Date().toISOString() })
    const accepted = acceptBatch(world, lead, 'pf07-id-lead', reviewed.batchId, {
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'BA', result: 'pass', evidenceRefs: [leadWork] },
        { criterionId: 'BB', result: 'pass', evidenceRefs: [oldB] },
      ],
    })
    expect(accepted.verdict).toBe('pass')
  })
})
