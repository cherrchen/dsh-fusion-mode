/**
 * M8-B1 F1-Closure — claimed-input initialization guards.
 *
 * These oracles pin the defensive and recovery branches of the synchronous
 * first-claimed-input initialization that ordinary lifecycle tests do not reach
 * deterministically: a claimed notification without an Agent, an already
 * started turn, a pre-existing pending intent, a malformed intent, a configured
 * `routing.lead` override, and the background deployment-default normalization
 * (coalescing, resolved selection, failure note, validation guards).
 *
 * @module tests/native/m8-b1-f1-claimed-guards
 */

import { describe, expect, it } from 'vitest'
import type { ModelRoute } from '@dsh-fusion-preset/contracts'
import { mountFusionHarness, until } from './support/fusion-harness.ts'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { NewSessionInitializationPlan } from '../../packages/host/src/service.ts'

const DEFAULTS = {
  lead: { provider: 'mock', model: 'mock-lead-default' },
  sidekick: { provider: 'mock', model: 'mock-sidekick-default' },
}

/** Private service surface used only by deterministic guard oracles. */
interface GuardProbe {
  shouldDeferBlankLeadBinding(agent: Agent): boolean
  onLeadInputClaimed(agent: Agent): void
  pendingInitializationOf(coordinator: unknown, leadId: unknown): NewSessionInitializationPlan | undefined
  refreshResolvedDefaults(): void
  validateClaimedInitializationDefaults(plan: NewSessionInitializationPlan): Promise<void>
  resolveSessionRoute(provider: string, model: string, effort: string | undefined, previous: ModelRoute | undefined): Promise<{ selection: ModelRoute } | { error: string }>
}

function probe(harness: { service: unknown }): GuardProbe {
  return harness.service as GuardProbe
}

describe('M8-B1 F1 claimed-input initialization guards', () => {
  it('ignores a claimed notification without an Agent payload', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      harness.ctx.emit('agent/inbox/claimed', {} as never)
      expect(harness.service.diagnostics.join(' ')).not.toContain('could not initialize the Fusion Lead')
    } finally {
      await harness.dispose()
    }
  })

  it('does not defer a Fusion Lead that already started a turn', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      const handle = await harness.ctx.agents.create({
        sessionId: 'guard-started-turn' as never,
        meta: { cwd: harness.workspaceRoot, agentPreset: 'fusion' },
        agentOptions: { provider: 'mock', model: 'mock-lead' },
        setup: (_agentCtx, agent) => {
          agent.session.append('turn/start', { turn: 1 })
        },
      })
      expect(probe(harness).shouldDeferBlankLeadBinding(handle.agent)).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a blank Fusion Lead deferred while an initialization intent is pending', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      const lead = await harness.createLead('guard-pending-defer')
      probe(harness).pendingInitializationOf = () => ({ leadIsDeploymentDefault: false, note: '' })
      expect(probe(harness).shouldDeferBlankLeadBinding(lead)).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('resumes a pending intent at the claimed seam without rewriting it', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      const lead = await harness.createLead('guard-pending-resume')
      probe(harness).pendingInitializationOf = () => ({ leadIsDeploymentDefault: false, note: '', explicitSidekick: { provider: 'mock', model: 'mock-sidekick-frozen' } })
      const coordinator = harness.service.coordinator as unknown as {
        beginLeadSessionInitialization: (...args: never[]) => void
        completeLeadSessionInitialization: (...args: never[]) => void
      }
      const originalBegin = coordinator.beginLeadSessionInitialization
      const originalComplete = coordinator.completeLeadSessionInitialization
      let began = false
      let completed = false
      coordinator.beginLeadSessionInitialization = () => { began = true }
      coordinator.completeLeadSessionInitialization = () => { completed = true }
      try {
        probe(harness).onLeadInputClaimed(lead)
      } finally {
        coordinator.beginLeadSessionInitialization = originalBegin
        coordinator.completeLeadSessionInitialization = originalComplete
      }
      expect(began).toBe(false)
      expect(completed).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects a malformed pending intent at the claimed seam', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      const lead = await harness.createLead('guard-pending-malformed')
      probe(harness).pendingInitializationOf = () => ({ leadIsDeploymentDefault: false, note: '', invalid: true })
      expect(() => probe(harness).onLeadInputClaimed(lead)).toThrow(/initialization intent is incomplete or malformed/u)
    } finally {
      await harness.dispose()
    }
  })

  it('uses a configured routing.lead override in the synchronous plan', async () => {
    const harness = await mountFusionHarness({
      script: [],
      deferLeadInitialization: true,
      routing: { lead: { provider: 'mock', model: 'mock-lead-route' } },
      defaults: { sidekick: DEFAULTS.sidekick },
    })
    try {
      const lead = await harness.createLead('guard-routing-lead')
      await harness.initializeLead(lead)
      expect(lead.model.current()).toMatchObject({ model: 'mock-lead-route' })
    } finally {
      await harness.dispose()
    }
  })

  it('coalesces background normalization, records its failure and guards validation', async () => {
    const harness = await mountFusionHarness({ script: [], defaults: DEFAULTS, deferLeadInitialization: true })
    try {
      const refreshing = () => (harness.service as unknown as { resolvedDefaultsRefreshing: boolean }).resolvedDefaultsRefreshing
      // The second call runs while the first refresh is in flight.
      probe(harness).refreshResolvedDefaults()
      probe(harness).refreshResolvedDefaults()
      await until(() => refreshing() === false, 'the startup normalization to settle', 30_000)
      // A ready registry resolves the normal selections (adapter registered).
      probe(harness).refreshResolvedDefaults()
      await until(() => refreshing() === false, 'the resolved normalization', 30_000)
      const originalResolve = probe(harness).resolveSessionRoute.bind(probe(harness))
      probe(harness).resolveSessionRoute = async () => { throw new Error('injected validation failure') }
      try {
        probe(harness).refreshResolvedDefaults()
        await until(() => harness.service.diagnostics.join(' ').includes('could not normalize the deployment defaults'), 'the normalization failure note', 30_000)
        await probe(harness).validateClaimedInitializationDefaults({ leadIsDeploymentDefault: true, leadInitializationCandidate: { model: 'mock-lead-no-provider' } as never, note: '' })
        await probe(harness).validateClaimedInitializationDefaults({ leadIsDeploymentDefault: true, leadInitializationCandidate: { provider: 'mock', model: 'mock-lead-default' }, explicitSidekick: { provider: 'mock', model: 'mock-sidekick-default' }, note: '' })
      } finally {
        probe(harness).resolveSessionRoute = originalResolve
      }
      expect(harness.service.diagnostics.join(' ')).toContain('could not validate the deployment defaults of a new Fusion Session')
      // Storage-unavailable composition: the creation hook must not defer.
      const degraded = await mountFusionHarness({ script: [], databasePath: '/dev/null/fusion-guard.sqlite' })
      try {
        const ordinary = await degraded.ctx.agents.create({
          sessionId: 'guard-degraded' as never,
          meta: { cwd: degraded.workspaceRoot },
          agentOptions: { provider: 'mock', model: 'mock-lead' },
        })
        expect(probe(degraded).shouldDeferBlankLeadBinding(ordinary.agent)).toBe(false)
      } finally {
        await degraded.dispose()
      }
    } finally {
      await harness.dispose()
    }
  })
})
