/**
 * Global Plan, batch and acceptance tools.
 *
 * These are program-only PTC bindings like the rest of the collaboration
 * surface. They never execute a task or start an Agent: a plan change is
 * business state, a batch definition freezes a snapshot, and a delegation is the
 * only control handoff. Every command derives its idempotency identity from the
 * trusted native call, never from model arguments.
 *
 * @module @dsh-fusion-preset/host/tools-plan
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_BATCH_DEFINE_TOOL,
  COLLAB_GLOBAL_ACCEPT_TOOL,
  COLLAB_PLAN_GET_TOOL,
  COLLAB_PLAN_SET_TOOL,
  COLLAB_TASK_PROGRESS_TOOL,
  COLLAB_TASK_SELECT_TOOL,
  COLLAB_TASK_ACCEPT_TOOL,
  type BatchDefineInput,
  type CollabBatchAcceptInput,
  type CollabGlobalAcceptInput,
  type CollabLeadTaskAcceptInput,
  type FusionRole,
  type PlanSetInput,
  type CollabTaskSelectInput,
  type TaskProgressInput,
} from '@dsh-fusion-preset/contracts'
import { deriveOperationKey, hashPayload } from './domain/identity.ts'
import type DshFusionPresetService from './service.ts'
import {
  asToolJson,
  repairSubmissionOf,
  requireAgent,
  requiredString,
  toCriterionResult,
} from './tool-args.ts'

/** The criterion shape shared by the plan and batch tools. */
const CRITERION_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    criterionId: { type: 'string', required: true, description: 'Stable identity inside its set, e.g. "C1".' },
    description: { type: 'string', required: true, description: 'The business condition that must hold.' },
    required: { type: 'boolean', description: 'Whether the condition is mandatory. Defaults to true.' },
    evidenceRequired: { type: 'boolean', description: 'Whether a pass needs raw tool evidence. Defaults to true.' },
    verificationHint: { type: 'string', description: 'Suggested verification method. Never executed by the runtime.' },
  },
} as const

/** The criterion-result shape shared by the acceptance tools. */
const CRITERION_RESULT_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    criterionId: { type: 'string', required: true },
    result: { type: 'string', required: true, enum: ['pass', 'fail', 'unverified', 'not-applicable'] },
    evidenceRefs: { type: 'array', items: { type: 'string' } },
    explanation: { type: 'string' },
  },
} as const

/** The single Lead task-selection tool admitted after a retained Stop. */
function taskSelectTool(service: DshFusionPresetService): ToolDefinition {
  return defineTool({
    name: COLLAB_TASK_SELECT_TOOL,
    description: 'After Global Stop and a new user message, choose whether to continue the retained UserTask and Plan or start a new task. This is the only action allowed in the task-decision request; it never starts execution.',
    parameters: {
      choice: { type: 'string', required: true, enum: ['continue-existing', 'start-new'] },
      objective: { type: 'string', description: 'Required non-empty objective when choice is start-new.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { choice: { type: 'string', required: true }, userTaskId: { type: 'string', required: true }, epoch: { type: 'number', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.choice + ' task ' + value.userTaskId + ' in generation ' + String(value.epoch) }],
    },
    async execute(rawArgs, exec) {
      const agent = requireAgent(exec)
      const actor = service.actorOf(agent, 'lead')
      const choice = rawArgs.choice
      const input: CollabTaskSelectInput = choice === 'start-new'
        ? { choice, objective: requiredString(rawArgs.objective, 'objective') }
        : { choice }
      const operationKey = deriveOperationKey({ kind: 'task-select', leadSessionId: String(actor.leadSessionId), sourceSessionId: String(actor.sessionId), rootCallId: String(exec.rootCallId), callId: String(exec.callId) })
      return service.taskSelect(actor, input, { operationKey, payloadHash: hashPayload(input), rootCallId: String(exec.rootCallId), callId: String(exec.callId) })
    },
  })
}

/** The read-only plan tool. */
function planGetTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_PLAN_GET_TOOL,
    description: 'Read the Global Plan of the current user task and the immutable delegation snapshot of one batch. Reading is passive and never wakes the other role.',
    parameters: {
      batchId: { type: 'string', description: 'Batch whose delegation snapshot to include. Defaults to the caller batch or the active batch.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { plan: { type: 'json' }, batch: { type: 'json' } },
      },
      render: (_args, value) => [{
        type: 'text',
        text: 'plan ' + (value.plan === null ? 'none' : 'included') + '; batch ' + (value.batch === null ? 'none' : 'included'),
      }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const result = service.planGet(actor, args.batchId === undefined ? {} : { batchId: args.batchId })
      return { plan: asToolJson(result.plan), batch: asToolJson(result.batch) }
    },
  })
}

/** The Lead-only plan create/revise tool. */
function planSetTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_PLAN_SET_TOOL,
    description: 'Create or revise the Global Plan of the current user task: goal, confirmed constraints, task split with dependencies, and versioned exit criteria. It never starts a Sidekick or executes a task.',
    parameters: {
      expectedRevision: { type: 'integer', description: 'Current plan revision when revising; omit when creating a new plan.' },
      objective: { type: 'string', required: true, description: 'The user goal this plan serves.' },
      constraints: { type: 'array', items: { type: 'string' }, required: true, description: 'Confirmed constraints.' },
      criteria: { type: 'array', items: CRITERION_INPUT, required: true, description: 'Plan-level exit criteria.' },
      tasks: {
        type: 'array',
        required: true,
        description: 'The task split. Task ids are stable inside the plan.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            taskId: { type: 'string', required: true, description: 'Stable identity inside the plan, e.g. "T1".' },
            title: { type: 'string', required: true },
            description: { type: 'string', required: true },
            assignee: { type: 'string', required: true, enum: ['lead', 'sidekick', 'undecided'] },
            dependsOn: { type: 'array', items: { type: 'string' }, required: true },
            criteria: { type: 'array', items: CRITERION_INPUT, required: true },
          },
        },
      },
      reason: { type: 'string', description: 'Why the plan is created or revised. Required when revising.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          planId: { type: 'string', required: true },
          revision: { type: 'integer', required: true },
          status: { type: 'string', required: true },
          taskIds: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'plan ' + value.planId + ' revision ' + String(value.revision) + ' (' + value.status + ')' }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const input: PlanSetInput = {
        ...args.expectedRevision === undefined ? {} : { expectedRevision: Number(args.expectedRevision) },
        objective: requiredString(args.objective, 'objective'),
        constraints: [...args.constraints],
        criteria: args.criteria.map(criterion => ({ ...criterion })),
        tasks: args.tasks.map(task => ({
          ...task,
          dependsOn: [...task.dependsOn],
          criteria: task.criteria.map(criterion => ({ ...criterion })),
        })),
        ...args.reason === undefined ? {} : { reason: args.reason },
      }
      const operationKey = deriveOperationKey({
        kind: 'plan',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const result = service.planSet(actor, input, operationKey, hashPayload(input))
      return { ...result, taskIds: [...result.taskIds] }
    },
  })
}

/** The Lead-only batch definition tool. */
function batchDefineTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_BATCH_DEFINE_TOOL,
    description: 'Define or revise one batch from the current plan: its tasks, objective, constraints and exit criteria. The delegation snapshot is frozen but no Sidekick starts; delegate the batch with collab_handoff afterwards.',
    parameters: {
      batchId: { type: 'string', description: 'Existing batch identity when revising; omit to define a new batch.' },
      expectedBatchRevision: { type: 'integer', description: 'Current batch revision when revising.' },
      planRevision: { type: 'integer', required: true, description: 'Plan revision this definition agrees with.' },
      taskIds: { type: 'array', items: { type: 'string' }, required: true, description: 'Plan tasks assigned to this batch.' },
      objective: { type: 'string', description: 'Batch objective. Defaults to the plan objective.' },
      constraints: { type: 'array', items: { type: 'string' }, description: 'Batch constraints. Defaults to the plan constraints.' },
      criteria: { type: 'array', items: CRITERION_INPUT, description: 'Batch exit criteria. Defaults to the union of the assigned task criteria.' },
      reason: { type: 'string', description: 'Why the batch is defined or revised.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          batchId: { type: 'string', required: true },
          revision: { type: 'integer', required: true },
          status: { type: 'string', required: true },
          taskIds: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'batch ' + value.batchId + ' revision ' + String(value.revision) + ' (' + value.status + ')' }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const input: BatchDefineInput = {
        ...args.batchId === undefined ? {} : { batchId: args.batchId },
        ...args.expectedBatchRevision === undefined ? {} : { expectedBatchRevision: Number(args.expectedBatchRevision) },
        planRevision: Number(args.planRevision),
        taskIds: [...args.taskIds],
        ...args.objective === undefined ? {} : { objective: args.objective },
        ...args.constraints === undefined ? {} : { constraints: [...args.constraints] },
        ...args.criteria === undefined ? {} : { criteria: args.criteria.map(criterion => ({ ...criterion })) },
        ...args.reason === undefined ? {} : { reason: args.reason },
      }
      const operationKey = deriveOperationKey({
        kind: 'batch',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const result = service.batchDefine(actor, input, operationKey, hashPayload(input))
      return { ...result, taskIds: [...result.taskIds] }
    },
  })
}

/** The shared task-progress tool. */
function taskProgressTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_TASK_PROGRESS_TOOL,
    description: 'Report legal progress on one plan task. It is business state only: it never wakes the other role, never transfers control and never accepts work. A Sidekick may only report tasks of its own batch; accepted comes from the Lead acceptance path.',
    parameters: {
      taskId: { type: 'string', required: true, description: 'Task identity inside the current plan.' },
      status: { type: 'string', required: true, enum: ['pending', 'running', 'implemented', 'blocked'], description: 'New execution status.' },
      evidenceRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence supporting the status.' },
      note: { type: 'string', description: 'Short factual note.' },
      expectedBatchRevision: { type: 'integer', description: 'Batch revision you believe you work under; a stale value is refused.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          taskId: { type: 'string', required: true },
          status: { type: 'string', required: true },
          revision: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
          revisionSource: { type: 'string', enum: ['historical-unprovable'] },
          batchId: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'task ' + value.taskId + ' ' + value.status + (value.revision === null ? ' (original revision unavailable)' : '') }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const input: TaskProgressInput = {
        taskId: requiredString(args.taskId, 'taskId'),
        status: args.status,
        ...args.evidenceRefs === undefined ? {} : { evidenceRefs: args.evidenceRefs },
        ...args.note === undefined ? {} : { note: args.note },
        ...args.expectedBatchRevision === undefined ? {} : { expectedBatchRevision: Number(args.expectedBatchRevision) },
      }
      const operationKey = deriveOperationKey({
        kind: 'progress',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      return service.taskProgress(actor, input, operationKey, hashPayload(input))
    },
  })
}

/** The Lead-only formal batch acceptance tool. */
function batchAcceptTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_BATCH_ACCEPT_TOOL,
    description: 'Record the formal acceptance conclusion of a batch that is awaiting review. Answer every exit criterion of the batch snapshot with real evidence. A pass ends that Sidekick logical identity; a fail is recorded and keeps the batch resumable.',
    parameters: {
      batchId: { type: 'string', required: true, description: 'Batch awaiting review.' },
      expectedBatchRevision: { type: 'integer', required: true, description: 'Batch revision you reviewed; a stale value is refused.' },
      verdict: { type: 'string', required: true, enum: ['pass', 'fail'], description: 'Overall verdict. Pass only when every required criterion is passed by real evidence.' },
      criteriaResults: { type: 'array', required: true, items: CRITERION_RESULT_INPUT, description: 'One result per criterion of the batch snapshot.' },
      note: { type: 'string', description: 'Optional acceptance note retained with the durable acceptance record.' },
      repairFacts: { type: 'string', description: 'Facts of a small repair the Lead performed itself after reviewing the report. Recorded as a separate Lead repair supplement in the same transaction as a passing acceptance.' },
      repairEvidenceRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence backing the repair facts.' },
      repairBaseContinuationRef: { type: 'string', description: 'Published continuation of this batch that the repair refines.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          batchId: { type: 'string', required: true },
          status: { type: 'string', required: true },
          verdict: { type: 'string', required: true },
          acceptanceId: { type: 'string', required: true },
          failedCriteria: { type: 'array', items: { type: 'string' }, required: true },
          unverifiedCriteria: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'batch ' + value.batchId + ' ' + value.status + ' (' + value.verdict + ')' }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const repairSupplement = repairSubmissionOf(args)
      const input: CollabBatchAcceptInput = {
        batchId: requiredString(args.batchId, 'batchId'),
        expectedBatchRevision: Number(args.expectedBatchRevision),
        verdict: args.verdict,
        criteriaResults: args.criteriaResults.map(toCriterionResult),
        ...args.note === undefined ? {} : { note: args.note },
        ...repairSupplement === undefined ? {} : { repairSupplement },
      }
      const operationKey = deriveOperationKey({
        kind: 'accept',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const result = service.acceptBatch(actor, input, operationKey, hashPayload(input))
      return { ...result, failedCriteria: [...result.failedCriteria], unverifiedCriteria: [...result.unverifiedCriteria] }
    },
  })
}

/** The Lead-only independent task acceptance tool. */
function taskAcceptTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_TASK_ACCEPT_TOOL,
    description: 'Record the formal acceptance of one Lead-owned implemented task, outside the global conclusion. Use it to accept a Lead task early — for example while Sidekick dependencies are still running — instead of nesting it in collab_global_accept. Answer every criterion of the task content with your own raw evidence; a pass binds the exact content generation you judged.',
    parameters: {
      taskId: { type: 'string', required: true, description: 'Lead-assigned plan task that is already implemented.' },
      planRevision: { type: 'integer', required: true, description: 'Current plan revision you judged; a stale value is refused.' },
      verdict: { type: 'string', required: true, enum: ['pass', 'fail'], description: 'Verdict for this task only. Pass only with your own real evidence.' },
      criteriaResults: { type: 'array', required: true, items: CRITERION_RESULT_INPUT, description: "One result per criterion of this task's content." },
      note: { type: 'string', description: 'Short note retained with the task conclusion.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          taskId: { type: 'string', required: true },
          status: { type: 'string', required: true },
          verdict: { type: 'string', required: true },
          acceptanceId: { type: 'string', required: true },
          failedCriteria: { type: 'array', items: { type: 'string' }, required: true },
          unverifiedCriteria: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'task ' + value.taskId + ' ' + value.status + ' (' + value.verdict + ')' }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const input: CollabLeadTaskAcceptInput = {
        taskId: requiredString(args.taskId, 'taskId'),
        planRevision: Number(args.planRevision),
        verdict: args.verdict,
        criteriaResults: args.criteriaResults.map(toCriterionResult),
        ...args.note === undefined ? {} : { note: args.note },
      }
      const operationKey = deriveOperationKey({
        kind: 'task-accept',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const result = service.acceptLeadTask(actor, input, operationKey, hashPayload(input))
      return { ...result, failedCriteria: [...result.failedCriteria], unverifiedCriteria: [...result.unverifiedCriteria] }
    },
  })
}

/** One Lead-owned task acceptance nested in the global acceptance tool. */
const TASK_ACCEPTANCE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    taskId: { type: 'string', required: true, description: 'Lead-assigned plan task that is already implemented.' },
    verdict: { type: 'string', required: true, enum: ['pass', 'fail'], description: 'Verdict for this task only.' },
    criteriaResults: { type: 'array', required: true, items: CRITERION_RESULT_INPUT, description: "One result per criterion of this task's content." },
    note: { type: 'string', description: 'Short note retained with the task conclusion.' },
  },
} as const

/** The Lead-only global acceptance tool. */
function globalAcceptTool(service: DshFusionPresetService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_GLOBAL_ACCEPT_TOOL,
    description: 'Record the formal whole-task acceptance conclusion after every necessary batch is accepted. It verifies the plan revision, the task states and the criteria results; a batch-level pass never implies a global pass. Tasks the Lead implemented itself are accepted here through taskAcceptances, with their own criteria and evidence.',
    parameters: {
      planRevision: { type: 'integer', description: 'Current plan revision; required when the user task has a plan.' },
      verdict: { type: 'string', required: true, enum: ['pass', 'fail'], description: 'Overall verdict for the user task.' },
      criteriaResults: { type: 'array', required: true, items: CRITERION_RESULT_INPUT, description: 'One result per global criterion.' },
      summary: { type: 'string', description: 'Delivery summary retained with the conclusion.' },
      taskAcceptances: { type: 'array', items: TASK_ACCEPTANCE_INPUT, description: 'Formal acceptances of the Lead-owned implemented tasks; each binds that task content, its criteria and attributable raw evidence.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          userTaskId: { type: 'string', required: true },
          status: { type: 'string', required: true },
          verdict: { type: 'string', required: true },
          acceptanceId: { type: 'string', required: true },
          failedCriteria: { type: 'array', items: { type: 'string' }, required: true },
          unverifiedCriteria: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'user task ' + value.userTaskId + ' ' + value.status + ' (' + value.verdict + ')' }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const input: CollabGlobalAcceptInput = {
        ...args.planRevision === undefined ? {} : { planRevision: Number(args.planRevision) },
        verdict: args.verdict,
        criteriaResults: args.criteriaResults.map(toCriterionResult),
        ...args.summary === undefined ? {} : { summary: args.summary },
        ...args.taskAcceptances === undefined ? {} : {
          taskAcceptances: args.taskAcceptances.map(entry => ({
            taskId: entry.taskId,
            verdict: entry.verdict,
            criteriaResults: entry.criteriaResults.map(toCriterionResult),
            ...entry.note === undefined ? {} : { note: entry.note },
          })),
        },
      }
      const operationKey = deriveOperationKey({
        kind: 'global-accept',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const result = service.globalAccept(actor, input, operationKey, hashPayload(input))
      return { ...result, failedCriteria: [...result.failedCriteria], unverifiedCriteria: [...result.unverifiedCriteria] }
    },
  })
}

/**
 * Build the plan, batch, progress and acceptance tools for one role.
 * @param service - the host collaboration service.
 * @param declaredRole - role the mounted row composes.
 * @param lead - whether this row exposes the Lead-only commands.
 * @returns the registry-ready definitions, in registration order.
 */
export function planAndAcceptanceTools(service: DshFusionPresetService, declaredRole: FusionRole, lead: boolean): ToolDefinition[] {
  const definitions: ToolDefinition[] = [planGetTool(service, declaredRole), taskProgressTool(service, declaredRole)]
  if (lead) {
    definitions.push(
      planSetTool(service, declaredRole),
      batchDefineTool(service, declaredRole),
      batchAcceptTool(service, declaredRole),
      taskAcceptTool(service, declaredRole),
      globalAcceptTool(service, declaredRole),
      taskSelectTool(service),
    )
  }
  return definitions
}
