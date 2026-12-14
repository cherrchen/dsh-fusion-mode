/**
 * The client-facing plan, batch and acceptance projection of one domain.
 *
 * `view()` is the bounded read model the browser renders, so the oracle is the
 * exact denormalised record: plan criteria and task statuses, the active (or
 * most recent) batch and the last five acceptance conclusions with their failed
 * and unverified criteria. Durable rows are written through the real service /
 * coordinator against a real SQLite file; the acceptance history is seeded by
 * its own durable write so the bounded tail and both verdict arms are real.
 *
 * @module tests/unit/m8e-service-plan-view
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  brandAs,
  FUSION_MODE_ID,
  type AcceptanceRecord,
  type CriterionInput,
  type OperationKey,
} from '../../packages/contracts/src/index.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'

const LEAD = 'lead-plan-view'

/**
 * The durable store behind the coordinator: the test seam that seeds an
 * acceptance history the plan/batch tools themselves cannot produce quickly.
 */
interface CoordinatorStoreSeam {
  readonly store: {
    transaction(lead: unknown, body: (tx: { insertAcceptance(record: unknown): void }) => void): void
    readonly db: { prepare(sql: string): { run(...args: unknown[]): unknown } }
  }
}

/** One native operation identity of a plan/batch write. */
function operation(seed: string, kind: string, lead = LEAD): { operationKey: OperationKey; payloadHash: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: lead, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }),
  }
}

const PLAN_CRITERIA: readonly CriterionInput[] = [
  { criterionId: 'G1', description: 'the goal is delivered', required: true, evidenceRequired: false },
]

const BATCH_CRITERIA: readonly CriterionInput[] = [
  { criterionId: 'B1', description: 'the batch work is done', required: true, evidenceRequired: false },
]

/** Open one user task on a freshly ensured domain. */
function openTask(harness: FusionHarness, lead: string, message = 'deliver the increment'): string {
  const coordinator = harness.service.coordinator!
  const id = coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    nativeMessageId: 'native-' + message,
    text: message,
  })
  if (id === null) throw new Error('expected an open user task')
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return String(id)
}

/** Create the formal plan and its first batch of one domain. */
function planAndBatch(harness: FusionHarness, actor: TrustedActor, seed: string): { planId: string; batchId: string } {
  const service = harness.service
  const planOperation = operation('plan-' + seed, 'plan', String(actor.leadSessionId))
  const plan = service.planSet(actor, {
    objective: 'ship the increment',
    constraints: ['no regressions'],
    criteria: PLAN_CRITERIA,
    tasks: [
      { taskId: 'T1', title: 'implement', description: 'implement the part', assignee: 'sidekick', dependsOn: [], criteria: [] },
      { taskId: 'T2', title: 'verify', description: 'verify the part', assignee: 'lead', dependsOn: ['T1'], criteria: [] },
    ],
    reason: 'initial plan',
  }, planOperation.operationKey, planOperation.payloadHash)
  const batchOperation = operation('batch-' + seed, 'batch', String(actor.leadSessionId))
  const batch = service.batchDefine(actor, {
    planRevision: plan.revision,
    taskIds: ['T1'],
    objective: 'implement T1',
    constraints: ['keep it small'],
    criteria: BATCH_CRITERIA,
    reason: 'first batch',
  }, batchOperation.operationKey, batchOperation.payloadHash)
  return { planId: plan.planId, batchId: batch.batchId }
}

/** Write one durable acceptance row straight into the domain store. */
function insertAcceptance(harness: FusionHarness, lead: string, record: {
  readonly acceptanceId: string
  readonly kind: AcceptanceRecord['kind']
  readonly userTaskId: string
  readonly batchId: string | null
  readonly criteria: AcceptanceRecord['criteria']
  readonly createdAt: string
}): void {
  const coordinator = harness.service.coordinator as unknown as CoordinatorStoreSeam
  coordinator.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
    tx.insertAcceptance({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      acceptanceId: record.acceptanceId,
      kind: record.kind,
      userTaskId: brandAs<'UserTaskId'>(record.userTaskId),
      batchId: record.batchId === null ? null : brandAs<'BatchId'>(record.batchId),
      planId: null,
      planRevision: 1,
      batchRevision: null,
      revision: 1,
      verdict: record.criteria.some(criterion => criterion.result === 'fail') ? 'fail' : 'pass',
      criteria: record.criteria,
      note: null,
      summary: null,
      operationKey: null,
      payloadHash: null,
      sourceSessionId: brandAs<'NativeSessionId'>(lead),
      createdAt: record.createdAt,
    })
  })
}

describe('view plan and acceptance projection', () => {
  it('renders the plan, its batch and the newest five acceptance conclusions', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead: Agent = await harness.createLead(LEAD)
      const userTaskId = openTask(harness, LEAD)
      const actor = harness.service.actorOf(lead, 'lead')
      const { planId, batchId } = planAndBatch(harness, actor, 'view')

      // Older conclusions beyond the bounded tail plus one broken newest one.
      for (let index = 0; index < 5; index += 1) {
        insertAcceptance(harness, LEAD, {
          acceptanceId: 'accept-old-' + String(index),
          kind: 'batch',
          userTaskId,
          batchId,
          criteria: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [], explanation: null }],
          createdAt: '2026-01-01T00:00:0' + String(index) + '.000Z',
        })
      }
      insertAcceptance(harness, LEAD, {
        acceptanceId: 'accept-newest',
        kind: 'global',
        userTaskId,
        batchId: null,
        criteria: [
          { criterionId: 'G1', result: 'fail', evidenceRefs: [], explanation: 'the goal is not met' },
          { criterionId: 'G2', result: 'unverified', evidenceRefs: [], explanation: null },
          { criterionId: 'G3', result: 'pass', evidenceRefs: [], explanation: 'verified' },
        ],
        createdAt: '2026-01-01T00:00:09.000Z',
      })
      // A conclusion of another user task never leaks into this projection.
      insertAcceptance(harness, LEAD, {
        acceptanceId: 'accept-foreign',
        kind: 'global',
        userTaskId: 'other-task',
        batchId: null,
        criteria: [],
        createdAt: '2026-01-01T00:00:10.000Z',
      })

      const view = harness.service.view(LEAD)
      expect(view.modeId).toBe(FUSION_MODE_ID)
      expect(view.plan.userTaskId).toBe(userTaskId)
      expect(view.plan.plan).toEqual({
        planId,
        revision: 1,
        objective: 'ship the increment',
        status: 'active',
        criteria: [{ criterionId: 'G1', description: 'the goal is delivered', required: true }],
        tasks: [
          { taskId: 'T1', title: 'implement', assignee: 'sidekick', status: 'pending', revision: 1 },
          { taskId: 'T2', title: 'verify', assignee: 'lead', status: 'pending', revision: 1 },
        ],
      })
      expect(view.plan.batch).toEqual({
        batchId,
        revision: 1,
        status: 'planned',
        objective: 'implement T1',
        taskIds: ['T1'],
        sidekickSessionId: null,
      })
      expect(view.plan.acceptance.map(record => record.acceptanceId)).toEqual([
        'accept-newest',
        'accept-old-4',
        'accept-old-3',
        'accept-old-2',
        'accept-old-1',
      ])
      expect(view.plan.acceptance[0]).toEqual({
        acceptanceId: 'accept-newest',
        kind: 'global',
        batchId: null,
        verdict: 'fail',
        failedCriteria: ['G1'],
        unverifiedCriteria: ['G2'],
        createdAt: '2026-01-01T00:00:09.000Z',
      })
      expect(view.plan.acceptance[1]!.batchId).toBe(batchId)

      // The batch fallback is the newest batch of the active task.
      expect(view.roles[0]).toEqual({ role: 'lead', sessionId: LEAD, activity: 'idle' })
    } finally {
      await harness.dispose()
    }
  })

  it('renders an empty plan when the domain has no active user task', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const empty = harness.service.view('lead-without-task')
      expect(empty.plan).toEqual({ userTaskId: null, plan: null, batch: null, acceptance: [] })
      expect(empty.modeId).toBe(FUSION_MODE_ID)
    } finally {
      await harness.dispose()
    }
  })

  it('falls back to the newest batch and hides the plan when the active task was cleared', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      openTask(harness, LEAD)
      const actor = harness.service.actorOf(lead, 'lead')
      const { batchId } = planAndBatch(harness, actor, 'cleared')
      const seam = harness.service.coordinator as unknown as CoordinatorStoreSeam
      // A durable task close clears the active task while the batch rows stay.
      seam.store.db.prepare('UPDATE collaborations SET active_user_task_id = NULL WHERE lead_session_id = ?').run(LEAD)
      const view = harness.service.view(LEAD)
      expect(view.plan.userTaskId).toBeNull()
      expect(view.plan.plan).toBeNull()
      expect(view.plan.batch?.batchId).toBe(batchId)
      expect(view.plan.acceptance).toEqual([])
    } finally {
      await harness.dispose()
    }
  })
})

describe('view of a delegated batch', () => {
  it('projects the reserved Sidekick Session and the active batch', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      openTask(harness, LEAD)
      const actor = harness.service.actorOf(lead, 'lead')
      const { batchId } = planAndBatch(harness, actor, 'delegated')
      const coordinator = harness.service.coordinator!
      const handoff = await coordinator.prepareHandoff({
        actor,
        input: { kind: 'delegate', strategy: 'fresh', batchId, message: 'implement the batch' },
        route: { provider: 'mock', model: 'mock-sidekick' },
        context: { ...operation('delegate', 'handoff'), rootCallId: 'root-delegate', callId: 'call-delegate' },
      })
      const sidekickSessionId = String(handoff.targetSessionId)
      const view = harness.service.view(LEAD)
      expect(view.plan.batch?.batchId).toBe(batchId)
      expect(view.plan.batch?.sidekickSessionId).toBe(sidekickSessionId)
      expect(view.roles.map(role => ({ role: role.role, sessionId: role.sessionId }))).toEqual([
        { role: 'lead', sessionId: LEAD },
        { role: 'sidekick', sessionId: sidekickSessionId },
      ])
      // The reserved Session has no resident Agent, so its activity is honest.
      expect(view.roles[1]!.activity).toBe('ended')
    } finally {
      await harness.dispose()
    }
  })
})
