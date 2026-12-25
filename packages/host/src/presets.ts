/**
 * The Fusion Mode preset compositions.
 *
 * A DSH mode IS an agent preset: the registry mounts one plugin tree per preset
 * revision and every Session records the preset id it runs under. The Fusion
 * Mode therefore composes its Lead role here, and reserves a second preset for
 * the Sidekick child Agent that \`dsh-subagent\` mounts with
 * \`agentPreset: 'fusion-sidekick'\`.
 *
 * PTC is a presentation of the tool registry, not a separate framework: both
 * presets mount \`@deepseek-ai/dsh-tool-registry-ptc\` instead of the native
 * registry the other modes keep at the host plane, which is exactly how the
 * shipped \`ptc\` preset differs from \`standard\`. Model routing is owned by the
 * host service configuration, not by a preset: a PresetDefinition has no route
 * field, and a single routing authority keeps the two roles' declared routes
 * from drifting apart.
 *
 * @module @dsh-fusion-preset/host/presets
 */

import type { PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import {
  FUSION_MODE_DESCRIPTION,
  FUSION_MODE_DISPLAY_NAME,
  FUSION_MODE_ID,
  FUSION_MODE_ORDER,
  FUSION_MODE_PACKAGE_NAME,
  FUSION_SIDEKICK_MODE_ID,
} from '@dsh-fusion-preset/contracts'

/** Model-facing persona prefix of the Lead preset. */
const LEAD_PERSONA = 'You are the Fusion Lead, a coding agent powered by the {{model}} model.'

/** Model-facing persona prefix of the Sidekick preset. */
const SIDEKICK_PERSONA = 'You are the Fusion Sidekick, a coding agent powered by the {{model}} model.'

/** Repository instruction budget shared with the shipped standard preset. */
const INSTRUCTION_BYTES = 65536

/**
 * Build the preset definitions of the Fusion Mode.
 * @returns the Lead preset first, then the internal Sidekick preset.
 */
export function fusionPresetDefinitions(): PresetDefinition[] {
  return [
    {
      id: FUSION_MODE_ID,
      name: FUSION_MODE_DISPLAY_NAME,
      description: FUSION_MODE_DESCRIPTION,
      order: FUSION_MODE_ORDER,
      plugins: presetPlugins('lead', LEAD_PERSONA),
    },
    {
      id: FUSION_SIDEKICK_MODE_ID,
      name: 'Fusion Sidekick',
      description: 'Internal execution role of the Fusion Mode. Created by a Lead handoff; never selected by the user.',
      order: FUSION_MODE_ORDER + 1,
      plugins: presetPlugins('sidekick', SIDEKICK_PERSONA),
    },
  ]
}

/**
 * Compose one role's plugin rows.
 * @param role - role the preset composes.
 * @param persona - model-name persona prefix.
 * @returns the child plugin rows.
 */
function presetPlugins(role: 'lead' | 'sidekick', persona: string): PresetDefinition['plugins'] {
  return [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: persona } },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: INSTRUCTION_BYTES } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { applyPatch: false } },
    { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
    { id: 'role', name: `${FUSION_MODE_PACKAGE_NAME}/role`, config: { role } },
    { id: 'collab-tools', name: `${FUSION_MODE_PACKAGE_NAME}/collab-tools`, config: { role } },
    { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' },
  ]
}
