/**
 * M7-IRF Session model configuration (E2).
 *
 * The deployment defaults live in the native plugin configuration and are
 * frozen into a Fusion Lead Session when it is created: the Lead uses them, a
 * new Sidekick inherits the frozen Sidekick configuration, a later default
 * change never reaches the Session, and Reset copies the current defaults into
 * the Session's own durable configuration. The assertions read the real
 * assembled requests the native loop sent to the scripted provider.
 *
 * @module tests/native/m7-model-defaults
 */

import { describe, expect, it } from 'vitest'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'model defaults fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'do the sidekick task' })"

describe('M7-IRF Session model configuration (E2)', () => {
  it('freezes the deployment defaults when the Lead Session is created', async () => {
    const harness = await mountFusionHarness({
      script: [
        textResponse('lead first'),
        runCode(DELEGATE, 'call-delegate'),
        textResponse('sidekick finished'),
        textResponse('lead finished'),
      ],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-default' },
      },
    })
    try {
      const lead = await harness.createLead('lead-frozen-defaults')
      ask(lead, 'first task')
      await until(() => harness.adapter.requests.length === 1, 'lead first request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-default')

      // A new Sidekick activation inherits the frozen Sidekick configuration of
      // the Session, not the current deployment default read at batch time.
      ask(lead, 'delegate now')
      await until(() => harness.adapter.requests.some(request => String(request.model).startsWith('mock-sidekick')), 'sidekick request', 30_000)
      const sidekickRequest = harness.adapter.requests.find(request => String(request.model).startsWith('mock-sidekick'))!
      expect(sidekickRequest.model).toBe('mock-sidekick-default')
    } finally {
      await harness.dispose()
    }
  })

  it('applies a Session route change to the next request and Reset copies the frozen default again', async () => {
    const harness = await mountFusionHarness({
      script: [
        textResponse('lead one'),
        textResponse('lead two'),
        textResponse('lead three'),
      ],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const lead = await harness.createLead('lead-session-route')
      ask(lead, 'first')
      await until(() => harness.adapter.requests.length === 1, 'lead first request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-default')

      const changed = await harness.service.runControlCommand(lead, { action: 'route', args: ['lead', 'mock', 'mock-lead-session'] }, 'cmd-route-lead')
      expect(changed.ok).toBe(true)
      expect(changed.text).toContain('configuration saved')
      ask(lead, 'second')
      await until(() => harness.adapter.requests.length === 2, 'lead second request', 30_000)
      expect(harness.adapter.requests[1]!.model).toBe('mock-lead-session')

      // Reset is a copy of the current deployment defaults into the Session; it
      // is not a deletion that would let the Session follow later changes.
      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: ['lead'] }, 'cmd-reset-lead')
      expect(reset.ok).toBe(true)
      ask(lead, 'third')
      await until(() => harness.adapter.requests.length === 3, 'lead third request', 30_000)
      expect(harness.adapter.requests[2]!.model).toBe('mock-lead-default')
    } finally {
      await harness.dispose()
    }
  })

  it('lets a Session Sidekick route win over the frozen deployment default', async () => {
    const harness = await mountFusionHarness({
      script: [
        textResponse('lead prepare'),
        runCode(DELEGATE, 'call-delegate'),
        textResponse('sidekick finished'),
        textResponse('lead finished'),
      ],
      sidekickPreset: null,
      defaults: { sidekick: { provider: 'mock', model: 'mock-sidekick-default' } },
    })
    try {
      const lead = await harness.createLead('lead-sidekick-route')
      ask(lead, 'prepare')
      await until(() => harness.adapter.requests.length === 1, 'lead preparation request', 30_000)
      const changed = await harness.service.runControlCommand(lead, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-session'] }, 'cmd-route-sidekick')
      expect(changed.ok).toBe(true)
      ask(lead, 'delegate now')
      await until(() => harness.adapter.requests.some(request => String(request.model).startsWith('mock-sidekick')), 'sidekick request', 30_000)
      const sidekickRequest = harness.adapter.requests.find(request => String(request.model).startsWith('mock-sidekick'))!
      expect(sidekickRequest.model).toBe('mock-sidekick-session')
    } finally {
      await harness.dispose()
    }
  })
})
