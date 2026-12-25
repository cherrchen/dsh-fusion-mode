/**
 * Read-only single-Sidekick statistics footer.
 *
 * The native ActivityPill, UsagePill and ContextMeter are not exported by rc.5.
 * This limited P3 presentation reads the same native projections and applies
 * their display formulas without aggregating context or owning execution state.
 * Sources: ui-chat/src/client/chat/StatsPills.tsx:251-348 and
 * ui-conversation/src/client/{context-occupancy.ts:15-24,skeleton/ContextMeter.tsx:56-172}.
 *
 * @module @dsh-fusion-preset/client/sidekick-footer
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconDatabaseOutlineRegular, IconGaugeOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ContextPressureProjection } from '@deepseek-ai/dsh-token-meter/client'
import type {} from '@deepseek-ai/dsh-session-stats/client'

/** Translate function owned by the Fusion locale namespace. */
type Translate = PropsLocale<'fusion'>['t']

/** Resolve the exact rc.5 context occupancy display values.
 * @param pressure - native token-meter projection.
 * @returns bounded occupancy, or null until numerator and capacity are known.
 */
export function footerOccupancy(pressure: ContextPressureProjection | undefined): { readonly percent: number; readonly usedTokens: number; readonly contextWindow: number } | null {
  const usedTokens = pressure?.projectedTokens ?? pressure?.pressureTokens
  if (usedTokens === undefined || pressure?.contextWindow === undefined) return null
  return { percent: Math.min(100, Math.round(usedTokens / pressure.contextWindow * 100)), usedTokens, contextWindow: pressure.contextWindow }
}

/** Format cache hit without rounding a partial hit up to 100 percent.
 * @param cacheReadTokens - native cache-read bucket.
 * @param billedInputTokens - sum of the three prompt-side billing buckets.
 * @returns localized-independent percentage text, or null without billed input.
 */
export function footerCacheHit(cacheReadTokens: number, billedInputTokens: number): string | null {
  if (billedInputTokens <= 0) return null
  if (cacheReadTokens >= billedInputTokens) return '100%'
  if (cacheReadTokens <= 0) return '0%'
  const exact = cacheReadTokens / billedInputTokens * 100
  const rounded = Math.round(exact)
  return rounded < 100 ? String(rounded) + '%' : String(Math.floor(exact * 10) / 10) + '%'
}

/** Format the native decode-rate reading.
 * @param decodeTokens - output tokens paired with decode time.
 * @param decodeMs - paired decode duration.
 * @returns tokens per second, or null without a positive duration.
 */
export function footerRate(decodeTokens: number, decodeMs: number): string | null {
  if (decodeMs <= 0) return null
  const value = Math.max(0, decodeTokens / (decodeMs / 1_000))
  return value >= 10 ? String(Math.round(value)) : String(Math.round(value * 10) / 10)
}

/** Format one duration with the native compact-reading units. */
function duration(ms: number, t: Translate): string {
  if (ms < 1_000) return String(Math.round(ms)) + t('statsMs')
  const seconds = ms / 1_000
  if (seconds < 60) return String(Math.round(seconds * 10) / 10) + t('statsSeconds')
  const whole = Math.round(seconds)
  return Math.floor(whole / 60) + t('statsMinutes') + whole % 60 + t('statsSeconds')
}

/** One labeled dialog reading. */
function Row({ label, value }: { readonly label: string; readonly value: ReactNode }): ReactNode {
  return <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}><dt>{label}</dt><dd style={{ margin: 0, fontVariantNumeric: 'tabular-nums' }}>{value}</dd></div>
}

/** Props of the selected-Sidekick footer. */
export type SidekickFooterProps = Pick<PropsRuntime<'conversation.composer'>, 'useProjection'> & PropsLocale<'fusion'>

/** Render the selected Sidekick's native-style, read-only footer.
 * @param props - Session-bound projection reader and Fusion locale.
 * @returns the footer.
 */
export function SidekickFooter({ useProjection, t }: SidekickFooterProps): ReactNode {
  const stats = useProjection('sessionStats')
  const usage = useProjection('tokenUsage')
  const pressure = useProjection('contextPressure')
  const breakdown = useProjection('contextBreakdown')
  const [open, setOpen] = useState<'activity' | 'usage' | 'context' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const anchorName = '--fusion-context-' + useId().replaceAll(':', '')
  const context = footerOccupancy(pressure)
  const billed = usage == null ? null : usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  const total = usage == null || billed == null ? null : billed + usage.outputTokens
  const cache = usage == null || billed == null ? null : footerCacheHit(usage.cacheReadTokens, billed)
  const rate = stats == null ? null : footerRate(stats.decodeTokens, stats.decodeMs)
  const activityAvailable = stats != null && stats.steps > 0
  const usageAvailable = usage != null && total != null && total > 0
  const activityText = stats == null ? t('unavailable') : String(stats.turns) + ' ' + t('turns') + ' · ' + String(stats.steps) + ' ' + t('steps')
  const usageText = usage == null || total == null ? t('unavailable') : String(total) + ' ' + t('tokens') + (cache == null ? '' : ' · ' + t('cacheHit') + ' ' + cache)
  useEffect(() => {
    if (open === null) return
    const close = (event: Event): void => {
      if (event.target instanceof Node && (root.current?.contains(event.target) || panel.current?.contains(event.target))) return
      setOpen(null)
    }
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') setOpen(null) }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  useEffect(() => { if (context === null) setOpen(current => current === 'context' ? null : current) }, [context])
  const breakdownTotal = breakdown == null ? 0 : breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens
  const parts = context === null ? [] : breakdown == null || breakdownTotal === 0
    ? [{ key: 'total', width: context.percent }]
    : [
      { key: 'system', width: context.percent * breakdown.systemTokens / breakdownTotal },
      { key: 'tools', width: context.percent * breakdown.toolsTokens / breakdownTotal },
      { key: 'messages', width: context.percent * breakdown.messageTokens / breakdownTotal },
    ]
  return (
    <div ref={root} data-fusion-sidekick-footer="" style={{ anchorName, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, flexWrap: 'wrap', minHeight: 28, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>
      {activityAvailable ? <Tooltip label={activityText} side="top" delayMs={200} disabled={open !== null} portal>
        <button type="button" data-fusion-footer-stat="activity" aria-label={activityText} onClick={() => { setOpen(open === 'activity' ? null : 'activity') }} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', padding: '3px 7px', borderRadius: 'var(--dsw-radius-sm)', cursor: 'pointer' }}>
          <IconGaugeOutlineRegular size={14} aria-hidden /><span>{activityText}</span>
        </button>
      </Tooltip> : null}
      {usageAvailable ? <Tooltip label={usageText} side="top" delayMs={200} disabled={open !== null} portal>
        <button type="button" data-fusion-footer-stat="usage" aria-label={usageText} onClick={() => { setOpen(open === 'usage' ? null : 'usage') }} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', padding: '3px 7px', borderRadius: 'var(--dsw-radius-sm)', cursor: 'pointer' }}>
          <IconDatabaseOutlineRegular size={14} aria-hidden /><span>{usageText}</span>
        </button>
      </Tooltip> : null}
      {context === null ? null : (
        <Tooltip label={String(context.percent) + '% ' + t('contextUsed')} side="top" delayMs={200} disabled={open !== null} portal>
          <button type="button" data-fusion-footer-stat="context" aria-label={String(context.percent) + '% ' + t('contextUsed')} aria-expanded={open === 'context'} onClick={() => { setOpen(open === 'context' ? null : 'context') }} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', padding: '3px 7px', borderRadius: 'var(--dsw-radius-sm)', cursor: 'pointer' }}>
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden><circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--dsw-alias-border-l3)" strokeWidth="2" /><circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="2" strokeLinecap="round" strokeDasharray={String(2 * Math.PI * 5.5 * context.percent / 100) + ' ' + String(2 * Math.PI * 5.5)} transform="rotate(-90 7 7)" /></svg>
            <span>{String(context.percent)}%</span>
          </button>
        </Tooltip>
      )}
      {open === null ? null : createPortal(
        <div ref={panel} role="dialog" aria-label={open === 'context' ? t('contextUsed') : open === 'activity' ? t('statsActivityPerformance') : t('statsTokenUsage')} style={{ position: 'fixed', zIndex: 1100, boxSizing: 'border-box', width: 'min(264px, calc(100vw - 24px))', padding: 12, border: 0, borderRadius: 'var(--dsw-radius-lg)', background: 'var(--dsw-specific-menu)', backdropFilter: 'var(--dsw-menu-backdrop-filter)', boxShadow: 'var(--dsw-elevation-prominent)', fontSize: 12, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', positionArea: 'none', top: 'max(12px, var(--dsh-frame-overlay-top, 12px))', bottom: 'max(12px, calc(anchor(top) + 8px))', left: 'max(12px, anchor(left))', right: 12, margin: 0 }}>
          {open === 'activity' ? <dl style={{ display: 'grid', gap: 6, margin: 0 }}><Row label={t('turns')} value={stats?.turns ?? t('unavailable')} /><Row label={t('steps')} value={stats?.steps ?? t('unavailable')} /><Row label={t('statsLlmTime')} value={stats == null ? t('unavailable') : duration(stats.llmMs, t)} /><Row label={t('statsToolTime')} value={stats == null ? t('unavailable') : duration(stats.toolMs, t)} /><Row label={t('statsTtft')} value={stats == null || stats.ttftSteps === 0 ? t('unavailable') : duration(stats.ttftMs / stats.ttftSteps, t)} /><Row label={t('rate')} value={rate == null ? t('unavailable') : rate + ' ' + t('rate')} /></dl> : null}
          {open === 'usage' ? <dl style={{ display: 'grid', gap: 6, margin: 0 }}><Row label={t('statsInput')} value={usage?.uncachedInputTokens ?? t('unavailable')} /><Row label={t('statsCacheRead')} value={usage?.cacheReadTokens ?? t('unavailable')} /><Row label={t('statsCacheWrite')} value={usage?.cacheWriteTokens ?? t('unavailable')} /><Row label={t('statsOutput')} value={usage?.outputTokens ?? t('unavailable')} /><Row label={t('statsTotal')} value={total == null ? t('unavailable') : String(total) + ' ' + t('tokens')} /><Row label={t('cacheHit')} value={cache == null ? t('unavailable') : cache} /></dl> : null}
          {open === 'context' && context !== null ? <><strong>{String(context.percent)}% {t('contextUsed')}</strong><div style={{ display: 'flex', height: 6, margin: '10px 0', overflow: 'hidden', borderRadius: 3 }}>{parts.filter(part => part.width > 0).map(part => <div key={part.key} style={{ width: String(part.width) + '%', background: part.key === 'system' ? 'var(--dsw-alias-chart-system)' : part.key === 'tools' ? 'var(--dsw-alias-chart-tools)' : part.key === 'messages' ? 'var(--dsw-alias-chart-messages)' : 'var(--dsw-alias-label-tertiary)' }} />)}</div>{breakdown == null ? null : <dl style={{ display: 'grid', gap: 6, margin: 0 }}><Row label={t('contextSystem')} value={'~' + String(breakdown.systemTokens)} /><Row label={t('contextTools')} value={'~' + String(breakdown.toolsTokens)} /><Row label={t('contextMessages')} value={'~' + String(breakdown.messageTokens)} /></dl>}</> : null}
        </div>, document.body)}
    </div>
  )
}
