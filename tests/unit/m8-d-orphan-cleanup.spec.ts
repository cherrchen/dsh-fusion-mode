/**
 * M8-D user-authorized orphan artifact cleanup domain tests.
 *
 * These tests run the real coordinator, SQLite journal and content-addressed
 * artifact store. They prove that deletion is possible only after a durable
 * digest-bound preview and an exact trusted user confirmation, that protected
 * references and changed files survive, and that a crash after the execution
 * intent is reconciled without replaying or widening the authorized file set.
 *
 * @module tests/unit/m8-d-orphan-cleanup
 */

import { existsSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { access, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId, type OperationKey } from '../../packages/contracts/src/index.ts'
import {
  cleanupDomainRefusals,
  cleanupPreviewCommandId,
  cleanupPreviewForCommand,
  cleanupPreviewOfDetail,
  cleanupTerminalOfEvents,
  errorTextOf,
  FusionCoordinator,
  openCleanupIntents,
} from '../../packages/host/src/coordinator.ts'
import type { ControlCommandRequest, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import {
  ArtifactStore,
  ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
  artifactRootForDomain,
  type StoredArtifact,
} from '../../packages/host/src/infrastructure/artifacts/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore, FusionTransaction } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const CLEANUP_PREVIEW_EVENT = 'cleanup.orphan-artifacts.previewed'
const CLEANUP_INTENT_EVENT = 'cleanup.orphan-artifacts.execution-intent'
const CLEANUP_COMPLETED_EVENT = 'cleanup.orphan-artifacts.execution-completed'
const CLEANUP_FAILED_EVENT = 'cleanup.orphan-artifacts.execution-failed'
const CLEANUP_EVENTS = [CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT, CLEANUP_COMPLETED_EVENT, CLEANUP_FAILED_EVENT]

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
  readonly terminalFault: { armed: boolean; readonly eventTypes?: readonly string[]; readonly error?: unknown }
  readonly deletionFaults: Map<string, FailAfterFirstDeletionStore>
}

const mounted: Mounted[] = []

/** A store whose first terminal cleanup audit write is lost with the transaction, as in a Host crash. */
class CleanupTerminalFaultStore extends FusionStore {
  constructor(private readonly base: FusionStore, private readonly fault: { armed: boolean; readonly eventTypes?: readonly string[]; readonly error?: unknown }) {
    super(base.db)
  }

  override transaction<T>(leadSessionId: LeadSessionId, body: (tx: FusionTransaction) => T): T {
    return this.base.transaction(leadSessionId, tx => {
      const wrapped = new Proxy(tx, {
        get: (target, property, receiver) => {
          const value = Reflect.get(target, property, receiver) as unknown
          if (typeof value === 'function' && property === 'insertAuditEvent') {
            return (record: { readonly eventType: string }) => {
              const eventTypes = this.fault.eventTypes ?? [CLEANUP_COMPLETED_EVENT, CLEANUP_FAILED_EVENT]
              if (this.fault.armed && eventTypes.includes(record.eventType)) {
                this.fault.armed = false
                if (this.fault.error !== undefined) throw this.fault.error
                throw new Error('injected cleanup terminal-audit crash')
              }
              return (value as (entry: unknown) => unknown).call(target, record)
            }
          }
          return value
        },
      })
      return body(wrapped)
    })
  }
}

/** An artifact store that deletes its first candidate and fails before deleting the second. */
class FailAfterFirstDeletionStore extends ArtifactStore {
  private attempts = 0

  override deleteOrphanCandidateSync(candidate: Parameters<ArtifactStore['deleteOrphanCandidateSync']>[0]): 'deleted' | 'missing' | 'changed' {
    if (this.attempts === 1) {
      this.attempts += 1
      throw new Error('injected crash during the second candidate deletion')
    }
    const outcome = super.deleteOrphanCandidateSync(candidate)
    this.attempts += 1
    return outcome
  }
}

function mount(options: {
  readonly terminalFault?: boolean | { readonly eventTypes?: readonly string[]; readonly error?: unknown }
  readonly failAfterFirstDeletion?: boolean
  readonly artifactStoreOf?: (leadSessionId: LeadSessionId, root: string) => ArtifactStore
} = {}): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m8d-cleanup-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const base = new FusionStore(database)
  const terminalFault = typeof options.terminalFault === 'object'
    ? { armed: true, ...options.terminalFault }
    : { armed: options.terminalFault === true }
  const store = options.terminalFault === true || typeof options.terminalFault === 'object' ? new CleanupTerminalFaultStore(base, terminalFault) : base
  const deletionFaults = new Map<string, FailAfterFirstDeletionStore>()
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
    artifactRootOf: leadSessionId => artifactRootForDomain(join(dir, 'state.sqlite'), String(leadSessionId)),
    artifactStoreOf: (leadSessionId, root) => {
      if (options.failAfterFirstDeletion === true) {
        const key = String(leadSessionId)
        const existing = deletionFaults.get(key)
        if (existing !== undefined) return existing
        const faulty = new FailAfterFirstDeletionStore({ root })
        deletionFaults.set(key, faulty)
        return faulty
      }
      return options.artifactStoreOf?.(leadSessionId, root) ?? new ArtifactStore({ root })
    },
  })
  const result = { dir, database, store, coordinator, terminalFault, deletionFaults }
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

function rawLeadActor(world: Mounted, lead: string): TrustedActor {
  world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

/**
 * Trusted control actor for a fully stopped and converged domain.
 *
 * Phase 1 destructive cleanup is intentionally unavailable while even a Lead
 * turn is active. Tests that exercise the deletion path therefore stop the
 * empty generation and settle its cancellation before previewing.
 */
function leadActor(world: Mounted, lead: string): TrustedActor {
  const actor = rawLeadActor(world, lead)
  world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'quiesce the empty test domain before destructive cleanup')
  world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
  return {
    ...actor,
    epoch: world.coordinator.authorityOf(lead)!.epoch,
  }
}

function control(seed: string, payload: unknown = seed): ControlCommandRequest {
  return { commandId: 'cmd-' + seed, payloadHash: hashPayload({ cleanupCommand: payload }) }
}

function conflicting(controlCommand: ControlCommandRequest): ControlCommandRequest {
  return { commandId: controlCommand.commandId, payloadHash: hashPayload({ conflicting: controlCommand.commandId }) }
}

function artifactRoot(world: Mounted, lead: string): string {
  return artifactRootForDomain(join(world.dir, 'state.sqlite'), lead)
}

function absoluteArtifactPath(root: string, relativePath: string): string {
  return join(root, ...relativePath.split('/'))
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function ageArtifact(root: string, artifact: StoredArtifact): Promise<void> {
  const old = new Date('2000-01-01T00:00:00.000Z')
  await utimes(absoluteArtifactPath(root, artifact.relativePath), old, old)
}

async function putAgedArtifact(root: string, text: string): Promise<StoredArtifact> {
  const artifact = await new ArtifactStore({ root }).put(new TextEncoder().encode(text), 'text/plain')
  await ageArtifact(root, artifact)
  return artifact
}

function referenceArtifact(world: Mounted, lead: string, artifact: StoredArtifact): void {
  world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
    tx.insertArtifact({
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      artifactId: artifact.artifactId,
      contentHash: artifact.contentHash,
      bytes: artifact.bytes,
      relativePath: artifact.relativePath,
      mediaType: artifact.mediaType,
      state: artifact.state,
      createdAt: new Date().toISOString(),
    })
  })
}

function cleanupEvents(world: Mounted, lead: string): readonly { readonly eventType: string; readonly detail: unknown }[] {
  return world.store.listAuditEvents(brandAs<'LeadSessionId'>(lead)).filter(event => CLEANUP_EVENTS.includes(event.eventType))
}

function insertCleanupAudit(world: Mounted, lead: string, eventType: string, detail: unknown): void {
  world.store.transaction(brandAs<'LeadSessionId'>(lead), tx => {
    ;(world.coordinator as unknown as { appendAudit(tx: FusionTransaction, type: string, actor: null, handoff: null, detail: unknown): void })
      .appendAudit(tx, eventType, null, null, detail)
  })
}

function op(seed: string, lead: string): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind: 'handoff', leadSessionId: lead, sourceSessionId: lead, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

async function startActiveSidekick(world: Mounted, lead: string, seed: string): Promise<void> {
  const actor = rawLeadActor(world, lead)
  const acceptance = await world.coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', message: 'execute ' + seed },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: op(seed, lead),
  })
  const boundary = await world.coordinator.resolveBoundary({ leadSessionId: actor.leadSessionId, handoffId: acceptance.handoffId, success: true, reason: null })
  if (boundary.kind !== 'start-activation') throw new Error('expected a Sidekick activation')
  world.coordinator.markStartSentSync(boundary.plan.activationId)
  await world.coordinator.activationStarted({ leadSessionId: actor.leadSessionId, activationId: boundary.plan.activationId, receipt: 'receipt-' + seed })
}

describe('M8-D user-authorized orphan artifact cleanup', () => {
  it('persists a digest-bound preview and deletes exactly the confirmed orphan while a referenced object survives', async () => {
    const world = mount()
    const lead = 'lead-cleanup-basic'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const referenced = await putAgedArtifact(root, 'protected evidence')
    const orphan = await putAgedArtifact(root, 'old orphan bytes')
    referenceArtifact(world, lead, referenced)

    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({
      actor,
      control: control('preview-basic'),
      olderThanMs: 1_000,
    })
    expect(preview.replayed).toBe(false)
    expect(preview.preview.candidates.map(candidate => candidate.relativePath)).toEqual([orphan.relativePath])
    expect(preview.preview.previewDigest).toMatch(/^[0-9a-f]{64}$/u)

    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: 'DELETE_EVERYTHING',
      control: control('confirm-basic'),
    })).rejects.toThrow(/DELETE_PREVIEWED_ORPHAN_ARTIFACTS/)
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)

    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-basic'),
    })
    expect(outcome).toMatchObject({ replayed: false, state: 'completed' })
    expect(outcome.result?.summary).toEqual({ deleted: 1, missing: 0, changed: 0, protected: 0 })
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(false)
    expect(await exists(absoluteArtifactPath(root, referenced.relativePath))).toBe(true)

    expect(cleanupEvents(world, lead).map(event => event.eventType)).toEqual([
      CLEANUP_PREVIEW_EVENT,
      CLEANUP_INTENT_EVENT,
      CLEANUP_COMPLETED_EVENT,
    ])
    const completed = cleanupEvents(world, lead).at(-1)?.detail as { result?: { outcomes?: readonly { relativePath: string; result: string }[] } }
    expect(completed.result?.outcomes).toEqual([{ relativePath: orphan.relativePath, result: 'deleted' }])
  })

  it('makes the preview command idempotent and rejects the same command id with a different payload', async () => {
    const world = mount()
    const lead = 'lead-cleanup-replay'
    const actor = leadActor(world, lead)
    await putAgedArtifact(artifactRoot(world, lead), 'orphan')
    const previewControl = control('preview-idempotent')
    const first = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: previewControl, olderThanMs: 1_000 })
    const second = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: previewControl, olderThanMs: 1_000 })
    expect(second.replayed).toBe(true)
    expect(second.preview.previewDigest).toBe(first.preview.previewDigest)
    expect(cleanupEvents(world, lead).filter(event => event.eventType === CLEANUP_PREVIEW_EVENT)).toHaveLength(1)
    await expect(world.coordinator.previewOrphanArtifactCleanupForDomain({
      actor,
      control: conflicting(previewControl),
      olderThanMs: 1_000,
    })).rejects.toThrow(/different payload/)
  })

  it('rejects a stale preview when a new authoritative reference appears before confirmation', async () => {
    const world = mount()
    const lead = 'lead-cleanup-stale'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'orphan later referenced')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-stale'), olderThanMs: 1_000 })
    referenceArtifact(world, lead, orphan)

    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-stale'),
    })).rejects.toThrow(/reference set changed/)
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)
    expect(cleanupEvents(world, lead).some(event => event.eventType === CLEANUP_INTENT_EVENT)).toBe(false)
  })

  it('preserves and audits a file whose identity changed after the preview', async () => {
    const world = mount()
    const lead = 'lead-cleanup-changed'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'original bytes')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-changed'), olderThanMs: 1_000 })
    const path = absoluteArtifactPath(root, orphan.relativePath)
    writeFileSync(path, 'different bytes', 'utf8')

    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-changed'),
    })
    expect(outcome.state).toBe('completed')
    expect(outcome.result?.summary).toEqual({ deleted: 0, missing: 0, changed: 1, protected: 0 })
    expect(await exists(path)).toBe(true)
  })

  it('replays a completed confirmation without widening deletion and rejects a conflicting command payload', async () => {
    const world = mount()
    const lead = 'lead-cleanup-confirm-replay'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    await putAgedArtifact(root, 'orphan')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-confirm-replay'), olderThanMs: 1_000 })
    const confirmControl = control('confirm-idempotent', { digest: preview.preview.previewDigest })
    const first = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: confirmControl,
    })
    const second = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: confirmControl,
    })
    expect(first.state).toBe('completed')
    expect(second.replayed).toBe(true)
    expect(second.result?.summary).toEqual(first.result?.summary)
    expect(cleanupEvents(world, lead).filter(event => event.eventType === CLEANUP_COMPLETED_EVENT)).toHaveLength(1)
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: conflicting(confirmControl),
    })).rejects.toThrow(/different payload/)
  })

  it('reconciles a crash after the execution intent without replaying deleted files or widening the preview', async () => {
    const world = mount({ terminalFault: true, failAfterFirstDeletion: true })
    const lead = 'lead-cleanup-crash'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const first = await putAgedArtifact(root, 'crash orphan one')
    const second = await putAgedArtifact(root, 'crash orphan two')
    const paths = [first.relativePath, second.relativePath].sort().map(relativePath => absoluteArtifactPath(root, relativePath))
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-crash'), olderThanMs: 1_000 })
    expect(preview.preview.candidates).toHaveLength(2)

    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-crash', { digest: preview.preview.previewDigest }),
    })).rejects.toThrow(/injected cleanup terminal-audit crash/)

    // One file was really deleted before the injected crash, the second was
    // not, and the durable journal contains only the open intent: no terminal
    // outcome was allowed to commit.
    const existenceBeforeRecovery = await Promise.all(paths.map(path => exists(path)))
    expect(existenceBeforeRecovery.sort()).toEqual([false, true])
    expect(cleanupEvents(world, lead).map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT])

    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(1)
    expect(await exists(absoluteArtifactPath(root, first.relativePath))).toBe(false)
    expect(await exists(absoluteArtifactPath(root, second.relativePath))).toBe(false)
    const events = cleanupEvents(world, lead)
    expect(events.map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT, CLEANUP_COMPLETED_EVENT])
    const completed = events.at(-1)?.detail as { result?: { outcomes?: readonly { result: string }[] } }
    expect(completed.result?.outcomes?.map(outcome => outcome.result).sort()).toEqual(['deleted', 'missing'])
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(0)
  })

  it('deletes only the confirming domain even when another domain stores identical bytes', async () => {
    const world = mount()
    const leadA = 'lead-cleanup-domain-a'
    const leadB = 'lead-cleanup-domain-b'
    const actorA = leadActor(world, leadA)
    const actorB = leadActor(world, leadB)
    const rootA = artifactRoot(world, leadA)
    const rootB = artifactRoot(world, leadB)
    const orphanA = await putAgedArtifact(rootA, 'identical cross-domain bytes')
    const orphanB = await putAgedArtifact(rootB, 'identical cross-domain bytes')
    expect(orphanA.relativePath).toBe(orphanB.relativePath)

    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor: actorA, control: control('preview-domain-a'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor: actorB,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-domain-b-wrong-scope'),
    })).rejects.toThrow(/no durable orphan artifact cleanup preview/)
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor: actorA,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-domain-a'),
    })
    expect(outcome.result?.summary.deleted).toBe(1)
    expect(await exists(absoluteArtifactPath(rootA, orphanA.relativePath))).toBe(false)
    expect(await exists(absoluteArtifactPath(rootB, orphanB.relativePath))).toBe(true)
    expect(cleanupEvents(world, leadB)).toHaveLength(0)
  })

  it('does not delete when a disk-full failure prevents the durable execution intent', async () => {
    const diskFull = Object.assign(new Error('ENOSPC: no space left on device, write cleanup intent'), { code: 'ENOSPC' })
    const world = mount({ terminalFault: { eventTypes: [CLEANUP_INTENT_EVENT], error: diskFull } })
    const lead = 'lead-cleanup-intent-enospc'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'orphan bytes protected until durable intent')
    const path = absoluteArtifactPath(root, orphan.relativePath)
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-intent-enospc'), olderThanMs: 1_000 })

    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-intent-enospc'),
    })).rejects.toMatchObject({ code: 'ENOSPC' })
    expect(await exists(path)).toBe(true)
    expect(cleanupEvents(world, lead).filter(event => event.eventType === CLEANUP_INTENT_EVENT)).toHaveLength(0)

    // The failed transaction rolled back both the command journal and the
    // intent. Once space is available the same user command may be admitted;
    // deletion still occurs only after its durable intent commit.
    const retried = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-intent-enospc'),
    })
    expect(retried.state).toBe('completed')
    expect(await exists(path)).toBe(false)
  })

  it('refuses preview and deletion while a Sidekick execution is active', async () => {
    const world = mount()
    const lead = 'lead-cleanup-active'
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'orphan visible during active work')
    await startActiveSidekick(world, lead, 'active-cleanup')
    expect(world.coordinator.authorityOf(lead)?.phase).toBe('sidekick-active')
    const actor: TrustedActor = {
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      role: 'lead',
      epoch: world.coordinator.authorityOf(lead)!.epoch,
    }

    await expect(world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-active'), olderThanMs: 1_000 }))
      .rejects.toThrow(/execution phase sidekick-active is not idle or fully stopped/)
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)
    expect(cleanupEvents(world, lead)).toHaveLength(0)
  })

  it('refuses confirmation when execution begins after the preview, then allows it after full Stop convergence', async () => {
    const world = mount()
    const lead = 'lead-cleanup-race-active'
    world.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
    const actor: TrustedActor = {
      leadSessionId: brandAs<'LeadSessionId'>(lead),
      sessionId: brandAs<'NativeSessionId'>(lead),
      role: 'lead',
      epoch: world.coordinator.authorityOf(lead)!.epoch,
    }
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'orphan racing a new execution')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-race-active'), olderThanMs: 1_000 })

    world.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-race-active'),
    })).rejects.toThrow(/execution phase lead-active is not idle or fully stopped/)
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)
    expect(cleanupEvents(world, lead).map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT])

    world.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'stop the racing empty generation')
    world.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-race-converged'),
    })
    expect(outcome.result?.summary.deleted).toBe(1)
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(false)
  })

  it('refuses cleanup while pending approval, unresolved recovery or unknown native effect rows exist', async () => {
    const world = mount()
    const stamp = new Date().toISOString()
    const cases = [
      {
        lead: 'lead-cleanup-pending-approval',
        reason: /approval\(s\) are pending, resolving or uncertain/u,
        insert: (leadSessionId: LeadSessionId) => world.store.transaction(leadSessionId, tx => {
          tx.insertApproval({
            leadSessionId,
            approvalId: 'approval-cleanup-pending',
            nativeRequestId: 'request-cleanup-pending',
            requestSeq: null,
            nativeApprovalId: 'native-cleanup-pending',
            activationId: null,
            toolName: 'bash',
            callId: 'call-cleanup-pending',
            nativeTurn: null,
            sourceSessionId: brandAs<'NativeSessionId'>('sk-cleanup-pending'),
            role: 'sidekick',
            userTaskId: null,
            batchId: null,
            epoch: 1,
            operationFingerprint: 'fingerprint-cleanup-pending',
            operationSummary: 'bash | command: cleanup probe',
            state: 'pending',
            title: 'cleanup probe approval',
            summary: 'cleanup probe approval',
            createdAt: stamp,
            stateUpdatedAt: stamp,
            decisionCommandId: null,
            decidedAt: null,
          })
        }),
      },
      {
        lead: 'lead-cleanup-open-recovery',
        reason: /recovery case\(s\) are unresolved/u,
        insert: (leadSessionId: LeadSessionId) => world.store.transaction(leadSessionId, tx => {
          tx.insertRecoveryCase({
            leadSessionId: String(leadSessionId),
            caseId: 'case-cleanup-open',
            stateVersion: 1,
            phase: 'stopped',
            convergence: 'uncertain',
            reasonCode: 'cleanup-test',
            summaryJson: '{}',
            state: 'open',
            confirmationCommandId: null,
            confirmationNote: null,
            createdAt: stamp,
            updatedAt: stamp,
          })
        }),
      },
      {
        lead: 'lead-cleanup-unknown-effect',
        reason: /native effect\(s\) are unresolved/u,
        insert: (leadSessionId: LeadSessionId) => world.store.transaction(leadSessionId, tx => {
          tx.insertEffect({
            leadSessionId,
            effectId: brandAs<'EffectId'>('effect-cleanup-unknown'),
            operationKey: brandAs<'OperationKey'>('op-cleanup-unknown'),
            handoffId: null,
            activationId: null,
            effectType: 'deliver-completion',
            targetSessionId: brandAs<'NativeSessionId'>(String(leadSessionId)),
            expectedEpoch: 1,
            payloadHash: hashPayload({ unknownEffect: String(leadSessionId) }),
            payloadText: 'deliver uncertain output',
            state: 'uncertain',
            nativeReceipt: null,
            failureReason: null,
            createdAt: stamp,
            updatedAt: stamp,
          })
        }),
      },
    ] as const

    for (const entry of cases) {
      const actor = leadActor(world, entry.lead)
      entry.insert(actor.leadSessionId)
      const root = artifactRoot(world, entry.lead)
      const orphan = await putAgedArtifact(root, 'orphan behind protected state')
      await expect(world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-' + entry.lead), olderThanMs: 1_000 }))
        .rejects.toThrow(entry.reason)
      expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)
      expect(cleanupEvents(world, entry.lead)).toHaveLength(0)
    }
  })

  it('reports a missing previewed file honestly instead of counting it as deleted', async () => {
    const world = mount()
    const lead = 'lead-cleanup-missing'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'missing before execution')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-missing'), olderThanMs: 1_000 })
    unlinkSync(absoluteArtifactPath(root, orphan.relativePath))

    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-missing'),
    })
    expect(outcome.state).toBe('completed')
    expect(outcome.result?.summary).toEqual({ deleted: 0, missing: 1, changed: 0, protected: 0 })
  })

  it('bounds one preview to 256 exact candidates and requires a later preview for the remainder', async () => {
    const world = mount()
    const lead = 'lead-cleanup-truncated'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const artifacts = []
    // Each put pays several platform ACL hardening spawns; publish in bounded
    // parallel batches so the fixture cost is wall-clock instead of serial.
    for (let offset = 0; offset < 257; offset += 8) {
      const batch = Array.from({ length: Math.min(8, 257 - offset) }, (_, index) => putAgedArtifact(root, 'truncated orphan ' + String(offset + index)))
      artifacts.push(...await Promise.all(batch))
    }

    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-truncated'), olderThanMs: 1_000 })
    expect(preview.preview.candidates).toHaveLength(256)
    expect(preview.preview.totalCandidateCount).toBe(257)
    expect(preview.preview.truncated).toBe(true)
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-truncated'),
    })
    expect(outcome.result?.summary.deleted).toBe(256)
    const remaining = artifacts.filter(artifact => !preview.preview.candidates.some(candidate => candidate.relativePath === artifact.relativePath))
    expect(remaining).toHaveLength(1)
    expect(await exists(absoluteArtifactPath(root, remaining[0]!.relativePath))).toBe(true)

    const second = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-truncated-rest'), olderThanMs: 1_000 })
    expect(second.preview.candidates.map(candidate => candidate.relativePath)).toEqual([remaining[0]!.relativePath])
    expect(second.preview.truncated).toBe(false)
    // Windows: 257 real artifacts each pay several icacls hardening spawns.
  }, process.platform === 'win32' ? 600_000 : undefined)

  it('aborts remaining deletion and audits a terminal failure when a reference write interleaves with filesystem cleanup', async () => {
    const concurrent: { target?: StoredArtifact; world?: Mounted; lead: string } = { lead: '' }
    let inserted = false
    class ReferencingDeleteStore extends ArtifactStore {
      private first = true

      override deleteOrphanCandidateSync(candidate: Parameters<ArtifactStore['deleteOrphanCandidateSync']>[0]): 'deleted' | 'missing' | 'changed' {
        const outcome = super.deleteOrphanCandidateSync(candidate)
        if (this.first && outcome === 'deleted' && concurrent.target !== undefined && concurrent.world !== undefined) {
          this.first = false
          inserted = true
          referenceArtifact(concurrent.world, concurrent.lead, concurrent.target)
        }
        return outcome
      }
    }
    const world = mount({
      artifactStoreOf: (_lead, root) => new ReferencingDeleteStore({ root }),
    })
    concurrent.world = world
    const lead = 'lead-cleanup-concurrent-reference'
    concurrent.lead = lead
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const artifacts = [
      await putAgedArtifact(root, 'concurrent orphan one'),
      await putAgedArtifact(root, 'concurrent orphan two'),
      await putAgedArtifact(root, 'concurrent orphan three'),
    ]
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-concurrent'), olderThanMs: 1_000 })
    expect(preview.preview.candidates).toHaveLength(3)
    // The last previewed candidate cannot be the first one deleted. Referencing
    // it after that first deletion models a concurrent authoritative write.
    const lastPath = preview.preview.candidates.at(-1)!.relativePath
    concurrent.target = artifacts.find(artifact => artifact.relativePath === lastPath)
    expect(concurrent.target).toBeDefined()

    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-concurrent'),
    })
    expect(inserted).toBe(true)
    expect(outcome.state).toBe('failed')
    expect(outcome.failure).toContain('reference set changed during filesystem cleanup')
    expect(await exists(absoluteArtifactPath(root, concurrent.target!.relativePath))).toBe(true)
    const failed = cleanupEvents(world, lead).at(-1)
    expect(failed?.eventType).toBe(CLEANUP_FAILED_EVENT)
    expect((failed!.detail as { partialOutcomes?: unknown[] }).partialOutcomes).toHaveLength(1)
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(0)
  })

  it('closes an interrupted intent without further deletion when references drifted during the crash', async () => {
    const world = mount({ terminalFault: true, failAfterFirstDeletion: true })
    const lead = 'lead-cleanup-crash-drift'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const artifacts = [
      await putAgedArtifact(root, 'crash drift orphan one'),
      await putAgedArtifact(root, 'crash drift orphan two'),
    ]
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-crash-drift'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-crash-drift'),
    })).rejects.toThrow(/terminal-audit crash/)
    const survivor = artifacts.find(artifact => existsSync(absoluteArtifactPath(root, artifact.relativePath)))
    expect(survivor).toBeDefined()
    referenceArtifact(world, lead, survivor!)

    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(1)
    expect(await exists(absoluteArtifactPath(root, survivor!.relativePath))).toBe(true)
    const events = cleanupEvents(world, lead)
    expect(events.map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT, CLEANUP_FAILED_EVENT])
    expect(String((events.at(-1)!.detail as { error?: string }).error)).toContain('reference set changed while the Host was interrupted')
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(0)
  })

  it('closes an interrupted intent without deletion when its trusted confirmation no longer matches', async () => {
    const world = mount({ terminalFault: true, failAfterFirstDeletion: true })
    const lead = 'lead-cleanup-crash-auth'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const artifacts = [
      await putAgedArtifact(root, 'crash auth orphan one'),
      await putAgedArtifact(root, 'crash auth orphan two'),
    ]
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-crash-auth'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-crash-auth'),
    })).rejects.toThrow(/terminal-audit crash/)
    world.database.prepare("UPDATE control_commands SET payload_hash = 'tampered' WHERE lead_session_id = ? AND command_id = ?").run(lead, 'cmd-confirm-crash-auth')

    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(1)
    const surviving = await Promise.all(artifacts.map(artifact => exists(absoluteArtifactPath(root, artifact.relativePath))))
    expect(surviving.some(value => value)).toBe(true)
    const events = cleanupEvents(world, lead)
    expect(events.map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT, CLEANUP_FAILED_EVENT])
    expect(String((events.at(-1)!.detail as { error?: string }).error)).toContain('no exact accepted trusted user confirmation')
  })

  it('records deletion I/O failure as a terminal conservative state and never retries it silently', async () => {
    class PermissionFailureStore extends ArtifactStore {
      override deleteOrphanCandidateSync(candidate: Parameters<ArtifactStore['deleteOrphanCandidateSync']>[0]): 'deleted' | 'missing' | 'changed' {
        throw Object.assign(new Error('EPERM: operation not permitted, unlink ' + candidate.relativePath), { code: 'EPERM' })
      }
    }
    const world = mount({ artifactStoreOf: (_lead, root) => new PermissionFailureStore({ root }) })
    const lead = 'lead-cleanup-permission'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    const orphan = await putAgedArtifact(root, 'permission denied orphan')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-permission'), olderThanMs: 1_000 })
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-permission'),
    })
    expect(outcome.state).toBe('failed')
    expect(outcome.failure).toContain('EPERM')
    expect(await exists(absoluteArtifactPath(root, orphan.relativePath))).toBe(true)
    expect(cleanupEvents(world, lead).map(event => event.eventType)).toEqual([CLEANUP_PREVIEW_EVENT, CLEANUP_INTENT_EVENT, CLEANUP_FAILED_EVENT])
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(0)
  })

})


  it('refuses malformed confirmation digests before touching durable state or the filesystem', async () => {
    const world = mount()
    const lead = 'lead-cleanup-invalid-digest'
    const actor = leadActor(world, lead)
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: 'not-a-digest',
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-invalid-digest'),
    })).rejects.toThrow(/lowercase SHA-256/)
    expect(cleanupEvents(world, lead)).toHaveLength(0)
  })

  it('fails closed when the Host did not compose an artifact cleanup store', async () => {
    const world = mount()
    const lead = 'lead-cleanup-no-artifact-store'
    const actor = leadActor(world, lead)
    const uncomposed = new FusionCoordinator({
      store: world.store,
      nextSessionId: () => 'sk-uncomposed',
      generateId: prefix => prefix + '-uncomposed',
    })
    await expect(uncomposed.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-uncomposed'), olderThanMs: 1_000 }))
      .rejects.toThrow(/artifact cleanup store is not composed/)
  })

  it('refuses a replayed preview command whose durable preview fact was lost', async () => {
    const world = mount()
    const lead = 'lead-cleanup-lost-preview-fact'
    const actor = leadActor(world, lead)
    await putAgedArtifact(artifactRoot(world, lead), 'orphan')
    const previewControl = control('preview-lost-fact')
    await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: previewControl, olderThanMs: 1_000 })
    world.database.prepare('DELETE FROM audit_events WHERE lead_session_id = ? AND event_type = ?').run(lead, CLEANUP_PREVIEW_EVENT)
    await expect(world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: previewControl, olderThanMs: 1_000 }))
      .rejects.toThrow(/durable preview is missing/)
  })

  it('refuses a replayed confirmation command whose durable execution intent was lost', async () => {
    const world = mount()
    const lead = 'lead-cleanup-lost-intent-fact'
    const actor = leadActor(world, lead)
    await putAgedArtifact(artifactRoot(world, lead), 'orphan')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-lost-intent'), olderThanMs: 1_000 })
    const confirmControl = control('confirm-lost-intent')
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: confirmControl,
    })
    expect(outcome.state).toBe('completed')
    world.database.prepare('DELETE FROM audit_events WHERE lead_session_id = ? AND event_type IN (?, ?)').run(lead, CLEANUP_INTENT_EVENT, CLEANUP_COMPLETED_EVENT)
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: confirmControl,
    })).rejects.toThrow(/durable execution intent is missing/)
  })

  it('refuses to start a second cleanup while another interrupted intent is open', async () => {
    const world = mount()
    const lead = 'lead-cleanup-other-open-intent'
    const actor = leadActor(world, lead)
    insertCleanupAudit(world, lead, CLEANUP_INTENT_EVENT, {
      cleanupVersion: 1,
      commandId: null,
      commandPayloadHash: null,
      previewDigest: 'd'.repeat(64),
    })
    await putAgedArtifact(artifactRoot(world, lead), 'new orphan')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-other-open'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-other-open'),
    })).rejects.toThrow(/another interrupted orphan artifact cleanup/)
  })

  it('rejects a preview when authoritative references drift while the filesystem scan is in flight', async () => {
    const concurrent: { world?: Mounted; lead?: string; artifact?: StoredArtifact; inserted: boolean } = { inserted: false }
    class ReferencingInspectStore extends ArtifactStore {
      override async inspectOrphans(referenced: readonly string[], olderThanMs: number): Promise<readonly import('../../packages/host/src/infrastructure/artifacts/index.ts').ArtifactOrphanCandidate[]> {
        const found = await super.inspectOrphans(referenced, olderThanMs)
        if (!concurrent.inserted && concurrent.world !== undefined && concurrent.lead !== undefined && concurrent.artifact !== undefined) {
          concurrent.inserted = true
          referenceArtifact(concurrent.world, concurrent.lead, concurrent.artifact)
        }
        return found
      }
    }
    const world = mount({ artifactStoreOf: (_lead, root) => new ReferencingInspectStore({ root }) })
    concurrent.world = world
    const lead = 'lead-cleanup-preview-reference-drift'
    concurrent.lead = lead
    const actor = leadActor(world, lead)
    const artifact = await putAgedArtifact(artifactRoot(world, lead), 'reference arrives during preview')
    concurrent.artifact = artifact
    await expect(world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-reference-drift'), olderThanMs: 1_000 }))
      .rejects.toThrow(/reference set changed while the cleanup preview was being built/)
    expect(concurrent.inserted).toBe(true)
    expect(cleanupEvents(world, lead)).toHaveLength(0)
  })

  it('preserves non-Error deletion failures as honest terminal failure text', async () => {
    class StringFailureStore extends ArtifactStore {
      override deleteOrphanCandidateSync(): 'deleted' | 'missing' | 'changed' {
        const failure: unknown = 'plain string deletion failure'
        throw failure
      }
    }
    const world = mount({ artifactStoreOf: (_lead, root) => new StringFailureStore({ root }) })
    const lead = 'lead-cleanup-string-failure'
    const actor = leadActor(world, lead)
    await putAgedArtifact(artifactRoot(world, lead), 'orphan')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-string-failure'), olderThanMs: 1_000 })
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-string-failure'),
    })
    expect(outcome.state).toBe('failed')
    expect(outcome.failure).toBe('plain string deletion failure')
  })

  it('closes an interrupted intent without deletion when its preview fact was lost during the crash', async () => {
    const world = mount({ terminalFault: true, failAfterFirstDeletion: true })
    const lead = 'lead-cleanup-crash-lost-preview'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    await putAgedArtifact(root, 'crash orphan one')
    const second = await putAgedArtifact(root, 'crash orphan two')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-crash-lost-preview'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-crash-lost-preview'),
    })).rejects.toThrow(/terminal-audit crash/)
    world.database.prepare('DELETE FROM audit_events WHERE lead_session_id = ? AND event_type = ?').run(lead, CLEANUP_PREVIEW_EVENT)
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(1)
    expect(await exists(absoluteArtifactPath(root, second.relativePath))).toBe(true)
    const events = cleanupEvents(world, lead)
    expect(events.at(-1)?.eventType).toBe(CLEANUP_FAILED_EVENT)
    expect(String((events.at(-1)!.detail as { error?: string }).error)).toContain('preview named by the interrupted intent is missing or unreadable')
  })

  it('closes an interrupted intent without deletion when the domain is no longer quiescent at recovery', async () => {
    const world = mount({ terminalFault: true, failAfterFirstDeletion: true })
    const lead = 'lead-cleanup-crash-unquiescent'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    await putAgedArtifact(root, 'crash orphan one')
    const second = await putAgedArtifact(root, 'crash orphan two')
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-crash-unquiescent'), olderThanMs: 1_000 })
    await expect(world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-crash-unquiescent'),
    })).rejects.toThrow(/terminal-audit crash/)
    world.database.prepare("UPDATE collaborations SET convergence = 'uncertain' WHERE lead_session_id = ?").run(lead)
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(1)
    expect(await exists(absoluteArtifactPath(root, second.relativePath))).toBe(true)
    const events = cleanupEvents(world, lead)
    expect(events.at(-1)?.eventType).toBe(CLEANUP_FAILED_EVENT)
    expect(String((events.at(-1)!.detail as { error?: string }).error)).toContain('native execution convergence is uncertain')
  })

  it('recovers multiple interrupted intents in durable intent order', async () => {
    const world = mount()
    const lead = 'lead-cleanup-multiple-intents'
    const actor = leadActor(world, lead)
    const root = artifactRoot(world, lead)
    await putAgedArtifact(root, 'first ordering orphan')
    const first = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-order-one'), olderThanMs: 1_000 })
    await putAgedArtifact(root, 'second ordering orphan')
    const second = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-order-two'), olderThanMs: 1_000 })
    expect(second.preview.previewDigest).not.toBe(first.preview.previewDigest)
    insertCleanupAudit(world, lead, CLEANUP_INTENT_EVENT, { cleanupVersion: 1, commandId: null, commandPayloadHash: null, previewDigest: first.preview.previewDigest })
    insertCleanupAudit(world, lead, CLEANUP_INTENT_EVENT, { cleanupVersion: 1, commandId: null, commandPayloadHash: null, previewDigest: second.preview.previewDigest })
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).resolves.toBe(2)
    const failures = cleanupEvents(world, lead).filter(event => event.eventType === CLEANUP_FAILED_EVENT)
    expect(failures).toHaveLength(2)
    expect((failures[0]!.detail as { previewDigest?: string }).previewDigest).toBe(first.preview.previewDigest)
    expect((failures[1]!.detail as { previewDigest?: string }).previewDigest).toBe(second.preview.previewDigest)
  })

  it('refuses an inconsistent journal whose terminal fact precedes a later open intent', async () => {
    const world = mount()
    const lead = 'lead-cleanup-terminal-before-intent'
    const actor = leadActor(world, lead)
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-terminal-before-intent'), olderThanMs: 1_000 })
    insertCleanupAudit(world, lead, CLEANUP_FAILED_EVENT, {
      cleanupVersion: 1,
      previewDigest: preview.preview.previewDigest,
      error: 'earlier terminal fact',
      partialOutcomes: [],
    })
    insertCleanupAudit(world, lead, CLEANUP_INTENT_EVENT, {
      cleanupVersion: 1,
      commandId: null,
      commandPayloadHash: null,
      previewDigest: preview.preview.previewDigest,
    })
    await expect(world.coordinator.recoverInterruptedOrphanArtifactCleanups()).rejects.toThrow(/terminal fact already exists/)
  })

  it('audits a completed file pass as failed when references drift only after the final unlink', async () => {
    const concurrent: { world?: Mounted; lead?: string; artifact?: StoredArtifact; inserted: boolean } = { inserted: false }
    class ReferenceAfterDeletionStore extends ArtifactStore {
      override deleteOrphanCandidateSync(candidate: Parameters<ArtifactStore['deleteOrphanCandidateSync']>[0]): 'deleted' | 'missing' | 'changed' {
        const outcome = super.deleteOrphanCandidateSync(candidate)
        if (outcome === 'deleted' && !concurrent.inserted && concurrent.world !== undefined && concurrent.lead !== undefined && concurrent.artifact !== undefined) {
          concurrent.inserted = true
          referenceArtifact(concurrent.world, concurrent.lead, concurrent.artifact)
        }
        return outcome
      }
    }
    const world = mount({ artifactStoreOf: (_lead, root) => new ReferenceAfterDeletionStore({ root }) })
    concurrent.world = world
    const lead = 'lead-cleanup-post-unlink-drift'
    concurrent.lead = lead
    const actor = leadActor(world, lead)
    const artifact = await putAgedArtifact(artifactRoot(world, lead), 'post unlink drift orphan')
    concurrent.artifact = artifact
    const preview = await world.coordinator.previewOrphanArtifactCleanupForDomain({ actor, control: control('preview-post-unlink-drift'), olderThanMs: 1_000 })
    const outcome = await world.coordinator.confirmOrphanArtifactCleanupForDomain({
      actor,
      previewDigest: preview.preview.previewDigest,
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      control: control('confirm-post-unlink-drift'),
    })
    expect(concurrent.inserted).toBe(true)
    expect(outcome.state).toBe('failed')
    expect(outcome.result?.summary.deleted).toBe(1)
    expect(outcome.failure).toContain('partial outcomes were audited')
    const failed = cleanupEvents(world, lead).at(-1)
    expect(failed?.eventType).toBe(CLEANUP_FAILED_EVENT)
    expect((failed!.detail as { result?: { summary?: { deleted?: number } } }).result?.summary?.deleted).toBe(1)
  })

describe('cleanup durable-event parsing internals', () => {
  const digest = 'c'.repeat(64)

  function preview(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      kind: 'orphan-artifact-cleanup-preview',
      previewVersion: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      olderThanMs: 1_000,
      referencedRelativePaths: [],
      candidates: [],
      totalCandidateCount: 0,
      truncated: false,
      previewDigest: digest,
      ...overrides,
    }
  }

  function detail(commandId: unknown = 'cmd-cleanup', previewValue: unknown = preview()): Record<string, unknown> {
    return { cleanupVersion: 1, commandId, preview: previewValue }
  }

  function audit(seq: number, eventType: string, value: unknown): never {
    return {
      leadSessionId: brandAs<'LeadSessionId'>('lead-cleanup-internals'),
      seq,
      eventType,
      actorSessionId: null,
      handoffId: null,
      detail: value,
      createdAt: '2026-01-01T00:00:00.000Z',
    } as never
  }

  it('accepts only the exact digest-bound preview shape and rejects malformed durable facts', () => {
    expect(cleanupPreviewOfDetail(detail())).toMatchObject({ previewDigest: digest })
    expect(cleanupPreviewOfDetail(null)).toBeNull()
    expect(cleanupPreviewOfDetail({ preview: null })).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ kind: 'other' })))).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ previewVersion: 2 })))).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ previewDigest: 42 })))).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ previewDigest: 'not-a-sha' })))).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ referencedRelativePaths: null })))).toBeNull()
    expect(cleanupPreviewOfDetail(detail('cmd', preview({ candidates: null })))).toBeNull()
  })

  it('reads preview command identities only when the durable fact is an object with a string id', () => {
    expect(cleanupPreviewCommandId(detail('cmd-exact'))).toBe('cmd-exact')
    expect(cleanupPreviewCommandId(null)).toBeNull()
    expect(cleanupPreviewCommandId({ commandId: 42 })).toBeNull()
  })

  it('tracks open intents conservatively across malformed facts and terminal events', () => {
    const events = [
      audit(1, CLEANUP_INTENT_EVENT, null),
      audit(2, CLEANUP_INTENT_EVENT, { previewDigest: 42 }),
      audit(3, CLEANUP_INTENT_EVENT, { previewDigest: digest }),
      audit(4, CLEANUP_COMPLETED_EVENT, null),
      audit(5, CLEANUP_COMPLETED_EVENT, { previewDigest: digest }),
      audit(6, CLEANUP_INTENT_EVENT, { previewDigest: digest, commandId: 42, commandPayloadHash: null }),
    ] as never[]
    const open = openCleanupIntents(events)
    expect(open.size).toBe(1)
    expect(open.get(digest)).toMatchObject({ seq: 6, commandId: null, commandPayloadHash: null })
  })

  it('reconstructs completed and failed terminal facts without inventing missing results or errors', () => {
    const result = { previewDigest: digest, completedAt: '2026-01-01T00:00:01.000Z', outcomes: [], summary: { deleted: 0, missing: 0, changed: 0, protected: 0 } }
    expect(cleanupTerminalOfEvents([], digest)).toBeNull()
    expect(cleanupTerminalOfEvents([
      audit(1, CLEANUP_COMPLETED_EVENT, { previewDigest: digest, result }),
    ] as never[], digest)).toMatchObject({ state: 'completed', result })
    expect(cleanupTerminalOfEvents([
      audit(1, CLEANUP_COMPLETED_EVENT, { previewDigest: digest }),
    ] as never[], digest)).toEqual({ state: 'completed', result: undefined })
    expect(cleanupTerminalOfEvents([
      audit(1, CLEANUP_FAILED_EVENT, { previewDigest: digest, error: 'permission denied', result }),
    ] as never[], digest)).toMatchObject({ state: 'failed', failure: 'permission denied', result })
    expect(cleanupTerminalOfEvents([
      audit(1, CLEANUP_FAILED_EVENT, { previewDigest: digest }),
    ] as never[], digest)).toEqual({ state: 'failed', failure: 'the cleanup execution failed without a durable error message' })
    expect(cleanupTerminalOfEvents([
      audit(1, 'collaboration.created', { previewDigest: digest }),
    ] as never[], digest)).toBeNull()
  })

  it('replays a preview command only through an exact matching durable command identity', () => {
    const valid = detail('cmd-exact')
    const events = [
      audit(1, CLEANUP_PREVIEW_EVENT, valid),
      audit(2, CLEANUP_PREVIEW_EVENT, detail('cmd-other')),
      audit(3, CLEANUP_PREVIEW_EVENT, { preview: preview() }),
      audit(4, 'collaboration.created', detail('cmd-exact')),
    ] as never[]
    expect(cleanupPreviewForCommand(events, 'cmd-exact')).toMatchObject({ previewDigest: digest })
    expect(cleanupPreviewForCommand(events, 'cmd-other')).toMatchObject({ previewDigest: digest })
    expect(cleanupPreviewForCommand(events, 'cmd-absent')).toBeNull()
    expect(cleanupPreviewForCommand([audit(1, CLEANUP_PREVIEW_EVENT, { commandId: 'cmd-bad', preview: null })] as never[], 'cmd-bad')).toBeNull()
  })

  it('enumerates every quiescence refusal and keeps a fully stopped empty domain eligible', () => {
    const txOf = (overrides: Record<string, unknown> = {}): never => ({
      collaboration: () => ({
        phase: 'idle',
        convergence: 'settled',
        ...overrides.collaboration as Record<string, unknown>,
      }),
      approvalsInState: () => overrides.approvals ?? [],
      openRecoveryCases: () => overrides.recoveryCases ?? [],
      activations: () => overrides.activations ?? [],
      handoffsInPhase: (phase: string) => (overrides.handoffsByPhase as Record<string, unknown[]> | undefined)?.[phase] ?? [],
      effectsInState: () => overrides.effects ?? [],
      batches: () => overrides.batches ?? [],
    }) as never

    expect(cleanupDomainRefusals(({
      collaboration: () => undefined,
    }) as never)).toEqual(['the collaboration domain no longer exists'])
    expect(cleanupDomainRefusals(txOf())).toEqual([])
    const refusals = cleanupDomainRefusals(txOf({
      collaboration: { phase: 'lead-active', convergence: 'uncertain' },
      approvals: [{ state: 'pending' }],
      recoveryCases: [{}],
      activations: [
        { state: 'ended' },
        { state: 'prepared' },
        { state: 'starting' },
        { state: 'started' },
        { state: 'uncertain' },
      ],
      handoffsByPhase: { prepared: [{}], committed: [{}], uncertain: [{}] },
      effects: [{ state: 'uncertain' }],
      batches: [{ status: 'active' }],
    }))
    expect(refusals.join(' | ')).toContain('execution phase lead-active is not idle or fully stopped')
    expect(refusals.join(' | ')).toContain('native execution convergence is uncertain')
    expect(refusals.join(' | ')).toContain('3 approval(s) are pending, resolving or uncertain')
    expect(refusals.join(' | ')).toContain('1 recovery case(s) are unresolved')
    expect(refusals.join(' | ')).toContain('4 activation(s) are live or uncertain')
    expect(refusals.join(' | ')).toContain('3 handoff(s) are pending or uncertain')
    expect(refusals.join(' | ')).toContain('3 native effect(s) are unresolved')
    expect(refusals.join(' | ')).toContain('1 batch(es) are still open')
  })

  it('formats Error and non-Error cleanup failures without losing the failure class', () => {
    expect(errorTextOf(new TypeError('bad durable fact'))).toBe('TypeError: bad durable fact')
    expect(errorTextOf('plain failure')).toBe('plain failure')
  })
})
