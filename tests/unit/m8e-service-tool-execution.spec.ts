/**
 * Role-specific tool surfaces: argument narrowing and model-facing rendering.
 *
 * Every collaboration tool is a program-only binding, so the only contract a
 * model sees is (a) what the tool accepts and (b) what it renders. This suite
 * executes the real definitions against a recording service double, so the
 * oracles assert the exact narrowed input the durable layer receives and the
 * stable refusal code of every rejected argument combination. The production
 * state machine is covered by the native suites; here the seam under test is
 * `tools.ts` itself.
 *
 * @module tests/unit/m8e-service-tool-execution
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  COLLAB_QUERY_COMMUNICATIONS_TOOL,
  COLLAB_QUERY_CONTINUATION_TOOL,
  COLLAB_QUERY_TOOL_CALLS_TOOL,
  COLLAB_SEARCH_COMMUNICATIONS_TOOL,
  COLLAB_SEARCH_TOOL_CALLS_TOOL,
  COLLAB_TASK_COMPLETE_TOOL,
  type FusionRole,
} from '../../packages/contracts/src/index.ts'
import { collabToolDefinitions } from '../../packages/host/src/tools.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'

/** One recorded service call. */
interface ServiceCall {
  readonly method: string
  readonly args: readonly unknown[]
}

/**
 * Recording service double.
 *
 * It produces the smallest well-formed answer of every method a tool may call;
 * the test reads `calls` to assert what the tool narrowed the model arguments to.
 * @returns the double and its call log.
 */
function recordingService() {
  const calls: ServiceCall[] = []
  const record = (method: string, result: unknown) => async (...args: unknown[]) => {
    calls.push({ method, args })
    return result
  }
  const communicationsPage = { records: [{ recordRef: 'comm_one' }, { recordRef: 'comm_two' }], nextCursor: 'cursor-next' }
  const evidencePage = { records: [{ ref: 'ev_one' }], hits: undefined, nextCursor: null }
  return {
    calls,
    actorOf: (agent: Agent, role: FusionRole) => {
      calls.push({ method: 'actorOf', args: [agent, role] })
      return { leadSessionId: 'lead-tool-exec', sessionId: 'session-tool-exec', role, epoch: 4 }
    },
    communicate: record('communicate', { recordRef: 'comm_one', seq: 1 }),
    handoff: record('handoff', { handoffId: 'handoff-1', kind: 'delegate', accepted: true }),
    searchCommunications: record('searchCommunications', communicationsPage),
    queryCommunications: record('queryCommunications', communicationsPage),
    searchToolCalls: record('searchToolCalls', evidencePage),
    queryToolCalls: record('queryToolCalls', evidencePage),
    queryContinuation: record('queryContinuation', { continuation: { version: 7, prompt: 'body' } }),
    abandonBatch: record('abandonBatch', { batchId: 'batch-1', status: 'abandoned' }),
    completeUserTask: record('completeUserTask', { userTaskId: 'task-1', status: 'completed' }),
  }
}

/** Build one tool execution context with a recording `concludeTurn`. */
function execOf(agent: Agent, concluded: { count: number }) {
  return {
    agent,
    rootCallId: 'root-tool-exec',
    callId: 'call-tool-exec',
    concludeTurn: () => { concluded.count += 1 },
  } as never
}

/**
 * Stable code of the refusal `call` raised.
 *
 * The tool transport validates the declared parameter schema before the body
 * runs, so a schema violation surfaces as `INVALID_ARGS`; a value the schema
 * admits but the domain refuses surfaces as its {@link FusionModeError} code.
 * @param call - invocation under test.
 * @returns the stable refusal code.
 */
async function codeOf(call: () => unknown): Promise<string> {
  try {
    await call()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    const code = (error as { readonly code?: unknown } | null)?.code
    if (typeof code === 'string') return code
    throw error
  }
  throw new Error('expected the call to be refused')
}

/** One definition by name. */
function definitionOf(definitions: readonly ToolDefinition[], name: string): ToolDefinition {
  const definition = definitions.find(candidate => candidate.name === name)
  if (definition === undefined) throw new Error('missing tool definition ' + name)
  return definition
}

/** Render one tool output through its real renderer. */
function renderOf(definition: ToolDefinition, value: unknown): unknown {
  const output = definition.output as { readonly render?: (args: unknown, value: unknown) => unknown }
  if (output.render === undefined) throw new Error('tool ' + definition.name + ' declares no renderer')
  return output.render({}, value)
}

const AGENT = { session: { id: 'session-tool-exec' } } as unknown as Agent

describe('communication and handoff tools', () => {
  it('records communication only from the trusted caller and renders its reference', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const communicate = definitionOf(definitions, COLLAB_COMMUNICATE_TOOL)
    const concluded = { count: 0 }
    const exec = execOf(AGENT, concluded)
    await expect(communicate.execute({ content: 'fact', tags: ['tag'] }, exec)).resolves.toEqual({ recordRef: 'comm_one', seq: 1 })
    await expect(communicate.execute({ content: 'fact' }, exec)).resolves.toEqual({ recordRef: 'comm_one', seq: 1 })
    const inputs = service.calls.filter(call => call.method === 'communicate').map(call => call.args[1])
    expect(inputs).toEqual([{ content: 'fact', tags: ['tag'] }, { content: 'fact' }])
    expect(renderOf(communicate, { recordRef: 'comm_one', seq: 1 })).toEqual([{ type: 'text', text: 'recorded comm_one' }])
    await expect(codeOf(() => communicate.execute({ content: ' ' }, exec))).resolves.toBe('INVALID_ARGUMENT')
  })

  it('narrows every Lead handoff shape and refuses the cross-field combinations', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const handoff = definitionOf(definitions, COLLAB_HANDOFF_TOOL)
    const concluded = { count: 0 }
    const exec = execOf(AGENT, concluded)

    await expect(handoff.execute({ kind: 'delegate', strategy: 'fresh', message: 'do it' }, exec)).resolves.toEqual({
      handoffId: 'handoff-1', kind: 'delegate', accepted: true,
    })
    expect(concluded.count).toBe(1)
    const inputs = service.calls.filter(call => call.method === 'handoff').map(call => call.args[1])
    expect(inputs[0]).toEqual({ kind: 'delegate', strategy: 'fresh', message: 'do it' })
    // The operation identity is derived from the trusted context, never arguments.
    const context = service.calls.filter(call => call.method === 'handoff')[0]!.args[2] as Record<string, unknown>
    expect(context.rootCallId).toBe('root-tool-exec')
    expect(context.callId).toBe('call-tool-exec')
    expect(typeof context.payloadHash).toBe('string')
    expect(renderOf(handoff, { handoffId: 'handoff-1', kind: 'delegate' })).toEqual([
      { type: 'text', text: 'handoff handoff-1 accepted (delegate)' },
    ])

    await handoff.execute({
      kind: 'delegate',
      strategy: 'continue',
      continuationRef: 'continuation-1',
      batchId: 'batch-1',
      message: 'continue it',
      communicationRefs: ['comm_one'],
      toolCallRefs: ['ev_one'],
    }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'delegate',
      strategy: 'continue',
      message: 'continue it',
      batchId: 'batch-1',
      continuationRef: 'continuation-1',
      communicationRefs: ['comm_one'],
      toolCallRefs: ['ev_one'],
    })
    await handoff.execute({ kind: 'return_to_batch', batchId: 'batch-1', message: 'use the fixture' }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'return_to_batch', batchId: 'batch-1', message: 'use the fixture',
    })
    await handoff.execute({ kind: 'rework', batchId: 'batch-1', message: 'rework it' }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'rework', batchId: 'batch-1', message: 'rework it',
    })

    const refusals: Record<string, readonly [Record<string, unknown>, string]> = {
      'unknown kind': [{ kind: 'bogus', message: 'm' }, 'INVALID_ARGS'],
      'missing kind': [{ message: 'm' }, 'INVALID_ARGS'],
      'missing message': [{ kind: 'delegate', strategy: 'fresh' }, 'INVALID_ARGS'],
      'missing strategy': [{ kind: 'delegate', message: 'm' }, 'INVALID_ARGUMENT'],
      'unknown strategy': [{ kind: 'delegate', strategy: 'later', message: 'm' }, 'INVALID_ARGS'],
      'continue without ref': [{ kind: 'delegate', strategy: 'continue', message: 'm' }, 'INVALID_ARGUMENT'],
      'fresh with ref': [{ kind: 'delegate', strategy: 'fresh', continuationRef: 'continuation-1', message: 'm' }, 'INVALID_ARGUMENT'],
      'same-batch with strategy': [{ kind: 'return_to_batch', batchId: 'batch-1', strategy: 'fresh', message: 'm' }, 'INVALID_ARGUMENT'],
      'same-batch without batch': [{ kind: 'rework', message: 'm' }, 'INVALID_ARGUMENT'],
      'sidekick kind on lead': [{ kind: 'escalate', message: 'm' }, 'INVALID_ARGS'],
      'empty reference': [{ kind: 'delegate', strategy: 'fresh', message: 'm', communicationRefs: [''] }, 'INVALID_ARGUMENT'],
    }
    for (const [label, [args, code]] of Object.entries(refusals)) {
      await expect(codeOf(() => handoff.execute(args, exec)), label).resolves.toBe(code)
    }
    // Exactly the successful calls concluded their turn; refusals did not.
    expect(concluded.count).toBe(4)
  })

  it('narrows the Sidekick handoff shapes, including the completion continuation', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'sidekick' })
    const handoff = definitionOf(definitions, COLLAB_HANDOFF_TOOL)
    const concluded = { count: 0 }
    const exec = execOf(AGENT, concluded)

    await handoff.execute({ kind: 'escalate', message: 'need a decision', communicationRefs: ['comm_one'] }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'escalate', message: 'need a decision', communicationRefs: ['comm_one'],
    })
    await handoff.execute({ kind: 'complete', message: 'done', continuation: 'continuation body' }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'complete', message: 'done', continuation: { prompt: 'continuation body' },
    })
    await handoff.execute({ kind: 'complete', message: 'done' }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({ kind: 'complete', message: 'done' })
    await handoff.execute({
      kind: 'complete',
      message: 'done',
      continuation: 'the fixture was stale',
      continuationEvidenceRefs: ['ev_one'],
      toolCallRefs: ['ev_two'],
    }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({
      kind: 'complete',
      message: 'done',
      continuation: { prompt: 'the fixture was stale', evidenceRefs: ['ev_one'] },
      toolCallRefs: ['ev_two'],
    })
    // Evidence refs without a prompt are not a continuation by themselves.
    await handoff.execute({ kind: 'complete', message: 'done', continuationEvidenceRefs: ['ev_one'] }, exec)
    expect(service.calls.filter(call => call.method === 'handoff').at(-1)!.args[1]).toEqual({ kind: 'complete', message: 'done' })

    const refusals: Record<string, readonly [Record<string, unknown>, string]> = {
      'cross-batch batch id': [{ kind: 'escalate', message: 'm', batchId: 'batch-1' }, 'INVALID_ARGUMENT'],
      'cross-batch strategy': [{ kind: 'escalate', message: 'm', strategy: 'fresh' }, 'INVALID_ARGUMENT'],
      'cross-batch continuation ref': [{ kind: 'escalate', message: 'm', continuationRef: 'continuation-1' }, 'INVALID_ARGUMENT'],
      'continuation on escalation': [{ kind: 'escalate', message: 'm', continuation: 'body' }, 'INVALID_ARGUMENT'],
      'continuation evidence on escalation': [{ kind: 'escalate', message: 'm', continuationEvidenceRefs: ['ev_one'] }, 'INVALID_ARGUMENT'],
      'empty continuation': [{ kind: 'complete', message: 'm', continuation: ' ' }, 'INVALID_ARGUMENT'],
      'empty continuation evidence': [{ kind: 'complete', message: 'm', continuation: 'body', continuationEvidenceRefs: [''] }, 'INVALID_ARGUMENT'],
      'lead kind on sidekick': [{ kind: 'delegate', message: 'm' }, 'INVALID_ARGS'],
      'unknown kind': [{ kind: 'bogus', message: 'm' }, 'INVALID_ARGS'],
    }
    for (const [label, [args, code]] of Object.entries(refusals)) {
      await expect(codeOf(() => handoff.execute(args, exec)), label).resolves.toBe(code)
    }
    expect(concluded.count).toBe(5)
  })

  it('lets the role-neutral surface emit the Lead shapes through the durable binding', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'both' })
    const handoff = definitionOf(definitions, COLLAB_HANDOFF_TOOL)
    const concluded = { count: 0 }
    await handoff.execute({ kind: 'delegate', strategy: 'fresh', message: 'neutral' }, execOf(AGENT, concluded))
    expect(service.calls.find(call => call.method === 'actorOf')!.args[1]).toBe('lead')
    expect(concluded.count).toBe(1)
    // The neutral schema admits the Sidekick kinds, and the role narrowing then
    // refuses a Lead-kind mismatch before the durable call.
    await expect(codeOf(() => handoff.execute({ kind: 'escalate', message: 'm' }, execOf(AGENT, concluded)))).resolves.toBe('INVALID_ARGUMENT')
    expect(concluded.count).toBe(1)
    // The role-neutral surface also declares the Lead-only tools.
    const names = definitions.map(definition => definition.name)
    expect(names).toContain(COLLAB_BATCH_ABANDON_TOOL)
    expect(names).toContain(COLLAB_TASK_COMPLETE_TOOL)
  })
})

describe('search, query and control tools', () => {
  it('narrows every optional search filter and renders both page shapes', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const concluded = { count: 0 }
    const exec = execOf(AGENT, concluded)
    const search = definitionOf(definitions, COLLAB_SEARCH_COMMUNICATIONS_TOOL)
    await search.execute({}, exec)
    expect(service.calls.filter(call => call.method === 'searchCommunications').at(-1)!.args[1]).toEqual({})
    await search.execute({
      query: 'text',
      batchId: 'batch-1',
      userTaskId: 'task-1',
      sourceRole: 'sidekick',
      cursor: 'cursor-1',
      limit: 5,
    }, exec)
    expect(service.calls.filter(call => call.method === 'searchCommunications').at(-1)!.args[1]).toEqual({
      query: 'text', batchId: 'batch-1', userTaskId: 'task-1', sourceRole: 'sidekick', cursor: 'cursor-1', limit: 5,
    })
    await expect(codeOf(() => search.execute({ sourceRole: 'both' }, exec))).resolves.toBe('INVALID_ARGS')
    await expect(codeOf(() => search.execute({ limit: Number.POSITIVE_INFINITY }, exec))).resolves.toBe('INVALID_ARGS')
    expect(renderOf(search, { records: [{}, {}], nextCursor: 'cursor-next' })).toEqual([
      { type: 'text', text: '2 record(s); nextCursor=cursor-next' },
    ])
    expect(renderOf(search, { hits: [{}, {}, {}] })).toEqual([{ type: 'text', text: '3 record(s); nextCursor=none' }])
    expect(renderOf(search, {})).toEqual([{ type: 'text', text: '0 record(s); nextCursor=none' }])

    const evidenceSearch = definitionOf(definitions, COLLAB_SEARCH_TOOL_CALLS_TOOL)
    await evidenceSearch.execute({}, exec)
    expect(service.calls.filter(call => call.method === 'searchToolCalls').at(-1)!.args[1]).toEqual({})
    await evidenceSearch.execute({
      query: 'text',
      toolName: 'bash',
      status: 'cancelled',
      batchId: 'batch-1',
      sourceRole: 'lead',
      cursor: 'cursor-1',
      limit: 2,
    }, exec)
    expect(service.calls.filter(call => call.method === 'searchToolCalls').at(-1)!.args[1]).toEqual({
      query: 'text', toolName: 'bash', status: 'cancelled', batchId: 'batch-1', sourceRole: 'lead', cursor: 'cursor-1', limit: 2,
    })
    await expect(codeOf(() => evidenceSearch.execute({ status: 'unknownish' }, exec))).resolves.toBe('INVALID_ARGS')
    expect(renderOf(evidenceSearch, { records: [{}] })).toEqual([{ type: 'text', text: '1 record(s); nextCursor=none' }])
  })

  it('reads named records and continuations only through their scope-checked references', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const exec = execOf(AGENT, { count: 0 })
    const queryCommunications = definitionOf(definitions, COLLAB_QUERY_COMMUNICATIONS_TOOL)
    await queryCommunications.execute({ refs: ['comm_one'] }, exec)
    expect(service.calls.filter(call => call.method === 'queryCommunications').at(-1)!.args[1]).toEqual({ refs: ['comm_one'] })
    await expect(codeOf(() => queryCommunications.execute({ refs: [] }, exec))).resolves.toBe('INVALID_ARGUMENT')
    expect(renderOf(queryCommunications, { records: [{}, {}] })).toEqual([{ type: 'text', text: '2 record(s)' }])
    expect(renderOf(queryCommunications, {})).toEqual([{ type: 'text', text: '0 record(s)' }])

    const queryToolCalls = definitionOf(definitions, COLLAB_QUERY_TOOL_CALLS_TOOL)
    await queryToolCalls.execute({ refs: ['ev_one'] }, exec)
    expect(service.calls.filter(call => call.method === 'queryToolCalls').at(-1)!.args[1]).toEqual({ refs: ['ev_one'] })
    expect(renderOf(queryToolCalls, { records: [{}] })).toEqual([{ type: 'text', text: '1 evidence record(s)' }])
    expect(renderOf(queryToolCalls, {})).toEqual([{ type: 'text', text: '0 evidence record(s)' }])

    const continuation = definitionOf(definitions, COLLAB_QUERY_CONTINUATION_TOOL)
    await continuation.execute({ ref: 'cont_one' }, exec)
    expect(service.calls.filter(call => call.method === 'queryContinuation').at(-1)!.args[1]).toEqual({ ref: 'cont_one' })
    expect(renderOf(continuation, { continuation: { version: 7 } })).toEqual([{ type: 'text', text: 'continuation v7' }])
    expect(renderOf(continuation, {})).toEqual([{ type: 'text', text: 'continuation v?' }])
  })

  it('abandons a batch and completes a user task through their Lead-only entries', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const exec = execOf(AGENT, { count: 0 })
    const abandon = definitionOf(definitions, COLLAB_BATCH_ABANDON_TOOL)
    await abandon.execute({ batchId: 'batch-1', reason: 'superseded' }, exec)
    expect(service.calls.filter(call => call.method === 'abandonBatch').at(-1)!.args[1]).toEqual({ batchId: 'batch-1', reason: 'superseded' })
    expect(renderOf(abandon, { batchId: 'batch-1', status: 'abandoned' })).toEqual([{ type: 'text', text: 'batch batch-1 abandoned' }])

    const complete = definitionOf(definitions, COLLAB_TASK_COMPLETE_TOOL)
    await complete.execute({ summary: 'delivered' }, exec)
    expect(service.calls.filter(call => call.method === 'completeUserTask').at(-1)!.args[1]).toEqual({ summary: 'delivered' })
    expect(renderOf(complete, { userTaskId: 'task-1', status: 'completed' })).toEqual([{ type: 'text', text: 'user task task-1 completed' }])
  })

  it('refuses a tool call with no trusted agent before any service access', async () => {
    const service = recordingService()
    const definitions = collabToolDefinitions(service as never, { role: 'lead' })
    const communicate = definitionOf(definitions, COLLAB_COMMUNICATE_TOOL)
    await expect(codeOf(() => communicate.execute({ content: 'fact' }, { rootCallId: 'root', callId: 'call' } as never))).resolves.toBe('NATIVE_UNAVAILABLE')
    expect(service.calls).toEqual([])
  })
})
