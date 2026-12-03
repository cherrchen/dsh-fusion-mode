/**
 * M8-A / A-05 — PTC evidence index growth baseline.
 *
 * Measures the production {@link PtcEvidenceIndex} directly: the class is a pure
 * in-memory index over durable PTC dispatch events, so this benchmark needs no
 * Host and no model. It answers three questions with numbers:
 *
 *   1. how many entries the index retains after N completed tool calls;
 *   2. what ingestion costs as the index grows;
 *   3. what a per-session read costs when the index holds every session.
 *
 * Artifacts are written to evidence/m8-a/bench/evidence-index.<runId>.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PtcEvidenceIndex } from '../../packages/host/src/evidence.ts'

interface Sample {
  readonly batch: number
  readonly callsPerBatch: number
  readonly totalCalls: number
  readonly sessions: number
  readonly ingestMs: number
  readonly ingestP50Ms: number
  readonly ingestP95Ms: number
  readonly ingestP99Ms: number
  readonly readOneSessionMs: number
  readonly retainedEntries: number
  readonly heapUsedBytes: number
  readonly rssBytes: number
  readonly eventsIngested: number
}

/** Percentile of a sorted numeric sample. */
function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

/** One scripted PTC call: a dispatch-start followed by its dispatch result. */
function eventsOf(sessionId: string, call: number, seq: number): { start: Parameters<PtcEvidenceIndex['ingest']>[1]; settle: Parameters<PtcEvidenceIndex['ingest']>[1] } {
  const subCallId = 'call-' + call
  const payload = { rootCallId: 'root-' + call, parentCallId: 'root-' + call, subCallId, name: 'read_file', arguments: { path: '/tmp/x', n: call } }
  return {
    start: { type: 'tool/ptc-dispatch-start', seq, data: payload },
    settle: { type: 'tool/ptc-dispatch', seq: seq + 1, data: { ...payload, isError: false, content: [{ type: 'text', text: 'ok' }] } },
  }
}

/** Run one load tier and return its sample. */
function measure(batch: number, callsPerBatch: number, sessions: number): Sample {
  const index = new PtcEvidenceIndex()
  const samples: number[] = []
  let seq = 0
  let events = 0
  const startedAt = performance.now()
  for (let session = 0; session < sessions; session += 1) {
    const sessionId = 'session-' + session
    for (let call = 0; call < batch * callsPerBatch; call += 1) {
      const { start, settle } = eventsOf(sessionId, call, seq)
      seq += 2
      const tick = performance.now()
      index.ingest(sessionId, start)
      index.ingest(sessionId, settle)
      samples.push(performance.now() - tick)
      events += 2
    }
  }
  const ingestMs = performance.now() - startedAt
  samples.sort((left, right) => left - right)
  const readStart = performance.now()
  const read = index.records('session-0')
  const readOneSessionMs = performance.now() - readStart
  const memory = process.memoryUsage()
  return {
    batch,
    callsPerBatch,
    totalCalls: batch * callsPerBatch * sessions,
    sessions,
    ingestMs,
    ingestP50Ms: percentile(samples, 0.5),
    ingestP95Ms: percentile(samples, 0.95),
    ingestP99Ms: percentile(samples, 0.99),
    readOneSessionMs,
    retainedEntries: read.length,
    heapUsedBytes: memory.heapUsed,
    rssBytes: memory.rss,
    eventsIngested: events,
  }
}

describe('M8-A evidence index baseline', () => {
  it('measures growth across the four declared tiers', () => {
    const tiers: [number, number, number][] = [
      [10, 30, 1],
      [100, 30, 1],
      [500, 30, 1],
      [1000, 30, 1],
    ]
    const samples: Sample[] = []
    for (const [batch, callsPerBatch, sessions] of tiers) samples.push(measure(batch, callsPerBatch, sessions))
    // A second series separates "one domain with long history" from
    // "many domains with short history" at the same total call count.
    const manySessions = measure(20, 30, 25)
    const directory = new URL('../../evidence/m8-a/bench/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    const artifact = {
      benchmark: 'm8-evidence-index',
      profile: 'A-05',
      environment: { node: process.version, platform: process.platform + '-' + process.arch },
      note: 'Deterministic synthetic PTC dispatch events against the production PtcEvidenceIndex. No Host, no model, no SQLite.',
      tiers: samples,
      manySessions,
    }
    writeFileSync(new URL('evidence-index.json', directory), JSON.stringify(artifact, null, 2) + '\n')
    // Structural oracle: the index retains every call of every session.
    expect(samples.at(-1)?.retainedEntries).toBe(1000 * 30)
    expect(manySessions.retainedEntries).toBe(20 * 30)
  })
})
