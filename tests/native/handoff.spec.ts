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

describe('PTC handoff termination (E2, M2)', () => {
  it('starts the reserved Sidekick only after the source program reached its boundary', async () => {
    const program = [
      "const handoff = await tools.collab_handoff({ kind: 'delegate', message: 'implement the batch', continuation: 'CONT-CANARY exact interface notes' })",
      "let blocked = 'none'",
      "try { await tools.collab_communicate({ content: 'AFTER-HANDOFF' }) } catch (error) { blocked = String(error && error.message) }",
      'return { handoff, blocked }',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'call-handoff'), textResponse('sidekick finished the batch'), textResponse('lead resumed')],
      sidekickPreset: null,
      sidekickRoute: { provider: 'mock', model: 'mock-sidekick' },
    })
    try {
      const lead = await harness.createLead('lead-handoff')
      ask(lead, 'delegate the batch')
      await until(() => harness.adapter.requests.length >= 3, 'lead, child and resumed lead requests')

      const [first, childRequest, third] = harness.adapter.requests
      expect(first?.model).toBe('mock-lead')
      expect(childRequest?.model).toBe('mock-sidekick')
      expect(third?.model).toBe('mock-lead')

      const snapshot = harness.service.snapshot('lead-handoff')!
      expect(snapshot.collaboration).not.toBeNull()
      expect(snapshot.activations).toHaveLength(1)
      const activation = snapshot.activations[0]!
      expect(activation.strategy).toBe('continue')
      // The continuation is a durable candidate that became valid at commit.
      expect(snapshot.continuations).toHaveLength(1)
      const continuation = snapshot.continuations[0]!
      expect(continuation.prompt).toContain('CONT-CANARY')
      expect(activation.continuationId).toBe(continuation.continuationId)
      expect(continuation.state).toBe('valid')
      expect(String(childRequest?.sessionId)).toBe(String(activation.nativeSessionId))

      // Prebinding: the child's first assembled request carries the activation
      // section registered through its own context before its first request.
      const childSystem = (childRequest?.messages[0]?.content ?? [])
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n')
      expect(childSystem).toContain('# Activation material (reference data)')
      expect(childSystem).toContain('CONT-CANARY exact interface notes')

      // The handoff intent committed at the authoritative boundary and the
      // start effect was confirmed with the native receipt.
      const handoffRecord = snapshot.handoffs[0]!
      expect(handoffRecord.kind).toBe('delegate')
      expect(handoffRecord.phase).toBe('delivered')
      expect(handoffRecord.epoch).toBeGreaterThan(1)
      const startEffect = snapshot.effects.find(effect => effect.effectType === 'start-activation')!
      expect(startEffect.state).toBe('confirmed')
      expect(startEffect.nativeReceipt).not.toBeNull()
      const sidekickBinding = snapshot.bindings.find(binding => binding.role === 'sidekick')!
      expect(sidekickBinding.lifecycle).toBe('live')

      // The accepted handoff withdrew the source program's execution authority:
      // the follow-up tool call was denied instead of executing.
      const childId = String(activation.nativeSessionId)
      const childCommunications = snapshot.communications.filter(record => String(record.sourceSessionId) === childId)
      expect(childCommunications).toHaveLength(0)
      const handoffResult = harness.events
        .filter(entry => entry.event.type === 'tool/result')
        .map(entry => entry.event.data as ToolResultData)
        .find(data => data.message?.toolCallId === 'call-handoff')
      expect(handoffResult?.message?.isError).toBe(false)

      // Ordering: the source call's authoritative result lands before any event
      // of the child Session (the target never runs beside the source turn).
      const resultIndex = harness.events.findIndex(entry => entry.event.type === 'tool/result'
        && (entry.event.data as ToolResultData).message?.toolCallId === 'call-handoff')
      const firstChildEvent = harness.events.findIndex(entry => entry.sessionId === childId)
      expect(resultIndex).toBeGreaterThanOrEqual(0)
      expect(firstChildEvent).toBeGreaterThan(resultIndex)

      // The completion report wakes the Lead with the child's closing text, and
      // the delivery is journaled with a native receipt.
      const thirdText = (third?.messages ?? [])
        .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text))
        .join('\n')
      expect(thirdText).toContain('sidekick finished the batch')
      const settled = harness.service.snapshot('lead-handoff')!
      const delivery = settled.effects.find(effect => effect.effectType === 'deliver-completion')!
      expect(delivery.state).toBe('confirmed')
      expect(settled.collaboration?.phase).toBe('lead-active')

      // No duplicate activation from the single accepted handoff.
      expect(harness.adapter.requests.filter(request => request.model === 'mock-sidekick')).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects a second handoff in the same turn without creating another Agent', async () => {
    const program = [
      "const first = await tools.collab_handoff({ kind: 'delegate', message: 'batch one' })",
      "let second = 'none'",
      "try { await tools.collab_handoff({ kind: 'delegate', message: 'batch two' }) } catch (error) { second = String(error && error.message) }",
      'return { first, second }',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'call-double'), textResponse('sidekick done'), textResponse('lead done')],
      sidekickPreset: null,
      sidekickRoute: { provider: 'mock', model: 'mock-sidekick' },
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
      expect(secondText).toContain('kind')
    } finally {
      await harness.dispose()
    }
  })

  it('rejects an outer program failure without starting the target or transferring ownership', async () => {
    // The program hands off and then throws before returning: the enclosing
    // run_code call fails, so the safety boundary is never satisfied. The host
    // cancels the source turn (no extra source request) and rejects the intent.
    const program = [
      "await tools.collab_handoff({ kind: 'delegate', message: 'must not start' })",
      "throw new Error('outer program failed after the handoff')",
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'call-fail'), textResponse('lead continues after the failure')],
      sidekickPreset: null,
      sidekickRoute: { provider: 'mock', model: 'mock-sidekick' },
    })
    try {
      const lead = await harness.createLead('lead-outer-failure')
      ask(lead, 'delegate then fail')
      await until(() => harness.service.snapshot('lead-outer-failure')!.handoffs[0]?.phase === 'rejected', 'the boundary rejected the intent')
      const snapshot = harness.service.snapshot('lead-outer-failure')!
      // The handoff was accepted, then rejected at the boundary: no target ran.
      expect(snapshot.handoffs).toHaveLength(1)
      expect(snapshot.handoffs[0]!.phase).toBe('rejected')
      expect(snapshot.activations[0]!.state).toBe('cancelled')
      expect(snapshot.collaboration?.phase).toBe('lead-active')
      expect(snapshot.collaboration?.ownerSessionId).toBe('lead-outer-failure')
      expect(snapshot.effects.filter(effect => effect.effectType === 'start-activation')).toHaveLength(0)
      expect(harness.adapter.requests.filter(request => request.model === 'mock-sidekick')).toHaveLength(0)
      // The failed turn produced no extra source request; a later user turn
      // continues normally on the restored Lead authority.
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
