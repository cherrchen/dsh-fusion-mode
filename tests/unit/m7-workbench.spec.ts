/**
 * Sidekick workbench lifecycle and single display-preference source (E1).
 *
 * The workbench decision table is pure: the tests drive it with one observed
 * workspace state and read the navigation action, so the browser-free rules
 * (follow, history, programmatic close, user close) are proven without a DOM.
 * The controller lifecycle is then exercised with deterministic fakes of the
 * native Session list, binding, projection face and right-Sidebar store: a
 * replaced native binding must not let the old store drive the workspace, a
 * vanished Sidekick closes its pane without writing a preference, a native user
 * close records one, and disposal releases every subscription, the retry timer
 * and the transient history selection.
 *
 * @module tests/unit/m7-workbench
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import {
  historySelectionOf,
  installSidekickWorkspace,
  nextWorkspaceAction,
  readLegacyAutoOpenSidekick,
  readPreferences,
  resolveAutoOpenPreference,
  returnToCurrentSidekick,
  selectSidekickHistory,
  setSidekickVisible,
  subscribeHistorySelection,
  writePreferences,
  type SidekickWorkspaceState,
} from '../../packages/client/src/controller.ts'
import { fusionSidekickAddress, parseFusionSidekickAddress } from '../../packages/client/src/address.ts'

/** Browser storage key the workbench persists layout preferences under. */
const PREFERENCES_KEY = 'dsh-fusion-preset.preferences.v1'

/** Browser storage key of the retired per-Lead visibility map. */
const LEGACY_VISIBILITY_KEY = 'dsh-fusion-preset.sidekick-visible.v1'

/** One deterministic observable with a test push handle. */
interface FakeObservable<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  set(next: T): void
  listenerCount(): number
}

/**
 * Build one observable store the controller can subscribe to.
 * @param initial - first snapshot value.
 * @returns the observable and its test push handle.
 */
function observable<T>(initial: T): FakeObservable<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: T): void {
      value = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

/** One open right-Sidebar tab of the fakes. */
interface FakeTab {
  readonly sessionId: string
  readonly tabId: string
  readonly kind: string
  readonly contentId: string
}

/** Build a valid projection value with only the fields a workspace test needs. */
function projectionView(leadSessionId: string, overrides: {
  readonly current?: string | null
  readonly history?: readonly { readonly id: string; readonly state?: 'created' | 'live' | 'retained' | 'ended' }[]
  readonly present?: boolean
  readonly version?: number
} = {}): FusionProjectionView {
  const current = overrides.current ?? null
  const version = overrides.version ?? 1
  return {
    schemaVersion: 2,
    present: overrides.present ?? true,
    leadSessionId,
    projectionRevision: version,
    stateVersion: version,
    phase: 'lead-active',
    convergence: 'settled',
    stopRequested: false,
    pauseRequested: false,
    sessionArchived: false,
    epoch: 1,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: current,
    activationId: current === null ? null : 'activation-1',
    sidekickHistory: (overrides.history ?? []).map((entry, index) => ({
      sessionId: entry.id,
      batchId: 'batch-' + String(index),
      state: entry.state ?? 'ended',
      boundAt: new Date(0).toISOString(),
      endedAt: null,
    })),
    leadActivity: 'idle',
    sidekickActivity: current === null ? null : 'idle',
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: [],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: new Date(0).toISOString(),
  }
}

/** One fake native Session binding and its projection face. */
interface FakeBinding {
  readonly sessionId: string
  readonly session: { readonly projections: { faceOf(key: string): FakeObservable<unknown> | undefined } }
  readonly ctx: { effect(execute: () => () => void): void }
  readonly disposers: (() => void)[]
}

/** Build one fake binding over a controllable projection face. */
function bindingOf(leadSessionId: string, face: FakeObservable<unknown>): FakeBinding {
  const disposers: (() => void)[] = []
  return {
    sessionId: leadSessionId,
    session: { projections: { faceOf: (key: string) => key === 'fusion' ? face : undefined } },
    ctx: { effect: (execute: () => () => void) => { disposers.push(execute()) } },
    disposers,
  }
}

/** Fake client Session controller: a list plus one binding per Lead. */
function sessionsOf() {
  const bindings = new Map<string, FakeBinding>()
  const list = observable<{ ids: string[]; byId: Record<string, never> }>({ ids: [], byId: {} })
  return {
    list,
    binding: (id: string) => bindings.get(String(id)),
    bind(lead: string, face: FakeObservable<unknown>): FakeBinding {
      const binding = bindingOf(lead, face)
      bindings.set(lead, binding)
      return binding
    },
    unbind(lead: string): void { bindings.delete(lead) },
    setIds(ids: readonly string[]): void { list.set({ ids: [...ids], byId: {} }) },
  }
}

/** Fake right-Sidebar face with an open-tab inventory and a mounted Session. */
function sidebarOf(mountedInitial: string | undefined) {
  const mounted = observable<string | undefined>(mountedInitial)
  const openTabs = observable<readonly FakeTab[]>([])
  const opened: string[] = []
  const closed: string[] = []
  const control = { failOpens: false }
  let minted = 0
  return {
    mounted,
    openTabs,
    opened,
    closed,
    control,
    /** Open a resource address, minting one tab per distinct address. */
    openResource(address: string): void {
      if (control.failOpens) throw new Error('sidebarRight: no session surface is mounted')
      opened.push(address)
      if (openTabs.getSnapshot().some(tab => tab.contentId === address)) return
      const parsed = parseFusionSidekickAddress(address)
      if (parsed === undefined) throw new Error('sidebarRight: no registered tab type claims "' + address + '"')
      minted += 1
      openTabs.set([...openTabs.getSnapshot(), {
        sessionId: parsed.leadSessionId,
        tabId: 'tab-' + String(minted),
        kind: 'fusionchat',
        contentId: address,
      }])
    },
    /** Close one tab by id, as the native column does. */
    close(tabId: string): void {
      closed.push(tabId)
      openTabs.set(openTabs.getSnapshot().filter(tab => tab.tabId !== tabId))
    },
  }
}

/** Compose the fake Cordis client context the workspace controller reads. */
function contextOf(sessions: ReturnType<typeof sessionsOf>, sidebar: ReturnType<typeof sidebarOf>): never {
  return {
    get: (name: string) => name === 'sessions' ? sessions : undefined,
    sidebarRight: sidebar,
  } as never
}

/** One observed workspace state with product defaults. */
function workspaceState(overrides: Partial<SidekickWorkspaceState> = {}): SidekickWorkspaceState {
  return {
    mounted: true,
    currentSidekickId: null,
    history: [],
    openSidekickIds: [],
    wasOpen: false,
    selectedHistoryId: null,
    openedAsCurrent: [],
    preference: undefined,
    autoOpen: true,
    legacyAutoOpen: undefined,
    closedByController: false,
    ...overrides,
  }
}

let storage: Map<string, string>

beforeEach(() => {
  storage = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value) },
    removeItem: (key: string) => { storage.delete(key) },
    clear: () => { storage.clear() },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Sidekick workspace decision table (E1)', () => {
  it('does nothing before the first Sidekick exists', () => {
    expect(nextWorkspaceAction(workspaceState())).toEqual({ kind: 'idle' })
  })

  it('opens the first Sidekick when the native setting allows it and no preference exists', () => {
    expect(nextWorkspaceAction(workspaceState({ currentSidekickId: 'sidekick-1' })))
      .toEqual({ kind: 'open-current', sidekickId: 'sidekick-1' })
  })

  it('does not open the first Sidekick when the native setting is off', () => {
    expect(nextWorkspaceAction(workspaceState({ currentSidekickId: 'sidekick-1', autoOpen: false })))
      .toEqual({ kind: 'idle' })
  })

  it('does not auto-open after an explicit per-Lead close preference', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-1',
      openedAsCurrent: ['sidekick-1'],
      preference: false,
    }))).toEqual({ kind: 'idle' })
  })

  it('never opens a pane for a Lead that is not on screen', () => {
    expect(nextWorkspaceAction(workspaceState({ currentSidekickId: 'sidekick-1', mounted: false })))
      .toEqual({ kind: 'idle' })
  })

  it('never lets the retired legacy global open or block a pane', () => {
    expect(nextWorkspaceAction(workspaceState({ currentSidekickId: 'sidekick-1', legacyAutoOpen: false })))
      .toEqual({ kind: 'open-current', sidekickId: 'sidekick-1' })
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-1',
      autoOpen: false,
      legacyAutoOpen: true,
    }))).toEqual({ kind: 'idle' })
  })

  it('follows a new current Sidekick over a stale auto-opened view', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-2',
      openSidekickIds: ['sidekick-1'],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'follow', sidekickId: 'sidekick-2', retireSidekickId: 'sidekick-1' })
  })

  it('keeps the pane while it still shows the current Sidekick', () => {
    // Same-batch Session resume and the Lead-acceptance wait both keep the same
    // current identity and must not touch the pane.
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-1',
      openSidekickIds: ['sidekick-1'],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'idle' })
  })

  it('never steals a history selection for a newer Sidekick', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-2',
      history: ['sidekick-1'],
      openSidekickIds: ['sidekick-1'],
      selectedHistoryId: 'sidekick-1',
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'idle' })
  })

  it('closes the Fusion tab programmatically when the current Sidekick disappears', () => {
    // A batch acceptance or abandonment clears the current identity; the stale
    // view is closed without becoming a user preference.
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: null,
      history: ['sidekick-1'],
      openSidekickIds: ['sidekick-1'],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'close-tab', sidekickId: 'sidekick-1' })
  })

  it('records a user close only while a current Sidekick still exists', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-1',
      openSidekickIds: [],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'record-user-close' })
    // A background Lead's tab inventory can change without the user closing
    // anything; only the on-screen Lead can experience a native tab close.
    expect(nextWorkspaceAction(workspaceState({
      mounted: false,
      currentSidekickId: 'sidekick-1',
      openSidekickIds: [],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
    }))).toEqual({ kind: 'idle' })
  })

  it('does not mistake a programmatic close for a user close', () => {
    const base = workspaceState({
      currentSidekickId: 'sidekick-1',
      openSidekickIds: [],
      openedAsCurrent: ['sidekick-1'],
      wasOpen: true,
      closedByController: true,
    })
    // The identity was already opened as the current view, so the settled pass
    // is idle rather than a preference write.
    expect(nextWorkspaceAction(base)).toEqual({ kind: 'idle' })
    // A binding replacement drops the memory, so the normal first-open rule wins.
    expect(nextWorkspaceAction({ ...base, openedAsCurrent: [] }))
      .toEqual({ kind: 'open-current', sidekickId: 'sidekick-1' })
  })

  it('drops a history selection whose identity or pane is gone', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-2',
      history: [],
      openSidekickIds: ['sidekick-1'],
      selectedHistoryId: 'sidekick-1',
    }))).toEqual({ kind: 'drop-history' })
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-2',
      history: ['sidekick-1'],
      openSidekickIds: [],
      selectedHistoryId: 'sidekick-1',
    }))).toEqual({ kind: 'drop-history' })
  })

  it('drops a selection that points at the current Sidekick', () => {
    expect(nextWorkspaceAction(workspaceState({
      currentSidekickId: 'sidekick-1',
      history: ['sidekick-1'],
      openSidekickIds: ['sidekick-1'],
      selectedHistoryId: 'sidekick-1',
    }))).toEqual({ kind: 'drop-history' })
  })
})

describe('workbench preference sources (E1)', () => {
  it('lets the native setting decide and never the retired legacy value', () => {
    expect(resolveAutoOpenPreference({ nativeAutoOpen: true, leadPreference: undefined, legacyAutoOpen: false })).toBe(true)
    expect(resolveAutoOpenPreference({ nativeAutoOpen: false, leadPreference: undefined, legacyAutoOpen: true })).toBe(false)
  })

  it('lets an explicit per-Lead preference override the native setting', () => {
    expect(resolveAutoOpenPreference({ nativeAutoOpen: true, leadPreference: false, legacyAutoOpen: undefined })).toBe(false)
    expect(resolveAutoOpenPreference({ nativeAutoOpen: false, leadPreference: true, legacyAutoOpen: undefined })).toBe(true)
  })

  it('reads the legacy global for a one-time migration but keeps the native setting authoritative', () => {
    storage.set(PREFERENCES_KEY, JSON.stringify({ autoOpenSidekick: false }))
    const legacy = readLegacyAutoOpenSidekick()
    const preferences = readPreferences()
    expect(legacy).toBe(false)
    expect(preferences.visibility).toEqual({})
    // The native setting still wins even though the retired value disagrees.
    expect(resolveAutoOpenPreference({
      nativeAutoOpen: true,
      leadPreference: preferences.visibility['lead-1'],
      legacyAutoOpen: legacy,
    })).toBe(true)
  })

  it('persists the per-Lead visibility only and retires the global field', () => {
    storage.set(PREFERENCES_KEY, JSON.stringify({ autoOpenSidekick: false, visibility: { 'lead-1': true } }))
    writePreferences({ visibility: { 'lead-2': false } })
    expect(JSON.parse(storage.get(PREFERENCES_KEY) ?? '{}')).toEqual({ visibility: { 'lead-2': false } })
    expect(readLegacyAutoOpenSidekick()).toBeUndefined()
    expect(readPreferences().visibility).toEqual({ 'lead-2': false })
  })

  it('migrates the legacy per-Lead visibility map on read', () => {
    storage.set(LEGACY_VISIBILITY_KEY, JSON.stringify({ 'lead-9': false }))
    expect(readPreferences().visibility).toEqual({ 'lead-9': false })
  })
})

describe('history navigation (E1)', () => {
  it('opens a historical Sidekick read-only and returns to the current one', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    expect(selectSidekickHistory(ctx, 'lead-1', 'sidekick-0')).toBe(true)
    expect(historySelectionOf('lead-1')).toBe('sidekick-0')
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-0')])
    expect(returnToCurrentSidekick(ctx, 'lead-1', 'sidekick-1')).toBe(true)
    expect(historySelectionOf('lead-1')).toBeNull()
    expect(sidebar.opened).toEqual([
      fusionSidekickAddress('lead-1', 'sidekick-0'),
      fusionSidekickAddress('lead-1', 'sidekick-1'),
    ])
    expect(readPreferences().visibility['lead-1']).toBe(true)
  })

  it('refuses history navigation while the Lead is not on screen', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-2')
    const ctx = contextOf(sessions, sidebar)
    expect(selectSidekickHistory(ctx, 'lead-1', 'sidekick-0')).toBe(false)
    expect(historySelectionOf('lead-1')).toBeNull()
    expect(sidebar.opened).toEqual([])
    expect(returnToCurrentSidekick(ctx, 'lead-1', 'sidekick-1')).toBe(false)
    expect(historySelectionOf('lead-1')).toBeNull()
  })
})

describe('Sidekick workspace lifecycle (E1)', () => {
  it('opens the first Sidekick from the native setting, not from the retired browser value', () => {
    // A stale browser value says "off"; the native setting is the authority.
    storage.set(PREFERENCES_KEY, JSON.stringify({ autoOpenSidekick: false }))
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1'))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    let nativeAutoOpen = false
    const dispose = installSidekickWorkspace(ctx, () => nativeAutoOpen)
    face.set(projectionView('lead-1', { current: 'sidekick-1', version: 2 }))
    expect(sidebar.opened).toEqual([])
    nativeAutoOpen = true
    face.set(projectionView('lead-1', { current: 'sidekick-1', version: 3 }))
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-1')])
    dispose()
    expect(historySelectionOf('lead-1')).toBeNull()
  })

  it('does not close the pane when a different Lead is on screen', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-1')])
    // A different Session comes on screen; the current identity stays current.
    sidebar.mounted.set('lead-2')
    expect(sidebar.closed).toEqual([])
    expect(sidebar.openTabs.getSnapshot()).toHaveLength(1)
    dispose()
  })

  it('follows a new current Sidekick over a stale auto-opened view', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    face.set(projectionView('lead-1', { current: 'sidekick-2', history: [{ id: 'sidekick-1' }], version: 2 }))
    expect(sidebar.opened).toEqual([
      fusionSidekickAddress('lead-1', 'sidekick-1'),
      fusionSidekickAddress('lead-1', 'sidekick-2'),
    ])
    expect(sidebar.closed).toHaveLength(1)
    expect(sidebar.openTabs.getSnapshot().map(tab => parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId))
      .toEqual(['sidekick-2'])
    dispose()
  })

  it('closes the pane programmatically when the current Sidekick disappears', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-1')])
    face.set(projectionView('lead-1', { current: null, history: [{ id: 'sidekick-1' }], version: 2 }))
    expect(sidebar.closed).toHaveLength(1)
    expect(sidebar.openTabs.getSnapshot()).toEqual([])
    // The programmatic close is not a user preference write.
    expect(readPreferences().visibility).toEqual({})
    expect(storage.has(PREFERENCES_KEY)).toBe(false)
    dispose()
  })

  it('records a native user close and keeps the next batch closed', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toHaveLength(1)
    // The native column closes the tab; the controller did not issue that close.
    sidebar.openTabs.set([])
    expect(readPreferences().visibility['lead-1']).toBe(false)
    // A new batch does not steal back a pane the user closed.
    face.set(projectionView('lead-1', { current: 'sidekick-2', history: [{ id: 'sidekick-1' }], version: 2 }))
    expect(sidebar.opened).toHaveLength(1)
    // An explicit show still works and records the preference again.
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-2', true)).toBe(true)
    expect(readPreferences().visibility['lead-1']).toBe(true)
    dispose()
  })

  it('tracks a replaced native binding instead of the old store', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const firstFace = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', firstFace)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-1')])
    // The native generation behind the Lead is replaced: same id, new binding.
    const secondFace = observable<unknown>(projectionView('lead-1', { current: 'sidekick-2', version: 1 }))
    sessions.bind('lead-1', secondFace)
    sessions.setIds(['lead-1'])
    expect(sidebar.closed).toHaveLength(1)
    expect(sidebar.opened).toEqual([
      fusionSidekickAddress('lead-1', 'sidekick-1'),
      fusionSidekickAddress('lead-1', 'sidekick-2'),
    ])
    // The detached store cannot drive the workspace any more.
    const openedBeforeStalePush = sidebar.opened.length
    firstFace.set(projectionView('lead-1', { current: 'sidekick-9', version: 2 }))
    expect(sidebar.opened).toHaveLength(openedBeforeStalePush)
    expect(sidebar.openTabs.getSnapshot().map(tab => parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId))
      .toEqual(['sidekick-2'])
    dispose()
  })

  it('retires a detached pane only when its Lead is on screen and follows the new binding on return', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const firstFace = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', firstFace)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toHaveLength(1)
    // Another Session is on screen while the binding is replaced.
    sidebar.mounted.set('lead-2')
    const secondFace = observable<unknown>(projectionView('lead-1', { current: 'sidekick-2', version: 1 }))
    sessions.bind('lead-1', secondFace)
    sessions.setIds(['lead-1'])
    expect(sidebar.closed).toEqual([])
    expect(sidebar.openTabs.getSnapshot()).toHaveLength(1)
    // Returning to the Lead swaps the stale pane for the new current view.
    sidebar.mounted.set('lead-1')
    expect(sidebar.closed).toHaveLength(1)
    expect(sidebar.openTabs.getSnapshot().map(tab => parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId))
      .toEqual(['sidekick-2'])
    dispose()
  })

  it('drops a history selection when its binding disappears', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', {
      current: 'sidekick-1',
      history: [{ id: 'sidekick-0' }],
      version: 1,
    }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(selectSidekickHistory(ctx, 'lead-1', 'sidekick-0')).toBe(true)
    expect(historySelectionOf('lead-1')).toBe('sidekick-0')
    sessions.unbind('lead-1')
    sessions.setIds(['lead-1'])
    expect(historySelectionOf('lead-1')).toBeNull()
    dispose()
  })

  it('drops a history selection whose identity left the bounded history', () => {
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', {
      current: 'sidekick-1',
      history: [{ id: 'sidekick-0' }],
      version: 1,
    }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(selectSidekickHistory(ctx, 'lead-1', 'sidekick-0')).toBe(true)
    expect(historySelectionOf('lead-1')).toBe('sidekick-0')
    // The bounded history no longer carries the selected identity.
    face.set(projectionView('lead-1', { current: 'sidekick-1', version: 2 }))
    expect(historySelectionOf('lead-1')).toBeNull()
    dispose()
  })

  it('releases the retry timer, every subscription and every history selection on dispose', () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = contextOf(sessions, sidebar)
    const face = observable<unknown>(projectionView('lead-1', { current: 'sidekick-1', version: 1 }))
    sessions.bind('lead-1', face)
    sessions.setIds(['lead-1'])
    // A refused first open arms the bounded retry timer.
    sidebar.control.failOpens = true
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
    // The on-screen store is minted, and the current Sidekick opens.
    sidebar.control.failOpens = false
    face.set(projectionView('lead-1', { current: 'sidekick-1', version: 2 }))
    expect(sidebar.opened).toHaveLength(1)
    // The user reads a historical Sidekick.
    face.set(projectionView('lead-1', { current: 'sidekick-1', history: [{ id: 'sidekick-0' }], version: 3 }))
    expect(selectSidekickHistory(ctx, 'lead-1', 'sidekick-0')).toBe(true)
    expect(historySelectionOf('lead-1')).toBe('sidekick-0')
    let historyNotifications = 0
    const stopHistory = subscribeHistorySelection(() => { historyNotifications += 1 })
    expect(sessions.list.listenerCount()).toBe(1)
    expect(sidebar.mounted.listenerCount()).toBe(1)
    expect(sidebar.openTabs.listenerCount()).toBe(1)
    dispose()
    expect(vi.getTimerCount()).toBe(0)
    expect(sessions.list.listenerCount()).toBe(0)
    expect(sidebar.mounted.listenerCount()).toBe(0)
    expect(sidebar.openTabs.listenerCount()).toBe(0)
    expect(historySelectionOf('lead-1')).toBeNull()
    expect(historyNotifications).toBeGreaterThan(0)
    // No reconcile runs after disposal, even when every watched source changes.
    const openedBeforeDispose = sidebar.opened.length
    const closedBeforeDispose = sidebar.closed.length
    face.set(projectionView('lead-1', { current: 'sidekick-7', version: 4 }))
    sessions.setIds(['lead-1', 'lead-2'])
    sidebar.mounted.set('lead-2')
    vi.runAllTimers()
    expect(sidebar.opened).toHaveLength(openedBeforeDispose)
    expect(sidebar.closed).toHaveLength(closedBeforeDispose)
    expect(() => { dispose() }).not.toThrow()
    stopHistory()
  })
})
