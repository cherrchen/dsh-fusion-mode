import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CRASH_CASES,
  expectedCrashPhase,
  RECOVERY_PHASE_COMPLETE,
  assertCrashMarker,
  assertRecoveryMarker,
  messageIdFor,
  readJsonFile,
} from '../../scripts/lib/m8-b3-task-crash-protocol.mjs'
import {
  createScenarioActions,
  createScenarioIdentities,
  openScenario,
  planCrashCase,
  runCrashChildCli,
  runCrashScenario,
  runRecoveryScenario,
  waitForParentKill,
} from '../../scripts/lib/m8-b3-task-crash-scenario.mjs'
import {
  buildRecoveryEnvironment,
  runCase,
  runCrashRecoveryCli,
  runMatrix,
} from '../../scripts/lib/m8-b3-task-crash-matrix.mjs'
import { exitProvesRequestedTerminate } from '../../scripts/lib/m8-b3-task-crash-process.mjs'
import { createRunRoot, readDurableRows } from '../../scripts/lib/m8-b3-task-crash-evidence.mjs'
import {
  assertAdmissionAndRequest,
  assertCommon,
  assertSelection,
  assertSqliteRollback,
  assertStopCase,
  createCheckRecorder,
} from '../../scripts/lib/m8-b3-task-crash-oracle.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const CHILD_DRIVER = join(REPO, 'scripts', 'e2e', 'm8-b3-task-crash-child.mjs')
const RECOVERY_DRIVER = join(REPO, 'scripts', 'e2e', 'm8-b3-task-crash-recovery.mjs')
const FIXTURES = fileURLToPath(new URL('../fixtures/m8-b3-crash-harness/', import.meta.url))
const temporary: string[] = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

function fixture(name: string): string {
  return join(FIXTURES, name)
}

type CrashMatrixCliResult = {
  exitCode?: number
  record?: { failures?: unknown[] }
  report?: {
    startedAt?: string
    entries?: unknown[]
    cleanup?: unknown
    passed?: boolean
    realParentSigkill?: boolean
  }
}

function preserveFailedMatrixEvidence({ result, evidenceRoot, destinationRoot = process.env.DSH_FUSION_CRASH_MATRIX_FAILURE_EVIDENCE ?? join(REPO, 'evidence', 'm8-b3', 'task-crash-recovery', 'vitest-failures'), copy = cpSync }: {
  result: CrashMatrixCliResult | null | undefined
  evidenceRoot: string
  destinationRoot?: string
  copy?: typeof cpSync
}) {
  if (result?.exitCode === 0) return null
  mkdirSync(destinationRoot, { recursive: true })
  const destination = join(destinationRoot, 'failure-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + String(process.pid) + '-' + randomUUID())
  let copyError: string | null = null
  try {
    copy(evidenceRoot, destination, { recursive: true })
  } catch (error) {
    copyError = String(error)
  }
  return {
    destination,
    copyError,
    exitCode: result?.exitCode ?? null,
    runRoot: result?.report?.startedAt ?? null,
    passed: result?.report?.passed ?? null,
    realParentSigkill: result?.report?.realParentSigkill ?? null,
    failures: result?.record?.failures ?? [],
    entries: result?.report?.entries ?? [],
    cleanup: result?.report?.cleanup ?? null,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** Simulate one crash lane in-process up to its parking boundary, then recover. */
function simulateLane(caseId: string) {
  const directory = scratch('m8-b3-simulate-' + caseId + '-')
  const databasePath = join(directory, 'state.sqlite')
  const crashMarkerPath = join(directory, 'child-marker.json')
  const recoveryMarkerPath = join(directory, 'recovery-marker.json')
  let crashError: Error | null = null
  try {
    runCrashScenario({
      caseId,
      databasePath,
      markerPath: crashMarkerPath,
      park: () => { throw new Error('parked at the boundary') },
    })
  } catch (error) {
    crashError = error as Error
  }
  const crashMarker = assertCrashMarker(readJsonFile(crashMarkerPath))
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  let recoveryMarker
  try {
    recoveryMarker = runRecoveryScenario({ caseId, databasePath, markerPath: recoveryMarkerPath })
  } finally {
    log.mockRestore()
  }
  return { directory, databasePath, crashError, crashMarker, recoveryMarker, records: readDurableRows(databasePath) }
}

describe('crash and recovery scenario lanes', () => {
  it('executes all published lanes through a real boundary and a separate recovery pass', () => {
    for (const spec of CRASH_CASES) {
      const simulated = simulateLane(spec.id)
      expect(simulated.crashError).not.toBeNull()
      const marker = simulated.crashMarker
      expect(marker.mode).toBe('crash')
      expect(marker.caseId).toBe(spec.id)
      expect(marker.phase).toBe(expectedCrashPhase(spec))
      expect(marker.messageId).toBe(messageIdFor(spec.id))
      expect(marker.pid).toBe(process.pid)
      expect(marker.ppid).toBe(process.ppid)
      const boundarySnapshot = marker.uncommitted ?? marker.after ?? marker.before
      expect(boundarySnapshot.userTasks.some(task => task.objective === 'task-a-' + spec.id)).toBe(true)
      if (spec.id.startsWith('admission-')) {
        expect(boundarySnapshot.collaboration.stopRequested).toBe(true)
      }

      const recovered = simulated.recoveryMarker
      expect(assertRecoveryMarker(recovered)).toBe(recovered)
      expect(recovered.mode).toBe('recover')
      expect(recovered.caseId).toBe(spec.id)
      expect(recovered.phase).toBe(RECOVERY_PHASE_COMPLETE)
      expect(recovered.messageId).toBe(messageIdFor(spec.id))
      expect(recovered.nativeRequests).toBe(0)
      expect(recovered.providerRequests).toBe(0)
      expect(recovered.report.scanned).toBe(1)
      expect(recovered.before.collaboration.leadSessionId).toBe(marker.before.collaboration.leadSessionId)

      const record = createCheckRecorder({ stdout: () => {} })
      const entry = {
        id: spec.id,
        kill: {
          childPid: process.pid + 1,
          senderPid: process.pid,
          requestedSignal: 'SIGKILL',
          requestedAt: new Date().toISOString(),
          markerPid: process.pid,
          pidMatchesMarker: true,
          aliveBeforeKill: true,
          phase: marker.phase,
          real: true,
          exit: { code: null, signal: 'SIGKILL', at: new Date().toISOString() },
        },
      }
      if (spec.id.endsWith('-before-sqlite-commit')) {
        assertSqliteRollback({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows: simulated.records })
      } else if (spec.id.startsWith('stop-')) {
        assertStopCase({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows: simulated.records })
      } else if (spec.id.startsWith('admission-') || spec.id.startsWith('request-started-')) {
        assertAdmissionAndRequest({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows: simulated.records })
      } else {
        assertSelection({ record, entry, crashMarker: marker, recoveryMarker: recovered, rows: simulated.records })
      }
      expect(record.failures).toEqual([])

      if (spec.id === 'admission-after-commit') {
        expect(recovered.replay.duplicateAdmissionTaskId).toBe(marker.before.collaboration.activeUserTaskId)
      }
      if (spec.id === 'request-started-after-commit') {
        expect(recovered.replay.additionalRequestAllowed).toBe(false)
        expect(recovered.replay.selectionError).toEqual(expect.any(String))
      }
      if (spec.id === 'continue-a-after-commit' || spec.id === 'new-b-after-commit') {
        expect(recovered.replay.selection.choice).toBe(spec.id === 'continue-a-after-commit' ? 'continue-existing' : 'start-new')
        expect(recovered.replay.conflictingPayloadError).toEqual(expect.stringContaining('different payload'))
      }
    }
    // Windows: each lane pays the unprivileged probe/ACL spawn cost twice.
  }, process.platform === 'win32' ? 480_000 : undefined)

  it('keeps the in-process simulation honest about its missing cross-process PID proof', () => {
    const simulated = simulateLane('stop-before-commit')
    const record = createCheckRecorder({ stdout: () => {} })
    assertCommon({
      record,
      entry: {
        id: 'stop-before-commit',
        kill: { real: true, senderPid: process.pid, requestedSignal: 'SIGKILL', childPid: process.pid + 1 },
      },
      crashMarker: simulated.crashMarker,
      recoveryMarker: simulated.recoveryMarker,
      rows: simulated.records,
    })
    expect(record.failures.map(failure => failure.id)).toEqual(['stop-before-commit.different-recovery-pid'])
  })

  it('refuses a case id outside the published lanes and never invents a boundary', () => {
    const directory = scratch('m8-b3-unknown-')
    expect(() => runCrashScenario({
      caseId: 'crash-during-model-request',
      databasePath: join(directory, 'state.sqlite'),
      markerPath: join(directory, 'marker.json'),
      park: () => { throw new Error('parked at the boundary') },
    })).toThrow('unknown crash case: crash-during-model-request')
    expect(existsSync(join(directory, 'marker.json'))).toBe(false)
  })

  it('fails loudly when no parent kills the parked child', () => {
    expect(() => waitForParentKill(1)).toThrow('the parent did not kill the parked child')
  })

  it('derives the actor identity from the real coordinator instead of assuming it', () => {
    const directory = scratch('m8-b3-actor-')
    const scenario = openScenario({ databasePath: join(directory, 'state.sqlite'), caseId: 'stop-before-commit' })
    try {
      const unbound = createScenarioActions({ coordinator: { authorityOf: () => null }, caseId: 'stop-before-commit' })
      expect(() => unbound.actor()).toThrow('the Lead has no execution authority')
      const actions = createScenarioActions({ coordinator: scenario.coordinator, caseId: 'stop-before-commit' })
      scenario.coordinator.ensureLeadDomain('lead-m8-b3-task-crash')
      const actor = actions.actor()
      expect(actor).toMatchObject({ leadSessionId: 'lead-m8-b3-task-crash', sessionId: 'lead-m8-b3-task-crash', role: 'lead' })
      expect(Number.isInteger(actor.epoch)).toBe(true)
      const request = actions.selectionRequest('start-new')
      expect(request.input).toEqual({ choice: 'start-new', objective: 'task-b-stop-before-commit' })
      expect(request.actor).toEqual(actor)
      const continued = actions.selectionRequest('continue-existing')
      expect(continued.input).toEqual({ choice: 'continue-existing' })
      expect(continued.operationKey).toBe(request.operationKey)
      expect(continued.payloadHash).not.toBe(request.payloadHash)
    } finally {
      scenario.database.close()
    }
  })

  it('derives deterministic fixture identities without creating a Session', () => {
    const identities = createScenarioIdentities('stop-before-commit')
    expect(identities.generateId('user')).toBe('user_m8_b3_stop-before-commit_1')
    expect(identities.generateId('user')).toBe('user_m8_b3_stop-before-commit_2')
    expect(identities.nextSessionId()).toBe('fusion-sidekick-m8-b3-stop-before-commit-3')
  })

  it('refuses to continue when the stopped-domain fixture did not persist', () => {
    const base = { ensureLeadDomain: () => {}, noteUserInput: () => {}, markConverged: () => {} }
    const failedStop = createScenarioActions({
      coordinator: { ...base, stop: () => ({ persisted: false, failure: 'forced storage fault' }), snapshot: () => ({}) },
      caseId: 'admission-after-commit',
    })
    expect(() => failedStop.seedStoppedTask()).toThrow('fixture Stop failed: forced storage fault')
    const unsettled = createScenarioActions({
      coordinator: { ...base, stop: () => ({ persisted: true }), snapshot: () => ({ collaboration: { convergence: 'uncertain' } }) },
      caseId: 'admission-after-commit',
    })
    expect(() => unsettled.seedStoppedTask()).toThrow('fixture Stop did not converge')
  })

  it('invokes the Stop lane operation once its production transaction persisted', () => {
    const calls: Array<Record<string, unknown>> = []
    const coordinator = {
      ensureLeadDomain: () => {},
      leadTurnStarted: () => {},
      noteUserInput: () => {},
      stop: (_lead: string, _reason: string, options: Record<string, unknown>) => {
        calls.push(options)
        return { persisted: true }
      },
    }
    const plan = planCrashCase({
      caseId: 'stop-before-commit',
      coordinator,
      actions: { snapshot: () => ({ collaboration: {} }) },
    })
    expect(plan.boundary).toBe('before')
    expect(() => plan.invoke()).not.toThrow()
    expect(calls).toEqual([{ commandId: 'command-stop-stop-before-commit', payloadHash: expect.any(String) }])
  })

  it('refuses a lane whose production request cannot start', () => {
    const actions = { seedStoppedTask: () => ({ collaboration: {} }), snapshot: () => ({}) }
    const coordinator = { noteUserInput: () => {}, beginTaskDecisionRequest: () => false }
    const requestPlan = planCrashCase({ caseId: 'request-started-after-commit', coordinator, actions })
    expect(() => requestPlan.invoke()).toThrow('the admitted request was refused')
    expect(() => planCrashCase({ caseId: 'continue-a-after-commit', coordinator, actions })).toThrow('the admitted request was refused')
  })
})

describe('tracked driver entry points', () => {
  it('imports both tracked drivers without starting a run', async () => {
    const exitCode = process.exitCode
    const child = await import('../../scripts/e2e/m8-b3-task-crash-child.mjs')
    const recovery = await import('../../scripts/e2e/m8-b3-task-crash-recovery.mjs')
    expect(child).toBeTypeOf('object')
    expect(recovery).toBeTypeOf('object')
    expect(process.exitCode).toBe(exitCode)
  })

  it('refuses an incomplete crash child invocation with the usage contract', async () => {
    const exitCode = process.exitCode
    const errors: string[] = []
    const error = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.join(' ')) })
    try {
      const code = await runCrashChildCli(pathToFileURL(CHILD_DRIVER).href, ['node', CHILD_DRIVER])
      expect(code).toBe(2)
      expect(process.exitCode).toBe(2)
      expect(errors).toEqual(['[m8-b3-task-child] usage: <crash|recover> <caseId> <databasePath> <markerPath>'])
    } finally {
      error.mockRestore()
      process.exitCode = exitCode
    }
  })

  it('reaches the crash entry boundary and reports a non-killed park as a failure', async () => {
    const directory = scratch('m8-b3-child-crash-')
    const databasePath = join(directory, 'state.sqlite')
    const markerPath = join(directory, 'marker.json')
    await expect(runCrashChildCli(
      pathToFileURL(CHILD_DRIVER).href,
      ['node', CHILD_DRIVER, 'crash', 'stop-before-commit', databasePath, markerPath],
      { park: () => { throw new Error('the parent did not kill the parked child') } },
    )).rejects.toThrow('the parent did not kill the parked child')
    expect(assertCrashMarker(readJsonFile(markerPath)).phase).toBe('before-transaction-body')
  })

  it('runs the recover child entry against the crashed database', async () => {
    const directory = scratch('m8-b3-child-recover-')
    const databasePath = join(directory, 'state.sqlite')
    const crashMarkerPath = join(directory, 'child-marker.json')
    const recoveryMarkerPath = join(directory, 'recovery-marker.json')
    expect(() => runCrashScenario({
      caseId: 'stop-after-commit',
      databasePath,
      markerPath: crashMarkerPath,
      park: () => { throw new Error('parked at the boundary') },
    })).toThrow('parked at the boundary')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const code = await runCrashChildCli(
        pathToFileURL(CHILD_DRIVER).href,
        ['node', CHILD_DRIVER, 'recover', 'stop-after-commit', databasePath, recoveryMarkerPath],
      )
      expect(code).toBe(0)
      expect(process.exitCode).toBeUndefined()
    } finally {
      log.mockRestore()
    }
    const marker = assertRecoveryMarker(readJsonFile(recoveryMarkerPath))
    expect(marker.after.collaboration.stopRequested).toBe(true)
  })
})

describe('matrix orchestration and failure classification', () => {
  it('resolves the default recovery environment from the driver module URL', () => {
    const environment = buildRecoveryEnvironment({ moduleUrl: pathToFileURL(RECOVERY_DRIVER).href, env: {} })
    expect(environment.repoRoot).toBe(REPO)
    expect(environment.childDriverPath).toBe(CHILD_DRIVER)
    expect(environment.evidenceRoot).toBe(join(REPO, 'evidence', 'm8-b3', 'task-crash-recovery'))
    expect(environment.keep).toBe(false)
    expect(environment.markerTimeoutMs).toBe(process.platform === 'win32' ? 60_000 : 15_000)
    expect(environment.exitTimeoutMs).toBe(process.platform === 'win32' ? 15_000 : 5_000)
    expect(buildRecoveryEnvironment({ moduleUrl: pathToFileURL(RECOVERY_DRIVER).href, env: { DSH_FUSION_E2E_KEEP: '1' } }).keep).toBe(true)
    expect(buildRecoveryEnvironment({ moduleUrl: pathToFileURL(RECOVERY_DRIVER).href, env: { DSH_FUSION_E2E_KEEP: 'yes' } }).keep).toBe(false)
  })

  it('scales the child marker and exit budgets for the Windows probe cost', () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      const environment = buildRecoveryEnvironment({ moduleUrl: pathToFileURL(RECOVERY_DRIVER).href, env: {} })
      expect(environment.markerTimeoutMs).toBe(60_000)
      expect(environment.exitTimeoutMs).toBe(15_000)
    } finally {
      if (platform === undefined) delete (process as { platform?: string }).platform
      else Object.defineProperty(process, 'platform', platform)
    }
  })

  it('exits non-zero when the matrix reports a failed run', async () => {
    const evidenceRoot = scratch('m8-b3-cli-fail-')
    const exitCode = process.exitCode
    let result
    try {
      result = await runCrashRecoveryCli(pathToFileURL(RECOVERY_DRIVER).href, ['node', RECOVERY_DRIVER, '--only', 'stop-before-commit'], {
        evidenceRoot,
        keep: false,
        childDriverPath: fixture('invalid-marker-child.mjs'),
        markerTimeoutMs: 2_000,
        exitTimeoutMs: 2_000,
        stdout: () => {},
      })
    } finally {
      process.exitCode = exitCode
    }
    expect(result?.exitCode).toBe(1)
    expect(result?.report.passed).toBe(false)
    expect(result?.record.failures.map(failure => failure.id)).toEqual(['stop-before-commit.harness-completed'])
  })

  it('preserves a failed matrix run outside the disposable scratch root with its diagnostics', () => {
    const evidenceRoot = scratch('m8-b3-preserve-source-')
    const destinationRoot = scratch('m8-b3-preserve-target-')
    writeFileSync(join(evidenceRoot, 'run.json'), JSON.stringify({ passed: false }) + '\n')
    const result = {
      exitCode: 1,
      record: { failures: [{ id: 'case.check', detail: { observed: false } }] },
      report: {
        startedAt: join(evidenceRoot, 'run-root'),
        entries: [{ id: 'case', verdict: 'FAIL' }],
        cleanup: { residualLocks: ['case.sqlite.lock'] },
        passed: false,
        realParentSigkill: true,
      },
    }
    const preserved = preserveFailedMatrixEvidence({ result, evidenceRoot, destinationRoot })
    expect(preserved).toMatchObject({
      copyError: null,
      exitCode: 1,
      runRoot: join(evidenceRoot, 'run-root'),
      passed: false,
      realParentSigkill: true,
      failures: [{ id: 'case.check', detail: { observed: false } }],
      entries: [{ id: 'case', verdict: 'FAIL' }],
      cleanup: { residualLocks: ['case.sqlite.lock'] },
    })
    expect(preserved?.destination.startsWith(destinationRoot)).toBe(true)
    expect(readJsonFile(join(preserved?.destination ?? '', 'run.json'))).toEqual({ passed: false })
    expect(existsSync(join(evidenceRoot, 'run.json'))).toBe(true)
  })

  it('uses the configured lane evidence directory for a preserved matrix failure', () => {
    const evidenceRoot = scratch('m8-b3-preserve-env-source-')
    const destinationRoot = scratch('m8-b3-preserve-env-target-')
    writeFileSync(join(evidenceRoot, 'run.json'), JSON.stringify({ passed: false }) + '\n')
    const previous = process.env.DSH_FUSION_CRASH_MATRIX_FAILURE_EVIDENCE
    process.env.DSH_FUSION_CRASH_MATRIX_FAILURE_EVIDENCE = destinationRoot
    try {
      const preserved = preserveFailedMatrixEvidence({ result: { exitCode: 1 }, evidenceRoot })
      expect(preserved?.destination.startsWith(destinationRoot)).toBe(true)
      expect(readJsonFile(join(preserved?.destination ?? '', 'run.json'))).toEqual({ passed: false })
    } finally {
      if (previous === undefined) delete process.env.DSH_FUSION_CRASH_MATRIX_FAILURE_EVIDENCE
      else process.env.DSH_FUSION_CRASH_MATRIX_FAILURE_EVIDENCE = previous
    }
  })

  it('does not copy a successful matrix run and reports a preservation error without hiding it', () => {
    const destinationRoot = scratch('m8-b3-preserve-empty-')
    expect(preserveFailedMatrixEvidence({
      result: { exitCode: 0 },
      evidenceRoot: join(destinationRoot, 'missing-source'),
      destinationRoot,
      copy: () => { throw new Error('copy must not run for a passing matrix') },
    })).toBeNull()
    const preserved = preserveFailedMatrixEvidence({
      result: { exitCode: 1, record: { failures: [] }, report: { entries: [], cleanup: null, passed: false } },
      evidenceRoot: join(destinationRoot, 'missing-source'),
      destinationRoot,
      copy: () => { throw new Error('copy denied') },
    })
    expect(preserved?.copyError).toContain('copy denied')
    expect(preserved?.exitCode).toBe(1)
    expect(existsSync(preserved?.destination ?? '')).toBe(false)
  })

  it('runs the complete real SIGKILL matrix with independently killed child processes', async () => {
    const evidenceRoot = scratch('m8-b3-matrix-')
    const lines: unknown[][] = []
    const log = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { lines.push(args) })
    const exitCode = process.exitCode
    let result
    try {
      result = await runCrashRecoveryCli(pathToFileURL(RECOVERY_DRIVER).href, ['node', RECOVERY_DRIVER], { evidenceRoot, keep: true })
    } finally {
      log.mockRestore()
      process.exitCode = exitCode
    }
    expect(result).not.toBeNull()
    expect(preserveFailedMatrixEvidence({ result, evidenceRoot })).toBeNull()
    expect(result?.exitCode).toBe(0)
    expect(result?.record.failures).toEqual([])
    const report = result?.report
    expect(report?.passed).toBe(true)
    expect(report?.realParentSigkill).toBe(true)
    expect(report?.productionBuild).toBe(join(REPO, 'packages', 'host', 'dist', 'index.js'))
    expect(report?.childHarness).toBe(CHILD_DRIVER)
    expect(report?.entries.map(entry => entry.id)).toEqual(CRASH_CASES.map(spec => spec.id))
    expect(report?.entries.every(entry => entry.verdict === 'PASS')).toBe(true)
    expect(report?.entries.every(entry => entry.kill.real === true && entry.kill.senderPid === process.pid)).toBe(true)
    expect(report?.entries.every(entry => exitProvesRequestedTerminate(entry.kill.exit))).toBe(true)
    expect(report?.entries.map(entry => entry.kill.phase)).toEqual(CRASH_CASES.map(expectedCrashPhase))
    expect(report?.entries.every(entry => entry.recoveryProcess.pid !== entry.kill.childPid)).toBe(true)
    expect(report?.entries.every(entry => entry.recoveredDatabaseCopy.length > 0 && entry.recoveredDatabaseCopy.every(path => existsSync(path)))).toBe(true)
    expect(report?.covered.map(entry => entry.status)).toEqual(CRASH_CASES.map(() => 'PASS'))
    expect(report?.uncovered).toHaveLength(4)
    const written = readJsonFile(join(report?.startedAt ?? '', 'run.json'))
    expect(written).toEqual(report)
    for (const spec of CRASH_CASES) {
      const directory = join(report?.startedAt ?? '', spec.id)
      for (const name of ['child-marker.json', 'crash-marker.json', 'kill.json', 'recovery-marker.json', 'result.json', 'child.log', 'recovery.log', 'sqlite-post-kill/post-kill.json', 'sqlite-post-recovery.json']) {
        expect(existsSync(join(directory, name))).toBe(true)
      }
      expect(existsSync(join(directory, 'sqlite-post-kill', 'state.sqlite'))).toBe(true)
      expect(existsSync(join(directory, 'sqlite-post-recovery', 'state.sqlite'))).toBe(true)
    }
    expect(lines.some(args => String(args[0]).startsWith('[M8-B3-TASK-CRASH] PASS'))).toBe(true)
    expect(existsSync(join(report?.startedAt ?? '', 'work'))).toBe(true)
    // Windows: every case spawns a real crash child and a real recovery child,
    // each paying its unprivileged probe and ACL startup cost.
  }, process.platform === 'win32' ? 600_000 : undefined)

  it('classifies a child that never reaches a boundary as a failure without a real SIGKILL', async () => {
    const evidenceRoot = scratch('m8-b3-no-boundary-')
    const { runRoot, work } = createRunRoot({ evidenceRoot })
    const record = createCheckRecorder({ stdout: () => {} })
    const environment = {
      repoRoot: REPO,
      childDriverPath: fixture('exit-without-marker.mjs'),
      runRoot,
      work,
      markerTimeoutMs: 5_000,
      exitTimeoutMs: 5_000,
    }
    const entry = await runCase({ spec: CRASH_CASES[0], environment, record })
    expect(entry.verdict).toBe('FAIL')
    expect(entry.kill.real).toBe(false)
    expect(entry.reason).toContain('no real parent SIGKILL')
    expect(record.failures.map(failure => failure.id)).toContain('stop-before-commit.real-parent-sigkill')
    expect(existsSync(join(runRoot, 'stop-before-commit', 'result.json'))).toBe(true)
  })

  it('classifies a missing recovery marker as a failure after a real SIGKILL', async () => {
    const evidenceRoot = scratch('m8-b3-no-recovery-')
    const { runRoot, work } = createRunRoot({ evidenceRoot })
    const record = createCheckRecorder({ stdout: () => {} })
    const environment = {
      repoRoot: REPO,
      childDriverPath: CHILD_DRIVER,
      runRoot,
      work,
      markerTimeoutMs: process.platform === 'win32' ? 60_000 : 15_000,
      exitTimeoutMs: process.platform === 'win32' ? 15_000 : 5_000,
      runRecovery: async ({ logPath }: { logPath: string }) => {
        writeFileSync(logPath, 'recovery fixture wrote no marker\n')
        return { pid: process.pid + 1, code: 0, signal: null, output: 'recovery fixture wrote no marker\n' }
      },
    }
    const entry = await runCase({ spec: CRASH_CASES[0], environment, record })
    expect(entry.kill.real, JSON.stringify(entry.kill)).toBe(true)
    expect(entry.verdict).toBe('FAIL')
    expect(entry.reason).toBe('recovery marker missing')
    expect(record.checks.find(check => check.id === 'stop-before-commit.real-parent-sigkill')?.ok).toBe(true)
    expect(record.failures).toEqual([])
    expect(existsSync(join(runRoot, 'stop-before-commit', 'recovery.log'))).toBe(true)
  })

  it('classifies a malformed marker as a harness error and still terminates the child', async () => {
    const evidenceRoot = scratch('m8-b3-malformed-')
    const result = await runMatrix({
      argv: ['node', 'driver', '--only', 'stop-before-commit'],
      environment: {
        repoRoot: REPO,
        childDriverPath: fixture('invalid-marker-child.mjs'),
        evidenceRoot,
        keep: true,
        markerTimeoutMs: 2_000,
        exitTimeoutMs: 2_000,
        stdout: () => {},
      },
    })
    expect(result.report.passed).toBe(false)
    expect(result.report.entries[0]?.verdict).toBe('FAIL')
    expect(result.report.entries[0]?.reason).toContain('invalid crash marker identity')
    expect(result.record.failures.map(failure => failure.id)).toEqual(['stop-before-commit.harness-completed'])
    expect(result.report.cleanup.residualProcesses.every(entry => entry.alive === false)).toBe(true)
    expect(result.report.realParentSigkill).toBe(false)
  })

  it('removes the work directory unless the caller asked to keep it', async () => {
    const keptRoot = scratch('m8-b3-keep-')
    const kept = await runMatrix({
      argv: ['node', 'driver', '--only', 'stop-before-commit'],
      environment: { repoRoot: REPO, childDriverPath: fixture('invalid-marker-child.mjs'), evidenceRoot: keptRoot, keep: true, markerTimeoutMs: 2_000, exitTimeoutMs: 2_000, stdout: () => {} },
    })
    expect(kept.report.cleanup.kept).toBe(true)
    expect(existsSync(join(kept.report.startedAt, 'work'))).toBe(true)
    const removedRoot = scratch('m8-b3-remove-')
    const removed = await runMatrix({
      argv: ['node', 'driver', '--only', 'stop-before-commit'],
      environment: { repoRoot: REPO, childDriverPath: fixture('invalid-marker-child.mjs'), evidenceRoot: removedRoot, keep: false, markerTimeoutMs: 2_000, exitTimeoutMs: 2_000, stdout: () => {} },
    })
    expect(removed.report.cleanup.kept).toBe(false)
    expect(existsSync(join(removed.report.startedAt, 'work'))).toBe(false)
    expect(readJsonFile(join(removed.report.startedAt, 'run.json')).passed).toBe(false)
  })
})
