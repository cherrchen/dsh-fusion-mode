/**
 * M7 GAP-04 Recovery Presenter E3: a real Host restart and a durable case.
 *
 * Phase 1 leaves a real Sidekick approval pending and the Host process is
 * killed. Phase 2 is a NEW Host process on the same profile and database; the
 * real browser opens the existing Lead Session, sees the durable Recovery Case
 * in the Fusion-owned presenter, has a stale observed version refused, and
 * confirms the version it actually sees.
 *
 * Evidence: `evidence/m7/recovery-web/`.
 *
 * @module scripts/e2e/m7-recovery
 */

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { buildStopScript, prepareWorkspace, TASK_TEXT } from './m6-scenario.mjs'
import { findFusionDatabase, installPackedPlugin, installedPatch, installedPluginLocation, tarballSummary } from './packed.mjs'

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
      sessions: database.prepare('SELECT * FROM sessions').all(),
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
  const host = spawn(process.execPath, [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)], {
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  host.stdout.on('data', (chunk) => { log += String(chunk) })
  host.stderr.on('data', (chunk) => { log += String(chunk) })
  const url = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => rejectUrl(new Error('the Web Host did not print a tokenized URL:\n' + log.slice(0, 3000))), 60_000)
    const poll = setInterval(() => {
      const match = /http:\/\/[^\s]+token=[^\s]+/u.exec(log)
      if (match !== null) {
        clearInterval(poll)
        clearTimeout(timer)
        resolveUrl(match[0].trim())
      }
    }, 250)
  })
  return { host, url, log: () => log }
}

function runDriver(url, phase, scenarioPath, cdpPort, chromeDir) {
  return new Promise((resolveDrive, rejectDrive) => {
    const drive = spawn(process.execPath, [join(REPO, 'scripts', 'e2e', 'drive-m7-recovery.mjs'), url, EVIDENCE, phase, scenarioPath], {
      cwd: REPO,
      stdio: 'inherit',
      env: { ...process.env, FUSION_CAPTURE_PATH: capturePath, FUSION_SCRIPT_PATH: scriptPath, FUSION_CHROME_DIR: chromeDir, FUSION_CDP_PORT: String(cdpPort) },
    })
    drive.on('exit', (code) => (code === 0 ? resolveDrive(undefined) : rejectDrive(new Error('the recovery browser drive exited ' + String(code)))))
  })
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
writeFileSync(scriptPath, JSON.stringify(buildStopScript(marker), null, 2))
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
try {
  const cdp1 = await freePort()
  first = await startHost(overlayPath)
  await runDriver(first.url, '1', scenarioPath, cdp1, join(HOME, 'chrome-1')).catch((error) => {
    check(false, 'phase 1 opened the Fusion Session and exposed the pending approval', String(error && error.message).slice(0, 400))
  })
  const phase1 = existsSync(join(EVIDENCE, 'phase1.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'phase1.json'), 'utf8')) : null
  check(phase1?.panel?.approvals === 1, 'phase 1 exposes a real pending approval before the restart', JSON.stringify(phase1?.panel))
  check(!existsSync(marker), 'the undecided governed operation wrote no marker', marker)
  const captureAfterPhase1 = existsSync(capturePath) ? readFileSync(capturePath, 'utf8').trim().split('\n').filter(Boolean).length : 0

  first.host.kill('SIGTERM')
  await sleep(3000)
  const cdp2 = await freePort()
  second = await startHost(overlayPath)
  await runDriver(second.url, '2', scenarioPath, cdp2, join(HOME, 'chrome-2')).catch((error) => {
    check(false, 'phase 2 settled the durable Recovery Case through the Fusion presenter', String(error && error.message).slice(0, 400))
  })
  const phase2 = existsSync(join(EVIDENCE, 'phase2.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'phase2.json'), 'utf8')) : null
  check(phase2 !== null, 'phase 2 recorded the Recovery presenter observations', JSON.stringify(phase2))
  check(typeof phase2?.before?.recovery === 'string' && phase2.before.recovery.startsWith('recovery-'), 'the durable Case appeared in the real UI', String(phase2?.before?.recovery))
  check(phase2?.before?.versionInput === true, 'the presenter asks the user for the observed state version', String(phase2?.before?.versionInput))
  check(phase2?.stale?.recovery === phase2?.before?.recovery, 'a stale version leaves the Case open', JSON.stringify(phase2?.stale))
  check(phase2?.stale?.message !== null && /stale|reload/u.test(String(phase2?.stale?.message)), 'the stale version was refused with an explicit reason', String(phase2?.stale?.message).slice(0, 160))
  check(phase2?.after?.recovery === null, 'the confirmed Case leaves the presenter', String(phase2?.after?.recovery))
  check(phase2?.after?.phase === 'lead-active', 'the confirmed domain returns to a legal Lead generation', String(phase2?.after?.phase))
  check(phase2?.after?.message !== null && /recovery confirmed/u.test(String(phase2?.after?.message)), 'the user sees the confirmation result', String(phase2?.after?.message).slice(0, 200))

  const domain = readDomain()
  const collaboration = domain?.collaboration?.[0]
  const recovery = domain?.recoveryCases?.[0]
  check(recovery !== undefined && String(recovery.state) === 'confirmed', 'the durable Recovery Case is confirmed', JSON.stringify(domain?.recoveryCases?.map(row => row.state)))
  check(collaboration !== undefined && String(collaboration.convergence) === 'uncertain', 'unknown native work stays honestly uncertain after the confirmation', String(collaboration?.convergence))
  check(domain?.approvals?.every(row => ['uncertain', 'cancelled'].includes(String(row.state))), 'the old approval is never replayed as decidable', JSON.stringify(domain?.approvals?.map(row => row.state)))
  check(domain?.activations?.every(row => String(row.state) === 'uncertain' || String(row.state) === 'completed'), 'no crashed activation was replayed', JSON.stringify(domain?.activations?.map(row => row.state)))
  check(!existsSync(marker), 'recovery performed no native operation', marker)
  const captureAfterPhase2 = existsSync(capturePath) ? readFileSync(capturePath, 'utf8').trim().split('\n').filter(Boolean).length : 0
  check(captureAfterPhase2 === captureAfterPhase1, 'the restarted client and the recovery decision issued no model request', String(captureAfterPhase1) + ' -> ' + String(captureAfterPhase2))
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({
    checks: checksRun,
    failures,
    phase1,
    phase2,
    packed: tarballSummary(packed),
    installed: installed.real,
    database: findFusionDatabase(HOME, PROFILE),
    domain: { recoveryCases: domain?.recoveryCases, approvals: domain?.approvals, activations: domain?.activations, collaboration: domain?.collaboration },
  }, null, 2) + '\n')
} finally {
  try { writeFileSync(logPath, (first?.log() ?? '') + '\n--- restarted ---\n' + (second?.log() ?? '')) } catch { /* best effort */ }
  first?.host.kill('SIGTERM')
  second?.host.kill('SIGTERM')
  await sleep(1000)
  if (existsSync(logPath)) cpSync(logPath, join(EVIDENCE, 'web.log'))
}

console.log(failures.length === 0
  ? '\n[E3-M7-RECOVERY] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M7-RECOVERY] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
