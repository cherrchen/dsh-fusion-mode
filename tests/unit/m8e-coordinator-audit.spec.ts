/**
 * M8-E E-06 independent audit oracles for the coordinator.
 *
 * N3: continuation query authorization and budget matrix.
 * M10/WO-05: an unresolved activation at convergence must stay uncertain and
 * must reuse its open recovery case across a Host restart.
 * M12: modern content qualification must stop trusting an acceptance whose
 * content generation no longer matches.
 *
 * @module tests/unit/m8e-coordinator-audit.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type ContinuationRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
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
const LEAD = brandAs<'LeadSessionId'>('lead')

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-audit-'))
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

function sql(world: Mounted, statement: string, ...args: readonly unknown[]): void {
  world.database.prepare(statement).run(...args)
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

async function errorCodeOfAsync(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  return undefined
}

async function liveBatch(world: Mounted): Promise<{ batchId: string; sessionId: string; activationId: string }> {
  const lead = actorAt(world)
  const taskId = world.coordinator.noteUserInput({
    leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective',
  })
  if (taskId === null) throw new Error('expected a task')
  const planOp = deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'pr', callId: 'pc' })
  const plan = world.coordinator.planSet({
    actor: lead, operationKey: planOp, payloadHash: hashPayload({ plan: true }),
    input: {
      objective: 'deliver', constraints: [],
      criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }],
      tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
      reason: 'plan',
    },
  })
  const batchOp = deriveOperationKey({ kind: 'batch', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'br', callId: 'bc' })
  const batch = world.coordinator.batchDefine({
    actor: lead, operationKey: batchOp, payloadHash: hashPayload({ batch: true }),
    input: {
      planRevision: plan.revision, taskIds: ['T1'], objective: 'work', constraints: [],
      criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }], reason: 'batch',
    },
  })
  const handoffOp = deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'hr', callId: 'hc' })
  const acceptance = await world.coordinator.prepareHandoff({
    actor: lead,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: { operationKey: handoffOp, payloadHash: hashPayload({ handoff: true }), rootCallId: 'hr', callId: 'hc' },
  })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

async function publishedContinuation(world: Mounted): Promise<{ continuationId: string; ref: string }> {
  await liveBatch(world)
  const sidekick = sidekickActorOf(world)
  const runningOp = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'rr', callId: 'rc' })
  world.coordinator.taskProgress({ actor: sidekick, operationKey: runningOp, payloadHash: hashPayload({ running: true }), input: { taskId: 'T1', status: 'running' } })
  const implementedOp = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ir', callId: 'ic' })
  world.coordinator.taskProgress({ actor: sidekick, operationKey: implementedOp, payloadHash: hashPayload({ implemented: true }), input: { taskId: 'T1', status: 'implemented' } })
  const reportOp = deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'cr', callId: 'cc' })
  const report = await world.coordinator.prepareHandoff({
    actor: sidekick,
    input: { kind: 'complete', message: 'done', continuation: { prompt: 'the next batch trims slugs' } },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: { operationKey: reportOp, payloadHash: hashPayload({ report: true }), rootCallId: 'cr', callId: 'cc' },
  })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
  const continuation = world.store.listContinuations(LEAD)[0]!
  return { continuationId: String(continuation.continuationId), ref: mintRef(referenceScopeOf('lead'), String(continuation.continuationId)) }
}

function continuationRecord(world: Mounted, overrides: Partial<ContinuationRecord> & { readonly continuationId: string }): ContinuationRecord {
  return {
    leadSessionId: LEAD,
    batchId: null,
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    userTaskId: null,
    version: 1,
    prompt: 'prompt',
    evidenceRefs: [],
    createdByHandoffId: brandAs<'HandoffId'>('handoff-none'),
    state: 'valid',
    stateReason: null,
    supersededBy: null,
    promptBytes: 6,
    integrity: 'full',
    scopeTag: referenceScopeOf('lead').scopeTag,
    createdAt: 'now',
    expiresAt: null,
    ...overrides,
  }
}

describe('N3 continuation query matrix', () => {
  it('returns the authenticated view of a valid in-domain continuation', async () => {
    const world = mount()
    const published = await publishedContinuation(world)
    const read = await world.coordinator.queryContinuation(actorAt(world), published.ref)
    expect(read.continuation.prompt).toBe('the next batch trims slugs')
    expect(read.continuation.state).toBe('valid')
    expect(String(world.store.listContinuations(LEAD)[0]!.continuationId)).toBe(published.continuationId)
  })

  it('refuses a foreign scope tag without reading the record', async () => {
    const world = mount()
    await publishedContinuation(world)
    const foreign = mintRef(referenceScopeOf('another-domain'), 'cont-foreign')
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(actorAt(world), foreign))).toBe('NOT_AUTHORIZED')
  })

  it('classifies an in-domain unknown reference as unavailable', async () => {
    const world = mount()
    actorAt(world)
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(actorAt(world), mintRef(referenceScopeOf('lead'), 'cont-missing')))).toBe('EVIDENCE_UNAVAILABLE')
  })

  it('refuses a revoked continuation', async () => {
    const world = mount()
    const published = await publishedContinuation(world)
    sql(world, "UPDATE continuations SET state = 'revoked' WHERE continuation_id = ?", published.continuationId)
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(actorAt(world), published.ref))).toBe('NOT_AUTHORIZED')
  })

  it('refuses a continuation whose projected view exceeds the response budget', async () => {
    const world = mount()
    actorAt(world)
    world.store.transaction(LEAD, tx => tx.insertContinuation(continuationRecord(world, {
      continuationId: 'cont-huge',
      prompt: 'x'.repeat(70_000),
      promptBytes: 70_000,
    })))
    expect(await errorCodeOfAsync(() => world.coordinator.queryContinuation(
      actorAt(world),
      mintRef(referenceScopeOf('lead'), 'cont-huge'),
    ))).toBe('EVIDENCE_BUDGET_EXCEEDED')
  })
})

describe('M10 unresolved-activation convergence', () => {
  it('never settles while an unresolved activation remains, and opens one case', async () => {
    const world = mount()
    const live = await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    expect(world.store.listActivations(LEAD)[0]!.state).toBe('uncertain')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const collaboration = world.coordinator.collaborationOf(LEAD)!
    expect(collaboration.convergence).toBe('uncertain')
    expect(collaboration.convergenceReason).toContain('unresolved')
    expect(world.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(false)
    const cases = world.store.listRecoveryCases(LEAD)
    expect(cases).toHaveLength(1)
    expect(cases[0]!.summaryJson).toContain(String(live.activationId))
  })

  it('reuses the same open recovery case after a Host restart (M10b)', async () => {
    const world = mount()
    await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const first = world.store.listRecoveryCases(LEAD)
    expect(first).toHaveLength(1)
    const firstId = first[0]!.caseId
    // A restarted Host re-derives the same unresolved facts.
    const restarted = new FusionCoordinator({ store: world.store })
    restarted.recover()
    sql(world, "UPDATE collaborations SET convergence = 'cancel-requested', convergence_reason = NULL")
    restarted.markConverged(brandAs<'NativeSessionId'>('lead'))
    const cases = world.store.listRecoveryCases(LEAD)
    expect(cases).toHaveLength(1)
    expect(cases[0]!.caseId).toBe(firstId)
    expect(restarted.collaborationOf(LEAD)!.convergence).toBe('uncertain')
  })

  it('keys an activation-only occurrence by the explicit activation facts, not the generic fact hash', async () => {
    const world = mount()
    await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    const activation = world.store.listActivations(LEAD).find(entry => entry.state === 'uncertain')
    expect(activation).toBeDefined()
    const activationId = String(activation!.activationId)
    const opened = world.coordinator.openStartupRecoveryCase(LEAD, 'lead-active', ['check'])
    expect(opened).not.toBeNull()
    const record = world.store.listRecoveryCases(LEAD).find(entry => entry.caseId === opened)!
    const parsed = JSON.parse(record.summaryJson) as {
      readonly occurrenceKey: string
      readonly occurrence: { readonly effects: readonly string[]; readonly activations: readonly string[] }
    }
    const factKey = hashPayload({ effects: parsed.occurrence.effects, activations: parsed.occurrence.activations })
    expect(parsed.occurrence.activations).toEqual([activationId])
    expect(parsed.occurrenceKey).toBe(factKey)
    // The generic occurrence hash covers phase/reason/approvals/batches too, so
    // keying an activation-bearing occurrence by it would be a different id.
    expect(parsed.occurrenceKey).not.toBe(hashPayload(parsed.occurrence))
    // Re-observing the same unresolved activation reuses the exact occurrence.
    expect(world.coordinator.openStartupRecoveryCase(LEAD, 'lead-active', ['check'])).toBe(opened)
    expect(world.store.listRecoveryCases(LEAD)).toHaveLength(1)
  })

  it('does not reuse a fact-less open case for a fact-bound occurrence', async () => {
    const world = mount()
    await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    const activationId = String(world.store.listActivations(LEAD).find(entry => entry.state === 'uncertain')!.activationId)
    const factless = {
      phase: 'paused',
      reasonCode: null,
      effects: [],
      activations: [],
      approvals: [],
      batches: [],
    }
    world.store.transaction(LEAD, tx => tx.insertRecoveryCase({
      leadSessionId: LEAD,
      caseId: 'recovery-factless',
      stateVersion: 1,
      phase: 'paused',
      convergence: 'uncertain',
      reasonCode: 'startup-recovery',
      summaryJson: JSON.stringify({ occurrenceKey: hashPayload(factless), occurrence: factless }),
      state: 'awaiting-user',
      confirmationCommandId: null,
      confirmationNote: null,
      createdAt: 'now',
      updatedAt: 'now',
    }))
    const opened = world.coordinator.openStartupRecoveryCase(LEAD, 'lead-active', ['check'])
    expect(opened).not.toBeNull()
    expect(opened).not.toBe('recovery-factless')
    const cases = world.store.listRecoveryCases(LEAD)
    expect(cases.find(entry => entry.caseId === 'recovery-factless')!.state).toBe('superseded')
    const bound = JSON.parse(cases.find(entry => entry.caseId === opened)!.summaryJson) as {
      readonly occurrenceKey: string
      readonly occurrence: { readonly effects: readonly string[]; readonly activations: readonly string[] }
    }
    // The rebound case names the real occurrence: the activation IDs, not the
    // fact-less generic hash that was already open.
    expect(bound.occurrence.activations).toEqual([activationId])
    expect(bound.occurrenceKey).toBe(hashPayload({ effects: bound.occurrence.effects, activations: bound.occurrence.activations }))
    expect(bound.occurrenceKey).not.toBe(hashPayload(factless))
  })
})

describe('control command replay returns', () => {
  it('reports a journaled Stop and Pause replay without a second withdrawal', () => {
    const stopWorld = mount()
    actorAt(stopWorld)
    stopWorld.store.transaction(LEAD, tx => tx.insertControlCommand({
      leadSessionId: LEAD, commandId: 'stop-replay', kind: 'stop', payloadHash: hashPayload({ id: 'stop-replay' }),
      state: 'accepted', reasonCode: null, message: null, createdAt: 'now', updatedAt: 'now',
    }))
    const stop = stopWorld.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'replayed stop', {
      commandId: 'stop-replay', payloadHash: hashPayload({ id: 'stop-replay' }),
    })
    expect(stop).toMatchObject({ persisted: true, alreadyStopped: true })
    expect(stopWorld.coordinator.collaborationOf(LEAD)!.stopRequested).toBe(false)
    const pauseWorld = mount()
    actorAt(pauseWorld)
    pauseWorld.store.transaction(LEAD, tx => tx.insertControlCommand({
      leadSessionId: LEAD, commandId: 'pause-replay', kind: 'pause', payloadHash: hashPayload({ id: 'pause-replay' }),
      state: 'accepted', reasonCode: null, message: null, createdAt: 'now', updatedAt: 'now',
    }))
    const pause = pauseWorld.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'replayed pause', {
      commandId: 'pause-replay', payloadHash: hashPayload({ id: 'pause-replay' }),
    })
    expect(pause).toMatchObject({ persisted: true, alreadyPaused: true })
    expect(pauseWorld.coordinator.collaborationOf(LEAD)!.pauseRequested).toBe(false)
  })

  it('returns no observation token for a legacy approval without an occurrence identity', () => {
    const world = mount()
    actorAt(world)
    const legacy = {
      leadSessionId: LEAD, approvalId: 'legacy', nativeRequestId: null, requestSeq: null, nativeApprovalId: 'request',
      activationId: null, toolName: 'shell', callId: null, nativeTurn: null, sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
      role: 'sidekick' as const, userTaskId: null, batchId: null, epoch: 1, operationFingerprint: 'fp', operationSummary: '',
      state: 'pending' as const, title: 'Approve', summary: '', createdAt: 'now', stateUpdatedAt: 'now',
      decisionCommandId: null, decidedAt: null,
    }
    expect(world.coordinator.observationTokenOf(legacy)).toBeNull()
  })
})

describe('continue strategy resolution uses the trusted clock', () => {
  it('resolves a valid non-expiring continuation reference through the real transaction', async () => {
    const world = mount()
    const published = await publishedContinuation(world)
    // A future expiry forces the resolver to consult the trusted clock.
    sql(world, 'UPDATE continuations SET expires_at = ? WHERE continuation_id = ?', new Date(Date.now() + 60_000).toISOString(), published.continuationId)
    const lead = actorAt(world)
    const batchId = String(world.store.listBatches(LEAD)[0]!.batchId)
    const acceptOp = deriveOperationKey({ kind: 'accept', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ar', callId: 'ac' })
    world.coordinator.acceptBatch({
      actor: lead, operationKey: acceptOp, payloadHash: hashPayload({ accept: true }),
      input: {
        batchId, expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
      },
    })
    const planOp = deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'pr2', callId: 'pc2' })
    world.coordinator.planSet({
      actor: actorAt(world), operationKey: planOp, payloadHash: hashPayload({ plan2: true }),
      input: {
        expectedRevision: 1, objective: 'deliver more', constraints: [], reason: 'next increment',
        criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }],
        tasks: [
          { taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] },
          { taskId: 'T2', title: 'next', description: 'next', assignee: 'sidekick', dependsOn: [], criteria: [] },
        ],
      },
    })
    const batchOp = deriveOperationKey({ kind: 'batch', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'br2', callId: 'bc2' })
    const nextBatch = world.coordinator.batchDefine({
      actor: actorAt(world), operationKey: batchOp, payloadHash: hashPayload({ batch2: true }),
      input: {
        planRevision: 2, taskIds: ['T2'], objective: 'next', constraints: [],
        criteria: [{ criterionId: 'B2', description: 'done', required: true, evidenceRequired: false }], reason: 'next batch',
      },
    })
    const op = deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'dr', callId: 'dc' })
    const acceptance = await world.coordinator.prepareHandoff({
      actor: actorAt(world),
      input: { kind: 'delegate', strategy: 'continue', continuationRef: published.ref, batchId: nextBatch.batchId, message: 'carry on' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: op, payloadHash: hashPayload({ continue: true }), rootCallId: 'dr', callId: 'dc' },
    })
    expect(acceptance.activation?.strategy).toBe('continue')
    expect(world.store.listHandoffs(LEAD).some(entry => entry.requestedStrategy === 'continue' && entry.effectiveStrategy === 'continue')).toBe(true)
  })
})

describe('M12 modern content qualification', () => {
  it('projects an accepted task as pending after its content generation changes', () => {
    const world = mount()
    const lead = actorAt(world)
    const taskId = world.coordinator.noteUserInput({
      leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective',
    })
    if (taskId === null) throw new Error('expected a task')
    const planOp = deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'pr', callId: 'pc' })
    const plan = world.coordinator.planSet({
      actor: lead, operationKey: planOp, payloadHash: hashPayload({ plan: true }),
      input: {
        objective: 'deliver', constraints: [],
        criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }],
        tasks: [{ taskId: 'L1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }] }],
        reason: 'plan',
      },
    })
    const runningOp = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'rr', callId: 'rc' })
    world.coordinator.taskProgress({ actor: lead, operationKey: runningOp, payloadHash: hashPayload({ running: true }), input: { taskId: 'L1', status: 'running' } })
    const implementedOp = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ir', callId: 'ic' })
    world.coordinator.taskProgress({ actor: lead, operationKey: implementedOp, payloadHash: hashPayload({ implemented: true }), input: { taskId: 'L1', status: 'implemented' } })
    const acceptOp = deriveOperationKey({ kind: 'task-accept', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ar', callId: 'ac' })
    world.coordinator.acceptLeadTask({
      actor: lead, operationKey: acceptOp, payloadHash: hashPayload({ accept: true }),
      input: {
        taskId: 'L1', planRevision: plan.revision, verdict: 'pass',
        criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'verified by the Lead' }],
      },
    })
    expect(world.coordinator.qualifiedPlanTasks(LEAD, plan.planId)[0]!.status).toBe('accepted')
    // A newer content generation makes the old conclusion unable to prove it.
    sql(world, "UPDATE plan_tasks SET content_revision = 2 WHERE plan_task_id = 'L1'")
    expect(world.coordinator.qualifiedPlanTasks(LEAD, plan.planId)[0]!.status).toBe('pending')
    expect(world.store.listPlanTasks(LEAD)[0]!.status).toBe('accepted')
  })
})
