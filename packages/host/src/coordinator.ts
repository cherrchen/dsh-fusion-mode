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
 * @module @dsh-fusion-mode/host/coordinator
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
  type ApprovalRequestMetadata,
  type ControlCommandRecord,
  type RecoveryCaseRecord,
  type RouteOverrideRecord,
  type ActivationId,
  type ActivationIntentRecord,
  type BatchId,
  type BatchRecord,
  type BatchSnapshotView,
  type BatchTaskRecord,
  type BatchTaskSnapshot,
  type CriterionRecord,
  type CriterionResultRecord,
  type CollaborationRecord,
  type GlobalPlanRecord,
  type PlanTaskId,
  type PlanTaskRecord,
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
} from '@dsh-fusion-mode/contracts'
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
  GlobalAcceptOutcome,
  GlobalAcceptRequest,
  PlanGetOutcome,
  PlanGetRequest,
  PlanSetOutcome,
  PlanSetRequest,
  TaskProgressRequest,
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
  taskStatusSurvivesRevision,
} from './domain/plan.ts'
import { assembleActivationContext } from './application/context-assembly.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from './domain/cursor.ts'
import { resolveContinuationStrategy } from './domain/continuation.ts'
import { deriveEvidenceId, type EvidenceOccurrence } from './evidence/index.ts'
import { deriveEffectKey, hashPayload } from './domain/identity.ts'
import { authorizeRef, authorizeRefs, mintRef, referenceScopeOf, type ReferenceScope } from './domain/references.ts'
import { FusionModeError } from './errors.ts'
import type { FusionStore, FusionTransaction } from './infrastructure/persistence/sqlite/fusion-store.ts'
import { recoverFusionState, type RecoveryReport } from './infrastructure/persistence/sqlite/recovery.ts'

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
      if (tx.collaboration() !== undefined) return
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
    })
    this.refresh(collaboration.leadSessionId)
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
      if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return null
      if (String(observation.sessionId) !== String(collaboration.leadSessionId)) {
        throw new FusionModeError('NOT_AUTHORIZED', 'user input on a non-Lead Session cannot open a collaboration task')
      }
      const stamp = this.nowIso()
      const active = collaboration.activeUserTaskId === null ? undefined : tx.userTask(String(collaboration.activeUserTaskId))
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
    if (authority.stopRequested) {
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
      if (activationLive) {
        tx.updateActivation(activation.activationId, 'uncertain', stamp)
        liveActivations.push({ activationId: activation.activationId, sessionId: activation.nativeSessionId })
      }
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
   * Read one domain snapshot for tests and the projection.
   * @param leadSessionId - domain key.
   * @returns the detached snapshot.
   */
  snapshot(leadSessionId: LeadSessionId): DomainSnapshot {
    return {
      leadSessionId,
      collaboration: this.store.getCollaboration(leadSessionId) ?? null,
      bindings: this.store.listRoleBindings(leadSessionId),
      userTasks: this.store.listUserTasks(leadSessionId),
      batches: this.store.listBatches(leadSessionId),
      activations: this.store.listActivations(leadSessionId),
      handoffs: this.store.listHandoffs(leadSessionId),
      effects: this.store.listEffects(leadSessionId),
      communications: this.store.listCommunications(leadSessionId),
      continuations: this.store.listContinuations(leadSessionId),
      toolEvidence: this.store.listToolEvidence(leadSessionId),
      repairSupplements: this.store.listRepairSupplements(leadSessionId),
      plans: this.store.listPlans(leadSessionId),
      planTasks: this.store.listPlanTasks(leadSessionId),
      planRevisions: this.store.listPlans(leadSessionId).flatMap(plan => this.store.listPlanRevisions(leadSessionId, plan.planId)),
      batchRevisions: this.store.listBatches(leadSessionId).flatMap(batch => this.store.listBatchRevisions(leadSessionId, String(batch.batchId))),
      batchTasks: this.store.listBatches(leadSessionId).flatMap(batch => this.store.listBatchTasks(leadSessionId, String(batch.batchId))),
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
   * Freeze one Session's two-role configuration snapshot.
   *
   * The snapshot is written once when the Lead Session is created and replaced
   * only by an explicit Session reset. It is a per-Session preference row, not a
   * deployment default: changing the deployment defaults never rewrites it.
   * @param leadSessionId - domain key.
   * @param routes - complete route per role to freeze.
   * @param reason - audit reason: creation, reset, or materialized legacy snapshot.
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
        this.appendAudit(tx, 'route.session-configured', null, null, { role, route: routeLabel(route), reason })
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
  taskProgress(request: TaskProgressRequest): import('@dsh-fusion-mode/contracts').TaskProgressOutput {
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
    const tasks = tx.planTasksOf(plan.planId).filter(task => assigned === undefined || assigned.has(String(task.planTaskId)))
    return { plan: this.planViewOf(plan, tasks), batch }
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
    for (const definition of definitions) {
      const previous = stored.get(definition.taskId)
      if (previous === undefined) continue
      if (previous.status === 'cancelled') throw new FusionModeError('INVALID_STATE', 'task ' + definition.taskId + ' was cancelled; create a new task instead of reviving it')
      if (taskStatusSurvivesRevision(previous.status) && !sameTaskContent(previous, definition)) {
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
          position: index,
          supersededBy: null,
          updatedAt: stamp,
        })
        return
      }
      const changed = !sameTaskContent(previous, definition)
      tx.updatePlanTask({
        ...previous,
        title: definition.title,
        description: definition.description,
        assignee: definition.assignee,
        dependsOn: definition.dependsOn.map(dependency => brandAs<'PlanTaskId'>(dependency)),
        criteria: definition.criteria,
        revision: previous.revision + (changed ? 1 : 0),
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
    const tasks = taskIds.map(taskId => {
      const task = tx.planTask(plan.planId, taskId)
      if (task === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' does not belong to the current plan')
      return task
    })
    for (const task of tasks) {
      const taskId = String(task.planTaskId)
      if (task.status === 'accepted' || task.status === 'cancelled' || task.status === 'superseded') {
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
    const objective = (input.objective?.trim() ?? '') === '' ? plan.objective : (input.objective?.trim() ?? plan.objective)
    const constraints = input.constraints === undefined ? plan.constraints : [...new Set(input.constraints.map(constraint => constraint.trim()).filter(constraint => constraint.length > 0))]
    const stamp = this.nowIso()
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
  private taskProgressTx(tx: FusionTransaction, request: TaskProgressRequest): import('@dsh-fusion-mode/contracts').TaskProgressOutput {
    const { collaboration, binding } = this.validateActor(tx, request.actor)
    const replay = tx.taskProgressByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different progress payload')
      }
      // The recorded transition owns its result. A legacy row (written before the
      // original revision was persisted) cannot prove its value, so replay falls
      // back to the current head instead of inventing one.
      const replayPlan = replay.taskRevision === null ? tx.plan(replay.planId) : undefined
      const replayTask = replayPlan === undefined || replay.taskRevision !== null
        ? undefined
        : tx.planTask(replay.planId, String(replay.planTaskId))
      return {
        taskId: String(replay.planTaskId),
        status: replay.toStatus,
        revision: replay.taskRevision ?? (replayTask === undefined ? 1 : replayTask.revision),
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
    if (binding.role === 'sidekick') {
      if (binding.batchId === null) throw new FusionModeError('NOT_AUTHORIZED', 'this Sidekick has no batch attribution')
      const batch = tx.batch(String(binding.batchId))
      if (batch === undefined || !isOpenBatch(batch.status)) throw new FusionModeError('INVALID_STATE', 'the Sidekick batch is not open')
      if (!tx.batchTasks(String(batch.batchId)).some(entry => String(entry.planTaskId) === String(record.planTaskId))) {
        throw new FusionModeError('NOT_AUTHORIZED', 'a Sidekick may only report progress for tasks of its own batch')
      }
      if (request.input.expectedBatchRevision !== undefined && request.input.expectedBatchRevision !== batch.revision) {
        throw new FusionModeError('STALE_REVISION', 'the batch is at revision ' + String(batch.revision) + ', not ' + String(request.input.expectedBatchRevision) + '; this progress update is late')
      }
      batchId = batch.batchId
    } else if (binding.batchId !== null) {
      batchId = binding.batchId
    }
    const status = request.input.status
    if (!isLegalPlanTaskTransition(record.status, status)) {
      throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + record.status + '; ' + status + ' is not a legal next status')
    }
    const scope = this.scopeOf(collaboration)
    const evidenceRefs = request.input.evidenceRefs === undefined ? [] : this.resolveEvidenceRefs(tx, scope, request.input.evidenceRefs)
    const note = request.input.note?.trim() ?? ''
    const stamp = this.nowIso()
    const changed = record.status !== status
    const nextRevision = record.revision + (changed ? 1 : 0)
    if (changed) tx.updatePlanTaskStatus(plan.planId, String(record.planTaskId), status, nextRevision, stamp)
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
    if (effect === undefined || effect.state !== 'sent' || effect.effectType !== 'interrupt') return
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
        reason: fallback?.fault ?? null,
        createdAt: stamp,
        updatedAt: stamp,
      })
      const handoff = tx.handoff(handoffId)!
      const effect = this.insertEffect(tx, collaboration, activation, handoff, 'deliver-completion', next.epoch, text)
      effectId = effect.effectId
      tx.insertIntervention({
        leadSessionId: String(collaboration.leadSessionId),
        interventionId: this.generateId('intv'),
        fault: fallback?.fault ?? 'abnormal-end',
        scopeKey: [String(collaboration.leadSessionId), activation.batchId === null ? '' : String(activation.batchId), String(activation.activationId)].join('|'),
        triggerJson: JSON.stringify({ stopReason, errorSignature: fallback?.errorSignature ?? '', evidenceRefs: fallback?.evidenceRefs ?? [] }).slice(0, 4000),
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
    const batch = tx.batch(input.batchId)
    if (batch === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'batch ' + input.batchId + ' does not exist in this collaboration domain')
    if (collaboration.pendingHandoffId !== null) throw new FusionModeError('INVALID_STATE', 'a handoff is still pending its safety boundary')
    if (collaboration.activeUserTaskId === null || String(collaboration.activeUserTaskId) !== String(batch.userTaskId)) {
      throw new FusionModeError('INVALID_STATE', 'the batch does not belong to the active user task of this domain')
    }
    const replay = tx.acceptanceByOperationKey(String(request.operationKey))
    if (replay !== undefined) {
      if (replay.payloadHash !== request.payloadHash) throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different acceptance payload')
      return this.batchDecisionOf(replay, batch.batchId)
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
    tx.insertAcceptance({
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
      note: note.length === 0 ? null : note,
      summary: null,
      operationKey: request.operationKey,
      payloadHash: request.payloadHash,
      sourceSessionId: binding.nativeSessionId,
      createdAt: stamp,
    })
    if (input.verdict === 'fail') {
      this.appendAudit(tx, 'batch.acceptance-failed', binding.nativeSessionId, null, {
        batchId: String(batch.batchId), acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified,
      })
      return { batchId: batch.batchId, status: 'awaiting-review', acceptanceId, verdict: 'fail', failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified }
    }
    const snapshots = batch.planId === null ? [] : tx.batchTasks(String(batch.batchId))
    for (const entry of snapshots) {
      const taskId = String(entry.planTaskId)
      const record = tx.planTask(String(batch.planId), taskId)
      if (record === undefined) throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' no longer exists in the plan')
      if (record.status !== 'implemented' && record.status !== 'accepted') {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + record.status + '; a batch cannot be accepted before its work is implemented')
      }
      // The batch evaluated the frozen snapshot. A task whose content changed
      // after that freeze was never implemented or re-verified by this batch, so
      // writing `accepted` onto the new content would grant an unearned state.
      if (!taskContentMatchesSnapshot(record, entry.snapshot)) {
        throw new FusionModeError(
          'INVALID_STATE',
          'task ' + taskId + ' was revised after batch ' + String(batch.batchId) + ' froze its snapshot; this acceptance judged the frozen content and cannot accept the current content. Define a new batch for the revised task.',
        )
      }
      for (const dependency of entry.snapshot.dependsOn) {
        const inBatch = snapshots.some(other => String(other.planTaskId) === dependency)
        if (inBatch) continue
        const target = tx.planTask(String(batch.planId), dependency)
        if (target === undefined || target.status !== 'accepted') {
          throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' depends on ' + dependency + ', which is not accepted yet')
        }
      }
    }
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
        if (!evidence.originKnown) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable task attribution')
        const attributed = String(evidence.userTaskId ?? '') === String(batch.userTaskId) ||
          (evidence.batchId !== null && String(evidence.batchId) === batchId) ||
          (evidence.sourceRole === 'lead' && String(evidence.nativeSessionId) === leadSessionId &&
            (taskStart === null || evidence.createdAt >= taskStart))
        if (!attributed) throw new FusionModeError('NOT_AUTHORIZED', 'evidence ' + ref + ' belongs to another user task or batch')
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
    if (tasks.length === 0 || !tasks.every(task => isTerminalPlanTaskStatus(task.status))) return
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
      epoch: collaboration.epoch + 1, pendingHandoffId: null, activeUserTaskId: null, activeBatchId: null, reasonCode: 'user-stop',
      convergence: 'cancel-requested', convergenceReason: null,
    }
    const updated = this.recordEvent(tx, next, 'collaboration.stopped', null, null, { reason, liveActivations: liveActivations.map(activation => String(activation.activationId)) })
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
   * @param leadSessionId - domain to settle.
   */
  markConverged(leadSessionId: NativeSessionId): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        if (collaboration.convergence !== 'cancel-requested') return
        // A cancellation that has not been observed must not be declared settled:
        // an activation that is still prepared/starting/started may yet produce a
        // native effect, and an in-flight journaled effect has no proven outcome.
        const effective = tx.activations().filter(activation =>
          activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')
        if (effective.length > 0) return
        // A sent effect has no proven outcome yet; an uncertain effect already
        // lost its receipt. Neither may be reported as a settled cancellation:
        // native work ending and an external effect having a known result are
        // different facts, and only the recovery path can resolve the latter.
        if (tx.effectsInState('sent').length > 0 || tx.effectsInState('uncertain').length > 0) {
          const next: CollaborationRecord = {
            ...collaboration,
            convergence: 'uncertain',
            convergenceReason: 'native work ended, but an effect outcome is still unknown',
          }
          this.recordEvent(tx, next, 'control.convergence-uncertain', null, null, { reason: 'unknown effect outcome' })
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
  setRouteOverride(leadSessionId: LeadSessionId, role: 'lead' | 'sidekick', route: Required<Pick<ModelRoute, 'provider' | 'model'>> & Pick<ModelRoute, 'reasoningEffort'>): RouteOverrideRecord {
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
    const collaboration = this.store.getCollaboration(leadSessionId)
    if (collaboration === undefined) return null
    const facts = {
      phase: collaboration.phase,
      reasonCode: collaboration.reasonCode,
      effects: this.store.listEffects(leadSessionId).filter(effect => effect.state === 'uncertain').map(effect => String(effect.effectId)).sort(),
      activations: this.store.listActivations(leadSessionId).filter(activation => activation.state === 'uncertain').map(activation => String(activation.activationId)).sort(),
      approvals: this.store.listApprovals(leadSessionId).filter(approval => approval.state === 'uncertain').map(approval => approval.approvalId).sort(),
      batches: this.store.listBatches(leadSessionId).filter(batch => batch.status === 'cancelled').map(batch => String(batch.batchId)).sort(),
    }
    const occurrenceKey = hashPayload(facts)
    const existing = this.store.listRecoveryCases(leadSessionId).find(candidate =>
      (candidate.state === 'open' || candidate.state === 'awaiting-user') &&
      recoveryOccurrenceKeyOf(candidate) === occurrenceKey)
    if (existing !== undefined) return existing.caseId
    // A fresh occurrence identity. The old hash-of-facts id could not tell a
    // re-observation from a new fault with the same facts; the durable open
    // case is now the idempotency anchor, not the id formula.
    const caseId = 'recovery-' + randomUUID().replaceAll('-', '')
    const stamp = this.nowIso()
    return this.openRecoveryCase({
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
      createdAt: stamp,
      updatedAt: stamp,
    })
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
      if (existing !== undefined) return { resumed: true, replayed: true, stopped: false, authority: executionAuthorityOf(collaboration), reason: null }
    }
    if (!collaboration.pauseRequested) return { resumed: false, replayed: false, stopped: false, authority: executionAuthorityOf(collaboration), reason: 'the collaboration domain is not paused' }
    // Resume starts a new execution generation, so the withdrawn one must have
    // really converged: `cancel-requested` still has live native work, and an
    // `uncertain` convergence means the cancellation outcome is unproven.
    if (collaboration.convergence !== 'settled') {
      return {
        resumed: false,
        replayed: false,
        stopped: false,
        authority: executionAuthorityOf(collaboration),
        reason: 'the native cancellation has not converged (' + collaboration.convergence + '); Resume is refused until it is observed',
      }
    }
    const effective = tx.activations().filter(activation =>
      activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')
    if (effective.length > 0) {
      return {
        resumed: false,
        replayed: false,
        stopped: false,
        authority: executionAuthorityOf(collaboration),
        reason: 'an activation of the withdrawn generation is still effective; Resume is refused',
      }
    }
    // Defensive authority re-check. Resume starts a new execution generation, so
    // no unresolved native fact of the withdrawn one may remain. The durable
    // facts are read again here instead of trusting the convergence flag: a
    // startup pass, a stale status or a failed persistence could each have left
    // that flag more optimistic than the real journal.
    const unresolved = tx.effectsInState('sent').length + tx.effectsInState('uncertain').length
    if (unresolved > 0) {
      return {
        resumed: false,
        replayed: false,
        stopped: false,
        authority: executionAuthorityOf(collaboration),
        reason: 'unknown native outcomes of the withdrawn generation remain unresolved (' + String(unresolved) + '); confirm the recovery case before resuming',
      }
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
      for (const task of tx.userTasks()) {
        if (task.status === 'active' || task.status === 'awaiting-acceptance') tx.updateUserTaskStatus(task.userTaskId, 'cancelled', stamp)
      }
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
    const unknownEffects = [...tx.effectsInState('uncertain')]
    for (const effect of unknownEffects) {
      tx.updateEffect(effect.effectId, 'acknowledged', effect.nativeReceipt, 'the user acknowledged an unknown native outcome; it is not proven converged', stamp)
    }
    // Acknowledging an effect settles the decision, not the native fact. An
    // Activation frozen at restart is an unresolved native fact of its own (it
    // was started and never reported its end), and the user cannot prove it
    // either, so the two sets are counted separately and neither may be
    // dropped: an activation-only case must stay honestly uncertain.
    const unknownActivations = tx.activations().filter(activation => activation.state === 'uncertain').length
    const unknown = unknownEffects.length + unknownActivations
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
    this.recordEvent(tx, next, 'recovery.confirmed', request.actor.sessionId, null, { caseId: record.caseId, unknownEffects: unknownEffects.length, unknownActivations })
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
      throw new FusionModeError('STOPPED', 'the collaboration domain was stopped by the user; no query is served')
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
      return this.fitPage(records, limit, (kept) => {
        const last = kept[kept.length - 1]
        return last === undefined ? null : encodeCursor({ scopeTag: scope.scopeTag, filter, order, position: { primary: last.seq, secondary: '' } })
      })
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
      const page = this.fitPage(hits, limit, (kept) => {
        const record = rows[kept.length - 1]
        return record === undefined
          ? null
          : encodeCursor({ scopeTag: scope.scopeTag, filter, order, position: { primary: record.occurrenceSeq, secondary: record.evidenceId } })
      }, (hit) => hit.bytes)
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
  async recordToolOccurrence(request: { readonly leadSessionId: LeadSessionId; readonly phase: 'call' | 'result'; readonly occurrence: EvidenceOccurrence }): Promise<void> {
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
        const pending = request.phase === 'result' ? tx.pendingEvidenceOf(occurrence.nativeSessionId, occurrence.nativeCallId) : undefined
        // 2. A result cannot belong to a call that happens after it. When the only
        //    pending occurrence starts later than this result event, the two are
        //    different facts and must not be paired.
        const paired = pending !== undefined
          && (pending.callEventSeq === null || occurrence.resultEventSeq === null || pending.callEventSeq <= occurrence.resultEventSeq)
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
        const callBinding = request.phase === 'call' ? tx.bindingBySession(brandAs<'NativeSessionId'>(occurrence.nativeSessionId)) : undefined
        const attribution = paired === undefined
          ? request.phase === 'call' && callBinding !== undefined
            ? {
                role: callBinding.role,
                userTaskId: callBinding.userTaskId,
                batchId: callBinding.batchId,
                activationId: callBinding.activationId,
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
      return this.globalOutcomeOf(tx, replay)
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
      // The Lead's own share of the plan is accepted here, in the same structured
      // transaction as the global conclusion: a formal verdict bound to the task
      // content the Lead implemented, never a direct status write and never a
      // batch pass. A Lead-assigned task has no Sidekick batch, so this is the
      // only legal acceptance path for it.
      if (input.taskAcceptances !== undefined && input.taskAcceptances.length > 0) {
        this.applyLeadTaskAcceptancesTx(tx, collaboration, binding, plan, plan.revision, input.taskAcceptances, request, this.nowIso())
      }
      const tasks = tx.planTasksOf(plan.planId)
      const unfinished = tasks.filter(task => !isTerminalPlanTaskStatus(task.status))
      if (unfinished.length > 0) {
        const leadPending = unfinished.filter(task => task.assignee === 'lead' && task.status === 'implemented').map(task => String(task.planTaskId))
        if (leadPending.length > 0) {
          throw new FusionModeError(
            'INVALID_STATE',
            'Lead-owned tasks ' + leadPending.join(', ') + ' are implemented but not accepted; submit their structured acceptance through taskAcceptances',
          )
        }
        throw new FusionModeError('INVALID_STATE', 'plan tasks are not finished: ' + unfinished.map(task => String(task.planTaskId) + ' (' + task.status + ')').join(', '))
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
      const status = userTask.status === 'active' ? 'active' : userTask.status
      return { userTaskId: String(userTaskId), status, verdict: 'fail', acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified }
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
      const task = tx.planTask(plan.planId, taskId)
      if (task === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' does not belong to the current plan')
      if (task.assignee !== 'lead') {
        throw new FusionModeError('NOT_AUTHORIZED', 'task ' + taskId + ' is not assigned to the Lead; Sidekick work is accepted through its batch')
      }
      if (task.status === 'accepted') throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is already accepted')
      if (task.status !== 'implemented') {
        throw new FusionModeError('INVALID_STATE', 'task ' + taskId + ' is ' + task.status + '; only an implemented Lead task can be accepted')
      }
      const evaluation = evaluateCriteria(task.criteria, submission.criteriaResults, submission.verdict, 'task ' + taskId)
      this.assertLeadTaskEvidence(tx, collaboration, task, evaluation.records, submission.verdict)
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
        note: note.length === 0 ? null : note,
        summary: null,
        // The enclosing operation identity is unique per native call; the task
        // suffix keeps each task conclusion its own idempotent key.
        operationKey: brandAs<'OperationKey'>(String(request.operationKey) + '#task#' + taskId),
        payloadHash: hashPayload({ planRevision, taskId, submission }),
        sourceSessionId: binding.nativeSessionId,
        createdAt: stamp,
      })
      if (submission.verdict === 'fail') {
        this.appendAudit(tx, 'task.acceptance-failed', binding.nativeSessionId, null, {
          planTaskId: taskId, acceptanceId, failedCriteria: evaluation.failed, unverifiedCriteria: evaluation.unverified,
        })
        continue
      }
      tx.updatePlanTaskStatus(plan.planId, taskId, 'accepted', task.revision + 1, stamp)
      this.appendAudit(tx, 'task.accepted', binding.nativeSessionId, null, { planTaskId: taskId, acceptanceId, planRevision })
    }
  }

  /**
   * Refuse Lead-task acceptance evidence that cannot support the conclusion.
   * @param tx - domain transaction.
   * @param collaboration - aggregate observed inside the transaction.
   * @param task - Lead-assigned experimental task being accepted.
   * @param records - per-criterion conclusions.
   * @param verdict - overall task verdict.
   */
  private assertLeadTaskEvidence(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    task: PlanTaskRecord,
    records: readonly CriterionResultRecord[],
    verdict: 'pass' | 'fail',
  ): void {
    const scope = this.scopeOf(collaboration)
    const userTask = tx.userTask(String(task.userTaskId))
    const taskStart = userTask?.createdAt ?? null
    for (const result of records) {
      for (const ref of result.evidenceRefs) {
        const authorized = authorizeRef(ref, 'ev', scope)
        const evidence = tx.toolEvidenceByRefs([authorized.rawId])[0]
        if (evidence === undefined) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' does not exist in this collaboration domain')
        if (evidence.category !== 'work') throw new FusionModeError('INVALID_ARGUMENT', 'evidence ' + ref + ' is a control call, not raw work evidence')
        if (!evidence.originKnown) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable task attribution')
        const attributed = String(evidence.userTaskId ?? '') === String(task.userTaskId) ||
          (evidence.sourceRole === 'lead' && String(evidence.nativeSessionId) === String(collaboration.leadSessionId) &&
            (taskStart === null || evidence.createdAt >= taskStart))
        if (!attributed) throw new FusionModeError('NOT_AUTHORIZED', 'evidence ' + ref + ' belongs to another user task')
        if (verdict === 'pass' && result.result === 'pass') {
          if (evidence.resultStatus !== 'success') throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.resultStatus + ', not a successful tool result')
          if (evidence.completeness === 'unavailable' || evidence.completeness === 'pruned') {
            throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' is ' + evidence.completeness + ' and cannot prove a pass')
          }
        }
      }
    }
  }

  /** Project one replayed global acceptance. */
  private globalOutcomeOf(tx: FusionTransaction, record: AcceptanceRecord): GlobalAcceptOutcome {
    const failed: string[] = []
    const unverified: string[] = []
    for (const result of record.criteria) {
      if (result.result === 'fail') failed.push(result.criterionId)
      if (result.result === 'unverified') unverified.push(result.criterionId)
    }
    const userTask = tx.userTask(String(record.userTaskId))
    return {
      userTaskId: String(record.userTaskId),
      status: userTask?.status ?? 'active',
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
        if (!evidence.originKnown) throw new FusionModeError('EVIDENCE_UNAVAILABLE', 'evidence ' + ref + ' has no provable task attribution')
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
  private taskCriteriaUnion(tasks: readonly PlanTaskRecord[]): readonly import('@dsh-fusion-mode/contracts').CriterionInput[] {
    const union = new Map<string, import('@dsh-fusion-mode/contracts').CriterionInput>()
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
