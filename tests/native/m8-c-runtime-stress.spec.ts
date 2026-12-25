/**
 * M8-C — bounded runtime resource stress (E2).
 *
 * Runs repeated real turns across several Lead domains and then exercises
 * Agent disposal and a plugin unload/reinstall. The assertions are about
 * logical ownership (map/set sizes and the evidence buckets the Host actually
 * holds), not about RSS: a heap curve alone cannot prove a leak or a release.
 *
 * @module tests/native/m8-c-runtime-stress
 */
import { describe, expect, it } from 'vitest'
import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

/** Process-local maps whose ownership this stress audit checks. */
interface RuntimeInternals {
  readonly guarded: Set<string>
  readonly nativeDelegationRestriction: Map<Agent, () => void>
  readonly activeLeadSignals: Map<string, unknown>
  readonly taskDecisionTurns: Map<string, number>
  readonly pendingAsks: Map<string, unknown>
  readonly stoppedLeadHolds: Map<string, unknown>
  readonly pendingStoppedLeadHolds: Set<string>
  readonly statsAggregates: Map<string, unknown>
  readonly statsSignatures: Map<string, string>
  readonly statsFoldGeneration: Map<string, number>
  readonly lastProjection: Map<string, string>
  readonly coordinator: { readonly taskDecisionCache: Map<string, unknown> }
}

/** Read the service's process-local ownership maps. */
function internalsOf(service: DshFusionPresetService): RuntimeInternals {
  return service as unknown as RuntimeInternals
}

describe('M8-C runtime resource stress (E2)', () => {
  it('keeps per-turn and per-domain runtime state bounded across repeated real turns', async () => {
    const script = Array.from({ length: 60 }, (_value, index) => textResponse('turn ' + index))
    const harness = await mountFusionHarness({
      script,
      sidekickPreset: null,
      fixtureTools: [defineTool({
        name: 'subagent',
        description: 'stand-in native delegation tool',
        parameters: {},
        output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
        execute: () => Promise.resolve('ok'),
      })],
    })
    try {
      const leads = [await harness.createLead('lead-stress-a'), await harness.createLead('lead-stress-b'), await harness.createLead('lead-stress-c')]
      const before = process.memoryUsage().heapUsed
      for (let round = 0; round < 5; round += 1) {
        for (const [index, lead] of leads.entries()) {
          const expected = harness.adapter.requests.length + 1
          ask(lead, 'stress round ' + round + ' lead ' + index)
          await until(() => harness.adapter.requests.length >= expected, 'stress turn', 30_000)
          await until(() => lead.status === 'idle', 'stress turn idle', 30_000)
        }
      }
      const internals = internalsOf(harness.service)
      // No turn-scoped state survives its turn.
      expect(internals.activeLeadSignals.size).toBe(0)
      expect(internals.taskDecisionTurns.size).toBe(0)
      expect(internals.pendingAsks.size).toBe(0)
      expect(internals.stoppedLeadHolds.size).toBe(0)
      expect(internals.pendingStoppedLeadHolds.size).toBe(0)
      // Per-domain state is one entry per domain, not one per turn.
      expect(internals.coordinator.taskDecisionCache.size).toBeLessThanOrEqual(3)
      expect(internals.statsAggregates.size).toBeLessThanOrEqual(3)
      expect(internals.statsSignatures.size).toBeLessThanOrEqual(3)
      expect(internals.statsFoldGeneration.size).toBeLessThanOrEqual(3)
      expect(internals.lastProjection.size).toBe(3)
      // One capability restriction per live Fusion Agent, no duplicates.
      expect(internals.nativeDelegationRestriction.size).toBe(3)
      expect(internals.guarded.size).toBeLessThanOrEqual(3)
      expect(harness.service.evidence.sessionCount()).toBe(0)
      const heapGrowth = process.memoryUsage().heapUsed - before
      // Repeated turns must not retain a per-turn object graph; the exact heap
      // is environment-dependent, so the bound is deliberately generous.
      expect(heapGrowth).toBeLessThan(64 * 1024 * 1024)
    } finally {
      await harness.dispose()
    }
  }, 180_000)

  it('releases Agent-scoped restrictions and runtime ownership across dispose, unload and reinstall', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('lifecycle')],
      sidekickPreset: null,
      fixtureTools: [defineTool({
        name: 'subagent',
        description: 'stand-in native delegation tool',
        parameters: {},
        output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
        execute: () => Promise.resolve('ok'),
      })],
    })
    let handle: AgentHandle | undefined
    try {
      handle = await harness.createLeadHandle('lead-stress-lifecycle')
      await harness.initializeLead(handle.agent)
      const ordinary = await harness.createOrdinary('ordinary-stress-lifecycle')
      const internals = internalsOf(harness.service)
      expect(internals.nativeDelegationRestriction.size).toBe(1)
      expect(internals.guarded.size).toBe(1)
      await handle.dispose()
      handle = undefined
      // The disposed Agent's Context-scoped ownership records are gone; a
      // resumed Agent must install a fresh restriction and guard.
      expect(internals.nativeDelegationRestriction.size).toBe(0)
      expect(internals.guarded.size).toBe(0)
      const resumed = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-stress-lifecycle' as never,
        agentOptions: { provider: harness.adapter.providerName, model: 'mock-lead' },
      })
      expect(internals.nativeDelegationRestriction.size).toBe(1)
      expect(internals.guarded.size).toBe(1)

      await harness.disposeService()
      expect(internals.nativeDelegationRestriction.size).toBe(0)
      expect(harness.service.evidence.sessionCount()).toBe(0)
      expect(internals.statsAggregates.size).toBe(0)
      expect(internals.lastProjection.size).toBe(0)

      await harness.ctx.plugin(DshFusionPresetService, { databasePath: harness.databasePath })
      const installed = internalsOf(harness.ctx.dshFusionPreset)
      expect(installed.nativeDelegationRestriction.size).toBe(1)
      expect(installed.guarded.size).toBeLessThanOrEqual(1)
      // The ordinary Session was never restricted in either instance.
      expect(installed.nativeDelegationRestriction.has(ordinary)).toBe(false)
      void resumed
    } finally {
      if (handle !== undefined) await handle.dispose().catch(() => {})
      await harness.dispose()
    }
  }, 120_000)
})
