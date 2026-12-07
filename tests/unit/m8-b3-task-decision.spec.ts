/**
 * DEC-B3-08 durable Stop retention and native-input task selection.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type CollaborationRecord, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { assertCanExecuteBusinessTools, canExecuteBusinessTools } from '../../packages/host/src/domain/execution.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const mounted: Mounted[] = []

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-b3-task-decision-'))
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

function appendAudit(world: Mounted, eventType: string, detail: unknown): void {
  const lead = brandAs<'LeadSessionId'>('lead')
  const audit = world.store.listAuditEvents(lead)
  world.store.transaction(lead, tx => tx.insertAuditEvent({
    leadSessionId: lead,
    seq: (audit.at(-1)?.seq ?? 0) + 1,
    eventType,
    actorSessionId: null,
    handoffId: null,
    detail,
    createdAt: new Date(0).toISOString(),
  }))
}

function admissionDetail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { admissionId: 'admission-test', stoppedEpoch: 2, nativeMessageIds: ['native-test'], text: 'test', ...overrides }
}

function updateCollaboration(world: Mounted, update: Partial<CollaborationRecord>): void {
  const lead = brandAs<'LeadSessionId'>('lead')
  const record = world.store.getCollaboration(lead)!
  world.store.transaction(lead, tx => tx.updateCollaboration({ ...record, ...update }))
}

function actor(world: Mounted, epoch?: number): TrustedActor {
  const lead = brandAs<'LeadSessionId'>('lead')
  const sessionId = brandAs<'NativeSessionId'>('lead')
  world.coordinator.ensureLeadDomain(sessionId)
  world.coordinator.leadTurnStarted(sessionId)
  return { leadSessionId: lead, sessionId, role: 'lead', epoch: epoch ?? world.coordinator.authorityOf('lead')!.epoch }
}

function operation(seed: string, epoch: number) {
  const operationKey = deriveOperationKey({ kind: 'task-select', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed })
  return { operationKey, payloadHash: hashPayload({ seed }), rootCallId: 'root-' + seed, callId: 'call-' + seed, epoch }
}

function opForPlan(): OperationKey {
  return deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'stale-root', callId: 'stale-call' })
}

function openTask(world: Mounted): string {
  actor(world)
  const id = world.coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>('lead'),
    sessionId: brandAs<'NativeSessionId'>('lead'),
    nativeMessageId: 'native-original',
    text: 'original objective',
  })
  if (id === null) throw new Error('expected task')
  return String(id)
}

function planAndBatch(world: Mounted): { planId: string; batchId: string } {
  const lead = actor(world)
  const plan = world.coordinator.planSet({
    actor: lead,
    operationKey: deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'plan-root', callId: 'plan-call' }),
    payloadHash: hashPayload({ plan: true }),
    input: {
      objective: 'original objective', constraints: [],
      criteria: [{ criterionId: 'C1', description: 'done', required: true, evidenceRequired: false }],
      tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    },
  })
  const batch = world.coordinator.batchDefine({
    actor: lead,
    operationKey: deriveOperationKey({ kind: 'batch', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'batch-root', callId: 'batch-call' }),
    payloadHash: hashPayload({ batch: true }),
    input: { planRevision: 1, objective: 'original objective', constraints: [], criteria: [{ criterionId: 'C1', description: 'done', required: true, evidenceRequired: false }], taskIds: ['T1'] },
  })
  return { planId: plan.planId, batchId: batch.batchId }
}

describe('DEC-B3-08 Stop retention and task decision', () => {
  it('enforces every business execution predicate without a selected-generation exception', () => {
    const world = mount()
    actor(world)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    const collaboration = snapshot.collaboration!
    const binding = snapshot.bindings.find(entry => entry.role === 'lead')!
    expect(canExecuteBusinessTools(collaboration, binding)).toBe(true)
    expect(canExecuteBusinessTools({ ...collaboration, stopRequested: true }, binding)).toBe(false)
    expect(canExecuteBusinessTools({ ...collaboration, ownerSessionId: null }, binding)).toBe(false)
    expect(canExecuteBusinessTools(collaboration, { ...binding, lifecycle: 'retained' })).toBe(false)
    expect(canExecuteBusinessTools({ ...collaboration, phase: 'sidekick-active' }, binding)).toBe(false)
    expect(() => assertCanExecuteBusinessTools({ ...collaboration, stopRequested: true }, binding)).toThrow(/stopped/)
    expect(() => assertCanExecuteBusinessTools({ ...collaboration, phase: 'uncertain' }, binding)).toThrow(/UNCERTAIN_EFFECT|uncertain/)
    expect(() => assertCanExecuteBusinessTools({ ...collaboration, phase: 'paused' }, binding)).toThrow(/INVALID_STATE|paused/)
    expect(() => assertCanExecuteBusinessTools(collaboration, { ...binding, lifecycle: 'ended' })).toThrow(/not live/)
    expect(() => assertCanExecuteBusinessTools({ ...collaboration, ownerSessionId: null }, binding)).toThrow(/does not own/)
    expect(() => assertCanExecuteBusinessTools({ ...collaboration, phase: 'idle' }, binding)).toThrow(/cannot execute/)
  })

  it('preserves Lead, UserTask, Plan and accepted work while permanently withdrawing the old epoch', () => {
    const world = mount()
    const taskId = openTask(world)
    const { planId, batchId } = planAndBatch(world)
    const before = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    const stopped = world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    expect(stopped.persisted).toBe(true)
    const retainedInTransaction = world.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.userTasks())
    expect(retainedInTransaction.map(task => task.userTaskId)).toContain(taskId)
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(after.collaboration?.activeUserTaskId).toBe(taskId)
    expect(after.collaboration?.stopRequested).toBe(true)
    expect(after.collaboration?.epoch).toBe(before.collaboration!.epoch + 1)
    expect(after.userTasks.find(task => task.userTaskId === taskId)?.status).toBe('active')
    expect(after.plans.find(plan => plan.planId === planId)?.objective).toBe('original objective')
    expect(after.batches.find(batch => batch.batchId === batchId)?.status).toBe('cancelled')
    expect(after.bindings.find(binding => binding.role === 'lead')?.lifecycle).toBe('live')
    expect(world.coordinator.authorityOf('lead')?.epoch).toBe(after.collaboration?.epoch)
    expect(world.coordinator.evaluateExecution('lead')).toMatchObject({ allowed: false, code: 'STOPPED' })
    expect(() => world.coordinator.planGet({ actor: actor(world), input: {} })).toThrow(/stopped/)
  })

  it('admits only a new exact native user message and binds the stopped epoch', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    const stoppedEpoch = world.coordinator.authorityOf('lead')!.epoch
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), text: 'internal' })).toBeNull()
    const taskId = world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    expect(taskId).not.toBeNull()
    const decision = world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))
    expect(decision).toMatchObject({ status: 'awaiting', stoppedEpoch, nativeMessageIds: ['native-new'] })
    expect(world.coordinator.authorityOf('lead')?.epoch).toBe(stoppedEpoch + 1)
    const replay = world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    expect(replay).toBe(taskId)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead')).audit.filter(event => event.eventType === 'task-decision.admitted')).toHaveLength(1)
  })

  it('continues the same UserTask and Plan in a new epoch without reviving old execution records', () => {
    const world = mount()
    const taskId = openTask(world)
    const { planId, batchId } = planAndBatch(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const before = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    const requestEpoch = world.coordinator.authorityOf('lead')!.epoch
    expect(world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 7)).toBe(true)
    expect(world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 7)).toBe(false)
    const selected = world.coordinator.selectTask({ actor: actor(world, requestEpoch), ...operation('select-a', requestEpoch), input: { choice: 'continue-existing' } })
    expect(selected).toMatchObject({ choice: 'continue-existing', userTaskId: taskId, epoch: requestEpoch + 1 })
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(after.collaboration?.activeUserTaskId).toBe(taskId)
    expect(after.collaboration?.stopRequested).toBe(false)
    expect(after.collaboration?.epoch).toBe(requestEpoch + 1)
    expect(after.plans.find(plan => plan.planId === planId)?.revision).toBe(before.plans.find(plan => plan.planId === planId)?.revision)
    expect(after.batches.find(batch => batch.batchId === batchId)?.status).toBe('cancelled')
    expect(after.activations).toEqual(before.activations)
    expect(after.handoffs).toEqual(before.handoffs)
    expect(after.effects).toEqual(before.effects)
    expect(after.continuations).toEqual(before.continuations)
    expect(world.coordinator.evaluateExecution('lead')).toEqual({ allowed: true })
    expect(() => world.coordinator.planSet({ actor: actor(world, requestEpoch), operationKey: opForPlan(), payloadHash: hashPayload({ stale: true }), input: { objective: 'stale', constraints: [], criteria: [], tasks: [] } })).toThrow()
  })

  it('starts a unique B and legally cancels unaccepted A while preserving its history', () => {
    const world = mount()
    const taskA = openTask(world)
    const { planId, batchId } = planAndBatch(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'new objective' })
    const requestEpoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    const selected = world.coordinator.selectTask({ actor: actor(world, requestEpoch), ...operation('select-b', requestEpoch), input: { choice: 'start-new', objective: 'new objective' } })
    expect(selected.userTaskId).not.toBe(taskA)
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(after.collaboration?.activeUserTaskId).toBe(selected.userTaskId)
    expect(after.userTasks.find(task => task.userTaskId === taskA)?.status).toBe('cancelled')
    expect(after.userTasks.find(task => task.userTaskId === selected.userTaskId)).toMatchObject({ status: 'active', objective: 'new objective' })
    expect(after.plans.find(plan => plan.planId === planId)?.userTaskId).toBe(taskA)
    expect(after.plans.find(plan => plan.planId === planId)?.status).toBe('cancelled')
    expect(after.batches.find(batch => batch.batchId === batchId)?.status).toBe('cancelled')
    expect(after.plans.some(plan => plan.userTaskId === selected.userTaskId)).toBe(false)
    expect(after.batches.some(batch => batch.userTaskId === selected.userTaskId)).toBe(false)
  })

  it('is idempotent by native operation and refuses stale or unadmitted selections', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(() => world.coordinator.selectTask({ actor: actor(world), ...operation('none', 0), input: { choice: 'continue-existing' } })).toThrow()
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('early', epoch), input: { choice: 'continue-existing' } })).toThrow()
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    const request = { actor: actor(world, epoch), ...operation('same', epoch), input: { choice: 'continue-existing' as const } }
    const first = world.coordinator.selectTask(request)
    const second = world.coordinator.selectTask(request)
    expect(second).toEqual(first)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead')).audit.filter(event => event.eventType === 'task-decision.selected')).toHaveLength(1)
    expect(() => world.coordinator.selectTask({ ...request, payloadHash: hashPayload({ different: true }) })).toThrow()
  })

  it('reconstructs awaiting and selected decisions from SQLite after restart', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const restarted = new FusionCoordinator({ store: world.store })
    restarted.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
    expect(restarted.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'awaiting', nativeMessageIds: ['native-new'] })
    const epoch = restarted.authorityOf('lead')!.epoch
    restarted.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 3)
    restarted.selectTask({ actor: { ...actor(world), epoch }, ...operation('restart', epoch), input: { choice: 'continue-existing' } })
    const again = new FusionCoordinator({ store: world.store })
    expect(again.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'selected', requestTurn: 3 })
  })

  it('preserves an accepted Plan when New B ends an unclosed active UserTask', () => {
    const world = mount()
    const taskA = openTask(world)
    const lead = actor(world)
    const plan = world.coordinator.planSet({
      actor: lead,
      operationKey: deriveOperationKey({ kind: 'plan', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'accepted-plan-root', callId: 'accepted-plan-call' }),
      payloadHash: hashPayload({ acceptedPlan: true }),
      input: { objective: 'accepted objective', constraints: [], criteria: [{ criterionId: 'C1', description: 'done', required: true, evidenceRequired: false }], tasks: [{ taskId: 'T1', title: 'lead work', description: 'lead work', assignee: 'lead', dependsOn: [], criteria: [] }] },
    })
    world.coordinator.taskProgress({ actor: lead, operationKey: deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'accepted-run', callId: 'accepted-run' }), payloadHash: hashPayload({ run: true }), input: { taskId: 'T1', status: 'running' } })
    world.coordinator.taskProgress({ actor: lead, operationKey: deriveOperationKey({ kind: 'progress', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'accepted-implemented', callId: 'accepted-implemented' }), payloadHash: hashPayload({ implemented: true }), input: { taskId: 'T1', status: 'implemented' } })
    world.coordinator.globalAccept({
      actor: lead,
      operationKey: deriveOperationKey({ kind: 'global-accept', leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'accepted-global-root', callId: 'accepted-global-call' }),
      payloadHash: hashPayload({ acceptedGlobal: true }),
      input: { planRevision: plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'done' }], taskAcceptances: [{ taskId: 'T1', verdict: 'pass', criteriaResults: [] }] },
    })
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead')).userTasks.find(task => task.userTaskId === taskA)?.status).toBe('accepted')
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'accepted-plan-new', text: 'new objective' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    const selected = world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('accepted-plan-select', epoch), input: { choice: 'start-new', objective: 'new objective' } })
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(selected.userTaskId).not.toBe(taskA)
    expect(after.userTasks.find(task => task.userTaskId === taskA)?.status).toBe('accepted')
    expect(after.plans.find(entry => entry.planId === plan.planId)?.status).toBe('accepted')
    expect(after.acceptances.some(entry => entry.kind === 'global' && entry.verdict === 'pass')).toBe(true)
  })

  it('starts a fresh decision after a later Stop instead of reusing an earlier selection', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'first stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'first-new', text: 'continue' })
    const firstEpoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    world.coordinator.selectTask({ actor: actor(world, firstEpoch), ...operation('first-select', firstEpoch), input: { choice: 'continue-existing' } })
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'second stop')
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'stopped' })
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'second-new', text: 'continue again' })
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'awaiting', nativeMessageIds: ['second-new'] })
  })

  it('refuses non-Lead input and records an empty native objective as null', () => {
    const world = mount()
    actor(world)
    expect(() => world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('other'), text: 'input' })).toThrow(/non-Lead/)
    const id = world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), text: '' })
    expect(id).not.toBeNull()
    expect(world.store.listUserTasks(brandAs<'LeadSessionId'>('lead'))[0]?.objective).toBeNull()
  })

  it('reports a missing domain and refuses input without a native identity or retained task', () => {
    const world = mount()
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('missing'))).toMatchObject({ status: 'invalid', reason: 'domain missing' })
    actor(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop without task')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), text: 'internal' })).toBeNull()
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'new task' })).toBeNull()
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'awaiting', nativeMessageIds: ['native-new'] })
  })

  it('returns null for replayed and later admissions when no UserTask is retained', () => {
    const world = mount()
    actor(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'first', text: 'first' })
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'first', text: 'replay' })).toBeNull()
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'second', text: 'second' })).toBeNull()
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'third', text: 'third' })).toBeNull()
  })

  it('refuses admission before convergence and input while paused', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'too-early', text: 'continue' })).toBeNull()
    expect(world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)).toBe(false)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const paused = mount()
    openTask(paused)
    paused.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    expect(paused.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'paused-input', text: 'continue' })).toBeNull()
  })

  it.each([
    ['non-object admission', 'task-decision.admitted', []],
    ['missing admission fields', 'task-decision.admitted', { admissionId: 'bad' }],
    ['empty native identities', 'task-decision.admitted', admissionDetail({ nativeMessageIds: [] })],
    ['non-string native identity', 'task-decision.admitted', admissionDetail({ nativeMessageIds: [1] })],
    ['generation mismatch', 'task-decision.admitted', admissionDetail({ stoppedEpoch: 99 })],
  ])('fails closed on %s', (_label, eventType, detail) => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    appendAudit(world, eventType, detail)
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'invalid' })
    expect(world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })).toBeNull()
  })

  it('fails closed on malformed request-use and selection journal entries', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    appendAudit(world, 'task-decision.admitted', admissionDetail())
    appendAudit(world, 'task-decision.request-started', { admissionId: 'wrong', turn: 1 })
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'invalid', reason: 'malformed request use' })
    appendAudit(world, 'task-decision.request-started', { admissionId: 'admission-test', turn: 1 })
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'invalid', reason: 'malformed request use' })
  })

  it('rejects a malformed committed selection during audit reconstruction', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    appendAudit(world, 'task-decision.admitted', admissionDetail())
    appendAudit(world, 'task-decision.request-started', { admissionId: 'admission-test', turn: 1 })
    appendAudit(world, 'task-decision.selected', { admissionId: 'admission-test', userTaskId: 'ut-1', epoch: 4, choice: 'invalid' })
    expect(world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toMatchObject({ status: 'invalid', reason: 'malformed selection' })
  })

  it('rejects malformed selection replay and non-Lead or stale selection actors', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    const operationKey = operation('malformed-replay', epoch).operationKey
    appendAudit(world, 'task-decision.selected', { admissionId: 'admission-test', requestTurn: 1, userTaskId: 'ut-1', epoch: 4, choice: 'bad', operationKey: String(operationKey), payloadHash: hashPayload({ seed: 'malformed-replay' }) })
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('malformed-replay', epoch), input: { choice: 'continue-existing' } })).toThrow(/unreadable/)
  })

  it('rejects Sidekick actors and selections without convergence or awaiting reason', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    world.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.insertRoleBinding({ leadSessionId: brandAs<'LeadSessionId'>('lead'), nativeSessionId: brandAs<'NativeSessionId'>('sidekick'), role: 'sidekick', userTaskId: null, batchId: null, activationId: null, route: {}, lifecycle: 'live', boundAt: new Date(0).toISOString(), endedAt: null }))
    expect(() => world.coordinator.selectTask({ actor: { leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('sidekick'), role: 'sidekick', epoch }, ...operation('sidekick-select', epoch), input: { choice: 'continue-existing' } })).toThrow(/only the Lead/)
    updateCollaboration(world, { convergence: 'cancel-requested' })
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('unconverged-select', epoch), input: { choice: 'continue-existing' } })).toThrow(/not converged/)
    updateCollaboration(world, { convergence: 'settled', reasonCode: null })
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('wrong-reason', epoch), input: { choice: 'continue-existing' } })).toThrow(/not awaiting/)
  })

  it('validates selection objectives and retained-task eligibility', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('missing-objective', epoch), input: { choice: 'start-new' } })).toThrow(/requires an objective/)
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('blank-objective', epoch), input: { choice: 'start-new', objective: '  ' } })).toThrow(/requires an objective/)
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('extra-objective', epoch), input: { choice: 'continue-existing', objective: 'extra' } })).toThrow(/does not accept/)
    const task = world.store.listUserTasks(brandAs<'LeadSessionId'>('lead'))[0]!
    world.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.updateUserTaskStatus(task.userTaskId, 'cancelled', new Date(0).toISOString()))
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('cancelled-task', epoch), input: { choice: 'continue-existing' } })).toThrow(/not active/)
  })

  it('rejects Continue when no retained UserTask exists', () => {
    const world = mount()
    actor(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'new task' })
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead'), 1)
    expect(() => world.coordinator.selectTask({ actor: actor(world, epoch), ...operation('no-task', epoch), input: { choice: 'continue-existing' } })).toThrow(/no retained task/)
  })

  it('fails closed when SQLite cannot journal admission or selection', () => {
    const world = mount()
    openTask(world)
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'trusted stop')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    world.database.close()
    expect(() => world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>('lead'), sessionId: brandAs<'NativeSessionId'>('lead'), nativeMessageId: 'native-new', text: 'continue' })).toThrow()
    expect(() => world.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>('lead'))).toThrow()
  })
})
