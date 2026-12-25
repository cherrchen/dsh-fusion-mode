import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeLink } from '../fixtures/link.mjs'

/**
 * Direct exercises of `install-lefthook`'s exported seams and the two
 * platform/catch arms that only a dependency boundary can reach. Each case
 * imports a fresh module instance with only the named dependency call
 * replaced; the installer's own decisions run for real.
 */

const temporaryDirectories: string[] = []
const environmentKeys = ['CI', 'GITHUB_ACTIONS', 'DSH_TEST_LEFTHOOK_LOCK_OBSERVE_BARRIER', 'DSH_TEST_LEFTHOOK_LOCK_PUBLISH_BARRIER', 'DSH_LEFTHOOK_ALLOW_HOOKS_PATH_OVERRIDE', 'LEFTHOOK_ARGS_FILE', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']
const savedEnvironment = new Map<string, string | undefined>()
for (const key of environmentKeys) savedEnvironment.set(key, process.env[key])

function scratch(prefix = 'm8e-installer-internals-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

interface LoadedInstaller {
  module: Record<string, (...args: never[]) => unknown>
  thrown: Error | null
}

async function loadInstaller(options: {
  fsOverrides?: Record<string, unknown>
  childProcess?: unknown
  runMain?: boolean
  cwd?: string
} = {}): Promise<LoadedInstaller> {
  const savedCi = process.env.CI
  const savedGha = process.env.GITHUB_ACTIONS
  if (options.runMain === true) {
    delete process.env.CI
    // The installer refuses to run inside any CI it can detect; simulating a
    // real user invocation means clearing every detection channel, including
    // the one GitHub Actions always sets in the test process itself.
    delete process.env.GITHUB_ACTIONS
  } else process.env.CI = 'true'
  const savedCwd = process.cwd()
  if (options.fsOverrides !== undefined) {
    vi.doMock('node:fs', async importOriginal => ({ ...await importOriginal<typeof import('node:fs')>(), ...options.fsOverrides }))
  }
  if (options.childProcess !== undefined) vi.doMock('node:child_process', () => options.childProcess)
  vi.resetModules()
  let module: unknown = null
  let thrown: Error | null = null
  try {
    if (options.cwd !== undefined) process.chdir(options.cwd)
    module = await import('../../scripts/install-lefthook.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.chdir(savedCwd)
    if (savedCi === undefined) delete process.env.CI
    else process.env.CI = savedCi
    if (savedGha === undefined) delete process.env.GITHUB_ACTIONS
    else process.env.GITHUB_ACTIONS = savedGha
  }
  return { module: (module ?? {}) as LoadedInstaller['module'], thrown }
}

function git(root: string, args: string[]): string {
  return String(execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
}

function initRepository(): string {
  const root = scratch('m8e-installer-repo-')
  git(root, ['init', '-q', '-b', 'main'])
  git(root, ['config', 'user.email', 'tooling@example.invalid'])
  git(root, ['config', 'user.name', 'Tooling'])
  writeFileSync(join(root, 'lefthook.yml'), 'pre-commit:\n  commands: {}\n')
  return root
}

function lockRecord(owner: number): string {
  return `${String(owner)} 12345678-1234-1234-1234-123456789abc\n`
}

interface FakeStat {
  dev: number
  ino: number
  file: boolean
  symbol: boolean
  links: number
  isFile: () => boolean
  isSymbolicLink: () => boolean
}

function fakeStat(dev: number, ino: number, options: { file?: boolean; symbol?: boolean; links?: number } = {}): FakeStat {
  return {
    dev,
    ino,
    file: options.file ?? true,
    symbol: options.symbol ?? false,
    links: options.links ?? 1,
    isFile: () => options.file ?? true,
    isSymbolicLink: () => options.symbol ?? false,
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.doUnmock('node:child_process')
  vi.resetModules()
  for (const key of environmentKeys) {
    const value = savedEnvironment.get(key)
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('error and owner helpers', () => {
  it('classifies error codes only on objects that carry one', async () => {
    const { module } = await loadInstaller()
    const errorCode = module.errorCode as (error: unknown) => string | undefined
    expect(errorCode({ code: 'EPERM' })).toBe('EPERM')
    expect(errorCode('plain')).toBeUndefined()
    expect(errorCode(null)).toBeUndefined()
  })

  it('maps ESRCH, EPERM and unexpected kill failures', async () => {
    const { module } = await loadInstaller()
    const lockOwnerIsAlive = module.lockOwnerIsAlive as (owner: number) => boolean
    const kill = vi.spyOn(process, 'kill')
    kill.mockImplementation((() => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }) }) as typeof process.kill)
    expect(lockOwnerIsAlive(4242)).toBe(false)
    kill.mockImplementation((() => { throw Object.assign(new Error('denied'), { code: 'EPERM' }) }) as typeof process.kill)
    expect(lockOwnerIsAlive(4242)).toBe(true)
    kill.mockImplementation((() => { throw Object.assign(new Error('weird'), { code: 'EINVAL' }) }) as typeof process.kill)
    expect(() => lockOwnerIsAlive(4242)).toThrow('weird')
  })

  it('rethrows lock I/O failures that are not a missing file', async () => {
    const readFailure = Object.assign(new Error('read denied'), { code: 'EACCES' })
    const statFailure = Object.assign(new Error('stat denied'), { code: 'EACCES' })
    const { module } = await loadInstaller({
      fsOverrides: {
        readFileSync: (path: string) => {
          if (String(path).includes('read-denied')) throw readFailure
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        },
        lstatSync: (path: string) => {
          if (String(path).includes('stat-denied')) throw statFailure
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        },
      },
    })
    const readInstallLock = module.readInstallLock as (path: string) => string | undefined
    const installLockStat = module.installLockStat as (path: string) => unknown
    const readError = (() => { try { readInstallLock('/tmp/read-denied') } catch (error) { return error } })()
    expect(readError).toBe(readFailure)
    expect(readInstallLock('/tmp/missing')).toBeUndefined()
    const statError = (() => { try { installLockStat('/tmp/stat-denied') } catch (error) { return error } })()
    expect(statError).toBe(statFailure)
    expect(installLockStat('/tmp/missing')).toBeUndefined()
  })

  it('reports a vanished or unreadable lock during release', async () => {
    const directory = scratch()
    const lockPath = join(directory, 'install.lock')
    writeFileSync(lockPath, lockRecord(999999))
    const { lstatSync } = await import('node:fs')
    const ownedStat = lstatSync(lockPath)
    const ownedRecord = readFileSync(lockPath, 'utf8')

    const vanished = await loadInstaller({
      fsOverrides: {
        unlinkSync: () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }) },
      },
    })
    const releaseInstallLock = vanished.module.releaseInstallLock as (path: string, record: string, stat: unknown) => void
    expect(() => releaseInstallLock(lockPath, ownedRecord, ownedStat)).toThrow('ownership changed')

    const broken = await loadInstaller({
      fsOverrides: {
        unlinkSync: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) },
      },
    })
    const releaseBroken = broken.module.releaseInstallLock as (path: string, record: string, stat: unknown) => void
    expect(() => releaseBroken(lockPath, ownedRecord, ownedStat)).toThrow('busy')
  })
})

describe('Windows lock access retry', () => {
  it('retries an EPERM access while the deadline holds and then surfaces it', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      const { module } = await loadInstaller()
      const accessInstallLock = module.accessInstallLock as <T>(operation: () => T, deadline: number) => Promise<T>
      let attempts = 0
      const recovered = await accessInstallLock(() => {
        attempts += 1
        if (attempts === 1) throw Object.assign(new Error('locked'), { code: 'EPERM' })
        return 'recovered'
      }, Date.now() + 5_000)
      expect(recovered).toBe('recovered')
      expect(attempts).toBe(2)
      await expect(accessInstallLock(() => { throw Object.assign(new Error('locked'), { code: 'EPERM' }) }, Date.now() - 1))
        .rejects.toThrow('locked')
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }
  })
})

describe('installer barrier and acquisition state machine', () => {
  it('times out waiting for a barrier release file', async () => {
    const { module } = await loadInstaller()
    const waitForLockTestBarrier = module.waitForLockTestBarrier as (path: string) => Promise<void>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const barrier = join(scratch(), 'barrier')
    const waiting = waitForLockTestBarrier(barrier)
    const assertion = expect(waiting).rejects.toThrow('timed out waiting for installer test barrier')
    await vi.advanceTimersByTimeAsync(31_000)
    await assertion
    expect(existsSync(barrier + '.ready')).toBe(true)
  })

  it('continues after a vanished or unreadable existing lock record', async () => {
    for (const variant of ['stat-missing', 'record-missing', 'verify-missing', 'invalid-file', 'inode-changed'] as const) {
      const stat = fakeStat(1, 100)
      const other = fakeStat(1, 200)
      let openCalls = 0
      const lstat = vi.fn(() => {
        lstatCalls += 1
        if (variant === 'stat-missing') return lstatCalls === 1 ? undefined : stat
        if (variant === 'record-missing') return stat
        if (variant === 'verify-missing') return lstatCalls === 1 ? stat : lstatCalls === 2 ? undefined : stat
        if (variant === 'invalid-file') return lstatCalls === 1 ? stat : fakeStat(1, 100, { file: false })
        return lstatCalls === 1 ? stat : lstatCalls === 2 ? other : stat
      })
      let lstatCalls = 0
      const read = vi.fn(() => {
        if (variant === 'record-missing') throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
        return lockRecord(999999)
      })
      const open = vi.fn(() => {
        openCalls += 1
        if (openCalls === 1) throw Object.assign(new Error('exists'), { code: 'EEXIST' })
        return 7
      })
      const { module } = await loadInstaller({
        fsOverrides: {
          openSync: open,
          fstatSync: () => stat,
          lstatSync: lstat,
          readFileSync: read,
          writeFileSync: () => undefined,
          closeSync: () => undefined,
        },
      })
      const acquireInstallLock = module.acquireInstallLock as (directory: string) => Promise<() => void>
      if (variant === 'invalid-file') {
        await expect(acquireInstallLock(scratch())).rejects.toThrow('invalid Lefthook installer lock')
      } else {
        const release = await acquireInstallLock(scratch())
        expect(typeof release).toBe('function')
      }
    }
  })

  it('rejects a lock whose published inode is not the one it owns', async () => {
    const owned = fakeStat(1, 100)
    const replaced = fakeStat(1, 999)
    let lstats = 0
    const { module } = await loadInstaller({
      fsOverrides: {
        openSync: () => 9,
        fstatSync: () => owned,
        lstatSync: () => { lstats += 1; return replaced },
        readFileSync: () => lockRecord(999999),
        writeFileSync: () => undefined,
        closeSync: () => undefined,
      },
    })
    void lstats
    const acquireInstallLock = module.acquireInstallLock as (directory: string) => Promise<() => void>
    await expect(acquireInstallLock(scratch())).rejects.toThrow('ownership changed')
  })

  it('rethrows a non-EEXIST creation failure', async () => {
    const { module } = await loadInstaller({
      fsOverrides: {
        openSync: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }) },
      },
    })
    const acquireInstallLock = module.acquireInstallLock as (directory: string) => Promise<() => void>
    await expect(acquireInstallLock(scratch())).rejects.toThrow('denied')
  })

  it('times out while a live owner holds the lock', async () => {
    const stat = fakeStat(1, 100)
    const { module } = await loadInstaller({
      fsOverrides: {
        openSync: () => { throw Object.assign(new Error('exists'), { code: 'EEXIST' }) },
        lstatSync: () => stat,
        readFileSync: () => lockRecord(process.pid),
      },
    })
    const acquireInstallLock = module.acquireInstallLock as (directory: string) => Promise<() => void>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const pending = acquireInstallLock(scratch())
    const assertion = expect(pending).rejects.toThrow('timed out waiting for Lefthook installer lock')
    await vi.advanceTimersByTimeAsync(31_000)
    await assertion
  })

  it('passes the observe barrier and then rejects an incomplete lock', async () => {
    const stat = fakeStat(1, 100)
    const barrier = join(scratch(), 'observe')
    writeFileSync(barrier + '.release', '')
    process.env.DSH_TEST_LEFTHOOK_LOCK_OBSERVE_BARRIER = barrier
    const { module } = await loadInstaller({
      fsOverrides: {
        openSync: () => { throw Object.assign(new Error('exists'), { code: 'EEXIST' }) },
        lstatSync: () => stat,
        readFileSync: () => '',
      },
    })
    const acquireInstallLock = module.acquireInstallLock as (directory: string) => Promise<() => void>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const pending = acquireInstallLock(scratch())
    const assertion = expect(pending).rejects.toThrow('invalid Lefthook installer lock')
    await vi.advanceTimersByTimeAsync(10_000)
    await assertion
    expect(existsSync(barrier + '.ready')).toBe(true)
  })
})

describe('hooks directory inspection seams', () => {
  it('rejects a symlinked hook entry and reuses or creates the owned directory', async () => {
    const directory = scratch()
    const hooks = join(directory, 'dsh-hooks')
    mkdirSync(hooks)
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    const target = join(directory, 'target')
    writeFileSync(target, 'x')
    makeLink(target, join(hooks, 'pre-commit'))
    const { module } = await loadInstaller()
    const inspectOwnedHooksDirectory = module.inspectOwnedHooksDirectory as (path: string) => { markerPath: string; hooksPath: string } | undefined
    expect(() => inspectOwnedHooksDirectory(hooks)).toThrow('non-regular or multiply linked hook entry')

    const clean = join(directory, 'clean-hooks')
    mkdirSync(clean)
    writeFileSync(join(clean, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: clean }) + '\n')
    const ensureOwnedHooksDirectory = module.ensureOwnedHooksDirectory as (path: string) => { markerPath: string; hooksPath: string }
    expect(ensureOwnedHooksDirectory(clean)).toMatchObject({ hooksPath: clean })
    const created = join(directory, 'created-hooks')
    expect(ensureOwnedHooksDirectory(created).hooksPath).toBe(created)
    expect(existsSync(join(created, '.dsh-lefthook-owned'))).toBe(true)
  })

  it('re-asserts relocation ownership with the original condition and message', async () => {
    const { module } = await loadInstaller()
    const assertRelocationOwnership = module.assertRelocationOwnership as (
      worktreePath: string | undefined,
      hooksPath: string,
      ownedHooksDirectory: { hooksPath: string },
      copiedWorktreePathIsOwned: boolean,
    ) => void
    expect(() => assertRelocationOwnership('/custom', '/hooks', { hooksPath: '/hooks' }, false))
      .toThrow('hooks directory ownership changed while relocating "/custom"')
    expect(() => assertRelocationOwnership(undefined, '/hooks', { hooksPath: '/hooks' }, false)).not.toThrow()
    expect(() => assertRelocationOwnership('/hooks', '/hooks', { hooksPath: '/hooks' }, false)).not.toThrow()
    expect(() => assertRelocationOwnership('/custom', '/hooks', { hooksPath: '/custom' }, false)).not.toThrow()
    expect(() => assertRelocationOwnership('/custom', '/hooks', { hooksPath: '/hooks' }, true)).not.toThrow()
  })

  it('rejects a doubly-linked hook entry', async () => {
    const directory = scratch()
    const hooks = join(directory, 'dsh-hooks')
    mkdirSync(hooks)
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\n')
    linkSync(join(hooks, 'pre-commit'), join(hooks, 'pre-commit-copy'))
    const { module } = await loadInstaller()
    const inspectOwnedHooksDirectory = module.inspectOwnedHooksDirectory as (path: string) => unknown
    expect(() => inspectOwnedHooksDirectory(hooks)).toThrow('multiply linked hook entry')
  })
})

describe('platform and top-level failure arms', () => {
  it('installs through the Windows launcher shape with CRLF rev-parse output', async () => {
    const root = initRepository()
    const bin = join(root, 'node_modules', '.bin')
    mkdirSync(bin, { recursive: true })
    const cmd = join(bin, 'lefthook.cmd')
    writeFileSync(cmd, '#!/bin/sh\nexit 0\n')
    chmodSync(cmd, 0o755)
    const lefthookCalls: Array<{ command: string; args: string[]; options: Record<string, unknown> }> = []
    const childProcess = await vi.importActual<typeof import('node:child_process')>('node:child_process')
    const spawnSync = (command: string, args: string[], options: Record<string, unknown>) => {
      if (String(command).includes('lefthook')) {
        lefthookCalls.push({ command, args: [...args], options })
        return { status: 0, stdout: '', stderr: '' }
      }
      const result = childProcess.spawnSync(command, args, options)
      if (command === 'git' && Array.isArray(args) && args.includes('rev-parse')) {
        return { ...result, stdout: String(result.stdout ?? '').replace(/\n$/u, '') + '\r\n' }
      }
      return result
    }
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const savedExitCode = process.exitCode
    process.exitCode = undefined
    process.env.GIT_CONFIG_PARAMETERS = "'alias.x'='status'"
    try {
      const { thrown } = await loadInstaller({ runMain: true, cwd: root, childProcess: { spawnSync } })
      expect(thrown).toBeNull()
    } finally {
      Object.defineProperty(process, 'platform', platform)
      process.exitCode = savedExitCode
    }
    expect(errors).toEqual([])
    expect(lefthookCalls).toHaveLength(1)
    expect(realpathSync(lefthookCalls[0]?.command.replaceAll('"', '') ?? '')).toBe(realpathSync(cmd))
    expect(lefthookCalls[0]?.args).toEqual(['install', '--force'])
    expect(lefthookCalls[0]?.options.shell).toBe(true)
    const env = lefthookCalls[0]?.options.env as Record<string, string | undefined>
    expect(env.GIT_CONFIG_PARAMETERS).toBeUndefined()
    expect(existsSync(join(root, '.git', 'dsh-hooks'))).toBe(true)
  })

  it('skips rollback when the worktree path did not change before lefthook failed', async () => {
    const root = initRepository()
    git(root, ['config', 'extensions.worktreeConfig', 'true'])
    git(root, ['config', '--file', join(root, '.git', 'config'), 'core.repositoryFormatVersion', '1'])
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const hooks = join(gitDir, 'dsh-hooks')
    git(root, ['config', '--worktree', 'core.hooksPath', hooks])
    mkdirSync(hooks, { recursive: true })
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\n')
    const bin = join(root, 'node_modules', '.bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'lefthook'), '#!/bin/sh\nexit 1\n')
    chmodSync(join(bin, 'lefthook'), 0o755)
    if (process.platform === 'win32') writeFileSync(join(bin, 'lefthook.cmd'), '@exit /b 1\r\n')
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const savedExitCode = process.exitCode
    process.exitCode = undefined
    try {
      const { thrown } = await loadInstaller({ runMain: true, cwd: root })
      expect(thrown).toBeNull()
    } finally {
      process.exitCode = savedExitCode
    }
    expect(errors.join('\n')).toMatch(/lefthook(?:\.cmd)? install --force failed/u)
    expect(git(root, ['config', '--worktree', '--get', 'core.hooksPath']).trim()).toBe(hooks)
  })

  it('reports a thrown non-Error through the top-level handler', async () => {
    const root = initRepository()
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const savedExitCode = process.exitCode
    process.exitCode = undefined
    try {
      const { thrown } = await loadInstaller({
        runMain: true,
        cwd: root,
        fsOverrides: {
          existsSync: () => { throw new String('plain-installer-failure') },
        },
      })
      expect(thrown).toBeNull()
    } finally {
      process.exitCode = savedExitCode
    }
    expect(errors.join('\n')).toBe('[install-lefthook] plain-installer-failure')
  })
})
