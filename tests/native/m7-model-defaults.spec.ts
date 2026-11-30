/**
 * M7-E deployment model defaults and Session overrides (E2).
 *
 * The global default is a deployment setting: a newly created Fusion Session
 * inherits it, an existing Session keeps its own configuration, a Session
 * override wins over the default, and resetting the override returns the
 * Session to the current default. Sidekick activation routing follows the same
 * precedence. The assertions read the real assembled requests the native loop
 * sent to the scripted provider.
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

describe('M7-E deployment model defaults (E2)', () => {
  it('applies a new default only to new Sessions and honours Session overrides and reset', async () => {
    const harness = await mountFusionHarness({
      script: [
        textResponse('lead A turn one'),
        textResponse('lead A turn two'),
        textResponse('lead B turn one'),
        textResponse('lead B override'),
        textResponse('lead B after reset'),
      ],
      sidekickPreset: null,
    })
    try {
      const leadA = await harness.createLead('lead-defaults-a')
      ask(leadA, 'first task')
      await until(() => harness.adapter.requests.length === 1, 'lead A first request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead')

      // The global default is written through the same trusted command path.
      const setDefault = await harness.service.runControlCommand(leadA, { action: 'default-route', args: ['lead', 'mock', 'mock-lead-2'] }, 'cmd-default-lead')
      expect(setDefault.ok).toBe(true)

      // An existing Session is never rewritten by a later default change.
      ask(leadA, 'second task')
      await until(() => harness.adapter.requests.length === 2, 'lead A second request', 30_000)
      expect(harness.adapter.requests[1]!.model).toBe('mock-lead')

      // A Session created after the change inherits it on its first request.
      const leadB = await harness.createLead('lead-defaults-b')
      ask(leadB, 'new session task')
      await until(() => harness.adapter.requests.length === 3, 'lead B first request', 30_000)
      expect(harness.adapter.requests[2]!.model).toBe('mock-lead-2')

      // A per-Session override wins over the deployment default.
      const setOverride = await harness.service.runControlCommand(leadB, { action: 'route', args: ['lead', 'mock', 'mock-lead-3'] }, 'cmd-route-lead')
      expect(setOverride.ok).toBe(true)
      ask(leadB, 'override task')
      await until(() => harness.adapter.requests.length === 4, 'lead B override request', 30_000)
      expect(harness.adapter.requests[3]!.model).toBe('mock-lead-3')

      // Reset drops the override and returns to the current deployment default.
      const reset = await harness.service.runControlCommand(leadB, { action: 'route-reset', args: ['lead'] }, 'cmd-reset-lead')
      expect(reset.ok).toBe(true)
      ask(leadB, 'after reset task')
      await until(() => harness.adapter.requests.length === 5, 'lead B reset request', 30_000)
      expect(harness.adapter.requests[4]!.model).toBe('mock-lead-2')
    } finally {
      await harness.dispose()
    }
  })

  it('applies the Sidekick deployment default to a new activation', async () => {
    const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'do the sidekick task' })"
    const harness = await mountFusionHarness({
      script: [
        textResponse('lead before delegation'),
        runCode(DELEGATE, 'call-delegate'),
        textResponse('sidekick finished'),
        textResponse('lead finished'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick-configured' } },
    })
    try {
      const lead = await harness.createLead('lead-defaults-sidekick')
      ask(lead, 'prepare')
      await until(() => harness.adapter.requests.length === 1, 'lead preparation request', 30_000)
      const setDefault = await harness.service.runControlCommand(lead, { action: 'default-route', args: ['sidekick', 'mock', 'mock-sidekick-default'] }, 'cmd-default-sidekick')
      expect(setDefault.ok).toBe(true)
      ask(lead, 'delegate now')
      await until(() => harness.adapter.requests.some(request => String(request.model).startsWith('mock-sidekick')), 'sidekick request', 30_000)
      const sidekickRequest = harness.adapter.requests.find(request => String(request.model).startsWith('mock-sidekick'))!
      expect(sidekickRequest.model).toBe('mock-sidekick-default')
    } finally {
      await harness.dispose()
    }
  })
})
