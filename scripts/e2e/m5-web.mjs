/**
 * M5-E3: real Web Host verification of the Global Plan / batch / acceptance chain.
 *
 * Boots the shipped Web profile with the built plugin, a scripted provider (test
 * infrastructure, never a real model) and drives the real Web client through the
 * shared M5 scenario: a Global Plan, two defined batches, an intentional defect
 * per batch, a rejected acceptance, a Lead self-fix with a repair supplement, a
 * same-batch rework of the original Sidekick, the formal batch acceptances and
 * the global acceptance. The page is refreshed afterwards to prove reconnection
 * issues no model request and creates no Session.
 *
 * Evidence: `evidence/m5/e2e-web/`.
 *
 * @module scripts/e2e/m5-web
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { buildScenario, buildScript, prepareWorkspace, FINAL_TEXT } from './m5-scenario.mjs'
import { chainChecks } from './m5-analysis.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm5', 'e2e-web')
  : resolve(process.env.DSH_FUSION_E2E_EVIDENCE)
const HOME = join(tmpdir(), 'fusion-m5-web-home-' + String(process.pid))
const PROFILE = 'fusion-m5-web'
const DATABASE = join(HOME, 'fusion-state.sqlite')
const WORKSPACE = join(HOME, 'workspace')
const failures = []
let checksRun = 0

/** Record one pass/fail line and remember failures. */
function check(passed, label, detail) {
  checksRun += 1
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + label + (detail === undefined ? '' : ' — ' + detail))
  if (!passed) failures.push({ label, detail })
}

/** Allocate a free loopback port. */
function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

/** Run one dsh CLI command against the isolated DSH_HOME. */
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

/** Read one JSONL file, tolerating an absent file. */
function readJsonl(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

/** Decompress one session frame file. */
function readFrames(file) {
  try {
    return execFileSync('zstd', ['-dcq', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch {
    return zstdDecompressSync(readFileSync(file)).toString('utf8')
  }
}

/** Read every persisted v4 Session log under one DSH_HOME. */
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

/** Poll one predicate until it holds or the deadline passes. */
async function waitFor(checkFn, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (checkFn()) return true
    } catch {
      // The result file or database may still be mid-write; retry.
    }
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 200))
  }
  console.log('[WAIT] timed out waiting for ' + label)
  return false
}

const port = await freePort()
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const sessionIdPath = join(HOME, 'chain-session.txt')
const resultPath = join(HOME, 'chain-result.json')
const logPath = join(HOME, 'web.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'm5-host-driver.mjs')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(WORKSPACE, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
prepareWorkspace(WORKSPACE)

writeFileSync(scriptPath, JSON.stringify(buildScript(WORKSPACE), null, 2))
writeFileSync(scenarioPath, JSON.stringify(buildScenario(), null, 2))
writeFileSync(overlayPath, [
  '- insert:',
  '    - id: fusion-scripted-llm',
  '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
  '      config:',
  '        provider: mock',
  '        script: ' + scriptPath,
  '        capture: ' + capturePath,
  '    - id: fusion-m5-browser-snapshot',
  '      name: ' + JSON.stringify(driverPath),
  '      config:',
  '        mode: snapshot',
  '        sessionIdFile: ' + sessionIdPath,
  '        databasePath: ' + DATABASE,
  '        result: ' + resultPath,
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-lead',
  '- id: agent-preset-registry',
  '  config:',
  '    default: fusion',
  '- id: sandbox-policy',
  '  config:',
  '    mode: danger-full-access',
  '    workspaceRoot: ' + WORKSPACE,
  '- id: approval',
  '  config:',
  '    policy: never',
  '- id: dsh-fusion-mode-service',
  '  config:',
  '    databasePath: ' + DATABASE,
  '    routing:',
  '      sidekick:',
  '        provider: mock',
  '        model: mock-sidekick',
].join('\n') + '\n')

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', 'exit ' + String(init.code))
const install = await runDsh(['plugin', '--profile', PROFILE, 'add', join(REPO, 'packages', 'bundle')])
check(install.code === 0, 'the plugin installs through dsh plugin add', 'exit ' + String(install.code))

const host = spawn(process.execPath, [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)], {
  cwd: REPO,
  env: { ...process.env, DSH_HOME: HOME },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let hostLog = ''
host.stdout.on('data', (chunk) => { hostLog += String(chunk) })
host.stderr.on('data', (chunk) => { hostLog += String(chunk) })

const browsers = createRunContext({ label: 'm5-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
browsers.trackChild(host, 'web-host')
let browser = null
let url = ''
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
    check(!hostLog.includes(warning), 'the host composition activates without "' + warning + '"', '')
  }

  browser = await browsers.launchBrowser('drive')
  const drive = await runChildProcess(browsers, {
    label: 'client-drive',
    command: process.execPath,
    args: [join(REPO, 'scripts', 'e2e', 'drive-m3.mjs'), url, EVIDENCE, scenarioPath],
    cwd: REPO,
    env: { FUSION_CAPTURE_PATH: capturePath, ...browsers.envForBrowser(browser) },
    timeoutMs: 30 * 60 * 1000,
  })
  if (drive.code !== 0) throw new Error('client drive exited ' + String(drive.code))
  check(true, 'the real browser client drove the two-batch chain to its final answer', '')

  // Hand the browser-created Session id to the in-host snapshot driver.
  const captureSoFar = readJsonl(capturePath)
  const leadRecord = captureSoFar.find((record) => record.purpose === null && record.model === 'mock-lead')
  check(leadRecord !== undefined && typeof leadRecord.sessionId === 'string', 'the browser created the Fusion Lead Session through the real Host', String(leadRecord?.sessionId ?? ''))
  const sessionId = String(leadRecord?.sessionId ?? '')
  writeFileSync(sessionIdPath, sessionId)
  const snapshotted = await waitFor(() => existsSync(resultPath), 'the in-host chain snapshot', 120_000)
  check(snapshotted, 'the in-host snapshot driver observed the accepted chain', '')
} finally {
  if (browser !== null) {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check(false, failure)
  }
  host.kill('SIGTERM')
  await Promise.race([
    new Promise((resolveExit) => host.once('exit', resolveExit)),
    new Promise((resolveExit) => setTimeout(resolveExit, 20_000)),
  ])
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
}
writeFileSync(logPath, hostLog)

// ------------------------------------------------------------------ analysis
const result = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : { error: 'missing chain result' }
const capture = readJsonl(capturePath)
const sessions = readSessions(HOME)
for (const record of chainChecks({ result, capture, databasePath: DATABASE, workspace: WORKSPACE, sessions })) {
  check(record.passed, record.label, record.detail)
}

// --------------------------------------------------------- client and refresh
const consoleLog = existsSync(join(EVIDENCE, 'console.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'console.json'), 'utf8')) : { lines: [] }
check(consoleLog.lines.some((line) => line.includes('[dsh-fusion-mode] client module loaded')), "the plugin's client module executes in the browser graph")
const body = existsSync(join(EVIDENCE, 'body.txt')) ? readFileSync(join(EVIDENCE, 'body.txt'), 'utf8') : ''
check(body.includes(FINAL_TEXT), 'the real client renders the Lead final delivery statement', '')
for (const shot of ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-two-batch-chain.png', '05-after-refresh.png']) {
  check(existsSync(join(EVIDENCE, shot)), 'browser screenshot ' + shot + ' captured')
}
const refresh = existsSync(join(EVIDENCE, 'refresh.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'refresh.json'), 'utf8')) : { captureBefore: -1, captureAfter: -1 }
check(refresh.captureAfter === refresh.captureBefore, 'a page refresh issues no model request', String(refresh.captureBefore) + ' -> ' + String(refresh.captureAfter))
const sessionsAfterRefresh = readSessions(HOME).length
check(sessionsAfterRefresh === sessions.length, 'a page refresh creates no Agent or Session', String(sessions.length) + ' -> ' + String(sessionsAfterRefresh))
const planMentions = body.includes('M5-TASK-ONE')
check(planMentions, 'the browser conversation shows the user task text', '')

const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'])
for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-mode-mode', 'dsh-fusion-mode-client']) {
  check(dump.output.includes('id: ' + preset), 'the composed profile still carries ' + preset)
}

// ------------------------------------------------------------------- evidence
writeFileSync(join(EVIDENCE, 'chain-result.json'), JSON.stringify(result, null, 2) + '\n')
writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map((record) => JSON.stringify(record)).join('\n') + (capture.length > 0 ? '\n' : ''))
writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map((session) => ({
  id: session.id,
  header: session.events.find((event) => event.type === 'session'),
  turns: session.events.filter((event) => event.type === 'turn/start').length,
  ptcDispatches: session.events.filter((event) => event.type === 'tool/ptc-dispatch').length,
})), null, 2) + '\n')
cpSync(logPath, join(EVIDENCE, 'web.log'))
writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), checks: checksRun, failures, passed: failures.length === 0, finalText: FINAL_TEXT }, null, 2) + '\n')

console.log(failures.length === 0
  ? '\n[E3-M5-WEB] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M5-WEB] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
