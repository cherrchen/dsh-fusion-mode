import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CRASH_CASES,
  CRASH_PHASE_AFTER_COMMIT,
  CRASH_PHASE_BEFORE_COMMIT,
  LEAD_SESSION_ID,
  RECOVERY_PHASE_COMPLETE,
  assertCrashMarker,
  assertRecoveryMarker,
  crashMarkerPayload,
  isMainModule,
  messageIdFor,
  parseCrashChildArgv,
  readJsonFile,
  selectCases,
  taskAFor,
  taskBFor,
  writeJsonAtomically,
  writeJsonFile,
} from '../../scripts/lib/m8-b3-task-crash-protocol.mjs'
import {
  isProcessAlive,
  killAndVerify,
  runProcessToCompletion,
  spawnTrackedProcess,
  waitForExit,
  waitForMarker,
} from '../../scripts/lib/m8-b3-task-crash-process.mjs'
import {
  UNCOVERED_LANES,
  buildCleanupReport,
  buildCoveredCases,
  buildRunReport,
  copyDatabaseFiles,
  createRunRoot,
  evidenceRelativePath,
  writeRunReport,
} from '../../scripts/lib/m8-b3-task-crash-evidence.mjs'
import {
  assertCommon,
  assertStopCase,
  coordinatorDecision,
  createCheckRecorder,
  decision,
  event,
  verdictFor,
} from '../../scripts/lib/m8-b3-task-crash-oracle.mjs'

const EXPECTED_TERMINATE_EXIT = process.platform === 'win32'
  ? { code: 1, signal: null }
  : { code: null, signal: 'SIGKILL' }

const FIXTURES = fileURLToPath(new URL('../fixtures/m8-b3-crash-harness/', import.meta.url))
const temporary: string[] = []
const trackedChildren: Array<{ pid: number | null; exitInfo: unknown; exited: Promise<unknown> }> = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

function fixture(name: string): string {
  return join(FIXTURES, name)
}

function track(tracked: { pid: number | null; exitInfo: unknown; exited: Promise<unknown> }) {
  trackedChildren.push(tracked)
  return tracked
}

async function reap(tracked: { pid: number | null; exitInfo: unknown }): Promise<void> {
  if (tracked.exitInfo !== null || typeof tracked.pid !== 'number') return
  try {
    process.kill(tracked.pid, 'SIGKILL')
  } catch {
    // The child already exited between the check and the signal.
  }
}

afterEach(async () => {
  while (trackedChildren.length > 0) {
    const tracked = trackedChildren.pop()
    if (tracked !== undefined) await reap(tracked)
  }
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** One complete crash marker payload for protocol and oracle tests. */
function validCrashMarker(overrides: Record<string, unknown> = {}) {
  return {
    mode: 'crash',
    caseId: 'stop-before-commit',
    phase: CRASH_PHASE_BEFORE_COMMIT,
    pid: 1234,
    ppid: 1,
    at: '2026-12-07T00:00:00.000Z',
    messageId: messageIdFor('stop-before-commit'),
    before: { fixture: true },
    ...overrides,
  }
}

/** One complete recovery marker payload for protocol tests. */
function validRecoveryMarker(overrides: Record<string, unknown> = {}) {
  return {
    mode: 'recover',
    caseId: 'stop-before-commit',
    phase: RECOVERY_PHASE_COMPLETE,
    pid: 4321,
    ppid: 1,
    messageId: messageIdFor('stop-before-commit'),
    nativeRequests: 0,
    providerRequests: 0,
    before: { fixture: 'before' },
    report: { scanned: 1 },
    after: { fixture: 'after' },
    afterReplay: { fixture: 'replay' },
    replay: {},
    ...overrides,
  }
}

describe('crash marker protocol', () => {
  it('builds a marker payload from the identity and the observed boundary facts', () => {
    const payload = crashMarkerPayload({
      mode: 'crash',
      caseId: 'new-b-after-commit',
      phase: CRASH_PHASE_AFTER_COMMIT,
      pid: 77,
      ppid: 66,
      at: '2026-12-07T01:02:03.004Z',
      messageId: messageIdFor('new-b-after-commit'),
      facts: { before: { step: 1 }, after: { step: 2 }, operationKey: 'op' },
    })
    expect(payload).toEqual({
      mode: 'crash',
      caseId: 'new-b-after-commit',
      phase: CRASH_PHASE_AFTER_COMMIT,
      pid: 77,
      ppid: 66,
      at: '2026-12-07T01:02:03.004Z',
      messageId: 'native-user-message-m8-b3-new-b-after-commit',
      before: { step: 1 },
      after: { step: 2 },
      operationKey: 'op',
    })
    expect(() => crashMarkerPayload({ mode: 'explode', caseId: 'x', facts: {} })).toThrow('invalid crash marker identity')
    expect(() => crashMarkerPayload({ mode: 'crash', caseId: '', facts: {} })).toThrow('invalid crash marker identity')
  })

  it('accepts a complete crash marker and refuses every malformed identity field', () => {
    const marker = validCrashMarker()
    expect(assertCrashMarker(marker)).toBe(marker)
    const malformed: Array<[Record<string, unknown>, string]> = [
      [{ mode: 'other' }, 'invalid crash marker identity'],
      [{ caseId: '' }, 'invalid crash marker identity'],
      [{ phase: '' }, 'invalid crash marker phase'],
      [{ pid: 0 }, 'invalid crash marker process identity'],
      [{ pid: 1.5 }, 'invalid crash marker process identity'],
      [{ ppid: -1 }, 'invalid crash marker process identity'],
      [{ at: 'not-a-date' }, 'invalid crash marker timestamp'],
      [{ messageId: '' }, 'invalid crash marker message identity'],
    ]
    for (const [overrides, message] of malformed) {
      expect(() => assertCrashMarker(validCrashMarker(overrides))).toThrow(message)
    }
    expect(() => assertCrashMarker(null)).toThrow('crash marker must be an object')
    expect(() => assertCrashMarker('marker')).toThrow('crash marker must be an object')
  })

  it('validates every required field of a recovery marker before an oracle may read it', () => {
    const marker = validRecoveryMarker()
    expect(assertRecoveryMarker(marker)).toBe(marker)
    const malformed: Array<[Record<string, unknown>, string]> = [
      [{ mode: 'crash' }, 'invalid recovery marker mode'],
      [{ caseId: '' }, 'invalid recovery marker case identity'],
      [{ phase: 'before-transaction-body' }, 'invalid recovery marker phase'],
      [{ pid: -1 }, 'invalid recovery marker process identity'],
      [{ ppid: -3 }, 'invalid recovery marker process identity'],
      [{ messageId: '' }, 'invalid recovery marker message identity'],
      [{ nativeRequests: -1 }, 'invalid recovery marker nativeRequests'],
      [{ providerRequests: 1.5 }, 'invalid recovery marker providerRequests'],
      [{ providerRequests: -1 }, 'invalid recovery marker providerRequests'],
      [{ before: null }, 'invalid recovery marker before'],
      [{ report: null }, 'invalid recovery marker report'],
      [{ after: null }, 'invalid recovery marker after'],
      [{ afterReplay: null }, 'invalid recovery marker afterReplay'],
      [{ replay: null }, 'invalid recovery marker replay'],
    ]
    for (const [overrides, message] of malformed) {
      expect(() => assertRecoveryMarker(validRecoveryMarker(overrides))).toThrow(message)
    }
    expect(() => assertRecoveryMarker(null)).toThrow('recovery marker must be an object')
  })

  it('derives one message and task identity per case', () => {
    for (const spec of CRASH_CASES) {
      expect(messageIdFor(spec.id)).toBe('native-user-message-m8-b3-' + spec.id)
      expect(taskAFor(spec.id)).toBe('task-a-' + spec.id)
      expect(taskBFor(spec.id)).toBe('task-b-' + spec.id)
    }
    expect(LEAD_SESSION_ID).toBe('lead-m8-b3-task-crash')
  })
})

describe('case selection and child argv contract', () => {
  it('publishes the eight retained crash lanes and three in-transaction rollback lanes', () => {
    expect(CRASH_CASES.map(spec => spec.id)).toEqual([
      'stop-before-commit',
      'stop-after-commit',
      'admission-before-commit',
      'admission-after-commit',
      'request-started-before-commit',
      'request-started-after-commit',
      'continue-a-after-commit',
      'new-b-after-commit',
      'continue-a-before-sqlite-commit',
      'new-b-before-sqlite-commit',
      'queue-admission-before-sqlite-commit',
    ])
    expect(CRASH_CASES.map(spec => spec.boundary)).toEqual([
      'before Stop commit',
      'after Stop commit',
      'before post-Stop input admission commit',
      'after post-Stop input admission commit',
      'before request-started commit',
      'after request-started commit',
      'after Continue A selection commit',
      'after New B selection commit',
      'FR-K01: after Continue A writes, before SQLite commit',
      'FR-K02: after New B writes, before SQLite commit',
      'FR-K03: after queue-wide authorization writes, before SQLite commit',
    ])
  })

  it('selects cases from --only and refuses malformed selectors', () => {
    expect(selectCases(CRASH_CASES, ['node', 'driver'])).toEqual(CRASH_CASES)
    expect(selectCases(CRASH_CASES, ['node', 'driver', '--only', 'stop-after-commit,new-b-after-commit']).map(spec => spec.id))
      .toEqual(['stop-after-commit', 'new-b-after-commit'])
    expect(() => selectCases(CRASH_CASES, ['node', 'driver', '--only'])).toThrow('--only requires a comma-separated case list')
    expect(() => selectCases(CRASH_CASES, ['node', 'driver', '--only', ' , '])).toThrow('--only requires a non-empty case list')
    expect(() => selectCases(CRASH_CASES, ['node', 'driver', '--only', 'unknown-case'])).toThrow('--only did not select a known case')
  })

  it('parses the child positional arguments and reports usage when they are incomplete', () => {
    expect(parseCrashChildArgv(['node', 'child', 'crash', 'stop-before-commit', '/db', '/marker'])).toEqual({
      usage: false,
      mode: 'crash',
      caseId: 'stop-before-commit',
      databasePath: '/db',
      markerPath: '/marker',
    })
    expect(parseCrashChildArgv(['node', 'child', 'recover', 'stop-before-commit', '/db', '/marker'])).toMatchObject({ usage: false, mode: 'recover' })
    expect(parseCrashChildArgv(['node', 'child', 'other', 'case', '/db', '/marker'])).toEqual({ usage: true })
    expect(parseCrashChildArgv(['node', 'child', 'crash', 'case', '/db'])).toEqual({ usage: true })
  })

  it('recognises the executed module and never treats an import as a run', () => {
    const driverPath = join('/repo', 'scripts', 'e2e', 'driver.mjs')
    expect(isMainModule(pathToFileURL(driverPath).href, ['node', driverPath])).toBe(true)
    expect(isMainModule(pathToFileURL(driverPath).href, ['node', join('/vitest', 'bin', 'vitest.mjs')])).toBe(false)
    expect(isMainModule(pathToFileURL(driverPath).href, ['node'])).toBe(false)
  })

  it('round-trips JSON evidence and publishes markers atomically', () => {
    const directory = scratch('m8-b3-marker-')
    const path = join(directory, 'marker.json')
    writeJsonFile(path, { counter: 1 })
    expect(readFileSync(path, 'utf8').endsWith('}\n')).toBe(true)
    expect(readJsonFile(path)).toEqual({ counter: 1 })
    const atomicPath = join(directory, 'atomic.json')
    writeJsonAtomically(atomicPath, validCrashMarker())
    expect(readdirSync(directory).sort()).toEqual(['atomic.json', 'marker.json'])
    expect(assertCrashMarker(readJsonFile(atomicPath)).caseId).toBe('stop-before-commit')
  })
})

describe('independent process primitives', () => {
  it('reports liveness for this process and a reaped child', async () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    const tracked = track(spawnTrackedProcess({ args: ['-e', 'process.exit(0)'], cwd: process.cwd() }))
    await tracked.exited
    expect(tracked.exitInfo).toMatchObject({ code: 0, signal: null })
    expect(isProcessAlive(tracked.pid)).toBe(false)
  })

  it('waits for a boundary marker and proves the parent sent a real SIGKILL to the exact PID', async () => {
    const directory = scratch('m8-b3-kill-')
    const markerPath = join(directory, 'marker.json')
    const tracked = track(spawnTrackedProcess({ args: [fixture('park-child.mjs'), markerPath], cwd: process.cwd() }))
    const marker = await waitForMarker({ markerPath, tracked, timeoutMs: 15_000 })
    expect(marker).not.toBeNull()
    expect(marker.pid).toBe(tracked.pid)
    expect(marker.phase).toBe(CRASH_PHASE_BEFORE_COMMIT)
    const kill = await killAndVerify({ tracked, marker })
    expect(kill).toMatchObject({
      childPid: tracked.pid,
      senderPid: process.pid,
      requestedSignal: 'SIGKILL',
      markerPid: tracked.pid,
      pidMatchesMarker: true,
      aliveBeforeKill: true,
      phase: CRASH_PHASE_BEFORE_COMMIT,
      real: true,
    })
    expect(kill.requestedAt).toEqual(expect.any(String))
    expect(kill.exit).toEqual({ ...EXPECTED_TERMINATE_EXIT, at: expect.any(String) })
    expect(tracked.exitInfo).toMatchObject(EXPECTED_TERMINATE_EXIT)
  })

  it('refuses the real-kill claim when the marker names a different PID', async () => {
    const directory = scratch('m8-b3-kill-mismatch-')
    const markerPath = join(directory, 'marker.json')
    const tracked = track(spawnTrackedProcess({ args: [fixture('park-child.mjs'), markerPath], cwd: process.cwd() }))
    const marker = await waitForMarker({ markerPath, tracked, timeoutMs: 15_000 })
    const impostor = { ...marker, pid: marker.pid + 100_000 }
    const kill = await killAndVerify({ tracked, marker: impostor })
    expect(kill).toMatchObject({ requestedSignal: null, pidMatchesMarker: false, aliveBeforeKill: true, real: false })
    expect(kill.exit).toMatchObject(EXPECTED_TERMINATE_EXIT)
    expect(tracked.exitInfo).toMatchObject({ signal: EXPECTED_TERMINATE_EXIT.signal })
  })

  it('reports a missing marker when the child exits without publishing one', async () => {
    const tracked = track(spawnTrackedProcess({ args: [fixture('exit-without-marker.mjs')], cwd: process.cwd() }))
    const marker = await waitForMarker({ markerPath: join(scratch('m8-b3-nomarker-'), 'marker.json'), tracked, timeoutMs: 5_000 })
    expect(marker).toBeNull()
    expect(tracked.exitInfo).toMatchObject({ code: 3, signal: null })
    const kill = await killAndVerify({ tracked, marker: null })
    expect(kill.real).toBe(false)
    expect(kill.requestedSignal).toBeNull()
  })

  it('keeps a marker-less live child from becoming evidence and still terminates it', async () => {
    const directory = scratch('m8-b3-alive-')
    const tracked = track(spawnTrackedProcess({ args: [fixture('park-without-marker.mjs')], cwd: process.cwd() }))
    await waitForExit({ tracked, timeoutMs: 1 })
    const marker = await waitForMarker({ markerPath: join(directory, 'marker.json'), tracked, timeoutMs: 30 })
    expect(marker).toBeNull()
    expect(isProcessAlive(tracked.pid)).toBe(true)
    const kill = await killAndVerify({ tracked, marker: null })
    expect(kill).toMatchObject({ requestedSignal: null, real: false, aliveBeforeKill: true })
    expect(tracked.exitInfo).toMatchObject({ signal: EXPECTED_TERMINATE_EXIT.signal })
  })

  it('reports an unfinished exit as a timeout instead of claiming death', async () => {
    const tracked = track(spawnTrackedProcess({ args: [fixture('park-without-marker.mjs')], cwd: process.cwd() }))
    const exit = await waitForExit({ tracked, timeoutMs: 10 })
    expect(exit).toEqual({ timeout: true })
    expect(isProcessAlive(tracked.pid)).toBe(true)
    await reap(tracked)
    await tracked.exited
  })

  it('runs a child to completion and captures its combined output', async () => {
    const directory = scratch('m8-b3-run-')
    const logPath = join(directory, 'child.log')
    const result = await runProcessToCompletion({
      executable: process.execPath,
      args: ['-e', "console.log('stdout-line'); console.error('stderr-line'); process.exitCode = 4"],
      cwd: process.cwd(),
      logPath,
    })
    expect(result.code).toBe(4)
    expect(result.signal).toBeNull()
    expect(result.output).toContain('stdout-line')
    expect(result.output).toContain('stderr-line')
    expect(readFileSync(logPath, 'utf8')).toBe(result.output)
  })

  it('records a spawn failure as process output instead of throwing', async () => {
    const directory = scratch('m8-b3-spawnfail-')
    const logPath = join(directory, 'child.log')
    const result = await runProcessToCompletion({ executable: join(directory, 'missing-executable'), args: [], cwd: process.cwd(), logPath })
    expect(result.pid).toBeNull()
    expect(result.code).not.toBe(0)
    expect(result.output).toContain('ENOENT')
    expect(readFileSync(logPath, 'utf8')).toContain('ENOENT')
  })
})

describe('evidence schema and cleanup reporting', () => {
  it('creates the timestamped run directory and its private work directory', () => {
    const evidenceRoot = scratch('m8-b3-runs-')
    const { runRoot, work } = createRunRoot({ evidenceRoot, startedAt: new Date('2026-01-02T03:04:05.006Z') })
    expect(runRoot).toBe(join(evidenceRoot, '2026-01-02T03-04-05-006Z'))
    expect(existsSync(runRoot)).toBe(true)
    expect(existsSync(work)).toBe(true)
    expect(evidenceRelativePath(evidenceRoot, runRoot)).toBe('2026-01-02T03-04-05-006Z')
  })

  it('reports residual processes, residual locks and missing recovered databases honestly', () => {
    const runRoot = scratch('m8-b3-cleanup-')
    const work = join(runRoot, 'work')
    mkdirSync(work, { recursive: true })
    writeFileSync(join(work, 'case.sqlite.lock'), 'lock')
    const preserved = join(runRoot, 'preserved.sqlite')
    writeFileSync(preserved, 'db')
    const entries = [
      { id: 'a', childPid: 4242, recoveredDatabaseCopy: [preserved] },
      { id: 'b', childPid: null, recoveredDatabaseCopy: [] },
    ]
    const report = buildCleanupReport({ work, kept: true, entries, alive: pid => pid === 4242 })
    expect(report).toEqual({
      workDirectory: work,
      kept: true,
      residualProcesses: [
        { caseId: 'a', pid: 4242, alive: true },
        { caseId: 'b', pid: null, alive: false },
      ],
      residualLocks: ['case.sqlite.lock'],
      recoveredDatabasesPreserved: false,
    })
  })

  it('treats an observed child exit as stronger evidence than a reused pid probe', () => {
    const report = buildCleanupReport({
      work: join(scratch('m8-b3-cleanup-exits-'), 'missing-work'),
      kept: false,
      entries: [
        { id: 'exited', childPid: 4242, kill: { exit: { code: 1, signal: null } } },
        { id: 'timeout', childPid: 4243, kill: { exit: { timeout: true } } },
        { id: 'null-exit', childPid: 4244, kill: { exit: null } },
        { id: 'missing-kill', childPid: 4245 },
      ],
      alive: () => true,
    })
    expect(report.residualProcesses).toEqual([
      { caseId: 'exited', pid: 4242, alive: false },
      { caseId: 'timeout', pid: 4243, alive: true },
      { caseId: 'null-exit', pid: 4244, alive: true },
      { caseId: 'missing-kill', pid: 4245, alive: true },
    ])
  })

  it('copies a database together with only the companions that exist', () => {
    const source = scratch('m8-b3-copy-source-')
    const target = scratch('m8-b3-copy-target-')
    for (const suffix of ['', '-wal', '-shm']) writeFileSync(join(source, 'state.sqlite' + suffix), 'bytes' + suffix)
    const copied = copyDatabaseFiles({ directory: join(target, 'with-companions'), databasePath: join(source, 'state.sqlite'), name: 'state.sqlite' })
    expect(copied).toEqual([
      { source: join(source, 'state.sqlite'), copy: join(target, 'with-companions', 'state.sqlite'), bytes: 5 },
      { source: join(source, 'state.sqlite-wal'), copy: join(target, 'with-companions', 'state.sqlite-wal'), bytes: 9 },
      { source: join(source, 'state.sqlite-shm'), copy: join(target, 'with-companions', 'state.sqlite-shm'), bytes: 9 },
    ])
    writeFileSync(join(source, 'bare.sqlite'), 'db')
    const bare = copyDatabaseFiles({ directory: join(target, 'bare'), databasePath: join(source, 'bare.sqlite'), name: 'state.sqlite' })
    expect(bare).toEqual([{ source: join(source, 'bare.sqlite'), copy: join(target, 'bare', 'state.sqlite'), bytes: 2 }])
  })

  it('reports no residual locks when the work directory was already removed', () => {
    const missingWork = join(scratch('m8-b3-missing-work-'), 'work')
    const report = buildCleanupReport({ work: missingWork, kept: false, entries: [], alive: () => false })
    expect(report.residualLocks).toEqual([])
    expect(report.recoveredDatabasesPreserved).toBe(true)
  })

  it('reports a verified-clean cleanup when every process died and every database was preserved', () => {
    const runRoot = scratch('m8-b3-cleanup-ok-')
    const work = join(runRoot, 'work')
    mkdirSync(work, { recursive: true })
    const preserved = join(runRoot, 'preserved.sqlite')
    writeFileSync(preserved, 'db')
    const cleanup = buildCleanupReport({
      work,
      kept: false,
      entries: [{ id: 'a', childPid: 4242, recoveredDatabaseCopy: [preserved] }],
      alive: () => false,
    })
    expect(cleanup.residualProcesses).toEqual([{ caseId: 'a', pid: 4242, alive: false }])
    expect(cleanup.residualLocks).toEqual([])
    expect(cleanup.recoveredDatabasesPreserved).toBe(true)
  })

  it('reports every published case as PASS, FAIL or NOT RUN', () => {
    const selected = [CRASH_CASES[0], CRASH_CASES[1]]
    const covered = buildCoveredCases({ selected, entries: [{ id: CRASH_CASES[0]?.id, verdict: 'PASS' }, { id: CRASH_CASES[1]?.id, verdict: 'FAIL' }] })
    expect(covered).toHaveLength(CRASH_CASES.length)
    expect(covered[0]).toEqual({ id: 'stop-before-commit', boundary: 'before Stop commit', status: 'PASS' })
    expect(covered[1]).toEqual({ id: 'stop-after-commit', boundary: 'after Stop commit', status: 'FAIL' })
    expect(covered.slice(2).every(entry => entry.status === 'NOT RUN')).toBe(true)
    expect(UNCOVERED_LANES).toHaveLength(4)
    expect(Object.isFrozen(UNCOVERED_LANES)).toBe(true)
  })

  it('writes the run.json schema and only passes when every gate holds', () => {
    const runRoot = scratch('m8-b3-report-')
    const work = join(runRoot, 'work')
    mkdirSync(work, { recursive: true })
    const preserved = join(runRoot, 'preserved.sqlite')
    writeFileSync(preserved, 'db')
    const selected = [CRASH_CASES[0]]
    const baseEntries = [{
      id: 'stop-before-commit',
      verdict: 'PASS',
      childPid: 4242,
      kill: { real: true },
      recoveredDatabaseCopy: [preserved],
    }]
    const healthyCleanup = () => buildCleanupReport({ work, kept: false, entries: baseEntries, alive: () => false })
    const report = buildRunReport({
      runRoot,
      repoRoot: '/repo',
      childDriverPath: '/repo/child.mjs',
      selected,
      entries: baseEntries,
      cleanup: healthyCleanup(),
      failures: [],
      finishedAt: new Date('2026-12-07T02:00:00.000Z'),
    })
    expect(Object.keys(report).sort()).toEqual([
      'childHarness', 'cleanup', 'covered', 'entries', 'failures', 'finishedAt', 'passed', 'productionBuild', 'realParentSigkill', 'startedAt', 'uncovered',
    ])
    expect(report.startedAt).toBe(runRoot)
    expect(report.finishedAt).toBe('2026-12-07T02:00:00.000Z')
    expect(report.productionBuild).toBe(join('/repo', 'packages', 'host', 'dist', 'index.js'))
    expect(report.childHarness).toBe('/repo/child.mjs')
    expect(report.realParentSigkill).toBe(true)
    expect(report.passed).toBe(true)
    expect(report.covered[0]).toEqual({ id: 'stop-before-commit', boundary: 'before Stop commit', status: 'PASS' })
    const failing = (overrides: Record<string, unknown>) => buildRunReport({
      runRoot,
      repoRoot: '/repo',
      childDriverPath: '/repo/child.mjs',
      selected,
      entries: baseEntries,
      cleanup: healthyCleanup(),
      failures: [],
      finishedAt: new Date('2026-12-07T02:00:00.000Z'),
      ...overrides,
    })
    expect(failing({ failures: [{ id: 'stop-before-commit.real-parent-sigkill', detail: null }] }).passed).toBe(false)
    expect(failing({ entries: [{ ...baseEntries[0], verdict: 'FAIL' }] }).passed).toBe(false)
    expect(failing({ entries: [{ ...baseEntries[0], kill: { real: false } }] }).realParentSigkill).toBe(false)
    const residualCleanup = { ...healthyCleanup(), residualProcesses: [{ caseId: 'stop-before-commit', pid: 4242, alive: true }] }
    expect(failing({ cleanup: residualCleanup }).passed).toBe(false)
    const lockCleanup = { ...healthyCleanup(), residualLocks: ['case.lock'] }
    expect(failing({ cleanup: lockCleanup }).passed).toBe(false)
    const lostCleanup = { ...healthyCleanup(), recoveredDatabasesPreserved: false }
    expect(failing({ cleanup: lostCleanup }).passed).toBe(false)
    writeRunReport({ runRoot, report })
    expect(readJsonFile(join(runRoot, 'run.json')).passed).toBe(true)
  })
})

describe('oracle helpers', () => {
  it('records checks, keeps failures and computes a prefix-scoped verdict', () => {
    const lines: string[] = []
    const record = createCheckRecorder({ stdout: line => lines.push(line) })
    record.check('case-a.first', true)
    record.check('case-a.second', false, { observed: 2 })
    record.check('case-b.first', true)
    expect(lines).toEqual(['[PASS] case-a.first', '[FAIL] case-a.second — {"observed":2}', '[PASS] case-b.first'])
    expect(record.checks).toHaveLength(3)
    expect(record.failures).toEqual([{ id: 'case-a.second', detail: { observed: 2 } }])
    expect(verdictFor(record, 'case-a')).toBe('FAIL')
    expect(verdictFor(record, 'case-b')).toBe('PASS')
    expect(verdictFor(record, 'case-c')).toBe('PASS')
  })

  it('reads the task-decision facts out of a durable audit trail', () => {
    const marker = {
      audit: [
        { eventType: 'collaboration.stopped', detail: { epoch: 2 } },
        { eventType: 'task-decision.admitted', detail: { admissionId: 'a1' } },
      ],
    }
    expect(event(marker, 'collaboration.stopped').detail.epoch).toBe(2)
    expect(event(marker, 'missing.event')).toBeNull()
    expect(decision(marker)).toEqual({ stopped: { epoch: 2 }, admissions: [{ eventType: 'task-decision.admitted', detail: { admissionId: 'a1' } }], request: null, selections: [] })
    expect(coordinatorDecision(marker)).toBe('awaiting')
    const selected = {
      audit: [
        { eventType: 'collaboration.stopped', detail: { epoch: 2 } },
        { eventType: 'task-decision.admitted', detail: { admissionId: 'a1' } },
        { eventType: 'task-decision.request-started', detail: { turn: 7 } },
        { eventType: 'task-decision.selected', detail: { choice: 'start-new' } },
      ],
    }
    expect(coordinatorDecision(selected)).toBe('selected')
    expect(coordinatorDecision({ audit: [] })).toBe('stopped')
    expect(decision({})).toEqual({ stopped: null, admissions: [], request: null, selections: [] })
  })

  it('accepts consistent common facts and refuses every violated one', () => {
    const crashMarker = { messageId: 'message-1', pid: 111, before: { collaboration: { leadSessionId: 'lead-1' } } }
    const recoveryMarker = {
      messageId: 'message-1',
      pid: 222,
      before: { collaboration: { leadSessionId: 'lead-1' } },
      after: { effects: [], activations: [], handoffs: [] },
      nativeRequests: 0,
      providerRequests: 0,
      report: { scanned: 1 },
    }
    const rows = { effects: [], activations: [], handoffs: [] }
    const entry = { id: 'case-x', kill: { real: true, senderPid: process.pid, requestedSignal: 'SIGKILL', childPid: 111 } }
    const check = (overrides: Record<string, unknown>) => {
      const record = createCheckRecorder({ stdout: () => {} })
      const input = { record, entry, crashMarker, recoveryMarker, rows, ...overrides }
      assertCommon(input)
      return record.failures.map(failure => failure.id)
    }
    expect(check({})).toEqual([])
    expect(check({ entry: { id: 'case-x', kill: { ...entry.kill, real: false } } })).toEqual(['case-x.real-parent-sigkill'])
    expect(check({ entry: { id: 'case-x', kill: { ...entry.kill, senderPid: process.pid + 1 } } })).toEqual(['case-x.parent-sent-signal'])
    expect(check({ recoveryMarker: { ...recoveryMarker, pid: 111 } })).toEqual(['case-x.different-recovery-pid'])
    expect(check({ recoveryMarker: { ...recoveryMarker, messageId: 'other' } })).toEqual(['case-x.same-message-identity'])
    expect(check({ recoveryMarker: { ...recoveryMarker, before: { collaboration: { leadSessionId: 'other' } } } })).toEqual(['case-x.same-lead-identity'])
    expect(check({ recoveryMarker: { ...recoveryMarker, nativeRequests: 1 } })).toEqual(['case-x.zero-native-provider-work'])
    expect(check({ rows: { ...rows, effects: [{}] } })).toEqual(['case-x.no-effects-created'])
    expect(check({ recoveryMarker: { ...recoveryMarker, after: { ...recoveryMarker.after, activations: [{}] } } })).toEqual(['case-x.no-activations-created'])
    expect(check({ rows: { ...rows, handoffs: [{}] } })).toEqual(['case-x.no-handoffs-created'])
    expect(check({ recoveryMarker: { ...recoveryMarker, report: { scanned: 2 } } })).toEqual(['case-x.recovery-scan-count'])
  })

  it('judges Stop commit and rollback lanes and refuses the wrong latch', () => {
    const check = (entry: { id: string }, crashMarker: Record<string, unknown>, recoveryMarker: Record<string, unknown>, rows: Record<string, unknown>) => {
      const record = createCheckRecorder({ stdout: () => {} })
      assertStopCase({ record, entry, crashMarker, recoveryMarker, rows })
      return record.failures.map(failure => failure.id)
    }
    const committedCrash = { before: { collaboration: { activeUserTaskId: 'task-1', epoch: 0 } } }
    const committedRecovery = {
      after: {
        collaboration: { activeUserTaskId: 'task-1', stopRequested: true, phase: 'stopped', epoch: 1 },
        audit: [{ eventType: 'collaboration.stopped' }],
      },
    }
    const committedRows = { controlCommands: [{ command_id: 'command-stop-stop-after-commit' }] }
    expect(check({ id: 'stop-after-commit' }, committedCrash, committedRecovery, committedRows)).toEqual([])
    expect(check({ id: 'stop-after-commit' }, committedCrash, { after: { ...committedRecovery.after, audit: [] } }, committedRows)).toEqual(['stop-after-commit.stopped-event-count'])
    expect(check({ id: 'stop-after-commit' }, committedCrash, committedRecovery, { controlCommands: [{ command_id: 'command-stop-stop-after-commit' }, { command_id: 'extra' }] })).toEqual(['stop-after-commit.stop-command-count'])
    expect(check({ id: 'stop-after-commit' }, committedCrash, { after: { ...committedRecovery.after, collaboration: { ...committedRecovery.after.collaboration, epoch: 0 } } }, committedRows)).toEqual(['stop-after-commit.stop-epoch-bumped'])
    expect(check({ id: 'stop-after-commit' }, committedCrash, committedRecovery, { controlCommands: [{ command_id: 'wrong' }] })).toEqual(['stop-after-commit.stop-command-identity'])

    const rollbackCrash = { before: { collaboration: { activeUserTaskId: 'task-1', epoch: 3 } } }
    const rollbackRecovery = {
      after: {
        collaboration: { activeUserTaskId: 'task-1', stopRequested: false, phase: 'lead-active', epoch: 3 },
        audit: [],
      },
    }
    expect(check({ id: 'stop-before-commit' }, rollbackCrash, rollbackRecovery, { controlCommands: [] })).toEqual([])
    expect(check({ id: 'stop-before-commit' }, rollbackCrash, { after: { ...rollbackRecovery.after, collaboration: { ...rollbackRecovery.after.collaboration, stopRequested: true } } }, { controlCommands: [] })).toEqual(['stop-before-commit.rollback-no-stop-latch'])
  })
  it('retries a transiently empty or partial boundary marker instead of failing', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'm8-b3-marker-transient-'))
    try {
      const markerPath = join(directory, 'marker.json')
      writeFileSync(markerPath, '')
      const tracked = { exitInfo: null }
      const pending = waitForMarker({ markerPath, tracked, timeoutMs: 2_000, pollMs: 5 })
      await new Promise(resolve => setTimeout(resolve, 30))
      writeFileSync(markerPath, JSON.stringify(crashMarkerPayload({ mode: 'crash', caseId: 'stop-before-commit', phase: 'before-transaction-body', pid: 10, ppid: 9, at: new Date().toISOString(), messageId: 'm1' })))
      const marker = await pending
      expect(marker.caseId).toBe('stop-before-commit')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reports a marker that never becomes readable as a harness error after the wait window', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'm8-b3-marker-unreadable-'))
    try {
      const markerPath = join(directory, 'marker.json')
      writeFileSync(markerPath, '{"truncated":')
      await expect(waitForMarker({ markerPath, tracked: { exitInfo: null }, timeoutMs: 120, pollMs: 5 })).rejects.toThrow(/JSON/)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})