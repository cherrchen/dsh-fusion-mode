// @vitest-environment jsdom

/**
 * M8-E Sidekick containers and Hero seat (E-04).
 *
 * The resource owner, the pane body, the read-only composer and the Hero chip
 * are the Fusion client's only composition seams. These tests drive them with
 * deterministic native fakes: an address alone opens nothing, the retained
 * reference is released when the tab goes away, the native preset summary is
 * the only composer selector, and the Hero roster hides the internal execution
 * preset while retrying an unavailable gateway a bounded number of times.
 *
 * @module tests/unit/m8e-client-components
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { en } from '../../packages/client/src/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async () => {
  const React = await import('react')
  const icons = await import('../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx')
  interface MockItem { readonly id: string; readonly label: unknown }
  interface MockMenuProps {
    readonly open: boolean
    readonly anchor: unknown
    readonly items: readonly MockItem[]
    readonly selectedId?: string
    readonly onSelect: (id: string) => void
    readonly onClose: () => void
  }
  const Menu = ({ open, anchor, items, selectedId, onSelect, onClose }: MockMenuProps) => React.createElement('div', { 'data-mock-menu': '' },
    anchor,
    open
      ? React.createElement('div', { role: 'menu' },
        items.map(item => React.createElement('button', {
          key: item.id, type: 'button', role: 'menuitem', 'data-item': item.id,
          'data-selected': String(item.id === selectedId),
          onClick: () => { onSelect(item.id) },
        }, item.label)),
        React.createElement('button', { key: '__close', type: 'button', 'data-close-menu': '', onClick: () => { onClose() } }, 'close'))
      : null)
  return {
    Menu,
    Button: ({ children, icon, ...props }: Record<string, unknown>) => React.createElement('button', props, icon as never, children as never),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement('span', { 'data-tag': true }, children),
    StateDot: ({ state }: { state?: string }) => React.createElement('span', { 'data-state-dot': state }),
    Tooltip: ({ children }: { children?: ReactNode }) => children,
    IconAgentPresetOutlineRegular: icons.IconAgentPresetOutlineRegular,
    IconChevronDownOutlineRegular: icons.IconChevronDownOutlineRegular,
    IconUsersOutlineRegular: icons.IconUsersOutlineRegular,
  }
})

import {
  FixedChatConversationView,
  FusionSidekickTab,
  HeroPreset,
  ReadOnlyComposer,
  SidekickConversation,
  fusionChatResourceProvider,
  selectFusionSidekickComposer,
  type HeroPresetOption,
} from '../../packages/client/src/components.tsx'

const t = ((key: keyof typeof en) => en[key]) as never

/** One valid projection value of a Fusion Lead. */
function viewOf(leadSessionId: string, overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'lead-active',
    convergence: 'settled',
    stopRequested: false,
    pauseRequested: false,
    sessionArchived: false,
    epoch: 1,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    sidekickHistory: [],
    leadActivity: 'idle',
    sidekickActivity: null,
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: [],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: '2026-12-13T00:00:00.000Z',
    ...overrides,
  }
}

/** One push-based projection face. */
interface Face {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
  push(value: unknown): void
}

/** Build one observable projection face. */
function faceOf(initial: unknown = undefined): Face {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    push(next: unknown): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** The native Session controller face the containers read. */
function sessionsOf() {
  const bindings = new Map<string, {
    session: { projections: { faceOf(key: string): Face | undefined } }
    ctx: { effect(callback: () => () => void): void }
  }>()
  let listState = {
    ids: [] as string[],
    byId: {} as Record<string, { projectionValues?: Record<string, unknown>; [key: string]: unknown }>,
    phase: 'ready',
    projectionsBySession: {},
  }
  return {
    sessions: {
      binding: (id: string) => bindings.get(String(id)),
      list: { getSnapshot: () => listState, subscribe: () => () => undefined },
      retain: vi.fn((target: unknown) => {
        retained.push(target)
        return { release: vi.fn(() => { released += 1 }) }
      }),
      subagentAddress: () => undefined,
      refreshProjections: async () => undefined,
    } as never,
    bind(id: string, faces: Record<string, Face>, includeFaces = true): void {
      bindings.set(id, {
        session: { projections: { faceOf: (key: string) => includeFaces ? faces[key] : undefined } },
        ctx: { effect: () => undefined },
      })
    },
    setSummary(id: string, projectionValues: Record<string, unknown>): void {
      listState = {
        ...listState,
        ids: [...new Set([...listState.ids, id])],
        byId: { ...listState.byId, [id]: { projectionValues } },
      }
    },
    retained,
    releaseCount: () => released,
  }
}

const retained: unknown[] = []
let released = 0

let container: HTMLDivElement
let root: Root

// React reads this test-only global, which lib.dom does not declare.
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true
  retained.length = 0
  released = 0
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('M8-E Sidekick resource owner (E-04)', () => {
  it('refuses a malformed address without retaining anything', async () => {
    const sessions = sessionsOf()
    const provider = fusionChatResourceProvider(sessions.sessions)
    const controller = new AbortController()
    const iterator = provider.open('dsh-resource://other/session/x?lead=l', { signal: controller.signal })
    await expect(iterator.next()).rejects.toThrow('invalid Sidekick resource address')
    expect(retained).toEqual([])
  })

  it('retains the verified Session, yields it once and releases it when the tab is aborted', async () => {
  expect.hasAssertions()
    const sessions = sessionsOf()
    sessions.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' })) })
    const provider = fusionChatResourceProvider(sessions.sessions)
    const controller = new AbortController()
    const iterator = provider.open('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1', { signal: controller.signal })
    const first = await iterator.next()
    expect(first.value).toMatchObject({ ok: true, value: { address: 'dsh-resource://fusionchat/session/sidekick-1?lead=lead-1' } })
    expect(retained).toHaveLength(1)
    expect(retained[0]).toEqual({ parentSessionId: 'lead-1', childSessionId: 'sidekick-1', mode: 'continuable' })
    expect(sessions.sessions.retain).toHaveBeenCalledWith(retained[0], {
      source: 'fusionSidekick', facets: { conversation: true }, signal: controller.signal,
    })
    const pending = iterator.next()
    controller.abort()
    await pending
    expect(released).toBe(1)
  })

  it('does not open an address whose claimed parent is not a Fusion Lead', async () => {
    const provider = fusionChatResourceProvider(sessionsOf().sessions)
    const controller = new AbortController()
    const iterator = provider.open('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1', { signal: controller.signal })
    await expect(iterator.next()).rejects.toThrow('does not name a Fusion Lead')
    expect(retained).toEqual([])
  })

  it('stops before retention when the tab was already released', async () => {
    const sessions = sessionsOf()
    sessions.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' })) })
    const provider = fusionChatResourceProvider(sessions.sessions)
    const controller = new AbortController()
    controller.abort()
    const iterator = provider.open('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1', { signal: controller.signal })
    await expect(iterator.next()).resolves.toMatchObject({ done: true })
    expect(retained).toEqual([])
  })

  it('resolves immediately when the abort landed while the first frame was yielded', async () => {
    const sessions = sessionsOf()
    sessions.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' })) })
    const provider = fusionChatResourceProvider(sessions.sessions)
    const controller = new AbortController()
    const iterator = provider.open('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1', { signal: controller.signal })
    await iterator.next()
    controller.abort()
    await expect(iterator.next()).resolves.toMatchObject({ done: true })
    expect(released).toBe(1)
  })
})

describe('M8-E Sidekick pane containers (E-04)', () => {
  it('renders the native chat view and the embedded conversation factory', () => {
    const calls: unknown[] = []
    expect(renderToStaticMarkup(createElement(FixedChatConversationView, {
      renderSlot: (name: string, props: unknown) => {
        calls.push([name, props])
        return createElement('span', { 'data-slot': name })
      },
    } as never))).toContain('data-slot="conversation.session"')
    expect(calls).toEqual([['conversation.session', { view: 'chat' }]])
    const factoryCalls: unknown[] = []
    expect(renderToStaticMarkup(createElement(SidekickConversation, {
      renderFactorySlot: (name: string, options: unknown, slots: unknown) => {
        factoryCalls.push([name, options, slots])
        return createElement('span', { 'data-factory': name })
      },
    } as never))).toContain('data-factory="conversation.content"')
    expect(factoryCalls).toEqual([[
      'conversation.content',
      { variant: 'embedded', phase: 'active', hero: false },
      { slots: { views: FixedChatConversationView } },
    ]])
  })

  it('claims the read-only composer only for the exact internal Sidekick preset', () => {
    const sessions = sessionsOf()
    sessions.setSummary('sidekick-1', { agentPreset: 'fusion-sidekick' })
    expect(selectFusionSidekickComposer({ sessionId: 'sidekick-1' } as never, sessions.sessions)).toEqual({ sessionId: 'sidekick-1' })
    expect(selectFusionSidekickComposer({ sessionId: undefined } as never, sessions.sessions)).toBeNull()
    expect(selectFusionSidekickComposer({ sessionId: 'ordinary' } as never, sessions.sessions)).toBeNull()
    sessions.setSummary('ordinary', { agentPreset: 'default' })
    expect(selectFusionSidekickComposer({ sessionId: 'ordinary' } as never, sessions.sessions)).toBeNull()
    // A Session without a list summary falls back to its native projection face.
    sessions.bind('sidekick-2', { agentPreset: faceOf('fusion-sidekick') })
    expect(selectFusionSidekickComposer({ sessionId: 'sidekick-2' } as never, sessions.sessions)).toEqual({ sessionId: 'sidekick-2' })
    sessions.bind('sidekick-3', { agentPreset: faceOf(42) })
    expect(selectFusionSidekickComposer({ sessionId: 'sidekick-3' } as never, sessions.sessions)).toBeNull()
  })

  it('renders the read-only notice and the selected-Session footer', () => {
    const html = renderToStaticMarkup(createElement(ReadOnlyComposer, {
      t,
      label: 'read only',
      useProjection: () => undefined,
    } as never))
    expect(html).toContain('data-fusion-readonly')
    expect(html).toContain('read only')
    expect(html).toContain(en.readOnlyHint)
    expect(html).toContain('data-fusion-sidekick-footer')
  })

  it('renders the pane placeholder, then the workbench and the embedded conversation', () => {
    const sessionsBound = sessionsOf()
    sessionsBound.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'current', sidekickHistory: [] })) })
    const workbench = { sessions: sessionsBound.sessions, returnToCurrent: () => true, openHistory: () => true }
    const placeholder = renderToStaticMarkup(createElement(FusionSidekickTab, {
      useTabInfo: () => ({ tab: { contentId: 'dsh-resource://fusionchat/session/sidekick-1?lead=lead-1' } }),
      useResource: () => ({ value: undefined }),
      SessionProvider: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
      renderSlot: () => createElement('span', { 'data-slot': 'conversation' }),
      workbench,
      t,
    } as never))
    expect(placeholder).toContain('data-fusion-pane-lead="lead-1"')
    expect(placeholder).toContain('data-fusion-pane-sidekick="sidekick-1"')
    expect(placeholder).toContain('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1')
    expect(placeholder).not.toContain('data-fusion-workbench-header')
    expect(placeholder).not.toContain('data-slot="conversation"')

    const reference = { id: 'reference-1' }
    act(() => {
      root.render(createElement(FusionSidekickTab, {
        useTabInfo: () => ({ tab: { contentId: 'dsh-resource://fusionchat/session/current?lead=lead-1' } }),
        useResource: () => ({ value: { address: 'a', reference } }),
        SessionProvider: ({ session, children }: { session: unknown; children?: ReactNode }) =>
          createElement('div', { 'data-session-provider': String(session === reference) }, children),
        renderSlot: () => createElement('span', { 'data-slot': 'conversation' }),
        workbench,
        t,
      } as never))
    })
    expect(container.innerHTML).toContain('data-fusion-workbench-header')
    expect(container.innerHTML).toContain('data-session-provider="true"')
    expect(container.innerHTML).toContain('data-slot="conversation"')
    act(() => { root.unmount() })
    root = createRoot(container)
    // An invalid address renders the pane shell without a header.
    act(() => {
      root.render(createElement(FusionSidekickTab, {
        useTabInfo: () => ({ tab: { contentId: 'not-an-address' } }),
        useResource: () => ({ value: { address: 'not-an-address', reference } }),
        SessionProvider: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
        renderSlot: () => null,
        workbench,
        t,
      } as never))
    })
    expect(container.innerHTML).toContain('data-fusion-pane-lead=""')
    expect(container.innerHTML).not.toContain('data-fusion-workbench-header')
  })
})

describe('M8-E Hero preset seat (E-04)', () => {
  /** Render the chip with controllable native hooks. */
  function hero(HeroProbe: typeof HeroPreset, props: {
    readonly load: () => Promise<readonly HeroPresetOption[]>
    readonly apply: (sessionId: string, id: string) => Promise<{ ok: boolean; message?: string }>
    readonly sessionId?: string
    readonly session?: { blank: boolean } | undefined
    readonly projected?: string
    readonly main?: boolean
    readonly retainInfo?: undefined
  }): void {
    act(() => {
      root.render(createElement(HeroProbe, {
        t,
        load: props.load,
        apply: props.apply,
        sessionId: props.sessionId,
        useSession: (selector: (value: { blank: boolean } | undefined) => unknown) => selector(props.session),
        useSessions: (selector: (state: {
          byId: Record<string, { projectionValues?: { agentPreset?: string } }>
        }) => unknown) => selector({
          byId: props.sessionId === undefined ? {} : { [props.sessionId]: { projectionValues: props.projected === undefined ? {} : { agentPreset: props.projected } } },
        }),
        useSessionRetainInfo: (selector: (info: { retainedBy: { mainView?: number } } | undefined) => unknown) =>
          selector(props.retainInfo === undefined && props.main === false
            ? undefined
            : { retainedBy: { mainView: props.main === false ? 0 : 1 } }),
      } as never))
    })
  }

  it('renders nothing outside the main new-session view', async () => {
    hero(HeroPreset, {
      load: async () => [{ id: 'a', name: 'A' }],
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
      main: false,
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
  })

  it('renders nothing when the Session is not retained by the main view', async () => {
    hero(HeroPreset, {
      load: async () => [{ id: 'a', name: 'A' }],
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
      main: false,
      retainInfo: undefined,
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
  })

  it('treats a Session-less Hero as the main view but still renders no empty chip', async () => {
    hero(HeroPreset, {
      load: async () => [],
      apply: async () => ({ ok: true }),
    })
    await act(async () => { await Promise.resolve() })
    // No blank Session means no fallback identity and therefore no chip.
    expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
    expect(container.querySelector('[data-fusion-hero-error]')).toBeNull()
  })

  it('hides broken presets and the internal Sidekick preset, then stages a selection', async () => {
    const apply = vi.fn(async () => ({ ok: true }))
    hero(HeroPreset, {
      load: async () => [
        { id: 'default', name: 'Default', description: 'The default', isDefault: true },
        { id: 'broken', broken: 'unavailable' },
        { id: 'fusion-sidekick', name: 'Internal' },
        { id: 'plain', name: 'Plain' },
      ],
      apply,
      sessionId: 'session-1',
      session: { blank: true },
      projected: 'default',
    })
    await act(async () => { await Promise.resolve() })
    const seat = container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement
    expect(seat.textContent).toContain('Default')
    expect(seat.title).toBe(en.heroSeatHint)
    await act(async () => { seat.click() })
    const items = [...container.querySelectorAll('[role="menuitem"]')]
    expect(items.map(item => item.getAttribute('data-item'))).toEqual(['default', 'plain'])
    expect(items[0]!.getAttribute('data-selected')).toBe('true')
    expect(items[0]!.textContent).toContain('The default')
    expect(items[1]!.textContent).toContain(en.heroNoDescription)
    expect(items[1]!.textContent).toContain('Plain')
    await act(async () => { (items[1] as HTMLButtonElement).click() })
    expect(apply).toHaveBeenCalledWith('session-1', 'plain')
    // The staged identity is applied once and then cleared.
    expect(container.querySelector('[role="menu"]')).toBeNull()
  })

  it('closes the menu through its own dismiss control', async () => {
    hero(HeroPreset, {
      load: async () => [{ id: 'default', name: 'Default', isDefault: true }],
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    await act(async () => { (container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement).click() })
    expect(container.querySelector('[role="menu"]')).not.toBeNull()
    await act(async () => { (container.querySelector('[data-close-menu]') as HTMLButtonElement).click() })
    expect(container.querySelector('[role="menu"]')).toBeNull()
  })

  it('uses the preset id as the label when the roster carries no name', async () => {
    hero(HeroPreset, {
      load: async () => [{ id: 'unnamed', isDefault: true }],
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-preset]')!.textContent).toContain('unnamed')
    await act(async () => { (container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement).click() })
    expect(container.querySelector('[role="menuitem"]')!.textContent).toContain('unnamed')
  })

  it('reports a rejected preset application and keeps the previous state', async () => {
    hero(HeroPreset, {
      load: async () => [{ id: 'default', name: 'Default', isDefault: true }, { id: 'plain', name: 'Plain' }],
      apply: async () => ({ ok: false }),
      sessionId: 'session-1',
      session: { blank: true },
      projected: 'default',
    })
    await act(async () => { await Promise.resolve() })
    await act(async () => { (container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement).click() })
    await act(async () => { ([...container.querySelectorAll('[role="menuitem"]')][1] as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-error]')!.textContent).toBe(en.commandFailed)
  })

  it('reports an unavailable roster without inventing a chip', async () => {
    hero(HeroPreset, {
      load: async () => { throw new Error('gateway/invocation-unavailable') },
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
    expect(container.querySelector('[data-fusion-hero-error]')).toBeNull()
  })

  it('retries an unavailable gateway a bounded number of times', async () => {
  expect.hasAssertions()
    vi.useFakeTimers()
    let calls = 0
    hero(HeroPreset, {
      load: async () => {
        calls += 1
        if (calls < 3) throw new Error('gateway/invocation-unavailable')
        return [{ id: 'default', name: 'Default', isDefault: true }]
      },
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(calls).toBe(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    expect(calls).toBe(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    expect(calls).toBe(3)
    expect(container.querySelector('[data-fusion-hero-preset]')!.textContent).toContain('Default')
  })

  it('stops retrying after the bounded attempt count', async () => {
    vi.useFakeTimers()
    let calls = 0
    hero(HeroPreset, {
      load: async () => { calls += 1; throw new Error('gateway/invocation-unavailable') },
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    for (let tick = 0; tick < 20; tick += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    }
    // One initial attempt plus the eight bounded retries.
    expect(calls).toBe(9)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports a non-Error roster rejection as text', async () => {
    hero(HeroPreset, {
      load: () => Promise.reject('roster unavailable'),
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-error]')!.textContent).toBe('roster unavailable')
  })

  it('reports a non-gateway roster failure immediately', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hero(HeroPreset, {
      load: async () => { throw new Error('agent presets unavailable') },
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-error]')!.textContent).toBe('agent presets unavailable')
    expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
    warn.mockRestore()
  })

  it('clears a staged edit that the native projection already holds', async () => {
    const apply = vi.fn(async () => ({ ok: true }))
    hero(HeroPreset, {
      load: async () => [{ id: 'default', name: 'Default', isDefault: true }, { id: 'plain', name: 'Plain' }],
      apply,
      sessionId: 'session-1',
      session: { blank: true },
      projected: 'plain',
    })
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-fusion-hero-preset]')!.textContent).toContain('Plain')
    await act(async () => { (container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement).click() })
    await act(async () => { ([...container.querySelectorAll('[role="menuitem"]')][1] as HTMLButtonElement).click() })
    await act(async () => { await Promise.resolve() })
    // The native projection already holds the staged identity: nothing is sent.
    expect(apply).not.toHaveBeenCalled()
    expect(container.querySelector('[data-fusion-hero-preset]')!.textContent).toContain('Plain')
  })

  it('ignores a native answer that lands after the Hero unmounted', async () => {
    const answer = Promise.withResolvers<{ ok: boolean }>()
    const apply = vi.fn(() => answer.promise)
    hero(HeroPreset, {
      load: async () => [{ id: 'default', name: 'Default', isDefault: true }, { id: 'plain', name: 'Plain' }],
      apply,
      sessionId: 'session-1',
      session: { blank: true },
      projected: 'default',
    })
    await act(async () => { await Promise.resolve() })
    await act(async () => { (container.querySelector('[data-fusion-hero-preset]') as HTMLButtonElement).click() })
    await act(async () => { ([...container.querySelectorAll('[role="menuitem"]')][1] as HTMLButtonElement).click() })
    expect(apply).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
    answer.resolve({ ok: false })
    await act(async () => { await answer.promise })
    root = createRoot(container)
    expect(container.querySelector('[data-fusion-hero-error]')).toBeNull()
  })

  it('cancels a retry timer when the Hero unmounts', async () => {
  expect.hasAssertions()
    vi.useFakeTimers()
    let calls = 0
    hero(HeroPreset, {
      load: async () => { calls += 1; throw new Error('gateway/invocation-unavailable') },
      apply: async () => ({ ok: true }),
      sessionId: 'session-1',
    })
    await act(async () => { await Promise.resolve() })
    expect(calls).toBe(1)
    expect(vi.getTimerCount()).toBe(1)
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(vi.getTimerCount()).toBe(0)
  })
})
