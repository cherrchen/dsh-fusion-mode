// @vitest-environment jsdom

/**
 * M8-B1-D compact run controls (E1).
 *
 * The controls are trusted commands gated by the validated projection and the
 * connection readiness credential. These tests pin the command path, the
 * refusal feedback and the action-set gating; the native icon rendering is
 * exercised in the real-browser tier.
 *
 * @module tests/unit/m7-controls
 */

import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FusionControls, type FusionControlsProps } from '../../packages/client/src/controls.tsx'
import { en } from '../../packages/client/src/locales.ts'

const h = vi.hoisted(() => ({
  lead: { value: null as unknown },
  readiness: { value: { canWrite: true } },
}))

vi.mock('../../packages/client/src/projection.ts', () => ({ useFusionLead: () => h.lead.value }))
vi.mock('../../packages/client/src/connection.ts', () => ({ useFusionReadiness: () => h.readiness.value }))
vi.mock('../../packages/client/src/model-options.tsx', () => ({ SidekickMenuHost: () => null }))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: ({ variant: _variant, size: _size, icon: _icon, ...props }: ComponentProps<'button'> & { variant?: string; size?: string; icon?: ReactNode }) =>
    createElement('button', props),
  Tooltip: ({ children }: { children: ReactNode }) => children,
  IconPauseOutlineRegular: () => null,
  IconPlayOutlineRegular: () => null,
  IconStopFillRegular: () => null,
}))

/** One validated Lead projection with overridable run-control facts. */
function leadView(overrides: Record<string, unknown> = {}): unknown {
  return {
    present: true,
    leadSessionId: 'lead-1',
    pauseRequested: true,
    stopRequested: false,
    sessionArchived: false,
    legalActions: ['pause', 'resume', 'stop'],
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  h.lead.value = leadView()
  h.readiness.value = { canWrite: true }
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

async function mount(execute: FusionControlsProps['execute'], sessionId = 'lead-1'): Promise<void> {
  await act(async () => {
    root.render(createElement(FusionControls, {
      execute,
      sessionId,
      t: (name: keyof typeof en) => en[name],
    } as never))
  })
}

async function clickResume(): Promise<void> {
  const resume = container.querySelector<HTMLButtonElement>('[data-fusion-action="resume"]')
  expect(resume?.disabled).toBe(false)
  await act(async () => resume!.click())
}

it('shows a Resume refusal and waits for a new user action before sending again', async () => {
  const execute = vi.fn<FusionControlsProps['execute']>()
    .mockResolvedValueOnce({ ok: false, text: en.syncingNotice })
    .mockResolvedValueOnce({ ok: true, text: 'collaboration resumed' })
  await mount(execute)

  await clickResume()
  expect(execute.mock.calls).toEqual([['/fusion resume']])
  expect(container.querySelector('[role="status"]')?.textContent).toContain(en.syncingNotice)
  expect(container.querySelector('[data-fusion-action="stop"]')).not.toBeNull()

  await clickResume()
  expect(execute.mock.calls).toEqual([['/fusion resume'], ['/fusion resume']])
  expect(container.querySelector('[role="status"]')).toBeNull()
})

it('reports transport exceptions and clears feedback when changing Lead Session', async () => {
  const execute = vi.fn<FusionControlsProps['execute']>().mockRejectedValueOnce(new Error('transport rejected'))
  await mount(execute)

  await clickResume()
  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion resume')
  expect(container.querySelector('[role="status"]')?.textContent).toBe(en.commandFailed)

  await mount(execute, 'lead-2')
  expect(container.querySelector('[role="status"]')).toBeNull()
})

it('keeps Stop available and ignores an older Resume failure after Stop succeeds', async () => {
  let refuseResume!: (value: { ok: false; text: string }) => void
  const resume = new Promise<{ ok: false; text: string }>(resolve => { refuseResume = resolve })
  const execute = vi.fn<FusionControlsProps['execute']>()
    .mockReturnValueOnce(resume)
    .mockResolvedValueOnce({ ok: true, text: 'collaboration stopped' })
  await mount(execute)

  await clickResume()
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-action="stop"]')!.click())
  await act(async () => refuseResume({ ok: false, text: en.syncingNotice }))

  expect(execute.mock.calls).toEqual([['/fusion resume'], ['/fusion stop']])
  expect(container.querySelector('[role="status"]')).toBeNull()
})

it('submits Pause through the trusted command path and reports a transport exception', async () => {
  const execute = vi.fn<FusionControlsProps['execute']>().mockRejectedValueOnce(new Error('transport rejected'))
  await mount(execute)

  const pause = container.querySelector<HTMLButtonElement>('[data-fusion-action="pause"]')
  expect(pause).not.toBeNull()
  await act(async () => pause!.click())

  expect(execute).toHaveBeenCalledExactlyOnceWith('/fusion pause')
  expect(container.querySelector('[role="status"]')?.textContent).toBe(en.commandFailed)
})

it('renders nothing for a Session without a validated Fusion projection', async () => {
  h.lead.value = null
  await mount(vi.fn())
  expect(container.querySelector('[data-fusion-controls]')).toBeNull()

  h.lead.value = leadView({ present: false })
  await mount(vi.fn())
  expect(container.querySelector('[data-fusion-controls]')).toBeNull()
})

it('offers only the actions the Host admits and refuses them offline', async () => {
  h.lead.value = leadView({ legalActions: ['stop'], stopRequested: true })
  await mount(vi.fn())
  expect(container.querySelector('[data-fusion-action="pause"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="resume"]')).toBeNull()
  expect(container.querySelector('[data-fusion-action="stop"]')).toBeNull()
  expect(container.querySelector('[data-fusion-controls]')?.getAttribute('data-fusion-online')).toBe('true')

  h.readiness.value = { canWrite: false }
  h.lead.value = leadView()
  await mount(vi.fn())
  expect(container.querySelector('[data-fusion-action="resume"]')).toBeNull()
  expect(container.querySelector('[data-fusion-controls]')?.getAttribute('data-fusion-online')).toBe('false')

  h.readiness.value = { canWrite: true }
  h.lead.value = leadView({ sessionArchived: true })
  await mount(vi.fn())
  expect(container.querySelector('[data-fusion-action="resume"]')).toBeNull()
})
