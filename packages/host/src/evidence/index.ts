/**
 * Barrel for the raw native tool-evidence module.
 *
 * The evidence modules stay unexported from the host package root so the
 * plugin's loader-visible host face is unchanged; consumers import this
 * directory's entry point directly.
 *
 * @module @dsh-fusion-preset/host/evidence
 */

export * from './occurrence.ts'
