/**
 * The model-facing collaboration tools.
 *
 * Under a Fusion preset the native PTC executor is mounted, so these tools are
 * program-only bindings: the model sees them in the generated SDK and calls
 * them inside `run_code`, and calling one directly resolves to
 * `UNKNOWN_TOOL`. Registration is scoped to the preset row, which is what keeps
 * them out of `standard`, `ptc` and every other mode.
 *
 * The tool body derives the operation identity from the trusted native call
 * context, never from model arguments, and hands it to the service so a repeat
 * of the same real invocation is idempotent. The surface is role-specific: a
 * Lead delegates, returns control to a batch or requests rework and decides
 * batch outcomes; a Sidekick escalates or completes. Options that have no
 * business implementation in this milestone are not offered at all.
 *
 * @module @dsh-fusion-mode/host/tools
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  COLLAB_QUERY_COMMUNICATIONS_TOOL,
  COLLAB_QUERY_CONTINUATION_TOOL,
  COLLAB_QUERY_TOOL_CALLS_TOOL,
  COLLAB_SEARCH_COMMUNICATIONS_TOOL,
  COLLAB_SEARCH_TOOL_CALLS_TOOL,
  COLLAB_TASK_COMPLETE_TOOL,
  FUSION_HANDOFF_KINDS,
  type CollabHandoffInput,
  type CollabHandoffOutput,
  type CommunicationSearchInput,
  type FusionHandoffKind,
  type FusionRole,
  type RepairSupplementSubmission,
  type ToolEvidenceSearchInput,
} from '@dsh-fusion-mode/contracts'
import { FusionModeError } from './errors.ts'
import { deriveOperationKey, hashPayload } from './domain/identity.ts'
import type DshFusionModeService from './service.ts'

/** Configuration of one `dsh-fusion-mode/collab-tools` row. */
export interface CollabToolsConfig {
  /**
   * Role this preset row composes. `both` is the role-neutral surface used by a
   * presetless composition that shares one host-plane registry between the
   * roles; there the durable RoleBinding decides what each Session may emit.
   */
  readonly role: FusionRole | 'both'
}

/**
 * Read the calling Agent, refusing a call that has no trusted agent context.
 * @param exec - tool run context.
 * @returns the calling Agent.
 * @throws {FusionModeError} when the call has no agent identity.
 */
function requireAgent(exec: ToolRunContext): Agent {
  if (exec.agent === undefined) {
    throw new FusionModeError('NATIVE_UNAVAILABLE', 'this tool requires a calling agent')
  }
  return exec.agent
}

/** Read a required string argument. */
function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty string')
  }
  return value
}

/** Read an optional string argument. */
function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty string when present')
  }
  return value
}

/**
 * Project one lossless domain value onto the tool output JSON value.
 *
 * The collaboration records are plain JSON data; the projection only restates
 * that fact for the tool-output contract, which cannot carry index signatures.
 * @param value - lossless JSON-compatible value.
 * @returns the same value as the tool output contract types it.
 */
function asToolJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

/** Read a required non-empty string list argument. */
function requiredStringList(value: unknown, field: string): readonly string[] {
  const list = optionalStringList(value, field)
  if (list === undefined || list.length === 0) throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty array of references')
  return list
}

/** Read the optional communication-reference list. */
function optionalRefs(value: unknown): readonly string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.length === 0)) {
    throw new FusionModeError('INVALID_ARGUMENT', 'communicationRefs must be an array of record ids')
  }
  return value as readonly string[]
}

/**
 * Build the collaboration tool definitions for one role.
 * @param service - the host collaboration service.
 * @param config - the row's trusted role.
 * @returns the registry-ready definitions, in registration order.
 */
export function collabToolDefinitions(service: DshFusionModeService, config: CollabToolsConfig): ToolDefinition[] {
  const declaredRole: FusionRole = config.role === 'both' ? 'lead' : config.role
  const definitions: ToolDefinition[] = [
    communicateTool(service, declaredRole),
    handoffTool(service, config),
    searchCommunicationsTool(service, declaredRole),
    queryCommunicationsTool(service, declaredRole),
    searchToolCallsTool(service, declaredRole),
    queryToolCallsTool(service, declaredRole),
    queryContinuationTool(service, declaredRole),
  ]
  if (config.role === 'lead' || config.role === 'both') {
    definitions.push(batchAcceptTool(service, declaredRole), batchAbandonTool(service, declaredRole), taskCompleteTool(service, declaredRole))
  }
  return definitions
}

/** The optional communication-pool tool. */
function communicateTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_COMMUNICATE_TOOL,
    description: 'Record one durable fact in the collaboration pool of the current Lead Session and return its stable reference. It never wakes the other role.',
    parameters: {
      content: { type: 'string', required: true, description: 'The fact to retain. Repeating a semantic idea is allowed.' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Optional labels retained with the record.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          recordRef: { type: 'string', required: true },
          seq: { type: 'number', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'recorded ' + value.recordRef }],
    },
    execute(args, exec) {
      const agent = requireAgent(exec)
      const actor = service.actorOf(agent, declaredRole)
      const operationKey = deriveOperationKey({
        kind: 'communicate',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const input = {
        content: requiredString(args.content, 'content'),
        ...args.tags === undefined ? {} : { tags: args.tags },
      }
      return service.communicate(actor, input, operationKey)
    },
  })
}

/** The role-specific handoff tool. */
function handoffTool(service: DshFusionModeService, config: CollabToolsConfig): ToolDefinition {
  if (config.role === 'both') {
    return defineTool({
      name: COLLAB_HANDOFF_TOOL,
      description: 'Transfer control across the Lead/Sidekick boundary. The durable role binding decides which kinds this Session may emit. The call concludes your turn: the target starts only after this program reaches its safe boundary.',
      parameters: {
        kind: { type: 'string', required: true, enum: ['delegate', 'return_to_batch', 'rework', 'escalate', 'complete'], description: 'Lead: delegate, return_to_batch, rework. Sidekick: escalate, complete.' },
        strategy: { type: 'string', enum: ['fresh', 'continue'], description: 'Delegation strategy (Lead delegate only).' },
        continuationRef: { type: 'string', description: 'Existing valid continuation (Lead delegate with strategy continue).' },
        batchId: { type: 'string', description: 'Existing batch identity (Lead return_to_batch/rework).' },
        continuation: { type: 'string', description: 'Continuation submission (Sidekick complete only).' },
        continuationEvidenceRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence references of that continuation.' },
        message: { type: 'string', required: true, description: 'The instruction or the factual report retained with the intent.' },
        communicationRefs: { type: 'array', items: { type: 'string' }, description: 'Communication records selected from this collaboration domain.' },
        toolCallRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence references selected from this collaboration domain.' },
      },
      output: HANDOFF_OUTPUT,
      async execute(rawArgs, exec) {
        return executeHandoff(service, config.role, rawArgs as unknown as Record<string, unknown>, exec)
      },
    })
  }
  if (config.role === 'lead') {
    return defineTool({
      name: COLLAB_HANDOFF_TOOL,
      description: 'Transfer control to a Sidekick: delegate a new batch, hand a decision back into the same batch, or request rework of a reviewed batch. The call concludes your turn: the target starts only after this program reaches its safe boundary.',
      parameters: {
        kind: { type: 'string', required: true, enum: ['delegate', 'return_to_batch', 'rework'], description: 'delegate starts a new batch; return_to_batch answers an escalation of the same batch; rework returns a batch awaiting review to its own Sidekick.' },
        strategy: { type: 'string', enum: ['fresh', 'continue'], description: 'Cross-batch context strategy of a delegation: fresh starts without predecessor material; continue injects a valid continuationRef.' },
        continuationRef: { type: 'string', description: 'Existing valid continuation of this collaboration domain; required with strategy continue.' },
        batchId: { type: 'string', description: 'Existing batch identity; required for return_to_batch and rework.' },
        message: { type: 'string', required: true, description: 'The instruction retained with the intent.' },
        communicationRefs: { type: 'array', items: { type: 'string' }, description: 'Communication records selected from this collaboration domain to carry across the boundary.' },
        toolCallRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence references selected from this collaboration domain.' },
      },
      output: HANDOFF_OUTPUT,
      async execute(rawArgs, exec) {
        return executeHandoff(service, config.role, rawArgs as unknown as Record<string, unknown>, exec)
      },
    })
  }
  return defineTool({
    name: COLLAB_HANDOFF_TOOL,
    description: 'Return control to the Lead: escalate a decision you cannot make, or complete the delegated batch. The call concludes your turn: do not start more work after it.',
    parameters: {
      kind: { type: 'string', required: true, enum: ['escalate', 'complete'], description: 'escalate asks the Lead for a decision on this batch; complete reports the batch finished and returns control.' },
      continuation: { type: 'string', description: 'Implementation knowledge for a successor batch, submitted only with kind complete. It is stored as a candidate and never returned to the Lead as authority.' },
      continuationEvidenceRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence references the continuation points at (kind complete only).' },
      message: { type: 'string', required: true, description: 'The factual report retained with the intent.' },
      communicationRefs: { type: 'array', items: { type: 'string' }, description: 'Communication records selected from this collaboration domain to carry across the boundary.' },
    },
    output: HANDOFF_OUTPUT,
    async execute(rawArgs, exec) {
      return executeHandoff(service, config.role, rawArgs as unknown as Record<string, unknown>, exec)
    },
  })
}

/** Model-facing output contract of the handoff tool. */
const HANDOFF_OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      handoffId: { type: 'string', required: true },
      kind: { type: 'string', required: true },
      accepted: { type: 'boolean', required: true },
      batchId: { type: 'string' },
      sessionId: { type: 'string' },
      activationId: { type: 'string' },
    },
  },
  render: (_args: unknown, value: { readonly handoffId: string; readonly kind: string }) => [{ type: 'text' as const, text: 'handoff ' + value.handoffId + ' accepted (' + value.kind + ')' }],
} as const

/** Execute one handoff tool call for either role. */
async function executeHandoff(
  service: DshFusionModeService,
  declaredRole: FusionRole | 'both',
  rawArgs: Record<string, unknown>,
  exec: ToolRunContext,
): Promise<CollabHandoffOutput> {
  const agent = requireAgent(exec)
  const actor = service.actorOf(agent, declaredRole === 'both' ? 'lead' : declaredRole)
  const input = narrowHandoffInput(actor.role, rawArgs)
  const operationKey = deriveOperationKey({
    kind: 'handoff',
    leadSessionId: String(actor.leadSessionId),
    sourceSessionId: String(actor.sessionId),
    rootCallId: String(exec.rootCallId),
    callId: String(exec.callId),
  })
  const payloadHash = hashPayload({
    kind: input.kind,
    strategy: input.strategy ?? null,
    continuationRef: input.continuationRef ?? null,
    batchId: input.batchId ?? null,
    message: input.message,
    communicationRefs: input.communicationRefs ?? [],
    toolCallRefs: input.toolCallRefs ?? [],
    continuation: input.continuation?.prompt ?? null,
    continuationEvidenceRefs: input.continuation?.evidenceRefs ?? [],
  })
  const context = { operationKey, payloadHash, rootCallId: String(exec.rootCallId), callId: String(exec.callId) }
  const result = await service.handoff(actor, input, context, agent)
  exec.concludeTurn()
  return result
}

/**
 * Narrow one raw handoff argument object into its role-specific shape.
 * @param role - trusted role of the calling preset.
 * @param raw - raw tool arguments.
 * @returns the validated handoff input.
 * @throws {FusionModeError} for a kind or field combination the role cannot emit.
 */
function narrowHandoffInput(role: FusionRole, raw: Record<string, unknown>): CollabHandoffInput {
  const kind = raw.kind
  if (typeof kind !== 'string' || !(FUSION_HANDOFF_KINDS as readonly string[]).includes(kind)) {
    throw new FusionModeError('INVALID_ARGUMENT', 'kind must be one of ' + FUSION_HANDOFF_KINDS.join(', '))
  }
  const message = requiredString(raw.message, 'message')
  const communicationRefs = optionalRefs(raw.communicationRefs)
  const toolCallRefs = optionalRefs(raw.toolCallRefs)
  const selected = {
    ...communicationRefs === undefined ? {} : { communicationRefs },
    ...toolCallRefs === undefined ? {} : { toolCallRefs },
  }
  if (role === 'sidekick') {
    if (raw.batchId !== undefined || raw.strategy !== undefined || raw.continuationRef !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a Sidekick handoff must not carry batch, strategy or continuationRef fields')
    }
    if (kind === 'complete') {
      const prompt = raw.continuation === undefined ? undefined : requiredString(raw.continuation, 'continuation')
      const evidenceRefs = optionalRefs(raw.continuationEvidenceRefs)
      const continuation = prompt === undefined ? undefined : { prompt, ...evidenceRefs === undefined ? {} : { evidenceRefs } }
      return { kind, message, ...selected, ...continuation === undefined ? {} : { continuation } }
    }
    if (raw.continuation !== undefined || raw.continuationEvidenceRefs !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a continuation may only be submitted with a completion handoff')
    }
    return { kind: kind as FusionHandoffKind, message, ...selected }
  }
  if (kind === 'delegate') {
    if (raw.batchId !== undefined) throw new FusionModeError('INVALID_ARGUMENT', 'a new delegation must not name an existing batch')
    const continuationRef = optionalString(raw.continuationRef, 'continuationRef')
    const strategy = raw.strategy
    if (strategy !== 'fresh' && strategy !== 'continue') {
      throw new FusionModeError('INVALID_ARGUMENT', 'a delegation requires strategy "fresh" or "continue"')
    }
    if (strategy === 'continue' && continuationRef === undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'strategy "continue" requires a continuationRef')
    }
    if (strategy === 'fresh' && continuationRef !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'strategy "fresh" must not carry a continuationRef')
    }
    return {
      kind,
      strategy,
      message,
      ...continuationRef === undefined ? {} : { continuationRef },
      ...selected,
    }
  }
  if (kind === 'return_to_batch' || kind === 'rework') {
    if (raw.strategy !== undefined || raw.continuationRef !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a same-batch handoff must not carry a cross-batch strategy')
    }
    return {
      kind,
      batchId: requiredString(raw.batchId, 'batchId'),
      message,
      ...selected,
    }
  }
  throw new FusionModeError('INVALID_ARGUMENT', 'the Lead cannot emit a ' + kind + ' handoff')
}


/**
 * Read the optional string list argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the list, or undefined when absent.
 */
function optionalStringList(value: unknown, field: string): readonly string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.length === 0)) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be an array of non-empty strings')
  }
  return value as readonly string[]
}

/** Read the optional finite number argument. */
function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a finite number when present')
  }
  return value
}

/** Read the optional role argument. */
function optionalSourceRole(value: unknown): 'lead' | 'sidekick' | undefined {
  if (value === undefined) return undefined
  if (value !== 'lead' && value !== 'sidekick') throw new FusionModeError('INVALID_ARGUMENT', 'sourceRole must be lead or sidekick')
  return value
}

/** Render one bounded page as a short model-facing summary. */
const PAGE_RENDER = (_args: unknown, value: unknown): { type: 'text'; text: string }[] => {
  const page = value as { readonly records?: readonly unknown[]; readonly hits?: readonly unknown[]; readonly nextCursor?: string | null }
  const count = page.records?.length ?? page.hits?.length ?? 0
  return [{ type: 'text', text: String(count) + ' record(s); nextCursor=' + (page.nextCursor ?? 'none') }]
}

/** The shared bounded search output contract. */
const PAGE_OUTPUT = {
  schema: { type: 'json' as const },
  render: PAGE_RENDER,
} as const

/** The bounded communication-pool search tool. */
function searchCommunicationsTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_SEARCH_COMMUNICATIONS_TOOL,
    description: 'Search the communication pool of the current Lead Session. Results are bounded, ordered by domain sequence and paged with an opaque cursor. It never wakes the other role and never reaches another Lead Session.',
    parameters: {
      query: { type: 'string', description: 'Case-insensitive substring matched against retained content and tags.' },
      batchId: { type: 'string', description: 'Restrict to one batch.' },
      userTaskId: { type: 'string', description: 'Restrict to one user task.' },
      sourceRole: { type: 'string', enum: ['lead', 'sidekick'], description: 'Restrict to records written by one role.' },
      cursor: { type: 'string', description: 'Opaque cursor returned by a previous page.' },
      limit: { type: 'number', description: 'Requested page size; clamped into the configured budget.' },
    },
    output: PAGE_OUTPUT,
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const query = optionalString(args.query, 'query')
      const batchId = optionalString(args.batchId, 'batchId')
      const userTaskId = optionalString(args.userTaskId, 'userTaskId')
      const sourceRole = optionalSourceRole(args.sourceRole)
      const cursor = optionalString(args.cursor, 'cursor')
      const limit = optionalNumber(args.limit, 'limit')
      const input: CommunicationSearchInput = {
        ...query === undefined ? {} : { query },
        ...batchId === undefined ? {} : { batchId },
        ...userTaskId === undefined ? {} : { userTaskId },
        ...sourceRole === undefined ? {} : { sourceRole },
        ...cursor === undefined ? {} : { cursor },
        ...limit === undefined ? {} : { limit },
      }
      return asToolJson(await service.searchCommunications(actor, input))
    },
  })
}

/** The scope-checked communication-pool read tool. */
function queryCommunicationsTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_QUERY_COMMUNICATIONS_TOOL,
    description: 'Read named communication records of the current Lead Session. Every reference is scope-checked before any content is returned; a reference of another Lead Session is refused.',
    parameters: {
      refs: { type: 'array', items: { type: 'string' }, required: true, description: 'Record references returned by collab_search_communications or a handoff.' },
    },
    output: {
      schema: { type: 'json' as const },
      render: (_args: unknown, value: unknown) => {
        const page = value as { readonly records?: readonly unknown[] }
        return [{ type: 'text' as const, text: String(page.records?.length ?? 0) + ' record(s)' }]
      },
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      return asToolJson(await service.queryCommunications(actor, { refs: requiredStringList(args.refs, 'refs') }))
    },
  })
}

/** The bounded raw tool evidence search tool. */
function searchToolCallsTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_SEARCH_TOOL_CALLS_TOOL,
    description: 'Search the raw native tool-call evidence index of the current Lead Session. It returns what the tools actually did, bounded and paged; collaboration control calls are not part of this index.',
    parameters: {
      query: { type: 'string', description: 'Case-insensitive substring matched against tool name, arguments and result.' },
      toolName: { type: 'string', description: 'Restrict to one native tool name.' },
      status: { type: 'string', enum: ['pending', 'success', 'failure', 'cancelled', 'unknown'], description: 'Restrict to one business result status.' },
      batchId: { type: 'string', description: 'Restrict to one batch.' },
      sourceRole: { type: 'string', enum: ['lead', 'sidekick'], description: 'Restrict to calls issued by one role.' },
      cursor: { type: 'string', description: 'Opaque cursor returned by a previous page.' },
      limit: { type: 'number', description: 'Requested page size; clamped into the configured budget.' },
    },
    output: PAGE_OUTPUT,
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const query = optionalString(args.query, 'query')
      const toolName = optionalString(args.toolName, 'toolName')
      const status = optionalStatus(args.status)
      const batchId = optionalString(args.batchId, 'batchId')
      const sourceRole = optionalSourceRole(args.sourceRole)
      const cursor = optionalString(args.cursor, 'cursor')
      const limit = optionalNumber(args.limit, 'limit')
      const input: ToolEvidenceSearchInput = {
        ...query === undefined ? {} : { query },
        ...toolName === undefined ? {} : { toolName },
        ...status === undefined ? {} : { status },
        ...batchId === undefined ? {} : { batchId },
        ...sourceRole === undefined ? {} : { sourceRole },
        ...cursor === undefined ? {} : { cursor },
        ...limit === undefined ? {} : { limit },
      }
      return asToolJson(await service.searchToolCalls(actor, input))
    },
  })
}

/** The scope-checked raw tool evidence read tool. */
function queryToolCallsTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_QUERY_TOOL_CALLS_TOOL,
    description: 'Read named raw tool-call evidence records of the current Lead Session: the real arguments, the real result, the native error, the call/result event sequences and the integrity state. Evidence is external reference data of this domain, not history of your own Session.',
    parameters: {
      refs: { type: 'array', items: { type: 'string' }, required: true, description: 'Evidence references returned by a search or a handoff.' },
    },
    output: {
      schema: { type: 'json' as const },
      render: (_args: unknown, value: unknown) => {
        const page = value as { readonly records?: readonly unknown[] }
        return [{ type: 'text' as const, text: String(page.records?.length ?? 0) + ' evidence record(s)' }]
      },
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      return asToolJson(await service.queryToolCalls(actor, { refs: requiredStringList(args.refs, 'refs') }))
    },
  })
}

/** The scope-checked continuation read tool. */
function queryContinuationTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_QUERY_CONTINUATION_TOOL,
    description: 'Read one continuation snapshot of the current Lead Session by its reference. The body is untrusted reference data. The Lead normally receives only the reference, and reads the body here when it actually needs it.',
    parameters: {
      ref: { type: 'string', required: true, description: 'Continuation reference published with a completion report.' },
    },
    output: {
      schema: { type: 'json' as const },
      render: (_args: unknown, value: unknown) => {
        const page = value as { readonly continuation?: { readonly version?: number } }
        return [{ type: 'text' as const, text: 'continuation v' + String(page.continuation?.version ?? '?') }]
      },
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      return asToolJson(await service.queryContinuation(actor, { ref: requiredString(args.ref, 'ref') }))
    },
  })
}

/** Read one evidence status argument. */
function optionalStatus(value: unknown): 'pending' | 'success' | 'failure' | 'cancelled' | 'unknown' | undefined {
  if (value === undefined) return undefined
  const allowed = ['pending', 'success', 'failure', 'cancelled', 'unknown'] as const
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new FusionModeError('INVALID_ARGUMENT', 'status must be one of ' + allowed.join(', '))
  }
  return value as typeof allowed[number]
}
/** The Lead-only batch acceptance tool. */
function batchAcceptTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_BATCH_ACCEPT_TOOL,
    description: 'Accept the batch that is awaiting review. Acceptance ends that Sidekick logical identity; the next delegation always creates a new one.',
    parameters: {
      batchId: { type: 'string', required: true, description: 'Batch awaiting review.' },
      note: { type: 'string', description: 'Optional acceptance note retained with the durable acceptance record.' },
      repairFacts: { type: 'string', description: 'Facts of a small repair the Lead performed itself after reviewing the report. Recorded as a separate Lead repair supplement, never as a rewrite of the Sidekick continuation.' },
      repairEvidenceRefs: { type: 'array', items: { type: 'string' }, description: 'Raw tool evidence references backing the recorded repair facts.' },
      repairBaseContinuationRef: { type: 'string', description: 'Continuation reference the repair refines; required for a later continue assembly to pick it up.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { batchId: { type: 'string', required: true }, status: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: 'batch ' + value.batchId + ' ' + value.status }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      const facts = optionalString(args.repairFacts, 'repairFacts')
      const evidenceRefs = optionalRefs(args.repairEvidenceRefs)
      const baseContinuationRef = optionalString(args.repairBaseContinuationRef, 'repairBaseContinuationRef')
      const repairSupplement: RepairSupplementSubmission | undefined = facts === undefined
        ? undefined
        : {
            facts,
            ...evidenceRefs === undefined ? {} : { evidenceRefs },
            ...baseContinuationRef === undefined ? {} : { baseContinuationRef },
          }
      const input = {
        batchId: requiredString(args.batchId, 'batchId'),
        ...args.note === undefined ? {} : { note: args.note },
        ...repairSupplement === undefined ? {} : { repairSupplement },
      }
      return service.acceptBatch(actor, input)
    },
  })
}

/** The Lead-only batch abandonment tool. */
function batchAbandonTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_BATCH_ABANDON_TOOL,
    description: 'Abandon a batch that is not running. Abandonment ends that Sidekick logical identity and never creates a replacement batch.',
    parameters: {
      batchId: { type: 'string', required: true, description: 'Batch to abandon.' },
      reason: { type: 'string', required: true, description: 'Why the batch is abandoned.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { batchId: { type: 'string', required: true }, status: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: 'batch ' + value.batchId + ' ' + value.status }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      return service.abandonBatch(actor, {
        batchId: requiredString(args.batchId, 'batchId'),
        reason: requiredString(args.reason, 'reason'),
      })
    },
  })
}

/** The Lead-only user-task completion entry. */
function taskCompleteTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_TASK_COMPLETE_TOOL,
    description: 'Close the current user task after delivering its final answer. A later user message then opens an independent task instead of steering this one.',
    parameters: {
      summary: { type: 'string', required: true, description: 'Short delivery summary retained with the completed task.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { userTaskId: { type: 'string', required: true }, status: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: 'user task ' + value.userTaskId + ' ' + value.status }],
    },
    async execute(args, exec) {
      const actor = service.actorOf(requireAgent(exec), declaredRole)
      return service.completeUserTask(actor, { summary: requiredString(args.summary, 'summary') })
    },
  })
}