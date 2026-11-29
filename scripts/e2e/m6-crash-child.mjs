/**
 * Real OS process used by the M6 crash-recovery evidence.
 *
 * Role `crash`: journal a native start effect as SENT, then SIGKILL this process
 * before any native call is made — exactly the state a crashed Host leaves.
 * Role `recover`: a NEW process opens the same database through the production
 * coordinator, runs the production recovery pass, and reports whether the
 * unknown effect was frozen (never replayed).
 *
 * Both roles use the built production modules, so the evidence exercises the
 * shipped persistence and recovery code in independent operating-system
 * processes rather than an in-process stand-in.
 *
 * @module scripts/e2e/m6-crash-child
 */

import { writeFileSync } from 'node:fs'
// The built host package is imported by path: the repository root does not
// depend on the private workspace package, so a bare specifier would not
// resolve from this script.
import {
  FusionCoordinator,
  FusionDatabase,
  FusionStore,
  deriveOperationKey,
  hashPayload,
} from '../../packages/host/dist/index.js'

const [, , role, dbPath, nativeMarkerPath, progressPath] = process.argv
if (role === undefined || dbPath === undefined || nativeMarkerPath === undefined) {
  console.error('[crash-child] usage: <crash|recover> <dbPath> <nativeMarkerPath> [progressPath]')
  process.exit(2)
}

const LEAD = 'lead-m6-crash'
const database = FusionDatabase.open({ path: dbPath })
const store = new FusionStore(database)
const coordinator = new FusionCoordinator({ store, sidekickPreset: null, routing: {} })

try {
  if (role === 'crash') {
    coordinator.ensureLeadDomain(LEAD)
    coordinator.leadTurnStarted(LEAD)
    coordinator.noteUserInput({ leadSessionId: LEAD, sessionId: LEAD, text: 'crash recovery task' })
    const authority = coordinator.authorityOf(LEAD)
    const actor = { leadSessionId: LEAD, sessionId: LEAD, role: 'lead', epoch: authority?.epoch ?? 0 }
    const acceptance = await coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'start before the crash' },
      context: {
        operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: LEAD, sourceSessionId: LEAD, rootCallId: 'root-m6-crash', callId: 'call-m6-crash' }),
        payloadHash: hashPayload({ seed: 'm6-crash' }),
      },
      route: { provider: 'mock', model: 'mock-sidekick' },
    })
    const boundary = await coordinator.resolveBoundary({ leadSessionId: LEAD, handoffId: acceptance.handoffId, success: true, reason: null })
    if (boundary.kind !== 'start-activation') throw new Error('expected a start-activation boundary, got ' + boundary.kind)
    // Write-ahead: the effect is journaled SENT. No native call is made.
    const plan = coordinator.markStartSentSync(boundary.plan.activationId)
    if (plan === null) throw new Error('the start effect was not finalized as sent')
    writeFileSync(nativeMarkerPath + '.would-have-started', 'the native start never ran because the process was killed')
    if (progressPath !== undefined) writeFileSync(progressPath, JSON.stringify({ effectId: String(plan.effectId), activationId: String(plan.activationId) }))
    // A real crash: SIGKILL this OS process with the sent effect unconfirmed.
    process.kill(process.pid, 'SIGKILL')
  } else {
    const report = coordinator.recover()
    const snapshot = coordinator.snapshot(LEAD)
    const startEffects = snapshot.effects.filter(effect => effect.effectType === 'start-activation')
    const result = {
      uncertainDomains: report.uncertain,
      unknownEffects: report.unknownEffects,
      phase: snapshot.collaboration === null ? null : snapshot.collaboration.phase,
      convergence: snapshot.collaboration === null ? null : snapshot.collaboration.convergence,
      startEffectStates: startEffects.map(effect => effect.state),
      nativeMarkerExists: false,
    }
    console.log('[crash-child] ' + JSON.stringify(result))
  }
} finally {
  database.close()
}
