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

import { describe, expect, it, vi } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { PtcToolRegistry } from '@deepseek-ai/dsh-tool-registry-ptc'
import { assembledText, ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Match one tool as a generated SDK map key (`subagent: ...` or `"subagent": ...`). */
const SDK_TOOL_KEY = new RegExp('^\\s*"?(?:subagent|subagent_fork|send_message|list_agents|interrupt_agent|wait_agent|workflow|list_subagent_models)"?\\s*[:<(]', 'mu')

/** Native delegation and control tool names of exact DSH rc.4. */
const NATIVE_DELEGATION_TOOLS = [
  'subagent',
  'subagent_fork',
  'send_message',
  'list_agents',
  'interrupt_agent',
  'wait_agent',
  'workflow',
  'list_subagent_models',
] as const

/** The delegation tool the first test mounts only after every Agent exists. */
const LATE_REGISTERED_DELEGATION_TOOL = 'list_subagent_models'

/** One harmless fixture standing in for an exact rc.4 native delegation tool. */
function nativeDelegationFixture(name: string, record: { calls: string[] }): ToolDefinition {
  return defineTool({
    name,
    description: 'Scripted stand-in for the exact rc.4 native delegation tool of this name.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute() {
      record.calls.push(name)
      return Promise.resolve('native-delegation-executed')
    },
  })
}

/**
 * Program-visible binding names of one Agent — the real PTC surface. The
 * testkit mounts exactly one registry root per harness; the spy observed its
 * construction `this`, and `bindings` is the public per-scope view.
 */
function visibleToolNames(contexts: readonly unknown[], agent: Agent): string[] {
  const registries = contexts as PtcToolRegistry[]
  expect(registries).toHaveLength(1)
  return registries[0]!.bindings(agent).map(definition => definition.name)
}

/** The denied native delegation names still visible to one Agent scope. */
function deniedToolNames(names: readonly string[]): string[] {
  return names.filter(name => NATIVE_DELEGATION_TOOLS.some(tool => tool === name))
}

/** Native tool-result data used by the assertions. */
interface ToolResultData {
  readonly message?: { readonly isError?: boolean; readonly content?: readonly { type: string; text?: string }[] }
}

describe('M8-B3 native subagent restriction (E2)', () => {
  it('removes the native delegation tools from both Fusion roles and keeps an ordinary Session native', async () => {
    const record = { calls: [] as string[] }
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [textResponse('ready')],
      fixtureTools: NATIVE_DELEGATION_TOOLS
        .filter(name => name !== LATE_REGISTERED_DELEGATION_TOOL)
        .map(name => nativeDelegationFixture(name, record)),
    })
    try {
      const lead = await harness.createLead('lead-native-restriction')
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, lead))).toEqual([])

      ask(lead, 'report the current state')
      await until(() => harness.adapter.requests.length >= 1, 'the Lead request')
      const leadRequest = harness.adapter.requests[0]!
      expect((leadRequest.tools ?? []).map(tool => tool.name)).toEqual(['run_code'])
      const leadText = assembledText(leadRequest)
      expect(leadText).not.toMatch(SDK_TOOL_KEY)

      const impostor = await harness.createSidekickImpostor('sidekick-native-restriction')
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, impostor))).toEqual([])

      const ordinary = await harness.createOrdinary('ordinary-native-restriction')
      // A delegation tool mounted after every Agent exists is still refused by
      // name for a Fusion scope, while an ordinary Session gains it.
      harness.ctx.tools.register(nativeDelegationFixture(LATE_REGISTERED_DELEGATION_TOOL, record))
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, lead))).toEqual([])
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, impostor))).toEqual([])
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, ordinary))).toEqual(expect.arrayContaining([...NATIVE_DELEGATION_TOOLS]))
      ask(ordinary, 'report the current state')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'ordinary-native-restriction'), 'the ordinary request')
      const ordinaryRequest = harness.adapter.requests.find(request => String(request.sessionId) === 'ordinary-native-restriction')!
      // The testkit mounts PTC for every Agent, so the ordinary Session proves its
      // native capability through the generated program SDK instead of a direct list.
      expect(assembledText(ordinaryRequest)).toMatch(SDK_TOOL_KEY)

      // A second fusion domain stays restricted independently (no cross-domain leak).
      const secondLead = await harness.createLead('lead-native-restriction-second')
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, secondLead))).toEqual([])

      expect(record.calls).toHaveLength(0)
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)

  it('refuses an attempted native delegation from a Fusion program and never creates a child', async () => {
    const record = { calls: [] as string[] }
    let subagentStarts = 0
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('attempt-native-delegation', 'run_code', {
          code: [
            'let outcome = "unreachable"',
            'try { await tools.subagent({ description: "unauthorized native delegation" }); outcome = "executed" } catch (error) { outcome = String(error && error.message) }',
            // rc.4 discards the completion value; inspect() is the output channel.
            'inspect(outcome)',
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
      expect(deniedToolNames(visibleToolNames(spy.mock.contexts, lead))).toEqual([])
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
      expect(internals.executionDenial(lead, 'list_subagent_models')).toMatch(/native subagent delegation is not available to a Fusion role/u)
      expect(internals.executionDenial(lead, 'run_code')).toBeUndefined()
      const ordinary = await harness.createOrdinary('ordinary-native-denial')
      expect(internals.executionDenial(ordinary, 'subagent')).toBeUndefined()
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)
})
