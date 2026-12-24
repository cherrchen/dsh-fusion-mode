import type * as ChildProcess from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const SCRIPT_PATH = fileURLToPath(new URL('../../scripts/prepare-workspace.mjs', import.meta.url))
const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const originalArgv = [...process.argv]
const originalEnv = {
  GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
  DSH_FUSION_PREPARE: process.env.DSH_FUSION_PREPARE,
}
const originalExitCode = process.exitCode

interface SpawnOptions {
  cwd: string
  stdio: string
  shell: boolean
}

type SpawnResult = { status?: number | null; error?: unknown }

interface PrepareOptions {
  env?: Record<string, string | undefined>
  spawn?: (command: string, args: readonly string[], options: SpawnOptions) => SpawnResult
  platform?: string
  log?: (message: string) => void
  error?: (message: string) => void
  root?: string
}

interface PrepareModule {
  PREPARE_OVERRIDE: string
  shouldSkipPrepare: (env: Record<string, string | undefined>) => boolean
  prepareWorkspace: (options?: PrepareOptions) => number
  main: (options?: PrepareOptions) => number
}

// Dynamic imports are required here: each case must re-evaluate the module
// against a fresh `node:child_process` mock, including its CLI entry guard.
async function loadPrepare(spawnSyncImpl: (...args: unknown[]) => unknown = vi.fn()): Promise<PrepareModule> {
  vi.doMock('node:child_process', async (importOriginal) => {
    const actual = await importOriginal<typeof ChildProcess>()
    return { ...actual, spawnSync: spawnSyncImpl }
  })
  vi.resetModules()
  return (await import('../../scripts/prepare-workspace.mjs?case=' + String(Math.random()))) as PrepareModule
}

function sink(messages: string[]): (message: string) => void {
  return message => {
    messages.push(message)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:child_process')
  vi.resetModules()
  process.argv.splice(0, process.argv.length, ...originalArgv)
  process.exitCode = originalExitCode
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('prepare-workspace', () => {
  it('skips GitHub Actions unless explicitly forced', async () => {
    const mod = await loadPrepare()
    expect(mod.PREPARE_OVERRIDE).toBe('DSH_FUSION_PREPARE')
    expect(mod.shouldSkipPrepare({ GITHUB_ACTIONS: 'true' })).toBe(true)
    expect(mod.shouldSkipPrepare({ GITHUB_ACTIONS: 'true', DSH_FUSION_PREPARE: '1' })).toBe(false)
    expect(mod.shouldSkipPrepare({ GITHUB_ACTIONS: 'false' })).toBe(false)
    expect(mod.shouldSkipPrepare({})).toBe(false)
  })

  it('logs the skip without spawning inside GitHub Actions', async () => {
    const spawn = vi.fn(() => ({ status: 0 }))
    const logs: string[] = []
    const errors: string[] = []
    const mod = await loadPrepare()
    const code = mod.prepareWorkspace({
      env: { GITHUB_ACTIONS: 'true' },
      spawn,
      platform: 'linux',
      log: sink(logs),
      error: sink(errors),
      root: '/work/repo',
    })
    expect(code).toBe(0)
    expect(spawn).not.toHaveBeenCalled()
    expect(errors).toEqual([])
    expect(logs.join('\n')).toContain('skipping workspace build in GitHub Actions')
    expect(logs.join('\n')).toContain('DSH_FUSION_PREPARE=1')
  })

  it('builds the workspace and propagates success when forced in GitHub Actions', async () => {
    const spawn = vi.fn(() => ({ status: 0 }))
    const logs: string[] = []
    const errors: string[] = []
    const mod = await loadPrepare()
    const code = mod.prepareWorkspace({
      env: { GITHUB_ACTIONS: 'true', DSH_FUSION_PREPARE: '1' },
      spawn,
      platform: 'darwin',
      log: sink(logs),
      error: sink(errors),
      root: '/work/repo',
    })
    expect(code).toBe(0)
    expect(spawn).toHaveBeenCalledWith('pnpm', ['run', 'build'], {
      cwd: '/work/repo',
      stdio: 'inherit',
      shell: false,
    })
    expect(errors).toEqual([])
  })

  it('uses a shell only on Windows', async () => {
    const spawn = vi.fn(() => ({ status: 0 }))
    const mod = await loadPrepare()
    const code = mod.prepareWorkspace({
      env: {},
      spawn,
      platform: 'win32',
      log: () => undefined,
      error: () => undefined,
      root: '/work/repo',
    })
    expect(code).toBe(0)
    expect(spawn).toHaveBeenCalledWith('pnpm', ['run', 'build'], {
      cwd: '/work/repo',
      stdio: 'inherit',
      shell: true,
    })
  })

  it('propagates a nonzero status and treats an unknown status as failure', async () => {
    const errors: string[] = []
    const mod = await loadPrepare()
    const options = (spawn: PrepareOptions['spawn']): PrepareOptions => ({
      env: {},
      spawn,
      platform: 'linux',
      log: () => undefined,
      error: sink(errors),
      root: '/work/repo',
    })
    expect(mod.prepareWorkspace(options(() => ({ status: 2 })))).toBe(2)
    expect(errors.join('\n')).toContain('failed with exit code 2')
    expect(mod.prepareWorkspace(options(() => ({ status: undefined })))).toBe(1)
    expect(errors.join('\n')).toContain('failed with exit code unknown')
  })

  it('maps spawn errors to exit code 1 with a clear diagnostic', async () => {
    const errors: string[] = []
    const mod = await loadPrepare()
    const code = mod.prepareWorkspace({
      env: {},
      spawn: () => ({ status: null, error: new Error('spawn pnpm ENOENT') }),
      platform: 'linux',
      log: () => undefined,
      error: sink(errors),
      root: '/work/repo',
    })
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('[prepare-workspace] failed to run pnpm run build')
    expect(errors.join('\n')).toContain('spawn pnpm ENOENT')
  })

  it('uses the mocked spawnSync and repository defaults from main()', async () => {
    delete process.env.GITHUB_ACTIONS
    delete process.env.DSH_FUSION_PREPARE
    const spawnSync = vi.fn(() => ({ status: 0 }))
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
      errors.push(values.map(String).join(' '))
    })
    const mod = await loadPrepare(spawnSync)
    const code = mod.main()
    expect(code).toBe(0)
    expect(spawnSync).toHaveBeenCalledWith('pnpm', ['run', 'build'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    expect(errors).toEqual([])
  })

  it('sets process.exitCode when invoked directly as a CLI', async () => {
    const spawnSync = vi.fn(() => ({ status: 0 }))
    const logs: string[] = []
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
      logs.push(values.map(String).join(' '))
    })
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
      errors.push(values.map(String).join(' '))
    })
    process.env.GITHUB_ACTIONS = 'true'
    delete process.env.DSH_FUSION_PREPARE
    process.exitCode = undefined
    process.argv[1] = SCRIPT_PATH
    await loadPrepare(spawnSync)
    expect(process.exitCode).toBe(0)
    expect(spawnSync).not.toHaveBeenCalled()
    expect(errors).toEqual([])
    expect(logs.join('\n')).toContain('skipping workspace build in GitHub Actions')
  })

  it('does not run the CLI guard when argv[1] is absent', async () => {
    const spawnSync = vi.fn(() => ({ status: 0 }))
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
      logs.push(values.map(String).join(' '))
    })
    process.exitCode = undefined
    process.argv.splice(1, process.argv.length - 1)
    await loadPrepare(spawnSync)
    expect(process.exitCode).toBeUndefined()
    expect(spawnSync).not.toHaveBeenCalled()
    expect(logs).toEqual([])
  })
})
