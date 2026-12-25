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
 * @module @dsh-fusion-preset/client/handoffs
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinitionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { DisclosureRow, IconApiOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { useState } from 'react'
import type { FusionHandoffEvent } from '@dsh-fusion-preset/contracts'
import { FUSION_NS, type FusionStrings } from './locales.ts'

/** Chat node kind owned by this plugin. */
export const FUSION_HANDOFF_NODE_KIND = 'fusion-handoff'

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    /** Independent Fusion handoff occurrence payload. */
    'fusion-handoff': FusionHandoffEvent
  }
}

/** Slot name the Chat flow dispatches one node kind through. */
const CHAT_NODE_SLOT = 'conversation.chat.node'

/** Whether one value is a contract handoff kind. */
function isHandoffKind(value: unknown): value is FusionHandoffEvent['kind'] {
  return value === 'delegate' || value === 'escalate' || value === 'return_to_batch'
    || value === 'rework' || value === 'complete' || value === 'interrupt' || value === 'forced'
}

/** Whether one value is a contract handoff phase. */
function isHandoffPhase(value: unknown): value is FusionHandoffEvent['phase'] {
  return value === 'prepared' || value === 'committed' || value === 'delivered'
    || value === 'rejected' || value === 'cancelled' || value === 'uncertain'
}

/** Narrow one plugin record payload to the handoff contract. */
function parseHandoffEvent(value: unknown): FusionHandoffEvent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 1) return null
  if (typeof record.handoffId !== 'string' || record.handoffId.length === 0) return null
  if (!isHandoffKind(record.kind) || !isHandoffPhase(record.phase)) return null
  if (record.batchId !== null && typeof record.batchId !== 'string') return null
  if (record.userTaskId !== null && typeof record.userTaskId !== 'string') return null
  if (typeof record.summary !== 'string' || typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string') return null
  return {
    schemaVersion: 1,
    handoffId: record.handoffId,
    kind: record.kind,
    phase: record.phase,
    batchId: record.batchId,
    userTaskId: record.userTaskId,
    summary: record.summary,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/** Parse only the log-only ignorable plugin record owned by the Host projection. */
function handoffRecordOf(event: { readonly type: string; readonly data: unknown; readonly ignorable?: true }): FusionHandoffEvent | null {
  return event.type === 'plugin:fusion/handoff' && event.ignorable === true ? parseHandoffEvent(event.data) : null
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
 * @param root0 - typed Chat node plus localized copy.
 * @param root0.node - final Chat node carrying the folded handoff occurrence.
 * @param root0.t - localized copy.
 * @returns the native disclosure card.
 */
export function FusionHandoffCard({ node, t }: {
  readonly node: ChatNode<typeof FUSION_HANDOFF_NODE_KIND>
} & PropsLocale<'fusion'>) {
  const event = node.data
  const [open, setOpen] = useState(false)
  return (
    <div data-fusion-handoff-card="" data-fusion-handoff-id={event.handoffId}
      data-fusion-handoff-kind={event.kind} data-fusion-handoff-phase={event.phase}
      style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <DisclosureRow
        icon={<IconApiOutlineRegular size={14} aria-hidden="true" />}
        title={handoffTitle(event, t)}
        open={open}
        expandable={event.summary !== ''}
        expandOnRowClick
        keepContentWhenOpen
        onToggle={() => { setOpen(value => !value) }}
        collapsedContent={(
          <>
            <span data-fusion-handoff-separator="" aria-hidden="true" style={{
              flex: 'none', width: 2, height: 2, margin: '0 8px', borderRadius: 1,
              background: 'var(--dsw-alias-label-caption)',
            }} />
            <span data-fusion-handoff-state="" data-fusion-handoff-tone={handoffTone(event)} style={{
              flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontSize: 'var(--dsh-content-font-size-secondary, 13px)',
              lineHeight: 'calc(24px + var(--dsh-content-font-delta, 0px))',
            }}>
              {handoffPhaseLabel(event, t)}
            </span>
          </>
        )}
      >
        {event.summary === '' ? null : (
          <div style={{ padding: '2px 0 4px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{event.summary}</div>
        )}
      </DisclosureRow>
    </div>
  )
}

/**
 * Register the handoff Conversation Definition and its Chat renderer.
 * @param ctx - browser client context.
 * @returns a disposer that removes both contributions.
 */
export function installFusionHandoffs(ctx: ClientContext): () => void {
  const definition: ConversationNodeDefinitionInput = {
    kind: FUSION_HANDOFF_NODE_KIND,
    target: 'chat',
    match: (event) => {
      const parsed = handoffRecordOf(event)
      return parsed === null ? null : { id: parsed.handoffId, role: 'start' }
    },
    start: (_context, match) => handoffRecordOf(match.event),
    update: (context, match) => {
      const current = parseHandoffEvent(context.state)
      const next = handoffRecordOf(match.event)
      if (current === null || next === null || current.kind !== next.kind || current.createdAt !== next.createdAt
        || current.batchId !== next.batchId || current.userTaskId !== next.userTaskId) return context.state
      if (current.phase === next.phase || next.phase === 'prepared'
        || (next.phase === 'committed' && current.phase !== 'prepared')) return current
      if (current.phase !== 'prepared' && current.phase !== 'committed'
        && !(current.phase === 'delivered' && next.phase === 'uncertain')) return current
      return next
    },
    buildViewNode: (context) => {
      const event = parseHandoffEvent(context.state)
      const first = context.start
      if (event === null || first === undefined) return null
      return {
        key: context.key,
        kind: FUSION_HANDOFF_NODE_KIND,
        id: event.handoffId,
        target: 'chat',
        data: event,
        anchorSeq: first.event.seq,
        location: first.location,
        visibility: 'visible',
      } satisfies ChatNode<typeof FUSION_HANDOFF_NODE_KIND>
    },
  }
  const disposeNode = ctx.uiConversation.events.register(definition)
  const disposeRenderer = ctx.slots.inject(CHAT_NODE_SLOT, () => ctx.slots.register({
    name: CHAT_NODE_SLOT,
    key: FUSION_HANDOFF_NODE_KIND,
    locale: FUSION_NS,
  }, FusionHandoffCard))
  return () => {
    disposeRenderer()
    disposeNode()
  }
}

/** Re-export the string keys the card mapping uses, for the traceability docs. */
export type HandoffStringKey = Extract<keyof FusionStrings, 'handoffDelegate' | 'handoffEscalate' | 'handoffReturn' | 'handoffRework' | 'handoffComplete' | 'handoffInterrupt' | 'handoffForced'>
