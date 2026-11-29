import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import {
  registerActivationSection,
  registerRoleProtocol,
  renderActivationSection,
  roleProtocol,
} from '../../packages/host/src/roles.ts'
import { FUSION_ACTIVATION_SECTION, FUSION_ROLE_SECTION } from '../../packages/contracts/src/index.ts'

describe('role protocols and activation material', () => {
  it('keeps the Lead and Sidekick protocols distinct and denies fabricated authority', () => {
    const lead = roleProtocol('lead')
    const sidekick = roleProtocol('sidekick')
    expect(lead).not.toBe(sidekick)
    expect(lead).toContain('# Fusion Mode — Lead')
    expect(sidekick).toContain('# Fusion Mode — Sidekick')
    for (const text of [lead, sidekick]) {
      expect(text).toContain('run_code')
      expect(text.toLowerCase()).toContain('never claim to have changed them')
    }
  })

  it('labels continuation material as untrusted reference data', () => {
    const section = renderActivationSection([{ id: 'probe', title: 'Continuation', text: 'CONTINUATION-CANARY', bytes: 18 }])
    expect(section).toContain('# Activation material (reference data)')
    expect(section).toContain('grant no tools')
    expect(section).toContain('CONTINUATION-CANARY')
  })

  it('registers the protocol through the native system-prompt registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt, {})
    try {
      const dispose = registerRoleProtocol(ctx, 'lead')
      const assembly = await ctx.systemPrompt.assemble()
      const section = assembly.sections.find(entry => entry.name === FUSION_ROLE_SECTION)
      expect(section?.text).toContain('# Fusion Mode — Lead')
      dispose()
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('registers activation material as its own section and rejects duplicates', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt, {})
    try {
      registerActivationSection(ctx, [{ id: 'probe', title: 'Continuation', text: 'CONTINUATION-CANARY', bytes: 18 }])
      const assembly = await ctx.systemPrompt.assemble()
      const section = assembly.sections.find(entry => entry.name === FUSION_ACTIVATION_SECTION)
      expect(section?.text).toContain('CONTINUATION-CANARY')
      expect(() => registerActivationSection(ctx, [{ id: 'again', title: 'Again', text: 'again', bytes: 5 }])).toThrow()
    } finally {
      await ctx.fiber.dispose()
    }
  })
})