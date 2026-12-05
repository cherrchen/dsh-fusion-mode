/**
 * M8-B1-C Sidekick row command mapping (E1).
 *
 * These helpers are the only place the client turns a native catalog choice
 * into a trusted command. They must never produce a Lead command: the native
 * Model Selector owns the Lead, and the Fusion rows own the Sidekick.
 *
 * @module tests/unit/m8-b1-sidekick-menu
 */

import { describe, expect, it } from 'vitest'
import {
  sidekickEffortCommand, sidekickModelCommand, sidekickResetCommand,
} from '../../packages/client/src/menu.ts'

describe('M8-B1-C Sidekick row command mapping', () => {
  it('maps a model choice to the Sidekick route command only', () => {
    expect(sidekickModelCommand('mock', 'mock-a')).toBe('/fusion route sidekick mock mock-a')
    expect(sidekickModelCommand('openai/compatible', 'model|x')).toBe('/fusion route sidekick openai/compatible model|x')
  })

  it('maps an effort choice to the configured model with an explicit effort', () => {
    expect(sidekickEffortCommand({ provider: 'mock', model: 'mock-a' }, 'low'))
      .toBe('/fusion route sidekick mock mock-a low')
  })

  it('maps the model-default effort to the explicit default marker', () => {
    expect(sidekickEffortCommand({ provider: 'mock', model: 'mock-a' }, undefined))
      .toBe('/fusion route sidekick mock mock-a -')
  })

  it('names the Sidekick explicitly in the reset command', () => {
    expect(sidekickResetCommand()).toBe('/fusion route-reset sidekick')
  })
})