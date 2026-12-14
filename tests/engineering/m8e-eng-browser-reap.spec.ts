/**
 * Coverage for the `reap-browsers.mjs` command entry point: argument shape,
 * help, unknown arguments, the JSON summary and the failure exit status.
 *
 * The reaper itself is the real production implementation; this spec isolates
 * the CLI contract around it with an injected summary result.
 *
 * @module tests/engineering/m8e-eng-browser-reap
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  result: { ok: true } as Record<string, unknown>,
}))

vi.mock('../../scripts/e2e/browser.mjs', () => ({
  reapStaleBrowserRuns: async (options: Record<string, unknown>) => {
    state.calls.push(options)
    return state.result
  },
}))

const CLIENT = '../../scripts/e2e/reap-browsers.mjs'

class ExitSignal {
  constructor(readonly code: number) {}
}

afterEach(() => {
  state.calls.length = 0
  state.result = { ok: true }
  vi.restoreAllMocks()
  process.exitCode = undefined
})

/** Run the CLI in-process with one argv tail and mocked process exit. */
async function runCli(args: string[]) {
  const originalArgv = process.argv
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(process, 'exit').mockImplementation(((code?: number | string | null) => {
    throw new ExitSignal(Number(code ?? 0))
  }) as typeof process.exit)
  process.argv = ['node', 'reap-browsers', ...args]
  vi.resetModules()
  let exit: ExitSignal | null = null
  try {
    await import(CLIENT)
  } catch (thrown) {
    if (!(thrown instanceof ExitSignal)) throw thrown
    exit = thrown
  } finally {
    process.argv = originalArgv
  }
  return {
    exit,
    exitCode: process.exitCode,
    logs: log.mock.calls.map(call => String(call[0])),
    errors: error.mock.calls.map(call => String(call[0])),
  }
}

describe('reap-browsers CLI', () => {
  it('uses the documented defaults when no argument is supplied', async () => {
    const run = await runCli([])
    expect(run.exit).toBeNull()
    expect(state.calls).toEqual([{ registryRoot: undefined, maxAgeMs: 10 * 60 * 1000, force: false }])
    expect(JSON.parse(run.logs.join('\n'))).toEqual({ ok: true })
    expect(run.exitCode).toBeUndefined()
  })

  it('parses the root, age and force flags', async () => {
    const run = await runCli(['--root', '/tmp/registry', '--max-age-ms', '0', '--all'])
    expect(run.exit).toBeNull()
    expect(state.calls).toEqual([{ registryRoot: '/tmp/registry', maxAgeMs: 0, force: true }])
  })

  it('prints usage and exits 0 for help', async () => {
    await expect(runCli(['--help'])).resolves.toMatchObject({ exit: new ExitSignal(0) })
    const short = await runCli(['-h'])
    expect(short.exit?.code).toBe(0)
    expect(short.logs.join('\n')).toContain('usage: node scripts/e2e/reap-browsers.mjs')
    expect(state.calls).toEqual([])
  })

  it('rejects an unknown argument with exit code 2', async () => {
    const run = await runCli(['--bogus'])
    expect(run.exit?.code).toBe(2)
    expect(run.errors.join('\n')).toContain('unknown argument: --bogus')
    expect(state.calls).toEqual([])
  })

  it('sets exit code 1 when the summary is not ok', async () => {
    state.result = { ok: false, unverified: [{ runId: 'x' }] }
    const run = await runCli(['--root', '/tmp/registry'])
    expect(run.exit).toBeNull()
    expect(run.exitCode).toBe(1)
    expect(JSON.parse(run.logs.join('\n'))).toEqual({ ok: false, unverified: [{ runId: 'x' }] })
  })
})
