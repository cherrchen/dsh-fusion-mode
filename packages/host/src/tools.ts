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
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  COLLAB_TASK_COMPLETE_TOOL,
  FUSION_HANDOFF_KINDS,
  type CollabHandoffInput,
  type CollabHandoffOutput,
  type FusionHandoffKind,
  type FusionRole,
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
  const definitions: ToolDefinition[] = [communicateTool(service, declaredRole), handoffTool(service, config)]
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
        message: { type: 'string', required: true, description: 'The instruction or the factual report retained with the intent.' },
        communicationRefs: { type: 'array', items: { type: 'string' }, description: 'Communication records selected from this collaboration domain.' },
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
    continuation: input.continuation?.prompt ?? null,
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
  if (role === 'sidekick') {
    if (raw.batchId !== undefined || raw.strategy !== undefined || raw.continuationRef !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a Sidekick handoff must not carry batch, strategy or continuationRef fields')
    }
    if (kind === 'complete') {
      const continuation = raw.continuation === undefined ? undefined : { prompt: requiredString(raw.continuation, 'continuation') }
      return { kind, message, ...communicationRefs === undefined ? {} : { communicationRefs }, ...continuation === undefined ? {} : { continuation } }
    }
    if (raw.continuation !== undefined) {
      throw new FusionModeError('INVALID_ARGUMENT', 'a continuation may only be submitted with a completion handoff')
    }
    return { kind: kind as FusionHandoffKind, message, ...communicationRefs === undefined ? {} : { communicationRefs } }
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
      ...communicationRefs === undefined ? {} : { communicationRefs },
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
      ...communicationRefs === undefined ? {} : { communicationRefs },
    }
  }
  throw new FusionModeError('INVALID_ARGUMENT', 'the Lead cannot emit a ' + kind + ' handoff')
}

/** The Lead-only batch acceptance tool. */
function batchAcceptTool(service: DshFusionModeService, declaredRole: FusionRole): ToolDefinition {
  return defineTool({
    name: COLLAB_BATCH_ACCEPT_TOOL,
    description: 'Accept the batch that is awaiting review. Acceptance ends that Sidekick logical identity; the next delegation always creates a new one.',
    parameters: {
      batchId: { type: 'string', required: true, description: 'Batch awaiting review.' },
      note: { type: 'string', description: 'Optional acceptance note retained with the durable acceptance record.' },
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
      const input = {
        batchId: requiredString(args.batchId, 'batchId'),
        ...args.note === undefined ? {} : { note: args.note },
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