/**
 * Native-first containers of the Fusion client surface.
 *
 * The containers are deliberately small: the Sidekick conversation is the
 * native Conversation factory rendered inside the native right-column pane, the
 * Lead keeps its native composer, and the Hero chip renders the native preset
 * roster minus the internal execution preset. The Fusion-owned pieces are the
 * read-only composer takeover, the pane header and the resource ownership check;
 * none of them owns execution authority.
 *
 * @module @dsh-fusion-preset/client/components
 */

import { useEffect, useRef, useState } from 'react'
import type { ISessions, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  ComposerChainProps,
  ConversationViewsProps,
  WorkspaceSelectedHandler,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ResourceProvider } from '@deepseek-ai/dsh-client-resources/client'
import type {
  PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import {
  IconAgentPresetOutlineRegular, IconChevronDownOutlineRegular, Menu,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { FUSION_SIDEKICK_MODE_ID } from '@dsh-fusion-preset/contracts'
import { FUSION_TAB_KIND, parseFusionSidekickAddress } from './address.ts'
import { resolveFusionSidekickTarget } from './resource.ts'
import { FusionWorkbenchHeader, type FusionWorkbenchInjected } from './workbench.tsx'
import { SidekickFooter } from './sidekick-footer.tsx'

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
 * controller; the tab never owns model execution, a composer, or an Agent. The
 * projection is the ownership authority: an address alone opens nothing.
 * @param sessions - client Session controller.
 * @returns the resource provider.
 */
export function fusionChatResourceProvider(sessions: ISessions): ResourceProvider<'fusionchat'> {
  return {
    protocol: 'fusionchat',
    async *open(address, { signal }) {
      const parsed = parseFusionSidekickAddress(address)
      if (parsed === undefined) throw new Error('dsh-fusion-preset: invalid Sidekick resource address "' + address + '"')
      if (signal.aborted) return
      const target = resolveFusionSidekickTarget(sessions, parsed)
      const reference = sessions.retain(target, { source: 'fusionSidekick', facets: { conversation: true }, signal })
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
 * Render the read-only notice and selected-Session statistics footer that replace a Sidekick composer.
 * @param props - composed slot props.
 * @returns the bar.
 */
export function ReadOnlyComposer({ t, label, useProjection }: ReadOnlyComposerProps) {
  return (
    <div data-fusion-readonly="" role="status" style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
      margin: '0 24px 20px', minHeight: 54, padding: '10px 16px',
      border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 'var(--dsw-radius-lg)',
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-tertiary)',
      fontSize: 13, lineHeight: '20px',
    }}>
      <strong style={{ color: 'var(--dsw-alias-label-primary)', fontWeight: 510, flexShrink: 0 }}>{label}</strong>
      <span style={{ minWidth: 0 }}>{t('readOnlyHint')}</span>
      <SidekickFooter useProjection={useProjection} t={t} />
    </div>
  )
}

/** Props of one Fusion Sidekick tab body. */
export type FusionSidekickTabProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<'fusion.sidekick.conversation'>
  & PropsLocale<'fusion'>
  & { readonly workbench: FusionWorkbenchInjected }

/**
 * Render the right-Sidebar body of one Sidekick tab: the read-only header and
 * the native conversation of the retained Session.
 * @param props - composed slot props.
 * @returns the embedded conversation, or a placeholder while the resource opens.
 */
export function FusionSidekickTab({ useResource, useTabInfo, SessionProvider, renderSlot, workbench, t }: FusionSidekickTabProps) {
  const { tab } = useTabInfo()
  const resource = useResource<'fusionchat'>(tab.contentId)
  const parsed = parseFusionSidekickAddress(tab.contentId)
  return (
    <div data-fusion-sidekick-pane="" data-fusion-pane-address={tab.contentId}
      data-fusion-pane-lead={parsed?.leadSessionId ?? ''} data-fusion-pane-sidekick={parsed?.sidekickSessionId ?? ''}
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      {parsed === undefined || resource.value === undefined ? null : (
        <FusionWorkbenchHeader leadSessionId={parsed.leadSessionId} sidekickSessionId={parsed.sidekickSessionId}
          sessions={workbench.sessions} returnToCurrent={workbench.returnToCurrent} openHistory={workbench.openHistory} t={t} />
      )}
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
  & { readonly openWorkspace: WorkspaceSelectedHandler }

/**
 * Render the native Conversation content of the retained Sidekick Session.
 * @param props - composed slot props.
 * @returns the shared content factory occurrence.
 */
export function SidekickConversation({ renderFactorySlot, openWorkspace }: SidekickConversationProps) {
  return renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: openWorkspace }, {
    slots: { views: FixedChatConversationView },
  })
}

/**
 * Hero seat stylesheet: exact visual mapping of the shipped rc.5
 * `AgentPresetSeat` (MIT) — chip geometry, hover/expanded surface, label
 * ellipsis and the two-line menu rows use the pinned release's own tokens and
 * declarations. Inline styles cannot express the hover and `[aria-expanded]`
 * states, so they ride one scoped style element rather than a second look.
 */
const HERO_SEAT_STYLES = [
  '.fusion-hero-menu-anchor{min-width:54px;max-width:100%}',
  '.fusion-hero-seat{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:min(100%,240px);min-height:28px;padding:0 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer}',
  '.fusion-hero-seat[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover)}',
  '@media (hover:hover){.fusion-hero-seat:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover)}}',
  '.fusion-hero-seat:disabled{cursor:default;color:var(--dsw-alias-label-quaternary)}',
  '.fusion-hero-seat-icon{flex:none;color:var(--dsw-alias-label-primary)}',
  '.fusion-hero-seat-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.fusion-hero-seat-chevron{flex:none;color:var(--dsw-alias-label-caption)}',
  '.fusion-hero-item{display:flex;flex-direction:column;gap:2px;max-width:280px}',
  '.fusion-hero-item-name{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
  '.fusion-hero-item-desc{font-size:12px;line-height:16px;color:var(--dsw-alias-label-caption);white-space:normal}',
].join('')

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
  const ready = options.length > 0 && current !== ''
  return (
    <>
      <style>{HERO_SEAT_STYLES}</style>
      {ready ? (
        <Menu
          open={open && options.length > 0}
          onClose={() => { setOpen(false) }}
          items={options.map(option => ({
            id: option.id,
            label: (
              <span className="fusion-hero-item">
                <span className="fusion-hero-item-name">{option.name ?? option.id}</span>
                <span className="fusion-hero-item-desc">{option.description ?? t('heroNoDescription')}</span>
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
          className="fusion-hero-menu-anchor"
          anchor={(
            <button type="button" data-fusion-hero-preset="" className="fusion-hero-seat"
              aria-haspopup="menu" aria-expanded={open} title={t('heroSeatHint')}
              disabled={staged !== null}
              onClick={() => { setOpen(value => !value) }}>
              <IconAgentPresetOutlineRegular className="fusion-hero-seat-icon" />
              <span className="fusion-hero-seat-label">{label}</span>
              <IconChevronDownOutlineRegular className="fusion-hero-seat-chevron" />
            </button>
          )}
        />
      ) : null}
      {error === null ? null : <span data-fusion-hero-error="" style={{ marginLeft: 6, fontSize: 12, color: 'var(--dsw-alias-text-secondary)' }}>{error}</span>}
    </>
  )
}

/** Re-export the address helpers the pane and controller share. */
export { FUSION_TAB_KIND }
