/**
 * M8-C — runtime edge paths of the optimized projection/evidence lifecycle.
 *
 * These oracles exercise the conservative branches the hot path relies on:
 * unknown domains, a failed handoff read during publication, a released
 * evidence bucket rebuilt from the trusted log, a disposed Agent with no live
 * replacement, a statistics fold whose domain vanished or whose scope changed
 * mid-fold, and staged-handoff cleanup keyed by the disposed Agent.
 *
 * @module tests/native/m8-c-runtime-edge
 */
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { mountFusionHarness, nativeProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** One `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, description: string, id = 'call-run-code'): ScriptStep {
  return toolCallResponse(id, 'run_code', { code, description })
}

/** Private seams this edge suite exercises deliberately. */
interface ServiceSeams {
  buildProjection(lead: string, facts: unknown): unknown
  scheduleStatsFold(lead: string, bindings: unknown): void
  foldSidekickStats(lead: string, generation: number): Promise<void>
  readSidekickAggregate(scope: unknown): Promise<unknown>
  statsFoldGeneration: Map<string, number>
  staged: Map<string, { readonly leadSessionId: string; readonly sourceAgent: { readonly session: { readonly id: string } } }>
}

function seamsOf(service: unknown): ServiceSeams {
  return service as ServiceSeams
}

describe('M8-C runtime edge paths (E2)', () => {
  it('returns null for an unknown domain on the control and projection surfaces', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    try {
      const service = harness.service
      expect(service.controlView('missing-domain')).toBeNull()
      const facts = service.coordinator.projectionFacts(brandAs<'LeadSessionId'>('missing-domain'))
      expect(seamsOf(service).buildProjection('missing-domain', facts)).toBeNull()
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('rehydrates a released evidence bucket from the trusted log and drops it with the Agent', async () => {
    const native: ProbeEffects & { calls: unknown[] } = { executed: 0, calls: [] }
    const program = "return await tools.fixture_native_probe({ value: 'REHYDRATE' })"
    const harness = await mountFusionHarness({
      script: [runCode(program, 'probe the native fixture'), textResponse('finished')],
      fixtureTools: [nativeProbeTool(native)],
      sidekickPreset: null,
    })
    const handle = await harness.createLeadHandle('lead-rehydrate')
    try {
      await harness.initializeLead(handle.agent)
      ask(handle.agent, 'run the probe')
      await until(() => harness.service.evidenceRecords('lead-rehydrate').length >= 1, 'the first evidence bucket')
      // Release the derived bucket while the Agent is still live; the read path
      // must rebuild it from the Session's own durable event log.
      expect(harness.service.evidence.releaseSession('lead-rehydrate', { allowPending: true })).toBe(true)
      const rehydrated = harness.service.evidenceRecords('lead-rehydrate')
      expect(rehydrated.length).toBeGreaterThanOrEqual(1)
      expect(rehydrated.every(record => record.sessionId === 'lead-rehydrate')).toBe(true)
      // A terminal Agent disposal releases the bucket; with no live Agent there
      // is no rebuild source, and the read stays honestly empty.
      await handle.dispose()
      expect(harness.service.evidence.hasSession('lead-rehydrate')).toBe(false)
      expect(harness.service.evidenceRecords('lead-rehydrate')).toHaveLength(0)
    } finally {
      await handle.dispose().catch(() => {})
      await harness.dispose()
    }
  }, 60_000)

  it('publishes conservatively when the durable handoff read fails', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-handoff-failure')
      ask(lead, 'open a task')
      await until(() => harness.service.projectionOf('lead-handoff-failure')!.userTaskId !== null, 'the task projection', 30_000)
      const coordinator = harness.service.coordinator as unknown as { handoffsOf(lead: unknown): unknown }
      const original = coordinator.handoffsOf
      coordinator.handoffsOf = () => {
        throw new Error('synthetic handoff read failure')
      }
      try {
        expect(() => harness.service.publishProjection('lead-handoff-failure')).not.toThrow()
      } finally {
        coordinator.handoffsOf = original
      }
      expect(harness.service.diagnostics.some(line => line.includes('could not read the durable handoffs for their cards'))).toBe(true)
      expect(harness.service.projectionOf('lead-handoff-failure')?.present).toBe(true)
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('discards a statistics fold for a vanished domain and reschedules a changed scope', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    try {
      await harness.createLead('lead-fold-edge')
      const seams = seamsOf(harness.service)
      // A domain that no longer exists is not published as a statistics scope.
      seams.statsFoldGeneration.set('missing-fold-domain', 0)
      await expect(seams.foldSidekickStats('missing-fold-domain', 0)).resolves.toBeUndefined()

      // A scope change while the fold reads must discard the stale aggregate and
      // schedule the new scope. The injected read adds one ended Sidekick row.
      seams.statsFoldGeneration.set('lead-fold-edge', 0)
      const originalRead = seams.readSidekickAggregate.bind(harness.service)
      let inserted = false
      let reschedules = 0
      const originalSchedule = seams.scheduleStatsFold.bind(harness.service)
      seams.scheduleStatsFold = (lead: string, bindings: unknown) => {
        reschedules += 1
        originalSchedule(lead, bindings)
      }
      seams.readSidekickAggregate = async (scope: unknown) => {
        if (!inserted) {
          inserted = true
          const database = new DatabaseSync(harness.databasePath)
          try {
            database.exec('PRAGMA busy_timeout = 5000')
            database.prepare('INSERT INTO role_bindings (lead_session_id, native_session_id, role, user_task_id, batch_id, activation_id, route_json, lifecycle, bound_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
              .run('lead-fold-edge', 'fold-late-sidekick', 'sidekick', null, null, null, '{}', 'ended', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:01.000Z')
          } finally {
            database.close()
          }
        }
        // Keep the direct invocation on its own generation even if a queued
        // publication scheduled another fold while this read was in flight.
        seams.statsFoldGeneration.set('lead-fold-edge', 0)
        return originalRead(scope)
      }
      try {
        await seams.foldSidekickStats('lead-fold-edge', 0)
      } finally {
        seams.readSidekickAggregate = originalRead
        seams.scheduleStatsFold = originalSchedule
      }
      expect(reschedules).toBeGreaterThanOrEqual(1)
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('drops only the disposed Agent staged handoffs', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    let handle: AgentHandle | undefined
    try {
      handle = await harness.createLeadHandle('lead-staged')
      await harness.initializeLead(handle.agent)
      await harness.createLead('lead-other')
      const seams = seamsOf(harness.service)
      const staged = () => ({ leadSessionId: 'domain', sourceAgent: { session: { id: 'x' } } })
      seams.staged.set('mine', { ...staged(), sourceAgent: { session: { id: 'lead-staged' } } })
      seams.staged.set('other', { ...staged(), sourceAgent: { session: { id: 'lead-other' } } })
      await handle.dispose()
      handle = undefined
      expect(seams.staged.has('mine')).toBe(false)
      expect(seams.staged.has('other')).toBe(true)
    } finally {
      if (handle !== undefined) await handle.dispose().catch(() => {})
      await harness.dispose()
    }
  }, 60_000)

  it('installs the monotonic guard only once per live Agent', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-guard-once')
      const seams = seamsOf(harness.service) as ServiceSeams & { installGuard(agent: unknown): void; guarded: Set<string> }
      const guards = seams.guarded.size
      expect(guards).toBe(1)
      seams.installGuard(lead)
      expect(seams.guarded.size).toBe(1)
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('returns null when the authority exists but its durable domain row is gone', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ok')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-vanished-domain')
      ask(lead, 'open a task')
      await until(() => harness.service.projectionOf('lead-vanished-domain')!.userTaskId !== null, 'the task projection', 30_000)
      const database = new DatabaseSync(harness.databasePath)
      try {
        database.exec('PRAGMA busy_timeout = 5000')
        database.prepare('DELETE FROM collaborations WHERE lead_session_id = ?').run('lead-vanished-domain')
      } finally {
        database.close()
      }
      // The in-memory authority still names the Session, but the durable domain
      // row is gone: both surfaces must fail closed instead of guessing a view.
      expect(harness.service.controlView('lead-vanished-domain')).toBeNull()
      expect(() => harness.service.publishProjection('lead-vanished-domain')).not.toThrow()
      expect(harness.service.snapshot('lead-vanished-domain')?.collaboration ?? null).toBeNull()
    } finally {
      await harness.dispose()
    }
  }, 60_000)
})
