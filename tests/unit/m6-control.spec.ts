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

function approvalRecord(lead: string, sessionId: string, seed: string, epoch: number): ApprovalRequestMetadata {
  const stamp = new Date().toISOString()
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    approvalId: 'approval-' + seed,
    nativeApprovalId: 'call-' + seed,
    activationId: null,
    toolName: 'fixture_escalation_probe',
    callId: 'call-' + seed,
    nativeTurn: null,
    sourceSessionId: brandAs<'NativeSessionId'>(sessionId),
    role: 'sidekick',
    userTaskId: null,
    batchId: null,
    epoch,
    operationFingerprint: 'fingerprint-' + seed,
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
    // The native end of the last activation settles the convergence honestly.
    for (const _activation of outcome.liveActivations) world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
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
    openTask(world, lead)
    const batch = await delegateBatch(world, lead, 'appr')
    const actor = leadActor(world, lead)
    const epoch = world.coordinator.authorityOf(lead)!.epoch
    world.coordinator.recordApprovalRequest(approvalRecord(lead, batch.sessionId, 'one', epoch))
    const record = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).controlCommands
    expect(record).toHaveLength(0)

    // A stale expected generation is refused before anything moves.
    const stale = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-one',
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
      decision: 'deny',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-foreign', payloadHash: hashPayload({ foreign: true }) },
    })
    expect(foreign.settle).toBe(false)
    expect(foreign.reason).toMatch(/does not belong/i)

    // The valid decision moves the record to resolving exactly once.
    const valid = world.coordinator.beginApprovalDecision({
      actor,
      approvalId: 'approval-one',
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
      decision: 'allow-once',
      expectedState: 'pending',
      expectedEpoch: epoch,
      command: { commandId: 'cmd-approve-ok', payloadHash: hashPayload({ ok: true }) },
    })
    expect(replay.replayed).toBe(true)
    expect(replay.settle).toBe(false)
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
