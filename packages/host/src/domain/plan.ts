/**
 * Pure Global Plan rules.
 *
 * These functions decide identity, dependency and revision legality without any
 * SQL or native dependency, so the coordinator can wrap them in one short
 * transaction and tests can exercise the rules directly. They never execute a
 * task, delegate a batch or wake a role.
 *
 * @module @dsh-fusion-mode/host/domain/plan
 */

import {
  MAX_CRITERIA_PER_SET,
  MAX_CRITERION_DESCRIPTION_BYTES,
  utf8ByteLength,
  type BatchTaskSnapshot,
  type CriterionInput,
  type CriterionRecord,
  type PlanTaskInput,
  type PlanTaskRecord,
  type PlanTaskStatus,
} from '@dsh-fusion-mode/contracts'
import { FusionModeError } from '../errors.ts'

/** Stable identity pattern shared by plan tasks and criteria. */
const STABLE_ID = /^[A-Za-z0-9._-]{1,64}$/

/**
 * Validate and normalize one criterion set.
 * @param inputs - model-supplied criteria.
 * @param owner - human-readable owner used in error messages.
 * @returns the durable criterion records, in the supplied order.
 * @throws {FusionModeError} INVALID_ARGUMENT for an invalid or duplicate criterion.
 */
export function normalizeCriteria(inputs: readonly CriterionInput[], owner: string): readonly CriterionRecord[] {
  if (inputs.length > MAX_CRITERIA_PER_SET) {
    throw new FusionModeError('INVALID_ARGUMENT', owner + ' carries ' + String(inputs.length) + ' criteria; the limit is ' + String(MAX_CRITERIA_PER_SET))
  }
  const seen = new Set<string>()
  const records: CriterionRecord[] = []
  for (const input of inputs) {
    const criterionId = input.criterionId?.trim() ?? ''
    if (!STABLE_ID.test(criterionId)) {
      throw new FusionModeError('INVALID_ARGUMENT', 'every ' + owner + ' criterion needs a stable criterionId of 1-64 characters [A-Za-z0-9._-]')
    }
    if (seen.has(criterionId)) throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterionId + ' appears twice in ' + owner)
    seen.add(criterionId)
    const description = input.description.trim()
    if (description.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterionId + ' of ' + owner + ' must state a condition')
    if (utf8ByteLength(description) > MAX_CRITERION_DESCRIPTION_BYTES) {
      throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterionId + ' of ' + owner + ' is over the ' + String(MAX_CRITERION_DESCRIPTION_BYTES) + ' byte description limit')
    }
    const hint = input.verificationHint?.trim()
    records.push({
      criterionId,
      description,
      required: input.required ?? true,
      evidenceRequired: input.evidenceRequired ?? true,
      ...(hint === undefined || hint.length === 0 ? {} : { verificationHint: hint }),
    })
  }
  return records
}

/** One validated task definition of a plan revision payload. */
export interface NormalizedPlanTask {
  /** Stable task identity inside the plan. */
  readonly taskId: string
  /** Title. */
  readonly title: string
  /** Description. */
  readonly description: string
  /** Assignee. */
  readonly assignee: PlanTaskInput['assignee']
  /** Dependency task ids. */
  readonly dependsOn: readonly string[]
  /** Task criteria. */
  readonly criteria: readonly CriterionRecord[]
}

/**
 * Validate the structural identity and dependency graph of one plan payload.
 * @param inputs - model-supplied tasks.
 * @returns the validated task definitions, in payload order.
 * @throws {FusionModeError} INVALID_ARGUMENT for an invalid id, unknown dependency or cycle.
 */
export function normalizePlanTasks(inputs: readonly PlanTaskInput[]): readonly NormalizedPlanTask[] {
  const ids = new Set<string>()
  const tasks: NormalizedPlanTask[] = []
  for (const input of inputs) {
    const taskId = input.taskId?.trim() ?? ''
    if (!STABLE_ID.test(taskId)) throw new FusionModeError('INVALID_ARGUMENT', 'every plan task needs a stable taskId of 1-64 characters [A-Za-z0-9._-]')
    if (ids.has(taskId)) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' appears twice in the plan')
    ids.add(taskId)
    const title = input.title.trim()
    if (title.length === 0) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + taskId + ' must have a title')
    tasks.push({
      taskId,
      title,
      description: input.description.trim(),
      assignee: input.assignee,
      dependsOn: [...new Set(input.dependsOn.map(dependency => dependency.trim()))],
      criteria: normalizeCriteria(input.criteria, 'task ' + taskId),
    })
  }
  for (const task of tasks) {
    for (const dependency of task.dependsOn) {
      if (dependency === task.taskId) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + task.taskId + ' cannot depend on itself')
      if (!ids.has(dependency)) throw new FusionModeError('INVALID_ARGUMENT', 'task ' + task.taskId + ' depends on unknown task ' + dependency)
    }
  }
  assertAcyclic(tasks)
  return tasks
}

/** Refuse a dependency cycle among the tasks of one plan payload. */
function assertAcyclic(tasks: readonly NormalizedPlanTask[]): void {
  const state = new Map<string, 'visiting' | 'visited'>()
  const outgoing = new Map(tasks.map(task => [task.taskId, task.dependsOn]))
  const visit = (taskId: string): void => {
    const mark = state.get(taskId)
    if (mark === 'visited') return
    if (mark === 'visiting') throw new FusionModeError('INVALID_ARGUMENT', 'the plan task dependencies contain a cycle at ' + taskId)
    state.set(taskId, 'visiting')
    for (const dependency of outgoing.get(taskId) ?? []) visit(dependency)
    state.set(taskId, 'visited')
  }
  for (const task of tasks) visit(task.taskId)
}

/** The content fields a plan revision may touch. */
export interface PlanTaskContent {
  /** Title. */
  readonly title: string
  /** Description. */
  readonly description: string
  /** Assignee. */
  readonly assignee: PlanTaskInput['assignee']
  /** Dependency ids. */
  readonly dependsOn: readonly string[]
  /** Criteria. */
  readonly criteria: readonly CriterionRecord[]
}

/**
 * Whether two task definitions describe the same content.
 * @param current - stored task.
 * @param next - requested content.
 * @returns whether every content field is unchanged.
 */
export function sameTaskContent(current: PlanTaskRecord, next: PlanTaskContent): boolean {
  return current.title === next.title &&
    current.description === next.description &&
    current.assignee === next.assignee &&
    current.dependsOn.length === next.dependsOn.length &&
    current.dependsOn.every((dependency, index) => String(dependency) === next.dependsOn[index]) &&
    JSON.stringify(current.criteria) === JSON.stringify(next.criteria)
}

/**
 * Whether one stored plan task still carries the content an immutable batch
 * snapshot froze.
 *
 * Acceptance binds the work a batch actually implemented, not the task identity:
 * a task revised after the snapshot (same `taskId`, different content) was never
 * implemented by that batch and must not inherit its pass. Status and progress
 * are deliberately excluded — only the judged content identity matters, so an
 * unrelated plan edit never invalidates an old valid snapshot.
 * @param record - current plan task.
 * @param snapshot - immutable batch task snapshot.
 * @returns whether the current content is exactly the frozen content.
 */
export function taskContentMatchesSnapshot(record: PlanTaskRecord, snapshot: { readonly title: string; readonly description: string; readonly assignee: string; readonly dependsOn: readonly string[]; readonly criteria: readonly unknown[] }): boolean {
  return record.title === snapshot.title &&
    record.description === snapshot.description &&
    record.assignee === snapshot.assignee &&
    record.dependsOn.length === snapshot.dependsOn.length &&
    record.dependsOn.every((dependency, index) => String(dependency) === snapshot.dependsOn[index]) &&
    JSON.stringify(record.criteria) === JSON.stringify(snapshot.criteria)
}

/**
 * Whether one stored task may keep its status when a revision keeps it.
 * @param status - current status.
 * @returns whether the status survives a content update.
 */
export function taskStatusSurvivesRevision(status: PlanTaskStatus): boolean {
  return status === 'accepted'
}

/**
 * Freeze the plan task set into immutable delegation snapshots.
 * @param tasks - stored plan tasks, in plan order.
 * @returns the snapshot entries.
 */
export function snapshotsOf(tasks: readonly PlanTaskRecord[]): readonly BatchTaskSnapshot[] {
  return tasks.map(task => ({
    taskId: String(task.planTaskId),
    title: task.title,
    description: task.description,
    assignee: task.assignee,
    dependsOn: task.dependsOn.map(String),
    criteria: task.criteria,
  }))
}

/** Input of one batch brief rendering. */
export interface BatchBriefInput {
  /** Batch identity. */
  readonly batchId: string
  /** Objective the batch must accomplish. */
  readonly objective: string
  /** Constraints that bound the work. */
  readonly constraints: readonly string[]
  /** Exit criteria. */
  readonly criteria: readonly CriterionRecord[]
  /** Assigned task snapshots. */
  readonly tasks: readonly BatchTaskSnapshot[]
}

/**
 * Render the deterministic batch contract handed to a newly delegated Sidekick.
 *
 * The text is a pure function of the immutable delegation snapshot, so the same
 * batch always renders the same brief and a revision produces a different one.
 * @param input - frozen batch contract.
 * @returns the brief text.
 */
export function renderBatchBrief(input: BatchBriefInput): string {
  const lines = ['[Fusion batch contract - ' + input.batchId + ']', '', 'Objective:', input.objective]
  if (input.constraints.length > 0) {
    lines.push('', 'Constraints:')
    for (const constraint of input.constraints) lines.push('- ' + constraint)
  }
  if (input.tasks.length > 0) {
    lines.push('', 'Assigned tasks:')
    for (const task of input.tasks) {
      lines.push('- ' + task.taskId + ': ' + task.title + (task.description.length === 0 ? '' : ' - ' + task.description))
      if (task.dependsOn.length > 0) lines.push('    depends on: ' + task.dependsOn.join(', '))
      if (task.criteria.length > 0) lines.push('    task criteria: ' + task.criteria.map(criterion => (criterion.required ? '' : '(optional) ') + criterion.criterionId + ': ' + criterion.description).join('; '))
    }
  }
  if (input.criteria.length > 0) {
    lines.push('', 'Exit criteria the Lead will verify:')
    for (const criterion of input.criteria) {
      lines.push('- ' + criterion.criterionId + (criterion.required ? '' : ' (optional)') + ': ' + criterion.description + (criterion.verificationHint === undefined ? '' : ' [' + criterion.verificationHint + ']'))
    }
  }
  lines.push('', 'Work autonomously inside this batch. Mark task progress with collab_task_progress; implemented is not accepted. Report completion with collab_handoff kind complete and real evidence.')
  return lines.join(String.fromCharCode(10))
}
