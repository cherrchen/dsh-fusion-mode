/**
 * Browser half of the dsh-fusion-mode plugin.
 *
 * The client graph mounts this module from the bare-package-name loader row.
 * The product surface is native-first:
 *
 * - the Lead conversation keeps its native composer and gains a compact status
 *   strip, native held-approval and Recovery cards, the read-only Global Plan
 *   dock entry, the aggregate statistics pill and Sidekick model options;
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
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the native configuration-form service the settings page and the
// auto-open preference read.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-session-projection/types'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { FUSION_SIDEBAR_TAB_ID, FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import {
  FusionSidekickTab, HeroPreset, ReadOnlyComposer, SidekickConversation,
  fusionChatResourceProvider, selectFusionSidekickComposer,
} from './components.tsx'
import type { FusionModelCatalogLike } from './catalog.ts'
import { FusionStatusStrip } from './control.tsx'
import { FusionApprovalsDock } from './approval.tsx'
import { FusionRecoveryDock } from './recovery-card.tsx'
import { recoveryObservationStore } from './recovery.ts'
import { FusionGlobalPlanDock } from './plan.tsx'
import { FusionStatsPill } from './stats-pill.tsx'
import { FusionControls } from './controls.tsx'
import { SidekickOptions, sidekickMenuStore } from './model-options.tsx'
import {
  clientSessions, installPendingInteractions, installSidekickWorkspace, returnToCurrentSidekick,
  selectSidekickHistory, setSidekickVisible,
} from './controller.ts'
import { FusionReadiness, type ConnectionLike } from './connection.ts'
import { installFusionHandoffs } from './handoffs.tsx'
import { registerFusionSettings } from './settings.tsx'
import { en, FUSION_NS, zh } from './locales.ts'
import { workbenchFace } from './workbench.tsx'
import { FUSION_SERVICE_ENTRY_ID } from '@dsh-fusion-mode/contracts'

/**
 * Read the native first-Sidekick auto-open preference.
 *
 * The plugin's native settings document is the only authority. A deployment that
 * does not serve it falls back to the frozen product default (open once); the
 * retired browser-local value is never consulted, so a stale local preference
 * cannot override what the user saved in the native settings.
 * @param ctx - browser client context.
 * @returns whether the workspace opens itself for a newly created Sidekick.
 */
function autoOpenSidekickPreference(ctx: ClientContext): boolean {
  const forms = ctx.get('configForms')
  if (forms === undefined) return true
  try {
    const snapshot = forms.get<{ ui?: { autoOpenSidekick?: unknown } }>(FUSION_SERVICE_ENTRY_ID).getSnapshot()
    if (snapshot.status !== 'ready' || snapshot.value === undefined) return true
    return snapshot.value.ui?.autoOpenSidekick !== false
  } catch {
    return true
  }
}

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
  // A cheap, model-free read is the second readiness witness: the native wire
  // state alone can look connected across a blocked TCP path, and it never
  // proves the Session projection is authoritative for the current generation.
  const readiness = new FusionReadiness({
    connection: ctx.get('connection') as ConnectionLike | undefined,
    sessions,
    probe: async () => {
      try {
        const result = await ctx.remote.agentPresets.list()
        return result.ok
      } catch {
        return false
      }
    },
  })
  ctx.effect(() => () => { readiness.dispose() }, 'dsh-fusion-mode:readiness')
  /** Execute one trusted command in the current Slot Session. */
  const executor = (sessionId: string) => async (line: string) => {
    // A command is never queued, replayed or retried: without a confirmed
    // current-generation projection the client refuses and says why.
    const current = readiness.snapshotFor(sessionId)
    if (!current.canWrite) {
      return { ok: false, text: t(current.phase === 'synchronizing' ? 'syncingNotice' : 'offlineNotice') }
    }
    const result = await ctx.remote.commands.execute(sessionId as SessionId, line, [])
    if (!result.ok) return { ok: false, text: result.error.message }
    const execution = result.value
    if (execution === undefined) return { ok: false, text: 'unknown command' }
    return { ok: execution.result.kind === 'success', text: execution.result.text ?? '' }
  }

  // The native Host model catalog through the shipped Remote call: the same
  // source the native Model Selector's directory reads. Both Fusion surfaces
  // render from it; neither keeps a second registry.
  const loadCatalog = async (): Promise<FusionModelCatalogLike> => {
    const result = await ctx.remote.session.modelCatalog()
    if (!result.ok) throw new Error(result.error.code + ': ' + result.error.message)
    return result.value
  }
  ctx.effect(() => () => { sidekickMenuStore.dispose() }, 'dsh-fusion-mode:sidekick-menu')
  ctx.effect(() => () => { recoveryObservationStore.dispose() }, 'dsh-fusion-mode:recovery-observations')

  // The native plugin settings page (deployment defaults, UI preference, About)
  // registers only when the settings domain is composed; every other surface
  // keeps working without it.
  registerFusionSettings(ctx)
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
      scope.effect(() => installSidekickWorkspace(scope, () => autoOpenSidekickPreference(ctx)), 'dsh-fusion-mode:sidekick-workspace')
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

  const inputDockInject = (sessionId: SessionId) => ({
    sessions,
    execute: executor(String(sessionId)),
    readiness,
    setSidekickVisible: (sidekickSessionId: string, visible: boolean) => setSidekickVisible(ctx, String(sessionId), sidekickSessionId, visible),
    returnToCurrent: (currentSidekickSessionId: string | null) => returnToCurrentSidekick(ctx, String(sessionId), currentSidekickSessionId),
    openTabs: ctx.sidebarRight.openTabs,
  })

  ctx.slots.inject('conversation.input.dock', function* () {
    yield ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'fusion-global-plan',
      order: 1,
      locale: FUSION_NS,
      inject: (_sessionId: SessionId) => ({ sessions }),
    }, FusionGlobalPlanDock)
    yield ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'fusion-approvals',
      order: 2,
      locale: FUSION_NS,
      inject: inputDockInject,
    }, FusionApprovalsDock)
    yield ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'fusion-recovery',
      order: 3,
      locale: FUSION_NS,
      inject: inputDockInject,
    }, FusionRecoveryDock)
    yield ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'fusion-status',
      order: 5,
      locale: FUSION_NS,
      inject: inputDockInject,
    }, FusionStatusStrip)
  })

  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'fusion-stats',
    order: 2,
    locale: FUSION_NS,
    inject: () => ({ sessions }),
  }, FusionStatsPill))

  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'fusion-controls',
    order: 5,
    locale: FUSION_NS,
    inject: (sessionId: SessionId) => ({
      sessions,
      execute: executor(String(sessionId)),
      readiness,
      catalog: loadCatalog,
    }),
  }, FusionControls))

  // Native Model Selector composition: the Sidekick rows ride the public
  // options list slot the native selector renders inside its root pane. The
  // native model seat and its label slot stay untouched.
  ctx.slots.inject('conversation.input.model.options', () => ctx.slots.register({
    name: 'conversation.input.model.options',
    id: 'fusion-sidekick-options',
    locale: FUSION_NS,
    inject: (sessionId: SessionId) => ({
      sessions,
      execute: executor(String(sessionId)),
      readiness,
      catalog: loadCatalog,
    }),
  }, SidekickOptions))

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
