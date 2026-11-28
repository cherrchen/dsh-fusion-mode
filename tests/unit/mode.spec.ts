import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import * as Mode from '../../packages/host/src/mode.ts'
import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import { mountCompat } from '../support/compat.ts'
import DshFusionModeService from '../../packages/host/src/service.ts'

/** A structural stand-in for the preset registry: registration is what is under test. */
class FakePresetRegistry extends Service {
  readonly definitions: PresetDefinition[] = []
  readonly disposed: string[] = []

  constructor(ctx: Context) {
    super(ctx, 'agentPresets')
  }

  register(definition: PresetDefinition): Promise<() => Promise<void>> {
    this.definitions.push(definition)
    return Promise.resolve(async () => {
      this.disposed.push(definition.id)
    })
  }
}

async function mountMode(rawConfig: unknown): Promise<{ ctx: Context; registry: FakePresetRegistry }> {
  const ctx = new Context()
  await ctx.plugin(FakePresetRegistry)
  await mountCompat(ctx)
  await ctx.plugin(DshFusionModeService, { sidekickPreset: null })
  await Mode.apply(ctx, rawConfig)
  return { ctx, registry: ctx.get('agentPresets') as unknown as FakePresetRegistry }
}

describe('Fusion Mode registration', () => {
  it('registers both presets with the native registry and retires them on unload', async () => {
    const { ctx, registry } = await mountMode({ sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' } })
    expect(registry.definitions.map(definition => definition.id)).toEqual(['fusion', 'fusion-sidekick'])
    const leadTools = registry.definitions[0]?.plugins.find(row => row.id === 'collab-tools')
    expect(leadTools?.config).toEqual({ role: 'lead', sidekickRoute: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' } })
    await ctx.fiber.dispose()
    expect(registry.disposed).toEqual(['fusion-sidekick', 'fusion'])
  })

  it('fails loudly on a malformed route instead of silently dropping it', async () => {
    await expect(mountMode({ sidekick: { model: 42 } })).rejects.toThrow(/sidekick.model/)
    await expect(mountMode('nope')).rejects.toThrow(/mapping/)
  })
})
