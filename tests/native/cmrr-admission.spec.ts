/**
 * CMRR AUTH-02 execution admission (E2).
 *
 * A native Agent whose trusted header carries a Fusion preset but which never
 * received a durable role identity is not an ordinary unbound Session: the Host
 * cannot fence, revoke or recover a role it never recorded. The shared admission
 * predicate must therefore refuse it, while an ordinary Session keeps the native
 * path and runs the very same tool.
 *
 * @module tests/native/cmrr-admission
 */

import { describe, expect, it } from 'vitest'
import { ask, mountFusionHarness, nativeProbeTool, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** One tool-result event's durable record. */
interface ToolResultData {
  readonly message?: { readonly isError?: boolean; readonly content?: readonly { type: string; text?: string }[] }
}

/** Read the rendered text of the first tool result carrying a message. */
function firstResultText(harness: Awaited<ReturnType<typeof mountFusionHarness>>): string {
  const result = harness.events
    .filter(entry => entry.event.type === 'tool/result')
    .map(entry => entry.event.data as ToolResultData)
    .find(data => data.message !== undefined)
  return (result?.message?.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '').join('\n')
}

/** Whether the first tool result was an error. */
function firstResultIsError(harness: Awaited<ReturnType<typeof mountFusionHarness>>): boolean | undefined {
  const result = harness.events
    .filter(entry => entry.event.type === 'tool/result')
    .map(entry => entry.event.data as ToolResultData)
    .find(data => data.message !== undefined)
  return result?.message?.isError
}

describe('CMRR AUTH-02 — a Fusion role without a durable identity fails closed (E2)', () => {
  it('runs zero tools for a Fusion-preset Agent that never received a durable role binding', async () => {
    const record = { calls: [] as unknown[] }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-unbound', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'UNBOUND-FUSION' })",
          description: 'business tool from an unbound Fusion role',
        }),
        textResponse('the model saw the refusal'),
      ],
      fixtureTools: [nativeProbeTool(record)],
    })
    try {
      await harness.createLead('h6-root')
      const child = await harness.createFusionChild('h6-child', 'h6-root')
      ask(child, 'run the probe')
      await until(() => harness.adapter.requests.length >= 2, 'the model request after the refusal')
      // The refusal happens before the tool body: exactly zero executions.
      expect(record.calls).toHaveLength(0)
      expect(firstResultIsError(harness)).toBe(true)
      expect(firstResultText(harness)).toMatch(/no durable role binding/)
    } finally {
      await harness.dispose()
    }
  })

  it('still refuses an internal Sidekick preset without a durable activation binding', async () => {
    const record = { calls: [] as unknown[] }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-impostor', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'IMPOSTOR' })",
          description: 'business tool from an unbound Sidekick',
        }),
        textResponse('the model saw the refusal'),
      ],
      fixtureTools: [nativeProbeTool(record)],
    })
    try {
      const impostor = await harness.createSidekickImpostor('h6-impostor')
      ask(impostor, 'run the probe')
      await until(() => impostor.status === 'idle', 'the impostor turn settled')
      expect(record.calls).toHaveLength(0)
      // The refusal is decided before the tool pipeline runs: no dispatch and no
      // tool result ever reach the Session.
      expect(harness.eventsOf('h6-impostor').some(event => event.type === 'tool/ptc-dispatch-start')).toBe(false)
      expect(harness.eventsOf('h6-impostor').some(event => event.type === 'tool/result')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('leaves an ordinary non-Fusion Agent free to run the same tool', async () => {
    const record = { calls: [] as unknown[] }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-ordinary', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'ORDINARY' })",
          description: 'ordinary native program',
        }),
        textResponse('ordinary session finished'),
      ],
      fixtureTools: [nativeProbeTool(record)],
    })
    try {
      await harness.createLead('h6-root-ordinary')
      const ordinary = await harness.createOrdinary('h6-ordinary')
      ask(ordinary, 'run the probe')
      await until(() => record.calls.length === 1, 'the ordinary native tool executed')
      // The ordinary Session reached the very same tool body exactly once.
      expect(record.calls).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })
})
