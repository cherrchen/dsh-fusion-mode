/**
 * Model-facing acceptance contracts.
 *
 * Execution completion and acceptance are different facts: a Sidekick marks a
 * task `implemented`; only a Lead acceptance transaction records `pass` for a
 * criterion set and moves the batch or user task to its accepted state.
 *
 * Every conclusion binds the exact plan and batch revisions it judged, so a
 * later revision change can never reinterpret an old pass as a pass of the new
 * conditions.
 *
 * @module @dsh-fusion-preset/contracts/acceptance
 */

import type { RepairSupplementSubmission } from './continuation.ts'
import type { CriterionResultInput, CriterionResultRecord } from './criteria.ts'

/**
 * Kind of one acceptance conclusion.
 *
 * `task` is the Lead's own formal acceptance of a plan task it implemented
 * itself; it is recorded in the same transaction as the global conclusion and
 * never implies a batch pass.
 */
export const ACCEPTANCE_KINDS = ['batch', 'task', 'global'] as const

/** One acceptance kind. */
export type AcceptanceKind = typeof ACCEPTANCE_KINDS[number]

/** One acceptance verdict. */
export type AcceptanceVerdict = 'pass' | 'fail'

/** Input of `collab_batch_accept`. */
export interface CollabBatchAcceptInput {
  /** Batch under review. */
  readonly batchId: string
  /** Batch revision the Lead judged; a mismatch is refused. */
  readonly expectedBatchRevision: number
  /** Overall verdict for the batch. */
  readonly verdict: AcceptanceVerdict
  /** One result per criterion of the batch snapshot. */
  readonly criteriaResults: readonly CriterionResultInput[]
  /** Lead note retained with the durable conclusion. */
  readonly note?: string
  /** Repair facts recorded in the same transaction, when the Lead fixed a gap itself. */
  readonly repairSupplement?: RepairSupplementSubmission
}

/** Output of `collab_batch_accept`. */
export interface CollabBatchAcceptOutput {
  /** Batch the conclusion applies to. */
  readonly batchId: string
  /** Batch status after the call: `accepted` or still awaiting review. */
  readonly status: string
  /** Recorded verdict. */
  readonly verdict: AcceptanceVerdict
  /** Durable acceptance identity. */
  readonly acceptanceId: string
  /** Criteria that failed, when the verdict is `fail`. */
  readonly failedCriteria: readonly string[]
  /** Criteria still unverified, when the verdict is `fail`. */
  readonly unverifiedCriteria: readonly string[]
}

/** One Lead-owned task acceptance submitted with the global conclusion. */
export interface CollabTaskAcceptanceInput {
  /** Plan task the Lead implemented itself. */
  readonly taskId: string
  /** Verdict for that task only. */
  readonly verdict: AcceptanceVerdict
  /** One result per criterion of the task content the Lead judged. */
  readonly criteriaResults: readonly CriterionResultInput[]
  /** Lead note retained with the durable task conclusion. */
  readonly note?: string
}

/**
 * Input of `collab_task_accept`: an independent Lead acceptance of one
 * Lead-owned implemented task, outside the global conclusion.
 */
export interface CollabLeadTaskAcceptInput extends CollabTaskAcceptanceInput {
  /** Plan revision the Lead judged; a stale value is refused. */
  readonly planRevision: number
}

/** Output of `collab_task_accept`. */
export interface CollabLeadTaskAcceptOutput {
  /** Task the conclusion applies to. */
  readonly taskId: string
  /** Task status after the call: `accepted` on pass, `implemented` on fail. */
  readonly status: string
  /** Recorded verdict. */
  readonly verdict: AcceptanceVerdict
  /** Durable acceptance identity. */
  readonly acceptanceId: string
  /** Criteria that failed, when the verdict is `fail`. */
  readonly failedCriteria: readonly string[]
  /** Criteria still unverified, when the verdict is `fail`. */
  readonly unverifiedCriteria: readonly string[]
}

/** Input of `collab_global_accept`. */
export interface CollabGlobalAcceptInput {
  /** Plan revision the Lead judged; required when the user task has a plan. */
  readonly planRevision?: number
  /** Overall verdict for the user task. */
  readonly verdict: AcceptanceVerdict
  /** One result per global criterion (plan criteria, or the lightweight synthetic one). */
  readonly criteriaResults: readonly CriterionResultInput[]
  /** Delivery summary retained with the conclusion. */
  readonly summary?: string
  /**
   * Formal acceptances of the tasks the Lead implemented itself.
   *
   * A Lead-assigned task can only become `accepted` here, through a structured
   * verdict bound to the task content the Lead actually judged. Progress tools
   * never write `accepted`, and a Sidekick batch may not claim Lead work.
   */
  readonly taskAcceptances?: readonly CollabTaskAcceptanceInput[]
}

/** Output of `collab_global_accept`. */
export interface CollabGlobalAcceptOutput {
  /** User task the conclusion applies to. */
  readonly userTaskId: string
  /** User-task status after the call. */
  readonly status: string
  /** Recorded verdict. */
  readonly verdict: AcceptanceVerdict
  /** Durable acceptance identity. */
  readonly acceptanceId: string
  /** Criteria that failed, when the verdict is `fail`. */
  readonly failedCriteria: readonly string[]
  /** Criteria still unverified, when the verdict is `fail`. */
  readonly unverifiedCriteria: readonly string[]
}

/** One criterion result as presented to a model. */
export interface AcceptanceCriterionView {
  /** Criterion answered. */
  readonly criterionId: string
  /** Observed result. */
  readonly result: CriterionResultRecord['result']
  /** Scope-bound evidence references. */
  readonly evidenceRefs: readonly string[]
  /** Free-text explanation, when one was recorded. */
  readonly explanation: string | null
}

/** One acceptance conclusion as presented to a model or client projection. */
export interface AcceptanceView {
  /** Acceptance identity. */
  readonly acceptanceId: string
  /** Whether this conclusion judged a batch or the whole user task. */
  readonly kind: AcceptanceKind
  /** User task attribution. */
  readonly userTaskId: string
  /** Batch attribution for a batch conclusion. */
  readonly batchId: string | null
  /** Plan revision judged. */
  readonly planRevision: number | null
  /** Batch revision judged. */
  readonly batchRevision: number | null
  /** Recorded verdict. */
  readonly verdict: AcceptanceVerdict
  /** Per-criterion results. */
  readonly criteria: readonly AcceptanceCriterionView[]
  /** Lead note, when one was recorded. */
  readonly note: string | null
  /** Native Session that produced the conclusion. */
  readonly sourceSessionId: string
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Result of one acceptance transaction. */
export interface AcceptanceOutcome {
  /** Durable acceptance identity. */
  readonly acceptanceId: string
  /** Recorded verdict. */
  readonly verdict: AcceptanceVerdict
  /** Criteria that failed. */
  readonly failedCriteria: readonly string[]
  /** Criteria left unverified. */
  readonly unverifiedCriteria: readonly string[]
}
