/**
 * Lead-side product surfaces of the Fusion workbench.
 *
 * The status strip and its panels are projections of the Host's durable state:
 * approvals, the Recovery case and the Global Plan come from the validated
 * `fusion` projection, and every decision submits the same trusted `/fusion`
 * command a user could type. Nothing here settles an approval, activates an
 * Agent or fabricates progress. Internal control terms (epoch, aggregate
 * version, effect journal) are not product copy: the strip shows role activity,
 * waiting state and the read-only plan counts.
 *
 * @module @dsh-fusion-mode/client/control
 */

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, Menu, StateDot, Tag, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView, FusionPlanSummary } from '@dsh-fusion-mode/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion } from './controller.ts'
import { useFusionLead } from './projection.ts'
import { catalogModelOf, type FusionModelCatalogLike } from './catalog.ts'
import { effortMenuItemId, modelMenuCommandOf, modelMenuItemId } from './menu.ts'
import { nextRecoveryObservation, recoveryDecisionOf, type FusionRecoveryObservation } from './recovery.ts'
import { useFusionStats, type FusionRoleFigures, type FusionStatsSnapshot } from './stats.ts'
import { activityLabelOf, dotStateOf, statusTextOf } from './view.ts'
import { readPreferences, writePreferences } from './controller.ts'

/** One command outcome shown under the status strip. */
export interface CommandFeedback {
  /** Whether the command was accepted. */
  readonly ok: boolean
  /** Outcome text from the Host. */
  readonly text: string
}

/** Business face of the status strip. */
export interface FusionStatusInjected {
  /** Client Session controller (projection store and native statistics). */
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

/** Render one read-only Global Plan bar. */
export function PlanBar({ plan, t }: { readonly plan: FusionPlanSummary; readonly t: PropsLocale<'fusion'>['t'] }): ReactNode {
  const statusLabel = (status: string): string => {
    if (status === 'accepted') return t('planAccepted')
    if (status === 'implemented') return t('planImplemented')
    if (status === 'running') return t('planRunning')
    if (status === 'blocked') return t('planBlocked')
    if (status === 'cancelled') return t('planCancelled')
    if (status === 'superseded') return t('planSuperseded')
    return t('planPending')
  }
  return (
    <details data-fusion-plan="" data-fusion-plan-accepted={String(plan.accepted)} data-fusion-plan-total={String(plan.total)}
      data-fusion-plan-revision={String(plan.revision)} style={{ color: 'var(--dsw-alias-text-secondary)' }}>
      <summary style={{ cursor: 'pointer' }}>
        {t('plan')} {plan.accepted}/{plan.total} {t('planCompleted')}
        {plan.total > 0 && plan.accepted === plan.total ? ' · ' + t('planAwaitingGlobal') : ''}
      </summary>
      <ul data-fusion-plan-tasks="" style={{ margin: '4px 0 0 16px', padding: 0 }}>
        {plan.tasks.map(task => (
          <li key={task.taskId} data-fusion-plan-task={task.taskId} data-fusion-plan-task-status={task.status}>
            {task.title} — {statusLabel(task.status)}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Render one role's line of a statistics block. */
function roleStatsRow(label: string, figures: FusionRoleFigures, t: PropsLocale<'fusion'>['t'], rate: string | null): ReactNode {
  if (!figures.hasData) {
    return <span data-fusion-stats-role={label}>{label}: {t('unavailable')}</span>
  }
  const parts: string[] = [label]
  if (figures.turns !== undefined) parts.push(String(figures.turns) + ' ' + t('turns'))
  if (figures.steps !== undefined) parts.push(String(figures.steps) + ' ' + t('steps'))
  if (figures.inputTokens !== undefined || figures.outputTokens !== undefined) {
    parts.push(String((figures.inputTokens ?? 0) + (figures.outputTokens ?? 0) + (figures.cacheReadTokens ?? 0) + (figures.cacheWriteTokens ?? 0)) + ' ' + t('tokens'))
  }
  if (rate !== null) parts.push(rate + ' ' + t('rate'))
  if (figures.model !== null) parts.push(t('modelInUse') + ' ' + figures.model)
  return <span data-fusion-stats-role={label}>{parts.join(' · ')}</span>
}

/** Render the overall and per-role statistics. */
export function StatsBlock({ stats, t }: { readonly stats: FusionStatsSnapshot | null; readonly t: PropsLocale<'fusion'>['t'] }): ReactNode {
  if (stats === null) return null
  const cache = stats.cacheHitRatio === null ? null : Math.round(stats.cacheHitRatio * 100) + '%'
  const rate = stats.generationRate === null ? null : stats.generationRate.toFixed(0)
  return (
    <details data-fusion-stats="" data-fusion-stats-cache={cache ?? ''} data-fusion-stats-rate={rate ?? ''}
      data-fusion-stats-coverage={stats.coverage}
      data-fusion-stats-sidekick-sessions={String(stats.sidekickSessions)}
      data-fusion-stats-turns={stats.overall.turns === undefined ? '' : String(stats.overall.turns)}
      data-fusion-stats-tokens={stats.overall.inputTokens === undefined && stats.overall.outputTokens === undefined
        ? ''
        : String((stats.overall.inputTokens ?? 0) + (stats.overall.outputTokens ?? 0) + (stats.overall.cacheReadTokens ?? 0) + (stats.overall.cacheWriteTokens ?? 0))}
      style={{ color: 'var(--dsw-alias-text-secondary)' }}>
      <summary style={{ cursor: 'pointer' }}>
        {t('stats')}: {stats.overall.hasData ? t('statsOverall') : t('unavailable')}
        {' · ' + String(stats.sidekickSessions) + ' ' + t('statsSessions')}
        {stats.coverage === 'partial' ? ' · ' + t('statsPartial') : ''}
        {cache === null ? '' : ' · ' + t('cacheHit') + ' ' + cache}
        {rate === null ? '' : ' · ' + rate + ' ' + t('rate')}
      </summary>
      <div style={{ display: 'grid', gap: 2, marginTop: 4 }}>
        <span>{t('statsByRole')}</span>
        {roleStatsRow(t('leadLabel'), stats.lead, t, null)}
        {roleStatsRow(t('sidekickLabel'), stats.sidekick, t, null)}
        {stats.models.length === 0 ? null : <span>{t('modelInUse')}: {stats.models.join(' · ')}</span>}
      </div>
    </details>
  )
}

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

/**
 * Render the status strip and the decision panels of one Fusion Lead.
 * @param props - validated view, injected clients and localized copy.
 * @returns the strip.
 */
export function FusionStatusView({ sessionId, view, injected, t, offline, readinessPhase }: FusionStatusViewProps): ReactNode {
  const stats = useFusionStats(injected.sessions, view)
  const [feedback, setFeedback] = useState<string | null>(null)
  // The version the user actually observed with this case. It is frozen when the
  // case first appears; a later state change makes it stale instead of silently
  // rebinding it, so a decision always targets what the user saw.
  const [observedRecovery, setObservedRecovery] = useState<FusionRecoveryObservation | null>(null)
  const tabs = useSyncExternalStore(injected.openTabs.subscribe, injected.openTabs.getSnapshot, injected.openTabs.getSnapshot)
  const canDecide = !offline && !view.sessionArchived
  const recovery = view.recovery
  useEffect(() => {
    setObservedRecovery(current => nextRecoveryObservation(recovery?.caseId ?? null, view.stateVersion, current))
  }, [recovery?.caseId, view.stateVersion])
  const recoveryDecision = recoveryDecisionOf(recovery?.caseId ?? null, view.stateVersion, observedRecovery, canDecide)
  const recoveryStale = recoveryDecision.stale
  const submit = (line: string): void => {
    void injected.execute(line).then((result) => {
      setFeedback((result.ok ? '' : t('commandFailed') + ': ') + result.text)
    })
  }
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
  const row = { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }
  return (
    <div data-fusion-panel="" data-fusion-phase={view.phase} data-fusion-state-version={String(view.stateVersion)}
      data-fusion-lead={view.leadSessionId} data-fusion-sidekick={current ?? ''}
      data-fusion-approvals={String(view.approvals.length)} data-fusion-offline={String(offline)} style={{
        display: 'grid', gap: 6, padding: '8px 10px', marginBottom: 6,
        border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
        borderRadius: 12, background: 'var(--dsw-alias-bg-surface, transparent)', fontSize: 12,
      }}>
      <div style={{ ...row, color: 'var(--dsw-alias-text-secondary)' }}>
        <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{t('panelTitle')}</strong>
        <StateDot state={dotStateOf(view)} />
        <span data-fusion-status="">{statusTextOf(view, t)}</span>
        <Tag tone="quiet">{t('leadLabel')}: {activityLabelOf(view.leadActivity, t)}</Tag>
        {current === null ? null : <Tag tone="quiet">{t('sidekickLabel')}: {activityLabelOf(view.sidekickActivity, t)}</Tag>}
        {view.stopRequested ? <Tag tone="danger">{t('statusStopped')}</Tag> : null}
        {view.pauseRequested ? <Tag tone="warning">{t('statusPaused')}</Tag> : null}
        {view.sessionArchived
          ? <span data-fusion-archived-notice=""><Tag tone="warning">{t('archivedNotice')}</Tag></span>
          : null}
        {offline
          ? (
            <span data-fusion-offline-notice="" data-fusion-readiness={readinessPhase}>
              <Tag tone="warning">{readinessPhase === 'synchronizing' ? t('syncingNotice') : t('offlineNotice')}</Tag>
            </span>
          )
          : null}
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
      {view.approvals.length === 0 ? null : (
        <div data-fusion-approvals-block="" style={{ display: 'grid', gap: 6 }}>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('approvalQueue')}</span>
          {view.approvals.map(approval => {
            const token = approval.observationToken
            // A request whose real operation target could not be established is
            // never actionable: an approval that cannot show what it authorizes
            // is not informed consent.
            const operationLines = approval.operationSummary.split('\n').filter(line => line !== '')
            const operationKnown = operationLines.length > 0
            const decidable = canDecide && approval.decidable && token !== null
            // Allow authorizes only an operation the card could show in full;
            // an incomplete or unknown operation permits denial or Stop only.
            const allow = decidable && operationKnown && approval.operationComplete === true
            const decide = (action: 'approve' | 'deny'): void => {
              if (token === null || !decidable || (action === 'approve' && !allow)) return
              submit('/fusion ' + action + ' ' + approval.approvalId + ' ' + token)
            }
            return (
              <div key={approval.approvalId} data-fusion-approval={approval.approvalId}
                data-fusion-approval-token={token ?? ''} data-fusion-approval-decidable={String(decidable)}
                data-fusion-approval-complete={String(approval.operationComplete === true)} style={{
                  display: 'grid', gap: 4, padding: 8,
                  border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 10,
                }}>
                <span style={{ color: 'var(--dsw-alias-text-primary)', fontWeight: 600 }}>{t('approvalTitle')} · {approval.title}</span>
                <div data-fusion-approval-operation="" style={{ display: 'grid', gap: 2 }}>
                  <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('operationLabel')}</span>
                  {operationKnown
                    ? operationLines.map((line, index) => (
                      <code key={approval.approvalId + ':' + String(index)} data-fusion-approval-fact={String(index)}
                        style={{ color: 'var(--dsw-alias-text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{line}</code>
                    ))
                    : <span data-fusion-approval-fact-missing="" style={{ color: 'var(--dsw-alias-text-warning, var(--dsw-alias-text-secondary))' }}>{t('operationUnavailable')}</span>}
                </div>
                {approval.summary === '' ? null : (
                  <span data-fusion-approval-reason="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
                    {t('reasonLabel')}: {approval.summary}
                  </span>
                )}
                {decidable ? null : <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('approvalNotDecidable')}</span>}
                {!decidable || allow ? null : <span data-fusion-approval-incomplete="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('operationIncomplete')}</span>}
                <div style={row}>
                  <Button size="sm" variant="primary" data-fusion-action="approve" data-fusion-approval-id={approval.approvalId}
                    disabled={!allow} onClick={() => { decide('approve') }}>{t('allowOnce')}</Button>
                  <Button size="sm" variant="outline" data-fusion-action="deny" data-fusion-approval-id={approval.approvalId}
                    disabled={!decidable} onClick={() => { decide('deny') }}>{t('deny')}</Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {recovery === null ? null : (
        <div data-fusion-recovery={recovery.caseId} data-fusion-recovery-stale={String(recoveryStale)}
          data-fusion-recovery-observed={String(observedRecovery?.stateVersion ?? '')} style={{
            display: 'grid', gap: 4, padding: 8,
            border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 10,
          }}>
          <span style={{ color: 'var(--dsw-alias-text-primary)', fontWeight: 600 }}>{t('recoveryTitle')}</span>
          <span data-fusion-recovery-summary="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>{recovery.summary}</span>
          <span data-fusion-recovery-observed-label="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
            {t('recoveryObserved')} {observedRecovery === null ? t('unknown') : observedRecovery.stateVersion}
          </span>
          {recoveryStale ? (
            <span role="status" data-fusion-recovery-stale-notice="" style={{ color: 'var(--dsw-alias-text-warning, var(--dsw-alias-text-secondary))' }}>
              {t('recoveryStale')}
            </span>
          ) : null}
          <div style={row}>
            <Button size="sm" variant="primary" data-fusion-action="recover"
              disabled={!recoveryDecision.canConfirm}
              onClick={() => {
                if (observedRecovery === null) return
                submit('/fusion recover ' + observedRecovery.caseId + ' ' + observedRecovery.stateVersion)
              }}>{t('confirmRecovery')}</Button>
            {recoveryStale ? (
              <Button size="sm" variant="outline" data-fusion-action="recover-refresh" disabled={!canDecide}
                onClick={() => { setObservedRecovery({ caseId: recovery.caseId, stateVersion: view.stateVersion }) }}>
                {t('recoveryRefresh')}
              </Button>
            ) : null}
          </div>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('recoveryHint')}</span>
        </div>
      )}
      {view.plan === null ? null : <PlanBar plan={view.plan} t={t} />}
      <StatsBlock stats={stats} t={t} />
      {feedback === null || feedback === '' ? null : <div data-fusion-message="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>{feedback}</div>}
    </div>
  )
}

/**
 * Render the Lead status strip of one Fusion Session.
 * @param props - composed slot props.
 * @returns the strip, or a hidden marker for a non-Fusion Session.
 */
export function FusionStatusStrip(props: FusionStatusProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  const raw = props.useProjection('fusion') as FusionProjectionView | undefined
  if (view === null || !view.present) {
    return <span data-fusion-panel-missing="" data-fusion-raw-version={String(raw?.stateVersion ?? 'none')}
      data-fusion-raw-lead={raw?.leadSessionId ?? ''} style={{ display: 'none' }} />
  }
  return <FusionStatusConnected {...props} view={view} />
}

/**
 * Connected status view; the connection hook only runs for a real Fusion Lead.
 * @param props - composed slot props plus the validated view.
 * @returns the strip.
 */
function FusionStatusConnected(props: FusionStatusProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  // A decision is offered only when the transport has a current generation AND
  // this Session's projection was authoritatively re-synchronized in it. A
  // missing wire service fails closed instead of pretending to be connected.
  const offline = !readiness.canWrite
  return <FusionStatusView sessionId={String(props.sessionId)} view={props.view} t={props.t}
    offline={offline} readinessPhase={readiness.phase} injected={props} />
}

/** Re-export the history selection helpers the pane header and menu use. */
export { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion }
export { readPreferences, writePreferences }

/** Props of the model menu, shared by the control strip. */
export interface FusionModelMenuProps {
  /** Current validated view. */
  readonly view: FusionProjectionView
  /** Load the native model catalog. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
  /** Submit one trusted command line and report its outcome. */
  readonly submit: (line: string) => Promise<CommandFeedback>
  /** Localized copy. */
  readonly t: PropsLocale<'fusion'>['t']
  /** Whether the connection gate refuses writes right now. */
  readonly disabled?: boolean
}

/** Render one role's configured route as a menu label. */
function routeLabelOf(view: FusionProjectionView, role: 'lead' | 'sidekick', t: PropsLocale<'fusion'>['t']): string {
  const route = view.routing[role]
  if (route === null) return t('unavailable')
  const label = (route.provider === undefined ? '' : route.provider + '/') + route.model
  return route.reasoningEffort === undefined ? label : label + ' · ' + route.reasoningEffort
}

/** Render one role's configured effort as a menu label. */
function effortLabelOf(view: FusionProjectionView, role: 'lead' | 'sidekick', t: PropsLocale<'fusion'>['t']): string {
  return view.routing[role]?.reasoningEffort ?? t('defaultEffort')
}

/**
 * Build the frozen two-layer model menu: this Session's configuration only.
 *
 * Layer one lists the two roles and what THIS Session is configured with plus
 * the reset action; layer two lists the real provider models of the chosen role,
 * and the real efforts of its currently configured model. Model and effort are
 * separate entries, so either can change without re-picking the other.
 * Deployment defaults live on the native plugin settings page, never here.
 * @param catalog - native model catalog.
 * @param view - current validated projection.
 * @param t - localized copy.
 * @returns menu entries.
 */
export function modelMenuItems(catalog: FusionModelCatalogLike, view: FusionProjectionView, t: PropsLocale<'fusion'>['t']): readonly MenuEntry[] {
  const modelEntries = (role: 'lead' | 'sidekick'): MenuEntry[] => {
    if (catalog.groups.length === 0) return [{ id: 'model|' + role + '|none', label: t('unavailable'), disabled: true }]
    return catalog.groups.flatMap(group => group.models.map(model => ({
      id: modelMenuItemId(role, group.id, model.id),
      label: group.name + ' · ' + model.name,
    })))
  }
  const effortEntries = (role: 'lead' | 'sidekick'): MenuEntry[] => {
    const configured = view.routing[role]
    const model = catalogModelOf(catalog, configured?.provider, configured?.model)
    const efforts = model?.reasoning?.efforts ?? []
    return [
      { id: effortMenuItemId(role, ''), label: t('defaultEffort') },
      ...efforts.map(effort => ({
        id: effortMenuItemId(role, effort.id),
        label: effort.name,
      })),
    ]
  }
  return [
    { type: 'label', id: 'label-session', text: t('panelTitle') },
    { id: 'lead-model', label: t('leadModel') + ' · ' + routeLabelOf(view, 'lead', t), submenu: modelEntries('lead') },
    { id: 'lead-effort', label: t('leadEffort') + ' · ' + effortLabelOf(view, 'lead', t), submenu: effortEntries('lead') },
    { id: 'sidekick-model', label: t('sidekickModel') + ' · ' + routeLabelOf(view, 'sidekick', t), submenu: modelEntries('sidekick') },
    { id: 'sidekick-effort', label: t('sidekickEffort') + ' · ' + effortLabelOf(view, 'sidekick', t), submenu: effortEntries('sidekick') },
    { type: 'separator', id: 'sep-reset' },
    { id: 'reset', label: t('resetSessionRouting') },
  ]
}

/** Render the model menu trigger and its two-layer menu. */
export function FusionModelMenu({ view, catalog, submit, t, disabled = false }: FusionModelMenuProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [catalogValue, setCatalogValue] = useState<FusionModelCatalogLike | null>(null)
  const [error, setError] = useState<string | null>(null)
  const openMenu = (): void => {
    if (disabled) return
    setOpen(value => !value)
    if (catalogValue === null) {
      void catalog().then(setCatalogValue).catch(() => { setError(t('commandFailed')) })
    }
  }
  const select = (id: string): void => {
    const command = modelMenuCommandOf(id, view.routing)
    if (command.kind === 'ignore') return
    if (command.kind === 'refused') {
      setError(t('noSidekick'))
      return
    }
    setOpen(false)
    setError(null)
    void submit(command.line).then((feedback) => {
      if (!feedback.ok) setError(feedback.text === '' ? t('commandFailed') : feedback.text)
    })
  }
  return (
    <>
      <Button size="sm" variant="ghost" data-fusion-action="model" disabled={disabled} onClick={openMenu}>{t('model')}</Button>
      <Menu
        open={open && catalogValue !== null}
        onClose={() => { setOpen(false) }}
        items={catalogValue === null ? [] : modelMenuItems(catalogValue, view, t)}
        onSelect={select}
        anchor={<span style={{ display: 'none' }} />}
        align="start"
        portal
      />
      {error === null ? null : <span data-fusion-model-error="" style={{ fontSize: 11, color: 'var(--dsw-alias-text-secondary)' }}>{error}</span>}
    </>
  )
}
