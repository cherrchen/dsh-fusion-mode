/**
 * Shared assertions of the M5 real-Host chain, used by both E3 lanes.
 *
 * Both lanes drive the same scripted scenario and therefore must agree on what
 * evidence means: the plan and batch snapshots, the two honest failures, the
 * Lead self-fix, the same-batch rework, the global acceptance, the real Git
 * worktree, the raw oracle evidence and the request boundaries. Keeping the
 * assertions in one module prevents the UI-less and browser lanes from drifting.
 *
 * @module scripts/e2e/m5-analysis
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CONTINUATION_ONE, REPAIR_FACTS } from './m5-scenario.mjs'

/** One recorded check. */
function pass(label, detail) {
  return { passed: true, label, detail }
}

/** One failed check. */
function fail(label, detail) {
  return { passed: false, label, detail }
}

/** Record a predicate as a check. */
function verify(passed, label, detail) {
  return passed ? pass(label, detail) : fail(label, detail)
}

/**
 * Assert the shared M5 chain facts.
 * @param context - chain result, captured requests, database, workspace and sessions.
 * @returns one record per check, in report order.
 */
export function chainChecks(context) {
  const checks = []
  const { result, capture, databasePath, workspace, sessions, sessionIdOf } = context
  const sessionId = String(result.sessionId ?? '')
  const snapshot = result.snapshot ?? {}
  checks.push(verify(result.error === undefined, 'the chain driver completed without an error', result.error === undefined ? '' : String(result.error).slice(0, 400)))
  checks.push(verify(result.preset === 'fusion', 'the chain Session runs the Fusion preset', String(result.preset)))
  checks.push(verify(sessionId.length > 0, 'the chain Session has a durable identity', sessionId))
  const userTasks = snapshot.userTasks ?? []
  checks.push(verify(userTasks.length === 1 && userTasks[0].status === 'accepted', 'the user task ended accepted', JSON.stringify(userTasks)))

  const plans = snapshot.plans ?? []
  checks.push(verify(plans.length === 1 && plans[0].revision === 1 && plans[0].status === 'accepted', 'the Global Plan is revision 1 and accepted', JSON.stringify(plans)))
  checks.push(verify((snapshot.planRevisions ?? []).length === 1, 'exactly one plan revision snapshot exists', String((snapshot.planRevisions ?? []).length)))
  const planTasks = snapshot.planTasks ?? []
  checks.push(verify(planTasks.length === 3 && planTasks.every((task) => task.status === 'accepted'), 'every plan task was accepted through a formal acceptance', JSON.stringify(planTasks)))

  const batches = snapshot.batches ?? []
  checks.push(verify(batches.length === 2 && batches.every((batch) => batch.status === 'accepted'), 'both batches are accepted and terminal', JSON.stringify(batches.map((batch) => batch.status))))
  checks.push(verify(batches.every((batch) => batch.kind === 'formal' && batch.criteria.length === 1), 'both batches are formal and carry their own exit criterion', JSON.stringify(batches.map((batch) => ({ kind: batch.kind, criteria: batch.criteria })))))
  checks.push(verify((snapshot.batchRevisions ?? []).length === 2 && (snapshot.batchTasks ?? []).length === 3, 'two immutable delegation snapshots and three batch–task relations exist', JSON.stringify({ revisions: (snapshot.batchRevisions ?? []).length, tasks: (snapshot.batchTasks ?? []).length })))

  const acceptances = snapshot.acceptances ?? []
  const batchAcceptances = acceptances.filter((record) => record.kind === 'batch')
  checks.push(verify(JSON.stringify(batchAcceptances.map((record) => record.verdict)) === JSON.stringify(['fail', 'pass', 'fail', 'pass']), 'each batch recorded an honest fail before its pass', JSON.stringify(batchAcceptances.map((record) => record.verdict))))
  const globalAcceptance = acceptances.find((record) => record.kind === 'global')
  checks.push(verify(globalAcceptance !== undefined && globalAcceptance.verdict === 'pass' && globalAcceptance.planRevision === 1, 'the global acceptance passed at plan revision 1', JSON.stringify(globalAcceptance)))

  const repairs = snapshot.repairSupplements ?? []
  checks.push(verify(repairs.length === 1, 'the Lead self-fix recorded exactly one repair supplement', String(repairs.length)))
  checks.push(verify(repairs[0] !== undefined && repairs[0].baseContinuationVersion === 1 && String(repairs[0].baseBatchId) === String(batches[0].id), 'the repair supplement is bound to the first batch continuation version 1', JSON.stringify(repairs[0] === undefined ? null : { base: repairs[0].baseContinuationVersion, batch: repairs[0].baseBatchId })))
  checks.push(verify(repairs[0] !== undefined && repairs[0].facts.includes(REPAIR_FACTS), 'the repair supplement carries the Lead facts', ''))

  const continuations = snapshot.continuations ?? []
  checks.push(verify(continuations.length === 3, 'three continuation versions were recorded', JSON.stringify(continuations)))
  checks.push(verify(continuations.filter((record) => record.state === 'valid').length === 2, 'each batch keeps exactly one valid continuation', JSON.stringify(continuations.map((record) => record.state))))

  const sidekickSessions = [...new Set(batches.map((batch) => batch.sidekickSessionId))]
  checks.push(verify(sidekickSessions.length === 2 && sidekickSessions.every((session) => session !== null), 'the two batches ran in two different Sidekick Sessions', JSON.stringify(sidekickSessions)))
  const secondActivations = (snapshot.activations ?? []).filter((activation) => activation.sessionId === sidekickSessions[1])
  checks.push(verify(JSON.stringify(secondActivations.map((activation) => activation.strategy)) === JSON.stringify(['continue', 'resume']), 'the second batch started with continue and resumed the same Session for rework', JSON.stringify(secondActivations.map((activation) => activation.strategy))))
  checks.push(verify((snapshot.bindings ?? []).filter((binding) => binding.role === 'sidekick').every((binding) => binding.lifecycle === 'ended'), 'every Sidekick logical identity was terminated after acceptance'))
  checks.push(verify((snapshot.taskProgress ?? []).length >= 5, 'task progress transitions were recorded durably', String((snapshot.taskProgress ?? []).length)))

  const conversation = capture.filter((record) => record.purpose === null)
  const leadRequests = conversation.filter((record) => record.model === 'mock-lead')
  const sidekickRequests = conversation.filter((record) => record.model === 'mock-sidekick')
  checks.push(verify(JSON.stringify(conversation.map((record) => record.model)) === JSON.stringify([
    'mock-lead', 'mock-sidekick', 'mock-lead', 'mock-lead', 'mock-sidekick', 'mock-lead', 'mock-sidekick', 'mock-lead', 'mock-lead',
  ]), 'the model request order matches the chain and no progress update woke the Lead', JSON.stringify(conversation.map((record) => record.model))))
  checks.push(verify(sidekickRequests.length === 3, 'the two batches ran exactly three Sidekick activations', String(sidekickRequests.length)))
  const secondStart = sidekickRequests[1]?.text ?? ''
  checks.push(verify(secondStart.includes('M5-BATCH-TWO') && secondStart.includes('T3') && secondStart.includes('B2'), 'the second Sidekick received its batch contract and assigned task', ''))
  checks.push(verify(secondStart.includes(CONTINUATION_ONE) && secondStart.includes(REPAIR_FACTS), 'the second Sidekick received the continuation body and the Lead repair facts', ''))
  checks.push(verify(secondStart.indexOf(REPAIR_FACTS) > secondStart.indexOf(CONTINUATION_ONE), 'the newest Lead repair reads after the continuation it refines', ''))
  checks.push(verify(sidekickRequests[1]?.sessionId !== sidekickRequests[0]?.sessionId && sidekickRequests[2]?.sessionId === sidekickRequests[1]?.sessionId, 'continue used a new Sidekick Session while rework reused the same one', JSON.stringify(sidekickRequests.map((record) => record.sessionId))))
  checks.push(verify((sidekickRequests[2]?.text ?? '').includes('M5-REWORK'), 'the rework instruction reached the original Sidekick', ''))
  checks.push(verify(leadRequests.length === 6, 'the Lead produced six requests, none of them a progress wake-up', String(leadRequests.length)))
  checks.push(verify(leadRequests.every((record) => !record.text.includes(CONTINUATION_ONE)), 'the continuation body never entered the Lead context', ''))
  const finalLead = leadRequests.at(-1)
  checks.push(verify(finalLead !== undefined && finalLead.text.includes('M5-GLOBAL-ACCEPTED'), 'the Lead accepted the whole task only after the global acceptance', ''))

  if (workspace !== undefined) {
    const gitStatus = execFileSync('git', ['-C', join(workspace, 'repo'), 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })
    checks.push(verify(gitStatus.includes('src/a.mjs') && gitStatus.includes('src/b.mjs') && gitStatus.includes('src/c.mjs'), 'the real Git worktree contains the three new modules', gitStatus.trim()))
    checks.push(verify(readFileSync(join(workspace, 'repo', 'src', 'b.mjs'), 'utf8').includes('.toLowerCase()'), 'the Lead self-fix is present in the real worktree'))
    checks.push(verify(readFileSync(join(workspace, 'repo', 'src', 'c.mjs'), 'utf8').includes('reverse().join'), 'the same-batch rework fix is present in the real worktree'))
  }

  if (databasePath !== undefined && existsSync(databasePath)) {
    const database = new DatabaseSync(databasePath, { readOnly: true })
    try {
      const rows = (sql, ...params) => database.prepare(sql).all(...params)
      const bashEvidence = rows("SELECT * FROM tool_evidence WHERE lead_session_id = ? AND tool_name = 'bash' ORDER BY occurrence_seq ASC", sessionId)
      const oracleFailure = bashEvidence.find((record) => String(record.result_json ?? '').includes('ORACLE FAIL'))
      const oraclePass = bashEvidence.find((record) => String(record.result_json ?? '').includes('ORACLE PASS'))
      checks.push(verify(oracleFailure !== undefined && oraclePass !== undefined, 'the raw evidence index contains the real oracle failure and the real oracle pass', String(bashEvidence.length)))
      checks.push(verify(oracleFailure !== undefined && oracleFailure.category === 'work' && oracleFailure.completeness === 'full', 'the oracle evidence is indexed as complete raw work evidence', ''))
      const taskProgressRows = rows('SELECT * FROM task_progress WHERE lead_session_id = ?', sessionId)
      checks.push(verify(taskProgressRows.length >= 5, 'the task_progress table carries the durable progress transitions', String(taskProgressRows.length)))
      const planRevisionRows = rows('SELECT * FROM plan_revisions WHERE lead_session_id = ?', sessionId)
      checks.push(verify(planRevisionRows.length === 1 && String(planRevisionRows[0].tasks_json).includes('T3'), 'the plan revision snapshot records every task', ''))
      const repairRows = rows('SELECT * FROM repair_supplements WHERE lead_session_id = ?', sessionId)
      checks.push(verify(repairRows.length === 1 && repairRows[0].operation_key !== null && repairRows[0].payload_hash !== null, 'the repair supplement carries a real native operation key and payload hash', ''))
    } finally {
      database.close()
    }
  }

  if (sessions !== undefined) {
    checks.push(verify(sessions.filter((session) => session.id.startsWith('fusion-sidekick-')).length === 2, 'two Sidekick native Sessions were persisted', String(sessions.filter((session) => session.id.startsWith('fusion-sidekick-')).length)))
    checks.push(verify(sessions.some((session) => session.id === sessionId), 'the Fusion Lead Session is persisted'))
    checks.push(verify((sessions.find((session) => session.id === sessionId)?.events ?? []).some((event) => event.type === 'tool/ptc-dispatch'), 'the Lead Session recorded real inner PTC tool dispatches'))
  }
  void sessionIdOf
  return checks
}
