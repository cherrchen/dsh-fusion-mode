/**
 * CMRR UI-DEF-01/05 native control surface (E2).
 *
 * The client renders its compact Pause/Resume controls from the Host projection's
 * `legalActions`, so the Host must offer exactly the actions it would accept: a
 * brand-new domain can be paused, a paused domain can be resumed once its
 * cancellation really converged, and a stopped domain offers neither. A delivered
 * Resume interrupt is a real control handoff and must produce its session card.
 *
 * @module tests/native/cmrr-client
 */

import { describe, expect, it } from 'vitest'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

/** Read one session event payload as a plain record. */
function dataOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

describe('CMRR UI-DEF-01 — the Host offers exactly the legal control actions (E2)', () => {
  it('offers Pause on a new domain and Resume only after the pause really converged', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-ui-def-01')
      const initial = harness.service.projectionOf('lead-ui-def-01')
      expect(initial).not.toBeNull()
      expect(initial!.phase).toBe('idle')
      // A brand-new domain has convergence `idle`; that must not read as frozen.
      expect(initial!.legalActions).toContain('pause')
      expect(initial!.legalActions).not.toContain('resume')
      expect(initial!.legalActions).toContain('stop')

      const paused = await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'cmd-ui-pause')
      expect(paused.ok).toBe(true)
      const during = harness.service.projectionOf('lead-ui-def-01')!
      expect(during.pauseRequested).toBe(true)
      // A paused domain is not frozen: the only legal next control is Resume,
      // and it waits for convergence.
      expect(during.legalActions).not.toContain('pause')
      if (during.convergence !== 'settled') expect(during.legalActions).not.toContain('resume')

      await until(() => harness.service.projectionOf('lead-ui-def-01')?.convergence === 'settled', 'settled pause')
      const settled = harness.service.projectionOf('lead-ui-def-01')!
      expect(settled.phase).toBe('paused')
      expect(settled.legalActions).toContain('resume')
      expect(settled.legalActions).not.toContain('pause')

      const resumed = await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'cmd-ui-resume')
      expect(resumed.ok).toBe(true)
      await until(() => harness.service.projectionOf('lead-ui-def-01')?.pauseRequested === false, 'resumed')
    } finally {
      await harness.dispose()
    }
  })

  it('offers neither Pause nor Resume after a permanent Stop', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-ui-def-01-stop')
      const stopped = await harness.service.runControlCommand(lead, { action: 'stop', args: [] }, 'cmd-ui-stop')
      expect(stopped.ok).toBe(true)
      const face = harness.service.projectionOf('lead-ui-def-01-stop')!
      expect(face.stopRequested).toBe(true)
      expect(face.legalActions).not.toContain('pause')
      expect(face.legalActions).not.toContain('resume')
    } finally {
      await harness.dispose()
    }
  })
})

describe('CMRR UI-DEF-05 — a delivered Resume interrupt publishes exactly one card (E2)', () => {
  it('publishes the interrupt handoff card for the delivered Resume', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('first turn'), textResponse('resumed turn')],
      sidekickPreset: null,
    })
    const id = 'lead-ui-def-05'
    try {
      const lead = await harness.createLead(id)
      ask(lead, 'begin an open user task')
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'first turn settled')
      expect((await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'pause-id')).ok).toBe(true)
      await until(() => harness.service.projectionOf(id)?.convergence === 'settled', 'settled pause')
      expect((await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-id')).ok).toBe(true)
      await until(() => harness.adapter.requests.length === 2 && lead.status === 'idle', 'resumed turn settled')

      const delivered = harness.service.snapshot(id)!.handoffs.filter(handoff => handoff.kind === 'interrupt' && handoff.phase === 'delivered')
      expect(delivered).toHaveLength(1)
      const cards = harness.eventsOf(id).filter(event => event.type === 'plugin:fusion/handoff' && dataOf(event.data).kind === 'interrupt')
      expect(cards).toHaveLength(1)
      expect(String(dataOf(cards[0]!.data).handoffId)).toBe(String(delivered[0]!.handoffId))
      // Publishing the card is presentation only: it re-ran no delivery.
      const handoffIds = harness.eventsOf(id)
        .filter(event => event.type === 'plugin:fusion/handoff')
        .map(event => String(dataOf(event.data).handoffId))
      expect(new Set(handoffIds).size).toBe(handoffIds.length)
      expect(harness.adapter.requests.length).toBe(2)
    } finally {
      await harness.dispose()
    }
  })
})
