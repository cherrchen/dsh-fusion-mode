/**
 * Browser half of the dsh-fusion-mode plugin.
 *
 * The client graph mounts this module from the bare-package-name loader row.
 * The product surface is native-first:
 *
 * - the Lead conversation keeps its native composer and gains a compact status
 *   strip, the approval and Recovery panels, the read-only Global Plan counts,
 *   folded statistics and the two-layer Lead/Sidekick model menu;
 * - overall Stop, Pause and Resume are compact controls before the native submit
 *   action, so Send and Stop stay independent operations;
 * - the Sidekick is a right-Sidebar pane backed by the native Conversation
 *   factory, a read-only composer takeover and the history selector;
 * - the Hero chip hides the internal Sidekick preset while keeping every other
 *   native mode; handoff events render as independent Conversation nodes;
 * - approvals and Recovery publish display-only pending interactions so the
 *   native sidebar warning dot appears on the owning Lead.
 *
 * No new Remote endpoint, forwarded event, HTTP route or RPC prefix exists. The
 * only read channel is the native Session projection face, and every write is
 * the trusted `/fusion` command.
 *
 * @module dsh-fusion-mode/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-session-projection/types'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { FUSION_SIDEBAR_TAB_ID, FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import {
  FusionSidekickTab, HeroPreset, ReadOnlyComposer, SidekickConversation,
  fusionChatResourceProvider, selectFusionSidekickComposer,
} from './components.tsx'
import type { FusionModelCatalogLike } from './control.tsx'
import { FusionStatusStrip } from './control.tsx'
import { FusionControls } from './controls.tsx'
import {
  clientSessions, installPendingInteractions, installSidekickWorkspace, returnToCurrentSidekick,
  selectSidekickHistory, setSidekickVisible,
} from './controller.ts'
import { FusionLiveness, type FusionConnectionSource } from './connection.ts'
import { installFusionHandoffs } from './handoffs.tsx'
import { en, FUSION_NS, zh } from './locales.ts'
import { workbenchFace } from './workbench.tsx'

export { CHANNEL, FUSION_MODE_ID, FUSION_MODE_PACKAGE_NAME } from '@dsh-fusion-mode/contracts'
export { en, zh, type FusionStrings } from './locales.ts'

/** Locale namespace owned by this plugin. */
export const LOCALE_NAMESPACE = FUSION_NS

/** Controlled vocabulary re-export kept from the M1 client module. */
export type { FusionStrings as FusionClientStrings } from './locales.ts'

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Bounded read-only projection published by the Fusion Host. */
    fusion: FusionProjectionView
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** A Fusion Sidekick pane holding its native Session for as long as the tab is open. */
    fusionSidekick: unknown
  }
}

/** The client-side services this module consumes. */
export const inject = [
  'connection',
  'sessions',
  'slots',
  'locale',
  'remote',
  'remote.commands',
  'remote.session',
  'remote.agentPresets',
  'uiSession',
  'uiConversation',
  'sidebarRight',
]

/**
 * Read the native browser connection source, when the wire service is mounted.
 * @param ctx - browser client context.
 * @returns the connection source, or undefined before the wire root exists.
 */
function connectionSourceOf(ctx: ClientContext): FusionConnectionSource | undefined {
  const service = ctx.get('connection') as unknown as FusionConnectionSource | undefined
  return service !== undefined && typeof service.getSnapshot === 'function' ? service : undefined
}

/**
 * Register this plugin's client-side contributions.
 *
 * Every registration rides the caller's fiber effect, so unloading the plugin
 * removes the slots, controllers, resource owner, pane, menu and pending
 * displays together.
 * @param ctx - the browser client context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(FUSION_NS, { en, zh }), 'dsh-fusion-mode:locale')
  const t = ctx.locale.bind(FUSION_NS)
  const sessions = clientSessions(ctx)
  const connection = connectionSourceOf(ctx)
  // A cheap, model-free read is the second liveness witness: the native wire
  // state alone can look connected across a blocked TCP path.
  const liveness = new FusionLiveness(async () => {
    try {
      const result = await ctx.remote.agentPresets.list()
      return result.ok
    } catch {
      return false
    }
  })
  /** Execute one trusted command in the current Slot Session. */
  const executor = (sessionId: string) => async (line: string) => {
    const result = await ctx.remote.commands.execute(sessionId as SessionId, line, [])
    if (!result.ok) return { ok: false, text: result.error.message }
    const execution = result.value
    if (execution === undefined) return { ok: false, text: 'unknown command' }
    return { ok: execution.result.kind === 'success', text: execution.result.text ?? '' }
  }

  ctx.effect(() => installPendingInteractions(ctx), 'dsh-fusion-mode:pending-displays')
  ctx.effect(() => installFusionHandoffs(ctx), 'dsh-fusion-mode:handoff-cards')
  ctx.inject(['sidebarRight', 'sidebarRightTabs', 'resources'], (scope) => {
    console.info('[dsh-fusion-mode] workspace services ready')
    try {
      scope.effect(() => scope.resources.register(fusionChatResourceProvider(sessions)), 'dsh-fusion-mode:sidekick-resource')
      scope.effect(() => scope.sidebarRightTabs.register({
        id: FUSION_SIDEBAR_TAB_ID,
        kind: FUSION_TAB_KIND,
        patterns: ['dsh-resource://fusionchat/**'],
        priority: 'builtin',
        canOpen: address => parseFusionSidekickAddress(address) !== undefined,
        title: () => t('sidekickPaneTitle'),
      }), 'dsh-fusion-mode:sidekick-tab-type')
      scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
        name: 'sidebar.right.pane.tab',
        key: FUSION_SIDEBAR_TAB_ID,
        locale: FUSION_NS,
        children: { 'fusion.sidekick.conversation': { kind: 'single', scope: 'session' } },
        inject: () => ({
          workbench: workbenchFace(
            sessions,
            (lead, current) => returnToCurrentSidekick(ctx, lead, current),
            (lead, sidekick) => selectSidekickHistory(ctx, lead, sidekick),
          ),
        }),
      } as never, FusionSidekickTab as never))
      scope.slots.inject('fusion.sidekick.conversation', () => scope.slots.register({
        name: 'fusion.sidekick.conversation',
        locale: FUSION_NS,
      }, SidekickConversation))
      scope.effect(() => installSidekickWorkspace(scope), 'dsh-fusion-mode:sidekick-workspace')
    } catch (error) {
      console.error('[dsh-fusion-mode] workspace installation failed: ' + String(error))
    }
  })

  ctx.slots.inject('conversation.composer', () => ctx.slots.register({
    name: 'conversation.composer',
    priority: 0,
    locale: FUSION_NS,
    select: (owner) => selectFusionSidekickComposer(owner, sessions),
    inject: () => ({ label: t('readOnlyNotice') }),
  }, ReadOnlyComposer))

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'fusion-status',
    order: 5,
    locale: FUSION_NS,
    inject: (sessionId: SessionId) => ({
      sessions,
      execute: executor(String(sessionId)),
      connection,
      liveness,
      setSidekickVisible: (sidekickSessionId: string, visible: boolean) => setSidekickVisible(ctx, String(sessionId), sidekickSessionId, visible),
      returnToCurrent: (currentSidekickSessionId: string | null) => returnToCurrentSidekick(ctx, String(sessionId), currentSidekickSessionId),
      openTabs: ctx.sidebarRight.openTabs,
    }),
  }, FusionStatusStrip))

  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'fusion-controls',
    order: 5,
    locale: FUSION_NS,
    inject: (sessionId: SessionId) => ({
      sessions,
      execute: executor(String(sessionId)),
      connection,
      liveness,
      catalog: async (): Promise<FusionModelCatalogLike> => {
        const result = await ctx.remote.session.modelCatalog()
        if (!result.ok) throw new Error(result.error.code + ': ' + result.error.message)
        return result.value
      },
    }),
  }, FusionControls))

  ctx.slots.inject('conversation.hero.agentPreset', () => ctx.slots.register({
    name: 'conversation.hero.agentPreset',
    // The shipped chip registers at the default priority; a lower priority
    // shadows it with the same roster minus the internal execution preset.
    priority: -1,
    locale: FUSION_NS,
    inject: () => ({
      load: async () => {
        const result = await ctx.remote.agentPresets.list()
        if (!result.ok) throw new Error(result.error.code + ': ' + result.error.message)
        return result.value.presets
      },
      apply: async (target: string, id: string) => {
        const result = await ctx.remote.agentPresets.select(target as SessionId, id)
        return result.ok ? { ok: true } : { ok: false, message: result.error.message }
      },
    }),
  }, HeroPreset))
}
