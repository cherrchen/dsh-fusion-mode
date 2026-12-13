/**
 * CMRR ISO-01/02 Session isolation and data minimization (E2).
 *
 * The plugin subscribes to every native Session so it can observe the Sessions it
 * owns, but Fusion-derived content caches may only hold a real Fusion role.
 * Ordinary conversations must never enter them, and a refused direct Sidekick
 * input must leave no user text in a plugin log or in the bounded diagnostics.
 *
 * @module tests/native/cmrr-isolation
 */

import { describe, expect, it, vi } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** The user text a direct Sidekick interaction would smuggle in. */
const CANARY = 'ISO-02-SENSITIVE-MARKER user secret that must never be logged'

/** Read one plugin-private derived cache map for observation. */
function cacheOf(service: unknown, name: string): Map<string, unknown> {
  const descriptor = Object.getOwnPropertyDescriptor(service, name)
  if (descriptor === undefined || !(descriptor.value instanceof Map)) throw new Error('expected a derived cache named ' + name)
  return descriptor.value as Map<string, unknown>
}

/** Every model request text, for leak checks. */
function requestTexts(harness: FusionHarness): string[] {
  return harness.adapter.requests.map(request => (request as { readonly messages?: readonly { readonly content?: readonly { readonly type: string; readonly text?: string }[] }[] }).messages
    ?.flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? ''))
    .join('\n') ?? '')
}

describe('CMRR ISO-01 — ordinary Sessions never enter Fusion content caches (E2)', () => {
  it('keeps an ordinary conversation out of the turn and closing-text caches', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('ORDINARY-ASSISTANT-MARKER'), textResponse('lead turn')],
      sidekickPreset: null,
    })
    try {
      const ordinary = await harness.createOrdinary('iso-ordinary')
      ask(ordinary, 'ordinary conversation')
      await until(() => harness.adapter.requests.length === 1 && ordinary.status === 'idle', 'ordinary turn settled')
      expect(cacheOf(harness.service, 'turnSeqOf').has('iso-ordinary')).toBe(false)
      expect(cacheOf(harness.service, 'closingText').has('iso-ordinary')).toBe(false)

      // A real Fusion Lead is still tracked normally.
      const lead = await harness.createLead('iso-lead')
      ask(lead, 'fusion conversation')
      await until(() => harness.adapter.requests.length === 2 && lead.status === 'idle', 'lead turn settled')
      expect(cacheOf(harness.service, 'turnSeqOf').has('iso-lead')).toBe(true)
      // Closing text is consumed only for a Sidekick's resumed activation.
      expect(cacheOf(harness.service, 'closingText').has('iso-lead')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('releases the derived caches when the owning Agent is disposed', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead turn')], sidekickPreset: null })
    try {
      const handle = await harness.createLeadHandle('iso-disposed')
      ask(handle.agent, 'fusion conversation')
      await until(() => handle.agent.status === 'idle' && harness.adapter.requests.length === 1, 'lead turn settled')
      expect(cacheOf(harness.service, 'turnSeqOf').has('iso-disposed')).toBe(true)
      await handle.dispose()
      await until(() => !cacheOf(harness.service, 'turnSeqOf').has('iso-disposed'), 'derived cache released')
      expect(cacheOf(harness.service, 'closingText').has('iso-disposed')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })
})

describe('CMRR ISO-02 — refusing direct Sidekick input retains no user text (E2)', () => {
  it('refuses the input and keeps the marker out of diagnostics and model requests', async () => {
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the batch' })",
          description: 'delegate',
        }),
        textResponse('sidekick working'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('iso-lead-direct')
      ask(lead, 'delegate the batch')
      await until(() => harness.service.snapshot('iso-lead-direct')?.activations.some(activation => activation.state === 'started') === true, 'the Sidekick activation started')
      const sidekickSessionId = String(harness.service.snapshot('iso-lead-direct')!.activations.at(-1)!.nativeSessionId)
      const sidekick = harness.ctx.agents.get(sidekickSessionId as SessionId)
      expect(sidekick).toBeDefined()
      const requestsBefore = harness.adapter.requests.length

      sidekick!.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: CANARY }], source: { kind: 'user' } }), { surfaceOp: 'append' })

      await until(() => harness.service.diagnostics.some(line => line.includes('refused a direct user message')), 'the refusal was recorded')
      const diagnostics = harness.service.diagnostics.join('\n')
      expect(diagnostics).not.toContain('ISO-02-SENSITIVE-MARKER')
      expect(diagnostics).not.toContain('user secret')
      // No model request ever carried the refused text.
      expect(requestTexts(harness).some(text => text.includes('ISO-02-SENSITIVE-MARKER'))).toBe(false)
      // No new request was issued by the refusal itself.
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(harness.adapter.requests.length).toBe(requestsBefore)
    } finally {
      await harness.dispose()
    }
  })
})

/** A fixture tool whose body stays in flight until released and ignores cancellation. */
function gatedProbeTool(): { readonly tool: ToolDefinition; readonly started: Promise<void>; release(): void } {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const tool = defineTool({
    name: 'fixture_gated_probe',
    description: 'Stays in flight until the test releases it and ignores cancellation.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      started.resolve()
      await release.promise
      return 'released'
    },
  })
  return { tool, started: started.promise, release: () => { release.resolve() } }
}

describe('CMRR R05 — a failed durable retirement still fences the poisoned Sidekick (E2)', () => {
  it('keeps the exact Session out of every model request when refuseSidekickInput cannot write', async () => {
    const gate = gatedProbeTool()
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the batch' })",
          description: 'delegate',
        }),
        toolCallResponse('call-gated', 'run_code', { code: 'return await tools.fixture_gated_probe({})', description: 'gated program' }),
        textResponse('ordinary reply'),
        textResponse('second lead reply'),
      ],
      fixtureTools: [gate.tool],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    const coordinator = harness.service.coordinator
    if (coordinator === null) throw new Error('the production coordinator must be mounted')
    const originalRefusal = coordinator.refuseSidekickInput.bind(coordinator)
    let sidekickSessionId = ''
    const spy = vi.spyOn(coordinator, 'refuseSidekickInput').mockImplementation((leadSessionId, sessionId, reason) => {
      if (String(sessionId) === sidekickSessionId) throw new Error('injected retirement failure with private input: ' + CANARY)
      return originalRefusal(leadSessionId, sessionId, reason)
    })
    try {
      const lead = await harness.createLead('iso-lead-fence')
      ask(lead, 'delegate the batch')
      await gate.started
      sidekickSessionId = String(harness.service.snapshot('iso-lead-fence')!.activations.at(-1)!.nativeSessionId)
      const sidekick = harness.ctx.agents.get(sidekickSessionId as SessionId)
      expect(sidekick).toBeDefined()
      // The Sidekick's first (legitimate) request is in flight inside the gate;
      // every later request of this Session would be driven by the poisoned log.
      const requestsBefore = harness.adapter.requests.length

      sidekick!.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: CANARY }], source: { kind: 'user' } }), { surfaceOp: 'append' })

      await until(() => harness.service.diagnostics.some(line => line.includes('could not retire the Sidekick Session')), 'the retirement failure was noted')
      expect(harness.service.diagnostics.join('\n')).not.toContain(CANARY)
      // The retirement was attempted against the exact Session.
      expect(spy).toHaveBeenCalled()
      expect(spy.mock.calls.some(call => String(call[1]) === sidekickSessionId)).toBe(true)
      // The durable retirement never landed: the binding still describes the
      // pre-refusal state. The runtime fence, not the durable row, is what
      // keeps the poisoned history away from the model inside this process.
      expect(harness.service.snapshot('iso-lead-fence')!.bindings.find(binding => binding.role === 'sidekick')?.lifecycle).not.toBe('ended')
      // No model request ever carried the refused text, and the refusal itself
      // issued no request — the quarantined Session is rejected at pre-step.
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(harness.adapter.requests.length).toBe(requestsBefore)
      expect(requestTexts(harness).some(text => text.includes('ISO-02-SENSITIVE-MARKER'))).toBe(false)

      // An ordinary Session and a second Fusion Lead stay fully normal.
      const ordinary = await harness.createOrdinary('iso-fence-ordinary')
      ask(ordinary, 'ordinary conversation')
      await until(() => ordinary.status === 'idle' && harness.adapter.requests.length === requestsBefore + 1, 'ordinary turn settled')
      const second = await harness.createLead('iso-lead-normal')
      ask(second, 'second lead conversation')
      await until(() => second.status === 'idle' && harness.adapter.requests.length === requestsBefore + 2, 'second lead turn settled')
      expect(requestTexts(harness).some(text => text.includes('ISO-02-SENSITIVE-MARKER'))).toBe(false)
    } finally {
      spy.mockRestore()
      gate.release()
      await harness.dispose()
    }
  })
})
