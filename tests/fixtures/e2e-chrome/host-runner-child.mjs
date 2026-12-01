#!/usr/bin/env node
/**
 * Runner child used by the run-owned Host lifecycle tests.
 *
 * It owns a RunContext exactly like a real Runner, spawns its fake Host through
 * context.startHost() and reports the ownership facts the test asserts on. It
 * never launches a real DSH Host and never signals anything it did not spawn.
 *
 * Modes (HOST_RUNNER_MODE):
 *   ready-hang    print HOST-RUNNER-READY, then wait to be signalled
 *   ready-stop    print HOST-RUNNER-READY, stop the Host, shut the run down
 *   never-ready   wait for a URL that never appears (timeout path)
 *   exit-early    the fake Host exits before the URL
 *   stage-fail    Host becomes ready, then a browser launch fails before start
 *
 * @module tests/fixtures/e2e-chrome/host-runner-child
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRunContext, freeTcpPort } from '../../../scripts/e2e/browser.mjs'

const mode = process.env.HOST_RUNNER_MODE ?? 'ready-hang'
const stateDir = process.env.HOST_RUNNER_STATE_DIR ?? process.cwd()
const tempDir = process.env.HOST_RUNNER_TEMP_DIR ?? join(stateDir, 'host-runner-temp')
const fakeHost = process.env.FAKE_HOST_SCRIPT
const readyTimeoutMs = Number(process.env.HOST_RUNNER_TIMEOUT_MS ?? '4000')
mkdirSync(tempDir, { recursive: true })
writeFileSync(join(tempDir, 'marker.txt'), 'temporary state\n')
const context = createRunContext({
  label: 'host-runner-child',
  registryRoot: process.env.FUSION_E2E_REGISTRY_ROOT,
  summaryPath: join(stateDir, 'browser-run.json'),
})
context.installSignalHandlers()

/** Emit one machine-readable marker line. */
function emit(marker, data = {}) {
  console.log(marker + ' ' + JSON.stringify(data))
}

/** Render one shutdown result as bounded evidence. */
function summarizeShutdown(result) {
  return {
    ok: result.ok,
    reports: result.reports.map(report => ({ ok: report.ok, outcome: report.outcome })),
    terminated: result.terminated,
    reaped: result.reaped.map(entry => ({ status: entry.status, outcome: entry.outcome })),
  }
}

/** Run one Host phase; failures are reported, never converted into a normal exit. */
async function main() {
  const port = await freeTcpPort()
  emit('HOST-RUNNER-WAIT', { port, tempDir, runDir: context.runDir })
  const host = await context.startHost({
    label: 'fake-host',
    port,
    command: process.execPath,
    args: [fakeHost, '--port=' + String(port)],
    env: {
      ...process.env,
      FAKE_HOST_MODE: process.env.FAKE_HOST_MODE
        ?? (mode === 'never-ready' ? 'never-ready' : mode === 'exit-early' ? 'exit-early' : 'ready'),
    },
    readyTimeoutMs,
    cleanupPaths: [tempDir],
  })
  emit('HOST-RUNNER-READY', { pid: host.pid, port: host.port, url: host.url, tempDir, runDir: context.runDir })
  if (mode === 'ready-hang') await new Promise(() => { /* the parent signals this process */ })
  if (mode === 'ready-stop' || mode === 'ready-stall') {
    const stop = await context.stopHost(host, { cleanupPaths: [tempDir] })
    emit('HOST-RUNNER-STOPPED', { ok: stop.ok, outcome: stop.outcome, portReleased: stop.portReleased })
    const result = await context.shutdown()
    emit('HOST-RUNNER-SHUTDOWN', summarizeShutdown(result))
    process.exitCode = stop.ok && result.ok ? 0 : 1
    return
  }
  if (mode === 'stage-fail') {
    let failure = null
    try {
      await context.launchBrowser('bad-launcher', {
        chromeLauncher: { command: '/nonexistent/wp07-absent-chrome', args: [] },
        startupTimeoutMs: 800,
        cleanupTimeoutMs: 1000,
      })
    } catch (error) {
      failure = error
    }
    emit('HOST-RUNNER-STAGE-FAILURE', { message: String(failure && failure.message ? failure.message : failure) })
    const stop = await context.stopHost(host, { cleanupPaths: [tempDir] })
    const result = await context.shutdown()
    emit('HOST-RUNNER-SHUTDOWN', summarizeShutdown(result))
    process.exitCode = failure !== null && stop.ok && result.ok ? 1 : 2
    return
  }
  process.exitCode = 1
}

try {
  await main()
} catch (error) {
  emit('HOST-RUNNER-FAILURE', {
    message: String(error && error.message ? error.message : error),
    outcome: error?.details?.outcome ?? null,
    report: error?.details?.report ?? null,
    diagnostics: error?.details?.diagnostics ?? null,
    tempDir,
    runDir: context.runDir,
  })
  const result = await context.shutdown()
  emit('HOST-RUNNER-SHUTDOWN', summarizeShutdown(result))
  process.exitCode = 1
}
