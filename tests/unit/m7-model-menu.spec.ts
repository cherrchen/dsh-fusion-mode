/**
 * M7-IRF session-only model menu command mapping (E1).
 *
 * The frozen two-layer menu separates the role's model from its effort, so the
 * entry ids and their command mapping are a small contract of their own. A menu
 * that renders the right lists but resolves a different command (for example a
 * model default instead of the chosen effort) is a product defect the browser E3
 * catches, and this test pins the mapping it proved.
 *
 * @module tests/unit/m7-model-menu
 */

import { describe, expect, it } from 'vitest'
import { effortMenuItemId, modelMenuCommandOf, modelMenuItemId } from '../../packages/client/src/menu.ts'

const ROUTING = {
  lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'medium' },
  sidekick: { provider: 'mock', model: 'mock-sidekick' },
}

describe('M7-IRF model menu command mapping (E1)', () => {
  it('maps a role model entry to a route command that keeps effort handling to the Host', () => {
    const command = modelMenuCommandOf(modelMenuItemId('lead', 'mock', 'mock-sidekick'), ROUTING)
    expect(command).toEqual({ kind: 'command', line: '/fusion route lead mock mock-sidekick' })
  })

  it('maps an effort entry to the chosen effort of the configured model', () => {
    expect(modelMenuCommandOf(effortMenuItemId('lead', 'high'), ROUTING)).toEqual({
      kind: 'command',
      line: '/fusion route lead mock mock-lead high',
    })
    expect(modelMenuCommandOf(effortMenuItemId('sidekick', 'low'), ROUTING)).toEqual({
      kind: 'command',
      line: '/fusion route sidekick mock mock-sidekick low',
    })
  })

  it('maps the explicit default effort entry to the model default marker', () => {
    expect(modelMenuCommandOf(effortMenuItemId('lead', ''), ROUTING)).toEqual({
      kind: 'command',
      line: '/fusion route lead mock mock-lead -',
    })
  })

  it('round-trips provider and model ids that need encoding', () => {
    const command = modelMenuCommandOf(modelMenuItemId('sidekick', 'openai/compatible', 'model|x'),
      { lead: null, sidekick: { provider: 'openai/compatible', model: 'model|x' } })
    expect(command).toEqual({ kind: 'command', line: '/fusion route sidekick openai/compatible model|x' })
  })

  it('maps reset and refuses an effort without a configured model', () => {
    expect(modelMenuCommandOf('reset', ROUTING)).toEqual({ kind: 'command', line: '/fusion route-reset' })
    expect(modelMenuCommandOf(effortMenuItemId('lead', 'high'), { lead: null, sidekick: null })).toEqual({
      kind: 'refused',
      reason: 'no-model',
    })
  })

  it('ignores malformed or unknown entries', () => {
    expect(modelMenuCommandOf('model|lead|only-provider', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('model|nobody|mock|mock-lead', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('unknown|lead|a|b|c', ROUTING).kind).toBe('ignore')
    expect(modelMenuCommandOf('', ROUTING).kind).toBe('ignore')
  })
})
