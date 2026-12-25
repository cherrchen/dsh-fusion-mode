import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertIsolatedHome,
  BUNDLE_DIR,
  captureDsh,
  ensureProfileCopyImport,
  installPluginProfile,
  recoverBuildApproval,
  loadAppBoot,
  loadRuntimeModule,
  pluginPackageDir,
  readBundleManifest,
  REPO_ROOT,
  resolveDshCliPath,
  resolveInstallAnchor,
  resolveScratchHome,
  runDsh,
  runtimeRequire,
  scriptedProviderJson,
} from '../../scripts/lib/dsh-runtime.mjs'

/**
 * Runtime discovery and the plugin installation chain.
 *
 * A fake DSH installation is written into a temporary directory: a `dsh`
 * package and CLI whose every invocation is scripted, plus the app-boot and
 * runtime modules the smoke loads. The library therefore runs its real
 * resolution, spawning, build-approval recovery and bundle-activation logic
 * against a real child process, without touching a real harness home or the
 * npm registry.
 */

const FAKE_CLI = `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
const plan = JSON.parse(readFileSync(process.env.FAKE_DSH_PLAN, 'utf8'))
const counter = process.env.FAKE_DSH_COUNTER
const index = Number(readFileSync(counter, 'utf8'))
writeFileSync(counter, String(index + 1))
const args = process.argv.slice(2)
let calls = []
try { calls = JSON.parse(readFileSync(counter + '.args', 'utf8')) } catch {}
calls.push(args)
writeFileSync(counter + '.args', JSON.stringify(calls))
const step = plan[Math.min(index, plan.length - 1)] ?? { exit: 0 }
for (const file of step.files ?? []) {
  const target = file.path.replaceAll('$HOME', process.env.DSH_HOME ?? '')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, file.content)
}
process.stdout.write(step.stdout ?? '')
process.stderr.write(step.stderr ?? '')
if (step.signal) process.kill(process.pid, step.signal)
process.exit(step.exit ?? 0)
`

interface Step {
  exit?: number
  signal?: string
  stdout?: string
  stderr?: string
  files?: Array<{ path: string; content: string }>
}

interface FakeInstallation {
  root: string
  cli: string
  planPath: string
  counter: string
  calls: () => string[][]
}

const temporaryDirectories: string[] = []
const environmentKeys = ['DSH_CLI', 'DSH_HOME', 'DSH_SMOKE_HOME', 'HOME', 'USERPROFILE', 'DSH_FUSION_PRESET_COMPAT', 'FAKE_DSH_PLAN', 'FAKE_DSH_COUNTER', 'DSH_SMOKE_PLUGIN_SOURCE']
const savedEnvironment = new Map<string, string | undefined>()

for (const key of environmentKeys) savedEnvironment.set(key, process.env[key])

function scratch(prefix = 'm8e-dsh-runtime-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

function makeFakeInstallation(steps: Step[], options: { version?: string; withAppBoot?: boolean } = {}): FakeInstallation {
  const root = scratch()
  const dsh = join(root, 'node_modules', '@deepseek-ai', 'dsh')
  mkdirSync(join(dsh, 'lib'), { recursive: true })
  writeFileSync(join(dsh, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: options.version ?? '0.3.0-rc.4' }))
  const cli = join(dsh, 'lib', 'bin.js')
  writeFileSync(cli, FAKE_CLI)
  if (options.withAppBoot !== false) {
    const boot = join(root, 'node_modules', '@deepseek-ai', 'dsh-app-boot')
    mkdirSync(boot, { recursive: true })
    writeFileSync(join(boot, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-app-boot', type: 'module', exports: './index.mjs' }))
    writeFileSync(join(boot, 'index.mjs'), 'export const appBoot = true\n')
  }
  const extra = join(root, 'node_modules', 'fake-runtime-module')
  mkdirSync(extra, { recursive: true })
  writeFileSync(join(extra, 'package.json'), JSON.stringify({ name: 'fake-runtime-module', type: 'module', exports: './index.mjs' }))
  writeFileSync(join(extra, 'index.mjs'), 'export const runtimeModule = 1\n')
  const planPath = join(root, 'plan.json')
  writeFileSync(planPath, JSON.stringify(steps))
  const counter = join(root, 'counter')
  writeFileSync(counter, '0')
  process.env.FAKE_DSH_PLAN = planPath
  process.env.FAKE_DSH_COUNTER = counter
  process.env.DSH_CLI = cli
  return {
    root,
    cli,
    planPath,
    counter,
    calls: () => JSON.parse(readFileSync(counter + '.args', 'utf8')) as string[][],
  }
}

function profileManifest(body: Record<string, unknown>): string {
  return JSON.stringify(body, null, 2) + '\n'
}

beforeEach(() => {
  vi.stubEnv('DSH_FUSION_PRESET_COMPAT', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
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

describe('runtime resolution', () => {
  it('exposes the repository anchor and the publishable package', () => {
    expect(REPO_ROOT).toBe(join(import.meta.dirname, '../..'))
    expect(BUNDLE_DIR).toBe(join(REPO_ROOT, 'packages', 'bundle'))
    expect(pluginPackageDir()).toBe(BUNDLE_DIR)
    expect(readBundleManifest().name).toBe('dsh-fusion-preset')
  })

  it('prefers an existing DSH_CLI, refuses a missing one and otherwise resolves the pinned copy', () => {
    const fake = makeFakeInstallation([{ exit: 0 }])
    expect(resolveDshCliPath()).toBe(fake.cli)

    process.env.DSH_CLI = join(fake.root, 'missing.js')
    expect(() => resolveDshCliPath()).toThrow(/DSH_CLI points at a missing file:/u)

    delete process.env.DSH_CLI
    expect(resolveDshCliPath()).toMatch(/node_modules[\\/]@deepseek-ai[\\/]dsh[\\/]lib[\\/]bin\.js$/u)
  })

  it('roots the runtime require and the install anchor at the runtime under test', () => {
    const fake = makeFakeInstallation([{ exit: 0 }])
    const require = runtimeRequire()
    const dshManifest: { version: string } = require('@deepseek-ai/dsh/package.json')
    expect(dshManifest.version).toBe('0.3.0-rc.4')
    expect(realpathSync(resolveInstallAnchor())).toBe(realpathSync(join(fake.root, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')))
  })

  it('loads the runtime app-boot and an arbitrary runtime module by their own paths', async () => {
    makeFakeInstallation([{ exit: 0 }])
    const appBoot: { appBoot: boolean } = await loadAppBoot()
    const runtimeModule: { runtimeModule: number } = await loadRuntimeModule('fake-runtime-module')
    expect(appBoot.appBoot).toBe(true)
    expect(runtimeModule.runtimeModule).toBe(1)
  })

  it('resolves the scratch home from DSH_SMOKE_HOME or the OS temporary directory', () => {
    process.env.DSH_SMOKE_HOME = '/scratch-root'
    expect(resolveScratchHome('compose-1')).toBe(join('/scratch-root', 'compose-1'))
    delete process.env.DSH_SMOKE_HOME
    expect(resolveScratchHome('compose-1')).toBe(join(tmpdir(), 'dsh-fusion-preset-smoke', 'compose-1'))
  })
})

describe('isolated home guard', () => {
  it('refuses the real harness home unless an override is explicit', () => {
    process.env.HOME = '/virtual/operator'
    delete process.env.DSH_SMOKE_HOME
    delete process.env.DSH_HOME
    expect(() => assertIsolatedHome('/virtual/operator/.dsh')).toThrow('refusing to run a smoke against the real harness home (/virtual/operator/.dsh)')

    process.env.DSH_SMOKE_HOME = '/scratch'
    expect(() => assertIsolatedHome('/virtual/operator/.dsh')).not.toThrow()
    delete process.env.DSH_SMOKE_HOME
    process.env.DSH_HOME = '/other'
    expect(() => assertIsolatedHome('/virtual/operator/.dsh')).not.toThrow()
  })

  it('accepts an isolated home and a machine with no user home variable', () => {
    process.env.HOME = '/virtual/operator'
    delete process.env.DSH_SMOKE_HOME
    delete process.env.DSH_HOME
    expect(() => assertIsolatedHome('/virtual/scratch/.dsh')).not.toThrow()
    delete process.env.HOME
    delete process.env.USERPROFILE
    expect(() => assertIsolatedHome('/virtual/operator/.dsh')).not.toThrow()
  })
})

describe('profile copy-import preparation', () => {
  it('writes the copy-import workspace before the first install', () => {
    const home = scratch()
    ensureProfileCopyImport(home, 'fresh')
    const written = readFileSync(join(home, 'profiles', 'fresh', 'pnpm-workspace.yaml'), 'utf8')
    expect(written).toBe('packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\npackageImportMethod: copy\n')
  })

  it('keeps an existing copy setting and adds the setting to a plain mapping', () => {
    const home = scratch()
    const profileDir = join(home, 'profiles', 'existing')
    mkdirSync(profileDir, { recursive: true })
    const file = join(profileDir, 'pnpm-workspace.yaml')
    writeFileSync(file, 'packages:\n  - .\npackageImportMethod: copy\n')
    ensureProfileCopyImport(home, 'existing')
    expect(readFileSync(file, 'utf8')).toBe('packages:\n  - .\npackageImportMethod: copy\n')

    writeFileSync(file, 'packages:\n  - .\n# keep this comment\n')
    ensureProfileCopyImport(home, 'existing')
    const extended = readFileSync(file, 'utf8')
    expect(extended).toContain('# keep this comment')
    expect(extended).toContain('packageImportMethod: copy')
  })

  it('fills an empty or null setting instead of refusing it', () => {
    const home = scratch()
    const profileDir = join(home, 'profiles', 'nullish')
    mkdirSync(profileDir, { recursive: true })
    const file = join(profileDir, 'pnpm-workspace.yaml')
    writeFileSync(file, 'packageImportMethod:\n')
    ensureProfileCopyImport(home, 'nullish')
    expect(readFileSync(file, 'utf8')).toContain('packageImportMethod: copy')
  })

  it('refuses a malformed, non-mapping, anchored, tagged or object setting', () => {
    const home = scratch()
    const profileDir = join(home, 'profiles', 'ambiguous')
    mkdirSync(profileDir, { recursive: true })
    const file = join(profileDir, 'pnpm-workspace.yaml')

    writeFileSync(file, 'a: 1\na: 2\n')
    expect(() => ensureProfileCopyImport(home, 'ambiguous')).toThrow(/cannot extend .*pnpm-workspace\.yaml: /u)

    writeFileSync(file, '- a\n- b\n')
    expect(() => ensureProfileCopyImport(home, 'ambiguous')).toThrow('the top level is not a plain mapping')

    writeFileSync(file, 'packageImportMethod: &anchor copy\n')
    expect(() => ensureProfileCopyImport(home, 'ambiguous')).toThrow('packageImportMethod is not a plain scalar')

    writeFileSync(file, 'packageImportMethod: !!str copy\n')
    expect(() => ensureProfileCopyImport(home, 'ambiguous')).toThrow('packageImportMethod is not a plain scalar')

    writeFileSync(file, 'packageImportMethod:\n  nested: copy\n')
    expect(() => ensureProfileCopyImport(home, 'ambiguous')).toThrow('packageImportMethod is not a plain scalar')
  })
})

describe('CLI invocation', () => {
  it('runs the CLI with inherited stdio and returns its exit code', async () => {
    const fake = makeFakeInstallation([{ exit: 0 }, { exit: 5 }])
    expect(await runDsh(['plugin', 'install'], { DSH_HOME: join(fake.root, 'home') })).toBe(0)
    expect(await runDsh(['plugin', 'install'], { DSH_HOME: join(fake.root, 'home') })).toBe(5)
    expect(fake.calls()[0]).toEqual(['plugin', 'install'])
  })

  it('captures stdout, stderr and the exit code', async () => {
    const fake = makeFakeInstallation([{ exit: 3, stdout: 'out-text', stderr: 'err-text' }])
    const result = await captureDsh(['--version'], { DSH_HOME: join(fake.root, 'home') })
    expect(result).toEqual({ stdout: 'out-text', stderr: 'err-text', code: 3 })
  })

  it('treats a signal-killed child as exit code 1', async () => {
    const fake = makeFakeInstallation([{ signal: 'SIGTERM' }])
    const result = await captureDsh(['plugin', 'install'], { DSH_HOME: join(fake.root, 'home') })
    expect(result.code).toBe(1)
    expect(await runDsh(['plugin', 'install'], { DSH_HOME: join(fake.root, 'home') })).toBe(1)
  })
})

describe('build approval recovery', () => {
  it('starts from the default workspace when no pending file exists yet', async () => {
    const fake = makeFakeInstallation([{ exit: 0 }])
    const home = join(fake.root, 'home')
    mkdirSync(join(home, 'profiles', 'plugin'), { recursive: true })
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const second = await recoverBuildApproval(
      { code: 1, stdout: 'Ignored build scripts: koffi@3.0.0\n', stderr: '' },
      ['plugin', '--profile', 'plugin', 'add', BUNDLE_DIR],
      'plugin',
      home,
    )
    expect(second.code).toBe(0)
    const yaml = readFileSync(join(home, 'profiles', 'plugin', 'pnpm-workspace.yaml'), 'utf8')
    expect(yaml).toContain('allowBuilds:\n  koffi: true')
    expect(logs.join('\n')).toContain('install succeeded after the allowBuilds recovery')
    expect(stdout).toHaveBeenCalled()
  })
})

describe('plugin profile installation', () => {
  const plugin: { name: string; version: string } = readBundleManifest()
  const home = (root: string) => join(root, 'home')

  it('installs into a fresh profile on the first add', async () => {
    const fake = makeFakeInstallation([{ exit: 0 }])
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    expect(fake.calls()).toEqual([['plugin', '--profile', 'plugin', 'add', BUNDLE_DIR]])
    expect(logs.mock.calls.flat().join('\n')).toContain('no build-approval stop')
  })

  it('names a packed tarball source without printing a machine path', async () => {
    const fake = makeFakeInstallation([{ exit: 0 }])
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const tarball = join(fake.root, 'artifact.tgz')
    writeFileSync(tarball, 'bytes')
    expect(await installPluginProfile('plugin', home(fake.root), tarball)).toBe(0)
    expect(logs.mock.calls.flat().join('\n')).toContain('add <tgz>` exited 0')
  })

  it('returns an add failure that needs no recovery when warn mode is off', async () => {
    const fake = makeFakeInstallation([{ exit: 4, stderr: 'ordinary failure\n' }])
    const written: string[] = []
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string) => { written.push(String(chunk)); return true }) as typeof process.stderr.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(4)
    expect(written.join('')).toContain('ordinary failure')
  })

  it('recovers a build-approval stop, approving only koffi, then verifies bundle activation', async () => {
    const fake = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0, other@1.0.0\n',
        files: [{
          path: '$HOME/profiles/plugin/pnpm-workspace.yaml',
          content: 'packages:\n  - .\nallowBuilds:\n  koffi: set this to true or false\n  other: set this to true or false\n',
        }],
      },
      {
        exit: 0,
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }],
      },
    ])
    const logs: string[] = []
    const stdout: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string) => { stdout.push(String(chunk)); return true }) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    expect(fake.calls()).toHaveLength(2)
    expect(logs.join('\n')).toContain('OTHER ignored build scripts were NOT approved:')
    expect(logs.join('\n')).toContain('install succeeded after the allowBuilds recovery')
    const yaml = readFileSync(join(home(fake.root), 'profiles', 'plugin', 'pnpm-workspace.yaml'), 'utf8')
    expect(yaml).toContain('koffi: true')
    expect(yaml).toContain('other: set this to true or false')
    expect(stdout.join('')).toContain('Ignored build scripts: koffi@3.0.0')
  })

  it('appends an allowBuilds block when the pending marker alone signals the stop', async () => {
    const fake = makeFakeInstallation([
      {
        exit: 1,
        stderr: 'ERR_PNPM_IGNORED_BUILDS\n',
        files: [{
          path: '$HOME/profiles/plugin/pnpm-workspace.yaml',
          content: 'packages:\n  - .\nallowBuilds:\n  other: set this to true or false\n',
        }],
      },
      {
        exit: 0,
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }],
      },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    expect(fake.calls()).toHaveLength(2)
  })

  it('starts the recovery from a default workspace when no pending file exists', async () => {
    const fake = makeFakeInstallation([
      { exit: 1, stdout: 'Ignored build scripts: koffi@3.0.0\n' },
      {
        exit: 0,
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }],
      },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    const yaml = readFileSync(join(home(fake.root), 'profiles', 'plugin', 'pnpm-workspace.yaml'), 'utf8')
    expect(yaml).toContain('allowBuilds:\n  koffi: true')
  })

  it('repairs a profile whose activation metadata is missing entirely', async () => {
    const restored = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: {} }) }],
      },
      { exit: 0 },
      { exit: 0 },
      {
        exit: 0,
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }],
      },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(restored.root))).toBe(0)

    const absent = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: {} }) }],
      },
      { exit: 0 },
      { exit: 0 },
      { exit: 0 },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(absent.root))).toBe(1)
  })

  it('reports a second add that still fails after the build approval recovery', async () => {
    const fake = makeFakeInstallation([
      { exit: 1, stdout: 'Ignored build scripts: koffi@3.0.0\n' },
      { exit: 2, stderr: 'still failing\n' },
    ])
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write)
    // The second add fails, so the install reports the failure code after the
    // recovery path rather than claiming success.
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(2)
    expect(logs.join('\n')).toContain('the add still failed after allowBuilds recovery')
  })

  it('grants the exact-version exemption up front in warn mode and continues when it fails', async () => {
    const fake = makeFakeInstallation([{ exit: 3 }, { exit: 0 }])
    process.env.DSH_FUSION_PRESET_COMPAT = 'warn'
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    expect(fake.calls()[0]).toEqual(['plugin', '--profile', 'plugin', 'allow-version', `${plugin.name}@${plugin.version}`, '--dsh-version', '0.3.0-rc.4', '--accept-risk'])
    expect(logs.join('\n')).toContain('up-front allow-version grant exited 3; continuing')
  })

  it('reacts to an allow-version refusal in warn mode and retries the add', async () => {
    const fake = makeFakeInstallation([
      { exit: 0 },
      { exit: 1, stderr: 'run `dsh plugin allow-version` first\n' },
      { exit: 0 },
      { exit: 0, files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }] },
    ])
    process.env.DSH_FUSION_PRESET_COMPAT = 'warn'
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    expect(fake.calls().length).toBeGreaterThanOrEqual(4)
  })

  it('returns a failed version-exemption grant and a failed retry', async () => {
    const grantFailed = makeFakeInstallation([
      { exit: 0 },
      { exit: 1, stderr: 'allow-version required\n' },
      { exit: 6 },
    ])
    process.env.DSH_FUSION_PRESET_COMPAT = 'warn'
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write)
    expect(await installPluginProfile('plugin', home(grantFailed.root))).toBe(6)

    const retryFailed = makeFakeInstallation([
      { exit: 0 },
      { exit: 1, stderr: 'allow-version required\n' },
      { exit: 0 },
      { exit: 7 },
    ])
    process.env.DSH_FUSION_PRESET_COMPAT = 'warn'
    expect(await installPluginProfile('plugin', home(retryFailed.root))).toBe(7)
  })

  it('forces bundle activation through a remove + add cycle', async () => {
    const fake = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [] } } }) }],
      },
      { exit: 0 },
      { exit: 0 },
      { exit: 0, files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: { [plugin.name]: plugin.version }, dsh: { profile: { bundles: [plugin.name] } } }) }] },
    ])
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(fake.root))).toBe(0)
    const calls = fake.calls()
    expect(calls[2]).toEqual(['plugin', '--profile', 'plugin', 'remove', plugin.name])
    expect(logs.join('\n')).toContain('bundle activation confirmed after remove + add')
  })

  it('reports every way the activation repair can fail', async () => {
    const removeFailed = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: {}, dsh: { profile: { bundles: [] } } }) }],
      },
      { exit: 0 },
      { exit: 8, stderr: 'remove refused\n' },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(removeFailed.root))).toBe(8)

    const readdFailed = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: {}, dsh: { profile: { bundles: [] } } }) }],
      },
      { exit: 0 },
      { exit: 0 },
      { exit: 9, stderr: 'add refused\n' },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(readdFailed.root))).toBe(9)

    const stillAbsent = makeFakeInstallation([
      {
        exit: 1,
        stdout: 'Ignored build scripts: koffi@3.0.0\n',
        files: [{ path: '$HOME/profiles/plugin/package.json', content: profileManifest({ dependencies: {}, dsh: { profile: { bundles: [] } } }) }],
      },
      { exit: 0 },
      { exit: 0 },
      { exit: 0 },
    ])
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write)
    expect(await installPluginProfile('plugin', home(stillAbsent.root))).toBe(1)
  })
})

describe('scripted provider fixtures', () => {
  it('wraps a run_code program in one scoped function body reported through inspect', () => {
    const steps = [
      { whenContains: 'TASK', tool: { name: 'run_code', args: { code: 'return await tools.collab_handoff({ kind: \'delegate\' })', description: 'probe' } } },
    ]
    const parsed: { whenContains: string; tool: { name: string; args: { code: string; description: string } } }[] = JSON.parse(scriptedProviderJson(steps))
    expect(parsed[0]!.tool.args.code).toBe('inspect(JSON.stringify(await (async () => {\nreturn await tools.collab_handoff({ kind: \'delegate\' })\n})(), null, 2))')
    expect(parsed[0]!.tool.args.description).toBe('probe')
    expect(parsed[0]!.whenContains).toBe('TASK')
  })

  it('leaves non-run_code tools and text steps untouched', () => {
    const steps = [
      { whenContains: 'A', tool: { name: 'write_file', args: { path: 'a.mjs', content: 'x' } } },
      { whenContains: 'B', text: 'done' },
      { tool: { name: 'run_code', args: { code: 'const a = 1', description: 'no whenContains' } } },
    ]
    const parsed = JSON.parse(scriptedProviderJson(steps)) as typeof steps
    expect(parsed[0]).toEqual(steps[0])
    expect(parsed[1]).toEqual(steps[1])
    expect(parsed[2]!.tool.args.code).toBe('inspect(JSON.stringify(await (async () => {\nconst a = 1\n})(), null, 2))')
  })

  it('retains step metadata and capture fields around the wrapped call', () => {
    const steps = [{
      whenContains: 'C',
      capture: { batchId: 'Batch: (\\S+)', continuationRef: 'Continuation: (\\S+)' },
      tool: { name: 'run_code', args: { code: 'return { ok: true }', description: 'd', extra: 'kept' } },
      note: 'preserved',
    }]
    const parsed = JSON.parse(scriptedProviderJson(steps)) as Record<string, unknown>[]
    expect(parsed[0]!.capture).toEqual({ batchId: 'Batch: (\\S+)', continuationRef: 'Continuation: (\\S+)' })
    expect(parsed[0]!.note).toBe('preserved')
    const tool = parsed[0]!.tool as { args: Record<string, unknown> }
    expect(tool.args.description).toBe('d')
    expect(tool.args.extra).toBe('kept')
    expect(tool.args.code).toBe('inspect(JSON.stringify(await (async () => {\nreturn { ok: true }\n})(), null, 2))')
  })
})
