/**
 * M8-E coordinator final residual branches.
 *
 * @module tests/unit/m8e-coordinator-final.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type ApprovalRequestMetadata,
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
import type { ApprovalDecisionOutcome, ControlCommandRequest, HandoffAcceptance, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, type FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-final-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const store = options.point === undefined ? base : new FaultyStore(base, options.point, options.fail ?? (() => true))
  const errors: string[] = []
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: 'fusion-sidekick',
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
    logger: { warn: () => {}, info: () => {}, error: message => { errors.push(message) } },
  })
  const result = { dir, database, store, coordinator, errors }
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
    objective: 'deliver the increment',
    constraints: [],
    criteria: [{ criterionId: 'CG', description: 'delivered', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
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
    objective: 'work the batch',
    constraints: [],
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }],
    reason: 'first batch',
    ...overrides,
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

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> = {}): ApprovalRequestMetadata {
  return {
    leadSessionId: LEAD, approvalId: 'approval', nativeRequestId: 'native', requestSeq: 1, nativeApprovalId: 'native-approval',
    activationId: null, toolName: 'shell', callId: 'call', nativeTurn: 'turn', sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    role: 'sidekick', userTaskId: null, batchId: null, epoch: 1, operationFingerprint: 'fp', operationSummary: 'run',
    state: 'pending', title: 'Approve', summary: 'because', createdAt: '2026-01-01T00:00:00.000Z',
    stateUpdatedAt: '2026-01-01T00:00:00.000Z', decisionCommandId: null, decidedAt: null, ...overrides,
  }
}

describe('approval decision association matrix', () => {
  interface Decision {
    readonly world: Mounted
    readonly actor: TrustedActor
    readonly approvalId: string
    readonly nativeRequestId: string
    readonly token: string
    readonly epoch: number
  }

  async function decisionScenario(): Promise<Decision> {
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
    return { world, actor: actorAt(world), approvalId: record.approvalId, nativeRequestId: record.nativeRequestId!, token, epoch }
  }

  function decide(scenario: Decision): ApprovalDecisionOutcome {
    const current = scenario.world.store.listApprovals(LEAD).find(entry => entry.approvalId === scenario.approvalId)!
    return scenario.world.coordinator.beginApprovalDecision({
      actor: actorAt(scenario.world),
      approvalId: scenario.approvalId,
      observationToken: scenario.world.coordinator.observationTokenOf(current) ?? scenario.token,
      nativeRequestId: scenario.nativeRequestId,
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: scenario.epoch,
      command: control('decision-' + scenario.approvalId),
    })
  }

  it('refuses a stopped domain, an incomplete association and a non-live Sidekick', async () => {
    const stopped = await decisionScenario()
    setCollaboration(stopped.world, { stopRequested: true })
    refreshProjection(stopped.world)
    expect(decide(stopped).settle).toBe(false)
    const incomplete = await decisionScenario()
    sql(incomplete.world, 'UPDATE approvals SET activation_id = NULL')
    expect(decide(incomplete).settle).toBe(false)
    const notLive = await decisionScenario()
    sql(notLive.world, "UPDATE role_bindings SET lifecycle = 'retained' WHERE role = 'sidekick'")
    refreshProjection(notLive.world)
    expect(decide(notLive).settle).toBe(false)
  })

  it('refuses a mismatched activation, a closed batch and an inactive task', async () => {
    const activation = await decisionScenario()
    sql(activation.world, 'UPDATE role_bindings SET activation_id = \'other\' WHERE role = \'sidekick\'')
    refreshProjection(activation.world)
    expect(decide(activation).settle).toBe(false)
    const batch = await decisionScenario()
    sql(batch.world, "UPDATE batches SET status = 'accepted'")
    refreshProjection(batch.world)
    expect(decide(batch).settle).toBe(false)
    const task = await decisionScenario()
    sql(task.world, "UPDATE user_tasks SET status = 'accepted'")
    refreshProjection(task.world)
    expect(decide(task).settle).toBe(false)
    const phase = await decisionScenario()
    setCollaboration(phase.world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(phase.world)
    expect(decide(phase).settle).toBe(false)
  })
})

describe('handoff commit consistency', () => {
  async function preparedDelegation(): Promise<{ world: Mounted; lead: TrustedActor; handoffId: string; activationId: string }> {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    return { world, lead, handoffId: String(acceptance.handoffId), activationId: String(acceptance.activation!.activationId) }
  }

  it('refuses a delegation whose activation row vanished', async () => {
    const prepared = await preparedDelegation()
    sql(prepared.world, 'DELETE FROM activation_intents')
    expect(await errorCodeOfAsync(() => prepared.world.coordinator.resolveBoundary({
      leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>(prepared.handoffId), success: true, reason: null,
    }))).toBe('INVALID_STATE')
  })

  it('commits a delegation even when an assigned plan task row vanished', async () => {
    const prepared = await preparedDelegation()
    prepared.world.database.prepare('DELETE FROM plan_tasks').run()
    const outcome = await prepared.world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>(prepared.handoffId), success: true, reason: null })
    expect(outcome.kind).toBe('start-activation')
  })

  async function resumeReady(): Promise<{ world: Mounted; handoffId: string; batchId: string; lead: TrustedActor }> {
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
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'continue' })
    return { world, handoffId: String(resume.handoffId), batchId: batch.batchId, lead }
  }

  it('refuses a resume commit whose activation or batch row vanished', async () => {
    const activation = await resumeReady()
    sql(activation.world, 'DELETE FROM activation_intents WHERE handoff_id = ?', activation.handoffId)
    expect(await errorCodeOfAsync(() => activation.world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>(activation.handoffId), success: true, reason: null }))).toBe('INVALID_STATE')
    const missingBatch = await resumeReady()
    sql(missingBatch.world, "UPDATE handoffs SET batch_id = NULL WHERE handoff_id = ?", missingBatch.handoffId)
    expect(await errorCodeOfAsync(() => missingBatch.world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>(missingBatch.handoffId), success: true, reason: null }))).toBe('INVALID_STATE')
    const ghostBatch = await resumeReady()
    sql(ghostBatch.world, "UPDATE handoffs SET batch_id = 'ghost-batch' WHERE handoff_id = ?", ghostBatch.handoffId)
    expect(await errorCodeOfAsync(() => ghostBatch.world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>(ghostBatch.handoffId), success: true, reason: null }))).toBe('INVALID_STATE')
  })

  it('refuses a report commit with a foreign kind or a vanished batch', async () => {
    const kind = mount()
    const kindRun = await liveBatch(kind)
    const kindSidekick = sidekickActorOf(kind)
    const kindReport = await handoff(kind, kindSidekick, 'report', { kind: 'complete', message: 'done' })
    sql(kind, "UPDATE handoffs SET kind = 'forced' WHERE handoff_id = ?", String(kindReport.handoffId))
    expect(await errorCodeOfAsync(() => kind.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: kindReport.handoffId, success: true, reason: null }))).toBe('INVALID_STATE')
    const batch = mount()
    const batchRun = await liveBatch(batch)
    const batchSidekick = sidekickActorOf(batch)
    const batchReport = await handoff(batch, batchSidekick, 'report', { kind: 'complete', message: 'done' })
    sql(batch, "UPDATE handoffs SET batch_id = 'ghost-batch' WHERE handoff_id = ?", String(batchReport.handoffId))
    expect(await errorCodeOfAsync(() => batch.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: batchReport.handoffId, success: true, reason: null }))).toBe('INVALID_STATE')
    void kindRun
    void batchRun
  })
})

describe('plan projection and control edges', () => {
  it('filters the plan tasks a Sidekick was assigned', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput({
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'two', description: 'two', assignee: 'sidekick', dependsOn: [], criteria: [] },
      ],
    }))
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision, taskIds: ['T1'] }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
    const read = world.coordinator.planGet({ actor: sidekickActorOf(world), input: {} })
    expect(read.plan?.tasks.map(task => task.taskId)).toEqual(['T1'])
  })

  it('reports already stopped and already paused control outcomes without a write', () => {
    const world = mount()
    actorAt(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'again')).toMatchObject({ persisted: true, alreadyStopped: true })
    const paused = mount()
    actorAt(paused)
    paused.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    expect(paused.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'again')).toMatchObject({ persisted: true, alreadyPaused: true })
  })

  it('refuses Resume admission on a stopped domain and on a failing store', () => {
    const stopped = mount()
    actorAt(stopped)
    stopped.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(stopped.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(false)
    let fail = false
    const failing = mount({ point: 'collaboration', fail: () => fail })
    actorAt(failing)
    fail = true
    expect(failing.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(false)
  })

  it('returns no steering for a vanished domain', () => {
    const world = mount()
    const lead = actorAt(world)
    world.database.prepare('DELETE FROM collaborations').run()
    expect(world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'x' })).toBeNull()
    world.coordinator.markConverged(lead.sessionId)
  })

  it('keeps the convergence intentional while a withdrawn activation is still effective', () => {
    const world = mount()
    actorAt(world)
    sql(world, "UPDATE collaborations SET convergence = 'cancel-requested', phase = 'sidekick-active'")
    const run = awaitLiveActivation(world)
    void run
  })
})

async function awaitLiveActivation(world: Mounted): Promise<void> {
  sql(world, "UPDATE collaborations SET convergence = 'cancel-requested', phase = 'sidekick-active'")
  const record = world.store.getCollaboration(LEAD)!
  world.store.transaction(LEAD, tx => tx.insertActivation({
    leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act-effective'), nativeSessionId: brandAs<'NativeSessionId'>('sk-effective'),
    sourceSessionId: brandAs<'NativeSessionId'>('lead'), role: 'sidekick', strategy: 'fresh', route: { provider: 'mock', model: 'm' },
    continuationId: null, userTaskId: null, batchId: null, handoffId: null, epoch: record.epoch, contextSnapshotId: null,
    state: 'started', createdAt: 'now', updatedAt: 'now',
  }))
  world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
  expect(world.store.getCollaboration(LEAD)!.convergence).toBe('cancel-requested')
}

describe('withdrawal of prepared handoffs', () => {
  it('rejects a prepared handoff and revokes its continuation on Stop', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'first', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done', continuation: { prompt: 'next' } })
    // The prepared report carries an activation and a continuation; Stop must close both.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    const handoffRecord = world.store.listHandoffs(LEAD).find(entry => String(entry.handoffId) === String(report.handoffId))!
    expect(handoffRecord.phase).toBe('rejected')
    expect(world.store.listContinuations(LEAD)[0]!.state).toBe('revoked')
    expect(world.store.listActivations(LEAD).find(entry => String(entry.activationId) === String(first.activation!.activationId))!.state).toBe('cancelled')
  })
})

describe('recovery case lifecycle branches', () => {
  it('supersedes a stale open occurrence with different unresolved facts', () => {
    const world = mount()
    const lead = actorAt(world)
    world.store.transaction(LEAD, tx => {
      for (const [caseId, effect] of [['stale-a', 'effect-a'], ['stale-b', 'effect-b']] as const) {
        tx.insertRecoveryCase({
          leadSessionId: LEAD, caseId, stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
          reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ occurrence: { effects: [effect], activations: [] } }),
          state: 'awaiting-user', confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
        })
      }
    })
    const opened = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['checked'])
    expect(opened).not.toBeNull()
    const cases = world.store.listRecoveryCases(LEAD)
    expect(cases.find(entry => entry.caseId === 'stale-a')!.state).toBe('superseded')
    expect(cases.find(entry => entry.caseId === 'stale-b')!.state).toBe('superseded')
  })

  it('refuses a confirmation of a superseded case and mismatching facts', () => {
    const world = mount()
    const lead = actorAt(world)
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD, caseId: 'superseded-case', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
      reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ effects: [], activations: [] }), state: 'superseded',
      confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
    }))
    expect(world.coordinator.confirmRecovery({
      actor: lead, caseId: 'superseded-case', expectedStateVersion: world.coordinator.collaborationOf(LEAD)!.stateVersion,
      command: control('recover-superseded'), note: 'x',
    }).confirmed).toBe(false)
    // A case whose facts do not match the current unresolved set never authorizes it.
    world.store.transaction(LEAD, tx => tx.insertEffect({
      leadSessionId: LEAD, effectId: brandAs<'EffectId'>('effect-unknown'), operationKey: brandAs<'OperationKey'>('effect-op'),
      handoffId: null, activationId: null, effectType: 'start-activation', targetSessionId: brandAs<'NativeSessionId'>('x'),
      expectedEpoch: 1, payloadHash: 'h', payloadText: null, state: 'uncertain', nativeReceipt: null, failureReason: null,
      createdAt: 'now', updatedAt: 'now',
    }))
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD, caseId: 'mismatch-case', stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
      reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ occurrence: { effects: ['other-effect'], activations: [] } }), state: 'awaiting-user',
      confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
    }))
    expect(world.coordinator.confirmRecovery({
      actor: lead, caseId: 'mismatch-case', expectedStateVersion: world.coordinator.collaborationOf(LEAD)!.stateVersion,
      command: control('recover-mismatch'), note: 'x',
    }).confirmed).toBe(false)
  })

  it('logs a failed uncertain convergence write', () => {
    const world = mount({ point: 'updateCollaboration', fail: () => true })
    actorAt(world)
    world.coordinator.markConvergenceUncertain(brandAs<'NativeSessionId'>('lead'), 'x')
    expect(world.errors.some(message => message.includes('uncertain control outcome'))).toBe(true)
  })
})

describe('acceptance global and repair edges', () => {
  it('refuses global acceptance while an unplanned batch is still open', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const acceptance = await handoff(world, lead, 'minimal', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: actorAt(world),
      operationKey: operation('global-open', 'global').operationKey,
      payloadHash: operation('global-open', 'global').payloadHash,
      input: { verdict: 'pass', criteriaResults: [{ criterionId: 'delivery', result: 'pass', explanation: 'x' }] },
    }))).toBe('INVALID_STATE')
  })

  it('refuses a duplicate Lead task acceptance in one global call', () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    planSet(world, lead, 'plan', planInput({
      tasks: [{ taskId: 'L1', title: 'lead', description: 'lead', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
    }))
    const running = operation('dup2-running', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: running.operationKey, payloadHash: running.payloadHash, input: { taskId: 'L1', status: 'running' } })
    const implemented = operation('dup2-implemented', 'progress')
    world.coordinator.taskProgress({ actor: lead, operationKey: implemented.operationKey, payloadHash: implemented.payloadHash, input: { taskId: 'L1', status: 'implemented' } })
    expect(errorCodeOf(() => world.coordinator.globalAccept({
      actor: lead,
      operationKey: operation('global-dup', 'global').operationKey,
      payloadHash: operation('global-dup', 'global').payloadHash,
      input: {
        planRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'CG', result: 'fail', explanation: 'x' }],
        taskAcceptances: [
          { taskId: 'L1', verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] },
          { taskId: 'L1', verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'done' }] },
        ],
      },
    }))).toBe('INVALID_ARGUMENT')
  })
})

describe('fitPage budget trimming', () => {
  it('trims a page when the next record would exceed the response budget', async () => {
    const world = mount()
    const lead = actorAt(world)
    seedEvidence(world, { evidenceId: 'ev-small', occurrenceSeq: 1, bytes: 10_000 })
    seedEvidence(world, { evidenceId: 'ev-large', occurrenceSeq: 2, bytes: 60_000 })
    const page = await world.coordinator.searchToolCalls(lead, {})
    expect(page.hits).toHaveLength(1)
    expect(page.nextCursor).not.toBeNull()
  })
})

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
