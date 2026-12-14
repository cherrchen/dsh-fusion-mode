/**
 * M6 approval-policy source protection.
 *
 * The native policy write is observed at the Session seam: `setApprovalPolicy`
 * appends one durable `approval/policy` event, so a refused promotion must
 * perform zero appends and an accepted one exactly one `ask` append. Asserting
 * only the recorded reason text would let a guard removal that happens to end
 * in the fail-closed catch pass.
 *
 * @module tests/unit/m6-approval-policy
 */

import { describe, expect, it } from 'vitest'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** One recorded `Session.append` call. */
interface AppendedPolicy {
  readonly type: string
  readonly data: unknown
}

/** A Session double that records the durable policy write instead of performing it. */
function recordingSession(id: string, ownEvents: readonly { type: string; data: unknown }[]) {
  const appended: AppendedPolicy[] = []
  return {
    appended,
    agent: {
      session: {
        id,
        ownEvents: () => ownEvents,
        append: (type: string, data: unknown) => { appended.push({ type, data }) },
      },
    },
  }
}

describe('M6 approval-policy source protection', () => {
  it('refuses to promote a policy that is not the latest delegation-seeded never override', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const service = harness.service as unknown as {
        restoreApprovalPolicy(agent: unknown, leadSessionId: string): Promise<void>
        approvalUnavailable: Map<string, string>
      }
      for (const [index, data] of [
        { policy: 'never', source: 'user' },
        { policy: 'never' },
        { policy: 'ask', source: 'user' },
      ].entries()) {
        const fake = recordingSession('sidekick-policy-negative-' + String(index), [{ type: 'approval/policy', data }])
        await service.restoreApprovalPolicy(fake.agent, 'lead-policy-negative')
        // No native approval policy is promoted by a refusal.
        expect(fake.appended).toEqual([])
        expect(service.approvalUnavailable.get('lead-policy-negative')).toContain('not a provable delegation-seeded never override')
      }
    } finally {
      await harness.dispose()
    }
  })

  it('promotes the provable delegation-seeded override exactly once with the ask policy', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const service = harness.service as unknown as {
        restoreApprovalPolicy(agent: unknown, leadSessionId: string): Promise<void>
        approvalUnavailable: Map<string, string>
      }
      const fake = recordingSession('sidekick-policy-positive', [
        { type: 'approval/policy', data: { policy: 'never', source: 'delegation' } },
      ])
      await service.restoreApprovalPolicy(fake.agent, 'lead-policy-positive')
      expect(fake.appended).toEqual([{ type: 'approval/policy', data: { policy: 'ask' } }])
      expect(service.approvalUnavailable.has('lead-policy-positive')).toBe(false)
      // The restoration is once per Session, never a repeated write.
      await service.restoreApprovalPolicy(fake.agent, 'lead-policy-positive')
      expect(fake.appended).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })
})
