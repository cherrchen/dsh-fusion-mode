/**
 * Client controllers of the Fusion product surfaces.
 *
 * Three display-only controllers ride native client services:
 *
 * - Pending interactions publish the *display* of a real Sidekick approval or
 *   Recovery case on the owning Lead Session, which is what makes the native
 *   sidebar warning dot appear. The value is never a `PendingApproval`: no
 *   native component can settle it, and the durable Host transaction remains
 *   the only settlement path.
 * - Sidekick workspace navigation opens the read-only pane only while its Lead
 *   is on screen, honours a per-Lead visibility preference, follows a new
 *   Sidekick only when the user is not reading history, and records a user close
 *   as "keep it closed" instead of treating the layout as control state.
 * - The Sidekick history selection is a transient navigation fact: it never
 *   activates a Session, never creates a model request and never changes which
 *   Agent owns the collaboration domain.
 *
 * Both preferences live in browser storage keyed by the Lead Session; the Host
 * is never asked to persist layout. A missing storage API keeps the in-memory
 * preference only.
 *
 * @module @dsh-fusion-mode/client/controller
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionPendingInteractionBase } from '@deepseek-ai/dsh-client-ui-session/client'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { FUSION_TAB_KIND, fusionSidekickAddress, parseFusionSidekickAddress } from './address.ts'
import { leadStoreOf, parseFusionView, type FusionLeadStore } from './projection.ts'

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

/** Durable display preferences of the Fusion client. */
export interface FusionPreferences {
  /** Auto-open the Sidekick pane the first time a real Sidekick is created. */
  readonly autoOpenSidekick: boolean
}

/** Browser storage key of the display preferences. */
const PREFERENCES_KEY = 'dsh-fusion-mode.preferences.v1'

/** Browser storage key of the legacy per-Lead visibility map (read for migration). */
const LEGACY_VISIBILITY_KEY = 'dsh-fusion-mode.sidekick-visible.v1'

/** Default preferences: the frozen product design opens the first Sidekick. */
const DEFAULT_PREFERENCES: FusionPreferences = { autoOpenSidekick: true }

/** Read the display preferences, tolerating a browser without storage. */
export function readPreferences(): FusionPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(PREFERENCES_KEY)
    if (raw === null || raw === undefined) return { ...DEFAULT_PREFERENCES }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ...DEFAULT_PREFERENCES }
    const record = parsed as Record<string, unknown>
    return { autoOpenSidekick: record.autoOpenSidekick !== false }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

/** Persist one display preference and re-open the workspace controller. */
export function writePreferences(preferences: FusionPreferences): void {
  try {
    globalThis.localStorage?.setItem(PREFERENCES_KEY, JSON.stringify({ autoOpenSidekick: preferences.autoOpenSidekick }))
  } catch {
    // A browser that forbids storage keeps the in-memory preference only.
  }
}

/** Read the per-Lead pane visibility map. */
function readVisibility(): Record<string, boolean> {
  try {
    const raw = globalThis.localStorage?.getItem(PREFERENCES_KEY)
    if (raw !== null && raw !== undefined) {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const visibility = (parsed as Record<string, unknown>).visibility
        if (typeof visibility === 'object' && visibility !== null && !Array.isArray(visibility)) {
          const result: Record<string, boolean> = {}
          for (const [lead, value] of Object.entries(visibility)) {
            if (typeof value === 'boolean') result[lead] = value
          }
          return result
        }
      }
    }
    const legacy = globalThis.localStorage?.getItem(LEGACY_VISIBILITY_KEY)
    if (legacy === null || legacy === undefined) return {}
    const parsedLegacy: unknown = JSON.parse(legacy)
    if (typeof parsedLegacy !== 'object' || parsedLegacy === null || Array.isArray(parsedLegacy)) return {}
    const migrated: Record<string, boolean> = {}
    for (const [lead, value] of Object.entries(parsedLegacy)) {
      if (typeof value === 'boolean') migrated[lead] = value
    }
    return migrated
  } catch {
    return {}
  }
}

/** Persist the per-Lead pane visibility map. */
function writeVisibility(visibility: Record<string, boolean>): void {
  try {
    const preferences = readPreferences()
    globalThis.localStorage?.setItem(PREFERENCES_KEY, JSON.stringify({
      autoOpenSidekick: preferences.autoOpenSidekick,
      visibility,
    }))
  } catch {
    // A browser that forbids storage keeps the in-memory preference only.
  }
}

/** Transient "the user is reading this historical Sidekick" selections. */
const historySelections = new Map<string, string>()
const historyListeners = new Set<() => void>()
let historyVersion = 0

/** Notify selection subscribers. */
function notifyHistory(): void {
  historyVersion += 1
  for (const listener of historyListeners) listener()
}

/**
 * Read which historical Sidekick the user is viewing for one Lead.
 * @param leadSessionId - owning Lead.
 * @returns the historical Sidekick identity, or null for the current one.
 */
export function historySelectionOf(leadSessionId: string): string | null {
  return historySelections.get(leadSessionId) ?? null
}

/**
 * Subscribe to history selection changes.
 * @param listener - change callback.
 * @returns the disposer.
 */
export function subscribeHistorySelection(listener: () => void): () => void {
  historyListeners.add(listener)
  return () => { historyListeners.delete(listener) }
}

/** Read a monotonic selection version, so React can re-render on change. */
export function historySelectionVersion(): number {
  return historyVersion
}

/**
 * Open one historical Sidekick read-only.
 *
 * This is navigation only: it opens the resource for the persisted Session and
 * records the user's selection. It never resumes, activates or interrupts
 * anything, and it never changes which Agent owns the domain.
 * @param ctx - client root context.
 * @param leadSessionId - owning Lead.
 * @param sidekickSessionId - historical Sidekick identity.
 * @returns whether the pane open was issued while the Lead is on screen.
 */
export function selectSidekickHistory(ctx: ClientContext, leadSessionId: string, sidekickSessionId: string): boolean {
  historySelections.set(leadSessionId, sidekickSessionId)
  notifyHistory()
  if (ctx.sidebarRight.mounted.getSnapshot() !== leadSessionId) return false
  try {
    ctx.sidebarRight.openResource(fusionSidekickAddress(leadSessionId, sidekickSessionId), { kind: FUSION_TAB_KIND, preferNewPane: false })
    return true
  } catch {
    return false
  }
}

/**
 * Return from history to the current Sidekick.
 * @param ctx - client root context.
 * @param leadSessionId - owning Lead.
 * @param currentSidekickSessionId - current Sidekick, when one exists.
 * @returns whether the current pane is now open.
 */
export function returnToCurrentSidekick(ctx: ClientContext, leadSessionId: string, currentSidekickSessionId: string | null): boolean {
  historySelections.delete(leadSessionId)
  notifyHistory()
  const visibility = readVisibility()
  visibility[leadSessionId] = true
  writeVisibility(visibility)
  if (currentSidekickSessionId === null) return false
  if (ctx.sidebarRight.mounted.getSnapshot() !== leadSessionId) return false
  try {
    ctx.sidebarRight.openResource(fusionSidekickAddress(leadSessionId, currentSidekickSessionId), { kind: FUSION_TAB_KIND, preferNewPane: false })
    return true
  } catch {
    return false
  }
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

/** One open right-column tab of the Fusion pane. */
interface FusionTab {
  readonly sessionId: string
  readonly tabId: string
  readonly kind: string
  readonly contentId: string
}

/**
 * Install the Sidekick workspace navigation controller.
 *
 * The pane opens only for the Lead that is on screen, so the native right
 * column always acts on the Session that owns it. A new Sidekick never steals
 * the view while the user is reading history, and closing the pane changes no
 * execution state.
 * @param ctx - client root context with the right-Sidebar services.
 * @returns a disposer.
 */
export function installSidekickWorkspace(ctx: ClientContext): () => void {
  const visibility = readVisibility()
  // Sidekick identities this controller opened as the current view. An identity
  // in this set is a stale *current* view, not a user history choice, so a new
  // batch may follow it; an identity outside it was opened through the history
  // selector and must never be stolen.
  const openedAsCurrent = new Map<string, Set<string>>()
  const rememberCurrent = (lead: string, sidekick: string): void => {
    const existing = openedAsCurrent.get(lead) ?? new Set<string>()
    existing.add(sidekick)
    openedAsCurrent.set(lead, existing)
  }
  const wasOpen = new Set<string>()
  const subscriptions = new Map<string, () => void>()
  const retries = new Map<string, number>()
  const warned = new Set<string>()
  let retryTimer: ReturnType<typeof setTimeout> | null = null

  const tabs = (): readonly FusionTab[] =>
    ctx.sidebarRight.openTabs.getSnapshot() as readonly FusionTab[]

  const fusionTabOf = (lead: string): FusionTab | undefined => {
    const candidates = tabs().filter(tab => tab.sessionId === lead && tab.kind === FUSION_TAB_KIND)
    return candidates.at(-1)
  }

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

  const openCurrent = (lead: string, sidekick: string): void => {
    try {
      ctx.sidebarRight.openResource(fusionSidekickAddress(lead, sidekick), { kind: FUSION_TAB_KIND, preferNewPane: true })
      rememberCurrent(lead, sidekick)
      wasOpen.add(lead)
      retries.delete(lead)
    } catch (error) {
      // The on-screen store may not be minted yet; retry shortly. This is a UI
      // mount race, not a business wait. Warn once per Lead so a real wiring
      // error stays visible without flooding the console.
      if (!warned.has(lead)) {
        warned.add(lead)
        console.warn('[dsh-fusion-mode] Sidekick pane open failed for ' + lead + ': ' + String(error))
      }
      scheduleRetry(lead)
    }
  }

  const reconcile = (): void => {
    const sessions = clientSessions(ctx)
    const mounted = ctx.sidebarRight.mounted.getSnapshot()
    const list = sessions.list.getSnapshot()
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
    // Drop history selections whose Lead no longer has an open pane.
    for (const lead of [...historySelections.keys()]) {
      if (fusionTabOf(lead) === undefined && !live.has(lead)) historySelections.delete(lead)
    }
    for (const [lead, store] of live.entries()) {
      const view = store.getSnapshot()
      if (view === null || !view.present) continue
      const current = view.sidekickSessionId
      const tab = fusionTabOf(lead)
      const shown = tab === undefined ? null : parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId ?? null
      if (shown !== null) {
        wasOpen.add(lead)
        retries.delete(lead)
        if (current === null || shown === current) continue
        if (historySelectionOf(lead) !== null) continue
        const opened = openedAsCurrent.get(lead) ?? new Set<string>()
        if (opened.has(shown) && !opened.has(current)) {
          // The shown Sidekick is a stale current view: a new batch started and
          // the default behavior is to follow the newest active Sidekick. The
          // previous identity stays reachable through the history selector.
          // Open the newest current view first so the native column can split it
          // beside the Files pane, then retire the stale current tab. Closing
          // first could reuse the only pane and hide Files behind a tab.
          openCurrent(lead, current)
          const stale = tabs().find(entry => entry.sessionId === lead && entry.kind === FUSION_TAB_KIND
            && parseFusionSidekickAddress(entry.contentId)?.sidekickSessionId === shown)
          if (stale !== undefined && mounted === lead) {
            try {
              ctx.sidebarRight.close(stale.tabId as never)
            } catch {
              // Closing is best effort; the tab stays as navigation if refused.
            }
          }
          continue
        }
        // A Sidekick the user selected through the history selector stays put.
        historySelections.set(lead, shown)
        notifyHistory()
        continue
      }
      if (wasOpen.has(lead)) {
        // The user closed the tab through the native column. Layout is not
        // business state: only the display preference changes, and a closed
        // history view stops being "selected".
        wasOpen.delete(lead)
        historySelections.delete(lead)
        notifyHistory()
        if (visibility[lead] !== false) {
          visibility[lead] = false
          writeVisibility(visibility)
        }
      }
      if (current === null) continue
      if (mounted !== lead) continue
      if (historySelectionOf(lead) !== null) continue
      if (visibility[lead] === false) continue
      const opened = openedAsCurrent.get(lead) ?? new Set<string>()
      if (!readPreferences().autoOpenSidekick && !opened.has(current)) {
        // The user turned the automatic first open off; an explicit show still works.
        continue
      }
      if (opened.has(current)) continue
      openCurrent(lead, current)
    }
  }
  const unsubscribers = [
    clientSessions(ctx).list.subscribe(reconcile),
    ctx.sidebarRight.mounted.subscribe(reconcile),
    ctx.sidebarRight.openTabs.subscribe(reconcile),
    subscribeHistorySelection(reconcile),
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
  const visibility = readVisibility()
  visibility[leadSessionId] = visible
  writeVisibility(visibility)
  const tabs = ctx.sidebarRight.openTabs.getSnapshot() as readonly FusionTab[]
  if (!visible) {
    historySelections.delete(leadSessionId)
    notifyHistory()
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

/**
 * Read the display preferences with React freshness.
 * @returns the current preferences.
 */
export function currentPreferences(): FusionPreferences {
  return readPreferences()
}
