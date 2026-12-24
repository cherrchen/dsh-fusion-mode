import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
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
    await mountAgentLoopTestDependencies(ctx, { systemPrompt: {} })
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

  it('registers activation material as its own section and rejects duplicates until disposed', async () => {
    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx, { systemPrompt: {} })
    try {
      const dispose = registerActivationSection(ctx, [{ id: 'probe', title: 'Continuation', text: 'CONTINUATION-CANARY', bytes: 18 }])
      const assembly = await ctx.systemPrompt.assemble()
      const section = assembly.sections.find(entry => entry.name === FUSION_ACTIVATION_SECTION)
      expect(section?.text).toContain('CONTINUATION-CANARY')

      // One live registration per scoped context; a second one is refused.
      expect(() => registerActivationSection(ctx, [{ id: 'again', title: 'Again', text: 'again', bytes: 5 }]))
        .toThrow('duplicate Fusion activation section')

      // Disposing frees the context for a fresh registration.
      dispose()
      const reRegister = registerActivationSection(ctx, [{ id: 'again', title: 'Again', text: 'RE-REGISTER-CANARY', bytes: 18 }])
      // A stale disposer from the previous registration cannot remove the new row.
      expect(() => dispose()).not.toThrow()
      const overridden = await ctx.systemPrompt.assemble()
      const sections = overridden.sections.filter(entry => entry.name === FUSION_ACTIVATION_SECTION)
      expect(sections).toHaveLength(1)
      expect(sections[0]!.text).toContain('RE-REGISTER-CANARY')
      reRegister()
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('admits activation material in independent scoped contexts', async () => {
    const first = new Context()
    const second = new Context()
    await mountAgentLoopTestDependencies(first, { systemPrompt: {} })
    await mountAgentLoopTestDependencies(second, { systemPrompt: {} })
    try {
      const disposeFirst = registerActivationSection(first, [{ id: 'one', title: 'One', text: 'CONTEXT-ONE-CANARY', bytes: 18 }])
      const disposeSecond = registerActivationSection(second, [{ id: 'two', title: 'Two', text: 'CONTEXT-TWO-CANARY', bytes: 18 }])
      const [assemblyOne, assemblyTwo] = await Promise.all([first.systemPrompt.assemble(), second.systemPrompt.assemble()])
      expect(assemblyOne.sections.find(entry => entry.name === FUSION_ACTIVATION_SECTION)?.text).toContain('CONTEXT-ONE-CANARY')
      expect(assemblyTwo.sections.find(entry => entry.name === FUSION_ACTIVATION_SECTION)?.text).toContain('CONTEXT-TWO-CANARY')
      disposeFirst()
      disposeSecond()
    } finally {
      await first.fiber.dispose()
      await second.fiber.dispose()
    }
  })
})