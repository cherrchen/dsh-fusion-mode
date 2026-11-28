#!/usr/bin/env node
/**
 * M3 PF-4: real independent-process tests of the single-writer database lock.
 *
 * @module scripts/m3/lock-process
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const STAMP = new Date().toISOString().replace(/[:.]/g, '-')
const RUN_DIR = join(REPO, 'evidence', 'm3', 'pf-04-lock', 'run-' + STAMP)
mkdirSync(RUN_DIR, { recursive: true })

const PHASE = join(REPO, 'scripts', 'm3', 'lock-phase.ts')
const NODE_FLAGS = ['--disable-warning=ExperimentalWarning', '--experimental-transform-types']

let failures = 0
const checks = []

function check(name, ok, detail) {
  checks.push({ name, ok, detail: detail ?? '' })
  if (!ok) failures += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + detail))
}

function runPhase(mode, dbPath) {
  const result = spawnSync(process.execPath, [...NODE_FLAGS, PHASE], {
    cwd: REPO,
    env: { ...process.env, M3_LOCK_MODE: mode, M3_LOCK_DB: dbPath },
    encoding: 'utf8',
    timeout: 60000,
  })
  writeFileSync(join(RUN_DIR, mode + '-' + Date.now() + '.log'), String(result.stdout) + '\n' + String(result.stderr))
  const line = String(result.stdout).split('\n').reverse().find(function (entry) { return entry.startsWith('M3_LOCK_REPORT:') })
  if (line === undefined) return { exitCode: result.status, report: null }
  return { exitCode: result.status, report: JSON.parse(line.slice('M3_LOCK_REPORT:'.length)) }
}

function spawnPhase(mode, dbPath) {
  const child = spawn(process.execPath, [...NODE_FLAGS, PHASE], {
    cwd: REPO,
    env: { ...process.env, M3_LOCK_MODE: mode, M3_LOCK_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const reportPromise = new Promise(function (resolve) {
    child.stdout.on('data', function (chunk) {
      output += String(chunk)
      const line = output.split('\n').find(function (entry) { return entry.startsWith('M3_LOCK_REPORT:') })
      if (line !== undefined) resolve(JSON.parse(line.slice('M3_LOCK_REPORT:'.length)))
    })
    child.stderr.on('data', function (chunk) { output += String(chunk) })
  })
  return { child: child, reportPromise: reportPromise, output: function () { return output } }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms) })
}

async function scenarioConcurrent() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-concurrent-'))
  const dbPath = join(dir, 'state.sqlite')
  const first = spawnPhase('hold', dbPath)
  const second = spawnPhase('hold', dbPath)
  const reports = await Promise.all([first.reportPromise, second.reportPromise])
  const opened = reports.filter(function (report) { return report.opened === true })
  check('concurrent first open: exactly one writer wins', opened.length === 1, JSON.stringify(reports))
  const loser = reports.find(function (report) { return report.opened === false })
  check('concurrent first open: the other process is refused as locked', loser !== undefined && loser.reason === 'locked', JSON.stringify(loser ?? null))
  for (const entry of [first, second]) entry.child.kill('SIGKILL')
  await sleep(300)
  const takeover = runPhase('try-open', dbPath)
  check('killed holder: a later process takes over the stale lock', takeover.report !== null && takeover.report.opened === true, JSON.stringify(takeover.report))
  rmSync(dir, { recursive: true, force: true })
}

function scenarioPartialRecord() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-partial-'))
  const dbPath = join(dir, 'state.sqlite')
  writeFileSync(dbPath + '.lock', '')
  const result = runPhase('try-open', dbPath)
  check('unwritten lock record: the open is refused instead of stealing', result.report !== null && result.report.opened === false && result.report.reason === 'locked', JSON.stringify(result.report))
  check('unwritten lock record: the diagnostic names the limitation', result.report !== null && /unreadable|manually/.test(String(result.report.message)), result.report === null ? '' : String(result.report.message))
  check('unwritten lock record: the lock file is preserved', existsSync(dbPath + '.lock'))
  rmSync(dir, { recursive: true, force: true })
}

function scenarioStaleRecord() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-stale-'))
  const dbPath = join(dir, 'state.sqlite')
  writeFileSync(dbPath + '.lock', JSON.stringify({ pid: 999999, nonce: 'stale', startedAt: new Date().toISOString(), databasePath: dbPath }))
  const result = runPhase('try-open', dbPath)
  check('stale lock with a dead pid: a later process may take over', result.report !== null && result.report.opened === true, JSON.stringify(result.report))
  check('stale lock: the takeover releases cleanly', existsSync(dbPath + '.lock') === false)
  rmSync(dir, { recursive: true, force: true })
}

function scenarioWrongOwnerRelease() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-wrong-'))
  const dbPath = join(dir, 'state.sqlite')
  const result = runPhase('wrong-release', dbPath)
  check('release by a handle that no longer owns the lock keeps the record', result.report !== null && result.report.opened === true && result.report.lockExistsAfterClose === true, JSON.stringify(result.report))
  rmSync(dbPath + '.lock', { force: true })
  rmSync(dir, { recursive: true, force: true })
}

async function scenarioSigkill() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-sigkill-'))
  const dbPath = join(dir, 'state.sqlite')
  const holder = spawnPhase('open-hold-until-killed', dbPath)
  const firstReport = await holder.reportPromise
  check('SIGKILL recovery: the holder opened and published a lock record', firstReport.opened === true)
  holder.child.kill('SIGKILL')
  await sleep(300)
  const takeover = runPhase('try-open', dbPath)
  check('SIGKILL recovery: a later process takes over the stale record', takeover.report !== null && takeover.report.opened === true, JSON.stringify(takeover.report))
  rmSync(dir, { recursive: true, force: true })
}

function scenarioNormalRelease() {
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-normal-'))
  const dbPath = join(dir, 'state.sqlite')
  const result = runPhase('normal-reopen', dbPath)
  check('normal release: the lock is removed and the path reopens', result.report !== null && result.report.opened === true && result.report.reopened === true && result.report.lockExistsAfterClose === false, JSON.stringify(result.report))
  rmSync(dir, { recursive: true, force: true })
}

await scenarioConcurrent()
scenarioPartialRecord()
scenarioStaleRecord()
scenarioWrongOwnerRelease()
await scenarioSigkill()
scenarioNormalRelease()

const summary = { runId: new Date().toISOString(), checks: checks, failures: failures, passed: checks.filter(function (entry) { return entry.ok }).length }
writeFileSync(join(RUN_DIR, 'summary.json'), JSON.stringify(summary, null, 2))
console.log('\n' + summary.passed + '/' + checks.length + ' checks passed, run: ' + RUN_DIR)
if (failures > 0) process.exitCode = 1