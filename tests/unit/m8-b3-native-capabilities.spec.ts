/**
 * DEC-B3-19 role-scoped native subagent restriction (E1).
 *
 * Layer 1 is the model capability surface: the native delegation tools are
 * removed from a Fusion Agent's tool scope, and the PTC SDK rendered from those
 * scoped definitions no longer declares them. Layer 2 is the Host execution
 * authority, which refuses an attempted call independently.
 *
 * @module tests/unit/m8-b3-native-capabilities
 */

import { describe, expect, it } from 'vitest'
import {
  isFusionRolePreset,
  NATIVE_SUBAGENT_TOOLS,
  nativeSubagentDenyList,
  nativeSubagentDenial,
} from '../../packages/host/src/native-capabilities.ts'

describe('M8-B3 native subagent capability restriction (E1)', () => {
  it('names the native rc.5 delegation and control tools once', () => {
    expect(new Set(NATIVE_SUBAGENT_TOOLS).size).toBe(NATIVE_SUBAGENT_TOOLS.length)
    expect(NATIVE_SUBAGENT_TOOLS).toEqual(
      expect.arrayContaining(['subagent', 'subagent_fork', 'workflow', 'send_message', 'list_agents', 'interrupt_agent', 'wait_agent']),
    )
  })

  it('recognizes exactly the two Fusion role presets', () => {
    expect(isFusionRolePreset('fusion')).toBe(true)
    expect(isFusionRolePreset('fusion-sidekick')).toBe(true)
    expect(isFusionRolePreset('standard')).toBe(false)
    expect(isFusionRolePreset(undefined)).toBe(false)
  })

  it('restricts only the delegation tools the deployment actually registers', () => {
    expect(nativeSubagentDenyList(['bash', 'subagent', 'send_message', 'run_code'])).toEqual(['subagent', 'send_message'])
    expect(nativeSubagentDenyList(['bash', 'edit'])).toEqual([])
  })

  it('denies a native delegation attempt only for a Fusion role', () => {
    for (const tool of NATIVE_SUBAGENT_TOOLS) {
      expect(nativeSubagentDenial('fusion', tool)).toMatch(/native subagent delegation is not available/u)
      expect(nativeSubagentDenial('fusion-sidekick', tool)).toMatch(/native subagent delegation is not available/u)
      expect(nativeSubagentDenial('standard', tool)).toBeUndefined()
    }
    expect(nativeSubagentDenial('fusion', 'run_code')).toBeUndefined()
    expect(nativeSubagentDenial('fusion', 'bash')).toBeUndefined()
    expect(nativeSubagentDenial('fusion', undefined)).toBeUndefined()
    expect(nativeSubagentDenial(undefined, 'subagent')).toBeUndefined()
  })
})
