/**
 * The late-arrival pairing rules of the PTC evidence index.
 *
 * Durable sequence, not arrival order, decides causality. A settle delivered
 * before its start pairs only with a start that precedes it, and a later start of
 * the same opaque identity is a new occurrence rather than an overwrite of the
 * earlier call.
 *
 * @module tests/unit/m8e-host-evidence-index
 */

import { describe, expect, it } from 'vitest'
import { PtcEvidenceIndex } from '../../packages/host/src/evidence.ts'

/** One nested dispatch identity. */
function dispatch(seq: number, isError: boolean) {
  return {
    type: 'tool/ptc-dispatch',
    seq,
    data: { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1', name: 'bash', arguments: {}, isError },
  }
}

describe('evidence index late arrivals', () => {
  it('pairs a late start with the one settle that follows it and keeps a later start as its own call', () => {
    const index = new PtcEvidenceIndex()
    // The settle arrives first, then the start of the same call.
    index.ingest('session-late', dispatch(2, false))
    const paired = index.ingest('session-late', {
      type: 'tool/ptc-dispatch-start',
      seq: 1,
      data: { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1', name: 'bash', arguments: { command: 'ls' } },
    })
    expect(paired?.startedSeq).toBe(1)
    expect(paired?.settledSeq).toBe(2)
    expect(index.pendingCount('session-late')).toBe(0)

    // A start after that settled occurrence is a distinct pending call.
    const later = index.ingest('session-late', {
      type: 'tool/ptc-dispatch-start',
      seq: 5,
      data: { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1', name: 'bash', arguments: { command: 'pwd' } },
    })
    expect(later?.status).toBe('pending')
    expect(later?.startedSeq).toBe(5)
    expect(index.records('session-late')).toHaveLength(2)
    expect(index.pendingCount()).toBe(1)
    // A normal release refuses while that call still owes its result.
    expect(index.releaseSession('session-late')).toBe(false)
    expect(index.releaseSession('session-late', { allowPending: true })).toBe(true)
    expect(index.hasSession('session-late')).toBe(false)
    expect(index.releaseSession('session-never-indexed')).toBe(false)
  })

  it('reads the failure text from whichever structured field the native error exposes', () => {
    const index = new PtcEvidenceIndex()
    const settle = (seq: number, error: Record<string, unknown>) => index.ingest('session-errors', {
      type: 'tool/ptc-dispatch',
      seq,
      data: { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-' + String(seq), name: 'bash', error, isError: true },
    })
    expect(settle(1, { message: 'message text' })?.errorText).toBe('message text')
    expect(settle(2, { reason: 'reason text' })?.errorText).toBe('reason text')
    expect(settle(3, { code: 'code text' })?.errorText).toBe('code text')
    expect(settle(4, { name: 'name text' })?.errorText).toBe('name text')
    expect(settle(5, {})?.errorText).toBe('tool call failed')
    expect(index.pendingCount('session-errors')).toBe(0)
  })
})
