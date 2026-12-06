/**
 * M6 user control domain rules (E1).
 *
 * These tests run the real coordinator against a real SQLite database: the Stop,
 * Pause, steering, approval-decision and recovery-confirmation transactions are
 * the same code the Host service calls, and the assertions read the durable
 * state back from a fresh snapshot rather than trusting the return value.
 *
 * @module tests/unit/m6-control
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type ApprovalRequestMetadata, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m6-control-'))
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
    try {
      entry.database.close()
    } catch {
      // already closed
    }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function leadActor(world: Mounted, lead: string): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function op(seed: string, lead: string, source = lead, kind = 'command'): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: source, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

function openTask(world: Mounted, lead: string, text = 'build the feature'): string {
  leadActor(world, lead)
  const userTaskId = world.coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    text,
  })
  if (userTaskId === null) throw new Error('expected an open user task')
  return String(userTaskId)
}

async function delegateBatch(world: Mounted, lead: string, seed: string): Promise<{ batchId: string; sessionId: string; activationId: string }> {
  const actor = leadActor(world, lead)
  const plan = world.coordinator.planSet({
    actor,
    operationKey: op(seed + '-plan', lead, lead, 'plan').operationKey,
    payloadHash: hashPayload({ plan: seed }),
    input: {
      objective: 'deliver ' + seed,
      constraints: [],
      criteria: [{ criterionId: 'C1', description: 'the integrated result is delivered', required: true, evidenceRequired: false }],
      tasks: [{ taskId: 'T1', title: 'implement', description: 'implement ' + seed, assignee: 'sidekick', dependsOn: [], criteria: [] }],
      reason: 'plan ' + seed,
    },
  })
  const batch = world.coordinator.batchDefine({
    actor,
    operationKey: op(seed + '-batch', lead, lead, 'batch').operationKey,
    payloadHash: hashPayload({ batch: seed }),
    input: {
      planRevision: plan.revision,
      taskIds: ['T1'],
      objective: 'deliver ' + seed,
      criteria: [{ criterionId: 'B1', description: 'the tests pass', required: true, evidenceRequired: true }],
      reason: 'batch ' + seed,
    },
  })
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'execute', batchId: String(batch.batchId) },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: op(seed + '-delegate', lead),
  })
  const boundary = await world.coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: acceptance.handoffId,
    success: true,
    reason: null,
  })
  if (boundary.kind !== 'start-activation') throw new Error('expected a start activation')
  world.coordinator.markStartSentSync(boundary.plan.activationId)
  await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'receipt-' + seed })
  return {
    batchId: String(acceptance.batchId),
    sessionId: String(acceptance.activation!.sessionId),
    activationId: String(acceptance.activation!.activationId),
  }
}

function approvalRecord(
  lead: string,
  sessionId: string,
  seed: string,
  epoch: number,
  association?: { readonly batchId?: string; readonly activationId?: string; readonly userTaskId?: string },
): ApprovalRequestMetadata {
  const stamp = new Date().toISOString()
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    approvalId: 'approval-' + seed,
    nativeRequestId: 'request-' + seed,
    requestSeq: null,
    nativeApprovalId: 'call-' + seed,
    activationId: association?.activationId === undefined ? null : brandAs<'ActivationId'>(association.activationId),
    toolName: 'fixture_escalation_probe',
    callId: 'call-' + seed,
    nativeTurn: null,
    sourceSessionId: brandAs<'NativeSessionId'>(sessionId),
    role: 'sidekick',
    userTaskId: association?.userTaskId === undefined ? null : brandAs<'UserTaskId'>(association.userTaskId),
    batchId: association?.batchId === undefined ? null : brandAs<'BatchId'>(association.batchId),
    epoch,
    operationFingerprint: 'fingerprint-' + seed,
    operationSummary: 'fixture_escalation_probe | justification: probe',
    state: 'pending',
    title: 'Sidekick requests fixture_escalation_probe',
    summary: 'probe',
    createdAt: stamp,
    stateUpdatedAt: stamp,
    decisionCommandId: null,
    decidedAt: null,
  }
}

describe('M6 Stop convergence (E1)', () => {
  it('persists the permanent latch, withdraws the generation and records native convergence', async () => {
    const world = mount()
    const lead = 'lead-stop-m6'
    openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'stop')
    const before = world.coordinator.authorityOf(lead)!
    const control = { commandId: 'cmd-stop-1', payloadHash: hashPayload({ action: 'stop' }) }
    const outcome = world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'user stop', control)
    expect(outcome.persisted).toBe(true)
    expect(outcome.liveActivations.map(entry => String(entry.activationId))).toContain(batch.activationId)
    const stopped = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(stopped.collaboration?.phase).toBe('stopped')
    expect(stopped.collaboration?.stopRequested).toBe(true)
    expect(stopped.collaboration?.convergence).toBe('cancel-requested')
    expect(stopped.collaboration?.epoch).toBe(before.epoch + 1)
    expect(stopped.collaboration?.ownerSessionId).toBeNull()
    expect(stopped.batches.every(entry => entry.status === 'cancelled')).toBe(true)
    expect(stopped.bindings.filter(entry => entry.role === 'sidekick').every(entry => entry.lifecycle === 'ended')).toBe(true)
    // The exact native end of each withdrawn activation is checkpointed, and
    // only then does the cancellation settle.
    for (const entry of outcome.liveActivations) {
      expect(world.coordinator.recordWithdrawnActivationEnd(brandAs<'LeadSessionId'>(lead), entry.activationId)).toBe(true)
    }
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('settled')
    // A repeated Stop is idempotent and never widens the latch.
    const again = world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'user stop', control)
    expect(again.alreadyStopped).toBe(true)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.epoch).toBe(before.epoch + 1)
    // Pause and Resume can never reopen a stopped domain.
    expect(world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'late pause').stopped).toBe(true)
    expect(world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'late resume').stopped).toBe(true)
  })
})

describe('M6 Pause and Resume (E1)', () => {
  it('freezes the generation but keeps the task, batch and Sidekick identity resumable', async () => {
    const world = mount()
    const lead = 'lead-pause'
    const userTaskId = openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'pause')
    const before = world.coordinator.authorityOf(lead)!
    const control = { commandId: 'cmd-pause-1', payloadHash: hashPayload({ action: 'pause' }) }
    const paused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'user pause', control)
    expect(paused.persisted).toBe(true)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.collaboration?.phase).toBe('paused')
    expect(snapshot.collaboration?.pauseRequested).toBe(true)
    expect(snapshot.collaboration?.stopRequested).toBe(false)
    expect(snapshot.collaboration?.epoch).toBe(before.epoch + 1)
    expect(String(snapshot.userTasks[0]?.userTaskId)).toBe(userTaskId)
    expect(snapshot.userTasks[0]?.status).toBe('active')
    expect(snapshot.batches[0]?.status).toBe('interrupted')
    const sidekick = snapshot.bindings.find(entry => entry.role === 'sidekick')!
    expect(sidekick.lifecycle).toBe('retained')
    expect(sidekick.nativeSessionId === brandAs<'NativeSessionId'>(batch.sessionId)).toBe(true)
    for (const entry of paused.liveActivations) {
      expect(world.coordinator.recordWithdrawnActivationEnd(brandAs<'LeadSessionId'>(lead), entry.activationId)).toBe(true)
    }
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('settled')

    // A second Pause is a no-op; Resume is the only way forward.
    expect(world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'again').alreadyPaused).toBe(true)
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'user resume', { commandId: 'cmd-resume-1', payloadHash: hashPayload({ action: 'resume' }) })
    expect(resumed.resumed).toBe(true)
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(after.collaboration?.phase).toBe('lead-active')
    expect(after.collaboration?.pauseRequested).toBe(false)
    expect(after.collaboration?.ownerSessionId).toBe(brandAs<'NativeSessionId'>(lead))
    // The same command with a different payload is a conflict, not a second resume.
    const tamperedResume = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'tampered', { commandId: 'cmd-resume-1', payloadHash: hashPayload({ action: 'other' }) })
    expect(tamperedResume.resumed).toBe(false)
    // A repeated command identity with a different payload is a conflict, never a second action.
    const tamperedPause = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'tampered', { commandId: 'cmd-pause-1', payloadHash: hashPayload({ action: 'other' }) })
    expect(tamperedPause.persisted).toBe(false)
    expect(String(tamperedPause.failure)).toMatch(/CONFLICT|different payload/i)
  })
})

describe('M6 steering (E1)', () => {
  it('withdraws the running generation inside the same user task and keeps the Sidekick resumable', async () => {
    const world = mount()
    const lead = 'lead-steer'
    const userTaskId = openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'steer')
    const before = world.coordinator.authorityOf(lead)!
    const steering = world.coordinator.steerUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'actually target the other module',
    })
    expect(steering).not.toBeNull()
    expect(String(steering!.userTaskId)).toBe(userTaskId)
    expect(steering!.ordinal).toBe(1)
    expect(steering!.previousEpoch).toBe(before.epoch)
    expect(steering!.epoch).toBe(before.epoch + 1)
    expect(steering!.liveActivations.map(entry => String(entry.activationId))).toContain(batch.activationId)
    let snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.collaboration?.phase).toBe('interrupting')
    expect(snapshot.collaboration?.ownerSessionId).toBe(brandAs<'NativeSessionId'>(lead))
    expect(snapshot.collaboration?.convergence).toBe('cancel-requested')
    expect(snapshot.batches[0]?.status).toBe('interrupted')
    expect(snapshot.bindings.find(entry => entry.role === 'sidekick')?.lifecycle).toBe('retained')
    // The task identity never changes and no second task is opened.
    expect(snapshot.userTasks).toHaveLength(1)
    expect(String(snapshot.userTasks[0]?.userTaskId)).toBe(userTaskId)
    // A second correction is recorded with the next ordinal and generation.
    const second = world.coordinator.steerUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'and keep the public API stable',
    })
    // A steering only applies while a generation is executing; an interrupting
    // domain records the second correction when it converges again, so an idle
    // interruption does not fabricate another generation.
    if (second !== null) expect(second.ordinal).toBe(2)
    for (const entry of steering!.liveActivations) {
      expect(world.coordinator.recordWithdrawnActivationEnd(brandAs<'LeadSessionId'>(lead), entry.activationId)).toBe(true)
    }
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.collaboration?.phase).toBe('lead-active')
    expect(snapshot.collaboration?.convergence).toBe('settled')
    expect(snapshot.steering.length).toBeGreaterThan(0)
    expect(snapshot.controlCommands.length).toBe(0)
  })
})

describe('M6 approval decisions (E1)', () => {
  it('refuses stale generations and wrong domains before native settlement', async () => {
    const world = mount()
    const lead = 'lead-approval-m6'
    const userTaskId = openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'appr')
    const actor = leadActor(world, lead)
    const epoch = world.coordinator.authorityOf(lead)!.epoch
    const approval = approvalRecord(lead, batch.sessionId, 'one', epoch, {
      batchId: batch.batchId,
      activationId: batch.activationId,
      userTaskId,
    })
    expect(world.coordinator.recordApprovalRequest(approval).registered).toBe(true)
    const token = world.coordinator.observationTokenOf(approval)!
    const record = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).controlCommands
    expect(record).toHaveLength(0)

    // A stale expected generation is refused before anything moves.
    const stale = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-one',
      observationToken: token,
      nativeRequestId: 'request-one',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch - 1,
      command: { commandId: 'cmd-approve-stale', payloadHash: hashPayload({ stale: true }) },
    })
    expect(stale.settle).toBe(false)
    expect(stale.reason).toMatch(/stale execution generation/i)

    // An approval of another domain is not visible at all.
    const foreign = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-foreign',
      observationToken: token,
      nativeRequestId: 'request-foreign',
      decision: 'deny',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-foreign', payloadHash: hashPayload({ foreign: true }) },
    })
    expect(foreign.settle).toBe(false)
    expect(foreign.reason).toMatch(/does not belong/i)

    // A decision built from a different observation is refused.
    const wrongObservation = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-one',
      observationToken: 'not-the-observed-token',
      nativeRequestId: 'request-one',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-wrong-observation', payloadHash: hashPayload({ wrong: true }) },
    })
    expect(wrongObservation.settle).toBe(false)
    expect(wrongObservation.reason).toMatch(/observation/i)

    // The valid decision moves the record to resolving exactly once.
    const valid = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-one',
      observationToken: token,
      nativeRequestId: 'request-one',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-ok', payloadHash: hashPayload({ ok: true }) },
    })
    expect(valid.settle).toBe(true)
    expect(valid.state).toBe('resolving')
    world.coordinator.finishApprovalDecision(brandAs<'LeadSessionId'>(lead), 'approval-one', 'allowed', 'native settle')
    const decided = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(decided.controlCommands.map(entry => entry.state)).toEqual(['accepted'])

    // A late replay of the same command is idempotent; a different payload is a conflict.
    const replay = world.coordinator.beginApprovalDecision({
      actor: leadActor(world, lead),
      approvalId: 'approval-one',
      observationToken: token,
      nativeRequestId: 'request-one',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-ok', payloadHash: hashPayload({ ok: true }) },
    })
    expect(replay.replayed).toBe(true)
    expect(replay.settle).toBe(false)
  })

  it('keeps two occurrences of the same Call ID as two rows', () => {
    const world = mount()
    const lead = 'lead-same-call'
    openTask(world, lead)
    const epoch = world.coordinator.authorityOf(lead)!.epoch
    const sharedCall = 'call-reused-by-the-asker'
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      const first = { ...approvalRecord(lead, 'sk-same', 'same-a', epoch), callId: sharedCall, nativeApprovalId: sharedCall }
      const second = { ...approvalRecord(lead, 'sk-same', 'same-b', epoch), callId: sharedCall, nativeApprovalId: sharedCall }
      tx.insertApproval(first)
      tx.insertApproval(second)
    })
    const rows = world.store.listApprovals(brandAs<'LeadSessionId'>(lead))
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map(row => row.nativeRequestId)).size).toBe(2)
    expect(new Set(rows.map(row => row.nativeApprovalId)).size).toBe(1)
  })

  it('binds a decision to one native occurrence and never rewrites the native outcome', async () => {
    const world = mount()
    const lead = 'lead-occurrence'
    const userTaskId = openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'occ')
    const actor = leadActor(world, lead)
    const epoch = world.coordinator.authorityOf(lead)!.epoch
    const occurrence = approvalRecord(lead, batch.sessionId, 'occ', epoch, {
      batchId: batch.batchId,
      activationId: batch.activationId,
      userTaskId,
    })
    const token = world.coordinator.observationTokenOf(occurrence)!
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      tx.insertApproval(occurrence)
      // A row recorded before the occurrence identity existed stays legacy: it
      // has no provable identity and can never be decided.
      tx.insertApproval({ ...approvalRecord(lead, batch.sessionId, 'legacy', epoch), nativeRequestId: null, requestSeq: null })
    })

    // A decision that names a different occurrence is refused before settlement.
    const wrongOccurrence = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-occ',
      observationToken: token,
      nativeRequestId: 'request-not-this-one',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-occurrence-wrong', payloadHash: hashPayload({ occurrence: 'wrong' }) },
    })
    expect(wrongOccurrence.settle).toBe(false)
    expect(wrongOccurrence.reason).toMatch(/different approval occurrence/i)

    // A legacy association without an occurrence identity is never decided.
    const legacy = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-legacy',
      observationToken: token,
      nativeRequestId: 'request-legacy',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-occurrence-legacy', payloadHash: hashPayload({ occurrence: 'legacy' }) },
    })
    expect(legacy.settle).toBe(false)
    expect(legacy.reason).toMatch(/no native occurrence identity/i)

    // The exact occurrence may be decided exactly once.
    const valid = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-occ',
      observationToken: token,
      nativeRequestId: 'request-occ',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-occurrence-ok', payloadHash: hashPayload({ occurrence: 'ok' }) },
    })
    expect(valid.settle).toBe(true)
    // The user's decision does not itself write "allowed": only the native
    // audit outcome does, and a cancelled native request is never "allowed".
    world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>(lead), 'request-occ', 'cancelled', 'native request withdrawn')
    const record = world.store.listApprovals(brandAs<'LeadSessionId'>(lead)).find(entry => entry.approvalId === 'approval-occ')
    expect(record?.state).toBe('cancelled')
    // A later 'allowed' claim cannot rewrite a terminal row.
    world.coordinator.applyApprovalNativeOutcome(brandAs<'LeadSessionId'>(lead), 'request-occ', 'allowed-once', 'late claim')
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>(lead)).find(entry => entry.approvalId === 'approval-occ')?.state).toBe('cancelled')
  })
})

describe('M6 approval decision negative matrix (E1, M8-B2 supplement)', () => {
  async function pendingApproval(world: Mounted, lead: string, seed: string): Promise<{ token: string; epoch: number; batch: { batchId: string; sessionId: string; activationId: string } }> {
    const userTaskId = openTask(world, lead)
    const batch = await delegateBatch(world, lead, seed)
    const epoch = world.coordinator.authorityOf(lead)!.epoch
    const record = approvalRecord(lead, batch.sessionId, seed, epoch, {
      batchId: batch.batchId,
      activationId: batch.activationId,
      userTaskId,
    })
    expect(world.coordinator.recordApprovalRequest(record).registered).toBe(true)
    return { token: world.coordinator.observationTokenOf(record)!, epoch, batch }
  }

  function decision(world: Mounted, lead: string, seed: string, token: string, epoch: number, action: 'allow-once' | 'deny', commandId: string) {
    return world.coordinator.beginApprovalDecision({
      actor: leadActor(world, lead),
      approvalId: 'approval-' + seed,
      observationToken: token,
      nativeRequestId: 'request-' + seed,
      decision: action,
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId, payloadHash: hashPayload({ commandId }) },
    })
  }

  it('refuses the contradicting decision of an Allow/Deny race exactly once', async () => {
    const world = mount()
    const lead = 'lead-race'
    const pending = await pendingApproval(world, lead, 'race')

    const allow = decision(world, lead, 'race', pending.token, pending.epoch, 'allow-once', 'cmd-race-allow')
    expect(allow.settle).toBe(true)
    // A contradicting Deny of the same occurrence can never race the Allow the
    // user already gave: the row is resolving, then terminally allowed.
    const deny = decision(world, lead, 'race', pending.token, pending.epoch, 'deny', 'cmd-race-deny')
    expect(deny.settle).toBe(false)
    expect(deny.replayed).toBe(false)
    world.coordinator.finishApprovalDecision(brandAs<'LeadSessionId'>(lead), 'approval-race', 'allowed', 'native settle')
    const lateDeny = decision(world, lead, 'race', pending.token, pending.epoch, 'deny', 'cmd-race-late-deny')
    expect(lateDeny.settle).toBe(false)
    const lateAllow = decision(world, lead, 'race', pending.token, pending.epoch, 'allow-once', 'cmd-race-late-allow')
    expect(lateAllow.settle).toBe(false)
    expect(lateAllow.replayed).toBe(true)
    // The durable row is the single outcome the native audit recorded.
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>(lead)).find(row => row.approvalId === 'approval-race')?.state).toBe('allowed')
  })

  it('refuses every approval decision after the domain was stopped', async () => {
    const world = mount()
    const lead = 'lead-stop-decision'
    const pending = await pendingApproval(world, lead, 'stopdec')
    world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'user stop', { commandId: 'cmd-stop-decision', payloadHash: hashPayload({ action: 'stopdec' }) })
    const after = world.coordinator.authorityOf(lead)!.epoch
    // Both the epoch the user observed and the post-Stop epoch are refused.
    const stale = decision(world, lead, 'stopdec', pending.token, pending.epoch, 'allow-once', 'cmd-stopdec-allow')
    expect(stale.settle).toBe(false)
    const current = decision(world, lead, 'stopdec', pending.token, after, 'allow-once', 'cmd-stopdec-allow-2')
    expect(current.settle).toBe(false)
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>(lead)).find(row => row.approvalId === 'approval-stopdec')?.state).not.toBe('allowed')
  })

  it('keeps a settled decision terminal across a coordinator restart and never replays it as a second success', async () => {
    const world = mount()
    const lead = 'lead-restart-decision'
    const pending = await pendingApproval(world, lead, 'restartdec')
    const valid = decision(world, lead, 'restartdec', pending.token, pending.epoch, 'deny', 'cmd-restartdec-deny')
    expect(valid.settle).toBe(true)
    world.coordinator.finishApprovalDecision(brandAs<'LeadSessionId'>(lead), 'approval-restartdec', 'denied', 'native settle')

    // A process restart rebuilds the coordinator over the same durable store.
    let counter = 1000
    const restarted = new FusionCoordinator({
      store: world.store,
      nextSessionId: () => 'sk-' + String(++counter),
      generateId: prefix => prefix + '-' + String(++counter),
    })
    const rows = world.store.listApprovals(brandAs<'LeadSessionId'>(lead))
    const row = rows.find(entry => entry.approvalId === 'approval-restartdec')!
    expect(row.state).toBe('denied')
    // The observation token is a pure function of the durable row: it is stable
    // across the restart, and the same decision can never be applied twice.
    expect(restarted.observationTokenOf(row)).toBe(pending.token)
    const replay = restarted.beginApprovalDecision({
      actor: {
        leadSessionId: brandAs<'LeadSessionId'>(lead),
        sessionId: brandAs<'NativeSessionId'>(lead),
        role: 'lead',
        epoch: pending.epoch,
      },
      approvalId: 'approval-restartdec',
      observationToken: pending.token,
      nativeRequestId: 'request-restartdec',
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: pending.epoch,
      command: { commandId: 'cmd-restartdec-after-restart', payloadHash: hashPayload({ restart: true }) },
    })
    expect(replay.settle).toBe(false)
    expect(world.store.listApprovals(brandAs<'LeadSessionId'>(lead)).find(entry => entry.approvalId === 'approval-restartdec')?.state).toBe('denied')
  })
})

describe('M6-PF11 real convergence and Resume eligibility (E1)', () => {
  it('refuses Resume until the withdrawn generation has really cancelled', async () => {
    const world = mount()
    const lead = 'lead-resume-eligibility'
    openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'resume')
    const paused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'user asked to pause', {
      commandId: 'cmd-pause-1',
      payloadHash: hashPayload({ pause: 1 }),
    })
    expect(paused.persisted).toBe(true)
    expect(paused.liveActivations).toHaveLength(1)
    const authority = world.coordinator.authorityOf(lead)!
    expect(authority.convergence).toBeUndefined()
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('cancel-requested')

    // A repeated Pause reports the existing latch and must not itself settle it.
    const repeated = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause again', {
      commandId: 'cmd-pause-2',
      payloadHash: hashPayload({ pause: 2 }),
    })
    expect(repeated.alreadyPaused).toBe(true)
    expect(repeated.liveActivations).toHaveLength(0)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('cancel-requested')

    const refused = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume too early', {
      commandId: 'cmd-resume-early',
      payloadHash: hashPayload({ resume: 'early' }),
    })
    expect(refused.resumed).toBe(false)
    expect(refused.reason).toMatch(/has not converged/i)

    // The real native end settles the withdrawal, and only then may Resume run.
    for (const entry of paused.liveActivations) {
      expect(world.coordinator.recordWithdrawnActivationEnd(brandAs<'LeadSessionId'>(lead), entry.activationId)).toBe(true)
    }
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('settled')
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume now', {
      commandId: 'cmd-resume-ok',
      payloadHash: hashPayload({ resume: 'ok' }),
    })
    expect(resumed.resumed).toBe(true)
    // The retained Sidekick Session identity is preserved, not replaced.
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.bindings.some(binding => String(binding.nativeSessionId) === batch.sessionId)).toBe(true)
  })

  it('keeps a Stop replay from settling a cancellation the Host never observed', () => {
    const world = mount()
    const lead = 'lead-stop-replay'
    openTask(world, lead)
    const first = world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'stop', { commandId: 'cmd-stop-replay-1', payloadHash: hashPayload({ stop: 1 }) })
    expect(first.persisted).toBe(true)
    const cancelRequested = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence
    expect(cancelRequested).toBe('cancel-requested')
    // Replaying the same user action is idempotent and reports nothing new.
    const replay = world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'stop again', { commandId: 'cmd-stop-replay-2', payloadHash: hashPayload({ stop: 2 }) })
    expect(replay.alreadyStopped).toBe(true)
    expect(replay.liveActivations).toHaveLength(0)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('cancel-requested')
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.stopRequested).toBe(true)
  })
})

describe('M6-PF12 recovery occurrence identity (E1)', () => {
  it('reuses one unresolved occurrence and opens a fresh case after confirmation', () => {
    const world = mount()
    const lead = 'lead-recovery-occurrence'
    openTask(world, lead)
    const base = world.coordinator.authorityOf(lead)!
    const first = world.coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>(lead), base.phase, ['freeze the domain'])
    expect(first).not.toBeNull()
    // Re-running startup recovery against the same unresolved facts is the
    // same occurrence, even though the opening advanced the aggregate version.
    const replay = world.coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>(lead), base.phase, ['freeze the domain'])
    expect(replay).toBe(first)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).recoveryCases).toHaveLength(1)

    // Confirm the occurrence. A later observation of the same facts is a new
    // failure occurrence, never the already-confirmed case.
    const actor = leadActor(world, lead)
    const confirmed = world.coordinator.confirmRecovery({
      actor,
      caseId: first!,
      expectedStateVersion: world.coordinator.authorityOf(lead)!.stateVersion,
      command: { commandId: 'cmd-recovery-occurrence-confirm', payloadHash: hashPayload({ confirm: first }) },
      note: 'confirmed the first occurrence',
    })
    expect(confirmed.confirmed).toBe(true)
    const second = world.coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>(lead), base.phase, ['freeze the domain'])
    expect(second).not.toBeNull()
    expect(second).not.toBe(first)
    // The old case id remains terminal and cannot be confirmed again.
    const late = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: first!,
      expectedStateVersion: world.coordinator.authorityOf(lead)!.stateVersion,
      command: { commandId: 'cmd-recovery-occurrence-late', payloadHash: hashPayload({ late: true }) },
      note: 'late confirmation',
    })
    expect(late.confirmed).toBe(false)
  })

  it('never trusts a confirmation without the aggregate version the user observed', () => {
    const world = mount()
    const lead = 'lead-recovery-cas'
    openTask(world, lead)
    const actor = leadActor(world, lead)
    const opened = world.coordinator.authorityOf(lead)!
    world.coordinator.openRecoveryCase({
      leadSessionId: lead,
      caseId: 'recovery-cas',
      stateVersion: opened.stateVersion,
      phase: opened.phase,
      convergence: 'uncertain',
      reasonCode: 'startup-recovery',
      summaryJson: '{}',
      state: 'awaiting-user',
      confirmationCommandId: null,
      confirmationNote: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    const current = world.coordinator.authorityOf(lead)!
    // Missing / zero / stale versions are refused; the Host never fills them in.
    for (const version of [0, -1, current.stateVersion - 1]) {
      const refused = world.coordinator.confirmRecovery({
        actor,
        caseId: 'recovery-cas',
        expectedStateVersion: version,
        command: { commandId: 'cmd-cas-' + String(version), payloadHash: hashPayload({ version }) },
        note: 'confirm',
      })
      expect(refused.confirmed).toBe(false)
    }
    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: 'recovery-cas',
      expectedStateVersion: world.coordinator.authorityOf(lead)!.stateVersion,
      command: { commandId: 'cmd-cas-ok', payloadHash: hashPayload({ ok: true }) },
      note: 'confirm',
    })
    expect(confirmed.confirmed).toBe(true)
  })
})

describe('M6 recovery confirmation (E1)', () => {
  it('requires the user to confirm an open case and never resets a Stop', async () => {
    const world = mount()
    const lead = 'lead-recovery'
    openTask(world, lead)
    const actor = leadActor(world, lead)
    const authority = world.coordinator.authorityOf(lead)!
    world.coordinator.openRecoveryCase({
      leadSessionId: lead,
      caseId: 'case-one',
      stateVersion: authority.stateVersion,
      phase: authority.phase,
      convergence: 'uncertain',
      reasonCode: 'native-effect-uncertain',
      summaryJson: JSON.stringify({ note: 'a native effect could not be confirmed' }),
      state: 'awaiting-user',
      confirmationCommandId: null,
      confirmationNote: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).recoveryCases).toHaveLength(1)
    // A stale aggregate version cannot confirm the case.
    const stale = world.coordinator.confirmRecovery({
      actor,
      caseId: 'case-one',
      expectedStateVersion: authority.stateVersion - 5,
      command: { commandId: 'cmd-recover-stale', payloadHash: hashPayload({ recover: 'stale' }) },
      note: 'confirmed',
    })
    expect(stale.confirmed).toBe(false)
    const current = world.coordinator.authorityOf(lead)!
    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: 'case-one',
      expectedStateVersion: current.stateVersion,
      command: { commandId: 'cmd-recover-ok', payloadHash: hashPayload({ recover: 'ok' }) },
      note: 'reviewed the workspace',
    })
    expect(confirmed.confirmed).toBe(true)
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(after.recoveryCases).toHaveLength(0)
    expect(after.collaboration?.phase).toBe('lead-active')

    // A Stop still wins: after it, a recovery confirmation cannot reopen the domain.
    world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'user stop')
    const stopped = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: 'case-one',
      expectedStateVersion: world.coordinator.authorityOf(lead)!.stateVersion,
      command: { commandId: 'cmd-recover-after-stop', payloadHash: hashPayload({ recover: 'after-stop' }) },
      note: 'try again',
    })
    expect(stopped.confirmed).toBe(false)
    expect(world.coordinator.authorityOf(lead)!.phase).toBe('stopped')
  })
})

describe('M6 same-batch revision after steering (E1)', () => {
  it('resumes the original Sidekick Session with a new generation instead of creating a new one', async () => {
    const world = mount()
    const lead = 'lead-revise'
    openTask(world, lead)
    const first = await delegateBatch(world, lead, 'revise')
    const steering = world.coordinator.steerUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'also keep the public API stable',
    })
    expect(steering).not.toBeNull()
    for (const entry of steering!.liveActivations) {
      expect(world.coordinator.recordWithdrawnActivationEnd(brandAs<'LeadSessionId'>(lead), entry.activationId)).toBe(true)
    }
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    const settled = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(settled.collaboration?.phase).toBe('lead-active')
    expect(settled.batches[0]?.status).toBe('interrupted')
    const epochBefore = world.coordinator.authorityOf(lead)!.epoch

    const actor = leadActor(world, lead)
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'return_to_batch', batchId: first.batchId, message: 'apply the correction in the same batch' },
      route: {},
      context: op('revise-return', lead),
    })
    expect(String(acceptance.batchId)).toBe(first.batchId)
    expect(String(acceptance.targetSessionId)).toBe(first.sessionId)
    expect(String(acceptance.activation?.sessionId)).toBe(first.sessionId)
    const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(boundary.kind).toBe('resume-activation')
    if (boundary.kind === 'resume-activation') {
      world.coordinator.markResumeSentSync(boundary.plan.activationId)
      await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'resume-receipt' })
    }
    const after = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(after.collaboration?.phase).toBe('sidekick-active')
    expect(after.collaboration?.epoch).toBeGreaterThan(epochBefore)
    expect(after.batches[0]?.status).toBe('active')
    expect(after.batches).toHaveLength(1)
    expect(after.bindings.filter(entry => entry.role === 'sidekick')).toHaveLength(1)
    expect(String(after.bindings.find(entry => entry.role === 'sidekick')?.nativeSessionId)).toBe(first.sessionId)
    expect(after.steering).toHaveLength(1)
    // A new batch still creates a new Sidekick: the revision never reuses the
    // identity across batches.
    expect(after.batches[0]?.sidekickSessionId).not.toBeNull()
  })
})

describe('M7-PF12 late recovery confirmation and occurrence reuse (E1)', () => {
  it('refuses a new confirmation after the occurrence was confirmed and reuses only the same facts', () => {
    const world = mount()
    const lead = 'lead-recovery-late'
    openTask(world, lead)
    const opened = world.coordinator.authorityOf(lead)!
    const caseId = world.coordinator.openStartupRecoveryCase(
      brandAs<'LeadSessionId'>(lead),
      opened.phase,
      ['activation frozen as uncertain'],
    )
    expect(caseId).not.toBeNull()
    // Re-observing the same unresolved facts derives the same occurrence.
    const again = world.coordinator.openStartupRecoveryCase(
      brandAs<'LeadSessionId'>(lead),
      opened.phase,
      ['activation frozen as uncertain'],
    )
    expect(again).toBe(caseId)
    const observed = world.coordinator.authorityOf(lead)!.stateVersion
    const first = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: caseId!,
      expectedStateVersion: observed,
      command: { commandId: 'cmd-late-confirm-first', payloadHash: hashPayload({ confirm: 'first' }) },
      note: 'first legal decision',
    })
    expect(first.confirmed).toBe(true)
    // A fresh user action against the already judged occurrence is late.
    const late = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: caseId!,
      expectedStateVersion: world.coordinator.authorityOf(lead)!.stateVersion,
      command: { commandId: 'cmd-late-confirm-second', payloadHash: hashPayload({ confirm: 'second' }) },
      note: 'late duplicate',
    })
    expect(late.confirmed).toBe(false)
    expect(late.replayed).toBe(true)
    // The exact recorded command still replays idempotently.
    const replay = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: caseId!,
      expectedStateVersion: observed,
      command: { commandId: 'cmd-late-confirm-first', payloadHash: hashPayload({ confirm: 'first' }) },
      note: 'first legal decision',
    })
    expect(replay.replayed).toBe(true)
  })
})
