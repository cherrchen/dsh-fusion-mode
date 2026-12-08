/**
 * M8-C / C0-C1 — Evidence Index entry/final benchmark.
 *
 * The production {@link PtcEvidenceIndex} is measured directly: no Host, no
 * SQLite, no model. The benchmark answers the M8-DEBT-01 questions with one
 * harness so the C0 entry run and the C4 final run are comparable:
 *
 *   1. per-Session lookup cost at 300 / 3,000 / 15,000 / 30,000 calls;
 *   2. lookup cost with a fixed target Session and growing unrelated history;
 *   3. fixed active volume followed by explicit Session release/rehydration;
 *   4. pending / matched proportions and their retained record counts.
 *
 * Run with `M8C_BENCH_PHASE=entry|final` (default `final`). Artifacts land in
 * `evidence/m8-c/bench/`; the M8-A artifact identity is never overwritten.
 *
 * @module tests/bench/m8-c-evidence-index
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PtcEvidenceIndex, type PtcEvidenceEvent, type PtcToolCallEvidence } from '../../packages/host/src/evidence.ts'

/** Optional lifecycle surface added by M8-C; absent on the entry implementation. */
interface LifecycleIndex {
  releaseSession?(sessionId: string): boolean
  clear?(): void
  hasSession?(sessionId: string): boolean
  pendingCount?(sessionId?: string): number
  sessionCount?(): number
  rehydrate?(sessionId: string, events: readonly PtcEvidenceEvent[]): readonly PtcToolCallEvidence[]
}

type Index = PtcEvidenceIndex & LifecycleIndex

const phase = process.env.M8C_BENCH_PHASE === 'entry' ? 'entry' : 'final'

/** Percentile of a sorted numeric sample. */
function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

/** Session id a scripted event carries in its payload. */
function sessionIdOfEvent(event: PtcEvidenceEvent): string | undefined {
  if (typeof event.data !== 'object' || event.data === null || !('sessionId' in event.data)) return undefined
  const value = event.data.sessionId
  return typeof value === 'string' ? value : undefined
}

/** A dispatch-start + dispatch pair for one scripted nested call. */
function eventsOf(sessionId: string, call: number, seq: number, settled: boolean): { start: PtcEvidenceEvent; settle: PtcEvidenceEvent } {
  const subCallId = 'call-' + call
  const payload = { rootCallId: 'root-' + call, parentCallId: 'root-' + call, subCallId, name: 'read_file', arguments: { path: '/tmp/x', n: call } }
  return {
    start: { type: 'tool/ptc-dispatch-start', seq, data: { ...payload, sessionId } },
    settle: {
      type: 'tool/ptc-dispatch',
      seq: seq + 1,
      data: { ...payload, sessionId, isError: false, ...settled ? { content: [{ type: 'text', text: 'ok' }] } : {} },
    },
  }
}

interface TierSample {
  readonly calls: number
  readonly sessions: number
  readonly pendingFraction: number
  readonly ingestMs: number
  readonly lookupMs: number
  readonly lookupP50Ms: number
  readonly lookupP95Ms: number
  readonly lookupP99Ms: number
  readonly retainedEntries: number
  readonly sessionCount: number | null
  readonly pendingEntries: number | null
  readonly heapDeltaBytes: number
  readonly heapUsedBytes: number
  readonly rssBytes: number
}

/** Ingest `calls` per Session across `sessions` Sessions and sample lookups. */
function measure(calls: number, sessions: number, pendingFraction: number): TierSample {
  const index: Index = new PtcEvidenceIndex()
  const before = process.memoryUsage().heapUsed
  const startedAt = performance.now()
  let seq = 0
  for (let session = 0; session < sessions; session += 1) {
    const sessionId = 'session-' + session
    for (let call = 0; call < calls; call += 1) {
      const settled = call / calls >= pendingFraction
      const { start, settle } = eventsOf(sessionId, call, seq, settled)
      seq += 2
      index.ingest(sessionId, start)
      if (settled) index.ingest(sessionId, settle)
    }
  }
  const ingestMs = performance.now() - startedAt
  const samples: number[] = []
  let retained = 0
  for (let session = 0; session < Math.min(sessions, 20); session += 1) {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const tick = performance.now()
      const records = index.records('session-' + session)
      samples.push(performance.now() - tick)
      retained = Math.max(retained, records.length)
    }
  }
  samples.sort((left, right) => left - right)
  const memory = process.memoryUsage()
  const sorted = [...samples].sort((left, right) => left - right)
  return {
    calls: calls * sessions,
    sessions,
    pendingFraction,
    ingestMs,
    lookupMs: samples.reduce((total, value) => total + value, 0),
    lookupP50Ms: percentile(sorted, 0.5),
    lookupP95Ms: percentile(sorted, 0.95),
    lookupP99Ms: percentile(sorted, 0.99),
    retainedEntries: retained,
    sessionCount: index.sessionCount?.() ?? null,
    pendingEntries: index.pendingCount?.() ?? null,
    heapDeltaBytes: memory.heapUsed - before,
    heapUsedBytes: memory.heapUsed,
    rssBytes: memory.rss,
  }
}

describe(`M8-C evidence index ${phase} benchmark`, () => {
  it('measures growth, foreign history, release and pending proportions', () => {
    const tiers = [300, 3_000, 15_000, 30_000].map(calls => measure(calls, 1, 0))
    // Fixed target Session with an unrelated domain history that grows 10x.
    const foreignHistory = [0, 3_000, 30_000].map(foreign => {
      const index: Index = new PtcEvidenceIndex()
      let seq = 0
      for (let call = 0; call < 3_000; call += 1) {
        const { start, settle } = eventsOf('target', call, seq, true)
        seq += 2
        index.ingest('target', start)
        index.ingest('target', settle)
      }
      if (foreign > 0) {
        for (let call = 0; call < foreign; call += 1) {
          const { start, settle } = eventsOf('foreign-' + (call % 10), call, seq, true)
          seq += 2
          index.ingest('foreign-' + (call % 10), start)
          index.ingest('foreign-' + (call % 10), settle)
        }
      }
      const samples: number[] = []
      for (let iteration = 0; iteration < 20; iteration += 1) {
        const tick = performance.now()
        index.records('target')
        samples.push(performance.now() - tick)
      }
      const memory = process.memoryUsage()
      return {
        foreignCalls: foreign,
        targetCalls: 3_000,
        lookupP50Ms: percentile(samples.sort((left, right) => left - right), 0.5),
        lookupP95Ms: percentile(samples, 0.95),
        lookupP99Ms: percentile(samples, 0.99),
        retainedEntries: index.records('target').length,
        totalEntries: index.size,
        heapUsedBytes: memory.heapUsed,
        rssBytes: memory.rss,
      }
    })
    const pending = [0, 0.5, 1].map(fraction => measure(3_000, 1, fraction))

    // Fixed active volume: 10 Sessions x 100 settled calls, then release every
    // Session and rehydrate one from the retained durable event stream.
    const released = (() => {
      const index: Index = new PtcEvidenceIndex()
      const captured: PtcEvidenceEvent[] = []
      let seq = 0
      for (let session = 0; session < 10; session += 1) {
        for (let call = 0; call < 100; call += 1) {
          const { start, settle } = eventsOf('active-' + session, call, seq, true)
          seq += 2
          captured.push(start, settle)
          index.ingest('active-' + session, start)
          index.ingest('active-' + session, settle)
        }
      }
      const beforeSize = index.size
      let releasedCount = 0
      let refusedPending = 0
      if (index.releaseSession !== undefined) {
        for (let session = 0; session < 10; session += 1) {
          if (index.releaseSession('active-' + session)) releasedCount += 1
        }
      }
      // A released Session can be rebuilt from its durable event stream.
      if (index.rehydrate !== undefined && releasedCount > 0) {
        index.rehydrate('active-0', captured.filter(event => sessionIdOfEvent(event) === 'active-0'))
      }
      // A Session with a pending call refuses release.
      if (index.releaseSession !== undefined) {
        const { start } = eventsOf('pending-release', 0, 1_000_000, false)
        index.ingest('pending-release', start)
        if (!index.releaseSession('pending-release')) refusedPending += 1
      }
      return {
        beforeSize,
        afterReleaseSize: index.size,
        releasedCount,
        refusedPending,
        rehydrated: index.rehydrate === undefined ? null : index.records('active-0').length,
      }
    })()

    const directory = new URL('../../evidence/m8-c/bench/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    const artifact = {
      benchmark: 'm8-c-evidence-index',
      phase,
      environment: { node: process.version, platform: process.platform + '-' + process.arch },
      note: 'Deterministic synthetic PTC dispatch events against the production PtcEvidenceIndex. No Host, no model, no SQLite.',
      tiers,
      foreignHistory,
      pending,
      released,
    }
    writeFileSync(new URL('evidence-index.' + phase + '.json', directory), JSON.stringify(artifact, null, 2) + '\n')
    // Structural oracles: every started call is retained, and a per-Session
    // read only sees its own Session.
    expect(tiers.at(-1)?.retainedEntries).toBe(30_000)
    expect(foreignHistory.at(-1)?.retainedEntries).toBe(3_000)
    expect(foreignHistory.at(-1)?.totalEntries).toBe(33_000)
    expect(pending.map(entry => entry.retainedEntries)).toEqual([3_000, 3_000, 3_000])
    expect(released.afterReleaseSize).toBeLessThanOrEqual(released.beforeSize)
  })
})
