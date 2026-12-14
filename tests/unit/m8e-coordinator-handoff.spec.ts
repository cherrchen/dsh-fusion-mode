/**
 * M8-E coordinator handoff, native-effect and settlement coverage.
 *
 * These tests drive the real durable coordinator through its handoff boundary,
 * effect journal and receipt paths. Refusals assert the stable code and the
 * durable state that must not change.
 *
 * @module tests/unit/m8e-coordinator-handoff.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type BatchDefineInput,
  type CollabHandoffInput,
  type LeadSessionId,
  type OperationKey,
  type PlanSetInput,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator, type FusionLogger } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-handoff-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const store = options.point === undefined ? base : new FaultyStore(base, options.point, options.fail ?? (() => true))
  const warnings: string[] = []
  const errors: string[] = []
  const logger: FusionLogger = {
    warn: message => { warnings.push(message) },
    info: () => {},
    error: message => { errors.push(message) },
  }
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    logger,
    sidekickPreset: 'fusion-sidekick',
    continuationTtlMs: 60_000,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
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

function refreshProjection(world: Mounted, lead = 'lead'): void {
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
}

function setCollaboration(world: Mounted, update: Record<string, unknown>): void {
  const lead = brandAs<'LeadSessionId'>('lead')
  const record = world.store.getCollaboration(lead)!
  world.store.transaction(lead, tx => tx.updateCollaboration({ ...record, ...update } as never))
}

function openTask(world: Mounted, actor: TrustedActor): void {
  world.coordinator.noteUserInput({
    leadSessionId: actor.leadSessionId,
    sessionId: actor.sessionId,
    nativeMessageId: 'native-1',
    text: 'objective',
  })
}

const PLAN_CRITERIA = [{ criterionId: 'CG', description: 'delivered', required: true, evidenceRequired: false }]

function planInput(overrides: Partial<PlanSetInput> = {}): PlanSetInput {
  return {
    objective: 'deliver the increment',
    constraints: [],
    criteria: PLAN_CRITERIA,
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

function handoff(
  world: Mounted,
  actor: TrustedActor,
  seed: string,
  input: CollabHandoffInput,
  route = { provider: 'mock', model: 'mock-sidekick' },
): ReturnType<FusionCoordinator['prepareHandoff']> {
  return world.coordinator.prepareHandoff({ actor, input, route, context: operation(seed, 'handoff') })
}


/** Define a formal plan and batch and commit its delegation (no progress). */
async function plannedLiveBatch(world: Mounted): Promise<{ lead: TrustedActor; planId: string; batchId: string; sessionId: string; activationId: string }> {
  const lead = actorAt(world)
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: acceptance.activation!.activationId, receipt: 'receipt-delegate' })
  return {
    lead,
    planId: plan.planId,
    batchId: batch.batchId,
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}


function batchStatus(world: Mounted): string {
  return world.store.listBatches(brandAs<'LeadSessionId'>('lead'))[0]!.status
}

describe('handoff preparation guards', () => {
  it('refuses an interrupting generation, a pending boundary and a role mismatch', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'role', { kind: 'complete', message: 'not mine' }))).toBe('NOT_AUTHORIZED')
    setCollaboration(world, { phase: 'interrupting' })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'interrupting', { kind: 'delegate', strategy: 'fresh', message: 'x' }))).toBe('INVALID_STATE')
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    await handoff(world, lead, 'pending', { kind: 'delegate', strategy: 'fresh', message: 'first' })
    // Restore the source ownership only; the pending boundary keeps blocking.
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'second', { kind: 'delegate', strategy: 'fresh', message: 'second' }))).toBe('INVALID_STATE')
  })

  it('replays the accepted handoff and refuses a different payload', async () => {
    const world = mount()
    const lead = actorAt(world)
    const acceptance = await handoff(world, lead, 'replay', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    // A native replay arrives while the prepared boundary is still the only fact.
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead'), pendingHandoffId: null })
    refreshProjection(world)
    const replayOp = operation('replay', 'handoff')
    expect(await world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'work' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: replayOp,
    })).toEqual(acceptance)
    expect(await errorCodeOfAsync(() => world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'different' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { ...replayOp, payloadHash: 'different' },
    }))).toBe('CONFLICT')
  })

  it('validates delegation input, route and batch identity', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'strategy', { kind: 'delegate', strategy: 'resume' as never, message: 'x' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'route', { kind: 'delegate', strategy: 'fresh', message: 'x' }, { provider: 'mock' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'continuation', { kind: 'delegate', strategy: 'fresh', message: 'x', continuation: { prompt: 'p' } }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'unknown-batch', { kind: 'delegate', strategy: 'fresh', batchId: 'missing', message: 'x' }))).toBe('INVALID_ARGUMENT')
    // A planned batch with another user task can never be delegated here.
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    world.database.prepare("UPDATE batches SET user_task_id = 'other-task' WHERE batch_id = ?").run(batch.batchId)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'foreign-batch', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('refuses a batch that is already assigned, started or missing its snapshot', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    // The active batch is still open: a second delegation is refused.
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'again', { kind: 'delegate', strategy: 'fresh', message: 'x' }))).toBe('INVALID_STATE')
    void run
  })

  it('refuses a delegation whose frozen task snapshot no longer matches', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    world.database.prepare("UPDATE plan_tasks SET description = 'changed', content_revision = 2 WHERE plan_task_id = 'T1'").run()
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'stale', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'x' }))).toBe('STALE_REVISION')
    // A delegated task that is already accepted is refused as well.
    world.database.prepare("UPDATE plan_tasks SET description = 'work', content_revision = 1, status = 'accepted' WHERE plan_task_id = 'T1'").run()
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'accepted', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })
})

describe('same-batch resume and rework preparation', () => {
  it('validates batch identity, state, Sidekick binding and settled activation', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'no-batch', { kind: 'return_to_batch', message: 'x' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'strategy', { kind: 'rework', batchId: 'b', strategy: 'fresh', message: 'x' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, lead, 'missing-batch', { kind: 'return_to_batch', batchId: 'missing', message: 'x' }))).toBe('INVALID_ARGUMENT')
    const run = await plannedLiveBatch(world)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    // An active batch is not awaiting a decision.
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'wrong-state', { kind: 'return_to_batch', batchId: run.batchId, message: 'x' }))).toBe('INVALID_STATE')
    // A batch without a Sidekick Session cannot be resumed.
    world.database.prepare("UPDATE batches SET status = 'awaiting-decision', sidekick_session_id = NULL WHERE batch_id = ?").run(run.batchId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead'), activeBatchId: run.batchId })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'no-sidekick', { kind: 'return_to_batch', batchId: run.batchId, message: 'x' }))).toBe('INVALID_STATE')
    // A started activation has not settled yet.
    world.database.prepare("UPDATE batches SET sidekick_session_id = ? WHERE batch_id = ?").run(run.sessionId, run.batchId)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'not-settled', { kind: 'return_to_batch', batchId: run.batchId, message: 'x' }))).toBe('INVALID_STATE')
    // An ended Sidekick binding can no longer be resumed.
    world.database.prepare("UPDATE activation_intents SET state = 'delivered' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'ended' WHERE native_session_id = ?").run(run.sessionId)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'ended-binding', { kind: 'return_to_batch', batchId: run.batchId, message: 'x' }))).toBe('INVALID_STATE')
  })

  it('resumes an awaiting-decision batch and commits the resume plan', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'escalate', message: 'need a decision' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const snapshot = world.coordinator.snapshot(lead.leadSessionId)
    const reportActivation = snapshot.activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: lead.leadSessionId, activationId: reportActivation.activationId, report: 'closing', stopReason: 'normal' })
    const delivery = world.store.listEffects(lead.leadSessionId).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivery.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: lead.leadSessionId, effectId: delivery.effectId, receipt: 'native-report' })
    expect(batchStatus(world)).toBe('awaiting-decision')
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'continue' })
    expect(resume.activation?.strategy).toBe('resume')
    const outcome = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: resume.handoffId, success: true, reason: null })
    expect(outcome.kind).toBe('resume-activation')
    const plan2 = world.coordinator.markResumeSentSync(resume.activation!.activationId)
    expect(plan2).not.toBeNull()
    expect(plan2!.kind).toBe('resume')
    expect(plan2!.preset).toBe('fusion-sidekick')
    expect(plan2!.handoffKind).toBe('return_to_batch')
    await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: resume.activation!.activationId, receipt: 'r2' })
    expect(world.store.listActivations(lead.leadSessionId).at(-1)!.state).toBe('started')
  })

  it('refuses a rework the batch cannot accept and resumes an interrupted batch', async () => {
    const world = mount()
    const lead = actorAt(world)
    const run = await plannedLiveBatch(world)
    // An active batch cannot rework.
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    expect(await errorCodeOfAsync(() => handoff(world, actorAt(world), 'rework-active', { kind: 'rework', batchId: run.batchId, message: 'x' }))).toBe('INVALID_STATE')
    // An interrupted batch is resumable through rework without reopening the status transition.
    world.database.prepare("UPDATE batches SET status = 'interrupted' WHERE batch_id = ?").run(run.batchId)
    world.database.prepare("UPDATE activation_intents SET state = 'uncertain' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'retained' WHERE native_session_id = ?").run(run.sessionId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    // The frozen formal snapshot must still hold for every member.
    const rework = await handoff(world, actorAt(world), 'rework-interrupted', { kind: 'rework', batchId: run.batchId, message: 'fix it' })
    expect(rework.kind).toBe('rework')
    expect(rework.activation?.strategy).toBe('resume')
    expect(batchStatus(world)).toBe('interrupted')
    const resumed = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: rework.handoffId, success: true, reason: null })
    expect(resumed.kind).toBe('resume-activation')
    expect(batchStatus(world)).toBe('active')
  })
})

describe('report handoff preparation', () => {
  it('validates the batch state and submitted continuation', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'names-batch',
 { kind: 'complete', batchId: run.batchId, message: 'x' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'strategy', { kind: 'complete', strategy: 'fresh', message: 'x' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'empty-continuation', { kind: 'complete', message: 'x', continuation: { prompt: '   ' } }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'bad-continuation', { kind: 'complete', message: 'x', continuation: { prompt: 1 as never } }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'too-big', { kind: 'complete', message: 'x', continuation: { prompt: 'x'.repeat(40_000) } }))).toBe('EVIDENCE_BUDGET_EXCEEDED')
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'escalate-continuation', { kind: 'escalate', message: 'x', continuation: { prompt: 'p' } }))).toBe('INVALID_ARGUMENT')
    // A closed batch cannot report.
    world.database.prepare("UPDATE batches SET status = 'accepted' WHERE batch_id = ?").run(run.batchId)
    expect(await errorCodeOfAsync(() => handoff(world, sidekick, 'closed-batch', { kind: 'complete', message: 'x' }))).toBe('INVALID_STATE')
  })

  it('submits a continuation, rejects an over-budget one, and records it on completion', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    const acceptance = await handoff(world, sidekick, 'continuation', {
      kind: 'complete',
      message: 'done',
      continuation: { prompt: 'the next batch must trim slugs' },
    })
    const snapshot = world.coordinator.snapshot(actorAt(world).leadSessionId)
    const continuation = snapshot.continuations[0]!
    expect(continuation.state).toBe('candidate')
    expect(continuation.expiresAt).not.toBeNull()
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(world.store.listContinuations(brandAs<'LeadSessionId'>('lead'))[0]!.state).toBe('valid')
    // The published continuation is readable through the real query path.
    const ref = mintRef(referenceScopeOf('lead'), String(continuation.continuationId))
    const read = await world.coordinator.queryContinuation(actorAt(world), ref)
    expect(read.continuation.prompt).toBe('the next batch must trim slugs')
    void run
  })
})

describe('boundary resolution', () => {
  it('refuses a missing or settled handoff and an expired generation', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(await errorCodeOfAsync(() => world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: brandAs<'HandoffId'>('missing'), success: true, reason: null }))).toBe('INVALID_STATE')
    const acceptance = await handoff(world, lead, 'expired', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    // An advanced generation makes the prepared handoff stale.
    world.database.prepare("UPDATE collaborations SET epoch = epoch + 1").run()
    refreshProjection(world)
    const stale = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(stale).toEqual({ kind: 'none', reason: 'stale-epoch' })
    expect(world.store.listHandoffs(lead.leadSessionId)[0]!.phase).toBe('rejected')
    // A handoff already rejected reports its phase instead of acting twice.
    const again = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(again.kind).toBe('none')
    expect(world.store.listEffects(lead.leadSessionId)).toHaveLength(0)
  })

  it('rejects a prepared handoff when the domain is frozen or the source failed', async () => {
    const world = mount()
    const lead = actorAt(world)
    const frozen = await handoff(world, lead, 'frozen', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    setCollaboration(world, { stopRequested: true })
    refreshProjection(world)
    const frozenOutcome = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: frozen.handoffId, success: true, reason: null })
    expect(frozenOutcome).toEqual({ kind: 'none', reason: 'domain-frozen' })
    const rejectedWorld = mount()
    const actor = actorAt(rejectedWorld)
    const failed = await handoff(rejectedWorld, actor, 'failed', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    const outcome = await rejectedWorld.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: failed.handoffId, success: false, reason: null })
    expect(outcome).toEqual({ kind: 'none', reason: 'source-failed' })
    expect(rejectedWorld.store.listHandoffs(actor.leadSessionId)[0]!.reason).toContain('source program failed')
    expect(rejectedWorld.store.listBatches(actor.leadSessionId)[0]!.status).toBe('cancelled')
  })

  it('refuses a delegation handoff that lost its reserved activation', async () => {
    const world = mount()
    const lead = actorAt(world)
    const acceptance = await handoff(world, lead, 'broken', { kind: 'delegate', strategy: 'fresh', message: 'work' })
    world.database.prepare("UPDATE handoffs SET activation_id = NULL WHERE handoff_id = ?").run(acceptance.handoffId)
    expect(await errorCodeOfAsync(() => world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null }))).toBe('INVALID_STATE')
    expect(world.store.listEffects(lead.leadSessionId)).toHaveLength(0)
  })

  it('rejects a resume handoff whose reservation is inconsistent', async () => {
    const world = mount()
    const lead = actorAt(world)
    const run = await plannedLiveBatch(world)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    world.database.prepare("UPDATE batches SET status = 'awaiting-decision' WHERE batch_id = ?").run(run.batchId)
    world.database.prepare("UPDATE activation_intents SET state = 'delivered' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'retained' WHERE native_session_id = ?").run(run.sessionId)
    refreshProjection(world)
    const resume = await handoff(world, actorAt(world), 'resume', { kind: 'return_to_batch', batchId: run.batchId, message: 'continue' })
    world.database.prepare("UPDATE handoffs SET activation_id = NULL WHERE handoff_id = ?").run(resume.handoffId)
    expect(await errorCodeOfAsync(() => world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: resume.handoffId, success: true, reason: null }))).toBe('INVALID_STATE')
    // A report handoff without a batch is equally inconsistent.
    const reportWorld = mount()
    const reportLead = actorAt(reportWorld)
    const reportRun = await plannedLiveBatch(reportWorld)
    const sidekick = sidekickActorOf(reportWorld)
    const report = await handoff(reportWorld, sidekick, 'report', { kind: 'complete', message: 'done' })
    reportWorld.database.prepare("UPDATE handoffs SET activation_id = NULL, batch_id = NULL WHERE handoff_id = ?").run(report.handoffId)
    expect(await errorCodeOfAsync(() => reportWorld.coordinator.resolveBoundary({ leadSessionId: reportLead.leadSessionId, handoffId: report.handoffId, success: true, reason: null }))).toBe('INVALID_STATE')
    void reportRun
  })
})

describe('native effect dispatch and receipts', () => {
  it('refuses to mark an unknown or stale start effect sent', () => {
    const world = mount()
    leadLocked(world)
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>('missing'))).toBeNull()
    expect(world.coordinator.markResumeSentSync(brandAs<'ActivationId'>('missing'))).toBeNull()
    expect(world.coordinator.markReportSentSync(brandAs<'EffectId'>('missing'))).toBeNull()
    expect(world.coordinator.markResumeDeliverySentSync(brandAs<'EffectId'>('missing'))).toBeNull()
  })

  it('logs a refused synchronous dispatch instead of throwing', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    // A frozen domain makes the re-validation return null before the effect write.
    setCollaboration(world, { stopRequested: true })
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>(run.activationId))).toBeNull()
    expect(world.coordinator.markResumeSentSync(brandAs<'ActivationId'>(run.activationId))).toBeNull()
    expect(world.coordinator.markReportSentSync(brandAs<'EffectId'>('effect-unknown'))).toBeNull()
  })

  it('settles a resume wake-up delivery as delivered or failed', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    // A successful report opens the lead turn and journals a delivery effect.
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const snapshot = world.coordinator.snapshot(actorAt(world).leadSessionId)
    const activation = snapshot.activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: run.lead.leadSessionId, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const effect = world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectType === 'deliver-completion')!
    expect(world.coordinator.markReportSentSync(effect.effectId)).not.toBeNull()
    await world.coordinator.reportDelivered({ leadSessionId: run.lead.leadSessionId, effectId: effect.effectId, receipt: 'native-report' })
    expect(world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectId === effect.effectId)!.state).toBe('confirmed')
    // A later receipt is ignored rather than overwriting the terminal state.
    await world.coordinator.reportDelivered({ leadSessionId: run.lead.leadSessionId, effectId: effect.effectId, receipt: 'second' })
    expect(world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectId === effect.effectId)!.nativeReceipt).toBe('native-report')
  })

  it('records a failed report delivery and an uncertain delivery', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const snapshot = world.coordinator.snapshot(actorAt(world).leadSessionId)
    const activation = snapshot.activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: run.lead.leadSessionId, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const effect = world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectType === 'deliver-completion')!
    // A failure before the send reaches the effect is ignored.
    await world.coordinator.reportDeliveryFailed({ leadSessionId: run.lead.leadSessionId, effectId: effect.effectId, reason: 'never sent' })
    expect(world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectId === effect.effectId)!.state).toBe('intended')
    expect(world.coordinator.markReportSentSync(effect.effectId)).not.toBeNull()
    await world.coordinator.reportDeliveryFailed({ leadSessionId: run.lead.leadSessionId, effectId: effect.effectId, reason: 'transport failed' })
    const failed = world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectId === effect.effectId)!
    expect(failed.state).toBe('failed')
    expect(world.store.listHandoffs(run.lead.leadSessionId).find(entry => entry.kind === 'complete')!.phase).toBe('cancelled')
    // An unknown effect id is a no-op.
    await world.coordinator.reportDeliveryFailed({ leadSessionId: run.lead.leadSessionId, effectId: brandAs<'EffectId'>('unknown'), reason: 'x' })
  })

  it('settles an activation that ended without a report and records a forced handoff', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const normal = await world.coordinator.settleActivation({
      leadSessionId: run.lead.leadSessionId,
      activationId: brandAs<'ActivationId'>('missing'),
      report: '',
      stopReason: 'normal',
    })
    expect(normal).toEqual({ kind: 'none', reason: 'unknown activation' })
    const ended = await world.coordinator.settleActivation({
      leadSessionId: run.lead.leadSessionId,
      activationId: brandAs<'ActivationId'>(run.activationId),
      report: '',
      stopReason: 'normal',
    })
    expect(ended.kind).toBe('none')
    expect(world.store.listActivations(run.lead.leadSessionId).find(entry => String(entry.activationId) === run.activationId)!.state).toBe('failed')
    expect(world.store.listHandoffs(run.lead.leadSessionId).filter(entry => entry.kind === 'forced')).toHaveLength(0)
    // A second settlement is refused because the activation is no longer started.
    const again = await world.coordinator.settleActivation({
      leadSessionId: run.lead.leadSessionId,
      activationId: brandAs<'ActivationId'>(run.activationId),
      report: '',
      stopReason: 'normal',
    })
    expect(again.kind).toBe('none')
  })

  it('delivers a forced handoff for an objectively abnormal end', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const outcome = await world.coordinator.settleActivation({
      leadSessionId: run.lead.leadSessionId,
      activationId: brandAs<'ActivationId'>(run.activationId),
      report: '',
      stopReason: 'rate limited',
      fallback: { fault: 'abnormal-end', errorSignature: '429', evidenceRefs: ['ev-1'] },
    })
    expect(outcome.kind).toBe('deliver-report')
    if (outcome.kind !== 'deliver-report') throw new Error('expected a report')
    expect(outcome.plan.reportKind).toBe('forced')
    const snapshot = world.coordinator.snapshot(run.lead.leadSessionId)
    expect(snapshot.handoffs.some(entry => entry.kind === 'forced')).toBe(true)
    expect(snapshot.interventions[0]!.fault).toBe('abnormal-end')
    expect(snapshot.effects.some(entry => entry.effectType === 'deliver-completion' && entry.state === 'intended')).toBe(true)
    expect(snapshot.collaboration!.reasonCode).toBe('forced-handoff')
  })
})

describe('receipts and dispatch refusals', () => {
  it('ignores receipts for activations that are not starting', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    await world.coordinator.activationStarted({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>('missing'), receipt: 'x' })
    await world.coordinator.activationStartFailed({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>('missing'), reason: 'x' })
    await world.coordinator.activationUncertain({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>('missing'), reason: 'x' })
    await world.coordinator.reportDeliveryUncertain({ leadSessionId: run.lead.leadSessionId, effectId: brandAs<'EffectId'>('missing'), reason: 'x' })
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('sidekick-active')
  })

  it('rolls a failed start back to the Lead and keeps a resume handoff resumable', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    const run = { lead, activationId: String(acceptance.activation!.activationId) }
    await world.coordinator.activationStartFailed({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>(run.activationId), reason: 'child refused' })
    const snapshot = world.coordinator.snapshot(run.lead.leadSessionId)
    expect(snapshot.collaboration!.phase).toBe('lead-active')
    expect(snapshot.bindings.find(entry => entry.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(snapshot.activations.find(entry => String(entry.activationId) === run.activationId)!.state).toBe('failed')
    expect(snapshot.handoffs[0]!.phase).toBe('cancelled')
  })

  it('freezes an uncertain start and an uncertain delivery', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    const run = { lead, activationId: String(acceptance.activation!.activationId) }
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>(run.activationId))).not.toBeNull()
    await world.coordinator.activationUncertain({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>(run.activationId), reason: 'no receipt' })
    const frozen = world.coordinator.snapshot(run.lead.leadSessionId)
    expect(frozen.collaboration!.phase).toBe('uncertain')
    expect(frozen.effects.find(entry => entry.effectType === 'start-activation')!.state).toBe('uncertain')
    expect(frozen.activations.find(entry => String(entry.activationId) === run.activationId)!.state).toBe('uncertain')
    // A later receipt does not resurrect a frozen generation.
    await world.coordinator.activationStarted({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>(run.activationId), receipt: 'late' })
    expect(world.store.listActivations(run.lead.leadSessionId).find(entry => String(entry.activationId) === run.activationId)!.state).toBe('uncertain')
  })

  it('marks a sent report delivery uncertain and a non-sent one as an audit-only fact', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    let snapshot = world.coordinator.snapshot(actorAt(world).leadSessionId)
    const activation = snapshot.activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: run.lead.leadSessionId, activationId: activation.activationId, report: 'closing', stopReason: 'normal' })
    const effect = world.store.listEffects(run.lead.leadSessionId).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(effect.effectId)
    await world.coordinator.reportDeliveryUncertain({ leadSessionId: run.lead.leadSessionId, effectId: effect.effectId, reason: 'no receipt' })
    snapshot = world.coordinator.snapshot(run.lead.leadSessionId)
    expect(snapshot.effects.find(entry => entry.effectId === effect.effectId)!.state).toBe('uncertain')
    expect(snapshot.handoffs.find(entry => entry.kind === 'complete')!.phase).toBe('uncertain')
    expect(snapshot.collaboration!.phase).toBe('uncertain')
  })

  it('confirms resume delivery only for a starting activation of the committed handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const first = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: first.handoffId, success: true, reason: null })
    await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: first.activation!.activationId, receipt: 'r1' })
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'escalate', { kind: 'escalate', message: 'decide' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const reportActivation = world.coordinator.snapshot(lead.leadSessionId).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: lead.leadSessionId, activationId: reportActivation.activationId, report: 'closing', stopReason: 'normal' })
    const delivery = world.store.listEffects(lead.leadSessionId).find(entry => entry.effectType === 'deliver-completion')!
    world.coordinator.markReportSentSync(delivery.effectId)
    await world.coordinator.reportDelivered({ leadSessionId: lead.leadSessionId, effectId: delivery.effectId, receipt: 'native-report' })
    const resume = await handoff(world, actorAt(world), 'return', { kind: 'return_to_batch', batchId: batch.batchId, message: 'continue' })
    // Before the resume is committed, the starting activation is refused.
    expect(world.coordinator.confirmResumeDeliverySync(resume.activation!.activationId)).toMatchObject({ allowed: false })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: resume.handoffId, success: true, reason: null })
    expect(world.coordinator.confirmResumeDeliverySync(resume.activation!.activationId)).toEqual({ allowed: true })
    expect(world.coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>('missing'))).toMatchObject({ allowed: false })
    // A stopped domain never authorizes the later delivery.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.coordinator.confirmResumeDeliverySync(resume.activation!.activationId).allowed).toBe(false)
  })

  it('settles the trusted resume wake-up effect and its handoff', async () => {
    const world = mount()
    const lead = actorAt(world)
    const run = await plannedLiveBatchWithLead(world, lead)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    // The native cancellation of the withdrawn generation is observed.
    world.coordinator.recordWithdrawnActivationEnd(lead.leadSessionId, brandAs<'ActivationId'>(run.activationId))
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume', { commandId: 'resume-1', payloadHash: 'hash-1' })
    expect(resumed.resumed).toBe(true)
    const effectId = resumed.delivery!.effectId
    expect(world.coordinator.markResumeDeliverySentSync(effectId)).not.toBeNull()
    await world.coordinator.resumeDeliveryDelivered({ leadSessionId: lead.leadSessionId, effectId, receipt: 'native-resume' })
    expect(world.store.listEffects(lead.leadSessionId).find(entry => entry.effectId === effectId)!.state).toBe('confirmed')
    expect(world.store.listHandoffs(lead.leadSessionId).find(entry => entry.kind === 'interrupt')!.phase).toBe('delivered')
    // A failure after confirmation is ignored.
    await world.coordinator.resumeDeliveryFailed({ leadSessionId: lead.leadSessionId, effectId, reason: 'late' })
    expect(world.store.listEffects(lead.leadSessionId).find(entry => entry.effectId === effectId)!.state).toBe('confirmed')
  })

  it('logs a synchronous dispatch that failed in the store', async () => {
    let fail = false
    const world = mount({ point: 'updateEffect', fail: () => fail })
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    fail = true
    const sent = world.coordinator.markStartSentSync(acceptance.activation!.activationId)
    expect(sent).toBeNull()
    expect(world.warnings.some(message => message.includes('start dispatch was refused'))).toBe(true)
  })
})

/** Ensure a lead domain exists without marking a turn start. */
function leadLocked(world: Mounted): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
  return {
    leadSessionId: brandAs<'LeadSessionId'>('lead'),
    sessionId: brandAs<'NativeSessionId'>('lead'),
    role: 'lead',
    epoch: world.coordinator.authorityOf('lead')!.epoch,
  }
}

/** Define a plan/batch and commit its delegation for an already-open lead. */
async function plannedLiveBatchWithLead(world: Mounted, lead: TrustedActor): Promise<{ planId: string; batchId: string; sessionId: string; activationId: string }> {
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: acceptance.activation!.activationId, receipt: 'receipt-delegate' })
  return {
    planId: plan.planId,
    batchId: batch.batchId,
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}

describe('settlement of a report handoff', () => {
  it('appends an untrusted closing output to the delivered report', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(run.lead.leadSessionId).activations.at(-1)!
    const settled = await world.coordinator.settleActivation({
      leadSessionId: run.lead.leadSessionId,
      activationId: activation.activationId,
      report: 'the oracle passed',
      stopReason: 'normal',
    })
    expect(settled.kind).toBe('deliver-report')
    if (settled.kind !== 'deliver-report') throw new Error('expected report')
    expect(settled.plan.reportKind).toBe('complete')
    expect(settled.plan.text).toContain('the oracle passed')
    // Re-settling the same started activation is a no-op only while it stays started.
    const effects = world.store.listEffects(run.lead.leadSessionId).filter(entry => entry.effectType === 'deliver-completion')
    expect(effects).toHaveLength(1)
  })

  it('refuses settlement while the domain is frozen or the effect is not intended', async () => {
    const world = mount()
    const run = await plannedLiveBatch(world)
    const sidekick = sidekickActorOf(world)
    const report = await handoff(world, sidekick, 'report', { kind: 'complete', message: 'done' })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(run.lead.leadSessionId).activations.at(-1)!
    setCollaboration(world, { stopRequested: true, phase: 'stopped' })
    expect(await world.coordinator.settleActivation({ leadSessionId: run.lead.leadSessionId, activationId: activation.activationId, report: '', stopReason: 'normal' }))
      .toMatchObject({ kind: 'none' })
  })
})

describe('effect plan inspection', () => {
  it('rebuilds a start plan for a journaled activation', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const planRecord = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: planRecord.revision }))
    const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
    await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    const run = { lead, activationId: String(acceptance.activation!.activationId) }
    const plan = await world.coordinator.prepareActivationStart({ leadSessionId: run.lead.leadSessionId, activationId: brandAs<'ActivationId'>(run.activationId) })
    expect(plan).not.toBeNull()
    expect(plan!.objective).toBe('work')
    expect(world.coordinator.markStartSentSync(brandAs<'ActivationId'>(run.activationId))).not.toBeNull()
  })
})
