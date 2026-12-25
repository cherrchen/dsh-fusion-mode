/**
 * \`dsh-fusion-preset/collab-tools\`: register the collaboration tools inside one
 * Fusion preset.
 *
 * Because the preset also mounts the native PTC executor, the tools reach the
 * model only as generated SDK bindings inside \`run_code\`. The row injects the
 * host service, so a composition where the service is refused (unsupported DSH
 * release) never mounts the tools. Model routing is not part of this row.
 *
 * @module @dsh-fusion-preset/host/collab-tools-row
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import type { FusionRole } from '@dsh-fusion-preset/contracts'
import { collabToolDefinitions } from './tools.ts'

/** This row registers tools and binds them to the host collaboration service. */
export const inject = ['tools', 'dshFusionPreset']

/** Plugin config of the collaboration-tools row. */
export interface Config {
  /** Role this preset composes. */
  readonly role: FusionRole
}

/**
 * Validate the row configuration.
 * @param raw - the loader-supplied config value.
 * @returns the validated config.
 * @throws {TypeError} when a field has the wrong type.
 */
export function parseConfig(raw: unknown): Config {
  const role = (raw as { role?: unknown } | undefined)?.role
  if (role !== 'lead' && role !== 'sidekick') {
    throw new TypeError('dsh-fusion-preset/collab-tools: config.role must be "lead" or "sidekick"')
  }
  return { role }
}

/**
 * Register the role's collaboration tools for as long as this row is mounted.
 * @param ctx - preset-scoped context.
 * @param rawConfig - loader-supplied configuration.
 */
export function apply(ctx: Context, rawConfig?: unknown): void {
  const config = parseConfig(rawConfig)
  const definitions = collabToolDefinitions(ctx.dshFusionPreset, config)
  ctx.effect(() => definitions.map(definition => ctx.tools.register(definition)), 'fusion-mode.tools')
}
