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
 * of the same real invocation is idempotent.
 *
 * @module @dsh-fusion-mode/host/tools
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  type CollabHandoffKind,
  type CollabHandoffOutput,
  type FusionRole,
} from '@dsh-fusion-mode/contracts'
import { FusionModeError } from './errors.ts'
import { deriveOperationKey, hashPayload } from './domain/identity.ts'
import type { SidekickRoute } from './presets.ts'
import type DshFusionModeService from './service.ts'

/** Configuration of one `dsh-fusion-mode/collab-tools` row. */
export interface CollabToolsConfig {
  /** Role this preset row composes. */
  readonly role: FusionRole
  /** Route the delegated Sidekick must run under; omitted inherits the Lead's. */
  readonly sidekickRoute?: SidekickRoute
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

/**
 * Build the collaboration tool definitions for one role.
 * @param service - the host collaboration service.
 * @param config - the row's trusted role and Sidekick route.
 * @returns the registry-ready definitions, in registration order.
 */
export function collabToolDefinitions(service: DshFusionModeService, config: CollabToolsConfig): ToolDefinition[] {
  const communicate = defineTool({
    name: COLLAB_COMMUNICATE_TOOL,
    description: 'Record one durable fact in the collaboration pool of the current Lead Session and return its stable reference.',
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
      const actor = service.actorOf(agent, config.role)
      const operationKey = deriveOperationKey({
        kind: 'communicate',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const input = {
        content: args.content,
        ...args.tags === undefined ? {} : { tags: args.tags },
      }
      return service.communicate(actor, input, operationKey)
    },
  })

  const handoff = defineTool({
    name: COLLAB_HANDOFF_TOOL,
    description: config.role === 'lead'
      ? 'Delegate a bounded batch to a fresh Sidekick. The call concludes your turn: the Sidekick starts only after this program reaches its safe boundary.'
      : 'Complete the delegated batch and return control to the Lead. The call concludes your turn: do not start more work after it.',
    parameters: {
      kind: { type: 'string', required: true, enum: config.role === 'lead' ? ['delegate'] : ['complete'] },
      message: { type: 'string', required: true, description: 'The instruction (Lead) or the factual result summary (Sidekick).' },
      continuation: { type: 'string', description: 'Implementation notes the next role needs; injected as reference material, never as authority.' },
      communicationRefs: { type: 'array', items: { type: 'string' }, description: 'Pool records to carry across the boundary.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          handoffId: { type: 'string', required: true },
          kind: { type: 'string', required: true },
          accepted: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: 'handoff ' + value.handoffId + ' accepted (' + value.kind + ')' }],
    },
    async execute(args, exec): Promise<CollabHandoffOutput> {
      const agent = requireAgent(exec)
      const actor = service.actorOf(agent, config.role)
      const input = {
        kind: args.kind as CollabHandoffKind,
        message: args.message,
        ...args.continuation === undefined ? {} : { continuation: args.continuation },
        ...args.communicationRefs === undefined ? {} : { communicationRefs: args.communicationRefs },
      }
      const kind = input.kind
      const operationKey = deriveOperationKey({
        kind: 'handoff',
        leadSessionId: String(actor.leadSessionId),
        sourceSessionId: String(actor.sessionId),
        rootCallId: String(exec.rootCallId),
        callId: String(exec.callId),
      })
      const payloadHash = hashPayload({
        kind,
        message: input.message,
        continuation: input.continuation ?? null,
        communicationRefs: input.communicationRefs ?? [],
      })
      const context = { operationKey, payloadHash, rootCallId: String(exec.rootCallId), callId: String(exec.callId) }
      const result = config.role === 'lead'
        ? await service.delegate(actor, {
            input,
            route: config.sidekickRoute ?? {},
            strategy: input.continuation === undefined ? 'fresh' : 'continue',
            context,
          }, agent)
        : await service.complete(actor, input, context, agent)
      exec.concludeTurn()
      return result
    },
  })

  return [communicate, handoff]
}
