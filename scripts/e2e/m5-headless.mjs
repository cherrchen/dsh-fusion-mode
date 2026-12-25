/**
 * M5 headless verification: the real Host Global Plan / batch / acceptance chain.
 *
 * The shipped `dsh headless` app refuses to compose preset sessions, so this run
 * boots the real Web-profile Host composition (real presets, session controller,
 * subagents, PTC executor, approvals, bash/file tools and the plugin's SQLite
 * authority) and replaces only the browser with a test driver mounted through a
 * --patch overlay. The driver uses `ctx.sessionController`, so every step runs
 * through the same Host path the Web client uses.
 *
 * The scenario is the shared M5 two-batch chain: a Global Plan, two defined
 * batches, an intentional defect per batch, a rejected acceptance, a Lead
 * self-fix with a repair supplement, a same-batch rework on the original
 * Sidekick, a formal batch acceptance and the global acceptance. The model is
 * scripted; every tool call, file write, oracle run and state transition is real.
 *
 * Evidence: `evidence/m5/e2e-headless/`.
 *
 * @module scripts/e2e/m5-headless
 */

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildScenario, buildScript, prepareWorkspace, FINAL_TEXT } from './m5-scenario.mjs'
import { chainChecks } from './m5-analysis.mjs'
import { createRunContext } from './browser.mjs'
import { decodeSessionFrames } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm5', 'e2e-headless')
  : process.env.DSH_FUSION_E2E_EVIDENCE
const HOME = join(tmpdir(), 'fusion-m5-headless-home-' + String(process.pid))
const PROFILE = 'fusion-m5-headless'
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
    return decodeSessionFrames(file)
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
const resultPath = join(HOME, 'chain-result.json')
const logPath = join(HOME, 'host.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'm5-host-driver.mjs')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(WORKSPACE, { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })
prepareWorkspace(WORKSPACE)

writeFileSync(scriptPath, scriptedProviderJson(buildScript(WORKSPACE)))
writeFileSync(scenarioPath, JSON.stringify(buildScenario(), null, 2))
writeFileSync(overlayPath, [
  '- insert:',
  '    - id: fusion-scripted-llm',
  '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
  '      config:',
  '        provider: mock',
  '        script: ' + scriptPath,
  '        capture: ' + capturePath,
  '    - id: fusion-m5-host-driver',
  '      name: ' + JSON.stringify(driverPath),
  '      config:',
  '        mode: chain',
  '        workspace: ' + WORKSPACE,
  '        scenario: ' + scenarioPath,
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
  '- id: dsh-fusion-preset-service',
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

let context = null
try {
  context = createRunContext({ label: 'm5-headless', summaryPath: join(EVIDENCE, 'browser-run.json') })
  context.installSignalHandlers()
  const host = await context.startHost({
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
  check(host.url.startsWith('http://127.0.0.1'), 'the real Web-profile Host boots', '')
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostLog.includes(warning), 'the host composition activates without "' + warning + '"', '')
  }
  const driven = await waitFor(() => existsSync(resultPath), 'the M5 chain result', 300_000)
  const earlyResult = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : null
  check(driven && earlyResult?.error === undefined, 'the real Host drove the two-batch chain to completion', earlyResult?.error === undefined ? '' : String(earlyResult?.error))
  writeFileSync(logPath, hostLog)

  // ------------------------------------------------------------------ analysis
  const result = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : { error: 'missing chain result' }
  const capture = readJsonl(capturePath)
  const sessions = readSessions(HOME)
  for (const record of chainChecks({ result, capture, databasePath: DATABASE, workspace: WORKSPACE, sessions })) {
    check(record.passed, record.label, record.detail)
  }
  const gitStatus = execFileSync('git', ['-C', join(WORKSPACE, 'repo'), 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })

  // ------------------------------------------------------------------- evidence
  const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'])
  for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-preset-mode', 'dsh-fusion-preset-client']) {
    check(dump.output.includes('id: ' + preset), 'the composed profile still carries ' + preset)
  }
  writeFileSync(join(EVIDENCE, 'chain-result.json'), JSON.stringify(result, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map((record) => JSON.stringify(record)).join('\n') + (capture.length > 0 ? '\n' : ''))
  writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map((session) => ({
    id: session.id,
    header: session.events.find((event) => event.type === 'session'),
    turns: session.events.filter((event) => event.type === 'turn/start').length,
    ptcDispatches: session.events.filter((event) => event.type === 'tool/ptc-dispatch').length,
  })), null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'git-status.txt'), gitStatus)
  writeFileSync(join(EVIDENCE, 'host.log'), hostLog)
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ checks: checksRun, failures, passed: failures.length === 0, finalText: FINAL_TEXT }, null, 2) + '\n')
} finally {
  if (context !== null) {
    try {
      const run = await context.shutdown()
      if (!run.ok) check(false, 'the Host run released every owned process and profile', JSON.stringify({ terminated: run.terminated, reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
    } catch (error) {
      check(false, 'the Host run cleanup failed', String(error && error.message ? error.message : error))
    }
  }
}

console.log(failures.length === 0
  ? '\n[E3-M5] ' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E3-M5] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
