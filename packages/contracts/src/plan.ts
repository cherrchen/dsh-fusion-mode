/**
 * Model-facing Global Plan and Batch definition contracts.
 *
 * A plan is plugin-owned business state whose purpose is to state the goal, the
 * confirmed constraints, the task split (with dependencies and criteria) and
 * the exit conditions. It is not a workflow script: the runtime never executes a
 * task, delegates a batch or wakes a role because of a plan change.
 *
 * A batch is the default control-handoff unit. Defining one only freezes a
 * delegation snapshot; a Sidekick starts only when the Lead delegates that
 * batch through a handoff.
 *
 * @module @dsh-fusion-preset/contracts/plan
 */

import type {
  BatchDefinitionKind,
  BatchStatus,
  BatchTaskSnapshot,
  FusionRole,
  PlanStatus,
  PlanTaskStatus,
} from './domain.ts'
import type { CriterionInput, CriterionRecord } from './criteria.ts'

/** One plan task supplied by a model. */
export interface PlanTaskInput {
  /** Existing task identity to revise; omitted for a new task. */
  readonly taskId?: string
  /** Short task title. */
  readonly title: string
  /** What the task must accomplish. */
  readonly description: string
  /** Who should own the task. */
  readonly assignee: FusionRole | 'undecided'
  /** Tasks that must be accepted before this one may be accepted. */
  readonly dependsOn: readonly string[]
  /** Exit criteria of this task. */
  readonly criteria: readonly CriterionInput[]
}

/** Input of `collab_plan_set`. */
export interface PlanSetInput {
  /** Current plan revision the caller is revising; omitted when creating. */
  readonly expectedRevision?: number
  /** The user-goal this plan serves. */
  readonly objective: string
  /** Confirmed constraints. */
  readonly constraints: readonly string[]
  /** Plan-level exit criteria. */
  readonly criteria: readonly CriterionInput[]
  /** The task split, in presentation order. */
  readonly tasks: readonly PlanTaskInput[]
  /** Why the plan is being created or revised. */
  readonly reason?: string
}

/** Output of `collab_plan_set`. */
export interface PlanSetOutput {
  /** Plan identity. */
  readonly planId: string
  /** Revision written by this call. */
  readonly revision: number
  /** Resulting plan status. */
  readonly status: PlanStatus
  /** Task identities after the write, in plan order. */
  readonly taskIds: readonly string[]
}

/** One task as presented to a model. */
export interface PlanTaskView {
  /** Task identity. */
  readonly taskId: string
  /** Owning plan. */
  readonly planId: string
  /** User task attribution. */
  readonly userTaskId: string
  /** Short title. */
  readonly title: string
  /** Task description. */
  readonly description: string
  /** Assigned role. */
  readonly assignee: FusionRole | 'undecided'
  /** Dependency task ids. */
  readonly dependsOn: readonly string[]
  /** Task criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Current status. */
  readonly status: PlanTaskStatus
  /** Task content revision. */
  readonly revision: number
}

/** One plan as presented to a model. */
export interface PlanView {
  /** Plan identity. */
  readonly planId: string
  /** User task the plan belongs to. */
  readonly userTaskId: string
  /** Current content revision. */
  readonly revision: number
  /** Objective. */
  readonly objective: string
  /** Confirmed constraints. */
  readonly constraints: readonly string[]
  /** Plan-level criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Plan status. */
  readonly status: PlanStatus
  /** Tasks, in plan order. */
  readonly tasks: readonly PlanTaskView[]
  /** UTC ISO last update. */
  readonly updatedAt: string
}

/** Input of `collab_plan_get`. */
export interface PlanGetInput {
  /** Batch whose delegation snapshot should be included, when one is relevant. */
  readonly batchId?: string
}

/** One immutable batch delegation snapshot as presented to a model. */
export interface BatchSnapshotView {
  /** Batch identity. */
  readonly batchId: string
  /** User task attribution. */
  readonly userTaskId: string
  /** Source plan identity, or null for the lightweight path. */
  readonly planId: string | null
  /** Plan revision the snapshot was taken from. */
  readonly planRevision: number
  /** Batch content revision. */
  readonly revision: number
  /** Objective. */
  readonly objective: string
  /** Constraints. */
  readonly constraints: readonly string[]
  /** Exit criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Assigned task snapshots. */
  readonly tasks: readonly BatchTaskSnapshot[]
  /** Lifecycle status. */
  readonly status: BatchStatus
  /** Bound Sidekick Session, once delegated. */
  readonly sidekickSessionId: string | null
  /** Whether the batch is formal or lightweight. */
  readonly definitionKind: BatchDefinitionKind
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO last update time. */
  readonly updatedAt: string
}

/** Output of `collab_plan_get`. */
export interface PlanGetOutput {
  /** Current plan of this user task, when one exists. */
  readonly plan: PlanView | null
  /** Requested or current batch snapshot, when one applies to the caller. */
  readonly batch: BatchSnapshotView | null
}

/** Input of `collab_batch_define`. */
export interface BatchDefineInput {
  /** Existing batch identity when revising; omitted when defining a new batch. */
  readonly batchId?: string
  /** Current batch revision the caller is revising; required when revising. */
  readonly expectedBatchRevision?: number
  /** Plan revision the definition must agree with. */
  readonly planRevision: number
  /** Tasks assigned to the batch. */
  readonly taskIds: readonly string[]
  /** Batch objective; defaults to the plan objective when omitted. */
  readonly objective?: string
  /** Batch constraints; defaults to the plan constraints when omitted. */
  readonly constraints?: readonly string[]
  /** Batch exit criteria; when omitted they are the union of the task criteria. */
  readonly criteria?: readonly CriterionInput[]
  /** Why the batch is defined or revised. */
  readonly reason?: string
}

/** Output of `collab_batch_define`. */
export interface BatchDefineOutput {
  /** Batch identity. */
  readonly batchId: string
  /** Batch revision written by this call. */
  readonly revision: number
  /** Resulting status. */
  readonly status: BatchStatus
  /** Assigned task identities. */
  readonly taskIds: readonly string[]
}
