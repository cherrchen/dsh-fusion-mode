#!/usr/bin/env node
/**
 * M3 PF-4 / M5 PF-05: real independent-process tests of the single-writer
 * database lock.
 *
 * Every scenario runs real separately spawned Node processes against one
 * database path. PF-05 adds the takeover-marker refusals: an existing marker is
 * never reaped, so a stale lock with a marker fails closed until manual cleanup,
 * and an active marker is never deleted. The concurrent-startup scenario also
 * verifies the surviving database with an explicit integrity check.
 *
 * @module scripts/m3/lock-process
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createM3EvidenceDirectory } from '../lib/m3-evidence-directory.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const STAMP = new Date().toISOString().replace(/[:.]/g, '-')
const RUN_DIR = createM3EvidenceDirectory(REPO, STAMP, process.env.M3_LOCK_EVIDENCE)

const PHASE = join(REPO, 'scripts', 'm3', 'lock-phase.ts')
const CRASH_PHASE = join(REPO, 'scripts', 'm3', 'lock-takeover-crash-phase.ts')
const NODE_FLAGS = ['--disable-warning=ExperimentalWarning', '--experimental-transform-types']

let failures = 0
const checks = []
let scenario = 'setup'

function check(name, ok, detail) {
  checks.push({ scenario: scenario, name: name, ok: ok, detail: detail ?? '' })
  if (!ok) failures += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + detail))
}

/** A process id that is certainly not running: a child that already exited. */
function deadPid() {
  const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
  if (child.pid === undefined) throw new Error('the probe child never started')
  return child.pid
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
  scenario = 'concurrent startup'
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
  const verify = runPhase('verify-integrity', dbPath)
  check('concurrent first open: the recovered database passes integrity_check', verify.report !== null && verify.report.opened === true && verify.report.integrity === 'ok', JSON.stringify(verify.report))
  check('concurrent first open: the recovered database reports a schema version', verify.report !== null && typeof verify.report.schemaVersion === 'number' && verify.report.schemaVersion > 0, JSON.stringify(verify.report ?? null))
  rmSync(dir, { recursive: true, force: true })
}

function scenarioPartialRecord() {
  scenario = 'unreadable lock record'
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
  scenario = 'stale main lock'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-stale-'))
  const dbPath = join(dir, 'state.sqlite')
  writeFileSync(dbPath + '.lock', JSON.stringify({ pid: 999999, nonce: 'stale', startedAt: new Date().toISOString(), databasePath: dbPath }))
  const result = runPhase('try-open', dbPath)
  check('stale lock with a dead pid: a later process may take over', result.report !== null && result.report.opened === true, JSON.stringify(result.report))
  check('stale lock: the takeover releases cleanly', existsSync(dbPath + '.lock') === false)
  check('stale lock: the takeover marker is released with the cleanup', existsSync(dbPath + '.lock.takeover') === false)
  rmSync(dir, { recursive: true, force: true })
}

function scenarioWrongOwnerRelease() {
  scenario = 'wrong owner release'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-wrong-'))
  const dbPath = join(dir, 'state.sqlite')
  const result = runPhase('wrong-release', dbPath)
  check('release by a handle that no longer owns the lock keeps the record', result.report !== null && result.report.opened === true && result.report.lockExistsAfterClose === true, JSON.stringify(result.report))
  rmSync(dbPath + '.lock', { force: true })
  rmSync(dir, { recursive: true, force: true })
}

async function scenarioSigkill() {
  scenario = 'SIGKILL recovery'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-sigkill-'))
  const dbPath = join(dir, 'state.sqlite')
  const holder = spawnPhase('open-hold-until-killed', dbPath)
  const firstReport = await holder.reportPromise
  check('SIGKILL recovery: the holder opened and published a lock record', firstReport.opened === true)
  check('SIGKILL recovery: no takeover marker exists before the crash', existsSync(dbPath + '.lock.takeover') === false)
  holder.child.kill('SIGKILL')
  await sleep(300)
  const takeover = runPhase('try-open', dbPath)
  check('SIGKILL recovery: a later process takes over the stale record', takeover.report !== null && takeover.report.opened === true, JSON.stringify(takeover.report))
  check('SIGKILL recovery: the takeover and the lock are released after the open', existsSync(dbPath + '.lock') === false && existsSync(dbPath + '.lock.takeover') === false)
  check('SIGKILL recovery: the recovered database file exists', existsSync(dbPath) === true)
  rmSync(dir, { recursive: true, force: true })
}

function scenarioNormalRelease() {
  scenario = 'normal release'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-normal-'))
  const dbPath = join(dir, 'state.sqlite')
  const result = runPhase('normal-reopen', dbPath)
  check('normal release: the lock is removed and the path reopens', result.report !== null && result.report.opened === true && result.report.reopened === true && result.report.lockExistsAfterClose === false, JSON.stringify(result.report))
  const later = runPhase('try-open', dbPath)
  check('normal release: another process can open the released path', later.report !== null && later.report.opened === true, JSON.stringify(later.report))
  rmSync(dir, { recursive: true, force: true })
}

async function scenarioStaleTakeoverMarker() {
  scenario = 'stale takeover marker'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-stale-takeover-'))
  const dbPath = join(dir, 'state.sqlite')
  const lockPath = dbPath + '.lock'
  const takeoverPath = lockPath + '.takeover'
  const dead = deadPid()
  writeFileSync(lockPath, JSON.stringify({ pid: dead, nonce: 'stale-nonce', startedAt: new Date().toISOString(), databasePath: dbPath }))
  writeFileSync(takeoverPath, JSON.stringify({ pid: dead, nonce: 'stale-takeover', startedAt: new Date().toISOString() }))
  const lockBefore = readFileSync(lockPath, 'utf8')
  const takeoverBefore = readFileSync(takeoverPath, 'utf8')
  const attempts = [spawnPhase('try-open', dbPath), spawnPhase('try-open', dbPath), spawnPhase('try-open', dbPath)]
  const reports = await Promise.all(attempts.map(function (entry) { return entry.reportPromise }))
  check('stale takeover marker: every concurrent open is refused as locked', reports.every(function (report) { return report.opened === false && report.reason === 'locked' }), JSON.stringify(reports))
  check('stale takeover marker: the refusal names the lock and the marker', reports.every(function (report) { return String(report.message).includes(lockPath) && String(report.message).includes(takeoverPath) }), JSON.stringify(reports.map(function (report) { return report.message })))
  check('stale takeover marker: the refusal names the manual cleanup step', reports.every(function (report) { return /manually/.test(String(report.message)) }))
  check('stale takeover marker: both records are preserved byte for byte', readFileSync(lockPath, 'utf8') === lockBefore && readFileSync(takeoverPath, 'utf8') === takeoverBefore)
  check('stale takeover marker: no writer created the database', existsSync(dbPath) === false)
  rmSync(lockPath, { force: true })
  rmSync(takeoverPath, { force: true })
  const recovered = runPhase('try-open', dbPath)
  check('stale takeover marker: manual cleanup restores the open path', recovered.report !== null && recovered.report.opened === true, JSON.stringify(recovered.report))
  rmSync(dir, { recursive: true, force: true })
}

async function scenarioActiveTakeoverMarker() {
  scenario = 'active takeover marker'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-active-takeover-'))
  const dbPath = join(dir, 'state.sqlite')
  const lockPath = dbPath + '.lock'
  const takeoverPath = lockPath + '.takeover'
  const holder = spawn(process.execPath, ['-e', 'setInterval(function () { return undefined }, 1000)'], { stdio: 'ignore' })
  try {
    await sleep(200)
    if (holder.pid === undefined) throw new Error('the live marker holder never started')
    writeFileSync(lockPath, JSON.stringify({ pid: deadPid(), nonce: 'stale-nonce', startedAt: new Date().toISOString(), databasePath: dbPath }))
    writeFileSync(takeoverPath, JSON.stringify({ pid: holder.pid, nonce: 'active-takeover', startedAt: new Date().toISOString() }))
    const result = runPhase('try-open', dbPath)
    check('active takeover marker: the open is refused as locked', result.report !== null && result.report.opened === false && result.report.reason === 'locked', JSON.stringify(result.report))
    check('active takeover marker: the live marker is not deleted', existsSync(takeoverPath) === true && readFileSync(takeoverPath, 'utf8').includes('active-takeover'))
    check('active takeover marker: the stale main lock is not deleted', existsSync(lockPath) === true && readFileSync(lockPath, 'utf8').includes('stale-nonce'))
  } finally {
    holder.kill('SIGKILL')
    await sleep(100)
    rmSync(dir, { recursive: true, force: true })
  }
}


/**
 * M8D-F12: deterministic crash inside the exact takeover removal window.
 *
 * The child removes the observed stale main lock and is SIGKILLed before the
 * witness and takeover marker release instructions can run. The resulting
 * state is the worst legal interruption of the protocol: no main lock, one
 * preserved takeover marker and one private witness name. A later normal
 * acquisition must succeed because there is no owner left to protect; the
 * marker is evidence of the interrupted cleanup and must neither become an
 * ownership record nor be treated as a writer.
 */
async function scenarioCrashDuringTakeoverCleanup() {
  scenario = 'crash during takeover cleanup'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-takeover-crash-'))
  const dbPath = join(dir, 'state.sqlite')
  const lockPath = dbPath + '.lock'
  const takeoverPath = lockPath + '.takeover'
  writeFileSync(lockPath, JSON.stringify({ pid: deadPid(), nonce: 'crash-window-stale', startedAt: new Date().toISOString(), databasePath: dbPath }))
  const child = spawn(process.execPath, [...NODE_FLAGS, CRASH_PHASE], {
    cwd: REPO,
    env: { ...process.env, M3_LOCK_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exit = await new Promise(function (resolve) {
    child.once('exit', function (code, signal) { resolve({ code: code, signal: signal }) })
  })
  const terminated = exit !== null && typeof exit === 'object' && (exit.signal === 'SIGKILL' || (process.platform === 'win32' && exit.signal === null && exit.code !== 0))
  check('takeover crash: the fault-injected child was killed in the exact removal window', terminated, JSON.stringify(exit))
  check('takeover crash: the stale main lock was removed before the crash', existsSync(lockPath) === false)
  check('takeover crash: the interrupted takeover marker survives as evidence', existsSync(takeoverPath) === true)
  const marker = readFileSync(takeoverPath, 'utf8')
  check('takeover crash: the surviving marker records the killed cleanup owner', marker.includes('"pid":' + String(child.pid)), marker)
  const reopened = runPhase('try-open', dbPath)
  check('takeover crash: a later process opens because no main lock owner remains', reopened.report !== null && reopened.report.opened === true, JSON.stringify(reopened.report))
  check('takeover crash: the leftover marker is never treated as a writer lock', readFileSync(takeoverPath, 'utf8') === marker)
  check('takeover crash: the reopened database closes without a main lock', existsSync(lockPath) === false)
  const again = runPhase('try-open', dbPath)
  check('takeover crash: the preserved marker does not block another normal open', again.report !== null && again.report.opened === true, JSON.stringify(again.report))
  rmSync(dir, { recursive: true, force: true })
}

/**
 * PF-08: a leftover takeover marker without a main lock.
 *
 * The marker only authorizes cleaning one stale main lock; a normal acquisition
 * needs no cleanup and therefore must not read, reap or replace it. The marker
 * is left exactly as found, and the next open after the clean release still
 * works. This is the complement of the stale-takeover scenario, where the
 * marker blocks a cleanup that would need it.
 */
function scenarioAbsentLockWithTakeoverMarker() {
  scenario = 'absent main lock with takeover marker'
  const dir = mkdtempSync(join(tmpdir(), 'm3-lock-absent-takeover-'))
  const dbPath = join(dir, 'state.sqlite')
  const lockPath = dbPath + '.lock'
  const takeoverPath = lockPath + '.takeover'
  writeFileSync(takeoverPath, JSON.stringify({ pid: deadPid(), nonce: 'leftover-mark', startedAt: new Date().toISOString() }))
  const markerBefore = readFileSync(takeoverPath, 'utf8')
  check('absent main lock: the takeover marker is the only record', existsSync(lockPath) === false)
  const opened = runPhase('try-open', dbPath)
  check('absent main lock: a normal acquisition succeeds without the marker', opened.report !== null && opened.report.opened === true, JSON.stringify(opened.report))
  check('absent main lock: the leftover marker is preserved byte for byte', readFileSync(takeoverPath, 'utf8') === markerBefore)
  check('absent main lock: the released path holds no main lock', existsSync(lockPath) === false)
  const again = runPhase('try-open', dbPath)
  check('absent main lock: the preserved marker does not block a later normal open', again.report !== null && again.report.opened === true, JSON.stringify(again.report))
  rmSync(takeoverPath, { force: true })
  rmSync(dir, { recursive: true, force: true })
}

await scenarioConcurrent()
scenarioPartialRecord()
scenarioStaleRecord()
scenarioWrongOwnerRelease()
await scenarioSigkill()
scenarioNormalRelease()
await scenarioStaleTakeoverMarker()
await scenarioActiveTakeoverMarker()
await scenarioCrashDuringTakeoverCleanup()
scenarioAbsentLockWithTakeoverMarker()

const summary = {
  runId: new Date().toISOString(),
  scenarios: Array.from(new Set(checks.map(function (entry) { return entry.scenario }))),
  checks: checks,
  total: checks.length,
  failures: failures,
  passed: checks.filter(function (entry) { return entry.ok }).length,
}
writeFileSync(join(RUN_DIR, 'summary.json'), JSON.stringify(summary, null, 2))
console.log('\n' + summary.passed + '/' + summary.total + ' checks passed, run: ' + RUN_DIR)
if (failures > 0) process.exitCode = 1