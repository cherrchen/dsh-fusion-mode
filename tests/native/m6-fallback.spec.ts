/**
 * Deterministic runtime fallback under the real native harness (E2).
 *
 * The loop, tool pipeline, PTC executor, subagents and the plugin's durable
 * domain are the production ones; only the provider is scripted. Both tests
 * assert that the runtime observes objective events and never creates a model
 * request of its own.
 *
 * @module tests/native/m6-fallback
 */

import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { assembledText, ask, holdingProbeTool, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** A fixture tool that always fails with the same stable error. */
function failingProbeTool(record: { calls: number }): ReturnType<typeof defineTool> {
  return defineTool({
    name: 'failing_probe',
    description: 'Always fails with a stable error; used to prove equivalent-failure detection.',
    parameters: { value: { type: 'number', required: true, description: 'Probe value.' } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute() {
      record.calls += 1
      return Promise.reject(new Error('probe exploded: exit status 1 at /var/tmp/probe/out.js'))
    },
  })
}

/** One Sidekick program that catches the fixture failure and reports the message. */
const CAUGHT_FAILURE = [
  'let caught = "none"',
  'try { await tools.failing_probe({ value: 7 }) } catch (error) { caught = String(error && error.message) }',
  'return { caught }',
].join('\n')

describe('M6-F runtime fallback (E2)', () => {
  it('does not wake the Lead or forge a Global Stop after native local cancellation', async () => {
    const hold = holdingProbeTool('fixture_hold')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', { code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'hold the Sidekick' })", description: 'delegate' }),
        toolCallResponse('call-hold', 'run_code', { code: "return await tools.fixture_hold({})", description: 'hold until native cancel' }),
        textResponse('this response must never be requested'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      fixtureTools: [hold.tool],
    })
    try {
      const lead = await harness.createLead('lead-native-local-cancel')
      ask(lead, 'delegate then hold the Sidekick')
      await until(() => harness.adapter.requests.some(request => request.sessionId !== 'lead-native-local-cancel'), 'Sidekick request')
      await hold.started
      const child = harness.service.snapshot('lead-native-local-cancel')!.bindings.find(binding => binding.role === 'sidekick')!
      harness.ctx.get('agents')!.get(child.nativeSessionId)!.cancel({ kind: 'user' }, { keepInbox: true })
      await until(() => harness.service.snapshot('lead-native-local-cancel')!.batches[0]?.status === 'awaiting-decision', 'native cancellation settled')
      expect(hold.wasAborted()).toBe(true)
      expect(harness.service.snapshot('lead-native-local-cancel')!.collaboration?.stopRequested).toBe(false)
      expect(harness.service.snapshot('lead-native-local-cancel')!.handoffs.some(handoff => handoff.kind === 'forced')).toBe(false)
      expect(harness.adapter.requests.filter(request => request.sessionId === 'lead-native-local-cancel')).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })

  it('nudges the same Session once after repeated equivalent failures, without an extra request', async () => {
    const probe = { calls: 0 }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the probe' })",
          description: 'delegate the probe batch',
        }),
        toolCallResponse('call-probe-1', 'run_code', { code: CAUGHT_FAILURE, description: 'probe attempt one' }),
        toolCallResponse('call-probe-2', 'run_code', { code: CAUGHT_FAILURE, description: 'probe attempt two' }),
        toolCallResponse('call-probe-3', 'run_code', { code: CAUGHT_FAILURE, description: 'probe attempt three' }),
        toolCallResponse('call-complete', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'complete', message: 'probe finished' })",
          description: 'complete the probe batch',
        }),
        textResponse('lead finished'),
      ],
      fixtureTools: [failingProbeTool(probe)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      fallback: { equivalentFailureThreshold: 3, observationWindow: 8, nudgeEnabled: true },
    })
    try {
      const lead = await harness.createLead('lead-fallback-nudge')
      ask(lead, 'run the failing probe until it stops being useful')
      await until(() => harness.adapter.requests.length >= 6, 'the scripted conversation to finish', 60_000)
      expect(probe.calls).toBe(3)
      const texts = harness.adapter.requests.map(request => assembledText(request))
      const nudged = texts.filter(text => text.includes('equivalent error repeatedly'))
      expect(nudged).toHaveLength(1)
      // The nudge rides an existing request; it never adds one.
      expect(harness.adapter.requests).toHaveLength(6)
      // The runtime intervention is durable and objective.
      const interventions = harness.service.snapshot('lead-fallback-nudge')!.interventions
      expect(interventions.some(entry => entry.action === 'nudge' && entry.fault === 'equivalent-failure')).toBe(true)
      // The work still completed through the normal model-autonomous handoff.
      const snapshot = harness.service.snapshot('lead-fallback-nudge')!
      expect(snapshot.acceptances).toHaveLength(0)
      expect(snapshot.handoffs.every(entry => entry.kind !== 'forced')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('wakes the Lead once with objective facts after an unexplained abnormal end', async () => {
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the batch' })",
          description: 'delegate the batch',
        }),
        textResponse('SIDEKICK-CLOSING-OUTPUT I could not continue'),
        textResponse('lead handled the fallback'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-fallback-forced')
      ask(lead, 'delegate then handle an abnormal end')
      await until(() => harness.adapter.requests.filter(request => String(request.sessionId) === 'lead-fallback-forced').length >= 2, 'the Lead wake-up after the fallback', 60_000)
      const leadTexts = harness.adapter.requests.filter(request => String(request.sessionId) === 'lead-fallback-forced').map(request => assembledText(request))
      const forcedReport = leadTexts.find(text => text.includes('runtime fallback report'))
      expect(forcedReport).toBeDefined()
      expect(forcedReport).toContain('trigger: abnormal-end')
      expect(forcedReport).toContain('not a completion and not an acceptance')
      // Only objective facts and retrieval entries cross the boundary: the
      // Sidekick's closing text is never forwarded as if it were a report.
      expect(forcedReport).not.toContain('SIDEKICK-CLOSING-OUTPUT')
      const snapshot = harness.service.snapshot('lead-fallback-forced')!
      expect(snapshot.handoffs.some(entry => entry.kind === 'forced')).toBe(true)
      expect(snapshot.acceptances).toHaveLength(0)
      expect(snapshot.interventions.some(entry => entry.action === 'forced-handoff' && entry.state === 'applied')).toBe(true)
      // The forced report is not a continuation and never becomes acceptance.
      expect(snapshot.continuations).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })
})

describe('M7-PF13 a pending nudge never crosses a control generation (E2)', () => {
  it('drops the nudge of a withdrawn activation before the resumed request', async () => {
    const probe = { calls: 0 }
    const batchIdOf = (request: unknown): string => {
      const text = assembledText(request as never)
      const matches = [...text.matchAll(/Batch: (\S+)/g)]
      const last = matches.at(-1)
      if (last === undefined) throw new Error('the delivery carried no batch id')
      return last[1]!
    }
    const leadDelegate = toolCallResponse('call-delegate', 'run_code', {
      code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the failing probe until the nudge is pending' })",
      description: 'delegate the probe batch',
    })
    // Three equivalent failures schedule one nudge, then the escalation ends
    // the Sidekick turn before any later request could consume it.
    const childEscalate = toolCallResponse('call-escalate', 'run_code', {
      code: [
        'for (let index = 0; index < 3; index += 1) { try { await tools.failing_probe({ value: 7 }) } catch (error) { void error } }',
        "return await tools.collab_handoff({ kind: 'escalate', message: 'need direction after the repeated failure' })",
      ].join('\n'),
      description: 'fail three times then escalate',
    })
    const leadWaits = textResponse('lead waits for the user')
    const leadReturn = (request: never): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request)
      return toolCallResponse('call-return', 'run_code', {
        code: "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'continue after the pause' })",
        description: 'return to the same batch',
      })
    }
    const childComplete = toolCallResponse('call-complete', 'run_code', {
      code: "return await tools.collab_handoff({ kind: 'complete', message: 'resumed work finished' })",
      description: 'complete the resumed batch',
    })
    const harness = await mountFusionHarness({
      script: [leadDelegate, childEscalate, leadWaits, leadReturn as never, childComplete, textResponse('lead reviews')],
      fixtureTools: [failingProbeTool(probe)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      fallback: { equivalentFailureThreshold: 3, observationWindow: 8, nudgeEnabled: true },
    })
    try {
      const lead = await harness.createLead('lead-fallback-nudge-generation')
      ask(lead, 'run the failing probe and escalate')
      await until(() => harness.service.snapshot('lead-fallback-nudge-generation')?.handoffs.some(handoff => handoff.kind === 'escalate' && handoff.phase === 'delivered'), 'escalation delivered', 60_000)
      const snapshot = harness.service.snapshot('lead-fallback-nudge-generation')!
      const sidekickSessionId = String(snapshot.activations[0]!.nativeSessionId)
      expect(probe.calls).toBe(3)
      // The nudge was really produced for the withdrawn generation.
      expect(snapshot.interventions.some(entry => entry.action === 'nudge' && entry.fault === 'equivalent-failure')).toBe(true)
      // The ended activation cannot deliver it: its disposal drops the pending
      // text instead of keeping it for whatever runs next in this Session.
      expect(harness.service.pendingNudge(sidekickSessionId)).toBeNull()
      // Pause withdraws the generation the nudge describes; Resume starts a new
      // activation of the SAME native Session.
      const paused = harness.service.pause('lead-fallback-nudge-generation', 'pause before the nudge is consumed')
      expect(paused.persisted).toBe(true)
      expect(harness.service.pendingNudge(sidekickSessionId)).toBeNull()
      await until(() => harness.service.snapshot('lead-fallback-nudge-generation')?.collaboration?.convergence === 'settled', 'native pause convergence', 30_000)
      const resumed = harness.service.resume('lead-fallback-nudge-generation', 'resume for the same batch')
      expect(resumed.resumed).toBe(true)
      await until(() => harness.service.snapshot('lead-fallback-nudge-generation')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'resumed completion', 60_000)
      const childRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(childRequests.length).toBeGreaterThanOrEqual(2)
      // The stale observation never reaches the new generation.
      for (const request of childRequests.slice(1)) {
        expect(assembledText(request)).not.toContain('equivalent error repeatedly')
      }
      const activations = harness.service.snapshot('lead-fallback-nudge-generation')!.activations
      expect(String(activations[1]!.nativeSessionId)).toBe(sidekickSessionId)
      expect(String(activations[1]!.activationId)).not.toBe(String(activations[0]!.activationId))
    } finally {
      await harness.dispose()
    }
  })
})
