/**
 * DEC-B3-19 role-scoped native subagent restriction (E2).
 *
 * The loop, tool registry, PTC executor and subagent runtime are the production
 * ones; only the provider is scripted. The tests prove the model capability
 * surface no longer offers the native delegation tools, that an attempted
 * program cannot execute one, and that the Host execution denial is role-scoped
 * while an ordinary Session keeps its native capability.
 *
 * @module tests/native/m8-b3-native-subagent-restriction
 */

import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { assembledText, ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Match one tool as a generated SDK map key (`subagent: ...` or `"subagent": ...`). */
const SDK_TOOL_KEY = new RegExp('^\\s*"?(?:subagent|subagent_fork|send_message|list_agents|interrupt_agent|wait_agent|workflow)"?\\s*[:<(]', 'mu')

/** Native delegation and control tool names of exact DSH rc.5. */
const NATIVE_DELEGATION_TOOLS = [
  'subagent',
  'subagent_fork',
  'send_message',
  'list_agents',
  'interrupt_agent',
  'wait_agent',
  'workflow',
] as const

/** One harmless fixture standing in for an exact rc.5 native delegation tool. */
function nativeDelegationFixture(name: string, record: { calls: string[] }): ToolDefinition {
  return defineTool({
    name,
    description: 'Scripted stand-in for the exact rc.5 native delegation tool of this name.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute() {
      record.calls.push(name)
      return Promise.resolve('native-delegation-executed')
    },
  })
}

/** Visible tool names of one Agent scope. */
function visibleToolNames(ctx: { tools: { definitions(scope?: Agent): readonly ToolDefinition[] } }, agent: Agent): string[] {
  return ctx.tools.definitions(agent).map(definition => definition.name)
}

/** Native tool-result data used by the assertions. */
interface ToolResultData {
  readonly message?: { readonly isError?: boolean; readonly content?: readonly { type: string; text?: string }[] }
}

describe('M8-B3 native subagent restriction (E2)', () => {
  it('removes the native delegation tools from both Fusion roles and keeps an ordinary Session native', async () => {
    const record = { calls: [] as string[] }
    const harness = await mountFusionHarness({
      script: [textResponse('ready')],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => nativeDelegationFixture(name, record)),
    })
    try {
      const lead = await harness.createLead('lead-native-restriction')
      expect(visibleToolNames(harness.ctx, lead)).not.toEqual(expect.arrayContaining([...NATIVE_DELEGATION_TOOLS]))

      ask(lead, 'report the current state')
      await until(() => harness.adapter.requests.length >= 1, 'the Lead request')
      const leadRequest = harness.adapter.requests[0]!
      expect((leadRequest.tools ?? []).map(tool => tool.name)).toEqual(['run_code'])
      const leadText = assembledText(leadRequest)
      expect(leadText).not.toMatch(SDK_TOOL_KEY)

      const impostor = await harness.createSidekickImpostor('sidekick-native-restriction')
      expect(visibleToolNames(harness.ctx, impostor)).not.toEqual(expect.arrayContaining([...NATIVE_DELEGATION_TOOLS]))

      const ordinary = await harness.createOrdinary('ordinary-native-restriction')
      expect(visibleToolNames(harness.ctx, ordinary)).toEqual(expect.arrayContaining([...NATIVE_DELEGATION_TOOLS]))
      ask(ordinary, 'report the current state')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'ordinary-native-restriction'), 'the ordinary request')
      const ordinaryRequest = harness.adapter.requests.find(request => String(request.sessionId) === 'ordinary-native-restriction')!
      // The testkit mounts PTC for every Agent, so the ordinary Session proves its
      // native capability through the generated program SDK instead of a direct list.
      expect(assembledText(ordinaryRequest)).toMatch(SDK_TOOL_KEY)

      // A second fusion domain stays restricted independently (no cross-domain leak).
      const secondLead = await harness.createLead('lead-native-restriction-second')
      expect(visibleToolNames(harness.ctx, secondLead)).not.toEqual(expect.arrayContaining([...NATIVE_DELEGATION_TOOLS]))

      expect(record.calls).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('refuses an attempted native delegation from a Fusion program and never creates a child', async () => {
    const record = { calls: [] as string[] }
    let subagentStarts = 0
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('attempt-native-delegation', 'run_code', {
          code: [
            'let outcome = "unreachable"',
            'try { await tools.subagent({ description: "unauthorized native delegation" }); outcome = "executed" } catch (error) { outcome = String(error && error.message) }',
            'return { outcome }',
          ].join('\n'),
          description: 'attempt native subagent delegation from a Fusion Lead program',
        }),
        textResponse('the attempt was refused'),
      ],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => nativeDelegationFixture(name, record)),
    })
    harness.ctx.on('subagent/start', () => { subagentStarts += 1 })
    try {
      const lead = await harness.createLead('lead-native-attempt')
      ask(lead, 'delegate through the native subagent tool')
      await until(() => harness.adapter.requests.length >= 2, 'the Lead to observe the refused attempt', 30_000)
      expect((harness.adapter.requests[0]!.tools ?? []).map(tool => tool.name)).toEqual(['run_code'])
      expect(assembledText(harness.adapter.requests[0]!)).not.toMatch(SDK_TOOL_KEY)
      const results = harness.eventsOf('lead-native-attempt')
        .filter(event => event.type === 'tool/result')
        .map(event => event.data as ToolResultData)
      const resultText = results
        .flatMap(data => data.message?.content ?? [])
        .filter(block => block.type === 'text')
        .map(block => block.text ?? '')
        .join('\n')
      expect(resultText).toMatch(/tools\.subagent|not a function|not declared|undefined/u)
      expect(results.some(data => data.message?.isError === true)).toBe(false)
      expect(subagentStarts).toBe(0)
      expect(record.calls).toHaveLength(0)
      const snapshot = harness.service.snapshot('lead-native-attempt')!
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(0)

      // Layer 2: the Host execution denial itself is role-scoped.
      const internals = harness.service as unknown as { executionDenial(agent: Agent, toolName?: string): string | undefined }
      expect(internals.executionDenial(lead, 'subagent')).toMatch(/native subagent delegation is not available to a Fusion role/u)
      expect(internals.executionDenial(lead, 'workflow')).toMatch(/native subagent delegation is not available to a Fusion role/u)
      expect(internals.executionDenial(lead, 'run_code')).toBeUndefined()
      const ordinary = await harness.createOrdinary('ordinary-native-denial')
      expect(internals.executionDenial(ordinary, 'subagent')).toBeUndefined()
    } finally {
      await harness.dispose()
    }
  }, 60_000)
})
