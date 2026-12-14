/**
 * M7-IRF native archive admission (E2).
 *
 * rc.5 has no Session delete operation; it archives Sessions. The Fusion plugin
 * reports its own live work to the native archive admission so a plain archive
 * of a Lead with a running Sidekick is refused with a real reason, withdraws its
 * execution on a stop-and-archive, and refuses Fusion controls after archival.
 * The native workspace service is not mounted in the testkit, so these tests
 * drive the same public events the workspace registry dispatches.
 *
 * @module tests/native/m7-archive
 */

import { describe, expect, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'
import { FUSION_PROJECTION_RECORD } from '../../packages/host/src/projection.ts'

/** Read the last published Fusion projection of one Session. */
function lastProjection(harness: Awaited<ReturnType<typeof mountFusionHarness>>, sessionId: string): Record<string, unknown> | undefined {
  const events = harness.eventsOf(sessionId).filter(event => event.type === FUSION_PROJECTION_RECORD)
  const last = events.at(-1)
  return last === undefined ? undefined : last.data as Record<string, unknown>
}

describe('M7-IRF native archive admission (E2)', () => {
  it('reports no Fusion activity for an idle domain and refuses controls after archival', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead idle')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive')
      ask(lead, 'hello')
      await until(() => harness.adapter.requests.length === 1, 'lead request', 30_000)
      await until(() => lastProjection(harness, String(lead.session.id)) !== undefined, 'published projection', 30_000)

      // An idle domain runs nothing: a plain archive must not be refused for it.
      const activity = await harness.ctx.waterfall('workspace/session-activity',
        { sessionId: lead.session.id }, async () => [])
      expect(activity).toEqual([])

      // The native workspace registry is the archive authority; a Session it
      // lists is refused here before any control transaction runs.
      harness.ctx.provide('workspaceRegistry' as never, { archivedSessionIds: [lead.session.id] } as never)
      harness.service.publishProjection(String(lead.session.id))
      await until(() => lastProjection(harness, String(lead.session.id))?.sessionArchived === true, 'archived projection', 30_000)
      const refusal = await harness.service.runControlCommand(lead, { action: 'status', args: [] }, 'cmd-archived-status')
      expect(refusal.ok).toBe(false)
      expect(refusal.text).toContain('archived')
    } finally {
      await harness.dispose()
    }
  })

  it('withdraws execution through the durable Pause transaction on a stop-and-archive', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead one'), textResponse('lead two')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive-stop')
      ask(lead, 'first')
      await until(() => harness.adapter.requests.length === 1, 'lead first request', 30_000)
      await until(() => lastProjection(harness, String(lead.session.id)) !== undefined, 'published projection', 30_000)

      // The native archive flow dispatches this after the durable archive write.
      await harness.ctx.parallel('workspace/session-stop', { sessionId: lead.session.id as SessionId })
      await until(() => lastProjection(harness, String(lead.session.id))?.pauseRequested === true, 'paused projection', 30_000)
      const status = await harness.service.runControlCommand(lead, { action: 'status', args: [] }, 'cmd-archived-status')
      expect(status.ok).toBe(true)
      expect(status.text.toLowerCase()).toContain('paused')
    } finally {
      await harness.dispose()
    }
  })

  it('clears the archived projection shortly after an unarchive request', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead idle')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-unarchive')
      ask(lead, 'hello')
      await until(() => harness.adapter.requests.length === 1, 'lead request', 30_000)
      const sessionId = String(lead.session.id)
      const registry = { archivedSessionIds: [lead.session.id] }
      harness.ctx.provide('workspaceRegistry' as never, registry as never)
      harness.service.publishProjection(sessionId)
      await until(() => lastProjection(harness, sessionId)?.sessionArchived === true, 'archived projection', 30_000)

      // The native registry dispatches the unarchive event BEFORE the durable
      // set changes; the bounded republish must still clear the client state.
      registry.archivedSessionIds = []
      await harness.ctx.parallel('workspace/session-unarchiving', { sessionId: lead.session.id as SessionId })
      await until(() => lastProjection(harness, sessionId)?.sessionArchived === false, 'unarchived projection', 10_000)
      // The published value itself must carry the cleared transition, not merely
      // stop satisfying the archived predicate.
      expect(lastProjection(harness, sessionId)?.sessionArchived).toBe(false)
      expect(lastProjection(harness, sessionId)?.present).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
