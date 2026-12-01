#!/usr/bin/env node
/**
 * Driver child used by the managed-browser lifecycle tests.
 *
 * It acquires a browser exactly like a real driver (attach to the parent-owned
 * endpoint when the parent passed one, otherwise launch its own), opens one CDP
 * page session, optionally hangs (so the parent can SIGKILL it) or fails, and
 * always disposes before exiting. A cleanup failure is appended to the original
 * failure instead of replacing it.
 *
 * Usage: node driver-child.mjs <label> [--hang] [--fail]
 *
 * @module tests/fixtures/e2e-chrome/driver-child
 */

import { acquireBrowser, summarizeCleanupReport } from '../../../scripts/e2e/browser.mjs'

const label = process.argv[2] ?? 'driver-child'
const hang = process.argv.includes('--hang')
const fail = process.argv.includes('--fail')
const fakeScript = process.env.FAKE_CHROME_SCRIPT
const chromeLauncher = fakeScript === undefined ? undefined : { command: process.execPath, args: [fakeScript] }
const browser = await acquireBrowser({
  label,
  chromeLauncher,
  startupTimeoutMs: Number(process.env.DRIVER_STARTUP_TIMEOUT_MS ?? '4000'),
  cleanupTimeoutMs: Number(process.env.DRIVER_CLEANUP_TIMEOUT_MS ?? '10000'),
  gracefulTimeoutMs: Number(process.env.DRIVER_GRACEFUL_TIMEOUT_MS ?? '1000'),
  termTimeoutMs: Number(process.env.DRIVER_TERM_TIMEOUT_MS ?? '1500'),
  killTimeoutMs: Number(process.env.DRIVER_KILL_TIMEOUT_MS ?? '1000'),
  verifyTimeoutMs: Number(process.env.DRIVER_VERIFY_TIMEOUT_MS ?? '1200'),
})
let failure = null
try {
  const session = await browser.connectPage({ timeoutMs: 3000, connectTimeoutMs: 3000 })
  await session.send('Page.enable')
  if (hang) {
    console.log('DRIVER-READY ' + JSON.stringify({ label, pid: browser.pid, port: browser.port, profileDir: browser.profileDir, owned: browser.owned }))
    await new Promise(() => { /* the parent terminates this process */ })
  }
  if (fail) throw new Error('ORIGINAL-DRIVER-FAILURE')
} catch (error) {
  failure = error
}
const report = await browser.dispose()
if (!report.ok) {
  const message = 'DRIVER-CLEANUP-FAILED ' + summarizeCleanupReport(report)
  console.log(message)
  if (failure !== null) {
    failure.message = String(failure.message) + '\n' + message
    throw failure
  }
  throw new Error(message)
}
console.log('DRIVER-CLEANUP ' + JSON.stringify({ ok: report.ok, strategy: report.strategy, owned: report.owned }))
if (failure !== null) throw failure
