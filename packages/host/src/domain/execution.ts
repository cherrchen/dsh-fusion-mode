/**
 * Execution-state rules of one collaboration domain.
 *
 * The domain keeps three separate facts apart: whether a native Agent exists,
 * whether it is running, and whether it owns plugin business execution
 * authority. This module owns only the third: eligibility is derived from the
 * durable aggregate and the role binding, never from an agent handle.
 *
 * @module @dsh-fusion-preset/host/domain/execution
 */

import type { CollaborationRecord, ExecutionAuthority, ExecutionPhase, RoleBindingRecord } from '@dsh-fusion-preset/contracts'
import { FusionModeError } from '../errors.ts'

/** Every execution phase, in documentation order. */
export const EXECUTION_PHASES: readonly ExecutionPhase[] = [
  'idle',
  'lead-active',
  'sidekick-active',
  'handoff-pending',
  'interrupting',
  'waiting-approval',
  'paused',
  'stopping',
  'stopped',
  'uncertain',
]

/** Legal phase transitions. A same-phase write is an idempotent no-op. */
const TRANSITIONS: Record<ExecutionPhase, readonly ExecutionPhase[]> = {
  idle: ['lead-active', 'stopping'],
  'lead-active': ['idle', 'handoff-pending', 'stopping', 'paused', 'uncertain'],
  'sidekick-active': ['handoff-pending', 'waiting-approval', 'interrupting', 'stopping', 'paused', 'uncertain'],
  'handoff-pending': ['lead-active', 'sidekick-active', 'stopping', 'uncertain'],
  'interrupting': ['lead-active', 'sidekick-active', 'handoff-pending', 'stopping', 'uncertain'],
  'waiting-approval': ['sidekick-active', 'handoff-pending', 'interrupting', 'stopping', 'uncertain'],
  paused: ['lead-active', 'sidekick-active', 'stopping', 'uncertain'],
  stopping: ['stopped', 'uncertain'],
  stopped: [],
  uncertain: ['stopped'],
}

/**
 * Assert one legal execution-state transition.
 * @param from - current phase.
 * @param to - requested phase.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertPhaseTransition(from: ExecutionPhase, to: ExecutionPhase): void {
  if (from === to) return
  if (!TRANSITIONS[from].includes(to)) {
    throw new FusionModeError('INVALID_STATE', `execution phase ${from} cannot become ${to}`)
  }
}

/** Whether the domain is frozen against every new business operation. */
export function isFrozenPhase(phase: ExecutionPhase): boolean {
  return phase === 'stopping' || phase === 'stopped' || phase === 'uncertain' || phase === 'paused'
}

/** Whether the phase admits normal business tools for its owner. */
function phaseAdmitsBusiness(phase: ExecutionPhase, role: 'lead' | 'sidekick'): boolean {
  if (role === 'lead') return phase === 'lead-active'
  return phase === 'sidekick-active'
}

/**
 * Decide whether a bound Session currently owns plugin business execution.
 *
 * The Session must be the single owner, its binding must be live, the phase
 * must admit the role, and no Stop latch may be set. An expired epoch is
 * rejected by {@link assertEpochCurrent} at the command entry point.
 * @param collaboration - the domain aggregate.
 * @param binding - the actor's role binding.
 * @returns whether business tools may execute.
 */
export function canExecuteBusinessTools(collaboration: CollaborationRecord, binding: RoleBindingRecord): boolean {
  if (collaboration.stopRequested) return false
  if (collaboration.ownerSessionId !== binding.nativeSessionId) return false
  if (binding.lifecycle !== 'live') return false
  return phaseAdmitsBusiness(collaboration.phase, binding.role)
}

/**
 * Assert business-tool eligibility.
 * @param collaboration - the domain aggregate.
 * @param binding - the actor's role binding.
 * @throws {FusionModeError} with the stable code of the refusal.
 */
export function assertCanExecuteBusinessTools(collaboration: CollaborationRecord, binding: RoleBindingRecord): void {
  if (collaboration.stopRequested) {
    throw new FusionModeError('STOPPED', 'the collaboration domain was stopped by the user; no further work is authorized')
  }
  if (isFrozenPhase(collaboration.phase)) {
    throw new FusionModeError(
      collaboration.phase === 'uncertain' ? 'UNCERTAIN_EFFECT' : 'INVALID_STATE',
      `the collaboration domain is ${collaboration.phase}; no business tools may execute`,
    )
  }
  if (binding.lifecycle !== 'live') {
    throw new FusionModeError('NOT_AUTHORIZED', `this Session's ${binding.role} binding is ${binding.lifecycle}, not live`)
  }
  if (collaboration.ownerSessionId !== binding.nativeSessionId) {
    throw new FusionModeError(
      'INVALID_STATE',
      `this Session does not own the collaboration domain; the current owner is ${collaboration.ownerSessionId ?? 'nobody'}`,
    )
  }
  if (!phaseAdmitsBusiness(collaboration.phase, binding.role)) {
    throw new FusionModeError('INVALID_STATE', `the ${binding.role} role cannot execute business tools while the domain is ${collaboration.phase}`)
  }
}

/**
 * Assert the actor observed the current execution generation.
 * @param actorEpoch - execution generation the trusted context carried.
 * @param currentEpoch - generation recorded in the aggregate.
 * @throws {FusionModeError} `STALE_EPOCH` when they differ.
 */
export function assertEpochCurrent(actorEpoch: number, currentEpoch: number): void {
  if (actorEpoch !== currentEpoch) {
    throw new FusionModeError('STALE_EPOCH', `this call was issued under execution epoch ${actorEpoch}; the domain is at ${currentEpoch}`)
  }
}

/**
 * Project the durable aggregate onto the latest execution authority.
 * @param collaboration - the domain aggregate.
 * @returns the authority projection used by guards and tools.
 */
export function executionAuthorityOf(collaboration: CollaborationRecord): ExecutionAuthority {
  return {
    leadSessionId: collaboration.leadSessionId,
    ownerSessionId: collaboration.ownerSessionId,
    epoch: collaboration.epoch,
    phase: collaboration.phase,
    stopRequested: collaboration.stopRequested,
    stateVersion: collaboration.stateVersion,
  }
}
