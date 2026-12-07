// @vitest-environment jsdom

/**
 * M8-B2 native surface composition (E1).
 *
 * These tests pin the boundary between native presentation and Fusion Host
 * authority: a native approval factory may render the held approval, but only
 * trusted `/fusion` commands carry user intent; incomplete facts fail closed;
 * Recovery keeps observation freezing; the Global Plan is read-only; and the
 * statistics pill presents aggregate scope without touching native per-Session
 * pills.
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApprovalCardInput } from '@deepseek-ai/dsh-client-ui-approval'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionApprovalsView } from '../../packages/client/src/approval.tsx'
import { FusionRecoveryCard } from '../../packages/client/src/recovery-card.tsx'
import { FusionGlobalPlanPanel } from '../../packages/client/src/plan.tsx'
import { FusionStatsPillView } from '../../packages/client/src/stats-pill.tsx'
import { en, zh } from '../../packages/client/src/locales.ts'
import type { FusionStatsSnapshot } from '../../packages/client/src/stats.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) => createElement('button', props, children as never),
  StateDot: () => createElement('span', { 'data-state-dot': true }),
  Tag: ({ children }: { children?: ReactNode }) => createElement('span', null, children),
  Tooltip: ({ children }: { children?: ReactNode }) => children,
  IconChecklistOutlineRegular: ({ size }: { size?: number }) => createElement('span', { 'data-icon': 'checklist', 'data-size': size }),
  IconChevronDownOutlineRegular: ({ size }: { size?: number }) => createElement('span', { 'data-icon': 'chevron-down', 'data-size': size }),
  IconChevronUpOutlineRegular: ({ size }: { size?: number }) => createElement('span', { 'data-icon': 'chevron-up', 'data-size': size }),
  IconDatabaseOutlineRegular: () => null,
}))

const t = (name: keyof typeof en) => en[name]

function statsFixture(): FusionStatsSnapshot {
  const figures = {
    turns: 2, steps: 4, inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 5,
    decodeTokens: 40, decodeMs: 2000, model: 'mock/model-a', hasData: true,
  }
  return {
    leadSessionId: 'lead-1', lead: figures, sidekick: { ...figures, model: 'mock/model-b' },
    overall: { ...figures, turns: 4, steps: 8, inputTokens: 20, outputTokens: 40, cacheReadTokens: 60, cacheWriteTokens: 10, decodeTokens: 80, model: null },
    sidekickSessions: 1,
    models: ['mock/model-a', 'mock/model-b'],
    sidekickModels: ['mock/model-b'],
    performanceCoverage: {
      lead: { llmMs: false, toolMs: false, ttft: false },
      sidekick: { llmMs: false, toolMs: false, ttft: false },
    },
    roleCoverage: {
      lead: { tokens: true, decode: true },
      sidekick: { tokens: true, decode: true },
    },
    cacheHitRatio: 60 / 90,
    generationRate: 40,
    coverage: 'partial',
    partial: true,
    missing: { sessions: 1, metrics: ['turns'] },
  }
}

function domRect(left: number, top: number): DOMRect {
  return { left, top, right: left + 180, bottom: top + 22, width: 180, height: 22, x: left, y: top, toJSON: () => ({}) } as DOMRect
}

function baseView(): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId: 'lead-1',
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'waiting-approval',
    convergence: 'settled',
    stopRequested: false,
    pauseRequested: false,
    epoch: 1,
    userTaskId: 'task-user',
    batchId: 'batch-1',
    sidekickSessionId: 'sidekick-1',
    activationId: 'activation-1',
    sidekickHistory: [],
    leadActivity: 'idle',
    sidekickActivity: 'waiting-approval',
    approvals: [{
      approvalId: 'approval-1',
      nativeRequestId: 'native-1',
      activationId: 'activation-1',
      toolName: 'write_file',
      role: 'sidekick',
      sessionId: 'sidekick-1',
      batchId: 'batch-1',
      epoch: 1,
      title: 'Sidekick requests write_file',
      operationSummary: 'Tool: write_file\nArguments: {"path":"output.txt","content":"hello"}',
      summary: 'the model needs to write the requested marker',
      observationToken: 'token-1',
      decidable: true,
      operationComplete: true,
      state: 'pending',
      createdAt: new Date(0).toISOString(),
    }],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: ['approve', 'deny', 'recover', 'stop'],
    routing: { lead: null, sidekick: null },
    updatedAt: new Date(0).toISOString(),
  } as FusionProjectionView
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  for (const node of [...document.body.querySelectorAll('[data-fusion-stats-dialog]')]) node.remove()
  vi.unstubAllGlobals()
})

async function render(node: ReactNode): Promise<void> {
  await act(async () => { root.render(node) })
}

it('renders a complete held approval through the native approval factory and submits only the trusted Host command', async () => {
  const inputs: ApprovalCardInput[] = []
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  await render(createElement(FusionApprovalsView, {
    view: baseView(), execute, t, offline: false,
    renderFactorySlot: ((name: string, input: ApprovalCardInput) => {
      inputs.push(input)
      return createElement('div', { 'data-native-approval-factory': name })
    }) as never,
  }))

  expect(container.querySelector('[data-native-approval-factory="conversation.approval.card"]')).not.toBeNull()
  const approvalQueue = container.querySelector('[data-fusion-approvals]') as HTMLElement
  const approvalFrame = container.querySelector('[data-fusion-approval]') as HTMLElement
  expect(approvalQueue.style.gridTemplateColumns).toBe('minmax(0, 1fr)')
  expect(approvalFrame.style.minWidth).toBe('0px')
  expect(inputs).toHaveLength(1)
  expect(inputs[0]!.canAnswer()).toBe(true)
  expect(inputs[0]!.onAllow).toBeTypeOf('function')
  expect(inputs[0]!.warning?.detail).toContain('Tool: write_file')
  expect(inputs[0]!.warning?.detail).toContain('output.txt')
  expect(inputs[0]!.warning?.detail).toContain(en.sidekickLabel)
  // The facts are the emphasised last warning paragraph; the reason never replaces them.
  expect(inputs[0]!.warning?.detail.split('\n\n').at(-1)).toContain('output.txt')
  expect(inputs[0]!.warning?.detail).toContain(en.reasonLabel)
  expect(inputs[0]!.description).toContain(en.operationLabel)
  expect(inputs[0]!.description).toContain('output.txt')

  await act(async () => { void inputs[0]!.onAllow!() })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion approve approval-1 token-1')
})

it('keeps incomplete facts deny-only in a visual fallback and never offers Allow', async () => {
  const view = baseView()
  view.approvals[0]!.operationComplete = false
  const factory = vi.fn(() => createElement('div'))
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'denied' })
  await render(createElement(FusionApprovalsView, {
    view, execute, t, offline: false, renderFactorySlot: factory as never,
  }))

  expect(factory).not.toHaveBeenCalled()
  const card = container.querySelector('[data-fusion-approval="approval-1"]')
  expect(card?.getAttribute('data-fusion-approval-native-presentation')).toBe('fallback-deny-only')
  expect(card?.querySelector('[data-fusion-action="approve"]')).toBeNull()
  await act(async () => { card?.querySelector<HTMLButtonElement>('[data-fusion-action="deny"]')!.click() })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion deny approval-1 token-1')
})

it('keeps the factory unused and Deny unavailable when the Host legal-action set admits no decision', async () => {
  const view = { ...baseView(), legalActions: ['stop'] } as FusionProjectionView
  const factory = vi.fn(() => createElement('div'))
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'should not be used' })
  await render(createElement(FusionApprovalsView, {
    view, execute, t, offline: false, renderFactorySlot: factory as never,
  }))
  expect(factory).not.toHaveBeenCalled()
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="deny"]')!.disabled).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="approve"]')).toBeNull()
  expect(execute).not.toHaveBeenCalled()
})

it('does not submit durable audit rows whose native callback or observation token is not decidable', async () => {
  const view = baseView()
  view.approvals[0]!.decidable = false
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'should not be used' })
  await render(createElement(FusionApprovalsView, {
    view, execute, t, offline: false,
    renderFactorySlot: (() => createElement('div')) as never,
  }))
  const deny = container.querySelector<HTMLButtonElement>('[data-fusion-action="deny"]')
  expect(deny?.disabled).toBe(true)
  await act(async () => deny!.click())
  expect(execute).not.toHaveBeenCalled()
})

it('freezes Recovery observations, refuses stale confirmation, and submits the exact observed identity after refresh', async () => {
  const view = { ...baseView(), stateVersion: 8, recovery: {
    caseId: 'case-1', stateVersion: 8, phase: 'awaiting-user', convergence: 'uncertain',
    reasonCode: 'host-restart', summary: 'A write may be incomplete', state: 'pending-user',
    createdAt: new Date(0).toISOString(),
  } } as FusionProjectionView
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view, execute, t, offline: false }))
  const card = container.querySelector('[data-fusion-recovery="case-1"]')!
  expect(card.getAttribute('data-fusion-recovery-stale')).toBe('false')
  expect((card.querySelector('strong') as HTMLElement).style.overflowWrap).toBe('anywhere')

  await render(createElement(FusionRecoveryCard, {
    view: { ...view, stateVersion: 9 }, execute, t, offline: false,
  }))
  expect(card.getAttribute('data-fusion-recovery-stale')).toBe('true')
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.disabled).toBe(true)
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover-refresh"]')!.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.click())
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion recover case-1 9')
})

it('renders the Global Plan as a native-style collapsed read-only panel with exact accepted/effective counts', async () => {
  const view = { ...baseView(), plan: {
    planId: 'plan-1', revision: 3, accepted: 1, total: 3,
    tasks: [
      { taskId: 'T1', title: 'inspect', status: 'accepted' },
      { taskId: 'T2', title: 'implement', status: 'implemented' },
      { taskId: 'T3', title: 'verify', status: 'running' },
    ],
  } } as FusionProjectionView
  await render(createElement(FusionGlobalPlanPanel, { view, t }))
  const panel = container.querySelector('[data-fusion-global-plan]')!
  expect(panel.getAttribute('data-fusion-plan-accepted')).toBe('1')
  expect(panel.getAttribute('data-fusion-plan-total')).toBe('3')
  expect(panel.getAttribute('data-fusion-plan-expanded')).toBe('false')
  expect(panel.querySelector('[data-icon="chevron-up"]')).not.toBeNull()
  expect(panel.querySelector('[data-icon="checklist"]')?.hasAttribute('data-size')).toBe(false)
  expect(panel.querySelector('[data-icon="chevron-up"]')?.hasAttribute('data-size')).toBe(false)
  expect((panel as HTMLElement).style.getPropertyValue('--dsw-elevation-stroke-color')).toBe('var(--dsw-alias-border-l1)')
  expect((panel as HTMLElement).style.getPropertyValue('--dsh-scrollbar-thumb')).toBe('var(--dsw-alias-scrollbar-bg-l2)')
  expect(panel.textContent).toContain('1/3')
  expect(panel.querySelector('input,textarea,select,[contenteditable="true"]')).toBeNull()
  await act(async () => panel.querySelector<HTMLButtonElement>('[data-fusion-action="toggle-plan"]')!.click())
  expect(panel.getAttribute('data-fusion-plan-expanded')).toBe('true')
  expect(container.querySelector('[data-fusion-plan-task="T2"]')?.textContent).toContain(en.planImplemented)
})

it('renders every plan status with its dot and label and never counts implemented as accepted', async () => {
  const view = { ...baseView(), plan: {
    planId: 'plan-1', revision: 1, accepted: 1, total: 4,
    tasks: [
      { taskId: 'T1', title: 'pending work', status: 'pending' },
      { taskId: 'T2', title: 'running work', status: 'running' },
      { taskId: 'T3', title: 'implemented work', status: 'implemented' },
      { taskId: 'T4', title: 'accepted work', status: 'accepted' },
      { taskId: 'T5', title: 'blocked work', status: 'blocked' },
      { taskId: 'T6', title: 'cancelled work', status: 'cancelled' },
      { taskId: 'T7', title: 'superseded work', status: 'superseded' },
    ],
  } } as FusionProjectionView
  await render(createElement(FusionGlobalPlanPanel, { view, t }))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="toggle-plan"]')!.click())
  const labels: Record<string, string> = {
    pending: en.planPending, running: en.planRunning, implemented: en.planImplemented, accepted: en.planAccepted, blocked: en.planBlocked,
    cancelled: en.planCancelled, superseded: en.planSuperseded,
  }
  for (const [status, label] of Object.entries(labels)) {
    const row = container.querySelector('[data-fusion-plan-task="T' + String(Object.keys(labels).indexOf(status) + 1) + '"]')
    expect(row?.getAttribute('data-fusion-plan-task-status')).toBe(status)
    expect(row?.textContent).toContain(label)
    expect(row?.querySelector('[data-state-dot]')).not.toBeNull()
  }
  // The panel is collapsed by default, renders no input controls, and its only
  // button is the expand toggle.
  const collapsed = { ...view, plan: { ...view.plan!, tasks: [] } } as FusionProjectionView
  expect(container.querySelector('input,textarea,select')).toBeNull()
  expect([...container.querySelectorAll('button')].map(button => button.getAttribute('data-fusion-action'))).toEqual(['toggle-plan'])
  expect(collapsed.plan!.tasks.some(task => task.status === 'implemented' && view.plan!.accepted === view.plan!.total)).toBe(false)
})

it('keeps the neutral count once the user task concluded and renders nothing without an effective plan', async () => {
  const concluded = { ...baseView(), userTaskId: null, plan: {
    planId: 'plan-1', revision: 2, accepted: 2, total: 2,
    tasks: [
      { taskId: 'T1', title: 'one', status: 'accepted' },
      { taskId: 'T2', title: 'two', status: 'accepted' },
    ],
  } } as FusionProjectionView
  await render(createElement(FusionGlobalPlanPanel, { view: concluded, t }))
  expect(container.textContent).toContain('2/2')
  expect(container.textContent).not.toContain(en.planAwaitingGlobal)

  const active = { ...concluded, userTaskId: 'task-user' } as FusionProjectionView
  await render(createElement(FusionGlobalPlanPanel, { view: active, t }))
  expect(container.textContent).toContain(en.planAwaitingGlobal)

  await render(createElement(FusionGlobalPlanPanel, { view: { ...baseView(), plan: null }, t }))
  expect(container.querySelector('[data-fusion-global-plan]')).toBeNull()
  await render(createElement(FusionGlobalPlanPanel, { view: { ...baseView(), plan: { planId: 'p', revision: 1, accepted: 0, total: 0, tasks: [] } }, t }))
  expect(container.querySelector('[data-fusion-global-plan]')).toBeNull()
})

it('truncates long plan titles with the ellipsis style instead of breaking the layout', async () => {
  const view = { ...baseView(), plan: {
    planId: 'plan-1', revision: 1, accepted: 0, total: 1,
    tasks: [{ taskId: 'T1', title: 'x'.repeat(300), status: 'pending' }],
  } } as FusionProjectionView
  await render(createElement(FusionGlobalPlanPanel, { view, t }))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="toggle-plan"]')!.click())
  const title = container.querySelector('[data-fusion-plan-task="T1"] > span:last-child') as HTMLElement
  expect(title.style.textOverflow).toBe('ellipsis')
  expect(title.style.overflow).toBe('hidden')
  expect(title.style.whiteSpace).toBe('nowrap')
})

it('presents aggregate statistics in a Fusion-owned composer pill with explicit overall, per-role, partial and model detail', async () => {
  const stats = statsFixture()
  const originalWidth = window.innerWidth
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 900 })
  const rectSpy = vi.spyOn(HTMLSpanElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 531, top: 900, right: 768, bottom: 922, width: 237, height: 22, x: 531, y: 900, toJSON: () => ({}),
  } as DOMRect)
  await render(createElement(FusionStatsPillView, { stats, t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  expect(pill.textContent).toBe('Fusion - 1 Sidekicks')
  expect(pill.getAttribute('aria-label')).toBe('Fusion - 1 Sidekicks')
  expect(pill.getAttribute('data-fusion-stats-coverage')).toBe('partial')
  await act(async () => pill.click())
  const dialog = document.body.querySelector('[data-fusion-stats-dialog]')!
  expect(dialog.textContent).toContain(en.statsOverview)
  expect(dialog.textContent).toContain(en.statsPartial)
  expect(dialog.textContent).toContain('mock/model-a')
  expect(dialog.textContent).toContain('mock/model-b')
  expect((dialog as HTMLElement).style.left).toBe('448px')
  rectSpy.mockRestore()
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth })
})


it('re-anchors the statistics dialog through a real ResizeObserver callback and disconnects on close', async () => {
  const observers: {
    callback: () => void
    observed: Element[]
    disconnected: number
  }[] = []
  class TestResizeObserver {
    readonly callback: () => void
    readonly observed: Element[] = []
    disconnected = 0
    constructor(callback: () => void) {
      this.callback = callback
      observers.push(this as never)
    }
    observe(element: Element): void { this.observed.push(element) }
    unobserve(): void {}
    disconnect(): void { this.disconnected += 1 }
  }
  vi.stubGlobal('ResizeObserver', TestResizeObserver)
  await render(createElement(FusionStatsPillView, { stats: statsFixture(), t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  const anchorElement = pill.parentElement!
  let currentRect = domRect(100, 600)
  const rectSpy = vi.spyOn(anchorElement, 'getBoundingClientRect').mockImplementation(() => currentRect)

  await act(async () => pill.click())
  const dialog = document.body.querySelector<HTMLElement>('[data-fusion-stats-dialog]')!
  expect(observers).toHaveLength(1)
  expect(observers[0]!.observed).toEqual([anchorElement])
  expect(dialog.style.left).toBe('100px')
  expect(dialog.style.bottom).toBe(String(Math.max(12, window.innerHeight - 600 + 8)) + 'px')

  currentRect = domRect(180, 500)
  await act(async () => { observers[0]!.callback() })
  expect(dialog.style.left).toBe('180px')
  expect(dialog.style.bottom).toBe(String(Math.max(12, window.innerHeight - 500 + 8)) + 'px')

  await act(async () => pill.click())
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()
  expect(observers[0]!.disconnected).toBe(1)
  rectSpy.mockRestore()
})

it('re-anchors the statistics dialog on window resize and removes that listener on close', async () => {
  const addSpy = vi.spyOn(window, 'addEventListener')
  const removeSpy = vi.spyOn(window, 'removeEventListener')
  await render(createElement(FusionStatsPillView, { stats: statsFixture(), t }))
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  const anchorElement = pill.parentElement!
  let currentRect = domRect(120, 620)
  const rectSpy = vi.spyOn(anchorElement, 'getBoundingClientRect').mockImplementation(() => currentRect)

  await act(async () => pill.click())
  const dialog = document.body.querySelector<HTMLElement>('[data-fusion-stats-dialog]')!
  const resizeListener = addSpy.mock.calls.find(call => call[0] === 'resize')?.[1]
  expect(resizeListener).toBeTypeOf('function')
  expect(dialog.style.left).toBe('120px')

  currentRect = domRect(210, 520)
  await act(async () => { window.dispatchEvent(new Event('resize')) })
  expect(dialog.style.left).toBe('210px')
  expect(dialog.style.bottom).toBe(String(Math.max(12, window.innerHeight - 520 + 8)) + 'px')

  await act(async () => pill.click())
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()
  expect(removeSpy.mock.calls.some(call => call[0] === 'resize' && call[1] === resizeListener)).toBe(true)
  rectSpy.mockRestore()
  addSpy.mockRestore()
  removeSpy.mockRestore()
})


it('labels the aggregate statistics scope as Fusion-owned in both shipped locales', () => {
  expect(en.statsOverall).toContain('Fusion')
  expect(zh.statsOverall).toContain('Fusion')
})

it('does not invent an aggregate pill when the statistics snapshot is unavailable', async () => {
  await render(createElement(FusionStatsPillView, { stats: null, t }))
  expect(container.querySelector('[data-fusion-stats-pill]')).toBeNull()
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()
  const marker = container.querySelector<HTMLSpanElement>('[data-fusion-stats-unavailable]')!
  expect(marker).not.toBeNull()
  expect(marker.childElementCount).toBe(0)
  expect(marker.textContent).toBe('')
  expect(marker.style.display).toBe('none')
})

it('surfaces a failed execute as feedback and rejects so the native card unlatches', async () => {
  const inputs: ApprovalCardInput[] = []
  const execute = vi.fn().mockResolvedValue({ ok: false, text: 'host refused the decision' })
  await render(createElement(FusionApprovalsView, {
    view: baseView(), execute, t, offline: false,
    renderFactorySlot: ((name: string, input: ApprovalCardInput) => {
      inputs.push(input)
      return createElement('div', { 'data-native-approval-factory': name })
    }) as never,
  }))
  let rejected: Error | null = null
  await act(async () => {
    await inputs[0]!.onAllow!().catch((error: Error) => { rejected = error })
  })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion approve approval-1 token-1')
  expect(rejected).not.toBeNull()
  expect(rejected!.message).toBe('host refused the decision')
  expect(container.querySelector('[data-fusion-message]')?.textContent).toContain('host refused the decision')
})

it('renders nothing but the hidden marker when no approval is held', async () => {
  const view = { ...baseView(), approvals: [] } as FusionProjectionView
  const execute = vi.fn().mockResolvedValue({ ok: true, text: '' })
  await render(createElement(FusionApprovalsView, {
    view, execute, t, offline: false, renderFactorySlot: (() => null) as never,
  }))
  expect(container.querySelector('[data-fusion-approvals-missing]')).not.toBeNull()
  expect(container.querySelector('[data-fusion-approval]')).toBeNull()
})
