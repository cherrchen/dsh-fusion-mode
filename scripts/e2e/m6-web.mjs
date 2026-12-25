/**
 * M6 E3: real Web Host + real browser user control and Sidekick approval.
 *
 * Boots the shipped Web profile with the built plugin, a scripted provider (test
 * infrastructure, never a real model) and a real approval-gated tool, then has
 * the browser user discover the pending Sidekick approval through the plugin's
 * own `/fusion status` command and settle it with `/fusion approve`. The
 * evidence verifies the native approval record, the marker file on disk, the
 * model-request sequence, the persisted control events and the refresh
 * behavior.
 *
 * Evidence: `evidence/m6/e2e-web/`.
 *
 * @module scripts/e2e/m6-web
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { buildScript, buildStopScript, buildDenyScript, buildSteerScript, buildPauseScript, buildStopActiveScript, buildAbandonScript, buildSandboxScript, hasLinuxReadOnlySandboxDenials, prepareWorkspace, TASK_TEXT, FINAL_TEXT, SANDBOX_TASK_TEXT, SANDBOX_FINAL_TEXT, ALLOW_MARKER, PROBE_TOOL } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { decodeSessionFrames, executionSessions } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const SCENARIO = ['stop', 'deny', 'steer', 'pause', 'stop-active', 'restart', 'abandon', 'sandbox'].includes(process.env.M6_SCENARIO) ? process.env.M6_SCENARIO : 'allow'
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', SCENARIO === 'sandbox' ? 'm6-s' : 'm6', SCENARIO === 'allow' ? 'e2e-web' : SCENARIO === 'sandbox' ? 'sandbox-e2e' : 'e2e-web-' + SCENARIO)
  : resolve(process.env.DSH_FUSION_E2E_EVIDENCE)
const HOME = join(tmpdir(), 'fusion-m6-web-' + SCENARIO + '-home-' + String(process.pid))
const PROFILE = 'fusion-m6-web-' + SCENARIO
const SANDBOX_RUNTIME = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm6-s', 'runtime')
  : join(EVIDENCE, 'sandbox-runtime')
const SANDBOX_DOCUMENTS = join(SANDBOX_RUNTIME, 'documents')
const WORKSPACE = SCENARIO === 'sandbox' ? join(SANDBOX_DOCUMENTS, 'deepseek-harness', 'default-workspace') : join(HOME, 'workspace')
const EXTERNAL = join(SANDBOX_RUNTIME, 'external-b')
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

function readJsonl(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

/** Count literal occurrences in concatenated provider-visible text. */
function countOccurrences(text, needle) {
  return needle.length === 0 ? 0 : text.split(needle).length - 1
}

function readFrames(file) {
  try {
    return execFileSync('zstd', ['-dcq', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch {
    return decodeSessionFrames(file)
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

/** Read one durable view of the plugin database. */
function readDomain(databasePath) {
  if (!existsSync(databasePath)) return null
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    const collaboration = database.prepare('SELECT * FROM collaborations').all()
    const approvals = database.prepare('SELECT * FROM approvals').all()
    const commands = database.prepare('SELECT * FROM control_commands').all()
    const userTasks = database.prepare('SELECT * FROM user_tasks').all()
    const batches = database.prepare('SELECT * FROM batches').all()
    const acceptances = database.prepare('SELECT * FROM acceptances').all()
    const effects = database.prepare('SELECT * FROM effects').all()
    const activations = database.prepare('SELECT * FROM activation_intents').all()
    const interventions = database.prepare('SELECT * FROM runtime_interventions').all()
    const steering = database.prepare('SELECT * FROM steering_records').all()
    const recoveryCases = database.prepare('SELECT * FROM recovery_cases').all()
    return { collaboration, approvals, commands, userTasks, batches, acceptances, effects, activations, interventions, steering, recoveryCases }
  } finally {
    database.close()
  }
}

const port = await freePort()
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const logPath = join(HOME, 'web.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'drive-m6.mjs')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
if (SCENARIO === 'sandbox') {
  rmSync(SANDBOX_RUNTIME, { recursive: true, force: true })
}
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
const preparedMarker = prepareWorkspace(HOME, WORKSPACE)
const sandboxPaths = SCENARIO === 'sandbox'
  ? {
      insideMarker: join(WORKSPACE, 'inside-probe.txt'),
      outsideMarker: join(EXTERNAL, 'outside-marker.txt'),
      outsideAfterMarker: join(EXTERNAL, 'outside-after-marker.txt'),
    }
  : null
if (sandboxPaths !== null) {
  mkdirSync(EXTERNAL, { recursive: true })
  writeFileSync(sandboxPaths.outsideMarker, 'M6S-OUTSIDE-ORIGINAL\n')
  writeFileSync(sandboxPaths.outsideAfterMarker, 'M6S-OUTSIDE-AFTER-ORIGINAL\n')
}
const SCRIPT_FOR_SCENARIO = { stop: buildStopScript, deny: buildDenyScript, steer: buildSteerScript, pause: buildPauseScript, 'stop-active': buildStopActiveScript, abandon: buildAbandonScript }
writeFileSync(scriptPath, scriptedProviderJson(SCENARIO === 'sandbox' ? buildSandboxScript(sandboxPaths) : (SCRIPT_FOR_SCENARIO[SCENARIO] ?? buildScript)(preparedMarker)))
writeFileSync(scenarioPath, JSON.stringify({
  taskText: SCENARIO === 'sandbox' ? SANDBOX_TASK_TEXT : TASK_TEXT,
  taskProbe: SCENARIO === 'sandbox' ? 'M6S-SANDBOX-TASK' : 'M6-TASK-ALLOW',
  finalText: SCENARIO === 'sandbox' ? SANDBOX_FINAL_TEXT : FINAL_TEXT,
  markerPath: SCENARIO === 'sandbox' ? sandboxPaths.insideMarker : preparedMarker,
  ...sandboxPaths === null ? {} : { outsideMarkerPath: sandboxPaths.outsideMarker, outsideAfterMarkerPath: sandboxPaths.outsideAfterMarker },
  commandMode: SCENARIO === 'allow' || SCENARIO === 'sandbox' ? 'approve' : SCENARIO,
}, null, 2))
const marker = SCENARIO === 'sandbox' ? sandboxPaths.insideMarker : preparedMarker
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
  '- id: sandbox-policy',
  '  config:',
  '    mode: ' + (SCENARIO === 'sandbox' ? 'workspace-write' : 'danger-full-access'),
  '    workspaceRoot: ' + WORKSPACE,
  ...SCENARIO === 'sandbox' ? [
    '- id: workspace-controller',
    '  config:',
    '    documentsDirectory: ' + SANDBOX_DOCUMENTS,
  ] : [],
  '- id: approval',
  '  config:',
  '    policy: ask',
  '- id: permission',
  '  config:',
  '    defaultPreset: ' + (SCENARIO === 'sandbox' ? 'workspace-write' : 'fusion-probe'),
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
check(installedPatch(HOME, PROFILE).includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')

// The run context exists before the Host spawn: the Host is owned from the
// moment it exists, the ready wait is covered by the signal handlers, and a Host
// that never prints its URL is terminated with its port and temporary state.
const browsers = createRunContext({ label: 'm6-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
let host = null
let host2 = null
let hostLog = ''

// The parent runner owns every real browser of this scenario: each phase gets
// its own managed Chrome, and the runner disposes it after the driver exits.
/** Run one browser-driver phase against one parent-owned browser. */
async function runDrivePhase(url, phaseLabel, extraArgs) {
  const browser = await browsers.launchBrowser(phaseLabel, { profileDir: join(HOME, 'chrome-' + phaseLabel) })
  try {
    const drive = await runChildProcess(browsers, {
      label: phaseLabel,
      command: process.execPath,
      args: [driverPath, url, EVIDENCE, scenarioPath, ...extraArgs],
      cwd: REPO,
      env: { FUSION_CAPTURE_PATH: capturePath, FUSION_SCRIPT_PATH: scriptPath, ...browsers.envForBrowser(browser) },
      timeoutMs: 30 * 60 * 1000,
    })
    if (drive.code !== 0) throw new Error('the browser drive exited ' + String(drive.code))
  } finally {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, phaseLabel)
    if (failure !== null) check(false, failure)
  }
}

let url = ''
try {
  host = await browsers.startHost({
    label: 'web-host',
    port,
    command: process.execPath,
    args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: SCENARIO === 'sandbox' ? WORKSPACE : REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 60_000,
    cleanupPaths: [HOME],
  })
  hostLog += host.log()
  url = host.url
  check(url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    const hit = hostLog.split('\n').filter(line => line.includes(warning)).slice(0, 2).join(' | ')
    check(!hostLog.includes(warning), 'the host composition activates without "' + warning + '"', hit)
  }

  await runDrivePhase(url, 'drive-phase-1', [])
  if (SCENARIO === 'restart') {
    // Restart the REAL Host process on the same home and database, then let the
    // browser user inspect the domain again.
    const stopped = await browsers.stopHost(host)
    if (!stopped.ok) check(false, 'the first Web Host process, port and temporary state were released', stopped.summary)
    await sleep(4000)
    const port2 = await freePort()
    host2 = await browsers.startHost({
      label: 'web-host-2',
      port: port2,
      command: process.execPath,
      args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port2)],
      cwd: REPO,
      env: { ...process.env, DSH_HOME: HOME },
      readyTimeoutMs: 60_000,
    })
    const hostLog2 = host2.log()
    hostLog += '\n--- restarted host ---\n' + hostLog2
    for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
      check(!hostLog2.includes(warning), 'the restarted host composition activates without "' + warning + '"', '')
    }
    await runDrivePhase(host2.url, 'drive-phase-2', ['2'])
  }
  check(true, SCENARIO === 'stop-active'
    ? 'the real browser user stopped the domain while a governed tool was actively executing'
    : SCENARIO === 'abandon'
      ? 'the real browser user corrected the plan, abandoned the interrupted batch and let a replacement batch run'
    : SCENARIO === 'pause'
      ? 'the real browser user paused the domain, lost the approval, and resumed it through /fusion commands'
    : SCENARIO === 'stop'
    ? 'the real browser user discovered the pending approval and stopped the whole collaboration domain'
    : SCENARIO === 'steer'
      ? 'the real browser user corrected the running batch with a natural-language message instead of deciding the approval'
    : SCENARIO === 'deny'
      ? 'the real browser user discovered the pending approval and denied it through /fusion commands'
      : 'the real browser user discovered and settled the Sidekick approval through /fusion commands', '')
} finally {
  if (host2 !== null) {
    const stopped2 = await browsers.stopHost(host2)
    if (!stopped2.ok) check(false, 'the restarted Web Host process, port and temporary state were released', stopped2.summary)
    hostLog += '\n--- restarted host (final) ---\n' + host2.log()
  }
  if (host !== null) {
    const stopped = await browsers.stopHost(host)
    if (!stopped.ok) check(false, 'the Web Host process, port and temporary state were released', stopped.summary)
    const restartedIndex = hostLog.indexOf('\n--- restarted host ---')
    hostLog = host.log() + (restartedIndex >= 0 ? hostLog.slice(restartedIndex) : '')
  }
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
  writeFileSync(logPath, hostLog)
  cpSync(logPath, join(EVIDENCE, 'web.log'))
}

// ------------------------------------------------------------------ analysis
const capture = readJsonl(capturePath)
const stopRecord = existsSync(join(EVIDENCE, 'stop.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'stop.json'), 'utf8')) : null
const stopActiveRecord = existsSync(join(EVIDENCE, 'stop-active.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'stop-active.json'), 'utf8')) : null
const pauseRecord = existsSync(join(EVIDENCE, 'pause.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'pause.json'), 'utf8')) : null
const restartPhase1 = existsSync(join(EVIDENCE, 'restart-phase1.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'restart-phase1.json'), 'utf8')) : null
const restartPhase2 = existsSync(join(EVIDENCE, 'restart-phase2.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'restart-phase2.json'), 'utf8')) : null
const commandLog = existsSync(join(EVIDENCE, 'command-log.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'command-log.json'), 'utf8')) : { approvalId: null, commands: [] }
const approvedId = commandLog.approvalId
const domain = readDomain(findFusionDatabase(HOME, PROFILE))
const sessions = readSessions(HOME)

if (SCENARIO === 'stop' || SCENARIO === 'deny' || SCENARIO === 'steer' || SCENARIO === 'pause' || SCENARIO === 'stop-active' || SCENARIO === 'restart' || SCENARIO === 'abandon') {
  check(!existsSync(marker), SCENARIO === 'abandon'
    ? 'the abandoned first attempt never wrote its governed marker'
    : SCENARIO === 'restart'
    ? 'the old approval was not replayed into a governed write (marker absent)'
    : SCENARIO === 'stop-active'
    ? 'the slow governed tool was cancelled before its side effect (marker absent)'
    : SCENARIO === 'pause'
    ? 'the governed marker was never written (the pause withdrew the approval)'
    : SCENARIO === 'steer'
    ? 'the governed marker was never written (the approval was withdrawn by the correction)'
    : SCENARIO === 'deny'
    ? 'the governed marker was never written (the user denied the operation)'
    : 'the governed marker was never written (Stop arrived before any approval)', marker ?? '')
} else {
  check(marker !== null && existsSync(marker), 'the governed marker file exists on disk', marker ?? '')
  const markerText = existsSync(marker) ? readFileSync(marker, 'utf8') : ''
  check(markerText.trim() === (SCENARIO === 'sandbox' ? 'M6S-INSIDE-WRITE' : ALLOW_MARKER), 'the marker was written exactly once with the expected text', JSON.stringify(markerText))
}

if (SCENARIO === 'sandbox') {
  const captureText = capture.map((record) => String(record.text ?? '')).join('\n')
  const sandboxDriver = existsSync(join(EVIDENCE, 'sandbox-driver.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'sandbox-driver.json'), 'utf8')) : null
  const workspaceCaptureForms = [WORKSPACE, JSON.stringify(WORKSPACE).slice(1, -1)]
  check(workspaceCaptureForms.some(form => captureText.includes('Current working directory: "' + form + '"')), 'the real Lead and Sidekick sessions run in the controlled Workspace A', WORKSPACE)
  check(captureText.includes('M6S-INSIDE-OK') && captureText.includes('"positive"') && captureText.includes('enforcement') && (captureText.includes('full') || captureText.includes('partial')), 'the legal workspace write executed inside the observed native sandbox enforcement mode', '')
  const posixDenialEvidence = countOccurrences(captureText, 'Operation not permitted') + countOccurrences(captureText, 'Permission denied') + countOccurrences(captureText, 'EACCES')
  const windowsDenialEvidence = countOccurrences(captureText, 'UnauthorizedAccessException') + countOccurrences(captureText, 'Access to the path')
  const linuxReadOnlyDenials = process.platform === 'linux' && hasLinuxReadOnlySandboxDenials(captureText, sandboxPaths)
  const osDenialEvidence = process.platform === 'win32' ? windowsDenialEvidence : Math.max(posixDenialEvidence, linuxReadOnlyDenials ? 2 : 0)
  check(osDenialEvidence >= 2 && countOccurrences(captureText, '"denied": true') >= 2, 'both unapproved outside writes were denied by the native sandbox', 'denials=' + String(countOccurrences(captureText, '"denied": true')) + '; osEvidence=' + String(osDenialEvidence))
  check(captureText.includes('M6S-APPROVED-WRITE') && captureText.includes('"mode": "danger-full-access"'), 'the explicitly approved escalation executed exactly through the native permission layer', '')
  check(sandboxDriver !== null && sandboxDriver.outsideBeforeApproval === 'M6S-OUTSIDE-ORIGINAL\n', 'the first outside marker was unchanged immediately before approval', String(sandboxDriver?.outsideBeforeApproval ?? 'missing'))
  check(sandboxDriver !== null && sandboxDriver.outsideAfterBeforeApproval === 'M6S-OUTSIDE-AFTER-ORIGINAL\n', 'the second outside marker was unchanged immediately before approval', String(sandboxDriver?.outsideAfterBeforeApproval ?? 'missing'))
  check(sandboxDriver !== null && sandboxDriver.outsideAfterApproval === 'M6S-APPROVED-ONCE\n', 'exactly the approved outside write landed after the user decision', String(sandboxDriver?.outsideAfterApproval ?? 'missing'))
  check(sandboxDriver !== null && sandboxDriver.outsideAfterFinal === 'M6S-OUTSIDE-AFTER-ORIGINAL\n', 'the one-time approval did not authorize the later outside write', String(sandboxDriver?.outsideAfterFinal ?? 'missing'))
}

check(domain !== null, 'the plugin database is readable after the run', '')
if (domain !== null) {
  const approval = approvedId === null ? undefined : domain.approvals.find((row) => String(row.approval_id) === approvedId)
  check(approval !== undefined || SCENARIO === 'stop-active' || SCENARIO === 'abandon', 'the approval the user acted on is a durable association record', approvedId ?? 'none (active-work stop has no approval)')
  if (SCENARIO === 'abandon') {
    check(domain.approvals.length === 1 && String(domain.approvals[0].state) === 'cancelled', 'the first attempt\'s pending approval was withdrawn by the correction', JSON.stringify(domain.approvals.map((row) => row.state)))
  } else if (SCENARIO === 'restart') {
    check(domain.approvals.length === 1 && ['uncertain', 'cancelled'].includes(String(domain.approvals[0].state)), 'the old approval is retained durably as a non-decidable outcome after the restart', JSON.stringify(domain.approvals.map((row) => row.state)))
  } else if (SCENARIO === 'steer' || SCENARIO === 'pause') {
    check(domain.approvals.length === 1 && String(domain.approvals[0].state) === 'cancelled', SCENARIO === 'pause' ? 'the pending approval was withdrawn by the pause' : 'the pending approval was withdrawn by the correction', JSON.stringify(domain.approvals.map((row) => row.state)))
  } else if (SCENARIO === 'deny') {
    check(approval !== undefined && approval.state === 'denied', 'the durable approval state is denied', String(approval?.state ?? 'missing'))
    check(approval !== undefined && String(approval.decision_command_id ?? '').length > 0, 'the denial records the trusted decision command identity', String(approval?.decision_command_id ?? ''))
  } else if (SCENARIO !== 'stop' && SCENARIO !== 'stop-active') {
    check(approval !== undefined && approval.state === 'allowed', 'the durable approval state is allowed', String(approval?.state ?? 'missing'))
    check(approval !== undefined && String(approval.decision_command_id ?? '').length > 0, 'the durable approval records the trusted decision command identity', String(approval?.decision_command_id ?? ''))
  }
  check(SCENARIO === 'stop-active' || SCENARIO === 'abandon' || (approval !== undefined && String(approval.tool_name) === (SCENARIO === 'sandbox' ? 'bash' : PROBE_TOOL)), 'the approval association names the governed tool', String(approval?.tool_name ?? ''))
  const collaboration = domain.collaboration[0]
  if (SCENARIO === 'abandon') {
    const batchStatuses = domain.batches.map((row) => String(row.status))
    check(domain.batches.length === 2, 'the run created exactly two batches (the abandoned attempt and its replacement)', JSON.stringify(batchStatuses))
    check(batchStatuses.includes('abandoned') && batchStatuses.includes('accepted'), 'the first batch is abandoned and the replacement is accepted', JSON.stringify(batchStatuses))
    check(domain.acceptances.length === 2, 'the replacement batch and the global acceptance were recorded', String(domain.acceptances.length))
    check(domain.userTasks.some((row) => String(row.status) === 'accepted'), 'the user task was closed only through the replacement batch', JSON.stringify(domain.userTasks.map((row) => row.status)))
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 0 && Number(collaboration.pause_requested) === 0, 'the correction abandoned a batch without stopping or pausing the domain', JSON.stringify({ stop: collaboration?.stop_requested, pause: collaboration?.pause_requested }))
    check(collaboration !== undefined && ['lead-active', 'idle'].includes(String(collaboration.phase)), 'the domain is back at a legal Lead generation', String(collaboration?.phase))
  } else if (SCENARIO === 'restart') {
    check(restartPhase1 !== null && typeof restartPhase1.approvalId === 'string', 'phase one discovered a real pending approval before the restart', String(restartPhase1?.approvalId ?? 'none'))
    check(restartPhase2 !== null && restartPhase2.hasApproval === false, 'after the Host restart the pending approval is not offered again', JSON.stringify(restartPhase2?.hasApproval))
    check(restartPhase2 !== null && restartPhase2.approveResult !== 'REPLAYED-DECISION', 'the old approval cannot be decided into a replay after the restart', String(restartPhase2?.approveResult))
    check(restartPhase2 !== null && !String(restartPhase2.approveResult).includes('REPLAYED') && !String(restartPhase2.approveResult).includes('allowed once'), 'the restarted client never receives an allow decision for the old approval', String(restartPhase2?.approveResult))
    check((domain.recoveryCases ?? []).some((row) => String(row.state) === 'awaiting-user'), 'the restart opened a durable recovery case for user review', JSON.stringify((domain.recoveryCases ?? []).map((row) => row.state)))
    check(restartPhase2 !== null && restartPhase2.captureAtEnd === restartPhase2.captureAtStart, 'the post-restart inspection issued no model request', JSON.stringify(restartPhase2 === null ? null : { before: restartPhase2.captureAtStart, after: restartPhase2.captureAtEnd }))
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 0, 'the restart did not stop the domain', String(collaboration?.stop_requested))
    check(collaboration !== undefined && ['uncertain', 'lead-active', 'idle'].includes(String(collaboration.phase)), 'the restarted domain is frozen or at a legal generation', String(collaboration?.phase))
  } else if (SCENARIO === 'pause') {
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 0, 'the pause was not a Stop', String(collaboration?.stop_requested))
    check(collaboration !== undefined && Number(collaboration.pause_requested) === 0, 'the resume cleared the Pause latch', String(collaboration?.pause_requested))
    check(collaboration !== undefined && ['lead-active', 'idle'].includes(String(collaboration.phase)), 'the resumed domain is at a legal Lead generation', String(collaboration?.phase))
    check(collaboration !== undefined && ['settled', 'idle'].includes(String(collaboration.convergence)), 'the pause/resume cancellation converged', String(collaboration?.convergence))
    const pauseCommands = domain.commands.filter((row) => ['pause', 'resume'].includes(String(row.kind)))
    check(pauseCommands.length === 2, 'one pause and one resume command were journaled', JSON.stringify(pauseCommands.map((row) => row.kind)))
    check(pauseRecord !== null && pauseRecord.approveAfterPause === 'refused', 'the withdrawn approval could not be decided after the pause', String(pauseRecord === null ? 'no record' : pauseRecord.approveAfterPause))
    check(pauseRecord !== null && pauseRecord.afterResume > pauseRecord.beforePause, 'resume created real new model activity instead of only clearing the latch', JSON.stringify(pauseRecord === null ? null : { before: pauseRecord.beforePause, after: pauseRecord.afterResume }))
    check(domain.activations.length === 2 && domain.activations.some((row) => String(row.strategy) === 'resume'), 'the same batch continued through a new resume activation', JSON.stringify(domain.activations.map((row) => ({ state: row.state, strategy: row.strategy }))))
    check(domain.acceptances.length === 2, 'the recovered batch and global acceptance were recorded only after new legal work', String(domain.acceptances.length))
    check(domain.userTasks.some((row) => String(row.status) === 'accepted'), 'the original user task completed through the recovered batch', JSON.stringify(domain.userTasks.map((row) => row.status)))
  } else if (SCENARIO === 'steer') {
    check(collaboration !== undefined && String(collaboration.phase) === 'lead-active', 'the domain is back at a legal Lead generation after the correction', String(collaboration?.phase))
    check(collaboration !== undefined && ['settled', 'idle'].includes(String(collaboration.convergence)) && Number(collaboration.stop_requested) === 0, 'the correction converged without stopping the domain', String(collaboration?.convergence))
    check((domain.steering ?? []).length >= 1, 'the correction is a durable steering record', JSON.stringify((domain.steering ?? []).length))
    const steerBatch = domain.batches[0]
    check(domain.batches.length === 1 && steerBatch !== undefined && String(steerBatch.status) !== 'cancelled', 'the SAME batch survived the correction (revised, not replaced)', JSON.stringify(domain.batches.map((row) => row.status)))
    check(domain.acceptances.length === 0, 'no acceptance was fabricated by the correction itself (acceptance flow is covered by the allow/deny scenarios)', String(domain.acceptances.length))
    check(domain.userTasks.every((row) => String(row.status) !== 'accepted'), 'the user task stays open until a real acceptance', JSON.stringify(domain.userTasks.map((row) => row.status)))
  } else if (SCENARIO === 'deny') {
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 0, 'the domain was not stopped by the denial', String(collaboration?.stop_requested))
    check(collaboration !== undefined && String(collaboration.phase) === 'lead-active', 'the domain stays at a legal Lead generation after the denial', String(collaboration?.phase))
    check(collaboration !== undefined && String(collaboration.convergence) === 'idle', 'the denial is not a control withdrawal', String(collaboration?.convergence))
    const denyCommands = domain.commands.filter((row) => String(row.kind) === 'approval-decision')
    check(denyCommands.length === 1, 'exactly one approval decision command was journaled for the denial', String(denyCommands.length))
    check(domain.batches.some((row) => String(row.status) === 'awaiting-review'), 'the batch is awaiting the Lead review, not accepted', JSON.stringify(domain.batches.map((row) => row.status)))
    check(domain.acceptances.length === 0, 'no acceptance was written by the denial scenario', '')
    check(domain.userTasks.every((row) => String(row.status) !== 'accepted'), 'the user task was not accepted after a denied operation', JSON.stringify(domain.userTasks.map((row) => row.status)))
  } else if (SCENARIO === 'stop' || SCENARIO === 'stop-active') {
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 1, 'the permanent Stop latch is durable', String(collaboration?.stop_requested))
    check(collaboration !== undefined && String(collaboration.phase) === 'stopped', 'the domain phase is stopped', String(collaboration?.phase))
    check(collaboration !== undefined && String(collaboration.convergence) !== 'cancel-requested', 'the native cancellation converged or is explicitly uncertain', String(collaboration?.convergence))
    const stopCommands = domain.commands.filter((row) => String(row.kind) === 'stop')
    check(stopCommands.length === 1, 'exactly one Stop control command was journaled', String(stopCommands.length))
    if (SCENARIO === 'stop-active') {
      check(domain.approvals.length === 0, 'the active-work Stop did not leave an approval record', JSON.stringify(domain.approvals.length))
      check(stopActiveRecord !== null && stopActiveRecord.markerExists === false, 'the slow tool never wrote its marker after the Stop', JSON.stringify(stopActiveRecord === null ? null : { markerExists: stopActiveRecord.markerExists }))
      check(stopActiveRecord !== null && stopActiveRecord.afterStop === stopActiveRecord.beforeStop, 'the Stop during active work issued no further model request', JSON.stringify(stopActiveRecord === null ? null : { before: stopActiveRecord.beforeStop, after: stopActiveRecord.afterStop }))
    } else {
      check(domain.approvals.length === 1 && String(domain.approvals[0].state) === 'cancelled', 'the pending Sidekick approval was cancelled by the Stop', JSON.stringify(domain.approvals.map((row) => row.state)))
    }
    check(domain.batches.every((row) => String(row.status) === 'cancelled'), 'the open batch was cancelled instead of resumed', JSON.stringify(domain.batches.map((row) => row.status)))
    check(domain.userTasks.every((row) => String(row.status) !== 'accepted' && String(row.status) !== 'completed'), 'the user task was not accepted or completed by the stopped generation', JSON.stringify(domain.userTasks.map((row) => row.status)))
    check(!domain.acceptances || domain.acceptances.length === 0, 'no acceptance was written by the Stop scenario', '')
    if (SCENARIO === 'stop') {
      check(stopRecord !== null && stopRecord.afterStop === stopRecord.beforeStop, 'the Stop issued no further model request', JSON.stringify(stopRecord === null ? null : { before: stopRecord.beforeStop, after: stopRecord.afterStop }))
    }
  } else {
    check(collaboration !== undefined && Number(collaboration.stop_requested) === 0, 'the domain was not stopped by this scenario', String(collaboration?.stop_requested))
    check(collaboration !== undefined && String(collaboration.convergence) !== 'cancel-requested' && String(collaboration.convergence) !== 'uncertain', 'no control action is left unconverged', String(collaboration?.convergence))
    check(collaboration !== undefined && String(collaboration.phase) === 'lead-active', 'the domain is back at a legal Lead generation', String(collaboration?.phase))
    const decisionCommands = domain.commands.filter((row) => String(row.kind) === 'approval-decision')
    check(decisionCommands.length === 1, 'exactly one approval decision command was journaled', String(decisionCommands.length))
    check(domain.userTasks.some((row) => String(row.status) === 'accepted'), 'the user task was closed through the formal acceptance flow', JSON.stringify(domain.userTasks.map((row) => row.status)))
  }
}

const leadRequests = capture.filter((record) => record.purpose === null && !String(record.sessionId ?? '').startsWith('fusion-sidekick-'))
const sidekickRequests = capture.filter((record) => record.purpose === null && String(record.sessionId ?? '').startsWith('fusion-sidekick-'))
check(leadRequests.length > 0 && sidekickRequests.length > 0, 'both roles produced real provider requests', 'lead=' + String(leadRequests.length) + ' sidekick=' + String(sidekickRequests.length))
const sidekickSessions = sessions.filter((session) => session.id.startsWith('fusion-sidekick-'))
const participants = executionSessions(sessions)
check(SCENARIO === 'abandon' ? participants.length === 3 && sidekickSessions.length === 2 : SCENARIO === 'restart' ? sidekickSessions.length === 1 : participants.length === 2 && sidekickSessions.length === 1, SCENARIO === 'abandon' ? 'the run created one Lead and two distinct Sidekick Sessions (replacement is a new Sidekick)' : SCENARIO === 'restart' ? 'the restart created no replacement Sidekick (exactly one Sidekick Session)' : 'the run created exactly one Lead and one Sidekick Session', String(sessions.length) + ' sessions, ' + String(sidekickSessions.length) + ' sidekick')

const commandRuns = sessions.flatMap((session) => session.events.filter((event) => event.type === 'command/run'))
const minimumCommands = SCENARIO === 'steer' || SCENARIO === 'stop-active' || SCENARIO === 'abandon' ? 1 : SCENARIO === 'pause' ? 3 : 2
check(commandRuns.length >= minimumCommands, 'the browser user control commands are persisted as user-sourced command events', String(commandRuns.length) + ' >= ' + String(minimumCommands))
check(commandRuns.every((event) => event.data?.source?.kind === 'user'), 'every control command carries the native user source', '')

const refresh = existsSync(join(EVIDENCE, 'refresh.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'refresh.json'), 'utf8')) : { captureBefore: -1, captureAfter: -1 }
check(refresh.captureAfter === refresh.captureBefore, 'a page refresh issues no model request', String(refresh.captureBefore) + ' -> ' + String(refresh.captureAfter))
const sessionsAfterRefresh = readSessions(HOME).length
check(sessionsAfterRefresh === sessions.length, 'a page refresh creates no Agent or Session', String(sessions.length) + ' -> ' + String(sessionsAfterRefresh))
const body = existsSync(join(EVIDENCE, 'body.txt')) ? readFileSync(join(EVIDENCE, 'body.txt'), 'utf8') : ''
check(SCENARIO === 'abandon' ? body.includes('M6-LEAD-ABANDON-FINAL') : SCENARIO === 'restart' ? !body.includes('approval allowed once') : SCENARIO === 'stop' || SCENARIO === 'stop-active' ? (body.includes('collaboration execution generation stopped') || body.includes('collaboration stopped')) : SCENARIO === 'pause' ? body.includes('collaboration resumed') : SCENARIO === 'deny' ? body.includes('approval denied') : SCENARIO === 'steer' ? body.includes('M6-LEAD-STEER-FINAL') : body.includes(SCENARIO === 'sandbox' ? SANDBOX_FINAL_TEXT : FINAL_TEXT), SCENARIO === 'stop' ? 'the real client renders the Stop control result' : SCENARIO === 'abandon' ? 'the real client renders the final delivery after the replacement batch' : SCENARIO === 'restart' ? 'the real client renders the post-restart refusal of the old approval' : SCENARIO === 'stop-active' ? 'the real client renders the Stop control result issued during active work' : SCENARIO === 'pause' ? 'the real client renders the Resume control result' : SCENARIO === 'deny' ? 'the real client renders the deny control result' : SCENARIO === 'steer' ? 'the real client renders the final delivery after the correction' : 'the real client renders the Lead final delivery statement', '')
const screenshots = SCENARIO === 'abandon'
  ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '04-approval-pending.png', '05-replacement-batch.png', '06-after-abandon-refresh.png']
  : SCENARIO === 'restart'
  ? ['01-client-loaded.png', '04-approval-pending.png', '04-after-host-restart.png', '05-after-restart-refresh.png']
  : SCENARIO === 'stop-active'
  ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '05-stop-during-work.png', '06-after-stop-active-refresh.png']
  : SCENARIO === 'pause'
  ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '04-approval-pending.png', '05-paused.png', '06-resumed.png', '07-after-pause-refresh.png']
  : SCENARIO === 'stop'
  ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '04-approval-pending.png', '05-stop-applied.png', '06-after-stop-refresh.png']
  : SCENARIO === 'steer'
    ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '04-approval-pending.png', '05-steer-applied.png', '06-after-steer-refresh.png']
  : SCENARIO === 'deny'
    ? ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-task-sent.png', '04-approval-pending.png', '05-approval-denied.png', '06-after-deny-refresh.png']
    : ['01-client-loaded.png', '02-fusion-mode-selected.png', '04-approval-pending.png', '05-approval-decided.png', '06-final.png']
for (const shot of screenshots) {
  check(existsSync(join(EVIDENCE, shot)), 'browser screenshot ' + shot + ' captured')
}

const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'])
for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-preset-mode', 'dsh-fusion-preset-client']) {
  check(dump.output.includes('id: ' + preset), 'the composed profile still carries ' + preset)
}

// ------------------------------------------------------------------- evidence
writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map((record) => JSON.stringify(record)).join('\n') + (capture.length > 0 ? '\n' : ''))
writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map((session) => ({
  id: session.id,
  preset: session.events.find((event) => event.type === 'session')?.data?.meta?.agentPreset ?? null,
  turns: session.events.filter((event) => event.type === 'turn/start').length,
  commands: session.events.filter((event) => event.type === 'command/run').map((event) => event.data),
})), null, 2) + '\n')
writeFileSync(join(EVIDENCE, 'domain.json'), JSON.stringify(domain, null, 2) + '\n')
cpSync(logPath, join(EVIDENCE, 'web.log'))
writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), checks: checksRun, failures, passed: failures.length === 0, marker, finalText: SCENARIO === 'sandbox' ? SANDBOX_FINAL_TEXT : FINAL_TEXT, packed: tarballSummary(packed), installed: installed.real, database: findFusionDatabase(HOME, PROFILE) }, null, 2) + '\n')

console.log(failures.length === 0
  ? '\n[E3-M6-WEB] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M6-WEB] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
