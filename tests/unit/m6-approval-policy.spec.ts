import { describe, expect, it } from 'vitest'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

describe('M6 approval-policy source protection', () => {
  it('refuses to promote a policy that is not the latest delegation-seeded never override', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const service = harness.service as unknown as {
        restoreApprovalPolicy(agent: unknown, leadSessionId: string): Promise<void>
        approvalUnavailable: Map<string, string>
      }
      for (const data of [
        { policy: 'never', source: 'user' },
        { policy: 'never' },
        { policy: 'ask', source: 'user' },
      ]) {
        const fakeAgent = { session: { id: 'sidekick-policy-negative', ownEvents: () => [{ type: 'approval/policy', data }] } }
        await service.restoreApprovalPolicy(fakeAgent, 'lead-policy-negative')
      }
      expect(service.approvalUnavailable.get('lead-policy-negative')).toContain('not a provable delegation-seeded never override')
    } finally {
      await harness.dispose()
    }
  })
})
