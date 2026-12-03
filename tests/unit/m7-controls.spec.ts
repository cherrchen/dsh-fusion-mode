// @vitest-environment jsdom

import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FusionControls, type FusionControlsProps } from '../../packages/client/src/controls.tsx'
import { en } from '../../packages/client/src/locales.ts'

vi.mock('../../packages/client/src/projection.ts', () => ({
  useFusionLead: (_sessions: unknown, sessionId: string) => ({
    present: true,
    leadSessionId: sessionId,
    pauseRequested: true,
    sessionArchived: false,
    legalActions: ['resume', 'stop'],
  }),
}))
vi.mock('../../packages/client/src/connection.ts', () => ({
  useFusionReadiness: () => ({ canWrite: true }),
}))
vi.mock('../../packages/client/src/control.tsx', () => ({ FusionModelMenu: () => null }))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: ({ variant: _variant, size: _size, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) =>
    createElement('button', props),
  Tooltip: ({ children }: { children: ReactNode }) => children,
}))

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

async function mount(execute: FusionControlsProps['execute'], sessionId = 'lead-1') {
  await act(async () => {
    root.render(createElement(FusionControls, {
      execute,
      sessionId,
      t: (name: keyof typeof en) => en[name],
    } as FusionControlsProps))
  })
}

async function clickResume() {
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
