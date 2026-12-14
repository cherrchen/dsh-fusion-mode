/**
 * Approval-policy restoration oracle (E-06 WO-02/M8/N5).
 *
 * `restoreApprovalPolicy` is the only place Fusion lifts the delegation-seeded
 * `never` override of a Sidekick. It must refuse anything that is not provably
 * that exact durable shape and must write the native policy override exactly
 * once on the allowed path. The native policy write is observed at its real
 * seam — the Session's durable `approval/policy` append — so a guard removal
 * that still ends in the fail-closed catch cannot pass.
 *
 * @module tests/unit/m8e-service-approval-policy-oracle
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** Service internals this oracle must observe. */
interface ApprovalSeams {
  restoreApprovalPolicy(agent: Agent, leadSessionId: string): Promise<void>
  readonly approvalUnavailable: Map<string, string>
  readonly policyRestored: Set<string>
}

/** Every durable `approval/policy` event of one Session. */
function policyEventsOf(agent: Agent): { readonly type: string; readonly data: unknown }[] {
  return agent.session.ownEvents().filter(event => event.type === 'approval/policy')
}

/** A fake Session that records the writes a guard-less call would perform. */
function recordingFakeAgent(id: string, events: readonly { type: string; data: unknown }[]) {
  const written: { type: string; data: unknown }[] = []
  return {
    written,
    agent: {
      session: {
        id,
        ownEvents: () => events,
        append: (type: string, data: unknown) => { written.push({ type, data }) },
      },
    } as unknown as Agent,
  }
}

describe('delegation-seeded approval policy restoration', () => {
  it('never writes a policy for unprovable or user-sourced overrides, then writes ask exactly once for the provable override', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const seams = harness.service as unknown as ApprovalSeams
      const leadId = 'lead-approval-policy-oracle'
      const cases = [
        [], // no durable override at all
        [{ type: 'approval/policy', data: { policy: 'never', source: 'user' } }],
        [{ type: 'approval/policy', data: { policy: 'never' } }],
        [{ type: 'approval/policy', data: { policy: 'ask', source: 'delegation' } }],
      ]
      for (const [index, events] of cases.entries()) {
        const fake = recordingFakeAgent('sidekick-policy-refusal-' + String(index), events)
        await seams.restoreApprovalPolicy(fake.agent, leadId)
        // The guard refused before the native policy write: zero durable appends.
        expect(fake.written).toEqual([])
        expect(seams.approvalUnavailable.get(leadId)).toContain('not a provable delegation-seeded never override')
        expect(seams.policyRestored.has('sidekick-policy-refusal-' + String(index))).toBe(false)
      }

      // The real allowed path: a live Session carrying the exact delegation
      // shape receives exactly one native `ask` override and the channel becomes
      // available again on the domain.
      const sidekick = await harness.createSidekickImpostor('sidekick-policy-allowed')
      sidekick.session.append('approval/policy', { policy: 'never', source: 'delegation' } as never)
      const before = policyEventsOf(sidekick).length
      await seams.restoreApprovalPolicy(sidekick, leadId)
      const after = policyEventsOf(sidekick)
      expect(after).toHaveLength(before + 1)
      expect(after.at(-1)!.data).toEqual({ policy: 'ask' })
      expect(seams.policyRestored.has('sidekick-policy-allowed')).toBe(true)
      expect(seams.approvalUnavailable.has(leadId)).toBe(false)

      // A second call is idempotent: the policy is restored once per Session.
      await seams.restoreApprovalPolicy(sidekick, leadId)
      expect(policyEventsOf(sidekick)).toHaveLength(before + 1)
    } finally {
      await harness.dispose()
    }
  })
})
