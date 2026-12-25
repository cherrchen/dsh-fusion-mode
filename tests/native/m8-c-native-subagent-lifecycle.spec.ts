/**
 * M8-C — Native Subagent Restriction lifecycle (E2).
 *
 * DEC-B3-19 removes the native delegation tools from a Fusion Agent's tool
 * scope. That restriction is bound to the real Agent Context, while the Hero
 * lets the user change the preset of a blank Session after `agent/created` and
 * after `agent/disposed`. Deduping by Session id alone therefore has two
 * failure modes:
 *
 *   F1-A  default Standard -> Hero selects Fusion -> first request: the Agent
 *         was created unrestricted and never gains the restriction.
 *   F1-B  default Fusion -> Hero selects Standard -> first request: the
 *         restriction installed on the Agent Context is never lifted, so an
 *         ordinary Session loses its native capability.
 *
 * The same Session id disposed and resumed in one Host must get a restriction
 * on the new Agent Context, and a plugin unload must release the disposers it
 * owns without leaving an ordinary Session restricted.
 *
 * @module tests/native/m8-c-native-subagent-lifecycle
 */

import { describe, expect, it, vi } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { PtcToolRegistry } from '@deepseek-ai/dsh-tool-registry-ptc'
import { FUSION_MODE_ID } from '@dsh-fusion-preset/contracts'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { mountFusionHarness } from './support/fusion-harness.ts'

const NATIVE_DELEGATION_TOOLS = ['subagent', 'subagent_fork', 'send_message', 'list_agents', 'interrupt_agent', 'wait_agent', 'workflow', 'list_subagent_models'] as const

/** One harmless fixture standing in for a native delegation tool. */
function delegationTool(name: string): ToolDefinition {
  return defineTool({
    name,
    description: 'Scripted stand-in for the exact rc.4 native delegation tool of this name.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute() {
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

/** Append one durable native preset selection like the Hero selector does. */
function selectPreset(agent: { session: { append: (type: string, data: unknown) => SessionEvent } }, preset: string): void {
  agent.session.append('agent-preset/selected', { agentPreset: preset })
}

/** Yield one macrotask so the Host observes an asynchronous lifecycle seam. */
async function settle(): Promise<void> {
  const tick = Promise.withResolvers<void>()
  setTimeout(tick.resolve, 0)
  await tick.promise
}

/** Whether the scope still offers a native delegation tool. */
function delegationVisible(contexts: readonly unknown[], agent: Agent): boolean {
  return deniedToolNames(visibleToolNames(contexts, agent)).length > 0
}

describe('M8-C native subagent restriction lifecycle', () => {
  it('F1-A: gains the restriction when a blank Standard Session selects Fusion before its first request', async () => {
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [{ text: 'F1A-REPLY' }],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => delegationTool(name)),
      deferLeadInitialization: true,
    })
    try {
      const agent = await harness.createOrdinary('m8c-f1a-lead')
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(true)
      selectPreset(agent, FUSION_MODE_ID)
      // The restriction must land at the preset selection boundary, before the
      // first prompt: the step's tool scope is prepared after it.
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(false)
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1A-REQUEST' }], source: { kind: 'user' } }))
      await settle()
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(false)
      expect(harness.service.coordinator.bindingOf('m8c-f1a-lead')?.role).toBe('lead')
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)

  it('F1-B: lifts the restriction when a Fusion-default blank Session selects Standard before its first request', async () => {
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [{ text: 'F1B-REPLY' }],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => delegationTool(name)),
      deferLeadInitialization: true,
    })
    try {
      const agent = await harness.createLead('m8c-f1b-lead')
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(false)
      selectPreset(agent, 'standard')
      // The ordinary Session must recover its native capability; leaving the
      // restriction behind is a cross-role capability leak.
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(true)
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1B-REQUEST' }], source: { kind: 'user' } }))
      await settle()
      expect(delegationVisible(spy.mock.contexts, agent)).toBe(true)
      expect(harness.service.coordinator.bindingOf('m8c-f1b-lead')).toBeUndefined()
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)

  it('re-applies per Agent Context across dispose/resume of the same Session id', async () => {
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [{ text: 'RESUME-REPLY' }],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => delegationTool(name)),
    })
    try {
      const handle = await harness.createLeadHandle('m8c-resume-lead')
      expect(delegationVisible(spy.mock.contexts, handle.agent)).toBe(false)
      await handle.dispose()
      const resumed = await harness.ctx.agents.create({
        sessionId: 'm8c-resume-lead' as never,
        meta: { cwd: harness.workspaceRoot, agentPreset: FUSION_MODE_ID },
        agentOptions: { provider: harness.adapter.providerName, model: 'mock-lead' },
      })
      expect(delegationVisible(spy.mock.contexts, resumed.agent)).toBe(false)
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)

  it('releases its disposers on plugin unload and re-applies them after reinstall', async () => {
    const spy = vi.spyOn(PtcToolRegistry.prototype, 'mountRoot')
    const harness = await mountFusionHarness({
      script: [{ text: 'UNLOAD-REPLY' }],
      fixtureTools: NATIVE_DELEGATION_TOOLS.map(name => delegationTool(name)),
    })
    try {
      const lead = await harness.createLead('m8c-unload-lead')
      const ordinary = await harness.createOrdinary('m8c-unload-ordinary')
      expect(delegationVisible(spy.mock.contexts, lead)).toBe(false)
      expect(delegationVisible(spy.mock.contexts, ordinary)).toBe(true)

      await harness.disposeService()
      // The plugin no longer owns the restriction. An ordinary Session must
      // never have been restricted, and the released Fusion scope must not
      // keep a stale filter from a disposed service instance.
      expect(delegationVisible(spy.mock.contexts, ordinary)).toBe(true)

      await harness.ctx.plugin(DshFusionPresetService, { databasePath: harness.databasePath })
      // Reinstall re-evaluates every live Agent: a Fusion role is restricted
      // again, an ordinary Session stays native.
      expect(delegationVisible(spy.mock.contexts, lead)).toBe(false)
      expect(delegationVisible(spy.mock.contexts, ordinary)).toBe(true)
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  }, 60_000)
})
