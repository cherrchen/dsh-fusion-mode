import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The scenario launcher is a top-level script: importing it executes the
 * launcher body. These cases import fresh instances with a stubbed child
 * process so every argument-validation and exit-forwarding branch runs
 * in-process, without starting a real scenario.
 */
const launcher = '../../scripts/e2e/with-scenario.mjs'

type SpawnResult = { error?: Error; signal?: NodeJS.Signals | null; status?: number | null }

async function runLauncher(argv: string[], result?: SpawnResult, options: { killThrows?: boolean } = {}) {
  const spawnSync = vi.fn(() => result ?? { status: 0, signal: null })
  const kill = vi.spyOn(process, 'kill').mockImplementation(((_pid: number, _signal: string) => {
    if (options.killThrows === true) throw new Error('kill failed')
    return true
  }) as typeof process.kill)
  const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error('EXIT:' + String(code))
  }) as typeof process.exit)
  const originalArgv = process.argv
  process.argv = argv
  vi.resetModules()
  vi.doMock('node:child_process', () => ({ spawnSync }))
  try {
    const module = await import(launcher + '?case=' + String(Math.random()))
    return { module, spawnSync, kill, exit }
  } finally {
    process.argv = originalArgv
  }
}

describe('scenario launcher', () => {
  let exitCode: typeof process.exitCode
  beforeEach(() => { exitCode = process.exitCode })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.doUnmock('node:child_process')
    vi.resetModules()
    process.exitCode = exitCode
  })

  it('refuses every incomplete invocation with exit code 2', async () => {
    for (const argv of [['node', 'launcher'], ['node', 'launcher', 'ENV'], ['node', 'launcher', 'ENV', 'value']]) {
      const error = await runLauncher(argv).then(() => null, (reason: unknown) => reason)
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('EXIT:2')
    }
  })

  it('forwards the requested environment variable and the child arguments', async () => {
    const { spawnSync, exit } = await runLauncher(
      ['node', 'launcher', 'M6_SCENARIO', 'stop', 'scripts/e2e/m6-web.mjs', '--flag'],
      { status: 0, signal: null },
    )
    expect(spawnSync).toHaveBeenCalledTimes(1)
    const [executable, args, options] = spawnSync.mock.calls[0] as [string, string[], { env: Record<string, string | undefined>; stdio: string }]
    expect(executable).toBe(process.execPath)
    expect(args).toEqual(['scripts/e2e/m6-web.mjs', '--flag'])
    expect(options.env.M6_SCENARIO).toBe('stop')
    expect(options.stdio).toBe('inherit')
    expect(exit).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(0)
  })

  it('substitutes exit code 1 when the child has no status', async () => {
    const { spawnSync } = await runLauncher(['node', 'launcher', 'ENV', 'value', 'child.mjs'], { status: null, signal: null })
    expect(spawnSync).toHaveBeenCalledTimes(1)
    expect(process.exitCode).toBe(1)
  })

  it('propagates a spawn error', async () => {
    const error = await runLauncher(['node', 'launcher', 'ENV', 'value', 'child.mjs'], { error: new Error('spawn failed') })
      .then(() => null, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('spawn failed')
  })

  it('re-raises the child signal against the launcher process', async () => {
    const { kill } = await runLauncher(['node', 'launcher', 'ENV', 'value', 'child.mjs'], { status: null, signal: 'SIGTERM' })
    expect(kill).toHaveBeenCalledWith(process.pid, 'SIGTERM')
    expect(process.exitCode).toBe(1)
  })
})
