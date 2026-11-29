/**
 * PF-08: native event scoping of the Fusion evidence streams (E2).
 *
 * The host must index a tool event only when the emitting Session belongs to a
 * Fusion collaboration domain. An ordinary (non-Fusion) Session runs its own
 * PTC programs against the same host process; its events are real native
 * evidence for that Session, but they must never enter a Fusion-derived cache or
 * detector, where they would corrupt equivalent-failure and ping-pong counting.
 *
 * The derived M1 cache is proven to stay scoped by reading it through the
 * service: the ordinary Session produced real `tool/ptc-dispatch*` events and the
 * cache still holds none of them, while a Fusion Session's identical program is
 * indexed.
 *
 * @module tests/native/m6-pf08
 */

import { describe, expect, it } from 'vitest'
import { ask, mountFusionHarness, nativeProbeTool, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

describe('PF-08 native event scoping (E2)', () => {
  it('keeps ordinary Session PTC events out of the Fusion evidence streams', async () => {
    const record = { calls: [] as unknown[] }
    const harness = await mountFusionHarness({
      script: [
        // 1. an ordinary Session runs a real PTC program
        toolCallResponse('ordinary-program', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'ORDINARY-SCOPE' })",
          description: 'ordinary native program',
        }),
        textResponse('ordinary session finished'),
        // 2. a Fusion Lead runs the same program
        toolCallResponse('fusion-program', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'FUSION-SCOPE' })",
          description: 'fusion native program',
        }),
        textResponse('fusion session finished'),
      ],
      fixtureTools: [nativeProbeTool(record)],
    })
    try {
      const ordinary = await harness.createOrdinary('ordinary-scope-session')
      ask(ordinary, 'run the native probe as an ordinary session')
      await until(() => record.calls.length === 1, 'the ordinary native tool executed')
      await until(() => ordinary.status === 'idle', 'the ordinary Session settled')

      // The ordinary Session really emitted the inner PTC dispatch events.
      const ordinaryDispatches = harness.eventsOf('ordinary-scope-session').filter(event =>
        event.type === 'tool/ptc-dispatch-start' || event.type === 'tool/ptc-dispatch')
      expect(ordinaryDispatches.length).toBeGreaterThan(0)
      // Not one of them reached the Fusion-derived cache.
      expect(harness.service.evidenceRecords('ordinary-scope-session')).toHaveLength(0)

      const lead = await harness.createLead('lead-scope-session')
      ask(lead, 'run the native probe as a Fusion Lead')
      await until(() => record.calls.length === 2, 'the Fusion native tool executed')
      await until(() => lead.status === 'idle', 'the Fusion Lead settled')

      // A Session that is part of a collaboration domain is still indexed.
      const fused = harness.service.evidenceRecords('lead-scope-session')
      expect(fused.length).toBeGreaterThan(0)
      expect(fused.every(entry => entry.sessionId === 'lead-scope-session')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
