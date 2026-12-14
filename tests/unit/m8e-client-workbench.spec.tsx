// @vitest-environment jsdom

/**
 * M8-E Sidekick workbench header and history selector (E-04).
 *
 * The header states which Sidekick identity is on screen and offers the single
 * low-key selector the product design allows. These tests render it against a
 * bound projection: the history entries exclude the current identity, a
 * read-only history view exposes the back action, and every selector action is
 * navigation only.
 *
 * @module tests/unit/m8e-client-workbench
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { en } from '../../packages/client/src/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async () => {
  const React = await import('react')
  interface MockItem { readonly id: string; readonly label: unknown }
  interface MockMenuProps {
    readonly open: boolean
    readonly anchor: unknown
    readonly items: readonly MockItem[]
    readonly selectedId?: string
    readonly onSelect: (id: string) => void
    readonly onClose: () => void
  }
  return {
    Menu: ({ open, anchor, items, selectedId, onSelect, onClose }: MockMenuProps) => React.createElement('div', { 'data-mock-menu': '' },
      anchor,
      open
        ? React.createElement('div', { role: 'menu' },
          items.map(item => React.createElement('button', {
            key: item.id, type: 'button', role: 'menuitem', 'data-item': item.id,
            'data-selected': String(item.id === selectedId),
            onClick: () => { onSelect(item.id) },
          }, item.label)),
          React.createElement('button', { key: '__close', type: 'button', 'data-close-menu': '', onClick: () => { onClose() } }, 'close'))
        : null),
    Button: ({ children, ...props }: Record<string, unknown>) => React.createElement('button', props, children as ReactNode),
    StateDot: ({ state }: { state?: string }) => React.createElement('span', { 'data-state-dot': state }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement('span', { 'data-tag': true }, children),
  }
})

import { FusionHistoryMenu, FusionWorkbenchHeader } from '../../packages/client/src/workbench.tsx'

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

/** One history entry as the projection carries it. */
function entryOf(sessionId: string, batchId: string | null = null) {
  return { sessionId, batchId, state: 'ended' as const, boundAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-02T00:00:00.000Z' }
}

/** One fake client Session controller with one bound Lead. */
function sessionsBoundTo(view: FusionProjectionView | undefined) {
  const listeners = new Set<() => void>()
  const face = {
    getSnapshot: () => view,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  const binding = {
    session: { projections: { faceOf: (key: string) => key === 'fusion' ? face : undefined } },
    ctx: { effect: () => undefined },
  }
  return {
    binding: (id: string) => String(id) === (view?.leadSessionId ?? '') ? binding : undefined,
    list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }), subscribe: () => () => undefined },
  } as never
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

describe('M8-E workbench history menu (E-04)', () => {
  it('renders nothing without bounded history', () => {
    act(() => {
      root.render(createElement(FusionHistoryMenu, { entries: [], selectedId: '', onSelect: () => undefined, t }))
    })
    expect(container.innerHTML).toBe('')
  })

  it('renders one entry label with the read-only marker, batch prefix and identity suffix', async () => {
    const selected: string[] = []
    act(() => {
      root.render(createElement(FusionHistoryMenu, {
        entries: [entryOf('sidekick-abcdefgh', 'batch-123456789'), entryOf('sidekick-plain')],
        selectedId: 'sidekick-abcdefgh',
        onSelect: (id: string) => { selected.push(id) },
        t,
      }))
    })
    const trigger = container.querySelector('[data-fusion-action="sidekick-history"]') as HTMLButtonElement
    expect(trigger.textContent).toBe(en.history)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await act(async () => { trigger.click() })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const items = [...container.querySelectorAll('[role="menuitem"]')]
    expect(items[0]!.getAttribute('data-selected')).toBe('true')
    expect(items[0]!.textContent).toBe(en.historyReadOnly + ' · ' + en.batchLabel + ' batch-12 · abcdefgh')
    expect(items[1]!.textContent).toBe(en.historyReadOnly + ' · ck-plain')
    await act(async () => { (items[1] as HTMLButtonElement).click() })
    expect(selected).toEqual(['sidekick-plain'])
    // Selecting closes the list.
    expect(container.querySelector('[role="menu"]')).toBeNull()
  })

  it('closes the list through its dismiss callback', async () => {
    act(() => {
      root.render(createElement(FusionHistoryMenu, {
        entries: [entryOf('sidekick-1')],
        selectedId: '',
        onSelect: () => undefined,
        t,
      }))
    })
    await act(async () => { (container.querySelector('[data-fusion-action="sidekick-history"]') as HTMLButtonElement).click() })
    expect(container.querySelector('[role="menu"]')).not.toBeNull()
    await act(async () => { (container.querySelector('[data-close-menu]') as HTMLButtonElement).click() })
    expect(container.querySelector('[role="menu"]')).toBeNull()
  })
})

describe('M8-E workbench header (E-04)', () => {
  it('renders nothing for a Session without a Fusion projection', () => {
    act(() => {
      root.render(createElement(FusionWorkbenchHeader, {
        leadSessionId: 'lead-1',
        sidekickSessionId: 'sidekick-1',
        sessions: sessionsBoundTo(undefined),
        returnToCurrent: () => true,
        openHistory: () => true,
        t,
      }))
    })
    expect(container.innerHTML).toBe('')
  })

  it('shows the current identity status and offers the history entries', async () => {
    const openHistory = vi.fn(() => true)
    act(() => {
      root.render(createElement(FusionWorkbenchHeader, {
        leadSessionId: 'lead-1',
        sidekickSessionId: 'current',
        sessions: sessionsBoundTo(viewOf('lead-1', {
          sidekickSessionId: 'current',
          sidekickHistory: [entryOf('current'), entryOf('old-123456789')],
        })),
        returnToCurrent: () => true,
        openHistory,
        t,
      }))
    })
    const header = container.querySelector('[data-fusion-workbench-header]')!
    expect(header.getAttribute('data-fusion-viewing-history')).toBe('false')
    expect(header.textContent).toContain(en.sidekickLabel)
    expect(header.querySelector('[data-state-dot]')).not.toBeNull()
    expect(header.textContent).not.toContain(en.historyReadOnly)
    await act(async () => { (container.querySelector('[data-fusion-action="sidekick-history"]') as HTMLButtonElement).click() })
    const items = [...container.querySelectorAll('[role="menuitem"]')]
    // The current identity is not offered as history.
    expect(items.map(item => item.getAttribute('data-item'))).toEqual(['old-123456789'])
    await act(async () => { (items[0] as HTMLButtonElement).click() })
    expect(openHistory).toHaveBeenCalledWith('lead-1', 'old-123456789')
  })

  it('marks a historical view read-only and returns to the current Sidekick', async () => {
    const returnToCurrent = vi.fn(() => true)
    act(() => {
      root.render(createElement(FusionWorkbenchHeader, {
        leadSessionId: 'lead-1',
        sidekickSessionId: 'old',
        sessions: sessionsBoundTo(viewOf('lead-1', {
          sidekickSessionId: 'current',
          sidekickHistory: [entryOf('old'), entryOf('current')],
        })),
        returnToCurrent,
        openHistory: () => true,
        t,
      }))
    })
    const header = container.querySelector('[data-fusion-workbench-header]')!
    expect(header.getAttribute('data-fusion-viewing-history')).toBe('true')
    expect(header.textContent).toContain(en.historyReadOnly)
    expect(header.querySelector('[data-state-dot]')).toBeNull()
    await act(async () => { (container.querySelector('[data-fusion-action="return-current"]') as HTMLButtonElement).click() })
    expect(returnToCurrent).toHaveBeenCalledWith('lead-1', 'current')
  })

  it('offers no history selector when the bounded history only holds the current identity', () => {
    act(() => {
      root.render(createElement(FusionWorkbenchHeader, {
        leadSessionId: 'lead-1',
        sidekickSessionId: 'current',
        sessions: sessionsBoundTo(viewOf('lead-1', {
          sidekickSessionId: 'current',
          sidekickHistory: [entryOf('current')],
        })),
        returnToCurrent: () => true,
        openHistory: () => true,
        t,
      }))
    })
    expect(container.querySelector('[data-fusion-action="sidekick-history"]')).toBeNull()
  })
})
