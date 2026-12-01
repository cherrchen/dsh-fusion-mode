/**
 * M7 lifecycle: remove the installed plugin while a Sidekick is pending.
 *
 * The composition is the formal packed tarball installed through the real
 * `dsh plugin add` path, a real Web Host, a real browser user, and the native
 * approval service. The Sidekick blocks on a governed tool; the user never
 * decides it. While the approval is pending the plugin is removed from the
 * profile, the Host is stopped, restarted without the plugin, and then the
 * plugin is reinstalled and the Host restarted again.
 *
 * The evidence answers four questions:
 *  - the governed operation never executed (marker absent) and no model
 *    request, Session or Agent was created by removal or restart;
 *  - the running Host is not disturbed by the removal and exits cleanly;
 *  - without the plugin the client shows no live Fusion surface and the old
 *    approval has no deciding path;
 *  - after reinstall, startup recovery reports the old approval as
 *    non-decidable (`uncertain`/`cancelled`), never replays it, and the old
 *    decision is refused.
 *
 * Evidence: `evidence/m7/uninstall-lifecycle/`.
 *
 * @module scripts/e2e/m7-uninstall
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import { buildStopScript, prepareWorkspace, TASK_TEXT, FINAL_TEXT } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'
import { CdpSession, launchChrome, waitForTarget } from './cdp.mjs'
import { runArchiveLifecycle } from './archive-lifecycle.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = join(REPO, 'evidence', 'm7', 'uninstall-lifecycle')
const HOME = join(tmpdir(), 'fusion-m7-uninstall-home-' + String(process.pid))
const PROFILE = 'fusion-m7-uninstall'
const WORKSPACE = join(HOME, 'workspace')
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

/** One durable read-only view of the Fusion database. */
function readDomain(databasePath) {
  if (!existsSync(databasePath)) return null
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return {
      collaboration: database.prepare('SELECT * FROM collaborations').all(),
      roleBindings: database.prepare('SELECT * FROM role_bindings').all(),
      approvals: database.prepare('SELECT * FROM approvals').all(),
      commands: database.prepare('SELECT * FROM control_commands').all(),
      userTasks: database.prepare('SELECT * FROM user_tasks').all(),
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
    approvals: domain.approvals.map((row) => ({ id: row.approval_id, state: row.state, tool: row.tool_name, epoch: row.epoch })),
    roleBindings: domain.roleBindings.map((row) => ({ session: row.native_session_id, role: row.role, lifecycle: row.lifecycle, batch: row.batch_id })),
    activations: domain.activations.map((row) => ({ id: row.activation_id, state: row.state, epoch: row.epoch, session: row.native_session_id })),
    batches: domain.batches.map((row) => ({ id: row.batch_id, status: row.status, revision: row.revision })),
    effects: domain.effects.map((row) => ({ id: row.effect_id, state: row.state, type: row.effect_type })),
    recoveryCases: domain.recoveryCases.map((row) => ({ id: row.case_id, state: row.state, reason: row.reason_code, phase: row.phase, convergence: row.convergence })),
    collaboration: domain.collaboration.map((row) => ({ id: row.lead_session_id, phase: row.phase, convergence: row.convergence, epoch: row.epoch, owner: row.owner_session_id })),
    userTasks: domain.userTasks.map((row) => ({ id: row.user_task_id, status: row.status })),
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

/** Process command lines matching one literal token; never fails on no match. */
function processesMatching(token) {
  try {
    const output = execFileSync('pgrep', ['-fl', token], { encoding: 'utf8' })
    return output.trim().split('\n').filter(Boolean)
  } catch {
    return []
  }
}

function childrenOf(pid) {
  try {
    const output = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
    return output.trim().split('\n').filter(Boolean).map(Number)
  } catch {
    return []
  }
}

/**
 * Kill the test browser launched for one phase.
 *
 * `drive-m6` ends its restart phase through `process.exit`, so its `finally`
 * never runs and Chrome would outlive the driver. That is test infrastructure,
 * not plugin behavior; the lifecycle evidence reaps its own browser explicitly
 * so the remaining process check is about the Host and the plugin only.
 * @param directory - the Chrome user-data directory of this phase.
 */
async function reapChrome(directory) {
  const pids = processesMatching(directory)
    .map((line) => Number(line.split(' ')[0]))
    .filter((pid) => Number.isInteger(pid) && pid > 0)
  for (const pid of pids) {
    try { process.kill(pid, 'SIGKILL') } catch {}
  }
  const deadline = Date.now() + 5000
  while (Date.now() < deadline && processesMatching(directory).length > 0) await sleep(250)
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
  const port = await freePort()
  const chromeDir = join(HOME, 'chrome-' + label)
  const { child, endpoint } = launchChrome({ port, userDataDir: chromeDir })
  try {
    const page = await waitForTarget(endpoint)
    const session = await CdpSession.connect(page)
    await session.send('Page.enable')
    await session.send('Runtime.enable')
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await session.send('Page.navigate', { url })
    await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the Web client shell', 30_000)
    await sleep(1500)
    const observation = await session.evaluate(`(() => ({
      body: document.body.innerText,
      fusionPanels: document.querySelectorAll('[data-fusion-panel]').length,
      fusionApprovals: document.querySelectorAll('[data-fusion-approval]').length,
      fusionActions: document.querySelectorAll('[data-fusion-action]').length,
      fusionHandoffs: document.querySelectorAll('[data-fusion-handoff-card]').length,
      fusionWorkbench: document.querySelectorAll('[data-fusion-sidekick]').length,
    }))()`)
    await session.screenshot(join(outDir, label + '-client.png'))
    writeFileSync(join(outDir, label + '-dom.json'), JSON.stringify(observation, null, 2))
    session.close()
    return observation
  } finally {
    child.kill('SIGKILL')
    await reapChrome(chromeDir)
  }
}

// ---------------------------------------------------------------- workspace
rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
for (const phase of ['phase-a-pending', 'phase-b-removed', 'phase-c-without-plugin', 'phase-d-reinstalled']) {
  mkdirSync(join(EVIDENCE, phase), { recursive: true })
}
const marker = prepareWorkspace(HOME, WORKSPACE)
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const scenarioPath = join(HOME, 'scenario.json')
const overlayWithPlugin = join(HOME, 'overlay-with-plugin.yml')
const overlayWithoutPlugin = join(HOME, 'overlay-without-plugin.yml')
const driverPath = join(REPO, 'scripts', 'e2e', 'drive-m6.mjs')

// The Sidekick blocks on the real approval-gated probe; no later script entry
// exists, so the governed operation can only run through a user decision.
writeFileSync(scriptPath, JSON.stringify(buildStopScript(marker), null, 2))
writeFileSync(scenarioPath, JSON.stringify({
  taskText: TASK_TEXT,
  taskProbe: 'M6-TASK-ALLOW',
  finalText: FINAL_TEXT,
  markerPath: marker,
  commandMode: 'restart',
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

// ------------------------------------------------------------------- phase A
const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
const packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
check(packed.code === 0, 'the packed tarball installs through dsh plugin add', 'exit ' + String(packed.code))
const installedA = installedPluginLocation(HOME, PROFILE, REPO)
check(installedA.real !== null && installedA.outsideRepo, 'the installed plugin resolves outside the repository', String(installedA.real))
check(installedPatch(HOME, PROFILE).includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')
const databasePath = findFusionDatabase(HOME, PROFILE)

let hostA = null
let hostB = null
let hostC = null
let phaseA = null
let phaseB = null
let phaseC = null
let phaseD = null
try {
  hostA = await startHost(overlayWithPlugin, 'installed')
  check(hostA.url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', hostA.url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostA.log().includes(warning), 'the installed host composition activates without "' + warning + '"', '')
  }
  const cdpA = await freePort()
  const driveA = await new Promise((resolveDrive, rejectDrive) => {
    const child = spawn(process.execPath, [driverPath, hostA.url, join(EVIDENCE, 'phase-a-pending'), scenarioPath], {
      cwd: REPO,
      stdio: 'inherit',
      env: {
        ...process.env,
        FUSION_CAPTURE_PATH: capturePath,
        FUSION_SCRIPT_PATH: scriptPath,
        FUSION_CHROME_DIR: join(HOME, 'chrome-a'),
        FUSION_CDP_PORT: String(cdpA),
      },
    })
    child.on('exit', (code) => (code === 0 ? resolveDrive(undefined) : rejectDrive(new Error('the phase-A browser drive exited ' + String(code)))))
  }).then(() => true, (error) => { console.log(String(error)); return false })
  await reapChrome(join(HOME, 'chrome-a'))
  check(driveA, 'the real browser user reached the pending Sidekick approval', '')
  const phaseACommandLog = JSON.parse(readFileSync(join(EVIDENCE, 'phase-a-pending', 'command-log.json'), 'utf8'))
  const domainA = readDomain(databasePath)
  const snapshotA = snapshot(domainA)
  const sessionsA = readSessions(HOME)
  const captureA = readJsonl(capturePath).length
  const approvalA = domainA?.approvals.find((row) => String(row.approval_id) === phaseACommandLog.approvalId)
  check(phaseACommandLog.approvalId !== null, 'the pending approval has a real native occurrence identity', String(phaseACommandLog.approvalId))
  check(approvalA !== undefined && ['pending', 'held', 'asked'].includes(String(approvalA.state)), 'the approval is durably pending before removal', String(approvalA?.state))
  check(!existsSync(marker), 'the governed operation has not executed while the approval is pending', marker)
  check(sessionsA.length === 2, 'the pending state has exactly one Lead and one Sidekick Session', String(sessionsA.length))
  check(snapshotA !== null && snapshotA.roleBindings.some((row) => row.role === 'sidekick' && row.lifecycle === 'live'), 'a live Sidekick binding exists', JSON.stringify(snapshotA?.roleBindings))
  check(snapshotA !== null && snapshotA.activations.some((row) => ['started', 'starting', 'prepared'].includes(row.state)), 'an effective Sidekick activation exists', JSON.stringify(snapshotA?.activations))
  check(snapshotA !== null && snapshotA.batches.some((row) => ['delegating', 'active', 'awaiting-decision', 'interrupted', 'rework'].includes(row.status)), 'the delegated batch is open', JSON.stringify(snapshotA?.batches))
  phaseA = { commandLog: phaseACommandLog, snapshot: snapshotA, sessions: sessionsA.length, capture: captureA, markerExists: existsSync(marker) }
  writeFileSync(join(EVIDENCE, 'phase-a-pending', 'domain.json'), JSON.stringify(snapshotA, null, 2))
  writeFileSync(join(EVIDENCE, 'phase-a-pending', 'host.log'), hostA.log())
  writeFileSync(join(EVIDENCE, 'phase-a-pending', 'state.json'), JSON.stringify(phaseA, null, 2))

  // ----------------------------------------------------------------- phase B
  const captureBeforeRemoval = readJsonl(capturePath).length
  const removal = await runDsh(['plugin', '--profile', PROFILE, 'remove', 'dsh-fusion-mode'])
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'remove.log'), removal.output)
  check(removal.code === 0, 'the installed plugin is removed through the real dsh plugin path', 'exit ' + String(removal.code))
  const installedB = installedPluginLocation(HOME, PROFILE, REPO)
  check(installedB.real === null, 'the plugin directory is gone after removal', String(installedB.directory))
  const profilePackage = JSON.parse(readFileSync(join(HOME, 'profiles', PROFILE, 'package.json'), 'utf8'))
  check(!(profilePackage.dependencies ?? {})['dsh-fusion-mode'] && !(profilePackage.dsh?.profile?.bundles ?? []).includes('dsh-fusion-mode'), 'the profile no longer depends on or activates the plugin', JSON.stringify(profilePackage))
  await sleep(2500)
  const hostAAlive = isAlive(hostA.child.pid)
  const captureAfterRemoval = readJsonl(capturePath).length
  check(hostAAlive, 'removing the plugin does not kill the already-running Host', String(hostA.child.pid))
  check(!existsSync(marker), 'removal does not execute the governed operation', marker)
  check(captureAfterRemoval === captureBeforeRemoval, 'removal issues no model request', String(captureBeforeRemoval) + ' -> ' + String(captureAfterRemoval))
  const domainB = readDomain(databasePath)
  const snapshotB = snapshot(domainB)
  check(JSON.stringify(snapshotB?.approvals) === JSON.stringify(snapshotA.approvals), 'removal does not silently rewrite the durable approval', JSON.stringify(snapshotB?.approvals))
  const stopA = await stopHost(hostA)
  hostA = null
  check(stopA.exited, 'the installed Host exits cleanly after SIGTERM', String(stopA.code))
  const leftoversB = processesMatching(HOME)
  check(leftoversB.length === 0, 'no process remains tied to the isolated home', JSON.stringify(leftoversB))
  phaseB = {
    removal: { code: removal.code, output: removal.output },
    hostAlive: hostAAlive,
    captureBeforeRemoval,
    captureAfterRemoval,
    snapshot: snapshotB,
    stop: stopA,
    leftovers: leftoversB,
  }
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'domain.json'), JSON.stringify(snapshotB, null, 2))
  writeFileSync(join(EVIDENCE, 'phase-b-removed', 'state.json'), JSON.stringify(phaseB, null, 2))

  // ----------------------------------------------------------------- phase C
  const captureBeforeRestart = readJsonl(capturePath).length
  hostB = await startHost(overlayWithoutPlugin, 'without-plugin')
  check(hostB.url.startsWith('http://127.0.0.1'), 'the Host starts after the plugin is removed', hostB.url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostB.log().includes(warning), 'the plugin-free host composition activates without "' + warning + '"', '')
  }
  const pageC = await probePage(hostB.url, join(EVIDENCE, 'phase-c-without-plugin'), 'phase-c')
  check(pageC.body.includes('新会话'), 'the native client still loads without the plugin', '')
  check(pageC.fusionPanels === 0 && pageC.fusionApprovals === 0 && pageC.fusionActions === 0 && pageC.fusionHandoffs === 0, 'no live Fusion surface is mounted without the plugin', JSON.stringify(pageC))
  const captureAfterPageC = readJsonl(capturePath).length
  check(captureAfterPageC === captureBeforeRestart, 'loading the plugin-free client issues no model request', String(captureBeforeRestart) + ' -> ' + String(captureAfterPageC))
  const domainC = readDomain(databasePath)
  const snapshotC = snapshot(domainC)
  check(JSON.stringify(snapshotC?.approvals) === JSON.stringify(snapshotA.approvals), 'the old approval stays a durable non-decided record without the plugin', JSON.stringify(snapshotC?.approvals))
  check(!existsSync(marker), 'the old approval is not replayed without the plugin', marker)
  const hostBLog = hostB.log()
  const stopB = await stopHost(hostB)
  hostB = null
  check(stopB.exited, 'the plugin-free Host exits cleanly after SIGTERM', String(stopB.code))
  const leftoversC = processesMatching(HOME)
  check(leftoversC.length === 0, 'no process remains after the plugin-free Host exits', JSON.stringify(leftoversC))
  phaseC = {
    page: pageC,
    captureBeforeRestart,
    captureAfterPageC,
    snapshot: snapshotC,
    stop: stopB,
    leftovers: leftoversC,
  }
  writeFileSync(join(EVIDENCE, 'phase-c-without-plugin', 'domain.json'), JSON.stringify(snapshotC, null, 2))
  writeFileSync(join(EVIDENCE, 'phase-c-without-plugin', 'host.log'), hostBLog)
  writeFileSync(join(EVIDENCE, 'phase-c-without-plugin', 'state.json'), JSON.stringify(phaseC, null, 2))

  // ----------------------------------------------------------------- phase D
  const reinstall = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
  check(reinstall.code === 0, 'the same packed tarball reinstalls after removal', 'exit ' + String(reinstall.code))
  check(reinstall.sha256 === packed.sha256, 'the reinstalled artifact has the same identity', reinstall.sha256)
  check(installedPatch(HOME, PROFILE).includes('approvalBridge: hold'), 'the reinstalled patch still holds approvals', 'installed cordis.patch.yml')
  const captureBeforeRecovery = readJsonl(capturePath).length
  hostC = await startHost(overlayWithPlugin, 'reinstalled')
  check(hostC.url.startsWith('http://127.0.0.1'), 'the Host restarts with the plugin reinstalled', hostC.url.replace(/token=.*/u, 'token=…'))
  await sleep(3500)
  const domainD = readDomain(databasePath)
  const snapshotD = snapshot(domainD)
  const approvalD = domainD?.approvals.find((row) => String(row.approval_id) === phaseACommandLog.approvalId)
  check(approvalD !== undefined && ['uncertain', 'cancelled'].includes(String(approvalD.state)), 'startup recovery keeps the old approval non-decidable', String(approvalD?.state))
  check(snapshotD !== null && snapshotD.recoveryCases.length >= 1, 'startup recovery opens a durable recovery case for the interrupted domain', JSON.stringify(snapshotD?.recoveryCases))
  check(!existsSync(marker), 'startup recovery does not replay the governed operation', marker)
  check(readJsonl(capturePath).length === captureBeforeRecovery, 'startup recovery issues no model request', String(captureBeforeRecovery) + ' -> ' + String(readJsonl(capturePath).length))
  // The real user returns to the interrupted Session and attempts the old decision.
  cpSync(join(EVIDENCE, 'phase-a-pending', 'restart-phase1.json'), join(EVIDENCE, 'phase-d-reinstalled', 'restart-phase1.json'))
  const cdpD = await freePort()
  const driveD = await new Promise((resolveDrive, rejectDrive) => {
    const child = spawn(process.execPath, [driverPath, hostC.url, join(EVIDENCE, 'phase-d-reinstalled'), scenarioPath, '2'], {
      cwd: REPO,
      stdio: 'inherit',
      env: {
        ...process.env,
        FUSION_CAPTURE_PATH: capturePath,
        FUSION_SCRIPT_PATH: scriptPath,
        FUSION_CHROME_DIR: join(HOME, 'chrome-d'),
        FUSION_CDP_PORT: String(cdpD),
      },
    })
    child.on('exit', (code) => (code === 0 ? resolveDrive(undefined) : rejectDrive(new Error('the phase-D browser drive exited ' + String(code)))))
  }).then(() => true, (error) => { console.log(String(error)); return false })
  await reapChrome(join(HOME, 'chrome-d'))
  check(driveD, 'the real browser user reopens the interrupted Session after reinstall', '')
  const phase2 = existsSync(join(EVIDENCE, 'phase-d-reinstalled', 'restart-phase2.json'))
    ? JSON.parse(readFileSync(join(EVIDENCE, 'phase-d-reinstalled', 'restart-phase2.json'), 'utf8'))
    : null
  check(phase2 !== null && phase2.approveResult === 'refused', 'the old approval decision is refused after recovery', String(phase2?.approveResult))
  check(phase2 !== null && phase2.recoveryVisible === true, 'the client exposes the durable recovery case instead of a pending decision', String(phase2?.recoveryVisible))
  check(phase2 !== null && phase2.captureAtEnd === phase2.captureAtStart, 'the recovery inspection issues no model request', String(phase2?.captureAtStart) + ' -> ' + String(phase2?.captureAtEnd))
  const domainE = readDomain(databasePath)
  const snapshotE = snapshot(domainE)
  check(!existsSync(marker), 'the refused old approval never executes the governed operation', marker)
  check(snapshotE !== null && snapshotE.approvals.every((row) => row.state !== 'pending' && row.state !== 'allowed'), 'no decidable orphan approval remains after recovery', JSON.stringify(snapshotE?.approvals))
  const hostCLog = hostC.log()
  const stopC = await stopHost(hostC)
  hostC = null
  check(stopC.exited, 'the reinstalled Host exits cleanly after SIGTERM', String(stopC.code))
  const leftoversD = processesMatching(HOME)
  check(leftoversD.length === 0, 'no process remains after the reinstalled Host exits', JSON.stringify(leftoversD))
  phaseD = {
    reinstall: { code: reinstall.code, sha256: reinstall.sha256 },
    snapshotAfterRecovery: snapshotD,
    phase2,
    snapshotAfterDecision: snapshotE,
    stop: stopC,
    leftovers: leftoversD,
  }
  writeFileSync(join(EVIDENCE, 'phase-d-reinstalled', 'domain-after-recovery.json'), JSON.stringify(snapshotD, null, 2))
  writeFileSync(join(EVIDENCE, 'phase-d-reinstalled', 'domain-after-decision.json'), JSON.stringify(snapshotE, null, 2))
  writeFileSync(join(EVIDENCE, 'phase-d-reinstalled', 'host.log'), hostCLog)
  writeFileSync(join(EVIDENCE, 'phase-d-reinstalled', 'state.json'), JSON.stringify(phaseD, null, 2))
} finally {
  if (hostA !== null) await stopHost(hostA)
  if (hostB !== null) await stopHost(hostB)
  if (hostC !== null) await stopHost(hostC)
  await reapChrome(join(HOME, 'chrome-a'))
  await reapChrome(join(HOME, 'chrome-phase-c'))
  await reapChrome(join(HOME, 'chrome-d'))
  writeFileSync(join(EVIDENCE, 'summary.json'), JSON.stringify({
    passed: failures.length === 0,
    checks: checksRun,
    failures,
    profile: PROFILE,
    home: HOME,
    database: databasePath,
    tarball: tarballSummary(packed),
    marker,
    markerExists: existsSync(marker),
    phaseA,
    phaseB,
    phaseC,
    phaseD,
  }, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ passed: failures.length === 0, checks: checksRun, failures }, null, 2) + '\n')
}

console.log('[M7-UNINSTALL] ' + String(checksRun - failures.length) + '/' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE)

// ------------------------------------------------- IRF-06 archive lifecycle
// The pending-approval lifecycle above is preserved unchanged. The archive
// pass is the additional sequenced lifecycle: an active Sidekick Lead is
// archived through the native surface, the plugin is removed from the live
// profile, and the durable post-archive facts are checked across restarts.
const archivePass = await runArchiveLifecycle({ repo: REPO, dsh: DSH, expectedSha256: packed.sha256 })
const totalChecks = checksRun + archivePass.checks
const totalFailures = failures.length + archivePass.failures.length
const totalNotApplicable = archivePass.notApplicable ?? 0
console.log('[M7-UNINSTALL] ' + String(totalChecks - totalFailures) + '/' + String(totalChecks) + ' checks passed, ' + String(totalNotApplicable) + ' not applicable, across the pending-approval and archive lifecycles')
if (totalFailures > 0) process.exitCode = 1
