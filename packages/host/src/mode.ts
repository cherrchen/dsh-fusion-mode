/**
 * \`dsh-fusion-preset/mode\`: register the Fusion Mode as a native agent preset.
 *
 * The row owns mode identity only. It injects the preset registry, so a
 * composition without one (the shipped \`headless\` profile mounts no preset
 * system) leaves this row pending instead of failing the profile. Registration
 * is an effect: unloading the row retires both presets. Model routing belongs to
 * the \`dsh-fusion-preset-service\` row so there is exactly one routing authority.
 *
 * @module @dsh-fusion-preset/host/mode
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { fusionPresetDefinitions } from './presets.ts'

/** This row cannot register a mode without the native preset registry. */
export const inject = ['agentPresets', 'dshFusionPreset']

/**
 * Reject an obsolete route configuration.
 *
 * M1 accepted \`sidekick\` here; M3 moved routing to the service row. A silently
 * ignored configuration would run the Sidekick under an unexpected model.
 * @param raw - the loader-supplied config value.
 * @throws {TypeError} when a routing block is supplied to this row.
 */
export function parseConfig(raw: unknown): Record<string, never> {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('dsh-fusion-preset/mode: config must be a mapping')
  const record = raw as Record<string, unknown>
  if (record.sidekick !== undefined || record.lead !== undefined || record.routing !== undefined) {
    throw new TypeError('dsh-fusion-preset/mode: model routing now belongs to the dsh-fusion-preset-service row (config.routing)')
  }
  return {}
}

/**
 * Register both Fusion presets for as long as this row is mounted.
 * @param ctx - row context.
 * @param rawConfig - loader-supplied configuration.
 */
export async function apply(ctx: Context, rawConfig?: unknown): Promise<void> {
  parseConfig(rawConfig)
  const definitions = fusionPresetDefinitions()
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
