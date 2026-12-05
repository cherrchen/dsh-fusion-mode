/**
 * M8-B1-A Sidekick-only model menu command mapping (E1).
 *
 * ADR-0037 retired the client-side Lead route writer: only Sidekick entries may
 * resolve to `/fusion route` commands, while reset names the Sidekick explicitly.
 * This test pins that B1-A compatibility boundary without removing the parser's
 * malformed-input protections.
 *
 * @module tests/unit/m7-model-menu
 */

import { describe, expect, it } from 'vitest'
import { effortMenuItemId, modelMenuCommandOf, modelMenuItemId } from '../../packages/client/src/menu.ts'

const ROUTING = {
  lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'medium' },
  sidekick: { provider: 'mock', model: 'mock-sidekick' },
}

describe('M8-B1-A model menu command mapping (E1)', () => {
  it('maps a Sidekick model entry to a route command and ignores retired Lead entries', () => {
    expect(modelMenuCommandOf(modelMenuItemId('sidekick', 'mock', 'mock-sidekick'), ROUTING)).toEqual({
      kind: 'command', line: '/fusion route sidekick mock mock-sidekick',
    })
    expect(modelMenuCommandOf(modelMenuItemId('lead', 'mock', 'mock-sidekick'), ROUTING).kind).toBe('ignore')
  })

  it('maps an effort entry to the chosen effort of the configured model', () => {
    expect(modelMenuCommandOf(effortMenuItemId('lead', 'high'), ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf(effortMenuItemId('sidekick', 'low'), ROUTING)).toEqual({
      kind: 'command',
      line: '/fusion route sidekick mock mock-sidekick low',
    })
  })

  it('maps the explicit default Sidekick effort entry to the model default marker', () => {
    expect(modelMenuCommandOf(effortMenuItemId('sidekick', ''), ROUTING)).toEqual({
      kind: 'command',
      line: '/fusion route sidekick mock mock-sidekick -',
    })
  })

  it('round-trips provider and model ids that need encoding', () => {
    const command = modelMenuCommandOf(modelMenuItemId('sidekick', 'openai/compatible', 'model|x'),
      { lead: null, sidekick: { provider: 'openai/compatible', model: 'model|x' } })
    expect(command).toEqual({ kind: 'command', line: '/fusion route sidekick openai/compatible model|x' })
  })

  it('maps reset and refuses an effort without a configured model', () => {
    expect(modelMenuCommandOf('reset', ROUTING)).toEqual({ kind: 'command', line: '/fusion route-reset sidekick' })
    expect(modelMenuCommandOf(effortMenuItemId('sidekick', 'high'), { lead: null, sidekick: null })).toEqual({
      kind: 'refused',
      reason: 'no-model',
    })
  })

  it('ignores malformed or unknown entries', () => {
    expect(modelMenuCommandOf('model|lead|only-provider', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('model|nobody|mock|mock-lead', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('model|sidekick|only-provider', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('unknown|lead|a|b|c', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('unknown|sidekick|a|b|c', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('', ROUTING).kind).toBe('ignore')
  })
})
