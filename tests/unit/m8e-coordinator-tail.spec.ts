/**
 * M8-E coordinator tail branches: corrupted recovery plans, dispatch
 * re-validation and evidence/acceptance guards.
 *
 * @module tests/unit/m8e-coordinator-tail.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type BatchDefineOutput,
  type BatchDefineInput,
  type CollabHandoffInput,
  type CollaborationRecord,
  type LeadSessionId,
  type OperationKey,
  type PlanSetInput,
  type PlanSetOutput,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { HandoffAcceptance, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, type FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
  readonly warnings: string[]
  readonly errors: string[]
}

const mounted: Mounted[] = []

class FaultyStore extends FusionStore {
  constructor(private readonly base: FusionStore, private readonly point: string, private readonly fail: () => boolean) {
    super(base.db)
  }

  override transaction<T>(leadSessionId: LeadSessionId, body: (tx: FusionTransaction) => T): T {
    return this.base.transaction(leadSessionId, tx => {
      const wrapped = new Proxy(tx, {
        get: (target, property, receiver) => {
          const value = Reflect.get(target, property, receiver) as unknown
          if (typeof value === 'function' && property === this.point) {
            return (...args: unknown[]) => {
              if (this.fail()) throw new Error('injected transaction failure at ' + this.point)
              return (value as (...a: unknown[]) => unknown).apply(target, args)
            }
          }
          return value
        },
      })
      return body(wrapped)
    })
  }
}

function mount(options: { readonly point?: string; readonly fail?: () => boolean } = {}): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-tail-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const store = options.point === undefined ? base : new FaultyStore(base, options.point, options.fail ?? (() => true))
  const warnings: string[] = []
  const errors: string[] = []
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: 'fusion-sidekick',
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
    logger: { warn: message => { warnings.push(message) }, info: () => {}, error: message => { errors.push(message) } },
  })
  const result = { dir, database, store, coordinator, warnings, errors }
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
  return { leadSessionId: brandAs<'LeadSessionId'>(lead), sessionId: brandAs<'NativeSessionId'>(lead), role: 'lead', epoch: world.coordinator.authorityOf(lead)!.epoch }
}

function sidekickActorOf(world: Mounted): TrustedActor {
  const actor = actorAt(world)
  const binding = world.coordinator.snapshot(actor.leadSessionId).bindings.find(entry => entry.role === 'sidekick' && entry.lifecycle === 'live')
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


function sql(world: Mounted, statement: string, ...args: readonly unknown[]): void {
  world.database.prepare(statement).run(...args)
}

function setCollaboration(world: Mounted, update: Partial<CollaborationRecord>): void {
  const record = world.store.getCollaboration(LEAD)!
  world.store.transaction(LEAD, tx => tx.updateCollaboration({ ...record, ...update }))
}

function refreshProjection(world: Mounted): void {
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
}

function openTask(world: Mounted, actor: TrustedActor): string {
  const id = world.coordinator.noteUserInput({ leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, nativeMessageId: 'native-1', text: 'objective' })
  if (id === null) throw new Error('expected a task')
  return String(id)
}

function planInput(overrides: Partial<PlanSetInput> = {}): PlanSetInput {
  return {
    objective: 'deliver the increment', constraints: [],
    criteria: [{ criterionId: 'CG', description: 'delivered', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'initial plan', ...overrides,
  }
}

function planSet(world: Mounted, actor: TrustedActor, seed: string, input: PlanSetInput): PlanSetOutput {
  const op = operation(seed, 'plan')
  return world.coordinator.planSet({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function batchInput(overrides: Partial<BatchDefineInput> = {}): BatchDefineInput {
  return {
    planRevision: 1, taskIds: ['T1'], objective: 'work the batch', constraints: [],
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    reason: 'first batch', ...overrides,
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
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'receipt' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

async function startingDelegation(world: Mounted): Promise<{ world: Mounted; lead: TrustedActor; handoffId: string; activationId: string; batchId: string }> {
  const lead = actorAt(world)
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  return { world, lead, handoffId: String(acceptance.handoffId), activationId: String(acceptance.activation!.activationId), batchId: batch.batchId }
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): void {
  const record: ToolEvidenceRecord = {
    leadSessionId: LEAD, nativeSessionId: brandAs<'NativeSessionId'>('lead'), nativeCallId: 'call-' + overrides.evidenceId,
    rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
    toolName: 'fixture_work', category: 'work', argumentsJson: '{}', resultJson: '"ok"', errorText: null,
    resultStatus: 'success', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'lead',
    userTaskId: null, batchId: null, activationId: null, originKnown: true, causalVerified: true,
    observedPlanRevision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
  world.store.transaction(LEAD, tx => tx.insertToolEvidence(record))
}

describe('completeUserTask plan guards', () => {
  it('refuses an accepted task whose plan is not accepted', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    sql(world, "UPDATE user_tasks SET status = 'accepted'")
    expect(errorCodeOf(() => world.coordinator.completeUserTask({ actor: lead, summary: 'done' }))).toBe('INVALID_STATE')
  })

  it('refuses an accepted plan without a current Lead global pass', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    sql(world, "UPDATE plans SET status = 'accepted' WHERE plan_id = ?", plan.planId)
    sql(world, "UPDATE user_tasks SET status = 'accepted'")
    expect(errorCodeOf(() => world.coordinator.completeUserTask({ actor: lead, summary: 'done' }))).toBe('INVALID_STATE')
  })
})

describe('approval phase and projection tails', () => {
  it('returns without a write for an illegal phase transition', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { phase: 'interrupting', ownerSessionId: brandAs<'NativeSessionId'>(run.sessionId) })
    refreshProjection(world)
    world.coordinator.markWaitingApproval(brandAs<'NativeSessionId'>(run.sessionId))
    expect(world.coordinator.authorityOf('lead')!.phase).toBe('interrupting')
  })

  it('refuses an approval in a handoff-pending phase', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { phase: 'handoff-pending', ownerSessionId: brandAs<'NativeSessionId'>(run.sessionId) })
    refreshProjection(world)
    expect(world.coordinator.evaluateApprovalRequest(run.sessionId)).toMatchObject({ allowed: false })
  })

  it('returns a refusal when the collaboration row no longer exists', () => {
    const world = mount()
    actorAt(world)
    world.database.prepare('DELETE FROM collaborations').run()
    world.coordinator.markWaitingApproval(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.refuseSidekickInput(LEAD, brandAs<'NativeSessionId'>('ghost'), 'x')).toEqual({ liveActivations: [], scope: 'refused' })
    world.coordinator.markConvergenceUncertain(brandAs<'NativeSessionId'>('lead'), 'x')
  })

  it('refuses a non-Lead Lead-only operation and a cross-domain binding', async () => {
    const world = mount()
    const run = await liveBatch(world)
    expect(errorCodeOf(() => world.coordinator.acceptBatch({
      actor: sidekickActorOf(world),
      operationKey: operation('cross', 'accept').operationKey,
      payloadHash: operation('cross', 'accept').payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'fail', explanation: 'x' }] },
    }))).toBe('NOT_AUTHORIZED')
    // A binding of another domain is never allowed to drive this one.
    leadOfOther(world)
    sql(world, "UPDATE role_bindings SET native_session_id = 'foreign-session' WHERE role = 'lead' AND lead_session_id = 'other'")
    expect(await errorCodeOfAsync(() => world.coordinator.communicate({
      actor: { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('foreign-session'), role: 'lead', epoch: world.coordinator.authorityOf('lead')!.epoch },
      input: { content: 'x' },
      operationKey: brandAs<'OperationKey'>('cross-domain'),
    }))).toBe('NOT_AUTHORIZED')
  })
})

function leadOfOther(world: Mounted): void {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('other'))
}

describe('resume delivery confirmation matrix', () => {
  interface Resume {
    readonly world: Mounted
    readonly activationId: string
    readonly handoffId: string
  }

  async function resumeReady(): Promise<Resume> {
    const world = mount()
    const live = await liveBatchWithLead(world, actorAt(world))
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'escalate', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'native' })
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: live.batchId, message: 'continue' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: resume.handoffId, success: true, reason: null })
    return { world, activationId: String(resume.activation!.activationId), handoffId: String(resume.handoffId) }
  }

  it('refuses a stale epoch, a missing activation or another owner', async () => {
    const stale = await resumeReady()
    sql(stale.world, 'UPDATE activation_intents SET epoch = epoch - 1 WHERE activation_id = ?', stale.activationId)
    expect(stale.world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(stale.activationId)).allowed).toBe(false)
    const missing = await resumeReady()
    sql(missing.world, 'DELETE FROM activation_intents WHERE activation_id = ?', missing.activationId)
    expect(missing.world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(missing.activationId)).allowed).toBe(false)
    const owner = await resumeReady()
    sql(owner.world, "UPDATE collaborations SET owner_session_id = 'other'")
    expect(owner.world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(owner.activationId)).allowed).toBe(false)
    const frozen = await resumeReady()
    setCollaboration(frozen.world, { phase: 'paused', pauseRequested: true })
    expect(frozen.world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(frozen.activationId)).allowed).toBe(false)
  })

  it('logs a resume start dispatch whose store write fails', async () => {
    let fail = false
    const world = mount({ point: 'updateEffect', fail: () => fail })
    const live = await liveBatchWithLead(world, actorAt(world))
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'escalate', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'native' })
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: live.batchId, message: 'continue' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: resume.handoffId, success: true, reason: null })
    fail = true
    expect(world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(resume.activation!.activationId))).toBeNull()
    expect(world.warnings.some(message => message.includes('resume dispatch was refused'))).toBe(true)
  })
})

async function liveBatchWithLead(world: Mounted, lead: TrustedActor): Promise<LiveRun> {
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan-l', planInput())
  const batch = batchDefine(world, lead, 'batch-l', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate-l', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

describe('start plan recovery branches', () => {
  it('returns no plan when the collaboration, activation, handoff or effect is gone', async () => {
    const collaboration = await startingDelegation(mount())
    collaboration.world.database.prepare('DELETE FROM collaborations').run()
    expect(await collaboration.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(collaboration.activationId) })).toBeNull()
    const activation = await startingDelegation(mount())
    sql(activation.world, 'UPDATE activation_intents SET handoff_id = NULL WHERE activation_id = ?', activation.activationId)
    expect(await activation.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(activation.activationId) })).toBeNull()
    const handoff = await startingDelegation(mount())
    sql(handoff.world, 'UPDATE activation_intents SET handoff_id = \'ghost-handoff\' WHERE activation_id = ?', handoff.activationId)
    expect(await handoff.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(handoff.activationId) })).toBeNull()
    const effect = await startingDelegation(mount())
    sql(effect.world, "DELETE FROM effects WHERE effect_type = 'start-activation'")
    expect(await effect.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(effect.activationId) })).toBeNull()
  })

  it('refuses a start plan whose batch or batch task summary vanished', async () => {
    const batch = await startingDelegation(mount())
    sql(batch.world, 'UPDATE activation_intents SET batch_id = \'ghost-batch\' WHERE activation_id = ?', batch.activationId)
    const plan = await batch.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(batch.activationId) })
    expect(plan).not.toBeNull()
    expect(plan!.batchBrief).toBeNull()
    const none = await startingDelegation(mount())
    sql(none.world, 'UPDATE activation_intents SET batch_id = NULL WHERE activation_id = ?', none.activationId)
    const nullPlan = await none.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(none.activationId) })
    expect(nullPlan!.batchBrief).toBeNull()
  })

  it('rebuilds the selected communication material after a restart', async () => {
    const world = mount()
    const lead = actorAt(world)
    const communication = await world.coordinator.communicate({ actor: lead, input: { content: 'recovered fact' }, operationKey: brandAs<'OperationKey'>('op-recover') })
    const acceptance = await handoff(world, lead, 'recover', { kind: 'delegate', strategy: 'fresh', message: 'work', communicationRefs: [communication.recordRef] })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    const plan = await world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId })
    expect(plan!.materials[0]).toContain('recovered fact')
  })

  it('refuses a start whose activation, handoff, owner or effect no longer validate', async () => {
    const activation = await startingDelegation(mount())
    sql(activation.world, 'DELETE FROM activation_intents WHERE activation_id = ?', activation.activationId)
    expect(activation.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(activation.activationId))).toBeNull()
    const handoff = await startingDelegation(mount())
    sql(handoff.world, 'UPDATE activation_intents SET handoff_id = \'ghost\' WHERE activation_id = ?', handoff.activationId)
    expect(handoff.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(handoff.activationId))).toBeNull()
    const owner = await startingDelegation(mount())
    sql(owner.world, "UPDATE collaborations SET owner_session_id = 'other'")
    expect(owner.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(owner.activationId))).toBeNull()
    const effect = await startingDelegation(mount())
    sql(effect.world, "UPDATE effects SET expected_epoch = expected_epoch + 1 WHERE effect_type = 'start-activation'")
    expect(effect.world.coordinator.markStartSentSync(brandAs<'ActivationId'>(effect.activationId))).toBeNull()
  })
})

describe('interrupt delivery guards', () => {
  async function interruptReady(): Promise<{ world: Mounted; effectId: string }> {
    const world = mount()
    const lead = actorAt(world)
    const live = await liveBatchWithLead(world, lead)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    world.coordinator.recordWithdrawnActivationEnd(LEAD, brandAs<'ActivationId'>(live.activationId))
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    return { world, effectId: String(resumed.delivery!.effectId) }
  }

  it('refuses an interrupt effect with no handoff or a paused domain', async () => {
    const noHandoff = await interruptReady()
    sql(noHandoff.world, 'UPDATE effects SET handoff_id = NULL WHERE effect_id = ?', noHandoff.effectId)
    expect(noHandoff.world.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(noHandoff.effectId))).toBeNull()
    const paused = await interruptReady()
    setCollaboration(paused.world, { pauseRequested: true })
    expect(paused.world.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(paused.effectId))).toBeNull()
    const kind = await interruptReady()
    sql(kind.world, "UPDATE handoffs SET kind = 'complete' WHERE kind = 'interrupt'")
    expect(kind.world.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(kind.effectId))).toBeNull()
  })

  it('ignores a resume delivery settlement for an unknown or foreign effect', async () => {
    const { world, effectId } = await interruptReady()
    await world.coordinator.resumeDeliveryDelivered({ leadSessionId: LEAD, effectId: brandAs<'EffectId'>('missing'), receipt: 'x' })
    sql(world, "UPDATE effects SET effect_type = 'deliver-completion' WHERE effect_id = ?", effectId)
    await world.coordinator.resumeDeliveryDelivered({ leadSessionId: LEAD, effectId: brandAs<'EffectId'>(effectId), receipt: 'x' })
    expect(world.store.listEffects(LEAD).find(entry => String(entry.effectId) === effectId)!.state).toBe('intended')
  })

  it('refuses a report dispatch after Stop and an uncertainty on a terminal activation', async () => {
    const world = mount()
    const live = await liveBatch(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    await world.coordinator.activationUncertain({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(live.activationId), reason: 'late' })
    sql(world, "UPDATE activation_intents SET state = 'cancelled' WHERE activation_id = ?", live.activationId)
    await world.coordinator.activationUncertain({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(live.activationId), reason: 'terminal' })
    expect(world.store.listActivations(LEAD).find(entry => String(entry.activationId) === live.activationId)!.state).toBe('cancelled')
  })
})

describe('global evidence guard', () => {
  it('refuses global evidence that cannot be attributed', async () => {
    const world = mount()
    const lead = actorAt(world)
    const userTask = brandAs<'UserTaskId'>(openTask(world, lead))
    seedEvidence(world, { evidenceId: 'ev-global-control', category: 'control' })
    seedEvidence(world, { evidenceId: 'ev-global-unproven', originKnown: false })
    seedEvidence(world, { evidenceId: 'ev-global-pending', resultStatus: 'pending', userTaskId: userTask })
    const cases: Array<[string, string, string]> = [
      ['missing', mintRefOf('ev-global-missing'), 'EVIDENCE_UNAVAILABLE'],
      ['control', mintRefOf('ev-global-control'), 'INVALID_ARGUMENT'],
      ['unproven', mintRefOf('ev-global-unproven'), 'EVIDENCE_UNAVAILABLE'],
      ['pending', mintRefOf('ev-global-pending'), 'EVIDENCE_UNAVAILABLE'],
    ]
    for (const [seed, ref, code] of cases) {
      const op = operation('global-evidence-' + seed, 'global')
      expect([seed, errorCodeOf(() => world.coordinator.globalAccept({
        actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash,
        input: { verdict: 'fail', criteriaResults: [{ criterionId: 'delivery', result: 'fail', evidenceRefs: [ref], explanation: 'x' }] },
      }))]).toEqual([seed, code])
    }
    // A replayed global failure reports its unverified criterion.
    const op = operation('global-unverified', 'global')
    const input = { verdict: 'fail' as const, criteriaResults: [{ criterionId: 'delivery', result: 'unverified' as const, explanation: 'x' }] }
    const first = world.coordinator.globalAccept({ actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
    const replay = world.coordinator.globalAccept({ actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
    expect(first.unverifiedCriteria).toEqual(['delivery'])
    expect(replay.unverifiedCriteria).toEqual(['delivery'])
  })
})

import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'

function mintRefOf(rawId: string): string {
  return mintRef(referenceScopeOf('lead'), rawId)
}

describe('cursor and handoff replay tails', () => {
  it('refuses a foreign cursor on the evidence search as well', async () => {
    const world = mount()
    const lead = actorAt(world)
    const foreign = Buffer.from(JSON.stringify({ scopeTag: 'foreign1234', filter: '0000000000000000', order: 'evidence-occurrence', position: [0, ''] })).toString('base64url')
    const checksumCursor = await import('../../packages/host/src/domain/cursor.ts')
    const cursor = checksumCursor.encodeCursor({
      scopeTag: 'foreign1234', filter: checksumCursor.filterFingerprint([undefined, undefined, undefined, undefined, undefined]),
      order: 'evidence-occurrence', position: { primary: 0, secondary: '' },
    })
    expect(await errorCodeOfAsync(() => world.coordinator.searchToolCalls(lead, { cursor }))).toBe('NOT_AUTHORIZED')
    void foreign
  })

  it('replays a recorded handoff whose activation row is gone', async () => {
    const world = mount()
    const lead = actorAt(world)
    const op = operation('replay-null-activation', 'handoff')
    world.store.transaction(LEAD, tx => tx.insertHandoff({
      leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>('handoff-recorded'), operationKey: op.operationKey,
      sourceSessionId: brandAs<'NativeSessionId'>('lead'), sourceRole: 'lead', kind: 'delegate',
      targetSessionId: brandAs<'NativeSessionId'>('sk-recorded'), userTaskId: null, batchId: null, epoch: 1,
      strategy: 'fresh', payloadHash: op.payloadHash, message: 'work', communicationRefs: [], selectedEvidenceRefs: [],
      requestedStrategy: 'fresh', effectiveStrategy: 'fresh', fallbackReason: null, contextSnapshotId: null,
      selectedRepairIds: [], phase: 'prepared', activationId: null, continuationId: null, reason: null,
      createdAt: 'now', updatedAt: 'now',
    }))
    const replay = await world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'work' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: op,
    })
    expect(replay.activation).toBeNull()
  })
})

describe('repair supplement base checks', () => {
  async function acceptedWithContinuation(): Promise<{ world: Mounted; batchId: string; continuationId: string }> {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const running = operation('rep-running', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const implemented = operation('rep-implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done', continuation: { prompt: 'next' } })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    return { world, batchId: run.batchId, continuationId: String(world.store.listContinuations(LEAD)[0]!.continuationId) }
  }

  it('refuses a revoked, foreign or stale base continuation', async () => {
    const revoked = await acceptedWithContinuation()
    sql(revoked.world, "UPDATE continuations SET state = 'revoked'")
    const revokedRef = mintRefOf(revoked.continuationId)
    const op = operation('repair-revoked', 'accept')
    expect(errorCodeOf(() => revoked.world.coordinator.acceptBatch({
      actor: actorAt(revoked.world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: {
        batchId: revoked.batchId, expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }],
        repairSupplement: { facts: 'fixed', baseContinuationRef: revokedRef },
      },
    }))).toBe('NOT_AUTHORIZED')
    const foreignTask = await acceptedWithContinuation()
    sql(foreignTask.world, "UPDATE continuations SET user_task_id = 'other-task'")
    const taskOp = operation('repair-task', 'accept')
    expect(errorCodeOf(() => foreignTask.world.coordinator.acceptBatch({
      actor: actorAt(foreignTask.world), operationKey: taskOp.operationKey, payloadHash: taskOp.payloadHash,
      input: {
        batchId: foreignTask.batchId, expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }],
        repairSupplement: { facts: 'fixed', baseContinuationRef: mintRefOf(foreignTask.continuationId) },
      },
    }))).toBe('NOT_AUTHORIZED')
    const foreignSource = await acceptedWithContinuation()
    sql(foreignSource.world, "UPDATE continuations SET source_session_id = 'other-session'")
    const sourceOp = operation('repair-source', 'accept')
    expect(errorCodeOf(() => foreignSource.world.coordinator.acceptBatch({
      actor: actorAt(foreignSource.world), operationKey: sourceOp.operationKey, payloadHash: sourceOp.payloadHash,
      input: {
        batchId: foreignSource.batchId, expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }],
        repairSupplement: { facts: 'fixed', baseContinuationRef: mintRefOf(foreignSource.continuationId) },
      },
    }))).toBe('NOT_AUTHORIZED')
  })
})
