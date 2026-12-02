/**
 * CMRR EVD-01 evidence occurrence identity and causal attribution (E1).
 *
 * The durable evidence authority pairs one native result event with the call it
 * actually belongs to. A native Call ID is reused across turns and Activations,
 * and a result event can be delivered twice or replayed after a restart, so the
 * result's own durable identity must be checked before any pairing. A result
 * that cannot be paired keeps an honest unknown attribution instead of being
 * assigned to the domain's current binding.
 *
 * @module tests/unit/cmrr-evidence
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, FUSION_BUDGET, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { causalCallSequence, normalizeEvidenceEvent, type EvidenceOccurrence } from '../../packages/host/src/evidence/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface World {
  readonly dir: string
  database: FusionDatabase
  store: FusionStore
  coordinator: FusionCoordinator
}

const mounted: World[] = []

function mount(dir?: string): World {
  const root = dir ?? mkdtempSync(join(tmpdir(), 'fusion-cmrr-evidence-'))
  const database = FusionDatabase.open({ path: join(root, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const world = { dir: root, database, store, coordinator }
  mounted.push(world)
  return world
}

afterEach(() => {
  while (mounted.length > 0) {
    const world = mounted.pop()!
    try {
      world.database.close()
    } catch {
      // already closed
    }
    rmSync(world.dir, { recursive: true, force: true })
  }
})

function leadActor(world: World, lead: string): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function op(seed: string, lead: string, source = lead, kind = 'command'): { operationKey: OperationKey; payloadHash: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: source, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
  }
}

/** Delegate one batch so the Sidekick Session has a real durable attribution. */
async function delegate(world: World, lead: string, seed: string): Promise<{ batchId: string; userTaskId: string; sessionId: string; activationId: string }> {
  const actor = leadActor(world, lead)
  const userTaskId = world.coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>(lead), sessionId: brandAs<'NativeSessionId'>(lead), text: 'build ' + seed })
  const plan = world.coordinator.planSet({
    actor,
    ...op(seed + '-plan', lead, lead, 'plan'),
    input: {
      objective: 'deliver ' + seed,
      constraints: [],
      criteria: [{ criterionId: 'C1', description: 'delivered', required: true, evidenceRequired: false }],
      tasks: [{ taskId: 'T1', title: 'implement', description: 'implement ' + seed, assignee: 'sidekick', dependsOn: [], criteria: [] }],
      reason: 'plan',
    },
  })
  const batch = world.coordinator.batchDefine({
    actor,
    ...op(seed + '-batch', lead, lead, 'batch'),
    input: {
      planRevision: plan.revision,
      taskIds: ['T1'],
      objective: 'deliver ' + seed,
      criteria: [{ criterionId: 'B1', description: 'tests pass', required: true, evidenceRequired: true }],
      reason: 'batch',
    },
  })
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'execute', batchId: String(batch.batchId) },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: op(seed + '-delegate', lead),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  if (boundary.kind !== 'start-activation') throw new Error('expected a start activation')
  world.coordinator.markStartSentSync(boundary.plan.activationId)
  await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'receipt-' + seed })
  return {
    batchId: String(batch.batchId),
    userTaskId: String(userTaskId),
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(boundary.plan.activationId),
  }
}

/** Record one native call event. */
async function recordCall(world: World, lead: string, session: string, seq: number, callId: string, toolName = 'bash'): Promise<void> {
  const normalized = normalizeEvidenceEvent(
    { sessionId: session, event: { type: 'tool/call', seq, data: { name: toolName, callId, arguments: JSON.stringify({ command: 'ls' }) } } },
    FUSION_BUDGET.queryResponseBytes,
  )
  if (normalized === null) throw new Error('the fixture call did not normalize')
  await world.coordinator.recordToolOccurrence({ leadSessionId: brandAs<'LeadSessionId'>(lead), phase: normalized.phase, occurrence: normalized.occurrence })
}

/** Record one native result event with the causality its containing turn proved. */
async function recordResult(world: World, lead: string, session: string, seq: number, callId: string, causalCallSeq?: number | null): Promise<void> {
  const normalized = normalizeEvidenceEvent(
    {
      sessionId: session,
      event: {
        type: 'tool/result',
        seq,
        data: { message: { role: 'tool', toolCallId: callId, isError: false, content: [{ type: 'text', text: 'ok' }] } },
      },
    },
    FUSION_BUDGET.queryResponseBytes,
  )
  if (normalized === null) throw new Error('the fixture result did not normalize')
  await world.coordinator.recordToolOccurrence({ leadSessionId: brandAs<'LeadSessionId'>(lead), phase: normalized.phase, occurrence: normalized.occurrence, causalCallSeq })
}

/** All durable evidence rows of one domain, ordered by occurrence. */
function rows(world: World, lead: string) {
  return world.store.listToolEvidence(brandAs<'LeadSessionId'>(lead)).slice().sort((left, right) => left.occurrenceSeq - right.occurrenceSeq)
}

/** One durable Session event for the causality walk. */
interface LogEvent { readonly type: string; readonly seq: number; readonly data: unknown }

/** Normalize one model result event into the occurrence the log is probed with. */
function modelResultOf(session: string, seq: number, callId: string): EvidenceOccurrence {
  const normalized = normalizeEvidenceEvent(
    { sessionId: session, event: { type: 'tool/result', seq, data: { message: { role: 'tool', toolCallId: callId, isError: false, content: [{ type: 'text', text: 'ok' }] } } } },
    FUSION_BUDGET.queryResponseBytes,
  )
  if (normalized === null) throw new Error('the fixture result did not normalize')
  return normalized.occurrence
}

/** Normalize one nested PTC result into the occurrence the log is probed with. */
function ptcResultOf(session: string, seq: number, ids: { rootCallId: string; parentCallId: string; subCallId: string }, toolName = 'fixture_native_probe'): EvidenceOccurrence {
  const normalized = normalizeEvidenceEvent(
    { sessionId: session, event: { type: 'tool/ptc-dispatch', seq, data: { ...ids, name: toolName, isError: false, content: [{ type: 'text', text: 'ok' }] } } },
    FUSION_BUDGET.queryResponseBytes,
  )
  if (normalized === null) throw new Error('the fixture PTC result did not normalize')
  return normalized.occurrence
}

/** One `turn/start` or `turn/end` boundary event. */
function turnEvent(type: 'turn/start' | 'turn/end', seq: number): LogEvent {
  return { type, seq, data: {} }
}

/** One `tool/call` event for the durable log. */
function callEvent(seq: number, callId: string, toolName = 'bash'): LogEvent {
  return { type: 'tool/call', seq, data: { name: toolName, callId, arguments: '{}' } }
}

/** One `tool/ptc-dispatch-start` event for the durable log. */
function dispatchEvent(seq: number, ids: { rootCallId: string; parentCallId: string; subCallId: string }, toolName = 'fixture_native_probe'): LogEvent {
  return { type: 'tool/ptc-dispatch-start', seq, data: { ...ids, name: toolName, arguments: '{}' } }
}

describe('CMRR EVD-01 — raw evidence keeps its real causal identity (E1)', () => {
  it('pairs a call with its own result and keeps the call-time attribution', async () => {
    const world = mount()
    const lead = 'lead-evd'
    const batch = await delegate(world, lead, 'evd')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    const all = rows(world, lead)
    expect(all).toHaveLength(1)
    expect(all[0]!.callEventSeq).toBe(10)
    expect(all[0]!.resultEventSeq).toBe(11)
    expect(all[0]!.toolName).toBe('bash')
    expect(all[0]!.originKnown).toBe(true)
    expect(String(all[0]!.sourceRole)).toBe('sidekick')
    expect(String(all[0]!.batchId)).toBe(batch.batchId)
    expect(String(all[0]!.userTaskId)).toBe(batch.userTaskId)
    expect(String(all[0]!.activationId)).toBe(batch.activationId)
  })

  it('never lets a replayed result complete a newer call that reuses the call id', async () => {
    const world = mount()
    const lead = 'lead-evd-replay'
    const batch = await delegate(world, lead, 'evd-replay')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    // A second call reuses the same native Call ID in a later turn.
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    expect(rows(world, lead)).toHaveLength(2)
    const pending = rows(world, lead).find(row => row.occurrenceSeq === 20)!
    expect(pending.resultEventSeq).toBeNull()
    // The old result is delivered again, replayed with its original proven call.
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    const after = rows(world, lead)
    expect(after).toHaveLength(2)
    expect(after.find(row => row.callEventSeq === 20)!.resultEventSeq).toBeNull()
    expect(after.find(row => row.callEventSeq === 10)!.resultEventSeq).toBe(11)
  })

  it('does not pair a result with a call that starts after it', async () => {
    const world = mount()
    const lead = 'lead-evd-order'
    const batch = await delegate(world, lead, 'evd-order')
    // The call is indexed first even though its sequence is later than the result
    // that is delivered afterwards by a replay. Even a proven-call claim of seq 20
    // cannot pair: a result never settles a call that happens after it.
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 20)
    const all = rows(world, lead)
    const later = all.find(row => row.occurrenceSeq === 20)!
    expect(later.resultEventSeq).toBeNull()
    const unmatched = all.find(row => row.occurrenceSeq === 11)
    expect(unmatched).toBeDefined()
    expect(unmatched!.originKnown).toBe(false)
  })

  it('gives an unmatched result an honest unknown attribution instead of the current binding', async () => {
    const world = mount()
    const lead = 'lead-evd-unmatched'
    const batch = await delegate(world, lead, 'evd-unmatched')
    // No call was ever indexed for this id.
    await recordResult(world, lead, batch.sessionId, 30, 'call-orphan')
    const all = rows(world, lead)
    expect(all).toHaveLength(1)
    expect(all[0]!.originKnown).toBe(false)
    expect(all[0]!.sourceRole).toBeNull()
    expect(all[0]!.userTaskId).toBeNull()
    expect(all[0]!.batchId).toBeNull()
    expect(all[0]!.activationId).toBeNull()
  })

  it('keeps two turns that reuse one Call ID as two occurrences', async () => {
    const world = mount()
    const lead = 'lead-evd-turns'
    const batch = await delegate(world, lead, 'evd-turns')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    await recordCall(world, lead, batch.sessionId, 30, 'call-x')
    await recordResult(world, lead, batch.sessionId, 31, 'call-x', 30)
    const all = rows(world, lead)
    expect(all).toHaveLength(2)
    expect(all.map(row => row.callEventSeq)).toEqual([10, 30])
    expect(all.map(row => row.resultEventSeq)).toEqual([11, 31])
  })

  it('ignores a repeated call event of the same occurrence', async () => {
    const world = mount()
    const lead = 'lead-evd-dup-call'
    const batch = await delegate(world, lead, 'evd-dup-call')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    expect(rows(world, lead)).toHaveLength(1)
  })

  it('keeps the settled result across a Host restart and ignores its replay', async () => {
    const world = mount()
    const lead = 'lead-evd-restart'
    const batch = await delegate(world, lead, 'evd-restart')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    world.database.close()
    const reopened = FusionDatabase.open({ path: join(world.dir, 'state.sqlite') })
    world.database = reopened
    world.store = new FusionStore(reopened)
    world.coordinator = new FusionCoordinator({ store: world.store, nextSessionId: () => 'sk-restart', generateId: prefix => prefix + '-restart' })
    world.coordinator.recover()
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    const all = rows(world, lead)
    expect(all).toHaveLength(1)
    expect(all[0]!.resultEventSeq).toBe(11)
    expect(all[0]!.originKnown).toBe(true)
  })

  it('refuses to settle either call when the turn cannot prove which one the result belongs to', async () => {
    const world = mount()
    const lead = 'lead-evd-ambig'
    const batch = await delegate(world, lead, 'evd-ambig')
    // The same Call ID is reused in one domain: the turn proves nothing, so a
    // result that carries no native causal link must stay its own occurrence.
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    await recordResult(world, lead, batch.sessionId, 21, 'call-x', null)
    const all = rows(world, lead)
    expect(all).toHaveLength(3)
    const calls = all.filter(row => row.resultEventSeq === null)
    expect(calls.map(row => row.occurrenceSeq)).toEqual([10, 20])
    const unmatched = all.find(row => row.occurrenceSeq === 21)
    expect(unmatched).toBeDefined()
    expect(unmatched!.callEventSeq).toBeNull()
    expect(unmatched!.originKnown).toBe(false)
    expect(unmatched!.sourceRole).toBeNull()
    expect(unmatched!.userTaskId).toBeNull()
    expect(unmatched!.batchId).toBeNull()
    expect(unmatched!.activationId).toBeNull()
    // Replaying the result after a restart never settles the reuse calls.
    world.database.close()
    const reopened = FusionDatabase.open({ path: join(world.dir, 'state.sqlite') })
    world.database = reopened
    world.store = new FusionStore(reopened)
    world.coordinator = new FusionCoordinator({ store: world.store, nextSessionId: () => 'sk-replay', generateId: prefix => prefix + '-replay' })
    world.coordinator.recover()
    await recordResult(world, lead, batch.sessionId, 21, 'call-x', null)
    const after = rows(world, lead)
    expect(after).toHaveLength(3)
    expect(after.filter(row => row.resultEventSeq === null).map(row => row.occurrenceSeq)).toEqual([10, 20])
  })

  it('pairs through the containing turn even when another call reuses the Call ID elsewhere', async () => {
    const world = mount()
    const lead = 'lead-evd-turn-proof'
    const batch = await delegate(world, lead, 'evd-turn-proof')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    // The turn the result sits inside holds only call 20 for this Call ID.
    await recordResult(world, lead, batch.sessionId, 21, 'call-x', 20)
    const all = rows(world, lead)
    expect(all).toHaveLength(2)
    const earlier = all.find(row => row.occurrenceSeq === 10)!
    expect(earlier.resultEventSeq).toBeNull()
    const later = all.find(row => row.occurrenceSeq === 20)!
    expect(later.resultEventSeq).toBe(21)
    expect(later.originKnown).toBe(true)
    expect(String(later.batchId)).toBe(batch.batchId)
  })

  it('refuses a proven call sequence that names a settled or foreign call', async () => {
    const world = mount()
    const lead = 'lead-evd-foreign'
    const batch = await delegate(world, lead, 'evd-foreign')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    // A later result claims call 10, but that row is already settled.
    await recordResult(world, lead, batch.sessionId, 21, 'call-x', 10)
    const all = rows(world, lead)
    const later = all.find(row => row.occurrenceSeq === 21)
    expect(later).toBeDefined()
    expect(later!.originKnown).toBe(false)
    expect(all.find(row => row.occurrenceSeq === 10)!.resultEventSeq).toBe(11)
  })
})

describe('CMRR EVD-02 — the causal proof is durable and never rewritten (E1 F3)', () => {
  it('marks a proven pair causalVerified with the call-time plan revision, an ambiguous pair false, and never rewrites either', async () => {
    const world = mount()
    const lead = 'lead-evd-f3'
    const batch = await delegate(world, lead, 'evd-f3')
    // A proven pair: the result settles the exact call its turn proved.
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    // An ambiguous pair: two calls share the Call ID and the turn proves
    // nothing, so the result stays its own unproven occurrence.
    await recordCall(world, lead, batch.sessionId, 20, 'call-y')
    await recordCall(world, lead, batch.sessionId, 30, 'call-y')
    await recordResult(world, lead, batch.sessionId, 31, 'call-y', null)
    const all = rows(world, lead)
    const paired = all.find(row => row.occurrenceSeq === 10)!
    expect(paired.originKnown).toBe(true)
    expect(paired.causalVerified).toBe(true)
    // The owning plan was at revision 1 when the call was observed; the late
    // result continues the call-time observation instead of rewriting it.
    expect(paired.observedPlanRevision).toBe(1)
    const ambiguous = all.find(row => row.occurrenceSeq === 31)!
    expect(ambiguous.originKnown).toBe(false)
    expect(ambiguous.causalVerified).toBe(false)
    // The pending unproven calls carry no causal proof either.
    for (const row of all.filter(entry => entry.occurrenceSeq === 20 || entry.occurrenceSeq === 30)) {
      expect(row.causalVerified).toBe(false)
    }
    // A restart replay of the proven result never rewrites the stored proof.
    world.database.close()
    const reopened = FusionDatabase.open({ path: join(world.dir, 'state.sqlite') })
    world.database = reopened
    world.store = new FusionStore(reopened)
    world.coordinator = new FusionCoordinator({ store: world.store, nextSessionId: () => 'sk-f3r', generateId: prefix => prefix + '-f3r' })
    world.coordinator.recover()
    await recordResult(world, lead, batch.sessionId, 11, 'call-x', 10)
    const after = rows(world, lead)
    expect(after.find(row => row.occurrenceSeq === 10)!.causalVerified).toBe(true)
    expect(after).toHaveLength(all.length)
  })

  it('reads a legacy row without the proof columns as unproven and never backfills it', async () => {
    const world = mount()
    const lead = 'lead-evd-legacy'
    // A row written exactly as a pre-v12 writer shaped it: attribution known,
    // no causal proof, no observed revision.
    world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
    const stamp = new Date().toISOString()
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => tx.insertToolEvidence({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      evidenceId: 'ev-legacy',
      nativeSessionId: brandAs<'NativeSessionId'>(lead),
      nativeCallId: 'call-legacy',
      rootCallId: 'root-legacy',
      parentCallId: null,
      subCallId: 'call-legacy',
      callEventSeq: 10,
      resultEventSeq: 11,
      occurrenceSeq: 1,
      toolName: 'bash',
      category: 'work',
      argumentsJson: '{}',
      resultJson: '{"exitCode":0}',
      errorText: null,
      resultStatus: 'success',
      completeness: 'full',
      contentHash: null,
      bytes: 16,
      sourceRole: 'lead',
      userTaskId: null,
      batchId: null,
      activationId: null,
      originKnown: true,
      createdAt: stamp,
      updatedAt: stamp,
    }))
    const row = rows(world, lead)[0]!
    // The historical attribution stays readable and auditable, but the causal
    // proof the row never recorded reads false — originKnown is not a proof.
    expect(row.originKnown).toBe(true)
    expect(row.causalVerified).toBe(false)
    expect(row.observedPlanRevision ?? null).toBeNull()
  })
})

describe('causalCallSequence — the containing turn proves one call', () => {
  it('returns the unique matching call inside the result turn', () => {
    const session = 'sk-turn'
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      callEvent(10, 'call-x'),
      turnEvent('turn/end', 15),
      turnEvent('turn/start', 16),
      callEvent(20, 'call-x'),
      { type: 'tool/result', seq: 21, data: {} },
    ]
    expect(causalCallSequence(events, modelResultOf(session, 21, 'call-x'))).toBe(20)
  })

  it('returns null when the same turn reuses one Call ID twice', () => {
    const session = 'sk-ambig'
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      callEvent(10, 'call-x'),
      callEvent(20, 'call-x'),
      { type: 'tool/result', seq: 21, data: {} },
    ]
    // Even though only one of the two may be indexed durably, the turn itself
    // cannot decide which — the result must stay unpaired.
    expect(causalCallSequence(events, modelResultOf(session, 21, 'call-x'))).toBeNull()
  })

  it('returns null for a result delivered after the turn closed', () => {
    const session = 'sk-closed'
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      callEvent(10, 'call-x'),
      turnEvent('turn/end', 15),
      { type: 'tool/result', seq: 16, data: {} },
    ]
    expect(causalCallSequence(events, modelResultOf(session, 16, 'call-x'))).toBeNull()
  })

  it('matches a nested dispatch on its full identity tuple', () => {
    const session = 'sk-nested'
    const ids = { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1' }
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      dispatchEvent(5, ids),
      { type: 'tool/ptc-dispatch', seq: 9, data: {} },
    ]
    expect(causalCallSequence(events, ptcResultOf(session, 9, ids))).toBe(5)
  })

  it('rejects a dispatch whose root or parent identity differs', () => {
    const session = 'sk-tuple'
    const ids = { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1' }
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      dispatchEvent(5, { ...ids, parentCallId: 'parent-2' }),
      { type: 'tool/ptc-dispatch', seq: 9, data: {} },
    ]
    expect(causalCallSequence(events, ptcResultOf(session, 9, ids))).toBeNull()
    const wrongRoot: LogEvent[] = [
      turnEvent('turn/start', 1),
      dispatchEvent(5, { ...ids, rootCallId: 'root-9' }),
      { type: 'tool/ptc-dispatch', seq: 9, data: {} },
    ]
    expect(causalCallSequence(wrongRoot, ptcResultOf(session, 9, ids))).toBeNull()
  })

  it('rejects a nested dispatch whose tool name differs from the result name', () => {
    const session = 'sk-name'
    const ids = { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1' }
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      dispatchEvent(5, ids, 'other_tool'),
      { type: 'tool/ptc-dispatch', seq: 9, data: {} },
    ]
    expect(causalCallSequence(events, ptcResultOf(session, 9, ids, 'fixture_native_probe'))).toBeNull()
  })

  it('never looks before the containing turn start', () => {
    const session = 'sk-scope'
    const events: LogEvent[] = [
      turnEvent('turn/start', 1),
      callEvent(4, 'call-x'),
      turnEvent('turn/end', 8),
      turnEvent('turn/start', 9),
      // The current turn has no call for this id; the earlier turn's matching
      // call is invisible behind the boundary.
      { type: 'tool/result', seq: 20, data: {} },
    ]
    expect(causalCallSequence(events, modelResultOf(session, 20, 'call-x'))).toBeNull()
  })

  it('returns null when the result has no result event sequence', () => {
    const session = 'sk-noseq'
    const result = modelResultOf(session, 21, 'call-x')
    const callLike: EvidenceOccurrence = { ...result, resultEventSeq: null }
    expect(causalCallSequence([turnEvent('turn/start', 1), callEvent(10, 'call-x')], callLike)).toBeNull()
  })
})
