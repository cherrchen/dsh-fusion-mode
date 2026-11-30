/**
 * Fusion Foundation client components.
 *
 * The components are deliberately small production surfaces, not a bespoke
 * renderer: the Sidekick conversation is the native Conversation factory, the
 * Lead control strip and Hero preset chip use the native primitives, and every
 * decision button executes the trusted `/fusion` command instead of settling
 * anything in the browser.
 *
 * @module @dsh-fusion-mode/client/components
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ISessions, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Button, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  ComposerChainProps,
  ConversationViewsProps,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ResourceProvider } from '@deepseek-ai/dsh-client-resources/client'
import type {
  PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-session-stats/client'
import type {} from '@deepseek-ai/dsh-token-meter/client'
import { FUSION_SIDEKICK_MODE_ID } from '@dsh-fusion-mode/contracts'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { isPlainRecord } from './guards.ts'
import { useForeignProjection, useFusionLead } from './projection.ts'
import { resolveFusionSidekickTarget } from './resource.ts'

/** Resource value retained by one Sidekick pane occurrence. */
export interface FusionChatResource {
  /** Address the tab was opened with. */
  readonly address: string
  /** Retained native Session reference. */
  readonly reference: SessionReference
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface ResourceProtocolMap {
    /** One embedded, read-only Fusion Sidekick conversation. */
    fusionchat: FusionChatResource
  }

  interface SlotMap {
    /** Session-scoped Conversation occurrence hosted by one Fusion Sidekick tab. */
    'fusion.sidekick.conversation': { kind: 'single'; scope: 'session' }
  }
}

/** Wait until a resource occurrence is released. */
function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  const { promise, resolve } = Promise.withResolvers<void>()
  signal.addEventListener('abort', () => { resolve() }, { once: true })
  return promise
}

/**
 * Build the resource owner of the Sidekick pane.
 *
 * The provider retains the real native Session through the client Session
 * controller; the tab never owns model execution, a composer, or an Agent.
 * @param sessions - client Session controller.
 * @returns the resource provider.
 */
export function fusionChatResourceProvider(sessions: ISessions): ResourceProvider<'fusionchat'> {
  return {
    protocol: 'fusionchat',
    async *open(address, { signal }) {
      const parsed = parseFusionSidekickAddress(address)
      if (parsed === undefined) throw new Error('dsh-fusion-mode: invalid Sidekick resource address "' + address + '"')
      if (signal.aborted) return
      const target = resolveFusionSidekickTarget(sessions, parsed)
      const reference = sessions.retain(target, { source: 'fusionSidekick', signal })
      try {
        yield { ok: true, value: { address, reference } }
        await waitForAbort(signal)
      } finally {
        reference.release()
      }
    },
  }
}

/** The fixed native Conversation view used by an embedded Sidekick body. */
export function FixedChatConversationView(props: ConversationViewsProps) {
  return <>{props.renderSlot('conversation.session', { view: 'chat' })}</>
}

/** Read one Session's preset through the native projection summary. */
function presetOfSession(sessions: ISessions, sessionId: string): string | null {
  const summary = sessions.list.getSnapshot().byId[sessionId as SessionId]
  const preset = summary?.projectionValues?.agentPreset
  if (typeof preset === 'string') return preset
  const binding = sessions.binding(sessionId as SessionId)
  const value = binding?.session.projections.faceOf('agentPreset').getSnapshot()
  return typeof value === 'string' ? value : null
}

/**
 * Select the read-only composer takeover for a Fusion Sidekick Session.
 *
 * Only the exact internal Sidekick preset is claimed: ordinary native
 * subagents keep their own composer, and a native approval (priority 1) still
 * outranks this entry.
 * @param owner - composer chain owner values.
 * @param sessions - client Session controller.
 * @returns the matched Session, or null.
 */
export function selectFusionSidekickComposer(owner: ComposerChainProps, sessions: ISessions): { readonly sessionId: SessionId } | null {
  const sessionId = owner.sessionId
  if (sessionId === undefined) return null
  return presetOfSession(sessions, String(sessionId)) === FUSION_SIDEKICK_MODE_ID ? { sessionId } : null
}

/** Business face of the read-only composer entry. */
export interface ReadOnlyComposerInjected {
  /** Resolved Sidekick label. */
  readonly label: string
}

/** Full props of the read-only Sidekick composer bar. */
export type ReadOnlyComposerProps =
  PropsRuntime<'conversation.composer'>
  & PropsLocale<'fusion'>
  & { readonly matched: { readonly sessionId: SessionId } }
  & ReadOnlyComposerInjected

/**
 * Render the read-only notice that replaces a Sidekick composer.
 * @param props - composed slot props.
 * @returns the bar.
 */
export function ReadOnlyComposer({ t, label }: ReadOnlyComposerProps) {
  return (
    <div data-fusion-readonly="" style={{
      display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
      border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
      borderRadius: 10, color: 'var(--dsw-alias-text-secondary)', fontSize: 12,
    }}>
      <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{label}</strong>
      <span>{t('readOnlyHint')}</span>
    </div>
  )
}

/** Props of one Fusion Sidekick tab body. */
export type FusionSidekickTabProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<'fusion.sidekick.conversation'>

/**
 * Render the right-Sidebar body of one Sidekick tab.
 * @param props - composed slot props.
 * @returns the embedded conversation, or a placeholder while the resource opens.
 */
export function FusionSidekickTab({ useResource, useTabInfo, SessionProvider, renderSlot }: FusionSidekickTabProps) {
  const { tab } = useTabInfo()
  const resource = useResource<'fusionchat'>(tab.contentId)
  const parsed = parseFusionSidekickAddress(tab.contentId)
  return (
    <div data-fusion-sidekick-pane="" data-fusion-pane-address={tab.contentId}
      data-fusion-pane-lead={parsed?.leadSessionId ?? ''} data-fusion-pane-sidekick={parsed?.sidekickSessionId ?? ''}
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      {resource.value === undefined
        ? <div style={{ padding: 12, color: 'var(--dsw-alias-text-secondary)', fontSize: 12 }}>{tab.contentId}</div>
        : (
          <SessionProvider session={resource.value.reference}>
            {renderSlot('fusion.sidekick.conversation', {})}
          </SessionProvider>
        )}
    </div>
  )
}

/** Props of the embedded Sidekick conversation. */
export type SidekickConversationProps =
  PropsRuntime<'fusion.sidekick.conversation'>
  & PropsRenderFactories

/**
 * Render the native Conversation content of the retained Sidekick Session.
 * @param props - composed slot props.
 * @returns the shared content factory occurrence.
 */
export function SidekickConversation({ renderFactorySlot }: SidekickConversationProps) {
  return renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false }, {
    slots: { views: FixedChatConversationView },
  })
}

/** Model catalog value the control panel renders. */
export interface FusionModelCatalog {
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

/** One command outcome shown under the control strip. */
export interface CommandFeedback {
  readonly ok: boolean
  readonly text: string
}

/** Business face of the Lead control strip. */
export interface ControlPanelInjected {
  /** Client Session controller (projection store and foreign stats). */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Load the native model catalog. */
  readonly catalog: () => Promise<FusionModelCatalog>
  /** Show or hide the Sidekick pane. */
  readonly setSidekickVisible: (sidekickSessionId: string, visible: boolean) => boolean
  /** Native open-tab inventory, used to render the current hide/show action. */
  readonly openTabs: {
    getSnapshot(): readonly { readonly sessionId: string; readonly kind: string; readonly contentId: string }[]
    subscribe(listener: () => void): () => void
  }
}

/** Full props of the Lead control strip. */
export type ControlPanelProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'fusion'>
  & ControlPanelInjected

/** Read a numeric finish rate from a token-usage projection. */
function usageFigures(value: unknown): { readonly tokens: number; readonly cacheRate: string | null } | null {
  if (!isPlainRecord(value) || !('totals' in value)) return null
  const totals = value.totals
  if (!isPlainRecord(totals)) return null
  const read = (key: string): number => key in totals && typeof totals[key] === 'number' ? totals[key] : 0
  const input = read('uncachedInputTokens')
  const output = read('outputTokens')
  const cacheRead = read('cacheReadTokens')
  const cacheWrite = read('cacheWriteTokens')
  const total = input + output + cacheRead + cacheWrite
  return {
    tokens: total,
    cacheRate: input + cacheRead === 0 ? null : cacheRead + '/' + (input + cacheRead) + ' (' + String(Math.round((cacheRead / (input + cacheRead)) * 100)) + '%)',
  }
}

/** Read a Session's turn/decode figures. */
function statsFigures(value: unknown): { readonly turns: number; readonly rate: string | null } | null {
  if (typeof value !== 'object' || value === null || !('turns' in value) || typeof value.turns !== 'number') return null
  const decodeMs = 'decodeMs' in value && typeof value.decodeMs === 'number' ? value.decodeMs : 0
  const decodeTokens = 'decodeTokens' in value && typeof value.decodeTokens === 'number' ? value.decodeTokens : 0
  return { turns: value.turns, rate: decodeMs > 0 && decodeTokens > 0 ? String(Math.round(decodeTokens / (decodeMs / 1000))) + ' tok/s' : null }
}

/**
 * Render the durable Fusion control surface inside the Lead conversation.
 *
 * The strip is the Foundation's trusted user entry for approvals, recovery and
 * control: every action submits the same `/fusion` command a user could type,
 * and the displayed state comes from the validated projection. Closing or
 * hiding it changes no execution state.
 * @param props - composed slot props.
 * @returns the strip, or null for a non-Fusion Session.
 */
export function ControlPanel({
  sessionId, sessions, execute, catalog, setSidekickVisible, openTabs, useProjection, t,
}: ControlPanelProps) {
  const rawProjection = useProjection('fusion') as FusionProjectionView | undefined
  const view = useFusionLead(sessions, String(sessionId))
  const [feedback, setFeedback] = useState<string | null>(null)
  const [openMenu, setOpenMenu] = useState(false)
  const [catalogValue, setCatalogValue] = useState<FusionModelCatalog | null>(null)
  const [recoveryVersion, setRecoveryVersion] = useState('')
  const leadStats = statsFigures(useProjection('sessionStats'))
  const leadUsage = usageFigures(useProjection('tokenUsage'))
  const sidekickId = view?.sidekickSessionId ?? null
  const sideStats = statsFigures(useForeignProjection(sessions, sidekickId, 'sessionStats'))
  const sideUsage = usageFigures(useForeignProjection(sessions, sidekickId, 'tokenUsage'))
  const tabs = useSyncExternalStore(openTabs.subscribe, openTabs.getSnapshot, openTabs.getSnapshot)
  const menuItems = useMemo(() => {
    if (catalogValue === null) return []
    const role = (id: 'lead' | 'sidekick', label: string) => ({
      id: 'role:' + id,
      label,
      submenu: catalogValue.groups.flatMap(group => group.models.map(model => ({
        id: 'model:' + id + ':' + group.id + ':' + model.id,
        label: group.name + ' · ' + model.name,
        submenu: [
          { id: 'pick|' + id + '|' + encodeURIComponent(group.id) + '|' + encodeURIComponent(model.id) + '|', label: 'default' },
          ...(model.reasoning?.efforts ?? []).map(effort => ({
            id: 'pick|' + id + '|' + encodeURIComponent(group.id) + '|' + encodeURIComponent(model.id) + '|' + encodeURIComponent(effort.id),
            label: effort.name,
          })),
        ],
      }))),
    })
    return [role('lead', t('leadModel')), role('sidekick', t('sidekickModel'))]
  }, [catalogValue, t])

  if (view === null || !view.present) {
    return <span data-fusion-panel-missing="" data-fusion-raw-version={String(rawProjection?.stateVersion ?? 'none')}
      data-fusion-raw-lead={rawProjection?.leadSessionId ?? ''} style={{ display: 'none' }} />
  }
  if (view.phase === 'idle' && view.approvals.length === 0 && view.recovery === null
    && view.plan === null && view.sidekickSessionId === null) return null
  const recovery = view.recovery
  const open = sidekickId !== null && tabs.some(tab => tab.sessionId === String(sessionId) && tab.kind === FUSION_TAB_KIND
    && parseFusionSidekickAddress(tab.contentId)?.sidekickSessionId === sidekickId)
  const can = (action: string): boolean => (view.legalActions as readonly string[]).includes(action)
  const submit = (line: string): void => {
    void execute(line).then((result) => { setFeedback((result.ok ? '' : t('commandFailed') + ': ') + result.text) })
  }
  const openModelMenu = (): void => {
    setOpenMenu(value => !value)
    if (catalogValue === null) void catalog().then(setCatalogValue).catch(() => { setFeedback(t('commandFailed')) })
  }
  const selectMenu = (id: string): void => {
    if (!id.startsWith('pick|')) return
    const [, role, provider, model, effort] = id.split('|')
    if (role === undefined || provider === undefined || model === undefined) return
    const line = '/fusion route ' + role + ' ' + decodeURIComponent(provider) + ' ' + decodeURIComponent(model)
      + (effort === undefined || effort === '' ? '' : ' ' + decodeURIComponent(effort))
    setOpenMenu(false)
    submit(line)
  }

  const small = { fontSize: 12 } as const
  const row = { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }
  return (
    <div data-fusion-panel="" data-fusion-phase={view.phase} data-fusion-state-version={String(view.stateVersion)}
      data-fusion-lead={view.leadSessionId} data-fusion-sidekick={view.sidekickSessionId ?? ''}
      data-fusion-approvals={String(view.approvals.length)} style={{
      display: 'grid', gap: 6, padding: '8px 10px', marginBottom: 6,
      border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
      borderRadius: 12, background: 'var(--dsw-alias-bg-surface, transparent)', ...small,
    }}>
      <div style={{ ...row, color: 'var(--dsw-alias-text-secondary)' }}>
        <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{t('panelTitle')}</strong>
        <span data-fusion-field="phase">{t('phaseLabel')}: {view.phase}</span>
        <span data-fusion-field="convergence">{view.convergence}</span>
        <span data-fusion-field="epoch">{t('epochLabel')}: {view.epoch}</span>
        <span data-fusion-field="stateVersion">{t('stateVersionLabel')}: {view.stateVersion}</span>
        {view.stopRequested ? <span data-fusion-field="stop">stop</span> : null}
        {view.pauseRequested ? <span data-fusion-field="pause">pause</span> : null}
      </div>
      {view.approvals.map(approval => {
        const token = approval.observationToken
        const decidable = approval.decidable && token !== null
        const decide = (action: 'approve' | 'deny'): void => {
          if (token === null) return
          submit('/fusion ' + action + ' ' + approval.approvalId + ' ' + token)
        }
        return (
          <div key={approval.approvalId} data-fusion-approval={approval.approvalId}
            data-fusion-approval-token={token ?? ''} data-fusion-approval-decidable={String(decidable)} style={{
              display: 'grid', gap: 4, padding: 6,
              border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 8,
            }}>
            <span style={{ color: 'var(--dsw-alias-text-primary)' }}>
              {t('approvalTitle')}: {approval.title}
            </span>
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
      {recovery === null ? null : (
        <div data-fusion-recovery={recovery.caseId} style={{
          display: 'grid', gap: 4, padding: 6,
          border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 8,
        }}>
          <span style={{ color: 'var(--dsw-alias-text-primary)' }}>{t('recoveryTitle')}: {recovery.caseId}</span>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{recovery.summary}</span>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('stateVersionLabel')}: {view.stateVersion}</span>
          <div style={row}>
            <label style={row}>
              <span>{t('recoveryVersionLabel')}</span>
              <input data-fusion-recovery-version="" type="number" min={1} value={recoveryVersion}
                onChange={(event) => { setRecoveryVersion(event.currentTarget.value) }}
                style={{ width: 96, padding: '2px 6px', background: 'transparent', color: 'inherit', border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 6 }} />
            </label>
            <Button size="sm" variant="primary" data-fusion-action="recover"
              disabled={recoveryVersion.trim() === ''}
              onClick={() => { submit('/fusion recover ' + recovery.caseId + ' ' + recoveryVersion.trim()) }}>{t('confirmRecovery')}</Button>
          </div>
        </div>
      )}
      <div style={row}>
        {can('stop') ? <Button size="sm" variant="outline" data-fusion-action="stop" onClick={() => { submit('/fusion stop') }}>{t('stop')}</Button> : null}
        {can('pause') ? <Button size="sm" variant="outline" data-fusion-action="pause" onClick={() => { submit('/fusion pause') }}>{t('pause')}</Button> : null}
        {can('resume') ? <Button size="sm" variant="outline" data-fusion-action="resume" onClick={() => { submit('/fusion resume') }}>{t('resume')}</Button> : null}
        {sidekickId === null ? <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('noSidekick')}</span> : (
          <>
            <Button size="sm" variant="ghost" data-fusion-action={open ? 'hide-sidekick' : 'open-sidekick'}
              onClick={() => { setSidekickVisible(sidekickId, !open) }}>{open ? t('hideSidekick') : t('showSidekick')}</Button>
            <Menu
              open={openMenu}
              onClose={() => { setOpenMenu(false) }}
              items={menuItems}
              onSelect={selectMenu}
              anchor={<Button size="sm" variant="ghost" data-fusion-action="model" onClick={openModelMenu}>{t('model')}</Button>}
            />
          </>
        )}
      </div>
      {view.plan === null ? null : (
        <details data-fusion-plan="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
          <summary>{t('plan')} {view.plan.accepted}/{view.plan.total}</summary>
          <span>revision {view.plan.revision}</span>
        </details>
      )}
      <details data-fusion-handoffs="">
        <summary>{t('handoffs')} {view.handoffs.length}</summary>
        <ul style={{ margin: '2px 0 0 16px', padding: 0 }}>
          {view.handoffs.map(handoff => <li key={handoff.handoffId}>{handoff.kind} · {handoff.phase}</li>)}
        </ul>
      </details>
      <div data-fusion-stats="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
        {t('stats')}: {t('leadLabel')} {leadStats === null ? t('unknown') : leadStats.turns + ' turns' + (leadUsage === null ? '' : ' · ' + String(leadUsage.tokens) + ' tok')}
        {sidekickId === null ? '' : ' · ' + t('sidekickLabel') + ' ' + (sideStats === null ? t('unknown') : sideStats.turns + ' turns' + (sideUsage === null ? '' : ' · ' + String(sideUsage.tokens) + ' tok' + (sideUsage.cacheRate === null ? '' : ' · cache ' + sideUsage.cacheRate)))}
        {sideStats?.rate === null || sideStats?.rate === undefined ? '' : ' · ' + sideStats.rate}
      </div>
      {feedback === null || feedback === '' ? null : <div data-fusion-message="" style={{ color: 'var(--dsw-alias-text-secondary)' }}>{feedback}</div>}
    </div>
  )
}

/** One selectable preset the Hero chip shows. */
export interface HeroPresetOption {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly isDefault?: boolean
  readonly broken?: string
}

/** Business face of the Hero preset chip. */
export interface HeroPresetInjected {
  /** Read the Host roster. */
  readonly load: () => Promise<readonly HeroPresetOption[]>
  /** Apply one preset to a blank Session. */
  readonly apply: (sessionId: string, id: string) => Promise<{ readonly ok: boolean; readonly message?: string }>
}

/** Full props of the Hero preset chip. */
export type HeroPresetProps =
  PropsRuntime<'conversation.hero.agentPreset'>
  & PropsLocale<'fusion'>
  & HeroPresetInjected

/**
 * Render the Hero mode chip without the internal Sidekick preset.
 *
 * The native roster has no hidden marker in the pinned release, so this legal
 * slot entry renders the same roster minus the internal preset. Selection uses
 * the native `agentPresets.select` call on a blank Session; once the first turn
 * runs the chip is gone with the Hero, which is the native mode lock.
 * @param props - composed slot props.
 * @returns the chip, or null outside the main new-session view.
 */
export function HeroPreset({
  sessionId, load, apply, useSession, useSessions, useSessionRetainInfo, t,
}: HeroPresetProps) {
  const [options, setOptions] = useState<readonly HeroPresetOption[]>([])
  const [staged, setStaged] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const session = useSession(value => value)
  const projected = useSessions(state => sessionId === undefined
    ? undefined
    : state.byId[sessionId]?.projectionValues?.agentPreset)
  const main = useSessionRetainInfo(info => sessionId === undefined || (info?.retainedBy.mainView ?? 0) > 0)

  const rosterAttempts = useRef(0)
  const rosterRetry = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadRoster = (): void => {
    setError(null)
    void load().then((roster) => {
      rosterAttempts.current = 0
      setOptions(roster.filter(option => option.broken === undefined && option.id !== FUSION_SIDEKICK_MODE_ID))
    }).catch((reason: unknown) => {
      // An unavailable gateway before any Session exists is an empty roster,
      // not a plugin failure: the native roster has the same rule. The gateway
      // becomes available as the client connects, so retry a bounded number of
      // times instead of leaving the Hero permanently empty.
      const message = reason instanceof Error ? reason.message : String(reason)
      if (!message.includes('gateway/invocation-unavailable')) {
        setError(message)
        return
      }
      setOptions([])
      if (rosterAttempts.current >= 8 || rosterRetry.current !== null) return
      rosterAttempts.current += 1
      rosterRetry.current = setTimeout(() => {
        rosterRetry.current = null
        loadRoster()
      }, 700)
    })
  }

  useEffect(() => {
    rosterAttempts.current = 0
    loadRoster()
    return () => {
      if (rosterRetry.current !== null) clearTimeout(rosterRetry.current)
      rosterRetry.current = null
    }
    // The roster can become available when this Hero gains its blank Session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, sessionId, t])

  useEffect(() => {
    if (staged === null || sessionId === undefined || session?.blank !== true) return
    if (projected === staged) { setStaged(null); return }
    let live = true
    void apply(String(sessionId), staged).then((result) => {
      if (!live) return
      if (result.ok) setStaged(null)
      else setError(result.message ?? t('commandFailed'))
    })
    return () => { live = false }
  }, [apply, projected, session?.blank, sessionId, staged, t])

  if (!main) return null
  const fallback = options.find(option => option.isDefault)?.id ?? options[0]?.id ?? ''
  const current = staged ?? (typeof projected === 'string' ? projected : fallback)
  const currentOption = options.find(option => option.id === current)
  const label = currentOption?.name ?? current
  return (
    <>
      <Menu
      open={open && options.length > 0}
      onClose={() => { setOpen(false) }}
      items={options.map(option => ({
        id: option.id,
        label: (
          <span style={{ display: 'grid', gap: 1 }}>
            <span>{option.name ?? option.id}</span>
            <span style={{ fontSize: 11, color: 'var(--dsw-alias-text-secondary)' }}>{option.description ?? ''}</span>
          </span>
        ),
      }))}
      selectedId={current}
      onSelect={(id) => {
        setOpen(false)
        setError(null)
        setStaged(id)
      }}
      align="start"
      portal
      anchor={(
        <button type="button" data-fusion-hero-preset="" aria-haspopup="menu" aria-expanded={open}
          onClick={() => {
            setOpen(value => !value)
            if (options.length === 0) loadRoster()
          }}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', cursor: 'pointer',
            background: 'transparent', color: 'inherit', fontSize: 13,
            border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 999,
          }}>
          <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{t('modeLabel')}</span>
          <strong>{label}</strong>
          <span aria-hidden>⌄</span>
        </button>
      )}
      />
      {error === null ? null : <span data-fusion-hero-error="" style={{ marginLeft: 6, fontSize: 12, color: 'var(--dsw-alias-text-secondary)' }}>{error}</span>}
    </>
  )
}
