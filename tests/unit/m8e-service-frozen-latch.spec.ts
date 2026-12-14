/**
 * Frozen-domain oracle for the uncertainty latch (E-06 WO-04/N2).
 *
 * `freezeUncertain` is the last-resort path when even the durable uncertainty
 * record cannot be written. The process must keep the domain frozen in memory
 * instead of reporting a successful freeze, and every Fusion business tool of
 * that domain must be refused before its body runs — including an outer
 * `run_code` program, which is where a model-supplied tool call actually
 * executes.
 *
 * @module tests/unit/m8e-service-frozen-latch
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { ask, mountFusionHarness, nativeProbeTool, until, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

/** The exact admission refusal a frozen domain must produce. */
const FROZEN_DENIAL = 'an unknown native effect could not be persisted for this collaboration domain; it is frozen until the host is restarted'

/** Service seams this oracle drives directly. */
interface FrozenSeams {
  freezeUncertain(leadSessionId: unknown, write: () => Promise<void>): Promise<void>
  executionDenial(agent: Agent, toolName?: string): string | undefined
}

describe('uncertainty freeze fail-closed latch', () => {
  it('keeps the domain frozen in process and never runs a Fusion tool body after the durable write failed', async () => {
    const probe = { calls: [] as unknown[] }
    const harness: FusionHarness = await mountFusionHarness({
      script: [
        toolCallResponse('call-frozen', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'FROZEN' })",
          description: 'frozen program',
        }),
        textResponse('turn settled after the refusal'),
      ],
      fixtureTools: [nativeProbeTool(probe)],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-frozen-latch')
      const seams = harness.service as unknown as FrozenSeams

      // The production latch path: the durable uncertainty write rejects.
      await seams.freezeUncertain(brandAs<'LeadSessionId'>('lead-frozen-latch'), async () => {
        throw new Error('injected: durable uncertainty write failed')
      })

      // The refusal is the frozen rule, not a leftover of native cancellation.
      expect(seams.executionDenial(lead, 'run_code')).toBe(FROZEN_DENIAL)
      expect(seams.executionDenial(lead)).toBe(FROZEN_DENIAL)
      expect(harness.service.diagnostics.some(line => line.includes('could not persist an uncertain effect'))).toBe(true)

      // An ordinary Session is not collateral damage of one domain's freeze.
      const ordinary = await harness.createOrdinary('ordinary-frozen-neighbour')
      expect(seams.executionDenial(ordinary, 'run_code')).toBeUndefined()

      ask(lead, 'run the probe')
      await until(() => lead.status === 'idle' && harness.adapter.requests.length >= 2, 'refused turn settled')
      // The tool body never ran: the outer program was refused before the PTC
      // executor could start it.
      expect(probe.calls).toHaveLength(0)
      // The latch is process-local: the durable domain still describes an
      // executable collaboration with no stop/pause latch written.
      expect(harness.service.snapshot('lead-frozen-latch')!.collaboration!.stopRequested).toBe(false)
      expect(harness.service.snapshot('lead-frozen-latch')!.collaboration!.pauseRequested).toBe(false)
    } finally {
      await harness.dispose()
    }
  })
})
