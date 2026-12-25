/**
 * M8-B1-C client wiring (E1).
 *
 * `apply` is the browser entry the native client graph mounts from the bare
 * package name. These tests mount it against a minimal Cordis-shaped context and
 * assert the two rc.5 slot contributions B1-C depends on: the run controls
 * (with the native catalog loader) and the Sidekick rows inside the native
 * Model Selector. They also prove the options `inject` face is the trusted one
 * (sessions + executor + readiness + native catalog) rather than a second
 * client-owned registry.
 *
 * @module tests/unit/m8-b1-client-apply
 */

import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  registrations: [] as { def: Record<string, unknown>; component: unknown }[],
  injections: [] as { name: string; cb: () => unknown }[],
  effects: [] as unknown[],
  workspaceDependencies: null as readonly string[] | null,
  workspaceRegistrations: [] as { def: Record<string, unknown>; component: unknown }[],
  workspaceInjections: [] as { name: string; cb: () => unknown }[],
  workspaceTabTypes: [] as Record<string, unknown>[],
  resourceProviders: [] as unknown[],
  controller: {
    installPendingInteractions: vi.fn(() => () => undefined),
    installSidekickWorkspace: vi.fn(() => () => undefined),
    returnToCurrentSidekick: vi.fn(() => true),
    selectSidekickHistory: vi.fn(() => true),
    setSidekickVisible: vi.fn(() => true),
  },
  catalog: { ok: true, value: { groups: [] } } as { ok: boolean; value?: unknown; error?: { code: string; message: string } },
}))

vi.mock('../../packages/client/src/components.tsx', () => ({
  FusionSidekickTab: () => null,
  SidekickConversation: () => null,
  ReadOnlyComposer: () => null,
  HeroPreset: () => null,
  fusionChatResourceProvider: () => ({ dispose: () => undefined }),
  selectFusionSidekickComposer: () => null,
}))
vi.mock('../../packages/client/src/control.tsx', () => ({ FusionStatusStrip: () => null }))
vi.mock('../../packages/client/src/approval.tsx', () => ({ FusionApprovalsDock: () => null }))
vi.mock('../../packages/client/src/recovery-card.tsx', () => ({ FusionRecoveryDock: () => null }))
vi.mock('../../packages/client/src/plan.tsx', () => ({ FusionGlobalPlanDock: () => null }))
vi.mock('../../packages/client/src/stats-pill.tsx', () => ({ FusionStatsPill: () => null }))
vi.mock('../../packages/client/src/model-options.tsx', () => ({
  SidekickMenuHost: () => null,
  SidekickOptions: () => null,
  sidekickMenuStore: { dispose: () => { h.effects.push('menu-disposed') } },
}))
vi.mock('../../packages/client/src/controller.ts', () => ({
  clientSessions: () => ({
    list: { getSnapshot: () => ({ ids: [] }), subscribe: () => () => undefined },
    binding: () => undefined,
  }),
  installPendingInteractions: h.controller.installPendingInteractions,
  installSidekickWorkspace: h.controller.installSidekickWorkspace,
  returnToCurrentSidekick: h.controller.returnToCurrentSidekick,
  selectSidekickHistory: h.controller.selectSidekickHistory,
  setSidekickVisible: h.controller.setSidekickVisible,
}))
vi.mock('../../packages/client/src/connection.ts', () => ({
  FusionReadiness: class {
    dispose(): void {}
    snapshotFor(): { canWrite: boolean; phase: string } { return { canWrite: false, phase: 'offline' } }
  },
}))
vi.mock('../../packages/client/src/handoffs.tsx', () => ({ installFusionHandoffs: () => () => undefined }))
vi.mock('../../packages/client/src/settings.tsx', () => ({ registerFusionSettings: () => undefined }))
vi.mock('../../packages/client/src/workbench.tsx', () => ({
  workbenchFace: (sessions: unknown, returnToCurrent: unknown, openHistory: unknown) => ({ sessions, returnToCurrent, openHistory }),
}))

import { apply } from '../../packages/client/src/index.ts'
import { fusionSidekickAddress } from '../../packages/client/src/address.ts'

/** Minimal client context: the slots and locale seams apply() actually uses. */
function stubContext(): Record<string, unknown> {
  const sessions = {
    list: { getSnapshot: () => ({ ids: [] }), subscribe: () => () => undefined },
    binding: () => undefined,
  }
  return {
    effect: (callback: () => unknown) => {
      h.effects.push(callback())
      return () => undefined
    },
    locale: { register: () => () => undefined, bind: () => (key: string) => key },
    get: (name: string) => name === 'sessions' ? sessions : undefined,
    remote: {
      commands: { execute: async () => ({ ok: true, value: undefined }) },
      models: { catalog: async () => h.catalog },
      agentPresets: {
        list: async () => ({ ok: true, value: { presets: [] } }),
        select: async () => ({ ok: true }),
      },
    },
    // Workspace services arrive through the real top-level context injection
    // call; this scope records exactly what that composed scope owns.
    inject: (dependencies: readonly string[], callback: (scope: {
      effect(callback: () => unknown, label?: string): void
      resources: { register(provider: unknown): () => void }
      sidebarRightTabs: { register(definition: Record<string, unknown>): () => void }
      slots: {
        inject(name: string, callback: () => unknown): () => void
        register(def: Record<string, unknown>, component: unknown): () => void
      }
    }) => void) => {
      h.workspaceDependencies = dependencies
      callback({
        effect: (effectCallback) => { effectCallback() },
        resources: {
          register: (provider) => { h.resourceProviders.push(provider); return () => undefined },
        },
        sidebarRightTabs: {
          register: (definition) => { h.workspaceTabTypes.push(definition); return () => undefined },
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
}

describe('M8-B1-C client apply wiring', () => {
  it('registers the status, statistics and Sidekick rows without a separate control slot', async () => {
    h.registrations.length = 0
    h.injections.length = 0
    h.effects.length = 0
    const ctx = stubContext()
    apply(ctx as never)

    const injectionOf = (name: string): (() => unknown) => {
      const found = h.injections.find(injection => injection.name === name)
      if (found === undefined) throw new Error('no injection for ' + name)
      return found.cb
    }
    const dockResult = injectionOf('conversation.input.dock')() as Iterable<unknown>
    for (const _ of dockResult) void _
    injectionOf('conversation.composer.dock')()
    injectionOf('conversation.input.model.options')()
    injectionOf('conversation.hero.agentPreset')()
    const names = h.registrations.map(registration => registration.def.name)
    expect(names).not.toContain('conversation.input.right')
    expect(names).toContain('conversation.input.model.options')
    expect(names).toContain('conversation.hero.agentPreset')
    expect(names.filter(name => name === 'conversation.input.dock')).toHaveLength(4)
    expect(h.registrations.filter(registration => registration.def.name === 'conversation.input.dock').map(registration => registration.def.id))
      .toEqual(['fusion-global-plan', 'fusion-approvals', 'fusion-recovery', 'fusion-status'])
    expect(h.registrations.find(registration => registration.def.name === 'conversation.composer.dock')?.def.id).toBe('fusion-stats')
    const plan = h.registrations.find(registration => registration.def.id === 'fusion-global-plan')!
    expect((plan.def.inject as (sessionId: string) => { sessions: unknown })('session-1').sessions).toBeDefined()
    const approvals = h.registrations.find(registration => registration.def.id === 'fusion-approvals')!
    const approvalFace = (approvals.def.inject as (sessionId: string) => {
      execute: unknown
      setSidekickVisible: (sidekickSessionId: string, visible: boolean) => boolean
      openHistory: (sidekickSessionId: string) => boolean
      openTabs: unknown
    })('session-1')
    expect(typeof approvalFace.execute).toBe('function')
    expect(approvalFace.setSidekickVisible('sidekick-1', true)).toBe(true)
    expect(approvalFace.openHistory('sidekick-1')).toBe(true)
    expect(approvalFace.openTabs).toBeDefined()
    const stats = h.registrations.find(registration => registration.def.name === 'conversation.composer.dock')!
    expect((stats.def.inject as () => { sessions: unknown })().sessions).toBeDefined()
    const options = h.registrations.find(registration => registration.def.name === 'conversation.input.model.options')!
    expect(options.def.id).toBe('fusion-sidekick-options')
    expect(options.component).toBeTypeOf('function')
  })

  it('gives the Sidekick rows the trusted session, executor, readiness and native catalog face', async () => {
    h.registrations.length = 0
    h.injections.length = 0
    h.effects.length = 0
    apply(stubContext() as never)
    const injection = h.injections.find(entry => entry.name === 'conversation.input.model.options')!
    injection.cb()
    const options = h.registrations.find(registration => registration.def.name === 'conversation.input.model.options')!
    const inject = options.def.inject as (sessionId: string) => {
      sessions: unknown
      execute: (line: string) => Promise<{ ok: boolean; text: string }>
      readiness: unknown
      catalog: () => Promise<unknown>
    }
    const face = inject('session-1')
    expect(face.sessions).toBeDefined()
    expect(face.readiness).toBeDefined()
    expect(typeof face.execute).toBe('function')
    h.catalog = { ok: true, value: { groups: [] } }
    await expect(face.catalog()).resolves.toEqual({ groups: [] })
    h.catalog = { ok: false, error: { code: 'catalog/failed', message: 'unavailable' } }
    await expect(face.catalog()).rejects.toThrow(/catalog\/failed: unavailable/u)
  })

  it('installs the owned sidebar workspace through the real top-level injection', () => {
    h.registrations.length = 0
    h.injections.length = 0
    h.effects.length = 0
    h.workspaceDependencies = null
    h.workspaceRegistrations.length = 0
    h.workspaceInjections.length = 0
    h.workspaceTabTypes.length = 0
    h.resourceProviders.length = 0
    for (const spy of Object.values(h.controller)) spy.mockClear()
    const ctx = stubContext()
    apply(ctx as never)

    expect(h.workspaceDependencies).toEqual(['sidebarRight', 'sidebarRightTabs', 'resources', 'uiWorkspace'])
    expect(h.resourceProviders).toHaveLength(1)
    expect(h.workspaceTabTypes).toHaveLength(1)
    const tabType = h.workspaceTabTypes[0]!
    expect(tabType).toMatchObject({
      id: 'fusion-sidekick',
      kind: 'fusionchat',
      patterns: ['dsh-resource://fusionchat/**'],
      priority: 'builtin',
    })
    const canOpen = tabType.canOpen as (address: string) => boolean
    expect(canOpen(fusionSidekickAddress('lead-1', 'sidekick-1'))).toBe(true)
    expect(canOpen('dsh-resource://other/session/sidekick-1?lead=lead-1')).toBe(false)
    expect((tabType.title as () => string)()).toBe('sidekickPaneTitle')
    expect(h.controller.installSidekickWorkspace).toHaveBeenCalledTimes(1)

    const sidebarInjection = h.workspaceInjections.find(injection => injection.name === 'sidebar.right.pane.tab')
    const conversationInjection = h.workspaceInjections.find(injection => injection.name === 'fusion.sidekick.conversation')
    expect(sidebarInjection).toBeDefined()
    expect(conversationInjection).toBeDefined()
    sidebarInjection!.cb()
    conversationInjection!.cb()

    const pane = h.workspaceRegistrations.find(registration => registration.def.name === 'sidebar.right.pane.tab')
    expect(pane).toBeDefined()
    expect(pane!.def.key).toBe('fusion-sidekick')
    expect(pane!.def.children).toEqual({ 'fusion.sidekick.conversation': { kind: 'single', scope: 'session' } })
    expect(h.registrations.some(registration => registration.def.name === 'sidebar.right.pane.tab')).toBe(false)
    const conversation = h.workspaceRegistrations.find(registration => registration.def.name === 'fusion.sidekick.conversation')
    expect(conversation).toBeDefined()
    expect(conversation!.component).toBeTypeOf('function')

    const face = (pane!.def.inject as () => {
      workbench: {
        sessions: unknown
        returnToCurrent: (lead: string, current: string) => boolean
        openHistory: (lead: string, sidekick: string) => boolean
      }
    })()
    expect(face.workbench.sessions).toBeDefined()
    expect(face.workbench.returnToCurrent('lead-1', 'sidekick-current')).toBe(true)
    expect(h.controller.returnToCurrentSidekick).toHaveBeenCalledTimes(1)
    expect(h.controller.returnToCurrentSidekick).toHaveBeenCalledWith(ctx, 'lead-1', 'sidekick-current')
    expect(face.workbench.openHistory('lead-1', 'sidekick-old')).toBe(true)
    expect(h.controller.selectSidekickHistory).toHaveBeenCalledTimes(1)
    expect(h.controller.selectSidekickHistory).toHaveBeenCalledWith(ctx, 'lead-1', 'sidekick-old')
  })

  it('releases the Sidekick menu overlay when the plugin effect is disposed', () => {
    h.registrations.length = 0
    h.injections.length = 0
    h.effects.length = 0
    apply(stubContext() as never)
    for (const effect of h.effects) {
      if (typeof effect === 'function') effect()
    }
    expect(h.effects).toContain('menu-disposed')
  })
})
