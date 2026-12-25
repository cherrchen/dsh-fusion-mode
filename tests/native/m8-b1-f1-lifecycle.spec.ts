/**
 * M8-B1 F1-Closure — first-claimed-input Lead initialization.
 *
 * The Hero lets a user change the preset of a blank Session after the native
 * Agent (and the Host's `agent/created` observation) already exists. The Host
 * therefore initializes a root Fusion Lead at the first claimed user input,
 * which is the last synchronous seam before the step preparation caches the
 * request's model selection. These oracles pin both directions of that
 * lifecycle plus the route the first request really uses.
 *
 * @module tests/native/m8-b1-f1-lifecycle
 */

import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { FUSION_MODE_ID } from '@dsh-fusion-preset/contracts'
import { mountFusionHarness, until } from './support/fusion-harness.ts'

/** Append one durable native preset selection like the Hero selector does. */
function selectPreset(agent: { session: { append: (type: string, data: unknown) => SessionEvent } }, preset: string): void {
  agent.session.append('agent-preset/selected', { agentPreset: preset })
}

const DEPLOYMENT_DEFAULTS = {
  lead: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' },
  sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' },
}

describe('M8-B1 F1 lifecycle closure', () => {
  it('initializes a Fusion pick on a blank standard Session with the deployment route before the first request', async () => {
    const harness = await mountFusionHarness({ script: [{ text: 'F1A-REPLY' }], defaults: DEPLOYMENT_DEFAULTS })
    try {
      const agent = await harness.createOrdinary('f1a-lead')
      // The Hero selection lands after the Agent exists and before the send.
      selectPreset(agent, FUSION_MODE_ID)
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1A-REQUEST' }], source: { kind: 'user' } }))
      await until(() => harness.adapter.requests.length > 0, 'the first F1-A request')
      const request = harness.adapter.requests[0]
      const binding = harness.service.coordinator.bindingOf('f1a-lead')
      const audit = harness.service.coordinator.initializationAuditOf('f1a-lead' as never)
      const routes = harness.service.coordinator.routeOverrideOf('f1a-lead' as never, 'sidekick')
      expect(request.provider).toBe('mock')
      expect(request.model).toBe('mock-sidekick')
      expect(String(request.sessionId)).toBe('f1a-lead')
      expect(binding?.role).toBe('lead')
      expect(audit.filter(event => event.eventType === 'route.initialization-intent')).toHaveLength(1)
      expect(audit.filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
      expect(routes?.model).toBe('mock-sidekick')
      expect(routes?.reasoningEffort).toBe('low')
    } finally {
      await harness.dispose()
    }
  })

  it('does not initialize a Fusion-default Lead switched to standard before its first send', async () => {
    const harness = await mountFusionHarness({ script: [{ text: 'F1B-REPLY' }], defaults: DEPLOYMENT_DEFAULTS, deferLeadInitialization: true })
    try {
      const agent = await harness.createLead('f1b-lead')
      selectPreset(agent, 'standard')
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1B-REQUEST' }], source: { kind: 'user' } }))
      await until(() => harness.adapter.requests.length > 0, 'the first F1-B request')
      const request = harness.adapter.requests[0]
      expect(request.model).toBe('mock-lead')
      expect(harness.service.coordinator.bindingOf('f1b-lead')).toBeUndefined()
      expect(harness.service.coordinator.initializationAuditOf('f1b-lead' as never)).toHaveLength(0)
      const refusal = await harness.service.runControlCommand(agent, { action: 'status', args: [] }, 'cmd-f1b')
      expect(refusal.ok).toBe(false)
      expect(refusal.text).toMatch(/only available in the user-visible Fusion Lead Session/u)
    } finally {
      await harness.dispose()
    }
  })

  it('initializes a deployment-default Fusion Lead at its first claimed input with the deployment route', async () => {
    const harness = await mountFusionHarness({ script: [{ text: 'F1C-REPLY' }], defaults: DEPLOYMENT_DEFAULTS, deferLeadInitialization: true })
    try {
      const agent = await harness.createLead('f1c-lead')
      expect(harness.service.coordinator.bindingOf('f1c-lead')).toBeUndefined()
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1C-REQUEST' }], source: { kind: 'user' } }))
      await until(() => harness.adapter.requests.length > 0, 'the first F1-C request')
      const request = harness.adapter.requests[0]
      const audit = harness.service.coordinator.initializationAuditOf('f1c-lead' as never)
      expect(request.model).toBe('mock-sidekick')
      expect(request.reasoningEffort).toBe('high')
      expect(harness.service.coordinator.bindingOf('f1c-lead')?.role).toBe('lead')
      expect(audit.filter(event => event.eventType === 'route.initialization-intent')).toHaveLength(1)
      expect(audit.filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
      // A second turn never initializes again.
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1C-SECOND' }], source: { kind: 'user' } }))
      await until(() => harness.adapter.requests.length > 1, 'the second F1-C request')
      expect(harness.service.coordinator.initializationAuditOf('f1c-lead' as never).filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
      expect(harness.service.coordinator.routeOverrideOf('f1c-lead' as never, 'sidekick')?.model).toBe('mock-sidekick')
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a pre-send native model selection over the deployment default and freezes it as the sidekick route', async () => {
    const harness = await mountFusionHarness({ script: [{ text: 'F1D-REPLY' }], defaults: DEPLOYMENT_DEFAULTS, deferLeadInitialization: true })
    try {
      const agent = await harness.createLeadWithSelection('f1d-lead', { provider: 'mock', model: 'mock-lead', reasoningEffort: 'medium' })
      selectPreset(agent, FUSION_MODE_ID)
      agent.followup(createUserMessage({ content: [{ type: 'text', text: 'F1D-REQUEST' }], source: { kind: 'user' } }))
      await until(() => harness.adapter.requests.length > 0, 'the first F1-D request')
      const request = harness.adapter.requests[0]
      const leadRoute = harness.service.coordinator.routeOverrideOf('f1d-lead' as never, 'lead')
      const sidekickRoute = harness.service.coordinator.routeOverrideOf('f1d-lead' as never, 'sidekick')
      expect(request.model).toBe('mock-lead')
      expect(leadRoute?.model).toBe('mock-lead')
      expect(leadRoute?.reasoningEffort).toBe('medium')
      expect(sidekickRoute?.model).toBe('mock-sidekick')
      expect(sidekickRoute?.reasoningEffort).toBe('low')
    } finally {
      await harness.dispose()
    }
  })
})
