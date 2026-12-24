/**
 * M5 end-to-end chain (E2): two batches over one Global Plan, an intentional
 * defect per batch, a rejected acceptance, a Lead self-fix, a same-batch rework,
 * global acceptance and the final delivery.
 *
 * Everything runs through the real native harness: the real agent loop, the real
 * PTC executor, the real tool pipeline, a real SQLite domain and real ordinary
 * tools that write files and run an independent oracle in a real Git repository.
 * Only the provider is scripted, so the assertions are about the mechanism and
 * about real work products, never about a stubbed test result.
 *
 * @module tests/native/m5-chain.spec
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Continuation body the first Sidekick submits. */
const CONTINUATION_CANARY = 'CONTINUATION-CANARY the slug helper must lower-case and trim before joining'

/** Facts the Lead records after fixing the first defect itself. */
const REPAIR_CANARY = 'REPAIR-CANARY the Lead lower-cased and trimmed the slug helper after the oracle failed'

/** Independent oracle: reads the modules and checks their behaviour. */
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

/** Real work products the fixture tools produced. */
interface WorkRecord {
  /** Every oracle run, in order. */
  readonly oracle: { readonly passed: boolean; readonly output: string }[]
  /** Every written file, in order. */
  readonly writes: string[]
}

/** Ordinary tools that perform real filesystem work and run the independent oracle. */
function workspaceTools(root: string, record: WorkRecord): ToolDefinition[] {
  return [
    defineTool({
      name: 'fixture_write_file',
      description: 'Write one file inside the temporary workspace.',
      parameters: {
        path: { type: 'string', required: true },
        content: { type: 'string', required: true },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      execute(args) {
        const target = join(root, args.path)
        mkdirSync(join(target, '..'), { recursive: true })
        writeFileSync(target, args.content)
        record.writes.push(args.path)
        return Promise.resolve('wrote ' + args.path)
      },
    }),
    defineTool({
      name: 'fixture_run_oracle',
      description: 'Run the independent oracle against the current workspace and return its real output.',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      execute() {
        const result = spawnSync(process.execPath, [join(root, 'oracle.mjs')], { cwd: root, encoding: 'utf8' })
        const passed = result.status === 0
        const output = (result.stdout ?? '') + (result.stderr ?? '')
        record.oracle.push({ passed, output })
        return Promise.resolve(JSON.stringify({ passed, exitCode: result.status, output }))
      },
    }),
  ]
}

/** Build one scripted run_code call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code: 'inspect(await (async () => {\n' + code + '\n})())', description: 'm5 chain fixture' })
}

/** Concatenate every text block of one assembled request. */
function requestText(request: unknown): string {
  const messages = (request as { readonly messages?: readonly { readonly content?: readonly { readonly type: string; readonly text?: string }[] }[] } | undefined)?.messages ?? []
  return messages
    .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? ''))
    .join('\n')
}

/** Read the published continuation reference out of a delivered report. */
function continuationRefOf(text: string): string {
  const match = /Continuation: (\S+)/.exec(text)
  if (match === null) throw new Error('the report carried no continuation reference')
  return match[1]!
}

/** Read the batch id the host included in a report delivery. */
function batchIdOf(text: string): string {
  const matches = [...text.matchAll(/Batch: (\S+)/g)]
  const last = matches.at(-1)
  if (last === undefined) throw new Error('the delivery carried no batch id')
  return last[1]!
}

/** Write the temporary Git repository, the oracle and the initial commit. */
function prepareWorkspace(root: string): void {
  spawnSync('git', ['init', '-q'], { cwd: root })
  mkdirSync(join(root, 'repo', 'src'), { recursive: true })
  writeFileSync(join(root, 'oracle.mjs'), ORACLE)
  writeFileSync(join(root, 'repo', 'package.json'), JSON.stringify({ name: 'fixture-increment', type: 'module', private: true }, null, 2))
  spawnSync('git', ['add', '-A'], { cwd: root })
  spawnSync('git', ['-c', 'user.email=fixture@example.test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'fixture baseline'], { cwd: root })
}

describe('M5 two-batch workspace chain (E2)', () => {
  it('runs a two-batch plan through rejection, Lead self-fix, rework and global acceptance', async () => {
    const record: WorkRecord = { oracle: [], writes: [] }
    const leadPlanDelegate = runCode([
      "const plan = await tools.collab_plan_set({",
      "  objective: 'deliver the two-module increment',",
      "  constraints: ['the independent oracle must pass', 'do not edit the oracle'],",
      "  criteria: [{ criterionId: 'C1', description: 'the integrated repository passes the independent oracle', required: true, evidenceRequired: true }],",
      "  tasks: [",
      "    { taskId: 'T1', title: 'implement clamp', description: 'src/a.mjs', assignee: 'sidekick', dependsOn: [], criteria: [] },",
      "    { taskId: 'T2', title: 'implement slug', description: 'src/b.mjs', assignee: 'sidekick', dependsOn: [], criteria: [] },",
      "    { taskId: 'T3', title: 'implement reverse', description: 'src/c.mjs', assignee: 'sidekick', dependsOn: ['T2'], criteria: [] },",
      "  ],",
      "  reason: 'initial plan',",
      "})",
      "const batch = await tools.collab_batch_define({",
      "  planRevision: plan.revision,",
      "  taskIds: ['T1', 'T2'],",
      "  objective: 'implement clamp and slug',",
      "  criteria: [{ criterionId: 'B1', description: 'the oracle passes for the first two modules', required: true, evidenceRequired: true }],",
      "  reason: 'batch one',",
      "})",
      "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'implement modules a and b, then run the oracle' })",
    ].join('\n'), 'lead-plan')

    const sidekickOne = runCode([
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/a.mjs') + ', content: ' + JSON.stringify(MODULE_A_OK) + ' })',
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/b.mjs') + ', content: ' + JSON.stringify(MODULE_B_DEFECTIVE) + ' })',
      'const run = await tools.fixture_run_oracle({})',
      "const t1 = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1 })",
      "const t2 = await tools.collab_task_progress({ taskId: 'T2', status: 'implemented', expectedBatchRevision: 1 })",
      "return await tools.collab_handoff({ kind: 'complete', message: 'modules written; the oracle still reports the slug failure', continuation: " + JSON.stringify(CONTINUATION_CANARY) + ' })',
    ].join('\n'), 'sidekick-one')

    let deliveredReport = ''
    const leadFailFixAccept = ((request: unknown): ReturnType<typeof textResponse> => {
      deliveredReport = requestText(request)
      const batchId = batchIdOf(deliveredReport)
      const ref = continuationRefOf(deliveredReport)
      return runCode([
        "const first = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', batchId: '" + batchId + "' })",
        'const firstRef = first.hits[first.hits.length - 1].ref',
        "const firstRecord = await tools.collab_query_tool_calls({ refs: [firstRef] })",
        "const firstText = String(firstRecord.records[0].resultJson)",
        "if (firstText.includes('ORACLE PASS')) throw new Error('the fixture oracle unexpectedly passed before the fix')",
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B1', result: 'fail', evidenceRefs: [firstRef], explanation: 'the oracle output reports the slug failure' }] })",
        'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/b.mjs') + ', content: ' + JSON.stringify(MODULE_B_FIXED) + ' })',
        'const rerun = await tools.fixture_run_oracle({})',
        "const after = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', sourceRole: 'lead' })",
        'const passRef = after.hits[after.hits.length - 1].ref',
        "const passRecord = await tools.collab_query_tool_calls({ refs: [passRef] })",
        "if (!String(passRecord.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the Lead rerun did not produce a passing oracle')",
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', evidenceRefs: [passRef] }], repairFacts: " + JSON.stringify(REPAIR_CANARY) + ", repairEvidenceRefs: [passRef], repairBaseContinuationRef: '" + ref + "' })",
        "return { firstText, after: 'accepted' }",
      ].join('\n'), 'lead-fail-fix-accept')
    }) as unknown as ScriptStep

    const leadDefineTwo = ((request: unknown): ReturnType<typeof textResponse> => {
      void request
      return runCode([
        'const plan = await tools.collab_plan_get({})',
        'const batch = await tools.collab_batch_define({',
        '  planRevision: plan.plan.revision,',
        "  taskIds: ['T3'],",
        "  objective: 'implement reverse on top of the fixed slug helper',",
        "  criteria: [{ criterionId: 'B2', description: 'the oracle passes for the third module', required: true, evidenceRequired: true }],",
        "  reason: 'batch two',",
        '})',
        'return await tools.collab_handoff({ kind: ' + JSON.stringify('delegate') + ', strategy: ' + JSON.stringify('continue') + ', continuationRef: ' + JSON.stringify(continuationRefOf(deliveredReport)) + ', batchId: batch.batchId, message: ' + JSON.stringify('implement module c, then run the oracle') + ' })',
      ].join('\n'), 'lead-define-two')
    }) as unknown as ScriptStep

    const sidekickTwo = runCode([
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/c.mjs') + ', content: ' + JSON.stringify(MODULE_C_DEFECTIVE) + ' })',
      'const run = await tools.fixture_run_oracle({})',
      "const t3 = await tools.collab_task_progress({ taskId: 'T3', status: 'implemented', expectedBatchRevision: 1 })",
      "return await tools.collab_handoff({ kind: 'complete', message: 'module c written; the oracle still reports the reverse failure', continuation: " + JSON.stringify('CONTINUATION-CANARY-BATCH-TWO the reverse helper must return the characters in reverse order') + ' })',
    ].join('\n'), 'sidekick-two')

    let secondReport = ''
    const leadFailRework = ((request: unknown): ReturnType<typeof textResponse> => {
      secondReport = requestText(request)
      const batchId = batchIdOf(secondReport)
      return runCode([
        "const first = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', batchId: '" + batchId + "' })",
        'const firstRef = first.hits[first.hits.length - 1].ref',
        "const firstRecord = await tools.collab_query_tool_calls({ refs: [firstRef] })",
        "const firstText = String(firstRecord.records[0].resultJson)",
        "if (firstText.includes('ORACLE PASS')) throw new Error('the fixture oracle unexpectedly passed before the rework')",
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'fail', criteriaResults: [{ criterionId: 'B2', result: 'fail', evidenceRefs: [firstRef], explanation: 'the oracle output reports the reverse failure' }] })",
        "return await tools.collab_handoff({ kind: 'rework', batchId: '" + batchId + "', message: 'the reverse helper returns the input unchanged; fix it and re-run the oracle' })",
      ].join('\n'), 'lead-fail-rework')
    }) as unknown as ScriptStep

    const sidekickTwoRework = runCode([
      "const reopened = await tools.collab_task_progress({ taskId: 'T3', status: 'running', expectedBatchRevision: 1 })",
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/c.mjs') + ', content: ' + JSON.stringify(MODULE_C_FIXED) + ' })',
      'const run = await tools.fixture_run_oracle({})',
      "const done = await tools.collab_task_progress({ taskId: 'T3', status: 'implemented', expectedBatchRevision: 1 })",
      "return await tools.collab_handoff({ kind: 'complete', message: 'reverse helper fixed; the oracle passes', continuation: " + JSON.stringify('CONTINUATION-CANARY-BATCH-TWO-V2 the reverse helper now reverses code points') + ' })',
    ].join('\n'), 'sidekick-two-rework')

    let finalReport = ''
    const leadAcceptAndDeliver = ((request: unknown): ReturnType<typeof textResponse> => {
      finalReport = requestText(request)
      const batchId = batchIdOf(finalReport)
      return runCode([
        "const hits = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', batchId: '" + batchId + "' })",
        'const passRef = hits.hits[hits.hits.length - 1].ref',
        "const record = await tools.collab_query_tool_calls({ refs: [passRef] })",
        "if (!String(record.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the fixture oracle did not pass before the acceptance')",
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B2', result: 'pass', evidenceRefs: [passRef] }] })",
        'const integrated = await tools.fixture_run_oracle({})',
        "const all = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', sourceRole: 'lead' })",
        'const integrationRef = all.hits[all.hits.length - 1].ref',
        "const integratedRecord = await tools.collab_query_tool_calls({ refs: [integrationRef] })",
        "if (!String(integratedRecord.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the integrated oracle did not pass')",
        "await tools.collab_global_accept({ planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [integrationRef], explanation: 'the independent oracle passes on the integrated tree' }], summary: 'delivered the two-module increment' })",
        "return JSON.stringify(await tools.collab_task_complete({ summary: 'delivered the increment after a Lead self-fix and a same-batch rework' }), null, 2)",
      ].join('\n'), 'lead-accept-deliver')
    }) as unknown as ScriptStep

    const harness = await mountFusionHarness({
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      script: [
        leadPlanDelegate,
        sidekickOne,
        leadFailFixAccept,
        leadDefineTwo,
        sidekickTwo,
        leadFailRework,
        sidekickTwoRework,
        leadAcceptAndDeliver,
        textResponse('delivered: the integrated increment passes the independent oracle'),
      ],
    })
    try {
      for (const definition of workspaceTools(harness.workspaceRoot, record)) harness.ctx.tools.register(definition)
      prepareWorkspace(harness.workspaceRoot)

      const lead = await harness.createLead('lead-m5-chain')
      ask(lead, 'deliver the two-module increment with a real verification')

      await until(() => harness.service.snapshot('lead-m5-chain')?.userTasks[0]?.status === 'accepted', 'the whole task accepted')
      await until(() => harness.adapter.requests.length >= 9, 'every scripted step consumed')
      await until(() => harness.service.snapshot('lead-m5-chain')?.batches.every(batch => batch.status === 'accepted'), 'both batches accepted')

      const snapshot = harness.service.snapshot('lead-m5-chain')!
      expect(record.oracle.map(run => run.passed)).toEqual([false, true, false, true, true])
      expect(record.writes).toContain('repo/src/a.mjs')
      expect(record.writes).toContain('repo/src/b.mjs')
      expect(record.writes).toContain('repo/src/c.mjs')
      expect(readFileSync(join(harness.workspaceRoot, 'repo', 'src', 'b.mjs'), 'utf8')).toContain('.toLowerCase()')
      expect(readFileSync(join(harness.workspaceRoot, 'repo', 'src', 'c.mjs'), 'utf8')).toContain('reverse().join')
      const diff = spawnSync('git', ['-C', join(harness.workspaceRoot, 'repo'), 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })
      expect(diff.stdout).toContain('src/a.mjs')
      expect(diff.stdout).toContain('src/b.mjs')
      expect(diff.stdout).toContain('src/c.mjs')

      expect(snapshot.plans).toHaveLength(1)
      expect(snapshot.plans[0]).toMatchObject({ revision: 1, status: 'accepted' })
      expect(snapshot.planRevisions).toHaveLength(1)
      expect(snapshot.batches.map(batch => batch.status)).toEqual(['accepted', 'accepted'])
      expect(snapshot.batches.map(batch => batch.definitionKind)).toEqual(['formal', 'formal'])
      expect(snapshot.batchRevisions).toHaveLength(2)
      expect(snapshot.batchTasks).toHaveLength(3)
      expect(snapshot.planTasks.map(task => task.status)).toEqual(['accepted', 'accepted', 'accepted'])

      const batchAcceptances = snapshot.acceptances.filter(record => record.kind === 'batch')
      expect(batchAcceptances.map(record => record.verdict)).toEqual(['fail', 'pass', 'fail', 'pass'])
      const globalAcceptance = snapshot.acceptances.find(record => record.kind === 'global')
      expect(globalAcceptance?.verdict).toBe('pass')
      expect(globalAcceptance?.planRevision).toBe(1)

      expect(snapshot.repairSupplements).toHaveLength(1)
      const repair = snapshot.repairSupplements[0]!
      expect(repair.baseContinuationVersion).toBe(1)
      expect(String(repair.baseBatchId)).toBe(String(snapshot.batches[0]!.batchId))
      expect(repair.facts).toContain('REPAIR-CANARY')

      const sessions = snapshot.batches.map(batch => String(batch.sidekickSessionId))
      expect(new Set(sessions).size).toBe(2)
      const secondBatchActivations = snapshot.activations.filter(activation => String(activation.nativeSessionId) === sessions[1])
      expect(secondBatchActivations.map(activation => activation.strategy)).toEqual(['continue', 'resume'])
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick').every(binding => binding.lifecycle === 'ended')).toBe(true)
      expect(snapshot.continuations.map(continuation => ({ batch: String(continuation.batchId), version: continuation.version, state: continuation.state }))).toEqual([
        { batch: String(snapshot.batches[0]!.batchId), version: 1, state: 'valid' },
        { batch: String(snapshot.batches[1]!.batchId), version: 1, state: 'superseded' },
        { batch: String(snapshot.batches[1]!.batchId), version: 2, state: 'valid' },
      ])

      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(sidekickRequests).toHaveLength(3)
      const secondStart = requestText(sidekickRequests[1])
      expect(secondStart).toContain('B2')
      expect(secondStart).toContain('T3')
      expect(secondStart).toContain('CONTINUATION-CANARY')
      expect(secondStart).toContain('REPAIR-CANARY')
      expect(secondStart.indexOf('REPAIR-CANARY')).toBeGreaterThan(secondStart.indexOf('CONTINUATION-CANARY'))
      const reworkInstruction = requestText(sidekickRequests[2])
      expect(reworkInstruction).toContain('rework')

      const leadRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-lead')
      expect(leadRequests).toHaveLength(6)
      expect(harness.adapter.requests).toHaveLength(9)

      const lastLead = requestText(leadRequests.at(-1))
      expect(lastLead).toContain('"status": "accepted"')
      expect(deliveredReport).toContain('Continuation: ')
      expect(deliveredReport).not.toContain('CONTINUATION-CANARY the slug helper')
      expect(finalReport).toContain('Continuation: ')
      expect(finalReport).toContain('reverse helper fixed')
    } finally {
      await harness.dispose()
    }
  })

  it('runs a Lead-only plan to acceptance with real native evidence and zero Sidekick sessions', async () => {
    const record: WorkRecord = { oracle: [], writes: [] }
    // One Lead-owned task with an evidence-required criterion: the Lead plans,
    // reports its own progress, does real work through the ordinary tools and
    // proves every conclusion with the raw evidence that work produced.
    const leadPlanAndWork = runCode([
      "const plan = await tools.collab_plan_set({",
      "  objective: 'deliver the clamp and slug modules',",
      "  constraints: ['the independent oracle must pass'],",
      "  criteria: [{ criterionId: 'C1', description: 'the repository passes the independent oracle', required: true, evidenceRequired: true }],",
      "  tasks: [",
      "    { taskId: 'T1', title: 'implement both modules', description: 'src/a.mjs and src/b.mjs', assignee: 'lead', dependsOn: [], criteria: [{ criterionId: 'LT1', description: 'the oracle passes for both modules', required: true, evidenceRequired: true }] },",
      "  ],",
      "  reason: 'initial plan',",
      "})",
      "await tools.collab_task_progress({ taskId: 'T1', status: 'running' })",
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/a.mjs') + ', content: ' + JSON.stringify(MODULE_A_OK) + ' })',
      'await tools.fixture_write_file({ path: ' + JSON.stringify('repo/src/b.mjs') + ', content: ' + JSON.stringify(MODULE_B_FIXED) + ' })',
      'await tools.fixture_run_oracle({})',
      "return await tools.collab_task_progress({ taskId: 'T1', status: 'implemented' })",
    ].join('\n'), 'lead-plan-work')

    const leadAcceptAndDeliver = runCode([
      "const found = await tools.collab_search_tool_calls({ toolName: 'fixture_run_oracle', sourceRole: 'lead' })",
      'const passRef = found.hits[found.hits.length - 1].ref',
      "const proof = await tools.collab_query_tool_calls({ refs: [passRef] })",
      "if (!String(proof.records[0].resultJson).includes('ORACLE PASS')) throw new Error('the oracle did not pass before acceptance')",
      "const taskAccept = await tools.collab_task_accept({ taskId: 'T1', planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'LT1', result: 'pass', evidenceRefs: [passRef] }] })",
      "if (taskAccept.status !== 'accepted') throw new Error('the Lead task was not accepted: ' + String(taskAccept.status))",
      "await tools.collab_global_accept({ planRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', evidenceRefs: [passRef], explanation: 'the independent oracle passes' }], summary: 'delivered the modules' })",
      "return await tools.collab_task_complete({ summary: 'delivered the Lead-only increment' })",
    ].join('\n'), 'lead-accept-deliver')

    const harness = await mountFusionHarness({
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      script: [
        leadPlanAndWork,
        leadAcceptAndDeliver,
        textResponse('delivered: the Lead-only increment passes the independent oracle'),
      ],
    })
    try {
      for (const definition of workspaceTools(harness.workspaceRoot, record)) harness.ctx.tools.register(definition)
      prepareWorkspace(harness.workspaceRoot)

      const lead = await harness.createLead('lead-m5-leadonly')
      ask(lead, 'deliver the two modules yourself with a real verification')

      await until(() => harness.service.snapshot('lead-m5-leadonly')?.userTasks[0]?.status === 'accepted', 'the whole task accepted')
      const snapshot = harness.service.snapshot('lead-m5-leadonly')!
      expect(record.oracle.map(run => run.passed)).toEqual([true])
      expect(snapshot.plans[0]).toMatchObject({ revision: 1, status: 'accepted' })
      expect(snapshot.planTasks.map(task => task.status)).toEqual(['accepted'])
      // Exactly the independent task acceptance and the global conclusion —
      // no batch ever existed and no Sidekick session was ever created.
      expect(snapshot.acceptances.map(acceptance => acceptance.kind).sort()).toEqual(['global', 'task'])
      expect(snapshot.batches).toEqual([])
      expect(snapshot.activations).toEqual([])
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toEqual([])
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')).toEqual([])
      // The raw proof is real Lead work of this exact user task, causally
      // verified against the plan revision the call was observed under.
      const userTaskId = String(snapshot.userTasks[0]!.userTaskId)
      const leadWork = snapshot.toolEvidence.filter(row => row.toolName === 'fixture_run_oracle')
      expect(leadWork.length).toBeGreaterThan(0)
      for (const row of leadWork) {
        expect(String(row.sourceRole)).toBe('lead')
        expect(String(row.userTaskId)).toBe(userTaskId)
        expect(row.causalVerified).toBe(true)
        expect(row.observedPlanRevision).toBe(1)
      }
    } finally {
      await harness.dispose()
    }
  })
})
