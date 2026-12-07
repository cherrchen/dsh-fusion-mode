/**
 * M8-B3 typed handoff Conversation route.
 *
 * These oracles pin the native event-store boundary rather than DOM details:
 * only ignorable plugin records enter the typed Chat node, later records fold
 * without rewinding lifecycle or overwriting identity, the anchor remains the
 * first record, and teardown removes both native contributions.
 */

import { expect, it, vi } from 'vitest'
import type {
  ConversationMatch, ConversationNodeContext, ConversationNodeDefinitionInput,
  ConversationStartMatch,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionEventLike } from '@deepseek-ai/dsh-api-session-controller/client'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { FusionHandoffEvent } from '../../packages/contracts/src/index.ts'
import { FUSION_HANDOFF_NODE_KIND, installFusionHandoffs } from '../../packages/client/src/handoffs.tsx'

function handoff(overrides: Partial<FusionHandoffEvent> = {}): FusionHandoffEvent {
  return {
    schemaVersion: 1,
    handoffId: 'handoff-1',
    kind: 'delegate',
    phase: 'committed',
    batchId: 'batch-1',
    userTaskId: 'task-1',
    summary: 'delegate the first batch',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  }
}

function pluginRecord(event: unknown, seq: number, ignorable: true | undefined = true): SessionEventLike {
  return {
    type: 'plugin:fusion/handoff',
    seq: SessionSeq(seq),
    time: seq,
    data: event,
    ignorable,
  } as unknown as SessionEventLike
}

function userMessage(seq: number): SessionEventLike {
  return {
    type: 'user/message',
    seq: SessionSeq(seq),
    time: seq,
    data: { content: [{ type: 'text', text: 'not a handoff' }] },
    surfaceOp: 'append',
  } as unknown as SessionEventLike
}

function matchOf(event: SessionEventLike, role: 'start' | 'update' = 'start'): ConversationMatch {
  return { event, role, location: { kind: 'session' } }
}

function startMatchOf(event: SessionEventLike): ConversationStartMatch {
  return { event, role: 'start', location: { kind: 'session' } }
}

function contextOf(input: {
  readonly state?: unknown
  readonly start?: ConversationStartMatch
  readonly matches?: readonly ConversationMatch[]
}): ConversationNodeContext<unknown> {
  return {
    key: FUSION_HANDOFF_NODE_KIND + ':handoff-1',
    kind: FUSION_HANDOFF_NODE_KIND,
    id: 'handoff-1',
    matches: input.matches ?? [],
    start: input.start,
    state: input.state,
    current: new Map(),
  }
}

function installCapture() {
  const captured: {
    definition?: ConversationNodeDefinitionInput
    injectionName?: string
    injectionCallback?: () => unknown
    rendererDef?: Record<string, unknown>
    renderer?: unknown
    nodeDisposed: ReturnType<typeof vi.fn>
    injectDisposed: ReturnType<typeof vi.fn>
    registrationDisposed: ReturnType<typeof vi.fn>
  } = {
    nodeDisposed: vi.fn(),
    injectDisposed: vi.fn(),
    registrationDisposed: vi.fn(),
  }
  const uiConversation = {
    events: {
      register: (definition: ConversationNodeDefinitionInput) => {
        captured.definition = definition
        return captured.nodeDisposed
      },
    },
  }
  const ctx = {
    uiConversation,
    get: (name: string) => name === 'uiConversation' ? uiConversation : undefined,
    slots: {
      inject: (name: string, callback: () => unknown) => {
        captured.injectionName = name
        captured.injectionCallback = callback
        return captured.injectDisposed
      },
      register: (definition: Record<string, unknown>, renderer: unknown) => {
        captured.rendererDef = definition
        captured.renderer = renderer
        return captured.registrationDisposed
      },
    },
  }
  const dispose = installFusionHandoffs(ctx as never)
  return { captured, dispose }
}

function functionMatch(definition: ConversationNodeDefinitionInput) {
  if (typeof definition.match !== 'function') throw new Error('handoff Definition match is not a function')
  return definition.match
}

it('matches only valid ignorable Fusion handoff records', () => {
  const { captured } = installCapture()
  const definition = captured.definition!
  const match = functionMatch(definition)

  expect(match(pluginRecord(handoff(), 10))).toEqual({ id: 'handoff-1', role: 'start' })
  expect(match(pluginRecord({ ...handoff(), kind: 'unknown-kind' }, 11))).toBeNull()
  expect(match(pluginRecord({ ...handoff(), phase: 'unknown-phase' }, 12))).toBeNull()
  expect(match({ ...pluginRecord(handoff(), 13), ignorable: undefined })).toBeNull()
  expect(match(userMessage(14))).toBeNull()
})

it('folds lifecycle forward, preserves the first anchor, and retains delivered-to-uncertain evidence', () => {
  const { captured } = installCapture()
  const definition = captured.definition!
  const committed = handoff()
  const delivered = handoff({ phase: 'delivered', updatedAt: '2026-01-01T00:00:02.000Z' })
  const lateCommitted = handoff({ updatedAt: '2026-01-01T00:00:03.000Z' })
  const uncertain = handoff({ phase: 'uncertain', updatedAt: '2026-01-01T00:00:04.000Z' })
  const first = startMatchOf(pluginRecord(committed, 10))
  const deliveredMatch = matchOf(pluginRecord(delivered, 20))
  const lateCommittedMatch = matchOf(pluginRecord(lateCommitted, 30))
  const uncertainMatch = matchOf(pluginRecord(uncertain, 40))

  let state = definition.start(
    contextOf({ start: first, matches: [first] }), first, { previous: () => undefined },
  )
  expect(state).toEqual(committed)

  state = definition.update(
    { ...contextOf({ state, start: first, matches: [first, deliveredMatch] }), state },
    deliveredMatch,
  )
  expect(state).toEqual(delivered)

  const beforeLateCommitted = state
  state = definition.update(
    { ...contextOf({ state, start: first, matches: [first, deliveredMatch, lateCommittedMatch] }), state },
    lateCommittedMatch,
  )
  expect(state).toEqual(beforeLateCommitted)

  const node = definition.buildViewNode?.(contextOf({
    state, start: first, matches: [first, deliveredMatch, lateCommittedMatch],
  }))
  expect(node?.anchorSeq).toBe(10)
  expect(node?.data).toEqual(delivered)

  const uncertainState = definition.update(
    { ...contextOf({ state, start: first, matches: [first, deliveredMatch, uncertainMatch] }), state },
    uncertainMatch,
  )
  expect(uncertainState).toEqual(uncertain)

  for (const phase of ['uncertain', 'cancelled'] as const) {
    const terminal = handoff({ phase, updatedAt: '2026-01-01T00:01:00.000Z' })
    const terminalStart = startMatchOf(pluginRecord(terminal, 50))
    const terminalState = definition.start(
      contextOf({ start: terminalStart, matches: [terminalStart] }), terminalStart, { previous: () => undefined },
    )
    const conflictingDelivered = handoff({ phase: 'delivered', updatedAt: '2026-01-01T00:02:00.000Z' })
    const conflictingMatch = matchOf(pluginRecord(conflictingDelivered, 60))
    const folded = definition.update(
      { ...contextOf({ state: terminalState, start: terminalStart, matches: [terminalStart, conflictingMatch] }), state: terminalState },
      conflictingMatch,
    )
    expect(folded).toEqual(terminal)
    expect(folded).toMatchObject({ phase })
  }
})

it('omits a view node when the folded state is not a valid handoff', () => {
  const { captured } = installCapture()
  const definition = captured.definition!
  const first = startMatchOf(pluginRecord(handoff(), 10))

  expect(definition.buildViewNode?.(contextOf({ state: null, start: first }))).toBeNull()
})

it('omits a view node when its first matching record is unavailable', () => {
  const { captured } = installCapture()
  const definition = captured.definition!

  expect(definition.buildViewNode?.(contextOf({ state: handoff() }))).toBeNull()
})

it('does not overwrite a folded handoff when a colliding record changes identity facts', () => {
  const { captured } = installCapture()
  const definition = captured.definition!
  const original = handoff()
  const collision = handoff({ batchId: 'batch-other', phase: 'delivered' })
  const first = startMatchOf(pluginRecord(original, 10))
  const collisionMatch = matchOf(pluginRecord(collision, 20))
  const state = definition.start(
    contextOf({ start: first, matches: [first] }), first, { previous: () => undefined },
  )

  const folded = definition.update(
    { ...contextOf({ state, start: first, matches: [first, collisionMatch] }), state },
    collisionMatch,
  )
  expect(folded).toEqual(state)
  expect(folded).toMatchObject({ batchId: 'batch-1' })
})

it('registers the typed renderer behind the native keyed slot and disposes both contributions', () => {
  const { captured, dispose } = installCapture()
  expect(captured.definition?.kind).toBe(FUSION_HANDOFF_NODE_KIND)
  expect(captured.definition?.target).toBe('chat')
  expect(captured.injectionName).toBe('conversation.chat.node')

  captured.injectionCallback?.()
  expect(captured.rendererDef).toMatchObject({
    name: 'conversation.chat.node', key: FUSION_HANDOFF_NODE_KIND, locale: 'fusion',
  })
  expect(captured.renderer).toBeTypeOf('function')

  dispose()
  expect(captured.injectDisposed).toHaveBeenCalledOnce()
  expect(captured.nodeDisposed).toHaveBeenCalledOnce()
})
