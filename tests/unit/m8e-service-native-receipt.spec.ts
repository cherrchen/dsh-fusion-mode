/**
 * Native receipt disposer defaults.
 *
 * The dispatcher's accepted callback receives the native receipt. Production
 * invoke seams always supply a disposer, so the optional `receipt.dispose ??
 * fallback` arm is a defensive default. This oracle captures the production
 * callback by substituting only the dispatcher, then delivers a receipt with no
 * disposer to prove the fallback is bound and safe to release, never a crash.
 *
 * @module tests/unit/m8e-service-native-receipt
 */

import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'

vi.mock('../../packages/host/src/application/effect-executor.ts', () => {
  class KnownEffectFailure extends Error {}
  return {
    KnownEffectFailure,
    dispatchNativeEffect: async (
      dispatch: {
        prepare(signal: AbortSignal): Promise<unknown>
        admit?(): string | undefined
        finalize(prepared: unknown): unknown
        invoke(validated: unknown, prepared: unknown, publication: { markPublished(): void }): Promise<{ id: string }>
        accepted(receipt: { id: string }): Promise<void>
        failed(reason: string): Promise<void>
        uncertain(reason: string): Promise<void>
      },
      controller: AbortController,
    ): Promise<string> => {
      const prepared = await dispatch.prepare(controller.signal)
      if (dispatch.admit?.() !== undefined) return 'refused'
      const validated = dispatch.finalize(prepared)
      if (validated === null) return 'refused'
      const receipt = await dispatch.invoke(validated, prepared, { markPublished: () => undefined })
      // Deliberately omit `dispose`: the defensive default in service.ts must run.
      await dispatch.accepted({ id: receipt.id })
      return 'accepted'
    },
  }
})

/** Private dispatcher surface. */
interface ReceiptProbe {
  ctx: Context
  coordinatorImpl: unknown
  startActivation(plan: unknown): Promise<void>
  resumeActivation(plan: unknown): Promise<void>
  handles: { register(request: { controller: AbortController }): { bind(dispose: () => Promise<void>): void; release(): Promise<void> } }
}

function overrideService(service: unknown, name: string, value: unknown): () => void {
  const ctx = (service as { ctx: Context }).ctx
  const original = ctx.get.bind(ctx) as (key: string, ...rest: unknown[]) => unknown
  ;(ctx as unknown as { get: (key: string, ...rest: unknown[]) => unknown }).get = (key, ...rest) =>
    key === name ? value : original(key, ...rest)
  return () => { ;(ctx as unknown as { get: unknown }).get = original }
}

function startPlan(leadSessionId: string): Record<string, unknown> {
  return {
    kind: 'start', leadSessionId, activationId: 'activation-receipt', handoffId: 'handoff-receipt',
    effectId: 'effect-receipt', expectedEpoch: 1, sessionId: 'sidekick-receipt', sourceSessionId: leadSessionId,
    route: { provider: 'mock', model: 'mock-sidekick' }, continuation: null, batchId: null, strategy: 'fresh',
    objective: 'receipt fixture', batchBrief: null, materials: [], context: { sections: [] },
  }
}

function resumePlan(leadSessionId: string): Record<string, unknown> {
  return {
    kind: 'resume', leadSessionId, activationId: 'activation-resume-receipt', handoffId: 'handoff-resume-receipt',
    effectId: 'effect-resume-receipt', expectedEpoch: 2, sessionId: 'sidekick-resume-receipt', preset: null,
    route: { provider: 'mock', model: 'mock-sidekick' }, batchId: null, handoffKind: 'return_to_batch',
    instruction: 'continue', materials: [],
  }
}

describe('native receipt without a disposer', () => {
  it('binds the defensive no-op disposer for an activation start', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ReceiptProbe
    const original = probe.coordinatorImpl
    const originalRegister = probe.handles.register.bind(probe.handles)
    const disposers: (() => Promise<void>)[] = []
    await harness.createLead('lead-receipt-start')
    try {
      probe.coordinatorImpl = {
        prepareActivationStart: async () => startPlan('lead-receipt-start'),
        markStartSentSync: () => startPlan('lead-receipt-start'),
        activationStarted: async () => undefined,
        activationStartFailed: async () => undefined,
        activationUncertain: async () => undefined,
      }
      probe.handles.register = () => ({
        bind: (dispose) => { disposers.push(dispose) },
        release: async () => undefined,
      })
      const restore = overrideService(harness.service, 'subagents', {
        startActivation: () => Promise.resolve({ messageId: 'receipt-message' }),
      })
      try {
        await probe.startActivation(startPlan('lead-receipt-start'))
      } finally {
        restore()
      }
      expect(disposers).toHaveLength(1)
      await expect(disposers[0]!()).resolves.toBeUndefined()
    } finally {
      probe.handles.register = originalRegister
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('binds the defensive no-op disposer for an activation resume', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ReceiptProbe
    const original = probe.coordinatorImpl
    const originalRegister = probe.handles.register.bind(probe.handles)
    const disposers: (() => Promise<void>)[] = []
    await harness.createLead('lead-receipt-resume')
    try {
      probe.coordinatorImpl = {
        markResumeSentSync: () => resumePlan('lead-receipt-resume'),
        confirmResumeDeliverySync: () => ({ allowed: true }),
        sidekickInitialMessageId: () => 'initial-message',
        activationStarted: async () => undefined,
        activationStartFailed: async () => undefined,
        activationUncertain: async () => undefined,
      }
      probe.handles.register = () => ({
        bind: (dispose) => { disposers.push(dispose) },
        release: async () => undefined,
      })
      const handle = {
        agent: {
          session: { inheritedEventCount: 0, snapshotEvents: () => [{ type: 'user/message', data: { id: 'initial-message', source: { kind: 'user' } } }] },
          model: { select: () => undefined },
          followup: () => undefined,
          whenIdle: async () => undefined,
        },
        dispose: async () => undefined,
      }
      const restore = overrideService(harness.service, 'agents', {
        get: () => undefined,
        resume: async () => handle,
      })
      try {
        await probe.resumeActivation(resumePlan('lead-receipt-resume'))
      } finally {
        restore()
      }
      expect(disposers).toHaveLength(1)
      await expect(disposers[0]!()).resolves.toBeUndefined()
    } finally {
      probe.handles.register = originalRegister
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})
