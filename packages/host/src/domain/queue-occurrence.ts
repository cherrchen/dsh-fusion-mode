/**
 * Trusted user-send identity at the post-Stop queue-authorisation boundary.
 *
 * The native prompt Remote stamps every accepted user prompt with the client
 * request identity it minted. Internal automation can also deliver a message
 * with a bare `user` source, so the source kind alone is not authentication:
 * only the stamped request identity proves a genuine user send occurrence.
 *
 * @module @dsh-fusion-preset/host/domain/queue-occurrence
 */

/**
 * Read the native prompt request identity of one real user send occurrence.
 * @param data - pending inbox message or session event payload.
 * @returns the request identity, or undefined when this is not a proven user send.
 */
export function nativeUserRequestIdOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('source' in data)) return undefined
  const source = data.source
  if (typeof source !== 'object' || source === null || !('kind' in source) || source.kind !== 'user') return undefined
  if (!('rpcId' in source) || typeof source.rpcId !== 'string' || source.rpcId.length === 0) return undefined
  return source.rpcId
}

/** Maximum distinct replay identities one Lead fence accepts before it fails closed. */
export const QUEUE_OCCURRENCE_FENCE_LIMIT = 4096

/**
 * Exact process-local replay fence of one Fusion Lead's native user occurrences.
 *
 * The fence deliberately has no TTL, LRU or capacity eviction: a consumed
 * pre-Stop occurrence can be replayed into the native inbox at any later time
 * in the same process, and forgetting its identity would make that replay look
 * like a new trusted send. It is bounded in the only sound way for a replay
 * fence: after {@link QUEUE_OCCURRENCE_FENCE_LIMIT} distinct identities it
 * saturates and the service refuses unprovable post-Stop input instead of
 * evicting an older identity. Identities physically present in the native queue
 * at a Stop are still snapshotted even beyond that limit because their presence
 * is direct causal evidence; the steady-state bound is therefore the fence
 * limit plus the live native queue. Plugin teardown or process exit releases
 * the whole process-local fence. A restart never reuses it as authority because
 * DEC-B3-14 accepts the native queue loss boundary and all post-Stop execution
 * admission is independently durable in SQLite.
 */
export class QueueOccurrenceFence {
  private readonly occurrences = new Map<string, { preStop: boolean; queuedAtStop: boolean }>()

  private saturated = false

  /**
   * Create one exact fence.
   * @param limit - maximum ordinary distinct identities; tests may lower it.
   */
  constructor(private readonly limit: number = QUEUE_OCCURRENCE_FENCE_LIMIT) {}

  /** Remember one native user occurrence once, before its Stop generation is known. */
  observe(messageId: string): void {
    if (this.occurrences.has(messageId)) return
    if (this.occurrences.size >= this.limit) {
      this.saturated = true
      return
    }
    this.occurrences.set(messageId, { preStop: false, queuedAtStop: false })
  }

  /**
   * Reclassify every known occurrence at one Stop boundary.
   *
   * Identities still present in the native queue are the only ones a later user
   * re-authorisation may carry. Every other pre-Stop identity is consumed and a
   * later copy is a replay. Defensively inserting an unobserved queued identity
   * is fail-closed: it is queued, never consumed.
   */
  snapshotStop(queuedMessageIds: readonly string[]): void {
    const queued = new Set(queuedMessageIds)
    for (const messageId of this.occurrences.keys()) {
      this.occurrences.set(messageId, { preStop: true, queuedAtStop: queued.has(messageId) })
    }
    for (const messageId of queued) {
      if (!this.occurrences.has(messageId)) this.occurrences.set(messageId, { preStop: true, queuedAtStop: true })
    }
  }

  /** Whether one identity has an exact causal record in this fence. */
  has(messageId: string): boolean {
    return this.occurrences.has(messageId)
  }

  /** Whether ordinary observation has saturated; unknown post-Stop input must fail closed. */
  get isSaturated(): boolean {
    return this.saturated
  }

  /** Whether the identity belongs to a generation before the latest Stop. */
  isPreStop(messageId: string): boolean {
    return this.occurrences.get(messageId)?.preStop === true
  }

  /** Whether the identity was still queued when the latest Stop committed. */
  isQueuedAtStop(messageId: string): boolean {
    return this.occurrences.get(messageId)?.queuedAtStop === true
  }

  /** Whether the identity is a replay of input already consumed before the latest Stop. */
  isReplayedPreStop(messageId: string): boolean {
    const occurrence = this.occurrences.get(messageId)
    return occurrence?.preStop === true && occurrence.queuedAtStop !== true
  }

  /** Whether the identity is a genuinely new user send observed after the latest Stop. */
  isKnownPostStop(messageId: string): boolean {
    const occurrence = this.occurrences.get(messageId)
    return occurrence !== undefined && occurrence.preStop !== true
  }

  /** Exact number of distinct causal occurrence identities retained in this process. */
  get size(): number {
    return this.occurrences.size
  }

  /** Drop the process-local fence; only terminal teardown may use this because the fence has no smaller safe eviction unit. */
  clear(): void {
    this.occurrences.clear()
    this.saturated = false
  }
}
