/**
 * M7-IRF settings catalog selection (E1).
 *
 * The native settings page derives one role's selectable models from the staged
 * provider text. An unconfigured deployment stages an empty provider, so the
 * model list must still come from the catalog instead of rendering an empty
 * select the user cannot use without re-selecting an already visible provider.
 *
 * @module tests/unit/m7-settings-catalog
 */

import { describe, expect, it } from 'vitest'
import { catalogSelectionOf, type FusionModelCatalogLike } from '../../packages/client/src/catalog.ts'

const CATALOG: FusionModelCatalogLike = {
  groups: [
    {
      id: 'mock',
      name: 'Mock',
      models: [
        { id: 'mock-lead', name: 'Mock Lead', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' } },
        { id: 'mock-sidekick', name: 'Mock Sidekick' },
      ],
    },
    { id: 'other', name: 'Other', models: [{ id: 'other-model', name: 'Other Model' }] },
  ],
}

describe('M7-IRF settings catalog selection (E1)', () => {
  it('offers the first provider models when the deployment staged no provider', () => {
    const selection = catalogSelectionOf(CATALOG, '', '')
    expect(selection.group?.id).toBe('mock')
    expect(selection.models.map(model => model.id)).toEqual(['mock-lead', 'mock-sidekick'])
    expect(selection.model).toBeUndefined()
    expect(selection.efforts).toEqual([])
  })

  it('resolves the staged provider and model with its efforts', () => {
    const selection = catalogSelectionOf(CATALOG, 'mock', 'mock-lead')
    expect(selection.group?.id).toBe('mock')
    expect(selection.model?.id).toBe('mock-lead')
    expect(selection.efforts.map(effort => effort.id)).toEqual(['low', 'high'])
  })

  it('offers no models for a provider the catalog no longer lists', () => {
    const selection = catalogSelectionOf(CATALOG, 'removed-provider', 'removed-model')
    expect(selection.group).toBeUndefined()
    expect(selection.models).toEqual([])
    expect(selection.model).toBeUndefined()
  })
})
