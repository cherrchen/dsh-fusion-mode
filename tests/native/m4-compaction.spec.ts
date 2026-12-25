/**
 * Native Compaction retention (E2).
 *
 * Compaction is the shipped DSH backend, mounted into the real testkit
 * composition: real session log, real token meter, real summarizer request
 * served by the scripted provider. Nothing is simulated — the assertions read
 * the durable event stream, and the transcript requirement is that the Session
 * identity survives while the early material is still queryable.
 *
 * @module tests/native/m4-compaction.spec
 */

import { describe, expect, it } from 'vitest'
import { FUSION_MODE_ID } from '@dsh-fusion-preset/contracts'
import { mountFusionHarness, ask, until, nativeProbeTool } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** One scripted `run_code` call carrying the given program. */
function runCode(code: string, description: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse('call-run-code-' + description, 'run_code', { code, description })
}

/** Count one durable event type of one Session. */
function count(sessionId: string, type: string, harness: Awaited<ReturnType<typeof mountFusionHarness>>): number {
  return harness.eventsOf(sessionId).filter(event => event.type === type).length
}

describe('native compaction retains evidence and identity', () => {
  it('compacts a Lead Session and keeps its early evidence queryable', async () => {
    const harness = await mountFusionHarness({
      compaction: true,
      script: [
        runCode("return await tools.collab_communicate({ content: 'EARLY-CANARY-FACT' })", 'record a fact'),
        textResponse('recorded'),
        textResponse('summary of the earlier work'),
        textResponse('after compaction'),
      ],
    })
    try {
      const lead = await harness.createLead('lead-compact')
      ask(lead, 'record the canary fact')
      await until(() => harness.adapter.requests.length >= 2, 'the post-tool request')
      const sessionId = String(lead.session.id)
      expect(lead.session.header.agentPreset).toBe(FUSION_MODE_ID)

      const before = count(sessionId, 'compaction/start', harness)
      const result = await harness.compact(lead)
      expect(result).not.toBeNull()
      expect(count(sessionId, 'compaction/start', harness)).toBeGreaterThan(before)
      expect(count(sessionId, 'compaction/end', harness)).toBeGreaterThan(0)
      // The Agent keeps its identity: compaction never replaces the Session.
      expect(String(lead.session.id)).toBe(sessionId)

      // The early communication is still readable from the durable store.
      const snapshot = harness.service.snapshot('lead-compact')
      expect(snapshot?.communications.some(record => record.content.includes('EARLY-CANARY-FACT'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
  it('compacts a Sidekick Session inside its batch and keeps the batch evidence', async () => {
    const probe: { calls: unknown[] } = { calls: [] }
    const leadDelegate = runCode([
      "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'probe the workspace' })",
    ].join('\n'), 'delegate')
    const childWork = runCode([
      "await tools.fixture_native_probe({ value: 'SIDEKICK-CANARY' })",
      "return await tools.collab_handoff({ kind: 'complete', message: 'probe finished' })",
    ].join('\n'), 'child')
    const harness = await mountFusionHarness({
      compaction: true,
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      fixtureTools: [nativeProbeTool(probe)],
      script: [leadDelegate, childWork, textResponse('sidekick summary'), textResponse('lead reviews')],
    })
    try {
      const lead = await harness.createLead('lead-sidekick-compact')
      ask(lead, 'delegate the probe')
      await until(() => harness.service.snapshot('lead-sidekick-compact')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'completion delivered')
      const snapshot = harness.service.snapshot('lead-sidekick-compact')!
      const sidekickSessionId = String(snapshot.batches[0]!.sidekickSessionId)
      // The retained Sidekick Session is resumed through the same native seam the
      // host uses for a same-batch return, which makes it idle without running a
      // turn; compaction then runs against its real, existing history.
      const resumed = await harness.ctx.agents.resume({ resumeSessionId: sidekickSessionId as never })
      try {
        const result = await harness.compact(resumed.agent)
        expect(result).not.toBeNull()
        expect(count(sidekickSessionId, 'compaction/start', harness)).toBeGreaterThan(0)
        expect(count(sidekickSessionId, 'compaction/end', harness)).toBeGreaterThan(0)
        // Compaction keeps the Sidekick Session identity.
        expect(String(resumed.agent.session.id)).toBe(sidekickSessionId)
      } finally {
        await resumed.dispose()
      }
      const after = harness.service.snapshot('lead-sidekick-compact')!
      expect(String(after.batches[0]!.sidekickSessionId)).toBe(sidekickSessionId)
    } finally {
      await harness.dispose()
    }
  })
})
