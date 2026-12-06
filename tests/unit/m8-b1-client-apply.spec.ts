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
vi.mock('../../packages/client/src/controls.tsx', () => ({ FusionControls: () => null }))
vi.mock('../../packages/client/src/model-options.tsx', () => ({
  SidekickOptions: () => null,
  sidekickMenuStore: { dispose: () => { h.effects.push('menu-disposed') } },
}))
vi.mock('../../packages/client/src/controller.ts', () => ({
  clientSessions: () => ({
    list: { getSnapshot: () => ({ ids: [] }), subscribe: () => () => undefined },
    binding: () => undefined,
  }),
  installPendingInteractions: () => () => undefined,
  installSidekickWorkspace: () => () => undefined,
  returnToCurrentSidekick: () => true,
  selectSidekickHistory: () => true,
  setSidekickVisible: () => true,
}))
vi.mock('../../packages/client/src/connection.ts', () => ({
  FusionReadiness: class {
    dispose(): void {}
    snapshotFor(): { canWrite: boolean; phase: string } { return { canWrite: false, phase: 'offline' } }
  },
}))
vi.mock('../../packages/client/src/handoffs.tsx', () => ({ installFusionHandoffs: () => () => undefined }))
vi.mock('../../packages/client/src/settings.tsx', () => ({ registerFusionSettings: () => undefined }))
vi.mock('../../packages/client/src/workbench.tsx', () => ({ workbenchFace: () => ({}) }))

import { apply } from '../../packages/client/src/index.ts'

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
      session: { modelCatalog: async () => h.catalog },
      agentPresets: {
        list: async () => ({ ok: true, value: { presets: [] } }),
        select: async () => ({ ok: true }),
      },
    },
    // The workspace-services scope registers sidebar tabs the B1-C change does
    // not touch; the stub keeps that composed scope out of this wiring test.
    inject: () => () => undefined,
    slots: {
      inject: (name: string, callback: () => unknown) => { h.injections.push({ name, cb: callback }); return () => undefined },
      register: (def: Record<string, unknown>, component: unknown) => { h.registrations.push({ def, component }); return () => undefined },
    },
    sidebarRight: { openTabs: { getSnapshot: () => [], subscribe: () => () => undefined } },
  }
}

describe('M8-B1-C client apply wiring', () => {
  it('registers the run controls and the Sidekick rows in the native slots', async () => {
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
    injectionOf('conversation.input.right')()
    injectionOf('conversation.input.model.options')()
    injectionOf('conversation.hero.agentPreset')()
    const names = h.registrations.map(registration => registration.def.name)
    expect(names).toContain('conversation.input.right')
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
      returnToCurrent: (currentSidekickSessionId: string | null) => boolean
      openTabs: unknown
    })('session-1')
    expect(typeof approvalFace.execute).toBe('function')
    expect(approvalFace.setSidekickVisible('sidekick-1', true)).toBe(true)
    expect(approvalFace.returnToCurrent('sidekick-1')).toBe(true)
    expect(approvalFace.openTabs).toBeDefined()
    const stats = h.registrations.find(registration => registration.def.name === 'conversation.composer.dock')!
    expect((stats.def.inject as () => { sessions: unknown })().sessions).toBeDefined()
    const options = h.registrations.find(registration => registration.def.name === 'conversation.input.model.options')!
    expect(options.def.id).toBe('fusion-sidekick-options')
    expect(options.component).toBeTypeOf('function')
    const controls = h.registrations.find(registration => registration.def.name === 'conversation.input.right')!
    expect(controls.def.id).toBe('fusion-controls')
    const controlsFace = (controls.def.inject as (sessionId: string) => { execute: unknown; catalog: unknown })('session-1')
    expect(typeof controlsFace.execute).toBe('function')
    expect(typeof controlsFace.catalog).toBe('function')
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
