/**
 * M4-E3: real Web Host verification of the communication/evidence/continuation chain.
 *
 * Boots the shipped Web profile with the built plugin, a scripted provider (test
 * infrastructure, never a real model), and drives the real Web client through:
 * one delegated batch that records a communication, runs a real native file
 * tool, completes with a continuation, the Lead reads the published reference
 * from the delivered report and continues into a second batch, and accepts both
 * batches. A second Session under the shipped standard preset is created
 * through the same real Host to prove that the M4 program-only bindings are
 * scoped to the Fusion preset. The page is refreshed to prove reconnection
 * issues no model request. Evidence lives under evidence/m4/e2e-web/.
 *
 * @module scripts/e2e/m4-web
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
  ? join(REPO, 'evidence', 'm4', 'e2e-web')
  : resolve(process.env.DSH_FUSION_E2E_EVIDENCE)
const HOME = join(tmpdir(), 'fusion-m4-web-home-' + String(process.pid))
const PROFILE = 'fusion-m4-web'
const DATABASE = join(HOME, 'fusion-state.sqlite')
const failures = []

/** Canary retained as one communication record. */
const COMM_CANARY = 'M4-COMM-CANARY'
/** Canary written by the real native write tool. */
const FIXTURE_CANARY = 'M4-FIXTURE-CONTENT'
/** Canary submitted as the continuation body. */
const CONTINUATION_BODY = 'M4-CONTINUATION-BODY-CANARY: the fixture is m4-fixture.txt; batch two extends it and keeps the evidence chain intact.'
/** User task text. */
const TASK_TEXT = 'M4-TASK-ONE: run two delegated batches and carry the continuation into the second one.'
/** Batch one delegation message. */
const DELEGATE_ONE = 'M4-BATCH-ONE: write the fixture file with write/read, record a communication, and complete with a continuation.'
/** Batch one completion message. */
const COMPLETE_ONE = 'M4-COMPLETE-ONE: fixture written and read back; communication recorded.'
/** Batch two delegation message. */
const DELEGATE_TWO = 'M4-BATCH-TWO: extend the fixture using the continuation reference material.'
/** Batch two completion message. */
const COMPLETE_TWO = 'M4-COMPLETE-TWO: continuation consumed and fixture verified.'
/** Prompt of the standard-preset isolation probe. */
const STANDARD_PROBE = 'M4-STANDARD-PROBE: report your preset, do not call tools.'
/** Program-only bindings only the Fusion preset may expose. */
const M4_TOOL_NAMES = [
  'collab_search_communications',
  'collab_query_communications',
  'collab_search_tool_calls',
  'collab_query_tool_calls',
  'collab_query_continuation',
]

/** Record one pass/fail line and remember failures. */
function check(passed, label, detail) {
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

/** Derive the twelve-hex scope tag of one Lead Session (mirrors the contracts). */
function scopeTagOf(leadSessionId) {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  for (let index = 0; index < leadSessionId.length; index += 1) {
    hash ^= BigInt(leadSessionId.charCodeAt(index))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0').slice(0, 12)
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
const standardResultPath = join(HOME, 'standard-probe.json')
const triggerPath = join(HOME, 'standard-probe-trigger')
const logPath = join(HOME, 'web.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'm4-host-driver.mjs')

/** Absolute fixture path inside the isolated sandbox workspace root. */
const FIXTURE_PATH = join(HOME, 'workspace', 'm4-fixture.txt')

rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })

const leadDelegateOne = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + DELEGATE_ONE + "' })"
const sidekickOne = [
  "const written = await tools.write({ file_path: '" + FIXTURE_PATH + "', content: '" + FIXTURE_CANARY + " written by the M4 Sidekick\\n' })",
  "const readBack = await tools.read({ file_path: '" + FIXTURE_PATH + "' })",
  "const record = await tools.collab_communicate({ content: '" + COMM_CANARY + ": fixture written (' + written.operation + ') and read back with ' + readBack.totalLines + ' line(s)' })",
  "return await tools.collab_handoff({",
  "  kind: 'complete',",
  "  message: '" + COMPLETE_ONE + "',",
  "  communicationRefs: [record.recordRef],",
  "  continuation: '" + CONTINUATION_BODY + "'",
  "})",
].join('\n')
const leadAcceptContinue = [
  "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the first batch was verified with real evidence' }], note: 'M4 batch one accepted' })",
  "return await tools.collab_handoff({ kind: 'delegate', strategy: 'continue', continuationRef: '{{continuationRef}}', message: '" + DELEGATE_TWO + "' })",
].join('\n')
const sidekickTwo = [
  "const readBack = await tools.read({ file_path: '" + FIXTURE_PATH + "' })",
  "return await tools.collab_handoff({ kind: 'complete', message: '" + COMPLETE_TWO + " (' + readBack.totalLines + ' line(s))' })",
].join('\n')
const leadAcceptTwo = [
  "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the second batch was verified with real evidence' }], note: 'M4 batch two accepted' })",
  "return await tools.collab_task_complete({ summary: 'M4 delivered: two batches with a published continuation' })",
].join('\n')

writeFileSync(scriptPath, JSON.stringify([
  { whenContains: 'M4-STANDARD-PROBE', text: 'M4-STANDARD: standard probe done' },
  { whenContains: 'M4-TASK-ONE', tool: { name: 'run_code', args: { code: leadDelegateOne, description: 'delegate batch one' } } },
  { whenContains: 'M4-BATCH-ONE', tool: { name: 'run_code', args: { code: sidekickOne, description: 'write fixture, communicate, complete with continuation' } } },
  {
    whenContains: 'M4-COMPLETE-ONE',
    capture: { batchId: 'Batch: (\\S+)', continuationRef: 'Continuation: (\\S+)' },
    tool: { name: 'run_code', args: { code: leadAcceptContinue, description: 'accept batch one and continue into batch two' } },
  },
  { whenContains: 'M4-BATCH-TWO', tool: { name: 'run_code', args: { code: sidekickTwo, description: 'consume the continuation and complete batch two' } } },
  {
    whenContains: 'M4-COMPLETE-TWO',
    capture: { batchId: 'Batch: (\\S+)' },
    tool: { name: 'run_code', args: { code: leadAcceptTwo, description: 'accept batch two and close the user task' } },
  },
  { whenContains: 'M4-COMPLETE-TWO', text: 'M4-LEAD: both batches delivered.' },
], null, 2))

writeFileSync(scenarioPath, JSON.stringify({
  prompts: [
    { text: TASK_TEXT, awaitText: 'M4-LEAD: both batches delivered.', screenshot: '03-continuation-chain.png' },
  ],
}, null, 2))

writeFileSync(overlayPath, [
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
  '- id: agent-preset-registry',
  '  config:',
  '    default: fusion',
  '- id: sandbox-policy',
  '  config:',
  '    mode: danger-full-access',
  '    workspaceRoot: ' + join(HOME, 'workspace'),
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
  '        reasoningEffort: high',
  '- insert:',
  '    - id: fusion-m4-preset-probe',
  '      name: ' + JSON.stringify(driverPath),
  '      config:',
  '        mode: preset-probe',
  '        workspace: ' + join(HOME, 'workspace'),
  '        agentPreset: standard',
  '        prompt: ' + JSON.stringify(STANDARD_PROBE),
  '        trigger: ' + triggerPath,
  '        result: ' + standardResultPath,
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

const url = await new Promise((resolveUrl, rejectUrl) => {
  const timer = setTimeout(() => rejectUrl(new Error('the Web Host did not print a tokenized URL:\n' + hostLog.slice(0, 4000))), 60_000)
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
  check(!hostLog.includes(warning), 'the host composition activates without "' + warning + '"', warning === 'did not activate' ? '' : hostLog.slice(0, 200))
}
let standardProbeReady = false

const browsers = createRunContext({ label: 'm4-web', summaryPath: join(EVIDENCE, 'browser-run.json') })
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
  // The probe Session is created only after the browser flow, so the client
  // starts from the same zero-session landing state the M3 lane expects.
  writeFileSync(triggerPath, 'go')
  standardProbeReady = await waitFor(() => existsSync(standardResultPath), 'the standard-preset probe Session', 90_000)
  check(standardProbeReady, 'a standard-preset Session can be created by the real Host composition', '')
} finally {
  if (browser !== null) {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check(false, failure)
  }
  host.kill('SIGTERM')
  await new Promise((resolveExit) => host.on('exit', resolveExit))
  const run = await browsers.shutdown()
  if (!run.ok) check(false, 'the browser run released every owned Chrome process and profile', JSON.stringify({ reports: run.reports.map(report => report.summary), reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
}
writeFileSync(logPath, hostLog)

// ------------------------------------------------------------------ analysis
const capture = readJsonl(capturePath)
const conversation = capture.filter((record) => record.purpose === null)
const sessions = readSessions(HOME)
const standardProbe = existsSync(standardResultPath) ? JSON.parse(readFileSync(standardResultPath, 'utf8')) : { error: 'missing standard probe result' }
check(standardProbe.error === undefined && typeof standardProbe.sessionId === 'string', 'the real Host created the standard-preset probe Session', standardProbe.error === undefined ? String(standardProbe.sessionId) : standardProbe.error)
check(standardProbe.preset === 'standard', 'the probe Session runs the shipped standard preset', String(standardProbe.preset))
const standardRequests = conversation.filter((record) => record.sessionId === String(standardProbe.sessionId))
check(standardRequests.length >= 1, 'the standard-preset probe issued a real model request', String(standardRequests.length))
const standardRequest = standardRequests[0]
check(standardRequest !== undefined && !standardRequest.tools.includes('run_code'), 'the standard preset never exposes run_code', JSON.stringify(standardRequest?.tools))
check(standardRequest !== undefined && !standardRequest.text.includes('Program-only SDK bindings:'), 'the standard preset exposes no program-only SDK bindings')
const standardLeaks = M4_TOOL_NAMES.filter((name) => standardRequest !== undefined && standardRequest.text.includes(name))
check(standardLeaks.length === 0, 'the M4 program-only tools are absent from the standard preset', JSON.stringify(standardLeaks))
check(standardRequest !== undefined && !standardRequest.text.includes('You are the Fusion Lead'), 'the standard preset carries no Fusion Lead protocol')

const leadRequests = conversation.filter((record) => record.model === 'mock-lead' && record.sessionId !== String(standardProbe.sessionId))
const sidekickRequests = conversation.filter((record) => record.model === 'mock-sidekick')
const firstLead = leadRequests[0]
check(firstLead !== undefined && firstLead.tools.length === 1 && firstLead.tools[0] === 'run_code', 'Fusion Mode presents run_code as the only direct tool')
check(firstLead !== undefined && firstLead.text.includes('You are the Fusion Lead'), 'the Fusion Lead request carries the Fusion Lead protocol')
const missingBindings = M4_TOOL_NAMES.filter((name) => firstLead === undefined || !firstLead.text.includes(name))
check(missingBindings.length === 0, 'the Fusion Lead SDK exposes every M4 program-only tool binding', JSON.stringify(missingBindings))
check(leadRequests.every((record) => !record.text.includes(CONTINUATION_BODY)), 'no Lead request ever receives the continuation body', String(leadRequests.filter((record) => record.text.includes(CONTINUATION_BODY)).length))
const reportRequest = leadRequests.find((record) => record.text.includes(COMPLETE_ONE))
const reportRefMatch = reportRequest === undefined ? null : /Continuation: (\S+)/.exec(reportRequest.text)
check(reportRefMatch !== null, 'the delivered report publishes a continuation reference', reportRefMatch === null ? 'no match' : reportRefMatch[1])
check(reportRequest !== undefined && reportRequest.text.includes('Continuation: ') && !reportRequest.text.includes(CONTINUATION_BODY), 'the delivered report carries the reference only, never the body', '')
const secondSidekickRequest = sidekickRequests[1]
check(sidekickRequests.length === 2, 'the two batches ran exactly two Sidekick activations', String(sidekickRequests.length))
check(secondSidekickRequest !== undefined && secondSidekickRequest.text.includes(CONTINUATION_BODY), 'the second batch Sidekick request carries the continuation body', '')
check(sidekickRequests[0] !== undefined && secondSidekickRequest !== undefined && sidekickRequests[0].sessionId !== secondSidekickRequest.sessionId, 'the two batches run in two different Sidekick native Sessions', JSON.stringify([sidekickRequests[0]?.sessionId, secondSidekickRequest?.sessionId]))
check(sidekickRequests.every((record) => record.reasoningEffort === 'high'), 'every Sidekick request carried the configured reasoning effort', JSON.stringify(sidekickRequests.map((record) => record.reasoningEffort)))

const LEAD = String(firstLead?.sessionId ?? '')
const leadSession = sessions.find((session) => session.id === LEAD)
check(leadSession !== undefined, 'the browser-created Fusion Lead Session is persisted')
check(leadSession?.events.find((event) => event.type === 'session')?.agentPreset === 'fusion', 'the browser-created Lead Session records the Fusion preset')
const sidekickSessions = sessions.filter((session) => session.id.startsWith('fusion-sidekick-'))
check(sidekickSessions.length === 2, 'each batch created its own Sidekick Session', String(sidekickSessions.length))
check(sidekickSessions.every((session) => session.events.find((event) => event.type === 'session')?.parentSession === LEAD), 'both Sidekick Sessions record the browser-created Lead as parent')

// ------------------------------------------------------------------ database
const primaryTag = scopeTagOf(LEAD)
const database = new DatabaseSync(DATABASE, { readOnly: true })
try {
  const rows = (sql, ...params) => database.prepare(sql).all(...params)
  const batches = rows('SELECT * FROM batches WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
  check(batches.length === 2 && batches.every((batch) => batch.status === 'accepted'), 'both batches were accepted and are terminal', JSON.stringify(batches.map((batch) => batch.status)))
  const tasks = rows('SELECT * FROM user_tasks WHERE lead_session_id = ?', LEAD)
  check(tasks.length === 1 && tasks[0].status === 'accepted', 'the user task was completed by the Lead', JSON.stringify(tasks.map((task) => task.status)))
  const activations = rows('SELECT * FROM activation_intents WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
  check(activations.length === 2 && new Set(activations.map((activation) => activation.native_session_id)).size === 2, 'two Activations ran in two different Sidekick native Sessions')
  check(JSON.stringify(activations.map((activation) => activation.strategy)) === JSON.stringify(['fresh', 'continue']), 'the second Activation is the continue strategy', JSON.stringify(activations.map((activation) => activation.strategy)))
  const continuations = rows('SELECT * FROM continuations WHERE lead_session_id = ?', LEAD)
  check(continuations.length === 1 && continuations[0]?.state === 'valid' && continuations[0]?.version === 1, 'the continuation row is valid version 1', JSON.stringify(continuations.map((continuation) => ({ state: continuation.state, version: continuation.version }))))
  const contexts = rows('SELECT * FROM activation_contexts WHERE lead_session_id = ?', LEAD)
  const continueContext = contexts.find((context) => context.effective_strategy === 'continue')
  check(contexts.length === 2 && continueContext !== undefined, 'the continue Activation has an activation-context row with effective strategy continue', JSON.stringify(contexts.map((context) => context.effective_strategy)))
  check(continueContext !== undefined && continueContext.requested_strategy === 'continue' && continueContext.continuation_version === 1, 'the continue snapshot records requested continue at continuation version 1')
  const communications = rows('SELECT * FROM communications WHERE lead_session_id = ?', LEAD)
  check(communications.length === 1 && communications[0]?.scope_tag === primaryTag && communications[0]?.scope_tag.length === 12, 'the communication carries the 12-character Lead scope tag', String(communications[0]?.scope_tag))
  const evidenceRows = rows('SELECT * FROM tool_evidence WHERE lead_session_id = ?', LEAD)
  const writeEvidence = evidenceRows.find((record) => record.category === 'work' && record.tool_name === 'write')
  check(writeEvidence !== undefined && String(writeEvidence.arguments_json).includes('m4-fixture.txt'), 'a real work tool call is indexed with its real arguments payload')
  const handoffs = rows('SELECT * FROM handoffs WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
  check(JSON.stringify(handoffs.map((handoff) => handoff.kind)) === JSON.stringify(['delegate', 'complete', 'delegate', 'complete']), 'the durable handoff timeline matches the chain', JSON.stringify(handoffs.map((handoff) => handoff.kind)))
  check(handoffs[2]?.requested_strategy === 'continue' && handoffs[2]?.effective_strategy === 'continue', 'the second delegation resolved the continuation as continue')
  const effects = rows('SELECT * FROM effects WHERE lead_session_id = ?', LEAD)
  check(effects.length > 0 && effects.every((effect) => effect.state === 'confirmed'), 'every native effect has a confirming receipt', JSON.stringify(effects.map((effect) => effect.state)))
} finally {
  database.close()
}

// --------------------------------------------------------- client and refresh
const consoleLog = existsSync(join(EVIDENCE, 'console.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'console.json'), 'utf8')) : { lines: [] }
check(consoleLog.lines.some((line) => line.includes('[dsh-fusion-mode] client module loaded')), "the plugin's client module executes in the browser graph")
for (const shot of ['01-client-loaded.png', '02-fusion-mode-selected.png', '03-continuation-chain.png', '05-after-refresh.png']) {
  check(existsSync(join(EVIDENCE, shot)), 'browser screenshot ' + shot + ' captured')
}
const refresh = existsSync(join(EVIDENCE, 'refresh.json')) ? JSON.parse(readFileSync(join(EVIDENCE, 'refresh.json'), 'utf8')) : { captureBefore: -1, captureAfter: -1 }
check(refresh.captureAfter === refresh.captureBefore, 'a page refresh issues no model request', String(refresh.captureBefore) + ' -> ' + String(refresh.captureAfter))
const sessionsAfterRefresh = readSessions(HOME).length
check(sessionsAfterRefresh === sessions.length, 'a page refresh creates no Agent or Session', String(sessions.length) + ' -> ' + String(sessionsAfterRefresh))

const dump = await runDsh(['--patch', overlayPath, '--profile', PROFILE, '--dump-config'])
for (const preset of ['preset-standard', 'preset-ptc', 'preset-minimal', 'dsh-fusion-mode-mode', 'dsh-fusion-mode-client']) {
  check(dump.output.includes('id: ' + preset), 'the composed profile still carries ' + preset)
}

// ------------------------------------------------------------------- evidence
writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map((record) => JSON.stringify(record)).join('\n') + (capture.length > 0 ? '\n' : ''))
writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map((session) => ({
  id: session.id,
  header: session.events.find((event) => event.type === 'session'),
  turns: session.events.filter((event) => event.type === 'turn/start').length,
  ptcDispatches: session.events.filter((event) => event.type === 'tool/ptc-dispatch').map((event) => event.data),
  fusionHandoffs: session.events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length,
})), null, 2) + '\n')
writeFileSync(join(EVIDENCE, 'standard-probe.json'), JSON.stringify(standardProbe, null, 2) + '\n')
cpSync(logPath, join(EVIDENCE, 'web.log'))
writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ url: url.replace(/token=.*/u, 'token=…'), failures, passed: failures.length === 0 }, null, 2) + '\n')

console.log(failures.length === 0
  ? '\n[E3] all checks passed; evidence in ' + EVIDENCE
  : '\n[E3] ' + String(failures.length) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
