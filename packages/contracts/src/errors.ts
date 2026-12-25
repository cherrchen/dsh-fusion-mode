/**
 * Stable failure codes shared by collaboration tools, the domain core and the
 * client projection.
 *
 * A model-visible failure must be distinguishable from a crash, and callers
 * branch on the code rather than on message text.
 *
 * @module @dsh-fusion-preset/contracts/errors
 */

/** Every stable failure code of the Fusion Mode surface. */
export const FUSION_ERROR_CODES = [
  'INVALID_ARGUMENT',
  'NOT_AUTHORIZED',
  'INVALID_STATE',
  'STALE_REVISION',
  'STALE_EPOCH',
  'CONFLICT',
  'EVIDENCE_UNAVAILABLE',
  'EVIDENCE_BUDGET_EXCEEDED',
  'CONTINUATION_PENDING',
  'STORAGE_UNAVAILABLE',
  'NATIVE_UNAVAILABLE',
  'HANDOFF_REJECTED',
  'STOPPED',
  'UNCERTAIN_EFFECT',
] as const

/** One stable failure code. */
export type FusionErrorCode = typeof FUSION_ERROR_CODES[number]
