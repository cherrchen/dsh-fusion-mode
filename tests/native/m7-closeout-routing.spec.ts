/**
 * M7 Final Closeout FC-01/FC-02: Session routing takes effect and an
 * unavailable configuration fails explicitly (E2).
 *
 * FC-01 — `/fusion route-reset` uses the same live-Agent contract as an explicit
 * Session route: every role whose Agent is resident observes the copied
 * deployment configuration from its next legal model request. The in-flight
 * model request, an executing tool and a held approval are never interrupted,
 * and a Reset creates no Activation, Handoff or model request.
 *
 * FC-02 — a configured deployment default that cannot be resolved is frozen
 * exactly as configured. It is never replaced by the native selection or by
 * another model: the next request fails before any provider I/O with the real
 * reason, and the user can correct the Session from the model menu or the
 * plugin settings. Only a role the deployment never configured keeps the legal
 * native resolution.
 *
 * @module tests/native/m7-closeout-routing
 */

import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, holdingProbeTool, mountFusionHarness, until } from './support/fusion-harness.ts'
import { MockAdapter, textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'closeout routing fixture' })
}

/** Build one delegation program. */
function delegate(message: string): string {
  return 'return await tools.collab_handoff({ kind: \'delegate\', strategy: \'fresh\', message: ' + JSON.stringify(message) + ' })'
}

/** Build one complete-handoff program. */
const COMPLETE = "return await tools.collab_handoff({ kind: 'complete', message: 'closeout batch finished' })"

/** Scripted provider that refuses a mutable set of model ids, like a removed model. */
class RestrictedMockAdapter extends MockAdapter {
  constructor(
    script: readonly ScriptStep[],
    provider: string,
    private readonly unavailable: Set<string>,
  ) {
    super(script, provider)
  }

  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    if (this.unavailable.has(model)) {
      throw new Error('model "' + model + '" is no longer available on provider "' + provider + '"')
    }
    return super.resolveModel(provider, model)
  }
}

/** A guarded fixture tool that asks the native approval chain before one operation. */
function guardedWriteTool(record: { targets: string[] }): ToolDefinition {
  return defineTool({
    name: 'fixture_closeout_write',
    description: 'Harmless fixture that asks the native permission chain before writing one synthetic path.',
    parameters: {
      path: { type: 'string', required: true },
      content: { type: 'string', required: true },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('fixture_closeout_write requires an agent')
      const { approveEscalation } = await import('@deepseek-ai/dsh-sandbox')
      const granted = await approveEscalation(
        {
          requestedMode: 'danger-full-access',
          justification: 'closeout routing fixture approval',
          effectiveMode: 'workspace-write',
          subject: 'closeout fixture write',
        },
        {
          approver: agent.ctx.get('approval'),
          agent,
          callId: String(exec.callId),
          toolName: exec.name,
          signal: exec.signal,
        },
      )
      record.targets.push(args.path)
      return 'granted:' + String(granted) + ':' + args.path
    },
  })
}

/** Model id of every assembled request recorded for one Session. */
function modelsOf(harness: FusionHarness, sessionId: string): string[] {
  return harness.adapter.requests.filter(request => String(request.sessionId) === sessionId).map(request => String(request.model))
}

/** Messages of every failed native turn of one Session. */
function turnErrors(harness: FusionHarness, sessionId: string): string[] {
  const messages: string[] = []
  for (const event of harness.eventsOf(sessionId)) {
    if (event.type !== 'turn/end') continue
    const data = event.data as { readonly reason?: { readonly kind?: string; readonly error?: { readonly message?: string } } }
    if (data.reason?.kind === 'error' && typeof data.reason.error?.message === 'string') messages.push(data.reason.error.message)
  }
  return messages
}

const DEPLOYMENT_DEFAULTS = {
  lead: { provider: 'mock', model: 'mock-lead-default' },
  sidekick: { provider: 'mock', model: 'mock-sidekick-default', reasoningEffort: 'high' },
}

describe('FC-01 Session route reset applies to the live Agent (E2)', () => {
  it('applies a both-role Reset to the live Sidekick at its next legal request without interrupting the in-flight tool', async () => {
    const holding = holdingProbeTool()
    const harness = await mountFusionHarness({
      script: [
        runCode(delegate('run the closeout routing batch'), 'call-delegate'),
        runCode('return await tools.fixture_hold({})', 'call-hold'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('lead summary'),
      ],
      fixtureTools: [holding.tool],
      sidekickPreset: null,
      defaults: DEPLOYMENT_DEFAULTS,
    })
    try {
      const lead = await harness.createLead('lead-closeout-reset')
      const leadId = 'lead-closeout-reset'
      // The Session froze the deployment defaults when it was created.
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-default' })
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({
        model: 'mock-sidekick-default', reasoningEffort: 'high',
      })
      // Session overrides make the in-flight request distinguishable from the
      // deployment default that the Reset copies back.
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-a'],
      }, 'cmd-closeout-lead-a')).ok).toBe(true)
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-a', 'low'],
      }, 'cmd-closeout-kick-a')).ok).toBe(true)

      ask(lead, 'delegate the closeout batch')
      await holding.started
      const inFlight = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(inFlight).toHaveLength(1)
      expect(inFlight[0]!.model).toBe('mock-sidekick-a')
      expect(inFlight[0]!.reasoningEffort).toBe('low')
      const sidekickSessionId = String(inFlight[0]!.sessionId)
      const leadRequestCount = modelsOf(harness, leadId)
      expect(leadRequestCount).toEqual(['mock-lead-a'])

      const before = harness.service.snapshot(leadId)!
      const beforeRequests = harness.adapter.requests.length
      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: [] }, 'cmd-closeout-reset')
      expect(reset.ok).toBe(true)
      expect(reset.text).toContain('deployment defaults')
      expect(reset.text).toContain('next legal model request')
      // The Reset itself created no model request, Activation or Handoff, and it
      // did not touch the in-flight tool or the Native Session identity.
      expect(harness.adapter.requests.length).toBe(beforeRequests)
      const after = harness.service.snapshot(leadId)!
      expect(after.activations.length).toBe(before.activations.length)
      expect(after.handoffs.length).toBe(before.handoffs.length)
      expect(String(after.activations.at(-1)!.nativeSessionId)).toBe(sidekickSessionId)
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-default' })
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({
        model: 'mock-sidekick-default', reasoningEffort: 'high',
      })

      holding.release()
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length >= 2,
        'the next Sidekick model step', 30_000)
      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      // The next legal model request of the same Sidekick Native Session uses
      // the reset route, without waiting for another batch.
      expect(sidekickRequests[1]!.model).toBe('mock-sidekick-default')
      expect(sidekickRequests[1]!.reasoningEffort).toBe('high')
      expect(String(sidekickRequests[1]!.sessionId)).toBe(sidekickSessionId)

      await until(() => modelsOf(harness, leadId).length >= 2, 'the Lead report request', 30_000)
      expect(modelsOf(harness, leadId).at(-1)).toBe('mock-lead-default')
      expect(harness.service.snapshot(leadId)!.activations.length).toBe(1)
    } finally {
      holding.release()
      await harness.dispose()
    }
  })

  it('keeps a held approval decidable across a Reset and applies the reset route at the next legal request', async () => {
    const record: { targets: string[] } = { targets: [] }
    const program = [
      'const value = await tools.fixture_closeout_write({',
      "  path: 'closeout-target',",
      "  content: 'synthetic content',",
      '})',
      'return value',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [
        runCode(delegate('run the closeout guarded write'), 'call-delegate'),
        runCode(program, 'call-guarded'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('lead summary'),
      ],
      fixtureTools: [guardedWriteTool(record)],
      sidekickPreset: null,
      approvalBridge: 'hold',
      defaults: DEPLOYMENT_DEFAULTS,
    })
    try {
      const lead = await harness.createLead('lead-closeout-approval')
      const leadId = 'lead-closeout-approval'
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-a'],
      }, 'cmd-closeout-kick-a')).ok).toBe(true)
      ask(lead, 'delegate the guarded write')
      await until(() => harness.service.pendingApprovals(leadId).length === 1, 'the held approval', 30_000)
      const approval = harness.service.controlView(leadId)!.approvals[0]!
      expect(approval.decidable).toBe(true)
      const sidekickRequestsBefore = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(sidekickRequestsBefore).toHaveLength(1)
      expect(sidekickRequestsBefore[0]!.model).toBe('mock-sidekick-a')

      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: [] }, 'cmd-closeout-reset')
      expect(reset.ok).toBe(true)
      // The held approval is neither decided nor cancelled nor rebuilt by the
      // Reset: it is still the exact decidable occurrence the user observed.
      const stillHeld = harness.service.controlView(leadId)!.approvals
      expect(stillHeld).toHaveLength(1)
      expect(stillHeld[0]!.approvalId).toBe(approval.approvalId)
      expect(stillHeld[0]!.observationToken).toBe(approval.observationToken)
      expect(stillHeld[0]!.decidable).toBe(true)
      expect(harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))).toHaveLength(1)

      expect(harness.service.decideApproval(leadId, approval.approvalId, approval.observationToken!, 'allow-once')).toBe(true)
      await until(() => record.targets.length === 1, 'the allowed operation ran once', 30_000)
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length >= 2,
        'the next Sidekick model step after the approval', 30_000)
      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(sidekickRequests[1]!.model).toBe('mock-sidekick-default')
      expect(sidekickRequests[1]!.reasoningEffort).toBe('high')
      expect(String(sidekickRequests[1]!.sessionId)).toBe(String(sidekickRequests[0]!.sessionId))
      // The Reset created no second Activation for the same batch.
      expect(harness.service.snapshot(leadId)!.activations.length).toBe(1)
      await until(() => lead.status === 'idle', 'the Lead settles', 30_000)
    } finally {
      await harness.dispose()
    }
  })

  it('resets one role without touching the other role or another Lead Session', async () => {
    const holding = holdingProbeTool()
    const harness = await mountFusionHarness({
      script: [
        runCode(delegate('run the isolation batch'), 'call-delegate'),
        runCode('return await tools.fixture_hold({})', 'call-hold'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('first lead summary'),
        textResponse('second lead summary'),
      ],
      fixtureTools: [holding.tool],
      sidekickPreset: null,
      defaults: DEPLOYMENT_DEFAULTS,
    })
    try {
      const lead = await harness.createLead('lead-closeout-isolation')
      const leadId = 'lead-closeout-isolation'
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-a'],
      }, 'cmd-iso-lead-a')).ok).toBe(true)
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-a'],
      }, 'cmd-iso-kick-a')).ok).toBe(true)
      ask(lead, 'delegate the isolation batch')
      await holding.started

      // A second Lead Session freezes the deployment defaults and then takes its
      // own Session override; the first Reset must never reach it.
      const other = await harness.createLead('lead-closeout-other')
      const otherId = 'lead-closeout-other'
      expect((await harness.service.runControlCommand(other, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-b'],
      }, 'cmd-iso-lead-b')).ok).toBe(true)

      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: ['sidekick'] }, 'cmd-iso-reset-kick')
      expect(reset.ok).toBe(true)
      // Only the requested role changed.
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-a' })
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-default' })
      expect(harness.service.projectionOf(otherId)!.routing.lead).toMatchObject({ model: 'mock-lead-b' })

      holding.release()
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length >= 2,
        'the reset Sidekick step', 30_000)
      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick'))
      expect(sidekickRequests[1]!.model).toBe('mock-sidekick-default')
      await until(() => modelsOf(harness, leadId).length >= 2, 'the first Lead report', 30_000)
      // The Lead role was not reset: its next request keeps the Session override.
      expect(modelsOf(harness, leadId)).toEqual(['mock-lead-a', 'mock-lead-a'])

      ask(other, 'second lead task')
      await until(() => modelsOf(harness, otherId).length >= 1, 'the second Lead request', 30_000)
      expect(modelsOf(harness, otherId)).toEqual(['mock-lead-b'])
    } finally {
      holding.release()
      await harness.dispose()
    }
  })

  it('refuses a Reset whose deployment default is unavailable and changes nothing', async () => {
    const unavailable = new Set(['mock-sidekick-gone'])
    const harness = await mountFusionHarness({
      script: [runCode(delegate('run the corrected batch'), 'call-delegate'), runCode(COMPLETE, 'call-complete'), textResponse('done')],
      sidekickPreset: null,
      adapter: (script, provider) => new RestrictedMockAdapter(script, provider, unavailable),
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-gone' },
      },
    })
    try {
      const lead = await harness.createLead('lead-closeout-reset-failure')
      const leadId = 'lead-closeout-reset-failure'
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-gone' })
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-a'],
      }, 'cmd-resetfail-lead-a')).ok).toBe(true)
      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['sidekick', 'mock', 'mock-sidekick-a'],
      }, 'cmd-resetfail-kick-a')).ok).toBe(true)

      const before = harness.service.snapshot(leadId)!
      const beforeRequests = harness.adapter.requests.length
      const reset = await harness.service.runControlCommand(lead, { action: 'route-reset', args: [] }, 'cmd-resetfail-reset')
      expect(reset.ok).toBe(false)
      expect(reset.text).toContain('deployment Sidekick default is unavailable')
      // Nothing was frozen or applied: both Session overrides stay authoritative.
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-a' })
      expect(harness.service.projectionOf(leadId)!.routing.sidekick).toMatchObject({ model: 'mock-sidekick-a' })
      expect(harness.adapter.requests.length).toBe(beforeRequests)
      expect(harness.service.snapshot(leadId)!.activations.length).toBe(before.activations.length)

      // The user's explicit Session configuration still runs normally.
      ask(lead, 'delegate the corrected batch')
      await until(() => harness.adapter.requests.filter(request => String(request.model).startsWith('mock-sidekick')).length === 1,
        'the corrected Sidekick request', 30_000)
      expect(harness.adapter.requests.find(request => String(request.model).startsWith('mock-sidekick'))!.model).toBe('mock-sidekick-a')
    } finally {
      await harness.dispose()
    }
  })
})

describe('FC-02 unavailable configured defaults fail explicitly (E2)', () => {
  it('uses the legal native resolution when the deployment configures no default', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('native default answer')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-closeout-native-default')
      ask(lead, 'hello')
      await until(() => modelsOf(harness, 'lead-closeout-native-default').length === 1, 'the first request', 30_000)
      expect(modelsOf(harness, 'lead-closeout-native-default')).toEqual(['mock-lead'])
      expect(harness.service.projectionOf('lead-closeout-native-default')!.routing.lead).toMatchObject({ model: 'mock-lead' })
    } finally {
      await harness.dispose()
    }
  })

  it('keeps an unavailable configured provider as the Session configuration and never substitutes another model', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('corrected answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'ghost-provider', model: 'ghost-model' } },
    })
    try {
      const lead = await harness.createLead('lead-closeout-ghost')
      const leadId = 'lead-closeout-ghost'
      // The configured default is frozen as written, never replaced by the
      // native selection the Agent was created with.
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ provider: 'ghost-provider', model: 'ghost-model' })
      expect(String(harness.service.snapshot(leadId)!.bindings.find(entry => entry.role === 'lead')!.route.model)).toBe('ghost-model')
      expect(harness.service.diagnostics.join(' ')).toContain('configured Lead default is unavailable')

      ask(lead, 'hello')
      await until(() => turnErrors(harness, leadId).length === 1, 'the explicit failure', 30_000)
      // No substitute model request was sent to any provider.
      expect(harness.adapter.requests).toHaveLength(0)
      const failure = turnErrors(harness, leadId)[0]!
      expect(failure).toContain('ghost-provider')
      expect(harness.service.projectionOf(leadId)!.routing.lead).toMatchObject({ provider: 'ghost-provider', model: 'ghost-model' })

      // The user corrects the Session through the model menu command; the same
      // Native Session then runs the legal selection.
      const corrected = await harness.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-good'],
      }, 'cmd-ghost-correct')
      expect(corrected.ok).toBe(true)
      ask(lead, 'again')
      await until(() => modelsOf(harness, leadId).length === 1, 'the corrected request', 30_000)
      expect(modelsOf(harness, leadId)).toEqual(['mock-lead-good'])
      expect(String(harness.adapter.requests[0]!.sessionId)).toBe(leadId)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps an unavailable configured model and an unsupported default effort explicit', async () => {
    const unavailable = new Set(['mock-lead-gone'])
    const removed = await mountFusionHarness({
      script: [textResponse('corrected model answer')],
      sidekickPreset: null,
      adapter: (script, provider) => new RestrictedMockAdapter(script, provider, unavailable),
      defaults: { lead: { provider: 'mock', model: 'mock-lead-gone' } },
    })
    try {
      const lead = await removed.createLead('lead-closeout-model-gone')
      const leadId = 'lead-closeout-model-gone'
      expect(removed.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-gone' })
      ask(lead, 'hello')
      await until(() => turnErrors(removed, leadId).length === 1, 'the removed-model failure', 30_000)
      expect(removed.adapter.requests).toHaveLength(0)
      expect(turnErrors(removed, leadId)[0]).toContain('mock-lead-gone')
      expect((await removed.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-good'],
      }, 'cmd-model-correct')).ok).toBe(true)
      ask(lead, 'again')
      await until(() => modelsOf(removed, leadId).length === 1, 'the corrected model request', 30_000)
      expect(modelsOf(removed, leadId)).toEqual(['mock-lead-good'])
    } finally {
      await removed.dispose()
    }

    const effort = await mountFusionHarness({
      script: [textResponse('corrected effort answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-good', reasoningEffort: 'ultra' } },
    })
    try {
      const lead = await effort.createLead('lead-closeout-effort')
      const leadId = 'lead-closeout-effort'
      // The configured Effort is validated through the native registry; an
      // unsupported one is kept explicit instead of being clamped or replaced.
      expect(effort.service.projectionOf(leadId)!.routing.lead).toMatchObject({ model: 'mock-lead-good', reasoningEffort: 'ultra' })
      expect(effort.service.diagnostics.join(' ')).toContain('configured Lead default is unavailable')
      ask(lead, 'hello')
      await until(() => turnErrors(effort, leadId).length === 1, 'the unsupported-effort failure', 30_000)
      expect(effort.adapter.requests).toHaveLength(0)
      expect(turnErrors(effort, leadId)[0]).toContain('ultra')
      expect((await effort.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-good', 'high'],
      }, 'cmd-effort-correct')).ok).toBe(true)
      ask(lead, 'again')
      await until(() => modelsOf(effort, leadId).length === 1, 'the corrected effort request', 30_000)
      expect(effort.adapter.requests[0]!.reasoningEffort).toBe('high')
    } finally {
      await effort.dispose()
    }
  })

  it('fails an existing Session whose model became unavailable before any request and recovers on correction', async () => {
    const unavailable = new Set<string>()
    const harness = await mountFusionHarness({
      script: [textResponse('first answer'), textResponse('corrected answer')],
      sidekickPreset: null,
      adapter: (script, provider) => new RestrictedMockAdapter(script, provider, unavailable),
      defaults: { lead: { provider: 'mock', model: 'mock-lead-vanishing' } },
    })
    try {
      const lead = await harness.createLead('lead-closeout-existing')
      const leadId = 'lead-closeout-existing'
      ask(lead, 'first')
      await until(() => modelsOf(harness, leadId).length === 1, 'the first request', 30_000)
      await until(() => lead.status === 'idle', 'the first turn settles', 30_000)
      expect(modelsOf(harness, leadId)).toEqual(['mock-lead-vanishing'])

      // The provider removes the model the Session froze at creation.
      unavailable.add('mock-lead-vanishing')
      ask(lead, 'second')
      await until(() => turnErrors(harness, leadId).length === 1, 'the unavailable-model failure', 30_000)
      // The failing turn sent no request at all: the failure is real, not a
      // substitute model request.
      expect(modelsOf(harness, leadId)).toEqual(['mock-lead-vanishing'])
      expect(turnErrors(harness, leadId)[0]).toContain('mock-lead-vanishing')

      expect((await harness.service.runControlCommand(lead, {
        action: 'route', args: ['lead', 'mock', 'mock-lead-good'],
      }, 'cmd-existing-correct')).ok).toBe(true)
      ask(lead, 'third')
      await until(() => modelsOf(harness, leadId).length === 2, 'the corrected request', 30_000)
      expect(modelsOf(harness, leadId)).toEqual(['mock-lead-vanishing', 'mock-lead-good'])
      expect(String(harness.adapter.requests[1]!.sessionId)).toBe(leadId)
    } finally {
      await harness.dispose()
    }
  })
})
