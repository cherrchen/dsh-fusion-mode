/**
 * M8-A / A-06 — Projection read-cost baseline.
 *
 * The Host rebuilds the Fusion projection from `FusionCoordinator.snapshot()`,
 * which issues one scoped read per domain collection on every publication.
 * This benchmark measures that read path against a real SQLite database at
 * increasing domain history, and counts the store reads each snapshot performs,
 * so the cost is attributed to calls and rows rather than guessed.
 *
 * It deliberately does not stub the store: the queries, the row materialisation
 * and the JSON serialisation are the production ones.
 *
 * Artifacts are written to evidence/m8-a/bench/projection-snapshot.json.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const workspaces: string[] = []

afterAll(() => {
  while (workspaces.length > 0) {
    const directory = workspaces.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** One counted read: the store method name and how many rows it materialised. */
interface ReadCost {
  readonly method: string
  readonly rows: number
}

/** Wrap a store so every read reports itself; the production class is untouched. */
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

/** Open a fresh domain database with one collaboration row and `auditRows` audit events. */
function openDomain(auditRows: number): { coordinator: FusionCoordinator; store: FusionStore; reads: ReadCost[]; close: () => void } {
  const directory = mkdtempSync(join(tmpdir(), 'fusion-bench-projection-'))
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
      createdAt: '2026-12-03T00:00:00.000Z',
      updatedAt: '2026-12-03T00:00:00.000Z',
    })
    for (let index = 0; index < auditRows; index += 1) {
      tx.insertAuditEvent({
        leadSessionId: lead,
        seq: 2 + index,
        eventType: 'command.accepted',
        actorSessionId: null,
        handoffId: null,
        detail: { index, note: 'synthetic audit row for the projection read-cost baseline' },
        createdAt: '2026-12-03T00:00:00.000Z',
      })
    }
  })
  const { store, reads } = countingStore(base)
  const coordinator = new FusionCoordinator({ store })
  return { coordinator, store, reads, close: () => database.close() }
}

describe('M8-A projection read-cost baseline', () => {
  it('measures snapshot cost against growing domain history', () => {
    const tiers = [0, 100, 1000, 5000]
    const results = []
    for (const auditRows of tiers) {
      const domain = openDomain(auditRows)
      const lead = brandAs<'LeadSessionId'>('lead-bench')
      // Warm-up: first snapshot pays the prepared-statement cache.
      domain.coordinator.snapshot(lead)
      domain.reads.length = 0
      const samples: number[] = []
      let last = domain.coordinator.snapshot(lead)
      for (let iteration = 0; iteration < 30; iteration += 1) {
        const startedAt = performance.now()
        last = domain.coordinator.snapshot(lead)
        samples.push(performance.now() - startedAt)
      }
      const rowsMaterialised = domain.reads.reduce((total, read) => total + read.rows, 0)
      const callsPerSnapshot = domain.reads.length / 30
      const payloadBytes = Buffer.byteLength(JSON.stringify(last))
      results.push({
        auditRows,
        snapshotCount: 30,
        queryCallsPerSnapshot: callsPerSnapshot,
        rowsMaterialisedPerSnapshot: rowsMaterialised / 30,
        p50Ms: percentile(samples, 0.5),
        p95Ms: percentile(samples, 0.95),
        p99Ms: percentile(samples, 0.99),
        payloadBytes,
        readBreakdown: [...new Set(domain.reads.map(read => read.method))].sort().map(method => ({
          method,
          callsPerSnapshot: domain.reads.filter(read => read.method === method).length / 30,
          rowsPerSnapshot: domain.reads.filter(read => read.method === method).reduce((total, read) => total + read.rows, 0) / 30,
        })),
        memory: process.memoryUsage(),
      })
      domain.close()
    }
    const directory = new URL('../../evidence/m8-a/bench/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    writeFileSync(new URL('projection-snapshot.json', directory), JSON.stringify({
      benchmark: 'm8-projection-snapshot',
      profile: 'A-06',
      environment: { node: process.version, platform: process.platform + '-' + process.arch },
      note: 'Real SQLite domain, real FusionStore queries, real FusionCoordinator.snapshot(). Growth driver: audit_events rows in one domain.',
      tiers: results,
    }, null, 2) + '\n')
    // Structural oracles: at least one read per collection and growth with history.
    expect(results[0]?.queryCallsPerSnapshot).toBeGreaterThan(10)
    expect(results.at(-1)?.rowsMaterialisedPerSnapshot).toBeGreaterThan(results[0]?.rowsMaterialisedPerSnapshot ?? 0)
  })
})
