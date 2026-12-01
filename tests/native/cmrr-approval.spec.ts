/**
 * CMRR APR-01 informed-approval projection (E2).
 *
 * The real Host holds a native Sidekick approval and publishes it. The card's
 * operation facts and the asker's own justification must stay separate fields,
 * and the occurrence keeps its single-settlement contract.
 *
 * @module tests/native/cmrr-approval
 */

import { describe, expect, it } from 'vitest'
import { ask, escalationProbeTool, mountFusionHarness, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Program that asks for a one-shot escalation through the native chain. */
const PROBE_PROGRAM = [
  "try { const value = await tools.fixture_escalation_probe({ justification: 'MODEL-JUSTIFICATION-MARKER' })",
  'return { value } } catch (error) { return { error: String(error && error.message) } }',
].join('\n')

describe('CMRR APR-01 — the held approval separates operation facts from the asker reason (E2)', () => {
  it('publishes verifiable operation facts and keeps the model text apart', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the probe' })",
          description: 'delegate',
        }),
        toolCallResponse('call-probe', 'run_code', { code: PROBE_PROGRAM, description: 'escalate once' }),
        textResponse('sidekick handled the decision'),
        textResponse('lead settled'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-apr01')
      ask(lead, 'delegate the probe')
      await until(() => harness.service.pendingApprovals('lead-apr01').length === 1, 'held approval')
      const view = harness.service.controlView('lead-apr01')
      expect(view).not.toBeNull()
      const approval = view!.approvals[0]!
      // Real operation facts: which tool, and with which arguments.
      expect(approval.operationSummary).toContain('Tool: fixture_escalation_probe')
      expect(approval.operationSummary).toContain('Arguments:')
      // The asker's justification is a separate field, never an operation fact.
      expect(approval.operationSummary).not.toContain('MODEL-JUSTIFICATION-MARKER')
      expect(approval.summary).toBeTruthy()
      // The occurrence is actionable exactly once.
      const decided = harness.service.decideApproval('lead-apr01', approval.approvalId, approval.observationToken!, 'deny')
      expect(decided).toBe(true)
      expect(harness.service.decideApproval('lead-apr01', approval.approvalId, approval.observationToken!, 'allow-once')).toBe(false)
      expect(effects.executed).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})
