/**
 * Coverage for the A-03 capture driver: every plan step action, both ready
 * paths, the target builders, optional step failures and the fatal failure.
 *
 * The managed browser boundary is replaced by an in-process page double; the
 * driver itself runs as the real top-level program, including its file output.
 *
 * @module tests/engineering/m8e-eng-browser-drive-a03
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
/** Throw one deliberately non-Error value for fault injection. */
function throwLiteral(value: unknown): never {
  throw value
}


const state = vi.hoisted(() => ({
  clickRect: { x: 10, y: 20, w: 30, h: 40 } as null | { x: number; y: number; w: number; h: number },
  hoverRect: { x: 5, y: 6 } as null | { x: number; y: number },
  calls: [] as Array<{ method: string; params: any }>,
  screenshots: [] as string[],
  evaluateCalls: [] as string[],
  waitCalls: [] as Array<{ expression: string; label: string; timeoutMs?: number }>,
  connected: false,
  failSend: null as string | null,
  failWait: null as string | null,
}))

/** One page-level CDP double used by the driver. */
const session = {
  send: async (method: string, params: any = {}) => {
    state.calls.push({ method, params })
    if (state.failSend === method) throw new Error('send failed: ' + method)
    return {}
  },
  evaluate: async (expression: string) => {
    state.evaluateCalls.push(expression)
    if (expression.includes('const describe')) {
      return { url: 'http://x/?token=...', bodyText: 'body', viewport: { width: 1, height: 1 }, theme: 'dark', nodes: [{ tag: 'button' }, { tag: 'input' }] }
    }
    if (expression.includes('throw-string')) throwLiteral('string failure')
    if (expression.includes('el.focus()')) return true
    if (expression.includes('el.scrollIntoView')) {
      if (expression.includes('sel-missing') || expression.includes('aria-missing')) return null
      if (expression.includes('sel-zero')) return { x: 0, y: 0, w: 0, h: 0 }
      return state.clickRect
    }
    if (expression.includes('const b = el.getBoundingClientRect(); return { x')) {
      if (expression.includes('hover-missing')) return null
      return state.hoverRect
    }
    return 42
  },
  waitFor: async (expression: string, label: string, timeoutMs?: number) => {
    state.waitCalls.push({ expression, label, timeoutMs })
    if (state.failWait !== null && label === state.failWait) throw new Error('wait failed: ' + label)
  },
  screenshot: async (path: string) => { state.screenshots.push(path) },
}

vi.mock('../../scripts/e2e/browser.mjs', () => ({
  withManagedBrowser: async (_options: unknown, main: (browser: unknown) => Promise<unknown>) => {
    state.connected = true
    return await main({ connectPage: async () => session })
  },
}))

const CLIENT = '../../scripts/e2e/drive-a03.mjs'
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drive-a03-'))
  state.clickRect = { x: 10, y: 20, w: 30, h: 40 }
  state.hoverRect = { x: 5, y: 6 }
  state.calls.length = 0
  state.screenshots.length = 0
  state.evaluateCalls.length = 0
  state.waitCalls.length = 0
  state.connected = false
  state.failSend = null
  state.failWait = null
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.resetModules()
})

/** Run the driver program with one plan file. */
async function runDriver(plan: Record<string, unknown> | null, argv?: string[]) {
  const outDir = join(dir, 'out')
  const planPath = join(dir, 'plan.json')
  if (plan !== null) writeFileSync(planPath, JSON.stringify(plan))
  const original = process.argv
  process.argv = ['node', 'drive-a03.mjs', ...(argv ?? ['http://127.0.0.1:9999/?token=t', outDir, planPath])]
  vi.resetModules()
  try {
    await import(CLIENT)
  } finally {
    process.argv = original
  }
  return outDir
}

describe('drive-a03 plan execution', () => {
  it('runs every supported action, target builder and optional-failure path', async () => {
    const plan = {
      run: 'native',
      locale: 'zh-CN',
      viewport: { width: 800, height: 600 },
      readyText: 'Ready',
      settleMs: 1,
      steps: [
        { id: 'shot', do: 'shot', note: 'a note' },
        { id: 'click-text', do: 'click', text: 'Continue', settle: 1 },
        { id: 'click-text-partial', do: 'click', text: 'Cont', partial: true, within: '[role=menu]', settle: 1 },
        { id: 'click-expr', do: 'click', expr: 'document.querySelector("go")', settle: 1 },
        { id: 'click-sel', do: 'click', sel: '#go', settle: 1 },
        { id: 'click-aria', do: 'click', aria: 'Send "now"', settle: 1 },
        { id: 'click-aria-prefix', do: 'click', ariaStartsWith: 'Send', settle: 1 },
        { id: 'click-missing', do: 'click', sel: 'sel-missing', settle: 1 },
        { id: 'click-zero', do: 'click', sel: 'sel-zero', settle: 1, optional: true },
        { id: 'type-focused', do: 'type', text: 'hi', perCharMs: 1, settle: 1 },
        { id: 'type-sel', do: 'type', sel: '#field', text: 'x', settle: 1 },
        { id: 'key', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 1 },
        { id: 'hover', do: 'hover', sel: '#hover', settle: 1 },
        { id: 'hover-missing', do: 'hover', sel: 'hover-missing', settle: 1 },
        { id: 'wait-expr', do: 'wait', expr: 'true', timeout: 100 },
        { id: 'wait-sleep', do: 'wait', ms: 1 },
        { id: 'eval', do: 'eval', expr: '6 * 7' },
        { id: 'dump', do: 'dump', name: 'inventory' },
        { id: 'theme', do: 'theme', value: 'dark', settle: 1 },
        { id: 'viewport', do: 'viewport', width: 900, height: 700, settle: 1 },
        { id: 'unknown-optional', do: 'mystery', optional: true },
        { id: 'click-no-target', do: 'click', optional: true },
        { id: 'shot-default-settle', do: 'shot' },
        { id: 'click-default', do: 'click', sel: '#go' },
        { id: 'type-default', do: 'type', text: 'z' },
        { id: 'key-default', do: 'key', key: 'Tab' },
        { id: 'hover-default', do: 'hover', sel: '#hover' },
        { id: 'wait-default', do: 'wait' },
        { id: 'dump-default', do: 'dump' },
        { id: 'theme-default', do: 'theme', value: 'light' },
        { id: 'viewport-default', do: 'viewport', width: 640, height: 480 },
        { id: 'throw-string', do: 'eval', expr: 'throw-string', optional: true },
      ],
    }
    const outDir = await runDriver(plan)
    expect(state.connected).toBe(true)
    expect(state.screenshots).toHaveLength(2)
    const observations = JSON.parse(readFileSync(join(outDir, 'observations-native.json'), 'utf8'))
    expect(observations.shots).toEqual([
      { id: 'shot', file: join(outDir, 'shot.png'), note: 'a note' },
      { id: 'shot-default-settle', file: join(outDir, 'shot-default-settle.png'), note: null },
    ])
    const byId = new Map(observations.observations.map((entry: any) => [entry.id, entry]))
    expect(byId.get('click-text')).toMatchObject({ clicked: true })
    expect(byId.get('click-missing')).toMatchObject({ clicked: false })
    expect(byId.get('click-zero')).toMatchObject({ clicked: false })
    expect(byId.get('eval')).toMatchObject({ value: 42 })
    expect(byId.get('dump')).toMatchObject({ nodeCount: 2, theme: 'dark' })
    expect(byId.get('theme')).toMatchObject({ theme: 'dark' })
    expect(byId.get('unknown-optional')).toMatchObject({ error: 'unknown step action: mystery' })
    expect(byId.get('click-no-target')).toMatchObject({ error: 'a step target needs sel, aria or ariaStartsWith' })
    expect(byId.get('throw-string')).toMatchObject({ error: 'string failure' })
    // The locale composition enables the network override.
    const methods = state.calls.map(call => call.method)
    expect(methods).toContain('Emulation.setLocaleOverride')
    expect(methods).toContain('Network.setUserAgentOverride')
    expect(existsSync(join(outDir, 'inventory-inventory.json'))).toBe(true)
    expect(existsSync(join(outDir, 'inventory-native-final.json'))).toBe(true)
  })

  it('uses the default viewport, default settle and the generic ready wait when no plan fields are present', async () => {
    const outDir = await runDriver({
      run: 'native',
      steps: [{ id: 'shot', do: 'shot' }],
    })
    const metrics = state.calls.find(call => call.method === 'Emulation.setDeviceMetricsOverride')
    expect(metrics?.params).toMatchObject({ width: 1440, height: 1000 })
    expect(state.waitCalls.map(call => call.label)).toEqual([
      'the Web client shell',
      'the client shell content',
      'the client interactive shell',
    ])
    expect(existsSync(join(outDir, 'observations-native.json'))).toBe(true)
  })

  it('rejects a non-optional step failure with its step identity', async () => {
    state.failWait = 'fatal-wait'
    await expect(runDriver({
      run: 'native',
      readyText: 'ready',
      steps: [{ id: 'fatal-wait', do: 'wait', expr: 'true' }],
    })).rejects.toThrow('step fatal-wait failed: wait failed: fatal-wait')
  })

  it('rejects the invocation when an argument is missing', async () => {
    await expect(runDriver(null, ['http://127.0.0.1:1'])).rejects.toThrow('usage: drive-a03.mjs <url> <outDir> <plan.json>')
  })

  it('rejects a plan file that is not valid JSON', async () => {
    const outDir = join(dir, 'out')
    const planPath = join(dir, 'broken.json')
    writeFileSync(planPath, '{')
    const original = process.argv
    process.argv = ['node', 'drive-a03.mjs', 'http://127.0.0.1:1', outDir, planPath]
    vi.resetModules()
    try {
      await expect(import(CLIENT)).rejects.toThrow(SyntaxError)
    } finally {
      process.argv = original
    }
  })
})
