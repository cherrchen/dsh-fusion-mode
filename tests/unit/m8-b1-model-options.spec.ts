// @vitest-environment jsdom

/**
 * M8-B1-C native Model Selector composition (E1).
 *
 * The rows and their second-level menu are rendered from the validated Fusion
 * projection and the native Host catalog, and every choice becomes a trusted
 * Sidekick command. These tests pin the composition contract: no Lead command,
 * no optimistic value, no command without a proven Lead Session, and no
 * failure swallowed by the overlay.
 *
 * @module tests/unit/m8-b1-model-options
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  configuredSidekickRouteOf, selectedEffortId, selectedModelId, SidekickMenuHost, SidekickOptions,
  sidekickEffortEntries, sidekickEffortLabel, sidekickMenuStore, sidekickModelChoiceOf,
  sidekickModelEntries, sidekickModelLabel,
} from '../../packages/client/src/model-options.tsx'
import { en } from '../../packages/client/src/locales.ts'
import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'

const h = vi.hoisted(() => ({
  lead: { value: null as unknown },
  readiness: { value: { canWrite: true } as { canWrite: boolean } },
}))

vi.mock('../../packages/client/src/projection.ts', () => ({ useFusionLead: () => h.lead.value }))
vi.mock('../../packages/client/src/connection.ts', () => ({ useFusionReadiness: () => h.readiness.value }))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  MenuItemButton: (props: {
    children?: unknown
    disabled?: boolean
    disabledReason?: string
    onSelect: () => void
  }) => createElement('button', {
    type: 'button',
    role: 'menuitem',
    disabled: props.disabled === true,
    'data-disabled-reason': props.disabledReason ?? '',
    onClick: props.disabled === true ? undefined : props.onSelect,
  }, props.children as never),
  Menu: (props: {
    open: boolean
    items?: readonly { id: string; label?: unknown; text?: string; disabled?: boolean }[]
    selectedId?: string
    anchorRef?: unknown
    onSelect?: (id: string) => void
    onClose?: () => void
  }) => props.open
    ? createElement('div', {
      'data-menu': '',
      'data-selected': props.selectedId ?? '',
      'data-anchor': props.anchorRef === undefined ? 'none' : 'set',
      'data-items': JSON.stringify((props.items ?? []).map(item => item.id)),
    },
    ...(props.items ?? []).map(item => createElement('button', {
      key: item.id,
      'data-item': item.id,
      disabled: item.disabled === true,
      onClick: () => { if (item.disabled !== true) props.onSelect?.(item.id) },
    }, (item.label ?? (item as { text?: string }).text) as never)),
    createElement('button', { key: 'foreign', 'data-item': 'foreign', onClick: () => { props.onSelect?.('foreign') } }, 'foreign'),
    createElement('button', { key: 'close', 'data-item': 'close', onClick: () => { props.onClose?.() } }, 'close'))
    : null,
  IconChevronRightOutlineRegular: () => createElement('span', { 'data-chevron': '' }),
}))

/** Native catalog fixture with one two-model provider group. */
const CATALOG = {
  groups: [{
    id: 'mock',
    name: 'Mock provider',
    models: [
      { id: 'mock-a', name: 'Mock A', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' } },
      { id: 'mock-b', name: 'Mock B' },
    ],
  }, { id: 'empty', name: 'Empty provider', models: [] }],
}

/** One validated Fusion projection for the Lead under test. */
function viewOf(overrides: { present?: boolean; sidekick?: unknown; archived?: boolean } = {}): FusionProjectionView {
  return {
    present: overrides.present ?? true,
    leadSessionId: 'lead-1',
    routing: {
      lead: null,
      sidekick: overrides.sidekick === undefined
        ? { provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }
        : overrides.sidekick,
    },
    sessionArchived: overrides.archived ?? false,
    legalActions: [],
  } as unknown as FusionProjectionView
}

const t = ((key: string) => (en as unknown as Record<string, string>)[key] ?? key) as never

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sidekickMenuStore.dispose()
  h.lead.value = null
  h.readiness.value = { canWrite: true }
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  sidekickMenuStore.dispose()
  vi.unstubAllGlobals()
})

/** Flush the resolved catalog promise and its state update. */
async function flush(): Promise<void> {
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

interface Mounted {
  readonly execute: ReturnType<typeof vi.fn>
  readonly catalog: ReturnType<typeof vi.fn>
  readonly dismiss: ReturnType<typeof vi.fn>
  readonly reportFailure: ReturnType<typeof vi.fn>
}

/** Mount the options rows with controllable collaborators. */
async function mountOptions(options: {
  execute?: ReturnType<typeof vi.fn>
  catalog?: ReturnType<typeof vi.fn>
  dismiss?: ReturnType<typeof vi.fn>
  reportFailure?: ReturnType<typeof vi.fn>
  locked?: boolean
} = {}): Promise<Mounted> {
  const execute = options.execute ?? vi.fn(async () => ({ ok: true, text: '' }))
  const catalog = options.catalog ?? vi.fn(async () => CATALOG)
  const dismiss = options.dismiss ?? vi.fn()
  const reportFailure = options.reportFailure ?? vi.fn()
  await act(async () => {
    root.render(createElement(SidekickOptions, {
      sessionId: 'lead-1', sessions: {}, execute, catalog, dismiss, reportFailure,
      readiness: {}, locked: options.locked ?? false, t,
    } as never))
  })
  await flush()
  return { execute, catalog, dismiss, reportFailure }
}

/** Mount the second-level overlay host. */
async function mountHost(options: {
  execute?: ReturnType<typeof vi.fn>
  catalog?: ReturnType<typeof vi.fn>
  sessionId?: string
} = {}): Promise<{ execute: ReturnType<typeof vi.fn>; catalog: ReturnType<typeof vi.fn> }> {
  const execute = options.execute ?? vi.fn(async () => ({ ok: true, text: '' }))
  const catalog = options.catalog ?? vi.fn(async () => CATALOG)
  await act(async () => {
    root.render(createElement(SidekickMenuHost, {
      sessionId: options.sessionId ?? 'lead-1', sessions: {}, execute, catalog, t,
    } as never))
  })
  await flush()
  return { execute, catalog }
}

/** Open the overlay as one row would. */
async function openOverlay(pane: 'model' | 'effort', anchor: HTMLElement | null = document.body): Promise<void> {
  await act(async () => {
    sidekickMenuStore.open({ sessionId: 'lead-1', pane, anchor, reportFailure: vi.fn() })
  })
  await flush()
}

/** Click one rendered menu row by its data-item id. */
async function clickItem(id: string): Promise<void> {
  const button = container.querySelector<HTMLButtonElement>('[data-item="' + id + '"]')
  expect(button).not.toBeNull()
  await act(async () => { button!.click() })
  await flush()
}

describe('M8-B1-C Sidekick options rows', () => {
  it('renders nothing without a proven Fusion Lead projection', async () => {
    await mountOptions()
    expect(container.querySelector('[data-fusion-sidekick-model]')).toBeNull()

    h.lead.value = viewOf({ present: false })
    await mountOptions()
    expect(container.querySelector('[data-fusion-sidekick-model]')).toBeNull()
  })

  it('shows the configured Sidekick model and effort from the native catalog', async () => {
    h.lead.value = viewOf()
    await mountOptions()
    const values = Array.from(container.querySelectorAll('[data-fusion-sidekick-value]')).map(node => node.textContent)
    expect(values).toEqual(['Mock A', 'High'])
    expect(container.querySelector('[data-fusion-sidekick-reset]')?.textContent).toContain(en.sidekickResetLabel)
    expect(container.querySelector('[data-fusion-sidekick-reset] [data-fusion-sidekick-value]')).toBeNull()
  })

  it('falls back to the configured ids when the catalog cannot name them', async () => {
    h.lead.value = viewOf()
    await mountOptions({ catalog: vi.fn(async () => ({ groups: [] })) })
    const values = Array.from(container.querySelectorAll('[data-fusion-sidekick-value]')).map(node => node.textContent)
    expect(values).toEqual(['mock-a', 'high'])

    h.lead.value = viewOf({ sidekick: { provider: 'mock', model: 'mock-a' } })
    await mountOptions()
    const efforts = Array.from(container.querySelectorAll('[data-fusion-sidekick-value]')).map(node => node.textContent)
    expect(efforts).toEqual(['Mock A', en.defaultEffort])
  })

  it('shows unset labels without a configured Sidekick and after a catalog failure', async () => {
    h.lead.value = viewOf({ sidekick: null })
    await mountOptions({ catalog: vi.fn(async () => { throw new Error('catalog unavailable') }) })
    const values = Array.from(container.querySelectorAll('[data-fusion-sidekick-value]')).map(node => node.textContent)
    expect(values).toEqual([en.sidekickMenuUnset, en.sidekickMenuUnset])
  })

  it('opens the model overlay through the native dismiss contract and anchors it on the trigger', async () => {
    h.lead.value = viewOf()
    const trigger = document.createElement('button')
    document.body.append(trigger)
    const dismiss = vi.fn(() => { trigger.focus() })
    const { reportFailure } = await mountOptions({ dismiss })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-fusion-sidekick-model] button')!.click()
    })

    expect(dismiss).toHaveBeenCalledOnce()
    expect(sidekickMenuStore.getSnapshot().request).toMatchObject({
      sessionId: 'lead-1', pane: 'model', anchor: trigger, reportFailure,
    })
  })

  it('opens the persistent overlay without anchoring it to the dismissed native menu', async () => {
    h.lead.value = viewOf()
    const { dismiss } = await mountOptions()
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    container.before(menu)
    const nativeItem = document.createElement('button')
    nativeItem.setAttribute('role', 'menuitem')
    menu.append(nativeItem)
    nativeItem.focus()
    expect(document.activeElement).toBe(nativeItem)

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-fusion-sidekick-model] button')!.click()
    })

    expect(dismiss).toHaveBeenCalledOnce()
    expect(sidekickMenuStore.getSnapshot().request).toMatchObject({ pane: 'model', anchor: null })
    menu.remove()
  })

  it('opens the effort overlay', async () => {
    h.lead.value = viewOf()
    await mountOptions()

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-fusion-sidekick-effort] button')!.click()
    })

    expect(sidekickMenuStore.getSnapshot().request).toMatchObject({ pane: 'effort', anchor: null })
  })

  it('resets the Sidekick through the trusted command path', async () => {
    h.lead.value = viewOf()
    const execute = vi.fn(async () => ({ ok: true, text: '' }))
    await mountOptions({ execute })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-fusion-sidekick-reset] button')!.click()
    })

    expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion route-reset sidekick')
    expect(sidekickMenuStore.getSnapshot().pendingSessionId).toBeNull()
  })

  it('reports reset failures through the native menu failure surface', async () => {
    h.lead.value = viewOf()
    const reportFailure = vi.fn()
    const execute = vi.fn()
      .mockResolvedValueOnce({ ok: false, text: 'provider refused' })
      .mockResolvedValueOnce({ ok: false, text: '' })
      .mockRejectedValueOnce(new Error('transport'))
    await mountOptions({ execute, reportFailure })
    const reset = (): void => {
      container.querySelector<HTMLButtonElement>('[data-fusion-sidekick-reset] button')!.click()
    }

    await act(async () => { reset() })
    await flush()
    await act(async () => { reset() })
    await flush()
    await act(async () => { reset() })
    await flush()

    expect(reportFailure.mock.calls).toEqual([['provider refused'], [en.commandFailed], [en.commandFailed]])
  })

  it('disables every row while the native selector is busy', async () => {
    h.lead.value = viewOf()
    await mountOptions({ locked: true })
    for (const kind of ['model', 'effort', 'reset']) {
      expect(container.querySelector('[data-fusion-sidekick-' + kind + ']')?.getAttribute('data-fusion-sidekick-disabled')).toBe('true')
    }
    expect(container.querySelector('[data-fusion-sidekick-model] button')?.disabled).toBe(true)
    expect(container.querySelector('[data-fusion-sidekick-model] [data-disabled-reason]')?.getAttribute('data-disabled-reason'))
      .toBe(en.sidekickMenuLocked)
  })

  it('disables every row while the connection gate refuses writes', async () => {
    h.lead.value = viewOf()
    h.readiness.value = { canWrite: false }
    await mountOptions()
    expect(container.querySelector('[data-fusion-sidekick-model]')?.getAttribute('data-fusion-sidekick-disabled')).toBe('true')
    expect(container.querySelector('[data-fusion-sidekick-model] [data-disabled-reason]')?.getAttribute('data-disabled-reason'))
      .toBe(en.offlineNotice)
  })

  it('disables every row for an archived Session', async () => {
    h.lead.value = viewOf({ archived: true })
    const catalog = vi.fn(async () => CATALOG)
    await mountOptions({ catalog })
    expect(container.querySelector('[data-fusion-sidekick-model]')?.getAttribute('data-fusion-sidekick-disabled')).toBe('true')
    expect(container.querySelector('[data-fusion-sidekick-model] [data-disabled-reason]')?.getAttribute('data-disabled-reason'))
      .toBe(en.sidekickMenuArchived)
  })

  it('drops a resolved catalog after the rows unmounted', async () => {
    h.lead.value = viewOf()
    let resolveCatalog!: (value: unknown) => void
    await mountOptions({ catalog: vi.fn(() => new Promise((resolve) => { resolveCatalog = resolve })) })
    await act(async () => { root.unmount() })
    await act(async () => { resolveCatalog(CATALOG); await Promise.resolve() })
    root = createRoot(container)
    expect(container.querySelector('[data-fusion-sidekick-model]')).toBeNull()
  })

  it('drops a failed catalog after the rows unmounted', async () => {
    h.lead.value = viewOf()
    let rejectCatalog!: (error: Error) => void
    await mountOptions({ catalog: vi.fn(() => new Promise((_resolve, reject) => { rejectCatalog = reject })) })
    await act(async () => { root.unmount() })
    await act(async () => { rejectCatalog(new Error('late failure')); await Promise.resolve() })
    root = createRoot(container)
    expect(container.querySelector('[data-fusion-sidekick-model]')).toBeNull()
  })

  it('disables every row while a Sidekick command is in flight', async () => {
    h.lead.value = viewOf()
    await mountOptions()
    await act(async () => { sidekickMenuStore.beginPending('lead-1') })
    expect(container.querySelector('[data-fusion-sidekick-model]')?.getAttribute('data-fusion-sidekick-disabled')).toBe('true')
    expect(container.querySelector('[data-fusion-sidekick-model] [data-disabled-reason]')?.getAttribute('data-disabled-reason'))
      .toBe(en.sidekickMenuLocked)
  })
})

describe('M8-B1-C Sidekick second-level menu', () => {
  it('renders nothing without a matching request and a proven Lead', async () => {
    h.lead.value = viewOf()
    await mountHost()
    expect(container.querySelector('[data-menu]')).toBeNull()

    await openOverlay('model')
    expect(container.querySelector('[data-menu]')).not.toBeNull()

    h.lead.value = null
    await mountHost()
    expect(container.querySelector('[data-menu]')).toBeNull()

    h.lead.value = viewOf({ present: false })
    await mountHost()
    expect(container.querySelector('[data-menu]')).toBeNull()
  })

  it('ignores a request issued for another Session', async () => {
    h.lead.value = viewOf()
    await mountHost({ sessionId: 'lead-2' })
    await act(async () => {
      sidekickMenuStore.open({ sessionId: 'lead-1', pane: 'model', anchor: null, reportFailure: vi.fn() })
    })
    await flush()
    expect(container.querySelector('[data-menu]')).toBeNull()
  })

  it('shows the native loading and failure rows while the catalog is unavailable', async () => {
    h.lead.value = viewOf()
    let resolveCatalog!: (value: unknown) => void
    const pending = vi.fn(() => new Promise((resolve) => { resolveCatalog = resolve }))
    await mountHost({ catalog: pending })
    await openOverlay('model')
    expect(container.querySelector('[data-item="status"]')?.textContent).toBe(en.sidekickMenuLoading)
    expect(container.querySelector<HTMLButtonElement>('[data-item="status"]')!.disabled).toBe(true)

    await act(async () => { resolveCatalog(CATALOG) })
    await flush()
    expect(container.querySelector('[data-item="status"]')).toBeNull()

    await mountHost({ catalog: vi.fn(async () => { throw new Error('catalog unavailable') }) })
    await openOverlay('model')
    expect(container.querySelector('[data-item="status"]')?.textContent).toBe(en.sidekickMenuCatalogFailed)
  })

  it('lists the native catalog groups and selects a Sidekick model through the Host', async () => {
    h.lead.value = viewOf()
    const { execute } = await mountHost()
    const anchor = document.createElement('button')
    await openOverlay('model', anchor)

    const menu = container.querySelector('[data-menu]')
    expect(menu?.getAttribute('data-selected')).toBe('model:0:0')
    expect(menu?.getAttribute('data-anchor')).toBe('set')
    expect(JSON.parse(menu!.getAttribute('data-items')!)).toEqual([
      'provider:0', 'model:0:0', 'model:0:1',
    ])
    expect(container.querySelector('[data-item="provider:0"]')?.textContent).toBe('Mock provider')

    await clickItem('model:0:1')
    expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion route sidekick mock mock-b')
    expect(sidekickMenuStore.getSnapshot().request).toBeNull()
    expect(sidekickMenuStore.getSnapshot().pendingSessionId).toBeNull()
  })

  it('offers no selection when no Sidekick model is configured', async () => {
    h.lead.value = viewOf({ sidekick: null })
    await mountHost()
    await openOverlay('model')
    expect(container.querySelector('[data-menu]')?.getAttribute('data-selected')).toBe('')
  })

  it('reports a failed model selection through the native menu failure surface', async () => {
    h.lead.value = viewOf()
    const reportFailure = vi.fn()
    const execute = vi.fn()
      .mockResolvedValueOnce({ ok: false, text: 'rejected' })
      .mockResolvedValueOnce({ ok: false, text: '' })
      .mockRejectedValueOnce(new Error('transport'))
    await mountHost({ execute })
    const open = async (): Promise<void> => {
      await act(async () => {
        sidekickMenuStore.open({ sessionId: 'lead-1', pane: 'model', anchor: null, reportFailure })
      })
      await flush()
    }
    await open()
    await clickItem('model:0:0')
    await open()
    await clickItem('model:0:0')
    await open()
    await clickItem('model:0:0')
    expect(reportFailure.mock.calls).toEqual([['rejected'], [en.commandFailed], [en.commandFailed]])
  })

  it('ignores stale or foreign row ids', async () => {
    h.lead.value = viewOf()
    const { execute } = await mountHost()
    await openOverlay('model')
    await clickItem('foreign')
    expect(execute).not.toHaveBeenCalled()
  })

  it('lists the efforts of the configured model and selects them explicitly', async () => {
    h.lead.value = viewOf()
    const { execute } = await mountHost()
    await openOverlay('effort')

    const menu = container.querySelector('[data-menu]')
    expect(menu?.getAttribute('data-selected')).toBe('effort:high')
    expect(JSON.parse(menu!.getAttribute('data-items')!)).toEqual(['effort:default', 'effort:low', 'effort:high'])
    expect(container.querySelector('[data-item="effort:default"]')?.textContent).toBe(en.defaultEffort)

    await clickItem('effort:default')
    expect(execute).toHaveBeenLastCalledWith('/fusion route sidekick mock mock-a -')

    await openOverlay('effort')
    await clickItem('effort:low')
    expect(execute).toHaveBeenLastCalledWith('/fusion route sidekick mock mock-a low')
  })

  it('refuses effort selection without a configured Sidekick model', async () => {
    h.lead.value = viewOf({ sidekick: null })
    const { execute } = await mountHost()
    await openOverlay('effort')
    expect(container.querySelector('[data-item="status"]')?.textContent).toBe(en.noSidekick)
    expect(container.querySelector<HTMLButtonElement>('[data-item="status"]')!.disabled).toBe(true)
    expect(execute).not.toHaveBeenCalled()
  })

  it('ignores a foreign id in the effort pane', async () => {
    h.lead.value = viewOf()
    const { execute } = await mountHost()
    await openOverlay('effort')
    await clickItem('foreign')
    expect(execute).not.toHaveBeenCalled()
  })

  it('ignores row ids while the catalog is still loading', async () => {
    h.lead.value = viewOf()
    const pending = vi.fn(() => new Promise(() => undefined))
    const { execute } = await mountHost({ catalog: pending })
    await openOverlay('model')
    await clickItem('foreign')
    expect(execute).not.toHaveBeenCalled()
  })

  it('ignores effort ids without a configured model', async () => {
    h.lead.value = viewOf({ sidekick: null })
    const { execute } = await mountHost()
    await openOverlay('effort')
    await clickItem('foreign')
    expect(execute).not.toHaveBeenCalled()
  })

  it('drops a resolved catalog after the host unmounted', async () => {
    h.lead.value = viewOf()
    let resolveCatalog!: (value: unknown) => void
    await mountHost({ catalog: vi.fn(() => new Promise((resolve) => { resolveCatalog = resolve })) })
    await openOverlay('model')
    await act(async () => { root.unmount() })
    await act(async () => { resolveCatalog(CATALOG); await Promise.resolve() })
    root = createRoot(container)
    expect(container.querySelector('[data-menu]')).toBeNull()
  })

  it('drops a failed catalog after the host unmounted', async () => {
    h.lead.value = viewOf()
    let rejectCatalog!: (error: Error) => void
    await mountHost({ catalog: vi.fn(() => new Promise((_resolve, reject) => { rejectCatalog = reject })) })
    await openOverlay('model')
    await act(async () => { root.unmount() })
    await act(async () => { rejectCatalog(new Error('late failure')); await Promise.resolve() })
    root = createRoot(container)
    expect(container.querySelector('[data-menu]')).toBeNull()
  })

  it('closes through the native menu close path without a command', async () => {
    h.lead.value = viewOf()
    const { execute } = await mountHost()
    await openOverlay('model')
    await clickItem('close')
    expect(execute).not.toHaveBeenCalled()
    expect(sidekickMenuStore.getSnapshot().request).toBeNull()
  })
})

describe('M8-B1-C Sidekick menu helpers', () => {
  it('narrows only complete routes', () => {
    expect(configuredSidekickRouteOf(null)).toBeNull()
    expect(configuredSidekickRouteOf({ model: 'mock-a' })).toBeNull()
    expect(configuredSidekickRouteOf({ provider: 'mock' })).toBeNull()
    expect(configuredSidekickRouteOf({ provider: 'mock', model: 'mock-a' }))
      .toEqual({ provider: 'mock', model: 'mock-a' })
    expect(configuredSidekickRouteOf({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }))
      .toEqual({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' })
  })

  it('names models and efforts from the catalog with honest fallbacks', () => {
    expect(sidekickModelLabel(null, CATALOG, 'unset')).toBe('unset')
    expect(sidekickModelLabel({ model: 'mock-a' }, CATALOG, 'unset')).toBe('mock-a')
    expect(sidekickModelLabel({ provider: 'mock', model: 'mock-a' }, null, 'unset')).toBe('mock-a')
    expect(sidekickModelLabel({ provider: 'mock', model: 'mock-a' }, CATALOG, 'unset')).toBe('Mock A')
    expect(sidekickModelLabel({ provider: 'mock', model: 'gone' }, CATALOG, 'unset')).toBe('gone')

    expect(sidekickEffortLabel(null, CATALOG, 'unset', 'default')).toBe('unset')
    expect(sidekickEffortLabel({ model: 'mock-a' }, CATALOG, 'unset', 'default')).toBe('default')
    expect(sidekickEffortLabel({ provider: 'mock', model: 'mock-a' }, CATALOG, 'unset', 'default')).toBe('default')
    expect(sidekickEffortLabel({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }, null, 'unset', 'default')).toBe('high')
    expect(sidekickEffortLabel({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }, CATALOG, 'unset', 'default')).toBe('High')
    expect(sidekickEffortLabel({ provider: 'mock', model: 'mock-a', reasoningEffort: 'gone' }, CATALOG, 'unset', 'default')).toBe('gone')
  })

  it('builds provider-grouped model rows and resolves their ids', () => {
    const entries = sidekickModelEntries(CATALOG as never)
    expect(entries.map(entry => entry.id)).toEqual(['provider:0', 'model:0:0', 'model:0:1'])
    expect(sidekickModelChoiceOf(CATALOG as never, 'model:0:1')).toEqual({ provider: 'mock', model: 'mock-b' })
    expect(sidekickModelChoiceOf(CATALOG as never, 'effort:0:0')).toBeUndefined()
    expect(sidekickModelChoiceOf(CATALOG as never, 'model:9:0')).toBeUndefined()
    expect(sidekickModelChoiceOf(CATALOG as never, 'model:0:9')).toBeUndefined()
    expect(selectedModelId(CATALOG as never, { provider: 'mock', model: 'mock-b' })).toBe('model:0:1')
    expect(selectedModelId(CATALOG as never, { provider: 'mock', model: 'gone' })).toBeUndefined()
  })

  it('builds effort rows from the selected model own capabilities', () => {
    expect(sidekickEffortEntries({ provider: 'mock', model: 'mock-a' }, CATALOG as never, 'default')
      .map(entry => entry.id)).toEqual(['effort:default', 'effort:low', 'effort:high'])
    expect(sidekickEffortEntries({ provider: 'mock', model: 'mock-b' }, CATALOG as never, 'default')
      .map(entry => entry.id)).toEqual(['effort:default'])
    expect(sidekickEffortEntries({ provider: 'mock', model: 'gone' }, CATALOG as never, 'default')
      .map(entry => entry.id)).toEqual(['effort:default'])
    expect(selectedEffortId({ provider: 'mock', model: 'mock-a' })).toBe('effort:default')
    expect(selectedEffortId({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' })).toBe('effort:high')
  })

  it('keeps the store operations idempotent at their edges', () => {
    sidekickMenuStore.close()
    sidekickMenuStore.endPending()
    expect(sidekickMenuStore.getSnapshot()).toEqual({ request: null, pendingSessionId: null })
    const listener = vi.fn()
    const unsubscribe = sidekickMenuStore.subscribe(listener)
    sidekickMenuStore.beginPending('lead-1')
    sidekickMenuStore.close()
    sidekickMenuStore.endPending()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    sidekickMenuStore.dispose()
    expect(sidekickMenuStore.getSnapshot()).toEqual({ request: null, pendingSessionId: null })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
