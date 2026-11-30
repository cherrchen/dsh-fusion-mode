/**
 * Independent Fusion handoff event card (M7-D seam probe).
 *
 * The card is a native Conversation node: a durable `plugin:fusion/handoff`
 * record is matched into one Definition keyed by the handoff identity, folded
 * into the Lead Session's chat flow, and rendered by a `conversation.chat.node`
 * entry. It is not a system message, it never wakes a model, and a refresh
 * rebuilds it from the Session log.
 *
 * @module @dsh-fusion-mode/client/handoffs
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { FusionHandoffEvent } from '@dsh-fusion-mode/contracts'
import { FUSION_NS } from './locales.ts'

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

/**
 * Render one independent handoff event card.
 * @param props - Chat node renderer props.
 * @returns the card, or null when the payload is unreadable.
 */
export function FusionHandoffCard(props: { readonly node?: unknown }) {
  const event = cardEventOf(props.node)
  if (event === null) return null
  return (
    <div data-fusion-handoff-card="" data-fusion-handoff-id={event.handoffId}
      data-fusion-handoff-kind={event.kind} data-fusion-handoff-phase={event.phase}
      style={{
        display: 'grid', gap: 3, padding: '8px 10px',
        border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))',
        borderRadius: 10, fontSize: 12,
      }}>
      <strong style={{ color: 'var(--dsw-alias-text-primary)' }}>
        Fusion handoff · {event.kind}
      </strong>
      <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{event.phase}</span>
      {event.summary === '' ? null : (
        <span style={{ color: 'var(--dsw-alias-text-secondary)' }}>{event.summary}</span>
      )}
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
