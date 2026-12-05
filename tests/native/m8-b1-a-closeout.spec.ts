/**
 * M8-B1-A-Closeout initialization correctness and persistence recovery.
 *
 * These tests are written against the real native harness. The first Oracle
 * intentionally pins the approved initialization contract before the production
 * fix: a pre-existing Native Lead Selection is also the legal Sidekick
 * inheritance input when no explicit Sidekick default exists.
 *
 * @module tests/native/m8-b1-a-closeout
 */

import { cp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { ask, mountFusionHarness, until, type FusionHarness } from './support/fusion-harness.ts'
import { MockAdapter, textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ModelRoute } from '../../packages/contracts/src/index.ts'
import { FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import type { LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'


/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'B1-A closeout fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'prove the frozen route' })"
const COMPLETE = "return await tools.collab_handoff({ kind: 'complete', message: 'frozen route proved' })"

/** Private initialization seams used only for deterministic fault injection. */
type InitializationFaultProbe = {
  applyRouteToAgent(agent: Agent, route: ModelRoute): ModelRoute | undefined
  configuredRouteOf(agent: Agent): ModelRoute | undefined
  executionDenial(agent: Agent): string | undefined
}

/** Scripted adapter that injects one native selection while Fusion resolves its deployment default. */
class CloseoutRacingMockAdapter extends MockAdapter {
  constructor(script: readonly ScriptStep[], provider: string, private readonly race: (model: string) => void) {
    super(script, provider)
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    this.race(model)
    return super.resolveModel(provider, model)
  }
}

/** Count durable native Lead selection events. */
function selectionEvents(agent: { session: { ownEvents(): readonly { type: string; data: unknown }[] } }): readonly unknown[] {
  return agent.session.ownEvents().filter(event => event.type === 'model/selection').map(event => event.data)
}

/** Read one audit detail object. */
function detailOf(event: { detail: unknown }): Record<string, unknown> {
  return typeof event.detail === 'object' && event.detail !== null ? event.detail as Record<string, unknown> : {}
}

describe('M8-B1-A-Closeout initialization correctness (E2)', () => {
  it('inherits a pre-existing complete native Lead selection when no explicit Sidekick default exists', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
    })
    try {
      let creationError: unknown
      const lead = await harness.createLeadWithSelection('lead-closeout-r01', {
        provider: 'mock',
        model: 'mock-lead-user',
        reasoningEffort: 'high',
      }).catch(error => {
        creationError = error
        return undefined
      })

      // The agent/created boundary may report an initialization exception as a
      // Host diagnostic rather than rejecting the native create call. Capture
      // both shapes before asserting the business Oracle.
      await until(
        () => harness.service.snapshot('lead-closeout-r01') !== null
          || creationError !== undefined
          || harness.service.diagnostics.join(' ').includes('cannot start without a Lead model selection'),
        'the initialization outcome',
        30_000,
      ).catch(() => undefined)

      if (harness.service.diagnostics.join(' ').includes('cannot start without a Lead model selection')) {
        // Preserve the complete pre-fix state in the failing Oracle rather than
        // relying only on whether the native create call rejected.
        console.error('BA-R01 pre-fix state ' + JSON.stringify({
          creationError: creationError === undefined ? null : String(creationError),
          snapshot: harness.service.snapshot('lead-closeout-r01'),
          leadBinding: harness.service.coordinator?.bindingOf('lead-closeout-r01') ?? null,
          sidekickOverride: harness.service.coordinator?.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r01'), 'sidekick') ?? null,
          nativeCurrent: lead?.model.current() ?? null,
          nativeSelectionEvents: lead === undefined ? null : selectionEvents(lead),
          projection: harness.service.projectionOf('lead-closeout-r01'),
          diagnostics: harness.service.diagnostics,
        }))
      }
      expect(creationError).toBeUndefined()
      expect(lead).toBeDefined()
      expect(harness.service.diagnostics.join(' ')).not.toContain('cannot start without a Lead model selection')
      expect(harness.service.snapshot('lead-closeout-r01')).not.toBeNull()
      expect(selectionEvents(lead!)).toHaveLength(1)
      expect(lead!.model.current()).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-user',
        reasoningEffort: 'high',
      })
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r01'), 'sidekick')).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-user',
        reasoningEffort: 'high',
      })
      const audit = harness.service.snapshot('lead-closeout-r01')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'pre-existing-native-selection')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('freezes Sidekick inheritance from the native selection that wins the initialization race', async () => {
    let created: Session | undefined
    let raced = false
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      adapter: (script, provider) => new CloseoutRacingMockAdapter(script, provider, model => {
        if (raced || model !== 'mock-lead-default' || created === undefined) return
        raced = true
        created.append('model/selection', { provider: 'mock', model: 'mock-lead-race-user', reasoningEffort: 'high' })
      }),
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      harness.ctx.on('session/created', session => {
        if (String(session.id) === 'lead-closeout-r02-race') created = session
      })
      const lead = await harness.createLead('lead-closeout-r02-race')
      expect(raced).toBe(true)
      expect(selectionEvents(lead)).toHaveLength(1)
      expect(lead.model.current()).toMatchObject({ model: 'mock-lead-race-user', reasoningEffort: 'high' })
      const sidekick = harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r02-race'), 'sidekick')
      if (sidekick?.model !== 'mock-lead-race-user') {
        console.error('BA-R02 pre-fix state ' + JSON.stringify({ sidekick, nativeCurrent: lead.model.current(), selectionEvents: selectionEvents(lead) }))
      }
      expect(sidekick).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-race-user',
        reasoningEffort: 'high',
      })
    } finally {
      await harness.dispose()
    }
  })

  it('does not materialize an interrupted initialization as if it were a legacy Session', async () => {
    const sidekickDefault: { provider: string; model: string } = { provider: 'mock', model: 'mock-sidekick-explicit' }
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: sidekickDefault,
      },
    })
    const coordinator = harness.service.coordinator!
    const originalUpsert = FusionTransaction.prototype.upsertRouteOverride
    try {
      let failSidekickCommit = true
      FusionTransaction.prototype.upsertRouteOverride = function(record) {
        if (failSidekickCommit && record.role === 'sidekick' && String(record.leadSessionId) === 'lead-closeout-r03-freeze') {
          failSidekickCommit = false
          throw new Error('injected Sidekick freeze failure')
        }
        return originalUpsert.call(this, record)
      } as typeof FusionTransaction.prototype.upsertRouteOverride

      const created = await harness.createLeadHandle('lead-closeout-r03-freeze')
      await until(
        () => harness.service.diagnostics.join(' ').includes('injected Sidekick freeze failure'),
        'the injected initialization failure',
        30_000,
      )
      // The failure happens inside the completion transaction after the durable
      // intent was committed. Rollback removes the partial route rows, while the
      // explicit intent remains the fact that distinguishes this interrupted new
      // Session from a truly legacy one.
      const interrupted = coordinator.snapshot(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze'))
      expect(interrupted.collaboration).not.toBeNull()
      expect(interrupted.audit.some(event => event.eventType === 'route.initialization-intent')).toBe(true)
      expect(interrupted.audit.some(event => event.eventType === 'route.initialization-completed')).toBe(false)
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze'), 'lead')).toBeUndefined()
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze'), 'sidekick')).toBeUndefined()
      expect(() => harness.service.actorOf(created.agent, 'lead')).toThrow(/initialization is incomplete/)
      expect((harness.service as unknown as InitializationFaultProbe).executionDenial(created.agent)).toMatch(/initialization is incomplete/)
      await created.dispose()
      // A later default edit must not impersonate the original interrupted
      // intent; recovery completes the persisted explicit Sidekick route.
      sidekickDefault.model = 'mock-sidekick-changed-after-interruption'

      const resumed = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-closeout-r03-freeze' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      await until(
        () => coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze'), 'sidekick') !== undefined,
        'the recovered Sidekick route row',
        30_000,
      )
      const recovered = coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze'), 'sidekick')
      if (recovered?.model !== 'mock-sidekick-explicit') {
        console.error('BA-R03 pre-fix state ' + JSON.stringify({
          recovered,
          nativeCurrent: resumed.agent.model.current(),
          diagnostics: harness.service.diagnostics,
        }))
      }
      expect(recovered).toMatchObject({ provider: 'mock', model: 'mock-sidekick-explicit' })
      expect(selectionEvents(resumed.agent)).toHaveLength(1)
      expect(resumed.agent.model.current()).toMatchObject({ model: 'mock-lead-default' })
      expect(coordinator.snapshot(brandAs<'LeadSessionId'>('lead-closeout-r03-freeze')).audit.some(event => event.eventType === 'route.initialization-completed')).toBe(true)
    } finally {
      FusionTransaction.prototype.upsertRouteOverride = originalUpsert
      await harness.dispose()
    }
  })


  it('runs a real scripted Sidekick request on the native Lead route inherited at freeze time', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-closeout-delegate'),
        runCode(COMPLETE, 'call-closeout-complete'),
        textResponse('lead received the completion'),
      ],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const lead = await harness.createLeadWithSelection('lead-closeout-sidekick-request', {
        provider: 'mock',
        model: 'mock-lead-user',
        reasoningEffort: 'high',
      })
      ask(lead, 'delegate the proof')
      await until(() => harness.adapter.requests.length >= 3, 'the lead, Sidekick and completion-delivery requests', 30_000)
      const sidekickRequest = harness.adapter.requests[1]!
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-user')
      expect(sidekickRequest.model).toBe('mock-lead-user')
      expect(sidekickRequest.reasoningEffort).toBe('high')
      expect(sidekickRequest.sessionId).not.toBe('lead-closeout-sidekick-request')
      await until(() => harness.service.snapshot('lead-closeout-sidekick-request')?.activations[0]?.state === 'delivered', 'the Sidekick completion delivery', 30_000)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a completed initialization frozen when a post-commit observation failure interrupts binding', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-explicit' },
      },
    })
    const coordinator = harness.service.coordinator!
    const originalObserve = coordinator.observeLeadSession.bind(coordinator)
    try {
      let failObservation = true
      coordinator.observeLeadSession = ((observation) => {
        if (failObservation && String(observation.sessionId) === 'lead-closeout-r03-observe') {
          failObservation = false
          throw new Error('injected post-commit observation failure')
        }
        return originalObserve(observation)
      }) as typeof coordinator.observeLeadSession

      const created = await harness.createLeadHandle('lead-closeout-r03-observe')
      await until(
        () => harness.service.diagnostics.join(' ').includes('injected post-commit observation failure'),
        'the injected post-commit observation failure',
        30_000,
      )
      const committed = coordinator.snapshot(brandAs<'LeadSessionId'>('lead-closeout-r03-observe'))
      expect(committed.audit.some(event => event.eventType === 'route.initialization-completed')).toBe(true)
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-observe'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-explicit' })
      await created.dispose()

      const resumed = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-closeout-r03-observe' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      await until(() => coordinator.bindingOf('lead-closeout-r03-observe') !== undefined, 'the rebound Lead', 30_000)
      expect(selectionEvents(resumed.agent)).toHaveLength(1)
      expect(resumed.agent.model.current()).toMatchObject({ model: 'mock-lead-default' })
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-observe'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-explicit' })
    } finally {
      coordinator.observeLeadSession = originalObserve
      await harness.dispose()
    }
  })



  it('recovers the pre-native-write interruption window from the persisted intent rather than changed defaults', async () => {
    const originalDefaults = {
      lead: { provider: 'mock', model: 'mock-lead-before-write', reasoningEffort: 'medium' },
      sidekick: { provider: 'mock', model: 'mock-sidekick-original', reasoningEffort: 'low' },
    }
    const first = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults: originalDefaults,
    })
    const firstWorkspace = first.workspaceRoot
    const databasePath = first.databasePath
    const internals = first.service as unknown as InitializationFaultProbe
    const originalApply = internals.applyRouteToAgent
    let second: FusionHarness | undefined
    let firstDisposed = false
    try {
      internals.applyRouteToAgent = function(agent, route) {
        if (String(agent.session.id) === 'lead-closeout-r03-before-write') throw new Error('injected pre-native-write interruption')
        return originalApply.call(this, agent, route)
      }
      const created = await first.createLeadHandle('lead-closeout-r03-before-write')
      await until(() => first.service.diagnostics.join(' ').includes('injected pre-native-write interruption'), 'the pre-native-write interruption', 30_000)
      const leadId = brandAs<'LeadSessionId'>('lead-closeout-r03-before-write')
      expect(first.service.coordinator!.snapshot(leadId).audit.some(event => event.eventType === 'route.initialization-intent')).toBe(true)
      expect(first.service.coordinator!.snapshot(leadId).audit.some(event => event.eventType === 'route.initialization-completed')).toBe(false)
      expect(created.agent.session.ownEvents().some(event => event.type === 'model/selection')).toBe(false)
      // A real interrupted Session can already carry user input even though no
      // model selection was ever written. That event makes the native JSONL
      // Session resumable without turning the input into initialization input.
      created.agent.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: 'durable user input before the interruption' }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
      await first.ctx.fiber.dispose()
      firstDisposed = true

      second = await mountFusionHarness({
        script: [textResponse('unused')],
        sidekickPreset: null,
        defaults: {
          lead: { provider: 'mock', model: 'mock-lead-changed-after-interruption', reasoningEffort: 'high' },
          sidekick: { provider: 'mock', model: 'mock-sidekick-changed-after-interruption', reasoningEffort: 'high' },
        },
        databasePath,
      })
      await cp(join(firstWorkspace, 'sessions'), join(second.workspaceRoot, 'sessions'), { recursive: true })
      const resumed = await second.ctx.agents.resume({
        resumeSessionId: 'lead-closeout-r03-before-write' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      await until(() => second!.service.coordinator!.routeOverrideOf(leadId, 'sidekick') !== undefined, 'the recovered pre-write Sidekick route', 30_000)
      expect(second.service.coordinator!.routeOverrideOf(leadId, 'sidekick')).toMatchObject({
        provider: 'mock',
        model: 'mock-sidekick-original',
        reasoningEffort: 'low',
      })
      expect(second.service.coordinator!.routeOverrideOf(leadId, 'lead')).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-before-write',
        reasoningEffort: 'medium',
      })
      expect(resumed.agent.model.current()).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-before-write',
        reasoningEffort: 'medium',
      })
      expect(selectionEvents(resumed.agent)).toHaveLength(1)
      const audit = second.service.coordinator!.snapshot(leadId).audit
      expect(audit.filter(event => event.eventType === 'route.initialization-intent')).toHaveLength(1)
      expect(audit.filter(event => event.eventType === 'route.initialization-completed')).toHaveLength(1)
    } finally {
      internals.applyRouteToAgent = originalApply
      if (second !== undefined) await second.dispose()
      if (!firstDisposed) await first.dispose()
      await rm(firstWorkspace, { recursive: true, force: true })
    }
  })

  it('keeps a true legacy Session distinct from pending initialization when recovery audit events are absent', async () => {
    const defaults = {
      lead: { provider: 'mock', model: 'mock-lead-legacy-original', reasoningEffort: 'medium' },
      sidekick: { provider: 'mock', model: 'mock-sidekick-legacy-original', reasoningEffort: 'low' },
    }
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults,
    })
    try {
      const created = await harness.createLeadHandle('lead-closeout-true-legacy')
      const leadId = brandAs<'LeadSessionId'>('lead-closeout-true-legacy')
      await until(() => harness.service.coordinator!.routeOverrideOf(leadId, 'sidekick') !== undefined, 'the initial legacy candidate freeze', 30_000)
      await created.dispose()

      const db = new DatabaseSync(harness.databasePath)
      try {
        db.prepare("DELETE FROM audit_events WHERE lead_session_id = ? AND event_type IN ('route.initialization-intent', 'route.initialization-completed')").run('lead-closeout-true-legacy')
      } finally {
        db.close()
      }
      defaults.lead.model = 'mock-lead-changed-after-legacy'
      defaults.sidekick.model = 'mock-sidekick-changed-after-legacy'

      const resumed = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-closeout-true-legacy' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      await until(() => harness.service.coordinator!.bindingOf('lead-closeout-true-legacy') !== undefined, 'the rebound true legacy Lead', 30_000)
      expect(harness.service.coordinator!.routeOverrideOf(leadId, 'sidekick')).toMatchObject({
        provider: 'mock',
        model: 'mock-sidekick-legacy-original',
        reasoningEffort: 'low',
      })
      expect(harness.service.coordinator!.routeOverrideOf(leadId, 'lead')).toMatchObject({
        provider: 'mock',
        model: 'mock-lead-legacy-original',
        reasoningEffort: 'medium',
      })
      expect(resumed.agent.model.current()).toMatchObject({ model: 'mock-lead-legacy-original' })
      expect(selectionEvents(resumed.agent)).toHaveLength(1)
      const audit = harness.service.coordinator!.snapshot(leadId).audit
      expect(audit.some(event => event.eventType === 'route.initialization-intent' || event.eventType === 'route.initialization-completed')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })


  it('stays explicitly unconfigured and fail-closed when neither Sidekick nor an effective Lead route exists', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
    })
    const internals = harness.service as unknown as InitializationFaultProbe
    const originalConfigured = internals.configuredRouteOf
    try {
      internals.configuredRouteOf = agent => String(agent.session.id) === 'lead-closeout-r03-unconfigured' ? undefined : originalConfigured.call(this, agent)
      const created = await harness.createLeadHandle('lead-closeout-r03-unconfigured')
      await until(() => harness.service.diagnostics.join(' ').includes('cannot start without a Lead model selection'), 'the missing-route initialization refusal', 30_000)
      const snapshot = harness.service.coordinator!.snapshot(brandAs<'LeadSessionId'>('lead-closeout-r03-unconfigured'))
      expect(snapshot.audit.some(event => event.eventType === 'route.initialization-intent')).toBe(true)
      expect(snapshot.audit.some(event => event.eventType === 'route.initialization-completed')).toBe(false)
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-closeout-r03-unconfigured'), 'sidekick')).toBeUndefined()
      expect(internals.executionDenial(created.agent)).toMatch(/initialization is incomplete/)
    } finally {
      internals.configuredRouteOf = originalConfigured
      await harness.dispose()
    }
  })


  it('commits an explicit Sidekick even when the effective Lead route is unknown', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults: { sidekick: { provider: 'mock', model: 'mock-sidekick-explicit' } },
    })
    const internals = harness.service as unknown as InitializationFaultProbe
    const originalConfigured = internals.configuredRouteOf
    try {
      internals.configuredRouteOf = agent => String(agent.session.id) === 'lead-closeout-unknown-lead' ? undefined : originalConfigured.call(this, agent)
      await harness.createLead('lead-closeout-unknown-lead')
      const leadId = brandAs<'LeadSessionId'>('lead-closeout-unknown-lead')
      expect(harness.service.coordinator!.routeOverrideOf(leadId, 'lead')).toBeUndefined()
      expect(harness.service.coordinator!.routeOverrideOf(leadId, 'sidekick')).toMatchObject({ provider: 'mock', model: 'mock-sidekick-explicit' })
      expect(harness.service.coordinator!.snapshot(leadId).audit.some(event => event.eventType === 'route.initialization-completed')).toBe(true)
    } finally {
      internals.configuredRouteOf = originalConfigured
      await harness.dispose()
    }
  })

  it('refuses recovery of a malformed initialization intent instead of guessing it', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    const internals = harness.service as unknown as InitializationFaultProbe
    const originalConfigured = internals.configuredRouteOf
    try {
      internals.configuredRouteOf = agent => String(agent.session.id) === 'lead-closeout-malformed-intent' ? undefined : originalConfigured.call(this, agent)
      const created = await harness.createLeadHandle('lead-closeout-malformed-intent')
      await until(() => harness.service.diagnostics.join(' ').includes('cannot start without a Lead model selection'), 'the initial pending initialization', 30_000)
      await created.dispose()
      internals.configuredRouteOf = originalConfigured

      const db = new DatabaseSync(harness.databasePath)
      try {
        db.prepare("UPDATE audit_events SET payload_json = ? WHERE lead_session_id = ? AND event_type = 'route.initialization-intent'")
          .run(JSON.stringify({ sidekickMode: 'unexpected-mode' }), 'lead-closeout-malformed-intent')
      } finally {
        db.close()
      }
      await harness.ctx.agents.resume({
        resumeSessionId: 'lead-closeout-malformed-intent' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      await until(() => harness.service.diagnostics.join(' ').includes('initialization intent is incomplete or malformed'), 'the malformed-intent refusal', 30_000)
      const leadId = brandAs<'LeadSessionId'>('lead-closeout-malformed-intent')
      expect(harness.service.coordinator!.routeOverrideOf(leadId, 'sidekick')).toBeUndefined()
      expect(harness.service.coordinator!.snapshot(leadId).audit.some(event => event.eventType === 'route.initialization-completed')).toBe(false)
    } finally {
      internals.configuredRouteOf = originalConfigured
      await harness.dispose()
    }
  })

})
