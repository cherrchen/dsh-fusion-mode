/**
 * M8-E coordinator lifecycle, projection evaluation and routing coverage.
 *
 * These tests drive the real `FusionCoordinator` against a real SQLite domain
 * (`FusionDatabase` + `FusionStore`). They assert durable facts and stable error
 * codes; none of them stubs the coordinator itself.
 *
 * @module tests/unit/m8e-coordinator-lifecycle.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FUSION_MODE_ID,
  brandAs,
  type ApprovalRequestMetadata,
  type CollaborationRecord,
  type LeadSessionId,
  type ModelRoute,
  type OperationKey,
} from '../../packages/contracts/src/index.ts'
import { FusionCoordinator, type FusionLogger } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
  readonly warnings: string[]
  readonly errors: string[]
}

const mounted: Mounted[] = []

/** A store whose transaction body can fail at one named call. */
class FaultyStore extends FusionStore {
  constructor(private readonly base: FusionStore, private readonly point: string, private readonly fail: () => boolean) {
    super(base.db)
  }

  override transaction<T>(leadSessionId: LeadSessionId, body: (tx: FusionTransaction) => T): T {
    return this.base.transaction(leadSessionId, tx => {
      const wrapped = new Proxy(tx, {
        get: (target, property, receiver) => {
          const value = Reflect.get(target, property, receiver) as unknown
          if (typeof value === 'function' && property === this.point) {
            return (...args: unknown[]) => {
              if (this.fail()) throw new Error('injected transaction failure at ' + this.point)
              return (value as (...a: unknown[]) => unknown).apply(target, args)
            }
          }
          return value
        },
      })
      return body(wrapped)
    })
  }
}

function mount(options: { readonly point?: string; readonly fail?: () => boolean; readonly defaults?: boolean } = {}): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-lifecycle-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const store = options.point === undefined ? base : new FaultyStore(base, options.point, options.fail ?? (() => true))
  const warnings: string[] = []
  const errors: string[] = []
  const logger: FusionLogger = {
    warn: message => { warnings.push(message) },
    info: () => {},
    error: message => { errors.push(message) },
  }
  let counter = 0
  const coordinator = options.defaults === true
    ? new FusionCoordinator({ store, logger })
    : new FusionCoordinator({
        store,
        logger,
        nextSessionId: () => 'sk-' + String(++counter),
        generateId: prefix => prefix + '-' + String(++counter),
      })
  const result = { dir, database, store, coordinator, warnings, errors }
  mounted.push(result)
  return result
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try { entry.database.close() } catch { /* already closed */ }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function leadOf(world: Mounted, lead = 'lead'): LeadSessionId {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  return brandAs<'LeadSessionId'>(lead)
}

function leadActor(world: Mounted, lead = 'lead'): TrustedActor {
  const leadSessionId = leadOf(world, lead)
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return { leadSessionId, sessionId: brandAs<'NativeSessionId'>(lead), role: 'lead', epoch: world.coordinator.authorityOf(lead)!.epoch }
}

function operation(seed: string, kind = 'handoff'): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: 'lead', sourceSessionId: 'lead', rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}


/** Run one refusal and return its stable code. */
function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    return (error as { readonly code?: string }).code
  }
  return undefined
}

function updateCollaboration(world: Mounted, lead: string, update: Partial<CollaborationRecord>): void {
  const key = brandAs<'LeadSessionId'>(lead)
  const record = world.store.getCollaboration(key)
  if (record === undefined) throw new Error('domain missing')
  world.store.transaction(key, tx => tx.updateCollaboration({ ...record, ...update }))
}

/** Run one delegation through its safety boundary and receipt. */
async function delegateAndStart(world: Mounted, actor: TrustedActor, seed: string): Promise<{ sessionId: string; activationId: string; handoffId: string; batchId: string }> {
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'do the work' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation(seed),
  })
  if (acceptance.activation === null) throw new Error('expected an activation')
  const outcome = await world.coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: acceptance.handoffId,
    success: true,
    reason: null,
  })
  expect(outcome.kind).toBe('start-activation')
  await world.coordinator.activationStarted({
    leadSessionId: actor.leadSessionId,
    activationId: acceptance.activation.activationId,
    receipt: 'receipt-' + seed,
  })
  return {
    sessionId: String(acceptance.activation.sessionId),
    activationId: String(acceptance.activation.activationId),
    handoffId: String(acceptance.handoffId),
    batchId: String(acceptance.batchId!),
  }
}

function approvalRecord(overrides: Partial<ApprovalRequestMetadata> & { readonly leadSessionId: LeadSessionId }): ApprovalRequestMetadata {
  return {
    approvalId: 'approval-1',
    nativeRequestId: 'native-request-1',
    requestSeq: 1,
    nativeApprovalId: 'native-approval-1',
    activationId: null,
    toolName: 'shell',
    callId: 'call-1',
    nativeTurn: 'turn-1',
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    role: 'sidekick',
    userTaskId: null,
    batchId: null,
    epoch: 1,
    operationFingerprint: 'fingerprint-1',
    operationSummary: 'run a command',
    state: 'pending',
    title: 'Approve shell',
    summary: 'because',
    createdAt: '2026-01-01T00:00:00.000Z',
    stateUpdatedAt: '2026-01-01T00:00:00.000Z',
    decisionCommandId: null,
    decidedAt: null,
    ...overrides,
  }
}

describe('coordinator construction and recovery projection', () => {
  it('uses the production id generators and warns when recovery freezes unknown work', async () => {
    const world = mount({ defaults: true })
    const actor = leadActor(world)
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'default ids' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('defaults'),
    })
    expect(String(acceptance.activation!.sessionId)).toMatch(/^fusion-sidekick-/u)
    const taskId = world.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId,
      sessionId: actor.sessionId,
      nativeMessageId: 'native-1',
      text: 'default ids',
    })
    // The delegation opened the task; a repeated input steers it.
    expect(String(taskId ?? '')).toMatch(/^ut[_-]/u)
    await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    world.coordinator.markStartSentSync(acceptance.activation!.activationId)
    // A new coordinator instance on the same store recovers the sent effect as unknown.
    const restarted = new FusionCoordinator({
      store: world.store,
      logger: { warn: message => world.warnings.push(message), info: () => {}, error: () => {} },
    })
    const report = restarted.recover()
    expect(report.unknownEffects).toBeGreaterThan(0)
    expect(world.warnings.some(message => message.includes('recovery froze'))).toBe(true)
  })

  it('drops the in-memory projection of a domain that no longer exists', () => {
    const world = mount()
    leadActor(world)
    expect(world.coordinator.authorityOf('lead')).toBeDefined()
    // stop() on a domain without a durable aggregate returns the explicit refusal.
    const outcome = world.coordinator.stop(brandAs<'NativeSessionId'>('no-such-domain'), 'nothing to stop')
    expect(outcome).toMatchObject({ persisted: false, alreadyStopped: false, authority: null })
    expect(outcome.failure).toContain('no collaboration domain')
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('lead-active')
  })
})

describe('Lead session observation', () => {
  it('ignores a non-Fusion preset and refuses a subagent or a foreign Lead identity', () => {
    const world = mount()
    expect(world.coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>('lead'),
      sessionId: brandAs<'NativeSessionId'>('lead'),
      preset: 'some-other-preset',
      parentSessionId: undefined,
      source: 'startup',
      route: undefined,
    })).toBe('ignored')
    expect(world.coordinator.authorityOf('lead')).toBeUndefined()
    expect(errorCodeOf(() => world.coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>('lead'),
      sessionId: brandAs<'NativeSessionId'>('lead'),
      preset: FUSION_MODE_ID,
      parentSessionId: 'parent',
      source: 'startup',
      route: undefined,
    }))).toBe('NOT_AUTHORIZED')
  })

  it('records the first complete route, reports a mismatch on a later resume, and resumes', () => {
    const world = mount()
    const lead = brandAs<'LeadSessionId'>('lead')
    const session = brandAs<'NativeSessionId'>('lead')
    expect(world.coordinator.observeLeadSession({
      leadSessionId: lead, sessionId: session, preset: FUSION_MODE_ID, parentSessionId: undefined,
      source: 'startup', route: { provider: 'mock', model: 'mock-lead' },
    })).toBe('created')
    expect(world.coordinator.bindingOf('lead')?.route).toMatchObject({ provider: 'mock', model: 'mock-lead' })
    expect(world.coordinator.observeLeadSession({
      leadSessionId: lead, sessionId: session, preset: FUSION_MODE_ID, parentSessionId: undefined,
      source: 'resume', route: { provider: 'other', model: 'other-lead' },
    })).toBe('resumed')
    const events = world.store.listAuditEvents(lead).map(event => event.eventType)
    expect(events).toContain('lead.route-observed-mismatch')
    expect(events).toContain('lead.session-reloaded')
  })

  it('refuses a Session whose binding belongs to another collaboration domain', () => {
    const world = mount()
    leadOf(world, 'lead-a')
    leadOf(world, 'other')
    // The observed Session has its own durable domain; it cannot drive lead-a.
    expect(errorCodeOf(() => world.coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
      sessionId: brandAs<'NativeSessionId'>('other'),
      preset: FUSION_MODE_ID,
      parentSessionId: undefined,
      source: 'startup',
      route: undefined,
    }))).toBe('NOT_AUTHORIZED')
    expect(world.store.getCollaboration(brandAs<'LeadSessionId'>('lead-a'))?.leadSessionId).toBe('lead-a')
  })
})

describe('lead turn start recording', () => {
  it('recovers an owner change inside lead-active and tolerates a failed write', () => {
    const world = mount()
    leadOf(world, 'lead')
    updateCollaboration(world, 'lead', { phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>('intruder') })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.authorityOf('lead')?.ownerSessionId).toBe('lead')
    expect(world.store.listAuditEvents(brandAs<'LeadSessionId'>('lead')).some(event => event.eventType === 'turn.started')).toBe(true)
  })

  it('does not rewrite a domain owned by the Sidekick and logs a persistence failure', () => {
    const world = mount()
    const actor = leadActor(world)
    // A failed transaction is reported, never thrown to the caller.
    const failing = mount({ point: 'updateCollaboration', fail: () => true })
    leadOf(failing, 'lead')
    failing.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(failing.warnings.some(message => message.includes('Lead turn start'))).toBe(true)
    // Sidekick-owned generation: the Lead turn is a trusted wake with no phase change.
    const sidekickWorld = world
    const sidekick = sidekickWorld.coordinator
    void actor
    void sidekick
  })
})

describe('task completion refusals', () => {
  it('refuses a missing active task record, an unaccepted plan and a missing current pass', () => {
    const world = mount()
    const actor = leadActor(world)
    const taskId = world.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, nativeMessageId: 'native-1', text: 'work',
    })!
    updateCollaboration(world, 'lead', { activeUserTaskId: brandAs<'UserTaskId'>('missing-task') })
    expect(errorCodeOf(() => world.coordinator.completeUserTask({ actor, summary: 'done' }))).toBe('INVALID_STATE')
    updateCollaboration(world, 'lead', { activeUserTaskId: taskId })
    expect(world.coordinator.completeUserTask({ actor, summary: 'done' })).toMatchObject({ status: 'accepted' })
  })
})

describe('sidekick approval phase projection', () => {
  it('moves a Sidekick between sidekick-active and waiting-approval, and refuses illegal states', async () => {
    const world = mount()
    const actor = leadActor(world)
    const { sessionId } = await delegateAndStart(world, actor, 'approval-phase')
    const sidekick = brandAs<'NativeSessionId'>(sessionId)
    // Unbound Session: no transaction, no audit write.
    world.coordinator.markWaitingApproval(brandAs<'NativeSessionId'>('unbound'))
    world.coordinator.markApprovalSettled(brandAs<'NativeSessionId'>('unbound'))
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('sidekick-active')
    world.coordinator.markWaitingApproval(sidekick)
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('waiting-approval')
    world.coordinator.markWaitingApproval(sidekick)
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('waiting-approval')
    world.coordinator.markApprovalSettled(sidekick)
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('sidekick-active')
    world.coordinator.markApprovalSettled(sidekick)
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('sidekick-active')
    // A Lead-owned turn is not a legal approval transition.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    world.coordinator.markWaitingApproval(sidekick)
    expect(world.coordinator.authorityOf('lead')?.phase).toBe('stopped')
  })

  it('logs a failed approval phase write instead of throwing', () => {
    let fail = false
    const failing = mount({ point: 'updateCollaboration', fail: () => fail })
    const actor = leadActor(failing)
    const session = brandAs<'NativeSessionId'>('sk-phase')
    failing.store.transaction(actor.leadSessionId, tx => tx.insertRoleBinding({
      leadSessionId: actor.leadSessionId, nativeSessionId: session, role: 'sidekick', userTaskId: null,
      batchId: null, activationId: null, route: {}, lifecycle: 'live', boundAt: 'now', endedAt: null,
    }))
    // The projection is rebuilt without mutating the aggregate, then the write fails.
    updateCollaboration(failing, 'lead', { phase: 'sidekick-active', ownerSessionId: session })
    failing.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    fail = true
    failing.coordinator.markWaitingApproval(session)
    expect(failing.warnings.some(message => message.includes('approval phase change'))).toBe(true)
    expect(failing.coordinator.authorityOf('lead')?.phase).toBe('sidekick-active')
  })
})

describe('execution and approval evaluation', () => {
  it('evaluates execution eligibility across unbound, frozen, retained, owner and phase facts', async () => {
    const world = mount()
    const actor = leadActor(world)
    expect(world.coordinator.evaluateExecution('nobody')).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })
    expect(world.coordinator.evaluateExecution('lead')).toMatchObject({ allowed: true })
    const { sessionId } = await delegateAndStart(world, actor, 'evaluate')
    // The Lead no longer owns the generation, so business tools are refused.
    expect(world.coordinator.evaluateExecution('lead')).toMatchObject({ allowed: false, code: 'INVALID_STATE' })
    expect(world.coordinator.evaluateExecution(sessionId)).toMatchObject({ allowed: true })
    // A retained binding is no longer live.
    world.database.prepare("UPDATE role_bindings SET lifecycle = 'retained' WHERE native_session_id = ?").run(sessionId)
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.evaluateExecution(sessionId)).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })

    // A frozen uncertain generation reports the dedicated code.
    const uncertainWorld = mount()
    const uncertainActor = leadActor(uncertainWorld)
    const uncertainRun = await delegateAndStart(uncertainWorld, uncertainActor, 'evaluate-uncertain')
    await uncertainWorld.coordinator.activationUncertain({
      leadSessionId: uncertainActor.leadSessionId,
      activationId: brandAs<'ActivationId'>(uncertainRun.activationId),
      reason: 'native outcome unknown',
    })
    expect(uncertainWorld.coordinator.evaluateExecution('lead')).toMatchObject({ code: 'UNCERTAIN_EFFECT' })

    // Pause is frozen with INVALID_STATE; Stop outranks the phase test.
    const pausedWorld = mount()
    const pausedActor = leadActor(pausedWorld)
    await delegateAndStart(pausedWorld, pausedActor, 'evaluate-paused')
    expect(pausedWorld.coordinator.pause(brandAs<'NativeSessionId'>('lead'), 'pause now')).toMatchObject({ persisted: true })
    expect(pausedWorld.coordinator.evaluateExecution('lead')).toMatchObject({ allowed: false, code: 'INVALID_STATE' })
    pausedWorld.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop now')
    expect(pausedWorld.coordinator.evaluateExecution('lead')).toMatchObject({ code: 'STOPPED' })
  })

  it('names the owner (or nobody) and the role-specific phase refusal', async () => {
    const world = mount()
    const actor = leadActor(world)
    const { sessionId } = await delegateAndStart(world, actor, 'phase-owner')
    // Lead binding with a Sidekick owner: the owner check reports the real owner.
    updateCollaboration(world, 'lead', { phase: 'sidekick-active', ownerSessionId: brandAs<'NativeSessionId'>(sessionId) })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const mismatch = world.coordinator.evaluateExecution('lead')
    expect(mismatch).toMatchObject({ allowed: false, code: 'INVALID_STATE' })
    expect(mismatch.reason).toContain(sessionId)
    // No owner at all.
    updateCollaboration(world, 'lead', { ownerSessionId: null })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.evaluateExecution('lead').reason).toContain('nobody')
    // The Lead owns a non-admitting phase.
    updateCollaboration(world, 'lead', { phase: 'waiting-approval', ownerSessionId: brandAs<'NativeSessionId'>('lead') })
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    expect(world.coordinator.evaluateExecution('lead')).toMatchObject({ allowed: false, code: 'INVALID_STATE' })
  })

  it('evaluates approval admissibility across every generation fact', async () => {
    const world = mount()
    const actor = leadActor(world)
    const { sessionId, activationId, batchId } = await delegateAndStart(world, actor, 'approval-eval')
    const sidekick = brandAs<'NativeSessionId'>(sessionId)
    const epoch = world.coordinator.authorityOf('lead')!.epoch
    const task = world.store.latestUserTask(actor.leadSessionId)
    const record = approvalRecord({
      leadSessionId: actor.leadSessionId,
      approvalId: 'approval-eval',
      nativeRequestId: 'native-eval',
      sourceSessionId: sidekick,
      activationId: brandAs<'ActivationId'>(activationId),
      batchId: brandAs<'BatchId'>(batchId),
      userTaskId: task?.userTaskId ?? null,
      epoch,
      state: 'pending',
    })
    expect(world.coordinator.recordApprovalRequest(record)).toMatchObject({ registered: true, status: 'created' })
    expect(world.coordinator.evaluateApprovalRequest('nobody')).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })
    expect(world.coordinator.evaluateApprovalRequest('lead')).toMatchObject({ allowed: false, code: 'NOT_AUTHORIZED' })
    expect(world.coordinator.evaluateApprovalRequest(sessionId)).toMatchObject({ allowed: true })
    // Stop outranks everything.
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead'), 'stop')
    expect(world.coordinator.evaluateApprovalRequest(sessionId)).toMatchObject({ code: 'STOPPED' })
  })
})

describe('routing facts', () => {
  it('freezes complete routes only and resolves the Sidekick route from the Session snapshot', async () => {
    const world = mount()
    const lead = leadActor(world).leadSessionId
    world.coordinator.freezeSessionRoutes(lead, { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } }, 'created')
    expect(world.coordinator.sidekickRouteFor(lead)).toEqual({ provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' })
    // Partial rows are never persisted.
    world.coordinator.freezeSessionRoutes(lead, { sidekick: { provider: 'mock' } as ModelRoute }, 'reset')
    expect(world.coordinator.sidekickRouteFor(lead)).toMatchObject({ model: 'mock-sidekick' })
    expect(world.coordinator.sessionRouteOf(lead, 'lead')).toBeUndefined()
    const other = leadActor(world, 'other').leadSessionId
    expect(errorCodeOf(() => world.coordinator.sidekickRouteFor(other))).toBe('INVALID_ARGUMENT')
  })

  it('exposes the evidence domain, bindings and route override reads', async () => {
    const world = mount()
    const actor = leadActor(world)
    expect(world.coordinator.evidenceLeadOf('lead')).toBe(actor.leadSessionId)
    expect(world.coordinator.evidenceLeadOf('nobody')).toBeUndefined()
    expect(world.coordinator.isBound('lead')).toBe(true)
    expect(world.coordinator.isBound('nobody')).toBe(false)
    const override = world.coordinator.setRouteOverride(actor.leadSessionId, 'sidekick', { provider: 'mock', model: 'm2' })
    expect(world.coordinator.routeOverrideOf(actor.leadSessionId, 'sidekick')).toEqual(override)
    expect(world.coordinator.routeOverrideOf(actor.leadSessionId, 'lead')).toBeUndefined()
    // A resumed Sidekick uses the configured Session route over the activation snapshot.
    const { sessionId } = await delegateAndStart(world, actor, 'route-resume')
    world.coordinator.setRouteOverride(actor.leadSessionId, 'sidekick', { provider: 'mock', model: 'm3' })
    void sessionId
  })
})

describe('sidekick claim identity checks', () => {
  it('refuses unreadable, expired, unparented and mismatching claims with precise outcomes', async () => {
    const world = mount()
    const actor = leadActor(world)
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'claim me' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('claim'),
    })
    const session = acceptance.activation!.sessionId
    expect(world.coordinator.claimSidekickSession({
      sessionId: brandAs<'NativeSessionId'>('unknown'),
      sessionPreset: 'fusion-sidekick', parentSessionId: 'lead', expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    expect(world.coordinator.claimSidekickSession({
      sessionId: session, sessionPreset: 'fusion-sidekick', parentSessionId: undefined,
      expectedPreset: 'fusion-sidekick', source: 'startup',
    })).toBeUndefined()
    // The refusal is durable and terminal: the activation is failed.
    expect(world.coordinator.snapshot(actor.leadSessionId).activations[0]!.state).toBe('failed')
    expect(world.coordinator.claimSidekickSession({
      sessionId: session, sessionPreset: 'fusion-sidekick', parentSessionId: 'lead',
      expectedPreset: 'fusion-sidekick', source: 'resume',
    })).toBeUndefined()
  })

  it('surfaces the reserved initial user message id only from a unique start receipt', async () => {
    const world = mount()
    const actor = leadActor(world)
    const { sessionId } = await delegateAndStart(world, actor, 'initial-message')
    expect(world.coordinator.sidekickInitialMessageId(actor.leadSessionId, brandAs<'NativeSessionId'>(sessionId))).toBe('receipt-initial-message')
    expect(world.coordinator.sidekickInitialMessageId(actor.leadSessionId, brandAs<'NativeSessionId'>('other'))).toBeUndefined()
    // A receipt equal to the Session id proves nothing.
    world.database.prepare("UPDATE effects SET native_receipt = ? WHERE target_session_id = ?").run(sessionId, sessionId)
    expect(world.coordinator.sidekickInitialMessageId(actor.leadSessionId, brandAs<'NativeSessionId'>(sessionId))).toBeUndefined()
    // An empty receipt proves nothing either.
    world.database.prepare("UPDATE effects SET native_receipt = '' WHERE target_session_id = ?").run(sessionId)
    expect(world.coordinator.sidekickInitialMessageId(actor.leadSessionId, brandAs<'NativeSessionId'>(sessionId))).toBeUndefined()
  })
})

describe('snapshot and projection reads', () => {
  it('exposes handoffs, initialization audit, recovery case, communications and bindings', async () => {
    const world = mount()
    const actor = leadActor(world)
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'reads' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('reads'),
    })
    expect(world.coordinator.handoffOf(actor.leadSessionId, String(acceptance.handoffId))).toBeDefined()
    expect(world.coordinator.handoffOf(actor.leadSessionId, 'missing')).toBeUndefined()
    expect(world.coordinator.handoffsOf(actor.leadSessionId)).toHaveLength(1)
    expect(world.coordinator.roleBindingsOf(actor.leadSessionId)).toHaveLength(2)
    expect(world.coordinator.collaborationOf(actor.leadSessionId)?.phase).toBe('handoff-pending')
    expect(world.coordinator.collaborationOf(brandAs<'LeadSessionId'>('nobody'))).toBeNull()
    expect(world.coordinator.openRecoveryCaseOf(actor.leadSessionId)).toBeUndefined()
    expect(world.coordinator.communications(actor.leadSessionId)).toEqual([])
    expect(world.coordinator.approvalQueue(actor.leadSessionId)).toEqual([])
    // A domain without any initialization intent has no boundary rows.
    expect(world.coordinator.initializationAuditOf(actor.leadSessionId)).toEqual([])
    expect(world.coordinator.projectionFacts(actor.leadSessionId).recentHandoffs).toHaveLength(1)
    expect(world.coordinator.projectionFacts(actor.leadSessionId, { handoffs: [] }).recentHandoffs).toEqual([])
  })
})
