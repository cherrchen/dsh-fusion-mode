// @vitest-environment jsdom

/**
 * M8-B2 recovery observation persistence.
 *
 * The frozen observation is evidence of what the user saw, so it survives the
 * dock unmounting the card: a remount for the same case can never silently
 * rebind a stale confirmation to a newer state version, while a different
 * case, a cleared case, another Lead or a disposed store each start clean.
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FusionProjectionView, FusionRecoveryView } from '../../packages/contracts/src/index.ts'
import { FusionRecoveryCard } from '../../packages/client/src/recovery-card.tsx'
import { recoveryObservationStore } from '../../packages/client/src/recovery.ts'
import { en } from '../../packages/client/src/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) => createElement('button', props, children as never),
}))

const t = (name: keyof typeof en) => en[name]

function recoveryOf(caseId: string): FusionRecoveryView {
  return {
    caseId,
    stateVersion: 8,
    phase: 'awaiting-user',
    convergence: 'uncertain',
    reasonCode: 'host-restart',
    summary: 'A write may be incomplete',
    state: 'pending-user',
    createdAt: new Date(0).toISOString(),
  } as FusionRecoveryView
}

function viewOf(leadSessionId: string, stateVersion: number, recovery: FusionRecoveryView | null): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: 1,
    stateVersion,
    phase: 'uncertain',
    convergence: 'uncertain',
    stopRequested: false,
    pauseRequested: false,
    epoch: 1,
    userTaskId: 'task-user',
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    sidekickHistory: [],
    leadActivity: 'idle',
    sidekickActivity: 'unknown',
    approvals: [],
    recovery,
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
  recoveryObservationStore.dispose()
  vi.unstubAllGlobals()
})

async function render(node: ReactNode, target: Root = root): Promise<void> {
  await act(async () => { target.render(node) })
}

function cardOf(caseId: string): Element {
  const card = container.querySelector('[data-fusion-recovery="' + caseId + '"]')
  expect(card).not.toBeNull()
  return card!
}

it('keeps the frozen observation stale across a remount after the state version advanced', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('false')

  // The dock unmounts the card while the projection is momentarily absent.
  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)

  // The same case returns at a newer state version: the remount must not
  // silently re-observe the newer version for the user.
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('true')
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-observed')).toBe('8')
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.disabled).toBe(true)
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.click())
  expect(execute).not.toHaveBeenCalled()
})

it('submits exactly the reviewed identity once after an explicit refresh', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('true')
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover-refresh"]')!.click())
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('false')
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-observed')).toBe('9')
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.click())
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion recover case-1 9')
})

it('starts a fresh observation for a new independent case', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('true')
  // A different case is a different review: it is observed when it appears.
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 10, recoveryOf('case-2')), execute, t, offline: false }))
  expect(cardOf('case-2').getAttribute('data-fusion-recovery-stale')).toBe('false')
  expect(cardOf('case-2').getAttribute('data-fusion-recovery-observed')).toBe('10')
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.disabled).toBe(false)
})

it('isolates the observations of two Lead Sessions', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  const secondContainer = document.createElement('div')
  document.body.append(secondContainer)
  const secondRoot = createRoot(secondContainer)
  try {
    await act(async () => {
      secondRoot.render(createElement(FusionRecoveryCard, { view: viewOf('lead-2', 8, recoveryOf('case-1')), execute, t, offline: false }))
    })
    // lead-1 advances: only its own observation goes stale.
    await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: false }))
    expect(container.querySelector('[data-fusion-recovery="case-1"]')!.getAttribute('data-fusion-recovery-stale')).toBe('true')
    expect(secondContainer.querySelector('[data-fusion-recovery="case-1"]')!.getAttribute('data-fusion-recovery-stale')).toBe('false')
    await act(async () => secondContainer.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.click())
    expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion recover case-1 8')
  } finally {
    await act(async () => secondRoot.unmount())
    secondContainer.remove()
  }
})

it('clears the frozen observation when the recovery case is gone', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  // The case leaves the projection: the observation entry is cleared through
  // the same observation rule the dock applies.
  recoveryObservationStore.observe('lead-1', null, 9)
  expect(recoveryObservationStore.getSnapshot('lead-1')).toBeNull()
  // A same-named case after a cleared entry is a fresh observation, never a
  // revived freeze.
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 10, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-stale')).toBe('false')
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-observed')).toBe('10')
})

it('disables confirmation and refresh while offline', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: true }))
  const refresh = container.querySelector<HTMLButtonElement>('[data-fusion-action="recover-refresh"]')!
  expect(refresh.disabled).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.disabled).toBe(true)
  await act(async () => refresh.click())
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-observed')).toBe('8')
  // And a non-stale offline confirmation is refused too.
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-2', 8, recoveryOf('case-9')), execute, t, offline: true }))
  expect(container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!.disabled).toBe(true)
  expect(execute).not.toHaveBeenCalled()
})

it('forgets every observation when the store is disposed', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'recovered' })
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 8, recoveryOf('case-1')), execute, t, offline: false }))
  expect(recoveryObservationStore.getSnapshot('lead-1')).not.toBeNull()
  recoveryObservationStore.dispose()
  expect(recoveryObservationStore.getSnapshot('lead-1')).toBeNull()
  // After a disposal the next mount observes freshly instead of reviving.
  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)
  await render(createElement(FusionRecoveryCard, { view: viewOf('lead-1', 9, recoveryOf('case-1')), execute, t, offline: false }))
  expect(cardOf('case-1').getAttribute('data-fusion-recovery-observed')).toBe('9')
})

it('store edge cases: clearing an absent key, a null observation and an unchanged refresh are no-ops', () => {
  const store = recoveryObservationStore
  store.dispose()
  let notified = 0
  const unsubscribe = store.subscribe(() => { notified += 1 })
  // Clearing a key that was never set notifies nobody.
  store.observe('never-seen', null, 1)
  expect(notified).toBe(0)
  // An observation identical to the current one is a no-op.
  store.observe('lead-edge', 'case-1', 5)
  expect(notified).toBe(1)
  store.observe('lead-edge', 'case-1', 5)
  expect(notified).toBe(1)
  // A refresh that changes nothing is a no-op too.
  store.refresh('lead-edge', 'case-1', 5)
  expect(notified).toBe(1)
  // A refresh with a newer version replaces the freeze.
  store.refresh('lead-edge', 'case-1', 7)
  expect(notified).toBe(2)
  unsubscribe()
  store.dispose()
})

it('the dock clears the frozen observation when the recovery case disappears', async () => {
  vi.resetModules()
  vi.doMock('../../packages/client/src/projection.ts', () => ({ useFusionLead: vi.fn() }))
  vi.doMock('../../packages/client/src/connection.ts', () => ({ useFusionReadiness: vi.fn() }))
  const projection = await import('../../packages/client/src/projection.ts')
  const connection = await import('../../packages/client/src/connection.ts')
  const dockModule = await import('../../packages/client/src/recovery-card.tsx')
  const { recoveryObservationStore: store } = await import('../../packages/client/src/recovery.ts')
  store.dispose()
  store.observe('lead-dock', 'case-9', 3)
  expect(store.getSnapshot('lead-dock')).not.toBeNull()
  const view = { ...viewOf('lead-dock', 4, null), present: true } as FusionProjectionView
  vi.mocked(projection.useFusionLead).mockReturnValue(view as never)
  vi.mocked(connection.useFusionReadiness).mockReturnValue({ canWrite: true } as never)
  const FusionRecoveryDock = dockModule.FusionRecoveryDock
  await render(createElement(FusionRecoveryDock as never, {
    sessions: {} as never, execute: (async () => ({ ok: true, text: '' })) as never,
    readiness: {} as never, t, sessionId: 'lead-dock',
  }))
  expect(store.getSnapshot('lead-dock')).toBeNull()
  vi.doUnmock('../../packages/client/src/projection.ts')
  vi.doUnmock('../../packages/client/src/connection.ts')
  vi.resetModules()
})
