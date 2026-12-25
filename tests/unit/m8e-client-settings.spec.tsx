// @vitest-environment jsdom

/**
 * M8-E client settings page and staged form (E-04).
 *
 * The settings page is the bundle's only editable surface: it renders the
 * native model catalog without inventing entries, stages edits until the user
 * saves, and shows the build facts the published bundle carries. These tests
 * render the real `SettingsForm` primitive over a deterministic native config
 * form, and drive the real page through its DOM, so the labels, the nested
 * document paths and the flat draft vocabulary are exercised together.
 *
 * @module tests/unit/m8e-client-settings
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'

import { en } from '../../packages/client/src/locales.ts'
import { FusionSettings, FusionSettingsForm, nestedPathOf, registerFusionSettings, type FusionSettingsState } from '../../packages/client/src/settings.tsx'

const t = ((key: keyof typeof en) => en[key]) as never

/** One deterministic native configuration form over an in-memory document. */
class FakeConfigForm {
  readonly mutate = vi.fn(async () => true)

  private readonly listeners = new Set<() => void>()

  private snapshot: {
    status: 'loading' | 'ready' | 'unavailable'
    value: unknown
    base: unknown
    user: unknown
    writable: boolean
    revision: number | undefined
  }

  constructor(initial?: Partial<{
    status: 'loading' | 'ready' | 'unavailable'
    value: unknown
    base: unknown
    user: unknown
    writable: boolean
    revision: number | undefined
  }>) {
    this.snapshot = {
      status: 'ready',
      value: undefined,
      base: undefined,
      user: undefined,
      writable: true,
      revision: 3,
      ...initial,
    }
  }

  getSnapshot = () => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  push(next: Partial<typeof this.snapshot>): void {
    this.snapshot = { ...this.snapshot, ...next }
    for (const listener of [...this.listeners]) listener()
  }

  listenerCount(): number { return this.listeners.size }
}

/** One staged settings state with every field present. */
function stateOf(overrides: Partial<FusionSettingsState> = {}): FusionSettingsState {
  const field = (text: string, overridden = false, invalid = false) => ({ text, overridden, invalid })
  return {
    available: true,
    writable: true,
    dirty: false,
    invalid: false,
    saving: false,
    failed: false,
    leadProvider: field('mock'),
    leadModel: field('mock-lead'),
    leadEffort: field('high'),
    sidekickProvider: field('mock'),
    sidekickModel: field('mock-sidekick'),
    sidekickEffort: field(''),
    autoOpenSidekick: field('true'),
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root

// React reads this test-only global, which lib.dom does not declare.
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

/** Render the page and settle the catalog microtask. */
async function renderPage(options: {
  readonly state?: FusionSettingsState
  readonly catalog?: () => Promise<never>
  readonly edit?: (field: string, text: string) => void
  readonly resetField?: (field: string) => void
  readonly save?: () => void
  readonly discard?: () => void
} = {}): Promise<void> {
  const state = options.state ?? stateOf()
  const props = {
    t,
    useFusionSettings: <T,>(selector: (value: FusionSettingsState) => T): T => selector(state),
    edit: options.edit ?? (() => undefined),
    resetField: options.resetField ?? (() => undefined),
    save: options.save ?? (() => undefined),
    discard: options.discard ?? (() => undefined),
    catalog: options.catalog ?? (async () => ({ groups: [] })),
  }
  await act(async () => {
    root.render(createElement(FusionSettings, props as never))
    await Promise.resolve()
  })
}

const CATALOG = {
  groups: [
    {
      id: 'mock',
      name: 'Mock Provider',
      models: [
        {
          id: 'mock-lead',
          name: 'Mock Lead',
          reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'low', name: 'Low' }], defaultEffort: 'high' },
        },
        { id: 'mock-other', name: 'Mock Other' },
      ],
    },
    { id: 'second', name: 'Second Provider', models: [{ id: 'second-model', name: 'Second Model' }] },
  ],
}

describe('M8-E settings page (E-04)', () => {
  it('renders the loading state, then the native catalog selects in presentation order', async () => {
    await renderPage({ catalog: async () => CATALOG })
    const page = container.querySelector('[data-fusion-settings]')
    expect(page).not.toBeNull()
    expect(page!.getAttribute('data-fusion-settings-status')).toBe('ready')
    expect(page!.getAttribute('data-fusion-settings-dirty')).toBe('false')
    const selects = [...container.querySelectorAll('select')]
    expect(selects.map(select => select.getAttribute('data-fusion-setting'))).toEqual([
      'leadProvider', 'leadModel', 'leadEffort',
      'sidekickProvider', 'sidekickModel', 'sidekickEffort',
    ])
    const leadProvider = selects[0] as HTMLSelectElement
    expect(leadProvider.value).toBe('mock')
    expect([...leadProvider.options].map(option => option.textContent)).toEqual(['Mock Provider', 'Second Provider'])
    const leadModel = selects[1] as HTMLSelectElement
    expect(leadModel.value).toBe('mock-lead')
    expect([...leadModel.options].map(option => option.textContent)).toEqual(['Mock Lead', 'Mock Other'])
    const leadEffort = selects[2] as HTMLSelectElement
    expect(leadEffort.value).toBe('high')
    expect([...leadEffort.options].map(option => option.textContent)).toEqual([en.defaultEffort, 'High', 'Low'])
    // The empty Sidekick effort renders the product default.
    expect((selects[5] as HTMLSelectElement).value).toBe('')
    expect(container.querySelector('[data-fusion-about-version]')!.textContent).toContain('development build')
    expect(container.querySelector('[data-fusion-about-dsh]')!.textContent).toContain('development build')
  })

  it('shows the loading and catalog-failure notices instead of inventing models', async () => {
    const box = Promise.withResolvers<{ groups: never[] }>()
    const pending = box.promise
    await renderPage({ catalog: () => pending })
    expect(container.textContent).toContain(en.settingsLoading)
    await act(async () => { box.resolve({ groups: [] }); await pending })
    expect(container.textContent).not.toContain(en.settingsLoading)

    act(() => { root.unmount() })
    root = createRoot(container)
    await renderPage({ catalog: async () => { throw new Error('catalog unavailable') } })
    expect(container.textContent).toContain(en.settingsCatalogFailed)
    expect(container.querySelectorAll('select')).toHaveLength(0)
  })

  it('stages provider, model and effort edits on the real draft vocabulary', async () => {
    const edited: [string, string][] = []
    await renderPage({ edit: (field, text) => { edited.push([field, text]) }, catalog: async () => CATALOG })
    const selects = [...container.querySelectorAll('select')] as HTMLSelectElement[]
    await act(async () => {
      selects[0]!.value = 'second'
      selects[0]!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    // A provider change stages the provider, the first model of the new group
    // and clears an effort that the new model does not advertise.
    expect(edited).toEqual([['leadProvider', 'second'], ['leadModel', 'second-model'], ['leadEffort', '']])

    edited.length = 0
    const selectOf = (setting: string): HTMLSelectElement =>
      [...container.querySelectorAll('select')].find(select => select.getAttribute('data-fusion-setting') === setting) as HTMLSelectElement
    await act(async () => {
      selectOf('leadModel').value = 'mock-other'
      selectOf('leadModel').dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(edited).toEqual([['leadModel', 'mock-other'], ['leadEffort', '']])

    edited.length = 0
    await act(async () => {
      selectOf('leadModel').value = 'mock-lead'
      selectOf('leadModel').dispatchEvent(new Event('change', { bubbles: true }))
    })
    // The new model still advertises the staged effort, so it is kept.
    expect(edited).toEqual([['leadModel', 'mock-lead']])

    edited.length = 0
    await act(async () => {
      selectOf('leadEffort').value = 'low'
      selectOf('leadEffort').dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(edited).toEqual([['leadEffort', 'low']])
  })

  it('clears the model when the chosen provider has no models and keeps a compatible effort', async () => {
    const edited: [string, string][] = []
    const catalog = {
      groups: [
        { id: 'empty', name: 'Empty Provider', models: [] },
        ...CATALOG.groups,
      ],
    }
    await renderPage({ edit: (field, text) => { edited.push([field, text]) }, catalog: async () => catalog })
    const provider = [...container.querySelectorAll('select')].find(select => select.getAttribute('data-fusion-setting') === 'leadProvider') as HTMLSelectElement
    await act(async () => {
      provider.value = 'empty'
      provider.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(edited).toEqual([['leadProvider', 'empty'], ['leadModel', ''], ['leadEffort', '']])

    edited.length = 0
    await act(async () => {
      provider.value = 'mock'
      provider.dispatchEvent(new Event('change', { bubbles: true }))
    })
    // The first model of the provider advertises the staged effort.
    expect(edited).toEqual([['leadProvider', 'mock'], ['leadModel', 'mock-lead'], ['leadEffort', 'high']])
  })

  it('stages the provider when the first model of an unconfigured deployment is chosen', async () => {
    const edited: [string, string][] = []
    await renderPage({
      state: stateOf({
        leadProvider: { text: '', overridden: false, invalid: false },
        leadModel: { text: '', overridden: false, invalid: false },
      }),
      edit: (field, text) => { edited.push([field, text]) },
      catalog: async () => CATALOG,
    })
    const leadModel = [...container.querySelectorAll('select')].find(select => select.getAttribute('data-fusion-setting') === 'leadModel') as HTMLSelectElement
    // The empty provider still offers the first catalog group's empty choice.
    expect([...leadModel.options].map(option => option.value)).toEqual(['', 'mock-lead', 'mock-other'])
    await act(async () => {
      leadModel.value = 'mock-other'
      leadModel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(edited).toEqual([['leadProvider', 'mock'], ['leadModel', 'mock-other'], ['leadEffort', '']])
  })

  it('marks a stale provider, model or effort as unavailable instead of selecting it', async () => {
    await renderPage({
      state: stateOf({
        leadProvider: { text: 'gone', overridden: true, invalid: false },
        leadModel: { text: 'gone-model', overridden: true, invalid: false },
        leadEffort: { text: 'ultra', overridden: true, invalid: false },
      }),
      catalog: async () => CATALOG,
    })
    const selects = [...container.querySelectorAll('select')] as HTMLSelectElement[]
    for (const select of selects.slice(0, 3)) {
      const missing = [...select.options].find(option => option.disabled)
      expect(missing?.textContent).toBe(en.settingsUnavailableModel)
    }
    const resets = [...container.querySelectorAll('button')].filter(button => button.textContent === en.settingsResetField)
    expect(resets).toHaveLength(3)
    const reset = vi.fn()
    act(() => { root.unmount() })
    root = createRoot(container)
    await renderPage({
      state: stateOf({ leadProvider: { text: 'gone', overridden: true, invalid: false } }),
      resetField: reset,
      catalog: async () => CATALOG,
    })
    const resetButton = [...container.querySelectorAll('button')].find(button => button.textContent === en.settingsResetField)!
    await act(async () => { resetButton.click() })
    expect(reset).toHaveBeenCalledWith('leadProvider')
  })

  it('renders the interface switch, the invalid notice and the read-only/disabled state', async () => {
    const edit = vi.fn()
    await renderPage({ edit, catalog: async () => CATALOG })
    const toggle = container.querySelector('[role="switch"]') as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(toggle.disabled).toBe(false)
    expect(container.querySelector('[data-fusion-setting="autoOpenSidekick"]')!.getAttribute('data-fusion-setting-value')).toBe('true')
    await act(async () => { toggle.click() })
    expect(edit).toHaveBeenCalledWith('autoOpenSidekick', 'false')

    act(() => { root.unmount() })
    root = createRoot(container)
    await renderPage({
      state: stateOf({ writable: false, autoOpenSidekick: { text: '', overridden: false, invalid: true } }),
      catalog: async () => CATALOG,
    })
    const page = container.querySelector('[data-fusion-settings]')!
    expect(page.getAttribute('data-fusion-settings-status')).toBe('read-only')
    expect([...container.querySelectorAll('select')].every(select => select.disabled)).toBe(true)
    expect((container.querySelector('[role="switch"]') as HTMLButtonElement).disabled).toBe(true)
    expect(container.textContent).toContain(en.settingsInvalid)
    expect(container.textContent).toContain(en.settingsReadOnly)
  })

  it('renders the unavailable namespace as the native form notice and nothing else', async () => {
    await renderPage({ state: stateOf({ available: false }) })
    expect(container.querySelector('[data-fusion-settings]')).toBeNull()
    expect(container.textContent).toContain(en.settingsUnavailable)
  })

  it('ignores a catalog answer that lands after the page was unmounted', async () => {
    const resolved = Promise.withResolvers<{ groups: never[] }>()
    const rejected = Promise.withResolvers<{ groups: never[] }>()
    await renderPage({ catalog: () => resolved.promise })
    act(() => { root.unmount() })
    resolved.resolve({ groups: [] })
    await act(async () => { await resolved.promise })
    root = createRoot(container)
    await renderPage({ catalog: () => rejected.promise })
    act(() => { root.unmount() })
    rejected.reject(new Error('late'))
    await act(async () => { await rejected.promise.catch(() => undefined) })
    expect(container.querySelector('[data-fusion-settings]')).toBeNull()
    root = createRoot(container)
  })

  it('renders the auto-open switch as unchecked when the staged value is false', async () => {
    const edit = vi.fn()
    await renderPage({ state: stateOf({ autoOpenSidekick: { text: 'false', overridden: false, invalid: false } }), edit })
    const toggle = container.querySelector('[role="switch"]') as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(container.querySelector('[data-fusion-setting="autoOpenSidekick"]')!.getAttribute('data-fusion-setting-value')).toBe('false')
    await act(async () => { toggle.click() })
    expect(edit).toHaveBeenCalledWith('autoOpenSidekick', 'true')
  })

  it('resets the model and effort fields through their controls', async () => {
    const reset = vi.fn()
    await renderPage({
      state: stateOf({
        leadModel: { text: 'mock-lead', overridden: true, invalid: false },
        leadEffort: { text: 'high', overridden: true, invalid: false },
      }),
      resetField: reset,
      catalog: async () => CATALOG,
    })
    const buttons = [...container.querySelectorAll('button')].filter(button => button.textContent === en.settingsResetField)
    await act(async () => {
      for (const button of buttons) button.click()
    })
    expect(reset).toHaveBeenCalledWith('leadModel')
    expect(reset).toHaveBeenCalledWith('leadEffort')
  })

  it('saves and discards through the injected native form actions', async () => {
    const save = vi.fn()
    const discard = vi.fn()
    await renderPage({ state: stateOf({ dirty: true }), save, discard, catalog: async () => CATALOG })
    const saveButton = [...container.querySelectorAll('button')].find(button => button.textContent === en.settingsSave) as HTMLButtonElement
    expect(saveButton.disabled).toBe(false)
    await act(async () => { saveButton.click() })
    expect(save).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
    expect(discard).toHaveBeenCalledTimes(1)
    root = createRoot(container)
  })
})

describe('M8-E settings registration (E-04)', () => {
  it('registers the native page, its catalog and the form disposal only inside the settings domain', async () => {
  expect.hasAssertions()
    const configForm = new FakeConfigForm({ value: { ui: { autoOpenSidekick: true } } })
    const effects: (() => void)[] = []
    const injections: { name: string; callback: () => unknown }[] = []
    const registrations: { def: Record<string, unknown> }[] = []
    let dependencies: readonly string[] = []
    const modelCatalog = vi.fn(async () => ({ ok: true, value: { groups: CATALOG.groups } }))
    const scope = {
      configForms: { get: vi.fn(() => configForm) },
      effect: (callback: () => () => void) => { effects.push(callback()); return () => undefined },
      slots: {
        inject: (name: string, callback: () => unknown) => { injections.push({ name, callback }); return () => undefined },
        register: (def: Record<string, unknown>) => { registrations.push({ def }); return () => undefined },
      },
      remote: { models: { catalog: modelCatalog } },
    }
    registerFusionSettings({
      inject: (deps: readonly string[], callback: (scope: typeof scope) => void) => {
        dependencies = deps
        callback(scope)
        return () => undefined
      },
    } as never)
    expect(dependencies).toEqual(['configForms'])
    expect(scope.configForms.get).toHaveBeenCalledWith('dsh-fusion-preset-service')
    const pageInjection = injections.find(injection => injection.name === 'plugins.bundle.config')
    expect(pageInjection).toBeDefined()
    pageInjection!.callback()
    const def = registrations.find(entry => entry.def.name === 'plugins.bundle.config')!.def
    expect(def.key).toBe('dsh-fusion-preset')
    expect(def.locale).toBe('fusion')
    const face = (def.inject as () => {
      hooks: { fusionSettings: { getSnapshot(): FusionSettingsState } }
      catalog: () => Promise<{ groups: unknown[] }>
    })()
    expect(face.hooks.fusionSettings.getSnapshot().autoOpenSidekick.text).toBe('true')
    await expect(face.catalog()).resolves.toEqual({ groups: CATALOG.groups })
    modelCatalog.mockResolvedValueOnce({ ok: false, error: { code: 'catalog/failed', message: 'unavailable' } } as never)
    await expect(face.catalog()).rejects.toThrow(/catalog\/failed: unavailable/u)
    // The registering fiber owns the form: its disposer detaches the subscription.
    expect(configForm.listenerCount()).toBe(1)
    for (const dispose of effects.splice(0)) dispose()
    expect(configForm.listenerCount()).toBe(0)
  })
})

describe('M8-E settings nested path mapping (E-04)', () => {
  it('maps a known field and passes an emptied path through unchanged', () => {
    expect.hasAssertions()
    expect(nestedPathOf(['leadProvider'])).toEqual(['defaults', 'lead', 'provider'])
    expect(nestedPathOf(['sidekickEffort'])).toEqual(['defaults', 'sidekick', 'reasoningEffort'])
    // The shared form model only stages declared fields; the defensive arm keeps
    // an unrecognized path as the document path it was given.
    const empty: readonly string[] = []
    expect(nestedPathOf(empty)).toBe(empty)
  })
})

describe('M8-E settings staged form model (E-04)', () => {
  it('flattens the nested document, writes nested paths and fences the save revision', async () => {
  expect.hasAssertions()
    const scope = new FakeConfigForm({
      value: {
        defaults: {
          lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' },
          sidekick: { provider: 'other', model: 'other-model' },
        },
        ui: { autoOpenSidekick: false },
      },
      base: { defaults: { lead: { provider: 'base' } } },
      user: { defaults: { lead: { model: 'override' } } },
    })
    const form = new FusionSettingsForm(scope as unknown as ConfigForm<unknown>)
    try {
      let state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state).toMatchObject({
        available: true,
        writable: true,
        dirty: false,
        leadProvider: { text: 'mock', overridden: false },
        leadModel: { text: 'mock-lead', overridden: true },
        leadEffort: { text: 'high', overridden: false },
        sidekickProvider: { text: 'other' },
        sidekickModel: { text: 'other-model' },
        sidekickEffort: { text: '' },
        autoOpenSidekick: { text: 'false', overridden: false },
      })
      const actions = form.inject()
      actions.edit('leadProvider', 'changed')
      state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.leadProvider).toMatchObject({ text: 'changed', overridden: true })
      expect(state.dirty).toBe(true)
      actions.resetField('leadModel')
      state = form.inject().hooks.fusionSettings.getSnapshot()
      // A reset re-inherits the composition layer, which carries no model here.
      expect(state.leadModel.text).toBe('')
      expect(state.leadModel.overridden).toBe(false)
      actions.save()
      await vi.waitFor(() => { expect(scope.mutate).toHaveBeenCalledTimes(1) })
      expect(scope.mutate).toHaveBeenCalledWith([
        { op: 'set', path: ['defaults', 'lead', 'provider'], value: 'changed' },
        { op: 'unset', path: ['defaults', 'lead', 'model'] },
      ], 3)
      // The edit cleared the whole saved draft set, so the form is clean again.
      await vi.waitFor(() => {
        expect(form.inject().hooks.fusionSettings.getSnapshot().dirty).toBe(false)
      })
    } finally {
      form.dispose()
    }
    expect(scope.listenerCount()).toBe(0)
  })

  it('reads the switch conversion and a document that carries no user layer', () => {
    const scope = new FakeConfigForm({ value: undefined, base: undefined })
    const form = new FusionSettingsForm(scope as unknown as ConfigForm<unknown>)
    try {
      const actions = form.inject()
      let state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.autoOpenSidekick.text).toBe('true')
      expect(state.leadProvider.text).toBe('')
      actions.edit('autoOpenSidekick', 'false')
      state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.autoOpenSidekick).toMatchObject({ text: 'false', overridden: true, invalid: false })
      actions.edit('autoOpenSidekick', 'true')
      state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.autoOpenSidekick).toMatchObject({ text: 'true', overridden: true, invalid: false })
      actions.edit('autoOpenSidekick', 'false')
      actions.edit('autoOpenSidekick', 'not-a-switch')
      state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.autoOpenSidekick.invalid).toBe(true)
      expect(state.invalid).toBe(true)
      actions.discard()
      state = form.inject().hooks.fusionSettings.getSnapshot()
      expect(state.dirty).toBe(false)
      expect(state.autoOpenSidekick.text).toBe('true')
    } finally {
      form.dispose()
    }
  })

  it('keeps a refused save visible and treats a non-object layer as absent', async () => {
    const scope = new FakeConfigForm({ value: ['not-a-document'], base: 'text' })
    scope.mutate.mockResolvedValue(false)
    const form = new FusionSettingsForm(scope as unknown as ConfigForm<unknown>)
    try {
      const actions = form.inject()
      actions.edit('leadModel', 'next-model')
      actions.save()
      await vi.waitFor(() => {
        expect(form.inject().hooks.fusionSettings.getSnapshot().failed).toBe(true)
      })
      expect(form.inject().hooks.fusionSettings.getSnapshot().dirty).toBe(true)
    } finally {
      form.dispose()
    }
  })
})
