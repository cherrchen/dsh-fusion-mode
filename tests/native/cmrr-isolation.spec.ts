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

import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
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
