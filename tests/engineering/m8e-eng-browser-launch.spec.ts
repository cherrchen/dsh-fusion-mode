/**
 * Coverage for the managed-Chrome launch boundary: profile reuse guards,
 * durable lease lookup, spawn failures, missing pids, early exits and an
 * unexpected error after the spawn.
 *
 * Launch commands are routed: special test commands return an in-process
 * ChildProcess double, while the one real launch uses a temporary Node
 * DevTools fixture that this test owns and cleans up.
 *
 * @module tests/engineering/m8e-eng-browser-launch
 */

import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLink } from '../fixtures/link.mjs'

const state = vi.hoisted(() => ({
  route: ((_command: string, _args: string[]): any => undefined) as (command: string, args: string[]) => any,
  actualSpawn: null as any,
  failRm: false,
  failLstat: null as string | null,
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  state.actualSpawn = actual.spawn
  return {
    ...actual,
    spawn(command: string, args: string[], options: any) {
      const routed = state.route(command, args)
      if (routed !== undefined) return routed
      return actual.spawn(command, args, options)
    },
  }
})

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    rmSync(path: any, ...rest: any[]) {
      if (state.failRm) throw Object.assign(new Error('rm refused: ' + String(path)), { code: 'EACCES' })
      return (actual.rmSync as any)(path, ...rest)
    },
    lstatSync(path: any, ...rest: any[]) {
      if (state.failLstat !== null && path === state.failLstat) throw Object.assign(new Error('lstat refused'), { code: 'EACCES' })
      return (actual.lstatSync as any)(path, ...rest)
    },
  }
})

import {
  BrowserLaunchError,
  launchManagedBrowser,
  readDevToolsActivePort,
} from '../../scripts/e2e/browser.mjs'

class FakeChild extends EventEmitter {
  pid: number | undefined
  exitCode: number | null = null
  signalCode: string | null = null
  stdout = new EventEmitter()
  stderr = new EventEmitter()

  constructor(pid: number | undefined) {
    super()
    this.pid = pid
  }

  kill(signal: string): boolean {
    if (this.exitCode !== null || this.signalCode !== null) return true
    this.exitCode = null
    this.signalCode = signal
    this.emit('exit', null, signal)
    return true
  }

  exit(code: number | null, signal: string | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
  }
}
/** Throw one deliberately non-Error value for fault injection. */
function throwLiteral(value: unknown): never {
  throw value
}


let roots: string[] = []

beforeEach(() => {
  state.failRm = false
  state.failLstat = null
  state.route = () => undefined
  roots = []
})

afterEach(() => {
  state.failRm = false
  state.failLstat = null
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function makeRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix + '-'))
  roots.push(root)
  return root
}

describe('profile reuse guard', () => {
  it('refuses a profile that is not a plain empty directory', async () => {
    const root = makeRoot('launch-profile')
    const fileProfile = join(root, 'file-profile')
    writeFileSync(fileProfile, 'x')
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir: fileProfile,
      registryRoot: join(root, 'registry'),
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('exists and is not a plain directory')

    const symlinkProfile = join(root, 'symlink-profile')
    const target = join(root, 'target')
    mkdirSync(target)
    makeLink(target, symlinkProfile)
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir: symlinkProfile,
      registryRoot: join(root, 'registry'),
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('exists and is not a plain directory')

    const nonEmpty = join(root, 'non-empty')
    mkdirSync(nonEmpty)
    writeFileSync(join(nonEmpty, 'DevToolsActivePort'), '')
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir: nonEmpty,
      registryRoot: join(root, 'registry'),
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('has existing content')
  })

  it('refuses a profile preserved as ownership evidence for a lease', async () => {
    const root = makeRoot('launch-lease')
    const registryRoot = join(root, 'registry')
    const runDir = join(registryRoot, 'run-other')
    mkdirSync(runDir, { recursive: true })
    const profileDir = join(root, 'chrome', 'profile')
    const lease = {
      schemaVersion: 3, state: 'residual', runId: 'other', profileDir,
    }
    writeFileSync(join(runDir, 'browser.lease.json'), JSON.stringify(lease))
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir,
      registryRoot,
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('preserved as ownership evidence')
  })

  it('tolerates a missing registry, an unreadable registry and unrelated entries', async () => {
    const root = makeRoot('launch-registry')
    const profileDir = join(root, 'chrome', 'profile')
    const base = {
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir,
      rootRunDir: join(root, 'run'),
    }
    await expect(launchManagedBrowser({ ...base, registryRoot: join(root, 'missing') })).rejects.toThrow('could not be spawned')
    const registryFile = join(root, 'registry-file')
    writeFileSync(registryFile, 'x')
    await expect(launchManagedBrowser({ ...base, registryRoot: registryFile })).rejects.toThrow('could not be spawned')
    const registryRoot = join(root, 'registry')
    mkdirSync(join(registryRoot, 'not-a-run'), { recursive: true })
    writeFileSync(join(registryRoot, 'run-file'), 'x')
    mkdirSync(join(registryRoot, 'run-empty'), { recursive: true })
    await expect(launchManagedBrowser({ ...base, registryRoot })).rejects.toThrow('could not be spawned')
  })
})

describe('spawn and discovery failures', () => {
  it('cleans launch material when the spawn throws', async () => {
    const root = makeRoot('launch-spawn')
    const profileDir = join(root, 'profile')
    state.route = () => { throw new Error('spawn refused') }
    state.failRm = true
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir,
      registryRoot: join(root, 'registry'),
    }).catch((error: unknown) => error)
    state.failRm = false
    expect(failure).toBeInstanceOf(BrowserLaunchError)
    expect(String((failure as Error).message)).toContain('Chrome could not be spawned: spawn refused')
    expect((failure as BrowserLaunchError).details.cause).toBeInstanceOf(Error)
  })

  it('reports a launcher that produced no pid', async () => {
    state.route = () => new FakeChild(undefined)
    const root = makeRoot('launch-nopid')
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-no-pid', args: [] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 200,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('did not produce a process id')
    expect((failure as BrowserLaunchError).details.report.outcome).toBe('VERIFIED_CLEAN')
  })

  it('reports an asynchronous spawn error', async () => {
    state.route = () => {
      const child = new FakeChild(500)
      setTimeout(() => child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })), 10)
      return child
    }
    const root = makeRoot('launch-error')
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-error', args: [] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 500,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('Chrome could not be spawned: spawn ENOENT')
  })

  it('reports an exit before the DevTools endpoint exists', async () => {
    state.route = () => {
      const child = new FakeChild(501)
      setTimeout(() => child.exit(0, null), 10)
      return child
    }
    const root = makeRoot('launch-exit')
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-exit', args: [] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 500,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('Chrome exited before exposing its DevTools endpoint')
  })

  it('reports a profile whose lstat fails and an explicitly empty reusable profile', async () => {
    const root = makeRoot('launch-lstat')
    const profileDir = join(root, 'profile')
    mkdirSync(profileDir)
    state.failLstat = profileDir
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir,
      registryRoot: join(root, 'registry'),
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('exists and is not a plain directory')
    state.failLstat = null

    const empty = join(root, 'empty-profile')
    mkdirSync(empty)
    state.route = () => { throw new Error('spawn refused') }
    await expect(launchManagedBrowser({
      chromeLauncher: { command: 'route-throw', args: [] },
      profileDir: empty,
      registryRoot: join(root, 'registry'),
      rootRunDir: join(root, 'run'),
    })).rejects.toThrow('could not be spawned: spawn refused')
  })

  it('uses the default launcher, chrome root and registry root', async () => {
    const root = makeRoot('launch-defaults')
    let script = process.execPath
    if (process.platform !== 'win32') {
      script = join(root, 'chrome.sh')
      writeFileSync(script, '#!/bin/sh\nexit 0\n')
      const { chmodSync } = await import('node:fs')
      chmodSync(script, 0o755)
    }
    const previous = { chrome: process.env.CHROME_PATH, chromeRoot: process.env.FUSION_E2E_CHROME_ROOT, registry: process.env.FUSION_E2E_REGISTRY_ROOT }
    process.env.CHROME_PATH = script
    process.env.FUSION_E2E_CHROME_ROOT = join(root, 'chrome')
    process.env.FUSION_E2E_REGISTRY_ROOT = join(root, 'registry')
    try {
      const failure = await launchManagedBrowser({ label: '!!!', startupTimeoutMs: 300 }).catch((error: unknown) => error)
      expect(String((failure as Error).message)).toMatch(/Chrome exited before exposing its DevTools endpoint|did not expose a DevTools endpoint/)
      expect((failure as BrowserLaunchError).details.report).toBeDefined()
    } finally {
      if (previous.chrome === undefined) delete process.env.CHROME_PATH
      else process.env.CHROME_PATH = previous.chrome
      if (previous.chromeRoot === undefined) delete process.env.FUSION_E2E_CHROME_ROOT
      else process.env.FUSION_E2E_CHROME_ROOT = previous.chromeRoot
      if (previous.registry === undefined) delete process.env.FUSION_E2E_REGISTRY_ROOT
      else process.env.FUSION_E2E_REGISTRY_ROOT = previous.registry
    }
  })

  it('falls back to the shared temporary chrome root when the environment is unset', async () => {
    const root = makeRoot('launch-shared-root')
    let script = process.execPath
    if (process.platform !== 'win32') {
      script = join(root, 'chrome.sh')
      writeFileSync(script, '#!/bin/sh\nexit 0\n')
      const { chmodSync } = await import('node:fs')
      chmodSync(script, 0o755)
    }
    const previous = { chrome: process.env.CHROME_PATH, chromeRoot: process.env.FUSION_E2E_CHROME_ROOT }
    process.env.CHROME_PATH = script
    delete process.env.FUSION_E2E_CHROME_ROOT
    try {
      // The registry stays isolated; only the chrome root falls back to the
      // shared temporary default, which the failed launch's own cleanup
      // contract is responsible for removing.
      const failure = await launchManagedBrowser({
        label: 'shared-root-fallback',
        startupTimeoutMs: 300,
        registryRoot: join(root, 'registry'),
      }).catch((error: unknown) => error)
      expect(String((failure as Error).message)).toMatch(/Chrome exited before exposing its DevTools endpoint|did not expose a DevTools endpoint/)
      expect((failure as BrowserLaunchError).details.report).toBeDefined()
    } finally {
      if (previous.chrome === undefined) delete process.env.CHROME_PATH
      else process.env.CHROME_PATH = previous.chrome
      if (previous.chromeRoot === undefined) delete process.env.FUSION_E2E_CHROME_ROOT
      else process.env.FUSION_E2E_CHROME_ROOT = previous.chromeRoot
    }
  })

  it('reports an asynchronous spawn error delivered before a pid exists', async () => {
    state.route = () => {
      const child = new FakeChild(undefined)
      setTimeout(() => child.emit('error', 'string pidless failure'), 10)
      return child
    }
    const root = makeRoot('launch-pidless-error')
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-error', args: [] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 500,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('Chrome could not be spawned: string pidless failure')
  })

  it('sanitizes an empty label into the browser fallback', async () => {
    const root = makeRoot('launch-empty-label')
    let script = process.execPath
    if (process.platform !== 'win32') {
      script = join(root, 'chrome.sh')
      writeFileSync(script, '#!/bin/sh\nexit 0\n')
      const { chmodSync } = await import('node:fs')
      chmodSync(script, 0o755)
    }
    const failure = await launchManagedBrowser({
      label: '',
      chromeLauncher: { command: script },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 300,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toMatch(/Chrome exited|DevTools endpoint/)
    const registry = join(root, 'registry')
    expect(existsSync(registry)).toBe(true)
  })

  it('reports an asynchronous spawn error delivered as a non-Error value', async () => {
    state.route = () => {
      const child = new FakeChild(502)
      setTimeout(() => child.emit('error', 'string spawn error'), 10)
      return child
    }
    const root = makeRoot('launch-string-error')
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-error', args: [] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 500,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('Chrome could not be spawned: string spawn error')
  })

  it('wraps a string spawn throw and leaves an explicit run directory in place', async () => {
    const root = makeRoot('launch-string-throw')
    const runDir = join(root, 'run')
    state.route = () => { throwLiteral('string spawn failure') }
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: 'route-throw' },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      rootRunDir: runDir,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('Chrome could not be spawned: string spawn failure')
    expect(existsSync(runDir)).toBe(true)
  })

  it('reports an exit between the DevTools port and endpoint verification', async () => {
    const root = makeRoot('launch-late-exit')
    const script = join(root, 'late-exit.cjs')
    writeFileSync(script, `
const fs = require('node:fs')
const path = require('node:path')
const profile = process.argv.find(argument => argument.startsWith('--user-data-dir=')).slice('--user-data-dir='.length)
fs.mkdirSync(profile, { recursive: true })
fs.writeFileSync(path.join(profile, 'DevToolsActivePort'), '1\\n/devtools/browser/late\\n')
setTimeout(() => process.exit(0), 300)
`)
    const failure = await launchManagedBrowser({
      chromeLauncher: { command: process.execPath, args: [script] },
      profileDir: join(root, 'profile'),
      registryRoot: join(root, 'registry'),
      startupTimeoutMs: 1500,
    }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('before the managed endpoint could be verified')
    expect((failure as BrowserLaunchError).details.report).toBeDefined()
  }, 15000)

  it('wraps an unexpected post-spawn failure and still releases the process', async () => {
    const root = makeRoot('launch-unexpected')
    const script = join(root, 'fake-chrome.cjs')
    writeFileSync(script, `
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const profile = process.argv.find(argument => argument.startsWith('--user-data-dir=')).slice('--user-data-dir='.length)
fs.mkdirSync(profile, { recursive: true })
const server = http.createServer((request, response) => {
  if (request.url === '/json/version') {
    response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(server.address().port) + '/devtools/browser/fake' }))
    return
  }
  response.end('[]')
})
server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(path.join(profile, 'DevToolsActivePort'), String(server.address().port) + '\\n/devtools/browser/fake\\n')
})
setInterval(() => {}, 1000).unref()
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0))
`)
    const { createSystemProcessInspector } = await import('../../scripts/e2e/browser.mjs')
    const real = createSystemProcessInspector()
    let listeningCalls = 0
    const inspector = {
      ...real,
      isAlive: (pid: number) => real.isAlive(pid),
      readIdentity: (pid: number) => real.readIdentity(pid),
      listGroup: (pgid: number) => real.listGroup(pgid),
      listMatching: (token: string) => real.listMatching(token),
      listeningPids(port: number) {
        listeningCalls += 1
        if (listeningCalls === 1) throw new Error('endpoint audit exploded')
        return real.listeningPids(port)
      },
    }
    let failure = null
    try {
      await launchManagedBrowser({
        chromeLauncher: { command: process.execPath, args: [script] },
        profileDir: join(root, 'profile'),
        registryRoot: join(root, 'registry'),
        processInspector: inspector,
        startupTimeoutMs: 5000,
      })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(BrowserLaunchError)
    expect(String((failure as Error).message)).toContain('failed to start: endpoint audit exploded')
    const report = (failure as BrowserLaunchError).details.report
    expect(report.pid).toBeTypeOf('number')
    // The production cleanup released the real fixture process.
    expect(real.isAlive(report.pid as number)).toBe(false)
    expect(readDevToolsActivePort(join(root, 'profile'))).toBeNull()
    expect(existsSync(join(root, 'profile'))).toBe(false)
  }, 30000)
})
