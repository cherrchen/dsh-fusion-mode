/**
 * Role-scoped prohibition of the native subagent delegation surface.
 *
 * DEC-B3-19 makes native subagent delegation unavailable to the Fusion Lead
 * (permanently) and to the Fusion Sidekick (for M8-B). The prohibition has two
 * independent layers:
 *
 * 1. Model capability: the native delegation tools are removed from a Fusion
 *    Agent's tool scope. The same scoped definitions feed the direct tool list
 *    and the generated PTC program SDK, so neither surface offers the tools.
 * 2. Host execution: an attempted call is refused before the tool body runs,
 *    whatever route delivered it.
 *
 * Neither layer trusts a display name, model self-description, client-supplied
 * role string or tool-result text. The scope is the real native Agent Session,
 * and the role is its durable effective preset. Fusion's own Sidekick creation
 * does not use these model-facing tools: it goes through the Host's
 * `ctx.subagents` seam, so the prohibition never blocks a lawful handoff.
 *
 * @module @dsh-fusion-preset/host/native-capabilities
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'
import { FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID } from '@dsh-fusion-preset/contracts'

/**
 * Native model-facing tools that spawn or drive subagents in exact DSH rc.4.
 *
 * `subagent` and `subagent_fork` start children, `workflow` fans out
 * subagents from a model-authored script, `list_subagent_models` discovers the
 * routes children may take, and the control family messages, interrupts, lists
 * or waits for children. These names are protocol constants of the pinned
 * release; the compatibility gate admits no other release.
 */
export const NATIVE_SUBAGENT_TOOLS: readonly string[] = Object.freeze([
  'subagent',
  'subagent_fork',
  'send_message',
  'list_agents',
  'interrupt_agent',
  'wait_agent',
  'workflow',
  'list_subagent_models',
])

/** The model-facing refusal reason shared by both enforcement layers. */
const NATIVE_SUBAGENT_DENIAL = 'native subagent delegation is not available to a Fusion role: this capability belongs to the native agent tree, while Fusion delegates only through collab_handoff (DEC-B3-19)'

/**
 * Whether one durable preset id names a Fusion role.
 * @param preset - effective native preset of a Session.
 * @returns true for the Fusion Lead and Fusion Sidekick presets.
 */
export function isFusionRolePreset(preset: string | undefined): boolean {
  return preset === FUSION_MODE_ID || preset === FUSION_SIDEKICK_MODE_ID
}

/**
 * Decide the Host execution denial of one attempted call.
 * @param preset - effective native preset of the calling Agent's Session.
 * @param toolName - attempted model-facing tool name, when the execution has one.
 * @returns the model-facing denial reason, or undefined when the call is not a
 *   native subagent capability attempted by a Fusion role.
 */
export function nativeSubagentDenial(preset: string | undefined, toolName: string | undefined): string | undefined {
  if (!isFusionRolePreset(preset)) return undefined
  if (toolName === undefined || !NATIVE_SUBAGENT_TOOLS.includes(toolName)) return undefined
  return NATIVE_SUBAGENT_DENIAL
}

/**
 * Remove the native delegation surface from one Agent's tool scope.
 *
 * Call through the Agent's own context so the restriction applies to that
 * Agent only. The deny names are supplied unconditionally: the registry
 * accepts names no deployment registers, so a tool mounted after this call —
 * or in a composition that never had it — is still refused by name. The
 * returned disposer lifts the restriction; the registry also ties it to the
 * context lifetime.
 * @param ctx - the Agent's scoped context.
 * @returns the restriction disposer.
 * @throws {Error} when the tool registry rejects the filter, so the caller can
 *   record a fail-closed diagnostic instead of silently running unrestricted.
 */
export function restrictNativeSubagentTools(ctx: Context): () => void {
  return ctx.tools.restrict({ deny: [...NATIVE_SUBAGENT_TOOLS] })
}
