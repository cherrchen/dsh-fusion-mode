/**
 * Shared M5 real-Host scenario: scripted model steps plus a real Git workspace.
 *
 * The same scenario drives both E3 lanes (UI-less Host and real browser). Only
 * the provider is scripted: every tool call below runs in the real Host with
 * the real filesystem, the real bash tool, the real PTC executor, the real
 * subagents and the plugin's real SQLite domain. The independent oracle is a
 * plain Node script outside the repository under test; the scripts never edit
 * it, and every acceptance decision is derived from its real output.
 *
 * @module scripts/e2e/m5-scenario
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** User task text the browser or driver prompts. */
export const TASK_TEXT = 'M5-TASK-ONE: deliver the two-module increment, verify it with the independent oracle, and close the task only after global acceptance.'

/** Text the browser waits for after the final Lead turn. */
export const FINAL_TEXT = 'M5-LEAD: delivered the increment after a Lead self-fix and a same-batch rework.'

/** Continuation body of the first batch. */
export const CONTINUATION_ONE = 'M5-CONTINUATION-ONE the slug helper must lower-case and trim before joining words'

/** Continuation body of the second batch. */
export const CONTINUATION_TWO = 'M5-CONTINUATION-TWO the reverse helper must return the characters in reverse order'

/** Facts the Lead records after fixing the first defect itself. */
export const REPAIR_FACTS = 'M5-REPAIR-CANARY the Lead lower-cased and trimmed the slug helper after the oracle failed'

/** Independent oracle. It lives outside the repository under test. */
const ORACLE = [
  "import { existsSync } from 'node:fs'",
  "const base = new URL('./repo/src/', import.meta.url)",
  "const failures = []",
  "const check = (condition, message) => { if (!condition) failures.push(message) }",
  "try {",
  "  const a = await import(new URL('a.mjs', base))",
  "  check(typeof a.clamp === 'function', 'a.clamp missing')",
  "  if (typeof a.clamp === 'function') {",
  "    check(a.clamp(120) === 100, 'a.clamp high: ' + String(a.clamp(120)))",
  "    check(a.clamp(-5) === 0, 'a.clamp low: ' + String(a.clamp(-5)))",
  "    check(a.clamp(42) === 42, 'a.clamp mid: ' + String(a.clamp(42)))",
  "  }",
  "} catch (error) { failures.push('a import: ' + String(error)) }",
  "try {",
  "  const b = await import(new URL('b.mjs', base))",
  "  check(typeof b.slug === 'function', 'b.slug missing')",
  "  if (typeof b.slug === 'function') {",
  "    check(b.slug('Hello World') === 'hello-world', 'b.slug lower: ' + String(b.slug('Hello World')))",
  "    check(b.slug('  A  B ') === 'a-b', 'b.slug trim: ' + String(b.slug('  A  B ')))",
  "  }",
  "} catch (error) { failures.push('b import: ' + String(error)) }",
  "if (existsSync(new URL('c.mjs', base))) {",
  "  try {",
  "    const c = await import(new URL('c.mjs', base))",
  "    check(typeof c.reverse === 'function', 'c.reverse missing')",
  "    if (typeof c.reverse === 'function') check(c.reverse('abc') === 'cba', 'c.reverse: ' + String(c.reverse('abc')))",
  "  } catch (error) { failures.push('c import: ' + String(error)) }",
  "}",
  "console.log(failures.length === 0 ? 'ORACLE PASS' : 'ORACLE FAIL:' + failures.join(' | '))",
  "process.exit(failures.length === 0 ? 0 : 1)",
].join('\n')

const MODULE_A_OK = 'export function clamp(value) {\n  if (value > 100) return 100\n  if (value < 0) return 0\n  return value\n}\n'
const MODULE_B_DEFECTIVE = 'export function slug(value) {\n  return value.replace(/\\s+/g, \'-\')\n}\n'
const MODULE_B_FIXED = 'export function slug(value) {\n  return value.trim().toLowerCase().replace(/\\s+/g, \'-\')\n}\n'
const MODULE_C_DEFECTIVE = 'export function reverse(value) {\n  return value\n}\n'
const MODULE_C_FIXED = 'export function reverse(value) {\n  return [...value].reverse().join(\'\')\n}\n'

/**
 * Prepare the temporary Git repository and the independent oracle.
 * @param workspace - absolute workspace root the Host sessions run in.
 */
export function prepareWorkspace(workspace) {
  mkdirSync(join(workspace, 'repo', 'src'), { recursive: true })
  writeFileSync(join(workspace, 'oracle.mjs'), ORACLE)
  writeFileSync(join(workspace, 'repo', 'package.json'), JSON.stringify({ name: 'fusion-m5-fixture', type: 'module', private: true }, null, 2))
  execFileSync('git', ['init', '-q'], { cwd: workspace })
  execFileSync('git', ['add', '-A'], { cwd: workspace })
  execFileSync('git', ['-c', 'user.email=fixture@example.test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'fixture baseline'], { cwd: workspace })
}

/** One scripted provider entry (see tests/fixtures/scripted-llm/plugin.mjs). */
function entry(whenContains, code, capture) {
  return {
    whenContains,
    ...capture === undefined ? {} : { capture },
    tool: { name: 'run_code', args: { code, description: 'M5 real-Host scenario step' } },
  }
}

/**
 * Build the scripted model steps for one workspace.
 * @param workspace - absolute workspace root.
 * @returns the provider script entries in flow order.
 */
export function buildScript(workspace) {
  const file = name => JSON.stringify(join(workspace, 'repo', 'src', name))
  const powershellQuote = value => "'" + String(value).replace(/'/g, "''") + "'"
  const oraclePath = join(workspace, 'oracle.mjs')
  const oracle = process.platform === 'win32'
    ? '& ' + powershellQuote(process.execPath) + ' ' + powershellQuote(oraclePath)
    : JSON.stringify(process.execPath) + ' ' + JSON.stringify(oraclePath)
  const runOracle = description => 'await tools.bash({ description: ' + JSON.stringify(description) + ', command: ' + JSON.stringify(oracle) + ', workdir: ' + JSON.stringify(workspace) + ' })'

  const planAndDelegate = [
    'const plan = await tools.collab_plan_set({',
    "  objective: 'deliver the two-module increment',",
    "  constraints: ['the independent oracle must pass', 'do not edit the oracle'],",
    "  criteria: [{ criterionId: 'C1', description: 'the integrated repository passes the independent oracle', required: true, evidenceRequired: true }],",
    '  tasks: [',
    "    { taskId: 'T1', title: 'implement clamp', description: 'src/a.mjs', assignee: 'sidekick', dependsOn: [], criteria: [] },",
    "    { taskId: 'T2', title: 'implement slug', description: 'src/b.mjs', assignee: 'sidekick', dependsOn: [], criteria: [] },",
    "    { taskId: 'T3', title: 'implement reverse', description: 'src/c.mjs', assignee: 'sidekick', dependsOn: ['T2'], criteria: [] },",
    '  ],',
    "  reason: 'initial plan',",
    '})',
    'const batch = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T1', 'T2'],",
    "  objective: 'implement clamp and slug',",
    "  criteria: [{ criterionId: 'B1', description: 'the oracle passes for the first two modules', required: true, evidenceRequired: true }],",
    "  reason: 'batch one',",
    '})',
    "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'M5-BATCH-ONE implement modules a and b, then run the oracle' })",
  ].join('\n')

  const sidekickOne = [
    'await tools.write({ file_path: ' + file('a.mjs') + ', content: ' + JSON.stringify(MODULE_A_OK) + ' })',
    'await tools.write({ file_path: ' + file('b.mjs') + ', content: ' + JSON.stringify(MODULE_B_DEFECTIVE) + ' })',
    runOracle('run the independent oracle'),
    "await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1 })",
    "await tools.collab_task_progress({ taskId: 'T2', status: 'implemented', expectedBatchRevision: 1 })",
    "return await tools.collab_handoff({ kind: 'complete', message: 'M5-COMPLETE-ONE modules written; the oracle fails on slug', continuation: " + JSON.stringify(CONTINUATION_ONE) + ' })',
  ].join('\n')

  const leadFailFixAccept = [
    "const first = await tools.collab_search_tool_calls({ toolName: 'bash', batchId: '{{batchId}}' })",
    'const firstRef = first.hits[first.hits.length - 1].ref',
    'const firstRecord = await tools.collab_query_tool_calls({ refs: [firstRef] })',
    'const firstText = String(firstRecord.records[0].resultJson)',
    "if (!firstText.includes('ORACLE FAIL')) throw new Error('the independent oracle unexpectedly passed before the fix: ' + firstText)",
    "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'fail', evidenceRefs: [firstRef], explanation: 'the oracle output reports failures' }] })",
    'await tools.write({ file_path: ' + file('b.mjs') + ', content: ' + JSON.stringify(MODULE_B_FIXED) + ' })',
    runOracle('rerun the independent oracle after the Lead fix'),
    "const after = await tools.collab_search_tool_calls({ toolName: 'bash', sourceRole: 'lead' })",
    'const passRef = after.hits[after.hits.length - 1].ref',
    'const passRecord = await tools.collab_query_tool_calls({ refs: [passRef] })',
    "if (!String(passRecord.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the independent oracle did not pass after the Lead fix: ' + String(passRecord.records[0].resultJson))",
    "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [passRef] }], repairFacts: " + JSON.stringify(REPAIR_FACTS) + ", repairEvidenceRefs: [passRef], repairBaseContinuationRef: '{{continuationRef}}' })",
    "return 'M5-LEAD-STEP-TWO'",
  ].join('\n')

  const defineTwo = [
    'const plan = await tools.collab_plan_get({})',
    'const batch = await tools.collab_batch_define({',
    '  planRevision: plan.plan.revision,',
    "  taskIds: ['T3'],",
    "  objective: 'M5-BATCH-TWO implement reverse on top of the fixed slug helper',",
    "  criteria: [{ criterionId: 'B2', description: 'the oracle passes for the third module', required: true, evidenceRequired: true }],",
    "  reason: 'batch two',",
    '})',
    "return await tools.collab_handoff({ kind: 'delegate', strategy: 'continue', continuationRef: '{{continuationRef}}', batchId: batch.batchId, message: 'M5-BATCH-TWO implement module c, then run the oracle' })",
  ].join('\n')

  const sidekickTwo = [
    'await tools.write({ file_path: ' + file('c.mjs') + ', content: ' + JSON.stringify(MODULE_C_DEFECTIVE) + ' })',
    runOracle('run the independent oracle'),
    "await tools.collab_task_progress({ taskId: 'T3', status: 'implemented', expectedBatchRevision: 1 })",
    "return await tools.collab_handoff({ kind: 'complete', message: 'M5-COMPLETE-TWO module c written; the oracle fails on reverse', continuation: " + JSON.stringify(CONTINUATION_TWO) + ' })',
  ].join('\n')

  const leadFailRework = [
    "const first = await tools.collab_search_tool_calls({ toolName: 'bash', batchId: '{{batchId}}' })",
    'const firstRef = first.hits[first.hits.length - 1].ref',
    'const firstRecord = await tools.collab_query_tool_calls({ refs: [firstRef] })',
    'const firstText = String(firstRecord.records[0].resultJson)',
    "if (!firstText.includes('ORACLE FAIL')) throw new Error('the independent oracle unexpectedly passed before the rework: ' + firstText)",
    "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B2', result: 'fail', evidenceRefs: [firstRef], explanation: 'the oracle output reports the reverse failure' }] })",
    "return await tools.collab_handoff({ kind: 'rework', batchId: '{{batchId}}', message: 'M5-REWORK the reverse helper returns the input unchanged; fix it and re-run the oracle' })",
  ].join('\n')

  const sidekickTwoRework = [
    "await tools.collab_task_progress({ taskId: 'T3', status: 'running', expectedBatchRevision: 1 })",
    'await tools.write({ file_path: ' + file('c.mjs') + ', content: ' + JSON.stringify(MODULE_C_FIXED) + ' })',
    runOracle('rerun the independent oracle after the rework'),
    "await tools.collab_task_progress({ taskId: 'T3', status: 'implemented', expectedBatchRevision: 1 })",
    "return await tools.collab_handoff({ kind: 'complete', message: 'M5-COMPLETE-TWO-V2 reverse helper fixed; the oracle passes', continuation: " + JSON.stringify(CONTINUATION_TWO + ' v2') + ' })',
  ].join('\n')

  const leadAcceptDeliver = [
    "const hits = await tools.collab_search_tool_calls({ toolName: 'bash', batchId: '{{batchId}}' })",
    'const passRef = hits.hits[hits.hits.length - 1].ref',
    'const passRecord = await tools.collab_query_tool_calls({ refs: [passRef] })',
    "if (!String(passRecord.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the independent oracle did not pass before the acceptance: ' + String(passRecord.records[0].resultJson))",
    "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B2', result: 'pass', evidenceRefs: [passRef] }] })",
    runOracle('run the integrated oracle for the global acceptance'),
    "const all = await tools.collab_search_tool_calls({ toolName: 'bash', sourceRole: 'lead' })",
    'const integrationRef = all.hits[all.hits.length - 1].ref',
    'const integrationRecord = await tools.collab_query_tool_calls({ refs: [integrationRef] })',
    "if (!String(integrationRecord.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the integrated oracle did not pass: ' + String(integrationRecord.records[0].resultJson))",
    "await tools.collab_global_accept({ planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [integrationRef], explanation: 'the independent oracle passes on the integrated tree' }], summary: 'delivered the two-module increment' })",
    "await tools.collab_task_complete({ summary: 'delivered the increment after a Lead self-fix and a same-batch rework' })",
    "return 'M5-GLOBAL-ACCEPTED'",
  ].join('\n')

  return [
    entry(TASK_TEXT, planAndDelegate),
    entry('M5-BATCH-ONE', sidekickOne),
    entry('M5-COMPLETE-ONE', leadFailFixAccept, { batchId: 'Batch: (\\S+)', continuationRef: 'Continuation: (\\S+)' }),
    entry('M5-LEAD-STEP-TWO', defineTwo, { continuationRef: 'Continuation: (\\S+)' }),
    entry('M5-BATCH-TWO', sidekickTwo),
    entry('M5-COMPLETE-TWO', leadFailRework, { batchId: 'Batch: (\\S+)' }),
    entry('M5-REWORK', sidekickTwoRework),
    entry('M5-COMPLETE-TWO-V2', leadAcceptDeliver, { batchId: 'Batch: (\\S+)' }),
    { whenContains: 'M5-GLOBAL-ACCEPTED', text: FINAL_TEXT },
  ]
}

/**
 * Build the browser driver scenario (one prompt, one awaited final answer).
 * @returns the scenario JSON value.
 */
export function buildScenario() {
  return {
    prompts: [
      { text: TASK_TEXT, awaitText: FINAL_TEXT, screenshot: '03-two-batch-chain.png' },
    ],
  }
}
