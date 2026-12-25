import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID } from '../../packages/contracts/src/index.ts'
import { fusionPresetDefinitions } from '../../packages/host/src/presets.ts'
import { REPO_ROOT } from '../support/repo-root.ts'

describe('Fusion Mode preset composition', () => {
  it('declares one user mode and one internal Sidekick preset', () => {
    const [lead, sidekick] = fusionPresetDefinitions()
    expect(lead?.id).toBe(FUSION_MODE_ID)
    expect(lead?.name).toBe('Fusion')
    expect(lead?.order).toBeGreaterThan(3)
    expect(sidekick?.id).toBe(FUSION_SIDEKICK_MODE_ID)
    expect(sidekick?.order).toBeGreaterThan(lead?.order ?? 0)
  })

  it('mounts the PTC registry instead of the native registry in both roles', () => {
    for (const definition of fusionPresetDefinitions()) {
      const names = definition.plugins.map(row => row.name)
      expect(names).toContain('@deepseek-ai/dsh-tool-registry-ptc')
      expect(names).not.toContain('@deepseek-ai/dsh-tool-registry-native')
      // Every subpath row resolves inside this package, so the profile's
      // loader can find it from the profile directory.
      const own = definition.plugins.filter(row => row.name.startsWith('dsh-fusion-preset/')).map(row => row.name)
      expect(own).toEqual(['dsh-fusion-preset/role', 'dsh-fusion-preset/collab-tools'])
    }
  })

  it('composes the role identity into the right rows and keeps routing out of the preset', () => {
    const [lead, sidekick] = fusionPresetDefinitions()
    const leadRole = lead?.plugins.find(row => row.id === 'role')
    const leadTools = lead?.plugins.find(row => row.id === 'collab-tools')
    const sidekickRole = sidekick?.plugins.find(row => row.id === 'role')
    const sidekickTools = sidekick?.plugins.find(row => row.id === 'collab-tools')
    expect(leadRole?.config).toEqual({ role: 'lead' })
    expect(sidekickRole?.config).toEqual({ role: 'sidekick' })
    // Model routing has exactly one authority: the host service row.
    expect(leadTools?.config).toEqual({ role: 'lead' })
    expect(sidekickTools?.config).toEqual({ role: 'sidekick' })
  })

  it('ships every subpath the preset composition references', () => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'packages', 'bundle', 'package.json'), 'utf8')) as {
      exports: Record<string, unknown>
    }
    for (const subpath of ['./role', './collab-tools', './mode', './service', './compat']) {
      expect(manifest.exports[subpath]).toBeDefined()
    }
  })
})