/**
 * M8-B1-A Native Lead authority and persistence under the real native harness.
 *
 * The behavior oracle is the assembled provider request plus the durable native
 * `model/selection` log. SQLite `route_overrides.lead` rows are seeded only as
 * legacy evidence; after ADR-0037 they must never become a writer or a fallback
 * authority again.
 *
 * @module tests/native/m8-b1-lead-authority
 */

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { ask, mountFusionHarness, until } from './support/fusion-harness.ts'
import { MockAdapter, textResponse, type ScriptStep } from './support/mock-adapter.ts'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'


/** Scripted adapter that injects one native selection while Fusion resolves its deployment default. */
class RacingMockAdapter extends MockAdapter {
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

describe('M8-B1-A Native Lead authority and persistence (E2)', () => {
  it('initializes a genuinely new Fusion Lead once and leaves ordinary Sessions native', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('fusion answer'), textResponse('ordinary answer')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-default' },
      },
    })
    try {
      const lead = await harness.createLead('lead-b1-init')
      expect(selectionEvents(lead)).toEqual([
        expect.objectContaining({ provider: 'mock', model: 'mock-lead-default' }),
      ])
      expect(lead.model.current()).toMatchObject({ provider: 'mock', model: 'mock-lead-default' })
      const audit = harness.service.snapshot('lead-b1-init')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'fusion-deployment-default-initialization')).toBe(true)

      ask(lead, 'fusion task')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'lead-b1-init'), 'the initialized Lead request', 30_000)
      expect(harness.adapter.requests.find(request => String(request.sessionId) === 'lead-b1-init')!.model).toBe('mock-lead-default')

      const ordinary = await harness.createOrdinary('ordinary-b1-init')
      expect(selectionEvents(ordinary)).toHaveLength(0)
      ask(ordinary, 'ordinary task')
      await until(() => harness.adapter.requests.some(request => String(request.sessionId) === 'ordinary-b1-init'), 'the ordinary request', 30_000)
      expect(harness.adapter.requests.find(request => String(request.sessionId) === 'ordinary-b1-init')!.model).toBe('mock-lead')
    } finally {
      await harness.dispose()
    }
  })

  it('lets a pre-existing native selection win over deployment-default initialization', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('user selection answer')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-default' },
      },
    })
    try {
      const lead = await harness.createLeadWithSelection('lead-b1-preexisting', {
        provider: 'mock', model: 'mock-lead-user', reasoningEffort: 'high',
      })
      // The initialization decision did not append a second selection or reset
      // the user's durable native choice.
      expect(selectionEvents(lead)).toHaveLength(1)
      expect(lead.model.current()).toMatchObject({ model: 'mock-lead-user', reasoningEffort: 'high' })
      expect(harness.service.projectionOf('lead-b1-preexisting')!.routing.lead).toMatchObject({ model: 'mock-lead-user', reasoningEffort: 'high' })
      const audit = harness.service.snapshot('lead-b1-preexisting')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'pre-existing-native-selection')).toBe(true)
      // Sidekick freeze authority remains Fusion-owned and independent.
      expect(harness.service.coordinator!.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-preexisting'), 'sidekick')).toMatchObject({ model: 'mock-sidekick-default' })

      ask(lead, 'use my selection')
      await until(() => harness.adapter.requests.length === 1, 'the user-selected Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-user')
      expect(harness.adapter.requests[0]!.reasoningEffort).toBe('high')
    } finally {
      await harness.dispose()
    }
  })

  it('never reapplies a stale legacy Lead override across rebind and keeps cold state unknown', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('native answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const handle = await harness.createLeadHandle('lead-b1-stale')
      const lead = handle.agent
      lead.model.select({ provider: 'mock', model: 'mock-lead-native', reasoningEffort: 'low' as never })
      const coordinator = harness.service.coordinator!
      // Seed the shape a pre-ADR-0037 database can legally contain: a durable
      // Lead override that disagrees with the newer native Session selection.
      coordinator.freezeSessionRoutes(brandAs<'LeadSessionId'>('lead-b1-stale'), {
        lead: { provider: 'mock', model: 'mock-lead-stale' },
      }, 'configured')
      const staleBefore = coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-stale'), 'lead')!
      expect(staleBefore.model).toBe('mock-lead-stale')
      const writesBefore = selectionEvents(lead).length
      await handle.dispose()

      // No resident Agent means no effective native selection can be proved;
      // the projection is absent rather than the stale SQLite row.
      expect(harness.service.projectionOf('lead-b1-stale')).toBeNull()

      const resumedHandle = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-b1-stale' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      const resumed = resumedHandle.agent
      expect(selectionEvents(resumed)).toHaveLength(writesBefore)
      expect(resumed.model.current()).toMatchObject({ model: 'mock-lead-native', reasoningEffort: 'low' })
      expect(harness.service.projectionOf('lead-b1-stale')!.routing.lead).toMatchObject({ model: 'mock-lead-native', reasoningEffort: 'low' })
      // The legacy row remains historical evidence, byte-for-byte in identity
      // fields, but was not reapplied to the native Session.
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-stale'), 'lead')).toMatchObject({
        provider: staleBefore.provider,
        model: 'mock-lead-stale',
        updatedAt: staleBefore.updatedAt,
      })

      ask(resumed, 'after rebind')
      await until(() => harness.adapter.requests.length === 1, 'the post-rebind request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-native')
      expect(harness.adapter.requests[0]!.reasoningEffort).toBe('low')
    } finally {
      await harness.dispose()
    }
  })

  it('derives Lead projection updates from native selection without touching Sidekick authority', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('pending selection answer')],
      sidekickPreset: null,
      defaults: {
        lead: { provider: 'mock', model: 'mock-lead-default' },
        sidekick: { provider: 'mock', model: 'mock-sidekick-default' },
      },
    })
    try {
      const lead = await harness.createLead('lead-b1-derived')
      const coordinator = harness.service.coordinator!
      const sidekickBefore = coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-derived'), 'sidekick')!
      lead.model.select({ provider: 'mock', model: 'mock-lead-next', reasoningEffort: 'high' as never })
      await until(() => harness.service.projectionOf('lead-b1-derived')?.routing.lead?.model === 'mock-lead-next', 'the derived Lead projection', 30_000)
      expect(harness.service.projectionOf('lead-b1-derived')!.routing.lead).toMatchObject({ model: 'mock-lead-next', reasoningEffort: 'high' })
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-derived'), 'sidekick')).toEqual(sidekickBefore)

      ask(lead, 'use the pending selection')
      await until(() => harness.adapter.requests.length === 1, 'the selected Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-next')
      expect(harness.adapter.requests[0]!.reasoningEffort).toBe('high')
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-derived'), 'sidekick')).toEqual(sidekickBefore)
    } finally {
      await harness.dispose()
    }
  })

  it('does not overwrite a native selection that lands while initialization is resolving', async () => {
    let created: Session | undefined
    let raced = false
    const harness = await mountFusionHarness({
      script: [textResponse('raced native answer')],
      sidekickPreset: null,
      adapter: (script, provider) => new RacingMockAdapter(script, provider, model => {
        // The first asynchronous deployment-default resolution is the realistic
        // initialization race window. Appending the native durable event is the
        // same authority fact an owner RPC/selector ultimately records.
        if (raced || model !== 'mock-lead-default' || created === undefined) return
        raced = true
        created.append('model/selection', { provider: 'mock', model: 'mock-lead-race-user' })
      }),
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      harness.ctx.on('session/created', session => {
        if (String(session.id) === 'lead-b1-race') created = session
      })
      const lead = await harness.createLead('lead-b1-race')
      expect(raced).toBe(true)
      expect(selectionEvents(lead)).toHaveLength(1)
      expect(lead.model.current()).toMatchObject({ model: 'mock-lead-race-user' })
      expect(harness.service.projectionOf('lead-b1-race')!.routing.lead).toMatchObject({ model: 'mock-lead-race-user' })
      const audit = harness.service.snapshot('lead-b1-race')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'pre-existing-native-selection')).toBe(true)

      ask(lead, 'after the race')
      await until(() => harness.adapter.requests.length === 1, 'the raced Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-race-user')
    } finally {
      await harness.dispose()
    }
  })

  it('records native automatic-default provenance without writing a selection when no deployment default exists', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('automatic native answer')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-b1-automatic')
      // There was no Fusion initialization write at all: the native creation
      // fallback remains the only authority fact until the first request.
      expect(selectionEvents(lead)).toHaveLength(0)
      expect(lead.model.current()).toMatchObject({ provider: 'mock', model: 'mock-lead' })
      const audit = harness.service.snapshot('lead-b1-automatic')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'native-automatic-default')).toBe(true)

      ask(lead, 'use the native fallback')
      await until(() => harness.adapter.requests.length === 1, 'the automatic-default Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead')
    } finally {
      await harness.dispose()
    }
  })

  it('degrades an initialization append failure explicitly without retrying over native authority', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('fallback answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const handle = await harness.ctx.agents.create({
        sessionId: 'lead-b1-init-failure' as SessionId,
        meta: { cwd: harness.workspaceRoot, agentPreset: 'fusion' },
        agentOptions: { provider: 'mock', model: 'mock-lead' },
        setup: (_agentCtx, agent) => {
          const original = agent.model.select.bind(agent.model)
          let failed = false
          agent.model.select = selection => {
            if (!failed && selection.model === 'mock-lead-default') {
              failed = true
              throw new Error('injected initialization append failure')
            }
            return original(selection)
          }
        },
      })
      const lead = handle.agent
      await until(() => harness.service.snapshot('lead-b1-init-failure') !== null, 'the degraded Fusion binding', 30_000)
      expect(selectionEvents(lead)).toHaveLength(0)
      expect(lead.model.current()).toMatchObject({ provider: 'mock', model: 'mock-lead' })
      expect(harness.service.diagnostics.join(' ')).toContain('Lead deployment-default initialization failed')
      const audit = harness.service.snapshot('lead-b1-init-failure')!.audit
      expect(audit.some(event => event.eventType === 'route.session-configured'
        && detailOf(event).role === 'lead'
        && detailOf(event).provenance === 'fusion-deployment-default-initialization-failed')).toBe(true)

      // The user/native owner can recover explicitly; Fusion does not retry its
      // failed convenience initialization over that later native selection.
      lead.model.select({ provider: 'mock', model: 'mock-lead-recovered' })
      expect(selectionEvents(lead)).toHaveLength(1)
      ask(lead, 'recover explicitly')
      await until(() => harness.adapter.requests.length === 1, 'the explicitly recovered Lead request', 30_000)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead-recovered')
    } finally {
      await harness.dispose()
    }
  })

  it('treats consistent and missing legacy Lead rows as evidence only across rebind', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('consistent answer'), textResponse('missing row answer')],
      sidekickPreset: null,
      defaults: { lead: { provider: 'mock', model: 'mock-lead-default' } },
    })
    try {
      const consistentHandle = await harness.createLeadHandle('lead-b1-legacy-consistent')
      const missingHandle = await harness.createLeadHandle('lead-b1-legacy-missing')
      const consistent = consistentHandle.agent
      const missing = missingHandle.agent
      consistent.model.select({ provider: 'mock', model: 'mock-lead-consistent' })
      missing.model.select({ provider: 'mock', model: 'mock-lead-missing' })
      const coordinator = harness.service.coordinator!
      // Scenario 1: a legacy row agrees with the native selection. Scenario 4/6:
      // no Lead row exists at all while the Sidekick row remains present.
      coordinator.freezeSessionRoutes(brandAs<'LeadSessionId'>('lead-b1-legacy-consistent'), {
        lead: { provider: 'mock', model: 'mock-lead-consistent' },
      }, 'configured')
      const database = new DatabaseSync(harness.databasePath)
      try {
        database.prepare('DELETE FROM route_overrides WHERE lead_session_id = ? AND role = ?').run('lead-b1-legacy-missing', 'lead')
      } finally {
        database.close()
      }
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-legacy-missing'), 'lead')).toBeUndefined()
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>('lead-b1-legacy-missing'), 'sidekick')).toBeDefined()
      const writes = (agent: typeof consistent): number => selectionEvents(agent).length
      const consistentWrites = writes(consistent)
      const missingWrites = writes(missing)
      await consistentHandle.dispose()
      await missingHandle.dispose()

      const resumedConsistent = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-b1-legacy-consistent' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      const resumedMissing = await harness.ctx.agents.resume({
        resumeSessionId: 'lead-b1-legacy-missing' as SessionId,
        agentOptions: { provider: 'mock', model: 'mock-lead' },
      })
      expect(writes(resumedConsistent.agent)).toBe(consistentWrites)
      expect(writes(resumedMissing.agent)).toBe(missingWrites)
      expect(resumedConsistent.agent.model.current()).toMatchObject({ model: 'mock-lead-consistent' })
      expect(resumedMissing.agent.model.current()).toMatchObject({ model: 'mock-lead-missing' })
      expect(harness.service.projectionOf('lead-b1-legacy-consistent')!.routing.lead).toMatchObject({ model: 'mock-lead-consistent' })
      expect(harness.service.projectionOf('lead-b1-legacy-missing')!.routing.lead).toMatchObject({ model: 'mock-lead-missing' })
    } finally {
      await harness.dispose()
    }
  })
})
