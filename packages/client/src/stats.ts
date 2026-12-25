/**
 * Lead-scoped run statistics of one Fusion collaboration domain.
 *
 * Native Session projections are the only counter source: `sessionStats` for
 * turns, steps and decode timing, `tokenUsage` for the token and cache
 * counters, and `modelSelection` for the model a request actually used. The
 * store subscribes to the Lead Session unconditionally, to the current Sidekick
 * and to the live Sidekick identity, and completes the scope the client cannot
 * read itself with the Host-folded `statsAggregate` of every Sidekick no live
 * Agent owns. Ended identities are never added again, so a reload keeps the
 * totals instead of losing them and nothing is counted twice.
 *
 * Any native face change or Session-list change schedules one microtask-batched
 * recompute; a snapshot is published only when its content really changed, so
 * `getSnapshot()` keeps a stable reference between changes and React never
 * observes a snapshot that lags the native data. A counter the native data does
 * not expose stays undefined instead of becoming zero, and `coverage` reports
 * how much of the whole collaboration scope the totals really cover: a partial
 * sum is never presented as a complete total, and the Lead's own statistics
 * missing keeps the whole snapshot partial. The Host aggregate is used only
 * while it covers the durable identities this client can see; while a new fold
 * is pending the value is null and the snapshot is explicitly partial. Cache
 * hit ratio and generation rate are recomputed from raw counters over matching
 * coverage, never summed from per-role rates.
 *
 * @module @dsh-fusion-preset/client/stats
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ISessions, SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { normalizeTokenUsage, type FusionProjectionView, type FusionStatsAggregate, type FusionStatsTotals, type NormalizedTokenTotals } from '@dsh-fusion-preset/contracts'
import { isPlainRecord } from './guards.ts'

/** One role's raw counters, each undefined when the native data is missing. */
export interface FusionRoleFigures {
  /** Completed turns. */
  readonly turns: number | undefined
  /** Tool steps. */
  readonly steps: number | undefined
  /** Uncached input tokens. */
  readonly inputTokens: number | undefined
  /** Output tokens. */
  readonly outputTokens: number | undefined
  /** Cache read tokens. */
  readonly cacheReadTokens: number | undefined
  /** Cache write tokens. */
  readonly cacheWriteTokens: number | undefined
  /** Decoded tokens. */
  readonly decodeTokens: number | undefined
  /** Decode time in milliseconds. */
  readonly decodeMs: number | undefined
  /** Model execution time in milliseconds, when the native counter exists. */
  readonly llmMs?: number | undefined
  /** Tool execution time in milliseconds, when the native counter exists. */
  readonly toolMs?: number | undefined
  /** Total first-token latency in milliseconds, present only with its paired step count. */
  readonly ttftMs?: number | undefined
  /** Number of first-token latency observations, present only with its paired duration. */
  readonly ttftSteps?: number | undefined
  /** Model the Session's latest request used, when the native data exposes it. */
  readonly model: string | null
  /** True when at least one real counter was available for this role. */
  readonly hasData: boolean
}

/** How much of the Lead's whole Sidekick history a snapshot covers. */
export type FusionStatsCoverage = 'complete' | 'partial' | 'unavailable'

/** Detail of an incomplete statistics aggregation. */
export interface FusionStatsMissing {
  /**
   * Sessions in the aggregation scope whose counters are not fully known.
   *
   * The scope contains the Lead Session itself, every locally read Sidekick and
   * every Host-folded Session, so the Lead is counted here when its own
   * statistics are missing. It is zero while the whole scope is unknown
   * (`coverage` is `unavailable`), because no partial total exists to explain.
   */
  readonly sessions: number
  /** Counter names whose totals are partial rather than complete. */
  readonly metrics: readonly string[]
}

/** Per-role completeness of the optional timing counters. */
interface FusionPerformanceRoleCoverage {
  readonly llmMs: boolean
  readonly toolMs: boolean
  readonly ttft: boolean
}

/** Completeness of the optional timing counters by role. */
interface FusionPerformanceCoverage {
  readonly lead: FusionPerformanceRoleCoverage
  readonly sidekick: FusionPerformanceRoleCoverage
}

/** Whether derived Token and decode readings are complete for one role. */
interface FusionRoleCoverage {
  readonly tokens: boolean
  readonly decode: boolean
}

/** One frozen statistics snapshot. */
export interface FusionStatsSnapshot {
  /** Lead Session identity this snapshot belongs to. */
  readonly leadSessionId: string
  /** Lead figures. */
  readonly lead: FusionRoleFigures
  /** Sidekick figures folded over every Sidekick identity and the historical aggregate. */
  readonly sidekick: FusionRoleFigures
  /** Overall figures folded over the Lead and every Sidekick. */
  readonly overall: FusionRoleFigures
  /** Exact durable Sidekick identity count published by the Host, when the wire provides it. */
  readonly sidekickIdentityCount?: number | undefined
  /** Completeness of the optional timing counters, independently of the old statistics families. */
  readonly performanceCoverage: FusionPerformanceCoverage
  /** Completeness of each role's Token and decode scope for derived readings. */
  readonly roleCoverage: Readonly<Record<'lead' | 'sidekick', FusionRoleCoverage>>
  /** Number of Sidekick Native Sessions the fold covers. */
  readonly sidekickSessions: number
  /** Unique model ids observed in the folded requests. */
  readonly models: readonly string[]
  /** Actual-used model ids observed across all legal historical Sidekick identities. */
  readonly sidekickModels: readonly string[]
  /** Cache hit ratio over raw counters, or null when the covered scope mismatches. */
  readonly cacheHitRatio: number | null
  /** Weighted generation rate in tokens per second, or null without complete timing data. */
  readonly generationRate: number | null
  /**
   * Coverage of the whole collaboration scope this snapshot claims: the Lead,
   * the current live Sidekick and every Sidekick the Host folded.
   */
  readonly coverage: FusionStatsCoverage
  /** True exactly when `coverage` is `partial`; convenient for a UI marker. */
  readonly partial: boolean
  /** What the snapshot cannot present as a complete total. */
  readonly missing: FusionStatsMissing
}

/** Counter names of the `sessionStats` projection family. */
const SESSION_STATS_METRICS = ['turns', 'steps', 'decodeTokens', 'decodeMs'] as const

/** Counter names of the `tokenUsage` projection family. */
const TOKEN_METRICS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const

/** The empty counter set of one role. */
function emptyFigures(): FusionRoleFigures {
  return {
    turns: undefined,
    steps: undefined,
    inputTokens: undefined,
    outputTokens: undefined,
    cacheReadTokens: undefined,
    cacheWriteTokens: undefined,
    decodeTokens: undefined,
    decodeMs: undefined,
    llmMs: undefined,
    toolMs: undefined,
    ttftMs: undefined,
    ttftSteps: undefined,
    model: null,
    hasData: false,
  }
}

/** Read one finite non-negative number from a record. */
function readCount(record: Record<string, unknown> | null, key: string): number | undefined {
  if (record === null) return undefined
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Render one recorded model selection as `provider/model`, or null without a model id. */
function selectionLabelOf(value: unknown): string | null {
  if (!isPlainRecord(value)) return null
  const provider = typeof value.provider === 'string' ? value.provider : null
  const model = typeof value.model === 'string' ? value.model : null
  if (model === null) return null
  return provider === null ? model : provider + '/' + model
}

/**
 * Extract the model a Session actually used from its native selection value.
 *
 * The native `modelSelection` projection is `{ lastUsed, next }`; a bare
 * `{ provider, model }` selection is accepted too so the same helper serves
 * the Session-summary fallback and direct projections.
 */
function modelOf(value: unknown): string | null {
  // A bare selection is an already-resolved model identity from a summary
  // fallback; it names the used model directly.
  const direct = selectionLabelOf(value)
  if (direct !== null) return direct
  if (!isPlainRecord(value)) return null
  // A projection face holds the STATE ({ lastUsed, pending }); a Session-list
  // summary holds the WIRE view ({ lastUsed, next }). Only `lastUsed` names a
  // model a request really used. A pending/next selection is configuration for
  // the next request, never execution, so it must not appear in the actual-use
  // statistics before that request happens.
  return selectionLabelOf(value.lastUsed)
}

/**
 * Read the token totals of one native tokenUsage value.
 *
 * A projection face holds the state (the totals inside a totals member); a
 * Session-summary block holds the wire view, which is the flat totals object.
 * @param value - native tokenUsage value from a face or a summary.
 * @returns the totals record, or null when the value carries none.
 */
function usageTotalsOf(value: unknown): NormalizedTokenTotals | null {
  // One normalization shared with the Host: the live face holds the projection
  // state and the wire/summary view holds the flat totals.
  return normalizeTokenUsage(value)
}

/**
 * Read one Session's role figures from its native projections.
 * @param sessionStats - the native `sessionStats` projection value.
 * @param tokenUsage - the native `tokenUsage` projection value.
 * @param modelSelection - the native `modelSelection` projection value.
 * @returns the role figures; counters the native data does not expose stay undefined.
 */
export function figuresOf(sessionStats: unknown, tokenUsage: unknown, modelSelection: unknown): FusionRoleFigures {
  const stats = isPlainRecord(sessionStats) ? sessionStats : null
  const totals = usageTotalsOf(tokenUsage)
  const ttftMs = readCount(stats, 'ttftMs')
  const ttftSteps = readCount(stats, 'ttftSteps')
  const validTtft = ttftMs !== undefined && ttftSteps !== undefined
  const figures: FusionRoleFigures = {
    turns: readCount(stats, 'turns'),
    steps: readCount(stats, 'steps'),
    inputTokens: totals === null ? undefined : totals.uncachedInputTokens,
    outputTokens: totals === null ? undefined : totals.outputTokens,
    cacheReadTokens: totals === null ? undefined : totals.cacheReadTokens,
    cacheWriteTokens: totals === null ? undefined : totals.cacheWriteTokens,
    decodeTokens: readCount(stats, 'decodeTokens'),
    decodeMs: readCount(stats, 'decodeMs'),
    llmMs: readCount(stats, 'llmMs'),
    toolMs: readCount(stats, 'toolMs'),
    ttftMs: validTtft ? ttftMs : undefined,
    ttftSteps: validTtft ? ttftSteps : undefined,
    model: modelOf(modelSelection),
    hasData: false,
  }
  return { ...figures, hasData: hasAnyData(figures) }
}

/** Whether one figure set carries at least one real counter. */
function hasAnyData(figures: FusionRoleFigures): boolean {
  return figures.turns !== undefined
    || figures.steps !== undefined
    || figures.inputTokens !== undefined
    || figures.outputTokens !== undefined
    || figures.cacheReadTokens !== undefined
    || figures.cacheWriteTokens !== undefined
    || figures.decodeTokens !== undefined
    || figures.llmMs !== undefined
    || figures.toolMs !== undefined
    || figures.ttftMs !== undefined
    || figures.ttftSteps !== undefined
}

/** Whether every `sessionStats` counter was exposed for one Session. */
function statsCompleteOf(figures: FusionRoleFigures): boolean {
  return figures.turns !== undefined
    && figures.steps !== undefined
    && figures.decodeTokens !== undefined
    && figures.decodeMs !== undefined
}

/** Whether every `tokenUsage` counter was exposed for one Session. */
function tokensCompleteOf(figures: FusionRoleFigures): boolean {
  return figures.inputTokens !== undefined
    && figures.outputTokens !== undefined
    && figures.cacheReadTokens !== undefined
    && figures.cacheWriteTokens !== undefined
}

/**
 * Whether the optional timing counters are present for one directly read Session.
 * @param figures - one Session's raw figures.
 * @returns independent completeness facts; TTFT is true only for its native pair.
 */
function performanceCoverageOf(figures: FusionRoleFigures): FusionPerformanceRoleCoverage {
  return {
    llmMs: figures.llmMs !== undefined,
    toolMs: figures.toolMs !== undefined,
    ttft: figures.ttftMs !== undefined && figures.ttftSteps !== undefined,
  }
}

/** Sum two optional counters; both undefined stays undefined. */
function addOptional(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined && right === undefined) return undefined
  return (left ?? 0) + (right ?? 0)
}

/** Read one Host-folded nullable total as an optional counter. */
function optionalCount(value: number | null | undefined): number | undefined {
  return value ?? undefined
}

/**
 * Convert the Host-folded nullable totals into role figures.
 * @param aggregate - Host-folded aggregate of the historical Sidekick scope.
 * @returns the folded figures; a null total stays undefined.
 */
function aggregateFiguresOf(aggregate: FusionStatsAggregate): FusionRoleFigures {
  const totals: FusionStatsTotals = aggregate.totals
  const ttftMs = optionalCount(totals.ttftMs)
  const ttftSteps = optionalCount(totals.ttftSteps)
  const validTtft = ttftMs !== undefined && ttftSteps !== undefined
  const figures: FusionRoleFigures = {
    turns: optionalCount(totals.turns),
    steps: optionalCount(totals.steps),
    inputTokens: optionalCount(totals.inputTokens),
    outputTokens: optionalCount(totals.outputTokens),
    cacheReadTokens: optionalCount(totals.cacheReadTokens),
    cacheWriteTokens: optionalCount(totals.cacheWriteTokens),
    decodeTokens: optionalCount(totals.decodeTokens),
    decodeMs: optionalCount(totals.decodeMs),
    llmMs: optionalCount(totals.llmMs),
    toolMs: optionalCount(totals.toolMs),
    ttftMs: validTtft ? ttftMs : undefined,
    ttftSteps: validTtft ? ttftSteps : undefined,
    model: null,
    hasData: false,
  }
  return { ...figures, hasData: hasAnyData(figures) }
}

/**
 * Fold two figure sets, keeping missing values missing instead of zero.
 * @param left - accumulated figures.
 * @param right - figures to add.
 * @returns the summed figures; a counter both sides lack stays undefined.
 */
export function foldFigures(left: FusionRoleFigures, right: FusionRoleFigures): FusionRoleFigures {
  const folded: FusionRoleFigures = {
    turns: addOptional(left.turns, right.turns),
    steps: addOptional(left.steps, right.steps),
    inputTokens: addOptional(left.inputTokens, right.inputTokens),
    outputTokens: addOptional(left.outputTokens, right.outputTokens),
    cacheReadTokens: addOptional(left.cacheReadTokens, right.cacheReadTokens),
    cacheWriteTokens: addOptional(left.cacheWriteTokens, right.cacheWriteTokens),
    decodeTokens: addOptional(left.decodeTokens, right.decodeTokens),
    decodeMs: addOptional(left.decodeMs, right.decodeMs),
    llmMs: addOptional(left.llmMs, right.llmMs),
    toolMs: addOptional(left.toolMs, right.toolMs),
    ttftMs: addOptional(left.ttftMs, right.ttftMs),
    ttftSteps: addOptional(left.ttftSteps, right.ttftSteps),
    model: right.model ?? left.model,
    hasData: false,
  }
  return { ...folded, hasData: hasAnyData(folded) }
}

/**
 * Compute a cache hit ratio from raw counters.
 * @param cacheRead - cache read tokens.
 * @param uncachedInput - uncached input tokens.
 * @param cacheWrite - cache-write tokens, part of the native billed-input denominator.
 * @returns the ratio in [0, 1], or null when no denominator exists.
 */
export function cacheHitRatioOf(cacheRead: number | undefined, uncachedInput: number | undefined, cacheWrite: number | undefined): number | null {
  if (cacheRead === undefined || uncachedInput === undefined || cacheWrite === undefined) return null
  const denominator = cacheRead + uncachedInput + cacheWrite
  return denominator === 0 ? null : cacheRead / denominator
}

/**
 * Compute a weighted generation rate.
 * @param decodeTokens - decoded tokens.
 * @param decodeMs - decode time in milliseconds.
 * @returns tokens per second, or null without a positive denominator.
 */
export function generationRateOf(decodeTokens: number | undefined, decodeMs: number | undefined): number | null {
  if (decodeTokens === undefined || decodeMs === undefined || decodeMs <= 0) return null
  return (decodeTokens / decodeMs) * 1000
}

/** One observable projection value face (the native client store contract). */
interface ProjectionFace {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
}

/** Projection faces of one bound Native Session together with their release handle. */
export interface SessionFaces {
  readonly binding: SessionBinding
  readonly stats: ProjectionFace
  readonly usage: ProjectionFace
  readonly model: ProjectionFace
  /** Detach every face subscription exactly once. */
  release(): void
}

/**
 * Subscribe to the three native statistics faces of one Session binding.
 * @param binding - live Session binding that owns the faces.
 * @param onChange - callback fired by any face change while the set is live.
 * @returns the face set; its release detaches every subscription.
 */
export function facesOf(binding: SessionBinding, onChange: () => void): SessionFaces {
  const projections = binding.session.projections
  const stats = projections.faceOf('sessionStats')
  const usage = projections.faceOf('tokenUsage')
  const model = projections.faceOf('modelSelection')
  let active = true
  // A released face set never reaches the store, even if a stale face still
  // delivers a callback after its subscription was removed.
  const listener = (): void => {
    if (active) onChange()
  }
  const releases = [stats.subscribe(listener), usage.subscribe(listener), model.subscribe(listener)]
  return {
    binding,
    stats,
    usage,
    model,
    release: (): void => {
      if (!active) return
      active = false
      for (const release of releases.splice(0)) release()
    },
  }
}

/** One Session's figures and what the native data exposed for it. */
interface SessionRead {
  readonly figures: FusionRoleFigures
  readonly statsComplete: boolean
  readonly tokensComplete: boolean
}

/** Whether two optional counters are equal. */
function sameOptional(left: number | undefined, right: number | undefined): boolean {
  return left === right
}

/** Whether two figure sets carry exactly the same content. */
function sameFigures(left: FusionRoleFigures, right: FusionRoleFigures): boolean {
  return sameOptional(left.turns, right.turns)
    && sameOptional(left.steps, right.steps)
    && sameOptional(left.inputTokens, right.inputTokens)
    && sameOptional(left.outputTokens, right.outputTokens)
    && sameOptional(left.cacheReadTokens, right.cacheReadTokens)
    && sameOptional(left.cacheWriteTokens, right.cacheWriteTokens)
    && sameOptional(left.decodeTokens, right.decodeTokens)
    && sameOptional(left.decodeMs, right.decodeMs)
    && sameOptional(left.llmMs, right.llmMs)
    && sameOptional(left.toolMs, right.toolMs)
    && sameOptional(left.ttftMs, right.ttftMs)
    && sameOptional(left.ttftSteps, right.ttftSteps)
    && left.model === right.model
    && left.hasData === right.hasData
}

/** Whether two string lists carry exactly the same entries in the same order. */
function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/** Whether two optional performance-coverage values carry exactly the same facts. */
function samePerformanceCoverage(left: FusionPerformanceCoverage, right: FusionPerformanceCoverage): boolean {
  return left.lead.llmMs === right.lead.llmMs
    && left.lead.toolMs === right.lead.toolMs
    && left.lead.ttft === right.lead.ttft
    && left.sidekick.llmMs === right.sidekick.llmMs
    && left.sidekick.toolMs === right.sidekick.toolMs
    && left.sidekick.ttft === right.sidekick.ttft
}

/** Whether two snapshots carry exactly the same content. */
function sameSnapshot(left: FusionStatsSnapshot, right: FusionStatsSnapshot): boolean {
  return left.leadSessionId === right.leadSessionId
    && sameFigures(left.lead, right.lead)
    && sameFigures(left.sidekick, right.sidekick)
    && sameFigures(left.overall, right.overall)
    && left.sidekickIdentityCount === right.sidekickIdentityCount
    && samePerformanceCoverage(left.performanceCoverage, right.performanceCoverage)
    && left.roleCoverage.lead.tokens === right.roleCoverage.lead.tokens
    && left.roleCoverage.lead.decode === right.roleCoverage.lead.decode
    && left.roleCoverage.sidekick.tokens === right.roleCoverage.sidekick.tokens
    && left.roleCoverage.sidekick.decode === right.roleCoverage.sidekick.decode
    && left.sidekickSessions === right.sidekickSessions
    && sameStrings(left.models, right.models)
    && sameStrings(left.sidekickModels, right.sidekickModels)
    && left.cacheHitRatio === right.cacheHitRatio
    && left.generationRate === right.generationRate
    && left.coverage === right.coverage
    && left.partial === right.partial
    && left.missing.sessions === right.missing.sessions
    && sameStrings(left.missing.metrics, right.missing.metrics)
}

/**
 * Build the Session identities one reconcile pass must follow.
 *
 * Exported for the defensive duplicate-identity arm: the store's own history
 * never carries the Lead, so the guard is only reachable with crafted input.
 * @internal
 * @param leadSessionId - Fusion Lead identity.
 * @param history - Sidekick identities the store currently follows.
 * @param bindingOf - resolves one Session's live binding.
 * @returns the wanted identities with their bindings, Lead first.
 */
export function reconcileWanted(
  leadSessionId: string,
  history: readonly string[],
  bindingOf: (sessionId: string) => SessionBinding | undefined,
): Map<string, SessionBinding | undefined> {
  const wanted = new Map<string, SessionBinding | undefined>()
  wanted.set(leadSessionId, bindingOf(leadSessionId))
  for (const sessionId of history) {
    if (!wanted.has(sessionId)) wanted.set(sessionId, bindingOf(sessionId))
  }
  return wanted
}

/**
 * Fold the statistics of one Lead Session and every Sidekick it created.
 *
 * The store is read-only: it subscribes to the native projection faces of the
 * Lead, the current Sidekick and the bounded history identities, and recomputes
 * one immutable snapshot on a microtask after any change. It never opens a
 * Session, resumes an Agent or issues a model request. A history identity the
 * client has not opened contributes its token counters from the Session-list
 * summary and stays marked as partial coverage rather than reported as zero.
 */
export class FusionStatsStore {
  private history: readonly string[] = []

  private aggregate: FusionStatsAggregate | null = null
  /** Exact durable Sidekick identity count published by the Host, when known. */
  private sidekickIdentityCount: number | undefined
  /** Lifecycle state the projection last reported for each history identity. */
  private states = new Map<string, string>()

  private readonly faces = new Map<string, SessionFaces>()

  private readonly listeners = new Set<() => void>()

  private snapshot: FusionStatsSnapshot

  private disposed = false

  private scheduled = false

  private readonly unsubscribers: (() => void)[] = []

  /**
   * @param sessions - client Session controller.
   * @param leadSessionId - Fusion Lead this store is scoped to.
   */
  constructor(private readonly sessions: ISessions, readonly leadSessionId: string) {
    // The Lead Session is subscribed unconditionally: it is not part of the
    // Sidekick history the projection carries.
    this.reconcile()
    this.snapshot = this.compute()
    this.unsubscribers.push(sessions.list.subscribe(() => { this.schedule() }))
  }

  /**
   * Replace the Sidekick identity set and the Host-folded durable aggregate.
   *
   * A view for another Lead is ignored and keeps the current data.
   * @param view - current validated projection, or null before one exists.
   */
  setView(view: FusionProjectionView | null): void {
    if (this.disposed || view === null) return
    if (view.leadSessionId !== this.leadSessionId) return
    const identities = new Set<string>()
    const states = new Map<string, string>()
    if (view.present) {
      if (view.sidekickSessionId !== null) identities.add(view.sidekickSessionId)
      // The Host's durable binding lifecycle is the counting authority. A
      // *displayed* Sidekick can be retained or ended: assuming the current
      // navigation identity is live made the client read it locally while the
      // Host aggregate already contained it, so the Session was counted twice
      // and its counters doubled.
      for (const entry of view.sidekickHistory) {
        identities.add(entry.sessionId)
        states.set(entry.sessionId, entry.state)
      }
      // A displayed identity the bounded history does not describe is the live
      // current Sidekick, unless the Host already reports its activity as ended.
      if (view.sidekickSessionId !== null && !states.has(view.sidekickSessionId)) {
        states.set(view.sidekickSessionId, view.sidekickActivity === 'ended' ? 'ended' : 'live')
      }
    }
    this.states = states
    // A Sidekick identity is never the Lead's own Session; counting it once
    // also keeps a current Sidekick repeated in the history from double counting.
    identities.delete(this.leadSessionId)
    const history = [...identities].sort()
    this.history = history
    this.aggregate = view.present ? view.statsAggregate : null
    this.sidekickIdentityCount = view.present ? view.sidekickIdentityCount : undefined
    this.reconcile()
    this.publish()
  }

  /** Read the current frozen snapshot. */
  getSnapshot = (): FusionStatsSnapshot => this.snapshot

  /** Subscribe to changes. */
  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Release every face and listener; no notification follows. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe()
    for (const faces of this.faces.values()) faces.release()
    this.faces.clear()
    this.listeners.clear()
  }

  /** Schedule one microtask-batched recompute and notification. */
  private schedule(): void {
    if (this.disposed || this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (this.disposed) return
      this.reconcile()
      this.publish()
    })
  }

  /**
   * Attach or detach projection faces for the current scope.
   *
   * The binding is re-resolved on every pass: a replaced Session binding (a new
   * object for the same Session identity) rebuilds that Session's faces, and a
   * history identity that left the projection has its faces released.
   * @internal
   */
  reconcile(): void {
    if (this.disposed) return
    const wanted = reconcileWanted(
      this.leadSessionId,
      this.history,
      sessionId => this.sessions.binding(sessionId as SessionId),
    )
    for (const [sessionId, faces] of [...this.faces.entries()]) {
      const binding = wanted.get(sessionId)
      if (binding === faces.binding) continue
      faces.release()
      this.faces.delete(sessionId)
    }
    for (const [sessionId, binding] of wanted) {
      if (binding === undefined || this.faces.has(sessionId)) continue
      this.faces.set(sessionId, facesOf(binding, () => { this.schedule() }))
    }
  }

  /**
   * Compute and publish one snapshot when its content changed.
   * @internal
   */
  publish(): void {
    if (this.disposed) return
    const next = this.compute()
    if (sameSnapshot(this.snapshot, next)) return
    this.snapshot = next
    for (const listener of [...this.listeners]) listener()
  }

  /** Build one snapshot from the current native data. */
  private compute(): FusionStatsSnapshot {
    const list = this.sessions.list.getSnapshot()
    const summaryOf = (sessionId: string): Record<string, unknown> | null => {
      const summary = list.byId[sessionId as SessionId]
      if (summary === undefined || summary.projectionValues === undefined) return null
      return summary.projectionValues as Record<string, unknown>
    }
    const readOf = (sessionId: string): SessionRead => {
      const faces = this.faces.get(sessionId)
      const summary = summaryOf(sessionId)
      const figures = figuresOf(
        faces?.stats.getSnapshot() ?? summary?.sessionStats ?? null,
        faces?.usage.getSnapshot() ?? summary?.tokenUsage ?? null,
        faces?.model.getSnapshot() ?? summary?.modelSelection ?? null,
      )
      return {
        figures,
        statsComplete: statsCompleteOf(figures),
        tokensComplete: tokensCompleteOf(figures),
      }
    }
    const models: string[] = []
    const sidekickModels: string[] = []
    const addModel = (model: string | null, target: string[] = models): void => {
      if (model !== null && !target.includes(model)) target.push(model)
    }
    const lead = readOf(this.leadSessionId)
    addModel(lead.figures.model)
    const aggregate = this.aggregate
    // The Host folds every Sidekick that no live Agent owns. Adding such a
    // Session locally too would double count, and also recompute the very
    // counters that are missing after a reload; only a live Sidekick is read
    // from its face. The Host publishes no aggregate while its fold does not
    // describe the current scope, so a null value here means "unknown, not
    // zero" and the snapshot stays partial.
    // Exactly one counting owner per Native Session: a live/created identity is
    // read by the client, every retained or ended one by the Host aggregate.
    const durableHistory = this.history.filter(sessionId => {
      const state = this.states.get(sessionId)
      return state !== 'live' && state !== 'created'
    })
    // The aggregate is only usable when it really covers the durable identities
    // the client can see. A smaller declared scope means the Host value and the
    // visible identities disagree: nothing may be skipped locally, or a Session
    // would silently disappear from the totals.
    const usableAggregate = aggregate !== null && aggregate.sessions >= durableHistory.length ? aggregate : null
    const foldedByAggregate = usableAggregate === null ? new Set<string>() : new Set(durableHistory)
    const historyReads: SessionRead[] = []
    let sidekick = emptyFigures()
    for (const sessionId of this.history) {
      if (foldedByAggregate.has(sessionId)) continue
      const read = readOf(sessionId)
      historyReads.push(read)
      addModel(read.figures.model, sidekickModels)
      sidekick = foldFigures(sidekick, read.figures)
    }
    if (usableAggregate !== null) {
      for (const model of usableAggregate.models) {
        addModel(model)
        addModel(model, sidekickModels)
      }
      sidekick = foldFigures(sidekick, aggregateFiguresOf(usableAggregate))
    }
    const overall = foldFigures(lead.figures, sidekick)
    /**
     * Whether one counter is known for every Session the totals claim to cover:
     * the Lead, each locally read Sidekick and every Host-folded Session.
     */
    const metricComplete = (
      key: (typeof SESSION_STATS_METRICS)[number] | (typeof TOKEN_METRICS)[number],
      family: 'stats' | 'token',
    ): boolean => {
      if (lead.figures[key] === undefined) return false
      for (const read of historyReads) {
        if (read.figures[key] === undefined) return false
      }
      if (usableAggregate === null) return false
      if (usableAggregate.counted !== usableAggregate.sessions) return false
      // An empty fold contributes no counter, so it cannot make a locally known
      // one unknown; a non-empty fold must have contributed this family and the
      // raw counter itself.
      if (usableAggregate.sessions === 0) return true
      if (family === 'stats' && !usableAggregate.statsComplete) return false
      if (family === 'token' && !usableAggregate.tokensComplete) return false
      return usableAggregate.totals[key] !== null
    }
    const statsFamilyComplete = SESSION_STATS_METRICS.every(key => metricComplete(key, 'stats'))
    const tokenFamilyComplete = TOKEN_METRICS.every(key => metricComplete(key, 'token'))
    // A complete total needs every counter of the Lead too: a missing Lead
    // statistic makes the overall sum partial even when every Sidekick is known.
    const coverage: FusionStatsCoverage = !overall.hasData
      ? 'unavailable'
      : statsFamilyComplete && tokenFamilyComplete ? 'complete' : 'partial'
    const missingMetrics: string[] = []
    if (coverage !== 'unavailable') {
      for (const key of SESSION_STATS_METRICS) if (!metricComplete(key, 'stats')) missingMetrics.push(key)
      for (const key of TOKEN_METRICS) if (!metricComplete(key, 'token')) missingMetrics.push(key)
    }
    let missingSessions = 0
    if (coverage !== 'unavailable') {
      if (!lead.figures.hasData || !lead.statsComplete || !lead.tokensComplete) missingSessions += 1
      for (const read of historyReads) {
        if (!read.figures.hasData || !read.statsComplete || !read.tokensComplete) missingSessions += 1
      }
      if (usableAggregate === null) {
        if (aggregate !== null) missingSessions += aggregate.sessions
      } else if (!usableAggregate.statsComplete
        || !usableAggregate.tokensComplete
        || usableAggregate.counted !== usableAggregate.sessions) {
        missingSessions += usableAggregate.sessions
      }
    }
    // The cache ratio needs one numerator and one denominator over the same
    // sessions; a scope where some Session lacks either counter stays null.
    const sidekickTokenScopeComplete = usableAggregate !== null
      && usableAggregate.counted === usableAggregate.sessions
      && (usableAggregate.sessions === 0 || (usableAggregate.tokensComplete
        && usableAggregate.totals.inputTokens !== null
        && usableAggregate.totals.cacheReadTokens !== null
        && usableAggregate.totals.cacheWriteTokens !== null))
    const cacheScopeComplete = sidekickTokenScopeComplete
      && lead.tokensComplete
      && historyReads.every(read => read.tokensComplete)
    // The generation rate is a weighted tokens-over-time total, so every
    // contributing Session must expose both halves of its decode pair.
    const decodePairDefined = (figures: FusionRoleFigures): boolean =>
      figures.decodeTokens !== undefined && figures.decodeMs !== undefined
    const sidekickDecodeScopeComplete = usableAggregate !== null
      && usableAggregate.counted === usableAggregate.sessions
      && (usableAggregate.sessions === 0 || (usableAggregate.statsComplete
        && usableAggregate.totals.decodeTokens !== null
        && usableAggregate.totals.decodeMs !== null))
    const generationScopeComplete = sidekickDecodeScopeComplete
      && decodePairDefined(lead.figures)
      && historyReads.every(read => decodePairDefined(read.figures))
    const sidekickPerformanceComplete = (metric: keyof FusionPerformanceRoleCoverage): boolean => {
      const identityCount = this.sidekickIdentityCount
      if (identityCount === undefined) return false
      if (identityCount === 0) return true
      if (usableAggregate === null) return false
      if (identityCount !== historyReads.length + usableAggregate.sessions) return false
      if (!historyReads.every(read => performanceCoverageOf(read.figures)[metric])) return false
      return usableAggregate.sessions === 0 || usableAggregate.timingCoverage?.[metric] === usableAggregate.sessions
    }
    const performanceCoverage: FusionPerformanceCoverage = {
      lead: performanceCoverageOf(lead.figures),
      sidekick: {
        llmMs: sidekickPerformanceComplete('llmMs'),
        toolMs: sidekickPerformanceComplete('toolMs'),
        ttft: sidekickPerformanceComplete('ttft'),
      },
    }
    return {
      leadSessionId: this.leadSessionId,
      lead: lead.figures,
      sidekick,
      overall,
      sidekickIdentityCount: this.sidekickIdentityCount,
      performanceCoverage,
      roleCoverage: {
        lead: { tokens: lead.tokensComplete, decode: decodePairDefined(lead.figures) },
        sidekick: { tokens: sidekickTokenScopeComplete, decode: sidekickDecodeScopeComplete },
      },
      // Live Sidekicks are read locally, durable ones come from the aggregate.
      sidekickSessions: historyReads.length + (usableAggregate?.sessions ?? 0),
      models,
      sidekickModels,
      cacheHitRatio: cacheScopeComplete ? cacheHitRatioOf(overall.cacheReadTokens, overall.inputTokens, overall.cacheWriteTokens) : null,
      generationRate: generationScopeComplete ? generationRateOf(overall.decodeTokens, overall.decodeMs) : null,
      coverage,
      partial: coverage === 'partial',
      missing: { sessions: missingSessions, metrics: missingMetrics },
    }
  }
}

const stores = new WeakMap<object, FusionStatsStore>()

/**
 * Resolve the statistics store of one Lead, creating it on first use.
 *
 * The WeakMap key is the live Session binding object: a replaced binding (a new
 * generation of the same Session identity) gets its own store, and the old
 * binding's disposal scope releases the old store with its faces.
 * @param sessions - client Session controller.
 * @param leadSessionId - Fusion Lead identity.
 * @returns the store, or undefined while the Session has no binding.
 */
export function statsStoreOf(sessions: ISessions, leadSessionId: string): FusionStatsStore | undefined {
  const binding = sessions.binding(leadSessionId as SessionId)
  if (binding === undefined) return undefined
  const existing = stores.get(binding)
  if (existing !== undefined) return existing
  const store = new FusionStatsStore(sessions, leadSessionId)
  stores.set(binding, store)
  binding.ctx.effect(() => () => {
    store.dispose()
    stores.delete(binding)
  }, 'dsh-fusion-preset:stats-store')
  return store
}

/**
 * Read the folded statistics of one Lead, re-rendering when the native data or
 * the Sidekick identity set changes.
 * @param sessions - client Session controller.
 * @param view - current validated projection, when present.
 * @returns the statistics snapshot, or null without a binding.
 */
export function useFusionStats(sessions: ISessions, view: FusionProjectionView): FusionStatsSnapshot | null {
  const store = statsStoreOf(sessions, view.leadSessionId)
  useEffect(() => {
    store?.setView(view)
  }, [store, view])
  const subscribe = useCallback((listener: () => void) => store?.subscribe(listener) ?? (() => undefined), [store])
  const getSnapshot = useCallback(() => store?.getSnapshot() ?? null, [store])
  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}
