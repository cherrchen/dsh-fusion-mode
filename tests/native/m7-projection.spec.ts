/**
 * Structured Fusion projection under the real native testkit (M7-A1, E2).
 *
 * The Host publishes the durable collaboration view as a Session projection and
 * mirrors it into a log-only plugin record; the projection key folds those
 * records. These tests prove the lifecycle the browser relies on: initial
 * subscription, incremental update, whole-value rebuild from the durable log,
 * per-Lead isolation and rejection of a malformed/foreign record.
 *
 * @module tests/native/m7-projection
 */

import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appendPluginRecord } from '@deepseek-ai/dsh-session'
import { assembledText, mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

describe('M7-A1 structured projection (E2)', () => {
  it('publishes an initial view and updates it incrementally', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead handled it')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-projection')
      await until(() => harness.service.projectionOf('lead-projection')?.present === true, 'initial projection', 30_000)
      const initial = harness.service.projectionOf('lead-projection')!
      expect(initial.leadSessionId).toBe('lead-projection')
      expect(initial.schemaVersion).toBe(1)
      expect(initial.legalActions).toContain('status')
      const initialVersion = initial.stateVersion
      expect(initial.stopRequested).toBe(false)

      ask(lead, 'do the projected task')
      await until(() => harness.service.projectionOf('lead-projection')!.userTaskId !== null, 'the user task in the projection', 30_000)
      const afterTask = harness.service.projectionOf('lead-projection')!
      expect(afterTask.present).toBe(true)
      expect(afterTask.stateVersion).toBeGreaterThan(initialVersion)
      expect(afterTask.phase).not.toBe('idle')

      // The durable record is the whole value: a rebuilt fold sees the same view.
      const durable = [...harness.eventsOf('lead-projection')].filter(event => event.type === 'plugin:fusion/projection')
      expect(durable.length).toBeGreaterThan(0)
      const published = durable.at(-1)!.data as { stateVersion: number; userTaskId: string | null }
      expect(published.stateVersion).toBe(afterTask.stateVersion)
      expect(published.userTaskId).toBe(afterTask.userTaskId)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps two Lead domains isolated', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('first'), textResponse('second')], sidekickPreset: null })
    try {
      const first = await harness.createLead('lead-one')
      const second = await harness.createLead('lead-two')
      ask(first, 'task one')
      await until(() => harness.service.projectionOf('lead-one')!.userTaskId !== null, 'first domain task', 30_000)
      const one = harness.service.projectionOf('lead-one')!
      const two = harness.service.projectionOf('lead-two')!
      expect(one.leadSessionId).toBe('lead-one')
      expect(two.leadSessionId).toBe('lead-two')
      expect(two.present).toBe(true)
      // Booting the second Lead never imports the first domain's task state.
      expect(two.userTaskId).toBeNull()
      expect(await (async () => { ask(second, 'task two'); await until(() => harness.service.projectionOf('lead-two')!.userTaskId !== null, 'second domain task', 30_000); return harness.service.projectionOf('lead-two')!.userTaskId })())
        .not.toBe(one.userTaskId)
    } finally {
      await harness.dispose()
    }
  })

  it('ignores a malformed recorded view instead of trusting it', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('handled')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-projection-guard')
      await until(() => harness.service.projectionOf('lead-projection-guard')?.present === true, 'initial projection', 30_000)
      const before = harness.service.projectionOf('lead-projection-guard')!
      // A record that claims a different schema version must not replace the fold.
      appendPluginRecord(lead.session, 'plugin:fusion/projection', { schemaVersion: 99, present: true, leadSessionId: 'forged' })
      await new Promise(resolve => setTimeout(resolve, 20))
      const after = harness.service.projectionOf('lead-projection-guard')!
      expect(after.leadSessionId).toBe(before.leadSessionId)
      expect(after.schemaVersion).toBe(1)
      expect(after.stateVersion).toBe(before.stateVersion)
    } finally {
      await harness.dispose()
    }
  })

  it('rebuilds the whole view from the durable log after a restart', async () => {
    const directory = await import('node:fs/promises').then(async fs => await fs.mkdtemp(join((await import('node:os')).tmpdir(), 'fusion-m7-projection-')))
    const databasePath = join(directory, 'state.sqlite')
    const first = await mountFusionHarness({ script: [textResponse('handled')], sidekickPreset: null, databasePath })
    let expected: { stateVersion: number; userTaskId: string | null } | null = null
    try {
      const lead = await first.createLead('lead-rebuild')
      ask(lead, 'persist the task')
      await until(() => first.service.projectionOf('lead-rebuild')!.userTaskId !== null, 'task recorded', 30_000)
      const published = first.service.projectionOf('lead-rebuild')!
      expected = { stateVersion: published.stateVersion, userTaskId: published.userTaskId }
    } finally {
      await first.dispose()
    }
    const second = await mountFusionHarness({ script: [textResponse('rebuilt')], sidekickPreset: null, databasePath })
    try {
      await second.createLead('lead-rebuild')
      await until(() => second.service.projectionOf('lead-rebuild')?.present === true, 'rebuilt projection', 30_000)
      const rebuilt = second.service.projectionOf('lead-rebuild')!
      expect(expected).not.toBeNull()
      // The durable domain survived the restart and the view was rebuilt from
      // the committed log, not from an in-memory cache.
      expect(rebuilt.userTaskId).toBe(expected!.userTaskId)
      expect(rebuilt.stopRequested).toBe(false)
    } finally {
      await second.dispose()
      await import('node:fs/promises').then(async fs => await fs.rm(directory, { recursive: true, force: true }))
    }
  })
})

describe('M7 projection is log-only, never model context (E2)', () => {
  it('keeps the published record out of every model request and the compaction input', async () => {
    const harness = await mountFusionHarness({
      compaction: true,
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      script: [
        toolCallResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'do the projected work' })",
          description: 'delegate',
        }),
        toolCallResponse('call-complete', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'complete', message: 'projected work finished' })",
          description: 'complete',
        }),
        textResponse('lead reviews the completion'),
        textResponse('compaction summary of the earlier work'),
        textResponse('after compaction'),
      ],
    })
    try {
      const lead = await harness.createLead('lead-projection-context')
      ask(lead, 'delegate the projected work')
      await until(() => harness.service.snapshot('lead-projection-context')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'completion delivered', 30_000)
      const records = harness.eventsOf('lead-projection-context').filter(event => event.type === 'plugin:fusion/projection')
      expect(records.length).toBeGreaterThan(0)
      const markers = ['"legalActions"', '"sidekickActivity"', '"convergenceReason"', 'plugin:fusion/projection']
      const assertClean = (requests: readonly { readonly messages?: readonly unknown[]; readonly system?: string }[]): void => {
        for (const request of requests) {
          const text = assembledText(request as never) + (request.system ?? '')
          for (const marker of markers) expect(text).not.toContain(marker)
        }
      }
      await until(() => lead.status === 'idle', 'the Lead turn ends before maintenance', 30_000)
      assertClean(harness.adapter.requests)
      const before = harness.adapter.requests.length
      const result = await harness.compact(lead)
      expect(result).not.toBeNull()
      const compactionRequests = harness.adapter.requests.slice(before)
      expect(compactionRequests.length).toBeGreaterThan(0)
      assertClean(compactionRequests)
      // Compaction never replaces the Session or its projection.
      expect(String(lead.session.id)).toBe('lead-projection-context')
      expect(harness.service.projectionOf('lead-projection-context')).not.toBeNull()
    } finally {
      await harness.dispose()
    }
  })
})
