/**
 * Engineering budgets of the collaboration query surface.
 *
 * These are defaults, not a frozen product SLA: the host reads them from one
 * place so no tool can drift, and every limit is expressed in UTF-8 bytes rather
 * than JavaScript string length. A request over budget fails with
 * `EVIDENCE_BUDGET_EXCEEDED`; nothing is silently truncated and then reported as
 * `full`.
 *
 * @module @dsh-fusion-preset/contracts/budget
 */

/** One byte budget of the collaboration surface. */
export interface FusionBudget {
  /** Records returned by one search page when the caller names no limit. */
  readonly searchDefaultLimit: number
  /** Hard cap on records returned by one search page. */
  readonly searchMaxLimit: number
  /** Hard cap on the serialized payload of one query or search response. */
  readonly queryResponseBytes: number
  /** Hard cap on the retained content of one communication record. */
  readonly communicationBytes: number
  /** Hard cap on the prompt of one continuation snapshot. */
  readonly continuationBytes: number
  /** Hard cap on the material one handoff may select in total. */
  readonly handoffMaterialBytes: number
  /** Hard cap on the reference list of one query call. */
  readonly queryRefsMax: number
}

/** The engineering defaults of this build. */
export const FUSION_BUDGET: FusionBudget = {
  searchDefaultLimit: 20,
  searchMaxLimit: 100,
  queryResponseBytes: 64 * 1024,
  communicationBytes: 16 * 1024,
  continuationBytes: 32 * 1024,
  handoffMaterialBytes: 128 * 1024,
  queryRefsMax: 64,
}

/**
 * Measure the UTF-8 byte length of one string.
 *
 * `.length` counts UTF-16 code units, which under-counts CJK text and
 * astral-plane characters. This implementation is dependency-free so the
 * contracts package can stay Node- and browser-agnostic.
 * @param text - text to measure.
 * @returns the number of bytes its UTF-8 encoding occupies.
 */
export function utf8ByteLength(text: string): number {
  let bytes = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      // A high surrogate follows the low one and encodes four bytes together;
      // a lone surrogate is replaced, matching TextEncoder's U+FFFD output.
      const next = text.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        index += 1
      } else bytes += 3
    } else bytes += 3
  }
  return bytes
}

/**
 * Resolve one requested page size against the configured budget.
 * @param requested - model-supplied limit, when present.
 * @param budget - active budget.
 * @returns the effective page size, clamped into the legal range.
 */
export function resolveSearchLimit(requested: number | undefined, budget: FusionBudget = FUSION_BUDGET): number {
  if (requested === undefined) return budget.searchDefaultLimit
  if (!Number.isFinite(requested)) return budget.searchDefaultLimit
  const integer = Math.trunc(requested)
  if (integer < 1) return 1
  return Math.min(integer, budget.searchMaxLimit)
}
