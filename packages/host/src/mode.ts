/**
 * \`dsh-fusion-mode/mode\`: register the Fusion Mode as a native agent preset.
 *
 * The row owns mode identity. It injects the preset registry, so a composition
 * without one (the shipped \`headless\` profile mounts no preset system) leaves
 * this row pending instead of failing the profile. Registration is an effect:
 * unloading the row retires both presets.
 *
 * @module @dsh-fusion-mode/host/mode
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { fusionPresetDefinitions, type SidekickRoute } from './presets.ts'

/** Plugin config of the mode row. */
export interface Config {
  /** Route every delegated Sidekick runs under; omitted inherits the Lead route. */
  readonly sidekick?: SidekickRoute
}

/** This row cannot register a mode without the native preset registry. */
export const inject = ['agentPresets', 'dshFusionMode']

/**
 * Validate the row configuration.
 *
 * Mode configuration is deployment-authored YAML, so a wrong type fails at load
 * instead of silently dropping a route.
 * @param raw - the loader-supplied config value.
 * @returns the validated config.
 * @throws {TypeError} when a field has the wrong type.
 */
export function parseConfig(raw: unknown): Config {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('dsh-fusion-mode/mode: config must be a mapping')
  const sidekick = (raw as { sidekick?: unknown }).sidekick
  if (sidekick === undefined) return {}
  if (typeof sidekick !== 'object' || sidekick === null || Array.isArray(sidekick)) {
    throw new TypeError('dsh-fusion-mode/mode: config.sidekick must be a mapping')
  }
  const route: { provider?: string; model?: string; reasoningEffort?: string } = {}
  for (const key of ['provider', 'model', 'reasoningEffort'] as const) {
    const value = (sidekick as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.length === 0) {
      throw new TypeError(`dsh-fusion-mode/mode: config.sidekick.${key} must be a non-empty string`)
    }
    route[key] = value
  }
  return { sidekick: route }
}

/**
 * Register both Fusion presets for as long as this row is mounted.
 * @param ctx - row context.
 * @param rawConfig - loader-supplied configuration.
 */
export async function apply(ctx: Context, rawConfig?: unknown): Promise<void> {
  const config = parseConfig(rawConfig)
  const definitions = fusionPresetDefinitions({ sidekickRoute: config.sidekick ?? {} })
  await ctx.effect(async () => {
    const disposers: (() => Promise<void>)[] = []
    for (const definition of definitions) {
      disposers.push(await ctx.agentPresets.register(definition))
    }
    return async () => {
      for (const dispose of disposers.reverse()) await dispose()
    }
  }, 'fusion-mode.presets')
}
