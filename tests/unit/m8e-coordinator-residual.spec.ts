/**
 * M8-E coordinator residual defensive-path coverage.
 *
 * Every test builds one real durable collaboration state and then injects the
 * single inconsistency the defensive branch exists for. Refusals assert the
 * stable code and the untouched durable facts.
 *
 * @module tests/unit/m8e-coordinator-residual.spec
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
  type CollaborationRecord,
  type LeadSessionId,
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-residual-'))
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

function control(id: string, payload = id): ControlCommandRequest {
  return { commandId: id, payloadHash: hashPayload({ payload }) }
}

function sql(world: Mounted, statement: string, ...values: readonly unknown[]): void {
  world.database.prepare(statement).run(...values)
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
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    reason: 'first batch',
    ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): ReturnType<FusionCoordinator['batchDefine']> {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function handoff(world: Mounted, actor: TrustedActor, seed: string, input: CollabHandoffInput, route = { provider: 'mock', model: 'mock-sidekick' }): ReturnType<FusionCoordinator['prepareHandoff']> {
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
  return {
    lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId),
  }
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): string {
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
  return mintRef(referenceScopeOf('lead'), record.evidenceId)
}

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> = {}): ApprovalRequestMetadata {
  return {
    leadSessionId: LEAD, approvalId: 'approval-1', nativeRequestId: 'native-1', requestSeq: 1,
    nativeApprovalId: 'native-approval-1', activationId: null, toolName: 'shell', callId: 'call-1', nativeTurn: 'turn-1',
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick', userTaskId: null, batchId: null, epoch: 1,
    operationFingerprint: 'fingerprint-1', operationSummary: 'run', state: 'pending', title: 'Approve', summary: 'because',
    createdAt: '2026-01-01T00:00:00.000Z', stateUpdatedAt: '2026-01-01T00:00:00.000Z', decisionCommandId: null, decidedAt: null,
    ...overrides,
  }
}

describe('projection and approval-phase defensive branches', () => {
  it('falls back to the domain key for an evidence read after losing the binding', () => {
    const world = mount()
    actorAt(world)
    sql(world, "DELETE FROM role_bindings WHERE role = 'lead'")
    refreshProjection(world)
    expect(world.coordinator.evidenceLeadOf('lead')).toBe(LEAD)
  })

  it('refuses an approval phase transition with a foreign owner or an illegal phase', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { ownerSessionId: brandAs<'NativeSessionId'>('other') })
    refreshProjection(world)
    world.coordinator.markWaitingApproval(brandAs<'NativeSessionId'>(run.sessionId))
    expect(world.coordinator.authorityOf('lead')!.phase).toBe('sidekick-active')
    setCollaboration(world, { ownerSessionId: brandAs<'NativeSessionId'>(run.sessionId), phase: 'lead-active' })
    refreshProjection(world)
    world.coordinator.markWaitingApproval(brandAs<'NativeSessionId'>(run.sessionId))
    expect(world.coordinator.authorityOf('lead')!.phase).toBe('lead-active')
  })

  it('refuses an approval in a non-admitting phase', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { phase: 'idle', ownerSessionId: brandAs<'NativeSessionId'>(run.sessionId) })
    refreshProjection(world)
    expect(world.coordinator.evaluateApprovalRequest(run.sessionId)).toMatchObject({ allowed: false, code: 'INVALID_STATE' })
  })

  it('still cancels only the addressed approval during a Session quarantine', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = brandAs<'NativeSessionId'>(run.sessionId)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'own', nativeRequestId: 'own-native', sourceSessionId: sidekick, epoch }))
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'other', nativeRequestId: 'other-native', sourceSessionId: brandAs<'NativeSessionId'>('other'), epoch }))
    sql(world, "UPDATE role_bindings SET lifecycle = 'ended' WHERE native_session_id = ?", run.sessionId)
    sql(world, "UPDATE activation_intents SET state = 'started' WHERE native_session_id = ?", run.sessionId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    const refusal = world.coordinator.refuseSidekickInput(LEAD, sidekick, 'input')
    expect(refusal.scope).toBe('session-quarantine')
    const approvals = world.store.listApprovals(LEAD)
    expect(approvals.find(entry => entry.approvalId === 'own')!.state).toBe('cancelled')
    expect(approvals.find(entry => entry.approvalId === 'other')!.state).toBe('pending')
  })

  it('refuses an unknown domain and a non-Lead control actor', async () => {
    const world = mount()
    expect(await errorCodeOfAsync(() => world.coordinator.communicate({
      actor: { leadSessionId: brandAs<'LeadSessionId'>('ghost'), sessionId: brandAs<'NativeSessionId'>('ghost'), role: 'lead', epoch: 1 },
      input: { content: 'x' },
      operationKey: brandAs<'OperationKey'>('ghost-op'),
    }))).toBe('NOT_AUTHORIZED')
    const run = await liveBatch(world)
    expect(errorCodeOf(() => world.coordinator.beginApprovalDecision({
      actor: sidekickActorOf(world),
      approvalId: 'missing',
      observationToken: 'token',
      nativeRequestId: 'native-missing',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: world.coordinator.authorityOf('lead')!.epoch,
      command: control('non-lead'),
    }))).toBe('NOT_AUTHORIZED')
    void run
  })
})

describe('claim identity reasons', () => {
  async function pendingClaim(): Promise<{ world: Mounted; sessionId: string; activationId: string }> {
    const world = mount()
    const lead = actorAt(world)
    const acceptance = await handoff(world, lead, 'claim', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    return { world, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
  }

  it('refuses an expired generation and a missing parent', async () => {
    const expired = await pendingClaim()
    sql(expired.world, 'UPDATE collaborations SET epoch = epoch + 1')
    expect(expired.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(expired.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    const unparented = await pendingClaim()
    expect(unparented.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(unparented.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: undefined,
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
  })

  it('refuses a missing, wrong-role or stale-linked binding', async () => {
    const missing = await pendingClaim()
    sql(missing.world, 'DELETE FROM role_bindings WHERE role = \'sidekick\'')
    expect(missing.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(missing.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    const wrongRole = await pendingClaim()
    sql(wrongRole.world, "UPDATE role_bindings SET role = 'lead' WHERE role = 'sidekick'")
    expect(wrongRole.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(wrongRole.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    const staleLink = await pendingClaim()
    sql(staleLink.world, 'UPDATE role_bindings SET activation_id = \'other-activation\' WHERE role = \'sidekick\'')
    expect(staleLink.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(staleLink.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    const wrongBatch = await pendingClaim()
    sql(wrongBatch.world, "UPDATE role_bindings SET batch_id = 'other-batch' WHERE role = 'sidekick'")
    const claim = wrongBatch.world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>(wrongBatch.sessionId), sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })
    expect(claim).toBeUndefined()
    expect(wrongBatch.world.store.listActivations(LEAD)[0]!.state).toBe('failed')
  })
})

describe('dispatch catch paths and confirmation branches', () => {
  it('logs refused resume, report and resume-delivery dispatches', async () => {
    let resumeFail = false
    const resumeWorld = mount({ point: 'updateEffect', fail: () => resumeFail })
    const resumeLead = actorAt(resumeWorld)
    const resumeFlow = await liveBatchWithLead(resumeWorld, resumeLead)
    resumeWorld.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    resumeWorld.coordinator.recordWithdrawnActivationEnd(LEAD, brandAs<'ActivationId'>(resumeFlow.activationId))
    resumeWorld.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const resumed = resumeWorld.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    resumeFail = true
    expect(resumeWorld.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>(resumed.delivery!.effectId))).toBeNull()
    expect(resumeWorld.warnings.some(message => message.includes('resume delivery dispatch was refused'))).toBe(true)
    let reportFail = false
    const reportWorld = mount({ point: 'updateEffect', fail: () => reportFail })
    const reportRun = await liveBatch(reportWorld)
    const sidekick = sidekickActorOf(reportWorld)
    const report = await handoff(reportWorld, sidekick, 'report', { kind: 'complete', message: 'done' })
    await reportWorld.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = reportWorld.coordinator.snapshot(LEAD).activations.at(-1)!
    await reportWorld.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const effect = reportWorld.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    reportFail = true
    expect(reportWorld.coordinator.markReportSentSync(effect.effectId)).toBeNull()
    expect(reportWorld.warnings.some(message => message.includes('report delivery dispatch was refused'))).toBe(true)
    void reportRun
  })

  it('confirms resume delivery only for the exact starting generation and committed handoff', async () => {
    const world = mount()
    const run = await liveBatch(world)
    expect(world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(run.activationId))).toMatchObject({ allowed: false })
    // A handoff that is no longer committed refuses.
    sql(world, "UPDATE handoffs SET phase = 'delivered' WHERE kind = 'delegate'")
    expect(world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>(run.activationId)).allowed).toBe(false)
  })
})

describe('plan and batch projection defensive edges', () => {
  it('projects a minimal batch without a plan for its Sidekick', async () => {
    const world = mount()
    const lead = actorAt(world)
    const acceptance = await handoff(world, lead, 'minimal', { kind: 'delegate', strategy: 'fresh', message: 'light work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
    const sidekick = sidekickActorOf(world)
    const read = world.coordinator.planGet({ actor: sidekick, input: {} })
    expect(read.plan).toBeNull()
    expect(read.batch).not.toBeNull()
  })

  it('refuses a batch over a qualified accepted task', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    const running = operation('lead-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('lead-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    const accept = operation('lead-pass', 'task-accept')
    world.coordinator.acceptLeadTask({ actor: lead, operationKey: accept.operationKey, payloadHash: accept.payloadHash, input: { taskId: 'L1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] } })
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch', batchInput({ planRevision: 1, taskIds: ['L1'] })))).toBe('INVALID_STATE')
  })

  it('records a Lead progress update with a batch attribution', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'plan', planInput())
    sql(world, "UPDATE role_bindings SET batch_id = 'b1' WHERE role = 'lead'")
    refreshProjection(world)
    const op = operation('lead-batch-progress', 'progress')
    const done = world.coordinator.taskProgress({ actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash, input: { taskId: 'T1', status: 'running' } })
    expect(done.batchId).toBe('b1')
  })

  it('refuses a delegation over an active batch once the Lead owns the domain again', async () => {
    const world = mount()
    const run = await liveBatch(world)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'again', { kind: 'delegate', strategy: 'fresh', message: 'x' }))).toBe('INVALID_STATE')
    void run
  })
})

describe('delegation batch consistency', () => {
  async function planned(): Promise<{ world: Mounted; lead: TrustedActor; batchId: string; planId: string }> {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    return { world, lead, batchId: batch.batchId, planId: plan.planId }
  }

  it('refuses a batch that already has a Session, has started or lost its snapshot', async () => {
    const assigned = await planned()
    sql(assigned.world, "UPDATE batches SET sidekick_session_id = 'sk-x' WHERE batch_id = ?", assigned.batchId)
    expect(await errorCodeOfAsync(() => handoff(assigned.world, assigned.lead, 'assigned', { kind: 'delegate', strategy: 'fresh', batchId: assigned.batchId, message: 'x' }))).toBe('INVALID_STATE')
    const started = await planned()
    sql(started.world, "UPDATE batches SET status = 'active' WHERE batch_id = ?", started.batchId)
    expect(await errorCodeOfAsync(() => handoff(started.world, started.lead, 'started', { kind: 'delegate', strategy: 'fresh', batchId: started.batchId, message: 'x' }))).toBe('INVALID_STATE')
    const noSnapshot = await planned()
    noSnapshot.world.database.prepare('DELETE FROM batch_tasks').run()
    expect(await errorCodeOfAsync(() => handoff(noSnapshot.world, noSnapshot.lead, 'no-snapshot', { kind: 'delegate', strategy: 'fresh', batchId: noSnapshot.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('refuses a batch whose assigned task no longer exists', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    world.database.prepare("DELETE FROM plan_tasks WHERE plan_task_id = 'T1'").run()
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'gone', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('records selected evidence and communication references on the delegation', async () => {
    const world = mount()
    const lead = actorAt(world)
    const evidence = seedEvidence(world, { evidenceId: 'ev-delegate' })
    const communication = await world.coordinator.communicate({ actor: lead, input: { content: 'fact' }, operationKey: brandAs<'OperationKey'>('op-fact') })
    const acceptance = await handoff(world, lead, 'refs', {
      kind: 'delegate', strategy: 'fresh', message: 'x', toolCallRefs: [evidence], communicationRefs: [communication.recordRef],
    })
    const handoffRecord = world.store.listHandoffs(LEAD)[0]!
    expect(handoffRecord.selectedEvidenceRefs).toEqual([evidence])
    expect(handoffRecord.communicationRefs).toEqual(['comm-1'])
    void acceptance
  })
})

describe('resume and report consistency edges', () => {
  it('refuses a resume whose Sidekick binding is missing', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'first', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'native' })
    sql(world, "UPDATE batches SET status = 'awaiting-decision' WHERE batch_id = ?", batch.batchId)
    sql(world, "UPDATE activation_intents SET state = 'delivered' WHERE activation_id = ?", String(first.activation!.activationId))
    sql(world, "DELETE FROM role_bindings WHERE role = 'sidekick'")
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('refuses a formal batch resume without a task snapshot', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'first', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'native' })
    sql(world, "UPDATE batches SET status = 'awaiting-decision' WHERE batch_id = ?", batch.batchId)
    sql(world, "UPDATE activation_intents SET state = 'delivered' WHERE activation_id = ?", String(first.activation!.activationId))
    world.database.prepare('DELETE FROM batch_tasks').run()
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('records communication and evidence references on a resume handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'first', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const delivered = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivered.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: LEAD, effectId: delivered.effectId, receipt: 'native' })
    const evidence = seedEvidence(world, { evidenceId: 'ev-resume' })
    const communication = await world.coordinator.communicate({ actor: actorAt(world), input: { content: 'resume fact' }, operationKey: brandAs<'OperationKey'>('op-resume') })
    const resume = await handoff(world, actorAt(world), 'return', {
      kind: 'return_to_batch', batchId: batch.batchId, message: 'x',
      toolCallRefs: [evidence], communicationRefs: [communication.recordRef],
    })
    const record = world.store.listHandoffs(LEAD).find(entry => String(entry.handoffId) === String(resume.handoffId))!
    expect(record.selectedEvidenceRefs).toEqual([evidence])
    expect(record.communicationRefs).toEqual([String(world.store.listCommunications(LEAD).at(-1)!.recordId)])
  })

  it('refuses a Sidekick report after the binding, batch or activation is gone', async () => {
    const noBatch = await liveForReport()
    sql(noBatch.world, "UPDATE role_bindings SET batch_id = NULL WHERE role = 'sidekick'")
    expect(await errorCodeOfAsync(() => handoff(noBatch.world, sidekickActorOf(noBatch.world), 'report', { kind: 'complete', message: 'x' }))).toBe('INVALID_STATE')
    const noStatus = await liveForReport()
    sql(noStatus.world, "UPDATE batches SET status = 'awaiting-review'")
    expect(await errorCodeOfAsync(() => handoff(noStatus.world, sidekickActorOf(noStatus.world), 'report', { kind: 'complete', message: 'x' }))).toBe('INVALID_STATE')
    const noActivation = await liveForReport()
    sql(noActivation.world, "UPDATE role_bindings SET activation_id = NULL WHERE role = 'sidekick'")
    expect(await errorCodeOfAsync(() => handoff(noActivation.world, sidekickActorOf(noActivation.world), 'report', { kind: 'complete', message: 'x' }))).toBe('INVALID_STATE')
  })

  async function liveForReport(): Promise<{ world: Mounted; run: LiveRun }> {
    const world = mount()
    const run = await liveBatch(world)
    return { world, run }
  }
})

describe('report continuation and evidence', () => {
  it('records continuation evidence references and report evidence references', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const evidence = seedEvidence(world, { evidenceId: 'ev-report' })
    const acceptance = await handoff(world, sidekick, 'report', {
      kind: 'complete', message: 'done',
      toolCallRefs: [evidence],
      continuation: { prompt: 'next steps', evidenceRefs: [evidence] },
    })
    const record = world.store.listHandoffs(LEAD).find(entry => String(entry.handoffId) === String(acceptance.handoffId))!
    expect(record.selectedEvidenceRefs).toEqual([evidence])
    const continuation = world.store.listContinuations(LEAD)[0]!
    expect(continuation.evidenceRefs).toEqual([evidence])
    void run
  })
})

describe('settlement and dispatch extreme edges', () => {
  it('refuses settlement when the report effect is missing or already sent', async () => {
    const world = mount()
    const _run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })

    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: activation.activationId, receipt: 'report-started' })
    world.database.prepare("DELETE FROM effects WHERE effect_type = 'deliver-completion'").run()
    expect(await errorCodeOfAsync(() => world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' }))).toBe('INVALID_STATE')
  })

  it('refuses a report dispatch with no journaled effect and an uncommitted handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    const run = await liveBatchWithLead(world, lead)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    const effect = world.store.listEffects(LEAD).find(entry => entry.effectType === 'deliver-completion')!
    sql(world, "UPDATE effects SET handoff_id = NULL WHERE effect_id = ?", effect.effectId)
    expect(world.coordinator.markReportSentSync(effect.effectId)).toBeNull()
    void run
  })
})

async function liveBatchWithLead(world: Mounted, lead: TrustedActor): Promise<LiveRun> {
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan-lead', planInput())
  const batch = batchDefine(world, lead, 'batch-lead', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate-lead', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

describe('context snapshot integrity', () => {
  async function startingRun(): Promise<{ world: Mounted; activationId: string }> {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    return { world, activationId: String(acceptance.activation!.activationId) }
  }

  it('refuses a start whose context snapshot row vanished', async () => {
    const { world, activationId } = await startingRun()
    world.database.prepare('DELETE FROM activation_contexts').run()
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>(activationId))).toBeNull()
    expect(world.warnings.some(message => message.includes('start dispatch was refused'))).toBe(true)
  })

  it('refuses a start whose context material changed after the freeze', async () => {
    const { world, activationId } = await startingRun()
    sql(world, 'UPDATE activation_contexts SET content_hash = \'changed\'')
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>(activationId))).toBeNull()
  })

  it('rebuilds a context plan with a null snapshot and refuses an unknown one', async () => {
    const a = await startingRun()
    sql(a.world, 'UPDATE activation_intents SET context_snapshot_id = NULL WHERE activation_id = ?', a.activationId)
    const plan = await a.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(a.activationId) })
    expect(plan?.context).toEqual({ contextId: '', contentHash: '', sections: [] })
    const b = await startingRun()
    sql(b.world, 'UPDATE activation_intents SET context_snapshot_id = \'missing\' WHERE activation_id = ?', b.activationId)
    expect(await b.world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(b.activationId) })).toBeNull()
  })

  it('refuses a recovered start whose context hash no longer matches', async () => {
    const { world, activationId } = await startingRun()
    sql(world, 'UPDATE activation_contexts SET content_hash = \'changed\'')
    expect(await world.coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>(activationId) })).toBeNull()
  })
})

describe('batch acceptance evidence and legacy shapes', () => {
  async function reviewable(): Promise<{ world: Mounted; run: LiveRun }> {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const running = operation('running', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const implemented = operation('implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    return { world, run }
  }

  it('refuses a failure conclusion citing a still-pending evidence outcome', async () => {
    const { world, run } = await reviewable()
    const pending = seedEvidence(world, { evidenceId: 'ev-pending', resultStatus: 'pending', userTaskId: brandAs<'UserTaskId'>(String(world.store.listUserTasks(LEAD)[0]!.userTaskId)) })
    const op = operation('accept-pending-evidence', 'accept')
    expect(errorCodeOf(() => world.coordinator.acceptBatch({
      actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'fail', evidenceRefs: [pending], explanation: 'x' }] },
    }))).toBe('EVIDENCE_UNAVAILABLE')
  })

  it('refuses an accepted task whose proof no longer qualifies in a pass', async () => {
    const { world, run } = await reviewable()
    sql(world, "UPDATE plan_tasks SET status = 'accepted' WHERE plan_task_id = 'T1'")
    const op = operation('accept-unqualified', 'accept')
    expect(errorCodeOf(() => world.coordinator.acceptBatch({
      actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
  })

  it('skips a plan refresh for a paused plan', async () => {
    const { world, run } = await reviewable()
    sql(world, "UPDATE plans SET status = 'paused'")
    const accepted = world.coordinator.acceptBatch({
      actor: actorAt(world),
      operationKey: operation('accept-paused', 'accept').operationKey,
      payloadHash: operation('accept-paused', 'accept').payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    })
    expect(accepted.status).toBe('accepted')
    expect(world.store.listPlans(LEAD)[0]!.status).toBe('paused')
  })

  it('reports an unverified criterion on a replayed batch conclusion', async () => {
    const { world, run } = await reviewable()
    const op = operation('accept-unverified', 'accept')
    const first = world.coordinator.acceptBatch({
      actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'unverified', explanation: 'not proven' }] },
    })
    expect(first.unverifiedCriteria).toEqual(['B1'])
    const replay = world.coordinator.acceptBatch({
      actor: actorAt(world), operationKey: op.operationKey, payloadHash: op.payloadHash,
      input: { batchId: run.batchId, expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'unverified', explanation: 'not proven' }] },
    })
    expect(replay.unverifiedCriteria).toEqual(['B1'])
  })
})

describe('control failure paths', () => {
  it('rethrows a steering persistence failure and logs it', () => {
    let fail = false
    const world = mount({ point: 'updateCollaboration', fail: () => fail })
    const lead = actorAt(world)
    openTask(world, lead)
    sql(world, "UPDATE collaborations SET phase = 'sidekick-active'")
    fail = true
    expect(() => world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'x' })).toThrow(/injected transaction failure/u)
    expect(world.errors.some(message => message.includes('steering correction could not be recorded'))).toBe(true)
  })

  it('logs a failed convergence settle and a failed checkpoint', async () => {
    const settle = mount({ point: 'updateCollaboration', fail: () => true })
    const settleLead = actorAt(settle)
    sql(settle, "UPDATE collaborations SET convergence = 'cancel-requested'")
    settle.coordinator.markConverged(settleLead.sessionId)
    expect(settle.errors.some(message => message.includes('settled control action'))).toBe(true)
    let checkpointFail = false
    const checkpoint = mount({ point: 'updateActivation', fail: () => checkpointFail })
    const checkpointLead = actorAt(checkpoint)
    await liveBatchWithLead(checkpoint, checkpointLead)
    sql(checkpoint, "UPDATE activation_intents SET state = 'uncertain', epoch = 0")
    const activationId = String(checkpoint.store.listActivations(LEAD)[0]!.activationId)
    checkpointFail = true
    expect(checkpoint.coordinator.recordWithdrawnActivationEnd(checkpointLead.leadSessionId, brandAs<'ActivationId'>(activationId))).toBe(false)
    expect(checkpoint.errors.some(message => message.includes('could not be checkpointed'))).toBe(true)
  })

  it('refuses a Resume on a stopped or unpaused domain and on an effective withdrawn activation', async () => {
    const world = mount()
    const lead = actorAt(world)
    const stopped = world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(stopped.persisted).toBe(true)
    expect(world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')).toMatchObject({ resumed: false, stopped: true })
    const active = mount()
    actorAt(active)
    expect(active.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume').reason).toContain('not paused')
    const effective = mount()
    const effectiveLead = actorAt(effective)
    await liveBatchWithLead(effective, effectiveLead)
    setCollaboration(effective, { pauseRequested: true, convergence: 'settled', phase: 'paused', ownerSessionId: null })
    refreshProjection(effective)
    expect(effective.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume').reason).toContain('still effective')
    void lead
  })

  it('withdraws a prepared handoff and revokes a valid continuation on Stop', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'first', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', {
      kind: 'complete', message: 'done', continuation: { prompt: 'next steps' },
    })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    expect(world.store.listContinuations(LEAD)[0]!.state).toBe('valid')
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.store.listContinuations(LEAD)[0]!.state).toBe('revoked')
  })
})

describe('recovery case facts', () => {
  it('records uncertain approvals and supersedes a stale open occurrence', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'uncertain-approval', nativeRequestId: 'n-uncertain', state: 'uncertain' }))
    const opened = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['checked'])
    expect(opened).not.toBeNull()
    // A second case with different unresolved facts supersedes the first.
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD, caseId: 'stale-case', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
      reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ effects: ['effect-x'], activations: [] }),
      state: 'awaiting-user', confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
    }))
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'other-approval', nativeRequestId: 'n-other', state: 'uncertain' }))
    world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['again'])
    const cases = world.store.listRecoveryCases(LEAD)
    expect(cases.some(entry => entry.caseId === 'stale-case')).toBe(true)
    expect(cases.filter(entry => entry.state === 'awaiting-user').length).toBeGreaterThan(0)
  })

  it('logs a recovery case write failure instead of throwing', () => {
    const world = mount({ point: 'insertRecoveryCase', fail: () => true })
    const lead = actorAt(world)
    expect(world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', [])).toBeNull()
    expect(world.errors.some(message => message.includes('recovery case could not be recorded'))).toBe(true)
  })

  it('refuses a confirmation for a superseded case and a newer case version', () => {
    const world = mount()
    const lead = actorAt(world)
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD, caseId: 'closed-case', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
      reasonCode: 'startup-recovery', summaryJson: '{}', state: 'confirmed', confirmationCommandId: null, confirmationNote: null,
      createdAt: 'now', updatedAt: 'now',
    }))
    expect(world.coordinator.confirmRecovery({
      actor: lead, caseId: 'closed-case', expectedStateVersion: world.coordinator.collaborationOf(LEAD)!.stateVersion,
      command: control('recover-closed'), note: 'x',
    }).confirmed).toBe(false)
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD, caseId: 'newer-case', stateVersion: 99, phase: 'uncertain', convergence: 'uncertain',
      reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ effects: [], activations: [] }), state: 'open',
      confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
    }))
    expect(world.coordinator.confirmRecovery({
      actor: lead, caseId: 'newer-case', expectedStateVersion: world.coordinator.collaborationOf(LEAD)!.stateVersion,
      command: control('recover-newer'), note: 'x',
    }).confirmed).toBe(false)
  })
})

describe('query filters and budgets', () => {
  it('applies every communication filter and refuses an oversized response', async () => {
    const world = mount()
    const lead = actorAt(world)
    for (let index = 0; index < 5; index += 1) {
      await world.coordinator.communicate({ actor: lead, input: { content: 'z'.repeat(15_000), tags: ['t' + String(index)] }, operationKey: brandAs<'OperationKey'>('big-' + String(index)) })
    }
    const filtered = await world.coordinator.searchCommunications(lead, { userTaskId: 'none', sourceRole: 'lead' })
    expect(filtered.records).toEqual([])
    const refs = world.store.listCommunications(LEAD).map(record => mintRef(referenceScopeOf('lead'), String(record.recordId)))
    expect(await errorCodeOfAsync(() => world.coordinator.queryCommunications(lead, refs))).toBe('EVIDENCE_BUDGET_EXCEEDED')
  })

  it('refuses a continuation query for a missing scoped, unscoped or revoked reference', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(lead, mintRef(referenceScopeOf('lead'), 'missing')))).toBe('EVIDENCE_UNAVAILABLE')
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(lead, 'unscoped'))).toBe('NOT_AUTHORIZED')
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done', continuation: { prompt: 'next' } })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const continuation = world.store.listContinuations(LEAD)[0]!
    sql(world, "UPDATE continuations SET state = 'revoked' WHERE continuation_id = ?", String(continuation.continuationId))
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(actorAt(world), mintRef(referenceScopeOf('lead'), String(continuation.continuationId))))).toBe('NOT_AUTHORIZED')
    void run
  })

  it('records a tool call from an unbound Session with unknown attribution', async () => {
    const world = mount()
    actorAt(world)
    await world.coordinator.recordToolOccurrence({
      leadSessionId: LEAD,
      phase: 'call',
      occurrence: {
        nativeSessionId: 'ghost', nativeCallId: 'call-ghost', rootCallId: null, parentCallId: null, subCallId: null,
        callEventSeq: 1, resultEventSeq: null, occurrenceSeq: 1, toolName: 'fixture', category: 'work',
        argumentsJson: '{}', resultJson: null, errorText: null, resultStatus: 'pending', completeness: 'full',
        contentHash: null, bytes: 2, preview: '',
      },
    })
    expect(world.store.listToolEvidence(LEAD)[0]!.originKnown).toBe(false)
  })
})

describe('global acceptance residual edges', () => {
  it('refuses a missing active task record, a cancelled task and open unplanned batches', async () => {
    const missing = mount()
    const missingLead = actorAt(missing)
    sql(missing, "UPDATE collaborations SET active_user_task_id = 'ghost-task'")
    refreshProjection(missing)
    expect(errorCodeOf(() => missing.coordinator.globalAccept({
      actor: actorAt(missing), operationKey: operation('g1', 'global').operationKey, payloadHash: operation('g1', 'global').payloadHash,
      input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    const cancelled = mount()
    const cancelledLead = actorAt(cancelled)
    openTask(cancelled, cancelledLead)
    sql(cancelled, "UPDATE user_tasks SET status = 'cancelled'")
    expect(errorCodeOf(() => cancelled.coordinator.globalAccept({
      actor: cancelledLead, operationKey: operation('g2', 'global').operationKey, payloadHash: operation('g2', 'global').payloadHash,
      input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    const unplanned = mount()
    const unplannedLead = actorAt(unplanned)
    openTask(unplanned, unplannedLead)
    await handoff(unplanned, unplannedLead, 'minimal', { kind: 'delegate', strategy: 'fresh', message: 'x' })
    expect(errorCodeOf(() => unplanned.coordinator.globalAccept({
      actor: actorAt(unplanned), operationKey: operation('g3', 'global').operationKey, payloadHash: operation('g3', 'global').payloadHash,
      input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    void missingLead
  })

  it('reports a generic unfinished task and a failed conclusion of an active plan', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    // Close the batch so the plan has no open batch but the task stays pending.
    sql(world, "UPDATE batches SET status = 'accepted'")
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: actorAt(world), operationKey: operation('g4', 'global').operationKey, payloadHash: operation('g4', 'global').payloadHash,
      input: { planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
    // A failed conclusion of an active plan moves it to review.
    sql(world, "UPDATE plans SET status = 'active'")
    world.database.prepare('DELETE FROM plan_tasks').run()
    const failed = world.coordinator.globalAccept({
      actor: actorAt(world), operationKey: operation('g5', 'global').operationKey, payloadHash: operation('g5', 'global').payloadHash,
      input: { planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }] },
    })
    expect(failed.verdict).toBe('fail')
    expect(world.store.listPlans(LEAD)[0]!.status).toBe('awaiting-global-review')
  })

  it('refuses an empty or duplicate Lead task submission in a global acceptance', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput({
      tasks: [
        { taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] },
      ],
    }))
    const running = operation('dup-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('dup-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    void plan
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: lead, operationKey: operation('g6', 'global').operationKey, payloadHash: operation('g6', 'global').payloadHash,
      input: { planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }], taskAcceptances: [{ taskId: '  ', verdict: 'pass', criteriaResults: [] }] },
    }))).toBe('INVALID_ARGUMENT')
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: lead, operationKey: operation('g7', 'global').operationKey, payloadHash: operation('g7', 'global').payloadHash,
      input: {
        planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }],
        taskAcceptances: [{ taskId: 'L1', verdict: 'pass', criteriaResults: [] }, { taskId: 'L1', verdict: 'pass', criteriaResults: [] }],
      },
    }))).toBe('INVALID_ARGUMENT')
  })

  it('reports a replayed failed task acceptance with its failed criterion', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    const running = operation('l1-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('l1-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    const op = operation('l1-fail', 'task-accept')
    const input = { taskId: 'L1', planRevision: 1, verdict: 'fail' as const, criteriaResults: [{ criterionId: 'CG', result: 'fail' as const, explanation: 'x' }] }
    world.coordinator.acceptLeadTask({ actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
    const replay = world.coordinator.acceptLeadTask({ actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
    expect(replay.failedCriteria).toEqual(['CG'])
  })
})

describe('Lead task evidence residual', () => {
  it('refuses missing, control and unproven evidence for a Lead task pass', () => {
    const world = mount()
    const lead = actorAt(world)
    const userTask = brandAs<'UserTaskId'>(openTask(world, lead))
    planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: true }] }],
    }))
    const running = operation('ev-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('ev-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    const cases: Array<[string, string, string]> = [
      ['missing', mintRef(referenceScopeOf('lead'), 'ev-none'), 'EVIDENCE_UNAVAILABLE'],
      ['control', seedEvidence(world, { evidenceId: 'ev-control', category: 'control' }), 'INVALID_ARGUMENT'],
      ['unproven', seedEvidence(world, { evidenceId: 'ev-unproven', originKnown: false }), 'EVIDENCE_UNAVAILABLE'],
      ['failed', seedEvidence(world, { evidenceId: 'ev-failed', resultStatus: 'error', userTaskId: userTask }), 'EVIDENCE_UNAVAILABLE'],
      ['pruned', seedEvidence(world, { evidenceId: 'ev-pruned', completeness: 'pruned', userTaskId: userTask }), 'EVIDENCE_UNAVAILABLE'],
      ['stale-generation', seedEvidence(world, { evidenceId: 'ev-old', observedPlanRevision: 0, userTaskId: userTask }), 'EVIDENCE_UNAVAILABLE'],
    ]
    for (const [seed, ref, code] of cases) {
      const op = operation('lead-evidence-' + seed, 'task-accept')
      expect([seed, errorCodeOf(() => world.coordinator.acceptLeadTask({
        actor: lead, operationKey: op.operationKey, payloadHash: op.payloadHash,
        input: { taskId: 'L1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', evidenceRefs: [ref], explanation: 'x' }] },
      }))]).toEqual([seed, code])
    }
  })
})

describe('acceptance evidence streaming branches', () => {
  it('refuses a failure conclusion citing a pending global evidence reference', async () => {
    const world = mount()
    const lead = actorAt(world)
    const userTask = brandAs<'UserTaskId'>(openTask(world, lead))
    const pending = seedEvidence(world, { evidenceId: 'ev-global-pending', resultStatus: 'pending', userTaskId: userTask })
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: lead, operationKey: operation('g-pending', 'global').operationKey, payloadHash: operation('g-pending', 'global').payloadHash,
      input: { verdict: 'fail', criteriaResults: [{ criterionId: 'delivery', result: 'fail', evidenceRefs: [pending], explanation: 'x' }] },
    }))).toBe('EVIDENCE_UNAVAILABLE')
  })
})

describe('legacy qualification guards', () => {
  it('never qualifies a legacy accepted Lead task without a generation', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [] }],
    }))
    sql(world, "UPDATE plan_tasks SET status = 'accepted', content_revision = NULL WHERE plan_id = ?", plan.planId)
    expect(world.coordinator.qualifiedPlanTasks(LEAD, plan.planId)[0]!.status).toBe('pending')
  })
})
