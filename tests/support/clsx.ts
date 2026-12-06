/**
 * Equivalent local implementation of the `clsx` leaf utility.
 *
 * The published `@deepseek-ai/dsh-client-ui-primitives` bundle imports clsx as
 * an unbundled bare dependency that the real application resolves through its
 * own module loader; the package is not installed in this workspace. The real
 * upstream components only use it to concatenate class names, so the test
 * runner resolves this equivalent implementation instead (vitest.config.ts).
 *
 * @module tests/support/clsx
 */

type ClsxValue = string | number | null | boolean | undefined | ClsxValue[] | { readonly [key: string]: unknown }

function flatten(value: ClsxValue, out: string[]): void {
  if (value === null || value === undefined || value === false || value === '') return
  if (typeof value === 'string' || typeof value === 'number') {
    out.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    for (const entry of value) flatten(entry as ClsxValue, out)
    return
  }
  if (typeof value === 'object') {
    for (const [key, flag] of Object.entries(value)) if (flag) out.push(key)
  }
}

/** Concatenate the truthy class-name parts exactly like clsx. */
export function clsx(...values: ClsxValue[]): string {
  const out: string[] = []
  for (const value of values) flatten(value, out)
  return out.join(' ')
}

export default clsx
