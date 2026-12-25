/**
 * M8-E browser entry wiring (E-04).
 *
 * `apply` is the one place the plugin turns a Cordis context into contributions.
 * These tests mount it against a minimal context and assert the parts the other
 * surfaces depend on: the native auto-open setting is the only automatic-open
 * authority, the executor refuses without a confirmed current-generation
 * projection and never retries, the catalog failures stay failures, and the
 * Hero chip forwards the native roster call.
 *
 * @module tests/unit/m8e-client-index
 */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  registrations: [] as { def: Record<string, unknown>; component: unknown }[],
  injections: [] as { name: string; cb: () => unknown }[],
  effects: [] as (() => void)[],
  workspaceDependencies: null as readonly string[] | null,
  workspaceRegistrations: [] as { def: Record<string, unknown>; component: unknown }[],
  workspaceInjections: [] as { name: string; cb: () => unknown }[],
  workspaceTabTypes: [] as Record<string, unknown>[],
  resourceProviders: [] as unknown[],
  failWorkspace: false,
  autoOpen: null as null | (() => boolean),
  readinessInput: null as null | { probe: () => Promise<boolean> },
  snapshot: { phase: 'ready', canWrite: true } as { phase: string; canWrite: boolean },
  catalog: { ok: true, value: { groups: [] } } as { ok: boolean; value?: unknown; error?: { code: string; message: string } },
  executed: [] as string[],
  executeResult: { ok: true, value: undefined } as unknown,
  presetList: { ok: true, value: { presets: [] } } as unknown,
  presetSelect: { ok: true } as unknown,
  selected: [] as unknown[],
  openWorkspaceCalls: [] as unknown[][],
}))

vi.mock('../../packages/client/src/components.tsx', () => ({
  FusionSidekickTab: () => null,
  SidekickConversation: () => null,
  ReadOnlyComposer: () => null,
  HeroPreset: () => null,
  fusionChatResourceProvider: () => ({ protocol: 'fusionchat' }),
  selectFusionSidekickComposer: (owner: unknown, sessions: unknown) => {
    h.selected.push([owner, sessions])
    return null
  },
}))
vi.mock('../../packages/client/src/control.tsx', () => ({ FusionStatusStrip: () => null }))
vi.mock('../../packages/client/src/approval.tsx', () => ({ FusionApprovalsDock: () => null }))
vi.mock('../../packages/client/src/recovery-card.tsx', () => ({ FusionRecoveryDock: () => null }))
vi.mock('../../packages/client/src/plan.tsx', () => ({ FusionGlobalPlanDock: () => null }))
vi.mock('../../packages/client/src/stats-pill.tsx', () => ({ FusionStatsPill: () => null }))
vi.mock('../../packages/client/src/model-options.tsx', () => ({
  SidekickMenuHost: () => null,
  SidekickOptions: () => null,
  sidekickMenuStore: { dispose: () => undefined },
}))
vi.mock('../../packages/client/src/controller.ts', () => ({
  clientSessions: () => ({
    list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }), subscribe: () => () => undefined },
    binding: () => undefined,
  }),
  installPendingInteractions: () => () => undefined,
  installSidekickWorkspace: (_ctx: unknown, autoOpen: () => boolean) => {
    h.autoOpen = autoOpen
    return () => undefined
  },
  returnToCurrentSidekick: () => true,
  selectSidekickHistory: () => true,
  setSidekickVisible: () => true,
}))
vi.mock('../../packages/client/src/connection.ts', () => ({
  FusionReadiness: class {
    readonly input: {
      probe: () => Promise<boolean>
      connection: unknown
      sessions: unknown
    }

    constructor(input: { probe: () => Promise<boolean>; connection: unknown; sessions: unknown }) {
      this.input = input
      h.readinessInput = input
    }

    dispose(): void {
      h.effects.push(() => undefined)
    }

    snapshotFor(): { phase: string; canWrite: boolean } {
      return h.snapshot
    }
  },
}))
vi.mock('../../packages/client/src/handoffs.tsx', () => ({ installFusionHandoffs: () => () => undefined }))
vi.mock('../../packages/client/src/settings.tsx', () => ({ registerFusionSettings: () => undefined }))
vi.mock('../../packages/client/src/workbench.tsx', () => ({
  workbenchFace: (sessions: unknown, returnToCurrent: unknown, openHistory: unknown) => ({ sessions, returnToCurrent, openHistory }),
}))
vi.mock('../../packages/client/src/recovery.ts', () => ({ recoveryObservationStore: { dispose: () => undefined } }))

import { apply } from '../../packages/client/src/index.ts'
import { en } from '../../packages/client/src/locales.ts'

/** One native configuration form fake the auto-open preference reads. */
interface FormState {
  status: 'loading' | 'ready' | 'unavailable'
  value: unknown
  writable: boolean
  revision: number | undefined
}

/** The Cordis-shaped context plus its controllable native services. */
function contextOf() {
  const state: { forms: undefined | { get(id: string): { getSnapshot(): FormState } } } = { forms: undefined }
  const sessions = {
    list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }), subscribe: () => () => undefined },
    binding: () => undefined,
  }
  const ctx = {
    effect: (callback: () => unknown) => {
      const cleanup = callback()
      if (typeof cleanup === 'function') h.effects.push(cleanup as () => void)
      return () => undefined
    },
    locale: { register: () => () => undefined, bind: () => (key: string) => key in en ? en[key as keyof typeof en] : key },
    get: (name: string) => {
      if (name === 'sessions') return sessions
      if (name === 'configForms') return state.forms
      return undefined
    },
    remote: {
      commands: {
        execute: async (_sessionId: string, line: string) => {
          h.executed.push(line)
          return h.executeResult
        },
      },
      models: { catalog: async () => h.catalog },
      agentPresets: {
        list: async () => h.presetList,
        select: async (target: string, id: string) => {
          h.selected.push([target, id])
          return h.presetSelect
        },
      },
    },
    inject: (dependencies: readonly string[], callback: (scope: {
      effect(callback: () => unknown, label?: string): void
      resources: { register(provider: unknown): () => void }
      sidebarRightTabs: { register(definition: Record<string, unknown>): () => void }
      uiWorkspace: { openWorkspace(workspaceId: unknown, beforeOpen?: unknown, options?: unknown): Promise<void> }
      slots: {
        inject(name: string, callback: () => unknown): () => void
        register(def: Record<string, unknown>, component: unknown): () => void
      }
    }) => void) => {
      h.workspaceDependencies = dependencies
      callback({
        effect: (effectCallback: () => unknown) => {
          const cleanup = effectCallback()
          if (typeof cleanup === 'function') h.effects.push(cleanup as () => void)
          return () => undefined
        },
        resources: {
          register: (provider) => { h.resourceProviders.push(provider); return () => undefined },
        },
        sidebarRightTabs: {
          register: (definition) => {
            if (h.failWorkspace) throw new Error('workspace composition failed')
            h.workspaceTabTypes.push(definition)
            return () => undefined
          },
        },
        uiWorkspace: {
          openWorkspace: (workspaceId, beforeOpen, options) => {
            h.openWorkspaceCalls.push([workspaceId, beforeOpen, options])
            return Promise.resolve()
          },
        },
        slots: {
          inject: (name, slotCallback) => { h.workspaceInjections.push({ name, cb: slotCallback }); return () => undefined },
          register: (def, component) => { h.workspaceRegistrations.push({ def, component }); return () => undefined },
        },
      })
      return () => undefined
    },
    slots: {
      inject: (name: string, callback: () => unknown) => { h.injections.push({ name, cb: callback }); return () => undefined },
      register: (def: Record<string, unknown>, component: unknown) => { h.registrations.push({ def, component }); return () => undefined },
    },
    sidebarRight: { openTabs: { getSnapshot: () => [], subscribe: () => () => undefined } },
  }
  return { ctx, state }
}

/** Reset the capture and mount the entry. */
async function mount(options: { readonly failWorkspace?: boolean } = {}) {
  h.registrations.length = 0
  h.injections.length = 0
  h.effects.length = 0
  h.workspaceInjections.length = 0
  h.workspaceRegistrations.length = 0
  h.workspaceTabTypes.length = 0
  h.resourceProviders.length = 0
  h.failWorkspace = options.failWorkspace ?? false
  h.selected.length = 0
  h.openWorkspaceCalls.length = 0
  const { ctx, state } = contextOf()
  apply(ctx as never)
  return { ctx, state }
}

/** The slot registration of one name/id pair. */
function registrationOf(name: string, id?: string) {
  return h.registrations.find(entry => entry.def.name === name && (id === undefined || entry.def.id === id))!
}

describe('M8-E browser entry wiring (E-04)', () => {
  it('reads the native auto-open setting as the only automatic-open authority', async () => {
  expect.hasAssertions()
    const { state } = await mount()
    expect(h.autoOpen).toBeTypeOf('function')
    expect(h.autoOpen!()).toBe(true)
    state.forms = { get: () => ({ getSnapshot: () => ({ status: 'loading', value: undefined, writable: true, revision: 1 }) }) }
    expect(h.autoOpen!()).toBe(true)
    state.forms = { get: () => ({ getSnapshot: () => ({ status: 'ready', value: undefined, writable: true, revision: 1 }) }) }
    expect(h.autoOpen!()).toBe(true)
    state.forms = { get: () => ({ getSnapshot: () => ({ status: 'ready', value: { ui: { autoOpenSidekick: false } }, writable: true, revision: 1 }) }) }
    expect(h.autoOpen!()).toBe(false)
    state.forms = { get: () => ({ getSnapshot: () => ({ status: 'ready', value: { ui: { autoOpenSidekick: true } }, writable: true, revision: 1 }) }) }
    expect(h.autoOpen!()).toBe(true)
    state.forms = { get: () => ({ getSnapshot: () => ({ status: 'ready', value: {}, writable: true, revision: 1 }) }) }
    expect(h.autoOpen!()).toBe(true)
    state.forms = { get: () => { throw new Error('settings unavailable') } }
    expect(h.autoOpen!()).toBe(true)
  })

  it('refuses a command without a confirmed current-generation projection', async () => {
    await mount()
    h.injections.find(entry => entry.name === 'conversation.input.model.options')!.cb()
    const face = (registrationOf('conversation.input.model.options').def.inject as (sessionId: string) => {
      execute: (line: string) => Promise<{ ok: boolean; text: string }>
    })('session-1')
    h.snapshot = { phase: 'synchronizing', canWrite: false }
    h.executed.length = 0
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: false, text: en.syncingNotice })
    h.snapshot = { phase: 'disconnected', canWrite: false }
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: false, text: en.offlineNotice })
    expect(h.executed).toEqual([])
  })

  it('returns the Host outcome of a trusted command without retrying', async () => {
    await mount()
    h.injections.find(entry => entry.name === 'conversation.input.model.options')!.cb()
    const face = (registrationOf('conversation.input.model.options').def.inject as (sessionId: string) => {
      execute: (line: string) => Promise<{ ok: boolean; text: string }>
    })('session-1')
    h.snapshot = { phase: 'ready', canWrite: true }
    h.executed.length = 0
    h.executeResult = { ok: false, error: { code: 'command/refused', message: 'not legal now' } }
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: false, text: 'not legal now' })
    h.executeResult = { ok: true, value: undefined }
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: false, text: 'unknown command' })
    h.executeResult = { ok: true, value: { result: { kind: 'success', text: 'stopped' } } }
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: true, text: 'stopped' })
    h.executeResult = { ok: true, value: { result: { kind: 'failure', text: null } } }
    await expect(face.execute('/fusion stop')).resolves.toEqual({ ok: false, text: '' })
    expect(h.executed).toEqual(['/fusion stop', '/fusion stop', '/fusion stop', '/fusion stop'])
  })

  it('loads the native catalog and reports its failure as a failure', async () => {
    await mount()
    h.injections.find(entry => entry.name === 'conversation.input.model.options')!.cb()
    const face = (registrationOf('conversation.input.model.options').def.inject as (sessionId: string) => {
      catalog: () => Promise<unknown>
    })('session-1')
    h.catalog = { ok: true, value: { groups: [] } }
    await expect(face.catalog()).resolves.toEqual({ groups: [] })
    h.catalog = { ok: false, error: { code: 'catalog/failed', message: 'unavailable' } }
    await expect(face.catalog()).rejects.toThrow('catalog/failed: unavailable')
  })

  it('probes liveness through the native preset roster and folds a throw into a failed answer', async () => {
    await mount()
    const probe = h.readinessInput!.probe
    h.presetList = { ok: true, value: { presets: [] } }
    await expect(probe()).resolves.toBe(true)
    h.presetList = { ok: false, error: { code: 'offline', message: 'down' } }
    await expect(probe()).resolves.toBe(false)
    h.presetList = null
    const ctx = contextOf().ctx
    const original = ctx.remote.agentPresets.list
    ctx.remote.agentPresets.list = async () => { throw new Error('wire down') }
    apply(ctx as never)
    await expect(h.readinessInput!.probe()).resolves.toBe(false)
    ctx.remote.agentPresets.list = original
  })

  it('selects the read-only composer through the native preset summary', async () => {
    await mount()
    h.injections.find(entry => entry.name === 'conversation.composer')!.cb()
    const select = registrationOf('conversation.composer').def.select as (owner: unknown) => unknown
    expect(select({ sessionId: 'sidekick-1' })).toBeNull()
    expect(h.selected).toHaveLength(1)
    expect(h.selected[0]).toEqual([{ sessionId: 'sidekick-1' }, expect.anything()])
  })

  it('forwards the native roster and selection calls of the Hero chip', async () => {
    await mount()
    h.injections.find(entry => entry.name === 'conversation.hero.agentPreset')!.cb()
    const face = (registrationOf('conversation.hero.agentPreset').def.inject as () => {
      load: () => Promise<unknown>
      apply: (target: string, id: string) => Promise<{ ok: boolean; message?: string }>
    })()
    h.presetList = { ok: true, value: { presets: [{ id: 'a' }] } }
    await expect(face.load()).resolves.toEqual([{ id: 'a' }])
    h.presetList = { ok: false, error: { code: 'presets/failed', message: 'unavailable' } }
    await expect(face.load()).rejects.toThrow('presets/failed: unavailable')
    h.presetSelect = { ok: true }
    await expect(face.apply('session-1', 'a')).resolves.toEqual({ ok: true })
    h.presetSelect = { ok: false, error: { code: 'presets/refused', message: 'not blank' } }
    await expect(face.apply('session-1', 'a')).resolves.toEqual({ ok: false, message: 'not blank' })
    expect(h.selected).toContainEqual(['session-1', 'a'])
  })

  it('logs a refused workspace composition and keeps the remaining surfaces installed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await mount({ failWorkspace: true })
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('workspace installation failed: Error: workspace composition failed')
    // The non-workspace contributions are still installed.
    const composer = h.injections.find(entry => entry.name === 'conversation.composer')
    expect(composer).toBeDefined()
    composer!.cb()
    expect(h.registrations.some(entry => entry.def.name === 'conversation.composer')).toBe(true)
    error.mockRestore()
  })

  it('installs every slot contribution and workspace tab body', async () => {
  expect.hasAssertions()
    await mount()
    for (const injection of h.injections) {
      const value = injection.cb()
      if (value !== null && typeof value === 'object' && Symbol.iterator in value) {
        for (const _ of value as Iterable<unknown>) void _
      }
    }
    for (const injection of h.workspaceInjections) injection.cb()
    expect(h.registrations.map(entry => entry.def.name)).toEqual([
      'conversation.composer',
      'conversation.input.dock',
      'conversation.input.dock',
      'conversation.input.dock',
      'conversation.input.dock',
      'conversation.composer.dock',
      'conversation.input.model.options',
      'conversation.hero.agentPreset',
    ])
    expect(h.workspaceRegistrations.map(entry => entry.def.name)).toEqual([
      'sidebar.right.pane.tab',
      'fusion.sidekick.conversation',
    ])
    const tabType = h.workspaceTabTypes[0]!
    const canOpen = tabType.canOpen as (address: string) => boolean
    expect(canOpen('dsh-resource://fusionchat/session/sidekick-1?lead=lead-1')).toBe(true)
    expect(canOpen('dsh-resource://other/session/sidekick-1?lead=lead-1')).toBe(false)
    expect((tabType.title as () => string)()).toBe(en.sidekickPaneTitle)
    const pane = h.workspaceRegistrations[0]!
    const face = (pane.def.inject as () => {
      workbench: { returnToCurrent: (lead: string, current: string) => boolean; openHistory: (lead: string, sidekick: string) => boolean }
    })()
    expect(face.workbench.returnToCurrent('lead-1', 'current')).toBe(true)
    expect(face.workbench.openHistory('lead-1', 'old')).toBe(true)
    // Every dock inject face carries the trusted command path and native stores.
    const plan = registrationOf('conversation.input.dock', 'fusion-global-plan')
    expect((plan.def.inject as (sessionId: string) => { sessions: unknown })('session-1').sessions).toBeDefined()
    for (const entry of h.registrations.filter(item =>
      item.def.id === 'fusion-approvals' || item.def.id === 'fusion-recovery' || item.def.id === 'fusion-status')) {
      const inject = entry.def.inject as (sessionId: string) => Record<string, unknown>
      const dockFace = inject('session-1')
      expect(dockFace.readiness).toBeDefined()
      expect(dockFace.sessions).toBeDefined()
      expect(typeof dockFace.execute).toBe('function')
      expect(dockFace.openTabs).toBeDefined()
      const setVisible = dockFace.setSidekickVisible as (sidekick: string, visible: boolean) => boolean
      const openHistory = dockFace.openHistory as (sidekick: string) => boolean
      expect(setVisible('sidekick-1', true)).toBe(true)
      expect(openHistory('sidekick-1')).toBe(true)
    }
    const stats = registrationOf('conversation.composer.dock')
    expect((stats.def.inject as () => { sessions: unknown })().sessions).toBeDefined()
    const composer = registrationOf('conversation.composer')
    expect((composer.def.inject as () => { label: string })().label).toBe(en.readOnlyNotice)
  })

  it('forwards the workspace id and adoption callback through the injected openWorkspace face', async () => {
    await mount()
    for (const injection of h.workspaceInjections) injection.cb()
    const registration = h.workspaceRegistrations.find(entry => entry.def.name === 'fusion.sidekick.conversation')!
    const face = (registration.def.inject as () => {
      openWorkspace: (workspaceId: string, adopt: (sessionId: string) => void) => Promise<void>
    })()
    const adopt = (): void => undefined
    await face.openWorkspace('workspace-1', adopt)
    expect(h.openWorkspaceCalls).toEqual([['workspace-1', adopt, undefined]])
  })

  it('resolves the deferred Sidekick workspace callback through a real Cordis injection scope', async () => {
    const root = new Context()
    const { ctx } = contextOf()
    const adopt = vi.fn()
    const openWorkspace = vi.fn(async (id: string, beforeOpen: (session: string) => void) => {
      beforeOpen('session-for-' + id)
    })
    h.injections.length = 0
    h.registrations.length = 0
    h.failWorkspace = false
    try {
      root.provide('slots', ctx.slots)
      root.provide('sidebarRight', ctx.sidebarRight)
      root.provide('sidebarRightTabs', { register: () => () => undefined })
      root.provide('resources', { register: () => () => undefined })
      await root.plugin({
        name: 'workspace-provider',
        apply(provider: Context) {
          provider.provide('uiWorkspace', { openWorkspace })
        },
      })
      // A root context bypasses Cordis access checks. Use a plugin fiber and
      // let the production entry declare the nested workspace dependencies.
      await root.plugin({
        name: 'fusion-workspace-test',
        inject: ['slots', 'sidebarRight'],
        apply(scope: Context) {
          apply({ ...ctx, inject: scope.inject.bind(scope) } as never)
        },
      })
      const slot = h.injections.find(entry => entry.name === 'fusion.sidekick.conversation')
      expect(slot).toBeDefined()
      slot!.cb()
      const face = registrationOf('fusion.sidekick.conversation').def.inject as () => {
        openWorkspace: (id: string, beforeOpen: (session: string) => void) => Promise<void>
      }
      await face().openWorkspace('workspace-1', adopt)
      expect(openWorkspace).toHaveBeenCalledWith('workspace-1', adopt)
      expect(adopt).toHaveBeenCalledWith('session-for-workspace-1')
    } finally {
      await root.fiber.dispose()
    }
  })

  it('releases the owned stores when the plugin effect is disposed', async () => {
  expect.hasAssertions()
    await mount()
    const cleanups = h.effects.splice(0)
    expect(cleanups.length).toBeGreaterThan(0)
    for (const cleanup of cleanups) expect(() => { cleanup() }).not.toThrow()
  })
})
