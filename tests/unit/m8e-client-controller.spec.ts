// @vitest-environment jsdom

/**
 * M8-E controller side effects (E-04).
 *
 * Display-only pending interactions are the one place the client publishes a
 * native warning dot. These tests bind deterministic Lead projections and drive
 * the reconcile pass: an approval and a Recovery question publish once, a
 * background list summary is read without opening a Session, a vanished
 * approval is withdrawn, and disposal releases every subscription. The
 * workspace and visibility helpers are exercised at their refusal edges too.
 *
 * @module tests/unit/m8e-client-controller
 */

import { describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import {
  applyWorkspaceAction,
  assertNeverAction,
  currentPreferences,
  historySelectionOf,
  historySelectionVersion,
  installPendingInteractions,
  installSidekickWorkspace,
  readLegacyAutoOpenSidekick,
  readPreferences,
  returnToCurrentSidekick,
  selectSidekickHistory,
  setSidekickVisible,
  subscribeHistorySelection,
  writePreferences,
  type FusionPendingDisplay,
  type SidekickWorkspaceEffects,
} from '../../packages/client/src/controller.ts'
import { fusionSidekickAddress, parseFusionSidekickAddress } from '../../packages/client/src/address.ts'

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

/** One approval the projection lists. */
const APPROVAL = {
  approvalId: 'approval-1',
  nativeRequestId: 'request-1',
  activationId: 'activation-1',
  toolName: 'bash',
  role: 'sidekick' as const,
  sessionId: 'sidekick-1',
  batchId: null,
  epoch: 1,
  title: 'approval',
  operationSummary: 'bash',
  summary: 'reason',
  observationToken: 'token',
  observationVersion: 4,
  decidable: true,
  state: 'pending' as const,
  createdAt: '2026-12-13T00:00:00.000Z',
}

/** One Recovery case the projection lists. */
const RECOVERY = {
  caseId: 'case-1',
  stateVersion: 3,
  phase: 'lead-active',
  convergence: 'uncertain',
  reasonCode: 'uncertain-outcome',
  summary: 'the sidekick stopped mid-operation',
  state: 'open',
  createdAt: '2026-12-13T00:00:00.000Z',
}

/** One observable source with a test push handle. */
interface Source<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  set(next: T): void
  listenerCount(): number
}

/** Build one observable source. */
function source<T>(initial: T): Source<T> {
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

/** One projection face over a Lead binding. */
interface ProjectionFace {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
  push(value: unknown): void
  listenerCount(): number
}

/** Build one projection face. */
function faceOf(initial: unknown = undefined): ProjectionFace {
  const listeners = new Set<() => void>()
  let value = initial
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
    listenerCount: () => listeners.size,
  }
}

/** One open right-Sidebar tab. */
interface FakeTab {
  readonly sessionId: string
  readonly tabId: string
  readonly kind: string
  readonly contentId: string
}

/** Fake client Session controller with bindings, faces and a list. */
function sessionsOf() {
  const bindings = new Map<string, {
    session: { projections: { faceOf(key: string): ProjectionFace | undefined } }
    ctx: { effect(callback: () => () => void): void }
    disposeScope(): void
  }>()
  const list = source<{ ids: string[]; byId: Record<string, { id: string; projectionValues?: Record<string, unknown> }> }>({ ids: [], byId: {} })
  return {
    sessions: {
      binding: (id: string) => bindings.get(String(id)),
      list: { getSnapshot: list.getSnapshot, subscribe: list.subscribe },
      refreshProjections: async () => undefined,
      subagentAddress: () => undefined,
    } as never,
    bind(id: string, faces: Record<string, ProjectionFace>, includeFaces = true): void {
      const disposers: (() => void)[] = []
      bindings.set(id, {
        session: { projections: { faceOf: (key: string) => includeFaces ? faces[key] : undefined } },
        ctx: { effect: (callback: () => () => void) => { disposers.push(callback()) } },
        disposeScope: () => { for (const dispose of disposers.splice(0)) dispose() },
      })
    },
    setIds(ids: readonly string[]): void { list.set({ ...list.getSnapshot(), ids: [...ids] }) },
    setSummary(id: string, projectionValues: Record<string, unknown> | undefined): void {
      const current = list.getSnapshot()
      const byId = { ...current.byId }
      if (projectionValues === undefined) delete byId[id]
      else byId[id] = { id, projectionValues }
      list.set({ ids: [...new Set([...current.ids, id])], byId })
    },
    list,
  }
}

/** Fake right-Sidebar store with controllable tabs, close refusals and mount target. */
function sidebarOf(mountedInitial: string | undefined) {
  const mounted = source<string | undefined>(mountedInitial)
  const openTabs = source<readonly FakeTab[]>([])
  const opened: string[] = []
  const closed: string[] = []
  const events: string[] = []
  const control = { failOpens: false, failCloses: false }
  let minted = 0
  return {
    mounted,
    openTabs,
    opened,
    closed,
    events,
    control,
    openResource(address: string): void {
      if (control.failOpens) throw new Error('sidebarRight: no session surface is mounted')
      opened.push(address)
      if (openTabs.getSnapshot().some(tab => tab.contentId === address)) return
      const parsed = parseFusionSidekickAddress(address)
      if (parsed === undefined) throw new Error('no tab type claims the address')
      minted += 1
      events.push('open:' + parsed.sidekickSessionId)
      openTabs.set([...openTabs.getSnapshot(), {
        sessionId: parsed.leadSessionId,
        tabId: 'tab-' + String(minted),
        kind: 'fusionchat',
        contentId: address,
      }])
    },
    close(tabId: string): void {
      if (control.failCloses) throw new Error('close refused')
      closed.push(tabId)
      events.push('close:' + tabId)
      openTabs.set(openTabs.getSnapshot().filter(tab => tab.tabId !== tabId))
    },
  }
}

let storage = new Map<string, string>()

/** Install a deterministic localStorage for the preference helpers. */
function installStorage(): void {
  storage = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value) },
    removeItem: (key: string) => { storage.delete(key) },
    clear: () => { storage.clear() },
  })
}

/** The pending-interaction publisher capture. */
function uiSessionOf() {
  const published: FusionPendingDisplay[] = []
  const priorities: number[] = []
  const disposed: string[] = []
  const acknowledgements = new Map<string, () => Promise<void>>()
  return {
    published,
    priorities,
    disposed,
    acknowledgements,
    uiSession: {
      registerPendingInteraction: (priority: (interaction: FusionPendingDisplay) => number) =>
        (interaction: FusionPendingDisplay, acknowledge: () => Promise<void>) => {
          priorities.push(priority(interaction))
          published.push(interaction)
          acknowledgements.set(interaction.key, acknowledge)
          return () => { disposed.push(interaction.key) }
        },
    },
  }
}

/** Compose the Cordis-shaped context the controller reads. */
function contextOf(sessions: ReturnType<typeof sessionsOf>, sidebar: ReturnType<typeof sidebarOf>) {
  const pending = uiSessionOf()
  return {
    ctx: {
      get: (name: string) => name === 'sessions' ? sessions.sessions : undefined,
      sidebarRight: sidebar,
      uiSession: pending.uiSession,
    } as never,
    pending,
  }
}

describe('M8-E display-only pending interactions (E-04)', () => {
  it('publishes an approval and a Recovery question from one bound Lead', async () => {
  expect.hasAssertions()
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    const face = faceOf(viewOf('lead-1', { approvals: [APPROVAL], recovery: RECOVERY }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installPendingInteractions(ctx)
    expect(pending.published.map(entry => entry.key)).toEqual([
      'fusion-approval:lead-1:approval-1',
      'fusion-recovery:lead-1:case-1',
    ])
    expect(pending.priorities).toEqual([-1, -2])
    expect(pending.published[0]).toMatchObject({
      kind: 'approval', sessionId: 'lead-1', approvalId: 'approval-1', recoveryCaseId: null, stateVersion: 1,
    })
    expect(pending.published[1]).toMatchObject({
      kind: 'question', approvalId: null, recoveryCaseId: 'case-1',
    })
    // The display-only acknowledgement never settles business state.
    await expect(pending.acknowledgements.get('fusion-approval:lead-1:approval-1')!()).resolves.toBeUndefined()
    dispose()
    expect(pending.disposed).toEqual([
      'fusion-approval:lead-1:approval-1',
      'fusion-recovery:lead-1:case-1',
    ])
    expect(sessions.list.listenerCount()).toBe(0)
  })

  it('withdraws an interaction when its projection no longer lists it', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    const face = faceOf(viewOf('lead-1', { approvals: [APPROVAL] }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installPendingInteractions(ctx)
    expect(pending.published).toHaveLength(1)
    face.push(viewOf('lead-1', { projectionRevision: 2, approvals: [] }))
    expect(pending.disposed).toEqual(['fusion-approval:lead-1:approval-1'])
    face.push(viewOf('lead-1', { projectionRevision: 3, approvals: [APPROVAL] }))
    expect(pending.published).toHaveLength(2)
    dispose()
  })

  it('announces a background Lead from the bounded list summary without opening it', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    const dispose = installPendingInteractions(ctx)
    // No binding: the summary is the only face the client already carries.
    sessions.setSummary('background-lead', {
      fusion: viewOf('background-lead', { approvals: [APPROVAL], recovery: RECOVERY }),
    })
    expect(pending.published.map(entry => entry.key)).toEqual([
      'fusion-approval:background-lead:approval-1',
      'fusion-recovery:background-lead:case-1',
    ])
    // A summary without a readable projection publishes nothing.
    sessions.setSummary('ordinary-lead', { fusion: { schemaVersion: 1 } })
    expect(pending.published).toHaveLength(2)
    dispose()
  })

  it('follows a bound Lead face and releases its subscription when the Lead leaves', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    const face = faceOf(viewOf('lead-1'))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installPendingInteractions(ctx)
    expect(face.listenerCount()).toBe(1)
    // A projection-only change (no Session-list change) still reconciles.
    face.push(viewOf('lead-1', { projectionRevision: 2, approvals: [APPROVAL] }))
    expect(pending.published).toHaveLength(1)
    // The Lead leaves the catalog: the reconcile subscription is released.
    sessions.setIds([])
    face.push(viewOf('lead-1', { projectionRevision: 3, approvals: [APPROVAL] }))
    expect(pending.published).toHaveLength(1)
    dispose()
  })

  it('ignores a Lead without a live binding and an absent projection', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    sessions.setIds(['unbound-lead'])
    sessions.bind('no-face-lead', {}, false)
    sessions.setIds(['unbound-lead', 'no-face-lead'])
    const dispose = installPendingInteractions(ctx)
    expect(pending.published).toEqual([])
    dispose()
    expect(pending.disposed).toEqual([])
  })
})

describe('M8-E workspace tab races (E-04)', () => {
  it('skips foreign tabs while following a new current Sidekick', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.openTabs.getSnapshot().map(tab => tab.tabId)).toEqual(['tab-1'])
    sidebar.openTabs.set([
      { sessionId: 'lead-2', tabId: 'foreign-lead', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-2', 'sidekick-9') },
      { sessionId: 'lead-1', tabId: 'foreign-kind', kind: 'other', contentId: 'dsh-resource://other/session/x?lead=lead-1' },
      { sessionId: 'lead-1', tabId: 'malformed', kind: 'fusionchat', contentId: 'not-an-address' },
      ...sidebar.openTabs.getSnapshot(),
    ])
    sidebar.events.length = 0
    face.push(viewOf('lead-1', { projectionRevision: 2, sidekickSessionId: 'sidekick-2', sidekickHistory: [{ sessionId: 'sidekick-1', batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }] }))
    // The documented follow order opens the newest view first, then retires
    // the stale tab; one ordered log catches a close-before-open regression.
    expect(sidebar.events).toEqual(['open:sidekick-2', 'close:tab-1'])
    expect(sidebar.opened.at(-1)).toBe(fusionSidekickAddress('lead-1', 'sidekick-2'))
    expect(sidebar.closed).toEqual(['tab-1'])
    dispose()
  })

  it('tolerates a tab that another actor closed before the controller acts', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    const snapshot = sidebar.openTabs.getSnapshot
    let reads = 0
    sidebar.openTabs.getSnapshot = () => {
      reads += 1
      return reads === 1 ? snapshot() : []
    }
    face.push(viewOf('lead-1', { projectionRevision: 2, sidekickSessionId: 'sidekick-2', sidekickHistory: [{ sessionId: 'sidekick-1', batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }] }))
    // The follow action opened the new current view, then found the stale tab
    // already gone and closed nothing. The next pass sees no pane at all, which
    // is the native "user closed it" observation.
    expect(sidebar.opened.at(-1)).toBe(fusionSidekickAddress('lead-1', 'sidekick-2'))
    expect(sidebar.closed).toEqual([])
    expect(readPreferences().visibility['lead-1']).toBe(false)
    dispose()
  })

  it('tolerates a stale tab that vanished before the programmatic close', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    const snapshot = sidebar.openTabs.getSnapshot
    let reads = 0
    sidebar.openTabs.getSnapshot = () => {
      reads += 1
      return reads === 1 ? snapshot() : []
    }
    face.push(viewOf('lead-1', { projectionRevision: 2, sidekickSessionId: null, sidekickHistory: [{ sessionId: 'sidekick-1', batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }] }))
    expect(sidebar.closed).toEqual([])
    // No current Sidekick means no user-close preference is inferred.
    expect(readPreferences().visibility).toEqual({})
    dispose()
  })

  it('does not close a hidden pane that belongs to another on-screen Lead', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-2')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sidebar.openTabs.set([
      { sessionId: 'lead-1', tabId: 'tab-1', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-1', 'sidekick-1') },
    ])
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', false)).toBe(false)
    expect(sidebar.closed).toEqual([])
    expect(readPreferences().visibility['lead-1']).toBe(false)
  })

  it('keeps one retry timer when a refused open re-enters the reconcile pass', () => {
  expect.hasAssertions()
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    sidebar.control.failOpens = true
    const open = sidebar.openResource
    let attempts = 0
    let republished = false
    sidebar.openResource = (address: string) => {
      attempts += 1
      try {
        open(address)
      } finally {
        // The native column republishes its mount state once while the open was refused.
        if (!republished) {
          republished = true
          sidebar.mounted.set('lead-1')
        }
      }
    }
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(attempts).toBe(2)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)
    dispose()
    vi.useRealTimers()
    warn.mockRestore()
  })
})

describe('M8-E workspace refusal edges (E-04)', () => {
  it('skips tabs of another Lead, another kind and a malformed address', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sidebar.openTabs.set([
      { sessionId: 'lead-2', tabId: 't1', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-2', 'sidekick-2') },
      { sessionId: 'lead-1', tabId: 't2', kind: 'other', contentId: 'dsh-resource://other/session/x?lead=lead-1' },
      { sessionId: 'lead-1', tabId: 't3', kind: 'fusionchat', contentId: 'not-an-address' },
    ])
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    // No readable Fusion tab belongs to this Lead, so the current view opens.
    expect(sidebar.opened).toEqual([fusionSidekickAddress('lead-1', 'sidekick-1')])
    dispose()
  })

  it('retires a pane whose Lead left the Fusion domain and a Lead that left the catalog', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.openTabs.getSnapshot()).toHaveLength(1)
    // The Lead stops presenting itself as Fusion: its pane and selection go.
    face.push(viewOf('lead-1', { projectionRevision: 2, present: false }))
    expect(sidebar.openTabs.getSnapshot()).toEqual([])
    face.push(viewOf('lead-1', { projectionRevision: 3, sidekickSessionId: 'sidekick-1' }))
    // The Lead leaves the catalog entirely: the controller forgets its
    // transient navigation and leaves the detached pane to its native owner.
    sessions.setIds([])
    expect(sidebar.openTabs.getSnapshot()).toHaveLength(1)
    face.push(viewOf('lead-1', { projectionRevision: 4, sidekickSessionId: 'sidekick-2' }))
    expect(sidebar.opened).toHaveLength(2)
    dispose()
  })

  it('tracks a binding without a fusion face as an empty store', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sessions.bind('lead-1', {}, false)
    sessions.setIds(['lead-1'])
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toEqual([])
    dispose()
  })

  it('warns once and stops retrying after the bounded attempt count', () => {
  expect.hasAssertions()
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const face = faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' }))
    sessions.bind('lead-1', { fusion: face })
    sessions.setIds(['lead-1'])
    sidebar.control.failOpens = true
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(warn).toHaveBeenCalledTimes(1)
    for (let tick = 0; tick < 25; tick += 1) vi.advanceTimersByTime(400)
    // The warning is per Lead, not per attempt; the timer stops at the cap.
    expect(warn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    dispose()
    warn.mockRestore()
    vi.useRealTimers()
  })

  it('records the preference and closes the tab through the show/hide surface', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sidebar.openTabs.set([
      { sessionId: 'lead-1', tabId: 'tab-1', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-1', 'sidekick-1') },
    ])
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', true)).toBe(true)
    expect(readPreferences().visibility['lead-1']).toBe(true)
    expect(sidebar.opened).toContain(fusionSidekickAddress('lead-1', 'sidekick-1'))
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', false)).toBe(false)
    expect(readPreferences().visibility['lead-1']).toBe(false)
    expect(sidebar.closed).toEqual(['tab-1'])
    // Without a mounted Lead nothing opens, but the explicit preference stands.
    sidebar.mounted.set(undefined)
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', true)).toBe(false)
    expect(readPreferences().visibility['lead-1']).toBe(true)
    // A refused close still records "hidden".
    sidebar.mounted.set('lead-1')
    sidebar.openTabs.set([
      { sessionId: 'lead-1', tabId: 'tab-2', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-1', 'sidekick-1') },
    ])
    sidebar.control.failCloses = true
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', false)).toBe(false)
    expect(readPreferences().visibility['lead-1']).toBe(false)
    // A refused open reports the requested state as not achieved.
    sidebar.control.failOpens = true
    expect(setSidekickVisible(ctx, 'lead-1', 'sidekick-1', true)).toBe(false)
  })

  it('notifies history subscribers when hiding drops a history selection', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sidebar.openTabs.set([
      { sessionId: 'lead-1', tabId: 'tab-old', kind: 'fusionchat', contentId: fusionSidekickAddress('lead-1', 'old') },
    ])
    expect(selectSidekickHistory(ctx, 'lead-1', 'old')).toBe(true)
    expect(historySelectionOf('lead-1')).toBe('old')
    let notifications = 0
    const stop = subscribeHistorySelection(() => { notifications += 1 })
    setSidekickVisible(ctx, 'lead-1', 'old', false)
    expect(notifications).toBe(1)
    stop()
    writePreferences({ visibility: {} })
    expect(currentPreferences().visibility).toEqual({})
  })

  it('drops a history selection when the tab cannot be opened', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    sidebar.control.failOpens = true
    let notifications = 0
    const stop = subscribeHistorySelection(() => { notifications += 1 })
    expect(selectSidekickHistory(ctx, 'lead-1', 'old')).toBe(false)
    expect(historySelectionOf('lead-1')).toBeNull()
    expect(notifications).toBe(1)
    stop()
  })

  it('returns from history only for the mounted Lead and records the explicit preference', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-2')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    expect(selectSidekickHistory(ctx, 'lead-1', 'old')).toBe(false)
    expect(setSidekickVisible(ctx, 'lead-1', 'current', true)).toBe(false)
    expect(readPreferences().visibility['lead-1']).toBe(true)
  })
})


describe('M8-E layout preference edge inputs (E-04)', () => {
  it('treats every unreadable stored preference as absent', () => {
    installStorage()
    storage.set('dsh-fusion-preset.preferences.v1', '{not json')
    expect(readPreferences().visibility).toEqual({})
    expect(readLegacyAutoOpenSidekick()).toBeUndefined()
    storage.set('dsh-fusion-preset.preferences.v1', JSON.stringify(['array']))
    expect(readPreferences().visibility).toEqual({})
    expect(readLegacyAutoOpenSidekick()).toBeUndefined()
    storage.set('dsh-fusion-preset.preferences.v1', JSON.stringify({ autoOpenSidekick: 'yes', visibility: { 'lead-1': 'yes', 'lead-2': false } }))
    expect(readLegacyAutoOpenSidekick()).toBeUndefined()
    expect(readPreferences().visibility).toEqual({ 'lead-2': false })
    storage.set('dsh-fusion-preset.preferences.v1', JSON.stringify({ visibility: ['array'] }))
    expect(readPreferences().visibility).toEqual({})
    storage.set('dsh-fusion-preset.sidekick-visible.v1', '{not json')
    expect(readPreferences().visibility).toEqual({})
    storage.set('dsh-fusion-preset.sidekick-visible.v1', JSON.stringify(['array']))
    expect(readPreferences().visibility).toEqual({})
    storage.set('dsh-fusion-preset.sidekick-visible.v1', JSON.stringify({ 'lead-1': 'yes', 'lead-2': true }))
    expect(readPreferences().visibility).toEqual({ 'lead-2': true })
  })

  it('keeps the in-memory preference when the browser forbids storage', () => {
    installStorage()
    const forbidden = {
      getItem: () => { throw new Error('storage disabled') },
      setItem: () => { throw new Error('storage disabled') },
    }
    vi.stubGlobal('localStorage', forbidden)
    expect(readPreferences().visibility).toEqual({})
    expect(readLegacyAutoOpenSidekick()).toBeUndefined()
    expect(() => writePreferences({ visibility: { 'lead-1': true } })).not.toThrow()
  })

  it('reads a monotonic history selection version', () => {
    installStorage()
    const before = historySelectionVersion()
    const stop = subscribeHistorySelection(() => undefined)
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    expect(selectSidekickHistory(ctx, 'lead-1', 'old')).toBe(true)
    expect(historySelectionVersion()).toBe(before + 1)
    stop()
  })

  it('drops the selection and records the preference even when the open is refused', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    expect(selectSidekickHistory(ctx, 'lead-1', 'old')).toBe(true)
    let notifications = 0
    const stop = subscribeHistorySelection(() => { notifications += 1 })
    sidebar.control.failOpens = true
    expect(returnToCurrentSidekick(ctx, 'lead-1', 'current')).toBe(false)
    expect(historySelectionOf('lead-1')).toBeNull()
    expect(readPreferences().visibility['lead-1']).toBe(true)
    expect(notifications).toBe(1)
    // A missing current identity only clears the selection.
    expect(returnToCurrentSidekick(ctx, 'lead-1', null)).toBe(false)
    stop()
  })
})

describe('M8-E pending interaction projection edges (E-04)', () => {
  it('ignores a summary without a projection and a non-present view', () => {
    installStorage()
    const sessions = sessionsOf()
    const sidebar = sidebarOf('lead-1')
    const { ctx, pending } = contextOf(sessions, sidebar)
    const dispose = installPendingInteractions(ctx)
    sessions.setSummary('ordinary-lead', {})
    sessions.setSummary('empty-view-lead', { fusion: viewOf('empty-view-lead', { present: false, approvals: [APPROVAL] }) })
    expect(pending.published).toEqual([])
    dispose()
  })
})


describe('M8-E closed workspace action union (E-04)', () => {
  it('throws the documented contract for an action outside the union', () => {
    expect.hasAssertions()
    const effects: SidekickWorkspaceEffects = {
      openCurrent: vi.fn(),
      tabShowing: vi.fn(() => undefined),
      closeTab: vi.fn(),
      dropSelection: vi.fn(),
      recordUserClosed: vi.fn(),
    }
    expect(() => assertNeverAction({ kind: 'not-an-action' } as never))
      .toThrow('dsh-fusion-preset: unhandled workspace action: {"kind":"not-an-action"}')
    expect(() => applyWorkspaceAction('lead-1', { kind: 'not-an-action' } as never, effects))
      .toThrow('dsh-fusion-preset: unhandled workspace action')
    expect(effects.openCurrent).not.toHaveBeenCalled()
    expect(effects.dropSelection).not.toHaveBeenCalled()
  })
})

describe('M8-E workspace defensive arms (E-04)', () => {
  it('skips a Lead whose binding disappears between the two reads', () => {
    expect.hasAssertions()
    installStorage()
    const sessions = sessionsOf()
    sessions.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' })) })
    sessions.setIds(['lead-1'])
    const live = sessions.sessions as unknown as { binding(id: string): unknown }
    let calls = 0
    const flaky = {
      ...(sessions.sessions as object),
      binding: (id: string) => {
        calls += 1
        return calls === 1 ? live.binding(id) : undefined
      },
    }
    const sidebar = sidebarOf('lead-1')
    const ctx = { get: (name: string) => name === 'sessions' ? flaky : undefined, sidebarRight: sidebar } as never
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(calls).toBeGreaterThanOrEqual(2)
    expect(sidebar.opened).toEqual([])
    dispose()
  })

  it('ignores a late source notification after disposal', () => {
    expect.hasAssertions()
    installStorage()
    const sessions = sessionsOf()
    sessions.bind('lead-1', { fusion: faceOf(viewOf('lead-1', { sidekickSessionId: 'sidekick-1' })) })
    sessions.setIds(['lead-1'])
    const sidebar = sidebarOf('lead-1')
    let late: (() => void) | undefined
    sidebar.mounted.subscribe = (listener: () => void) => {
      late = listener
      return () => undefined
    }
    const ctx = { get: (name: string) => name === 'sessions' ? sessions.sessions : undefined, sidebarRight: sidebar } as never
    const dispose = installSidekickWorkspace(ctx, () => true)
    expect(sidebar.opened).toHaveLength(1)
    dispose()
    const opened = sidebar.opened.length
    const closed = sidebar.closed.length
    const visibility = readPreferences().visibility
    expect(late).toBeTypeOf('function')
    expect(() => { late!() }).not.toThrow()
    expect(sidebar.opened).toHaveLength(opened)
    expect(sidebar.closed).toHaveLength(closed)
    expect(readPreferences().visibility).toEqual(visibility)
  })
})
