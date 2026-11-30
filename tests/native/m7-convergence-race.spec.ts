/**
 * M7 Foundation Review Fix PF-16: Lead dispose does not settle a Sidekick
 * cancellation the Host has not observed (E2).
 *
 * The fixture tool ignores native abort until the test releases it, so the
 * Sidekick remains genuinely live after Pause. Disposing the Lead Agent then
 * proves only that the Lead turn ended; the domain must stay
 * `cancel-requested` until the Sidekick's own native end arrives.
 *
 * @module tests/native/m7-convergence-race
 */

import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'convergence race fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'hold the turn open' })"

interface StubbornProbe {
  readonly tool: ToolDefinition
  readonly started: Promise<void>
  release(): void
}

/** A tool that ignores native abort until the test releases it. */
function stubbornProbeTool(): StubbornProbe {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const tool = defineTool({
    name: 'fixture_stubborn',
    description: 'Ignore cancellation until the test releases the body.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      started.resolve()
      await release.promise
      return 'released'
    },
  })
  return { tool, started: started.promise, release: () => { release.resolve() } }
}

describe('M7-PF16 Lead dispose and Sidekick convergence (E2)', () => {
  it('keeps the withdrawn Sidekick tracked after the Lead Agent is disposed', async () => {
    const stubborn = stubbornProbeTool()
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode('return await tools.fixture_stubborn({})', 'call-stubborn'),
        textResponse('sidekick finished after release'),
        textResponse('lead finished'),
      ],
      fixtureTools: [stubborn.tool],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const leadHandle = await harness.createLeadHandle('lead-dispose-race')
      ask(leadHandle.agent, 'delegate the stubborn probe')
      await until(() => harness.service.snapshot('lead-dispose-race')?.activations.some(activation => activation.state === 'started') === true, 'started sidekick', 30_000)
      await stubborn.started
      const paused = harness.service.pause('lead-dispose-race', 'pause while the Sidekick is live', { commandId: 'cmd-pause-dispose', payloadHash: 'pause-dispose' })
      expect(paused.persisted).toBe(true)
      expect(harness.service.snapshot('lead-dispose-race')!.collaboration!.convergence).toBe('cancel-requested')

      // Dispose only the Lead Agent. The Sidekick is still inside its stubborn
      // tool body, so its native end has not been observed.
      await leadHandle.dispose()
      await new Promise(resolve => setTimeout(resolve, 150))
      expect(harness.service.snapshot('lead-dispose-race')!.collaboration!.convergence).toBe('cancel-requested')

      // Resume is refused while the withdrawn generation is still live.
      const refused = harness.service.resume('lead-dispose-race', 'resume too early', { commandId: 'cmd-resume-dispose-early', payloadHash: 'resume-dispose-early' })
      expect(refused.resumed).toBe(false)
      expect(refused.reason).toMatch(/has not converged/i)

      // Release the Sidekick's native body; its own end is the fact that settles
      // the cancellation.
      stubborn.release()
      await until(() => harness.service.snapshot('lead-dispose-race')?.collaboration?.convergence === 'settled', 'observed Sidekick end', 30_000)
      const snapshot = harness.service.snapshot('lead-dispose-race')!
      expect(snapshot.collaboration?.pauseRequested).toBe(true)
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(1)
      expect(snapshot.activations).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })
})
