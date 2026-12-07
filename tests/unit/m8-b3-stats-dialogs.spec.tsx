// @vitest-environment jsdom

/** DEC-B3-11 Statistics C over the existing Fusion-owned pill. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { en, zh } from '../../packages/client/src/locales.ts'
import { FusionStatsPillView } from '../../packages/client/src/stats-pill.tsx'
import type { FusionRoleFigures, FusionStatsSnapshot } from '../../packages/client/src/stats.ts'

const t = (name: keyof typeof en) => en[name]
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function figures(overrides: Partial<FusionRoleFigures> = {}): FusionRoleFigures {
  return {
    turns: undefined, steps: undefined, inputTokens: undefined, outputTokens: undefined,
    cacheReadTokens: undefined, cacheWriteTokens: undefined, decodeTokens: undefined, decodeMs: undefined,
    model: null, hasData: false, ...overrides,
  }
}

function snapshot(overrides: Partial<FusionStatsSnapshot> = {}): FusionStatsSnapshot {
  return {
    leadSessionId: 'lead-1',
    lead: figures({
      turns: 2, steps: 5, inputTokens: 100, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 10,
      decodeTokens: 20, decodeMs: 2_000, llmMs: 4_000, toolMs: 1_000, ttftMs: 300, ttftSteps: 3,
      model: 'mock/lead-model', hasData: true,
    }),
    sidekick: figures({
      turns: 3, steps: 7, inputTokens: 200, outputTokens: 40, cacheReadTokens: 60, cacheWriteTokens: 20,
      decodeTokens: 40, decodeMs: 4_000, llmMs: 8_000, toolMs: 2_000, ttftMs: 800, ttftSteps: 4,
      hasData: true,
    }),
    overall: figures({ hasData: true }),
    sidekickModels: ['mock/kick-model'],
    performanceCoverage: {
      lead: { llmMs: true, toolMs: true, ttft: true },
      sidekick: { llmMs: true, toolMs: true, ttft: true },
    },
    roleCoverage: {
      lead: { tokens: true, decode: true },
      sidekick: { tokens: true, decode: true },
    },
    sidekickIdentityCount: 4,
    sidekickSessions: 4,
    models: ['mock/lead-model', 'mock/kick-model'],
    cacheHitRatio: 0.2,
    generationRate: 10,
    coverage: 'complete',
    partial: false,
    missing: { sessions: 0, metrics: [] },
    ...overrides,
  }
}

async function open(): Promise<void> {
  await act(async () => {
    root.render(createElement(FusionStatsPillView, { stats: snapshot(), t }))
  })
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.click() })
}

function dialog(): HTMLElement {
  return document.body.querySelector<HTMLElement>('[data-fusion-stats-dialog]')!
}

function tab(role: 'fusion' | 'lead' | 'sidekick'): HTMLButtonElement {
  return document.getElementById(`fusion-stats-tab-${role}`) as HTMLButtonElement
}

async function pressTabKey(role: 'fusion' | 'lead' | 'sidekick', key: string): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  await act(async () => { tab(role).dispatchEvent(event) })
  return event
}

function expectSelectedTab(role: 'fusion' | 'lead' | 'sidekick'): void {
  const tabs = [...dialog().querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const selected = tab(role)
  expect(tabs.map(node => node.getAttribute('aria-selected'))).toEqual(
    tabs.map(node => node === selected ? 'true' : 'false'),
  )
  expect(tabs.map(node => node.tabIndex)).toEqual(tabs.map(node => node === selected ? 0 : -1))
  expect(document.activeElement).toBe(selected)
  const panels = dialog().querySelectorAll<HTMLElement>('[role="tabpanel"]')
  expect(panels).toHaveLength(1)
  expect(panels[0]!.id).toBe(selected.getAttribute('aria-controls'))
  expect(dialog().getAttribute('data-fusion-stats-scope')).toBe(role)
  expect(dialog().querySelector('[data-fusion-stats-summary]') !== null).toBe(role === 'fusion')
}

function metricText(label: string): string {
  const dt = [...dialog().querySelectorAll('dt')].find(node => node.textContent === label)
  return dt?.parentElement?.textContent ?? ''
}

it('shows only Lead and Sidekick turns, steps, actual models and tokens in the Fusion dialog', async () => {
  await open()
  const fusion = dialog()
  expect(fusion.getAttribute('data-fusion-stats-scope')).toBe('fusion')
  expect(fusion.textContent).toContain('2 turns · 5 steps · 160 tokens · model mock/lead-model')
  expect(fusion.textContent).toContain('3 turns · 7 steps · 320 tokens · model mock/kick-model')
  expect(fusion.textContent).not.toContain(en.cacheHit)
  expect(fusion.textContent).not.toContain(en.rate)
  expect(fusion.textContent).not.toContain('Fusion overall ·')
  expect(fusion.querySelectorAll('[data-fusion-stats-role]')).toHaveLength(2)
})

it('uses the exact localized pill labels and defaults to a role-only Overview with mutually exclusive tabs', async () => {
  for (const [locale, expected] of [[en, 'Fusion - 4 Sidekicks'], [zh, 'Fusion - 4个Sidekick']] as const) {
    await act(async () => {
      root.render(createElement(FusionStatsPillView, { stats: snapshot(), t: (name) => locale[name] }))
    })
    const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
    expect(pill.textContent).toBe(expected)
    await act(async () => { pill.click() })
    const overview = dialog()
    const tabs = [...overview.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs.map(tab => tab.textContent)).toEqual([locale.statsOverview, locale.leadLabel, locale.sidekickLabel])
    expect(tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(tabs.map(tab => tab.tabIndex)).toEqual([0, -1, -1])
    expect(overview.querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
    expect(overview.querySelector('[data-fusion-stats-summary]')?.textContent).toContain(
      locale === en ? '2 turns · 5 steps · 160 tokens · model mock/lead-model' : '2 轮 · 5 步 · 160 Token · 模型 mock/lead-model',
    )
    expect(overview.querySelector('[data-fusion-stats-summary]')?.textContent).toContain(
      locale === en ? '3 turns · 7 steps · 320 tokens · model mock/kick-model' : '3 轮 · 7 步 · 320 Token · 模型 mock/kick-model',
    )
    for (const performance of [locale.statsActivityPerformance, locale.statsTokenUsage, locale.statsLlmTime, locale.statsTtft, locale.rate, locale.cacheHit]) {
      expect(overview.textContent).not.toContain(performance)
    }
    await act(async () => { tabs[1]!.click() })
    expect(dialog().getAttribute('data-fusion-stats-scope')).toBe('lead')
    expect([...dialog().querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(dialog().querySelectorAll('[role="tabpanel"]')).toHaveLength(1)
    expect(dialog().textContent).toContain(locale.statsActivityPerformance)
    expect(dialog().textContent).toContain(locale.statsTokenUsage)
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="fusion"]')!.click() })
    await act(async () => { pill.click() })
  }
})

it('opens current-Lead activity/performance and token usage without Sidekick figures', async () => {
  await open()
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="lead"]')!.click()
  })
  const lead = dialog()
  expect(lead.getAttribute('data-fusion-stats-scope')).toBe('lead')
  expect(lead.textContent).toContain(en.statsActivityPerformance)
  expect(lead.textContent).toContain(en.statsTokenUsage)
  expect(metricText(en.turns)).toContain('2')
  expect(metricText(en.steps)).toContain('5')
  expect(lead.textContent).toContain('4s')
  expect(lead.textContent).toContain('1s')
  expect(lead.textContent).toContain('100ms')
  expect(lead.textContent).toContain('10 tok/s')
  expect(lead.textContent).toContain('160 tokens')
  expect(lead.textContent).toContain('21%')
  expect(lead.textContent).toContain('mock/lead-model')
  expect(lead.textContent).not.toContain('mock/kick-model')
  expect(lead.textContent).not.toContain('320 tokens')
})

it('opens all-historical-Sidekick details independently of the selected Workbench Session', async () => {
  await open()
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="sidekick"]')!.click()
  })
  const sidekick = dialog()
  expect(sidekick.getAttribute('data-fusion-stats-scope')).toBe('sidekick')
  expect(sidekick.textContent).toContain(en.statsActivityPerformance)
  expect(sidekick.textContent).toContain(en.statsTokenUsage)
  expect(metricText(en.turns)).toContain('3')
  expect(metricText(en.steps)).toContain('7')
  expect(sidekick.textContent).toContain('200ms')
  expect(sidekick.textContent).toContain('10 tok/s')
  expect(sidekick.textContent).toContain('320 tokens')
  expect(sidekick.textContent).toContain('21%')
  expect(sidekick.textContent).toContain('mock/kick-model')
  expect(sidekick.textContent).not.toContain('mock/lead-model')
})

it('keeps missing metrics unknown and never derives a rate from a zero duration', async () => {
  await act(async () => {
    root.render(createElement(FusionStatsPillView, {
      stats: snapshot({
        lead: figures({ turns: 0, steps: 0, decodeTokens: 10, decodeMs: 0, hasData: true }),
        sidekick: figures(), sidekickModels: [], coverage: 'partial', partial: true,
        missing: { sessions: 1, metrics: ['turns'] },
      }),
      t,
    }))
  })
  const pill = container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!
  expect(pill.textContent).toContain('Fusion - 4 Sidekicks')
  await act(async () => { pill.click() })
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="lead"]')!.click() })
  expect(metricText(en.turns)).toContain('0')
  expect(dialog().textContent).toContain(en.unavailable)
  expect(dialog().textContent).not.toContain('NaN')
  expect(dialog().textContent).not.toContain('Infinity')
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="fusion"]')!.click() })
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="sidekick"]')!.click() })
  expect(dialog().textContent).toContain(en.unavailable)
  expect(dialog().textContent).not.toContain('0 tok/s')
})

it('does not present partial role sums as complete totals or derived readings', async () => {
  await act(async () => {
    root.render(createElement(FusionStatsPillView, {
      stats: snapshot({
        roleCoverage: {
          lead: { tokens: true, decode: true },
          sidekick: { tokens: false, decode: false },
        },
        performanceCoverage: {
          lead: { llmMs: true, toolMs: true, ttft: true },
          sidekick: { llmMs: false, toolMs: false, ttft: false },
        },
        partial: true,
        missing: { sessions: 1, metrics: ['outputTokens'] },
      }),
      t,
    }))
  })
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.click() })
  const sidekickSummary = document.querySelector('[data-fusion-stats-role="' + en.sidekickLabel + '"]')!
  expect(sidekickSummary.textContent).toContain('3 turns · 7 steps · unavailable · model mock/kick-model')
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="sidekick"]')!.click() })
  expect(dialog().textContent).toContain('Cache read60')
  expect(dialog().textContent).toContain('Totalunavailable')
  expect(dialog().textContent).toContain('cache hitunavailable')
  expect(dialog().textContent).toContain('LLM timeunavailable')
  expect(dialog().textContent).toContain('Avg. first tokenunavailable')
  expect(dialog().textContent).not.toContain('320 tokens')
  expect(dialog().textContent).not.toContain('21%')
  expect(dialog().textContent).not.toContain('10 tok/s')
})

it('formats long model and tool durations in minutes and seconds', async () => {
  await act(async () => {
    root.render(createElement(FusionStatsPillView, {
      stats: snapshot({
        lead: figures({
          turns: 1, steps: 1, decodeTokens: 10, decodeMs: 1_000,
          llmMs: 125_000, toolMs: 61_000, ttftMs: 0, ttftSteps: 0,
          model: 'mock/long-running', hasData: true,
        }),
      }),
      t,
    }))
  })
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.click() })
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="lead"]')!.click() })
  expect(metricText(en.statsLlmTime)).toContain('2m5s')
  expect(metricText(en.statsToolTime)).toContain('1m1s')
})

it('wraps arrow-key navigation in both directions and moves focus to the selected tab', async () => {
  await open()
  const event = await pressTabKey('fusion', 'ArrowRight')
  expect(event.defaultPrevented).toBe(true)
  expectSelectedTab('lead')
  expect(dialog().textContent).toContain(en.statsActivityPerformance)
  await pressTabKey('lead', 'ArrowRight')
  expectSelectedTab('sidekick')
  await pressTabKey('sidekick', 'ArrowRight')
  expectSelectedTab('fusion')
  await pressTabKey('fusion', 'ArrowLeft')
  expectSelectedTab('sidekick')
  await pressTabKey('sidekick', 'ArrowLeft')
  expectSelectedTab('lead')
  await pressTabKey('lead', 'ArrowLeft')
  expectSelectedTab('fusion')
})

it('supports Home and End tab navigation while leaving unrelated keys untouched', async () => {
  await open()
  await act(async () => { tab('fusion').focus() })
  const event = await pressTabKey('fusion', 'End')
  expect(event.defaultPrevented).toBe(true)
  expectSelectedTab('sidekick')
  const home = await pressTabKey('sidekick', 'Home')
  expect(home.defaultPrevented).toBe(true)
  expectSelectedTab('fusion')
  await act(async () => { tab('lead').focus() })
  const unrelated = await pressTabKey('lead', 'ArrowDown')
  expect(unrelated.defaultPrevented).toBe(false)
  expect(dialog().getAttribute('data-fusion-stats-scope')).toBe('fusion')
  expect(document.activeElement).toBe(tab('lead'))
  expect(tab('fusion').getAttribute('aria-selected')).toBe('true')
  await pressTabKey('lead', 'End')
  expectSelectedTab('sidekick')
})

it('keeps only the clicked tab panel mounted and returns from a role through Back', async () => {
  await open()
  const back = dialog().querySelector<HTMLButtonElement>('[data-fusion-stats-back]')
  expect(back).toBeNull()
  await act(async () => { tab('lead').focus(); tab('lead').click() })
  expectSelectedTab('lead')
  expect(dialog().getAttribute('aria-label')).toBe(en.leadLabel)
  expect(dialog().querySelector('[data-fusion-stats-scope-note]')?.textContent).toBe(en.statsLeadScope)
  await act(async () => { dialog().querySelector<HTMLButtonElement>('[data-fusion-stats-back]')!.click() })
  expect(dialog().getAttribute('data-fusion-stats-scope')).toBe('fusion')
  expect(dialog().getAttribute('aria-label')).toBe(en.statsOverall)
  expect(dialog().querySelector('[data-fusion-stats-summary]')).not.toBeNull()
  expect(dialog().querySelector('[role="tabpanel"]')?.id).toBe('fusion-stats-panel-fusion')
  await act(async () => { tab('sidekick').click() })
  expect(dialog().getAttribute('data-fusion-stats-scope')).toBe('sidekick')
  expect(dialog().querySelector('[role="tabpanel"]')?.id).toBe('fusion-stats-panel-sidekick')
  expect(dialog().querySelector('[data-fusion-stats-summary]')).toBeNull()
  expect(dialog().textContent).toContain('mock/kick-model')
  expect(dialog().textContent).not.toContain('mock/lead-model')
})

it('returns to the Fusion scope after dismissal and preserves Escape handling', async () => {
  await open()
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-fusion-stats-open="lead"]')!.click() })
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(document.body.querySelector('[data-fusion-stats-dialog]')).toBeNull()
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-fusion-stats-pill]')!.click() })
  expect(dialog().getAttribute('data-fusion-stats-scope')).toBe('fusion')
})
