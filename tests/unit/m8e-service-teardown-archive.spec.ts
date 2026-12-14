/**
 * Archive admission and the withdrawal of an archived Lead's execution.
 *
 * Archiving a Lead must never leave an uncontrolled Sidekick behind. These
 * tests drive the real service through the native archive events the workspace
 * registry dispatches: activity reporting, stop-and-archive, the bounded
 * unarchive republish, and the conservative withdrawal taken when the durable
 * Pause cannot be persisted.
 *
 * @module tests/unit/m8e-service-teardown-archive
 */

import { describe, expect, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FUSION_PROJECTION_RECORD } from '../../packages/host/src/projection.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** Read the last published Fusion projection of one Session. */
function lastProjection(harness: FusionHarness, sessionId: string): FusionProjectionView | undefined {
  const events = harness.eventsOf(sessionId).filter(event => event.type === FUSION_PROJECTION_RECORD)
  const last = events.at(-1)
  return last === undefined ? undefined : last.data as FusionProjectionView
}

/** Invoke one real private method with a crafted receiver. */
function invoke(thisArg: unknown, name: string, ...args: unknown[]): void {
  const method = (thisArg as Record<string, unknown>)[name] as (this: unknown, ...rest: unknown[]) => unknown
  method.call(thisArg, ...args)
}

/** Delay one native boundary without relying on a suite-wide timeout. */
async function settle(ms = 30): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, ms)
  await promise
}

describe('archive activity reporting', () => {
  it('reports nothing for an unknown domain and every live or retained Sidekick otherwise', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-archive-activity')
      // A Session the coordinator does not know has no collaboration at all:
      // the Fusion family must not be added to the native activity list.
      const unknown = await harness.ctx.waterfall('workspace/session-activity',
        { sessionId: 'session-not-a-domain' as SessionId }, async () => [])
      expect(unknown).toEqual([])

      // The durable scope of a real domain is consulting the exact bindings the
      // projection uses. Live and retained Sidekicks keep the archive refused;
      // an ended one and the Lead row do not.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'snapshot') {
            return (leadId: never) => ({
              ...target.snapshot(leadId),
              bindings: [
                { role: 'sidekick', lifecycle: 'live', nativeSessionId: 'sidekick-live' },
                { role: 'sidekick', lifecycle: 'retained', nativeSessionId: 'sidekick-retained' },
                { role: 'sidekick', lifecycle: 'ended', nativeSessionId: 'sidekick-ended' },
                { role: 'lead', lifecycle: 'live', nativeSessionId: 'lead-archive-activity' },
              ],
            })
          }
          return Reflect.get(target, property, receiver)
        },
      })
      const activity = await harness.ctx.waterfall('workspace/session-activity',
        { sessionId: lead.session.id }, async () => [{ kind: 'agent', items: [] }])
      expect(activity).toHaveLength(2)
      expect(activity[0]).toMatchObject({
        kind: 'fusion',
        items: [
          { id: 'sidekick-live', label: 'Fusion Sidekick' },
          { id: 'sidekick-retained', label: 'Fusion Sidekick' },
        ],
      })
      expect(activity[1]).toMatchObject({ kind: 'agent' })

      // A domain whose collaboration row is gone contributes nothing.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'snapshot') return () => ({ ...target.snapshot(lead.session.id as never), collaboration: null })
          return Reflect.get(target, property, receiver)
        },
      })
      expect(await harness.ctx.waterfall('workspace/session-activity',
        { sessionId: lead.session.id }, async () => [])).toEqual([])

      // Without a coordinator the plugin has no Fusion activity authority.
      harness.service['coordinatorImpl'] = null
      expect(await harness.ctx.waterfall('workspace/session-activity',
        { sessionId: lead.session.id }, async () => [{ kind: 'agent', items: [] }]))
        .toEqual([{ kind: 'agent', items: [] }])
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('publishes the projection when the native registry reports the archive was written', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive-written')
      // The publication is content-deduplicated, so the event is observed at the
      // exact seam the native handler calls instead of as a second log record.
      const original = harness.service['publishProjection']
      const calls: string[] = []
      harness.service['publishProjection'] = (sessionId: string) => {
        calls.push(sessionId)
        original.call(harness.service, sessionId)
      }
      await harness.ctx.parallel('workspace/session-archived', { sessionId: lead.session.id })
      expect(calls).toEqual(['lead-archive-written'])
    } finally {
      await harness.dispose()
    }
  })
})

describe('stop-and-archive withdrawal', () => {
  it('withdraws the runtime and refuses later decisions when the durable Pause cannot express a failure', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-archive-null-failure')
      // The failure is real but carries no message. The withdrawal still has to
      // happen and the diagnostic must name a reason instead of `null`.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'pause') {
            return () => ({ persisted: false, alreadyPaused: false, stopped: false, failure: null })
          }
          return Reflect.get(target, property, receiver)
        },
      })
      await harness.ctx.parallel('workspace/session-stop', { sessionId: lead.session.id })
      expect(harness.service['archiveWithdrawn'].has('lead-archive-null-failure')).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('unknown reason'))).toBe(true)
      // The archived Session lost its run-time authority even though no durable
      // latch describes the failure; an explicit Resume later clears it.
      harness.service['held'].set('approval-archive-denied', {
        record: { approvalId: 'approval-archive-denied', leadSessionId: 'lead-archive-null-failure' },
        settle: () => true,
        abort: () => undefined,
      })
      expect(harness.service.decideApproval('lead-archive-null-failure', 'approval-archive-denied', 'token', 'allow-once')).toBe(false)
      // The unpersisted Pause itself also revoked the generation, which is the
      // stronger of the two run-time latches and is what the refusal names.
      expect(harness.service['runtimeRevocationDenial']('lead-archive-null-failure')).toContain('withdrawn at run time')
      harness.service['held'].delete('approval-archive-denied')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('converts a thrown Error and a thrown non-Error into the same conservative withdrawal', async () => {
    for (const thrown of [new Error('pause exploded'), 'plain pause refusal']) {
      const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
      const coordinator = harness.service['coordinatorImpl']!
      try {
        const lead = await harness.createLead('lead-archive-throw')
        harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            if (property === 'pause') return () => { throw thrown }
            return Reflect.get(target, property, receiver)
          },
        })
        await harness.ctx.parallel('workspace/session-stop', { sessionId: lead.session.id })
        expect(harness.service['archiveWithdrawn'].has('lead-archive-throw')).toBe(true)
        const text = thrown instanceof Error ? 'pause exploded' : 'plain pause refusal'
        expect(harness.service.diagnostics.some(line => line.includes(text))).toBe(true)
        // A thrown Pause wrote no run-time revocation, so the archive latch is
        // the authority that explains why execution is gone.
        expect(harness.service['runtimeRevocationDenial']('lead-archive-throw')).toContain('archived Session')
        // No model request may be produced by the archive withdrawal.
        expect(harness.adapter.requests).toHaveLength(0)
      } finally {
        harness.service['coordinatorImpl'] = coordinator
        await harness.dispose()
      }
    }
  })

  it('ignores an archive stop for an unknown domain or without a coordinator', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      // Unknown Session: the snapshot has no collaboration row.
      await harness.ctx.parallel('workspace/session-stop', { sessionId: 'session-archive-unknown' as SessionId })
      expect(harness.service.diagnostics.some(line => line.includes('archived Session'))).toBe(false)
      // No durable authority at all: the plugin must not invent a withdrawal.
      harness.service['coordinatorImpl'] = null
      harness.service['onLeadArchiveStop']('session-archive-unknown')
      expect(harness.service['archiveWithdrawn'].has('session-archive-unknown')).toBe(false)
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('bounded unarchive republish', () => {
  it('keeps retrying while the native archive set still lists the Lead and stops once it clears', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive-retry')
      const registry = { archivedSessionIds: [lead.session.id] }
      harness.ctx.provide('workspaceRegistry' as never, registry as never)
      harness.service.publishProjection('lead-archive-retry')
      await settle()
      expect(lastProjection(harness, 'lead-archive-retry')?.sessionArchived).toBe(true)

      // The native registry dispatches the event before it writes the new set.
      await harness.ctx.parallel('workspace/session-unarchiving', { sessionId: lead.session.id })
      // The first timer publishes while the set still lists the Lead.
      await settle(60)
      expect(lastProjection(harness, 'lead-archive-retry')?.sessionArchived).toBe(true)
      // Clearing the set lets the retry observe the new truth.
      registry.archivedSessionIds = []
      await settle(220)
      expect(lastProjection(harness, 'lead-archive-retry')?.sessionArchived).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('bounds the retry schedule instead of polling an archive set that never clears', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive-stuck')
      harness.ctx.provide('workspaceRegistry' as never, { archivedSessionIds: [lead.session.id] } as never)
      harness.service.publishProjection('lead-archive-stuck')
      await settle()
      await harness.ctx.parallel('workspace/session-unarchiving', { sessionId: lead.session.id })
      // 25 ms + four 150 ms retries, plus slack. The fifth attempt must return.
      await settle(800)
      expect(harness.service['archiveRepublishTimers'].size).toBe(0)
      expect(lastProjection(harness, 'lead-archive-stuck')?.sessionArchived).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('publishes nothing when a queued republish resumes after plugin teardown and publishes normally otherwise', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-archive-resumed-timer')
      const original = harness.service['publishProjection']
      const published: string[] = []
      harness.service['publishProjection'] = (sessionId: string) => {
        published.push(sessionId)
        original.call(harness.service, sessionId)
      }
      // A timer callback can only observe the teardown latch if it resumes after
      // the disposer already cleared the pending set; the real implementation
      // must still refuse to append to a Session the dead fiber no longer owns.
      harness.service['projectionDisposed'] = true
      const deadTimer = setTimeout(() => undefined, 10_000)
      harness.service['archiveRepublishTimers'].add(deadTimer)
      invoke(harness.service, 'republishArchivedSession', 'lead-archive-resumed-timer', 0, deadTimer)
      expect(published).toEqual([])
      expect(harness.service['archiveRepublishTimers'].has(deadTimer)).toBe(false)
      clearTimeout(deadTimer)

      harness.service['projectionDisposed'] = false
      const liveTimer = setTimeout(() => undefined, 10_000)
      harness.service['archiveRepublishTimers'].add(liveTimer)
      invoke(harness.service, 'republishArchivedSession', 'lead-archive-resumed-timer', 0, liveTimer)
      expect(published).toEqual(['lead-archive-resumed-timer'])
      expect(harness.service['archiveRepublishTimers'].has(liveTimer)).toBe(false)
      expect(harness.adapter.requests).toHaveLength(0)
      clearTimeout(liveTimer)
      void lead
    } finally {
      await harness.dispose()
    }
  })

  it('treats an unreadable archive set as unarchived and refuses to schedule after unload', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      await harness.ctx.provide('workspaceRegistry' as never, {
        get archivedSessionIds(): readonly SessionId[] {
          throw new Error('the workspace registry cannot answer')
        },
      } as never)
      expect(harness.service['isLeadArchived']('lead-archive-unreadable')).toBe(false)
      await harness.disposeService()
      // The plugin fiber is gone: a queued publication must not be scheduled.
      harness.service['scheduleArchiveRepublish']('lead-archive-unreadable', 0)
      expect(harness.service['archiveRepublishTimers'].size).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})
