/**
 * The durable collaboration coordinator.
 *
 * It is the application entry point the host service and the collaboration
 * tools call. Each command runs in the domain's serial queue, validates the
 * trusted actor against the persisted aggregate, applies one short synchronous
 * SQLite transaction, and only then lets the caller execute a native effect
 * outside the transaction.
 *
 * Native effects are journaled before they are attempted: an effect reaches
 * `sent` durably in the same synchronous block immediately before the native
 * call, and the receipt re-enters the domain as a new command that re-validates
 * the generation. A crash between commit and receipt therefore leaves a `sent`
 * effect that recovery freezes as uncertain instead of replaying it.
 *
 * @module @dsh-fusion-preset/host/coordinator
 */

import { randomUUID } from 'node:crypto'
import {
  FUSION_BUDGET,
  FUSION_MODE_ID,
  brandAs,
  deriveReportText,
  isCompleteRoute,
  routeLabel,
  resolveSearchLimit,
  utf8ByteLength,
  type ActivationContextRecord,
  type AuditEventRecord,
  type CommunicationRecordView,
  type CommunicationSearchInput,
  type CommunicationSearchOutput,
  type CommunicationQueryOutput,
  type ContinuationQueryOutput,
  type ContinuationView,
  type RepairSupplementSubmission,
  type ToolEvidenceHit,
  type ToolEvidenceQueryOutput,
  type ToolEvidenceSearchInput,
  type ToolEvidenceSearchOutput,
  type ToolEvidenceView,
  isLegalPlanTaskTransition,
  isTerminalPlanTaskStatus,
  MINIMAL_BATCH_CRITERION_ID,
  MINIMAL_GLOBAL_CRITERION_ID,
  type AcceptanceRecord,
  type CollabTaskAcceptanceInput,
  type CollabLeadTaskAcceptOutput,
  type CollabTaskSelectInput,
  type CollabTaskSelectOutput,
  type ApprovalRequestMetadata,
  type ControlCommandRecord,
  type RecoveryCaseRecord,
  type RouteOverrideRecord,
  type ActivationId,
  type ActivationIntentRecord,
  type BatchId,
  type BatchRecord,
  type BatchRevisionRecord,
  type BatchSnapshotView,
  type BatchTaskRecord,
  type BatchTaskSnapshot,
  type CriterionRecord,
  type CriterionResultRecord,
  type CollaborationRecord,
  type GlobalPlanRecord,
  type PlanTaskId,
  type PlanTaskRecord,
  type PlanTaskStatus,
  type PlanView,
  type CollabCommunicateOutput,
  type CommunicationRecord,
  type ContinuationRecord,
  type EffectId,
  type EffectRecord,
  type AssembledActivationContext,
  type ContinuationFallbackReason,
  type ExecutionAuthority,
  type ExecutionPhase,
  type FusionHandoffKind,
  type FusionRole,
  type FusionRoutingConfig,
  type HandoffId,
  type HandoffRecord,
  type LeadSessionId,
  type ModelRoute,
  type NativeSessionId,
  type OperationKey,
  type RoleBindingRecord,
  type ToolEvidenceRecord,
  type UserTaskId,
} from '@dsh-fusion-preset/contracts'
import { DomainCommandQueue } from './application/command-queue.ts'
import type {
  AbandonBatchRequest,
  AcceptBatchRequest,
  ApprovalDecisionOutcome,
  ApprovalDecisionRequest,
  ForcedFallbackFacts,
  ControlCommandRequest,
  PauseOutcome,
  NativeApprovalOutcome,
  ApprovalRegistrationOutcome,
  RecoveryConfirmationOutcome,
  RecoveryConfirmationRequest,
  ResumeOutcome,
  RuntimeObservationRequest,
  SteeringOutcome,
  ActivationContextPlan,
  ActivationStartPlan,
  BatchDecisionOutcome,
  BatchDefineOutcome,
  BatchDefineRequest,
  BoundaryOutcome,
  CommunicateRequest,
  CompleteUserTaskRequest,
  DomainSnapshot,
  ProjectionFacts,
  GlobalAcceptOutcome,
  GlobalAcceptRequest,
  LeadTaskAcceptRequest,
  PlanGetOutcome,
  PlanGetRequest,
  PlanSetOutcome,
  PlanSetRequest,
  TaskProgressRequest,
  TaskSelectRequest,
  TaskDecision,
  ExecutionDecision,
  FusionCoordinatorOptions,
  FusionLogger,
  HandoffAcceptance,
  LeadSessionObservation,
  PrepareHandoffRequest,
  ReportDeliveryPlan,
  ResumeActivationPlan,
  ResumeDeliveryPlan,
  SettlementOutcome,
  SidekickClaim,
  SidekickClaimRequest,
  SidekickInputRefusal,
  StopOutcome,
  StoppedActivation,
  TrustedActor,
  UserInputObservation,
  UserTaskCompletion,
} from './coordinator-types.ts'
import { RECENT_HANDOFF_LIMIT } from './coordinator-types.ts'
import {
  assertCanExecuteBusinessTools,
  assertEpochCurrent,
  executionAuthorityOf,
  isFrozenPhase,
} from './domain/execution.ts'
import {
  assertBatchAcceptsActivation,
  assertBatchTransition,
  assertHandoffKindForRole,
  assertUserTaskStatusTransition,
} from './domain/handoff.ts'
import { evaluateCriteria } from './domain/acceptance.ts'
import { FORCED_HANDOFF_FAULTS, buildForcedHandoffText } from './fallback/index.ts'
import {
  criterionReverificationBoundaries,
  evidenceBelongsToBatchReverification,
  evidenceOccurredAfter,
  unverifiedAfterFailure,
} from './domain/reverification.ts'
import {
  normalizeCriteria,
  normalizePlanTasks,
  renderBatchBrief,
  sameTaskContent,
  snapshotsOf,
  taskContentMatchesSnapshot,
} from './domain/plan.ts'
import { assembleActivationContext } from './application/context-assembly.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from './domain/cursor.ts'
import { resolveContinuationStrategy } from './domain/continuation.ts'
import { deriveEvidenceId, type EvidenceOccurrence } from './evidence/index.ts'
import { deriveEffectKey, hashPayload } from './domain/identity.ts'
import { recoveryAuthority, recoveryFactsOfCase } from './domain/recovery-facts.ts'
import { authorizeRef, authorizeRefs, mintRef, referenceScopeOf, type ReferenceScope } from './domain/references.ts'
import { FusionModeError } from './errors.ts'
import type { FusionStore, FusionTransaction } from './infrastructure/persistence/sqlite/fusion-store.ts'
import { recoverFusionState, type RecoveryReport } from './infrastructure/persistence/sqlite/recovery.ts'
import { ArtifactStore } from './infrastructure/artifacts/artifact-store.ts'
import {
  executeOrphanArtifactCleanup,
  ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
  previewOrphanArtifactCleanup,
  type OrphanArtifactCleanupOutcome,
  type OrphanArtifactCleanupPreview,
  type OrphanArtifactCleanupResult,
} from './infrastructure/artifacts/artifact-cleanup.ts'

/** Batch statuses that still expect their Sidekick. */
const OPEN_BATCH_STATUSES: readonly BatchRecord['status'][] = ['planned', 'delegating', 'active', 'awaiting-decision', 'interrupted', 'awaiting-review', 'rework']

/** Whether a batch status still expects a Sidekick. */
function isOpenBatch(status: BatchRecord['status']): boolean {
  return OPEN_BATCH_STATUSES.includes(status)
}

/**
 * Read the occurrence key of one persisted recovery case.
 *
 * New cases carry it explicitly; cases written by the previous build carry the
 * original fact object and are hashed the same way, so an unresolved case stays
 * the same occurrence across the upgrade.
 * @param record - persisted case.
 * @returns the occurrence key, or null when the summary is unreadable.
 */
function recoveryOccurrenceKeyOf(record: RecoveryCaseRecord): string | null {
  try {
    const parsed = JSON.parse(record.summaryJson) as { readonly occurrenceKey?: unknown; readonly occurrence?: unknown }
    if (typeof parsed.occurrenceKey === 'string') return parsed.occurrenceKey
    if (parsed.occurrence !== undefined) return hashPayload(parsed.occurrence)
  } catch {
    // An unreadable summary proves no occurrence identity.
  }
  return null
}

/** Default minimum age of an orphan artifact before a manual preview may select it. */
export const ORPHAN_ARTIFACT_CLEANUP_OLDER_THAN_MS = 7 * 24 * 60 * 60 * 1000

/** Maximum exact candidates one durable audit preview may carry. */
export const ORPHAN_ARTIFACT_CLEANUP_PREVIEW_LIMIT = 256

const CLEANUP_PREVIEW_EVENT = 'cleanup.orphan-artifacts.previewed'
const CLEANUP_INTENT_EVENT = 'cleanup.orphan-artifacts.execution-intent'
const CLEANUP_COMPLETED_EVENT = 'cleanup.orphan-artifacts.execution-completed'
const CLEANUP_FAILED_EVENT = 'cleanup.orphan-artifacts.execution-failed'

/** Result of one durable cleanup preview command. */
export interface OrphanArtifactCleanupPreviewAdmission {
  /** Exact digest-bound preview the Host persisted. */
  readonly preview: OrphanArtifactCleanupPreview
  /** Whether the command id had already been applied. */
  readonly replayed: boolean
}

/** Result of one user-confirmed cleanup execution. */
export interface OrphanArtifactCleanupExecutionAdmission {
  /** Whether the command id had already been applied. */
  readonly replayed: boolean
  /** Terminal execution state; `failed` means no silent retry is in flight. */
  readonly state: 'completed' | 'failed'
  /** Execution result when the file pass reached its terminal outcomes. */
  readonly result?: OrphanArtifactCleanupResult | undefined
  /** Bounded operator-facing failure when the pass could not finish. */
  readonly failure?: string | undefined
}

export interface PersistedCleanupIntent {
  readonly seq: number
  readonly commandId: string | null
  readonly commandPayloadHash: string | null
  readonly previewDigest: string
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function cleanupPreviewOfDetail(value: unknown): OrphanArtifactCleanupPreview | null {
  if (!isPlainObject(value) || !isPlainObject(value.preview)) return null
  const preview = value.preview as unknown as OrphanArtifactCleanupPreview
  if (preview.kind !== 'orphan-artifact-cleanup-preview' || preview.previewVersion !== 1) return null
  if (typeof preview.previewDigest !== 'string' || !/^[0-9a-f]{64}$/u.test(preview.previewDigest)) return null
  if (!Array.isArray(preview.referencedRelativePaths) || !Array.isArray(preview.candidates)) return null
  return preview
}

function cleanupPreviewFromEvents(events: readonly AuditEventRecord[], previewDigest: string): OrphanArtifactCleanupPreview | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!
    if (event.eventType !== CLEANUP_PREVIEW_EVENT) continue
    const preview = cleanupPreviewOfDetail(event.detail)
    if (preview?.previewDigest === previewDigest) return preview
  }
  return null
}

export function cleanupPreviewCommandId(value: unknown): string | null {
  return isPlainObject(value) && typeof value.commandId === 'string' ? value.commandId : null
}

export function openCleanupIntents(events: readonly AuditEventRecord[]): Map<string, PersistedCleanupIntent> {
  const open = new Map<string, PersistedCleanupIntent>()
  for (const event of events) {
    if (!isPlainObject(event.detail)) continue
    const digest = event.detail.previewDigest
    if (typeof digest !== 'string') continue
    if (event.eventType === CLEANUP_INTENT_EVENT) {
      open.set(digest, {
        seq: event.seq,
        commandId: typeof event.detail.commandId === 'string' ? event.detail.commandId : null,
        commandPayloadHash: typeof event.detail.commandPayloadHash === 'string' ? event.detail.commandPayloadHash : null,
        previewDigest: digest,
      })
    } else if (event.eventType === CLEANUP_COMPLETED_EVENT || event.eventType === CLEANUP_FAILED_EVENT) {
      open.delete(digest)
    }
  }
  return open
}

export function cleanupTerminalOfEvents(events: readonly AuditEventRecord[], previewDigest: string): { readonly state: 'completed' | 'failed'; readonly result?: OrphanArtifactCleanupResult | undefined; readonly failure?: string | undefined } | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!
    if (!isPlainObject(event.detail) || event.detail.previewDigest !== previewDigest) continue
    if (event.eventType === CLEANUP_COMPLETED_EVENT) {
      return {
        state: 'completed',
        result: isPlainObject(event.detail.result) ? event.detail.result as unknown as OrphanArtifactCleanupResult : undefined,
      }
    }
    if (event.eventType === CLEANUP_FAILED_EVENT) {
      return {
        state: 'failed',
        failure: typeof event.detail.error === 'string' ? event.detail.error : 'the cleanup execution failed without a durable error message',
        ...isPlainObject(event.detail.result) ? { result: event.detail.result as unknown as OrphanArtifactCleanupResult } : {},
      }
    }
  }
  return null
}

function cleanupTerminalState(events: readonly AuditEventRecord[], previewDigest: string): 'completed' | 'failed' | null {
  return cleanupTerminalOfEvents(events, previewDigest)?.state ?? null
}

export function cleanupPreviewForCommand(events: readonly AuditEventRecord[], commandId: string): OrphanArtifactCleanupPreview | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!
    if (event.eventType !== CLEANUP_PREVIEW_EVENT || cleanupPreviewCommandId(event.detail) !== commandId) continue
    return cleanupPreviewOfDetail(event.detail)
  }
  return null
}

function artifactReferencesOf(tx: FusionTransaction): readonly string[] {
  return [...new Set(tx.artifacts().map(record => record.relativePath))].sort()
}

/**
 * Explain why a domain is not quiescent enough for destructive artifact cleanup.
 *
 * This is deliberately broader than the durable artifact-reference check: the
 * filesystem scan and unlink can never join the SQLite transaction, so Phase 1
 * cleanup is allowed only when no live execution, pending approval, uncertain
 * recovery, unresolved native effect, live activation/handoff or open batch can
 * still produce a new artifact reference. Historical stopped/cancelled rows do
 * not block cleanup; their artifact rows remain protected by the reference set.
 */
export function cleanupDomainRefusals(tx: FusionTransaction): readonly string[] {
  const collaboration = tx.collaboration()
  if (collaboration === undefined) return ['the collaboration domain no longer exists']
  const refusals: string[] = []
  if (collaboration.phase !== 'idle' && collaboration.phase !== 'stopped') {
    refusals.push('execution phase ' + collaboration.phase + ' is not idle or fully stopped')
  }
  if (collaboration.convergence === 'cancel-requested' || collaboration.convergence === 'uncertain') {
    refusals.push('native execution convergence is ' + collaboration.convergence)
  }
  const pendingApprovals = [
    ...tx.approvalsInState('pending'),
    ...tx.approvalsInState('resolving'),
    ...tx.approvalsInState('uncertain'),
  ]
  if (pendingApprovals.length > 0) refusals.push(String(pendingApprovals.length) + ' approval(s) are pending, resolving or uncertain')
  const recoveryCases = tx.openRecoveryCases()
  if (recoveryCases.length > 0) refusals.push(String(recoveryCases.length) + ' recovery case(s) are unresolved')
  const liveActivations = tx.activations().filter(activation =>
    activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started' || activation.state === 'uncertain')
  if (liveActivations.length > 0) refusals.push(String(liveActivations.length) + ' activation(s) are live or uncertain')
  const openHandoffs = [
    ...tx.handoffsInPhase('prepared'),
    ...tx.handoffsInPhase('committed'),
    ...tx.handoffsInPhase('uncertain'),
  ]
  if (openHandoffs.length > 0) refusals.push(String(openHandoffs.length) + ' handoff(s) are pending or uncertain')
  const unresolvedEffects = [
    ...tx.effectsInState('intended'),
    ...tx.effectsInState('sent'),
    ...tx.effectsInState('uncertain'),
  ]
  if (unresolvedEffects.length > 0) refusals.push(String(unresolvedEffects.length) + ' native effect(s) are unresolved')
  const openBatches = tx.batches().filter(batch => isOpenBatch(batch.status))
  if (openBatches.length > 0) refusals.push(String(openBatches.length) + ' batch(es) are still open')
  return refusals
}

function assertCleanupDomainQuiescent(tx: FusionTransaction): void {
  const refusals = cleanupDomainRefusals(tx)
  if (refusals.length > 0) {
    throw new FusionModeError('INVALID_STATE', 'orphan artifact cleanup is refused while ' + refusals.join('; '))
  }
}

function sameStringList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export function errorTextOf(error: unknown): string {
  return error instanceof Error ? error.name + ': ' + error.message : String(error)
}

/**
 * @internal Push one withdrawn native activation when its generation was live.
 *
 * Callers pass the same `live` observation used by the ownership decision; a
 * non-live generation contributes no cancellation.
 * @param live - whether the activation could still produce a native effect.
 * @param activation - the activation being withdrawn, when one exists.
 * @param liveActivations - collected native cancellations.
 * @param cancel - native cancellation journal write.
 */
export function recordWithdrawnActivationIfLive(
  live: boolean,
  activation: ActivationIntentRecord | undefined,
  liveActivations: StoppedActivation[],
  cancel: (activationId: ActivationIntentRecord['activationId']) => void,
): void {
  if (live) {
    const withdrawn = activation!
    cancel(withdrawn.activationId)
    liveActivations.push({ activationId: withdrawn.activationId, sessionId: withdrawn.nativeSessionId })
  }
}

/**
 * @internal Read the exact batch objective from the request or its plan.
 * @param input - validated batch input.
 * @param plan - current plan of the user task.
 * @returns the explicit trimmed objective, or the plan objective.
 */
export function batchObjectiveOf(
  input: { readonly objective?: string },
  plan: { readonly objective: string },
): string {
  return (input.objective?.trim() ?? '') === '' ? plan.objective : (input.objective?.trim() ?? plan.objective)
}

/**
 * @internal Bounded objective facts of one forced handoff report.
 * @param fallback - runtime fallback facts, when the end was classified.
 * @param stopReason - native stop reason.
 * @returns the exact reason/fault/trigger values the durable rows carry.
 */
export function forcedHandoffSummary(
  fallback: ForcedFallbackFacts | undefined,
  stopReason: string,
): { readonly reason: string | null; readonly fault: ForcedFallbackFacts['fault']; readonly triggerJson: string } {
  return {
    reason: fallback?.fault ?? null,
    fault: fallback?.fault ?? 'abnormal-end',
    triggerJson: JSON.stringify({ stopReason, errorSignature: fallback?.errorSignature ?? '', evidenceRefs: fallback?.evidenceRefs ?? [] }).slice(0, 4000),
  }
}

/**
 * @internal Keyset cursor of one communication page.
 * @param scope - owning reference scope.
 * @param filter - normalized filter fingerprint.
 * @param order - ordering identifier.
 * @param kept - records kept by the page budget.
 * @returns the cursor, or null when no record was kept.
 */
export function communicationPageCursor(
  scope: ReferenceScope,
  filter: string,
  order: string,
  kept: readonly { readonly seq: number }[],
): string | null {
  const last = kept[kept.length - 1]
  return last === undefined ? null : encodeCursor({ scopeTag: scope.scopeTag, filter, order, position: { primary: last.seq, secondary: '' } })
}

/**
 * @internal Keyset cursor of one raw-evidence page.
 * @param scope - owning reference scope.
 * @param filter - normalized filter fingerprint.
 * @param order - ordering identifier.
 * @param rows - page rows read from the store.
 * @param kept - records kept by the page budget.
 * @returns the cursor, or null when no record was kept.
 */
export function toolEvidencePageCursor(
  scope: ReferenceScope,
  filter: string,
  order: string,
  rows: readonly ToolEvidenceRecord[],
  kept: readonly unknown[],
): string | null {
  const record = rows[kept.length - 1]
  return record === undefined
    ? null
    : encodeCursor({ scopeTag: scope.scopeTag, filter, order, position: { primary: record.occurrenceSeq, secondary: record.evidenceId } })
}

/**
 * @internal Durable content-generation proof of one Lead task acceptance.
 * @param task - judged Lead task.
 * @param taskId - trimmed task identity the conclusion names.
 * @returns the singleton content proof, or null when the generation is legacy.
 */
export function leadTaskContentProof(
  task: PlanTaskRecord,
  taskId: string,
): readonly { readonly taskId: string; readonly contentRevision: number }[] | null {
  return task.contentRevision === null || task.contentRevision === undefined
    ? null
    : [{ taskId, contentRevision: task.contentRevision }]
}

/** The durable collaboration coordinator. */
export class FusionCoordinator {
  private readonly store: FusionStore

  private readonly queue = new DomainCommandQueue()

  private readonly now: () => Date

  private readonly logger: FusionLogger | undefined

  private readonly nextSessionId: () => string

  private readonly generateId: (prefix: string) => string

  private readonly routing: FusionRoutingConfig

  private readonly sidekickPreset: string | null

  private readonly continuationTtlMs: number | null

  private readonly artifactRootOf: ((leadSessionId: LeadSessionId) => string) | undefined

  private readonly artifactStoreOf: ((leadSessionId: LeadSessionId, root: string) => ArtifactStore) | undefined

  private readonly authorities = new Map<string, ExecutionAuthority>()

  private readonly bindingsBySession = new Map<string, RoleBindingRecord>()

  private readonly domains = new Set<string>()

  constructor(options: FusionCoordinatorOptions) {
    this.store = options.store
    this.now = options.now ?? (() => new Date())
    this.logger = options.logger
    this.nextSessionId = options.nextSessionId ?? (() => `fusion-sidekick-${randomUUID()}`)
    this.generateId = options.generateId ?? (prefix => `${prefix}_${randomUUID()}`)
    this.routing = options.routing ?? {}
    this.sidekickPreset = options.sidekickPreset ?? null
    this.continuationTtlMs = options.continuationTtlMs ?? null
    this.artifactRootOf = options.artifactRootOf
    this.artifactStoreOf = options.artifactStoreOf
  }

  // --------------------------------------------------------- lifecycle

  /**
   * Apply conservative startup recovery and rebuild the authority projection.
   * @returns the recovery report.
   */
  recover(): RecoveryReport {
    const report = recoverFusionState(this.store, { now: this.now })
    this.refreshAll()
    if (report.uncertain > 0 || report.unknownEffects > 0) {
      this.logger?.warn(`fusion mode: recovery froze ${report.uncertain} domain(s) unclear and ${report.unknownEffects} unknown native effect(s)`)
    }
    return report
  }

  /**
   * Build and persist one exact dry-run preview of aged orphan artifact bytes.
   *
   * The preview itself is durable audit state: a later confirmation may only
   * name its digest, never a client-supplied file list. References are read
   * again in the committing transaction so a concurrent reference change makes
   * the preview stale instead of silently weakening protection.
   * @param request - trusted Lead actor, optional command journal and test age override.
   * @returns the persisted preview and whether this command was a replay.
   */
  async previewOrphanArtifactCleanupForDomain(request: {
    readonly actor: TrustedActor
    readonly control: ControlCommandRequest
    readonly olderThanMs?: number
  }): Promise<OrphanArtifactCleanupPreviewAdmission> {
    const lead = request.actor.leadSessionId
    return this.queue.run(lead, async () => {
      const artifactStore = this.cleanupArtifactStore(lead)
      const olderThanMs = request.olderThanMs ?? ORPHAN_ARTIFACT_CLEANUP_OLDER_THAN_MS
      const initialReferences = this.store.transaction(lead, tx => {
        this.validateControlActor(tx, request.actor)
        assertCleanupDomainQuiescent(tx)
        return artifactReferencesOf(tx)
      })
      const preview = await previewOrphanArtifactCleanup(
        artifactStore,
        initialReferences,
        olderThanMs,
        this.now,
        ORPHAN_ARTIFACT_CLEANUP_PREVIEW_LIMIT,
      )
      return this.store.transaction(lead, tx => {
        this.validateControlActor(tx, request.actor)
        const stamp = this.nowIso()
        const journal = this.journalControl(tx, 'cleanup-preview', request.control, stamp)
        if (journal === 'replay') {
          const existing = cleanupPreviewForCommand(this.store.listAuditEvents(lead), request.control.commandId)
          if (existing === null) throw new FusionModeError('INVALID_STATE', 'the cleanup preview command was journaled but its durable preview is missing')
          return { preview: existing, replayed: true }
        }
        assertCleanupDomainQuiescent(tx)
        const committedReferences = artifactReferencesOf(tx)
        if (!sameStringList(committedReferences, initialReferences)) {
          throw new FusionModeError('CONFLICT', 'the artifact reference set changed while the cleanup preview was being built; preview again')
        }
        this.appendAudit(tx, CLEANUP_PREVIEW_EVENT, request.actor.sessionId, null, {
          cleanupVersion: 1,
          commandId: request.control.commandId,
          preview,
        })
        return { preview, replayed: false }
      })
    })
  }

  /**
   * Execute one previously persisted preview after explicit trusted user confirmation.
   *
   * The durable intent is committed before the first file deletion. File work
   * then runs inside the per-domain command queue but outside SQLite, because a
   * filesystem unlink cannot join a SQLite transaction; the completion or the
   * failure is appended as a second durable fact. A crash between those facts
   * is recovered by {@link recoverInterruptedOrphanArtifactCleanups}.
   * @param request - trusted Lead actor, preview digest, explicit token and command journal.
   * @returns the terminal execution admission.
   */
  async confirmOrphanArtifactCleanupForDomain(request: {
    readonly actor: TrustedActor
    readonly previewDigest: string
    readonly confirm: string
    readonly control: ControlCommandRequest
  }): Promise<OrphanArtifactCleanupExecutionAdmission> {
    if (request.confirm !== ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION) {
      throw new FusionModeError('INVALID_ARGUMENT', 'orphan artifact cleanup requires the exact DELETE_PREVIEWED_ORPHAN_ARTIFACTS confirmation')
    }
    if (!/^[0-9a-f]{64}$/u.test(request.previewDigest)) {
      throw new FusionModeError('INVALID_ARGUMENT', 'the cleanup preview digest must be the lowercase SHA-256 shown by cleanup-preview')
    }
    const lead = request.actor.leadSessionId
    return this.queue.run(lead, async () => {
      const prepared = this.store.transaction(lead, tx => {
        this.validateControlActor(tx, request.actor)
        const stamp = this.nowIso()
        const journal = this.journalControl(tx, 'cleanup-confirm', request.control, stamp)
        const events = this.store.listAuditEvents(lead)
        const terminal = cleanupTerminalOfEvents(events, request.previewDigest)
        if (terminal !== null) return { kind: 'terminal' as const, terminal }
        const preview = cleanupPreviewFromEvents(events, request.previewDigest)
        if (preview === null) {
          throw new FusionModeError('INVALID_ARGUMENT', 'no durable orphan artifact cleanup preview matches this digest in this collaboration domain')
        }
        assertCleanupDomainQuiescent(tx)
        const references = artifactReferencesOf(tx)
        if (!sameStringList(references, preview.referencedRelativePaths)) {
          throw new FusionModeError('CONFLICT', 'the artifact reference set changed after the cleanup preview; preview again before confirming')
        }
        const open = openCleanupIntents(events)
        const other = [...open.values()].find(intent => intent.previewDigest !== request.previewDigest)
        if (other !== undefined) {
          throw new FusionModeError('CONFLICT', 'another interrupted orphan artifact cleanup must reach its durable terminal state before a new one can start')
        }
        let intent = open.get(request.previewDigest)
        if (intent === undefined) {
          if (journal === 'replay') {
            throw new FusionModeError('INVALID_STATE', 'the cleanup confirmation command was journaled but its durable execution intent is missing')
          }
          this.appendAudit(tx, CLEANUP_INTENT_EVENT, request.actor.sessionId, null, {
            cleanupVersion: 1,
            commandId: request.control.commandId,
            commandPayloadHash: request.control.payloadHash,
            previewDigest: request.previewDigest,
          })
          intent = {
            seq: tx.collaboration()!.seq,
            commandId: request.control.commandId,
            commandPayloadHash: request.control.payloadHash,
            previewDigest: request.previewDigest,
          }
        }
        return { kind: 'execute' as const, intent }
      })
      if (prepared.kind === 'terminal') {
        return { replayed: true, state: prepared.terminal.state, result: prepared.terminal.result, failure: prepared.terminal.failure }
      }
      return this.executePersistedCleanupIntent(lead, prepared.intent)
    })
  }

  /**
   * Finish user-authorized cleanup intents interrupted by a Host crash.
   *
   * This is not automatic retention: every recovered intent already carries a
   * trusted user confirmation and an exact digest-bound preview. References are
   * strictly re-read before any remaining unlink; drift closes the intent as a
   * failure and requires a fresh preview instead of deleting from stale facts.
   * @returns how many durable intents reached a terminal audit state.
   */
  async recoverInterruptedOrphanArtifactCleanups(): Promise<number> {
    let recovered = 0
    for (const collaboration of this.store.listCollaborations()) {
      const lead = collaboration.leadSessionId
      recovered += await this.queue.run(lead, async () => {
        let count = 0
        for (;;) {
          const events = this.store.listAuditEvents(lead)
          const intent = [...openCleanupIntents(events).values()].sort((left, right) => left.seq - right.seq)[0]
          if (intent === undefined) break
          const outcome = await this.executePersistedCleanupIntent(lead, intent)
          if (outcome.replayed) {
            throw new FusionModeError('INVALID_STATE', 'the interrupted cleanup intent is inconsistent: its terminal fact already exists in the durable journal')
          }
          count += 1
        }
        return count
      })
    }
    return recovered
  }

  /** Execute one durable cleanup intent while its domain queue is already held. */
  private async executePersistedCleanupIntent(lead: LeadSessionId, intent: PersistedCleanupIntent): Promise<OrphanArtifactCleanupExecutionAdmission> {
    const initialEvents = this.store.listAuditEvents(lead)
    const alreadyTerminal = cleanupTerminalState(initialEvents, intent.previewDigest)
    if (alreadyTerminal !== null) return { replayed: true, state: alreadyTerminal }
    const preview = cleanupPreviewFromEvents(initialEvents, intent.previewDigest)
    const artifactStore = this.cleanupArtifactStore(lead)
    const prepared = this.store.transaction(lead, tx => {
      const quiescenceFailure = (() => {
        try {
          assertCleanupDomainQuiescent(tx)
          return null
        } catch (error) {
          return errorTextOf(error)
        }
      })()
      const references = artifactReferencesOf(tx)
      const authorization = intent.commandId === null ? undefined : tx.controlCommand(intent.commandId)
      const failure = preview === null
        ? 'the durable cleanup preview named by the interrupted intent is missing or unreadable'
        : quiescenceFailure !== null
          ? quiescenceFailure + '; the interrupted preview is closed without further deletion'
          : authorization?.kind !== 'cleanup-confirm' || authorization.state !== 'accepted' || authorization.payloadHash !== intent.commandPayloadHash
            ? 'the interrupted cleanup intent has no exact accepted trusted user confirmation command; it is closed without deletion'
            : sameStringList(references, preview.referencedRelativePaths)
              ? null
              : 'the artifact reference set changed while the Host was interrupted; the interrupted preview is closed without further deletion'
      if (failure !== null) {
        this.appendAudit(tx, CLEANUP_FAILED_EVENT, null, null, {
          cleanupVersion: 1,
          intentSeq: intent.seq,
          previewDigest: intent.previewDigest,
          error: failure,
          partialOutcomes: [],
        })
        return { references, failure }
      }
      return { references, failure: null }
    })
    if (prepared.failure !== null) return { replayed: false, state: 'failed', failure: prepared.failure }
    const outcomes: OrphanArtifactCleanupOutcome[] = []
    let result: OrphanArtifactCleanupResult | undefined
    let failure: string | null = null
    try {
      result = await executeOrphanArtifactCleanup({
        store: artifactStore,
        preview: preview!,
        referencedRelativePaths: prepared.references,
        confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
        now: this.now,
        onOutcome: outcome => outcomes.push(outcome),
        revalidateCandidate: () => {
          const currentReferences = this.store.transaction(lead, tx => {
            assertCleanupDomainQuiescent(tx)
            return artifactReferencesOf(tx)
          })
          if (!sameStringList(currentReferences, prepared.references)) {
            throw new FusionModeError('CONFLICT', 'the artifact reference set changed during filesystem cleanup; remaining candidates were not deleted')
          }
        },
      })
    } catch (error) {
      failure = errorTextOf(error)
    }
    return this.store.transaction(lead, tx => {
      const currentReferences = artifactReferencesOf(tx)
      const drift = !sameStringList(currentReferences, prepared.references)
      const terminalFailure = failure ?? (drift ? 'the artifact reference set changed during filesystem cleanup; partial outcomes were audited and no retry is in flight' : null)
      if (terminalFailure !== null) {
        this.appendAudit(tx, CLEANUP_FAILED_EVENT, null, null, {
          cleanupVersion: 1,
          intentSeq: intent.seq,
          previewDigest: intent.previewDigest,
          error: terminalFailure,
          partialOutcomes: outcomes,
          ...result === undefined ? {} : { result },
        })
        return { replayed: false, state: 'failed' as const, failure: terminalFailure, ...result === undefined ? {} : { result } }
      }
      this.appendAudit(tx, CLEANUP_COMPLETED_EVENT, null, null, {
        cleanupVersion: 1,
        intentSeq: intent.seq,
        previewDigest: intent.previewDigest,
        result: result!,
      })
      return { replayed: false, state: 'completed' as const, result: result! }
    })
  }

  /** Compose the artifact store of one domain for manual cleanup. */
  private cleanupArtifactStore(lead: LeadSessionId): ArtifactStore {
    if (this.artifactRootOf === undefined) {
      throw new FusionModeError('STORAGE_UNAVAILABLE', 'the Fusion artifact cleanup store is not composed for this Host')
    }
    const root = this.artifactRootOf(lead)
    return this.artifactStoreOf?.(lead, root) ?? new ArtifactStore({ root, now: this.now })
  }

  /**
   * Create the collaboration domain of one Fusion Lead Session if it is absent.
   *
   * Only a Session the host recognized as a Fusion root may call this; the
   * coordinator never infers a domain from an arbitrary Session id.
   * @param leadSessionId - the trusted Fusion root Session.
   */
  ensureLeadDomain(leadSessionId: NativeSessionId): void {
    const key = String(leadSessionId)
    if (this.domains.has(key)) return
    if (this.store.getCollaboration(brandAs<'LeadSessionId'>(key)) !== undefined) {
      this.refresh(brandAs<'LeadSessionId'>(key))
      return
    }
    const stamp = this.nowIso()
    const collaboration: CollaborationRecord = {
      leadSessionId: brandAs<'LeadSessionId'>(key),
      enabled: true,
      stateVersion: 1,
      seq: 1,
      epoch: 1,
      phase: 'idle',
      ownerSessionId: null,
      activeUserTaskId: null,
      activeBatchId: null,
      pendingHandoffId: null,
      stopRequested: false,
      pauseRequested: false,
      stopReason: null,
      pauseReason: null,
      convergence: 'idle',
      convergenceReason: null,
      reasonCode: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    this.store.transaction(collaboration.leadSessionId, tx => {
      this.insertLeadDomainShell(tx, leadSessionId, stamp)
    })
    this.refresh(collaboration.leadSessionId)
  }

  /**
   * Insert the shell of one trusted Lead domain inside an existing transaction.
   *
   * First initialization writes this shell together with a durable intent,
   * then commits the effective routing rows in a separate completion
   * transaction. The two-phase boundary is deliberate: the intent proves the
   * Session is not a true legacy one, while completion rows never appear
   * partially. This helper is also used by the legacy-compatible lazy path,
   * where it is the only fact that path persists.
   * @param tx - scoped transaction.
   * @param leadSessionId - trusted Fusion root Session.
   * @param stamp - creation timestamp.
   * @returns the inserted aggregate, or undefined when it already exists.
   */
  private insertLeadDomainShell(tx: FusionTransaction, leadSessionId: NativeSessionId, stamp: string): CollaborationRecord | undefined {
    const key = String(leadSessionId)
    if (tx.collaboration() !== undefined) return undefined
    const collaboration: CollaborationRecord = {
      leadSessionId: brandAs<'LeadSessionId'>(key),
      enabled: true,
      stateVersion: 1,
      seq: 1,
      epoch: 1,
      phase: 'idle',
      ownerSessionId: null,
      activeUserTaskId: null,
      activeBatchId: null,
      pendingHandoffId: null,
      stopRequested: false,
      pauseRequested: false,
      stopReason: null,
      pauseReason: null,
      convergence: 'idle',
      convergenceReason: null,
      reasonCode: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    tx.insertCollaboration(collaboration)
    tx.insertRoleBinding({
      leadSessionId: collaboration.leadSessionId,
      nativeSessionId: leadSessionId,
      role: 'lead',
      userTaskId: null,
      batchId: null,
      activationId: null,
      route: {},
      lifecycle: 'live',
      boundAt: stamp,
      endedAt: null,
    })
    tx.insertAuditEvent({
      leadSessionId: collaboration.leadSessionId,
      seq: 1,
      eventType: 'collaboration.created',
      actorSessionId: leadSessionId,
      handoffId: null,
      detail: { preset: FUSION_MODE_ID },
      createdAt: stamp,
    })
    return collaboration
  }

  /**
   * Atomically persist the intent of one first initialization.
   *
   * This is the durable fact that distinguishes a new-generation interrupted
   * initialization from a truly legacy Session. It intentionally lives in the
   * existing audit log rather than a schema extension: it is host-internal
   * recovery evidence, never a model-facing contract or a second routing
   * authority.
   * @param leadSessionId - trusted Fusion root Session.
   * @param intent - resolved deployment input and inheritance mode.
   */
  beginLeadSessionInitialization(leadSessionId: NativeSessionId, intent: { readonly leadInitializationCandidate?: ModelRoute; readonly explicitSidekick?: ModelRoute; readonly leadIsDeploymentDefault: boolean }): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    const stamp = this.nowIso()
    this.store.transaction(lead, tx => {
      const collaboration = this.insertLeadDomainShell(tx, leadSessionId, stamp)
      if (collaboration === undefined) {
        throw new FusionModeError('INVALID_STATE', 'the Fusion Lead Session already has a durable collaboration domain')
      }
      this.appendAudit(tx, 'route.initialization-intent', leadSessionId, null, {
        sidekickMode: intent.explicitSidekick === undefined ? 'inherit-effective-lead' : 'explicit-default',
        leadIsDeploymentDefault: intent.leadIsDeploymentDefault,
        ...intent.leadInitializationCandidate === undefined ? {} : { leadInitializationCandidate: intent.leadInitializationCandidate },
        ...intent.explicitSidekick === undefined ? {} : { explicitSidekick: intent.explicitSidekick },
      })
    })
    this.refresh(lead)
  }

  /**
   * Atomically commit completion of first initialization.
   *
   * The completion marker and both routing rows share one SQLite transaction.
   * If the commit fails, the durable intent remains but no partial route row or
   * completion marker survives; recovery can therefore finish the same intent
   * instead of guessing from a misleading half-created domain.
   * @param leadSessionId - trusted Fusion root Session.
   * @param routes - effective Lead evidence and frozen Sidekick route.
   * @param provenance - initialization/evidence provenance of the Lead row.
   */
  completeLeadSessionInitialization(leadSessionId: NativeSessionId, routes: { readonly lead?: ModelRoute; readonly sidekick: ModelRoute }, provenance: { readonly leadProvenance: string }): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    const stamp = this.nowIso()
    this.store.transaction(lead, tx => {
      if (tx.collaboration() === undefined) {
        throw new FusionModeError('INVALID_STATE', 'the Fusion Lead Session has no durable initialization intent')
      }
      if (tx.bindingBySession(leadSessionId)?.role !== 'lead') {
        throw new FusionModeError('INVALID_STATE', 'the Fusion Lead Session has no durable Lead binding')
      }
      if (routes.lead !== undefined && isCompleteRoute(routes.lead)) {
        tx.updateRoleBindingIdentity(leadSessionId, { route: routes.lead })
      }
      for (const role of ['lead', 'sidekick'] as const) {
        const route = routes[role]
        if (route === undefined || route.provider === undefined || route.model === undefined) continue
        tx.upsertRouteOverride({
          leadSessionId: lead,
          role,
          provider: route.provider,
          model: route.model,
          reasoningEffort: route.reasoningEffort ?? null,
          updatedAt: stamp,
        })
        this.appendAudit(tx, 'route.session-configured', null, null, {
          role,
          route: routeLabel(route),
          reason: 'created',
          ...(role === 'lead' ? { provenance: provenance.leadProvenance } : {}),
        })
      }
      this.appendAudit(tx, 'route.initialization-completed', leadSessionId, null, {
        ...routes.lead === undefined ? {} : { lead: routeLabel(routes.lead) },
        sidekick: routeLabel(routes.sidekick),
      })
    })
    this.refresh(lead)
  }

  /**
   * Observe one Lead Agent creation or native reload.
   *
   * A reloaded Session must still be the same durable Lead: a mismatching preset,
   * parent or binding is refused instead of fabricating a second collaboration
   * domain. The effective route is recorded as a snapshot for Sidekick
   * inheritance; the native Session stays authoritative for the Lead itself.
   * @param observation - host-resolved creation facts.
   * @returns whether the observation was accepted.
   * @throws {FusionModeError} when the Session cannot be the Lead of its domain.
   */
  observeLeadSession(observation: LeadSessionObservation): 'created' | 'resumed' | 'ignored' {
    if (observation.preset !== FUSION_MODE_ID) return 'ignored'
    if (observation.parentSessionId !== undefined) {
      throw new FusionModeError('NOT_AUTHORIZED', 'a subagent Session can never become the Fusion Lead of a collaboration domain')
    }
    const lead = brandAs<'LeadSessionId'>(String(observation.leadSessionId))
    this.ensureLeadDomain(observation.sessionId)
    let outcome: 'created' | 'resumed' = 'created'
    this.store.transaction(lead, tx => {
      const collaboration = this.requireCollaboration(tx)
      const binding = tx.bindingBySession(observation.sessionId)
      if (binding === undefined) {
        throw new FusionModeError('NOT_AUTHORIZED', 'the Fusion root Session has no durable Lead binding')
      }
      if (binding.role !== 'lead' || String(binding.leadSessionId) !== String(collaboration.leadSessionId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'the durable Lead binding does not belong to this collaboration domain')
      }
      if (String(observation.sessionId) !== String(collaboration.leadSessionId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'a Session other than the recorded Lead cannot drive this collaboration domain')
      }
      outcome = observation.source === 'resume' ? 'resumed' : 'created'
      const route = observation.route
      const routeUsable = route !== undefined && isCompleteRoute(route)
      if (binding.route.provider === undefined && binding.route.model === undefined && routeUsable) {
        tx.updateRoleBindingIdentity(observation.sessionId, { route })
        this.appendAudit(tx, 'lead.route-recorded', observation.sessionId, null, { route: routeLabel(route) })
      } else if (routeUsable && !routesMatch(binding.route, route)) {
        this.appendAudit(tx, 'lead.route-observed-mismatch', observation.sessionId, null, {
          recorded: routeLabel(binding.route),
          observed: routeLabel(route),
        })
      }
      if (observation.source === 'resume') {
        this.appendAudit(tx, 'lead.session-reloaded', observation.sessionId, null, { preset: observation.preset })
      }
    })
    this.refresh(lead)
    return outcome
  }

  /**
   * Record that a Lead turn started, moving an idle domain into lead-active.
   * @param leadSessionId - the trusted Fusion root Session.
   */
  leadTurnStarted(leadSessionId: NativeSessionId): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return
        // A Sidekick owns execution authority while the batch runs: a Lead turn
        // can only be a trusted wake (handoff delivery / user control).
        if (collaboration.phase === 'sidekick-active') return
        const owner = brandAs<'NativeSessionId'>(String(lead))
        if (collaboration.phase === 'idle') {
          const next: CollaborationRecord = { ...collaboration, phase: 'lead-active', ownerSessionId: owner }
          this.recordEvent(tx, next, 'turn.started', owner, null, {})
        } else if (collaboration.phase === 'lead-active' && collaboration.ownerSessionId !== owner) {
          const next: CollaborationRecord = { ...collaboration, ownerSessionId: owner }
          this.recordEvent(tx, next, 'turn.started', owner, null, { recoveredOwner: true })
        }
      })
      this.refresh(lead)
    } catch (error) {
      this.logger?.warn('fusion mode: could not record a Lead turn start: ' + String(error))
    }
  }

  /**
   * Record one trusted user input on the Lead Session.
   *
   * A message opens a new business UserTask only when no task is currently open;
   * a correction while a task is active stays in that task. Internal handoff
   * messages never reach this method, so they can never open a task.
   * @param observation - trusted user input facts.
   * @returns the task the input belongs to, when one is active.
   */
  noteUserInput(observation: UserInputObservation): UserTaskId | null {
    const lead = brandAs<'LeadSessionId'>(String(observation.leadSessionId))
    const result = this.store.transaction(lead, tx => {
      const collaboration = this.requireCollaboration(tx)
      if (String(observation.sessionId) !== String(collaboration.leadSessionId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'user input on a non-Lead Session cannot open a collaboration task')
      }
      const active = collaboration.activeUserTaskId === null ? undefined : tx.userTask(String(collaboration.activeUserTaskId))
      if (collaboration.stopRequested) {
        if (observation.nativeMessageId === undefined) return null
        const events = this.store.listAuditEvents(lead)
        const decision = this.taskDecisionFromAudit(events)
        if (decision.status === 'invalid' || collaboration.convergence !== 'settled') return null
        // One trusted new user send authorises every still-pending genuine user
        // occurrence at once. The occurrence identities stay native; this record
        // only says the execution generation may consider them. Older queued
        // occurrences are therefore never left unauthorised at the FIFO head
        // while a newer one is admitted.
        const requested = [...(observation.pendingNativeMessageIds ?? []), observation.nativeMessageId]
        const pendingOccurrences = [...new Set(requested)]
        // A replay of an already-admitted occurrence is not a new user action:
        // it must never create a second admission or a second generation.
        const admittedBefore = new Set(decision.status === 'awaiting' || decision.status === 'selected' ? decision.nativeMessageIds : [])
        const fresh = pendingOccurrences.filter(id => !admittedBefore.has(id))
        if (fresh.length === 0) return active?.userTaskId ?? null
        if (decision.status === 'awaiting' && decision.requestTurn === null) {
          this.appendAudit(tx, 'task-decision.admitted', observation.sessionId, null, {
            admissionId: decision.admissionId, stoppedEpoch: decision.stoppedEpoch,
            nativeMessageIds: fresh, text: observation.text.slice(0, 500),
          })
          return active?.userTaskId ?? null
        }
        // No decision opportunity is open (the first input after the Stop, or a
        // previous decision request ended without a selection). The durable
        // admission covers exactly the proven pending occurrences the Host
        // observed, so a consumed occurrence is never re-admitted and a
        // selection-omitted turn never strands the rest of the user queue.
        this.appendAudit(tx, 'task-decision.admitted', observation.sessionId, null, {
          admissionId: this.generateId('admission'), stoppedEpoch: decision.stoppedEpoch ?? collaboration.epoch,
          nativeMessageIds: pendingOccurrences, text: observation.text.slice(0, 500),
        })
        const next: CollaborationRecord = {
          ...collaboration, epoch: collaboration.epoch + 1, phase: 'lead-active', ownerSessionId: observation.sessionId,
          reasonCode: 'awaiting-task-decision',
        }
        this.recordEvent(tx, next, 'task-decision.awaiting', observation.sessionId, null, { nativeMessageId: observation.nativeMessageId })
        return active?.userTaskId ?? null
      }
      if (isFrozenPhase(collaboration.phase)) return null
      const stamp = this.nowIso()
      if (active !== undefined && active.status === 'active') {
        this.appendAudit(tx, 'user-task.steering', observation.sessionId, null, {
          userTaskId: active.userTaskId,
          length: observation.text.length,
        })
        return active.userTaskId
      }
      const userTaskId = brandAs<'UserTaskId'>(this.generateId('ut'))
      tx.insertUserTask({
        leadSessionId: collaboration.leadSessionId,
        userTaskId,
        status: 'active',
        objective: observation.text.length === 0 ? null : observation.text.slice(0, 500),
        createdAt: stamp,
        updatedAt: stamp,
      })
      const next: CollaborationRecord = { ...collaboration, activeUserTaskId: userTaskId }
      this.recordEvent(tx, next, 'user-task.opened', observation.sessionId, null, { userTaskId })
      return userTaskId
    })
    this.refresh(lead)
    return result
  }

  /** Last task-decision fold per domain, keyed by the highest audit sequence. */
  private readonly taskDecisionCache = new Map<string, { readonly seq: number; readonly decision: TaskDecision }>()

  /**
   * Reconstruct task-decision authority from durable audit facts only.
   * @param leadSessionId - domain to read.
   * @param knownCollaboration - already-read aggregate, when the caller has it.
   * @returns the conservative decision state; malformed facts fail closed.
   */
  taskDecisionOf(leadSessionId: LeadSessionId, knownCollaboration?: CollaborationRecord | null): TaskDecision {
    const collaboration = knownCollaboration === undefined ? this.store.getCollaboration(leadSessionId) : knownCollaboration
    if (collaboration === null || collaboration === undefined) return { status: 'invalid', stoppedEpoch: null, reason: 'domain missing' }
    // The decision is a pure fold of four audit event types. The highest audit
    // sequence is an O(log n) key: an unchanged journal returns the memo, and a
    // new decision event recomputes once. The cache is per coordinator instance
    // and per domain, so a Host restart or an unload drops it entirely.
    const seq = this.store.latestAuditSeq(leadSessionId)
    const cached = this.taskDecisionCache.get(leadSessionId)
    if (cached !== undefined && cached.seq === seq) return cached.decision
    const decision = this.taskDecisionFromAudit(this.store.listTaskDecisionAuditEvents(leadSessionId))
    this.taskDecisionCache.set(leadSessionId, { seq, decision })
    return decision
  }

  /** Fold validated task-decision journal entries without inventing missing facts. */
  private taskDecisionFromAudit(events: readonly import('@dsh-fusion-preset/contracts').AuditEventRecord[]): TaskDecision {
    let stoppedEpoch: number | null = null
    let admissionId: string | null = null
    let nativeMessageIds: string[] = []
    let requestTurn: number | null = null
    let selected: { readonly userTaskId: UserTaskId; readonly epoch: number } | null = null
    for (const event of events) {
      if (event.eventType === 'collaboration.stopped') {
        const detail = this.taskDecisionDetail(event.detail)
        if (typeof detail.epoch === 'number') stoppedEpoch = detail.epoch
        admissionId = null
        nativeMessageIds = []
        requestTurn = null
        selected = null
      }
      if (event.eventType !== 'task-decision.admitted' && event.eventType !== 'task-decision.request-started' && event.eventType !== 'task-decision.selected') continue
      const detail = this.taskDecisionDetail(event.detail)
      if (event.eventType === 'task-decision.admitted') {
        if (typeof detail.admissionId !== 'string' || typeof detail.stoppedEpoch !== 'number' || !Array.isArray(detail.nativeMessageIds) || detail.nativeMessageIds.length === 0 || detail.nativeMessageIds.some(id => typeof id !== 'string')) {
          return { status: 'invalid', stoppedEpoch, reason: 'malformed admission' }
        }
        if (admissionId !== null && detail.admissionId !== admissionId) {
          admissionId = detail.admissionId
          nativeMessageIds = []
          requestTurn = null
          selected = null
        }
        admissionId ??= detail.admissionId
        if (detail.stoppedEpoch !== stoppedEpoch) return { status: 'invalid', stoppedEpoch, reason: 'admission generation mismatch' }
        nativeMessageIds = [...nativeMessageIds, ...detail.nativeMessageIds.filter(id => !nativeMessageIds.includes(id))]
      } else if (event.eventType === 'task-decision.request-started') {
        // One decision request per claimed native turn. A later admitted
        // occurrence may ask again only at a strictly later turn, so a model
        // that omitted the selection cannot strand the still-authorised queue
        // and no turn can consume the admission twice.
        if (detail.admissionId !== admissionId || typeof detail.turn !== 'number') return { status: 'invalid', stoppedEpoch, reason: 'malformed request use' }
        if (requestTurn !== null && detail.turn <= requestTurn) return { status: 'invalid', stoppedEpoch, reason: 'malformed request use' }
        requestTurn = detail.turn
      } else {
        if (detail.admissionId !== admissionId || requestTurn === null || typeof detail.userTaskId !== 'string' || typeof detail.epoch !== 'number' || (detail.choice !== 'continue-existing' && detail.choice !== 'start-new')) {
          return { status: 'invalid', stoppedEpoch, reason: 'malformed selection' }
        }
        selected = { userTaskId: brandAs<'UserTaskId'>(detail.userTaskId), epoch: detail.epoch }
      }
    }
    if (selected !== null && admissionId !== null && requestTurn !== null && stoppedEpoch !== null) {
      return { status: 'selected', stoppedEpoch, admissionId, nativeMessageIds, requestTurn, ...selected }
    }
    if (admissionId !== null && stoppedEpoch !== null) return { status: 'awaiting', stoppedEpoch, admissionId, nativeMessageIds, requestTurn }
    return { status: 'stopped', stoppedEpoch }
  }

  /** Parse one durable journal detail object, refusing non-object values. */
  private taskDecisionDetail(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
  }

  /**
   * Consume the model request one admitted native turn may make.
   *
   * A first request opens the decision opportunity. A later turn may ask again
   * only for an occurrence this admission already covers, so a model that
   * omitted the selection cannot strand the rest of the authorised queue while
   * a crashed or synthetic turn can never reissue the decision request on its
   * own.
   * @param leadSessionId - admitted Lead domain.
   * @param turn - exact native turn that will make the request.
   * @param claimedOccurrenceId - the admitted occurrence the claiming turn proved.
   * @returns whether this turn may make its selection request.
   */
  beginTaskDecisionRequest(leadSessionId: LeadSessionId, turn: number, claimedOccurrenceId?: string): boolean {
    const result = this.store.transaction(leadSessionId, tx => {
      const collaboration = this.requireCollaboration(tx)
      const decision = this.taskDecisionFromAudit(this.store.listAuditEvents(leadSessionId))
      if (decision.status !== 'awaiting' || collaboration.convergence !== 'settled') return false
      if (decision.requestTurn !== null) {
        if (turn <= decision.requestTurn) return false
        if (claimedOccurrenceId === undefined || !decision.nativeMessageIds.includes(claimedOccurrenceId)) return false
      }
      this.appendAudit(tx, 'task-decision.request-started', brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)), null, { admissionId: decision.admissionId, turn })
      return true
    })
    this.refresh(leadSessionId)
    return result
  }

  /**
   * Commit the Lead's one Continue A / New B choice for an admitted occurrence.
   * @param request - trusted actor, native operation identity and validated choice.
   * @returns the immutable result of this native operation.
   */
  selectTask(request: TaskSelectRequest): CollabTaskSelectOutput {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => {
      const replay = this.store.listAuditEvents(lead).find(event => event.eventType === 'task-decision.selected' && this.taskDecisionDetail(event.detail).operationKey === String(request.operationKey))
      if (replay !== undefined) {
        const detail = this.taskDecisionDetail(replay.detail)
        if (detail.payloadHash !== request.payloadHash) throw new FusionModeError('CONFLICT', 'the same native task-selection operation was submitted with a different payload')
        if (typeof detail.userTaskId !== 'string' || typeof detail.epoch !== 'number' || (detail.choice !== 'continue-existing' && detail.choice !== 'start-new')) throw new FusionModeError('INVALID_STATE', 'the recorded task selection is unreadable')
        return { choice: detail.choice as CollabTaskSelectInput['choice'], userTaskId: detail.userTaskId, epoch: detail.epoch }
      }
      const collaboration = this.requireCollaboration(tx)
      const binding = this.actorBinding(tx, request.actor, collaboration)
      if (binding.role !== 'lead') throw new FusionModeError('NOT_AUTHORIZED', 'only the Lead may select the next task')
      assertEpochCurrent(request.actor.epoch, collaboration.epoch)
      const decision = this.taskDecisionFromAudit(this.store.listAuditEvents(lead))
      if (decision.status !== 'awaiting' || decision.requestTurn === null) throw new FusionModeError('INVALID_STATE', 'no admitted task decision is awaiting selection')
      if (collaboration.convergence !== 'settled') throw new FusionModeError('INVALID_STATE', 'the stopped generation has not converged')
      if (collaboration.reasonCode !== 'awaiting-task-decision') throw new FusionModeError('INVALID_STATE', 'the domain is not awaiting a task decision')
      if (request.input.choice === 'start-new' && (request.input.objective === undefined || request.input.objective.trim().length === 0)) throw new FusionModeError('INVALID_ARGUMENT', 'start-new requires an objective')
      if (request.input.choice === 'continue-existing' && request.input.objective !== undefined) throw new FusionModeError('INVALID_ARGUMENT', 'continue-existing does not accept a new objective')
      const stamp = this.nowIso()
      let userTaskId = collaboration.activeUserTaskId
      if (request.input.choice === 'continue-existing') {
        if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no retained task to continue')
        const task = tx.userTask(String(userTaskId))
        if (task === undefined || task.status !== 'active') throw new FusionModeError('INVALID_STATE', 'the retained task is not active and cannot continue')
      } else {
        if (userTaskId !== null) {
          const previous = tx.userTask(String(userTaskId))
          if (previous !== undefined) {
            if (previous.status !== 'accepted') {
              assertUserTaskStatusTransition(previous.status, 'cancelled')
              tx.updateUserTaskStatus(previous.userTaskId, 'cancelled', stamp)
            }
            const previousPlan = tx.planOfUserTask(String(previous.userTaskId))
            if (previousPlan !== undefined && previousPlan.status !== 'accepted') {
              tx.updatePlanStatus(previousPlan.planId, 'cancelled', stamp)
            }
          }
        }
        userTaskId = brandAs<'UserTaskId'>(this.generateId('ut'))
        tx.insertUserTask({ leadSessionId: collaboration.leadSessionId, userTaskId, status: 'active', objective: request.input.objective!.slice(0, 500), createdAt: stamp, updatedAt: stamp })
      }
      const epoch = collaboration.epoch + 1
      const next: CollaborationRecord = { ...collaboration, epoch, stopRequested: false, activeUserTaskId: userTaskId, activeBatchId: null, phase: 'lead-active', ownerSessionId: binding.nativeSessionId, reasonCode: null }
      this.recordEvent(tx, next, 'task-decision.selected', binding.nativeSessionId, null, {
        admissionId: decision.admissionId, stoppedEpoch: decision.stoppedEpoch, nativeMessageIds: decision.nativeMessageIds,
        requestTurn: decision.requestTurn, choice: request.input.choice, userTaskId, epoch,
        operationKey: String(request.operationKey), payloadHash: request.payloadHash,
      })
      return { choice: request.input.choice, userTaskId: String(userTaskId), epoch }
    })
    this.refresh(lead)
    return result
  }

  /**
   * Close the active user task from the Lead's explicit completion entry.
   * @param request - trusted Lead actor and delivery summary.
   * @returns the completed task.
   * @throws {FusionModeError} when no task can be completed.
   */
  completeUserTask(request: CompleteUserTaskRequest): UserTaskCompletion {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => {
      const { collaboration } = this.validateLeadActor(tx, request.actor)
      const activeId = collaboration.activeUserTaskId
      if (activeId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task to complete')
      const task = tx.userTask(String(activeId))
      if (task === undefined) throw new FusionModeError('INVALID_STATE', 'the active user task record is missing')
      if (this.hasLiveBatch(tx, task.userTaskId)) {
        throw new FusionModeError('INVALID_STATE', 'a live batch still belongs to this user task; finish or abandon it first')
      }
      const plan = tx.planOfUserTask(String(task.userTaskId))
      if (plan !== undefined && task.status !== 'accepted') {
        throw new FusionModeError('INVALID_STATE', 'this user task has a Global Plan; pass collab_global_accept before closing it')
      }
      if (plan !== undefined) {
        // No historical global pass can authorize a fresh final delivery on
        // its own: the pass must be the Lead's own current conclusion of this
        // exact plan revision, and every accepted task must still qualify.
        // Cancelled and superseded tasks stay terminal by design.
        if (plan.status !== 'accepted') {
          throw new FusionModeError('INVALID_STATE', 'the Global Plan is ' + plan.status + '; pass collab_global_accept on the current revision before closing the task')
        }
        const leadSession = String(collaboration.leadSessionId)
        const pass = tx.acceptancesOfUserTask(String(task.userTaskId)).find(acceptance =>
          acceptance.kind === 'global' &&
          acceptance.verdict === 'pass' &&
          acceptance.planId === plan.planId &&
          acceptance.planRevision === plan.revision &&
          String(acceptance.sourceSessionId) === leadSession)
        if (pass === undefined) {
          throw new FusionModeError('INVALID_STATE', 'the user task has no current Lead global pass of plan revision ' + String(plan.revision) + '; a historical pass cannot authorize final delivery')
        }
        const memo = new Map<string, boolean>()
        const unfinished = tx.planTasksOf(plan.planId).filter(entry =>
          !isTerminalPlanTaskStatus(entry.status) || (entry.status === 'accepted' && !this.taskAcceptanceQualifies(tx, entry, memo)))
        if (unfinished.length > 0) {
          throw new FusionModeError('INVALID_STATE', 'plan tasks are not finished: ' + unfinished.map(entry => String(entry.planTaskId)).join(', '))
        }
      }
      assertUserTaskStatusTransition(task.status, 'accepted')
      const stamp = this.nowIso()
      tx.updateUserTaskStatus(task.userTaskId, 'accepted', stamp)
      const next: CollaborationRecord = { ...collaboration, activeUserTaskId: null }
      this.recordEvent(tx, next, 'user-task.completed', request.actor.sessionId, null, {
        userTaskId: task.userTaskId,
        summary: request.summary.slice(0, 500),
      })
      return { userTaskId: task.userTaskId, status: 'accepted' as const }
    })
    this.refresh(lead)
    return result
  }

  /**
   * Record that a bound Sidekick is waiting for a native approval decision.
   * @param sessionId - the asking Sidekick Session.
   */
  markWaitingApproval(sessionId: NativeSessionId): void {
    this.transitionApprovalPhase(sessionId, 'waiting-approval')
  }

  /**
   * Record that a native approval decision settled and the Sidekick continues.
   * @param sessionId - the asking Sidekick Session.
   */
  markApprovalSettled(sessionId: NativeSessionId): void {
    this.transitionApprovalPhase(sessionId, 'sidekick-active')
  }

  /** Move one owned Sidekick between sidekick-active and waiting-approval. */
  private transitionApprovalPhase(sessionId: NativeSessionId, phase: 'waiting-approval' | 'sidekick-active'): void {
    const binding = this.bindingsBySession.get(String(sessionId))
    if (binding === undefined || binding.leadSessionId === undefined) return
    const lead = brandAs<'LeadSessionId'>(String(binding.leadSessionId))
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return
        if (collaboration.ownerSessionId !== sessionId) return
        if (collaboration.phase === phase) return
        const legal = phase === 'waiting-approval'
          ? collaboration.phase === 'sidekick-active'
          : collaboration.phase === 'waiting-approval'
        if (!legal) return
        const next: CollaborationRecord = { ...collaboration, phase }
        this.recordEvent(tx, next, phase === 'waiting-approval' ? 'approval.waiting' : 'approval.settled', sessionId, null, {})
      })
      this.refresh(lead)
    } catch (error) {
      this.logger?.warn('fusion mode: could not record an approval phase change: ' + String(error))
    }
  }

  /**
   * Read the latest execution authority of one domain.
   * @param leadSessionId - domain key.
   * @returns the authority projection, or undefined when the domain is unknown.
   */
  authorityOf(leadSessionId: string): ExecutionAuthority | undefined {
    return this.authorities.get(leadSessionId)
  }

  /**
   * Read the role binding of one native Session.
   * @param sessionId - native Session id.
   * @returns the binding, or undefined when the Session is not bound.
   */
  bindingOf(sessionId: string): RoleBindingRecord | undefined {
    return this.bindingsBySession.get(sessionId)
  }

  /**
   * Resolve the trustworthy domain of one Session for evidence attribution.
   * @param sessionId - native Session id.
   * @returns the domain key, or undefined.
   */
  evidenceLeadOf(sessionId: string): LeadSessionId | undefined {
    const binding = this.bindingsBySession.get(sessionId)
    if (binding !== undefined) return binding.leadSessionId
    if (this.domains.has(sessionId)) return brandAs<'LeadSessionId'>(sessionId)
    return undefined
  }

  /**
   * Whether one Session is a bound role of a Fusion domain.
   * @param sessionId - native Session id.
   * @returns whether the Session is bound.
   */
  isBound(sessionId: string): boolean {
    return this.bindingsBySession.has(sessionId)
  }

  /**
   * Evaluate whether a bound Session may execute a business tool right now.
   * @param sessionId - native Session id.
   * @returns the decision; non-Fusion Sessions are not bound and report refusal.
   */
  evaluateExecution(sessionId: string): ExecutionDecision {
    const binding = this.bindingsBySession.get(sessionId)
    if (binding === undefined) {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'this Session is not bound to a collaboration domain' }
    }
    const authority = this.authorities.get(String(binding.leadSessionId))
    if (authority === undefined) {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'the collaboration domain is unknown' }
    }
    if (authority.stopRequested && this.store.getCollaboration(binding.leadSessionId)?.reasonCode !== 'task-selected') {
      return { allowed: false, code: 'STOPPED', reason: 'the collaboration domain was stopped by the user' }
    }
    if (isFrozenPhase(authority.phase)) {
      return {
        allowed: false,
        code: authority.phase === 'uncertain' ? 'UNCERTAIN_EFFECT' : 'INVALID_STATE',
        reason: `the collaboration domain is ${authority.phase}`,
      }
    }
    if (binding.lifecycle !== 'live') {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: `the ${binding.role} binding is ${binding.lifecycle}, not live` }
    }
    if (authority.ownerSessionId !== binding.nativeSessionId) {
      return {
        allowed: false,
        code: 'INVALID_STATE',
        reason: `this Session does not own the collaboration domain; the owner is ${authority.ownerSessionId ?? 'nobody'}`,
      }
    }
    // While a steering correction converges, the Lead already owns the domain:
    // only collaboration tools stay refused until the old generation settles.
    const leadInterrupting = binding.role === 'lead' && authority.phase === 'interrupting'
    const phaseAdmits = binding.role === 'lead' ? authority.phase === 'lead-active' || leadInterrupting : authority.phase === 'sidekick-active'
    if (!phaseAdmits) {
      return { allowed: false, code: 'INVALID_STATE', reason: `the ${binding.role} role cannot execute business tools while the domain is ${authority.phase}` }
    }
    return { allowed: true }
  }

  /**
   * Evaluate whether one bound Sidekick may still ask for a native approval.
   *
   * This is deliberately a different predicate from {@link evaluateExecution}:
   * a Sidekick waiting for an approval is in `waiting-approval`, which is a
   * legal state for the question but not for starting another business tool.
   * The approval is accepted only for the live activation of the current
   * generation, inside an open batch and an active user task. A withdrawn,
   * paused, stopped or uncertain domain, a retained/ended binding, or an
   * activation of an older epoch is refused; the caller then fails the native
   * question closed instead of handing it back to the native answerer chain.
   * @param sessionId - native Session that asked.
   * @returns the decision; the caller must not fall through to `next()` on refusal.
   */
  evaluateApprovalRequest(sessionId: string): ExecutionDecision {
    const binding = this.bindingsBySession.get(sessionId)
    if (binding === undefined) {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'this Session is not bound to a collaboration domain' }
    }
    if (binding.role !== 'sidekick') {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'only a Sidekick approval may enter the Fusion hold path' }
    }
    const authority = this.authorities.get(String(binding.leadSessionId))
    if (authority === undefined) {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'the collaboration domain is unknown' }
    }
    if (authority.stopRequested) {
      return { allowed: false, code: 'STOPPED', reason: 'the collaboration domain was stopped by the user' }
    }
    if (this.store.getCollaboration(binding.leadSessionId)?.pauseRequested === true) {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the collaboration domain is paused' }
    }
    if (isFrozenPhase(authority.phase)) {
      return { allowed: false, code: 'INVALID_STATE', reason: `the collaboration domain is ${authority.phase}` }
    }
    if (binding.lifecycle !== 'live') {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: `the Sidekick binding is ${binding.lifecycle}, not live` }
    }
    if (authority.ownerSessionId !== binding.nativeSessionId) {
      return { allowed: false, code: 'INVALID_STATE', reason: 'this Sidekick does not own the collaboration domain' }
    }
    if (authority.phase !== 'sidekick-active' && authority.phase !== 'waiting-approval') {
      return { allowed: false, code: 'INVALID_STATE', reason: `an approval is not admissible while the domain is ${authority.phase}` }
    }
    const snapshot = this.snapshot(binding.leadSessionId)
    const activation = binding.activationId === null
      ? undefined
      : snapshot.activations.find(entry => String(entry.activationId) === String(binding.activationId))
    if (activation === undefined || activation.state !== 'started') {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the asking Sidekick has no started activation in this generation' }
    }
    if (activation.epoch !== authority.epoch) {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the asking activation belongs to an older execution generation' }
    }
    if (String(activation.nativeSessionId) !== String(binding.nativeSessionId)) {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the activation does not belong to the asking Session' }
    }
    const batch = binding.batchId === null ? undefined : snapshot.batches.find(entry => String(entry.batchId) === String(binding.batchId))
    if (batch === undefined || !isOpenBatch(batch.status)) {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the asking Sidekick has no open batch' }
    }
    const task = binding.userTaskId === null ? undefined : snapshot.userTasks.find(entry => String(entry.userTaskId) === String(binding.userTaskId))
    if (task === undefined || task.status !== 'active') {
      return { allowed: false, code: 'INVALID_STATE', reason: 'the asking Sidekick has no active user task' }
    }
    return { allowed: true }
  }

  /**
   * Refuse a direct user message delivered to a Sidekick Session.
   *
   * The pinned runtime has no public pre-append veto: the message is already in
   * the Sidekick's durable log when the Host observes it. The only safe
   * response is to retire the tainted execution identity so the refused text
   * can never enter a later same-Session resume. That retirement is scoped to
   * the identity that was actually addressed:
   *
   * - The current live owner is withdrawn together with the generation it owns:
   *   its approvals are cancelled, its activation becomes uncertain, its batch
   *   is interrupted and the domain returns to the Lead.
   * - A historical, retained or retired Sidekick is quarantined alone. Its own
   *   binding ends, its own batch is interrupted and any stale activation it
   *   still holds is marked uncertain, but the current generation's epoch, owner,
   *   approvals, pending handoff and convergence are left untouched. A historical
   *   Session whose binding already ended is an idempotent refusal with no
   *   domain write at all.
   * - After a permanent Stop nothing in the Stop contract is relaxed; only the
   *   tainted Session's own residual activation is quarantined.
   *
   * The caller never creates a replacement Sidekick and never replays the
   * refused text: the user task continues only through a new batch.
   * @param leadSessionId - domain the caller believes owns the Session.
   * @param sessionId - Sidekick Session that received direct input.
   * @param reason - bounded audit reason.
   * @returns the native activations to cancel and the scope of the withdrawal.
   */
  refuseSidekickInput(leadSessionId: LeadSessionId, sessionId: NativeSessionId, reason: string): SidekickInputRefusal {
    // The durable activation names the real domain; the caller's locator is only
    // a fallback for a binding that has no activation yet.
    const located = this.store.findActivationBySession(sessionId)
    const lead = brandAs<'LeadSessionId'>(String(located?.leadSessionId ?? leadSessionId))
    const outcome = this.store.transaction(lead, tx => {
      const collaboration = tx.collaboration()
      if (collaboration === undefined) return { liveActivations: [], scope: 'refused' as const }
      const binding = tx.bindingBySession(sessionId)
      if (binding === undefined || binding.role !== 'sidekick') return { liveActivations: [], scope: 'refused' as const }
      const stamp = this.nowIso()
      const activation = binding.activationId === null ? undefined : tx.activationById(String(binding.activationId))
      const activationLive = activation !== undefined
        && (activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')
      const batch = binding.batchId === null ? undefined : tx.batch(String(binding.batchId))
      const ownsGeneration = collaboration.ownerSessionId !== null
        && String(collaboration.ownerSessionId) === String(sessionId)
        && binding.lifecycle === 'live'
        && activationLive
        && activation.nativeSessionId === sessionId
        && activation.epoch === collaboration.epoch
        && batch !== undefined
        && isOpenBatch(batch.status)
      if (!ownsGeneration) {
        // The addressed identity is not the current execution generation, so a
        // domain-wide withdrawal here would cancel work the user never touched.
        // Quarantine only this Session's own residual authority.
        const liveActivations: StoppedActivation[] = []
        if (activationLive) {
          tx.updateActivation(activation.activationId, 'uncertain', stamp)
          liveActivations.push({ activationId: activation.activationId, sessionId: activation.nativeSessionId })
        }
        const wasLive = binding.lifecycle !== 'ended'
        if (wasLive) tx.updateRoleBinding(sessionId, 'ended', stamp)
        let interrupted = false
        if (batch !== undefined && isOpenBatch(batch.status)) {
          // Only this Session's own occurrences are withdrawn: a pending approval
          // of the current Sidekick is never cancelled by a historical input.
          for (const record of tx.approvalsInState('pending')) {
            if (String(record.sourceSessionId) !== String(sessionId)) continue
            tx.updateApprovalState(record.approvalId, 'cancelled', stamp)
            this.appendApprovalCancelAudit(tx, record, reason)
          }
          tx.updateBatchStatus(batch.batchId, 'interrupted', stamp)
          interrupted = true
        }
        if (wasLive || interrupted || liveActivations.length > 0) {
          this.appendAudit(tx, 'sidekick.input-refused-session', sessionId, null, {
            reason: reason.slice(0, 300),
            scope: 'session-quarantine',
          })
          return { liveActivations, scope: 'session-quarantine' as const }
        }
        // Already retired: an idempotent refusal writes nothing.
        return { liveActivations, scope: 'refused' as const }
      }
      const liveActivations: StoppedActivation[] = []
      this.cancelApprovalsTx(tx, reason)
      recordWithdrawnActivationIfLive(activationLive, activation, liveActivations, activationId => tx.updateActivation(activationId, 'uncertain', stamp))
      tx.updateRoleBinding(sessionId, 'ended', stamp)
      if (batch !== undefined && isOpenBatch(batch.status)) tx.updateBatchStatus(batch.batchId, 'interrupted', stamp)
      const phase: CollaborationRecord['phase'] = collaboration.activeUserTaskId === null ? 'idle' : 'lead-active'
      const next: CollaborationRecord = {
        ...collaboration,
        phase,
        ownerSessionId: phase === 'lead-active' ? brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)) : null,
        epoch: collaboration.epoch + 1,
        convergence: 'cancel-requested',
        convergenceReason: null,
        pendingHandoffId: null,
        reasonCode: 'sidekick-input-refused',
      }
      this.recordEvent(tx, next, 'sidekick.input-refused', sessionId, null, { reason: reason.slice(0, 300), scope: 'domain-withdrawal' })
      return { liveActivations, scope: 'domain-withdrawal' as const }
    })
    if (outcome.scope !== 'refused') this.refresh(lead)
    return outcome
  }

  /** Append the audit row of one approval the Session-scoped refusal cancelled. */
  private appendApprovalCancelAudit(tx: FusionTransaction, record: ApprovalRequestMetadata, reason: string): void {
    this.appendAudit(tx, 'approval.cancelled', record.sourceSessionId, null, { approvalId: record.approvalId, reason: reason.slice(0, 200) })
  }

  /**
   * Verify one freshly created or resumed child Session against its persisted activation.
   *
   * A Session is recognized as a Fusion Sidekick only when a durable activation
   * intent reserves exactly its id, the native parent and preset agree, and the
   * activation belongs to the current generation. A Session that merely selected
   * the Sidekick preset has no claim.
   * @param request - child identity as recorded in the Session header.
   * @returns the verified claim, or undefined when the child is not a valid Sidekick.
   */
  claimSidekickSession(request: SidekickClaimRequest): SidekickClaim | undefined {
    const located = this.store.findActivationBySession(request.sessionId)
    if (located === undefined) return undefined
    const claim = this.store.transaction(located.leadSessionId, tx => {
      const collaboration = tx.collaboration()
      if (collaboration === undefined) return undefined
      const activation = tx.activationBySession(request.sessionId)
      if (activation === undefined || activation.activationId !== located.activationId) return undefined
      // Opening a historical Sidekick Session is navigation, not an activation
      // start. A terminal activation keeps its identity and its audit outcome;
      // only a pending activation may be claimed, and only a pending one that
      // fails the identity check is a tampering attempt worth failing.
      if (activation.state !== 'prepared' && activation.state !== 'starting') return undefined
      const binding = tx.bindingBySession(request.sessionId)
      const reason = this.identityMismatch(collaboration, activation, request, binding)
      if (reason !== null) {
        const stamp = this.nowIso()
        tx.updateActivation(activation.activationId, 'failed', stamp)
        if (binding !== undefined) tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
        this.appendAudit(tx, 'activation.identity-rejected', request.sessionId, activation.handoffId, { reason })
        return undefined
      }
      const resumed = binding !== undefined && (binding.lifecycle === 'retained' || binding.lifecycle === 'live')
      const continuation = activation.continuationId === null
        ? null
        : tx.continuation(String(activation.continuationId))?.prompt ?? null
      tx.updateRoleBindingIdentity(request.sessionId, { lifecycle: 'live', activationId: String(activation.activationId), endedAt: null })
      this.appendAudit(tx, 'activation.identity-verified', request.sessionId, activation.handoffId, {
        activationId: activation.activationId,
        parentSessionId: request.parentSessionId,
        source: request.source,
        resumed: resumed === true,
      })
      const verifiedBinding = tx.bindingBySession(request.sessionId)
      if (verifiedBinding === undefined) return undefined
      return {
        binding: verifiedBinding,
        activation,
        continuation,
        context: this.activationContextPlan(tx, activation),
        resumed: resumed === true,
      }
    })
    this.refresh(located.leadSessionId)
    return claim
  }

  /**
   * Read one durable handoff of this domain.
   *
   * The narrow read exists for presentation reconciliation: the host resolves
   * exactly the record it intends to show instead of materializing a snapshot.
   * @param leadSessionId - domain key.
   * @param handoffId - durable handoff identity.
   * @returns the handoff, or undefined when it does not exist.
   */
  handoffOf(leadSessionId: LeadSessionId, handoffId: string): HandoffRecord | undefined {
    return this.store.getHandoff(leadSessionId, handoffId)
  }

  /**
   * List the durable handoffs of one domain for presentation reconciliation.
   * @param leadSessionId - domain key.
   * @returns every durable handoff row of the domain.
   */
  handoffsOf(leadSessionId: LeadSessionId): readonly HandoffRecord[] {
    return this.store.listHandoffs(leadSessionId)
  }

  /**
   * Read the reserved initial user message id one confirmed start-activation
   * effect of one child Session carries.
   *
   * The rc.5 subagent runtime reserves the child Session id and returns the
   * exact id of the initial user message it committed in the start-activation
   * receipt; the Host stores that receipt as the effect's native receipt. That
   * durable fact — never the prompt text and never the first logged row — is
   * the only proof of what the legal activation input was. A missing, fallback
   * or empty receipt proves nothing and yields `undefined`.
   * @param leadSessionId - domain key.
   * @param sessionId - Sidekick Session whose initial message is asked for.
   * @returns the exact reserved message id, or undefined when it cannot be proven.
   */
  sidekickInitialMessageId(leadSessionId: LeadSessionId, sessionId: NativeSessionId): string | undefined {
    const starts = this.store.listEffects(leadSessionId).filter(effect => effect.effectType === 'start-activation' && effect.targetSessionId === sessionId && effect.state === 'confirmed')
    const receipt = starts.length === 1 ? starts[0]?.nativeReceipt : null
    return receipt === null || receipt === undefined || receipt === String(sessionId) || receipt.length === 0 ? undefined : receipt
  }

  /**
   * Read the two durable first-initialization boundary facts of one domain.
   *
   * Execution admission uses this narrow query rather than hydrating a full
   * domain snapshot on every tool call.
   * @param leadSessionId - domain key.
   * @returns initialization intent/completion audit rows in sequence order.
   */
  initializationAuditOf(leadSessionId: LeadSessionId): readonly { readonly eventType: string; readonly detail: unknown }[] {
    return this.store.listInitializationAuditEvents(leadSessionId)
  }

  /**
   * Read one domain snapshot for tests and the projection.
   * @param leadSessionId - domain key.
   * @returns the detached snapshot.
   */
  snapshot(leadSessionId: LeadSessionId): DomainSnapshot {
    // Read each collection exactly once: the revision/task folds below are
    // per-row expansions of these same rows, never a second full read.
    const batches = this.store.listBatches(leadSessionId)
    const plans = this.store.listPlans(leadSessionId)
    return {
      leadSessionId,
      collaboration: this.store.getCollaboration(leadSessionId) ?? null,
      bindings: this.store.listRoleBindings(leadSessionId),
      userTasks: this.store.listUserTasks(leadSessionId),
      batches,
      activations: this.store.listActivations(leadSessionId),
      handoffs: this.store.listHandoffs(leadSessionId),
      effects: this.store.listEffects(leadSessionId),
      communications: this.store.listCommunications(leadSessionId),
      continuations: this.store.listContinuations(leadSessionId),
      toolEvidence: this.store.listToolEvidence(leadSessionId),
      repairSupplements: this.store.listRepairSupplements(leadSessionId),
      plans,
      planTasks: this.store.listPlanTasks(leadSessionId),
      planRevisions: plans.flatMap(plan => this.store.listPlanRevisions(leadSessionId, plan.planId)),
      batchRevisions: batches.flatMap(batch => this.store.listBatchRevisions(leadSessionId, String(batch.batchId))),
      batchTasks: batches.flatMap(batch => this.store.listBatchTasks(leadSessionId, String(batch.batchId))),
      acceptances: this.store.listAcceptances(leadSessionId),
      taskProgress: this.store.listTaskProgress(leadSessionId),
      recoveryCases: this.store.listRecoveryCases(leadSessionId).filter(record => record.state === 'open' || record.state === 'awaiting-user'),
      steering: this.store.listSteering(leadSessionId),
      controlCommands: this.store.listControlCommands(leadSessionId),
      interventions: this.store.listInterventions(leadSessionId),
      audit: this.store.listAuditEvents(leadSessionId),
    }
  }

  /**
   * Read only the durable facts a high-frequency projection publication needs.
   *
   * Cold history (audit events, the communication pool, raw tool evidence, the
   * effect/control/steering journals, immutable revision history, acceptances)
   * is deliberately absent. Every field still comes straight from SQLite; the
   * full {@link snapshot} remains the diagnostic and recovery surface.
   * @param leadSessionId - domain key.
   * @returns the narrow projection facts.
   */
  projectionFacts(leadSessionId: LeadSessionId, options: { readonly handoffs?: readonly HandoffRecord[] } = {}): ProjectionFacts {
    const collaboration = this.store.getCollaboration(leadSessionId) ?? null
    const bindings = this.store.listRoleBindings(leadSessionId)
    const activeBatch = collaboration?.activeBatchId === null || collaboration?.activeBatchId === undefined
      ? undefined
      : this.store.getBatch(leadSessionId, String(collaboration.activeBatchId))
    const latestUserTask = this.store.latestUserTask(leadSessionId)
    const latestPlan = this.store.latestPlan(leadSessionId)
    const boundActivation = this.boundActivationOf(leadSessionId, bindings, activeBatch)
    const openRecoveryCase = this.store.openRecoveryCase(leadSessionId)
    return {
      leadSessionId,
      collaboration,
      bindings,
      ...activeBatch === undefined ? {} : { activeBatch },
      ...latestUserTask === undefined ? {} : { latestUserTask },
      ...latestPlan === undefined ? {} : { latestPlan },
      ...boundActivation === undefined ? {} : { boundActivation },
      recentHandoffs: options.handoffs === undefined
        ? this.store.listRecentHandoffs(leadSessionId, RECENT_HANDOFF_LIMIT)
        : options.handoffs.slice(-RECENT_HANDOFF_LIMIT),
      ...openRecoveryCase === undefined ? {} : { openRecoveryCase },
    }
  }

  /**
   * Read one domain's role bindings without materializing any other collection.
   * @param leadSessionId - domain key.
   * @returns bindings in creation order.
   */
  roleBindingsOf(leadSessionId: LeadSessionId): readonly RoleBindingRecord[] {
    return this.store.listRoleBindings(leadSessionId)
  }

  /**
   * Read one domain's collaboration aggregate, or null when it does not exist.
   * @param leadSessionId - domain key.
   * @returns the aggregate row.
   */
  collaborationOf(leadSessionId: LeadSessionId): CollaborationRecord | null {
    return this.store.getCollaboration(leadSessionId) ?? null
  }

  /** Resolve the Activation of the Sidekick the projection presents. */
  private boundActivationOf(
    leadSessionId: LeadSessionId,
    bindings: readonly RoleBindingRecord[],
    activeBatch: BatchRecord | undefined,
  ): ActivationIntentRecord | undefined {
    const liveSidekicks = bindings.filter(binding => binding.role === 'sidekick' && binding.lifecycle !== 'ended')
    const bound = activeBatch?.sidekickSessionId === null || activeBatch?.sidekickSessionId === undefined
      ? liveSidekicks.at(-1)
      : bindings.find(binding => String(binding.nativeSessionId) === String(activeBatch.sidekickSessionId))
    if (bound?.activationId === null || bound?.activationId === undefined) return undefined
    return this.store.getActivation(leadSessionId, String(bound.activationId))
  }

  /**
   * List the approval occurrences of one domain that still need action.
   * @param leadSessionId - domain key.
   * @returns pending and resolving records in creation order.
   */
  approvalQueue(leadSessionId: LeadSessionId): readonly ApprovalRequestMetadata[] {
    return this.store.listApprovalsInStates(leadSessionId, ['pending', 'resolving'])
  }

  /**
   * Read the open recovery case of one domain.
   * @param leadSessionId - domain key.
   * @returns the case that still needs the user's confirmation, when one exists.
   */
  openRecoveryCaseOf(leadSessionId: LeadSessionId): RecoveryCaseRecord | undefined {
    return this.store.listRecoveryCases(leadSessionId).find(record => record.state === 'open' || record.state === 'awaiting-user')
  }

  /**
   * List one domain's communication records.
   * @param leadSessionId - domain key.
   * @returns records in domain sequence order.
   */
  communications(leadSessionId: LeadSessionId): readonly CommunicationRecord[] {
    return this.store.listCommunications(leadSessionId)
  }

  /**
   * Resolve the route a fresh Sidekick activation must run under.
   *
   * The declared Sidekick route is merged over the recorded Lead snapshot; an
   * incomplete result is a configuration error rather than a silent fallback.
   * @param leadSessionId - domain key.
   * @returns the complete route.
   * @throws {FusionModeError} when no complete route can be resolved.
   */
  sidekickRouteFor(leadSessionId: LeadSessionId): ModelRoute {
    // The Session's own frozen configuration is the only authority. A deployment
    // default never reaches a Session that already exists, and a Session without
    // a snapshot must be reconfigured explicitly rather than inherit a default
    // that changed after it was created.
    const configured = this.sessionRouteOf(leadSessionId, 'sidekick')
    if (configured !== undefined) return configured
    throw new FusionModeError(
      'INVALID_ARGUMENT',
      'this Fusion Session has no Sidekick model configuration; choose a Sidekick model in the model menu or reset the Session routing',
    )
  }

  /**
   * Read the frozen configuration of one role of a Session.
   * @param leadSessionId - domain key.
   * @param role - configured role.
   * @returns the complete configured route, or undefined while the Session has none.
   */
  sessionRouteOf(leadSessionId: LeadSessionId, role: 'lead' | 'sidekick'): ModelRoute | undefined {
    const override = this.store.getRouteOverride(leadSessionId, role)
    if (override === undefined) return undefined
    return {
      provider: override.provider,
      model: override.model,
      ...override.reasoningEffort === null ? {} : { reasoningEffort: override.reasoningEffort },
    }
  }

  /**
   * Persist one Session routing/evidence snapshot.
   *
   * ADR-0037 split the meaning of the two roles: the Sidekick row is the
   * Fusion-owned Session configuration, while a Lead row is creation/legacy
   * evidence with an audit provenance and is never a live authority. Changing
   * deployment defaults never rewrites either row.
   * @param leadSessionId - domain key.
   * @param routes - route per role to persist.
   * @param reason - audit reason: creation, reset, materialization, or legacy evidence.
   */
  freezeSessionRoutes(leadSessionId: LeadSessionId, routes: { readonly lead?: ModelRoute; readonly sidekick?: ModelRoute }, reason: 'created' | 'reset' | 'materialized' | 'configured'): void {
    const stamp = this.nowIso()
    this.store.transaction(leadSessionId, tx => {
      for (const role of ['lead', 'sidekick'] as const) {
        const route = routes[role]
        if (route === undefined || route.provider === undefined || route.model === undefined) continue
        tx.upsertRouteOverride({
          leadSessionId,
          role,
          provider: route.provider,
          model: route.model,
          reasoningEffort: route.reasoningEffort ?? null,
          updatedAt: stamp,
        })
        this.appendAudit(tx, 'route.session-configured', null, null, {
          role,
          route: routeLabel(route),
          reason,
        })
      }
    })
    this.refresh(leadSessionId)
  }

  // ---------------------------------------------------------- internals

  /** Current UTC ISO timestamp. */
  private nowIso(): string {
    return this.now().toISOString()
  }

  /** Rebuild the in-process authority projection of one domain from SQLite. */
  private refresh(leadSessionId: LeadSessionId): void {
    const collaboration = this.store.getCollaboration(leadSessionId)
    if (collaboration === undefined) {
      this.domains.delete(String(leadSessionId))
      this.authorities.delete(String(leadSessionId))
    } else {
      this.domains.add(String(leadSessionId))
      this.authorities.set(String(leadSessionId), executionAuthorityOf(collaboration))
    }
    for (const [sessionId, binding] of this.bindingsBySession) {
      if (binding.leadSessionId === leadSessionId) this.bindingsBySession.delete(sessionId)
    }
    for (const binding of this.store.listRoleBindings(leadSessionId)) {
      this.bindingsBySession.set(String(binding.nativeSessionId), binding)
    }
  }

  /** Rebuild the whole projection after a restart or recovery. */
  private refreshAll(): void {
    this.domains.clear()
    this.authorities.clear()
    this.bindingsBySession.clear()
    for (const collaboration of this.store.listCollaborations()) this.refresh(collaboration.leadSessionId)
  }

  /** Read the domain aggregate or refuse the command. */
  private requireCollaboration(tx: FusionTransaction): CollaborationRecord {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) {
      throw new FusionModeError('NOT_AUTHORIZED', 'this Session has no collaboration domain')
    }
    return collaboration
  }

  /**
   * Validate a trusted actor against the durable aggregate inside the
   * transaction. The declared role is compared with the persisted binding, so a
   * Session that mounts the other preset is refused instead of believed.
   */
  private validateActor(tx: FusionTransaction, actor: TrustedActor): { collaboration: CollaborationRecord; binding: RoleBindingRecord } {
    const collaboration = this.requireCollaboration(tx)
    const binding = this.actorBinding(tx, actor, collaboration)
    assertEpochCurrent(actor.epoch, collaboration.epoch)
    assertCanExecuteBusinessTools(collaboration, binding)
    return { collaboration, binding }
  }

  /**
   * Validate the trusted actor of one user control command.
   *
   * A control command is not business execution: the Stop latch, a frozen
   * generation and an older epoch must still be able to issue it, so this check
   * covers identity and scope only. Each command then applies its own precise
   * precondition (state version, approval generation, latch state).
   */
  private validateControlActor(tx: FusionTransaction, actor: TrustedActor): { collaboration: CollaborationRecord; binding: RoleBindingRecord } {
    const collaboration = this.requireCollaboration(tx)
    const binding = this.actorBinding(tx, actor, collaboration)
    if (binding.role !== 'lead') throw new FusionModeError('NOT_AUTHORIZED', 'only the Lead may issue a collaboration control command')
    return { collaboration, binding }
  }

  /** Validate the trusted Lead actor of one control command. */
  private validateLeadActor(tx: FusionTransaction, actor: TrustedActor): { collaboration: CollaborationRecord; binding: RoleBindingRecord } {
    const { collaboration, binding } = this.validateActor(tx, actor)
    if (binding.role !== 'lead') throw new FusionModeError('NOT_AUTHORIZED', 'only the Lead may perform this operation')
    return { collaboration, binding }
  }

  /** Read and validate one actor's binding inside a transaction. */
  private actorBinding(tx: FusionTransaction, actor: TrustedActor, collaboration: CollaborationRecord): RoleBindingRecord {
    if (String(actor.leadSessionId) !== String(collaboration.leadSessionId)) {
      throw new FusionModeError('NOT_AUTHORIZED', 'the command scope does not match the collaboration domain')
    }
    const binding = tx.bindingBySession(actor.sessionId)
    if (binding === undefined) {
      throw new FusionModeError('NOT_AUTHORIZED', 'this Session is not bound to the collaboration domain')
    }
    if (String(binding.leadSessionId) !== String(collaboration.leadSessionId)) {
      throw new FusionModeError('NOT_AUTHORIZED', 'a Session binding may never cross collaboration domains')
    }
    if (binding.role !== actor.role) {
      throw new FusionModeError('NOT_AUTHORIZED', `this Session is bound as ${binding.role}, not ${actor.role}`)
    }
    return binding
  }

  /** Explain why a freshly created child Session cannot claim an activation. */
  private identityMismatch(
    collaboration: CollaborationRecord,
    activation: ActivationIntentRecord,
    request: SidekickClaimRequest,
    binding: RoleBindingRecord | undefined,
  ): string | null {
    if (activation.state !== 'prepared' && activation.state !== 'starting') {
      return `activation is ${activation.state}, not pending`
    }
    if (activation.epoch !== collaboration.epoch) return 'the activation belongs to an expired execution generation'
    if (request.parentSessionId === undefined) return 'the child Session records no parentSession'
    if (request.parentSessionId !== String(activation.sourceSessionId)) {
      return `the child parentSession ${request.parentSessionId} does not match the recorded source ${String(activation.sourceSessionId)}`
    }
    if (request.expectedPreset !== null && request.sessionPreset !== request.expectedPreset) {
      return `the child preset ${String(request.sessionPreset)} does not match ${request.expectedPreset}`
    }
    if (binding === undefined) return 'the reserved Session has no role binding'
    if (binding.role !== 'sidekick') return 'the reserved Session is not bound as a Sidekick'
    if (binding.activationId === null || String(binding.activationId) !== String(activation.activationId)) {
      return 'the role binding does not point at this activation'
    }
    if (binding.batchId !== activation.batchId) return 'the role binding belongs to another batch'
    return null
  }

  /** Whether one user task still has a live batch. */
  private hasLiveBatch(tx: FusionTransaction, userTaskId: UserTaskId): boolean {
    return tx.batches().some(batch => String(batch.userTaskId) === String(userTaskId) && isOpenBatch(batch.status))
  }

  /** Append one audit event and advance the aggregate sequence. */
  private appendAudit(
    tx: FusionTransaction,
    eventType: string,
    actorSessionId: NativeSessionId | null,
    handoffId: HandoffId | null,
    detail: unknown,
  ): void {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return
    const stamp = this.nowIso()
    const next: CollaborationRecord = {
      ...collaboration,
      seq: collaboration.seq + 1,
      stateVersion: collaboration.stateVersion + 1,
      updatedAt: stamp,
    }
    tx.updateCollaboration(next)
    tx.insertAuditEvent({
      leadSessionId: next.leadSessionId,
      seq: next.seq,
      eventType,
      actorSessionId,
      handoffId,
      detail,
      createdAt: stamp,
    })
  }

  /**
   * Persist one aggregate write together with its audit event.
   * @param tx - scoped transaction.
   * @param collaboration - the aggregate carrying the new phase/owner fields.
   * @param eventType - audit event type.
   * @param actorSessionId - causative Session, when any.
   * @param handoffId - related handoff, when any.
   * @param detail - structured audit detail.
   * @returns the persisted aggregate with its advanced sequence.
   */
  private recordEvent(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    eventType: string,
    actorSessionId: NativeSessionId | null,
    handoffId: HandoffId | null,
    detail: unknown,
  ): CollaborationRecord {
    const stamp = this.nowIso()
    // The caller built its aggregate before earlier audit writes of the same
    // transaction (withdrawal, approval cancellation, control journal); the
    // sequence must advance from the aggregate as it is now, or two audit rows
    // would collide on (lead_session_id, seq).
    const current = tx.collaboration() ?? collaboration
    const next: CollaborationRecord = {
      ...collaboration,
      seq: current.seq + 1,
      stateVersion: current.stateVersion + 1,
      updatedAt: stamp,
    }
    tx.updateCollaboration(next)
    tx.insertAuditEvent({
      leadSessionId: next.leadSessionId,
      seq: next.seq,
      eventType,
      actorSessionId,
      handoffId,
      detail,
      createdAt: stamp,
    })
    return next
  }

  /** Validate selected communication references inside the domain. */
  private resolveCommunicationRefs(tx: FusionTransaction, scope: ReferenceScope, refs: readonly string[] | undefined): readonly string[] {
    if (refs === undefined) return []
    const resolved: string[] = []
    for (const ref of refs) {
      if (typeof ref !== 'string' || ref.length === 0) {
        throw new FusionModeError('INVALID_ARGUMENT', 'communication references must be non-empty record ids')
      }
      const authorized = authorizeRef(ref, 'comm', scope)
      const record = tx.communication(authorized.rawId)
      if (record === undefined) {
        throw new FusionModeError('INVALID_ARGUMENT', 'the communication record ' + ref + ' does not exist in this collaboration domain')
      }
      resolved.push(authorized.rawId)
    }
    return resolved
  }

  /**
   * Validate the raw tool evidence selected for one handoff.
   *
   * Only evidence of this domain that is already settled with a definitive
   * business outcome may be handed across a boundary: an unfinished or cancelled
   * call is running state, never proof of anything.
   * @param tx - domain transaction.
   * @param scope - current domain scope.
   * @param refs - model-supplied evidence references.
   * @returns the raw evidence identities, in request order.
   */
  private resolveEvidenceRefs(tx: FusionTransaction, scope: ReferenceScope, refs: readonly string[] | undefined): readonly string[] {
    if (refs === undefined) return []
    const authorized = authorizeRefs(refs, 'ev', scope)
    const records = tx.toolEvidenceByRefs(authorized.map(ref => ref.rawId))
    const byId = new Map(records.map(record => [record.evidenceId, record] as const))
    const resolved: string[] = []
    for (const ref of authorized) {
      const record = byId.get(ref.rawId)
      if (record === undefined) {
        throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'the tool evidence does not exist in this collaboration domain')
      }
      if (record.resultStatus === 'pending') {
        throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'tool call ' + mintRef(scope, record.evidenceId) + ' has not settled yet; it cannot be selected as evidence')
      }
      if (record.resultStatus === 'cancelled' || record.resultStatus === 'unknown') {
        throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'tool call ' + mintRef(scope, record.evidenceId) + ' is ' + record.resultStatus + '; it cannot be selected as evidence')
      }
      resolved.push(record.evidenceId)
    }
    return resolved
  }

  /** Render selected communication records as untrusted reference material. */
  private renderMaterials(tx: FusionTransaction, refs: readonly string[]): readonly string[] {
    return refs.map((ref) => {
      const record = tx.communication(ref)
      return record === undefined ? `[${ref}] (unavailable)` : `[${ref}] ${record.content}`
    })
  }

  // --------------------------------------------------------- commands

  /**
   * Record one communication-pool write in the actor's domain.
   *
   * The write is deduplicated by the real native operation identity: a repeated
   * delivery of the same call returns the existing record, while the same key
   * with a different payload is refused. Semantic duplicates from different
   * calls are always allowed.
   * @param request - trusted actor, validated arguments and operation identity.
   * @returns the stable record reference and its domain sequence.
   */
  async communicate(request: CommunicateRequest): Promise<CollabCommunicateOutput> {
    const lead = request.actor.leadSessionId
    const output = await this.queue.run(lead, () => {
      const result = this.store.transaction(lead, tx => {
        const { collaboration, binding } = this.validateActor(tx, request.actor)
        const existing = tx.communicationByOperationKey(request.operationKey)
        if (existing !== undefined) {
          const tags = request.input.tags ?? []
          if (existing.content !== request.input.content || JSON.stringify(existing.tags) !== JSON.stringify(tags)) {
            throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different payload')
          }
          return { recordRef: mintRef(referenceScopeOf(String(collaboration.leadSessionId)), String(existing.recordId)), seq: existing.seq }
        }
        const scope = referenceScopeOf(String(collaboration.leadSessionId))
        const bytes = utf8ByteLength(request.input.content)
        if (bytes > FUSION_BUDGET.communicationBytes) {
          throw new FusionModeError(
            'EVIDENCE_BUDGET_EXCEEDED',
            'the record is ' + String(bytes) + ' bytes, over the ' + String(FUSION_BUDGET.communicationBytes) + ' byte limit of one communication record; record a shorter fact',
          )
        }
        const record: CommunicationRecord = {
          leadSessionId: collaboration.leadSessionId,
          recordId: brandAs<'CommunicationId'>(this.generateId('comm')),
          operationKey: request.operationKey,
          sourceSessionId: binding.nativeSessionId,
          sourceRole: binding.role,
          userTaskId: collaboration.activeUserTaskId,
          batchId: collaboration.activeBatchId,
          seq: tx.nextCommunicationSeq(),
          content: request.input.content,
          tags: request.input.tags ?? [],
          contentBytes: bytes,
          integrity: 'full',
          scopeTag: scope.scopeTag,
          createdAt: this.nowIso(),
        }
        tx.insertCommunication(record)
        const next = collaboration.phase === 'idle'
          ? { ...collaboration, phase: 'lead-active' as const, ownerSessionId: binding.nativeSessionId }
          : collaboration
        this.recordEvent(tx, next, 'communication.recorded', binding.nativeSessionId, null, {
          recordId: record.recordId,
          seq: record.seq,
        })
        return { recordRef: mintRef(scope, String(record.recordId)), seq: record.seq }
      })
      this.refresh(lead)
      return result
    })
    return output
  }

  /**
   * Accept one handoff intent and persist everything it needs before the source
   * program reaches its safety boundary.
   *
   * The method never starts or resumes a native Agent: it writes the prepared
   * intent, the activation prebinding and the target batch state, and freezes
   * the source by leaving the domain without an owner.
   * @param request - handoff command.
   * @returns the model-facing acceptance.
   */
  async prepareHandoff(request: PrepareHandoffRequest): Promise<HandoffAcceptance> {
    const lead = request.actor.leadSessionId
    const acceptance = await this.queue.run(lead, () => {
      const result = this.store.transaction(lead, tx => this.prepareHandoffTx(tx, request))
      this.refresh(lead)
      return result
    })
    return acceptance
  }

  /**
   * Commit or reject one prepared handoff at the source program's safety
   * boundary, then report the native effect the host must run outside the
   * transaction.
   * @param request - boundary result of the enclosing native call.
   * @returns the native action required next, or none.
   */
  async resolveBoundary(request: {
    readonly leadSessionId: LeadSessionId
    readonly handoffId: HandoffId
    readonly success: boolean
    readonly reason: string | null
  }): Promise<BoundaryOutcome> {
    const outcome = await this.queue.run(request.leadSessionId, () => {
      const result = this.store.transaction(request.leadSessionId, tx => this.resolveBoundaryTx(tx, request))
      this.refresh(request.leadSessionId)
      return result
    })
    return outcome
  }

  /**
   * Prepare one activation start without marking its effect sent.
   * @param request - domain and activation to start.
   * @returns the start plan, or null when the activation is no longer startable.
   */
  async prepareActivationStart(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId }): Promise<ActivationStartPlan | null> {
    return this.queue.run(request.leadSessionId, () => {
      const plan = this.prepareStartPlan(this.store.getCollaboration(request.leadSessionId) ?? null, request.activationId)
      return plan
    })
  }

  /**
   * Re-validate and mark one start effect sent immediately before the native call.
   *
   * This is a synchronous short transaction: the caller must call it in the same
   * synchronous block as the native invocation so no Stop can interleave.
   * @param activationId - activation to start.
   * @returns the validated plan, or null when the dispatch must not happen.
   */
  markStartSentSync(activationId: ActivationId): ActivationStartPlan | null {
    const located = this.store.findActivationDomain(String(activationId))
    if (located === undefined) return null
    try {
      const plan = this.store.transaction(located, tx => this.markStartSentTx(tx, activationId))
      this.refresh(located)
      return plan
    } catch (error) {
      this.logger?.warn('fusion mode: start dispatch was refused: ' + String(error))
      return null
    }
  }

  /**
   * Re-validate and mark one resume effect sent immediately before the native call.
   * @param activationId - activation to resume.
   * @returns the validated plan, or null when the dispatch must not happen.
   */
  markResumeSentSync(activationId: ActivationId): ResumeActivationPlan | null {
    const located = this.store.findActivationDomain(activationId)
    if (located === undefined) return null
    try {
      const plan = this.store.transaction(located, tx => this.markResumeSentTx(tx, activationId))
      this.refresh(located)
      return plan
    } catch (error) {
      this.logger?.warn('fusion mode: resume dispatch was refused: ' + String(error))
      return null
    }
  }

  /**
   * Re-validate and mark one report-delivery effect sent immediately before the
   * native call.
   * @param effectId - delivery effect.
   * @returns the validated delivery plan, or null when the dispatch must not happen.
   */
  markReportSentSync(effectId: EffectId): ReportDeliveryPlan | null {
    const located = this.store.findEffectDomain(effectId)
    if (located === undefined) return null
    try {
      const plan = this.store.transaction(located, tx => this.markReportSentTx(tx, effectId))
      this.refresh(located)
      return plan
    } catch (error) {
      this.logger?.warn('fusion mode: report delivery dispatch was refused: ' + String(error))
      return null
    }
  }

  /**
   * Re-validate and mark one trusted resume wake-up sent immediately before the native delivery.
   * @param effectId - interrupt effect journaled by the resume transaction.
   * @returns the validated delivery plan, or null when the dispatch must not happen.
   */
  markResumeDeliverySentSync(effectId: EffectId): ResumeDeliveryPlan | null {
    const located = this.store.findEffectDomain(effectId)
    if (located === undefined) return null
    try {
      const plan = this.store.transaction(located, tx => this.markResumeDeliverySentTx(tx, effectId))
      this.refresh(located)
      return plan
    } catch (error) {
      this.logger?.warn('fusion mode: resume delivery dispatch was refused: ' + String(error))
      return null
    }
  }

  /** Record a successful trusted resume wake-up receipt. */
  async resumeDeliveryDelivered(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly receipt: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.resumeDeliverySettledTx(tx, request.effectId, request.receipt, null))
      this.refresh(request.leadSessionId)
    })
  }

  /** Record a failed trusted resume wake-up. */
  async resumeDeliveryFailed(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.resumeDeliverySettledTx(tx, request.effectId, null, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record a successful native activation receipt.
   * @param request - domain, activation and the native receipt identity.
   */
  async activationStarted(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId; readonly receipt: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.activationStartedTx(tx, request.activationId, request.receipt))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record a native activation start failure.
   *
   * The subagent seam rejects before publication after cleaning partial
   * resources; a session resume rejection is a known, safe rollback. A rejection
   * is therefore a known failure rather than an uncertain effect.
   * @param request - domain, activation and failure reason.
   */
  async activationStartFailed(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.activationStartFailedTx(tx, request.activationId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record that the outcome of one native activation start cannot be confirmed.
   *
   * The effect, the activation, the handoff and the domain are frozen as
   * `uncertain` in one transaction: the domain keeps no owner, the epoch is
   * advanced and no old execution eligibility is restored. A late receipt for a
   * domain that already stored Stop never re-activates it.
   * @param request - domain, activation and the objective uncertainty reason.
   */
  async activationUncertain(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.activationUncertainTx(tx, request.activationId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record that the outcome of one report delivery cannot be confirmed.
   * @param request - domain, journaled effect and the objective uncertainty reason.
   */
  async reportDeliveryUncertain(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.reportDeliveryUncertainTx(tx, request.effectId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }
  /**
   * Re-validate, without awaiting, that a resumed Sidekick may still receive its
   * instruction.
   *
   * A native `resume()` and the instruction that follows it are two separate
   * side effects: the authorization observed by the effect's `finalize` does not
   * extend to the later delivery. This check re-reads the durable authority in
   * one synchronous transaction so Stop, a frozen phase, an advanced epoch or a
   * settled activation all refuse the delivery.
   * @param activationId - activation whose resume is about to deliver.
   * @returns whether delivery is still authorized, and why not when it is not.
   */
  confirmResumeDeliverySync(activationId: ActivationId): { readonly allowed: boolean; readonly reason?: string } {
    const leadSessionId = this.store.findActivationDomain(String(activationId))
    if (leadSessionId === undefined) return { allowed: false, reason: 'the activation is not recorded in any collaboration domain' }
    return this.store.transaction(leadSessionId, (tx) => {
      const collaboration = tx.collaboration()
      if (collaboration === undefined) return { allowed: false, reason: 'the collaboration domain is missing' }
      if (collaboration.stopRequested) return { allowed: false, reason: 'the user stopped the collaboration domain' }
      if (isFrozenPhase(collaboration.phase)) return { allowed: false, reason: 'the collaboration domain is ' + collaboration.phase }
      const activation = tx.activationById(String(activationId))
      if (activation === undefined) return { allowed: false, reason: 'the activation is missing' }
      if (activation.state !== 'starting') return { allowed: false, reason: 'the activation is ' + activation.state }
      if (activation.epoch !== collaboration.epoch) return { allowed: false, reason: 'the activation observed a stale execution epoch' }
      if (collaboration.ownerSessionId === null || String(collaboration.ownerSessionId) !== String(activation.nativeSessionId)) {
        return { allowed: false, reason: 'the Sidekick no longer owns the collaboration domain' }
      }
      const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
      if (handoff === undefined || handoff.phase !== 'committed') {
        return { allowed: false, reason: 'the handoff is no longer committed' }
      }
      return { allowed: true }
    })
  }
  /**
   * Turn one settled activation into the report delivery the host must run.
   * @param request - domain, activation, closing report text and native stop reason.
   * @returns the delivery plan, or none when the settlement is stale or frozen.
   */
  async settleActivation(request: {
    readonly leadSessionId: LeadSessionId
    readonly activationId: ActivationId
    readonly report: string
    readonly stopReason: string
    /** Objective fallback classification, when the runtime observed an abnormal end. */
    readonly fallback?: ForcedFallbackFacts
  }): Promise<SettlementOutcome> {
    const outcome = await this.queue.run(request.leadSessionId, () => {
      const result = this.store.transaction(request.leadSessionId, tx => this.settleActivationTx(tx, request))
      this.refresh(request.leadSessionId)
      return result
    })
    return outcome
  }

  /**
   * Record a successful report delivery receipt.
   * @param request - domain and journaled delivery effect.
   */
  async reportDelivered(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly receipt: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.reportDeliveredTx(tx, request.effectId, request.receipt))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record a failed report delivery.
   * @param request - domain, effect and failure reason.
   */
  async reportDeliveryFailed(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.reportDeliveryFailedTx(tx, request.effectId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Accept one batch from the Lead. Acceptance ends the Sidekick logical
   * identity: the batch is terminal and can never resume that Session.
   * @param request - trusted Lead actor and batch identity.
   * @returns the decision outcome.
   */
  acceptBatch(request: AcceptBatchRequest): BatchDecisionOutcome {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.acceptBatchTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Abandon one batch from the Lead. Abandonment ends the Sidekick logical
   * identity and never creates a replacement batch.
   * @param request - trusted Lead actor, batch identity and reason.
   * @returns the decision outcome.
   */
  abandonBatch(request: AbandonBatchRequest): BatchDecisionOutcome {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.abandonBatchTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Read the Global Plan and one delegation snapshot of this domain.
   *
   * A Lead reads the plan of its active user task; a Sidekick reads the plan
   * metadata of its batch and only the tasks that batch was assigned. Reading is
   * passive: it never wakes a role or changes state.
   * @param request - trusted caller and optionally requested batch.
   * @returns the plan, and the batch snapshot when one applies.
   */
  planGet(request: PlanGetRequest): PlanGetOutcome {
    const lead = request.actor.leadSessionId
    return this.store.transaction(lead, tx => this.planGetTx(tx, request))
  }

  /**
   * Create or revise the Global Plan of the active user task.
   * @param request - trusted Lead actor, plan payload and native operation identity.
   * @returns the written plan revision and its task identities.
   */
  planSet(request: PlanSetRequest): PlanSetOutcome {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.planSetTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Define or revise one batch without starting any Agent.
   * @param request - trusted Lead actor, batch payload and native operation identity.
   * @returns the written batch revision.
   */
  batchDefine(request: BatchDefineRequest): BatchDefineOutcome {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.batchDefineTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Record one legal task-progress transition.
   *
   * Progress is business state: this command never wakes the other role and
   * never transfers control. A Sidekick may only touch tasks of its own open
   * batch and may never produce the accepted status.
   * @param request - trusted actor, progress payload and native operation identity.
   * @returns the updated task status.
   */
  taskProgress(request: TaskProgressRequest): import('@dsh-fusion-preset/contracts').TaskProgressOutput {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.taskProgressTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Record the formal whole-task acceptance conclusion.
   * @param request - trusted Lead actor, acceptance payload and native operation identity.
   * @returns the recorded conclusion.
   */
  globalAccept(request: GlobalAcceptRequest): GlobalAcceptOutcome {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.globalAcceptTx(tx, request))
    this.refresh(lead)
    return result
  }

  /**
   * Record an independent formal acceptance of one Lead-owned task.
   * @param request - trusted Lead actor, acceptance payload and native operation identity.
   * @returns the recorded task conclusion.
   */
  acceptLeadTask(request: LeadTaskAcceptRequest): CollabLeadTaskAcceptOutput {
    const lead = request.actor.leadSessionId
    const result = this.store.transaction(lead, tx => this.acceptLeadTaskTx(tx, request))
    this.refresh(lead)
    return result
  }

  // ------------------------------------------------ plan and batch internals

  /** Read one plan projection inside a transaction. */
  private planGetTx(tx: FusionTransaction, request: PlanGetRequest): PlanGetOutcome {
    const { collaboration, binding } = this.validateReader(tx, request.actor)
    const bindingBatch = binding.batchId === null ? undefined : tx.batch(String(binding.batchId))
    const userTaskId = binding.role === 'lead'
      ? collaboration.activeUserTaskId
      : bindingBatch === undefined ? null : bindingBatch.userTaskId
    if (userTaskId === null) return { plan: null, batch: null }
    const plan = tx.planOfUserTask(String(userTaskId))
    const requestedBatch = request.input.batchId?.trim()
    const batchId = requestedBatch !== undefined && requestedBatch.length > 0
      ? requestedBatch
      : binding.role === 'sidekick' ? binding.batchId : collaboration.activeBatchId
    let batch: BatchSnapshotView | null = null
    if (batchId !== null && batchId !== undefined) {
      const record = tx.batch(String(batchId))
      if (record === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'batch ' + String(batchId) + ' does not exist in this collaboration domain')
      if (String(record.userTaskId) !== String(userTaskId)) throw new FusionModeError('NOT_AUTHORIZED', 'that batch belongs to another user task')
      batch = this.batchSnapshotViewOf(tx, record)
    }
    if (plan === undefined) return { plan: null, batch }
    const assigned = binding.role === 'lead' || batch === null
      ? undefined
      : new Set(batch.tasks.map(task => task.taskId))
    // The model reads the qualified projection: an `accepted` row that cannot
    // prove its current content reads as the pending work it honestly is.
    const memo = new Map<string, boolean>()
    const tasks = tx.planTasksOf(plan.planId)
      .filter(task => assigned === undefined || assigned.has(String(task.planTaskId)))
      .map(task => {
        const status = this.currentTaskStatus(tx, task, memo)
        return status === task.status ? task : { ...task, status }
      })
    return { plan: this.planViewOf(plan, tasks), batch }
  }

  /**
   * The honest current status of one plan task: an `accepted` row whose
   * acceptance cannot prove the current content generation projects as
   * `pending` — never as `implemented`, because no current implementation
   * proof is implied either. The durable row itself is never rewritten.
   */
  private currentTaskStatus(tx: FusionTransaction, task: PlanTaskRecord, memo: Map<string, boolean>): PlanTaskStatus {
    if (task.status === 'accepted' && !this.taskAcceptanceQualifies(tx, task, memo)) return 'pending'
    if (task.status === 'implemented') {
      // A durable `implemented` claim is honest in the projection only while
      // an exact current-generation implementation row backs it: Lead work by
      // the native Lead session outside any batch, Sidekick work by an open
      // batch of the same plan and user task through its own Sidekick session.
      // Abandoned or cancelled batches never prove anything, yet the durable
      // row itself is never rewritten — a fresh `running` transition stays legal.
      const proven = task.assignee === 'lead'
        ? this.hasCurrentImplementation(tx, task, null)
        : tx.batches().some(batch =>
            batch.planId !== null && String(batch.planId) === String(task.planId) &&
            String(batch.userTaskId) === String(task.userTaskId) &&
            batch.sidekickSessionId !== null && isOpenBatch(batch.status) &&
            this.hasCurrentImplementation(tx, task, batch))
      if (!proven) return 'pending'
    }
    return task.status
  }

  /**
   * Read the tasks of one plan projected through the acceptance-qualification
   * authority: unqualified `accepted` rows read as `pending`. One scoped
   * transaction, one memo; snapshots and audit rows stay untouched.
   * @param lead - owning domain.
   * @param planId - plan to read.
   * @returns mapped copies of the durable task rows.
   */
  qualifiedPlanTasks(lead: LeadSessionId, planId: string): readonly PlanTaskRecord[] {
    return this.store.transaction(lead, tx => {
      const memo = new Map<string, boolean>()
      return tx.planTasksOf(planId).map(task => {
        const status = this.currentTaskStatus(tx, task, memo)
        return status === task.status ? task : { ...task, status }
      })
    })
  }

  /** Create or revise one plan inside a transaction. */
  private planSetTx(tx: FusionTransaction, request: PlanSetRequest): PlanSetOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const replay = tx.planRevisionByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different plan payload')
      }
      // The original result is the immutable revision record, not the plan head:
      // a later revision must never be reported as what this operation produced.
      return {
        planId: replay.planId,
        revision: replay.revision,
        status: replay.status,
        taskIds: replay.tasks.map(task => task.taskId),
      }
    }
    const userTaskId = collaboration.activeUserTaskId
    if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task to plan')
    const userTask = tx.userTask(String(userTaskId))
    if (userTask === undefined || (userTask.status !== 'active' && userTask.status !== 'awaiting-acceptance')) {
      throw new FusionModeError('INVALID_STATE', 'the current user task is not open for planning')
    }
    const input = request.input
    const objective = input.objective.trim()
    if (objective.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a plan needs an objective')
    const constraints = [...new Set(input.constraints.map(constraint => constraint.trim()).filter(constraint => constraint.length > 0))]
    const criteria = normalizeCriteria(input.criteria, 'the plan')
    if (criteria.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a Global Plan needs at least one exit criterion')
    const definitions = normalizePlanTasks(input.tasks)
    if (definitions.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a Global Plan needs at least one task')
    const existing = tx.planOfUserTask(String(userTaskId))
    if (existing === undefined) {
      if (input.expectedRevision !== undefined) throw new FusionModeError('STALE_REVISION', 'the user task has no plan yet; omit expectedRevision to create one')
    } else {
      if (existing.status === 'accepted' || existing.status === 'cancelled') throw new FusionModeError('INVALID_STATE', 'the plan is ' + existing.status + ' and can no longer be revised')
      if (input.expectedRevision === undefined) throw new FusionModeError('STALE_REVISION', 'revising the plan requires expectedRevision ' + String(existing.revision))
      if (input.expectedRevision !== existing.revision) {
        throw new FusionModeError('STALE_REVISION', 'the plan is at revision ' + String(existing.revision) + ', not ' + String(input.expectedRevision) + '; read it again before revising')
      }
    }
    const reason = input.reason?.trim() ?? ''
    if (existing !== undefined && reason.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a plan revision must record why it is being made')
    const stamp = this.nowIso()
    const planId = existing === undefined ? this.generateId('plan') : existing.planId
    const revision = existing === undefined ? 1 : existing.revision + 1
    const status = existing === undefined || existing.status === 'awaiting-global-review' ? 'active' as const : existing.status
    const stored = new Map((existing === undefined ? [] : tx.planTasksOf(planId)).map(task => [String(task.planTaskId), task]))
    const qualificationMemo = new Map<string, boolean>()
    for (const definition of definitions) {
      const previous = stored.get(definition.taskId)
      if (previous === undefined) continue
      if (previous.status === 'cancelled') throw new FusionModeError('INVALID_STATE', 'task ' + definition.taskId + ' was cancelled; create a new task instead of reviving it')
      // Only an acceptance that still qualifies against the current durable
      // state freezes its content; an `accepted` row whose proof no longer
      // holds is reopened below instead of blocking an honest revision.
      if (previous.status === 'accepted' && this.taskAcceptanceQualifies(tx, previous, qualificationMemo) && !sameTaskContent(previous, definition)) {
        throw new FusionModeError('INVALID_STATE', 'accepted task ' + definition.taskId + ' is frozen; add a new task instead of rewriting accepted work')
      }
    }
    const planRecord: GlobalPlanRecord = {
      leadSessionId: collaboration.leadSessionId,
      planId,
      userTaskId,
      revision,
      objective,
      constraints,
      criteria,
      status,
      reason: reason.length === 0 ? null : reason,
      createdAt: existing === undefined ? stamp : existing.createdAt,
      updatedAt: stamp,
    }
    if (existing === undefined) tx.insertPlan(planRecord)
    else tx.updatePlan(planRecord)
    const requestedIds = new Set(definitions.map(definition => definition.taskId))
    definitions.forEach((definition, index) => {
      const previous = stored.get(definition.taskId)
      if (previous === undefined) {
        tx.insertPlanTask({
          leadSessionId: collaboration.leadSessionId,
          planTaskId: brandAs<'PlanTaskId'>(definition.taskId),
          planId,
          userTaskId,
          title: definition.title,
          description: definition.description,
          assignee: definition.assignee,
          dependsOn: definition.dependsOn.map(dependency => brandAs<'PlanTaskId'>(dependency)),
          criteria: definition.criteria,
          status: 'pending',
          revision: 1,
          contentRevision: revision,
          position: index,
          supersededBy: null,
          updatedAt: stamp,
        })
        return
      }
      const changed = !sameTaskContent(previous, definition)
      // A semantic edit starts a new content generation and discards whatever
      // an unproven in-progress status claimed about the previous content — an
      // earlier running/blocked state never carries over. `implemented` is a
      // proof-backed claim qualified everywhere by its exact content
      // generation, so the revision advances the generation without destroying
      // the record that the previous content was implemented. An unrelated
      // revision keeps both the generation and the status. An `accepted` task
      // whose acceptance can still prove the new generation — impossible for
      // changed content, but the qualification read is the single authority —
      // stays frozen; an unqualified one reopens to pending without rewriting
      // its historical acceptance, while superseded/cancelled stay terminal.
      const acceptedRestart = previous.status === 'accepted' && !this.taskAcceptanceQualifies(tx, previous, qualificationMemo)
      const terminal = isTerminalPlanTaskStatus(previous.status) && previous.status !== 'accepted'
      const resetStatus = changed && !terminal && previous.status !== 'implemented' && (previous.status !== 'accepted' || acceptedRestart)
      tx.updatePlanTask({
        ...previous,
        title: definition.title,
        description: definition.description,
        assignee: definition.assignee,
        dependsOn: definition.dependsOn.map(dependency => brandAs<'PlanTaskId'>(dependency)),
        criteria: definition.criteria,
        status: resetStatus ? 'pending' : previous.status,
        revision: previous.revision + (changed ? 1 : 0),
        contentRevision: changed ? revision : (previous.contentRevision ?? null),
        position: index,
        updatedAt: stamp,
      })
    })
    for (const previous of stored.values()) {
      if (requestedIds.has(String(previous.planTaskId))) continue
      if (isTerminalPlanTaskStatus(previous.status)) continue
      tx.updatePlanTaskStatus(planId, String(previous.planTaskId), 'superseded', previous.revision + 1, stamp)
    }
    const ordered = tx.planTasksOf(planId)
    tx.insertPlanRevision({
      leadSessionId: collaboration.leadSessionId,
      planId,
      userTaskId,
      revision,
      objective,
      constraints,
      criteria,
      tasks: snapshotsOf(ordered),
      status,
      reason: reason.length === 0 ? null : reason,
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
      createdAt: stamp,
    })
    this.appendAudit(tx, existing === undefined ? 'plan.created' : 'plan.revised', binding.nativeSessionId, null, { planId, revision, taskCount: ordered.length })
    return { planId, revision, status, taskIds: ordered.map(task => String(task.planTaskId)) }
  }

  /** Project one plan revision write. */
  private planSetOutcomeOf(tx: FusionTransaction, plan: GlobalPlanRecord): PlanSetOutcome {
    return {
      planId: plan.planId,
      revision: plan.revision,
      status: plan.status,
      taskIds: tx.planTasksOf(plan.planId).map(task => String(task.planTaskId)),
    }
  }

  /** Define or revise one batch inside a transaction. */
  private batchDefineTx(tx: FusionTransaction, request: BatchDefineRequest): BatchDefineOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const replay = tx.batchRevisionByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different batch payload')
      }
      // The batch revision record is the immutable result of this operation: a
      // later revision or a delegate must never rewrite what the definition returned.
      return {
        batchId: String(replay.batchId),
        revision: replay.revision,
        status: 'planned',
        taskIds: replay.tasks.map(task => task.taskId),
      }
    }
    const userTaskId = collaboration.activeUserTaskId
    if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task for this batch')
    const plan = tx.planOfUserTask(String(userTaskId))
    if (plan === undefined) throw new FusionModeError('INVALID_STATE', 'a formal batch is a slice of a Global Plan; create the plan first')
    const input = request.input
    if (input.planRevision !== plan.revision) {
      throw new FusionModeError('STALE_REVISION', 'the plan is at revision ' + String(plan.revision) + ', not ' + String(input.planRevision) + '; define the batch against the current plan')
    }
    // The batch under revision is resolved and validated before occupancy:
    // revising a planned batch keeps (or reshapes) its own member set, so its own
    // current members are not an "other open batch" conflict. The exclusion is
    // limited to this verified identity — a task held by any other open batch is
    // still refused.
    const previous = input.batchId === undefined ? undefined : tx.batch(input.batchId)
    if (input.batchId !== undefined && previous === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'batch ' + String(input.batchId) + ' does not exist in this collaboration domain')
    if (previous !== undefined) {
      if (String(previous.userTaskId) !== String(userTaskId)) throw new FusionModeError('NOT_AUTHORIZED', 'that batch belongs to another user task')
      if (input.expectedBatchRevision === undefined) throw new FusionModeError('STALE_REVISION', 'revising a batch requires expectedBatchRevision ' + String(previous.revision))
      if (input.expectedBatchRevision !== previous.revision) {
        throw new FusionModeError('STALE_REVISION', 'the batch is at revision ' + String(previous.revision) + ', not ' + String(input.expectedBatchRevision))
      }
      if (previous.status !== 'planned') {
        throw new FusionModeError('INVALID_STATE', 'batch ' + String(previous.batchId) + ' is ' + previous.status + '; only a batch that has not been delegated may be revised')
      }
    }
    const taskIds = [...new Set(input.taskIds.map(taskId => taskId.trim()).filter(taskId => taskId.length > 0))]
    if (taskIds.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a batch needs at least one plan task')
    const stamp = this.nowIso()
    const tasks = taskIds.map(taskId => {
      const task = tx.planTask(plan.planId, taskId)
      if (task === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' does not belong to the current plan')
      return task
    })
    for (const task of tasks) {
      const taskId = String(task.planTaskId)
      if (task.status === 'accepted') {
        if (this.taskAcceptanceQualifies(tx, task)) {
          throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is accepted and cannot start a new batch')
        }
        // The historical acceptance cannot prove the current content, so the
        // batch explicitly reopens the task: the old record stays untouched
        // and the new work owes fresh proof.
        tx.updatePlanTaskStatus(plan.planId, taskId, 'pending', task.revision + 1, stamp)
        this.appendAudit(tx, 'task.reopened', binding.nativeSessionId, null, { planTaskId: taskId, reason: 'accepted-without-qualified-proof' })
      } else if (task.status === 'cancelled' || task.status === 'superseded') {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + task.status + ' and cannot start a new batch')
      }
      if (task.assignee === 'lead') throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' is assigned to the Lead; a batch is executed by a Sidekick')
      if (this.taskInOpenBatch(tx, task.planTaskId, previous === undefined ? undefined : String(previous.batchId))) {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' already belongs to an open batch')
      }
    }
    for (const task of tasks) {
      for (const dependency of task.dependsOn) {
        const target = tx.planTask(plan.planId, String(dependency))
        if (target === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + String(task.planTaskId) + ' depends on ' + String(dependency) + ' which is not in this plan')
        if (target.status === 'superseded' || target.status === 'cancelled') {
          throw new FusionModeError('INVALID_STATE', 'task ' + String(task.planTaskId) + ' depends on ' + String(dependency) + ' which is ' + target.status)
        }
      }
    }
    const criteriaInput = input.criteria ?? this.taskCriteriaUnion(tasks)
    const criteria = normalizeCriteria(criteriaInput, 'the batch')
    if (criteria.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a formal batch needs at least one exit criterion; state one or give the tasks criteria')
    const objective = batchObjectiveOf(input, plan)
    const constraints = input.constraints === undefined ? plan.constraints : [...new Set(input.constraints.map(constraint => constraint.trim()).filter(constraint => constraint.length > 0))]
    const reason = input.reason?.trim() ?? ''
    const snapshotTasks = snapshotsOf(tasks)
    if (previous === undefined) {
      const batchId = brandAs<'BatchId'>(this.generateId('batch'))
      const record: BatchRecord = {
        leadSessionId: collaboration.leadSessionId,
        batchId,
        userTaskId,
        planId: plan.planId,
        planRevision: plan.revision,
        revision: 1,
        objective,
        constraints,
        criteria,
        taskIds: tasks.map(task => task.planTaskId),
        sidekickSessionId: null,
        status: 'planned',
        definitionKind: 'formal',
        reason: reason.length === 0 ? null : reason,
        createdAt: stamp,
        updatedAt: stamp,
      }
      tx.insertBatch(record)
      tx.insertBatchRevision({
        leadSessionId: collaboration.leadSessionId,
        batchId,
        userTaskId,
        planId: plan.planId,
        planRevision: plan.revision,
        revision: 1,
        objective,
        constraints,
        criteria,
        tasks: snapshotTasks,
        reason: reason.length === 0 ? null : reason,
        operationKey: request.operationKey,
        payloadHash: request.payloadHash,
        createdAt: stamp,
      })
      this.writeBatchTasks(tx, batchId, snapshotTasks)
      this.appendAudit(tx, 'batch.defined', binding.nativeSessionId, null, { batchId: String(batchId), taskIds, planRevision: plan.revision })
      return { batchId: String(batchId), revision: 1, status: 'planned', taskIds }
    }
    const nextRevision = previous.revision + 1
    tx.updateBatchContract({
      ...previous,
      // The current row and its immutable revision record must name one source
      // plan revision. Keeping the previous value here made delegation, audit and
      // acceptance read different plan versions for the same batch revision.
      planId: plan.planId,
      planRevision: plan.revision,
      revision: nextRevision,
      objective,
      constraints,
      criteria,
      taskIds: tasks.map(task => task.planTaskId),
      reason: reason.length === 0 ? null : reason,
      updatedAt: stamp,
    })
    tx.insertBatchRevision({
      leadSessionId: collaboration.leadSessionId,
      batchId: previous.batchId,
      userTaskId,
      planId: plan.planId,
      planRevision: plan.revision,
      revision: nextRevision,
      objective,
      constraints,
      criteria,
      tasks: snapshotTasks,
      reason: reason.length === 0 ? null : reason,
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
      createdAt: stamp,
    })
    tx.deleteBatchTasks(String(previous.batchId))
    this.writeBatchTasks(tx, previous.batchId, snapshotTasks)
    this.appendAudit(tx, 'batch.revised', binding.nativeSessionId, null, { batchId: String(previous.batchId), revision: nextRevision, taskIds })
    return { batchId: String(previous.batchId), revision: nextRevision, status: 'planned', taskIds }
  }

  /** Record one task-progress transition inside a transaction. */
  private taskProgressTx(tx: FusionTransaction, request: TaskProgressRequest): import('@dsh-fusion-preset/contracts').TaskProgressOutput {
    const { collaboration, binding } = this.validateActor(tx, request.actor)
    const replay = tx.taskProgressByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different progress payload')
      }
      // The recorded transition owns its result. A legacy row (written before
      // the original revision was persisted) cannot prove its value, so the
      // replay reports `null` and marks the gap — it never substitutes the
      // current head for what the operation actually produced.
      return {
        taskId: String(replay.planTaskId),
        status: replay.toStatus,
        revision: replay.taskRevision,
        ...(replay.taskRevision === null ? { revisionSource: 'historical-unprovable' as const } : {}),
        ...(replay.batchId === null ? {} : { batchId: String(replay.batchId) }),
      }
    }
    const userTaskId = binding.role === 'lead'
      ? collaboration.activeUserTaskId
      : binding.batchId === null ? null : tx.batch(String(binding.batchId))?.userTaskId ?? null
    if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task for this progress update')
    const plan = tx.planOfUserTask(String(userTaskId))
    if (plan === undefined) throw new FusionModeError('INVALID_STATE', 'this user task has no Global Plan; task progress applies only to planned work')
    const taskId = request.input.taskId.trim()
    const record = tx.planTask(plan.planId, taskId)
    if (record === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' does not belong to the current plan')
    let batchId: BatchId | null = null
    let generation = record.contentRevision ?? null
    if (binding.role === 'sidekick') {
      if (binding.batchId === null) throw new FusionModeError('NOT_AUTHORIZED', 'this Sidekick has no batch attribution')
      const batch = tx.batch(String(binding.batchId))
      if (batch === undefined || !isOpenBatch(batch.status)) throw new FusionModeError('INVALID_STATE', 'the Sidekick batch is not open')
      const batchTaskEntry = tx.batchTasks(String(batch.batchId)).find(entry => String(entry.planTaskId) === String(record.planTaskId))
      if (batchTaskEntry === undefined) {
        throw new FusionModeError('NOT_AUTHORIZED', 'a Sidekick may only report progress for tasks of its own batch')
      }
      // The first legacy Sidekick write uses the same proof as delegation.
      const frozenGeneration = this.batchContentGeneration(tx, record, batchTaskEntry.snapshot, batch)
      if (frozenGeneration === undefined) {
        throw new FusionModeError('STALE_REVISION', 'task ' + taskId + ' was revised after batch ' + String(batch.batchId) + ' froze its snapshot; define a new batch for the revised content')
      }
      generation = frozenGeneration
      if (request.input.expectedBatchRevision !== undefined && request.input.expectedBatchRevision !== batch.revision) {
        throw new FusionModeError('STALE_REVISION', 'the batch is at revision ' + String(batch.revision) + ', not ' + String(request.input.expectedBatchRevision) + '; this progress update is late')
      }
      batchId = batch.batchId
    } else if (binding.batchId !== null) {
      batchId = binding.batchId
    }
    // A Lead status update cannot establish a generation for legacy Sidekick
    // work. Lead-owned work still starts its proof at the observed plan head.
    if (generation === null && binding.role === 'lead' && record.assignee === 'lead') generation = plan.revision
    const status = request.input.status
    // An accepted task whose acceptance cannot prove the current content
    // generation is explicitly restartable by the Lead: `running`/`pending`
    // reopens the task for fresh proof without rewriting the historical
    // acceptance record. A qualified accepted task stays immutable.
    const unqualifiedRestart = record.status === 'accepted' && record.assignee === 'lead' && binding.role === 'lead' &&
      (status === 'running' || status === 'pending') && !this.taskAcceptanceQualifies(tx, record)
    if (!unqualifiedRestart && !isLegalPlanTaskTransition(record.status, status)) {
      throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + record.status + '; ' + status + ' is not a legal next status')
    }
    const scope = this.scopeOf(collaboration)
    const evidenceRefs = request.input.evidenceRefs === undefined ? [] : this.resolveEvidenceRefs(tx, scope, request.input.evidenceRefs)
    const note = request.input.note?.trim() ?? ''
    const stamp = this.nowIso()
    const changed = record.status !== status
    const nextRevision = record.revision + (changed ? 1 : 0)
    if (record.contentRevision == null && generation !== null) {
      tx.updatePlanTask({ ...record, status, revision: nextRevision, contentRevision: generation, updatedAt: stamp })
    } else if (changed) {
      tx.updatePlanTaskStatus(plan.planId, String(record.planTaskId), status, nextRevision, stamp)
    }
    tx.insertTaskProgress({
      leadSessionId: collaboration.leadSessionId,
      operationKey: request.operationKey,
      planId: plan.planId,
      planTaskId: record.planTaskId,
      batchId,
      fromStatus: record.status,
      toStatus: status,
      actorSessionId: binding.nativeSessionId,
      actorRole: binding.role,
      note: note.length === 0 ? null : note,
      evidenceRefs: evidenceRefs.map(ref => mintRef(scope, ref)),
      batchRevision: request.input.expectedBatchRevision ?? (batchId === null ? null : tx.batch(String(batchId))?.revision ?? null),
      // The immutable original result: a replay of this operation returns exactly
      // the task revision this transition produced, never a later head.
      taskRevision: nextRevision,
      contentRevision: generation,
      payloadHash: request.payloadHash,
      createdAt: stamp,
    })
    this.appendAudit(tx, 'task.progress', binding.nativeSessionId, null, { planTaskId: taskId, from: record.status, to: status, batchId: batchId === null ? null : String(batchId) })
    return {
      taskId,
      status,
      revision: nextRevision,
      ...(batchId === null ? {} : { batchId: String(batchId) }),
    }
  }

  /**
   * Stop one collaboration domain durably.
   *
   * The Stop path deliberately bypasses the command queue: it writes its latch
   * in one short synchronous transaction so a command waiting on a native
   * effect or a user approval can never delay the user's Stop.
   * @param leadSessionId - domain to stop.
   * @param reason - operator-facing reason retained for audit.
   * @returns the durable outcome and the activations to cancel natively.
   */
  stop(leadSessionId: NativeSessionId, reason: string, control?: ControlCommandRequest): StopOutcome {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      const outcome = this.store.transaction(lead, tx => this.stopTx(tx, lead, reason, control))
      this.refresh(lead)
      return outcome
    } catch (error) {
      this.logger?.error(`fusion mode: Stop for ${String(lead)} could not be persisted: ${String(error)}`)
      return {
        persisted: false,
        alreadyStopped: false,
        authority: this.authorities.get(String(lead)) ?? null,
        liveActivations: [],
        failure: String(error),
      }
    }
  }

  // ------------------------------------------------- handoff internals

  /** Prepare a handoff inside one transaction, deduplicating by operation key. */
  private prepareHandoffTx(tx: FusionTransaction, request: PrepareHandoffRequest): HandoffAcceptance {
    const converging = tx.collaboration()
    if (converging !== undefined && converging.phase === 'interrupting') {
      throw new FusionModeError('INVALID_STATE', 'the previous execution generation has not converged yet; wait for the steering interruption to settle before starting new work')
    }
    const { collaboration, binding } = this.validateActor(tx, request.actor)
    if (collaboration.pendingHandoffId !== null) {
      throw new FusionModeError('INVALID_STATE', 'another handoff is still pending its safety boundary in this domain')
    }
    const input = request.input
    if (!handoffKindMatchesRole(binding.role, input.kind)) {
      throw new FusionModeError('NOT_AUTHORIZED', `the ${binding.role} role cannot emit a ${input.kind} handoff`)
    }
    assertHandoffKindForRole(binding, input.kind)
    const existing = tx.handoffByOperationKey(request.context.operationKey)
    if (existing !== undefined) {
      if (existing.payloadHash !== request.context.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different handoff payload')
      }
      return this.acceptanceFor(tx, existing)
    }
    switch (input.kind) {
      case 'delegate':
        return this.prepareDelegateTx(tx, collaboration, binding, request)
      case 'return_to_batch':
      case 'rework':
        return this.prepareResumeHandoffTx(tx, collaboration, binding, request)
      case 'escalate':
      case 'complete':
        return this.prepareReportHandoffTx(tx, collaboration, binding, request)
      default:
        throw new FusionModeError('INVALID_ARGUMENT', 'unsupported handoff kind ' + String(input.kind))
    }
  }

  /** Persist one delegation intent, activation prebinding and destination batch. */
  private prepareDelegateTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    request: PrepareHandoffRequest,
  ): HandoffAcceptance {
    const input = request.input
    if (input.strategy !== 'fresh' && input.strategy !== 'continue') {
      throw new FusionModeError('INVALID_ARGUMENT', 'a delegation requires strategy "fresh" or "continue"')
    }
    if (collaboration.activeBatchId !== null) {
      const active = tx.batch(String(collaboration.activeBatchId))
      if (active !== undefined && isOpenBatch(active.status)) {
        throw new FusionModeError('INVALID_STATE', `batch ${String(active.batchId)} is still ${active.status}; finish or abandon it before delegating again`)
      }
    }
    if (!isCompleteRoute(request.route)) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a delegation requires a complete provider/model route')
    }
    const scope = referenceScopeOf(String(collaboration.leadSessionId))
    const communicationRefs = this.resolveCommunicationRefs(tx, scope, input.communicationRefs)
    const selectedEvidenceRefs = this.resolveEvidenceRefs(tx, scope, input.toolCallRefs)
    const stamp = this.nowIso()
    const userTaskId = this.ensureActiveUserTask(tx, collaboration, binding, input.message, stamp)
    if (input.continuation !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a delegation must not submit continuation material; only a completion handoff may')
    }
    const resolution = resolveContinuationStrategy({
      requested: input.strategy,
      ref: input.continuationRef,
      scope,
      read: rawId => tx.continuation(rawId),
      now: () => this.now(),
    })
    const continuation = resolution.continuation ?? undefined
    const repairs = continuation === undefined ? [] : tx.repairsOfBase(String(continuation.continuationId))
    const activationId = brandAs<'ActivationId'>(this.generateId('act'))
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    const reservedSessionId = brandAs<'NativeSessionId'>(this.nextSessionId())
    let batchId: BatchId
    if (input.batchId !== undefined) {
      const defined = tx.batch(input.batchId)
      if (defined === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'batch ' + input.batchId + ' does not exist in this collaboration domain')
      if (String(defined.userTaskId) !== String(userTaskId)) {
        throw new FusionModeError('INVALID_STATE', 'the batch belongs to another user task than the active one')
      }
      if (defined.sidekickSessionId !== null) throw new FusionModeError('INVALID_STATE', 'batch ' + String(defined.batchId) + ' already has a Sidekick Session')
      if (defined.status !== 'planned') {
        throw new FusionModeError('INVALID_STATE', 'batch ' + String(defined.batchId) + ' is ' + defined.status + '; only a defined batch that never started may be delegated')
      }
      const assigned = tx.batchTasks(String(defined.batchId))
      if (assigned.length === 0) throw new FusionModeError('INVALID_STATE', 'batch ' + String(defined.batchId) + ' has no task snapshot')
      for (const entry of assigned) {
        const task = defined.planId === null ? undefined : tx.planTask(defined.planId, String(entry.planTaskId))
        if (task === undefined) throw new FusionModeError('INVALID_STATE', 'assigned task ' + String(entry.planTaskId) + ' no longer exists in the plan')
        if (this.batchContentGeneration(tx, task, entry.snapshot, defined) === undefined) {
          throw new FusionModeError('STALE_REVISION', 'assigned task ' + String(entry.planTaskId) + ' was revised after the batch froze its snapshot; revise the batch before delegating')
        }
        if (task.status === 'accepted' || task.status === 'cancelled' || task.status === 'superseded') {
          throw new FusionModeError('INVALID_STATE', 'assigned task ' + String(entry.planTaskId) + ' is ' + task.status + ' and cannot be delegated')
        }
      }
      batchId = defined.batchId
      tx.updateBatchAssignment(batchId, reservedSessionId, 'delegating', stamp)
    } else {
      const plan = tx.planOfUserTask(String(userTaskId))
      if (plan !== undefined) {
        throw new FusionModeError('INVALID_STATE', 'this user task has a Global Plan; define the batch with collab_batch_define and delegate that batch instead of starting an unplanned one')
      }
      batchId = brandAs<'BatchId'>(this.generateId('batch'))
      const minimalCriteria: readonly CriterionRecord[] = [{
        criterionId: MINIMAL_BATCH_CRITERION_ID,
        description: 'The delegated objective is completed as the user requested, with verifiable work',
        required: true,
        evidenceRequired: false,
      }]
      tx.insertBatch({
        leadSessionId: collaboration.leadSessionId,
        batchId,
        userTaskId,
        planId: null,
        planRevision: 0,
        revision: 1,
        objective: input.message,
        constraints: [],
        criteria: minimalCriteria,
        taskIds: [],
        sidekickSessionId: reservedSessionId,
        status: 'delegating',
        definitionKind: 'minimal',
        reason: 'lightweight delegation without a Global Plan',
        createdAt: stamp,
        updatedAt: stamp,
      })
      tx.insertBatchRevision({
        leadSessionId: collaboration.leadSessionId,
        batchId,
        userTaskId,
        planId: null,
        planRevision: 0,
        revision: 1,
        objective: input.message,
        constraints: [],
        criteria: minimalCriteria,
        tasks: [],
        reason: 'lightweight delegation without a Global Plan',
        operationKey: null,
        payloadHash: null,
        createdAt: stamp,
      })
    }
    const contextId = this.generateId('context')
    const assembled = assembleActivationContext({
      contextId,
      leadSessionId: String(collaboration.leadSessionId),
      activationId: String(activationId),
      requestedStrategy: resolution.requested,
      effectiveStrategy: resolution.effective,
      fallbackReason: resolution.fallbackReason,
      continuation: continuation ?? null,
      repairs,
      budget: FUSION_BUDGET,
      now: () => this.now(),
    })
    tx.insertActivationContext(assembled.record)
    tx.insertActivation({
      leadSessionId: collaboration.leadSessionId,
      activationId,
      nativeSessionId: reservedSessionId,
      sourceSessionId: binding.nativeSessionId,
      role: 'sidekick',
      strategy: resolution.effective,
      route: request.route,
      continuationId: continuation === undefined ? null : continuation.continuationId,
      userTaskId,
      batchId,
      handoffId,
      epoch: collaboration.epoch,
      contextSnapshotId: assembled.record.contextId,
      state: 'prepared',
      createdAt: stamp,
      updatedAt: stamp,
    })
    tx.insertRoleBinding({
      leadSessionId: collaboration.leadSessionId,
      nativeSessionId: reservedSessionId,
      role: 'sidekick',
      userTaskId,
      batchId,
      activationId,
      route: request.route,
      lifecycle: 'created',
      boundAt: stamp,
      endedAt: null,
    })
    tx.insertHandoff({
      leadSessionId: collaboration.leadSessionId,
      handoffId,
      operationKey: request.context.operationKey,
      sourceSessionId: binding.nativeSessionId,
      sourceRole: 'lead',
      kind: 'delegate',
      targetSessionId: reservedSessionId,
      userTaskId,
      batchId,
      epoch: collaboration.epoch,
      strategy: resolution.effective,
      payloadHash: request.context.payloadHash,
      message: input.message,
      communicationRefs: communicationRefs.map(ref => brandAs<'CommunicationId'>(ref)),
      selectedEvidenceRefs: selectedEvidenceRefs.map(ref => mintRef(scope, ref)),
      requestedStrategy: resolution.requested,
      effectiveStrategy: resolution.effective,
      fallbackReason: resolution.fallbackReason,
      contextSnapshotId: assembled.record.contextId,
      selectedRepairIds: assembled.record.repairIds,
      phase: 'prepared',
      activationId,
      continuationId: continuation === undefined ? null : continuation.continuationId,
      reason: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    const current = this.requireCollaboration(tx)
    const next: CollaborationRecord = {
      ...current,
      phase: 'handoff-pending',
      ownerSessionId: null,
      pendingHandoffId: handoffId,
      activeUserTaskId: userTaskId,
      activeBatchId: batchId,
    }
    this.recordEvent(tx, next, 'handoff.prepared', binding.nativeSessionId, handoffId, { kind: 'delegate', activationId, batchId, userTaskId, strategy: input.strategy, route: routeLabel(request.route) })
    return {
      handoffId,
      kind: 'delegate',
      accepted: true,
      batchId,
      targetSessionId: reservedSessionId,
      activation: {
        activationId,
        sessionId: reservedSessionId,
        strategy: resolution.effective,
        route: request.route,
        userTaskId,
        batchId,
        continuation: continuation === undefined ? null : continuation.prompt,
      },
    }
  }

  /** Persist one same-batch return or rework intent that resumes the existing Sidekick. */
  private prepareResumeHandoffTx(tx: FusionTransaction, collaboration: CollaborationRecord, binding: RoleBindingRecord, request: PrepareHandoffRequest): HandoffAcceptance {
    const input = request.input
    if (input.batchId === undefined || input.batchId.length === 0) throw new FusionModeError('INVALID_ARGUMENT', `a ${input.kind} handoff requires an existing batchId`)
    if (input.strategy !== undefined || input.continuationRef !== undefined || input.continuation !== undefined) throw new FusionModeError('INVALID_ARGUMENT', `a ${input.kind} handoff must not carry cross-batch strategy or continuation material`)
    const batch = tx.batch(input.batchId)
    if (batch === undefined) throw new FusionModeError('INVALID_ARGUMENT', `batch ${input.batchId} does not exist in this collaboration domain`)
    assertBatchAcceptsActivation(batch)
    // A batch interrupted by a user steering correction may be revised in the
    // same batch instead of being abandoned: its Sidekick identity is retained
    // and the revision resumes the original Session with a new generation.
    const interrupted = batch.status === 'interrupted'
    const expectedStatus = input.kind === 'return_to_batch' ? 'awaiting-decision' : 'awaiting-review'
    if (batch.status !== expectedStatus && !(input.kind === 'rework' && batch.status === 'rework') && !interrupted) {
      throw new FusionModeError('INVALID_STATE', `batch ${input.batchId} is ${batch.status}; a ${input.kind} handoff requires ${expectedStatus}`)
    }
    if (batch.sidekickSessionId === null) throw new FusionModeError('INVALID_STATE', `batch ${input.batchId} has no Sidekick Session`)
    const sidekick = batch.sidekickSessionId
    const sidekickBinding = tx.bindingBySession(sidekick)
    if (sidekickBinding === undefined || sidekickBinding.role !== 'sidekick') throw new FusionModeError('INVALID_STATE', 'the batch Sidekick has no durable role binding')
    if (sidekickBinding.lifecycle !== 'retained' && sidekickBinding.lifecycle !== 'live') throw new FusionModeError('INVALID_STATE', `the batch Sidekick binding is ${sidekickBinding.lifecycle}; it can no longer be resumed`)
    const previous = tx.activationBySession(sidekick)
    const resumableStates = interrupted
      ? ['delivered', 'failed', 'cancelled', 'uncertain'] as const
      : ['delivered', 'failed'] as const
    if (previous === undefined || !(resumableStates as readonly string[]).includes(previous.state)) {
      throw new FusionModeError('INVALID_STATE', 'the previous Sidekick activation has not settled yet')
    }
    // Any resume is fresh work under the frozen contract: a member task
    // whose content generation advanced past the freeze — including an
    // A→B→A reversion — can never be accepted by this batch, so the resume
    // is refused before it is staged. Unrelated revisions and same-content
    // rework keep the old snapshot legal.
    const members = tx.batchTasks(String(batch.batchId))
    if (batch.planId !== null && members.length === 0) {
      throw new FusionModeError('INVALID_STATE', 'the formal batch has no task snapshot to resume')
    }
    for (const entry of members) {
      const member = batch.planId === null ? undefined : tx.planTask(batch.planId, String(entry.planTaskId))
      if (member === undefined || this.batchContentGeneration(tx, member, entry.snapshot, batch) === undefined) {
        throw new FusionModeError('STALE_REVISION', 'task ' + String(entry.planTaskId) + ' was revised after batch ' + String(batch.batchId) + ' froze its snapshot; define a new batch for the revised content instead of resuming the frozen one')
      }
    }
    if (input.kind === 'rework') {
      if (!interrupted) {
        assertBatchTransition(batch.status, 'rework')
        tx.updateBatchStatus(batch.batchId, 'rework', this.nowIso())
      }
      this.supersedeContinuations(tx, batch.batchId)
    }
    const scope = referenceScopeOf(String(collaboration.leadSessionId))
    const communicationRefs = this.resolveCommunicationRefs(tx, scope, input.communicationRefs)
    const selectedEvidenceRefs = this.resolveEvidenceRefs(tx, scope, input.toolCallRefs)
    const stamp = this.nowIso()
    const activationId = brandAs<'ActivationId'>(this.generateId('act'))
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    tx.insertActivation({
      leadSessionId: collaboration.leadSessionId,
      activationId,
      nativeSessionId: sidekick,
      sourceSessionId: binding.nativeSessionId,
      role: 'sidekick',
      strategy: 'resume',
      route: sidekickBinding.route,
      continuationId: null,
      userTaskId: batch.userTaskId,
      batchId: batch.batchId,
      handoffId,
      epoch: collaboration.epoch,
      contextSnapshotId: null,
      state: 'prepared',
      createdAt: stamp,
      updatedAt: stamp,
    })
    tx.updateRoleBindingIdentity(sidekick, { activationId: String(activationId), lifecycle: 'retained', endedAt: null })
    tx.insertHandoff({
      leadSessionId: collaboration.leadSessionId,
      handoffId,
      operationKey: request.context.operationKey,
      sourceSessionId: binding.nativeSessionId,
      sourceRole: 'lead',
      kind: input.kind,
      targetSessionId: sidekick,
      userTaskId: batch.userTaskId,
      batchId: batch.batchId,
      epoch: collaboration.epoch,
      strategy: 'resume',
      payloadHash: request.context.payloadHash,
      message: input.message,
      communicationRefs: communicationRefs.map(ref => brandAs<'CommunicationId'>(ref)),
      selectedEvidenceRefs: selectedEvidenceRefs.map(ref => mintRef(scope, ref)),
      requestedStrategy: 'resume',
      effectiveStrategy: 'resume',
      fallbackReason: null,
      contextSnapshotId: null,
      selectedRepairIds: [],
      phase: 'prepared',
      activationId,
      continuationId: null,
      reason: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'handoff-pending',
      ownerSessionId: null,
      pendingHandoffId: handoffId,
      activeUserTaskId: batch.userTaskId,
      activeBatchId: batch.batchId,
    }
    this.recordEvent(tx, next, 'handoff.prepared', binding.nativeSessionId, handoffId, { kind: input.kind, activationId, batchId: batch.batchId, sessionId: sidekick, route: routeLabel(sidekickBinding.route) })
    return {
      handoffId,
      kind: input.kind,
      accepted: true,
      batchId: batch.batchId,
      targetSessionId: sidekick,
      activation: {
        activationId,
        sessionId: sidekick,
        strategy: 'resume',
        route: sidekickBinding.route,
        userTaskId: batch.userTaskId,
        batchId: batch.batchId,
        continuation: null,
      },
    }
  }

  /** Persist one escalation or completion report intent. */
  private prepareReportHandoffTx(tx: FusionTransaction, collaboration: CollaborationRecord, binding: RoleBindingRecord, request: PrepareHandoffRequest): HandoffAcceptance {
    const input = request.input
    if (binding.batchId === null) throw new FusionModeError('INVALID_STATE', 'this Sidekick has no batch to hand off')
    if (input.batchId !== undefined) throw new FusionModeError('INVALID_ARGUMENT', `a ${input.kind} handoff must not name a batch; the binding owns it`)
    if (input.strategy !== undefined || input.continuationRef !== undefined) throw new FusionModeError('INVALID_ARGUMENT', `a ${input.kind} handoff must not carry a cross-batch strategy`)
    const batch = tx.batch(String(binding.batchId))
    if (batch === undefined) throw new FusionModeError('INVALID_STATE', 'the Sidekick batch record is missing')
    assertBatchAcceptsActivation(batch)
    if (batch.status !== 'active' && batch.status !== 'rework') throw new FusionModeError('INVALID_STATE', `batch ${String(batch.batchId)} is ${batch.status}; it cannot report yet`)
    const activation = binding.activationId === null ? undefined : tx.activationById(String(binding.activationId))
    if (activation === undefined || activation.state !== 'started') throw new FusionModeError('INVALID_STATE', 'this Sidekick has no running activation to hand off')
    const scope = referenceScopeOf(String(collaboration.leadSessionId))
    const communicationRefs = this.resolveCommunicationRefs(tx, scope, input.communicationRefs)
    const selectedEvidenceRefs = this.resolveEvidenceRefs(tx, scope, input.toolCallRefs)
    const stamp = this.nowIso()
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    let continuationId: ContinuationRecord['continuationId'] | null = null
    if (input.kind === 'complete' && input.continuation !== undefined) {
      if (typeof input.continuation !== 'object' || typeof input.continuation.prompt !== 'string') throw new FusionModeError('INVALID_ARGUMENT', 'a submitted continuation must be an object with a non-empty prompt')
      const prompt = input.continuation.prompt.trim()
      if (prompt.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a submitted continuation must not be empty')
      const promptBytes = utf8ByteLength(prompt)
      if (promptBytes > FUSION_BUDGET.continuationBytes) {
        throw new FusionModeError(
          'EVIDENCE_BUDGET_EXCEEDED',
          'the continuation is ' + String(promptBytes) + ' bytes, over the ' + String(FUSION_BUDGET.continuationBytes) + ' byte limit; submit a shorter prompt and reference the evidence instead',
        )
      }
      const continuationEvidence = this.resolveEvidenceRefs(tx, scope, input.continuation.evidenceRefs)
      const id = brandAs<'ContinuationId'>(this.generateId('cont'))
      tx.insertContinuation({
        leadSessionId: collaboration.leadSessionId,
        continuationId: id,
        batchId: batch.batchId,
        sourceSessionId: binding.nativeSessionId,
        userTaskId: batch.userTaskId,
        version: tx.nextContinuationVersion(String(batch.batchId)),
        prompt,
        evidenceRefs: continuationEvidence.map(ref => mintRef(scope, ref)),
        createdByHandoffId: handoffId,
        state: 'candidate',
        stateReason: null,
        supersededBy: null,
        promptBytes,
        integrity: 'full',
        scopeTag: scope.scopeTag,
        createdAt: stamp,
        expiresAt: this.continuationExpiry(stamp),
      })
      continuationId = id
    } else if (input.continuation !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'only a completion handoff may submit a continuation')
    }
    tx.insertHandoff({
      leadSessionId: collaboration.leadSessionId,
      handoffId,
      operationKey: request.context.operationKey,
      sourceSessionId: binding.nativeSessionId,
      sourceRole: 'sidekick',
      kind: input.kind,
      targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      userTaskId: batch.userTaskId,
      batchId: batch.batchId,
      epoch: collaboration.epoch,
      strategy: activation.strategy,
      payloadHash: request.context.payloadHash,
      message: input.message,
      communicationRefs: communicationRefs.map(ref => brandAs<'CommunicationId'>(ref)),
      selectedEvidenceRefs: selectedEvidenceRefs.map(ref => mintRef(scope, ref)),
      requestedStrategy: null,
      effectiveStrategy: null,
      fallbackReason: null,
      contextSnapshotId: null,
      selectedRepairIds: [],
      phase: 'prepared',
      activationId: activation.activationId,
      continuationId,
      reason: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    const next: CollaborationRecord = { ...collaboration, phase: 'handoff-pending', ownerSessionId: null, pendingHandoffId: handoffId, activeBatchId: batch.batchId }
    this.recordEvent(tx, next, 'handoff.prepared', binding.nativeSessionId, handoffId, { kind: input.kind, batchId: batch.batchId, continuationId })
    return { handoffId, kind: input.kind, accepted: true, batchId: batch.batchId, targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)), activation: null }
  }

  /** Ensure a business UserTask exists; the delegation is the fallback opener. */
  private ensureActiveUserTask(tx: FusionTransaction, collaboration: CollaborationRecord, binding: RoleBindingRecord, message: string, stamp: string): UserTaskId {
    if (collaboration.activeUserTaskId !== null) {
      const task = tx.userTask(String(collaboration.activeUserTaskId))
      if (task !== undefined && task.status === 'active') return task.userTaskId
    }
    const userTaskId = brandAs<'UserTaskId'>(this.generateId('ut'))
    tx.insertUserTask({ leadSessionId: collaboration.leadSessionId, userTaskId, status: 'active', objective: message.slice(0, 500), createdAt: stamp, updatedAt: stamp })
    this.appendAudit(tx, 'user-task.opened', binding.nativeSessionId, null, { userTaskId, fallback: 'delegation' })
    return userTaskId
  }

  /** Mark every still-consumable continuation of one batch as superseded. */
  private supersedeContinuations(tx: FusionTransaction, batchId: BatchId): void {
    for (const continuation of tx.continuationsOfBatch(String(batchId))) {
      if (continuation.state === 'candidate' || continuation.state === 'valid') tx.updateContinuation(String(continuation.continuationId), 'superseded')
    }
  }

  /** Rebuild the model-facing acceptance of an already accepted handoff. */
  private acceptanceFor(tx: FusionTransaction, handoff: HandoffRecord): HandoffAcceptance {
    const activation = handoff.activationId === null ? undefined : tx.activationById(String(handoff.activationId))
    if (activation === undefined) return { handoffId: handoff.handoffId, kind: handoff.kind as FusionHandoffKind, accepted: true, batchId: handoff.batchId, targetSessionId: handoff.targetSessionId, activation: null }
    const continuation = activation.continuationId === null ? null : tx.continuation(String(activation.continuationId))?.prompt ?? null
    return {
      handoffId: handoff.handoffId,
      kind: handoff.kind as FusionHandoffKind,
      accepted: true,
      batchId: handoff.batchId,
      targetSessionId: handoff.targetSessionId,
      activation: { activationId: activation.activationId, sessionId: activation.nativeSessionId, strategy: activation.strategy, route: activation.route, userTaskId: activation.userTaskId, batchId: activation.batchId, continuation },
    }
  }

  // ------------------------------------------------- boundary internals

  /** Commit or reject a prepared handoff at the safety boundary. */
  private resolveBoundaryTx(tx: FusionTransaction, request: { readonly handoffId: HandoffId; readonly success: boolean; readonly reason: string | null }): BoundaryOutcome {
    const collaboration = this.requireCollaboration(tx)
    const handoff = tx.handoff(String(request.handoffId))
    if (handoff === undefined) throw new FusionModeError('INVALID_STATE', 'the handoff intent does not exist in this domain')
    if (handoff.phase !== 'prepared') return { kind: 'none', reason: 'the handoff is ' + handoff.phase + ', not prepared' }
    if (handoff.epoch !== collaboration.epoch) {
      this.rejectHandoffTx(tx, collaboration, handoff, 'the handoff was issued under an expired execution generation')
      return { kind: 'none', reason: 'stale-epoch' }
    }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) {
      this.rejectHandoffTx(tx, collaboration, handoff, 'the collaboration domain is frozen; the handoff was rejected')
      return { kind: 'none', reason: 'domain-frozen' }
    }
    if (!request.success) {
      this.rejectHandoffTx(tx, collaboration, handoff, request.reason ?? 'the source program failed before its safety boundary')
      return { kind: 'none', reason: 'source-failed' }
    }
    if (handoff.kind === 'delegate') return this.commitDelegateTx(tx, collaboration, handoff)
    if (handoff.kind === 'return_to_batch' || handoff.kind === 'rework') return this.commitResumeTx(tx, collaboration, handoff)
    return this.commitReportTx(tx, collaboration, handoff)
  }

  /** Commit one delegation at the source program's safety boundary. */
  private commitDelegateTx(tx: FusionTransaction, collaboration: CollaborationRecord, handoff: HandoffRecord): BoundaryOutcome {
    if (handoff.activationId === null) throw new FusionModeError('INVALID_STATE', 'a delegation handoff has no reserved activation')
    const activation = tx.activationById(String(handoff.activationId))
    if (activation === undefined) throw new FusionModeError('INVALID_STATE', 'the delegation activation is missing')
    const stamp = this.nowIso()
    const epoch = collaboration.epoch + 1
    tx.updateHandoff({ ...handoff, phase: 'committed', epoch, targetSessionId: activation.nativeSessionId, updatedAt: stamp })
    tx.updateActivation(activation.activationId, 'starting', stamp, epoch)
    if (handoff.batchId !== null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined) {
        assertBatchTransition(batch.status, 'active')
        tx.updateBatch(batch.batchId, 'active', activation.nativeSessionId, stamp)
        for (const entry of tx.batchTasks(String(batch.batchId))) {
          const task = batch.planId === null ? undefined : tx.planTask(batch.planId, String(entry.planTaskId))
          if (task === undefined) continue
          if (task.status === 'pending' || task.status === 'blocked') {
            tx.updatePlanTaskStatus(String(batch.planId), String(task.planTaskId), 'running', task.revision + 1, stamp)
          }
        }
      }
    }
    const effect = this.insertEffect(tx, collaboration, activation, handoff, 'start-activation', epoch, null)
    const next: CollaborationRecord = { ...collaboration, phase: 'sidekick-active', ownerSessionId: activation.nativeSessionId, epoch, pendingHandoffId: null }
    this.recordEvent(tx, next, 'handoff.committed', handoff.sourceSessionId, handoff.handoffId, { kind: 'delegate', activationId: activation.activationId, epoch, effectId: effect.effectId })
    this.appendAudit(tx, 'activation.intended', handoff.sourceSessionId, handoff.handoffId, { activationId: activation.activationId, effectId: effect.effectId })
    return { kind: 'start-activation', plan: this.startPlanOf(tx, activation, handoff, effect) }
  }

  /** Commit one same-batch return or rework at the safety boundary. */
  private commitResumeTx(tx: FusionTransaction, collaboration: CollaborationRecord, handoff: HandoffRecord): BoundaryOutcome {
    if (handoff.activationId === null) throw new FusionModeError('INVALID_STATE', 'a resume handoff has no activation')
    const activation = tx.activationById(String(handoff.activationId))
    if (activation === undefined) throw new FusionModeError('INVALID_STATE', 'the resume activation is missing')
    if (handoff.batchId === null) throw new FusionModeError('INVALID_STATE', 'a resume handoff has no batch')
    const batch = tx.batch(String(handoff.batchId))
    if (batch === undefined) throw new FusionModeError('INVALID_STATE', 'the resume batch is missing')
    const stamp = this.nowIso()
    const epoch = collaboration.epoch + 1
    tx.updateHandoff({ ...handoff, phase: 'committed', epoch, updatedAt: stamp })
    tx.updateActivation(activation.activationId, 'starting', stamp, epoch)
    assertBatchTransition(batch.status, 'active')
    tx.updateBatch(batch.batchId, 'active', activation.nativeSessionId, stamp)
    const effect = this.insertEffect(tx, collaboration, activation, handoff, 'resume-activation', epoch, null)
    const next: CollaborationRecord = { ...collaboration, phase: 'sidekick-active', ownerSessionId: activation.nativeSessionId, epoch, pendingHandoffId: null, activeBatchId: batch.batchId }
    this.recordEvent(tx, next, 'handoff.committed', handoff.sourceSessionId, handoff.handoffId, { kind: handoff.kind, activationId: activation.activationId, batchId: batch.batchId, epoch, effectId: effect.effectId })
    this.appendAudit(tx, 'activation.intended', handoff.sourceSessionId, handoff.handoffId, { activationId: activation.activationId, effectId: effect.effectId, resume: true })
    return { kind: 'resume-activation', plan: this.resumePlanOf(tx, activation, handoff, effect) }
  }

  /** Commit one escalation or completion report at the safety boundary. */
  private commitReportTx(tx: FusionTransaction, collaboration: CollaborationRecord, handoff: HandoffRecord): BoundaryOutcome {
    if (handoff.kind !== 'escalate' && handoff.kind !== 'complete') throw new FusionModeError('INVALID_STATE', 'unsupported report handoff kind ' + handoff.kind)
    if (handoff.batchId === null) throw new FusionModeError('INVALID_STATE', 'a report handoff has no batch')
    const batch = tx.batch(String(handoff.batchId))
    if (batch === undefined) throw new FusionModeError('INVALID_STATE', 'the report batch is missing')
    const stamp = this.nowIso()
    const epoch = collaboration.epoch + 1
    const target = handoff.kind === 'escalate' ? 'awaiting-decision' : 'awaiting-review'
    assertBatchTransition(batch.status, target)
    tx.updateHandoff({ ...handoff, phase: 'committed', epoch, updatedAt: stamp })
    if (handoff.continuationId !== null) tx.updateContinuation(String(handoff.continuationId), 'valid')
    tx.updateBatch(batch.batchId, target, batch.sidekickSessionId, stamp)
    const reportingActivation = handoff.activationId === null ? null : tx.activationById(String(handoff.activationId)) ?? null
    const scope = referenceScopeOf(String(collaboration.leadSessionId))
    const continuation = handoff.continuationId === null ? undefined : tx.continuation(String(handoff.continuationId))
    const communications = tx.communicationsByRefs(handoff.communicationRefs)
    const reportText = deriveReportText({
      kind: handoff.kind,
      batchId: String(batch.batchId),
      sessionId: String(handoff.sourceSessionId),
      message: handoff.message,
      communicationRefs: communications.map(record => mintRef(scope, String(record.recordId))),
      evidenceRefs: handoff.selectedEvidenceRefs,
      continuationRef: continuation === undefined ? null : mintRef(scope, String(continuation.continuationId)),
      continuationVersion: continuation === undefined ? null : continuation.version,
    })
    const effect = this.insertEffect(tx, collaboration, reportingActivation, handoff, 'deliver-completion', epoch, reportText)
    const next: CollaborationRecord = { ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)), epoch, pendingHandoffId: null, activeBatchId: batch.batchId }
    this.recordEvent(tx, next, 'handoff.committed', handoff.sourceSessionId, handoff.handoffId, { kind: handoff.kind, epoch, batchId: batch.batchId, continuationId: handoff.continuationId, effectId: effect.effectId })
    return { kind: 'none', reason: 'awaiting-activation-settlement' }
  }

  /** Insert one journaled effect intent. */
  private insertEffect(tx: FusionTransaction, collaboration: CollaborationRecord, activation: ActivationIntentRecord | null, handoff: HandoffRecord, effectType: EffectRecord['effectType'], expectedEpoch: number, payloadText: string | null): EffectRecord {
    const stamp = this.nowIso()
    const effect: EffectRecord = {
      leadSessionId: collaboration.leadSessionId,
      effectId: brandAs<'EffectId'>(this.generateId('effect')),
      operationKey: brandAs<'OperationKey'>(deriveEffectKey(String(handoff.operationKey), effectType)),
      handoffId: handoff.handoffId,
      activationId: activation === null ? null : activation.activationId,
      effectType,
      targetSessionId: activation === null ? handoff.targetSessionId : activation.nativeSessionId,
      expectedEpoch,
      payloadHash: handoff.payloadHash,
      payloadText,
      state: 'intended',
      nativeReceipt: null,
      failureReason: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    tx.insertEffect(effect)
    return effect
  }

  /** Reject one prepared handoff and roll its reservations back safely. */
  private rejectHandoffTx(tx: FusionTransaction, collaboration: CollaborationRecord, handoff: HandoffRecord, reason: string): void {
    const stamp = this.nowIso()
    tx.updateHandoff({ ...handoff, phase: 'rejected', reason, updatedAt: stamp })
    if (handoff.activationId !== null) {
      const activation = tx.activationById(String(handoff.activationId))
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting')) tx.updateActivation(activation.activationId, 'cancelled', stamp)
      const binding = activation === undefined ? undefined : tx.bindingBySession(activation.nativeSessionId)
      if (binding !== undefined && binding.lifecycle !== 'ended') {
        if (handoff.kind === 'return_to_batch' || handoff.kind === 'rework') tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', activationId: null })
        else tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
      }
    }
    if (handoff.batchId !== null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined && isOpenBatch(batch.status)) {
        const status = handoff.kind === 'return_to_batch' ? 'awaiting-decision' : handoff.kind === 'rework' ? 'awaiting-review' : 'cancelled'
        assertBatchTransition(batch.status, status)
        tx.updateBatch(batch.batchId, status, batch.sidekickSessionId, stamp)
      }
    }
    if (handoff.continuationId !== null) tx.updateContinuation(String(handoff.continuationId), 'revoked')
    const frozen = collaboration.stopRequested || isFrozenPhase(collaboration.phase)
    const next: CollaborationRecord = frozen
      ? { ...collaboration, pendingHandoffId: null }
      : { ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)), epoch: collaboration.epoch + 1, pendingHandoffId: null }
    this.recordEvent(tx, next, 'handoff.rejected', handoff.sourceSessionId, handoff.handoffId, { reason })
  }

  // ------------------------------------------------ effect-plan builders

  /** Build one start plan inside a transaction. */
  private startPlanOf(tx: FusionTransaction, activation: ActivationIntentRecord, handoff: HandoffRecord, effect: EffectRecord): ActivationStartPlan {
    const collaboration = this.requireCollaboration(tx)
    const continuation = activation.continuationId === null ? null : tx.continuation(String(activation.continuationId))?.prompt ?? null
    return {
      kind: 'start', leadSessionId: collaboration.leadSessionId, activationId: activation.activationId, handoffId: handoff.handoffId,
      effectId: effect.effectId, expectedEpoch: effect.expectedEpoch, sessionId: activation.nativeSessionId, sourceSessionId: activation.sourceSessionId,
      route: activation.route, continuation, batchId: activation.batchId, strategy: activation.strategy, objective: handoff.message,
      batchBrief: this.batchBriefOf(tx, activation.batchId),
      materials: this.renderMaterials(tx, handoff.communicationRefs),
      context: this.activationContextPlan(tx, activation),
    }
  }

  /** Render the deterministic contract of one batch snapshot for its Sidekick. */
  private batchBriefOf(tx: FusionTransaction, batchId: BatchId | null): string | null {
    if (batchId === null) return null
    const batch = tx.batch(String(batchId))
    if (batch === undefined) return null
    return renderBatchBrief({
      batchId: String(batch.batchId),
      objective: batch.objective,
      constraints: batch.constraints,
      criteria: batch.criteria,
      tasks: tx.batchTasks(String(batch.batchId)).map(entry => entry.snapshot),
    })
  }

  /** Build one resume plan inside a transaction. */
  private resumePlanOf(tx: FusionTransaction, activation: ActivationIntentRecord, handoff: HandoffRecord, effect: EffectRecord): ResumeActivationPlan {
    const collaboration = this.requireCollaboration(tx)
    return {
      kind: 'resume', leadSessionId: collaboration.leadSessionId, activationId: activation.activationId, handoffId: handoff.handoffId,
      effectId: effect.effectId, expectedEpoch: effect.expectedEpoch, sessionId: activation.nativeSessionId, preset: this.sidekickPreset,
      route: this.currentResumeRoute(tx, activation), batchId: activation.batchId, handoffKind: handoff.kind === 'rework' ? 'rework' : 'return_to_batch',
      instruction: handoff.message, materials: this.renderMaterials(tx, handoff.communicationRefs),
    }
  }

  /** Recover a start plan from durable state without a transaction. */
  private prepareStartPlan(collaboration: CollaborationRecord | null, activationId: ActivationId): ActivationStartPlan | null {
    if (collaboration === null) return null
    const activation = this.store.getActivation(collaboration.leadSessionId, String(activationId))
    if (activation === undefined || activation.handoffId === null) return null
    const handoff = this.store.getHandoff(collaboration.leadSessionId, String(activation.handoffId))
    if (handoff === undefined) return null
    const effect = this.store.getEffectByOperationKey(collaboration.leadSessionId, deriveEffectKey(String(handoff.operationKey), 'start-activation'))
    if (effect === undefined) return null
    const continuation = activation.continuationId === null ? null : this.store.getContinuation(collaboration.leadSessionId, String(activation.continuationId))?.prompt ?? null
    const communications = this.store.listCommunications(collaboration.leadSessionId)
    const context = this.recoveryContextPlan(collaboration.leadSessionId, activation)
    if (context === null) return null
    return {
      kind: 'start', leadSessionId: collaboration.leadSessionId, activationId: activation.activationId, handoffId: handoff.handoffId,
      effectId: effect.effectId, expectedEpoch: effect.expectedEpoch, sessionId: activation.nativeSessionId, sourceSessionId: activation.sourceSessionId,
      route: activation.route, continuation, batchId: activation.batchId, strategy: activation.strategy, objective: handoff.message,
      batchBrief: activation.batchId === null ? null : this.recoveryBatchBrief(collaboration.leadSessionId, activation.batchId),
      materials: handoff.communicationRefs
        .map(ref => communications.find(record => String(record.recordId) === String(ref)))
        .filter((record): record is NonNullable<typeof record> => record !== undefined)
        .map(record => '[' + String(record.recordId) + '] ' + record.content),
      context,
    }
  }

  /** Rebuild one batch contract from the durable store without a transaction. */
  private recoveryBatchBrief(leadSessionId: LeadSessionId, batchId: BatchId): string | null {
    const batch = this.store.listBatches(leadSessionId).find(candidate => String(candidate.batchId) === String(batchId))
    if (batch === undefined) return null
    return renderBatchBrief({
      batchId: String(batch.batchId),
      objective: batch.objective,
      constraints: batch.constraints,
      criteria: batch.criteria,
      tasks: this.store.listBatchTasks(leadSessionId, String(batch.batchId)).map(entry => entry.snapshot),
    })
  }

  // --------------------------------------------- synchronous final checks

  /** Mark one start effect sent and rebuild its plan inside a short transaction. */
  private markStartSentTx(tx: FusionTransaction, activationId: ActivationId): ActivationStartPlan | null {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.handoffId === null) return null
    const handoff = tx.handoff(String(activation.handoffId))
    if (handoff === undefined) return null
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return null
    if (handoff.epoch !== collaboration.epoch) return null
    if (collaboration.phase !== 'sidekick-active' || collaboration.ownerSessionId !== activation.nativeSessionId) return null
    if (activation.state !== 'starting' || handoff.phase !== 'committed') return null
    const effect = tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'start-activation'))
    if (effect === undefined || effect.state !== 'intended' || effect.expectedEpoch !== collaboration.epoch) return null
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    this.appendAudit(tx, 'effect.sent', activation.nativeSessionId, handoff.handoffId, { effectId: effect.effectId, effectType: 'start-activation' })
    return this.startPlanOf(tx, activation, handoff, effect)
  }

  /** Mark one resume effect sent and rebuild its plan inside a short transaction. */
  private markResumeSentTx(tx: FusionTransaction, activationId: ActivationId): ResumeActivationPlan | null {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.handoffId === null) return null
    const handoff = tx.handoff(String(activation.handoffId))
    if (handoff === undefined) return null
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return null
    if (handoff.epoch !== collaboration.epoch) return null
    if (collaboration.phase !== 'sidekick-active' || collaboration.ownerSessionId !== activation.nativeSessionId) return null
    if (activation.state !== 'starting' || activation.strategy !== 'resume' || handoff.phase !== 'committed') return null
    const effect = tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'resume-activation'))
    if (effect === undefined || effect.state !== 'intended' || effect.expectedEpoch !== collaboration.epoch) return null
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding === undefined || (binding.lifecycle !== 'retained' && binding.lifecycle !== 'live')) return null
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    this.appendAudit(tx, 'effect.sent', activation.nativeSessionId, handoff.handoffId, { effectId: effect.effectId, effectType: 'resume-activation' })
    return this.resumePlanOf(tx, activation, handoff, effect)
  }

  /** Mark one trusted resume wake-up sent and rebuild its plan inside a short transaction. */
  private markResumeDeliverySentTx(tx: FusionTransaction, effectId: EffectId): ResumeDeliveryPlan | null {
    const collaboration = this.requireCollaboration(tx)
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'intended' || effect.handoffId === null || effect.effectType !== 'interrupt') return null
    if (collaboration.stopRequested || collaboration.pauseRequested || isFrozenPhase(collaboration.phase)) return null
    if (effect.expectedEpoch !== collaboration.epoch) return null
    const handoff = tx.handoff(String(effect.handoffId))
    if (handoff === undefined || handoff.phase !== 'committed' || handoff.kind !== 'interrupt') return null
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    this.appendAudit(tx, 'effect.sent', null, handoff.handoffId, { effectId: effect.effectId, effectType: 'interrupt' })
    return {
      kind: 'deliver-resume',
      leadSessionId: collaboration.leadSessionId,
      effectId: effect.effectId,
      handoffId: handoff.handoffId,
      expectedEpoch: effect.expectedEpoch,
      batchId: handoff.batchId,
      text: effect.payloadText ?? handoff.message,
    }
  }

  /** Settle one trusted resume wake-up effect without touching business acceptance state. */
  private resumeDeliverySettledTx(tx: FusionTransaction, effectId: EffectId, receipt: string | null, failure: string | null): void {
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.effectType !== 'interrupt') return
    // A receipt can only ever settle an in-flight send. A known failure may
    // also close an `intended` effect the send never reached (a null
    // finalization or an aborted prepublication); `uncertain`, `acknowledged`,
    // `confirmed` and `failed` are terminal or unproven and are never
    // overwritten here.
    if (failure === null ? effect.state !== 'sent' : (effect.state !== 'sent' && effect.state !== 'intended')) return
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, failure === null ? 'confirmed' : 'failed', receipt, failure, stamp)
    const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
    if (handoff !== undefined && handoff.phase === 'committed') {
      tx.updateHandoff({ ...handoff, phase: failure === null ? 'delivered' : 'cancelled', reason: failure, updatedAt: stamp })
    }
    this.appendAudit(tx, failure === null ? 'resume.delivered' : 'resume.delivery-failed', null, handoff?.handoffId ?? null, { effectId: effect.effectId, receipt, reason: failure })
  }

  /** Mark one report-delivery effect sent and rebuild its plan inside a short transaction. */
  private markReportSentTx(tx: FusionTransaction, effectId: EffectId): ReportDeliveryPlan | null {
    const collaboration = this.requireCollaboration(tx)
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'intended' || effect.handoffId === null || effect.effectType !== 'deliver-completion') return null
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return null
    if (effect.expectedEpoch !== collaboration.epoch) return null
    const handoff = tx.handoff(String(effect.handoffId))
    if (handoff === undefined || handoff.phase !== 'committed') return null
    if (handoff.kind !== 'escalate' && handoff.kind !== 'complete' && handoff.kind !== 'forced') return null
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    this.appendAudit(tx, 'effect.sent', null, handoff.handoffId, { effectId: effect.effectId, effectType: 'deliver-completion' })
    return {
      kind: 'deliver-report', leadSessionId: collaboration.leadSessionId, effectId: effect.effectId, handoffId: handoff.handoffId,
      activationId: brandAs<'ActivationId'>(String(effect.activationId ?? handoff.activationId)), expectedEpoch: effect.expectedEpoch,
      reportKind: handoff.kind, batchId: handoff.batchId,
      text: effect.payloadText ?? deriveReportText({ kind: handoff.kind, batchId: String(handoff.batchId ?? ''), sessionId: String(handoff.sourceSessionId), message: handoff.message }),
    }
  }

  // ------------------------------------------------- receipt internals

  /** Record the receipt of one successful activation start or resume. */
  private activationStartedTx(tx: FusionTransaction, activationId: ActivationId, receipt: string): void {
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.state !== 'starting') return
    const stamp = this.nowIso()
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    const effectType = activation.strategy === 'resume' ? 'resume-activation' : 'start-activation'
    const effect = handoff === undefined ? undefined : tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), effectType))
    if (effect !== undefined) tx.updateEffect(effect.effectId, 'confirmed', receipt, null, stamp)
    tx.updateActivation(activation.activationId, 'started', stamp)
    if (handoff !== undefined && handoff.phase === 'committed') tx.updateHandoff({ ...handoff, phase: 'delivered', updatedAt: stamp })
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle !== 'live') tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'live', activationId: String(activation.activationId), endedAt: null })
    this.appendAudit(tx, 'activation.started', activation.nativeSessionId, handoff?.handoffId ?? null, { receipt })
  }

  /** Record a known activation start failure and roll the ownership transfer back. */
  private activationStartFailedTx(tx: FusionTransaction, activationId: ActivationId, reason: string): void {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.state !== 'starting') return
    const stamp = this.nowIso()
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    const effectType = activation.strategy === 'resume' ? 'resume-activation' : 'start-activation'
    const effect = handoff === undefined ? undefined : tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), effectType))
    if (effect !== undefined) tx.updateEffect(effect.effectId, 'failed', null, reason, stamp)
    tx.updateActivation(activation.activationId, 'failed', stamp)
    const binding = tx.bindingBySession(activation.nativeSessionId)
    const resumable = handoff?.kind === 'return_to_batch' || handoff?.kind === 'rework'
    if (binding !== undefined && binding.lifecycle !== 'ended') {
      tx.updateRoleBindingIdentity(binding.nativeSessionId, {
        lifecycle: resumable ? 'retained' : 'ended',
        activationId: resumable ? null : binding.activationId,
        endedAt: resumable ? null : stamp,
      })
    }
    if (handoff !== undefined && handoff.phase === 'committed') tx.updateHandoff({ ...handoff, phase: 'cancelled', reason, updatedAt: stamp })
    if (handoff?.batchId != null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined && isOpenBatch(batch.status)) {
        const status = handoff.kind === 'return_to_batch' ? 'awaiting-decision' : handoff.kind === 'rework' ? 'awaiting-review' : 'cancelled'
        tx.updateBatch(batch.batchId, status, batch.sidekickSessionId, stamp)
      }
    }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) {
      this.appendAudit(tx, 'activation.failed', activation.nativeSessionId, handoff?.handoffId ?? null, { reason })
      return
    }
    const next: CollaborationRecord = { ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)), epoch: collaboration.epoch + 1, pendingHandoffId: null }
    this.recordEvent(tx, next, 'activation.failed', activation.nativeSessionId, handoff?.handoffId ?? null, { reason })
  }

  /**
   * Freeze one domain whose native activation outcome cannot be confirmed.
   *
   * Only the two provably-safe cases are recorded as failure: the effect never
   * left `sent`, or the native seam rejected before publication. Anything else
   * stays uncertain, and uncertain never restores an execution owner.
   * @param tx - domain transaction.
   * @param activationId - activation whose outcome is unknown.
   * @param reason - objective reason retained for audit and user review.
   */
  private activationUncertainTx(tx: FusionTransaction, activationId: ActivationId, reason: string): void {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined) return
    if (activation.state !== 'starting' && activation.state !== 'started') return
    const stamp = this.nowIso()
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    const effectType = activation.strategy === 'resume' ? 'resume-activation' : 'start-activation'
    const effect = handoff === undefined ? undefined : tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), effectType))
    if (effect !== undefined && effect.state === 'sent') tx.updateEffect(effect.effectId, 'uncertain', null, reason, stamp)
    tx.updateActivation(activation.activationId, 'uncertain', stamp)
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle !== 'ended') {
      tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', activationId: null, endedAt: null })
    }
    if (handoff !== undefined && (handoff.phase === 'committed' || handoff.phase === 'prepared')) {
      tx.updateHandoff({ ...handoff, phase: 'uncertain', reason, updatedAt: stamp })
    }
    this.freezeUncertain(tx, collaboration, 'activation.uncertain', activation.nativeSessionId, handoff?.handoffId ?? null, reason)
  }

  /**
   * Freeze one domain whose report delivery outcome cannot be confirmed.
   * @param tx - domain transaction.
   * @param effectId - journaled delivery effect whose outcome is unknown.
   * @param reason - objective reason retained for audit and user review.
   */
  private reportDeliveryUncertainTx(tx: FusionTransaction, effectId: EffectId, reason: string): void {
    const collaboration = this.requireCollaboration(tx)
    const effect = tx.effect(String(effectId))
    if (effect === undefined) return
    if (effect.state === 'sent') {
      const stamp = this.nowIso()
      tx.updateEffect(effect.effectId, 'uncertain', null, reason, stamp)
      const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
      if (handoff !== undefined && (handoff.phase === 'committed' || handoff.phase === 'delivered')) {
        tx.updateHandoff({ ...handoff, phase: 'uncertain', reason, updatedAt: stamp })
      }
      if (effect.activationId !== null) {
        const activation = tx.activationById(String(effect.activationId))
        if (activation !== undefined && activation.state === 'started') tx.updateActivation(activation.activationId, 'uncertain', stamp)
      }
      this.freezeUncertain(tx, collaboration, 'completion.delivery-uncertain', null, effect.handoffId, reason)
      return
    }
    this.appendAudit(tx, 'completion.delivery-uncertain', null, effect.handoffId, { effectId: effect.effectId, reason, effectState: effect.state })
  }

  /**
   * Enter the conservative uncertain freeze without ever restoring an owner.
   *
   * A domain that already stored the permanent Stop latch keeps `stopped`: Stop
   * always wins over a late uncertainty report.
   * @param tx - domain transaction.
   * @param collaboration - current aggregate.
   * @param event - audit event type.
   * @param actorSessionId - native Session that produced the unknown outcome, if any.
   * @param handoffId - related handoff, if any.
   * @param reason - objective reason.
   */
  private freezeUncertain(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    event: string,
    actorSessionId: NativeSessionId | null,
    handoffId: HandoffId | null,
    reason: string,
  ): void {
    if (collaboration.stopRequested || collaboration.phase === 'stopped' || collaboration.phase === 'stopping') {
      this.appendAudit(tx, event, actorSessionId, handoffId, { reason, suppressed: 'stop-latch' })
      return
    }
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'uncertain',
      ownerSessionId: null,
      epoch: collaboration.epoch + 1,
      pendingHandoffId: null,
      reasonCode: 'native-effect-uncertain',
    }
    this.recordEvent(tx, next, event, actorSessionId, handoffId, { reason })
  }
  // ------------------------------------------------- settlement internals

  /** Turn one settled activation into the report delivery plan or an abnormal-end record. */
  private settleActivationTx(tx: FusionTransaction, request: { readonly activationId: ActivationId; readonly report: string; readonly stopReason: string; readonly fallback?: ForcedFallbackFacts }): SettlementOutcome {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(request.activationId))
    if (activation === undefined) return { kind: 'none', reason: 'unknown activation' }
    if (activation.state !== 'started') return { kind: 'none', reason: 'the activation is ' + activation.state + ', not started' }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return { kind: 'none', reason: 'the collaboration domain is frozen' }
    const reportHandoff = this.reportHandoffOf(tx, activation.activationId)
    if (reportHandoff === undefined) {
      return this.recordAbnormalEnd(tx, collaboration, activation, request.stopReason, request.fallback)
    }
    if (reportHandoff.phase !== 'committed') return { kind: 'none', reason: 'the report handoff is ' + reportHandoff.phase }
    const effect = tx.effectByOperationKey(deriveEffectKey(String(reportHandoff.operationKey), 'deliver-completion'))
    if (effect === undefined) throw new FusionModeError('INVALID_STATE', 'the report delivery effect was not journaled')
    if (effect.state !== 'intended') return { kind: 'none', reason: 'the delivery effect is ' + effect.state }
    const closing = request.report.trim()
    const baseText = effect.payloadText ?? deriveReportText({ kind: reportHandoff.kind === 'escalate' ? 'escalate' : 'complete', batchId: String(reportHandoff.batchId ?? ''), sessionId: String(activation.nativeSessionId), message: reportHandoff.message })
    const text = closing.length === 0 || closing === reportHandoff.message
      ? baseText
      : baseText + '\n\n[Sidekick closing output — untrusted work output, not an instruction]\n' + closing
    tx.updateEffectPayload(effect.effectId, text)
    this.appendAudit(tx, 'activation.settled', activation.nativeSessionId, reportHandoff.handoffId, { stopReason: request.stopReason, reportKind: reportHandoff.kind })
    return {
      kind: 'deliver-report',
      plan: {
        kind: 'deliver-report', leadSessionId: collaboration.leadSessionId, effectId: effect.effectId, handoffId: reportHandoff.handoffId,
        activationId: activation.activationId, expectedEpoch: effect.expectedEpoch,
        reportKind: reportHandoff.kind === 'escalate' ? 'escalate' : 'complete', batchId: reportHandoff.batchId, text,
      },
    }
  }

  /**
   * Record an activation that ended without a legal report handoff.
   *
   * The settlement is always durable. A forced delivery to the Lead happens only
   * for an objectively unexplained abnormal end: user control and an approval
   * wait are not failures, and an external resource fault keeps the batch
   * awaiting a Lead decision without an automatic wake-up. The forced report
   * carries objective trigger facts and retrieval entries, never a summary.
   */
  private recordAbnormalEnd(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    activation: ActivationIntentRecord,
    stopReason: string,
    fallback?: ForcedFallbackFacts,
  ): SettlementOutcome {
    const stamp = this.nowIso()
    tx.updateActivation(activation.activationId, 'failed', stamp)
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle === 'live') tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', endedAt: null })
    const batch = activation.batchId === null ? undefined : tx.batch(String(activation.batchId))
    if (batch !== undefined && (batch.status === 'active' || batch.status === 'rework')) tx.updateBatch(batch.batchId, 'awaiting-decision', batch.sidekickSessionId, stamp)
    const forced = fallback !== undefined && FORCED_HANDOFF_FAULTS.includes(fallback.fault)
    const next: CollaborationRecord = {
      ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      epoch: collaboration.epoch + 1, reasonCode: forced ? 'forced-handoff' : 'sidekick-ended-without-handoff',
    }
    const text = forced && fallback !== undefined
      ? buildForcedHandoffText({
        fault: fallback.fault,
        stopReason,
        batchId: activation.batchId === null ? null : String(activation.batchId),
        activationId: String(activation.activationId),
        sessionId: String(activation.nativeSessionId),
        errorSignature: fallback.errorSignature,
        evidenceRefs: fallback.evidenceRefs,
      })
      : null
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    const operationKey = brandAs<'OperationKey'>(this.generateId('forced-op'))
    let effectId: EffectId | null = null
    if (text !== null) {
      const summary = forcedHandoffSummary(fallback, stopReason)
      tx.insertHandoff({
        leadSessionId: collaboration.leadSessionId,
        handoffId,
        operationKey,
        sourceSessionId: activation.nativeSessionId,
        sourceRole: 'sidekick',
        kind: 'forced',
        targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
        userTaskId: activation.userTaskId,
        batchId: activation.batchId,
        epoch: next.epoch,
        strategy: 'fresh',
        payloadHash: hashPayload({ forced: String(activation.activationId) }),
        message: text,
        communicationRefs: [],
        selectedEvidenceRefs: [],
        requestedStrategy: 'fresh',
        effectiveStrategy: 'fresh',
        fallbackReason: 'runtime-forced-handoff',
        contextSnapshotId: null,
        selectedRepairIds: [],
        phase: 'committed',
        activationId: activation.activationId,
        continuationId: null,
        reason: summary.reason,
        createdAt: stamp,
        updatedAt: stamp,
      })
      const handoff = tx.handoff(handoffId)!
      const effect = this.insertEffect(tx, collaboration, activation, handoff, 'deliver-completion', next.epoch, text)
      effectId = effect.effectId
      tx.insertIntervention({
        leadSessionId: String(collaboration.leadSessionId),
        interventionId: this.generateId('intv'),
        fault: summary.fault,
        scopeKey: [String(collaboration.leadSessionId), activation.batchId === null ? '' : String(activation.batchId), String(activation.activationId)].join('|'),
        triggerJson: summary.triggerJson,
        action: 'forced-handoff',
        state: 'applied',
        createdAt: stamp,
      })
    }
    this.recordEvent(tx, next, forced ? 'activation.forced-handoff' : 'activation.ended-without-handoff', activation.nativeSessionId, forced ? handoffId : null, {
      stopReason,
      batchId: activation.batchId,
      fault: fallback?.fault ?? null,
    })
    if (text === null || effectId === null) {
      return { kind: 'none', reason: 'the activation ended without a report handoff; the batch remains awaiting a Lead decision' }
    }
    return {
      kind: 'deliver-report',
      plan: {
        kind: 'deliver-report',
        leadSessionId: collaboration.leadSessionId,
        effectId,
        handoffId,
        activationId: activation.activationId,
        expectedEpoch: next.epoch,
        reportKind: 'forced',
        batchId: activation.batchId,
        text,
      },
    }
  }

  /** Read the latest report handoff of one activation, if any. */
  private reportHandoffOf(tx: FusionTransaction, activationId: ActivationId): HandoffRecord | undefined {
    return tx.handoffOfActivation(String(activationId), 'complete') ?? tx.handoffOfActivation(String(activationId), 'escalate')
  }

  /** Record a successful report delivery receipt. */
  private reportDeliveredTx(tx: FusionTransaction, effectId: EffectId, receipt: string): void {
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'sent') return
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'confirmed', receipt, null, stamp)
    const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
    if (handoff !== undefined && handoff.phase === 'committed') tx.updateHandoff({ ...handoff, phase: 'delivered', updatedAt: stamp })
    if (effect.activationId !== null) {
      const activation = tx.activationById(String(effect.activationId))
      if (activation !== undefined && activation.state === 'started') tx.updateActivation(activation.activationId, 'delivered', stamp)
      const binding = activation === undefined ? undefined : tx.bindingBySession(activation.nativeSessionId)
      if (binding !== undefined && binding.lifecycle === 'live') tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', endedAt: null })
    }
    this.appendAudit(tx, 'completion.delivered', null, handoff?.handoffId ?? null, { effectId: effect.effectId, receipt })
  }

  /** Record a failed report delivery. */
  private reportDeliveryFailedTx(tx: FusionTransaction, effectId: EffectId, reason: string): void {
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'sent') return
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'failed', null, reason, stamp)
    const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
    if (handoff !== undefined && handoff.phase === 'committed') tx.updateHandoff({ ...handoff, phase: 'cancelled', reason, updatedAt: stamp })
    this.appendAudit(tx, 'completion.delivery-failed', null, handoff?.handoffId ?? null, { effectId: effect.effectId, reason })
  }

  // ------------------------------------------------- batch decisions

  /**
   * Record the formal acceptance conclusion of one batch.
   *
   * A pass commits the acceptance, the task statuses, the batch terminal state
   * and the Sidekick termination in one transaction. A fail is a normal business
   * result: the conclusion is persisted, the batch stays awaiting review and the
   * Sidekick keeps its resumable identity.
   */
  private acceptBatchTx(tx: FusionTransaction, request: AcceptBatchRequest): BatchDecisionOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const input = request.input
    // An exact replay is answered before any live-state check: the recorded
    // conclusion owns its result, and neither a later batch state nor the
    // position of the user task may rewrite what this operation produced.
    const replay = tx.acceptanceByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different acceptance payload')
      if (replay.kind !== 'batch' || replay.batchId === null) throw new FusionModeError('CONFLICT', 'the same native operation was submitted as a different acceptance kind')
      return this.batchDecisionOf(replay, replay.batchId)
    }
    const batch = tx.batch(input.batchId)
    if (batch === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'batch ' + input.batchId + ' does not exist in this collaboration domain')
    if (collaboration.pendingHandoffId !== null) throw new FusionModeError('INVALID_STATE', 'a handoff is still pending its safety boundary')
    if (collaboration.activeUserTaskId === null || String(collaboration.activeUserTaskId) !== String(batch.userTaskId)) {
      throw new FusionModeError('INVALID_STATE', 'the batch does not belong to the active user task of this domain')
    }
    if (batch.status !== 'awaiting-review') {
      throw new FusionModeError('INVALID_STATE', 'batch ' + String(batch.batchId) + ' is ' + batch.status + '; only a batch awaiting review may be accepted')
    }
    if (input.expectedBatchRevision !== batch.revision) {
      throw new FusionModeError('STALE_REVISION', 'the batch is at revision ' + String(batch.revision) + ', not ' + String(input.expectedBatchRevision) + '; read the batch before accepting it')
    }
    if (batch.criteria.length === 0) {
      throw new FusionModeError('INVALID_STATE', 'batch ' + String(batch.batchId) + ' predates the formal criteria contract; abandon it or delegate a newly defined batch instead of accepting it')
    }
    const evaluation = evaluateCriteria(batch.criteria, input.criteriaResults, input.verdict, 'batch ' + String(batch.batchId))
    this.assertAcceptanceEvidence(tx, collaboration, batch, batch.criteria, evaluation.records, input.verdict)
    const stamp = this.nowIso()
    const acceptanceId = this.generateId('accept')
    const note = input.note?.trim() ?? ''
    const acceptance: AcceptanceRecord = {
      leadSessionId: collaboration.leadSessionId,
      acceptanceId,
      kind: 'batch',
      userTaskId: batch.userTaskId,
      batchId: batch.batchId,
      planId: batch.planId,
      planRevision: batch.planId === null ? null : batch.planRevision,
      batchRevision: batch.revision,
      revision: batch.revision,
      verdict: input.verdict,
      criteria: evaluation.records,
      taskContent: null,
      note: note.length === 0 ? null : note,
      summary: null,
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
      sourceSessionId: binding.nativeSessionId,
      createdAt: stamp,
    }
    if (input.verdict === 'fail') {
      tx.insertAcceptance(acceptance)
      this.appendAudit(tx, 'batch.acceptance-failed', binding.nativeSessionId, null, {
        batchId: String(batch.batchId), acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified,
      })
      return { batchId: batch.batchId, status: 'awaiting-review', acceptanceId, verdict: 'fail', failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified }
    }
    const snapshots = batch.planId === null ? [] : tx.batchTasks(String(batch.batchId))
    if (batch.planId !== null && snapshots.length === 0) {
      throw new FusionModeError('INVALID_STATE', 'the formal batch has no task snapshot to accept')
    }
    const taskContent: Array<{ readonly taskId: string; readonly contentRevision: number }> = []
    for (const entry of snapshots) {
      const taskId = String(entry.planTaskId)
      const record = tx.planTask(String(batch.planId), taskId)
      if (record === undefined) throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' no longer exists in the plan')
      // The batch evaluated the frozen snapshot. A task whose content changed
      // after that freeze was never implemented or re-verified by this batch, so
      // writing `accepted` onto the new content would grant an unearned state —
      // and a generation newer than the freeze proves the content was edited
      // after the snapshot even when the shape matches again (A→B→A). This
      // guard runs before every status or implementation check: the frozen
      // content mismatch is the authoritative refusal regardless of which
      // progress the revised task happens to carry.
      if (this.batchContentGeneration(tx, record, entry.snapshot, batch) === undefined) {
        throw new FusionModeError(
          'INVALID_STATE',
          'task ' + taskId + ' was revised after batch ' + String(batch.batchId) + ' froze its snapshot; this acceptance judged the frozen content and cannot accept the current content. Define a new batch for the revised task.',
        )
      }
      if (record.contentRevision !== null && record.contentRevision !== undefined) {
        taskContent.push({ taskId, contentRevision: record.contentRevision })
      }
      if (record.status !== 'implemented' && record.status !== 'accepted') {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + record.status + '; a batch cannot be accepted before its work is implemented')
      }
      // The task's status alone never proves the batch implemented the current
      // content: the batch owes an `implemented` progress row of the exact
      // current content generation recorded by this batch's own Sidekick. An
      // already-accepted task additionally needs its acceptance to qualify.
      if (record.status === 'accepted') {
        if (!this.taskAcceptanceQualifies(tx, record)) {
          throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is accepted but its acceptance cannot prove the current content; reopen it for fresh implementation')
        }
      } else if (!this.hasCurrentImplementation(tx, record, batch)) {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' has no implementation record for its current content generation from this batch')
      }
      for (const dependency of entry.snapshot.dependsOn) {
        const inBatch = snapshots.some(other => String(other.planTaskId) === dependency)
        if (inBatch) continue
        const target = tx.planTask(String(batch.planId), dependency)
        if (target === undefined || !this.taskAcceptanceQualifies(tx, target)) {
          throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' depends on ' + dependency + ', which is not accepted yet')
        }
      }
    }
    // Every validation passed: the durable pass names the exact current
    // content generation of each snapshot entry it accepts, so a later
    // semantic edit can never inherit this conclusion silently.
    tx.insertAcceptance({ ...acceptance, taskContent })
    for (const entry of snapshots) {
      const record = tx.planTask(String(batch.planId), String(entry.planTaskId))
      if (record !== undefined && record.status !== 'accepted') tx.updatePlanTaskStatus(String(batch.planId), String(record.planTaskId), 'accepted', record.revision + 1, stamp)
    }
    assertBatchTransition(batch.status, 'accepted')
    tx.updateBatchStatus(batch.batchId, 'accepted', stamp)
    const sidekick = batch.sidekickSessionId
    if (sidekick !== null) {
      const sidekickBinding = tx.bindingBySession(sidekick)
      if (sidekickBinding !== undefined && sidekickBinding.lifecycle !== 'ended') tx.updateRoleBindingIdentity(sidekick, { lifecycle: 'ended', endedAt: stamp })
      const activation = tx.activationBySession(sidekick)
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')) tx.updateActivation(activation.activationId, 'cancelled', stamp)
    }
    const repair = input.repairSupplement
    if (repair !== undefined) {
      if (input.verdict !== 'pass') throw new FusionModeError('INVALID_ARGUMENT', 'a repair supplement is recorded in the same transaction as a passing acceptance, not a failed one')
      this.recordRepairSupplementTx(tx, collaboration, binding, batch, repair, request.operationKey, request.payloadHash, acceptanceId)
    }
    if (batch.planId !== null) this.refreshPlanStatusTx(tx, batch.planId, batch.userTaskId, stamp)
    const current = this.requireCollaboration(tx)
    const next: CollaborationRecord = {
      ...current, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(current.leadSessionId)),
      activeBatchId: String(current.activeBatchId) === String(batch.batchId) ? null : current.activeBatchId,
    }
    this.recordEvent(tx, next, 'batch.accepted', binding.nativeSessionId, null, { batchId: String(batch.batchId), acceptanceId, note: note.length === 0 ? null : note })
    return { batchId: batch.batchId, status: 'accepted', acceptanceId, verdict: 'pass', failedCriteria: [], unverifiedCriteria: [] }
  }

  /** Project one replayed acceptance record. */
  private batchDecisionOf(record: AcceptanceRecord, batchId: BatchId): BatchDecisionOutcome {
    const failed: string[] = []
    const unverified: string[] = []
    for (const result of record.criteria) {
      if (result.result === 'fail') failed.push(result.criterionId)
      if (result.result === 'unverified') unverified.push(result.criterionId)
    }
    return {
      batchId,
      status: record.verdict === 'pass' ? 'accepted' : 'awaiting-review',
      acceptanceId: record.acceptanceId,
      verdict: record.verdict,
      failedCriteria: failed,
      unverifiedCriteria: unverified,
    }
  }

  /**
   * Whether raw work evidence belongs to the exact batch it is cited for — the
   * single attribution rule shared by a new acceptance and the re-validation
   * of a historical one. Sidekick work must carry the exact batch id, its user
   * task and the batch's own native Sidekick session. Same-task Lead work and
   * repair stay trusted through the native Lead session of this domain, either
   * by its exact user task or — for rows recorded before the attribution fix —
   * by having been produced after the user task started.
   * @param evidence - durable evidence row under test.
   * @param batch - batch being judged.
   * @param leadSessionId - native Lead session of the domain.
   * @param taskStart - creation time of the batch's user task, or null.
   * @returns whether the evidence may support the batch's conclusion.
   */
  private evidenceBelongsToBatch(evidence: ToolEvidenceRecord, batch: BatchRecord, leadSessionId: string, taskStart: string | null): boolean {
    if (evidence.sourceRole === 'sidekick') {
      return evidence.batchId !== null && String(evidence.batchId) === String(batch.batchId) &&
        String(evidence.userTaskId ?? '') === String(batch.userTaskId) &&
        batch.sidekickSessionId !== null && String(evidence.nativeSessionId) === String(batch.sidekickSessionId)
    }
    return evidence.sourceRole === 'lead' && String(evidence.nativeSessionId) === leadSessionId &&
      (String(evidence.userTaskId ?? '') === String(batch.userTaskId) ||
        (evidence.userTaskId === null && taskStart !== null && evidence.createdAt >= taskStart))
  }

  /**
   * Whether a plan task still matches the contract one batch froze: the
   * content equals the batch snapshot and the content generation never
   * advanced past the batch's own plan revision — an A→B→A reversion proves
   * the edit even when the shape matches again. A legacy task without a
   * generation can only be checked against the snapshot content itself.
   * @param task - current durable plan task row.
   * @param snapshot - frozen batch snapshot of that task.
   * @param batch - batch being judged.
   * @returns whether the batch may act on this task under its frozen contract.
   */
  private batchContentGeneration(
    tx: FusionTransaction, task: PlanTaskRecord, snapshot: BatchTaskSnapshot, batch: BatchRecord,
  ): number | undefined {
    if (snapshot.taskId !== String(task.planTaskId) || !taskContentMatchesSnapshot(task, snapshot)) return undefined
    if (task.contentRevision != null) return task.contentRevision <= batch.planRevision ? task.contentRevision : undefined
    const frozen = tx.batchRevision(String(batch.batchId), batch.revision)
    if (frozen === undefined || frozen.planRevision !== batch.planRevision) return undefined
    const member = frozen.tasks.find(entry => entry.taskId === snapshot.taskId)
    if (member === undefined || !taskContentMatchesSnapshot(snapshot, member)) return undefined
    return this.legacyBatchContentGeneration(tx, task, frozen, member)
  }

  /** Refuse acceptance evidence that cannot support the conclusion it is attached to. */
  private assertAcceptanceEvidence(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    batch: BatchRecord,
    criteria: readonly CriterionRecord[],
    records: readonly CriterionResultRecord[],
    verdict: 'pass' | 'fail',
  ): void {
    const scope = this.scopeOf(collaboration)
    const batchId = String(batch.batchId)
    const leadSessionId = String(collaboration.leadSessionId)
    const userTask = tx.userTask(String(batch.userTaskId))
    const taskStart = userTask?.createdAt ?? null
    // Re-verification is per criterion: only criteria whose earlier conclusion
    // failed or stayed unverified owe fresh evidence, and unaffected criteria may
    // keep their already valid evidence.
    const boundaries = criterionReverificationBoundaries(tx.acceptancesOfBatch(batchId), 'batch', batchId)
    const reverified = new Set<string>()
    for (const result of records) {
      const boundary = boundaries.get(result.criterionId)
      for (const ref of result.evidenceRefs) {
        const authorized = authorizeRef(ref, 'ev', scope)
        const evidence = tx.toolEvidenceByRefs([authorized.rawId])[0]
        if (evidence === undefined) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' does not exist in this collaboration domain')
        if (evidence.category !== 'work') throw new FusionModeError('INVALID_ARGUMENT', 'evidence ' + ref + ' is a control call, not raw work evidence')
        if (!evidence.originKnown || evidence.causalVerified !== true) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable causal task attribution')
        if (!this.evidenceBelongsToBatch(evidence, batch, leadSessionId, taskStart)) {
          throw new FusionModeError('NOT_AUTHORIZED', 'evidence ' + ref + ' belongs to another user task or batch')
        }
        if (result.result === 'pass') {
          if (evidence.resultStatus !== 'success') throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.resultStatus + ', not a successful tool result')
          if (evidence.completeness === 'unavailable' || evidence.completeness === 'pruned') {
            throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.completeness + ' and cannot prove a pass')
          }
          if (boundary !== undefined &&
            evidenceOccurredAfter(evidence, boundary) &&
            evidenceBelongsToBatchReverification(evidence, batchId, leadSessionId)) {
            reverified.add(result.criterionId)
          }
        } else if (evidence.resultStatus === 'pending' || evidence.resultStatus === 'unknown') {
          throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is still ' + evidence.resultStatus + ' and cannot be used in a conclusion')
        }
      }
    }
    if (verdict === 'pass') {
      const unverified = unverifiedAfterFailure(criteria, records, boundaries, reverified)
      if (unverified.length > 0) {
        throw new FusionModeError(
          'EVIDENCE_UNAVAILABLE',
          'criteria ' + unverified.join(', ') + ' failed an earlier conclusion and still lack their own raw evidence produced after that failure; a pass after a failed batch acceptance cannot reuse pre-failure evidence or another criterion\'s new work as the re-verification',
        )
      }
    }
  }

  /** Recompute one plan's business status after a batch became terminal. */
  private refreshPlanStatusTx(tx: FusionTransaction, planId: string, userTaskId: UserTaskId, stamp: string): void {
    const plan = tx.plan(planId)
    if (plan === undefined) return
    if (plan.status === 'accepted' || plan.status === 'cancelled' || plan.status === 'paused') return
    const open = tx.batches().some(batch => batch.planId === planId && isOpenBatch(batch.status))
    if (open) return
    const tasks = tx.planTasksOf(planId)
    const memo = new Map<string, boolean>()
    if (tasks.length === 0 || !tasks.every(task => isTerminalPlanTaskStatus(task.status) && (task.status !== 'accepted' || this.taskAcceptanceQualifies(tx, task, memo)))) return
    if (plan.status !== 'awaiting-global-review') tx.updatePlanStatus(planId, 'awaiting-global-review', stamp)
    this.appendAudit(tx, 'plan.awaiting-global-review', null, null, { planId, userTaskId })
  }

  /** Abandon one batch and end its Sidekick logical identity. */
  private abandonBatchTx(tx: FusionTransaction, request: AbandonBatchRequest): BatchDecisionOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const batch = tx.batch(request.input.batchId)
    if (batch === undefined) throw new FusionModeError('INVALID_ARGUMENT', `batch ${request.input.batchId} does not exist in this collaboration domain`)
    if (collaboration.pendingHandoffId !== null) throw new FusionModeError('INVALID_STATE', 'a handoff is still pending its safety boundary; resolve it before abandoning the batch')
    if (batch.status === 'active' || batch.status === 'rework') throw new FusionModeError('INVALID_STATE', `batch ${batch.batchId} is ${batch.status}; stop or interrupt the Sidekick before abandoning it`)
    assertBatchTransition(batch.status, 'abandoned')
    const stamp = this.nowIso()
    tx.updateBatchStatus(batch.batchId, 'abandoned', stamp)
    const sidekick = batch.sidekickSessionId
    if (sidekick !== null) {
      const sidekickBinding = tx.bindingBySession(sidekick)
      if (sidekickBinding !== undefined && sidekickBinding.lifecycle !== 'ended') tx.updateRoleBindingIdentity(sidekick, { lifecycle: 'ended', endedAt: stamp })
      const activation = tx.activationBySession(sidekick)
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')) tx.updateActivation(activation.activationId, 'cancelled', stamp)
    }
    for (const continuation of tx.continuationsOfBatch(String(batch.batchId))) {
      if (continuation.state === 'candidate' || continuation.state === 'valid') tx.updateContinuation(String(continuation.continuationId), 'revoked')
    }
    const next: CollaborationRecord = {
      ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      activeBatchId: String(collaboration.activeBatchId) === String(batch.batchId) ? null : collaboration.activeBatchId,
    }
    this.recordEvent(tx, next, 'batch.abandoned', binding.nativeSessionId, null, { batchId: batch.batchId, reason: request.input.reason })
    return { batchId: batch.batchId, status: 'abandoned' }
  }

  // ------------------------------------------------------------ stop

  /** Persist the Stop latch and freeze every conflicting intent. */
  private stopTx(tx: FusionTransaction, leadSessionId: LeadSessionId, reason: string, control?: ControlCommandRequest): StopOutcome {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return { persisted: false, alreadyStopped: false, authority: null, liveActivations: [], failure: 'no collaboration domain' }
    if (collaboration.stopRequested) return { persisted: true, alreadyStopped: true, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    const stamp = this.nowIso()
    if (this.journalControl(tx, 'stop', control, stamp) === 'replay') {
      return { persisted: true, alreadyStopped: true, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    }
    // The permanent Stop reuses the shared withdrawal so Stop, Pause and
    // steering never drift apart on what a withdrawn generation means.
    const liveActivations = this.withdrawGenerationTx(tx, collaboration, 'the user stopped the collaboration', 'stop')
    this.cancelApprovalsTx(tx, 'the user stopped the collaboration')
    const next: CollaborationRecord = {
      ...collaboration, stopRequested: true, stopReason: reason, phase: 'stopped', ownerSessionId: null,
      pauseRequested: false, pauseReason: null,
      epoch: collaboration.epoch + 1, pendingHandoffId: null, reasonCode: 'user-stop',
      convergence: 'cancel-requested', convergenceReason: null,
    }
    const updated = this.recordEvent(tx, next, 'collaboration.stopped', null, null, { reason, epoch: next.epoch, liveActivations: liveActivations.map(activation => String(activation.activationId)) })
    void leadSessionId
    return { persisted: true, alreadyStopped: false, authority: executionAuthorityOf(updated), liveActivations, failure: null }
  }
  // ------------------------------------------------------ user control (M6)

  /**
   * Pause one collaboration domain durably.
   *
   * A Pause is reversible: it withdraws the execution generation, cancels the
   * current native work and keeps the user task, the batch and the Sidekick
   * logical identity. Only a later trusted Resume returns control.
   * @param leadSessionId - domain to pause.
   * @param reason - operator-facing reason retained for audit.
   * @param control - trusted command identity, when the pause came from the control path.
   * @returns the durable outcome and the activations to cancel natively.
   */
  pause(leadSessionId: NativeSessionId, reason: string, control?: ControlCommandRequest): PauseOutcome {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      const outcome = this.store.transaction(lead, tx => this.pauseTx(tx, lead, reason, control))
      this.refresh(lead)
      return outcome
    } catch (error) {
      this.logger?.error('fusion mode: Pause for ' + String(lead) + ' could not be persisted: ' + String(error))
      return {
        persisted: false,
        alreadyPaused: false,
        stopped: false,
        authority: this.authorities.get(String(lead)) ?? null,
        liveActivations: [],
        failure: String(error),
      }
    }
  }

  /**
   * Resume one paused collaboration domain from an explicitly trusted command.
   * @param leadSessionId - domain to resume.
   * @param reason - operator-facing reason retained for audit.
   * @param control - trusted command identity.
   * @returns the durable outcome.
   */
  resume(leadSessionId: NativeSessionId, reason: string, control?: ControlCommandRequest): ResumeOutcome {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      const outcome = this.store.transaction(lead, tx => this.resumeTx(tx, lead, reason, control))
      this.refresh(lead)
      return outcome
    } catch (error) {
      this.logger?.error('fusion mode: Resume for ' + String(lead) + ' failed: ' + String(error))
      return { resumed: false, replayed: false, stopped: false, authority: this.authorities.get(String(lead)) ?? null, reason: String(error) }
    }
  }

  /**
   * Record one trusted user correction and withdraw the current execution generation.
   *
   * A correction never opens a new user task: it belongs to the active one, keeps
   * its identity, invalidates the generation that was running, and leaves the
   * same batch and Sidekick identity resumable. The native cancellation is the
   * caller's job because it must happen outside the transaction.
   * @param observation - trusted user input facts.
   * @returns the steering outcome, or null when the input is not a steering.
   */
  steerUserInput(observation: UserInputObservation): SteeringOutcome | null {
    const lead = brandAs<'LeadSessionId'>(String(observation.leadSessionId))
    try {
      const outcome = this.store.transaction(lead, tx => this.steerUserInputTx(tx, lead, observation))
      if (outcome !== null) this.refresh(lead)
      return outcome
    } catch (error) {
      // A persistence failure is not "this input was not a steering": the caller
      // must withdraw the domain's run-time execution authority instead of falling
      // through to a different interpretation of the user's words.
      this.logger?.error('fusion mode: a steering correction could not be recorded: ' + String(error))
      throw error
    }
  }

  /**
   * Record that the native cancellation of a control action has settled.
   *
   * Settling requires the shared authority predicates: no live activation, no
   * sent-but-unproven effect, and no unresolved identity that a confirmed
   * recovery case has not acknowledged. When unresolved facts remain the
   * convergence is written `uncertain` and a recovery case naming the exact
   * identities is opened after the transaction.
   * @param leadSessionId - domain to settle.
   */
  markConverged(leadSessionId: NativeSessionId): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    let uncertainPhase: CollaborationRecord['phase'] | null = null
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        if (collaboration.convergence !== 'cancel-requested') return
        const authority = recoveryAuthority(tx)
        // A cancellation that has not been observed must not be declared settled:
        // an activation that is still prepared/starting/started may yet produce a
        // native effect.
        if (authority.effective) return
        // A sent effect has no proven outcome yet; an uncertain effect already
        // lost its receipt; an uncertain activation never reported its native
        // end. None may be reported as a settled cancellation: native work
        // ending and an external fact having a known result are different
        // facts, and only the recovery path can resolve the latter.
        const unresolved = (authority.sent ? 1 : 0) + authority.unknown.effects.length + authority.unknown.activations.length
        if (unresolved > 0) {
          const next: CollaborationRecord = {
            ...collaboration,
            convergence: 'uncertain',
            convergenceReason: 'native work ended, but ' + String(unresolved) + ' unresolved native outcome(s) remain',
          }
          this.recordEvent(tx, next, 'control.convergence-uncertain', null, null, { reason: 'unresolved native outcomes' })
          uncertainPhase = collaboration.phase
          return
        }
        const phase: CollaborationRecord['phase'] = collaboration.stopRequested
          ? 'stopped'
          : collaboration.pauseRequested
            ? 'paused'
            : collaboration.phase === 'interrupting'
              ? 'lead-active'
              : collaboration.phase
        const next: CollaborationRecord = {
          ...collaboration,
          phase,
          convergence: 'settled',
          convergenceReason: null,
          ownerSessionId: phase === 'lead-active' ? brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)) : null,
        }
        this.recordEvent(tx, next, 'control.converged', null, null, { phase })
      })
      this.refresh(lead)
    } catch (error) {
      this.logger?.error('fusion mode: could not record a settled control action: ' + String(error))
      return
    }
    // The case records the exact unresolved identities the convergence is
    // waiting on; it is an application follow-up to the durable write, not a
    // part of the convergence decision itself.
    if (uncertainPhase !== null) {
      this.openStartupRecoveryCase(lead, uncertainPhase, ['native cancellation ended with unresolved outcomes'])
    }
  }

  /**
   * Checkpoint the exact native end of an activation a control action withdrew.
   *
   * Called only after the native side authoritatively reported the
   * activation's end (both for a fresh settle and for an activation resumed
   * under a previous process). An `uncertain` activation of a withdrawn
   * generation becomes `cancelled`: the native lifecycle provably ended. This
   * never claims external effects were reversed, and it never settles a sent
   * or unknown effect.
   * @param leadSessionId - domain the activation belongs to.
   * @param activationId - exact activation whose native end was observed.
   * @returns whether the durable checkpoint was applied or proven unnecessary.
   */
  recordWithdrawnActivationEnd(leadSessionId: LeadSessionId, activationId: ActivationId): boolean {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      const applied = this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        const activation = tx.activationById(String(activationId))
        if (collaboration === undefined || activation === undefined) return false
        // Only a withdrawn (earlier-generation) uncertain activation is
        // checkpointed; anything else needs no durable change to converge.
        if (activation.state !== 'uncertain' || activation.epoch >= collaboration.epoch) return true
        const stamp = this.nowIso()
        tx.updateActivation(activation.activationId, 'cancelled', stamp)
        this.appendAudit(tx, 'activation.native-end-observed', activation.nativeSessionId, activation.handoffId, {
          activationId: String(activation.activationId),
          epoch: activation.epoch,
        })
        return true
      })
      if (applied) this.refresh(lead)
      return applied
    } catch (error) {
      this.logger?.error('fusion mode: the observed end of activation ' + String(activationId) + ' could not be checkpointed: ' + String(error))
      return false
    }
  }

  /**
   * Record that a control action could not confirm its native outcome.
   * @param leadSessionId - domain to freeze.
   * @param reason - what could not be confirmed.
   */
  markConvergenceUncertain(leadSessionId: NativeSessionId, reason: string): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        const next: CollaborationRecord = { ...collaboration, convergence: 'uncertain', convergenceReason: reason.slice(0, 500), ownerSessionId: null }
        this.recordEvent(tx, next, 'control.convergence-uncertain', null, null, { reason: reason.slice(0, 200) })
      })
      this.refresh(lead)
    } catch (error) {
      this.logger?.error('fusion mode: could not record an uncertain control outcome: ' + String(error))
    }
  }

  /**
   * Compute the opaque observation token of one approval occurrence.
   *
   * The token binds the exact durable facts a user sees: the occurrence, the
   * operation fingerprint, the activation/batch/user-task association, the
   * source Session and the execution generation. It is not an authorization
   * token; the decision transaction still re-validates every one of those
   * facts, but a client can no longer turn a stale view into a decision about a
   * different operation.
   * @param record - durable approval row.
   * @returns the stable token, or null for a row without an occurrence identity.
   */
  observationTokenOf(record: ApprovalRequestMetadata): string | null {
    if (record.nativeRequestId === null) return null
    return hashPayload({
      approvalId: record.approvalId,
      nativeRequestId: record.nativeRequestId,
      operationFingerprint: record.operationFingerprint,
      epoch: record.epoch,
      activationId: record.activationId === null ? null : String(record.activationId),
      batchId: record.batchId === null ? null : String(record.batchId),
      userTaskId: record.userTaskId === null ? null : String(record.userTaskId),
      sourceSessionId: String(record.sourceSessionId),
      role: record.role,
    })
  }

  /**
   * Persist one native approval request association.
   *
   * The durable result decides what the Host may do next: only a newly created
   * occurrence can open a resolvable native hold. A repeated occurrence is not
   * a second settlement path, a terminal occurrence is never resurrected, and
   * the same occurrence identity with different immutable facts is a conflict.
   * @param record - approval metadata derived from the real native request.
   * @returns the registration outcome the caller must act on.
   */
  recordApprovalRequest(record: ApprovalRequestMetadata): ApprovalRegistrationOutcome {
    const lead = record.leadSessionId
    const outcome = this.store.transaction(lead, tx => {
      const sameId = tx.approval(record.approvalId)
      const existing = record.nativeRequestId === null ? undefined : tx.approvalByNativeRequest(record.nativeRequestId)
      if (sameId !== undefined || existing !== undefined) {
        const row = existing ?? sameId!
        const conflict = row.approvalId !== record.approvalId
          || row.nativeRequestId !== record.nativeRequestId
          || String(row.sourceSessionId) !== String(record.sourceSessionId)
          || row.role !== record.role
          || row.toolName !== record.toolName
          || row.callId !== record.callId
          || row.activationId !== record.activationId
          || row.epoch !== record.epoch
          || row.operationFingerprint !== record.operationFingerprint
          || row.batchId !== record.batchId
          || row.userTaskId !== record.userTaskId
        if (conflict) {
          return {
            registered: false,
            status: 'conflict',
            reason: 'the native approval occurrence is already recorded with different immutable facts',
          } satisfies ApprovalRegistrationOutcome
        }
        if (row.state === 'pending' || row.state === 'resolving') {
          return {
            registered: false,
            status: 'duplicate',
            reason: 'the native approval occurrence already has a durable pending association',
          } satisfies ApprovalRegistrationOutcome
        }
        return {
          registered: false,
          status: 'terminal',
          reason: 'the native approval occurrence is already ' + row.state,
        } satisfies ApprovalRegistrationOutcome
      }
      tx.insertApproval(record)
      this.appendAudit(tx, 'approval.requested', record.sourceSessionId, null, {
        approvalId: record.approvalId,
        toolName: record.toolName,
        epoch: record.epoch,
        operationFingerprint: record.operationFingerprint,
      })
      return { registered: true, status: 'created', reason: null } satisfies ApprovalRegistrationOutcome
    })
    this.refresh(lead)
    return outcome
  }

  /**
   * Validate one user approval decision and move it to its resolving state.
   *
   * The decision is journaled and the approval compared against the exact
   * generation the user was looking at before any native settlement happens.
   * @param request - trusted decision request.
   * @returns whether the caller may settle the native request now.
   */
  beginApprovalDecision(request: ApprovalDecisionRequest): ApprovalDecisionOutcome {
    const lead = request.actor.leadSessionId
    const outcome = this.store.transaction(lead, tx => this.beginApprovalDecisionTx(tx, request))
    this.refresh(lead)
    return outcome
  }

  /**
   * Record the settlement of one approval decision.
   *
   * The durable state follows the native audit outcome, never the mere fact that
   * the user's decision was submitted: a request the native layer cancelled or
   * never answered is not written as `allowed`.
   * @param leadSessionId - domain of the approval.
   * @param approvalId - approval identity.
   * @param state - durable state reached after native settlement.
   * @param detail - bounded settlement facts.
   */
  finishApprovalDecision(leadSessionId: LeadSessionId, approvalId: string, state: ApprovalRequestMetadata['state'], detail: string): void {
    this.store.transaction(leadSessionId, tx => {
      const record = tx.approval(approvalId)
      if (record === undefined) return
      if (record.state === 'allowed' || record.state === 'denied' || record.state === 'cancelled' || record.state === 'expired' || record.state === 'uncertain') return
      const stamp = this.nowIso()
      tx.updateApprovalState(approvalId, state, stamp, record.decisionCommandId, state === 'allowed' || state === 'denied' ? stamp : null)
      this.appendAudit(tx, 'approval.' + state, record.sourceSessionId, null, { approvalId, detail: detail.slice(0, 200) })
    })
    this.refresh(leadSessionId)
  }

  /**
   * Apply the native settlement outcome the approval service itself logged.
   *
   * This is the authoritative terminal write of one approval occurrence: the
   * `approval/decided` audit event carries the outcome the native request
   * actually reached, including `cancelled` and the fail-closed `unavailable`.
   * A row without an occurrence identity is a legacy record and is never
   * rewritten. A terminal row keeps its recorded state (idempotent).
   * @param leadSessionId - domain of the approval.
   * @param nativeRequestId - native approval occurrence identity.
   * @param outcome - outcome the native audit logged.
   * @param detail - bounded settlement facts.
   * @returns the durable state after the write, when the row exists.
   */
  applyApprovalNativeOutcome(
    leadSessionId: LeadSessionId,
    nativeRequestId: string,
    outcome: NativeApprovalOutcome,
    detail: string,
  ): ApprovalRequestMetadata['state'] | undefined {
    const state: ApprovalRequestMetadata['state'] = outcome === 'allowed-once'
      ? 'allowed'
      : outcome === 'rejected'
        ? 'denied'
        : outcome === 'cancelled'
          ? 'cancelled'
          : 'uncertain'
    const result = this.store.transaction(leadSessionId, tx => {
      const record = tx.approvalByNativeRequest(nativeRequestId)
      if (record === undefined) return undefined
      if (record.state === 'allowed' || record.state === 'denied' || record.state === 'cancelled' || record.state === 'expired' || record.state === 'uncertain') return record.state
      const stamp = this.nowIso()
      tx.updateApprovalState(record.approvalId, state, stamp, record.decisionCommandId, state === 'allowed' || state === 'denied' ? stamp : null)
      this.appendAudit(tx, 'approval.' + state, record.sourceSessionId, null, { approvalId: record.approvalId, outcome, detail: detail.slice(0, 200) })
      return state
    })
    this.refresh(leadSessionId)
    return result
  }

  /** Cancel every pending approval association of one domain inside a control transaction. */
  private cancelApprovalsTx(tx: FusionTransaction, reason: string): void {
    const stamp = this.nowIso()
    for (const record of tx.approvalsInState('pending')) {
      tx.updateApprovalState(record.approvalId, 'cancelled', stamp)
      this.appendAudit(tx, 'approval.cancelled', record.sourceSessionId, null, { approvalId: record.approvalId, reason: reason.slice(0, 200) })
    }
    for (const record of tx.approvalsInState('resolving')) {
      tx.updateApprovalState(record.approvalId, 'uncertain', stamp)
    }
  }

  /**
   * Resolve the route a resume must use now.
   *
   * A resume keeps the Native Session but follows the latest legal routing
   * preference: an explicit per-domain override wins, otherwise the activation's
   * durable snapshot does. The activation snapshot stays as audit evidence.
   * @param tx - transaction of the committing resume.
   * @param activation - activation being resumed.
   * @returns the complete route to select before the resumed request.
   */
  private currentResumeRoute(tx: FusionTransaction, activation: ActivationIntentRecord): ModelRoute {
    // A same-batch resume follows the Session's own configuration snapshot. The
    // activation snapshot stays as audit evidence only, and a deployment default
    // changed after the Session was created never reaches it.
    const configured = this.sessionRouteOf(activation.leadSessionId, 'sidekick')
    if (configured !== undefined) return configured
    void tx
    return activation.route
  }

  /**
   * Persist one role's routing preference for later legal requests.
   *
   * The preference is validated by the caller through the native LLM registry;
   * this method only records the accepted selection and an audit fact. It never
   * applies to an in-flight request: the caller selects the route on the live
   * Agent after the transaction, so the next step observes it.
   * @param leadSessionId - domain whose preference is set.
   * @param role - role the preference configures.
   * @param route - complete provider/model selection.
   * @returns the durable preference.
   */
  setRouteOverride(leadSessionId: LeadSessionId, role: 'sidekick', route: Required<Pick<ModelRoute, 'provider' | 'model'>> & Pick<ModelRoute, 'reasoningEffort'>): RouteOverrideRecord {
    const stamp = this.nowIso()
    const record: RouteOverrideRecord = {
      leadSessionId,
      role,
      provider: route.provider,
      model: route.model,
      reasoningEffort: route.reasoningEffort ?? null,
      updatedAt: stamp,
    }
    this.store.transaction(leadSessionId, tx => {
      tx.upsertRouteOverride(record)
      this.appendAudit(tx, 'route.preference-recorded', null, null, { role, route: routeLabel(route) })
    })
    this.refresh(leadSessionId)
    return record
  }

  /**
   * Read one role's durable routing preference.
   * @param leadSessionId - domain key.
   * @param role - configured role.
   * @returns the preference, when one exists.
   */
  routeOverrideOf(leadSessionId: LeadSessionId, role: 'lead' | 'sidekick'): RouteOverrideRecord | undefined {
    return this.store.getRouteOverride(leadSessionId, role)
  }

  /**
   * Open the recovery case of one startup observation, keyed by the fault occurrence.
   *
   * Opening a case appends an audit event and therefore advances the aggregate
   * version, so the pre-open version cannot identify a re-observation. The
   * occurrence identity is the stable set of unresolved facts the pass left
   * behind: unknown effects, uncertain activations, lost approvals and the
   * cancelled batches. Re-running recovery against the same *unresolved* facts
   * reuses the open case; a case that was already confirmed is a finished
   * occurrence and can never become current again. A genuinely new fault gets
   * a fresh occurrence id even when its facts happen to be identical.
   * @param leadSessionId - domain the startup pass froze.
   * @param previousPhase - phase recorded before the pass, for presentation.
   * @param actions - bounded recovery actions, for presentation.
   * @returns the case identity, or null when the domain is gone.
   */
  openStartupRecoveryCase(leadSessionId: LeadSessionId, previousPhase: CollaborationRecord['phase'], actions: readonly string[]): string | null {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    let caseId: string | null = null
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        const stamp = this.nowIso()
        // The unresolved identities the user is asked to judge are read in the
        // same transaction as the case write, so the occurrence can never
        // silently merge a fault that arrived between the read and the insert.
        const unknown = recoveryAuthority(tx).unknown
        const hasFacts = unknown.effects.length + unknown.activations.length > 0
        const facts = {
          phase: collaboration.phase,
          reasonCode: collaboration.reasonCode,
          effects: unknown.effects,
          activations: unknown.activations,
          approvals: tx.approvalsInState('uncertain').map(approval => approval.approvalId).sort(),
          batches: tx.batches().filter(batch => batch.status === 'cancelled').map(batch => String(batch.batchId)).sort(),
        }
        // A fact-bearing occurrence dedupes on the two explicit ID arrays only;
        // a generic observation with no unresolved identities keeps the legacy
        // hash-of-facts identity for explicitly opened cases.
        const factKey = hashPayload({ effects: unknown.effects, activations: unknown.activations })
        const occurrenceKey = hasFacts ? factKey : hashPayload(facts)
        let matched: RecoveryCaseRecord | undefined
        for (const candidate of tx.openRecoveryCases()) {
          const candidateFacts = recoveryFactsOfCase(candidate)
          if (candidateFacts !== null && (hasFacts || candidateFacts.effects.length + candidateFacts.activations.length > 0)) {
            if (hashPayload({ effects: candidateFacts.effects, activations: candidateFacts.activations }) === factKey) {
              if (matched === undefined) matched = candidate
              continue
            }
            // The unresolved identities changed: an older open occurrence is
            // stale and must never absorb the current fault.
            tx.updateRecoveryCase(candidate.caseId, { state: 'superseded', updatedAt: stamp })
            continue
          }
          if (recoveryOccurrenceKeyOf(candidate) === occurrenceKey && matched === undefined) matched = candidate
        }
        if (matched !== undefined) {
          caseId = matched.caseId
          return
        }
        // A fresh occurrence identity. The old hash-of-facts id could not tell a
        // re-observation from a new fault with the same facts; the durable open
        // case is now the idempotency anchor, not the id formula.
        caseId = 'recovery-' + randomUUID().replaceAll('-', '')
        if (tx.recoveryCase(caseId) !== undefined) return
        const created = this.nowIso()
        tx.insertRecoveryCase({
          leadSessionId,
          caseId,
          stateVersion: collaboration.stateVersion,
          phase: previousPhase,
          convergence: 'uncertain',
          reasonCode: 'startup-recovery',
          summaryJson: JSON.stringify({
            previousPhase,
            nextPhase: collaboration.phase,
            actions: actions.slice(0, 20),
            occurrenceKey,
            occurrence: facts,
            nativeHistoryVerification: 'not replayed by the plugin; verify the workspace and the Session history before confirming',
          }),
          state: 'awaiting-user',
          confirmationCommandId: null,
          confirmationNote: null,
          createdAt: created,
          updatedAt: created,
        })
        this.appendAudit(tx, 'recovery.case-opened', null, null, { caseId, reasonCode: 'startup-recovery' })
      })
      this.refresh(lead)
      return caseId
    } catch (error) {
      this.logger?.error('fusion mode: a recovery case could not be recorded for ' + String(leadSessionId) + ': ' + String(error))
      return null
    }
  }

  /**
   * Open one conservative recovery case from a startup observation.
   *
   * A case is a failure occurrence, not a property of the Lead Session: a second
   * independent fault on the same Lead must open a second case even when its
   * aggregate version and reason code match an earlier one. Re-observation of
   * the same unresolved fault is handled by {@link openStartupRecoveryCase}
   * before this insert; this method never reuses a different case id.
   * @param record - recovery case facts.
   * @returns the case identity this observation now belongs to.
   */
  openRecoveryCase(record: RecoveryCaseRecord): string {
    const lead = brandAs<'LeadSessionId'>(record.leadSessionId)
    this.store.transaction(lead, tx => {
      if (tx.recoveryCase(record.caseId) !== undefined) return
      tx.insertRecoveryCase(record)
      this.appendAudit(tx, 'recovery.case-opened', null, null, { caseId: record.caseId, reasonCode: record.reasonCode })
    })
    this.refresh(lead)
    return record.caseId
  }

  /**
   * Confirm one open recovery case from an explicitly trusted user command.
   * @param request - trusted confirmation request.
   * @returns whether the case was confirmed by this call.
   */
  confirmRecovery(request: RecoveryConfirmationRequest): RecoveryConfirmationOutcome {
    const lead = request.actor.leadSessionId
    const outcome = this.store.transaction(lead, tx => this.confirmRecoveryTx(tx, request))
    this.refresh(lead)
    return outcome
  }

  /**
   * Record one Runtime observation or intervention.
   * @param request - objective observation facts.
   * @returns the intervention identity.
   */
  recordRuntimeObservation(request: RuntimeObservationRequest): string {
    const interventionId = this.generateId('intv')
    this.store.transaction(request.leadSessionId, tx => {
      tx.insertIntervention({
        leadSessionId: String(request.leadSessionId),
        interventionId,
        fault: request.fault,
        scopeKey: request.scopeKey,
        triggerJson: JSON.stringify(request.trigger).slice(0, 4000),
        action: request.action,
        state: 'recorded',
        createdAt: this.nowIso(),
      })
      this.appendAudit(tx, 'runtime.intervention', null, null, { fault: request.fault, action: request.action, interventionId })
    })
    return interventionId
  }

  /** Journal one control command and decide whether this call may act. */
  private journalControl(tx: FusionTransaction, kind: ControlCommandRecord['kind'], control: ControlCommandRequest | undefined, stamp: string): 'apply' | 'replay' {
    if (control === undefined) return 'apply'
    const existing = tx.controlCommand(control.commandId)
    if (existing !== undefined) {
      if (existing.payloadHash !== control.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the control command ' + control.commandId + ' was already recorded with a different payload')
      }
      return 'replay'
    }
    const collaboration = tx.collaboration()
    tx.insertControlCommand({
      leadSessionId: String(collaboration?.leadSessionId ?? ''),
      commandId: control.commandId,
      kind,
      payloadHash: control.payloadHash,
      state: 'accepted',
      reasonCode: null,
      message: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    return 'apply'
  }

  /** Persist one Pause latch and withdraw the running generation. */
  private pauseTx(tx: FusionTransaction, leadSessionId: LeadSessionId, reason: string, control?: ControlCommandRequest): PauseOutcome {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return { persisted: false, alreadyPaused: false, stopped: false, authority: null, liveActivations: [], failure: 'no collaboration domain' }
    if (collaboration.stopRequested) return { persisted: false, alreadyPaused: false, stopped: true, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: 'the collaboration domain is stopped' }
    if (collaboration.pauseRequested) return { persisted: true, alreadyPaused: true, stopped: false, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    const stamp = this.nowIso()
    if (this.journalControl(tx, 'pause', control, stamp) === 'replay') {
      return { persisted: true, alreadyPaused: true, stopped: false, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    }
    const liveActivations = this.withdrawGenerationTx(tx, collaboration, 'the user paused the collaboration', 'pause')
    this.cancelApprovalsTx(tx, 'the user paused the collaboration')
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'paused',
      pauseRequested: true,
      pauseReason: reason,
      ownerSessionId: null,
      epoch: collaboration.epoch + 1,
      convergence: 'cancel-requested',
      convergenceReason: null,
      pendingHandoffId: null,
      reasonCode: 'user-pause',
    }
    const updated = this.recordEvent(tx, next, 'collaboration.paused', null, null, { reason, liveActivations: liveActivations.map(entry => String(entry.activationId)) })
    return { persisted: true, alreadyPaused: false, stopped: false, authority: executionAuthorityOf(updated), liveActivations, failure: null }
  }

  /** Return one paused domain to the Lead without creating a task or an Agent. */
  private resumeTx(tx: FusionTransaction, leadSessionId: LeadSessionId, reason: string, control?: ControlCommandRequest): ResumeOutcome {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return { resumed: false, replayed: false, stopped: false, authority: null, reason: 'no collaboration domain' }
    if (collaboration.stopRequested) return { resumed: false, replayed: false, stopped: true, authority: executionAuthorityOf(collaboration), reason: 'a stopped collaboration domain cannot be resumed' }
    const stamp = this.nowIso()
    if (control !== undefined) {
      const existing = tx.controlCommand(control.commandId)
      if (existing !== undefined && existing.payloadHash !== control.payloadHash) throw new FusionModeError('CONFLICT', 'the control command ' + control.commandId + ' was already recorded with a different payload')
      if (existing !== undefined) {
        // A replayed Resume reports the recorded wake-up, never a second
        // delivery: only a confirmed interrupt receipt may claim the domain
        // was resumed. A wake-up that was never needed (no interrupt effect)
        // or that was confirmed replays as resumed; pending, failed and
        // uncertain outcomes report honestly without a duplicate wake.
        const wake = tx.effectByOperationKey(deriveEffectKey('resume-control:' + control.commandId, 'interrupt'))
        if (wake === undefined || wake.state === 'confirmed') {
          return { resumed: true, replayed: true, stopped: false, authority: executionAuthorityOf(collaboration), reason: null }
        }
        return {
          resumed: false,
          replayed: true,
          stopped: false,
          authority: executionAuthorityOf(collaboration),
          reason: 'the recorded resume wake-up ' + (wake.state === 'failed' ? 'was never delivered' : 'has no proven outcome (' + wake.state + ')') + '; the domain is not reported resumed',
        }
      }
    }
    // Defensive authority check. Resume starts a new execution generation, so
    // no unresolved native fact of the withdrawn one may remain. The durable
    // facts are read here instead of trusting the convergence flag: a startup
    // pass, a stale status or a failed persistence could each have left that
    // flag more optimistic than the real journal.
    const denial = this.resumeDenial(tx, collaboration)
    if (denial !== null) {
      return { resumed: false, replayed: false, stopped: false, authority: executionAuthorityOf(collaboration), reason: denial }
    }
    this.journalControl(tx, 'resume', control, stamp)
    const phase: CollaborationRecord['phase'] = collaboration.activeUserTaskId === null ? 'idle' : 'lead-active'
    const next: CollaborationRecord = {
      ...collaboration,
      phase,
      pauseRequested: false,
      pauseReason: null,
      ownerSessionId: phase === 'lead-active' ? brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)) : null,
      epoch: collaboration.epoch + 1,
      convergence: 'settled',
      convergenceReason: null,
      reasonCode: null,
    }
    let delivery = undefined
    if (phase === 'lead-active') {
      const batch = collaboration.activeBatchId === null ? undefined : tx.batch(String(collaboration.activeBatchId))
      const sidekickText = batch?.sidekickSessionId === null || batch?.sidekickSessionId === undefined ? 'the retained Sidekick' : 'Sidekick Session ' + String(batch.sidekickSessionId)
      const text = [
        'The user resumed the paused Fusion collaboration. This is trusted control state, not work output.',
        '- The prior execution generation and every pending approval in it were withdrawn; never replay those operations or reuse those approval identities.',
        '- Batch ' + String(collaboration.activeBatchId ?? 'unknown') + ' and its user task remain open; ' + sidekickText + ' remains the retained logical executor of the interrupted batch.',
        '- Decide the next legal action now: continue the same batch through a legal same-batch resume/rework handoff, or use a legal abandonment path. Do not create a duplicate user task.',
      ].join('\n')
      const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
      const operationKey = brandAs<'OperationKey'>('resume-control:' + (control?.commandId ?? this.generateId('resume-control')))
      tx.insertHandoff({
        leadSessionId: collaboration.leadSessionId,
        handoffId,
        operationKey,
        sourceSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
        sourceRole: 'lead',
        kind: 'interrupt',
        targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
        userTaskId: collaboration.activeUserTaskId,
        batchId: collaboration.activeBatchId,
        epoch: next.epoch,
        strategy: 'fresh',
        payloadHash: control?.payloadHash ?? hashPayload({ resume: String(collaboration.leadSessionId), epoch: next.epoch }),
        message: text,
        communicationRefs: [],
        selectedEvidenceRefs: [],
        requestedStrategy: 'fresh',
        effectiveStrategy: 'fresh',
        fallbackReason: null,
        contextSnapshotId: null,
        selectedRepairIds: [],
        phase: 'committed',
        activationId: null,
        continuationId: null,
        reason,
        createdAt: stamp,
        updatedAt: stamp,
      })
      const handoff = tx.handoff(handoffId)!
      const effect = this.insertEffect(tx, next, null, handoff, 'interrupt', next.epoch, text)
      delivery = {
        kind: 'deliver-resume' as const,
        leadSessionId: collaboration.leadSessionId,
        effectId: effect.effectId,
        handoffId,
        expectedEpoch: next.epoch,
        batchId: collaboration.activeBatchId,
        text,
      }
    }
    const updated = this.recordEvent(tx, next, 'collaboration.resumed', null, null, { reason })
    return { resumed: true, replayed: false, stopped: false, authority: executionAuthorityOf(updated), reason: null, ...delivery === undefined ? {} : { delivery } }
  }

  /**
   * The shared durable-fact reason a Resume must be refused, or null.
   *
   * Physical Stop outranks everything; the domain must be paused; the
   * withdrawn generation must have converged; and no live or unresolved
   * native fact may remain — live activations, a sent effect without a
   * proven outcome, or unresolved identities not acknowledged by a confirmed
   * recovery case each refuse the wake-up.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @returns the refusal reason, or null when the facts admit a Resume.
   */
  private resumeDenial(tx: FusionTransaction, collaboration: CollaborationRecord): string | null {
    if (collaboration.stopRequested) return 'a stopped collaboration domain cannot be resumed'
    if (!collaboration.pauseRequested) return 'the collaboration domain is not paused'
    // Resume starts a new execution generation, so the withdrawn one must have
    // really converged: `cancel-requested` still has live native work, and an
    // `uncertain` convergence means the cancellation outcome is unproven.
    if (collaboration.convergence !== 'settled') {
      return 'the native cancellation has not converged (' + collaboration.convergence + '); Resume is refused until it is observed'
    }
    const authority = recoveryAuthority(tx)
    if (authority.effective) return 'an activation of the withdrawn generation is still effective; Resume is refused'
    const unresolved = (authority.sent ? 1 : 0) + authority.unknown.effects.length + authority.unknown.activations.length
    if (unresolved > 0) {
      return 'unknown native outcomes of the withdrawn generation remain unresolved (' + String(unresolved) + '); confirm the recovery case before resuming'
    }
    return null
  }

  /**
   * Report whether the durable facts of one domain currently admit a Resume.
   *
   * Consults exactly the facts {@link resumeTx} consults inside a transaction;
   * a storage failure is reported as false rather than admitting on doubt.
   * @param leadSessionId - domain to consult.
   * @returns false whenever any durable fact refuses the wake-up.
   */
  resumeAdmissionOf(leadSessionId: NativeSessionId): boolean {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      return this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return false
        return this.resumeDenial(tx, collaboration) === null
      })
    } catch {
      return false
    }
  }

  /**
   * Withdraw the running execution generation of one control action.
   *
   * Everything that could still produce a business effect is settled here in
   * one short transaction: uncommitted handoffs are rejected, prepared or
   * starting activations are cancelled, an already started activation becomes
   * uncertain because its native outcome cannot be proven from state, open
   * batches become interrupted, and Sidekick identities are retained rather
   * than ended so a same-batch revision can still resume them.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @param reason - operator-facing reason recorded on each settlement.
   * @param actor - control action that withdrew the generation.
   * @returns the activations the host must cancel natively.
   */
  private withdrawGenerationTx(tx: FusionTransaction, collaboration: CollaborationRecord, reason: string, actor: 'stop' | 'pause' | 'steering'): readonly StoppedActivation[] {
    const stamp = this.nowIso()
    const liveActivations: StoppedActivation[] = []
    for (const handoff of tx.handoffsInPhase('prepared')) {
      tx.updateHandoff({ ...handoff, phase: 'rejected', reason, updatedAt: stamp })
      if (handoff.activationId !== null) tx.updateActivation(String(handoff.activationId), 'cancelled', stamp)
      if (handoff.continuationId !== null && actor === 'stop') tx.updateContinuation(String(handoff.continuationId), 'revoked')
    }
    for (const handoff of tx.handoffsInPhase('committed')) {
      const phase = handoff.kind === 'complete' || handoff.kind === 'escalate' ? 'cancelled' as const : 'uncertain' as const
      tx.updateHandoff({ ...handoff, phase, reason, updatedAt: stamp })
    }
    for (const activation of tx.activations()) {
      if (activation.state === 'prepared' || activation.state === 'starting') {
        tx.updateActivation(activation.activationId, 'cancelled', stamp)
        liveActivations.push({ activationId: activation.activationId, sessionId: activation.nativeSessionId })
      } else if (activation.state === 'started') {
        tx.updateActivation(activation.activationId, 'uncertain', stamp)
        liveActivations.push({ activationId: activation.activationId, sessionId: activation.nativeSessionId })
      }
    }
    for (const binding of tx.bindings()) {
      if (binding.role !== 'sidekick' || binding.lifecycle === 'ended') continue
      if (actor === 'stop') tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
      else tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', endedAt: null })
    }
    for (const batch of tx.batches()) {
      if (!isOpenBatch(batch.status)) continue
      if (actor === 'stop') {
        tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
        continue
      }
      if (batch.status === 'active' || batch.status === 'rework' || batch.status === 'delegating') {
        tx.updateBatchStatus(batch.batchId, 'interrupted', stamp)
      }
    }
    if (actor === 'stop') {
      for (const continuation of tx.continuations()) {
        if (continuation.state === 'candidate' || continuation.state === 'valid') tx.updateContinuation(continuation.continuationId, 'revoked')
      }
    }
    for (const effect of tx.effectsInState('intended')) tx.updateEffect(effect.effectId, 'failed', null, reason + ' before the effect was sent', stamp)
    for (const effect of tx.effectsInState('sent')) tx.updateEffect(effect.effectId, 'uncertain', null, reason + ' while the native effect was in flight', stamp)
    return liveActivations
  }

  /** Persist one steering correction and withdraw the generation it invalidates. */
  private steerUserInputTx(tx: FusionTransaction, leadSessionId: LeadSessionId, observation: UserInputObservation): SteeringOutcome | null {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return null
    if (collaboration.stopRequested || collaboration.pauseRequested) return null
    const activeId = collaboration.activeUserTaskId
    if (activeId === null) return null
    const task = tx.userTask(String(activeId))
    if (task === undefined || task.status !== 'active') return null
    const steerable: readonly ExecutionPhase[] = ['sidekick-active', 'waiting-approval', 'handoff-pending']
    if (!steerable.includes(collaboration.phase)) return null
    const stamp = this.nowIso()
    const existing = tx.steeringOfTask(String(activeId))
    const steeringId = this.generateId('steer')
    const text = observation.text.slice(0, FUSION_BUDGET.communicationBytes)
    tx.insertSteering({
      leadSessionId: String(leadSessionId),
      steeringId,
      userTaskId: String(activeId),
      ordinal: existing.length + 1,
      textHash: hashPayload({ steering: text }),
      text,
      state: 'recorded',
      epoch: collaboration.epoch,
      createdAt: stamp,
    })
    const liveActivations = this.withdrawGenerationTx(tx, collaboration, 'the user corrected the running work', 'steering')
    // A correction while an approval wait is open supersedes that decision: the
    // held approval is withdrawn with the generation instead of staying pending.
    this.cancelApprovalsTx(tx, 'the user corrected the request while an approval was pending')
    const batchId = collaboration.activeBatchId
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'interrupting',
      ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      epoch: collaboration.epoch + 1,
      convergence: 'cancel-requested',
      convergenceReason: 'steering',
      pendingHandoffId: null,
      activeBatchId: batchId,
      reasonCode: 'user-steering',
    }
    this.recordEvent(tx, next, 'user-task.steering', observation.sessionId, null, {
      userTaskId: String(activeId),
      steeringId,
      ordinal: existing.length + 1,
      liveActivations: liveActivations.map(entry => String(entry.activationId)),
    })
    return {
      steeringId,
      userTaskId: activeId,
      ordinal: existing.length + 1,
      previousEpoch: collaboration.epoch,
      epoch: next.epoch,
      liveActivations,
      openedTask: false,
    }
  }

  /** Validate one approval decision before its native settlement. */
  private beginApprovalDecisionTx(tx: FusionTransaction, request: ApprovalDecisionRequest): ApprovalDecisionOutcome {
    const { collaboration } = this.validateControlActor(tx, request.actor)
    const record = tx.approval(request.approvalId)
    if (record === undefined) {
      return { settle: false, replayed: false, state: 'cancelled', reason: 'the approval does not belong to this collaboration domain' }
    }
    // A decision targets exactly one native occurrence. A row recorded before
    // the occurrence identity existed has no provable identity and is never
    // decided; neither is a decision that names a different occurrence.
    if (record.nativeRequestId === null) {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval has no native occurrence identity and can never be decided' }
    }
    if (record.nativeRequestId !== request.nativeRequestId) {
      return { settle: false, replayed: false, state: record.state, reason: 'the decision targets a different approval occurrence' }
    }
    const stamp = this.nowIso()
    const existingCommand = tx.controlCommand(request.command.commandId)
    if (existingCommand !== undefined && existingCommand.payloadHash !== request.command.payloadHash) {
      throw new FusionModeError('CONFLICT', 'the control command ' + request.command.commandId + ' was already recorded with a different payload')
    }
    if (existingCommand !== undefined) {
      const settled = record.state === 'allowed' || record.state === 'denied'
      return { settle: false, replayed: settled, state: record.state, reason: settled ? null : 'this approval decision is already being applied' }
    }
    if (record.state === 'allowed' || record.state === 'denied') {
      return { settle: false, replayed: true, state: record.state, reason: 'the approval was already decided' }
    }
    if (record.state !== 'pending') {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval is ' + record.state + ' and can no longer be decided' }
    }
    if (request.expectedState !== 'pending') {
      return { settle: false, replayed: false, state: record.state, reason: 'the decision targets a stale approval state' }
    }
    if (request.expectedEpoch !== record.epoch || record.epoch !== collaboration.epoch) {
      return { settle: false, replayed: false, state: record.state, reason: 'the decision targets a stale execution generation' }
    }
    if (String(record.role) !== 'sidekick') {
      return { settle: false, replayed: false, state: record.state, reason: 'only a Sidekick approval may be decided through this channel' }
    }
    // The decision must carry the exact observation the user saw. The token is
    // recomputed from the durable row; a decision built from a different
    // occurrence, operation, activation or generation can never match.
    const observationToken = this.observationTokenOf(record)
    if (observationToken === null || request.observationToken !== observationToken) {
      return { settle: false, replayed: false, state: record.state, reason: 'the decision does not carry the observation of this approval occurrence' }
    }
    if (collaboration.stopRequested || collaboration.pauseRequested || isFrozenPhase(collaboration.phase)) {
      return { settle: false, replayed: false, state: record.state, reason: 'the collaboration domain does not admit a decision' }
    }
    // The durable approval is decidable only while the exact Sidekick
    // generation that asked is still the live owner of an open batch inside an
    // active user task. A withdrawn, retained or ended Sidekick cannot be
    // re-authorized by a stale approval row.
    if (record.activationId === null || record.batchId === null || record.userTaskId === null) {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval has no complete activation/batch/user-task association' }
    }
    const binding = tx.bindingBySession(record.sourceSessionId)
    if (binding === undefined || binding.role !== 'sidekick' || binding.lifecycle !== 'live') {
      return { settle: false, replayed: false, state: record.state, reason: 'the asking Sidekick is not live' }
    }
    if (binding.activationId === null || String(binding.activationId) !== String(record.activationId)) {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval belongs to a different activation than the live Sidekick' }
    }
    const activation = tx.activationById(String(record.activationId))
    if (activation === undefined || activation.state !== 'started' || activation.epoch !== collaboration.epoch) {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval activation is no longer an effective generation' }
    }
    const batch = tx.batch(String(record.batchId))
    if (batch === undefined || !isOpenBatch(batch.status)) {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval batch is no longer open' }
    }
    const task = tx.userTask(String(record.userTaskId))
    if (task === undefined || task.status !== 'active') {
      return { settle: false, replayed: false, state: record.state, reason: 'the approval user task is no longer active' }
    }
    if (collaboration.phase !== 'sidekick-active' && collaboration.phase !== 'waiting-approval') {
      return { settle: false, replayed: false, state: record.state, reason: 'the collaboration domain does not admit a Sidekick approval decision' }
    }
    this.journalControl(tx, 'approval-decision', request.command, stamp)
    tx.updateApprovalState(record.approvalId, 'resolving', stamp, request.command.commandId, null)
    this.appendAudit(tx, 'approval.resolving', record.sourceSessionId, null, {
      approvalId: record.approvalId,
      decision: request.decision,
      commandId: request.command.commandId,
      note: request.note === undefined ? null : request.note.slice(0, 200),
    })
    return { settle: true, replayed: false, state: 'resolving', reason: null }
  }

  /** Confirm one open recovery case and return the domain to a legal generation. */
  private confirmRecoveryTx(tx: FusionTransaction, request: RecoveryConfirmationRequest): RecoveryConfirmationOutcome {
    const { collaboration } = this.validateControlActor(tx, request.actor)
    const record = tx.recoveryCase(request.caseId)
    if (record === undefined) return { confirmed: false, replayed: false, reason: 'the recovery case does not belong to this collaboration domain' }
    const stamp = this.nowIso()
    // A permanent Stop outranks every recovery path, including a replay of a
    // confirmation that was already applied before the Stop.
    if (collaboration.stopRequested) return { confirmed: false, replayed: false, reason: 'a stopped collaboration domain is never resumed by a recovery confirmation' }
    const existingCommand = tx.controlCommand(request.command.commandId)
    if (existingCommand !== undefined && existingCommand.payloadHash !== request.command.payloadHash) {
      throw new FusionModeError('CONFLICT', 'the control command ' + request.command.commandId + ' was already recorded with a different payload')
    }
    if (existingCommand !== undefined) return { confirmed: record.state === 'confirmed', replayed: true, reason: null }
    // A new confirmation of an already confirmed occurrence is late: the case
    // was judged against its own observed version. Only the recorded command
    // replays; a fresh user action must not be reported as a second success.
    if (record.state === 'confirmed') {
      return { confirmed: false, replayed: true, reason: 'the recovery case was already confirmed by an earlier decision' }
    }
    if (record.state !== 'open' && record.state !== 'awaiting-user') return { confirmed: false, replayed: false, reason: 'the recovery case is ' + record.state }
    if (!Number.isInteger(request.expectedStateVersion) || request.expectedStateVersion <= 0) {
      return { confirmed: false, replayed: false, reason: 'the confirmation must carry the aggregate version the user observed' }
    }
    if (request.expectedStateVersion !== collaboration.stateVersion) {
      return { confirmed: false, replayed: false, reason: 'the confirmation targets a stale aggregate version; reload the domain state and confirm again' }
    }
    if (record.stateVersion > request.expectedStateVersion) {
      return { confirmed: false, replayed: false, reason: 'the recovery case was opened against a newer aggregate version than the user observed' }
    }
    // Live native work outranks a confirmation: a sent effect or an effective
    // activation can still change the unresolved set the user judged.
    const current = recoveryAuthority(tx)
    if (current.effective || current.sent) {
      return { confirmed: false, replayed: false, reason: 'the collaboration domain still has live native work; confirm the recovery case only after it ends' }
    }
    const unresolved = current.unknown.effects.length + current.unknown.activations.length
    if (unresolved > 0) {
      // The user may only acknowledge the exact identities this case names. A
      // case whose facts cannot be read — or that names a different unresolved
      // set — never authorizes the acknowledgement.
      const caseFacts = recoveryFactsOfCase(record)
      if (caseFacts === null || hashPayload(caseFacts) !== hashPayload(current.unknown)) {
        return { confirmed: false, replayed: false, reason: 'the recovery case does not name the exact unresolved facts currently durable; reload the domain state and confirm again' }
      }
    }
    this.journalControl(tx, 'recover', request.command, stamp)
    tx.updateRecoveryCase(record.caseId, {
      state: 'confirmed',
      updatedAt: stamp,
      confirmationCommandId: request.command.commandId,
      confirmationNote: request.note.slice(0, 500),
    })
    const phase: CollaborationRecord['phase'] = collaboration.activeUserTaskId === null ? 'idle' : 'lead-active'
    // Confirming a case authorizes the user's own acknowledgement of the facts.
    // It does NOT prove that an unknown native effect converged, so the domain
    // keeps its honest `uncertain` convergence while unknown facts remain; what
    // changes is that those facts are now *acknowledged*, which is what lets a
    // later legal generation settle without silently erasing them. Converting
    // them here is also what keeps a second restart from re-freezing the domain
    // and opening a duplicate case for an occurrence the user already resolved.
    // Only the uncertain effect identities this case itself names may change
    // state; anything it does not name stays honestly uncertain.
    const acknowledgedEffects: string[] = []
    for (const effectId of recoveryFactsOfCase(record)?.effects ?? []) {
      const effect = tx.effect(effectId)
      if (effect !== undefined && effect.state === 'uncertain') {
        tx.updateEffect(effect.effectId, 'acknowledged', effect.nativeReceipt, 'the user acknowledged an unknown native outcome; it is not proven converged', stamp)
        acknowledgedEffects.push(String(effect.effectId))
      }
    }
    // Acknowledging an effect settles the decision, not the native fact. An
    // Activation frozen at restart is an unresolved native fact of its own (it
    // was started and never reported its end), and the user cannot prove it
    // either, so the two sets are counted separately and neither may be
    // dropped: an activation-only case must stay honestly uncertain.
    const unknownActivations = tx.activations().filter(activation => activation.state === 'uncertain').length
    const unknown = acknowledgedEffects.length + unknownActivations + tx.effectsInState('uncertain').length
    const convergence: CollaborationRecord['convergence'] = unknown > 0 ? 'uncertain' : 'settled'
    const next: CollaborationRecord = {
      ...collaboration,
      phase,
      ownerSessionId: phase === 'lead-active' ? brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)) : null,
      pauseRequested: false,
      pauseReason: null,
      epoch: collaboration.epoch + 1,
      convergence,
      convergenceReason: unknown > 0 ? 'user acknowledged an unknown native outcome; it is not proven converged' : null,
      reasonCode: unknown > 0 ? 'user-accepted-unknown-effects' : null,
    }
    this.recordEvent(tx, next, 'recovery.confirmed', request.actor.sessionId, null, { caseId: record.caseId, unknownEffects: acknowledgedEffects.length, unknownActivations })
    return { confirmed: true, replayed: false, reason: null }
  }


  // ---------------------------------------------------- scoped reads

  /** Resolve the reference scope of one domain. */
  private scopeOf(collaboration: CollaborationRecord): ReferenceScope {
    return referenceScopeOf(String(collaboration.leadSessionId))
  }

  /**
   * Validate one trusted reader of this domain.
   *
   * Reading is not a business write, so it does not require the caller to own
   * the domain; it does require a durable binding in this domain, a current
   * generation, and a domain that is neither stopped nor frozen on an unknown
   * native outcome.
   * @param tx - domain transaction.
   * @param actor - trusted caller.
   * @returns the aggregate and the caller's binding.
   */
  private validateReader(tx: FusionTransaction, actor: TrustedActor): { readonly collaboration: CollaborationRecord; readonly binding: RoleBindingRecord } {
    const collaboration = this.requireCollaboration(tx)
    const binding = this.actorBinding(tx, actor, collaboration)
    if (collaboration.stopRequested) {
      throw new FusionModeError('STOPPED', 'the collaboration domain is stopped and no task decision has selected a new generation')
    }
    if (collaboration.phase === 'uncertain') {
      throw new FusionModeError('UNCERTAIN_EFFECT', 'the collaboration domain is frozen on an unknown native outcome; resolve it before querying')
    }
    return { collaboration, binding }
  }

  /**
   * Search the communication pool of this domain.
   * @param actor - trusted caller.
   * @param input - bounded filters and page request.
   * @returns one page of records in ascending domain sequence.
   */
  async searchCommunications(actor: TrustedActor, input: CommunicationSearchInput): Promise<CommunicationSearchOutput> {
    return this.queue.run(actor.leadSessionId, () => this.store.transaction(actor.leadSessionId, (tx) => {
      const { collaboration } = this.validateReader(tx, actor)
      const scope = this.scopeOf(collaboration)
      const limit = resolveSearchLimit(input.limit)
      const filter = filterFingerprint([input.query, input.batchId, input.userTaskId, input.sourceRole])
      const order = 'communication-seq'
      let afterSeq = 0
      if (input.cursor !== undefined && input.cursor.length > 0) {
        const cursor = decodeCursor(input.cursor)
        if (cursor === null) throw new FusionModeError('INVALID_ARGUMENT', 'the cursor is malformed')
        if (cursor.scopeTag !== scope.scopeTag) throw new FusionModeError('NOT_AUTHORIZED', 'the cursor was minted by another collaboration domain')
        if (cursor.filter !== filter || cursor.order !== order) throw new FusionModeError('INVALID_ARGUMENT', 'the cursor belongs to a different query')
        afterSeq = cursor.position.primary
      }
      const rows = tx.communicationPage({
        ...input.query === undefined ? {} : { query: input.query },
        ...input.batchId === undefined ? {} : { batchId: input.batchId },
        ...input.userTaskId === undefined ? {} : { userTaskId: input.userTaskId },
        ...input.sourceRole === undefined ? {} : { sourceRole: input.sourceRole },
        afterSeq,
        limit: limit + 1,
      })
      const records: CommunicationRecordView[] = []
      for (const record of rows) records.push(this.communicationView(scope, record, false))
      return this.fitPage(records, limit, kept => communicationPageCursor(scope, filter, order, kept))
    }))
  }

  /**
   * Read named communication records of this domain.
   * @param actor - trusted caller.
   * @param refs - scoped references to read.
   * @returns the records that exist, in request order.
   */
  async queryCommunications(actor: TrustedActor, refs: readonly string[]): Promise<CommunicationQueryOutput> {
    return this.queue.run(actor.leadSessionId, () => this.store.transaction(actor.leadSessionId, (tx) => {
      const { collaboration } = this.validateReader(tx, actor)
      const scope = this.scopeOf(collaboration)
      if (refs.length > FUSION_BUDGET.queryRefsMax) {
        throw new FusionModeError('EVIDENCE_BUDGET_EXCEEDED', 'at most ' + String(FUSION_BUDGET.queryRefsMax) + ' references may be read at once')
      }
      const authorized = authorizeRefs(refs, 'comm', scope)
      const found = new Map(tx.communicationsByRefs(authorized.map(ref => ref.rawId)).map(record => [String(record.recordId), record] as const))
      const records: CommunicationRecordView[] = []
      for (const ref of authorized) {
        const record = found.get(ref.rawId)
        if (record === undefined) {
          if (classifyMissOf(ref)) continue
          throw new FusionModeError('NOT_AUTHORIZED', 'the reference cannot be proven to belong to this collaboration domain')
        }
        records.push(this.communicationView(scope, record, true))
      }
      this.assertResponseBudget(records)
      return { records }
    }))
  }

  /**
   * Search the raw tool evidence index of this domain.
   * @param actor - trusted caller.
   * @param input - bounded filters and page request.
   * @returns one page of evidence hits.
   */
  async searchToolCalls(actor: TrustedActor, input: ToolEvidenceSearchInput): Promise<ToolEvidenceSearchOutput> {
    return this.queue.run(actor.leadSessionId, () => this.store.transaction(actor.leadSessionId, (tx) => {
      const { collaboration } = this.validateReader(tx, actor)
      const scope = this.scopeOf(collaboration)
      const limit = resolveSearchLimit(input.limit)
      const filter = filterFingerprint([input.query, input.toolName, input.status, input.batchId, input.sourceRole])
      const order = 'evidence-occurrence'
      let afterSeq = 0
      let afterEvidenceId = ''
      if (input.cursor !== undefined && input.cursor.length > 0) {
        const cursor = decodeCursor(input.cursor)
        if (cursor === null) throw new FusionModeError('INVALID_ARGUMENT', 'the cursor is malformed')
        if (cursor.scopeTag !== scope.scopeTag) throw new FusionModeError('NOT_AUTHORIZED', 'the cursor was minted by another collaboration domain')
        if (cursor.filter !== filter || cursor.order !== order) throw new FusionModeError('INVALID_ARGUMENT', 'the cursor belongs to a different query')
        afterSeq = cursor.position.primary
        afterEvidenceId = cursor.position.secondary
      }
      const rows = tx.toolEvidencePage({
        ...input.query === undefined ? {} : { query: input.query },
        ...input.toolName === undefined ? {} : { toolName: input.toolName },
        ...input.status === undefined ? {} : { status: input.status },
        ...input.batchId === undefined ? {} : { batchId: input.batchId },
        ...input.sourceRole === undefined ? {} : { sourceRole: input.sourceRole },
        afterSeq,
        afterEvidenceId,
        limit: limit + 1,
      })
      const hits: ToolEvidenceHit[] = rows.map(record => this.evidenceHit(scope, record))
      const page = this.fitPage(hits, limit, kept => toolEvidencePageCursor(scope, filter, order, rows, kept), (hit) => hit.bytes)
      return { hits: page.records, nextCursor: page.nextCursor, scanned: page.scanned }
    }))
  }

  /**
   * Read named raw tool evidence records of this domain.
   * @param actor - trusted caller.
   * @param refs - scoped references to read.
   * @returns the records that exist, in request order.
   */
  async queryToolCalls(actor: TrustedActor, refs: readonly string[]): Promise<ToolEvidenceQueryOutput> {
    return this.queue.run(actor.leadSessionId, () => this.store.transaction(actor.leadSessionId, (tx) => {
      const { collaboration } = this.validateReader(tx, actor)
      const scope = this.scopeOf(collaboration)
      if (refs.length > FUSION_BUDGET.queryRefsMax) {
        throw new FusionModeError('EVIDENCE_BUDGET_EXCEEDED', 'at most ' + String(FUSION_BUDGET.queryRefsMax) + ' references may be read at once')
      }
      const authorized = authorizeRefs(refs, 'ev', scope)
      const found = new Map(tx.toolEvidenceByRefs(authorized.map(ref => ref.rawId)).map(record => [record.evidenceId, record] as const))
      const records: ToolEvidenceView[] = []
      for (const ref of authorized) {
        const record = found.get(ref.rawId)
        if (record === undefined) {
          if (classifyMissOf(ref)) continue
          throw new FusionModeError('NOT_AUTHORIZED', 'the reference cannot be proven to belong to this collaboration domain')
        }
        records.push(this.evidenceView(scope, record))
      }
      this.assertResponseBudget(records)
      return { records }
    }))
  }

  /**
   * Read one continuation snapshot of this domain.
   * @param actor - trusted caller.
   * @param ref - scoped continuation reference.
   * @returns the continuation, or a typed refusal.
   */
  async queryContinuation(actor: TrustedActor, ref: string): Promise<ContinuationQueryOutput> {
    return this.queue.run(actor.leadSessionId, () => this.store.transaction(actor.leadSessionId, (tx) => {
      const { collaboration } = this.validateReader(tx, actor)
      const scope = this.scopeOf(collaboration)
      const authorized = authorizeRef(ref, 'cont', scope)
      const record = tx.continuation(authorized.rawId)
      if (record === undefined) {
        if (classifyMissOf(authorized)) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'the continuation does not exist in this collaboration domain')
        throw new FusionModeError('NOT_AUTHORIZED', 'the reference cannot be proven to belong to this collaboration domain')
      }
      if (record.state === 'revoked') throw new FusionModeError('NOT_AUTHORIZED', 'the continuation was revoked and is no longer readable as continuation material')
      const view = this.continuationView(scope, record)
      this.assertResponseBudget([view])
      return { continuation: view }
    }))
  }

  /**
   * Index one real native tool event into the durable evidence authority.
   *
   * The occurrence identity is derived from the real call, never from a global
   * call id, and a late result continues the attribution its call was recorded
   * under instead of the domain's current batch. Evidence with no recoverable
   * historical attribution stays marked unknown and is not attributed to any
   * task.
   * @param request - owning domain, normalized occurrence and its event phase.
   */
  async recordToolOccurrence(request: { readonly leadSessionId: LeadSessionId; readonly phase: 'call' | 'result'; readonly occurrence: EvidenceOccurrence; readonly causalCallSeq?: number | null }): Promise<void> {
    // The binding and the owning Plan revision are facts of the moment the
    // call was observed, not of whenever the serial queue later drains: capture
    // them synchronously in a read-only transaction before queueing. A binding
    // that is not live proves nothing; a Lead's owning task is the domain's
    // active user task, a Sidekick's the one its binding was created for.
    const observedAtCall = request.phase === 'call'
      ? this.store.transaction(request.leadSessionId, (tx) => {
          const binding = tx.bindingBySession(brandAs<'NativeSessionId'>(request.occurrence.nativeSessionId))
          if (binding === undefined || binding.lifecycle !== 'live') return undefined
          const callUserTask = binding.role === 'lead' ? tx.collaboration()?.activeUserTaskId ?? null : binding.userTaskId
          const plan = callUserTask === null ? undefined : tx.planOfUserTask(String(callUserTask))
          return { binding, userTaskId: callUserTask, planRevision: plan?.revision ?? null }
        })
      : undefined
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, (tx) => {
        const occurrence = request.occurrence
        // 1. A result event is identified by its own durable (Session, Call ID,
        //    result sequence) triple. Replaying or re-delivering a result that is
        //    already recorded must never complete another pending call, so the
        //    deduplication happens before any pairing.
        if (request.phase === 'result' && occurrence.resultEventSeq !== null) {
          const alreadySettled = tx.evidenceOfResultEvent(occurrence.nativeSessionId, occurrence.nativeCallId, occurrence.resultEventSeq)
          if (alreadySettled !== undefined) return
        }
        // 2. A result may only settle the exact call the Session log proved:
        //    the caller supplies the containing turn's unique matching call
        //    sequence, and the durable lookup is scoped to that exact event.
        //    Missing or unprovable causality fails closed — a lone pending row
        //    is not proof, and a result cannot settle a call after it.
        const callSeq = request.causalCallSeq
        const pending = request.phase === 'result' && callSeq !== undefined && callSeq !== null && occurrence.resultEventSeq !== null && callSeq < occurrence.resultEventSeq
          ? tx.pendingEvidenceAt(occurrence.nativeSessionId, occurrence.nativeCallId, callSeq)
          : undefined
        // 3. The proven call must carry the result's own identity tuple: a row
        //    that merely shares the Call ID but has a different nested identity
        //    — or a different name when the result proves one — is a different
        //    fact and must not be settled.
        const paired = pending !== undefined
          && pending.rootCallId === occurrence.rootCallId
          && pending.parentCallId === occurrence.parentCallId
          && pending.subCallId === occurrence.subCallId
          && (occurrence.toolName === '' || pending.toolName === occurrence.toolName)
          ? pending
          : undefined
        const occurrenceSeq = paired === undefined ? occurrence.occurrenceSeq : paired.occurrenceSeq
        const toolName = occurrence.toolName.length > 0 ? occurrence.toolName : paired?.toolName ?? 'unknown-tool'
        // 3. A call event is attributed by the binding that was live when the call
        //    happened; a late result continues the attribution its call was
        //    recorded under. An *unmatched result* keeps an honest unknown
        //    attribution — reading the domain's current binding there would
        //    attribute a historical native event to whatever batch happens to be
        //    open when the result arrives.
        const attribution = paired === undefined
          ? request.phase === 'call' && observedAtCall !== undefined
            ? {
                role: observedAtCall.binding.role,
                userTaskId: observedAtCall.userTaskId,
                batchId: observedAtCall.binding.batchId,
                activationId: observedAtCall.binding.activationId,
                originKnown: true,
              }
            : {
                role: null,
                userTaskId: null,
                batchId: null,
                activationId: null,
                originKnown: false,
              }
          : {
              role: paired.sourceRole,
              userTaskId: paired.userTaskId,
              batchId: paired.batchId,
              activationId: paired.activationId,
              originKnown: paired.originKnown,
            }
        const stamp = this.nowIso()
        const record: ToolEvidenceRecord = {
          leadSessionId: request.leadSessionId,
          evidenceId: deriveEvidenceId(String(request.leadSessionId), occurrence.nativeSessionId, occurrence.nativeCallId, occurrenceSeq),
          nativeSessionId: brandAs<'NativeSessionId'>(occurrence.nativeSessionId),
          nativeCallId: occurrence.nativeCallId,
          rootCallId: occurrence.rootCallId,
          parentCallId: occurrence.parentCallId,
          subCallId: occurrence.subCallId,
          callEventSeq: paired === undefined ? occurrence.callEventSeq : paired.callEventSeq,
          resultEventSeq: occurrence.resultEventSeq,
          occurrenceSeq,
          toolName,
          category: occurrence.category,
          argumentsJson: paired?.argumentsJson ?? occurrence.argumentsJson,
          resultJson: occurrence.resultJson,
          errorText: occurrence.errorText,
          resultStatus: occurrence.resultStatus,
          completeness: occurrence.completeness,
          contentHash: occurrence.contentHash,
          bytes: occurrence.bytes,
          sourceRole: attribution.role,
          userTaskId: attribution.userTaskId,
          batchId: attribution.batchId,
          activationId: attribution.activationId,
          originKnown: attribution.originKnown,
          // The causal proof exists only when this result settled the exact
          // proven call of one native Turn; an unmatched result carries no
          // role, task, activation or causal proof at all. The owning Plan
          // revision is always the one observed at the original call — a late
          // result continues it through the paired row and never rewrites it.
          causalVerified: paired !== undefined && paired.originKnown,
          observedPlanRevision: paired?.observedPlanRevision ?? observedAtCall?.planRevision ?? null,
          createdAt: paired?.createdAt ?? stamp,
          updatedAt: stamp,
        }
        if (request.phase === 'call') tx.insertToolEvidence(record)
        else tx.settleToolEvidence(record)
      })
    })
  }

  // ------------------------------------------------- snapshot helpers

  /** Exact expiry of a continuation published now, or null when it does not expire. */
  private continuationExpiry(stamp: string): string | null {
    if (this.continuationTtlMs === null) return null
    return new Date(Date.parse(stamp) + this.continuationTtlMs).toISOString()
  }

  /**
   * Rebuild the initialization material a snapshot was minted from.
   * @param tx - domain transaction.
   * @param record - durable snapshot record.
   * @returns the reassembled material.
   */
  private rebuildAssembledContext(tx: FusionTransaction, record: ActivationContextRecord): AssembledActivationContext {
    const continuation = record.continuationId === null ? null : tx.continuation(String(record.continuationId)) ?? null
    const repairs = record.repairIds.flatMap((id) => {
      const repair = tx.repairSupplement(id)
      return repair === undefined ? [] : [repair]
    })
    return assembleActivationContext({
      contextId: record.contextId,
      leadSessionId: String(record.leadSessionId),
      activationId: String(record.activationId),
      requestedStrategy: record.requestedStrategy,
      effectiveStrategy: record.effectiveStrategy,
      fallbackReason: record.fallbackReason as ContinuationFallbackReason | null,
      continuation,
      repairs,
      budget: FUSION_BUDGET,
      now: () => this.now(),
    })
  }

  /**
   * Freeze the material of one activation and prove it still matches its snapshot.
   * @param tx - domain transaction.
   * @param activation - activation about to start.
   * @returns the material to inject.
   */
  private activationContextPlan(tx: FusionTransaction, activation: ActivationIntentRecord): ActivationContextPlan {
    if (activation.contextSnapshotId === null) return { contextId: '', contentHash: '', sections: [] }
    const stored = tx.activationContextOf(String(activation.activationId))
    if (stored === undefined) throw new FusionModeError('INVALID_STATE', 'the activation has no deterministic context snapshot')
    const rebuilt = this.rebuildAssembledContext(tx, stored)
    if (rebuilt.record.contentHash !== stored.contentHash) {
      throw new FusionModeError('CONTINUATION_PENDING', 'the activation material changed after its snapshot was frozen; the activation cannot start with different material')
    }
    return { contextId: stored.contextId, contentHash: stored.contentHash, sections: rebuilt.sections }
  }

  /**
   * Rebuild the activation material from the durable store without a transaction.
   * @param leadSessionId - owning domain.
   * @param activation - activation about to start after recovery.
   * @returns the material, or null when the snapshot no longer matches.
   */
  private recoveryContextPlan(leadSessionId: LeadSessionId, activation: ActivationIntentRecord): ActivationContextPlan | null {
    if (activation.contextSnapshotId === null) return { contextId: '', contentHash: '', sections: [] }
    const stored = this.store.getActivationContext(leadSessionId, String(activation.contextSnapshotId))
    if (stored === undefined) return null
    const continuation = stored.continuationId === null ? null : this.store.getContinuation(leadSessionId, String(stored.continuationId)) ?? null
    const repairs = stored.repairIds.flatMap((id) => {
      const repair = this.store.listRepairSupplements(leadSessionId).find(candidate => candidate.supplementId === id)
      return repair === undefined ? [] : [repair]
    })
    const rebuilt = assembleActivationContext({
      contextId: stored.contextId,
      leadSessionId: String(stored.leadSessionId),
      activationId: String(stored.activationId),
      requestedStrategy: stored.requestedStrategy,
      effectiveStrategy: stored.effectiveStrategy,
      fallbackReason: stored.fallbackReason as ContinuationFallbackReason | null,
      continuation,
      repairs,
      budget: FUSION_BUDGET,
      now: () => this.now(),
    })
    if (rebuilt.record.contentHash !== stored.contentHash) return null
    return { contextId: stored.contextId, contentHash: stored.contentHash, sections: rebuilt.sections }
  }

  // ------------------------------------------------- view builders

  /** Project one communication record for a model. */
  private communicationView(scope: ReferenceScope, record: CommunicationRecord, complete: boolean): CommunicationRecordView {
    const preview = record.contentBytes <= 512 ? record.content : record.content.slice(0, 512)
    const text = complete ? record.content : preview
    return {
      ref: mintRef(scope, String(record.recordId)),
      seq: record.seq,
      sourceRole: record.sourceRole,
      sourceSessionId: String(record.sourceSessionId),
      userTaskId: record.userTaskId === null ? null : String(record.userTaskId),
      batchId: record.batchId === null ? null : String(record.batchId),
      content: text,
      tags: record.tags,
      createdAt: record.createdAt,
      integrity: record.integrity,
      bytes: record.contentBytes,
      contentComplete: complete || text.length === record.content.length,
    }
  }
  /** Project one evidence record for a search hit. */
  private evidenceHit(scope: ReferenceScope, record: ToolEvidenceRecord): ToolEvidenceHit {
    return {
      ref: mintRef(scope, record.evidenceId),
      toolName: record.toolName,
      status: record.resultStatus,
      completeness: record.completeness,
      sourceRole: record.sourceRole,
      nativeSessionId: String(record.nativeSessionId),
      batchId: record.batchId === null ? null : String(record.batchId),
      callEventSeq: record.callEventSeq,
      resultEventSeq: record.resultEventSeq,
      preview: previewOf(record),
      bytes: record.bytes,
    }
  }

  /** Project one evidence record for a full read. */
  private evidenceView(scope: ReferenceScope, record: ToolEvidenceRecord): ToolEvidenceView {
    return {
      ref: mintRef(scope, record.evidenceId),
      toolName: record.toolName,
      nativeSessionId: String(record.nativeSessionId),
      nativeCallId: record.nativeCallId,
      rootCallId: record.rootCallId,
      parentCallId: record.parentCallId,
      subCallId: record.subCallId,
      callEventSeq: record.callEventSeq,
      resultEventSeq: record.resultEventSeq,
      argumentsJson: record.argumentsJson,
      resultJson: record.resultJson,
      errorText: record.errorText,
      status: record.resultStatus,
      completeness: record.completeness,
      contentHash: record.contentHash,
      bytes: record.bytes,
      sourceRole: record.sourceRole,
      userTaskId: record.userTaskId === null ? null : String(record.userTaskId),
      batchId: record.batchId === null ? null : String(record.batchId),
      activationId: record.activationId === null ? null : String(record.activationId),
      originKnown: record.originKnown,
    }
  }

  /** Project one continuation for a model. */
  private continuationView(scope: ReferenceScope, record: ContinuationRecord): ContinuationView {
    return {
      ref: mintRef(scope, String(record.continuationId)),
      version: record.version,
      batchId: record.batchId === null ? null : String(record.batchId),
      sourceSessionId: String(record.sourceSessionId),
      userTaskId: record.userTaskId === null ? null : String(record.userTaskId),
      state: record.state,
      prompt: record.prompt,
      evidenceRefs: record.evidenceRefs,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      integrity: record.integrity,
      bytes: record.promptBytes,
    }
  }


  /**
   * Fit one page into the response byte budget.
   * @param records - candidate records of this page.
   * @param limit - configured record limit.
   * @param cursorOf - cursor builder for the kept prefix.
   * @param bytesOf - per-record byte measure, defaulting to the serialized size.
   * @returns the page that fits.
   */
  private fitPage<T>(
    records: readonly T[],
    limit: number,
    cursorOf: (kept: readonly T[]) => string | null,
    bytesOf: (record: T) => number = (record) => utf8ByteLength(JSON.stringify(record)),
  ): { readonly records: readonly T[]; readonly nextCursor: string | null; readonly scanned: number } {
    const kept: T[] = []
    let used = 0
    let trimmed = false
    for (const record of records) {
      const size = bytesOf(record)
      if (kept.length >= limit) { trimmed = true; break }
      if (used + size > FUSION_BUDGET.queryResponseBytes) {
        if (kept.length === 0) {
          throw new FusionModeError('EVIDENCE_BUDGET_EXCEEDED', 'a single record exceeds the ' + String(FUSION_BUDGET.queryResponseBytes) + ' byte response budget; query it with a narrower filter')
        }
        trimmed = true
        break
      }
      kept.push(record)
      used += size
    }
    const hasMore = trimmed || kept.length < records.length
    return { records: kept, nextCursor: hasMore ? cursorOf(kept) : null, scanned: records.length }
  }

  /** Refuse a batch whose serialized payload exceeds the response budget. */
  private assertResponseBudget(records: readonly unknown[]): void {
    const bytes = utf8ByteLength(JSON.stringify(records))
    if (bytes > FUSION_BUDGET.queryResponseBytes) {
      throw new FusionModeError('EVIDENCE_BUDGET_EXCEEDED', 'the response is ' + String(bytes) + ' bytes, over the ' + String(FUSION_BUDGET.queryResponseBytes) + ' byte budget; read fewer references per call')
    }
  }

  /**
   * Record one Lead repair supplement bound to the acceptance it accompanied.
   *
   * The base continuation must be the published material of this batch, produced
   * by this batch Sidekick for this user task, and still the current version.
   * Idempotency comes from the real native operation that recorded the
   * acceptance, and the complete repair payload hash is compared, so a reused
   * key with different facts, evidence or base version is refused instead of
   * silently dropped.
   */
  private recordRepairSupplementTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    batch: BatchRecord,
    submission: RepairSupplementSubmission,
    operationKey: OperationKey,
    acceptancePayloadHash: string,
    acceptanceId: string,
  ): void {
    const scope = this.scopeOf(collaboration)
    const facts = submission.facts.trim()
    if (facts.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a repair supplement must state at least one fact')
    const factsBytes = utf8ByteLength(facts)
    if (factsBytes > FUSION_BUDGET.continuationBytes) {
      throw new FusionModeError('EVIDENCE_BUDGET_EXCEEDED', 'the repair supplement is ' + String(factsBytes) + ' bytes, over the ' + String(FUSION_BUDGET.continuationBytes) + ' byte limit')
    }
    let base: ContinuationRecord | undefined
    if (submission.baseContinuationRef !== undefined) {
      const authorized = authorizeRef(submission.baseContinuationRef, 'cont', scope)
      base = tx.continuation(authorized.rawId)
      if (base === undefined) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'the base continuation does not exist in this collaboration domain')
      if (base.state !== 'valid') {
        throw new FusionModeError('NOT_AUTHORIZED', 'a repair supplement may only refine the published continuation of the accepted batch, not a ' + base.state + ' one')
      }
      if (base.batchId === null || String(base.batchId) !== String(batch.batchId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'the base continuation belongs to another batch than the one being accepted')
      }
      if (base.userTaskId === null || String(base.userTaskId) !== String(batch.userTaskId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'the base continuation belongs to another user task than the batch being accepted')
      }
      if (batch.sidekickSessionId !== null && String(base.sourceSessionId) !== String(batch.sidekickSessionId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'the base continuation was not produced by the Sidekick of this batch')
      }
      const versions = tx.continuationsOfBatch(String(batch.batchId)).filter(candidate => candidate.state === 'valid')
      const latest = versions.reduce<ContinuationRecord | undefined>((newest, candidate) => newest === undefined || candidate.version > newest.version ? candidate : newest, undefined)
      if (latest === undefined || String(latest.continuationId) !== String(base.continuationId)) {
        throw new FusionModeError('INVALID_STATE', 'the base continuation is not the current published version of this batch')
      }
    }
    const evidenceRefs = this.resolveEvidenceRefs(tx, scope, submission.evidenceRefs)
    const repairPayloadHash = hashPayload({
      acceptanceId,
      acceptancePayloadHash,
      facts,
      evidenceRefs: evidenceRefs.map(ref => mintRef(scope, ref)),
      baseContinuationRef: submission.baseContinuationRef ?? null,
      baseContinuationVersion: base === undefined ? null : base.version,
    })
    const existing = tx.repairSupplementByOperationKey(String(operationKey))
    if (existing !== undefined) {
      if (existing.payloadHash !== repairPayloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different repair supplement')
      }
      return
    }
    const supplementId = this.generateId('rep')
    tx.insertRepairSupplement({
      leadSessionId: collaboration.leadSessionId,
      supplementId,
      batchId: batch.batchId,
      sourceSessionId: binding.nativeSessionId,
      baseContinuationId: base === undefined ? null : base.continuationId,
      userTaskId: batch.userTaskId,
      revision: tx.nextRepairRevision(String(batch.batchId)),
      facts,
      evidenceRefs: evidenceRefs.map(ref => mintRef(scope, ref)),
      baseContinuationVersion: base === undefined ? null : base.version,
      operationKey,
      payloadHash: repairPayloadHash,
      baseBatchId: base === undefined ? null : base.batchId,
      baseUserTaskId: base === undefined ? null : base.userTaskId,
      baseSourceSessionId: base === undefined ? null : base.sourceSessionId,
      scopeTag: scope.scopeTag,
      factsBytes,
      createdAt: this.nowIso(),
    })
    this.appendAudit(tx, 'repair-supplement.recorded', binding.nativeSessionId, null, {
      batchId: String(batch.batchId),
      supplementId,
      acceptanceId,
      baseContinuationId: base === undefined ? null : String(base.continuationId),
      baseContinuationVersion: base === undefined ? null : base.version,
    })
  }

  // ------------------------------------------------ global acceptance

  /** Record the formal whole-task acceptance conclusion inside a transaction. */
  private globalAcceptTx(tx: FusionTransaction, request: GlobalAcceptRequest): GlobalAcceptOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const replay = tx.acceptanceByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different global acceptance payload')
      return this.globalOutcomeOf(replay)
    }
    const userTaskId = collaboration.activeUserTaskId
    if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task to accept')
    const userTask = tx.userTask(String(userTaskId))
    if (userTask === undefined) throw new FusionModeError('INVALID_STATE', 'the active user task record is missing')
    if (userTask.status === 'accepted') throw new FusionModeError('INVALID_STATE', 'the user task is already accepted')
    if (userTask.status === 'cancelled') throw new FusionModeError('INVALID_STATE', 'the user task was cancelled')
    const input = request.input
    const plan = tx.planOfUserTask(String(userTaskId))
    let criteria: readonly CriterionRecord[]
    let planRevision: number | null = null
    if (plan === undefined) {
      const open = tx.batches().filter(batch => String(batch.userTaskId) === String(userTaskId) && isOpenBatch(batch.status))
      if (open.length > 0) throw new FusionModeError('INVALID_STATE', 'batches are still open: ' + open.map(batch => String(batch.batchId)).join(', '))
      criteria = [{
        criterionId: MINIMAL_GLOBAL_CRITERION_ID,
        description: 'The user task is delivered as the user requested',
        required: true,
        evidenceRequired: false,
      }]
    } else {
      if (input.planRevision === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'a planned user task requires planRevision in the global acceptance')
      if (input.planRevision !== plan.revision) {
        throw new FusionModeError('STALE_REVISION', 'the plan is at revision ' + String(plan.revision) + ', not ' + String(input.planRevision) + '; read it before accepting the task')
      }
      const open = tx.batches().filter(batch => batch.planId === plan.planId && isOpenBatch(batch.status))
      if (open.length > 0) throw new FusionModeError('INVALID_STATE', 'batches are still open: ' + open.map(batch => String(batch.batchId)).join(', '))
      // The Lead's own share of the plan can be accepted here, in the same
      // structured transaction as the global conclusion: a formal verdict bound
      // to the task content the Lead implemented, never a direct status write
      // and never a batch pass. It is a convenience combination of the
      // independent `collab_task_accept` path, not a replacement for it.
      if (input.taskAcceptances !== undefined && input.taskAcceptances.length > 0) {
        this.applyLeadTaskAcceptancesTx(tx, collaboration, binding, plan, plan.revision, input.taskAcceptances, request, this.nowIso())
      }
      const tasks = tx.planTasksOf(plan.planId)
      // Terminal status alone never finishes a task: an `accepted` row must
      // also hold an acceptance that can prove the current content generation.
      const memo = new Map<string, boolean>()
      const unfinished = tasks.filter(task => !isTerminalPlanTaskStatus(task.status) || (task.status === 'accepted' && !this.taskAcceptanceQualifies(tx, task, memo)))
      if (unfinished.length > 0) {
        const leadPending = unfinished.filter(task => task.assignee === 'lead' && task.status === 'implemented').map(task => String(task.planTaskId))
        if (leadPending.length > 0) {
          throw new FusionModeError(
            'INVALID_STATE',
            'Lead-owned tasks ' + leadPending.join(', ') + ' are implemented but not accepted; submit their structured acceptance through taskAcceptances or collab_task_accept',
          )
        }
        throw new FusionModeError('INVALID_STATE', 'plan tasks are not finished: ' + unfinished.map(task => String(task.planTaskId) + ' (' + (task.status === 'accepted' ? 'accepted but unqualified' : task.status) + ')').join(', '))
      }
      if (plan.criteria.length === 0) throw new FusionModeError('INVALID_STATE', 'the plan has no global exit criteria to verify')
      criteria = plan.criteria
      planRevision = plan.revision
    }
    const evaluation = evaluateCriteria(criteria, input.criteriaResults, input.verdict, 'the user task')
    this.assertGlobalEvidence(tx, collaboration, userTaskId, criteria, evaluation.records, input.verdict)
    const stamp = this.nowIso()
    const acceptanceId = this.generateId('accept')
    const summary = input.summary?.trim() ?? ''
    tx.insertAcceptance({
      leadSessionId: collaboration.leadSessionId,
      acceptanceId,
      kind: 'global',
      userTaskId,
      batchId: null,
      planId: plan === undefined ? null : plan.planId,
      planRevision,
      batchRevision: null,
      revision: planRevision ?? 0,
      verdict: input.verdict,
      criteria: evaluation.records,
      note: null,
      summary: summary.length === 0 ? null : summary,
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
      sourceSessionId: binding.nativeSessionId,
      createdAt: stamp,
    })
    if (input.verdict === 'fail') {
      if (plan !== undefined && plan.status === 'active') tx.updatePlanStatus(plan.planId, 'awaiting-global-review', stamp)
      this.appendAudit(tx, 'task.global-acceptance-failed', binding.nativeSessionId, null, {
        userTaskId: String(userTaskId), acceptanceId, planRevision, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified,
      })
      return { userTaskId: String(userTaskId), status: 'active', verdict: 'fail', acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified }
    }
    if (plan !== undefined) tx.updatePlanStatus(plan.planId, 'accepted', stamp)
    tx.updateUserTaskStatus(String(userTaskId), 'accepted', stamp)
    const current = this.requireCollaboration(tx)
    const next: CollaborationRecord = { ...current, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(current.leadSessionId)) }
    this.recordEvent(tx, next, 'task.global-accepted', binding.nativeSessionId, null, {
      userTaskId: String(userTaskId), acceptanceId, planRevision, summary: summary.length === 0 ? null : summary.slice(0, 500),
    })
    return { userTaskId: String(userTaskId), status: 'accepted', verdict: 'pass', acceptanceId, failedCriteria: [], unverifiedCriteria: [] }
  }

  /**
   * Record one independent Lead task acceptance inside a transaction.
   *
   * Unlike the global conclusion this operation never requires other batches
   * to be closed: it only proves one Lead-owned task of the current plan
   * revision, which lets a mixed-DAG Lead task be accepted early while its
   * Sidekick dependencies are still running.
   * @param tx - domain transaction.
   * @param request - Lead actor, task acceptance payload and operation identity.
   * @returns the recorded task conclusion.
   */
  private acceptLeadTaskTx(tx: FusionTransaction, request: LeadTaskAcceptRequest): CollabLeadTaskAcceptOutput {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const replay = tx.acceptanceByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different task acceptance payload')
      }
      // The recorded conclusion owns its result: the immutable verdict and the
      // status it produced are replayed, never recomputed from a later head.
      const failed: string[] = []
      const unverified: string[] = []
      for (const result of replay.criteria) {
        if (result.result === 'fail') failed.push(result.criterionId)
        if (result.result === 'unverified') unverified.push(result.criterionId)
      }
      return {
        taskId: request.input.taskId.trim(),
        status: replay.verdict === 'pass' ? 'accepted' : 'implemented',
        verdict: replay.verdict,
        acceptanceId: replay.acceptanceId,
        failedCriteria: failed,
        unverifiedCriteria: unverified,
      }
    }
    const userTaskId = collaboration.activeUserTaskId
    if (userTaskId === null) throw new FusionModeError('INVALID_STATE', 'there is no active user task to accept a task of')
    const plan = tx.planOfUserTask(String(userTaskId))
    if (plan === undefined) throw new FusionModeError('INVALID_STATE', 'this user task has no Global Plan; task acceptance applies only to planned work')
    const input = request.input
    if (input.planRevision !== plan.revision) {
      throw new FusionModeError('STALE_REVISION', 'the plan is at revision ' + String(plan.revision) + ', not ' + String(input.planRevision) + '; read it before accepting a task')
    }
    const stamp = this.nowIso()
    const outcome = this.recordLeadTaskAcceptanceTx(tx, collaboration, binding, plan, plan.revision, input, {
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
    }, stamp)
    this.refreshPlanStatusTx(tx, plan.planId, userTaskId, stamp)
    return outcome
  }

  /**
   * Apply the Lead's own task acceptances inside the global acceptance transaction.
   *
   * Each submission is a formal verdict over one Lead-assigned task that is
   * currently `implemented`: the task content is pinned by the plan revision the
   * caller judged, the criteria are the task's own frozen conditions, and the
   * evidence must be attributable Lead work of this domain. A Sidekick-assigned
   * task, an unknown task, a duplicate submission or a task that is not yet
   * implemented is refused, so this can never become a general status write.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @param binding - Lead binding that submitted the decision.
   * @param plan - plan the tasks belong to.
   * @param planRevision - plan revision the caller judged.
   * @param submissions - Lead task acceptances.
   * @param request - the enclosing global acceptance request.
   * @param stamp - transaction timestamp.
   */
  private applyLeadTaskAcceptancesTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    plan: GlobalPlanRecord,
    planRevision: number,
    submissions: readonly CollabTaskAcceptanceInput[],
    request: GlobalAcceptRequest,
    stamp: string,
  ): void {
    const seen = new Set<string>()
    for (const submission of submissions) {
      const taskId = submission.taskId.trim()
      if (taskId.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'a task acceptance needs a taskId')
      if (seen.has(taskId)) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' was accepted twice in one global acceptance')
      seen.add(taskId)
      // The enclosing operation identity is unique per native call; the task
      // suffix keeps each task conclusion its own idempotent key.
      this.recordLeadTaskAcceptanceTx(tx, collaboration, binding, plan, planRevision, submission, {
        operationKey: brandAs<'OperationKey'>(String(request.operationKey) + '#task#' + taskId),
        payloadHash: hashPayload({ planRevision, taskId, submission }),
      }, stamp)
    }
  }

  /**
   * Record one Lead-owned task acceptance inside a transaction.
   *
   * The task must be Lead-assigned and `implemented` by a progress row of its
   * exact current content generation; a pass additionally requires every
   * dependency to hold a qualified acceptance and strict raw evidence of the
   * native Lead session's own work. The durable record carries the exact
   * `{taskId, contentRevision}` it proved. A fail is a normal recorded
   * verdict that leaves the task `implemented`; it never mints a pass.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @param binding - Lead binding that submitted the decision.
   * @param plan - plan the task belongs to.
   * @param planRevision - plan revision the caller judged.
   * @param submission - task acceptance input.
   * @param operation - durable idempotency identity of this conclusion.
   * @param stamp - transaction timestamp.
   * @returns the recorded task outcome.
   */
  private recordLeadTaskAcceptanceTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    plan: GlobalPlanRecord,
    planRevision: number,
    submission: CollabTaskAcceptanceInput,
    operation: { readonly operationKey: OperationKey; readonly payloadHash: string },
    stamp: string,
  ): CollabLeadTaskAcceptOutput {
    const taskId = submission.taskId.trim()
    const task = tx.planTask(plan.planId, taskId)
    if (task === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' does not belong to the current plan')
    if (task.assignee !== 'lead') {
      throw new FusionModeError('NOT_AUTHORIZED', 'task ' + taskId + ' is not assigned to the Lead; Sidekick work is accepted through its batch')
    }
    if (task.status === 'accepted') throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is already accepted')
    if (task.status !== 'implemented') {
      throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + task.status + '; only an implemented Lead task can be accepted')
    }
    if (!this.hasCurrentImplementation(tx, task, null)) {
      throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' has no implementation record for its current content generation; report implemented progress on the current content first')
    }
    if (submission.verdict === 'pass') this.assertAcceptedDependencies(tx, task)
    const evaluation = evaluateCriteria(task.criteria, submission.criteriaResults, submission.verdict, 'task ' + taskId)
    this.assertLeadTaskEvidence(tx, collaboration, binding, task, evaluation.records, submission.verdict)
    const note = submission.note?.trim() ?? ''
    const acceptanceId = this.generateId('accept')
    tx.insertAcceptance({
      leadSessionId: collaboration.leadSessionId,
      acceptanceId,
      kind: 'task',
      userTaskId: task.userTaskId,
      batchId: null,
      planId: plan.planId,
      planRevision,
      batchRevision: null,
      revision: planRevision,
      verdict: submission.verdict,
      criteria: evaluation.records,
      // The content-generation subset this conclusion proved. A pass always
      // carries it (implementation proof required the generation); a fail
      // keeps the judged identity whenever it is known.
      taskContent: leadTaskContentProof(task, taskId),
      note: note.length === 0 ? null : note,
      summary: null,
      operationKey: operation.operationKey,
      payloadHash: operation.payloadHash,
      sourceSessionId: binding.nativeSessionId,
      createdAt: stamp,
    })
    if (submission.verdict === 'fail') {
      this.appendAudit(tx, 'task.acceptance-failed', binding.nativeSessionId, null, {
        planTaskId: taskId, acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified,
      })
      return { taskId, status: 'implemented', verdict: 'fail', acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified }
    }
    tx.updatePlanTaskStatus(plan.planId, taskId, 'accepted', task.revision + 1, stamp)
    this.appendAudit(tx, 'task.accepted', binding.nativeSessionId, null, { planTaskId: taskId, acceptanceId, planRevision })
    return { taskId, status: 'accepted', verdict: 'pass', acceptanceId, failedCriteria: [], unverifiedCriteria: [] }
  }

  /**
   * Whether an `accepted` plan task's acceptance can prove its current content.
   *
   * The status alone is never proof: a v12 conclusion qualifies only when it
   * names this task's exact content generation, the role's own conclusion kind
   * (a `task` record for Lead work, a `batch` record for Sidekick work), the
   * exact user task and plan, and the native Lead session as its author. A
   * legacy Sidekick acceptance without provenance qualifies only when the
   * immutable judged batch revision still contains this exact content and
   * every plan revision from the judged one to the current head preserved it
   * — an absent snapshot or any mismatch means no proof, so a content
   * reversion is never backfilled. A legacy Lead pass without provenance
   * never qualifies.
   * @param tx - domain transaction.
   * @param task - accepted plan task under test.
   * @returns whether a qualified acceptance exists.
   */
  private taskAcceptanceQualifies(tx: FusionTransaction, task: PlanTaskRecord, cache = new Map<string, boolean>()): boolean {
    const id = String(task.planTaskId)
    const found = cache.get(id)
    if (found !== undefined) return found
    // The pre-set false breaks dependency cycles without trusting them: a
    // cycle can never produce its own qualification. Plan writes reject real
    // cycles structurally, so this is only a defense of the read path.
    cache.set(id, false)
    const qualifies = task.status === 'accepted' &&
      (task.assignee === 'lead' ? this.leadTaskPassQualifies(tx, task) : this.sidekickTaskPassQualifies(tx, task)) &&
      task.dependsOn.every(dependency => {
        const target = tx.planTask(task.planId, String(dependency))
        return target !== undefined && this.taskAcceptanceQualifies(tx, target, cache)
      })
    cache.set(id, qualifies)
    return qualifies
  }

  /** Whether one Lead-owned task has a proven v12 task-kind pass. */
  private leadTaskPassQualifies(tx: FusionTransaction, task: PlanTaskRecord): boolean {
    const generation = task.contentRevision
    if (generation === null || generation === undefined) return false
    const leadSession = String(this.requireCollaboration(tx).leadSessionId)
    return tx.acceptancesOfUserTask(String(task.userTaskId)).some(acceptance =>
      acceptance.kind === 'task' &&
      acceptance.verdict === 'pass' &&
      acceptance.planId === task.planId &&
      String(acceptance.userTaskId) === String(task.userTaskId) &&
      String(acceptance.sourceSessionId) === leadSession &&
      (acceptance.taskContent ?? []).some(entry => entry.taskId === String(task.planTaskId) && entry.contentRevision === generation))
  }

  /** Whether one Sidekick-owned task has a qualified batch pass. */
  private sidekickTaskPassQualifies(tx: FusionTransaction, task: PlanTaskRecord): boolean {
    const leadSession = String(this.requireCollaboration(tx).leadSessionId)
    for (const batch of tx.batches()) {
      if (batch.status !== 'accepted' || batch.planId !== task.planId || String(batch.userTaskId) !== String(task.userTaskId)) continue
      for (const acceptance of tx.acceptancesOfBatch(String(batch.batchId))) {
        if (acceptance.kind !== 'batch' || acceptance.verdict !== 'pass') continue
        if (String(acceptance.sourceSessionId) !== leadSession) continue
        if (acceptance.planId !== task.planId || String(acceptance.userTaskId) !== String(task.userTaskId)) continue
        const judged = acceptance.batchRevision === null ? undefined : tx.batchRevision(String(batch.batchId), acceptance.batchRevision)
        if (judged === undefined) continue
        const snapshot = judged.tasks.find(entry => entry.taskId === String(task.planTaskId))
        if (snapshot === undefined) continue
        const generation = task.contentRevision
        if (acceptance.taskContent !== null && acceptance.taskContent !== undefined) {
          // A v12 pass qualifies only when its durable content subset names
          // this task's exact current generation, the frozen snapshot still
          // matches the current content, and the generation predates nothing
          // the batch froze — an A→B→A reversion writes a newer generation
          // and can never resurrect the old pass.
          if (generation === null || generation === undefined) continue
          const proven = acceptance.taskContent.some(entry => entry.taskId === String(task.planTaskId) && entry.contentRevision === generation)
          if (!proven) continue
          if (generation > judged.planRevision) continue
          if (!taskContentMatchesSnapshot(task, snapshot)) continue
          return true
        }
        // Legacy qualification: both rows predate the generation contract, the
        // acceptance judged exactly the plan revision it records, the frozen
        // content survived every later plan revision, and the immutable record
        // still answers the judged criteria with causally proven evidence —
        // an evidence-optional criterion keeps only its honest explanation.
        if (generation !== null && generation !== undefined) continue
        if (judged.planRevision !== acceptance.planRevision) continue
        if (this.legacyBatchContentGeneration(tx, task, judged, snapshot) === undefined) continue
        if (!this.legacyBatchPassValid(tx, batch, judged, acceptance)) continue
        return true
      }
    }
    return false
  }

  /**
   * Find the earliest revision in the proven continuous suffix of this
   * task's content history. The suffix must reach the immutable batch freeze.
   * A gap or edit inside that interval cannot authorize work on the old batch.
   * An earlier gap only limits how far back the proof can reach.
   */
  private legacyBatchContentGeneration(
    tx: FusionTransaction,
    task: PlanTaskRecord,
    judged: BatchRevisionRecord,
    snapshot: BatchTaskSnapshot,
  ): number | undefined {
    const plan = tx.plan(task.planId)
    if (plan === undefined || plan.userTaskId !== task.userTaskId || judged.planId !== task.planId ||
      judged.userTaskId !== task.userTaskId || judged.planRevision < 1 || judged.planRevision > plan.revision ||
      task.status === 'superseded' || task.status === 'cancelled' || !taskContentMatchesSnapshot(task, snapshot)) return undefined
    let firstProven: number | undefined
    for (let revision = plan.revision; revision >= 1; revision--) {
      const record = tx.planRevision(task.planId, revision)
      if (record === undefined || record.userTaskId !== task.userTaskId) break
      const entry = record.tasks.find(item => item.taskId === snapshot.taskId)
      if (entry === undefined || !taskContentMatchesSnapshot(entry, snapshot)) break
      firstProven = revision
    }
    return firstProven !== undefined && firstProven <= judged.planRevision ? firstProven : undefined
  }

  /**
   * Whether one historical batch pass still answers the exact criteria of the
   * batch revision it judged, validated by the same structural rules a new
   * conclusion faces. A record that cannot be a legal conclusion — missing
   * answers, a mandatory not-applicable, a pass without its required proof —
   * never qualifies no matter how it was written; the evidence it cites must
   * additionally carry the causal proof. An evidence-optional criterion keeps
   * qualifying through its recorded explanation alone.
   */
  private legacyBatchPassValid(
    tx: FusionTransaction,
    batch: BatchRecord,
    judged: BatchRevisionRecord,
    acceptance: AcceptanceRecord,
  ): boolean {
    let records: readonly CriterionResultRecord[]
    try {
      records = evaluateCriteria(
        judged.criteria,
        acceptance.criteria.map(result => {
          const input: { readonly criterionId: string; readonly result: typeof result.result; readonly evidenceRefs: readonly string[]; readonly explanation?: string } = {
            criterionId: result.criterionId,
            result: result.result,
            evidenceRefs: result.evidenceRefs,
          }
          return result.explanation === null ? input : { ...input, explanation: result.explanation }
        }),
        'pass',
        'historical batch ' + String(batch.batchId),
      ).records
    } catch {
      return false
    }
    return this.batchAcceptanceEvidenceStillValid(tx, batch, records)
  }

  /**
   * Re-validate the cited provenance of a historical batch acceptance without
   * changing any record. Only the raw-evidence chain is checked; the
   * re-verification boundaries that govern a new conclusion are a write-time
   * concern and are not re-applied to a finished record.
   */
  private batchAcceptanceEvidenceStillValid(
    tx: FusionTransaction,
    batch: BatchRecord,
    records: readonly CriterionResultRecord[],
  ): boolean {
    const collaboration = this.requireCollaboration(tx)
    const scope = this.scopeOf(collaboration)
    const leadSessionId = String(collaboration.leadSessionId)
    const taskStart = tx.userTask(String(batch.userTaskId))?.createdAt ?? null
    for (const result of records) {
      for (const ref of result.evidenceRefs) {
        let rawId: string
        try {
          rawId = authorizeRef(ref, 'ev', scope).rawId
        } catch {
          return false
        }
        const evidence = tx.toolEvidenceByRefs([rawId])[0]
        if (evidence === undefined || evidence.category !== 'work' || !evidence.originKnown || evidence.causalVerified !== true) return false
        if (!this.evidenceBelongsToBatch(evidence, batch, leadSessionId, taskStart)) return false
        if (result.result === 'pass' && (evidence.resultStatus !== 'success' || evidence.completeness === 'unavailable' || evidence.completeness === 'pruned')) return false
      }
    }
    return true
  }

  /**
   * Whether a task's `implemented` status is backed by a progress row of the
   * exact current content generation and the role's own identity — the native
   * Lead session with no batch for Lead work, or the actual batch id and its
   * native Sidekick session for Sidekick work. Legacy rows without a
   * generation never count; they owe a fresh explicit `implemented`.
   * @param tx - domain transaction.
   * @param task - plan task under test.
   * @param batch - batch being judged, for Sidekick tasks.
   * @returns whether a current-generation implementation exists.
   */
  private hasCurrentImplementation(tx: FusionTransaction, task: PlanTaskRecord, batch: BatchRecord | null): boolean {
    const generation = task.contentRevision
    if (generation === null || generation === undefined) return false
    // Only the latest transition of the exact current generation by the exact
    // legitimate identity proves implementation: an earlier `implemented`
    // whose actor later reported fresh work on the same content no longer
    // stands, and progress of another generation or another identity never
    // counts either way. Lead work is the native Lead session itself outside
    // any batch; Sidekick work is the frozen batch's own native session.
    const rows = tx.taskProgressOf(task.planId, String(task.planTaskId))
    const matching = rows.filter(row => {
      if (row.contentRevision !== generation) return false
      if (task.assignee === 'lead') {
        return row.actorRole === 'lead' && String(row.actorSessionId) === String(tx.leadSessionId) && row.batchId === null
      }
      if (batch === null || batch.sidekickSessionId === null) return false
      return row.actorRole === 'sidekick' &&
        String(row.batchId ?? '') === String(batch.batchId) &&
        String(row.actorSessionId) === String(batch.sidekickSessionId)
    })
    const latest = matching.at(-1)
    return latest?.toStatus === 'implemented'
  }

  /** Refuse a task pass when one dependency lacks a qualified acceptance. */
  private assertAcceptedDependencies(tx: FusionTransaction, task: PlanTaskRecord): void {
    for (const dependency of task.dependsOn) {
      const target = tx.planTask(task.planId, String(dependency))
      if (target === undefined || !this.taskAcceptanceQualifies(tx, target)) {
        throw new FusionModeError('INVALID_STATE', 'task ' + String(task.planTaskId) + ' depends on ' + String(dependency) + ', which has no qualified acceptance')
      }
    }
  }

  /**
   * Refuse Lead-task acceptance evidence that cannot support the conclusion.
   *
   * The attribution is strict: only raw work evidence produced by the native
   * Lead session itself, tagged to this exact user task, outside any batch and
   * any activation, can prove a Lead task conclusion. A Sidekick result, a
   * batch-scoped result, or another session's work is never accepted.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @param binding - Lead binding that submitted the decision.
   * @param task - Lead-assigned plan task being accepted.
   * @param records - per-criterion conclusions.
   * @param verdict - overall task verdict.
   */
  private assertLeadTaskEvidence(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    task: PlanTaskRecord,
    records: readonly CriterionResultRecord[],
    verdict: 'pass' | 'fail',
  ): void {
    const scope = this.scopeOf(collaboration)
    for (const result of records) {
      for (const ref of result.evidenceRefs) {
        const authorized = authorizeRef(ref, 'ev', scope)
        const evidence = tx.toolEvidenceByRefs([authorized.rawId])[0]
        if (evidence === undefined) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' does not exist in this collaboration domain')
        if (evidence.category !== 'work') throw new FusionModeError('INVALID_ARGUMENT', 'evidence ' + ref + ' is a control call, not raw work evidence')
        if (!evidence.originKnown || evidence.causalVerified !== true) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable causal task attribution')
        const attributed = String(evidence.userTaskId ?? '') === String(task.userTaskId) &&
          evidence.sourceRole === 'lead' &&
          String(evidence.nativeSessionId) === String(binding.nativeSessionId) &&
          evidence.batchId === null &&
          evidence.activationId === null
        if (!attributed) throw new FusionModeError('NOT_AUTHORIZED', 'evidence ' + ref + ' is not raw Lead work attributed to this user task')
        // A Lead call observed before the task's current content generation —
        // or one whose generation was never recorded — cannot prove the
        // current content, however genuine the work itself was.
        const generation = task.contentRevision
        if (generation !== null && generation !== undefined &&
          (evidence.observedPlanRevision === null || evidence.observedPlanRevision === undefined || evidence.observedPlanRevision < generation)) {
          throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' predates the current content of task ' + String(task.planTaskId) + ' and cannot prove it')
        }
        if (verdict === 'pass' && result.result === 'pass') {
          if (evidence.resultStatus !== 'success') throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.resultStatus + ', not a successful tool result')
          if (evidence.completeness === 'unavailable' || evidence.completeness === 'pruned') {
            throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.completeness + ' and cannot prove a pass')
          }
        }
      }
    }
  }

  /**
   * Project one replayed global acceptance. The response is canonical from
   * the immutable record alone — `pass` accepted the user task, anything else
   * left it active — and never infers a conclusion from the live task state,
   * so a historical nonterminal reply stays exactly what it was even after a
   * later pass moved the task on.
   */
  private globalOutcomeOf(record: AcceptanceRecord): GlobalAcceptOutcome {
    const failed: string[] = []
    const unverified: string[] = []
    for (const result of record.criteria) {
      if (result.result === 'fail') failed.push(result.criterionId)
      if (result.result === 'unverified') unverified.push(result.criterionId)
    }
    return {
      userTaskId: String(record.userTaskId),
      status: record.verdict === 'pass' ? 'accepted' : 'active',
      verdict: record.verdict,
      acceptanceId: record.acceptanceId,
      failedCriteria: failed,
      unverifiedCriteria: unverified,
    }
  }

  /** Refuse global-acceptance evidence that cannot support the conclusion. */
  private assertGlobalEvidence(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    userTaskId: UserTaskId,
    criteria: readonly CriterionRecord[],
    records: readonly CriterionResultRecord[],
    verdict: 'pass' | 'fail',
  ): void {
    const scope = this.scopeOf(collaboration)
    const userTask = tx.userTask(String(userTaskId))
    const taskStart = userTask?.createdAt ?? null
    // A failed global conclusion invalidates the affected criteria only: every
    // criterion it failed or left unverified owes a fresh, attributable
    // verification, while the rest may reuse what already proved them.
    const boundaries = criterionReverificationBoundaries(tx.acceptancesOfUserTask(String(userTaskId)), 'global')
    const reverified = new Set<string>()
    for (const result of records) {
      const boundary = boundaries.get(result.criterionId)
      for (const ref of result.evidenceRefs) {
        const authorized = authorizeRef(ref, 'ev', scope)
        const evidence = tx.toolEvidenceByRefs([authorized.rawId])[0]
        if (evidence === undefined) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' does not exist in this collaboration domain')
        if (evidence.category !== 'work') throw new FusionModeError('INVALID_ARGUMENT', 'evidence ' + ref + ' is a control call, not raw work evidence')
        if (!evidence.originKnown || evidence.causalVerified !== true) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable causal task attribution')
        const attributed = String(evidence.userTaskId ?? '') === String(userTaskId) ||
          (evidence.sourceRole === 'lead' && String(evidence.nativeSessionId) === String(collaboration.leadSessionId) &&
            (taskStart === null || evidence.createdAt >= taskStart))
        if (!attributed) throw new FusionModeError('NOT_AUTHORIZED', 'evidence ' + ref + ' belongs to another user task')
        if (result.result === 'pass') {
          if (evidence.resultStatus !== 'success') throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.resultStatus + ', not a successful tool result')
          if (evidence.completeness === 'unavailable' || evidence.completeness === 'pruned') {
            throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.completeness + ' and cannot prove a pass')
          }
          if (boundary !== undefined && evidenceOccurredAfter(evidence, boundary)) reverified.add(result.criterionId)
        } else if (evidence.resultStatus === 'pending' || evidence.resultStatus === 'unknown') {
          throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is still ' + evidence.resultStatus + ' and cannot be used in a conclusion')
        }
      }
    }
    if (verdict === 'pass') {
      const unverified = unverifiedAfterFailure(criteria, records, boundaries, reverified)
      if (unverified.length > 0) {
        throw new FusionModeError(
          'EVIDENCE_UNAVAILABLE',
          'criteria ' + unverified.join(', ') + ' failed an earlier global conclusion and still lack their own raw evidence produced after that failure; pre-failure evidence cannot prove the re-verification',
        )
      }
    }
  }

  // ------------------------------------------------- projection helpers

  /** Project one stored plan for a model. */
  private planViewOf(plan: GlobalPlanRecord, tasks: readonly PlanTaskRecord[]): PlanView {
    return {
      planId: plan.planId,
      userTaskId: String(plan.userTaskId),
      revision: plan.revision,
      objective: plan.objective,
      constraints: plan.constraints,
      criteria: plan.criteria,
      status: plan.status,
      tasks: tasks.map(task => ({
        taskId: String(task.planTaskId),
        planId: plan.planId,
        userTaskId: String(task.userTaskId),
        title: task.title,
        description: task.description,
        assignee: task.assignee,
        dependsOn: task.dependsOn.map(String),
        criteria: task.criteria,
        status: task.status,
        revision: task.revision,
      })),
      updatedAt: plan.updatedAt,
    }
  }

  /** Project the immutable delegation snapshot of one batch for a model. */
  private batchSnapshotViewOf(tx: FusionTransaction, batch: BatchRecord): BatchSnapshotView {
    const relations: readonly BatchTaskRecord[] = tx.batchTasks(String(batch.batchId))
    const tasks: readonly BatchTaskSnapshot[] = relations.map(relation => relation.snapshot)
    return {
      batchId: String(batch.batchId),
      userTaskId: String(batch.userTaskId),
      planId: batch.planId,
      planRevision: batch.planRevision,
      revision: batch.revision,
      objective: batch.objective,
      constraints: batch.constraints,
      criteria: batch.criteria,
      tasks,
      status: batch.status,
      sidekickSessionId: batch.sidekickSessionId === null ? null : String(batch.sidekickSessionId),
      definitionKind: batch.definitionKind,
      createdAt: batch.createdAt,
      updatedAt: batch.updatedAt,
    }
  }

  /** Whether one plan task already belongs to an open batch. */
  /**
   * Whether a plan task is held by an open batch other than one verified batch.
   * @param tx - domain transaction.
   * @param planTaskId - plan task to test.
   * @param excludeBatchId - a batch whose own membership is being revised.
   * @returns whether another open batch holds the task.
   */
  private taskInOpenBatch(tx: FusionTransaction, planTaskId: PlanTaskId, excludeBatchId?: string): boolean {
    for (const batch of tx.batches()) {
      if (!isOpenBatch(batch.status)) continue
      if (excludeBatchId !== undefined && String(batch.batchId) === excludeBatchId) continue
      if (tx.batchTasks(String(batch.batchId)).some(entry => String(entry.planTaskId) === String(planTaskId))) return true
    }
    return false
  }

  /** Build the implicit batch criteria from the assigned task criteria. */
  private taskCriteriaUnion(tasks: readonly PlanTaskRecord[]): readonly import('@dsh-fusion-preset/contracts').CriterionInput[] {
    const union = new Map<string, import('@dsh-fusion-preset/contracts').CriterionInput>()
    for (const task of tasks) {
      for (const criterion of task.criteria) {
        const existing = union.get(criterion.criterionId)
        if (existing !== undefined && existing.description !== criterion.description) {
          throw new FusionModeError('CONFLICT', 'criterion ' + criterion.criterionId + ' means different things in the assigned tasks; state explicit batch criteria')
        }
        union.set(criterion.criterionId, {
          criterionId: criterion.criterionId,
          description: criterion.description,
          required: criterion.required,
          evidenceRequired: criterion.evidenceRequired,
          ...(criterion.verificationHint === undefined ? {} : { verificationHint: criterion.verificationHint }),
        })
      }
    }
    return [...union.values()]
  }

  /** Write the formal batch–task relations of one snapshot. */
  private writeBatchTasks(tx: FusionTransaction, batchId: BatchId, tasks: readonly BatchTaskSnapshot[]): void {
    tasks.forEach((snapshot, position) => {
      tx.insertBatchTask({
        leadSessionId: this.requireCollaboration(tx).leadSessionId,
        batchId,
        planTaskId: brandAs<'PlanTaskId'>(snapshot.taskId),
        position,
        snapshot,
      })
    })
  }
}


/** Whether one authorized reference may be treated as an in-domain miss. */
function classifyMissOf(ref: { readonly scopeProven: boolean }): boolean {
  return ref.scopeProven
}

/** Bounded single-line preview of one evidence occurrence. */
function previewOf(record: { readonly toolName: string; readonly argumentsJson: string | null; readonly resultJson: string | null }): string {
  const raw = record.toolName + " " + (record.argumentsJson ?? "")
  const line = raw.replace(/\s+/g, " ").trim()
  return line.length > 200 ? line.slice(0, 200) : line
}
/** Whether a handoff kind is one the role may emit through the model tool. */
function handoffKindMatchesRole(role: FusionRole, kind: HandoffRecord['kind']): boolean {
  return role === 'lead'
    ? kind === 'delegate' || kind === 'return_to_batch' || kind === 'rework'
    : kind === 'escalate' || kind === 'complete'
}

/** Whether two routes select the same native model. */
function routesMatch(left: ModelRoute, right: ModelRoute): boolean {
  return left.provider === right.provider && left.model === right.model && left.reasoningEffort === right.reasoningEffort
}
