/**
 * Canonical runtime type guards of the Fusion client package.
 *
 * One guard, one definition: every wire-boundary validator imports it instead
 * of recreating an ad-hoc record check.
 *
 * @module @dsh-fusion-preset/client/guards
 */

/**
 * Whether a value is a plain non-null object (not an array).
 * @param value - candidate value.
 * @returns true for an object that may carry named fields.
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
