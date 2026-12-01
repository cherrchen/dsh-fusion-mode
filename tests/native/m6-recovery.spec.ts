/**
 * Conservative startup recovery and user confirmation under the real harness (E2).
 *
 * The first mount journals a native start effect as sent and never receives its
 * receipt, which is exactly the state a Host crash leaves behind. The second
 * mount against the same database must freeze the domain, open a recovery case,
 * issue no model request, and require an explicit trusted confirmation that never
 * replays the old effect.
 *
 * @module tests/native/m6-recovery
 */

import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { mountFusionHarness } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

function op(seed: string, lead: string, kind = 'handoff'): { operationKey: OperationKey; payloadHash: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: lead, sourceSessionId: lead, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
  }
}

describe('M6-E conservative recovery (E2)', () => {
  it('freezes an unconfirmed native start, opens a recovery case and never replays it', async () => {
    const directory = await import('node:fs/promises').then(async fs => await fs.mkdtemp(join((await import('node:os')).tmpdir(), 'fusion-m6-recovery-')))
    const databasePath = join(directory, 'state.sqlite')
    const leadId = 'lead-m6-recovery'

    // 1. Journal a native start effect and "crash" before its receipt.
    const first = await mountFusionHarness({ script: [textResponse('unused')], databasePath })
    try {
      const coordinator = first.service.coordinator!
      coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(leadId))
      coordinator.noteUserInput({ leadSessionId: brandAs<'LeadSessionId'>(leadId), sessionId: brandAs<'NativeSessionId'>(leadId), text: 'build the feature' })
      coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(leadId))
      const actor: TrustedActor = {
        leadSessionId: brandAs<'LeadSessionId'>(leadId),
        sessionId: brandAs<'NativeSessionId'>(leadId),
        role: 'lead',
        epoch: coordinator.authorityOf(leadId)!.epoch,
      }
      const acceptance = await coordinator.prepareHandoff({
        actor,
        input: { kind: 'delegate', strategy: 'fresh', message: 'start the batch' },
        route: { provider: 'mock', model: 'mock-sidekick' },
        context: op('recovery', leadId),
      })
      const boundary = await coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
      expect(boundary.kind).toBe('start-activation')
      if (boundary.kind === 'start-activation') expect(coordinator.markStartSentSync(boundary.plan.activationId)).not.toBeNull()
    } finally {
      await first.dispose()
    }

    // 2. The next startup must freeze that domain and open exactly one case.
    const second = await mountFusionHarness({ script: [textResponse('unused')], databasePath })
    try {
      expect(second.adapter.requests).toHaveLength(0)
      const report = second.service.recoveryReport!
      expect(report.uncertain).toBeGreaterThan(0)
      const snapshot = second.service.snapshot(leadId)!
      expect(snapshot.collaboration?.convergence).toBe('uncertain')
      expect(snapshot.recoveryCases).toHaveLength(1)
      const view = second.service.controlView(leadId)!
      expect(view.recoveryPending).toBe(true)
      expect(view.approvals).toHaveLength(0)

      // 3. Confirmation is a trusted command; it never re-sends the old effect.
      const coordinator = second.service.coordinator!
      const authority = coordinator.authorityOf(leadId)!
      const lead: TrustedActor = { leadSessionId: brandAs<'LeadSessionId'>(leadId), sessionId: brandAs<'NativeSessionId'>(leadId), role: 'lead', epoch: authority.epoch }
      const outcome = coordinator.confirmRecovery({
        actor: lead,
        caseId: snapshot.recoveryCases[0]!.caseId,
        expectedStateVersion: authority.stateVersion,
        command: { commandId: 'cmd-recover-native', payloadHash: hashPayload({ recover: true }) },
        note: 'the workspace was reviewed',
      })
      expect(outcome.confirmed).toBe(true)
      const after = second.service.snapshot(leadId)!
      expect(after.recoveryCases).toHaveLength(0)
      expect(after.collaboration?.phase).toBe('lead-active')
      expect(after.effects.every(effect => effect.state !== 'intended')).toBe(true)
      // The confirmation resolves the *decision*, never the native fact: the
      // unknown effect is acknowledged, and no path may rewrite it as confirmed.
      expect(after.effects.filter(effect => effect.effectType === 'start-activation').every(effect => effect.state === 'uncertain' || effect.state === 'acknowledged')).toBe(true)
      expect(after.effects.some(effect => effect.state === 'confirmed')).toBe(false)
      // No effect was replayed and no request was made.
      expect(second.adapter.requests).toHaveLength(0)
    } finally {
      await second.dispose()
    }
  })
})
