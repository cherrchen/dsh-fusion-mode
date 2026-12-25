/**
 * Lead-side collaboration status strip.
 *
 * Approval, Recovery, Global Plan and aggregate statistics are separate
 * native-composed surfaces. This strip retains only the remaining collaboration
 * status and Sidekick workspace controls; it never settles business state.
 *
 * @module @dsh-fusion-preset/client/control
 */

import { useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, IconStopFillRegular, IconUsersOutlineRegular, Tag, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion, readPreferences, writePreferences } from './controller.ts'
import { inputDockPanelStyle } from './plan.tsx'
import { SidekickMenuHost } from './model-options.tsx'
import type { FusionModelCatalogLike } from './catalog.ts'
import { useFusionLead } from './projection.ts'
import { statusTextOf } from './view.ts'
import { FusionHistoryMenu } from './workbench.tsx'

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
  /** Open one historical Sidekick read-only. */
  readonly openHistory: (sidekickSessionId: string) => boolean
  /** Load the native model catalog for the persistent Sidekick menu. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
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
  const noCurrentHistory = current === null && shown === null && view.sidekickHistory.length > 0
  const canStop = !offline && !view.sessionArchived && !view.stopRequested
    && (view.legalActions as readonly string[]).includes('stop')
  const hasContent = view.phase !== 'idle' || view.userTaskId !== null || view.userTaskCompleted === true
    || view.sidekickSessionId !== null || view.approvals.length > 0
    || view.recovery !== null || view.plan !== null || view.stopRequested || noCurrentHistory || canStop
    || view.sessionArchived || offline
    || (view.taskDecision?.status === 'awaiting' && view.taskDecision.blockingOccurrenceId !== null)
  const queueBlocked = view.taskDecision?.status === 'awaiting' && view.taskDecision.blockingOccurrenceId !== null
  const hasSecondaryRow = queueBlocked || view.sessionArchived || offline || noCurrentHistory || current !== null
  if (!hasContent) {
    return <span data-fusion-panel-missing="" data-fusion-raw-version={String(view.stateVersion)}
      data-fusion-raw-lead={view.leadSessionId} style={{ display: 'none' }} />
  }
  return (
    <section data-fusion-panel="" data-fusion-phase={view.phase} data-fusion-state-version={String(view.stateVersion)}
      data-fusion-lead={view.leadSessionId} data-fusion-sidekick={current ?? ''}
      data-fusion-approvals={String(view.approvals.length)} data-fusion-offline={String(offline)}
      aria-label={t('panelTitle')} style={inputDockPanelStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '6px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
          <span aria-hidden="true" style={{
            display: 'grid', flex: 'none', placeItems: 'center', width: 16, height: 16,
            color: 'var(--dsw-alias-label-tertiary)',
          }}>
            <IconUsersOutlineRegular />
          </span>
          <span style={{ flex: 'none', fontSize: 13, lineHeight: '24px', fontWeight: 500, color: 'var(--dsw-alias-label-primary)' }}>
            {t('panelTitle')}
          </span>
          <span data-fusion-status="" style={{
            flex: '1 1 auto', minWidth: 0, overflow: 'hidden', fontSize: 13, lineHeight: '20px', fontWeight: 400,
            color: 'var(--dsw-alias-label-tertiary)', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {statusTextOf(view, t)}
          </span>
          {canStop ? (
            <Tooltip side="top" label={t('stopFusionHint')}>
              <Button size="sm" variant="ghost" data-fusion-action="stop" aria-label={t('stopFusion')}
                icon={<IconStopFillRegular size={16} aria-hidden="true" />}
                onClick={() => { void injected.execute('/fusion stop') }} />
            </Tooltip>
          ) : null}
        </div>
        {hasSecondaryRow ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {queueBlocked ? (
            <span data-fusion-queue-warning="" data-fusion-blocking-occurrence={view.taskDecision!.blockingOccurrenceId!}>
              <Tag tone="warning">{t('queueWaitingTitle')}: {t('queueWaitingBody')}</Tag>
            </span>
          ) : null}
          {view.sessionArchived ? <span data-fusion-archived-notice=""><Tag tone="warning">{t('archivedNotice')}</Tag></span> : null}
          {offline ? (
            <span data-fusion-offline-notice="" data-fusion-readiness={readinessPhase}>
              <Tag tone="warning">{readinessPhase === 'synchronizing' ? t('syncingNotice') : t('offlineNotice')}</Tag>
            </span>
          ) : null}
          {noCurrentHistory ? (
            <FusionHistoryMenu entries={view.sidekickHistory} selectedId="" onSelect={(id) => { injected.openHistory(id) }} t={t} />
          ) : null}
            {current === null ? null : (
              <Button size="sm" variant="ghost" data-fusion-action={shown === current ? 'hide-sidekick' : 'open-sidekick'}
                onClick={() => { injected.setSidekickVisible(current, shown !== current) }}>
                {shown === current ? t('hideSidekick') : t('showSidekick')}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </section>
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
  return (
    <>
      <SidekickMenuHost {...props} />
      <FusionStatusView sessionId={String(props.sessionId)} view={props.view} t={props.t}
        offline={!readiness.canWrite} readinessPhase={readiness.phase} injected={props} />
    </>
  )
}

/** Re-export the history selection helpers the pane header and menu use. */
export { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion }
export { readPreferences, writePreferences }
