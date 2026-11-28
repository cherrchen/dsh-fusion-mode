import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import * as Mode from '../../packages/host/src/mode.ts'
import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import { mountCompat } from '../support/compat.ts'
import DshFusionModeService, { parseConfig as parseServiceConfig } from '../../packages/host/src/service.ts'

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
  const dir = trackDir(mkdtempSync(join(tmpdir(), 'fusion-mode-mode-')))
  const ctx = new Context()
  try {
    await ctx.plugin(FakePresetRegistry)
    await mountCompat(ctx)
    await ctx.plugin(DshFusionModeService, { sidekickPreset: null, databasePath: join(dir, 'state.sqlite') })
    await Mode.apply(ctx, rawConfig)
  } finally {
    // The database is closed through the plugin effect; the directory is
    // removed by the caller-visible temp path when the test finishes.
    void dir
  }
  return { ctx, registry: ctx.get('agentPresets') as unknown as FakePresetRegistry }
}

const tempDirs: string[] = []

function trackDir(dir: string): string {
  tempDirs.push(dir)
  return dir
}

beforeEach(() => { tempDirs.length = 0 })
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

describe('Fusion Mode registration', () => {
  it('registers both presets with the native registry and retires them on unload', async () => {
    const { ctx, registry } = await mountMode(undefined)
    expect(registry.definitions.map(definition => definition.id)).toEqual(['fusion', 'fusion-sidekick'])
    const leadTools = registry.definitions[0]?.plugins.find(row => row.id === 'collab-tools')
    expect(leadTools?.config).toEqual({ role: 'lead' })
    await ctx.fiber.dispose()
    expect(registry.disposed).toEqual(['fusion-sidekick', 'fusion'])
  })

  it('refuses routing on the mode row and validates it on the service row', async () => {
    // M1 accepted \`sidekick\` here; M3 has one routing authority, so a stale
    // configuration must fail loudly instead of running the Sidekick elsewhere.
    await expect(mountMode({ sidekick: { provider: 'mock', model: 'mock-sidekick' } })).rejects.toThrow(/routing now belongs/)
    await expect(mountMode('nope')).rejects.toThrow(/mapping/)
    expect(() => parseServiceConfig({ routing: { sidekick: { model: 'mock-sidekick' } } })).toThrow(/sidekick must name both provider and model/)
    expect(() => parseServiceConfig({ routing: { sidekick: { provider: 'mock', model: 42 } } })).toThrow(/sidekick.model/)
    expect(parseServiceConfig({ routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'low' } } }))
      .toMatchObject({ routing: { sidekick: { reasoningEffort: 'low' } } })
  })
})