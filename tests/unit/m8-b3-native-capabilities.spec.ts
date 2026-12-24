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
  nativeSubagentDenial,
  restrictNativeSubagentTools,
} from '../../packages/host/src/native-capabilities.ts'

describe('M8-B3 native subagent capability restriction (E1)', () => {
  it('names the native rc.4 delegation and control tools once', () => {
    expect(new Set(NATIVE_SUBAGENT_TOOLS).size).toBe(NATIVE_SUBAGENT_TOOLS.length)
    expect(NATIVE_SUBAGENT_TOOLS).toEqual(
      expect.arrayContaining(['subagent', 'subagent_fork', 'workflow', 'send_message', 'list_agents', 'interrupt_agent', 'wait_agent', 'list_subagent_models']),
    )
  })

  it('recognizes exactly the two Fusion role presets', () => {
    expect(isFusionRolePreset('fusion')).toBe(true)
    expect(isFusionRolePreset('fusion-sidekick')).toBe(true)
    expect(isFusionRolePreset('standard')).toBe(false)
    expect(isFusionRolePreset(undefined)).toBe(false)
  })

  it('supplies the complete deny list and returns the registry disposer', () => {
    const restrictions: { allow?: readonly string[]; deny?: readonly string[] }[] = []
    let disposed = 0
    const ctx = {
      tools: {
        restrict: (filter: { allow?: readonly string[]; deny?: readonly string[] }) => {
          restrictions.push(filter)
          return () => { disposed += 1 }
        },
      },
    } as never
    const dispose = restrictNativeSubagentTools(ctx)
    // The deny is by name and unconditional: names no deployment registers —
    // including ones mounted after the restriction — are refused the same way.
    expect(restrictions).toEqual([{ deny: [...NATIVE_SUBAGENT_TOOLS] }])
    dispose()
    expect(disposed).toBe(1)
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
