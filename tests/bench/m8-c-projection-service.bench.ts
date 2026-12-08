/**
 * M8-C / C2 — production projection publication benchmark.
 *
 * Mounts the real native testkit Host (real agent loop, SQLite, service), then
 * measures the actual `publishProjection()` and `buildProjection()` path with
 * the database handle instrumented for SQL counting. Two histories are
 * compared: a warm domain and the same domain after 5,000 cold audit rows are
 * appended directly to its durable log. The publication path must not grow
 * with that cold history.
 *
 * Run with `M8C_BENCH_PHASE=entry|final` (default `final`).
 *
 * @module tests/bench/m8-c-projection-service
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { NativeSessionId } from '../../packages/contracts/src/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { ask, mountFusionHarness, until } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

const phase = process.env.M8C_BENCH_PHASE === 'entry' ? 'entry' : 'final'
const STAMP = '2026-12-08T00:00:00.000Z'

function percentile(samples: readonly number[], fraction: number): number {
  if (samples.length === 0) return 0
  const sorted = [...samples].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

/** One publication sample with its SQL shape. */
interface PublishSample {
  readonly publishes: number
  readonly p50Ms: number
  readonly p95Ms: number
  readonly p99Ms: number
  readonly sqlPerPublish: number
  readonly duplicateSqlPerPublish: number
  readonly distinctSql: number
  readonly repeatedStatements: readonly string[]
  readonly projectionBytes: number
  readonly appendedRecords: number
}

/** Instrument one publication window and report its SQL/latency shape. */
function measurePublish(service: { publishProjection(lead: string): void }, lead: string, iterations: number): PublishSample {
  const statements: string[] = []
  const keys: string[] = []
  const original = FusionDatabase.prototype.prepare
  FusionDatabase.prototype.prepare = function prepare(sql: string) {
    statements.push(sql)
    const statement = original.call(this, sql)
    return new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property, target)
        if (property !== 'all' && property !== 'get' && property !== 'run') return value
        return (...args: unknown[]) => {
          keys.push(sql + '\u0000' + JSON.stringify(args))
          return (value as (...params: unknown[]) => unknown).apply(target, args)
        }
      },
    })
  }
  const samples: number[] = []
  try {
    service.publishProjection(lead)
    statements.length = 0
    keys.length = 0
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const startedAt = performance.now()
      service.publishProjection(lead)
      samples.push(performance.now() - startedAt)
    }
  } finally {
    FusionDatabase.prototype.prepare = original
  }
  const counts = new Map<string, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  const duplicate = [...counts.values()].reduce((total, count) => total + Math.max(0, count - iterations), 0)
  return {
    publishes: iterations,
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
    p99Ms: percentile(samples, 0.99),
    sqlPerPublish: statements.length / iterations,
    duplicateSqlPerPublish: duplicate / iterations,
    distinctSql: counts.size,
    repeatedStatements: [...counts].filter(([, count]) => count > iterations).map(([key]) => key.slice(0, 120)),
    projectionBytes: 0,
    appendedRecords: 0,
  }
}

/** Append cold audit rows to one durable domain through a second connection. */
function seedColdAudit(databasePath: string, lead: string, rows: number): void {
  const database = new DatabaseSync(databasePath)
  try {
    database.exec('PRAGMA busy_timeout = 5000')
    const head = database.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM audit_events WHERE lead_session_id = ?').get(lead) as { seq?: number } | undefined
    const start = Number(head?.seq ?? 0) + 1
    const statement = database.prepare('INSERT INTO audit_events (lead_session_id, seq, event_type, actor_session_id, handoff_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    database.exec('BEGIN IMMEDIATE')
    try {
      for (let index = 0; index < rows; index += 1) statement.run(lead, start + index, 'command.accepted', null, null, JSON.stringify({ index }), STAMP)
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  } finally {
    database.close()
  }
}

/** Count durable projection records of one Session. */
function projectionRecords(harness: { eventsOf(sessionId: string): readonly { readonly type: string }[] }, lead: string): number {
  return harness.eventsOf(lead).filter(event => event.type === 'plugin:fusion/projection').length
}

describe(`M8-C production projection ${phase} benchmark`, () => {
  it('measures build/publish SQL and latency before and after cold history', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead handled it')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-m8c-publish')
      ask(lead, 'open a projected task')
      await until(() => harness.service.projectionOf('lead-m8c-publish')!.userTaskId !== null, 'the task projection', 30_000)
      const service = harness.service as unknown as {
        publishProjection(lead: string): void
        buildProjection(lead: string, facts?: unknown): unknown
        coordinator: { projectionFacts?(lead: string): unknown }
        readSidekickAggregate(scope: readonly { readonly nativeSessionId: NativeSessionId }[]): Promise<unknown>
      }
      const warm = measurePublish(service, 'lead-m8c-publish', 20)
      const recordsBefore = projectionRecords(harness, 'lead-m8c-publish')
      const facts = service.coordinator.projectionFacts?.('lead-m8c-publish')
      const projection = facts === undefined
        ? service.buildProjection('lead-m8c-publish')
        : service.buildProjection('lead-m8c-publish', facts)
      const projectionBytes = Buffer.byteLength(JSON.stringify(projection))
      seedColdAudit(harness.databasePath, 'lead-m8c-publish', 5_000)
      const cold = measurePublish(service, 'lead-m8c-publish', 20)
      const recordsAfter = projectionRecords(harness, 'lead-m8c-publish')

      // A second domain stays independent of the first domain's cold history.
      const second = await harness.createLead('lead-m8c-publish-second')
      ask(second, 'open the second task')
      await until(() => harness.service.projectionOf('lead-m8c-publish-second')!.userTaskId !== null, 'the second task projection', 30_000)
      const sibling = measurePublish(service, 'lead-m8c-publish-second', 20)

      // Statistics fold path: the real Host fold over a bound Sidekick scope.
      const foldSamples: number[] = []
      for (const size of [0, 10, 100]) {
        const scope = Array.from({ length: size }, (_value, index) => ({ nativeSessionId: `fold-session-${index}` as NativeSessionId }))
        const startedAt = performance.now()
        await service.readSidekickAggregate(scope)
        foldSamples.push(performance.now() - startedAt)
      }

      const directory = new URL('../../evidence/m8-c/bench/', import.meta.url)
      mkdirSync(directory, { recursive: true })
      writeFileSync(new URL('projection-service.' + phase + '.json', directory), JSON.stringify({
        benchmark: 'm8-c-projection-service',
        phase,
        environment: { node: process.version, platform: process.platform + '-' + process.arch },
        note: 'Real native testkit Host and service; real publishProjection/buildProjection; SQL counted by instrumenting FusionDatabase.prepare in this process only.',
        warm,
        cold: { auditRows: 5_000, ...cold },
        multiDomain: { siblingWithColdSiblingDomain: sibling },
        statisticsFoldMs: { '0': foldSamples[0], '10': foldSamples[1], '100': foldSamples[2] },
        projectionBytes,
        durableAppends: { before: recordsBefore, after: recordsAfter },
      }, null, 2) + '\n')

      // Structural oracles: the SQL shape does not grow with cold history and a
      // repeated semantic publication does not append a durable record.
      expect(cold.sqlPerPublish).toBe(warm.sqlPerPublish)
      expect(cold.duplicateSqlPerPublish).toBe(0)
      expect(recordsAfter).toBe(recordsBefore)
      expect(projectionBytes).toBeGreaterThan(0)
      expect(sibling.sqlPerPublish).toBe(warm.sqlPerPublish)
    } finally {
      await harness.dispose()
    }
  }, 120_000)
})
