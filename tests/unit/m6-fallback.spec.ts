/**
 * Deterministic runtime fallback detectors (E1).
 *
 * These tests exercise the pure detection layer: equivalent-failure
 * fingerprints, bounded windows and scope isolation, handoff oscillation, the
 * fault vocabulary and the bounded forced-handoff payload. They never call a
 * model, which is what the runtime fallback is required never to do.
 *
 * @module tests/unit/m6-fallback
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FALLBACK_CONFIG,
  HandoffOscillationDetector,
  ScopedFailureDetector,
  buildForcedHandoffText,
  classifyFault,
  errorSignatureOf,
  parseFallbackConfig,
  type ToolFailureSample,
} from '../../packages/host/src/fallback/index.ts'

let occurrence = 0

function sample(overrides: Partial<ToolFailureSample> = {}): ToolFailureSample {
  occurrence += 1
  return {
    occurrenceKey: 'event-' + String(occurrence),
    toolName: 'bash',
    argumentsFingerprint: 'args-1',
    errorSignature: 'command failed: exit status 1',
    batchId: 'batch-1',
    activationId: 'act-1',
    ...overrides,
  }
}

describe('M6-F equivalent-failure detector (E1)', () => {
  it('counts only consecutive identical failures and keeps the window bounded', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 3, observationWindow: 6 })
    expect(detector.observe('scope', sample())).toBeNull()
    expect(detector.observe('scope', sample())).toBeNull()
    const candidate = detector.observe('scope', sample())
    expect(candidate).not.toBeNull()
    expect(candidate!.count).toBe(3)
    // The same failure is nudged once per scope; a new failure resets the run.
    expect(detector.observe('scope', sample())).toBeNull()
    expect(detector.observe('scope', sample({ argumentsFingerprint: 'args-2' }))).toBeNull()
    expect(detector.observe('scope', sample({ argumentsFingerprint: 'args-2' }))).toBeNull()
    expect(detector.observe('scope', sample({ argumentsFingerprint: 'args-2' }))).not.toBeNull()
  })

  it('treats a duplicated native event as one observation, never as a second failure', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 3 })
    const repeated = sample({ occurrenceKey: 'same-native-event' })
    expect(detector.observe('scope', repeated)).toBeNull()
    expect(detector.observe('scope', repeated)).toBeNull()
    expect(detector.observe('scope', repeated)).toBeNull()
    // The threshold is not reached by delivery count: real occurrences still are.
    expect(detector.observe('scope', sample({ occurrenceKey: 'second-native-event' }))).toBeNull()
    expect(detector.observe('scope', sample({ occurrenceKey: 'third-native-event' }))).not.toBeNull()
  })

  it('resets the consecutive run only when the same operation succeeds', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 2 })
    expect(detector.observe('scope', sample())).toBeNull()
    // A success of a different tool is not progress of this operation.
    detector.observeProgress('scope', 'run_code')
    expect(detector.observe('scope', sample())).not.toBeNull()
    const second = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 2 })
    expect(second.observe('scope', sample())).toBeNull()
    // The failing operation succeeding does break the run.
    second.observeProgress('scope', 'bash')
    expect(second.observe('scope', sample())).toBeNull()
    expect(second.observe('scope', sample())).not.toBeNull()
  })

  it('never merges different tools, arguments, errors or generations', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 2, observationWindow: 8 })
    expect(detector.observe('scope', sample())).toBeNull()
    expect(detector.observe('scope', sample({ toolName: 'write' }))).toBeNull()
    expect(detector.observe('scope', sample({ argumentsFingerprint: 'other' }))).toBeNull()
    expect(detector.observe('scope', sample({ errorSignature: 'different' }))).toBeNull()
    expect(detector.observe('scope', sample({ activationId: 'act-2' }))).toBeNull()
    // Two different assumptions that each failed once are exploration, not stagnation.
    expect(detector.scopeCount).toBe(1)
  })

  it('isolates scopes and forgets them on reset', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 2 })
    expect(detector.observe('scope-a', sample())).toBeNull()
    expect(detector.observe('scope-b', sample())).toBeNull()
    expect(detector.observe('scope-a', sample())).not.toBeNull()
    detector.reset('scope-a')
    expect(detector.observe('scope-a', sample())).toBeNull()
    expect(detector.scopeCount).toBe(2)
  })

  it('normalizes volatile error text into one stable signature', () => {
    const first = errorSignatureOf('Error: command failed with exit code 1 at /tmp/build/a/out.js\nsecond line')
    const second = errorSignatureOf('Error: command failed with exit code 2 at /Users/x/project/b/out.js')
    expect(first).toBe(second)
    expect(errorSignatureOf(null)).toBe('')
    expect(errorSignatureOf('')) .toBe('')
  })
})

describe('M6-F handoff oscillation detector (E1)', () => {
  it('detects the same block cycling through the roles', () => {
    const detector = new HandoffOscillationDetector({ ...DEFAULT_FALLBACK_CONFIG, handoffOscillationThreshold: 2 })
    expect(detector.observe('domain|batch', { kind: 'escalate', batchId: 'batch', blockSignature: 'oracle fails' })).toBeNull()
    expect(detector.observe('domain|batch', { kind: 'return_to_batch', batchId: 'batch', blockSignature: 'oracle fails' })).toBeNull()
    // A second full cycle around the same block is not progress.
    expect(detector.observe('domain|batch', { kind: 'escalate', batchId: 'batch', blockSignature: 'oracle fails' })).toBeNull()
    expect(detector.observe('domain|batch', { kind: 'return_to_batch', batchId: 'batch', blockSignature: 'oracle fails' })).toBe(2)
  })

  it('does not confuse legitimate multi-round engineering with oscillation', () => {
    const detector = new HandoffOscillationDetector({ ...DEFAULT_FALLBACK_CONFIG, handoffOscillationThreshold: 2 })
    expect(detector.observe('domain|batch', { kind: 'escalate', batchId: 'batch', blockSignature: 'question one' })).toBeNull()
    expect(detector.observe('domain|batch', { kind: 'return_to_batch', batchId: 'batch', blockSignature: 'decision one' })).toBeNull()
    expect(detector.observe('domain|batch', { kind: 'escalate', batchId: 'batch', blockSignature: 'question two' })).toBeNull()
    expect(detector.observe('domain|batch', { kind: 'return_to_batch', batchId: 'batch', blockSignature: 'decision two' })).toBeNull()
  })
})

describe('M6-F fault classification (E1)', () => {
  const base = { stopReason: 'completed', lastErrorText: null, approvalPending: false, stopRequested: false, pauseRequested: false, steering: false }

  it('lets user control and an approval wait outrank every failure class', () => {
    expect(classifyFault({ ...base, stopRequested: true, lastErrorText: 'ECONNRESET' })).toBe('user-control')
    expect(classifyFault({ ...base, pauseRequested: true })).toBe('user-control')
    expect(classifyFault({ ...base, steering: true })).toBe('user-control')
    expect(classifyFault({ ...base, approvalPending: true, lastErrorText: '429 too many requests' })).toBe('awaiting-approval')
  })

  it('never turns a native local cancellation or internal refusal into a forced handoff', () => {
    expect(classifyFault({ ...base, stopReason: 'aborted', lastErrorText: 'unexpected assertion' })).toBe('user-control')
    expect(classifyFault({ ...base, stopReason: 'refusal', lastErrorText: 'ECONNRESET' })).toBe('user-control')
    expect(classifyFault({ ...base, stopReason: 'interrupted' })).toBe('abnormal-end')
  })

  it('separates external resource faults from an unexplained end', () => {
    expect(classifyFault({ ...base, lastErrorText: 'provider returned 429 rate limit' })).toBe('rate-limit')
    expect(classifyFault({ ...base, lastErrorText: 'fetch failed: ECONNRESET' })).toBe('network')
    expect(classifyFault({ ...base, lastErrorText: 'context length exceeded the token budget' })).toBe('budget')
    expect(classifyFault({ ...base, lastErrorText: 'compaction summarization failed' })).toBe('compaction')
    expect(classifyFault({ ...base, lastErrorText: 'unexpected assertion without category' })).toBe('abnormal-end')
    expect(classifyFault(base)).toBe('abnormal-end')
  })
})

describe('M6-F forced handoff payload (E1)', () => {
  it('carries objective trigger facts and retrieval entries only', () => {
    const text = buildForcedHandoffText({
      fault: 'abnormal-end',
      stopReason: 'completed',
      batchId: 'batch-1',
      activationId: 'act-1',
      sessionId: 'sk-1',
      errorSignature: 'tool crashed',
      evidenceRefs: ['abc~ev-1'],
    })
    expect(text).toContain('not a completion and not an acceptance')
    expect(text).toContain('trigger: abnormal-end')
    expect(text).toContain('batch-1')
    expect(text).toContain('abc~ev-1')
    expect(text).toContain('batch remains resumable')
  })

  it('validates configuration and keeps conservative defaults', () => {
    expect(parseFallbackConfig(undefined)).toEqual(DEFAULT_FALLBACK_CONFIG)
    expect(parseFallbackConfig({ equivalentFailureThreshold: 2 }).equivalentFailureThreshold).toBe(2)
    expect(() => parseFallbackConfig({ equivalentFailureThreshold: 0 })).toThrow(/integer in/)
    expect(() => parseFallbackConfig({ nudgeEnabled: 'yes' })).toThrow(/boolean/)
  })
})
