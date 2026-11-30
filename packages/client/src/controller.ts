/**
 * Client controllers of the Fusion Foundation surfaces.
 *
 * Two display-only controllers ride native client services:
 *
 * - Pending interactions publish the *display* of a real Sidekick approval or
 *   Recovery case on the owning Lead Session, which is what makes the native
 *   sidebar warning dot appear. The value is never a `PendingApproval`: no
 *   native component can settle it, and the durable Host transaction remains
 *   the only settlement path.
 * - Sidekick workspace navigation opens the read-only pane only while its Lead
 *   is on screen, honours a per-Lead visibility preference, and records a user
 *   close as "keep it closed" instead of treating the layout as control state.
 *
 * @module @dsh-fusion-mode/client/controller
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionPendingInteractionBase } from '@deepseek-ai/dsh-client-ui-session/client'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { FUSION_TAB_KIND, fusionSidekickAddress, parseFusionSidekickAddress } from './address.ts'
import { leadStoreOf, parseFusionView, type FusionLeadStore } from './projection.ts'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'

/** One display-only pending interaction published for a Lead row. */
export interface FusionPendingDisplay extends SessionPendingInteractionBase {
  /** Native display vocabulary: approval or a question-like recovery decision. */
  readonly kind: 'approval' | 'question'
  /** Approval occurrence, for an approval display. */
  readonly approvalId: string | null
  /** Recovery occurrence, for a recovery display. */
  readonly recoveryCaseId: string | null
  /** Aggregate version the display describes. */
  readonly stateVersion: number
}

/**
 * Resolve the browser Session controller from the Cordis context.
 *
 * The host and the browser both publish a service named `sessions`, but their
 * declared faces differ. This module runs only in the browser, so this is the
 * one boundary where the client face is asserted instead of letting a host-face
 * merge (present when both halves are type-checked together) mis-type it.
 * @param ctx - browser client context.
 * @returns the browser Session controller.
 */
export function clientSessions(ctx: ClientContext): ISessions {
  return ctx.get('sessions') as unknown as ISessions
}

/** Browser preference key of the Sidekick pane visibility. */
const VISIBILITY_KEY = 'dsh-fusion-mode.sidekick-visible.v1'

/** Read the per-Lead visibility preferences. */
function readVisibility(): Record<string, boolean> {
  try {
    const raw = globalThis.localStorage?.getItem(VISIBILITY_KEY)
    if (raw === null || raw === undefined) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [lead, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') result[lead] = value
    }
    return result
  } catch {
    return {}
  }
}

/** Persist the per-Lead visibility preferences. */
function writeVisibility(preferences: Record<string, boolean>): void {
  try {
    globalThis.localStorage?.setItem(VISIBILITY_KEY, JSON.stringify(preferences))
  } catch {
    // A browser that forbids storage keeps the in-memory preference only.
  }
}

/**
 * Publish display-only pending interactions from the Session list summary.
 *
 * Summary projection values are the bounded view the native list already
 * carries; no extra Session open, subscription or model request is created.
 * @param ctx - client root context.
 * @returns a disposer.
 */
export function installPendingInteractions(ctx: ClientContext): () => void {
  const publish = ctx.uiSession.registerPendingInteraction<FusionPendingDisplay>(interaction =>
    interaction.kind === 'approval' ? -1 : -2)
  const active = new Map<string, () => void>()
  const subscriptions = new Map<string, () => void>()

  /** Every opened Fusion Lead, read from its live projection face. */
  const boundViews = (): Map<string, FusionProjectionView> => {
    const sessions = clientSessions(ctx)
    const views = new Map<string, FusionProjectionView>()
    for (const id of sessions.list.getSnapshot().ids) {
      const store = leadStoreOf(sessions, String(id))
      if (store === undefined) continue
      const view = store.getSnapshot()
      if (view === null || !view.present) continue
      views.set(String(id), view)
    }
    return views
  }

  const reconcile = (): void => {
    const sessions = clientSessions(ctx)
    // Follow each opened Lead face so an approval that does not change the
    // Session list summary still updates the native warning.
    const live = new Map<string, FusionLeadStore>()
    for (const id of sessions.list.getSnapshot().ids) {
      const store = leadStoreOf(sessions, String(id))
      if (store === undefined) continue
      live.set(String(id), store)
      if (!subscriptions.has(String(id))) subscriptions.set(String(id), store.subscribe(reconcile))
    }
    for (const [id, unsubscribe] of [...subscriptions.entries()]) {
      if (live.has(id)) continue
      unsubscribe()
      subscriptions.delete(id)
    }
    const wanted = new Map<string, FusionPendingDisplay>()
    const add = (view: FusionProjectionView): void => {
      if (!view.present) return
      for (const approval of view.approvals) {
        const key = 'fusion-approval:' + view.leadSessionId + ':' + approval.approvalId
        wanted.set(key, {
          key,
          kind: 'approval',
          sessionId: view.leadSessionId as FusionPendingDisplay['sessionId'],
          approvalId: approval.approvalId,
          recoveryCaseId: null,
          stateVersion: view.stateVersion,
        })
      }
      if (view.recovery !== null) {
        const key = 'fusion-recovery:' + view.leadSessionId + ':' + view.recovery.caseId
        wanted.set(key, {
          key,
          kind: 'question',
          sessionId: view.leadSessionId as FusionPendingDisplay['sessionId'],
          approvalId: null,
          recoveryCaseId: view.recovery.caseId,
          stateVersion: view.stateVersion,
        })
      }
    }
    for (const view of boundViews().values()) add(view)
    // A background Lead whose bound face is not open still announces a pending
    // interaction from the bounded list summary, when the Host included it.
    for (const summary of Object.values(sessions.list.getSnapshot().byId)) {
      const raw = summary.projectionValues?.fusion
      if (raw === undefined) continue
      const parsed = parseFusionView(raw, String(summary.id))
      if (parsed.view !== null) add(parsed.view)
    }
    for (const [key, dispose] of [...active.entries()]) {
      if (wanted.has(key)) continue
      dispose()
      active.delete(key)
    }
    for (const [key, interaction] of wanted.entries()) {
      if (active.has(key)) continue
      active.set(key, publish(interaction, async () => undefined))
    }
  }
  const unsubscribe = clientSessions(ctx).list.subscribe(reconcile)
  reconcile()
  return () => {
    unsubscribe()
    for (const dispose of active.values()) dispose()
    active.clear()
    for (const dispose of subscriptions.values()) dispose()
    subscriptions.clear()
  }
}

/**
 * Install the Sidekick workspace navigation controller.
 *
 * The pane opens only for the Lead that is on screen, so the native right
 * column always acts on the Session that owns it. The controller never opens a
 * pane for an arbitrary Session, never creates a Session, and never changes
 * execution state when a pane is hidden.
 * @param ctx - client root context with the right-Sidebar services.
 * @returns a disposer.
 */
export function installSidekickWorkspace(ctx: ClientContext): () => void {
  const preferences = readVisibility()
  const lastAutoOpen = new Map<string, string>()
  const wasOpen = new Set<string>()
  const subscriptions = new Map<string, () => void>()
  const retries = new Map<string, number>()
  const warned = new Set<string>()
  let retryTimer: ReturnType<typeof setTimeout> | null = null

  const tabs = (): readonly { readonly sessionId: string; readonly tabId: string; readonly kind: string; readonly contentId: string }[] =>
    ctx.sidebarRight.openTabs.getSnapshot() as readonly { readonly sessionId: string; readonly tabId: string; readonly kind: string; readonly contentId: string }[]

  const scheduleRetry = (lead: string): void => {
    const count = retries.get(lead) ?? 0
    if (count >= 20) return
    retries.set(lead, count + 1)
    if (retryTimer !== null) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      reconcile()
    }, 400)
  }

  const reconcile = (): void => {
    const sessions = clientSessions(ctx)
    const mounted = ctx.sidebarRight.mounted.getSnapshot()
    const list = sessions.list.getSnapshot()
    const open = tabs()
    const live = new Map<string, FusionLeadStore>()
    for (const id of list.ids) {
      const store = leadStoreOf(sessions, String(id))
      if (store === undefined) continue
      live.set(String(id), store)
      if (!subscriptions.has(String(id))) subscriptions.set(String(id), store.subscribe(reconcile))
    }
    for (const [id, unsubscribe] of [...subscriptions.entries()]) {
      if (live.has(id)) continue
      unsubscribe()
      subscriptions.delete(id)
    }
    for (const [lead, store] of live.entries()) {
      const view = store.getSnapshot()
      if (view === null || !view.present || view.sidekickSessionId === null) continue
      const sidekick = view.sidekickSessionId
      const address = fusionSidekickAddress(lead, sidekick)
      const present = open.some(tab => tab.sessionId === lead && tab.kind === FUSION_TAB_KIND
        && parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId === sidekick)
      if (present) {
        wasOpen.add(lead)
        retries.delete(lead)
        continue
      }
      if (wasOpen.has(lead)) {
        // The user closed the tab through the native column. Layout is not
        // business state: only the display preference changes.
        wasOpen.delete(lead)
        if (preferences[lead] !== false) {
          preferences[lead] = false
          writeVisibility(preferences)
        }
      }
      if (mounted !== lead || preferences[lead] === false) continue
      if (lastAutoOpen.get(lead) === sidekick) continue
      try {
        ctx.sidebarRight.openResource(address, { kind: FUSION_TAB_KIND, preferNewPane: true })
        lastAutoOpen.set(lead, sidekick)
        wasOpen.add(lead)
        retries.delete(lead)
      } catch (error) {
        // The on-screen store may not be minted yet; retry shortly. This is a
        // UI mount race, not a business wait. Warn once per Lead so a real
        // wiring error stays visible without flooding the console.
        if (!warned.has(lead)) {
          warned.add(lead)
          console.warn('[dsh-fusion-mode] Sidekick pane open failed for ' + lead + ': ' + String(error))
        }
        scheduleRetry(lead)
      }
    }
  }
  const unsubscribers = [
    clientSessions(ctx).list.subscribe(reconcile),
    ctx.sidebarRight.mounted.subscribe(reconcile),
    ctx.sidebarRight.openTabs.subscribe(reconcile),
  ]
  reconcile()
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe()
    for (const unsubscribe of subscriptions.values()) unsubscribe()
    subscriptions.clear()
    if (retryTimer !== null) clearTimeout(retryTimer)
  }
}

/**
 * Show or hide one Sidekick pane from the Fusion control surface.
 * @param ctx - client root context.
 * @param leadSessionId - owning Lead.
 * @param sidekickSessionId - Sidekick identity.
 * @param visible - requested visibility.
 * @returns whether the requested state is now true (the tab is open).
 */
export function setSidekickVisible(ctx: ClientContext, leadSessionId: string, sidekickSessionId: string, visible: boolean): boolean {
  const address = fusionSidekickAddress(leadSessionId, sidekickSessionId)
  const preferences = readVisibility()
  preferences[leadSessionId] = visible
  writeVisibility(preferences)
  const tabs = ctx.sidebarRight.openTabs.getSnapshot() as readonly { readonly sessionId: string; readonly tabId: string; readonly kind: string; readonly contentId: string }[]
  if (!visible) {
    const tab = tabs.find(entry => entry.sessionId === leadSessionId && entry.kind === FUSION_TAB_KIND
      && parseFusionSidekickAddress(entry.contentId)?.sidekickSessionId === sidekickSessionId)
    if (tab !== undefined && ctx.sidebarRight.mounted.getSnapshot() === leadSessionId) ctx.sidebarRight.close(tab.tabId as never)
    return false
  }
  if (ctx.sidebarRight.mounted.getSnapshot() !== leadSessionId) return false
  try {
    ctx.sidebarRight.openResource(address, { kind: FUSION_TAB_KIND, preferNewPane: true })
    return true
  } catch {
    return false
  }
}
