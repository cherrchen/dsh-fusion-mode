/**
 * Native activation/resume invocation seams.
 *
 * Once the durable authority admits an effect, the native call itself is the
 * remaining side effect. These oracles drive the exact invoke/failure callback
 * of the start and resume dispatchers with recording native seams, proving the
 * optional route/preset facts, the incomplete committed route refusal, the
 * post-publication uncertainty and the pre-delivery abort/quarantine denials.
 *
 * @module tests/unit/m8e-service-native-invoke
 */

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** Private dispatcher surface. */
interface InvokeProbe {
  ctx: Context
  coordinatorImpl: unknown
  startActivation(plan: unknown): Promise<void>
  resumeActivation(plan: unknown): Promise<void>
  handles: { register(request: { controller: AbortController }): { bind(dispose: () => Promise<void>): void; release(): Promise<void> } }
}

function retainService(service: unknown, name: string, value: unknown): () => void {
  const ctx = (service as { ctx: Context }).ctx
  const original = ctx.get.bind(ctx) as (key: string, ...rest: unknown[]) => unknown
  ;(ctx as unknown as { get: (key: string, ...rest: unknown[]) => unknown }).get = (key, ...rest) =>
    key === name ? value : original(key, ...rest)
  return () => { ;(ctx as unknown as { get: unknown }).get = original }
}

function startPlan(leadSessionId: string): Record<string, unknown> {
  return {
    kind: 'start',
    leadSessionId,
    activationId: 'activation-invoke',
    handoffId: 'handoff-invoke',
    effectId: 'effect-invoke',
    expectedEpoch: 1,
    sessionId: 'sidekick-invoke',
    sourceSessionId: leadSessionId,
    route: { provider: 'mock', model: 'mock-sidekick' },
    continuation: 'continued context',
    batchId: null,
    strategy: 'continuation',
    objective: 'fixture objective',
    batchBrief: 'fixture batch brief',
    materials: ['communication record 1'],
    context: { sections: [] },
  }
}

function startedPlan(leadSessionId: string, route: Record<string, unknown> = { provider: 'mock', model: 'mock-sidekick' }): Record<string, unknown> {
  return { ...startPlan(leadSessionId), route, sessionId: 'sidekick-invoked', activationId: 'activation-invoked' }
}

function resumePlan(leadSessionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'resume',
    leadSessionId,
    activationId: 'activation-resume-invoke',
    handoffId: 'handoff-resume-invoke',
    effectId: 'effect-resume-invoke',
    expectedEpoch: 2,
    sessionId: 'sidekick-resume-invoke',
    preset: 'fusion-sidekick',
    route: {},
    batchId: 'batch-resume-invoke',
    handoffKind: 'rework',
    instruction: 'continue with the fixture',
    materials: ['selected record'],
    ...overrides,
  }
}

function resumeHandle(records: { selected: unknown[]; followups: unknown[] }, dispose: () => Promise<void> = async () => undefined): Record<string, unknown> {
  return {
    agent: {
      session: {
        id: 'sidekick-resume-invoke',
        inheritedEventCount: 0,
        snapshotEvents: () => [{ type: 'user/message', data: { id: 'initial-message', source: { kind: 'user' } } }],
      },
      model: { select: (selection: unknown) => { records.selected.push(selection) } },
      followup: (message: unknown) => { records.followups.push(message) },
      whenIdle: async () => undefined,
    },
    dispose,
  }
}

describe('activation start invocation', () => {
  it('starts the native child with the preset-free optional route and reports an unconfirmable start', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const probe = harness.service as unknown as InvokeProbe
    const original = probe.coordinatorImpl
    const lead = await harness.createLead('lead-start-invoke')
    const accepted: unknown[] = []
    const failed: { reason: string }[] = []
    const uncertain: { reason: string }[] = []
    let factory: () => Promise<{ messageId?: string; dispose: () => Promise<void> }> = async () => ({ messageId: undefined, dispose: async () => undefined })
    let preparedRoute: Record<string, unknown> = { provider: 'mock', model: 'mock-sidekick' }
    try {
      probe.coordinatorImpl = {
        prepareActivationStart: async () => startedPlan('lead-start-invoke', preparedRoute),
        markStartSentSync: () => startedPlan('lead-start-invoke', preparedRoute),
        activationStarted: async (request: { receipt: string }) => { accepted.push(request.receipt) },
        activationStartFailed: async (request: { reason: string }) => { failed.push(request) },
        activationUncertain: async (request: { reason: string }) => { uncertain.push(request) },
      }
      const restore = retainService(harness.service, 'subagents', { startActivation: () => factory() })
      try {
        await probe.startActivation(startPlan('lead-start-invoke'))
        expect(accepted).toEqual(['sidekick-invoked'])
        expect(failed).toHaveLength(0)

        preparedRoute = {}
        await probe.startActivation(startPlan('lead-start-invoke'))
        expect(failed.at(-1)!.reason).toBe('the committed activation has no complete model route')

        preparedRoute = { provider: 'mock', model: 'mock-sidekick' }
        factory = async () => { throw new Error('injected native start failure') }
        await probe.startActivation(startPlan('lead-start-invoke'))
        expect(uncertain.at(-1)!.reason).toContain('injected native start failure')
      } finally {
        restore()
      }
      expect(harness.adapter.requests).toHaveLength(0)
      expect(lead.status).not.toBe('running')
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('preset-bound start invocation', () => {
  it('passes the configured Sidekick preset only when the native preset service is composed', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as InvokeProbe
    const original = probe.coordinatorImpl
    await harness.createLead('lead-start-preset')
    const accepted: string[] = []
    const mounted: string[] = []
    try {
      probe.coordinatorImpl = {
        prepareActivationStart: async () => startedPlan('lead-start-preset'),
        markStartSentSync: () => startedPlan('lead-start-preset'),
        activationStarted: async (request: { receipt: string }) => { accepted.push(request.receipt) },
        activationStartFailed: async () => undefined,
        activationUncertain: async () => undefined,
      }
      const restorePresets = retainService(harness.service, 'agentPresets', { mount: async (_ctx: unknown, preset: string) => { mounted.push(preset) } })
      const restoreSubagents = retainService(harness.service, 'subagents', {
        startActivation: (params: { agentPreset?: string }) => {
          if (params.agentPreset !== undefined) mounted.push('start:' + params.agentPreset)
          return Promise.resolve({ messageId: 'native-message', dispose: async () => undefined })
        },
      })
      try {
        await probe.startActivation(startPlan('lead-start-preset'))
      } finally {
        restoreSubagents()
        restorePresets()
      }
      expect(accepted).toEqual(['native-message'])
      expect(mounted).toContain('start:fusion-sidekick')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('activation resume invocation', () => {
  it('resumes the Session, skips a missing optional route and mounts the preset', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as InvokeProbe
    const original = probe.coordinatorImpl
    await harness.createLead('lead-resume-invoke')
    const records = { selected: [] as unknown[], followups: [] as unknown[] }
    const mounted: unknown[] = []
    const accepted: unknown[] = []
    try {
      const resumed = resumeHandle(records)
      probe.coordinatorImpl = {
        markResumeSentSync: () => resumePlan('lead-resume-invoke'),
        confirmResumeDeliverySync: () => ({ allowed: true }),
        sidekickInitialMessageId: () => 'initial-message',
        activationStarted: async (request: { receipt: string }) => { accepted.push(request.receipt) },
        activationStartFailed: async () => undefined,
        activationUncertain: async () => undefined,
      }
      const restoreAgents = retainService(harness.service, 'agents', {
        get: () => undefined,
        resume: async (options: { setup: (ctx: unknown) => Promise<void> }) => {
          await options.setup({})
          return resumed
        },
      })
      const restorePresets = retainService(harness.service, 'agentPresets', { mount: async (_ctx: unknown, preset: string) => { mounted.push(preset) } })
      try {
        await probe.resumeActivation(resumePlan('lead-resume-invoke'))
        expect(mounted).toEqual(['fusion-sidekick'])
        expect(accepted).toEqual(['resume:sidekick-resume-invoke'])
        // The missing route is omitted, never replaced by a fabricated selection.
        expect(records.selected).toHaveLength(0)
        expect(records.followups).toHaveLength(1)
      } finally {
        restorePresets()
        restoreAgents()
      }
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('classifies an aborted, unproven or stale-generation resume without delivering it', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as InvokeProbe
    const original = probe.coordinatorImpl
    const originalRegister = probe.handles.register.bind(probe.handles)
    await harness.createLead('lead-resume-denials')
    const records = { selected: [] as unknown[], followups: [] as unknown[] }
    const failed: { reason: string }[] = []
    const uncertain: { reason: string }[] = []
    let controller: AbortController | undefined
    try {
      probe.coordinatorImpl = {
        markResumeSentSync: () => resumePlan('lead-resume-denials'),
        confirmResumeDeliverySync: () => ({ allowed: false }),
        sidekickInitialMessageId: () => 'initial-message',
        activationStarted: async () => undefined,
        activationStartFailed: async (request: { reason: string }) => { failed.push(request) },
        activationUncertain: async (request: { reason: string }) => { uncertain.push(request) },
      }
      let resumeFactory: (options: { setup: (ctx: unknown) => Promise<void> }) => Promise<unknown> = async (options) => {
        await options.setup({})
        return resumeHandle(records)
      }
      const restoreAgents = retainService(harness.service, 'agents', {
        get: () => undefined,
        resume: (options: { setup: (ctx: unknown) => Promise<void> }) => resumeFactory(options),
      })
      const restorePresets = retainService(harness.service, 'agentPresets', { mount: async () => undefined })
      probe.handles.register = (request) => {
        controller = request.controller
        return { bind: () => undefined, release: async () => undefined }
      }
      try {
        // The stale generation is denied at the last safe boundary.
        await probe.resumeActivation(resumePlan('lead-resume-denials'))
        expect(failed.at(-1)!.reason).toContain('unknown reason')

        // A collaboration Stop aborts the controller after the native handle
        // exists; the instruction is never delivered.
        resumeFactory = async (options) => {
          await options.setup({})
          const handle = resumeHandle(records, async () => { throw new Error('injected dispose failure') })
          controller?.abort()
          return handle
        }
        await probe.resumeActivation(resumePlan('lead-resume-denials'))
        expect(failed.at(-1)!.reason).toBe('the collaboration stopped before the resumed instruction was delivered')

        // An unprovable restored history is quarantined before delivery.
        resumeFactory = async (options) => {
          await options.setup({})
          return resumeHandle(records, async () => { throw new Error('injected dispose failure') })
        }
        probe.coordinatorImpl = {
          ...(probe.coordinatorImpl as Record<string, unknown>),
          sidekickInitialMessageId: () => { throw new Error('injected history failure') },
        }
        await probe.resumeActivation(resumePlan('lead-resume-denials'))
        expect(failed.at(-1)!.reason).toContain('untrusted user input')

        // A native resume that throws after publication is uncertainty, never a
        // silent failure or a retry.
        resumeFactory = async () => { throw new Error('injected native resume failure') }
        await probe.resumeActivation(resumePlan('lead-resume-denials', { sessionId: 'sidekick-resume-uncertain-native' }))
        expect(uncertain.at(-1)!.reason).toContain('injected native resume failure')
        // No resumed instruction and no model selection ever reached the child.
        expect(records.followups).toHaveLength(0)
        expect(records.selected).toHaveLength(0)
      } finally {
        probe.handles.register = originalRegister
        restorePresets()
        restoreAgents()
      }
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})
