/**
 * FC-05 Phase B: active long-tool live-unload lifecycle (E3, packed artifact).
 *
 * The composition is the formal packed tarball installed through the real
 * `dsh plugin add` path, a real Web Host, a real Chromium user and the real
 * native tool pipeline. A Sidekick starts one long cooperative tool; while the
 * tool is provably in flight the plugin is removed from the live profile and
 * the same Host stays alive.
 *
 * The evidence distinguishes three outcomes explicitly:
 *  - the tool's side effect never happened (final marker absent after the
 *    tool's own deadline);
 *  - the native execution really ended (turn/end, no later turn, no new model
 *    request, no new Session);
 *  - the durable outcome is honestly unknown (activation stays started through
 *    the unload; startup recovery reports uncertain and opens a case).
 *
 * Usage: node scripts/e2e/m7-closeout-lifecycle.mjs
 * Env: FUSION_EXPECTED_SHA256 — optional expected packed-artifact identity.
 *      FUSION_SLOW_TOOL_MS  — slow tool delay (default 20000).
 *
 * @module scripts/e2e/m7-closeout-lifecycle
 */

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { TASK_TEXT, buildScript, prepareWorkspace } from './m6-scenario.mjs'
import { SLOW_MARKER_TEXT } from './m6-approval-probe.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { readSessions, toolOccurrence, turnBoundary, waitForSessionEvents } from './session-log.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = join(REPO, 'evidence', 'fc05', 'lifecycle')
const HOME = join(tmpdir(), 'fusion-m7-closeout-home-' + String(process.pid))
const PROFILE = 'fusion-m7-closeout'
const WORKSPACE = join(HOME, 'workspace')
const SLOW_MS = Number(process.env.FUSION_SLOW_TOOL_MS ?? 20_000)
const EXPECTED_SHA256 = process.env.FUSION_EXPECTED_SHA256 ?? null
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

/** One durable read-only view of the Fusion database. */
function readDomain(databasePath) {
  if (!existsSync(databasePath)) return null
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return {
      collaboration: database.prepare('SELECT * FROM collaborations').all(),
      roleBindings: database.prepare('SELECT * FROM role_bindings').all(),
      approvals: database.prepare('SELECT * FROM approvals').all(),
      batches: database.prepare('SELECT * FROM batches').all(),
      activations: database.prepare('SELECT * FROM activation_intents').all(),
      effects: database.prepare('SELECT * FROM effects').all(),
      recoveryCases: database.prepare('SELECT * FROM recovery_cases').all(),
      handoffs: database.prepare('SELECT * FROM handoffs').all(),
    }
  } finally {
    database.close()
  }
}

function snapshot(domain) {
  if (domain === null) return null
  return {
    approvals: domain.approvals.map((row) => ({ id: row.approval_id, state: row.state, tool: row.tool_name })),
    roleBindings: domain.roleBindings.map((row) => ({ session: row.native_session_id, role: row.role, lifecycle: row.lifecycle, batch: row.batch_id })),
    activations: domain.activations.map((row) => ({ id: row.activation_id, state: row.state, session: row.native_session_id })),
    batches: domain.batches.map((row) => ({ id: row.batch_id, status: row.status })),
    effects: domain.effects.map((row) => ({ id: row.effect_id, state: row.state, type: row.effect_type })),
    recoveryCases: domain.recoveryCases.map((row) => ({ id: row.case_id, state: row.state, reason: row.reason_code, phase: row.phase, convergence: row.convergence })),
    collaboration: domain.collaboration.map((row) => ({ id: row.lead_session_id, phase: row.phase, convergence: row.convergence, epoch: row.epoch, owner: row.owner_session_id })),
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function processesMatching(token) {
  try {
    const output = execFileSync('pgrep', ['-fl', token], { encoding: 'utf8' })
    return output.trim().split('\n').filter(Boolean)
  } catch {
    return []
  }
}

/** Processes tied to the isolated home, excluding the browsers this run owns. */
function hostProcessesMatching(token) {
  return processesMatching(token).filter((line) => !line.includes('Google Chrome'))
}

function childrenOf(pid) {
  try {
    const output = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
    return output.trim().split('\n').filter(Boolean).map(Number)
  } catch {
    return []
  }
}

/** Dispose one parent-owned browser and record a cleanup failure as a check. */
async function disposeOwnedBrowser(browser, label) {
  const report = await browser.dispose()
  const failure = describeCleanupFailure(report, label)
  if (failure !== null) check(false, failure)
  return report
}

async function startHost(overlayPath, label) {
  const port = await freePort()
  const child = spawn(process.execPath, [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)], {
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', (chunk) => { log += String(chunk) })
  child.stderr.on('data', (chunk) => { log += String(chunk) })
  browsers.trackChild(child, 'web-host')
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const match = /http:\/\/[^\s]+token=[^\s]+/u.exec(log)
    if (match !== null) return { child, port, url: match[0].trim(), log: () => log, label }
    await sleep(250)
  }
  throw new Error('the ' + label + ' Web Host did not print a tokenized URL:\n' + log.slice(0, 4000))
}

async function stopHost(host) {
  if (host === null) return { exited: true, code: null, descendantsBefore: [] }
  const descendantsBefore = childrenOf(host.child.pid)
  host.child.kill('SIGTERM')
  const code = await Promise.race([
    new Promise((resolveExit) => host.child.once('exit', (exitCode, signal) => resolveExit(signal ?? exitCode))),
    sleep(20_000).then(() => 'timeout'),
  ])
  if (code === 'timeout') {
    host.child.kill('SIGKILL')
    await sleep(1000)
  }
  const alive = isAlive(host.child.pid)
  if (alive) host.child.kill('SIGKILL')
  return { exited: !alive, code, descendantsBefore }
}

/** Open the real client once and read the live DOM without typing anything. */
async function probePage(url, outDir, label) {
  const browser = await browsers.launchBrowser('probe-' + label, { profileDir: join(HOME, 'chrome-' + label) })
  try {
    const session = await browser.connectPage()
    await session.send('Page.enable')
    await session.send('Runtime.enable')
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await session.send('Page.navigate', { url })
    await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the Web client shell', 30_000)
    await sleep(1500)
    const observation = await session.evaluate("(() => ({ body: document.body.innerText, fusionPanels: document.querySelectorAll('[data-fusion-panel]').length, fusionApprovals: document.querySelectorAll('[data-fusion-approval]').length, fusionActions: document.querySelectorAll('[data-fusion-action]').length, fusionHandoffs: document.querySelectorAll('[data-fusion-handoff-card]').length, fusionWorkbench: document.querySelectorAll('[data-fusion-sidekick]').length }))()")
    await session.screenshot(join(outDir, label + '-client.png'))
    writeFileSync(join(outDir, label + '-dom.json'), JSON.stringify(observation, null, 2) + '\n')
    session.close()
    return observation
  } finally {
    await disposeOwnedBrowser(browser, 'probe-' + label)
  }
}

/** Read the live page of an existing browser without navigating it. */
async function readLivePage(browser, outDir, label) {
  const session = await browser.connectPage()
  try {
    await session.send('Runtime.enable')
    const observation = await session.evaluate("(() => ({ body: document.body.innerText.slice(-2500), fusionPanels: document.querySelectorAll('[data-fusion-panel]').length, fusionApprovals: document.querySelectorAll('[data-fusion-approval]').length, fusionActions: document.querySelectorAll('[data-fusion-action]').length, fusionWorkbench: document.querySelectorAll('[data-fusion-sidekick]').length }))()")
    await session.screenshot(join(outDir, label + '.png'))
    session.close()
    return observation
  } catch (error) {
    session.close()
    return { error: String(error && error.message ? error.message : error) }
  }
}

// ---------------------------------------------------------------- workspace
rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
for (const phase of ['phase-a-active', 'phase-b-removed', 'phase-c-without-plugin', 'phase-d-recovered']) {
  mkdirSync(join(EVIDENCE, phase), { recursive: true })
}
const browsers = createRunContext({ label: 'm7-closeout-lifecycle', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
prepareWorkspace(HOME, WORKSPACE)
const startMarker = join(HOME, 'markers', 'slow-started.txt')
const slowMarker = join(HOME, 'markers', 'slow-completed.txt')
const capturePath = join(HOME, 'capture.jsonl')
const scriptPath = join(HOME, 'script.json')
const scenarioPath = join(HOME, 'scenario.json')
const overlayWithPlugin = join(HOME, 'overlay-with-plugin.yml')
const overlayWithoutPlugin = join(HOME, 'overlay-without-plugin.yml')
const driverPath = join(REPO, 'scripts', 'e2e', 'drive-m7-closeout.mjs')

// The Sidekick's only work step is the long cooperative native tool. The start
// marker proves the tool body began; the completion marker can only appear if
// the tool reaches its own end.
const planAndDelegate = buildScript(slowMarker)[0]
const slowCode = [
  'const result = await tools.m6_slow_probe({',
  '  marker: ' + JSON.stringify(slowMarker) + ',',
  '  startMarker: ' + JSON.stringify(startMarker) + ',',
  '  ms: ' + String(SLOW_MS) + ',',
  '})',
  'return { result }',
].join('\n')
writeFileSync(scriptPath, JSON.stringify([
  planAndDelegate,
  { whenContains: 'Execute the delegated batch now', tool: { name: 'run_code', args: { code: slowCode, description: 'FC-05 slow tool step' } } },
], null, 2))
writeFileSync(scenarioPath, JSON.stringify({
  taskText: TASK_TEXT,
  taskProbe: 'M6-TASK-ALLOW',
  startMarkerPath: startMarker,
  markerPath: slowMarker,
}, null, 2))
const commonOverlay = [
  '- insert:',
  '    - id: fusion-scripted-llm',
  '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
  '      config:',
  '        provider: mock',
  '        script: ' + scriptPath,
  '        capture: ' + capturePath,
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-lead',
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
]
writeFileSync(overlayWithPlugin, [
  ...commonOverlay,
  '- insert:',
  '    - id: fusion-m6-approval-probe',
  '      name: ' + JSON.stringify(join(REPO, 'scripts', 'e2e', 'm6-approval-probe.mjs')),
  '- id: agent-preset-registry',
  '  config:',
  '    default: fusion',
].join('\n') + '\n')
writeFileSync(overlayWithoutPlugin, [
  ...commonOverlay,
  '- id: agent-preset-registry',
  '  config:',
  '    default: standard',
].join('\n') + '\n')

let hostA = null
let hostB = null
let hostC = null
let scenarioBrowser = null
let databasePath = null
let packed = null
const state = { active: null, removed: null, withoutPlugin: null, recovered: null, outcome: null }
try {
  // ------------------------------------------------------------- install
  const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
  check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
  packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
  check(packed.code === 0, 'the packed tarball installs through dsh plugin add', 'exit ' + String(packed.code))
  check(EXPECTED_SHA256 === null || packed.sha256 === EXPECTED_SHA256, 'the installed artifact is the frozen candidate', packed.sha256 + (EXPECTED_SHA256 === null ? ' (no expectation supplied)' : ' expected ' + EXPECTED_SHA256))
  const installedA = installedPluginLocation(HOME, PROFILE, REPO)
  check(installedA.real !== null && installedA.outsideRepo, 'the installed plugin resolves outside the repository', String(installedA.real))
  check(installedPatch(HOME, PROFILE).includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')
  databasePath = findFusionDatabase(HOME, PROFILE)

  // ------------------------------------------------------- phase A: active
  hostA = await startHost(overlayWithPlugin, 'installed')
  check(hostA.url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', hostA.url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostA.log().includes(warning), 'the installed host composition activates without "' + warning + '"', '')
  }
  scenarioBrowser = await browsers.launchBrowser('drive-slow', { profileDir: join(HOME, 'chrome-slow') })
  let driveOk = false
  try {
    const drive = await runChildProcess(browsers, {
      label: 'browser-drive-slow',
      command: process.execPath,
      args: [driverPath, hostA.url, join(EVIDENCE, 'phase-a-active'), scenarioPath],
      cwd: REPO,
      env: { FUSION_CAPTURE_PATH: capturePath, FUSION_SCRIPT_PATH: scriptPath, ...browsers.envForBrowser(scenarioBrowser) },
      timeoutMs: 10 * 60 * 1000,
    })
    driveOk = drive.code === 0
  } catch (error) {
    console.log(String(error))
  }
  check(driveOk, 'the real browser user delegated work and the long tool started', '')
  const started = existsSync(join(EVIDENCE, 'phase-a-active', 'started.json'))
    ? JSON.parse(readFileSync(join(EVIDENCE, 'phase-a-active', 'started.json'), 'utf8'))
    : null
  check(existsSync(startMarker), 'the long native tool body really began (start marker written)', startMarker)
  check(!existsSync(slowMarker), 'the long native tool has not reached its side effect while it runs', slowMarker)
  const domainA = readDomain(databasePath)
  const snapshotA = snapshot(domainA)
  const sidekickBinding = domainA?.roleBindings.find((row) => row.role === 'sidekick' && row.lifecycle === 'live')
  const sidekickSessionId = sidekickBinding === undefined ? '' : String(sidekickBinding.native_session_id)
  const leadSessionId = domainA?.collaboration[0]?.lead_session_id === undefined ? '' : String(domainA.collaboration[0].lead_session_id)
  const activationA = domainA?.activations.find((row) => ['started', 'starting', 'prepared'].includes(String(row.state)))
  check(snapshotA !== null && snapshotA.collaboration.length > 0, 'the collaboration domain is durable', JSON.stringify(snapshotA?.collaboration))
  check(sidekickBinding !== undefined, 'a live Sidekick binding exists while the tool runs', JSON.stringify(snapshotA?.roleBindings))
  check(activationA !== undefined && String(activationA.state) === 'started', 'the Sidekick activation is durably started', JSON.stringify(snapshotA?.activations))
  const sessionsActive = readSessions(HOME)
  const captureActive = readJsonl(capturePath).length
  state.active = {
    started,
    startMarkerExists: existsSync(startMarker),
    slowMarkerExists: existsSync(slowMarker),
    sidekickSessionId,
    snapshot: snapshotA,
    sessions: sessionsActive.length,
    capture: captureActive,
  }
  writeFileSync(join(EVIDENCE, 'phase-a-active', 'domain.json'), JSON.stringify(snapshotA, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'phase-a-active', 'host.log'), hostA.log())
  writeFileSync(join(EVIDENCE, 'phase-a-active', 'state.json'), JSON.stringify(state.active, null, 2) + '\n')

  // ------------------------------------- phase B: live plugin removal
  const removal = await runDsh(['plugin', '--profile', PROFILE, 'remove', 'dsh-fusion-mode'])
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'remove.log'), removal.output)
  check(removal.code === 0, 'the installed plugin is removed through the real dsh plugin path', 'exit ' + String(removal.code))
  check(installedPluginLocation(HOME, PROFILE, REPO).real === null, 'the plugin directory is gone after removal', 'installed plugin')
  await sleep(2500)
  const hostAlive = isAlive(hostA.child.pid)
  check(hostAlive, 'removing the plugin does not kill the already-running Host', String(hostA.child.pid))
  // Wait past the tool's own deadline: an uncancelled tool would write its
  // completion marker in this window.
  const startedAt = started !== null && typeof started.startedAt === 'string' ? Date.parse(started.startedAt) : Date.now()
  const deadlineAt = startedAt + SLOW_MS + 5000
  if (Date.now() < deadlineAt) await sleep(deadlineAt - Date.now())
  check(!existsSync(slowMarker), 'the side effect never happened even after the tool deadline', slowMarker)
  const captureAfterRemoval = readJsonl(capturePath).length
  check(captureAfterRemoval === captureActive, 'removal and the cancellation issue no model request', String(captureActive) + ' -> ' + String(captureAfterRemoval))
  const sessionsAfterRemoval = readSessions(HOME)
  check(sessionsAfterRemoval.length === sessionsActive.length, 'removal creates no new Session', String(sessionsActive.length) + ' -> ' + String(sessionsAfterRemoval.length))
  const sidekickEvents = await waitForSessionEvents(HOME, sidekickSessionId, (events) => toolOccurrence(events, 'm6_slow_probe').calls.length > 0, 20_000)
  const tool = toolOccurrence(sidekickEvents, 'm6_slow_probe')
  const boundary = turnBoundary(sidekickEvents, tool.calls.length === 0 ? null : tool.calls[0].seq)
  check(tool.calls.length >= 1, 'the Sidekick Session log records the long tool call', JSON.stringify(tool.calls))
  check(boundary.enclosingTurnStart !== null && boundary.turnEndAfter !== null, 'the Sidekick turn that ran the tool ended', JSON.stringify({ start: boundary.enclosingTurnStart, end: boundary.turnEndAfter }))
  check(boundary.turnStartsAfterEnd.length === 0, 'the Sidekick Session started no turn after the withdrawn one', JSON.stringify(boundary.turnStartsAfterEnd))
  const successfulResult = tool.results.some((result) => result.text.includes(SLOW_MARKER_TEXT))
  check(!successfulResult, 'the tool never produced its completion result', JSON.stringify(tool.results))
  const domainB = readDomain(databasePath)
  const snapshotB = snapshot(domainB)
  const activationB = domainB?.activations.find((row) => row.activation_id === activationA?.activation_id)
  check(activationB !== undefined && ['started', 'starting', 'prepared'].includes(String(activationB.state)), 'the durable activation stays unknown (never rewritten as settled)', String(activationB?.state))
  check(snapshotB !== null && snapshotB.collaboration.every((row) => String(row.convergence) !== 'settled'), 'the live unload never declares the collaboration settled', JSON.stringify(snapshotB?.collaboration))
  check(JSON.stringify(snapshotB?.effects) === JSON.stringify(snapshotA.effects), 'the live unload rewrites no journaled effect', JSON.stringify(snapshotB?.effects))
  check(snapshotB !== null && snapshotB.recoveryCases.length === (snapshotA === null ? 0 : snapshotA.recoveryCases.length), 'the live unload writes no recovery case by itself', JSON.stringify(snapshotB?.recoveryCases))
  const captureBeforeLiveProbe = readJsonl(capturePath).length
  const pageBFresh = await probePage(hostA.url, join(EVIDENCE, 'phase-b-removed'), 'phase-b-fresh')
  const captureAfterLiveProbe = readJsonl(capturePath).length
  check(pageBFresh.fusionPanels === 0 && pageBFresh.fusionApprovals === 0 && pageBFresh.fusionActions === 0 && pageBFresh.fusionWorkbench === 0, 'a fresh page on the live Host mounts no Fusion surface', JSON.stringify(pageBFresh))
  check(captureAfterLiveProbe === captureBeforeLiveProbe, 'opening the plugin-free live client issues no model request', String(captureBeforeLiveProbe) + ' -> ' + String(captureAfterLiveProbe))
  const pageBLive = await readLivePage(scenarioBrowser, join(EVIDENCE, 'phase-b-removed'), 'phase-b-live-page')
  check(pageBLive.error === undefined && pageBLive.fusionApprovals === 0, 'the still-open page exposes no decidable approval after the unload', JSON.stringify(pageBLive))
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'session-tool.json'), JSON.stringify({
    sidekickSessionId,
    tool,
    boundary,
    events: sidekickEvents.map((event) => ({ type: event.type, seq: event.seq, data: event.data })),
  }, null, 2) + '\n')
  state.removed = {
    removal: { code: removal.code, output: removal.output },
    hostAlive,
    slowMarkerExists: existsSync(slowMarker),
    captureBeforeRemoval: captureActive,
    captureAfterRemoval,
    sessionsAfterRemoval: sessionsAfterRemoval.length,
    tool,
    boundary,
    snapshot: snapshotB,
    pageFresh: pageBFresh,
    pageLive: pageBLive,
    captureBeforeLiveProbe,
    captureAfterLiveProbe,
  }
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'domain.json'), JSON.stringify(snapshotB, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'state.json'), JSON.stringify(state.removed, null, 2) + '\n')

  const stopA = await stopHost(hostA)
  hostA = null
  check(stopA.exited, 'the installed Host exits cleanly after SIGTERM', String(stopA.code))
  const leftoversB = hostProcessesMatching(HOME)
  check(leftoversB.length === 0, 'no process remains tied to the isolated home after the unload', JSON.stringify(leftoversB))

  // ------------------------------- phase C: restart without the plugin
  const captureBeforeRestart = readJsonl(capturePath).length
  hostB = await startHost(overlayWithoutPlugin, 'without-plugin')
  check(hostB.url.startsWith('http://127.0.0.1'), 'the Host starts after the plugin is removed', '')
  const pageC = await probePage(hostB.url, join(EVIDENCE, 'phase-c-without-plugin'), 'phase-c')
  check(pageC.fusionPanels === 0 && pageC.fusionApprovals === 0 && pageC.fusionActions === 0, 'no Fusion surface is mounted without the plugin', JSON.stringify(pageC))
  check(readJsonl(capturePath).length === captureBeforeRestart, 'the plugin-free restart issues no model request', String(captureBeforeRestart) + ' -> ' + String(readJsonl(capturePath).length))
  check(!existsSync(slowMarker), 'the plugin-free restart does not replay the tool side effect', slowMarker)
  const sessionsC = readSessions(HOME)
  check(sessionsC.some((session) => session.id === leadSessionId) && sessionsC.some((session) => session.id === sidekickSessionId), 'the plugin-free restart keeps both original Sessions', JSON.stringify({ leadSessionId, sidekickSessionId }))
  check(sessionsC.filter((session) => session.id.startsWith('fusion-sidekick-')).length === 1, 'the plugin-free restart creates no replacement Sidekick Session', String(sessionsC.filter((session) => session.id.startsWith('fusion-sidekick-')).length))
  const stopB = await stopHost(hostB)
  hostB = null
  check(stopB.exited, 'the plugin-free Host exits cleanly after SIGTERM', String(stopB.code))
  const leftoversC = hostProcessesMatching(HOME)
  check(leftoversC.length === 0, 'no process remains after the plugin-free Host exits', JSON.stringify(leftoversC))
  state.withoutPlugin = { captureBeforeRestart, captureAfterRestart: readJsonl(capturePath).length, page: pageC, sessions: sessionsC.length, stop: stopB, leftovers: leftoversC }
  writeFileSync(join(EVIDENCE, 'phase-c-without-plugin', 'state.json'), JSON.stringify(state.withoutPlugin, null, 2) + '\n')

  // ------------------------- phase D: reinstall and startup recovery
  const reinstall = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
  check(reinstall.code === 0, 'the same packed tarball reinstalls after removal', 'exit ' + String(reinstall.code))
  check(reinstall.sha256 === packed.sha256, 'the reinstalled artifact has the same identity', reinstall.sha256)
  const captureBeforeRecovery = readJsonl(capturePath).length
  hostC = await startHost(overlayWithPlugin, 'reinstalled')
  check(hostC.url.startsWith('http://127.0.0.1'), 'the Host restarts with the plugin reinstalled', '')
  await sleep(4500)
  const domainD = readDomain(databasePath)
  const snapshotD = snapshot(domainD)
  check(snapshotD !== null && snapshotD.recoveryCases.length >= 1, 'startup recovery opens a durable recovery case for the interrupted work', JSON.stringify(snapshotD?.recoveryCases))
  check(snapshotD !== null && snapshotD.collaboration.some((row) => String(row.convergence) === 'uncertain'), 'startup recovery reports the unknown native outcome as uncertain, never settled', JSON.stringify(snapshotD?.collaboration))
  check(activationB !== undefined && snapshotD !== null && snapshotD.activations.some((row) => row.id === activationB.activation_id && ['uncertain', 'failed'].includes(String(row.state))), 'the interrupted activation is durably non-effective after recovery', JSON.stringify(snapshotD?.activations))
  check(!existsSync(slowMarker), 'startup recovery does not replay the tool side effect', slowMarker)
  check(readJsonl(capturePath).length === captureBeforeRecovery, 'startup recovery issues no model request', String(captureBeforeRecovery) + ' -> ' + String(readJsonl(capturePath).length))
  const sessionsD = readSessions(HOME)
  check(sessionsD.some((session) => session.id === leadSessionId) && sessionsD.some((session) => session.id === sidekickSessionId), 'startup recovery keeps both original Sessions', JSON.stringify({ leadSessionId, sidekickSessionId }))
  check(sessionsD.filter((session) => session.id.startsWith('fusion-sidekick-')).length === 1, 'startup recovery creates no replacement Sidekick Session', String(sessionsD.filter((session) => session.id.startsWith('fusion-sidekick-')).length))
  const stopC = await stopHost(hostC)
  hostC = null
  check(stopC.exited, 'the reinstalled Host exits cleanly after SIGTERM', String(stopC.code))
  const leftoversD = hostProcessesMatching(HOME)
  check(leftoversD.length === 0, 'no process remains after the reinstalled Host exits', JSON.stringify(leftoversD))
  state.recovered = {
    reinstall: { code: reinstall.code, sha256: reinstall.sha256 },
    snapshot: snapshotD,
    captureBeforeRecovery,
    captureAfterRecovery: readJsonl(capturePath).length,
    sessions: sessionsD.length,
    stop: stopC,
    leftovers: leftoversD,
  }
  writeFileSync(join(EVIDENCE, 'phase-d-recovered', 'domain.json'), JSON.stringify(snapshotD, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'phase-d-recovered', 'state.json'), JSON.stringify(state.recovered, null, 2) + '\n')

  // ------------------------------------------- explicit outcome classification
  state.outcome = {
    sideEffect: {
      markerPath: slowMarker,
      markerExists: existsSync(slowMarker),
      classified: existsSync(slowMarker) ? 'irreversible-side-effect-observed' : 'not-applied',
    },
    cancellation: {
      startMarkerExists: existsSync(startMarker),
      turnEnded: state.removed.boundary.turnEndAfter !== null,
      toolResultError: state.removed.tool.results.some((result) => result.isError),
      classified: state.removed.boundary.turnEndAfter !== null ? 'native-execution-ended' : 'native-execution-unverified',
    },
    nativeUnknown: {
      activationBeforeRecovery: activationB === undefined ? null : String(activationB.state),
      recoveryCases: snapshotD === null ? 0 : snapshotD.recoveryCases.length,
      convergenceAfterRecovery: snapshotD === null ? null : snapshotD.collaboration.map((row) => String(row.convergence)),
      classified: snapshotD !== null && snapshotD.collaboration.some((row) => String(row.convergence) === 'uncertain') ? 'unknown-preserved' : 'unknown-not-reported',
    },
    noReplay: {
      captureUnchanged: readJsonl(capturePath).length === captureActive,
      markerAbsent: !existsSync(slowMarker),
      noReplacementSidekick: readSessions(HOME).filter((session) => session.id.startsWith('fusion-sidekick-')).length === 1,
      originalSessionsKept: readSessions(HOME).some((session) => session.id === leadSessionId) && readSessions(HOME).some((session) => session.id === sidekickSessionId),
    },
  }
} finally {
  if (hostA !== null) await stopHost(hostA)
  if (hostB !== null) await stopHost(hostB)
  if (hostC !== null) await stopHost(hostC)
  if (scenarioBrowser !== null) await disposeOwnedBrowser(scenarioBrowser, 'drive-slow')
  const browserRun = await browsers.shutdown()
  if (!browserRun.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: browserRun.reports.map((report) => report.summary), reaped: browserRun.reaped.map((entry) => ({ status: entry.status, runId: entry.runId })) }))
  writeFileSync(join(EVIDENCE, 'summary.json'), JSON.stringify({
    passed: failures.length === 0,
    checks: checksRun,
    failures,
    profile: PROFILE,
    home: HOME,
    database: databasePath,
    tarball: packed === null ? null : tarballSummary(packed),
    expectedSha256: EXPECTED_SHA256,
    slowToolMs: SLOW_MS,
    markers: { startMarker, slowMarker, startMarkerExists: existsSync(startMarker), slowMarkerExists: existsSync(slowMarker) },
    state,
  }, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ passed: failures.length === 0, checks: checksRun, failures }, null, 2) + '\n')
}

console.log('[FC05-LIFECYCLE] ' + String(checksRun - failures.length) + '/' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE)
if (failures.length > 0) process.exitCode = 1
