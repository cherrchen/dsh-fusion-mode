/**
 * M3 headless verification: the real Host main chain without any UI.
 *
 * The shipped `dsh headless` app refuses to compose preset sessions, so this
 * run boots the real Web-profile Host composition (same presets, session
 * controller, subagents, PTC executor, approvals, SQLite) and replaces only the
 * browser with a test driver mounted through a --patch overlay. The driver uses
 * `ctx.sessionController`, so every step below runs through the same Host path
 * the Web client uses. Evidence: `evidence/m3/e2e-headless/`.
 *
 * @module scripts/e2e/m3-headless
 */

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createRunContext } from './browser.mjs'
import { decodeSessionFrames } from './session-log.mjs'
import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const EVIDENCE = process.env.DSH_FUSION_E2E_EVIDENCE === undefined
  ? join(REPO, 'evidence', 'm3', 'e2e-headless')
  : process.env.DSH_FUSION_E2E_EVIDENCE
const HOME = join(tmpdir(), 'fusion-m3-headless-home-' + String(process.pid))
const PROFILE = 'fusion-m3-headless'
const DATABASE = join(HOME, 'fusion-state.sqlite')
const failures = []

function check(passed, label, detail) {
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
    child.stdout.on('data', chunk => { output += String(chunk) })
    child.stderr.on('data', chunk => { output += String(chunk) })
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
    return decodeSessionFrames(file)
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
      const events = readFrames(file).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      sessions.push({ id: entry, events })
    }
  }
  return sessions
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

const delegateProgram = (batch) => "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + batch + "' })\nreturn { handoff }"
const escalateProgram = "await tools.collab_communicate({ content: 'E3-ESCALATION-CANARY the fixture is stale' })\nreturn await tools.collab_handoff({ kind: 'escalate', message: 'E3-ESCALATION: replace the fixture or fix the build?' })"
const completeProgram = (message) => "return await tools.collab_handoff({ kind: 'complete', message: '" + message + "' })"
const returnProgram = "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '{{batchId}}', message: 'E3-DECISION: replace the fixture' })"
const reworkProgram = "return await tools.collab_handoff({ kind: 'rework', batchId: '{{batchId}}', message: 'E3-REWORK: the new test still fails' })"
const acceptProgram = "await tools.collab_batch_accept({ batchId: '{{batchId}}', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the delegated batch was verified with real evidence' }], note: 'E3 accepted' })\nreturn await tools.collab_task_complete({ summary: 'E3 delivered' })"

writeFileSync(scriptPath, scriptedProviderJson([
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
]))

writeFileSync(scenarioPath, JSON.stringify({
  prompts: [
    { text: 'Implement the first batch and fix the stale fixture.', await: { batches: 1, tasks: 1 } },
    { text: 'Now do the follow-up work.', await: { batches: 2, tasks: 2, allEffectsConfirmed: true } },
  ],
}, null, 2))

writeFileSync(overlayPath, [
  '- insert:',
  '    - id: fusion-scripted-llm',
  "      name: " + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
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
  '    databasePath: ' + DATABASE,
  '    routing:',
  '      sidekick:',
  '        provider: mock',
  '        model: mock-sidekick',
  '        reasoningEffort: high',
  '- insert:',
  '    - id: fusion-m3-host-driver',
  "      name: " + JSON.stringify(join(REPO, 'tests', 'fixtures', 'host-driver', 'plugin.mjs')),
  '      config:',
  '        workspace: ' + join(HOME, 'workspace'),
  '        databasePath: ' + DATABASE,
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
  context = createRunContext({ label: 'm3-headless', summaryPath: join(EVIDENCE, 'browser-run.json') })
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
    const timer = setTimeout(() => resolveExit('timeout'), 240000)
    host.child.on('exit', (code) => { clearTimeout(timer); resolveExit(code) })
  })
  writeFileSync(logPath, hostLog)
  check(exitCode === 0, 'the real Host main chain completed and exited cleanly', String(exitCode))
  check(!hostLog.includes('did not activate'), 'the Host composition activated every entry', '')
  const driver = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : { error: 'missing driver result' }
  check(driver.error === undefined && typeof driver.sessionId === 'string', 'the driver created the Fusion Lead session through sessionController', driver.error === undefined ? driver.sessionId : driver.error)
  check(driver.preset === 'fusion', 'the Lead Session runs the Fusion preset', String(driver.preset))

  const capture = readJsonl(capturePath)
  const conversation = capture.filter(record => record.purpose === null)
  const sessions = readSessions(HOME)
  const leads = conversation.filter(record => record.model === 'mock-lead')
  const sidekicks = conversation.filter(record => record.model === 'mock-sidekick')
  check(leads.length >= 6, 'the Lead ran the scripted decision turns', String(leads.length))
  check(sidekicks.length === 4, 'the two Sidekick sessions ran four activations in total', String(sidekicks.length))
  check(sidekicks.every(record => record.reasoningEffort === 'high'), 'every Sidekick request carried the configured reasoning effort', JSON.stringify(sidekicks.map(record => record.reasoningEffort)))
  check(leads.length + sidekicks.length === conversation.length, 'no request used a model other than the role routes', JSON.stringify(conversation.map(record => record.model)))
  const firstLead = leads[0]
  check(firstLead !== undefined && firstLead.tools.length === 1 && firstLead.tools[0] === 'run_code', 'Fusion Mode presents run_code as the only direct tool')
  check(firstLead !== undefined && firstLead.text.includes('You are the Fusion Lead'), 'the Lead request carries the Fusion Lead protocol')
  check(leads.every(record => record.model === 'mock-lead'), 'the Lead kept its own independent route')
  const leadSessionId = String(driver.sessionId)
  const leadSession = sessions.find(session => session.id === leadSessionId)
  check(leadSession !== undefined, 'the Lead Session is persisted')
  check(leadSession?.events.find(event => event.type === 'session')?.agentPreset === 'fusion', 'the Lead Session header records the Fusion preset')
  const sidekickSessions = sessions.filter(session => session.id.startsWith('fusion-sidekick-'))
  check(sidekickSessions.length === 2, 'each batch created its own Sidekick Session', String(sidekickSessions.length))
  check(sidekickSessions.every(session => session.events.find(event => event.type === 'session')?.parentSession === leadSessionId), 'both Sidekick Sessions record the Lead as parent')
  const firstSidekick = sidekickSessions.find(session => String(session.id) === sidekicks[0].sessionId)
  const secondSidekick = sidekickSessions.find(session => String(session.id) === sidekicks[3].sessionId)
  check(firstSidekick !== undefined && secondSidekick !== undefined && firstSidekick !== secondSidekick, 'the two batch Sessions are distinct')
  check((firstSidekick?.events ?? []).filter(event => event.type === 'turn/start').length === 3, 'the first Sidekick Session ran three native turns (initial, return, rework)', String((firstSidekick?.events ?? []).filter(event => event.type === 'turn/start').length))
  check((secondSidekick?.events ?? []).filter(event => event.type === 'turn/start').length === 1, 'the second Sidekick Session ran one native turn')
  check((leadSession?.events ?? []).filter(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length === 4, 'the Lead received four host-sourced reports')

  const database = new DatabaseSync(DATABASE, { readOnly: true })
  try {
    const batches = database.prepare('SELECT status FROM batches ORDER BY created_at ASC').all()
    check(batches.length === 2 && batches.every(batch => batch.status === 'accepted'), 'both batches were accepted', JSON.stringify(batches))
    const tasks = database.prepare('SELECT status FROM user_tasks ORDER BY created_at ASC').all()
    check(tasks.length === 2 && tasks.every(task => task.status === 'accepted'), 'both user tasks were completed', JSON.stringify(tasks))
    const activations = database.prepare('SELECT strategy, state, native_session_id FROM activation_intents ORDER BY created_at ASC').all()
    check(activations.length === 4, 'four Activations were recorded', String(activations.length))
    check(activations.filter(activation => activation.strategy === 'resume').length === 2, 'two Activations resumed the same batch Sidekick')
    check(new Set(activations.map(activation => activation.native_session_id)).size === 2, 'Activations split across exactly two Sidekick Sessions')
    check(activations.every(activation => activation.state === 'delivered'), 'every Activation settled as delivered')
    const kinds = database.prepare('SELECT kind FROM handoffs ORDER BY created_at ASC').all().map(row => row.kind)
    check(JSON.stringify(kinds) === JSON.stringify(['delegate', 'escalate', 'return_to_batch', 'complete', 'rework', 'complete', 'delegate', 'complete']), 'the durable handoff timeline matches the chain', JSON.stringify(kinds))
    const bindings = database.prepare("SELECT lifecycle FROM role_bindings WHERE role = 'sidekick'").all()
    check(bindings.length === 2 && bindings.every(binding => binding.lifecycle === 'ended'), 'both Sidekick identities ended on acceptance')
    const effects = database.prepare('SELECT effect_type, state FROM effects').all()
    check(effects.filter(effect => effect.effect_type === 'start-activation').length === 2, 'two start effects were journaled')
    check(effects.filter(effect => effect.effect_type === 'resume-activation').length === 2, 'two resume effects were journaled')
    check(effects.filter(effect => effect.effect_type === 'deliver-completion').length === 4, 'four report deliveries were journaled')
    check(effects.every(effect => effect.state === 'confirmed'), 'every native effect has a confirming receipt')
  } finally {
    database.close()
  }

  writeFileSync(join(EVIDENCE, 'capture.jsonl'), capture.map(record => JSON.stringify(record)).join('\n'))
  writeFileSync(join(EVIDENCE, 'sessions.json'), JSON.stringify(sessions.map(session => ({
    id: session.id,
    header: session.events.find(event => event.type === 'session'),
    turns: session.events.filter(event => event.type === 'turn/start').length,
    ptcDispatches: session.events.filter(event => event.type === 'tool/ptc-dispatch').map(event => event.data),
    fusionHandoffs: session.events.filter(event => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff').length,
  })), null, 2))
  writeFileSync(join(EVIDENCE, 'driver-result.json'), JSON.stringify(driver, null, 2))
  cpSync(logPath, join(EVIDENCE, 'host.log'))
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ failures, passed: failures.length === 0 }, null, 2))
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

console.log(failures.length === 0 ? '\n[HEADLESS] all checks passed; evidence in ' + EVIDENCE : '\n[HEADLESS] ' + String(failures.length) + ' check(s) failed; evidence in ' + EVIDENCE)
process.exit(failures.length === 0 ? 0 : 1)
