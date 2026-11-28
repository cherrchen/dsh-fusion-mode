/**
 * Handoff lifecycle rules.
 *
 * A handoff intent is durable before the source Agent may act on it, and it
 * only becomes committed once the enclosing PTC program reached its safety
 * boundary. The target Agent is started from the committed state alone, so a
 * program that catches an internal error cannot start the target itself.
 *
 * @module @dsh-fusion-mode/host/domain/handoff
 */

import type { BatchRecord, HandoffPhase, RoleBindingRecord } from '@dsh-fusion-mode/contracts'
import { FusionModeError } from '../errors.ts'

/** Legal handoff phase transitions. A same-phase write is an idempotent no-op. */
const TRANSITIONS: Record<HandoffPhase, readonly HandoffPhase[]> = {
  prepared: ['committed', 'rejected', 'cancelled', 'uncertain'],
  committed: ['delivered', 'cancelled', 'rejected', 'uncertain'],
  delivered: ['uncertain'],
  rejected: [],
  cancelled: [],
  uncertain: ['cancelled'],
}

/** Batch statuses in which a Sidekick may start or resume execution. */
const ACTIVATABLE_BATCH: readonly BatchRecord['status'][] = ['planned', 'delegating', 'active', 'rework']

/**
 * Assert one legal handoff transition.
 * @param from - current phase.
 * @param to - requested phase.
 * @throws {FusionModeError} `INVALID_STATE` when the transition is not legal.
 */
export function assertHandoffTransition(from: HandoffPhase, to: HandoffPhase): void {
  if (from === to) return
  if (!TRANSITIONS[from].includes(to)) {
    throw new FusionModeError('INVALID_STATE', `handoff phase ${from} cannot become ${to}`)
  }
}

/**
 * Assert that a batch may still receive or resume its Sidekick.
 *
 * An accepted, abandoned or cancelled batch is terminal: its original Sidekick
 * may never regain execution authority. M3/M5 own the workflow that ends a
 * batch; M2 owns this terminal invariant.
 * @param batch - the batch to test.
 * @throws {FusionModeError} `INVALID_STATE` for a terminal batch.
 */
export function assertBatchAcceptsActivation(batch: BatchRecord): void {
  if (!ACTIVATABLE_BATCH.includes(batch.status)) {
    throw new FusionModeError('INVALID_STATE', `batch ${batch.batchId} is ${batch.status}; it can never resume its Sidekick`)
  }
}

/**
 * Assert that a role may emit the requested handoff kind.
 * @param binding - the handing-off binding.
 * @param kind - requested kind.
 * @throws {FusionModeError} `NOT_AUTHORIZED` for a kind the role cannot emit.
 */
export function assertHandoffKindForRole(binding: RoleBindingRecord, kind: string): void {
  const allowed = binding.role === 'lead' ? ['delegate'] : ['complete']
  if (!allowed.includes(kind)) {
    throw new FusionModeError(
      'NOT_AUTHORIZED',
      `the ${binding.role} role cannot emit a ${kind} handoff; allowed kinds are ${allowed.join(', ')}`,
    )
  }
}
