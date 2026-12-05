/**
 * M7 GAP-06 same-Session model routing under the real native testkit (E2).
 *
 * Every assertion reads the model of an assembled provider request, not a
 * configured field: the native Agent records the selection on the same Session
 * log, and the next model step is the boundary the product promises.
 *
 * @module tests/native/m7-routing
 */

import { describe, expect, it } from 'vitest'
import { assembledText, holdingProbeTool, mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one `run_code` call with the given program. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'routing fixture' })
}

/** Read the batch id a Fusion delivery carried. */
function batchIdOf(request: unknown): string {
  const text = assembledText(request as never)
  const matches = [...text.matchAll(/Batch: (\S+)/g)]
  const last = matches.at(-1)
  if (last === undefined) throw new Error('the delivery carried no batch id')
  return last[1]!
}

describe('M7-GAP06 same Native Session model routing (E2)', () => {
  it('uses a native Lead selection for the next request and derives the routing projection', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('first answer'), textResponse('second answer')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-route-idle')
      ask(lead, 'first task')
      await until(() => harness.adapter.requests.length >= 1 && lead.status === 'idle', 'first request settled', 20_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead')
      expect(harness.adapter.requests[0]!.reasoningEffort).toBe('medium')

      // ADR-0037: the native Session selection is the only Lead writer. Fusion
      // does not route this through `/fusion route lead`; the next model step is
      // the behavior oracle.
      lead.model.select({ provider: 'mock', model: 'mock-lead-b', reasoningEffort: 'high' as never })
      await until(() => harness.service.projectionOf('lead-route-idle')?.routing.lead?.model === 'mock-lead-b', 'derived Lead projection', 20_000)

      ask(lead, 'second task')
      await until(() => harness.adapter.requests.length >= 2, 'second request', 20_000)
      const second = harness.adapter.requests[1]!
      expect(second.model).toBe('mock-lead-b')
      expect(second.reasoningEffort).toBe('high')
      // The same Native Session kept its identity; no replacement Session.
      expect(String(second.sessionId)).toBe('lead-route-idle')
      expect(harness.service.projectionOf('lead-route-idle')!.routing.lead).toMatchObject({ model: 'mock-lead-b', reasoningEffort: 'high' })
    } finally {
      await harness.dispose()
    }
  })

  it('changes a live Sidekick route at the next step and keeps it across a same-batch resume', async () => {
    const holding = holdingProbeTool()
    const delegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the routing batch' })", 'call-delegate')
    const hold = runCode('return await tools.fixture_hold({})', 'call-hold')
    const escalate = runCode("return await tools.collab_handoff({ kind: 'escalate', message: 'need the next direction' })", 'call-escalate')
    const leadWaits = textResponse('lead waits')
    const leadReturn = ((request: never): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request)
      return runCode("return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'continue after the direction' })", 'call-return')
    }) as unknown as ScriptStep
    const complete = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'routing batch finished' })", 'call-complete')
    const harness = await mountFusionHarness({
      script: [delegate, hold, escalate, leadWaits, leadReturn, complete, textResponse('lead reviews')],
      fixtureTools: [holding.tool],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' } },
    })
    try {
      const lead = await harness.createLead('lead-route-sidekick')
      ask(lead, 'delegate the routing batch')
      await holding.started
      // The in-flight request already used the initial route.
      const inFlight = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(inFlight).toHaveLength(1)
      expect(inFlight[0]!.model).toBe('mock-sidekick')

      const mid = await harness.service.runControlCommand(lead, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-mid', 'high'] }, 'cmd-route-mid')
      expect(mid.ok).toBe(true)
      holding.release()
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length >= 2, 'the next Sidekick step', 30_000)
      const afterMid = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(afterMid[1]!.model).toBe('mock-sidekick-mid')
      expect(afterMid[1]!.reasoningEffort).toBe('high')

      await until(() => harness.service.snapshot('lead-route-sidekick')?.handoffs.some(handoff => handoff.kind === 'escalate' && handoff.phase === 'delivered'), 'escalation delivered', 30_000)
      await until(() => lead.status === 'idle', 'the Lead report turn settles', 30_000)
      const resumed = await harness.service.runControlCommand(lead, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-resume', 'low'] }, 'cmd-route-resume')
      expect(resumed.ok).toBe(true)
      ask(lead, 'continue the same batch')
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length >= 3, 'the resumed Sidekick step', 30_000)
      const afterResume = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(afterResume[2]!.model).toBe('mock-sidekick-resume')
      expect(afterResume[2]!.reasoningEffort).toBe('low')
      // Same Native Session, new Activation; the activation's durable snapshot
      // is audit evidence, while the executed request follows the latest route.
      const snapshot = harness.service.snapshot('lead-route-sidekick')!
      const activations = snapshot.activations
      expect(activations.length).toBeGreaterThanOrEqual(2)
      expect(String(activations.at(-1)!.nativeSessionId)).toBe(String(activations[0]!.nativeSessionId))
      expect(String(activations.at(-1)!.activationId)).not.toBe(String(activations[0]!.activationId))
      expect(harness.service.projectionOf('lead-route-sidekick')!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-resume', reasoningEffort: 'low' })
    } finally {
      holding.release()
      await harness.dispose()
    }
  })

  it('applies a preference set before the first Sidekick is created', async () => {
    const delegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'first sidekick route' })", 'call-delegate')
    const complete = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'done' })", 'call-complete')
    const harness = await mountFusionHarness({
      script: [delegate, complete, textResponse('lead done')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' } },
    })
    try {
      const lead = await harness.createLead('lead-route-first')
      const set = await harness.service.runControlCommand(lead, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-first', 'high'] }, 'cmd-route-first')
      expect(set.ok).toBe(true)
      ask(lead, 'delegate now')
      await until(() => harness.adapter.requests.some(request => String(request.model) === 'mock-sidekick-first'), 'the first Sidekick request', 30_000)
      const first = harness.adapter.requests.find(request => String(request.model) === 'mock-sidekick-first')!
      expect(first.reasoningEffort).toBe('high')
      expect(harness.service.snapshot('lead-route-first')!.activations[0]!.route).toMatchObject({ model: 'mock-sidekick-first', reasoningEffort: 'high' })
    } finally {
      await harness.dispose()
    }
  })
})
