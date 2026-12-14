/**
 * Plan, batch, progress and acceptance tool surfaces.
 *
 * These tools are the Lead's business-state write surface, so the oracle is the
 * exact narrowed input the service receives: optional fields must be omitted
 * (never sent as `undefined`) and every nested criterion result must be copied
 * into its contract shape. Rendering is asserted separately because it is the
 * whole model-visible result of a passive read.
 *
 * @module tests/unit/m8e-service-tools-plan
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_BATCH_DEFINE_TOOL,
  COLLAB_GLOBAL_ACCEPT_TOOL,
  COLLAB_PLAN_GET_TOOL,
  COLLAB_PLAN_SET_TOOL,
  COLLAB_TASK_ACCEPT_TOOL,
  COLLAB_TASK_PROGRESS_TOOL,
  COLLAB_TASK_SELECT_TOOL,
} from '../../packages/contracts/src/index.ts'
import { planAndAcceptanceTools } from '../../packages/host/src/tools-plan.ts'

/** Recorded service call of one plan/acceptance operation. */
interface Recorded {
  readonly method: string
  readonly args: readonly unknown[]
}

/** Recording service double with the smallest well-formed answer per method. */
function recordingService() {
  const calls: Recorded[] = []
  const record = (method: string, result: unknown) => (...args: unknown[]) => {
    calls.push({ method, args })
    return result
  }
  return {
    calls,
    actorOf: (agent: Agent, role: string) => {
      calls.push({ method: 'actorOf', args: [agent, role] })
      return { leadSessionId: 'lead-tools-plan', sessionId: 'session-tools-plan', role, epoch: 3 }
    },
    planGet: record('planGet', { plan: null, batch: null }),
    planSet: record('planSet', { planId: 'plan-1', revision: 1, status: 'active', taskIds: ['T1', 'T2'] }),
    batchDefine: record('batchDefine', { batchId: 'batch-1', revision: 2, status: 'defined', taskIds: ['T1'] }),
    taskProgress: record('taskProgress', { taskId: 'T1', status: 'running', revision: null }),
    acceptBatch: record('acceptBatch', {
      batchId: 'batch-1', status: 'accepted', verdict: 'pass', acceptanceId: 'accept-batch', failedCriteria: [], unverifiedCriteria: [],
    }),
    acceptLeadTask: record('acceptLeadTask', {
      taskId: 'T1', status: 'accepted', verdict: 'pass', acceptanceId: 'accept-task', failedCriteria: ['C2'], unverifiedCriteria: [],
    }),
    globalAccept: record('globalAccept', {
      userTaskId: 'task-1', status: 'completed', verdict: 'pass', acceptanceId: 'accept-global', failedCriteria: [], unverifiedCriteria: [],
    }),
    taskSelect: record('taskSelect', { choice: 'start-new', userTaskId: 'task-2', epoch: 2 }),
  }
}

const AGENT = { session: { id: 'session-tools-plan' } } as unknown as Agent
const EXEC = { agent: AGENT, rootCallId: 'root-tools-plan', callId: 'call-tools-plan' } as never

/** One tool definition by name. */
function definitionOf(definitions: readonly ToolDefinition[], name: string): ToolDefinition {
  const definition = definitions.find(candidate => candidate.name === name)
  if (definition === undefined) throw new Error('missing tool definition ' + name)
  return definition
}

/** The narrowed input the service recorded for `method`. */
function inputOf(calls: readonly Recorded[], method: string, index = -1): Record<string, unknown> {
  const matching = calls.filter(call => call.method === method)
  const call = index < 0 ? matching.at(index) : matching[index]
  if (call === undefined) throw new Error('the tool did not call ' + method)
  return call.args[1] as Record<string, unknown>
}

/** Render one tool output through its real renderer. */
function renderOf(definition: ToolDefinition, value: unknown): unknown {
  const output = definition.output as { readonly render?: (args: unknown, value: unknown) => unknown }
  if (output.render === undefined) throw new Error('tool ' + definition.name + ' declares no renderer')
  return output.render({}, value)
}

const CRITERION = { criterionId: 'C1', description: 'the condition', required: true, evidenceRequired: true, verificationHint: 'run it' }

describe('plan and acceptance tool registration', () => {
  it('exposes the Lead-only commands only to a Lead row', () => {
    const service = recordingService()
    const lead = planAndAcceptanceTools(service as never, 'lead', true).map(definition => definition.name)
    const sidekick = planAndAcceptanceTools(service as never, 'sidekick', false).map(definition => definition.name)
    expect(lead).toEqual([
      COLLAB_PLAN_GET_TOOL,
      COLLAB_TASK_PROGRESS_TOOL,
      COLLAB_PLAN_SET_TOOL,
      COLLAB_BATCH_DEFINE_TOOL,
      COLLAB_BATCH_ACCEPT_TOOL,
      COLLAB_TASK_ACCEPT_TOOL,
      COLLAB_GLOBAL_ACCEPT_TOOL,
      COLLAB_TASK_SELECT_TOOL,
    ])
    expect(sidekick).toEqual([COLLAB_PLAN_GET_TOOL, COLLAB_TASK_PROGRESS_TOOL])
  })
})

describe('plan tools', () => {
  it('reads the plan passively with and without a batch filter', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const planGet = definitionOf(definitions, COLLAB_PLAN_GET_TOOL)
    await planGet.execute({}, EXEC)
    expect(inputOf(service.calls, 'planGet')).toEqual({})
    await planGet.execute({ batchId: 'batch-1' }, EXEC)
    expect(inputOf(service.calls, 'planGet', 1)).toEqual({ batchId: 'batch-1' })
    expect(renderOf(planGet, { plan: null, batch: null })).toEqual([{ type: 'text', text: 'plan none; batch none' }])
    expect(renderOf(planGet, { plan: {}, batch: {} })).toEqual([{ type: 'text', text: 'plan included; batch included' }])
  })

  it('writes a plan revision with every optional field and without them', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const planSet = definitionOf(definitions, COLLAB_PLAN_SET_TOOL)
    const full = {
      expectedRevision: 4,
      objective: 'ship it',
      constraints: ['no mocks'],
      criteria: [CRITERION],
      tasks: [{
        taskId: 'T1', title: 'task one', description: 'do it', assignee: 'undecided', dependsOn: ['T0'], criteria: [CRITERION],
      }],
      reason: 'new scope',
    }
    await planSet.execute(full, EXEC)
    expect(inputOf(service.calls, 'planSet')).toEqual({
      expectedRevision: 4,
      objective: 'ship it',
      constraints: ['no mocks'],
      criteria: [CRITERION],
      tasks: [{ taskId: 'T1', title: 'task one', description: 'do it', assignee: 'undecided', dependsOn: ['T0'], criteria: [CRITERION] }],
      reason: 'new scope',
    })
    const minimal = { objective: 'first plan', constraints: [], criteria: [], tasks: [] }
    await planSet.execute(minimal, EXEC)
    expect(inputOf(service.calls, 'planSet', 1)).toEqual(minimal)
    expect(renderOf(planSet, { planId: 'plan-1', revision: 2, status: 'active', taskIds: ['T1'] })).toEqual([
      { type: 'text', text: 'plan plan-1 revision 2 (active)' },
    ])
  })
})

describe('batch and progress tools', () => {
  it('defines a batch with the full optional set and with none of it', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const batchDefine = definitionOf(definitions, COLLAB_BATCH_DEFINE_TOOL)
    await batchDefine.execute({
      batchId: 'batch-1',
      expectedBatchRevision: 3,
      planRevision: 5,
      taskIds: ['T1'],
      objective: 'batch objective',
      constraints: ['constraint'],
      criteria: [CRITERION],
      reason: 'scope changed',
    }, EXEC)
    expect(inputOf(service.calls, 'batchDefine')).toEqual({
      batchId: 'batch-1',
      expectedBatchRevision: 3,
      planRevision: 5,
      taskIds: ['T1'],
      objective: 'batch objective',
      constraints: ['constraint'],
      criteria: [CRITERION],
      reason: 'scope changed',
    })
    await batchDefine.execute({ planRevision: 1, taskIds: ['T2'] }, EXEC)
    expect(inputOf(service.calls, 'batchDefine', 1)).toEqual({ planRevision: 1, taskIds: ['T2'] })
    expect(renderOf(batchDefine, { batchId: 'batch-1', revision: 2, status: 'defined', taskIds: [] })).toEqual([
      { type: 'text', text: 'batch batch-1 revision 2 (defined)' },
    ])
  })

  it('reports task progress with and without the optional evidence facts', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'sidekick', false)
    const progress = definitionOf(definitions, COLLAB_TASK_PROGRESS_TOOL)
    await progress.execute({
      taskId: 'T1',
      status: 'implemented',
      evidenceRefs: ['ev_one'],
      note: 'implemented',
      expectedBatchRevision: 2,
    }, EXEC)
    expect(inputOf(service.calls, 'taskProgress')).toEqual({
      taskId: 'T1', status: 'implemented', evidenceRefs: ['ev_one'], note: 'implemented', expectedBatchRevision: 2,
    })
    await progress.execute({ taskId: 'T2', status: 'running' }, EXEC)
    expect(inputOf(service.calls, 'taskProgress', 1)).toEqual({ taskId: 'T2', status: 'running' })
    expect(renderOf(progress, { taskId: 'T2', status: 'running', revision: null })).toEqual([
      { type: 'text', text: 'task T2 running (original revision unavailable)' },
    ])
    expect(renderOf(progress, { taskId: 'T2', status: 'running', revision: 3 })).toEqual([
      { type: 'text', text: 'task T2 running' },
    ])
  })
})

describe('acceptance tools', () => {
  it('records a batch acceptance with the optional note and repair supplement', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const batchAccept = definitionOf(definitions, COLLAB_BATCH_ACCEPT_TOOL)
    await batchAccept.execute({
      batchId: 'batch-1',
      expectedBatchRevision: 1,
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'C1', result: 'pass', evidenceRefs: ['ev_one'], explanation: 'verified' },
        { criterionId: 'C2', result: 'fail' },
      ],
      note: 'accepted',
      repairFacts: 'fixed the last gap',
      repairEvidenceRefs: ['ev_two'],
      repairBaseContinuationRef: 'continuation-1',
    }, EXEC)
    expect(inputOf(service.calls, 'acceptBatch')).toEqual({
      batchId: 'batch-1',
      expectedBatchRevision: 1,
      verdict: 'pass',
      criteriaResults: [
        { criterionId: 'C1', result: 'pass', evidenceRefs: ['ev_one'], explanation: 'verified' },
        { criterionId: 'C2', result: 'fail' },
      ],
      note: 'accepted',
      repairSupplement: { facts: 'fixed the last gap', evidenceRefs: ['ev_two'], baseContinuationRef: 'continuation-1' },
    })
    await batchAccept.execute({
      batchId: 'batch-2',
      expectedBatchRevision: 2,
      verdict: 'fail',
      criteriaResults: [{ criterionId: 'C1', result: 'unverified' }],
    }, EXEC)
    expect(inputOf(service.calls, 'acceptBatch', 1)).toEqual({
      batchId: 'batch-2',
      expectedBatchRevision: 2,
      verdict: 'fail',
      criteriaResults: [{ criterionId: 'C1', result: 'unverified' }],
    })
    expect(renderOf(batchAccept, {
      batchId: 'batch-1', status: 'accepted', verdict: 'pass', acceptanceId: 'a', failedCriteria: [], unverifiedCriteria: [],
    })).toEqual([{ type: 'text', text: 'batch batch-1 accepted (pass)' }])
  })

  it('records a single Lead task acceptance with and without a note', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const taskAccept = definitionOf(definitions, COLLAB_TASK_ACCEPT_TOOL)
    await taskAccept.execute({
      taskId: 'T1',
      planRevision: 2,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'C1', result: 'pass' }],
      note: 'checked',
    }, EXEC)
    expect(inputOf(service.calls, 'acceptLeadTask')).toEqual({
      taskId: 'T1', planRevision: 2, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass' }], note: 'checked',
    })
    await taskAccept.execute({
      taskId: 'T2', planRevision: 2, verdict: 'fail', criteriaResults: [{ criterionId: 'C1', result: 'fail' }],
    }, EXEC)
    expect(inputOf(service.calls, 'acceptLeadTask', 1)).toEqual({
      taskId: 'T2', planRevision: 2, verdict: 'fail', criteriaResults: [{ criterionId: 'C1', result: 'fail' }],
    })
    expect(renderOf(taskAccept, {
      taskId: 'T1', status: 'accepted', verdict: 'pass', acceptanceId: 'a', failedCriteria: [], unverifiedCriteria: [],
    })).toEqual([{ type: 'text', text: 'task T1 accepted (pass)' }])
  })

  it('records the global acceptance with nested task acceptances and without them', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const globalAccept = definitionOf(definitions, COLLAB_GLOBAL_ACCEPT_TOOL)
    await globalAccept.execute({
      planRevision: 3,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'C1', result: 'pass' }],
      summary: 'delivered',
      taskAcceptances: [
        {
          taskId: 'T1',
          verdict: 'pass',
          criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'verified' }],
          note: 'accepted early',
        },
        { taskId: 'T2', verdict: 'fail', criteriaResults: [{ criterionId: 'C2', result: 'fail' }] },
      ],
    }, EXEC)
    expect(inputOf(service.calls, 'globalAccept')).toEqual({
      planRevision: 3,
      verdict: 'pass',
      criteriaResults: [{ criterionId: 'C1', result: 'pass' }],
      summary: 'delivered',
      taskAcceptances: [
        { taskId: 'T1', verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'verified' }], note: 'accepted early' },
        { taskId: 'T2', verdict: 'fail', criteriaResults: [{ criterionId: 'C2', result: 'fail' }] },
      ],
    })
    await globalAccept.execute({ verdict: 'fail', criteriaResults: [{ criterionId: 'C1', result: 'fail' }] }, EXEC)
    expect(inputOf(service.calls, 'globalAccept', 1)).toEqual({
      verdict: 'fail', criteriaResults: [{ criterionId: 'C1', result: 'fail' }],
    })
    expect(renderOf(globalAccept, {
      userTaskId: 'task-1', status: 'completed', verdict: 'pass', acceptanceId: 'a', failedCriteria: [], unverifiedCriteria: [],
    })).toEqual([{ type: 'text', text: 'user task task-1 completed (pass)' }])
  })

  it('selects the retained or new user task with the required objective only for start-new', async () => {
    const service = recordingService()
    const definitions = planAndAcceptanceTools(service as never, 'lead', true)
    const taskSelect = definitionOf(definitions, COLLAB_TASK_SELECT_TOOL)
    await taskSelect.execute({ choice: 'start-new', objective: 'new task' }, EXEC)
    expect(inputOf(service.calls, 'taskSelect')).toEqual({ choice: 'start-new', objective: 'new task' })
    await taskSelect.execute({ choice: 'continue-existing' }, EXEC)
    expect(inputOf(service.calls, 'taskSelect', 1)).toEqual({ choice: 'continue-existing' })
    expect(renderOf(taskSelect, { choice: 'start-new', userTaskId: 'task-2', epoch: 2 })).toEqual([
      { type: 'text', text: 'start-new task task-2 in generation 2' },
    ])
  })
})
