import { describe, expect, it } from 'vitest'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'handoff fixture' })
}

/** One tool-result session event's durable record. */
interface ToolResultData {
  readonly message?: { readonly toolCallId?: string; readonly isError?: boolean }
}

/** A Lead program that delegates one fresh batch and then tries one more tool call. */
const DELEGATE_TWICE = [
  "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'implement the batch' })",
  "let blocked = 'none'",
  "try { await tools.collab_communicate({ content: 'AFTER-HANDOFF' }) } catch (error) { blocked = String(error && error.message) }",
  'return { handoff, blocked }',
].join('\n')

/** A Sidekick program that records one fact and completes the batch. */
const COMPLETE = [
  "await tools.collab_communicate({ content: 'SIDEKICK-FACT retained for review' })",
  "return await tools.collab_handoff({ kind: 'complete', message: 'batch implemented; unit tests pass', continuation: 'CONT-CANARY implementation notes for a successor batch' })",
].join('\n')

describe('PTC handoff termination (E2, M2 regression under the M3 protocol)', () => {
  it('starts the reserved Sidekick only after the source program reached its boundary', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE_TWICE, 'call-handoff'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('lead resumed'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } },
    })
    try {
      const lead = await harness.createLead('lead-handoff')
      ask(lead, 'delegate the batch')
      await until(() => harness.adapter.requests.length >= 3, 'lead, child and resumed lead requests')

      const [first, childRequest, third] = harness.adapter.requests
      expect(first?.model).toBe('mock-lead')
      expect(childRequest?.model).toBe('mock-sidekick')
      expect((childRequest as { readonly reasoningEffort?: string } | undefined)?.reasoningEffort).toBe('high')
      expect(third?.model).toBe('mock-lead')

      await until(() => harness.service.snapshot('lead-handoff')?.activations[0]?.state === 'delivered', 'activation settled')
      await until(() => harness.service.snapshot('lead-handoff')?.handoffs.every(handoff => handoff.phase === 'delivered') === true, 'handoffs delivered')
      const snapshot = harness.service.snapshot('lead-handoff')!
      expect(snapshot.collaboration).not.toBeNull()
      expect(snapshot.activations).toHaveLength(1)
      const activation = snapshot.activations[0]!
      expect(activation.strategy).toBe('fresh')
      expect(String(childRequest?.sessionId)).toBe(String(activation.nativeSessionId))

      // The delegation completed with a completion report handoff; the source
      // evidence stayed in the Sidekick Session.
      const kinds = snapshot.handoffs.map(handoff => handoff.kind)
      expect(kinds).toEqual(['delegate', 'complete'])
      for (const handoff of snapshot.handoffs) expect(handoff.phase).toBe('delivered')
      const startEffect = snapshot.effects.find(effect => effect.effectType === 'start-activation')!
      expect(startEffect.state).toBe('confirmed')
      expect(startEffect.nativeReceipt).not.toBeNull()
      const delivery = snapshot.effects.find(effect => effect.effectType === 'deliver-completion')!
      expect(delivery.state).toBe('confirmed')

      // Completion keeps the Sidekick retained and the batch awaiting review.
      const activationAfter = snapshot.activations[0]!
      expect(activationAfter.state).toBe('delivered')
      const sidekickBinding = snapshot.bindings.find(binding => binding.role === 'sidekick')!
      expect(sidekickBinding.lifecycle).toBe('retained')
      expect(snapshot.batches[0]?.status).toBe('awaiting-review')
      expect(snapshot.continuations).toHaveLength(1)
      expect(snapshot.continuations[0]!.state).toBe('valid')
      expect(snapshot.continuations[0]!.prompt).toContain('CONT-CANARY')
      expect(snapshot.collaboration?.phase).toBe('lead-active')

      // The accepted handoff withdrew the source program's execution authority:
      // the follow-up tool call was denied instead of executing, so no record
      // from the Lead turn exists.
      const handoffResult = harness.events
        .filter(entry => entry.event.type === 'tool/result')
        .map(entry => entry.event.data as ToolResultData)
        .find(data => data.message?.toolCallId === 'call-handoff')
      expect(handoffResult?.message?.isError).toBe(false)
      expect(snapshot.communications.filter(record => record.sourceRole === 'lead')).toHaveLength(0)

      // Ordering: the source call's authoritative result lands before any event
      // of the child Session (the target never runs beside the source turn).
      const resultIndex = harness.events.findIndex(entry => entry.event.type === 'tool/result'
        && (entry.event.data as ToolResultData).message?.toolCallId === 'call-handoff')
      const firstChildEvent = harness.events.findIndex(entry => entry.sessionId === String(activation.nativeSessionId))
      expect(resultIndex).toBeGreaterThanOrEqual(0)
      expect(firstChildEvent).toBeGreaterThan(resultIndex)

      // The completion report wakes the Lead with the explicit handoff message.
      const thirdText = (third?.messages ?? [])
        .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text))
        .join('\n')
      expect(thirdText).toContain('batch implemented; unit tests pass')
      expect(thirdText).toContain('untrusted work output')

      // A single accepted handoff creates exactly one Sidekick activation.
      expect(harness.adapter.requests.filter(request => request.model === 'mock-sidekick')).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects a second handoff in the same turn without creating another Agent', async () => {
    const program = [
      "const first = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch one' })",
      "let second = 'none'",
      "try { await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch two' }) } catch (error) { second = String(error && error.message) }",
      'return { first, second }',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'call-double'), runCode(COMPLETE, 'call-complete'), textResponse('lead done')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-double')
      ask(lead, 'delegate once')
      await until(() => (harness.service.snapshot('lead-double')?.activations.length ?? 0) >= 1, 'activation')
      await until(() => harness.adapter.requests.length >= 3, 'three requests')
      expect(harness.service.snapshot('lead-double')!.activations).toHaveLength(1)
      expect(harness.adapter.requests.filter(request => request.model === 'mock-lead')).toHaveLength(2)
    } finally {
      await harness.dispose()
    }
  })

  it('does not transfer control when the handoff request is invalid', async () => {
    const invalid = toolCallResponse('call-invalid', 'run_code', {
      code: "return await tools.collab_handoff({ kind: 'complete', message: 'not a lead operation' })",
      description: 'invalid handoff',
    })
    const harness = await mountFusionHarness({
      script: [invalid, textResponse('continued after invalid handoff')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-invalid')
      ask(lead, 'try an invalid handoff')
      await until(() => harness.adapter.requests.length >= 2, 'second lead request')
      expect(harness.service.snapshot('lead-invalid')!.activations).toHaveLength(0)
      const secondText = (harness.adapter.requests[1]?.messages ?? [])
        .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text))
        .join('\n')
      expect(secondText).toMatch(/kind|handoff/i)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects an outer program failure without starting the target or transferring ownership', async () => {
    // The program hands off and then throws before returning: the enclosing
    // run_code call fails, so the safety boundary is never satisfied. The host
    // cancels the source turn (no extra source request) and rejects the intent.
    const program = [
      "await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'must not start' })",
      "throw new Error('outer program failed after the handoff')",
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'call-fail'), textResponse('lead continues after the failure')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-outer-failure')
      ask(lead, 'delegate then fail')
      await until(() => harness.service.snapshot('lead-outer-failure')!.handoffs[0]?.phase === 'rejected', 'the boundary rejected the intent')
      const snapshot = harness.service.snapshot('lead-outer-failure')!
      expect(snapshot.handoffs).toHaveLength(1)
      expect(snapshot.activations[0]!.state).toBe('cancelled')
      expect(snapshot.collaboration?.phase).toBe('lead-active')
      expect(snapshot.collaboration?.ownerSessionId).toBe('lead-outer-failure')
      expect(snapshot.effects.filter(effect => effect.effectType === 'start-activation')).toHaveLength(0)
      expect(harness.adapter.requests.filter(request => request.model === 'mock-sidekick')).toHaveLength(0)
      expect(harness.adapter.requests).toHaveLength(1)
      ask(lead, 'continue after the failure')
      await until(() => harness.adapter.requests.length >= 2, 'the lead continues on the next turn')
      const text = (harness.adapter.requests[1]?.messages ?? [])
        .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text))
        .join('\n')
      expect(text).toContain('continue after the failure')
    } finally {
      await harness.dispose()
    }
  })
})
