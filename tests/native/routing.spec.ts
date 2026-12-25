import { describe, expect, it, vi } from 'vitest'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'routing fixture' })
}

/** The one delegation program both routing cases use. */
const DELEGATE = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'route probe' })", 'call-delegate')

/** The Sidekick completion program. */
const COMPLETE = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'probe done' })", 'call-complete')

/** Read the effective route of one assembled request. */
function routeOf(request: { readonly model?: string; readonly provider?: string; readonly reasoningEffort?: string } | undefined): { model: string; provider: string; effort: string | null } {
  return { model: String(request?.model), provider: String(request?.provider), effort: request?.reasoningEffort === undefined ? null : String(request.reasoningEffort) }
}

describe('independent model routing (E2, real adapter requests)', () => {
  it('lets an unconfigured Sidekick inherit the Lead route', async () => {
    const harness = await mountFusionHarness({
      script: [DELEGATE, COMPLETE, textResponse('lead done')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-inherit')
      ask(lead, 'delegate with inherited route')
      await until(() => harness.adapter.requests.length >= 3, 'lead and child requests')
      const [leadRequest, childRequest] = harness.adapter.requests
      expect(routeOf(childRequest as never)).toEqual(routeOf(leadRequest as never))
      expect(routeOf(childRequest as never)).toMatchObject({ provider: 'mock', model: 'mock-lead' })
      const snapshot = harness.service.snapshot('lead-inherit')!
      expect(snapshot.activations[0]!.route).toEqual({ provider: 'mock', model: 'mock-lead' })
      expect(snapshot.bindings.find(binding => binding.role === 'lead')!.route).toEqual({ provider: 'mock', model: 'mock-lead' })
    } finally {
      await harness.dispose()
    }
  })

  it('runs the Sidekick on the configured independent model and effort, and keeps it for same-batch resume', async () => {
    const leadProgram = runCode([
      "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'route probe' })",
    ].join('\n'), 'call-delegate')
    const escalate = runCode([
      "return await tools.collab_handoff({ kind: 'escalate', message: 'need a decision' })",
    ].join('\n'), 'call-escalate')
    const returnStep = ((request: { readonly messages?: readonly unknown[] }): ReturnType<typeof textResponse> => {
      const text = (request.messages ?? []).flatMap(message => ((message as { content?: readonly { type: string; text?: string }[] }).content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '')).join('\n')
      const batchId = [...text.matchAll(/Batch: (\S+)/g)].at(-1)?.[1]
      return runCode("return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + String(batchId) + "', message: 'continue' })", 'call-return')
    }) as ScriptStep
    const harness = await mountFusionHarness({
      script: [leadProgram, escalate, returnStep, COMPLETE, textResponse('lead done')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } },
    })
    try {
      const lead = await harness.createLead('lead-route')
      ask(lead, 'delegate with an independent route')
      await until(() => harness.service.snapshot('lead-route')?.activations.length === 2, 'two activations')
      await until(() => harness.service.snapshot('lead-route')?.activations[1]?.state === 'delivered', 'resume settled')
      const snapshot = harness.service.snapshot('lead-route')!
      expect(snapshot.activations[0]!.route).toEqual({ provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' })
      expect(snapshot.activations[1]!.route).toEqual({ provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' })
      const childRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(childRequests).toHaveLength(2)
      for (const request of childRequests) expect(routeOf(request as never)).toEqual({ provider: 'mock', model: 'mock-sidekick', effort: 'high' })
      // The Lead itself never switched to the Sidekick route.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-lead').length).toBeGreaterThanOrEqual(2)
    } finally {
      await harness.dispose()
    }
  })

  it('fails an activation with an unusable provider instead of silently switching models', async () => {
    const harness = await mountFusionHarness({
      script: [DELEGATE, textResponse('lead sees the failure')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'missing-provider', model: 'missing-model' } },
    })
    const subagents = harness.ctx.get('subagents') as unknown as { startActivation: (params: unknown) => Promise<unknown> }
    const startActivationSpy = vi.spyOn(subagents, 'startActivation')
    try {
      const lead = await harness.createLead('lead-bad-route')
      ask(lead, 'delegate with a broken route')
      await until(() => harness.service.snapshot('lead-bad-route')?.activations[0]?.state === 'failed', 'activation failed')
      // The absent provider is refused before publication; the native seam is never invoked.
      expect(startActivationSpy).not.toHaveBeenCalled()
      const snapshot = harness.service.snapshot('lead-bad-route')!
      expect(snapshot.activations[0]!.route).toEqual({ provider: 'missing-provider', model: 'missing-model' })
      // No request was ever replayed on the Lead's model as a silent fallback.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-lead')).toHaveLength(1)
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')).toHaveLength(0)
      // A delegate that never published has no runnable Session: its batch is cancelled, not awaiting a decision.
      expect(snapshot.batches[0]!.status).toBe('cancelled')
      expect(snapshot.effects.find(effect => effect.effectType === 'start-activation')).toMatchObject({ state: 'failed', failureReason: expect.stringContaining('provider is not registered') })
      expect(snapshot.collaboration?.phase).toBe('lead-active')
    } finally {
      startActivationSpy.mockRestore()
      await harness.dispose()
    }
  })

  it('settles a published Sidekick whose provider fails for Lead decision without retrying', async () => {
    const harness = await mountFusionHarness({
      script: [
        DELEGATE,
        () => { throw new LlmError('scripted provider unavailable after activation', 'INVALID_REQUEST') },
        textResponse('lead sees the ended Sidekick'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-post-start-failure')
      ask(lead, 'delegate then lose the provider')
      await until(() => harness.service.snapshot('lead-post-start-failure')?.batches[0]?.status === 'awaiting-decision', 'ended Sidekick awaits Lead decision')
      const snapshot = harness.service.snapshot('lead-post-start-failure')!
      // The published child made exactly one request; INVALID_REQUEST is not retryable, so nothing replays it.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')).toHaveLength(1)
      expect(snapshot.activations[0]!.state).toBe('failed')
      expect(snapshot.batches[0]!.status).toBe('awaiting-decision')
      expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('retained')
      expect(snapshot.collaboration?.phase).toBe('lead-active')
    } finally {
      await harness.dispose()
    }
  })
})
