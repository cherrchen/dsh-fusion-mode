/**
 * M8-C — production projection publication reads only live facts (E2).
 *
 * The real Host service publishes the real projection. The database handle is
 * instrumented in this test process to record every prepared SQL statement, so
 * the assertion is about the production call path, not a stub: a publication
 * must not materialize the cold collaboration history (audit, communication
 * pool, raw tool evidence, journals, immutable revisions) and must use the
 * bounded tail reads for the facts it does present.
 *
 * @module tests/native/m8-c-projection-reads
 */
import { describe, expect, it } from 'vitest'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

/** SQL patterns that identify a cold-history materialization. */
const COLD_READS: readonly [string, RegExp][] = [
  ['communications', /FROM communications/u],
  ['tool evidence', /FROM tool_evidence/u],
  ['effects', /FROM effects/u],
  ['steering', /FROM steering_records/u],
  ['control commands', /FROM control_commands/u],
  ['interventions', /FROM runtime_interventions/u],
  ['acceptances', /FROM acceptances/u],
  ['plan revisions', /FROM plan_revisions/u],
  ['batch revisions', /FROM batch_revisions/u],
  ['batch tasks', /FROM batch_tasks/u],
  ['repair supplements', /FROM repair_supplements/u],
  ['continuations', /FROM continuations/u],
  ['full audit', /SELECT \* FROM audit_events WHERE lead_session_id = \? ORDER BY seq ASC$/u],
  ['full user tasks', /SELECT \* FROM user_tasks WHERE lead_session_id = \? ORDER BY created_at ASC$/u],
  ['full plans', /SELECT \* FROM plans WHERE lead_session_id = \?$/u],
  ['full batches', /SELECT \* FROM batches WHERE lead_session_id = \? ORDER BY created_at ASC$/u],
  ['full activations', /SELECT \* FROM activation_intents WHERE lead_session_id = \? ORDER BY created_at ASC$/u],
]

describe('M8-C production projection reads (E2)', () => {
  it('publishes without materializing cold history and uses bounded tails', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead handled it')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-m8c-reads')
      ask(lead, 'open a projected task')
      await until(() => harness.service.projectionOf('lead-m8c-reads')!.userTaskId !== null, 'the task projection', 30_000)

      const statements: string[] = []
      const original = FusionDatabase.prototype.prepare
      FusionDatabase.prototype.prepare = function prepare(sql: string) {
        statements.push(sql)
        return original.call(this, sql)
      }
      try {
        harness.service.publishProjection('lead-m8c-reads')
      } finally {
        FusionDatabase.prototype.prepare = original
      }
      expect(statements.length).toBeGreaterThan(5)
      for (const [label, pattern] of COLD_READS) {
        expect(statements.some(sql => pattern.test(sql)), label).toBe(false)
      }
      // The bounded reads really are the production ones.
      expect(statements.some(sql => sql.includes('ORDER BY created_at DESC, rowid DESC LIMIT 1'))).toBe(true)
      // One durable handoff read serves both the bounded presentation tail and
      // the full card-repair comparison; there is no second handoff query.
      const handoffReads = statements.filter(sql => sql.includes('FROM handoffs WHERE lead_session_id = ?'))
      expect(handoffReads).toHaveLength(1)
      expect(statements.some(sql => sql.includes("state IN ('open', 'awaiting-user')") && sql.includes('LIMIT 1'))).toBe(true)
      // The task-decision fold is memoized by the O(log n) audit high-water
      // mark; a warm publication does not re-read the journal.
      expect(statements.some(sql => sql.includes('SELECT COALESCE(MAX(seq), 0) AS seq'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  }, 60_000)
})
