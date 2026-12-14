/**
 * M8-E coordinator last residual branches.
 *
 * @module tests/unit/m8e-coordinator-last.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type ApprovalRequestMetadata,
  type BatchDefineInput,
  type BatchDefineOutput,
  type CollabHandoffInput,
  type CollaborationRecord,
  type OperationKey,
  type PlanSetInput,
  type PlanSetOutput,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { ControlCommandRequest, HandoffAcceptance, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-last-'))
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

function operation(seed: string, kind: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }), rootCallId: 'root-' + seed, callId: 'call-' + seed,
  }
}

function control(id: string): ControlCommandRequest {
  return { commandId: id, payloadHash: hashPayload({ id }) }
}

function sql(world: Mounted, statement: string, ...args: readonly unknown[]): void {
  world.database.prepare(statement).run(...args)
}

function setCollaboration(world: Mounted, update: Partial<CollaborationRecord>): void {
  const record = world.store.getCollaboration(LEAD)!
  world.store.transaction(LEAD, tx => tx.updateCollaboration({ ...record, ...update }))
}

function openTask(world: Mounted, actor: TrustedActor): string {
  const id = world.coordinator.noteUserInput({ leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, nativeMessageId: 'native', text: 'objective' })
  if (id === null) throw new Error('expected a task')
  return String(id)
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
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    reason: 'batch', ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): BatchDefineOutput {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function handoff(world: Mounted, actor: TrustedActor, seed: string, input: CollabHandoffInput, route = { provider: 'mock', model: 'mock-sidekick' }): Promise<HandoffAcceptance> {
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
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

/** Commit a report and deliver it, then return a committed resume activation. */
async function startingResume(): Promise<{ world: Mounted; activationId: string; handoffId: string }> {
  const world = mount()
  const live = await liveBatch(world)
  const sidekick = sidekickActorOf(world)
  const report = await handoff(world, sidekick, 'escalate', { kind: 'escalate', message: 'decide' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
  const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
  await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
  const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
  world.coordinator.markReportSentSync(effect.effectId)
  await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: effect.effectId, receipt: 'native' })
  const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: live.batchId, message: 'continue' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: resume.handoffId, success: true, reason: null })
  return { world, activationId: String(resume.activation!.activationId), handoffId: String(resume.handoffId) }
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): string {
  const record: ToolEvidenceRecord = {
    leadSessionId: LEAD, nativeSessionId: brandAs<'NativeSessionId'>('lead'), nativeCallId: 'call-' + overrides.evidenceId,
    rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
    toolName: 'fixture', category: 'work', argumentsJson: '{}', resultJson: '"ok"', errorText: null,
    resultStatus: 'success', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'lead',
    userTaskId: null, batchId: null, activationId: null, originKnown: true, causalVerified: true,
    observedPlanRevision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
  world.store.transaction(LEAD, tx => tx.insertToolEvidence(record))
  return mintRef(referenceScopeOf('lead'), record.evidenceId)
}

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> = {}): ApprovalRequestMetadata {
  return {
    leadSessionId: LEAD, approvalId: 'a', nativeRequestId: 'n', requestSeq: 1, nativeApprovalId: 'na', activationId: null,
    toolName: 'shell', callId: 'c', nativeTurn: 't', sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick',
    userTaskId: null, batchId: null, epoch: 1, operationFingerprint: 'fp', operationSummary: 'run', state: 'pending',
    title: 'Approve', summary: 's', createdAt: 'now', stateUpdatedAt: 'now', decisionCommandId: null, decidedAt: null, ...overrides,
  }
}

describe('resume dispatch and delivery tails', () => {
  it('refuses a resume dispatch with a missing handoff, phase or intended effect', async () => {
    const handoffMissing = await startingResume()
    sql(handoffMissing.world, 'UPDATE activation_intents SET handoff_id = \'ghost\' WHERE activation_id = ?', handoffMissing.activationId)
    expect(handoffMissing.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(handoffMissing.activationId))).toBeNull()
    const noHandoff = await startingResume()
    sql(noHandoff.world, 'UPDATE activation_intents SET handoff_id = NULL WHERE activation_id = ?', noHandoff.activationId)
    expect(noHandoff.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(noHandoff.activationId))).toBeNull()
    const owner = await startingResume()
    sql(owner.world, "UPDATE collaborations SET owner_session_id = 'other'")
    expect(owner.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(owner.activationId))).toBeNull()
    const effect = await startingResume()
    sql(effect.world, "UPDATE effects SET expected_epoch = expected_epoch + 1 WHERE effect_type = 'resume-activation'")
    expect(effect.world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(effect.activationId))).toBeNull()
  })

  it('refuses delivery confirmation for a handoff that was already delivered', async () => {
    const started = await startingResume()
    sql(started.world, "UPDATE handoffs SET phase = 'delivered' WHERE handoff_id = ?", started.handoffId)
    expect(started.world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(started.activationId)).allowed).toBe(false)
  })

  it('refuses a report dispatch on a stopped domain and a report batch of a vanished record', async () => {
    const stopped = await liveBatchAndReport()
    setCollaboration(stopped.world, { stopRequested: true })
    expect(stopped.world.coordinator.markReportSentSync(stopped.effectId)).toBeNull()
    const ghost = mount()
    const live = await liveBatch(ghost)
    const sidekick = sidekickActorOf(ghost)
    sql(ghost, 'UPDATE role_bindings SET batch_id = \'ghost-batch\' WHERE native_session_id = ?', live.sessionId)
    const outcome = await ghost.coordinator.prepareHandoff({
      actor: sidekick, input: { kind: 'complete', message: 'x' }, route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('ghost-report', 'handoff'),
    }).catch((error: unknown) => error)
    expect(outcome).toBeInstanceOf(FusionModeError)
  })
})

async function liveBatchAndReport(): Promise<{ world: Mounted; effectId: string }> {
  const world = mount()
  await liveBatch(world)
  const sidekick = sidekickActorOf(world)
  const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
  const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
  await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
  const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
  return { world, effectId: String(effect.effectId) }
}

describe('start plan batch brief tails', () => {
  it('builds a start plan with no batch brief', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    sql(world, 'UPDATE activation_intents SET batch_id = NULL WHERE activation_id = ?', String(acceptance.activation!.activationId))
    const sent = world.coordinator.markStartSentSync(acceptance.activation!.activationId)
    expect(sent!.batchBrief).toBeNull()
  })

  it('builds a start plan whose batch row vanished', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    sql(world, 'UPDATE activation_intents SET batch_id = \'ghost-batch\' WHERE activation_id = ?', String(acceptance.activation!.activationId))
    const sent = world.coordinator.markStartSentSync(acceptance.activation!.activationId)
    expect(sent!.batchBrief).toBeNull()
  })
})

describe('approval decision activation generation', () => {
  it('refuses a decision when the activation is no longer started', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.listUserTasks(LEAD)[0]!
    const record = approvalRecord({
      approvalId: 'gen', nativeRequestId: 'gen-native', sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId),
      activationId: brandAs<'ActivationId'>(run.activationId), batchId: brandAs<'BatchId'>(run.batchId), userTaskId: task.userTaskId, epoch,
    })
    world.coordinator.recordApprovalRequest(record)
    const token = world.coordinator.observationTokenOf(record)!
    sql(world, "UPDATE activation_intents SET state = 'delivered' WHERE activation_id = ?", run.activationId)
    const decision = world.coordinator.beginApprovalDecision({
      actor: actorAt(world), approvalId: record.approvalId, observationToken: token, nativeRequestId: record.nativeRequestId!,
      decision: 'allow-once', expectedState: 'pending', expectedEpoch: epoch, command: control('gen-decision'),
    })
    expect(decision.settle).toBe(false)
  })
})

describe('repair supplement stale base version', () => {
  it('refuses a base continuation that is not the current published version', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const running = operation('rep-running', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const implemented = operation('rep-implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done', continuation: { prompt: 'first' } })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const base = world.store.listContinuations(LEAD)[0]!
    world.store.transaction(LEAD, tx => tx.insertContinuation({
      leadSessionId: LEAD, continuationId: brandAs<'ContinuationId'>('cont-newer'), batchId: brandAs<'BatchId'>(run.batchId),
      sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId), userTaskId: base.userTaskId, version: base.version + 1,
      prompt: 'newer', evidenceRefs: [], createdByHandoffId: base.createdByHandoffId, state: 'valid', stateReason: null,
      supersededBy: null, promptBytes: 5, integrity: 'full', scopeTag: base.scopeTag,
      createdAt: 'now', expiresAt: null,
    }))
    const op = operation('repair-stale-version', 'accept')
    expect(errorCodeOf(() => world.coordinator.acceptBatch({
      actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: {
        batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }],
        repairSupplement: { facts: 'fixed', baseContinuationRef: mintRef(referenceScopeOf('lead'), String(base.continuationId)) },
      },
    }))).toBe('INVALID_STATE')
  })
})

describe('global evidence attribution tails', () => {
  it('refuses foreign, unsuccessful and pruned global evidence', () => {
    const world = mount()
    const lead = actorAt(world)
    const userTask = brandAs<'UserTaskId'>(openTask(world, lead))
    const cases: Array<[string, string, 'pass' | 'fail', string]> = [
      ['foreign', seedEvidence(world, { evidenceId: 'ev-foreign', userTaskId: brandAs<'UserTaskId'>('other') }), 'fail', 'NOT_AUTHORIZED'],
      ['failed', seedEvidence(world, { evidenceId: 'ev-failed', resultStatus: 'error', userTaskId: userTask }), 'pass', 'EVIDENCE_UNAVAILABLE'],
      ['pruned', seedEvidence(world, { evidenceId: 'ev-pruned', completeness: 'pruned', userTaskId: userTask }), 'pass', 'EVIDENCE_UNAVAILABLE'],
    ]
    for (const [seed, ref, verdict, code] of cases) {
      const op = operation('global-tail-' + seed, 'global')
      const result = verdict === 'pass' ? 'pass' : 'fail'
      expect([seed, errorCodeOf(() => world.coordinator.globalAccept({
        actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash,
        input: { verdict, criteriaResults: [{ criterionId: 'delivery', result, evidenceRefs: [ref], explanation: 'x' }] },
      }))]).toEqual([seed, code])
    }
  })
})
