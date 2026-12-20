/**
 * Coverage for the A-03 visual baseline runner: both compositions, the
 * discovery plan default, the packed install path, every cleanup check and the
 * failure exit status.
 *
 * The host, managed browser and child-driver boundaries are injected; the
 * runner's real planning, overlay, evidence writing and check aggregation run
 * in-process. Evidence is written under a unique variant directory and
 * removed after each case.
 *
 * @module tests/engineering/m8e-eng-browser-a03-visual
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLink } from '../fixtures/link.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const CLIENT = '../../scripts/e2e/a03-visual-baseline.mjs'

const state = vi.hoisted(() => ({
  host: { url: 'http://127.0.0.1:3456/?token=t', log: () => '' } as { url: string; log: () => string },
  hostOptions: [] as any[],
  driveCode: 0,
  browserReport: { ok: true, summary: 'browser clean' } as Record<string, unknown>,
  stopReport: { ok: true, summary: 'host clean' } as Record<string, unknown>,
  shutdownResult: { ok: true, reports: [{ summary: 'browser clean' }], terminated: [], reaped: [] },
  packed: { sha256: 'f'.repeat(64), bytes: 10, members: ['a', 'b'], code: 0 },
  packedCalls: [] as any[],
  childCalls: [] as any[],
  signalInstalled: 0,
  hostError: null as Error | null,
}))

vi.mock('../../scripts/e2e/browser.mjs', () => ({
  createRunContext: () => ({
    installSignalHandlers: () => { state.signalInstalled += 1 },
    startHost: async (options: unknown) => {
      state.hostOptions.push(options)
      if (state.hostError !== null) throw state.hostError
      return state.host
    },
    launchBrowser: async () => ({ dispose: async () => state.browserReport }),
    envForBrowser: () => ({ ATTACHED: '1' }),
    stopHost: async () => state.stopReport,
    shutdown: async () => state.shutdownResult,
  }),
  describeCleanupFailure: (report: any, label: string) => (report?.ok === true ? null : 'cleanup failed: ' + label),
  runChildProcess: async (_context: unknown, options: any) => {
    state.childCalls.push(options)
    return { code: state.driveCode, signal: null }
  },
}))

vi.mock('../../scripts/e2e/packed.mjs', () => ({
  installPackedPlugin: async (input: any) => {
    state.packedCalls.push(input)
    return state.packed
  },
}))

class ExitSignal {
  constructor(readonly code: number) {}
}

let variantCounter = 0
let variant = ''

beforeEach(() => {
  variantCounter += 1
  variant = 'wg05b-' + String(process.pid) + '-' + String(variantCounter)
  state.host = { url: 'http://127.0.0.1:3456/?token=t', log: () => '' }
  state.hostOptions.length = 0
  state.driveCode = 0
  state.browserReport = { ok: true, summary: 'browser clean' }
  state.stopReport = { ok: true, summary: 'host clean' }
  state.shutdownResult = { ok: true, reports: [{ summary: 'browser clean' }], terminated: [], reaped: [] }
  state.packed = { sha256: 'f'.repeat(64), bytes: 10, members: ['a', 'b'], code: 0 }
  state.packedCalls.length = 0
  state.childCalls.length = 0
  state.signalInstalled = 0
  state.hostError = null
  delete process.env.A03_LOCALE
})

afterEach(() => {
  const root = join(REPO, 'evidence', 'm8-a', 'native-ui')
  if (existsSync(root)) {
    for (const run of ['native', 'fusion']) {
      const dir = join(root, run + '-' + variant)
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    }
    // Leave no empty evidence root behind unless real evidence already lives there.
    if (readdirSync(root).length === 0) rmSync(root, { recursive: true, force: true })
  }
  for (const run of ['native', 'fusion']) {
    rmSync(join(tmpdir(), 'fusion-a03-' + run + '-home-' + String(process.pid)), { recursive: true, force: true })
  }
  delete process.env.A03_VARIANT
  delete process.env.A03_LOCALE
  vi.restoreAllMocks()
})

/** Run the visual baseline program with mocked process exit. */
async function runVisual(args: string[], options: { locale?: string; capture?: boolean; variant?: boolean } = {}) {
  if (options.variant === false) delete process.env.A03_VARIANT
  else process.env.A03_VARIANT = variant
  if (options.locale !== undefined) process.env.A03_LOCALE = options.locale
  if (options.capture === true) {
    const home = join(tmpdir(), 'fusion-a03-' + String(args[0]) + '-home-' + String(process.pid))
    mkdirSync(home, { recursive: true })
    writeFileSync(join(home, 'capture.jsonl'), '{"event":"captured"}\n')
  }
  const original = process.argv
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(process, 'exit').mockImplementation(((code?: number | string | null) => {
    throw new ExitSignal(Number(code ?? 0))
  }) as typeof process.exit)
  process.argv = ['node', 'a03-visual-baseline.mjs', ...args]
  vi.resetModules()
  let exit: ExitSignal | null = null
  try {
    await import(CLIENT)
  } catch (thrown) {
    if (!(thrown instanceof ExitSignal)) throw thrown
    exit = thrown
  } finally {
    process.argv = original
  }
  return { exit, lines: log.mock.calls.map(call => String(call[0])) }
}

describe('a03 visual baseline', () => {
  it('runs the native discovery plan and passes every check', async () => {
    const run = await runVisual(['native'], { capture: true })
    expect(run.exit?.code).toBe(0)
    expect(run.lines.join('\n')).toContain('checks passed; evidence in')
    expect(state.signalInstalled).toBe(1)
    expect(state.hostOptions[0].args).toContain('--no-open')
    expect(state.childCalls[0].args.join(' ')).toContain('drive-a03.mjs')
    expect(state.packedCalls).toEqual([])
    // The scripted provider composition is written for the native run.
    const home = join(tmpdir(), 'fusion-a03-native-home-' + String(process.pid))
    expect(JSON.parse(readFileSync(join(home, 'script.json'), 'utf8'))[0].tool.name).toBe('todo_write')
    const overlay = readFileSync(join(home, 'overlay.yml'), 'utf8')
    expect(overlay).toContain('default: standard')
    const out = join(REPO, 'evidence', 'm8-a', 'native-ui', 'native-' + variant)
    expect(existsSync(join(out, 'capture.jsonl'))).toBe(true)
    expect(JSON.parse(readFileSync(join(out, 'run.json'), 'utf8')).checks).toBeGreaterThan(0)
  })

  it('runs the fusion composition through the packed install and locale override', async () => {
    const run = await runVisual(['fusion', 'fusionWalk'], { locale: 'zh-CN' })
    expect(run.exit?.code).toBe(0)
    expect(state.packedCalls).toEqual([{ profile: 'web', home: join(tmpdir(), 'fusion-a03-fusion-home-' + String(process.pid)), evidence: join(REPO, 'evidence', 'm8-a', 'native-ui', 'fusion-' + variant) }])
    const home = join(tmpdir(), 'fusion-a03-fusion-home-' + String(process.pid))
    expect(JSON.parse(readFileSync(join(home, 'script.json'), 'utf8'))[0].tool.name).toBe('m6_approval_probe')
    const overlay = readFileSync(join(home, 'overlay.yml'), 'utf8')
    expect(overlay).toContain('default: fusion')
    expect(overlay).toContain('fusion-probe:')
  })

  it('aggregates failed cleanup and driver checks into exit code 1', async () => {
    state.host = { url: 'https://foreign.example/?token=t', log: () => 'did not activate: extra' }
    state.driveCode = 3
    state.browserReport = { ok: false, summary: 'residual' }
    state.stopReport = { ok: false, summary: 'host residual' }
    state.shutdownResult = { ok: false, reports: [{ summary: 'residual' }], terminated: [], reaped: [] }
    state.packed = { sha256: 'a'.repeat(64), bytes: 5, members: ['a'], code: 1 }
    const run = await runVisual(['fusion', 'capture'])
    expect(run.exit?.code).toBe(1)
    expect(run.lines.join('\n')).toContain('check(s) failed; evidence in')
    const out = join(REPO, 'evidence', 'm8-a', 'native-ui', 'fusion-' + variant)
    const record = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8'))
    expect(record.failures.map((failure: any) => failure.label)).toEqual(expect.arrayContaining([
      'the packed artifact installed through the real plugin-add path',
      'the real Web Host serves a tokenized client URL',
      'the composition activates without "did not activate"',
      'the capture driver completed',
      'the managed browser released every owned process and profile',
      'the Web Host process, port and temporary state were released',
      'the browser run released every owned Chrome process and profile',
    ]))
  })

  it('keeps the unsuffixed run directory when no variant is supplied', async (context) => {
    const evidenceRoot = join(REPO, 'evidence', 'm8-a', 'native-ui')
    // Redirecting through a symlink keeps the repository evidence tree free of
    // test output; a pre-existing real evidence directory is left untouched.
    if (existsSync(evidenceRoot)) {
      context.skip()
      return
    }
    const temp = mkdtempSync(join(tmpdir(), 'a03-evidence-'))
    mkdirSync(join(REPO, 'evidence', 'm8-a'), { recursive: true })
    makeLink(temp, evidenceRoot)
    try {
      const run = await runVisual(['native'], { variant: false })
      expect(run.exit?.code).toBe(0)
      expect(existsSync(join(temp, 'native', 'run.json'))).toBe(true)
    } finally {
      rmSync(evidenceRoot, { recursive: false, force: true })
      rmSync(temp, { recursive: true, force: true })
    }
  })

  it('propagates a Host start failure while still writing the final evidence', async () => {
    state.hostError = new Error('host spawn failed')
    await expect(runVisual(['native'])).rejects.toThrow('host spawn failed')
    const out = join(REPO, 'evidence', 'm8-a', 'native-ui', 'native-' + variant)
    expect(existsSync(join(out, 'run.json'))).toBe(true)
  })

  it('rejects an unknown composition before doing any work', async () => {
    await expect(runVisual(['other'])).rejects.toThrow('usage: a03-visual-baseline.mjs <native|fusion> [planName]')
    expect(state.hostOptions).toEqual([])
  })

  it('rejects an unknown plan name', async () => {
    await expect(runVisual(['native', 'no-such-plan'])).rejects.toThrow('unknown plan: no-such-plan')
  })
})
