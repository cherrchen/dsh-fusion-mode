/**
 * Structured projection publication, handoff cards and their guards.
 *
 * The projection is the durable client contract: it must be published once per
 * semantic state, skipped when the fiber is disposed or the coordinator is gone,
 * and its handoff cards must reconcile against the Session log on every
 * legitimate sync. Malformed records are never trusted as presentation facts,
 * and a missing activation route falls back to the declared deployment route.
 *
 * @module tests/unit/m8e-service-plan-projection
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { FUSION_HANDOFF_RECORD, FUSION_PROJECTION_RECORD } from '../../packages/host/src/projection.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'

const LEAD = 'lead-plan-projection'

/** One bounded unit of a Session log entry. */
interface LoggedEvent {
  readonly type: string
  readonly data: unknown
}

/** The projection / handoff internals this oracle drives directly. */
interface ProjectionSeam {
  coordinatorImpl: unknown
  projectionDisposed: boolean
  projectionHandle: unknown
  projectionRegistration: unknown
  routing: unknown
  ensureProjection(then?: () => void): void
  buildProjection(leadSessionId: string, facts: unknown): unknown
  publishProjection(leadSessionId: string): void
  publishHandoff(leadSessionId: string, handoffId: string): void
  durableProjectionRevision(session: { ownEvents(): readonly LoggedEvent[] }): number
  publishedHandoffSemantics(session: { ownEvents(): readonly LoggedEvent[] }): Map<string, string>
  appendMissingHandoffs(leadSessionId: string, session: unknown, handoffs: readonly unknown[]): void
  handoffEventOf(handoff: unknown): { readonly userTaskId: string | null; readonly batchId: string | null }
  projectedRoute(role: 'lead' | 'sidekick', leadSessionId: string, liveAgent: Agent | undefined, activation?: unknown): unknown
}

function operation(seed: string, kind: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: LEAD, sourceSessionId: LEAD, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

/** Open the task, plan, batch and delegate/start its activation. */
async function delegatedDomain(harness: FusionHarness, lead: Agent): Promise<{ actor: TrustedActor; handoffId: string; activationId: string; userTaskId: string }> {
  const coordinator = harness.service.coordinator!
  const taskId = coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(LEAD),
    sessionId: brandAs<'NativeSessionId'>(LEAD),
    nativeMessageId: 'native-projection',
    text: 'deliver the increment',
  })
  if (taskId === null) throw new Error('expected an open user task')
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(LEAD))
  const actor = harness.service.actorOf(lead, 'lead')
  const planOperation = operation('plan', 'plan')
  const plan = harness.service.planSet(actor, {
    objective: 'ship',
    constraints: [],
    criteria: [{ criterionId: 'G', description: 'done', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'initial',
  }, planOperation.operationKey, planOperation.payloadHash)
  const batchOperation = operation('batch', 'batch')
  const batch = harness.service.batchDefine(actor, {
    planRevision: plan.revision,
    taskIds: ['T1'],
    objective: 'work',
    criteria: [{ criterionId: 'B', description: 'done', required: true, evidenceRequired: false }],
    reason: 'first',
  }, batchOperation.operationKey, batchOperation.payloadHash)
  const handoff = await coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'implement the batch' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation('delegate', 'handoff'),
  })
  await coordinator.resolveBoundary({ leadSessionId: brandAs<'LeadSessionId'>(LEAD), handoffId: handoff.handoffId, success: true, reason: null })
  await coordinator.activationStarted({
    leadSessionId: brandAs<'LeadSessionId'>(LEAD),
    activationId: handoff.activation!.activationId,
    receipt: 'receipt-projection',
  })
  return {
    actor,
    handoffId: String(handoff.handoffId),
    activationId: String(handoff.activation!.activationId),
    userTaskId: String(taskId),
  }
}

/** Yield one macrotask so queued projection publications run. */
async function flushPublication(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, 0)
  await promise
}

/** The handoff cards currently present on one Session log. */
function handoffCardsOf(agent: Agent): readonly { readonly handoffId: string }[] {
  return agent.session.ownEvents()
    .filter(event => event.type === FUSION_HANDOFF_RECORD)
    .map(event => event.data as { readonly handoffId: string })
}

describe('projection publication guards', () => {
  it('queues a publication behind the pending registration and honours disposal', async () => {
    const harness = await mountFusionHarness({ script: [], deferLeadInitialization: true })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      expect(seam.projectionHandle).toBeNull()
      expect(seam.projectionRegistration).toBeNull()
      // First trigger starts the registration; the second one queues behind it.
      harness.service.publishProjection(LEAD)
      expect(seam.projectionRegistration).not.toBeNull()
      harness.service.publishProjection(LEAD)
      // A poll call without a follow-up action only waits for the registration.
      seam.ensureProjection()
      // Disposal between the request and the async callback suppresses the append.
      seam.projectionDisposed = true
      await flushPublication()
      expect(seam.projectionHandle).not.toBeNull()
      expect(lead.session.ownEvents().some(event => event.type === FUSION_PROJECTION_RECORD)).toBe(false)

      // The top-level disposed guard still short-circuits every later request.
      harness.service.publishProjection(LEAD)
      harness.service.publishHandoff(LEAD, 'handoff-after-disposal')
      expect(lead.session.ownEvents().some(event => event.type === FUSION_PROJECTION_RECORD)).toBe(false)
      expect(handoffCardsOf(lead)).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('returns early when the projection callback finds no coordinator', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const projections = (): number => lead.session.ownEvents().filter(event => event.type === FUSION_PROJECTION_RECORD).length
      const published = projections()
      expect(published).toBeGreaterThan(0)
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = null
      try {
        harness.service.publishProjection(LEAD)
      } finally {
        seam.coordinatorImpl = coordinator
      }
      // The callback found no durable authority: nothing was appended.
      expect(projections()).toBe(published)
    } finally {
      await harness.dispose()
    }
  })

  it('reads the highest valid durable projection revision', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const session = {
        ownEvents: (): readonly LoggedEvent[] => [
          { type: 'turn/start', data: {} },
          { type: FUSION_PROJECTION_RECORD, data: { projectionRevision: 'seven' } },
          { type: FUSION_PROJECTION_RECORD, data: { projectionRevision: 1.5 } },
          { type: FUSION_PROJECTION_RECORD, data: { projectionRevision: 2 } },
          { type: FUSION_PROJECTION_RECORD, data: { projectionRevision: 2 } },
          { type: FUSION_PROJECTION_RECORD, data: { projectionRevision: 3 } },
        ],
      }
      expect(seam.durableProjectionRevision(session)).toBe(3)
      expect(seam.durableProjectionRevision({ ownEvents: () => [] })).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})

describe('handoff card publication', () => {
  it('publishes one committed card per durable handoff and skips prepared intents', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const { handoffId, userTaskId, activationId } = await delegatedDomain(harness, lead)
      // A committed handoff publishes exactly one card, twice at most.
      harness.service.publishHandoff(LEAD, handoffId)
      harness.service.publishHandoff(LEAD, handoffId)
      const cards = handoffCardsOf(lead)
      expect(cards.map(card => card.handoffId)).toEqual([handoffId])
      const record = lead.session.ownEvents().find(event => event.type === FUSION_HANDOFF_RECORD)!.data as {
        kind: string
        phase: string
        batchId: string | null
        userTaskId: string | null
      }
      expect(record).toMatchObject({ kind: 'delegate', phase: 'delivered', userTaskId })
      expect(record.batchId).not.toBeNull()
      expect(activationId.length).toBeGreaterThan(0)
    } finally {
      await harness.dispose()
    }
  })

  it('publishes nothing for an unknown or prepared handoff', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const coordinator = harness.service.coordinator!
      const taskId = coordinator.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>(LEAD),
        sessionId: brandAs<'NativeSessionId'>(LEAD),
        nativeMessageId: 'native-prepared',
        text: 'deliver',
      })
      if (taskId === null) throw new Error('expected an open user task')
      coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(LEAD))
      const actor = harness.service.actorOf(lead, 'lead')
      const planOperation = operation('prepared-plan', 'plan')
      const plan = harness.service.planSet(actor, {
        objective: 'ship',
        constraints: [],
        criteria: [{ criterionId: 'G', description: 'done', required: true, evidenceRequired: false }],
        tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
        reason: 'initial',
      }, planOperation.operationKey, planOperation.payloadHash)
      const batchOperation = operation('prepared-batch', 'batch')
      const batch = harness.service.batchDefine(actor, {
        planRevision: plan.revision,
        taskIds: ['T1'],
        objective: 'work',
        criteria: [{ criterionId: 'B', description: 'done', required: true, evidenceRequired: false }],
        reason: 'first',
      }, batchOperation.operationKey, batchOperation.payloadHash)
      const prepared = await coordinator.prepareHandoff({
        actor,
        input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'not yet committed' },
        route: { provider: 'mock', model: 'mock-sidekick' },
        context: operation('prepared-delegate', 'handoff'),
      })
      harness.service.publishHandoff(LEAD, 'missing-handoff')
      harness.service.publishHandoff(LEAD, String(prepared.handoffId))
      expect(handoffCardsOf(lead)).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a durable handoff read failure visible', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = {
        handoffOf: () => { throw new Error('injected: durable handoff read failed') },
      }
      try {
        harness.service.publishHandoff(LEAD, 'any-handoff')
      } finally {
        seam.coordinatorImpl = coordinator
      }
      expect(harness.service.diagnostics.some(line => line.includes('could not read the durable handoff for its card'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('maps a handoff without a user task onto the wire record', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const record = seam.handoffEventOf({
        handoffId: 'handoff-without-task',
        kind: 'report',
        phase: 'delivered',
        batchId: null,
        userTaskId: null,
        message: 'report without a task',
        createdAt: '2026-01-01T00:00:00.000Z',
      })
      expect(record.userTaskId).toBeNull()
      expect(record.batchId).toBeNull()
    } finally {
      await harness.dispose()
    }
  })

  it('ignores every malformed handoff record on the durable log', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const malformed: readonly unknown[] = [
        'not-an-object',
        null,
        [],
        { schemaVersion: 2, handoffId: 'old-schema' },
        { schemaVersion: 1, handoffId: '' },
        { schemaVersion: 1, handoffId: 'bad-kind', kind: 1, phase: 'committed' },
        { schemaVersion: 1, handoffId: 'bad-batch', kind: 'report', phase: 'committed', batchId: 5, userTaskId: null, summary: 's', createdAt: 'c', updatedAt: 'u' },
        { schemaVersion: 1, handoffId: 'bad-task', kind: 'report', phase: 'committed', batchId: null, userTaskId: 5, summary: 's', createdAt: 'c', updatedAt: 'u' },
        { schemaVersion: 1, handoffId: 'bad-summary', kind: 'report', phase: 'committed', batchId: null, userTaskId: null, createdAt: 'c', updatedAt: 'u' },
      ]
      for (const value of malformed) appendPluginRecord(lead.session, FUSION_HANDOFF_RECORD, value as never)
      appendPluginRecord(lead.session, FUSION_HANDOFF_RECORD, {
        schemaVersion: 1,
        handoffId: 'valid-handoff',
        kind: 'report',
        phase: 'committed',
        batchId: null,
        userTaskId: null,
        summary: 'valid',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:01.000Z',
      })
      const seam = harness.service as unknown as ProjectionSeam
      const semantics = seam.publishedHandoffSemantics(lead.session)
      expect([...semantics.keys()]).toEqual(['valid-handoff'])
    } finally {
      await harness.dispose()
    }
  })

  it('skips prepared cards and keeps a Session-log read failure visible', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const prepared = {
        handoffId: 'prepared-card',
        kind: 'delegate',
        phase: 'prepared',
        batchId: null,
        userTaskId: null,
        message: 'still prepared',
        createdAt: '2026-01-01T00:00:00.000Z',
      }
      seam.appendMissingHandoffs(LEAD, lead.session, [prepared])
      expect(handoffCardsOf(lead)).toHaveLength(0)
      // A Session log that cannot be read is reported, never silently trusted.
      seam.appendMissingHandoffs(LEAD, { ownEvents: () => { throw new Error('injected: log read failed') } }, [prepared])
      expect(harness.service.diagnostics.some(line => line.includes('could not read the published handoff cards'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})

describe('projection disposal race', () => {
  it('suppresses the queued callback of a fiber that disposed mid-publication', async () => {
    const harness = await mountFusionHarness({ script: [], deferLeadInitialization: true })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      expect(seam.projectionHandle).toBeNull()
      // The handler wiring is disposed while a publication is already in flight:
      // the request passed the entry guard, the callback must still publish
      // nothing. A getter models the exact interleaving deterministically.
      let disposed = false
      Object.defineProperty(harness.service, 'projectionDisposed', {
        configurable: true,
        get: () => disposed,
        set: (value: boolean) => { disposed = value },
      })
      Object.defineProperty(harness.service, 'projectionHandle', {
        configurable: true,
        get: () => {
          disposed = true
          return { stateOf: () => null }
        },
      })
      harness.service.publishProjection(LEAD)
      expect(disposed).toBe(true)
      expect(seam.projectionRegistration).toBeNull()
      expect(lead.session.ownEvents().some(event => event.type === FUSION_PROJECTION_RECORD)).toBe(false)
    } finally {
      await harness.dispose()
    }
  })
})

describe('projection facts and executable route', () => {
  it('refuses to build a projection without a coordinator', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = null
      try {
        expect(seam.buildProjection(LEAD, {})).toBeNull()
      } finally {
        seam.coordinatorImpl = coordinator
      }
    } finally {
      await harness.dispose()
    }
  })

  it('advertises recovery and no reversible control on an uncertain domain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const { activationId } = await delegatedDomain(harness, lead)
      const coordinator = harness.service.coordinator!
      await coordinator.activationUncertain({
        leadSessionId: brandAs<'LeadSessionId'>(LEAD),
        activationId: brandAs<'ActivationId'>(activationId),
        reason: 'injected: unknown native effect',
      })
      // The startup recovery path opens the user-facing case; its existence is
      // what advertises the `recover` control action.
      coordinator.openStartupRecoveryCase(brandAs<'LeadSessionId'>(LEAD), 'uncertain', ['verify the workspace'])
      harness.service.publishProjection(LEAD)
      await flushPublication()
      const view = harness.service.projectionOf(LEAD)!
      expect(view.present).toBe(true)
      expect(view.recovery).not.toBeNull()
      expect(view.legalActions).toContain('recover')
      expect(view.legalActions).not.toContain('pause')
      expect(view.legalActions).not.toContain('resume')
      expect(view.legalActions).not.toContain('approve')
    } finally {
      await harness.dispose()
    }
  })

  it('falls back from an incomplete activation route to the declared route', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ProjectionSeam
      // No persisted Session override: the activation evidence decides.
      seam.coordinatorImpl = { sessionRouteOf: () => undefined }
      // A complete activation route is authoritative.
      expect(seam.projectedRoute('sidekick', LEAD, undefined, {
        route: { provider: 'activation', model: 'activation-model' },
      })).toEqual({ provider: 'activation', model: 'activation-model' })
      // Neither half of an activation route is enough.
      expect(seam.projectedRoute('sidekick', LEAD, undefined, { route: { provider: 'activation' } })).toBeNull()
      expect(seam.projectedRoute('sidekick', LEAD, undefined)).toBeNull()
      // The declared deployment route is the last honest fallback.
      seam.routing = { sidekick: { provider: 'deploy', model: 'deploy-sidekick' } }
      expect(seam.projectedRoute('sidekick', LEAD, undefined, { route: { model: 'activation-model' } })).toEqual({
        provider: 'deploy',
        model: 'deploy-sidekick',
      })
    } finally {
      await harness.dispose()
    }
  })
})
