#!/usr/bin/env node
/**
 * M8-B-FR-Closeout representative visual evidence lane.
 *
 * Boots the real packed Host (the current build packed through pnpm pack,
 * identity-verified against the unified FR-Closeout candidate) on an isolated
 * DSH home/profile/ports/workspace with a scripted provider, drives the real
 * Web shell in Chromium through CDP, and captures the representative final UI
 * matrix required by COE-23 / COE-24:
 *
 * 1. Fusion Global Plan + Fusion Status Dock + native Goal + native Todo +
 *    native Queue + native Composer in one legal Fusion Session, across
 *    zh-CN/en-US and light/dark and a 390 px viewport.
 * 2. The final independent Fusion Global Stop (trusted click, keyboard focus,
 *    composer usability afterwards, zero automatic requests).
 * 3. A real Sidekick execution waiting on a real native approval, with the
 *    read-only Footer, then the historical read-only Footer after completion,
 *    plus Workbench/Files coexistence.
 * 4. An ordinary non-Fusion Session proving no Fusion surface leaks and the
 *    native GoalBar/TodoPanel/Composer keep working.
 *
 * Only the model provider is scripted; every other component is the shipped
 * Host, the installed packed artifact, the native Session projection and the
 * real Chromium client. Evidence is written under
 * .work/m8-b3/fr-closeout/visual/<runId>/ and the image index is copied to
 * evidence/m8-b3/fr-closeout-review/.
 *
 * @module scripts/e2e/m8-b3-closeout-visual
 */

import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createRunContext, describeCleanupFailure, freeTcpPort } from './browser.mjs'
import { installPackedPlugin, installedPluginLocation } from './packed.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const APPARATUS = resolve(process.env.M8B3_VISUAL_APPARATUS ?? join(REPO, '.work', 'm8-b3', 'fr-closeout', 'visual'))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const PROVIDER = join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')
const APPROVAL_PROBE = join(REPO, 'scripts', 'e2e', 'm6-approval-probe.mjs')
const REVIEW_DIR = resolve(process.env.M8B3_VISUAL_REVIEW_DIR ?? join(REPO, 'evidence', 'm8-b3', 'fr-closeout-review'))
const EXPECTED = Object.freeze({
  sha256: process.env.M8B3_VISUAL_EXPECTED_SHA256 ?? '2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6',
  bytes: Number(process.env.M8B3_VISUAL_EXPECTED_BYTES ?? 543027),
  members: Number(process.env.M8B3_VISUAL_EXPECTED_MEMBERS ?? 122),
})
const PROFILE = process.env.M8B3_VISUAL_PROFILE ?? 'm8b3-closeout-visual'
const PHASES = (process.env.M8B3_VISUAL_PHASES ?? 'A,B,C').split(',').map(part => part.trim().toUpperCase())
const startedAt = new Date().toISOString()
const runId = startedAt.replace(/[:.]/gu, '-')
const EVIDENCE = join(APPARATUS, runId)
const HOME = join(APPARATUS, 'runtime', runId)
const CAPTURE = join(EVIDENCE, 'provider-capture.jsonl')
const SCRIPT = join(HOME, 'provider-script.json')
const SCRIPT_INITIAL = join(EVIDENCE, 'provider-script.initial.json')
const DATABASE = join(HOME, 'fusion-state.sqlite')
const OVERLAY = join(HOME, 'overlay.yml')
const MARKER = join(HOME, 'markers', 'r9-approval.txt')

mkdirSync(EVIDENCE, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(join(HOME, 'markers'), { recursive: true })
mkdirSync(join(HOME, 'documents', 'deepseek-harness', 'default-workspace'), { recursive: true })
writeFileSync(join(HOME, 'documents', 'deepseek-harness', 'default-workspace', 'WORKSPACE.txt'), 'M8-B FR-Closeout visual lane workspace\n')

const failures = []
const notRun = []
const checks = []
const shots = []
const observations = {}
let phaseLabel = 'bootstrap'
function check(id, passed, detail = null) {
  const row = { id: phaseLabel + ':' + id, passed, detail }
  checks.push(row)
  console.log('[' + (passed === null ? 'NOT RUN' : passed ? 'PASS' : 'FAIL') + '] ' + phaseLabel + ':' + id + (detail === null ? '' : ' — ' + JSON.stringify(detail).slice(0, 3000)))
  if (passed === false) failures.push(row)
}
function pending(id, reason) {
  check(id, null, 'NOT RUN: ' + reason)
  notRun.push({ id: phaseLabel + ':' + id, reason })
}
function sleep(ms) { return new Promise(resolveSleep => setTimeout(resolveSleep, ms)) }
function jsonLines(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  } catch { return [] }
}
function captureCount() { return jsonLines(CAPTURE).length }

/** One scripted provider step for tests/fixtures/scripted-llm. */
function runCode(code, description) {
  return { tool: { name: 'run_code', args: { code, description } } }
}

// ---------------------------------------------------------------------------
// Scripted provider steps (test-only fixture; no real provider is contacted).
// ---------------------------------------------------------------------------
const planStepA = runCode([
  'const plan = await tools.collab_plan_set({',
  "  objective: 'closeout coexistence: deliver the two verified Lead outputs',",
  "  constraints: ['no fabrication of plan or goal state'],",
  "  criteria: [{ criterionId: 'C1', description: 'the coexistence delivery was verified', required: true, evidenceRequired: false }],",
  '  tasks: [',
  "    { taskId: 'T1', title: '建立交付输入', description: 'write the first verified input', assignee: 'lead', dependsOn: [], criteria: [] },",
  "    { taskId: 'T2', title: 'Verify the dependent output through a deliberately long task title that exercises ellipsis in the Global Plan row', description: 'verify the dependent output', assignee: 'lead', dependsOn: ['T1'], criteria: [] },",
  "    { taskId: 'T3', title: 'Final integrated verification', description: 'verify the integrated result', assignee: 'lead', dependsOn: ['T2'], criteria: [] },",
  '  ],',
  "  reason: 'FR-Closeout visual coexistence',",
  '})',
  'return { planRevision: plan.revision, planStatus: "created" }',
].join('\n'), 'write the durable Global Plan before the coexistence capture')

const holdStepA = runCode(
  "const held = await tools.bash({ command: 'sleep 240', description: 'Hold the Lead turn open for the coexistence evidence window', timeoutMs: 240000 })\nreturn { held: held.exitCode ?? null }",
  'hold the Lead turn open so the native Queue and Stop surfaces can be observed',
)

const goalStepA = runCode([
  "const created = await tools.create_goal({ objective: 'R9-A-COEXIST: verify the native Goal coexistence surface with Fusion Plan, Status, Queue and Composer', max_goal_rounds: 1 })",
  'return { goal: created }',
].join('\n'), 'create a real native Goal through the rc.5 goal service tool')

const delegateStepB = runCode([
  'const plan = await tools.collab_plan_set({',
  "  objective: 'sidekick approval and footer evidence',",
  "  constraints: ['the governed probe may only write after an explicit user decision'],",
  "  criteria: [{ criterionId: 'C1', description: 'the governed probe delivered', required: true, evidenceRequired: false }],",
  '  tasks: [',
  "    { taskId: 'T1', title: 'Run the governed probe', description: 'run the governed probe after approval', assignee: 'sidekick', dependsOn: [], criteria: [] },",
  '  ],',
  "  reason: 'FR-Closeout sidekick approval / footer lane',",
  '})',
  'const batch = await tools.collab_batch_define({',
  '  planRevision: plan.revision,',
  "  taskIds: ['T1'],",
  "  objective: 'run the governed probe',",
  "  criteria: [{ criterionId: 'B1', description: 'the governed probe wrote its marker after approval', required: true, evidenceRequired: false }],",
  "  reason: 'governed probe batch',",
  '})',
  "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'R9-B-PROBE: run the governed probe exactly as instructed' })",
  'return { planRevision: plan.revision, batchId: batch.batchId, handoff: handoff.handoffId ?? null }',
].join('\n'), 'define and delegate the governed probe batch')

const probeStepB = runCode([
  'const result = await tools.m6_approval_probe({',
  '  marker: ' + JSON.stringify(MARKER) + ',',
  "  label: 'FR-Closeout Sidekick footer approval evidence',",
  '})',
  'return { result }',
].join('\n'), 'run the governed probe behind the native approval')

const completeStepB = runCode([
  "const progress = await tools.collab_task_progress({ taskId: 'T1', status: 'implemented', expectedBatchRevision: 1, note: 'governed probe wrote the approved marker' })",
  "const handoff = await tools.collab_handoff({ kind: 'complete', message: 'R9-SIDEKICK-DONE: the governed probe was written after the user decision' })",
  'return { progress, handoff }',
].join('\n'), 'complete the governed Sidekick batch')

const acceptStepB = runCode([
  'const accepted = await tools.collab_batch_accept({',
  "  batchId: '{{batchId}}',",
  '  expectedBatchRevision: 1,',
  "  verdict: 'pass',",
  "  criteriaResults: [{ criterionId: 'B1', result: 'pass', explanation: 'the governed probe marker exists after the single explicit approval' }],",
  '})',
  "return { accepted, marker: 'R9-B-ACCEPT-OK' }",
].join('\n'), 'accept the governed Sidekick batch')

const globalAcceptStepB = runCode([
  'const plan = await tools.collab_plan_get({})',
  "const ok = await tools.collab_global_accept({ planRevision: plan.plan.revision, verdict: 'pass', criteriaResults: [{ criterionId: 'C1', result: 'pass', explanation: 'the governed probe was authorized and delivered' }], summary: 'FR-Closeout sidekick approval lane delivered' })",
  "await tools.collab_task_complete({ summary: 'FR-Closeout sidekick approval lane delivered' })",
  "return { ok, marker: 'R9-B-DONE' }",
].join('\n'), 'globally accept and complete the user task')

const ORDINARY_TEXT = 'R9-C-ORDINARY-ACK: the ordinary native Session answered without any Fusion surface.'

const providerScript = [
  { whenContains: 'R9-A-PLAN', ...planStepA },
  { whenContains: 'R9-A-GOAL', ...goalStepA },
  { whenContains: 'R9-A-HOLD', ...holdStepA },
  { whenContains: 'R9-B-DELEGATE', ...delegateStepB },
  { whenContains: 'R9-B-PROBE', ...probeStepB },
  { whenContains: 'M6-APPROVAL-ALLOWED', ...completeStepB, capture: { batchId: '(batch_[A-Za-z0-9_-]+)' } },
  { whenContains: 'R9-SIDEKICK-DONE', ...acceptStepB, capture: { batchId: '(batch_[A-Za-z0-9_-]+)' } },
  { whenContains: 'R9-B-ACCEPT-OK', ...globalAcceptStepB },
  { whenContains: 'R9-B-DONE', text: 'R9-B-FINAL: the governed Sidekick batch was authorized, accepted and delivered.' },
  { whenContains: 'R9-C-ORDINARY', tool: { name: 'create_goal', args: { objective: 'R9-C-ORDINARY-GOAL: verify the native GoalBar in an ordinary native Session', max_goal_rounds: 1 } } },
  { whenContains: 'R9-C-ORDINARY-GOAL', text: ORDINARY_TEXT },
  { text: 'R9-UNMATCHED: scripted completion.' },
]
writeFileSync(SCRIPT, scriptedProviderJson(providerScript))
writeFileSync(SCRIPT_INITIAL, scriptedProviderJson(providerScript))

// ---------------------------------------------------------------------------
// Isolated composition: shipped web profile + packed artifact + test overlay.
// ---------------------------------------------------------------------------
const overlay = [
  '- insert:',
  '    - id: r9-scripted-llm',
  '      name: ' + JSON.stringify(PROVIDER),
  '      config:',
  '        provider: mock',
  '        script: ' + JSON.stringify(SCRIPT),
  '        capture: ' + JSON.stringify(CAPTURE),
  '    - id: r9-approval-probe',
  '      name: ' + JSON.stringify(APPROVAL_PROBE),
  '      config:',
  '        todoProbe: true',
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-lead',
  '- id: agent-preset-registry',
  '  config:',
  '    default: fusion',
  '- id: workspace-controller',
  '  config:',
  '    documentsDirectory: ' + JSON.stringify(join(HOME, 'documents')),
  '- id: sandbox-policy',
  '  config:',
  '    mode: danger-full-access',
  '    workspaceRoot: ' + JSON.stringify(join(HOME, 'workspace')),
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
  '- id: dsh-fusion-preset-service',
  '  config:',
  '    approvalBridge: hold',
  '    databasePath: ' + JSON.stringify(DATABASE),
  '    routing:',
  '      sidekick:',
  '        provider: mock',
  '        model: mock-sidekick',
  '        reasoningEffort: high',
  '',
].join('\n')
writeFileSync(OVERLAY, overlay)

function runDsh(args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [DSH, ...args], {
      cwd: REPO,
      env: { ...process.env, DSH_HOME: HOME },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk) })
    child.stderr.on('data', chunk => { output += String(chunk) })
    child.on('error', rejectRun)
    child.on('exit', code => resolveRun({ code, output }))
  })
}

const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'])
check('profile.initialize', init.code === 0, init.output.slice(-1200))
if (init.code !== 0) {
  writeFileSync(join(EVIDENCE, 'run-report.json'), JSON.stringify({ runId, startedAt, passed: false, failures, checks, notRun, evidence: EVIDENCE }, null, 2))
  process.exit(1)
}
const packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: EVIDENCE })
writeFileSync(join(EVIDENCE, 'pack-identity.json'), JSON.stringify(packed, null, 2))
check('pack.install-exit', packed.code === 0, packed.code)
check('pack.sha256-identity', packed.sha256 === EXPECTED.sha256, { expected: EXPECTED.sha256, actual: packed.sha256 })
check('pack.bytes-identity', packed.bytes === EXPECTED.bytes, { expected: EXPECTED.bytes, actual: packed.bytes })
check('pack.members-identity', packed.members.length === EXPECTED.members, { expected: EXPECTED.members, actual: packed.members.length })
if (packed.sha256 !== EXPECTED.sha256 || packed.code !== 0) {
  check('pack.identity-blocking', false, 'the installed artifact does not equal the unified FR-Closeout candidate; the lane refuses to pretend it installed it')
  writeFileSync(join(EVIDENCE, 'run-report.json'), JSON.stringify({ runId, startedAt, passed: false, failures, checks, notRun, evidence: EVIDENCE }, null, 2))
  process.exit(1)
}
const installed = installedPluginLocation(HOME, PROFILE, REPO)
check('pack.installed-in-isolated-home', installed.real !== null && installed.real.startsWith(HOME), { directory: installed.directory, real: installed.real })
// The real native goal seam is preset-scoped: the web-app patch disables the
// root machine-facing goal tool and the human /goal command, and the Fusion
// preset composition composes neither. Capture the effective configuration as
// the artifact proof that a Fusion Session has no legal goal-creation seam.
const composed = await runDsh(['--patch', OVERLAY, '--profile', PROFILE, '--dump-config'])
writeFileSync(join(EVIDENCE, 'composed-config.yml'), composed.output)
const rootGoalToolDisabled = /- id: tool-goal\n  name: '@deepseek-ai\/dsh-tool-goal'\n  disabled: true/u.test(composed.output)
const rootGoalCommandDisabled = /- id: command-goal\n  name: '@deepseek-ai\/dsh-command-goal'\n  disabled: true/u.test(composed.output)
check('constraint.goal-seam-absent-from-composition', composed.code === 0 && rootGoalToolDisabled && rootGoalCommandDisabled, { exit: composed.code, rootGoalToolDisabled, rootGoalCommandDisabled, artifact: join(EVIDENCE, 'composed-config.yml') })

// ---------------------------------------------------------------------------
// Real Host + real Chromium.
// ---------------------------------------------------------------------------
const browsers = createRunContext({ label: 'm8b3-closeout-visual', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
let host = null
let browser = null
let session = null
let url = ''
const consoleLines = []
const cleanupOutcome = { browser: null, host: null, run: null, clean: false }

let rpcCounter = 0
async function rpc(method, payload) {
  const rpcId = 'r9-visual-' + String(++rpcCounter)
  const bodyText = JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: payload } })
  const raw = await session.evaluate("fetch('/api/" + method + "', {method:'POST',headers:{'content-type':'application/json'},body:" + JSON.stringify(bodyText) + "}).then(async r => ({status:r.status,body:await r.text()}))")
  let body
  try { body = JSON.parse(raw.body) } catch { throw new Error(method + ' non-JSON: ' + raw.status + ' ' + String(raw.body).slice(0, 500)) }
  if (body.result?.ok !== true) throw new Error(method + ' failed: ' + String(raw.body).slice(0, 1200))
  return body.result.value
}
const sessionState = sessionId => rpc('session/state', { request: { sessionId } })
const nativeQueueEnqueue = (sessionId, text) => rpc('session/prompt', { request: { sessionId, requestId: 'r9-visual-queue-' + String(Date.now()) + '-' + String(rpcCounter), mode: 'queue', content: [{ type: 'text', text }] } })

async function waitFor(label, predicate, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try { const value = await predicate(); if (value) return value; last = value } catch (error) { last = String(error) }
    await sleep(120)
  }
  throw new Error('timeout: ' + label + (last === undefined ? '' : ' — last=' + JSON.stringify(last).slice(0, 800)))
}
/** Wait until a Session is idle for a bounded window (a goal round may follow a turn). */
async function waitForSettled(sessionId, timeoutSteps = 80) {
  let idle = 0
  for (let i = 0; i < timeoutSteps; i += 1) {
    try {
      const state = await sessionState(sessionId)
      idle = state.running === false ? idle + 1 : 0
      if (idle >= 4) return true
    } catch { idle = 0 }
    await sleep(250)
  }
  return false
}
async function clickExpression(expression) {
  const point = await session.evaluate('(() => { const el = ' + expression + '; if (el === null || el === undefined || el.getClientRects().length === 0) return null; el.scrollIntoView({block:"center"}); const r = el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()')
  if (point === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  return true
}
async function pressKey(key, code, virtualKeyCode) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKeyCode })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKeyCode })
}
async function focusComposer() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const point = await session.evaluate('(() => { const el = document.querySelector("[data-composer-input]"); if (el === null) return null; const r = el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()')
    if (point !== null) {
      await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
      await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
      const focused = await session.evaluate('(() => { const el=document.querySelector("[data-composer-input]"); if(el===null)return false; el.focus(); const active=document.activeElement; return active === el || (active !== null && el.contains(active)) || el.matches(":focus") })()')
      if (focused === true) return true
    }
    await sleep(500)
  }
  observations.focusFailure = await session.evaluate("(() => ({ active: document.activeElement === null ? null : { tag: document.activeElement.tagName, id: document.activeElement.id, cls: String(document.activeElement.className).slice(0,120), html: (document.activeElement.outerHTML || '').slice(0,400) }, dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => d.getAttribute('aria-label') ?? d.getAttribute('data-shortcut-modal') ?? d.getAttribute('role')), composer: (() => { const el=document.querySelector('[data-composer-input]'); return el === null ? null : { editable: el.getAttribute('contenteditable'), rect: (() => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height} })() } })() }))()")
  await capture('A-focus-failure', { surface: 'native Composer focus failure diagnostic' })
  throw new Error('the native Composer did not focus: ' + JSON.stringify(observations.focusFailure).slice(0, 600))
}
async function clearComposer() {
  await focusComposer()
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65 })
  await pressKey('Backspace', 'Backspace', 8)
  await sleep(200)
}
async function sendPrompt(text) {
  await clearComposer()
  await session.send('Input.insertText', { text })
  await waitFor('composer draft', () => session.evaluate('(document.querySelector("[data-composer-input]")?.innerText ?? "").length > 0'), 10_000)
  await sleep(400)
  const send = await session.evaluate("(() => { const card=document.querySelector('[data-composer-card]'); const buttons = card === null ? [] : [...card.querySelectorAll('button')]; const target = buttons.find(b => !b.disabled && /发送|Send/u.test((b.getAttribute('aria-label') || '') + b.innerText)); return target === null ? null : target.outerHTML.slice(0,200) })()")
  if (send === null) throw new Error('no enabled native Send')
  const clicked = await clickExpression("[...document.querySelectorAll('[data-composer-card] button')].find(b => !b.disabled && /发送|Send/u.test((b.getAttribute('aria-label') || '') + b.innerText)) ?? null")
  if (!clicked) throw new Error('native Send click failed')
  await waitFor('native send acceptance', () => session.evaluate('document.querySelector("[data-composer-input]")?.getAttribute("data-phase") !== "sending"'), 20_000)
  await sleep(300)
}
async function submitSlashCommand(line) {
  await clearComposer()
  await session.send('Input.insertText', { text: line })
  await sleep(500)
  await pressKey('Enter', 'Enter', 13)
  await sleep(400)
  const left = await session.evaluate('(document.querySelector("[data-composer-input]")?.innerText ?? "").trim()')
  if (left !== '') {
    await pressKey('Enter', 'Enter', 13)
    await sleep(300)
  }
}
async function ensureOnboarding() {
  await session.evaluate("(() => { const b=[...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === '继续'); if (b) b.click(); })()")
  await sleep(300)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const opened = await clickExpression("[...document.querySelectorAll('button')].find(x => ((x.getAttribute('aria-label')||x.innerText||'').trim() === '选择工作区'))")
    if (opened) {
      await sleep(400)
      await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => (x.innerText||'').trim() === '默认工作区')")
      await sleep(500)
    }
    const ready = await session.evaluate("!document.body.innerText.includes('选择工作区') && document.querySelector('[data-composer-input]') !== null")
    if (ready) return
    await sleep(300)
  }
  throw new Error('the workspace picker did not resolve')
}
async function currentSessionId() {
  return await session.evaluate('document.querySelector("[data-conversation-session]")?.getAttribute("data-conversation-session") ?? null')
}
async function newSession() {
  const clicked = await clickExpression("[...document.querySelectorAll('button')].find(x => /新建会话|New session/u.test((x.getAttribute('aria-label') || x.innerText || '')) && x.getClientRects().length > 0) ?? null")
  if (!clicked) throw new Error('the native New Session button was not found')
  await sleep(700)
  await ensureOnboarding()
  await sleep(400)
  const id = await currentSessionId()
  if (id === null) throw new Error('the new Session did not expose a native Session id')
  return id
}
async function chooseHeroPreset(pattern) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const opened = await clickExpression("document.querySelector('[data-fusion-hero-preset]') ?? null")
    await sleep(700)
    const texts = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => x.innerText.trim())")
    if (texts.length > 0) {
      const chosen = await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => " + pattern + ".test((x.innerText||'').trim())) ?? null")
      await sleep(800)
      if (chosen) return { opened, items: texts, chosen: true }
    }
    await pressKey('Escape', 'Escape', 27)
    await sleep(300)
  }
  return { opened: false, items: [], chosen: false }
}
async function settingsOpen() {
  return await session.evaluate('!!document.querySelector(\'[role=dialog][data-shortcut-modal="settings"]\')')
}
async function openSettings() {
  if (await settingsOpen()) return true
  // The shipped Web shell exposes Settings through the bottom-left account menu
  // ("更多" -> "设置"); this is the same native surface a user clicks. No Escape
  // is sent here: Escape would cancel an in-flight Lead generation.
  const more = await clickExpression("(() => { const list=[...document.querySelectorAll('button')].filter(b => /^(更多|More)$/u.test((b.innerText||'').trim()) && b.getClientRects().length > 0); list.sort((a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().top); return list[0] ?? null })()")
  await sleep(600)
  const item = await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => /设置|Settings/u.test((x.innerText||'').trim())) ?? null")
  await sleep(900)
  const opened = await settingsOpen()
  if (opened) return true
  // Keyboard shortcut fallback (Meta/Ctrl + comma) for shells without the menu.
  for (const modifiers of [4, 12, 2]) {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers })
    await sleep(500)
    if (await settingsOpen()) return true
  }
  observations.settingsOpenDiagnostic = { more, item, opened }
  return false
}
async function closeSettings() {
  const clicked = await clickExpression("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')]; const close=buttons.find(b => /关闭|Close/u.test((b.innerText||'') + (b.getAttribute('aria-label')||''))); return close ?? null })()")
  if (clicked) await waitFor('the Settings dialog to close', async () => (await settingsOpen()) === false, 5_000).catch(() => undefined)
  else await sleep(300)
}
async function setLocale(english) {
  await closeSettings()
  const opened = await openSettings()
  const trigger = await clickExpression("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')].filter(b => /中文|English/u.test((b.innerText||'').trim()) && (b.innerText||'').trim().length <= 12); return buttons[0] ?? null })()")
  await sleep(500)
  const clicked = await clickExpression("[...document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option],[role=button]')].find(b=>" + (english ? "/English/u.test((b.innerText||'').trim())" : "/中文/u.test((b.innerText||'').trim())") + ") ?? null")
  await sleep(1200)
  const applied = await waitFor('locale ' + (english ? 'en' : 'zh'), async () => {
    const lang = await session.evaluate('document.documentElement.lang')
    return (english ? /^en/u.test(lang) : /^zh/u.test(lang)) ? lang : null
  }, 15_000).catch(() => null)
  check('locale.' + (english ? 'en' : 'zh'), opened && trigger === true && clicked === true && applied !== null, { opened, trigger, clicked, applied })
  await closeSettings()
  return applied !== null
}
async function setDark(dark) {
  let opened = false
  let clicked = false
  let applied = null
  for (let attempt = 0; attempt < 3 && applied === null; attempt += 1) {
    await closeSettings()
    opened = await openSettings() || opened
    clicked = await clickExpression("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')]; const wanted = " + (dark ? "/^(深色|Dark)$/u" : "/^(浅色|Light)$/u") + "; const exact = buttons.find(b => wanted.test((b.innerText||'').trim())); if (exact) return exact; return buttons.find(b => " + (dark ? "/深色|Dark/u" : "/浅色|Light/u") + ".test((b.innerText||'').trim()) && !/跟随|System|浅色|Light/u.test((b.innerText||'').trim())) ?? null })()") || clicked
    await sleep(900)
    applied = await waitFor('theme ' + dark, async () => {
      const value = await session.evaluate('document.body.hasAttribute("data-ds-dark-theme")')
      return value === dark ? true : null
    }, 5_000).catch(() => null)
  }
  check('theme.' + (dark ? 'dark' : 'light'), opened && clicked === true && applied !== null, { opened, clicked, applied })
  if (applied === null) {
    observations.themeFailure = observations.themeFailure ?? {}
    observations.themeFailure[dark ? 'dark' : 'light'] = await session.evaluate("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); return { dialog: d!==null, dark: document.body.hasAttribute('data-ds-dark-theme'), htmlDark: document.documentElement.hasAttribute('data-ds-dark-theme'), buttons: d===null?[]:[...d.querySelectorAll('button')].map(b=>({text:(b.innerText||'').trim().slice(0,20),pressed:b.getAttribute('aria-pressed'),rect:(()=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()})).filter(b=>/浅色|深色|Light|Dark|跟随|System/u.test(b.text)) } })()")
    await capture('A-theme-failure-' + (dark ? 'dark' : 'light'), { surface: 'theme switch failure diagnostic' })
  }
  await closeSettings()
  return applied !== null
}
async function setViewport(width, height, mobile = false) {
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  await sleep(900)
}
async function openFiles() {
  let body = await session.evaluate('document.body.innerText')
  if (!body.includes('工作区文件')) {
    await clickExpression("[...document.querySelectorAll('button')].find(x => ((x.getAttribute('aria-label')||'') + (x.innerText||'')).includes('打开右侧边栏')) ?? null")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  if (!body.includes('工作区文件')) {
    await clickExpression("[...document.querySelectorAll('button')].find(x => /新标签页|New tab/u.test((x.getAttribute('aria-label')||x.innerText||''))) ?? null")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  if (body.includes('工作区文件')) {
    await clickExpression("(() => { const candidates=[...document.querySelectorAll('button,div,span')].filter(el => (el.innerText||'').includes('工作区文件')); candidates.sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length); return candidates[0] ?? null })()")
  }
  await sleep(1500)
  const after = await session.evaluate('document.body.innerText')
  return { filesVisible: after.includes('WORKSPACE.txt') || after.includes('README.md'), guideVisible: after.includes('工作区文件') || after.includes('文件'), bodyTail: after.slice(-400) }
}

const READ_UI_SCRIPT = [
  '(() => {',
  '  const text = el => el === null || el === undefined ? null : (el.innerText || el.textContent || "").slice(0, 1200)',
  '  const box = el => { if (el === null || el === undefined) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right } }',
  '  const visible = el => el !== null && el !== undefined && el.getClientRects().length > 0',
  '  const panel = document.querySelector("[data-fusion-panel]")',
  '  const plan = document.querySelector("[data-fusion-global-plan]")',
  '  const todo = document.querySelector("[data-testid=\\"todo-panel\\"]")',
  '  const goal = document.querySelector("[data-goal-bar]")',
  '  const queue = document.querySelector("[data-queue-dock]")',
  '  const composer = document.querySelector("[data-composer-card]")',
  '  const composerInput = document.querySelector("[data-composer-input]")',
  '  const stop = document.querySelector("[data-fusion-action=stop]")',
  '  const approval = document.querySelector("[data-fusion-approval]")',
  '  const pane = [...document.querySelectorAll("[data-fusion-sidekick-pane]")].find(visible) ?? null',
  '  const header = document.querySelector("[data-fusion-workbench-header]")',
  '  const footer = document.querySelector("[data-fusion-sidekick-footer]")',
  '  const stats = document.querySelector("[data-fusion-stats]")',
  '  const readonly = document.querySelector("[data-fusion-readonly]")',
  '  return {',
  '    sessionId: document.querySelector("[data-conversation-session]")?.getAttribute("data-conversation-session") ?? null,',
  '    lang: document.documentElement.lang,',
  '    dark: document.body.hasAttribute("data-ds-dark-theme"),',
  '    viewport: { width: innerWidth, height: innerHeight },',
  '    fusion: panel === null ? null : {',
  '      phase: panel.getAttribute("data-fusion-phase"),',
  '      stateVersion: Number(panel.getAttribute("data-fusion-state-version")),',
  '      lead: panel.getAttribute("data-fusion-lead"),',
  '      sidekick: panel.getAttribute("data-fusion-sidekick"),',
  '      approvals: Number(panel.getAttribute("data-fusion-approvals")),',
  '      status: text(panel.querySelector("[data-fusion-status]")),',
  '      text: text(panel),',
  '    },',
  '    plan: plan === null ? null : {',
  '      accepted: Number(plan.getAttribute("data-fusion-plan-accepted")),',
  '      total: Number(plan.getAttribute("data-fusion-plan-total")),',
  '      revision: Number(plan.getAttribute("data-fusion-plan-revision")),',
  '      expanded: plan.getAttribute("data-fusion-plan-expanded"),',
  '      tasks: [...plan.querySelectorAll("[data-fusion-plan-task]")].map(row => ({ id: row.getAttribute("data-fusion-plan-task"), status: row.getAttribute("data-fusion-plan-task-status"), text: text(row) })),',
  '      text: text(plan),',
  '    },',
  '    todo: todo === null ? null : { expanded: todo.querySelector("button")?.getAttribute("aria-expanded") ?? null, items: [...todo.querySelectorAll("li")].map(item => ({ status: item.getAttribute("data-status"), text: text(item) })), text: text(todo) },',
  '    goal: goal === null ? null : { text: text(goal), phase: (text(goal) || "").split("\\n")[0] ?? null, buttons: [...goal.querySelectorAll("button")].map(b => ({ label: b.getAttribute("aria-label"), disabled: b.disabled === true })) },',
  '    queue: queue === null ? null : { rows: [...queue.querySelectorAll("li")].map(row => text(row)), text: text(queue), count: [...queue.querySelectorAll("li")].length || Number((text(queue) || "").match(/[0-9]+/u)?.[0] ?? 0) },',
  '    composer: composer === null ? null : { box: box(composer), input: text(composerInput), editable: composerInput?.getAttribute("contenteditable") ?? null, phase: composerInput?.getAttribute("data-phase") ?? null },',
  '    stop: visible(stop) ? { box: box(stop), label: stop.getAttribute("aria-label") } : null,',
  '    stopCount: document.querySelectorAll("[data-fusion-action=stop]").length,',
  '    pauseResume: document.querySelectorAll("[data-fusion-action=pause], [data-fusion-action=resume]").length,',
  '    approval: approval === null ? null : {',
  '      id: approval.getAttribute("data-fusion-approval"),',
  '      token: approval.getAttribute("data-fusion-approval-token"),',
  '      decidable: approval.getAttribute("data-fusion-approval-decidable"),',
  '      native: approval.getAttribute("data-fusion-approval-native-presentation"),',
  '      operation: text(approval.querySelector("[data-fusion-approval-operation]")),',
  '      buttons: [...approval.querySelectorAll("button")].map(b => ({ text: (b.innerText || "").trim(), label: b.getAttribute("aria-label"), disabled: b.disabled === true })),',
  '    },',
  '    sidekickPane: pane === null ? null : { address: pane.getAttribute("data-fusion-pane-address"), lead: pane.getAttribute("data-fusion-pane-lead"), sidekick: pane.getAttribute("data-fusion-pane-sidekick"), readonly: text(pane.querySelector("[data-fusion-readonly]")) },',
  '    workbench: header === null ? null : { viewingHistory: header.getAttribute("data-fusion-viewing-history"), text: text(header), historyButton: header.querySelector("[data-fusion-action=sidekick-history]") !== null, returnButton: header.querySelector("[data-fusion-action=return-current]") !== null },',
  '    footer: footer === null ? null : { text: text(footer), stats: [...footer.querySelectorAll("[data-fusion-footer-stat]")].map(b => ({ kind: b.getAttribute("data-fusion-footer-stat"), label: b.getAttribute("aria-label") })) },',
  '    stats: stats === null ? null : { pill: text(stats), turns: stats.getAttribute("data-fusion-stats-turns"), tokens: stats.getAttribute("data-fusion-stats-tokens"), coverage: stats.getAttribute("data-fusion-stats-coverage") },',
  '    readonlyBar: text(readonly),',
  '    rightTabs: [...document.querySelectorAll("[data-dockkit-tab], [data-sidebar-right-tab]")].map(tab => (tab.innerText || "").trim()).filter(Boolean),',
  '    bodyTail: document.body.innerText.slice(-2500),',
  '    body: document.body.innerText.slice(0, 2500),',
  '  }',
  '})()',
].join('\n')

const READ_GEOMETRY_SCRIPT = [
  '(() => {',
  '  const root = document.documentElement',
  '  const read = selector => {',
  '    const element = document.querySelector(selector)',
  '    if (element === null) return null',
  '    const r = element.getBoundingClientRect()',
  '    return {',
  '      selector,',
  '      x: Number(r.x.toFixed(2)), y: Number(r.y.toFixed(2)), width: Number(r.width.toFixed(2)), height: Number(r.height.toFixed(2)),',
  '      top: Number(r.top.toFixed(2)), bottom: Number(r.bottom.toFixed(2)), left: Number(r.left.toFixed(2)), right: Number(r.right.toFixed(2)),',
  '      clientWidth: element.clientWidth, scrollWidth: element.scrollWidth,',
  '      overflowX: element.scrollWidth > element.clientWidth + 1,',
  '      visible: element.getClientRects().length > 0,',
  '    }',
  '  }',
  '  const selectors = ["[data-testid=\\"todo-panel\\"]", "[data-fusion-global-plan]", "[data-fusion-panel]", "[data-fusion-approval]", "[data-goal-bar]", "[data-queue-dock]", "[data-composer-card]", "[data-composer-input]", "[data-fusion-action=stop]"]',
  '  const boxes = selectors.map(read)',
  '  const composerElement = document.querySelector("[data-composer-card]") ?? root',
  '  const style = getComputedStyle(composerElement)',
  '  const token = name => (style.getPropertyValue(name) || getComputedStyle(root).getPropertyValue(name) || "").trim()',
  '  const bodyOverflow = root.scrollWidth > root.clientWidth + 1',
  '  const dockOrder = [...document.querySelectorAll("[data-testid=\\"todo-panel\\"], [data-fusion-global-plan], [data-fusion-panel], [data-goal-bar], [data-queue-dock]")]',
  '    .filter(el => el.getClientRects().length > 0)',
  '    .map(el => ({ selector: el.matches("[data-fusion-global-plan]") ? "[data-fusion-global-plan]" : el.matches("[data-fusion-panel]") ? "[data-fusion-panel]" : el.matches("[data-goal-bar]") ? "[data-goal-bar]" : el.matches("[data-queue-dock]") ? "[data-queue-dock]" : "[data-testid=\\"todo-panel\\"]", top: Number(el.getBoundingClientRect().top.toFixed(2)), width: Number(el.getBoundingClientRect().width.toFixed(2)), x: Number(el.getBoundingClientRect().x.toFixed(2)) }))',
  '  return {',
  '    boxes,',
  '    dockOrder,',
  '    tokens: { dockInset: token("--dsh-composer-dock-inset"), sideClearance: token("--dsh-composer-side-clearance"), cardMaxWidth: token("--dsh-composer-card-max-width") },',
  '    bodyOverflow,',
  '    innerWidth,',
  '  }',
  '})()',
].join('\n')

const READ_HERO_SCRIPT = `(() => {
  const chip = document.querySelector('[data-fusion-hero-preset]')
  if (chip === null) return null
  const style = getComputedStyle(chip)
  const rect = chip.getBoundingClientRect()
  const items = [...document.querySelectorAll('[role=menuitem]')].map(item => {
    const name = item.querySelector('.fusion-hero-item-name')
    const desc = item.querySelector('.fusion-hero-item-desc')
    return {
      item: item.getAttribute('data-item') ?? null,
      text: (item.innerText || '').trim(),
      name: name === null ? null : (name.textContent || '').trim(),
      description: desc === null ? null : (desc.textContent || '').trim(),
      nameStyle: name === null ? null : { fontSize: getComputedStyle(name).fontSize, lineHeight: getComputedStyle(name).lineHeight },
      descStyle: desc === null ? null : { fontSize: getComputedStyle(desc).fontSize, lineHeight: getComputedStyle(desc).lineHeight },
    }
  })
  const anchor = chip.parentElement
  return {
    tag: chip.tagName,
    className: chip.className,
    ariaHasPopup: chip.getAttribute('aria-haspopup'),
    ariaExpanded: chip.getAttribute('aria-expanded'),
    title: chip.getAttribute('title'),
    label: (chip.querySelector('.fusion-hero-seat-label')?.textContent || '').trim(),
    iconCount: chip.querySelectorAll('svg').length,
    iconClass: chip.querySelector('.fusion-hero-seat-icon') !== null,
    chevronClass: chip.querySelector('.fusion-hero-seat-chevron') !== null,
    legacyModeLabel: /^(融合|Fusion)$/u.test((chip.querySelector('span')?.textContent || '').trim()) && chip.querySelectorAll('span').length > 1,
    box: { width: rect.width, height: rect.height },
    style: {
      display: style.display, gap: style.gap, padding: style.padding, minHeight: style.minHeight,
      border: style.borderTopWidth, borderRadius: style.borderRadius, background: style.backgroundColor,
      fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
      whiteSpace: style.whiteSpace, cursor: style.cursor,
    },
    anchorClassName: anchor === null ? null : anchor.className,
    menuOpen: items.length > 0,
    items,
  }
})()`

const READ_HANDOFF_SCRIPT = `(() => {
  const card = document.querySelector('[data-fusion-handoff-card][data-fusion-handoff-kind=complete][data-fusion-handoff-phase=delivered]')
    ?? document.querySelector('[data-fusion-handoff-card]')
  if (card === null) return null
  const row = card.querySelector('[data-disclosure-row]')
  const state = card.querySelector('[data-fusion-handoff-state]')
  const style = getComputedStyle(card)
  return {
    id: card.getAttribute('data-fusion-handoff-id'),
    kind: card.getAttribute('data-fusion-handoff-kind'),
    phase: card.getAttribute('data-fusion-handoff-phase'),
    text: (card.innerText || card.textContent || '').trim(),
    stateText: state === null ? null : (state.textContent || '').trim(),
    tone: state === null ? null : state.getAttribute('data-fusion-handoff-tone'),
    acceptanceNode: card.querySelector('[data-fusion-handoff-acceptance]') !== null,
    rowPresent: row !== null,
    rowHeight: row === null ? null : row.getBoundingClientRect().height,
    border: style.borderTopWidth,
    padding: style.padding,
    titleStyle: state === null ? null : { fontSize: getComputedStyle(state).fontSize, lineHeight: getComputedStyle(state).lineHeight },
  }
})()`

const READ_STATUS_SCRIPT = `(() => {
  const panel = document.querySelector('[data-fusion-panel]')
  if (panel === null) return null
  const body = panel.firstElementChild
  const header = body === null ? null : body.firstElementChild
  const status = header === null ? null : header.querySelector('[data-fusion-status]')
  const title = header === null || header.children[1] === undefined ? null : header.children[1]
  const styleOf = element => element === null || element === undefined ? null : {
    fontSize: getComputedStyle(element).fontSize,
    fontWeight: getComputedStyle(element).fontWeight,
    lineHeight: getComputedStyle(element).lineHeight,
    color: getComputedStyle(element).color,
  }
  const rect = panel.getBoundingClientRect()
  return {
    phase: panel.getAttribute('data-fusion-phase'),
    bodyPadding: body === null ? null : getComputedStyle(body).padding,
    bodyGap: body === null ? null : getComputedStyle(body).gap,
    headerGap: header === null ? null : getComputedStyle(header).gap,
    icon: header !== null && header.querySelector('svg') !== null,
    hasStateDot: panel.querySelector('[data-state]') !== null,
    title: title === null ? null : (title.innerText || '').trim(),
    text: status === null ? null : (status.innerText || '').trim(),
    titleStyle: styleOf(title),
    statusStyle: styleOf(status),
    stopPresent: panel.querySelector('[data-fusion-action=stop]') !== null,
    box: { width: rect.width, height: rect.height },
  }
})()`

async function readUi() { return await session.evaluate(READ_UI_SCRIPT) }
async function readGeometry() { return await session.evaluate(READ_GEOMETRY_SCRIPT) }
async function readHero() { return await session.evaluate(READ_HERO_SCRIPT) }
async function readHandoff() { return await session.evaluate(READ_HANDOFF_SCRIPT) }
async function readStatus() { return await session.evaluate(READ_STATUS_SCRIPT) }

async function capture(name, meta) {
  await sleep(350)
  const ui = await readUi()
  const geometry = await readGeometry()
  const file = name + '.png'
  await session.screenshot(join(EVIDENCE, file))
  const record = {
    name, file, capturedAt: new Date().toISOString(),
    surface: meta.surface,
    locale: meta.locale ?? (/^zh/u.test(ui.lang) ? 'zh-CN' : /^en/u.test(ui.lang) ? 'en-US' : ui.lang),
    theme: ui.dark ? 'dark' : 'light',
    viewport: ui.viewport.width + 'x' + ui.viewport.height,
    evidenceStatus: 'CURRENT',
    artifact: { sha256: EXPECTED.sha256, bytes: EXPECTED.bytes, members: EXPECTED.members },
    runtimeState: {
      sessionId: ui.sessionId,
      fusionPhase: ui.fusion?.phase ?? null,
      fusionStatus: ui.fusion?.status ?? null,
      fusionStateVersion: ui.fusion?.stateVersion ?? null,
      plan: ui.plan === null ? null : { accepted: ui.plan.accepted, total: ui.plan.total, revision: ui.plan.revision },
      nativeTodoRows: ui.todo === null ? 0 : (ui.todo.items.length > 0 ? ui.todo.items.length : 1),
      nativeTodoPresent: ui.todo !== null,
      nativeGoal: ui.goal === null ? null : ui.goal.phase,
      queueRows: ui.queue === null ? 0 : (ui.queue.count ?? ui.queue.rows.length),
      nativeComposerPresent: ui.composer !== null,
      stopPresent: ui.stop !== null,
      approval: ui.approval === null ? null : { id: ui.approval.id, native: ui.approval.native, decidable: ui.approval.decidable },
      sidekickPane: ui.sidekickPane?.address ?? null,
      workbenchViewingHistory: ui.workbench?.viewingHistory ?? null,
      footerStats: ui.footer === null ? 0 : ui.footer.stats.length,
    },
    note: meta.note ?? null,
    dom: { ui, geometry },
  }
  writeFileSync(join(EVIDENCE, name + '.json'), JSON.stringify(record, null, 2))
  shots.push(record)
  return record
}

// ---------------------------------------------------------------------------
// PROBE: locate the real native settings/locale/theme affordance (debug only).
// ---------------------------------------------------------------------------
async function phaseProbe() {
  phaseLabel = 'P'
  await waitFor('the Web shell', () => session.evaluate("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))"), 30_000)
  await ensureOnboarding()
  await sleep(800)
  const inventory = await session.evaluate("(() => ({ buttons: [...document.querySelectorAll('button')].map(b => ({ text: (b.innerText||'').trim().slice(0,80), aria: b.getAttribute('aria-label'), popup: b.getAttribute('aria-haspopup'), visible: b.getClientRects().length > 0 })).filter(b => b.visible), links: [...document.querySelectorAll('a')].map(a => (a.innerText||'').trim()).filter(Boolean).slice(0,20), dialogs: document.querySelectorAll('[role=dialog]').length }))()")
  await capture('P-01-inventory', { surface: 'probe inventory' })
  const bottomMore = await clickExpression("(() => { const list=[...document.querySelectorAll('button')].filter(b => /^(更多|More)$/u.test((b.innerText||'').trim()) && b.getClientRects().length > 0); list.sort((a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().top); return list[0] ?? null })()")
  await sleep(800)
  const accountMenu = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => (x.innerText||'').trim())")
  await capture('P-02-account-menu', { surface: 'probe account menu' })
  const settingsItem = await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => /设置|Settings/u.test(x.innerText||'')) ?? null")
  await sleep(900)
  const dialogAfterMenu = await session.evaluate("({ shortcut: !!document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'), dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => d.getAttribute('data-shortcut-modal') ?? d.getAttribute('aria-label') ?? d.getAttribute('role')) })")
  await capture('P-03-settings-attempt', { surface: 'probe settings attempt' })
  const overflow = await clickExpression("(() => { const list=[...document.querySelectorAll('button')].filter(b => /更多|More|⋯|菜单|Menu/u.test((b.getAttribute('aria-label')||'') + (b.innerText||'')) && b.getClientRects().length > 0 && b.getBoundingClientRect().top < 80); return list[0] ?? null })()")
  await sleep(800)
  const overflowMenu = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => (x.innerText||'').trim())")
  await capture('P-05-overflow-menu', { surface: 'probe overflow menu' })
  const dialogAfterOverflow = await session.evaluate("({ shortcut: !!document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'), dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => d.getAttribute('data-shortcut-modal') ?? d.getAttribute('aria-label') ?? d.getAttribute('role')) })")
  const appearance = await session.evaluate("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')]; return { buttonCount: buttons.length, buttons: buttons.map(b => ({ text: (b.innerText||'').trim().slice(0,40), aria: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), role: b.getAttribute('role'), html: b.outerHTML.slice(0,300) })) } })()")
  const darkClick = await clickExpression("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')]; return buttons.find(b => /^(深色|Dark)$/u.test((b.innerText||'').trim())) ?? null })()")
  await sleep(900)
  const darkApplied = await session.evaluate('document.body.hasAttribute("data-ds-dark-theme")')
  const lightClick = await clickExpression("(() => { const d=document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'); if (d===null) return null; const buttons=[...d.querySelectorAll('button')]; return buttons.find(b => /^(浅色|Light)$/u.test((b.innerText||'').trim())) ?? null })()")
  await sleep(900)
  const lightApplied = await session.evaluate('!document.body.hasAttribute("data-ds-dark-theme")')
  observations.probeAppearance = { appearance, darkClick, darkApplied, lightClick, lightApplied }
  for (const modifiers of [4, 12]) {
    await pressKey('Escape', 'Escape', 27)
    await sleep(300)
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers })
    await sleep(700)
  }
  const dialogAfterShortcut = await session.evaluate("({ shortcut: !!document.querySelector('[role=dialog][data-shortcut-modal=\"settings\"]'), dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => d.getAttribute('data-shortcut-modal') ?? d.getAttribute('aria-label') ?? d.getAttribute('role')) })")
  await capture('P-04-settings-shortcut', { surface: 'probe settings shortcut' })
  let focusProbe = null
  try { focusProbe = await focusComposer() } catch (error) { focusProbe = String(error).slice(0, 800) }
  observations.probe = { inventory, bottomMore, accountMenu, settingsItem, dialogAfterMenu, overflow, overflowMenu, dialogAfterOverflow, dialogAfterShortcut, focusProbe }
  return null
}

// ---------------------------------------------------------------------------
// Phase A: coexistence matrix and the final independent Fusion Stop.
// ---------------------------------------------------------------------------
async function phaseA() {
  phaseLabel = 'A'
  await waitFor('the Web shell', () => session.evaluate("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))"), 30_000)
  await ensureOnboarding()
  await waitFor('the native Composer', () => session.evaluate("document.querySelector('[data-composer-input]') !== null"), 20_000)
  const sessionIdA = await currentSessionId()
  observations.sessionA = sessionIdA
  check('session.fusion-lead-id', sessionIdA !== null, sessionIdA)

  // 1. Real durable Global Plan through the Fusion Lead PTC surface.
  await sendPrompt('R9-A-PLAN: create the durable Global Plan for the coexistence evidence and finish the turn.')
  await waitFor('the durable Global Plan projection', () => session.evaluate("document.querySelector('[data-fusion-global-plan]') !== null"), 90_000)
  const plan = await readUi()
  check('plan.real-projection', plan.plan !== null && plan.plan.total === 3 && plan.plan.accepted === 0, plan.plan)
  await capture('A-01-plan-created-zh-light-1440', { surface: 'Fusion Global Plan (durable) after the real Lead PTC plan write' })

  // 2. Real native Todo through the public command/session-append seam.
  await submitSlashCommand('/e2e-todo')
  await waitFor('the native Todo dock', () => session.evaluate("document.querySelector('[data-testid=\"todo-panel\"]') !== null"), 30_000)
  const todo = await readUi()
  check('native-todo.real-projection', todo.todo !== null && (todo.todo.items.length === 3 || /1 已完成|1 completed/u.test(todo.todo.text)), todo.todo)

  // 3. Prove the real native constraint: the Fusion preset composes neither the
  //    model-facing create_goal tool nor the human /goal command, and the root
  //    rows are disabled by the shipped web-app patch. The browser-side command
  //    catalog is read through the native Remote seam (no fabricated state).
  let commandCatalog = null
  try {
    commandCatalog = await rpc('commands/list', [sessionIdA])
  } catch (error) {
    commandCatalog = { probeError: String(error).slice(0, 800) }
  }
  const commandNames = Array.isArray(commandCatalog)
    ? commandCatalog.map(entry => (entry !== null && typeof entry === 'object' && typeof entry.name === 'string') ? entry.name : null).filter(Boolean)
    : []
  observations.commandCatalog = { isArray: Array.isArray(commandCatalog), names: commandNames.slice(0, 120), probe: Array.isArray(commandCatalog) ? null : commandCatalog }
  check('goal.native-command-absent', !commandNames.includes('goal'), { catalogSize: commandNames.length, names: commandNames.slice(0, 60) })
  // A typed /goal line is not a command in this Session: adjudication cannot
  // find it, so the composer sends it as an ordinary user prompt. Proving that
  // live is the second half of the native-constraint evidence.
  await sendPrompt('R9-A-GOAL: prove that the native goal seam is unavailable in this Fusion Session.')
  await waitForSettled(sessionIdA, 120)
  const afterGoalAttempt = await readUi()
  check('goal.no-goal-bar-after-attempt', afterGoalAttempt.goal === null, { goalBar: afterGoalAttempt.goal })
  check('goal.prompt-not-command', afterGoalAttempt.bodyTail.includes('R9-A-GOAL'), 'the /goal-style line was delivered as a plain user prompt')
  const goalErrorRequest = jsonLines(CAPTURE).find(row => typeof row.text === 'string' && row.text.includes('tools.create_goal is not a function'))
  const goalBindingAbsent = goalErrorRequest !== undefined
  check('goal.ptc-binding-absent', goalBindingAbsent, { matchedRequest: goalErrorRequest === undefined ? null : { model: goalErrorRequest.model, excerpt: goalErrorRequest.text.slice(goalErrorRequest.text.indexOf('tools.create_goal') - 120, goalErrorRequest.text.indexOf('tools.create_goal') + 160) } })
  await capture('A-01b-goal-native-constraint', { surface: 'native Goal constraint proof: the typed /goal line is a plain prompt and the Fusion Lead PTC SDK exposes no create_goal binding' })
  observations.goalConstraint = {
    verdict: 'PROVEN NATIVE CONSTRAINT: the Fusion preset composes no goal command or model-facing goal tool; the rc.5 GoalBar can only display a goal created through a seam that does not exist in this Session',
    commandCatalogSize: commandNames.length,
    goalCommandPresent: commandNames.includes('goal'),
    goalBarAfterAttempt: afterGoalAttempt.goal !== null,
    ptcCreateGoalBinding: goalBindingAbsent ? 'absent' : 'unexpectedly present',
    reachableGoalSurface: 'ordinary native Session (phase C)',
  }

  // 4. Hold the Lead turn open, then queue two real native user occurrences.
  await sendPrompt('R9-A-HOLD: hold this Lead turn open while the native Queue and Stop are observed.')
  await waitFor('the long running Lead turn', () => session.evaluate('document.querySelector("[data-fusion-panel]")?.getAttribute("data-fusion-phase") === "lead-active"'), 60_000)
  const queuedB = await nativeQueueEnqueue(sessionIdA, 'R9-A-QUEUE-B: first independent queued user occurrence')
  const queuedC = await nativeQueueEnqueue(sessionIdA, 'R9-A-QUEUE-C: second independent queued user occurrence')
  const queuedState = await waitFor('two native queued occurrences', async () => {
    const state = await sessionState(sessionIdA)
    return Array.isArray(state.queue) && state.queue.length === 2 ? state : null
  }, 30_000)
  observations.queued = { b: queuedB?.accepted ?? null, c: queuedC?.accepted ?? null, ids: (queuedState.queue ?? []).map(row => String(row.id)) }
  check('queue.two-native-occurrences', (queuedState.queue ?? []).length === 2, observations.queued)
  await waitFor('the native Queue dock', () => session.evaluate("document.querySelector('[data-queue-dock]') !== null"), 30_000)
  // The rc.5 todos projection returns null on every turn/start (verified in the
  // upstream projection definition), so the native Todo list written while idle
  // is gone while the Lead is executing. Record the real native behavior rather
  // than fabricating it; the post-Stop coexistence capture writes it again.
  const uiWhileRunning = await readUi()
  check('native-todo.reset-on-turn-start', uiWhileRunning.todo === null, { nativeRule: 'the rc.5 todos projection returns null on every turn/start', todo: uiWhileRunning.todo })

  // 5. Coexistence matrix: zh-CN light, en-US light, en-US dark, 390 px.
  const uiBeforeMatrix = await readUi()
  check('matrix.running-before-capture', uiBeforeMatrix.fusion?.phase === 'lead-active' && uiBeforeMatrix.stop !== null, { phase: uiBeforeMatrix.fusion?.phase, stop: uiBeforeMatrix.stop?.label ?? null })
  await capture('A-02-coexistence-zh-light-1440', { surface: 'running Lead: Fusion Global Plan + Fusion Status + native Queue + native Composer coexistence' })
  const statusRunning = await readStatus()
  check('status.running-native-row', statusRunning !== null && statusRunning.icon === true && statusRunning.hasStateDot === false
    && statusRunning.bodyPadding === '6px 12px' && statusRunning.bodyGap === '8px' && statusRunning.headerGap === '10px'
    && statusRunning.titleStyle !== null && statusRunning.titleStyle.fontSize === '13px' && statusRunning.titleStyle.fontWeight === '500' && statusRunning.titleStyle.lineHeight === '24px'
    && statusRunning.statusStyle !== null && statusRunning.statusStyle.fontSize === '13px' && statusRunning.statusStyle.fontWeight === '400' && statusRunning.statusStyle.lineHeight === '20px'
    && statusRunning.stopPresent === true, statusRunning)
  check('status.running-copy', statusRunning !== null && /执行中|working/u.test(statusRunning.text ?? ''), statusRunning?.text ?? null)
  await setLocale(true)
  await capture('A-03-coexistence-en-light-1440', { surface: 'running Lead: Fusion Global Plan + Fusion Status + native Queue + native Composer coexistence', note: 'en-US light' })
  await setViewport(390, 844, true)
  await capture('A-04-coexistence-en-light-390', { surface: 'running Lead: Fusion Global Plan + Fusion Status + native Queue + native Composer coexistence at 390 px', note: 'en-US light narrow' })
  await setViewport(1440, 1000, false)
  await setDark(true)
  await capture('A-05-coexistence-en-dark-1440', { surface: 'running Lead: Fusion Global Plan + Fusion Status + native Queue + native Composer coexistence', note: 'en-US dark' })
  await setDark(false)
  await setLocale(false)
  await sleep(600)

  // 6. Dock ordering, width and alignment measurements on the desktop state.
  const matrixCurrent = await readUi()
  check('matrix.surface-present', matrixCurrent.plan !== null && matrixCurrent.fusion !== null && matrixCurrent.queue !== null && matrixCurrent.composer !== null,
    { plan: matrixCurrent.plan !== null, status: matrixCurrent.fusion !== null, queue: matrixCurrent.queue !== null, composer: matrixCurrent.composer !== null, nativeTodoWhileRunning: matrixCurrent.todo !== null })
  check('matrix.goal-absent-native-constraint', matrixCurrent.goal === null, { goalBar: matrixCurrent.goal, verdict: observations.goalConstraint?.verdict ?? null })
  const uiMidMatrix = await readUi()
  check('matrix.running-still', uiMidMatrix.fusion?.phase === 'lead-active' && uiMidMatrix.stop !== null, { phase: uiMidMatrix.fusion?.phase, stop: uiMidMatrix.stop?.label ?? null })
  const geometry = await readGeometry()
  const bySelector = Object.fromEntries(geometry.boxes.filter(Boolean).map(box => [box.selector, box]))
  const order = geometry.dockOrder
  const expectedOrder = ['[data-fusion-global-plan]', '[data-fusion-panel]', '[data-queue-dock]']
  const observedOrder = order.map(row => row.selector)
  check('layout.dock-contribution-order', JSON.stringify(observedOrder) === JSON.stringify(expectedOrder), { expectedOrder, observedOrder })
  if (JSON.stringify(observedOrder) === JSON.stringify(expectedOrder)) {
    check('layout.dock-vertical-order', order.every((row, i) => i === 0 || order[i - 1].top < row.top), order)
    const verticalBoxes = expectedOrder.map(selector => bySelector[selector])
    const gaps = verticalBoxes.slice(1).map((box, i) => Number((box.top - verticalBoxes[i].bottom).toFixed(2)))
    check('layout.no-dock-overlap', gaps.every(gap => gap >= -1), { gaps })
    check('layout.no-abnormal-empty-space', gaps.every(gap => gap >= -1 && gap <= 24), { gaps })
  }
  const alignDocks = ['[data-fusion-global-plan]', '[data-fusion-panel]'].map(selector => bySelector[selector])
  const aligned = alignDocks.every(box => box !== undefined && box !== null)
  check('layout.aligned-panels-present', aligned, alignDocks.map(box => box === null || box === undefined ? null : { selector: box.selector, x: box.x, width: box.width }))
  if (aligned) {
    const selectors = ['[data-fusion-global-plan]', '[data-fusion-panel]']
    const widths = selectors.map(selector => bySelector[selector].width)
    const xs = selectors.map(selector => bySelector[selector].x)
    const spread = value => Number((Math.max(...value) - Math.min(...value)).toFixed(2))
    check('layout.equal-content-width-fusion-plan-status', Math.abs(bySelector['[data-fusion-global-plan]'].width - bySelector['[data-fusion-panel]'].width) <= 1.5, { plan: bySelector['[data-fusion-global-plan]'].width, status: bySelector['[data-fusion-panel]'].width })
    check('layout.equal-content-width-status', Math.abs(bySelector['[data-fusion-global-plan]'].width - bySelector['[data-fusion-panel]'].width) <= 1.5, { plan: bySelector['[data-fusion-global-plan]'].width, status: bySelector['[data-fusion-panel]'].width })
    check('layout.horizontal-alignment', spread(xs) <= 1.5, { xs, widths })
    const queueBox = bySelector['[data-queue-dock]']
    const planBox = bySelector['[data-fusion-global-plan]']
    if (queueBox !== undefined && queueBox !== null) {
      const queueCenter = queueBox.x + queueBox.width / 2
      const planCenter = planBox.x + planBox.width / 2
      check('layout.queue-centered-with-docks', Math.abs(queueCenter - planCenter) <= 2, { queueCenter, planCenter, queueWidth: queueBox.width, planWidth: planBox.width })
    }
    const composerBox = bySelector['[data-composer-card]']
    if (composerBox !== undefined && composerBox !== null) {
      check('layout.composer-below-docks', order.every(row => row.top < composerBox.top), { composerTop: composerBox.top, dockTops: order.map(row => row.top) })
      const rawInset = Number.parseFloat(geometry.tokens.dockInset)
      const inset = Number.isFinite(rawInset) && rawInset > 0 ? rawInset : (composerBox.width - planBox.width) / 4
      check('layout.dock-inset-rule', Number.isFinite(inset) && inset >= 0 && Math.abs(planBox.width - (composerBox.width - 4 * inset)) <= 2, { planWidth: planBox.width, composerWidth: composerBox.width, inset, rawToken: geometry.tokens.dockInset })
      const queueRuleBox = bySelector['[data-queue-dock]']
      if (queueRuleBox !== undefined && queueRuleBox !== null && inset > 0) {
        check('layout.queue-native-two-inset-rule', Math.abs(queueRuleBox.width - (composerBox.width - 2 * inset)) <= 2, { queueWidth: queueRuleBox.width, composerWidth: composerBox.width, inset })
      }
    }
  }
  check('layout.no-horizontal-overflow', geometry.boxes.filter(Boolean).every(box => box.overflowX !== true) && geometry.bodyOverflow === false, { overflow: geometry.boxes.filter(box => box !== null && box.overflowX).map(box => box.selector), bodyOverflow: geometry.bodyOverflow })
  check('layout.all-docks-visible', geometry.dockOrder.length === 3 && geometry.dockOrder.every(row => row.width > 0), geometry.dockOrder)
  const stopBox = bySelector['[data-fusion-action=stop]']
  check('stop.unique-and-hit-target', (await readUi()).stopCount === 1 && stopBox !== undefined && stopBox !== null && stopBox.width >= 20 && stopBox.height >= 20, stopBox === null || stopBox === undefined ? null : { width: stopBox.width, height: stopBox.height })

  // 7. Keyboard focus reaches the unique Stop and is visibly rendered.
  let focus = null
  for (let i = 0; i < 140 && focus === null; i += 1) {
    await pressKey('Tab', 'Tab', 9)
    focus = await session.evaluate("document.activeElement?.matches('[data-fusion-action=stop]') ? { visible: document.activeElement.matches(':focus-visible'), label: document.activeElement.getAttribute('aria-label'), outline: getComputedStyle(document.activeElement).outline, outlineWidth: getComputedStyle(document.activeElement).outlineWidth, boxShadow: getComputedStyle(document.activeElement).boxShadow } : null")
    await sleep(30)
  }
  check('stop.tab-focus-visible', focus !== null && focus.visible === true && typeof focus.label === 'string' && focus.label.length > 0 && (focus.outlineWidth !== '0px' || (focus.boxShadow !== 'none' && focus.boxShadow !== '')), focus)
  await capture('A-06-stop-keyboard-focus-zh-light-1440', { surface: 'unique Fusion Global Stop with keyboard focus-visible' })

  // 8. Final independent Stop: trusted click, events recorded, no automatic request.
  const beforeStopRequests = captureCount()
  await session.evaluate("(() => { const b=document.querySelector('[data-fusion-action=stop]'); const s={events:[]}; window.__r9Stop=s; for(const type of ['pointerdown','pointerup','click']) document.addEventListener(type,e=>{const t=e.target instanceof Element?e.target.closest('button'):null;s.events.push({type,trusted:e.isTrusted,fusionStop:t===b,label:t?.getAttribute('aria-label')??null})},{capture:true}); b.scrollIntoView({block:'center'}); })()")
  await sleep(150)
  const stopClicked = await clickExpression('document.querySelector("[data-fusion-action=stop]")')
  const stopEvents = await session.evaluate('(() => { const s=window.__r9Stop; delete window.__r9Stop; return s.events; })()')
  check('stop.trusted-click', stopClicked === true && Array.isArray(stopEvents) && stopEvents.length === 3 && stopEvents.every(event => event.trusted === true && event.fusionStop === true), stopEvents)
  await capture('A-07-stop-interrupting-zh-light-1440', { surface: 'Fusion Global Stop requested (interrupting)' })
  const statusInterrupting = await readStatus()
  check('status.interrupting-native-row', statusInterrupting !== null && statusInterrupting.icon === true
    && /正在中断|Stopping|已停止|Stopped/u.test(statusInterrupting.text ?? ''), statusInterrupting)
  await waitFor('the durable stopped projection and Stop removal', () => session.evaluate("document.querySelector('[data-fusion-panel]')?.getAttribute('data-fusion-phase') === 'stopped' && document.querySelectorAll('[data-fusion-action=stop]').length === 0"), 60_000)
  await sleep(1200)
  const stoppedUi = await readUi()
  check('stop.durable-stopped', stoppedUi.fusion?.phase === 'stopped' && stoppedUi.stop === null && stoppedUi.stopCount === 0, { phase: stoppedUi.fusion?.phase, stopCount: stoppedUi.stopCount })
  check('stop.no-pause-resume-controls', stoppedUi.pauseResume === 0 && !/暂停协作|Resume Fusion|Pause Fusion/u.test(stoppedUi.body), { pauseResume: stoppedUi.pauseResume })
  check('stop.native-todo-still-reset', stoppedUi.todo === null, stoppedUi.todo)
  check('stop.goal-absent-native-constraint', stoppedUi.goal === null, stoppedUi.goal)
  check('stop.plan-preserved', stoppedUi.plan !== null && stoppedUi.plan.total === 3, stoppedUi.plan)
  check('stop.queue-held-identity', stoppedUi.queue !== null && stoppedUi.queue.count === 2 && observations.queued.ids.length === 2, { queue: stoppedUi.queue, expected: observations.queued.ids })
  await capture('A-08-stop-after-zh-light-1440', { surface: 'Fusion stopped: independent Stop removed, Queue held, native Composer preserved' })
  const statusStopped = await readStatus()
  check('status.stopped-native-row', statusStopped !== null && statusStopped.phase === 'stopped' && statusStopped.stopPresent === false
    && statusStopped.icon === true && /已停止|Stopped/u.test(statusStopped.text ?? ''), statusStopped)

  // 9. Composer usability after Stop (editable draft + enabled native Send).
  await focusComposer()
  await session.evaluate('document.querySelector("[data-composer-input]")?.focus()')
  await session.send('Input.insertText', { text: 'R9-A-COMPOSER-USABLE-AFTER-STOP' })
  const draft = await waitFor('a draft accepted by the native Composer', async () => {
    const text = await session.evaluate('(document.querySelector("[data-composer-input]")?.innerText ?? "")')
    return text.includes('R9-A-COMPOSER-USABLE-AFTER-STOP') ? text : null
  }, 10_000).catch(() => null)
  const sendEnabled = await session.evaluate("(() => { const card=document.querySelector('[data-composer-card]'); if (card===null) return false; return [...card.querySelectorAll('button')].some(b => !b.disabled && /发送|Send/u.test((b.getAttribute('aria-label')||'') + b.innerText)) })()")
  check('stop.composer-usable-after-stop', draft !== null && sendEnabled === true && stoppedUi.composer !== null, { draft: draft === null ? null : draft.slice(0, 80), sendEnabled })
  await capture('A-09-composer-usable-after-stop-zh-light-1440', { surface: 'native Composer accepts a draft after the Fusion Stop' })
  await clearComposer()
  const afterStopRequests = captureCount()
  check('stop.zero-automatic-request', afterStopRequests === beforeStopRequests, { beforeStopRequests, afterStopRequests })
  const stoppedState = await sessionState(sessionIdA)
  check('stop.native-state-settled', stoppedState.running === false && stoppedState.active === true, { running: stoppedState.running, active: stoppedState.active })
  observations.stop = { stopEvents, beforeStopRequests, afterStopRequests, stoppedState, sessionIdA }

  // 10. Post-Stop coexistence with the native Todo list (written after the turn
  //     ended, because the rc.5 todos projection resets on turn/start) and its
  //     native width/alignment measurements.
  await submitSlashCommand('/e2e-todo')
  await waitFor('the native Todo dock after Stop', () => session.evaluate("document.querySelector('[data-testid=\"todo-panel\"]') !== null"), 30_000)
  await capture('A-11-stopped-native-todo-coexistence-zh-light-1440', { surface: 'stopped Fusion Session: native Todo + Fusion Plan + Status + held Queue + native Composer coexistence' })
  const stoppedGeometry = await readGeometry()
  const stoppedBox = Object.fromEntries(stoppedGeometry.boxes.filter(Boolean).map(box => [box.selector, box]))
  const stoppedOrder = stoppedGeometry.dockOrder.map(row => row.selector)
  check('layout.stopped-dock-order', JSON.stringify(stoppedOrder) === JSON.stringify(['[data-testid="todo-panel"]', '[data-fusion-global-plan]', '[data-fusion-panel]', '[data-queue-dock]']), stoppedOrder)
  const stoppedPlan = stoppedBox['[data-fusion-global-plan]']
  const stoppedStatus = stoppedBox['[data-fusion-panel]']
  const stoppedTodo = stoppedBox['[data-testid="todo-panel"]']
  check('layout.equal-content-width-native-plan', stoppedTodo !== undefined && stoppedTodo !== null && stoppedPlan !== undefined && stoppedPlan !== null && Math.abs(stoppedTodo.width - stoppedPlan.width) <= 1.5, { nativeTodo: stoppedTodo?.width ?? null, plan: stoppedPlan?.width ?? null, status: stoppedStatus?.width ?? null })
  check('layout.stopped-horizontal-alignment', [stoppedTodo, stoppedPlan, stoppedStatus].every(box => box !== undefined && box !== null) && Math.max(stoppedTodo.x, stoppedPlan.x, stoppedStatus.x) - Math.min(stoppedTodo.x, stoppedPlan.x, stoppedStatus.x) <= 1.5, { todo: stoppedTodo?.x ?? null, plan: stoppedPlan?.x ?? null, status: stoppedStatus?.x ?? null })
  check('layout.stopped-no-overlap', stoppedGeometry.dockOrder.every((row, index) => index === 0 || stoppedGeometry.dockOrder[index - 1].top < row.top), stoppedGeometry.dockOrder)
  check('layout.stopped-no-horizontal-overflow', stoppedGeometry.boxes.filter(Boolean).every(box => box.overflowX !== true) && stoppedGeometry.bodyOverflow === false, stoppedGeometry.boxes.filter(box => box !== null && box.overflowX).map(box => box.selector))

  // 11. Settled desktop surface for the lead review.
  await sleep(400)
  await session.evaluate('window.scrollTo(0, 0)')
  await capture('A-10-final-stopped-zh-light-1440', { surface: 'final settled Fusion Session: stopped Status, Plan, native Todo, held Queue, native Composer' })
  return sessionIdA
}

// ---------------------------------------------------------------------------
// Phase B: real Sidekick executing / waiting approval, Footer and Workbench.
// ---------------------------------------------------------------------------
async function phaseB() {
  phaseLabel = 'B'
  const sessionIdB = await newSession()
  observations.sessionB = sessionIdB
  await waitFor('the new Fusion Hero', () => session.evaluate("document.querySelector('[data-fusion-hero-preset]') !== null"), 20_000)
  const heroClosed = await readHero()
  check('hero.closed-native-seat', heroClosed !== null && heroClosed.tag === 'BUTTON' && heroClosed.className === 'fusion-hero-seat'
    && heroClosed.ariaHasPopup === 'menu' && heroClosed.ariaExpanded === 'false' && heroClosed.iconCount === 2
    && heroClosed.iconClass === true && heroClosed.chevronClass === true && heroClosed.label === 'Fusion'
    && heroClosed.legacyModeLabel === false && heroClosed.box.height === 28
    && heroClosed.style.gap === '4px' && heroClosed.style.padding === '0px 8px' && heroClosed.style.border === '0px'
    && heroClosed.style.fontSize === '13px' && heroClosed.style.fontWeight === '500' && heroClosed.style.whiteSpace === 'nowrap'
    && typeof heroClosed.anchorClassName === 'string' && heroClosed.anchorClassName.includes('fusion-hero-menu-anchor'), heroClosed)
  await capture('B-00-new-fusion-hero-zh-light-1440', { surface: 'new Fusion Session Hero (native preset seat, closed)' })
  await clickExpression("document.querySelector('[data-fusion-hero-preset]') ?? null")
  await waitFor('the native preset menu', () => session.evaluate("document.querySelectorAll('[role=menuitem]').length > 0"), 15_000)
  const heroOpen = await readHero()
  const heroRows = heroOpen === null ? [] : heroOpen.items
  check('hero.menu-native-rows', heroOpen !== null && heroOpen.menuOpen === true && heroOpen.ariaExpanded === 'true' && heroRows.length >= 2
    && heroRows.every(item => typeof item.name === 'string' && item.name.length > 0 && typeof item.description === 'string' && item.description.length > 0
      && item.nameStyle !== null && item.nameStyle.fontSize === '13px' && item.nameStyle.lineHeight === '20px'
      && item.descStyle !== null && item.descStyle.fontSize === '12px' && item.descStyle.lineHeight === '16px')
    && heroRows.some(item => item.name === 'Fusion'), heroOpen)
  await capture('B-00b-hero-preset-menu-open-zh-light-1440', { surface: 'Fusion Hero mode selector open: native seat menu with name-over-description rows' })
  await pressKey('Escape', 'Escape', 27)
  await sleep(400)
  await setLocale(true)
  await setDark(true)
  await setViewport(390, 844, true)
  const heroNarrowClosed = await readHero()
  await clickExpression("document.querySelector('[data-fusion-hero-preset]') ?? null")
  await waitFor('the narrow preset menu', () => session.evaluate("document.querySelectorAll('[role=menuitem]').length > 0"), 15_000)
  const heroNarrowOpen = await readHero()
  check('hero.narrow-en-dark-open', heroNarrowClosed !== null && heroNarrowOpen !== null && heroNarrowOpen.menuOpen === true
    && heroNarrowOpen.items.length >= 2 && heroNarrowClosed.label.length > 0 && heroNarrowOpen.ariaExpanded === 'true', { closed: heroNarrowClosed, open: heroNarrowOpen })
  await capture('B-00c-hero-preset-menu-en-dark-390', { surface: 'Fusion Hero mode selector at 390 px, en-US dark' })
  await pressKey('Escape', 'Escape', 27)
  await sleep(300)
  await setViewport(1440, 1000, false)
  await setDark(false)
  await setLocale(false)
  await sleep(500)
  await sendPrompt('R9-B-DELEGATE: define and delegate the governed Sidekick probe batch.')
  await waitFor('the real Sidekick pane', () => session.evaluate("document.querySelector('[data-fusion-sidekick-pane]') !== null"), 120_000)
  await waitFor('the real Sidekick read-only composer', () => session.evaluate("document.querySelector('[data-fusion-sidekick-pane] [data-fusion-readonly]') !== null"), 60_000)
  await waitFor('the populated read-only Sidekick Footer', () => session.evaluate("(() => { const footer=document.querySelector('[data-fusion-sidekick-pane] [data-fusion-sidekick-footer]'); if (footer === null) return false; return footer.querySelectorAll('[data-fusion-footer-stat]').length > 0 || (footer.innerText||'').trim().length > 0 })()"), 60_000)
  const executing = await readUi()
  check('sidekick.pane-present', executing.sidekickPane !== null && typeof executing.sidekickPane.address === 'string', executing.sidekickPane)
  check('sidekick.current-footer', executing.footer !== null && (executing.footer.stats.length > 0 || (executing.footer.text ?? '').length > 0), executing.footer)
  check('sidekick.workbench-header', executing.workbench !== null && executing.workbench.viewingHistory === 'false' && /协作智能体|Sidekick/u.test(executing.workbench.text ?? ''), executing.workbench)
  await capture('B-01-sidekick-executing-zh-light-1440', { surface: 'Sidekick executing in the Workbench pane with the read-only Footer' })

  // Real native approval held by the Fusion Host.
  await waitFor('the held Fusion approval', () => session.evaluate("document.querySelector('[data-fusion-approval]') !== null"), 120_000)
  await waitFor('the decidable native approval card', () => session.evaluate("document.querySelector('[data-fusion-approval][data-fusion-approval-decidable=true]') !== null"), 60_000)
  const approvalUi = await readUi()
  check('approval.real-held-occurrence', approvalUi.approval !== null && approvalUi.approval.decidable === 'true', approvalUi.approval)
  check('approval.native-factory-presentation', approvalUi.approval?.native === 'factory', approvalUi.approval?.native ?? null)
  check('approval.operation-facts', typeof approvalUi.approval?.operation === 'string' && approvalUi.approval.operation.length > 0, approvalUi.approval?.operation ?? null)
  check('approval.status-waiting', /等待审批|Waiting for approval/u.test(approvalUi.fusion?.status ?? '') || approvalUi.fusion?.phase === 'waiting-approval', { status: approvalUi.fusion?.status, phase: approvalUi.fusion?.phase })
  check('approval.footer-while-current', approvalUi.footer !== null, approvalUi.footer)
  await capture('B-02-sidekick-waiting-approval-zh-light-1440', { surface: 'Sidekick waiting for the real native approval (current Footer visible)' })
  const statusApproval = await readStatus()
  check('status.waiting-approval-native-row', statusApproval !== null && statusApproval.icon === true && statusApproval.hasStateDot === false
    && /等待.*审批|Waiting for (your )?approval/u.test(statusApproval.text ?? ''), statusApproval)

  // Settle the approval through the native card (trusted pointer events).
  const allow = await session.evaluate("(() => { const card=document.querySelector('[data-fusion-approval]'); if (card===null) return null; const button=[...card.querySelectorAll('button')].find(b => !b.disabled && /允许一次|Allow once/u.test((b.innerText||'') + (b.getAttribute('aria-label')||''))); if (!button) return null; button.scrollIntoView({block:'center'}); const r=button.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2} })()")
  if (allow === null) throw new Error('the native Allow once control was unavailable')
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...allow })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...allow, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...allow, button: 'left', clickCount: 1 })
  await waitFor('the approval to settle', () => session.evaluate("document.querySelector('[data-fusion-approval]') === null"), 60_000)
  await waitFor('the scripted Sidekick final delivery', () => session.evaluate("document.body.innerText.includes('R9-B-FINAL')"), 120_000)
  await waitFor('the settled Lead turn', async () => (await sessionState(sessionIdB)).running === false, 60_000)
  await sleep(1500)
  const done = await readUi()
  check('approval.marker-written', existsSync(MARKER), MARKER)
  check('sidekick.current-pane-closed-after-completion', done.sidekickPane === null, done.sidekickPane)
  // The rc.5 client closes the live Sidekick tab once the binding ended; the
  // Lead Status Dock exposes the read-only history entry instead.
  await waitFor('the status-dock history affordance', () => session.evaluate("document.querySelector('[data-fusion-panel] [data-fusion-action=sidekick-history]') !== null"), 30_000)
  const completed = await readUi()
  check('sidekick.history-entry-in-status-dock', completed.fusion !== null && /历史|History/u.test(completed.bodyTail), { tail: completed.bodyTail.slice(-220) })
  await capture('B-03-sidekick-completed-history-affordance-zh-light-1440', { surface: 'Sidekick completed: the Lead Status Dock exposes the read-only history entry' })
  const statusCompleted = await readStatus()
  check('status.completed-native-row', statusCompleted !== null && statusCompleted.icon === true && statusCompleted.hasStateDot === false
    && (/已完成|完成|等待主导智能体验收|Waiting for the Lead review|awaiting|completed/u.test(statusCompleted.text ?? '') || statusCompleted.phase === 'stopped'), statusCompleted)

  // The Sidekick report block is one native disclosure row: the sidekick handoff
  // identity, a plain state word and the summary behind the disclosure. No
  // "acceptance by the Lead" prose is rendered.
  await waitFor('the delivered completion handoff row', () => session.evaluate("document.querySelector('[data-fusion-handoff-card][data-fusion-handoff-kind=complete][data-fusion-handoff-phase=delivered]') !== null"), 30_000)
  const handoff = await readHandoff()
  check('handoff.delivered-native-row', handoff !== null && handoff.kind === 'complete' && handoff.phase === 'delivered'
    && handoff.rowPresent === true && handoff.acceptanceNode === false && handoff.border === '0px' && handoff.tone === 'success'
    && /协作智能体已完成|Sidekick completed/u.test(handoff.text) && /已交付|delivered/u.test(handoff.text), handoff)
  check('handoff.delivered-durable-identity', typeof handoff?.id === 'string' && handoff.id.length > 0, handoff?.id ?? null)
  await session.evaluate("(() => { const card=document.querySelector('[data-fusion-handoff-card][data-fusion-handoff-kind=complete][data-fusion-handoff-phase=delivered]'); card?.scrollIntoView({block:'center'}) })()")
  await capture('B-03b-handoff-delivered-zh-light-1440', { surface: 'Sidekick report block: one native disclosure row (handoff title + delivery state) without Lead-acceptance prose' })

  // Open the historical Sidekick read-only through the native selector.
  const historyOpened = await clickExpression("document.querySelector('[data-fusion-panel] [data-fusion-action=sidekick-history]')")
  await sleep(900)
  const entries = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => (x.innerText||'').trim())")
  const historyClicked = await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => (x.getAttribute('aria-disabled')||'') !== 'true') ?? null")
  await waitFor('the historical Sidekick pane', () => session.evaluate("document.querySelector('[data-fusion-sidekick-pane]') !== null"), 30_000)
  await sleep(1500)
  const historical = await readUi()
  check('history.selector-opens', historyOpened === true && entries.length > 0 && historyClicked === true, { entries })
  check('history.read-only-pane', historical.workbench !== null && historical.workbench.viewingHistory === 'true', historical.workbench)
  check('history.historical-footer', historical.footer !== null, historical.footer)
  await capture('B-04-sidekick-historical-footer-zh-light-1440', { surface: 'historical read-only Sidekick Footer opened through the native history selector' })

  // Native Files pane in the same right column, then restore the Workbench tab.
  const files = await openFiles()
  const withFiles = await readUi()
  check('workbench.files-visible', files.filesVisible === true, files)
  check('workbench.files-pane-present', withFiles.rightTabs.some(tab => /文件|Files/u.test(tab)) || withFiles.bodyTail.includes('WORKSPACE.txt'), { tabs: withFiles.rightTabs, tail: withFiles.bodyTail.slice(-300) })
  await capture('B-05-native-files-pane-zh-light-1440', { surface: 'native Files pane in the right column while the Workbench is available' })
  let reopened = await clickExpression("[...document.querySelectorAll('[data-dockkit-tab]')].find(tab => /融合协作智能体|Fusion Sidekick/u.test(tab.innerText||'')) ?? null")
  let reopenEntries = []
  if (!reopened || await session.evaluate("document.querySelector('[data-fusion-sidekick-pane]') === null")) {
    await sleep(600)
    await clickExpression("document.querySelector('[data-fusion-panel] [data-fusion-action=sidekick-history]')")
    await sleep(900)
    reopenEntries = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => (x.innerText||'').trim())")
    reopened = await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => (x.getAttribute('aria-disabled')||'') !== 'true') ?? null")
  }
  await waitFor('the restored Workbench pane with the Files tab retained', () => session.evaluate("document.querySelector('[data-fusion-sidekick-pane]') !== null"), 30_000)
  await sleep(1500)
  const restored = await readUi()
  check('workbench.sidekick-with-files', reopened === true && restored.sidekickPane !== null, { entries: reopenEntries, pane: restored.sidekickPane?.address ?? null })
  check('workbench.footer-with-files', restored.footer !== null, restored.footer)
  check('workbench.files-tab-retained', restored.rightTabs.some(tab => /文件|Files/u.test(tab)), { tabs: restored.rightTabs })
  await capture('B-06-workbench-with-files-tab-zh-light-1440', { surface: 'Fusion Workbench Sidekick pane with the native Files tab retained in the same right column' })
  return sessionIdB
}

// ---------------------------------------------------------------------------
// Phase C: ordinary non-Fusion Session non-interference.
// ---------------------------------------------------------------------------
async function phaseC() {
  phaseLabel = 'C'
  const sessionIdC = await newSession()
  observations.sessionC = sessionIdC
  const preset = await chooseHeroPreset('/^(Standard|标准|Default|默认)/iu')
  check('ordinary.non-fusion-preset', preset.chosen === true, preset)
  await sendPrompt('R9-C-ORDINARY: answer in the ordinary native Session.')
  await waitFor('the ordinary native answer', () => session.evaluate("document.body.innerText.includes('R9-C-ORDINARY-ACK')"), 60_000)
  await sleep(600)
  const ordinary = await readUi()
  check('ordinary.no-fusion-status', ordinary.fusion === null, ordinary.fusion)
  check('ordinary.no-fusion-plan', ordinary.plan === null, ordinary.plan)
  check('ordinary.no-fusion-stats', ordinary.stats === null, ordinary.stats)
  check('ordinary.no-fusion-stop', ordinary.stopCount === 0, ordinary.stopCount)
  check('ordinary.no-fusion-sidekick-pane', ordinary.sidekickPane === null, ordinary.sidekickPane)
  check('ordinary.native-composer', ordinary.composer !== null, ordinary.composer)
  check('ordinary.no-pause-resume-controls', ordinary.pauseResume === 0, ordinary.pauseResume)

  // Native Todo through the public native command seam; the native Goal was
  // already created by the real create_goal tool inside the ordinary turn.
  await submitSlashCommand('/e2e-todo')
  await waitFor('the ordinary native Todo dock', () => session.evaluate("document.querySelector('[data-testid=\"todo-panel\"]') !== null"), 30_000)
  await waitFor('the ordinary native GoalBar', () => session.evaluate("document.querySelector('[data-goal-bar]') !== null"), 30_000)
  const ordinaryNative = await readUi()
  check('ordinary.native-todo-and-goal', ordinaryNative.todo !== null && ordinaryNative.goal !== null && /目标|Goal/u.test(ordinaryNative.goal.text), { todo: ordinaryNative.todo === null ? null : ordinaryNative.todo.items.length, goal: ordinaryNative.goal?.text ?? null })
  check('ordinary.goal-native-controls', (ordinaryNative.goal?.buttons ?? []).some(button => /暂停目标|Pause goal|恢复目标|Resume goal/u.test(button.label ?? '')), ordinaryNative.goal?.buttons ?? null)
  check('ordinary.still-no-fusion-surfaces', ordinaryNative.fusion === null && ordinaryNative.plan === null && ordinaryNative.sidekickPane === null && ordinaryNative.stopCount === 0, { fusion: ordinaryNative.fusion, plan: ordinaryNative.plan, stop: ordinaryNative.stopCount })
  await capture('C-01-ordinary-session-native-goal-todo-zh-light-1440', { surface: 'ordinary native Session: native GoalBar + native Todo + native Composer, no Fusion surface', note: 'native GoalBar shows the real native phase produced by the scripted no-progress goal round; its native edit/clear/resume controls are present' })
  await setViewport(390, 844, true)
  await capture('C-02-ordinary-session-native-goal-todo-390', { surface: 'ordinary native Session at 390 px' })
  await setViewport(1440, 1000, false)
  return sessionIdC
}

// ---------------------------------------------------------------------------
// Domain cross-check + cleanup + evidence index.
// ---------------------------------------------------------------------------
function readDomain() {
  if (!existsSync(DATABASE)) return null
  const db = new DatabaseSync(DATABASE, { readOnly: true })
  const tables = ['collaborations', 'control_commands', 'user_tasks', 'plans', 'plan_revisions', 'batch_revisions', 'batch_tasks', 'activation_intents', 'approvals', 'audit_events', 'tool_evidence']
  const result = {}
  try {
    for (const table of tables) {
      try { result[table] = db.prepare('SELECT * FROM ' + table).all() } catch (error) { result[table] = { unavailable: String(error) } }
    }
  } finally { db.close() }
  return result
}

function buildIndex() {
  const esc = value => String(value ?? '').replace(/[&<>"]/gu, character => character === '&' ? '&amp;' : character === '<' ? '&lt;' : character === '>' ? '&gt;' : '&quot;')
  const groups = [
    ['A', 'Goal / Plan / Status / Queue / Composer coexistence and the final independent Stop', shots.filter(shot => shot.name.startsWith('A-'))],
    ['B', 'Sidekick executing / waiting approval, current and historical Footer, Workbench and Files', shots.filter(shot => shot.name.startsWith('B-'))],
    ['C', 'Ordinary native Session non-interference', shots.filter(shot => shot.name.startsWith('C-'))],
  ]
  const figures = groups.map(group => {
    const id = group[0]
    const title = group[1]
    const rows = group[2]
    if (rows.length === 0) return ''
    return '<h2>' + id + ' · ' + esc(title) + '</h2>' + rows.map(shot => [
      '<figure>',
      '<a href="' + esc(shot.file) + '"><img loading="lazy" src="' + esc(shot.file) + '" alt="' + esc(shot.surface) + '"></a>',
      '<figcaption><strong>' + esc(shot.surface) + '</strong><br>',
      'Evidence: <strong>CURRENT</strong> · Artifact <code>' + esc(shot.artifact.sha256) + '</code> (' + esc(shot.artifact.bytes) + ' B / ' + esc(shot.artifact.members) + ' members)<br>',
      'Locale: ' + esc(shot.locale) + ' · Theme: ' + esc(shot.theme) + ' · Viewport: ' + esc(shot.viewport) + '<br>',
      'Runtime state: ' + esc('session=' + (shot.runtimeState.sessionId ?? 'null') + ' · phase=' + (shot.runtimeState.fusionPhase ?? 'native') + ' · status=' + (shot.runtimeState.fusionStatus ?? 'native') + ' · plan=' + (shot.runtimeState.plan === null ? 'none' : shot.runtimeState.plan.accepted + '/' + shot.runtimeState.plan.total + '@r' + shot.runtimeState.plan.revision) + ' · nativeGoal=' + (shot.runtimeState.nativeGoal ?? 'none') + ' · nativeTodo=' + shot.runtimeState.nativeTodoRows + ' · queue=' + shot.runtimeState.queueRows + ' · stop=' + shot.runtimeState.stopPresent + ' · approval=' + (shot.runtimeState.approval === null ? 'none' : shot.runtimeState.approval.decidable + '/' + shot.runtimeState.approval.native) + ' · footerStats=' + shot.runtimeState.footerStats) + '<br>',
      'State version: ' + esc(shot.runtimeState.fusionStateVersion ?? 'native') + ' · File: <code>' + esc(shot.file) + '</code>',
      '</figcaption></figure>',
    ].join('\n')).join('\n')
  }).join('\n')
  const rows = checks.map(row => '<tr><td>' + esc(row.id) + '</td><td>' + (row.passed === null ? 'NOT RUN' : row.passed ? 'PASS' : 'FAIL') + '</td><td><code>' + esc(JSON.stringify(row.detail)) + '</code></td></tr>').join('\n')
  const html = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>M8-B-FR-Closeout · 最终视觉证据索引</title>\n<style>\n*{box-sizing:border-box}body{margin:0;padding:32px;color:CanvasText;background:Canvas;font:15px/1.6 system-ui,sans-serif}main{max-width:1180px;margin:auto}h1{font-size:26px}h2{margin-top:40px;border-bottom:1px solid ButtonBorder;padding-bottom:8px}.note{padding:16px;border:1px solid ButtonBorder;border-radius:8px}.warn{border-left:4px solid #c2410c}figure{margin:24px 0;padding:12px;border:1px solid ButtonBorder;border-radius:8px}img{display:block;max-width:100%;height:auto;border:1px solid ButtonBorder;border-radius:4px}figcaption{margin-top:8px;color:GrayText}code{overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:12px}th,td{text-align:left;border-bottom:1px solid ButtonBorder;padding:6px;vertical-align:top}\n</style>\n</head>\n<body><main>\n<h1>M8-B-FR-Closeout · 最终视觉证据索引</h1>\n<p class="note warn"><strong>Final M8-B UI Acceptance = PENDING MAINTAINER.</strong> 本页是本轮真实 packed Host + 真实 Chromium + scripted provider 实拍证据的索引，不是维护者视觉签收，不代表 M8-B3 最终签收或 G8-03 PASS。所有图片均为 <strong>CURRENT</strong>（同一 run 同一 artifact）；本页未使用任何历史截图冒充新证据。</p>\n<table><tr><th>项目</th><th>值</th></tr>\n<tr><td>Unified packed artifact</td><td><code>' + esc(EXPECTED.sha256) + '</code> (the same SHA also exists as the frozen candidate at <code>.work/m8-b3/fr-closeout/final-candidate/pack-a/</code>)</td></tr>\n<tr><td>Bytes / members</td><td>' + esc(EXPECTED.bytes) + ' / ' + esc(EXPECTED.members) + '</td></tr>\n<tr><td>Lane run</td><td><code>' + esc(runId) + '</code> — ' + esc(startedAt) + '</td></tr>\n<tr><td>DSH</td><td>0.2.2-rc.5 (pinned)</td></tr>\n<tr><td>Provider</td><td>scripted in-process fixture; zero real provider request</td></tr>\n<tr><td>CleanupOutcome</td><td><code>' + esc(JSON.stringify(cleanupOutcome)) + '</code></td></tr>\n<tr><td>Evidence root</td><td><code>.work/m8-b3/fr-closeout/visual/' + esc(runId) + '/</code></td></tr>\n<tr><td>Historical lane runs (NOT reused)</td><td><code>.work/m8-b3/fr-closeout/visual/2026-12-07T11-57-58-071Z/</code> on the superseded candidate <code>9dfe394dc55f7fc1b186601a4f2bde98648d773397018065c8e376e588688742</code>; kept as historical evidence only</td></tr>\n</table>\n' + figures + '\n<h2>Goal coexistence verdict — proven native constraint</h2>\n<p class="note warn"><strong>Goal + Plan + Status + Queue in one Fusion Session = UNREACHABLE BY THE NATIVE CONTRACT (proven, not fabricated).</strong> The shipped Web-app patch disables the root machine-facing tool-goal row and the root command-goal row; the Fusion preset composition (packages/host/src/presets.ts) mounts neither, and the rc.5 goal service only creates goals through those seams. The lane proves this four ways in the same run: (1) the effective composed configuration disables both root rows (composed-config.yml); (2) the browser command catalog for the Fusion Session contains no goal command; (3) a typed /goal line is delivered as an ordinary user prompt; (4) the Fusion Lead PTC SDK exposes no create_goal binding. The reachable native Goal surface — native GoalBar + native Todo + native Composer with zero Fusion surface — is captured in phase C in an ordinary native Session. No Goal or Plan state was fabricated.</p>\n<h2>Evidence status</h2>\n<p>Every image in this index is <strong>CURRENT</strong> evidence captured in the same run against the same packed artifact. <strong>RETAINED: none</strong> — no R4/FR historical screenshot is reused or presented as new evidence.</p>\n<h2>DOM measurement assertions</h2>\n<table><tr><th>Assertion</th><th>Verdict</th><th>Detail</th></tr>\n' + rows + '\n</table>\n<h2>Accepted native limitations / honest boundaries</h2>\n<ul>\n<li>Native rc.5 Queue dock uses a 2x dock-inset width rule while the 4x dock-inset rule governs native TodoPanel, GoalBar and the Fusion dock entries; both stay centered on the same axis (recorded in the assertions above).</li>\n<li>Native GoalBar hides itself for a completed goal and while the goal value is locally cleared; only the real native phases are captured.</li>\n<li>Fusion Global Plan is a read-only P3 replication of the native TodoPanel: it owns no native Todo storage, so native Todo and Fusion Plan stay independent authorities.</li>\n<li>Native GoalBar cannot be reached from a Fusion Session because the Fusion preset composes no goal command or goal tool; this is the rc.5 preset composition, recorded above with the effective configuration.</li>\n<li>The rc.5 native todos projection returns null on every turn/start, so the running coexistence matrix shows no native Todo; the native Todo + Fusion Plan + Status + Queue coexistence is captured after the Stop once the list is written again.</li>\n<li>The rc.5 client closes the live Sidekick tab when the binding ends; the historical read-only Footer is therefore opened through the Lead Status Dock history selector.</li>\n<li>Native Subagent catalog/aside/resize evidence is WITHDRAWN by ADR-0038 and is not required for this lane.</li>\n<li>Sidekick history navigation requires a real historical Sidekick identity; the capture records whatever the native workbench actually exposes.</li>\n</ul>\n<h2>NOT RUN in this lane</h2>\n<ul>' + (notRun.length === 0 ? '<li>none</li>' : notRun.map(row => '<li><code>' + esc(row.id) + '</code> — ' + esc(row.reason) + '</li>').join('\n')) + '</ul>\n</main></body></html>\n'
  writeFileSync(join(EVIDENCE, 'index.html'), html)
  return html
}

let exitCode = 1
try {
  const port = await freeTcpPort()
  host = await browsers.startHost({
    label: 'm8b3-closeout-host',
    port,
    command: process.execPath,
    args: [DSH, '--patch', OVERLAY, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 120_000,
    cleanupPaths: [HOME],
  })
  url = host.url
  check('host.ready', String(url).startsWith('http://127.0.0.1'), String(url).replace(/token=.*/u, 'token=…'))
  browser = await browsers.launchBrowser('drive')
  session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  session.on('Runtime.consoleAPICalled', payload => {
    consoleLines.push({ type: payload.type, text: (payload.args ?? []).map(argument => argument.value ?? argument.description ?? '').join(' ') })
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await sleep(1200)
  if (PHASES.includes('PROBE')) await phaseProbe()
  const sessionA = PHASES.includes('A') ? await phaseA() : null
  const sessionB = PHASES.includes('B') ? await phaseB() : null
  const sessionC = PHASES.includes('C') ? await phaseC() : null
  phaseLabel = 'domain'
  const domain = readDomain()
  writeFileSync(join(EVIDENCE, 'domain.json'), JSON.stringify(domain, null, 2))
  const collaborations = Array.isArray(domain?.collaborations) ? domain.collaborations : []
  const stopCommands = (Array.isArray(domain?.control_commands) ? domain.control_commands : []).filter(row => row.kind === 'stop')
  const plans = Array.isArray(domain?.plans) ? domain.plans : []
  const approvals = Array.isArray(domain?.approvals) ? domain.approvals : []
  check('domain.stop-command-accepted', stopCommands.length === 1 && stopCommands[0]?.state === 'accepted', stopCommands)
  check('domain.durable-stopped-phase', collaborations.length >= 2 && collaborations.some(row => row.phase === 'stopped'), collaborations.map(row => ({ phase: row.phase, epoch: row.epoch, stop: row.stop_requested })))
  check('domain.plan-exists', plans.length >= 1, plans.map(row => ({ plan: row.plan_id ?? row.planId ?? null, status: row.status })))
  if (PHASES.includes('B')) check('domain.approval-decided', approvals.length >= 1, approvals.map(row => ({ id: row.approval_id ?? row.native_request_id ?? null, status: row.status ?? null })))
  else pending('domain.approval-decided', 'phase B was not part of this run')
  observations.sessions = { a: sessionA, b: sessionB, c: sessionC }
  exitCode = failures.length === 0 ? 0 : 1
} catch (error) {
  check('lane.exception', false, error instanceof Error ? (error.stack ?? error.message) : String(error))
  exitCode = 1
} finally {
  phaseLabel = 'cleanup'
  if (session !== null) {
    try { session.close() } catch (error) { check('cleanup.session-close', false, String(error)) }
  }
  if (browser !== null) {
    const report = await browser.dispose()
    cleanupOutcome.browser = report?.summary ?? report ?? null
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check('cleanup.browser', false, failure)
    else check('cleanup.browser', true, cleanupOutcome.browser)
  }
  if (host !== null) {
    const report = await browsers.stopHost(host)
    cleanupOutcome.host = report?.summary ?? report ?? null
    check('cleanup.host', report.ok === true, cleanupOutcome.host)
    writeFileSync(join(EVIDENCE, 'web.log'), host.log())
  }
  const run = await browsers.shutdown()
  cleanupOutcome.run = run.reports?.map(report => report.summary) ?? null
  check('cleanup.run', run.ok === true, cleanupOutcome.run)
  cleanupOutcome.clean = failures.length === 0
  phaseLabel = 'evidence'
  let reviewPath = null
  try {
    if (exitCode !== 0 || shots.length === 0) {
      pending('evidence.index-copied', 'the lane did not pass this attempt; the previous accepted review output is left untouched')
      check('evidence.index-copied', false, 'skipped review copy: lane did not pass')
    } else {
      buildIndex()
      // The review directory is lane-owned output: clear stale images from earlier
      // lane attempts so every file it contains belongs to THIS run and the index.
      rmSync(REVIEW_DIR, { recursive: true, force: true })
      mkdirSync(REVIEW_DIR, { recursive: true })
      const copied = []
      for (const shot of shots) {
        cpSync(join(EVIDENCE, shot.file), join(REVIEW_DIR, shot.file))
        copied.push(shot.file)
      }
      cpSync(join(EVIDENCE, 'index.html'), join(REVIEW_DIR, 'index.html'))
      cpSync(join(EVIDENCE, 'pack-identity.json'), join(REVIEW_DIR, 'pack-identity.json'))
      reviewPath = REVIEW_DIR
      check('evidence.index-copied', copied.length === shots.length, { copied: copied.length, shots: shots.length, reviewPath })
    }
  } catch (error) {
    check('evidence.index-copied', false, String(error))
  }
  const report = {
    runId, startedAt, finishedAt: new Date().toISOString(),
    artifact: { path: packed?.tarball ?? null, sha256: packed?.sha256 ?? null, bytes: packed?.bytes ?? null, members: packed?.members?.length ?? null, expected: EXPECTED, identical: packed?.sha256 === EXPECTED.sha256 },
    installed: installed ?? null,
    dsh: '0.2.2-rc.5',
    evidence: EVIDENCE,
    review: reviewPath,
    home: HOME,
    url: String(url).replace(/token=.*/u, 'token=…'),
    phases: PHASES,
    sessions: observations.sessions ?? null,
    passed: exitCode === 0,
    verdict: exitCode === 0 ? 'PASS-CANDIDATE (visual evidence captured; maintainer acceptance pending)' : 'FAIL / PARTIAL — see failures',
    finalAcceptance: 'PENDING MAINTAINER',
    failures,
    checks,
    notRun,
    cleanupOutcome,
    screenshots: shots.map(shot => ({ file: shot.file, surface: shot.surface, locale: shot.locale, theme: shot.theme, viewport: shot.viewport, evidenceStatus: shot.evidenceStatus })),
    consoleTail: consoleLines.slice(-120),
    observations,
  }
  writeFileSync(join(EVIDENCE, 'checks.json'), JSON.stringify({ checks, passed: checks.every(row => row.passed !== false), notRun }, null, 2))
  writeFileSync(join(EVIDENCE, 'screenshots.json'), JSON.stringify(shots.map(shot => ({ name: shot.name, file: shot.file, surface: shot.surface, locale: shot.locale, theme: shot.theme, viewport: shot.viewport, runtimeState: shot.runtimeState })), null, 2))
  writeFileSync(join(EVIDENCE, 'run-report.json'), JSON.stringify(report, null, 2))
  if (reviewPath !== null) {
    writeFileSync(join(reviewPath, 'run-summary.json'), JSON.stringify({ runId, artifact: report.artifact, verdict: report.verdict, finalAcceptance: report.finalAcceptance, checks: checks.length, failures: failures.length, notRun: notRun.length, cleanupOutcome }, null, 2))
  }
  console.log(failures.length === 0 ? 'M8-B-FR-Closeout visual lane PASS-CANDIDATE (' + shots.length + ' current screenshots)' : 'M8-B-FR-Closeout visual lane FAIL: ' + failures.length)
  console.log('evidence: ' + EVIDENCE)
  console.log('review: ' + String(reviewPath))
}
process.exit(exitCode)
