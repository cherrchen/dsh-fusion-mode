/**
 * The read-only Sidekick workbench header.
 *
 * The header states which Sidekick identity is on screen — the current one or a
 * historical one — and offers the single low-key history selector the product
 * design allows. Reading history opens the persisted Session read-only: it never
 * resumes an Agent, never creates an activation and never makes a model request.
 * "Back to current" is the only way out of history; the same history selector is
 * the only way in again.
 *
 * @module @dsh-fusion-preset/client/workbench
 */

import { useState, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { FusionProjectionView, FusionSidekickEntry } from '@dsh-fusion-preset/contracts'
import { Button, Menu, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { fusionSidekickAddress, parseFusionSidekickAddress } from './address.ts'
import { useFusionLead } from './projection.ts'
import { dotStateOf, statusTextOf } from './view.ts'

/** Business face of the Sidekick pane header. */
export interface FusionWorkbenchInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Return from history to the current Sidekick. */
  readonly returnToCurrent: (leadSessionId: string, current: string | null) => boolean
  /** Open one historical Sidekick read-only. */
  readonly openHistory: (leadSessionId: string, sidekickSessionId: string) => boolean
}

/** Props of the header rendered inside one Fusion Sidekick pane. */
export interface FusionWorkbenchHeaderProps extends FusionWorkbenchInjected {
  /** Lead Session that owns the pane. */
  readonly leadSessionId: string
  /** Sidekick Session the pane is showing. */
  readonly sidekickSessionId: string
  /** Localized copy. */
  readonly t: PropsLocale<'fusion'>['t']
}

/**
 * Shared read-only Sidekick history picker.
 * @param root0 - picker properties.
 * @param root0.entries - Host-ordered historical entries.
 * @param root0.selectedId - currently shown historical identity, when any.
 * @param root0.onSelect - selection callback.
 * @param root0.t - localized copy.
 * @returns the picker, or null when no history exists.
 */
export function FusionHistoryMenu({ entries, selectedId, onSelect, t }: {
  readonly entries: readonly FusionSidekickEntry[]
  readonly selectedId: string
  readonly onSelect: (sessionId: string) => void
  readonly t: PropsLocale<'fusion'>['t']
}): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  if (entries.length === 0) return null
  return (
    <Menu
      open={menuOpen}
      onClose={() => { setMenuOpen(false) }}
      items={entries.map(entry => ({
        id: entry.sessionId,
        label: t('historyReadOnly') + (entry.batchId === null ? '' : ' · ' + t('batchLabel') + ' ' + entry.batchId.slice(0, 8)) + ' · ' + entry.sessionId.slice(-8),
      }))}
      selectedId={selectedId}
      onSelect={(id) => {
        setMenuOpen(false)
        onSelect(id)
      }}
      anchor={<Button size="sm" variant="ghost" data-fusion-action="sidekick-history" aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={() => { setMenuOpen(value => !value) }}>{t('history')}</Button>}
      align="start"
      portal
      autoFocus
    />
  )
}

/**
 * Render the pane header: identity, lifecycle, history selector and the
 * "back to current" action.
 * @param props - owning Lead, shown Sidekick and localized copy.
 * @returns the header.
 */
export function FusionWorkbenchHeader(props: FusionWorkbenchHeaderProps): ReactNode {
  const view: FusionProjectionView | null = useFusionLead(props.sessions, props.leadSessionId)
  if (view === null || !view.present) return null
  const current = view.sidekickSessionId
  const viewingHistory = current !== props.sidekickSessionId
  const historyEntries = view.sidekickHistory.filter(entry => entry.sessionId !== current)
  return (
    <div data-fusion-workbench-header="" data-fusion-viewing-history={String(viewingHistory)} style={{
      display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
      padding: '6px 10px', borderBottom: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
      fontSize: 12, color: 'var(--dsw-alias-text-secondary)',
    }}>
      <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{props.t('sidekickLabel')}</strong>
      {viewingHistory
        ? <Tag tone="quiet">{props.t('historyReadOnly')}</Tag>
        : <><StateDot state={dotStateOf(view)} /><span>{statusTextOf(view, props.t)}</span></>}
      <FusionHistoryMenu entries={historyEntries} selectedId={props.sidekickSessionId}
        onSelect={(id) => { props.openHistory(props.leadSessionId, id) }} t={props.t} />
      {viewingHistory && current !== null ? (
        <Button size="sm" variant="ghost" data-fusion-action="return-current"
          onClick={() => { props.returnToCurrent(props.leadSessionId, current) }}>{props.t('returnToCurrent')}</Button>
      ) : null}
    </div>
  )
}

/**
 * Build the injected face of the pane header from the client context closure.
 * @param sessions - client Session controller.
 * @param returnToCurrent - history return implementation.
 * @param openHistory - history open implementation.
 * @returns the injected face.
 */
export function workbenchFace(
  sessions: ISessions,
  returnToCurrent: FusionWorkbenchInjected['returnToCurrent'],
  openHistory: FusionWorkbenchInjected['openHistory'],
): FusionWorkbenchInjected {
  return { sessions, returnToCurrent, openHistory }
}

/** Re-export the address helper used by the pane when opening a history tab. */
export { fusionSidekickAddress, parseFusionSidekickAddress }
