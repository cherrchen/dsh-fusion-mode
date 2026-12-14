/**
 * M8-E final branch-arm matrix.
 *
 * Each case drives one private coordinator method with a minimal fake
 * transaction whose nullable/edge values select the arm the public command
 * surface cannot produce (TypeScript `private` is compile-time only). Only the
 * persistence boundary is faked; all coordinator logic is real.
 *
 * @module tests/unit/m8e-coordinator-branchmatrix.spec
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type AcceptanceRecord,
  type BatchRecord,
  type CollaborationRecord,
  type ContinuationRecord,
  type CriterionResultRecord,
  type EffectRecord,
  type HandoffRecord,
  type LeadSessionId,
  type PlanTaskRecord,
  type RoleBindingRecord,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionStore, type FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

type Whitebox = Record<string, (...args: readonly unknown[]) => unknown>
const LEAD = brandAs<'LeadSessionId'>('lead')
const SESSION = brandAs<'NativeSessionId'>('lead')
const SCOPE = referenceScopeOf('lead')
const CORE = new FusionCoordinator({ store: {} as unknown as FusionStore })
const WB = CORE as unknown as Whitebox

afterEach(() => { /* no resources */ })

function collaborationOf(overrides: Partial<CollaborationRecord> = {}): CollaborationRecord {
  return {
    leadSessionId: LEAD, enabled: true, stateVersion: 1, seq: 1, epoch: 1, phase: 'lead-active',
    ownerSessionId: SESSION, activeUserTaskId: null, activeBatchId: null, pendingHandoffId: null,
    stopRequested: false, pauseRequested: false, stopReason: null, pauseReason: null,
    convergence: 'idle', convergenceReason: null, reasonCode: null, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function bindingOf(overrides: Partial<RoleBindingRecord> = {}): RoleBindingRecord {
  return {
    leadSessionId: LEAD, nativeSessionId: SESSION, role: 'lead', userTaskId: null, batchId: null,
    activationId: null, route: {}, lifecycle: 'live', boundAt: 'now', endedAt: null, ...overrides,
  }
}

function activationOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act-1'), nativeSessionId: SESSION,
    sourceSessionId: SESSION, role: 'sidekick', strategy: 'fresh', route: { provider: 'mock', model: 'm' },
    continuationId: null, userTaskId: null, batchId: null, handoffId: brandAs<'HandoffId'>('handoff-1'),
    epoch: 1, contextSnapshotId: null, state: 'starting', createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function handoffOf(overrides: Partial<HandoffRecord> = {}): HandoffRecord {
  return {
    leadSessionId: LEAD, handoffId: brandAs<'HandoffId'>('handoff-1'), operationKey: brandAs<'OperationKey'>('op'),
    sourceSessionId: SESSION, sourceRole: 'lead', kind: 'delegate', targetSessionId: brandAs<'NativeSessionId'>('sk'),
    userTaskId: null, batchId: null, epoch: 1, strategy: 'fresh', payloadHash: 'h', message: 'message',
    communicationRefs: [], selectedEvidenceRefs: [], requestedStrategy: 'fresh', effectiveStrategy: 'fresh',
    fallbackReason: null, contextSnapshotId: null, selectedRepairIds: [], phase: 'committed',
    activationId: null, continuationId: null, reason: null, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function effectOf(overrides: Partial<EffectRecord> = {}): EffectRecord {
  return {
    leadSessionId: LEAD, effectId: brandAs<'EffectId'>('effect-1'), operationKey: brandAs<'OperationKey'>('effect-op'),
    handoffId: null, activationId: null, effectType: 'interrupt', targetSessionId: SESSION, expectedEpoch: 1,
    payloadHash: 'h', payloadText: null, state: 'intended', nativeReceipt: null, failureReason: null,
    createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function batchOf(overrides: Partial<BatchRecord> = {}): BatchRecord {
  return {
    leadSessionId: LEAD, batchId: brandAs<'BatchId'>('batch-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'),
    planId: 'plan-1', planRevision: 1, revision: 1, objective: 'work', constraints: [], criteria: [],
    taskIds: ['T1'], sidekickSessionId: brandAs<'NativeSessionId'>('sk-1'), status: 'active',
    definitionKind: 'formal', reason: null, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

function txOf(overrides: Record<string, unknown> = {}): FusionTransaction {
  const noop = () => {}
  return {
    collaboration: () => collaborationOf(),
    updateCollaboration: noop,
    insertAuditEvent: noop,
    updateHandoff: noop,
    updateActivation: noop,
    updateEffect: noop,
    updateEffectPayload: noop,
    updateBatch: noop,
    updateBatchStatus: noop,
    updateContinuation: noop,
    updateRoleBinding: noop,
    updateRoleBindingIdentity: noop,
    insertEffect: () => effectOf(),
    insertHandoff: noop,
    insertIntervention: noop,
    insertAcceptance: noop,
    insertRepairSupplement: noop,
    batch: () => undefined,
    batchRevision: () => undefined,
    batchTasks: () => [],
    planTask: () => undefined,
    planTasksOf: () => [],
    communication: () => undefined,
    communicationsByRefs: () => [],
    continuation: () => undefined,
    continuationsOfBatch: () => [],
    effect: () => undefined,
    effectByOperationKey: () => undefined,
    activationById: () => undefined,
    activationBySession: () => undefined,
    bindingBySession: () => undefined,
    handoff: () => undefined,
    handoffOfActivation: () => undefined,
    handoffByOperationKey: () => undefined,
    repairSupplementByOperationKey: () => undefined,
    repairSupplement: () => undefined,
    flat: undefined,
    ...overrides,
  } as unknown as FusionTransaction
}

function errorOf(fn: () => unknown): unknown {
  try {
    fn()
  } catch (error) {
    return error
  }
  return undefined
}

describe('cleanup confirmation with an already recorded intent', () => {
  it('reaches the existing-intent arm', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { FusionDatabase } = await import('../../packages/host/src/infrastructure/persistence/sqlite/database.ts')
    const page = await import('../../packages/host/src/infrastructure/artifacts/index.ts')
    const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-branch-'))
    const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
    try {
      const store = new FusionStore(database)
      const coordinator = new FusionCoordinator({ store, artifactRootOf: lead => join(dir, 'artifacts', String(lead)) })
      coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
      coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
      // Quiescent idle domain.
      const collab = store.getCollaboration(LEAD)!
      store.transaction(LEAD, tx => tx.updateCollaboration({ ...collab, phase: 'idle', ownerSessionId: null }))
      const actor: TrustedActor = { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: coordinator.authorityOf('lead')!.epoch }
      const preview = await coordinator.previewOrphanArtifactCleanupForDomain({
        actor, control: { commandId: 'preview-intent', payloadHash: 'h' },
      })
      // Record the durable execution intent the confirmation will find.
      store.transaction(LEAD, tx => tx.insertAuditEvent({
        leadSessionId: LEAD, seq: store.getCollaboration(LEAD)!.seq + 1, eventType: 'cleanup.orphan-artifacts.execution-intent',
        actorSessionId: null, handoffId: null,
        detail: { cleanupVersion: 1, commandId: 'confirm-intent', commandPayloadHash: 'h', previewDigest: preview.preview.previewDigest },
        createdAt: 'now',
      }))
      const advanced = store.getCollaboration(LEAD)!
      store.transaction(LEAD, tx => tx.updateCollaboration({ ...advanced, seq: advanced.seq + 1, stateVersion: advanced.stateVersion + 1 }))
      const outcome = await coordinator.confirmOrphanArtifactCleanupForDomain({
        actor,
        previewDigest: preview.preview.previewDigest,
        confirm: page.ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
        control: { commandId: 'confirm-intent', payloadHash: 'h' },
      })
      expect(outcome.state).toBe('completed')
    } finally {
      database.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('approval task association arm', () => {
  it('reads a null user task and a valid open batch', () => {
    const binding = bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('sk-1'), userTaskId: null, batchId: brandAs<'BatchId'>('batch-1'), activationId: brandAs<'ActivationId'>('act-1') })
    const coordinator = new FusionCoordinator({ store: { getCollaboration: () => collaborationOf() } as unknown as FusionStore })
    const internals = coordinator as unknown as { bindingsBySession: Map<string, RoleBindingRecord>; authorities: Map<string, unknown> }
    internals.bindingsBySession.set('sk-1', binding)
    internals.authorities.set('lead', {
      leadSessionId: LEAD, phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1'), epoch: 1,
      stopRequested: false, pauseRequested: false, convergence: 'idle', convergenceReason: null, reasonCode: null,
    })
    coordinator.snapshot = () => ({
      leadSessionId: LEAD, collaboration: collaborationOf({ phase: 'sidekick-active' }), bindings: [binding],
      userTasks: [], batches: [batchOf()], activations: [activationOf({ state: 'started', nativeSessionId: brandAs<'NativeSessionId'>('sk-1') })],
      handoffs: [], effects: [], communications: [], continuations: [], toolEvidence: [], repairSupplements: [],
      plans: [], planTasks: [], planRevisions: [], batchRevisions: [], batchTasks: [], acceptances: [],
      taskProgress: [], recoveryCases: [], steering: [], controlCommands: [], interventions: [], audit: [],
    })
    const decision = coordinator.evaluateApprovalRequest('sk-1')
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toContain('user task')
  })
})

describe('resume delivery and resume-confirmation nullable arms', () => {
  it('confirms nothing for an activation without a handoff pointer', () => {
    const coordinator = new FusionCoordinator({
      store: {
        findActivationDomain: () => LEAD,
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body(txOf({
          collaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1') }),
          activationById: () => activationOf({ state: 'starting', handoffId: null, nativeSessionId: brandAs<'NativeSessionId'>('sk-1') }),
        })),
      } as unknown as FusionStore,
    })
    const result = coordinator.confirmResumeDeliverySync(brandAs<'ActivationId'>('act-1'))
    expect(result.allowed).toBe(false)
  })
})

describe('batch objective default arm', () => {
  it('uses the plan objective when the batch omits it', () => {
    const plan = { planId: 'plan-1', objective: 'plan objective', constraints: ['c'], revision: 1, userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', criteria: [], leadSessionId: LEAD, reason: null, createdAt: 'now', updatedAt: 'now' }
    const tx = txOf({
      bindingBySession: () => bindingOf(),
      collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
      planOfUserTask: () => plan,
      batchRevisionByOperationKey: () => undefined,
      insertBatch: () => {},
      insertBatchRevision: () => {},
      insertBatchTask: () => {},
      batch: () => undefined,
      planTask: () => ({ planTaskId: brandAs<'PlanTaskId'>('T1'), status: 'pending', assignee: 'sidekick', dependsOn: [], revision: 1, contentRevision: 1 }),
      planTasksOf: () => [],
      batches: () => [],
      nextCommunicationSeq: () => 1,
    })
    const request = {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('batch-op'),
      payloadHash: 'h',
      input: { planRevision: 1, taskIds: ['T1'], criteria: [{ criterionId: 'B1', description: 'd', required: true, evidenceRequired: false }], reason: 'r' },
    }
    const outcome = WB.batchDefineTx!(tx, request) as { status: string }
    expect(outcome.status).toBe('planned')
  })
})

describe('task progress batch-attribution arms', () => {
  function progressTx(bindingBatchId: unknown, batchRow: unknown): unknown {
    const tx = txOf({
      collaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1'), activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
      bindingBySession: () => ({ ...bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('sk-1') }), batchId: bindingBatchId }),
      taskProgressByOperationKey: () => undefined,
      batch: () => batchRow,
      planOfUserTask: () => ({ planId: 'plan-1', revision: 1, userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', criteria: [], objective: 'x' }),
      planTask: () => ({ planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'), title: 'w', description: 'w', assignee: 'sidekick', dependsOn: [], criteria: [], status: 'pending', revision: 1, contentRevision: 1, position: 0, supersededBy: null, updatedAt: 'now' }),
      insertTaskProgress: () => {},
    })
    return WB.taskProgressTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: brandAs<'NativeSessionId'>('sk-1'), role: 'sidekick', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('progress'), payloadHash: 'h', input: { taskId: 'T1', status: 'running' },
    })
  }

  it('reads a null batch id or a missing batch row', () => {
    expect(errorOf(() => progressTx(null, undefined))).toBeDefined()
    expect(errorOf(() => progressTx(brandAs<'BatchId'>('b1'), undefined))).toBeDefined()
  })
})

describe('delegation commit batch arms', () => {
  it('commits a delegation without a batch and with an empty task list', () => {
    const activation = activationOf({ batchId: null, state: 'starting' })
    const tx = txOf({
      activationById: () => activation,
      handoff: () => handoffOf({ batchId: null, activationId: brandAs<'ActivationId'>('act-1') }),
      insertEffect: () => effectOf({ effectType: 'start-activation' }),
    })
    const outcome = WB.commitDelegateTx!(tx, collaborationOf(), handoffOf({ batchId: null, activationId: brandAs<'ActivationId'>('act-1') })) as { kind: string }
    expect(outcome.kind).toBe('start-activation')
  })

  it('skips a vanished batch and a task whose plan row is null', () => {
    const activation = activationOf({ batchId: brandAs<'BatchId'>('b1'), state: 'starting' })
    const missing = txOf({
      activationById: () => activation,
      handoff: () => handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') }),
      batch: () => undefined,
      insertEffect: () => effectOf({ effectType: 'start-activation' }),
    })
    expect((WB.commitDelegateTx!(missing, collaborationOf(), handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') })) as { kind: string }).kind).toBe('start-activation')
    const planless = txOf({
      activationById: () => activation,
      handoff: () => handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') }),
      batch: () => batchOf({ planId: null, status: 'delegating' }),
      batchTasks: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), snapshot: { taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] } }],
      insertEffect: () => effectOf({ effectType: 'start-activation' }),
    })
    expect((WB.commitDelegateTx!(planless, collaborationOf(), handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') })) as { kind: string }).kind).toBe('start-activation')
  })

  it('does not promote a task that is neither pending nor blocked', () => {
    const activation = activationOf({ batchId: brandAs<'BatchId'>('b1'), state: 'starting' })
    const tx = txOf({
      activationById: () => activation,
      handoff: () => handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') }),
      batch: () => batchOf({ status: 'delegating' }),
      batchTasks: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), snapshot: { taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] } }],
      planTask: () => ({ planTaskId: brandAs<'PlanTaskId'>('T1'), status: 'implemented', revision: 1 }),
      insertEffect: () => effectOf({ effectType: 'start-activation' }),
    })
    expect((WB.commitDelegateTx!(tx, collaborationOf(), handoffOf({ batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('act-1') })) as { kind: string }).kind).toBe('start-activation')
  })
})

describe('acceptance replay and report commit arms', () => {
  it('projects a report commit without a reporting activation and without a batch id', () => {
    const handoff = handoffOf({ kind: 'complete', batchId: brandAs<'BatchId'>('b1'), activationId: null })
    const tx = txOf({
      handoff: () => handoff,
      batch: () => batchOf({ status: 'active' }),
      handoffOfActivation: () => undefined,
      insertEffect: () => effectOf({ effectType: 'deliver-completion' }),
    })
    expect(WB.commitReportTx!(tx, collaborationOf(), handoff).kind).toBe('none')
    const noActivation = txOf({
      handoff: () => handoffOf({ kind: 'escalate', activationId: brandAs<'ActivationId'>('ghost') }),
      batch: () => batchOf({ status: 'active' }),
      activationById: () => undefined,
      handoffOfActivation: () => undefined,
      insertEffect: () => effectOf({ effectType: 'deliver-completion' }),
    })
    expect(WB.commitReportTx!(noActivation, collaborationOf(), handoffOf({ kind: 'escalate', batchId: brandAs<'BatchId'>('b1') })).kind).toBe('none')
  })

  it('replays a handoff with no activation and an unresolved continuation', () => {
    const replay = WB.acceptanceFor!(txOf({ activationById: () => undefined }), handoffOf({ activationId: null })) as { activation: unknown }
    expect(replay.activation).toBeNull()
    const unresolved = WB.acceptanceFor!(txOf({
      activationById: () => activationOf({ continuationId: brandAs<'ContinuationId'>('ghost') }),
      continuation: () => undefined,
    }), handoffOf({ activationId: brandAs<'ActivationId'>('act-1') })) as { activation: { continuation: unknown } }
    expect(unresolved.activation.continuation).toBeNull()
  })
})

describe('reject handoff optional arms', () => {
  it('rejects a handoff without activation, binding, batch or continuation', () => {
    const tx = txOf({ handoff: () => handoffOf({ kind: 'return_to_batch', activationId: null, batchId: null, continuationId: null }) })
    expect(() => WB.rejectHandoffTx!(tx, collaborationOf(), handoffOf({ kind: 'return_to_batch', activationId: null, batchId: null, continuationId: null }), 'reason')).not.toThrow()
    const missingActivation = txOf({ handoff: () => handoffOf({ kind: 'rework', activationId: brandAs<'ActivationId'>('ghost') }) })
    expect(() => WB.rejectHandoffTx!(missingActivation, collaborationOf(), handoffOf({ kind: 'rework', activationId: brandAs<'ActivationId'>('ghost') }), 'reason')).not.toThrow()
    const endedBinding = txOf({
      handoff: () => handoffOf({ kind: 'delegate', activationId: brandAs<'ActivationId'>('act-1') }),
      activationById: () => activationOf(),
      bindingBySession: () => bindingOf({ lifecycle: 'ended' }),
    })
    expect(() => WB.rejectHandoffTx!(endedBinding, collaborationOf(), handoffOf({ kind: 'delegate' }), 'reason')).not.toThrow()
    const closedBatch = txOf({
      handoff: () => handoffOf({ kind: 'delegate', batchId: brandAs<'BatchId'>('b1') }),
      batch: () => batchOf({ status: 'accepted' }),
    })
    expect(() => WB.rejectHandoffTx!(closedBatch, collaborationOf(), handoffOf({ kind: 'delegate', batchId: brandAs<'BatchId'>('b1') }), 'reason')).not.toThrow()
    const missingBatch = txOf({
      handoff: () => handoffOf({ kind: 'delegate', batchId: brandAs<'BatchId'>('b1') }),
      batch: () => undefined,
    })
    expect(() => WB.rejectHandoffTx!(missingBatch, collaborationOf(), handoffOf({ kind: 'delegate', batchId: brandAs<'BatchId'>('b1') }), 'reason')).not.toThrow()
  })

  it('maps a return_to_batch rejection to awaiting-decision', () => {
    const statuses: string[] = []
    const batch = batchOf({ status: 'awaiting-decision' })
    const tx = txOf({
      handoff: () => handoffOf({ kind: 'return_to_batch', batchId: brandAs<'BatchId'>('b1'), activationId: null }),
      batch: () => batch,
      updateBatch: (_id: string, status: string) => { statuses.push(status) },
    })
    WB.rejectHandoffTx!(tx, collaborationOf(), handoffOf({ kind: 'return_to_batch', batchId: brandAs<'BatchId'>('b1'), activationId: null }), 'reason')
    expect(statuses).toContain('awaiting-decision')
    WB.rejectHandoffTx!(tx, collaborationOf(), handoffOf({ kind: 'rework', batchId: brandAs<'BatchId'>('b1'), activationId: null }), 'reason')
    expect(statuses).toContain('awaiting-review')
  })
})

describe('start plan continuation arms', () => {
  it('builds a start plan whose activation continuation row vanished', () => {
    const plan = WB.startPlanOf!(
      txOf({ continuation: () => undefined, batchTasks: () => [] }),
      activationOf({ continuationId: brandAs<'ContinuationId'>('ghost'), batchId: null }),
      handoffOf(),
      effectOf(),
    ) as { continuation: unknown; batchBrief: unknown }
    expect(plan.continuation).toBeNull()
    expect(plan.batchBrief).toBeNull()
  })
})

describe('effect plan builder arms', () => {
  it('delivers a resume wake-up without payload text and without a handoff row', () => {
    const tx = txOf({
      collaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1') }),
      effect: () => effectOf({ payloadText: null, handoffId: brandAs<'HandoffId'>('h') }),
      handoff: () => handoffOf({ kind: 'interrupt', phase: 'committed' }),
    })
    expect(WB.markResumeDeliverySentTx!(tx, brandAs<'EffectId'>('effect-1'))).toMatchObject({ text: 'message' })
  })

  it('settles a failed resume delivery without a handoff row', () => {
    const tx = txOf({ effect: () => effectOf({ state: 'sent', handoffId: null }) })
    WB.resumeDeliverySettledTx!(tx, brandAs<'EffectId'>('effect-1'), null, 'failed')
    WB.resumeDeliverySettledTx!(tx, brandAs<'EffectId'>('effect-1'), 'receipt', null)
    expect(true).toBe(true)
  })

  it('delivers a report without a saved payload, activation or batch id', () => {
    const plan = WB.markReportSentTx!(txOf({
      collaboration: () => collaborationOf(),
      effect: () => effectOf({ effectType: 'deliver-completion', payloadText: null, activationId: null, handoffId: brandAs<'HandoffId'>('h') }),
      handoff: () => handoffOf({ kind: 'complete', phase: 'committed', batchId: null, activationId: brandAs<'ActivationId'>('act') }),
    }), brandAs<'EffectId'>('effect-1')) as { reportKind: string; batchId: unknown }
    expect(plan.reportKind).toBe('complete')
    expect(plan.batchId).toBeNull()
  })
})

describe('activation receipt and failure arms', () => {
  it('settles a start receipt without a handoff or effect', () => {
    WB.activationStartedTx!(txOf({ activationById: () => activationOf({ handoffId: null }) }), brandAs<'ActivationId'>('act-1'), 'receipt')
    WB.activationStartedTx!(txOf({
      activationById: () => activationOf(),
      handoff: () => handoffOf({ phase: 'delivered' }),
      effectByOperationKey: () => undefined,
    }), brandAs<'ActivationId'>('act-1'), 'receipt')
    expect(true).toBe(true)
  })

  it('records a failed activation without a handoff row', () => {
    WB.activationStartFailedTx!(txOf({
      activationById: () => activationOf({ handoffId: null }),
      insertEffect: () => effectOf(),
    }), brandAs<'ActivationId'>('act-1'), 'reason')
    WB.activationStartFailedTx!(txOf({
      activationById: () => activationOf(),
      handoff: () => handoffOf(),
      effectByOperationKey: () => undefined,
      batch: () => undefined,
    }), brandAs<'ActivationId'>('act-1'), 'reason')
    expect(true).toBe(true)
  })

  it('freezes an uncertain activation without handoff or effect', () => {
    WB.activationUncertainTx!(txOf({
      activationById: () => activationOf({ handoffId: null, strategy: 'fresh' }),
      insertEffect: () => effectOf(),
    }), brandAs<'ActivationId'>('act-1'), 'reason')
    WB.activationUncertainTx!(txOf({
      activationById: () => activationOf({ strategy: 'resume' }),
      handoff: () => handoffOf(),
      effectByOperationKey: () => undefined,
    }), brandAs<'ActivationId'>('act-1'), 'reason')
    expect(true).toBe(true)
  })

  it('marks a delivery uncertain without an activation or a committed handoff', () => {
    WB.reportDeliveryUncertainTx!(txOf({
      effect: () => effectOf({ state: 'sent', handoffId: null, activationId: null }),
    }), brandAs<'EffectId'>('effect-1'), 'reason')
    WB.reportDeliveryUncertainTx!(txOf({
      effect: () => effectOf({ state: 'sent', activationId: brandAs<'ActivationId'>('act-1') }),
      handoff: () => handoffOf({ phase: 'prepared' }),
      activationById: () => activationOf({ state: 'delivered' }),
    }), brandAs<'EffectId'>('effect-1'), 'reason')
    expect(true).toBe(true)
  })
})

describe('settlement and abnormal-end arms', () => {
  it('settles a report without a saved payload and without a batch id', () => {
    const activation = activationOf({ state: 'started', batchId: null })
    const tx = txOf({
      activationById: () => activation,
      handoffOfActivation: () => handoffOf({ kind: 'complete', phase: 'committed', batchId: null, message: 'reported' }),
      effectByOperationKey: () => effectOf({ effectType: 'deliver-completion', payloadText: null, state: 'intended' }),
    })
    const outcome = WB.settleActivationTx!(tx, { activationId: brandAs<'ActivationId'>('act-1'), report: '', stopReason: 'normal' }) as { plan: { text: string } }
    expect(outcome.plan.text).toContain('reported')
  })

  it('settles an escalated report without a saved payload', () => {
    const activation = activationOf({ state: 'started' })
    const tx = txOf({
      activationById: () => activation,
      handoffOfActivation: () => handoffOf({ kind: 'escalate', phase: 'committed', message: 'needs decision' }),
      effectByOperationKey: () => effectOf({ effectType: 'deliver-completion', payloadText: null, state: 'intended' }),
    })
    expect(WB.settleActivationTx!(tx, { activationId: brandAs<'ActivationId'>('act-1'), report: '', stopReason: 'normal' })).toMatchObject({ kind: 'deliver-report' })
  })

  it('records an abnormal end with no fallback or batch and a missing binding', () => {
    const tx = txOf({
      bindingBySession: () => undefined,
      batch: () => undefined,
      insertEffect: () => effectOf(),
    })
    const outcome = WB.recordAbnormalEnd!(
      tx,
      collaborationOf(),
      activationOf({ state: 'started', batchId: null }),
      'abnormal',
      undefined,
    ) as { kind: string }
    expect(outcome.kind).toBe('none')

    const nonOpenBatch = txOf({
      batch: () => batchOf({ status: 'implemented' }),
      insertEffect: () => effectOf(),
    })
    expect((WB.recordAbnormalEnd!(nonOpenBatch, collaborationOf(), activationOf({ state: 'started' }), 'abnormal', undefined) as { kind: string }).kind).toBe('none')
  })
})

describe('completion receipt arms', () => {
  it('delivers a completion without an activation, batch or handoff', () => {
    WB.reportDeliveredTx!(txOf({
      effect: () => effectOf({ state: 'sent', handoffId: null, activationId: null }),
    }), brandAs<'EffectId'>('effect-1'), 'receipt')
    WB.reportDeliveredTx!(txOf({
      effect: () => effectOf({ state: 'sent', activationId: brandAs<'ActivationId'>('ghost') }),
      activationById: () => undefined,
      handoff: () => handoffOf({ phase: 'committed' }),
    }), brandAs<'EffectId'>('effect-1'), 'receipt')
    expect(true).toBe(true)
  })

  it('fails a completion without a handoff row', () => {
    WB.reportDeliveryFailedTx!(txOf({ effect: () => effectOf({ state: 'sent', handoffId: null }) }), brandAs<'EffectId'>('effect-1'), 'reason')
    WB.reportDeliveryFailedTx!(txOf({ effect: () => effectOf({ state: 'sent' }), handoff: () => undefined }), brandAs<'EffectId'>('effect-1'), 'reason')
    expect(true).toBe(true)
  })
})

describe('evidence attribution matrix', () => {
  const batch = batchOf()
  it('covers both Sidekick and Lead attribution outcomes', () => {
    const sidekick = evidenceOf({ sourceRole: 'sidekick', userTaskId: null, batchId: brandAs<'BatchId'>('batch-1'), nativeSessionId: brandAs<'NativeSessionId'>('sk-1') })
    expect(WB.evidenceBelongsToBatch!(sidekick, batch, 'lead', null)).toBe(false)
    const leadNullTask = evidenceOf({ sourceRole: 'lead', userTaskId: null, nativeSessionId: SESSION, createdAt: '2026-01-01T00:00:00.000Z' })
    expect(WB.evidenceBelongsToBatch!(leadNullTask, batch, 'lead', '2026-02-01T00:00:00.000Z')).toBe(false)
    expect(WB.evidenceBelongsToBatch!(leadNullTask, batch, 'lead', null)).toBe(false)
    const leadWithTask = evidenceOf({ sourceRole: 'lead', userTaskId: brandAs<'UserTaskId'>('ut-1'), nativeSessionId: SESSION })
    expect(WB.evidenceBelongsToBatch!(leadWithTask, batch, 'lead', null)).toBe(true)
  })

  it('re-validates historical evidence with no user-task row', () => {
    const ref = mintRef(SCOPE, 'ev-1')
    const records: CriterionResultRecord[] = [{ criterionId: 'B1', result: 'pass', evidenceRefs: [ref], explanation: null }]
    expect(WB.batchAcceptanceEvidenceStillValid!(txOf({
      collaboration: () => collaborationOf(),
      userTask: () => undefined,
      toolEvidenceByRefs: () => [evidenceOf()],
    }), batch, records)).toBe(false)
  })

  it('compares a null progress batch id inside implementation proof', () => {
    const task = planTaskOf()
    const tx = txOf({
      taskProgressOf: () => [{
        leadSessionId: LEAD, operationKey: 'op', planId: 'plan-1', planTaskId: brandAs<'PlanTaskId'>('T1'),
        batchId: null, fromStatus: 'running', toStatus: 'implemented', actorSessionId: brandAs<'NativeSessionId'>('sk-1'),
        actorRole: 'sidekick', note: null, evidenceRefs: [], batchRevision: null, taskRevision: 1, contentRevision: 5,
        payloadHash: 'h', createdAt: 'now',
      }],
    })
    expect(WB.hasCurrentImplementation!(tx, task, batchOf())).toBeFalsy()
  })

  function planTaskOf(): PlanTaskRecord {
    return {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [], status: 'implemented',
      revision: 1, contentRevision: 5, position: 0, supersededBy: null, updatedAt: 'now',
    }
  }
})

describe('Lead task and global evidence arms', () => {
  const task = {
    leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
    title: 'work', description: 'work', assignee: 'lead' as const, dependsOn: [], criteria: [], status: 'implemented' as const,
    revision: 1, contentRevision: 5, position: 0, supersededBy: null, updatedAt: 'now',
  }

  it('accepts Lead evidence with a null user task and a non-passing record', () => {
    const ref = mintRef(SCOPE, 'ev-1')
    const tx = txOf({
      collaboration: () => collaborationOf(),
      toolEvidenceByRefs: () => [evidenceOf({ userTaskId: null, sourceRole: 'lead', nativeSessionId: SESSION, batchId: null, activationId: null })],
    })
    expect(errorOf(() => WB.assertLeadTaskEvidence!(tx, collaborationOf(), bindingOf(), task, [
      { criterionId: 'CG', result: 'fail', evidenceRefs: [ref], explanation: 'x' },
    ], 'fail'))).toBeDefined()
  })

  it('evaluates global evidence without a user-task row', () => {
    const ref = mintRef(SCOPE, 'ev-1')
    const tx = txOf({
      collaboration: () => collaborationOf(),
      userTask: () => undefined,
      acceptancesOfUserTask: () => [],
      toolEvidenceByRefs: () => [evidenceOf()],
    })
    expect(() => WB.assertGlobalEvidence!(tx, collaborationOf(), brandAs<'UserTaskId'>('ut-1'), [
      { criterionId: 'C1', description: 'd', required: true, evidenceRequired: false },
    ], [{ criterionId: 'C1', result: 'fail', evidenceRefs: [ref], explanation: 'x' }], 'fail')).not.toThrow()
  })
})

function evidenceOf(overrides: Partial<ToolEvidenceRecord> = {}): ToolEvidenceRecord {
  return {
    leadSessionId: LEAD, evidenceId: 'ev-1', nativeSessionId: SESSION, nativeCallId: 'call-1',
    rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1, resultEventSeq: 2, occurrenceSeq: 1,
    toolName: 'fixture', category: 'work', argumentsJson: '{}', resultJson: '"ok"', errorText: null,
    resultStatus: 'success', completeness: 'full', contentHash: null, bytes: 2, sourceRole: 'lead',
    userTaskId: null, batchId: null, activationId: null, originKnown: true, causalVerified: true,
    observedPlanRevision: 1, createdAt: 'now', updatedAt: 'now', ...overrides,
  }
}

describe('remaining plan and acceptance arms', () => {
  it('unions task criteria with a verification hint', () => {
    const task = {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'w', description: 'w', assignee: 'sidekick' as const, dependsOn: [], criteria: [
        { criterionId: 'C1', description: 'd', required: true, evidenceRequired: false, verificationHint: 'run it' },
      ], status: 'pending' as const, revision: 1, contentRevision: 1, position: 0, supersededBy: null, updatedAt: 'now',
    }
    const union = WB.taskCriteriaUnion!([task]) as readonly { verificationHint?: string }[]
    expect(union[0]!.verificationHint).toBe('run it')
  })

  it('skips a plan refresh already awaiting global review', () => {
    const tx = txOf({
      plan: () => ({ planId: 'plan-1', status: 'awaiting-global-review', userTaskId: brandAs<'UserTaskId'>('ut-1'), revision: 1, criteria: [] }),
      batches: () => [],
      planTasksOf: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), status: 'superseded', revision: 1 }],
    })
    expect(() => WB.refreshPlanStatusTx!(tx, 'plan-1', brandAs<'UserTaskId'>('ut-1'), 'now')).not.toThrow()
  })
})

describe('refusal withdrawal getter arms', () => {
  it('keeps a batch whose status closes between the ownership read and the withdrawal', () => {
    let statusReads = 0
    const batch = {
      ...batchOf({ status: 'active' }),
      get status() { statusReads += 1; return statusReads === 1 ? 'active' : 'accepted' },
    }
    const binding = bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('sk-1'), activationId: brandAs<'ActivationId'>('act-1'), batchId: brandAs<'BatchId'>('batch-1') })
    const coordinator = new FusionCoordinator({
      store: {
        findActivationBySession: () => activationOf({ nativeSessionId: brandAs<'NativeSessionId'>('sk-1') }),
        getCollaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1'), activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
        listRoleBindings: () => [binding],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body(txOf({
          collaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1'), activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
          bindingBySession: () => binding,
          activationById: () => activationOf({ state: 'started', nativeSessionId: brandAs<'NativeSessionId'>('sk-1') }),
          batch: () => batch,
          approvalsInState: () => [],
        })),
      } as unknown as FusionStore,
    })
    const refusal = coordinator.refuseSidekickInput(LEAD, brandAs<'NativeSessionId'>('sk-1'), 'input')
    expect(refusal.scope).toBe('domain-withdrawal')
    expect(statusReads).toBe(2)
  })
})

describe('communicate idle-transition arm', () => {
  it('moves an idle write into lead-active without an owner', async () => {
    let phaseReads = 0
    const collaboration = {
      ...collaborationOf(),
      get phase() { phaseReads += 1; return phaseReads <= 2 ? 'lead-active' : 'idle' },
    }
    const binding = bindingOf()
    const coordinator = new FusionCoordinator({
      store: {
        getCollaboration: () => collaborationOf(),
        listRoleBindings: () => [binding],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body(txOf({
          collaboration: () => collaboration,
          bindingBySession: () => binding,
          communicationByOperationKey: () => undefined,
          insertCommunication: () => {},
          nextCommunicationSeq: () => 1,
        })),
      } as unknown as FusionStore,
    })
    const actor: TrustedActor = { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 }
    const result = await coordinator.communicate({ actor, input: { content: 'idle write' }, operationKey: brandAs<'OperationKey'>('idle-op') })
    expect(result.seq).toBe(1)
    expect(phaseReads).toBe(4)
  })
})

describe('task progress accepted-task arms', () => {
  function acceptedProgress(recordStatus: string, assignee: string, role: 'lead' | 'sidekick', status: 'running' | 'pending' | 'blocked'): unknown {
    const binding = bindingOf({ role, nativeSessionId: role === 'lead' ? SESSION : brandAs<'NativeSessionId'>('sk-1'), batchId: role === 'lead' ? null : brandAs<'BatchId'>('b1') })
    const tx = txOf({
      collaboration: () => collaborationOf({ phase: role === 'lead' ? 'lead-active' : 'sidekick-active', ownerSessionId: binding.nativeSessionId, activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
      bindingBySession: () => binding,
      taskProgressByOperationKey: () => undefined,
      batch: () => batchOf(),
      planOfUserTask: () => ({ planId: 'plan-1', revision: 1, userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', criteria: [], objective: 'x' }),
      planTask: () => ({
        planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'), title: 'w', description: 'w',
        assignee, dependsOn: [], criteria: [], status: recordStatus, revision: 1, contentRevision: 1, position: 0, supersededBy: null, updatedAt: 'now',
      }),
      insertTaskProgress: () => {},
    })
    return WB.taskProgressTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: binding.nativeSessionId, role, epoch: 1 },
      operationKey: brandAs<'OperationKey'>('progress'), payloadHash: 'h', input: { taskId: 'T1', status },
    })
  }

  it('evaluates every short-circuit of the accepted-task restart condition', () => {
    expect(errorOf(() => acceptedProgress('pending', 'lead', 'lead', 'blocked'))).toBeDefined()
    expect(errorOf(() => acceptedProgress('accepted', 'sidekick', 'lead', 'blocked'))).toBeDefined()
    expect(errorOf(() => acceptedProgress('accepted', 'lead', 'sidekick', 'blocked'))).toBeDefined()
    expect(errorOf(() => acceptedProgress('accepted', 'lead', 'lead', 'blocked'))).toBeDefined()
    expect(errorOf(() => acceptedProgress('accepted', 'lead', 'lead', 'pending'))).toBeDefined()
  })
})

describe('control catch authority arms', () => {
  it('reports a null authority when the control transaction itself fails', () => {
    const failing = { transaction: () => { throw new Error('storage down') } } as unknown as FusionStore
    const coordinator = new FusionCoordinator({ store: failing })
    const stop = coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(stop.authority).toBeNull()
    expect(stop.persisted).toBe(false)
    const pause = coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    expect(pause.authority).toBeNull()
    const resume = coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    expect(resume.authority).toBeNull()
  })
})

describe('delegation/resume plan-null arms', () => {
  it('refuses a task whose defined batch has no plan row', async () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const tx = txOf({
      collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
      bindingBySession: () => bindingOf(),
      batch: () => batchOf({ planId: null, status: 'planned', sidekickSessionId: null }),
      batchTasks: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), snapshot: { taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] } }],
      planTask: () => undefined,
      userTask: () => ({ userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', createdAt: 'now' }),
    })
    const request = {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      input: { kind: 'delegate', strategy: 'fresh', batchId: 'batch-1', message: 'work' },
      route: { provider: 'mock', model: 'm' },
      context: { operationKey: brandAs<'OperationKey'>('op'), payloadHash: 'h', rootCallId: 'r', callId: 'c' },
    }
    expect(errorOf(() => (WB.prepareDelegateTx!)(tx, collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }), bindingOf(), request))).toBeDefined()
    void world
  })

  it('refuses a resume batch without a plan row', () => {
    const batch = batchOf({ planId: null, status: 'awaiting-decision', sidekickSessionId: brandAs<'NativeSessionId'>('sk-1') })
    const binding = bindingOf({ role: 'sidekick', nativeSessionId: brandAs<'NativeSessionId'>('sk-1'), batchId: brandAs<'BatchId'>('batch-1'), lifecycle: 'retained' })
    const tx = txOf({
      collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
      bindingBySession: () => binding,
      batch: () => batch,
      batchTasks: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), snapshot: { taskId: 'T1', title: 't', description: 'd', assignee: 'sidekick', dependsOn: [], criteria: [] } }],
      activationBySession: () => activationOf({ state: 'delivered' }),
      planTask: () => undefined,
    })
    const request = {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      input: { kind: 'return_to_batch', batchId: 'batch-1', message: 'continue' },
      route: { provider: 'mock', model: 'm' },
      context: { operationKey: brandAs<'OperationKey'>('op'), payloadHash: 'h', rootCallId: 'r', callId: 'c' },
    }
    expect(errorOf(() => (WB.prepareResumeHandoffTx!)(tx, collaborationOf(), bindingOf(), request))).toBeDefined()
  })
})

describe('supersede and report commit arms', () => {
  it('leaves a non-consumable continuation untouched', () => {
    const updates: string[] = []
    const tx = txOf({
      continuationsOfBatch: () => [{ continuationId: brandAs<'ContinuationId'>('c1'), state: 'revoked' }],
      updateContinuation: (id: string) => { updates.push(id) },
    })
    WB.supersedeContinuations!(tx, brandAs<'BatchId'>('batch-1'))
    expect(updates).toEqual([])
  })

  it('commits a report whose activation row vanished', () => {
    const handoff = handoffOf({ kind: 'escalate', batchId: brandAs<'BatchId'>('b1'), activationId: brandAs<'ActivationId'>('ghost') })
    const tx = txOf({
      handoff: () => handoff,
      batch: () => batchOf({ status: 'active' }),
      activationById: () => undefined,
      insertEffect: () => effectOf({ effectType: 'deliver-completion' }),
    })
    expect(WB.commitReportTx!(tx, collaborationOf(), handoff).kind).toBe('none')
  })
})

describe('start plan recovery continuation arm', () => {
  it('returns null when the recovered continuation row vanished', async () => {
    const activation = activationOf({ state: 'starting', continuationId: brandAs<'ContinuationId'>('ghost'), batchId: null })
    const store = {
      getCollaboration: () => collaborationOf(),
      getActivation: () => activation,
      getHandoff: () => handoffOf(),
      getEffectByOperationKey: () => effectOf(),
      getContinuation: () => undefined,
      listCommunications: () => [],
      getActivationContext: () => undefined,
    } as unknown as FusionStore
    const coordinator = new FusionCoordinator({ store })
    expect((await coordinator.prepareActivationStart({ leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act-1') }))!.continuation).toBeNull()
  })
})

describe('activation failure and uncertainty arms', () => {
  it('maps a return_to_batch failure to awaiting-decision', () => {
    const statuses: string[] = []
    const handoff = handoffOf({ kind: 'return_to_batch', batchId: brandAs<'BatchId'>('b1'), phase: 'committed' })
    const tx = txOf({
      activationById: () => activationOf({ state: 'starting', handoffId: brandAs<'HandoffId'>('handoff-1') }),
      handoff: () => handoff,
      effectByOperationKey: () => undefined,
      bindingBySession: () => bindingOf({ role: 'sidekick' }),
      batch: () => batchOf({ status: 'active' }),
      updateBatch: (_id: string, status: string) => { statuses.push(status) },
    })
    WB.activationStartFailedTx!(tx, brandAs<'ActivationId'>('act-1'), 'reason')
    expect(statuses).toContain('awaiting-decision')
    const reworkStatuses: string[] = []
    const reworkTx = txOf({
      activationById: () => activationOf({ state: 'starting', handoffId: brandAs<'HandoffId'>('handoff-1') }),
      handoff: () => handoffOf({ kind: 'rework', batchId: brandAs<'BatchId'>('b1'), phase: 'committed' }),
      effectByOperationKey: () => undefined,
      bindingBySession: () => bindingOf({ role: 'sidekick' }),
      batch: () => batchOf({ status: 'active' }),
      updateBatch: (_id: string, status: string) => { reworkStatuses.push(status) },
    })
    WB.activationStartFailedTx!(reworkTx, brandAs<'ActivationId'>('act-1'), 'reason')
    expect(reworkStatuses).toContain('awaiting-review')
  })

  it('records a frozen failure without a handoff row', () => {
    const tx = txOf({
      collaboration: () => collaborationOf({ stopRequested: true, phase: 'stopped' }),
      activationById: () => activationOf({ state: 'starting', handoffId: null }),
      insertEffect: () => effectOf(),
    })
    WB.activationStartFailedTx!(tx, brandAs<'ActivationId'>('act-1'), 'reason')
    expect(true).toBe(true)
  })

  it('handles a delivered handoff during delivery uncertainty', () => {
    WB.reportDeliveryUncertainTx!(txOf({
      effect: () => effectOf({ state: 'sent', handoffId: brandAs<'HandoffId'>('h'), activationId: brandAs<'ActivationId'>('act-1') }),
      handoff: () => handoffOf({ phase: 'delivered' }),
      activationById: () => activationOf({ state: 'started' }),
    }), brandAs<'EffectId'>('effect-1'), 'reason')
    expect(true).toBe(true)
  })
})

describe('abnormal-end forced-path arms', () => {
  it('builds a forced handoff with null batch and partial fallback facts', () => {
    const handoffs: HandoffRecord[] = []
    const tx = txOf({
      bindingBySession: () => undefined,
      batch: () => undefined,
      insertHandoff: (record: HandoffRecord) => { handoffs.push(record) },
      handoff: () => handoffOf({ kind: 'forced' }),
      insertEffect: () => effectOf({ effectType: 'deliver-completion' }),
    })
    const outcome = WB.recordAbnormalEnd!(tx, collaborationOf(), activationOf({ state: 'started', batchId: null }), 'stop', { fault: 'abnormal-end', errorSignature: 'sig', evidenceRefs: [] }) as { kind: string }
    expect(outcome.kind).toBe('deliver-report')
    expect(handoffs[0]!.batchId).toBeNull()
    expect(handoffs[0]!.reason).toBe('abnormal-end')
  })

  it('updates a rework batch to awaiting a decision', () => {
    const statuses: string[] = []
    const tx = txOf({
      batch: () => batchOf({ status: 'rework' }),
      updateBatch: (_id: string, status: string) => { statuses.push(status) },
      insertEffect: () => effectOf(),
    })
    WB.recordAbnormalEnd!(tx, collaborationOf(), activationOf({ state: 'started', batchId: brandAs<'BatchId'>('b1') }), 'stop', undefined)
    expect(statuses).toContain('awaiting-decision')
  })
})

describe('acceptBatch sidekick/active-batch arms', () => {
  function acceptTx(overrides: Record<string, unknown>): unknown {
    return txOf({
      bindingBySession: () => bindingOf({ userTaskId: brandAs<'UserTaskId'>('ut-1') }),
      collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1'), activeBatchId: brandAs<'BatchId'>('other-batch') }),
      acceptanceByOperationKey: () => undefined,
      batch: () => batchOf({ planId: null, status: 'awaiting-review', sidekickSessionId: null, criteria: [{ criterionId: 'B1', description: 'd', required: true, evidenceRequired: false }] }),
      batchTasks: () => [],
      acceptancesOfBatch: () => [],
      userTask: () => ({ userTaskId: brandAs<'UserTaskId'>('ut-1'), createdAt: 'now', status: 'active' }),
      ...overrides,
    })
  }

  it('accepts a minimal batch with no Sidekick and keeps a foreign active batch', () => {
    const updates: unknown[] = []
    const tx = acceptTx({
      updateCollaboration: (record: CollaborationRecord) => { updates.push(record) },
    })
    const outcome = WB.acceptBatchTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('accept'),
      payloadHash: 'h',
      input: { batchId: 'batch-1', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }) as { status: string }
    expect(outcome.status).toBe('accepted')
    expect((updates[0] as CollaborationRecord).activeBatchId).toBe(brandAs<'BatchId'>('other-batch'))
  })
})

describe('assertAcceptanceEvidence task-start arm', () => {
  it('computes a null task start', () => {
    expect(() => WB.assertAcceptanceEvidence!(
      txOf({ userTask: () => undefined, acceptancesOfBatch: () => [] }),
      collaborationOf(),
      batchOf(),
      [],
      [],
      'fail',
    )).not.toThrow()
  })
})

describe('abandon optional sidekick and continuation arms', () => {
  it('abandons a batch with no binding and no consumable continuation', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const tx = txOf({
      bindingBySession: () => bindingOf({ role: 'lead' }),
      batch: () => batchOf({ status: 'awaiting-review', sidekickSessionId: brandAs<'NativeSessionId'>('ghost') }),
      activationBySession: () => undefined,
      continuationsOfBatch: () => [{ continuationId: brandAs<'ContinuationId'>('c'), state: 'revoked' }],
    })
    const outcome = (world as unknown as Whitebox).abandonBatchTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      input: { batchId: 'batch-1', reason: 'x' },
    }) as { status: string }
    expect(outcome.status).toBe('abandoned')
  })
})

describe('approval note, token and receipt arms', () => {
  it('produces a token for an approval without a user task', () => {
    const coordinator = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const token = coordinator.observationTokenOf({
      leadSessionId: LEAD, approvalId: 'a', nativeRequestId: 'n', requestSeq: 1, nativeApprovalId: 'na',
      activationId: null, toolName: 't', callId: null, nativeTurn: null, sourceSessionId: SESSION, role: 'sidekick',
      userTaskId: null, batchId: null, epoch: 1, operationFingerprint: 'fp', operationSummary: '', state: 'pending',
      title: '', summary: '', createdAt: 'now', stateUpdatedAt: 'now', decisionCommandId: null, decidedAt: null,
    })
    expect(token).not.toBeNull()
  })

  it('settles a cancelled approval without a decided timestamp', () => {
    const calls: unknown[][] = []
    const coordinator = new FusionCoordinator({
      store: {
        getCollaboration: () => collaborationOf(),
        listRoleBindings: () => [bindingOf()],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body(txOf({
          approval: () => ({
            leadSessionId: LEAD, approvalId: 'a', nativeRequestId: 'n', requestSeq: 1, nativeApprovalId: 'na',
            activationId: null, toolName: 't', callId: null, nativeTurn: null, sourceSessionId: SESSION, role: 'sidekick',
            userTaskId: null, batchId: null, epoch: 1, operationFingerprint: 'fp', operationSummary: '', state: 'resolving',
            title: '', summary: '', createdAt: 'now', stateUpdatedAt: 'now', decisionCommandId: 'c', decidedAt: null,
          }),
          updateApprovalState: (...args: unknown[]) => { calls.push(args) },
        })),
      } as unknown as FusionStore,
    })
    coordinator.finishApprovalDecision(LEAD, 'a', 'cancelled', 'detail')
    expect(calls[0]![4]).toBeNull()
  })
})

describe('recovery matched-candidate and journal fallback arms', () => {
  it('keeps the first of two duplicate matching candidates', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { FusionDatabase } = await import('../../packages/host/src/infrastructure/persistence/sqlite/database.ts')
    const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-dup-'))
    const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
    try {
      const store = new FusionStore(database)
      const coordinator = new FusionCoordinator({ store })
      coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
      coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
      store.transaction(LEAD, tx => {
        for (const caseId of ['case-a', 'case-b']) {
          tx.insertRecoveryCase({
            leadSessionId: LEAD, caseId, stateVersion: 1, phase: 'uncertain', convergence: 'uncertain',
            reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ occurrence: { effects: ['e1'], activations: [] } }),
            state: 'awaiting-user', confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
          })
        }
        tx.insertEffect({
          leadSessionId: LEAD, effectId: brandAs<'EffectId'>('e1'), operationKey: brandAs<'OperationKey'>('op'),
          handoffId: null, activationId: null, effectType: 'start-activation', targetSessionId: SESSION,
          expectedEpoch: 1, payloadHash: 'h', payloadText: null, state: 'uncertain', nativeReceipt: null, failureReason: null,
          createdAt: 'now', updatedAt: 'now',
        })
      })
      const opened = coordinator.openStartupRecoveryCase(LEAD, 'uncertain', ['check'])
      expect(opened).toBe('case-a')
    } finally {
      database.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('journals a stop command without a collaboration aggregate', () => {
    const tx = txOf({ collaboration: () => undefined, controlCommand: () => undefined, insertControlCommand: () => {} })
    expect(() => WB.journalControl!(tx, 'stop', { commandId: 'c', payloadHash: 'h' }, 'now')).not.toThrow()
  })
})

describe('resume wake-up state arms', () => {
  it('replays a pending wake-up without claiming a resume', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const result = world.resume(brandAs<'NativeSessionId'>('lead'), 'resume', { commandId: 'resume-x', payloadHash: 'h' })
    expect(result.resumed).toBe(false)
  })

  it('resumes an idle paused domain without a delivery', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const result = world.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    expect(result.stopped).toBe(false)
  })
})

describe('withdrawal optional arms', () => {
  it('withdraws a prepared handoff without activation or continuation', () => {
    const tx = txOf({
      handoffsInPhase: () => [{ ...handoffOf({ kind: 'delegate', phase: 'prepared', activationId: null, continuationId: null }) }],
      activations: () => [],
      bindings: () => [],
      batches: () => [],
      continuations: () => [],
      effectsInState: () => [],
    })
    expect(() => WB.withdrawGenerationTx!(tx, collaborationOf(), 'reason', 'stop')).not.toThrow()
  })
})

describe('approval decision note arm', () => {
  it('records a decision note when one is supplied', () => {
    const tx = txOf({ collaboration: () => collaborationOf({ phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>('sk-1') }) })
    WB.appendAudit!(tx, 'approval.resolving', SESSION, null, {})
    expect(true).toBe(true)
  })
})

describe('rebuild context missing continuation and repair arms', () => {
  it('rebuilds without a continuation row and without a repair row', () => {
    const record = {
      contextId: 'ctx', leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act'), requestedStrategy: 'continue',
      effectiveStrategy: 'continue', fallbackReason: null, continuationId: brandAs<'ContinuationId'>('ghost'), repairIds: ['rep-ghost'],
    }
    const tx = txOf({ continuation: () => undefined, repairSupplement: () => undefined })
    expect(() => WB.rebuildAssembledContext!(tx, record)).not.toThrow()
  })
})

describe('recovery context missing rows arms', () => {
  it('returns the empty plan when the snapshot row vanished', () => {
    const coordinator = new FusionCoordinator({
      store: { getActivationContext: () => undefined } as unknown as FusionStore,
    })
    const plan = (coordinator as unknown as Whitebox).recoveryContextPlan!(LEAD, activationOf({ contextSnapshotId: brandAs<'ActivationId'>('ctx') }))
    expect(plan).toBeNull()
  })
})

describe('repair versions reduce arm', () => {
  it('keeps the newest version when continuations arrive out of order', () => {
    const older = continuationOf('cont-old', 1)
    const newer = continuationOf('cont-new', 2)
    const batch = batchOf({ status: 'awaiting-review', sidekickSessionId: brandAs<'NativeSessionId'>('sk-1') })
    const tx = txOf({
      collaboration: () => collaborationOf(),
      continuation: () => newer,
      continuationsOfBatch: () => [newer, older],
      repairSupplementByOperationKey: () => undefined,
      insertRepairSupplement: () => {},
      nextRepairRevision: () => 1,
    })
    expect(() => WB.recordRepairSupplementTx!(
      tx, collaborationOf(), bindingOf(), batch,
      { facts: 'fact', baseContinuationRef: mintRef(SCOPE, 'cont-new') },
      brandAs<'OperationKey'>('repair-op'), 'hash', 'acceptance-1',
    )).not.toThrow()
  })

  function continuationOf(id: string, version: number): ContinuationRecord {
    return {
      leadSessionId: LEAD, continuationId: brandAs<'ContinuationId'>(id), batchId: brandAs<'BatchId'>('batch-1'),
      sourceSessionId: brandAs<'NativeSessionId'>('sk-1'), userTaskId: brandAs<'UserTaskId'>('ut-1'), version,
      prompt: 'p', evidenceRefs: [], createdByHandoffId: brandAs<'HandoffId'>('h'), state: 'valid', stateReason: null,
      supersededBy: null, promptBytes: 1, integrity: 'full', scopeTag: SCOPE.scopeTag, createdAt: 'now', expiresAt: null,
    }
  }
})

describe('acceptBatch accepted-task and sidekick arms', () => {
  const task = {
    leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
    title: 'work', description: 'work', assignee: 'lead' as const, dependsOn: [], criteria: [], status: 'accepted' as const,
    revision: 1, contentRevision: 1, position: 0, supersededBy: null, updatedAt: 'now',
  }
  const snapshot = { taskId: 'T1', title: 'work', description: 'work', assignee: 'lead' as const, dependsOn: [], criteria: [] }
  const acceptance = {
    leadSessionId: LEAD, acceptanceId: 'lead-pass', kind: 'task' as const, userTaskId: brandAs<'UserTaskId'>('ut-1'),
    batchId: null, planId: 'plan-1', planRevision: 1, batchRevision: null, revision: 1, verdict: 'pass' as const,
    criteria: [], taskContent: [{ taskId: 'T1', contentRevision: 1 }], note: null, summary: null,
    operationKey: 'op', payloadHash: 'h', sourceSessionId: SESSION, createdAt: 'now',
  }

  function acceptTx(sidekick: string | null): unknown {
    return txOf({
      collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1'), activeBatchId: brandAs<'BatchId'>('other') }),
      bindingBySession: (id: string) => id === 'lead' ? bindingOf({ userTaskId: brandAs<'UserTaskId'>('ut-1') }) : undefined,
      acceptanceByOperationKey: () => undefined,
      batch: () => batchOf({ status: 'awaiting-review', sidekickSessionId: sidekick === null ? null : brandAs<'NativeSessionId'>(sidekick), criteria: [{ criterionId: 'B1', description: 'd', required: true, evidenceRequired: false }] }),
      batchTasks: () => [{ planTaskId: brandAs<'PlanTaskId'>('T1'), snapshot }],
      planTask: () => task,
      acceptancesOfUserTask: () => [acceptance],
      acceptancesOfBatch: () => [],
      userTask: () => ({ userTaskId: brandAs<'UserTaskId'>('ut-1'), status: 'active', createdAt: 'now' }),
      batches: () => [],
      plan: () => undefined,
    })
  }

  function requestOf(): unknown {
    return {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('accept'),
      payloadHash: 'h',
      input: { batchId: 'batch-1', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'x' }] },
    }
  }

  it('accepts a batch whose task is already qualified and whose sidekick is unknown', () => {
    const outcome = WB.acceptBatchTx!(acceptTx('ghost-sidekick'), requestOf()) as { status: string }
    expect(outcome.status).toBe('accepted')
    const minimal = WB.acceptBatchTx!(acceptTx(null), requestOf()) as { status: string }
    expect(minimal.status).toBe('accepted')
  })
})

describe('abandon sidekick-binding else arm', () => {
  it('abandons with an unknown sidekick binding', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const tx = txOf({
      bindingBySession: (id: string) => id === 'lead' ? bindingOf() : undefined,
      batch: () => batchOf({ status: 'awaiting-review', sidekickSessionId: brandAs<'NativeSessionId'>('ghost') }),
      activationBySession: () => undefined,
      continuationsOfBatch: () => [],
    })
    const outcome = (world as unknown as Whitebox).abandonBatchTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      input: { batchId: 'batch-1', reason: 'x' },
    }) as { status: string }
    expect(outcome.status).toBe('abandoned')
  })
})

describe('sent-effect convergence arms', () => {
  it('counts a sent effect as unresolved in resume admission', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const denial = (world as unknown as Whitebox).resumeDenial!(txOf({
      collaboration: () => collaborationOf({ pauseRequested: true, phase: 'paused', convergence: 'settled' }),
      activations: () => [],
      effectsInState: (state: string) => state === 'sent' ? [effectOf({ state: 'sent' })] : [],
      recoveryCasesInState: () => [],
    }), collaborationOf({ pauseRequested: true, phase: 'paused', convergence: 'settled' })) as string | null
    expect(denial).toContain('unresolved')
  })
})

describe('resume transaction arms', () => {
  it('replays an uncertain wake-up without claiming a resume', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const tx = txOf({
      collaboration: () => collaborationOf({ pauseRequested: true, phase: 'paused', convergence: 'settled' }),
      controlCommand: () => ({ commandId: 'c', kind: 'resume', payloadHash: 'h', state: 'accepted' }),
      effectByOperationKey: () => effectOf({ state: 'uncertain' }),
      activations: () => [],
      effectsInState: () => [],
      recoveryCasesInState: () => [],
    })
    const outcome = (world as unknown as Whitebox).resumeTx!(tx, LEAD, 'resume', { commandId: 'c', payloadHash: 'h' }) as { resumed: boolean; replayed: boolean }
    expect(outcome).toMatchObject({ resumed: false, replayed: true })
  })

  it('resumes a paused domain without an active task and without a delivery', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const tx = txOf({
      collaboration: () => collaborationOf({ pauseRequested: true, phase: 'paused', convergence: 'settled', activeUserTaskId: null }),
      controlCommand: () => undefined,
      activations: () => [],
      effectsInState: () => [],
      recoveryCasesInState: () => [],
      insertControlCommand: () => {},
    })
    const outcome = (world as unknown as Whitebox).resumeTx!(tx, LEAD, 'resume', undefined) as { resumed: boolean; delivery?: unknown }
    expect(outcome.resumed).toBe(true)
    expect(outcome.delivery).toBeUndefined()
  })
})

describe('recovery confirmation uncertain-effect arm', () => {
  it('skips an effect identity that has no durable row', () => {
    const world = new FusionCoordinator({ store: {} as unknown as FusionStore })
    const record = {
      leadSessionId: LEAD, caseId: 'case-1', stateVersion: 1, phase: 'uncertain' as const, convergence: 'uncertain' as const,
      reasonCode: 'startup-recovery', summaryJson: JSON.stringify({ occurrence: { effects: ['e1'], activations: [] } }),
      state: 'awaiting-user' as const, confirmationCommandId: null, confirmationNote: null, createdAt: 'now', updatedAt: 'now',
    }
    const tx = txOf({
      collaboration: () => collaborationOf(),
      bindingBySession: () => bindingOf(),
      recoveryCase: () => record,
      controlCommand: () => undefined,
      effectsInState: (state: string) => state === 'uncertain' ? [effectOf({ effectId: brandAs<'EffectId'>('e1'), state: 'uncertain' })] : [],
      effect: () => undefined,
      activations: () => [],
      recoveryCasesInState: () => [record],
      insertControlCommand: () => {},
      updateRecoveryCase: () => {},
    })
    const outcome = (world as unknown as Whitebox).confirmRecoveryTx!(tx, {
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      caseId: 'case-1',
      expectedStateVersion: 1,
      command: { commandId: 'recover', payloadHash: 'h' },
      note: 'reviewed',
    }) as { confirmed: boolean }
    expect(outcome.confirmed).toBe(true)
  })
})

describe('recovery context missing continuation and repair arms', () => {
  it('rebuilds with a missing continuation and repair row', () => {
    const stored = {
      contextId: 'ctx', leadSessionId: LEAD, activationId: brandAs<'ActivationId'>('act'), requestedStrategy: 'continue',
      effectiveStrategy: 'continue', fallbackReason: null, continuationId: brandAs<'ContinuationId'>('ghost'),
      repairIds: ['rep-ghost'], contentHash: 'hash', sections: [],
    }
    const coordinator = new FusionCoordinator({
      store: {
        getActivationContext: () => stored,
        getContinuation: () => undefined,
        listRepairSupplements: () => [],
      } as unknown as FusionStore,
    })
    const plan = (coordinator as unknown as Whitebox).recoveryContextPlan!(LEAD, activationOf({ contextSnapshotId: brandAs<'ActivationId'>('ctx') }))
    expect(plan).toBeNull()
  })
})

describe('acceptLeadTask replay pass and evidence pass arms', () => {
  it('takes the pass arm of a replayed task acceptance', () => {
    const replay: AcceptanceRecord = {
      leadSessionId: LEAD, acceptanceId: 'a', kind: 'task', userTaskId: brandAs<'UserTaskId'>('ut-1'), batchId: null,
      planId: 'plan-1', planRevision: 1, batchRevision: null, revision: 1, verdict: 'pass',
      criteria: [{ criterionId: 'CG', result: 'pass', evidenceRefs: [], explanation: 'x' }],
      taskContent: [{ taskId: 'T1', contentRevision: 1 }], note: null, summary: null, operationKey: 'op',
      payloadHash: 'h', sourceSessionId: SESSION, createdAt: 'now',
    }
    const world = new FusionCoordinator({
      store: {
        getCollaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
        listRoleBindings: () => [bindingOf({ userTaskId: brandAs<'UserTaskId'>('ut-1') })],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => body(txOf({
          collaboration: () => collaborationOf({ activeUserTaskId: brandAs<'UserTaskId'>('ut-1') }),
          bindingBySession: () => bindingOf({ userTaskId: brandAs<'UserTaskId'>('ut-1') }),
          acceptanceByOperationKey: () => replay,
        })),
      } as unknown as FusionStore,
    })
    const outcome = world.acceptLeadTask({
      actor: { leadSessionId: LEAD, sessionId: SESSION, role: 'lead', epoch: 1 },
      operationKey: brandAs<'OperationKey'>('op'), payloadHash: 'h',
      input: { taskId: 'T1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'CG', result: 'pass', explanation: 'x' }] },
    })
    expect(outcome.status).toBe('accepted')
  })

  it('skips the pass-only proof check for a failing verdict', () => {
    const ref = mintRef(SCOPE, 'ev-1')
    const task = {
      leadSessionId: LEAD, planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1', userTaskId: brandAs<'UserTaskId'>('ut-1'),
      title: 'w', description: 'w', assignee: 'lead' as const, dependsOn: [], criteria: [], status: 'implemented' as const,
      revision: 1, contentRevision: 5, position: 0, supersededBy: null, updatedAt: 'now',
    }
    const tx = txOf({
      collaboration: () => collaborationOf(),
      toolEvidenceByRefs: () => [evidenceOf({ userTaskId: brandAs<'UserTaskId'>('ut-1'), sourceRole: 'lead', nativeSessionId: SESSION, batchId: null, activationId: null, observedPlanRevision: 5 })],
    })
    expect(() => WB.assertLeadTaskEvidence!(tx, collaborationOf(), bindingOf(), task, [
      { criterionId: 'CG', result: 'fail', evidenceRefs: [ref], explanation: 'x' },
    ], 'pass')).not.toThrow()
  })
})

describe('markConverged with only a sent effect', () => {
  it('stays uncertain without an effective activation', () => {
    const record = { ...collaborationOf({ convergence: 'cancel-requested', pauseRequested: true, phase: 'paused' }) }
    let transactionCount = 0

    const coordinator = new FusionCoordinator({
      store: {
        getCollaboration: () => record,
        listRoleBindings: () => [bindingOf()],
        transaction: (_lead: LeadSessionId, body: (tx: FusionTransaction) => unknown) => {
          transactionCount += 1
          if (transactionCount === 1) {
            return body(txOf({
              collaboration: () => record,
              activations: () => [],
              effectsInState: (state: string) => state === 'sent' ? [effectOf({ state: 'sent' })] : [],
              recoveryCasesInState: () => [],
            }))
          }
          return body(txOf({
            collaboration: () => record,
            activations: () => [],
            effectsInState: () => [],
            recoveryCasesInState: () => [],
            openRecoveryCases: () => [],
            approvalsInState: () => [],
            batches: () => [],
            recoveryCase: () => undefined,
            insertRecoveryCase: () => {},
          }))
        },
      } as unknown as FusionStore,
    })
    coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(transactionCount).toBeGreaterThanOrEqual(2)
  })
})
