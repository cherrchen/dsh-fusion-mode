/**
 * M8-E white-box defensive-contract oracles for the coordinator.
 *
 * TypeScript `private` is a compile-time modifier, so these tests invoke the
 * real private methods directly through a cast with crafted durable states that
 * the public command surface cannot construct. The coordinator implementation is
 * never mocked or replaced; only its store/transaction boundary is provided a
 * minimal fake whose values violate one persistence-schema invariant, so the
 * defensive guard itself is the unit under test.
 *
 * @module tests/unit/m8e-coordinator-whitebox.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FUSION_MODE_ID,
  brandAs,
  type BatchDefineOutput,
  type BatchDefineInput,
  type BatchRecord,
  type BatchTaskSnapshot,
  type CollaborationRecord,
  type CriterionResultRecord,
  type HandoffAcceptance,
  type LeadSessionId,
  type PlanSetInput,
  type PlanSetOutput,
  type PlanTaskRecord,
  type RoleBindingRecord,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, type FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

/** One callable view of the real coordinator's private members. */
type Whitebox = Record<string, (...args: readonly unknown[]) => unknown>

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
  readonly whitebox: Whitebox
  readonly internals: Record<string, unknown>
}

const mounted: Mounted[] = []
const LEAD = brandAs<'LeadSessionId'>('lead')

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-whitebox-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: 'fusion-sidekick',
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const result = {
    dir,
    database,
    store,
    coordinator,
    whitebox: coordinator as unknown as Whitebox,
    internals: coordinator as unknown as Record<string, unknown>,
  }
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

function operation(seed: string, kind: string): { operationKey: OperationKeyValue; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }), rootCallId: 'root-' + seed, callId: 'call-' + seed,
  }
}

type OperationKeyValue = ReturnType<typeof deriveOperationKey>


function collaborationOf(overrides: Partial<CollaborationRecord> = {}): CollaborationRecord {
  return {
    leadSessionId: LEAD, enabled: true, stateVersion: 1, seq: 1, epoch: 1, phase: 'lead-active',
    ownerSessionId: brandAs<'NativeSessionId'>('lead'), activeUserTaskId: null, activeBatchId: null,
    pendingHandoffId: null, stopRequested: false, pauseRequested: false, stopReason: null, pauseReason: null,
    convergence: 'idle', convergenceReason: null, reasonCode: null, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function bindingOf(overrides: Partial<RoleBindingRecord> = {}): RoleBindingRecord {
  return {
    leadSessionId: LEAD, nativeSessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', userTaskId: null,
    batchId: null, activationId: null, route: {}, lifecycle: 'live', boundAt: 'now', endedAt: null, ...overrides,
  }
}

function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  return undefined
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
    criteria: [{ criterionId: 'B1', description: 'done', required: true, evidenceRequired: false }], reason: 'batch', ...overrides,
  }
}

function batchDefine(world: Mounted, actor: TrustedActor, seed: string, input: BatchDefineInput): BatchDefineOutput {
  const op = operation(seed, 'batch')
  return world.coordinator.batchDefine({ actor, operationKey: op.operationKey, payloadHash: op.payloadHash, input })
}

function handoff(world: Mounted, actor: TrustedActor, seed: string, input: { kind: 'delegate'; strategy: 'fresh'; message: string; batchId?: string }, route = { provider: 'mock', model: 'mock-sidekick' }): Promise<HandoffAcceptance> {
  return world.coordinator.prepareHandoff({ actor, input, route, context: operation(seed, 'handoff') })
}

async function liveBatch(world: Mounted): Promise<{ lead: TrustedActor; planId: string; batchId: string; sessionId: string; activationId: string }> {
  const lead = actorAt(world)
  world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await handoff(world, lead, 'delegate', { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' })
  await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: LEAD, activationId: acceptance.activation!.activationId, receipt: 'r' })
  return { lead, planId: plan.planId, batchId: batch.batchId, sessionId: String(acceptance.activation!.sessionId), activationId: String(acceptance.activation!.activationId) }
}

describe('observeLeadSession cross-domain binding (defensive contract)', () => {
  it('throws when the transaction returns a binding of another domain', () => {
    const world = mount()
    const fakeStore = {
      getCollaboration: (id: string) => id === 'lead' || id === 'session' ? collaborationOf() : undefined,
      listRoleBindings: () => [] as readonly RoleBindingRecord[],
      listCollaborations: () => [] as readonly CollaborationRecord[],
      transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
        collaboration: () => collaborationOf(),
        bindingBySession: () => bindingOf({ leadSessionId: brandAs<'LeadSessionId'>('other'), nativeSessionId: brandAs<'NativeSessionId'>('session') }),
      } as unknown as FusionTransaction),
    }
    const coordinator = new FusionCoordinator({ store: fakeStore as unknown as FusionStore })
    expect(() => coordinator.observeLeadSession({
      leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('session'), preset: FUSION_MODE_ID,
      parentSessionId: undefined, source: 'startup', route: undefined,
    })).toThrowError(expect.objectContaining({ code: 'NOT_AUTHORIZED' }))
    void world
  })

  it('throws when the observed Session is not the recorded Lead of the same domain', () => {
    const coordinator = new FusionCoordinator({
      store: {
        getCollaboration: (id: string) => id === 'lead' || id === 'session' ? collaborationOf() : undefined,
        listRoleBindings: () => [] as readonly RoleBindingRecord[],
        listCollaborations: () => [] as readonly CollaborationRecord[],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => collaborationOf(),
          bindingBySession: () => bindingOf({ nativeSessionId: brandAs<'NativeSessionId'>('session') }),
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(() => coordinator.observeLeadSession({
      leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('session'), preset: FUSION_MODE_ID,
      parentSessionId: undefined, source: 'startup', route: undefined,
    })).toThrowError(expect.objectContaining({ code: 'NOT_AUTHORIZED' }))
  })
})

describe('projection map inconsistencies (defensive contract)', () => {
  it('refuses execution for a bound Session whose domain authority is missing', () => {
    const coordinator = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const internals = coordinator as unknown as {
      bindingsBySession: Map<string, RoleBindingRecord>
      authorities: Map<string, unknown>
    }
    internals.bindingsBySession.set('bound', bindingOf({ nativeSessionId: brandAs<'NativeSessionId'>('bound') }))
    expect(coordinator.evaluateExecution('bound')).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })
  })

  it('refuses an approval for a Sidekick whose domain authority is missing', () => {
    const coordinator = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const internals = coordinator as unknown as {
      bindingsBySession: Map<string, RoleBindingRecord>
      authorities: Map<string, unknown>
    }
    internals.bindingsBySession.set('bound', bindingOf({ nativeSessionId: brandAs<'NativeSessionId'>('bound'), role: 'sidekick' }))
    expect(coordinator.evaluateApprovalRequest('bound')).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })
  })
})

describe('claimSidekickSession invariant breaches (defensive contract)', () => {
  const activation = {
    leadSessionId: LEAD,
    activationId: brandAs<'ActivationId'>('act-1'),
    nativeSessionId: brandAs<'NativeSessionId'>('session'),
    sourceSessionId: brandAs<'NativeSessionId'>('lead'),
    role: 'sidekick' as const,
    strategy: 'fresh' as const,
    route: { provider: 'mock', model: 'm' },
    continuationId: null,
    userTaskId: null,
    batchId: brandAs<'BatchId'>('batch-1'),
    handoffId: brandAs<'HandoffId'>('handoff-1'),
    epoch: 1,
    contextSnapshotId: null,
    state: 'prepared' as const,
    createdAt: 'now',
    updatedAt: 'now',
  }
  const request = {
    sessionId: brandAs<'NativeSessionId'>('session'),
    sessionPreset: 'fusion-sidekick',
    parentSessionId: 'lead',
    expectedPreset: null,
    source: 'startup' as const,
  }

  it('returns undefined when the transaction has no collaboration', () => {
    const coordinator = new FusionCoordinator({
      store: {
        findActivationBySession: () => activation,
        getCollaboration: () => undefined,
        listRoleBindings: () => [] as readonly RoleBindingRecord[],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => undefined,
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(coordinator.claimSidekickSession(request)).toBeUndefined()
  })

  it('returns undefined when the activation row vanished or changed identity', () => {
    const coordinator = new FusionCoordinator({
      store: {
        findActivationBySession: () => activation,
        getCollaboration: () => undefined,
        listRoleBindings: () => [] as readonly RoleBindingRecord[],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => collaborationOf(),
          activationBySession: () => ({ ...activation, activationId: brandAs<'ActivationId'>('other') }),
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(coordinator.claimSidekickSession(request)).toBeUndefined()
  })

  it('returns undefined when the verified binding vanished inside the transaction', () => {
    let bindingReads = 0
    const coordinator = new FusionCoordinator({
      store: {
        findActivationBySession: () => activation,
        getCollaboration: () => undefined,
        listRoleBindings: () => [] as readonly RoleBindingRecord[],
        listCollaborations: () => [] as readonly CollaborationRecord[],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => collaborationOf(),
          activationBySession: () => activation,
          bindingBySession: () => {
            bindingReads += 1
            return bindingReads === 1
              ? bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('session'), activationId: brandAs<'ActivationId'>('act-1'), batchId: brandAs<'BatchId'>('batch-1') })
              : undefined
          },
          updateRoleBindingIdentity: () => {},
          updateCollaboration: () => {},
          insertAuditEvent: () => {},
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(coordinator.claimSidekickSession(request)).toBeUndefined()
    expect(bindingReads).toBe(2)
  })
})

describe('actor-scope and identity helpers (defensive contract)', () => {
  it('refuses an actor whose declared domain differs from the collaboration', () => {
    const world = mount()
    const tx = { bindingBySession: () => bindingOf() } as unknown as FusionTransaction
    expect(errorCodeOf(() => world.whitebox.actorBinding!(
      tx,
      { leadSessionId: brandAs<'LeadSessionId'>('other'), sessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', epoch: 1 },
      collaborationOf(),
    ))).toBe('NOT_AUTHORIZED')
  })

  it('refuses a binding that names another collaboration domain', () => {
    const world = mount()
    const tx = { bindingBySession: () => bindingOf({ leadSessionId: brandAs<'LeadSessionId'>('other') }) } as unknown as FusionTransaction
    expect(errorCodeOf(() => world.whitebox.actorBinding!(
      tx,
      { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', epoch: 1 },
      collaborationOf(),
    ))).toBe('NOT_AUTHORIZED')
  })

  it('reports a terminal activation as no longer pending during a claim', () => {
    const world = mount()
    const activation = {
      leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act'), nativeSessionId: brandAs<'NativeSessionId'>('s'),
      sourceSessionId: brandAs<'NativeSessionId'>('lead'), role: 'sidekick', strategy: 'fresh', route: {},
      continuationId: null, userTaskId: null, batchId: null, handoffId: null, epoch: 1,
      contextSnapshotId: null, state: 'delivered', createdAt: 'now', updatedAt: 'now',
    }
    const reason = world.whitebox.identityMismatch!(
      collaborationOf(),
      activation,
      { sessionId: brandAs<'NativeSessionId'>('s'), sessionPreset: undefined, parentSessionId: 'lead', expectedPreset: null, source: 'startup' },
      bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('s') }),
    )
    expect(reason).toContain('not pending')
  })

  it('does not write an audit row when the aggregate is absent', () => {
    const world = mount()
    expect(() => world.whitebox.appendAudit!(
      { collaboration: () => undefined } as unknown as FusionTransaction,
      'event', null, null, {},
    )).not.toThrow()
  })
})

describe('resume delivery confirmation invariant breaches (defensive contract)', () => {
  it('refuses when the collaboration row is missing', () => {
    const coordinator = new FusionCoordinator({
      store: {
        findActivationDomain: () => LEAD,
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => undefined,
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>('act'))).toMatchObject({ allowed: false })
  })

  it('refuses when the activation row is missing', () => {
    const coordinator = new FusionCoordinator({
      store: {
        findActivationDomain: () => LEAD,
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body({
          collaboration: () => collaborationOf({ phase: 'sidekick-active' }),
          activationById: () => undefined,
        } as unknown as FusionTransaction),
      } as unknown as FusionStore,
    })
    expect(coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>('act'))).toMatchObject({ allowed: false, reason: 'the activation is missing' })
  })
})

describe('dependency and legacy batch guards (defensive contract)', () => {
  it('refuses a batch whose dependency row was deleted after the plan froze', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    planSet(world, lead, 'plan', planInput({
      tasks: [
        { taskId: 'T1', title: 'one', description: 'one', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'T2', title: 'dep', description: 'dep', assignee: 'sidekick', dependsOn: [], criteria: [] },
        { taskId: 'D1', title: 'dep', description: 'dep', assignee: 'sidekick', dependsOn: ['T2'], criteria: [] },
      ],
    }))
    sql(world, "DELETE FROM plan_tasks WHERE plan_task_id = 'T2'")
    expect(errorCodeOf(() => batchDefine(world, lead, 'batch', batchInput({ planRevision: 1, taskIds: ['D1'] })))).toBe('INVALID_ARGUMENT')
  })

  it('returns undefined when a frozen batch revision lost its task member', () => {
    const world = mount()
    const task: PlanTaskRecord = {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [], status: 'pending',
      revision: 1, contentRevision: null, position: 0, supersededBy: null, updatedAt: 'now',
    }
    const snapshot: BatchTaskSnapshot = {
      taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [],
    }
    const batch: BatchRecord = {
      leadSessionId: LEAD, batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'),
      planId: 'plan-1', planRevision: 1, revision: 1, objective: 'work', constraints: [], criteria: [], taskIds: ['T1'],
      sidekickSessionId: null, status: 'planned', definitionKind: 'formal', reason: null, createdAt: 'now', updatedAt: 'now',
    }
    const frozen = { planRevision: 1, tasks: [{ ...snapshot, title: 'different' }] }
    const tx = { batchRevision: () => frozen } as unknown as FusionTransaction
    expect(world.whitebox.batchContentGeneration!(tx, task, snapshot, batch)).toBeUndefined()
  })

  it('returns without a plan refresh when the plan row is gone', () => {
    const world = mount()
    const tx = { plan: () => undefined } as unknown as FusionTransaction
    expect(() => world.whitebox.refreshPlanStatusTx!(
      tx, 'plan-1', brandAs<'UserTaskId'>('ut-1'), 'now',
    )).not.toThrow()
  })
})

describe('repair supplement direct contract', () => {
  function repairState(world: Mounted, _lead: TrustedActor): { tx: FusionTransaction; collaboration: CollaborationRecord; binding: RoleBindingRecord; batch: BatchRecord } {

    const collaboration = world.store.getCollaboration(LEAD)!
    const binding = world.store.listRoleBindings(LEAD).find(entry => entry.role === 'lead')!
    const batch = world.store.listBatches(LEAD)[0]!
    return { tx: undefined as unknown as FusionTransaction, collaboration, binding, batch }
  }

  it('refuses a different payload for an already recorded repair operation and returns on an exact replay', () => {
    const world = mount()
    const lead = actorAt(world)
    world.coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: lead.sessionId, nativeMessageId: 'native', text: 'objective' })
    const plan = planSet(world, lead, 'plan', planInput())
    batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const state = repairState(world, lead)
    const run = (facts: string, hash: string) => world.store.transaction(LEAD, tx => world.whitebox.recordRepairSupplementTx!(
      tx, state.collaboration, state.binding, state.batch,
      { facts }, brandAs<'OperationKey'>('repair-op'), hash, 'acceptance-1',
    ))
    expect(() => run('first fact', 'hash-a')).not.toThrow()
    expect(errorCodeOf(() => run('different fact', 'hash-b'))).toBe('CONFLICT')
    // An exact replay of the recorded payload is a no-op.
    const supplements = world.store.listRepairSupplements(LEAD)
    expect(supplements).toHaveLength(1)
    expect(() => run('first fact', 'hash-a')).not.toThrow()
    expect(world.store.listRepairSupplements(LEAD)).toHaveLength(1)
  })
})

describe('acceptance repair-on-fail guard', () => {
  async function reviewable(): Promise<{ world: Mounted; batchId: string }> {
    const world = mount()
    const live = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const runningOp = operation('running', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: runningOp.operationKey, payloadHash: runningOp.payloadHash, input: { taskId: 'T1', status: 'running' } })
    const implementedOp = operation('implemented', 'progress')
    world.coordinator.taskProgress({ actor: sidekick, operationKey: implementedOp.operationKey, payloadHash: implementedOp.payloadHash, input: { taskId: 'T1', status: 'implemented' } })
    const reportOp = operation('report', 'handoff')
    const report = await world.coordinator.prepareHandoff({
      actor: sidekick,
      input: { kind: 'complete', message: 'done' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: reportOp,
    })
    await world.coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: report.handoffId, success: true, reason: null })
    const activation = world.coordinator.snapshot(LEAD).activations.at(-1)!
    await world.coordinator.settleActivation({ leadSessionId: LEAD, activationId: activation.activationId, report: '', stopReason: 'normal' })
    return { world, batchId: live.batchId }
  }

  it('refuses a repair supplement attached to a non-pass verdict', async () => {
    const { world, batchId } = await reviewable()
    const request = {
      actor: actorAt(world),
      operationKey: operation('accept-bogus', 'accept').operationKey,
      payloadHash: hashPayload({ bogus: true }),
      input: {
        batchId, expectedBatchRevision: 1, verdict: 'invalid' as never,
        criteriaResults: [{ criterionId: 'B1', result: 'fail' as const, explanation: 'x' }],
        repairSupplement: { facts: 'fixed' },
      },
    }
    expect(errorCodeOf(() => world.store.transaction(LEAD, tx => world.whitebox.acceptBatchTx!(tx, request)))).toBe('INVALID_ARGUMENT')
  })
})

describe('historical batch evidence re-validation (defensive contract)', () => {
  const collaboration = collaborationOf()
  const batch: BatchRecord = {
    leadSessionId: LEAD, batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'),
    planId: 'plan-1', planRevision: 1, revision: 1, objective: 'work', constraints: [], criteria: [], taskIds: ['T1'],
    sidekickSessionId: brandAs<'NativeSessionId'>('sk-1'), status: 'accepted', definitionKind: 'formal',
    reason: null, createdAt: 'now', updatedAt: 'now',
  }
  const userTask = { leadSessionId: LEAD, userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'accepted', objective: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: 'now' }

  function txWith(evidence: readonly ToolEvidenceRecord[]): FusionTransaction {
    return {
      collaboration: () => collaboration,
      userTask: () => userTask,
      toolEvidenceByRefs: () => evidence,
    } as unknown as FusionTransaction
  }

  function evidenceOf(overrides: Partial<ToolEvidenceRecord> = {}): ToolEvidenceRecord {
    return {
      leadSessionId: LEAD, evidenceId: 'ev-1', nativeSessionId: brandAs<'NativeSessionId'>('sk-1'), nativeCallId: 'call-1',
      rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
      toolName: 'fixture', category: 'work', argumentsJson: '{}', resultJson: '"ok"', errorText: null,
      resultStatus: 'success', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'sidekick',
      userTaskId: brandAs<'UserTaskId'>('ut-1'), batchId: brandAs<'BatchId'>('batch-1'), activationId: null,
      originKnown: true, causalVerified: true, observedPlanRevision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: 'now',
      ...overrides,
    }
  }

  function recordOf(ref: string, result: 'pass' | 'fail' = 'pass'): CriterionResultRecord {
    return { criterionId: 'B1', result, evidenceRefs: [ref], explanation: null }
  }

  it('returns false when the cited reference cannot be authorized', () => {
    const world = mount()
    expect(world.whitebox.batchAcceptanceEvidenceStillValid!(txWith([]), batch, [recordOf('zz~ev_1')])).toBe(false)
  })

  it('returns false when the evidence no longer belongs to the batch', () => {
    const world = mount()
    const ref = mintRef(referenceScopeOf('lead'), 'ev-1')
    expect(world.whitebox.batchAcceptanceEvidenceStillValid!(txWith([evidenceOf({ batchId: brandAs<'BatchId'>('other') })]), batch, [recordOf(ref)])).toBe(false)
  })

  it('returns false when a passing conclusion cites unsuccessful or pruned evidence', () => {
    const world = mount()
    const ref = mintRef(referenceScopeOf('lead'), 'ev-1')
    expect(world.whitebox.batchAcceptanceEvidenceStillValid!(txWith([evidenceOf({ resultStatus: 'error' })]), batch, [recordOf(ref)])).toBe(false)
    expect(world.whitebox.batchAcceptanceEvidenceStillValid!(txWith([evidenceOf({ completeness: 'pruned' })]), batch, [recordOf(ref)])).toBe(false)
  })

  it('returns true for a fully valid historical evidence chain', () => {
    const world = mount()
    const ref = mintRef(referenceScopeOf('lead'), 'ev-1')
    expect(world.whitebox.batchAcceptanceEvidenceStillValid!(txWith([evidenceOf()]), batch, [recordOf(ref)])).toBe(true)
  })
})

describe('implementation-proof identity guard', () => {
  it('never proves Sidekick implementation with no batch or Sidekick Session', () => {
    const world = mount()
    const task: PlanTaskRecord = {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [], status: 'implemented',
      revision: 1, contentRevision: 5, position: 0, supersededBy: null, updatedAt: 'now',
    }
    const tx = {
      taskProgressOf: () => [{
        leadSessionId: LEAD, operationKey: 'op', planId: 'plan-1', planTaskId: brandAs<'PlanTaskId'>('T1'),
        batchId: null, fromStatus: 'running', toStatus: 'implemented', actorSessionId: brandAs<'NativeSessionId'>('sk-1'),
        actorRole: 'sidekick', note: null, evidenceRefs: [], batchRevision: null, taskRevision: 1,
        contentRevision: 5, payloadHash: 'h', createdAt: 'now',
      }],
    } as unknown as FusionTransaction
    const withoutBatch = world.whitebox.hasCurrentImplementation!(tx, task, null)
    expect(withoutBatch).toBeFalsy()
    const openBatch = { ...batchRecord(), sidekickSessionId: null }
    expect(world.whitebox.hasCurrentImplementation!(tx, task, openBatch)).toBeFalsy()
  })

  function batchRecord(): BatchRecord {
    return {
      leadSessionId: LEAD, batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'),
      planId: 'plan-1', planRevision: 1, revision: 1, objective: 'work', constraints: [], criteria: [], taskIds: ['T1'],
      sidekickSessionId: brandAs<'NativeSessionId'>('sk-1'), status: 'active', definitionKind: 'formal',
      reason: null, createdAt: 'now', updatedAt: 'now',
    }
  }
})

describe('contradictory and default-guard arms (defensive contract)', () => {
  it('reaches the Sidekick-without-batch guard through an inconsistent transaction read', () => {
    const world = mount()
    let batchReads = 0
    const binding = {
      leadSessionId: LEAD, nativeSessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick' as const,
      userTaskId: brandAs<'UserTaskId'>('ut-1'),
      get batchId() { batchReads += 1; return batchReads <= 2 ? brandAs<'BatchId'>('batch-1') : null },
      activationId: null, route: {}, lifecycle: 'live' as const, boundAt: 'now', endedAt: null,
    }
    const collaboration = collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1'), activeUserTaskId: brandAs<'UserTaskId'>('ut-1') })
    const taskRecord = {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [], status: 'pending',
      revision: 1, contentRevision: 1, position: 0, supersededBy: null, updatedAt: 'now',
    }
    const tx = {
      collaboration: () => collaboration,
      bindingBySession: () => binding,
      taskProgressByOperationKey: () => undefined,
      batch: () => ({ batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'), revision: 1, status: 'active', planId: 'plan-1' }),
      planOfUserTask: () => ({ planId: 'plan-1', revision: 1, userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', criteria: [], objective: 'x' }),
      planTask: () => taskRecord,
    } as unknown as FusionTransaction
    const request = {
      actor: { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('progress-op'),
      payloadHash: 'payload',
      input: { taskId: 'T1', status: 'running' },
    }
    expect(errorCodeOf(() => world.whitebox.taskProgressTx!(tx, request))).toBe('NOT_AUTHORIZED')
    expect(batchReads).toBe(3)
  })

  it('reaches the unsupported-kind default through an inconsistent kind read', () => {
    const world = mount()
    let kindReads = 0
    const input = {
      get kind() {
        kindReads += 1
        return kindReads <= 2 ? 'delegate' as const : 'forced' as const
      },
      strategy: 'fresh' as const,
      message: 'x',
    }
    const binding = bindingOf({ role: 'lead', nativeSessionId: brandAs<'NativeSessionId'>('lead') })
    const collaboration = collaborationOf({ phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    const tx = {
      collaboration: () => collaboration,
      bindingBySession: () => binding,
      handoffByOperationKey: () => undefined,
    } as unknown as FusionTransaction
    const request = {
      actor: { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('lead'), role: 'lead', epoch: 1 },
      input,
      route: { provider: 'mock', model: 'm' },
      context: { operationKey: brandAs<'OperationKey'>('op'), payloadHash: 'h', rootCallId: 'r', callId: 'c' },
    }
    expect(errorCodeOf(() => world.whitebox.prepareHandoffTx!(tx, request))).toBe('INVALID_ARGUMENT')
    expect(kindReads).toBe(4)
  })
})

describe('dead plan projection helper', () => {
  it('maps every plan field and task identity', () => {
    const world = mount()
    const plan = {
      leadSessionId: LEAD, planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'), revision: 3,
      objective: 'objective', constraints: ['c'], criteria: [], status: 'active' as const, reason: 'r', createdAt: 'a', updatedAt: 'b',
    }
    const tx = {
      planTasksOf: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1') }, { planTaskId: brandAs<'PlanTaskId'>('T2') }],
    } as unknown as FusionTransaction
    expect(world.whitebox.planSetOutcomeOf!(tx, plan)).toEqual({
      planId: 'plan-1', revision: 3, status: 'active', taskIds: ['T1', 'T2'],
    })
  })
})
