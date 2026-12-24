/**
 * M7-IRF Recovery Presenter E3: a real Host restart and a durable case.
 *
 * Phase 1 leaves a real Sidekick approval pending and the Host process is
 * killed. Phase 2 is a NEW Host process on the same profile and database; the
 * real browser opens the existing Lead Session, reads the durable Recovery Case
 * in the Fusion-owned presenter (which shows the state version the user
 * observed and requires no manual input), confirms it, then reloads the page and
 * finds the case still settled. Phase 3 is a second Host process that must
 * observe the same durable result: no reopened case, no replayed decision and no
 * model request.
 *
 * Evidence: `evidence/m7/recovery-web/`.
 *
 * @module scripts/e2e/m7-recovery
 */

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { buildStopScript, prepareWorkspace, TASK_TEXT } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = join(REPO, 'evidence', 'm7', 'recovery-web')
const HOME = join(tmpdir(), 'fusion-m7-recovery-home-' + String(process.pid))
const PROFILE = 'fusion-m7-recovery'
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
 * Real transport breaker used by the visual/offline Recovery probe. Stopping
 * the proxy closes the browser's established sockets; restarting it on the same
 * port lets the native client reconnect to the same Host and token.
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
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      resolveStop(undefined)
    }
    closing.close(finish)
    closing.closeAllConnections?.()
    setTimeout(finish, 1000).unref()
  })
  return { start, stop, get port() { return listening } }
}

function runDsh(args) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [DSH, ...args], { cwd: REPO, env: { ...process.env, DSH_HOME: HOME }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => { output += String(chunk) })
    child.stderr.on('data', (chunk) => { output += String(chunk) })
    child.on('exit', (code) => resolveRun({ code, output }))
  })
}

function readDomain() {
  const path = findFusionDatabase(HOME, PROFILE)
  if (!existsSync(path)) return null
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    return {
      collaboration: database.prepare('SELECT * FROM collaborations').all(),
      approvals: database.prepare('SELECT * FROM approvals').all(),
      activations: database.prepare('SELECT * FROM activation_intents').all(),
      recoveryCases: database.prepare('SELECT * FROM recovery_cases').all(),
      commands: database.prepare('SELECT * FROM control_commands').all(),
    }
  } catch {
    return {
      collaboration: database.prepare('SELECT * FROM collaborations').all(),
      approvals: database.prepare('SELECT * FROM approvals').all(),
      activations: database.prepare('SELECT * FROM activation_intents').all(),
      recoveryCases: database.prepare('SELECT * FROM recovery_cases').all(),
    }
  } finally {
    database.close()
  }
}

async function startHost(overlayPath) {
  const port = await freePort()
  // The Host is owned from the moment it exists: the ChildProcess is registered
  // before the ready wait, so a signal or a ready failure cannot leak it.
  const managed = await browsers.startHost({
    label: 'web-host',
    port,
    command: process.execPath,
    args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 60_000,
    cleanupPaths: [HOME],
  })
  return { host: managed.child, managedHost: managed, owner: browsers, url: managed.url, log: () => managed.log() }
}

/** Stop one owned Host through the run context and confirm the port release. */
async function stopHost(handle) {
  if (handle === null || handle === undefined) return { exited: true, portReleased: true }
  const report = await handle.owner.stopHost(handle.managedHost)
  return { exited: report.processExited, portReleased: report.portReleased }
}

/** Run one recovery browser phase on a parent-owned browser. */
async function runDriver(url, phase, scenarioPath, extraEnv = {}) {
  const browser = await browsers.launchBrowser('drive-' + phase, { profileDir: join(HOME, 'chrome-' + phase) })
  try {
    const drive = await runChildProcess(browsers, {
      label: 'browser-drive-' + phase,
      command: process.execPath,
      args: [join(REPO, 'scripts', 'e2e', 'drive-m7-recovery.mjs'), url, EVIDENCE, phase, scenarioPath],
      cwd: REPO,
      env: { FUSION_CAPTURE_PATH: capturePath, FUSION_SCRIPT_PATH: scriptPath, ...extraEnv, ...browsers.envForBrowser(browser) },
      timeoutMs: 30 * 60 * 1000,
    })
    if (drive.code !== 0) throw new Error('the recovery browser drive exited ' + String(drive.code))
  } finally {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive-' + phase)
    if (failure !== null) check(false, failure)
  }
}

function readJson(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
const browsers = createRunContext({ label: 'm7-recovery', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
const marker = prepareWorkspace(HOME, WORKSPACE)
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const logPath = join(HOME, 'web.log')
writeFileSync(scriptPath, scriptedProviderJson(buildStopScript(marker)))
writeFileSync(scenarioPath, JSON.stringify({ taskText: TASK_TEXT, markerPath: marker, finalText: '' }, null, 2))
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
].join('\n') + '\n')

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
const packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
check(packed.code === 0, 'the packed tarball installs through dsh plugin add', 'exit ' + String(packed.code))
const installed = installedPluginLocation(HOME, PROFILE, REPO)
check(installed.real !== null && installed.outsideRepo, 'the installed plugin resolves outside the repository', String(installed.real))
check(installedPatch(HOME, PROFILE).includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')

let first = null
let second = null
let third = null
try {
  first = await startHost(overlayPath)
  await runDriver(first.url, '1', scenarioPath).catch((error) => {
    check(false, 'phase 1 opened the Fusion Session and exposed the pending approval', String(error && error.message).slice(0, 400))
  })
  const phase1 = readJson(join(EVIDENCE, 'phase1.json'))
  check(phase1?.panel?.approvals === 1, 'phase 1 exposes a real pending approval before the restart', JSON.stringify(phase1?.panel))
  check(!existsSync(marker), 'the undecided governed operation wrote no marker', marker)
  // The restarted phases open the exact Lead Session phase 1 created, by id.
  const phaseOneLead = phase1?.panel?.lead
  check(typeof phaseOneLead === 'string' && phaseOneLead.startsWith('session-'), 'phase 1 recorded the real Lead Session identity', String(phaseOneLead))
  writeFileSync(scenarioPath, JSON.stringify({ taskText: TASK_TEXT, markerPath: marker, finalText: '', leadSessionId: phaseOneLead }, null, 2))

  await stopHost(first)
  await sleep(3000)
  second = await startHost(overlayPath)
  const secondPort = Number(new URL(second.url).port)
  const transport = createTcpProxy(secondPort)
  await transport.start()
  const transportDir = join(HOME, 'transport-control')
  rmSync(transportDir, { recursive: true, force: true })
  mkdirSync(transportDir, { recursive: true })
  const transportWatcher = (async () => {
    const deadline = Date.now() + 20 * 60 * 1000
    while (Date.now() < deadline) {
      if (existsSync(join(transportDir, 'done'))) return
      if (existsSync(join(transportDir, 'disconnect.request'))) {
        await transport.stop()
        writeFileSync(join(transportDir, 'disconnect.killed'), String(Date.now()))
        await sleep(8000)
        await transport.start()
        writeFileSync(join(transportDir, 'disconnect.restored'), String(Date.now()))
        return
      }
      await sleep(200)
    }
  })()
  try {
    const proxiedUrl = second.url.replace('127.0.0.1:' + String(secondPort), '127.0.0.1:' + String(transport.port))
    await runDriver(proxiedUrl, '2', scenarioPath, { FUSION_TRANSPORT_DIR: transportDir }).catch((error) => {
      check(false, 'phase 2 settled the durable Recovery Case through the Fusion presenter', String(error && error.message).slice(0, 400))
    })
  } finally {
    writeFileSync(join(transportDir, 'done'), String(Date.now()))
    await transportWatcher
    await transport.stop()
  }
  const phase2 = readJson(join(EVIDENCE, 'phase2.json'))
  const before = phase2?.before ?? null
  check(phase2 !== null, 'phase 2 recorded the Recovery presenter observations', JSON.stringify(phase2 === null ? null : { observed: phase2.observed }))
  check(typeof before?.recovery === 'string' && before.recovery.startsWith('recovery-'), 'the durable Case appeared in the real UI', String(before?.recovery))
  check(before?.manualVersionInput === false && before?.recoveryInputs === 0, 'the Recovery panel has no manual state-version input', JSON.stringify({ manualVersionInput: before?.manualVersionInput, inputs: before?.recoveryInputs }))
  check(typeof before?.recoveryObserved === 'string' && before.recoveryObserved.length > 0 && Number(before.recoveryObserved) === Number(before?.stateVersion), 'the Recovery panel shows the state version the user observed', JSON.stringify({ observed: before?.recoveryObserved, stateVersion: before?.stateVersion }))
  check(/状态版本|state version/iu.test(String(before?.recoveryObservedLabel ?? '')) && String(before?.recoveryObservedLabel ?? '').includes(String(before?.recoveryObserved ?? '')), 'the observed version is labelled for the user', String(before?.recoveryObservedLabel ?? '').slice(0, 160))
  check(before?.recoveryStale === 'false', 'the freshly observed Case is not stale', String(before?.recoveryStale))
  check(before?.confirm?.disabled === false, 'the observed Case offers an enabled confirmation', JSON.stringify(before?.confirm))
  check(before?.refresh === null, 'no refresh action is offered while the observation is current', JSON.stringify(before?.refresh))
  if (phase2?.offlineRecovery !== null && phase2?.offlineRecovery !== undefined) {
    check(phase2.offlineRecovery.available === true && phase2.offlineRecovery.offlinePanel?.offline === true &&
      phase2.offlineRecovery.offlinePanel?.confirm?.disabled === true,
    'the disconnected Recovery Case is visibly offline and its confirmation is disabled', JSON.stringify({ available: phase2.offlineRecovery.available, offline: phase2.offlineRecovery.offlinePanel }))
    check(phase2.offlineRecovery.restored === true && phase2.offlineRecovery.onlinePanel?.offline === false &&
      phase2.offlineRecovery.onlinePanel?.recovery === before?.recovery,
    'the real reconnect restores the same unresolved Recovery Case without replaying it', JSON.stringify({ restored: phase2.offlineRecovery.restored, online: phase2.offlineRecovery.onlinePanel }))
  }
  check(Number(phase2?.stale?.stateVersion) > Number(before?.recoveryObserved), 'a legal route control write advanced the aggregate after the observation', JSON.stringify({ observed: before?.recoveryObserved, stale: phase2?.stale?.stateVersion }))
  check(phase2?.stale?.recoveryStale === 'true' && typeof phase2?.stale?.staleNotice === 'string' && phase2.stale.staleNotice.length > 0, 'the stale observation is shown with its stale hint', JSON.stringify({ stale: phase2?.stale?.recoveryStale, notice: phase2?.stale?.staleNotice }))
  check(phase2?.stale?.confirm?.disabled === true && phase2?.stale?.refresh?.disabled === false, 'the stale observation disables confirmation and offers explicit re-observation', JSON.stringify({ confirm: phase2?.stale?.confirm, refresh: phase2?.stale?.refresh }))
  check(String(phase2?.staleRefusalBody ?? '').includes('the confirmation targets a stale aggregate version'), 'the Host visibly refuses the stale recovery command', String(phase2?.staleRefusalBody ?? '').slice(0, 500))
  check(phase2?.staleAfterRefusal?.recovery === before?.recovery && phase2?.staleAfterRefusal?.phase === phase2?.stale?.phase && Number(phase2?.staleAfterRefusal?.stateVersion) === Number(phase2?.stale?.stateVersion), 'the refused stale command leaves the case, phase and runtime state unchanged', JSON.stringify({ before: phase2?.stale, after: phase2?.staleAfterRefusal }))
  check(Number(phase2?.refreshed?.recoveryObserved) === Number(phase2?.refreshed?.stateVersion) && phase2?.refreshed?.recoveryStale === 'false', 'explicit re-observation freezes the current aggregate version', JSON.stringify(phase2?.refreshed))
  check(phase2?.refreshed?.confirm?.disabled === false, 'the re-observed Case offers an enabled confirmation', JSON.stringify(phase2?.refreshed?.confirm))
  check(phase2?.after?.recovery === null, 'the confirmed Case leaves the presenter', String(phase2?.after?.recovery))
  check(phase2?.after?.phase === 'lead-active', 'the confirmed domain returns to a legal Lead generation', String(phase2?.after?.phase))
  // M8 presentation migration: the shipped client has no success-message
  // channel (no locale key, feedback renders failures only); the user-visible
  // confirmation result is the case leaving the presenter, the strip returning
  // to a legal Lead generation and the absence of error feedback — the same
  // positive signal the retired transient message carried.
  check(phase2?.after?.message === null && phase2?.after?.recovery === null && phase2?.after?.phase === 'lead-active',
    'the user sees the confirmation result as the case leaving the presenter with no error feedback', String(phase2?.after?.message).slice(0, 200))
  check(phase2?.afterReload?.recovery === null, 'a page refresh keeps the settled Case settled', String(phase2?.afterReload?.recovery))
  check(phase2?.afterReload?.phase === 'lead-active', 'the reloaded projection stays at a legal Lead generation', String(phase2?.afterReload?.phase))
  check(phase2?.capture?.beforeDecision === phase2?.capture?.afterDecision, 'the recovery decision issued no model request', String(phase2?.capture?.beforeDecision) + ' -> ' + String(phase2?.capture?.afterDecision))
  const captureBeforeReload = phase2?.capture?.beforeReload
  check(captureBeforeReload === phase2?.capture?.afterReload, 'the page refresh issued no model request', String(captureBeforeReload) + ' -> ' + String(phase2?.capture?.afterReload))

  await stopHost(second)
  await sleep(3000)
  third = await startHost(overlayPath)
  await runDriver(third.url, '3', scenarioPath).catch((error) => {
    check(false, 'phase 3 reopened the session after a second Host restart', String(error && error.message).slice(0, 400))
  })
  const phase3 = readJson(join(EVIDENCE, 'phase3.json'))
  check(phase3 !== null && phase3.panel !== null, 'phase 3 rebuilt the Lead projection after the second restart', JSON.stringify(phase3?.panel))
  check(phase3?.recoveryVisible === false && phase3?.panel?.recovery === null, 'the settled Case stays settled after the Host restart', JSON.stringify({ visible: phase3?.recoveryVisible, recovery: phase3?.panel?.recovery }))
  check(phase3?.panel?.phase === 'lead-active', 'the restarted client stays at a legal Lead generation', String(phase3?.panel?.phase))
  check((phase3?.capture ?? 0) === (phase2?.capture?.afterReload ?? -1), 'the second restart and the settled Case issued no model request', String(phase2?.capture?.afterReload) + ' -> ' + String(phase3?.capture))

  const domain = readDomain()
  const collaboration = domain?.collaboration?.[0]
  const recovery = domain?.recoveryCases?.[0]
  check(recovery !== undefined && String(recovery.state) === 'confirmed', 'the durable Recovery Case is confirmed', JSON.stringify(domain?.recoveryCases?.map(row => row.state)))
  // The Host accepts only the exact aggregate version the user observed: the
  // confirmation is one durable write from that version, so the freshly observed
  // projection is observed + 1. A stale or fabricated version would have been
  // refused instead.
  check(Number(phase2?.after?.stateVersion) === Number(phase2?.refreshed?.recoveryObserved) + 1, 'the confirmation advanced exactly the re-observed aggregate version', JSON.stringify({ observed: phase2?.refreshed?.recoveryObserved, after: phase2?.after?.stateVersion }))
  check(collaboration !== undefined && Number(collaboration.state_version) >= Number(phase2?.refreshed?.recoveryObserved) + 1, 'the durable aggregate advanced from the re-observed version', JSON.stringify({ observed: phase2?.refreshed?.recoveryObserved, durable: collaboration?.state_version }))
  check(recovery !== undefined && recovery.confirmation_command_id !== null && recovery.confirmation_command_id !== undefined, 'the durable Case records the trusted command that confirmed it', String(recovery?.confirmation_command_id))
  check(collaboration !== undefined && String(collaboration.convergence) === 'uncertain', 'unknown native work stays honestly uncertain after the confirmation', String(collaboration?.convergence))
  check(domain?.approvals?.every(row => ['uncertain', 'cancelled'].includes(String(row.state))), 'the old approval is never replayed as decidable', JSON.stringify(domain?.approvals?.map(row => row.state)))
  check(domain?.activations?.every(row => String(row.state) === 'uncertain' || String(row.state) === 'completed'), 'no crashed activation was replayed', JSON.stringify(domain?.activations?.map(row => row.state)))
  check(domain?.recoveryCases?.length === 1, 'no second Recovery Case was opened after the restart', JSON.stringify(domain?.recoveryCases?.map(row => row.case_id)))
  check(domain?.commands?.length === 1 && domain.commands[0]?.kind === 'recover', 'the recovery path created exactly one control command, the real user decision', JSON.stringify(domain?.commands?.map(row => ({ kind: row.kind, state: row.state }))))
  check(!existsSync(marker), 'recovery performed no native operation', marker)

  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({
    checks: checksRun,
    failures,
    phase1,
    phase2,
    phase3,
    packed: tarballSummary(packed),
    installed: installed.real,
    database: findFusionDatabase(HOME, PROFILE),
    domain: { recoveryCases: domain?.recoveryCases, approvals: domain?.approvals, activations: domain?.activations, collaboration: domain?.collaboration, commands: domain?.commands },
  }, null, 2) + '\n')
} finally {
  try { writeFileSync(logPath, (first?.log() ?? '') + '\n--- restarted ---\n' + (second?.log() ?? '') + '\n--- restarted again ---\n' + (third?.log() ?? '')) } catch { /* best effort */ }
  await stopHost(first)
  await stopHost(second)
  await stopHost(third)
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
  if (existsSync(logPath)) cpSync(logPath, join(EVIDENCE, 'web.log'))
}

console.log(failures.length === 0
  ? '\n[E3-M7-RECOVERY] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M7-RECOVERY] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
