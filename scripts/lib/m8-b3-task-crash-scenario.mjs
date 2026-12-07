/**
 * Production persistence scenario behind the M8-B3 SIGKILL matrix.
 *
 * Every fixture and every target operation uses the built production
 * FusionCoordinator and FusionStore against a real SQLite file. The harness
 * wraps only the store's transaction entry point. Legacy `before` parks
 * outside the transaction, `before-sqlite-commit` parks inside the production
 * transaction after its body wrote all rows, and `after` parks after commit.
 * The parent, never this module, sends SIGKILL.
 *
 * The scenario functions are ordinary library functions so the full crash and
 * recovery pass can be executed in-process by Vitest with an injected park: the
 * process-entry wrapper is the only place that waits for a real parent kill.
 *
 * @module scripts/lib/m8-b3-task-crash-scenario
 */

import {
  FusionCoordinator,
  FusionDatabase,
  FusionStore,
  deriveOperationKey,
  hashPayload,
} from '../../packages/host/dist/index.js'
import {
  CRASH_CHILD_USAGE,
  CRASH_PHASE_BEFORE_SQLITE_COMMIT,
  LEAD_SESSION_ID,
  RECOVERY_PHASE_COMPLETE,
  crashMarkerPayload,
  isMainModule,
  messageIdFor,
  parseCrashChildArgv,
  taskAFor,
  taskBFor,
  writeJsonAtomically,
  writeJsonFile,
} from './m8-b3-task-crash-protocol.mjs'

/**
 * Block a crashing child until its parent kills it.
 *
 * SIGKILL cannot be observed or handled, so a child that is not killed returns
 * from `Atomics.wait` after the timeout and fails loudly instead of reporting a
 * boundary it did not actually crash at.
 *
 * @param timeoutMs - maximum park duration, defaults to 10 minutes.
 * @throws Error after the park times out without a parent kill.
 */
export function waitForParentKill(timeoutMs = 600_000) {
  const gate = new Int32Array(new SharedArrayBuffer(4))
  Atomics.wait(gate, 0, 0, timeoutMs)
  throw new Error('the parent did not kill the parked child')
}

/**
 * Open a production coordinator over one harness database file.
 *
 * @param options - open inputs.
 * @param options.databasePath - SQLite file the scenario owns.
 * @param options.caseId - case id used to derive fixture identities.
 * @returns the database, store and coordinator bound to this case.
 */
export function openScenario({ databasePath, caseId }) {
  const database = FusionDatabase.open({ path: databasePath })
  const store = new FusionStore(database)
  const coordinator = new FusionCoordinator({
    store,
    sidekickPreset: null,
    routing: {},
    ...createScenarioIdentities(caseId),
  })
  return { database, store, coordinator }
}

/**
 * Derive the deterministic fixture identities one case owns.
 *
 * The generator is separate so its sequence contract is testable without
 * creating a sidekick Session the crash matrix deliberately never starts.
 *
 * @param caseId - case id from CRASH_CASES.
 * @returns the id and session generators sharing one sequence.
 */
export function createScenarioIdentities(caseId) {
  let sequence = 0
  return {
    generateId: prefix => prefix + '_m8_b3_' + caseId + '_' + String(++sequence),
    nextSessionId: () => 'fusion-sidekick-m8-b3-' + caseId + '-' + String(++sequence),
  }
}

/**
 * Build the actor and payload helpers one case shares between crash and recovery.
 *
 * @param options - helper inputs.
 * @param options.coordinator - production coordinator opened for this case.
 * @param options.caseId - case id used to derive fixture identities.
 * @returns actor, selection request, snapshot and stopped-task fixture helpers.
 */
export function createScenarioActions({ coordinator, caseId }) {
  const actor = () => {
    const authority = coordinator.authorityOf(LEAD_SESSION_ID)
    if (authority === null) throw new Error('the Lead has no execution authority')
    return { leadSessionId: LEAD_SESSION_ID, sessionId: LEAD_SESSION_ID, role: 'lead', epoch: authority.epoch }
  }
  const selectionRequest = (choice, payloadHash = hashPayload({ caseId, choice })) => ({
    actor: actor(),
    operationKey: deriveOperationKey({
      kind: 'task-select',
      leadSessionId: LEAD_SESSION_ID,
      sourceSessionId: LEAD_SESSION_ID,
      rootCallId: 'root-m8-b3-' + caseId,
      callId: 'call-m8-b3-' + caseId,
    }),
    payloadHash,
    rootCallId: 'root-m8-b3-' + caseId,
    callId: 'call-m8-b3-' + caseId,
    input: choice === 'continue-existing'
      ? { choice }
      : { choice, objective: taskBFor(caseId) },
  })
  const snapshot = () => coordinator.snapshot(LEAD_SESSION_ID)
  /** Seed the stopped-domain fixture every post-Stop lane starts from. */
  const seedStoppedTask = () => {
    coordinator.ensureLeadDomain(LEAD_SESSION_ID)
    coordinator.noteUserInput({ leadSessionId: LEAD_SESSION_ID, sessionId: LEAD_SESSION_ID, text: taskAFor(caseId) })
    const stopped = coordinator.stop(LEAD_SESSION_ID, 'M8-B3 task crash fixture')
    if (!stopped.persisted) throw new Error('fixture Stop failed: ' + stopped.failure)
    coordinator.markConverged(LEAD_SESSION_ID)
    const current = snapshot()
    if (current.collaboration.convergence !== 'settled') throw new Error('fixture Stop did not converge')
    return current
  }
  return { actor, selectionRequest, snapshot, seedStoppedTask }
}

/**
 * Plan the production operation one crash lane parks around.
 *
 * @param options - plan inputs.
 * @param options.caseId - case id from CRASH_CASES.
 * @param options.coordinator - production coordinator opened for this case.
 * @param options.actions - helpers from createScenarioActions.
 * @returns the transaction boundary, the operation to invoke, and its baseline snapshot.
 * @throws Error for a case id outside the published lanes.
 */
export function planCrashCase({ caseId, coordinator, actions }) {
  let boundary
  let invoke
  let baseline
  if (caseId === 'stop-before-commit' || caseId === 'stop-after-commit') {
    coordinator.ensureLeadDomain(LEAD_SESSION_ID)
    coordinator.leadTurnStarted(LEAD_SESSION_ID)
    coordinator.noteUserInput({ leadSessionId: LEAD_SESSION_ID, sessionId: LEAD_SESSION_ID, text: taskAFor(caseId) })
    boundary = caseId === 'stop-before-commit' ? 'before' : 'after'
    baseline = actions.snapshot()
    invoke = () => {
      const outcome = coordinator.stop(LEAD_SESSION_ID, 'M8-B3 target Stop', {
        commandId: 'command-stop-' + caseId,
        payloadHash: hashPayload({ commandId: 'command-stop-' + caseId }),
      })
      if (!outcome.persisted) throw new Error('target Stop failed: ' + outcome.failure)
    }
  } else if (['admission-before-commit', 'admission-after-commit', 'request-started-before-commit', 'request-started-after-commit', 'continue-a-after-commit', 'new-b-after-commit', 'continue-a-before-sqlite-commit', 'new-b-before-sqlite-commit', 'queue-admission-before-sqlite-commit'].includes(caseId)) {
    baseline = actions.seedStoppedTask()
    const rollback = caseId.endsWith('-before-sqlite-commit')
    const queueAdmission = caseId === 'queue-admission-before-sqlite-commit'
    if (caseId.startsWith('admission-') || queueAdmission) {
      boundary = rollback ? 'before-sqlite-commit' : caseId.startsWith('admission-before') ? 'before' : 'after'
      invoke = () => coordinator.noteUserInput({
        leadSessionId: LEAD_SESSION_ID,
        sessionId: LEAD_SESSION_ID,
        text: taskAFor(caseId),
        nativeMessageId: messageIdFor(caseId),
        ...(queueAdmission ? { pendingNativeMessageIds: [messageIdFor(caseId) + '-B', messageIdFor(caseId) + '-C'] } : {}),
      })
    } else {
      coordinator.noteUserInput({
        leadSessionId: LEAD_SESSION_ID,
        sessionId: LEAD_SESSION_ID,
        text: taskAFor(caseId),
        nativeMessageId: messageIdFor(caseId),
      })
      if (caseId.startsWith('request-started-')) {
        boundary = caseId.startsWith('request-started-before') ? 'before' : 'after'
        baseline = actions.snapshot()
        invoke = () => {
          if (!coordinator.beginTaskDecisionRequest(LEAD_SESSION_ID, 7)) throw new Error('the admitted request was refused')
        }
      } else {
        if (!coordinator.beginTaskDecisionRequest(LEAD_SESSION_ID, 7)) throw new Error('the admitted request was refused')
        boundary = rollback ? 'before-sqlite-commit' : 'after'
        baseline = actions.snapshot()
        const choice = caseId.startsWith('continue-a-') ? 'continue-existing' : 'start-new'
        invoke = () => coordinator.selectTask(actions.selectionRequest(choice))
      }
    }
  } else {
    throw new Error('unknown crash case: ' + caseId)
  }
  return { boundary, invoke, baseline }
}

/**
 * Wrap the production transaction entry point and park at the requested boundary.
 *
 * @param options - wrap inputs.
 * @param options.store - production store whose transaction entry point is wrapped.
 * @param options.boundary - before the transaction, after its body but before commit, or after commit.
 * @param options.invoke - operation that enters the wrapped transaction.
 * @param options.beforeSnapshot - snapshot observed immediately before the operation.
 * @param options.snapshot - current durable snapshot reader.
 * @param options.publishAndPark - marker publisher that then parks the process.
 */
export function parkAtTransaction({ store, boundary, invoke, beforeSnapshot, snapshot, publishAndPark }) {
  const original = store.transaction.bind(store)
  store.transaction = (leadSessionId, body) => {
    if (boundary === 'before') publishAndPark('before-transaction-body', { before: beforeSnapshot })
    const result = original(leadSessionId, boundary !== 'before-sqlite-commit' ? body : tx => {
      const value = body(tx)
      publishAndPark(CRASH_PHASE_BEFORE_SQLITE_COMMIT, { before: beforeSnapshot, uncommitted: snapshot() })
      return value
    })
    publishAndPark('after-transaction-commit', {
      before: beforeSnapshot,
      after: { ...snapshot(), operationKey: result?.operationKey, payloadHash: result?.payloadHash },
    })
    return result
  }
  invoke()
}

/**
 * Run one crash lane until the parent kills the process.
 *
 * @param options - scenario inputs.
 * @param options.caseId - case id from CRASH_CASES.
 * @param options.databasePath - SQLite file owned by the case.
 * @param options.markerPath - boundary marker the parent waits for.
 * @param options.park - park implementation, defaults to waitForParentKill.
 */
export function runCrashScenario({ caseId, databasePath, markerPath, park = waitForParentKill }) {
  const scenario = openScenario({ databasePath, caseId })
  try {
    const actions = createScenarioActions({ coordinator: scenario.coordinator, caseId })
    const plan = planCrashCase({ caseId, coordinator: scenario.coordinator, actions })
    /** Publish the boundary marker atomically, then wait for the parent kill. */
    const publishAndPark = (phase, facts) => {
      const payload = crashMarkerPayload({
        mode: 'crash',
        caseId,
        phase,
        pid: process.pid,
        ppid: process.ppid,
        at: new Date().toISOString(),
        messageId: messageIdFor(caseId),
        facts,
      })
      writeJsonAtomically(markerPath, payload)
      park()
    }
    parkAtTransaction({
      store: scenario.store,
      boundary: plan.boundary,
      invoke: plan.invoke,
      beforeSnapshot: plan.baseline,
      snapshot: actions.snapshot,
      publishAndPark,
    })
  } finally {
    scenario.database.close()
  }
}

/**
 * Run the separate production recovery pass and its replay probes.
 *
 * Recovery is a separate production pass. This harness mounts no native service
 * or provider client, so `nativeRequests` and `providerRequests` are the actual
 * observed call counts: increment them only where such a call would be issued
 * (there is none in the recovery path or in the replay probes below).
 *
 * @param options - scenario inputs.
 * @param options.caseId - case id from CRASH_CASES.
 * @param options.databasePath - SQLite file the crashed child left behind.
 * @param options.markerPath - recovery marker the recovery process publishes.
 * @returns the published recovery marker.
 */
export function runRecoveryScenario({ caseId, databasePath, markerPath }) {
  const scenario = openScenario({ databasePath, caseId })
  try {
    const { coordinator } = scenario
    const actions = createScenarioActions({ coordinator, caseId })
    const nativeRequests = 0
    const providerRequests = 0
    const before = actions.snapshot()
    const report = coordinator.recover()
    const after = actions.snapshot()
    const replay = {}
    const request = actions.selectionRequest(caseId === 'continue-a-after-commit' ? 'continue-existing' : 'start-new')
    if (caseId === 'admission-after-commit') {
      replay.duplicateAdmissionTaskId = coordinator.noteUserInput({
        leadSessionId: LEAD_SESSION_ID,
        sessionId: LEAD_SESSION_ID,
        text: taskAFor(caseId),
        nativeMessageId: messageIdFor(caseId),
      })
    }
    if (caseId.startsWith('request-started-')) {
      replay.additionalRequestAllowed = coordinator.beginTaskDecisionRequest(LEAD_SESSION_ID, 99)
      try {
        replay.unexpectedSelection = coordinator.selectTask(request)
      } catch (error) {
        replay.selectionError = String(error)
      }
    }
    if (caseId === 'continue-a-after-commit' || caseId === 'new-b-after-commit') {
      replay.selection = coordinator.selectTask(request)
      let conflictingPayloadError = null
      try {
        coordinator.selectTask(actions.selectionRequest(request.input.choice, hashPayload({ caseId, mismatched: true })))
      } catch (error) {
        conflictingPayloadError = String(error)
      }
      replay.conflictingPayloadError = conflictingPayloadError
    }
    const marker = {
      mode: 'recover',
      caseId,
      phase: RECOVERY_PHASE_COMPLETE,
      pid: process.pid,
      ppid: process.ppid,
      messageId: messageIdFor(caseId),
      nativeRequests,
      providerRequests,
      before,
      report,
      after,
      afterReplay: actions.snapshot(),
      replay,
    }
    writeJsonFile(markerPath, marker)
    console.log('[m8-b3-task-child] ' + JSON.stringify({ caseId, nativeRequests, providerRequests, report }))
    return marker
  } finally {
    scenario.database.close()
  }
}

/**
 * Execute the crash child process entry point.
 *
 * Importing the child driver must only load the library; this wrapper decides
 * whether the module is the executed script before touching a database file.
 *
 * @param moduleUrl - the child driver's own `import.meta.url`.
 * @param argv - process argv of the child.
 * @param environment - park injection used by in-process tests.
 * @returns the process exit code for the recover and usage paths.
 */
export async function runCrashChildCli(moduleUrl, argv, environment = {}) {
  if (!isMainModule(moduleUrl, argv)) return 0
  const parsed = parseCrashChildArgv(argv)
  if (parsed.usage) {
    console.error(CRASH_CHILD_USAGE)
    process.exitCode = 2
    return 2
  }
  const { mode, caseId, databasePath, markerPath } = parsed
  if (mode === 'crash') {
    runCrashScenario({ caseId, databasePath, markerPath, park: environment.park })
    return 0
  }
  runRecoveryScenario({ caseId, databasePath, markerPath })
  return 0
}
