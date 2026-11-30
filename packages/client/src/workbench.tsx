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
 * @module @dsh-fusion-mode/client/workbench
 */

import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { Button, Menu, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { fusionSidekickAddress, parseFusionSidekickAddress } from './address.ts'
import { historySelectionOf, historySelectionVersion, subscribeHistorySelection } from './controller.ts'
import { useFusionLead } from './projection.ts'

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

/** Localized Sidekick lifecycle label. */
function lifecycleLabel(state: string, t: PropsLocale<'fusion'>['t']): string {
  if (state === 'live' || state === 'created') return t('sidekickLive')
  if (state === 'retained') return t('sidekickRetained')
  if (state === 'ended') return t('sidekickEnded')
  return t('unknown')
}

/**
 * Render the pane header: identity, lifecycle, history selector and the
 * "back to current" action.
 * @param props - owning Lead, shown Sidekick and localized copy.
 * @returns the header.
 */
export function FusionWorkbenchHeader(props: FusionWorkbenchHeaderProps): ReactNode {
  const selection = useSyncExternalStore(subscribeHistorySelection, historySelectionVersion, historySelectionVersion)
  void selection
  const [menuOpen, setMenuOpen] = useState(false)
  const view: FusionProjectionView | null = useFusionLead(props.sessions, props.leadSessionId)
  if (view === null || !view.present) return null
  const selected = historySelectionOf(props.leadSessionId)
  const viewingHistory = selected !== null && selected === props.sidekickSessionId
  const entries = view.sidekickHistory ?? []
  const historyEntries = entries.filter(entry => entry.sessionId !== view.sidekickSessionId)
  const current = view.sidekickSessionId
  const currentState = entries.find(entry => entry.sessionId === props.sidekickSessionId)?.state
    ?? (view.sidekickSessionId === props.sidekickSessionId ? 'live' : 'ended')
  return (
    <div data-fusion-workbench-header="" data-fusion-viewing-history={String(viewingHistory)} style={{
      display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
      padding: '6px 10px', borderBottom: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
      fontSize: 12, color: 'var(--dsw-alias-text-secondary)',
    }}>
      <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{props.t('sidekickLabel')}</strong>
      <Tag tone={viewingHistory ? 'warning' : 'quiet'}>{lifecycleLabel(currentState, props.t)}</Tag>
      {viewingHistory ? <Tag tone="warning">{props.t('historyReadOnly')}</Tag> : null}
      {entries.length <= 1 ? null : (
        <>
          <Button size="sm" variant="ghost" data-fusion-action="sidekick-history"
            onClick={() => { setMenuOpen(value => !value) }}>{props.t('history')}</Button>
          <Menu
            open={menuOpen}
            onClose={() => { setMenuOpen(false) }}
            items={historyEntries.length === 0
              ? [{ type: 'label', id: 'no-history', text: props.t('noHistory') } as const]
              : historyEntries.map(entry => ({
                id: 'history:' + entry.sessionId,
                label: lifecycleLabel(entry.state, props.t) + (entry.batchId === null ? '' : ' · ' + props.t('batchLabel') + ' ' + entry.batchId.slice(0, 8)),
                disabled: entry.sessionId === view.sidekickSessionId,
              }))}
            onSelect={(id) => {
              setMenuOpen(false)
              if (!id.startsWith('history:')) return
              props.openHistory(props.leadSessionId, id.slice('history:'.length))
            }}
            anchor={<span style={{ display: 'none' }} />}
            align="start"
            portal
          />
        </>
      )}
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
