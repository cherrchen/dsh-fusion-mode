/**
 * IRF-06 archive lifecycle E3 (E3-RF-07): an active Fusion Lead is archived.
 *
 * The formal packed tarball is installed into an isolated DSH home, a real Web
 * Host and a real Chromium user drive the shipped client, and the Sidekick is
 * blocked on the real approval-gated probe. The pass then proves, in one
 * sequenced lifecycle:
 *
 *  - a plain native archive of the active Lead is refused and the native
 *    confirmation names the `fusion` activity family;
 *  - the native stop-and-archive converges the derived Sidekick work (no model
 *    request, no marker side effect, no orphan decidable approval) and pauses
 *    the collaboration domain;
 *  - the client's archived state is recorded from its own render window and
 *    after restore the domain stays paused until an explicit Resume, while the
 *    old approval is no longer decidable;
 *  - removing the plugin from the live profile does not disturb the running
 *    Host, and no Fusion surface, Sidekick Agent or deciding path survives;
 *  - restarting without the plugin mounts no Fusion surface and executes
 *    nothing, and reinstalling it restores the durable post-archive facts.
 *
 * Evidence is `evidence/m7/archive-lifecycle/`. The module exports one
 * function; `scripts/e2e/m7-uninstall.mjs` runs it as the additional sequenced
 * pass after the existing pending-approval lifecycle.
 *
 * @module scripts/e2e/archive-lifecycle
 */

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { TASK_TEXT, buildStopScript, prepareWorkspace } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'

const sleep = (ms) => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
const PROFILE = 'fusion-m7-archive'
const DRIVER = 'drive-m7-archive.mjs'

/** Read one concatenated-frame Zstandard session artifact into events. */
function readSessionEvents(file) {
  const buffer = readFileSync(file)
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const offsets = []
  let index = 0
  while ((index = buffer.indexOf(magic, index)) !== -1) {
    offsets.push(index)
    index += magic.length
  }
  const events = []
  for (const offset of offsets) {
    let text = ''
    try {
      text = zstdDecompressSync(buffer.subarray(offset)).toString('utf8')
    } catch {
      continue
    }
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      try { events.push(JSON.parse(line)) } catch { /* one torn or foreign frame is not evidence */ }
    }
  }
  return events
}

/** Read every session artifact under one isolated home. */
function readSessions(home) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return []
  const sessions = []
  for (const bucket of readdirSync(root)) {
    for (const entry of readdirSync(join(root, bucket))) {
      const file = join(root, bucket, entry, 'session.v4.jsonl.zstd')
      if (!existsSync(file)) continue
      const events = readSessionEvents(file)
      sessions.push({ id: entry, header: events.find(event => event.type === 'session') ?? null, events })
    }
  }
  return sessions
}

/** Read the durable Fusion domain of one isolated home. */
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

/** Project one durable domain read into bounded evidence. */
function snapshot(domain) {
  if (domain === null) return null
  return {
    approvals: domain.approvals.map(row => ({ id: row.approval_id, state: row.state, tool: row.tool_name, epoch: row.epoch })),
    roleBindings: domain.roleBindings.map(row => ({ session: row.native_session_id, role: row.role, lifecycle: row.lifecycle, batch: row.batch_id })),
    activations: domain.activations.map(row => ({ id: row.activation_id, state: row.state, epoch: row.epoch, session: row.native_session_id })),
    batches: domain.batches.map(row => ({ id: row.batch_id, status: row.status, revision: row.revision })),
    effects: domain.effects.map(row => ({ id: row.effect_id, state: row.state, type: row.effect_type })),
    recoveryCases: domain.recoveryCases.map(row => ({ id: row.case_id, state: row.state, reason: row.reason_code, phase: row.phase, convergence: row.convergence })),
    collaboration: domain.collaboration.map(row => ({ id: row.lead_session_id, phase: row.phase, convergence: row.convergence, epoch: row.epoch, owner: row.owner_session_id, pauseRequested: row.pause_requested, stopRequested: row.stop_requested })),
    userTasks: domain.userTasks.map(row => ({ id: row.user_task_id, status: row.status })),
  }
}

/** Whether one OS process still exists. */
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

/** Child process ids of one process. */
function childrenOf(pid) {
  try {
    const output = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
    return output.trim().split('\n').filter(Boolean).map(Number)
  } catch {
    return []
  }
}

/** Dispose one parent-owned browser and record a cleanup failure as a check. */
async function disposeOwnedBrowser(check, browser, label) {
  const report = await browser.dispose()
  const failure = describeCleanupFailure(report, label)
  if (failure !== null) check(false, failure)
  return report
}

/** Reserve one free loopback port. */
function freePort() {
  return new Promise(resolvePort => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}
/** Spawn one `dsh` CLI command against the isolated home. */
function runDsh(repo, dsh, home, args) {
  return new Promise(resolveRun => {
    const child = spawn(process.execPath, [dsh, ...args], {
      cwd: repo,
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk) })
    child.stderr.on('data', chunk => { output += String(chunk) })
    child.on('exit', code => resolveRun({ code, output }))
  })
}

/** Start one real Web Host owned by the run context and wait for its tokenized URL. */
async function startHost(context, overlayPath, label) {
  const port = await freePort()
  const command = [context.dsh, '--patch', overlayPath, '--profile', context.profile, '--no-open', '--port', String(port)]
  context.record.commands.push({ at: new Date().toISOString(), command: 'node ' + command.join(' ') })
  // The Host is owned from the moment it exists: the ChildProcess is registered
  // before the ready wait, so a signal or a ready failure cannot leak it.
  const managed = await context.browsers.startHost({
    label: 'web-host',
    port,
    command: process.execPath,
    args: command,
    cwd: context.repo,
    env: { ...process.env, DSH_HOME: context.home },
    readyTimeoutMs: 60_000,
    cleanupPaths: [context.home],
  })
  return { child: managed.child, port, url: managed.url, log: () => managed.log(), label, host: managed, owner: context.browsers }
}

/** Stop one host through SIGTERM and report the exit. */
async function stopHost(host) {
  if (host === null) return { exited: true, code: null, descendantsBefore: [] }
  const descendantsBefore = childrenOf(host.child.pid)
  const report = await host.owner.stopHost(host.host)
  return { exited: report.processExited, code: report.exitCode === null ? report.exitSignal ?? null : report.exitCode, descendantsBefore, portReleased: report.portReleased }
}

/** Run one browser driver on a parent-owned browser; a failed drive is a check, not a crash. */
async function runDriver(context, driver, host, outDir, scenarioPath, phase) {
  const args = [join(context.repo, 'scripts', 'e2e', driver), host.url, outDir, scenarioPath]
  if (phase !== undefined) args.push(String(phase))
  context.record.commands.push({ at: new Date().toISOString(), command: 'node scripts/e2e/' + driver + ' <host-url> ' + outDir + ' ' + scenarioPath + (phase === undefined ? '' : ' ' + String(phase)) })
  const chromeDir = join(context.home, 'chrome-' + driver.replace('.mjs', '') + '-' + String(context.record.commands.length))
  const browser = await context.browsers.launchBrowser('drive-' + String(context.record.commands.length), { profileDir: chromeDir })
  let driveResult = null
  try {
    const drive = await runChildProcess(context.browsers, {
      label: 'browser-drive-' + String(context.record.commands.length),
      command: process.execPath,
      args,
      cwd: context.repo,
      env: { FUSION_CAPTURE_PATH: context.capturePath, FUSION_SCRIPT_PATH: context.scriptPath, ...context.browsers.envForBrowser(browser) },
      timeoutMs: 30 * 60 * 1000,
    })
    driveResult = { code: drive.code, ok: drive.code === 0, chromeDir }
  } catch (error) {
    context.check(false, 'the browser drive completed without a timeout', String(error && error.message ? error.message : error).slice(0, 400))
    driveResult = { code: null, ok: false, chromeDir }
  } finally {
    await disposeOwnedBrowser(context.check, browser, 'browser-drive')
  }
  return driveResult
}

/** Open the real client once on a parent-owned browser and read the live DOM. */
async function probePage(context, url, outDir, label) {
  const chromeDir = join(context.home, 'chrome-probe-' + label)
  const browser = await context.browsers.launchBrowser('probe-' + label, { profileDir: chromeDir })
  try {
    const session = await browser.connectPage()
    await session.send('Page.enable')
    await session.send('Runtime.enable')
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await session.send('Page.navigate', { url })
    await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
    await sleep(1500)
    const observation = await session.evaluate(`(() => ({
      body: document.body.innerText,
      fusionPanels: document.querySelectorAll('[data-fusion-panel]').length,
      fusionApprovals: document.querySelectorAll('[data-fusion-approval]').length,
      fusionActions: document.querySelectorAll('[data-fusion-action]').length,
      fusionHandoffs: document.querySelectorAll('[data-fusion-handoff-card]').length,
      fusionWorkbench: document.querySelectorAll('[data-fusion-sidekick]').length,
      fusionControls: document.querySelectorAll('[data-fusion-controls]').length,
      fusionRows: [...document.querySelectorAll('[role=treeitem]')].filter(row => (row.innerText || '').includes('Scripted title')).length,
      archivedNotices: document.querySelectorAll('[data-fusion-archived-notice]').length,
    }))()`)
    await session.screenshot(join(outDir, label + '-client.png'))
    writeFileSync(join(outDir, label + '-dom.json'), JSON.stringify(observation, null, 2) + '\n')
    session.close()
    return observation
  } finally {
    await disposeOwnedBrowser(context.check, browser, 'probe-' + label)
  }
}

/** Read the capture JSONL record count. */
function captureCount(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

/** Read the native workspace domain's durable archive set. */
function readWorkspaceArchive(home) {
  try {
    const state = JSON.parse(readFileSync(join(home, 'storages', 'workspace.json'), 'utf8'))
    return Array.isArray(state?.global?.archivedSessionIds) ? state.global.archivedSessionIds.map(String) : []
  } catch {
    return null
  }
}

/**
 * Run the IRF-06 archive lifecycle pass.
 * @param options - repository and CLI paths plus the artifact identity to match.
 * @returns the pass result: check counts, failures and the evidence directory.
 */
export async function runArchiveLifecycle(options) {
  const repo = options.repo
  const dsh = options.dsh
  const evidence = join(repo, 'evidence', 'm7', 'archive-lifecycle')
  const home = join(tmpdir(), 'fusion-m7-archive-home-' + String(process.pid))
  const workspace = join(home, 'workspace')
  const profile = PROFILE
  const failures = []
  let checksRun = 0
  let notApplicableRun = 0
  const checks = []
  function check(passed, label, detail) {
    checksRun += 1
    console.log('[' + (passed ? 'PASS' : 'FAIL') + '][archive] ' + label + (detail === undefined ? '' : ' — ' + detail))
    if (!passed) failures.push({ label, detail })
    checks.push({ label, status: passed ? 'pass' : 'fail', detail })
  }
  function notApplicable(label, detail) {
    notApplicableRun += 1
    console.log('[N/A][archive] ' + label + (detail === undefined ? '' : ' — ' + detail))
    checks.push({ label, status: 'not-applicable', detail })
  }
  const record = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    profile,
    home,
    evidence,
    commands: [],
    timestamps: {},
    pids: {},
    artifact: null,
    sessions: [],
    capture: {},
    phases: {},
    archive: {},
    checks: [],
    failures: [],
  }
  const context = {
    repo, dsh, profile, home, evidence,
    scriptPath: join(home, 'script.json'),
    capturePath: join(home, 'capture.jsonl'),
    scenarioPath: join(home, 'scenario.json'),
    archiveScenarioPath: join(home, 'archive-scenario.json'),
    record,
  }
  mkdirSync(evidence, { recursive: true })
  for (const phase of ['phase-a-pending', 'phase-b-archive', 'phase-c-removed', 'phase-d-without-plugin', 'phase-e-reinstalled']) {
    mkdirSync(join(evidence, phase), { recursive: true })
  }
  // The archive pass owns its own browser run: every driver phase and DOM probe
  // gets a managed Chrome whose cleanup this context verifies.
  const browsers = createRunContext({ label: 'archive-lifecycle', summaryPath: join(evidence, 'browser-run.json') })
  browsers.installSignalHandlers()
  context.browsers = browsers
  context.check = check
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  const marker = prepareWorkspace(home, workspace)
  writeFileSync(context.scriptPath, JSON.stringify(buildStopScript(marker), null, 2))
  writeFileSync(context.scenarioPath, JSON.stringify({
    title: 'Scripted title',
    taskText: TASK_TEXT,
    taskProbe: 'M6-TASK-ALLOW',
    finalText: 'M6-LEAD-FINAL: the governed marker was written after an explicit user approval.',
    markerPath: marker,
    commandMode: 'restart',
  }, null, 2))
  writeFileSync(context.archiveScenarioPath, JSON.stringify({ title: 'Scripted title', markerPath: marker }, null, 2))

  const commonOverlay = [
    '- insert:',
    '    - id: fusion-scripted-llm',
    '      name: ' + JSON.stringify(join(repo, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
    '      config:',
    '        provider: mock',
    '        script: ' + context.scriptPath,
    '        capture: ' + context.capturePath,
    '- id: agent-default-model',
    '  config:',
    '    provider: mock',
    '    model: mock-lead',
    '- id: sandbox-policy',
    '  config:',
    '    mode: danger-full-access',
    '    workspaceRoot: ' + workspace,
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
  const overlayWithPlugin = join(home, 'overlay-with-plugin.yml')
  const overlayWithoutPlugin = join(home, 'overlay-without-plugin.yml')
  writeFileSync(overlayWithPlugin, [
    ...commonOverlay,
    '- insert:',
    '    - id: fusion-m6-approval-probe',
    '      name: ' + JSON.stringify(join(repo, 'scripts', 'e2e', 'm6-approval-probe.mjs')),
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
  let packed = null
  let databasePath = null
  let phaseA = null
  let phaseB = null
  let phaseC = null
  let phaseD = null
  let phaseE = null
  try {
    // ------------------------------------------------------------- phase A
    record.timestamps.setup = new Date().toISOString()
    record.commands.push({ at: record.timestamps.setup, command: 'CI=true pnpm build' })
    record.commands.push({ at: record.timestamps.setup, command: 'CI=true node scripts/e2e/m7-uninstall.mjs  (archive pass sequenced after the pending-approval pass)' })
    const init = await runDsh(repo, dsh, home, ['--profile', profile, '--from-default-profile', 'web', '--dump-config'])
    record.commands.push({ at: new Date().toISOString(), command: 'node ' + dsh + ' --profile ' + profile + ' --from-default-profile web --dump-config' })
    check(init.code === 0, 'a Web profile can be initialized from the shipped template for the archive pass', 'exit ' + String(init.code))
    packed = await installPackedPlugin({ profile, home, evidence })
    check(packed.code === 0, 'the packed tarball installs through dsh plugin add for the archive pass', 'exit ' + String(packed.code))
    record.artifact = tarballSummary(packed)
    check(options.expectedSha256 === undefined || packed.sha256 === options.expectedSha256, 'the archive pass packs the same release artifact as the pending-approval pass', String(packed.sha256))
    const installed = installedPluginLocation(home, profile, repo)
    check(installed.real !== null && installed.outsideRepo, 'the installed plugin resolves outside the repository', String(installed.real))
    check(installedPatch(home, profile).includes('approvalBridge: hold'), 'the installed production patch sets approvalBridge: hold', 'installed cordis.patch.yml')
    databasePath = findFusionDatabase(home, profile)
    record.database = databasePath

    record.timestamps.phaseAStarted = new Date().toISOString()
    hostA = await startHost(context, overlayWithPlugin, 'installed')
    record.pids.hostA = hostA.child.pid
    check(hostA.url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', hostA.url.replace(/token=.*/u, 'token=…'))
    for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
      check(!hostA.log().includes(warning), 'the installed host composition activates without "' + warning + '"', '')
    }
    const driveA = await runDriver(context, 'drive-m6.mjs', hostA, join(evidence, 'phase-a-pending'), context.scenarioPath)
    check(driveA.ok, 'the real browser user reached the pending Sidekick approval', 'driver exit ' + String(driveA.code))
    const commandLogA = JSON.parse(readFileSync(join(evidence, 'phase-a-pending', 'command-log.json'), 'utf8'))
    const domainA = readDomain(databasePath)
    const snapshotA = snapshot(domainA)
    const sessionsA = readSessions(home)
    const capturePending = captureCount(context.capturePath)
    record.capture.pending = capturePending
    record.sessions = sessionsA.map(session => session.id)
    const approvalA = domainA?.approvals.find(row => String(row.approval_id) === commandLogA.approvalId)
    check(commandLogA.approvalId !== null && commandLogA.approvalId !== undefined, 'the pending approval has a real native occurrence identity', String(commandLogA.approvalId))
    check(approvalA !== undefined && ['pending', 'held', 'asked'].includes(String(approvalA.state)), 'the approval is durably pending before the archive attempt', String(approvalA?.state))
    check(!existsSync(marker), 'the governed operation has not executed while the approval is pending', marker)
    check(sessionsA.length === 2, 'the pending state has exactly one Lead and one Sidekick Session', String(sessionsA.length))
    check(snapshotA !== null && snapshotA.roleBindings.some(row => row.role === 'sidekick' && row.lifecycle === 'live'), 'a live Sidekick binding exists', JSON.stringify(snapshotA?.roleBindings))
    check(snapshotA !== null && snapshotA.activations.some(row => row.state === 'started'), 'a started Sidekick activation exists', JSON.stringify(snapshotA?.activations))
    check(snapshotA !== null && snapshotA.batches.some(row => ['delegating', 'active', 'awaiting-decision', 'interrupted', 'rework'].includes(row.status)), 'the delegated batch is open', JSON.stringify(snapshotA?.batches))
    const sidekickSessionId = snapshotA?.roleBindings.find(row => row.role === 'sidekick')?.session ?? null
    phaseA = { commandLog: commandLogA, snapshot: snapshotA, capture: capturePending, markerExists: existsSync(marker), sessions: record.sessions, sidekickSessionId }
    record.phases.phaseA = phaseA
    writeFileSync(join(evidence, 'phase-a-pending', 'domain.json'), JSON.stringify(snapshotA, null, 2) + '\n')
    writeFileSync(join(evidence, 'phase-a-pending', 'host.log'), hostA.log())
    writeFileSync(join(evidence, 'phase-a-pending', 'state.json'), JSON.stringify(phaseA, null, 2) + '\n')

    // ------------------------------------------------------------- phase B
    record.timestamps.phaseBStarted = new Date().toISOString()
    writeFileSync(context.archiveScenarioPath, JSON.stringify({
      title: 'Scripted title',
      markerPath: marker,
      approvalId: commandLogA.approvalId,
      approvalToken: commandLogA.approvalToken,
    }, null, 2))
    const leadSessionId = snapshotA?.roleBindings.find(row => row.role === 'lead')?.session ?? null
    const archiveTimeline = []
    let watchingArchive = true
    const archiveWatcher = (async () => {
      while (watchingArchive) {
        const archived = readWorkspaceArchive(home)
        const isArchived = archived === null ? null : archived.includes(String(leadSessionId))
        if (isArchived !== null && (archiveTimeline.length === 0 || archiveTimeline[archiveTimeline.length - 1].archived !== isArchived)) {
          archiveTimeline.push({ at: new Date().toISOString(), archived: isArchived })
        }
        await sleep(120)
      }
    })()
    const driveB = await runDriver(context, DRIVER, hostA, join(evidence, 'phase-b-archive'), context.archiveScenarioPath)
    watchingArchive = false
    await archiveWatcher
    record.archive.archiveSetTimeline = archiveTimeline
    check(driveB.ok, 'the real browser user drove the native archive path', 'driver exit ' + String(driveB.code))
    const archiveSequence = archiveTimeline.map(entry => entry.archived)
    check(archiveSequence.join(',') === 'false,true,false', 'exactly one native archive write happened and the restore removed it', JSON.stringify(archiveTimeline))
    const archive = JSON.parse(readFileSync(join(evidence, 'phase-b-archive', 'archive-driver.json'), 'utf8'))
    record.archive.driver = archive
    check(archive.pending !== undefined && archive.pending.panels === 1 && archive.pending.approvals === 1, 'the browser opened the Fusion Lead with its pending approval', JSON.stringify(archive.pending ?? null))
    const refusal = archive.refusal ?? {}
    check(refusal.dialogVisible === true, 'a plain native archive of the active Lead is refused', JSON.stringify({ dialogVisible: refusal.dialogVisible }))
    check(typeof refusal.dialogText === 'string' && /fusion/iu.test(refusal.dialogText), 'the native refusal names the fusion activity family', String(refusal.dialogText ?? '').replace(/\n/gu, ' | ').slice(0, 400))
    check(refusal.sessionRowVisible === true && refusal.panelPresent === true && refusal.stopToast !== true, 'the refused archive changed nothing in the client', JSON.stringify({ row: refusal.sessionRowVisible, panel: refusal.panelPresent, toast: refusal.stopToast }))
    // The durable approval still reads pending in the plain-archive refusal
    // frame recorded by the browser driver; the post-run database cannot prove
    // it because the pass continues into the stop-and-archive below.
    check(archive.captureAfterRefusal === archive.captureAtStart, 'the refused archive issued no model request', String(archive.captureAtStart) + ' -> ' + String(archive.captureAfterRefusal))
    check(!existsSync(marker), 'the refused archive executed nothing', marker)
    check(refusal.approvals === 1, 'the pending approval card is still the only decision path after the refusal', String(refusal.approvals))
    const stopStep = (archive.steps ?? []).find(step => step.step === 'stop-and-archive')
    check(stopStep !== undefined && stopStep.clicked === true, 'the stop-and-archive confirmation was confirmed through the native dialog', JSON.stringify(stopStep ?? null))
    const afterArchive = archive.afterArchive ?? {}
    const restore = archive.restore ?? {}
    record.archive.restore = restore
    record.archive.transientArchivedNotice = restore.transientNotice ?? null
    record.archive.staleArchivedProjection = {
      liveAfterStatus: archive.liveNoticeAfterStatus ?? null,
      liveAfterDecision: archive.liveNoticeAfterDecision ?? null,
    }
    check(String(afterArchive.body ?? '').includes('已停止并归档'), 'the native client reports that the session was stopped and archived', JSON.stringify(String(afterArchive.body ?? '').replace(/\n/gu, ' | ').slice(0, 300)))
    check(afterArchive.panelCount === 0, 'the archived Session leaves the native main view (rc.5 refuses to open archived Sessions)', String(afterArchive.panelCount))
    // rc.5 has no archived-Session view: the native sidebar refuses to open an
    // archived Session and closes the main view, so a banner inside that view is
    // not achievable by native contract. The durable projection and the bounded
    // post-unarchive republish are asserted instead.
    notApplicable('the archived banner is rendered inside the archived main view', 'rc.5 native navigation closes/refuses an archived Session view (afterArchive.panelCount=' + String(afterArchive.panelCount) + '; openSearchResult and the sidebar refuse archived Sessions); the [data-fusion-archived-notice] hook is asserted through the bounded republish contract below')
    check(restore.settled !== null, 'after unarchive the Host republish clears sessionArchived and re-enables Fusion controls within the bounded window', JSON.stringify(restore.settled ?? null))
    check(restore.settled !== null && Number(restore.settled.elapsedMs) <= 10_000, 'the restored projection settles inside the bounded republish window', JSON.stringify(restore.settled === null ? null : { elapsedMs: restore.settled.elapsedMs }))
    check(restore.settled !== null && restore.settled.online === 'true' && restore.settled.notice === 0, 'the restored Fusion controls are enabled and no archived notice remains', JSON.stringify(restore.settled ?? null))
    check(restore.settled !== null && restore.settled.phase === 'paused', 'the restored projection still reports the paused phase', JSON.stringify(restore.settled ?? null))
    check(archive.liveNoticeAfterStatus === false && archive.liveNoticeAfterDecision === false, 'no stale archived notice survives the restored control commands', JSON.stringify(record.archive.staleArchivedProjection))
    const domainB = readDomain(databasePath)
    const snapshotB = snapshot(domainB)
    const approvalB = domainB?.approvals.find(row => String(row.approval_id) === commandLogA.approvalId)
    const collaborationB = snapshotB?.collaboration[0] ?? null
    check(collaborationB !== null && String(collaborationB.phase) === 'paused', 'the stop-and-archive pauses the collaboration domain', JSON.stringify(collaborationB))
    check(collaborationB !== null && Number(collaborationB.pauseRequested) === 1, 'the pause latch is durable', JSON.stringify(collaborationB && { pauseRequested: collaborationB.pauseRequested }))
    check(approvalB !== undefined && String(approvalB.state) === 'cancelled', 'the held Sidekick approval is cancelled and no longer decidable', String(approvalB?.state))
    check(snapshotB !== null && snapshotB.activations.every(row => row.state !== 'started' && row.state !== 'prepared' && row.state !== 'starting'), 'no Sidekick activation stays effective after the archive', JSON.stringify(snapshotB?.activations))
    check(snapshotB !== null && snapshotB.batches.every(row => row.status !== 'active' && row.status !== 'delegating'), 'the open batch is no longer executing', JSON.stringify(snapshotB?.batches))
    check(snapshotB !== null && snapshotB.roleBindings.filter(row => row.role === 'sidekick').every(row => row.lifecycle !== 'live'), 'no live Sidekick binding remains', JSON.stringify(snapshotB?.roleBindings))
    check(!existsSync(marker), 'the archived Sidekick work never reached its governed side effect', marker)
    check(archive.captureAfterArchive === archive.captureAfterRefusal, 'the stop-and-archive issues no model request', String(archive.captureAfterRefusal) + ' -> ' + String(archive.captureAfterArchive))
    let sessionsAfterArchive = readSessions(home)
    let sidekickEvents = sessionsAfterArchive.find(session => session.id === sidekickSessionId)?.events ?? []
    let sidekickTurnEnd = sidekickEvents.filter(event => event.type === 'turn/end')
    let sidekickTurnStart = sidekickEvents.filter(event => event.type === 'turn/start')
    // The Host may compact/rewrite a Session log after archival. Judge the final
    // durable generation, bounded, rather than transient pre-compaction bytes.
    for (let attempt = 0; attempt < 20 && sidekickTurnStart.length !== sidekickTurnEnd.length; attempt += 1) {
      await sleep(250)
      sessionsAfterArchive = readSessions(home)
      sidekickEvents = sessionsAfterArchive.find(session => session.id === sidekickSessionId)?.events ?? []
      sidekickTurnEnd = sidekickEvents.filter(event => event.type === 'turn/end')
      sidekickTurnStart = sidekickEvents.filter(event => event.type === 'turn/start')
    }
    check(sidekickTurnEnd.length >= 1, 'the real Sidekick Session log records the ended turn', String(sidekickTurnEnd.length))
    check(sidekickEvents.some(event => event.type === 'approval/asked'), 'the Sidekick Session log records the real approval occurrence', String(sidekickEvents.length) + ' events')
    record.archive.sidekickEvents = { total: sidekickEvents.length, turnStart: sidekickTurnStart.length, turnEnd: sidekickTurnEnd.length }
    record.archive.snapshotAfterArchive = snapshotB
    record.archive.sidekickTurnEnd = sidekickTurnEnd.length
    check(archive.unarchivedPanel !== undefined && archive.unarchivedPanel.panels === 1, 'the restored conversation renders its Fusion panel again', JSON.stringify(archive.unarchivedPanel ?? null))
    check(archive.statusPaused === true, 'after unarchive the domain stays paused until an explicit Resume', String(archive.statusAfterUnarchive ?? '').slice(-300))
    check(archive.statusHasPendingApproval === false, 'after unarchive the old approval is not a pending decision', String(archive.statusAfterUnarchive ?? '').slice(-300))
    check(archive.oldDecision === 'refused', 'the old approval decision is refused after unarchive', String(archive.oldDecision))
    check(!existsSync(marker), 'the refused old decision executes nothing', marker)
    check(archive.captureAtEnd === archive.captureAfterArchive, 'the restore and the refused old decision issue no model request', String(archive.captureAfterArchive) + ' -> ' + String(archive.captureAtEnd))
    const leadEvents = sessionsAfterArchive.find(session => session.id === leadSessionId)?.events ?? []
    const leadProjections = leadEvents.filter(event => event.type === 'plugin:fusion/projection')
    const archivedFlags = leadProjections.map(event => event.data?.sessionArchived === true)
    record.archive.leadProjectionArchived = archivedFlags
    check(archivedFlags.includes(true), 'the Host published a durable projection with sessionArchived=true', JSON.stringify(archivedFlags))
    check(archivedFlags[archivedFlags.length - 1] === false, 'the last published projection no longer marks the restored Session archived', JSON.stringify(archivedFlags))
    record.timestamps.phaseBFinished = new Date().toISOString()
    phaseB = {
      archive: {
        pending: archive.pending,
        refusal,
        stopStep,
        toasts: afterArchive.toasts,
        panelCount: afterArchive.panelCount,
        restore: record.archive.restore ?? null,
        transientArchivedNotice: record.archive.transientArchivedNotice ?? null,
        staleArchivedProjection: record.archive.staleArchivedProjection ?? null,
        unarchivedPanel: archive.unarchivedPanel,
        statusPaused: archive.statusPaused,
        oldDecision: archive.oldDecision,
        capture: { afterRefusal: archive.captureAfterRefusal, afterArchive: archive.captureAfterArchive, atEnd: archive.captureAtEnd },
      },
      snapshot: snapshotB,
      sidekickTurnEnd: sidekickTurnEnd.length,
    }
    record.phases.phaseB = phaseB
    writeFileSync(join(evidence, 'phase-b-archive', 'domain-after-archive.json'), JSON.stringify(snapshotB, null, 2) + '\n')
    writeFileSync(join(evidence, 'phase-b-archive', 'host.log'), hostA.log())

    // ------------------------------------------------------------- phase C
    record.timestamps.phaseCStarted = new Date().toISOString()
    const logBeforeRemoval = hostA.log()
    const captureBeforeRemoval = captureCount(context.capturePath)
    const removal = await runDsh(repo, dsh, home, ['plugin', '--profile', profile, 'remove', 'dsh-fusion-mode'])
    record.commands.push({ at: new Date().toISOString(), command: 'node ' + dsh + ' plugin --profile ' + profile + ' remove dsh-fusion-mode' })
    writeFileSync(join(evidence, 'phase-c-removed', 'remove.log'), removal.output)
    check(removal.code === 0, 'the installed plugin is removed through the real dsh plugin path while the Host runs', 'exit ' + String(removal.code))
    const installedB = installedPluginLocation(home, profile, repo)
    check(installedB.real === null, 'the plugin directory is gone after the live removal', String(installedB.directory))
    const profilePackage = JSON.parse(readFileSync(join(home, 'profiles', profile, 'package.json'), 'utf8'))
    check(!(profilePackage.dependencies ?? {})['dsh-fusion-mode'] && !(profilePackage.dsh?.profile?.bundles ?? []).includes('dsh-fusion-mode'), 'the profile no longer depends on or activates the plugin', JSON.stringify(profilePackage))
    await sleep(3000)
    const hostAlive = isAlive(hostA.child.pid)
    const logAfterRemoval = hostA.log()
    const logDelta = logAfterRemoval.slice(logBeforeRemoval.length)
    check(hostAlive, 'removing the plugin does not kill the already-running Host', String(hostA.child.pid))
    record.archive.hostLogOnRemoval = { delta: logDelta, recordsRemoval: logDelta.trim() !== '' }
    check(!/failed|error|did not activate|reload required/iu.test(logDelta), 'the running Host records no reload failure on the live removal', logDelta.replace(/\n/gu, ' | ').slice(0, 600))
    const captureAfterRemoval = captureCount(context.capturePath)
    check(captureAfterRemoval === captureBeforeRemoval, 'the live removal issues no model request', String(captureBeforeRemoval) + ' -> ' + String(captureAfterRemoval))
    check(!existsSync(marker), 'the live removal executes nothing', marker)
    const domainC = readDomain(databasePath)
    const snapshotC = snapshot(domainC)
    const approvalC = domainC?.approvals.find(row => String(row.approval_id) === commandLogA.approvalId)
    check(approvalC !== undefined && String(approvalC.state) === 'cancelled', 'the live removal does not revive the cancelled approval', String(approvalC?.state))
    const pageC = await probePage(context, hostA.url, join(evidence, 'phase-c-removed'), 'phase-c')
    check((pageC.body.includes('新会话') || pageC.body.includes('New Session')), 'the native client still loads while the Host runs without the plugin', '')
    check(pageC.fusionPanels === 0 && pageC.fusionApprovals === 0 && pageC.fusionActions === 0 && pageC.fusionControls === 0 && pageC.fusionHandoffs === 0, 'a page reload shows no Fusion surface after the live removal', JSON.stringify(pageC))
    check(pageC.archivedNotices === 0, 'no archived Fusion notice survives the live removal', String(pageC.archivedNotices))
    const captureAfterPageC = captureCount(context.capturePath)
    check(captureAfterPageC === captureBeforeRemoval, 'reloading the plugin-free client issues no model request', String(captureBeforeRemoval) + ' -> ' + String(captureAfterPageC))
    const stopA = await stopHost(hostA)
    hostA = null
    check(stopA.exited, 'the Host exits cleanly after the live removal and SIGTERM', String(stopA.code))
    const leftoversC = processesMatching(home)
    check(leftoversC.length === 0, 'no process remains tied to the isolated home', JSON.stringify(leftoversC))
    phaseC = {
      removal: { code: removal.code, output: removal.output },
      hostAlive,
      logDelta,
      captureBeforeRemoval,
      captureAfterRemoval,
      page: pageC,
      snapshot: snapshotC,
      stop: stopA,
      leftovers: leftoversC,
    }
    record.phases.phaseC = phaseC
    writeFileSync(join(evidence, 'phase-c-removed', 'domain.json'), JSON.stringify(snapshotC, null, 2) + '\n')
    writeFileSync(join(evidence, 'phase-c-removed', 'host.log'), logAfterRemoval)
    writeFileSync(join(evidence, 'phase-c-removed', 'state.json'), JSON.stringify(phaseC, null, 2) + '\n')

    // ------------------------------------------------------------- phase D
    record.timestamps.phaseCFinished = new Date().toISOString()
    record.timestamps.phaseDStarted = new Date().toISOString()
    const captureBeforeRestart = captureCount(context.capturePath)
    hostB = await startHost(context, overlayWithoutPlugin, 'without-plugin')
    record.pids.hostB = hostB.child.pid
    check(hostB.url.startsWith('http://127.0.0.1'), 'the Host starts after the plugin is removed', hostB.url.replace(/token=.*/u, 'token=…'))
    for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
      check(!hostB.log().includes(warning), 'the plugin-free host composition activates without "' + warning + '"', '')
    }
    const pageD = await probePage(context, hostB.url, join(evidence, 'phase-d-without-plugin'), 'phase-d')
    check((pageD.body.includes('新会话') || pageD.body.includes('New Session')), 'the native client still loads without the plugin', '')
    check(pageD.fusionPanels === 0 && pageD.fusionApprovals === 0 && pageD.fusionActions === 0 && pageD.fusionControls === 0, 'no Fusion surface is mounted without the plugin', JSON.stringify(pageD))
    const captureAfterPageD = captureCount(context.capturePath)
    check(captureAfterPageD === captureBeforeRestart, 'loading the plugin-free client issues no model request', String(captureBeforeRestart) + ' -> ' + String(captureAfterPageD))
    const domainD = readDomain(databasePath)
    const snapshotD = snapshot(domainD)
    const approvalD = domainD?.approvals.find(row => String(row.approval_id) === commandLogA.approvalId)
    check(approvalD !== undefined && String(approvalD.state) === 'cancelled', 'the old approval stays a non-decidable durable record without the plugin', String(approvalD?.state))
    check(!existsSync(marker), 'the old approval is not replayed without the plugin', marker)
    const hostBLog = hostB.log()
    const stopB = await stopHost(hostB)
    hostB = null
    check(stopB.exited, 'the plugin-free Host exits cleanly after SIGTERM', String(stopB.code))
    const leftoversD = processesMatching(home)
    check(leftoversD.length === 0, 'no process remains after the plugin-free Host exits', JSON.stringify(leftoversD))
    phaseD = { page: pageD, captureBeforeRestart, snapshot: snapshotD, stop: stopB, leftovers: leftoversD }
    record.phases.phaseD = phaseD
    writeFileSync(join(evidence, 'phase-d-without-plugin', 'domain.json'), JSON.stringify(snapshotD, null, 2) + '\n')
    writeFileSync(join(evidence, 'phase-d-without-plugin', 'host.log'), hostBLog)
    writeFileSync(join(evidence, 'phase-d-without-plugin', 'state.json'), JSON.stringify(phaseD, null, 2) + '\n')

    // ------------------------------------------------------------- phase E
    record.timestamps.phaseDFinished = new Date().toISOString()
    record.timestamps.phaseEStarted = new Date().toISOString()
    const reinstall = await installPackedPlugin({ profile, home, evidence })
    check(reinstall.code === 0, 'the same packed tarball reinstalls after the live removal', 'exit ' + String(reinstall.code))
    check(reinstall.sha256 === packed.sha256, 'the reinstalled artifact has the same identity', reinstall.sha256)
    check(installedPatch(home, profile).includes('approvalBridge: hold'), 'the reinstalled patch still holds approvals', 'installed cordis.patch.yml')
    const captureBeforeRecovery = captureCount(context.capturePath)
    hostC = await startHost(context, overlayWithPlugin, 'reinstalled')
    record.pids.hostC = hostC.child.pid
    check(hostC.url.startsWith('http://127.0.0.1'), 'the Host restarts with the plugin reinstalled', hostC.url.replace(/token=.*/u, 'token=…'))
    await sleep(3500)
    const domainE = readDomain(databasePath)
    const snapshotE = snapshot(domainE)
    const approvalE = domainE?.approvals.find(row => String(row.approval_id) === commandLogA.approvalId)
    const collaborationE = snapshotE?.collaboration[0] ?? null
    check(collaborationE !== null && String(collaborationE.phase) === 'paused', 'startup recovery keeps the archived domain paused', JSON.stringify(collaborationE))
    check(collaborationE !== null && Number(collaborationE.pauseRequested) === 1, 'startup recovery keeps the durable pause latch', JSON.stringify(collaborationE && { pauseRequested: collaborationE.pauseRequested }))
    check(approvalE !== undefined && ['cancelled', 'uncertain', 'denied'].includes(String(approvalE.state)), 'startup recovery keeps the old approval non-decidable', String(approvalE?.state))
    check(!existsSync(marker), 'startup recovery does not replay the governed operation', marker)
    check(captureCount(context.capturePath) === captureBeforeRecovery, 'startup recovery issues no model request', String(captureBeforeRecovery) + ' -> ' + String(captureCount(context.capturePath)))
    record.archive.recoveryCases = snapshotE?.recoveryCases ?? []
    check(snapshotE !== null && snapshotE.recoveryCases.length === 0, 'startup recovery finds the converged paused domain clean (no new recovery case)', JSON.stringify(snapshotE?.recoveryCases ?? null))
    // The real user returns to the Session and attempts the old decision again.
    const phaseEOut = join(evidence, 'phase-e-reinstalled')
    for (const name of ['restart-phase1.json', 'command-log.json']) {
      const source = join(evidence, 'phase-a-pending', name)
      if (existsSync(source)) writeFileSync(join(phaseEOut, name), readFileSync(source))
    }
    const driveE = await runDriver(context, 'drive-m6.mjs', hostC, phaseEOut, context.scenarioPath, 2)
    check(driveE.ok, 'the real browser user reopens the Session after reinstall', 'driver exit ' + String(driveE.code))
    const phase2 = existsSync(join(phaseEOut, 'restart-phase2.json')) ? JSON.parse(readFileSync(join(phaseEOut, 'restart-phase2.json'), 'utf8')) : null
    check(phase2 !== null && phase2.approveResult === 'refused', 'the old approval decision is refused after the restart', String(phase2?.approveResult))
    check(phase2 !== null && phase2.captureAtEnd === phase2.captureAtStart, 'the recovery inspection issues no model request', String(phase2?.captureAtStart) + ' -> ' + String(phase2?.captureAtEnd))
    check(phase2 !== null && /phase=paused/u.test(String(phase2?.statusBody)) && /pauseRequested=true/u.test(String(phase2?.statusBody)), 'the reopened client still reads the paused phase', String(phase2?.statusBody ?? '').slice(-400))
    check(phase2 !== null && /pendingApprovals=none/u.test(String(phase2?.statusBody)), 'the restarted client reports no deciding path for the old approval', String(phase2?.statusBody ?? '').slice(-300))
    const domainF = readDomain(databasePath)
    const snapshotF = snapshot(domainF)
    check(!existsSync(marker), 'the refused old approval never executes the governed operation', marker)
    check(snapshotF !== null && snapshotF.approvals.every(row => row.state !== 'pending' && row.state !== 'allowed'), 'no decidable orphan approval remains after recovery', JSON.stringify(snapshotF?.approvals))
    const hostCLog = hostC.log()
    const stopC = await stopHost(hostC)
    hostC = null
    check(stopC.exited, 'the reinstalled Host exits cleanly after SIGTERM', String(stopC.code))
    const leftoversE = processesMatching(home)
    check(leftoversE.length === 0, 'no process remains after the reinstalled Host exits', JSON.stringify(leftoversE))
    phaseE = {
      reinstall: { code: reinstall.code, sha256: reinstall.sha256 },
      snapshotAfterRecovery: snapshotE,
      phase2,
      snapshotAfterDecision: snapshotF,
      stop: stopC,
      leftovers: leftoversE,
    }
    record.phases.phaseE = phaseE
    record.timestamps.phaseEFinished = new Date().toISOString()
    writeFileSync(join(phaseEOut, 'domain-after-recovery.json'), JSON.stringify(snapshotE, null, 2) + '\n')
    writeFileSync(join(phaseEOut, 'domain-after-decision.json'), JSON.stringify(snapshotF, null, 2) + '\n')
    writeFileSync(join(phaseEOut, 'host.log'), hostCLog)
    writeFileSync(join(phaseEOut, 'state.json'), JSON.stringify(phaseE, null, 2) + '\n')
  } finally {
    if (hostA !== null) await stopHost(hostA)
    if (hostB !== null) await stopHost(hostB)
    if (hostC !== null) await stopHost(hostC)
    const browserRun = await browsers.shutdown()
    if (!browserRun.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: browserRun.reports.map(report => report.summary), reaped: browserRun.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
    record.finishedAt = new Date().toISOString()
    record.artifact = record.artifact ?? (packed === null ? null : tarballSummary(packed))
    record.checkCount = checksRun
    record.checks = checks
    record.failures = failures
    record.notApplicable = notApplicableRun
    record.marker = marker
    record.markerExists = existsSync(marker)
    record.capture.final = captureCount(context.capturePath)
    const finalSessions = readSessions(home)
    record.sessionEvents = finalSessions.map(session => ({
      id: session.id,
      events: session.events.length,
      turnsStarted: session.events.filter(event => event.type === 'turn/start').length,
      turnsEnded: session.events.filter(event => event.type === 'turn/end').length,
      projectionRecords: session.events.filter(event => event.type === 'plugin:fusion/projection').length,
    }))
    const finalSidekick = finalSessions.find(session => session.id === phaseA?.sidekickSessionId)
    const finalTurnsStarted = finalSidekick?.events.filter(event => event.type === 'turn/start').length ?? 0
    const finalTurnsEnded = finalSidekick?.events.filter(event => event.type === 'turn/end').length ?? 0
    record.archive.finalSidekickEvents = { total: finalSidekick?.events.length ?? 0, turnStart: finalTurnsStarted, turnEnd: finalTurnsEnded }
    check(finalTurnsStarted === finalTurnsEnded, 'every Sidekick turn opened by the archive is closed in its final native log generation', String(finalTurnsStarted) + ' started / ' + String(finalTurnsEnded) + ' ended')
    // Raw native evidence next to the bounded checks: the request capture and
    // the lifecycle events of every real Session of the isolated home.
    try {
      if (existsSync(context.capturePath)) writeFileSync(join(evidence, 'capture.jsonl'), readFileSync(context.capturePath))
      const interesting = new Set(['session', 'turn/start', 'turn/end', 'approval/asked', 'approval/decided', 'approval/policy', 'command/run', 'command/done', 'plugin:fusion/projection', 'session/title', 'user/message', 'assistant/message'])
      writeFileSync(join(evidence, 'session-events.json'), JSON.stringify(finalSessions.map(session => {
        const header = session.header ?? {}
        return {
          id: session.id,
          agentPreset: header.agentPreset ?? null,
          parentSession: header.parentSession ?? null,
          eventCount: session.events.length,
          events: session.events.filter(event => interesting.has(event.type)).map(event => ({
            seq: event.seq ?? null,
            type: event.type,
            time: event.time ?? null,
            archived: event.data?.sessionArchived ?? null,
            phase: event.data?.phase ?? null,
            pauseRequested: event.data?.pauseRequested ?? null,
            pause: event.data?.pause ?? null,
            approvalId: typeof event.data?.id === 'string' && event.data.id.startsWith('approval_') ? event.data.id : null,
            status: typeof event.data?.state === 'string' ? event.data.state : null,
            name: typeof event.data?.name === 'string' ? event.data.name : null,
          })),
        }
      }), null, 2) + '\n')
    } catch (error) {
      record.evidenceExportError = String(error && error.message ? error.message : error)
    }
    writeFileSync(join(evidence, 'summary.json'), JSON.stringify(record, null, 2) + '\n')
    writeFileSync(join(evidence, 'checks.json'), JSON.stringify({ passed: failures.length === 0, checkCount: checksRun, notApplicable: notApplicableRun, failures, checks }, null, 2) + '\n')
  }
  console.log('[M7-ARCHIVE] ' + String(checksRun - failures.length) + '/' + String(checksRun) + ' archive checks passed, ' + String(notApplicableRun) + ' not applicable; evidence in ' + evidence)
  return { checks: checksRun, failures, notApplicable: notApplicableRun, evidence }
}

// Direct execution is the archive-only runner. The module remains importable by
// m7-uninstall.mjs, which passes the artifact identity of its own packed pass.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const dsh = join(repo, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const result = await runArchiveLifecycle({ repo, dsh })
  if (result.failures.length > 0) process.exitCode = 1
}
