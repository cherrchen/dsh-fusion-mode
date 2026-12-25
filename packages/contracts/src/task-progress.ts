/**
 * Model-facing task-progress contracts.
 *
 * Progress is business state, not control flow: updating it never wakes the
 * other role and never transfers ownership. Only the four execution statuses
 * are reachable from a model; `accepted` is produced exclusively by a formal
 * acceptance transaction, and `cancelled`/`superseded` by a plan revision.
 *
 * @module @dsh-fusion-preset/contracts/task-progress
 */

/** Statuses a model may set through `collab_task_progress`. */
export const TASK_PROGRESS_STATUSES = ['pending', 'running', 'implemented', 'blocked'] as const

/** One status reachable through the progress tool. */
export type TaskProgressStatus = typeof TASK_PROGRESS_STATUSES[number]

/** Input of `collab_task_progress`. */
export interface TaskProgressInput {
  /** Task the caller is working on. */
  readonly taskId: string
  /** New execution status of that task. */
  readonly status: TaskProgressStatus
  /** Raw tool evidence supporting the new status. */
  readonly evidenceRefs?: readonly string[]
  /** Short factual note retained with the transition. */
  readonly note?: string
  /** Batch revision the caller believes it works under; a mismatch is refused. */
  readonly expectedBatchRevision?: number
}

/** Output of `collab_task_progress`. */
export interface TaskProgressOutput {
  /** Updated task. */
  readonly taskId: string
  /** Status after the write. */
  readonly status: string
  /**
   * Task content revision after the write — the immutable result this exact
   * operation produced. `null` on a replayed row written before the original
   * revision was persisted; the replay never substitutes the current head.
   */
  readonly revision: number | null
  /** Why the revision is unknown, when it is. */
  readonly revisionSource?: 'historical-unprovable'
  /** Batch the task belongs to, when it belongs to one. */
  readonly batchId?: string
}
