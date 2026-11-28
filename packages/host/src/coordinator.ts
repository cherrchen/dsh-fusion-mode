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
 * `sent` durably before the native call, and the receipt re-enters the domain
 * as a new command that re-validates the generation. A crash between commit and
 * receipt therefore leaves a `sent` effect that recovery freezes as uncertain
 * instead of replaying it.
 *
 * @module @dsh-fusion-mode/host/coordinator
 */

import { randomUUID } from 'node:crypto'
import {
  FUSION_MODE_ID,
  brandAs,
  type ActivationId,
  type ActivationIntentRecord,
  type BatchRecord,
  type CollaborationRecord,
  type CollabCommunicateOutput,
  type CollabHandoffKind,
  type CommunicationRecord,
  type EffectId,
  type EffectRecord,
  type ExecutionAuthority,
  type HandoffId,
  type HandoffRecord,
  type LeadSessionId,
  type NativeSessionId,
  type RoleBindingRecord,
} from '@dsh-fusion-mode/contracts'
import { DomainCommandQueue } from './application/command-queue.ts'
import type {
  ActivationAcceptance,
  ActivationStartPlan,
  BoundaryOutcome,
  CommunicateRequest,
  DomainSnapshot,
  ExecutionDecision,
  FusionCoordinatorOptions,
  FusionLogger,
  HandoffAcceptance,
  PrepareCompleteRequest,
  PrepareDelegateRequest,
  SettlementOutcome,
  SidekickClaim,
  SidekickClaimRequest,
  StopOutcome,
  StoppedActivation,
  TrustedActor,
} from './coordinator-types.ts'
import {
  assertCanExecuteBusinessTools,
  assertEpochCurrent,
  executionAuthorityOf,
  isFrozenPhase,
} from './domain/execution.ts'
import { assertBatchAcceptsActivation, assertHandoffKindForRole } from './domain/handoff.ts'
import { deriveEffectKey } from './domain/identity.ts'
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

  private readonly authorities = new Map<string, ExecutionAuthority>()

  private readonly bindingsBySession = new Map<string, RoleBindingRecord>()

  private readonly domains = new Set<string>()

  constructor(options: FusionCoordinatorOptions) {
    this.store = options.store
    this.now = options.now ?? (() => new Date())
    this.logger = options.logger
    this.nextSessionId = options.nextSessionId ?? (() => `fusion-sidekick-${randomUUID()}`)
    this.generateId = options.generateId ?? (prefix => `${prefix}_${randomUUID()}`)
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
   * Record that a Lead turn started, moving an idle domain into lead-active.
   *
   * Session events are delivered synchronously before the turn's tool calls, so
   * the projection is current when the first pre-execute listener runs.
   * @param leadSessionId - the trusted Fusion root Session.
   */
  leadTurnStarted(leadSessionId: NativeSessionId): void {
    const lead = brandAs<'LeadSessionId'>(String(leadSessionId))
    try {
      this.store.transaction(lead, tx => {
        const collaboration = tx.collaboration()
        if (collaboration === undefined) return
        if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) return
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
   *
   * A bound Sidekick maps to its Lead; a Session with an existing collaboration
   * aggregate is that domain's Lead. Anything else has no trustworthy domain.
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
   * Evaluate whether a bound Session may execute a business tool right now.
   * @param sessionId - native Session id.
   * @returns the decision; non-Fusion Sessions are not bound and report refusal.
   */
  evaluateExecution(sessionId: string): ExecutionDecision {
    const binding = this.bindingsBySession.get(sessionId)
    if (binding === undefined) {
      return { allowed: false, code: 'NOT_AUTHORIZED', reason: 'this Session is not bound to a collaboration domain' }
    }
    const authority = this.authorities.get(binding.leadSessionId)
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
   * Verify one freshly created child Session against its persisted activation.
   *
   * A Session is recognized as a Fusion Sidekick only when a durable activation
   * intent reserved exactly its id and the native parent and preset agree. A
   * Session that merely selected the Sidekick preset has no claim.
   * @param request - child identity as recorded in the Session header.
   * @returns the verified claim, or undefined when the child is not a valid Sidekick.
   */
  claimSidekickSession(request: SidekickClaimRequest): SidekickClaim | undefined {
    const located = this.store.findActivationBySession(request.sessionId)
    if (located === undefined) return undefined
    const claim = this.store.transaction(located.leadSessionId, tx => {
      const activation = tx.activationBySession(request.sessionId)
      if (activation === undefined) return undefined
      const binding = tx.bindingBySession(request.sessionId)
      const reason = this.identityMismatch(activation, request, binding)
      if (reason !== null) {
        tx.updateActivation(activation.activationId, 'failed', this.nowIso())
        if (binding !== undefined) tx.updateRoleBinding(binding.nativeSessionId, 'ended', this.nowIso())
        this.appendAudit(tx, 'activation.identity-rejected', request.sessionId, activation.handoffId, { reason })
        return undefined
      }
      const continuation = activation.continuationId === null
        ? null
        : tx.continuation(activation.continuationId)?.prompt ?? null
      tx.updateRoleBinding(request.sessionId, 'live', null)
      this.appendAudit(tx, 'activation.identity-verified', request.sessionId, activation.handoffId, { activationId: activation.activationId, parentSessionId: request.parentSessionId })
      const verifiedBinding = tx.bindingBySession(request.sessionId)
      return verifiedBinding === undefined ? undefined : { binding: verifiedBinding, activation, continuation }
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
      batches: this.store.listBatches(leadSessionId),
      activations: this.store.listActivations(leadSessionId),
      handoffs: this.store.listHandoffs(leadSessionId),
      effects: this.store.listEffects(leadSessionId),
      communications: this.store.listCommunications(leadSessionId),
      continuations: this.store.listContinuations(leadSessionId),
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
    assertEpochCurrent(actor.epoch, collaboration.epoch)
    assertCanExecuteBusinessTools(collaboration, binding)
    return { collaboration, binding }
  }

  /** Explain why a freshly created child Session cannot claim an activation. */
  private identityMismatch(
    activation: ActivationIntentRecord,
    request: SidekickClaimRequest,
    binding: RoleBindingRecord | undefined,
  ): string | null {
    if (activation.state !== 'prepared' && activation.state !== 'starting') {
      return `activation is ${activation.state}, not pending`
    }
    if (request.parentSessionId === undefined) return 'the child Session records no parentSession'
    if (request.parentSessionId !== String(activation.sourceSessionId)) {
      return `the child parentSession ${request.parentSessionId} does not match the recorded source ${String(activation.sourceSessionId)}`
    }
    if (request.expectedPreset !== null && request.sessionPreset !== request.expectedPreset) {
      return `the child preset ${String(request.sessionPreset)} does not match ${request.expectedPreset}`
    }
    if (binding === undefined) return 'the reserved Session has no role binding'
    if (binding.role !== 'sidekick') return 'the reserved Session is not bound as a Sidekick'
    return null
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
          return { recordRef: existing.recordId, seq: existing.seq }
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
        return { recordRef: record.recordId, seq: record.seq }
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
   * The method never starts a native Agent: it writes the prepared intent, the
   * activation prebinding and the destination batch, and freezes the source by
   * leaving the domain without an owner.
   * @param request - delegation or completion command.
   * @returns the model-facing acceptance.
   */
  async prepareHandoff(request: PrepareDelegateRequest | PrepareCompleteRequest): Promise<HandoffAcceptance> {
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
   * Mark the start effect as sent immediately before the native activation call.
   *
   * The write-ahead marker is what lets recovery distinguish "never attempted"
   * from "outcome unknown"; it must be committed before the caller invokes the
   * native seam.
   * @param request - domain and activation to start.
   * @returns the start plan the host must execute.
   */
  async beginActivationStart(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId }): Promise<ActivationStartPlan> {
    const plan = await this.queue.run(request.leadSessionId, () => {
      const result = this.store.transaction(request.leadSessionId, tx => this.beginActivationStartTx(tx, request.activationId))
      this.refresh(request.leadSessionId)
      return result
    })
    return plan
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
   * resources, so a rejection is a known, safe rollback of the ownership
   * transfer rather than an uncertain effect.
   * @param request - domain, activation and failure reason.
   */
  async activationStartFailed(request: { readonly leadSessionId: LeadSessionId; readonly activationId: ActivationId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.activationStartFailedTx(tx, request.activationId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Turn one settled activation into the completion delivery the host must run.
   * @param request - domain, activation, report text and native stop reason.
   * @returns the delivery plan, or none when the settlement is stale or frozen.
   */
  async settleActivation(request: {
    readonly leadSessionId: LeadSessionId
    readonly activationId: ActivationId
    readonly report: string
    readonly stopReason: string
  }): Promise<SettlementOutcome> {
    const outcome = await this.queue.run(request.leadSessionId, () => this.settleActivationQueued(request))
    return outcome
  }

  /**
   * Record a successful completion delivery receipt.
   * @param request - domain and journaled delivery effect.
   */
  async completionDelivered(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly receipt: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.completionDeliveredTx(tx, request.effectId, request.receipt))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Record a failed completion delivery.
   * @param request - domain, effect and failure reason.
   */
  async completionDeliveryFailed(request: { readonly leadSessionId: LeadSessionId; readonly effectId: EffectId; readonly reason: string }): Promise<void> {
    await this.queue.run(request.leadSessionId, () => {
      this.store.transaction(request.leadSessionId, tx => this.completionDeliveryFailedTx(tx, request.effectId, request.reason))
      this.refresh(request.leadSessionId)
    })
  }

  /**
   * Stop one collaboration domain durably.
   *
   * The Stop path deliberately bypasses the command queue: it writes its latch
   * in one short synchronous transaction so a command waiting on a native
   * effect or a user approval can never delay the user's Stop. When the durable
   * write fails the result says so; the caller may still cancel live native
   * handles but must not claim the latch was saved.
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
  private prepareHandoffTx(tx: FusionTransaction, request: PrepareDelegateRequest | PrepareCompleteRequest): HandoffAcceptance {
    const { collaboration, binding } = this.validateActor(tx, request.actor)
    assertHandoffKindForRole(binding, request.input.kind)
    const existing = tx.handoffByOperationKey(request.context.operationKey)
    if (existing !== undefined) {
      if (existing.payloadHash !== request.context.payloadHash) {
        throw new FusionModeError('CONFLICT', 'the same native operation was submitted with a different handoff payload')
      }
      return this.acceptanceFor(tx, existing)
    }
    return request.input.kind === 'delegate'
      ? this.prepareDelegateTx(tx, collaboration, binding, request as PrepareDelegateRequest)
      : this.prepareCompleteTx(tx, collaboration, binding, request as PrepareCompleteRequest)
  }

  /** Persist the delegation intent, activation prebinding and destination batch. */
  private prepareDelegateTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    request: PrepareDelegateRequest,
  ): HandoffAcceptance {
    if (collaboration.activeBatchId !== null) {
      const active = tx.batch(String(collaboration.activeBatchId))
      if (active !== undefined && isOpenBatch(active.status)) {
        throw new FusionModeError('INVALID_STATE', `batch ${String(active.batchId)} is still ${active.status}; finish or abandon it before delegating again`)
      }
    }
    const stamp = this.nowIso()
    const userTaskId = collaboration.activeUserTaskId ?? brandAs<'UserTaskId'>(this.generateId('ut'))
    if (collaboration.activeUserTaskId === null) {
      tx.insertUserTask({
        leadSessionId: collaboration.leadSessionId,
        userTaskId,
        status: 'active',
        objective: request.input.message,
        createdAt: stamp,
        updatedAt: stamp,
      })
    }
    const batchId = brandAs<'BatchId'>(this.generateId('batch'))
    const activationId = brandAs<'ActivationId'>(this.generateId('act'))
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    const reservedSessionId = brandAs<'NativeSessionId'>(this.nextSessionId())
    const continuationText = request.strategy === 'continue' ? (request.input.continuation ?? '').trim() : ''
    const continuationId = continuationText.length === 0 ? null : brandAs<'ContinuationId'>(this.generateId('cont'))
    const communicationRefs = (request.input.communicationRefs ?? []).map(ref => brandAs<'CommunicationId'>(ref))
    tx.insertBatch({
      leadSessionId: collaboration.leadSessionId,
      batchId,
      userTaskId,
      planRevision: 0,
      revision: 1,
      objective: request.input.message,
      constraints: [],
      criteria: [],
      taskIds: [],
      sidekickSessionId: reservedSessionId,
      status: 'delegating',
      createdAt: stamp,
      updatedAt: stamp,
    })
    if (continuationId !== null) {
      tx.insertContinuation({
        leadSessionId: collaboration.leadSessionId,
        continuationId,
        batchId,
        sourceSessionId: binding.nativeSessionId,
        userTaskId,
        version: 1,
        prompt: continuationText,
        evidenceRefs: [],
        createdByHandoffId: handoffId,
        state: 'valid',
        createdAt: stamp,
        expiresAt: null,
      })
    }
    tx.insertActivation({
      leadSessionId: collaboration.leadSessionId,
      activationId,
      nativeSessionId: reservedSessionId,
      sourceSessionId: binding.nativeSessionId,
      role: 'sidekick',
      strategy: continuationId === null ? 'fresh' : 'continue',
      route: request.route,
      continuationId,
      userTaskId,
      batchId,
      handoffId,
      epoch: collaboration.epoch,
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
      payloadHash: request.context.payloadHash,
      message: request.input.message,
      communicationRefs,
      phase: 'prepared',
      activationId,
      continuationId,
      reason: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'handoff-pending',
      ownerSessionId: null,
      pendingHandoffId: handoffId,
      activeUserTaskId: userTaskId,
      activeBatchId: batchId,
    }
    this.recordEvent(tx, next, 'handoff.prepared', binding.nativeSessionId, handoffId, {
      kind: 'delegate',
      activationId,
      batchId,
      userTaskId,
      strategy: continuationId === null ? 'fresh' : 'continue',
    })
    return {
      handoffId,
      kind: 'delegate',
      accepted: true,
      activation: {
        activationId,
        sessionId: reservedSessionId,
        strategy: continuationId === null ? 'fresh' : 'continue',
        route: request.route,
        userTaskId,
        batchId,
        continuation: continuationText.length === 0 ? null : continuationText,
      },
    }
  }

  /** Persist the completion intent and its candidate continuation. */
  private prepareCompleteTx(
    tx: FusionTransaction,
    collaboration: CollaborationRecord,
    binding: RoleBindingRecord,
    request: PrepareCompleteRequest,
  ): HandoffAcceptance {
    if (binding.batchId === null) {
      throw new FusionModeError('INVALID_STATE', 'this Sidekick has no batch to complete')
    }
    const batch = tx.batch(String(binding.batchId))
    if (batch === undefined) throw new FusionModeError('INVALID_STATE', 'the Sidekick batch record is missing')
    assertBatchAcceptsActivation(batch)
    const stamp = this.nowIso()
    const handoffId = brandAs<'HandoffId'>(this.generateId('handoff'))
    const continuationText = (request.input.continuation ?? '').trim()
    const continuationId = continuationText.length === 0 ? null : brandAs<'ContinuationId'>(this.generateId('cont'))
    if (continuationId !== null) {
      tx.insertContinuation({
        leadSessionId: collaboration.leadSessionId,
        continuationId,
        batchId: batch.batchId,
        sourceSessionId: binding.nativeSessionId,
        userTaskId: batch.userTaskId,
        version: tx.nextContinuationVersion(String(batch.batchId)),
        prompt: continuationText,
        evidenceRefs: [],
        createdByHandoffId: handoffId,
        state: 'candidate',
        createdAt: stamp,
        expiresAt: null,
      })
    }
    tx.insertHandoff({
      leadSessionId: collaboration.leadSessionId,
      handoffId,
      operationKey: request.context.operationKey,
      sourceSessionId: binding.nativeSessionId,
      sourceRole: 'sidekick',
      kind: 'complete',
      targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      userTaskId: batch.userTaskId,
      batchId: batch.batchId,
      epoch: collaboration.epoch,
      payloadHash: request.context.payloadHash,
      message: request.input.message,
      communicationRefs: (request.input.communicationRefs ?? []).map(ref => brandAs<'CommunicationId'>(ref)),
      phase: 'prepared',
      activationId: binding.activationId,
      continuationId,
      reason: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'handoff-pending',
      ownerSessionId: null,
      pendingHandoffId: handoffId,
      activeBatchId: batch.batchId,
    }
    this.recordEvent(tx, next, 'handoff.prepared', binding.nativeSessionId, handoffId, {
      kind: 'complete',
      batchId: batch.batchId,
      continuationId,
    })
    return { handoffId, kind: 'complete', accepted: true, activation: null }
  }

  /** Rebuild the model-facing acceptance of an already accepted handoff. */
  private acceptanceFor(tx: FusionTransaction, handoff: HandoffRecord): HandoffAcceptance {
    const kind: CollabHandoffKind = handoff.kind === 'complete' ? 'complete' : 'delegate'
    if (handoff.activationId === null) return { handoffId: handoff.handoffId, kind, accepted: true, activation: null }
    const activation = tx.activationById(String(handoff.activationId))
    if (activation === undefined) return { handoffId: handoff.handoffId, kind, accepted: true, activation: null }
    const continuation = activation.continuationId === null ? null : tx.continuation(String(activation.continuationId))?.prompt ?? null
    const activationAcceptance: ActivationAcceptance = {
      activationId: activation.activationId,
      sessionId: activation.nativeSessionId,
      strategy: activation.strategy,
      route: activation.route,
      userTaskId: activation.userTaskId,
      batchId: activation.batchId,
      continuation,
    }
    return { handoffId: handoff.handoffId, kind, accepted: true, activation: activationAcceptance }
  }

  // ------------------------------------------------- boundary internals

  /** Commit or reject a prepared handoff at the safety boundary. */
  private resolveBoundaryTx(
    tx: FusionTransaction,
    request: { readonly handoffId: HandoffId; readonly success: boolean; readonly reason: string | null },
  ): BoundaryOutcome {
    const collaboration = this.requireCollaboration(tx)
    const handoff = tx.handoff(String(request.handoffId))
    if (handoff === undefined) throw new FusionModeError('INVALID_STATE', 'the handoff intent does not exist in this domain')
    if (handoff.phase !== 'prepared') {
      return { kind: 'none', reason: 'the handoff is ' + handoff.phase + ', not prepared' }
    }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) {
      this.rejectHandoffTx(tx, collaboration, handoff, 'the collaboration domain is frozen; the handoff was rejected')
      return { kind: 'none', reason: 'domain-frozen' }
    }
    if (!request.success) {
      this.rejectHandoffTx(tx, collaboration, handoff, request.reason ?? 'the source program failed before its safety boundary')
      return { kind: 'none', reason: 'source-failed' }
    }
    const stamp = this.nowIso()
    const epoch = collaboration.epoch + 1
    if (handoff.kind === 'delegate') {
      if (handoff.activationId === null) {
        throw new FusionModeError('INVALID_STATE', 'a delegation handoff has no reserved activation')
      }
      const activation = tx.activationById(String(handoff.activationId))
      if (activation === undefined) throw new FusionModeError('INVALID_STATE', 'the delegation activation is missing')
      tx.updateHandoff({ ...handoff, phase: 'committed', epoch, targetSessionId: activation.nativeSessionId, updatedAt: stamp })
      tx.updateActivation(activation.activationId, 'starting', stamp, epoch)
      if (handoff.batchId !== null) {
        const batch = tx.batch(String(handoff.batchId))
        if (batch !== undefined) tx.updateBatch(batch.batchId, 'active', activation.nativeSessionId, stamp)
      }
      const effect: EffectRecord = {
        leadSessionId: collaboration.leadSessionId,
        effectId: brandAs<'EffectId'>(this.generateId('effect')),
        operationKey: brandAs<'OperationKey'>(deriveEffectKey(String(handoff.operationKey), 'start-activation')),
        handoffId: handoff.handoffId,
        activationId: activation.activationId,
        effectType: 'start-activation',
        targetSessionId: activation.nativeSessionId,
        expectedEpoch: epoch,
        payloadHash: handoff.payloadHash,
        state: 'intended',
        nativeReceipt: null,
        failureReason: null,
        createdAt: stamp,
        updatedAt: stamp,
      }
      tx.insertEffect(effect)
      const next: CollaborationRecord = {
        ...collaboration,
        phase: 'sidekick-active',
        ownerSessionId: activation.nativeSessionId,
        epoch,
        pendingHandoffId: null,
      }
      this.recordEvent(tx, next, 'handoff.committed', handoff.sourceSessionId, handoff.handoffId, {
        kind: 'delegate',
        activationId: activation.activationId,
        epoch,
        effectId: effect.effectId,
      })
      this.appendAudit(tx, 'activation.intended', handoff.sourceSessionId, handoff.handoffId, {
        activationId: activation.activationId,
        effectId: effect.effectId,
      })
      const continuation = activation.continuationId === null
        ? null
        : tx.continuation(String(activation.continuationId))?.prompt ?? null
      return {
        kind: 'start-activation',
        plan: {
          leadSessionId: collaboration.leadSessionId,
          activationId: activation.activationId,
          handoffId: handoff.handoffId,
          effectId: effect.effectId,
          expectedEpoch: epoch,
          sessionId: activation.nativeSessionId,
          sourceSessionId: activation.sourceSessionId,
          route: activation.route,
          continuation,
          batchId: activation.batchId,
        },
      }
    }
    // Completion: control returns to the Lead, but the Sidekick activation is
    // still running its closing turn. Delivery happens when it settles.
    tx.updateHandoff({
      ...handoff,
      phase: 'committed',
      epoch,
      targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      updatedAt: stamp,
    })
    if (handoff.continuationId !== null) tx.updateContinuation(String(handoff.continuationId), 'valid')
    if (handoff.batchId !== null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined) tx.updateBatch(batch.batchId, 'awaiting-review', batch.sidekickSessionId, stamp)
    }
    const effect: EffectRecord = {
      leadSessionId: collaboration.leadSessionId,
      effectId: brandAs<'EffectId'>(this.generateId('effect')),
      operationKey: brandAs<'OperationKey'>(deriveEffectKey(String(handoff.operationKey), 'deliver-completion')),
      handoffId: handoff.handoffId,
      activationId: null,
      effectType: 'deliver-completion',
      targetSessionId: brandAs<'NativeSessionId'>(String(collaboration.leadSessionId)),
      expectedEpoch: epoch,
      payloadHash: handoff.payloadHash,
      state: 'intended',
      nativeReceipt: null,
      failureReason: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    tx.insertEffect(effect)
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'lead-active',
      ownerSessionId: conversionLead(collaboration),
      epoch,
      pendingHandoffId: null,
    }
    this.recordEvent(tx, next, 'handoff.committed', handoff.sourceSessionId, handoff.handoffId, {
      kind: 'complete',
      epoch,
      continuationId: handoff.continuationId,
      effectId: effect.effectId,
    })
    return { kind: 'none', reason: 'awaiting-activation-settlement' }
  }

  /** Reject one prepared handoff and roll its reservations back safely. */
  private rejectHandoffTx(tx: FusionTransaction, collaboration: CollaborationRecord, handoff: HandoffRecord, reason: string): void {
    const stamp = this.nowIso()
    tx.updateHandoff({ ...handoff, phase: 'rejected', reason, updatedAt: stamp })
    if (handoff.activationId !== null) {
      const activation = tx.activationById(String(handoff.activationId))
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting')) {
        tx.updateActivation(activation.activationId, 'cancelled', stamp)
      }
      if (activation !== undefined) {
        const binding = tx.bindingBySession(activation.nativeSessionId)
        if (binding !== undefined && binding.lifecycle !== 'ended') tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
      }
    }
    if (handoff.batchId !== null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined && isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
    }
    if (handoff.continuationId !== null) tx.updateContinuation(String(handoff.continuationId), 'revoked')
    const frozen = collaboration.stopRequested || isFrozenPhase(collaboration.phase)
    const next: CollaborationRecord = frozen
      ? { ...collaboration, pendingHandoffId: null }
      : {
          ...collaboration,
          phase: 'lead-active',
          ownerSessionId: conversionLead(collaboration),
          epoch: collaboration.epoch + 1,
          pendingHandoffId: null,
        }
    this.recordEvent(tx, next, 'handoff.rejected', handoff.sourceSessionId, handoff.handoffId, { reason })
  }

  /** Mark the start effect sent and build the native start plan. */
  private beginActivationStartTx(tx: FusionTransaction, activationId: ActivationId): ActivationStartPlan {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined) throw new FusionModeError('INVALID_STATE', 'the activation intent does not exist in this domain')
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    if (handoff === undefined) throw new FusionModeError('INVALID_STATE', 'the activation has no handoff')
    if (collaboration.stopRequested) throw new FusionModeError('STOPPED', 'the collaboration domain was stopped by the user')
    if (collaboration.phase !== 'sidekick-active' || collaboration.ownerSessionId !== activation.nativeSessionId) {
      throw new FusionModeError('INVALID_STATE', 'the activation no longer owns execution authority')
    }
    if (activation.state !== 'starting') {
      throw new FusionModeError('INVALID_STATE', 'the activation is ' + activation.state + ', not starting')
    }
    if (handoff.phase !== 'committed') {
      throw new FusionModeError('INVALID_STATE', 'the handoff is ' + handoff.phase + ', not committed')
    }
    const effect = tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'start-activation'))
    if (effect === undefined) throw new FusionModeError('INVALID_STATE', 'the start effect was not journaled')
    if (effect.state === 'sent' || effect.state === 'confirmed') {
      throw new FusionModeError('CONFLICT', 'the native activation start was already attempted for this activation')
    }
    if (effect.state !== 'intended') throw new FusionModeError('INVALID_STATE', 'the start effect is ' + effect.state)
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    this.appendAudit(tx, 'effect.sent', activation.nativeSessionId, handoff.handoffId, { effectId: effect.effectId, effectType: 'start-activation' })
    const continuation = activation.continuationId === null
      ? null
      : tx.continuation(String(activation.continuationId))?.prompt ?? null
    return {
      leadSessionId: collaboration.leadSessionId,
      activationId: activation.activationId,
      handoffId: handoff.handoffId,
      effectId: effect.effectId,
      expectedEpoch: activation.epoch,
      sessionId: activation.nativeSessionId,
      sourceSessionId: activation.sourceSessionId,
      route: activation.route,
      continuation,
      batchId: activation.batchId,
    }
  }

  /** Record a successful activation receipt. */
  private activationStartedTx(tx: FusionTransaction, activationId: ActivationId, receipt: string): void {
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.state !== 'starting') return
    const stamp = this.nowIso()
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    const effect = handoff === undefined
      ? undefined
      : tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'start-activation'))
    if (effect !== undefined) tx.updateEffect(effect.effectId, 'confirmed', receipt, null, stamp)
    tx.updateActivation(activation.activationId, 'started', stamp)
    if (handoff !== undefined && handoff.phase === 'committed') {
      tx.updateHandoff({ ...handoff, phase: 'delivered', updatedAt: stamp })
    }
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle !== 'live') tx.updateRoleBinding(binding.nativeSessionId, 'live', null)
    this.appendAudit(tx, 'activation.started', activation.nativeSessionId, handoff?.handoffId ?? null, { receipt })
    if (handoff !== undefined) this.appendAudit(tx, 'handoff.delivered', activation.nativeSessionId, handoff.handoffId, { receipt })
  }

  /** Record a known activation start failure and roll the ownership transfer back. */
  private activationStartFailedTx(tx: FusionTransaction, activationId: ActivationId, reason: string): void {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(activationId))
    if (activation === undefined || activation.state !== 'starting') return
    const stamp = this.nowIso()
    const handoff = activation.handoffId === null ? undefined : tx.handoff(String(activation.handoffId))
    const effect = handoff === undefined
      ? undefined
      : tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'start-activation'))
    if (effect !== undefined) tx.updateEffect(effect.effectId, 'failed', null, reason, stamp)
    tx.updateActivation(activation.activationId, 'failed', stamp)
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle !== 'ended') tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
    if (handoff !== undefined && handoff.phase === 'committed') {
      tx.updateHandoff({ ...handoff, phase: 'cancelled', reason, updatedAt: stamp })
    }
    if (handoff?.batchId != null) {
      const batch = tx.batch(String(handoff.batchId))
      if (batch !== undefined && isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
    }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) {
      this.appendAudit(tx, 'activation.failed', activation.nativeSessionId, handoff?.handoffId ?? null, { reason })
      return
    }
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'lead-active',
      ownerSessionId: conversionLead(collaboration),
      epoch: collaboration.epoch + 1,
      pendingHandoffId: null,
    }
    this.recordEvent(tx, next, 'activation.failed', activation.nativeSessionId, handoff?.handoffId ?? null, { reason })
  }

  // ------------------------------------------------- settlement internals

  /** Turn one settled activation into the completion delivery plan. */
  private settleActivationQueued(request: {
    readonly leadSessionId: LeadSessionId
    readonly activationId: ActivationId
    readonly report: string
    readonly stopReason: string
  }): SettlementOutcome {
    const outcome = this.store.transaction(request.leadSessionId, tx => this.settleActivationTx(tx, request))
    this.refresh(request.leadSessionId)
    return outcome
  }

  /** Persist the settled activation and the write-ahead delivery effect. */
  private settleActivationTx(
    tx: FusionTransaction,
    request: { readonly activationId: ActivationId; readonly report: string; readonly stopReason: string },
  ): SettlementOutcome {
    const collaboration = this.requireCollaboration(tx)
    const activation = tx.activationById(String(request.activationId))
    if (activation === undefined) return { kind: 'none', reason: 'unknown activation' }
    if (activation.state !== 'started') return { kind: 'none', reason: 'the activation is ' + activation.state + ', not started' }
    if (collaboration.stopRequested || isFrozenPhase(collaboration.phase)) {
      return { kind: 'none', reason: 'the collaboration domain is frozen' }
    }
    const stamp = this.nowIso()
    // Only a completion handoff returns control to the Lead. The delegation
    // handoff was delivered when the Sidekick started; it is history here.
    const handoff = tx.completionHandoffOf(String(activation.activationId))
    const report = request.report.trim().length > 0
      ? request.report
      : handoff?.message ?? '(no closing message)'
    if (handoff !== undefined) {
      if (handoff.phase !== 'committed') {
        return { kind: 'none', reason: 'the completion handoff is ' + handoff.phase }
      }
      const effect = tx.effectByOperationKey(deriveEffectKey(String(handoff.operationKey), 'deliver-completion'))
      if (effect === undefined) throw new FusionModeError('INVALID_STATE', 'the completion delivery effect was not journaled')
      if (effect.state === 'sent' || effect.state === 'confirmed') {
        return { kind: 'none', reason: 'the completion was already delivered or is being delivered' }
      }
      if (effect.state !== 'intended') return { kind: 'none', reason: 'the delivery effect is ' + effect.state }
      tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
      tx.updateActivation(activation.activationId, 'delivered', stamp)
      this.appendAudit(tx, 'activation.settled', activation.nativeSessionId, handoff.handoffId, { stopReason: request.stopReason })
      return {
        kind: 'deliver-completion',
        plan: {
          leadSessionId: collaboration.leadSessionId,
          effectId: effect.effectId,
          handoffId: handoff.handoffId,
          activationId: activation.activationId,
          expectedEpoch: effect.expectedEpoch,
          text: report,
        },
      }
    }
    // No completion handoff: the host-completed path kept for M1 regression.
    // M3 replaces it with the full handoff workflow, but even here the delivery
    // is gated by durable ownership and generation.
    if (collaboration.phase !== 'sidekick-active' || collaboration.ownerSessionId !== activation.nativeSessionId) {
      return { kind: 'none', reason: 'the activation no longer owns execution authority' }
    }
    const epoch = collaboration.epoch + 1
    const effect: EffectRecord = {
      leadSessionId: collaboration.leadSessionId,
      effectId: brandAs<'EffectId'>(this.generateId('effect')),
      operationKey: brandAs<'OperationKey'>(deriveEffectKey('settle:' + String(activation.activationId), 'deliver-completion')),
      handoffId: null,
      activationId: activation.activationId,
      effectType: 'deliver-completion',
      targetSessionId: conversionLead(collaboration),
      expectedEpoch: epoch,
      payloadHash: '',
      state: 'intended',
      nativeReceipt: null,
      failureReason: null,
      createdAt: stamp,
      updatedAt: stamp,
    }
    tx.insertEffect(effect)
    tx.updateEffect(effect.effectId, 'sent', null, null, stamp)
    tx.updateActivation(activation.activationId, 'delivered', stamp)
    if (activation.batchId !== null) {
      const batch = tx.batch(String(activation.batchId))
      if (batch !== undefined && isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'awaiting-review', batch.sidekickSessionId, stamp)
    }
    const next: CollaborationRecord = {
      ...collaboration,
      phase: 'lead-active',
      ownerSessionId: conversionLead(collaboration),
      epoch,
    }
    this.recordEvent(tx, next, 'activation.settled', activation.nativeSessionId, null, { stopReason: request.stopReason })
    return {
      kind: 'deliver-completion',
      plan: {
        leadSessionId: collaboration.leadSessionId,
        effectId: effect.effectId,
        handoffId: null,
        activationId: activation.activationId,
        expectedEpoch: epoch,
        text: report,
      },
    }
  }

  /** Record a successful completion delivery receipt. */
  private completionDeliveredTx(tx: FusionTransaction, effectId: EffectId, receipt: string): void {
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'sent') return
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'confirmed', receipt, null, stamp)
    const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
    if (handoff !== undefined && handoff.phase === 'committed') {
      tx.updateHandoff({ ...handoff, phase: 'delivered', updatedAt: stamp })
    }
    if (effect.activationId !== null) tx.updateActivation(String(effect.activationId), 'delivered', stamp)
    this.appendAudit(tx, 'completion.delivered', null, handoff?.handoffId ?? null, { effectId: effect.effectId, receipt })
  }

  /** Record a failed completion delivery. */
  private completionDeliveryFailedTx(tx: FusionTransaction, effectId: EffectId, reason: string): void {
    const effect = tx.effect(String(effectId))
    if (effect === undefined || effect.state !== 'sent') return
    const stamp = this.nowIso()
    tx.updateEffect(effect.effectId, 'failed', null, reason, stamp)
    const handoff = effect.handoffId === null ? undefined : tx.handoff(String(effect.handoffId))
    if (handoff !== undefined && handoff.phase === 'committed') {
      tx.updateHandoff({ ...handoff, phase: 'cancelled', reason, updatedAt: stamp })
    }
    this.appendAudit(tx, 'completion.delivery-failed', null, handoff?.handoffId ?? null, { effectId: effect.effectId, reason })
  }

  // ------------------------------------------------------------ stop

  /** Persist the Stop latch and freeze every conflicting intent. */
  private stopTx(tx: FusionTransaction, leadSessionId: LeadSessionId, reason: string): StopOutcome {
    const collaboration = tx.collaboration()
    if (collaboration === undefined) {
      return { persisted: false, alreadyStopped: false, authority: null, liveActivations: [], failure: 'no collaboration domain' }
    }
    if (collaboration.stopRequested) {
      return { persisted: true, alreadyStopped: true, authority: executionAuthorityOf(collaboration), liveActivations: [], failure: null }
    }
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
      const phase = handoff.kind === 'delegate' ? 'uncertain' as const : 'cancelled' as const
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
    for (const batch of tx.batches()) {
      if (isOpenBatch(batch.status)) tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
    }
    for (const continuation of tx.continuations()) {
      if (continuation.state === 'candidate' || continuation.state === 'valid') tx.updateContinuation(continuation.continuationId, 'revoked')
    }
    for (const effect of tx.effectsInState('intended')) {
      tx.updateEffect(effect.effectId, 'failed', null, 'the user stopped the collaboration before the effect was sent', stamp)
    }
    for (const effect of tx.effectsInState('sent')) {
      tx.updateEffect(effect.effectId, 'uncertain', null, 'the user stopped the collaboration while the native effect was in flight', stamp)
    }
    const next: CollaborationRecord = {
      ...collaboration,
      stopRequested: true,
      stopReason: reason,
      phase: 'stopped',
      ownerSessionId: null,
      epoch: collaboration.epoch + 1,
      pendingHandoffId: null,
      reasonCode: 'user-stop',
    }
    const updated = this.recordEvent(tx, next, 'collaboration.stopped', null, null, {
      reason,
      liveActivations: liveActivations.map(activation => String(activation.activationId)),
    })
    return { persisted: true, alreadyStopped: false, authority: executionAuthorityOf(updated), liveActivations, failure: null }
  }
}

/** The Lead Session id of a domain, as the owner of a Lead-controlled phase. */
function conversionLead(collaboration: CollaborationRecord): NativeSessionId {
  return brandAs<'NativeSessionId'>(String(collaboration.leadSessionId))

}
