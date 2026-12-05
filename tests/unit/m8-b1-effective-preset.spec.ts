/**
 * M8-B1-B effective native preset resolution (E1).
 *
 * DSH reconstructs the applied Agent preset from the durable
 * `agent-preset/selected` selection, never from the creation header alone. A
 * Fusion role must be recognized the same way, or a Fusion preset chosen in the
 * Hero of a deployment whose default preset is not Fusion would run without
 * ever binding its collaboration domain.
 *
 * @module tests/unit/m8-b1-effective-preset
 */

import { describe, expect, it } from 'vitest'
import { effectiveAgentPreset, type PresetBearingSession } from '../../packages/host/src/effective-preset.ts'

/** Build one structural Session log for the resolver. */
function sessionOf(headerPreset: string | null | undefined, events: readonly { type: string; data: unknown }[] = []): PresetBearingSession {
  return {
    header: headerPreset === undefined ? {} : { agentPreset: headerPreset },
    ownEvents: () => events,
  }
}

describe('M8-B1-B effective preset resolution', () => {
  it('uses the creation header while no selection was applied', () => {
    expect(effectiveAgentPreset(sessionOf('standard'))).toBe('standard')
    expect(effectiveAgentPreset(sessionOf(null))).toBeUndefined()
    expect(effectiveAgentPreset(sessionOf(undefined))).toBeUndefined()
  })

  it('lets the applied native selection win over the creation header', () => {
    const session = sessionOf('standard', [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'agent-preset/selected', data: { agentPreset: 'fusion' } },
    ])
    expect(effectiveAgentPreset(session)).toBe('fusion')
  })

  it('keeps the last durable selection', () => {
    const session = sessionOf('standard', [
      { type: 'agent-preset/selected', data: { agentPreset: 'fusion' } },
      { type: 'agent-preset/selected', data: { agentPreset: 'minimal' } },
    ])
    expect(effectiveAgentPreset(session)).toBe('minimal')
  })

  it('ignores unrelated events and malformed selection payloads', () => {
    const session = sessionOf('fusion', [
      { type: 'user/message', data: { agentPreset: 'minimal' } },
      { type: 'agent-preset/selected', data: null },
      { type: 'agent-preset/selected', data: { agentPreset: 7 } },
      { type: 'agent-preset/selected', data: { agentPreset: undefined } },
    ])
    expect(effectiveAgentPreset(session)).toBe('fusion')
  })
})
