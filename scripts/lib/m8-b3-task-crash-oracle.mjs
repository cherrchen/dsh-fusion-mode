/**
 * Recovery and persistence oracle of the M8-B3 task-persistence crash harness.
 *
 * The oracle judges durable facts, never the harness's intent: marker identity,
 * the committed-or-rolled-back boundary, recovery replay refusal, selection
 * identity, epoch preservation and cleanup. Each check is recorded with the
 * case-prefixed id that run.json and the retained evidence reports name.
 *
 * @module scripts/lib/m8-b3-task-crash-oracle
 */

/**
 * Create the PASS/FAIL recorder shared by the matrix and its oracle.
 *
 * @param options - recorder inputs.
 * @param options.stdout - line sink, defaults to console.log.
 * @returns the recorder with its checks and failures arrays.
 */
export function createCheckRecorder({ stdout = console.log } = {}) {
  const checks = []
  const failures = []
  const record = {
    checks,
    failures,
    /**
     * Record one observed expectation.
     * @param id - case-prefixed check id.
     * @param ok - whether the expectation held.
     * @param detail - optional observed detail printed on the same line.
     */
    check(id, ok, detail = null) {
      checks.push({ id, ok, detail })
      if (!ok) failures.push({ id, detail })
      stdout('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + (detail === null ? '' : ' — ' + JSON.stringify(detail)))
    },
  }
  return record
}

/**
 * Find the first audit event of one type in a snapshot.
 * @param marker - snapshot or marker carrying an `audit` array.
 * @param type - audit event type to find.
 * @returns the matching event, or null.
 */
export function event(marker, type) {
  return marker?.audit?.find(entry => entry.eventType === type) ?? null
}

/**
 * Extract the task-decision facts the oracle judges from one snapshot.
 * @param marker - snapshot or marker carrying an `audit` array.
 * @returns the last Stop event and every admission, request and selection fact.
 */
export function decision(marker) {
  const events = marker?.audit ?? []
  const stopped = [...events].reverse().find(entry => entry.eventType === 'collaboration.stopped')?.detail ?? null
  const admissions = events.filter(entry => entry.eventType === 'task-decision.admitted')
  const request = events.find(entry => entry.eventType === 'task-decision.request-started')?.detail ?? null
  const selections = events.filter(entry => entry.eventType === 'task-decision.selected')
  return { stopped, admissions, request, selections }
}

/**
 * Classify the task-decision state of one snapshot.
 * @param marker - snapshot or marker carrying an `audit` array.
 * @returns selected, awaiting or stopped.
 */
export function coordinatorDecision(marker) {
  const { selections, request, admissions, stopped } = decision(marker)
  if (selections.length > 0 && request !== null && admissions.length > 0) return 'selected'
  if (admissions.length > 0 && stopped !== null) return 'awaiting'
  return 'stopped'
}

/**
 * Compute one case's verdict from the failures recorded for its prefix.
 * @param record - check recorder of the run.
 * @param caseId - case id being judged.
 * @returns PASS when no check with `<caseId>.` prefix failed.
 */
export function verdictFor(record, caseId) {
  return record.failures.filter(failure => failure.id.startsWith(caseId + '.')).length === 0 ? 'PASS' : 'FAIL'
}

/**
 * Assert the facts every case shares: ownership, identity, zero side effects.
 *
 * @param options - assertion inputs.
 * @param options.record - check recorder.
 * @param options.entry - per-case evidence entry.
 * @param options.crashMarker - boundary marker published by the killed child.
 * @param options.recoveryMarker - marker published by the recovery process.
 * @param options.rows - durable rows read after recovery.
 */
export function assertCommon({ record, entry, crashMarker, recoveryMarker, rows }) {
  const kill = entry.kill
  const label = entry.id
  record.check(label + '.real-parent-sigkill', kill.real === true, kill)
  record.check(label + '.parent-sent-signal', kill.senderPid === process.pid && kill.requestedSignal === 'SIGKILL')
  record.check(label + '.different-recovery-pid', recoveryMarker?.pid !== crashMarker?.pid && recoveryMarker?.pid !== kill.childPid)
  record.check(label + '.same-message-identity', crashMarker?.messageId === recoveryMarker?.messageId)
  record.check(label + '.same-lead-identity', crashMarker?.before?.collaboration?.leadSessionId === recoveryMarker?.before?.collaboration?.leadSessionId)
  record.check(label + '.zero-native-provider-work', recoveryMarker?.nativeRequests === 0 && recoveryMarker?.providerRequests === 0)
  record.check(label + '.no-effects-created', rows.effects.length === 0 && recoveryMarker.after.effects.length === 0)
  record.check(label + '.no-activations-created', rows.activations.length === 0 && recoveryMarker.after.activations.length === 0)
  record.check(label + '.no-handoffs-created', rows.handoffs.length === 0 && recoveryMarker.after.handoffs.length === 0)
  record.check(label + '.recovery-scan-count', recoveryMarker.report.scanned === 1)
}

/**
 * Assert the admission and request-started lanes.
 *
 * @param options - assertion inputs.
 * @param options.record - check recorder.
 * @param options.entry - per-case evidence entry.
 * @param options.crashMarker - boundary marker published by the killed child.
 * @param options.recoveryMarker - marker published by the recovery process.
 * @param options.rows - durable rows read after recovery.
 */
export function assertAdmissionAndRequest({ record, entry, crashMarker, recoveryMarker, rows }) {
  const id = entry.id
  const crashed = decision(crashMarker.after ?? crashMarker.before)
  const recovered = decision(recoveryMarker.after)
  const original = event(crashMarker.before, 'collaboration.stopped').detail
  record.check(id + '.stop-epoch-preserved', recovered.stopped.epoch === original.epoch && rows.collaborations[0].epoch >= original.epoch)
  record.check(id + '.no-selected-before-request', crashed.selections.length === 0)
  record.check(id + '.no-selection-replayed', recovered.selections.length === crashed.selections.length)

  if (id.startsWith('admission-')) {
    if (id.endsWith('before-commit')) {
      record.check(id + '.rollback-no-admission', crashed.admissions.length === 0 && recovered.admissions.length === 0)
      record.check(id + '.recovery-remains-stopped', recoveryMarker.after.collaboration.phase === 'stopped' && recoveryMarker.after.collaboration.stopRequested === true)
      record.check(id + '.recovery-settles-cancel', recoveryMarker.after.collaboration.convergence === 'settled')
    } else {
      record.check(id + '.one-admission-committed', crashed.admissions.length === 1 && recovered.admissions.length === 1)
      const admitted = recovered.admissions[0].detail
      record.check(id + '.admission-identity', admitted.admissionId === crashed.admissions[0].detail.admissionId && admitted.stoppedEpoch === original.epoch)
      record.check(id + '.message-identity', admitted.nativeMessageIds.length === 1 && admitted.nativeMessageIds[0] === crashMarker.messageId)
      record.check(id + '.duplicate-not-readmitted', recoveryMarker.replay.duplicateAdmissionTaskId === crashMarker.before.collaboration.activeUserTaskId && recovered.admissions.length === 1)
      record.check(id + '.decision-awaiting', coordinatorDecision(recoveryMarker.after) === 'awaiting' && recoveryMarker.after.collaboration.reasonCode === 'awaiting-task-decision')
      record.check(id + '.no-new-task-on-admission', recoveryMarker.after.userTasks.length === crashMarker.before.userTasks.length)
    }
  } else {
    const admission = event(recoveryMarker.after, 'task-decision.admitted').detail
    const baselineAdmission = event(crashMarker.before, 'task-decision.admitted').detail
    record.check(id + '.admission-identity-preserved', admission.admissionId === baselineAdmission.admissionId && admission.stoppedEpoch === original.epoch)
    if (id.endsWith('before-commit')) {
      record.check(id + '.rollback-no-request', crashed.request === null && recovered.request === null)
      record.check(id + '.request-still-available', recoveryMarker.replay.additionalRequestAllowed === true && decision(recoveryMarker.afterReplay).request?.turn === 99)
    } else {
      record.check(id + '.one-request-committed', crashed.request !== null && recovered.request !== null)
      record.check(id + '.request-identity', recovered.request.admissionId === admission.admissionId && recovered.request.turn === 7)
      record.check(id + '.sole-request-not-reissued', recoveryMarker.replay.additionalRequestAllowed === false && decision(recoveryMarker.afterReplay).request?.turn === 7)
      record.check(id + '.no-auto-selection', recovered.selections.length === 0 && !!recoveryMarker.replay.selectionError)
    }
  }
}

/**
 * Assert one Stop lane: commit or rollback of the Stop latch and its command.
 *
 * @param options - assertion inputs.
 * @param options.record - check recorder.
 * @param options.entry - per-case evidence entry.
 * @param options.crashMarker - boundary marker published by the killed child.
 * @param options.recoveryMarker - marker published by the recovery process.
 * @param options.rows - durable rows read after recovery.
 */
export function assertStopCase({ record, entry, crashMarker, recoveryMarker, rows }) {
  const id = entry.id
  const afterStop = decision(recoveryMarker.after)
  const committed = id.endsWith('after-commit')
  record.check(id + '.stopped-event-count', afterStop.selections.length === 0 && recoveryMarker.after.audit.filter(audit => audit.eventType === 'collaboration.stopped').length === (committed ? 1 : 0))
  record.check(id + '.stop-command-count', rows.controlCommands.length === (committed ? 1 : 0))
  record.check(id + '.task-identity-preserved', recoveryMarker.after.collaboration.activeUserTaskId === crashMarker.before.collaboration.activeUserTaskId)
  if (committed) {
    record.check(id + '.stop-latch', recoveryMarker.after.collaboration.stopRequested === true && recoveryMarker.after.collaboration.phase === 'stopped')
    record.check(id + '.stop-epoch-bumped', recoveryMarker.after.collaboration.epoch >= crashMarker.before.collaboration.epoch + 1)
    record.check(id + '.stop-command-identity', rows.controlCommands[0].command_id === 'command-stop-' + id)
  } else {
    record.check(id + '.rollback-no-stop-latch', recoveryMarker.after.collaboration.stopRequested === false && recoveryMarker.after.collaboration.epoch === crashMarker.before.collaboration.epoch)
  }
}

/**
 * Judge FR-K01/02/03 from uncommitted writes and a separate post-kill reader.
 */
export function assertSqliteRollback({ record, entry, crashMarker, recoveryMarker, rows }) {
  const id = entry.id
  const { before, uncommitted } = crashMarker
  const saved = recoveryMarker.before
  const after = recoveryMarker.after
  record.check(id + '.same-pre-transaction-task-and-epoch', saved.collaboration.activeUserTaskId === before.collaboration.activeUserTaskId
    && saved.collaboration.epoch === before.collaboration.epoch
    && JSON.stringify(saved.userTasks) === JSON.stringify(before.userTasks))
  record.check(id + '.stop-latch-preserved', saved.collaboration.stopRequested === true && after.collaboration.stopRequested === true)
  record.check(id + '.no-recovered-generation', after.collaboration.epoch >= saved.collaboration.epoch
    && after.collaboration.activeUserTaskId === saved.collaboration.activeUserTaskId && after.userTasks.length === 1)
  const pending = decision(uncommitted)
  if (id === 'queue-admission-before-sqlite-commit') {
    const ids = [crashMarker.messageId + '-B', crashMarker.messageId + '-C', crashMarker.messageId]
    record.check(id + '.whole-queue-staged-inside-transaction', pending.admissions.length === 1
      && JSON.stringify(pending.admissions[0].detail.nativeMessageIds) === JSON.stringify(ids)
      && uncommitted.collaboration.epoch === before.collaboration.epoch + 1)
    record.check(id + '.no-partial-authorization', decision(saved).admissions.length === 0 && decision(after).admissions.length === 0
      && !rows.auditEvents.some(row => row.event_type === 'task-decision.admitted'))
  } else {
    const continueA = id === 'continue-a-before-sqlite-commit'
    const selection = pending.selections[0]?.detail
    record.check(id + '.selection-staged-inside-transaction', pending.selections.length === 1
      && selection?.choice === (continueA ? 'continue-existing' : 'start-new')
      && (selection.userTaskId === before.collaboration.activeUserTaskId) === continueA
      && uncommitted.userTasks.length === (continueA ? 1 : 2)
      && uncommitted.collaboration.stopRequested === false
      && uncommitted.collaboration.epoch === before.collaboration.epoch + 1)
    record.check(id + '.authorization-request-preserved-selection-not-replayed', decision(saved).request?.turn === 7
      && decision(saved).admissions.length === 1 && decision(saved).selections.length === 0
      && decision(after).selections.length === 0
      && !rows.auditEvents.some(row => row.event_type === 'task-decision.selected'))
  }
}

/**
 * Assert one Continue A / New B selection lane.
 *
 * @param options - assertion inputs.
 * @param options.record - check recorder.
 * @param options.entry - per-case evidence entry.
 * @param options.crashMarker - boundary marker published by the killed child.
 * @param options.recoveryMarker - marker published by the recovery process.
 * @param options.rows - durable rows read after recovery.
 */
export function assertSelection({ record, entry, crashMarker, recoveryMarker, rows }) {
  const id = entry.id
  const before = crashMarker.before
  const crashed = decision(crashMarker.after)
  const recovered = decision(recoveryMarker.after)
  const choice = id === 'continue-a-after-commit' ? 'continue-existing' : 'start-new'
  const taskA = before.userTasks.find(task => task.objective === 'task-a-' + id)
  record.check(id + '.task-a-fixture', taskA !== undefined && before.collaboration.activeUserTaskId === taskA.userTaskId)
  record.check(id + '.one-selection-committed', crashed.selections.length === 1 && recovered.selections.length === 1)
  const selected = recovered.selections[0].detail
  record.check(id + '.selection-choice', selected.choice === choice && recoveryMarker.replay.selection.choice === choice)
  record.check(id + '.admission-request-identity', selected.admissionId === crashed.admissions[0].detail.admissionId && selected.requestTurn === crashed.request.turn)
  const crashedSelection = crashed.selections[0].detail
  record.check(id + '.operation-identity', selected.operationKey === crashedSelection.operationKey && selected.payloadHash === crashedSelection.payloadHash)
  record.check(id + '.selected-epoch', selected.epoch === crashedSelection.epoch)
  record.check(id + '.no-epoch-regression', recoveryMarker.after.collaboration.epoch >= selected.epoch)
  record.check(id + '.no-duplicate-selection', recovered.selections.length === 1)
  record.check(id + '.payload-conflict-refused', typeof recoveryMarker.replay.conflictingPayloadError === 'string' && recoveryMarker.replay.conflictingPayloadError.includes('different payload'))

  if (choice === 'continue-existing') {
    record.check(id + '.task-a-retained', selected.userTaskId === taskA.userTaskId && recoveryMarker.after.collaboration.activeUserTaskId === taskA.userTaskId)
    record.check(id + '.task-a-still-active', recoveryMarker.after.userTasks.find(task => task.userTaskId === taskA.userTaskId)?.status === 'active')
    record.check(id + '.no-task-b', recoveryMarker.after.userTasks.length === 1)
  } else {
    const taskB = recoveryMarker.after.userTasks.find(task => task.userTaskId === selected.userTaskId)
    record.check(id + '.task-b-created', taskB?.objective === 'task-b-' + id && taskB?.status === 'active')
    record.check(id + '.task-a-cancelled', recoveryMarker.after.userTasks.find(task => task.userTaskId === taskA.userTaskId)?.status === 'cancelled')
    record.check(id + '.exactly-two-tasks', recoveryMarker.after.userTasks.length === 2)
    record.check(id + '.task-b-current', recoveryMarker.after.collaboration.activeUserTaskId === taskB.userTaskId)
  }
  record.check(id + '.lead-active-after-recovery', recoveryMarker.after.collaboration.phase === 'lead-active' && recoveryMarker.after.collaboration.stopRequested === false)
  record.check(id + '.sqlite-selection-durable', rows.auditEvents.filter(row => row.event_type === 'task-decision.selected').length === 1)
}
