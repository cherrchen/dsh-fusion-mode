// @vitest-environment jsdom

/**
 * M8-B FR-Closeout Hero-seat visual mapping.
 *
 * The Fusion chip shadows the shipped `conversation.hero.agentPreset` entry, so
 * it must render the pinned release's own seat language: the agent-preset glyph,
 * the label, the chevron, the two-line (name over description) menu rows and the
 * 28px transparent chip geometry. These tests exercise that markup and the
 * native selection handoff without a browser.
 *
 * @module tests/unit/m8-b3-fr-hero-seat
 */

import { act, type ComponentProps } from 'react'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { en } from '../../packages/client/src/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async () => {
  const React = await import('react')
  const icons = await import('../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx')
  interface MockItem { readonly id: string; readonly label: unknown }
  interface MockMenuProps {
    readonly open: boolean
    readonly anchor: unknown
    readonly items: readonly MockItem[]
    readonly onSelect: (id: string) => void
    readonly onClose: () => void
  }
  const Menu = ({ open, anchor, items, onSelect, onClose }: MockMenuProps) => React.createElement('div', { 'data-mock-menu': '' },
    anchor,
    open
      ? React.createElement('div', { role: 'menu' },
        items.map(item => React.createElement('button', {
          key: item.id, type: 'button', role: 'menuitem', 'data-item': item.id,
          onClick: () => { onSelect(item.id) },
        }, item.label)),
        React.createElement('button', {
          key: '__close', type: 'button', 'data-close-menu': '',
          onClick: () => { onClose() },
        }, 'close'))
      : null)
  return {
    Menu,
    IconAgentPresetOutlineRegular: icons.IconAgentPresetOutlineRegular,
    IconChevronDownOutlineRegular: icons.IconChevronDownOutlineRegular,
    IconUsersOutlineRegular: icons.IconUsersOutlineRegular,
  }
})

import { HeroPreset, type HeroPresetOption } from '../../packages/client/src/components.tsx'

const t = (name: keyof typeof en) => en[name]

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

const ROSTER: readonly HeroPresetOption[] = [
  { id: 'standard', name: 'Standard', description: 'General coding' },
  { id: 'fusion', name: 'Fusion', description: 'Dual-agent collaboration' },
  { id: 'bare' },
  { id: 'fusion-sidekick', name: 'Fusion Sidekick', description: 'Internal role' },
  { id: 'broken', name: 'Broken', broken: 'missing plugin' },
]

function props(overrides: Partial<{
  load: () => Promise<readonly HeroPresetOption[]>
  apply: (sessionId: string, id: string) => Promise<{ ok: boolean; message?: string }>
  projected: string | undefined
  blank: boolean
  main: number
  sessionId: string | undefined
}> = {}): ComponentProps<typeof HeroPreset> {
  const projected = overrides.projected === undefined ? 'standard' : overrides.projected
  return {
    sessionId: (overrides.sessionId === undefined ? 'session-1' : overrides.sessionId) as never,
    load: overrides.load ?? vi.fn(async () => ROSTER),
    apply: overrides.apply ?? vi.fn(async () => ({ ok: true })),
    t,
    useSession: ((select: (value: { blank: boolean }) => unknown) => select({ blank: overrides.blank ?? true })) as never,
    useSessions: ((select: (state: unknown) => unknown) => select({
      byId: {
        'session-1': { projectionValues: projected === undefined ? {} : { agentPreset: projected } },
      },
    })) as never,
    useSessionRetainInfo: ((select: (info: { retainedBy: { mainView: number } }) => unknown) => select({ retainedBy: { mainView: overrides.main ?? 1 } })) as never,
  } as unknown as ComponentProps<typeof HeroPreset>
}

async function render(node: ReturnType<typeof createElement>): Promise<void> {
  await act(async () => { root.render(node) })
  await act(async () => {})
}

it('renders the shipped chip language and a name-over-description menu', async () => {
  const load = vi.fn(async () => ROSTER)
  await render(createElement(HeroPreset, props({ load })))

  const chip = container.querySelector<HTMLButtonElement>('[data-fusion-hero-preset]')!
  expect(chip.className).toBe('fusion-hero-seat')
  expect(chip.getAttribute('aria-haspopup')).toBe('menu')
  expect(chip.getAttribute('aria-expanded')).toBe('false')
  expect(chip.getAttribute('title')).toBe(en.heroSeatHint)
  expect(chip.querySelectorAll('svg')).toHaveLength(2)
  expect(chip.querySelector('.fusion-hero-seat-icon')).not.toBeNull()
  expect(chip.querySelector('.fusion-hero-seat-label')?.textContent).toBe('Standard')
  expect(chip.querySelector('.fusion-hero-seat-chevron')).not.toBeNull()
  expect(chip.textContent).not.toContain('Fusion')
  const styles = container.querySelector('style')?.textContent ?? ''
  expect(styles).toContain('.fusion-hero-seat{')
  expect(styles).toContain('font-size:13px')
  expect(styles).toContain('min-height:28px')
  expect(load).toHaveBeenCalledTimes(1)

  await act(async () => chip.click())
  expect(chip.getAttribute('aria-expanded')).toBe('true')
  const items = [...document.querySelectorAll('[role=menuitem]')]
  expect(items.map(item => item.getAttribute('data-item'))).toEqual(['standard', 'fusion', 'bare'])
  expect(items[0]!.querySelector('.fusion-hero-item-name')?.textContent).toBe('Standard')
  expect(items[0]!.querySelector('.fusion-hero-item-desc')?.textContent).toBe('General coding')
  expect(items[2]!.querySelector('.fusion-hero-item-name')?.textContent).toBe('bare')
  expect(items[2]!.querySelector('.fusion-hero-item-desc')?.textContent).toBe(en.heroNoDescription)

  await act(async () => { document.querySelector<HTMLButtonElement>('[data-close-menu]')!.click() })
  expect(chip.getAttribute('aria-expanded')).toBe('false')
})

it('stages the native preset selection and reports a refused application', async () => {
  const apply = vi.fn()
    .mockResolvedValueOnce({ ok: false, message: 'refused by the host' })
    .mockResolvedValueOnce({ ok: false })
  await render(createElement(HeroPreset, props({ apply })))
  const chip = container.querySelector<HTMLButtonElement>('[data-fusion-hero-preset]')!
  await act(async () => chip.click())
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-item="fusion"]')!.click() })
  expect(apply).toHaveBeenCalledWith('session-1', 'fusion')
  expect(chip.getAttribute('aria-expanded')).toBe('false')
  expect(chip.disabled).toBe(true)
  expect(container.querySelector('[data-fusion-hero-error]')?.textContent).toBe('refused by the host')

  await act(async () => root.unmount())
  container.innerHTML = ''
  root = createRoot(container)
  await render(createElement(HeroPreset, props({ apply: vi.fn().mockResolvedValue({ ok: false }) })))
  const retried = container.querySelector<HTMLButtonElement>('[data-fusion-hero-preset]')!
  await act(async () => retried.click())
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-item="bare"]')!.click() })
  expect(container.querySelector('[data-fusion-hero-error]')?.textContent).toBe(en.commandFailed)
})

it('keeps the chip out of the Hero until the roster is ready and outside the main view', async () => {
  await render(createElement(HeroPreset, props({ load: vi.fn(async () => []) })))
  expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
  expect(container.querySelector('style')).not.toBeNull()

  await render(createElement(HeroPreset, props({ main: 0 })))
  expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
})

it('surfaces a roster failure without inventing a selection', async () => {
  await render(createElement(HeroPreset, props({ load: vi.fn(async () => { throw new Error('roster unavailable') }) })))
  expect(container.querySelector('[data-fusion-hero-preset]')).toBeNull()
  expect(container.querySelector('[data-fusion-hero-error]')?.textContent).toBe('roster unavailable')
})
