/**
 * Conservative startup recovery of the durable collaboration domain.
 *
 * A previous Host process may have stopped in the middle of a handoff or a
 * native effect. Recovery never replays an effect and never resumes a native
 * Agent: it converts the durable state into one of three outcomes.
 *
 * - **Clean**: `idle`/`lead-active`/`paused` with no sent-but-unconfirmed
 *   effect. The persisted view is usable; no model is woken.
 * - **Stopped**: the user's Stop latch remains authoritative and stays frozen.
 * - **Uncertain**: a Sidekick was active, an effect may have reached the native
 *   side, or a completion was never delivered. Conflicting business operations
 *   stay frozen until a future user-controlled recovery path clears it.
 *
 * Effect state is written before the native call, so an `intended` effect is
 * provably unsent and can be failed safely, while a `sent` effect has an
 * unknown outcome and becomes `uncertain`.
 *
 * @module @dsh-fusion-preset/host/infrastructure/persistence/sqlite/recovery
 */

import { brandAs, type CollaborationRecord, type ExecutionPhase } from '@dsh-fusion-preset/contracts'
import { deriveEffectKey } from '../../../domain/identity.ts'
import { recoveryAuthority } from '../../../domain/recovery-facts.ts'
import type { FusionStore, FusionTransaction } from './fusion-store.ts'

/** Summary of one recovered domain. */
export interface RecoveredDomain {
  /** Domain key. */
  readonly leadSessionId: string
  /** Phase recorded before recovery. */
  readonly previousPhase: ExecutionPhase
  /** Phase after recovery. */
  readonly nextPhase: ExecutionPhase
  /** Human-readable actions applied. */
  readonly actions: readonly string[]
}

/** Summary of one recovery pass. */
export interface RecoveryReport {
  /** Number of domains scanned. */
  readonly scanned: number
  /** Domains left untouched. */
  readonly clean: number
  /** Domains frozen by a durable Stop latch. */
  readonly stopped: number
  /** Domains frozen as uncertain. */
  readonly uncertain: number
  /** Handoff intents cancelled or rejected because no boundary could occur. */
  readonly cancelledHandoffs: number
  /** Effects failed because they were provably never sent. */
  readonly abandonedEffects: number
  /** Effects frozen because their native outcome is unknown. */
  readonly unknownEffects: number
  /** Sidekick bindings ended because their Agent cannot be live after restart. */
  readonly endedSidekickBindings: number
  /** Per-domain details. */
  readonly details: readonly RecoveredDomain[]
}

/** Options of one recovery pass. */
export interface RecoveryOptions {
  /** Clock used for timestamps. */
  readonly now: () => Date
}

/**
 * Apply one conservative recovery pass.
 * @param store - the scoped repository.
 * @param options - clock.
 * @returns the recovery report.
 */
export function recoverFusionState(store: FusionStore, options: RecoveryOptions): RecoveryReport {
  const domains = store.listCollaborations()
  const details: RecoveredDomain[] = []
  let stopped = 0
  let uncertain = 0
  let cancelledHandoffs = 0
  let abandonedEffects = 0
  let unknownEffects = 0
  let endedSidekickBindings = 0
  for (const domain of domains) {
    const result = store.transaction(domain.leadSessionId, tx => recoverDomain(tx, options.now))
    cancelledHandoffs += result.cancelledHandoffs
    abandonedEffects += result.abandonedEffects
    unknownEffects += result.unknownEffects
    endedSidekickBindings += result.endedSidekickBindings
    if (result.detail !== undefined) details.push(result.detail)
    if (result.detail?.nextPhase === 'stopped') stopped += 1
    else if (result.detail?.nextPhase === 'uncertain') uncertain += 1
  }
  // A domain is clean when recovery left it in a usable (non-frozen) phase;
  // ending a Sidekick binding or cancelling a stale batch is intentional
  // housekeeping, not an uncertain outcome.
  const clean = domains.length - stopped - uncertain
  return { scanned: domains.length, clean, stopped, uncertain, cancelledHandoffs, abandonedEffects, unknownEffects, endedSidekickBindings, details }
}

/** Internal recovery result of one domain. */
interface DomainRecovery {
  readonly detail: RecoveredDomain | undefined
  readonly cancelledHandoffs: number
  readonly abandonedEffects: number
  readonly unknownEffects: number
  readonly endedSidekickBindings: number
}

/**
 * Recover one domain inside its own transaction.
 * @param tx - scoped transaction.
 * @param now - clock.
 * @returns what the pass changed.
 */
/** @internal Testability entry; behavior is part of the recovery contract. */
export function recoverDomain(tx: FusionTransaction, now: () => Date): DomainRecovery {
  const current = tx.collaboration()
  if (current === undefined) {
    return { detail: undefined, cancelledHandoffs: 0, abandonedEffects: 0, unknownEffects: 0, endedSidekickBindings: 0 }
  }
  const actions: string[] = []
  let cancelledHandoffs = 0
  let abandonedEffects = 0
  let unknownEffects = 0
  let endedSidekickBindings = 0
  const stamp = now().toISOString()

  // 1. Effects. `intended` was never sent (the native call happens only after
  //    the `sent` write), so it can fail safely. `sent` has an unknown outcome.
  for (const effect of tx.effectsInState('intended')) {
    tx.updateEffect(effect.effectId, 'failed', null, 'host restarted before the native effect was sent; it was not replayed', stamp)
    actions.push(`effect ${effect.effectType} failed (never sent)`)
    abandonedEffects += 1
  }
  for (const effect of tx.effectsInState('sent')) {
    tx.updateEffect(effect.effectId, 'uncertain', null, 'native effect outcome unknown after host restart; it was not replayed', stamp)
    actions.push(`effect ${effect.effectType} frozen as uncertain`)
    unknownEffects += 1
  }

  // 1a. Approval requests are native callbacks owned by the dead Host process.
  //     A persisted `pending`/`resolving` row is therefore not an actionable
  //     request after restart. Its real native outcome cannot be proven from
  //     the database, so converge it to `uncertain` rather than pretending it
  //     was denied or leaving it operable forever. The row keeps its original
  //     identity for audit; a later legal operation must create a fresh native
  //     request.
  for (const approval of [...tx.approvalsInState('pending'), ...tx.approvalsInState('resolving')]) {
    tx.updateApprovalState(approval.approvalId, 'uncertain', stamp)
    actions.push(`approval ${approval.approvalId} frozen as uncertain (native callback lost)`)
  }

  // 2. Handoff intents that never reached their safety boundary cannot have
  //    started a target, because the target starts only from the committed row.
  for (const handoff of tx.handoffsInPhase('prepared')) {
    tx.updateHandoff({ ...handoff, phase: 'rejected', reason: 'host restarted before the handoff reached its safety boundary', updatedAt: stamp })
    if (handoff.activationId !== null) {
      const activation = tx.activationById(handoff.activationId)
      if (activation !== undefined && (activation.state === 'prepared' || activation.state === 'starting')) {
        tx.updateActivation(activation.activationId, 'cancelled', stamp)
      }
    }
    if (handoff.batchId !== null) {
      const batch = tx.batch(handoff.batchId)
      if (batch !== undefined && (NEEDS_LIVE_SIDEKICK.has(batch.status) || batch.status === 'planned')) {
        tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
      }
    }
    actions.push('prepared handoff rejected')
    cancelledHandoffs += 1
  }

  // 3. A committed completion whose delivery effect was never sent means the
  //    Lead was never woken. Recovery must not wake a model, so the handoff is
  //    cancelled with a recorded reason instead of silently claiming delivery.
  for (const handoff of tx.handoffsInPhase('committed')) {
    if (handoff.kind === 'interrupt') {
      const wakeUp = tx.effectByOperationKey(deriveEffectKey(handoff.operationKey, 'interrupt'))
      if (wakeUp === undefined || wakeUp.state === 'intended' || wakeUp.state === 'failed') {
        // The durable side shows the resume wake-up was never delivered: the
        // host restarted before it left, so the honest committed interrupt is
        // cancelled rather than replayed. An uncertain effect stays uncertain
        // — the wake-up was never proven undelivered, and Resume does not
        // report that domain resumed.
        tx.updateHandoff({ ...handoff, phase: 'cancelled', reason: 'host restarted before the resume wake-up was delivered; it was not replayed', updatedAt: stamp })
        actions.push('undelivered resume wake-up cancelled')
        cancelledHandoffs += 1
      }
      continue
    }
    if (handoff.kind !== 'complete') continue
    const delivery = tx.effectByOperationKey(deriveEffectKey(handoff.operationKey, 'deliver-completion'))
    if (delivery === undefined || delivery.state === 'intended' || delivery.state === 'failed') {
      tx.updateHandoff({ ...handoff, phase: 'cancelled', reason: 'host restarted before the completion report was delivered; it was not replayed', updatedAt: stamp })
      actions.push('undelivered completion handoff cancelled')
      cancelledHandoffs += 1
    }
  }

  // 4. A committed delegation whose start outcome is unknown must not look
  //    like a clean control transfer after a restart.
  for (const handoff of tx.handoffsInPhase('committed')) {
    if (handoff.kind !== 'delegate' && handoff.kind !== 'return_to_batch' && handoff.kind !== 'rework') continue
    tx.updateHandoff({ ...handoff, phase: 'uncertain', reason: 'native activation outcome unknown after host restart', updatedAt: stamp })
    actions.push('committed activation handoff frozen as uncertain')
  }

  // 5. Activation intents whose native run cannot be live in this process.
  for (const activation of tx.activations()) {
    if (activation.state === 'prepared' || activation.state === 'starting') {
      tx.updateActivation(activation.activationId, 'cancelled', stamp)
      actions.push(`activation ${activation.activationId} cancelled (child not live)`)
    } else if (activation.state === 'started') {
      tx.updateActivation(activation.activationId, 'uncertain', stamp)
      actions.push(`activation ${activation.activationId} frozen as uncertain`)
    }
    const binding = tx.bindingBySession(activation.nativeSessionId)
    if (binding !== undefined && binding.lifecycle !== 'ended') {
      tx.updateRoleBinding(binding.nativeSessionId, 'ended', stamp)
      endedSidekickBindings += 1
    }
  }

  // 6. Batches whose execution needs a live Sidekick are not resumable after a
  //    restart. A batch awaiting the Lead's review/decision is durable
  //    business state for a later milestone and is deliberately not cancelled.
  for (const batch of tx.batches()) {
    if (NEEDS_LIVE_SIDEKICK.has(batch.status)) {
      tx.updateBatch(batch.batchId, 'cancelled', batch.sidekickSessionId, stamp)
      actions.push(`batch ${batch.batchId} cancelled (not resumable after restart)`)
    }
  }

  // 7. Decide the recovered phase from every unresolved fact the domain still
  //    carries, not only from the effects this pass converted. A domain that was
  //    already frozen on an unknown native outcome before this start is exactly
  //    as unresolved as one this pass froze: an `uncertain` effect or activation
  //    already lost its receipt, and only an explicit user acknowledgement can
  //    move that decision forward. Counting only this pass's conversions is what
  //    let a Pause that persisted `uncertain` before exiting be reported as a
  //    settled cancellation on the next start.
  // Only an unknown *effect* outcome blocks convergence here, matching the online
  // rule in `markConverged`: an activation that was withdrawn with its generation
  // is tracked by the effective-generation check, while a lost native effect
  // receipt is an objectively unknown result that only the user can acknowledge.
  const unknown = recoveryAuthority(tx).unknown
  const hasUnknown = unknown.effects.length + unknown.activations.length > 0
  const sidekickPhase = current.phase === 'sidekick-active' || current.phase === 'waiting-approval' || current.phase === 'interrupting'
  let nextPhase: ExecutionPhase = current.phase
  let reasonCode = current.reasonCode
  if (current.stopRequested) {
    nextPhase = current.phase === 'uncertain' ? 'uncertain' : 'stopped'
    reasonCode = current.reasonCode ?? 'user-stop'
  } else if (sidekickPhase) {
    nextPhase = 'uncertain'
    reasonCode = 'restarted-with-active-sidekick'
  } else if (current.phase === 'stopping') {
    nextPhase = 'uncertain'
    reasonCode = 'restarted-while-stopping'
  } else if (hasUnknown) {
    nextPhase = 'uncertain'
    reasonCode = unknown.effects.length === 0 ? 'unknown-native-activation' : 'unknown-native-effect'
  } else if (current.phase === 'handoff-pending') {
    nextPhase = 'lead-active'
    reasonCode = 'recovered-from-handoff-pending'
  }

  const phaseChanged = nextPhase !== current.phase
  const ownerChanged = (nextPhase === 'lead-active' || nextPhase === 'idle' || nextPhase === 'paused')
    ? String(current.ownerSessionId) !== String(current.leadSessionId)
    : current.ownerSessionId !== null
  // An unresolved native outcome never becomes a settled cancellation, even when
  // the control action that requested it is long gone. `cancel-requested` may
  // only settle when nothing is left to resolve.
  const nextConvergence: CollaborationRecord['convergence'] = hasUnknown || nextPhase === 'uncertain'
    ? 'uncertain'
    : current.convergence === 'cancel-requested' ? 'settled' : current.convergence
  const nextConvergenceReason = hasUnknown
    ? 'unknown native outcomes remain unresolved; they were not replayed'
    : nextPhase === 'uncertain' ? reasonCode : current.convergenceReason
  const convergenceChanged = nextConvergence !== current.convergence || nextConvergenceReason !== current.convergenceReason
  if (!phaseChanged && !ownerChanged && !convergenceChanged && actions.length === 0) {
    return {
      detail: nextPhase === 'uncertain' || nextPhase === 'stopped'
        ? { leadSessionId: current.leadSessionId, previousPhase: current.phase, nextPhase, actions }
        : undefined,
      cancelledHandoffs,
      abandonedEffects,
      unknownEffects,
      endedSidekickBindings,
    }
  }

  const stamp2 = now().toISOString()
  const owner = nextPhase === 'lead-active' || nextPhase === 'idle' || nextPhase === 'paused'
    ? brandAs<'NativeSessionId'>(String(current.leadSessionId))
    : null
  const bumpEpoch = phaseChanged
  // Recovery observes the domain after a real restart: a frozen domain never
  // claims its native work converged, and a recovered Lead never claims a
  // cancellation it did not observe.
  const next: CollaborationRecord = {
    ...current,
    phase: nextPhase,
    ownerSessionId: owner,
    reasonCode,
    convergence: nextConvergence,
    convergenceReason: nextConvergenceReason,
    epoch: bumpEpoch ? current.epoch + 1 : current.epoch,
    pendingHandoffId: null,
    seq: current.seq + 1,
    stateVersion: current.stateVersion + 1,
    updatedAt: stamp2,
  }
  tx.updateCollaboration(next)
  tx.insertAuditEvent({
    leadSessionId: current.leadSessionId,
    seq: next.seq,
    eventType: 'recovery.completed',
    actorSessionId: null,
    handoffId: null,
    detail: { previousPhase: current.phase, nextPhase, actions },
    createdAt: stamp2,
  })
  actions.push(`phase ${current.phase} -> ${nextPhase}`)
  return {
    detail: { leadSessionId: current.leadSessionId, previousPhase: current.phase, nextPhase, actions },
    cancelledHandoffs,
    abandonedEffects,
    unknownEffects,
    endedSidekickBindings,
  }
}

/** Batch statuses whose execution requires a live Sidekick process. */
const NEEDS_LIVE_SIDEKICK = new Set(['delegating', 'active', 'interrupting', 'rework'])