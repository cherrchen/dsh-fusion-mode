/**
 * Handoff, batch and lifecycle rules of one collaboration domain.
 *
 * The pure transition tables live in `@dsh-fusion-preset/contracts`; this module
 * turns a refusal into the stable `FusionModeError` the tools and the client
 * surface. A handoff intent is durable before the source Agent may act on it,
 * and it only becomes committed once the enclosing PTC program reached its
 * safety boundary.
 *
 * @module @dsh-fusion-preset/host/domain/handoff
 */

import {
  HANDOFF_KINDS_BY_ROLE,
  isLegalBatchTransition,
  isLegalHandoffTransition,
  isLegalRoleLifecycleTransition,
  isLegalUserTaskTransition,
  isTerminalBatchStatus,
  roleMayEmitHandoff,
  type BatchRecord,
  type BatchStatus,
  type HandoffPhase,
  type HandoffRecord,
  type RoleBindingRecord,
  type RoleLifecycle,
  type UserTaskRecord,
} from '@dsh-fusion-preset/contracts'
import { FusionModeError } from '../errors.ts'

/** Batch statuses in which a Sidekick may start or resume work for the batch. */
// An interrupted batch is not terminal: a user steering correction withdraws
// its generation, and the Lead may revise the same batch by resuming the
// original Sidekick Session (ADR-0027).
const ACTIVATABLE_BATCH: readonly BatchStatus[] = ['planned', 'delegating', 'active', 'awaiting-decision', 'awaiting-review', 'rework', 'interrupted']

/**
 * Assert one legal handoff transition.
 * @param from - current phase.
 * @param to - requested phase.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertHandoffTransition(from: HandoffPhase, to: HandoffPhase): void {
  if (!isLegalHandoffTransition(from, to)) {
    throw new FusionModeError('INVALID_STATE', `handoff phase ${from} cannot become ${to}`)
  }
}

/**
 * Assert one legal batch-status transition.
 * @param from - current status.
 * @param to - requested status.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertBatchTransition(from: BatchStatus, to: BatchStatus): void {
  if (!isLegalBatchTransition(from, to)) {
    throw new FusionModeError('INVALID_STATE', `batch status ${from} cannot become ${to}`)
  }
}

/**
 * Assert one legal user-task transition.
 * @param from - current status.
 * @param to - requested status.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertUserTaskStatusTransition(from: UserTaskRecord['status'], to: UserTaskRecord['status']): void {
  if (!isLegalUserTaskTransition(from, to)) {
    throw new FusionModeError('INVALID_STATE', `user task status ${from} cannot become ${to}`)
  }
}

/**
 * Assert one legal role-binding lifecycle transition.
 * @param from - current lifecycle.
 * @param to - requested lifecycle.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertRoleLifecycleTransition(from: RoleLifecycle, to: RoleLifecycle): void {
  if (!isLegalRoleLifecycleTransition(from, to)) {
    throw new FusionModeError('INVALID_STATE', `role lifecycle ${from} cannot become ${to}`)
  }
}

/**
 * Assert that a batch may still receive or resume its Sidekick.
 *
 * An accepted, abandoned or cancelled batch is terminal: its original Sidekick
 * may never regain execution authority.
 * @param batch - the batch to test.
 * @throws {FusionModeError} `INVALID_STATE` for a terminal batch.
 */
export function assertBatchAcceptsActivation(batch: BatchRecord): void {
  if (isTerminalBatchStatus(batch.status)) {
    throw new FusionModeError('INVALID_STATE', `batch ${batch.batchId} is ${batch.status}; it can never resume its Sidekick`)
  }
  if (!ACTIVATABLE_BATCH.includes(batch.status)) {
    throw new FusionModeError('INVALID_STATE', `batch ${batch.batchId} is ${batch.status}; no Sidekick activation is admissible`)
  }
}

/**
 * Assert that a role may emit the requested handoff kind.
 * @param binding - the handing-off binding.
 * @param kind - requested kind.
 * @throws {FusionModeError} `NOT_AUTHORIZED` for a kind the role cannot emit.
 */
export function assertHandoffKindForRole(binding: RoleBindingRecord, kind: HandoffRecord['kind']): void {
  if (!roleMayEmitHandoff(binding.role, kind)) {
    throw new FusionModeError(
      'NOT_AUTHORIZED',
      `the ${binding.role} role cannot emit a ${kind} handoff; allowed kinds are ${HANDOFF_KINDS_BY_ROLE[binding.role].join(', ')}`,
    )
  }
}
