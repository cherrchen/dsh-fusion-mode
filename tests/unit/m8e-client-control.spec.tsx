// @vitest-environment jsdom

/**
 * M8-E Lead status strip (E-04).
 *
 * The strip reads the native open-tab inventory to decide the hide/show action
 * and refuses to treat a foreign or malformed tab identity as the current
 * Sidekick. These tests render the real view with real primitives and assert
 * the observable DOM and the trusted-command calls only.
 *
 * @module tests/unit/m8e-client-control
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionStatusView, type FusionStatusInjected } from '../../packages/client/src/control.tsx'
import { fusionSidekickAddress } from '../../packages/client/src/address.ts'
import { en } from '../../packages/client/src/locales.ts'

const t = ((key: keyof typeof en) => en[key]) as never

/** One valid projection value of a Fusion Lead. */
function viewOf(overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId: 'lead-1',
    projectionRevision: 1,
    stateVersion: 3,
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
    legalActions: ['status'],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: '2026-12-13T00:00:00.000Z',
    ...overrides,
  }
}

/** One open-tab inventory the strip reads. */
function tabsOf(tabs: readonly { sessionId: string; kind: string; contentId: string }[]) {
  return { getSnapshot: () => tabs, subscribe: () => () => undefined }
}

/** The injected face with spies for every navigation and command action. */
function injectedWith(tabs: readonly { sessionId: string; kind: string; contentId: string }[]) {
  const execute = vi.fn(async () => ({ ok: true, text: '' }))
  const setSidekickVisible = vi.fn(() => true)
  const openHistory = vi.fn(() => true)
  const injected: FusionStatusInjected = {
    sessions: {} as never,
    execute,
    readiness: undefined,
    setSidekickVisible,
    openHistory,
    catalog: async () => ({ groups: [] }),
    openTabs: tabsOf(tabs),
  }
  return { injected, execute, setSidekickVisible, openHistory }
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

/** Render the strip view for one projection. */
function render(view: FusionProjectionView, injected: FusionStatusInjected, offline = false, readinessPhase = 'ready'): void {
  act(() => {
    root.render(createElement(FusionStatusView, {
      sessionId: 'lead-1', view, injected, t, offline, readinessPhase,
    }))
  })
}

describe('M8-E Lead status strip (E-04)', () => {
  it('renders the hidden anchor for an empty domain and still ignores a malformed tab', () => {
    const { injected, setSidekickVisible } = injectedWith([
      { sessionId: 'lead-1', kind: 'fusionchat', contentId: 'not-an-address' },
    ])
    render(viewOf({ phase: 'idle' }), injected)
    const missing = container.querySelector('[data-fusion-panel-missing]')!
    expect(missing).not.toBeNull()
    expect(missing.getAttribute('data-fusion-raw-lead')).toBe('lead-1')
    expect(missing.getAttribute('data-fusion-raw-version')).toBe('3')
    expect(setSidekickVisible).not.toHaveBeenCalled()
  })

  it('renders the status line, the stop command and the Sidekick hide action', async () => {
    const view = viewOf({
      sidekickSessionId: 'sidekick-1',
      sidekickActivity: 'idle',
      legalActions: ['status', 'stop'],
    })
    const { injected, execute, setSidekickVisible } = injectedWith([
      { sessionId: 'lead-1', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-1', 'sidekick-1') },
      { sessionId: 'another-lead', kind: 'fusionchat', contentId: fusionSidekickAddress('another-lead', 'sidekick-9') },
      { sessionId: 'lead-1', kind: 'other', contentId: 'dsh-resource://other/session/x?lead=lead-1' },
    ])
    render(view, injected)
    const panel = container.querySelector('[data-fusion-panel]')!
    expect(panel.getAttribute('data-fusion-phase')).toBe('lead-active')
    expect(panel.getAttribute('data-fusion-sidekick')).toBe('sidekick-1')
    expect(panel.getAttribute('data-fusion-state-version')).toBe('3')
    expect(panel.getAttribute('data-fusion-offline')).toBe('false')
    expect(container.querySelector('[data-fusion-status]')!.textContent).toBe(en.statusIdle)
    await act(async () => { (container.querySelector('[data-fusion-action="stop"]') as HTMLButtonElement).click() })
    expect(execute).toHaveBeenCalledWith('/fusion stop')
    await act(async () => { (container.querySelector('[data-fusion-action="hide-sidekick"]') as HTMLButtonElement).click() })
    expect(setSidekickVisible).toHaveBeenCalledWith('sidekick-1', false)
  })

  it('offers the show action while the current Sidekick pane is closed', async () => {
    const view = viewOf({ sidekickSessionId: 'sidekick-1', sidekickActivity: 'idle' })
    const { injected, setSidekickVisible } = injectedWith([])
    render(view, injected)
    const action = container.querySelector('[data-fusion-action="open-sidekick"]') as HTMLButtonElement
    expect(action.textContent).toBe(en.showSidekick)
    await act(async () => { action.click() })
    expect(setSidekickVisible).toHaveBeenCalledWith('sidekick-1', true)
  })

  it('shows the honest offline and archived notices without offering a write', () => {
    const view = viewOf({ sessionArchived: true, legalActions: ['status', 'stop'] })
    const { injected } = injectedWith([])
    render(view, injected, true, 'synchronizing')
    expect(container.querySelector('[data-fusion-offline-notice]')!.getAttribute('data-fusion-readiness')).toBe('synchronizing')
    expect(container.querySelector('[data-fusion-offline-notice]')!.textContent).toBe(en.syncingNotice)
    expect(container.querySelector('[data-fusion-archived-notice]')!.textContent).toBe(en.archivedNotice)
    expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
  })

  it('offers read-only history when no current Sidekick remains but history does', async () => {
    const view = viewOf({
      sidekickSessionId: null,
      sidekickHistory: [{ sessionId: 'old-1', batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }],
    })
    const { injected, openHistory } = injectedWith([
      { sessionId: 'lead-1', kind: 'fusionchat', contentId: 'not-an-address' },
    ])
    render(view, injected)
    const trigger = container.querySelector('[data-fusion-action="sidekick-history"]') as HTMLButtonElement
    expect(trigger.textContent).toBe(en.history)
    await act(async () => { trigger.click() })
    const item = document.querySelector('[role="menuitem"]') as HTMLButtonElement
    await act(async () => { item.click() })
    expect(openHistory).toHaveBeenCalledWith('old-1')
  })

  it('warns about a blocking queue decision with its occurrence identity', () => {
    const view = viewOf({
      phase: 'waiting-approval',
      taskDecision: {
        status: 'awaiting',
        blockingOccurrenceId: 'occurrence-7',
        kind: 'decision',
        prompt: 'choose',
        options: [],
        createdAt: '2026-12-13T00:00:00.000Z',
      } as never,
    })
    const { injected } = injectedWith([])
    render(view, injected)
    const warning = container.querySelector('[data-fusion-queue-warning]')!
    expect(warning.getAttribute('data-fusion-blocking-occurrence')).toBe('occurrence-7')
    expect(warning.textContent).toContain(en.queueWaitingTitle)
  })
})
