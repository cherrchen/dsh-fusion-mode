// @vitest-environment jsdom

/**
 * M8-E pure client helpers and projection stores (E-04).
 *
 * The browser derives everything it shows from one bounded projection; these
 * tests cover the edge of that boundary: address parsing refuses every foreign
 * or malformed identity, the build facts stay honest in a source run, the model
 * catalog never invents a provider, and the projection/stats stores ignore
 * stale, duplicate or foreign frames while releasing their native faces.
 *
 * @module tests/unit/m8e-client-pure
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import {
  decodeSidekickSegment,
  fusionSidekickAddress,
  parseFusionSidekickAddress,
} from '../../packages/client/src/address.ts'
import { fusionBuildInfo } from '../../packages/client/src/build-info.ts'
import { catalogModelOf, catalogSelectionOf, providerOfModel } from '../../packages/client/src/catalog.ts'
import {
  FusionLeadStore,
  leadStoreOf,
  parseFusionView,
  useForeignProjection,
  useFusionLead,
} from '../../packages/client/src/projection.ts'
import { resolveFusionSidekickTarget, sidekickHistoryOf } from '../../packages/client/src/resource.ts'
import { facesOf, reconcileWanted, statsStoreOf, useFusionStats } from '../../packages/client/src/stats.ts'
import { activityLabelOf, dotStateOf, statusTextOf } from '../../packages/client/src/view.ts'
import { workbenchFace } from '../../packages/client/src/workbench.tsx'
import { en } from '../../packages/client/src/locales.ts'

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

/** One push-based observable face with test handles. */
interface Face {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
  push(value: unknown): void
  listenerCount(): number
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
    listenerCount: () => listeners.size,
  }
}

/** One fake native Session binding over keyed projection faces. */
interface Binding {
  readonly session: { readonly projections: { faceOf(key: string): Face | undefined } }
  readonly ctx: { effect(callback: () => () => void, label?: string): void }
  readonly disposeScope: () => void
}

/** Build one binding over the supplied faces. */
function bindingOf(faces: Record<string, Face>, includeFaces = true): Binding {
  const disposers: (() => void)[] = []
  return {
    session: {
      projections: {
        faceOf: (key: string) => includeFaces ? faces[key] : undefined,
      },
    },
    ctx: {
      effect: (callback: () => () => void) => { disposers.push(callback()) },
    },
    disposeScope: () => { for (const dispose of disposers.splice(0)) dispose() },
  }
}

/** One fake client Session controller the stores read. */
function sessionsOf() {
  const bindings = new Map<string, Binding>()
  const listListeners = new Set<() => void>()
  let listState = {
    ids: [] as string[],
    byId: {} as Record<string, {
      id: string
      displayTitle: string
      running: boolean
      retainedBy: Record<string, never>
      blank: boolean
      updatedAt: number
      projectionValues?: Record<string, unknown>
    }>,
    phase: 'ready',
    projectionsBySession: {} as Record<string, { state: string }>,
  }
  return {
    sessions: {
      binding: (sessionId: string) => bindings.get(String(sessionId)),
      list: {
        getSnapshot: () => listState,
        subscribe: (listener: () => void) => {
          listListeners.add(listener)
          return () => { listListeners.delete(listener) }
        },
      },
      refreshProjections: async () => undefined,
      subagentAddress: () => undefined,
    } as never,
    bind(sessionId: string, binding: Binding): void { bindings.set(sessionId, binding) },
    unbind(sessionId: string): void { bindings.delete(sessionId) },
    setIds(ids: readonly string[]): void {
      listState = { ...listState, ids: [...ids] }
      for (const listener of [...listListeners]) listener()
    },
    setSummary(sessionId: string, projectionValues: Record<string, unknown>): void {
      listState = {
        ...listState,
        ids: [...new Set([...listState.ids, sessionId])],
        byId: {
          ...listState.byId,
          [sessionId]: {
            id: sessionId, displayTitle: sessionId, running: false,
            retainedBy: {}, blank: false, updatedAt: 0, projectionValues,
          },
        },
      }
    },
    publishList(): void { for (const listener of [...listListeners]) listener() },
    listListenerCount(): number { return listListeners.size },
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
  vi.unstubAllGlobals()
})

describe('M8-E Sidekick resource addresses (E-04)', () => {
  it('round-trips encoded identities and refuses every foreign address shape', () => {
    const address = fusionSidekickAddress('lead/one', 'side kick/two')
    expect(parseFusionSidekickAddress(address)).toEqual({ leadSessionId: 'lead/one', sidekickSessionId: 'side kick/two' })
    expect(parseFusionSidekickAddress('not a url')).toBeUndefined()
    expect(parseFusionSidekickAddress('dsh-resource://other/session/sidekick-1?lead=lead-1')).toBeUndefined()
    expect(parseFusionSidekickAddress('dsh-resource://fusionchat/other/sidekick-1?lead=lead-1')).toBeUndefined()
    expect(parseFusionSidekickAddress('dsh-resource://fusionchat/session/one/two?lead=lead-1')).toBeUndefined()
    expect(parseFusionSidekickAddress('dsh-resource://fusionchat/session/sidekick-1')).toBeUndefined()
    expect(parseFusionSidekickAddress('dsh-resource://fusionchat/session/sidekick-1?lead=')).toBeUndefined()
    // A malformed percent escape is not a Session identity.
    expect(parseFusionSidekickAddress('dsh-resource://fusionchat/session/%E0%A4%A?lead=lead-1')).toBeUndefined()
  })
})

describe('M8-E address decoding guards (E-04)', () => {
  it('refuses an empty decoded segment while accepting a real identity', () => {
    expect.hasAssertions()
    // The parser already filters empty raw segments; the defensive arm is only
    // reachable through the helper itself.
    expect(decodeSidekickSegment('')).toBeUndefined()
    expect(decodeSidekickSegment('side%20kick')).toBe('side kick')
    expect(decodeSidekickSegment('%E0%A4%A')).toBeUndefined()
  })
})

describe('M8-E build facts (E-04)', () => {
  it('reports the source-run marker when the release build injected nothing', () => {
    expect(fusionBuildInfo()).toEqual({ pluginVersion: 'development build', dshSupport: 'development build' })
  })

  it('reports the injected release facts when the bundle carries them', () => {
    Object.defineProperty(globalThis, '__DSH_FUSION_BUILD__', {
      configurable: true,
      value: { pluginVersion: '1.2.3', dshSupport: '>=0.2.2-rc.5 <0.3.0' },
    })
    try {
      expect(fusionBuildInfo()).toEqual({ pluginVersion: '1.2.3', dshSupport: '>=0.2.2-rc.5 <0.3.0' })
    } finally {
      Reflect.deleteProperty(globalThis, '__DSH_FUSION_BUILD__')
    }
  })
})

describe('M8-E native model catalog (E-04)', () => {
  const catalog = {
    groups: [
      { id: 'alpha', name: 'Alpha', models: [{ id: 'shared', name: 'Shared' }, { id: 'alpha-only', name: 'Alpha Only' }] },
      { id: 'beta', name: 'Beta', models: [{ id: 'shared', name: 'Shared' }] },
    ],
  }

  it('finds one model only under an explicit provider and model pair', () => {
    expect(catalogModelOf(catalog, 'alpha', 'shared')?.name).toBe('Shared')
    expect(catalogModelOf(catalog, 'beta', 'shared')?.name).toBe('Shared')
    expect(catalogModelOf(catalog, 'alpha', 'missing')).toBeUndefined()
    expect(catalogModelOf(catalog, undefined, 'shared')).toBeUndefined()
    expect(catalogModelOf(catalog, 'alpha', undefined)).toBeUndefined()
  })

  it('resolves a model provider only when exactly one provider lists it', () => {
    expect(providerOfModel(catalog, 'alpha-only')).toBe('alpha')
    expect(providerOfModel(catalog, 'shared')).toBeUndefined()
    expect(providerOfModel(catalog, 'nowhere')).toBeUndefined()
  })

  it('derives the staged selection without inventing a model or effort', () => {
    const withEfforts = {
      groups: [{ id: 'alpha', name: 'Alpha', models: [{ id: 'm1', name: 'M1', reasoning: { efforts: [{ id: 'high', name: 'High' }] } }] }],
    }
    expect(catalogSelectionOf(withEfforts, 'alpha', 'm1')).toMatchObject({
      group: { id: 'alpha' },
      models: [{ id: 'm1' }],
      model: { id: 'm1' },
      efforts: [{ id: 'high' }],
    })
    // An unconfigured deployment still offers the first group's models.
    expect(catalogSelectionOf(withEfforts, '', '').group?.id).toBe('alpha')
    expect(catalogSelectionOf(withEfforts, '', '').model).toBeUndefined()
    expect(catalogSelectionOf(withEfforts, 'alpha', '').efforts).toEqual([])
    expect(catalogSelectionOf({ groups: [] }, '', '')).toMatchObject({ group: undefined, models: [], model: undefined, efforts: [] })
  })
})

describe('M8-E projection validation (E-04)', () => {
  it('accepts a same-Lead view and reports a foreign or invalid value without throwing', () => {
    expect(parseFusionView(viewOf('lead-1'), 'lead-1')).toEqual({ view: viewOf('lead-1'), reason: null })
    expect(parseFusionView(viewOf('lead-1'), 'lead-2')).toEqual({ view: null, reason: 'invalid, foreign or unsupported projection' })
    expect(parseFusionView({ schemaVersion: 1 }, 'lead-1').view).toBeNull()
    expect(parseFusionView(undefined, 'lead-1').view).toBeNull()
  })
})

describe('M8-E fusion projection store (E-04)', () => {
  it('rejects stale, conflicting and invalid frames while accepting each newer revision', () => {
    const face = faceOf(viewOf('lead-1'))
    const binding = bindingOf({ fusion: face })
    const sessions = sessionsOf()
    sessions.bind('lead-1', binding)
    const store = new FusionLeadStore(sessions.sessions, 'lead-1')
    let notifications = 0
    const unsubscribe = store.subscribe(() => { notifications += 1 })
    expect(store.getSnapshot()?.projectionRevision).toBe(1)
    // The identical frame does not notify twice.
    face.push(viewOf('lead-1'))
    expect(notifications).toBe(0)
    // A different frame under the same revision has no defined order.
    face.push(viewOf('lead-1', { projectionRevision: 1, phase: 'waiting-approval' }))
    expect(notifications).toBe(0)
    expect(store.getSnapshot()?.phase).toBe('lead-active')
    // An older revision is refused.
    face.push(viewOf('lead-1', { projectionRevision: 0, phase: 'idle' }))
    expect(store.getSnapshot()?.phase).toBe('lead-active')
    // A newer revision is accepted.
    face.push(viewOf('lead-1', { projectionRevision: 2, phase: 'paused' }))
    expect(notifications).toBe(1)
    expect(store.getSnapshot()?.phase).toBe('paused')
    // A malformed frame is refused without dropping the accepted value.
    face.push({ nope: true })
    expect(notifications).toBe(1)
    expect(store.diagnostics).toEqual({ staleRejected: 1, conflictRejected: 1, invalidRejected: 1 })
    unsubscribe()
    expect(face.listenerCount()).toBe(1)
  })

  it('keeps a store without a face inert and releases its subscription exactly once', () => {
    const sessions = sessionsOf()
    sessions.bind('lead-empty', bindingOf({}, false))
    const store = new FusionLeadStore(sessions.sessions, 'lead-empty')
    expect(store.getSnapshot()).toBeNull()
    const unsubscribe = store.subscribe(() => undefined)
    // No face means no native listener to own.
    expect(store.diagnostics).toEqual({ staleRejected: 0, conflictRejected: 0, invalidRejected: 0 })
    store.dispose()
    store.dispose()
    unsubscribe()
    expect(store.subscribe(() => undefined)()).toBeUndefined()
  })

  it('does not count an invalid initial read but counts a malformed native value', () => {
    const face = faceOf(undefined)
    const sessions = sessionsOf()
    sessions.bind('lead-missing', bindingOf({ fusion: face }))
    const store = new FusionLeadStore(sessions.sessions, 'lead-missing')
    expect(store.getSnapshot()).toBeNull()
    expect(store.diagnostics.invalidRejected).toBe(0)
    face.push('not-a-view')
    expect(store.diagnostics.invalidRejected).toBe(1)
    store.dispose()
  })

  it('mints one store per live binding and releases it with the binding scope', () => {
    const sessions = sessionsOf()
    const face = faceOf(viewOf('lead-cache'))
    sessions.bind('lead-cache', bindingOf({ fusion: face }))
    expect(leadStoreOf(sessions.sessions, 'lead-missing')).toBeUndefined()
    const first = leadStoreOf(sessions.sessions, 'lead-cache')
    expect(leadStoreOf(sessions.sessions, 'lead-cache')).toBe(first)
    expect(first?.getSnapshot()?.leadSessionId).toBe('lead-cache')
    const binding = sessions.sessions.binding('lead-cache')
    binding.ctx.effect(() => () => undefined)
    // The binding's own scope disposer released the store and its face.
    ;(binding as unknown as Binding).disposeScope()
    expect(face.listenerCount()).toBe(0)
    // A binding that does not expose a fusion face still yields a usable empty store.
    sessions.bind('lead-no-face', bindingOf({}, false))
    expect(leadStoreOf(sessions.sessions, 'lead-no-face')?.getSnapshot()).toBeNull()
  })

  it('reads the projection through a React hook for bound and unbound Sessions', () => {
    const sessions = sessionsOf()
    const face = faceOf(viewOf('lead-hook'))
    sessions.bind('lead-hook', bindingOf({ fusion: face }))
    let rendered: string | null = null
    const Probe = ({ sessionId }: { readonly sessionId: string }) => {
      const view = useFusionLead(sessions.sessions, sessionId)
      rendered = view === null ? null : view.phase
      return null
    }
    act(() => { root.render(createElement(Probe, { sessionId: 'lead-hook' })) })
    expect(rendered).toBe('lead-active')
    act(() => { face.push(viewOf('lead-hook', { projectionRevision: 2, phase: 'paused' })) })
    expect(rendered).toBe('paused')
    act(() => { root.render(createElement(Probe, { sessionId: 'lead-unbound' })) })
    expect(rendered).toBeNull()
  })

  it('reads a foreign Session projection or fails closed without a face', () => {
    const sessions = sessionsOf()
    const stats = faceOf({ turns: 1 })
    sessions.bind('sidekick-1', bindingOf({ sessionStats: stats }))
    const values: unknown[] = []
    const Probe = ({ sessionId, projectionKey }: { readonly sessionId: string | null; readonly projectionKey: string }) => {
      values.push(useForeignProjection(sessions.sessions, sessionId, projectionKey))
      return null
    }
    act(() => { root.render(createElement(Probe, { sessionId: 'sidekick-1', projectionKey: 'sessionStats' })) })
    expect(values.at(-1)).toEqual({ turns: 1 })
    act(() => { stats.push({ turns: 2 }) })
    expect(values.at(-1)).toEqual({ turns: 2 })
    act(() => { root.render(createElement(Probe, { sessionId: 'sidekick-1', projectionKey: 'modelSelection' })) })
    expect(values.at(-1)).toBeUndefined()
    act(() => { root.render(createElement(Probe, { sessionId: null, projectionKey: 'sessionStats' })) })
    expect(values.at(-1)).toBeUndefined()
    act(() => { root.render(createElement(Probe, { sessionId: 'unbound', projectionKey: 'sessionStats' })) })
    expect(values.at(-1)).toBeUndefined()
  })
})

describe('M8-E statistics hook (E-04)', () => {
  it('folds a bound Lead and returns null without a native binding', async () => {
    const sessions = sessionsOf()
    const stats = faceOf({ turns: 2, steps: 3, decodeTokens: 5, decodeMs: 10, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 })
    const usage = faceOf({ totals: { uncachedInputTokens: 4, outputTokens: 6, cacheReadTokens: 2, cacheWriteTokens: 1 } })
    const model = faceOf({ model: 'mock/model', provider: 'mock' })
    const binding = bindingOf({ sessionStats: stats, tokenUsage: usage, modelSelection: model })
    sessions.bind('lead-stats', binding)
    sessions.setIds(['lead-stats'])
    const view = viewOf('lead-stats')
    const snapshots: unknown[] = []
    const Probe = ({ current }: { readonly current: FusionProjectionView }) => {
      snapshots.push(useFusionStats(sessions.sessions, current))
      return null
    }
    await act(async () => {
      root.render(createElement(Probe, { current: view }))
      await Promise.resolve()
      await Promise.resolve()
    })
    const snapshot = snapshots.at(-1) as { leadSessionId: string; lead: { turns?: number } } | null
    expect(snapshot?.leadSessionId).toBe('lead-stats')
    expect(snapshot?.lead.turns).toBe(2)
    // A later accepted projection replaces the watched identity set.
    await act(async () => {
      root.render(createElement(Probe, { current: viewOf('lead-stats', { projectionRevision: 2, stateVersion: 2, sidekickSessionId: 'sidekick-new' }) }))
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      // The Host reports the displayed identity as ended without a history row.
      root.render(createElement(Probe, { current: viewOf('lead-stats', {
        projectionRevision: 3, stateVersion: 3, sidekickSessionId: 'sidekick-ended', sidekickActivity: 'ended',
      }) }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect((snapshots.at(-1) as { sidekickIdentityCount?: number } | null)).not.toBeNull()

    act(() => { root.unmount() })
    root = createRoot(container)
    const unbound: unknown[] = []
    const Missing = ({ current }: { readonly current: FusionProjectionView }) => {
      unbound.push(useFusionStats(sessions.sessions, current))
      return null
    }
    act(() => { root.render(createElement(Missing, { current: viewOf('lead-unbound') })) })
    expect(unbound.at(-1)).toBeNull()
    binding.disposeScope()
  })

  it('drops a scheduled recompute that lands after the store was disposed', async () => {
    const sessions = sessionsOf()
    sessions.bind('lead-late', bindingOf({
      sessionStats: faceOf({ turns: 1, steps: 1, decodeTokens: 0, decodeMs: 0, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 }),
      tokenUsage: faceOf(undefined),
      modelSelection: faceOf(undefined),
    }))
    const store = statsStoreOf(sessions.sessions, 'lead-late')!
    sessions.publishList()
    store.dispose()
    await Promise.resolve()
    await Promise.resolve()
    expect(store.getSnapshot().leadSessionId).toBe('lead-late')
  })
})

describe('M8-E server snapshots (E-04)', () => {
  it('renders the fail-closed server snapshot of both projection hooks', () => {
    const sessions = sessionsOf()
    sessions.bind('lead-server', bindingOf({
      fusion: faceOf(viewOf('lead-server')),
      sessionStats: faceOf(undefined),
      tokenUsage: faceOf(undefined),
      modelSelection: faceOf(undefined),
    }))
    const Server = () => {
      useForeignProjection(sessions.sessions, 'lead-server', 'sessionStats')
      useFusionStats(sessions.sessions, viewOf('lead-server'))
      return createElement('span', { 'data-server': '' })
    }
    const html = renderToStaticMarkup(createElement(Server))
    expect(html).toContain('data-server')
  })
})

describe('M8-E Sidekick resource ownership (E-04)', () => {
  it('admits the current and historical identities the domain created', () => {
    const sessions = sessionsOf()
    const fusion = faceOf(viewOf('lead-1', {
      sidekickSessionId: 'current',
      sidekickHistory: [{ sessionId: 'old', batchId: null, state: 'ended', boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }],
    }))
    sessions.bind('lead-1', bindingOf({ fusion }))
    expect(resolveFusionSidekickTarget(sessions.sessions, { leadSessionId: 'lead-1', sidekickSessionId: 'current' }))
      .toEqual({ parentSessionId: 'lead-1', childSessionId: 'current', mode: 'continuable' })
    expect(resolveFusionSidekickTarget(sessions.sessions, { leadSessionId: 'lead-1', sidekickSessionId: 'old' }))
      .toMatchObject({ childSessionId: 'old' })
  })

  it('uses the native relation only when its parent agrees with the Lead', () => {
    const sessions = sessionsOf()
    const fusion = faceOf(viewOf('lead-1', { sidekickSessionId: 'current' }))
    sessions.bind('lead-1', bindingOf({ fusion }))
    const sibling = {
      sessions: {
        ...(sessions.sessions as object),
        subagentAddress: () => ({ parentSessionId: 'lead-1', childSessionId: 'current', mode: 'one-shot' }),
      },
    }
    expect(resolveFusionSidekickTarget(sibling.sessions as never, { leadSessionId: 'lead-1', sidekickSessionId: 'current' }))
      .toEqual({ parentSessionId: 'lead-1', childSessionId: 'current', mode: 'one-shot' })
    const foreign = {
      sessions: {
        ...(sessions.sessions as object),
        subagentAddress: () => ({ parentSessionId: 'lead-2', childSessionId: 'current', mode: 'one-shot' }),
      },
    }
    expect(() => resolveFusionSidekickTarget(foreign.sessions as never, { leadSessionId: 'lead-1', sidekickSessionId: 'current' }))
      .toThrow('the Sidekick resource address names a different native parent')
  })

  it('refuses an ordinary session and a Lead that does not exist', () => {
    const sessions = sessionsOf()
    const fusion = faceOf(viewOf('lead-1', { sidekickSessionId: 'current' }))
    sessions.bind('lead-1', bindingOf({ fusion }))
    expect(() => resolveFusionSidekickTarget(sessions.sessions, { leadSessionId: 'lead-1', sidekickSessionId: 'ordinary-child' }))
      .toThrow('this Fusion domain never created as a Sidekick')
    expect(() => resolveFusionSidekickTarget(sessions.sessions, { leadSessionId: 'missing', sidekickSessionId: 'current' }))
      .toThrow('does not name a Fusion Lead')
    const absent = faceOf(viewOf('lead-1', { present: false }))
    sessions.bind('lead-absent', bindingOf({ fusion: absent }))
    expect(() => resolveFusionSidekickTarget(sessions.sessions, { leadSessionId: 'lead-absent', sidekickSessionId: 'current' }))
      .toThrow('does not name a Fusion Lead')
  })
})

describe('M8-E resource history normalization (E-04)', () => {
  it('reads an absent history field as an empty list', () => {
    expect.hasAssertions()
    expect(sidekickHistoryOf({ sidekickHistory: null as never })).toEqual([])
    const history = [{ sessionId: 'old', batchId: null, state: 'ended' as const, boundAt: '2026-12-01T00:00:00.000Z', endedAt: null }]
    expect(sidekickHistoryOf({ sidekickHistory: history })).toBe(history)
  })
})

describe('M8-E statistics helper guards (E-04)', () => {
  it('releases one face set exactly once and ignores the second release', () => {
    expect.hasAssertions()
    const calls: Record<string, number> = { sessionStats: 0, tokenUsage: 0, modelSelection: 0 }
    const binding = {
      session: {
        projections: {
          faceOf: (key: string) => ({
            getSnapshot: () => undefined,
            subscribe: () => {
              const release = (): void => { calls[key]! += 1 }
              return release
            },
          }),
        },
      },
    }
    const faces = facesOf(binding as never, () => undefined)
    faces.release()
    faces.release()
    expect(calls).toEqual({ sessionStats: 1, tokenUsage: 1, modelSelection: 1 })
  })

  it('builds the wanted Set without resolving a duplicate identity again', () => {
    expect.hasAssertions()
    const asked: string[] = []
    const wanted = reconcileWanted('lead-1', ['lead-1', 'old', 'old'], (sessionId) => {
      asked.push(sessionId)
      return undefined
    })
    expect([...wanted.keys()]).toEqual(['lead-1', 'old'])
    expect(asked).toEqual(['lead-1', 'old'])
  })

  it('re-attaches replaced faces and publishes one snapshot per real change', () => {
    expect.hasAssertions()
    const sessions = sessionsOf()
    const firstStats = faceOf(undefined)
    const firstUsage = faceOf(undefined)
    const firstModel = faceOf(undefined)
    sessions.bind('lead-live', bindingOf({
      sessionStats: firstStats,
      tokenUsage: firstUsage,
      modelSelection: firstModel,
    }))
    const store = statsStoreOf(sessions.sessions, 'lead-live')!
    const initial = store.getSnapshot()
    expect(initial.lead.hasData).toBe(false)
    let notifications = 0
    store.subscribe(() => { notifications += 1 })

    firstStats.push({ turns: 2, steps: 3, decodeTokens: 5, decodeMs: 10, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 })
    firstUsage.push({ totals: { uncachedInputTokens: 4, outputTokens: 6, cacheReadTokens: 2, cacheWriteTokens: 1 } })
    firstModel.push({ model: 'mock/one' })
    store.publish()
    expect(store.getSnapshot().lead).toMatchObject({
      turns: 2, steps: 3, inputTokens: 4, outputTokens: 6, cacheReadTokens: 2, model: 'mock/one',
    })
    expect(store.getSnapshot()).not.toBe(initial)
    expect(notifications).toBe(1)
    // Identical content is deduplicated: a no-op publish must not notify.
    store.publish()
    expect(notifications).toBe(1)

    // A replaced native binding is re-attached by reconcile(); without it the
    // old faces would keep feeding the store.
    const nextStats = faceOf({ turns: 9, steps: 8, decodeTokens: 0, decodeMs: 0, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 })
    const nextUsage = faceOf({ totals: { uncachedInputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } })
    const nextModel = faceOf({ model: 'mock/two' })
    sessions.bind('lead-live', bindingOf({
      sessionStats: nextStats,
      tokenUsage: nextUsage,
      modelSelection: nextModel,
    }))
    store.reconcile()
    store.publish()
    expect(store.getSnapshot().lead).toMatchObject({ turns: 9, steps: 8, inputTokens: 1, model: 'mock/two' })
    expect(notifications).toBe(2)

    // The superseded face is detached: its later frame cannot reach the store.
    firstStats.push({ turns: 99, steps: 99, decodeTokens: 0, decodeMs: 0, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0 })
    store.publish()
    expect(store.getSnapshot().lead.turns).toBe(9)
    expect(notifications).toBe(2)
    store.dispose()
    // Disposed guards: neither helper may touch a face or notify again.
    expect(() => { store.reconcile() }).not.toThrow()
    expect(() => { store.publish() }).not.toThrow()
    expect(store.getSnapshot().lead.turns).toBe(9)
    expect(notifications).toBe(2)
  })
})

describe('M8-E client wording helpers (E-04)', () => {
  it('labels every observed role activity honestly', () => {
    expect(activityLabelOf('running', t)).toBe(en.statusRunning)
    expect(activityLabelOf('idle', t)).toBe(en.statusIdle)
    expect(activityLabelOf('waiting-approval', t)).toBe(en.statusWaitingApproval)
    expect(activityLabelOf('ended', t)).toBe(en.statusEnded)
    expect(activityLabelOf('unknown', t)).toBe(en.statusUnknown)
    expect(activityLabelOf(null, t)).toBe(en.statusUnknown)
    expect(dotStateOf(viewOf('lead-1'))).toBe('idle')
    expect(statusTextOf(viewOf('lead-1', { phase: 'stopped' }), t)).toBe(en.statusStopped)
  })
})

describe('M8-E workbench injected face (E-04)', () => {
  it('binds the native Session controller and both navigation callbacks', () => {
    const sessions = sessionsOf()
    const returnToCurrent = vi.fn(() => true)
    const openHistory = vi.fn(() => true)
    const face = workbenchFace(sessions.sessions, returnToCurrent, openHistory)
    expect(face.sessions).toBe(sessions.sessions)
    expect(face.returnToCurrent('lead-1', 'current')).toBe(true)
    expect(face.openHistory('lead-1', 'old')).toBe(true)
  })
})
