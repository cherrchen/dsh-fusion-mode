/**
 * Raw PTC evidence normalization: the malformed-input refusals and the causal
 * call-attribution walk.
 *
 * Malformed durable payloads must become `null` (the event contributes no
 * evidence) rather than a half-filled occurrence, and the attribution walk must
 * refuse an ambiguous or out-of-turn result instead of pairing it with a
 * plausible-looking call. Both are fail-closed safety properties of the
 * evidence authority.
 *
 * @module tests/unit/m8e-host-evidence-occurrence
 */

import { describe, expect, it } from 'vitest'
import {
  causalCallSequence,
  normalizeEvidenceEvent,
  type EvidenceOccurrence,
} from '../../packages/host/src/evidence/index.ts'

/** One nested PTC dispatch identity with extra payload fields. */
function ptcData(extra: Record<string, unknown> = {}) {
  return { rootCallId: 'root-1', parentCallId: 'parent-1', subCallId: 'sub-1', name: 'bash', ...extra }
}

/** Normalize one event with the default budget. */
function normalize(type: string, seq: number, data: unknown, budgetBytes = 1024) {
  return normalizeEvidenceEvent({ sessionId: 'session-evidence', event: { type, seq, data } }, budgetBytes)
}

/** Normalize one event that must produce an occurrence. */
function occurrenceOf(type: string, seq: number, data: unknown, budgetBytes = 1024): EvidenceOccurrence {
  const normalized = normalize(type, seq, data, budgetBytes)
  if (normalized === null) throw new Error('expected ' + type + ' to normalize')
  return normalized.occurrence
}

describe('malformed durable payloads contribute no evidence', () => {
  it('refuses a result event without a payload object', () => {
    expect(normalize('tool/result', 1, null)).toBeNull()
    expect(normalize('tool/result', 1, [])).toBeNull()
    expect(normalize('tool/result', 1, {})).toBeNull()
    expect(normalize('tool/result', 1, { message: null })).toBeNull()
    expect(normalize('tool/result', 1, { message: { toolCallId: 'call-1', content: 'not-an-array' } })).toBeNull()
  })

  it('refuses a nested dispatch without a boolean outcome or with unserializable payloads', () => {
    expect(normalize('tool/ptc-dispatch', 1, ptcData())).toBeNull()
    expect(normalize('tool/ptc-dispatch', 1, ptcData({ isError: 'yes' }))).toBeNull()
    expect(normalize('tool/ptc-dispatch', 1, ptcData({ isError: false, arguments: 10n }))).toBeNull()
    expect(normalize('tool/ptc-dispatch', 1, ptcData({ isError: false, arguments: () => 'fn' }))).toBeNull()
    expect(normalize('tool/ptc-dispatch', 1, ptcData({ isError: false, content: 'not-an-array' }))).toBeNull()
    expect(normalize('tool/ptc-dispatch', 1, ptcData({ isError: false, error: 'plain-text-error' }))).toBeNull()
  })

  it('refuses a dispatch start without a serializable argument payload', () => {
    expect(normalize('tool/ptc-dispatch-start', 1, ptcData())).not.toBeNull()
    expect(normalize('tool/ptc-dispatch-start', 1, ptcData({ arguments: 10n }))).toBeNull()
    expect(normalize('tool/ptc-dispatch-start', 1, ptcData({ arguments: () => 'fn' }))).toBeNull()
    expect(normalize('tool/ptc-dispatch-start', 1, {})).toBeNull()
  })
})

describe('payload retention boundaries', () => {
  it('cuts on a UTF-8 boundary instead of splitting a two-byte character', () => {
    const occurrence = occurrenceOf('tool/call', 1, { callId: 'call-1', name: 'bash', arguments: 'aé' + 'x'.repeat(100) }, 14)
    expect(occurrence.argumentsJson).toBe('aé[truncated]')
    expect(occurrence.bytes).toBe(14)
    expect(occurrence.completeness).toBe('truncated')
  })

  it('retains no payload for a non-finite budget', () => {
    const infinite = occurrenceOf('tool/call', 1, { callId: 'call-1', name: 'bash', arguments: 'payload' }, Number.POSITIVE_INFINITY)
    expect(infinite.argumentsJson).toBe('')
    expect(infinite.bytes).toBe(0)
    expect(infinite.completeness).toBe('truncated')
    expect(normalize('tool/call', 1, { callId: 'call-1', name: 'bash', arguments: 'payload' }, Number.NaN)?.occurrence.bytes).toBe(0)
  })

  it('keeps a structured failure whose fields carry no message text', () => {
    const occurrence = occurrenceOf('tool/ptc-dispatch', 4, ptcData({ isError: true, error: { foo: 'bar' } }))
    expect(occurrence.resultStatus).toBe('failure')
    expect(occurrence.errorText).toBeNull()
  })
})

describe('causal attribution of one result', () => {
  /** A result occurrence normalized from one outer tool result event. */
  function resultAt(seq: number, callId = 'call-1'): EvidenceOccurrence {
    return occurrenceOf('tool/result', seq, {
      message: { toolCallId: callId, role: 'tool', content: [{ type: 'text', text: 'done' }] },
    })
  }

  it('attributes only a unique matching call inside the enclosing turn', () => {
    expect(causalCallSequence([], resultAt(5))).toBeNull()
    const unique = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
      { type: 'tool/result', seq: 5, data: {} },
    ]
    expect(causalCallSequence(unique, resultAt(5))).toBe(2)

    // Two matching calls in the turn are ambiguous.
    const ambiguous = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
      { type: 'tool/call', seq: 3, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
    ]
    expect(causalCallSequence(ambiguous, resultAt(5))).toBeNull()

    // A result outside its turn is never attributed.
    const closedTurn = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
      { type: 'turn/end', seq: 3, data: {} },
    ]
    expect(causalCallSequence(closedTurn, resultAt(5))).toBeNull()
    // A result that never observed a result sequence is unprovable.
    expect(causalCallSequence(unique, { ...resultAt(5), resultEventSeq: null })).toBeNull()
  })

  it('skips call events that prove no usable identity', () => {
    const events = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: null },
      { type: 'tool/call', seq: 3, data: { name: 'bash' } },
      { type: 'tool/ptc-dispatch-start', seq: 4, data: null },
      { type: 'tool/call', seq: 5, data: { callId: 'call-other', name: 'bash', arguments: '{}' } },
    ]
    expect(causalCallSequence(events, resultAt(6))).toBeNull()
  })

  it('skips events that are not call identities while walking back', () => {
    const events = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/result', seq: 2, data: {} },
      { type: 'session/note', seq: 3, data: {} },
    ]
    expect(causalCallSequence(events, resultAt(5))).toBeNull()
  })

  it('never pairs a call whose root, parent, sub identity or tool name differs', () => {
    const result = occurrenceOf('tool/ptc-dispatch', 4, ptcData({ isError: false }))
    const events = [
      { type: 'turn/start', seq: 1, data: {} },
      // Same native call id, but the outer call proves no root/parent/sub tuple.
      { type: 'tool/call', seq: 2, data: { callId: 'sub-1', name: 'bash', arguments: '{}' } },
      // Full tuple, different tool name.
      { type: 'tool/ptc-dispatch-start', seq: 3, data: ptcData({ name: 'read', arguments: {} }) },
    ]
    expect(causalCallSequence(events, result)).toBeNull()
  })

  it('matches a nested dispatch start by its full identity tuple', () => {
    const events = [
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/ptc-dispatch-start', seq: 2, data: ptcData({ arguments: {} }) },
    ]
    const result = occurrenceOf('tool/ptc-dispatch', 4, ptcData({ isError: false }))
    expect(causalCallSequence(events, result)).toBe(2)
    // A different sub-call identity never pairs.
    expect(causalCallSequence([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/ptc-dispatch-start', seq: 2, data: ptcData({ subCallId: 'sub-other', arguments: {} }) },
    ], result)).toBeNull()
  })
})
