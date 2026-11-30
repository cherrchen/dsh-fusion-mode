/**
 * Lead-scoped run statistics of one Fusion collaboration domain.
 *
 * The numbers come from the native Session projections: `sessionStats` for
 * turns/steps/decode timing, `tokenUsage` for token and cache counters. The
 * store folds the Lead Session together with every Sidekick identity the domain
 * really created — including historical ones — counts each Native Session once,
 * and never turns a missing value into zero. Cache hit ratio is recomputed from
 * the raw read/uncached counters and a generation rate is a weighted total
 * (tokens over milliseconds), never the sum of per-role rates.
 *
 * @module @dsh-fusion-mode/client/stats
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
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
  /** Model the Session's latest request used, when the native data exposes it. */
  readonly model: string | null
  /** True when at least one real counter was available for this role. */
  readonly hasData: boolean
}

/** One frozen statistics snapshot. */
export interface FusionStatsSnapshot {
  /** Lead Session identity this snapshot belongs to. */
  readonly leadSessionId: string
  /** Lead figures. */
  readonly lead: FusionRoleFigures
  /** Sidekick figures folded over every Sidekick identity. */
  readonly sidekick: FusionRoleFigures
  /** Overall figures folded over the Lead and every Sidekick. */
  readonly overall: FusionRoleFigures
  /** Number of Native Sessions folded into the sidekick figures. */
  readonly sidekickSessions: number
  /** Unique model ids observed in the folded requests. */
  readonly models: readonly string[]
  /** Cache hit ratio over raw counters, or null when no denominator exists. */
  readonly cacheHitRatio: number | null
  /** Weighted generation rate in tokens per second, or null without timing data. */
  readonly generationRate: number | null
}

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

/** Read one nested counter record. */
function nested(record: Record<string, unknown> | null, key: string): Record<string, unknown> | null {
  if (record === null) return null
  const value = record[key]
  return isPlainRecord(value) ? value : null
}

/** Extract a model label from a native model-selection shaped value. */
function modelOf(value: unknown): string | null {
  if (!isPlainRecord(value)) return null
  const provider = typeof value.provider === 'string' ? value.provider : null
  const model = typeof value.model === 'string' ? value.model : null
  if (model === null) return null
  return provider === null ? model : provider + '/' + model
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
  const usage = isPlainRecord(tokenUsage) ? tokenUsage : null
  const totals = nested(usage, 'totals')
  const figures: FusionRoleFigures = {
    turns: readCount(stats, 'turns'),
    steps: readCount(stats, 'steps'),
    inputTokens: readCount(totals, 'uncachedInputTokens'),
    outputTokens: readCount(totals, 'outputTokens'),
    cacheReadTokens: readCount(totals, 'cacheReadTokens'),
    cacheWriteTokens: readCount(totals, 'cacheWriteTokens'),
    decodeTokens: readCount(stats, 'decodeTokens'),
    decodeMs: readCount(stats, 'decodeMs'),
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
}

/** Sum two optional counters; both undefined stays undefined. */
function addOptional(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined && right === undefined) return undefined
  return (left ?? 0) + (right ?? 0)
}

/** Fold two figure sets, keeping missing values missing instead of zero. */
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
    model: right.model ?? left.model,
    hasData: false,
  }
  return { ...folded, hasData: hasAnyData(folded) }
}

/**
 * Compute a cache hit ratio from raw counters.
 * @param cacheRead - cache read tokens.
 * @param uncachedInput - uncached input tokens.
 * @returns the ratio in [0, 1], or null when no denominator exists.
 */
export function cacheHitRatioOf(cacheRead: number | undefined, uncachedInput: number | undefined): number | null {
  if (cacheRead === undefined || uncachedInput === undefined) return null
  const denominator = cacheRead + uncachedInput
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

/** One projection face reader attached to a Native Session. */
interface SessionFaces {
  readonly stats: { getSnapshot(): unknown } | undefined
  readonly usage: { getSnapshot(): unknown } | undefined
  readonly model: { getSnapshot(): unknown } | undefined
  /** Release every subscription this face set holds. */
  readonly release: () => void
}

/**
 * Fold the statistics of one Lead Session and every Sidekick it created.
 *
 * The store is read-only: it subscribes to native projection faces and the
 * Session list summary, and recomputes on change. A history identity the client
 * has not opened contributes its token counters from the list summary; its turn
 * counters are reported as unavailable rather than invented.
 */
export class FusionStatsStore {
  private history: readonly string[] = []

  private readonly faces = new Map<string, SessionFaces>()

  private readonly listeners = new Set<() => void>()

  private snapshot: FusionStatsSnapshot

  private disposed = false

  private readonly unsubscribers: (() => void)[] = []

  /**
   * @param sessions - client Session controller.
   * @param leadSessionId - Fusion Lead this store is scoped to.
   */
  constructor(private readonly sessions: ISessions, readonly leadSessionId: string) {
    this.snapshot = this.compute()
    this.unsubscribers.push(sessions.list.subscribe(() => { this.reconcile(); this.emit() }))
  }

  /** Replace the Sidekick identity set from the validated projection. */
  setView(view: FusionProjectionView | null): void {
    const next: string[] = []
    if (view !== null && view.present) {
      if (view.sidekickSessionId !== null) next.push(view.sidekickSessionId)
      for (const entry of view.sidekickHistory ?? []) {
        if (!next.includes(entry.sessionId)) next.push(entry.sessionId)
      }
    }
    const solved = [...next].sort()
    if (solved.length === this.history.length && solved.every((id, index) => id === this.history[index])) return
    this.history = solved
    this.reconcile()
    this.emit()
  }

  /** Read the current frozen snapshot. */
  getSnapshot = (): FusionStatsSnapshot => this.snapshot

  /** Subscribe to changes. */
  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Release every subscription. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe()
    for (const faces of this.faces.values()) faces.release()
    this.faces.clear()
    this.listeners.clear()
  }

  /** Attach or detach projection faces for the current history set. */
  private reconcile(): void {
    const wanted = new Set(this.history)
    for (const [sessionId, faces] of [...this.faces.entries()]) {
      if (wanted.has(sessionId)) continue
      faces.release()
      this.faces.delete(sessionId)
    }
    for (const sessionId of wanted) {
      if (this.faces.has(sessionId)) continue
      const binding = this.sessions.binding(sessionId as SessionId)
      if (binding === undefined) continue
      const projections = binding.session.projections
      const statsFace = projections.faceOf('sessionStats')
      const usageFace = projections.faceOf('tokenUsage')
      const modelFace = projections.faceOf('modelSelection')
      const releases: (() => void)[] = []
      const onChange = (): void => { this.emit() }
      if (statsFace !== undefined) releases.push(statsFace.subscribe(onChange))
      if (usageFace !== undefined) releases.push(usageFace.subscribe(onChange))
      if (modelFace !== undefined) releases.push(modelFace.subscribe(onChange))
      this.faces.set(sessionId, {
        stats: statsFace,
        usage: usageFace,
        model: modelFace,
        release: () => { for (const release of releases.splice(0)) release() },
      })
    }
    this.recompute()
  }

  /** Recompute and publish one snapshot after a change. */
  private recompute(): void {
    this.snapshot = this.compute()
    this.emit()
  }

  /** Notify every React subscriber. */
  private emit(): void {
    if (this.disposed) return
    for (const listener of this.listeners) listener()
  }

  /** Build one snapshot from the current native data. */
  private compute(): FusionStatsSnapshot {
    const list = this.sessions.list.getSnapshot()
    const summaryOf = (sessionId: string): Record<string, unknown> | null => {
      const summary = list.byId[sessionId as SessionId]
      if (summary === undefined || summary.projectionValues === undefined) return null
      return summary.projectionValues as Record<string, unknown>
    }
    const figuresOfSession = (sessionId: string): FusionRoleFigures => {
      const faces = this.faces.get(sessionId)
      const summary = summaryOf(sessionId)
      return figuresOf(
        faces?.stats?.getSnapshot() ?? null,
        faces?.usage?.getSnapshot() ?? summary?.tokenUsage,
        faces?.model?.getSnapshot() ?? summary?.modelSelection,
      )
    }
    const lead = figuresOfSession(this.leadSessionId)
    let sidekick = emptyFigures()
    const models = new Set<string>()
    if (lead.model !== null) models.add(lead.model)
    for (const sessionId of this.history) {
      const figures = figuresOfSession(sessionId)
      if (figures.model !== null) models.add(figures.model)
      sidekick = foldFigures(sidekick, figures)
    }
    const overall = foldFigures(lead, sidekick)
    return {
      leadSessionId: this.leadSessionId,
      lead,
      sidekick,
      overall,
      sidekickSessions: this.history.length,
      models: [...models],
      cacheHitRatio: cacheHitRatioOf(overall.cacheReadTokens, overall.inputTokens),
      generationRate: generationRateOf(overall.decodeTokens, overall.decodeMs),
    }
  }
}

const stores = new WeakMap<object, FusionStatsStore>()

/**
 * Resolve the statistics store of one Lead, creating it on first use.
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
  }, 'dsh-fusion-mode:stats-store')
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
