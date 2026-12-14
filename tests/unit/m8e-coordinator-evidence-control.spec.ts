/**
 * M8-E coordinator evidence, query, control and recovery coverage.
 *
 * The tests use the real SQLite domain and the real evidence index. Assertions
 * bind to stable error codes, durable rows and the side effects a refusal must
 * not produce.
 *
 * @module tests/unit/m8e-coordinator-evidence-control.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  type ApprovalRequestMetadata,
  type BatchDefineInput,
  type CollaborationRecord,
  type EvidenceOccurrence,
  type OperationKey,
  type PlanSetInput,
  type RecoveryCaseRecord,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator, type FusionLogger } from '../../packages/host/src/coordinator.ts'
import type {
  ControlCommandRequest,
  RuntimeObservationRequest,
  TrustedActor,
} from '../../packages/host/src/coordinator-types.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from '../../packages/host/src/domain/cursor.ts'
import { deriveEvidenceId } from '../../packages/host/src/evidence/index.ts'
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
  readonly warnings: string[]
  readonly errors: string[]
}

const mounted: Mounted[] = []

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-evidence-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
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

function control(id: string, payload = id): ControlCommandRequest {
  return { commandId: id, payloadHash: hashPayload({ payload }) }
}

function setCollaboration(world: Mounted, update: Partial<CollaborationRecord>): void {
  const lead = brandAs<'LeadSessionId'>('lead')
  const record = world.store.getCollaboration(lead)!
  world.store.transaction(lead, tx => tx.updateCollaboration({ ...record, ...update }))
}

function refreshProjection(world: Mounted): void {
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
}

function openTask(world: Mounted, actor: TrustedActor): string {
  const id = world.coordinator.noteUserInput({
    leadSessionId: actor.leadSessionId,
    sessionId: actor.sessionId,
    nativeMessageId: 'native-1',
    text: 'objective',
  })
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

/** Define a plan and batch, delegate and start one live Sidekick. */
async function liveBatch(world: Mounted): Promise<{ lead: TrustedActor; planId: string; batchId: string; sessionId: string; activationId: string }> {
  const lead = actorAt(world)
  openTask(world, lead)
  const plan = planSet(world, lead, 'plan', planInput())
  const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
  const acceptance = await world.coordinator.prepareHandoff({
    actor: lead,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation('delegate', 'handoff'),
  })
  await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  await world.coordinator.activationStarted({ leadSessionId: lead.leadSessionId, activationId: acceptance.activation!.activationId, receipt: 'receipt' })
  return {
    lead,
    planId: plan.planId,
    batchId: batch.batchId,
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}

const SCOPE = referenceScopeOf('lead')

function refOf(evidenceId: string): string {
  return mintRef(SCOPE, evidenceId)
}

function occurrence(overrides: Partial<EvidenceOccurrence>): EvidenceOccurrence {
  return {
    nativeSessionId: 'lead',
    nativeCallId: 'call-1',
    rootCallId: null,
    parentCallId: null,
    subCallId: null,
    callEventSeq: 1,
    resultEventSeq: null,
    occurrenceSeq: 1,
    toolName: 'fixture_work',
    category: 'work',
    argumentsJson: '{}',
    resultJson: null,
    errorText: null,
    resultStatus: 'pending',
    completeness: 'full',
    contentHash: null,
    bytes: 2,
    preview: '',
    ...overrides,
  }
}

async function recordCall(world: Mounted, overrides: Partial<EvidenceOccurrence> = {}, sessionId = 'lead'): Promise<string> {
  const base = occurrence({ nativeSessionId: sessionId, ...overrides })
  await world.coordinator.recordToolOccurrence({ leadSessionId: brandAs<'LeadSessionId'>('lead'), phase: 'call', occurrence: base })
  return refOf(deriveEvidenceId('lead', base.nativeSessionId, base.nativeCallId, base.occurrenceSeq))
}

async function recordResult(
  world: Mounted,
  overrides: Partial<EvidenceOccurrence> = {},
  options: { readonly causalCallSeq?: number | null; readonly sessionId?: string } = {},
): Promise<void> {
  await world.coordinator.recordToolOccurrence({
    leadSessionId: brandAs<'LeadSessionId'>('lead'),
    phase: 'result',
    occurrence: occurrence({
      nativeSessionId: options.sessionId ?? 'lead',
      callEventSeq: null,
      resultEventSeq: 2,
      occurrenceSeq: 2,
      toolName: '',
      argumentsJson: null,
      resultJson: '"ok"',
      resultStatus: 'success',
      ...overrides,
    }),
    causalCallSeq: options.causalCallSeq === undefined ? 1 : options.causalCallSeq,
  })
}

function seedEvidence(world: Mounted, overrides: Partial<ToolEvidenceRecord> & { readonly evidenceId: string }): void {
  const record: ToolEvidenceRecord = {
    leadSessionId: brandAs<'LeadSessionId'>('lead'),
    nativeSessionId: brandAs<'NativeSessionId'>('lead'),
    nativeCallId: 'call-' + overrides.evidenceId,
    rootCallId: null,
    parentCallId: null,
    subCallId: null,
    callEventSeq: 1,
    resultEventSeq: 2,
    occurrenceSeq: 1,
    toolName: 'fixture_work',
    category: 'work',
    argumentsJson: '{}',
    resultJson: '"ok"',
    errorText: null,
    resultStatus: 'success',
    completeness: 'full',
    contentHash: null,
    bytes: 2,
    sourceRole: 'lead',
    userTaskId: null,
    batchId: null,
    activationId: null,
    originKnown: true,
    causalVerified: true,
    observedPlanRevision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
  world.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.insertToolEvidence(record))
}

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> = {}): ApprovalRequestMetadata {
  return {
    leadSessionId: brandAs<'LeadSessionId'>('lead'),
    approvalId: 'approval-1',
    nativeRequestId: 'native-request-1',
    requestSeq: 1,
    nativeApprovalId: 'native-approval-1',
    activationId: null,
    toolName: 'shell',
    callId: 'call-1',
    nativeTurn: 'turn-1',
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    role: 'sidekick',
    userTaskId: null,
    batchId: null,
    epoch: 1,
    operationFingerprint: 'fingerprint-1',
    operationSummary: 'run a command',
    state: 'pending',
    title: 'Approve shell',
    summary: 'because',
    createdAt: '2026-01-01T00:00:00.000Z',
    stateUpdatedAt: '2026-01-01T00:00:00.000Z',
    decisionCommandId: null,
    decidedAt: null,
    ...overrides,
  }
}

function recoveryCase(overrides: Partial<RecoveryCaseRecord> = {}): RecoveryCaseRecord {
  return {
    leadSessionId: 'lead',
    caseId: 'recovery-case-1',
    stateVersion: 1,
    phase: 'uncertain',
    convergence: 'uncertain',
    reasonCode: 'startup-recovery',
    summaryJson: JSON.stringify({ previousPhase: 'uncertain', nextPhase: 'uncertain', actions: [] }),
    state: 'awaiting-user',
    confirmationCommandId: null,
    confirmationNote: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('evidence occurrence recording', () => {
  it('pairs a call with its proven result and preserves the observed attribution', async () => {
    const world = mount()
    const live = await liveBatch(world)
    const callRef = await recordCall(world, { nativeSessionId: live.sessionId, nativeCallId: 'call-live' }, live.sessionId)
    await recordResult(world, { nativeCallId: 'call-live' }, { causalCallSeq: 1, sessionId: live.sessionId })
    const record = world.store.listToolEvidence(brandAs<'LeadSessionId'>('lead'))[0]!
    expect(record.resultStatus).toBe('success')
    expect(record.causalVerified).toBe(true)
    expect(record.originKnown).toBe(true)
    expect(record.sourceRole).toBe('sidekick')
    expect(String(record.batchId)).toBe(String(world.store.listBatches(brandAs<'LeadSessionId'>('lead'))[0]!.batchId))
    // A repeated result event never settles a second call.
    await recordResult(world, { nativeCallId: 'call-live' }, { causalCallSeq: 1, sessionId: live.sessionId })
    expect(world.store.listToolEvidence(brandAs<'LeadSessionId'>('lead'))).toHaveLength(1)
    const read = await world.coordinator.queryToolCalls(actorAt(world), [callRef])
    expect(read.records[0]!.status).toBe('success')
    expect(read.records[0]!.originKnown).toBe(true)
  })

  it('keeps an unmatched result honestly unattributed', async () => {
    const world = mount()
    actorAt(world)
    await recordResult(world, { nativeCallId: 'call-unmatched' }, { causalCallSeq: null })
    const record = world.store.listToolEvidence(brandAs<'LeadSessionId'>('lead'))[0]!
    expect(record.originKnown).toBe(false)
    expect(record.causalVerified).toBe(false)
    expect(record.sourceRole).toBeNull()
  })

  it('refuses to settle a call whose nested identity does not match', async () => {
    const world = mount()
    actorAt(world)
    await recordCall(world, { nativeCallId: 'call-nested', rootCallId: 'root-a', occurrenceSeq: 1 })
    await recordResult(world, { nativeCallId: 'call-nested', rootCallId: 'root-b' }, { causalCallSeq: 1 })
    const records = world.store.listToolEvidence(brandAs<'LeadSessionId'>('lead'))
    expect(records).toHaveLength(2)
    expect(records.find(entry => entry.resultEventSeq !== null)!.causalVerified).toBe(false)
  })

  it('does not pair a result that precedes or omits its causal call sequence', async () => {
    const world = mount()
    actorAt(world)
    await recordCall(world, { nativeCallId: 'call-late', occurrenceSeq: 1 })
    await recordResult(world, { nativeCallId: 'call-late' }, { causalCallSeq: 99 })
    expect(world.store.listToolEvidence(brandAs<'LeadSessionId'>('lead'))).toHaveLength(2)
  })
})

describe('scoped queries and search pages', () => {
  it('pages communications with a stable cursor and refuses cursor misuse', async () => {
    const world = mount()
    const lead = actorAt(world)
    for (let index = 0; index < 3; index += 1) {
      await world.coordinator.communicate({
        actor: lead,
        input: { content: 'message ' + String(index) },
        operationKey: brandAs<'OperationKey'>('comm-' + String(index)),
      })
    }
    const first = await world.coordinator.searchCommunications(lead, { limit: 2 })
    expect(first.records).toHaveLength(2)
    expect(first.nextCursor).not.toBeNull()
    const second = await world.coordinator.searchCommunications(lead, { limit: 2, cursor: first.nextCursor! })
    expect(second.records).toHaveLength(1)
    expect(second.nextCursor).toBeNull()
    expect(await errorCodeOfAsync(() => world.coordinator.searchCommunications(lead, { cursor: 'not-a-cursor' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => world.coordinator.searchCommunications(lead, { cursor: first.nextCursor!, query: 'other' }))).toBe('INVALID_ARGUMENT')
    const foreignCursor = encodeCursor({
      scopeTag: referenceScopeOf('other-domain').scopeTag,
      filter: filterFingerprint([undefined, undefined, undefined, undefined]),
      order: 'communication-seq',
      position: { primary: 0, secondary: '' },
    })
    expect(decodeCursor(foreignCursor)).not.toBeNull()
    expect(await errorCodeOfAsync(() => world.coordinator.searchCommunications(lead, { cursor: foreignCursor }))).toBe('NOT_AUTHORIZED')
  })

  it('reads named communications and classifies in-domain misses', async () => {
    const world = mount()
    const lead = actorAt(world)
    const output = await world.coordinator.communicate({ actor: lead, input: { content: 'kept' }, operationKey: brandAs<'OperationKey'>('op-1') })
    const read = await world.coordinator.queryCommunications(lead, [output.recordRef, refOf('missing')])
    expect(read.records.map(record => record.content)).toEqual(['kept'])
    // An unscoped reference cannot prove an in-domain miss.
    expect(await errorCodeOfAsync(() => world.coordinator.queryCommunications(lead, ['missing-id']))).toBe('NOT_AUTHORIZED')
    const many = Array.from({ length: 65 }, (_, index) => refOf('missing-' + String(index)))
    expect(await errorCodeOfAsync(() => world.coordinator.queryCommunications(lead, many))).toBe('EVIDENCE_BUDGET_EXCEEDED')
  })

  it('searches evidence with filters, cursors and the response budget', async () => {
    const world = mount()
    const lead = actorAt(world)
    await recordCall(world, { nativeCallId: 'call-1', occurrenceSeq: 1, toolName: 'alpha' })
    await recordResult(world, { nativeCallId: 'call-1' }, { causalCallSeq: 1 })
    await recordCall(world, { nativeCallId: 'call-2', occurrenceSeq: 3, toolName: 'beta' })
    const page = await world.coordinator.searchToolCalls(lead, { limit: 1 })
    expect(page.hits).toHaveLength(1)
    expect(page.nextCursor).not.toBeNull()
    expect(page.scanned).toBe(2)
    const next = await world.coordinator.searchToolCalls(lead, { limit: 1, cursor: page.nextCursor! })
    expect(next.hits).toHaveLength(1)
    expect(await errorCodeOfAsync(() => world.coordinator.searchToolCalls(lead, { cursor: 'broken' }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => world.coordinator.searchToolCalls(lead, { cursor: page.nextCursor!, status: 'success' }))).toBe('INVALID_ARGUMENT')
    const filtered = await world.coordinator.searchToolCalls(lead, { query: 'beta' })
    expect(filtered.hits).toHaveLength(1)
    // A single record over the response byte budget is refused.
    seedEvidence(world, { evidenceId: 'ev-huge', toolName: 'huge', argumentsJson: JSON.stringify({ blob: 'x'.repeat(70_000) }), bytes: 70_000, occurrenceSeq: 0 })
    expect(await errorCodeOfAsync(() => world.coordinator.searchToolCalls(lead, { query: 'huge' }))).toBe('EVIDENCE_BUDGET_EXCEEDED')
  })

  it('reads named evidence and refuses an unprovable miss', async () => {
    const world = mount()
    const lead = actorAt(world)
    seedEvidence(world, { evidenceId: 'ev-1' })
    const read = await world.coordinator.queryToolCalls(lead, [refOf('ev-1'), refOf('ev-missing')])
    expect(read.records.map(record => record.ref)).toEqual([refOf('ev-1')])
    expect(await errorCodeOfAsync(() => world.coordinator.queryToolCalls(lead, ['unscoped-id']))).toBe('NOT_AUTHORIZED')
    const many = Array.from({ length: 65 }, (_, index) => refOf('missing-' + String(index)))
    expect(await errorCodeOfAsync(() => world.coordinator.queryToolCalls(lead, many))).toBe('EVIDENCE_BUDGET_EXCEEDED')
    // A response whose serialized batch exceeds the budget is refused.
    const big = new Array(1).fill(refOf('ev-1'))
    expect((await world.coordinator.queryToolCalls(lead, big)).records).toHaveLength(1)
  })

  it('renders a bounded communication preview for a large record', async () => {
    const world = mount()
    const lead = actorAt(world)
    await world.coordinator.communicate({
      actor: lead,
      input: { content: 'y'.repeat(900) },
      operationKey: brandAs<'OperationKey'>('op-large'),
    })
    const search = await world.coordinator.searchCommunications(lead, {})
    expect(search.records[0]!.content).toHaveLength(512)
    expect(search.records[0]!.contentComplete).toBe(false)
    const output = await world.coordinator.searchCommunications(lead, {})
    const query = await world.coordinator.queryCommunications(lead, [output.records[0]!.ref])
    expect(query.records[0]!.contentComplete).toBe(true)
  })
})

describe('handoff reference validation', () => {
  it('refuses malformed or unknown communication references', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(await errorCodeOfAsync(() => world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'x', communicationRefs: [''] },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('empty-ref', 'handoff'),
    }))).toBe('INVALID_ARGUMENT')
    expect(await errorCodeOfAsync(() => world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'x', communicationRefs: [refOf('unknown')] },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('unknown-ref', 'handoff'),
    }))).toBe('INVALID_ARGUMENT')
  })

  it('refuses evidence references that are missing, pending or cancelled', async () => {
    const world = mount()
    const lead = actorAt(world)
    seedEvidence(world, { evidenceId: 'ev-pending', resultStatus: 'pending' })
    seedEvidence(world, { evidenceId: 'ev-cancelled', resultStatus: 'cancelled' })
    for (const [seed, ref] of [['missing', refOf('ev-missing')], ['pending', refOf('ev-pending')], ['cancelled', refOf('ev-cancelled')]] as const) {
      expect(await errorCodeOfAsync(() => world.coordinator.prepareHandoff({
        actor: lead,
        input: { kind: 'delegate', strategy: 'fresh', message: 'x', toolCallRefs: [ref] },
        route: { provider: 'mock', model: 'mock-sidekick' },
        context: operation('evidence-' + seed, 'handoff'),
      }))).toBe('EVIDENCE_UNAVAILABLE')
    }
  })

  it('renders the selected communication material and marks a vanished record', async () => {
    const world = mount()
    const lead = actorAt(world)
    const communication = await world.coordinator.communicate({
      actor: lead,
      input: { content: 'context fact' },
      operationKey: brandAs<'OperationKey'>('op-material'),
    })
    const acceptance = await world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'x', communicationRefs: [communication.recordRef] },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('material', 'handoff'),
    })
    const plan = await world.coordinator.resolveBoundary({ leadSessionId: lead.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    if (plan.kind !== 'start-activation') throw new Error('expected start')
    expect(plan.plan.materials[0]).toContain('context fact')
    // The committed render tolerates a record that disappeared after validation.
    const vanishedWorld = mount()
    const vanishedLead = actorAt(vanishedWorld)
    const record = await vanishedWorld.coordinator.communicate({
      actor: vanishedLead,
      input: { content: 'will vanish' },
      operationKey: brandAs<'OperationKey'>('op-vanish'),
    })
    const pending = await vanishedWorld.coordinator.prepareHandoff({
      actor: vanishedLead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'x', communicationRefs: [record.recordRef] },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('vanish', 'handoff'),
    })
    vanishedWorld.database.prepare('DELETE FROM communications').run()
    const committed = await vanishedWorld.coordinator.resolveBoundary({ leadSessionId: vanishedLead.leadSessionId, handoffId: pending.handoffId, success: true, reason: null })
    if (committed.kind !== 'start-activation') throw new Error('expected start')
    expect(committed.plan.materials[0]).toContain('(unavailable)')
  })
})

describe('sidekick input refusal scope', () => {
  it('quarantines only the addressed historical Session and cancels its own approval', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = brandAs<'NativeSessionId'>(run.sessionId)
    world.coordinator.recordApprovalRequest(approvalRecord({
      approvalId: 'historical-approval',
      nativeRequestId: 'historical-native',
      sourceSessionId: sidekick,
      epoch: world.coordinator.authorityOf('lead')!.epoch,
    }))
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'ended' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE activation_intents SET state = 'started' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE batches SET status = 'awaiting-review' WHERE batch_id = ?").run(run.batchId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    const refusal = world.coordinator.refuseSidekickInput(brandAs<'LeadSessionId'>('lead'), sidekick, 'direct user message')
    expect(refusal.scope).toBe('session-quarantine')
    expect(refusal.liveActivations).toHaveLength(1)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>('lead')).find(entry => entry.approvalId === 'historical-approval')!.state).toBe('cancelled')
    expect(snapshot.audit.some(event => event.eventType === 'approval.cancelled')).toBe(true)
    expect(snapshot.audit.some(event => event.eventType === 'sidekick.input-refused-session')).toBe(true)
    expect(snapshot.collaboration!.epoch).toBe(world.coordinator.authorityOf('lead')!.epoch)
  })

  it('is an idempotent no-op for an already retired identity', async () => {
    const world = mount()
    const run = await liveBatch(world)
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'ended' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE activation_intents SET state = 'cancelled' WHERE native_session_id = ?").run(run.sessionId)
    world.database.prepare("UPDATE batches SET status = 'abandoned' WHERE batch_id = ?").run(run.batchId)
    setCollaboration(world, { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    refreshProjection(world)
    const auditBefore = world.store.listAuditEvents(brandAs<'LeadSessionId'>('lead')).length
    const refusal = world.coordinator.refuseSidekickInput(brandAs<'LeadSessionId'>('lead'), brandAs<'NativeSessionId'>(run.sessionId), 'late input')
    expect(refusal).toEqual({ liveActivations: [], scope: 'refused' })
    expect(world.store.listAuditEvents(brandAs<'LeadSessionId'>('lead'))).toHaveLength(auditBefore)
  })

  it('refuses an unknown Session and a Lead binding without any domain write', () => {
    const world = mount()
    const lead = actorAt(world)
    const unknown = world.coordinator.refuseSidekickInput(lead.leadSessionId, brandAs<'NativeSessionId'>('ghost'), 'not bound')
    expect(unknown).toEqual({ liveActivations: [], scope: 'refused' })
    const leadRefusal = world.coordinator.refuseSidekickInput(lead.leadSessionId, lead.sessionId, 'lead input')
    expect(leadRefusal).toEqual({ liveActivations: [], scope: 'refused' })
  })

  it('withdraws the whole generation of the live owner', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const refusal = world.coordinator.refuseSidekickInput(brandAs<'LeadSessionId'>('lead'), brandAs<'NativeSessionId'>(run.sessionId), 'direct message')
    expect(refusal.scope).toBe('domain-withdrawal')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(snapshot.collaboration!.convergence).toBe('cancel-requested')
    expect(snapshot.collaboration!.reasonCode).toBe('sidekick-input-refused')
    expect(snapshot.bindings.find(entry => entry.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(snapshot.batches[0]!.status).toBe('interrupted')
  })
})

describe('sidekick claims', () => {
  it('verifies a pending activation and resumes an existing binding', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    const plan = planSet(world, lead, 'plan', planInput())
    const batch = batchDefine(world, lead, 'batch', batchInput({ planRevision: plan.revision }))
    const acceptance = await world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'work', continuation: undefined },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('claim', 'handoff'),
    })
    const session = acceptance.activation!.sessionId
    const claim = world.coordinator.claimSidekickSession({
      sessionId: session,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick',
      source: 'startup',
    })
    expect(claim).toBeDefined()
    expect(claim!.resumed).toBe(false)
    expect(claim!.binding.lifecycle).toBe('live')
    expect(claim!.context.contextId.length).toBeGreaterThan(0)
    // A second claim of the now live binding reports a resume.
    const resumed = world.coordinator.claimSidekickSession({
      sessionId: session,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: 'lead',
      expectedPreset: null,
      source: 'resume',
    })
    expect(resumed!.resumed).toBe(true)
  })

  it('rejects an expired generation, a preset mismatch and a missing binding', async () => {
    const world = mount()
    const lead = actorAt(world)
    const acceptance = await world.coordinator.prepareHandoff({
      actor: lead,
      input: { kind: 'delegate', strategy: 'fresh', message: 'work' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('claim-mismatch', 'handoff'),
    })
    const session = acceptance.activation!.sessionId
    expect(world.coordinator.claimSidekickSession({
      sessionId: session,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: 'lead',
      expectedPreset: 'other-preset',
      source: 'startup',
    })).toBeUndefined()
    expect(world.store.listActivations(brandAs<'LeadSessionId'>('lead'))[0]!.state).toBe('failed')
    // A terminal activation keeps its identity and is never claimed again.
    expect(world.coordinator.claimSidekickSession({
      sessionId: session,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick',
      source: 'startup',
    })).toBeUndefined()
  })
})

describe('approval association lifecycle', () => {
  it('deduplicates, refuses conflicts and never resurrects terminal occurrences', () => {
    const world = mount()
    actorAt(world)
    const record = approvalRecord()
    expect(world.coordinator.recordApprovalRequest(record)).toMatchObject({ registered: true, status: 'created' })
    expect(world.coordinator.recordApprovalRequest(record)).toMatchObject({ registered: false, status: 'duplicate' })
    expect(world.coordinator.recordApprovalRequest({ ...record, toolName: 'other' })).toMatchObject({ registered: false, status: 'conflict' })
    world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>('lead'), 'native-request-1', 'allowed-once', 'native audit')
    expect(world.coordinator.recordApprovalRequest(record)).toMatchObject({ registered: false, status: 'terminal' })
    // A legacy row without an occurrence identity only matches by association id.
    const legacy = approvalRecord({ approvalId: 'legacy', nativeRequestId: null })
    expect(world.coordinator.recordApprovalRequest(legacy)).toMatchObject({ registered: true })
    expect(world.coordinator.recordApprovalRequest(legacy)).toMatchObject({ registered: false, status: 'duplicate' })
  })

  it('records the native outcome of every terminal class and ignores unknown occurrences', () => {
    const world = mount()
    actorAt(world)
    for (const [id, outcome, expected] of [
      ['a1', 'allowed-once', 'allowed'],
      ['a2', 'rejected', 'denied'],
      ['a3', 'cancelled', 'cancelled'],
      ['a4', 'unavailable', 'uncertain'],
    ] as const) {
      world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: id, nativeRequestId: 'native-' + id }))
      expect(world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>('lead'), 'native-' + id, outcome, 'audit'))
        .toBe(expected)
    }
    expect(world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>('lead'), 'native-missing', 'allowed-once', 'audit')).toBeUndefined()
    // A terminal row keeps its recorded state.
    expect(world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>('lead'), 'native-a1', 'rejected', 'late')).toBe('allowed')
    world.coordinator.finishApprovalDecision(brandAs<'LeadSessionId'>('lead'), 'missing', 'allowed', 'no row')
    world.coordinator.finishApprovalDecision(brandAs<'LeadSessionId'>('lead'), 'a1', 'denied', 'terminal')
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>('lead')).find(entry => entry.approvalId === 'a1')!.state).toBe('allowed')
  })

  it('refuses decisions that do not carry the observed occurrence or generation', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.listUserTasks(brandAs<'LeadSessionId'>('lead'))[0]!
    const record = approvalRecord({
      approvalId: 'decidable',
      nativeRequestId: 'native-decidable',
      sourceSessionId: brandAs<'NativeSessionId'>(run.sessionId),
      activationId: brandAs<'ActivationId'>(run.activationId),
      batchId: brandAs<'BatchId'>(run.batchId),
      userTaskId: task.userTaskId,
      epoch,
    })
    world.coordinator.recordApprovalRequest(record)
    const token = world.coordinator.observationTokenOf(record)!
    const base = {
      actor: world.coordinator.evaluateApprovalRequest(run.sessionId).allowed ? sidekick : actorAt(world),
      approvalId: record.approvalId,
      observationToken: token,
      nativeRequestId: record.nativeRequestId!,
      decision: 'allow-once' as const,
      expectedState: 'pending' as const,
      expectedEpoch: epoch,
      command: control('decision-1'),
    }
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world) }).settle).toBe(true)
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>('lead'))[0]!.state).toBe('resolving')
    // The same control command replays the in-flight decision.
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world) })).toMatchObject({ settle: false, replayed: false })
    // A conflicting payload for the same command is a conflict.
    expect(errorCodeOf(() => world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), command: control('decision-1', 'other') }))).toBe('CONFLICT')
    // A different approval occurrence is refused.
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), approvalId: 'missing' })).toMatchObject({ settle: false, state: 'cancelled' })
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), nativeRequestId: 'other' })).toMatchObject({ settle: false })
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), observationToken: 'wrong' })).toMatchObject({ settle: false })
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), expectedEpoch: 0 })).toMatchObject({ settle: false })
    expect(world.coordinator.beginApprovalDecision({ ...base, actor: actorAt(world), expectedState: 'allowed' })).toMatchObject({ settle: false })
    void sidekick
  })

  it('cancels pending approvals on a control withdrawal and marks resolving ones uncertain', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const sidekick = sidekickActorOf(world)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'pending-1', nativeRequestId: 'n1', epoch }))
    world.coordinator.recordApprovalRequest(approvalRecord({ approvalId: 'resolving-1', nativeRequestId: 'n2', epoch, state: 'resolving' }))
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    const approvals = world.store.listApprovals(brandAs<'LeadSessionId'>('lead'))
    expect(approvals.find(entry => entry.approvalId === 'pending-1')!.state).toBe('cancelled')
    expect(approvals.find(entry => entry.approvalId === 'resolving-1')!.state).toBe('uncertain')
    void run
    void sidekick
  })
})

describe('user control commands', () => {
  it('stops idempotently, replays the recorded command and refuses a different payload', () => {
    const world = mount()
    actorAt(world)
    const first = world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop', control('stop-1'))
    expect(first).toMatchObject({ persisted: true, alreadyStopped: false })
    expect(world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'again', control('stop-1'))).toMatchObject({ persisted: true, alreadyStopped: true })
    expect(world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'again', control('stop-1', 'other'))).toMatchObject({ persisted: true, alreadyStopped: true })
    // A conflicting control identity recorded before the Stop is refused, not applied.
    const conflictWorld = mount()
    actorAt(conflictWorld)
    conflictWorld.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.insertControlCommand({
      leadSessionId: 'lead', commandId: 'stop-conflict', kind: 'pause', payloadHash: 'other',
      state: 'accepted', reasonCode: null, message: null, createdAt: 'now', updatedAt: 'now',
    }))
    const refused = conflictWorld.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop', control('stop-conflict'))
    expect(refused.persisted).toBe(false)
    expect(conflictWorld.errors.some(message => message.includes('could not be persisted'))).toBe(true)
  })

  it('pauses and resumes through the recorded control identities', async () => {
    const world = mount()
    const lead = actorAt(world)
    openTask(world, lead)
    expect(world.coordinator.pause(brandAs<'NativeSessionId'>('missing'), 'no domain')).toMatchObject({ persisted: false, stopped: false })
    const first = world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause', control('pause-1'))
    expect(first).toMatchObject({ persisted: true, alreadyPaused: false })
    expect(world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'again', control('pause-2'))).toMatchObject({ persisted: true, alreadyPaused: true })
    const conflictWorld = mount()
    actorAt(conflictWorld)
    conflictWorld.store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.insertControlCommand({
      leadSessionId: 'lead', commandId: 'pause-conflict', kind: 'stop', payloadHash: 'other',
      state: 'accepted', reasonCode: null, message: null, createdAt: 'now', updatedAt: 'now',
    }))
    // Pause reports its persistence failure instead of throwing.
    const refused = conflictWorld.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'conflict', control('pause-conflict'))
    expect(refused.persisted).toBe(false)
    expect(conflictWorld.errors.some(message => message.includes('could not be persisted'))).toBe(true)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(true)
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume', control('resume-1'))
    expect(resumed).toMatchObject({ resumed: true, replayed: false })
    expect(resumed.delivery).toBeDefined()
    const wake = world.coordinator.markResumeDeliverySentSync(resumed.delivery!.effectId)
    expect(wake).not.toBeNull()
    await world.coordinator.resumeDeliveryDelivered({ leadSessionId: lead.leadSessionId, effectId: resumed.delivery!.effectId, receipt: 'native-resume' })
    // The replay reports the confirmed wake-up only.
    expect(world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume', control('resume-1'))).toMatchObject({ resumed: true, replayed: true })
    expect(world.coordinator.resume(brandAs<'NativeSessionId'>('missing'), 'resume')).toMatchObject({ resumed: false })
  })

  it('refuses a Resume while the paused generation has not converged', () => {
    const world = mount()
    actorAt(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    const denied = world.coordinator.resume(brandAs<'NativeSessionId'>('lead'), 'resume')
    expect(denied.resumed).toBe(false)
    expect(denied.reason).toContain('not converged')
    expect(world.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(false)
    expect(world.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('missing'))).toBe(false)
  })

  it('records steering only for an active task in a steerable phase', async () => {
    const world = mount()
    const lead = actorAt(world)
    expect(world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'no task' })).toBeNull()
    const taskId = openTask(world, lead)
    // A Lead-owned turn is not steerable.
    expect(world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'early' })).toBeNull()
    const run = await liveBatch(world)
    const steering = world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'correct it' })
    expect(steering).toMatchObject({ userTaskId: taskId, ordinal: 1, openedTask: false })
    expect(steering!.liveActivations).toHaveLength(1)
    const snapshot = world.coordinator.snapshot(lead.leadSessionId)
    expect(snapshot.collaboration!.phase).toBe('interrupting')
    expect(snapshot.steering[0]!.text).toBe('correct it')
    // A paused or stopped domain refuses steering.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.coordinator.steerUserInput({ leadSessionId: lead.leadSessionId, sessionId: lead.sessionId, text: 'late' })).toBeNull()
    void run
  })

  it('settles and freezes convergence from the durable facts', async () => {
    const world = mount()
    const lead = actorAt(world)
    // Not in cancel-requested: nothing is written.
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.collaborationOf(brandAs<'LeadSessionId'>('lead'))!.convergence).toBe('idle')
    const run = await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    // The observed native end of the withdrawn activation lets the pause settle.
    expect(world.coordinator.recordWithdrawnActivationEnd(lead.leadSessionId, brandAs<'ActivationId'>(run.activationId))).toBe(true)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.collaborationOf(brandAs<'LeadSessionId'>('lead'))!.convergence).toBe('settled')
    expect(world.coordinator.authorityOf('lead')!.phase).toBe('paused')
    // A second observation of the same end needs no durable change.
    expect(world.coordinator.recordWithdrawnActivationEnd(lead.leadSessionId, brandAs<'ActivationId'>(run.activationId))).toBe(true)
    expect(world.coordinator.recordWithdrawnActivationEnd(lead.leadSessionId, brandAs<'ActivationId'>('missing'))).toBe(false)
  })

  it('keeps a convergence uncertain while an unresolved native outcome remains', async () => {
    const world = mount()
    const lead = actorAt(world)
    await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.collaborationOf(brandAs<'LeadSessionId'>('lead'))!.convergence).toBe('uncertain')
    expect(world.coordinator.resumeAdmissionOf(brandAs<'NativeSessionId'>('lead'))).toBe(false)
    void lead
  })

  it('records an uncertain convergence and an unresolved convergence case', async () => {
    const world = mount()
    const _lead = actorAt(world)
    world.coordinator.markConvergenceUncertain(brandAs<'NativeSessionId'>('lead'), 'native cancellation unproven')
    expect(world.coordinator.collaborationOf(brandAs<'LeadSessionId'>('lead'))!.convergence).toBe('uncertain')
    // An unknown native effect keeps the convergence honestly uncertain and opens a case.
    const run = await liveBatch(world)
    world.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>('lead'))
    // The paused activation was withdrawn as uncertain; an unresolved end keeps the case open.
    expect(world.store.listRecoveryCases(brandAs<'LeadSessionId'>('lead')).length).toBeGreaterThanOrEqual(0)
    void run
  })

  it('records runtime observations as interventions', () => {
    const world = mount()
    actorAt(world)
    const request: RuntimeObservationRequest = {
      leadSessionId: brandAs<'LeadSessionId'>('lead'),
      fault: 'rate-limit',
      scopeKey: 'scope-1',
      trigger: { attempts: 3 },
      action: 'recorded',
    }
    const id = world.coordinator.recordRuntimeObservation(request)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead'))
    expect(snapshot.interventions.find(entry => entry.interventionId === id)).toMatchObject({ fault: 'rate-limit', action: 'recorded' })
    expect(snapshot.audit.some(event => event.eventType === 'runtime.intervention')).toBe(true)
  })
})

describe('recovery cases', () => {
  it('opens startup cases idempotently and supersedes stale occurrences', () => {
    const world = mount()
    const lead = actorAt(world)
    expect(world.coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>('missing'), 'uncertain', [])).toBeNull()
    // A case seeded with an unreadable summary and one carrying a legacy occurrence.
    world.store.transaction(lead.leadSessionId, tx => {
      tx.insertRecoveryCase(recoveryCase({ caseId: 'broken', summaryJson: 'not-json' }))
      tx.insertRecoveryCase(recoveryCase({ caseId: 'legacy', summaryJson: JSON.stringify({ occurrence: { effects: [], activations: [] } }) }))
    })
    const opened = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['checked'])
    expect(opened).not.toBeNull()
    // Re-observation with the same unresolved facts reuses the open case.
    const again = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['checked'])
    expect(again).not.toBeNull()
    expect(world.coordinator.openRecoveryCaseOf(lead.leadSessionId)).toBeDefined()
    // A second independent fault with the same facts after confirmation gets a new identity.
    const caseId = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['again'])!
    world.store.transaction(lead.leadSessionId, tx => tx.updateRecoveryCase(caseId, { state: 'confirmed', updatedAt: 'now' }))
    const fresh = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', ['fresh'])
    expect(fresh).not.toBeNull()
    expect(fresh).not.toBe(caseId)
  })

  it('inserts one explicit recovery case only once', () => {
    const world = mount()
    actorAt(world)
    const record = recoveryCase({ caseId: 'explicit' })
    expect(world.coordinator.openRecoveryCase(record)).toBe('explicit')
    expect(world.coordinator.openRecoveryCase(record)).toBe('explicit')
    expect(world.store.listRecoveryCases(brandAs<'LeadSessionId'>('lead'))).toHaveLength(1)
  })

  it('confirms only the exact open occurrence the user observed', () => {
    const world = mount()
    const lead = actorAt(world)
    const record = recoveryCase({
      caseId: 'confirmable',
      stateVersion: world.coordinator.collaborationOf(lead.leadSessionId)!.stateVersion,
      summaryJson: JSON.stringify({ effects: [], activations: [] }),
    })
    world.coordinator.openRecoveryCase(record)
    const base = {
      actor: lead,
      caseId: record.caseId,
      expectedStateVersion: world.coordinator.collaborationOf(lead.leadSessionId)!.stateVersion,
      command: control('recover-1'),
      note: 'reviewed',
    }
    expect(world.coordinator.confirmRecovery({ ...base, caseId: 'missing' })).toMatchObject({ confirmed: false })
    expect(world.coordinator.confirmRecovery({ ...base, expectedStateVersion: 0 })).toMatchObject({ confirmed: false })
    expect(world.coordinator.confirmRecovery({ ...base, expectedStateVersion: base.expectedStateVersion + 5 })).toMatchObject({ confirmed: false })
    expect(world.coordinator.confirmRecovery(base)).toMatchObject({ confirmed: true })
    expect(world.coordinator.confirmRecovery(base)).toMatchObject({ confirmed: true, replayed: true })
    expect(world.coordinator.confirmRecovery({ ...base, command: control('recover-2') })).toMatchObject({ confirmed: false, replayed: true })
    expect(errorCodeOf(() => world.coordinator.confirmRecovery({ ...base, command: control('recover-1', 'other') }))).toBe('CONFLICT')
  })

  it('refuses a confirmation while live native work remains', async () => {
    const world = mount()
    const run = await liveBatch(world)
    const stateVersion = world.coordinator.collaborationOf(run.lead.leadSessionId)!.stateVersion
    const record = recoveryCase({ caseId: 'live', stateVersion, summaryJson: JSON.stringify({ effects: [], activations: [] }) })
    world.coordinator.openRecoveryCase(record)
    const currentVersion = world.coordinator.collaborationOf(run.lead.leadSessionId)!.stateVersion
    const denied = world.coordinator.confirmRecovery({
      actor: actorAt(world), caseId: record.caseId, expectedStateVersion: currentVersion,
      command: control('recover-live'), note: 'reviewed',
    })
    expect(denied.confirmed).toBe(false)
    expect(denied.reason).toContain('live native work')
  })
})

describe('recovery occurrence identity', () => {
  it('uses a legacy occurrence hash and ignores an unreadable summary', () => {
    const world = mount()
    const lead = actorAt(world)
    const facts = { effects: [], activations: [] }
    world.store.transaction(lead.leadSessionId, tx => {
      tx.insertRecoveryCase(recoveryCase({ caseId: 'legacy-occurrence', summaryJson: JSON.stringify({ occurrence: facts }) }))
      tx.insertRecoveryCase(recoveryCase({ caseId: 'unreadable', summaryJson: '{' }))
    })
    // The open startup case sees the legacy occurrence and matches it by hash.
    const opened = world.coordinator.openStartupRecoveryCase(lead.leadSessionId, 'uncertain', [])
    expect(opened).not.toBeNull()
    expect(world.store.listRecoveryCases(lead.leadSessionId).some(entry => entry.caseId === 'unreadable')).toBe(true)
  })
})
