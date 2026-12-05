/**
 * M8-B1-A command surface and unknown Lead projection unit oracles.
 *
 * @module tests/unit/m8-b1-control-projection
 */

import { describe, expect, it } from 'vitest'
import { controlCommandDefinitions } from '../../packages/host/src/control-commands.ts'
import DshFusionModeService from '../../packages/host/src/service.ts'

describe('M8-B1-A control/projection contracts (E1)', () => {
  it('builds a retired-Lead-aware /fusion command and maps host refusal to an error result', async () => {
    const calls: string[] = []
    const [definition] = controlCommandDefinitions({
      runControlCommand: (_agent, input, commandId) => {
        calls.push(input.action + ':' + commandId)
        return Promise.resolve({ ok: false, text: 'the Fusion Lead route command is retired' })
      },
    } as never)
    expect(definition).toBeDefined()
    expect(definition!.description).toContain('Sidekick')
    expect(definition!.description).not.toContain('configure a role model')
    const result = await definition!.handler({ rawInput: 'route lead mock mock-lead', agent: {}, commandId: 'cmd-unit-lead' } as never)
    expect(result).toEqual({ kind: 'error', text: 'the Fusion Lead route command is retired' })
    expect(calls).toEqual(['route:cmd-unit-lead'])
  })

  it('refuses a Sidekick reset honestly when neither a deployment nor native inheritance route exists', async () => {
    const deploymentRoutingForSession = (DshFusionModeService.prototype as never as Record<string, unknown>).deploymentRoutingForSession as (...args: unknown[]) => Promise<unknown>
    const result = await deploymentRoutingForSession.call({
      coordinatorImpl: {},
      routing: {},
      deploymentDefaults: () => ({}),
      liveAgentRoute: () => undefined,
    }, 'lead-cold-reset-unit')
    expect(result).toEqual({
      error: 'this Session has no Lead model configuration and the deployment has no Sidekick default; choose a Lead model first',
    })
  })

  it('degrades a live Sidekick application to the next activation when no resident Sidekick exists', () => {
    const applyRouteToLiveAgent = (DshFusionModeService.prototype as never as Record<string, unknown>).applyRouteToLiveAgent as (...args: unknown[]) => unknown
    const result = applyRouteToLiveAgent.call(
      { ctx: { get: () => ({ get: () => undefined }) }, coordinatorImpl: null },
      'lead-no-resident-sidekick-unit',
      { provider: 'mock', model: 'mock-sidekick' },
    )
    expect(result).toBe('; the next Sidekick activation uses it')
  })

  it('keeps a cold/undefined native Lead selection unknown instead of substituting evidence', () => {
    const projectedRoute = (DshFusionModeService.prototype as never as Record<string, unknown>).projectedRoute as (...args: unknown[]) => unknown
    const result = projectedRoute.call(
      { coordinatorImpl: null },
      'lead',
      'lead-cold-unit',
      { model: { current: () => undefined } },
      { bindings: [], activations: [] },
    )
    expect(result).toBeNull()
  })
})
