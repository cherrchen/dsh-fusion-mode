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
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import { buildScript, buildDenyScript, buildStopScript, prepareWorkspace, TASK_TEXT, FINAL_TEXT, ALLOW_MARKER } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const SCENARIO = ['allow', 'deny', 'stop', 'simple', 'dual', 'lifecycle', 'lead-approval', 'nonfusion-approval'].includes(process.env.M7_SCENARIO) ? process.env.M7_SCENARIO : 'allow'
const EVIDENCE = join(REPO, 'evidence', 'm7', SCENARIO === 'allow' ? 'e2e-web' : 'e2e-web-' + SCENARIO)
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

function readFrames(file) {
  try {
    return zstdDecompressSync(readFileSync(file)).toString('utf8')
  } catch {
    return ''
  }
}

function readSessions(home) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return []
  const sessions = []
  for (const bucket of readdirSync(root)) {
    for (const entry of readdirSync(join(root, bucket))) {
      const file = join(root, bucket, entry, 'session.v4.jsonl.zstd')
      if (!existsSync(file)) continue
      const events = readFrames(file).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      sessions.push({ id: entry, events })
    }
  }
  return sessions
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
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
const marker = prepareWorkspace(HOME, WORKSPACE)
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
const script = SCENARIO === 'simple'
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
          : buildScript(marker)
writeFileSync(scriptPath, JSON.stringify(script, null, 2))
writeFileSync(scenarioPath, JSON.stringify({
  scenario: SCENARIO,
  taskText: SCENARIO === 'simple' ? TASK_TEXT_SIMPLE : SCENARIO === 'lead-approval' ? TASK_TEXT_LEAD_APPROVAL : SCENARIO === 'nonfusion-approval' ? TASK_TEXT_NONFUSION : SCENARIO === 'lifecycle' ? TASK_TEXT_LIFECYCLE : SCENARIO === 'dual' ? TASK_TEXT : TASK_TEXT,
  taskProbe: SCENARIO === 'simple' ? 'M7-TASK-SIMPLE' : SCENARIO === 'lead-approval' ? 'M7-TASK-LEAD-APPROVAL' : SCENARIO === 'nonfusion-approval' ? 'M7-TASK-NONFUSION' : SCENARIO === 'lifecycle' ? 'M7-TASK-LIFECYCLE' : SCENARIO === 'dual' ? 'M6-TASK-ALLOW' : 'M6-TASK-ALLOW',
  finalText: SCENARIO === 'simple' ? FINAL_TEXT_SIMPLE : SCENARIO === 'lead-approval' ? FINAL_TEXT_LEAD_APPROVAL : SCENARIO === 'nonfusion-approval' ? FINAL_TEXT_NONFUSION : SCENARIO === 'lifecycle' ? FINAL_TEXT_LIFECYCLE : SCENARIO === 'deny' ? FINAL_TEXT_DENY : FINAL_TEXT,
  secondTaskText: SCENARIO === 'dual' ? TASK_TEXT_DUAL_B : null,
  secondFinalText: SCENARIO === 'dual' ? FINAL_TEXT_DUAL_B : null,
  markerPath: marker,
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
  '    mode: danger-full-access',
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
  '        sandbox: danger-full-access',
  '        approval: ask',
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
const cdpPort = await freePort()
// Only the allow scenario carries the formal transport interruption evidence;
// the other scenarios keep the plain connection so their state machines stay
// focused on the decision under test.
const TRANSPORT = SCENARIO === 'allow' ? createTcpProxy(port) : null
if (TRANSPORT !== null) await TRANSPORT.start()
const TRANSPORT_DIR = TRANSPORT === null ? null : join(HOME, 'transport-control')
if (TRANSPORT_DIR !== null) {
  rmSync(TRANSPORT_DIR, { recursive: true, force: true })
  mkdirSync(TRANSPORT_DIR, { recursive: true })
}
const BROWSER_URL = TRANSPORT === null ? null : url => url.replace('http://127.0.0.1:' + String(port), 'http://127.0.0.1:' + String(TRANSPORT.port))
let transportTask = null
const host = spawn(process.execPath, [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)], {
  cwd: REPO,
  env: { ...process.env, DSH_HOME: HOME },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let hostLog = ''
host.stdout.on('data', (chunk) => { hostLog += String(chunk) })
host.stderr.on('data', (chunk) => { hostLog += String(chunk) })
let url = ''
let ui = null
try {
  await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => rejectUrl(new Error('the Web Host did not print a tokenized URL:\n' + hostLog.slice(0, 4000))), 60_000)
    const poll = setInterval(() => {
      const match = /http:\/\/[^\s]+token=[^\s]+/u.exec(hostLog)
      if (match !== null) {
        clearInterval(poll)
        clearTimeout(timer)
        url = match[0].trim()
        resolveUrl(undefined)
      }
    }, 250)
  })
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
  await new Promise((resolveDrive, rejectDrive) => {
    const drive = spawn(process.execPath, [driverPath, driveUrl, EVIDENCE, scenarioPath], {
      cwd: REPO,
      stdio: 'inherit',
      env: {
        ...process.env,
        FUSION_CAPTURE_PATH: capturePath,
        FUSION_SCRIPT_PATH: scriptPath,
        FUSION_CHROME_DIR: join(HOME, 'chrome'),
        FUSION_CDP_PORT: String(cdpPort),
        ...TRANSPORT_DIR === null ? {} : { FUSION_TRANSPORT_DIR: TRANSPORT_DIR },
      },
    })
    drive.on('exit', (code) => (code === 0 ? resolveDrive(undefined) : rejectDrive(new Error('the browser drive exited ' + String(code)))))
  }).catch((error) => {
    check(false, 'the browser user completed the Fusion UI scenario', String(error && error.message).slice(0, 400))
  })
  ui = existsSync(join(EVIDENCE, 'ui.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'ui.json'), 'utf8')) : null
  check(ui !== null && ui.error === undefined, 'the browser scenario completed without a driver failure', String(ui?.error ?? 'no ui.json'))
  if (ui !== null && ui.error !== undefined) throw new Error(ui.error)
  check(ui.hero?.menuObserved === true, 'the Fusion Hero chip opened its roster menu', JSON.stringify(ui.hero))
  const roster = Array.isArray(ui.hero?.items) ? ui.hero.items : []
  check(roster.some(item => /Fusion|融合/u.test(item)), 'the Hero roster offers the Fusion mode', JSON.stringify(roster))
  check(!roster.some(item => /Fusion Sidekick|fusion-sidekick/u.test(item)), 'the Hero roster never offers the internal Sidekick preset', JSON.stringify(roster))

  if (SCENARIO === 'simple') {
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
  } else {
    check(ui.panelPending !== null && ui.panelPending?.approvals === 1, 'the Lead strip shows the real pending approval', JSON.stringify(ui.panelPending))
    check(typeof ui.panelPending?.approvalId === 'string' && ui.panelPending.approvalId.startsWith('approval_'), 'the strip names the native approval occurrence', String(ui.panelPending?.approvalId))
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
    const menuTop = Array.isArray(ui.modelMenu?.top) ? ui.modelMenu.top : []
    const menuModels = Array.isArray(ui.modelMenu?.models) ? ui.modelMenu.models : []
    check(menuTop.some(item => /主导|Lead/u.test(item)) && menuTop.some(item => /协作|Sidekick/u.test(item)), 'the model menu exposes the two role layers', JSON.stringify(menuTop))
    check(menuModels.some(item => /Mock Lead|mock-lead/u.test(item)), 'the model menu lists the native catalog models for the chosen role', JSON.stringify(menuModels).slice(0, 300))

    // Product surfaces of the formal workbench: a real status line, independent
    // Stop next to Send, the read-only plan and the folded statistics.
    check(typeof ui.panelPending?.status === 'string' && ui.panelPending.status.length > 0, 'the Lead strip reads a real collaboration state', JSON.stringify(ui.panelPending?.status))
    check(ui.panelPending?.controls !== null && ui.panelPending.controls !== undefined, 'the compact run controls are rendered in the composer', JSON.stringify(ui.panelPending?.controls))
    check(ui.panelPending?.controls?.stop !== null && ui.panelPending?.controls?.stop !== undefined, 'overall Stop is an independent control beside the native Send action', JSON.stringify(ui.panelPending?.controls))
    check(ui.panelPending?.controls?.model !== null && ui.panelPending?.controls?.model !== undefined, 'the model menu is reachable from the composer', JSON.stringify(ui.panelPending?.controls))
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

    // Real transport loss: the view is a stale snapshot and no decision is
    // offered; the reconnect restores the authoritative decision.
    if (SCENARIO === 'allow') {
      const gating = ui.connectionGating
      check(gating?.available === true, 'a real transport interruption was executed', JSON.stringify(gating?.error ?? gating?.available))
      check(gating?.offlinePanel?.offline === true, 'losing the transport marks the view as a stale snapshot', JSON.stringify(gating?.offlinePanel?.offline))
      check(gating?.offlinePanel?.controls?.online === false, 'disconnected run controls report offline', JSON.stringify(gating?.offlinePanel?.controls))
      check(gating?.offlinePanel?.approvalDecidable === 'false', 'a stale approval is not decidable while disconnected', JSON.stringify(gating?.offlinePanel?.approvalDecidable))
      check(/连接已断开|Disconnected/u.test(String(gating?.offlineBody ?? '')), 'the stale snapshot is labelled as disconnected', String(gating?.offlineBody ?? '').slice(0, 200))
      check(gating?.onlinePanel?.offline === false, 'reconnecting restores the live view', JSON.stringify(gating?.onlinePanel?.offline))
      check(gating?.onlinePanel?.approvalDecidable === 'true', 'reconnecting restores the authoritative decision affordance', JSON.stringify(gating?.onlinePanel?.approvalDecidable))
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
  if (SCENARIO !== 'simple' && SCENARIO !== 'lead-approval' && SCENARIO !== 'nonfusion-approval') {
    check(ui.reconnect !== undefined, 'the browser recorded a real transport reconnect', JSON.stringify(ui.reconnect?.panel ?? null))
    check(ui.reconnect?.captureAfter === ui.reconnect?.captureBefore, 'a real reconnect issues no model request', String(ui.reconnect?.captureBefore) + ' -> ' + String(ui.reconnect?.captureAfter))
    check(ui.reconnect?.panel?.lead === ui.panelFinal?.lead, 'the reconnected client returns to the same Lead projection', JSON.stringify(ui.reconnect?.panel))
    check(ui.reconnect?.rows?.length === ui.rowsFinal?.length, 'the reconnected client keeps the same native Session rows', String(ui.reconnect?.rows?.length) + ' / ' + String(ui.rowsFinal?.length))
    check(ui.handoffCards?.some(card => card.kind === 'delegate'), 'the real conversation renders an independent handoff card', JSON.stringify(ui.handoffCards))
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
  if (SCENARIO === 'nonfusion-approval') {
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
    }
  }
  if (SCENARIO === 'dual') {
    const panels = [ui.panelRow0, ui.panelRow1].filter(Boolean)
    check(panels.length === 2 && panels[0].lead !== panels[1].lead, 'two independent Fusion Lead Sessions expose independent projections', JSON.stringify(panels))
    check(ui.rowsTwoDomains?.length === 2, 'both Fusion Sessions appear as separate native rows', JSON.stringify(ui.rowsTwoDomains?.map(row => row.key)))
  }
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), checks: checksRun, failures, ui, routes, capture: capture.length, packed: tarballSummary(packed), installed: installed.real, database: findFusionDatabase(HOME, PROFILE) }, null, 2) + '\n')
} finally {
  if (TRANSPORT !== null) await TRANSPORT.stop()
  if (transportTask !== null) await transportTask.catch(() => undefined)
  try { writeFileSync(logPath, hostLog) } catch { /* best effort */ }
  host.kill('SIGTERM')
  await sleep(1200)
  if (existsSync(logPath)) cpSync(logPath, join(EVIDENCE, 'web.log'))
}

console.log(failures.length === 0
  ? '\n[E3-M7-WEB] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M7-WEB] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
