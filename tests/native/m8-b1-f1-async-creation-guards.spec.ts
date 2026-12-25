/**
 * M8-B1 F1-Closure — async creation-path initialization guards.
 *
 * A resumed/interrupted Session that already carries pending input is still
 * initialized by the awaited `agent/created` path (never deferred). These
 * oracles keep the async resolution/error branches of that path covered after
 * the blank-Hero lifecycle moved the ordinary first-send initialization to the
 * claimed seam.
 *
 * @module tests/native/m8-b1-f1-async-creation-guards
 */

import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ModelRoute } from '@dsh-fusion-preset/contracts'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

/** Create a Fusion Lead whose creation already carries pending input. */
async function createLeadWithPendingInput(harness: { ctx: { agents: { create: (options: Record<string, unknown>) => Promise<{ agent: Agent }> } } }, id: string, setup?: (agent: Agent) => void): Promise<Agent> {
  const handle = await harness.ctx.agents.create({
    sessionId: id as SessionId,
    meta: { agentPreset: 'fusion' },
    agentOptions: { provider: 'mock', model: 'mock-lead' },
    setup: (_agentCtx: unknown, agent: Agent) => {
      setup?.(agent)
      agent.inbox.splice('next-turn', 0, 0, [createUserMessage({ content: [{ type: 'text', text: 'pending input' }], source: { kind: 'user' } })])
    },
  })
  return handle.agent
}

/** Private service surface used by the deterministic fault injection. */
interface CreationProbe {
  configuredRouteOf(agent: Agent): ModelRoute | undefined
  applyRouteToAgent(agent: Agent, route: ModelRoute): ModelRoute | undefined
}

describe('M8-B1 F1 async creation-path initialization guards', () => {
  it('keeps unavailable configured defaults explicit on the awaited creation path', async () => {
    const harness = await mountFusionHarness({
      script: [],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'ghost-provider', model: 'ghost-model' },
        sidekick: { provider: 'ghost-sidekick-provider', model: 'ghost-sidekick-model' },
      },
    })
    try {
      await createLeadWithPendingInput(harness, 'async-guard-unavailable')
      await until(
        () => harness.service.diagnostics.join(' ').includes('configured Lead default is unavailable')
          && harness.service.diagnostics.join(' ').includes('configured Sidekick default is unavailable'),
        'the unavailable-default diagnostics',
        30_000,
      )
      expect(harness.service.coordinator!.bindingOf('async-guard-unavailable')?.role).toBe('lead')
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-unavailable' as never, 'lead')?.model).toBe('ghost-model')
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('degrades an async initialization append failure without retrying over the native selection', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null, defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } } })
    try {
      await createLeadWithPendingInput(harness, 'async-guard-init-failure', agent => {
        const original = agent.model.select.bind(agent.model)
        let failed = false
        agent.model.select = selection => {
          if (!failed && selection.model === 'mock-lead-default') {
            failed = true
            throw new Error('injected async initialization append failure')
          }
          return original(selection)
        }
      })
      await until(() => harness.service.diagnostics.join(' ').includes('Lead deployment-default initialization failed'), 'the degraded async binding', 30_000)
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-init-failure' as never, 'sidekick')?.model).toBe('mock-lead')
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('records the native automatic-default provenance when the deployment configures no Lead default', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    try {
      await createLeadWithPendingInput(harness, 'async-guard-automatic')
      await until(() => harness.service.coordinator!.bindingOf('async-guard-automatic') !== undefined, 'the automatic-default async binding', 30_000)
      const configured = harness.service.snapshot('async-guard-automatic')!.audit.some(event => event.eventType === 'route.session-configured'
        && (event.detail as { readonly provenance?: unknown } | undefined)?.provenance === 'native-automatic-default')
      expect(configured).toBe(true)
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-automatic' as never, 'sidekick')?.model).toBe('mock-lead')
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('completes an async creation path with an explicit Sidekick and no provable Lead route', async () => {
    const harness = await mountFusionHarness({
      script: [],
      sidekickPreset: null,
      defaults: { sidekick: { provider: 'mock', model: 'mock-sidekick-explicit' } },
    })
    const internals = harness.service as unknown as CreationProbe
    const originalConfigured = internals.configuredRouteOf
    try {
      internals.configuredRouteOf = agent => String(agent.session.id) === 'async-guard-sidekick-only' ? undefined : originalConfigured.call(harness.service, agent)
      await createLeadWithPendingInput(harness, 'async-guard-sidekick-only')
      await until(() => harness.service.coordinator!.routeOverrideOf('async-guard-sidekick-only' as never, 'sidekick') !== undefined, 'the explicit Sidekick route', 30_000)
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-sidekick-only' as never, 'sidekick')?.model).toBe('mock-sidekick-explicit')
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-sidekick-only' as never, 'lead')).toBeUndefined()
    } finally {
      internals.configuredRouteOf = originalConfigured
      await harness.dispose()
    }
  }, 60_000)

  it('freezes an explicit config.routing.sidekick on the awaited creation path and initializes once', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('explicit routing answer'), textResponse('second routing answer')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-configured', reasoningEffort: 'high' } },
    })
    try {
      const lead = await createLeadWithPendingInput(harness, 'async-guard-explicit-routing')
      await until(
        () => harness.service.coordinator!.routeOverrideOf('async-guard-explicit-routing' as never, 'sidekick')?.model === 'mock-sidekick-configured',
        'the configured async Sidekick route',
        30_000,
      )
      const sidekick = harness.service.coordinator!.routeOverrideOf('async-guard-explicit-routing' as never, 'sidekick')
      expect(sidekick).toMatchObject({
        provider: 'mock',
        model: 'mock-sidekick-configured',
        reasoningEffort: 'high',
      })
      // The Lead keeps the native selection it was created with; the explicit
      // routing block only freezes the Sidekick authority.
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-explicit-routing' as never, 'lead')).toMatchObject({
        provider: 'mock',
        model: 'mock-lead',
      })
      expect(harness.service.coordinator!.bindingOf('async-guard-explicit-routing')?.role).toBe('lead')
      const audit = harness.service.coordinator!.initializationAuditOf('async-guard-explicit-routing' as never)
      expect(audit.filter(event => event.eventType === 'route.initialization-intent')).toHaveLength(1)
      expect(audit.filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
      expect(harness.service.projectionOf('async-guard-explicit-routing')!.routing.sidekick).toMatchObject({
        model: 'mock-sidekick-configured',
        reasoningEffort: 'high',
      })

      ask(lead, 'second turn')
      await until(() => harness.adapter.requests.length >= 2, 'the second async routing request', 30_000)
      const after = harness.service.coordinator!.initializationAuditOf('async-guard-explicit-routing' as never)
      expect(after.filter(event => event.eventType === 'route.initialization-intent')).toHaveLength(1)
      expect(after.filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-explicit-routing' as never, 'sidekick')).toEqual(sidekick)

      // An ordinary Session in the same Host never gets a Fusion domain or a
      // durable initialization pair.
      await harness.createOrdinary('async-guard-ordinary')
      expect(harness.service.coordinator!.bindingOf('async-guard-ordinary')).toBeUndefined()
      expect(harness.service.coordinator!.initializationAuditOf('async-guard-ordinary' as never)).toHaveLength(0)
      expect(harness.service.projectionOf('async-guard-ordinary')).toMatchObject({ present: false })
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('serves a healthy Fusion status without failure diagnostics', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('healthy status answer')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-healthy' } },
    })
    try {
      const lead = await createLeadWithPendingInput(harness, 'async-guard-healthy-status')
      await until(
        () => harness.service.coordinator!.bindingOf('async-guard-healthy-status')?.role === 'lead',
        'the healthy async Lead binding',
        30_000,
      )
      await until(() => lead.status === 'idle', 'the healthy Lead turn settled', 30_000)
      await until(() => harness.service.projectionOf('async-guard-healthy-status') !== null, 'the healthy projection', 30_000)
      expect(harness.service.diagnostics).toEqual([])

      const requestsBefore = harness.adapter.requests.length
      const eventsBefore = harness.eventsOf('async-guard-healthy-status').length
      const outcome = await harness.service.runControlCommand(
        lead,
        { action: 'status', args: [] },
        'cmd-crg-healthy-status',
      )
      expect(outcome.ok).toBe(true)
      expect(outcome.text).toContain('phase=')
      expect(outcome.text).toContain('convergence=')
      expect(outcome.text).toContain('pendingApprovals=none')
      expect(outcome.text).not.toContain('diagnostics=')
      // Status is model-free and read-only: no request, tool call or Session
      // event is produced by the command itself.
      expect(harness.adapter.requests.length).toBe(requestsBefore)
      expect(harness.eventsOf('async-guard-healthy-status').length).toBe(eventsBefore)
      expect(harness.service.projectionOf('async-guard-healthy-status')).toMatchObject({
        present: true,
        leadSessionId: 'async-guard-healthy-status',
      })
      expect(harness.service.coordinator!.bindingOf('async-guard-healthy-status')?.role).toBe('lead')
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('reports real failure diagnostics in a status response', async () => {
    const harness = await mountFusionHarness({
      script: [],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-valid' } },
      defaults: { lead: { provider: 'ghost-provider', model: 'ghost-model' } },
    })
    try {
      const lead = await harness.createLead('async-guard-diagnostics')
      await until(
        () => harness.service.diagnostics.join(' ').includes('configured Lead default is unavailable'),
        'the real configured-default diagnostic',
        30_000,
      )
      const outcome = await harness.service.runControlCommand(
        lead,
        { action: 'status', args: [] },
        'cmd-crg-diagnostics',
      )
      expect(outcome.ok).toBe(true)
      expect(outcome.text).toContain('diagnostics=')
      expect(outcome.text).toContain('configured Lead default is unavailable')
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('refuses an async creation path without any provable Lead route', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const internals = harness.service as unknown as CreationProbe
    const originalConfigured = internals.configuredRouteOf
    try {
      internals.configuredRouteOf = agent => String(agent.session.id) === 'async-guard-unconfigured' ? undefined : originalConfigured.call(harness.service, agent)
      await createLeadWithPendingInput(harness, 'async-guard-unconfigured')
      await until(() => harness.service.diagnostics.join(' ').includes('cannot start without a Lead model selection'), 'the unconfigured async refusal', 30_000)
      expect(harness.service.coordinator!.routeOverrideOf('async-guard-unconfigured' as never, 'sidekick')).toBeUndefined()
    } finally {
      internals.configuredRouteOf = originalConfigured
      await harness.dispose()
    }
  }, 60_000)
})
