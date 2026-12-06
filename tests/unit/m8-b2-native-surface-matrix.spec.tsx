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

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApprovalCardInput } from '@deepseek-ai/dsh-client-ui-approval'
import type { ApprovalView, FusionProjectionView, FusionRecoveryView } from '../../packages/contracts/src/index.ts'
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

import { FusionApprovalsDock, FusionApprovalsView } from '../../packages/client/src/approval.tsx'
import { FusionGlobalPlanDock, FusionGlobalPlanPanel } from '../../packages/client/src/plan.tsx'
import { FusionRecoveryCard, FusionRecoveryDock } from '../../packages/client/src/recovery-card.tsx'
import { recoveryObservationStore } from '../../packages/client/src/recovery.ts'
import { FusionStatsPill, FusionStatsPillView } from '../../packages/client/src/stats-pill.tsx'
import { FusionStatusStrip, FusionStatusView, type FusionStatusInjected } from '../../packages/client/src/control.tsx'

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
    models: [], cacheHitRatio: null, generationRate: null, coverage: 'unavailable', partial: false,
    missing: { sessions: 0, metrics: [] }, ...overrides,
  }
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
    setSidekickVisible: () => true, returnToCurrent: () => true, openTabs: openTabs([]),
  }
}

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
  expect(pill.textContent).not.toContain(en.statsPartial)
  await act(async () => pill.click())
  const dialog = document.body.querySelector('[data-fusion-stats-dialog]')!
  expect(dialog.textContent).toContain(en.unavailable)
  expect(dialog.querySelector('[data-fusion-stats-role="' + en.leadLabel + '"]')?.textContent).toBe(en.unavailable)
  expect(dialog.querySelector('[data-fusion-stats-role="' + en.sidekickLabel + '"]')?.textContent).toBe(en.unavailable)

  const inputOnly = figures({ inputTokens: 10, hasData: true })
  await render(createElement(FusionStatsPillView, {
    stats: statsSnapshot({ overall: inputOnly, coverage: 'partial', partial: true, missing: { sessions: 1, metrics: ['outputTokens'] } }), t,
  }))
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.getAttribute('data-fusion-stats-tokens')).toBe('10')
  const outputOnly = figures({ outputTokens: 5, hasData: true })
  await render(createElement(FusionStatsPillView, {
    stats: statsSnapshot({ overall: outputOnly, coverage: 'partial', partial: true, missing: { sessions: 1, metrics: ['inputTokens'] } }), t,
  }))
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.getAttribute('data-fusion-stats-tokens')).toBe('5')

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
    lead: complete, sidekick: complete, overall: complete, sidekickSessions: 1, models: ['mock/model'],
    cacheHitRatio: 0.4, generationRate: 20, coverage: 'partial', partial: true,
    missing: { sessions: 1, metrics: ['turns'] },
  })
  await render(createElement(FusionStatsPillView, { stats, t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  await act(async () => pill.click())
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).not.toBeNull()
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

function statusInjected(tabs: readonly OpenTab[]): FusionStatusInjected {
  return {
    sessions: {} as never,
    execute: vi.fn().mockResolvedValue({ ok: true, text: '' }) as never,
    readiness: undefined,
    setSidekickVisible: vi.fn(() => true),
    returnToCurrent: vi.fn(() => true),
    openTabs: openTabs(tabs),
  }
}

function sidekickTab(sidekickSessionId: string): OpenTab {
  return { sessionId: 'lead-1', kind: FUSION_TAB_KIND, contentId: fusionSidekickAddress('lead-1', sidekickSessionId) }
}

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

it('offers return-to-current and reopen actions while viewing history offline', async () => {
  const injected = statusInjected([sidekickTab('sidekick-old')])
  const view = baseView({ phase: 'sidekick-active', sidekickSessionId: 'sidekick-1', approvals: [] })
  await render(createElement(FusionStatusView, {
    sessionId: 'lead-1', view, injected, t, offline: true, readinessPhase: 'offline',
  }))
  expect(container.querySelector('[data-fusion-offline-notice]')?.textContent).toContain(en.offlineNotice)
  const back = container.querySelector<HTMLButtonElement>('[data-fusion-action="return-current"]')!
  const open = container.querySelector<HTMLButtonElement>('[data-fusion-action="open-sidekick"]')!
  expect(open.textContent).toContain(en.showSidekick)
  await act(async () => back.click())
  await act(async () => open.click())
  expect(injected.returnToCurrent).toHaveBeenCalledExactlyOnceWith('sidekick-1')
  expect(injected.setSidekickVisible).toHaveBeenCalledExactlyOnceWith('sidekick-1', true)
})

it('renders only the hidden marker when the collaboration has no visible content', async () => {
  const injected = statusInjected([])
  const view = baseView({
    phase: 'idle', sidekickSessionId: null, approvals: [], recovery: null, plan: null,
    stopRequested: false, pauseRequested: false,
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
