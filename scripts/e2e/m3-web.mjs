/**
 * M3-E3: real Web Host verification of the dual-agent main chain.
 *
 * Boots the shipped Web profile with the built plugin, a scripted provider (test
 * infrastructure, never a real model), and drives the real Web client through:
 * two batches, an escalation/return inside batch one, a completion/rework of
 * the same Sidekick, acceptance of both batches, a second user task and a fresh
 * Sidekick for the second batch. Evidence lives under `evidence/m3/e3-web/`.
 *
 * @module scripts/e2e/m3-web
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm3', 'e3-web')
  : resolve(process.env.DSH_FUSION_E2E_EVIDENCE)
const HOME = join(tmpdir(), `fusion-m3-e3-home-${process.pid}`)
const PROFILE = 'fusion-m3-web'
const DATABASE = join(HOME, 'fusion-state.sqlite')
const failures = []

function check(passed, label, detail) {
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${label}${detail === undefined ? '' : ` — ${detail}`}`)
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
    child.on('exit', code => resolveRun({ code, output }))
  })
}

function readJsonl(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
}

function readFrames(file) {
  try {
    return execFileSync('zstd', ['-dcq', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch {
    return zstdDecompressSync(readFileSync(file)).toString('utf8')
  }
}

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
      const events = readFrames(file).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      sessions.push({ id: entry, bucket, events })
    }
  }
  return sessions
}

const port = await freePort()
const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const logPath = join(HOME, 'web.log')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })

const delegateProgram = (batch) => "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + batch + "' })\nreturn { handoff }"
const escalateProgram = "await tools.collab_communicate({ content: 'E3-ESCALATION-CANARY the fixture is stale' })\nreturn await tools.collab_handoff({ kind: 'escalate', message: 'E3-ESCALATION: replace the fixture or fix the build?' })"
const completeProgram = (message) => "return await tools.collab_handoff({ kind: 'complete', message: '" + message + "' })"
const returnProgram = "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '{{batchId}}', message: 'E3-DECISION: replace the fixture' })"
const reworkProgram = "return await tools.collab_handoff({ kind: 'rework', batchId: '{{batchId}}', message: 'E3-REWORK: the new test still fails' })"
const acceptProgram = "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the delegated batch was verified with real evidence' }], note: 'E3 accepted' })\nreturn await tools.collab_task_complete({ summary: 'E3 delivered' })"

writeFileSync(scriptPath, JSON.stringify([
  { tool: { name: 'run_code', args: { code: delegateProgram('E3-BATCH-ONE'), description: 'delegate batch one' } } },
  { tool: { name: 'run_code', args: { code: escalateProgram, description: 'escalate to the Lead' } } },
  { whenContains: 'Fusion escalation', capture: { batchId: 'Batch: (\\S+)' }, tool: { name: 'run_code', args: { code: returnProgram, description: 'return the decision' } } },
  { tool: { name: 'run_code', args: { code: completeProgram('E3-COMPLETE-ONE: fixture replaced'), description: 'complete batch one' } } },
  { whenContains: 'Fusion completion', capture: { batchId: 'Batch: (\\S+)' }, tool: { name: 'run_code', args: { code: reworkProgram, description: 'request rework' } } },
  { tool: { name: 'run_code', args: { code: completeProgram('E3-COMPLETE-REWORK: regression fixed'), description: 'complete the rework' } } },
  { whenContains: 'Fusion completion', capture: { batchId: 'Batch: (\\S+)' }, tool: { name: 'run_code', args: { code: acceptProgram, description: 'accept batch one' } } },
  { text: 'E3-LEAD: batch one delivered.' },
  { tool: { name: 'run_code', args: { code: delegateProgram('E3-BATCH-TWO'), description: 'delegate batch two' } } },
  { tool: { name: 'run_code', args: { code: completeProgram('E3-COMPLETE-TWO: follow-up implemented'), description: 'complete batch two' } } },
  { whenContains: 'Fusion completion', capture: { batchId: 'Batch: (\\S+)' }, tool: { name: 'run_code', args: { code: acceptProgram, description: 'accept batch two' } } },
  { text: 'E3-LEAD: follow-up task delivered.' },
], null, 2))

writeFileSync(scenarioPath, JSON.stringify({
  prompts: [
    { text: 'Implement the first batch and fix the stale fixture.', awaitText: 'E3-LEAD: batch one delivered.', screenshot: '03-batch-one.png' },
    { text: 'Now do the follow-up work.', awaitText: 'E3-LEAD: follow-up task delivered.', screenshot: '04-batch-two.png' },
  ],
}, null, 2))

writeFileSync(overlayPath, `# Scripted provider for the M3 real-Host verification (never a real model call).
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
- id: dsh-fusion-mode-service
  config:
    databasePath: ${DATABASE}
    routing:
      sidekick:
        provider: mock
        model: mock-sidekick
        reasoningEffort: high
`)

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'a Web profile can be initialized from the shipped template', `exit ${init.code}`)
const install = await runDsh(['plugin', '--profile', PROFILE, 'add', join(REPO, 'packages', 'bundle')])
check(install.code === 0, 'the plugin installs through `dsh plugin add`', `exit ${install.code}`)

const host = spawn(process.execPath, [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)], {
  cwd: REPO,
  env: { ...process.env, DSH_HOME: HOME },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let hostLog = ''
host.stdout.on('data', (chunk) => { hostLog += String(chunk) })
host.stderr.on('data', (chunk) => { hostLog += String(chunk) })

const url = await new Promise((resolveUrl, rejectUrl) => {
  const timer = setTimeout(() => rejectUrl(new Error(`the Web Host did not print a tokenized URL:\n${hostLog.slice(0, 4000)}`)), 60_000)
  const poll = setInterval(() => {
    const match = /http:\/\/[^\s]+token=[^\s]+/u.exec(hostLog)
    if (match !== null) {
      clearInterval(poll)
      clearTimeout(timer)
      resolveUrl(match[0].trim())
    }
  }, 250)
})
check(url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
  check(!hostLog.includes(warning), `the host composition activates without "${warning}"`, warning === 'did not activate' ? '' : hostLog.slice(0, 200))
}

const browsers = createRunContext({ label: 'm3-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
browsers.trackChild(host, 'web-host')
let browser = null
try {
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
} finally {
  if (browser !== null) {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check(false, failure)
  }
  host.kill('SIGTERM')
  await new Promise(resolveExit => host.on('exit', resolveExit))
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
}
writeFileSync(logPath, hostLog)

// Native evidence: requests, sessions and the durable collaboration database.
const capture = readJsonl(capturePath)
const conversation = capture.filter(record => record.purpose === null)
const sessions = readSessions(HOME)
const leads = conversation.filter(record => record.model === 'mock-lead')
const sidekicks = conversation.filter(record => record.model === 'mock-sidekick')
check(leads.length >= 6, 'the Lead ran the scripted decision turns', String(leads.length))
check(sidekicks.length === 4, 'the two Sidekicks ran four activations in total', String(sidekicks.length))
check(sidekicks.every(record => record.reasoningEffort === 'high'), 'every Sidekick request carried the configured reasoning effort', JSON.stringify(sidekicks.map(record => record.reasoningEffort)))
check(leads.every(record => record.model === 'mock-lead'), 'the Lead kept its own independent route')
check(leads[0].tools.length === 1 && leads[0].tools[0] === 'run_code', 'Fusion Mode presents run_code as the only direct tool')
check(leads[0].text.includes('You are the Fusion Lead'), 'the Lead request carries the Fusion Lead protocol')
const leadSessionId = leads[0].sessionId
const leadSession = sessions.find(session => session.id === leadSessionId)
check(leadSession !== undefined, 'the Lead Session is persisted')
check(leadSession?.events.find(event => event.type === 'session')?.agentPreset === 'fusion', 'the Lead Session records the Fusion preset')
const sidekickSessions = sessions.filter(session => session.id.startsWith('fusion-sidekick-'))
check(sidekickSessions.length === 2, 'each batch created its own Sidekick Session', String(sidekickSessions.length))
const firstSidekick = sidekickSessions.find(session => String(session.id) === sidekicks[0].sessionId)
const secondSidekick = sidekickSessions.find(session => String(session.id) === sidekicks[3].sessionId)
check(firstSidekick !== undefined && secondSidekick !== undefined, 'both Sidekick Sessions are persisted')
check(firstSidekick !== secondSidekick, 'the second batch never reused the first Sidekick Session')
const firstHeader = firstSidekick?.events.find(event => event.type === 'session')
check(firstHeader?.agentPreset === 'fusion-sidekick', 'the Sidekick Session records its own preset', String(firstHeader?.agentPreset))
check(firstHeader?.parentSession === leadSessionId, 'the Sidekick Session records the Lead as its parent')
const firstSidekickTurns = (firstSidekick?.events ?? []).filter(event => event.type === 'turn/start').length
const secondSidekickTurns = (secondSidekick?.events ?? []).filter(event => event.type === 'turn/start').length
check(firstSidekickTurns === 3, 'the first Sidekick Session ran three native turns (initial, return, rework)', String(firstSidekickTurns))
check(secondSidekickTurns === 1, 'the second batch Sidekick Session ran one turn', String(secondSidekickTurns))
const leadDispatches = (leadSession?.events ?? []).filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data)
for (const tool of ['collab_handoff', 'collab_batch_accept', 'collab_task_complete']) {
  check(leadDispatches.some(call => call.name === tool), `the Lead invoked ${tool} inside run_code`)
}
const sidekickDispatchNames = (firstSidekick?.events ?? []).filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data.name)
for (const tool of ['collab_communicate', 'collab_handoff']) {
  check(sidekickDispatchNames.includes(tool), `the first Sidekick invoked ${tool} inside run_code`)
}
const fusionHandoffMessages = (leadSession?.events ?? []).filter(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length
check(fusionHandoffMessages === 4, 'the Lead received four host-sourced reports (escalation, two batch-one completions, one batch-two completion)', String(fusionHandoffMessages))

// Durable collaboration state.
const database = new DatabaseSync(DATABASE, { readOnly: true })
try {
  const batches = database.prepare('SELECT status FROM batches ORDER BY created_at ASC').all()
  check(batches.length === 2 && batches.every(batch => batch.status === 'accepted'), 'both batches were accepted and are terminal', JSON.stringify(batches))
  const tasks = database.prepare('SELECT status FROM user_tasks ORDER BY created_at ASC').all()
  check(tasks.length === 2 && tasks.every(task => task.status === 'accepted'), 'both user tasks were completed by the Lead', JSON.stringify(tasks))
  const activations = database.prepare('SELECT strategy, state, native_session_id FROM activation_intents ORDER BY created_at ASC').all()
  check(activations.length === 4, 'four Activations were recorded', String(activations.length))
  check(activations.filter(activation => activation.strategy === 'resume').length === 2, 'two Activations resumed the same batch Sidekick')
  check(new Set(activations.map(activation => activation.native_session_id)).size === 2, 'Activations are split across exactly two Sidekick Sessions')
  check(activations.filter(activation => activation.state === 'delivered').length === 4, 'every Activation settled as delivered')
  const handoffKinds = database.prepare('SELECT kind FROM handoffs ORDER BY created_at ASC').all().map(handoff => handoff.kind)
  check(JSON.stringify(handoffKinds) === JSON.stringify(['delegate', 'escalate', 'return_to_batch', 'complete', 'rework', 'complete', 'delegate', 'complete']), 'the durable handoff timeline matches the scripted chain', JSON.stringify(handoffKinds))
  const bindings = database.prepare("SELECT lifecycle FROM role_bindings WHERE role = 'sidekick'").all()
  check(bindings.length === 2 && bindings.every(binding => binding.lifecycle === 'ended'), 'accepted batches ended both Sidekick logical identities', JSON.stringify(bindings))
  const effects = database.prepare('SELECT effect_type, state FROM effects ORDER BY created_at ASC').all()
  check(effects.filter(effect => effect.effect_type === 'start-activation').length === 2, 'two start effects were journaled for the two batches')
  check(effects.filter(effect => effect.effect_type === 'resume-activation').length === 2, 'two resume effects were journaled for the same-batch returns')
  check(effects.filter(effect => effect.effect_type === 'deliver-completion').length === 4, 'four report deliveries were journaled')
  check(effects.every(effect => effect.state === 'confirmed'), 'every native effect has a confirming receipt', JSON.stringify(effects))
} finally {
  database.close()
}

// Client extension and refresh behavior.
const consoleLog = existsSync(join(EVIDENCE, 'console.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'console.json'), 'utf8')) : { lines: [] }
check(consoleLog.lines.some(line => line.includes('[dsh-fusion-mode] workspace services ready')), "the plugin's client module executes in the browser graph")
for (const shot of ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-batch-one.png', '04-batch-two.png', '05-after-refresh.png']) {
  check(existsSync(join(EVIDENCE, shot)), `browser screenshot ${shot} captured`)
}
const refresh = existsSync(join(EVIDENCE, 'refresh.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'refresh.json'), 'utf8')) : { captureBefore: -1, captureAfter: -1 }
check(refresh.captureAfter === refresh.captureBefore, 'a page refresh issues no model request', `${refresh.captureBefore} -> ${refresh.captureAfter}`)
const sessionsAfterRefresh = readSessions(HOME).length
check(sessionsAfterRefresh === sessions.length, 'a page refresh creates no Agent or Session', `${sessions.length} -> ${sessionsAfterRefresh}`)

const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'])
for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-mode-mode', 'dsh-fusion-mode-client']) {
  check(dump.output.includes(`id: ${preset}`), `the composed profile still carries ${preset}`)
}

writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map(record => JSON.stringify(record)).join('\n'))
writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map(session => ({
  id: session.id,
  header: session.events.find(event => event.type === 'session'),
  turns: session.events.filter(event => event.type === 'turn/start').length,
  ptcDispatches: session.events.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data),
  fusionHandoffs: session.events.filter(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length,
})), null, 2))
cpSync(logPath, join(EVIDENCE, 'web.log'))
writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), failures, passed: failures.length === 0 }, null, 2))

console.log(failures.length === 0
  ? `\n[E3] all checks passed; evidence in ${EVIDENCE}`
  : `\n[E3] ${failures.length} check(s) failed; evidence in ${EVIDENCE}`)
process.exit(failures.length === 0 ? 0 : 1)
