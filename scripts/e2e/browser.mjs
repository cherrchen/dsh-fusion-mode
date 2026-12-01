/**
 * Managed Chrome lifecycle for the real-browser E2E tiers.
 *
 * Every real browser this repository starts is owned by exactly one
 * ManagedBrowser: a unique Run ID, a unique temporary user-data-dir, a
 * kernel-assigned DevTools port discovered through DevToolsActivePort, and a
 * process group created by spawn({ detached: true }). Disposal is graceful
 * first (CDP Browser.close), then a bounded SIGTERM and SIGKILL escalation on
 * that exact process group, and it always ends with positive evidence: the main
 * process exited, the process group is empty, the CDP endpoint no longer serves
 * this browser's WebSocket path, and this run's profile directory is gone.
 *
 * The parent runner owns the browser and hands its verified endpoint to a
 * driver child (FUSION_E2E_BROWSER_ENDPOINT + FUSION_E2E_BROWSER_LEASE); the
 * driver only attaches. A run-scoped lease registry makes a driver that dies
 * abnormally, and even a parent killed with SIGKILL, recoverable: the next run
 * or reap-browsers.mjs proves ownership from the lease (Run ID marker,
 * --user-data-dir command line, process group, DevToolsActivePort) before it
 * signals anything, and only reports unverifiable leftovers.
 *
 * Safety: no name matching, no killall/pkill, no signalling outside the process
 * group this run created. A foreign listener or a foreign process is never
 * terminated, only reported.
 *
 * @module scripts/e2e/browser
 */

import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { CdpSession } from './cdp.mjs'

/** Default Chrome executable on macOS. */
export const DEFAULT_CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** Environment variable naming the run registry root (defaults under tmpdir). */
export const REGISTRY_ROOT_ENV = 'FUSION_E2E_REGISTRY_ROOT'
/** Environment variable naming the Chrome profile root (defaults under tmpdir). */
export const CHROME_ROOT_ENV = 'FUSION_E2E_CHROME_ROOT'
/** Environment variable carrying the verified CDP endpoint to a driver child. */
export const ENDPOINT_ENV = 'FUSION_E2E_BROWSER_ENDPOINT'
/** Environment variable carrying the ownership lease path to a driver child. */
export const LEASE_ENV = 'FUSION_E2E_BROWSER_LEASE'
/** Environment variable carrying the browser Run ID to a driver child. */
export const BROWSER_RUN_ID_ENV = 'FUSION_E2E_BROWSER_RUN_ID'
/** Environment variable carrying the parent run ID to a driver child. */
export const RUN_ID_ENV = 'FUSION_E2E_ROOT_RUN_ID'
/** Environment variable carrying the parent run directory to a driver child. */
export const RUN_DIR_ENV = 'FUSION_E2E_ROOT_RUN_DIR'
/** Environment variable carrying the parent process id to a driver child. */
export const OWNER_PID_ENV = 'FUSION_E2E_OWNER_PID'

const OWNER_MARKER = '.fusion-e2e-owner.json'
const LEASE_SUFFIX = '.lease.json'
const DIAGNOSTIC_LIMIT = 16 * 1024
const REGEXP_SPECIALS = '[]{}()<>*+?.^$|\\'

/** Error raised when a browser could not be launched or its endpoint verified. */
export class BrowserLaunchError extends Error {
  /**
   * @param message - human-readable reason.
   * @param details - bounded launch details, including any cleanup report.
   */
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'BrowserLaunchError'
    this.details = details
  }
}

/** Error raised when a cleanup could not prove that the owned browser is gone. */
export class BrowserCleanupError extends Error {
  /**
   * @param message - human-readable reason.
   * @param report - the cleanup report proving which guarantee failed.
   */
  constructor(message, report) {
    super(message)
    this.name = 'BrowserCleanupError'
    this.report = report
  }
}

/** Sleep helper. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** One bounded stdout/stderr tail for diagnostics. */
class BoundedTail {
  #text = ''

  /** Append one chunk, keeping only the newest bytes. */
  push(chunk) {
    this.#text = (this.#text + String(chunk)).slice(-DIAGNOSTIC_LIMIT)
  }

  /** Return at most limit trailing characters. */
  tail(limit = 2048) {
    return this.#text.slice(-limit)
  }

  /** Return the whole bounded tail. */
  get text() {
    return this.#text
  }
}

/** Run one command tolerantly; returns an object and never throws. */
function execTolerant(command, args) {
  try {
    const output = execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return { ok: true, output, error: null }
  } catch (error) {
    return { ok: false, output: '', error }
  }
}

/** Escape one literal string for use inside a pgrep ERE pattern. */
export function escapeForPgrep(value) {
  let escaped = ''
  for (const character of String(value)) {
    if (REGEXP_SPECIALS.includes(character)) escaped += '\\'
    escaped += character
  }
  return escaped
}

/** Whether a pid currently exists (EPERM still means alive). */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Pids of one process group. An empty array means no such group. */
export function pidsInGroup(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return []
  const result = execTolerant('pgrep', ['-g', String(pgid)])
  if (!result.ok) return []
  return result.output.trim().split('\n').filter(Boolean).map(line => Number(line.trim())).filter(pid => Number.isInteger(pid) && pid > 0)
}

/** Every process whose command line matches the literal token, with its command line. */
export function pidsMatchingToken(token) {
  if (typeof token !== 'string' || token.length === 0) return []
  const result = execTolerant('pgrep', ['-fl', escapeForPgrep(token)])
  if (!result.ok) return []
  const matches = []
  for (const line of result.output.trim().split('\n')) {
    if (!line) continue
    const space = line.indexOf(' ')
    const pid = Number(space < 0 ? line : line.slice(0, space))
    if (!Number.isInteger(pid) || pid <= 0) continue
    matches.push({ pid, commandLine: space < 0 ? '' : line.slice(space + 1) })
  }
  return matches
}

/** Pids listening on one loopback TCP port, as reported by lsof. */
function listeningPids(port) {
  const result = execTolerant('lsof', ['-nP', '-a', '-iTCP:' + String(port), '-sTCP:LISTEN', '-Fp'])
  if (!result.ok) return { ok: false, pids: [] }
  const pids = []
  for (const line of result.output.split('\n')) {
    const match = /^p(\d+)$/u.exec(line.trim())
    if (match !== null) pids.push(Number(match[1]))
  }
  return { ok: true, pids }
}

/** Read and parse DevToolsActivePort; returns null when missing or malformed. */
export function readDevToolsActivePort(profileDir) {
  const file = join(profileDir, 'DevToolsActivePort')
  if (!existsSync(file)) return null
  try {
    const raw = readFileSync(file, 'utf8')
    const [portLine, wsLine] = raw.split('\n')
    const port = Number((portLine ?? '').trim())
    const browserWsPath = (wsLine ?? '').trim()
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
    if (!browserWsPath.startsWith('/devtools/browser/')) return null
    return { port, browserWsPath, raw }
  } catch {
    return null
  }
}

/** Fetch JSON with a bounded timeout; returns null on any network failure. */
async function fetchJson(url, timeoutMs) {
  if (typeof fetch !== 'function') return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

/** Extract the path component of one WebSocket URL, tolerating malformed input. */
function webSocketPath(url) {
  try {
    return new URL(String(url)).pathname
  } catch {
    return null
  }
}

/** Generate a unique, path-safe Run ID. */
export function newRunId(label = 'browser') {
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 32) || 'browser'
  return safeLabel + '-' + Date.now().toString(36) + '-' + String(process.pid) + '-' + randomBytes(4).toString('hex')
}

/** Default registry root. */
function defaultRegistryRoot() {
  return process.env[REGISTRY_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-runs')
}

/** Default Chrome profile root. */
function defaultChromeRoot() {
  return process.env[CHROME_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-chrome')
}

/** Build the Chrome argument list for one managed profile. */
function buildChromeArgs(profileDir) {
  return [
    // The legacy headless implementation is the stable one inside a nested
    // macOS sandbox; the new headless browser process aborts its page target.
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-crash-reporter',
    '--remote-allow-origins=*',
    '--disable-extensions',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    'about:blank',
  ]
}

/** Default launcher descriptor (the real installed Chrome). */
export function defaultChromeLauncher() {
  return { command: process.env.CHROME_PATH ?? DEFAULT_CHROME_PATH, args: [] }
}

/** Write one JSON file atomically. */
function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
  renameSync(temporary, file)
}

/** Read one JSON file, returning null when missing or malformed. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * Verify that the DevTools endpoint belongs to the expected Chrome process.
 *
 * The ownership token is the browser WebSocket path Chrome wrote into this
 * profile's DevToolsActivePort: /json/version must serve exactly that path, the
 * listening socket must belong to a pid in the expected group when lsof is
 * available, and the spawned pid's command line must carry this profile
 * directory. A reachable /json/list alone never proves ownership.
 *
 * @param options - profile directory, port, expected WebSocket path and pids.
 * @returns the verification result with a bounded reason.
 */
export async function verifyDevToolsOwnership(options) {
  const warnings = []
  const deadline = Date.now() + (options.timeoutMs ?? 10000)
  let version = null
  while (Date.now() < deadline) {
    version = await fetchJson(options.endpoint + '/json/version', 1500)
    if (version !== null) break
    await sleep(100)
  }
  if (version === null) return { ok: false, reason: 'the endpoint did not answer /json/version', warnings }
  const servedPath = webSocketPath(version.webSocketDebuggerUrl)
  const servedPort = webSocketPort(version.webSocketDebuggerUrl)
  if (servedPath === null) return { ok: false, reason: 'the endpoint returned no usable webSocketDebuggerUrl', warnings, version }
  if (options.browserWsPath !== undefined && servedPath !== options.browserWsPath) {
    return {
      ok: false,
      reason: 'the endpoint serves WebSocket path ' + servedPath + ' but this profile wrote ' + options.browserWsPath,
      warnings,
      version,
    }
  }
  if (typeof options.port === 'number' && servedPort !== options.port) {
    return { ok: false, reason: 'the endpoint WebSocket URL does not carry the expected port ' + String(options.port), warnings, version }
  }
  const listeners = listeningPids(options.port)
  if (!listeners.ok) {
    warnings.push('lsof is unavailable; endpoint ownership rests on the DevToolsActivePort token')
  } else if (listeners.pids.length === 0) {
    warnings.push('lsof reported no listener for the verified DevTools port (race tolerated)')
  } else {
    const expected = Array.isArray(options.expectedPids) && options.expectedPids.length > 0
      ? options.expectedPids
      : pidsInGroup(options.expectedPgid)
    const foreign = listeners.pids.filter(pid => !expected.includes(pid))
    if (foreign.length > 0) {
      return {
        ok: false,
        reason: 'the listening socket on port ' + String(options.port) + ' belongs to pid(s) ' + foreign.join(',') + ' outside this run',
        warnings,
        version,
      }
    }
  }
  if (typeof options.profileDir === 'string' && options.profileDir.length > 0 && typeof options.expectedPid === 'number') {
    const matches = pidsMatchingToken(options.profileDir).map(match => match.pid)
    if (!matches.includes(options.expectedPid)) {
      return {
        ok: false,
        reason: 'the spawned pid ' + String(options.expectedPid) + ' does not carry --user-data-dir=' + options.profileDir,
        warnings,
        version,
      }
    }
  }
  return { ok: true, reason: null, warnings, version }
}

/** Port component of one WebSocket URL, or null. */
function webSocketPort(url) {
  try {
    const parsed = new URL(String(url))
    return parsed.port === '' ? null : Number(parsed.port)
  } catch {
    return null
  }
}

/** Wait until the DevTools HTTP endpoint of one browser exposes a page target. */
export async function waitForPageTarget(endpoint, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000
  const isAborted = options.isAborted ?? (() => false)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (isAborted()) throw new Error('the browser exited before a page target appeared at ' + endpoint)
    const list = await fetchJson(endpoint + '/json/list', 1500)
    if (Array.isArray(list)) {
      const page = list.find(target => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
      if (page !== undefined) return page
    }
    await sleep(150)
  }
  throw new Error('timed out waiting for the Chrome DevTools page target at ' + endpoint)
}

/**
 * One browser endpoint: ownership record, endpoint verification and CDP page
 * sessions. ManagedBrowser owns the OS process; AttachedBrowser is a driver's
 * view of a browser the parent runner owns.
 */
class BrowserEndpoint {
  #sessions = new Set()

  /** @param state - endpoint identity and ownership fields. */
  constructor(state) {
    this.label = state.label
    this.runId = state.runId
    this.port = state.port
    this.endpoint = state.endpoint
    this.profileDir = state.profileDir
    this.browserWsPath = state.browserWsPath
    this.pid = state.pid
    this.pgid = state.pgid ?? state.pid
    this.owned = state.owned === true
    this.leasePath = state.leasePath ?? null
    this.browserInfo = state.browserInfo ?? null
    this.ownerPidForVerification = state.ownerPidForVerification ?? null
    this.closed = false
  }

  /** Verify that the endpoint still serves this run's browser. */
  async verifyOwnership(options = {}) {
    return await verifyDevToolsOwnership({
      endpoint: this.endpoint,
      port: this.port,
      browserWsPath: this.browserWsPath,
      profileDir: this.profileDir,
      expectedPid: this.ownerPidForVerification ?? this.pid,
      expectedPgid: this.pgid,
      timeoutMs: options.timeoutMs ?? 10000,
    })
  }

  /**
   * Open one CDP page session on this endpoint.
   * @param options - page target and socket timeouts.
   * @returns the connected session.
   */
  async connectPage(options = {}) {
    if (this.closed) throw new Error('browser endpoint ' + this.label + ' is already disposed')
    const verification = await this.verifyOwnership({ timeoutMs: options.ownershipTimeoutMs ?? 10000 })
    if (!verification.ok) throw new BrowserLaunchError('refusing to use an unverified CDP endpoint for ' + this.label + ': ' + verification.reason, { verification })
    const target = await waitForPageTarget(this.endpoint, {
      timeoutMs: options.timeoutMs ?? 20000,
      isAborted: options.isAborted ?? (() => this.closed),
    })
    const session = await CdpSession.connect(target, { timeoutMs: options.connectTimeoutMs ?? 10000 })
    this.#sessions.add(session)
    return session
  }

  /** Close every CDP session this endpoint handed out. */
  releaseSessions(reason) {
    for (const session of this.#sessions) {
      try { session.close(reason) } catch { /* a session close never throws */ }
    }
    this.#sessions.clear()
  }

  /** Number of CDP sessions still tracked (diagnostics). */
  get sessionCount() {
    return this.#sessions.size
  }

  /** Fetch /json/version for the endpoint; null when it no longer answers. */
  async fetchVersion(timeoutMs = 1500) {
    return await fetchJson(this.endpoint + '/json/version', timeoutMs)
  }
}

/** A browser owned by this process. */
export class ManagedBrowser extends BrowserEndpoint {
  #stdout = new BoundedTail()
  #stderr = new BoundedTail()
  #exitInfo = null
  #spawnError = null
  #exitPromise
  #resolveExit = null
  #disposePromise = null
  #disposing = false
  #knownPids = new Set()
  #report = null
  #warningsAtLaunch = []

  /** @param state - launch state produced by launchManagedBrowser. */
  constructor(state) {
    super(state)
    this.owned = true
    this.leasePath = state.leasePath
    this.chromeLauncher = state.chromeLauncher
    this.cleanupTimeoutMs = state.cleanupTimeoutMs
    this.gracefulTimeoutMs = state.gracefulTimeoutMs
    this.termTimeoutMs = state.termTimeoutMs
    this.killTimeoutMs = state.killTimeoutMs
    this.verifyTimeoutMs = state.verifyTimeoutMs
    this.rootRunId = state.rootRunId
    this.rootRunDir = state.rootRunDir
    this.ownerPid = state.ownerPid
    this.child = state.child
    this.pid = state.child.pid
    this.pgid = this.pid
    this.spawned = this.pid !== undefined
    this.leaseWritten = false
    this.ownsRunDir = state.ownsRunDir === true
    this.#exitPromise = new Promise(resolve => { this.#resolveExit = resolve })
    const child = state.child
    child.stdout?.on('data', chunk => this.#stdout.push(chunk))
    child.stderr?.on('data', chunk => this.#stderr.push(chunk))
    child.once('exit', (code, signal) => {
      this.#exitInfo = { code, signal }
      this.#resolveExit()
    })
    child.once('error', (error) => {
      this.#spawnError = error
      this.#resolveExit()
    })
  }

  /** Release the Chrome process, its process group, CDP endpoint and profile. */
  async dispose(options = {}) {
    if (this.#disposePromise !== null) return await this.#disposePromise
    this.#disposePromise = this.#disposeInternal(options)
    return await this.#disposePromise
  }

  /** Final cleanup report, or null before disposal. */
  get report() {
    return this.#report
  }

  /** Whether disposal has started. */
  get disposing() {
    return this.#disposing
  }

  /** Bounded captured stdout tail. */
  stdoutTail(limit = 2048) {
    return this.#stdout.tail(limit)
  }

  /** Bounded captured stderr tail. */
  stderrTail(limit = 2048) {
    return this.#stderr.tail(limit)
  }

  /** Env vars a driver child needs to attach to this browser. */
  envForChild(extra = {}) {
    return {
      ...extra,
      [ENDPOINT_ENV]: this.endpoint,
      [LEASE_ENV]: this.leasePath,
      [BROWSER_RUN_ID_ENV]: this.runId,
    }
  }

  /** Begin the launch flow: create the profile, spawn Chrome, discover the port. */
  static async launch(options = {}) {
    const label = options.label ?? 'browser'
    const runId = options.runId ?? newRunId(label)
    const chromeLauncher = options.chromeLauncher ?? defaultChromeLauncher()
    const rootRunId = options.rootRunId ?? runId
    const rootRunDir = options.rootRunDir ?? defaultStandaloneRunDir(runId, options.registryRoot)
    const ownerPid = options.ownerPid ?? process.pid
    const cleanupTimeoutMs = options.cleanupTimeoutMs ?? 30000
    const startupTimeoutMs = options.startupTimeoutMs ?? 30000
    const profileDir = options.profileDir ?? join(options.chromeRoot ?? defaultChromeRoot(), runId)
    mkdirSync(rootRunDir, { recursive: true })
    writeJsonAtomic(join(rootRunDir, 'run.json'), {
      schemaVersion: 1,
      runId: rootRunId,
      ownerPid,
      label,
      startedAt: new Date().toISOString(),
    })

    assertProfileReusable(profileDir)
    mkdirSync(profileDir, { recursive: true })
    writeJsonAtomic(join(profileDir, OWNER_MARKER), {
      schemaVersion: 1,
      runId,
      rootRunId,
      ownerPid,
      label,
      createdAt: new Date().toISOString(),
    })

    const args = [...buildChromeArgs(profileDir), ...(options.extraChromeArgs ?? [])]
    let child
    try {
      child = spawn(chromeLauncher.command, [...(chromeLauncher.args ?? []), ...args], {
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...(options.env ?? {}) },
      })
    } catch (error) {
      rmSync(profileDir, { recursive: true, force: true })
      throw new BrowserLaunchError('Chrome could not be spawned: ' + String(error && error.message ? error.message : error), { cause: error, label })
    }

    const leasePath = join(rootRunDir, sanitizeFileLabel(label) + '-' + runId + LEASE_SUFFIX)
    const browser = new ManagedBrowser({
      label,
      runId,
      rootRunId,
      rootRunDir,
      ownerPid,
      chromeLauncher,
      cleanupTimeoutMs,
      gracefulTimeoutMs: options.gracefulTimeoutMs ?? 5000,
      termTimeoutMs: options.termTimeoutMs ?? 3000,
      killTimeoutMs: options.killTimeoutMs ?? 3000,
      verifyTimeoutMs: options.verifyTimeoutMs ?? 5000,
      profileDir,
      leasePath,
      child,
      ownsRunDir: options.rootRunDir === undefined,
      port: 0,
      endpoint: '',
      browserWsPath: '',
      pid: child.pid,
    })

    try {
      const discovered = await discoverDevToolsPort(browser, startupTimeoutMs)
      browser.port = discovered.port
      browser.endpoint = 'http://127.0.0.1:' + String(discovered.port)
      browser.browserWsPath = discovered.browserWsPath
      const verification = await verifyDevToolsOwnership({
        endpoint: browser.endpoint,
        port: browser.port,
        browserWsPath: browser.browserWsPath,
        profileDir,
        expectedPid: browser.pid,
        expectedPgid: browser.pgid,
        timeoutMs: Math.min(10000, Math.max(1000, startupTimeoutMs)),
      })
      if (!verification.ok) {
        // A Chrome that exits while the endpoint is being verified stops carrying
        // its command line (an unreaped zombie has none), so the ownership check
        // can only see a vanished pid. Give the exit a bounded moment to surface
        // before classifying the failure as an ownership problem: the dominant
        // launch diagnosis is the exit, not a foreign endpoint.
        if (browser.hasExited() || await browser.waitForExit(500)) {
          const exitInfo = browser.exitInfo
          throw new BrowserLaunchError('Chrome exited before the managed endpoint could be verified (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
        }
        throw new BrowserLaunchError('the managed Chrome endpoint failed ownership verification: ' + verification.reason, { verification })
      }
      for (const warning of verification.warnings) browser.#warningsAtLaunch.push(warning)
      browser.browserInfo = verification.version
      browser.#knownPids = new Set(pidsInGroup(browser.pgid))
      if (browser.pid !== undefined) browser.#knownPids.add(browser.pid)
      writeJsonAtomic(leasePath, {
        schemaVersion: 1,
        runId,
        label,
        rootRunId,
        rootRunDir,
        ownerPid,
        ownerStartedAt: new Date().toISOString(),
        pid: browser.pid,
        pgid: browser.pgid,
        port: browser.port,
        endpoint: browser.endpoint,
        profileDir,
        browserWsPath: browser.browserWsPath,
        chromeCommand: chromeLauncher.command,
        knownPids: [...browser.#knownPids],
        createdAt: new Date().toISOString(),
      })
      // The endpoint can disappear between the ownership verification and the
      // lease write. A launch only succeeds for a browser whose endpoint is still
      // answering; otherwise the exit must surface here, with cleanup attached,
      // instead of later as an unexplained CDP failure.
      if (browser.hasExited() || await browser.fetchVersion(1000) === null) {
        const exitInfo = browser.exitInfo
        throw new BrowserLaunchError('Chrome exited before the managed endpoint was ready (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
      }
      browser.leaseWritten = true
      return browser
    } catch (error) {
      const report = await browser.dispose({ launchFailed: true })
      if (error instanceof BrowserLaunchError) {
        error.details.report = report
        error.details.diagnostics = { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() }
        throw error
      }
      throw new BrowserLaunchError('the managed Chrome for ' + label + ' failed to start: ' + String(error && error.message ? error.message : error), {
        cause: error,
        report,
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
  }

  /** Whether the main Chrome process has exited. */
  hasExited() {
    return this.#exitInfo !== null || this.#spawnError !== null || this.pid === undefined
  }

  /** Wait for the main process to exit, up to a timeout. */
  async waitForExit(timeoutMs) {
    if (this.hasExited()) return true
    await Promise.race([this.#exitPromise, sleep(Math.max(0, timeoutMs))])
    return this.hasExited()
  }

  /** The final exit status of the main process, if known. */
  get exitInfo() {
    return this.#exitInfo
  }

  /** The spawn error, if the process never started. */
  get spawnError() {
    return this.#spawnError
  }

  /** Try the browser-level CDP Browser.close; returns whether the command was sent. */
  async #requestBrowserClose(timeoutMs) {
    const version = await this.fetchVersion(Math.min(1500, Math.max(200, timeoutMs)))
    if (version === null) return { sent: false, reason: 'the endpoint does not answer /json/version' }
    const servedPath = webSocketPath(version.webSocketDebuggerUrl)
    if (servedPath !== this.browserWsPath) return { sent: false, reason: 'the endpoint serves a different browser WebSocket path' }
    let session
    try {
      session = await CdpSession.connect({ webSocketDebuggerUrl: version.webSocketDebuggerUrl }, { timeoutMs: Math.max(500, Math.min(3000, timeoutMs)) })
    } catch (error) {
      return { sent: false, reason: 'the browser-level CDP socket could not connect: ' + String(error && error.message ? error.message : error) }
    }
    const sent = session.send('Browser.close', {}, { timeoutMs: 2000 }).then(() => 'acknowledged', () => 'socket-closed')
    await Promise.race([sent, sleep(Math.max(150, Math.min(1000, timeoutMs)))])
    session.close('Browser.close was sent')
    return { sent: true, reason: null }
  }

  /** Send a signal to this browser's process group. */
  #signalOwnedProcesses(signal, report) {
    if (this.pid === undefined) return
    const mainAlive = isPidAlive(this.pid)
    const groupPids = pidsInGroup(this.pgid)
    if (mainAlive) {
      for (const pid of groupPids) this.#knownPids.add(pid)
      this.#knownPids.add(this.pid)
    }
    if (groupPids.length === 0) {
      for (const pid of this.#knownPids) {
        if (!isPidAlive(pid)) continue
        try { process.kill(pid, signal) } catch (error) { if (error.code !== 'ESRCH') report.warnings.push('signal ' + signal + ' to pid ' + String(pid) + ' failed: ' + String(error.code ?? error)) }
      }
      report.attempts.push({ signal, mode: 'known-pids', pids: [...this.#knownPids] })
      return
    }
    const unknown = groupPids.filter(pid => !this.#knownPids.has(pid))
    if (!mainAlive && unknown.length > 0) {
      report.warnings.push('refusing to signal process group ' + String(this.pgid) + ': unowned member(s) ' + unknown.join(',') + ' appeared after the leader exited')
      for (const pid of this.#knownPids) {
        if (!isPidAlive(pid)) continue
        try { process.kill(pid, signal) } catch (error) { if (error.code !== 'ESRCH') report.warnings.push('signal ' + signal + ' to pid ' + String(pid) + ' failed: ' + String(error.code ?? error)) }
      }
      report.attempts.push({ signal, mode: 'known-pids-after-foreign-member', pids: [...this.#knownPids] })
      return
    }
    try {
      process.kill(-this.pgid, signal)
      report.attempts.push({ signal, mode: 'process-group', pgid: this.pgid })
    } catch (error) {
      if (error.code !== 'ESRCH') report.warnings.push('signal ' + signal + ' to process group ' + String(this.pgid) + ' failed: ' + String(error.code ?? error))
      for (const pid of this.#knownPids) {
        if (!isPidAlive(pid)) continue
        try { process.kill(pid, signal) } catch (inner) { if (inner.code !== 'ESRCH') report.warnings.push('signal ' + signal + ' to pid ' + String(pid) + ' failed: ' + String(inner.code ?? inner)) }
      }
      report.attempts.push({ signal, mode: 'known-pids-fallback', pids: [...this.#knownPids] })
    }
  }

  /** Verify the owned endpoint no longer serves this browser's WebSocket path. */
  async #verifyEndpointReleased(budgetMs, report) {
    const deadline = Date.now() + Math.max(0, budgetMs)
    while (true) {
      const version = await this.fetchVersion(1200)
      if (version === null) {
        const listeners = listeningPids(this.port)
        if (listeners.ok && listeners.pids.length > 0) {
          const owned = listeners.pids.filter(pid => this.#knownPids.has(pid) || pid === this.pid)
          if (owned.length > 0) {
            if (Date.now() >= deadline) {
              report.errors.push('cleanup verification timed out: pid(s) ' + owned.join(',') + ' still listen on the owned DevTools port ' + String(this.port))
              return false
            }
            await sleep(100)
            continue
          }
          report.warnings.push('DevTools port ' + String(this.port) + ' is now listened on by foreign pid(s) ' + listeners.pids.join(',') + ' (the owned endpoint is gone)')
        }
        return true
      }
      const servedPath = webSocketPath(version.webSocketDebuggerUrl)
      if (servedPath !== null && servedPath !== this.browserWsPath) {
        report.warnings.push('DevTools port ' + String(this.port) + ' now serves a different browser; the owned endpoint is gone')
        return true
      }
      if (Date.now() >= deadline) {
        report.errors.push('cleanup verification timed out: the owned CDP endpoint still serves ' + String(servedPath) + ' on port ' + String(this.port))
        return false
      }
      await sleep(150)
    }
  }

  /** The actual bounded disposal pipeline. */
  async #disposeInternal(options) {
    this.#disposing = true
    const startedAt = Date.now()
    const deadline = startedAt + (options.cleanupTimeoutMs ?? this.cleanupTimeoutMs)
    const report = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.rootRunId,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port || null,
      endpoint: this.endpoint || null,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: this.spawned,
      owned: true,
      strategy: null,
      attempts: [],
      warnings: [...this.#warningsAtLaunch],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      processGroupEmpty: false,
      residualPids: [],
      endpointReleased: false,
      profileRemoved: false,
      leaseRemoved: false,
      timedOut: false,
      durationMs: 0,
      diagnostics: null,
      ok: false,
    }
    const remaining = () => Math.max(0, deadline - Date.now())
    try {
      this.releaseSessions('the owned browser is being disposed')
      if (this.spawnError !== null) {
        report.errors.push('Chrome could not be spawned: ' + String(this.spawnError.message ?? this.spawnError))
        report.strategy = 'launch-failed'
      } else if (this.pid !== undefined) {
        if (this.hasExited()) {
          report.strategy = 'already-exited'
        } else {
          const close = await this.#requestBrowserClose(Math.min(2500, Math.max(500, remaining())))
          if (close.sent) {
            report.attempts.push({ step: 'browser-close' })
            const closed = await this.waitForExit(Math.min(this.gracefulTimeoutMs, remaining()))
            if (closed) report.strategy = 'browser-close'
          } else {
            report.attempts.push({ step: 'browser-close-unavailable', reason: close.reason })
          }
        }
        if (!this.hasExited() && remaining() > 0) {
          this.#signalOwnedProcesses('SIGTERM', report)
          await this.waitForExit(Math.min(this.termTimeoutMs, remaining()))
          if (this.hasExited()) report.strategy = 'sigterm'
        }
        if (!this.hasExited()) {
          this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(this.killTimeoutMs, remaining()))
          report.strategy = 'sigkill'
        }
        if (!this.hasExited() && remaining() <= 0) {
          report.timedOut = true
          report.errors.push('cleanup exceeded its ' + String(options.cleanupTimeoutMs ?? this.cleanupTimeoutMs) + 'ms budget before the main process exited')
        }
        while (remaining() > 0) {
          const groupPids = pidsInGroup(this.pgid)
          if (groupPids.length === 0) break
          for (const pid of groupPids) this.#knownPids.add(pid)
          this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(500, remaining()))
        }
        const residual = pidsInGroup(this.pgid)
        report.residualPids = residual
        report.processGroupEmpty = residual.length === 0
        if (!report.processGroupEmpty) {
          report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' still holds pid(s) ' + residual.join(','))
        }
        if (!this.hasExited()) {
          report.errors.push('cleanup verification failed: the Chrome main process ' + String(this.pid) + ' is still alive')
        }
      } else {
        report.strategy = 'launch-failed'
        report.processGroupEmpty = true
      }
      report.mainExited = this.hasExited()
      const exitInfo = this.#exitInfo
      if (exitInfo !== null) {
        report.exitCode = exitInfo.code
        report.exitSignal = exitInfo.signal
      }
      if (this.endpoint !== '') {
        report.endpointReleased = await this.#verifyEndpointReleased(Math.min(this.verifyTimeoutMs, remaining()), report)
      } else {
        report.endpointReleased = true
      }
    } catch (error) {
      report.errors.push('cleanup failed unexpectedly: ' + String(error && error.stack ? error.stack : error))
    } finally {
      if (this.leasePath !== null && existsSync(this.leasePath)) {
        try {
          rmSync(this.leasePath, { force: true })
        } catch (error) {
          report.errors.push('the ownership lease could not be removed: ' + String(error && error.message ? error.message : error))
        }
      }
      report.leaseRemoved = this.leasePath === null || !existsSync(this.leasePath)
      if (this.ownsRunDir && report.leaseRemoved) {
        try {
          const leftovers = existsSync(this.rootRunDir) ? readdirSync(this.rootRunDir) : []
          if (!leftovers.some(entry => entry.endsWith(LEASE_SUFFIX))) rmSync(this.rootRunDir, { recursive: true, force: true })
        } catch {
          // The run directory is best-effort registry metadata, not a resource guarantee.
        }
      }
      try {
        if (existsSync(this.profileDir)) rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      } catch (error) {
        report.errors.push('the Chrome profile directory could not be removed: ' + String(error && error.message ? error.message : error))
      }
      report.profileRemoved = !existsSync(this.profileDir)
      if (!report.profileRemoved) report.errors.push('cleanup verification failed: the Chrome profile directory ' + this.profileDir + ' still exists')
      report.durationMs = Date.now() - startedAt
      report.diagnostics = {
        stdoutTail: this.#stdout.tail(1500),
        stderrTail: this.#stderr.tail(1500),
      }
      report.ok = report.mainExited
        && report.processGroupEmpty
        && report.endpointReleased
        && report.profileRemoved
        && report.leaseRemoved
        && report.errors.length === 0
        && !report.timedOut
      report.summary = summarizeCleanupReport(report)
      this.closed = true
      this.#report = report
    }
    if (options.throwOnFailure === true && !report.ok) {
      throw new BrowserCleanupError('managed browser cleanup failed for ' + this.label + ': ' + report.summary, report)
    }
    return report
  }
}

/** A driver's view of a parent-owned browser. */
export class AttachedBrowser extends BrowserEndpoint {
  #attachedReport = null

  /** @param state - lease-derived endpoint identity. */
  constructor(state) {
    super(state)
    this.owned = false
    this.lease = state.lease ?? null
  }

  /** Release only this driver's CDP sessions; the parent runner owns the Chrome. */
  async dispose() {
    if (this.#attachedReport !== null) return this.#attachedReport
    this.releaseSessions('the driver is releasing its CDP sessions')
    this.closed = true
    this.#attachedReport = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.lease?.rootRunId ?? null,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port ?? null,
      endpoint: this.endpoint,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: false,
      owned: false,
      strategy: 'attached',
      attempts: [],
      warnings: [],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      processGroupEmpty: true,
      residualPids: [],
      endpointReleased: true,
      profileRemoved: false,
      leaseRemoved: true,
      timedOut: false,
      durationMs: 0,
      diagnostics: null,
      ok: true,
      summary: 'attached browser: the driver released its CDP sessions and the parent runner owns the browser',
    }
    return this.#attachedReport
  }
}

/** Validate that an explicit profile directory is not used by a live browser. */
function assertProfileReusable(profileDir) {
  if (!existsSync(profileDir)) return
  const owner = readJson(join(profileDir, OWNER_MARKER))
  if (owner !== null && !isPidAlive(owner.ownerPid)) {
    rmSync(profileDir, { recursive: true, force: true })
    return
  }
  const active = pidsMatchingToken(profileDir)
  if (active.length > 0) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' is still used by pid(s) ' + active.map(match => match.pid).join(',') + '; refusing to reuse it')
  }
  if (owner !== null && isPidAlive(owner.ownerPid)) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' belongs to a live run and cannot be reused')
  }
  rmSync(profileDir, { recursive: true, force: true })
}

/** Create the default run directory for a standalone (driver self-launched) browser. */
function defaultStandaloneRunDir(runId, registryRoot) {
  return join(registryRoot ?? defaultRegistryRoot(), 'standalone-' + runId)
}

/** Sanitize one label for use in a file name. */
function sanitizeFileLabel(label) {
  return String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 48) || 'browser'
}

/** Wait for DevToolsActivePort and return its parsed content. */
async function discoverDevToolsPort(browser, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (browser.spawnError !== null) {
      throw new BrowserLaunchError('Chrome could not be spawned: ' + String(browser.spawnError.message ?? browser.spawnError), { cause: browser.spawnError })
    }
    if (browser.hasExited()) {
      const exitInfo = browser.exitInfo
      throw new BrowserLaunchError('Chrome exited before exposing its DevTools endpoint (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', {
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
    const parsed = readDevToolsActivePort(browser.profileDir)
    if (parsed !== null) return parsed
    await sleep(100)
  }
  throw new BrowserLaunchError('Chrome did not expose a DevTools endpoint within ' + String(timeoutMs) + 'ms', {
    diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
  })
}

/**
 * Launch one managed Chrome with a unique profile and a kernel-assigned
 * DevTools port, and verify endpoint ownership before returning.
 *
 * @param options - label, launcher, profile directory, timeouts and env.
 * @returns the ready managed browser.
 */
export async function launchManagedBrowser(options = {}) {
  return await ManagedBrowser.launch(options)
}

/** Read and validate the lease a parent runner passed to this driver. */
export async function attachBrowserFromEnv(options = {}) {
  const env = options.env ?? process.env
  const endpoint = env[ENDPOINT_ENV]
  if (typeof endpoint !== 'string' || endpoint.length === 0) return null
  const leasePath = env[LEASE_ENV]
  if (typeof leasePath !== 'string' || !existsSync(leasePath)) {
    throw new BrowserLaunchError('the parent runner passed ' + ENDPOINT_ENV + ' without a readable ownership lease (' + LEASE_ENV + ')')
  }
  const lease = readJson(leasePath)
  if (lease === null) throw new BrowserLaunchError('the browser ownership lease ' + leasePath + ' is not valid JSON')
  const expectedRunId = env[BROWSER_RUN_ID_ENV]
  if (typeof expectedRunId === 'string' && expectedRunId !== lease.runId) {
    throw new BrowserLaunchError('the browser lease run id ' + String(lease.runId) + ' does not match ' + BROWSER_RUN_ID_ENV + '=' + expectedRunId)
  }
  if (lease.endpoint !== endpoint) {
    throw new BrowserLaunchError('the passed endpoint ' + endpoint + ' does not match the lease endpoint ' + String(lease.endpoint))
  }
  const verification = await verifyDevToolsOwnership({
    endpoint: lease.endpoint,
    port: lease.port,
    browserWsPath: lease.browserWsPath,
    profileDir: lease.profileDir,
    expectedPid: lease.pid,
    expectedPgid: lease.pgid,
    timeoutMs: options.ownershipTimeoutMs ?? 10000,
  })
  if (!verification.ok) {
    throw new BrowserLaunchError('refusing the parent-provided CDP endpoint: ' + verification.reason, { verification, lease })
  }
  return new AttachedBrowser({
    label: options.label ?? 'driver',
    runId: lease.runId,
    port: lease.port,
    endpoint: lease.endpoint,
    profileDir: lease.profileDir,
    browserWsPath: lease.browserWsPath,
    pid: lease.pid,
    pgid: lease.pgid,
    ownerPidForVerification: lease.pid,
    leasePath,
    lease,
  })
}

/**
 * Acquire a browser for a driver: attach to the parent-owned endpoint when the
 * parent passed one, otherwise launch an owned browser (standalone driver runs).
 *
 * @param options - browser options; the ambient environment selects attach mode.
 * @returns the browser endpoint.
 */
export async function acquireBrowser(options = {}) {
  const attached = await attachBrowserFromEnv({ env: options.env ?? process.env, label: options.label, ownershipTimeoutMs: options.ownershipTimeoutMs })
  if (attached !== null) return attached
  return await launchManagedBrowser(options)
}

/**
 * Run one driver body with a browser that is always disposed afterwards.
 *
 * The original failure is preserved: a cleanup failure is appended to it, and
 * only a cleanup failure without an earlier error becomes a
 * BrowserCleanupError. Cleanup is never silently ignored.
 *
 * @param options - browser options.
 * @param main - driver body receiving the browser endpoint.
 * @returns the body result and the cleanup report.
 */
export async function withManagedBrowser(options, main) {
  const browser = await acquireBrowser(options)
  let failure = null
  let result
  try {
    result = await main(browser)
  } catch (error) {
    failure = error
  }
  const report = await browser.dispose()
  if (!report.ok) {
    const message = 'managed browser cleanup failed for ' + browser.label + ': ' + summarizeCleanupReport(report)
    if (failure !== null) {
      const original = String(failure && failure.message ? failure.message : failure)
      if (failure instanceof Error) {
        failure.message = original + '\n' + message
        failure.browserCleanup = report
        throw failure
      }
      throw new BrowserCleanupError(original + '\n' + message, report)
    }
    throw new BrowserCleanupError(message, report)
  }
  if (failure !== null) throw failure
  return { result, report }
}

/** Render one cleanup report as a short, machine-greppable line. */
export function summarizeCleanupReport(report) {
  if (report === null || report === undefined) return 'no cleanup report'
  const parts = [
    'strategy=' + String(report.strategy),
    'mainExited=' + String(report.mainExited),
    'groupEmpty=' + String(report.processGroupEmpty),
    'endpointReleased=' + String(report.endpointReleased),
    'profileRemoved=' + String(report.profileRemoved),
    'leaseRemoved=' + String(report.leaseRemoved),
    'durationMs=' + String(report.durationMs),
  ]
  if (report.exitCode !== null) parts.push('exitCode=' + String(report.exitCode))
  if (report.exitSignal !== null) parts.push('exitSignal=' + String(report.exitSignal))
  if (Array.isArray(report.residualPids) && report.residualPids.length > 0) parts.push('residualPids=' + report.residualPids.join('|'))
  if (report.warnings.length > 0) parts.push('warnings=' + String(report.warnings.length))
  if (report.errors.length > 0) parts.push('errors=' + report.errors.join(' ; '))
  return parts.join(' ')
}

/** Throw when one cleanup report does not prove a full release. */
export function assertCleanReport(report, label = 'browser') {
  if (report === null || report === undefined) throw new BrowserCleanupError(label + ': no cleanup report was produced', report)
  if (!report.ok) throw new BrowserCleanupError(label + ': ' + summarizeCleanupReport(report), report)
}

/** Terminate one tracked child process with a bounded TERM then KILL escalation. */
async function terminateTrackedChild(child, options = {}) {
  const label = options.label ?? 'child'
  const timeoutMs = options.timeoutMs ?? 10000
  if (child === null || child === undefined) return { label, exited: true, forced: false, code: null }
  if (child.exitCode !== null || child.signalCode !== null) {
    return { label, exited: true, forced: false, code: child.exitCode, signal: child.signalCode }
  }
  let settled = false
  const exited = new Promise(resolve => {
    child.once('exit', (code, signal) => {
      settled = true
      resolve({ code, signal })
    })
  })
  try { child.kill('SIGTERM') } catch { /* already gone */ }
  await Promise.race([exited, sleep(Math.min(2000, timeoutMs))])
  if (!settled) {
    try { child.kill('SIGKILL') } catch { /* already gone */ }
    await Promise.race([exited, sleep(Math.min(2000, Math.max(0, timeoutMs - 2000)))])
  }
  return { label, exited: child.exitCode !== null || child.signalCode !== null, forced: !settled, code: child.exitCode, signal: child.signalCode }
}

/** One runner-owned browser run: registry, browser list and bounded shutdown. */
export class RunContext {
  #browsers = new Set()
  #children = new Map()
  #shutdownPromise = null
  #signalHandlerDisposer = null
  #shuttingDown = false

  /** @param options - label, registry root and evidence summary path. */
  constructor(options = {}) {
    this.label = options.label ?? 'e2e'
    this.runId = options.runId ?? newRunId(this.label)
    this.registryRoot = options.registryRoot ?? defaultRegistryRoot()
    this.runDir = join(this.registryRoot, 'run-' + this.runId)
    this.summaryPath = options.summaryPath ?? null
    this.startedAt = new Date().toISOString()
    this.closed = false
    mkdirSync(this.runDir, { recursive: true })
    writeJsonAtomic(join(this.runDir, 'run.json'), {
      schemaVersion: 1,
      runId: this.runId,
      ownerPid: process.pid,
      label: this.label,
      startedAt: this.startedAt,
    })
  }

  /** Environment every child of this runner should inherit. */
  childEnv(extra = {}) {
    return {
      ...extra,
      [RUN_ID_ENV]: this.runId,
      [RUN_DIR_ENV]: this.runDir,
      [OWNER_PID_ENV]: String(process.pid),
      [REGISTRY_ROOT_ENV]: this.registryRoot,
    }
  }

  /**
   * Launch one browser owned by this run.
   * @param label - phase label.
   * @param options - launch options (profileDir, env, timeouts).
   * @returns the managed browser.
   */
  async launchBrowser(label, options = {}) {
    if (this.closed) throw new Error('run context ' + this.runId + ' is already shut down')
    const browser = await launchManagedBrowser({
      label,
      rootRunId: this.runId,
      rootRunDir: this.runDir,
      ownerPid: process.pid,
      ...options,
    })
    this.#browsers.add(browser)
    return browser
  }

  /** Build the child environment that attaches a driver to one owned browser. */
  envForBrowser(browser, extra = {}) {
    return { ...this.childEnv(extra), ...browser.envForChild() }
  }

  /** Track one child process so shutdown can terminate it if it outlives its phase. */
  trackChild(child, label = 'child') {
    this.#children.set(child, { label, startedAt: Date.now() })
    child.once('exit', () => this.#children.delete(child))
    return child
  }

  /** Stop tracking one child that was awaited normally. */
  untrackChild(child) {
    this.#children.delete(child)
  }

  /** Reap the leases of this run directory (used at shutdown). */
  async reapRun(options = {}) {
    return await reapRunDir(this.runDir, { force: true, ...options })
  }

  /** Dispose owned browsers, terminate leftover children, reap leases and remove the run dir. */
  async shutdown(options = {}) {
    if (this.#shutdownPromise !== null) return await this.#shutdownPromise
    this.#shutdownPromise = this.#shutdownInternal(options)
    return await this.#shutdownPromise
  }

  /** The bounded shutdown pipeline. */
  async #shutdownInternal(options) {
    this.#shuttingDown = true
    const reports = []
    for (const browser of [...this.#browsers].reverse()) {
      reports.push(await browser.dispose({ cleanupTimeoutMs: options.cleanupTimeoutMs }))
    }
    this.#browsers.clear()
    const terminated = []
    for (const [child, meta] of [...this.#children]) {
      terminated.push(await terminateTrackedChild(child, { label: meta.label, timeoutMs: options.childTimeoutMs ?? 5000 }))
    }
    this.#children.clear()
    const reaped = await this.reapRun({ maxAgeMs: 0, force: true })
    const result = {
      label: this.label,
      runId: this.runId,
      runDir: this.runDir,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      reports,
      terminated,
      reaped,
      ok: reports.every(report => report.ok)
        && terminated.every(entry => entry.exited)
        && reaped.every(entry => entry.status === 'reaped' || entry.status === 'metadata-only'),
    }
    if (this.summaryPath !== null) {
      try {
        writeJsonAtomic(this.summaryPath, { ...result, reports: reports.map(boundedReport) })
      } catch {
        // Evidence writing is best effort; cleanup evidence also goes to stderr.
      }
    }
    try {
      const leftover = readdirSync(this.runDir)
      const leasesLeft = leftover.some(entry => entry.endsWith(LEASE_SUFFIX))
      if (!leasesLeft) rmSync(this.runDir, { recursive: true, force: true })
    } catch {
      // The directory may already be gone; that is the desired state.
    }
    this.closed = true
    this.removeSignalHandlers()
    return result
  }

  /** Install bounded SIGINT/SIGTERM cleanup for this run. */
  installSignalHandlers(options = {}) {
    if (this.#signalHandlerDisposer !== null) return this.#signalHandlerDisposer
    const onSignal = (signal) => {
      if (this.#shuttingDown) return
      this.#shuttingDown = true
      console.error('[e2e-browser] received ' + signal + '; releasing run ' + this.runId + ' (browsers, children, profiles)')
      this.shutdown({ cleanupTimeoutMs: options.cleanupTimeoutMs ?? 15000, childTimeoutMs: options.childTimeoutMs ?? 5000 }).then((result) => {
        console.error('[e2e-browser] signal cleanup ' + this.runId + ': ' + (result.ok ? 'PASS' : 'FAIL') + ' ' + JSON.stringify({
          reports: result.reports.map(report => report.summary),
          terminated: result.terminated,
          reaped: result.reaped.map(entry => ({ runId: entry.runId, status: entry.status })),
        }))
        process.exit(signal === 'SIGINT' ? 130 : 143)
      }, (error) => {
        console.error('[e2e-browser] signal cleanup failed: ' + String(error && error.stack ? error.stack : error))
        process.exit(1)
      })
    }
    const onInt = () => onSignal('SIGINT')
    const onTerm = () => onSignal('SIGTERM')
    process.once('SIGINT', onInt)
    process.once('SIGTERM', onTerm)
    this.#signalHandlerDisposer = () => {
      process.removeListener('SIGINT', onInt)
      process.removeListener('SIGTERM', onTerm)
      this.#signalHandlerDisposer = null
    }
    return this.#signalHandlerDisposer
  }

  /** Remove the signal handlers without shutting the run down. */
  removeSignalHandlers() {
    if (this.#signalHandlerDisposer !== null) this.#signalHandlerDisposer()
  }

  /** Whether a shutdown is currently in progress. */
  get shuttingDown() {
    return this.#shuttingDown
  }
}

/** Build the bounded view of one report stored as evidence. */
function boundedReport(report) {
  if (report === null || report === undefined) return null
  return {
    label: report.label,
    runId: report.runId,
    rootRunId: report.rootRunId,
    pid: report.pid,
    pgid: report.pgid,
    port: report.port,
    endpoint: report.endpoint,
    profileDir: report.profileDir,
    strategy: report.strategy,
    attempts: report.attempts,
    warnings: report.warnings,
    errors: report.errors,
    mainExited: report.mainExited,
    exitCode: report.exitCode,
    exitSignal: report.exitSignal,
    processGroupEmpty: report.processGroupEmpty,
    residualPids: report.residualPids,
    endpointReleased: report.endpointReleased,
    profileRemoved: report.profileRemoved,
    leaseRemoved: report.leaseRemoved,
    timedOut: report.timedOut,
    durationMs: report.durationMs,
    ok: report.ok,
    summary: report.summary,
    diagnostics: report.diagnostics,
  }
}

/** Export the bounded report helper for evidence bundles. */
export function cleanupReportForEvidence(report) {
  return boundedReport(report)
}

/**
 * Prove that one lease still describes a browser this repository owns.
 *
 * @param lease - the parsed lease record.
 * @returns the ownership proof used by every reaper.
 */
export function proveLeaseOwnership(lease) {
  const problems = []
  const mainAlive = isPidAlive(lease.pid)
  const groupPids = pidsInGroup(lease.pgid ?? lease.pid)
  const profileDir = typeof lease.profileDir === 'string' ? lease.profileDir : ''
  if (lease.schemaVersion !== 1) problems.push('unsupported lease schema version ' + String(lease.schemaVersion))
  if (!Number.isInteger(lease.pid) || lease.pid <= 0) problems.push('lease has no valid pid')
  if (!Number.isInteger(lease.port) || lease.port <= 0) problems.push('lease has no valid DevTools port')
  if (profileDir.length === 0 || !profileDir.startsWith(tmpdir())) problems.push('profile directory is outside the temporary root')
  if (problems.length > 0) return { ok: false, mainAlive, groupPids, matching: [], problems }
  const marker = readJson(join(profileDir, OWNER_MARKER))
  if (marker === null) problems.push('the ownership marker is missing from the profile directory')
  else if (marker.runId !== lease.runId) problems.push('the ownership marker names a different run id')
  const matching = pidsMatchingToken(profileDir)
  const matchingPids = matching.map(match => match.pid)
  if (mainAlive && !matchingPids.includes(lease.pid)) problems.push('the live main pid does not carry this profile directory on its command line')
  if (mainAlive && !groupPids.includes(lease.pid)) problems.push('the lease pid is not the recorded process group leader')
  if (!mainAlive && groupPids.length > 0 && groupPids.every(pid => !matchingPids.includes(pid))) problems.push('no process group member proves this profile directory')
  const devtools = readDevToolsActivePort(profileDir)
  if (devtools !== null && devtools.port !== lease.port) problems.push('DevToolsActivePort names port ' + String(devtools.port) + ' but the lease says ' + String(lease.port))
  return { ok: problems.length === 0, mainAlive, groupPids, matching: matchingPids, problems, devToolsActivePort: devtools }
}

/** Remove one lease file and its profile directory after a successful reap. */
function cleanReapedArtifacts(lease) {
  const errors = []
  if (typeof lease.profileDir === 'string' && lease.profileDir.startsWith(tmpdir())) {
    try {
      rmSync(lease.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch (error) {
      errors.push(String(error && error.message ? error.message : error))
    }
  }
  if (typeof lease.__leasePath === 'string') {
    try { rmSync(lease.__leasePath, { force: true }) } catch (error) { errors.push(String(error && error.message ? error.message : error)) }
  }
  return errors
}

/**
 * Reap one run directory: every lease whose browser is provably this
 * repository's is terminated (TERM then KILL on the recorded process group) and
 * its profile removed. Unverifiable leases are reported, never killed.
 *
 * @param runDir - run registry directory.
 * @param options - age guard and force flag.
 * @returns one result entry per lease.
 */
export async function reapRunDir(runDir, options = {}) {
  const results = []
  if (!existsSync(runDir)) return results
  let entries
  try {
    entries = readdirSync(runDir)
  } catch {
    return results
  }
  for (const entry of entries) {
    if (!entry.endsWith(LEASE_SUFFIX)) continue
    const leasePath = join(runDir, entry)
    const lease = readJson(leasePath)
    if (lease === null) {
      results.push({ leasePath, runId: null, status: 'unverified', reason: 'the lease file is not valid JSON' })
      continue
    }
    lease.__leasePath = leasePath
    const createdAt = Date.parse(lease.createdAt ?? '') || 0
    if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && Date.now() - createdAt < options.maxAgeMs) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', reason: 'younger than maxAgeMs' })
      continue
    }
    const ownerPid = lease.ownerPid
    if (!options.force && isPidAlive(ownerPid)) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', reason: 'owning run ' + String(ownerPid) + ' is still alive' })
      continue
    }
    const proof = proveLeaseOwnership(lease)
    if (!proof.ok) {
      if (!proof.mainAlive && proof.groupPids.length === 0 && !existsSync(lease.profileDir)) {
        cleanReapedArtifacts(lease)
        results.push({ leasePath, runId: lease.runId, status: 'metadata-only', reason: proof.problems.join('; ') })
      } else {
        results.push({
          leasePath,
          runId: lease.runId,
          status: 'unverified',
          reason: proof.problems.join('; '),
          pid: lease.pid,
          profileDir: lease.profileDir,
        })
      }
      continue
    }
    const attempts = []
    const pgid = lease.pgid ?? lease.pid
    const signal = (name) => {
      const current = pidsInGroup(pgid)
      if (current.length === 0) return
      if (isPidAlive(lease.pid)) {
        try { process.kill(-pgid, name); attempts.push({ signal: name, mode: 'process-group' }) } catch (error) { if (error.code !== 'ESRCH') attempts.push({ signal: name, error: String(error.code ?? error) }) }
        return
      }
      const unproven = current.filter(pid => !proof.matching.includes(pid))
      if (unproven.length > 0) {
        attempts.push({ signal: name, skipped: 'unowned group members ' + unproven.join(',') })
        return
      }
      try { process.kill(-pgid, name); attempts.push({ signal: name, mode: 'process-group' }) } catch (error) { if (error.code !== 'ESRCH') attempts.push({ signal: name, error: String(error.code ?? error) }) }
    }
    signal('SIGTERM')
    const termDeadline = Date.now() + (options.termTimeoutMs ?? 2000)
    while (Date.now() < termDeadline && pidsInGroup(pgid).length > 0) await sleep(100)
    if (pidsInGroup(pgid).length > 0) {
      signal('SIGKILL')
      const killDeadline = Date.now() + (options.killTimeoutMs ?? 2000)
      while (Date.now() < killDeadline && pidsInGroup(pgid).length > 0) await sleep(100)
    }
    const residual = pidsInGroup(pgid)
    let errors = []
    let status = 'residual'
    if (residual.length === 0) {
      errors = cleanReapedArtifacts(lease)
      status = errors.length === 0 ? 'reaped' : 'residual'
    }
    results.push({
      leasePath,
      runId: lease.runId,
      status,
      pid: lease.pid,
      pgid,
      profileDir: lease.profileDir,
      attempts,
      residualPids: residual,
      errors,
    })
  }
  return results
}

/**
 * Reap every stale run under a registry root (the targeted recovery for a
 * parent killed with SIGKILL). Runs whose owner is alive are skipped unless
 * force; only provably owned browsers are signalled.
 *
 * @param options - registry root, age guard and force flag.
 * @returns a bounded summary of every run and lease considered.
 */
export async function reapStaleBrowserRuns(options = {}) {
  const registryRoot = options.registryRoot ?? defaultRegistryRoot()
  const summary = { registryRoot, scannedRuns: 0, reaped: [], skipped: [], unverified: [], removedRunDirs: [], ok: true }
  if (!existsSync(registryRoot)) return summary
  let entries
  try {
    entries = readdirSync(registryRoot)
  } catch {
    return summary
  }
  for (const entry of entries) {
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    const runDir = join(registryRoot, entry)
    const meta = readJson(join(runDir, 'run.json'))
    summary.scannedRuns += 1
    if (meta !== null) {
      const age = Date.now() - (Date.parse(meta.startedAt ?? '') || 0)
      if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && age < options.maxAgeMs) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'younger than maxAgeMs' })
        continue
      }
      if (!options.force && isPidAlive(meta.ownerPid)) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'owning run ' + String(meta.ownerPid) + ' is alive' })
        continue
      }
    }
    const results = await reapRunDir(runDir, options)
    for (const result of results) {
      if (result.status === 'reaped' || result.status === 'metadata-only') summary.reaped.push(result)
      else if (result.status === 'unverified' || result.status === 'residual') summary.unverified.push(result)
      else summary.skipped.push(result)
    }
    try {
      const leftover = readdirSync(runDir)
      const leasesLeft = leftover.some(entry => entry.endsWith(LEASE_SUFFIX))
      const ownerGone = meta === null || !isPidAlive(meta.ownerPid) || options.force === true
      if (!leasesLeft && ownerGone) {
        rmSync(runDir, { recursive: true, force: true })
        summary.removedRunDirs.push(runDir)
      }
    } catch {
      // Directory already gone; nothing to remove.
    }
  }
  summary.ok = summary.unverified.length === 0
  return summary
}


/** Spawn one child process tracked by a run context; awaits its exit with an optional timeout. */
function spawnTracked(context, options) {
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    stdio: options.stdio ?? 'inherit',
  })
  if (context !== null && context !== undefined) context.trackChild(child, options.label ?? 'child')
  return child
}

/** Wait for one child process, optionally enforcing a timeout and killing it on expiry. */
async function waitForTrackedChild(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return { code: child.exitCode, signal: child.signalCode, timedOut: false }
  }
  const exit = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal, timedOut: false }))
  })
  if (!timeoutMs || timeoutMs <= 0) return await exit
  let timer = null
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ code: null, signal: null, timedOut: true }), timeoutMs)
  })
  const result = await Promise.race([exit, timeout])
  if (timer !== null) clearTimeout(timer)
  return result
}

/**
 * Run one child of a runner with bounded lifetime and cleanup.
 *
 * The child is registered with the run context so a runner-level SIGINT or
 * SIGTERM terminates it even while it is awaited; on a timeout it is escalated
 * to SIGKILL and the call rejects with the timeout reason instead of hanging.
 *
 * @param context - the owning run context (or null).
 * @param options - command, args, cwd, env, stdio, label and timeout.
 * @returns the exit status.
 */
export async function runChildProcess(context, options) {
  const label = options.label ?? 'child'
  const child = spawnTracked(context, options)
  const result = await waitForTrackedChild(child, options.timeoutMs ?? 0)
  if (context !== null && context !== undefined) context.untrackChild(child)
  if (result.timedOut === true) {
    await terminateTrackedChild(child, { label, timeoutMs: 5000 })
    throw new Error(label + ' exceeded its ' + String(options.timeoutMs) + 'ms timeout and was terminated')
  }
  return result
}

/** Return a failure description when a cleanup report does not prove a full release. */
export function describeCleanupFailure(report, label = 'browser') {
  if (report !== null && report !== undefined && report.ok === true) return null
  return 'the managed browser resources are fully released (' + label + '): false — ' + summarizeCleanupReport(report)
}

/** Create one runner-owned browser run. */
export function createRunContext(options = {}) {
  return new RunContext(options)
}
