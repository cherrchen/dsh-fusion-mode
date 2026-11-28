/**
 * The Fusion Mode preset compositions.
 *
 * A DSH mode IS an agent preset: the registry mounts one plugin tree per preset
 * revision and every Session records the preset id it runs under. The Fusion
 * Mode therefore composes its Lead role here, and reserves a second preset for
 * the Sidekick child Agent that \`dsh-subagent\` mounts with
 * \`agentPreset: 'fusion-sidekick'\`.
 *
 * PTC is a presentation of the tool executor, not a separate framework: both
 * presets mount \`@deepseek-ai/dsh-tool-executor-ptc\` instead of the
 * native executor the other modes keep at the host plane, which is exactly how
 * the shipped \`ptc\` preset differs from \`standard\`.
 *
 * @module @dsh-fusion-mode/host/presets
 */

import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import {
  FUSION_MODE_DESCRIPTION,
  FUSION_MODE_DISPLAY_NAME,
  FUSION_MODE_ID,
  FUSION_MODE_ORDER,
  FUSION_MODE_PACKAGE_NAME,
  FUSION_SIDEKICK_MODE_ID,
} from '@dsh-fusion-mode/contracts'

/** The model route one delegated Sidekick runs under. */
export interface SidekickRoute {
  /** Provider route key. */
  readonly provider?: string
  /** Exact model id. */
  readonly model?: string
  /** Reasoning effort the route advertises. */
  readonly reasoningEffort?: string
}

/** Preset-composition inputs resolved from the mode row's configuration. */
export interface FusionPresetInputs {
  /** Route handed to every delegated Sidekick. */
  readonly sidekickRoute: SidekickRoute
}

/** Model-facing persona prefix of the Lead preset. */
const LEAD_PERSONA = 'You are the Fusion Lead, a coding agent powered by the {{model}} model.'

/** Model-facing persona prefix of the Sidekick preset. */
const SIDEKICK_PERSONA = 'You are the Fusion Sidekick, a coding agent powered by the {{model}} model.'

/** Repository instruction budget shared with the shipped standard preset. */
const INSTRUCTION_BYTES = 65536

/**
 * Build the preset definitions of the Fusion Mode.
 * @param inputs - route and composition inputs resolved by the mode row.
 * @returns the Lead preset first, then the internal Sidekick preset.
 */
export function fusionPresetDefinitions(inputs: FusionPresetInputs): PresetDefinition[] {
  return [
    {
      id: FUSION_MODE_ID,
      name: FUSION_MODE_DISPLAY_NAME,
      description: FUSION_MODE_DESCRIPTION,
      order: FUSION_MODE_ORDER,
      plugins: presetPlugins('lead', LEAD_PERSONA, inputs.sidekickRoute),
    },
    {
      id: FUSION_SIDEKICK_MODE_ID,
      name: 'Fusion Sidekick',
      description: 'Internal execution role of the Fusion Mode. Created by a Lead handoff; never selected by the user.',
      order: FUSION_MODE_ORDER + 1,
      plugins: presetPlugins('sidekick', SIDEKICK_PERSONA, inputs.sidekickRoute),
    },
  ]
}

/**
 * Compose one role's plugin rows.
 * @param role - role the preset composes.
 * @param persona - model-name persona prefix.
 * @param sidekickRoute - route a Lead delegation hands to the child.
 * @returns the child plugin rows.
 */
function presetPlugins(role: 'lead' | 'sidekick', persona: string, sidekickRoute: SidekickRoute): PresetDefinition['plugins'] {
  return [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: persona } },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: INSTRUCTION_BYTES } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { applyPatch: false } },
    { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
    { id: 'role', name: `${FUSION_MODE_PACKAGE_NAME}/role`, config: { role } },
    {
      id: 'collab-tools',
      name: `${FUSION_MODE_PACKAGE_NAME}/collab-tools`,
      config: role === 'lead' ? { role, sidekickRoute } : { role },
    },
    { id: 'tool-executor-ptc', name: '@deepseek-ai/dsh-tool-executor-ptc' },
  ]
}
