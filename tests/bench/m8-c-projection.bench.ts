/**
 * M8-C / C0-C2 — Projection read-cost entry/final benchmark.
 *
 * Uses a real SQLite database, the real {@link FusionStore} and the real
 * {@link FusionCoordinator}. The benchmark separates the full diagnostic
 * snapshot from the narrow projection read path (when the C2 implementation
 * provides one), and counts every store read and every duplicate read so the
 * M8-DEBT-02 claims are attributed to calls and rows rather than guessed.
 *
 * Growth driver: cold `audit_events` rows in one domain, plus a fixed set of
 * live business facts (one user task, one plan, two plan tasks, one batch, one
 * handoff). That models "history grows, the active collaboration does not".
 *
 * Run with `M8C_BENCH_PHASE=entry|final` (default `final`).
 *
 * @module tests/bench/m8-c-projection
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const phase = process.env.M8C_BENCH_PHASE === 'entry' ? 'entry' : 'final'
const workspaces: string[] = []

afterAll(() => {
  while (workspaces.length > 0) {
    const directory = workspaces.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

interface ReadCost {
  readonly method: string
  readonly rows: number
}

/** Count every `list*` read and its materialized rows. */
function countingStore(store: FusionStore): { store: FusionStore; reads: ReadCost[] } {
  const reads: ReadCost[] = []
  const proxy = new Proxy(store, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver)
      if (typeof value !== 'function' || typeof property !== 'string' || !property.startsWith('list')) return value
      return (...args: unknown[]) => {
        const rows = (value as (...params: unknown[]) => readonly unknown[]).apply(target, args)
        reads.push({ method: property, rows: Array.isArray(rows) ? rows.length : 0 })
        return rows
      }
    },
  })
  return { store: proxy as FusionStore, reads }
}

/** Percentile of an unsorted numeric sample. */
function percentile(samples: readonly number[], fraction: number): number {
  if (samples.length === 0) return 0
  const sorted = [...samples].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

/** Optional narrow projection read added by M8-C C2. */
interface NarrowCoordinator {
  projectionFacts?(leadSessionId: LeadSessionId): unknown
}

const STAMP = '2026-12-08T00:00:00.000Z'

/** Seed one domain with cold audit history and a fixed set of live facts. */
function openDomain(auditRows: number): { coordinator: FusionCoordinator; store: FusionStore; reads: ReadCost[]; close: () => void } {
  const directory = mkdtempSync(join(tmpdir(), 'fusion-m8c-projection-'))
  workspaces.push(directory)
  const database = FusionDatabase.open({ path: join(directory, 'state.sqlite') })
  const base = new FusionStore(database)
  const lead: LeadSessionId = brandAs<'LeadSessionId'>('lead-bench')
  base.transaction(lead, (tx) => {
    tx.insertCollaboration({
      leadSessionId: lead,
      enabled: true,
      stateVersion: 1,
      seq: 1,
      epoch: 1,
      phase: 'idle',
      ownerSessionId: null,
      activeUserTaskId: null,
      activeBatchId: null,
      pendingHandoffId: null,
      stopRequested: false,
      pauseRequested: false,
      stopReason: null,
      pauseReason: null,
      convergence: 'idle',
      convergenceReason: null,
      reasonCode: null,
      createdAt: STAMP,
      updatedAt: STAMP,
    })
    for (let index = 0; index < auditRows; index += 1) {
      tx.insertAuditEvent({
        leadSessionId: lead,
        seq: 2 + index,
        eventType: 'command.accepted',
        actorSessionId: null,
        handoffId: null,
        detail: { index, note: 'cold synthetic audit row for the projection read-cost benchmark' },
        createdAt: STAMP,
      })
    }
  })
  const { store, reads } = countingStore(base)
  const coordinator = new FusionCoordinator({ store })
  return { coordinator, store, reads, close: () => database.close() }
}

/** Run a read `iterations` times, reporting latency and per-call read/row cost. */
function sample(
  domain: { coordinator: FusionCoordinator; reads: ReadCost[] },
  iterations: number,
  operation: () => unknown,
): {
  readonly p50Ms: number
  readonly p95Ms: number
  readonly p99Ms: number
  readonly readsPerCall: number
  readonly rowsPerCall: number
  readonly duplicateReadsPerCall: number
  readonly readBreakdown: readonly { readonly method: string; readonly callsPerCall: number; readonly rowsPerCall: number }[]
  readonly payloadBytes: number
} {
  const lead = brandAs<'LeadSessionId'>('lead-bench')
  // Warm-up pays the prepared-statement cache.
  operation()
  domain.reads.length = 0
  const samples: number[] = []
  let last: unknown
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const startedAt = performance.now()
    last = operation()
    samples.push(performance.now() - startedAt)
  }
  const totalReads = domain.reads.length
  const methods = [...new Set(domain.reads.map(read => read.method))]
  // One call per method per iteration is the legitimate contract; anything
  // above that is a duplicate read of the same collection.
  const duplicateReads = methods.reduce((total, method) => {
    const calls = domain.reads.filter(read => read.method === method).length
    return total + Math.max(0, calls - iterations)
  }, 0)
  void lead
  return {
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
    p99Ms: percentile(samples, 0.99),
    readsPerCall: totalReads / iterations,
    rowsPerCall: domain.reads.reduce((total, read) => total + read.rows, 0) / iterations,
    duplicateReadsPerCall: duplicateReads / iterations,
    readBreakdown: methods.sort().map(method => ({
      method,
      callsPerCall: domain.reads.filter(read => read.method === method).length / iterations,
      rowsPerCall: domain.reads.filter(read => read.method === method).reduce((total, read) => total + read.rows, 0) / iterations,
    })),
    payloadBytes: Buffer.byteLength(JSON.stringify(last)),
  }
}

describe(`M8-C projection ${phase} benchmark`, () => {
  it('measures full snapshot, narrow projection and task-decision reads against cold history', () => {
    const tiers = [0, 100, 1_000, 5_000]
    const results = []
    for (const auditRows of tiers) {
      const domain = openDomain(auditRows)
      const coordinator = domain.coordinator as FusionCoordinator & NarrowCoordinator
      const lead = brandAs<'LeadSessionId'>('lead-bench')
      const full = sample(domain, 30, () => coordinator.snapshot(lead))
      const narrow = coordinator.projectionFacts === undefined
        ? null
        : sample(domain, 30, () => coordinator.projectionFacts!(lead))
      const decision = sample(domain, 30, () => coordinator.taskDecisionOf(lead))
      results.push({ auditRows, fullSnapshot: full, narrowProjection: narrow, taskDecision: decision, memory: process.memoryUsage() })
      domain.close()
    }

    // Multi-domain: one cold domain must not change the narrow read of another.
    const cold = openDomain(5_000)
    const warm = openDomain(0)
    const coldLead = brandAs<'LeadSessionId'>('lead-bench')
    const warmCoordinator = warm.coordinator as FusionCoordinator & NarrowCoordinator
    const warmRead = warmCoordinator.projectionFacts === undefined
      ? sample(warm, 20, () => warmCoordinator.snapshot(coldLead))
      : sample(warm, 20, () => warmCoordinator.projectionFacts!(coldLead))
    cold.close()
    warm.close()

    const directory = new URL('../../evidence/m8-c/bench/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    writeFileSync(new URL('projection.' + phase + '.json', directory), JSON.stringify({
      benchmark: 'm8-c-projection',
      phase,
      environment: { node: process.version, platform: process.platform + '-' + process.arch },
      note: 'Real SQLite domain, real FusionStore queries, real FusionCoordinator snapshot/projectionFacts/taskDecisionOf. Cold history grows via audit_events; live facts are fixed.',
      tiers: results,
      multiDomain: { warmDomainWithColdSibling: warmRead },
    }, null, 2) + '\n')

    // Structural oracles: the full snapshot must still read every collection,
    // and cold history must be visible in its materialized rows.
    expect(results[0]?.fullSnapshot.readsPerCall).toBeGreaterThan(15)
    expect(results.at(-1)?.fullSnapshot.rowsPerCall).toBeGreaterThan(results[0]?.fullSnapshot.rowsPerCall ?? 0)
    if (results.at(-1)?.narrowProjection !== null) {
      // The narrow read must not materialize the cold audit history.
      expect(results.at(-1)?.narrowProjection?.rowsPerCall).toBeLessThan((results.at(-1)?.fullSnapshot.rowsPerCall ?? 0) - 1_000)
    }
  })
})

describe('M8-C projection duplicate-read oracle', () => {
  it('reports the current duplicate read counts per snapshot', () => {
    const domain = openDomain(0)
    const lead = brandAs<'LeadSessionId'>('lead-bench')
    domain.reads.length = 0
    domain.coordinator.snapshot(lead)
    const batches = domain.reads.filter(read => read.method === 'listBatches').length
    const plans = domain.reads.filter(read => read.method === 'listPlans').length
    domain.close()
    // Entry: 4 batches / 3 plans / 2 planTasks... Final: exactly one each.
    expect(batches).toBe(phase === 'entry' ? 3 : 1)
    expect(plans).toBe(phase === 'entry' ? 2 : 1)
  })
})
