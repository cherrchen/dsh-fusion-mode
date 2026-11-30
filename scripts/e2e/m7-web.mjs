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
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import { buildScript, buildDenyScript, buildStopScript, prepareWorkspace, TASK_TEXT, FINAL_TEXT, ALLOW_MARKER } from './m6-scenario.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const SCENARIO = ['allow', 'deny', 'stop', 'simple', 'dual'].includes(process.env.M7_SCENARIO) ? process.env.M7_SCENARIO : 'allow'
const EVIDENCE = join(REPO, 'evidence', 'm7', SCENARIO === 'allow' ? 'e2e-web' : 'e2e-web-' + SCENARIO)
const HOME = join(tmpdir(), 'fusion-m7-web-' + SCENARIO + '-home-' + String(process.pid))
const PROFILE = 'fusion-m7-web-' + SCENARIO
const DATABASE = join(HOME, 'fusion-state.sqlite')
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
const TASK_TEXT_DUAL_B = 'M7-TASK-DUAL-B: complete the second independent Fusion task.'
const FINAL_TEXT_DUAL_B = 'M7-DUAL-B-FINAL: the second domain completed independently.'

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
const script = SCENARIO === 'simple'
  ? [{ whenContains: 'M7-TASK-SIMPLE', text: FINAL_TEXT_SIMPLE }]
  : SCENARIO === 'deny'
    ? buildDenyScript(marker)
    : SCENARIO === 'stop'
      ? buildStopScript(marker)
      : SCENARIO === 'dual'
        ? [...buildScript(marker), { whenContains: 'M7-TASK-DUAL-B', text: FINAL_TEXT_DUAL_B }]
        : buildScript(marker)
writeFileSync(scriptPath, JSON.stringify(script, null, 2))
writeFileSync(scenarioPath, JSON.stringify({
  scenario: SCENARIO,
  taskText: SCENARIO === 'simple' ? TASK_TEXT_SIMPLE : SCENARIO === 'dual' ? TASK_TEXT : TASK_TEXT,
  taskProbe: SCENARIO === 'simple' ? 'M7-TASK-SIMPLE' : SCENARIO === 'dual' ? 'M6-TASK-ALLOW' : 'M6-TASK-ALLOW',
  finalText: SCENARIO === 'simple' ? FINAL_TEXT_SIMPLE : SCENARIO === 'deny' ? FINAL_TEXT_DENY : FINAL_TEXT,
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
  '    default: fusion',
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
  '- id: dsh-fusion-mode-service',
  '  config:',
  '    databasePath: ' + DATABASE,
  '    approvalBridge: hold',
  '    routing:',
  '      sidekick:',
  '        provider: mock',
  '        model: mock-sidekick',
].join('\n') + '\n')

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
const install = await runDsh(['plugin', '--profile', PROFILE, 'add', join(REPO, 'packages', 'bundle')])
check(install.code === 0, 'the plugin installs through dsh plugin add', 'exit ' + String(install.code))

const port = await freePort()
const cdpPort = await freePort()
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
  await new Promise((resolveDrive, rejectDrive) => {
    const drive = spawn(process.execPath, [driverPath, url, EVIDENCE, scenarioPath], {
      cwd: REPO,
      stdio: 'inherit',
      env: { ...process.env, FUSION_CAPTURE_PATH: capturePath, FUSION_SCRIPT_PATH: scriptPath, FUSION_CHROME_DIR: join(HOME, 'chrome'), FUSION_CDP_PORT: String(cdpPort) },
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
    check(menuTop.some(item => /主导|Lead/u.test(item)) && menuTop.some(item => /协作|Sidekick/u.test(item)), 'the model probe exposes the two role layers', JSON.stringify(menuTop))
    check(menuModels.some(item => /Mock Lead|mock-lead/u.test(item)), 'the model probe lists the native catalog models for the chosen role', JSON.stringify(menuModels).slice(0, 300))
  }

  const capture = existsSync(capturePath)
    ? readFileSync(capturePath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : []
  check(ui.captureBeforeRefresh === ui.captureAfterRefresh, 'a page refresh issues no model request', String(ui.captureBeforeRefresh) + ' -> ' + String(ui.captureAfterRefresh))
  check(ui.panelAfterRefresh !== null || SCENARIO === 'stop', 'the projection rebuilds after the refresh', JSON.stringify(ui.panelAfterRefresh))

  const sessions = readSessions(HOME)
  const routes = providerRoutes(sessions)
  const domain = readDomain(DATABASE)
  const collaboration = domain?.collaboration?.[0]
  const sidekicks = routes.filter(route => route.preset === 'fusion-sidekick')
  check(routes.some(route => route.preset === 'fusion' && route.parent === null), 'the user-visible Lead Session runs the Fusion preset', JSON.stringify(routes))
  if (SCENARIO === 'simple') {
    check(sidekicks.length === 0, 'the simple task created no Sidekick Session', JSON.stringify(sidekicks))
    const mainRequests = capture.filter(record => record.purpose === null || record.purpose === undefined)
    check(mainRequests.length === 1, 'the simple task issued exactly one conversational model request', JSON.stringify(capture.map(record => record.purpose)))
    check(capture.every(record => record.purpose === null || record.purpose === 'session-title'), 'no Fusion-specific auxiliary model request was created', JSON.stringify(capture.map(record => record.purpose)))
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
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), checks: checksRun, failures, ui, routes, capture: capture.length }, null, 2) + '\n')
} finally {
  try { writeFileSync(logPath, hostLog) } catch { /* best effort */ }
  host.kill('SIGTERM')
  await sleep(1200)
  if (existsSync(logPath)) cpSync(logPath, join(EVIDENCE, 'web.log'))
}

console.log(failures.length === 0
  ? '\n[E3-M7-WEB] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M7-WEB] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
