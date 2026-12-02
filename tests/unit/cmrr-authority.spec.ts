/**
 * CMRR AUTH-01 startup recovery (E1).
 *
 * A user Pause persists an in-flight native effect as `uncertain` before the
 * process exits. The next Host start must observe that already-durable unknown
 * outcome, keep the domain frozen, open exactly one recovery case and refuse
 * Resume. Counting only the effects a single startup pass converts is what let
 * the same domain be reported as a settled cancellation.
 *
 * @module tests/unit/cmrr-authority
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import type { RecoveryReport } from '../../packages/host/src/infrastructure/persistence/sqlite/recovery.ts'

interface World {
  readonly dir: string
  database: FusionDatabase
  store: FusionStore
  coordinator: FusionCoordinator
}

const mounted: World[] = []

function mount(): World {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-cmrr-auth-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const world = { dir, database, store, coordinator }
  mounted.push(world)
  return world
}

/** Close the process-local handles and reopen the same durable database. */
function restart(world: World): World {
  world.database.close()
  const database = FusionDatabase.open({ path: join(world.dir, 'state.sqlite') })
  const store = new FusionStore(database)
  world.database = database
  world.store = store
  world.coordinator = new FusionCoordinator({ store, nextSessionId: () => 'sk-restarted', generateId: prefix => prefix + '-restarted' })
  return world
}

/**
 * Open the startup recovery cases exactly the way the Host service does.
 * @param world - mounted world after `recover()`.
 * @param report - report returned by the startup pass.
 */
function openStartupCases(world: World, report: RecoveryReport): void {
  for (const detail of report.details) {
    if (detail.nextPhase !== 'uncertain') continue
    world.coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>(detail.leadSessionId), detail.previousPhase, detail.actions)
  }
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

function sidekickActor(world: World, lead: string, session: string): TrustedActor {
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(session),
    role: 'sidekick',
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

function openTask(world: World, lead: string): string {
  leadActor(world, lead)
  const userTaskId = world.coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    text: 'build the feature',
  })
  if (userTaskId === null) throw new Error('expected an open user task')
  return String(userTaskId)
}

/** Delegate one batch and leave the Sidekick activation started. */
async function delegate(world: World, lead: string, seed: string): Promise<{ batchId: string; sessionId: string; activationId: string }> {
  const actor = leadActor(world, lead)
  const plan = world.coordinator.planSet({
    actor,
    ...op(seed + '-plan', lead, lead, 'plan'),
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
    ...op(seed + '-batch', lead, lead, 'batch'),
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

/** Report a completion whose delivery effect is written as `sent` but never delivered. */
async function leaveSentDelivery(world: World, lead: string, session: string, activationId: string, seed: string): Promise<void> {
  const actor = sidekickActor(world, lead, session)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'complete', message: 'batch finished ' + seed },
    route: {},
    context: op(seed + '-complete', lead, session, 'handoff'),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  expect(boundary.kind).toBe('none')
  const settlement = await world.coordinator.settleActivation({
    leadSessionId: actor.leadSessionId,
    activationId: brandAs<'ActivationId'>(activationId),
    report: 'closing output',
    stopReason: 'completed',
  })
  if (settlement.kind !== 'deliver-report') throw new Error('expected a report delivery: ' + settlement.reason)
  expect(world.coordinator.markReportSentSync(settlement.plan.effectId)).not.toBeNull()
  // The native delivery never reports a receipt: the effect stays `sent`.
}

/** Effects of one domain, keyed by state. */
function effectStates(world: World, lead: string): string[] {
  return world.store.listEffects(brandAs<'LeadSessionId'>(lead)).map(effect => effect.state).sort()
}

/** Insert one durable unknown effect without going through a native call. */
function insertUnknownEffect(world: World, lead: string, seed: string): void {
  world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
    const collaboration = tx.collaboration()!
    tx.insertEffect({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      effectId: brandAs<'EffectId'>('effect-' + seed),
      operationKey: brandAs<'OperationKey'>('op-' + seed),
      handoffId: null,
      activationId: null,
      effectType: 'deliver-completion',
      targetSessionId: brandAs<'NativeSessionId'>(lead),
      expectedEpoch: collaboration.epoch,
      payloadHash: hashPayload({ seed }),
      payloadText: 'deliver the report',
      state: 'uncertain',
      nativeReceipt: null,
      failureReason: null,
      createdAt: collaboration.createdAt,
      updatedAt: collaboration.updatedAt,
    })
  })
}

describe('CMRR AUTH-01 — an already-persisted unknown effect survives startup recovery', () => {
  it('does not report a settled cancellation for a Pause that persisted an uncertain effect before the process exited', async () => {
    const world = mount()
    const lead = 'lead-auth01'
    openTask(world, lead)
    const batch = await delegate(world, lead, 'auth01')
    await leaveSentDelivery(world, lead, batch.sessionId, batch.activationId, 'auth01')
    expect(effectStates(world, lead)).toEqual(['confirmed', 'sent'])

    const paused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'the user paused', {
      commandId: 'cmd-pause-auth01',
      payloadHash: hashPayload({ action: 'pause' }),
    })
    expect(paused.persisted).toBe(true)
    // The Pause transaction converted the in-flight effect; the cancellation
    // outcome was never observed before the process ended.
    expect(effectStates(world, lead)).toEqual(['confirmed', 'uncertain'])
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('cancel-requested')

    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const recovered = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(recovered.collaboration?.phase).toBe('uncertain')
    expect(recovered.collaboration?.convergence).toBe('uncertain')
    expect(recovered.collaboration?.convergence).not.toBe('settled')
    expect(effectStates(world, lead)).toEqual(['confirmed', 'uncertain'])
    expect(recovered.recoveryCases).toHaveLength(1)
    expect(recovered.recoveryCases[0]?.state).toBe('awaiting-user')

    // Resume must be refused while the unknown outcome is unresolved.
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'try to resume')
    expect(resumed.resumed).toBe(false)
    // Nothing was replayed: the journal still holds exactly the same effects.
    expect(effectStates(world, lead)).toEqual(['confirmed', 'uncertain'])
  })

  it('keeps an uncertain Activation unresolved after the user confirms the recovery case', async () => {
    const world = mount()
    const lead = 'lead-auth01-activation'
    openTask(world, lead)
    await delegate(world, lead, 'auth01act')
    // The process ends with a started Sidekick activation and no unknown
    // effect: the only unresolved native fact is the activation itself.
    expect(effectStates(world, lead)).toEqual(['confirmed'])

    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const frozen = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(frozen.collaboration?.phase).toBe('uncertain')
    expect(frozen.collaboration?.convergence).toBe('uncertain')
    expect(frozen.recoveryCases).toHaveLength(1)
    // The unresolved fact really is the activation, not an effect.
    expect(frozen.activations.map(activation => activation.state)).toEqual(['uncertain'])

    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: frozen.recoveryCases[0]!.caseId,
      expectedStateVersion: frozen.collaboration!.stateVersion,
      note: 'the user inspected the workspace and accepts the unknown activation',
      command: { commandId: 'cmd-confirm-activation', payloadHash: hashPayload({ recover: 'activation' }) },
    })
    expect(confirmed.confirmed).toBe(true)
    // Confirming resolves the *decision*; it never proves the unknown native
    // activation converged, so the domain must stay honestly uncertain.
    const acknowledged = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(acknowledged.collaboration?.convergence).toBe('uncertain')
    expect(acknowledged.collaboration?.convergenceReason).toMatch(/not proven converged/)
    expect(acknowledged.activations.map(activation => activation.state)).toEqual(['uncertain'])
    // That durable `uncertain` convergence is what keeps a later legal Resume
    // closed: `resumeTx` refuses a domain whose cancellation was never observed.
    // (A direct `resume` here would be refused earlier for "not paused", so
    // asserting it would not prove anything about this unresolved native fact.)
  })

  it('re-observing the same unresolved facts reuses one case instead of freezing or duplicating twice', () => {
    const world = mount()
    const lead = 'lead-auth01-twice'
    openTask(world, lead)
    // Manufacture the exact durable state the review describes: paused, a
    // cancellation request that was never observed, one unknown effect.
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      const collaboration = tx.collaboration()!
      tx.updateCollaboration({ ...collaboration, phase: 'paused', pauseRequested: true, convergence: 'cancel-requested', ownerSessionId: null })
    })
    insertUnknownEffect(world, lead, 'auth01-twice')
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const first = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(first.collaboration?.convergence).toBe('uncertain')
    expect(first.recoveryCases).toHaveLength(1)

    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const second = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(second.collaboration?.phase).toBe('uncertain')
    expect(second.collaboration?.convergence).toBe('uncertain')
    expect(second.recoveryCases).toHaveLength(1)
    expect(second.recoveryCases[0]?.caseId).toBe(first.recoveryCases[0]?.caseId)
  })

  it('lets an acknowledged unknown outcome stop blocking a later legal pause/resume cycle', async () => {
    const world = mount()
    const lead = 'lead-auth01-ack'
    openTask(world, lead)
    const batch = await delegate(world, lead, 'auth01ack')
    await leaveSentDelivery(world, lead, batch.sessionId, batch.activationId, 'auth01ack')
    world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause', { commandId: 'cmd-pause-ack', payloadHash: hashPayload({ action: 'pause' }) })
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const frozen = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const caseId = frozen.recoveryCases[0]!.caseId
    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId,
      expectedStateVersion: frozen.collaboration!.stateVersion,
      note: 'the user inspected the workspace and accepts the unknown outcome',
      command: { commandId: 'cmd-confirm-ack', payloadHash: hashPayload({ recover: caseId }) },
    })
    expect(confirmed.confirmed).toBe(true)
    // The objective fact is preserved, never rewritten as converged.
    expect(effectStates(world, lead)).toEqual(['acknowledged', 'confirmed'])
    const acknowledged = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(acknowledged.collaboration?.convergence).toBe('uncertain')
    expect(acknowledged.collaboration?.pauseRequested).toBe(false)

    // A new control cycle is legal again: the acknowledged outcome is history,
    // not a permanent ban on Resume.
    const paused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause again', { commandId: 'cmd-pause-ack-2', payloadHash: hashPayload({ action: 'pause', round: 2 }) })
    expect(paused.persisted).toBe(true)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('settled')
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume')
    expect(resumed.resumed).toBe(true)
  })

  it('refuses Resume defensively when durable facts contradict a settled convergence', () => {
    const world = mount()
    const lead = 'lead-auth01-defensive'
    openTask(world, lead)
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      const collaboration = tx.collaboration()!
      tx.updateCollaboration({ ...collaboration, phase: 'paused', pauseRequested: true, convergence: 'settled', ownerSessionId: null })
    })
    insertUnknownEffect(world, lead, 'auth01-defensive')
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume on a stale settled flag')
    expect(resumed.resumed).toBe(false)
    expect(resumed.reason).toMatch(/unresolved/)
  })

  it('never resumes a permanently stopped domain', () => {
    const world = mount()
    const lead = 'lead-auth01-stop'
    openTask(world, lead)
    world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'stop', { commandId: 'cmd-stop-auth01', payloadHash: hashPayload({ action: 'stop' }) })
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const stopped = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(stopped.collaboration?.stopRequested).toBe(true)
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume')
    expect(resumed.resumed).toBe(false)
  })
})

describe('CMRR AUTH-02 — recovery cases carry durable authority over unresolved identities', () => {
  it('keeps a withdrawn activation unresolved until the user acknowledges its exact identity', async () => {
    const world = mount()
    const lead = 'lead-auth02'
    openTask(world, lead)
    const batch = await delegate(world, lead, 'auth02')
    // The start effect was confirmed; the only running native fact is the
    // activation itself.
    expect(effectStates(world, lead)).toEqual(['confirmed'])

    const paused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause with a live activation', {
      commandId: 'cmd-pause-auth02',
      payloadHash: hashPayload({ action: 'pause' }),
    })
    expect(paused.persisted).toBe(true)
    expect(paused.liveActivations.map(entry => String(entry.activationId))).toEqual([batch.activationId])
    // The withdrawn activation is an unresolved native fact, not a settled one.
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).activations.map(activation => activation.state)).toEqual(['uncertain'])
    expect(effectStates(world, lead)).toEqual(['confirmed'])

    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const frozen = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(frozen.collaboration?.phase).toBe('uncertain')
    expect(frozen.collaboration?.pauseRequested).toBe(true)
    expect(frozen.collaboration?.reasonCode).toBe('unknown-native-activation')
    expect(frozen.recoveryCases).toHaveLength(1)
    // The case names exactly the one unresolved identity.
    const occurrence = JSON.parse(frozen.recoveryCases[0]!.summaryJson) as { occurrence: { effects: string[]; activations: string[] } }
    expect(occurrence.occurrence.activations).toEqual([batch.activationId])
    expect(occurrence.occurrence.effects).toEqual([])

    // Resume is refused because the cancellation outcome is unresolved — not
    // because the domain fails to be paused.
    const refused = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'try to resume')
    expect(refused.resumed).toBe(false)
    expect(refused.reason).not.toMatch(/not paused/)

    // A second startup re-observes the same identities and reuses the case.
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const reobserved = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(reobserved.recoveryCases).toHaveLength(1)
    expect(reobserved.recoveryCases[0]?.caseId).toBe(frozen.recoveryCases[0]?.caseId)

    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: frozen.recoveryCases[0]!.caseId,
      expectedStateVersion: reobserved.collaboration!.stateVersion,
      note: 'inspected the workspace; accepting the unknown activation end',
      command: { commandId: 'cmd-confirm-auth02', payloadHash: hashPayload({ recover: 'auth02' }) },
    })
    expect(confirmed.confirmed).toBe(true)

    // After another restart the acknowledged activation stays honestly
    // uncertain — the confirmation resolved the decision, not the native fact —
    // and no open case re-litigates it.
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const acked = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(acked.activations.map(activation => activation.state)).toEqual(['uncertain'])
    expect(acked.recoveryCases.filter(entry => entry.state === 'open' || entry.state === 'awaiting-user')).toHaveLength(0)

    // A later legal pause finds no new unknowns: the acknowledged activation is
    // history, the cancellation settles, and Resume reopens the domain without
    // creating another Sidekick.
    const sidekicksBefore = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).bindings.filter(entry => entry.role === 'sidekick').length
    const rePaused = world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause again', { commandId: 'cmd-pause-auth02-2', payloadHash: hashPayload({ action: 'pause', round: 2 }) })
    expect(rePaused.persisted).toBe(true)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).collaboration?.convergence).toBe('settled')
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume', { commandId: 'cmd-resume-auth02', payloadHash: hashPayload({ resume: 'auth02' }) })
    expect(resumed.resumed).toBe(true)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).bindings.filter(entry => entry.role === 'sidekick')).toHaveLength(sidekicksBefore)
  })

  it('treats a new unknown effect after an acknowledgement as a new occurrence the confirmed case cannot consume', async () => {
    const world = mount()
    const lead = 'lead-auth02-fault'
    openTask(world, lead)
    const batch = await delegate(world, lead, 'auth02f')
    await leaveSentDelivery(world, lead, batch.sessionId, batch.activationId, 'auth02f')
    world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause', { commandId: 'cmd-pause-fault', payloadHash: hashPayload({ action: 'pause' }) })
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const frozen = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const firstCase = frozen.recoveryCases[0]!.caseId
    const confirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: firstCase,
      expectedStateVersion: frozen.collaboration!.stateVersion,
      note: 'accept the first unknown outcome',
      command: { commandId: 'cmd-confirm-fault-1', payloadHash: hashPayload({ recover: firstCase }) },
    })
    expect(confirmed.confirmed).toBe(true)

    // A genuinely new fault is a new occurrence with its own identities: the
    // already-acknowledged effect is never re-litigated inside it.
    insertUnknownEffect(world, lead, 'auth02f-new')
    restart(world)
    openStartupCases(world, world.coordinator.recover())
    const second = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    const openCases = second.recoveryCases.filter(entry => entry.state === 'open' || entry.state === 'awaiting-user')
    expect(openCases).toHaveLength(1)
    const secondCase = openCases[0]!.caseId
    expect(secondCase).not.toBe(firstCase)
    const occurrence = JSON.parse(openCases[0]!.summaryJson) as { occurrence: { effects: string[]; activations: string[] } }
    expect(occurrence.occurrence.effects).toEqual(['effect-auth02f-new'])
    expect(occurrence.occurrence.activations).toEqual([])

    // Re-confirming the already-judged occurrence is late and cannot consume
    // the new unknown identity.
    const late = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: firstCase,
      expectedStateVersion: second.collaboration!.stateVersion,
      note: 'try to reuse the first confirmation on the new fault',
      command: { commandId: 'cmd-confirm-fault-2', payloadHash: hashPayload({ recover: 'again' }) },
    })
    expect(late.confirmed).toBe(false)
    expect(late.replayed).toBe(true)
    expect(world.store.listEffects(brandAs<'LeadSessionId'>(lead)).find(effect => String(effect.effectId) === 'effect-auth02f-new')?.state).toBe('uncertain')

    // Only a confirmation of the new case acknowledges the new identity.
    const secondConfirmed = world.coordinator.confirmRecovery({
      actor: leadActor(world, lead),
      caseId: secondCase,
      expectedStateVersion: second.collaboration!.stateVersion,
      note: 'accept the second unknown outcome',
      command: { commandId: 'cmd-confirm-fault-3', payloadHash: hashPayload({ recover: secondCase }) },
    })
    expect(secondConfirmed.confirmed).toBe(true)
    expect(world.store.listEffects(brandAs<'LeadSessionId'>(lead)).find(effect => String(effect.effectId) === 'effect-auth02f-new')?.state).toBe('acknowledged')
  })

  it('records a committed wake-up that never reached the send seam as a known failure, not a pending send', async () => {
    const world = mount()
    const lead = 'lead-auth02-wake'
    openTask(world, lead)
    expect(world.coordinator.pause(brandAs<'NativeSessionId'>(lead), 'pause', { commandId: 'cmd-pause-wake', payloadHash: hashPayload({ pause: 'wake' }) }).persisted).toBe(true)
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    const command = { commandId: 'cmd-resume-wake', payloadHash: hashPayload({ resume: 'wake' }) }
    const resumed = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume', command)
    expect(resumed.resumed).toBe(true)
    const plan = resumed.delivery
    if (plan === undefined) throw new Error('expected a committed wake-up plan')
    // The send seam never ran: the effect is still `intended`.
    const intended = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).effects.find(effect => String(effect.effectId) === String(plan.effectId))
    expect(intended?.state).toBe('intended')

    // A prepublication abort is a known failure: the effect fails and the
    // committed handoff is cancelled, never replayed by a later read.
    await world.coordinator.resumeDeliveryFailed({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      effectId: plan.effectId,
      reason: 'the wake-up was cancelled before publication',
    })
    const settled = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(settled.effects.find(effect => String(effect.effectId) === String(plan.effectId))?.state).toBe('failed')
    expect(settled.handoffs.find(handoff => String(handoff.handoffId) === String(plan.handoffId))?.phase).toBe('cancelled')

    // Replaying the same trusted Resume command reports the failed wake-up
    // honestly instead of claiming the domain was resumed.
    const replay = world.coordinator.resume(brandAs<'NativeSessionId'>(lead), 'resume again', command)
    expect(replay.replayed).toBe(true)
    expect(replay.resumed).toBe(false)
    expect(replay.reason).toMatch(/wake-up.*never delivered/)
  })
})
