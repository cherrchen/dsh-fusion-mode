/**
 * Native token-usage normalization shared by the Host and the client.
 *
 * The pinned DSH release exposes one token-usage projection in two shapes: a
 * live Session face carries the projection *state* (`{ totals, last }`), while
 * the public wire view and the durable projection cache carry the flattened
 * totals. Both consumers must read both shapes with one rule; otherwise the
 * historical fold sees a real counter as missing while the live view sees it, or
 * the two disagree about coverage.
 *
 * A counter that is absent stays absent: unknown is never rendered as zero.
 *
 * @module @dsh-fusion-preset/contracts/stats
 */

/** Native token counters the product presents. */
export const TOKEN_COUNTER_KEYS = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const

/** One native token counter name. */
export type TokenCounterKey = typeof TOKEN_COUNTER_KEYS[number]

/** Normalized native token totals; absent counters stay unknown. */
export type NormalizedTokenTotals = Partial<Record<TokenCounterKey, number>>

/** Whether a value is one plain JSON object. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read one finite non-negative counter. */
function readCounter(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * Normalize one native token-usage value from either public shape.
 *
 * A nested `totals` member is the projection state; a flat record that carries
 * at least one native counter is the wire view. Anything else is not token
 * usage and yields `null` so the caller can mark its coverage honestly.
 * @param value - native `tokenUsage` projection state or wire view.
 * @returns the counters the value really carries, or null when it is not usage data.
 */
export function normalizeTokenUsage(value: unknown): NormalizedTokenTotals | null {
  if (!isPlainRecord(value)) return null
  const nestedTotals = isPlainRecord(value.totals) ? value.totals : null
  const source = nestedTotals ?? (TOKEN_COUNTER_KEYS.some(key => Object.hasOwn(value, key)) ? value : null)
  if (source === null) return null
  const totals: NormalizedTokenTotals = {}
  for (const key of TOKEN_COUNTER_KEYS) {
    const counter = readCounter(source, key)
    if (counter !== undefined) totals[key] = counter
  }
  return Object.keys(totals).length === 0 ? null : totals
}
