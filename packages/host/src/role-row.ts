/**
 * \`dsh-fusion-preset/role\`: the role-protocol row mounted inside each Fusion
 * preset.
 *
 * The row registers the role protocol as a system-prompt section in the preset
 * scope, which every Agent of that preset reads. Frozen role text lives in code
 * so both roles and the tests that assert them share one source.
 *
 * @module @dsh-fusion-preset/host/role-row
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { FusionRole } from '@dsh-fusion-preset/contracts'
import { registerRoleProtocol } from './roles.ts'

/** This row registers a system-prompt section, so it requires that registry. */
export const inject = ['systemPrompt']

/** Plugin config of the role row. */
export interface Config {
  /** Role this preset composes. */
  readonly role: FusionRole
}

/**
 * Validate the row configuration.
 * @param raw - the loader-supplied config value.
 * @returns the validated config.
 * @throws {TypeError} when the role is missing or unknown.
 */
export function parseConfig(raw: unknown): Config {
  const role = (raw as { role?: unknown } | undefined)?.role
  if (role !== 'lead' && role !== 'sidekick') {
    throw new TypeError('dsh-fusion-preset/role: config.role must be "lead" or "sidekick"')
  }
  return { role }
}

/**
 * Register the role protocol for as long as this row is mounted.
 * @param ctx - preset-scoped context.
 * @param rawConfig - loader-supplied configuration.
 */
export function apply(ctx: Context, rawConfig?: unknown): void {
  const { role } = parseConfig(rawConfig)
  ctx.effect(() => registerRoleProtocol(ctx, role), 'fusion-mode.role')
}