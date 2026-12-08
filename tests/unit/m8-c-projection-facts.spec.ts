/**
 * M8-C — narrow projection facts versus the full diagnostic snapshot.
 *
 * The high-frequency publication path must read only the rows the live
 * projection needs. This oracle seeds one domain with every projection-relevant
 * fact plus large cold collections, then proves:
 *
 *   1. each narrow fact equals the corresponding projection of the full
 *      `DomainSnapshot()` (semantic equivalence of the read model);
 *   2. the narrow read never calls a cold collection reader.
 *
 * @module tests/unit/m8-c-projection-facts
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import type { ActivationIntentRecord, BatchRecord, GlobalPlanRecord, HandoffRecord, RecoveryCaseRecord, RoleBindingRecord, UserTaskRecord } from '../../packages/contracts/src/domain.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const LEAD: LeadSessionId = brandAs<'LeadSessionId'>('lead-facts')
const STAMP = '2026-12-08T00:00:00.000Z'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
}

const mounted: Mounted[] = []

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try {
      entry.database.close()
    } catch {
      // already closed
    }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8c-facts-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  const world = { dir, database, store }
  mounted.push(world)
  return world
}

const plan = (planId: string, userTaskId: string, revision: number, createdAt: string): GlobalPlanRecord => ({
  leadSessionId: LEAD,
  planId,
  userTaskId: brandAs<'UserTaskId'>(userTaskId),
  revision,
  objective: 'objective ' + planId,
  constraints: [],
  criteria: [],
  status: 'active',
  createdAt,
  updatedAt: createdAt,
})

const userTask = (userTaskId: string, createdAt: string): UserTaskRecord => ({
  leadSessionId: LEAD,
  userTaskId: brandAs<'UserTaskId'>(userTaskId),
  status: 'active',
  objective: 'objective ' + userTaskId,
  createdAt,
  updatedAt: createdAt,
})

const binding = (residentSessionId: string, role: 'lead' | 'sidekick', lifecycle: RoleBindingRecord['lifecycle'], activationId: string | null, boundAt: string): RoleBindingRecord => ({
  leadSessionId: LEAD,
  nativeSessionId: brandAs<'NativeSessionId'>(residentSessionId),
  role,
  userTaskId: role === 'sidekick' ? brandAs<'UserTaskId'>('ut-1') : null,
  batchId: role === 'sidekick' ? brandAs<'BatchId'>('batch-active') : null,
  activationId: activationId === null ? null : brandAs<'ActivationId'>(activationId),
  route: { provider: 'mock', model: 'mock-sidekick' },
  lifecycle,
  boundAt,
  endedAt: lifecycle === 'ended' ? boundAt : null,
})

const activation = (activationId: string, residentSessionId: string, createdAt: string): ActivationIntentRecord => ({
  leadSessionId: LEAD,
  activationId: brandAs<'ActivationId'>(activationId),
  nativeSessionId: brandAs<'NativeSessionId'>(residentSessionId),
  sourceSessionId: LEAD,
  role: 'sidekick',
  strategy: 'fresh',
  route: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' },
  continuationId: null,
  userTaskId: brandAs<'UserTaskId'>('ut-1'),
  batchId: brandAs<'BatchId'>('batch-active'),
  handoffId: null,
  epoch: 1,
  state: 'started',
  createdAt,
  updatedAt: createdAt,
})

const batch = (batch: string, residentSessionId: string, createdAt: string): BatchRecord => ({
  leadSessionId: LEAD,
  batchId: brandAs<'BatchId'>(batch),
  userTaskId: brandAs<'UserTaskId'>('ut-1'),
  planId: 'plan-1',
  planRevision: 1,
  revision: 1,
  objective: 'batch objective',
  constraints: [],
  criteria: [],
  taskIds: [],
  sidekickSessionId: brandAs<'NativeSessionId'>(residentSessionId),
  status: 'started',
  definitionKind: 'formal',
  reason: null,
  createdAt,
  updatedAt: createdAt,
})

const handoff = (index: number): HandoffRecord => ({
  leadSessionId: LEAD,
  handoffId: brandAs<'HandoffId'>('handoff-' + String(index).padStart(2, '0')),
  operationKey: 'op-' + index,
  sourceSessionId: LEAD,
  sourceRole: 'lead',
  kind: 'delegation',
  targetSessionId: brandAs<'NativeSessionId'>('sidekick-live'),
  userTaskId: brandAs<'UserTaskId'>('ut-1'),
  batchId: brandAs<'BatchId'>('batch-active'),
  epoch: 1,
  strategy: 'fresh',
  payloadHash: 'hash-' + index,
  message: 'message ' + index,
  communicationRefs: [],
  selectedEvidenceRefs: [],
  requestedStrategy: 'fresh',
  effectiveStrategy: 'fresh',
  fallbackReason: null,
  contextSnapshotId: null,
  selectedRepairIds: [],
  phase: 'started',
  activationId: brandAs<'ActivationId'>('activation-live'),
  continuationId: null,
  reason: null,
  createdAt: new Date(Date.UTC(2026, 11, 8, 0, 0, index)).toISOString(),
  updatedAt: STAMP,
})

const recoveryCase = (caseId: string, state: RecoveryCaseRecord['state'], createdAt: string): RecoveryCaseRecord => ({
  leadSessionId: LEAD,
  caseId,
  stateVersion: 3,
  phase: 'uncertain',
  convergence: 'uncertain',
  reasonCode: 'unknown-effect',
  summaryJson: '{"case":"' + caseId + '"}',
  state,
  createdAt,
  updatedAt: createdAt,
})

/**
 * Seed one domain whose live facts are projection-relevant and whose cold
 * collections are large enough that a full snapshot is visibly different.
 */
function seed(store: FusionStore): void {
  store.transaction(LEAD, (tx) => {
    tx.insertCollaboration({
      leadSessionId: LEAD,
      enabled: true,
      stateVersion: 9,
      seq: 100,
      epoch: 1,
      phase: 'running',
      ownerSessionId: null,
      activeUserTaskId: brandAs<'UserTaskId'>('ut-1'),
      activeBatchId: brandAs<'BatchId'>('batch-active'),
      pendingHandoffId: null,
      stopRequested: false,
      pauseRequested: false,
      stopReason: null,
      pauseReason: null,
      convergence: 'running',
      convergenceReason: null,
      reasonCode: null,
      createdAt: STAMP,
      updatedAt: STAMP,
    })
    tx.insertUserTask(userTask('ut-0', '2026-12-08T00:00:00.000Z'))
    tx.insertUserTask(userTask('ut-1', '2026-12-08T00:00:01.000Z'))
    tx.insertPlan(plan('plan-0', 'ut-0', 2, '2026-12-08T00:00:00.000Z'))
    tx.insertPlan(plan('plan-1', 'ut-1', 3, '2026-12-08T00:00:01.000Z'))
    tx.insertRoleBinding(binding('lead-facts', 'lead', 'live', null, '2026-12-08T00:00:00.000Z'))
    tx.insertRoleBinding(binding('sidekick-ended', 'sidekick', 'ended', null, '2026-12-08T00:00:00.000Z'))
    tx.insertRoleBinding(binding('sidekick-live', 'sidekick', 'live', 'activation-live', '2026-12-08T00:00:01.000Z'))
    tx.insertActivation(activation('activation-live', 'sidekick-live', '2026-12-08T00:00:01.000Z'))
    tx.insertBatch(batch('batch-active', 'sidekick-live', '2026-12-08T00:00:01.000Z'))
    for (let index = 0; index < 25; index += 1) tx.insertHandoff(handoff(index))
    tx.insertRecoveryCase(recoveryCase('case-resolved', 'resolved', '2026-12-08T00:00:00.000Z'))
    tx.insertRecoveryCase(recoveryCase('case-open', 'open', '2026-12-08T00:00:01.000Z'))
    tx.insertRecoveryCase(recoveryCase('case-awaiting', 'awaiting-user', '2026-12-08T00:00:02.000Z'))
    // Cold collections: none of these participates in the live projection.
    for (let index = 0; index < 300; index += 1) {
      tx.insertAuditEvent({
        leadSessionId: LEAD,
        seq: 200 + index,
        eventType: 'command.accepted',
        actorSessionId: null,
        handoffId: null,
        detail: { index },
        createdAt: STAMP,
      })
    }
  })
}

describe('M8-C narrow projection facts (E1)', () => {
  it('equals the full snapshot projection and never reads cold collections', () => {
    const world = mount()
    seed(world.store)
    const calls: string[] = []
    const proxy = new Proxy(world.store, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver)
        if (typeof value === 'function' && typeof property === 'string' && property.startsWith('list')) {
          return (...args: unknown[]) => {
            calls.push(property)
            return (value as (...params: unknown[]) => unknown).apply(target, args)
          }
        }
        return value
      },
    })
    const coordinator = new FusionCoordinator({ store: proxy })
    const facts = coordinator.projectionFacts(LEAD)
    const factsCalls = [...calls]
    const snapshot = coordinator.snapshot(LEAD)

    expect(facts.bindings).toEqual(snapshot.bindings)
    expect(facts.activeBatch).toEqual(snapshot.batches.find(entry => String(entry.batchId) === String(snapshot.collaboration?.activeBatchId)))
    expect(facts.latestUserTask).toEqual(snapshot.userTasks.at(-1))
    expect(facts.latestPlan).toEqual(snapshot.plans.at(-1))
    expect(facts.recentHandoffs).toEqual(snapshot.handoffs.slice(-20))
    expect(facts.openRecoveryCase).toEqual(snapshot.recoveryCases[0])
    const liveSidekicks = snapshot.bindings.filter(entry => entry.role === 'sidekick' && entry.lifecycle !== 'ended')
    const activeBatch = snapshot.batches.find(entry => String(entry.batchId) === String(snapshot.collaboration?.activeBatchId))
    const bound = activeBatch?.sidekickSessionId === null || activeBatch?.sidekickSessionId === undefined
      ? liveSidekicks.at(-1)
      : snapshot.bindings.find(entry => String(entry.nativeSessionId) === String(activeBatch.sidekickSessionId))
    expect(facts.boundActivation).toEqual(snapshot.activations.find(entry => String(entry.activationId) === String(bound?.activationId)))

    // One role-binding read and one bounded handoff tail; no cold reader.
    expect(factsCalls.filter(call => call === 'listRoleBindings')).toHaveLength(1)
    expect(factsCalls.filter(call => call === 'listRecentHandoffs')).toHaveLength(1)
    for (const cold of ['listAuditEvents', 'listCommunications', 'listToolEvidence', 'listEffects', 'listSteering', 'listControlCommands', 'listInterventions', 'listAcceptances', 'listPlanRevisions', 'listBatchRevisions', 'listBatchTasks', 'listUserTasks', 'listPlans', 'listBatches', 'listActivations', 'listHandoffs', 'listRecoveryCases']) {
      expect(factsCalls, cold).not.toContain(cold)
    }
  })

  it('keeps the task-decision fold on its narrow audit journal', () => {
    const world = mount()
    seed(world.store)
    const calls: string[] = []
    const proxy = new Proxy(world.store, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver)
        if (typeof value === 'function' && typeof property === 'string' && property.startsWith('list')) {
          return (...args: unknown[]) => {
            calls.push(property)
            return (value as (...params: unknown[]) => unknown).apply(target, args)
          }
        }
        return value
      },
    })
    const coordinator = new FusionCoordinator({ store: proxy })
    expect(coordinator.taskDecisionOf(LEAD).status).toBe('stopped')
    expect(calls).toContain('listTaskDecisionAuditEvents')
    expect(calls).not.toContain('listAuditEvents')
  })

  it('reads an unknown domain conservatively without inventing facts', () => {
    const world = mount()
    const coordinator = new FusionCoordinator({ store: world.store })
    const missing = brandAs<'LeadSessionId'>('lead-missing')
    expect(coordinator.collaborationOf(missing)).toBeNull()
    expect(world.store.getBatch(missing, 'batch-missing')).toBeUndefined()
    expect(world.store.latestAuditSeq(missing)).toBe(0)
    const facts = coordinator.projectionFacts(missing)
    expect(facts).toMatchObject({ collaboration: null, bindings: [], recentHandoffs: [] })
    expect(facts.activeBatch).toBeUndefined()
    expect(facts.latestUserTask).toBeUndefined()
    expect(facts.latestPlan).toBeUndefined()
    expect(facts.boundActivation).toBeUndefined()
    expect(facts.openRecoveryCase).toBeUndefined()
    expect(coordinator.taskDecisionOf(missing).status).toBe('invalid')
    expect(coordinator.taskDecisionOf(LEAD, null).status).toBe('invalid')
  })

  it('resolves no active batch when the aggregate points at a missing row', () => {
    const world = mount()
    world.store.transaction(LEAD, (tx) => {
      tx.insertCollaboration({
        leadSessionId: LEAD,
        enabled: true,
        stateVersion: 1,
        seq: 1,
        epoch: 1,
        phase: 'idle',
        ownerSessionId: null,
        activeUserTaskId: null,
        activeBatchId: brandAs<'BatchId'>('batch-missing'),
        pendingHandoffId: null,
        stopRequested: false,
        pauseRequested: false,
        stopReason: null,
        pauseReason: null,
        convergence: 'idle',
        convergenceReason: null,
        reasonCode: null,
        createdAt: STAMP,
        updatedAt: STAMP,
      })
    })
    const coordinator = new FusionCoordinator({ store: world.store })
    const facts = coordinator.projectionFacts(LEAD)
    expect(facts.activeBatch).toBeUndefined()
    expect(facts.boundActivation).toBeUndefined()
  })
})
