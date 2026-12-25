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
 *   is on screen, follows the newest current Sidekick while the user is not
 *   reading history, and cleans the pane up when the Sidekick it showed
 *   disappears. The automatic first open is the native plugin setting passed in
 *   by the bundle composition; closing the pane by hand records a per-Lead
 *   visibility preference instead of treating the layout as control state.
 * - The Sidekick history selection is a transient navigation fact: it never
 *   activates a Session, never creates a model request and never changes which
 *   Agent owns the collaboration domain.
 *
 * The only persisted layout preference is the per-Lead pane visibility keyed by
 * the Lead Session; the Host is never asked to persist layout. A missing storage
 * API keeps the in-memory preference only.
 *
 * Per-Lead workspace state follows the native Session binding object, never the
 * Session id alone: a replaced binding is a different native generation whose
 * projection face the old store can never drive.
 *
 * @module @dsh-fusion-preset/client/controller
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionPendingInteractionBase } from '@deepseek-ai/dsh-client-ui-session/client'
import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { ISessions, SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SidebarRightOpenTab } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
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

/** Persisted layout preferences of the Fusion client. */
export interface FusionPreferences {
  /** Per-Lead pane visibility, keyed by the Lead Session id. */
  readonly visibility: Readonly<Record<string, boolean>>
}

/** Browser storage key of the persisted layout preferences. */
const PREFERENCES_KEY = 'dsh-fusion-preset.preferences.v1'

/** Browser storage key of the legacy per-Lead visibility map (read for migration). */
const LEGACY_VISIBILITY_KEY = 'dsh-fusion-preset.sidekick-visible.v1'

/**
 * Read the persisted layout preferences.
 *
 * The legacy per-Lead visibility map migrates on read. The retired global
 * auto-open value is not part of this object: automatic opening belongs to the
 * native plugin setting, and a stale browser value must not contradict it.
 * @returns the per-Lead pane visibility preference.
 */
export function readPreferences(): FusionPreferences {
  return { visibility: readVisibilityMap() }
}

/**
 * Persist the per-Lead pane visibility map.
 * @param preferences - layout preferences to persist.
 */
export function writePreferences(preferences: FusionPreferences): void {
  try {
    globalThis.localStorage?.setItem(PREFERENCES_KEY, JSON.stringify({ visibility: { ...preferences.visibility } }))
  } catch {
    // A browser that forbids storage keeps the in-memory preference only.
  }
}

/**
 * Read the retired global auto-open preference of the previous client build.
 *
 * Automatic first opening is owned by the native plugin setting
 * `ui.autoOpenSidekick`. This value is read only so a native settings migration
 * can adopt a user's old choice once; it is never a fallback, because a stale
 * value would contradict the setting the settings page shows.
 * @returns the legacy value, or undefined when the old build never stored one.
 */
export function readLegacyAutoOpenSidekick(): boolean | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(PREFERENCES_KEY)
    if (raw === null || raw === undefined) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const value = (parsed as Record<string, unknown>).autoOpenSidekick
    return typeof value === 'boolean' ? value : undefined
  } catch {
    return undefined
  }
}

/** Read the per-Lead pane visibility map, including the legacy map on first read. */
function readVisibilityMap(): Record<string, boolean> {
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

/** Sources of the per-Lead automatic first-open decision. */
export interface AutoOpenSources {
  /** Native plugin setting `ui.autoOpenSidekick`, the global authority. */
  readonly nativeAutoOpen: boolean
  /** Explicit per-Lead visibility preference, undefined when the user never chose. */
  readonly leadPreference: boolean | undefined
  /** Retired localStorage global, reported only so a settings migration can adopt it once. */
  readonly legacyAutoOpen: boolean | undefined
}

/**
 * Resolve whether a Lead without an open pane may open its current Sidekick.
 *
 * A per-Lead preference wins because an explicit user action wrote it for that
 * Lead; otherwise the native plugin setting decides. The retired localStorage
 * global is never consulted: the native setting wins even when the two disagree.
 * @param sources - native setting, per-Lead preference and retired global.
 * @returns whether automatic opening is allowed.
 */
export function resolveAutoOpenPreference(sources: AutoOpenSources): boolean {
  if (sources.leadPreference !== undefined) return sources.leadPreference
  return sources.nativeAutoOpen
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
 * records the user's selection while the owning Lead is on screen. It never
 * resumes, activates or interrupts anything, and it never changes which Agent
 * owns the domain.
 * @param ctx - client root context.
 * @param leadSessionId - owning Lead.
 * @param sidekickSessionId - historical Sidekick identity.
 * @returns whether the pane open was issued while the Lead is on screen.
 */
export function selectSidekickHistory(ctx: ClientContext, leadSessionId: string, sidekickSessionId: string): boolean {
  if (ctx.sidebarRight.mounted.getSnapshot() !== leadSessionId) return false
  // Record the selection before the open: the open commits a new tab and its
  // notification must already see a consistent "user is reading history" state.
  historySelections.set(leadSessionId, sidekickSessionId)
  try {
    ctx.sidebarRight.openResource(fusionSidekickAddress(leadSessionId, sidekickSessionId), { kind: FUSION_TAB_KIND, preferNewPane: false })
  } catch {
    // The resource claim was refused; no pane shows the selection, so drop it.
    historySelections.delete(leadSessionId)
    notifyHistory()
    return false
  }
  notifyHistory()
  return true
}

/**
 * Return from history to the current Sidekick.
 *
 * The selection is transient and is dropped first; the current pane is then
 * opened and the per-Lead preference records that the user asked for it. When no
 * current Sidekick exists there is nothing to open, and only the selection is
 * cleared.
 * @param ctx - client root context.
 * @param leadSessionId - owning Lead.
 * @param currentSidekickSessionId - current Sidekick, when one exists.
 * @returns whether the current pane is now open.
 */
export function returnToCurrentSidekick(ctx: ClientContext, leadSessionId: string, currentSidekickSessionId: string | null): boolean {
  const selectionRemoved = historySelections.delete(leadSessionId)
  const preferences = readPreferences()
  writePreferences({ visibility: { ...preferences.visibility, [leadSessionId]: true } })
  let opened = false
  if (currentSidekickSessionId !== null && ctx.sidebarRight.mounted.getSnapshot() === leadSessionId) {
    try {
      ctx.sidebarRight.openResource(fusionSidekickAddress(leadSessionId, currentSidekickSessionId), { kind: FUSION_TAB_KIND, preferNewPane: false })
      opened = true
    } catch {
      // The navigation controller refused the open; the cleared selection and the
      // explicit visibility preference are still the user's request.
    }
  }
  if (selectionRemoved) notifyHistory()
  return opened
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

/** What one reconciliation pass observed about a Lead's Fusion tab. */
export interface SidekickWorkspaceState {
  /** Whether the Lead owns the Session on screen. */
  readonly mounted: boolean
  /** Current Sidekick Session, or null while the batch has none. */
  readonly currentSidekickId: string | null
  /** Bounded historical Sidekick identities from the projection. */
  readonly history: readonly string[]
  /** Sidekick identities of this Lead's open Fusion tabs, in column order. */
  readonly openSidekickIds: readonly string[]
  /** Whether a Fusion tab of this Lead was open on the previous observation. */
  readonly wasOpen: boolean
  /** Identity selected through the history selector, or null. */
  readonly selectedHistoryId: string | null
  /** Identities this controller opened as the current view. */
  readonly openedAsCurrent: readonly string[]
  /** Explicit per-Lead visibility preference; undefined when the user never chose. */
  readonly preference: boolean | undefined
  /** Native plugin setting for the automatic first open. */
  readonly autoOpen: boolean
  /** Retired localStorage global, carried so the merge can prove the native setting wins. */
  readonly legacyAutoOpen: boolean | undefined
  /** This controller issued a tab close that the next observation has not yet reflected. */
  readonly closedByController: boolean
}

/** One navigation action for a Lead's Fusion tab. */
export type SidekickWorkspaceAction =
  | { readonly kind: 'idle' }
  | { readonly kind: 'open-current'; readonly sidekickId: string }
  | { readonly kind: 'follow'; readonly sidekickId: string; readonly retireSidekickId: string }
  | { readonly kind: 'close-tab'; readonly sidekickId: string }
  | { readonly kind: 'drop-history' }
  | { readonly kind: 'record-user-close' }

/**
 * Decide the next Fusion tab action from one observation of a Lead workspace.
 *
 * Pure and browser-free so the navigation table can be tested directly. The
 * rules:
 *
 * - a history selection is transient navigation; it is dropped once its identity
 *   is not a bounded historical Sidekick or no open tab shows it, and while it is
 *   legitimate it is never stolen by a newer current Sidekick;
 * - a new current Sidekick replaces a stale current view only when the Lead is on
 *   screen, while a tab that still shows the current Sidekick is left untouched
 *   (the same-batch resume and the Lead-acceptance wait keep their pane);
 * - a vanished pane is the user's "keep it closed" choice only when a current
 *   Sidekick still exists and this controller did not close the pane itself;
 * - automatic first opening follows the native setting (or the explicit per-Lead
 *   preference) and never re-opens an identity this controller already opened.
 * @param state - one pass's observed workspace state.
 * @returns the action the imperative shell should apply.
 */
export function nextWorkspaceAction(state: SidekickWorkspaceState): SidekickWorkspaceAction {
  const shown = state.openSidekickIds.at(-1) ?? null
  const selectionIsHistorical = state.selectedHistoryId !== null
    && state.selectedHistoryId !== state.currentSidekickId
    && state.history.includes(state.selectedHistoryId)
  const selectionShown = state.selectedHistoryId !== null
    && state.openSidekickIds.includes(state.selectedHistoryId)
  // A selection whose identity left the bounded history or whose pane is gone is
  // dead transient state; drop it before deciding any navigation.
  if (state.selectedHistoryId !== null && (!selectionIsHistorical || !selectionShown)) {
    return { kind: 'drop-history' }
  }
  if (shown !== null) {
    // The pane already shows the current Sidekick: a same-batch resume, a Lead
    // acceptance wait and a fresh open all settle here untouched.
    if (shown === state.currentSidekickId) return { kind: 'idle' }
    // A history tab the user is reading is never replaced.
    if (selectionShown) return { kind: 'idle' }
    if (!state.mounted) return { kind: 'idle' }
    if (state.currentSidekickId !== null) {
      return { kind: 'follow', sidekickId: state.currentSidekickId, retireSidekickId: shown }
    }
    // The current Sidekick disappeared and the pane still shows its stale view:
    // close it programmatically, without touching the explicit visibility preference.
    return { kind: 'close-tab', sidekickId: shown }
  }
  // No Fusion tab is open. A native close acts on the on-screen Session, so only
  // a Lead that was on screen can have experienced a user close.
  if (state.mounted && state.wasOpen && !state.closedByController && state.currentSidekickId !== null) {
    return { kind: 'record-user-close' }
  }
  if (state.currentSidekickId === null) return { kind: 'idle' }
  if (!state.mounted) return { kind: 'idle' }
  if (state.openedAsCurrent.includes(state.currentSidekickId)) return { kind: 'idle' }
  const openAllowed = resolveAutoOpenPreference({
    nativeAutoOpen: state.autoOpen,
    leadPreference: state.preference,
    legacyAutoOpen: state.legacyAutoOpen,
  })
  return openAllowed
    ? { kind: 'open-current', sidekickId: state.currentSidekickId }
    : { kind: 'idle' }
}

/** One tracked Fusion Lead: the native binding, its projection store and the store subscription. */
interface TrackedLead {
  readonly binding: SessionBinding
  readonly store: FusionLeadStore
  readonly unsubscribe: () => void
}

/** Reconcile debounce of a refused pane open: a UI mount race, not a business wait. */
const RETRY_DELAY_MS = 400

/** Bound on the retries of one refused pane open. */
const MAX_OPEN_RETRIES = 20

/**
 * Exhaustiveness check for the closed workspace action union.
 *
 * Exported for the defensive default arm: every in-tree producer returns one of
 * the six declared kinds, so only a fabricated action can reach it.
 * @internal
 * @param action - the unhandled action.
 * @returns never; the action union is closed.
 */
export function assertNeverAction(action: never): never {
  throw new Error('dsh-fusion-preset: unhandled workspace action: ' + JSON.stringify(action))
}

/**
 * Side effects one decided workspace action applies to the native column.
 *
 * The tab handle stays opaque so this exported face carries no native type that
 * the package does not declare as a dependency; the controller's adapter owns
 * the concrete tab type.
 */
export interface SidekickWorkspaceEffects {
  /** Open (or reveal) one Lead's Sidekick pane. */
  openCurrent(lead: string, sidekick: string): void
  /** The open Fusion tab showing one Sidekick identity, opaque to the helper. */
  tabShowing(lead: string, sidekick: string): unknown
  /** Close one native tab. */
  closeTab(lead: string, tab: unknown): void
  /** Drop one Lead's transient history selection. */
  dropSelection(lead: string): void
  /** Record the user's explicit "keep the pane closed" choice. */
  recordUserClosed(lead: string): void
}

/**
 * Apply one decided action to the native right column.
 *
 * Extracted so the closed-union default arm is unit-testable without a Cordis
 * context; the effect face is the same set of closures the controller owns.
 * @internal
 * @param lead - owning Lead Session.
 * @param action - action decided by the observation table.
 * @param effects - native navigation side effects.
 */
export function applyWorkspaceAction(lead: string, action: SidekickWorkspaceAction, effects: SidekickWorkspaceEffects): void {
  switch (action.kind) {
    case 'idle':
      return
    case 'open-current':
      effects.openCurrent(lead, action.sidekickId)
      return
    case 'follow': {
      // Open the newest current view first so the native column can split it
      // beside the Files pane, then retire the stale current tab. Closing first
      // could reuse the only pane and hide Files behind a tab.
      effects.openCurrent(lead, action.sidekickId)
      const stale = effects.tabShowing(lead, action.retireSidekickId)
      if (stale !== undefined) effects.closeTab(lead, stale)
      return
    }
    case 'close-tab': {
      const tab = effects.tabShowing(lead, action.sidekickId)
      if (tab !== undefined) effects.closeTab(lead, tab)
      effects.dropSelection(lead)
      return
    }
    case 'drop-history':
      effects.dropSelection(lead)
      return
    case 'record-user-close':
      effects.recordUserClosed(lead)
      return
    default:
      assertNeverAction(action)
  }
}

/**
 * Install the Sidekick workspace navigation controller.
 *
 * The pane opens only for the Lead that is on screen, so the native right column
 * always acts on the Session that owns it. A new Sidekick never steals the view
 * while the user is reading history, a Sidekick that disappeared closes its pane
 * without recording a user preference, and closing the pane by hand records
 * "keep it closed". Disposal releases every subscription, the retry timer and the
 * transient history selection; no reconcile runs afterwards.
 * @param ctx - client root context with the right-Sidebar services.
 * @param autoOpen - current value of the native plugin setting `ui.autoOpenSidekick`.
 * @returns a disposer.
 */
export function installSidekickWorkspace(ctx: ClientContext, autoOpen: () => boolean): () => void {
  // Sidekick identities this controller opened as the current view. An identity
  // in this set is a stale *current* view, not a user history choice, so a new
  // batch may follow it; an identity outside it was opened through the history
  // selector and must never be stolen.
  const openedAsCurrent = new Map<string, Set<string>>()
  const tracked = new Map<string, TrackedLead>()
  const retries = new Map<string, number>()
  const warned = new Set<string>()
  const wasOpen = new Set<string>()
  const closing = new Set<string>()
  // A migration may adopt the retired global, but it never overrides the native
  // setting; reading it once keeps the merge input explicit.
  const legacyAutoOpen = readLegacyAutoOpenSidekick()
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  let reconciling = false
  let pending = false

  /** Sidekick identities of one Lead's open Fusion tabs, in column order. */
  function openSidekickIdsOf(lead: string): string[] {
    const ids: string[] = []
    for (const tab of ctx.sidebarRight.openTabs.getSnapshot()) {
      if (String(tab.sessionId) !== lead || tab.kind !== FUSION_TAB_KIND) continue
      const address = parseFusionSidekickAddress(tab.contentId)
      if (address !== undefined) ids.push(address.sidekickSessionId)
    }
    return ids
  }

  /** The open Fusion tab showing one Sidekick identity. */
  function tabShowing(lead: string, sidekick: string): SidebarRightOpenTab | undefined {
    for (const tab of ctx.sidebarRight.openTabs.getSnapshot()) {
      if (String(tab.sessionId) !== lead || tab.kind !== FUSION_TAB_KIND) continue
      if (parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId === sidekick) return tab
    }
    return undefined
  }

  /** All open Fusion tabs of one Lead. */
  function fusionTabsOf(lead: string): SidebarRightOpenTab[] {
    return ctx.sidebarRight.openTabs.getSnapshot()
      .filter(tab => String(tab.sessionId) === lead && tab.kind === FUSION_TAB_KIND)
  }

  /** Remember that this controller opened one identity as the current view. */
  function rememberCurrent(lead: string, sidekick: string): void {
    const existing = openedAsCurrent.get(lead)
    if (existing === undefined) openedAsCurrent.set(lead, new Set([sidekick]))
    else existing.add(sidekick)
  }

  /** Drop the transient state of one Lead that a binding replacement invalidated. */
  function forgetTransient(lead: string): void {
    openedAsCurrent.delete(lead)
    wasOpen.delete(lead)
    closing.delete(lead)
    retries.delete(lead)
  }

  /** Drop one Lead's history selection and notify subscribers once. */
  function dropSelection(lead: string): void {
    if (historySelections.delete(lead)) notifyHistory()
  }

  /** Close one Fusion tab programmatically; the preference stays untouched. */
  function closeTab(lead: string, tab: SidebarRightOpenTab): void {
    closing.add(lead)
    try {
      ctx.sidebarRight.close(tab.tabId)
    } catch {
      // Closing is navigation cleanup; a refused close stays visible and a later
      // pass retries it.
    }
  }

  /** Close every Fusion tab of one Lead, only while that Lead is on screen. */
  function closeFusionTabs(lead: string): void {
    if (ctx.sidebarRight.mounted.getSnapshot() !== lead) return
    for (const tab of fusionTabsOf(lead)) closeTab(lead, tab)
  }

  /** Arm the bounded retry of a refused pane open. */
  function scheduleRetry(lead: string): void {
    const count = retries.get(lead) ?? 0
    if (count >= MAX_OPEN_RETRIES) return
    retries.set(lead, count + 1)
    if (retryTimer !== null) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      reconcile()
    }, RETRY_DELAY_MS)
  }

  /** Open (or reveal) the current Sidekick pane of one Lead. */
  function openCurrent(lead: string, sidekick: string): void {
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
        console.warn('[dsh-fusion-preset] Sidekick pane open failed for ' + lead + ': ' + String(error))
      }
      scheduleRetry(lead)
    }
  }

  /** Record the user's explicit "keep the pane closed" choice for one Lead. */
  function recordUserClosed(lead: string): void {
    const preferences = readPreferences()
    writePreferences({ visibility: { ...preferences.visibility, [lead]: false } })
    dropSelection(lead)
  }

  /** Apply one decided action to the native right column. */
  function applyAction(lead: string, action: SidekickWorkspaceAction): void {
    applyWorkspaceAction(lead, action, {
      openCurrent,
      tabShowing,
      // The helper treats the tab as opaque; this adapter owns the native type.
      closeTab: (owner, tab) => { closeTab(owner, tab as SidebarRightOpenTab) },
      dropSelection,
      recordUserClosed,
    })
  }

  /** Reconcile one bound Lead from its latest projection. */
  function reconcileLead(lead: string, store: FusionLeadStore, mounted: SessionId | undefined, preferences: Record<string, boolean>): void {
    const view = store.getSnapshot()
    if (view === null) return
    if (!view.present) {
      // The Lead left the Fusion domain: its Fusion-owned pane and transient
      // navigation have nothing left to render.
      forgetTransient(lead)
      dropSelection(lead)
      closeFusionTabs(lead)
      return
    }
    const openTabIds = openSidekickIdsOf(lead)
    const state: SidekickWorkspaceState = {
      mounted: mounted === lead,
      currentSidekickId: view.sidekickSessionId,
      history: view.sidekickHistory.map(entry => entry.sessionId),
      openSidekickIds: openTabIds,
      wasOpen: wasOpen.has(lead),
      selectedHistoryId: historySelectionOf(lead),
      openedAsCurrent: [...(openedAsCurrent.get(lead) ?? [])],
      preference: preferences[lead],
      autoOpen: autoOpen(),
      legacyAutoOpen,
      closedByController: closing.has(lead),
    }
    // Track the pane transition before acting: a vanished pane only counts as the
    // user's close when no close of this controller explains it.
    if (openTabIds.length > 0) {
      wasOpen.add(lead)
      closing.delete(lead)
      retries.delete(lead)
    } else {
      wasOpen.delete(lead)
      closing.delete(lead)
    }
    applyAction(lead, nextWorkspaceAction(state))
  }

  /** One reconcile pass over the Session list and every bound Fusion Lead. */
  function reconcileOnce(): void {
    const sessions = clientSessions(ctx)
    const mounted = ctx.sidebarRight.mounted.getSnapshot()
    const list = sessions.list.getSnapshot()
    const listed = new Set(list.ids.map(id => String(id)))
    const live = new Map<string, TrackedLead>()
    for (const id of list.ids) {
      const lead = String(id)
      const binding = sessions.binding(id)
      if (binding === undefined) {
        // No live native generation: keep the tracked entry so a replacement is
        // still detected when the Session is retained again, but a history
        // selection has no projection left to validate against.
        dropSelection(lead)
        continue
      }
      const existing = tracked.get(lead)
      if (existing !== undefined && existing.binding === binding) {
        live.set(lead, existing)
        continue
      }
      if (existing !== undefined) {
        // The native Session binding was replaced. The old store can only drive a
        // detached projection face, so detach it and retire the Fusion pane it
        // left on screen before following the replacement.
        existing.unsubscribe()
        tracked.delete(lead)
        forgetTransient(lead)
        dropSelection(lead)
        closeFusionTabs(lead)
      }
      const store = leadStoreOf(sessions, lead)
      if (store === undefined) continue
      const entry: TrackedLead = { binding, store, unsubscribe: store.subscribe(reconcile) }
      tracked.set(lead, entry)
      live.set(lead, entry)
    }
    // A Lead that left the catalog can no longer own a workspace.
    for (const [lead, entry] of [...tracked.entries()]) {
      if (listed.has(lead)) continue
      entry.unsubscribe()
      tracked.delete(lead)
      forgetTransient(lead)
      dropSelection(lead)
    }
    const preferences = readPreferences().visibility
    for (const [lead, entry] of live.entries()) reconcileLead(lead, entry.store, mounted, preferences)
  }

  /** Run the reconcile passes; a change observed while acting schedules one more pass. */
  function reconcile(): void {
    if (disposed) return
    if (reconciling) {
      pending = true
      return
    }
    reconciling = true
    try {
      do {
        pending = false
        reconcileOnce()
      } while (pending && !disposed)
    } finally {
      reconciling = false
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
    if (disposed) return
    disposed = true
    pending = false
    for (const unsubscribe of unsubscribers) unsubscribe()
    for (const entry of tracked.values()) entry.unsubscribe()
    tracked.clear()
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    openedAsCurrent.clear()
    retries.clear()
    warned.clear()
    wasOpen.clear()
    closing.clear()
    // A selection is transient navigation state; it must not outlive the
    // controller that can interpret it.
    historySelections.clear()
    notifyHistory()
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
  const preferences = readPreferences()
  writePreferences({ visibility: { ...preferences.visibility, [leadSessionId]: visible } })
  const tabs = ctx.sidebarRight.openTabs.getSnapshot()
  const mounted = ctx.sidebarRight.mounted.getSnapshot() === leadSessionId
  if (!visible) {
    const selectionRemoved = historySelections.delete(leadSessionId)
    const tab = tabs.find(entry => String(entry.sessionId) === leadSessionId && entry.kind === FUSION_TAB_KIND
      && parseFusionSidekickAddress(entry.contentId)?.sidekickSessionId === sidekickSessionId)
    if (tab !== undefined && mounted) {
      try {
        ctx.sidebarRight.close(tab.tabId)
      } catch {
        // Closing is navigation cleanup; the remembered preference still applies.
      }
    }
    if (selectionRemoved) notifyHistory()
    return false
  }
  if (!mounted) return false
  try {
    ctx.sidebarRight.openResource(address, { kind: FUSION_TAB_KIND, preferNewPane: true })
    return true
  } catch {
    return false
  }
}

/**
 * Read the persisted layout preferences with React freshness.
 * @returns the current preferences.
 */
export function currentPreferences(): FusionPreferences {
  return readPreferences()
}
