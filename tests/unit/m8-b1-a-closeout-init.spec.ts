/**
 * M8-B1-A-Closeout initialization recovery parsing and fail-closed identity unit tests.
 *
 * The native fault-injection tests prove the real lifecycle. These small unit
 * oracles pin the hostile/corrupt audit shapes and the rule that tool execution
 * is never an initialization path.
 *
 * @module tests/unit/m8-b1-a-closeout-init
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { FUSION_MODE_ID, brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import DshFusionPresetService from '../../packages/host/src/service.ts'

type ServiceProbe = {
  pendingInitializationOf(coordinator: unknown, leadId: LeadSessionId): unknown
  actorOf(agent: Agent, role: 'lead'): unknown
  coordinatorImpl: unknown
}

function serviceProbe(): ServiceProbe {
  return Object.create(DshFusionPresetService.prototype) as ServiceProbe
}

function coordinatorWithAudit(audit: readonly { eventType: string; detail?: unknown }[]): unknown {
  return {
    initializationAuditOf: () => audit,
    bindingOf: () => undefined,
  }
}

describe('M8-B1-A-Closeout initialization recovery parsing (E1)', () => {
  it('accepts only well-formed pending intent routes and preserves omitted effort as omitted', () => {
    const service = serviceProbe()
    const leadId = brandAs<'LeadSessionId'>('lead-intent-parse')
    const pending = service.pendingInitializationOf(coordinatorWithAudit([
      {
        eventType: 'route.initialization-intent',
        detail: {
          sidekickMode: 'explicit-default',
          leadIsDeploymentDefault: true,
          leadInitializationCandidate: { provider: 'mock', model: 'lead-candidate', reasoningEffort: 'high' },
          explicitSidekick: { provider: 'mock', model: 'sidekick-explicit' },
        },
      },
    ]), leadId) as {
      leadInitializationCandidate?: { reasoningEffort?: string }
      explicitSidekick?: { reasoningEffort?: string }
      leadIsDeploymentDefault: boolean
    }
    expect(pending.leadInitializationCandidate).toEqual({ provider: 'mock', model: 'lead-candidate', reasoningEffort: 'high' })
    expect(pending.explicitSidekick).toEqual({ provider: 'mock', model: 'sidekick-explicit' })
    expect('reasoningEffort' in pending.explicitSidekick!).toBe(false)
    expect(pending.leadIsDeploymentDefault).toBe(true)

    const sparse = service.pendingInitializationOf(coordinatorWithAudit([
      { eventType: 'route.initialization-intent', detail: { sidekickMode: 'inherit-effective-lead', leadIsDeploymentDefault: false } },
    ]), leadId) as { leadInitializationCandidate?: unknown; explicitSidekick?: unknown }
    expect(sparse.leadInitializationCandidate).toBeUndefined()
    expect(sparse.explicitSidekick).toBeUndefined()
  })

  it('ignores completed, absent, malformed and semantically invalid intent evidence', () => {
    const service = serviceProbe()
    const leadId = brandAs<'LeadSessionId'>('lead-intent-invalid')
    expect(service.pendingInitializationOf(coordinatorWithAudit([
      { eventType: 'route.initialization-intent', detail: { sidekickMode: 'explicit-default', explicitSidekick: { provider: 'mock', model: 'sidekick' } } },
      { eventType: 'route.initialization-completed', detail: {} },
    ]), leadId)).toBeUndefined()
    expect(service.pendingInitializationOf(coordinatorWithAudit([]), leadId)).toBeUndefined()
    expect((service.pendingInitializationOf(coordinatorWithAudit([
      { eventType: 'route.initialization-intent', detail: null },
    ]), leadId) as { invalid?: boolean }).invalid).toBe(true)

    const invalidRoutes = service.pendingInitializationOf(coordinatorWithAudit([
      {
        eventType: 'route.initialization-intent',
        detail: {
          sidekickMode: 'explicit-default',
          leadIsDeploymentDefault: true,
          leadInitializationCandidate: null,
          explicitSidekick: { provider: 42, model: 'sidekick-explicit' },
        },
      },
    ]), leadId) as { leadInitializationCandidate?: unknown; explicitSidekick?: unknown; leadIsDeploymentDefault: boolean }
    expect(invalidRoutes.leadInitializationCandidate).toBeUndefined()
    expect(invalidRoutes.explicitSidekick).toBeUndefined()
    expect((invalidRoutes as { invalid?: boolean }).invalid).toBe(true)
    expect((service.pendingInitializationOf(coordinatorWithAudit([
      { eventType: 'route.initialization-intent', detail: { sidekickMode: 'unexpected-mode' } },
    ]), leadId) as { invalid?: boolean }).invalid).toBe(true)
    expect((service.pendingInitializationOf(coordinatorWithAudit([
      { eventType: 'route.initialization-intent', detail: { sidekickMode: 'inherit-effective-lead', leadIsDeploymentDefault: true } },
    ]), leadId) as { invalid?: boolean }).invalid).toBe(true)
  })

  it('never lets tool execution initialize or claim an unbound Fusion root', () => {
    const service = serviceProbe()
    service.coordinatorImpl = coordinatorWithAudit([])
    const agent = {
      session: {
        id: 'lead-unbound-unit',
        header: { agentPreset: FUSION_MODE_ID },
        ownEvents: () => [],
      },
    } as Agent
    expect(() => service.actorOf(agent, 'lead')).toThrow(/no durable role binding/)
  })

  it('refuses Fusion control commands for a Session that is not a Fusion Lead', async () => {
    const service = serviceProbe()
    service.coordinatorImpl = coordinatorWithAudit([])
    const agent = {
      session: {
        id: 'ordinary-control-target',
        header: { agentPreset: 'standard' },
        ownEvents: () => [],
      },
    } as never
    const outcome = await (service as never as { runControlCommand: (agent: never, input: { action: string; args: readonly string[] }, commandId: string) => Promise<{ ok: boolean; text: string }> })
      .runControlCommand(agent, { action: 'status', args: [] }, 'cmd-ordinary')
    expect(outcome.ok).toBe(false)
    expect(outcome.text).toMatch(/only available in the user-visible Fusion Lead Session/u)
  })
})