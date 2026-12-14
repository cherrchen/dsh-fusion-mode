/**
 * Runtime fallback: configuration, the two bounded detectors and the objective
 * fault vocabulary.
 *
 * Every assertion is about the observable decision (candidate / cycle count /
 * fault class) or the bounded state that justifies it, because a detector that
 * fires on the wrong facts would either wake the Lead with no evidence or stay
 * silent through a real repeated failure.
 *
 * @module tests/unit/m8e-host-fallback
 */

import { describe, expect, it } from 'vitest'
import {
  buildForcedHandoffText,
  classifyFault,
  DEFAULT_FALLBACK_CONFIG,
  errorSignatureOf,
  failureKey,
  FORCED_HANDOFF_FAULTS,
  HandoffOscillationDetector,
  parseFallbackConfig,
  ScopedFailureDetector,
  type ToolFailureSample,
} from '../../packages/host/src/fallback/index.ts'

/** One objective failure sample of one scope. */
function sample(occurrence: string, overrides: Partial<ToolFailureSample> = {}): ToolFailureSample {
  return {
    occurrenceKey: occurrence,
    toolName: 'bash',
    argumentsFingerprint: 'arguments-hash',
    errorSignature: 'command failed',
    batchId: 'batch-1',
    activationId: 'activation-1',
    ...overrides,
  }
}

describe('fallback configuration', () => {
  it('defaults an absent configuration and rejects a non-mapping', () => {
    expect(parseFallbackConfig(undefined)).toBe(DEFAULT_FALLBACK_CONFIG)
    expect(parseFallbackConfig(null)).toBe(DEFAULT_FALLBACK_CONFIG)
    expect(() => parseFallbackConfig([])).toThrow(TypeError)
    expect(() => parseFallbackConfig('config')).toThrow(TypeError)
  })

  it('range-checks every integer field and the boolean switch', () => {
    expect(parseFallbackConfig({ equivalentFailureThreshold: 2, observationWindow: 5 })).toEqual({
      ...DEFAULT_FALLBACK_CONFIG,
      equivalentFailureThreshold: 2,
      observationWindow: 5,
    })
    for (const bad of [
      { equivalentFailureThreshold: 0 },
      { equivalentFailureThreshold: 21 },
      { equivalentFailureThreshold: 1.5 },
      { equivalentFailureThreshold: '3' },
      { observationWindow: 1 },
      { observationWindow: 101 },
      { handoffOscillationThreshold: 0 },
      { handoffOscillationThreshold: 21 },
      { nudgeEnabled: 'yes' },
    ]) {
      expect(() => parseFallbackConfig(bad), JSON.stringify(bad)).toThrow(TypeError)
    }
    expect(parseFallbackConfig({ nudgeEnabled: false }).nudgeEnabled).toBe(false)
  })
})

describe('native error signatures', () => {
  it('keeps one signature across volatile numbers, hex ids and paths', () => {
    expect(errorSignatureOf(null)).toBe('')
    expect(errorSignatureOf('\n\n   \n')).toBe('')
    const formatted = errorSignatureOf('  Failed at /work/project/src/a.ts:42 after 17 attempts (hex 0123456789abcdef)  ')
    expect(formatted).toBe('Failed at <path>:<n> after <n> attempts (hex <hex>)')
    expect(errorSignatureOf('\nfirst line\nsecond line')).toBe('first line')
    expect(errorSignatureOf('x'.repeat(300))).toHaveLength(200)
  })

  it('keys one failure by every objective fact', () => {
    const base = failureKey(sample('one'))
    expect(failureKey(sample('two'))).toBe(base)
    expect(failureKey(sample('one', { toolName: 'bash2' }))).not.toBe(base)
    expect(failureKey(sample('one', { argumentsFingerprint: 'other' }))).not.toBe(base)
    expect(failureKey(sample('one', { errorSignature: 'other' }))).not.toBe(base)
    expect(failureKey(sample('one', { batchId: null }))).not.toBe(base)
    expect(failureKey(sample('one', { activationId: null }))).not.toBe(base)
  })
})

describe('equivalent-failure detector', () => {
  it('counts distinct occurrences of the same failure once per real event', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 3, observationWindow: 12 })
    expect(detector.observe('scope-a', sample('event-1'))).toBeNull()
    // A replay of the same native event is the same observation, not a failure.
    expect(detector.observe('scope-a', sample('event-1'))).toBeNull()
    expect(detector.observe('scope-a', sample('event-2'))).toBeNull()
    const candidate = detector.observe('scope-a', sample('event-3'))
    expect(candidate).toEqual({ key: failureKey(sample('event-3')), count: 3, toolName: 'bash' })
    // The same run nudges only once.
    expect(detector.observe('scope-a', sample('event-4'))).toBeNull()
    expect(detector.scopeCount).toBe(1)
  })

  it('breaks the run on a matching progress call and ignores unrelated progress', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 2, observationWindow: 8 })
    detector.observeProgress('scope-unknown', 'bash')
    expect(detector.observe('scope-progress', sample('p-1'))).toBeNull()
    // An unrelated successful tool is not a progress boundary.
    detector.observeProgress('scope-progress', 'read')
    expect(detector.observe('scope-progress', sample('p-2'))).not.toBeNull()
    detector.reset('scope-progress')
    detector.observe('scope-progress', sample('p-3'))
    detector.observeProgress('scope-progress', 'bash')
    // The matching success reset the window: the next failure starts a new run.
    expect(detector.observe('scope-progress', sample('p-4'))).toBeNull()
    expect(detector.scopeCount).toBe(1)
  })

  it('bounds both the observation window and the retained scope count', () => {
    const detector = new ScopedFailureDetector({ ...DEFAULT_FALLBACK_CONFIG, equivalentFailureThreshold: 20, observationWindow: 2 })
    // Nine distinct observations: the window keeps two while the seen guard trims.
    for (let index = 0; index < 9; index += 1) {
      detector.observe('scope-bounded', sample('bounded-' + String(index), { argumentsFingerprint: 'args-' + String(index) }))
    }
    expect(detector.scopeCount).toBe(1)
    for (let index = 0; index < 70; index += 1) {
      detector.observe('scope-' + String(index), sample('evict-' + String(index)))
    }
    expect(detector.scopeCount).toBeLessThanOrEqual(64)
    // The oldest scope was evicted; recent ones survive.
    expect(detector.observe('scope-69', sample('evict-recent'))).toBeNull()
    detector.reset('scope-69')
    expect(detector.scopeCount).toBe(63)
  })
})

describe('handoff-oscillation detector', () => {
  const config = { ...DEFAULT_FALLBACK_CONFIG, handoffOscillationThreshold: 2 }

  it('counts only a completed escalation-and-return cycle around the same block', () => {
    const detector = new HandoffOscillationDetector(config)
    expect(detector.observe('cycle-a', { kind: 'escalate', batchId: 'batch-1', blockSignature: null })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'escalate', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    // A forced handoff is not a Lead answer to the block.
    expect(detector.observe('cycle-a', { kind: 'forced', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    // A different block is not the same oscillation.
    expect(detector.observe('cycle-a', { kind: 'return_to_batch', batchId: 'batch-1', blockSignature: 'blocked on tests' })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'escalate', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'return_to_batch', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'escalate', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'rework', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBe(2)
    detector.reset('cycle-a')
    expect(detector.observe('cycle-a', { kind: 'escalate', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
    expect(detector.observe('cycle-a', { kind: 'return_to_batch', batchId: 'batch-1', blockSignature: 'blocked on review' })).toBeNull()
  })

  it('bounds the retained scope count', () => {
    const detector = new HandoffOscillationDetector({ ...config, handoffOscillationThreshold: 20 })
    for (let index = 0; index < 70; index += 1) {
      detector.observe('oscillation-' + String(index), { kind: 'escalate', batchId: null, blockSignature: 'block-' + String(index) })
    }
    expect(detector.observe('oscillation-69', { kind: 'return_to_batch', batchId: null, blockSignature: 'block-69' })).toBeNull()
  })
})

describe('fault classification', () => {
  const base = {
    stopReason: 'end',
    lastErrorText: null,
    approvalPending: false,
    stopRequested: false,
    pauseRequested: false,
    steering: false,
  }

  it('never reports user control or an approval wait as a failure', () => {
    expect(classifyFault({ ...base, stopRequested: true })).toBe('user-control')
    expect(classifyFault({ ...base, pauseRequested: true })).toBe('user-control')
    expect(classifyFault({ ...base, steering: true })).toBe('user-control')
    expect(classifyFault({ ...base, stopReason: 'aborted' })).toBe('user-control')
    expect(classifyFault({ ...base, stopReason: 'refusal' })).toBe('user-control')
    expect(classifyFault({ ...base, approvalPending: true })).toBe('awaiting-approval')
  })

  it('classifies resource faults by the real error text and defaults to abnormal-end', () => {
    expect(classifyFault({ ...base, lastErrorText: '429 too many requests' })).toBe('rate-limit')
    expect(classifyFault({ ...base, lastErrorText: 'fetch failed with ECONNRESET' })).toBe('network')
    expect(classifyFault({ ...base, lastErrorText: 'context length exceeded' })).toBe('budget')
    expect(classifyFault({ ...base, lastErrorText: 'compaction could not summarize' })).toBe('compaction')
    expect(classifyFault(base)).toBe('abnormal-end')
    expect(FORCED_HANDOFF_FAULTS).toEqual(['abnormal-end'])
  })
})

describe('forced handoff report', () => {
  it('renders only objective facts and marks missing attribution', () => {
    const minimal = buildForcedHandoffText({
      fault: 'abnormal-end',
      stopReason: 'error',
      batchId: null,
      activationId: null,
      sessionId: 'sidekick-report',
      errorSignature: '',
      evidenceRefs: [],
    })
    expect(minimal).toContain('- batch: none')
    expect(minimal).toContain('- activation: none')
    expect(minimal).toContain('- evidence entries: none indexed for this activation')
    expect(minimal).not.toContain('error signature')

    const attributed = buildForcedHandoffText({
      fault: 'abnormal-end',
      stopReason: 'error',
      batchId: 'batch-1',
      activationId: 'activation-1',
      sessionId: 'sidekick-report',
      errorSignature: 'command failed',
      evidenceRefs: ['ev_one', 'ev_two'],
    })
    expect(attributed).toContain('- batch: batch-1')
    expect(attributed).toContain('- activation: activation-1')
    expect(attributed).toContain('- error signature: command failed')
    expect(attributed).toContain('- evidence entries: ev_one, ev_two')
    expect(attributed).toContain('the batch remains resumable')
  })
})
