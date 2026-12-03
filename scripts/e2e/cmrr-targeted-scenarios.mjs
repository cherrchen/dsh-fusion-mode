/** Scripted model steps for the representative CMRR-CC-TC Packed scenarios. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPauseScript, FINAL_TEXT, TASK_TEXT } from './m6-scenario.mjs'

export const TC_SCENARIOS = ['tc-pause', 'tc-incomplete-approval', 'tc-mixed-plan']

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
  return [
    ptc('TC-MIXED-TASK', `
      await tools.collab_plan_set({
        objective: 'Integrate both real workspace outputs',
        constraints: [],
        criteria: [{ criterionId: 'G1', description: 'Both files have the expected integrated values', required: true, evidenceRequired: true }],
        tasks: [
          { taskId: 'A', title: 'Create the verified input', description: 'Write the Lead input', assignee: 'lead', dependsOn: [],
            criteria: [{ criterionId: 'L1', description: 'The Lead input was written', required: true, evidenceRequired: true }] },
          { taskId: 'B', title: 'Use the Lead input', description: 'Write the dependent result', assignee: 'sidekick', dependsOn: ['A'], criteria: [] }
        ]
      })
      await tools.collab_task_progress({ taskId: 'A', status: 'running' })
      ${leadWork}
      await tools.collab_task_progress({ taskId: 'A', status: 'implemented' })
      return 'TC-MIXED-LEAD-READY'
    `),
    ptc('TC-MIXED-LEAD-READY', `
      ${findProof("{ toolName: 'bash', sourceRole: 'lead' }", 'TC-LEAD-PROOF')}
      const result = await tools.collab_task_accept({ taskId: 'A', planRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'L1', result: 'pass', evidenceRefs: [ref] }] })
      if (result.status !== 'accepted') throw new Error('The independent Lead acceptance did not pass')
      const batch = await tools.collab_batch_define({ planRevision: 1, taskIds: ['B'], objective: 'Produce the dependent result',
        criteria: [{ criterionId: 'B1', description: 'B verified the input and produced its output', required: true, evidenceRequired: true }] })
      return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'TC-MIXED-BATCH' })
    `),
    ptc('TC-MIXED-BATCH', `
      ${sidekickWork}
      await tools.collab_task_progress({ taskId: 'B', status: 'implemented', expectedBatchRevision: 1 })
      return await tools.collab_handoff({ kind: 'complete', message: 'TC-MIXED-SIDE-READY' })
    `),
    ptc('TC-MIXED-SIDE-READY', `
      ${findProof("{ toolName: 'bash', batchId: '{{batchId}}' }", 'TC-SIDE-PROOF')}
      const batch = await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [ref] }] })
      if (batch.status !== 'accepted') throw new Error('The batch did not pass')
      ${integration}
      return 'TC-MIXED-INTEGRATION-READY'
    `, { batchId: 'Batch: (batch_[A-Za-z0-9_-]+)' }),
    ptc('TC-MIXED-INTEGRATION-READY', `
      ${findProof("{ toolName: 'bash', sourceRole: 'lead' }", 'TC-INTEGRATION-PROOF')}
      const result = await tools.collab_global_accept({ planRevision: 1, verdict: 'pass',
        criteriaResults: [{ criterionId: 'G1', result: 'pass', evidenceRefs: [ref] }], summary: 'Verified both real files together' })
      if (result.status !== 'accepted') throw new Error('The global acceptance did not pass')
      await tools.collab_task_complete({ summary: 'Delivered the verified mixed plan' })
      return 'TC-MIXED-FINAL-READY'
    `),
    { whenContains: 'TC-MIXED-FINAL-READY', text: 'TC-MIXED-DELIVERED: the dependent mixed plan passed integrated verification.' },
  ]
}

/** Cross-check the UI against SQLite, the native transcript and provider requests. */
export function verifyTargeted({ name, ui, domain, sessions, sidekicks, capture, marker, workspace, check }) {
  const lead = sessions.find(session => session.id === ui.panelFinal?.lead)
  const sidekick = sessions.find(session => session.id === sidekicks[0]?.id)
  const requests = capture.filter(entry => entry.purpose === null || entry.purpose === undefined)
  check(sessions.length === 2 && sidekicks.length === 1 && lead !== undefined && sidekicks[0]?.parent === lead.id,
    'one Lead and its original Sidekick account for the entire run', JSON.stringify(sessions.map(session => session.id)))
  check(requests.every(entry => entry.sessionId === lead?.id || entry.sessionId === sidekick?.id),
    'the scripted requests belong to the same two native Sessions', JSON.stringify(requests.map(entry => entry.sessionId)))
  const collab = domain?.collaboration[0]
  if (name === 'tc-pause') {
    check(ui.panelPending?.phase === 'waiting-approval' && ui.panelPending?.controls?.pause?.disabled === false &&
      ui.panelPending?.controls?.resume === null, 'Pause is available during the live Sidekick wait and Resume is absent')
    check(ui.paused?.phase === 'paused' && ui.paused?.approvals === 0 && ui.paused?.controls?.resume?.disabled === false &&
      ui.paused?.controls?.pause === null, 'Pause removes the held approval and exposes Resume after convergence')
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
  const rows = domain?.conclusions ?? []
  check(rows.length === 3 && rows.map(row => row.kind).join(',') === 'task,batch,global' &&
    rows.every(row => row.verdict === 'pass' && row.plan_revision === 1 && row.source_session_id === lead?.id &&
      row.user_task_id === domain?.userTasks[0]?.user_task_id),
  'three independent Lead conclusions exist for the mixed plan in business order')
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
  check(tasks.length === 2 && tasks.every(row => row.status === 'accepted') && tasks[0].assignee === 'lead' &&
    tasks[1].assignee === 'sidekick' && tasks[1].depends_on_json === '["A"]',
  'the durable rows are the accepted Lead task and its dependent Sidekick task')
  check(ui.panelFinal?.plan?.accepted === 2 && ui.panelFinal.plan.total === 2 &&
    ui.panelAfterRefresh?.plan?.accepted === 2 && ui.panelAfterRefresh.plan.total === 2,
  'the live and reloaded Plan projections each display the two qualified tasks')
  const leadFile = join(workspace, 'tc-lead.txt')
  const sideFile = join(workspace, 'tc-sidekick.txt')
  check(existsSync(leadFile) && readFileSync(leadFile, 'utf8') === 'lead-input\n' &&
    existsSync(sideFile) && readFileSync(sideFile, 'utf8') === 'sidekick-output\n',
  'the independent workspace oracle finds both expected real files')
  check(domain?.activations.length === 1 && collab?.active_user_task_id === null &&
    domain.audit.filter(row => row.event_type === 'user-task.completed').length === 1,
  'final delivery closes the mixed UserTask after one Sidekick activation')
}
