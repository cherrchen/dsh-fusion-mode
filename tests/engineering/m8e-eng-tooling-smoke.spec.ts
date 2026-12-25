import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The composition smokes.
 *
 * `smoke:compose` runs against a scripted `dsh` CLI in a scratch home: real
 * profile files, real YAML dumps and real assertions, with only the upstream
 * harness replaced. `smoke:packed` is driven by a recorded child process, so
 * its artifact/home hand-off and its cleanup policy are what the assertions
 * describe.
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
process.exit(step.exit ?? 0)
`

interface Step {
  exit?: number
  stdout?: string
  stderr?: string
  files?: Array<{ path: string; content: string }>
}

const temporaryDirectories: string[] = []
const environmentKeys = ['DSH_CLI', 'DSH_HOME', 'DSH_SMOKE_HOME', 'DSH_SMOKE_KEEP', 'DSH_SMOKE_PLUGIN_SOURCE', 'FAKE_DSH_PLAN', 'FAKE_DSH_COUNTER']
const savedEnvironment = new Map<string, string | undefined>()
for (const key of environmentKeys) savedEnvironment.set(key, process.env[key])

function scratch(prefix = 'm8e-smoke-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

function makeFakeCli(root: string, steps: Step[]) {
  const dsh = join(root, 'node_modules', '@deepseek-ai', 'dsh')
  mkdirSync(join(dsh, 'lib'), { recursive: true })
  writeFileSync(join(dsh, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.4' }))
  const cli = join(dsh, 'lib', 'bin.js')
  writeFileSync(cli, FAKE_CLI)
  const planPath = join(root, 'plan.json')
  writeFileSync(planPath, JSON.stringify(steps))
  const counter = join(root, 'counter')
  writeFileSync(counter, '0')
  process.env.DSH_CLI = cli
  process.env.FAKE_DSH_PLAN = planPath
  process.env.FAKE_DSH_COUNTER = counter
  return { cli, counter, calls: () => JSON.parse(readFileSync(counter + '.args', 'utf8')) as string[][] }
}

const baselineRows = [
  '- id: core',
  '  name: dsh-core',
  '- null',
  '- name: no-identity-row',
  '- id: tools',
  '  name: dsh-tools',
].join('\n') + '\n'

const composedRows = [
  '- id: dsh-fusion-preset-compat',
  '  name: dsh-fusion-preset/compat',
  '- id: core',
  '  name: dsh-core',
  '- null',
  '- id: dsh-fusion-preset-service',
  '  name: dsh-fusion-preset',
  '- id: dsh-fusion-preset-mode',
  '  name: dsh-fusion-preset/mode',
  '- id: dsh-fusion-preset-client',
  '  name: dsh-fusion-preset/client',
  '- name: no-identity-row',
  '- id: tools',
  '  name: dsh-tools',
].join('\n') + '\n'

function profileFile(content: string) {
  return { path: '$HOME/profiles/fusion-plugin/package.json', content }
}

function composeSteps(options: {
  pluginManifest: string
  dumpOverride?: Record<string, string>
  installExit?: number
  installStderr?: string
  pluginDumpStderr?: string
}): Step[] {
  const dumps = options.dumpOverride ?? {}
  return [
    { exit: 0 },
    {
      exit: options.installExit ?? 0,
      stderr: options.installStderr ?? '',
      files: [profileFile(options.pluginManifest)],
    },
    { exit: 0, stdout: dumps.baseline ?? baselineRows },
    { exit: 0, stdout: dumps.plugin ?? composedRows, stderr: options.pluginDumpStderr ?? '' },
    { exit: 0, stdout: dumps.disabled ?? baselineRows },
    { exit: 0, stdout: dumps.reenabled ?? composedRows },
    {
      exit: 0,
      files: [profileFile(JSON.stringify({ dependencies: {}, dsh: { profile: { bundles: [] } } }, null, 2) + '\n')],
    },
    { exit: 0, stdout: dumps.uninstalled ?? baselineRows },
  ]
}

const pluginManifest = JSON.stringify({
  dependencies: { 'dsh-fusion-preset': '0.0.0' },
  dsh: { profile: { bundles: ['dsh-fusion-preset', 'upstream-bundle'] } },
}, null, 2) + '\n'

interface ComposeResult {
  logs: string[]
  errors: string[]
  thrown: Error | null
  home: string
}

async function runCompose(steps: Step[], options: { keep?: boolean; hideBundle?: boolean } = {}): Promise<ComposeResult> {
  const root = scratch()
  makeFakeCli(root, steps)
  const home = join(root, 'home')
  process.env.DSH_SMOKE_HOME = home
  if (options.keep === true) process.env.DSH_SMOKE_KEEP = '1'
  else delete process.env.DSH_SMOKE_KEEP
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  vi.doMock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    return {
      ...real,
      existsSync: (path: string | URL) => {
        if (options.hideBundle === true && String(path).endsWith(join('packages', 'bundle', 'lib', 'index.js'))) return false
        return real.existsSync(path)
      },
    }
  })
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/smoke-compose.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    vi.doUnmock('node:fs')
    vi.resetModules()
  }
  return { logs, errors, thrown, home }
}

beforeEach(() => {
  vi.stubEnv('DSH_FUSION_PRESET_COMPAT', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.doUnmock('node:child_process')
  vi.doUnmock('../../scripts/check-pack.mjs')
  vi.doUnmock('../../scripts/lib/dsh-runtime.mjs')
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

describe('composition smoke', () => {
  it('accepts the composed profile, the disabled bundle and the uninstalled bundle', async () => {
    const result = await runCompose(composeSteps({ pluginManifest }))
    expect(result.thrown).toBeNull()
    expect(result.errors).toEqual([])
    const output = result.logs.join('\n')
    expect(output).toContain('[smoke:compose] scratch home:')
    expect(output).toMatch(/\[smoke:compose\] \d+ passed, 0 failed, 0 skipped/u)
    expect(existsSync(join(result.home, 'compose-' + String(process.pid)))).toBe(false)
  })

  it('keeps the scratch home when the operator asks for it', async () => {
    const result = await runCompose(composeSteps({ pluginManifest }), { keep: true })
    expect(result.thrown).toBeNull()
    expect(existsSync(join(result.home, 'compose-' + String(process.pid)))).toBe(true)
    expect(result.logs.join('\n')).toContain('kept scratch home at ' + join(result.home, 'compose-' + String(process.pid)))
  })

  it('refuses to run before the bundle is built', async () => {
    const result = await runCompose(composeSteps({ pluginManifest }), { hideBundle: true })
    expect(result.thrown?.message).toBe('packages/bundle/lib/ is missing — run `pnpm build` before the smoke')
  })

  it('reports a dump that is not a YAML row array', async () => {
    const result = await runCompose(composeSteps({ pluginManifest, dumpOverride: { baseline: 'not-an-array\n' } }))
    expect(result.thrown?.message).toBe('fusion-baseline: --dump-config did not print a YAML array')
  })

  it('fails the run when an inserted row is wrong, disabled or misordered', async () => {
    const broken = composedRows
      .replace('  name: dsh-fusion-preset/compat', '  name: another-package')
      .replace('  name: dsh-fusion-preset/mode', '  name: dsh-fusion-preset/mode\n  disabled: true')
    const result = await runCompose(composeSteps({ pluginManifest, dumpOverride: { plugin: broken, reenabled: broken } }))
    expect(result.thrown?.message).toBe('smoke:compose failed')
    const output = result.errors.join('\n')
    expect(output).toContain('✗ dsh-fusion-preset-compat resolves inside dsh-fusion-preset')
    expect(output).toContain('✗ dsh-fusion-preset-mode is enabled')
    expect(output).toContain('failed')
  })

  it('reports a profile that disagrees with the composed tree', async () => {
    const renamedBaseline = composedRows.replace('  name: dsh-core', '  name: dsh-core-renamed')
    const profileOnly = composedRows
    const steps: Step[] = [
      { exit: 0 },
      {
        exit: 0,
        files: [profileFile(JSON.stringify({ dependencies: { 'dsh-fusion-preset': '0.0.0' }, dsh: {} }, null, 2) + '\n')],
      },
      { exit: 0, stdout: baselineRows },
      { exit: 0, stdout: renamedBaseline },
      { exit: 0, stdout: profileOnly },
      { exit: 0, stdout: composedRows },
      { exit: 0, files: [profileFile(JSON.stringify({ dependencies: {} }, null, 2) + '\n')] },
      { exit: 0, stdout: profileOnly },
    ]
    const result = await runCompose(steps)
    expect(result.thrown?.message).toBe('smoke:compose failed')
    const output = result.errors.join('\n')
    expect(output).toContain('✗ the profile records the bundle as enabled')
    expect(output).toContain('✗ no upstream row differs')
    expect(output).toContain('✗ a disabled bundle contributes no plugin rows')
    expect(output).toContain('✗ an uninstalled plugin contributes no rows')
  })

  it('reports a failed install and unmatched patch rows without claiming success', async () => {
    const result = await runCompose(composeSteps({
      pluginManifest,
      installExit: 3,
      installStderr: 'robot row not found\n',
      pluginDumpStderr: 'module not found: dsh-fusion-preset/mode\n',
    }))
    expect(result.thrown?.message).toBe('smoke:compose failed')
    const output = result.errors.join('\n')
    expect(output).toContain('✗ plugin installed into a profile through `dsh plugin add`')
    expect(output).toContain('✗ dsh reports no unmatched patch rows for fusion-plugin')
  })
})

interface SpawnRecord {
  command: string
  args: string[]
  options: { env: Record<string, string | undefined>; stdio: string }
}

function fakeChild(behaviour: { code?: number | null; error?: Error }) {
  const child = new EventEmitter()
  queueMicrotask(() => {
    if (behaviour.error !== undefined) child.emit('error', behaviour.error)
    else child.emit('close', behaviour.code === undefined ? 0 : behaviour.code)
  })
  return child
}

async function runPacked(options: {
  behaviour: { code?: number | null; error?: Error }
  keep?: boolean
  hideBundle?: boolean
  explicitTarball?: boolean
}) {
  const packDir = scratch('m8e-pack-dir-')
  const tarball = join(packDir, 'dsh-fusion-preset-0.0.0.tgz')
  writeFileSync(tarball, 'tarball')
  const smokeHome = join(tmpdir(), `dsh-packed-${String(process.pid)}`)
  rmSync(smokeHome, { recursive: true, force: true })
  mkdirSync(smokeHome, { recursive: true })
  writeFileSync(join(smokeHome, 'marker.txt'), 'x')
  if (options.keep === true) process.env.DSH_SMOKE_KEEP = '1'
  else delete process.env.DSH_SMOKE_KEEP
  // `--tarball` mode is read from the process arguments: an explicit release
  // candidate replaces the smoke's own pack and is never cleaned up.
  const savedArgv = process.argv
  let explicitPath: string | undefined
  if (options.explicitTarball === true) {
    const explicitDir = scratch('m8e-explicit-pack-')
    explicitPath = join(explicitDir, 'explicit-candidate.tgz')
    writeFileSync(explicitPath, 'explicit-tarball-bytes')
    process.argv = [...process.argv, '--tarball', explicitPath]
  }
  const calls: SpawnRecord[] = []
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
  vi.doMock('node:child_process', () => ({
    spawn: (command: string, args: string[], spawnOptions: SpawnRecord['options']) => {
      calls.push({ command, args: [...args], options: spawnOptions })
      return fakeChild(options.behaviour)
    },
  }))
  vi.doMock('../../scripts/check-pack.mjs', async importOriginal => ({
    ...(await importOriginal<typeof import('../../scripts/check-pack.mjs')>()),
    packTarball: () => ({ dir: packDir, tarball }),
  }))
  vi.doMock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    return {
      ...real,
      existsSync: (path: string | URL) => {
        if (options.hideBundle === true && String(path).endsWith(join('packages', 'bundle', 'lib', 'index.js'))) return false
        return real.existsSync(path)
      },
    }
  })
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/smoke-packed.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.argv = savedArgv
    vi.doUnmock('node:fs')
    vi.doUnmock('node:child_process')
    vi.doUnmock('../../scripts/check-pack.mjs')
    vi.resetModules()
  }
  return { calls, logs, errors, thrown, smokeHome, packDir, tarball, explicitPath }
}

describe('packed smoke', () => {
  it('runs the composition smoke against the packed artifact and cleans every scratch directory', async () => {
    const result = await runPacked({ behaviour: { code: 0 } })
    expect(result.thrown).toBeNull()
    expect(result.calls).toHaveLength(1)
    const [call] = result.calls
    expect(call?.args[0]).toMatch(/scripts[\\/]smoke-compose\.mjs$/u)
    expect(call?.options.env.DSH_SMOKE_PLUGIN_SOURCE).toBe(result.tarball)
    expect(call?.options.env.DSH_SMOKE_HOME).toBe(result.smokeHome)
    expect(call?.options.env.DSH_SMOKE_DEFER_HOME_CLEANUP).toBe('1')
    expect(result.logs).toContain('[smoke:packed] packed artifact: ' + result.tarball)
    expect(result.logs).toContain('[smoke:packed] child closed; removing scratch home')
    expect(result.logs).toContain('[smoke:packed] the packed artifact passed the composition smoke')
    expect(existsSync(result.smokeHome)).toBe(false)
    expect(existsSync(result.packDir)).toBe(false)
  })

  it('keeps the scratch home root but still removes the pack directory', async () => {
    const result = await runPacked({ behaviour: { code: 0 }, keep: true })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[smoke:packed] kept scratch home root at ' + result.smokeHome)
    expect(existsSync(result.smokeHome)).toBe(true)
    expect(existsSync(result.packDir)).toBe(false)
  })

  it('forwards a failed composition smoke as its exit code', async () => {
    const result = await runPacked({ behaviour: { code: 2 } })
    expect(result.thrown?.message).toBe('EXIT:2')
    expect(result.errors.join('\n')).toContain('the packed artifact failed the composition smoke (exit 2)')
    expect(existsSync(result.smokeHome)).toBe(false)
  })

  it('treats a signal-killed child as exit code 1', async () => {
    const result = await runPacked({ behaviour: { code: null } })
    expect(result.thrown?.message).toBe('EXIT:1')
  })

  it('propagates a spawn error after cleaning the scratch directories', async () => {
    const result = await runPacked({ behaviour: { error: new Error('spawn failed') } })
    expect(result.thrown?.message).toBe('spawn failed')
    expect(existsSync(result.smokeHome)).toBe(false)
    expect(existsSync(result.packDir)).toBe(false)
  })

  it('refuses to run before the bundle is built', async () => {
    const result = await runPacked({ behaviour: { code: 0 }, hideBundle: true })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors.join('\n')).toContain('lib/ is missing — run `pnpm build` before the smoke')
  })

  it('smokes the explicit --tarball candidate and never cleans the borrowed evidence', async () => {
    const result = await runPacked({ behaviour: { code: 0 }, explicitTarball: true })
    expect(result.thrown).toBeNull()
    const [call] = result.calls
    expect(result.explicitPath).toBeDefined()
    expect(call?.options.env.DSH_SMOKE_PLUGIN_SOURCE).toBe(result.explicitPath)
    expect(result.logs).toContain('[smoke:packed] packed artifact: ' + String(result.explicitPath))
    expect(result.logs).toContain('[smoke:packed] the packed artifact passed the composition smoke')
    // The borrowed-candidate branch keeps the pipeline's evidence in place:
    // neither the tarball nor the harness pack directory is the smoke's to delete.
    expect(existsSync(String(result.explicitPath))).toBe(true)
    expect(existsSync(result.smokeHome)).toBe(false)
  })
})
