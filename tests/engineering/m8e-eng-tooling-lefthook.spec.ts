import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeLink } from '../fixtures/link.mjs'

/**
 * `install-lefthook` is a top-level worktree integration script: importing it
 * runs the installer against the repository of the current working directory.
 * Each case builds a real temporary git repository, places a recorded
 * `lefthook` binary and imports a fresh instance, then asserts the resulting
 * git configuration, hooks directory state and reported failure.
 */

const temporaryDirectories: string[] = []
const savedCwd = process.cwd()
const environmentKeys = [
  'CI', 'GITHUB_ACTIONS', 'PATH', 'DSH_LEFTHOOK_ALLOW_HOOKS_PATH_OVERRIDE',
  'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0',
  'LEFTHOOK_EXIT', 'LEFTHOOK_ARGS_FILE', 'LEFTHOOK_ENV_DUMP', 'LEFTHOOK_MUTATE_LOCK', 'LEFTHOOK_LOCK_MODE',
  'FAKE_GIT_VERSION', 'DSH_TEST_LEFTHOOK_LOCK_PUBLISH_BARRIER', 'DSH_TEST_LEFTHOOK_LOCK_OBSERVE_BARRIER',
]
const isWindows = process.platform === 'win32'
const REAL_GIT = isWindows
  ? String(execFileSync('where', ['git'], { encoding: 'utf8' })).split(/\r?\n/)[0].trim()
  : String(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' })).trim()
const savedEnvironment = new Map<string, string | undefined>()
for (const key of environmentKeys) savedEnvironment.set(key, process.env[key])

function scratch(prefix = 'm8e-lefthook-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

function git(root: string, args: string[], options: { encoding?: 'utf8' } = {}): string {
  return String(execFileSync('git', args, { cwd: root, encoding: options.encoding ?? 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
}

function initRepository(options: { hooks?: boolean | string; config?: Array<[string, string]> } = {}): string {
  const root = scratch('m8e-lefthook-repo-')
  git(root, ['init', '-q', '-b', 'main'])
  git(root, ['config', 'user.email', 'tooling@example.invalid'])
  git(root, ['config', 'user.name', 'Tooling'])
  writeFileSync(join(root, 'lefthook.yml'), 'pre-commit:\n  commands: {}\n')
  if (options.hooks !== false) installFakeLefthook(root)
  for (const [key, value] of options.config ?? []) git(root, ['config', key, value])
  return root
}

const FAKE_LEFTHOOK_IMPL = `const fs = require('node:fs')
const e = process.env
if (e.LEFTHOOK_ARGS_FILE) fs.writeFileSync(e.LEFTHOOK_ARGS_FILE, process.argv.slice(2).join('\\n') + '\\n')
if (e.LEFTHOOK_ENV_DUMP) fs.writeFileSync(e.LEFTHOOK_ENV_DUMP, Object.keys(e).sort().map(k => k + '=' + e[k]).join('\\n') + '\\n')
const lock = '.git/dsh-lefthook-install.lock'
if (e.LEFTHOOK_MUTATE_LOCK) { fs.rmSync(lock, { force: true, recursive: true }); fs.writeFileSync(lock, '999999 12345678-1234-1234-1234-123456789abc\\n') }
if (e.LEFTHOOK_LOCK_MODE === 'delete') fs.rmSync(lock, { force: true, recursive: true })
if (e.LEFTHOOK_LOCK_MODE === 'directory') { fs.rmSync(lock, { force: true, recursive: true }); fs.mkdirSync(lock) }
if (e.LEFTHOOK_LOCK_MODE === 'rewrite') fs.writeFileSync(lock, 'tampered')
process.exit(Number(e.LEFTHOOK_EXIT || 0))
`

function installFakeLefthook(root: string): void {
  const bin = join(root, 'node_modules', '.bin')
  mkdirSync(bin, { recursive: true })
  const argsFile = join(root, 'lefthook-call.txt')
  const impl = join(bin, 'lefthook-impl.cjs')
  writeFileSync(impl, FAKE_LEFTHOOK_IMPL)
  if (isWindows) {
    writeFileSync(join(bin, 'lefthook.cmd'), '@echo off\r\n"' + process.execPath + '" "' + impl + '" %*\r\nexit /b %ERRORLEVEL%\r\n')
  } else {
    const target = join(bin, 'lefthook')
    writeFileSync(target, `#!/bin/sh\nexec "${process.execPath}" "${impl}" "$@"\n`)
    chmodSync(target, 0o755)
  }
  process.env.LEFTHOOK_ARGS_FILE = argsFile
}

interface InstallerResult {
  thrown: Error | null
  errors: string[]
  logs: string[]
  exitCode: typeof process.exitCode
}

interface GitShim {
  dir?: string
  version?: string
  rules?: Array<{ match: string; output: string; exit?: number }>
}

function unescapeShimOutput(value: string): string {
  return value.replace(/\\0/g, '\0').replace(/\\n/g, '\n')
}

function mockGitShim(shim: GitShim): void {
  vi.doMock('node:child_process', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node:child_process')>()
    const reply = (stdout: string, status: number) => ({ status, stdout, stderr: '', signal: null, error: undefined, pid: 0, output: [null, stdout, ''] })
    return {
      ...actual,
      spawnSync: (command: string, args: readonly string[] | undefined, options: unknown) => {
        if (command === 'git' && args !== undefined) {
          const joined = args.join(' ')
          if (args[0] === '--version' && shim.version !== undefined) return reply(shim.version + '\n', 0)
          const rule = (shim.rules ?? []).find(candidate => joined.includes(candidate.match))
          if (rule !== undefined) return reply(unescapeShimOutput(rule.output), rule.exit ?? 0)
        }
        return actual.spawnSync(command, (args ?? []) as string[], options as never)
      },
    }
  })
}

async function runInstaller(root: string, env: Record<string, string | undefined> = {}, options: { gitShim?: GitShim } = {}): Promise<InstallerResult> {
  const errors: string[] = []
  const logs: string[] = []
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  delete process.env.CI
  delete process.env.GITHUB_ACTIONS
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (isWindows) {
    // The registry-wide doMock survives across calls within one test; clear it
    // so a shimless run really exercises the platform git binary.
    vi.doUnmock('node:child_process')
    if (options.gitShim !== undefined) mockGitShim(options.gitShim)
  } else if (options.gitShim?.dir !== undefined) {
    process.env.PATH = options.gitShim.dir + delimiter + String(process.env.PATH)
  }
  const savedExitCode = process.exitCode
  process.exitCode = undefined
  process.chdir(root)
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/install-lefthook.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.chdir(savedCwd)
    vi.resetModules()
  }
  const result = { thrown, errors, logs, exitCode: process.exitCode }
  process.exitCode = savedExitCode
  return result
}

function configValue(root: string, key: string, extra: string[] = []): string {
  try {
    return git(root, ['config', ...extra, '--get', key]).trim()
  } catch {
    return ''
  }
}

function commonDir(root: string): string {
  const common = git(root, ['rev-parse', '--git-common-dir']).trim()
  return isAbsolute(common) ? common : join(root, common)
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('lefthook/package.json')
  vi.doUnmock('node:child_process')
  vi.resetModules()
  process.chdir(savedCwd)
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

describe('installer preconditions', () => {
  it('does nothing in CI', async () => {
    const root = scratch()
    const continuous = await runInstaller(root, { CI: 'true' })
    expect(continuous.thrown).toBeNull()
    expect(continuous.exitCode).toBeUndefined()
    const actions = await runInstaller(root, { CI: undefined, GITHUB_ACTIONS: 'true' })
    expect(actions.thrown).toBeNull()
  })

  it('does nothing outside a git worktree', async () => {
    const root = scratch()
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
  })

  it('does nothing when the repository has no lefthook binary', async () => {
    const root = initRepository({ hooks: false })
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(existsSync(join(root, '.git', 'dsh-hooks'))).toBe(false)
  })

  it('refuses an old or unparseable git', async () => {
    const oldRoot = initRepository()
    const oldShim = fakeGitShim({ version: 'git version 2.20.0' })
    const old = await runInstaller(oldRoot, {}, { gitShim: oldShim })
    expect(old.exitCode).toBe(1)
    expect(old.errors.join('\n')).toContain('Git 2.26 or newer is required for worktree-local hooks; found git version 2.20.0')

    const unknownRoot = initRepository()
    const unknownShim = fakeGitShim({ version: 'not a git version' })
    const unknown = await runInstaller(unknownRoot, {}, { gitShim: unknownShim })
    expect(unknown.exitCode).toBe(1)
    expect(unknown.errors.join('\n')).toContain('cannot determine Git version from "not a git version"')
  })

  it('does nothing when the lefthook package declares no binary', async () => {
    const root = initRepository()
    vi.doMock('lefthook/package.json', () => ({ default: { bin: {} } }))
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(existsSync(join(root, '.git', 'dsh-hooks'))).toBe(false)
  })
})

describe('successful installation', () => {
  it('enables worktree-local hooks, migrates the repository format and runs lefthook', async () => {
    const root = initRepository()
    const envDump = join(root, 'lefthook-env.txt')
    const result = await runInstaller(root, {
      LEFTHOOK_ENV_DUMP: envDump,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'alias.tooling',
      GIT_CONFIG_VALUE_0: 'status',
      GIT_CONFIG_PARAMETERS: "'alias.tracked'='status'",
    })
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe(join(gitDir, 'dsh-hooks'))
    expect(configValue(root, 'extensions.worktreeConfig')).toBe('true')
    expect(configValue(root, 'core.repositoryFormatVersion')).toBe('1')
    const marker = JSON.parse(readFileSync(join(gitDir, 'dsh-hooks', '.dsh-lefthook-owned'), 'utf8'))
    expect(marker).toMatchObject({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: join(gitDir, 'dsh-hooks') })
    expect(readFileSync(join(root, 'lefthook-call.txt'), 'utf8')).toBe('install\n--force\n')
    const passed = readFileSync(envDump, 'utf8')
    expect(passed).not.toContain('GIT_CONFIG_PARAMETERS=')
    expect(passed).not.toContain('GIT_CONFIG_KEY_0=')
  })

  it('removes a dormant core.bare=false while enabling the extension', async () => {
    const root = initRepository({ config: [['core.bare', 'false']] })
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(configValue(root, 'core.bare')).toBe('')
  })

  it('keeps an already-enabled worktree config extension', async () => {
    const root = initRepository({ config: [['extensions.worktreeConfig', 'true']] })
    git(root, ['config', '--file', join(commonDir(root), 'config'), 'core.repositoryFormatVersion', '1'])
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(configValue(root, 'extensions.worktreeConfig')).toBe('true')
  })

  it('reuses an owned hooks directory and refreshes its marker', async () => {
    const root = initRepository()
    git(root, ['config', '--file', join(commonDir(root), 'config'), 'extensions.worktreeConfig', 'true'])
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const hooks = join(gitDir, 'dsh-hooks')
    mkdirSync(hooks, { recursive: true })
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\n')
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(existsSync(join(hooks, 'pre-commit'))).toBe(true)
  })
})

describe('hooks directory ownership', () => {
  it('refuses an unowned hooks directory and an invalid marker', async () => {
    const unowned = initRepository()
    const unownedGitDir = git(unowned, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(unownedGitDir, 'dsh-hooks'), { recursive: true })
    writeFileSync(join(unownedGitDir, 'dsh-hooks', 'pre-commit'), '#!/bin/sh\n')
    const unownedResult = await runInstaller(unowned)
    expect(unownedResult.exitCode).toBe(1)
    expect(unownedResult.errors.join('\n')).toContain('refusing to overwrite unowned hooks directory')

    const invalid = initRepository()
    const invalidGitDir = git(invalid, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(invalidGitDir, 'dsh-hooks'), { recursive: true })
    writeFileSync(join(invalidGitDir, 'dsh-hooks', '.dsh-lefthook-owned'), '{"version":2}\n')
    const invalidResult = await runInstaller(invalid)
    expect(invalidResult.errors.join('\n')).toContain('refusing to overwrite hooks directory with an invalid ownership marker')

    const relative = initRepository()
    const relativeGitDir = git(relative, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(relativeGitDir, 'dsh-hooks'), { recursive: true })
    writeFileSync(join(relativeGitDir, 'dsh-hooks', '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: './relative' }) + '\n')
    const relativeResult = await runInstaller(relative)
    expect(relativeResult.errors.join('\n')).toContain('refusing to overwrite hooks directory with an invalid ownership marker')
  })

  it('refuses a non-regular hook entry and a symlinked hooks directory', async () => {
    const nested = initRepository()
    const nestedGitDir = git(nested, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(nestedGitDir, 'dsh-hooks', 'sub'), { recursive: true })
    writeFileSync(join(nestedGitDir, 'dsh-hooks', '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: join(nestedGitDir, 'dsh-hooks') }) + '\n')
    const nestedResult = await runInstaller(nested)
    expect(nestedResult.errors.join('\n')).toContain('refusing to overwrite non-regular or multiply linked hook entry')

    const symlinked = initRepository()
    const symlinkedGitDir = git(symlinked, ['rev-parse', '--absolute-git-dir']).trim()
    const elsewhere = scratch('m8e-hooks-target-')
    makeLink(elsewhere, join(symlinkedGitDir, 'dsh-hooks'))
    const symlinkedResult = await runInstaller(symlinked)
    expect(symlinkedResult.errors.join('\n')).toContain('refusing to use non-directory or symlinked hooks path')
  })

  // The refusal needs a config that git still reads through to a real file
  // while lstat reports it as non-regular — only a symlink satisfies both; a
  // junction or directory makes `git rev-parse` fail before the check runs.
  it.skipIf(process.platform === 'win32')('refuses a common config that is not a regular file', async () => {
    const root = initRepository()
    const common = commonDir(root)
    const outside = join(scratch(), 'config-copy')
    writeFileSync(outside, readFileSync(join(common, 'config')))
    rmSync(join(common, 'config'))
    makeLink(outside, join(common, 'config'))
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('because it is not a regular file')
  })
})

describe('repository migration guards', () => {
  it('refuses an unsupported repository format and multiple format values', async () => {
    const unsupported = initRepository()
    const unsupportedShim = fakeGitShim({ rules: [{ match: '--get-all core.repositoryFormatVersion', output: 'abc\\0' }] })
    const unsupportedResult = await runInstaller(unsupported, {}, { gitShim: unsupportedShim })
    expect(unsupportedResult.errors.join('\n')).toContain('unsupported core.repositoryFormatVersion: "abc"')
    process.env.PATH = savedEnvironment.get('PATH')

    const multiple = initRepository()
    git(multiple, ['config', '--file', join(commonDir(multiple), 'config'), '--add', 'core.repositoryFormatVersion', '1'])
    const multipleResult = await runInstaller(multiple)
    expect(multipleResult.errors.join('\n')).toContain('multiple core.repositoryFormatVersion values are not supported')
  })

  it('refuses a dormant repository extension, core.worktree and core.bare=true', async () => {
    const extension = initRepository()
    const extensionShim = fakeGitShim({ rules: [{ match: '--get-regexp ^extensions\\.', output: 'file:.git/config\\0extensions.compat\\ntrue\\0' }] })
    const extensionResult = await runInstaller(extension, {}, { gitShim: extensionShim })
    expect(extensionResult.errors.join('\n')).toContain('cannot upgrade core.repositoryFormatVersion from 0 while dormant repository extension extensions.compat is configured')

    const worktree = initRepository()
    const worktreeShim = fakeGitShim({ rules: [{ match: '--get-all core.worktree', output: '../elsewhere\\0' }] })
    const worktreeResult = await runInstaller(worktree, {}, { gitShim: worktreeShim })
    expect(worktreeResult.errors.join('\n')).toContain('cannot enable extensions.worktreeConfig while core.worktree is in the common config')

    const bare = initRepository()
    const bareShim = fakeGitShim({ rules: [{ match: '--get-all core.bare', output: 'true\\0' }] })
    const bareResult = await runInstaller(bare, {}, { gitShim: bareShim })
    expect(bareResult.errors.join('\n')).toContain('cannot enable extensions.worktreeConfig for a common config with core.bare=true')
  })

  it('refuses invalid booleans for the extension and core.bare', async () => {
    const extension = initRepository()
    const extensionShim = fakeGitShim({ rules: [{ match: '--get-all extensions.worktreeConfig', output: 'maybe\\0' }] })
    const extensionResult = await runInstaller(extension, {}, { gitShim: extensionShim })
    expect(extensionResult.errors.join('\n')).toContain('invalid Boolean value for extensions.worktreeConfig: "maybe"')

    const bare = initRepository()
    const bareShim = fakeGitShim({ rules: [{ match: '--get-all core.bare', output: 'perhaps\\0' }] })
    const bareResult = await runInstaller(bare, {}, { gitShim: bareShim })
    expect(bareResult.errors.join('\n')).toContain('invalid Boolean value for core.bare: "perhaps"')
  })

  it('refuses a dormant worktree config with user-owned settings', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    writeFileSync(join(gitDir, 'config.worktree'), '[core]\n\thooksPath = /custom\n')
    const result = await runInstaller(root)
    expect(result.errors.join('\n')).toContain('cannot enable extensions.worktreeConfig while current dormant worktree config')
  })

  it('refuses an invalid worktree config file while the extension is dormant', async () => {
    const dormant = initRepository()
    const dormantGitDir = git(dormant, ['rev-parse', '--absolute-git-dir']).trim()
    makeLink(join(dormantGitDir, 'config'), join(dormantGitDir, 'config.worktree'))
    const dormantResult = await runInstaller(dormant)
    expect(dormantResult.errors.join('\n')).toContain('refusing dormant worktree config')
  })

  // When extensions.worktreeConfig is enabled git itself parses config.worktree
  // on every command, so a non-regular config.worktree makes `git rev-parse`
  // fail before the installer ever sees it. No unprivileged win32 filesystem
  // object is simultaneously git-readable and lstat-non-regular, so the active
  // refusal can only be exercised where real symlinks exist.
  it.skipIf(process.platform === 'win32')('refuses an invalid worktree config file while the extension is active', async () => {
    const active = initRepository({ config: [['extensions.worktreeConfig', 'true']] })
    const activeGitDir = git(active, ['rev-parse', '--absolute-git-dir']).trim()
    makeLink(join(activeGitDir, 'config'), join(activeGitDir, 'config.worktree'))
    const activeResult = await runInstaller(active)
    expect(activeResult.errors.join('\n')).toContain('refusing active worktree config')
  })
})

describe('inherited hooksPath', () => {
  it('refuses a local hooksPath unless the operator opts in', async () => {
    const root = initRepository({ config: [['core.hooksPath', '/custom/hooks']] })
    const refused = await runInstaller(root)
    expect(refused.exitCode).toBe(1)
    expect(refused.errors.join('\n')).toContain('refusing to replace user-owned core.hooksPath')
    expect(refused.errors.join('\n')).toContain('rerun with DSH_LEFTHOOK_ALLOW_HOOKS_PATH_OVERRIDE=1')

    const allowed = await runInstaller(root, { DSH_LEFTHOOK_ALLOW_HOOKS_PATH_OVERRIDE: '1' })
    expect(allowed.thrown).toBeNull()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe(join(gitDir, 'dsh-hooks'))
  })

  it('refuses a command-scoped hooksPath that no override can replace', async () => {
    const root = initRepository()
    const result = await runInstaller(root, {
      GIT_CONFIG_PARAMETERS: "'core.hooksPath'='/transient/hooks'",
      DSH_LEFTHOOK_ALLOW_HOOKS_PATH_OVERRIDE: '1',
    })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('refusing to replace command-scoped core.hooksPath')
    expect(result.errors.join('\n')).toContain('cannot override transient command configuration')
  })

  it('refuses a worktree-scoped hooksPath that this installer does not own', async () => {
    const root = initRepository({ config: [['extensions.worktreeConfig', 'true']] })
    git(root, ['config', '--worktree', 'core.hooksPath', '/custom/worktree-hooks'])
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('a worktree-specific custom path must be integrated or removed explicitly')
  })
})

describe('installation failure handling', () => {
  it('rolls the new worktree hooksPath back when lefthook fails', async () => {
    const root = initRepository()
    const result = await runInstaller(root, { LEFTHOOK_EXIT: '1' })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toMatch(/lefthook(?:\.cmd)? install --force failed/u)
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe('')
  })

  it('reports a lock whose ownership changed while lefthook was running', async () => {
    const root = initRepository()
    const result = await runInstaller(root, { LEFTHOOK_MUTATE_LOCK: '1' })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('Lefthook installer lock ownership changed for')
  })

  it('reports every way the owned lock can disappear or change', async () => {
    const deleted = await runInstaller(initRepository(), { LEFTHOOK_LOCK_MODE: 'delete' })
    expect(deleted.errors.join('\n')).toContain('lock ownership changed for')

    const directory = await runInstaller(initRepository(), { LEFTHOOK_LOCK_MODE: 'directory' })
    expect(directory.errors.join('\n')).toContain('lock ownership changed for')

    const rewritten = await runInstaller(initRepository(), { LEFTHOOK_LOCK_MODE: 'rewrite' })
    expect(rewritten.errors.join('\n')).toContain('lock ownership changed for')
  })

  it('aggregates an installation failure with a lock release failure', async () => {
    const root = initRepository()
    const result = await runInstaller(root, { LEFTHOOK_MUTATE_LOCK: '1', LEFTHOOK_EXIT: '1' })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('Lefthook installation failed:')
    expect(result.errors.join('\n')).toContain('installer lock release also failed')
  })
})

describe('installer lock', () => {
  it('refuses a stale lock owned by a dead process', async () => {
    const root = initRepository()
    writeFileSync(join(commonDir(root), 'dsh-lefthook-install.lock'), '999999 12345678-1234-1234-1234-123456789abc\n')
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('stale Lefthook installer lock')
  })

  it('refuses an invalid lock entry and a non-file lock', async () => {
    const invalid = initRepository()
    writeFileSync(join(commonDir(invalid), 'dsh-lefthook-install.lock'), 'not-a-lock-record\n')
    const invalidResult = await runInstaller(invalid)
    expect(invalidResult.errors.join('\n')).toContain('invalid Lefthook installer lock')

    const directory = initRepository()
    mkdirSync(join(commonDir(directory), 'dsh-lefthook-install.lock'))
    const directoryResult = await runInstaller(directory)
    expect(directoryResult.errors.join('\n')).toContain('invalid Lefthook installer lock')
  })
})

async function loadInstallerWithExports() {
  process.env.CI = 'true'
  const savedCi = savedEnvironment.get('CI')
  vi.resetModules()
  try {
    const module = await import('../../scripts/install-lefthook.mjs?exports=' + String(Math.random()))
    return { module }
  } finally {
    if (savedCi === undefined) delete process.env.CI
    else process.env.CI = savedCi
  }
}

function fakeGitShim(options: { version?: string; rules?: Array<{ match: string; output: string; exit?: number }> }): GitShim {
  if (isWindows) return { version: options.version, rules: options.rules }
  const directory = scratch('m8e-fake-git-')
  const versionRule = options.version === undefined ? '' : `if [ "$1" = "--version" ]; then printf '%s\\n' "${options.version}"; exit 0; fi`
  const caseArms = (options.rules ?? [])
    .map(rule => `  *"${rule.match}"*) printf '${rule.output}'; exit ${String(rule.exit ?? 0)};;`)
    .join('\n')
  const script = `#!/bin/sh
${versionRule}
case "$*" in
${caseArms}
esac
exec "${REAL_GIT}" "$@"
`
  const binary = join(directory, 'git')
  writeFileSync(binary, script)
  chmodSync(binary, 0o755)
  return { dir: directory }
}

describe('malformed git config output', () => {
  it('refuses odd file-entry and name/value output', async () => {
    const entries = initRepository()
    const entriesShim = fakeGitShim({ rules: [{ match: '--includes', output: 'file:.git/config.worktree\\0' }] })
    const entriesResult = await runInstaller(entries, {}, { gitShim: entriesShim })
    expect(entriesResult.errors.join('\n')).toContain('git config returned invalid file entries for core.hooksPath')

    const nameValue = initRepository()
    const nameValueShim = fakeGitShim({ rules: [{ match: '--get-regexp', output: 'file:.git/config\\0core.repositoryFormatVersion1' }] })
    const nameValueResult = await runInstaller(nameValue, {}, { gitShim: nameValueShim })
    expect(nameValueResult.errors.join('\n')).toContain('git config returned an invalid name and value for')
  })

  it('refuses an invalid scoped value and an odd matching-entry count', async () => {
    const scoped = initRepository()
    const scopedShim = fakeGitShim({ rules: [{ match: '--show-scope', output: 'local\\0' }] })
    const scopedResult = await runInstaller(scoped, {}, { gitShim: scopedShim })
    expect(scopedResult.errors.join('\n')).toContain('git config returned an invalid scoped value for core.hooksPath')

    const matching = initRepository()
    const matchingShim = fakeGitShim({ rules: [{ match: '--get-regexp', output: 'extensions.a\\nx' }] })
    const matchingResult = await runInstaller(matching, {}, { gitShim: matchingShim })
    expect(matchingResult.errors.join('\n')).toContain('git config returned invalid matching file entries for')
  })
})

describe('additional repository and lock shapes', () => {
  it('accepts every documented git Boolean spelling for the extension', async () => {
    // Pure parser call: the spellings are the parser's contract, so exercising
    // nine real installs would only repeat the same branch decision.
    const { module } = await loadInstallerWithExports()
    const parseGitBoolean = module.parseGitBoolean as (value: string, key: string) => boolean
    for (const value of ['true', 'yes', 'on', '1', '']) {
      expect(parseGitBoolean(value, 'extensions.worktreeConfig')).toBe(true)
    }
    for (const value of ['false', 'no', 'off', '0']) {
      expect(parseGitBoolean(value, 'extensions.worktreeConfig')).toBe(false)
    }
    expect(() => parseGitBoolean('maybe', 'extensions.worktreeConfig'))
      .toThrow('invalid Boolean value for extensions.worktreeConfig: "maybe"')
  })

  it('rejects a worktree hooksPath that did not become the effective direct value', { timeout: 60_000 }, async () => {
    const root = initRepository()
    git(root, ['config', '--file', join(commonDir(root), 'config'), 'core.repositoryFormatVersion', '1'])
    const shim = fakeGitShim({ rules: [{ match: '--get-all extensions.worktreeConfig', output: 'true\\0' }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('new worktree-local core.hooksPath did not become the effective direct worktree value')
  })

  it('reports a lefthook spawn failure through the command error message', { timeout: 60_000 }, async () => {
    const root = initRepository()
    const binary = join(root, 'node_modules', '.bin', isWindows ? 'lefthook.cmd' : 'lefthook')
    if (isWindows) {
      rmSync(binary, { force: true })
      mkdirSync(binary)
    } else {
      writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o644 })
      chmodSync(binary, 0o644)
    }
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toMatch(/lefthook(?:\.cmd)? install --force failed:/u)
  })

  it('refuses a malformed or symlinked ownership marker', async () => {
    const malformed = initRepository()
    const malformedGitDir = git(malformed, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(malformedGitDir, 'dsh-hooks'), { recursive: true })
    writeFileSync(join(malformedGitDir, 'dsh-hooks', '.dsh-lefthook-owned'), '{not json')
    const malformedResult = await runInstaller(malformed)
    expect(malformedResult.errors.join('\n')).toContain('invalid ownership marker')

    const symlinked = initRepository()
    const symlinkedGitDir = git(symlinked, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(symlinkedGitDir, 'dsh-hooks'), { recursive: true })
    const target = join(scratch(), 'marker.json')
    writeFileSync(target, '{}')
    makeLink(target, join(symlinkedGitDir, 'dsh-hooks', '.dsh-lefthook-owned'))
    const symlinkedResult = await runInstaller(symlinked)
    expect(symlinkedResult.errors.join('\n')).toContain('invalid ownership marker')
  })

  it('refuses an unowned inherited hooksPath from a system config', async () => {
    const root = initRepository()
    const shim = fakeGitShim({ rules: [{ match: '--show-scope', output: 'global\\0file:/etc/gitconfig\\0/custom/hooks\\0' }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('refusing to replace user-owned core.hooksPath (file:/etc/gitconfig: "/custom/hooks")')
  })

  it('refuses an unsupported core.hooksPath scope', async () => {
    const root = initRepository()
    const shim = fakeGitShim({ rules: [{ match: '--show-scope', output: 'strange\\0file:.git/config\\0/custom/hooks\\0' }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('refusing to replace core.hooksPath from unsupported strange scope')
  })

  it('refuses an included worktree hooksPath that is not the direct worktree file', async () => {
    const root = initRepository()
    const shim = fakeGitShim({ rules: [{ match: '--includes', output: 'system:/etc/gitconfig\\0/custom/hooks\\0' }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('refusing to replace worktree-scoped core.hooksPath')
  })

  it('refuses multiple worktree core.hooksPath values', async () => {
    const root = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    git(root, ['config', '--worktree', '--add', 'core.hooksPath', '/first'])
    git(root, ['config', '--worktree', '--add', 'core.hooksPath', '/second'])
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('multiple worktree core.hooksPath values are not supported')
  })

  it('refuses a dormant sibling worktree config with user settings', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(gitDir, 'worktrees', 'linked'), { recursive: true })
    writeFileSync(join(gitDir, 'worktrees', 'linked', 'config.worktree'), '[core]\n\thooksPath = /sibling\n')
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('sibling dormant worktree config')
  })

  it('reports a worktrees directory that cannot be enumerated', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    writeFileSync(join(gitDir, 'worktrees'), 'not a directory')
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('ENOTDIR')
  })

  it('relocates to a hooks directory registered by another worktree', async () => {
    const root = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const registeredHooks = join(gitDir, 'worktrees', 'linked', 'dsh-hooks')
    // Backslashes in a hand-written config file are ini escapes that kill git
    // parsing entirely; forward slashes read identically and still resolve as
    // the same filesystem path on win32.
    const registeredHooksConfig = registeredHooks.split(sep).join('/')
    mkdirSync(registeredHooks, { recursive: true })
    writeFileSync(join(registeredHooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: registeredHooksConfig }) + '\n')
    writeFileSync(join(gitDir, 'worktrees', 'linked', 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    writeFileSync(join(gitDir, 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe(join(gitDir, 'dsh-hooks'))
  })

  it('restores a previous owned hooksPath when lefthook fails', async () => {
    const root = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const registeredHooks = join(gitDir, 'worktrees', 'linked', 'dsh-hooks')
    const registeredHooksConfig = registeredHooks.split(sep).join('/')
    mkdirSync(registeredHooks, { recursive: true })
    writeFileSync(join(registeredHooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: registeredHooksConfig }) + '\n')
    writeFileSync(join(gitDir, 'worktrees', 'linked', 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    writeFileSync(join(gitDir, 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    const result = await runInstaller(root, { LEFTHOOK_EXIT: '1' })
    expect(result.exitCode).toBe(1)
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe(registeredHooksConfig)
  })

  it('aggregates a failed worktree rollback with the installation error', async () => {
    const root = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const registeredHooks = join(gitDir, 'worktrees', 'linked', 'dsh-hooks')
    const registeredHooksConfig = registeredHooks.split(sep).join('/')
    mkdirSync(registeredHooks, { recursive: true })
    writeFileSync(join(registeredHooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: registeredHooksConfig }) + '\n')
    writeFileSync(join(gitDir, 'worktrees', 'linked', 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    writeFileSync(join(gitDir, 'config.worktree'), '[core]\n\thooksPath = ' + registeredHooksConfig + '\n')
    const shim = fakeGitShim({ rules: [{ match: registeredHooksConfig, output: '', exit: 5 }] })
    const result = await runInstaller(root, { LEFTHOOK_EXIT: '1' }, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('worktree integration rollback also failed')
  })

  it('reads git output without a trailing newline and a version without a patch', async () => {
    const root = initRepository()
    const canonical = git(root, ['rev-parse', '--show-toplevel']).trim()
    const shim = fakeGitShim({ version: 'git version 2.36', rules: [{ match: 'rev-parse --show-toplevel', output: canonical }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
  })

  it('treats a missing core.bare and an empty config value as defaults', async () => {
    const missingBare = initRepository()
    const bareShim = fakeGitShim({ rules: [{ match: '--get-all core.bare', output: '', exit: 1 }] })
    expect((await runInstaller(missingBare, {}, { gitShim: bareShim })).errors).toEqual([])
    process.env.PATH = savedEnvironment.get('PATH')

    const emptyValue = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    const emptyShim = fakeGitShim({ rules: [{ match: '--get-all extensions.worktreeConfig', output: '', exit: 0 }] })
    expect((await runInstaller(emptyValue, {}, { gitShim: emptyShim })).errors).toEqual([])
    process.env.PATH = savedEnvironment.get('PATH')

    const falseBare = initRepository()
    const falseShim = fakeGitShim({ rules: [{ match: '--get-all core.bare', output: 'false\\0' }] })
    expect((await runInstaller(falseBare, {}, { gitShim: falseShim })).errors).toEqual([])
    expect(configValue(falseBare, 'core.bare')).toBe('')
  })

  it('passes over an empty dormant worktree config and sorts registered worktrees', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    writeFileSync(join(gitDir, 'config.worktree'), '')
    mkdirSync(join(gitDir, 'worktrees', 'beta'), { recursive: true })
    mkdirSync(join(gitDir, 'worktrees', 'alpha'), { recursive: true })
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
  })

  // The refusal fires on ENOTDIR from `worktrees/<entry>/config.worktree`;
  // win32 maps lstat-through-a-file to ENOENT, which the installer correctly
  // treats as absent — so the refusal path has no win32 trigger.
  it.skipIf(process.platform === 'win32')('rethrows a worktree config lstat failure that is not a missing file', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    mkdirSync(join(gitDir, 'worktrees'), { recursive: true })
    writeFileSync(join(gitDir, 'worktrees', 'not-a-directory'), 'x')
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('ENOTDIR')
  })

  it('refuses an incomplete lock record that never becomes complete', async () => {
    const root = initRepository()
    writeFileSync(join(commonDir(root), 'dsh-lefthook-install.lock'), '999999 1234')
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('invalid Lefthook installer lock')
  }, 20_000)

  it('accepts an absolute common git directory', async () => {
    const root = initRepository()
    const canonical = git(root, ['rev-parse', '--git-common-dir']).trim()
    const absolute = join(git(root, ['rev-parse', '--absolute-git-dir']).trim())
    void canonical
    const shim = fakeGitShim({ rules: [{ match: '--git-common-dir', output: absolute + '\n' }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
  })

  it('refuses a multiply linked hook entry', async () => {
    const root = initRepository()
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const hooks = join(gitDir, 'dsh-hooks')
    mkdirSync(hooks, { recursive: true })
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\n')
    linkSync(join(hooks, 'pre-commit'), join(hooks, 'pre-commit-copy'))
    const result = await runInstaller(root)
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('multiply linked hook entry')
  })

  it('waits at the observe barrier before timing out on an incomplete lock', async () => {
    const root = initRepository()
    writeFileSync(join(commonDir(root), 'dsh-lefthook-install.lock'), '')
    const barrier = join(scratch(), 'observe')
    writeFileSync(barrier + '.release', '')
    const result = await runInstaller(root, { DSH_TEST_LEFTHOOK_LOCK_OBSERVE_BARRIER: barrier })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('invalid Lefthook installer lock')
  }, 20_000)

  it('is idempotent when the worktree already points at the owned hooks directory', async () => {
    const root = initRepository({ config: [['core.repositoryFormatVersion', '1'], ['extensions.worktreeConfig', 'true']] })
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).trim()
    const hooks = join(gitDir, 'dsh-hooks')
    git(root, ['config', '--worktree', 'core.hooksPath', hooks])
    mkdirSync(hooks, { recursive: true })
    writeFileSync(join(hooks, '.dsh-lefthook-owned'), JSON.stringify({ version: 1, owner: 'dsh-fusion-preset worktree-local lefthook hooks', hooksPath: hooks }) + '\n')
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\n')
    const result = await runInstaller(root)
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
    expect(configValue(root, 'core.hooksPath', ['--worktree'])).toBe(hooks)
  })

  it('passes the lock publication barrier when it is released', async () => {
    const root = initRepository()
    const barrier = join(scratch(), 'publish')
    writeFileSync(barrier + '.release', '')
    const result = await runInstaller(root, { DSH_TEST_LEFTHOOK_LOCK_PUBLISH_BARRIER: barrier })
    expect(result.thrown).toBeNull()
  })

  it('refuses a symlinked, unsafe or empty lock record', async () => {
    const symlinked = initRepository()
    const target = join(scratch(), 'lock-target')
    writeFileSync(target, '999999 12345678-1234-1234-1234-123456789abc\n')
    makeLink(target, join(commonDir(symlinked), 'dsh-lefthook-install.lock'))
    const symlinkedResult = await runInstaller(symlinked)
    expect(symlinkedResult.errors.join('\n')).toContain('invalid Lefthook installer lock')

    const unsafe = initRepository()
    writeFileSync(join(commonDir(unsafe), 'dsh-lefthook-install.lock'), '99999999999999999999 12345678-1234-1234-1234-123456789abc\n')
    const unsafeResult = await runInstaller(unsafe)
    expect(unsafeResult.errors.join('\n')).toContain('invalid Lefthook installer lock')

    const empty = initRepository()
    writeFileSync(join(commonDir(empty), 'dsh-lefthook-install.lock'), '')
    const emptyResult = await runInstaller(empty)
    expect(emptyResult.errors.join('\n')).toContain('invalid Lefthook installer lock')
  }, 20_000)

  it('fails a git command outside the allowed statuses', async () => {
    const root = initRepository()
    const shim = fakeGitShim({ rules: [{ match: '--get-all core.repositoryFormatVersion', output: '', exit: 3 }] })
    const result = await runInstaller(root, {}, { gitShim: shim })
    expect(result.exitCode).toBe(1)
    expect(result.errors.join('\n')).toContain('git config --file')
    expect(result.errors.join('\n')).toContain('failed: exit status 3')
  })
})
