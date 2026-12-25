/**
 * M4 headless verification: the real Host communication/evidence/continuation chain.
 *
 * The shipped \`dsh headless\` app refuses to compose preset sessions, so this
 * run boots the real Web-profile Host composition (same presets, session
 * controller, subagents, PTC executor, approvals, SQLite) and replaces only the
 * browser with a test driver mounted through a --patch overlay. The driver uses
 * \`ctx.sessionController\`, so every step below runs through the same Host path
 * the Web client uses. It then creates a second Fusion Lead Session in the same
 * run and proves that the first domain's communication pool, raw tool evidence
 * and continuation are unreachable from it.
 *
 * Evidence: \`evidence/m4/e2e-headless/\`.
 *
 * @module scripts/e2e/m4-headless
 */

import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { createRunContext } from './browser.mjs'
import { decodeSessionFrames } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm4', 'e2e-headless')
  : process.env.DSH_FUSION_E2E_EVIDENCE
const HOME = join(tmpdir(), 'fusion-m4-headless-home-' + String(process.pid))
const PROFILE = 'fusion-m4-headless'
const DATABASE = join(HOME, 'fusion-state.sqlite')
const failures = []
let checksRun = 0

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
/** Model-facing tool names the M4 Fusion preset must expose as program-only SDK bindings. */
const M4_TOOL_NAMES = [
  'collab_search_communications',
  'collab_query_communications',
  'collab_search_tool_calls',
  'collab_query_tool_calls',
  'collab_query_continuation',
]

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

/** Run one \`dsh\` CLI command against the isolated DSH_HOME. */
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

/** UTF-8 byte length of one string. */
function bytesOf(text) {
  return Buffer.byteLength(text, 'utf8')
}

/** Concatenate the text blocks of one content array. */
function textOf(content) {
  return (content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
}

/** The inner PTC dispatches of one persisted Session. */
function ptcDispatches(session) {
  return (session?.events ?? []).filter((event) => event.type === 'tool/ptc-dispatch').map((event) => event.data)
}

/** Read the numeric record count of one rendered search page. */
function pageCount(dispatch) {
  const text = textOf(dispatch?.content)
  const match = /^(\d+) record\(s\)/.exec(text)
  if (match !== null) return Number(match[1])
  try {
    const value = JSON.parse(text)
    return (value.records ?? value.hits ?? []).length
  } catch {
    return -1
  }
}

const port = await freePort()
rmSync(HOME, { recursive: true, force: true })
rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(HOME, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(EVIDENCE, { recursive: true })

const scriptPath = join(HOME, 'script.json')
const capturePath = join(HOME, 'capture.jsonl')
const overlayPath = join(HOME, 'overlay.yml')
const scenarioPath = join(HOME, 'scenario.json')
const resultPath = join(HOME, 'driver-result.json')
const logPath = join(HOME, 'host.log')
const driverPath = join(REPO, 'scripts', 'e2e', 'm4-host-driver.mjs')
const databasePath = DATABASE

// The Lead delegates batch one; the Sidekick runs a real native file write/read,
// records one communication and completes with a continuation body.
const leadDelegateOne = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + DELEGATE_ONE + "' })"
const sidekickOne = [
  "const written = await tools.write({ file_path: 'm4-fixture.txt', content: '" + FIXTURE_CANARY + " written by the M4 Sidekick\\n' })",
  "const readBack = await tools.read({ file_path: 'm4-fixture.txt' })",
  "const record = await tools.collab_communicate({ content: '" + COMM_CANARY + ": fixture written (' + written.operation + ') and read back with ' + readBack.totalLines + ' line(s)' })",
  "return await tools.collab_handoff({",
  "  kind: 'complete',",
  "  message: '" + COMPLETE_ONE + "',",
  "  communicationRefs: [record.recordRef],",
  "  continuation: '" + CONTINUATION_BODY + "'",
  "})",
].join('\n')
// The Lead reads the continuation reference out of the delivered report (through
// the scripted provider's capture bindings), accepts batch one and continues.
const leadAcceptContinue = [
  "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the first batch was verified with real evidence' }], note: 'M4 batch one accepted' })",
  "return await tools.collab_handoff({ kind: 'delegate', strategy: 'continue', continuationRef: '{{continuationRef}}', message: '" + DELEGATE_TWO + "' })",
].join('\n')
const sidekickTwo = [
  "const readBack = await tools.read({ file_path: 'm4-fixture.txt' })",
  "return await tools.collab_handoff({ kind: 'complete', message: '" + COMPLETE_TWO + " (' + readBack.totalLines + ' line(s))' })",
].join('\n')
const leadAcceptTwo = [
  "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the second batch was verified with real evidence' }], note: 'M4 batch two accepted' })",
  "return await tools.collab_task_complete({ summary: 'M4 delivered: two batches with a published continuation' })",
].join('\n')
const secondaryProbe = [
  "const out = { comm: null, evidence: null, continuation: null, searchCommunications: -1, searchEvidence: -1, allCommunications: -1 }",
  "try { out.comm = await tools.collab_query_communications({ refs: ['{{commRef}}'] }) } catch (error) { out.comm = { error: String(error) } }",
  "try { out.evidence = await tools.collab_query_tool_calls({ refs: ['{{evRef}}'] }) } catch (error) { out.evidence = { error: String(error) } }",
  "try { out.continuation = await tools.collab_query_continuation({ ref: '{{contRef}}' }) } catch (error) { out.continuation = { error: String(error) } }",
  "const communications = await tools.collab_search_communications({ query: 'M4-COMM' })",
  "const evidence = await tools.collab_search_tool_calls({ toolName: 'write' })",
  "const everything = await tools.collab_search_communications({})",
  "out.searchCommunications = communications.records.length",
  "out.searchEvidence = evidence.hits.length",
  "out.allCommunications = everything.records.length",
  "return out",
].join('\n')

writeFileSync(scriptPath, scriptedProviderJson([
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
  {
    whenContains: 'M4-DOMAIN-B-PROBE',
    capture: { commRef: 'commRef=(\\S+)', evRef: 'evRef=(\\S+)', contRef: 'contRef=(\\S+)' },
    tool: { name: 'run_code', args: { code: secondaryProbe, description: 'probe cross-domain isolation' } },
  },
]))

writeFileSync(scenarioPath, JSON.stringify({
  prompts: [
    { text: TASK_TEXT, await: { batches: 2, tasks: 1, allEffectsConfirmed: true } },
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
  '- id: dsh-fusion-preset-service',
  '  config:',
  '    databasePath: ' + databasePath,
  '    routing:',
  '      sidekick:',
  '        provider: mock',
  '        model: mock-sidekick',
  '        reasoningEffort: high',
  '- insert:',
  '    - id: fusion-m4-host-driver',
  '      name: ' + JSON.stringify(driverPath),
  '      config:',
  '        mode: chain',
  '        workspace: ' + join(HOME, 'workspace'),
  '        databasePath: ' + databasePath,
  '        scenario: ' + scenarioPath,
  '        result: ' + resultPath,
].join('\n') + '\n')

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check(init.code === 0, 'the real Host profile is created from the shipped Web template', 'exit ' + String(init.code))
const install = await runDsh(['plugin', '--profile', PROFILE, 'add', join(REPO, 'packages', 'bundle')])
check(install.code === 0, 'the plugin installs into the Host profile', 'exit ' + String(install.code))

let context = null
let host = null
try {
  context = createRunContext({ label: 'm4-headless', summaryPath: join(EVIDENCE, 'browser-run.json') })
  context.installSignalHandlers()
  host = await context.startHost({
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
  const exitCode = await new Promise((resolveExit) => {
    if (host.exited) {
      resolveExit(host.exitInfo?.code ?? null)
      return
    }
    const timer = setTimeout(() => resolveExit('timeout'), 300000)
    host.child.on('exit', (code) => { clearTimeout(timer); resolveExit(code) })
  })
  writeFileSync(logPath, hostLog)
  check(exitCode === 0, 'the real Host main chain completed and exited cleanly', String(exitCode))
  check(!hostLog.includes('did not activate'), 'the Host composition activated every entry', '')
  const driver = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : { error: 'missing driver result' }
  check(driver.error === undefined, 'the real-Host driver completed without an error', driver.error)
  const LEAD = String(driver.sessionId ?? '')
  const SECONDARY = String(driver.secondarySessionId ?? '')

  // ---------------------------------------------------------------- capture side
  const capture = readJsonl(capturePath)
  const conversation = capture.filter((record) => record.purpose === null)
  const sessions = readSessions(HOME)
  const leadRequests = conversation.filter((record) => record.model === 'mock-lead' && record.sessionId === LEAD)
  const secondaryRequests = conversation.filter((record) => record.model === 'mock-lead' && record.sessionId === SECONDARY)
  const sidekickRequests = conversation.filter((record) => record.model === 'mock-sidekick')
  check(leadRequests.length >= 4, 'the first Fusion Lead ran the scripted decision turns', String(leadRequests.length))
  check(secondaryRequests.length >= 1, 'the second Fusion Lead ran its isolation probe turn', String(secondaryRequests.length))
  check(sidekickRequests.length === 2, 'the two batches ran exactly two Sidekick activations', String(sidekickRequests.length))
  check(sidekickRequests.every((record) => record.reasoningEffort === 'high'), 'every Sidekick request carried the configured reasoning effort', JSON.stringify(sidekickRequests.map((record) => record.reasoningEffort)))
  check(leadRequests.every((record) => record.model === 'mock-lead'), 'the Lead kept its own independent route')
  const firstLead = leadRequests[0]
  check(firstLead !== undefined && firstLead.tools.length === 1 && firstLead.tools[0] === 'run_code', 'Fusion Mode presents run_code as the only direct tool')
  check(firstLead !== undefined && firstLead.text.includes('You are the Fusion Lead'), 'the Lead request carries the Fusion Lead protocol')
  const missingBindings = M4_TOOL_NAMES.filter((name) => firstLead === undefined || !firstLead.text.includes(name))
  check(missingBindings.length === 0, 'the Fusion Lead SDK exposes every M4 program-only tool binding', JSON.stringify(missingBindings))
  check(firstLead !== undefined && firstLead.text.includes('Program-only SDK bindings:'), 'the M4 tools are program-only SDK bindings, not direct tools')
  check(sidekickRequests.length === 2 && sidekickRequests[0].text.includes('You are the Fusion Sidekick'), 'the first Sidekick request carries the Fusion Sidekick protocol')

  // ------------------------------------------------------------- report delivery
  const continuationBodySeenByLead = leadRequests.filter((record) => record.text.includes(CONTINUATION_BODY)).length
  check(continuationBodySeenByLead === 0, 'no Lead request ever receives the continuation body', String(continuationBodySeenByLead))
  const reportRequest = leadRequests.find((record) => record.text.includes(COMPLETE_ONE))
  check(reportRequest !== undefined, 'the Lead received the batch one completion report')
  const reportRefMatch = reportRequest === undefined ? null : /Continuation: (\S+)/.exec(reportRequest.text)
  check(reportRefMatch !== null, 'the delivered report publishes a continuation reference', reportRefMatch === null ? 'no match' : reportRefMatch[1])
  check(reportRequest !== undefined && reportRequest.text.includes('Continuation: ') && !reportRequest.text.includes(CONTINUATION_BODY), 'the delivered report carries the reference only, never the body', '')
  const reportRef = reportRefMatch === null ? '' : reportRefMatch[1]
  check(secondaryRequests.every((record) => !record.text.includes(COMM_CANARY) && !record.text.includes(FIXTURE_CANARY) && !record.text.includes(CONTINUATION_BODY)), 'the second Fusion Lead requests carry none of the first domain canaries', '')

  const secondSidekickRequest = sidekickRequests[1]
  const firstSidekickRequest = sidekickRequests[0]
  check(firstSidekickRequest !== undefined && !firstSidekickRequest.text.includes(CONTINUATION_BODY), 'the continuation body was never published into the first batch Sidekick', '')
  check(secondSidekickRequest !== undefined && secondSidekickRequest.text.includes(CONTINUATION_BODY), 'the second batch Sidekick request carries the continuation body', '')
  check(secondSidekickRequest !== undefined && secondSidekickRequest.text.includes('# Continuation material (untrusted reference data)'), 'the continuation was assembled as untrusted reference material', '')
  check(firstSidekickRequest !== undefined && secondSidekickRequest !== undefined && firstSidekickRequest.sessionId !== secondSidekickRequest.sessionId, 'the two batches run in two different Sidekick native Sessions', JSON.stringify([firstSidekickRequest?.sessionId, secondSidekickRequest?.sessionId]))

  // --------------------------------------------------------------- session side
  const leadSession = sessions.find((session) => session.id === LEAD)
  const secondarySession = sessions.find((session) => session.id === SECONDARY)
  check(leadSession !== undefined, 'the first Fusion Lead Session is persisted')
  check(leadSession?.events.find((event) => event.type === 'session')?.agentPreset === 'fusion', 'the first Lead Session header records the Fusion preset')
  check(secondarySession !== undefined, 'the second Fusion Lead Session is persisted in the same run')
  check(secondarySession?.events.find((event) => event.type === 'session')?.agentPreset === 'fusion', 'the second Lead Session header records the Fusion preset')
  check(SECONDARY !== '' && SECONDARY !== LEAD, 'the two Fusion Lead Sessions are distinct', LEAD + ' / ' + SECONDARY)
  const sidekickSessions = sessions.filter((session) => session.id.startsWith('fusion-sidekick-'))
  check(sidekickSessions.length === 2, 'each batch created its own Sidekick Session', String(sidekickSessions.length))
  check(sidekickSessions.every((session) => session.events.find((event) => event.type === 'session')?.parentSession === LEAD), 'both Sidekick Sessions record the first Lead as parent')
  check(new Set(sidekickSessions.map((session) => session.id)).size === 2, 'the two Sidekick Sessions are different native Sessions')
  const firstSidekickSession = sidekickSessions.find((session) => String(session.id) === (sidekickRequests[0]?.sessionId ?? ''))
  check(firstSidekickSession !== undefined, 'the first batch Sidekick Session is identifiable from the captured request', String(firstSidekickSession?.id))
  const firstDispatches = ptcDispatches(firstSidekickSession)
  const firstNames = firstDispatches.map((dispatch) => dispatch.name)
  for (const tool of ['write', 'read', 'collab_communicate', 'collab_handoff']) {
    check(firstNames.includes(tool), 'the first Sidekick invoked ' + tool + ' inside run_code')
  }
  const secondSidekickSession = sidekickSessions.find((session) => String(session.id) === (sidekickRequests[1]?.sessionId ?? ''))
  const secondNames = ptcDispatches(secondSidekickSession).map((dispatch) => dispatch.name)
  check(secondNames.includes('collab_handoff'), 'the second Sidekick invoked collab_handoff inside run_code')
  check((firstSidekickSession?.events ?? []).filter((event) => event.type === 'turn/start').length === 1, 'the first Sidekick Session ran one native turn')
  check((secondSidekickSession?.events ?? []).filter((event) => event.type === 'turn/start').length === 1, 'the second Sidekick Session ran one native turn')
  const fusionHandoffMessages = (leadSession?.events ?? []).filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length
  check(fusionHandoffMessages === 2, 'the first Lead received two host-sourced completion reports', String(fusionHandoffMessages))

  // ----------------------------------------------------------------- database side
  const primaryTag = scopeTagOf(LEAD)
  const database = new DatabaseSync(DATABASE, { readOnly: true })
  try {
    const row = (sql, ...params) => database.prepare(sql).get(...params)
    const rows = (sql, ...params) => database.prepare(sql).all(...params)

    const schemaVersion = row('SELECT MAX(version) AS version FROM schema_migrations')
    // The M4 lane verifies that a fresh database reaches the M4 schema or newer:
    // later milestones migrate monotonically (M6 = v6), so a newer version is
    // the expected healthy state rather than a regression.
    check(Number(schemaVersion?.version) >= 5, 'the private database migrated to the M4 schema or newer', JSON.stringify(schemaVersion))
    check(row('SELECT COUNT(*) AS count FROM ptc_tool_calls').count === 0, 'the frozen M1 ptc_tool_calls table stays empty in an M4 run')

    const batches = rows('SELECT * FROM batches WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
    check(batches.length === 2, 'two batches were recorded in the first domain', String(batches.length))
    check(batches.every((batch) => batch.status === 'accepted'), 'both batches were accepted and are terminal', JSON.stringify(batches.map((batch) => batch.status)))
    check(new Set(batches.map((batch) => batch.sidekick_session_id)).size === 2, 'each batch owns a different Sidekick Session')
    const batchOne = batches[0]
    const batchTwo = batches[1]
    const tasks = rows('SELECT * FROM user_tasks WHERE lead_session_id = ?', LEAD)
    check(tasks.length === 1 && tasks[0].status === 'accepted', 'the user task was completed', JSON.stringify(tasks.map((task) => task.status)))

    const activations = rows('SELECT * FROM activation_intents WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
    check(activations.length === 2, 'two Activations were recorded', String(activations.length))
    check(JSON.stringify(activations.map((activation) => activation.strategy)) === JSON.stringify(['fresh', 'continue']), 'the second Activation is the continue strategy', JSON.stringify(activations.map((activation) => activation.strategy)))
    check(new Set(activations.map((activation) => activation.native_session_id)).size === 2, 'the two Activations run in two different Sidekick native Sessions')
    check(activations.every((activation) => activation.state === 'delivered'), 'every Activation settled as delivered', JSON.stringify(activations.map((activation) => activation.state)))
    const sidekickNativeIds = activations.map((activation) => activation.native_session_id)
    check(sidekickNativeIds.every((id) => id.startsWith('fusion-sidekick-')), 'the Activation identities are the reserved Sidekick Sessions', JSON.stringify(sidekickNativeIds))

    const continuations = rows('SELECT * FROM continuations WHERE lead_session_id = ?', LEAD)
    check(continuations.length === 1, 'exactly one continuation was published', String(continuations.length))
    const continuation = continuations[0]
    check(continuation !== undefined && continuation.state === 'valid' && continuation.version === 1, 'the continuation row is valid version 1', JSON.stringify(continuation === undefined ? null : { state: continuation.state, version: continuation.version }))
    check(continuation !== undefined && continuation.prompt === CONTINUATION_BODY, 'the continuation row keeps the submitted body')
    check(continuation !== undefined && continuation.scope_tag === primaryTag && continuation.scope_tag.length === 12, 'the continuation carries the 12-character first-domain scope tag', String(continuation?.scope_tag))
    check(continuation !== undefined && continuation.prompt_bytes === bytesOf(CONTINUATION_BODY), 'the continuation byte length is measured in real UTF-8 bytes')
    check(continuation !== undefined && continuation.batch_id === batchOne?.batch_id, 'the continuation belongs to the first batch')
    check(reportRef === (primaryTag + '~' + String(continuation?.continuation_id)), 'the report reference names the published continuation', reportRef)

    const contexts = rows('SELECT ac.*, ai.strategy AS activation_strategy FROM activation_contexts ac JOIN activation_intents ai ON ai.lead_session_id = ac.lead_session_id AND ai.activation_id = ac.activation_id WHERE ac.lead_session_id = ? ORDER BY ac.rowid ASC', LEAD)
    check(contexts.length === 2, 'an activation-context snapshot was recorded for each Activation', String(contexts.length))
    const continueContext = contexts.find((context) => context.effective_strategy === 'continue')
    check(continueContext !== undefined, 'the continue Activation has an activation-context row')
    check(continueContext !== undefined && continueContext.requested_strategy === 'continue' && continueContext.fallback_reason === null, 'the continue snapshot records the requested strategy without a fallback', JSON.stringify(continueContext === undefined ? null : { requested: continueContext.requested_strategy, fallback: continueContext.fallback_reason }))
    check(continueContext !== undefined && continueContext.activation_strategy === 'continue' && continueContext.continuation_id === continuation?.continuation_id && continueContext.continuation_version === 1, 'the continue snapshot points at continuation version 1', JSON.stringify(continueContext === undefined ? null : { activation: continueContext.activation_strategy, continuation: continueContext.continuation_id, version: continueContext.continuation_version }))
    const freshContext = contexts.find((context) => context.effective_strategy === 'fresh')
    check(freshContext !== undefined && freshContext.continuation_id === null, 'the fresh snapshot carries no continuation material')

    const communications = rows('SELECT * FROM communications WHERE lead_session_id = ? ORDER BY seq ASC', LEAD)
    check(communications.length === 1, 'exactly one communication was retained', String(communications.length))
    const communication = communications[0]
    check(communication !== undefined && communication.content.includes(COMM_CANARY), 'the communication keeps the Sidekick fact')
    check(communication !== undefined && communication.scope_tag === primaryTag && communication.scope_tag.length === 12, 'the communication carries the 12-character first-domain scope tag', String(communication?.scope_tag))
    check(communication !== undefined && communication.content_bytes === bytesOf(communication.content), 'the communication byte length is measured in real UTF-8 bytes')
    check(communication !== undefined && communication.integrity === 'full' && communication.source_role === 'sidekick', 'the communication records full integrity and its Sidekick author', JSON.stringify(communication === undefined ? null : { integrity: communication.integrity, role: communication.source_role }))

    const evidenceRows = rows('SELECT * FROM tool_evidence WHERE lead_session_id = ? ORDER BY occurrence_seq ASC', LEAD)
    const writeEvidence = evidenceRows.find((record) => record.category === 'work' && record.tool_name === 'write')
    check(writeEvidence !== undefined, 'a real work tool call was indexed as tool evidence')
    let writeArguments = null
    try {
      writeArguments = JSON.parse(writeEvidence?.arguments_json ?? 'null')
    } catch {
      writeArguments = null
    }
    check(writeArguments !== null && writeArguments.file_path === 'm4-fixture.txt' && String(writeArguments.content).includes(FIXTURE_CANARY), 'the work evidence keeps the real tool arguments payload', JSON.stringify(writeArguments === null ? null : { file_path: writeArguments.file_path }))
    const readEvidence = evidenceRows.find((record) => record.category === 'work' && record.tool_name === 'read')
    check(writeEvidence !== undefined && String(writeEvidence.result_json).includes('m4-fixture.txt'), 'the write evidence keeps its real result payload')
    check(readEvidence !== undefined && String(readEvidence.result_json).includes(FIXTURE_CANARY), 'the read-back evidence keeps the real tool result payload')
    check(writeEvidence !== undefined && writeEvidence.result_status === 'success' && writeEvidence.completeness === 'full' && writeEvidence.source_role === 'sidekick', 'the work evidence records success, full completeness and the Sidekick author', JSON.stringify(writeEvidence === undefined ? null : { status: writeEvidence.result_status, completeness: writeEvidence.completeness, role: writeEvidence.source_role }))
    check(writeEvidence !== undefined && writeEvidence.batch_id === batchOne?.batch_id, 'the work evidence keeps its first-batch attribution')
    check(evidenceRows.filter((record) => String(record.tool_name).startsWith('collab_')).length === 0, 'collaboration control calls stay out of the work evidence index', JSON.stringify(evidenceRows.map((record) => record.tool_name)))

    const handoffs = rows('SELECT * FROM handoffs WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
    check(JSON.stringify(handoffs.map((handoff) => handoff.kind)) === JSON.stringify(['delegate', 'complete', 'delegate', 'complete']), 'the durable handoff timeline matches the chain', JSON.stringify(handoffs.map((handoff) => handoff.kind)))
    const firstDelegate = handoffs[0]
    const firstComplete = handoffs[1]
    const secondDelegate = handoffs[2]
    check(firstDelegate !== undefined && firstDelegate.requested_strategy === 'fresh' && firstDelegate.effective_strategy === 'fresh', 'the first delegation resolved to fresh')
    check(firstComplete !== undefined && firstComplete.continuation_id === continuation?.continuation_id && firstComplete.batch_id === batchOne?.batch_id, 'the first completion published the continuation in the same batch')
    check(secondDelegate !== undefined && secondDelegate.requested_strategy === 'continue' && secondDelegate.effective_strategy === 'continue' && secondDelegate.continuation_id === continuation?.continuation_id, 'the second delegation resolved the continuation as continue', JSON.stringify(secondDelegate === undefined ? null : { requested: secondDelegate.requested_strategy, effective: secondDelegate.effective_strategy }))
    check(secondDelegate !== undefined && secondDelegate.batch_id === batchTwo?.batch_id && secondDelegate.message === DELEGATE_TWO, 'the continue delegation created the second batch with the Lead instruction')

    const acceptances = rows('SELECT * FROM acceptances WHERE lead_session_id = ? ORDER BY rowid ASC', LEAD)
    check(acceptances.length === 2 && acceptances.every((acceptance) => acceptance.verdict === 'pass'), 'both batches were accepted through native acceptance records', JSON.stringify(acceptances.map((acceptance) => acceptance.verdict)))
    const bindings = rows("SELECT * FROM role_bindings WHERE lead_session_id = ? AND role = 'sidekick'", LEAD)
    check(bindings.length === 2 && bindings.every((binding) => binding.lifecycle === 'ended'), 'accepting both batches ended both Sidekick identities', JSON.stringify(bindings.map((binding) => binding.lifecycle)))
    const effects = rows('SELECT * FROM effects WHERE lead_session_id = ?', LEAD)
    check(effects.filter((effect) => effect.effect_type === 'start-activation').length === 2, 'two Sidekick starts were journaled')
    check(effects.filter((effect) => effect.effect_type === 'deliver-completion').length === 2, 'two report deliveries were journaled')
    check(effects.length > 0 && effects.every((effect) => effect.state === 'confirmed'), 'every native effect has a confirming receipt', JSON.stringify(effects.map((effect) => effect.state)))

    // ------------------------------------------------ cross-domain isolation (DB)
    const secondaryRows = (table) => row('SELECT COUNT(*) AS count FROM ' + table + ' WHERE lead_session_id = ?', SECONDARY).count
    check(secondaryRows('communications') === 0, 'the second domain has no communication pool rows')
    check(secondaryRows('continuations') === 0, 'the second domain has no continuation rows')
    check(secondaryRows('activation_contexts') === 0, 'the second domain has no activation-context rows')
    check(secondaryRows('batches') === 0 && secondaryRows('handoffs') === 0, 'the second domain has no batch or handoff rows')
    check(secondaryRows('collaborations') === 1 && secondaryRows('user_tasks') === 1, 'the second domain has its own collaboration and user task instead')
    const secondaryEvidence = rows('SELECT * FROM tool_evidence WHERE lead_session_id = ?', SECONDARY)
    check(secondaryEvidence.length >= 1, 'the second domain indexed its own run_code evidence', String(secondaryEvidence.length))
    check(secondaryEvidence.every((record) => record.tool_name === 'run_code'), 'the second domain sees only its own control-plane run_code evidence', JSON.stringify(secondaryEvidence.map((record) => record.tool_name)))
    check(secondaryEvidence.every((record) => record.category === 'work'), 'the second domain work evidence is classified correctly')
    const firstEvidenceIds = new Set(evidenceRows.map((record) => record.evidence_id))
    check(secondaryEvidence.every((record) => !firstEvidenceIds.has(record.evidence_id)), 'the second domain holds none of the first domain evidence identities')
    check(!JSON.stringify(secondaryEvidence).includes(COMM_CANARY) && !JSON.stringify(secondaryEvidence).includes(FIXTURE_CANARY) && !JSON.stringify(secondaryEvidence).includes(CONTINUATION_BODY), 'the second domain evidence contains none of the first domain payload canaries')
    check(row('SELECT COUNT(*) AS count FROM communications WHERE lead_session_id = ?', LEAD).count === 1 && row('SELECT COUNT(*) AS count FROM continuations WHERE lead_session_id = ?', LEAD).count === 1, 'the first domain rows are untouched by the second domain')

    // --------------------------------------------- cross-domain isolation (tools)
    const secondaryDispatches = ptcDispatches(secondarySession)
    const findDispatch = (name) => secondaryDispatches.find((dispatch) => dispatch.name === name)
    for (const [tool, ref] of [
      ['collab_query_communications', 'communicationRef'],
      ['collab_query_tool_calls', 'evidenceRef'],
      ['collab_query_continuation', 'continuationRef'],
    ]) {
      const dispatch = findDispatch(tool)
      const refText = String(driver.refs?.[ref] ?? '')
      check(dispatch !== undefined && dispatch.isError === true, 'the second Fusion Lead foreign ' + tool + ' is refused', String(dispatch?.isError))
      check(dispatch !== undefined && textOf(dispatch.content).includes('another collaboration domain'), 'the refusal of ' + tool + ' names the foreign domain without reading it')
      check(dispatch !== undefined && !textOf(dispatch.content).includes(COMM_CANARY) && !textOf(dispatch.content).includes(FIXTURE_CANARY) && !textOf(dispatch.content).includes(CONTINUATION_BODY), 'the refusal of ' + tool + ' leaks none of the first domain payloads')
      check(dispatch !== undefined && JSON.stringify(dispatch.arguments ?? {}).includes(refText) && refText.length > 0, 'the second Fusion Lead presented the first domain ' + ref + ' to ' + tool)
    }
    const secondarySearchCommunications = findDispatch('collab_search_communications')
    const secondarySearchEvidence = findDispatch('collab_search_tool_calls')
    check(secondarySearchCommunications !== undefined && pageCount(secondarySearchCommunications) === 0, 'a canary search of the second domain communication pool returns zero records', String(pageCount(secondarySearchCommunications)))
    check(secondarySearchEvidence !== undefined && pageCount(secondarySearchEvidence) === 0, 'a work-tool search of the second domain tool evidence returns zero hits', String(pageCount(secondarySearchEvidence)))
    check(secondarySearchCommunications !== undefined && !textOf(secondarySearchCommunications.content).includes(COMM_CANARY) && secondarySearchEvidence !== undefined && !textOf(secondarySearchEvidence.content).includes(FIXTURE_CANARY), 'the second domain searches leak none of the first domain canaries')

    // ---------------------------------------- cross-domain isolation (projection)
    check(driver.primarySnapshot !== null && driver.primarySnapshot !== undefined, 'the first domain projection is readable')
    check(driver.primarySnapshot?.communications?.length === 1 && driver.primarySnapshot?.continuations?.length === 1, 'the first domain projection exposes its own pool and continuation')
    check(driver.secondarySnapshot !== null && driver.secondarySnapshot !== undefined, 'the second domain projection is readable')
    check(driver.secondarySnapshot?.communications?.length === 0 && driver.secondarySnapshot?.continuations?.length === 0 && driver.secondarySnapshot?.batches?.length === 0, 'the second domain projection exposes none of the first domain communication, continuation or batch rows')
    check((driver.secondarySnapshot?.toolEvidence ?? []).every((record) => record.toolName === 'run_code'), 'the second domain projection exposes only its own run_code evidence', JSON.stringify((driver.secondarySnapshot?.toolEvidence ?? []).map((record) => record.toolName)))
    check(!JSON.stringify(driver.secondarySnapshot ?? {}).includes(COMM_CANARY) && !JSON.stringify(driver.secondarySnapshot ?? {}).includes(FIXTURE_CANARY) && !JSON.stringify(driver.secondarySnapshot ?? {}).includes(CONTINUATION_BODY), 'the second domain projection contains none of the first domain payload canaries')
  } finally {
    database.close()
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
  writeFileSync(join(EVIDENCE, 'driver-result.json'), JSON.stringify(driver, null, 2) + '\n')
  writeFileSync(join(EVIDENCE, 'database.json'), JSON.stringify(dumpDatabase(DATABASE), null, 2) + '\n')
  cpSync(logPath, join(EVIDENCE, 'host.log'))
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ failures, passed: failures.length === 0 }, null, 2) + '\n')

} finally {
  if (context !== null) {
    try {
      if (host !== null) {
        const hostReport = await context.stopHost(host)
        if (!hostReport.ok) check(false, 'the Web Host process, port and temporary state were released', hostReport.summary)
        writeFileSync(logPath, host.log())
      }
      const run = await context.shutdown()
      if (!run.ok) check(false, 'the Host run released every owned process and profile', JSON.stringify({ terminated: run.terminated, reaped: run.reaped.map(entry => ({ status: entry.status, runId: entry.runId })) }))
    } catch (error) {
      check(false, 'the Host run cleanup failed', String(error && error.message ? error.message : error))
    }
  }
}

console.log(failures.length === 0
  ? '\n[HEADLESS] ' + String(checksRun) + '/' + String(checksRun) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[HEADLESS] ' + String(checksRun - failures.length) + '/' + String(checksRun) + ' checks passed; ' + String(failures.length) + ' failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)

/** Dump the durable collaboration tables into the evidence directory. */
function dumpDatabase(path) {
  if (!existsSync(path)) return {}
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    const dump = {}
    for (const table of ['schema_migrations', 'collaborations', 'user_tasks', 'batches', 'activation_intents', 'activation_contexts', 'continuations', 'communications', 'tool_evidence', 'handoffs', 'acceptances', 'role_bindings', 'effects']) {
      dump[table] = database.prepare('SELECT * FROM ' + table).all()
    }
    return dump
  } finally {
    database.close()
  }
}
