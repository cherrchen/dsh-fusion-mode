/**
 * \`dsh-fusion-mode/collab-tools\`: register the collaboration tools inside one
 * Fusion preset.
 *
 * Because the preset also mounts the native PTC executor, the tools reach the
 * model only as generated SDK bindings inside \`run_code\`. The row injects the
 * host service, so a composition where the service is refused (unsupported DSH
 * release) never mounts the tools.
 *
 * @module @dsh-fusion-mode/host/collab-tools-row
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import type { FusionRole } from '@dsh-fusion-mode/contracts'
import type { SidekickRoute } from './presets.ts'
import { collabToolDefinitions } from './tools.ts'

/** This row registers tools and binds them to the host collaboration service. */
export const inject = ['tools', 'dshFusionMode']

/** Plugin config of the collaboration-tools row. */
export interface Config {
  /** Role this preset composes. */
  readonly role: FusionRole
  /** Route a Lead delegation hands to the child. */
  readonly sidekickRoute?: SidekickRoute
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
    throw new TypeError('dsh-fusion-mode/collab-tools: config.role must be "lead" or "sidekick"')
  }
  const sidekick = (raw as { sidekickRoute?: unknown }).sidekickRoute
  if (sidekick === undefined) return { role }
  if (typeof sidekick !== 'object' || sidekick === null || Array.isArray(sidekick)) {
    throw new TypeError('dsh-fusion-mode/collab-tools: config.sidekickRoute must be a mapping')
  }
  const route: { provider?: string; model?: string; reasoningEffort?: string } = {}
  for (const key of ['provider', 'model', 'reasoningEffort'] as const) {
    const value = (sidekick as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.length === 0) {
      throw new TypeError(`dsh-fusion-mode/collab-tools: config.sidekickRoute.${key} must be a non-empty string`)
    }
    route[key] = value
  }
  return { role, sidekickRoute: route }
}

/**
 * Register the role's collaboration tools for as long as this row is mounted.
 * @param ctx - preset-scoped context.
 * @param rawConfig - loader-supplied configuration.
 */
export function apply(ctx: Context, rawConfig?: unknown): void {
  const config = parseConfig(rawConfig)
  const definitions = collabToolDefinitions(ctx.dshFusionMode, config)
  ctx.effect(() => definitions.map(definition => ctx.tools.register(definition)), 'fusion-mode.tools')
}