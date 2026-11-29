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
  mergeRoutes,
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
  type ActivationId,
  type ActivationIntentRecord,
  type BatchId,
  type BatchRecord,
  type CollaborationRecord,
  type CollabCommunicateOutput,
  type CommunicationRecord,
  type ContinuationRecord,
  type EffectId,
  type EffectRecord,
  type AssembledActivationContext,
  type ContinuationFallbackReason,
  type ExecutionAuthority,
  type FusionHandoffKind,
  type FusionRole,
  type FusionRoutingConfig,
  type HandoffId,
  type HandoffRecord,
  type LeadSessionId,
  type ModelRoute,
  type NativeSessionId,
  type RoleBindingRecord,
  type ToolEvidenceRecord,
  type UserTaskId,
} from '@dsh-fusion-mode/contracts'
import { DomainCommandQueue } from './application/command-queue.ts'
import type {
  AbandonBatchRequest,
  AcceptBatchRequest,
  ActivationContextPlan,
  ActivationStartPlan,
  BatchDecisionOutcome,
  BoundaryOutcome,
  CommunicateRequest,
  CompleteUserTaskRequest,
  DomainSnapshot,
  ExecutionDecision,
  FusionCoordinatorOptions,
  FusionLogger,
  HandoffAcceptance,
  LeadSessionObservation,
  PrepareHandoffRequest,
  ReportDeliveryPlan,
  ResumeActivationPlan,
  SettlementOutcome,
  SidekickClaim,
  SidekickClaimRequest,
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
import { assembleActivationContext } from './application/context-assembly.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from './domain/cursor.ts'
import { resolveContinuationStrategy } from './domain/continuation.ts'
import { deriveEvidenceId, type EvidenceOccurrence } from './evidence/index.ts'
import { deriveEffectKey, deriveOperationKey, hashPayload } from './domain/identity.ts'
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
      stopReason: null,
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
    const phaseAdmits = binding.role === 'lead' ? authority.phase === 'lead-active' : authority.phase === 'sidekick-active'
    if (!phaseAdmits) {
      return { allowed: false, code: 'INVALID_STATE', reason: `the ${binding.role} role cannot execute business tools while the domain is ${authority.phase}` }
    }
    return { allowed: true }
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
      audit: this.store.listAuditEvents(leadSessionId),
    }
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
    const leadBinding = this.store.findRoleBindingBySession(brandAs<'NativeSessionId'>(String(leadSessionId)))
    const base = leadBinding !== undefined && isCompleteRoute(leadBinding.route)
      ? leadBinding.route
      : this.routing.lead ?? {}
    const merged = mergeRoutes(base, this.routing.sidekick ?? {})
    if (!isCompleteRoute(merged)) {
      throw new FusionModeError(
        'INVALID_ARGUMENT',
        'no complete Sidekick model route is configured; set routing.sidekick.provider/model or give the Lead a native model selection',
      )
    }
    return merged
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
   * Stop one collaboration domain durably.
   *
   * The Stop path deliberately bypasses the command queue: it writes its latch
   * in one short synchronous transaction so a command waiting on a native
   * effect or a user approval can never delay the user's Stop.
   * @param leadSessionId - domain to stop.
   * @param reason - operator-facing reason retained for audit.
   * @returns the durable outcome and the activations to cancel natively.
   */
  stop(leadSessionId: NativeSessionId, reason: string): StopOutcome {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      const outcome = this.store.transaction(lead, tx => this.stopTx(tx, lead, reason))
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
    if (input.batchId !== undefined) throw new FusionModeError('INVALID_ARGUMENT', 'a new delegation must not name an existing batch')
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
    const batchId = brandAs<'BatchId'>(this.generateId('batch'))
    const activationId = brandAs<'ActivationId'>(this.generateId('act'))
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    const reservedSessionId = brandAs<'NativeSessionId'>(this.nextSessionId())
    tx.insertBatch({
      leadSessionId: collaboration.leadSessionId,
      batchId,
      userTaskId,
      planRevision: 0,
      revision: 1,
      objective: input.message,
      constraints: [],
      criteria: [],
      taskIds: [],
      sidekickSessionId: reservedSessionId,
      status: 'delegating',
      createdAt: stamp,
      updatedAt: stamp,
    })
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
    const expectedStatus = input.kind === 'return_to_batch' ? 'awaiting-decision' : 'awaiting-review'
    if (batch.status !== expectedStatus && !(input.kind === 'rework' && batch.status === 'rework')) throw new FusionModeError('INVALID_STATE', `batch ${input.batchId} is ${batch.status}; a ${input.kind} handoff requires ${expectedStatus}`)
    if (batch.sidekickSessionId === null) throw new FusionModeError('INVALID_STATE', `batch ${input.batchId} has no Sidekick Session`)
    const sidekick = batch.sidekickSessionId
    const sidekickBinding = tx.bindingBySession(sidekick)
    if (sidekickBinding === undefined || sidekickBinding.role !== 'sidekick') throw new FusionModeError('INVALID_STATE', 'the batch Sidekick has no durable role binding')
    if (sidekickBinding.lifecycle !== 'retained' && sidekickBinding.lifecycle !== 'live') throw new FusionModeError('INVALID_STATE', `the batch Sidekick binding is ${sidekickBinding.lifecycle}; it can no longer be resumed`)
    const previous = tx.activationBySession(sidekick)
    if (previous === undefined || (previous.state !== 'delivered' && previous.state !== 'failed')) throw new FusionModeError('INVALID_STATE', 'the previous Sidekick activation has not settled yet')
    if (input.kind === 'rework') {
      assertBatchTransition(batch.status, 'rework')
      tx.updateBatchStatus(batch.batchId, 'rework', this.nowIso())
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
      materials: this.renderMaterials(tx, handoff.communicationRefs),
      context: this.activationContextPlan(tx, activation),
    }
  }

  /** Build one resume plan inside a transaction. */
  private resumePlanOf(tx: FusionTransaction, activation: ActivationIntentRecord, handoff: HandoffRecord, effect: EffectRecord): ResumeActivationPlan {
    const collaboration = this.requireCollaboration(tx)
    return {
      kind: 'resume', leadSessionId: collaboration.leadSessionId, activationId: activation.activationId, handoffId: handoff.handoffId,
      effectId: effect.effectId, expectedEpoch: effect.expectedEpoch, sessionId: activation.nativeSessionId, preset: this.sidekickPreset,
      route: activation.route, batchId: activation.batchId, handoffKind: handoff.kind === 'rework' ? 'rework' : 'return_to_batch',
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
      materials: handoff.communicationRefs
        .map(ref => communications.find(record => String(record.recordId) === String(ref)))
        .filter((record): record is NonNullable<typeof record> => record !== undefined)
        .map(record => '[' + String(record.recordId) + '] ' + record.content),
      context,
    }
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

  /** Mark one report-delivery effect sent and rebuild its plan inside a short transaction. */
  private markReportSentTx(tx: FusionTransaction, effectId: EffectId): ReportDeliveryPlan | null {
    const collaboration = this.requireCollaboration(tx)
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'intended' || effect.handoffId === null || effect.effectType !== 'deliver-completion') return null
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return null
    if (effect.expectedEpoch !== collaboration.epoch) return null
    const handoff = tx.handoff(String(effect.handoffId))
    if (handoff === undefined || handoff.phase !== 'committed') return null
    if (handoff.kind !== 'escalate' && handoff.kind !== 'complete') return null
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
  private settleActivationTx(tx: FusionTransaction, request: { readonly activationId: ActivationId; readonly report: string; readonly stopReason: string }): SettlementOutcome {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(request.activationId))
    if (activation === undefined) return { kind: 'none', reason: 'unknown activation' }
    if (activation.state !== 'started') return { kind: 'none', reason: 'the activation is ' + activation.state + ', not started' }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return { kind: 'none', reason: 'the collaboration domain is frozen' }
    const reportHandoff = this.reportHandoffOf(tx, activation.activationId)
    if (reportHandoff === undefined) {
      this.recordAbnormalEnd(tx, collaboration, activation, request.stopReason)
      return { kind: 'none', reason: 'the activation ended without a report handoff; the batch remains awaiting a Lead decision' }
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

  /** Record an activation that ended without a legal report handoff. */
  private recordAbnormalEnd(tx: FusionTransaction, collaboration: CollaborationRecord, activation: ActivationIntentRecord, stopReason: string): void {
    const stamp = this.nowIso()
    tx.updateActivation(activation.activationId, 'failed', stamp)
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle === 'live') tx.updateRoleBindingIdentity(binding.nativeSessionId, { lifecycle: 'retained', endedAt: null })
    const batch = activation.batchId === null ? undefined : tx.batch(String(activation.batchId))
    if (batch !== undefined && (batch.status === 'active' || batch.status === 'rework')) tx.updateBatch(batch.batchId, 'awaiting-decision', batch.sidekickSessionId, stamp)
    const next: CollaborationRecord = {
      ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      epoch: collaboration.epoch + 1, reasonCode: 'sidekick-ended-without-handoff',
    }
    this.recordEvent(tx, next, 'activation.ended-without-handoff', activation.nativeSessionId, null, { stopReason, batchId: activation.batchId })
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

  /** Accept one batch and end its Sidekick logical identity. */
  private acceptBatchTx(tx: FusionTransaction, request: AcceptBatchRequest): BatchDecisionOutcome {
    const { collaboration, binding } = this.validateLeadActor(tx, request.actor)
    const batch = tx.batch(request.input.batchId)
    if (batch === undefined) throw new FusionModeError('INVALID_ARGUMENT', `batch ${request.input.batchId} does not exist in this collaboration domain`)
    if (collaboration.pendingHandoffId !== null) throw new FusionModeError('INVALID_STATE', 'a handoff is still pending its safety boundary')
    assertBatchTransition(batch.status, 'accepted')
    const stamp = this.nowIso()
    tx.updateBatchStatus(batch.batchId, 'accepted', stamp)
    const sidekick = batch.sidekickSessionId
    if (sidekick !== null) {
      const sidekickBinding = tx.bindingBySession(sidekick)
      if (sidekickBinding !== undefined && sidekickBinding.lifecycle !== 'ended') tx.updateRoleBindingIdentity(sidekick, { lifecycle: 'ended', endedAt: stamp })
      const activation = tx.activationBySession(sidekick)
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting' || activation.state === 'started')) tx.updateActivation(activation.activationId, 'cancelled', stamp)
    }
    tx.insertAcceptance({
      leadSessionId: collaboration.leadSessionId, acceptanceId: this.generateId('accept'), userTaskId: batch.userTaskId, batchId: batch.batchId,
      revision: batch.revision, verdict: 'pass', criteria: [], sourceSessionId: binding.nativeSessionId, createdAt: stamp,
    })
    const next: CollaborationRecord = {
      ...collaboration, phase: 'lead-active', ownerSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      activeBatchId: String(collaboration.activeBatchId) === String(batch.batchId) ? null : collaboration.activeBatchId,
    }
    this.recordEvent(tx, next, 'batch.accepted', binding.nativeSessionId, null, { batchId: batch.batchId, note: request.input.note ?? null })
    // The repair supplement is recorded after the acceptance event so its audit
    // sequence continues this transaction's aggregate instead of colliding with it.
    const repair = request.input.repairSupplement
    if (repair !== undefined) this.recordRepairSupplementTx(tx, collaboration, binding, batch.batchId, batch.userTaskId, repair)
    return { batchId: batch.batchId, status: 'accepted' }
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
  private stopTx(tx: FusionTransaction, leadSessionId: LeadSessionId, reason: string): StopOutcome {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) return { persisted: false, alreadyStopped: false, authority: null, liveActivations: [], failure: 'no collaboration domain' }
    if (collaboration.stopRequested) return { persisted: true, alreadyStopped: true, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    const stamp = this.nowIso()
    const liveActivations: StoppedActivation[] = []
    for (const handoff of tx.handoffsInPhase('prepared')) {
      tx.updateHandoff({ ...handoff, phase: 'rejected', reason: 'the user stopped the collaboration', updatedAt: stamp })
      if (handoff.activationId !== null) tx.updateActivation(String(handoff.activationId), 'cancelled', stamp)
      if (handoff.batchId !== null) {
        const batch = tx.batch(String(handoff.batchId))
        if (batch !== undefined && isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
      }
      if (handoff.continuationId !== null) tx.updateContinuation(String(handoff.continuationId), 'revoked')
    }
    for (const handoff of tx.handoffsInPhase('committed')) {
      const phase = handoff.kind === 'complete' || handoff.kind === 'escalate' ? 'cancelled' as const : 'uncertain' as const
      tx.updateHandoff({ ...handoff, phase, reason: 'the user stopped the collaboration', updatedAt: stamp })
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
      if (binding.role === 'sidekick' && binding.lifecycle !== 'ended') tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
    }
    for (const batch of tx.batches()) if (isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
    for (const task of tx.userTasks()) if (task.status === 'active' || task.status === 'awaiting-acceptance') tx.updateUserTaskStatus(task.userTaskId, 'cancelled', stamp)
    for (const continuation of tx.continuations()) if (continuation.state === 'candidate' || continuation.state === 'valid') tx.updateContinuation(continuation.continuationId, 'revoked')
    for (const effect of tx.effectsInState('intended')) tx.updateEffect(effect.effectId, 'failed', null, 'the user stopped the collaboration before the effect was sent', stamp)
    for (const effect of tx.effectsInState('sent')) tx.updateEffect(effect.effectId, 'uncertain', null, 'the user stopped the collaboration while the native effect was in flight', stamp)
    const next: CollaborationRecord = {
      ...collaboration, stopRequested: true, stopReason: reason, phase: 'stopped', ownerSessionId: null,
      epoch: collaboration.epoch + 1, pendingHandoffId: null, activeUserTaskId: null, activeBatchId: null, reasonCode: 'user-stop',
    }
    const updated = this.recordEvent(tx, next, 'collaboration.stopped', null, null, { reason, liveActivations: liveActivations.map(activation => String(activation.activationId)) })
    return { persisted: true, alreadyStopped: false, authority: executionAuthorityOf(updated), liveActivations, failure: null }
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
        const pending = request.phase === 'result' ? tx.pendingEvidenceOf(occurrence.nativeSessionId, occurrence.nativeCallId) : undefined
        const occurrenceSeq = pending === undefined ? occurrence.occurrenceSeq : pending.occurrenceSeq
        const binding = pending === undefined ? tx.bindingBySession(brandAs<'NativeSessionId'>(occurrence.nativeSessionId)) : undefined
        const toolName = occurrence.toolName.length > 0 ? occurrence.toolName : pending?.toolName ?? 'unknown-tool'
        const attribution = pending === undefined
          ? {
              role: binding === undefined ? null : binding.role,
              userTaskId: binding === undefined ? null : binding.userTaskId,
              batchId: binding === undefined ? null : binding.batchId,
              activationId: binding === undefined ? null : binding.activationId,
              originKnown: binding !== undefined,
            }
          : {
              role: pending.sourceRole,
              userTaskId: pending.userTaskId,
              batchId: pending.batchId,
              activationId: pending.activationId,
              originKnown: pending.originKnown,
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
          callEventSeq: pending === undefined ? occurrence.callEventSeq : pending.callEventSeq,
          resultEventSeq: occurrence.resultEventSeq,
          occurrenceSeq,
          toolName,
          category: occurrence.category,
          argumentsJson: pending?.argumentsJson ?? occurrence.argumentsJson,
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
          createdAt: pending?.createdAt ?? stamp,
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
   * Record one Lead repair supplement.
   * @param tx - domain transaction.
   * @param collaboration - current aggregate.
   * @param binding - trusted Lead binding.
   * @param batchId - batch the supplement applies to.
   * @param userTaskId - user task attribution.
   * @param submission - Lead-supplied facts and references.
   */
  private recordRepairSupplementTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    batchId: BatchId,
    userTaskId: UserTaskId,
    submission: RepairSupplementSubmission,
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
      if (base.state === 'revoked' || base.state === 'candidate') {
        throw new FusionModeError('NOT_AUTHORIZED', 'a repair supplement may only refine a published continuation of this domain')
      }
    }
    const evidenceRefs = this.resolveEvidenceRefs(tx, scope, submission.evidenceRefs)
    const operationKey = deriveOperationKey({
      kind: 'repair',
      leadSessionId: String(collaboration.leadSessionId),
      sourceSessionId: String(binding.nativeSessionId),
      rootCallId: String(batchId),
      callId: hashPayload(facts),
    })
    if (tx.repairSupplementByOperationKey(String(operationKey)) !== undefined) return
    const stamp = this.nowIso()
    tx.insertRepairSupplement({
      leadSessionId: collaboration.leadSessionId,
      supplementId: this.generateId('rep'),
      batchId,
      sourceSessionId: binding.nativeSessionId,
      baseContinuationId: base === undefined ? null : base.continuationId,
      userTaskId,
      revision: tx.nextRepairRevision(String(batchId)),
      facts,
      evidenceRefs: evidenceRefs.map(ref => mintRef(scope, ref)),
      baseContinuationVersion: base === undefined ? null : base.version,
      operationKey,
      scopeTag: scope.scopeTag,
      factsBytes,
      createdAt: stamp,
    })
    this.appendAudit(tx, 'repair-supplement.recorded', binding.nativeSessionId, null, {
      batchId,
      supplementId: this.generateId('audit-repair'),
      baseContinuationId: base === undefined ? null : String(base.continuationId),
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
