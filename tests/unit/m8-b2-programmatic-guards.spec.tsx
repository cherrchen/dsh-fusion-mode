// @vitest-environment jsdom

/**
 * Programmatic-event guard matrix (M8-B2).
 *
 * The native button correctly suppresses ordinary clicks while disabled. These
 * tests deliberately use a permissive presentation double to model a stale or
 * programmatic event that bypasses that presentation layer; the Fusion business
 * guard itself must still fail closed and emit no trusted command.
 */

import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FusionProjectionView, FusionRecoveryView } from '../../packages/contracts/src/index.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: ({ children, disabled, ...props }: Record<string, unknown>) => createElement('button', {
    ...props,
    'data-disabled': String(disabled === true),
  }, children as never),
}))

import { FusionRecoveryCard } from '../../packages/client/src/recovery-card.tsx'
import { recoveryObservationStore } from '../../packages/client/src/recovery.ts'
import { en } from '../../packages/client/src/locales.ts'

const t = (name: keyof typeof en) => en[name]

function recoveryOf(caseId: string): FusionRecoveryView {
  return {
    caseId, stateVersion: 8, phase: 'awaiting-user', convergence: 'uncertain', reasonCode: 'host-restart',
    summary: 'A write may be incomplete', state: 'pending-user', createdAt: new Date(0).toISOString(),
  } as FusionRecoveryView
}

function viewOf(stateVersion: number, recovery: FusionRecoveryView | null): FusionProjectionView {
  return {
    schemaVersion: 2, present: true, leadSessionId: 'lead-guard', projectionRevision: 1, stateVersion,
    phase: 'uncertain', convergence: 'uncertain', stopRequested: false, pauseRequested: false, epoch: 1,
    userTaskId: 'task-user', batchId: null, sidekickSessionId: null, activationId: null, sidekickHistory: [],
    leadActivity: 'idle', sidekickActivity: 'unknown', approvals: [], recovery, plan: null, handoffs: [],
    legalActions: ['recover'], routing: { lead: null, sidekick: null }, updatedAt: new Date(0).toISOString(),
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

async function render(node: ReactNode): Promise<void> {
  await act(async () => { root.render(node) })
}

it('fails closed when a stale programmatic Recovery click bypasses the disabled presentation', async () => {
  const execute = vi.fn().mockResolvedValue({ ok: true, text: 'must not be used' })
  await render(createElement(FusionRecoveryCard, { view: viewOf(8, recoveryOf('case-guard')), execute, t, offline: false }))
  await render(createElement(FusionRecoveryCard, { view: viewOf(9, recoveryOf('case-guard')), execute, t, offline: false }))
  const confirm = container.querySelector<HTMLButtonElement>('[data-fusion-action="recover"]')!
  expect(confirm.getAttribute('data-disabled')).toBe('true')
  await act(async () => confirm.click())
  expect(execute).not.toHaveBeenCalled()
  expect(container.querySelector('[data-fusion-recovery="case-guard"]')?.getAttribute('data-fusion-recovery-stale')).toBe('true')
})
