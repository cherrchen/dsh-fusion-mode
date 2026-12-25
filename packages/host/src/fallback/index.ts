/**
 * Deterministic runtime fallback of the collaboration domain (M6-F).
 *
 * The runtime is not a third agent. It observes objective events — native tool
 * outcomes and handoff history — keeps a bounded per-scope detection state,
 * classifies a fault, and decides between observe, nudge, forced handoff and
 * suspend. It never calls a model, never summarizes the task, never writes an
 * acceptance, and never clears a user control latch.
 *
 * Detection is deliberately conservative: two identical failures only count when
 * the tool name, a normalized argument fingerprint and a stable error signature
 * all match, and repeated handoffs only count when the same block signature
 * repeats. Thresholds are configuration, not tuned production values: real-model
 * calibration remains OQ-025/M9.
 *
 * @module @dsh-fusion-preset/host/fallback
 */

import type { RuntimeFaultClass } from '@dsh-fusion-preset/contracts'
import { hashPayload } from '../domain/identity.ts'

/** Runtime fallback configuration of one service row. */
export interface FallbackConfig {
  /** Identical consecutive failures that make a nudge candidate. */
  readonly equivalentFailureThreshold: number
  /** Bounded observation window per detection scope. */
  readonly observationWindow: number
  /** Repeated handoff cycles with the same block signature before intervening. */
  readonly handoffOscillationThreshold: number
  /** Whether the runtime may inject the observational nudge at all. */
  readonly nudgeEnabled: boolean
}

/** Conservative production defaults; M9 owns real calibration. */
export const DEFAULT_FALLBACK_CONFIG: FallbackConfig = {
  equivalentFailureThreshold: 3,
  observationWindow: 12,
  handoffOscillationThreshold: 2,
  nudgeEnabled: true,
}

/** At most this many scopes are retained; the oldest is evicted. */
const MAX_SCOPES = 64

/**
 * Evict the least recently tracked scopes until at most {@link MAX_SCOPES} remain.
 *
 * The order map is the recency authority: every state map keyed by the same
 * scope is dropped together with the scope. A map whose iterator disagrees with
 * its own size stops the walk instead of evicting an unnamed key.
 * @internal
 * @param order - tracked scopes in first-seen order.
 * @param keyed - per-scope state maps dropped together with the scope.
 */
export function evictOldestScopes(
  order: Map<string, true>,
  keyed: readonly { delete(key: string): boolean }[],
): void {
  while (order.size > MAX_SCOPES) {
    const oldest = order.keys().next().value
    if (oldest === undefined) break
    order.delete(oldest)
    for (const map of keyed) map.delete(oldest)
  }
}

/**
 * Validate one fallback configuration object.
 * @param raw - loader-supplied value.
 * @returns the validated configuration.
 * @throws {TypeError} when a field has the wrong type or range.
 */
export function parseFallbackConfig(raw: unknown): FallbackConfig {
  if (raw === undefined || raw === null) return DEFAULT_FALLBACK_CONFIG
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('dsh-fusion-preset-service: config.fallback must be a mapping')
  const record = raw as Record<string, unknown>
  const integer = (key: 'equivalentFailureThreshold' | 'observationWindow' | 'handoffOscillationThreshold', min: number, max: number): number => {
    const value = record[key]
    if (value === undefined) return DEFAULT_FALLBACK_CONFIG[key]
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      throw new TypeError('dsh-fusion-preset-service: config.fallback.' + key + ' must be an integer in [' + String(min) + ', ' + String(max) + ']')
    }
    return value
  }
  const nudge = record.nudgeEnabled
  if (nudge !== undefined && typeof nudge !== 'boolean') throw new TypeError('dsh-fusion-preset-service: config.fallback.nudgeEnabled must be a boolean')
  return {
    equivalentFailureThreshold: integer('equivalentFailureThreshold', 1, 20),
    observationWindow: integer('observationWindow', 2, 100),
    handoffOscillationThreshold: integer('handoffOscillationThreshold', 1, 20),
    nudgeEnabled: nudge === undefined ? DEFAULT_FALLBACK_CONFIG.nudgeEnabled : nudge,
  }
}

/** One objective tool outcome the detector may consider. */
export interface ToolFailureSample {
  /**
   * Identity of the real native event that produced this sample
   * (`<sessionId>:<eventSeq>:<phase>`). A duplicated delivery of the same event
   * is the same observation, never a second failure.
   */
  readonly occurrenceKey: string
  /** Native tool name. */
  readonly toolName: string
  /** Normalized argument fingerprint. */
  readonly argumentsFingerprint: string
  /** Stable error signature extracted from the real error text. */
  readonly errorSignature: string
  /** Batch the call belongs to, when attributable. */
  readonly batchId: string | null
  /** Activation that issued the call, when attributable. */
  readonly activationId: string | null
}

/** One detected candidate. */
export interface FailureCandidate {
  /** Logical identity of the repeated failure. */
  readonly key: string
  /** Number of consecutive identical failures observed. */
  readonly count: number
  /** Tool name of the repeated failure. */
  readonly toolName: string
}

/** Logical identity of one objectively identical failure. */
export function failureKey(sample: ToolFailureSample): string {
  return hashPayload({
    tool: sample.toolName,
    args: sample.argumentsFingerprint,
    error: sample.errorSignature,
    batch: sample.batchId,
    activation: sample.activationId,
  })
}

/**
 * Normalize one native error text into a stable signature.
 *
 * Only the leading line is used and volatile tokens (numbers, long hex runs and
 * absolute paths) are replaced, so the same failure class keeps the same
 * signature while two different errors never collapse into one.
 * @param text - raw native error text.
 * @returns a bounded stable signature, or an empty string when there is no text.
 */
export function errorSignatureOf(text: string | null): string {
  if (text === null) return ''
  const first = text.split('\n').map(line => line.trim()).find(line => line.length > 0) ?? ''
  return first
    .replace(/[0-9a-f]{16,}/giu, '<hex>')
    .replace(/\b\d+\b/gu, '<n>')
    .replace(/(?:[A-Za-z]:)?(?:\/[^\s:]+){2,}/gu, '<path>')
    .slice(0, 200)
}

/** Bounded, per-scope equivalent-failure detector. */
export class ScopedFailureDetector {
  private readonly windows = new Map<string, ToolFailureSample[]>()
  private readonly nudged = new Map<string, string>()
  private readonly order = new Map<string, true>()
  private readonly seen = new Map<string, string[]>()

  /**
   * @param config - validated fallback configuration.
   */
  constructor(private readonly config: FallbackConfig) {}

  /**
   * Observe one failed work outcome.
   * @param scopeKey - detection scope: domain + batch + activation generation.
   * @param sample - objective failure facts.
   * @returns the candidate when the identical failure repeated enough times.
   */
  observe(scopeKey: string, sample: ToolFailureSample): FailureCandidate | null {
    // One real native event is one observation. The same event cannot make the
    // equivalent-failure threshold look met (duplicate delivery, replay, a
    // second observer path) — only a *different* occurrence of the same failure
    // may advance the count.
    const seen = this.seen.get(scopeKey) ?? []
    if (seen.includes(sample.occurrenceKey)) return null
    seen.push(sample.occurrenceKey)
    while (seen.length > this.config.observationWindow * 4) seen.shift()
    this.seen.set(scopeKey, seen)
    const window = this.windows.get(scopeKey) ?? []
    window.push(sample)
    if (window.length > this.config.observationWindow) window.shift()
    this.windows.set(scopeKey, window)
    this.order.set(scopeKey, true)
    evictOldestScopes(this.order, [this.windows, this.nudged, this.seen])
    const latest = window.at(-1)!
    const key = failureKey(latest)
    let count = 0
    for (let index = window.length - 1; index >= 0; index -= 1) {
      if (failureKey(window[index]!) !== key) break
      count += 1
    }
    if (count < this.config.equivalentFailureThreshold) return null
    if (this.nudged.get(scopeKey) === key) return null
    this.nudged.set(scopeKey, key)
    return { key, count, toolName: latest.toolName }
  }

  /**
   * Record real progress of one scope.
   *
   * Only a success of the operation that was failing is a progress boundary: an
   * unrelated successful call (for example the outer program transport of a
   * failed inner call) must not erase a genuine run of failures. A matching
   * success breaks the run, so the next identical failure counts from one; the
   * one-nudge-per-scope-and-failure semantics survive the reset.
   * @param scopeKey - detection scope that made progress.
   * @param toolName - tool that succeeded.
   */
  observeProgress(scopeKey: string, toolName: string): void {
    const window = this.windows.get(scopeKey)
    if (window === undefined || window.length === 0) return
    if (window.at(-1)?.toolName !== toolName) return
    this.windows.set(scopeKey, [])
  }

  /**
   * Forget one detection scope (a new generation starts a clean window).
   * @param scopeKey - scope to forget.
   */
  reset(scopeKey: string): void {
    this.windows.delete(scopeKey)
    this.nudged.delete(scopeKey)
    this.order.delete(scopeKey)
    this.seen.delete(scopeKey)
  }

  /** Number of retained scopes, for bounded-state assertions. */
  get scopeCount(): number {
    return this.windows.size
  }
}

/** One handoff observation for the oscillation detector. */
export interface HandoffCycleSample {
  /** Handoff kind that moved control between the roles. */
  readonly kind: 'escalate' | 'return_to_batch' | 'rework' | 'forced'
  /** Batch the handoff belongs to. */
  readonly batchId: string | null
  /**
   * Stable signature of the blocking problem, when one is observable. Without
   * one, a cycle cannot be attributed to a repeated *same* block and the
   * detector stays silent instead of inventing an oscillation.
   */
  readonly blockSignature: string | null
}

/** Bounded handoff-oscillation detector. */
export class HandoffOscillationDetector {
  private readonly cycles = new Map<string, number>()
  private readonly pendingEscalations = new Map<string, string>()
  private readonly order = new Map<string, true>()

  /**
   * @param config - validated fallback configuration.
   */
  constructor(private readonly config: FallbackConfig) {}

  /**
   * Observe one handoff.
   *
   * One cycle is an escalation around a block followed by the Lead returning to
   * that same block: only completed cycles count, so a single escalation or a
   * legitimate round of different decisions never looks like oscillation.
   * @param scopeKey - domain + batch scope.
   * @param sample - handoff facts.
   * @returns the completed cycle count once the threshold is met.
   */
  observe(scopeKey: string, sample: HandoffCycleSample): number | null {
    this.order.set(scopeKey, true)
    evictOldestScopes(this.order, [this.cycles, this.pendingEscalations])
    if (sample.blockSignature === null) {
      this.pendingEscalations.delete(scopeKey)
      return null
    }
    const blockKey = hashPayload({ batch: sample.batchId, block: sample.blockSignature })
    if (sample.kind === 'escalate') {
      this.pendingEscalations.set(scopeKey, blockKey)
      return null
    }
    if (sample.kind === 'forced') return null
    const pending = this.pendingEscalations.get(scopeKey)
    if (pending === undefined || pending !== blockKey) {
      this.pendingEscalations.delete(scopeKey)
      return null
    }
    this.pendingEscalations.delete(scopeKey)
    const count = (this.cycles.get(scopeKey) ?? 0) + 1
    this.cycles.set(scopeKey, count)
    return count >= this.config.handoffOscillationThreshold ? count : null
  }

  /**
   * Forget one scope.
   * @param scopeKey - scope to forget.
   */
  reset(scopeKey: string): void {
    this.cycles.delete(scopeKey)
    this.pendingEscalations.delete(scopeKey)
    this.order.delete(scopeKey)
  }
}

/** Facts the classifier may use; every field is a real runtime fact. */
export interface FaultClassificationInput {
  /** Native stop reason of the settled activation. */
  readonly stopReason: string
  /** Bounded native error text, when the turn carried one. */
  readonly lastErrorText: string | null
  /** Whether an approval of this domain is still held. */
  readonly approvalPending: boolean
  /** Whether the permanent Stop latch is set. */
  readonly stopRequested: boolean
  /** Whether the reversible Pause latch is set. */
  readonly pauseRequested: boolean
  /** Whether a user steering correction is converging. */
  readonly steering: boolean
}

/**
 * Classify one abnormal end into the deterministic fault vocabulary.
 *
 * User control and an approval wait outrank everything: they are not failures.
 * Resource faults are classified so they are never reported as a cognition
 * problem, and only an otherwise unexplained abnormal end becomes a forced
 * handoff candidate.
 * @param input - real runtime facts.
 * @returns the fault class.
 */
export function classifyFault(input: FaultClassificationInput): RuntimeFaultClass {
  if (input.stopRequested || input.pauseRequested || input.steering) return 'user-control'
  // A native Turn cancellation is not a trusted Global Stop and never proves
  // domain-wide convergence. It is nevertheless a non-failure terminal fact:
  // neither the browser's local Cancel nor an internal business cancellation
  // may manufacture a forced handoff and wake the Lead.
  if (input.stopReason === 'aborted' || input.stopReason === 'refusal') return 'user-control'
  if (input.approvalPending) return 'awaiting-approval'
  const text = input.lastErrorText ?? ''
  if (/\b(429|rate[\s-]?limit|too many requests)\b/iu.test(text)) return 'rate-limit'
  if (/\b(ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|502|503|504|network)\b/iu.test(text)) return 'network'
  if (/\b(context length|max[\s-]?tokens?|token budget|budget exceeded)\b/iu.test(text)) return 'budget'
  if (/\b(compact|compaction|summariz)/iu.test(text)) return 'compaction'
  return 'abnormal-end'
}

/** Fault classes that may justify waking the Lead with a forced handoff. */
export const FORCED_HANDOFF_FAULTS: readonly RuntimeFaultClass[] = ['abnormal-end']

/**
 * Build the objective payload of one forced handoff.
 * @param facts - objective trigger facts; never a model summary.
 * @returns the bounded report text delivered to the Lead.
 */
export function buildForcedHandoffText(facts: {
  readonly fault: RuntimeFaultClass
  readonly stopReason: string
  readonly batchId: string | null
  readonly activationId: string | null
  readonly sessionId: string
  readonly errorSignature: string
  readonly evidenceRefs: readonly string[]
}): string {
  const lines = [
    'Fusion runtime fallback report (objective facts only, not a completion and not an acceptance).',
    '- trigger: ' + facts.fault,
    '- native stop reason: ' + facts.stopReason,
    '- batch: ' + (facts.batchId ?? 'none'),
    '- activation: ' + (facts.activationId ?? 'none'),
    '- Sidekick Session: ' + facts.sessionId,
  ]
  if (facts.errorSignature.length > 0) lines.push('- error signature: ' + facts.errorSignature)
  lines.push('- evidence entries: ' + (facts.evidenceRefs.length === 0 ? 'none indexed for this activation' : facts.evidenceRefs.join(', ')))
  lines.push('The Sidekick ended without a legal handoff. Query its raw tool calls and the workspace before deciding; the batch remains resumable.')
  return lines.join('\n')
}
