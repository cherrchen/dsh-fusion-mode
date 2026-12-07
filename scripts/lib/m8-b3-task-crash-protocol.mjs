/**
 * Marker and argument contract shared by the M8-B3 task-persistence crash harness.
 *
 * The parent harness and the independently killed child processes have to agree
 * on the marker identity, the persistence crash lanes and the process-entry
 * convention before either side may claim an evidence fact. Keeping that contract
 * in one module prevents the scenario driver from drifting from its oracle.
 *
 * @module scripts/lib/m8-b3-task-crash-protocol
 */

import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Lead session identity owned by every case of this harness. */
export const LEAD_SESSION_ID = 'lead-m8-b3-task-crash'

/** Marker phase published immediately before a production transaction body runs. */
export const CRASH_PHASE_BEFORE_COMMIT = 'before-transaction-body'

/** Marker phase published after the production transaction has committed. */
export const CRASH_PHASE_AFTER_COMMIT = 'after-transaction-commit'

/** The transaction body returned but SQLite has not yet committed. */
export const CRASH_PHASE_BEFORE_SQLITE_COMMIT = 'after-transaction-body-before-commit'

/** Marker phase published by a separate recovery process after its pass. */
export const RECOVERY_PHASE_COMPLETE = 'recovery-complete'

/** Usage line printed when a crash child is started with incomplete arguments. */
export const CRASH_CHILD_USAGE = '[m8-b3-task-child] usage: <crash|recover> <caseId> <databasePath> <markerPath>'

/**
 * The persistence crash lanes implemented by this harness.
 *
 * The case ids and boundaries are the published evidence contract; the R3/R4
 * reports and every retained evidence run name these exact values.
 */
export const CRASH_CASES = Object.freeze([
  { id: 'stop-before-commit', boundary: 'before Stop commit' },
  { id: 'stop-after-commit', boundary: 'after Stop commit' },
  { id: 'admission-before-commit', boundary: 'before post-Stop input admission commit' },
  { id: 'admission-after-commit', boundary: 'after post-Stop input admission commit' },
  { id: 'request-started-before-commit', boundary: 'before request-started commit' },
  { id: 'request-started-after-commit', boundary: 'after request-started commit' },
  { id: 'continue-a-after-commit', boundary: 'after Continue A selection commit' },
  { id: 'new-b-after-commit', boundary: 'after New B selection commit' },
  { id: 'continue-a-before-sqlite-commit', boundary: 'FR-K01: after Continue A writes, before SQLite commit', phase: CRASH_PHASE_BEFORE_SQLITE_COMMIT },
  { id: 'new-b-before-sqlite-commit', boundary: 'FR-K02: after New B writes, before SQLite commit', phase: CRASH_PHASE_BEFORE_SQLITE_COMMIT },
  { id: 'queue-admission-before-sqlite-commit', boundary: 'FR-K03: after queue-wide authorization writes, before SQLite commit', phase: CRASH_PHASE_BEFORE_SQLITE_COMMIT },
])

/** Expected marker phase for old and FR cases without changing retained evidence. */
export function expectedCrashPhase(spec) {
  return spec.phase ?? (spec.id.endsWith('before-commit') ? CRASH_PHASE_BEFORE_COMMIT : CRASH_PHASE_AFTER_COMMIT)
}

/** Native message identity of one case; the same value must survive the crash. */
export function messageIdFor(caseId) {
  return 'native-user-message-m8-b3-' + caseId
}

/** Objective of the original UserTask A fixture of one case. */
export function taskAFor(caseId) {
  return 'task-a-' + caseId
}

/** Objective of the New B replacement UserTask of one case. */
export function taskBFor(caseId) {
  return 'task-b-' + caseId
}

/**
 * Build the payload a crash child publishes at a persistence boundary.
 *
 * @param input - marker identity plus the observed facts at the boundary.
 * @param input.mode - crash or recover.
 * @param input.caseId - case id from CRASH_CASES.
 * @param input.phase - boundary phase the child reached.
 * @param input.pid - the child's own pid.
 * @param input.ppid - the child's parent pid.
 * @param input.at - ISO timestamp of the publication.
 * @param input.messageId - native message identity of the case.
 * @param input.facts - scenario facts observed at the boundary.
 * @returns the marker payload to write at the marker path.
 */
export function crashMarkerPayload(input) {
  if ((input.mode !== 'crash' && input.mode !== 'recover') || (typeof input.caseId !== 'string' || input.caseId.length === 0)) {
    throw new TypeError('invalid crash marker identity')
  }
  return {
    mode: input.mode,
    caseId: input.caseId,
    phase: input.phase,
    pid: input.pid,
    ppid: input.ppid,
    at: input.at,
    messageId: input.messageId,
    ...input.facts,
  }
}

/**
 * Validate a crash marker read from a child's marker file.
 *
 * The parent proves the killed PID matches the marker and that the marker names
 * the case it asked for; a marker that fails here is not evidence.
 *
 * @param marker - parsed marker payload.
 * @returns the same marker when every identity field is valid.
 * @throws TypeError when a required identity field is missing or malformed.
 */
export function assertCrashMarker(marker) {
  if (marker === null || typeof marker !== 'object') throw new TypeError('crash marker must be an object')
  const { mode, caseId, phase, pid, ppid, at, messageId } = marker
  if ((mode !== 'crash' && mode !== 'recover') || (typeof caseId !== 'string' || caseId.length === 0)) {
    throw new TypeError('invalid crash marker identity')
  }
  if (typeof phase !== 'string' || phase.length === 0) throw new TypeError('invalid crash marker phase')
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || ppid < 0) throw new TypeError('invalid crash marker process identity')
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) throw new TypeError('invalid crash marker timestamp')
  if (typeof messageId !== 'string' || messageId.length === 0) throw new TypeError('invalid crash marker message identity')
  return marker
}

/**
 * Validate the marker written by a separate recovery process.
 *
 * A recovery marker carries the observed durable snapshots and replay facts the
 * oracle judges; a malformed one must be refused instead of partly consumed.
 *
 * @param marker - parsed recovery marker payload.
 * @returns the same marker when every required field is present.
 * @throws TypeError when a required field is missing or malformed.
 */
export function assertRecoveryMarker(marker) {
  if (marker === null || typeof marker !== 'object') throw new TypeError('recovery marker must be an object')
  if (marker.mode !== 'recover') throw new TypeError('invalid recovery marker mode')
  if (typeof marker.caseId !== 'string' || marker.caseId.length === 0) throw new TypeError('invalid recovery marker case identity')
  if (marker.phase !== RECOVERY_PHASE_COMPLETE) throw new TypeError('invalid recovery marker phase')
  if (!Number.isInteger(marker.pid) || marker.pid <= 0 || !Number.isInteger(marker.ppid) || marker.ppid < 0) throw new TypeError('invalid recovery marker process identity')
  if (typeof marker.messageId !== 'string' || marker.messageId.length === 0) throw new TypeError('invalid recovery marker message identity')
  for (const field of ['nativeRequests', 'providerRequests']) {
    if (!Number.isInteger(marker[field]) || marker[field] < 0) throw new TypeError('invalid recovery marker ' + field)
  }
  for (const field of ['before', 'report', 'after', 'afterReplay', 'replay']) {
    if (marker[field] === null || typeof marker[field] !== 'object') throw new TypeError('invalid recovery marker ' + field)
  }
  return marker
}

/**
 * Select the cases a run executes from the harness command line.
 *
 * @param cases - complete case table, normally CRASH_CASES.
 * @param argv - process argv; only `--only <comma-separated ids>` is honoured.
 * @returns the selected cases in table order.
 * @throws Error when the selector is malformed or matches no known case.
 */
export function selectCases(cases, argv) {
  const onlyArg = argv.indexOf('--only')
  if (onlyArg === -1) return cases
  const requested = argv[onlyArg + 1]
  if (requested === undefined) throw new Error('--only requires a comma-separated case list')
  const ids = requested.split(',').map(id => id.trim()).filter(Boolean)
  if (ids.length === 0) throw new Error('--only requires a non-empty case list')
  const selected = cases.filter(entry => ids.includes(entry.id))
  if (selected.length === 0) throw new Error('--only did not select a known case')
  return selected
}

/**
 * Parse the positional arguments of the crash child process.
 *
 * @param argv - process argv of the child process.
 * @returns the parsed identity, or `{ usage: true }` when the invocation is invalid.
 */
export function parseCrashChildArgv(argv) {
  const [, , mode, caseId, databasePath, markerPath] = argv
  if ((mode !== 'crash' && mode !== 'recover') || caseId === undefined || databasePath === undefined || markerPath === undefined) {
    return { usage: true }
  }
  return { usage: false, mode, caseId, databasePath, markerPath }
}

/**
 * Decide whether a module was started as the process entry point.
 *
 * Importing a driver module must never execute its evidence run; both drivers
 * rely on this check and Vitest imports them to inspect the extracted library.
 *
 * @param moduleUrl - the module's own `import.meta.url`.
 * @param argv - process argv whose second entry is the executed script path.
 * @returns true when this module is the executed script.
 */
export function isMainModule(moduleUrl, argv) {
  return argv[1] !== undefined && moduleUrl === pathToFileURL(argv[1]).href
}

/**
 * Read one JSON document from disk.
 * @param path - absolute file path.
 * @returns the parsed document.
 */
export function readJsonFile(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * Write one JSON document with the harness file formatting.
 * @param path - absolute file path.
 * @param value - JSON-serialisable value.
 */
export function writeJsonFile(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

/**
 * Publish a marker through a temporary file and an atomic rename.
 *
 * A crashed process must never leave a half-written marker that the parent
 * could mistake for a boundary proof.
 *
 * @param path - final marker path.
 * @param value - JSON-serialisable marker payload.
 */
export function writeJsonAtomically(path, value) {
  const temporary = path + '.tmp-' + String(process.pid)
  writeJsonFile(temporary, value)
  renameSync(temporary, path)
}
