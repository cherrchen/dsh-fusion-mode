/**
 * M8-E coordinator legacy acceptance-qualification branches.
 *
 * These tests construct the historical (pre-generation) durable shapes a real
 * upgrade can still carry and prove the read path neither resurrects nor trusts
 * unproven legacy conclusions.
 *
 * @module tests/unit/m8e-coordinator-legacy.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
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
const LEAD = brandAs<'LeadSessionId'>('lead')

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-legacy-'))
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

/** Build one accepted sidekick batch, then downgrade its records to the legacy shape. */
async function legacyBatch(): Promise<{ world: Mounted; planId: string; batchId: string; userTaskId: string; sessionId: string }> {
  const world = mount()
  const coordinator = world.coordinator
  coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
  const lead = {
    leadSessionId: LEAD,
    sessionId: brandAs<'NativeSessionId'>('lead'),
    role: 'lead' as const,
    epoch: coordinator.authorityOf('lead')!.epoch,
  }
  const userTaskId = String(coordinator.noteUserInput({
    leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective',
  }))
  const planOp = deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'pr', callId: 'pc' })
  const plan = coordinator.planSet({
    actor: lead, operationKey: planOp, payloadHash: hashPayload({ plan: true }),
    input: {
      objective: 'deliver', constraints: [],
      criteria: [{ criterionId: 'CG', description: 'done', required: true, evidenceRequired: false }],
      tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
      reason: 'plan',
    },
  })
  const batchOp = deriveOperationKey({ kind: 'batch', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'br', callId: 'bc' })
  const batch = coordinator.batchDefine({
    actor: lead, operationKey: batchOp, payloadHash: hashPayload({ batch: true }),
    input: {
      planRevision: plan.revision, taskIds: ['T1'], objective: 'work', constraints: [],
      criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }], reason: 'batch',
    },
  })
  const handoffOp = deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'hr', callId: 'hc' })
  const acceptance = await coordinator.prepareHandoff({
    actor: lead,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: {
      operationKey: handoffOp, payloadHash: hashPayload({ handoff: true }), rootCallId: 'hr', callId: 'hc',
    },
  })
  await coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  const sidekick = {
    leadSessionId: LEAD,
    sessionId: acceptance.activation!.sessionId,
    role: 'sidekick' as const,
    epoch: coordinator.authorityOf('lead')!.epoch,
  }
  const running = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'rr', callId: 'rc' })
  coordinator.taskProgress({ actor: sidekick, operationKey: running, payloadHash: hashPayload({ running: true }), input: { taskId: 'T1', status: 'running' } })
  const implemented = deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ir', callId: 'ic' })
  coordinator.taskProgress({ actor: sidekick, operationKey: implemented, payloadHash: hashPayload({ implemented: true }), input: { taskId: 'T1', status: 'implemented' } })
  const report = await coordinator.prepareHandoff({
    actor: sidekick,
    input: { kind: 'complete', message: 'done' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: { operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'cr', callId: 'cc' }), payloadHash: hashPayload({ complete: true }), rootCallId: 'cr', callId: 'cc' },
  })
  await coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
  const reportActivation = coordinator.snapshot(LEAD).activations.at(-1)!
  await coordinator.settleActivation({ leadSessionId: LEAD, activationId: reportActivation.activationId, report: '', stopReason: 'normal' })
  const acceptOp = deriveOperationKey({ kind: 'accept', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'ar', callId: 'ac' })
  coordinator.acceptBatch({
    actor: { ...lead, epoch: coordinator.authorityOf('lead')!.epoch },
    operationKey: acceptOp,
    payloadHash: hashPayload({ accept: true }),
    input: {
      batchId: batch.batchId, expectedBatchRevision: 1, verdict: 'pass',
      criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'verified' }],
    },
  })
  // Downgrade to the pre-generation legacy shape.
  sql(world, "UPDATE plan_tasks SET content_revision = NULL, status = 'accepted' WHERE plan_task_id = 'T1'")
  sql(world, "UPDATE acceptances SET task_content_json = NULL WHERE kind = 'batch'")
  return { world, planId: plan.planId, batchId: batch.batchId, userTaskId, sessionId: String(sidekick.sessionId) }
}

function taskStatus(world: Mounted, planId: string): string {
  return world.coordinator.qualifiedPlanTasks(LEAD, planId)[0]!.status
}

describe('legacy batch acceptance qualification', () => {
  it('qualifies a continuous legacy batch pass', async () => {
    const legacy = await legacyBatch()
    expect(taskStatus(legacy.world, legacy.planId)).toBe('accepted')
  })

  it('rejects a legacy pass from another source, plan, revision or generation', async () => {
    const source = await legacyBatch()
    sql(source.world, "UPDATE acceptances SET source_session_id = 'other' WHERE kind = 'batch'")
    expect(taskStatus(source.world, source.planId)).toBe('pending')
    const plan = await legacyBatch()
    sql(plan.world, "UPDATE acceptances SET plan_id = 'other-plan' WHERE kind = 'batch'")
    expect(taskStatus(plan.world, plan.planId)).toBe('pending')
    const revision = await legacyBatch()
    sql(revision.world, "UPDATE acceptances SET batch_revision = 99 WHERE kind = 'batch'")
    expect(taskStatus(revision.world, revision.planId)).toBe('pending')
    const planRevision = await legacyBatch()
    sql(planRevision.world, "UPDATE acceptances SET plan_revision = 9 WHERE kind = 'batch'")
    expect(taskStatus(planRevision.world, planRevision.planId)).toBe('pending')
    const generation = await legacyBatch()
    sql(generation.world, 'UPDATE acceptances SET task_content_json = ? WHERE kind = \'batch\'', JSON.stringify([{ taskId: 'T1', contentRevision: 5 }]))
    expect(taskStatus(generation.world, generation.planId)).toBe('pending')
  })

  it('rejects a v12 content subset that does not prove the current generation', async () => {
    const unproven = await legacyBatch()
    sql(unproven.world, 'UPDATE plan_tasks SET content_revision = 5')
    sql(unproven.world, 'UPDATE acceptances SET task_content_json = ? WHERE kind = \'batch\'', JSON.stringify([{ taskId: 'T1', contentRevision: 4 }]))
    expect(taskStatus(unproven.world, unproven.planId)).toBe('pending')
    const tooNew = await legacyBatch()
    sql(tooNew.world, 'UPDATE plan_tasks SET content_revision = 5')
    sql(tooNew.world, 'UPDATE acceptances SET task_content_json = ? WHERE kind = \'batch\'', JSON.stringify([{ taskId: 'T1', contentRevision: 5 }]))
    expect(taskStatus(tooNew.world, tooNew.planId)).toBe('pending')
    const snapshotMismatch = await legacyBatch()
    sql(snapshotMismatch.world, 'UPDATE plan_tasks SET content_revision = 1, title = \'changed\'')
    sql(snapshotMismatch.world, 'UPDATE acceptances SET task_content_json = ? WHERE kind = \'batch\'', JSON.stringify([{ taskId: 'T1', contentRevision: 1 }]))
    expect(taskStatus(snapshotMismatch.world, snapshotMismatch.planId)).toBe('pending')
  })

  it('rejects a legacy NULL-generation row whose content differs from the batch snapshot (M12b)', async () => {
    const legacy = await legacyBatch()
    const row = legacy.world.database.prepare("SELECT content_revision, status FROM plan_tasks WHERE plan_task_id = 'T1'").get() as { readonly content_revision: null; readonly status: string }
    expect(row.content_revision).toBeNull()
    expect(row.status).toBe('accepted')
    // Without a generation, the snapshot comparison is the only proof; changing
    // the content must withdraw the legacy qualification.
    sql(legacy.world, "UPDATE plan_tasks SET title = 'tampered legacy title' WHERE plan_task_id = 'T1'")
    expect(taskStatus(legacy.world, legacy.planId)).toBe('pending')
  })

  it('rejects a legacy record whose generation contract is ambiguous or discontinuous', async () => {
    const ambiguous = await legacyBatch()
    sql(ambiguous.world, 'UPDATE plan_tasks SET content_revision = 5')
    expect(taskStatus(ambiguous.world, ambiguous.planId)).toBe('pending')
    const discontinuous = await legacyBatch()
    sql(discontinuous.world, "UPDATE plans SET revision = 2 WHERE plan_id = ?", discontinuous.planId)
    expect(taskStatus(discontinuous.world, discontinuous.planId)).toBe('pending')
    const missingPlan = await legacyBatch()
    missingPlan.world.database.prepare('DELETE FROM plans').run()
    expect(taskStatus(missingPlan.world, missingPlan.planId)).toBe('pending')
  })

  it('rejects a historical conclusion whose criteria or evidence no longer validate', async () => {
    const criteria = await legacyBatch()
    sql(criteria.world, 'UPDATE batch_revisions SET criteria_json = ?', JSON.stringify([{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: true }]))
    expect(taskStatus(criteria.world, criteria.planId)).toBe('pending')
    const missingEvidence = await legacyBatch()
    sql(missingEvidence.world, 'UPDATE acceptances SET criteria_json = ? WHERE kind = \'batch\'', JSON.stringify([{ criterionId: 'B1', result: 'pass', evidenceRefs: [mintRef(referenceScopeOf('lead'), 'ev-missing')], explanation: null }]))
    expect(taskStatus(missingEvidence.world, missingEvidence.planId)).toBe('pending')
    const failedEvidence = await legacyBatch()
    const ref = mintRef(referenceScopeOf('lead'), 'ev-failed')
    failedEvidence.world.store.transaction(LEAD, tx => tx.insertToolEvidence({
      leadSessionId: LEAD, evidenceId: 'ev-failed', nativeSessionId: brandAs<'NativeSessionId'>(failedEvidence.sessionId), nativeCallId: 'call-ev-failed',
      rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
      toolName: 'fixture', category: 'work', argumentsJson: '{}', resultJson: '"err"', errorText: null,
      resultStatus: 'error', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'sidekick',
      userTaskId: brandAs<'UserTaskId'>(failedEvidence.userTaskId), batchId: brandAs<'BatchId'>(failedEvidence.batchId),
      activationId: null, originKnown: true, causalVerified: true, observedPlanRevision: 1,
      createdAt: 'now', updatedAt: 'now',
    }))
    sql(failedEvidence.world, 'UPDATE acceptances SET criteria_json = ? WHERE kind = \'batch\'', JSON.stringify([{ criterionId: 'B1', result: 'pass', evidenceRefs: [ref], explanation: null }]))
    expect(taskStatus(failedEvidence.world, failedEvidence.planId)).toBe('pending')
  })

  it('does not qualify a legacy acceptance without a judged batch revision', async () => {
    const legacy = await legacyBatch()
    sql(legacy.world, 'UPDATE acceptances SET batch_revision = NULL WHERE kind = \'batch\'')
    expect(taskStatus(legacy.world, legacy.planId)).toBe('pending')
  })

  it('does not qualify an implemented Lead task without an implementation batch', async () => {
    const legacy = await legacyBatch()
    sql(legacy.world, "UPDATE plan_tasks SET assignee = 'lead', status = 'implemented', content_revision = 5")
    expect(taskStatus(legacy.world, legacy.planId)).toBe('pending')
  })
})
