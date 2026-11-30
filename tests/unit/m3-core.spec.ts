import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import { dispatchNativeEffect, type EffectDispatch } from '../../packages/host/src/application/effect-executor.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { ActivationHandleRegistry } from '../../packages/host/src/infrastructure/dsh/activation/handle-registry.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const mounted: Mounted[] = []

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m3-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const result = { dir, database, store, coordinator }
  mounted.push(result)
  return result
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try {
      entry.database.close()
    } catch {
      // already closed
    }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function leadActor(world: Mounted, lead: string): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function operation(seed: string, lead = 'lead', source = 'lead'): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: lead, sourceSessionId: source, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

function actorFor(world: Mounted, lead: string, session: string, role: 'lead' | 'sidekick'): TrustedActor {
  const authority = world.coordinator.authorityOf(lead)!
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(session),
    role,
    epoch: authority.epoch,
  }
}

/** Delegate, commit at the boundary and record the native start receipt. */
async function delegateAndStart(world: Mounted, lead: string, seed: string): Promise<{ activationId: string; sessionId: string; batchId: string }> {
  const actor = leadActor(world, lead)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'batch ' + seed },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation(seed, lead),
  })
  const boundary = await world.coordinator.resolveBoundary({
    leadSessionId: actor.leadSessionId,
    handoffId: acceptance.handoffId,
    success: true,
    reason: null,
  })
  if (boundary.kind !== 'start-activation') throw new Error('expected a start activation')
  expect(world.coordinator.markStartSentSync(boundary.plan.activationId)).not.toBeNull()
  await world.coordinator.activationStarted({
    leadSessionId: actor.leadSessionId,
    activationId: boundary.plan.activationId,
    receipt: 'receipt-' + seed,
  })
  return {
    activationId: String(acceptance.activation!.activationId),
    sessionId: String(acceptance.activation!.sessionId),
    batchId: String(acceptance.batchId!),
  }
}

/** A Sidekick handoff command identity. */
function sidekickOperation(seed: string, lead: string, session: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: lead, sourceSessionId: session, rootCallId: 'sk-root-' + seed, callId: 'sk-call-' + seed }),
    payloadHash: hashPayload({ seed, session }),
    rootCallId: 'sk-root-' + seed,
    callId: 'sk-call-' + seed,
  }
}

/** Accept one lightweight batch with its synthesized exit criterion. */
function acceptMinimal(world: Mounted, lead: string, batchId: string, seed: string) {
  const actor = leadActor(world, lead)
  return world.coordinator.acceptBatch({
    actor,
    input: {
      batchId,
      expectedBatchRevision: 1,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the delegated batch was delivered and verified' }],
      note: 'looks good',
    },
    operationKey: deriveOperationKey({ kind: 'accept', leadSessionId: lead, sourceSessionId: lead, rootCallId: 'accept-root-' + seed, callId: 'accept-call-' + seed }),
    payloadHash: hashPayload({ batchId, seed }),
  })
}

/** Report a completion handoff and settle it into the Lead delivery. */
async function completeAndSettle(world: Mounted, lead: string, session: string, seed: string, continuation?: string): Promise<void> {
  const actor = actorFor(world, lead, session, 'sidekick')
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'complete', message: 'done ' + seed, ...continuation === undefined ? {} : { continuation: { prompt: continuation } } },
    route: {},
    context: sidekickOperation(seed, lead, session),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  expect(boundary.kind).toBe('none')
  const settlement = await world.coordinator.settleActivation({
    leadSessionId: actor.leadSessionId,
    activationId: actor.epoch === 0 ? brandAs<'ActivationId'>('never') : brandAs<'ActivationId'>(String(world.coordinator.snapshot(actor.leadSessionId).activations.at(-1)!.activationId)),
    report: 'closing output',
    stopReason: 'completed',
  })
  if (settlement.kind !== 'deliver-report') throw new Error('expected a report delivery')
  expect(world.coordinator.markReportSentSync(settlement.plan.effectId)).not.toBeNull()
  await world.coordinator.reportDelivered({ leadSessionId: actor.leadSessionId, effectId: settlement.plan.effectId, receipt: 'delivery-' + seed })
}

describe('unified native effect dispatch (E1)', () => {
  it('distinguishes refused, failed, cancelled and uncertain attempts', async () => {
    const events: string[] = []
    const base = <T, V>(overrides: Partial<EffectDispatch<T, V>>): EffectDispatch<T, V> => ({
      prepare: async () => { events.push('prepare'); return {} as T },
      finalize: () => { events.push('finalize'); return {} as V },
      invoke: async () => { events.push('invoke'); return { id: 'receipt' } },
      accepted: async () => { events.push('accepted') },
      failed: async () => { events.push('failed') },
      uncertain: async () => { events.push('uncertain') },
      ...overrides,
    })
    await expect(dispatchNativeEffect(base({ finalize: () => null }), new AbortController())).resolves.toBe('refused')
    await expect(dispatchNativeEffect(base({ prepare: async () => { throw new Error('no dependency') } }), new AbortController())).resolves.toBe('failed')
    await expect(dispatchNativeEffect(base({ invoke: async () => { throw new Error('seam rejected') } }), new AbortController())).resolves.toBe('failed')
    const controller = new AbortController()
    await expect(dispatchNativeEffect(base({
      prepare: async () => { controller.abort(); return {} as never },
    }), controller)).resolves.toBe('cancelled')
    await expect(dispatchNativeEffect(base({ accepted: async () => { throw new Error('receipt write failed') } }), new AbortController())).resolves.toBe('uncertain')
    expect(events).toContain('invoke')
  })

  it('cancels a preparation that was waiting on a dependency, without invoking the native seam', async () => {
    const invocations: string[] = []
    const controller = new AbortController()
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const attempt = dispatchNativeEffect<object, object>({
      prepare: async () => {
        // Models a dynamic import or Agent-handle lookup that is in flight when Stop arrives.
        await gate
        return {}
      },
      finalize: () => { invocations.push('finalize'); return {} },
      invoke: () => { invocations.push('invoke'); return Promise.resolve({ id: 'r' }) },
      accepted: async () => { invocations.push('accepted') },
      failed: async () => { invocations.push('failed') },
      uncertain: async () => { invocations.push('uncertain') },
    }, controller)
    controller.abort(new Error('stop'))
    release?.()
    const outcome = await attempt
    expect(outcome).toBe('cancelled')
    expect(invocations).toEqual([])
  })

  it('refuses the invocation when the final check withdraws authority after preparation', async () => {
    const invocations: string[] = []
    const outcome = await dispatchNativeEffect<object, object>({
      prepare: async () => ({}),
      // The domain froze between preparation and finalization: Stop, a stale
      // epoch or a lost owner all make this return null.
      finalize: () => null,
      invoke: () => { invocations.push('invoke'); return Promise.resolve({ id: 'r' }) },
      accepted: async () => { invocations.push('accepted') },
      failed: async () => { invocations.push('failed') },
      uncertain: async () => { invocations.push('uncertain') },
    }, new AbortController())
    expect(outcome).toBe('refused')
    expect(invocations).toEqual([])
  })

  it('runs finalize and invoke in one synchronous block', async () => {
    const order: string[] = []
    let microtaskRan = false
    const outcome = await dispatchNativeEffect<object, object>({
      prepare: async () => ({}),
      finalize: () => {
        order.push('finalize')
        queueMicrotask(() => { microtaskRan = true })
        return {}
      },
      invoke: () => {
        order.push('invoke')
        // A queued Stop microtask has not run between finalize and invoke.
        expect(microtaskRan).toBe(false)
        return Promise.resolve({ id: 'r' })
      },
      accepted: async () => { order.push('accepted') },
      failed: async () => { order.push('failed') },
      uncertain: async () => { order.push('uncertain') },
    }, new AbortController())
    expect(outcome).toBe('accepted')
    expect(order).toEqual(['finalize', 'invoke', 'accepted'])
  })
})

describe('activation handle registry (E1)', () => {
  it('keeps the newest Activation of one Session and releases incidents independently', async () => {
    const registry = new ActivationHandleRegistry()
    const firstController = new AbortController()
    let firstDisposed = 0
    const first = registry.register({ leadSessionId: 'lead', activationId: 'act-1', sessionId: 'sk', batchId: 'b1', epoch: 2, controller: firstController })
    first.bind(async () => { firstDisposed += 1 })
    await first.release()
    expect(firstDisposed).toBe(1)
    const secondController = new AbortController()
    const second = registry.register({ leadSessionId: 'lead', activationId: 'act-2', sessionId: 'sk', batchId: 'b1', epoch: 3, controller: secondController })
    // A late settlement of the first Activation must not release the second.
    await first.release()
    expect(registry.currentOf('sk')?.activationId).toBe('act-2')
    expect(registry.size).toBe(1)
    await second.release()
    expect(registry.size).toBe(0)
    expect(registry.currentOf('sk')).toBeUndefined()
  })

  it('aborts every handle of one domain with its own controller', async () => {
    const registry = new ActivationHandleRegistry()
    const controller = new AbortController()
    registry.register({ leadSessionId: 'lead', activationId: 'act-1', sessionId: 'sk', batchId: null, epoch: 1, controller })
    const seen: string[] = []
    await registry.abortDomain('lead', handle => { seen.push(handle.activationId) })
    expect(controller.signal.aborted).toBe(true)
    expect(seen).toEqual(['act-1'])
    expect(registry.size).toBe(0)
  })
})

describe('M3 collaboration lifecycle (E1)', () => {
  it('runs two Activations of one Sidekick through rework and terminates the batch on acceptance', async () => {
    const world = mount()
    const lead = 'lead-multi'
    const first = await delegateAndStart(world, lead, 'one')
    // Abnormal end of the first activation is recorded, not faked as success.
    const abnormal = await world.coordinator.settleActivation({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      activationId: brandAs<'ActivationId'>(first.activationId),
      report: '',
      stopReason: 'completed',
    })
    expect(abnormal.kind).toBe('none')
    let snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]!.status).toBe('awaiting-decision')
    expect(snapshot.activations[0]!.state).toBe('failed')

    // The Lead answers through the same batch: a resume Activation on the same Session.
    const leadActorAfter = leadActor(world, lead)
    const returnAcceptance = await world.coordinator.prepareHandoff({
      actor: leadActorAfter,
      input: { kind: 'return_to_batch', batchId: first.batchId, message: 'keep going' },
      route: {},
      context: operation('return', lead),
    })
    const boundary = await world.coordinator.resolveBoundary({ leadSessionId: leadActorAfter.leadSessionId, handoffId: returnAcceptance.handoffId, success: true, reason: null })
    expect(boundary.kind).toBe('resume-activation')
    if (boundary.kind !== 'resume-activation') throw new Error('expected resume')
    expect(String(boundary.plan.sessionId)).toBe(first.sessionId)
    expect(boundary.plan.handoffKind).toBe('return_to_batch')
    expect(world.coordinator.markResumeSentSync(boundary.plan.activationId)).not.toBeNull()
    await world.coordinator.activationStarted({ leadSessionId: leadActorAfter.leadSessionId, activationId: boundary.plan.activationId, receipt: 'resume-receipt' })

    await completeAndSettle(world, lead, first.sessionId, 'complete-1', 'CONTINUATION-FROM-M3')
    snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]!.status).toBe('awaiting-review')
    expect(snapshot.continuations.map(continuation => continuation.state)).toEqual(['valid'])
    expect(snapshot.activations).toHaveLength(2)
    expect(String(snapshot.activations[0]!.nativeSessionId)).toBe(String(snapshot.activations[1]!.nativeSessionId))

    // Acceptance is terminal and ends the Sidekick identity.
    const accepted = acceptMinimal(world, lead, first.batchId, 'multi')
    expect(accepted.status).toBe('accepted')
    expect(accepted.verdict).toBe('pass')
    snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    // The accepted batch can never resume its Sidekick.
    const currentActor = leadActor(world, lead)
    await expect(world.coordinator.prepareHandoff({
      actor: currentActor,
      input: { kind: 'rework', batchId: first.batchId, message: 'one more change' },
      route: {},
      context: operation('rework-terminal', lead),
    })).rejects.toThrow(/terminal|never resume|accepted/i)
  })

  it('creates a new Sidekick Session for every new batch and keeps the old one unreachable', async () => {
    const world = mount()
    const lead = 'lead-batches'
    const first = await delegateAndStart(world, lead, 'first')
    await completeAndSettle(world, lead, first.sessionId, 'first-complete')
    acceptMinimal(world, lead, first.batchId, 'batches')
    const second = await delegateAndStart(world, lead, 'second')
    expect(second.sessionId).not.toBe(first.sessionId)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches.map(batch => batch.status)).toEqual(['accepted', 'active'])
    expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(2)
    expect(snapshot.activations.filter(activation => String(activation.nativeSessionId) === second.sessionId)).toHaveLength(1)
  })

  it('abandons a reviewed batch without creating a replacement and revokes its continuation', async () => {
    const world = mount()
    const lead = 'lead-abandon'
    const first = await delegateAndStart(world, lead, 'abandon')
    await completeAndSettle(world, lead, first.sessionId, 'abandon-complete', 'CONTINUATION-TO-REVOKE')
    world.coordinator.abandonBatch({
      actor: leadActor(world, lead),
      input: { batchId: first.batchId, reason: 'wrong direction' },
    })
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.batches[0]!.status).toBe('abandoned')
    expect(snapshot.continuations[0]!.state).toBe('revoked')
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    expect(snapshot.activations).toHaveLength(1)
  })

  it('commits an accepted handoff exactly once at the safety boundary', async () => {
    const world = mount()
    const lead = 'lead-once'
    const actor = leadActor(world, lead)
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'single' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: operation('once', lead),
    })
    const first = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(first.kind).toBe('start-activation')
    const second = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
    expect(second.kind).toBe('none')
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead)).effects).toHaveLength(1)
  })

  it('freezes late settlements after Stop and never delivers a report', async () => {
    const world = mount()
    const lead = 'lead-stop-late'
    const first = await delegateAndStart(world, lead, 'late')
    // Commit a completion report but stop before the settlement delivery.
    const sidekick = actorFor(world, lead, first.sessionId, 'sidekick')
    const completion = await world.coordinator.prepareHandoff({
      actor: sidekick,
      input: { kind: 'complete', message: 'should not be delivered' },
      route: {},
      context: sidekickOperation('late-complete', lead, first.sessionId),
    })
    await world.coordinator.resolveBoundary({ leadSessionId: sidekick.leadSessionId, handoffId: completion.handoffId, success: true, reason: null })
    world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'user stop')
    const settlement = await world.coordinator.settleActivation({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      activationId: brandAs<'ActivationId'>(first.activationId),
      report: 'should not be delivered',
      stopReason: 'completed',
    })
    expect(settlement.kind).toBe('none')
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    // The journaled delivery intent never ran; the confirmed start effect
    // remains an objective record of the native call that did happen.
    expect(snapshot.effects.find(effect => effect.effectType === 'deliver-completion')!.state).toBe('failed')
    expect(snapshot.effects.find(effect => effect.effectType === 'start-activation')!.state).toBe('confirmed')
    expect(snapshot.collaboration?.phase).toBe('stopped')
    expect(snapshot.handoffs.find(handoff => handoff.kind === 'complete')!.phase).toBe('cancelled')
  })

  it('keeps the Lead identity across UserTasks, steering, completion and reload observations', () => {
    const world = mount()
    const lead = 'lead-identity'
    leadActor(world, lead)
    const coordinator = world.coordinator
    const task = coordinator.noteUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'first task',
    })
    expect(task).not.toBeNull()
    const steered = coordinator.noteUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'a correction in the same task',
    })
    expect(String(steered)).toBe(String(task))
    coordinator.completeUserTask({ actor: leadActor(world, lead), summary: 'delivered' })
    const second = coordinator.noteUserInput({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      text: 'second independent task',
    })
    expect(String(second)).not.toBe(String(task))
    // A valid native reload keeps the same domain and binding and creates nothing.
    expect(coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      preset: 'fusion',
      parentSessionId: undefined,
      source: 'resume',
      route: { provider: 'mock', model: 'mock-lead' },
    })).toBe('resumed')
    // A Session that is not the durable Lead is refused instead of fabricating one.
    expect(() => coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>('someone-else'),
      preset: 'fusion',
      parentSessionId: undefined,
      source: 'resume',
      route: undefined,
    })).toThrow()
    // A subagent can never become the Lead.
    expect(() => coordinator.observeLeadSession({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      preset: 'fusion',
      parentSessionId: 'lead',
      source: 'startup',
      route: undefined,
    })).toThrow()
    const snapshot = coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
    expect(snapshot.bindings.filter(binding => binding.role === 'lead')).toHaveLength(1)
    expect(snapshot.userTasks.map(userTask => userTask.status)).toEqual(['accepted', 'active'])
  })

  it('looks up the current Activation deterministically among history', () => {
    const world = mount()
    const lead = 'lead-current'
    leadActor(world, lead)
    const session = 'sk-current'
    // Insert two activations with opposite state priority through the public store.
    world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
      tx.insertActivation({
        leadSessionId: brandAs<'LeadSessionId'>(lead),
        activationId: brandAs<'ActivationId'>('act-newer-delivered'),
        nativeSessionId: brandAs<'NativeSessionId'>(session),
        sourceSessionId: brandAs<'NativeSessionId'>(lead),
        role: 'sidekick',
        strategy: 'fresh',
        route: { provider: 'mock', model: 'mock-model' },
        continuationId: null,
        userTaskId: null,
        batchId: null,
        handoffId: null,
        epoch: 1,
        state: 'delivered',
        createdAt: '2026-11-28T00:00:02.000Z',
        updatedAt: '2026-11-28T00:00:02.000Z',
      })
      tx.insertActivation({
        leadSessionId: brandAs<'LeadSessionId'>(lead),
        activationId: brandAs<'ActivationId'>('act-older-started'),
        nativeSessionId: brandAs<'NativeSessionId'>(session),
        sourceSessionId: brandAs<'NativeSessionId'>(lead),
        role: 'sidekick',
        strategy: 'resume',
        route: { provider: 'mock', model: 'mock-model' },
        continuationId: null,
        userTaskId: null,
        batchId: null,
        handoffId: null,
        epoch: 2,
        state: 'started',
        createdAt: '2026-11-28T00:00:01.000Z',
        updatedAt: '2026-11-28T00:00:01.000Z',
      })
    })
    expect(String(world.store.findActivationBySession(brandAs<'NativeSessionId'>(session))!.activationId)).toBe('act-older-started')
    expect(world.store.listActivationsBySession(brandAs<'NativeSessionId'>(session))).toHaveLength(2)
  })
})
describe('M7-GAP06 durable routing preference (E1)', () => {
  it('persists one role preference across a real database reopen', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'fusion-route-persist-'))
    try {
      const path = join(dir, 'state.sqlite')
      const first = FusionDatabase.open({ path })
      const firstStore = new FusionStore(first)
      const coordinator = new FusionCoordinator({ store: firstStore })
      coordinator.ensureLeadDomain(brandAs<'LeadSessionId'>('lead-route-persist'))
      const record = coordinator.setRouteOverride(brandAs<'LeadSessionId'>('lead-route-persist'), 'sidekick', {
        provider: 'mock',
        model: 'mock-sidekick-persisted',
        reasoningEffort: 'high',
      })
      expect(record.reasoningEffort).toBe('high')
      first.close()

      const second = FusionDatabase.open({ path })
      try {
        const secondStore = new FusionStore(second)
        const loaded = secondStore.getRouteOverride(brandAs<'LeadSessionId'>('lead-route-persist'), 'sidekick')
        expect(loaded).toMatchObject({ provider: 'mock', model: 'mock-sidekick-persisted', reasoningEffort: 'high' })
        expect(second.schemaVersion()).toBeGreaterThanOrEqual(8)
      } finally {
        second.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('M7-GAP01 Sidekick navigation never rewrites a terminal activation (E1)', () => {
  it('refuses to claim a failed activation and keeps its durable identity', async () => {
    const world = mount()
    const lead = brandAs<'LeadSessionId'>('lead-claim-terminal')
    world.coordinator.ensureLeadDomain(lead)
    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead-claim-terminal'))
    world.coordinator.noteUserInput({ leadSessionId: lead, sessionId: brandAs<'NativeSessionId'>('lead-claim-terminal'), text: 'claim terminal task' })
    const authority = world.coordinator.authorityOf(lead)!
    const actor: TrustedActor = { leadSessionId: lead, sessionId: brandAs<'NativeSessionId'>('lead-claim-terminal'), role: 'lead', epoch: authority.epoch }
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'reserve a sidekick' },
      context: {
        operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: lead, sourceSessionId: brandAs<'NativeSessionId'>('lead-claim-terminal'), rootCallId: 'root-claim', callId: 'call-claim' }),
        payloadHash: hashPayload({ claim: true }),
      },
      route: { provider: 'mock', model: 'mock-sidekick' },
    })
    const boundary = await world.coordinator.resolveBoundary({ leadSessionId: lead, handoffId: acceptance.handoffId, success: true, reason: null })
    if (boundary.kind !== 'start-activation') throw new Error('expected start-activation')
    const sessionId = boundary.plan.sessionId
    await world.coordinator.activationStartFailed({ leadSessionId: lead, activationId: boundary.plan.activationId, reason: 'simulated terminal failure' })
    const before = world.coordinator.snapshot(lead).activations[0]!
    expect(before.state).toBe('failed')

    // Opening the historical Session is navigation, not an activation start.
    const claim = world.coordinator.claimSidekickSession({
      sessionId,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: lead,
      expectedPreset: 'fusion-sidekick',
      source: 'resume',
    })
    expect(claim).toBeUndefined()
    const after = world.coordinator.snapshot(lead).activations[0]!
    expect(after.state).toBe('failed')
    expect(String(after.activationId)).toBe(String(before.activationId))
    expect(String(after.nativeSessionId)).toBe(String(before.nativeSessionId))
  })
})
