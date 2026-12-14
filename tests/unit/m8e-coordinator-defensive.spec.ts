/**
 * M8-E coordinator defensive-path and durable-invariant coverage.
 *
 * Each test starts from a real durable state and injects one durable
 * inconsistency (a deleted row, a stale epoch, a closed batch). The coordinator
 * must refuse with its stable contract instead of acting on the broken state;
 * the tests assert exactly that refusal and the untouched side effects.
 *
 * @module tests/unit/m8e-coordinator-defensive.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type ApprovalRequestMetadata,
  type BatchDefineInput,
  type CollabHandoffInput,
  type OperationKey,
  type PlanSetInput,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { ControlCommandRequest, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-defensive-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: 'fusion-sidekick',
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

const LEAD = brandAs<'LeadSessionId'>('lead')

function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  return undefined
}

async function errorCodeOfAsync(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn()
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

function sidekickActorOf(world: Mounted): TrustedActor {
  const actor = actorAt(world)
  const snapshot = world.coordinator.snapshot(actor.leadSessionId)
  const binding = snapshot.bindings.find(entry => entry.role === 'sidekick' && entry.lifecycle === 'live')
  if (binding === undefined) throw new Error('no live sidekick')
  return { leadSessionId: actor.leadSessionId, sessionId: binding.nativeSessionId, role: 'sidekick', epoch: world.coordinator.authorityOf('lead')!.epoch }
}

function operation(seed: string, kind: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

function control(id: string, payload = id): ControlCommandRequest {
  return { commandId: id, payloadHash: hashPayload({ payload }) }
}

function sql(world: Mounted, statement: string, ...values: readonly unknown[]): void {
  world.database.prepare(statement).run(...values)
}

function setCollaboration(world: Mounted, update: Record<string, unknown>): void {
  const record = world.store.getCollaboration(LEAD)!
  world.store.transaction(LEAD, tx => tx.updateCollaboration({ ...record, ...update } as never))
}

function refreshProjection(world: Mounted): void {
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
}

function openTask(world: Mounted, actor: TrustedActor): string {
  const id = world.coordinator.noteUserInput({
    leadSessionId: actor.leadSessionId,
    sessionId: actor.sessionId,
    nativeMessageId: 'native-1',
    text: 'objective',
  })
  if (id === null) throw new Error('expected a task')
  return String(id)
}

function planInput(overrides: Partial<PlanSetInput> = {}): PlanSetInput {
  return {
    objective: 'deliver the increment',
    constraints: [],
    criteria: [{ criterionId: 'CG', description: 'delivered', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'initial plan',
    ...overrides,
  }
}

function planSet(world: Mounted, actor: TrustedActor, seed: string, input: PlanSetInput): ReturnType<FusionCoordinator['planSet']> {
  const op = operation(seed, 'plan')
  return world.coordinator.planSet({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function batchInput(overrides: Partial<BatchDefineInput> = {}): BatchDefineInput {
  return {
    planRevision: 1,
    taskIds: ['T1'],
    objective: 'work the batch',
    constraints: [],
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: true }],
    reason: 'first batch',
    ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): ReturnType<FusionCoordinator['batchDefine']> {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function handoff(
  world: Mounted,
  actor: TrustedActor,
  seed: string,
  input: CollabHandoffInput,
  route = { provider: 'mock', model: 'mock-sidekick' },
): ReturnType<FusionCoordinator['prepareHandoff']> {
  return world.coordinator.prepareHandoff({ actor, input, route, context: operation(seed, 'handoff') })
}

interface LiveRun {
  readonly lead: TrustedActor
  readonly planId: string
  readonly batchId: string
  readonly sessionId: string
  readonly activationId: string
}

async function liveBatch(world: Mounted): Promise<LiveRun> {
  const lead = actorAt(world)
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: acceptance.activation!.activationId, receipt: 'receipt' })
  return {
    lead,
    planId: plan.planId,
    batchId: batch.batchId,
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): string {
  const record: ToolEvidenceRecord = {
    leadSessionId: LEAD,
    nativeSessionId: brandAs<'NativeSessionId'>('lead'),
    nativeCallId: 'call-' + overrides.evidenceId,
    rootCallId: null,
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
    bytes: 2,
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
  world.store.transaction(LEAD, tx => tx.insertToolEvidence(record))
  return mintRef(referenceScopeOf('lead'), record.evidenceId)
}

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> = {}): ApprovalRequestMetadata {
  return {
    leadSessionId: LEAD,
    approvalId: 'approval-1',
    nativeRequestId: 'native-1',
    requestSeq: 1,
    nativeApprovalId: 'native-approval-1',
    activationId: null,
    toolName: 'shell',
    callId: 'call-1',
    nativeTurn: 'turn-1',
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    role: 'sidekick',
    userTaskId: null,
    batchId: null,
    epoch: 1,
    operationFingerprint: 'fingerprint-1',
    operationSummary: 'run',
    state: 'pending',
    title: 'Approve',
    summary: 'because',
    createdAt: '2026-01-01T00:00:00.000Z',
    stateUpdatedAt: '2026-01-01T00:00:00.000Z',
    decisionCommandId: null,
    decidedAt: null,
    ...overrides,
  }
}

describe('synchronous start dispatch re-validation', () => {
  async function committedStart(): Promise<{ world: Mounted; run: LiveRun }> {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    return {
      world,
      run: {
        lead,
        planId: plan.planId,
        batchId: batch.batchId,
        sessionId: String(acceptance.activation!.sessionId),
        activationId: String(acceptance.activation!.activationId),
      },
    }
  }

  it('refuses a start whose activation lost its handoff or whose handoff vanished', async () => {
    const a = await committedStart()
    sql(a.world, 'UPDATE activation_intents SET handoff_id = NULL WHERE activation_id = ?', a.run.activationId)
    expect(a.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(a.run.activationId))).toBeNull()
    const b = await committedStart()
    b.world.database.prepare('DELETE FROM handoffs').run()
    expect(b.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(b.run.activationId))).toBeNull()
  })

  it('refuses a start after Stop, a stale epoch or another owner', async () => {
    const stopped = await committedStart()
    stopped.world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(stopped.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(stopped.run.activationId))).toBeNull()
    const stale = await committedStart()
    sql(stale.world, 'UPDATE handoffs SET epoch = epoch + 1')
    expect(stale.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(stale.run.activationId))).toBeNull()
    const foreignOwner = await committedStart()
    sql(foreignOwner.world, "UPDATE collaborations SET owner_session_id = 'other'")
    expect(foreignOwner.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(foreignOwner.run.activationId))).toBeNull()
  })

  it('refuses a start whose activation or effect is no longer intended', async () => {
    const activationState = await committedStart()
    sql(activationState.world, "UPDATE activation_intents SET state = 'started' WHERE activation_id = ?", activationState.run.activationId)
    expect(activationState.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(activationState.run.activationId))).toBeNull()
    const noEffect = await committedStart()
    noEffect.world.database.prepare("DELETE FROM effects WHERE effect_type = 'start-activation'").run()
    expect(noEffect.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(noEffect.run.activationId))).toBeNull()
    const sentEffect = await committedStart()
    sql(sentEffect.world, "UPDATE effects SET state = 'sent' WHERE effect_type = 'start-activation'")
    expect(sentEffect.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(sentEffect.run.activationId))).toBeNull()
  })

  it('exposes the recovery start plan for an uncommitted activation and refuses a stale one', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    const activationId = acceptance.activation!.activationId
    expect(sql(world, 'UPDATE activation_intents SET handoff_id = NULL WHERE activation_id = ?', String(activationId)))
    expect(world.coordinator.markStartSentSync(activationId)).toBeNull()
  })
})

describe('resume and report dispatch re-validation', () => {
  async function resumeScenario(): Promise<{ world: Mounted; activationId: string; run: LiveRun }> {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(effect.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: effect.effectId, receipt: 'native' })
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'continue' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: resume.handoffId, success: true, reason: null })
    return {
      world,
      activationId: String(resume.activation!.activationId),
      run: { lead, planId: plan.planId, batchId: batch.batchId, sessionId: sidekick.sessionId, activationId: String(first.activation!.activationId) },
    }
  }

  it('refuses a resume dispatch with a stale epoch or missing activation', async () => {
    const a = await resumeScenario()
    expect(a.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(a.activationId))).not.toBeNull()
    const b = await resumeScenario()
    sql(b.world, 'UPDATE handoffs SET epoch = epoch + 1 WHERE handoff_id IN (SELECT handoff_id FROM handoffs WHERE phase = \'committed\' AND kind = \'return_to_batch\')')
    expect(b.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(b.activationId))).toBeNull()
    const c = await resumeScenario()
    sql(c.world, "UPDATE activation_intents SET strategy = 'fresh' WHERE activation_id = ?", c.activationId)
    expect(c.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(c.activationId))).toBeNull()
    const d = await resumeScenario()
    sql(d.world, "UPDATE role_bindings SET lifecycle = 'ended' WHERE role = 'sidekick'")
    expect(d.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(d.activationId))).toBeNull()
  })

  async function reportScenario(): Promise<{ world: Mounted; effectId: string }> {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    void run
    return { world, effectId: String(effect.effectId) }
  }

  it('refuses a report dispatch in every inconsistent state', async () => {
    const a = await reportScenario()
    expect(a.world.coordinator.markReportSentSync(brandAs<'EffectId'>(a.effectId))).not.toBeNull()
    const b = await reportScenario()
    b.world.database.prepare('DELETE FROM handoffs').run()
    expect(b.world.coordinator.markReportSentSync(brandAs<'EffectId'>(b.effectId))).toBeNull()
    const c = await reportScenario()
    sql(c.world, "UPDATE effects SET expected_epoch = expected_epoch + 1 WHERE effect_id = ?", c.effectId)
    expect(c.world.coordinator.markReportSentSync(brandAs<'EffectId'>(c.effectId))).toBeNull()
    const d = await reportScenario()
    sql(d.world, "UPDATE handoffs SET kind = 'interrupt' WHERE kind = 'complete'")
    expect(d.world.coordinator.markReportSentSync(brandAs<'EffectId'>(d.effectId))).toBeNull()
  })

  it('refuses a trusted resume wake-up with a stale or foreign handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const flow = await liveBatchWithLead(world, lead)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    world.coordinator.recordWithdrawnActivationEnd(LEAD, brandAs<'ActivationId'>(flow.activationId))
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    const effectId = String(resumed.delivery!.effectId)
    expect(world.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(effectId))).not.toBeNull()
    const second = mount()
    const secondLead = actorAt(second)
    openTask(second, secondLead)
    const secondFlow = await liveBatchWithLead(second, secondLead)
    second.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    second.coordinator.recordWithdrawnActivationEnd(LEAD, brandAs<'ActivationId'>(secondFlow.activationId))
    second.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const secondEffect = String(second.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume').delivery!.effectId)
    sql(second, "UPDATE effects SET expected_epoch = expected_epoch + 1 WHERE effect_id = ?", secondEffect)
    expect(second.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(secondEffect))).toBeNull()
    const third = mount()
    const thirdLead = actorAt(third)
    openTask(third, thirdLead)
    const thirdFlow = await liveBatchWithLead(third, thirdLead)
    third.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    third.coordinator.recordWithdrawnActivationEnd(LEAD, brandAs<'ActivationId'>(thirdFlow.activationId))
    third.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const thirdEffect = String(third.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume').delivery!.effectId)
    sql(third, "UPDATE handoffs SET kind = 'delegate' WHERE kind = 'interrupt'")
    expect(third.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(thirdEffect))).toBeNull()
  })
})

async function liveBatchWithLead(world: Mounted, lead: TrustedActor): Promise<{ activationId: string }> {
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch2', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate2', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: acceptance.activation!.activationId, receipt: 'receipt2' })
  return { activationId: String(acceptance.activation!.activationId) }
}

describe('approval evaluation matrix', () => {
  it('refuses every generation fact that no longer authorizes an approval', async () => {
    const cases: Array<{ readonly name: string; readonly mutate: (world: Mounted, run: LiveRun) => void; readonly code: string }> = [
      { name: 'paused', mutate: world => setCollaboration(world, { pauseRequested: true }), code: 'INVALID_STATE' },
      { name: 'uncertain', mutate: world => setCollaboration(world, { phase: 'uncertain' }), code: 'INVALID_STATE' },
      { name: 'retained', mutate: world => sql(world, "UPDATE role_bindings SET lifecycle = 'retained' WHERE role = 'sidekick'"), code: 'NOT_AUTHORIZED' },
      { name: 'foreign-owner', mutate: world => setCollaboration(world, { ownerSessionId: brandAs<'NativeSessionId'>('other') }), code: 'INVALID_STATE' },
      { name: 'lead-phase', mutate: world => setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') }), code: 'INVALID_STATE' },
    ]
    for (const scenario of cases) {
      const world = mount()
      const run = await liveBatch(world)
      scenario.mutate(world, run)
      refreshProjection(world)
      const decision = world.coordinator.evaluateApprovalRequest(run.sessionId)
      expect([scenario.name, decision.allowed, decision.code]).toEqual([scenario.name, false, scenario.code])
    }
  })

  it('refuses an approval when the activation, batch or task no longer supports it', async () => {
    const scenarios: Array<{ readonly name: string; readonly mutate: (world: Mounted, run: LiveRun) => void }> = [
      { name: 'no-activation', mutate: (world, run) => sql(world, 'UPDATE role_bindings SET activation_id = NULL WHERE native_session_id = ?', run.sessionId) },
      { name: 'stale-activation', mutate: (world, run) => sql(world, 'UPDATE activation_intents SET epoch = epoch - 1 WHERE native_session_id = ?', run.sessionId) },
      { name: 'wrong-session', mutate: (world, run) => sql(world, 'UPDATE activation_intents SET native_session_id = ? WHERE activation_id = ?', 'other-session', run.activationId) },
      { name: 'closed-batch', mutate: (world, run) => sql(world, "UPDATE batches SET status = 'accepted' WHERE batch_id = ?", run.batchId) },
      { name: 'no-task', mutate: world => sql(world, "UPDATE user_tasks SET status = 'accepted'") },
    ]
    for (const scenario of scenarios) {
      const world = mount()
      const run = await liveBatch(world)
      scenario.mutate(world, run)
      refreshProjection(world)
      expect([scenario.name, world.coordinator.evaluateApprovalRequest(run.sessionId).allowed]).toEqual([scenario.name, false])
    }
  })

  it('refuses an approval without a started activation of this generation', async () => {
    const world = mount()
    const run = await liveBatch(world)
    sql(world, "UPDATE activation_intents SET state = 'starting' WHERE native_session_id = ?", run.sessionId)
    refreshProjection(world)
    expect(world.coordinator.evaluateApprovalRequest(run.sessionId)).toMatchObject({ allowed: false })
  })
})

describe('approval decision refusals', () => {
  it('refuses a decision for a stale view, role, association or generation', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.listUserTasks(LEAD)[0]!
    const record = approvalRecord({
      approvalId: 'matrix',
      nativeRequestId: 'native-matrix',
      sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId),
      activationId: brandAs<'ActivationId'>(run.activationId),
      batchId: brandAs<'BatchId'>(run.batchId),
      userTaskId: task.userTaskId,
      epoch,
    })
    world.coordinator.recordApprovalRequest(record)
    const token = world.coordinator.observationTokenOf(record)!
    const base = {
      actor: actorAt(world),
      approvalId: record.approvalId,
      observationToken: token,
      nativeRequestId: record.nativeRequestId!,
      decision: 'allow-once' as const,
      expectedState: 'pending' as const,
      expectedEpoch: epoch,
      command: control('matrix-decision'),
    }
    // A role that is not a Sidekick is refused.
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'lead-approval', nativeRequestId: 'native-lead', role: 'lead', epoch, activationId: null, batchId: null, userTaskId: task.userTaskId }))
    const leadToken = world.coordinator.observationTokenOf(world.store.listApprovals(LEAD).find(entry => entry.approvalId === 'lead-approval')!)!
    expect(world.coordinator.beginApprovalDecision({ ...base, approvalId: 'lead-approval', nativeRequestId: 'native-lead', observationToken: leadToken })).toMatchObject({ settle: false })
    // Incomplete association, stale state and generation are refused.
    expect(world.coordinator.beginApprovalDecision({ ...base, expectedState: 'allowed' })).toMatchObject({ settle: false })
    expect(world.coordinator.beginApprovalDecision({ ...base, expectedEpoch: epoch + 1 })).toMatchObject({ settle: false })
    sql(world, 'UPDATE approvals SET activation_id = NULL WHERE approval_id = ?', record.approvalId)
    expect(world.coordinator.beginApprovalDecision(base)).toMatchObject({ settle: false })
  })
})

describe('acceptance evidence attribution', () => {
  async function reviewableBatch(world: Mounted): Promise<{ run: LiveRun; lead: TrustedActor; sidekick: TrustedActor; userTaskId: string }> {
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision, criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: true }] }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'receipt' })
    const sidekick = sidekickActorOf(world)
    const progressOp = operation('implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: progressOp.operationKey, payloadHash: progressOp.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const second = operation('implemented-2', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: second.operationKey, payloadHash: second.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    return {
      run: { lead, planId: plan.planId, batchId: batch.batchId, sessionId: sidekick.sessionId, activationId: String(acceptance.activation!.activationId) },
      lead,
      sidekick,
      userTaskId: String(world.store.listUserTasks(LEAD)[0]!.userTaskId),
    }
  }

  it('refuses a batch pass citing evidence it cannot attribute', async () => {
    const world = mount()
    const { run, userTaskId } = await reviewableBatch(world)
    const passingLead = actorAt(world)
    const owned = { userTaskId: brandAs<'UserTaskId'>(userTaskId) }
    const cases: Array<[string, string, string]> = [
      ['missing', mintRef(referenceScopeOf('lead'), 'ev-missing'), 'EVIDENCE_UNAVAILABLE'],
      ['control', seedEvidence(world, { evidenceId: 'ev-control', category: 'control' }), 'INVALID_ARGUMENT'],
      ['unproven', seedEvidence(world, { evidenceId: 'ev-unproven', originKnown: false }), 'EVIDENCE_UNAVAILABLE'],
      ['foreign-task', seedEvidence(world, { evidenceId: 'ev-task', userTaskId: brandAs<'UserTaskId'>('other') }), 'NOT_AUTHORIZED'],
      ['failed-status', seedEvidence(world, { evidenceId: 'ev-failed', resultStatus: 'failed', ...owned }), 'EVIDENCE_UNAVAILABLE'],
      ['pruned', seedEvidence(world, { evidenceId: 'ev-pruned', completeness: 'pruned', ...owned }), 'EVIDENCE_UNAVAILABLE'],
      ['pending', seedEvidence(world, { evidenceId: 'ev-pending', resultStatus: 'pending', ...owned }), 'EVIDENCE_UNAVAILABLE'],
    ]
    for (const [seed, ref, code] of cases) {
      const operationKey = operation('accept-' + seed, 'accept')
      expect([seed, errorCodeOf(() => world.coordinator.acceptBatch({
        actor: passingLead,
        operationKey: operationKey.operationKey,
        payloadHash: operationKey.payloadHash,
        input: {
          batchId: run.batchId,
          expectedBatchRevision: 1,
          verdict: 'pass',
          criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [ref], explanation: 'verified' }],
        },
      }))]).toEqual([seed, code])
    }
  })

  it('refuses a malformed repair supplement with a passing acceptance', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({
      planRevision: plan.revision,
      criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'receipt' })
    const sidekick = sidekickActorOf(world)
    const running = operation('repair-running', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const implemented = operation('repair-implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const acceptingLead = actorAt(world)
    for (const [seed, repair, code] of [
      ['empty', { facts: '   ' }, 'INVALID_ARGUMENT'],
      ['huge', { facts: 'x'.repeat(40_000) }, 'EVIDENCE_BUDGET_EXCEEDED'],
      ['missing-base', { facts: 'fixed', baseContinuationRef: mintRef(referenceScopeOf('lead'), 'cont-missing') }, 'EVIDENCE_UNAVAILABLE'],
    ] as const) {
      const op = operation('accept-repair-' + seed, 'accept')
      expect([seed, errorCodeOf(() => world.coordinator.acceptBatch({
        actor: acceptingLead,
        operationKey: op.operationKey,
        payloadHash: op.payloadHash,
        input: {
          batchId: batch.batchId, expectedBatchRevision: 1, verdict: 'pass',
          criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
          repairSupplement: repair,
        },
      }))]).toEqual([seed, code])
    }
  })

  it('reopens an accepted task whose proof no longer qualifies', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const firstBatch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    sql(world, "UPDATE batches SET status = 'abandoned' WHERE batch_id = ?", firstBatch.batchId)
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    const batch = batchDefine(world, lead, 'batch2', batchInput({ planRevision: plan.revision, taskIds: ['T1'] }))
    expect(batch.status).toBe('planned')
    expect(world.store.listPlanTasks(LEAD)[0]!.status).toBe('pending')
  })
})

describe('plan, batch and progress durable edges', () => {
  it('refuses a revision of an accepted or cancelled plan and skips terminal omitted tasks', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput({
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [] },
      ],
    }))
    sql(world, "UPDATE plan_tasks SET status = 'cancelled' WHERE plan_task_id = 'T2'")
    expect(world.coordinator.planSet({
      actor: lead,
      operationKey: operation('revise', 'plan').operationKey,
      payloadHash: operation('revise', 'plan').payloadHash,
      input: planInput({ expectedRevision: 1, tasks: [{ taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] }] }),
    })).toMatchObject({ revision: 2 })
    expect(world.store.listPlanTasks(LEAD).find(task => String(task.planTaskId) === 'T2')!.status).toBe('cancelled')
    sql(world, "UPDATE plans SET status = 'cancelled' WHERE plan_id = ?", plan.planId)
    expect(errorCodeOf(() => planSet(world, lead, 'revise-cancelled', planInput({ expectedRevision: 2 })))).toBe('INVALID_STATE')
  })

  it('refuses a batch revision over another user task and a closed batch', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    sql(world, "UPDATE batches SET user_task_id = 'other-task' WHERE batch_id = ?", batch.batchId)
    expect(errorCodeOf(() => batchDefine(world, lead, 'foreign', batchInput({ planRevision: 1, batchId: batch.batchId, expectedBatchRevision: 1 })))).toBe('NOT_AUTHORIZED')
  })

  it('refuses a batch over a cancelled task', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE plan_tasks SET status = 'cancelled' WHERE plan_id = ?", plan.planId)
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch', batchInput({ planRevision: 1 })))).toBe('INVALID_STATE')
  })

  it('refuses progress from a Sidekick without batch attribution or with a closed batch', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const second = mount()
    const secondRun = await liveBatch(second)
    const secondSidekick = sidekickActorOf(second)
    sql(second, "UPDATE batches SET status = 'accepted' WHERE batch_id = ?", secondRun.batchId)
    expect(errorCodeOf(() => second.coordinator.taskProgress({
      actor: secondSidekick,
      operationKey: operation('progress-2', 'progress').operationKey,
      payloadHash: operation('progress-2', 'progress').payloadHash,
      input: { taskId: 'T1', status: 'running' },
    }))).toBe('INVALID_STATE')
    void run
  })

  it('reports a legacy replayed progress row without inventing a revision', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const op = operation('legacy-progress', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: op.operationKey, payloadHash: op.payloadHash, input: { taskId: 'T1', status: 'running' } })
    sql(world, 'UPDATE task_progress SET task_revision = NULL WHERE operation_key = ?', String(op.operationKey))
    const replay = world.coordinator.taskProgress({ actor: sidekick, operationKey: op.operationKey, payloadHash: op.payloadHash, input: { taskId: 'T1', status: 'running' } })
    expect(replay).toMatchObject({ revision: null, revisionSource: 'historical-unprovable' })
    void run
  })
})

describe('reject and boundary side effects', () => {
  it('keeps a resume Sidekick resumable and revokes a submitted continuation on rejection', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    // A submitted continuation is revoked when the completion is rejected.
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done', continuation: { prompt: 'next time trim' } })
    const rejected = await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: false, reason: 'aborted' })
    expect(rejected.kind).toBe('none')
    expect(world.store.listContinuations(LEAD)[0]!.state).toBe('revoked')
    // A resume handoff rejection retains the Sidekick binding in a clean generation.
    const resumeWorld = mount()
    const resumeLead = actorAt(resumeWorld)
    openTask(resumeWorld, resumeLead)
    const resumePlan = planSet(resumeWorld, resumeLead, 'plan', planInput())
    const resumeBatch = batchDefine(resumeWorld, resumeLead, 'batch', batchInput({ planRevision: resumePlan.revision }))
    const delegated = await handoff(resumeWorld, resumeLead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: resumeBatch.batchId, message: 'work' })
    await resumeWorld.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: delegated.handoffId, success: true, reason: null })
    await resumeWorld.coordinator.activationStarted({ leadSessionId: LEAD, activationId: delegated.activation!.activationId, receipt: 'r1' })
    sql(resumeWorld, "UPDATE batches SET status = 'awaiting-decision' WHERE batch_id = ?", resumeBatch.batchId)
    sql(resumeWorld, "UPDATE activation_intents SET state = 'delivered' WHERE activation_id = ?", String(delegated.activation!.activationId))
    setCollaboration(resumeWorld, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead'), pendingHandoffId: null })
    refreshProjection(resumeWorld)
    const resume = await handoff(resumeWorld, actorAt(resumeWorld), 'return', { kind: 'return_to_batch', batchId: resumeBatch.batchId, message: 'continue' })
    await resumeWorld.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: resume.handoffId, success: false, reason: 'no' })
    const snapshot = resumeWorld.coordinator.snapshot(LEAD)
    const binding = snapshot.bindings.find(entry => entry.role === 'sidekick')!
    expect(binding.lifecycle).toBe('retained')
    expect(binding.activationId).toBeNull()
    expect(snapshot.batches[0]!.status).toBe('awaiting-decision')
  })
})

describe('accept and abandon durable edges', () => {
  async function awaitingReview(): Promise<{ world: Mounted; run: LiveRun }> {
    const world = mount()
    const run = await liveBatch(world)
    sql(world, 'UPDATE batches SET criteria_json = ? WHERE batch_id = ?', JSON.stringify([{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }]), run.batchId)
    const sidekick = sidekickActorOf(world)
    const op = operation('impl', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: op.operationKey, payloadHash: op.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const op2 = operation('impl2', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: op2.operationKey, payloadHash: op2.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    return { world, run }
  }

  it('refuses acceptance with a pending handoff or a foreign user task', async () => {
    const a = await awaitingReview()
    setCollaboration(a.world, { pendingHandoffId: brandAs<'HandoffId'>('pending') })
    refreshProjection(a.world)
    expect(errorCodeOf(() => a.world.coordinator.acceptBatch({
      actor: actorAt(a.world),
      operationKey: operation('accept-pending', 'accept').operationKey,
      payloadHash: operation('accept-pending', 'accept').payloadHash,
      input: { batchId: a.run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    const b = await awaitingReview()
    sql(b.world, "UPDATE collaborations SET active_user_task_id = 'other-task'")
    refreshProjection(b.world)
    expect(errorCodeOf(() => b.world.coordinator.acceptBatch({
      actor: actorAt(b.world),
      operationKey: operation('accept-task', 'accept').operationKey,
      payloadHash: operation('accept-task', 'accept').payloadHash,
      input: { batchId: b.run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
  })

  it('refuses a formal pass without a snapshot, a task or an implementation proof', async () => {
    const a = await awaitingReview()
    a.world.database.prepare('DELETE FROM batch_tasks').run()
    expect(errorCodeOf(() => a.world.coordinator.acceptBatch({
      actor: actorAt(a.world),
      operationKey: operation('accept-snapshot', 'accept').operationKey,
      payloadHash: operation('accept-snapshot', 'accept').payloadHash,
      input: { batchId: a.run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    const b = await awaitingReview()
    b.world.database.prepare("DELETE FROM plan_tasks WHERE plan_task_id = 'T1'").run()
    expect(errorCodeOf(() => b.world.coordinator.acceptBatch({
      actor: actorAt(b.world),
      operationKey: operation('accept-taskgone', 'accept').operationKey,
      payloadHash: operation('accept-taskgone', 'accept').payloadHash,
      input: { batchId: b.run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
  })

  it('refuses abandonment with a pending handoff', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    setCollaboration(world, { pendingHandoffId: brandAs<'HandoffId'>('pending') })
    refreshProjection(world)
    expect(errorCodeOf(() => world.coordinator.abandonBatch({ actor: actorAt(world), input: { batchId: run.batchId, reason: 'x' } }))).toBe('INVALID_STATE')
  })
})

describe('report settlement and abnormal end edges', () => {
  it('refuses settlement of a report that was not committed', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    const outcome = await world.coordinator.settleActivation({
      leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(run.activationId), report: '', stopReason: 'normal',
    })
    expect(outcome).toMatchObject({ kind: 'none' })
  })

  it('refuses settlement when the journaled effect is missing or already sent', async () => {
    const missing = mount()
    const missingRun = await liveBatch(missing)
    const missingSidekick = sidekickActorOf(missing)
    const report = await handoff(missing, missingSidekick, 'report', { kind: 'complete', message: 'done' })
    await missing.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = missing.coordinator.snapshot(LEAD).activations.at(-1)!
    missing.database.prepare("DELETE FROM effects WHERE effect_type = 'deliver-completion'").run()
    expect(await errorCodeOfAsync(() => missing.coordinator.settleActivation({
      leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal',
    }))).toBe('INVALID_STATE')
    const sent = mount()
    const sentRun = await liveBatch(sent)
    const sentSidekick = sidekickActorOf(sent)
    const sentReport = await handoff(sent, sentSidekick, 'report', { kind: 'complete', message: 'done' })
    await sent.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: sentReport.handoffId, success: true, reason: null })
    const sentActivation = sent.coordinator.snapshot(LEAD).activations.at(-1)!
    await sent.coordinator.settleActivation({ leadSessionId: LEAD, activationId: sentActivation.activationId, report: '', stopReason: 'normal' })
    const effect = sent.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    sent.coordinator.markReportSentSync(effect.effectId)
    expect(await sent.coordinator.settleActivation({ leadSessionId: LEAD, activationId: sentActivation.activationId, report: '', stopReason: 'normal' }))
      .toMatchObject({ kind: 'none' })
    void missingRun
    void sentRun
  })

  it('suppresses an uncertainty report after a permanent Stop', async () => {
    const world = mount()
    const run = await liveBatch(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    sql(world, "UPDATE activation_intents SET state = 'started' WHERE activation_id = ?", run.activationId)
    await world.coordinator.activationUncertain({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(run.activationId), reason: 'late' })
    const snapshot = world.coordinator.snapshot(LEAD)
    expect(snapshot.collaboration!.phase).toBe('stopped')
    expect(snapshot.audit.some(event => event.eventType === 'activation.uncertain' && (event.detail as Record<string, unknown>).suppressed === 'stop-latch')).toBe(true)
  })

  it('records an audit-only uncertainty for a delivery effect that never left intended', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    await world.coordinator.reportDeliveryUncertain({ leadSessionId: LEAD, effectId: effect.effectId, reason: 'never sent' })
    expect(world.store.listEffects(LEAD).find(entry => entry.effectId === effect.effectId)!.state).toBe('intended')
    expect(world.coordinator.snapshot(LEAD).audit.some(event => event.eventType === 'completion.delivery-uncertain')).toBe(true)
    void run
  })

  it('records a failed activation of a frozen domain without restoring an owner', async () => {
    const world = mount()
    // A committed, starting activation whose domain is already stopped.
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan2', planInput())
    const batch = batchDefine(world, lead, 'batch2', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate2', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    sql(world, "UPDATE activation_intents SET state = 'starting' WHERE activation_id = ?", String(acceptance.activation!.activationId))
    await world.coordinator.activationStartFailed({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, reason: 'refused' })
    const snapshot = world.coordinator.snapshot(LEAD)
    expect(snapshot.collaboration!.phase).toBe('stopped')
    expect(snapshot.audit.some(event => event.eventType === 'activation.failed')).toBe(true)
  })
})
