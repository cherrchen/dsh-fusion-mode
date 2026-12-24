// @vitest-environment jsdom

/**
 * M8-B2 surface matrix over the real primitive components.
 *
 * These tests exercise the connected dock shells and the remaining edge paths
 * of the native approval, Recovery, Global Plan, statistics-pill and status
 * surfaces. The assertions stay at behavior boundaries: hidden versus visible
 * composition, exact trusted commands, frozen observations, metric absence and
 * real dismiss interactions.
 */

import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApprovalCardInput } from '@deepseek-ai/dsh-client-ui-approval'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ApprovalView, FusionHandoffEvent, FusionProjectionView, FusionRecoveryView, FusionSidekickEntry } from '../../packages/contracts/src/index.ts'
import { fusionSidekickAddress, FUSION_TAB_KIND } from '../../packages/client/src/address.ts'
import { en } from '../../packages/client/src/locales.ts'
import type { FusionRoleFigures, FusionStatsSnapshot } from '../../packages/client/src/stats.ts'

const h = vi.hoisted(() => ({
  view: null as FusionProjectionView | null,
  readiness: { canWrite: true, phase: 'ready' },
  stats: null as FusionStatsSnapshot | null,
}))

vi.mock('../../packages/client/src/projection.ts', () => ({
  useFusionLead: () => h.view,
}))
vi.mock('../../packages/client/src/connection.ts', () => ({
  useFusionReadiness: () => h.readiness,
}))
vi.mock('../../packages/client/src/stats.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../packages/client/src/stats.ts')>()
  return { ...actual, useFusionStats: () => h.stats }
})
vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>()
  const disclosure = await import('../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/DisclosureRow.tsx')
  const icons = await import('../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx')
  return { ...actual, DisclosureRow: disclosure.DisclosureRow, IconApiOutlineRegular: icons.IconApiOutlineRegular, IconGaugeOutlineRegular: icons.IconGaugeOutlineRegular, IconDatabaseOutlineRegular: icons.IconDatabaseOutlineRegular, IconStopFillRegular: icons.IconStopFillRegular, IconUsersOutlineRegular: icons.IconUsersOutlineRegular }
})

import { FusionApprovalsDock, FusionApprovalsView } from '../../packages/client/src/approval.tsx'
import { FusionGlobalPlanDock, FusionGlobalPlanPanel } from '../../packages/client/src/plan.tsx'
import { FusionRecoveryCard, FusionRecoveryDock } from '../../packages/client/src/recovery-card.tsx'
import { recoveryObservationStore } from '../../packages/client/src/recovery.ts'
import { FusionStatsPill, FusionStatsPillView } from '../../packages/client/src/stats-pill.tsx'
import { FusionStatusStrip, FusionStatusView, type FusionStatusInjected } from '../../packages/client/src/control.tsx'
import { FUSION_HANDOFF_NODE_KIND, FusionHandoffCard } from '../../packages/client/src/handoffs.tsx'
import { FusionWorkbenchHeader } from '../../packages/client/src/workbench.tsx'
import { FusionSidekickTab, ReadOnlyComposer } from '../../packages/client/src/components.tsx'

const t = (name: keyof typeof en) => en[name]

function approval(overrides: Partial<ApprovalView> = {}): ApprovalView {
  return {
    approvalId: 'approval-1', nativeRequestId: 'native-1', activationId: 'activation-1',
    toolName: 'write_file', role: 'sidekick', sessionId: 'sidekick-1', batchId: 'batch-1', epoch: 1,
    title: 'Sidekick requests write_file',
    operationSummary: 'Tool: write_file\nArguments: {"path":"output.txt"}',
    summary: 'the model needs to write the file', observationToken: 'token-1', decidable: true,
    operationComplete: true, state: 'pending', createdAt: new Date(0).toISOString(), ...overrides,
  } as ApprovalView
}

function recoveryOf(caseId = 'case-1'): FusionRecoveryView {
  return {
    caseId, stateVersion: 8, phase: 'awaiting-user', convergence: 'uncertain', reasonCode: 'host-restart',
    summary: 'A write may be incomplete', state: 'pending-user', createdAt: new Date(0).toISOString(),
  } as FusionRecoveryView
}

function baseView(overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2, present: true, leadSessionId: 'lead-1', projectionRevision: 1, stateVersion: 8,
    phase: 'waiting-approval', convergence: 'settled', stopRequested: false, pauseRequested: false, epoch: 1,
    userTaskId: 'task-user', batchId: 'batch-1', sidekickSessionId: 'sidekick-1', activationId: 'activation-1',
    sidekickHistory: [], leadActivity: 'idle', sidekickActivity: 'waiting-approval', approvals: [approval()],
    recovery: null, plan: null, handoffs: [], legalActions: ['approve', 'deny', 'recover', 'stop'],
    routing: { lead: null, sidekick: null }, updatedAt: new Date(0).toISOString(), ...overrides,
  } as FusionProjectionView
}

function figures(overrides: Partial<FusionRoleFigures> = {}): FusionRoleFigures {
  return {
    turns: undefined, steps: undefined, inputTokens: undefined, outputTokens: undefined,
    cacheReadTokens: undefined, cacheWriteTokens: undefined, decodeTokens: undefined, decodeMs: undefined,
    model: null, hasData: false, ...overrides,
  }
}

function statsSnapshot(overrides: Partial<FusionStatsSnapshot> = {}): FusionStatsSnapshot {
  const empty = figures()
  return {
    leadSessionId: 'lead-1', lead: empty, sidekick: empty, overall: empty, sidekickSessions: 0,
    models: [], sidekickModels: [], cacheHitRatio: null, generationRate: null, coverage: 'unavailable', partial: false,
    performanceCoverage: {
      lead: { llmMs: false, toolMs: false, ttft: false },
      sidekick: { llmMs: false, toolMs: false, ttft: false },
    },
    roleCoverage: {
      lead: { tokens: false, decode: false },
      sidekick: { tokens: false, decode: false },
    },
    missing: { sessions: 0, metrics: [] }, ...overrides,
  }
}

function handoffEvent(kind: FusionHandoffEvent['kind'], overrides: Partial<FusionHandoffEvent> = {}): FusionHandoffEvent {
  return {
    schemaVersion: 1,
    handoffId: `handoff-${kind}`,
    kind,
    phase: 'delivered',
    batchId: 'batch-1',
    userTaskId: 'task-user',
    summary: `${kind} summary`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  }
}

function handoffNode(event: FusionHandoffEvent): ChatNode<typeof FUSION_HANDOFF_NODE_KIND> {
  return {
    key: `${FUSION_HANDOFF_NODE_KIND}:${event.handoffId}`,
    kind: FUSION_HANDOFF_NODE_KIND,
    id: event.handoffId,
    target: 'chat',
    data: event,
    anchorSeq: 1,
    location: { kind: 'session' },
    visibility: 'visible',
  }
}

function sidekickEntry(sessionId: string, batchId: string | null): FusionSidekickEntry {
  return {
    sessionId,
    batchId,
    state: 'ended',
    boundAt: '2026-01-01T00:00:00.000Z',
    endedAt: '2026-01-01T00:01:00.000Z',
  }
}

function unusedSessions(): ISessions {
  return new Proxy({}, {
    get: () => { throw new Error('the mocked projection hook must not read Sessions') },
  }) as ISessions
}

function menuItemFor(sessionId: string): HTMLButtonElement {
  const suffix = sessionId.slice(-8)
  const item = [...document.body.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
    .find(button => button.textContent?.includes(suffix) === true)
  expect(item, `menu item for ${sessionId}`).toBeDefined()
  return item!
}

interface OpenTab {
  readonly sessionId: string
  readonly kind: string
  readonly contentId: string
}

function openTabs(tabs: readonly OpenTab[]) {
  return {
    getSnapshot: () => tabs,
    subscribe: () => () => undefined,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  h.view = null
  h.readiness = { canWrite: true, phase: 'ready' }
  h.stats = null
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  for (const node of [...document.body.querySelectorAll('[data-fusion-stats-dialog]')]) node.remove()
  recoveryObservationStore.dispose()
  vi.unstubAllGlobals()
})

async function render(node: ReactNode): Promise<void> {
  await act(async () => { root.render(node) })
}

function dockProps(): Record<string, unknown> {
  return {
    sessionId: 'lead-1', sessions: {}, execute: vi.fn().mockResolvedValue({ ok: true, text: '' }), readiness: {},
    renderFactorySlot: () => null, t, useProjection: () => h.view,
    setSidekickVisible: () => true, openHistory: () => true, openTabs: openTabs([]),
  }
}

it.each(['delegate', 'escalate', 'return_to_batch', 'rework', 'complete', 'interrupt', 'forced'] as const)('presents %s as a durable disclosure, not acceptance', async (kind) => {
  const event = handoffEvent(kind)
  await render(createElement(FusionHandoffCard, { node: handoffNode(event), t }))
  const card = container.querySelector('[data-fusion-handoff-card]')!
  expect(card.getAttribute('data-fusion-handoff-id')).toBe(event.handoffId)
  expect(card.getAttribute('data-fusion-handoff-kind')).toBe(kind)
  expect(card.getAttribute('data-fusion-handoff-phase')).toBe('delivered')
  expect(card.textContent).toContain(en.handoffDelivered)
  expect(card.querySelector('[data-fusion-handoff-acceptance]')).toBeNull()
  const state = card.querySelector('[data-fusion-handoff-state]')
  expect(state?.textContent).toBe(en.handoffDelivered)
  expect(state?.getAttribute('data-fusion-handoff-tone')).toBe('success')
  expect(card.textContent).not.toContain('acceptance')
  expect(card.textContent).not.toContain(event.summary)

  const toggle = card.querySelector<HTMLElement>('[data-disclosure-row]')!
  expect(toggle.getAttribute('role')).toBe('button')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  await act(async () => { toggle.click() })
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(card.textContent).toContain(event.summary)
  await act(async () => { toggle.click() })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(card.textContent).not.toContain(event.summary)
})

it('keeps an empty summary closed and a prepared completion free of acceptance', async () => {
  const empty = handoffEvent('escalate', { handoffId: 'handoff-empty-summary', summary: '' })
  await render(createElement(FusionHandoffCard, { node: handoffNode(empty), t }))
  const card = container.querySelector('[data-fusion-handoff-card]')!
  const toggle = card.querySelector<HTMLElement>('[data-disclosure-row]')!
  expect(toggle.getAttribute('data-expandable')).toBeNull()
  expect(toggle.getAttribute('role')).toBeNull()
  expect(toggle.getAttribute('aria-expanded')).toBeNull()
  await act(async () => { toggle.click() })
  expect(toggle.getAttribute('aria-expanded')).toBeNull()

  const preparedCompletion = handoffEvent('complete', { handoffId: 'handoff-prepared-completion', phase: 'prepared' })
  await render(createElement(FusionHandoffCard, { node: handoffNode(preparedCompletion), t }))
  const preparedCard = container.querySelector('[data-fusion-handoff-card]')!
  expect(preparedCard.getAttribute('data-fusion-handoff-phase')).toBe('prepared')
  expect(preparedCard.textContent).toContain(en.handoffPrepared)
  expect(preparedCard.querySelector('[data-fusion-handoff-state]')?.getAttribute('data-fusion-handoff-tone')).toBe('warning')
  expect(preparedCard.querySelector('[data-fusion-handoff-acceptance]')).toBeNull()
})

it('uses the Lead role, a batchless source and an empty model reason in the native-card input', async () => {
  const inputs: ApprovalCardInput[] = []
  const row = approval({ role: 'lead', batchId: null, summary: '' })
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  await render(createElement(FusionApprovalsView, {
    view: baseView({ approvals: [row] }), execute, t, offline: false,
    renderFactorySlot: ((name: string, input: ApprovalCardInput) => {
      inputs.push(input)
      return createElement('div', { 'data-native-approval-factory': name })
    }) as never,
  }))
  expect(inputs).toHaveLength(1)
  expect(inputs[0]!.subject?.name).toBe(en.leadLabel)
  expect(inputs[0]!.warning?.detail).toContain(en.leadLabel)
  expect(inputs[0]!.warning?.detail).not.toContain(en.batchLabel)
  expect(inputs[0]!.warning?.detail).not.toContain(en.reasonLabel)
  expect(inputs[0]!.warning?.detail.split('\n\n')).toHaveLength(2)
})

it('shows missing operation facts in the deny-only fallback and surfaces a Host refusal', async () => {
  const row = approval({ operationSummary: '', summary: '', operationComplete: false })
  const execute = vi.fn().mockResolvedValue({ ok: false, text: 'host refused the decision' })
  await render(createElement(FusionApprovalsView, {
    view: baseView({ approvals: [row] }), execute, t, offline: false, renderFactorySlot: (() => null) as never,
  }))
  const card = container.querySelector('[data-fusion-approval="approval-1"]')!
  expect(card.textContent).toContain(en.operationUnavailable)
  expect(card.querySelector('[data-fusion-approval-reason]')).toBeNull()
  expect(card.querySelector('[data-fusion-action="approve"]')).toBeNull()
  await act(async () => { card.querySelector<HTMLButtonElement>('[data-fusion-action="deny"]')!.click() })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion deny approval-1 token-1')
  expect(container.querySelector('[data-fusion-message]')?.textContent).toBe('host refused the decision')
})

it('renders the Recovery hidden marker without a case and never submits a stale programmatic click', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: baseView({ recovery: null }), execute, t, offline: false }))
  expect(container.querySelector('[data-fusion-recovery-missing]')).not.toBeNull()

  await render(createElement(FusionRecoveryCard, { view: baseView({ recovery: recoveryOf('case-stale') }), execute, t, offline: false }))
  await render(createElement(FusionRecoveryCard, { view: baseView({ stateVersion: 9, recovery: recoveryOf('case-stale') }), execute, t, offline: false }))
  const confirm = container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!
  expect(confirm.disabled).toBe(true)
  await act(async () => {
    confirm.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  expect(execute).not.toHaveBeenCalled()
})

it('shows a Recovery Host refusal as feedback without clearing the case', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: false, text: 'recovery refused' })
  await render(createElement(FusionRecoveryCard, {
    view: baseView({ leadSessionId: 'lead-refusal', recovery: recoveryOf('case-refusal') }), execute, t, offline: false,
  }))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.click())
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion recover case-refusal 8')
  expect(container.querySelector('[data-fusion-message]')?.textContent).toBe('recovery refused')
  expect(container.querySelector('[data-fusion-recovery="case-refusal"]')).not.toBeNull()
})

it('renders unavailable and zero-valued statistics without inventing counters', async () => {
  const stats = statsSnapshot()
  await render(createElement(FusionStatsPillView, { stats, t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  expect(pill.getAttribute('data-fusion-stats-turns')).toBe('')
  expect(pill.getAttribute('data-fusion-stats-tokens')).toBe('')
  expect(pill.getAttribute('data-fusion-stats-cache')).toBe('')
  expect(pill.getAttribute('data-fusion-stats-rate')).toBe('')
  expect(pill.textContent).toBe('Fusion - 0 Sidekicks')
  await act(async () => pill.click())
  const dialog = document.body.querySelector('[data-fusion-stats-dialog]')!
  expect(dialog.textContent).toContain(en.unavailable)
  expect(dialog.querySelector('[data-fusion-stats-role="' + en.leadLabel + '"]')?.textContent).toContain(en.leadLabel)
  expect(dialog.querySelector('[data-fusion-stats-role="' + en.sidekickLabel + '"]')?.textContent).toContain(en.sidekickLabel)
  expect(dialog.querySelector('[data-fusion-stats-role="' + en.leadLabel + '"]')?.textContent).not.toContain('0 tokens')

  const inputOnly = figures({ inputTokens: 10, hasData: true })
  await render(createElement(FusionStatsPillView, {
    stats: statsSnapshot({ overall: inputOnly, coverage: 'partial', partial: true, missing: { sessions: 1, metrics: ['outputTokens'] } }), t,
  }))
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.getAttribute('data-fusion-stats-tokens')).toBe('')
  const outputOnly = figures({ outputTokens: 5, hasData: true })
  await render(createElement(FusionStatsPillView, {
    stats: statsSnapshot({ overall: outputOnly, coverage: 'partial', partial: true, missing: { sessions: 1, metrics: ['inputTokens'] } }), t,
  }))
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.getAttribute('data-fusion-stats-tokens')).toBe('')

  await render(createElement(FusionStatsPillView, {
    stats: statsSnapshot({ overall: outputOnly, coverage: 'partial', partial: true, missing: { sessions: 2, metrics: [] } }), t,
  }))
  expect(document.body.querySelector('[data-fusion-stats-dialog]')!.textContent).toContain('2 sessions')
  expect(document.body.querySelector('[data-fusion-stats-dialog]')!.textContent).not.toContain('2 sessions ·')
})

it('closes the statistics details for Escape and outside pointerdown but not inside interaction', async () => {
  const complete = figures({
    turns: 1, steps: 2, inputTokens: 10, outputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1,
    decodeTokens: 20, decodeMs: 1000, model: 'mock/model', hasData: true,
  })
  const stats = statsSnapshot({
    lead: complete, sidekick: complete, overall: complete, sidekickSessions: 1, models: ['mock/model'], sidekickModels: ['mock/model'],
    cacheHitRatio: 0.4, generationRate: 20, coverage: 'partial', partial: true,
    roleCoverage: {
      lead: { tokens: true, decode: true },
      sidekick: { tokens: true, decode: true },
    },
    missing: { sessions: 1, metrics: ['turns'] },
  })
  await render(createElement(FusionStatsPillView, { stats, t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  expect(pill.textContent).toBe('Fusion - 1 Sidekicks')
  expect(pill.textContent).not.toContain(en.cacheHit)
  expect(pill.textContent).not.toContain(en.tokens)
  expect(pill.textContent).not.toContain('20 ' + en.rate)
  await act(async () => pill.click())
  const opened = document.body.querySelector('[data-fusion-stats-dialog]')!
  expect(opened).not.toBeNull()
  expect(opened.getAttribute('data-fusion-stats-scope')).toBe('fusion')
  expect(opened.textContent).not.toContain('40%')
  expect(opened.querySelector('[data-fusion-stats-role="' + en.leadLabel + '"]')?.textContent).toContain('mock/model')
  expect(opened.querySelector('[data-fusion-stats-role="' + en.sidekickLabel + '"]')?.textContent).toContain('mock/model')
  await act(async () => { opened.querySelector<HTMLButtonElement>('[data-fusion-stats-open="lead"]')!.click() })
  expect(opened.getAttribute('data-fusion-stats-scope')).toBe('lead')
  expect(opened.textContent).toContain('27%')
  expect(opened.textContent).toContain('20 ' + en.rate)
  expect(opened.textContent).toContain(en.statsActivityPerformance)
  expect(opened.textContent).toContain(en.statsTokenUsage)
  await act(async () => { opened.querySelector<HTMLButtonElement>('[data-fusion-stats-open="fusion"]')!.click() })
  await act(async () => { opened.querySelector<HTMLButtonElement>('[data-fusion-stats-open="sidekick"]')!.click() })
  expect(opened.getAttribute('data-fusion-stats-scope')).toBe('sidekick')
  expect(opened.textContent).toContain(en.statsActivityPerformance)
  expect(opened.textContent).toContain(en.statsTokenUsage)
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }))
  })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).not.toBeNull()
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()

  await act(async () => pill.click())
  const dialog = document.body.querySelector('[data-fusion-stats-dialog]')!
  await act(async () => {
    pill.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).not.toBeNull()
  await act(async () => {
    dialog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).not.toBeNull()
  await act(async () => {
    document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()
})

it('hides every connected dock for an absent or non-Fusion projection', async () => {
  for (const view of [null, baseView({ present: false })]) {
    h.view = view
    await render(createElement('div', null,
      createElement(FusionApprovalsDock, dockProps() as never),
      createElement(FusionGlobalPlanDock, dockProps() as never),
      createElement(FusionRecoveryDock, dockProps() as never),
      createElement(FusionStatsPill, dockProps() as never),
      createElement(FusionStatusStrip, dockProps() as never),
    ))
    expect(container.querySelector('[data-fusion-approvals-missing]')).not.toBeNull()
    expect(container.querySelector('[data-fusion-global-plan-missing]')).not.toBeNull()
    expect(container.querySelector('[data-fusion-recovery-missing]')).not.toBeNull()
    expect(container.querySelector('[data-fusion-stats-unavailable]')).not.toBeNull()
    expect(container.querySelector('[data-fusion-panel-missing]')).not.toBeNull()
    await act(async () => root.unmount())
    container.innerHTML = ''
    root = createRoot(container)
  }
})

it('renders the connected status factory fail-closed when readiness cannot write', async () => {
  expect.hasAssertions()
  // WO-13/F7: the factory path previously only rendered with a writable
  // readiness snapshot. A connected transport whose projection is not yet
  // synchronized must never expose a write control.
  h.readiness = { canWrite: false, phase: 'synchronizing' }
  h.view = baseView({
    approvals: [], recovery: null, plan: null, phase: 'lead-active',
    sidekickSessionId: null, sidekickActivity: 'idle', legalActions: ['status', 'stop'],
  })
  const props = dockProps()
  await render(createElement(FusionStatusStrip, props as never))
  const panel = container.querySelector('[data-fusion-panel]')!
  expect(panel.getAttribute('data-fusion-offline')).toBe('true')
  const notice = container.querySelector('[data-fusion-offline-notice]')!
  expect(notice.getAttribute('data-fusion-readiness')).toBe('synchronizing')
  expect(notice.textContent).toBe(en.syncingNotice)
  expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
  // No enabled control at all: the strip offers no write while unsynchronized.
  expect([...container.querySelectorAll('button')].filter(button => !button.disabled)).toHaveLength(0)
  expect(props.execute).not.toHaveBeenCalled()
})

it('hides the connected Global Plan for an absent or empty effective plan', async () => {
  for (const plan of [null, { planId: 'plan-empty', revision: 1, accepted: 0, total: 0, tasks: [] }]) {
    h.view = baseView({ plan: plan as never })
    await render(createElement(FusionGlobalPlanDock, dockProps() as never))
    expect(container.querySelector('[data-fusion-global-plan-missing]')).not.toBeNull()
    expect(container.querySelector('[data-fusion-global-plan]')).toBeNull()
    await act(async () => root.unmount())
    container.innerHTML = ''
    root = createRoot(container)
  }
})

it('mounts every connected dock for a present Fusion projection and clears a vanished Recovery case', async () => {
  const plan = {
    planId: 'plan-1', revision: 1, accepted: 0, total: 1,
    tasks: [{ taskId: 'T1', title: 'verify', status: 'pending' }],
  }
  h.stats = statsSnapshot()
  h.view = baseView({ approvals: [], plan: plan as never, recovery: recoveryOf('case-dock') })
  await render(createElement('div', null,
    createElement(FusionApprovalsDock, dockProps() as never),
    createElement(FusionGlobalPlanDock, dockProps() as never),
    createElement(FusionRecoveryDock, dockProps() as never),
    createElement(FusionStatsPill, dockProps() as never),
    createElement(FusionStatusStrip, dockProps() as never),
  ))
  expect(container.querySelector('[data-fusion-global-plan]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-recovery="case-dock"]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-stats-pill]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-panel]')).not.toBeNull()
  expect(recoveryObservationStore.getSnapshot('lead-1')?.caseId).toBe('case-dock')

  h.view = baseView({ approvals: [], plan: plan as never, recovery: null })
  await render(createElement('div', null,
    createElement(FusionRecoveryDock, dockProps() as never),
  ))
  expect(recoveryObservationStore.getSnapshot('lead-1')).toBeNull()
})

it('shows the current Sidekick state, opens real history read-only, and returns to current', async () => {
  const openHistory = vi.fn(() => true)
  const returnToCurrent = vi.fn(() => true)
  h.view = baseView({
    phase: 'sidekick-active',
    approvals: [],
    sidekickSessionId: 'sidekick-1',
    sidekickActivity: 'running',
    sidekickHistory: [
      sidekickEntry('sidekick-1', 'batch-current'),
      sidekickEntry('sidekick-2', null),
      sidekickEntry('sidekick-3', 'batch-1'),
    ],
  })
  const sessions = unusedSessions()
  await render(createElement(FusionWorkbenchHeader, {
    leadSessionId: 'lead-1', sidekickSessionId: 'sidekick-1', sessions, returnToCurrent, openHistory, t,
  }))
  const header = container.querySelector('[data-fusion-workbench-header]')!
  expect(header.getAttribute('data-fusion-viewing-history')).toBe('false')
  expect(header.textContent).toContain(en.statusSidekickActive)
  expect(header.textContent).not.toContain(en.historyReadOnly)
  expect(container.querySelector('[data-fusion-action="return-current"]')).toBeNull()

  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-fusion-action="sidekick-history"]')!.click()
  })
  expect(document.body.textContent).toContain(en.batchLabel + ' batch-1')
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(document.body.querySelector('button[role="menuitem"]')).toBeNull()
  expect(openHistory).not.toHaveBeenCalled()
  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-fusion-action="sidekick-history"]')!.click()
  })
  await act(async () => { menuItemFor('sidekick-2').click() })
  expect(openHistory).toHaveBeenCalledExactlyOnceWith('lead-1', 'sidekick-2')

  await render(createElement(FusionWorkbenchHeader, {
    leadSessionId: 'lead-1', sidekickSessionId: 'sidekick-2', sessions, returnToCurrent, openHistory, t,
  }))
  expect(header.getAttribute('data-fusion-viewing-history')).toBe('true')
  expect(header.textContent).toContain(en.historyReadOnly)
  expect(header.textContent).not.toContain(en.statusSidekickActive)
  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-fusion-action="return-current"]')!.click()
  })
  expect(returnToCurrent).toHaveBeenCalledExactlyOnceWith('lead-1', 'sidekick-1')
})

it('offers no workbench history for a missing projection or an empty history', async () => {
  h.view = null
  await render(createElement(FusionWorkbenchHeader, {
    leadSessionId: 'lead-1', sidekickSessionId: 'sidekick-1', sessions: unusedSessions(),
    returnToCurrent: vi.fn(() => true), openHistory: vi.fn(() => true), t,
  }))
  expect(container.querySelector('[data-fusion-workbench-header]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="sidekick-history"]')).toBeNull()

  h.view = baseView({ phase: 'sidekick-active', approvals: [], sidekickSessionId: 'sidekick-1', sidekickHistory: [] })
  await render(createElement(FusionWorkbenchHeader, {
    leadSessionId: 'lead-1', sidekickSessionId: 'sidekick-1', sessions: unusedSessions(),
    returnToCurrent: vi.fn(() => true), openHistory: vi.fn(() => true), t,
  }))
  expect(container.querySelector('[data-fusion-workbench-header]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-action="sidekick-history"]')).toBeNull()
})

type SidekickTabProps = ComponentProps<typeof FusionSidekickTab>

function sidekickPaneProps(resourceValue: unknown, providerSessions: unknown[], renderSlot: ReturnType<typeof vi.fn>): SidekickTabProps {
  const contentId = fusionSidekickAddress('lead-1', 'sidekick-1')
  const SessionProvider = (props: { readonly session?: unknown; readonly children?: ReactNode }) => {
    providerSessions.push(props.session)
    return createElement('div', { 'data-native-session-scope': '' }, props.children)
  }
  return {
    useResource: () => ({ value: resourceValue }),
    useTabInfo: () => ({ tab: { contentId } }),
    SessionProvider,
    renderSlot,
    workbench: {
      sessions: unusedSessions(),
      returnToCurrent: vi.fn(() => true),
      openHistory: vi.fn(() => true),
    },
    t,
  } as SidekickTabProps
}

it('renders the read-only composer notice as status without an editor', async () => {
  await render(createElement(ReadOnlyComposer, { t, label: t('readOnlyNotice'), useProjection: () => undefined }))
  const notice = container.querySelector('[data-fusion-readonly][role="status"]')!
  expect(notice).not.toBeNull()
  expect(notice.textContent).toContain(en.readOnlyNotice)
  expect(notice.textContent).toContain(en.readOnlyHint)
  expect(container.querySelector('[data-composer-input]')).toBeNull()
})

it('scopes the resolved Sidekick resource through the native SessionProvider and renders no editor', async () => {
  const contentId = fusionSidekickAddress('lead-1', 'sidekick-1')
  const unresolvedProviders: unknown[] = []
  const unresolvedSlot = vi.fn(() => createElement('div', { 'data-native-conversation-renderer': '' }))
  await render(createElement(FusionSidekickTab, sidekickPaneProps(undefined, unresolvedProviders, unresolvedSlot)))
  const pane = container.querySelector('[data-fusion-sidekick-pane]')!
  expect(pane.getAttribute('data-fusion-pane-address')).toBe(contentId)
  expect(pane.textContent).toContain(contentId)
  expect(unresolvedProviders).toHaveLength(0)
  expect(unresolvedSlot).not.toHaveBeenCalled()
  expect(container.querySelector('textarea')).toBeNull()
  expect(container.querySelector('[contenteditable="true"]')).toBeNull()

  const reference = { sessionId: 'sidekick-1', readonly: true }
  const providerSessions: unknown[] = []
  const renderSlot = vi.fn(() => createElement('div', { 'data-native-conversation-renderer': '' }))
  await render(createElement(FusionSidekickTab, sidekickPaneProps({ reference }, providerSessions, renderSlot)))
  expect(providerSessions).toEqual([reference])
  expect(renderSlot).toHaveBeenCalledWith('fusion.sidekick.conversation', {})
  const scope = container.querySelector('[data-native-session-scope]')!
  expect(scope.querySelector('[data-native-conversation-renderer]')).not.toBeNull()
  expect(container.querySelector('textarea')).toBeNull()
  expect(container.querySelector('[contenteditable="true"]')).toBeNull()
})

function statusInjected(tabs: readonly OpenTab[]): FusionStatusInjected {
  return {
    sessions: {} as never,
    execute: vi.fn().mockResolvedValue({ ok: true, text: '' }) as never,
    readiness: undefined,
    setSidekickVisible: vi.fn(() => true),
    openHistory: vi.fn(() => true),
    openTabs: openTabs(tabs),
  }
}

function sidekickTab(sidekickSessionId: string): OpenTab {
  return { sessionId: 'lead-1', kind: FUSION_TAB_KIND, contentId: fusionSidekickAddress('lead-1', sidekickSessionId) }
}

it('offers one explicit Fusion Stop in the status region and submits the trusted command', async () => {
  const injected = statusInjected([])
  const view = baseView({ phase: 'sidekick-active', sidekickSessionId: null, approvals: [], legalActions: ['status', 'stop'] })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: false, readinessPhase: 'ready',
  }))
  const panel = container.querySelector<HTMLElement>('[data-fusion-panel]')!
  expect(panel.tagName).toBe('SECTION')
  expect(panel.getAttribute('aria-label')).toBe(en.panelTitle)
  expect(panel.style.getPropertyValue('--dsw-elevation-stroke-color')).toBe('var(--dsw-alias-border-l1)')
  expect(panel.children).toHaveLength(1)
  const status = container.querySelector<HTMLElement>('[data-fusion-status]')!
  expect(status.style.flex).toBe('1 1 auto')
  expect(status.style.overflow).toBe('hidden')
  expect(status.style.textOverflow).toBe('ellipsis')
  expect(status.style.whiteSpace).toBe('nowrap')
  const body = panel.firstElementChild as HTMLElement
  expect(body.style.padding).toBe('6px 12px')
  expect(body.style.gap).toBe('8px')
  const header = body.firstElementChild as HTMLElement
  expect(header.style.gap).toBe('10px')
  expect(header.querySelector('svg')).not.toBeNull()
  expect(panel.querySelector('[data-state]')).toBeNull()
  const stop = container.querySelector<HTMLButtonElement>('[data-fusion-action="stop"]')!
  expect(stop.getAttribute('aria-label')).toBe(en.stopFusion)
  expect(container.querySelectorAll('[data-fusion-action="stop"]')).toHaveLength(1)
  expect(container.querySelector('[data-fusion-action="pause"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="resume"]')).toBeNull()
  await act(async () => stop.click())
  expect(injected.execute).toHaveBeenCalledExactlyOnceWith('/fusion stop')
})

it('withholds Fusion Stop offline, archived, stopped or outside the Host action set', async () => {
  for (const overrides of [
    { legalActions: ['status', 'stop'], sessionArchived: true },
    { legalActions: ['status', 'stop'], stopRequested: true },
    { legalActions: ['status'] },
  ]) {
    await render(createElement(FusionStatusView, {
      sessionId: 'lead-1', view: baseView({ phase: 'sidekick-active', sidekickSessionId: null, approvals: [], ...overrides }),
      injected: statusInjected([]), t, offline: false, readinessPhase: 'ready',
    }))
    expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
    await act(async () => root.unmount())
    container.innerHTML = ''
    root = createRoot(container)
  }
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view: baseView({ phase: 'sidekick-active', sidekickSessionId: null, approvals: [], legalActions: ['status', 'stop'] }),
    injected: statusInjected([]), t, offline: true, readinessPhase: 'offline',
  }))
  expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
})

it('renders the online status strip and hides the currently shown Sidekick', async () => {
  const injected = statusInjected([sidekickTab('sidekick-1')])
  const view = baseView({
    phase: 'sidekick-active', stopRequested: true, pauseRequested: true, sessionArchived: true,
    sidekickActivity: 'running', approvals: [],
  })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-archived-notice]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-offline-notice]')).toBeNull()
  expect(container.textContent).toContain(en.statusStopped)
  const hide = container.querySelector<HTMLButtonElement>('[data-fusion-action="hide-sidekick"]')!
  expect(hide.textContent).toContain(en.hideSidekick)
  await act(async () => hide.click())
  expect(injected.setSidekickVisible).toHaveBeenCalledExactlyOnceWith('sidekick-1', false)
})

it('renders the synchronizing notice without a Sidekick row when none exists', async () => {
  const injected = statusInjected([])
  const view = baseView({ phase: 'sidekick-active', sidekickSessionId: null, approvals: [] })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: true, readinessPhase: 'synchronizing',
  }))
  expect(container.querySelector('[data-fusion-offline-notice]')?.textContent).toContain(en.syncingNotice)
  expect(container.textContent).not.toContain(en.hideSidekick)
  expect(container.querySelector('[data-fusion-action="return-current"]')).toBeNull()
})

it('keeps the Lead reopen action offline without duplicating the Workbench return action', async () => {
  const injected = statusInjected([sidekickTab('sidekick-old')])
  const view = baseView({ phase: 'sidekick-active', sidekickSessionId: 'sidekick-1', approvals: [] })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: true, readinessPhase: 'offline',
  }))
  expect(container.querySelector('[data-fusion-offline-notice]')?.textContent).toContain(en.offlineNotice)
  expect(container.querySelector('[data-fusion-action="return-current"]')).toBeNull()
  const open = container.querySelector<HTMLButtonElement>('[data-fusion-action="open-sidekick"]')!
  expect(open.textContent).toContain(en.showSidekick)
  await act(async () => open.click())
  expect(injected.setSidekickVisible).toHaveBeenCalledExactlyOnceWith('sidekick-1', true)
  expect(injected.openHistory).not.toHaveBeenCalled()
})

it('offers no-current history in the Lead only while no Sidekick tab is open', async () => {
  const history: FusionProjectionView['sidekickHistory'] = [{
    sessionId: 'sidekick-old', batchId: 'batch-old', state: 'ended',
    boundAt: new Date(0).toISOString(), endedAt: new Date(0).toISOString(),
  }]
  const view = baseView({
    phase: 'idle', sidekickSessionId: null, sidekickHistory: history, approvals: [],
  })
  const closed = statusInjected([])
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected: closed, t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-action="sidekick-history"]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-action="open-sidekick"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="hide-sidekick"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="return-current"]')).toBeNull()
  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-fusion-action="sidekick-history"]')!.click()
  })
  await act(async () => { menuItemFor('sidekick-old').click() })
  expect(closed.openHistory).toHaveBeenCalledExactlyOnceWith('sidekick-old')

  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)
  const open = statusInjected([sidekickTab('sidekick-old')])
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected: open, t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-action="sidekick-history"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="open-sidekick"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="hide-sidekick"]')).toBeNull()
})

it('renders a new domain solely because the Host admits Fusion Stop', async () => {
  const view = baseView({
    phase: 'idle', sidekickSessionId: null, approvals: [], recovery: null, plan: null,
    stopRequested: false, legalActions: ['status', 'stop'],
  })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected: statusInjected([]), t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-panel]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-action="stop"]')).not.toBeNull()
})

it('renders the queue blocker even when no other collaboration content exists', async () => {
  const view = baseView({
    phase: 'idle', userTaskId: null, sidekickSessionId: null, approvals: [], recovery: null, plan: null,
    stopRequested: false, legalActions: ['status'],
    taskDecision: { status: 'awaiting', admittedOccurrenceIds: ['new'], blockingOccurrenceId: 'old' },
  })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected: statusInjected([]), t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-queue-warning]')?.getAttribute('data-fusion-blocking-occurrence')).toBe('old')
  expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1',
    view: { ...view, taskDecision: { status: 'awaiting', admittedOccurrenceIds: ['new'], blockingOccurrenceId: null } },
    injected: statusInjected([]), t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-panel]')).toBeNull()
})

it('keeps authoritative completion, archive and offline states visible even without execution content', async () => {
  const dormant = {
    phase: 'idle', userTaskId: null, sidekickSessionId: null, sidekickActivity: null, approvals: [], recovery: null, plan: null,
    stopRequested: false, pauseRequested: false, legalActions: ['status'],
  } as const
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view: baseView({ ...dormant, userTaskCompleted: true }), injected: statusInjected([]), t,
    offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-panel]')).not.toBeNull()
  expect(container.textContent).toContain(en.statusTaskCompleted)
  expect(container.querySelector('[data-fusion-panel]')?.children).toHaveLength(1)

  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view: baseView({ ...dormant, sessionArchived: true }), injected: statusInjected([]), t,
    offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-archived-notice]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-panel]')?.children.length).toBe(1)
  expect(container.querySelector('[data-fusion-panel]')?.firstElementChild?.children.length).toBe(2)

  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view: baseView(dormant), injected: statusInjected([]), t,
    offline: true, readinessPhase: 'offline',
  }))
  expect(container.querySelector('[data-fusion-offline-notice]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-panel]')?.children.length).toBe(1)
  expect(container.querySelector('[data-fusion-panel]')?.firstElementChild?.children.length).toBe(2)
})

it('renders only the hidden marker when the collaboration has no visible content', async () => {
  const injected = statusInjected([])
  const view = baseView({
    phase: 'idle', userTaskId: null, sidekickSessionId: null, sidekickActivity: null, approvals: [], recovery: null, plan: null,
    stopRequested: false, pauseRequested: false, legalActions: ['status'],
  })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: false, readinessPhase: 'ready',
  }))
  expect(container.querySelector('[data-fusion-panel-missing]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-panel]')).toBeNull()
})

it('keeps cancelled and superseded plan rows visible with their exact labels', async () => {
  const view = baseView({ plan: {
    planId: 'plan-statuses', revision: 1, accepted: 0, total: 2,
    tasks: [
      { taskId: 'T-cancelled', title: 'cancelled work', status: 'cancelled' },
      { taskId: 'T-superseded', title: 'superseded work', status: 'superseded' },
    ],
  } as never })
  await render(createElement(FusionGlobalPlanPanel, { view, t }))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="toggle-plan"]')!.click())
  expect(container.querySelector('[data-fusion-plan-task="T-cancelled"]')?.textContent).toContain(en.planCancelled)
  expect(container.querySelector('[data-fusion-plan-task="T-superseded"]')?.textContent).toContain(en.planSuperseded)
})
