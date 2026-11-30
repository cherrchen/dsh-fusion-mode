/**
 * M7 Foundation prerequisite fixes (PF-09…13) under the real native testkit.
 *
 * The unit tier proves the durable rules; this tier proves the Host wiring with
 * real native Sessions, real Agents and the real approval waterfall. The two
 * approval occurrences below are produced by one Sidekick Session that asks
 * twice, which is exactly the situation the M6 identity scheme collapsed.
 *
 * @module tests/native/m7-pf
 */

import { describe, expect, it } from 'vitest'
import { mountFusionHarness, escalationProbeTool, holdingProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'PF fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the approval probes' })"

/** Program that asks for the same fixture operation twice in one turn. */
function twoProbeProgram(): string {
  return [
    'const first = await tools.fixture_escalation_probe({ justification: \'first harmless read\' })',
    'const second = await tools.fixture_escalation_probe({ justification: \'second harmless read\' })',
    'return { first, second }',
  ].join('\n')
}

describe('M7-PF09/PF10 approval occurrence identity (E2)', () => {
  it('holds two real occurrences of the same Sidekick Session independently', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(twoProbeProgram(), 'call-two-probes'),
        textResponse('sidekick handled both approvals'),
        textResponse('lead resumed'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-pf-occurrence')
      ask(lead, 'delegate the two approval probes')
      await until(() => harness.service.pendingApprovals('lead-pf-occurrence').length === 1, 'first held approval', 30_000)
      const [first] = harness.service.pendingApprovals('lead-pf-occurrence')
      expect(first).toBeDefined()
      expect(first!.nativeRequestId.length).toBeGreaterThan(0)
      expect(first!.requestSeq).not.toBeNull()
      // The durable queue is the same occurrence before any decision.
      const queueBefore = harness.service.controlView('lead-pf-occurrence')!.approvals
      expect(queueBefore.map(entry => entry.approvalId)).toEqual([first!.approvalId])

      expect(harness.service.decideApproval('lead-pf-occurrence', first!.approvalId, first!.observationToken, 'allow-once')).toBe(true)
      await until(() => harness.service.pendingApprovals('lead-pf-occurrence').length === 1, 'second held approval', 30_000)
      const [second] = harness.service.pendingApprovals('lead-pf-occurrence')
      // A second real request is a different native occurrence, never the first id.
      expect(second!.nativeRequestId).not.toBe(first!.nativeRequestId)
      expect(second!.approvalId).not.toBe(first!.approvalId)
      expect(second!.sessionId).toBe(first!.sessionId)
      // The first occurrence keeps its own terminal state.
      const firstRecord = harness.service.controlView('lead-pf-occurrence')!.approvals.find(entry => entry.approvalId === first!.approvalId)
      expect(firstRecord).toBeUndefined()

      expect(harness.service.decideApproval('lead-pf-occurrence', second!.approvalId, second!.observationToken, 'deny')).toBe(true)
      await until(() => effects.executed === 1, 'the allowed probe executed exactly once', 30_000)
      await until(() => harness.adapter.requests.length >= 3, 'the sidekick continued after the decisions', 30_000)
      expect(effects.executed).toBe(1)
      // Only the one-shot grant executed; the denied occurrence produced nothing.
      expect(harness.service.pendingApprovals('lead-pf-occurrence')).toHaveLength(0)
      expect(harness.service.controlView('lead-pf-occurrence')!.approvals).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })
})

describe('M7-PF11 repeated Pause does not fabricate convergence (E2)', () => {
  it('keeps the withdrawn generation converging across duplicate user actions', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        toolCallResponse('call-probe', 'run_code', { code: 'return 1', description: 'long probe' }),
        textResponse('sidekick finished'),
        textResponse('lead finished'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-pf-pause')
      ask(lead, 'delegate the pause probe')
      await until(() => harness.service.snapshot('lead-pf-pause')?.activations.some(activation => activation.state === 'started') === true, 'started sidekick', 30_000)
      const first = harness.service.pause('lead-pf-pause', 'user asked to pause', { commandId: 'cmd-pause-e2e-1', payloadHash: 'hash-1' })
      expect(first.persisted).toBe(true)
      const converging = harness.service.snapshot('lead-pf-pause')!.collaboration!.convergence
      expect(converging).toBe('cancel-requested')
      // A second Pause is a duplicate user action, not evidence of settlement.
      const second = harness.service.pause('lead-pf-pause', 'pause again', { commandId: 'cmd-pause-e2e-2', payloadHash: 'hash-2' })
      expect(second.alreadyPaused).toBe(true)
      expect(harness.service.snapshot('lead-pf-pause')!.collaboration!.convergence).toBe('cancel-requested')
      // Resume is refused while the cancellation has not been observed.
      const refused = harness.service.resume('lead-pf-pause', 'resume early', { commandId: 'cmd-resume-e2e-1', payloadHash: 'hash-3' })
      expect(refused.resumed).toBe(false)
      // The real native end is what settles it, and only then does the domain
      // become eligible for a new generation. (The positive Resume path is
      // covered by the E1 contract test; this tier only has to prove that a
      // duplicate Pause cannot manufacture the eligibility.)
      await until(() => harness.service.snapshot('lead-pf-pause')!.collaboration!.convergence === 'settled', 'real convergence', 30_000)
      expect(harness.service.snapshot('lead-pf-pause')!.collaboration!.pauseRequested).toBe(true)
      // The retained Sidekick Session is the same native Session, never a new one.
      const bindings = harness.service.snapshot('lead-pf-pause')!.bindings.filter(binding => binding.role === 'sidekick')
      expect(bindings).toHaveLength(1)
      expect(bindings[0]!.lifecycle).not.toBe('ended')
    } finally {
      await harness.dispose()
    }
  })
})

describe('M7-PF12 recovery confirmation contract (E2)', () => {
  it('requires the aggregate version the user observed and refuses a stale one', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('no work')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-pf-recover')
      ask(lead, 'open a task')
      const opened = harness.service.snapshot('lead-pf-recover')!
      expect(opened.collaboration).not.toBeNull()
      const authority = harness.service.controlView('lead-pf-recover')!
      // No case exists, so both forms fail; the point is that the command never
      // invents a version on the user's behalf.
      const missing = await harness.service.runControlCommand(lead, { action: 'recover', args: ['recovery-unknown'] }, 'cmd-recover-missing')
      expect(missing.ok).toBe(false)
      expect(missing.text).toMatch(/stateVersion/i)
      const stale = await harness.service.runControlCommand(lead, { action: 'recover', args: ['recovery-unknown', String(authority.stateVersion - 1)] }, 'cmd-recover-stale')
      expect(stale.ok).toBe(false)
      const current = await harness.service.runControlCommand(lead, { action: 'recover', args: ['recovery-unknown', String(authority.stateVersion)] }, 'cmd-recover-current')
      expect(current.ok).toBe(false)
      expect(current.text).toMatch(/does not belong/i)
    } finally {
      await harness.dispose()
    }
  })
})

describe('M7-PF11 Lead in-flight work is part of convergence (E2)', () => {
  it('never declares a Stop settled while the Lead turn can still produce effects', async () => {
    const holding = holdingProbeTool()
    const harness = await mountFusionHarness({
      script: [
        runCode('return await tools.fixture_hold({})', 'call-hold'),
        textResponse('lead finished'),
      ],
      fixtureTools: [holding.tool],
    })
    try {
      const lead = await harness.createLead('lead-pf-hold')
      ask(lead, 'hold the turn open')
      await holding.started
      expect(lead.status).toBe('running')
      const stopped = harness.service.stop('lead-pf-hold', 'stop while the Lead is running')
      expect(stopped.persisted).toBe(true)
      expect(stopped.alreadyStopped).toBe(false)
      // The Lead turn was running when the Stop withdrew the generation, so the
      // cancellation is not settled yet even with no live activation.
      expect(harness.service.snapshot('lead-pf-hold')!.collaboration!.convergence).toBe('cancel-requested')
      // A duplicate Stop must not manufacture settlement either.
      const again = harness.service.stop('lead-pf-hold', 'stop again')
      expect(again.alreadyStopped).toBe(true)
      expect(harness.service.snapshot('lead-pf-hold')!.collaboration!.convergence).toBe('cancel-requested')
      // The native cancellation aborts the holding tool; only then does the
      // observed Lead turn end settle the domain.
      await until(() => harness.service.snapshot('lead-pf-hold')!.collaboration!.convergence === 'settled', 'observed native Lead turn end', 30_000)
      expect(holding.wasAborted()).toBe(true)
      const collaboration = harness.service.snapshot('lead-pf-hold')!.collaboration!
      expect(collaboration.stopRequested).toBe(true)
      expect(collaboration.phase).toBe('stopped')
      // The permanent Stop latch is never cleared by a later Resume request.
      const resumed = harness.service.resume('lead-pf-hold', 'resume a stopped domain')
      expect(resumed.resumed).toBe(false)
      expect(resumed.stopped).toBe(true)
    } finally {
      holding.release()
      await harness.dispose()
    }
  })
})
