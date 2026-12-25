/**
 * Lifecycle law of the collaboration entities.
 *
 * These tables are the single source of truth for which state may follow which.
 * They are data and predicates only: the host wraps them in typed domain errors
 * inside the transaction that writes the new state, so an illegal workflow is
 * refused instead of persisted. Batch acceptance and abandonment are terminal:
 * a terminated batch can never regain its Sidekick.
 *
 * @module @dsh-fusion-preset/contracts/lifecycle
 */

import type { BatchStatus, FusionRole, HandoffKind, HandoffPhase, PlanStatus, PlanTaskStatus, RoleLifecycle, UserTaskRecord } from './domain.ts'

/** Legal batch status transitions. A same-status write is an idempotent no-op. */
export const BATCH_TRANSITIONS: Readonly<Record<BatchStatus, readonly BatchStatus[]>> = {
  planned: ['delegating', 'cancelled', 'abandoned'],
  delegating: ['active', 'cancelled', 'abandoned'],
  active: ['awaiting-decision', 'awaiting-review', 'interrupted', 'cancelled', 'abandoned'],
  'awaiting-decision': ['active', 'awaiting-review', 'abandoned', 'cancelled'],
  interrupted: ['active', 'abandoned', 'cancelled'],
  'awaiting-review': ['rework', 'accepted', 'abandoned', 'cancelled'],
  rework: ['active', 'cancelled', 'abandoned'],
  accepted: [],
  abandoned: [],
  cancelled: [],
}

/** Batch statuses that have ended and can never resume their Sidekick. */
export const TERMINAL_BATCH_STATUSES: readonly BatchStatus[] = ['accepted', 'abandoned', 'cancelled']

/** Batch statuses in which the Lead may abandon the batch without interrupting a live Sidekick. */
export const ABANDONABLE_BATCH_STATUSES: readonly BatchStatus[] = [
  'planned',
  'delegating',
  'awaiting-decision',
  'interrupted',
  'awaiting-review',
]

/** Batch statuses in which the batch still owns its Sidekick logical identity. */
export const LIVE_BATCH_STATUSES: readonly BatchStatus[] = ['delegating', 'active', 'awaiting-decision', 'interrupted', 'awaiting-review', 'rework']

/**
 * Whether a batch status is terminal.
 * @param status - batch status to test.
 * @returns whether the batch has ended.
 */
export function isTerminalBatchStatus(status: BatchStatus): boolean {
  return TERMINAL_BATCH_STATUSES.includes(status)
}

/**
 * Whether one batch status may become another.
 * @param from - current status.
 * @param to - requested status.
 * @returns whether the transition is legal (a same-status write is legal).
 */
export function isLegalBatchTransition(from: BatchStatus, to: BatchStatus): boolean {
  return from === to || BATCH_TRANSITIONS[from].includes(to)
}

/** Legal user-task status transitions. */
export const USER_TASK_TRANSITIONS: Readonly<Record<UserTaskRecord['status'], readonly UserTaskRecord['status'][]>> = {
  active: ['awaiting-acceptance', 'accepted', 'cancelled'],
  'awaiting-acceptance': ['accepted', 'active', 'cancelled'],
  accepted: [],
  cancelled: [],
}

/**
 * Whether one user-task status may become another.
 * @param from - current status.
 * @param to - requested status.
 * @returns whether the transition is legal (a same-status write is legal).
 */
export function isLegalUserTaskTransition(from: UserTaskRecord['status'], to: UserTaskRecord['status']): boolean {
  return from === to || USER_TASK_TRANSITIONS[from].includes(to)
}

/** Legal role-binding lifecycle transitions: created → live → retained → live → … → ended. */
export const ROLE_LIFECYCLE_TRANSITIONS: Readonly<Record<RoleLifecycle, readonly RoleLifecycle[]>> = {
  created: ['live', 'ended'],
  live: ['retained', 'ended'],
  retained: ['live', 'ended'],
  ended: [],
}

/**
 * Whether one role-binding lifecycle may become another.
 * @param from - current lifecycle.
 * @param to - requested lifecycle.
 * @returns whether the transition is legal (a same-state write is legal).
 */
export function isLegalRoleLifecycleTransition(from: RoleLifecycle, to: RoleLifecycle): boolean {
  return from === to || ROLE_LIFECYCLE_TRANSITIONS[from].includes(to)
}

/** Handoff kinds each role may emit. Trusted control paths add their own kinds outside this table. */
export const HANDOFF_KINDS_BY_ROLE: Readonly<Record<FusionRole, readonly HandoffKind[]>> = {
  lead: ['delegate', 'return_to_batch', 'rework'],
  sidekick: ['escalate', 'complete'],
}

/**
 * Whether a role may emit a handoff kind.
 * @param role - trusted role of the caller.
 * @param kind - requested handoff kind.
 * @returns whether the role may emit it.
 */
export function roleMayEmitHandoff(role: FusionRole, kind: HandoffKind): boolean {
  return HANDOFF_KINDS_BY_ROLE[role].includes(kind)
}

/** Which handoff kinds commit control to a newly created or resumed target activation. */
export const HANDOFF_KINDS_WITH_ACTIVATION: readonly HandoffKind[] = ['delegate', 'return_to_batch', 'rework']

/** Which handoff kinds deliver a report to the Lead. */
export const HANDOFF_KINDS_DELIVER_TO_LEAD: readonly HandoffKind[] = ['escalate', 'complete']

/** Legal handoff phase transitions. A same-phase write is an idempotent no-op. */
export const HANDOFF_TRANSITIONS: Readonly<Record<HandoffPhase, readonly HandoffPhase[]>> = {
  prepared: ['committed', 'rejected', 'cancelled', 'uncertain'],
  committed: ['delivered', 'cancelled', 'rejected', 'uncertain'],
  delivered: ['uncertain'],
  rejected: [],
  cancelled: [],
  uncertain: ['cancelled'],
}

/**
 * Whether one handoff phase may become another.
 * @param from - current phase.
 * @param to - requested phase.
 * @returns whether the transition is legal (a same-phase write is legal).
 */
export function isLegalHandoffTransition(from: HandoffPhase, to: HandoffPhase): boolean {
  return from === to || HANDOFF_TRANSITIONS[from].includes(to)
}
/** Legal plan-task status transitions. A same-status write is an idempotent no-op. */
export const PLAN_TASK_TRANSITIONS: Readonly<Record<PlanTaskStatus, readonly PlanTaskStatus[]>> = {
  pending: ['running', 'blocked', 'cancelled', 'superseded'],
  running: ['implemented', 'blocked', 'cancelled', 'superseded'],
  implemented: ['running', 'accepted', 'blocked', 'cancelled', 'superseded'],
  accepted: [],
  blocked: ['running', 'implemented', 'cancelled', 'superseded'],
  cancelled: [],
  superseded: [],
}

/** Plan-task statuses a model may reach through the progress tool. */
export const MODEL_PROGRESS_STATUSES: readonly PlanTaskStatus[] = ['pending', 'running', 'implemented', 'blocked']

/** Plan-task statuses that can never change again. */
export const TERMINAL_PLAN_TASK_STATUSES: readonly PlanTaskStatus[] = ['accepted', 'cancelled', 'superseded']

/**
 * Whether one plan-task status may become another.
 * @param from - current status.
 * @param to - requested status.
 * @returns whether the transition is legal (a same-status write is legal).
 */
export function isLegalPlanTaskTransition(from: PlanTaskStatus, to: PlanTaskStatus): boolean {
  return from === to || PLAN_TASK_TRANSITIONS[from].includes(to)
}

/**
 * Whether one plan-task status has ended.
 * @param status - status to test.
 * @returns whether the status is terminal.
 */
export function isTerminalPlanTaskStatus(status: PlanTaskStatus): boolean {
  return TERMINAL_PLAN_TASK_STATUSES.includes(status)
}

/** Legal plan status transitions. */
export const PLAN_TRANSITIONS: Readonly<Record<PlanStatus, readonly PlanStatus[]>> = {
  draft: ['active', 'cancelled'],
  active: ['awaiting-global-review', 'accepted', 'paused', 'cancelled'],
  'awaiting-global-review': ['accepted', 'active', 'cancelled'],
  accepted: [],
  paused: ['active', 'cancelled'],
  cancelled: [],
}

/**
 * Whether one plan status may become another.
 * @param from - current status.
 * @param to - requested status.
 * @returns whether the transition is legal (a same-status write is legal).
 */
export function isLegalPlanTransition(from: PlanStatus, to: PlanStatus): boolean {
  return from === to || PLAN_TRANSITIONS[from].includes(to)
}
