/**
 * M8-B1-B routing lifecycle and execution evidence under the real native harness.
 *
 * The oracle is always the assembled provider request (provider, model,
 * reasoning effort, Session identity) plus the durable native event log and the
 * Fusion snapshot. No mock stands in for the agent loop, the tool pipeline, the
 * handoff machinery or the SQLite authority; only the provider is scripted.
 *
 * Covers: direct Lead work without a Sidekick, in-flight/next-step selection,
 * selection during tool execution, pre-activation Sidekick configuration, live
 * Sidekick configuration with history fidelity, Sidekick reset isolation,
 * invalid route refusal, multi-Lead isolation and durable initialization
 * idempotence.
 *
 * @module tests/native/m8-b1-b-routing
 */

import { describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { ask, mountFusionHarness, until, type FusionHarness } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ControlCommandOutcome } from '../../packages/host/src/control-commands.ts'

/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'M8-B1-B routing fixture' })
}

const DELEGATE_FRESH = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'prove the frozen sidekick route' })"
const COMPLETE = "return await tools.collab_handoff({ kind: 'complete', message: 'sidekick finished' })"

/** Count durable native Lead selection events. */
function selectionEvents(agent: { session: { ownEvents(): readonly { type: string; data: unknown }[] } }): readonly unknown[] {
  return agent.session.ownEvents().filter(event => event.type === 'model/selection')
}

/** Run one trusted /fusion action through the real command target. */
async function control(harness: FusionHarness, lead: Agent, action: string, args: readonly string[], commandId: string): Promise<ControlCommandOutcome> {
  return await harness.service.runControlCommand(lead, { action, args }, commandId)
}

/** One fixture tool that runs a callback inside the native tool pipeline. */
function probeTool(name: string, run: () => void, seen: { calls: number }): ToolDefinition {
  return defineTool({
    name,
    description: 'Fixture tool proving a routing change during real tool execution.',
    parameters: { value: { type: 'string', required: true } },
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    async execute(_args: { readonly value: string }) {
      seen.calls += 1
      run()
      return name + ' observed'
    },
  })
}

describe('M8-B1-B routing lifecycle (E2)', () => {
  it('runs direct Lead work under the native selection without creating a Sidekick', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('direct answer')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const lead = await harness.createLead('lead-bb-l01')
      ask(lead, 'answer directly')
      await until(() => harness.adapter.requests.length === 1, 'the direct Lead request', 30_000)
      const request = harness.adapter.requests[0]!
      expect(request.provider).toBe('mock')
      expect(request.model).toBe('mock-lead-default')
      expect(String(request.sessionId)).toBe('lead-bb-l01')
      const snapshot = harness.service.snapshot('lead-bb-l01')!
      expect(snapshot.activations).toHaveLength(0)
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(0)
      const sessionIds = new Set(harness.events.map(entry => entry.sessionId))
      expect([...sessionIds]).toEqual(['lead-bb-l01'])
    } finally {
      await harness.dispose()
    }
  })

  it('applies a native selection to the next legal step without rewriting the in-flight request', async () => {
    let lead: Agent | undefined
    const harness = await mountFusionHarness({
      script: [
        (request) => {
          // The selection lands while this request is already assembled and
          // streaming; it must govern only the following request.
          lead!.model.select({ provider: 'mock', model: 'mock-lead-next', reasoningEffort: 'high' as never })
          return textResponse('first answer, selection changed mid-request ' + String(request.model))
        },
        textResponse('second answer'),
      ],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-first' } },
    })
    try {
      lead = await harness.createLead('lead-bb-l06')
      ask(lead, 'first step')
      await until(() => harness.adapter.requests.length === 1, 'the in-flight Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-first')
      await until(() => lead!.status === 'idle', 'the settled Lead turn', 30_000)
      ask(lead, 'second step')
      await until(() => harness.adapter.requests.length === 2, 'the next Lead request', 30_000)
      expect(harness.adapter.requests[1]!.model).toBe('mock-lead-next')
      expect(harness.adapter.requests[1]!.reasoningEffort).toBe('high')
      expect(harness.service.projectionOf('lead-bb-l06')!.routing.lead).toMatchObject({ model: 'mock-lead-next', reasoningEffort: 'high' })
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a real tool result intact when the model is selected during tool execution', async () => {
    let lead: Agent | undefined
    const seen = { calls: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode("return await tools.fixture_select_during_tool({ value: 'select' })", 'call-bb-l07-tool'),
        textResponse('tool finished, next request uses the new selection'),
      ],
      sidekickPreset: null,
      fixtureTools: [probeTool('fixture_select_during_tool', () => {
        lead!.model.select({ provider: 'mock', model: 'mock-lead-tool-next', reasoningEffort: 'low' as never })
      }, seen)],
      defaults: { lead: { provider: 'mock', model: 'mock-lead-tool-first' } },
    })
    try {
      lead = await harness.createLead('lead-bb-l07')
      ask(lead, 'run the tool')
      await until(() => harness.adapter.requests.length === 2, 'the post-tool Lead request', 30_000)
      expect(seen.calls).toBe(1)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-tool-first')
      expect(harness.adapter.requests[1]!.model).toBe('mock-lead-tool-next')
      expect(harness.adapter.requests[1]!.reasoningEffort).toBe('low')
      const evidence = harness.service.evidenceRecords('lead-bb-l07')
      expect(evidence.length).toBeGreaterThanOrEqual(1)
      expect(harness.service.snapshot('lead-bb-l07')!.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('lets a Sidekick configuration before the first Activation govern the real Sidekick request', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE_FRESH, 'call-bb-s03-delegate'),
        runCode(COMPLETE, 'call-bb-s03-complete'),
        textResponse('lead received completion'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-original' } },
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const lead = await harness.createLead('lead-bb-s03')
      const outcome = await control(harness, lead, 'route', ['sidekick', 'mock', 'mock-sidekick-live', 'high'], 'cmd-bb-s03-route')
      expect(outcome.ok).toBe(true)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-s03'), 'sidekick')).toMatchObject({
        model: 'mock-sidekick-live', reasoningEffort: 'high',
      })
      ask(lead, 'delegate with the configured sidekick')
      await until(() => harness.adapter.requests.length >= 3, 'the delegate, Sidekick and completion requests', 30_000)
      const leadRequest = harness.adapter.requests[0]!
      const sidekickRequest = harness.adapter.requests[1]!
      expect(leadRequest.model).toBe('mock-lead-default')
      expect(sidekickRequest.model).toBe('mock-sidekick-live')
      expect(sidekickRequest.reasoningEffort).toBe('high')
      expect(String(sidekickRequest.sessionId)).not.toBe('lead-bb-s03')
      expect(harness.service.snapshot('lead-bb-s03')!.activations[0]!.route).toMatchObject({
        model: 'mock-sidekick-live', reasoningEffort: 'high',
      })
    } finally {
      await harness.dispose()
    }
  })

  it('applies a live Sidekick configuration to the next Sidekick request and preserves the Activation snapshot', async () => {
    let lead: Agent | undefined
    let changed = false
    const seen: { calls: number; ok?: boolean } = { calls: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE_FRESH, 'call-bb-s04-delegate'),
        // First Sidekick step: a fixture tool reconfigures the Sidekick
        // through the trusted command path while the tool really executes.
        runCode("return await tools.fixture_route_during_tool({ value: 'route' })", 'call-bb-s04-tool'),
        textResponse('sidekick continued after the configuration change'),
        runCode(COMPLETE, 'call-bb-s04-complete'),
        textResponse('lead accepted'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-start', reasoningEffort: 'medium' } },
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
      fixtureTools: [defineTool({
        name: 'fixture_route_during_tool',
        description: 'Reconfigure the Sidekick while its tool executes.',
        parameters: { value: { type: 'string', required: true } },
        output: {
          schema: { type: 'string' },
          render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
        },
        async execute() {
          seen.calls += 1
          if (!changed) {
            changed = true
            const outcome = await harness.service.runControlCommand(
              lead!, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-next', 'low'] }, 'cmd-bb-s04-route',
            )
            seen.ok = outcome.ok
          }
          return 'sidekick route reconfigured during the tool'
        },
      })],
    })
    try {
      lead = await harness.createLead('lead-bb-s04')
      ask(lead, 'delegate and change the sidekick while it works')
      await until(() => harness.adapter.requests.filter(request => String(request.sessionId) !== 'lead-bb-s04').length >= 2,
        'two Sidekick requests', 30_000)
      const sidekickRequests = harness.adapter.requests.filter(request => String(request.sessionId) !== 'lead-bb-s04')
      expect(seen.calls).toBe(1)
      expect(seen.ok).toBe(true)
      // The request already streamed keeps its route; the next legal request
      // observes the newly configured route.
      expect(sidekickRequests[0]!.model).toBe('mock-sidekick-start')
      expect(sidekickRequests[1]!.model).toBe('mock-sidekick-next')
      expect(sidekickRequests[1]!.reasoningEffort).toBe('low')
      // The Activation route snapshot remains historical evidence.
      expect(harness.service.snapshot('lead-bb-s04')!.activations[0]!.route).toMatchObject({ model: 'mock-sidekick-start' })
    } finally {
      await harness.dispose()
    }
  })

  it('resets only the Sidekick authority and never appends a native Lead selection', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('reset answer')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-custom', reasoningEffort: 'high' } },
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-deployment' },
      },
    })
    try {
      const lead = await harness.createLead('lead-bb-s05')
      const selectionsBefore = selectionEvents(lead).length
      const leadCurrentBefore = lead.model.current()
      const outcome = await control(harness, lead, 'route-reset', ['sidekick'], 'cmd-bb-s05-reset')
      expect(outcome.ok).toBe(true)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-s05'), 'sidekick')).toMatchObject({
        model: 'mock-sidekick-deployment',
      })
      expect(selectionEvents(lead)).toHaveLength(selectionsBefore)
      expect(lead.model.current()).toEqual(leadCurrentBefore)
      expect(harness.service.projectionOf('lead-bb-s05')!.routing.lead).toMatchObject({ model: 'mock-lead-default' })
      expect(harness.service.projectionOf('lead-bb-s05')!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-deployment' })
      ask(lead, 'use the reset configuration')
      await until(() => harness.adapter.requests.length === 1, 'the Lead request after reset', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-default')
    } finally {
      await harness.dispose()
    }
  })

  it('refuses an unavailable provider or model without silently substituting a route', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-frozen' } },
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const lead = await harness.createLead('lead-bb-s06')
      const before = harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-s06'), 'sidekick')
      const unknownProvider = await control(harness, lead, 'route', ['sidekick', 'missing-provider', 'mock-a'], 'cmd-bb-s06-provider')
      expect(unknownProvider.ok).toBe(false)
      const unknownModel = await control(harness, lead, 'route', ['sidekick', 'mock', ''], 'cmd-bb-s06-model')
      expect(unknownModel.ok).toBe(false)
      const unknownEffort = await control(harness, lead, 'route', ['sidekick', 'mock', 'mock-sidekick-frozen', 'ultra'], 'cmd-bb-s06-effort')
      // The native resolver validates the effort against the model's advertised
      // capabilities; a rejected selection never silently falls back.
      expect(unknownEffort.ok).toBe(false)
      expect(unknownEffort.text).toMatch(/effort|refused/u)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-s06'), 'sidekick')).toEqual(before)
      const leadCommand = await control(harness, lead, 'route', ['lead', 'mock', 'mock-lead-default'], 'cmd-bb-s06-lead')
      expect(leadCommand.ok).toBe(false)
      const leadReset = await control(harness, lead, 'route-reset', ['lead'], 'cmd-bb-s06-lead-reset')
      expect(leadReset.ok).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps two Fusion domains isolated in one Host', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('domain A answer'), textResponse('domain B answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const leadA = await harness.ctx.agents.create({
        sessionId: 'lead-bb-domain-a' as SessionId,
        meta: { cwd: harness.workspaceRoot, agentPreset: 'fusion' },
        agentOptions: { provider: 'mock', model: 'mock-lead-default-a' },
      })
      const leadB = await harness.ctx.agents.create({
        sessionId: 'lead-bb-domain-b' as SessionId,
        meta: { cwd: harness.workspaceRoot, agentPreset: 'fusion' },
        agentOptions: { provider: 'mock', model: 'mock-lead-default-b' },
      })
      leadA.agent.model.select({ provider: 'mock', model: 'mock-lead-domain-a', reasoningEffort: 'low' as never })
      leadB.agent.model.select({ provider: 'mock', model: 'mock-lead-domain-b', reasoningEffort: 'high' as never })
      await harness.initializeLead(leadA.agent)
      await harness.initializeLead(leadB.agent)
      const routeA = await control(harness, leadA.agent, 'route', ['sidekick', 'mock', 'mock-sidekick-a'], 'cmd-bb-a-route')
      const routeB = await control(harness, leadB.agent, 'route', ['sidekick', 'mock', 'mock-sidekick-b'], 'cmd-bb-b-route')
      expect(routeA.ok).toBe(true)
      expect(routeB.ok).toBe(true)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-domain-a'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-a' })
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-domain-b'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-b' })
      ask(leadA.agent, 'domain A task')
      ask(leadB.agent, 'domain B task')
      await until(() => harness.adapter.requests.length >= 2, 'both domain requests', 30_000)
      const requestA = harness.adapter.requests.find(request => String(request.sessionId) === 'lead-bb-domain-a')!
      const requestB = harness.adapter.requests.find(request => String(request.sessionId) === 'lead-bb-domain-b')!
      expect(requestA.model).toBe('mock-lead-domain-a')
      expect(requestA.reasoningEffort).toBe('low')
      expect(requestB.model).toBe('mock-lead-domain-b')
      expect(requestB.reasoningEffort).toBe('high')
      expect(harness.service.projectionOf('lead-bb-domain-a')!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-a' })
      expect(harness.service.projectionOf('lead-bb-domain-b')!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-b' })
      await leadA.dispose()
      await leadB.dispose()
    } finally {
      await harness.dispose()
    }
  })

  it('resets the Sidekick route from the live Lead selection including its explicit reasoning effort', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('effort reset answer')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLeadWithSelection('lead-bb-s07', {
        provider: 'mock', model: 'mock-lead-effort-reset', reasoningEffort: 'high',
      })
      const leadId = 'lead-bb-s07'
      expect(lead.model.current()).toMatchObject({
        provider: 'mock', model: 'mock-lead-effort-reset', reasoningEffort: 'high',
      })
      const selectionsBefore = selectionEvents(lead).length
      const snapshotBefore = harness.service.snapshot(leadId)!
      const outcome = await control(harness, lead, 'route-reset', ['sidekick'], 'cmd-bb-s07-reset')
      expect(outcome.ok).toBe(true)
      // With no explicit Sidekick default, the reset inherits the resident
      // Lead's native provider/model/effort. The explicit effort is read from
      // the live Agent selection, not inferred from the deployment defaults.
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>(leadId), 'sidekick')).toMatchObject({
        provider: 'mock', model: 'mock-lead-effort-reset', reasoningEffort: 'high',
      })
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({
        provider: 'mock', model: 'mock-lead-effort-reset', reasoningEffort: 'high',
      })
      // The Lead authority is untouched: no native selection write, no new
      // Activation or Handoff, and no model request from the control command.
      expect(selectionEvents(lead)).toHaveLength(selectionsBefore)
      expect(lead.model.current()).toMatchObject({
        provider: 'mock', model: 'mock-lead-effort-reset', reasoningEffort: 'high',
      })
      expect(harness.service.snapshot(leadId)!.activations).toHaveLength(snapshotBefore.activations.length)
      expect(harness.service.snapshot(leadId)!.handoffs).toHaveLength(snapshotBefore.handoffs.length)
      expect(harness.adapter.requests).toHaveLength(0)
      ask(lead, 'use the inherited reset route')
      await until(() => harness.adapter.requests.length === 1, 'the Lead request after the effort reset', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-effort-reset')
      expect(harness.adapter.requests[0]!.reasoningEffort).toBe('high')
    } finally {
      await harness.dispose()
    }
  })

  it('does not repeat durable initialization across rebind and default changes', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('rebind answer')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-frozen' },
      },
    })
    try {
      const handle = await harness.createLeadHandle('lead-bb-bb02')
      await harness.initializeLead(handle.agent)
      const selections = selectionEvents(handle.agent).length
      const auditBefore = harness.service.snapshot('lead-bb-bb02')!.audit.filter(event => event.eventType === 'route.initialization-completed').length
      expect(selections).toBe(1)
      expect(auditBefore).toBe(1)
      await handle.dispose()
      const resumed = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-bb-bb02' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      expect(selectionEvents(resumed.agent)).toHaveLength(selections)
      const auditAfter = harness.service.snapshot('lead-bb-bb02')!.audit.filter(event => event.eventType === 'route.initialization-completed').length
      expect(auditAfter).toBe(1)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-bb-bb02'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-frozen' })
      ask(resumed.agent, 'after rebind')
      await until(() => harness.adapter.requests.length === 1, 'the post-rebind request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-default')
      await resumed.dispose()
    } finally {
      await harness.dispose()
    }
  })
})
