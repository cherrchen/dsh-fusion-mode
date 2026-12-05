/**
 * M7-IRF Session model configuration (E2).
 *
 * The deployment defaults live in the native plugin configuration and are
 * used once to initialize a genuinely new Fusion Lead Session when no native
 * selection exists: the next Lead request uses them, a new Sidekick inherits the
 * frozen Sidekick configuration, and a later default change never reaches the
 * Session. ADR-0037 then makes the native Session selection the only Lead
 * authority, so the retired Fusion Lead route/reset commands must refuse before
 * any write. The assertions read the real assembled requests the native loop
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

  it('follows a native Lead selection and refuses retired Fusion Lead route/reset writes', async () => {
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

      // The native Composer/`/model`/owner-RPC seam writes the same durable
      // Session selection; the test uses the public Agent contract directly.
      lead.model.select({ provider: 'mock', model: 'mock-lead-session' })
      ask(lead, 'second')
      await until(() => harness.adapter.requests.length === 2, 'lead second request', 30_000)
      expect(harness.adapter.requests[1]!.model).toBe('mock-lead-session')
      const selectionWrites = (): number => lead.session.ownEvents().filter(event => event.type === 'model/selection').length
      expect(selectionWrites()).toBe(2) // Fusion initialization plus the explicit native selection.

      // Both retired writers refuse before any durable write and therefore must
      // leave the native Session selection exactly as it was.
      const changed = await harness.service.runControlCommand(lead, { action: 'route', args: ['lead', 'mock', 'mock-lead-default'] }, 'cmd-route-lead')
      expect(changed.ok).toBe(false)
      expect(changed.text).toContain('retired')
      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: ['lead'] }, 'cmd-reset-lead')
      expect(reset.ok).toBe(false)
      expect(reset.text).toContain('retired')
      const invalidRoute = await harness.service.runControlCommand(lead, { action: 'route', args: ['both', 'mock', 'mock-lead-default'] }, 'cmd-route-invalid')
      expect(invalidRoute.ok).toBe(false)
      expect(invalidRoute.text).toContain('usage: /fusion route sidekick')
      const invalidEffort = await harness.service.runControlCommand(lead, { action: 'route', args: ['sidekick', 'mock', 'mock-sidekick', 'ultra'] }, 'cmd-route-invalid-effort')
      expect(invalidEffort.ok).toBe(false)
      expect(invalidEffort.text).toContain('reasoning effort')
      const invalidReset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: ['both'] }, 'cmd-reset-invalid')
      expect(invalidReset.ok).toBe(false)
      expect(invalidReset.text).toContain('usage: /fusion route-reset [sidekick]')
      expect(selectionWrites()).toBe(2)
      expect(lead.model.current()).toMatchObject({ model: 'mock-lead-session' })

      ask(lead, 'third')
      await until(() => harness.adapter.requests.length === 3, 'lead third request', 30_000)
      expect(harness.adapter.requests[2]!.model).toBe('mock-lead-session')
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

  it('uses a changed deployment default only for a genuinely new Session', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('before answer'), textResponse('after answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-before' } },
    })
    try {
      const before = await harness.createLead('lead-default-before')
      expect(before.model.current()).toMatchObject({ model: 'mock-lead-before' })
      const defaultsConfig = (harness.service as never as { defaultsConfig: { lead: { model: string } } }).defaultsConfig
      defaultsConfig.lead.model = 'mock-lead-after'
      ask(before, 'existing session task')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'lead-default-before'), 'the existing Session request', 30_000)
      expect(harness.adapter.requests.find(request => String(request.sessionId) === 'lead-default-before')!.model).toBe('mock-lead-before')

      const after = await harness.createLead('lead-default-after')
      expect(after.model.current()).toMatchObject({ model: 'mock-lead-after' })
      ask(after, 'new session task')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'lead-default-after'), 'the new Session request', 30_000)
      expect(harness.adapter.requests.find(request => String(request.sessionId) === 'lead-default-after')!.model).toBe('mock-lead-after')
    } finally {
      await harness.dispose()
    }
  })
})
