import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Spawn behavior for the module CLI bootstrap cases: a successful child or a non-Error rejection. */
const control = vi.hoisted(() => ({
  mode: 'success' as 'success' | 'string-failure',
  directory: '',
  failure: 'synthetic ChildProcess failure',
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const { EventEmitter } = await import('node:events')
  const spawn = (): import('node:child_process').ChildProcess => {
    if (control.mode === 'string-failure') throw control.failure
    writeFileSync(join(control.directory, 'run-manifest.json'), JSON.stringify({
      runId: randomUUID(),
      environment: { platform: process.platform, arch: process.arch, node: process.version, v8: process.versions.v8 },
    }) + '\n')
    const child = Object.assign(new EventEmitter(), { pid: 4242 })
    queueMicrotask(() => child.emit('close', 0, null))
    return child as unknown as import('node:child_process').ChildProcess
  }
  return { ...actual, spawn }
})

const repoRoot = realpathSync(process.cwd())
const modulePath = fileURLToPath(new URL('../../scripts/coverage/formal-evidence.mjs', import.meta.url))
const originalArgv = process.argv.slice()
const originalExitCode = process.exitCode
const temporary: string[] = []
let log: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  process.argv = originalArgv.slice()
  process.exitCode = undefined
  control.mode = 'success'
  log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  process.argv = originalArgv.slice()
  process.exitCode = originalExitCode
  log.mockRestore()
  error.mockRestore()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** A new collect directory whose parent exists, so the sealed-run child only creates the leaf. */
function collectDirectory(): string {
  const parent = join(repoRoot, '.work', 'cov', 'formal2-cli')
  mkdirSync(parent, { recursive: true })
  const directory = join(parent, 'collect-' + randomUUID())
  temporary.push(directory)
  control.directory = directory
  return directory
}

/** Import the module with argv naming it, so the real top-level CLI dispatch executes in-process. */
async function importAsCli(...args: string[]): Promise<void> {
  vi.resetModules()
  process.argv = [process.execPath, modulePath, ...args]
  await import('../../scripts/coverage/formal-evidence.mjs')
}

/** Wait for the detached CLI dispatch to settle its exit code. */
async function settle(timeoutMs: number): Promise<number> {
  const started = Date.now()
  while (process.exitCode === undefined) {
    if (Date.now() - started > timeoutMs) throw new Error('module CLI bootstrap did not settle')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  return process.exitCode
}

describe('formal-evidence module CLI bootstrap', () => {
  it('runs a successful collect dispatch and its exit-code update when argv names the module', async () => {
    const directory = collectDirectory()
    await importAsCli('collect', 'vitest', directory)
    expect(await settle(60_000)).toBe(0)
    expect(error.mock.calls).toEqual([])
    const printed = JSON.parse(String(log.mock.calls.at(-1)?.[0]))
    expect(printed).toMatchObject({ environment: { platform: process.platform, node: process.version } })
    expect(printed.sha256).toMatch(/^[a-f0-9]{64}$/)
    const layer = JSON.parse(readFileSync(join(directory, 'layer-manifest.json'), 'utf8'))
    expect(printed.layerId).toBe(layer.layerId)
    expect(layer).toMatchObject({ layer: 'vitest', scenario: 'vitest', root: repoRoot })
  }, 90_000)

  it('reports an Error rejection through the guard catch and marks the process failed', async () => {
    await importAsCli('bogus-command')
    expect(await settle(30_000)).toBe(2)
    expect(String(error.mock.calls.at(-1)?.[0])).toMatch(/usage: pilot/)
    expect(log.mock.calls).toEqual([])
  }, 60_000)

  it('stringifies a non-Error rejection through the guard catch', async () => {
    const directory = collectDirectory()
    control.mode = 'string-failure'
    await importAsCli('collect', 'vitest', directory)
    expect(await settle(30_000)).toBe(2)
    expect(error.mock.calls.at(-1)?.[0]).toBe(control.failure)
  }, 60_000)
})
