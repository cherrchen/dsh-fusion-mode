import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import type { RecoveryReport } from '../../packages/host/src/infrastructure/persistence/sqlite/recovery.ts'

interface World {
  readonly dir: string
  readonly path: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const worlds: World[] = []

function openWorld(path?: string): World {
  const dir = path === undefined ? mkdtempSync(join(tmpdir(), 'fusion-restart-')) : undefined
  const dbPath = path ?? join(dir!, 'state.sqlite')
  const database = FusionDatabase.open({ path: dbPath })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const world = { dir: dir ?? join(dbPath, '..'), path: dbPath, database, store, coordinator }
  worlds.push(world)
  return world
}

function closeWorld(world: World): void {
  try {
    world.database.close()
  } finally {
    const index = worlds.indexOf(world)
    if (index >= 0) worlds.splice(index, 1)
    if (world.dir.startsWith(tmpdir())) rmSync(world.dir, { recursive: true, force: true })
  }
}

afterEach(() => {
  while (worlds.length > 0) {
    const world = worlds.pop()!
    try {
      world.database.close()
    } catch {
      // already closed
    }
    rmSync(world.dir, { recursive: true, force: true })
  }
})

function leadActor(coordinator: FusionCoordinator, lead: string): TrustedActor {
  coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: coordinator.authorityOf(lead)!.epoch,
  }
}

function handoffKey(lead: string, root: string): OperationKey {
  return deriveOperationKey({ kind: 'handoff', leadSessionId: lead, sourceSessionId: lead, rootCallId: root, callId: root + ':ptc:1' })
}

describe('durable persistence, restart and recovery (E1)', () => {
  it('keeps identities independent even when two domains reuse the same native call ids', async () => {
    const world = openWorld()
    const actorA = leadActor(world.coordinator, 'lead-a')
    const actorB = leadActor(world.coordinator, 'lead-b')
    const keyA = handoffKey('lead-a', 'root-same')
    const keyB = handoffKey('lead-b', 'root-same')
    expect(String(keyA)).not.toBe(String(keyB))
    const acceptanceA = await world.coordinator.prepareHandoff({
      actor: actorA,
      input: { kind: 'delegate', strategy: 'fresh', message: 'A batch' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: keyA, payloadHash: hashPayload('a'), rootCallId: 'root-same', callId: 'root-same:ptc:1' },
    })
    const acceptanceB = await world.coordinator.prepareHandoff({
      actor: actorB,
      input: { kind: 'delegate', strategy: 'fresh', message: 'B batch' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: keyB, payloadHash: hashPayload('b'), rootCallId: 'root-same', callId: 'root-same:ptc:1' },
    })
    expect(String(acceptanceA.handoffId)).not.toBe(String(acceptanceB.handoffId))
    const snapshotA = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a'))
    const snapshotB = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-b'))
    expect(snapshotA.handoffs).toHaveLength(1)
    expect(snapshotB.handoffs).toHaveLength(1)
    expect(String(snapshotA.handoffs[0]!.leadSessionId)).toBe('lead-a')
    expect(String(snapshotB.handoffs[0]!.leadSessionId)).toBe('lead-b')
    // A reserved Sidekick Session id is unique across the whole database.
    const reserved = String(acceptanceA.activation!.sessionId)
    expect(world.store.findActivationBySession(brandAs<'NativeSessionId'>(reserved))!.leadSessionId).toBe('lead-a')
    expect(() => world.store.transaction(brandAs<'LeadSessionId'>('lead-b'), tx => {
      tx.insertRoleBinding({
        leadSessionId: brandAs<'LeadSessionId'>('lead-b'),
        nativeSessionId: brandAs<'NativeSessionId'>(reserved),
        role: 'sidekick',
        userTaskId: null,
        batchId: null,
        activationId: null,
        route: { provider: 'mock', model: 'mock-sidekick' },
        lifecycle: 'created',
        boundAt: 'now',
        endedAt: null,
      })
    })).toThrow()
  })

  it('replays the same native operation idempotently after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-idempotent-'))
    const path = join(dir, 'state.sqlite')
    let world = openWorld(path)
    const actor = leadActor(world.coordinator, 'lead-a')
    const operationKey = brandAs<'OperationKey'>('stable-operation')
    const first = await world.coordinator.communicate({ actor, input: { content: 'SURVIVES' }, operationKey })
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'batch' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: handoffKey('lead-a', 'root-restart'), payloadHash: hashPayload('batch'), rootCallId: 'root-restart', callId: 'root-restart:ptc:1' },
    })
    const handoffCount = world.coordinator.snapshot(actor.leadSessionId).handoffs.length
    world.database.close()
    worlds.splice(worlds.indexOf(world), 1)

    world = openWorld(path)
    const report = world.coordinator.recover()
    expect(report.scanned).toBe(1)
    const restartedActor: TrustedActor = {
      leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
      sessionId: brandAs<'NativeSessionId'>('lead-a'),
      role: 'lead',
      epoch: world.coordinator.authorityOf('lead-a')!.epoch,
    }
    // A pre-restart intent is rejected, so the Lead may delegate again; the
    // original native operation replays to the same committed acceptance.
    const replay = await world.coordinator.communicate({ actor: restartedActor, input: { content: 'SURVIVES' }, operationKey })
    expect(replay).toEqual(first)
    expect(world.coordinator.snapshot(actor.leadSessionId).communications).toHaveLength(1)
    const acceptanceReplay = await world.coordinator.prepareHandoff({
      actor: restartedActor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'batch' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: handoffKey('lead-a', 'root-restart'), payloadHash: hashPayload('batch'), rootCallId: 'root-restart', callId: 'root-restart:ptc:1' },
    })
    expect(acceptanceReplay.handoffId).toBe(acceptance.handoffId)
    expect(world.coordinator.snapshot(actor.leadSessionId).handoffs).toHaveLength(handoffCount)
    // Different payload under the same key stays a conflict across restarts.
    await expect(world.coordinator.communicate({
      actor: restartedActor,
      input: { content: 'CHANGED' },
      operationKey,
    })).rejects.toThrow(/different payload/)
    closeWorld(world)
  })

  it('recovers a clean lead domain without inventing uncertainty', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-clean-'))
    const path = join(dir, 'state.sqlite')
    let world = openWorld(path)
    const actor = leadActor(world.coordinator, 'lead-a')
    await world.coordinator.communicate({ actor, input: { content: 'CLEAN' }, operationKey: brandAs<'OperationKey'>('clean-op') })
    const before = world.coordinator.authorityOf('lead-a')!
    world.database.close()
    worlds.splice(worlds.indexOf(world), 1)

    world = openWorld(path)
    const report: RecoveryReport = world.coordinator.recover()
    expect(report.uncertain).toBe(0)
    expect(report.clean).toBe(1)
    const after = world.coordinator.authorityOf('lead-a')!
    expect(after.phase).toBe('lead-active')
    expect(after.ownerSessionId).toBe('lead-a')
    expect(after.epoch).toBe(before.epoch)
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a')).communications).toHaveLength(1)
    closeWorld(world)
  })

  it('freezes a domain that restarted between the native send and its receipt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-uncertain-'))
    const path = join(dir, 'state.sqlite')
    let world = openWorld(path)
    const actor = leadActor(world.coordinator, 'lead-a')
    const acceptance = await world.coordinator.prepareHandoff({
      actor,
      input: { kind: 'delegate', strategy: 'fresh', message: 'start then crash' },
      route: { provider: 'mock', model: 'mock-sidekick' },
      context: { operationKey: handoffKey('lead-a', 'root-uncertain'), payloadHash: hashPayload('x'), rootCallId: 'root-uncertain', callId: 'root-uncertain:ptc:1' },
    })
    const boundary = await world.coordinator.resolveBoundary({
      leadSessionId: actor.leadSessionId,
      handoffId: acceptance.handoffId,
      success: true,
      reason: null,
    })
    expect(boundary.kind).toBe('start-activation')
    if (boundary.kind !== 'start-activation') throw new Error('expected a start plan')
    // The write-ahead marker commits, then the process "dies" before the
    // native receipt can be recorded.
    await world.coordinator.prepareActivationStart({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId })
    expect(world.coordinator.markStartSentSync(boundary.plan.activationId)).not.toBeNull()
    world.database.close()
    worlds.splice(worlds.indexOf(world), 1)

    world = openWorld(path)
    const report = world.coordinator.recover()
    expect(report.scanned).toBe(1)
    expect(report.uncertain).toBe(1)
    const snapshot = world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a'))
    expect(snapshot.collaboration?.phase).toBe('uncertain')
    expect(snapshot.collaboration?.ownerSessionId).toBeNull()
    expect(snapshot.effects.find(effect => effect.effectType === 'start-activation')!.state).toBe('uncertain')
    expect(snapshot.handoffs[0]!.phase).toBe('uncertain')
    const authority = world.coordinator.authorityOf('lead-a')!
    expect(authority.stopRequested).toBe(false)
    // No replay: nothing was re-sent and no second activation was created.
    expect(snapshot.activations).toHaveLength(1)
    expect(snapshot.effects).toHaveLength(1)
    // A business command is refused while the domain is frozen.
    await expect(world.coordinator.communicate({
      actor: { leadSessionId: brandAs<'LeadSessionId'>('lead-a'), sessionId: brandAs<'NativeSessionId'>('lead-a'), role: 'lead', epoch: authority.epoch },
      input: { content: 'NO' },
      operationKey: brandAs<'OperationKey'>('frozen-op'),
    })).rejects.toThrow(/uncertain/)
    // A trusted user Stop still applies and is idempotent afterwards.
    const stopped = world.coordinator.stop(brandAs<'NativeSessionId'>('lead-a'), 'user stop after recovery')
    expect(stopped.persisted).toBe(true)
    expect(world.coordinator.authorityOf('lead-a')!.phase).toBe('stopped')
    closeWorld(world)
  })

  it('keeps a durable Stop latch across a restart and never revives the task', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-stopped-'))
    const path = join(dir, 'state.sqlite')
    let world = openWorld(path)
    leadActor(world.coordinator, 'lead-a')
    world.coordinator.stop(brandAs<'NativeSessionId'>('lead-a'), 'user stop')
    world.database.close()
    worlds.splice(worlds.indexOf(world), 1)

    world = openWorld(path)
    const report = world.coordinator.recover()
    expect(report.stopped).toBe(1)
    const authority = world.coordinator.authorityOf('lead-a')!
    expect(authority.stopRequested).toBe(true)
    expect(authority.phase).toBe('stopped')
    expect(authority.ownerSessionId).toBeNull()
    // No activation and no model wake can be manufactured by recovery.
    expect(world.coordinator.snapshot(brandAs<'LeadSessionId'>('lead-a')).activations).toHaveLength(0)
    closeWorld(world)
  })

  it('freezes pending and resolving approvals as uncertain during startup recovery', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-approval-recovery-'))
    const path = join(dir, 'state.sqlite')
    let world = openWorld(path)
    leadActor(world.coordinator, 'lead-a')
    const approval = (suffix: string, state: 'pending' | 'resolving' | 'allowed') => ({
      leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
      approvalId: 'approval-' + suffix,
      nativeRequestId: 'request-' + suffix,
      requestSeq: null,
      nativeApprovalId: 'native-' + suffix,
      activationId: null,
      toolName: 'bash',
      callId: 'call-' + suffix,
      nativeTurn: null,
      sourceSessionId: brandAs<'NativeSessionId'>('sk-approval'),
      role: 'sidekick' as const,
      userTaskId: null,
      batchId: null,
      epoch: world.coordinator.authorityOf('lead-a')!.epoch,
      operationFingerprint: 'fingerprint-' + suffix,
      operationSummary: 'bash | command: probe ' + suffix,
      state,
      title: 'approval ' + suffix,
      summary: 'approval probe ' + suffix,
      createdAt: '2026-01-01T00:00:00.000Z',
      stateUpdatedAt: '2026-01-01T00:00:00.000Z',
      decisionCommandId: null,
      decidedAt: null,
    })
    world.store.transaction(brandAs<'LeadSessionId'>('lead-a'), tx => {
      tx.insertApproval(approval('pending', 'pending'))
      tx.insertApproval(approval('resolving', 'resolving'))
      tx.insertApproval(approval('settled', 'allowed'))
    })
    world.database.close()
    worlds.splice(worlds.indexOf(world), 1)

    world = openWorld(path)
    world.coordinator.recover()
    const approvals = world.store.transaction(brandAs<'LeadSessionId'>('lead-a'), tx => ['approval-pending', 'approval-resolving', 'approval-settled'].map(id => tx.approval(id)!))
    const states = new Map(approvals.map(record => [record.approvalId, record.state]))
    expect(states.get('approval-pending')).toBe('uncertain')
    expect(states.get('approval-resolving')).toBe('uncertain')
    expect(states.get('approval-settled')).toBe('allowed')
    expect(approvals.filter(record => record.state === 'pending' || record.state === 'resolving')).toHaveLength(0)
    closeWorld(world)
  })

})