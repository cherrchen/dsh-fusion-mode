/**
 * Native Model Selector composition of the Fusion Sidekick configuration.
 *
 * The rows ride the public `conversation.input.model.options` list slot that
 * rc.5 renders inside the native Model Selector's root pane. Only a Session
 * whose validated Fusion projection proves it is a Lead renders them; every
 * ordinary Session keeps the untouched native menu.
 *
 * Selecting a row closes the native menu through its documented `dismiss`
 * owner (the native trigger keeps focus) and opens a second-level menu built
 * from the native menu primitives. That second-level menu lives in a
 * persistent host mounted by the Fusion run controls, because the native root
 * pane unmounts together with the options rows.
 *
 * Every choice is a trusted `/fusion` command; the displayed value is always
 * the projection's configured Sidekick route, never an optimistic local state
 * and never the model an earlier request actually used.
 *
 * @module @dsh-fusion-preset/client/model-options
 */

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: pulls the native composer SlotMap merge (the model options list).
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import {
  IconChevronRightOutlineRegular, Menu, MenuItemButton, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView, ModelRoute } from '@dsh-fusion-preset/contracts'
import { catalogModelOf, type FusionModelCatalogLike } from './catalog.ts'
import type { CommandFeedback } from './control.tsx'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { useFusionLead } from './projection.ts'
import {
  sidekickEffortCommand, sidekickModelCommand, sidekickResetCommand, type ConfiguredSidekickRoute,
} from './menu.ts'

/** Inventory state of the native model catalog a second-level menu renders. */
type CatalogState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly catalog: FusionModelCatalogLike }
  | { readonly status: 'failed' }

/** Which Sidekick list one open menu shows. */
export type SidekickMenuPane = 'model' | 'effort'

/** One request to open the Sidekick second-level menu. */
export interface SidekickMenuRequest {
  /** Fusion Lead Session the request belongs to. */
  readonly sessionId: string
  /** List to show. */
  readonly pane: SidekickMenuPane
  /** Native model trigger that keeps focus and anchors the second-level menu. */
  readonly anchor: HTMLElement | null
  /** Native menu failure surface captured before the native menu unmounts. */
  readonly reportFailure: (message: string) => void
}

/** Observable state of the Sidekick menu overlay. */
export interface SidekickMenuSnapshot {
  /** Menu to render, or null while closed. */
  readonly request: SidekickMenuRequest | null
  /** Session whose Sidekick command is in flight, or null. */
  readonly pendingSessionId: string | null
}

/** One overlay request and the in-flight command it started. */
export class SidekickMenuStore {
  private snapshot: SidekickMenuSnapshot = { request: null, pendingSessionId: null }

  private readonly listeners = new Set<() => void>()

  /** @returns the current immutable snapshot. */
  getSnapshot = (): SidekickMenuSnapshot => this.snapshot

  /**
   * Subscribe to overlay changes.
   * @param listener - called after every accepted change.
   * @returns the unsubscribe function.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Open the overlay for one request.
   * @param request - the validated request.
   */
  open(request: SidekickMenuRequest): void {
    this.update({ request, pendingSessionId: this.snapshot.pendingSessionId })
  }

  /** Close the overlay without touching an in-flight command. */
  close(): void {
    if (this.snapshot.request === null) return
    this.update({ request: null, pendingSessionId: this.snapshot.pendingSessionId })
  }

  /**
   * Mark one Session's Sidekick command in flight.
   * @param sessionId - owning Fusion Lead.
   */
  beginPending(sessionId: string): void {
    this.update({ request: null, pendingSessionId: sessionId })
  }

  /** Clear the in-flight marker once the command settled. */
  endPending(): void {
    if (this.snapshot.pendingSessionId === null) return
    this.update({ request: null, pendingSessionId: null })
  }

  /** Discard every overlay state; used when the owning plugin unmounts. */
  dispose(): void {
    this.snapshot = { request: null, pendingSessionId: null }
    this.listeners.clear()
  }

  private update(next: SidekickMenuSnapshot): void {
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
}

/** Plugin-wide Sidekick menu overlay state (one menu can be open at a time). */
export const sidekickMenuStore = new SidekickMenuStore()

/** Business face of the Sidekick options rows. */
export interface SidekickOptionsInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Plugin-level readiness: transport, generation and authoritative projection sync. */
  readonly readiness: FusionReadiness | undefined
  /** Load the native Host model catalog. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
}

/** Full props of the Sidekick options rows. */
export type SidekickOptionsProps =
  PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'fusion'>
  & SidekickOptionsInjected

/**
 * Render the Sidekick Model / Effort / Reset rows of one Fusion Lead.
 * @param props - composed slot props.
 * @returns the rows, or null outside a proven Fusion Lead Session.
 */
export function SidekickOptions(props: SidekickOptionsProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  if (view === null || !view.present) return null
  return <SidekickOptionsView key={String(props.sessionId)} {...props} view={view} />
}

/**
 * Display name of the configured Sidekick model.
 *
 * A model the catalog no longer lists keeps its configured id instead of a name
 * invented by the client.
 * @param route - configured Sidekick route, or null.
 * @param catalog - loaded native catalog, or null while it loads.
 * @param unsetLabel - localized text for an unconfigured Sidekick.
 * @returns the display text.
 */
export function sidekickModelLabel(route: ModelRoute | null, catalog: FusionModelCatalogLike | null, unsetLabel: string): string {
  if (route === null || route.model === undefined) return unsetLabel
  if (catalog === null) return route.model
  return catalogModelOf(catalog, route.provider, route.model)?.name ?? route.model
}

/**
 * Display name of the configured Sidekick effort.
 * @param route - configured Sidekick route, or null.
 * @param catalog - loaded native catalog, or null while it loads.
 * @param unsetLabel - localized text for an unconfigured Sidekick.
 * @param defaultLabel - localized text for the model's own default effort.
 * @returns the display text.
 */
export function sidekickEffortLabel(
  route: ModelRoute | null,
  catalog: FusionModelCatalogLike | null,
  unsetLabel: string,
  defaultLabel: string,
): string {
  if (route === null || route.model === undefined) return unsetLabel
  if (route.reasoningEffort === undefined) return defaultLabel
  const model = catalog === null ? undefined : catalogModelOf(catalog, route.provider, route.model)
  return model?.reasoning?.efforts.find(effort => effort.id === route.reasoningEffort)?.name ?? route.reasoningEffort
}

/**
 * Narrow a projected route to the complete form the command builders need.
 * @param route - projected Sidekick route, or null.
 * @returns the complete configured route, or null while any required field is absent.
 */
export function configuredSidekickRouteOf(route: ModelRoute | null): ConfiguredSidekickRoute | null {
  if (route === null || route.provider === undefined || route.model === undefined) return null
  return {
    provider: route.provider,
    model: route.model,
    ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort },
  }
}

/**
 * Build the model rows of the second-level menu.
 *
 * Provider groups come from the native Host catalog in its own order; a group
 * without models contributes no heading. Row ids are positions in this exact
 * list, which is rebuilt from the catalog every open.
 * @param catalog - loaded native catalog.
 * @returns provider headings and selectable model rows.
 */
export function sidekickModelEntries(catalog: FusionModelCatalogLike): readonly MenuEntry[] {
  const entries: MenuEntry[] = []
  catalog.groups.forEach((group, groupIndex) => {
    if (group.models.length === 0) return
    entries.push({ type: 'label', id: 'provider:' + String(groupIndex), text: group.name })
    group.models.forEach((model, modelIndex) => {
      entries.push({ id: 'model:' + String(groupIndex) + ':' + String(modelIndex), label: model.name })
    })
  })
  return entries
}

/**
 * Resolve one model row id back to its catalog selection.
 * @param catalog - catalog the rows were built from.
 * @param id - row id produced by {@link sidekickModelEntries}.
 * @returns the provider/model pair, or undefined for a stale or foreign id.
 */
export function sidekickModelChoiceOf(catalog: FusionModelCatalogLike, id: string): { readonly provider: string; readonly model: string } | undefined {
  const parts = id.split(':')
  if (parts[0] !== 'model') return undefined
  const group = catalog.groups[Number(parts[1])]
  const model = group?.models[Number(parts[2])]
  if (group === undefined || model === undefined) return undefined
  return { provider: group.id, model: model.id }
}

/**
 * Build the effort rows of the second-level menu.
 *
 * The first row asks for the model's own default effort; the rest are the
 * efforts the selected model really advertises. A model without reasoning
 * metadata offers only the default row.
 * @param route - complete configured Sidekick route.
 * @param catalog - loaded native catalog.
 * @param defaultLabel - localized label for the model default.
 * @returns the effort rows.
 */
export function sidekickEffortEntries(route: ModelRoute, catalog: FusionModelCatalogLike, defaultLabel: string): readonly MenuEntry[] {
  const model = catalogModelOf(catalog, route.provider, route.model)
  const entries: MenuEntry[] = [{ id: 'effort:default', label: defaultLabel }]
  for (const effort of model?.reasoning?.efforts ?? []) {
    entries.push({ id: 'effort:' + effort.id, label: effort.name })
  }
  return entries
}

/**
 * Resolve the row id of the currently configured Sidekick effort.
 * @param route - complete configured Sidekick route.
 * @returns the id of the matching effort row.
 */
export function selectedEffortId(route: ModelRoute): string {
  return route.reasoningEffort === undefined ? 'effort:default' : 'effort:' + route.reasoningEffort
}

/**
 * Row id of the currently configured model inside one catalog.
 * @param catalog - loaded native catalog.
 * @param route - complete configured Sidekick route.
 * @returns the selected row id, or undefined while the catalog does not list it.
 */
export function selectedModelId(catalog: FusionModelCatalogLike, route: ModelRoute): string | undefined {
  let id: string | undefined
  catalog.groups.forEach((group, groupIndex) => {
    group.models.forEach((model, modelIndex) => {
      if (group.id === route.provider && model.id === route.model) id = 'model:' + String(groupIndex) + ':' + String(modelIndex)
    })
  })
  return id
}

/** Props of the second-level overlay host. */
export interface SidekickMenuHostProps {
  /** Current Session the host is mounted for. */
  readonly sessionId: string
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Load the native Host model catalog. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
  /** Localized copy. */
  readonly t: PropsLocale<'fusion'>['t']
}

/**
 * Render the Sidekick second-level menu for the current Lead.
 *
 * It stays mounted with the Fusion run controls, so closing the native root
 * menu (which unmounts the options rows) does not unmount the overlay. Nothing
 * renders while no row requested it or while the Session stopped being a Lead.
 * @param props - Session, trusted command path, catalog loader and copy.
 * @returns the menu, or null.
 */
export function SidekickMenuHost(props: SidekickMenuHostProps): ReactNode {
  const snapshot = useSyncExternalStore(sidekickMenuStore.subscribe, sidekickMenuStore.getSnapshot, sidekickMenuStore.getSnapshot)
  const view = useFusionLead(props.sessions, String(props.sessionId))
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'idle' })
  const request = snapshot.request
  useEffect(() => {
    if (request === null) return
    setCatalog({ status: 'loading' })
    let live = true
    void props.catalog().then(
      (value) => { if (live) setCatalog({ status: 'ready', catalog: value }) },
      () => { if (live) setCatalog({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [request])
  const hostMarker = <span hidden data-fusion-sidekick-menu-host={String(props.sessionId)} data-fusion-sidekick-menu-open={request === null ? 'false' : 'true'} />
  if (view === null || !view.present || request === null || request.sessionId !== String(props.sessionId)) return hostMarker
  const route = configuredSidekickRouteOf(view.routing.sidekick)
  let items: readonly MenuEntry[]
  let selectedId: string | undefined
  if (catalog.status !== 'ready') {
    items = [{
      id: 'status',
      label: catalog.status === 'failed' ? props.t('sidekickMenuCatalogFailed') : props.t('sidekickMenuLoading'),
      disabled: true,
    }]
    selectedId = undefined
  } else if (request.pane === 'model') {
    items = sidekickModelEntries(catalog.catalog)
    selectedId = route === null ? undefined : selectedModelId(catalog.catalog, route)
  } else if (route === null) {
    items = [{ id: 'status', label: props.t('noSidekick'), disabled: true }]
    selectedId = undefined
  } else {
    items = sidekickEffortEntries(route, catalog.catalog, props.t('defaultEffort'))
    selectedId = selectedEffortId(route)
  }
  const reportFailure = request.reportFailure
  const settle = (line: string): void => {
    sidekickMenuStore.beginPending(request.sessionId)
    void props.execute(line).then(
      (feedback) => { if (!feedback.ok) reportFailure(feedback.text === '' ? props.t('commandFailed') : feedback.text) },
      () => { reportFailure(props.t('commandFailed')) },
    ).finally(() => { sidekickMenuStore.endPending() })
  }
  const select = (id: string): void => {
    if (catalog.status !== 'ready') return
    if (request.pane === 'model') {
      const choice = sidekickModelChoiceOf(catalog.catalog, id)
      if (choice === undefined) return
      sidekickMenuStore.close()
      settle(sidekickModelCommand(choice.provider, choice.model))
      return
    }
    if (route === null) return
    if (id !== 'effort:default' && !id.startsWith('effort:')) return
    sidekickMenuStore.close()
    settle(sidekickEffortCommand(route, id === 'effort:default' ? undefined : id.slice('effort:'.length)))
  }
  const close = (): void => { sidekickMenuStore.close() }
  const anchor = request.anchor
  return (
    <>
      {hostMarker}
      <Menu
      open
      anchor={<span style={{ display: 'none' }} />}
      {...anchor === null ? {} : { anchorRef: { current: anchor } }}
      side="top"
      align="start"
      portal
      autoFocus
      items={items}
      {...selectedId === undefined ? {} : { selectedId }}
      onSelect={select}
      onClose={close}
      listClassName="fusion-sidekick-menu"
      />
    </>
  )
}

/** Connected rows view; the projection is already validated by the caller. */
function SidekickOptionsView(props: SidekickOptionsProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  const snapshot = useSyncExternalStore(sidekickMenuStore.subscribe, sidekickMenuStore.getSnapshot, sidekickMenuStore.getSnapshot)
  const [catalog, setCatalog] = useState<FusionModelCatalogLike | null>(null)
  useEffect(() => {
    let live = true
    void props.catalog().then(
      (value) => { if (live) setCatalog(value) },
      () => { if (live) setCatalog(null) },
    )
    return () => { live = false }
  }, [props.catalog])
  const route = props.view.routing.sidekick
  const busy = snapshot.pendingSessionId === String(props.sessionId)
  const blocked = props.view.sessionArchived
    ? props.t('sidekickMenuArchived')
    : !readiness.canWrite ? props.t('offlineNotice') : props.locked || busy ? props.t('sidekickMenuLocked') : undefined
  const disabled = blocked !== undefined
  const dismiss = props.dismiss
  const reportFailure = props.reportFailure
  const openPane = (pane: SidekickMenuPane) => (): void => {
    // The documented dismiss contract closes the native menu and focuses its
    // trigger synchronously, so the focused element is the anchor the overlay
    // positions against and returns focus to.
    const focused = (() => {
      dismiss()
      if (!(document.activeElement instanceof HTMLElement) || document.activeElement === document.body) return null
      // Some platforms do not focus a menu button on pointer click. In that
      // case the active element can still be the row that is about to unmount;
      // anchoring the persistent overlay to that detached row would suppress
      // the portal entirely. The documented trigger is used when present, but
      // a dying menu row is never a valid anchor.
      return document.activeElement.closest('[role=menu],[role=menuitem],[role=menuitemradio]') === null
        ? document.activeElement
        : null
    })()
    sidekickMenuStore.open({ sessionId: String(props.sessionId), pane, anchor: focused, reportFailure })
  }
  const reset = (): void => {
    dismiss()
    sidekickMenuStore.beginPending(String(props.sessionId))
    void props.execute(sidekickResetCommand()).then(
      (feedback) => { if (!feedback.ok) reportFailure(feedback.text === '' ? props.t('commandFailed') : feedback.text) },
      () => { reportFailure(props.t('commandFailed')) },
    ).finally(() => { sidekickMenuStore.endPending() })
  }
  return (
    <>
      <span data-fusion-sidekick-model="" data-fusion-sidekick-disabled={String(disabled)}
        style={{ display: 'block' }}>
        <MenuItemButton disabled={disabled} disabledReason={blocked} onSelect={openPane('model')}>
          <SidekickRow label={props.t('sidekickModelLabel')} value={sidekickModelLabel(route, catalog, props.t('sidekickMenuUnset'))} />
        </MenuItemButton>
      </span>
      <span data-fusion-sidekick-effort="" data-fusion-sidekick-disabled={String(disabled)}
        style={{ display: 'block' }}>
        <MenuItemButton disabled={disabled} disabledReason={blocked} onSelect={openPane('effort')}>
          <SidekickRow label={props.t('sidekickEffortLabel')}
            value={sidekickEffortLabel(route, catalog, props.t('sidekickMenuUnset'), props.t('defaultEffort'))} />
        </MenuItemButton>
      </span>
      <span data-fusion-sidekick-reset="" data-fusion-sidekick-disabled={String(disabled)}
        style={{ display: 'block' }}>
        <MenuItemButton disabled={disabled} disabledReason={blocked} onSelect={reset}>
          <SidekickRow label={props.t('sidekickResetLabel')} />
        </MenuItemButton>
      </span>
    </>
  )
}

/**
 * Render one native cell-shaped row: label on the left, current value and a
 * chevron on the right.
 * @param props - localized label and optional current value.
 * @returns the cell content.
 */
function SidekickRow({ label, value }: { readonly label: string; readonly value?: string }): ReactNode {
  return (
    <span data-fusion-sidekick-cell="" style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
      <span style={{ flex: 1 }}>{label}</span>
      {value === undefined ? null : (
        <span data-fusion-sidekick-value="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>{value}</span>
      )}
      {value === undefined ? null : <IconChevronRightOutlineRegular size={12} aria-hidden="true" />}
    </span>
  )
}
