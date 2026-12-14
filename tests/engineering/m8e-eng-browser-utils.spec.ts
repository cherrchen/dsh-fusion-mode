/**
 * Coverage for the browser helper utilities: port probes, DevToolsActivePort
 * parsing, endpoint ownership verification, page-target waiting, cleanup
 * report rendering and the attach/with-managed-browser drivers.
 *
 * HTTP endpoints are real loopback servers; process inspection is injected.
 *
 * @module tests/engineering/m8e-eng-browser-utils
 */

import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AttachedBrowser,
  BrowserCleanupError,
  BrowserLaunchError,
  CleanupOutcome,
  acquireBrowser,
  assertCleanReport,
  attachBrowserFromEnv,
  cleanupReportForEvidence,
  describeCleanupFailure,
  freeTcpPort,
  isPortListening,
  ManagedBrowser,
  readDevToolsActivePort,
  summarizeCleanupReport,
  verifyDevToolsOwnership,
  waitForPageTarget,
  waitForPortReleased,
  withManagedBrowser,
} from '../../scripts/e2e/browser.mjs'
/** Throw one deliberately non-Error value for fault injection. */
function throwLiteral(value: unknown): never {
  throw value
}


const dirs: string[] = []
const servers: Array<{ close: (callback?: (error?: Error) => void) => void }> = []

afterEach(async () => {
  vi.restoreAllMocks()
  for (const server of servers.splice(0)) await new Promise<void>(resolve => server.close(() => resolve()))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix + '-'))
  dirs.push(dir)
  return dir
}

/** Start one loopback HTTP fixture and return its endpoint. */
async function startJsonServer(handler: (request: any, response: any) => void): Promise<{ port: number; endpoint: string }> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return { port, endpoint: 'http://127.0.0.1:' + String(port) }
}

/** A process inspector double that records listener and identity answers. */
function fakeInspector(options: {
  listeners?: { available: boolean; pids: number[]; reason?: string | null }
  identity?: Record<string, unknown> | (() => Record<string, unknown>)
} = {}) {
  return {
    isAlive: () => true,
    listGroup: () => ({ available: true, pids: [], reason: null }),
    listMatching: () => ({ available: true, matches: [], reason: null }),
    listeningPids: () => ({ available: true, pids: [], reason: null, ...options.listeners }),
    readIdentity: () => (typeof options.identity === 'function' ? options.identity() : options.identity ?? {
      available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: 'not read',
    }),
  }
}

/** A lease file for the attach path; profileDir is empty to skip argv identity. */
function writeLease(endpoint: string, port: number, overrides: Record<string, unknown> = {}) {
  const dir = makeDir('attach-lease')
  const path = join(dir, 'driver.lease.json')
  const lease = {
    schemaVersion: 3,
    runId: 'run-1',
    endpoint,
    port,
    browserWsPath: '/devtools/browser/abc',
    profileDir: '',
    pid: process.pid,
    pgid: process.pid,
    ...overrides,
  }
  writeFileSync(path, JSON.stringify(lease))
  return { dir, path, lease }
}

describe('TCP port probes', () => {
  it('reserves, detects and waits for release of one loopback port', async () => {
    const port = await freeTcpPort()
    expect(port).toBeGreaterThan(0)
    expect(await isPortListening(port, 100)).toBe(false)
    expect(await isPortListening(0)).toBe(false)
    expect(await isPortListening(-1)).toBe(false)
    expect(await waitForPortReleased(port, 50)).toBe(true)
    const { port: listeningPort } = await startJsonServer((_request, response) => response.end('ok'))
    expect(await isPortListening(listeningPort, 200)).toBe(true)
    expect(await waitForPortReleased(listeningPort, 80)).toBe(false)
  })
})

describe('DevToolsActivePort', () => {
  it('reads a valid port file and rejects every malformed shape', () => {
    const valid = makeDir('devtools-port')
    writeFileSync(join(valid, 'DevToolsActivePort'), '9222\n/devtools/browser/abc\n')
    expect(readDevToolsActivePort(valid)).toEqual({ port: 9222, browserWsPath: '/devtools/browser/abc', raw: '9222\n/devtools/browser/abc\n' })

    const invalidPort = makeDir('devtools-port')
    writeFileSync(join(invalidPort, 'DevToolsActivePort'), '0\n/devtools/browser/abc\n')
    expect(readDevToolsActivePort(invalidPort)).toBeNull()
    writeFileSync(join(invalidPort, 'DevToolsActivePort'), '70000\n/devtools/browser/abc\n')
    expect(readDevToolsActivePort(invalidPort)).toBeNull()
    writeFileSync(join(invalidPort, 'DevToolsActivePort'), 'nope\n/devtools/browser/abc\n')
    expect(readDevToolsActivePort(invalidPort)).toBeNull()

    const noNewline = makeDir('devtools-port')
    writeFileSync(join(noNewline, 'DevToolsActivePort'), '9222')
    expect(readDevToolsActivePort(noNewline)).toBeNull()

    const wrongPath = makeDir('devtools-port')
    writeFileSync(join(wrongPath, 'DevToolsActivePort'), '9222\n/json/version\n')
    expect(readDevToolsActivePort(wrongPath)).toBeNull()

    expect(readDevToolsActivePort(makeDir('devtools-port'))).toBeNull()
    // A directory in place of the file makes the read fail and yields null.
    const unreadable = makeDir('devtools-port')
    mkdirSync(join(unreadable, 'DevToolsActivePort'))
    expect(readDevToolsActivePort(unreadable)).toBeNull()
  })
})

describe('verifyDevToolsOwnership', () => {
  const browserWsPath = '/devtools/browser/abc'

  it('treats an unavailable fetch implementation as an unanswerable endpoint', async () => {
    vi.stubGlobal('fetch', undefined)
    try {
      const result = await verifyDevToolsOwnership({
        endpoint: 'http://127.0.0.1:1',
        port: 1,
        browserWsPath: '/devtools/browser/abc',
        processInspector: fakeInspector(),
        timeoutMs: 1,
      })
      expect(result).toMatchObject({ ok: false, reason: 'the endpoint did not answer /json/version' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reports an endpoint that never answers', async () => {
    const port = await freeTcpPort()
    const result = await verifyDevToolsOwnership({
      endpoint: 'http://127.0.0.1:' + String(port),
      port,
      browserWsPath,
      processInspector: fakeInspector(),
      timeoutMs: 1,
    })
    expect(result).toMatchObject({ ok: false, reason: 'the endpoint did not answer /json/version' })
  })

  it('reports a non-OK HTTP answer and a missing fetch implementation as unavailable versions', async () => {
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.statusCode = 503
      response.end('down')
    })
    const result = await verifyDevToolsOwnership({ endpoint, port, browserWsPath, processInspector: fakeInspector(), timeoutMs: 1 })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('the endpoint did not answer /json/version')
  })

  it('rejects an unusable, wrong-path and wrong-port WebSocket URL', async () => {
    let debuggerUrl = 'not a url'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ webSocketDebuggerUrl: debuggerUrl }))
    })
    const options = { endpoint, port, browserWsPath, processInspector: fakeInspector(), timeoutMs: 200 }
    expect(await verifyDevToolsOwnership(options)).toMatchObject({ ok: false, reason: 'the endpoint returned no usable webSocketDebuggerUrl' })
    debuggerUrl = 'ws://127.0.0.1:' + String(port) + '/devtools/browser/other'
    expect(await verifyDevToolsOwnership(options)).toMatchObject({ ok: false, reason: expect.stringContaining('the endpoint serves WebSocket path') })
    debuggerUrl = 'ws://127.0.0.1:' + String(port) + browserWsPath
    expect(await verifyDevToolsOwnership({ ...options, port: port + 1 })).toMatchObject({ ok: false, reason: expect.stringContaining('does not carry the expected port') })
    // A WebSocket URL without an explicit port yields a null port, so the port
    // check is skipped; the listener warning still allows a healthy endpoint.
    debuggerUrl = 'ws://example.test' + browserWsPath
    const portless = await verifyDevToolsOwnership({ ...options, port: undefined })
    expect(portless.ok).toBe(true)
    expect(portless.warnings.join(' ')).toContain('no listener')
  })

  it('uses the default ownership deadline when none is configured', async () => {
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const result = await verifyDevToolsOwnership({ endpoint, port, browserWsPath, processInspector: fakeInspector() })
    expect(result.ok).toBe(true)
  })

  it('treats listener enumeration gaps and an empty listener set as warnings', async () => {
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const unavailable = await verifyDevToolsOwnership({
      endpoint, port, browserWsPath, timeoutMs: 200,
      processInspector: fakeInspector({ listeners: { available: false, pids: [], reason: 'lsof denied' } }),
    })
    expect(unavailable).toMatchObject({ ok: true, reason: null })
    expect(unavailable.warnings.join(' ')).toContain('lsof is unavailable')
    const empty = await verifyDevToolsOwnership({ endpoint, port, browserWsPath, timeoutMs: 200, processInspector: fakeInspector() })
    expect(empty.ok).toBe(true)
    expect(empty.warnings.join(' ')).toContain('no listener')
  })

  it('rejects a listener outside the expected run and accepts the recorded pid', async () => {
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const foreign = await verifyDevToolsOwnership({
      endpoint, port, browserWsPath, timeoutMs: 200, expectedPid: 10,
      processInspector: fakeInspector({ listeners: { available: true, pids: [11] } }),
    })
    expect(foreign).toMatchObject({ ok: false, reason: expect.stringContaining('outside this run') })
    const owned = await verifyDevToolsOwnership({
      endpoint, port, browserWsPath, timeoutMs: 200, expectedPids: [11],
      processInspector: fakeInspector({ listeners: { available: true, pids: [11] } }),
    })
    expect(owned.ok).toBe(true)
  })

  it('checks the spawned pid argv and its unreadable fallback', async () => {
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const base = { endpoint, port, browserWsPath, timeoutMs: 200, expectedPid: 10, profileDir: '/tmp/profile' }
    const exact = await verifyDevToolsOwnership({ ...base, processInspector: fakeInspector({
      listeners: { available: true, pids: [10] },
      identity: { available: true, alive: true, startTime: 's', parentPid: 1, instanceId: 'i', argv: ['chrome', '--user-data-dir=/tmp/profile'], commandLine: null, reason: null },
    }) })
    expect(exact.ok).toBe(true)
    const wrong = await verifyDevToolsOwnership({ ...base, processInspector: fakeInspector({
      listeners: { available: true, pids: [10] },
      identity: { available: true, alive: true, startTime: 's', parentPid: 1, instanceId: 'i', argv: ['chrome', '--user-data-dir=/tmp/other'], commandLine: null, reason: null },
    }) })
    expect(wrong).toMatchObject({ ok: false, reason: expect.stringContaining('does not carry the exact --user-data-dir') })
    const unreadableWithListener = await verifyDevToolsOwnership({ ...base, processInspector: fakeInspector({
      listeners: { available: true, pids: [10] },
      identity: { available: true, alive: true, startTime: 's', parentPid: 1, instanceId: 'i', argv: null, commandLine: null, reason: null },
    }) })
    expect(unreadableWithListener.ok).toBe(true)
    expect(unreadableWithListener.warnings.join(' ')).toContain('native argv of pid 10 is unreadable')
    const unreadableWithoutListener = await verifyDevToolsOwnership({ ...base, processInspector: fakeInspector({
      identity: { available: true, alive: true, startTime: 's', parentPid: 1, instanceId: 'i', argv: null, commandLine: null, reason: null },
    }) })
    expect(unreadableWithoutListener).toMatchObject({ ok: false, reason: expect.stringContaining('cannot prove --user-data-dir') })
  })
})

describe('waitForPageTarget', () => {
  it('waits for a page target, retrying non-array answers and aborting promptly', async () => {
    let calls = 0
    const { endpoint } = await startJsonServer((_request, response) => {
      calls += 1
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(calls === 1 ? { not: 'a list' } : [
        { type: 'service_worker', webSocketDebuggerUrl: 'ws://x/1' },
        { type: 'page', webSocketDebuggerUrl: 'ws://x/page' },
      ]))
    })
    await expect(waitForPageTarget(endpoint, { timeoutMs: 1000 })).resolves.toEqual({ type: 'page', webSocketDebuggerUrl: 'ws://x/page' })
    await expect(waitForPageTarget(endpoint, { timeoutMs: 20, isAborted: () => true })).rejects.toThrow('exited before a page target appeared')
    const empty = await startJsonServer((_request, response) => {
      response.end(JSON.stringify([{ type: 'service_worker', webSocketDebuggerUrl: 'ws://x/sw' }]))
    })
    await expect(waitForPageTarget(empty.endpoint, { timeoutMs: 20 })).rejects.toThrow('timed out waiting for the Chrome DevTools page target')
    const deadPort = await freeTcpPort()
    await expect(waitForPageTarget('http://127.0.0.1:' + String(deadPort), { timeoutMs: 30 })).rejects.toThrow('timed out waiting for the Chrome DevTools page target')
  })
})

describe('AttachedBrowser page connection', () => {
  const stateFor = (endpoint: string, port: number, extra: Record<string, unknown> = {}) => ({
    label: 'driver',
    runId: 'run',
    port,
    endpoint,
    profileDir: '',
    browserWsPath: '/devtools/browser/abc',
    pid: process.pid,
    ...extra,
  })

  it('refuses a closed endpoint and an endpoint that cannot verify ownership', async () => {
    const port = await freeTcpPort()
    const closed = new AttachedBrowser(stateFor('http://127.0.0.1:' + String(port), port))
    await closed.dispose()
    await expect(closed.connectPage()).rejects.toThrow('is already disposed')

    const unverified = new AttachedBrowser(stateFor('http://127.0.0.1:' + String(port), port))
    await expect(unverified.connectPage({ ownershipTimeoutMs: 100 })).rejects.toThrow('refusing to use an unverified CDP endpoint')
    expect(unverified.sessionCount).toBe(0)
    expect(await unverified.fetchVersion(50)).toBeNull()
  })

  it('uses the default page-target deadline when only an abort probe is supplied', async () => {
    await expect(waitForPageTarget('http://127.0.0.1:1', { isAborted: () => true })).rejects.toThrow('exited before a page target appeared')
  })

  it('drives a page connection with the default ownership and page timeouts', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const server = createServer((request, response) => {
      if (request.url === '/json/version') {
        response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + browserWsPath }))
        return
      }
      response.end(JSON.stringify([{ type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:' + String((server.address() as any).port) + '/devtools/page/1' }]))
    })
    servers.push(server)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as any).port
    class FakeSocket {
      listeners = new Map<string, Set<(event: unknown) => void>>()
      constructor(public url: string) { queueMicrotask(() => this.emit('open', {})) }
      addEventListener(type: string, listener: (event: unknown) => void) { const set = this.listeners.get(type) ?? new Set(); set.add(listener); this.listeners.set(type, set) }
      removeEventListener(type: string, listener: (event: unknown) => void) { this.listeners.get(type)?.delete(listener) }
      send() {}
      close() {}
      emit(type: string, event: unknown) { for (const listener of this.listeners.get(type) ?? []) listener(event) }
    }
    vi.stubGlobal('WebSocket', FakeSocket)
    try {
      const endpoint = new AttachedBrowser(stateFor('http://127.0.0.1:' + String(port), port, { browserWsPath }))
      const session = await endpoint.connectPage()
      expect(session.closed).toBe(false)
      expect(endpoint.sessionCount).toBe(1)
      await endpoint.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('verifies ownership with and without an explicit timeout', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const browser = new AttachedBrowser({ label: 'driver', runId: 'run', port, endpoint, profileDir: '', browserWsPath, pid: process.pid })
    await expect(browser.verifyOwnership()).resolves.toMatchObject({ ok: true })
    await expect(browser.verifyOwnership({ timeoutMs: 200 })).resolves.toMatchObject({ ok: true })
  })

  it('renders an attached report with absent process identity fields', async () => {
    const endpoint = new AttachedBrowser({ label: 'attached', runId: 'run', port: undefined, endpoint: '', profileDir: '', browserWsPath: '', pid: undefined })
    const report = await endpoint.dispose()
    expect(report).toMatchObject({ pid: null, pgid: null, port: null, ok: true })
  })

  it('attaches with the default driver label and the ambient environment', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const { path } = writeLease(endpoint, port, { browserWsPath })
    const previous = { ...process.env }
    try {
      process.env.FUSION_E2E_BROWSER_ENDPOINT = endpoint
      process.env.FUSION_E2E_BROWSER_LEASE = path
      process.env.FUSION_E2E_BROWSER_RUN_ID = 'run-1'
      const browser = await attachBrowserFromEnv({})
      expect(browser.label).toBe('driver')
      await browser.dispose()
      const launched = { label: 'launch', dispose: async () => ({ ok: true, summary: 'clean' }) }
      const launch = vi.spyOn(ManagedBrowser, 'launch').mockResolvedValue(launched as any)
      process.env.FUSION_E2E_BROWSER_ENDPOINT = ''
      await expect(acquireBrowser({ label: 'launch' })).resolves.toBe(launched)
      expect(launch).toHaveBeenCalled()
    } finally {
      process.env = previous
    }
  })
})

describe('cleanup report rendering', () => {
  const clean = {
    outcome: CleanupOutcome.VERIFIED_CLEAN,
    strategy: 'browser-close',
    mainExited: true,
    processGroupEmpty: true,
    endpointReleased: true,
    profileRemoved: true,
    leaseRemoved: true,
    durationMs: 12,
    exitCode: null,
    exitSignal: null,
    warnings: [],
    errors: [],
    ok: true,
  }

  it('summarises every diagnostic field', () => {
    expect(summarizeCleanupReport(null)).toBe('no cleanup report')
    expect(summarizeCleanupReport(clean)).toBe('outcome=VERIFIED_CLEAN strategy=browser-close mainExited=true groupEmpty=true endpointReleased=true profileRemoved=true leaseRemoved=true durationMs=12')
    const diagnostic = summarizeCleanupReport({
      ...clean,
      outcome: null,
      enumerationAvailable: false,
      exitCode: 1,
      exitSignal: 'SIGKILL',
      residualPids: [1, 2],
      unverifiedPids: [3],
      warnings: ['w'],
      errors: ['a', 'b'],
    })
    expect(diagnostic).toContain('outcome=UNVERIFIABLE')
    expect(diagnostic).toContain('enumerationAvailable=false')
    expect(diagnostic).toContain('exitCode=1')
    expect(diagnostic).toContain('exitSignal=SIGKILL')
    expect(diagnostic).toContain('residualPids=1|2')
    expect(diagnostic).toContain('unverifiedPids=3')
    expect(diagnostic).toContain('warnings=1')
    expect(diagnostic).toContain('errors=a ; b')
  })

  it('asserts clean reports and renders failures', () => {
    expect(() => assertCleanReport(clean)).not.toThrow()
    expect(() => assertCleanReport(null)).toThrow(BrowserCleanupError)
    expect(() => assertCleanReport({ ...clean, ok: false }, 'phase')).toThrow('phase: outcome=VERIFIED_CLEAN')
    expect(describeCleanupFailure(clean)).toBeNull()
    expect(describeCleanupFailure({ ...clean, ok: false }, 'phase')).toContain('the managed browser resources are fully released (phase): false')
    expect(describeCleanupFailure(null)).toContain('no cleanup report')
    const bounded = cleanupReportForEvidence(clean)
    expect(bounded).toMatchObject({ outcome: CleanupOutcome.VERIFIED_CLEAN, strategy: 'browser-close' })
    expect(cleanupReportForEvidence(null)).toBeNull()
  })
})

describe('AttachedBrowser page connection', () => {
  const stateFor = (endpoint: string, port: number) => ({
    label: 'driver',
    runId: 'run',
    port,
    endpoint,
    profileDir: '',
    browserWsPath: '/devtools/browser/abc',
    pid: 1,
  })

  it('refuses a closed endpoint and an endpoint that cannot verify ownership', async () => {
    const port = await freeTcpPort()
    const closed = new AttachedBrowser(stateFor('http://127.0.0.1:' + String(port), port))
    await closed.dispose()
    await expect(closed.connectPage()).rejects.toThrow('is already disposed')

    const unverified = new AttachedBrowser(stateFor('http://127.0.0.1:' + String(port), port))
    await expect(unverified.connectPage({ ownershipTimeoutMs: 100 })).rejects.toThrow('refusing to use an unverified CDP endpoint')
    expect(unverified.sessionCount).toBe(0)
    expect(await unverified.fetchVersion(50)).toBeNull()
  })
})

describe('attach and managed-browser wrapper', () => {
  it('attaches from a parent lease and disposes only its own sessions', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const { path } = writeLease(endpoint, port, { browserWsPath })
    const env = {
      FUSION_E2E_BROWSER_ENDPOINT: endpoint,
      FUSION_E2E_BROWSER_LEASE: path,
      FUSION_E2E_BROWSER_RUN_ID: 'run-1',
    }
    const browser = await attachBrowserFromEnv({ env, label: 'driver' })
    expect(browser).toBeInstanceOf(AttachedBrowser)
    expect(browser.leasePath).toBe(path)
    const first = await browser.dispose()
    const second = await browser.dispose()
    expect(second).toBe(first)
    expect(first).toMatchObject({ strategy: 'attached', owned: false, ok: true })
    expect(browser.closed).toBe(true)
    expect(await attachBrowserFromEnv({ env: { FUSION_E2E_BROWSER_ENDPOINT: '' } })).toBeNull()
    expect(await attachBrowserFromEnv({ env: {} })).toBeNull()
  })

  it('rejects every malformed attach environment', async () => {
    const dir = makeDir('attach-bad')
    const base = { FUSION_E2E_BROWSER_ENDPOINT: 'http://127.0.0.1:1' }
    await expect(attachBrowserFromEnv({ env: base })).rejects.toThrow('without a readable ownership lease')
    await expect(attachBrowserFromEnv({ env: { ...base, FUSION_E2E_BROWSER_LEASE: join(dir, 'missing.json') } })).rejects.toThrow('without a readable ownership lease')
    const invalid = join(dir, 'invalid.json')
    writeFileSync(invalid, '{')
    await expect(attachBrowserFromEnv({ env: { ...base, FUSION_E2E_BROWSER_LEASE: invalid } })).rejects.toThrow('is not valid JSON')
    const { path } = writeLease('http://127.0.0.1:1', 1)
    await expect(attachBrowserFromEnv({ env: { ...base, FUSION_E2E_BROWSER_LEASE: path, FUSION_E2E_BROWSER_RUN_ID: 'other' } })).rejects.toThrow('does not match')
    const otherEndpoint = writeLease('http://127.0.0.1:2', 1)
    await expect(attachBrowserFromEnv({ env: { ...base, FUSION_E2E_BROWSER_LEASE: otherEndpoint.path } })).rejects.toThrow('does not match the lease endpoint')
    // A lease whose endpoint answers with a different WebSocket path is refused.
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + '/devtools/browser/other' }))
    })
    const mismatch = writeLease(endpoint, port)
    await expect(attachBrowserFromEnv({
      env: { FUSION_E2E_BROWSER_ENDPOINT: endpoint, FUSION_E2E_BROWSER_LEASE: mismatch.path, FUSION_E2E_BROWSER_RUN_ID: 'run-1' },
      ownershipTimeoutMs: 200,
    })).rejects.toBeInstanceOf(BrowserLaunchError)
  })

  it('runs the body and reports success, rethrowing an original failure unchanged', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const { path } = writeLease(endpoint, port, { browserWsPath })
    const env = { FUSION_E2E_BROWSER_ENDPOINT: endpoint, FUSION_E2E_BROWSER_LEASE: path, FUSION_E2E_BROWSER_RUN_ID: 'run-1' }
    const success = await withManagedBrowser({ env, label: 'driver' }, async browser => {
      expect(browser).toBeInstanceOf(AttachedBrowser)
      return 'body-result'
    })
    expect(success).toEqual({ result: 'body-result', report: expect.objectContaining({ ok: true }) })

    const original = new Error('body failed')
    await expect(withManagedBrowser({ env, label: 'driver' }, async () => { throw original })).rejects.toBe(original)

    // The launch route is taken when no attach environment is present.
    const launched = { label: 'launch', dispose: async () => ({ ok: true, summary: 'clean' }) }
    const launch = vi.spyOn(ManagedBrowser, 'launch').mockResolvedValue(launched as any)
    await expect(acquireBrowser({ label: 'launch', env: {} })).resolves.toBe(launched)
    expect(launch).toHaveBeenCalled()
  })

  it('appends and classifies cleanup failures without swallowing the original error', async () => {
    const browserWsPath = '/devtools/browser/abc'
    const { port, endpoint } = await startJsonServer((_request, response) => {
      response.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(port) + browserWsPath }))
    })
    const { path } = writeLease(endpoint, port, { browserWsPath })
    const env = { FUSION_E2E_BROWSER_ENDPOINT: endpoint, FUSION_E2E_BROWSER_LEASE: path, FUSION_E2E_BROWSER_RUN_ID: 'run-1' }
    const badReport = {
      label: 'attached',
      ok: false,
      outcome: CleanupOutcome.RESIDUAL,
      strategy: 'attached',
      mainExited: false,
      processGroupEmpty: false,
      endpointReleased: false,
      profileRemoved: false,
      leaseRemoved: false,
      durationMs: 1,
      warnings: [],
      errors: ['residual'],
    }
    const dispose = vi.spyOn(AttachedBrowser.prototype, 'dispose').mockResolvedValue(badReport as any)

    const original = new Error('body failed')
    const failure = await withManagedBrowser({ env, label: 'driver' }, async () => { throw original }).catch((error: unknown) => error)
    expect(failure).toBe(original)
    expect((failure as Error).message).toContain('managed browser cleanup failed')
    expect((failure as any).browserCleanup).toBe(badReport)

    const stringFailure = await withManagedBrowser({ env, label: 'driver' }, async () => { throwLiteral('raw failure') }).catch((error: unknown) => error)
    expect(stringFailure).toBeInstanceOf(BrowserCleanupError)
    expect(String((stringFailure as Error).message)).toContain('raw failure')

    const cleanupOnly = await withManagedBrowser({ env, label: 'driver' }, async () => 'ok').catch((error: unknown) => error)
    expect(cleanupOnly).toBeInstanceOf(BrowserCleanupError)
    expect(String((cleanupOnly as Error).message)).toContain('managed browser cleanup failed')
    dispose.mockRestore()
  })
})
