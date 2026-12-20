/**
 * Parent orchestration of the M8-B3 task-persistence SIGKILL matrix.
 *
 * One case starts a fresh crash child, waits for its in-transaction or
 * post-commit marker, proves the exact child PID is alive, sends SIGKILL from
 * this process, then starts a separate recovery process on the same SQLite file
 * and judges the recovered facts with the oracle. The module is a library with
 * injected environments so Vitest can run the real matrix in-process, while the
 * tracked driver stays a one-line process entry.
 *
 * @module scripts/lib/m8-b3-task-crash-matrix
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CRASH_CASES,
  assertRecoveryMarker,
  expectedCrashPhase,
  isMainModule,
  readJsonFile,
  selectCases,
} from './m8-b3-task-crash-protocol.mjs'
import {
  killAndVerify,
  runProcessToCompletion,
  spawnTrackedProcess,
  waitForExit,
  waitForMarker,
} from './m8-b3-task-crash-process.mjs'
import {
  copySqliteEvidence,
  createRunRoot,
  evidenceRelativePath,
  preservePostRecoveryDatabase,
  readDurableRows,
  writeRunReport,
  buildRunReport,
  buildCleanupReport,
} from './m8-b3-task-crash-evidence.mjs'
import {
  assertAdmissionAndRequest,
  assertCommon,
  assertSelection,
  assertSqliteRollback,
  assertStopCase,
  createCheckRecorder,
  verdictFor,
} from './m8-b3-task-crash-oracle.mjs'

/**
 * Resolve the default environment of the recovery driver.
 *
 * Every default is derived from the driver module URL, so the tracked entry
 * point stays one line and the evidence tree is still the repository's tree.
 *
 * @param options - environment inputs.
 * @param options.moduleUrl - the recovery driver's own `import.meta.url`.
 * @param options.env - process environment, defaults to process.env.
 * @returns repository root, child driver, evidence root and keep flag.
 */
export function buildRecoveryEnvironment({ moduleUrl, env = process.env }) {
  const repoRoot = resolve(fileURLToPath(new URL('../..', moduleUrl)))
  return {
    repoRoot,
    childDriverPath: join(repoRoot, 'scripts', 'e2e', 'm8-b3-task-crash-child.mjs'),
    evidenceRoot: join(repoRoot, 'evidence', 'm8-b3', 'task-crash-recovery'),
    keep: env.DSH_FUSION_E2E_KEEP === '1',
    // A crash child on Windows pays one privileged-free process probe and one
    // ACL pass per database open inside PowerShell startups (~2 s each), so the
    // POSIX marker/exit budgets are scaled for the same amount of real work.
    markerTimeoutMs: process.platform === 'win32' ? 60_000 : 15_000,
    exitTimeoutMs: process.platform === 'win32' ? 15_000 : 5_000,
  }
}

/**
 * Run one crash lane end to end and write its per-case evidence.
 *
 * @param options - case inputs.
 * @param options.spec - published case definition.
 * @param options.environment - resolved environment with runRoot and work.
 * @param options.record - check recorder of the run.
 * @returns the per-case evidence entry.
 */
export async function runCase({ spec, environment, record }) {
  const id = spec.id
  const dir = join(environment.runRoot, id)
  mkdirSync(dir, { recursive: true })
  const databasePath = join(environment.work, id + '.sqlite')
  const childMarkerPath = join(dir, 'child-marker.json')
  const crashMarkerPath = join(dir, 'crash-marker.json')
  const recoveryMarkerPath = join(dir, 'recovery-marker.json')
  const entry = { id, boundary: spec.boundary, evidenceDir: evidenceRelativePath(environment.repoRoot, dir), verdict: 'FAIL', kill: null }
  rmSync(childMarkerPath, { force: true })
  rmSync(crashMarkerPath, { force: true })
  rmSync(recoveryMarkerPath, { force: true })

  const child = spawnTrackedProcess({
    args: [environment.childDriverPath, 'crash', id, databasePath, childMarkerPath],
    cwd: environment.repoRoot,
  })
  entry.childPid = child.pid
  try {
    const marker = await waitForMarker({
      markerPath: childMarkerPath,
      tracked: child,
      timeoutMs: environment.markerTimeoutMs,
    })
    const kill = await killAndVerify({ tracked: child, marker, exitTimeoutMs: environment.exitTimeoutMs })
    entry.kill = kill
    writeFileSync(crashMarkerPath, JSON.stringify(marker, null, 2) + '\n')
    writeFileSync(join(dir, 'child.log'), child.output)
    writeFileSync(join(dir, 'kill.json'), JSON.stringify(kill, null, 2) + '\n')

    record.check(id + '.real-parent-sigkill', kill.real, kill)
    if (!kill.real) {
      entry.reason = 'no real parent SIGKILL; child output: ' + child.output.slice(-1_000)
      writeFileSync(join(dir, 'result.json'), JSON.stringify(entry, null, 2) + '\n')
      return entry
    }

    record.check(id + '.expected-boundary', marker.phase === expectedCrashPhase(spec), marker.phase)
    const expectedId = marker.uncommitted ?? marker.after ?? marker.before
    record.check(id + '.task-a-present-at-boundary', expectedId.userTasks.some(task => task.objective === 'task-a-' + id))
    if (id.startsWith('admission-')) {
      record.check(id + '.stopped-at-boundary', expectedId.collaboration.stopRequested === true)
    }

    entry.sqliteBeforeRecovery = copySqliteEvidence({
      directory: join(dir, 'sqlite-post-kill'),
      databasePath,
      label: 'post-kill',
      record,
    })
    const recovery = await (environment.runRecovery ?? runProcessToCompletion)({
      args: [environment.childDriverPath, 'recover', id, databasePath, recoveryMarkerPath],
      cwd: environment.repoRoot,
      logPath: join(dir, 'recovery.log'),
    })
    entry.recoveryProcess = { pid: recovery.pid, code: recovery.code, signal: recovery.signal }
    record.check(id + '.recovery-process-clean', recovery.code === 0 && recovery.signal === null, recovery.output.slice(-500))
    const recovered = existsSync(recoveryMarkerPath) ? readJsonFile(recoveryMarkerPath) : null
    writeFileSync(join(dir, 'recovery-marker.json'), JSON.stringify(recovered, null, 2) + '\n')
    entry.recoveryMarker = recoveryMarkerPath
    if (recovered === null) {
      entry.reason = 'recovery marker missing'
      writeFileSync(join(dir, 'result.json'), JSON.stringify(entry, null, 2) + '\n')
      return entry
    }
    assertRecoveryMarker(recovered)

    const rows = readDurableRows(databasePath, record)
    writeFileSync(join(dir, 'sqlite-post-recovery.json'), JSON.stringify(rows, null, 2) + '\n')
    entry.recoveredDatabaseCopy = preservePostRecoveryDatabase({ directory: join(dir, 'sqlite-post-recovery'), databasePath })
    assertCommon({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows })

    if (id.endsWith('-before-sqlite-commit')) {
      assertSqliteRollback({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows })
    } else if (id.startsWith('stop-')) {
      assertStopCase({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows })
    } else if (id.startsWith('admission-') || id.startsWith('request-started-')) {
      assertAdmissionAndRequest({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows })
    } else {
      assertSelection({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows })
    }

    const residual = child.exitInfo
    const lockPath = databasePath + '.lock'
    const takeoverPath = lockPath + '.takeover'
    record.check(id + '.child-dead-before-cleanup', residual !== null, residual)
    record.check(id + '.lock-released-after-recovery', existsSync(lockPath) === false, { path: lockPath, exists: existsSync(lockPath) })
    record.check(id + '.takeover-marker-cleaned', existsSync(takeoverPath) === false, { path: takeoverPath, exists: existsSync(takeoverPath) })
    entry.verdict = verdictFor(record, id)
    writeFileSync(join(dir, 'result.json'), JSON.stringify(entry, null, 2) + '\n')
    return entry
  } finally {
    if (child.exitInfo === null) {
      process.kill(child.pid, 'SIGKILL')
      await waitForExit({ tracked: child, timeoutMs: 5_000 })
    }
    writeFileSync(join(dir, 'child.log'), child.output)
  }
}

/**
 * Execute the selected crash matrix, write run.json and remove the work tree.
 *
 * @param options - matrix inputs.
 * @param options.argv - process argv carrying the optional `--only` selector.
 * @param options.environment - resolved environment of the driver.
 * @returns the run report and the check recorder.
 */
export async function runMatrix({ argv = process.argv, environment }) {
  const say = environment.stdout ?? console.log
  const record = createCheckRecorder({ stdout: say })
  const selected = selectCases(CRASH_CASES, argv)
  const { runRoot, work } = createRunRoot({ evidenceRoot: environment.evidenceRoot })
  const caseEnvironment = { ...environment, runRoot, work }
  const entries = []
  for (const spec of selected) {
    let entry
    try {
      entry = await runCase({ spec, environment: caseEnvironment, record })
    } catch (error) {
      record.check(spec.id + '.harness-completed', false, String(error))
      entry = {
        id: spec.id,
        boundary: spec.boundary,
        evidenceDir: evidenceRelativePath(environment.repoRoot, join(runRoot, spec.id)),
        verdict: 'FAIL',
        kill: null,
        reason: 'harness error: ' + String(error),
      }
    }
    entries.push(entry)
    say('[' + spec.id + '] ' + entry.verdict)
  }
  const cleanup = buildCleanupReport({ work, kept: environment.keep === true, entries })
  const report = buildRunReport({
    runRoot,
    repoRoot: environment.repoRoot,
    childDriverPath: environment.childDriverPath,
    selected,
    entries,
    cleanup,
    failures: record.failures,
  })
  writeRunReport({ runRoot, report })
  say('[M8-B3-TASK-CRASH] ' + (report.passed ? 'PASS' : 'FAIL') + ' — ' + entries.length + ' real SIGKILL cases; evidence: ' + evidenceRelativePath(environment.repoRoot, runRoot))
  if (environment.keep !== true) rmSync(work, { recursive: true, force: true })
  return { report, record }
}

/**
 * Execute the recovery driver process entry point.
 *
 * Importing the driver must only load the library; the matrix runs only when
 * this module is the executed script. Tests inject the environment to run the
 * real matrix in-process without writing into the retained evidence tree.
 *
 * @param moduleUrl - the recovery driver's own `import.meta.url`.
 * @param argv - process argv carrying the optional `--only` selector.
 * @param environment - environment overrides used by tests.
 * @returns null when imported, otherwise the report, recorder and exit code.
 */
export async function runCrashRecoveryCli(moduleUrl, argv = process.argv, environment = {}) {
  if (!isMainModule(moduleUrl, argv)) return null
  const resolved = { ...buildRecoveryEnvironment({ moduleUrl }), ...environment }
  const result = await runMatrix({ argv, environment: resolved })
  const exitCode = result.report.passed ? 0 : 1
  process.exitCode = exitCode
  return { ...result, exitCode }
}
