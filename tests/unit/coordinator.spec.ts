import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId, type ModelRoute, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { assertBatchAcceptsActivation } from '../../packages/host/src/domain/handoff.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const mounted: Mounted[] = []

function mount(fault?: { point: string; fail: () => boolean }): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-coordinator-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const store = fault === undefined
    ? base
    : new FaultyStore(base, fault.point, fault.fail)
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

/** A store whose transaction body can fail at one named call, inside the real transaction. */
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

function ensureLead(mountedValue: Mounted, lead: string): TrustedActor {
  const coordinator = mountedValue.coordinator
  coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  const authority = coordinator.authorityOf(lead)!
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: authority.epoch,
  }
}

function operation(seed: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({
      kind: 'handoff',
      leadSessionId: 'lead',
      sourceSessionId: 'lead',
      rootCallId: 'root-' + seed,
      callId: 'call-' + seed,
    }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

function delegate(mountedValue: Mounted, actor: TrustedActor, seed: string, message = 'do the batch') {
  return mountedValue.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation(seed),
  })
}

describe('durable collaboration coordinator (E1)', () => {
  it('keeps two Lead Sessions permanently separate', async () => {
    const harness = mount()
    const actorA = ensureLead(harness, 'lead-a')
    const actorB = ensureLead(harness, 'lead-b')
    await harness.coordinator.communicate({
      actor: actorA,
      input: { content: 'A-CANARY' },
      operationKey: brandAs<'OperationKey'>('op-a'),
    })
    await harness.coordinator.communicate({
      actor: actorB,
      input: { content: 'B-CANARY' },
      operationKey: brandAs<'OperationKey'>('op-b'),
    })
    const snapshotA = harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a'))
    const snapshotB = harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-b'))
    expect(snapshotA.communications.map(record => record.content)).toEqual(['A-CANARY'])
    expect(snapshotB.communications.map(record => record.content)).toEqual(['B-CANARY'])
    expect(snapshotA.communications[0]!.leadSessionId).toBe('lead-a')
    // Stopping A never touches B.
    harness.coordinator.stop(brandAs<'NativeSessionId'>('lead-a'), 'user stop')
    expect(harness.coordinator.authorityOf('lead-a')?.phase).toBe('stopped')
    expect(harness.coordinator.authorityOf('lead-b')?.phase).toBe('lead-active')
    await expect(harness.coordinator.communicate({
      actor: actorB,
      input: { content: 'STILL-OPEN' },
      operationKey: brandAs<'OperationKey'>('op-b-2'),
    })).resolves.toMatchObject({ seq: 2 })
  })

  it('reserves a Sidekick Session before the child exists and rejects a wrong identity claim', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    const acceptance = await delegate(harness, actor, 'one', 'implement it')
    const activation = acceptance.activation!
    expect(String(activation.sessionId)).toMatch(/^sk-\d+$/)
    expect(harness.coordinator.bindingOf(String(activation.sessionId))?.role).toBe('sidekick')
    // A child claiming the reserved id with the wrong parent is refused and its
    // activation is terminally failed.
    const refused = harness.coordinator.claimSidekickSession({
      sessionId: activation.sessionId,
      sessionPreset: 'fusion-sidekick',
      parentSessionId: 'some-other-session',
      expectedPreset: 'fusion-sidekick',
      source: 'startup',
    })
    expect(refused).toBeUndefined()
    const snapshot = harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a'))
    expect(snapshot.activations[0]!.state).toBe('failed')
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
    const rejected = snapshot.audit.find(event => event.eventType === 'activation.identity-rejected')
    expect(rejected).toBeDefined()
    // The reserved Session can only ever resolve into its own domain.
    ensureLead(harness, 'lead-b')
    expect(harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-b')).bindings).toHaveLength(1)
    expect(harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-b')).activations).toHaveLength(0)
    const binding = harness.coordinator.bindingOf(String(activation.sessionId))!
    expect(binding.leadSessionId).toBe('lead-a')
  })

  it('refuses an unbound Session and a role disagreement', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    await expect(harness.coordinator.communicate({
      actor: { leadSessionId: actor.leadSessionId, sessionId: brandAs<'NativeSessionId'>('intruder'), role: 'lead', epoch: actor.epoch },
      input: { content: 'NO' },
      operationKey: brandAs<'OperationKey'>('op-intruder'),
    })).rejects.toThrow(/not bound/)
    await expect(harness.coordinator.communicate({
      actor: { ...actor, role: 'sidekick' },
      input: { content: 'NO' },
      operationKey: brandAs<'OperationKey'>('op-role'),
    })).rejects.toThrow(/bound as lead/)
  })

  it('deduplicates a repeated native operation and rejects a conflicting payload', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    const key = brandAs<'OperationKey'>('op-same')
    const first = await harness.coordinator.communicate({ actor, input: { content: 'SEMANTIC' }, operationKey: key })
    const second = await harness.coordinator.communicate({ actor, input: { content: 'SEMANTIC' }, operationKey: key })
    expect(second).toEqual(first)
    expect(harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a')).communications).toHaveLength(1)
    await expect(harness.coordinator.communicate({
      actor,
      input: { content: 'DIFFERENT' },
      operationKey: key,
    })).rejects.toThrow(/different payload/)
    // A different real call with the same semantic content is allowed.
    await harness.coordinator.communicate({ actor, input: { content: 'SEMANTIC' }, operationKey: brandAs<'OperationKey'>('op-other') })
    expect(harness.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a')).communications).toHaveLength(2)
  })

  it('commits a handoff atomically at the safety boundary and transfers ownership with the epoch', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    const acceptance = await delegate(harness, actor, 'two', 'implement it')
    const before = harness.coordinator.authorityOf('lead-a')!
    expect(before.phase).toBe('handoff-pending')
    expect(before.ownerSessionId).toBeNull()

    const outcome = await harness.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: true,
      reason: null,
    })
    expect(outcome.kind).toBe('start-activation')
    if (outcome.kind !== 'start-activation') throw new Error('expected an activation plan')
    const after = harness.coordinator.authorityOf('lead-a')!
    expect(after.phase).toBe('sidekick-active')
    expect(after.ownerSessionId).toBe(String(acceptance.activation!.sessionId))
    expect(after.epoch).toBe(before.epoch + 1)

    const snapshot = harness.coordinator.snapshot(actor.leadSessionId)
    const handoff = snapshot.handoffs[0]!
    expect(handoff.phase).toBe('committed')
    expect(handoff.epoch).toBe(after.epoch)
    const effect = snapshot.effects.find(entry => entry.effectType === 'start-activation')!
    expect(effect.state).toBe('intended')
    expect(effect.expectedEpoch).toBe(after.epoch)
    expect(snapshot.activations[0]!.state).toBe('starting')
    const auditTypes = snapshot.audit.map(event => event.eventType)
    expect(auditTypes).toEqual(expect.arrayContaining(['collaboration.created', 'handoff.prepared', 'handoff.committed', 'activation.intended']))

    // The start effect is marked sent before the native call and confirmed by
    // its receipt; only then is the handoff delivered.
    const prepared = await harness.coordinator.prepareActivationStart({ leadSessionId: actor.leadSessionId, activationId: acceptance.activation!.activationId })
    expect(prepared).not.toBeNull()
    const plan = harness.coordinator.markStartSentSync(acceptance.activation!.activationId)
    expect(plan).not.toBeNull()
    expect(plan!.expectedEpoch).toBe(after.epoch)
    expect(harness.coordinator.snapshot(actor.leadSessionId).effects.find(entry => entry.effectId === plan!.effectId)!.state).toBe('sent')
    await harness.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: plan!.activationId, receipt: 'native-receipt-1' })
    const committed = harness.coordinator.snapshot(actor.leadSessionId)
    expect(committed.effects.find(entry => entry.effectId === plan!.effectId)!.state).toBe('confirmed')
    expect(committed.handoffs[0]!.phase).toBe('delivered')
    expect(committed.activations[0]!.state).toBe('started')
  })

  it('rejects a handoff whose outer program failed and restores the source owner', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    const acceptance = await delegate(harness, actor, 'three')
    const outcome = await harness.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: false,
      reason: 'the source program failed',
    })
    expect(outcome.kind).toBe('none')
    const snapshot = harness.coordinator.snapshot(actor.leadSessionId)
    expect(snapshot.handoffs[0]!.phase).toBe('rejected')
    expect(snapshot.activations[0]!.state).toBe('cancelled')
    expect(snapshot.effects).toHaveLength(0)
    expect(snapshot.batches).toHaveLength(1)
    expect(snapshot.batches[0]!.status).toBe('cancelled')
    const authority = harness.coordinator.authorityOf('lead-a')!
    expect(authority.phase).toBe('lead-active')
    expect(authority.ownerSessionId).toBe('lead-a')
    // No target was started, and the reserved binding is not live.
    expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('ended')
  })

  it('refuses a stale epoch and a stopped domain', async () => {
    const harness = mount()
    const actor = ensureLead(harness, 'lead-a')
    const acceptance = await delegate(harness, actor, 'four')
    await harness.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: true,
      reason: null,
    })
    const sidekickSessionId = acceptance.activation!.sessionId
    // The Lead actor still carries the pre-handoff epoch.
    await expect(harness.coordinator.communicate({
      actor,
      input: { content: 'STALE' },
      operationKey: brandAs<'OperationKey'>('op-stale'),
    })).rejects.toThrow(/epoch/)

    harness.coordinator.stop(brandAs<'NativeSessionId'>('lead-a'), 'stop now')
    const stopped = harness.coordinator.authorityOf('lead-a')!
    expect(stopped.stopRequested).toBe(true)
    expect(stopped.phase).toBe('stopped')
    expect(stopped.ownerSessionId).toBeNull()
    expect(harness.coordinator.stop(brandAs<'NativeSessionId'>('lead-a'), 'again').alreadyStopped).toBe(true)
    const sidekickActor: TrustedActor = {
      leadSessionId: actor.leadSessionId,
      sessionId: sidekickSessionId,
      role: 'sidekick',
      epoch: stopped.epoch,
    }
    await expect(harness.coordinator.communicate({
      actor: sidekickActor,
      input: { content: 'AFTER-STOP' },
      operationKey: brandAs<'OperationKey'>('op-after-stop'),
    })).rejects.toThrow(/stopped/)
  })

  it('never lets a terminal batch resume its Sidekick', () => {
    const base = {
      leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
      batchId: brandAs<'BatchId'>('batch-1'),
      userTaskId: brandAs<'UserTaskId'>('ut-1'),
      planRevision: 0,
      revision: 1,
      objective: 'x',
      constraints: [],
      criteria: [],
      taskIds: [],
      sidekickSessionId: null,
      createdAt: 'now',
      updatedAt: 'now',
    }
    for (const status of ['delegating', 'active', 'rework', 'awaiting-decision', 'awaiting-review'] as const) {
      expect(() => assertBatchAcceptsActivation({ ...base, status })).not.toThrow()
    }
    for (const status of ['accepted', 'abandoned', 'cancelled'] as const) {
      expect(() => assertBatchAcceptsActivation({ ...base, status })).toThrow(/never resume/)
    }
  })

  it('rolls back a partially written handoff commit inside the real SQLite transaction', async () => {
    let failNext = false
    const harness = mount({ point: 'insertEffect', fail: () => failNext })
    const actor = ensureLead(harness, 'lead-a')
    const acceptance = await delegate(harness, actor, 'atomic')
    const before = harness.coordinator.snapshot(actor.leadSessionId)
    failNext = true
    await expect(harness.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: true,
      reason: null,
    })).rejects.toThrow(/injected transaction failure/)
    const after = harness.coordinator.snapshot(actor.leadSessionId)
    // Handoff, owner, epoch, activation, effect and audit are all unchanged.
    expect(after.handoffs[0]!.phase).toBe('prepared')
    expect(after.activations[0]!.state).toBe('prepared')
    expect(after.effects).toHaveLength(0)
    expect(after.collaboration!.phase).toBe('handoff-pending')
    expect(after.collaboration!.epoch).toBe(before.collaboration!.epoch)
    expect(after.audit.map(event => event.eventType)).not.toContain('handoff.committed')
    failNext = false
    const outcome = await harness.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: true,
      reason: null,
    })
    expect(outcome.kind).toBe('start-activation')
  })

  it('rolls back a communication when its audit write fails', async () => {
    let failNext = false
    const harness = mount({ point: 'insertAuditEvent', fail: () => failNext })
    const actor = ensureLead(harness, 'lead-a')
    failNext = true
    await expect(harness.coordinator.communicate({
      actor,
      input: { content: 'LOST' },
      operationKey: brandAs<'OperationKey'>('op-audit'),
    })).rejects.toThrow(/injected transaction failure/)
    const snapshot = harness.coordinator.snapshot(actor.leadSessionId)
    expect(snapshot.communications).toHaveLength(0)
    expect(snapshot.audit.filter(event => event.eventType === 'communication.recorded')).toHaveLength(0)
    failNext = false
    await expect(harness.coordinator.communicate({
      actor,
      input: { content: 'KEPT' },
      operationKey: brandAs<'OperationKey'>('op-audit'),
    })).resolves.toMatchObject({ seq: 1 })
  })
})

describe('first-initialization durable boundaries', () => {
  it('fails closed without intent, detects duplicate initialization, and commits completion atomically', () => {
    const mountedValue = mount()
    const coordinator = mountedValue.coordinator
    const sidekick = { provider: 'mock', model: 'mock-sidekick' }
    const complete = (lead: string, routes: { readonly lead?: ModelRoute; readonly sidekick: ModelRoute }) => coordinator.completeLeadSessionInitialization(
      brandAs<'NativeSessionId'>(lead),
      routes,
      { leadProvenance: 'unit-test' },
    )

    expect(() => complete('lead-no-intent', { sidekick })).toThrow(/no durable initialization intent/)

    coordinator.beginLeadSessionInitialization(brandAs<'NativeSessionId'>('lead-duplicate'), {
      explicitSidekick: sidekick,
      leadIsDeploymentDefault: false,
    })
    expect(() => coordinator.beginLeadSessionInitialization(brandAs<'NativeSessionId'>('lead-duplicate'), {
      explicitSidekick: sidekick,
      leadIsDeploymentDefault: false,
    })).toThrow(/already has a durable collaboration domain/)

    coordinator.beginLeadSessionInitialization(brandAs<'NativeSessionId'>('lead-bad-binding'), {
      explicitSidekick: sidekick,
      leadIsDeploymentDefault: false,
    })
    mountedValue.database.prepare("UPDATE role_bindings SET role = 'sidekick' WHERE lead_session_id = ? AND native_session_id = ?").run('lead-bad-binding', 'lead-bad-binding')
    expect(() => complete('lead-bad-binding', { sidekick })).toThrow(/no durable Lead binding/)

    for (const [lead, routes] of [
      ['lead-no-effective-lead', { sidekick }],
      ['lead-providerless-route', { lead: { model: 'mock-lead' } as ModelRoute, sidekick }],
      ['lead-modelless-route', { lead: { provider: 'mock' } as ModelRoute, sidekick }],
    ] as const) {
      coordinator.beginLeadSessionInitialization(brandAs<'NativeSessionId'>(lead), {
        explicitSidekick: sidekick,
        leadIsDeploymentDefault: false,
      })
      complete(lead, routes)
      const snapshot = coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
      expect(snapshot.audit.some(event => event.eventType === 'route.initialization-completed')).toBe(true)
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>(lead), 'lead')).toBeUndefined()
      expect(coordinator.routeOverrideOf(brandAs<'LeadSessionId'>(lead), 'sidekick')).toMatchObject(sidekick)
    }
  })
})
