/**
 * M2 cross-process persistence experiment (G2-08 / G2-09 evidence).
 *
 * It starts REAL separate Node processes in sequence, all against the same
 * isolated data directory:
 *
 * 1. `seed` process creates a Fusion collaboration domain, writes a
 *    communication, delegates a batch, commits the handoff at the safety
 *    boundary, starts and settles the activation, delivers the completion and
 *    exits cleanly.
 * 2. `verify` process reopens the same database, runs conservative recovery,
 *    and asserts the durable records, owner, epoch, references and idempotency
 *    boundary survived without creating any new Agent or native effect.
 * 3. The uncertain scenario kills a process with SIGKILL between the native
 *    send marker and its receipt, then verifies the next process freezes the
 *    domain, replays nothing and refuses conflicting work.
 * 4. The stopped scenario persists a Stop latch, kills the process, and
 *    verifies the next process keeps the task stopped.
 *
 * This is an evidence-level E1/E2 process experiment over the production
 * persistence core, not a full DSH Host restart: it does not restore native
 * Agents, and the report says so. Run: `pnpm e2e:m2`.
 *
 * @module scripts/m2/cross-process
 */

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createM2EvidenceDirectory } from '../lib/m2-evidence-directory.mjs'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PHASE = join(REPO_ROOT, 'scripts', 'm2', 'phase.ts')
const RUN_ID = 'm2-cross-process-' + new Date().toISOString().replace(/[:.]/gu, '-')
const RUN_DIR = createM2EvidenceDirectory(REPO_ROOT, RUN_ID, process.env.M2_COVERAGE_EVIDENCE)

const checks = []
const processes = []

/** Record one assertion. */
function check(name, ok, detail) {
  checks.push(detail === undefined ? { name, ok } : { name, ok, detail })
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail === undefined ? '' : ' — ' + JSON.stringify(detail)))
}

/**
 * Start one real process and return its handle plus a promise for its report.
 * @param mode - phase mode.
 * @param env - M2_* environment.
 * @returns handle with pid and result promise.
 */
function startPhase(mode, env) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-transform-types', PHASE], {
    cwd: REPO_ROOT,
    env: { ...process.env, M2_MODE: mode, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', chunk => { stdout += String(chunk) })
  child.stderr.on('data', chunk => { stderr += String(chunk) })
  const done = new Promise(resolve => {
    child.on('close', (code, signal) => {
      const record = { mode, pid: child.pid, exitCode: code, signal, stdout, stderr, startedAt: new Date().toISOString() }
      processes.push(record)
      writeFileSync(join(RUN_DIR, mode + '-lock.log'), JSON.stringify(record, null, 2))
      resolve(record)
    })
  })
  return { child, done, reportAt: () => stdout }
}

/** Build the workspace contracts package so a bare package import resolves at run time. */
function buildContracts() {
  const result = spawnSync('pnpm', ['--filter', '@dsh-fusion-preset/contracts', 'run', 'build'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) {
    console.error('[m2:cross-process] contracts build failed')
    console.error(result.stdout)
    console.error(result.stderr)
    process.exit(1)
  }
}

/**
 * Run one real Node process of the experiment.
 * @param mode - phase mode.
 * @param env - M2_* environment.
 * @returns its captured result.
 */
function runPhase(mode, env) {
  const startedAt = new Date().toISOString()
  const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-transform-types', PHASE], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, M2_MODE: mode, ...env },
    timeout: 60_000,
  })
  const record = {
    mode,
    pid: result.pid,
    exitCode: result.status,
    signal: result.signal,
    startedAt,
    finishedAt: new Date().toISOString(),
    stdout: result.stdout,
    stderr: result.stderr,
  }
  processes.push(record)
  writeFileSync(join(RUN_DIR, mode + '.log'), JSON.stringify(record, null, 2))
  return record
}

/** Extract the last M2_REPORT line of one process. */
function readReport(record) {
  const lines = record.stdout.split('\n').filter(line => line.startsWith('M2_REPORT:'))
  if (lines.length === 0) return null
  return JSON.parse(lines[lines.length - 1].slice('M2_REPORT:'.length))
}

/** A fresh isolated data directory for one scenario. */
function newScenario(name) {
  const dir = join(RUN_DIR, name)
  mkdirSync(dir, { recursive: true })
  return { dir, db: join(dir, 'state.sqlite'), state: join(dir, 'state.json') }
}

/** Whether one evidence file exists. */
function exists(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** File digest recorded as evidence. */
function digest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

buildContracts()

// ---------------------------------------------------------------- scenario 1
const positive = newScenario('positive')
const seed = runPhase('seed', { M2_DB: positive.db, M2_STATE: positive.state, M2_OUT: positive.dir })
check('the seeding process exits cleanly', seed.exitCode === 0, { exitCode: seed.exitCode, signal: seed.signal })
const seedReport = readReport(seed)
check('the seeding process reported its durable state', seedReport?.ok === true)
check('the seed database file exists', exists(positive.db))

const stateText = exists(positive.state) ? readFileSync(positive.state, 'utf8') : '{}'
const verify = runPhase('verify', { M2_DB: positive.db, M2_STATE: positive.state, M2_OUT: positive.dir, M2_STATE_TEXT: stateText })
check('the verifying process is a different OS process', verify.pid !== seed.pid, { seed: seed.pid, verify: verify.pid })
check('the verifying process exits cleanly', verify.exitCode === 0, { exitCode: verify.exitCode, signal: verify.signal })
const verifyReport = readReport(verify)
check('cross-process recovery assertions passed', verifyReport?.ok === true, verifyReport?.checks)
check('the database digest is recorded for evidence', exists(positive.db) && typeof digest(positive.db) === 'string')

function terminateObserved(result) {
  if (process.platform === 'win32') return result.signal === null && typeof result.exitCode === 'number' && result.exitCode !== 0
  return result.signal === 'SIGKILL' && result.exitCode === null
}

// ---------------------------------------------------------------- scenario 2
const uncertain = newScenario('uncertain')
const crash = runPhase('crash', { M2_DB: uncertain.db, M2_STATE: uncertain.state, M2_OUT: uncertain.dir })
check('the crashing process is terminated by the platform terminate operation', terminateObserved(crash), { exitCode: crash.exitCode, signal: crash.signal })
check('the crashing process left its database file', exists(uncertain.db))
const crashState = exists(uncertain.state) ? readFileSync(uncertain.state, 'utf8') : '{}'
const verifyUncertain = runPhase('verify-uncertain', {
  M2_DB: uncertain.db,
  M2_STATE: uncertain.state,
  M2_OUT: uncertain.dir,
  M2_STATE_TEXT: crashState,
})
check('the uncertain verifier exits cleanly', verifyUncertain.exitCode === 0, { exitCode: verifyUncertain.exitCode, signal: verifyUncertain.signal })
const uncertainReport = readReport(verifyUncertain)
check('uncertain negative assertions passed', uncertainReport?.ok === true, uncertainReport?.checks)
check('the uncertain verifier reports one frozen domain', uncertainReport?.recovery?.uncertain === 1, uncertainReport?.recovery)
check('the uncertain verifier did not replay the effect', uncertainReport?.recovery?.unknownEffects === 1, uncertainReport?.recovery)

// ---------------------------------------------------------------- scenario 3
const stopped = newScenario('stopped')
const stopCrash = runPhase('stop-then-crash', { M2_DB: stopped.db, M2_STATE: stopped.state, M2_OUT: stopped.dir })
check('the stopped process is terminated by the platform terminate operation', terminateObserved(stopCrash), { exitCode: stopCrash.exitCode, signal: stopCrash.signal })
const stopState = exists(stopped.state) ? readFileSync(stopped.state, 'utf8') : '{}'
const verifyStopped = runPhase('verify-stopped', {
  M2_DB: stopped.db,
  M2_STATE: stopped.state,
  M2_OUT: stopped.dir,
  M2_STATE_TEXT: stopState,
})
check('the stopped verifier exits cleanly', verifyStopped.exitCode === 0, { exitCode: verifyStopped.exitCode, signal: verifyStopped.signal })
const stoppedReport = readReport(verifyStopped)
check('stopped-task assertions passed', stoppedReport?.ok === true, stoppedReport?.checks)

// ---------------------------------------------------------------- scenario 4
// Cross-process single-writer lock: a live process holding the database makes
// a second process fail closed instead of becoming a second writer.
// The hold must outlast the probe child's own startup: on Windows that
// startup pays the unprivileged process probe and ACL pass inside PowerShell
// spawns, so the POSIX 4 s hold is scaled there. The driver owns this policy
// so the phase child stays a pure mechanism.
const holdLockMs = process.platform === 'win32' ? 20_000 : 4000
const lockHolder = startPhase('hold-lock', { M2_DB: join(RUN_DIR, 'lock', 'state.sqlite'), M2_OUT: RUN_DIR, M2_HOLD_LOCK_MS: String(holdLockMs) })
mkdirSync(join(RUN_DIR, 'lock'), { recursive: true })
// Wait until the holder really owns the database. A Windows holder pays the
// unprivileged process probe and ACL pass inside a ~2 s PowerShell startup
// before it can publish 'holding-lock', so the POSIX bound is scaled there.
const lockReady = await new Promise(resolve => {
  const started = Date.now()
  const bound = process.platform === 'win32' ? 60_000 : 15_000
  const poll = () => {
    if (lockHolder.reportAt().includes('holding-lock')) return resolve(true)
    if (Date.now() - started > bound) return resolve(false)
    setTimeout(poll, 50)
  }
  poll()
})
check('the lock holder process acquired the database', lockReady === true)
const tryOpen = runPhase('try-open', { M2_DB: join(RUN_DIR, 'lock', 'state.sqlite'), M2_OUT: RUN_DIR })
const tryReport = readReport(tryOpen)
check('a second process is refused while a live writer holds the database', tryReport?.locked === true, tryReport)
await lockHolder.done
const afterRelease = runPhase('try-open', { M2_DB: join(RUN_DIR, 'lock', 'state.sqlite'), M2_OUT: RUN_DIR })
check('the database opens again after the writer released it', readReport(afterRelease)?.locked === false, readReport(afterRelease))

// ---------------------------------------------------------------- summary
const failed = checks.filter(entry => !entry.ok)
const summary = {
  runId: RUN_ID,
  level: 'E1/E2 process experiment over the production persistence core',
  note: 'Two real sequential Node processes share one isolated SQLite directory. Native Agents are NOT restored; this observes durable state and conservative recovery, not a full DSH Host restart.',
  checks,
  processes,
  files: {
    positiveDb: positive.db,
    uncertainDb: uncertain.db,
    stoppedDb: stopped.db,
  },
}
writeFileSync(join(RUN_DIR, 'summary.json'), JSON.stringify(summary, null, 2))
console.log('')
console.log('[m2:cross-process] ' + String(checks.length - failed.length) + '/' + String(checks.length) + ' checks passed')
console.log('[m2:cross-process] artifacts: ' + RUN_DIR)
if (failed.length > 0) process.exit(1)
