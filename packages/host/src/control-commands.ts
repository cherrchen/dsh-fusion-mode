/**
 * The user control commands of the collaboration domain (M6-A).
 *
 * DSH human commands are the native, already-authenticated path from the Web
 * client to the Host: the client submits a command line with the real Remote
 * call the shipped UI itself uses, the Host resolves the `Agent` that received
 * it, runs this handler without any model request, and logs `command/run` /
 * `command/done` as user-sourced session events. No new Remote endpoint, HTTP
 * route or RPC prefix is introduced.
 *
 * The command identity is host-minted per invocation, so a repeated submission
 * of the same user action reaches the domain as a distinct command; the domain
 * journal still makes an accidental duplicate (`Command ID` replay) idempotent.
 *
 * @module @dsh-fusion-preset/host/control-commands
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CommandDefinition, CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import { redactSecretText } from './security/redaction.ts'

/** One parsed control action. */
export interface ParsedControlInput {
  /** Action token, or an empty string for a bare `/fusion`. */
  readonly action: string
  /** Remaining whitespace-separated arguments. */
  readonly args: readonly string[]
}

/** Outcome the service hands back to the command handler. */
export interface ControlCommandOutcome {
  /** Whether the action was accepted. */
  readonly ok: boolean
  /** One-line human-readable result, rendered by the dispatching UI. */
  readonly text: string
}

/** The service surface the command definitions need. */
export interface ControlCommandTarget {
  /**
   * Run one control action on behalf of the exact Agent that received the command.
   * @param agent - host-resolved receiving Agent.
   * @param input - parsed action and arguments.
   * @param commandId - host-minted command identity of this invocation.
   * @returns the model-free outcome.
   */
  runControlCommand(agent: Agent, input: ParsedControlInput, commandId: string): Promise<ControlCommandOutcome>
}

/** Actions this command accepts, in the help order. */
export const CONTROL_ACTIONS = ['status', 'stop', 'pause', 'resume', 'approve', 'deny', 'recover', 'route', 'route-reset', 'cleanup-preview', 'cleanup-confirm'] as const

/**
 * Parse one control command line without interpreting free-form text.
 * @param rawInput - text following the command name, exactly as the client sent it.
 * @returns the action token and its arguments.
 */
export function parseControlInput(rawInput: string): ParsedControlInput {
  const trimmed = rawInput.trim()
  if (trimmed.length === 0) return { action: '', args: [] }
  const parts = trimmed.split(/\s+/u)
  return { action: actionTokenOf(parts), args: parts.slice(1) }
}

/**
 * The lowered action token of one split command line.
 * @internal
 * @param parts - the whitespace-split command line.
 * @returns the lower-cased first token, or an empty string when there is none.
 */
export function actionTokenOf(parts: readonly string[]): string {
  return (parts[0] ?? '').toLowerCase()
}

/** Usage line shown when the action is unknown. */
const USAGE = 'usage: /fusion status | stop [reason] | pause [reason] | resume [reason] | approve <approvalId> <observationToken> | deny <approvalId> <observationToken> | recover <caseId> <stateVersion> [note] | route sidekick <provider> <model> [effort] | route-reset [sidekick] | cleanup-preview | cleanup-confirm <previewDigest> DELETE_PREVIEWED_ORPHAN_ARTIFACTS'

/**
 * Build the `/fusion` command definition.
 * @param target - service that performs the action.
 * @returns the registry-ready definition.
 */
export function controlCommandDefinitions(target: ControlCommandTarget): readonly CommandDefinition[] {
  return [{
    name: 'fusion',
    description: 'Control the Fusion collaboration domain of this session: status, stop, pause, resume, approve, deny, confirm a recovery, configure the Sidekick model of this Session, reset Session Sidekick routing, or preview and confirm manual orphan artifact cleanup.',
    input: { hint: 'status | stop | pause | resume | approve <id> <token> | deny <id> <token> | recover <caseId> <stateVersion> | route sidekick <provider> <model> [effort] | route-reset [sidekick] | cleanup-preview | cleanup-confirm <digest> <token>' },
    recordInput: false,
    async handler(invocation: CommandInvocation): Promise<CommandResult> {
      const input = parseControlInput(invocation.rawInput)
      if (input.action === '') return { kind: 'error', text: USAGE }
      if (!(CONTROL_ACTIONS as readonly string[]).includes(input.action)) return { kind: 'error', text: USAGE }
      try {
        const outcome = await target.runControlCommand(invocation.agent, input, String(invocation.commandId))
        return outcome.ok ? { kind: 'success', text: outcome.text } : { kind: 'error', text: outcome.text }
      } catch (error) {
        return { kind: 'error', text: redactSecretText('fusion control failed: ' + (error instanceof Error ? error.message : String(error))) }
      }
    },
  }]
}
