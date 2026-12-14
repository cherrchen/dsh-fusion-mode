// @vitest-environment jsdom

/**
 * M8-E handoff Conversation nodes (E-04).
 *
 * A handoff card is rebuilt from one log-only plugin record. These tests pin
 * the parser's rejection of every non-contract payload, the fold's monotonic
 * phase transitions, the definition the Chat flow registers, and the rendered
 * wording/tone of all seven kinds and six phases.
 *
 * @module tests/unit/m8e-client-handoffs
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FusionHandoffEvent } from '../../packages/contracts/src/index.ts'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { FusionHandoffCard, installFusionHandoffs } from '../../packages/client/src/handoffs.tsx'
import { en } from '../../packages/client/src/locales.ts'

const t = ((key: keyof typeof en) => en[key]) as never

/** One valid contract handoff payload. */
function handoffOf(overrides: Partial<FusionHandoffEvent> = {}): FusionHandoffEvent {
  return {
    schemaVersion: 1,
    handoffId: 'handoff-1',
    kind: 'delegate',
    phase: 'prepared',
    batchId: 'batch-1',
    userTaskId: 'task-1',
    summary: 'delegate the work',
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:01.000Z',
    ...overrides,
  }
}

/** One native log-only plugin record. */
function recordOf(data: unknown, overrides: { type?: string; ignorable?: true } = {}) {
  return { type: overrides.type ?? 'plugin:fusion/handoff', data, ignorable: overrides.ignorable ?? true }
}

/** The registered Conversation definition plus its disposers. */
function install() {
  const definitions: {
    kind: string
    target: string
    match: (event: unknown) => unknown
    start: (context: unknown, match: unknown) => unknown
    update: (context: unknown, match: unknown) => unknown
    buildViewNode: (context: unknown) => unknown
  }[] = []
  const registrations: { def: Record<string, unknown>; component: unknown }[] = []
  const disposers: string[] = []
  const ctx = {
    uiConversation: {
      events: {
        register: (definition: typeof definitions[number]) => {
          definitions.push(definition)
          return () => { disposers.push('node') }
        },
      },
    },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback() as () => void,
      register: (def: Record<string, unknown>, component: unknown) => {
        registrations.push({ def, component })
        return () => { disposers.push('renderer') }
      },
    },
  }
  const dispose = installFusionHandoffs(ctx as never)
  return { definition: definitions[0]!, registrations, disposers, dispose, ctx }
}

let container: HTMLDivElement
let root: Root

// React reads this test-only global, which lib.dom does not declare.
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('M8-E handoff registration and fold (E-04)', () => {
  it('registers one chat node Definition and one localized renderer, then disposes both', () => {
    const { definition, registrations, disposers, dispose } = install()
    expect(definition.kind).toBe('fusion-handoff')
    expect(definition.target).toBe('chat')
    expect(registrations).toHaveLength(1)
    expect(registrations[0]!.def).toEqual({ name: 'conversation.chat.node', key: 'fusion-handoff', locale: 'fusion' })
    expect(registrations[0]!.component).toBe(FusionHandoffCard)
    dispose()
    expect(disposers).toEqual(['renderer', 'node'])
  })

  it('matches only a log-only Fusion handoff record with a well-formed payload', () => {
    const { definition } = install()
    expect(definition.match(recordOf(handoffOf()))).toEqual({ id: 'handoff-1', role: 'start' })
    expect(definition.match(recordOf(handoffOf(), { type: 'plugin:fusion/other' }))).toBeNull()
    expect(definition.match({ type: 'plugin:fusion/handoff', data: handoffOf() })).toBeNull()
    expect(definition.match({ type: 'plugin:fusion/handoff', data: handoffOf(), ignorable: false })).toBeNull()
    const invalid: unknown[] = [
      null,
      'text',
      [],
      handoffOf({ schemaVersion: 2 as never }),
      handoffOf({ handoffId: '' }),
      handoffOf({ handoffId: 42 as never }),
      handoffOf({ kind: 'unknown' as never }),
      handoffOf({ phase: 'unknown' as never }),
      handoffOf({ batchId: 1 as never }),
      handoffOf({ userTaskId: 1 as never }),
      handoffOf({ summary: null as never }),
      handoffOf({ createdAt: null as never }),
      handoffOf({ updatedAt: null as never }),
    ]
    for (const value of invalid) expect(definition.match(recordOf(value))).toBeNull()
    // A historical record may carry null optional identities.
    expect(definition.match(recordOf(handoffOf({ batchId: null, userTaskId: null })))).toEqual({ id: 'handoff-1', role: 'start' })
  })

  it('starts from the record and folds only monotonic phase progressions', () => {
    const { definition } = install()
    const match = recordOf(handoffOf({ phase: 'prepared' }))
    const start = definition.start({}, { event: match }) as FusionHandoffEvent
    expect(start.phase).toBe('prepared')
    expect(definition.start({}, { event: recordOf('nonsense') })).toBeNull()

    const update = (state: unknown, next: unknown) => definition.update({ state }, { event: recordOf(next) })
    // An unreadable either side keeps the current state.
    expect(update('nonsense', handoffOf({ phase: 'committed' }))).toBe('nonsense')
    expect(update(handoffOf(), 'nonsense')).toEqual(handoffOf())
    // A different handoff identity never rewrites this node.
    expect(update(handoffOf(), handoffOf({ kind: 'escalate' }))).toEqual(handoffOf())
    expect(update(handoffOf(), handoffOf({ createdAt: '2027-01-01T00:00:00.000Z' }))).toEqual(handoffOf())
    expect(update(handoffOf(), handoffOf({ batchId: null }))).toEqual(handoffOf())
    expect(update(handoffOf(), handoffOf({ userTaskId: null }))).toEqual(handoffOf())
    // No phase moves backward, and a prepared retry changes nothing.
    expect(update(handoffOf({ phase: 'committed' }), handoffOf({ phase: 'committed' }))).toEqual(handoffOf({ phase: 'committed' }))
    expect(update(handoffOf({ phase: 'committed' }), handoffOf({ phase: 'prepared' }))).toEqual(handoffOf({ phase: 'committed' }))
    expect(update(handoffOf({ phase: 'delivered' }), handoffOf({ phase: 'committed' }))).toEqual(handoffOf({ phase: 'delivered' }))
    // The legal progressions.
    expect(update(handoffOf({ phase: 'prepared' }), handoffOf({ phase: 'committed' }))).toEqual(handoffOf({ phase: 'committed' }))
    expect(update(handoffOf({ phase: 'committed' }), handoffOf({ phase: 'delivered' }))).toEqual(handoffOf({ phase: 'delivered' }))
    expect(update(handoffOf({ phase: 'delivered' }), handoffOf({ phase: 'uncertain' }))).toEqual(handoffOf({ phase: 'uncertain' }))
    expect(update(handoffOf({ phase: 'prepared' }), handoffOf({ phase: 'delivered' }))).toEqual(handoffOf({ phase: 'delivered' }))
    expect(update(handoffOf({ phase: 'prepared' }), handoffOf({ phase: 'uncertain' }))).toEqual(handoffOf({ phase: 'uncertain' }))
    expect(update(handoffOf({ phase: 'prepared' }), handoffOf({ phase: 'rejected' }))).toEqual(handoffOf({ phase: 'rejected' }))
    // A delivered handoff cannot become rejected or cancelled.
    expect(update(handoffOf({ phase: 'delivered' }), handoffOf({ phase: 'rejected' }))).toEqual(handoffOf({ phase: 'delivered' }))
  })

  it('builds the final view node only from a readable state and a start occurrence', () => {
    const { definition } = install()
    const match = recordOf(handoffOf())
    const context = {
      key: 'key-1',
      start: { event: { seq: 7 }, location: { kind: 'chat', path: [] } },
      location: { kind: 'chat', path: [] },
      seq: 9,
    }
    expect(definition.buildViewNode({ ...context, state: handoffOf() })).toEqual({
      key: 'key-1',
      kind: 'fusion-handoff',
      id: 'handoff-1',
      target: 'chat',
      data: handoffOf(),
      anchorSeq: 7,
      location: { kind: 'chat', path: [] },
      visibility: 'visible',
    })
    expect(definition.buildViewNode({ ...context, state: 'nonsense' })).toBeNull()
    expect(definition.buildViewNode({ ...context, state: handoffOf(), start: undefined })).toBeNull()
    // A definition match is the only source of the start event.
    expect(definition.match(match)).toEqual({ id: 'handoff-1', role: 'start' })
  })
})

describe('M8-E handoff card rendering (E-04)', () => {
  const kindLabels: [FusionHandoffEvent['kind'], keyof typeof en][] = [
    ['delegate', 'handoffDelegate'],
    ['escalate', 'handoffEscalate'],
    ['return_to_batch', 'handoffReturn'],
    ['rework', 'handoffRework'],
    ['complete', 'handoffComplete'],
    ['interrupt', 'handoffInterrupt'],
    ['forced', 'handoffForced'],
  ]
  const phaseLabels: [FusionHandoffEvent['phase'], keyof typeof en, string][] = [
    ['prepared', 'handoffPrepared', 'warning'],
    ['committed', 'handoffCommitted', 'warning'],
    ['delivered', 'handoffDelivered', 'success'],
    ['rejected', 'handoffRejected', 'danger'],
    ['cancelled', 'handoffCancelled', 'neutral'],
    ['uncertain', 'handoffUncertain', 'warning'],
  ]

  it('renders every contract kind and phase with its own title, state and tone', () => {
    for (const [kind, key] of kindLabels) {
      for (const [phase, phaseKey, tone] of phaseLabels) {
        const node = { data: handoffOf({ kind, phase }) } as unknown as ChatNode<'fusion-handoff'>
        expect(renderStatic(node)).toContain(en[key])
        expect(renderStatic(node)).toContain(en[phaseKey])
        expect(renderStatic(node)).toContain('data-fusion-handoff-tone="' + tone + '"')
      }
    }
  })

  it('expands the summary and hides an empty one', async () => {
    const node = { data: handoffOf({ summary: 'a detailed summary' }) } as unknown as ChatNode<'fusion-handoff'>
    act(() => { root.render(createElement(FusionHandoffCard as never, { node, t })) })
    const card = container.querySelector('[data-fusion-handoff-card]')!
    expect(card.getAttribute('data-fusion-handoff-id')).toBe('handoff-1')
    expect(card.getAttribute('data-fusion-handoff-kind')).toBe('delegate')
    expect(card.getAttribute('data-fusion-handoff-phase')).toBe('prepared')
    expect(container.textContent).not.toContain('a detailed summary')
    const row = container.querySelector('[data-disclosure-row]') as HTMLElement
    expect(row.getAttribute('aria-expanded')).toBe('false')
    await act(async () => { row.click() })
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('a detailed summary')
    await act(async () => { row.click() })
    expect(row.getAttribute('aria-expanded')).toBe('false')

    act(() => {
      root.render(createElement(FusionHandoffCard as never, {
        node: { data: handoffOf({ summary: '' }) } as unknown as ChatNode<'fusion-handoff'>,
        t,
      }))
    })
    expect(container.querySelector('[data-disclosure-row]')!.getAttribute('aria-expanded')).toBeNull()
  })
})

/** Render one card to static markup. */
function renderStatic(node: ChatNode<'fusion-handoff'>): string {
  return renderToStaticMarkup(createElement(FusionHandoffCard as never, { node, t }))
}
