/**
 * M7 Foundation E3: the real Web Host and browser user drive the Fusion client.
 *
 * The composition is the shipped Web profile with the built plugin, a scripted
 * provider and the real approval-gated probe tool. The browser creates a Fusion
 * Session through the Hero chip, observes the read-only Sidekick pane and the
 * Lead control strip, opens the native Files pane, hides/restores the Sidekick,
 * settles the real approval through the Fusion strip, refreshes, and (for the
 * dual scenario) works a second independent Fusion Session.
 *
 * Evidence: `evidence/m7/e2e-web*`.
 *
 * @module scripts/e2e/m7-web
 */

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { buildScript, buildDenyScript, buildStopScript, prepareWorkspace, TASK_TEXT, FINAL_TEXT, ALLOW_MARKER } from './m6-scenario.mjs'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'

import { TC_SCENARIOS, targetedScenario, verifyTargeted } from './cmrr-targeted-scenarios.mjs'
import { readSessions } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const SCENARIO = ['allow', 'deny', 'stop', 'simple', 'dual', 'lifecycle', 'lead-approval', 'nonfusion-approval',
  // M7-IRF review-fix scenarios (E3-RF-01/02/04/05).
  'settings', 'menu', 'stats', 'connection', ...TC_SCENARIOS].includes(process.env.M7_SCENARIO) ? process.env.M7_SCENARIO : 'allow'
const targeted = targetedScenario(SCENARIO)
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE ?? (targeted === null
  ? join(REPO, 'evidence', 'm7', SCENARIO === 'allow' ? 'e2e-web' : 'e2e-web-' + SCENARIO)
  : join(REPO, 'evidence', 'cmrr-cc-tc', SCENARIO))
const HOME = join(tmpdir(), 'fusion-m7-web-' + SCENARIO + '-home-' + String(process.pid))
const PROFILE = 'fusion-m7-web-' + SCENARIO
const DOCUMENTS = join(HOME, 'documents')
const WORKSPACE = join(DOCUMENTS, 'deepseek-harness', 'default-workspace')
const failures = []
let checksRun = 0

function check(passed, label, detail) {
  checksRun += 1
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + label + (detail === undefined ? '' : ' — ' + detail))
  if (!passed) failures.push({ label, detail })
}

function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

/**
 * Real transport breaker: a TCP proxy in front of the Web Host. Stopping it
 * closes the browser's established sockets, which is a genuine transport
 * interruption rather than an emulated "offline" flag that leaves an open
 * WebSocket alive. Restarting it on the same port lets the native client
 * reconnect to the same Host and token.
 * @param targetPort - Web Host port the proxy forwards to.
 * @returns the proxy controls.
 */
function createTcpProxy(targetPort) {
  const sockets = new Set()
  let server = null
  let listening = 0
  const start = () => new Promise((resolveStart, rejectStart) => {
    server = createServer(client => {
      sockets.add(client)
      const upstream = connect(targetPort, '127.0.0.1')
      sockets.add(upstream)
      client.on('error', () => { upstream.destroy() })
      upstream.on('error', () => { client.destroy() })
      client.on('close', () => sockets.delete(client))
      upstream.on('close', () => sockets.delete(upstream))
      client.pipe(upstream)
      upstream.pipe(client)
    })
    server.once('error', rejectStart)
    server.listen(listening === 0 ? 0 : listening, '127.0.0.1', () => {
      listening = server.address().port
      resolveStart(listening)
    })
  })
  const stop = () => new Promise(resolveStop => {
    for (const socket of sockets) socket.destroy()
    sockets.clear()
    if (server === null) { resolveStop(undefined); return }
    const closing = server
    server = null
    closing.close(() => resolveStop(undefined))
  })
  return { start, stop, get port() { return listening } }
}

/** Small async sleep for the orchestrator's transport control loop. */
const orchestratorSleep = (ms) => new Promise(resolveSleep => setTimeout(resolveSleep, ms))

function runDsh(args) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [DSH, ...args], {
      cwd: REPO,
      env: { ...process.env, DSH_HOME: HOME },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += String(chunk) })
    child.stderr.on('data', (chunk) => { output += String(chunk) })
    child.on('exit', (code) => resolveRun({ code, output }))
  })
}

function readDomain(databasePath) {
  if (!existsSync(databasePath)) return null
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return {
      collaboration: database.prepare('SELECT * FROM collaborations').all(),
      approvals: database.prepare('SELECT * FROM approvals').all(),
      commands: database.prepare('SELECT * FROM control_commands').all(),
      batches: database.prepare('SELECT * FROM batches').all(),
      activations: database.prepare('SELECT * FROM activation_intents').all(),
      userTasks: database.prepare('SELECT * FROM user_tasks').all(),
      acceptances: database.prepare('SELECT * FROM acceptances').all(),
      interventions: database.prepare('SELECT * FROM runtime_interventions').all(),
      routeOverrides: database.prepare('SELECT * FROM route_overrides').all(),
      ...(targeted === null ? {} : {
        audit: database.prepare('SELECT * FROM audit_events ORDER BY seq').all(),
        effects: database.prepare('SELECT * FROM effects').all(),
        handoffs: database.prepare('SELECT * FROM handoffs').all(),
        planTasks: database.prepare('SELECT * FROM plan_tasks ORDER BY position').all(),
        evidence: database.prepare('SELECT * FROM tool_evidence').all(),
        conclusions: database.prepare('SELECT * FROM acceptances ORDER BY rowid').all(),
      }),
    }
  } finally {
    database.close()
  }
}

function providerRoutes(sessions) {
  return sessions.map((session) => {
    const header = session.events.find((event) => event.type === 'session')
    return {
      id: session.id,
      preset: header?.agentPreset ?? header?.data?.meta?.agentPreset ?? null,
      parent: header?.parentSession ?? header?.data?.meta?.parentSession ?? null,
    }
  })
}

const TASK_TEXT_SIMPLE = 'M7-TASK-SIMPLE: answer directly without a Sidekick.'
const FINAL_TEXT_SIMPLE = 'M7-SIMPLE-FINAL: the Lead completed the task without a Sidekick.'
const FINAL_TEXT_DENY = 'M6-LEAD-DENY-FINAL: the governed operation was denied; no marker was written.'
const TASK_TEXT_NONFUSION = 'M7-TASK-NONFUSION: run the governed probe in a standard Session.'
const FINAL_TEXT_NONFUSION = 'M7-NONFUSION-FINAL: the ordinary Session used the native approval path.'
const TASK_TEXT_LEAD_APPROVAL = 'M7-TASK-LEAD-APPROVAL: run the governed probe in the Lead itself.'
const FINAL_TEXT_LEAD_APPROVAL = 'M7-LEAD-APPROVAL-FINAL: the Lead-native approval completed without a Fusion hold.'
const TASK_TEXT_DUAL_B = 'M7-TASK-DUAL-B: complete the second independent Fusion task.'
const FINAL_TEXT_DUAL_B = 'M7-DUAL-B-FINAL: the second domain completed independently.'
const TASK_TEXT_LIFECYCLE = 'M7-TASK-LIFECYCLE: run batch A, accept it, then delegate batch B with a guarded read.'
const FINAL_TEXT_LIFECYCLE = 'M7-LIFECYCLE-FINAL: both batches completed and the Sidekick history stayed readable.'

/** Task and final texts of the E3-RF-02 native settings scenario. */
const TASK_TEXT_SETTINGS = 'M7-TASK-SETTINGS-SIMPLE: answer directly without a Sidekick.'
const FINAL_TEXT_SETTINGS = 'M7-SETTINGS-SIMPLE-FINAL: the baseline task completed under the original default.'
const TASK_TEXT_SETTINGS_NEW = 'M7-TASK-SETTINGS-NEW: report under the saved Lead default.'
const FINAL_TEXT_SETTINGS_NEW = 'M7-SETTINGS-NEW-FINAL: the new Session used the saved Lead default.'
const TASK_TEXT_SETTINGS_OLD = 'M7-TASK-SETTINGS-OLD: report under this Session frozen Lead default.'
const FINAL_TEXT_SETTINGS_OLD = 'M7-SETTINGS-OLD-FINAL: the old Session kept its frozen Lead default.'
const TASK_TEXT_SETTINGS_AUTOOPEN = 'M7-TASK-SETTINGS-AUTOOPEN: delegate one batch to the Sidekick.'
const TASK_TEXT_SETTINGS_PERSIST = 'M7-TASK-SETTINGS-PERSIST: report after the Host restart.'
const FINAL_TEXT_SETTINGS_PERSIST = 'M7-SETTINGS-PERSIST-FINAL: the saved default survived the Host restart.'
/** Lead default model the settings page saves and a new Session freezes. */
const SETTINGS_MODEL = 'mock-sidekick'

/** Task and final texts of the E3-RF-01 two-layer model menu scenario. */
const TASK_TEXT_MENU = 'M7-TASK-MENU-1: answer with the frozen deployment default.'
const FINAL_TEXT_MENU = 'M7-MENU-ONE: the frozen Lead default answered the first request.'
const TASK_TEXT_MENU_SECOND = 'M7-TASK-MENU-2: answer with the selected Lead model.'
const FINAL_TEXT_MENU_SECOND = 'M7-MENU-TWO: the selected Lead model answered the second request.'
const TASK_TEXT_MENU_THIRD = 'M7-TASK-MENU-3: answer with the selected Lead effort.'
const FINAL_TEXT_MENU_THIRD = 'M7-MENU-THREE: the selected Lead effort answered the third request.'
const TASK_TEXT_MENU_FOURTH = 'M7-TASK-MENU-4: answer after the Session reset.'
const FINAL_TEXT_MENU_FOURTH = 'M7-MENU-FOUR: the reset Lead configuration answered the fourth request.'

/** Task and final texts of the E3-RF-04 folded statistics scenario. */
const TASK_TEXT_STATS = 'M7-TASK-STATS: run two batches and report the folded statistics.'
const FINAL_TEXT_STATS = 'M7-STATS-FINAL: two batches delivered real Lead and Sidekick turns.'

/**
 * Scripted provider steps of the settings scenario.
 *
 * Phase 1 runs a baseline task, then a new Session under the saved default and a
 * task on the old Session, then a delegation whose Sidekick pane must stay
 * closed. Phase 2 (after the Host restart) runs one more task on a new Session.
 * @returns scripted provider entries.
 */
function buildSettingsScript() {
  return [
    { whenContains: 'M7-TASK-SETTINGS-SIMPLE', text: FINAL_TEXT_SETTINGS },
    { whenContains: 'M7-TASK-SETTINGS-NEW', text: FINAL_TEXT_SETTINGS_NEW },
    { whenContains: 'M7-TASK-SETTINGS-OLD', text: FINAL_TEXT_SETTINGS_OLD },
    {
      whenContains: 'M7-TASK-SETTINGS-AUTOOPEN',
      tool: {
        name: 'run_code',
        args: {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'M7-SETTINGS-DELEGATE: run the delegated batch' })",
          description: 'settings auto-open delegation',
        },
      },
    },
    { whenContains: 'M7-SETTINGS-DELEGATE', text: 'M7-SETTINGS-SIDEKICK: delegated work started.' },
    { whenContains: 'M7-TASK-SETTINGS-PERSIST', text: FINAL_TEXT_SETTINGS_PERSIST },
  ]
}

/**
 * Scripted provider steps of the two-layer model menu scenario.
 * @returns scripted provider entries.
 */
function buildMenuScript() {
  return [
    { whenContains: 'M7-TASK-MENU-1', text: FINAL_TEXT_MENU },
    { whenContains: 'M7-TASK-MENU-2', text: FINAL_TEXT_MENU_SECOND },
    { whenContains: 'M7-TASK-MENU-3', text: FINAL_TEXT_MENU_THIRD },
    { whenContains: 'M7-TASK-MENU-4', text: FINAL_TEXT_MENU_FOURTH },
  ]
}

/**
 * Scripted provider steps of the folded statistics scenario.
 *
 * The Lead plans and delegates batch A, the Sidekick really works and completes
 * it, the Lead accepts it and delegates batch B, the second Sidekick completes
 * it, and the Lead accepts both and closes the task. The two real Sidekick
 * turns leave one Sidekick in history and one current for the folded counters.
 * @returns scripted provider entries.
 */
function buildStatsScript() {
  const runCode = (code, description) => ({ tool: { name: 'run_code', args: { code, description } } })
  const planAndDelegateA = [
    "const plan = await tools.collab_plan_set({",
    "  objective: 'deliver two batches through the Sidekick',",
    "  constraints: ['both batches are accepted by the Lead'],",
    "  criteria: [{ criterionId: 'C1', description: 'both batches delivered', required: true, evidenceRequired: false }],",
    '  tasks: [{ taskId: "T1", title: "first batch", description: "first batch", assignee: "sidekick", dependsOn: [], criteria: [] },',
    '          { taskId: "T2", title: "second batch", description: "second batch", assignee: "sidekick", dependsOn: [], criteria: [] }],',
    "  reason: 'statistics scenario',",
    '})',
    'const batch = await tools.collab_batch_define({',
    '  planRevision: plan.revision,',
    "  taskIds: ['T1'],",
    "  objective: 'deliver the first batch',",
    "  criteria: [{ criterionId: 'B1', description: 'the first batch delivered', required: true, evidenceRequired: false }],",
    "  reason: 'first batch',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch.batchId, message: "M7-STATS-BATCH-A: run the first batch" })',
    'return { plan, batch, handoff }',
  ].join('\n')
  const acceptAAndDelegateB = [
    "const accepted = await tools.collab_batch_accept({ batchId: '{{batchA}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the first batch delivered' }] })",
    'const batch = await tools.collab_batch_define({',
    '  planRevision: 1,',
    "  taskIds: ['T2'],",
    "  objective: 'deliver the second batch',",
    "  criteria: [{ criterionId: 'B2', description: 'the second batch delivered', required: true, evidenceRequired: false }],",
    "  reason: 'second batch',",
    '})',
    'const handoff = await tools.collab_handoff({ kind: "delegate", strategy: "fresh", batchId: batch.batchId, message: "M7-STATS-BATCH-B: run the second batch" })',
    'return { accepted, batch, handoff }',
  ].join('\n')
  const acceptBAndClose = [
    "const accepted = await tools.collab_batch_accept({ batchId: '{{batchB}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'B2', result: 'pass', explanation: 'the second batch delivered' }] })",
    'const plan = await tools.collab_plan_get({})',
    "const ok = await tools.collab_global_accept({ planRevision: plan.plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'both batches delivered' }], summary: 'statistics scenario delivered' })",
    "await tools.collab_task_complete({ summary: 'statistics scenario delivered' })",
    "return { accepted, ok, marker: 'M7-STATS-ACCEPT-OK' }",
  ].join('\n')
  return [
    { whenContains: 'M7-TASK-STATS', ...runCode(planAndDelegateA, 'stats plan and delegate batch A') },
    { whenContains: 'M7-STATS-BATCH-A', ...runCode("const work = await tools.bash({ command: 'sleep 8', description: 'Hold the batch open for the statistics observation window' })\nconst progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1, note: 'batch A implemented' })\nreturn await tools.collab_handoff({ kind: 'complete', message: 'M7-STATS-A-DONE: batch A delivered' })", 'stats complete batch A') },
    { whenContains: 'M7-STATS-A-DONE', capture: { batchA: 'Batch: (\\S+)' }, ...runCode(acceptAAndDelegateB, 'stats accept A and delegate B') },
    { whenContains: 'M7-STATS-BATCH-B', ...runCode("const progress = await tools.collab_task_progress({ taskId: 'T2', status: 'implemented', expectedBatchRevision: 1, note: 'batch B implemented' })\nreturn await tools.collab_handoff({ kind: 'complete', message: 'M7-STATS-B-DONE: batch B delivered' })", 'stats complete batch B') },
    { whenContains: 'M7-STATS-B-DONE', capture: { batchB: 'Batch: (\\S+)' }, ...runCode(acceptBAndClose, 'stats accept B and close the task') },
    { whenContains: 'M7-STATS-ACCEPT-OK', text: FINAL_TEXT_STATS },
  ]
}

/**
 * Two lightweight batches in one user task: batch A completes and is accepted,
 * then batch B is delegated and waits for a real approval. That leaves a
 * historical Sidekick beside a live current one, which is the state the history
 * selector must handle.
 * @param marker - marker path the guarded probe writes.
 * @returns scripted provider entries.
 */
function buildLifecycleScript(marker) {
  const runCode = (code, description) => ({ tool: { name: 'run_code', args: { code, description } } })
  return [
    { whenContains: 'M7-TASK-LIFECYCLE', ...runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch A objective' })", 'lifecycle delegate A') },
    { whenContains: 'batch A objective', ...runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch A done' })", 'lifecycle complete A') },
    {
      whenContains: 'Batch:',
      capture: { batchA: 'Batch: (\\S+)' },
      ...runCode("await tools.collab_batch_accept({ batchId: '{{batchA}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'batch A verified' }] })\nreturn await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch B objective' })", 'lifecycle accept A and delegate B'),
    },
    { whenContains: 'batch B objective', ...runCode("const result = await tools.m6_approval_probe({ marker: " + JSON.stringify(marker) + ", label: 'lifecycle guarded read' })\nreturn { result }", 'lifecycle guarded read B') },
    { whenContains: 'm6_approval_probe', ...runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch B done' })", 'lifecycle complete B') },
    { whenContains: 'batch B done', text: FINAL_TEXT_LIFECYCLE },
  ]
}

rmSync(HOME, { recursive: true, force: true })
if (process.env.DSH_FUSION_E2E_EVIDENCE === undefined) rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
const approvalMarker = prepareWorkspace(HOME, WORKSPACE)
const marker = SCENARIO === 'tc-incomplete-approval' ? join(WORKSPACE, 'tc-denied.txt') : approvalMarker
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const logPath = join(HOME, 'web.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'drive-m7.mjs')
const leadApprovalScript = [
  {
    tool: {
      name: 'run_code',
      args: {
        code: 'const result = await tools.m6_approval_probe({ marker: ' + JSON.stringify(marker) + ", label: 'Lead native approval probe' }); return { result }",
        description: 'Lead native approval probe',
      },
    },
  },
  { whenContains: 'M7-TASK-LEAD-APPROVAL', text: FINAL_TEXT_LEAD_APPROVAL },
]
const nonfusionScript = [
  { tool: { name: 'm6_approval_probe', args: { marker: marker, label: 'Non-Fusion native approval probe' } } },
  { whenContains: 'M7-TASK-NONFUSION', text: FINAL_TEXT_NONFUSION },
]
const script = targeted?.script({ marker }) ?? (SCENARIO === 'simple'
  ? [{ whenContains: 'M7-TASK-SIMPLE', text: FINAL_TEXT_SIMPLE }]
  : SCENARIO === 'lead-approval'
    ? leadApprovalScript
  : SCENARIO === 'nonfusion-approval'
    ? nonfusionScript
  : SCENARIO === 'deny'
    ? buildDenyScript(marker)
    : SCENARIO === 'stop'
      ? buildStopScript(marker)
      : SCENARIO === 'dual'
        ? [...buildScript(marker), { whenContains: 'M7-TASK-DUAL-B', text: FINAL_TEXT_DUAL_B }]
        : SCENARIO === 'lifecycle'
          ? buildLifecycleScript(marker)
          : SCENARIO === 'settings'
            ? buildSettingsScript()
            : SCENARIO === 'menu'
              ? buildMenuScript()
              : SCENARIO === 'stats'
                ? buildStatsScript()
                : buildScript(marker))
writeFileSync(scriptPath, scriptedProviderJson(script))
/** Scenario payload handed to the browser driver. */
const scenarioTasks = SCENARIO === 'settings'
  ? {
      provider: 'mock',
      model: SETTINGS_MODEL,
      newTaskText: TASK_TEXT_SETTINGS_NEW,
      newFinalText: FINAL_TEXT_SETTINGS_NEW,
      oldTaskText: TASK_TEXT_SETTINGS_OLD,
      oldFinalText: FINAL_TEXT_SETTINGS_OLD,
      autoOpenTaskText: TASK_TEXT_SETTINGS_AUTOOPEN,
      persistTaskText: TASK_TEXT_SETTINGS_PERSIST,
      persistFinalText: FINAL_TEXT_SETTINGS_PERSIST,
    }
  : SCENARIO === 'menu'
    ? {
        modelLabel: 'Mock Sidekick',
        effortLabel: 'High',
        resetLabel: '将本会话重置为部署默认值',
        deploymentLeadModel: 'mock/mock-lead',
        secondTaskText: TASK_TEXT_MENU_SECOND,
        secondFinalText: FINAL_TEXT_MENU_SECOND,
        thirdTaskText: TASK_TEXT_MENU_THIRD,
        thirdFinalText: FINAL_TEXT_MENU_THIRD,
        fourthTaskText: TASK_TEXT_MENU_FOURTH,
        fourthFinalText: FINAL_TEXT_MENU_FOURTH,
      }
  : {}
writeFileSync(scenarioPath, JSON.stringify({
  scenario: SCENARIO,
  taskText: targeted?.taskText ?? (SCENARIO === 'simple' ? TASK_TEXT_SIMPLE : SCENARIO === 'lead-approval' ? TASK_TEXT_LEAD_APPROVAL : SCENARIO === 'nonfusion-approval' ? TASK_TEXT_NONFUSION : SCENARIO === 'lifecycle' ? TASK_TEXT_LIFECYCLE : SCENARIO === 'settings' ? TASK_TEXT_SETTINGS : SCENARIO === 'menu' ? TASK_TEXT_MENU : SCENARIO === 'stats' ? TASK_TEXT_STATS : TASK_TEXT),
  taskProbe: SCENARIO === 'simple' ? 'M7-TASK-SIMPLE' : SCENARIO === 'lead-approval' ? 'M7-TASK-LEAD-APPROVAL' : SCENARIO === 'nonfusion-approval' ? 'M7-TASK-NONFUSION' : SCENARIO === 'lifecycle' ? 'M7-TASK-LIFECYCLE' : SCENARIO === 'settings' ? 'M7-TASK-SETTINGS-SIMPLE' : SCENARIO === 'menu' ? 'M7-TASK-MENU-1' : SCENARIO === 'stats' ? 'M7-TASK-STATS' : SCENARIO === 'dual' ? 'M6-TASK-ALLOW' : 'M6-TASK-ALLOW',
  finalText: targeted?.finalText ?? (SCENARIO === 'simple' ? FINAL_TEXT_SIMPLE : SCENARIO === 'lead-approval' ? FINAL_TEXT_LEAD_APPROVAL : SCENARIO === 'nonfusion-approval' ? FINAL_TEXT_NONFUSION : SCENARIO === 'lifecycle' ? FINAL_TEXT_LIFECYCLE : SCENARIO === 'settings' ? FINAL_TEXT_SETTINGS : SCENARIO === 'menu' ? FINAL_TEXT_MENU : SCENARIO === 'stats' ? FINAL_TEXT_STATS : SCENARIO === 'deny' ? FINAL_TEXT_DENY : FINAL_TEXT),
  secondTaskText: SCENARIO === 'dual' ? TASK_TEXT_DUAL_B : null,
  secondFinalText: SCENARIO === 'dual' ? FINAL_TEXT_DUAL_B : null,
  markerPath: marker,
  workspacePath: WORKSPACE,
  targeted: targeted !== null,
  tasks: scenarioTasks,
}, null, 2))
writeFileSync(overlayPath, [
  '- insert:',
  '    - id: fusion-scripted-llm',
  '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
  '      config:',
  '        provider: mock',
  '        script: ' + scriptPath,
  '        capture: ' + capturePath,
  '    - id: fusion-m6-approval-probe',
  '      name: ' + JSON.stringify(join(REPO, 'scripts', 'e2e', 'm6-approval-probe.mjs')),
  ...SCENARIO === 'tc-mixed-plan' ? [
    '      config:',
    '        todoProbe: true',
  ] : [],
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-lead',
  '- id: agent-preset-registry',
  '  config:',
  '    default: ' + (SCENARIO === 'nonfusion-approval' ? 'standard' : 'fusion'),
  '- id: workspace-controller',
  '  config:',
  '    documentsDirectory: ' + DOCUMENTS,
  '- id: sandbox-policy',
  '  config:',
  '    mode: ' + (SCENARIO === 'tc-incomplete-approval' ? 'workspace-write' : 'danger-full-access'),
  '    workspaceRoot: ' + WORKSPACE,
  '- id: approval',
  '  config:',
  '    policy: ask',
  '- id: permission',
  '  config:',
  '    defaultPreset: fusion-probe',
  '    presets:',
  '      read-only:',
  '        sandbox: read-only',
  '        approval: ask',
  '      workspace-write:',
  '        sandbox: workspace-write',
  '        approval: ask',
  '      danger-full-access:',
  '        sandbox: danger-full-access',
  '        approval: never',
  '      fusion-probe:',
  '        sandbox: ' + (SCENARIO === 'tc-incomplete-approval' ? 'workspace-write' : 'danger-full-access'),
  '        approval: ask',
  // The menu scenario needs distinct deployment defaults for the two roles so
  // the Session menu can prove it renders each role's own configuration. The
  // patch replaces the row's config wholesale, so the production approval
  // bridge stays explicitly on.
  ...SCENARIO === 'menu' ? [
    '- id: dsh-fusion-preset-service',
    '  config:',
    '    approvalBridge: hold',
    '    defaults:',
    '      lead:',
    '        provider: mock',
    '        model: mock-lead',
    '      sidekick:',
    '        provider: mock',
    '        model: mock-sidekick',
  ] : [],
].join('\n') + '\n')

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
const packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
check(packed.code === 0, 'the packed tarball installs through dsh plugin add', 'exit ' + String(packed.code))
const installed = installedPluginLocation(HOME, PROFILE, REPO)
check(installed.real !== null && installed.outsideRepo, 'the installed plugin resolves outside the repository', String(installed.real))
const patchText = installedPatch(HOME, PROFILE)
check(patchText.includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')
check(!patchText.includes('databasePath'), 'the installed production patch sets no test database path', 'installed cordis.patch.yml')

const port = await freePort()
// The allow and connection scenarios carry the formal transport interruption
// evidence; the other scenarios keep the plain connection so their state
// machines stay focused on the decision under test.
const TRANSPORT = SCENARIO === 'allow' || SCENARIO === 'connection' || SCENARIO === 'tc-incomplete-approval' ? createTcpProxy(port) : null
if (TRANSPORT !== null) await TRANSPORT.start()
const TRANSPORT_DIR = TRANSPORT === null ? null : join(HOME, 'transport-control')
if (TRANSPORT_DIR !== null) {
  rmSync(TRANSPORT_DIR, { recursive: true, force: true })
  mkdirSync(TRANSPORT_DIR, { recursive: true })
}
const BROWSER_URL = TRANSPORT === null ? null : url => url.replace('http://127.0.0.1:' + String(port), 'http://127.0.0.1:' + String(TRANSPORT.port))
let transportTask = null
let host = null
let hostLog = ''
let url = ''
let ui = null
let ui2 = null
let profilePatchAfterSave = ''

const browsers = createRunContext({ label: 'm7-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()

/** Start one real Web Host and append its output to the shared log. */
async function startHost() {
  host = await browsers.startHost({
    label: 'web-host',
    port,
    command: process.execPath,
    args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 60_000,
    cleanupPaths: [HOME],
  })
  hostLog += host.log()
  return host
}

/** Run one browser-driver phase on a parent-owned browser; a failure is a check, not a crash. */
async function runBrowserDrive(driveUrl, phase) {
  const browser = await browsers.launchBrowser('drive-' + phase, { profileDir: join(HOME, 'chrome-' + phase) })
  try {
    const drive = await runChildProcess(browsers, {
      label: 'browser-drive-' + phase,
      command: process.execPath,
      args: [driverPath, driveUrl, EVIDENCE, scenarioPath],
      cwd: REPO,
      env: {
        FUSION_CAPTURE_PATH: capturePath,
        FUSION_SCRIPT_PATH: scriptPath,
        M7_DRIVE_PHASE: phase,
        ...TRANSPORT_DIR === null ? {} : { FUSION_TRANSPORT_DIR: TRANSPORT_DIR },
        ...browsers.envForBrowser(browser),
      },
      timeoutMs: 30 * 60 * 1000,
    })
    if (drive.code !== 0) throw new Error('the browser drive exited ' + String(drive.code))
  } finally {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive-' + phase)
    if (failure !== null) check(false, failure)
  }
}

try {
  url = (await startHost()).url
  check(url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    const hit = hostLog.split('\n').filter(line => line.includes(warning)).slice(0, 2).join(' | ')
    check(!hostLog.includes(warning), 'the host composition activates without "' + warning + '"', hit)
  }
  const driveUrl = BROWSER_URL === null ? url : BROWSER_URL(url)
  check(driveUrl.startsWith('http://127.0.0.1'), 'the browser reaches the Host through a real TCP transport', driveUrl.replace(/token=.*/u, 'token=…'))
  if (TRANSPORT !== null && TRANSPORT_DIR !== null) {
    transportTask = (async () => {
      const deadline = Date.now() + 20 * 60 * 1000
      while (Date.now() < deadline) {
        if (existsSync(join(TRANSPORT_DIR, 'disconnect.request'))) {
          await TRANSPORT.stop()
          writeFileSync(join(TRANSPORT_DIR, 'disconnect.killed'), String(Date.now()))
          await orchestratorSleep(3000)
          await TRANSPORT.start()
          writeFileSync(join(TRANSPORT_DIR, 'disconnect.restored'), String(Date.now()))
          return
        }
        if (existsSync(join(EVIDENCE, 'ui.json'))) return
        await orchestratorSleep(200)
      }
    })()
  }
  await runBrowserDrive(driveUrl, '1')
  ui = existsSync(join(EVIDENCE, 'ui.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'ui.json'), 'utf8')) : null
  check(ui !== null && ui.error === undefined, 'the browser scenario completed without a driver failure', String(ui?.error ?? 'no ui.json'))
  if (ui !== null && ui.error !== undefined) throw new Error(ui.error)
  check(ui.hero?.menuObserved === true, 'the Fusion Hero chip opened its roster menu', JSON.stringify(ui.hero))
  const roster = Array.isArray(ui.hero?.items) ? ui.hero.items : []
  check(roster.some(item => /Fusion|融合/u.test(item)), 'the Hero roster offers the Fusion mode', JSON.stringify(roster))
  check(!roster.some(item => /Fusion Sidekick|fusion-sidekick/u.test(item)), 'the Hero roster never offers the internal Sidekick preset', JSON.stringify(roster))

  if (SCENARIO === 'settings' || SCENARIO === 'stats' || SCENARIO === 'tc-mixed-plan') {
    // Settings and statistics both have real Host-restart obligations. The
    // restart is generic; only the settings scenario additionally captures its
    // native configuration patch here.
    const patchFile = join(HOME, 'profiles', PROFILE, 'cordis.patch.yml')
    profilePatchAfterSave = existsSync(patchFile) ? readFileSync(patchFile, 'utf8') : ''
    cpSync(join(EVIDENCE, 'ui.json'), join(EVIDENCE, 'ui-phase1.json'))
    if ((SCENARIO === 'stats' || SCENARIO === 'tc-mixed-plan') && typeof ui?.panelFinal?.lead === 'string') {
      writeFileSync(scenarioPath, JSON.stringify({ ...JSON.parse(readFileSync(scenarioPath, 'utf8')), leadSessionId: ui.panelFinal.lead }, null, 2))
    }
    await browsers.stopHost(host)
    await orchestratorSleep(2500)
    url = (await startHost()).url
    check(url.startsWith('http://127.0.0.1'), 'the restarted real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
    await runBrowserDrive(url, '2')
    ui2 = existsSync(join(EVIDENCE, 'ui.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'ui.json'), 'utf8')) : null
    cpSync(join(EVIDENCE, 'ui.json'), join(EVIDENCE, 'ui-phase2.json'))
    check(ui2 !== null && ui2.error === undefined, 'the restarted browser scenario completed without a driver failure', String(ui2?.error ?? 'no ui.json'))
    if (ui2 !== null && ui2.error !== undefined) throw new Error(ui2.error)
  }

  if (targeted !== null) {
    check(ui.panelFinal?.lead && ui.panelFinal.lead === ui.panelAfterRefresh?.lead, 'the Packed client reopens the same Lead after refresh')
  } else if (SCENARIO === 'simple') {
    check(ui.panel !== null && ui.panel?.phase === 'lead-active', 'the simple Lead task reaches a legal Fusion phase', JSON.stringify(ui.panel))
    check(ui.paneCount === 0, 'no Sidekick pane is rendered for a task that needed no delegation', String(ui.paneCount))
    check(ui.rows?.length === 1, 'the simple task created exactly one Session row', JSON.stringify(ui.rows?.map(row => row.key)))
  } else if (SCENARIO === 'nonfusion-approval') {
    check(typeof ui.nativeApprovalBody === 'string' && /允许一次|Allow once/u.test(ui.nativeApprovalBody), 'the shipped native approval card is shown for an ordinary Session', String(ui.nativeApprovalBody).slice(0, 300))
    check(ui.fusionPanelPresent === false, 'no Fusion panel is created for an ordinary Session', String(ui.fusionPanelPresent))
    check(ui.paneCount === 0, 'no Fusion Sidekick pane is created for an ordinary Session', String(ui.paneCount))
    check(ui.marker === 'M6-APPROVAL-ALLOWED', 'the ordinary native decision executed the operation exactly once', String(ui.marker))
    check(ui.rows?.length === 1, 'the ordinary task created exactly one Session row', JSON.stringify(ui.rows?.map(row => row.key)))
  } else if (SCENARIO === 'lead-approval') {
    check(typeof ui.nativeApprovalBody === 'string' && /允许一次|Allow once/u.test(ui.nativeApprovalBody), 'the shipped native approval card is shown for the Lead', String(ui.nativeApprovalBody).slice(0, 300))
    check(ui.panel?.approvals === 0, 'the Lead approval never enters the Fusion-owned queue', JSON.stringify(ui.panel))
    check(ui.paneCount === 0, 'the Lead approval creates no Sidekick pane', String(ui.paneCount))
    check(ui.marker === 'M6-APPROVAL-ALLOWED', 'the native decision executed the Lead operation exactly once', String(ui.marker))
  } else if (SCENARIO === 'settings') {
    // E3-RF-02: the native plugins.bundle.config page is the only product entry
    // that writes the deployment defaults; a new Session freezes the saved value
    // while an existing Session keeps its own, and both survive a reload/restart.
    const settings = ui.settings ?? null
    const selects = settings?.selects ?? {}
    const requiredSelects = ['leadProvider', 'leadModel', 'leadEffort', 'sidekickProvider', 'sidekickModel', 'sidekickEffort']
    check(settings?.status === 'ready', 'the native Plugins page renders the Fusion settings section as ready', JSON.stringify({ status: settings?.status, dirty: settings?.dirty }))
    check(requiredSelects.every(name => selects[name] !== undefined), 'all six deployment-default selects render', JSON.stringify(Object.keys(selects)))
    const leadModelOptions = (selects.leadModel?.options ?? []).map(option => option.value)
    check(leadModelOptions.includes('mock-lead') && leadModelOptions.includes('mock-sidekick'), 'the Lead model select lists the native catalog models', JSON.stringify(leadModelOptions))
    check(selects.leadProvider !== undefined && selects.leadProvider.options.length > 0, 'the Lead provider select lists the native catalog provider', JSON.stringify(selects.leadProvider?.options?.map(option => option.value)))
    check(settings?.autoOpen === 'true', 'the auto-open preference starts at its documented default', String(settings?.autoOpen))
    check(Array.isArray(settings?.about) && settings.about.some(text => /0\.0\.0/u.test(text)) && settings.about.some(text => /0\.2\.2-rc\.5/u.test(text)), 'About reports the plugin version and the supported DSH release', JSON.stringify(settings?.about))
    check(settings?.save !== null && settings?.save !== undefined && /保存|Save/u.test(String(settings.save.text)), 'the native settings form footer renders the Save control', JSON.stringify(settings?.save))
    check(ui.settingsAfterModelChange?.selects?.leadModel?.value === SETTINGS_MODEL, 'the Lead default model is staged through the select', JSON.stringify(ui.settingsAfterModelChange?.selects?.leadModel))
    check(ui.autoOpenStaged === 'false' && ui.settingsDirty?.autoOpen === 'false', 'the auto-open preference is staged off', JSON.stringify({ staged: ui.autoOpenStaged, dirty: ui.settingsDirty?.autoOpen }))
    check(ui.settingsAfterSave?.dirty === 'false' && ui.settingsAfterSave?.saving === 'false', 'the save settles the native settings document', JSON.stringify({ dirty: ui.settingsAfterSave?.dirty, saving: ui.settingsAfterSave?.saving }))
    check(ui.settingsAfterSave?.selects?.leadModel?.value === SETTINGS_MODEL && ui.settingsAfterSave?.autoOpen === 'false', 'the saved defaults are re-read from the Host', JSON.stringify({ leadModel: ui.settingsAfterSave?.selects?.leadModel?.value, autoOpen: ui.settingsAfterSave?.autoOpen }))
    check(profilePatchAfterSave.includes('dsh-fusion-preset-service')
      && /lead:[\s\S]*?model: mock-sidekick/u.test(profilePatchAfterSave)
      && /autoOpenSidekick: false/u.test(profilePatchAfterSave)
      && profilePatchAfterSave.includes('approvalBridge: hold'), 'the profile cordis.patch.yml carries the saved defaults and keeps the approval bridge', profilePatchAfterSave.slice(0, 500))
    check(ui.settingsAfterReload?.selects?.leadModel?.value === SETTINGS_MODEL && ui.settingsAfterReload?.autoOpen === 'false', 'a page reload keeps the saved defaults', JSON.stringify({ leadModel: ui.settingsAfterReload?.selects?.leadModel?.value, autoOpen: ui.settingsAfterReload?.autoOpen }))
    const newSessionRequests = (ui.captureNewSession ?? []).filter(record => record.purpose === null || record.purpose === undefined)
    check(ui.panelNew?.lead !== undefined && newSessionRequests.some(record => record.sessionId === ui.panelNew.lead && record.model === SETTINGS_MODEL), 'a NEW Fusion Session first Lead request uses the saved default', JSON.stringify(newSessionRequests.map(record => ({ session: record.sessionId, model: record.model }))))
    const oldSessionRequests = (ui.captureOldSession ?? []).filter(record => record.purpose === null || record.purpose === undefined)
    check(oldSessionRequests.some(record => record.sessionId === ui.panel?.lead && record.model === 'mock-lead'), 'the OLD Session keeps its original frozen Lead model', JSON.stringify(oldSessionRequests.map(record => ({ session: record.sessionId, model: record.model }))))
    const menuNew = Array.isArray(ui.menuNewSession) ? ui.menuNewSession : []
    // Mapping A (ADR-0037): the native rows own the Lead model/effort and the
    // Fusion rows own the Sidekick; the retired two-layer 主导/协作 rows and the
    // session-wide reset entry no longer exist. Oracle migrated from them.
    check(menuNew.some(item => item.text.split('\n')[0] === '模型' || /^Model$/u.test(item.text.split('\n')[0])) && menuNew.some(item => item.text.startsWith('协作模型')) && menuNew.some(item => item.text.startsWith('协作推理强度')) && menuNew.some(item => /重置协作模型|Reset the Sidekick/u.test(item.text)), 'the new Session model menu renders the native Lead rows and the Fusion Sidekick rows', JSON.stringify(menuNew.map(item => item.text)))
    check(menuNew.every(item => !/^部署默认值$|^Deployment defaults$/u.test(item.text.trim()) && !/设为部署默认|Set deployment default/u.test(item.text)), 'the model menu exposes no deployment-default entry', JSON.stringify(menuNew.map(item => item.text)))
    check(ui.autoOpen?.paneCount === 0 && (ui.autoOpen?.panel?.sidekick ?? '') !== '', 'with auto-open off a new delegated Session starts without the Sidekick pane', JSON.stringify({ paneCount: ui.autoOpen?.paneCount, sidekick: ui.autoOpen?.panel?.sidekick }))
    const restartSettings = ui2?.settingsAfterRestart ?? null
    check(restartSettings?.status === 'ready' && restartSettings?.selects?.leadModel?.value === SETTINGS_MODEL && restartSettings?.autoOpen === 'false', 'the saved defaults survive a real Host restart', JSON.stringify({ status: restartSettings?.status, leadModel: restartSettings?.selects?.leadModel?.value, autoOpen: restartSettings?.autoOpen }))
    const persistRequests = (ui2?.capturePersistSession ?? []).filter(record => record.purpose === null || record.purpose === undefined)
    check(ui2?.panelPersist?.lead !== undefined && persistRequests.some(record => record.sessionId === ui2.panelPersist.lead && record.model === SETTINGS_MODEL), 'after the Host restart a new Session still freezes the saved default', JSON.stringify(persistRequests.map(record => ({ session: record.sessionId, model: record.model }))))
  } else if (SCENARIO === 'menu') {
    // E3-RF-01 migrated to ADR-0037 Mapping A: the Lead configuration lives in
    // the native 模型/推理等级 rows (the only Lead authority) and the Fusion
    // rows carry the Sidekick configuration; the retired two-layer 主导/协作
    // rows and the one-click Session reset no longer exist. The capture-verified
    // business assertions (independent model/effort writes reaching the next
    // real Lead request, return to the deployment default) are unchanged.
    const items = Array.isArray(ui.menuInitial?.items) ? ui.menuInitial.items : []
    const texts = items.map(item => item.text)
    const leadRow = texts.find(text => text.startsWith('模型') && !text.startsWith('协作')) ?? ''
    const sidekickRow = texts.find(text => text.startsWith('协作模型')) ?? ''
    check(/Mock Lead/u.test(leadRow), 'the native Lead row shows the Lead own configured model', leadRow)
    check(/Mock Sidekick/u.test(sidekickRow) && !/Mock Lead/u.test(sidekickRow), 'the Fusion Sidekick row shows the Sidekick own configured model', sidekickRow)
    check(texts.some(text => text.startsWith('推理等级') && !text.startsWith('协作')), 'the first layer lists the native Lead effort', JSON.stringify(texts))
    check(texts.some(text => text.startsWith('协作推理强度')), 'the first layer lists the Fusion Sidekick effort', JSON.stringify(texts))
    check(texts.some(text => text.startsWith('重置协作模型')), 'the first layer offers the Fusion Sidekick reset action', JSON.stringify(texts))
    const layerModels = (ui.menuLayerModels ?? []).map(item => item.text)
    check(layerModels.some(text => text.includes('Mock Lead')) && layerModels.some(text => text.includes('Mock Sidekick')), 'a role submenu lists the native catalog models', JSON.stringify(layerModels))
    const layerEfforts = (ui.menuLayerEfforts ?? []).map(item => item.text)
    check(layerEfforts.some(text => /High/u.test(text)) && layerEfforts.some(text => /Low/u.test(text)) && layerEfforts.some(text => /Medium/u.test(text)), 'a role submenu lists the model real efforts', JSON.stringify(layerEfforts))
    const menuLists = [ui.menuInitial, ui.menuAfterModel, ui.menuAfterEffort, ui.menuAfterReset, { items: ui.menuLeadEfforts }]
    check(menuLists.every(menu => (menu?.items ?? []).every(item => !/^部署默认值$|^Deployment defaults$/u.test(item.text.trim()) && !/设为部署默认|Set deployment default/u.test(item.text))), 'no deployment-default entry exists anywhere in the menu', 'checked first layer, model/effort layers and after reset')
    const afterModelLead = (ui.menuAfterModel ?? []).map(item => item.text).find(text => text.startsWith('模型') && !text.startsWith('协作')) ?? ''
    check(afterModelLead.includes('Mock Sidekick'), 'the native Lead row reflects the selected Lead model', afterModelLead)
    const afterModelSidekick = (ui.menuAfterModel ?? []).map(item => item.text).find(text => text.startsWith('协作模型')) ?? ''
    check(afterModelSidekick.includes('Mock Sidekick'), 'the Fusion Sidekick row keeps its own configuration after the Lead change', afterModelSidekick)
    const afterEffort = (ui.menuAfterEffort ?? []).map(item => item.text).find(text => text.startsWith('推理等级') && !text.startsWith('协作')) ?? ''
    check(/high/iu.test(afterEffort), 'the native Lead effort row reflects the selected effort', afterEffort)
    const afterReset = (ui.menuAfterReset ?? []).map(item => item.text)
    const resetLead = afterReset.find(text => text.startsWith('模型') && !text.startsWith('协作')) ?? ''
    const resetEffort = afterReset.find(text => text.startsWith('推理等级') && !text.startsWith('协作')) ?? ''
    // Mapping A: re-selecting the deployment defaults through the native rows
    // is the user-level equivalent of the retired one-click Lead reset; the
    // capture assertion below proves the next request carries the default.
    check(resetLead.includes('Mock Lead') && /medium|默认|Default/iu.test(resetEffort), 're-selecting the deployment defaults returns the Session rows to the default configuration', JSON.stringify({ lead: resetLead, effort: resetEffort }))
    const sidekickRows = ui.menuSidekickRows?.rows ?? []
    check(sidekickRows.some(row => row.kind === 'model') && sidekickRows.some(row => row.kind === 'effort') && sidekickRows.some(row => row.kind === 'reset'), 'the Fusion Sidekick model/effort/reset rows render in the native menu', JSON.stringify(sidekickRows))
    check(ui.menuInitial?.error === null, 'no model-menu command failure was reported', String(ui.menuInitial?.error))
    const leadRequests = (ui.capture ?? []).filter(record => (record.purpose === null || record.purpose === undefined) && record.sessionId === ui.panel?.lead)
    check(leadRequests.length === 4, 'the menu scenario issued one real Lead request per step', JSON.stringify(leadRequests.map(record => ({ model: record.model, effort: record.reasoningEffort }))))
    check(leadRequests[0]?.model === 'mock-lead' && leadRequests[0]?.reasoningEffort === 'medium', 'the first request uses the frozen deployment default', JSON.stringify(leadRequests[0] ?? null))
    check(leadRequests[1]?.model === 'mock-sidekick', 'selecting a Lead model changes the next Lead request', JSON.stringify(leadRequests[1] ?? null))
    check(leadRequests[2]?.model === 'mock-sidekick' && leadRequests[2]?.reasoningEffort === 'high', 'selecting a Lead effort changes the next Lead request effort', JSON.stringify(leadRequests[2] ?? null))
    check(leadRequests[3]?.model === 'mock-lead' && leadRequests[3]?.reasoningEffort === 'medium', 'Reset returns the next Lead request to the deployment default', JSON.stringify(leadRequests[3] ?? null))
  } else if (SCENARIO === 'stats') {
    // E3-RF-04: the folded statistics block follows real native Lead/Sidekick
    // turns, covers the historical Sidekick scope and never double counts.
    const early = ui.statsEarly ?? null
    const finalStats = ui.statsFinal ?? ui.panelFinal?.stats ?? null
    check(finalStats !== null && ['complete', 'partial'].includes(String(finalStats?.coverage)), 'the statistics block reports its coverage', JSON.stringify({ early: early?.coverage, final: finalStats?.coverage }))
    check(typeof finalStats?.turnsNumber === 'number' && finalStats.turnsNumber > 0, 'the statistics block reports real native turns', JSON.stringify(finalStats?.turns ?? null))
    check(typeof finalStats?.tokensNumber === 'number' && finalStats.tokensNumber > 0, 'the statistics block reports real native tokens', JSON.stringify(finalStats?.tokens ?? null))
    check(early !== null && finalStats !== null && finalStats.turnsNumber > early.turnsNumber, 'turns increase after the real Lead and Sidekick turns', JSON.stringify({ early: early?.turns, final: finalStats?.turns }))
    check(early !== null && finalStats !== null && finalStats.tokensNumber > early.tokensNumber, 'tokens increase after the real Lead and Sidekick turns', JSON.stringify({ early: early?.tokens, final: finalStats?.tokens }))
    check(typeof finalStats?.sidekickSessions === 'number' && finalStats.sidekickSessions > 0, 'the statistics scope includes historical Sidekick Sessions', String(finalStats?.sidekickSessions))
    const refreshed = ui.panelAfterRefresh?.stats ?? null
    check(refreshed !== null && refreshed.turnsNumber === finalStats?.turnsNumber && refreshed.tokensNumber === finalStats?.tokensNumber, 'a page refresh does not double-count the folded counters', JSON.stringify({ before: { turns: finalStats?.turns, tokens: finalStats?.tokens }, after: { turns: refreshed?.turns, tokens: refreshed?.tokens } }))
    check(refreshed !== null && refreshed.sidekickSessions === finalStats?.sidekickSessions, 'a page refresh keeps the same Sidekick scope', JSON.stringify({ before: finalStats?.sidekickSessions, after: refreshed?.sidekickSessions }))
    check(['complete', 'partial'].includes(String(refreshed?.coverage)), 'the refreshed statistics block keeps an honest coverage', String(refreshed?.coverage))
    const sidekickRequests = (ui.capture ?? []).filter(record => (record.purpose === null || record.purpose === undefined) && record.sessionId !== ui.panelFinal?.lead)
    check(sidekickRequests.length >= 2 && new Set(sidekickRequests.map(record => record.sessionId)).size >= 2, 'both Sidekick Sessions issued real model requests', JSON.stringify(sidekickRequests.map(record => ({ session: record.sessionId, model: record.model }))))
  } else {
    check(typeof ui.panelPending?.approvalId === 'string' && ui.panelPending.approvalId.startsWith('approval_'), 'the strip names the native approval occurrence', String(ui.panelPending?.approvalId))
    // M8-B2 hardened approval surface: the operation facts are visible card
    // text without hover, the model reason lives in the separate warning hover
    // detail, and exactly two decision buttons exist with no Always escape.
    if (ui.approvalCardSurface !== null && ui.approvalCardSurface !== undefined) {
      const surface = ui.approvalCardSurface
      const firstFactLine = typeof surface.facts === 'string' ? surface.facts.split('\n')[0] : ''
      check(firstFactLine.length > 0 && surface.visible.includes(firstFactLine), 'the approval card shows the operation facts as visible text without hover', JSON.stringify({ fact: firstFactLine.slice(0, 120), visible: surface.visible.slice(0, 300) }))
      check(typeof surface.facts === 'string' && surface.facts.includes('allow.txt') && surface.visible.includes('allow.txt'), 'the approval card facts keep the governed marker path visible', JSON.stringify(surface.visible.slice(0, 300)))
      if (typeof surface.reason === 'string' && surface.reason.length > 0) {
        check(!surface.visible.includes(surface.reason), 'the model reason never replaces the visible operation facts', JSON.stringify({ reason: surface.reason.slice(0, 120) }))
        check(typeof ui.approvalWarningDetail === 'string' && ui.approvalWarningDetail.includes(surface.reason), 'the model reason is shown separately in the warning detail', JSON.stringify({ reason: surface.reason.slice(0, 120) }))
        check(typeof ui.approvalWarningDetail === 'string' && ui.approvalWarningDetail.includes(firstFactLine), 'the warning detail keeps the operation facts as its last emphasis', JSON.stringify({ fact: firstFactLine.slice(0, 120) }))
      }
    }
    if (ui.approvalDecisionButtons !== null && ui.approvalDecisionButtons !== undefined) {
      const enabled = ui.approvalDecisionButtons.buttons.filter(button => !button.disabled && button.visible && (/允许一次|Allow once|拒绝|Reject/u.test(button.text)))
      check(enabled.length === 2, 'the approval card offers exactly two decision buttons', JSON.stringify(ui.approvalDecisionButtons.buttons))
      check(enabled.some(button => /允许一次|Allow once/u.test(button.text)) && enabled.some(button => /拒绝|Reject/u.test(button.text)), 'the two decision buttons are Reject and Allow once', JSON.stringify(enabled.map(button => button.text)))
      check(!ui.approvalDecisionButtons.buttons.some(button => /Always|始终|总是/u.test(button.text)), 'the approval card never offers an Always button', JSON.stringify(ui.approvalDecisionButtons.buttons.map(button => button.text)))
    }
    check(typeof ui.paneAddress === 'string' && ui.paneAddress.startsWith('dsh-resource://fusionchat/'), 'the Sidekick pane carries its scoped resource address', String(ui.paneAddress))
    check(typeof ui.paneText === 'string' && ui.paneText.includes('Execute the delegated batch now'), 'the Sidekick pane renders the real native conversation', String(ui.paneText).slice(0, 120))
    check(typeof ui.readOnly === 'string' && ui.readOnly.length > 0, 'the Sidekick composer is replaced by the read-only notice', String(ui.readOnly).slice(0, 120))
    check(ui.treeDot === true, 'the owning Lead row shows the native pending-approval warning', JSON.stringify(ui.rowsPending))
    check(ui.files?.guideVisible === true, 'the native right-column guide is available beside the Sidekick', JSON.stringify(ui.files))
    check(ui.files?.readmeVisible === true, 'the native Files pane opens beside the Sidekick pane', JSON.stringify(ui.files))
    check(ui.afterHide?.paneCount === 0 && ui.afterHide?.panel?.approvals === 1, 'hiding the Sidekick leaves the approval actionable in the Lead', JSON.stringify(ui.afterHide))
    check(ui.afterHide?.filesVisible === true, 'hiding the Sidekick does not close the native Files pane', JSON.stringify(ui.afterHide?.filesVisible))
    check(ui.afterShow?.paneCount > 0, 'the Sidekick pane can be restored from the Lead', JSON.stringify(ui.afterShow))
    check(ui.panelFinal?.approvals === 0, 'the decided approval leaves the Lead strip', JSON.stringify(ui.panelFinal))
    check(ui.treeDotFinal === false, 'the native warning disappears after the last pending interaction ends', JSON.stringify(ui.rowsFinal))
    // Mapping A (ADR-0037, DEC-B1-02): the native Model Selector owns the Lead
    // Model/Effort; Fusion contributes only the Sidekick Model/Effort/Reset rows
    // through conversation.input.model.options. Oracle migrated from the retired
    // M7 two-layer menu (see the M8-B2 plan, R0-02/R0-03).
    const menuRoot = ui.modelMenu?.root ?? { rows: [], native: [] }
    const menuKinds = menuRoot.rows.map(row => row.kind)
    const menuModels = Array.isArray(ui.modelMenu?.models) ? ui.modelMenu.models : []
    check(['model', 'effort', 'reset'].every(kind => menuKinds.includes(kind)), 'the native model menu exposes the Sidekick Model, Effort and Reset rows', JSON.stringify(ui.modelMenu ?? null))
    check(menuRoot.native.some(text => /Mock Lead|mock-lead/u.test(text)) || ui.panelPending?.controls?.model !== null, 'the native model menu keeps the native Lead Model/Effort rows', JSON.stringify(menuRoot.native))
    check(menuRoot.rows.every(row => row.disabled === false), 'the Sidekick rows are writable while the Lead is initialized and connected', JSON.stringify(menuRoot.rows))
    check(menuModels.some(item => /Mock Lead|mock-lead/u.test(item)), 'the Sidekick model second-level menu lists the native catalog models', JSON.stringify(menuModels).slice(0, 300))

    // Product surfaces of the formal workbench: a real status line, independent
    // Stop next to Send, the read-only plan and the folded statistics.
    check(typeof ui.panelPending?.status === 'string' && ui.panelPending.status.length > 0, 'the Lead strip reads a real collaboration state', JSON.stringify(ui.panelPending?.status))
    check(ui.panelPending?.statusDock === true, 'the current Status Dock control surface is rendered in the Lead panel', JSON.stringify({ statusDock: ui.panelPending?.statusDock }))
    check(ui.panelPending?.stop !== null && ui.panelPending?.stop !== undefined, 'overall Stop is an independent control in the current Status Dock', JSON.stringify(ui.panelPending?.stop))
    check(ui.panelPending?.nativeModel !== null && ui.panelPending?.nativeModel !== undefined, 'the native Model Selector is reachable from the composer', JSON.stringify(ui.panelPending?.nativeModel))
    check(ui.panelPending?.offline === false, 'the connected strip is not marked offline', JSON.stringify(ui.panelPending?.offline))
    const planText = typeof ui.panelPending?.plan?.text === 'string' ? ui.panelPending.plan.text : ''
    if (ui.panelPending?.plan !== null && ui.panelPending?.plan !== undefined) {
      check(typeof ui.panelPending.plan.accepted === 'number' && typeof ui.panelPending.plan.total === 'number'
        && ui.panelPending.plan.accepted <= ui.panelPending.plan.total, 'the plan bar shows the accepted/total task counts', JSON.stringify(ui.panelPending.plan))
      check(!/%|进度条|progress/iu.test(planText), 'the plan bar shows no percentage or progress bar', planText.slice(0, 200))
      check(!/编辑|edit/iu.test(planText), 'the plan bar offers no edit entry', planText.slice(0, 200))
    }
    const statsText = typeof ui.panelFinal?.stats?.text === 'string' ? ui.panelFinal.stats.text : ''
    const statsTurns = ui.panelFinal?.stats?.turns
    const statsTokens = ui.panelFinal?.stats?.tokens
    check(statsText.length > 0, 'the statistics block is rendered', statsText.slice(0, 200))
    check((statsTurns !== null && statsTurns !== undefined && statsTurns !== '') || (statsTokens !== null && statsTokens !== undefined && statsTokens !== ''),
      'the statistics block reports real native counters', JSON.stringify({ turns: statsTurns, tokens: statsTokens }))

    // Real transport loss: the view is a stale snapshot and every write
    // affordance is disabled; the reconnect re-confirms the authority.
    if (SCENARIO === 'allow' || SCENARIO === 'connection') {
      const gating = ui.connectionGating
      check(gating?.available === true, 'a real transport interruption was executed', JSON.stringify(gating?.error ?? gating?.available))
      check(gating?.offlinePanel?.offline === true, 'losing the transport marks the view as a stale snapshot', JSON.stringify(gating?.offlinePanel?.offline))
      check(gating?.offlinePanel?.controls?.online === false, 'disconnected run controls report offline', JSON.stringify(gating?.offlinePanel?.controls))
      // A reachable native menu is not a write qualification: Sidekick writes are
      // enabled only while every row reports writable.
      const sidekickWritable = (menu, trigger) => trigger?.disabled !== true && Array.isArray(menu?.root?.rows) && menu.root.rows.length === 3 && menu.root.rows.every(row => row.disabled === false)
      check(!sidekickWritable(gating?.offlineMenu, gating?.offlinePanel?.controls?.model), 'the Sidekick model rows are not a write affordance while disconnected', JSON.stringify({ trigger: gating?.offlinePanel?.controls?.model, menu: gating?.offlineMenu }))
      check(gating?.offlinePanel?.approvalDecidable === 'false', 'a stale approval is not decidable while disconnected', JSON.stringify(gating?.offlinePanel?.approvalDecidable))
      check(gating?.offlinePanel?.message === null, 'no command was queued or replayed while disconnected', String(gating?.offlinePanel?.message))
      check(gating?.offlinePanel?.offlineNotice !== null && gating?.offlinePanel?.offlineNotice !== undefined
        && ['unknown', 'disconnected', 'connecting', 'synchronizing', 'unresponsive'].includes(String(gating.offlinePanel.offlineNotice.readiness)), 'the offline notice reports the honest readiness phase', JSON.stringify(gating?.offlinePanel?.offlineNotice))
      check(gating?.offlinePanel?.recover === null || gating?.offlinePanel?.recover?.confirm?.disabled === true, 'the Recovery confirmation is not offered while disconnected', JSON.stringify(gating?.offlinePanel?.recover))
      check(/连接已断开|Disconnected/u.test(String(gating?.offlineBody ?? '')), 'the stale snapshot is labelled as disconnected', String(gating?.offlineBody ?? '').slice(0, 200))
      check(gating?.onlinePanel?.offline === false, 'reconnecting restores the live view', JSON.stringify(gating?.onlinePanel?.offline))
      check(gating?.onlinePanel?.controls?.online === true, 'the reconnected controls are writable again', JSON.stringify(gating?.onlinePanel?.controls))
      check(sidekickWritable(gating?.onlineMenu, gating?.onlinePanel?.controls?.model), 'the Sidekick model rows are writable again after the authoritative re-sync', JSON.stringify({ trigger: gating?.onlinePanel?.controls?.model, menu: gating?.onlineMenu }))
      check(gating?.onlinePanel?.offlineNotice === null, 'the reconnect clears the offline readiness notice', JSON.stringify(gating?.onlinePanel?.offlineNotice))
      check(gating?.onlinePanel?.approvalDecidable === 'true', 'reconnecting restores the authoritative decision affordance', JSON.stringify(gating?.onlinePanel?.approvalDecidable))
      check(Number(gating?.stateVersionOnline) >= Number(gating?.stateVersionBefore), 'the reconnect re-confirms the same or a refreshed authoritative projection', JSON.stringify({ before: gating?.stateVersionBefore, offline: gating?.stateVersionOffline, online: gating?.stateVersionOnline }))
      check(gating?.captureBefore === gating?.captureAfter, 'the transport interruption and reconnect issued no model request', String(gating?.captureBefore) + ' -> ' + String(gating?.captureAfter))
    }

    // A complete handoff never claims acceptance on its own. Only scenarios that
    // really delivered a completion can assert the note.
    const handedOffComplete = Array.isArray(ui.handoffCards) && ui.handoffCards.some(card => card.kind === 'complete' && card.phase === 'delivered')
    if (handedOffComplete) {
      const acceptanceNotes = Array.isArray(ui.panelFinal?.handoffAcceptance) ? ui.panelFinal.handoffAcceptance : []
      check(acceptanceNotes.length > 0 && acceptanceNotes.every(note => note === 'separate-decision'), 'a completion handoff is shown as a separate decision from acceptance', JSON.stringify(acceptanceNotes))
    }

    if (SCENARIO === 'lifecycle') {
      const history = ui.history ?? {}
      const entries = Array.isArray(history.entries) ? history.entries : []
      // The selector lists the historical identities; the current one is shown,
      // not offered as history.
      check(entries.length >= 1, 'the history selector lists the earlier Sidekicks of the domain', JSON.stringify(entries))
      check(entries.every(entry => entry.disabled === false), 'a historical Sidekick entry is selectable', JSON.stringify(entries))
      check(history.opened === true && history.clicked === true, 'the history selector opens a historical Sidekick', JSON.stringify({ opened: history.opened, clicked: history.clicked }))
      check(typeof history.historicalAddress === 'string' && history.historicalAddress !== history.currentAddress, 'the historical Sidekick is shown in the pane', JSON.stringify({ current: history.currentAddress, historical: history.historicalAddress }))
      check(history.historicalPanel?.workbench?.viewingHistory === true, 'the historical view is marked as read-only history', JSON.stringify(history.historicalPanel?.workbench))
      check(/历史|Historical|只读/u.test(String(history.historicalBody ?? '')), 'the historical pane carries the read-only history notice', String(history.historicalBody ?? '').slice(0, 200))
      check(history.returned === true && history.returnedAddress === history.currentAddress, 'return to current restores the current Sidekick', JSON.stringify({ returned: history.returned, address: history.returnedAddress, current: history.currentAddress }))
      check(history.captureBefore === history.captureAfter, 'opening history and returning issues no model request', String(history.captureBefore) + ' -> ' + String(history.captureAfter))
      const finalPlan = ui.planFinal
      check(finalPlan === null || finalPlan === undefined || finalPlan.accepted <= finalPlan.total, 'the final plan counts stay consistent', JSON.stringify(finalPlan))
    }
  }

  const capture = existsSync(capturePath)
    ? readFileSync(capturePath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : []
  check(ui.captureBeforeRefresh === ui.captureAfterRefresh, 'a page refresh issues no model request', String(ui.captureBeforeRefresh) + ' -> ' + String(ui.captureAfterRefresh))
  check(ui.panelAfterRefresh !== null || SCENARIO === 'stop' || SCENARIO === 'nonfusion-approval', 'the projection rebuilds after the refresh', JSON.stringify(ui.panelAfterRefresh))
  if (targeted === null && SCENARIO !== 'simple' && SCENARIO !== 'lead-approval' && SCENARIO !== 'nonfusion-approval') {
    check(ui.reconnect !== undefined, 'the browser recorded a real transport reconnect', JSON.stringify(ui.reconnect?.panel ?? null))
    check(ui.reconnect?.captureAfter === ui.reconnect?.captureBefore, 'a real reconnect issues no model request', String(ui.reconnect?.captureBefore) + ' -> ' + String(ui.reconnect?.captureAfter))
    check(ui.reconnect?.panel?.lead === ui.panelFinal?.lead, 'the reconnected client returns to the same Lead projection', JSON.stringify(ui.reconnect?.panel))
    check(ui.reconnect?.rows?.length === ui.rowsFinal?.length, 'the reconnected client keeps the same native Session rows', String(ui.reconnect?.rows?.length) + ' / ' + String(ui.rowsFinal?.length))
    if (SCENARIO !== 'menu') {
      check(ui.handoffCards?.some(card => card.kind === 'delegate'), 'the real conversation renders an independent handoff card', JSON.stringify(ui.handoffCards))
    }
    check(ui.handoffCardsAfterRefresh?.length === ui.handoffCards?.length, 'the handoff card is rebuilt from the log without duplication', JSON.stringify(ui.handoffCardsAfterRefresh))
  }

  const sessions = readSessions(HOME)
  const routes = providerRoutes(sessions)
  const domain = readDomain(findFusionDatabase(HOME, PROFILE))
  const collaboration = domain?.collaboration?.[0]
  const sidekicks = routes.filter(route => route.preset === 'fusion-sidekick')
  if (SCENARIO === 'nonfusion-approval') {
    check(routes.every(route => route.preset !== 'fusion'), 'the ordinary Session does not run the Fusion preset', JSON.stringify(routes))
    check(routes.length === 1, 'the ordinary scenario created exactly one native Session', JSON.stringify(routes))
  } else {
    check(routes.some(route => route.preset === 'fusion' && route.parent === null), 'the user-visible Lead Session runs the Fusion preset', JSON.stringify(routes))
  }
  if (targeted !== null) {
    verifyTargeted({ ui, ui2, domain, sessions, sidekicks, capture, marker, workspace: WORKSPACE, check, name: SCENARIO })
  } else if (SCENARIO === 'nonfusion-approval') {
    check(sidekicks.length === 0, 'the ordinary Session created no Sidekick Session', JSON.stringify(sidekicks))
    check(domain === null || domain.approvals?.length === 0, 'the ordinary native approval created no Fusion approval row', String(domain?.approvals?.length))
    check(domain === null || domain.activations?.length === 0, 'the ordinary native approval created no Fusion activation', String(domain?.activations?.length))
    check(existsSync(marker) && readFileSync(marker, 'utf8').trim() === ALLOW_MARKER, 'the ordinary native approval wrote the marker exactly once', marker)
    const mainRequests = capture.filter(record => record.purpose === null || record.purpose === undefined)
    check(mainRequests.length >= 1, 'the ordinary Session issued a real conversational model request', JSON.stringify(capture.map(record => record.purpose)))
  } else if (SCENARIO === 'simple') {
    check(sidekicks.length === 0, 'the simple task created no Sidekick Session', JSON.stringify(sidekicks))
    const mainRequests = capture.filter(record => record.purpose === null || record.purpose === undefined)
    check(mainRequests.length === 1, 'the simple task issued exactly one conversational model request', JSON.stringify(capture.map(record => record.purpose)))
    check(capture.every(record => record.purpose === null || record.purpose === 'session-title'), 'no Fusion-specific auxiliary model request was created', JSON.stringify(capture.map(record => record.purpose)))
  } else if (SCENARIO === 'lifecycle') {
    check(sidekicks.length === 2, 'the lifecycle scenario created two Sidekick Sessions', JSON.stringify(sidekicks))
    check(domain?.approvals?.length === 1 && domain.approvals[0]?.state === 'allowed', 'the guarded read was authorized exactly once', JSON.stringify(domain?.approvals))
    check(existsSync(marker) && readFileSync(marker, 'utf8').trim() === ALLOW_MARKER, 'the authorized guarded read wrote the marker exactly once', marker)
  } else if (SCENARIO === 'lead-approval') {
    check(sidekicks.length === 0, 'the Lead-native approval created no Sidekick Session', JSON.stringify(sidekicks))
    check(domain?.approvals?.length === 0, 'the Lead native approval created no Fusion approval row', String(domain?.approvals?.length))
    check(domain?.activations?.length === 0, 'the Lead native approval created no Sidekick activation', String(domain?.activations?.length))
    check(existsSync(marker) && readFileSync(marker, 'utf8').trim() === ALLOW_MARKER, 'the Lead-native approval wrote the marker exactly once', marker)
  } else if (SCENARIO === 'settings') {
    // Four Fusion Lead Sessions (baseline, saved-default, auto-open, restarted)
    // and the one delegated Sidekick; the durable snapshots prove which default
    // each Session froze.
    check(sidekicks.length === 1, 'the settings scenario created exactly one delegated Sidekick Session', JSON.stringify(sidekicks))
    check(routes.filter(route => route.preset === 'fusion').length === 4, 'the settings scenario created four Fusion Lead Sessions across both Host phases', JSON.stringify(routes))
    const overrides = domain?.routeOverrides ?? []
    const overrideOf = (leadId, role) => overrides.find(row => String(row.lead_session_id) === String(leadId) && String(row.role) === role)
    check(overrideOf(ui.panel?.lead, 'lead')?.model === 'mock-lead', 'the baseline Session froze the original Lead default', JSON.stringify(overrideOf(ui.panel?.lead, 'lead')))
    check(overrideOf(ui.panelNew?.lead, 'lead')?.model === SETTINGS_MODEL, 'the new Session froze the saved Lead default', JSON.stringify(overrideOf(ui.panelNew?.lead, 'lead')))
    check(overrideOf(ui.autoOpen?.panel?.lead, 'lead')?.model === SETTINGS_MODEL, 'the auto-open Session froze the saved Lead default', JSON.stringify(overrideOf(ui.autoOpen?.panel?.lead, 'lead')))
    check(overrideOf(ui2?.panelPersist?.lead, 'lead')?.model === SETTINGS_MODEL, 'the post-restart Session froze the saved Lead default', JSON.stringify(overrideOf(ui2?.panelPersist?.lead, 'lead')))
    check(overrides.filter(row => String(row.role) === 'lead').every(row => String(row.provider) === 'mock'), 'every frozen Lead snapshot names the real provider', JSON.stringify(overrides.map(row => ({ role: row.role, model: row.model }))))
  } else if (SCENARIO === 'menu') {
    check(sidekicks.length === 0, 'the menu scenario created no Sidekick Session', JSON.stringify(sidekicks))
    const overrides = domain?.routeOverrides ?? []
    const leadOverride = overrides.find(row => String(row.lead_session_id) === String(ui.panelFinal?.lead) && String(row.role) === 'lead')
    const sidekickOverride = overrides.find(row => String(row.lead_session_id) === String(ui.panelFinal?.lead) && String(row.role) === 'sidekick')
    // Mapping A: route_overrides.lead is the frozen initialization snapshot,
    // never live authority — the native re-selections must not rewrite it, so
    // the row proves the freeze survived the whole menu journey unchanged while
    // the capture assertions above prove the live requests really returned to
    // the deployment default.
    check(leadOverride?.model === 'mock-lead', 'the frozen initialization snapshot keeps the deployment default Lead model through every native re-selection', JSON.stringify(leadOverride))
    check(sidekickOverride?.model === 'mock-sidekick', 'the Session snapshot keeps the Sidekick own frozen model', JSON.stringify(sidekickOverride))
    check(String(leadOverride?.reasoning_effort) === 'medium', 'the frozen initialization snapshot keeps the resolved deployment default effort', String(leadOverride?.reasoning_effort))
    check((domain?.approvals?.length ?? 0) === 0, 'the menu scenario created no approval occurrence', String(domain?.approvals?.length))
  } else if (SCENARIO === 'stats') {
    check(sidekicks.length === 2, 'the stats scenario created two real Sidekick Sessions', JSON.stringify(sidekicks))
    check(domain?.acceptances?.length === 3, 'both batches and the global acceptance completed through the formal flow', JSON.stringify(domain?.acceptances?.map(row => row.verdict)))
    check((domain?.approvals?.length ?? 0) === 0, 'the stats scenario needed no approval occurrence', String(domain?.approvals?.length))
    check((domain?.interventions?.length ?? 0) === 0, 'the stats scenario had no runtime fallback intervention', String(domain?.interventions?.length))
    // The pill dialog is unmistakably the collaboration-domain scope: the scope
    // caption names the folded Sidekick sessions, the per-role rows carry real
    // counters, and the native pills beside it keep their Lead-only meaning.
    const dialog = ui.statsDialog
    check(typeof dialog?.scope === 'string' && dialog.scope.length > 0 && /Sidekick/u.test(dialog.scope), 'the statistics dialog opens with the collaboration scope caption', JSON.stringify(dialog?.scope))
    check(Array.isArray(dialog?.roles) && dialog.roles.length >= 2 && dialog.roles.every(row => typeof row.text === 'string' && row.text.length > 0), 'the statistics dialog lists real per-role rows', JSON.stringify(dialog?.roles))
    const usagePill = (ui.nativePills ?? []).find(pill => pill.kind === 'usage')
    const fusionTokens = ui.panelFinal?.stats?.tokensNumber
    check(usagePill !== undefined, 'the native usage pill stays beside the Fusion pill', JSON.stringify(ui.nativePills))
    if (usagePill !== undefined && typeof fusionTokens === 'number') {
      const nativeTokens = Number((usagePill.text.match(/(\d+)/u) ?? [])[1])
      check(Number.isFinite(nativeTokens) && fusionTokens > nativeTokens, 'the Fusion pill folds more than the Lead-only native usage pill', JSON.stringify({ native: usagePill.text, fusion: fusionTokens }))
    }
    check(ui.statsDialogClosedEscape === true && ui.statsDialogClosedOutside === true, 'the statistics dialog closes by both Escape and an outside click', JSON.stringify({ escape: ui.statsDialogClosedEscape, outside: ui.statsDialogClosedOutside }))
    check(ui.captureBeforeStatsDialog === ui.captureAfterStatsDialog, 'the current-sidekick route command plus opening and closing the statistics dialog issues no model request', String(ui.captureBeforeStatsDialog) + ' -> ' + String(ui.captureAfterStatsDialog))
    const sidekickRequestsForModel = (ui.capture ?? []).filter(record => (record.purpose === null || record.purpose === undefined) && record.sessionId !== ui.panelFinal?.lead)
    const sidekickHistoricalModels = [...new Set(sidekickRequestsForModel.map(record => record.model))]
    check(sidekickHistoricalModels.length === 1 && sidekickHistoricalModels[0] === 'mock-lead', 'the historical Sidekick requests used the recorded mock-lead model', JSON.stringify(sidekickRequestsForModel.map(record => ({ session: record.sessionId, model: record.model }))))
    check(typeof dialog?.text === 'string' && dialog.text.includes('mock/mock-lead') && !dialog.text.includes('mock/mock-sidekick'), 'changing the current Sidekick configuration does not rewrite the historical request model shown by statistics', String(dialog?.text).slice(0, 500))
    const finalStatsForRestart = ui.statsFinal ?? ui.panelFinal?.stats ?? null
    check(ui2?.statsAfterRestart !== null && ui2.statsAfterRestart.turnsNumber === finalStatsForRestart?.turnsNumber && ui2.statsAfterRestart.tokensNumber === finalStatsForRestart?.tokensNumber, 'a real Host restart does not double-count the folded statistics', JSON.stringify({ before: { turns: finalStatsForRestart?.turnsNumber, tokens: finalStatsForRestart?.tokensNumber }, after: { turns: ui2?.statsAfterRestart?.turnsNumber, tokens: ui2?.statsAfterRestart?.tokensNumber } }))
    check(ui2?.statsAfterRestart?.sidekickSessions === finalStatsForRestart?.sidekickSessions, 'a real Host restart keeps the same historical Sidekick scope', JSON.stringify({ before: finalStatsForRestart?.sidekickSessions, after: ui2?.statsAfterRestart?.sidekickSessions }))
    check(ui2?.captureAfterRestart === ui.captureAfterStatsDialog, 'reopening the Session after the Host restart issues no model request', String(ui.captureAfterStatsDialog) + ' -> ' + String(ui2?.captureAfterRestart))
  } else {
    check(sidekicks.length >= 1, 'a real Sidekick Native Session was created', JSON.stringify(sidekicks))
    const approval = domain?.approvals?.find(row => String(row.approval_id) === ui.panelPending?.approvalId)
    check(approval !== undefined, 'the UI approval identity is a durable association row', String(ui.panelPending?.approvalId))
    if (SCENARIO === 'deny') {
      check(approval !== undefined && approval.state === 'denied', 'the durable approval state is denied', String(approval?.state))
      check(!existsSync(marker), 'the denied governed operation wrote no marker', marker)
    } else if (SCENARIO === 'stop') {
      check(collaboration !== undefined && Number(collaboration.stop_requested) === 1, 'the Stop control persisted the permanent latch', JSON.stringify(collaboration?.stop_requested))
      check(collaboration !== undefined && String(collaboration.phase) === 'stopped', 'the stopped domain reports the stopped phase', String(collaboration?.phase))
      check(!existsSync(marker), 'the stopped governed operation wrote no marker', marker)
      check(domain?.activations?.length === 1, 'Stop created no replacement Sidekick activation', String(domain?.activations?.length))
    } else {
      check(approval !== undefined && approval.state === 'allowed', 'the durable approval state is allowed once', String(approval?.state))
      check(existsSync(marker) && readFileSync(marker, 'utf8').trim() === ALLOW_MARKER, 'the approved governed operation ran exactly once', marker)
      check(domain?.acceptances?.length === 2, 'the batch and global acceptance completed through the formal flow', String(domain?.acceptances?.length))
      check(domain?.approvals?.length === 1, 'the run created exactly one real approval occurrence', String(domain?.approvals?.length))
      check((domain?.commands?.length ?? 0) === 1 && String(domain?.commands?.[0]?.kind).includes('approval'), 'the transport interruption queued or replayed no control command: exactly the real approval decision exists', JSON.stringify(domain?.commands?.map(row => ({ kind: row.kind, state: row.state }))))
    }
  }
  if (SCENARIO === 'dual') {
    const panels = [ui.panelRow0, ui.panelRow1].filter(Boolean)
    check(panels.length === 2 && panels[0].lead !== panels[1].lead, 'two independent Fusion Lead Sessions expose independent projections', JSON.stringify(panels))
    check(ui.rowsTwoDomains?.length === 2, 'both Fusion Sessions appear as separate native rows', JSON.stringify(ui.rowsTwoDomains?.map(row => row.key)))
  }
  if (targeted !== null) {
    writeFileSync(join(EVIDENCE, 'domain.json'), JSON.stringify(domain, null, 2) + '\n')
    writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions, null, 2) + '\n')
    if (existsSync(capturePath)) cpSync(capturePath, join(EVIDENCE, 'capture.jsonl'))
  }
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({
    url: url.replace(/token=.*/u, 'token=…'),
    checks: checksRun,
    failures,
    ui,
    ui2,
    profilePatch: profilePatchAfterSave,
    routes,
    capture: capture.length,
    packed: tarballSummary(packed),
    installed: installed.real,
    database: findFusionDatabase(HOME, PROFILE),
  }, null, 2) + '\n')
} finally {
  if (TRANSPORT !== null) await TRANSPORT.stop()
  if (transportTask !== null) await transportTask.catch(() => undefined)
  if (host !== null) {
    const hostReport = await browsers.stopHost(host)
    if (!hostReport.ok) check(false, 'the Web Host process, port and temporary state were released', hostReport.summary)
    hostLog += '\n--- host (final) ---\n' + host.log()
  }
  if (targeted !== null && !existsSync(join(EVIDENCE, 'checks.json'))) {
    try {
      writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(readSessions(HOME), null, 2) + '\n')
      const database = findFusionDatabase(HOME, PROFILE)
      if (database !== null) writeFileSync(join(EVIDENCE, 'domain.json'), JSON.stringify(readDomain(database), null, 2) + '\n')
    } catch (error) {
      writeFileSync(join(EVIDENCE, 'evidence-read-error.txt'), String(error) + '\n')
    }
  }
  if (targeted !== null && existsSync(capturePath)) cpSync(capturePath, join(EVIDENCE, 'capture.jsonl'))
  try { writeFileSync(logPath, hostLog) } catch { /* best effort */ }
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
  if (existsSync(logPath)) cpSync(logPath, join(EVIDENCE, 'web.log'))
}

console.log(failures.length === 0
  ? '\n[E3-M7-WEB] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M7-WEB] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
