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
import { normalizeEvidenceEvent } from '../../packages/host/src/evidence/index.ts'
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

/** Record one native result event. */
async function recordResult(world: World, lead: string, session: string, seq: number, callId: string): Promise<void> {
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
  await world.coordinator.recordToolOccurrence({ leadSessionId: brandAs<'LeadSessionId'>(lead), phase: normalized.phase, occurrence: normalized.occurrence })
}

/** All durable evidence rows of one domain, ordered by occurrence. */
function rows(world: World, lead: string) {
  return world.store.listToolEvidence(brandAs<'LeadSessionId'>(lead)).slice().sort((left, right) => left.occurrenceSeq - right.occurrenceSeq)
}

describe('CMRR EVD-01 — raw evidence keeps its real causal identity (E1)', () => {
  it('pairs a call with its own result and keeps the call-time attribution', async () => {
    const world = mount()
    const lead = 'lead-evd'
    const batch = await delegate(world, lead, 'evd')
    await recordCall(world, lead, batch.sessionId, 10, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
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
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
    // A second call reuses the same native Call ID in a later turn.
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    expect(rows(world, lead)).toHaveLength(2)
    const pending = rows(world, lead).find(row => row.occurrenceSeq === 20)!
    expect(pending.resultEventSeq).toBeNull()
    // The old result is delivered again.
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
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
    // that is delivered afterwards by a replay.
    await recordCall(world, lead, batch.sessionId, 20, 'call-x')
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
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
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
    await recordCall(world, lead, batch.sessionId, 30, 'call-x')
    await recordResult(world, lead, batch.sessionId, 31, 'call-x')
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
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
    world.database.close()
    const reopened = FusionDatabase.open({ path: join(world.dir, 'state.sqlite') })
    world.database = reopened
    world.store = new FusionStore(reopened)
    world.coordinator = new FusionCoordinator({ store: world.store, nextSessionId: () => 'sk-restart', generateId: prefix => prefix + '-restart' })
    world.coordinator.recover()
    await recordResult(world, lead, batch.sessionId, 11, 'call-x')
    const all = rows(world, lead)
    expect(all).toHaveLength(1)
    expect(all[0]!.resultEventSeq).toBe(11)
    expect(all[0]!.originKnown).toBe(true)
  })
})
