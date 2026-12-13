/**
 * Evidence artifacts of the M8-B3 task-persistence crash harness.
 *
 * A run only counts when it leaves enough material to audit the claim: the
 * crashed database files and their WAL/SHM companions, the durable rows read
 * back from SQLite, the post-recovery copies, and one run.json that summarises
 * every case, the cleanup outcome and the exact lanes the matrix does not cover.
 *
 * @module scripts/lib/m8-b3-task-crash-evidence
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isProcessAlive } from './m8-b3-task-crash-process.mjs'
import { CRASH_CASES } from './m8-b3-task-crash-protocol.mjs'

/** Crash lanes the current matrix intentionally does not execute. */
export const UNCOVERED_LANES = Object.freeze([
  'Service-level authorization after commit and before Hold release',
  'Native Queue survival or disappearance across a real Host restart',
  'Crash during actual model/provider/native request execution after task selection (this coordinator/store harness mounts no model or native service)',
  'Service-level pre-claim queue/cancellation integration (coordinator/store persistence boundaries only)',
])

/**
 * Read the durable rows the oracle judges from one SQLite file.
 *
 * @param databasePath - SQLite file left by the crashed child.
 * @param record - optional check recorder that receives the quick_check result.
 * @returns the durable rows in stable rowid order.
 */
export function readDurableRows(databasePath, record = null) {
  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    const table = name => db.prepare('SELECT * FROM ' + name + ' ORDER BY rowid').all().map(row => JSON.parse(JSON.stringify(row)))
    const result = {
      collaborations: table('collaborations'),
      userTasks: table('user_tasks'),
      roleBindings: table('role_bindings'),
      auditEvents: table('audit_events').map(row => ({ ...row, payload_json: JSON.parse(row.payload_json) })),
      effects: table('effects'),
      handoffs: table('handoffs'),
      activations: table('activation_intents'),
      controlCommands: table('control_commands'),
    }
    if (record !== null) record.check('sqlite.quick_check', db.prepare('PRAGMA quick_check').get().quick_check === 'ok')
    return result
  } finally {
    db.close()
  }
}

/**
 * Copy a database file together with the WAL and SHM companions that exist.
 *
 * @param options - copy inputs.
 * @param options.directory - evidence directory that receives the copies.
 * @param options.databasePath - SQLite file to copy, without its companions.
 * @param options.name - file name the copy is written under, without the suffix.
 * @returns the copied files with their source path and byte size.
 */
export function copyDatabaseFiles({ directory, databasePath, name }) {
  mkdirSync(directory, { recursive: true })
  const files = []
  for (const suffix of ['', '-wal', '-shm']) {
    const source = databasePath + suffix
    if (!existsSync(source)) continue
    const target = join(directory, name + suffix)
    copyFileSync(source, target)
    files.push({ source, copy: target, bytes: readFileSync(source).length })
  }
  return files
}

/**
 * Copy the crashed database files and dump its durable rows into the evidence.
 *
 * @param options - copy inputs.
 * @param options.directory - evidence directory that receives the copies.
 * @param options.databasePath - SQLite file left by the crashed child.
 * @param options.label - base name of the durable-row JSON dump.
 * @param options.record - optional check recorder for the quick_check result.
 * @returns the copied files with their source path and byte size.
 */
export function copySqliteEvidence({ directory, databasePath, label, record = null }) {
  const files = copyDatabaseFiles({ directory, databasePath, name: 'state.sqlite' })
  writeFileSync(join(directory, label + '.json'), JSON.stringify(readDurableRows(databasePath, record), null, 2) + '\n')
  return files
}

/**
 * Preserve the post-recovery database files so a later audit can re-read them.
 *
 * @param options - preserve inputs.
 * @param options.directory - evidence directory that receives the copies.
 * @param options.databasePath - SQLite file after the recovery process exited.
 * @returns the preserved file paths.
 */
export function preservePostRecoveryDatabase({ directory, databasePath }) {
  return copyDatabaseFiles({ directory, databasePath, name: 'state.sqlite' }).map(file => file.copy)
}

/**
 * Create the timestamped run directory and its private work directory.
 *
 * @param options - creation inputs.
 * @param options.evidenceRoot - evidence tree that owns run directories.
 * @param options.startedAt - run start time used in the directory name.
 * @returns the run root and the work directory that owns the SQLite files.
 */
export function createRunRoot({ evidenceRoot, startedAt = new Date() }) {
  const runRoot = join(evidenceRoot, startedAt.toISOString().replace(/[:.]/g, '-'))
  mkdirSync(runRoot, { recursive: true })
  const work = join(runRoot, 'work')
  mkdirSync(work, { recursive: true, mode: 0o700 })
  return { runRoot, work }
}

/**
 * Summarise cleanup after every case finished.
 *
 * @param options - cleanup inputs.
 * @param options.work - work directory that owned the SQLite files.
 * @param options.kept - whether the caller asked to keep the work directory.
 * @param options.entries - per-case evidence entries.
 * @param options.alive - process liveness probe, defaults to isProcessAlive.
 * @returns the cleanup facts recorded in run.json.
 */
export function buildCleanupReport({ work, kept, entries, alive = isProcessAlive }) {
  return {
    workDirectory: work,
    kept,
    residualProcesses: entries.map(entry => {
      const exit = entry.kill?.exit
      const exited = exit !== null && typeof exit === 'object' && exit.timeout !== true
      return {
        caseId: entry.id,
        pid: entry.childPid,
        alive: entry.childPid !== null && !exited ? alive(entry.childPid) : false,
      }
    }),
    residualLocks: existsSync(work) ? readdirSync(work).filter(name => name.includes('.lock')) : [],
    recoveredDatabasesPreserved: entries.every(entry => Array.isArray(entry.recoveredDatabaseCopy)
      && entry.recoveredDatabaseCopy.length > 0
      && entry.recoveredDatabaseCopy.every(path => existsSync(path))),
  }
}

/**
 * Report the status of every published case, including the unselected ones.
 *
 * @param options - coverage inputs.
 * @param options.cases - complete case table, defaults to CRASH_CASES.
 * @param options.selected - cases the command line selected.
 * @param options.entries - completed per-case evidence entries.
 * @returns one row per published case with its verdict or NOT RUN.
 */
export function buildCoveredCases({ cases = CRASH_CASES, selected, entries }) {
  return cases.map(spec => ({
    id: spec.id,
    boundary: spec.boundary,
    status: selected.some(entry => entry.id === spec.id)
      ? entries.find(entry => entry.id === spec.id).verdict
      : 'NOT RUN',
  }))
}

/**
 * Build the run.json report of one harness run.
 *
 * @param options - report inputs.
 * @param options.runRoot - timestamped evidence directory.
 * @param options.repoRoot - repository root.
 * @param options.childDriverPath - produced crash child driver path.
 * @param options.selected - cases the command line selected.
 * @param options.entries - completed per-case evidence entries.
 * @param options.cleanup - cleanup facts.
 * @param options.failures - recorded check failures.
 * @param options.finishedAt - run end time.
 * @returns the report object written to run.json.
 */
export function buildRunReport({ runRoot, repoRoot, childDriverPath, selected, entries, cleanup, failures, finishedAt = new Date() }) {
  return {
    startedAt: runRoot,
    finishedAt: finishedAt.toISOString(),
    productionBuild: join(repoRoot, 'packages', 'host', 'dist', 'index.js'),
    childHarness: childDriverPath,
    realParentSigkill: entries.every(entry => entry.kill?.real === true),
    entries,
    covered: buildCoveredCases({ selected, entries }),
    uncovered: [...UNCOVERED_LANES],
    cleanup,
    failures,
    passed: failures.length === 0
      && entries.every(entry => entry.verdict === 'PASS')
      && cleanup.residualProcesses.every(entry => entry.alive === false)
      && cleanup.residualLocks.length === 0
      && cleanup.recoveredDatabasesPreserved,
  }
}

/**
 * Write run.json into the run directory.
 * @param options - write inputs.
 * @param options.runRoot - timestamped evidence directory.
 * @param options.report - report returned by buildRunReport.
 */
export function writeRunReport({ runRoot, report }) {
  writeFileSync(join(runRoot, 'run.json'), JSON.stringify(report, null, 2) + '\n')
}

/** Repository-relative evidence path, used in the final console line. */
export function evidenceRelativePath(repoRoot, path) {
  return relative(repoRoot, path)
}
