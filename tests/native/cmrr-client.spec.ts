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

import { describe, expect, it, vi } from 'vitest'
import * as projection from '../../packages/host/src/projection.ts'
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
      // Each durable phase publishes exactly once, ending at `delivered` — the
      // card shows the honest phase progression rather than one synthetic row.
      const phases = cards.map(card => String(dataOf(card.data).phase))
      expect(phases.at(-1)).toBe('delivered')
      expect(new Set(phases).size).toBe(phases.length)
      expect(String(dataOf(cards.at(-1)!.data).handoffId)).toBe(String(delivered[0]!.handoffId))
      // Publishing the card is presentation only: it re-ran no delivery.
      expect(harness.adapter.requests.length).toBe(2)
    } finally {
      await harness.dispose()
    }
  })
})

describe('CMRR UI-DEF-07 — a revoked domain never advertises or accepts Resume (E2)', () => {
  it('keeps Resume out of legalActions and refuses the trusted command after a failed durable Pause', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const coordinator = harness.service.coordinator
    if (coordinator === null) throw new Error('the production coordinator must be mounted')
    const originalPause = coordinator.pause
    try {
      const lead = await harness.createLead('lead-ui-def-07')
      // The durable Pause write fails: the process withdraws the domain's
      // run-time execution authority because the stale rows still look
      // executable.
      coordinator.pause = () => ({
        persisted: false,
        alreadyPaused: false,
        stopped: false,
        authority: null,
        liveActivations: [],
        failure: 'injected: the durable Pause could not be persisted',
      })
      expect(harness.service.pause('lead-ui-def-07', 'user pause').persisted).toBe(false)
      expect(harness.service.diagnostics.some(line => line.includes('withdrew the execution authority'))).toBe(true)

      // Storage returns and a second Pause converges to a genuinely paused and
      // settled domain — every durable fact would now admit a Resume.
      coordinator.pause = originalPause
      expect(harness.service.pause('lead-ui-def-07', 'user pause').persisted).toBe(true)
      await until(() => harness.service.projectionOf('lead-ui-def-07')?.convergence === 'settled', 'settled pause')
      const face = harness.service.projectionOf('lead-ui-def-07')!
      expect(face.phase).toBe('paused')
      // The revoked run-time authority still refuses: Resume is never
      // advertised on a domain whose revocation has not been restarted away.
      expect(face.legalActions).not.toContain('resume')

      // A trusted Resume is refused with the revocation reason and writes
      // nothing: no interrupt handoff, no effect, no model request.
      const resumed = harness.service.resume('lead-ui-def-07', 'trusted resume')
      expect(resumed.resumed).toBe(false)
      expect(resumed.reason).toMatch(/execution authority.*withdrawn/)
      const refused = await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'cmd-ui-def-07-resume')
      expect(refused.ok).toBe(false)
      const snapshot = harness.service.snapshot('lead-ui-def-07')!
      expect(snapshot.handoffs.filter(handoff => handoff.kind === 'interrupt')).toHaveLength(0)
      expect(snapshot.effects.filter(effect => effect.effectType === 'interrupt')).toHaveLength(0)
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      coordinator.pause = originalPause
      await harness.dispose()
    }
  })
})

describe('CMRR UI-F8 — the durable Session log is the handoff card authority (E2)', () => {
  it('republishes a card whose append failed, exactly once and with zero business side effects', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('first turn'), textResponse('resumed turn')],
      sidekickPreset: null,
    })
    const id = 'lead-ui-f8-reconcile'
    let failAppend = true
    const original = projection.appendFusionHandoff
    const spy = vi.spyOn(projection, 'appendFusionHandoff').mockImplementation((session, event) => {
      if (failAppend) throw new Error('injected: the card append could not persist')
      original(session, event)
    })
    const cardsOf = () => harness.eventsOf(id).filter(event => event.type === 'plugin:fusion/handoff')
    try {
      const lead = await harness.createLead(id)
      ask(lead, 'begin an open user task')
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'first turn settled')
      expect((await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'pause-f8')).ok).toBe(true)
      await until(() => harness.service.projectionOf(id)?.convergence === 'settled', 'settled pause')
      expect((await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-f8')).ok).toBe(true)
      await until(() => harness.adapter.requests.length === 2 && lead.status === 'idle', 'resumed turn settled')

      // The durable interrupt and its confirmed effect exist; every legitimate
      // trigger failed to append the card while the seam was broken.
      const snapshot = harness.service.snapshot(id)!
      const delivered = snapshot.handoffs.filter(handoff => handoff.kind === 'interrupt' && handoff.phase === 'delivered')
      expect(delivered).toHaveLength(1)
      expect(snapshot.effects.filter(effect => effect.effectType === 'interrupt' && effect.state === 'confirmed')).toHaveLength(1)
      expect(cardsOf()).toHaveLength(0)
      expect(harness.adapter.requests.length).toBe(2)

      // A legitimate projection sync during the outage retries — and fails —
      // without writing anything.
      const notesBefore = harness.service.diagnostics.filter(line => line.includes('handoff event card')).length
      harness.service.publishProjection(id)
      await until(() => harness.service.diagnostics.filter(line => line.includes('handoff event card')).length > notesBefore, 'the failed card append is noted')
      expect(cardsOf()).toHaveLength(0)

      // Once the seam recovers, the next sync republishes exactly one card with
      // the durable identity and phase.
      failAppend = false
      harness.service.publishProjection(id)
      await until(() => cardsOf().length === 1, 'the missing card is republished')
      const handoffId = String(delivered[0]!.handoffId)
      expect(String(dataOf(cardsOf()[0]!.data).handoffId)).toBe(handoffId)
      expect(String(dataOf(cardsOf()[0]!.data).phase)).toBe('delivered')

      // Further syncs — including a direct publish of the same handoff — never
      // duplicate the card and never touch business state.
      const effects = JSON.stringify(harness.service.snapshot(id)!.effects.map(effect => [String(effect.effectId), effect.state]))
      harness.service.publishProjection(id)
      harness.service.publishProjection(id)
      harness.service.publishHandoff(id, handoffId)
      await until(() => harness.adapter.requests.length === 2 && lead.status === 'idle', 'syncs settled')
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(cardsOf()).toHaveLength(1)
      expect(harness.adapter.requests.length).toBe(2)
      expect(JSON.stringify(harness.service.snapshot(id)!.effects.map(effect => [String(effect.effectId), effect.state]))).toBe(effects)
      expect(harness.service.snapshot(id)!.handoffs).toHaveLength(1)
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  })

  it('does not duplicate a card whose append threw after the durable write', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('first turn'), textResponse('resumed turn')],
      sidekickPreset: null,
    })
    const id = 'lead-ui-f8-afterwrite'
    let throwAfterWrite = true
    const original = projection.appendFusionHandoff
    // The record reaches the log and only the caller observes a throw: the next
    // scan must see the durable record instead of trusting a process cache that
    // never learned about it.
    const spy = vi.spyOn(projection, 'appendFusionHandoff').mockImplementation((session, event) => {
      original(session, event)
      if (throwAfterWrite) throw new Error('injected: the card append threw after the durable write')
    })
    const cardsOf = () => harness.eventsOf(id).filter(event => event.type === 'plugin:fusion/handoff')
    try {
      const lead = await harness.createLead(id)
      ask(lead, 'begin an open user task')
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'first turn settled')
      expect((await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'pause-f8b')).ok).toBe(true)
      await until(() => harness.service.projectionOf(id)?.convergence === 'settled', 'settled pause')
      expect((await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-f8b')).ok).toBe(true)
      await until(() => harness.adapter.requests.length === 2 && lead.status === 'idle', 'resumed turn settled')

      const snapshot = harness.service.snapshot(id)!
      const delivered = snapshot.handoffs.filter(handoff => handoff.kind === 'interrupt' && handoff.phase === 'delivered')
      expect(delivered).toHaveLength(1)
      expect(harness.service.diagnostics.some(line => line.includes('handoff event card'))).toBe(true)
      // Every persisted write stayed on the log: one card per published phase
      // of the same handoff identity — committed, then delivered.
      expect(cardsOf().map(card => String(dataOf(card.data).phase))).toEqual(['committed', 'delivered'])
      expect(new Set(cardsOf().map(card => String(dataOf(card.data).handoffId))).size).toBe(1)

      // Reconciliation reads the durable record and never appends a phase the
      // log already holds — neither through a sync nor the direct publish path.
      throwAfterWrite = false
      const handoffId = String(delivered[0]!.handoffId)
      harness.service.publishProjection(id)
      harness.service.publishHandoff(id, handoffId)
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(cardsOf()).toHaveLength(2)
      expect(harness.adapter.requests.length).toBe(2)
    } finally {
      spy.mockRestore()
      await harness.dispose()
    }
  })
})
