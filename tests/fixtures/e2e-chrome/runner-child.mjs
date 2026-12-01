#!/usr/bin/env node
/**
 * Runner child used by the managed-browser lifecycle tests.
 *
 * It owns a RunContext exactly like a parent runner, launches browsers (and one
 * tracked child process), installs the bounded SIGINT/SIGTERM cleanup and then
 * either shuts down normally, simulates a partial stage failure, or waits to be
 * signalled.
 *
 * Usage: node runner-child.mjs [--shutdown] [--stage-fail] [--hang]
 *
 * @module tests/fixtures/e2e-chrome/runner-child
 */

import { spawn } from 'node:child_process'
import { createRunContext } from '../../../scripts/e2e/browser.mjs'

const shutdownMode = process.argv.includes('--shutdown')
const stageFail = process.argv.includes('--stage-fail')
const fakeScript = process.env.FAKE_CHROME_SCRIPT
const chromeLauncher = fakeScript === undefined ? undefined : { command: process.execPath, args: [fakeScript] }
const context = createRunContext({ label: 'runner-child', summaryPath: process.env.RUNNER_SUMMARY_PATH })
context.installSignalHandlers()

const browserA = await context.launchBrowser('phase-a', {
  chromeLauncher,
  startupTimeoutMs: 4000,
  cleanupTimeoutMs: 10000,
  gracefulTimeoutMs: 800,
  termTimeoutMs: 800,
  killTimeoutMs: 800,
  verifyTimeoutMs: 1000,
})
const dummy = context.trackChild(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }), 'dummy-child')

if (stageFail) {
  // Partial startup failure: the second phase cannot launch and is reported,
  // then the runner recovers and continues with a later phase.
  let stageFailure = null
  try {
    await context.launchBrowser('phase-b-fails', {
      chromeLauncher,
      env: { FAKE_CHROME_MODE: 'no-devtools' },
      startupTimeoutMs: 600,
      cleanupTimeoutMs: 8000,
      gracefulTimeoutMs: 500,
      termTimeoutMs: 500,
      killTimeoutMs: 500,
      verifyTimeoutMs: 500,
    })
  } catch (error) {
    stageFailure = String(error && error.message ? error.message : error)
    console.log('STAGE-FAILURE ' + JSON.stringify({ message: stageFailure.slice(0, 200) }))
  }
  const browserC = await context.launchBrowser('phase-c', {
    chromeLauncher,
    startupTimeoutMs: 4000,
    cleanupTimeoutMs: 10000,
    gracefulTimeoutMs: 800,
    termTimeoutMs: 800,
    killTimeoutMs: 800,
    verifyTimeoutMs: 1000,
  })
  const result = await context.shutdown()
  console.log('RUNNER-SHUTDOWN ' + JSON.stringify({ ok: result.ok, stageFailure: stageFailure !== null, ports: [browserA.port, browserC.port], reports: result.reports.map(report => ({ label: report.label, ok: report.ok, strategy: report.strategy })), terminated: result.terminated }))
  process.exit(result.ok && stageFailure !== null ? 0 : 1)
}

const browserB = await context.launchBrowser('phase-b', {
  chromeLauncher,
  startupTimeoutMs: 4000,
  cleanupTimeoutMs: 10000,
  gracefulTimeoutMs: 800,
  termTimeoutMs: 800,
  killTimeoutMs: 800,
  verifyTimeoutMs: 1000,
})
console.log('RUNNER-READY ' + JSON.stringify({
  runId: context.runId,
  runDir: context.runDir,
  ports: [browserA.port, browserB.port],
  profileDirs: [browserA.profileDir, browserB.profileDir],
  browserPids: [browserA.pid, browserB.pid],
  dummyPid: dummy.pid,
}))

if (shutdownMode) {
  await new Promise(resolve => setTimeout(resolve, 100))
  const result = await context.shutdown()
  console.log('RUNNER-SHUTDOWN ' + JSON.stringify({
    ok: result.ok,
    reports: result.reports.map(report => ({ label: report.label, ok: report.ok, strategy: report.strategy, profileRemoved: report.profileRemoved })),
    terminated: result.terminated,
    runDirExistsAfterShutdown: false,
  }))
  process.exit(result.ok ? 0 : 1)
}
await new Promise(() => { /* the parent signals or kills this process */ })
