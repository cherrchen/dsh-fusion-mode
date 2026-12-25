// @vitest-environment jsdom

/**
 * M8-B2 approval surfaces against the real rc.5 native ApprovalCard.
 *
 * The native factory is rendered, not reimplemented: the card is the exact
 * upstream `ApprovalCard` source, mounted over the real upstream primitives
 * (tests/support/primitives-real.ts). What is proven here is the boundary the
 * Fusion client owns: exactly the trusted `/fusion` command leaves the card, a
 * guard failure rejects the answer so the native submission latch resets, a
 * new observation token remounts the card, and the deny-only fallback never
 * exposes an enabled Allow.
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApprovalCard } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-approval/src/client/ApprovalCard.tsx'
import { createDocumentPortal } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-renderer/src/client/document-portal.tsx'
import { en as approvalEn } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-approval/src/client/locales.ts'
import type { ApprovalCardInput } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-approval/src/client/contract/slots.ts'
import type { ApprovalView, FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionApprovalsView } from '../../packages/client/src/approval.tsx'
import { en } from '../../packages/client/src/locales.ts'

const t = (name: keyof typeof en) => en[name]
const approvalT = (name: keyof typeof approvalEn) => approvalEn[name]

function approval(overrides: Partial<ApprovalView> = {}): ApprovalView {
  return {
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
    ...overrides,
  } as ApprovalView
}

function baseView(approvals: readonly ApprovalView[]): FusionProjectionView {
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
    approvals,
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: ['approve', 'deny', 'recover', 'stop'],
    routing: { lead: null, sidekick: null },
    updatedAt: new Date(0).toISOString(),
  } as FusionProjectionView
}

let documentPortal: ReturnType<typeof createDocumentPortal> | undefined

/** Render the real upstream ApprovalCard the way the native slot factory would. */
function realFactory(name: string, input: ApprovalCardInput): ReactNode {
  documentPortal ??= createDocumentPortal(document)
  return createElement(ApprovalCard, {
    ...input,
    t: approvalT as never,
    renderSlot: (() => null) as never,
    useDocumentPortal: () => documentPortal as never,
  } as never)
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
  vi.unstubAllGlobals()
})

async function render(view: FusionProjectionView, execute: ReturnType<typeof vi.fn>, offline = false, factory: (name: string, input: ApprovalCardInput) => ReactNode = realFactory): Promise<void> {
  await act(async () => {
    root.render(createElement(FusionApprovalsView, { view, execute: execute as never, t, offline, renderFactorySlot: factory as never }))
  })
}

function decisionButtons(scope: ParentNode): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(button =>
    button.textContent === approvalEn.reject || button.textContent === approvalEn.allowOnce || button.textContent === approvalEn.allowAlways)
}

it('renders exactly the Reject and Allow-once decisions of the real card, never an Always choice', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  await render(baseView([approval()]), execute)
  const card = container.querySelector('[data-approval-key="approval-1:token-1"]')!
  expect(card).not.toBeNull()
  const buttons = decisionButtons(card)
  expect(buttons.map(button => button.textContent)).toEqual([approvalEn.reject, approvalEn.allowOnce])
  expect(container.textContent).not.toContain(approvalEn.allowAlways)
  // The operation facts are visible without hover inside the description.
  expect(card.textContent).toContain('output.txt')
})

it('submits exactly one trusted deny command for Escape inside the card', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'denied' })
  await render(baseView([approval()]), execute)
  const body = container.querySelector<HTMLElement>('[data-approval-key="approval-1:token-1"] [data-approval-scroll]')!
  body.focus()
  expect(document.activeElement).toBe(body)
  await act(async () => {
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion deny approval-1 token-1')
})

it('submits exactly one trusted approve command for Enter inside the card', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  await render(baseView([approval()]), execute)
  const body = container.querySelector<HTMLElement>('[data-approval-key="approval-1:token-1"] [data-approval-scroll]')!
  body.focus()
  await act(async () => {
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion approve approval-1 token-1')
})

it('refuses a click after an offline flip, shows the feedback and re-enables the card buttons', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  const view = baseView([approval()])
  await render(view, execute, false)
  // The connection drops after the first render; the projection did not move.
  await render(view, execute, true)
  const card = container.querySelector('[data-approval-key="approval-1:token-1"]')!
  const allow = decisionButtons(card).find(button => button.textContent === approvalEn.allowOnce)!
  expect(allow.disabled).toBe(false)
  await act(async () => { allow.click() })
  await act(async () => undefined)
  expect(execute).not.toHaveBeenCalled()
  expect(container.querySelector('[data-fusion-message]')?.textContent).toBe(en.approvalNotDecidable)
  // The native submission latch reset: the card is answerable again instead of
  // staying disabled forever behind a silently swallowed guard.
  expect(decisionButtons(card).every(button => !button.disabled)).toBe(true)
})

it('remounts the card for a new observation token so a detached click cannot submit the old one', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  const first = baseView([approval()])
  await render(first, execute)
  const staleCard = container.querySelector('[data-approval-key="approval-1:token-1"]')!
  expect(staleCard).not.toBeNull()
  const staleAllow = decisionButtons(staleCard).find(button => button.textContent === approvalEn.allowOnce)!

  const advanced = { ...baseView([approval({ observationToken: 'token-2' })]), stateVersion: 2 }
  await render(advanced, execute)
  expect(container.querySelector('[data-approval-key="approval-1:token-1"]')).toBeNull()
  expect(document.contains(staleCard)).toBe(false)

  // The detached card's click reaches no React handler: no command leaves.
  await act(async () => { staleAllow.click() })
  expect(execute).not.toHaveBeenCalled()

  const current = container.querySelector('[data-approval-key="approval-1:token-2"]')!
  const currentAllow = decisionButtons(current).find(button => button.textContent === approvalEn.allowOnce)!
  await act(async () => { currentAllow.click() })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion approve approval-1 token-2')
})

it('keeps every deny-only case out of the native factory without an enabled Allow', async () => {
  const cases: Array<[string, (row: ApprovalView) => ApprovalView, FusionProjectionView['legalActions'], boolean]> = [
    ['incomplete operation', row => ({ ...row, operationComplete: false }), ['approve', 'deny'], false],
    ['missing observation token', row => ({ ...row, observationToken: null }), ['approve', 'deny'], false],
    ['legal actions without approve', row => row, ['deny', 'stop'], false],
    ['archived session', row => row, ['approve', 'deny'], true],
    ['not decidable', row => ({ ...row, decidable: false }), ['approve', 'deny'], false],
  ]
  for (const [name, mutate, legalActions, archived] of cases) {
    const view = { ...baseView([mutate(approval())]), legalActions, sessionArchived: archived } as FusionProjectionView
    const factory = vi.fn(realFactory)
    const execute = vi.fn().mockResolvedValue({ ok: true, text: 'should not be used' })
    await render(view, execute, false, factory)
    expect(factory, name).not.toHaveBeenCalled()
    expect(container.querySelector('[data-approval-key]'), name).toBeNull()
    const card = container.querySelector('[data-fusion-approval="approval-1"]')!
    expect(card.getAttribute('data-fusion-approval-native-presentation')).toBe('fallback-deny-only')
    expect(card.querySelector<HTMLButtonElement>('[data-fusion-action="approve"]'), name).toBeNull()
    expect(execute, name).not.toHaveBeenCalled()
    await act(async () => root.unmount())
    container.innerHTML = ''
    root = createRoot(container)
  }
})

it('submits only the approval identity and token of the card the user decided', async () => {
  const rows = [
    approval({ approvalId: 'approval-a', observationToken: 'token-a', title: 'first' }),
    approval({ approvalId: 'approval-b', observationToken: 'token-b', title: 'second' }),
    approval({ approvalId: 'approval-c', observationToken: 'token-c', title: 'third' }),
  ]
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  await render(baseView(rows), execute)
  const second = container.querySelector('[data-approval-key="approval-b:token-b"]')!
  const allow = decisionButtons(second).find(button => button.textContent === approvalEn.allowOnce)!
  await act(async () => { allow.click() })
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion approve approval-b token-b')
})

it('turns a fallback double click into exactly one trusted command', async () => {
  let release: ((value: { ok: boolean; text: string }) => void) | undefined
  const execute = vi.fn().mockImplementation(() => new Promise(resolve => { release = resolve }))
  const view = baseView([approval({ operationComplete: false })])
  await render(view, execute)
  const deny = container.querySelector<HTMLButtonElement>('[data-fusion-action="deny"]')!
  deny.click()
  deny.click()
  await act(async () => undefined)
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion deny approval-1 token-1')
  await act(async () => { release?.({ ok: true, text: 'denied' }) })
  expect(execute).toHaveBeenCalledTimes(1)
})

it('rejects a captured stale callback after an offline flip, a deny-only switch or a token advance', async () => {
  const inputs: ApprovalCardInput[] = []
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'accepted' })
  const capturingFactory = (name: string, input: ApprovalCardInput): ReactNode => {
    inputs.push(input)
    return realFactory(name, input)
  }
  const view = baseView([approval()])
  await render(view, execute, false, capturingFactory)
  const staleAllow = inputs[0]!.onAllow!

  await render(view, execute, true, capturingFactory)
  let rejected: Error | null = null
  await act(async () => { await staleAllow().catch((error: Error) => { rejected = error }) })
  expect(rejected).not.toBeNull()
  expect(execute).not.toHaveBeenCalled()

  await render(baseView([approval({ operationComplete: false })]), execute, false, capturingFactory)
  rejected = null
  await act(async () => { await staleAllow().catch((error: Error) => { rejected = error }) })
  expect(rejected).not.toBeNull()
  expect(execute).not.toHaveBeenCalled()

  await render(baseView([approval({ observationToken: 'token-2' })]), execute, false, capturingFactory)
  rejected = null
  await act(async () => { await staleAllow().catch((error: Error) => { rejected = error }) })
  expect(rejected).not.toBeNull()
  expect(execute).not.toHaveBeenCalled()
})
