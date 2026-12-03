#!/usr/bin/env node
/**
 * Bounded repetition experiment for the H07 run-owned Host release path.
 *
 * Reproduces the exact H07 scenario from tests/unit/e2e-host-lifecycle.spec.ts:
 * a ready-late fake Host (listens immediately, prints its tokenized URL only
 * after FAKE_HOST_DELAY_MS) behind a 300 ms ready timeout. Every iteration
 * records the real release report; a non-VERIFIED_CLEAN outcome preserves the
 * complete report plus immediate port diagnostics and exits non-zero.
 *
 * --negative-oracle additionally proves that an independently listening peer on
 * the same port number (another loopback address) still yields RESIDUAL with the
 * real listener pid while the registered temporary paths stay in place, and that
 * the same Host is released VERIFIED_CLEAN once that listener is gone. This is
 * a diagnostic program: it never changes the VERIFIED_CLEAN contract, never
 * retries a failed release inside one attempt, and never signals a process it
 * did not spawn.
 *
 * Usage:
 *   node tests/fixtures/e2e-chrome/h07-repetition.mjs [--iterations=N]
 *     [--concurrency=K] [--timeout-ms=300] [--delay-ms=900]
 *     [--out=.work/h07/h07-repetition.json] [--keep-failures]
 *     [--negative-oracle]
 *
 * Exit code: 0 clean, 1 a real non-clean release or a violated oracle,
 * 2 the negative oracle is unavailable on this platform.
 *
 * @module tests/fixtures/e2e-chrome/h07-repetition
 */

import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CleanupOutcome, createRunContext, freeTcpPort } from '../../../scripts/e2e/browser.mjs'

const REPO = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const HOST_RUNNER = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'host-runner-child.mjs')
const FAKE_HOST = join(REPO, 'tests', 'fixtures', 'e2e-chrome', 'fake-host.mjs')

/** Read one --name=value option with a default. */
function option(name, fallback) {
  const prefix = '--' + name + '='
  const found = process.argv.find(argument => argument.startsWith(prefix))
  return found === undefined ? fallback : found.slice(prefix.length)
}

const iterations = Math.max(1, Number(option('iterations', '50')))
const concurrency = Math.max(1, Number(option('concurrency', '1')))
const readyTimeoutMs = Number(option('timeout-ms', '300'))
const delayMs = Number(option('delay-ms', '900'))
const keepFailures = process.argv.includes('--keep-failures')
const runNegativeOracle = process.argv.includes('--negative-oracle')
const outPath = resolve(REPO, option('out', join('.work', 'h07', 'h07-repetition.json')))

/** Collect one child's stdout/stderr. */
function collect(child) {
  const state = { stdout: '', stderr: '' }
  child.stdout.on('data', chunk => { state.stdout += String(chunk) })
  child.stderr.on('data', chunk => { state.stderr += String(chunk) })
  return state
}

/** Wait for one marker line and return its parsed payload. */
function waitForMarker(state, marker, timeoutMs = 20000) {
  return new Promise((resolveMarker, rejectMarker) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const index = state.stdout.indexOf(marker + ' ')
      if (index >= 0) {
        clearInterval(timer)
        clearTimeout(deadline)
        const line = state.stdout.slice(index).split('\n')[0]
        resolveMarker({ at: Date.now(), payload: JSON.parse(line.slice(line.indexOf(marker + ' ') + marker.length + 1)) })
        return
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        clearTimeout(deadline)
        rejectMarker(new Error('timed out waiting for ' + marker))
      }
    }, 10)
    const deadline = setTimeout(() => { clearInterval(timer); rejectMarker(new Error('timed out waiting for ' + marker)) }, timeoutMs + 1000)
  })
}

/** Wait for one child to exit. */
function waitExit(child, timeoutMs = 25000) {
  return new Promise((resolveExit, rejectExit) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolveExit({ code: child.exitCode, signal: child.signalCode })
    const timer = setTimeout(() => rejectExit(new Error('child exit timeout')), timeoutMs)
    child.once('exit', (code, signal) => { clearTimeout(timer); resolveExit({ code, signal }) })
  })
}

/** Immediate port diagnostics for one port, never throwing. */
function portDiagnostics(port) {
  const out = { port, listeners: null, listenersError: null }
  try {
    out.listeners = execFileSync('lsof', ['-nP', '-a', '-iTCP:' + String(port), '-sTCP:LISTEN', '-Fp'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch (error) {
    out.listenersError = { status: typeof error.status === 'number' ? error.status : null, message: String(error.message ?? error) }
  }
  return out
}

/** Run the H07 scenario once and record the real release report. */
async function runOnce(index) {
  const dir = mkdtempSync(join(tmpdir(), 'h07-repetition-'))
  const startedAt = Date.now()
  const child = spawn(process.execPath, [HOST_RUNNER], {
    cwd: REPO,
    env: {
      ...process.env,
      FAKE_HOST_SCRIPT: FAKE_HOST,
      HOST_RUNNER_MODE: 'ready',
      HOST_RUNNER_STATE_DIR: join(dir, 'state'),
      HOST_RUNNER_TEMP_DIR: join(dir, 'runner-temp'),
      FAKE_HOST_STATE_DIR: join(dir, 'host-state'),
      FUSION_E2E_REGISTRY_ROOT: join(dir, 'registry'),
      HOST_RUNNER_TIMEOUT_MS: String(readyTimeoutMs),
      FAKE_HOST_MODE: 'ready-late',
      FAKE_HOST_DELAY_MS: String(delayMs),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const state = collect(child)
  const result = { index, startedAt }
  try {
    const wait = await waitForMarker(state, 'HOST-RUNNER-WAIT')
    result.port = wait.payload.port
    result.waitMarkerMs = wait.at - startedAt
    const failure = await waitForMarker(state, 'HOST-RUNNER-FAILURE')
    result.failureMs = failure.at - startedAt
    result.releaseMs = failure.at - wait.at
    result.message = failure.payload.message
    result.report = failure.payload.report
    result.exit = await waitExit(child)
    result.totalMs = Date.now() - startedAt
  } catch (error) {
    result.error = String(error && error.message ? error.message : error)
    result.tail = state.stdout.slice(-3000) + state.stderr.slice(-3000)
    try { child.kill('SIGKILL') } catch { /* already gone */ }
  }
  result.outcome = result.report?.outcome ?? 'MISSING'
  if (result.outcome !== 'VERIFIED_CLEAN') {
    result.portDiagnostics = portDiagnostics(result.port ?? result.report?.port ?? 0)
    if (keepFailures) result.preservedDir = dir
  }
  if (result.preservedDir === undefined) {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* already gone */ }
  }
  return result
}

/** Bind one listener to one address, reporting unavailable instead of throwing. */
function listenOn(port, address) {
  return new Promise(resolveListen => {
    const server = createServer(socket => socket.end())
    server.once('error', error => resolveListen({ available: false, reason: address + ': ' + String(error.message ?? error) }))
    server.listen(port, address, () => resolveListen({ available: true, server }))
  })
}

/**
 * Negative oracle: a real peer listener on the same port number at another
 * loopback address keeps the release RESIDUAL with that pid, and the same Host
 * is released VERIFIED_CLEAN once the peer is closed.
 */
async function negativeOracle() {
  const dir = mkdtempSync(join(tmpdir(), 'h07-negative-'))
  const context = createRunContext({ label: 'h07-negative-oracle', registryRoot: join(dir, 'registry') })
  const tempDir = join(dir, 'runner-temp')
  mkdirSync(tempDir, { recursive: true })
  writeFileSync(join(tempDir, 'marker.txt'), 'temporary state\n')
  const result = { name: 'foreign-listener-residual', steps: [] }
  try {
    const port = await freeTcpPort()
    const host = await context.startHost({
      label: 'fake-host',
      port,
      command: process.execPath,
      args: [FAKE_HOST, '--port=' + String(port)],
      env: { ...process.env, FAKE_HOST_MODE: 'ready', FAKE_HOST_STATE_DIR: join(dir, 'host-state') },
      readyTimeoutMs: 10000,
      cleanupPaths: [tempDir],
    })
    result.port = port
    result.steps.push('ready pid=' + String(host.pid))
    let peer = await listenOn(port, '::1')
    if (peer.available !== true) peer = await listenOn(port, '127.0.0.2')
    if (peer.available !== true) {
      result.status = 'unavailable'
      result.reason = peer.reason
      await context.stopHost(host)
      return result
    }
    const first = await context.stopHost(host, { cleanupPaths: [tempDir] })
    result.residual = { outcome: first.outcome, ok: first.ok, portReleased: first.portReleased, errors: first.errors, removedPaths: first.removedPaths }
    result.residualHolds = first.outcome === CleanupOutcome.RESIDUAL && first.errors.join(' ').includes(String(process.pid))
    await new Promise(resolveClose => peer.server.close(() => resolveClose()))
    const second = await context.stopHost(host, { cleanupPaths: [tempDir] })
    result.cleanRetry = { outcome: second.outcome, ok: second.ok, removedPaths: second.removedPaths }
    result.cleanRetryHolds = second.outcome === CleanupOutcome.VERIFIED_CLEAN && second.ok === true
    result.status = result.residualHolds === true && result.cleanRetryHolds === true ? 'PASS' : 'FAIL'
    return result
  } finally {
    if (!context.closed) await context.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Run the bounded repetition and optionally the negative oracle. */
async function main() {
  mkdirSync(join(REPO, '.work', 'h07'), { recursive: true })
  const results = []
  const nextIndex = { value: 1 }
  const worker = async () => {
    while (nextIndex.value <= iterations) {
      const index = nextIndex.value
      nextIndex.value += 1
      const result = await runOnce(index)
      results.push(result)
      console.log('run ' + String(index).padStart(3) + '/' + String(iterations) +
        ' outcome=' + result.outcome +
        ' releaseMs=' + String(result.releaseMs ?? '?') +
        (result.outcome === 'VERIFIED_CLEAN' ? '' : ' *** ' + JSON.stringify(result.report?.errors ?? result.error)))
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  results.sort((left, right) => left.index - right.index)
  const clean = results.filter(result => result.outcome === 'VERIFIED_CLEAN').length
  const negative = runNegativeOracle ? await negativeOracle() : null
  if (negative !== null) {
    console.log('NEGATIVE_ORACLE ' + JSON.stringify(negative))
  }
  const summary = {
    experiment: 'H07 ready-late release bounded repetition',
    platform: process.platform + '-' + process.arch,
    node: process.version,
    readyTimeoutMs,
    delayMs,
    iterations: results.length,
    concurrency,
    clean,
    nonClean: results.length - clean,
    outcomes: results.reduce((counts, result) => { counts[result.outcome] = (counts[result.outcome] ?? 0) + 1; return counts }, {}),
    releaseMs: results.map(result => result.releaseMs).filter(value => typeof value === 'number'),
    negativeOracle: negative,
  }
  mkdirSync(resolve(outPath, '..'), { recursive: true })
  writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2) + '\n')
  console.log('SUMMARY ' + JSON.stringify(summary))
  console.log('WROTE ' + outPath)
  if (summary.nonClean !== 0) {
    process.exitCode = 1
  } else if (negative !== null && negative.status === 'FAIL') {
    process.exitCode = 1
  } else if (negative !== null && negative.status === 'unavailable') {
    process.exitCode = 2
  } else {
    process.exitCode = 0
  }
}

await main()
