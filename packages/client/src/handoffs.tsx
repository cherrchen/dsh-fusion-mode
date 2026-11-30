/**
 * Independent Fusion handoff event cards.
 *
 * A card is a native Conversation node: a durable `plugin:fusion/handoff`
 * record is matched into one Definition keyed by the handoff identity, folded
 * into the Lead Session's chat flow, and rendered by a `conversation.chat.node`
 * entry. The seven contract handoff kinds each get a stable title, and the
 * delivery state is shown honestly: a prepared or failed handoff never reads as
 * delivered, and a Sidekick completion is never shown as an acceptance.
 *
 * The card is not a system message, never wakes a model and is rebuilt from the
 * Session log on refresh.
 *
 * @module @dsh-fusion-mode/client/handoffs
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FusionHandoffEvent } from '@dsh-fusion-mode/contracts'
import { FUSION_NS, type FusionStrings } from './locales.ts'

/** Chat node kind owned by this plugin. */
export const FUSION_HANDOFF_NODE_KIND = 'fusion-handoff'

/** Slot name the Chat flow dispatches one node kind through. */
const CHAT_NODE_SLOT = 'conversation.chat.node'

/** One card's folded state. */
interface HandoffCardState {
  readonly event: FusionHandoffEvent
}

/** Narrow one plugin record payload to the handoff contract. */
function parseHandoffEvent(value: unknown): FusionHandoffEvent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 1) return null
  if (typeof record.handoffId !== 'string' || record.handoffId.length === 0) return null
  if (typeof record.kind !== 'string' || typeof record.phase !== 'string') return null
  if (record.batchId !== null && typeof record.batchId !== 'string') return null
  if (record.userTaskId !== null && typeof record.userTaskId !== 'string') return null
  if (typeof record.summary !== 'string' || typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string') return null
  return value as FusionHandoffEvent
}

/** Read the card payload from a rendered node. */
function cardEventOf(node: unknown): FusionHandoffEvent | null {
  if (typeof node !== 'object' || node === null) return null
  const data = (node as { readonly data?: unknown }).data
  return parseHandoffEvent(data)
}

/** Localized title of one contract handoff kind. */
function handoffTitle(event: FusionHandoffEvent, t: PropsLocale<'fusion'>['t']): string {
  switch (event.kind) {
    case 'delegate': return t('handoffDelegate')
    case 'escalate': return t('handoffEscalate')
    case 'return_to_batch': return t('handoffReturn')
    case 'rework': return t('handoffRework')
    case 'complete': return t('handoffComplete')
    case 'interrupt': return t('handoffInterrupt')
    case 'forced': return t('handoffForced')
    default: return t('handoffOther')
  }
}

/** Localized delivery state of one handoff phase. */
function handoffPhaseLabel(event: FusionHandoffEvent, t: PropsLocale<'fusion'>['t']): string {
  switch (event.phase) {
    case 'prepared': return t('handoffPrepared')
    case 'committed': return t('handoffCommitted')
    case 'delivered': return t('handoffDelivered')
    case 'rejected': return t('handoffRejected')
    case 'cancelled': return t('handoffCancelled')
    case 'uncertain': return t('handoffUncertain')
    default: return event.phase
  }
}

/** Tag tone of one delivery phase: success only for a delivered handoff. */
function handoffTone(event: FusionHandoffEvent): 'success' | 'warning' | 'neutral' | 'danger' {
  if (event.phase === 'delivered') return 'success'
  if (event.phase === 'uncertain' || event.phase === 'prepared' || event.phase === 'committed') return 'warning'
  if (event.phase === 'rejected') return 'danger'
  return 'neutral'
}

/**
 * Render one independent handoff event card.
 * @param props - Chat node renderer props plus localized copy.
 * @returns the card, or null when the payload is unreadable.
 */
export function FusionHandoffCard(props: { readonly node?: unknown } & Partial<PropsLocale<'fusion'>>) {
  const event = cardEventOf(props.node)
  const t = props.t
  if (event === null || t === undefined) return null
  const title = handoffTitle(event, t)
  return (
    <div data-fusion-handoff-card="" data-fusion-handoff-id={event.handoffId}
      data-fusion-handoff-kind={event.kind} data-fusion-handoff-phase={event.phase}
      style={{
        display: 'grid', gap: 4, padding: '8px 10px', margin: '2px 0',
        border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
        borderRadius: 10, fontSize: 12,
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span aria-hidden style={{ color: 'var(--dsw-alias-text-secondary)' }}>⇄</span>
        <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>{title}</strong>
        <Tag tone={handoffTone(event)} data-fusion-handoff-state="">{handoffPhaseLabel(event, t)}</Tag>
      </div>
      {event.summary === '' ? null : (
        <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{event.summary}</span>
      )}
      {event.kind === 'complete' && event.phase === 'delivered' ? (
        <span data-fusion-handoff-acceptance="separate-decision" style={{ color: 'var(--dsw-alias-text-secondary)' }}>
          {t('handoffAwaitingAcceptance')}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Register the handoff Conversation Definition and its Chat renderer.
 * @param ctx - browser client context.
 * @returns a disposer that removes both contributions.
 */
export function installFusionHandoffs(ctx: ClientContext): () => void {
  const conversation = ctx.get('uiConversation') as unknown as {
    events: {
      register(definition: unknown): () => void
    }
  }
  const disposeNode = conversation.events.register({
    kind: FUSION_HANDOFF_NODE_KIND,
    target: 'chat',
    match: (event: { readonly type: string; readonly data: unknown }) => {
      if (event.type !== 'plugin:fusion/handoff') return null
      const parsed = parseHandoffEvent(event.data)
      return parsed === null ? null : { id: parsed.handoffId, role: 'start' }
    },
    start: (_context: unknown, match: { readonly event: { readonly data: unknown } }): HandoffCardState => {
      const parsed = parseHandoffEvent(match.event.data)
      if (parsed === null) throw new Error('a Fusion handoff record is not readable')
      return { event: parsed }
    },
    update: (_context: unknown, match: { readonly event: { readonly data: unknown } }): HandoffCardState => {
      const parsed = parseHandoffEvent(match.event.data)
      if (parsed === null) throw new Error('a Fusion handoff record is not readable')
      return { event: parsed }
    },
    buildViewNode: (context: {
      readonly key: string
      readonly state?: HandoffCardState
      readonly matches: readonly { readonly event: { readonly seq: number }; readonly location: unknown }[]
    }) => {
      const event = context.state?.event
      if (event === undefined) return null
      const match = context.matches.at(-1)
      return {
        key: context.key,
        kind: FUSION_HANDOFF_NODE_KIND,
        id: event.handoffId,
        target: 'chat',
        data: event,
        anchorSeq: match?.event.seq ?? 0,
        location: match?.location ?? { kind: 'session' },
        visibility: 'visible',
      }
    },
  })
  ctx.slots.inject(CHAT_NODE_SLOT as never, () => ctx.slots.register({
    name: CHAT_NODE_SLOT as never,
    key: FUSION_HANDOFF_NODE_KIND as never,
    locale: FUSION_NS,
  } as never, FusionHandoffCard as never))
  return disposeNode
}

/** Re-export the string keys the card mapping uses, for the traceability docs. */
export type HandoffStringKey = Extract<keyof FusionStrings, 'handoffDelegate' | 'handoffEscalate' | 'handoffReturn' | 'handoffRework' | 'handoffComplete' | 'handoffInterrupt' | 'handoffForced'>
