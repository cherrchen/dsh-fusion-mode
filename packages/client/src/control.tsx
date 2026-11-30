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

import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, Menu, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView, FusionPlanSummary } from '@dsh-fusion-mode/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { connectionAllowsDecisions, useConnectionState, useFusionLiveness, type FusionConnectionSource, type FusionLiveness } from './connection.ts'
import { historySelectionOf, returnToCurrentSidekick, setSidekickVisible, subscribeHistorySelection, historySelectionVersion } from './controller.ts'
import { useFusionLead } from './projection.ts'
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
  /** Native connection source. */
  readonly connection: FusionConnectionSource | undefined
  /** Read-only liveness witness for stale-state gating. */
  readonly liveness: FusionLiveness | undefined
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
      data-fusion-stats-sidekick-sessions={String(stats.sidekickSessions)}
      data-fusion-stats-turns={stats.overall.turns === undefined ? '' : String(stats.overall.turns)}
      data-fusion-stats-tokens={stats.overall.inputTokens === undefined && stats.overall.outputTokens === undefined
        ? ''
        : String((stats.overall.inputTokens ?? 0) + (stats.overall.outputTokens ?? 0) + (stats.overall.cacheReadTokens ?? 0) + (stats.overall.cacheWriteTokens ?? 0))}
      style={{ color: 'var(--dsw-alias-text-secondary)' }}>
      <summary style={{ cursor: 'pointer' }}>
        {t('stats')}: {stats.overall.hasData ? t('statsOverall') : t('unavailable')}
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
}

/**
 * Render the status strip and the decision panels of one Fusion Lead.
 * @param props - validated view, injected clients and localized copy.
 * @returns the strip.
 */
export function FusionStatusView({ sessionId, view, injected, t, offline }: FusionStatusViewProps): ReactNode {
  const stats = useFusionStats(injected.sessions, view)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [recoveryVersion, setRecoveryVersion] = useState('')
  const tabs = useSyncExternalStore(injected.openTabs.subscribe, injected.openTabs.getSnapshot, injected.openTabs.getSnapshot)
  const canDecide = !offline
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
        {offline ? <Tag tone="warning" data-fusion-offline-notice="">{t('offlineNotice')}</Tag> : null}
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
            const decidable = canDecide && approval.decidable && token !== null
            const decide = (action: 'approve' | 'deny'): void => {
              if (token === null) return
              submit('/fusion ' + action + ' ' + approval.approvalId + ' ' + token)
            }
            return (
              <div key={approval.approvalId} data-fusion-approval={approval.approvalId}
                data-fusion-approval-token={token ?? ''} data-fusion-approval-decidable={String(decidable)} style={{
                  display: 'grid', gap: 4, padding: 8,
                  border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 10,
                }}>
                <span style={{ color: 'var(--dsw-alias-text-primary)', fontWeight: 600 }}>{t('approvalTitle')} · {approval.title}</span>
                <span data-fusion-approval-operation="" style={{ color: 'var(--dsw-alias-text-primary)' }}>
                  {t('operationLabel')}: {approval.operationSummary === '' ? t('operationUnavailable') : approval.operationSummary}
                </span>
                {approval.summary === '' ? null : (
                  <span data-fusion-approval-reason="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
                    {t('reasonLabel')}: {approval.summary}
                  </span>
                )}
                {decidable ? null : <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('approvalNotDecidable')}</span>}
                <div style={row}>
                  <Button size="sm" variant="primary" data-fusion-action="approve" data-fusion-approval-id={approval.approvalId}
                    disabled={!decidable} onClick={() => { decide('approve') }}>{t('allowOnce')}</Button>
                  <Button size="sm" variant="outline" data-fusion-action="deny" data-fusion-approval-id={approval.approvalId}
                    disabled={!decidable} onClick={() => { decide('deny') }}>{t('deny')}</Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {view.recovery === null ? null : (
        <div data-fusion-recovery={view.recovery.caseId} style={{
          display: 'grid', gap: 4, padding: 8,
          border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 10,
        }}>
          <span style={{ color: 'var(--dsw-alias-text-primary)', fontWeight: 600 }}>{t('recoveryTitle')}</span>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{view.recovery.summary}</span>
          <div style={row}>
            <label style={row}>
              <span>{t('recoveryVersionLabel')}</span>
              <input data-fusion-recovery-version="" type="number" min={1} value={recoveryVersion}
                onChange={(event) => { setRecoveryVersion(event.currentTarget.value) }}
                style={{
                  width: 96, padding: '2px 6px', background: 'transparent', color: 'inherit',
                  border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 6,
                }} />
            </label>
            <Button size="sm" variant="primary" data-fusion-action="recover"
              disabled={!canDecide || recoveryVersion.trim() === ''}
              onClick={() => { submit('/fusion recover ' + view.recovery!.caseId + ' ' + recoveryVersion.trim()) }}>{t('confirmRecovery')}</Button>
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
  const state = useConnectionState(props.connection)
  const alive = useFusionLiveness(props.liveness)
  // Without a connection service the build predates the wire root; keep the
  // historical behavior instead of bricking every decision. With a service, only
  // an established generation counts as live, and a failed read proves the Host
  // is unreachable even when the socket still looks open.
  const offline = alive === false || (props.connection !== undefined && !connectionAllowsDecisions(state))
  return <FusionStatusView sessionId={String(props.sessionId)} view={props.view} t={props.t}
    offline={offline} injected={props} />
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
  /** Submit one trusted command line. */
  readonly submit: (line: string) => void
  /** Localized copy. */
  readonly t: PropsLocale<'fusion'>['t']
}

/** Catalog value the menu renders. */
export interface FusionModelCatalogLike {
  readonly groups: readonly {
    readonly id: string
    readonly name: string
    readonly models: readonly {
      readonly id: string
      readonly name: string
      readonly reasoning?: { readonly efforts: readonly { readonly id: string; readonly name: string }[]; readonly defaultEffort?: string }
    }[]
  }[]
}

/**
 * Build the two-layer Lead/Sidekick model menu.
 *
 * The first layer selects the role, the second the provider model, the third the
 * reasoning effort the model really advertises. Deployment defaults use the same
 * shape, so a user can make the same choice for new Sessions.
 * @param catalog - native model catalog.
 * @param view - current projection (labels the configured routes).
 * @param t - localized copy.
 * @returns menu entries.
 */
export function modelMenuItems(catalog: FusionModelCatalogLike, view: FusionProjectionView, t: PropsLocale<'fusion'>['t']): readonly import('@deepseek-ai/dsh-client-ui-primitives').MenuEntry[] {
  const routeLabel = (role: 'lead' | 'sidekick'): string => {
    const route = view.routing[role]
    return route === null || route.model === undefined ? t('unavailable') : (route.provider === undefined ? '' : route.provider + '/') + route.model
  }
  const modelsOf = (prefix: string, roleLabel: string): import('@deepseek-ai/dsh-client-ui-primitives').MenuItem => ({
    id: prefix + ':role',
    label: roleLabel + ' · ' + routeLabel(prefix === 'pick' ? 'lead' : 'sidekick'),
    submenu: catalog.groups.flatMap(group => group.models.map(model => ({
      id: 'model:' + prefix + ':' + group.id + ':' + model.id,
      label: group.name + ' · ' + model.name,
      submenu: [
        {
          id: prefix + '|' + group.id + '|' + model.id + '|',
          label: t('defaultEffort'),
        },
        ...(model.reasoning?.efforts ?? []).map(effort => ({
          id: prefix + '|' + group.id + '|' + model.id + '|' + effort.id,
          label: effort.name,
        })),
      ],
    }))),
  })
  const reset: import('@deepseek-ai/dsh-client-ui-primitives').MenuEntry[] = [
    { type: 'separator', id: 'sep-reset' },
    { id: 'reset|both', label: t('resetSessionRouting') },
  ]
  const defaults: import('@deepseek-ai/dsh-client-ui-primitives').MenuItem = {
    id: 'defaults',
    label: t('deploymentDefaults'),
    submenu: catalog.groups.flatMap(group => group.models.map(model => ({
      id: 'default-model:' + group.id + ':' + model.id,
      label: group.name + ' · ' + model.name,
      submenu: [{
        id: 'default-lead|' + group.id + '|' + model.id + '|',
        label: t('leadLabel'),
      }, {
        id: 'default-sidekick|' + group.id + '|' + model.id + '|',
        label: t('sidekickLabel'),
      }],
    }))),
  }
  return [
    { type: 'label', id: 'label-session', text: t('panelTitle') },
    modelsOf('pick-lead', t('leadModel')),
    modelsOf('pick-sidekick', t('sidekickModel')),
    ...reset,
    { type: 'separator', id: 'sep-defaults' },
    defaults,
  ]
}

/** Render the model menu trigger and its two-layer menu. */
export function FusionModelMenu({ view, catalog, submit, t }: FusionModelMenuProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [catalogValue, setCatalogValue] = useState<FusionModelCatalogLike | null>(null)
  const [error, setError] = useState<string | null>(null)
  const openMenu = (): void => {
    setOpen(value => !value)
    if (catalogValue === null) {
      void catalog().then(setCatalogValue).catch(() => { setError(t('commandFailed')) })
    }
  }
  const select = (id: string): void => {
    const [kind, provider, model, effort] = id.split('|')
    if (provider === undefined || model === undefined) return
    const p = decodeURIComponent(provider)
    const m = decodeURIComponent(model)
    const e = effort === undefined || effort === '' ? '' : ' ' + decodeURIComponent(effort)
    if (kind === 'pick-lead') submit('/fusion route lead ' + p + ' ' + m + e)
    else if (kind === 'pick-sidekick') submit('/fusion route sidekick ' + p + ' ' + m + e)
    else if (kind === 'default-lead') submit('/fusion default-route lead ' + p + ' ' + m + e)
    else if (kind === 'default-sidekick') submit('/fusion default-route sidekick ' + p + ' ' + m + e)
    else if (kind === 'reset') submit('/fusion route-reset')
    else return
    setOpen(false)
    setError(null)
  }
  return (
    <>
      <Button size="sm" variant="ghost" data-fusion-action="model" onClick={openMenu}>{t('model')}</Button>
      <Menu
        open={open && catalogValue !== null}
        onClose={() => { setOpen(false) }}
        items={catalogValue === null ? [] : modelMenuItems(catalogValue, view, t)}
        onSelect={select}
        anchor={<span style={{ display: 'none' }} />}
        align="start"
        portal
      />
      {error === null ? null : <span style={{ fontSize: 11, color: 'var(--dsw-alias-text-secondary)' }}>{error}</span>}
    </>
  )
}
