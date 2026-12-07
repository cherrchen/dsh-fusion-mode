/** Scripted model steps for the representative CMRR-CC-TC Packed scenarios. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPauseScript, FINAL_TEXT, TASK_TEXT } from './m6-scenario.mjs'
import { E2E_TODOS } from './m6-approval-probe.mjs'

export const TC_SCENARIOS = ['tc-pause', 'tc-incomplete-approval', 'tc-mixed-plan', 'tc-multi-approval']

function ptc(whenContains, code, capture) {
  return { whenContains, capture, tool: { name: 'run_code', args: { code, description: whenContains } } }
}

export function targetedScenario(name) {
  if (name === 'tc-pause') {
    return { taskText: TASK_TEXT, finalText: FINAL_TEXT, script: ({ marker }) => buildPauseScript(marker) }
  }
  if (name === 'tc-incomplete-approval') {
    return {
      taskText: 'TC-LONG-TASK: Verify denial of a long, harmless native bash operation.',
      finalText: 'TC-LONG-DONE: the native request was denied.',
      script: ({ marker }) => [
        ptc('TC-LONG-TASK', "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'TC-LONG-BASH' })"),
        ptc('TC-LONG-BASH', `return await tools.bash({
          command: ${JSON.stringify("printf '%s\\n' TC-UNAUTHORIZED > " + shellQuote(marker) + ' # ' + 'tc-long-operation '.repeat(240))},
          description: 'Long synthetic marker write',
          sandbox_permissions: 'danger-full-access',
          justification: 'Synthetic native approval test'
        })`),
        ptc('TC-LONG-BASH', "return await tools.collab_handoff({ kind: 'complete', message: 'TC-LONG-REPORT' })"),
        { whenContains: 'TC-LONG-REPORT', text: 'TC-LONG-DONE: the native request was denied.' },
      ],
    }
  }
  if (name === 'tc-multi-approval') {
    return {
      taskText: 'TC-MULTI-TASK: settle two simultaneous governed operations independently.',
      finalText: 'TC-MULTI-DONE: exactly the allowed operation ran and the denied operation did not.',
      script: ({ marker }) => [
        ptc('TC-MULTI-TASK', "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'TC-MULTI-BATCH' })"),
        ptc('TC-MULTI-BATCH', `
          const allowPath = ${JSON.stringify(marker + '.allowed')}
          const denyPath = ${JSON.stringify(marker + '.denied')}
          const settle = promise => promise.then(value => ({ ok: true, value }), error => ({ ok: false, error: String(error && error.message || error) }))
          const first = settle(tools.m6_approval_probe({
            marker: allowPath,
            label: 'TC-MULTI first simultaneous approval oracle'
          }))
          const second = settle(tools.m6_approval_probe({
            marker: denyPath,
            label: 'TC-MULTI second simultaneous approval oracle'
          }))
          const results = await Promise.all([first, second])
          if (!results[0].ok) throw new Error('the allowed first operation did not execute: ' + results[0].error)
          if (results[1].ok) throw new Error('the denied second operation unexpectedly executed')
          return await tools.collab_handoff({ kind: 'complete', message: 'TC-MULTI-SETTLED: one operation allowed and one denied' })
        `),
        { whenContains: 'TC-MULTI-SETTLED', text: 'TC-MULTI-DONE: exactly the allowed operation ran and the denied operation did not.' },
      ],
    }
  }
  if (name === 'tc-mixed-plan') {
    return {
      taskText: 'TC-MIXED-TASK: Integrate a Lead-owned marker and its dependent Sidekick marker.',
      finalText: 'TC-MIXED-DELIVERED: the dependent mixed plan passed integrated verification.',
      script: mixedPlan,
    }
  }
  return null
}

function shellQuote(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

function bash(command, description) {
  return `await tools.bash(${JSON.stringify({ command, description })})`
}

/** Required criteria cite the actual Native PTC occurrence from each step. */
function findProof(query, marker) {
  return `
    const hits = await tools.collab_search_tool_calls(${query})
    let ref
    for (const hit of hits.hits) {
      const result = await tools.collab_query_tool_calls({ refs: [hit.ref] })
      if (String(result.records[0]?.resultJson).includes(${JSON.stringify(marker)})) {
        ref = hit.ref
        break
      }
    }
    if (!ref) throw new Error('No native evidence for ${marker}')
  `
}

function mixedPlan() {
  const leadWork = bash("printf '%s\\n' lead-input > tc-lead.txt && printf '%s\\n' TC-LEAD-PROOF", 'Create and verify the Lead input')
  const sidekickWork = bash("test \"$(cat tc-lead.txt)\" = lead-input && printf '%s\\n' sidekick-output > tc-sidekick.txt && printf '%s\\n' TC-SIDE-PROOF", 'Verify the Lead input and create the dependent output')
  const integration = bash("test \"$(cat tc-lead.txt)\" = lead-input && test \"$(cat tc-sidekick.txt)\" = sidekick-output && printf '%s\\n' TC-INTEGRATION-PROOF", 'Verify the integrated Lead and Sidekick files')
  const acceptanceObservationHold = bash('sleep 8', 'Hold the Lead turn open for the implemented-task observation window')
  const blockedObservationHold = bash("printf '%s\\n' blocked-window-started > tc-blocked-window-start.txt && sleep 25", 'Mark the blocked observation window and hold it open')
  return [
    ptc('TC-MIXED-TASK', `
      await tools.collab_plan_set({
        objective: 'Integrate both real workspace outputs',
        constraints: [],
        criteria: [{ criterionId: 'G1', description: 'Both files have the expected integrated values', required: true, evidenceRequired: true }],
        tasks: [
          { taskId: 'A', title: 'Create the verified input', description: 'Write the Lead input', assignee: 'lead', dependsOn: [],
            criteria: [{ criterionId: 'L1', description: 'The Lead input was written', required: true, evidenceRequired: true }] },
          { taskId: 'B', title: 'Use the Lead input through a very long dependent integration task name that verifies narrow-width ellipsis and wrapping behavior in the Fusion Global Plan row', description: 'Write the dependent result', assignee: 'sidekick', dependsOn: ['A'], criteria: [] },
          { taskId: 'C', title: 'Superseded optional audit', description: 'A scope item removed by the legal revision', assignee: 'lead', dependsOn: ['B'], criteria: [] }
        ]
      })
      return 'TC-MIXED-PLAN-CREATED'
    `),
    // End the native turn after plan creation: the production projection is
    // published at real turn boundaries, never by fabricating a Session state.
    { whenContains: 'TC-MIXED-PLAN-CREATED', text: 'TC-MIXED-PLAN-TURN-END' },
    ptc('TC-MIXED-CONTINUE-IMPLEMENT', `
      await tools.collab_task_progress({ taskId: 'A', status: 'running' })
      return 'TC-MIXED-RUNNING-READY'
    `),
    // End a real turn while A is still running: the running/pending visual
    // state is a durable projection observation, not a transient fabrication.
    { whenContains: 'TC-MIXED-RUNNING-READY', text: 'TC-MIXED-RUNNING-TURN-END' },
    ptc('TC-MIXED-CONTINUE-IMPLEMENTATION-COMPLETE', `
      ${leadWork}
      await tools.collab_task_progress({ taskId: 'A', status: 'implemented' })
      return 'TC-MIXED-LEAD-READY'
    `),
    // End the next real turn with A implemented but not yet accepted.
    { whenContains: 'TC-MIXED-LEAD-READY', text: 'TC-MIXED-IMPLEMENTATION-TURN-END' },
    ptc('TC-MIXED-CONTINUE-REVISE', `
      ${findProof("{ toolName: 'bash', sourceRole: 'lead' }", 'TC-LEAD-PROOF')}
      const result = await tools.collab_task_accept({ taskId: 'A', planRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'L1', result: 'pass', evidenceRefs: [ref] }] })
      if (result.status !== 'accepted') throw new Error('The independent Lead acceptance did not pass')
      await tools.collab_plan_set({
        objective: 'Integrate both real workspace outputs',
        constraints: [],
        criteria: [{ criterionId: 'G1', description: 'Both files have the expected integrated values', required: true, evidenceRequired: true }],
        expectedRevision: 1,
        reason: 'Remove the optional audit after the verified input was accepted; the required integration scope is unchanged',
        tasks: [
          { taskId: 'A', title: 'Create the verified input', description: 'Write the Lead input', assignee: 'lead', dependsOn: [],
            criteria: [{ criterionId: 'L1', description: 'The Lead input was written', required: true, evidenceRequired: true }] },
          { taskId: 'B', title: 'Use the Lead input through a very long dependent integration task name that verifies narrow-width ellipsis and wrapping behavior in the Fusion Global Plan row', description: 'Write the dependent result', assignee: 'sidekick', dependsOn: ['A'], criteria: [] }
        ]
      })
      const batch = await tools.collab_batch_define({ planRevision: 2, taskIds: ['B'], objective: 'Produce the dependent result',
        criteria: [{ criterionId: 'B1', description: 'B verified the input and produced its output', required: true, evidenceRequired: true }] })
      return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'TC-MIXED-BATCH' })
    `),
    ptc('TC-MIXED-BATCH', `
      await tools.collab_task_progress({ taskId: 'B', status: 'running', expectedBatchRevision: 1 })
      ${sidekickWork}
      await tools.collab_task_progress({ taskId: 'B', status: 'blocked', expectedBatchRevision: 1 })
      ${blockedObservationHold}
      await tools.collab_task_progress({ taskId: 'B', status: 'implemented', expectedBatchRevision: 1 })
      return await tools.collab_handoff({ kind: 'complete', message: 'TC-MIXED-SIDE-READY' })
    `),
    ptc('TC-MIXED-SIDE-READY', `
      ${acceptanceObservationHold}
      ${findProof("{ toolName: 'bash', batchId: '{{batchId}}' }", 'TC-SIDE-PROOF')}
      const batch = await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [ref] }] })
      if (batch.status !== 'accepted') throw new Error('The batch did not pass')
      ${integration}
      return 'TC-MIXED-INTEGRATION-READY'
    `, { batchId: 'Batch: (batch_[A-Za-z0-9_-]+)' }),
    // End the post-acceptance turn so the browser can observe the real state in
    // which every effective task is accepted but the user task is still active.
    { whenContains: 'TC-MIXED-INTEGRATION-READY', text: 'TC-MIXED-BATCH-ACCEPTED-TURN-END' },
    ptc('TC-MIXED-CONTINUE-GLOBAL', `
      ${findProof("{ toolName: 'bash', sourceRole: 'lead' }", 'TC-INTEGRATION-PROOF')}
      const result = await tools.collab_global_accept({ planRevision: 2, verdict: 'pass',
        criteriaResults: [{ criterionId: 'G1', result: 'pass', evidenceRefs: [ref] }], summary: 'Verified both real files together' })
      if (result.status !== 'accepted') throw new Error('The global acceptance did not pass')
      await tools.collab_task_complete({ summary: 'Delivered the verified mixed plan' })
      return 'TC-MIXED-FINAL-READY'
    `),
    { whenContains: 'TC-MIXED-FINAL-READY', text: 'TC-MIXED-DELIVERED: the dependent mixed plan passed integrated verification.' },
  ]
}

/** Cross-check the UI against SQLite, the native transcript and provider requests. */
export function verifyTargeted({ name, ui, ui2, domain, sessions, sidekicks, capture, marker, workspace, check }) {
  const lead = sessions.find(session => session.id === ui.panelFinal?.lead)
  const sidekick = sessions.find(session => session.id === sidekicks[0]?.id)
  const requests = capture.filter(entry => entry.purpose === null || entry.purpose === undefined)
  const participantSessions = sessions.filter(session => session.id === lead?.id || session.id === sidekick?.id)
  const incidentalSessions = sessions.filter(session => session.id !== lead?.id && session.id !== sidekick?.id)
  check(participantSessions.length === 2 && sidekicks.length === 1 && lead !== undefined && sidekicks[0]?.parent === lead.id,
    'one Lead and its original Sidekick account for the entire collaboration run', JSON.stringify(sessions.map(session => session.id)))
  check(incidentalSessions.every(session => session.events[0]?.parentSession === undefined &&
      session.events.every(event => event.type !== 'user/message' && event.type !== 'turn/start' && event.type !== 'plugin:fusion/projection')),
    'a client-materialized blank Hero Session remains uninitialized, parentless and inert', JSON.stringify(incidentalSessions.map(session => ({ id: session.id, events: session.events.map(event => event.type) }))))
  check(requests.every(entry => entry.sessionId === lead?.id || entry.sessionId === sidekick?.id),
    'the scripted requests belong to the same two native Sessions', JSON.stringify(requests.map(entry => entry.sessionId)))
  const collab = domain?.collaboration[0]
  if (name === 'tc-pause') {
    // DEC-B3-05/10 supersession: the current product renders no regular Pause or
    // Resume control. A trusted `/fusion pause` / `/fusion resume` drives the same
    // durable control transaction, and the current user-visible contract is the
    // Fusion Status Dock, the independent Global Stop and the native Composer.
    check(ui.panelPending?.phase === 'waiting-approval' && ui.panelPending?.statusDock === true &&
      typeof ui.panelPending?.status === 'string' && ui.panelPending.status.length > 0 &&
      ui.panelPending?.composer === true,
    'the Fusion Status Dock and native Composer are present during the live Sidekick wait',
    JSON.stringify({ phase: ui.panelPending?.phase, statusDock: ui.panelPending?.statusDock, status: ui.panelPending?.status, composer: ui.panelPending?.composer }))
    check(ui.panelPending?.pauseResumeControls === 0,
      'no regular Pause or Resume user control is rendered', String(ui.panelPending?.pauseResumeControls))
    check(ui.panelPending?.stop !== null && ui.panelPending?.stop !== undefined && ui.panelPending?.stop?.disabled === false,
      'the independent Fusion Global Stop is available while the approval is held', JSON.stringify(ui.panelPending?.stop))
    check(ui.paused?.phase === 'paused' && ui.paused?.approvals === 0 && ui.paused?.statusDock === true &&
      ui.paused?.composer === true,
    'the trusted Pause withdraws the held approval and keeps the Status Dock and Composer',
    JSON.stringify({ phase: ui.paused?.phase, approvals: ui.paused?.approvals, statusDock: ui.paused?.statusDock, composer: ui.paused?.composer }))
    check(ui.paused?.pauseResumeControls === 0,
      'the paused generation exposes no regular Pause or Resume user control', String(ui.paused?.pauseResumeControls))
    check(ui.captureBeforePause === ui.captureBeforeResume && ui.captureAfterAction > ui.captureBeforeResume,
      'Pause issues no model request and Resume continues the collaboration',
      JSON.stringify([ui.captureBeforePause, ui.captureBeforeResume, ui.captureAfterAction]))
    check(collab?.pause_requested === 0 && collab.stop_requested === 0 && collab.convergence === 'settled' &&
      domain.audit.filter(row => row.event_type === 'collaboration.paused').length === 1,
    'the durable Pause occurred once and ended in legal convergence')
    check(domain?.commands.filter(row => row.kind === 'pause').length === 1 && domain.commands.filter(row => row.kind === 'resume').length === 1,
      'exactly one Pause and one Resume were journaled')
    check(domain?.approvals.length === 1 && domain.approvals[0].state === 'cancelled' && !existsSync(marker),
      'the native approval was withdrawn and its marker operation never ran')
    const activations = domain?.activations ?? []
    check(activations.length === 2 && activations.every(row => row.native_session_id === sidekick?.id) &&
      new Set(activations.map(row => row.batch_id)).size === 1 && activations.some(row => row.strategy === 'resume' && row.state === 'delivered'),
    'Resume continues the original batch and Sidekick in one additional activation')
    check(lead !== undefined && requests.filter(row => row.sessionId === lead.id && row.text.includes('The user resumed the paused Fusion collaboration'))
      .length > 0 && requests.filter(row => row.sessionId === sidekick?.id).length === 2,
    'the delivered Resume reaches the real provider and the original Sidekick continues exactly once')
    check(domain?.acceptances.filter(row => row.verdict === 'pass').length === 2 && collab?.active_user_task_id === null,
      'the resumed work completed independent batch and global acceptance and final delivery')
    const interrupts = domain?.handoffs.filter(row => row.kind === 'interrupt') ?? []
    const delivered = interrupts[0]
    const effects = domain?.effects.filter(row => row.effect_type === 'interrupt') ?? []
    check(interrupts.length === 1 && delivered.phase === 'delivered' && effects.length === 1 &&
      effects[0].handoff_id === delivered.handoff_id && effects[0].state === 'confirmed',
    'one durable Interrupt and one confirmed native Effect share the delivery identity')
    const matches = cards => cards.filter(card => card.kind === 'interrupt' && card.phase === 'delivered' && card.id === delivered?.handoff_id)
    const events = lead?.events.filter(event => event.type === 'plugin:fusion/handoff' && event.data?.kind === 'interrupt') ?? []
    check(matches(ui.handoffCards ?? []).length === 1 && matches(ui.handoffCardsAfterRefresh ?? []).length === 1 &&
      events.filter(event => event.data?.handoffId === delivered?.handoff_id && event.data?.phase === 'delivered').length === 1,
    'the delivered Interrupt has one native event and one matching packed card before and after refresh', JSON.stringify(events.map(event => ({ seq: event.seq, data: event.data }))))
    return
  }
  if (name === 'tc-incomplete-approval') {
    const view = ui.nativeApproval
    const record = domain?.approvals.find(row => row.approval_id === view?.id)
    check(view?.complete === 'false' && Boolean(view.incomplete) && view.allow === false && view.deny === true && view.stop === true,
      'the real Client visibly limits the incomplete operation to Deny and Stop', JSON.stringify(view))
    check(ui.afterRefusedAllow?.id === view?.id && ui.afterRefusedAllow?.deny === true &&
      ui.markerAfterRefusedAllow === false && ui.captureBeforeRefusedAllow === ui.captureAfterRefusedAllow,
    'the trusted completeness refusal preserves the same pending approval and causes no execution')
    const gating = ui.connectionGating
    check(gating?.available === true && gating.offlinePanel?.offline === true && gating.offlinePanel?.approvalDecidable === 'false',
      'the disconnected incomplete approval is visibly a stale non-decidable snapshot', JSON.stringify({ available: gating?.available, offline: gating?.offlinePanel }))
    check(typeof gating?.offlinePanel?.offlineNotice?.text === 'string' && /连接已断开|Disconnected/u.test(gating.offlinePanel.offlineNotice.text),
      'the disconnected approval state carries visible offline feedback', JSON.stringify({ notice: gating?.offlinePanel?.offlineNotice, body: String(gating?.offlineBody ?? '').slice(0, 160) }))
    check(gating?.onlinePanel?.offline === false && gating.onlinePanel?.approvalDecidable === 'true' && ui.afterReconnectIncomplete?.deny === true,
      'the real reconnect restores the same deny-only approval without an approval write', JSON.stringify({ online: gating?.onlinePanel, approval: ui.afterReconnectIncomplete }))
    check(gating?.captureBefore === gating?.captureAfter, 'the incomplete-approval transport interruption and reconnect issue no model request', String(gating?.captureBefore) + ' -> ' + String(gating?.captureAfter))
    check(record?.state === 'denied' && record.tool_name === 'bash' && !existsSync(marker),
    'the actual bash occurrence was denied without executing the marker write')
    const rawCall = sidekick?.events.find(event => event.type === 'tool/ptc-dispatch-start' && event.data?.name === 'bash' &&
      String(event.data?.subCallId) === String(record?.call_id))
    const args = typeof rawCall?.data?.arguments === 'string' ? JSON.parse(rawCall.data.arguments) : rawCall?.data?.arguments
    const commandLabel = 'Command: '
    const commandFact = record?.operation_summary?.split('\n').find(line => line.startsWith(commandLabel))
    const visibleParts = commandFact?.slice(commandLabel.length).split(' … ')
    // This synthetic command is single-line and uses literal backslashes. The
    // approval renderer escapes those and keeps both ends when it clips a fact.
    const escapedCommand = typeof args?.command === 'string' ? args.command.replaceAll('\\', '\\\\') : ''
    check(typeof args?.command === 'string' && Buffer.byteLength(args.command, 'utf8') > 2400 && escapedCommand.includes('TC-UNAUTHORIZED') &&
      visibleParts?.length === 2 && visibleParts.every(Boolean) &&
      escapedCommand.startsWith(visibleParts[0]) && escapedCommand.endsWith(visibleParts[1]) &&
      view?.operation?.split('\n').includes(commandFact),
    'the same bounded command from the long native call appears in the durable summary and on the card', String(rawCall?.seq))
    check(domain?.commands.filter(row => row.kind === 'approval-decision').length === 1 &&
      lead?.events.some(event => event.type === 'command/run' && event.data?.source?.kind === 'user'),
    'only the legal Deny is journaled as a decision after a trusted user command refusal')
    return
  }
  if (name === 'tc-multi-approval') {
    const approvals = domain?.approvals ?? []
    const cards = ui.multiApproval?.cards ?? []
    const allowedPath = marker + '.allowed'
    const deniedPath = marker + '.denied'
    check(cards.length === 2 && new Set(cards.map(card => card.id)).size === 2,
      'two independently submitted pending Fusion approvals render as separate cards in submission order', JSON.stringify(cards))
    check(cards.every(card => card.native === true && typeof card.token === 'string' && card.token.length > 0 && card.token !== 'null'),
      'each independent card carries its own occurrence token in the native presentation', JSON.stringify(cards))
    check(cards.every(card => typeof card.operation === 'string' && card.operation.includes('TC-MULTI') || card.operation.includes('m6_approval_probe')),
      'each independent card visibly shows its own operation facts', JSON.stringify(cards.map(card => card.operation)))
    check(approvals.length === 2 && approvals.filter(row => row.state === 'allowed').length === 1 &&
      approvals.filter(row => row.state === 'denied').length === 1,
      'exactly one occurrence was allowed and exactly one was denied', JSON.stringify(approvals.map(row => ({ id: row.approval_id, state: row.state, tool: row.tool_name }))))
    check(existsSync(allowedPath) && readFileSync(allowedPath, 'utf8').trim() === 'M6-APPROVAL-ALLOWED',
      'the allowed operation produced its real effect exactly once', allowedPath)
    check(!existsSync(deniedPath), 'the denied operation produced no real effect', deniedPath)
    const decisions = domain?.commands.filter(row => row.kind === 'approval-decision') ?? []
    check(decisions.length >= 2 && decisions.filter(row => row.state === 'accepted').length === 2,
      'exactly two approval decisions were accepted, one per occurrence', JSON.stringify(decisions.map(row => ({ state: row.state, message: row.message }))))
    check(ui.multiApproval?.staleCommandSent === true && decisions.length === 2 &&
      typeof ui.multiApproval?.staleBody === 'string' && (ui.multiApproval.staleBody.includes('no pending approval') || ui.multiApproval.staleBody.includes('the approval was already decided')),
      'a stale contradicting decision is visibly refused and journals no additional accepted decision', JSON.stringify({ decisions: decisions.map(row => ({ state: row.state, message: row.message })), staleBody: ui.multiApproval?.staleBody?.slice(-500) }))
    check((domain?.effects ?? []).length === 0 || (domain?.effects ?? []).every(row => row.effect_type !== 'bash'),
      'no duplicate tool effect is journaled beyond the native tool execution', JSON.stringify(domain?.effects))
    return
  }
  const rows = domain?.conclusions ?? []
  check(rows.length === 3 && rows.map(row => row.kind).join(',') === 'task,batch,global' &&
    rows.every(row => row.verdict === 'pass' && row.source_session_id === lead?.id &&
      row.user_task_id === domain?.userTasks[0]?.user_task_id) &&
    rows.find(row => row.kind === 'task')?.plan_revision === 1 &&
    rows.find(row => row.kind === 'batch')?.plan_revision === 2 &&
    rows.find(row => row.kind === 'global')?.plan_revision === 2,
  'three independent Lead conclusions exist for the mixed plan in business order at their legal revisions')
  const markers = { task: ['TC-LEAD-PROOF', 'lead'], batch: ['TC-SIDE-PROOF', 'sidekick'], global: ['TC-INTEGRATION-PROOF', 'lead'] }
  for (const [kind, [needle, role]] of Object.entries(markers)) {
    const conclusion = rows.find(row => row.kind === kind)
    const refs = conclusion === undefined ? [] : JSON.parse(conclusion.criteria_json).flatMap(criterion => criterion.evidenceRefs)
    const proof = domain?.evidence.find(row => refs.some(ref => ref.endsWith('~' + row.evidence_id)))
    check(proof !== undefined && proof.tool_name === 'bash' && proof.causal_verified === 1 &&
      proof.source_role === role && proof.native_session_id === (role === 'lead' ? lead?.id : sidekick?.id) &&
      proof.user_task_id === conclusion?.user_task_id && String(proof.result_json).includes(needle),
    kind + ' acceptance cites the expected causal, role-owned native result', JSON.stringify(refs))
  }
  const tasks = domain?.planTasks ?? []
  check(tasks.length === 3 && tasks.filter(row => row.status === 'accepted').length === 2 &&
    tasks.find(row => row.plan_task_id === 'C')?.status === 'superseded' &&
    tasks.find(row => row.plan_task_id === 'A')?.assignee === 'lead' &&
    tasks.find(row => row.plan_task_id === 'B')?.assignee === 'sidekick' &&
    tasks.find(row => row.plan_task_id === 'B')?.depends_on_json === '["A"]',
  'the durable rows are the accepted Lead/Sidekick tasks plus the legally superseded revision task', JSON.stringify(tasks.map(row => ({ id: row.plan_task_id, status: row.status }))))
  check(ui.planInitial?.total === 3 && ui.planInitial.revision === 1 && ui.planInitial.accepted === 0,
    'the initial browser plan shows all three tasks at revision one', JSON.stringify(ui.planInitial))
  check(ui.planAfterRevision?.accepted === 1 && ui.planAfterRevision.total === 2 && ui.planAfterRevision.revision === 2,
    'the legal revision shrinks the effective denominator while preserving the accepted Lead task', JSON.stringify(ui.planAfterRevision))
  const implementedOpen = ui.planImplementedProbe?.open
  check(implementedOpen?.accepted === 1 && implementedOpen.total === 2 &&
    implementedOpen.tasks?.some(task => task.id === 'B' && task.status === 'implemented'),
    'an implemented but unaccepted task is visible without entering the accepted numerator', JSON.stringify(implementedOpen))
  check(ui.planImplementedProbe?.captureBefore === ui.planImplementedProbe?.captureAfter,
    'expanding and collapsing the implemented plan state issues no model request', String(ui.planImplementedProbe?.captureBefore) + ' -> ' + String(ui.planImplementedProbe?.captureAfter))
  check(ui.planGlobalPending?.accepted === 2 && ui.planGlobalPending.total === 2 &&
    String(ui.planGlobalPending.text).includes('所有任务已验收，整体验收仍待完成'),
    'global-acceptance-pending appears only when every effective task is accepted and the user task remains active', JSON.stringify(ui.planGlobalPending))
  check(typeof ui.planAfterCompletion === 'string' && !ui.planAfterCompletion.includes('所有任务已验收，整体验收仍待完成'),
    'completing the user task removes the global-acceptance-pending text', String(ui.planAfterCompletion).slice(0, 300))
  check(ui.panelFinal?.plan?.accepted === 2 && ui.panelFinal.plan.total === 2 && ui.panelFinal.plan.revision === 2 &&
    ui.panelAfterRefresh?.plan?.accepted === 2 && ui.panelAfterRefresh.plan.total === 2 && ui.panelAfterRefresh.plan.revision === 2,
  'the live and reloaded Plan projections each display the two qualified tasks at revision two')
  check(ui2?.planAfterRestart?.accepted === 2 && ui2.planAfterRestart.total === 2 && ui2.planAfterRestart.revision === 2,
    'a real Host restart preserves the revised Plan counts without double-counting or regressing the revision', JSON.stringify(ui2?.planAfterRestart))
  // The plan panel is a read-only surface: collapsed by default, exactly one
  // toggle control, no input elements, and expanding it issues no request.
  const panel = ui.planPanel
  check(panel?.initial?.expanded === 'false', 'the Global Plan panel is collapsed by default', JSON.stringify(panel?.initial))
  check(panel?.initial?.inputs === 0, 'the Global Plan panel contains no input, textarea or select', JSON.stringify(panel?.initial?.inputs))
  check(Array.isArray(panel?.initial?.buttons) && panel.initial.buttons.length === 1 && panel.initial.buttons[0] === 'toggle-plan', 'the Global Plan panel offers no control beside the expand toggle', JSON.stringify(panel?.initial?.buttons))
  check(panel?.toggledOpen === true && panel?.open?.expanded === 'true' && Array.isArray(panel?.open?.tasks) && panel.open.tasks.length === 2
    && panel.open.tasks.every(task => task.status === 'accepted'), 'a trusted toggle expands the two accepted plan tasks', JSON.stringify(panel?.open))
  check(panel?.toggledClosed === true && panel?.closed === 'false', 'a second trusted toggle collapses the panel again', JSON.stringify(panel?.closed))
  check(panel?.captureBefore === panel?.captureAfter, 'expanding and collapsing the plan panel issues no model request', String(panel?.captureBefore) + ' -> ' + String(panel?.captureAfter))
  const coexistence = ui.todoCoexistence
  check(coexistence?.initial?.todoPresent === true && coexistence.initial.planPresent === true && coexistence.initial.order === 'todo-before-plan',
    'the real native Todo dock and Fusion Global Plan dock render together in slot order', JSON.stringify(coexistence?.initial))
  check(coexistence?.initial?.planAccepted === 2 && coexistence.initial.planTotal === 2 && coexistence.initial.planInputs === 0 && coexistence.initial.todoInputs === 0,
    'the coexisting docks keep independent authoritative counts and stay read-only', JSON.stringify(coexistence?.initial))
  check(coexistence?.afterTodoOpen?.todoExpanded === 'true' && coexistence.afterTodoOpen.todoItems.length === E2E_TODOS.length &&
    coexistence.afterTodoOpen.todoItems.every((item, index) => item.text.includes(E2E_TODOS[index].content) && item.status === E2E_TODOS[index].status) &&
    coexistence.afterTodoOpen.planExpanded === coexistence.initial.planExpanded,
    'opening the native Todo dock shows only its own items and does not alter the Fusion Plan fold', JSON.stringify(coexistence?.afterTodoOpen))
  check(coexistence?.afterTodoClose?.todoExpanded === 'false' && coexistence.afterPlanOpen?.planExpanded === 'true' &&
    coexistence.afterPlanOpen.todoExpanded === 'false' && coexistence.afterPlanClose?.planExpanded === 'false',
    'the native Todo and Fusion Plan folds are independent in both directions', JSON.stringify({ todoClosed: coexistence?.afterTodoClose, planOpen: coexistence?.afterPlanOpen, planClosed: coexistence?.afterPlanClose }))
  check(coexistence?.captureBefore === coexistence?.captureAfter,
    'the native Todo command and both dock fold round-trips issue no model request', String(coexistence?.captureBefore) + ' -> ' + String(coexistence?.captureAfter))
  const todoEvents = lead?.events.filter(event => event.type === 'todo/write') ?? []
  const expectedTodos = E2E_TODOS.map(todo => ({ content: todo.content, status: todo.status }))
  check(todoEvents.length === 1 && JSON.stringify(todoEvents[0]?.data?.todos) === JSON.stringify(expectedTodos) &&
    expectedTodos.every(todo => !todo.content.includes('Create the verified input') && !todo.content.includes('Use the Lead input')),
    'the native todo store contains only the independent harness todo write, never the Fusion plan', JSON.stringify(todoEvents.map(event => event.data)))
  check((lead?.events.filter(event => event.type === 'tool/call' && String(event.data?.name) === 'todo_write') ?? []).length === 0 &&
    capture.every(entry => !entry.text.includes('tools.todo_write')),
    'the Fusion Lead never received or called a native todo_write tool binding', JSON.stringify(todoEvents.length))
  const leadFile = join(workspace, 'tc-lead.txt')
  const sideFile = join(workspace, 'tc-sidekick.txt')
  check(existsSync(leadFile) && readFileSync(leadFile, 'utf8') === 'lead-input\n' &&
    existsSync(sideFile) && readFileSync(sideFile, 'utf8') === 'sidekick-output\n',
  'the independent workspace oracle finds both expected real files')
  check(domain?.activations.length === 1 && collab?.active_user_task_id === null &&
    domain.audit.filter(row => row.event_type === 'user-task.completed').length === 1,
  'final delivery closes the mixed UserTask after one Sidekick activation')
}
