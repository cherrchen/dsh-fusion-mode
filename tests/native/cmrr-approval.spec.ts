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

  it('holds a real ask deny-only when the complete operation cannot be displayed', async () => {
    const effects: ProbeEffects = { executed: 0 }
    // A generic tool carries no known operation schema; the long `payload`
    // argument cannot be rendered byte-exact, so this occurrence may only be
    // denied or stopped. The probe is still a real held ask on the native chain.
    const LONG_PROGRAM = [
      "try { const value = await tools.fixture_escalation_probe({ justification: 'MODEL-JUSTIFICATION-MARKER', payload: 'PAYLOAD-' + 'x'.repeat(1200) })",
      'return { value } } catch (error) { return { error: String(error && error.message) } }',
    ].join('\n')
    const probe = escalationProbeTool(effects)
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the long probe' })",
          description: 'delegate',
        }),
        toolCallResponse('call-probe', 'run_code', { code: LONG_PROGRAM, description: 'escalate once' }),
        textResponse('sidekick handled the decision'),
        textResponse('lead settled'),
      ],
      fixtureTools: [{
        ...probe,
        parameters: { justification: { type: 'string', required: true }, payload: { type: 'string' } },
      }],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-apr01-incomplete')
      ask(lead, 'delegate the long probe')
      await until(() => harness.service.pendingApprovals('lead-apr01-incomplete').length === 1, 'held approval')
      const view = harness.service.controlView('lead-apr01-incomplete')
      const approval = view!.approvals[0]!
      // The occurrence is decidable but its operation is not shown in full.
      expect(approval.decidable).toBe(true)
      expect(approval.operationComplete).toBe(false)
      expect(approval.operationSummary).toContain('Tool: fixture_escalation_probe')
      const projection = harness.service.projectionOf('lead-apr01-incomplete')
      expect(projection).not.toBeNull()
      expect(projection!.legalActions).toContain('deny')
      expect(projection!.legalActions).not.toContain('approve')
      // Neither the trusted command nor the programmatic path may allow it.
      const refused = await harness.service.runControlCommand(
        lead,
        { action: 'approve', args: [approval.approvalId, approval.observationToken!] },
        'cmd-approve-incomplete',
      )
      expect(refused.ok).toBe(false)
      expect(harness.service.decideApproval('lead-apr01-incomplete', approval.approvalId, approval.observationToken!, 'allow-once')).toBe(false)
      // Deny remains legal and settles the same occurrence exactly once.
      const denied = await harness.service.runControlCommand(
        lead,
        { action: 'deny', args: [approval.approvalId, approval.observationToken!] },
        'cmd-deny-incomplete',
      )
      expect(denied.ok).toBe(true)
      expect(effects.executed).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})
