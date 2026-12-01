/**
 * CMRR AUTH-03 plugin-unload in-flight effect fence (E1/E2).
 *
 * Releasing an activation handle is not the same fact as proving an in-flight
 * native effect was withdrawn. Plugin teardown must therefore (1) close the
 * process-local admission fence synchronously, (2) abort every live attempt so a
 * cancellable native call observes the withdrawal, and (3) refuse any dispatch
 * that reaches its final synchronous block after the fence closed.
 *
 * @module tests/native/cmrr-teardown
 */

import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { dispatchNativeEffect, type EffectDispatch, type NativeReceipt } from '../../packages/host/src/application/effect-executor.ts'
import { ActivationHandleRegistry } from '../../packages/host/src/infrastructure/dsh/activation/handle-registry.ts'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, mountFusionHarness } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** The native subagent surface the service drives, as far as this test observes it. */
interface StartedActivation {
  readonly messageId?: string
  dispose(): Promise<void>
}

interface SubagentSurface {
  startActivation(params: { readonly signal?: AbortSignal }): Promise<StartedActivation>
}

describe('CMRR AUTH-03 — the unload fence refuses a late native publication', () => {
  it('never invokes the native seam when admission was withdrawn after preparation', async () => {
    let invokeCalls = 0
    let failReason: string | null = null
    const dispatch: EffectDispatch<{ readonly value: string }, string> = {
      prepare: async () => {
        await Promise.resolve()
        return { value: 'prepared' }
      },
      admit: () => 'the Fusion plugin is unloading',
      finalize: () => 'validated',
      invoke: async (): Promise<NativeReceipt> => {
        invokeCalls += 1
        return { id: 'never' }
      },
      accepted: async () => undefined,
      failed: async (reason) => { failReason = reason },
      uncertain: async () => undefined,
    }
    const outcome = await dispatchNativeEffect(dispatch, new AbortController())
    expect(outcome).toBe('refused')
    expect(invokeCalls).toBe(0)
    expect(failReason).toBe('the Fusion plugin is unloading')
  })

  it('aborts every live handle without releasing its native resource first', async () => {
    const registry = new ActivationHandleRegistry()
    const first = new AbortController()
    const second = new AbortController()
    const disposed: string[] = []
    const one = registry.register({ leadSessionId: 'lead', activationId: 'act-1', sessionId: 'sk-1', batchId: null, epoch: 1, controller: first })
    const two = registry.register({ leadSessionId: 'lead', activationId: 'act-2', sessionId: 'sk-2', batchId: null, epoch: 1, controller: second })
    one.bind(async () => { disposed.push('act-1') })
    two.bind(async () => { disposed.push('act-2') })
    const aborted = registry.abortAll()
    expect(aborted.map(entry => entry.activationId).sort()).toEqual(['act-1', 'act-2'])
    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(true)
    // Aborting is not releasing: the native resources are still owned until the
    // database effect awaits their release.
    expect(disposed).toHaveLength(0)
    await registry.clear()
    expect(disposed.sort()).toEqual(['act-1', 'act-2'])
    expect(registry.size).toBe(0)
  })

  it('aborts an in-flight native start when the plugin unloads', async () => {
    /** The delegation the scripted Lead issues. */
    const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the probe' })"
    const harness: FusionHarness = await mountFusionHarness({
      script: [toolCallResponse('call-delegate', 'run_code', { code: DELEGATE, description: 'delegate' }), textResponse('lead settled')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    const subagents = harness.ctx.get('subagents') as unknown as SubagentSurface
    const originalStart = subagents.startActivation.bind(subagents)
    let started = 0
    let observedAbort = false
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    subagents.startActivation = async (params) => {
      started += 1
      entered.resolve()
      await release.promise
      observedAbort = params.signal?.aborted === true
      // A native seam rejected by the abort: the published attempt must become
      // uncertain, never accepted and never replayed.
      throw new Error('the native start was aborted by the unload')
    }
    try {
      const lead = await harness.createLead('lead-unload-inflight')
      ask(lead, 'delegate the probe')
      await entered.promise
      // The plugin fiber unwinds while the native start has a durable `sent`
      // effect and no receipt yet.
      await harness.disposeService()
      release.resolve()
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(started).toBe(1)
      expect(observedAbort).toBe(true)
      // The native start never produced a live activation: no Agent exists for the
      // reserved Sidekick Session and no receipt was accepted.
      const durable = new DatabaseSync(harness.databasePath)
      try {
        const rows = durable.prepare("SELECT state FROM effects WHERE effect_type = 'start-activation'").all() as { readonly state?: string }[]
        expect(rows.length).toBeGreaterThan(0)
        expect(rows.some(row => row.state === 'confirmed')).toBe(false)
      } finally {
        durable.close()
      }
      expect(harness.service.diagnostics.some(line => line.includes('unload') || line.includes('unloading'))).toBe(true)
    } finally {
      release.resolve()
      subagents.startActivation = originalStart
      await harness.dispose()
    }
  })
})
