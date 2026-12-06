/**
 * Fusion-owned aggregate statistics pill for the native Composer dock.
 *
 * This is a new `conversation.composer.dock` list entry. It does not replace
 * the native `activity` or `usage` entries, does not rewrite their per-Session
 * semantics and does not create another aggregation store: it only presents the
 * existing FusionStatsStore snapshot with explicit overall/per-role scope.
 *
 * @module @dsh-fusion-mode/client/stats-pill
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconDatabaseOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { useFusionLead } from './projection.ts'
import { useFusionStats, type FusionRoleFigures, type FusionStatsSnapshot } from './stats.ts'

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

const pillStyle: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, boxSizing: 'border-box', maxWidth: '100%',
  padding: '1px 8px', border: 'none', borderRadius: 'var(--dsw-radius-sm)', background: 'transparent',
  color: 'var(--dsw-alias-label-tertiary)', font: 'inherit', fontVariantNumeric: 'tabular-nums',
  lineHeight: 'inherit', whiteSpace: 'nowrap', cursor: 'pointer',
}

function totalTokens(figures: FusionRoleFigures): number | undefined {
  if (figures.inputTokens === undefined && figures.outputTokens === undefined
    && figures.cacheReadTokens === undefined && figures.cacheWriteTokens === undefined) return undefined
  return (figures.inputTokens ?? 0) + (figures.outputTokens ?? 0) + (figures.cacheReadTokens ?? 0) + (figures.cacheWriteTokens ?? 0)
}

/** One exact per-role row in the details dialog. */
function roleRows(label: string, figures: FusionRoleFigures, t: Translate): ReactNode {
  const tokenTotal = totalTokens(figures)
  const parts = [
    figures.turns === undefined ? null : String(figures.turns) + ' ' + t('turns'),
    figures.steps === undefined ? null : String(figures.steps) + ' ' + t('steps'),
    tokenTotal === undefined ? null : String(tokenTotal) + ' ' + t('tokens'),
    figures.model === null ? null : t('modelInUse') + ' ' + figures.model,
  ].filter(part => part !== null)
  return (
    <>
      <dt>{label}</dt>
      <dd data-fusion-stats-role={label}>{figures.hasData && parts.length > 0 ? parts.join(' · ') : t('unavailable')}</dd>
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
  const [, setAnchorLayoutVersion] = useState(0)
  useEffect(() => {
    if (!open) return
    const close = (event: Event): void => {
      if (event.target instanceof Node && (anchor.current?.contains(event.target) || panel.current?.contains(event.target))) return
      setOpen(false)
    }
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') setOpen(false) }
    const layout = (): void => { setAnchorLayoutVersion(version => version + 1) }
    const anchorElement = anchor.current
    const observer = typeof ResizeObserver === 'undefined' || anchorElement === null ? null : new ResizeObserver(layout)
    if (anchorElement !== null) observer?.observe(anchorElement)
    window.addEventListener('resize', layout)
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', key, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', layout)
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  if (stats === null) return <span data-fusion-stats-unavailable="" style={{ display: 'none' }} />
  const tokenTotal = totalTokens(stats.overall)
  const cache = stats.cacheHitRatio === null ? null : String(Math.round(stats.cacheHitRatio * 100)) + '%'
  const rate = stats.generationRate === null ? null : stats.generationRate.toFixed(0) + ' ' + t('rate')
  const compact = [
    t('statsOverall'),
    stats.sidekickSessions > 0 ? t('statsSidekickCount').replace('{count}', String(stats.sidekickSessions)) : null,
    tokenTotal === undefined ? t('unavailable') : String(tokenTotal) + ' ' + t('tokens'),
    cache === null ? null : t('cacheHit') + ' ' + cache,
    rate,
    stats.partial ? t('statsPartial') : null,
  ].filter(part => part !== null).join(' · ')
  const rect = anchor.current?.getBoundingClientRect()
  return (
    <span ref={anchor} style={{ display: 'inline-flex', minWidth: 0, fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)', lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))' }}>
      <Tooltip label={compact} side="top" portal delayMs={200} onlyWhenClipped disabled={open}>
        <button type="button" data-fusion-stats="" data-fusion-stats-pill="" data-fusion-stats-coverage={stats.coverage}
          data-fusion-stats-cache={cache ?? ''} data-fusion-stats-rate={rate ?? ''}
          data-fusion-stats-turns={stats.overall.turns === undefined ? '' : String(stats.overall.turns)}
          data-fusion-stats-tokens={tokenTotal === undefined ? '' : String(tokenTotal)}
          data-fusion-stats-sidekick-sessions={String(stats.sidekickSessions)}
          aria-haspopup="dialog" aria-expanded={open} aria-label={compact}
          onClick={() => { setOpen(current => !current) }}
          style={{ ...pillStyle, background: open ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent', color: open ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-tertiary)' }}>
          <IconDatabaseOutlineRegular size={14} />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{compact}</span>
        </button>
      </Tooltip>
      {open && createPortal(
        <div ref={panel} data-fusion-stats-dialog="" role="dialog" aria-label={t('stats')} style={{
          position: 'fixed', zIndex: 1100, boxSizing: 'border-box', width: 'max-content',
          minWidth: 'min(300px, calc(100vw - 24px))', maxWidth: 'min(440px, calc(100vw - 24px))',
          padding: 16, border: 0, borderRadius: 'var(--dsw-radius-lg)', background: 'var(--dsw-specific-menu)',
          backdropFilter: 'var(--dsw-menu-backdrop-filter)', boxShadow: 'var(--dsw-elevation-prominent)',
          fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto',
          left: Math.min(Math.max(12, (rect as DOMRect).left), Math.max(12, window.innerWidth - Math.min(440, window.innerWidth - 24) - 12)),
          bottom: Math.max(12, window.innerHeight - (rect as DOMRect).top + 8),
        }}>
          <div data-fusion-stats-scope="" style={{ marginBottom: 8, color: 'var(--dsw-alias-label-tertiary)' }}>
            {t('statsScopeNote').replace('{count}', String(stats.sidekickSessions))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 8, color: 'var(--dsw-alias-label-primary)', fontWeight: 500 }}>
            <span>{t('statsOverall')}</span>
            <span>{tokenTotal === undefined ? t('unavailable') : String(tokenTotal) + ' ' + t('tokens')}</span>
          </div>
          <div style={{ marginBottom: 10, borderTop: '0.5px solid var(--dsw-alias-border-l2)' }} aria-hidden />
          <dl data-fusion-stats-details="" style={{ display: 'grid', gridTemplateColumns: 'minmax(76px, auto) minmax(0, 1fr)', gap: '6px 16px', margin: 0, color: 'var(--dsw-alias-label-tertiary)' }}>
            <dt>{t('turns')}</dt><dd>{stats.overall.turns === undefined ? t('unavailable') : stats.overall.turns}</dd>
            <dt>{t('steps')}</dt><dd>{stats.overall.steps === undefined ? t('unavailable') : stats.overall.steps}</dd>
            <dt>{t('cacheHit')}</dt><dd>{cache ?? t('unavailable')}</dd>
            <dt>{t('rate')}</dt><dd>{rate ?? t('unavailable')}</dd>
            <dt>{t('statsSessions')}</dt><dd>{stats.sidekickSessions}</dd>
            <dt>{t('statsByRole')}</dt><dd>{t('statsByRole')}</dd>
            {roleRows(t('leadLabel'), stats.lead, t)}
            {roleRows(t('sidekickLabel'), stats.sidekick, t)}
            <dt>{t('modelInUse')}</dt><dd>{stats.models.length === 0 ? t('unavailable') : stats.models.join(' · ')}</dd>
            {stats.partial ? <><dt>{t('statsPartial')}</dt><dd>{String(stats.missing.sessions)} {t('statsSessions')}{stats.missing.metrics.length === 0 ? '' : ' · ' + stats.missing.metrics.join(', ')}</dd></> : null}
          </dl>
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
