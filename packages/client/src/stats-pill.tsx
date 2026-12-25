/**
 * Fusion-owned aggregate statistics pill for the native Composer dock.
 *
 * The Fusion summary and the Lead/Sidekick role dialogs present the existing
 * FusionStatsStore snapshot. Native Activity, Usage and ContextMeter entries
 * remain untouched; exact rc.5 cannot remove only the Fusion Lead's native
 * Activity/Usage entries.
 *
 * @module @dsh-fusion-preset/client/stats-pill
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconDatabaseOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'
import { useFusionLead } from './projection.ts'
import { cacheHitRatioOf, generationRateOf, useFusionStats, type FusionRoleFigures, type FusionStatsSnapshot } from './stats.ts'

/** Injected business face of the Fusion statistics pill. */
export interface FusionStatsInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
}

/** Full props of the composer-dock entry. */
export type FusionStatsPillProps =
  PropsRuntime<'conversation.composer.dock'>
  & PropsLocale<'fusion'>
  & FusionStatsInjected

type Translate = PropsLocale<'fusion'>['t']
type StatsScope = 'fusion' | 'lead' | 'sidekick'

const pillStyle: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, boxSizing: 'border-box', maxWidth: '100%',
  padding: '1px 8px', border: 'none', borderRadius: 'var(--dsw-radius-sm)', background: 'transparent',
  color: 'var(--dsw-alias-label-tertiary)', font: 'inherit', fontVariantNumeric: 'tabular-nums',
  lineHeight: 'inherit', whiteSpace: 'nowrap', cursor: 'pointer',
}

const rowStyle: CSSProperties = {
  display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16,
}

const sectionStyle: CSSProperties = {
  margin: '10px 0 0', paddingTop: 10, borderTop: '0.5px solid var(--dsw-alias-border-l2)',
}

const tabListStyle: CSSProperties = {
  display: 'flex', gap: 4, marginBottom: 8, padding: 3,
  border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-sm)',
  background: 'var(--dsw-alias-interactive-bg-normal)',
}

const tabStyle: CSSProperties = {
  flex: 1, minWidth: 0, padding: '4px 10px', border: 0, borderRadius: 'var(--dsw-radius-sm)',
  background: 'transparent', color: 'var(--dsw-alias-label-tertiary)', font: 'inherit',
  textAlign: 'center', cursor: 'pointer',
}

const selectedTabStyle: CSSProperties = {
  background: 'var(--dsw-alias-interactive-bg-active)', color: 'var(--dsw-alias-label-primary)',
}

/** Sum all four Token buckets, keeping an incomplete total unknown. */
function completeTotalTokens(figures: FusionRoleFigures): number | undefined {
  if (figures.inputTokens === undefined || figures.outputTokens === undefined
    || figures.cacheReadTokens === undefined || figures.cacheWriteTokens === undefined) return undefined
  return figures.inputTokens + figures.outputTokens + figures.cacheReadTokens + figures.cacheWriteTokens
}

/** Format one duration with the native compact-reading units. */
function formatDuration(ms: number, t: Translate): string {
  if (ms < 1_000) return String(Math.round(ms)) + t('statsMs')
  const seconds = ms / 1_000
  if (seconds < 60) return String(Math.round(seconds * 10) / 10) + t('statsSeconds')
  const whole = Math.round(seconds)
  return Math.floor(whole / 60) + t('statsMinutes') + whole % 60 + t('statsSeconds')
}

/** Render one optional figure without turning absence into zero. */
function reading(value: string | undefined, t: Translate): string {
  return value ?? t('unavailable')
}

/** One labeled figure in a role dialog. */
function MetricRow({ label, value, t }: { readonly label: string; readonly value: string | undefined; readonly t: Translate }): ReactNode {
  return (
    <div style={rowStyle}>
      <dt>{label}</dt>
      <dd style={{ margin: 0, fontVariantNumeric: 'tabular-nums' }}>{reading(value, t)}</dd>
    </div>
  )
}

/** The four DEC-B3-02 fields for one role in the Fusion summary. */
function roleSummary(figures: FusionRoleFigures, models: readonly string[], tokensComplete: boolean, t: Translate): string {
  return [
    figures.turns === undefined ? t('unavailable') : String(figures.turns) + ' ' + t('turns'),
    figures.steps === undefined ? t('unavailable') : String(figures.steps) + ' ' + t('steps'),
    !tokensComplete || completeTotalTokens(figures) === undefined ? t('unavailable') : String(completeTotalTokens(figures)) + ' ' + t('tokens'),
    models.length === 0 ? t('unavailable') : t('modelInUse') + ' ' + models.join(' · '),
  ].join(' · ')
}

/** Activity/performance and Token Usage sections for one role. */
function RoleDetails({ figures, models, coverage, performance, t }: {
  readonly figures: FusionRoleFigures
  readonly models: readonly string[]
  readonly coverage: FusionStatsSnapshot['roleCoverage']['lead']
  readonly performance: FusionStatsSnapshot['performanceCoverage']['lead']
  readonly t: Translate
}): ReactNode {
  const total = coverage.tokens ? completeTotalTokens(figures) : undefined
  const cache = coverage.tokens ? cacheHitRatioOf(figures.cacheReadTokens, figures.inputTokens, figures.cacheWriteTokens) : null
  const rate = coverage.decode ? generationRateOf(figures.decodeTokens, figures.decodeMs) : null
  const ttft = performance.ttft && figures.ttftMs !== undefined && figures.ttftSteps !== undefined && figures.ttftSteps > 0
    ? formatDuration(figures.ttftMs / figures.ttftSteps, t)
    : undefined
  return (
    <>
      <section data-fusion-stats-section="activity" style={sectionStyle}>
        <h3 style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 500 }}>{t('statsActivityPerformance')}</h3>
        <dl data-fusion-stats-performance="" style={{ display: 'grid', gap: 6, margin: 0 }}>
          <MetricRow label={t('turns')} value={figures.turns === undefined ? undefined : String(figures.turns)} t={t} />
          <MetricRow label={t('steps')} value={figures.steps === undefined ? undefined : String(figures.steps)} t={t} />
          <MetricRow label={t('statsLlmTime')} value={!performance.llmMs || figures.llmMs === undefined ? undefined : formatDuration(figures.llmMs, t)} t={t} />
          <MetricRow label={t('statsToolTime')} value={!performance.toolMs || figures.toolMs === undefined ? undefined : formatDuration(figures.toolMs, t)} t={t} />
          <MetricRow label={t('statsTtft')} value={ttft} t={t} />
          <MetricRow label={t('rate')} value={rate === null ? undefined : rate.toFixed(0) + ' ' + t('rate')} t={t} />
          <MetricRow label={t('modelInUse')} value={models.length === 0 ? undefined : models.join(' · ')} t={t} />
        </dl>
      </section>
      <section data-fusion-stats-section="tokens" style={sectionStyle}>
        <h3 style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 500 }}>{t('statsTokenUsage')}</h3>
        <dl data-fusion-stats-token-usage="" style={{ display: 'grid', gap: 6, margin: 0 }}>
          <MetricRow label={t('statsInput')} value={figures.inputTokens === undefined ? undefined : String(figures.inputTokens)} t={t} />
          <MetricRow label={t('statsCacheRead')} value={figures.cacheReadTokens === undefined ? undefined : String(figures.cacheReadTokens)} t={t} />
          <MetricRow label={t('statsCacheWrite')} value={figures.cacheWriteTokens === undefined ? undefined : String(figures.cacheWriteTokens)} t={t} />
          <MetricRow label={t('statsOutput')} value={figures.outputTokens === undefined ? undefined : String(figures.outputTokens)} t={t} />
          <MetricRow label={t('statsTotal')} value={total === undefined ? undefined : String(total) + ' ' + t('tokens')} t={t} />
          <MetricRow label={t('cacheHit')} value={cache === null ? undefined : String(Math.round(cache * 100)) + '%'} t={t} />
        </dl>
      </section>
    </>
  )
}

/** Present one frozen aggregate snapshot in the native pill hierarchy. */
export function FusionStatsPillView({ stats, t }: {
  readonly stats: FusionStatsSnapshot | null
  readonly t: Translate
}): ReactNode {
  const anchor = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<StatsScope>('fusion')
  const [, setAnchorLayoutVersion] = useState(0)
  const close = (): void => {
    setOpen(false)
    setScope('fusion')
  }
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: Event): void => {
      if (event.target instanceof Node && (anchor.current?.contains(event.target) || panel.current?.contains(event.target))) return
      close()
    }
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') close() }
    const layout = (): void => { setAnchorLayoutVersion(version => version + 1) }
    const anchorElement = anchor.current
    const observer = typeof ResizeObserver === 'undefined' || anchorElement === null ? null : new ResizeObserver(layout)
    if (anchorElement !== null) observer?.observe(anchorElement)
    window.addEventListener('resize', layout)
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', layout)
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  if (stats === null) return <span data-fusion-stats-unavailable="" style={{ display: 'none' }} />
  const tokenTotal = completeTotalTokens(stats.overall)
  const cache = stats.cacheHitRatio === null ? null : String(Math.round(stats.cacheHitRatio * 100)) + '%'
  const rate = stats.generationRate === null ? null : stats.generationRate.toFixed(0) + ' ' + t('rate')
  const sidekickCount = stats.sidekickIdentityCount ?? stats.sidekickSessions
  const compact = t('statsPill').replace('{count}', String(sidekickCount))
  const sidekickModels = stats.sidekickModels
  const leadModels = stats.lead.model === null ? [] : [stats.lead.model]
  const scopeLabel = scope === 'fusion' ? t('statsOverall') : scope === 'lead' ? t('leadLabel') : t('sidekickLabel')
  const rect = anchor.current?.getBoundingClientRect()
  return (
    <span ref={anchor} style={{ display: 'inline-flex', minWidth: 0, fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)', lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))' }}>
      <Tooltip label={compact} side="top" portal delayMs={200} onlyWhenClipped disabled={open}>
        <button type="button" data-fusion-stats="" data-fusion-stats-pill="" data-fusion-stats-coverage={stats.coverage}
          data-fusion-stats-cache={cache ?? ''} data-fusion-stats-rate={rate ?? ''}
          data-fusion-stats-turns={stats.overall.turns === undefined ? '' : String(stats.overall.turns)}
          data-fusion-stats-tokens={tokenTotal === undefined ? '' : String(tokenTotal)}
          data-fusion-stats-sidekick-sessions={String(sidekickCount)}
          aria-haspopup="dialog" aria-expanded={open} aria-label={compact}
          onClick={() => { if (open) close(); else setOpen(true) }}
          style={{ ...pillStyle, background: open ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent', color: open ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-tertiary)' }}>
          <IconDatabaseOutlineRegular size={14} />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{compact}</span>
        </button>
      </Tooltip>
      {open && createPortal(
        <div ref={panel} data-fusion-stats-dialog="" data-fusion-stats-scope={scope} role="dialog" aria-label={scopeLabel} style={{
          position: 'fixed', zIndex: 1100, boxSizing: 'border-box', width: 'max-content',
          minWidth: 'min(300px, calc(100vw - 24px))', maxWidth: 'min(440px, calc(100vw - 24px))',
          padding: 16, border: 0, borderRadius: 'var(--dsw-radius-lg)', background: 'var(--dsw-specific-menu)',
          backdropFilter: 'var(--dsw-menu-backdrop-filter)', boxShadow: 'var(--dsw-elevation-prominent)',
          fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto',
          left: Math.min(Math.max(12, (rect as DOMRect).left), Math.max(12, window.innerWidth - Math.min(440, window.innerWidth - 24) - 12)),
          bottom: Math.max(12, window.innerHeight - (rect as DOMRect).top + 8),
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 8, color: 'var(--dsw-alias-label-primary)', fontWeight: 500 }}>
            <span>{scopeLabel}</span>
            {scope === 'fusion' ? null : <button type="button" data-fusion-stats-back="" onClick={() => { setScope('fusion') }} style={{ border: 0, background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>{t('statsBack')}</button>}
          </div>
          <div data-fusion-stats-scope-note="" style={{ marginBottom: 8, color: 'var(--dsw-alias-label-tertiary)' }}>
            {scope === 'fusion'
              ? t('statsScopeNote').replace('{count}', String(sidekickCount))
              : scope === 'lead' ? t('statsLeadScope') : t('statsSidekickScope')}
          </div>
          {stats.partial ? <div data-fusion-stats-partial="" style={{ marginBottom: 8, color: 'var(--dsw-alias-label-tertiary)' }}>{t('statsPartial')} · {stats.missing.sessions} {t('statsSessions')}{stats.missing.metrics.length === 0 ? '' : ' · ' + stats.missing.metrics.join(', ')}</div> : null}
          <div role="tablist" aria-label={t('stats')} style={tabListStyle}>
            {([
              ['fusion', t('statsOverview')],
              ['lead', t('leadLabel')],
              ['sidekick', t('sidekickLabel')],
            ] as const).map(([role, label]) => (
              <button key={role} type="button" role="tab" id={`fusion-stats-tab-${role}`}
                aria-selected={scope === role} aria-controls={`fusion-stats-panel-${role}`}
                tabIndex={scope === role ? 0 : -1} data-fusion-stats-open={role}
                onClick={() => { setScope(role) }}
                onKeyDown={(event) => {
                  const roles = ['fusion', 'lead', 'sidekick'] as const
                  const index = roles.indexOf(role)
                  const next = event.key === 'ArrowRight' ? roles[(index + 1) % roles.length]
                    : event.key === 'ArrowLeft' ? roles[(index + roles.length - 1) % roles.length]
                      : event.key === 'Home' ? roles[0] : event.key === 'End' ? roles[roles.length - 1] : null
                  if (next === null || next === undefined) return
                  event.preventDefault()
                  setScope(next)
                  document.getElementById(`fusion-stats-tab-${next}`)?.focus()
                }}
                style={{ ...tabStyle, ...(scope === role ? selectedTabStyle : {}) }}>{label}</button>
            ))}
          </div>
          {scope === 'fusion' ? (
            <div data-fusion-stats-summary="" role="tabpanel" id="fusion-stats-panel-fusion" aria-labelledby="fusion-stats-tab-fusion">
                {([
                ['lead', t('leadLabel'), stats.lead, leadModels],
                ['sidekick', t('sidekickLabel'), stats.sidekick, sidekickModels],
              ] as const).map(([role, label, figures, models]) => (
                <div key={role} data-fusion-stats-role={label} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 0' }}>
                  <strong style={{ fontWeight: 500 }}>{label}</strong>
                  <span style={{ color: 'var(--dsw-alias-label-tertiary)' }}>{roleSummary(figures, models, role === 'lead' ? stats.roleCoverage.lead.tokens : stats.roleCoverage.sidekick.tokens, t)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div role="tabpanel" id={`fusion-stats-panel-${scope}`} aria-labelledby={`fusion-stats-tab-${scope}`}>
              <RoleDetails figures={scope === 'lead' ? stats.lead : stats.sidekick}
                models={scope === 'lead' ? leadModels : sidekickModels}
                coverage={scope === 'lead' ? stats.roleCoverage.lead : stats.roleCoverage.sidekick}
                performance={scope === 'lead' ? stats.performanceCoverage.lead : stats.performanceCoverage.sidekick} t={t} />
            </div>
          )}
        </div>, document.body,
      )}
    </span>
  )
}

/** Connected Fusion aggregate pill; ordinary Sessions contribute nothing. */
export function FusionStatsPill(props: FusionStatsPillProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  if (view === null || !view.present) return <span data-fusion-stats-unavailable="" style={{ display: 'none' }} />
  return <ConnectedStats {...props} view={view} />
}

/** Read the existing shared statistics store for this Lead. */
function ConnectedStats(props: FusionStatsPillProps & { readonly view: FusionProjectionView }): ReactNode {
  const stats = useFusionStats(props.sessions, props.view)
  return <FusionStatsPillView stats={stats} t={props.t} />
}
