/**
 * Real OS process used by the M7 two-fault recovery evidence (PF-12).
 *
 * Roles:
 * - `crash`: start one real delegation, confirm the native start receipt, leave
 *   one pending approval, then SIGKILL this process. The second run starts a
 *   fresh delegation after the first fault was confirmed by the user.
 * - `recover`: a NEW process opens the same database, runs the production
 *   recovery pass, opens one case per uncertain domain (reusing the same case
 *   for the same unresolved facts), and can confirm one case or attempt a late
 *   confirmation of an earlier case.
 *
 * Every step uses the built production coordinator/store, so the evidence is
 * about the shipped recovery contract in independent OS processes.
 *
 * @module scripts/e2e/m7-recovery-child
 */

import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  FusionCoordinator,
  FusionDatabase,
  FusionStore,
  deriveOperationKey,
  hashPayload,
} from '../../packages/host/dist/index.js'

const [, , role, dbPath, progressPath, extra] = process.argv
if (role === undefined || dbPath === undefined) {
  console.error('[recovery-child] usage: <crash|recover> <dbPath> [progressPath] [lateCaseId]')
  process.exit(2)
}
const LEAD = 'lead-m7-two-faults'
const database = FusionDatabase.open({ path: dbPath })
const store = new FusionStore(database)
const coordinator = new FusionCoordinator({ store, sidekickPreset: null, routing: {} })

const out = (value) => console.log('[recovery-child] ' + JSON.stringify(value))
const actor = () => {
  const authority = coordinator.authorityOf(LEAD)
  return { leadSessionId: LEAD, sessionId: LEAD, role: 'lead', epoch: authority?.epoch ?? 0 }
}

function openCases() {
  const report = coordinator.recover()
  const cases = []
  for (const detail of report.details) {
    if (detail.nextPhase !== 'uncertain') continue
    const caseId = coordinator.openStartupRecoveryCase(detail.leadSessionId, detail.previousPhase, detail.actions)
    if (caseId === null) continue
    const authority = coordinator.authorityOf(detail.leadSessionId)
    cases.push({ caseId, stateVersion: authority?.stateVersion ?? 0, actions: detail.actions })
  }
  return { report, cases }
}

try {
  if (role === 'crash') {
    // A fresh process always runs the production startup recovery before host
    // services use the domain, exactly as the Web Host does.
    coordinator.recover()
    coordinator.ensureLeadDomain(LEAD)
    coordinator.leadTurnStarted(LEAD)
    coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: LEAD, text: 'two-fault recovery task' })
    const run = progressPath?.endsWith('2.json') === true ? '2' : '1'
    const authority = coordinator.authorityOf(LEAD)
    const acceptance = await coordinator.prepareHandoff({
      actor: actor(),
      input: { kind: 'delegate', strategy: 'fresh', message: 'delegated work of fault ' + run },
      context: {
        operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: LEAD, sourceSessionId: LEAD, rootCallId: 'root-m7-' + run, callId: 'call-m7-' + run }),
        payloadHash: hashPayload({ fault: run }),
      },
      route: { provider: 'mock', model: 'mock-sidekick' },
    })
    const boundary = await coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    if (boundary.kind !== 'start-activation') throw new Error('expected start-activation, got ' + boundary.kind)
    const plan = coordinator.markStartSentSync(boundary.plan.activationId)
    if (plan === null) throw new Error('the start effect was not finalized as sent')
    // The native child really started before the crash: the effect is confirmed.
    await coordinator.activationStarted({ leadSessionId: LEAD, activationId: boundary.plan.activationId, receipt: 'native-start-' + run })
    const binding = coordinator.snapshot(LEAD).bindings.find(entry => entry.role === 'sidekick' && String(entry.nativeSessionId) === String(plan.sessionId))
    if (binding !== undefined && run === '1') {
      // One native approval occurrence is pending when the process dies.
      coordinator.recordApprovalRequest({
        leadSessionId: LEAD,
        approvalId: 'approval_occurrence_crash_1',
        nativeRequestId: 'occurrence-crash-1',
        requestSeq: 7,
        nativeApprovalId: 'call-approval-crash-1',
        activationId: binding.activationId,
        toolName: 'm7_probe',
        callId: 'call-approval-crash-1',
        nativeTurn: '3',
        sourceSessionId: binding.nativeSessionId,
        role: 'sidekick',
        userTaskId: binding.userTaskId,
        batchId: binding.batchId,
        epoch: authority?.epoch ?? 0,
        operationFingerprint: hashPayload({ occurrence: 'crash-1' }),
        operationSummary: 'm7_probe | crash occurrence',
        state: 'pending',
        title: 'Sidekick requests m7_probe',
        summary: 'pending across the crash',
        createdAt: new Date().toISOString(),
        stateUpdatedAt: new Date().toISOString(),
        decisionCommandId: null,
        decidedAt: null,
      })
    }
    writeFileSync(progressPath, JSON.stringify({
      run,
      activationId: String(boundary.plan.activationId),
      effectId: String(plan.effectId),
      sidekickSessionId: String(plan.sessionId),
      stateVersion: coordinator.authorityOf(LEAD)?.stateVersion,
    }, null, 2))
    process.kill(process.pid, 'SIGKILL')
  } else {
    const first = openCases()
    // A second recovery pass on the same unresolved facts must reuse the case.
    const second = openCases()
    const reused = first.cases.map((entry, index) => second.cases[index]?.caseId === entry.caseId)
    const snapshot = coordinator.snapshot(LEAD)
    const current = coordinator.authorityOf(LEAD)
    const knownCase = first.cases[0]
    const lateCaseId = extra === undefined ? undefined : extra
    const stale = knownCase === undefined
      ? null
      : coordinator.confirmRecovery({
        actor: actor(),
        caseId: knownCase.caseId,
        expectedStateVersion: Math.max(0, (current?.stateVersion ?? 0) - 1),
        command: { commandId: 'cmd-stale-' + randomUUID(), payloadHash: hashPayload({ stale: true }) },
        note: 'stale attempt',
      })
    const late = lateCaseId === undefined
      ? null
      : coordinator.confirmRecovery({
        actor: actor(),
        caseId: lateCaseId,
        expectedStateVersion: current?.stateVersion ?? 0,
        command: { commandId: 'cmd-late-' + randomUUID(), payloadHash: hashPayload({ late: true }) },
        note: 'late confirmation of the earlier occurrence',
      })
    // The version a user confirms is the aggregate version they OBSERVE, which
    // is the current one after the case-opening append — not the case's own
    // opening version.
    const observedVersion = coordinator.authorityOf(LEAD)?.stateVersion ?? 0
    const confirmed = knownCase === undefined
      ? null
      : coordinator.confirmRecovery({
        actor: actor(),
        caseId: knownCase.caseId,
        expectedStateVersion: observedVersion,
        command: { commandId: 'cmd-confirm-' + randomUUID(), payloadHash: hashPayload({ confirm: knownCase.caseId }) },
        note: 'observed the workspace and the Session history',
      })
    const approval = store.listApprovals(LEAD).find(entry => entry.approvalId === 'approval_occurrence_crash_1')
    const approvalDecision = approval === undefined
      ? null
      : coordinator.beginApprovalDecision({
        actor: actor(),
        approvalId: approval.approvalId,
        observationToken: coordinator.observationTokenOf(approval) ?? '',
        nativeRequestId: approval.nativeRequestId,
        decision: 'allow-once',
        expectedState: approval.state,
        expectedEpoch: approval.epoch,
        command: { commandId: 'cmd-approval-' + randomUUID(), payloadHash: hashPayload({ approval: 'attempt' }) },
        note: 'must not settle an occurrence from a dead process',
      })
    out({
      report: {
        scanned: first.report.scanned,
        uncertain: first.report.uncertain,
        unknownEffects: first.report.unknownEffects,
        stopped: first.report.stopped,
      },
      cases: first.cases,
      reused,
      secondCases: second.cases,
      observedVersion,
      phase: snapshot.collaboration?.phase,
      convergence: snapshot.collaboration?.convergence,
      stateVersion: current?.stateVersion,
      stale: stale === null ? null : { confirmed: stale.confirmed, replayed: stale.replayed, reason: stale.reason },
      late: late === null ? null : { confirmed: late.confirmed, replayed: late.replayed, reason: late.reason },
      confirmed: confirmed === null ? null : { confirmed: confirmed.confirmed, replayed: confirmed.replayed, reason: confirmed.reason },
      approval: approval === undefined ? null : { state: approval.state, nativeRequestId: approval.nativeRequestId },
      approvalDecision: approvalDecision === null ? null : { settle: approvalDecision.settle, state: approvalDecision.state, reason: approvalDecision.reason },
      activations: snapshot.activations.map(entry => ({ activationId: String(entry.activationId), state: entry.state })),
      effects: snapshot.effects.map(entry => ({ effectType: entry.effectType, state: entry.state })),
      afterConfirm: {
        phase: coordinator.snapshot(LEAD).collaboration?.phase,
        convergence: coordinator.snapshot(LEAD).collaboration?.convergence,
        reasonCode: coordinator.snapshot(LEAD).collaboration?.reasonCode,
      },
    })
  }
} finally {
  database.close()
}
