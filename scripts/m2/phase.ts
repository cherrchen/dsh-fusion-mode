/**
 * One process of the M2 cross-process persistence experiment.
 *
 * This driver runs as a real, separate Node process (Node type-strips this
 * file) against a real SQLite database in a temporary DSH-like data directory.
 * It exercises the production durability core directly, without the Agent loop,
 * so the observation is precisely about cross-process database recovery:
 *
 * - `seed`: create a domain, write a communication, delegate a batch, commit
 *   the handoff at the safety boundary, start and settle the activation, deliver
 *   the completion and close cleanly. It writes the state the verifier expects.
 * - `crash`: stop after the start effect reached `sent` and kill the process
 *   with SIGKILL, simulating a Host crash between the native send and its
 *   receipt.
 * - `stop-then-crash`: persist the user Stop latch, then SIGKILL.
 * - `verify`, `verify-uncertain`, `verify-stopped`: reopen the same file in a
 *   fresh process, run conservative recovery, and assert the durable outcome.
 *
 * Environment: M2_MODE, M2_DB, M2_STATE, M2_OUT.
 *
 * @module scripts/m2/phase
 */

import { writeFileSync } from 'node:fs'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { brandAs } from '../../packages/contracts/src/index.ts'

const mode = process.env.M2_MODE ?? ''
const databasePath = process.env.M2_DB ?? ''
const statePath = process.env.M2_STATE ?? ''
const outDir = process.env.M2_OUT ?? ''

if (mode === '' || databasePath === '' || outDir === '') {
  throw new Error('M2_MODE, M2_DB and M2_OUT are required')
}

const LEAD = 'lead-cross-process'
const DELEGATE_ROOT = 'run-root-1'
const COMPLETE_ROOT = 'run-root-2'

let counter = 0
const nextId = (prefix: string): string => prefix + '-cp-' + String(++counter)
const nextSidekickSession = (): string => 'fusion-sidekick-cp-1'

function report(value: unknown): void {
  process.stdout.write('M2_REPORT:' + JSON.stringify(value) + '\n')
}

function writeState(value: unknown): void {
  if (statePath !== '') writeFileSync(statePath, JSON.stringify(value, null, 2))
}

function readState(): Record<string, unknown> {
  const text = process.env.M2_STATE_TEXT ?? ''
  if (text === '') throw new Error('M2_STATE_TEXT is required for verification')
  return JSON.parse(text) as Record<string, unknown>
}

function handoffKey(lead: string, root: string): unknown {
  return deriveOperationKey({
    kind: 'handoff',
    leadSessionId: lead,
    sourceSessionId: lead,
    rootCallId: root,
    callId: root + ':ptc:1',
  })
}

async function seed(coordinator: FusionCoordinator): Promise<Record<string, unknown>> {
  const lead = brandAs<'NativeSessionId'>(LEAD)
  coordinator.ensureLeadDomain(lead)
  coordinator.leadTurnStarted(lead)
  const authority = coordinator.authorityOf(LEAD)!
  const actor = {
    leadSessionId: brandAs<'LeadSessionId'>(LEAD),
    sessionId: lead,
    role: 'lead' as const,
    epoch: authority.epoch,
  }
  const communication = await coordinator.communicate({
    actor,
    input: { content: 'PERSISTED-ACROSS-PROCESS', tags: ['cross-process'] },
    operationKey: brandAs<'OperationKey'>('cp-comm-1'),
  })
  const delegation = await coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'do the cross-process batch' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: {
      operationKey: brandAs<'OperationKey'>(handoffKey(LEAD, DELEGATE_ROOT)),
      payloadHash: hashPayload({ kind: 'delegate', strategy: 'fresh', message: 'do the cross-process batch' }),
      rootCallId: DELEGATE_ROOT,
      callId: DELEGATE_ROOT + ':ptc:1',
    },
  })
  const boundary = await coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: delegation.handoffId,
    success: true,
    reason: null,
  })
  if (boundary.kind !== 'start-activation') throw new Error('the delegation did not reach its start boundary')
  if (await coordinator.prepareActivationStart({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId }) === null) {
    throw new Error('the activation is no longer startable')
  }
  if (coordinator.markStartSentSync(boundary.plan.activationId) === null) throw new Error('the start effect was not sent')
  await coordinator.activationStarted({
    leadSessionId: actor.leadSessionId,
    activationId: boundary.plan.activationId,
    receipt: 'native-receipt-process-1',
  })
  // The Sidekick records one note and completes the batch.
  const sidekickEpoch = coordinator.authorityOf(LEAD)!.epoch
  const sidekickActor = {
    leadSessionId: brandAs<'LeadSessionId'>(LEAD),
    sessionId: boundary.plan.sessionId,
    role: 'sidekick' as const,
    epoch: sidekickEpoch,
  }
  await coordinator.communicate({
    actor: sidekickActor,
    input: { content: 'SIDEKICK-NOTE-FOR-NEXT-PROCESS' },
    operationKey: brandAs<'OperationKey'>('cp-comm-2'),
  })
  const completion = await coordinator.prepareHandoff({
    actor: sidekickActor,
    input: { kind: 'complete', message: 'batch finished', continuation: { prompt: 'CP-COMPLETION implementation notes' } },
    context: {
      operationKey: brandAs<'OperationKey'>(handoffKey(LEAD, COMPLETE_ROOT)),
      payloadHash: hashPayload({ kind: 'complete', message: 'batch finished' }),
      rootCallId: COMPLETE_ROOT,
      callId: COMPLETE_ROOT + ':ptc:1',
    },
  })
  const completionBoundary = await coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: completion.handoffId,
    success: true,
    reason: null,
  })
  if (completionBoundary.kind !== 'none') throw new Error('a completion boundary must not start a native activation')
  const settlement = await coordinator.settleActivation({
    leadSessionId: actor.leadSessionId,
    activationId: boundary.plan.activationId,
    report: 'cross-process batch completed',
    stopReason: 'completed',
  })
  if (settlement.kind !== 'deliver-report') throw new Error('the settled activation did not require delivery')
  if (coordinator.markReportSentSync(settlement.plan.effectId) === null) throw new Error('the report delivery could not be sent')
  await coordinator.reportDelivered({
    leadSessionId: actor.leadSessionId,
    effectId: settlement.plan.effectId,
    receipt: 'native-message-process-1',
  })
  const snapshot = coordinator.snapshot(actor.leadSessionId)
  const state = {
    lead: LEAD,
    communicationOperationKey: 'cp-comm-1',
    communicationRecordRef: communication.recordRef,
    communicationSeq: communication.seq,
    communicationContent: 'PERSISTED-ACROSS-PROCESS',
    delegationOperationKey: handoffKey(LEAD, DELEGATE_ROOT),
    delegationHandoffId: String(delegation.handoffId),
    completionOperationKey: handoffKey(LEAD, COMPLETE_ROOT),
    completionHandoffId: String(completion.handoffId),
    activationId: String(boundary.plan.activationId),
    sidekickSessionId: String(boundary.plan.sessionId),
    continuationId: String(snapshot.continuations[0]?.continuationId ?? ''),
    epoch: snapshot.collaboration?.epoch,
    phase: snapshot.collaboration?.phase,
    counts: {
      communications: snapshot.communications.length,
      handoffs: snapshot.handoffs.length,
      activations: snapshot.activations.length,
      effects: snapshot.effects.length,
      audit: snapshot.audit.length,
    },
  }
  return state
}

async function crashBetweenSendAndReceipt(coordinator: FusionCoordinator): Promise<Record<string, unknown>> {
  const lead = brandAs<'NativeSessionId'>(LEAD)
  coordinator.ensureLeadDomain(lead)
  coordinator.leadTurnStarted(lead)
  const authority = coordinator.authorityOf(LEAD)!
  const actor = { leadSessionId: brandAs<'LeadSessionId'>(LEAD), sessionId: lead, role: 'lead' as const, epoch: authority.epoch }
  const delegation = await coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'start then die' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: {
      operationKey: brandAs<'OperationKey'>(handoffKey(LEAD, DELEGATE_ROOT)),
      payloadHash: hashPayload({ kind: 'delegate', strategy: 'fresh', message: 'start then die' }),
      rootCallId: DELEGATE_ROOT,
      callId: DELEGATE_ROOT + ':ptc:1',
    },
  })
  const boundary = await coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: delegation.handoffId,
    success: true,
    reason: null,
  })
  if (boundary.kind !== 'start-activation') throw new Error('the delegation did not reach its start boundary')
  if (await coordinator.prepareActivationStart({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId }) === null) {
    throw new Error('the activation is no longer startable')
  }
  if (coordinator.markStartSentSync(boundary.plan.activationId) === null) throw new Error('the start effect was not sent')
  return { lead: LEAD, activationId: String(boundary.plan.activationId), sidekickSessionId: String(boundary.plan.sessionId) }
}

function stopThenCrash(coordinator: FusionCoordinator): Record<string, unknown> {
  const lead = brandAs<'NativeSessionId'>(LEAD)
  coordinator.ensureLeadDomain(lead)
  coordinator.leadTurnStarted(lead)
  const outcome = coordinator.stop(lead, 'user stop before the crash')
  if (!outcome.persisted) throw new Error('the Stop latch was not persisted')
  return { lead: LEAD }
}

async function main(): Promise<void> {
  if (mode === 'hold-lock') {
    const database = FusionDatabase.open({ path: databasePath })
    report({ mode, ok: true, pid: process.pid, phase: 'holding-lock' })
    // The try-open probe child must observe this lock while it is still held.
    // The driver owns the platform policy (a Windows probe pays its slower
    // Node startup before it can even attempt the open) and passes the budget.
    await new Promise(resolve => setTimeout(resolve, Number(process.env.M2_HOLD_LOCK_MS)))
    database.close()
    report({ mode, ok: true, pid: process.pid, phase: 'released' })
    return
  }
  if (mode === 'try-open') {
    try {
      const database = FusionDatabase.open({ path: databasePath })
      database.close()
      report({ mode, ok: true, locked: false, pid: process.pid })
    } catch (error) {
      report({ mode, ok: true, locked: true, reason: String((error as { reason?: string }).reason ?? error), pid: process.pid })
    }
    return
  }
  const database = FusionDatabase.open({ path: databasePath })
  const store = new FusionStore(database)
  const coordinator = new FusionCoordinator({ store, nextSessionId: nextSidekickSession, generateId: nextId })
  // Recovery is the first durable act of every process; the verifier reports
  // exactly this pass instead of recovering twice.
  const recovery = coordinator.recover()
  try {
    if (mode === 'seed') {
      const state = await seed(coordinator)
      writeState(state)
      report({ mode, ok: true, state })
      return
    }
    if (mode === 'crash') {
      const state = await crashBetweenSendAndReceipt(coordinator)
      writeState(state)
      process.stdout.write('M2_REPORT:' + JSON.stringify({ mode, ok: true, state, phase: 'about-to-die' }) + '\n')
      // Give stdout a chance to flush, then die without closing the database.
      await new Promise(resolve => setTimeout(resolve, 50))
      process.kill(process.pid, 'SIGKILL')
      return
    }
    if (mode === 'stop-then-crash') {
      writeState(stopThenCrash(coordinator))
      process.stdout.write('M2_REPORT:' + JSON.stringify({ mode, ok: true, phase: 'about-to-die' }) + '\n')
      await new Promise(resolve => setTimeout(resolve, 50))
      process.kill(process.pid, 'SIGKILL')
      return
    }
    const expected = readState()
    const snapshot = coordinator.snapshot(brandAs<'LeadSessionId'>(LEAD))
    if (mode === 'verify') {
      const checks: { name: string; ok: boolean; detail?: unknown }[] = []
      const check = (name: string, ok: boolean, detail?: unknown): void => { checks.push(detail === undefined ? { name, ok } : { name, ok, detail }) }
      check('recovery is clean', recovery.clean === 1 && recovery.uncertain === 0 && recovery.stopped === 0, recovery)
      check('phase is lead-active', snapshot.collaboration?.phase === 'lead-active', snapshot.collaboration?.phase)
      check('owner is the Lead', String(snapshot.collaboration?.ownerSessionId) === LEAD, snapshot.collaboration?.ownerSessionId)
      check('communication survives', snapshot.communications.some(record => record.content === 'PERSISTED-ACROSS-PROCESS'))
      check('sidekick communication survives', snapshot.communications.some(record => record.content === 'SIDEKICK-NOTE-FOR-NEXT-PROCESS'))
      check('delegation handoff delivered', snapshot.handoffs.find(handoff => handoff.kind === 'delegate')?.phase === 'delivered')
      check('completion handoff delivered', snapshot.handoffs.find(handoff => handoff.kind === 'complete')?.phase === 'delivered')
      check('activation delivered', snapshot.activations[0]?.state === 'delivered')
      check('continuation published', snapshot.continuations.some(continuation => continuation.state === 'valid' && continuation.prompt.includes('CP-COMPLETION')))
      check('counts unchanged before replay', JSON.stringify({
        communications: snapshot.communications.length,
        handoffs: snapshot.handoffs.length,
        activations: snapshot.activations.length,
        effects: snapshot.effects.length,
      }) === JSON.stringify(expected.counts === undefined ? {} : {
        communications: (expected.counts as Record<string, number>).communications,
        handoffs: (expected.counts as Record<string, number>).handoffs,
        activations: (expected.counts as Record<string, number>).activations,
        effects: (expected.counts as Record<string, number>).effects,
      }), { before: expected.counts, after: snapshot.communications.length })
      // Idempotency across the process boundary: replaying the real operation
      // returns the original record and creates nothing.
      const authority = coordinator.authorityOf(LEAD)!
      const actor = { leadSessionId: brandAs<'LeadSessionId'>(LEAD), sessionId: brandAs<'NativeSessionId'>(LEAD), role: 'lead' as const, epoch: authority.epoch }
      const replay = await coordinator.communicate({
        actor,
        input: { content: 'PERSISTED-ACROSS-PROCESS', tags: ['cross-process'] },
        operationKey: brandAs<'OperationKey'>(String(expected.communicationOperationKey)),
      })
      check('communication replay is idempotent', replay.recordRef === expected.communicationRecordRef && replay.seq === expected.communicationSeq, replay)
      const handoffReplay = await coordinator.prepareHandoff({
        actor,
        input: { kind: 'delegate', strategy: 'fresh', message: 'do the cross-process batch' },
        route: { provider: 'mock', model: 'mock-sidekick' },
        context: {
          operationKey: brandAs<'OperationKey'>(String(expected.delegationOperationKey)),
          payloadHash: hashPayload({ kind: 'delegate', strategy: 'fresh', message: 'do the cross-process batch' }),
          rootCallId: DELEGATE_ROOT,
          callId: DELEGATE_ROOT + ':ptc:1',
        },
      })
      check('handoff replay returns the original intent', String(handoffReplay.handoffId) === expected.delegationHandoffId, String(handoffReplay.handoffId))
      const after = coordinator.snapshot(brandAs<'LeadSessionId'>(LEAD))
      check('replay created no new rows', after.communications.length === snapshot.communications.length && after.handoffs.length === snapshot.handoffs.length && after.activations.length === snapshot.activations.length && after.effects.length === snapshot.effects.length)
      check('no duplicate activation was started', after.effects.filter(effect => effect.effectType === 'start-activation').length === 1)
      const ok = checks.every(entry => entry.ok)
      report({ mode, ok, recovery, checks })
      if (!ok) process.exitCode = 1
      return
    }
    if (mode === 'verify-uncertain') {
      const checks: { name: string; ok: boolean }[] = []
      const check = (name: string, ok: boolean): void => { checks.push({ name, ok }) }
      check('recovery identifies one uncertain domain', recovery.uncertain === 1)
      check('domain is frozen', snapshot.collaboration?.phase === 'uncertain')
      check('owner is cleared', snapshot.collaboration?.ownerSessionId === null)
      const startEffect = snapshot.effects.find(effect => effect.effectType === 'start-activation')
      check('unconfirmed native effect is uncertain', startEffect?.state === 'uncertain')
      check('committed delegation is uncertain', snapshot.handoffs.find(handoff => handoff.kind === 'delegate')?.phase === 'uncertain')
      check('no replay created another activation', snapshot.activations.length === 1)
      check('no effects were re-sent', snapshot.effects.length === 1)
      const authority = coordinator.authorityOf(LEAD)!
      let refused = false
      try {
        await coordinator.communicate({
          actor: { leadSessionId: brandAs<'LeadSessionId'>(LEAD), sessionId: brandAs<'NativeSessionId'>(LEAD), role: 'lead', epoch: authority.epoch },
          input: { content: 'NO' },
          operationKey: brandAs<'OperationKey'>('cp-refused'),
        })
      } catch {
        refused = true
      }
      check('conflicting business operation is refused', refused)
      const stop = coordinator.stop(brandAs<'NativeSessionId'>(LEAD), 'user stop after recovery')
      check('a trusted user Stop still freezes the domain', stop.persisted && coordinator.authorityOf(LEAD)?.stopRequested === true)
      const ok = checks.every(entry => entry.ok)
      report({ mode, ok, recovery, checks })
      if (!ok) process.exitCode = 1
      return
    }
    if (mode === 'verify-stopped') {
      const checks: { name: string; ok: boolean }[] = []
      const check = (name: string, ok: boolean): void => { checks.push({ name, ok }) }
      check('recovery reports the stopped domain', recovery.stopped === 1)
      check('Stop latch survived', snapshot.collaboration?.stopRequested === true)
      check('domain stays stopped', snapshot.collaboration?.phase === 'stopped')
      check('no activation was revived', snapshot.activations.length === 0)
      const ok = checks.every(entry => entry.ok)
      report({ mode, ok, recovery, checks })
      if (!ok) process.exitCode = 1
      return
    }
    throw new Error('unknown M2_MODE: ' + mode)
  } finally {
    try {
      database.close()
    } catch {
      // A SIGKILL path never reaches here; a normal path must close cleanly.
    }
  }
}

await main()