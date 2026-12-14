/**
 * Model route selection and the bounded statistics lifecycle.
 *
 * Route commands must keep the previous reasoning effort only while the new
 * model still offers it, and a deployment default must be resolved through the
 * native LLM registry. The statistics fold is asynchronous, generation-scoped
 * and discarded when it no longer describes the current Sidekick scope.
 *
 * @module tests/unit/m8e-service-teardown-route-stats
 */

import { describe, expect, it } from 'vitest'
import DshFusionModeService from '../../packages/host/src/service.ts'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

type AnyRecord = Record<string, unknown>

/** Invoke one real private method with a crafted receiver. */
function invoke(thisArg: unknown, name: string, ...args: unknown[]): unknown {
  const method = (DshFusionModeService.prototype as unknown as Record<string, unknown>)[name] as (
    this: unknown, ...rest: unknown[]
  ) => unknown
  return method.call(thisArg, ...args)
}

/** One recording LLM registry whose resolution behavior is scripted. */
function llmOf(resolve: (request: AnyRecord, attempt: number) => Promise<AnyRecord> | AnyRecord) {
  const calls: AnyRecord[] = []
  return {
    calls,
    service: {
      ctx: {
        get: (name: string) => name === 'llm'
          ? {
              async resolveCallConfig(request: AnyRecord) {
                calls.push(request)
                return await resolve(request, calls.length)
              },
            }
          : undefined,
      },
    },
  }
}

describe('session route resolution', () => {
  it('refuses without a native LLM registry', async () => {
    await expect(invoke({ ctx: { get: () => undefined } }, 'resolveSessionRoute', 'mock', 'model', undefined, undefined))
      .resolves.toEqual({ error: 'the native LLM registry is unavailable' })
  })

  it('omits an effort the resolved model does not expose', async () => {
    const llm = llmOf(request => ({ provider: request.provider, model: request.model }))
    expect(await invoke(llm.service, 'resolveSessionRoute', 'mock', 'plain-model', undefined, undefined)).toEqual({
      selection: { provider: 'mock', model: 'plain-model' },
      note: '',
    })
  })

  it('keeps an explicitly requested effort exactly as the registry resolved it', async () => {
    const llm = llmOf(request => ({
      provider: request.provider,
      model: request.model,
      reasoningEffort: request.reasoningEffort,
    }))
    const resolved = await invoke(llm.service, 'resolveSessionRoute', 'mock', 'mock-lead', 'high', undefined)
    expect(resolved).toEqual({
      selection: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' },
      note: '',
    })
    expect(llm.calls).toEqual([{ provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' }])
  })

  it('keeps the previous effort when the new model still offers it', async () => {
    const llm = llmOf(request => ({
      provider: request.provider,
      model: request.model,
      reasoningEffort: 'high',
    }))
    const resolved = await invoke(llm.service, 'resolveSessionRoute', 'mock', 'next-model', undefined, { provider: 'mock', model: 'old-model', reasoningEffort: 'high' })
    expect(resolved).toEqual({
      selection: { provider: 'mock', model: 'next-model', reasoningEffort: 'high' },
      note: '',
    })
  })

  it('falls back to the model default and discloses that the previous effort was replaced', async () => {
    const llm = llmOf(request => {
      if (request.reasoningEffort === 'high') throw new Error('the model does not offer high effort')
      return { provider: request.provider, model: request.model, reasoningEffort: 'medium' }
    })
    const resolved = await invoke(llm.service, 'resolveSessionRoute', 'mock', 'next-model', undefined, { provider: 'mock', model: 'old-model', reasoningEffort: 'high' })
    expect(resolved).toEqual({
      selection: { provider: 'mock', model: 'next-model', reasoningEffort: 'medium' },
      note: ' (the previous effort is not offered by this model, so its default applies)',
    })
    // The attempt was first made with the previous effort and then without one.
    expect(llm.calls).toEqual([
      { provider: 'mock', model: 'next-model', reasoningEffort: 'high' },
      { provider: 'mock', model: 'next-model' },
    ])
  })

  it('refuses an unusable explicit effort instead of falling back to another model', async () => {
    const llm = llmOf(() => { throw new Error('the model offers no such reasoning effort') })
    const resolved = await invoke(llm.service, 'resolveSessionRoute', 'mock', 'model', 'ultra', undefined) as { error: string }
    expect(resolved.error).toContain('the selected reasoning effort is not offered by this model')
    expect(resolved.error).toContain('no such reasoning effort')
    // Exactly one attempt: an explicit choice is never silently retried.
    expect(llm.calls).toHaveLength(1)
  })

  it('reports a model refusal without an effort as a model selection refusal', async () => {
    const llm = llmOf(() => { throw new Error('unknown provider route') })
    const resolved = await invoke(llm.service, 'resolveSessionRoute', 'missing-provider', 'model', undefined, undefined) as { error: string }
    expect(resolved.error).toContain('the model selection was refused')
  })
})

describe('deployment routing and live application', () => {
  it('inherits the live Lead route when the deployment sets no Sidekick default', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      routing: { lead: { provider: 'mock', model: 'mock-lead' } },
    })
    try {
      const lead = await harness.createLead('lead-route-inherit')
      const resolved = await invoke(harness.service, 'deploymentRoutingForSession', 'lead-route-inherit')
      expect(resolved).toMatchObject({ sidekick: { provider: 'mock', model: 'mock-lead' } })
      void lead
    } finally {
      await harness.dispose()
    }
  })

  it('refuses when neither the deployment nor a resident Lead can name a target', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      await expect(invoke(harness.service, 'deploymentRoutingForSession', 'lead-without-route'))
        .resolves.toEqual({ error: 'this Session has no Lead model configuration and the deployment has no Sidekick default; choose a Lead model first' })
      expect(invoke(harness.service, 'liveAgentRoute', 'lead-without-route')).toBeUndefined()
    } finally {
      await harness.dispose()
    }
  })

  it('refuses a deployment Sidekick default the native registry cannot resolve', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'missing-provider', model: 'missing-model' } },
    })
    try {
      const resolved = await invoke(harness.service, 'deploymentRoutingForSession', 'lead-route-refused') as { error: string }
      expect(resolved.error).toContain('the deployment Sidekick default is unavailable')
    } finally {
      await harness.dispose()
    }
  })

  it('applies a validated route to the resident live Sidekick and reports where it takes effect', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const sidekick = await harness.createSidekickImpostor('sidekick-live-apply')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'snapshot') {
            return () => ({
              ...target.snapshot('lead-live-apply' as never),
              bindings: [{ role: 'sidekick', lifecycle: 'live', nativeSessionId: 'sidekick-live-apply' }],
            })
          }
          return Reflect.get(target, property, receiver)
        },
      })
      expect(invoke(harness.service, 'applyRouteToLiveAgent', 'lead-live-apply', { provider: 'mock', model: 'mock-applied' }))
        .toBe('; the live Sidekick applies it from its next legal model request')
      expect(sidekick.model.current()).toMatchObject({ provider: 'mock', model: 'mock-applied' })

      // A complete route with an explicit effort is applied verbatim.
      expect(invoke(harness.service, 'applyRouteToLiveAgent', 'lead-live-apply', { provider: 'mock', model: 'mock-applied', reasoningEffort: 'high' }))
        .toContain('live Sidekick applies it')
      expect(sidekick.model.current()?.reasoningEffort).toBe('high')

      // No resident Agent is a valid state for a retained or not-yet-started
      // Sidekick: the durable preference stays and the next activation uses it.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'snapshot') return () => ({ ...target.snapshot('lead-live-apply' as never), bindings: [] })
          return Reflect.get(target, property, receiver)
        },
      })
      expect(invoke(harness.service, 'applyRouteToLiveAgent', 'lead-live-apply', { provider: 'mock', model: 'mock-next' }))
        .toBe('; the next Sidekick activation uses it')
      // No agent registry at all is the same contract.
      expect(invoke({ ctx: { get: () => undefined } }, 'applyRouteToLiveAgent', 'lead-live-apply', { provider: 'mock', model: 'mock-next' }))
        .toBe('; the next Sidekick activation uses it')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('refuses an incomplete route and records a native selection failure', () => {
    const failures: string[] = []
    const service = { note: (message: string) => failures.push(message) }
    expect(invoke(service, 'applyRouteToAgent', { model: { select: () => undefined } }, { provider: undefined, model: undefined })).toBeUndefined()
    expect(invoke(service, 'applyRouteToAgent', { model: { select: () => { throw new Error('selection refused') } } }, { provider: 'mock', model: 'model' }))
      .toBeUndefined()
    expect(failures.some(message => message.includes('could not apply the Session model configuration'))).toBe(true)
  })

  it('materializes legacy routing from the latest complete activation route only', () => {
    const frozen: unknown[] = []
    const coordinator = {
      sessionRouteOf: () => undefined,
      freezeSessionRoutes: (...args: unknown[]) => frozen.push(args),
    }
    const agent = {
      session: { id: 'lead-legacy' },
      model: { current: () => undefined },
    }
    const service = {
      routeOf: () => undefined,
      coordinatorImpl: coordinator,
    }
    const snapshot = {
      bindings: [],
      activations: [
        { createdAt: '2026-01-02', route: {} },
        { createdAt: '2026-01-01', route: { provider: 'mock', model: 'older' } },
      ],
    }
    const complete = {
      ...coordinator,
      snapshot: () => snapshot,
    }
    expect(invoke(service, 'ensureExistingSessionRouting', complete, agent, 'lead-legacy')).toBeUndefined()
    expect(frozen).toEqual([['lead-legacy', { sidekick: { provider: 'mock', model: 'older' } }, 'materialized']])
  })
})

describe('statistics fold lifecycle', () => {
  it('schedules one fold per scope transition and never duplicates an in-flight scope', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      await harness.createLead('lead-stats-fold')
      const bindings = harness.service['coordinatorImpl']!.roleBindingsOf('lead-stats-fold')
      // Force a scope transition relative to the fold the initialization
      // publication already committed for this domain.
      harness.service['statsObservedSignatures'].set('lead-stats-fold', 'a-different-scope')
      const before = harness.service['statsFoldGeneration'].get('lead-stats-fold') ?? 0
      invoke(harness.service, 'scheduleStatsFold', 'lead-stats-fold', bindings)
      const queued = harness.service['statsFoldQueued'].has('lead-stats-fold')
      invoke(harness.service, 'scheduleStatsFold', 'lead-stats-fold', bindings)
      expect(queued).toBe(true)
      expect(harness.service['statsFoldGeneration'].get('lead-stats-fold')).toBe(before + 1)
      // A second scope transition observed before the queued fold starts must
      // not enqueue a duplicate; the pending fold re-reads the current scope.
      invoke(harness.service, 'scheduleStatsFold', 'lead-stats-fold', [
        { role: 'sidekick', lifecycle: 'ended', nativeSessionId: 'sidekick-switched', boundAt: '2026-01-01' },
      ])
      expect(harness.service['statsFoldGeneration'].get('lead-stats-fold')).toBe(before + 1)
      await new Promise<void>(resolve => { setTimeout(resolve, 20) })
      expect(harness.service['statsFoldQueued'].has('lead-stats-fold')).toBe(false)

      // An already in-flight fold with the exact current signature is not
      // restarted; otherwise a publication storm would churn the aggregate.
      const signature = invoke(harness.service, 'statsScopeSignature', invoke(harness.service, 'durableSidekickScope', bindings)) as string
      harness.service['statsObservedSignatures'].set('lead-stats-fold', signature)
      harness.service['statsSignatures'].set('lead-stats-fold', 'stale-signature')
      harness.service['statsFoldGeneration'].set('lead-stats-fold', 41)
      harness.service['statsFoldInFlight'].set('lead-stats-fold', { generation: 41, signature })
      invoke(harness.service, 'scheduleStatsFold', 'lead-stats-fold', bindings)
      expect(harness.service['statsFoldGeneration'].get('lead-stats-fold')).toBe(41)

      // A disposal or a missing coordinator schedules nothing at all.
      invoke({ coordinatorImpl: null, projectionDisposed: false }, 'scheduleStatsFold', 'lead-stats-fold', [])
      // A disposed plugin publishes nothing, including through the per-Session
      // publication seam.
      await harness.disposeService()
      invoke(harness.service, 'publishProjectionForSession', 'lead-stats-fold')
      invoke(harness.service, 'scheduleStatsFold', 'lead-stats-fold', bindings)
      await new Promise<void>(resolve => { setTimeout(resolve, 10) })
      // The projection lifecycle effect cleared every stats map with the fiber.
      expect(harness.service['statsFoldGeneration'].has('lead-stats-fold')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('reports a failed historical fold and releases its in-flight generation', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-stats-failure')
      harness.service['statsFoldGeneration'].set('lead-stats-failure', 3)
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'readSidekickAggregate') return () => Promise.reject(new Error('projection cache unavailable'))
          return Reflect.get(target, property, receiver)
        },
      })
      harness.service['readSidekickAggregate'] = () => Promise.reject(new Error('projection cache unavailable'))
      const aggregateBefore = harness.service['statsAggregates'].get('lead-stats-failure')
      await invoke(harness.service, 'foldSidekickStats', 'lead-stats-failure', 3)
      expect(harness.service.diagnostics.some(line => line.includes('could not fold the historical Sidekick statistics'))).toBe(true)
      expect(harness.service['statsFoldInFlight'].has('lead-stats-failure')).toBe(false)
      // The failed read committed nothing new for the domain.
      expect(harness.service['statsAggregates'].get('lead-stats-failure')).toBe(aggregateBefore)
      void lead

      // A disposed or coordinator-less plugin folds nothing.
      await invoke({ coordinatorImpl: null, projectionDisposed: false }, 'foldSidekickStats', 'lead-stats-failure', 3)
      await harness.disposeService()
      await invoke(harness.service, 'foldSidekickStats', 'lead-stats-failure', 3)
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('reads the live projection face when resident and the durable cache otherwise', async () => {
    const liveValues = {
      sessionStats: { turns: 2, steps: 3, decodeTokens: 10, decodeMs: 4, llmMs: 5, toolMs: 6, ttftMs: 7, ttftSteps: 8 },
      tokenUsage: { totals: { uncachedInputTokens: 11, outputTokens: 12, cacheReadTokens: 13, cacheWriteTokens: 14 } },
      // Non-string provider: only the model names a real request.
      modelSelection: { lastUsed: { provider: 7, model: 'live-model' } },
    }
    const service = {
      ctx: {
        get: (name: string) => {
          if (name === 'sessionQuery') return { filterSessions: async () => [{ header: { id: 'live' } }, { header: { id: 'cached' } }, { header: { id: 'unreadable' } }] }
          if (name === 'sessionProjections') return { snapshot: () => ({ values: liveValues }) }
          if (name === 'sessionProjectionCache') {
            return {
              cachedSnapshot: (header: { readonly id: string }) => header.id === 'cached'
                ? { values: { sessionStats: 'not-a-record', tokenUsage: {}, modelSelection: {} } }
                : undefined,
            }
          }
          if (name === 'sessions') return { get: (id: string) => id === 'live' ? { id } : undefined }
          return undefined
        },
      },
    }
    const aggregate = await invoke(service, 'readSidekickAggregate', [
      { nativeSessionId: 'live' },
      { nativeSessionId: 'cached' },
      { nativeSessionId: 'unreadable' },
    ]) as AnyRecord
    expect(aggregate).toMatchObject({
      sessions: 3,
      counted: 1,
      sessionStats: true,
      statsComplete: false,
      tokensComplete: false,
      models: ['live-model'],
      timingCoverage: { llmMs: 1, toolMs: 1, ttft: 1 },
    })
    expect(aggregate.totals).toMatchObject({
      turns: 2,
      steps: 3,
      decodeTokens: 10,
      decodeMs: 4,
      llmMs: 5,
      toolMs: 6,
      ttftMs: 7,
      ttftSteps: 8,
      inputTokens: 11,
      outputTokens: 12,
      cacheReadTokens: 13,
      cacheWriteTokens: 14,
    })

    // Without a live registry the durable cache face is read even for a
    // resident Session; a Session with no readable values contributes nothing.
    let snapshotUsed = false
    const cacheOnly = {
      ctx: {
          get: (name: string) => {
            if (name === 'sessionQuery') return { filterSessions: async () => [{ header: { id: 'cached-only' } }] }
            // No projection registry is composed: a resident Session must be
            // read through the durable cache fallback instead.
            if (name === 'sessionProjectionCache') return { cachedSnapshot: () => { snapshotUsed = true; return { values: { sessionStats: { turns: 1 }, tokenUsage: {} } } } }
            if (name === 'sessions') return { get: () => ({ id: 'cached-only' }) }
            return undefined
          },
      },
    }
    const cached = await invoke(cacheOnly, 'readSidekickAggregate', [{ nativeSessionId: 'cached-only' }]) as AnyRecord
    expect(snapshotUsed).toBe(true)
    expect(cached).toMatchObject({ sessions: 1, counted: 1, statsComplete: true, tokensComplete: false })

    // Without a session query there is no historical evidence at all.
    const noQuery = { ctx: { get: () => undefined } }
    const empty = await invoke(noQuery, 'readSidekickAggregate', [{ nativeSessionId: 'one' }, { nativeSessionId: 'two' }]) as AnyRecord
    expect(empty).toMatchObject({ sessions: 2, counted: 0, statsComplete: false, tokensComplete: false })
  })
})
