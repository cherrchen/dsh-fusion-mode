/**
 * Lead-side collaboration status strip.
 *
 * Approval, Recovery, Global Plan and aggregate statistics are separate
 * native-composed surfaces. This strip retains only the remaining collaboration
 * status and Sidekick workspace controls; it never settles business state.
 *
 * @module @dsh-fusion-mode/client/control
 */

import { useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion, readPreferences, writePreferences } from './controller.ts'
import { useFusionLead } from './projection.ts'
import { activityLabelOf, dotStateOf, statusTextOf } from './view.ts'

/** One command outcome shown by a trusted-command surface. */
export interface CommandFeedback {
  /** Whether the command was accepted. */
  readonly ok: boolean
  /** Outcome text from the Host. */
  readonly text: string
}

/** Business face of the status strip. */
export interface FusionStatusInjected {
  /** Client Session controller (projection store). */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Plugin-level readiness: transport, generation and authoritative projection sync. */
  readonly readiness: FusionReadiness | undefined
  /** Show or hide the Sidekick pane. */
  readonly setSidekickVisible: (sidekickSessionId: string, visible: boolean) => boolean
  /** Return from a historical Sidekick to the current one. */
  readonly returnToCurrent: (currentSidekickSessionId: string | null) => boolean
  /** Native open-tab inventory, used to render the current hide/show action. */
  readonly openTabs: {
    getSnapshot(): readonly { readonly sessionId: string; readonly kind: string; readonly contentId: string }[]
    subscribe(listener: () => void): () => void
  }
}

/** Full props of the status strip. */
export type FusionStatusProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'fusion'>
  & FusionStatusInjected

/** Props of the status strip view. */
export interface FusionStatusViewProps {
  readonly sessionId: string
  readonly view: FusionProjectionView
  readonly injected: FusionStatusInjected
  readonly t: PropsLocale<'fusion'>['t']
  readonly offline: boolean
  /** Readiness phase, for the honest connection notice. */
  readonly readinessPhase: string
}

/** Render the remaining compact status strip of one Fusion Lead. */
export function FusionStatusView({ sessionId, view, injected, t, offline, readinessPhase }: FusionStatusViewProps): ReactNode {
  const tabs = useSyncExternalStore(injected.openTabs.subscribe, injected.openTabs.getSnapshot, injected.openTabs.getSnapshot)
  const current = view.sidekickSessionId
  const shown = tabs
    .filter(tab => tab.sessionId === sessionId && tab.kind === FUSION_TAB_KIND)
    .map(tab => parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId ?? null)
    .at(-1) ?? null
  const viewingHistory = current !== null && shown !== null && shown !== current
  const hasContent = view.phase !== 'idle' || view.sidekickSessionId !== null || view.approvals.length > 0
    || view.recovery !== null || view.plan !== null || view.stopRequested
  if (!hasContent) {
    return <span data-fusion-panel-missing="" data-fusion-raw-version={String(view.stateVersion)}
      data-fusion-raw-lead={view.leadSessionId} style={{ display: 'none' }} />
  }
  return (
    <div data-fusion-panel="" data-fusion-phase={view.phase} data-fusion-state-version={String(view.stateVersion)}
      data-fusion-lead={view.leadSessionId} data-fusion-sidekick={current ?? ''}
      data-fusion-approvals={String(view.approvals.length)} data-fusion-offline={String(offline)} style={{
        display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '4px 10px', marginBottom: 4,
        color: 'var(--dsw-alias-text-secondary)', fontSize: 12,
      }}>
      <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{t('panelTitle')}</strong>
      <StateDot state={dotStateOf(view)} />
      <span data-fusion-status="">{statusTextOf(view, t)}</span>
      <Tag tone="quiet">{t('leadLabel')}: {activityLabelOf(view.leadActivity, t)}</Tag>
      {current === null ? null : <Tag tone="quiet">{t('sidekickLabel')}: {activityLabelOf(view.sidekickActivity, t)}</Tag>}
      {view.stopRequested ? <Tag tone="danger">{t('statusStopped')}</Tag> : null}
      {view.pauseRequested ? <Tag tone="warning">{t('statusPaused')}</Tag> : null}
      {view.sessionArchived ? <span data-fusion-archived-notice=""><Tag tone="warning">{t('archivedNotice')}</Tag></span> : null}
      {offline ? (
        <span data-fusion-offline-notice="" data-fusion-readiness={readinessPhase}>
          <Tag tone="warning">{readinessPhase === 'synchronizing' ? t('syncingNotice') : t('offlineNotice')}</Tag>
        </span>
      ) : null}
      {viewingHistory ? (
        <Button size="sm" variant="ghost" data-fusion-action="return-current"
          onClick={() => { injected.returnToCurrent(current) }}>{t('returnToCurrent')}</Button>
      ) : null}
      {current === null ? null : (
        <Button size="sm" variant="ghost" data-fusion-action={shown === current ? 'hide-sidekick' : 'open-sidekick'}
          onClick={() => { injected.setSidekickVisible(current, shown !== current) }}>
          {shown === current ? t('hideSidekick') : t('showSidekick')}
        </Button>
      )}
    </div>
  )
}

/** Render the Lead status strip of one Fusion Session. */
export function FusionStatusStrip(props: FusionStatusProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  const raw = props.useProjection('fusion') as FusionProjectionView | undefined
  if (view === null || !view.present) {
    return <span data-fusion-panel-missing="" data-fusion-raw-version={String(raw?.stateVersion ?? 'none')}
      data-fusion-raw-lead={raw?.leadSessionId ?? ''} style={{ display: 'none' }} />
  }
  return <FusionStatusConnected {...props} view={view} />
}

/** Connected status view; the connection hook only runs for a real Fusion Lead. */
function FusionStatusConnected(props: FusionStatusProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  return <FusionStatusView sessionId={String(props.sessionId)} view={props.view} t={props.t}
    offline={!readiness.canWrite} readinessPhase={readiness.phase} injected={props} />
}

/** Re-export the history selection helpers the pane header and menu use. */
export { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion }
export { readPreferences, writePreferences }
