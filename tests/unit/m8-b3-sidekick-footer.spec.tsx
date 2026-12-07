// @vitest-environment jsdom

/** Selected-Sidekick footer behavior and rc.5 display-formula parity. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { en, zh } from '../../packages/client/src/locales.ts'
import { footerCacheHit, footerOccupancy, footerRate, SidekickFooter } from '../../packages/client/src/sidekick-footer.tsx'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Tooltip: ({ children }: { readonly children?: React.ReactNode }) => children,
  IconDatabaseOutlineRegular: () => null,
  IconGaugeOutlineRegular: () => null,
}))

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
})

it('matches rc.5 context, cache and decode-rate display formulas', () => {
  expect(footerOccupancy(undefined)).toBeNull()
  expect(footerOccupancy({ pressureTokens: 32_000 })).toBeNull()
  expect(footerOccupancy({ pressureTokens: 32_000, contextWindow: 128_000 })).toEqual({ percent: 25, usedTokens: 32_000, contextWindow: 128_000 })
  expect(footerOccupancy({ pressureTokens: 32_000, projectedTokens: 3_000, contextWindow: 128_000 })?.percent).toBe(2)
  expect(footerOccupancy({ pressureTokens: 200, contextWindow: 100 })?.percent).toBe(100)
  expect(footerCacheHit(0, 0)).toBeNull()
  expect(footerCacheHit(0, 10)).toBe('0%')
  expect(footerCacheHit(10, 10)).toBe('100%')
  expect(footerCacheHit(999_999, 1_000_000)).toBe('99.9%')
  expect(footerRate(0, 0)).toBeNull()
  expect(footerRate(1, -1)).toBeNull()
  expect(footerRate(-1, 1_000)).toBe('0')
  expect(footerRate(9, 1_000)).toBe('9')
  expect(footerRate(95, 10_000)).toBe('9.5')
  expect(footerRate(100, 1_000)).toBe('100')
})

it('reads only the bound Sidekick projections and opens read-only native-style dialogs', async () => {
  const values: Record<string, unknown> = {
    sessionStats: { turns: 2, steps: 4, llmMs: 1_200, toolMs: 800, ttftMs: 300, ttftSteps: 2, decodeMs: 2_000, decodeTokens: 40 },
    tokenUsage: { uncachedInputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 5 },
    contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
    contextBreakdown: { systemTokens: 10, toolsTokens: 10, messageTokens: 20 },
  }
  const useProjection = vi.fn((key: string) => values[key])
  await act(async () => root.render(createElement(SidekickFooter, { useProjection, t })))
  expect(useProjection.mock.calls.map(call => call[0])).toEqual(['sessionStats', 'tokenUsage', 'contextPressure', 'contextBreakdown'])
  expect(container.querySelector('[data-fusion-footer-stat="activity"]')?.textContent).toContain('2 turns · 4 steps')
  expect(container.querySelector('[data-fusion-footer-stat="usage"]')?.textContent).toContain('65 tokens')
  expect(container.querySelector('[data-fusion-footer-stat="usage"]')?.textContent).toContain('67%')
  expect(container.querySelector('[data-fusion-footer-stat="context"]')?.textContent).toContain('25%')
  expect(container.querySelector('textarea, [contenteditable="true"]')).toBeNull()
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="activity"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.statsLlmTime)
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('150ms')
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="context"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.contextSystem)
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.contextMessages)
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="usage"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('67%')
})

it('closes on repeated activation and outside input, and reconciles changed projections', async () => {
  const values: Record<string, unknown> = {
    sessionStats: { turns: 1, steps: 2, llmMs: 65_000, toolMs: 0, ttftMs: 0, ttftSteps: 0, decodeMs: 0, decodeTokens: 0 },
    tokenUsage: { uncachedInputTokens: 0, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
    contextPressure: { pressureTokens: 50, contextWindow: 100 },
  }
  const useProjection = vi.fn((key: string) => values[key])
  const view = () => createElement(SidekickFooter, { useProjection, t })
  await act(async () => root.render(view()))
  const activity = container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="activity"]')!
  await act(async () => activity.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('1m5s')
  await act(async () => activity.click())
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => activity.click())
  await act(async () => document.body.querySelector('[role="dialog"]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
  expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  await act(async () => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  const usage = container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="usage"]')!
  await act(async () => usage.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.statsCacheRead)
  await act(async () => usage.click())
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => activity.click())
  values.sessionStats = undefined
  values.contextPressure = undefined
  await act(async () => root.render(view()))
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.unavailable)
  await act(async () => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
  values.sessionStats = { turns: 1, steps: 2, llmMs: 65_000, toolMs: 0, ttftMs: 0, ttftSteps: 0, decodeMs: 0, decodeTokens: 0 }
  values.contextPressure = { pressureTokens: 50, contextWindow: 100 }
  await act(async () => root.render(view()))
  await act(async () => usage.click())
  values.tokenUsage = undefined
  await act(async () => root.render(view()))
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.unavailable)
  await act(async () => usage.click())
  values.tokenUsage = { uncachedInputTokens: 0, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }
  await act(async () => root.render(view()))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="context"]')!.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="context"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="context"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).not.toContain(en.contextSystem)
  values.contextPressure = undefined
  await act(async () => root.render(view()))
  expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  values.contextPressure = { pressureTokens: 50, contextWindow: 100 }
  values.contextBreakdown = { systemTokens: 0, toolsTokens: 0, messageTokens: 0 }
  await act(async () => root.render(view()))
  await act(async () => container.querySelector<HTMLButtonElement>('[data-fusion-footer-stat="context"]')!.click())
  expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(en.contextSystem)
  values.sessionStats = { turns: 0, steps: 0, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0, decodeMs: 0, decodeTokens: 0 }
  values.tokenUsage = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
  await act(async () => root.render(view()))
  expect(container.querySelector('[data-fusion-footer-stat="activity"]')).toBeNull()
  expect(container.querySelector('[data-fusion-footer-stat="usage"]')).toBeNull()
})

it('keeps missing counters unknown and omits unavailable context', async () => {
  const useProjection = vi.fn(() => undefined)
  await act(async () => root.render(createElement(SidekickFooter, { useProjection, t })))
  expect(container.querySelector('[data-fusion-footer-stat="activity"]')).toBeNull()
  expect(container.querySelector('[data-fusion-footer-stat="usage"]')).toBeNull()
  expect(container.querySelector('[data-fusion-footer-stat="context"]')).toBeNull()
  expect(zh.contextUsed).toBe('上下文已用')
})
