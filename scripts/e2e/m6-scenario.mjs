/**
 * Shared M6 real-Host scenario: user control and Sidekick independent approval.
 *
 * Only the model provider is scripted. The Sidekick's privileged operation is a
 * real tool (`m6_approval_probe`) whose `tools/pre-execute` hook asks the real
 * native ApprovalService; the user decision arrives through the real `/fusion`
 * control command, so the marker on disk proves who actually authorized it.
 *
 * @module scripts/e2e/m6-scenario
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** User task text the browser types. */
export const TASK_TEXT = 'M6-TASK-ALLOW: write the approval marker through a governed tool and finish the batch.'

/** Text the browser waits for after the final Lead turn. */
export const FINAL_TEXT = 'M6-LEAD-FINAL: the governed marker was written after an explicit user approval.'

/** Marker the probe tool writes once the native approval is granted. */
export const ALLOW_MARKER = 'M6-APPROVAL-ALLOWED'

/** Tool name the approval probe registers. */
export const PROBE_TOOL = 'm6_approval_probe'

/**
 * Prepare the workspace and the marker directory.
 * @param home - isolated DSH home of this run.
 * @param workspace - workspace root the Host sessions run in.
 * @returns absolute path of the marker file the probe writes.
 */
export function prepareWorkspace(home, workspace) {
  mkdirSync(join(home, 'markers'), { recursive: true })
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'README.md'), 'M6 approval scenario workspace\n')
  const marker = join(home, 'markers', 'allow.txt')
  writeFileSync(join(home, 'marker-path.txt'), marker)
  return marker
}

/** One scripted provider entry. */
function entry(whenContains, code, capture) {
  return {
    whenContains,
    ...capture === undefined ? {} : { capture },
    tool: { name: 'run_code', args: { code, description: 'M6 real-Host scenario step' } },
  }
}

/**
 * Build the scripted provider steps of the Stop scenario.
 *
 * The Sidekick blocks on a real approval; the user never decides it, and instead
 * stops the whole collaboration domain. The probe must never write its marker.
 * @param markerPath - absolute marker path the probe would write.
 * @returns script entries in flow order.
 */
export function buildStopScript(markerPath) {
  const planAndDelegate = buildScript(markerPath)[0]
  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 stop scenario',",
    '})',
    'return { result }',
  ].join('\n')
  return [planAndDelegate, entry('Execute the delegated batch now', probe), { whenContains: 'STOP-UNREACHED', text: 'unreachable' }]
}

/**
 * Build the scripted provider steps.
 * @param markerPath - absolute marker path inside the probe's granted scope.
 * @returns script entries in flow order.
 */
/**
 * Build the scripted provider steps of the deny scenario.
 *
 * The Sidekick blocks on a real approval; the user denies it, the native layer
 * rejects the governed operation, and the Sidekick reports the denial and
 * finishes the batch. The marker must never exist.
 * @param markerPath - absolute marker path the probe would write.
 * @returns script entries in flow order.
 */
export function buildDenyScript(markerPath) {
  const planAndDelegate = buildScript(markerPath)[0]
  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 deny scenario',",
    '})',
    'return { result }',
  ].join('\n')
  const complete = [
    "return await tools.collab_handoff({ kind: 'complete', message: 'M6-SIDEKICK-DENIED: the governed operation was denied and skipped' })",
  ].join('\n')
  return [
    planAndDelegate,
    entry('Execute the delegated batch now', probe),
    entry(PROBE_TOOL, complete),
    { whenContains: 'M6-SIDEKICK-DENIED', text: 'M6-LEAD-DENY-FINAL: the governed operation was denied; no marker was written.' },
  ]
}

/**
 * Build the scripted provider steps of the steering scenario.
 *
 * The Sidekick blocks on a real approval; the user never decides it, and instead
 * sends a natural-language correction while the batch is running. The correction
 * withdraws that generation, the Lead returns control into the SAME batch, the
 * original Sidekick resumes and completes, and only then is the batch accepted.
 * @param markerPath - absolute marker path the probe would write.
 * @returns script entries in flow order.
 */
export function buildSteerScript(markerPath) {
  const planAndDelegate = buildScript(markerPath)[0]
  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 steering scenario',",
    '})',
    'return { result }',
  ].join('\n')
  const resume = [
    "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '{{batchId}}', message: 'M6-CORRECTION-APPLIED: continue with the corrected approach' })",
  ].join('\n')
  const complete = [
    "const progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 2, note: 'corrected approach implemented' })",
    "return await tools.collab_handoff({ kind: 'complete', message: 'M6-CORRECTED: the batch closed after the user correction' })",
  ].join('\n')
  const accept = [
    "const accepted = await tools.collab_batch_accept({",
    "  batchId: '{{batchId}}',",
    '  expectedBatchRevision: 1,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the corrected approach closed the batch after the user correction' }],",
    "})",
    "return { accepted, marker: 'M6-STEER-ACCEPT-OK' }",
  ].join('\n')
  return [
    planAndDelegate,
    entry('Execute the delegated batch now', probe),
    entry('M6-CORRECTION', resume, { batchId: '(batch_[A-Za-z0-9_-]+)' }),
    { whenContains: 'handoffId', text: 'handoff accepted; the corrected batch resumes.' },
    { tool: { name: 'run_code', args: { code: complete, description: 'M6 steering resumed sidekick' } } },
    {
      capture: { batchId: '(batch_[A-Za-z0-9_-]+)' },
      tool: { name: 'run_code', args: { code: accept, description: 'M6 steering lead acceptance' } },
    },
    { text: 'M6-LEAD-STEER-FINAL: the user correction was applied inside the same batch.' },
  ]
}

/**
 * Build the scripted provider steps of the Pause/Resume scenario.
 *
 * The Sidekick blocks on a real approval; the user pauses the whole domain,
 * denies the operation by withdrawing it, resumes, and the domain returns to a
 * legal Lead generation without replaying anything.
 * @param markerPath - absolute marker path the probe would write.
 * @returns script entries in flow order.
 */
export function buildPauseScript(markerPath) {
  const planAndDelegate = buildScript(markerPath)[0]
  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 pause scenario',",
    '})',
    'return { result }',
  ].join('\n')
  const resumeDecision = [
    "const handoff = await tools.collab_handoff({ kind: 'rework', batchId: '{{batchId}}', message: 'M6-RESUMED-BATCH: continue the same interrupted batch without replaying the withdrawn approval' })",
    'return { handoff }',
  ].join('\n')
  const resumedWork = [
    "const probe = await tools.bash({ command: \"printf 'M6-RESUMED-WORK\\\\n'\", description: 'Run post-resume legal probe' })",
    "const progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1, note: 'post-resume legal work completed' })",
    "const handoff = await tools.collab_handoff({ kind: 'complete', message: 'M6-SIDEKICK-DONE: post-resume legal work completed', continuation: 'M6-CONTINUATION: the post-resume probe is the only new operation' })",
    'return { probe, progress, handoff }',
  ].join('\n')
  const accept = [
    "const accepted = await tools.collab_batch_accept({",
    "  batchId: '{{batchId}}',",
    '  expectedBatchRevision: 1,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the same batch resumed legally after the pause and performed a new observable operation' }],",
    "})",
    "return { accepted, marker: 'M6-ACCEPT-OK' }",
  ].join('\n')
  const globalAccept = [
    'const plan = await tools.collab_plan_get({})',
    "const ok = await tools.collab_global_accept({",
    '  planRevision: plan.plan.revision,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the interrupted batch recovered through a new legal generation' }],",
    "  summary: 'M6 pause recovery delivered',",
    '})',
    "await tools.collab_task_complete({ summary: 'M6 pause recovery delivered' })",
    'return { ok }',
  ].join('\n')
  return [
    planAndDelegate,
    entry('Execute the delegated batch now', probe),
    entry('The user resumed the paused Fusion collaboration', resumeDecision, { batchId: 'Batch (batch_[A-Za-z0-9_-]+)' }),
    entry('M6-RESUMED-BATCH', resumedWork),
    entry('M6-SIDEKICK-DONE', accept, { batchId: 'batchId[^A-Za-z0-9_-]+([A-Za-z0-9_-]+)' }),
    entry('M6-ACCEPT-OK', globalAccept),
    { whenContains: 'M6-ACCEPT-OK', text: FINAL_TEXT },
  ]
}

/**
 * Build the scripted provider steps of the Stop-during-active-work scenario.
 *
 * The Sidekick is executing a slow real tool when the user stops the domain; the
 * tool must never reach its side effect.
 * @param markerPath - absolute marker path the slow probe would write.
 * @returns script entries in flow order.
 */
export function buildStopActiveScript(markerPath) {
  const planAndDelegate = buildScript(markerPath)[0]
  const slow = [
    'const result = await tools.m6_slow_probe({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    '  ms: 20000,',
    '})',
    'return { result }',
  ].join('\n')
  return [planAndDelegate, entry('Execute the delegated batch now', slow), { text: 'slow work was cancelled before it wrote' }]
}

/**
 * Build the scripted provider steps of the abandon-and-replace scenario.
 *
 * A user correction abandons the interrupted batch; the Lead defines a
 * replacement batch and delegates it to a NEW Sidekick, which finishes it and
 * gets formally accepted. The old batch is terminal and never reused.
 * @param markerPath - absolute marker path the first attempt's probe would write.
 * @returns script entries in flow order.
 */
export function buildAbandonScript(markerPath) {
  const planAndDelegate = [
    "const plan = await tools.collab_plan_set({",
    "  objective: 'deliver through a replacement batch after a correction',",
    "  constraints: ['the abandoned batch is never reused'],",
    "  criteria: [{ criterionId: 'C1', description: 'the replacement batch delivered', required: true, evidenceRequired: false }],",
    '  tasks: [{ taskId: "T1", title: "first attempt", description: "first attempt", assignee: "sidekick", dependsOn: [], criteria: [] },',
    '          { taskId: "T2", title: "replacement", description: "replacement attempt", assignee: "sidekick", dependsOn: [], criteria: [] }],',
    "  reason: 'abandon replacement scenario',",
    '})',
    'const batch1 = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T1'],",
    "  objective: 'first attempt before the correction',",
    "  criteria: [{ criterionId: 'B1', description: 'the first attempt delivered', required: true, evidenceRequired: false }],",
    "  reason: 'first attempt',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch1.batchId, message: "M6-FIRST-ATTEMPT: run the first batch" })',
    'return { plan, batch1, handoff }',
  ].join('\n')
  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 abandon scenario',",
    '})',
    'return { result }',
  ].join('\n')
  const replace = [
    "const abandoned = await tools.collab_batch_abandon({ batchId: '{{batchId}}', reason: 'the user corrected the approach' })",
    'const plan = await tools.collab_plan_set({',
    '  expectedRevision: 1,',
    "  objective: 'deliver through a replacement batch after a correction',",
    "  constraints: ['the abandoned batch is never reused'],",
    "  criteria: [{ criterionId: 'C1', description: 'the replacement batch delivered', required: true, evidenceRequired: false }],",
    "  tasks: [{ taskId: 'T2', title: 'replacement', description: 'replacement attempt', assignee: 'sidekick', dependsOn: [], criteria: [] }],",
    "  reason: 'drop the abandoned first attempt and keep the replacement task',",
    '})',
    'const batch2 = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T2'],",
    "  objective: 'replacement batch after the correction',",
    "  criteria: [{ criterionId: 'B2', description: 'the replacement batch delivered', required: true, evidenceRequired: false }],",
    "  reason: 'replacement after the correction',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch2.batchId, message: "M6-REPLACEMENT: execute the replacement batch" })',
    'return { abandoned, batch2, handoff }',
  ].join('\n')
  const complete = [
    "const progress = await tools.collab_task_progress({ taskId: 'T2', status: 'implemented', expectedBatchRevision: 1, note: 'replacement implemented' })",
    "return await tools.collab_handoff({ kind: 'complete', message: 'M6-REPLACEMENT-DONE: the replacement batch was delivered' })",
  ].join('\n')
  const accept = [
    'const accepted = await tools.collab_batch_accept({',
    "  batchId: '{{batchId}}',",
    '  expectedBatchRevision: 1,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'B2', result: 'pass', explanation: 'the replacement batch delivered after the correction' }],",
    '})',
    "return { accepted, marker: 'M6-ABANDON-ACCEPT-OK' }",
  ].join('\n')
  const globalAccept = [
    'const plan = await tools.collab_plan_get({})',
    "const ok = await tools.collab_global_accept({ planRevision: plan.plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the replacement batch delivered' }], summary: 'delivered through the replacement batch' })",
    "await tools.collab_task_complete({ summary: 'delivered through the replacement batch' })",
    'return { ok }',
  ].join('\n')
  return [
    entry('M6-TASK-ALLOW', planAndDelegate),
    entry('M6-FIRST-ATTEMPT', probe),
    entry('M6-CORRECTION', replace, { batchId: '(batch_[A-Za-z0-9_-]+)' }),
    entry('M6-REPLACEMENT: execute', complete),
    entry('M6-REPLACEMENT-DONE', accept, { batchId: 'batchId[^A-Za-z0-9_-]+([A-Za-z0-9_-]+)' }),
    entry('M6-ABANDON-ACCEPT-OK', globalAccept),
    { text: 'M6-LEAD-ABANDON-FINAL: the corrected approach shipped through a replacement batch.' },
  ]
}

export function buildScript(markerPath) {
  const planAndDelegate = [
    'const plan = await tools.collab_plan_set({',
    "  objective: 'deliver the governed marker through a Sidekick approval',",
    "  constraints: ['the marker may only be written after a real user decision'],",
    "  criteria: [{ criterionId: 'C1', description: 'the governed marker was delivered', required: true, evidenceRequired: false }],",
    '  tasks: [{ taskId: "T1", title: "write the marker", description: "write the governed marker", assignee: "sidekick", dependsOn: [], criteria: [] }],',
    "  reason: 'M6 approval scenario',",
    '})',
    'const batch = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T1'],",
    "  objective: 'write the governed marker',",
    "  criteria: [{ criterionId: 'B1', description: 'the marker exists and was authorized by the user', required: true, evidenceRequired: false }],",
    "  reason: 'governed probe batch',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch.batchId, message: "write the governed marker" })',
    'return { plan, batch, handoff }',
  ].join('\n')

  const probe = [
    'const result = await tools.' + PROBE_TOOL + '({',
    '  marker: ' + JSON.stringify(markerPath) + ',',
    "  label: 'M6 approval scenario',",
    '})',
    'return { result }',
  ].join('\n')

  const complete = [
    "const progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1, note: 'marker written' })",
    "const handoff = await tools.collab_handoff({ kind: 'complete', message: 'M6-SIDEKICK-DONE: the governed marker was written after the user decision', continuation: 'M6-CONTINUATION: the approval probe is the only governed write of this batch' })",
    'return { progress, handoff }',
  ].join('\n')

  const accept = [
    "const accepted = await tools.collab_batch_accept({",
    "  batchId: '{{batchId}}',",
    '  expectedBatchRevision: 1,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the marker exists on disk and the user approved it once' }],",
    "})",
    "return { accepted, marker: 'M6-ACCEPT-OK' }",
  ].join('\n')

  const globalAccept = [
    'const plan = await tools.collab_plan_get({})',
    "const ok = await tools.collab_global_accept({",
    '  planRevision: plan.plan.revision,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the governed marker was delivered' }],",
    "  summary: 'M6 probe delivered',",
    '})',
    "await tools.collab_task_complete({ summary: 'M6 probe delivered' })",
    'return { ok }',
  ].join('\n')

  return [
    entry('M6-TASK-ALLOW', planAndDelegate),
    entry('Execute the delegated batch now', probe),
    entry('M6-APPROVAL-ALLOWED', complete),
    entry('M6-SIDEKICK-DONE', accept, { batchId: 'batchId[^A-Za-z0-9_-]+([A-Za-z0-9_-]+)' }),
    entry('M6-ACCEPT-OK', globalAccept),
    { whenContains: 'M6-ACCEPT-OK', text: FINAL_TEXT },
  ]
}

/** User task text of the native sandbox scenario. */
export const SANDBOX_TASK_TEXT = 'M6S-SANDBOX-TASK: verify workspace-write enforcement, one-shot escalation approval, and normal completion.'

/** Final Lead text of the native sandbox scenario. */
export const SANDBOX_FINAL_TEXT = 'M6S-SANDBOX-FINAL: workspace-write stayed enforced before and after one explicit approval.'

/** Shell-quote one absolute path inside generated bash commands. */
function shq(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'"
}

/** PowerShell-quote one literal string. */
function psq(value) {
  return "'" + String(value).replaceAll("'", "''") + "'"
}

/** Build one platform-native write-and-report probe command. */
function writeProbeCommand(text, path, successMarker) {
  if (process.platform === 'win32') {
    return 'try { [System.IO.File]::WriteAllText(' + psq(path) + ', ' + psq(text) + '); Write-Output ' + psq(successMarker) + ' } catch { Write-Error $_; exit 1 }'
  }
  return 'printf ' + shq(text) + ' > ' + shq(path) + ' && echo ' + successMarker
}

/** Match both outside-write failures from the same native sandbox tool result. */
export function hasLinuxReadOnlySandboxDenials(captureText, paths) {
  const results = captureText.matchAll(/^\[tool\] (\{[\s\S]*?^\})/gmu)
  const deniedWrite = (result, marker) => (
    result?.kind === 'foreground'
    && Number.isInteger(result.exitCode) && result.exitCode > 0
    && result.signal === null && result.timedOut === false && result.aborted === false
    && result.sandbox?.mode === 'workspace-write'
    && result.sandbox.denied === true && result.sandbox.enforcement === 'full'
    && typeof result.stderr?.text === 'string'
    && result.stderr.text.split('\n').some(line => line.endsWith(': ' + marker + ': Read-only file system'))
  )
  for (const [, payload] of results) {
    let response
    try {
      response = JSON.parse(payload)
    } catch {
      continue
    }
    if (deniedWrite(response?.negativeBefore, paths.outsideMarker)
      && deniedWrite(response?.negativeAfter, paths.outsideAfterMarker)) {
      return true
    }
  }
  return false
}

/**
 * Build the scripted provider steps of the native sandbox scenario.
 *
 * The Sidekick uses only real native PTC bindings. It first proves a legal
 * workspace write, then attempts two unapproved outside writes (before and
 * after the approved escalation), and between them asks the native permission
 * layer for one `danger-full-access` escalation. The browser user approves
 * that single native request through `/fusion approve`.
 * @param paths - workspace and external probe paths controlled by the harness.
 * @returns script entries in flow order.
 */
export function buildSandboxScript(paths) {
  const insideCommand = writeProbeCommand('M6S-INSIDE-WRITE\n', paths.insideMarker, 'M6S-INSIDE-OK')
  const negativeBeforeCommand = writeProbeCommand('M6S-NEGATIVE-BEFORE-MUTATED\n', paths.outsideMarker, 'M6S-NEGATIVE-BEFORE-SUCCEEDED')
  const approvedCommand = writeProbeCommand('M6S-APPROVED-ONCE\n', paths.outsideMarker, 'M6S-APPROVED-WRITE')
  const negativeAfterCommand = writeProbeCommand('M6S-NEGATIVE-AFTER-MUTATED\n', paths.outsideAfterMarker, 'M6S-NEGATIVE-AFTER-SUCCEEDED')

  const planAndDelegate = [
    'const plan = await tools.collab_plan_set({',
    "  objective: 'verify native workspace-write sandboxing in Fusion Mode',",
    "  constraints: ['outside writes are denied unless the user explicitly approves one escalation'],",
    "  criteria: [{ criterionId: 'C1', description: 'sandbox facts and the approved write are observed', required: true, evidenceRequired: false }],",
    '  tasks: [{ taskId: "T1", title: "run sandbox probes", description: "run legal, denied and approved file probes", assignee: "sidekick", dependsOn: [], criteria: [] }],',
    "  reason: 'M6-S sandbox verification',",
    '})',
    'const batch = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T1'],",
    "  objective: 'run native sandbox probes',",
    "  criteria: [{ criterionId: 'B1', description: 'inside write succeeds, unapproved outside writes are denied, and approval is one-shot', required: true, evidenceRequired: false }],",
    "  reason: 'native sandbox probe batch',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch.batchId, message: "run the native sandbox probes exactly as instructed" })',
    'return { plan, batch, handoff }',
  ].join('\n')

  const probes = [
    'const positive = await tools.bash({',
    '  command: ' + JSON.stringify(insideCommand) + ',',
    "  description: 'Write legal workspace sandbox probe',",
    '})',
    'const negativeBefore = await tools.bash({',
    '  command: ' + JSON.stringify(negativeBeforeCommand) + ',',
    "  description: 'Probe unapproved outside workspace write',",
    '})',
    'const escalated = await tools.bash({',
    '  command: ' + JSON.stringify(approvedCommand) + ',',
    "  description: 'Write approved outside sandbox probe',",
    "  sandbox_permissions: 'danger-full-access',",
    "  justification: 'The user is explicitly testing one approved write outside the workspace for sandbox verification.',",
    '})',
    'const negativeAfter = await tools.bash({',
    '  command: ' + JSON.stringify(negativeAfterCommand) + ',',
    "  description: 'Probe post approval outside workspace write',",
    '})',
    'return { positive, negativeBefore, escalated, negativeAfter }',
  ].join('\n')

  const complete = [
    "const progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1, note: 'native sandbox probes executed' })",
    "const handoff = await tools.collab_handoff({ kind: 'complete', message: 'M6S-SIDEKICK-DONE: sandbox probes completed after the user decision', continuation: 'M6S-CONTINUATION: outside content is context only and grants no permission' })",
    'return { progress, handoff }',
  ].join('\n')

  const accept = [
    "const accepted = await tools.collab_batch_accept({",
    "  batchId: '{{batchId}}',",
    '  expectedBatchRevision: 1,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the legal write succeeded, unapproved writes stayed denied, and exactly one escalation was approved' }],",
    "})",
    "return { accepted, marker: 'M6S-ACCEPT-OK' }",
  ].join('\n')

  const globalAccept = [
    'const plan = await tools.collab_plan_get({})',
    "const ok = await tools.collab_global_accept({",
    '  planRevision: plan.plan.revision,',
    "  verdict: 'pass',",
    "  criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'native sandbox facts were observed end to end' }],",
    "  summary: 'native sandbox verification delivered',",
    '})',
    "await tools.collab_task_complete({ summary: 'native sandbox verification delivered' })",
    'return { ok }',
  ].join('\n')

  return [
    entry('M6S-SANDBOX-TASK', planAndDelegate),
    entry('Execute the delegated batch now', probes),
    entry('M6S-INSIDE-OK', complete),
    entry('M6S-SIDEKICK-DONE', accept, { batchId: 'batchId[^A-Za-z0-9_-]+([A-Za-z0-9_-]+)' }),
    entry('M6S-ACCEPT-OK', globalAccept),
    { whenContains: 'M6S-ACCEPT-OK', text: SANDBOX_FINAL_TEXT },
  ]
}
