/**
 * M1-E3: real Web Host verification of the Fusion Mode.
 *
 * This run boots the shipped Web profile with this plugin installed, a scripted
 * LLM provider (test infrastructure, never a real model), the Fusion presets as
 * the deployment default, and drives the real Web client in headless Chrome:
 *
 * 1. the client shows the Fusion Mode and starts a session under it;
 * 2. the Lead request carries the Fusion role protocol and `run_code` as the
 *    only directly callable tool;
 * 3. a `collab_handoff` inside the PTC program starts a Sidekick Session whose
 *    header records `agentPreset: fusion-sidekick`, the Lead as parent, and the
 *    configured Sidekick route;
 * 4. the Sidekick's request carries its own role protocol and continuation
 *    material, and calls `collab_communicate` inside `run_code`;
 * 5. the settled Sidekick is delivered to the Lead as a `fusion-handoff`
 *    message, and the Lead answers;
 * 6. the durable Session logs contain the paired `tool/ptc-dispatch` records.
 *
 * Evidence (screenshots, capture JSONL, session extracts, report) is written
 * under `evidence/m1/e3-web/` (gitignored run artifacts).
 *
 * @module scripts/e2e/m1-web
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { decodeSessionFrames } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm1', 'e3-web')
  : resolve(process.env.DSH_FUSION_E2E_EVIDENCE)
const HOME = join(tmpdir(), `fusion-e3-home-${process.pid}`)
const PROFILE = 'fusion-web'
const failures = []

/** Record one check. */
function check(passed, label, detail) {
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!passed) failures.push({ label, detail })
}

/** Find one free TCP port. */
function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

/** Run one dsh CLI call to completion. */
function runDsh(args, env) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [DSH, ...args], {
      cwd: REPO,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += String(chunk) })
    child.stderr.on('data', (chunk) => { output += String(chunk) })
    child.on('exit', code => resolveRun({ code, output }))
  })
}

/** Read one JSONL capture file, tolerating absence. */
function readJsonl(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
}

/**
 * Decode a zstd session log.
 *
 * The persistence layer appends one zstd frame per flush, so the file is a
 * concatenation of frames; the CLI decoder reads all of them. Node's one-shot
 * decompressor stops after the first frame and would silently return a header
 * only.
 */
function readFrames(file) {
  try {
    return execFileSync('zstd', ['-dcq', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch {
    return decodeSessionFrames(file)
  }
}

/** Read every durable session log under a DSH home. */
function readSessions(home) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return []
  const sessions = []
  for (const bucket of readdirSync(root)) {
    const bucketPath = join(root, bucket)
    if (!existsSync(bucketPath)) continue
    for (const entry of readdirSync(bucketPath)) {
      const file = join(bucketPath, entry, 'session.v4.jsonl.zstd')
      if (!existsSync(file)) continue
      const events = readFrames(file)
        .trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      sessions.push({ id: entry, bucket, events })
    }
  }
  return sessions
}

const port = await freePort()
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const logPath = join(HOME, 'web.log')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })

// The scripted conversation: Lead delegates, the Sidekick records evidence and
// completes, then the Lead answers the delivered result.
writeFileSync(scriptPath, scriptedProviderJson([
  { tool: { name: 'run_code', args: { code: "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'Sidekick: record the evidence marker E3-OBJECTIVE-CANARY.' });\nreturn { handoff }", description: 'delegate to the Fusion Sidekick' } } },
  { tool: { name: 'run_code', args: { code: "const record = await tools.collab_communicate({ content: 'E3-SIDEKICK-CANARY' });\nreturn { ref: record.recordRef }", description: 'record the evidence marker' } } },
  { tool: { name: 'run_code', args: { code: "const done = await tools.collab_handoff({ kind: 'complete', message: 'Sidekick recorded E3-SIDEKICK-CANARY.' });\nreturn { done }", description: 'complete the delegated batch' } } },
  { text: 'Fusion mode round trip complete.' },
]))

writeFileSync(overlayPath, `# Scripted provider for the M1 real-Host verification (never a real model call).
- insert:
    - id: fusion-scripted-llm
      name: ${join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')}
      config:
        provider: mock
        script: ${scriptPath}
        capture: ${capturePath}
- id: agent-default-model
  config:
    provider: mock
    model: mock-lead
- id: agent-preset-registry
  config:
    default: fusion
# This verification runs inside the DSH host's own macOS sandbox, where a
# second seatbelt profile cannot apply; PTC therefore runs on the full-access
# path. The confinement path is re-verified outside a nested sandbox.
- id: sandbox-policy
  config:
    mode: danger-full-access
    workspaceRoot: ${join(HOME, 'workspace')}
- id: approval
  config:
    policy: never
- id: dsh-fusion-preset-service
  config:
    routing:
      sidekick:
        provider: mock
        model: mock-sidekick
`)

// 1. Isolated profile from the shipped Web template, then install the real
//    package through the real plugin installer.
const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'], { DSH_HOME: HOME })
check(init.code === 0, 'a Web profile can be initialized from the shipped template', `exit ${init.code}`)
const install = await runDsh(['plugin', '--profile', PROFILE, 'add', join(REPO, 'packages', 'bundle')], { DSH_HOME: HOME })
check(install.code === 0, 'the plugin installs through `dsh plugin add`', `exit ${install.code}`)

// 2. Create the run context BEFORE the Host spawn: the Host ChildProcess is
//    registered immediately and the installed signal handlers cover the ready
//    wait, so a Host that lives but never prints its URL, or an interrupt during
//    that window, cannot leak the process, its port or the temporary home.
const browsers = createRunContext({ label: 'm1-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
let host = null
let browser = null
let url = ''
try {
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
  const hostLog = host.log()
  url = host.url
  writeFileSync(logPath, hostLog)
  check(url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostLog.includes(warning), `the host composition activates without "${warning}"`, warning === 'did not activate' ? '' : hostLog.slice(0, 200))
  }

  // The parent runner owns the real browser: the driver receives its verified
  // endpoint, and this process disposes the Chrome process group, its DevTools
  // endpoint and its profile even when the driver dies or times out.
  // 3. Drive the real client in headless Chrome.
  browser = await browsers.launchBrowser('drive')
  const drive = await runChildProcess(browsers, {
    label: 'client-drive',
    command: process.execPath,
    args: [join(REPO, 'scripts', 'e2e', 'drive.mjs'), url, 'Delegate a small batch to the Fusion Sidekick.', EVIDENCE],
    cwd: REPO,
    env: { FUSION_CAPTURE_PATH: capturePath, ...browsers.envForBrowser(browser) },
    timeoutMs: 30 * 60 * 1000,
  })
  if (drive.code !== 0) throw new Error('client drive exited ' + String(drive.code))
} finally {
  if (browser !== null) {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check(false, failure)
  }
  // 4. Stop the host so durable Session logs flush.
  if (host !== null) {
    const hostReport = await browsers.stopHost(host)
    if (!hostReport.ok) check(false, 'the Web Host process, port and temporary state were released', hostReport.summary)
    writeFileSync(logPath, host.log())
    writeFileSync(logPath, host.log())
  }
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
}

// 5. Gather evidence.
const capture = readJsonl(capturePath)
const sessions = readSessions(HOME)
const lead = capture.find(record => record.model === 'mock-lead' && record.purpose === null)
const sidekick = capture.find(record => record.model === 'mock-sidekick')
check(lead !== undefined, 'the Lead request is recorded', lead?.model)
check(sidekick !== undefined, 'the Sidekick runs on the independently configured route', sidekick?.model)
check(lead?.tools.length === 1 && lead.tools[0] === 'run_code', 'Fusion Mode presents run_code as the only direct tool', JSON.stringify(lead?.tools))
check((lead?.text ?? '').includes('You are the Fusion Lead'), 'the Lead request carries the Fusion Lead protocol')
check((lead?.text ?? '').includes('collab_communicate') && (lead?.text ?? '').includes('collab_handoff'), 'the generated PTC SDK exposes the collaboration tools')
check((sidekick?.text ?? '').includes('You are the Fusion Sidekick'), 'the Sidekick request carries the Fusion Sidekick protocol')

const sidekickSession = sessions.find(session => session.id.startsWith('fusion-sidekick-'))
const header = sidekickSession?.events.find(event => event.type === 'session')
check(header !== undefined, 'the Sidekick Session is persisted')
check(header?.agentPreset === 'fusion-sidekick', 'the Sidekick Session records its own preset', String(header?.agentPreset))
check(header?.origin === 'subagent' && header?.delegationDepth === 1, 'the Sidekick Session records delegated origin and depth', JSON.stringify({ origin: header?.origin, depth: header?.delegationDepth }))
const leadSessionId = capture.find(record => record.model === 'mock-lead' && record.purpose === null)?.sessionId
check(header?.parentSession === leadSessionId, 'the Sidekick Session records the Lead as its parent', String(header?.parentSession))
check((sidekick?.text ?? '').includes('E3-OBJECTIVE-CANARY'), 'the delegation objective reaches the Sidekick prompt')

const sidekickDispatches = (sidekickSession?.events ?? [])
  .filter(event => event.type === 'tool/ptc-dispatch')
  .map(event => event.data)
check(sidekickDispatches.some(call => call.name === 'collab_communicate'), 'the Sidekick calls collab_communicate inside run_code')
const leadSession = sessions.find(session => session.id === leadSessionId)
const leadEvents = leadSession?.events ?? []
const leadDispatches = leadEvents.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)
check(leadDispatches.some(call => call.name === 'collab_handoff'), 'the Lead calls collab_handoff inside run_code')
check(leadEvents.some(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff'), 'the settled Sidekick is delivered to the Lead as a host-sourced message')
const finalAssistant = leadEvents.filter(event => event.type === 'assistant/message').at(-1)
check(JSON.stringify(finalAssistant ?? {}).includes('Fusion mode round trip complete'), 'the Lead produces the final answer after the Sidekick settles')

// 6. Client extension and refresh behavior.
const consoleLog = existsSync(join(EVIDENCE, 'console.json'))
  ? JSON.parse(readFileSync(join(EVIDENCE, 'console.json'), 'utf8'))
  : { lines: [] }
check(consoleLog.lines.some(line => line.includes('[dsh-fusion-preset] workspace services ready')), 'the plugin\'s client module executes in the browser graph')
for (const shot of ['01-client-loaded.png', '02-fusion-mode-selected.png', '04-fusion-conversation.png', '05-after-refresh.png']) {
  check(existsSync(join(EVIDENCE, shot)), `browser screenshot ${shot} captured`)
}
const refresh = existsSync(join(EVIDENCE, 'refresh.json'))
  ? JSON.parse(readFileSync(join(EVIDENCE, 'refresh.json'), 'utf8'))
  : { captureBefore: -1, captureAfter: -1 }
check(refresh.captureAfter === refresh.captureBefore, 'a page refresh issues no model request', `${refresh.captureBefore} -> ${refresh.captureAfter}`)
const sessionsAfterRefresh = readSessions(HOME).length
check(sessionsAfterRefresh === sessions.length, 'a page refresh creates no Agent or Session', `${sessions.length} -> ${sessionsAfterRefresh}`)

// 7. The mode is additive: shipped presets still compose beside Fusion.
const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'], { DSH_HOME: HOME })
for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-preset-mode', 'dsh-fusion-preset-client']) {
  check(dump.output.includes(`id: ${preset}`), `the composed profile still carries ${preset}`)
}

// 8. Persist the evidence bundle.
writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map(record => JSON.stringify(record)).join('\n'))
writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map(session => ({
  id: session.id,
  header: session.events.find(event => event.type === 'session'),
  ptcDispatches: session.events.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data),
  fusionHandoffs: session.events.filter(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length,
})), null, 2))
cpSync(logPath, join(EVIDENCE, 'web.log'))
writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), failures, passed: failures.length === 0 }, null, 2))

console.log(failures.length === 0
  ? `\n[E3] all checks passed; evidence in ${EVIDENCE}`
  : `\n[E3] ${failures.length} check(s) failed; evidence in ${EVIDENCE}`)
process.exit(failures.length === 0 ? 0 : 1)
