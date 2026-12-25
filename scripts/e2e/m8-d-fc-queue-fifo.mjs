#!/usr/bin/env node
/**
 * M8-D-FC focused evidence lane for finding M8D-F11.
 *
 * The final M8-D Linux evidence binds a passing full suite, but no separately
 * identified lane exercised the native Queue FIFO / claim / release contract
 * through a real browser. This lane is that focused run:
 *
 *   1. A real packed Host + real Chromium on an isolated DSH home/profile.
 *   2. A scripted provider holds the Lead turn open while three real native
 *      user occurrences are queued through the real native Composer (the
 *      client submits them with placement 'queue' while the turn runs).
 *   3. The native Session state and the native Queue dock are observed in FIFO
 *      order (B, C, D).
 *   4. A trusted Fusion Global Stop aborts the held turn; the queued
 *      occurrences stay held (DEC-B3-14 native queue lifecycle parity).
 *   5. A new trusted native send releases them (DEC-B3-13): the durable
 *      task-decision.admitted rows appear and the provider capture records the
 *      claims in exactly B → C → D → release-send order.
 *   6. The queue drains to zero and the Session returns to idle.
 *
 * Only the model provider is scripted; every other component is the shipped
 * Host, the installed packed artifact, the native Session projection and the
 * real Chromium client. Evidence is written under
 * .work/m8-d-fc/queue-fifo/<runId>/.
 *
 * @module scripts/e2e/m8-d-fc-queue-fifo
 */

import { scriptedProviderJson } from '../lib/dsh-runtime.mjs'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createRunContext, describeCleanupFailure, freeTcpPort } from './browser.mjs'
import { installPackedPlugin, installedPluginLocation } from './packed.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const APPARATUS = join(REPO, '.work', 'm8-d-fc', 'queue-fifo')
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const PROVIDER = join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')
const PROFILE = 'm8d-fc-queue-fifo'
const startedAt = new Date().toISOString()
const runId = startedAt.replace(/[:.]/gu, '-')
const EVIDENCE = join(APPARATUS, runId)
const HOME = join(APPARATUS, 'runtime', runId)
const CAPTURE = join(EVIDENCE, 'provider-capture.jsonl')
const SCRIPT = join(HOME, 'provider-script.json')
const SCRIPT_INITIAL = join(EVIDENCE, 'provider-script.initial.json')
const DATABASE = join(HOME, 'fusion-state.sqlite')
const OVERLAY = join(HOME, 'overlay.yml')

mkdirSync(EVIDENCE, { recursive: true })
mkdirSync(join(HOME, 'workspace'), { recursive: true })
mkdirSync(join(HOME, 'documents', 'deepseek-harness', 'default-workspace'), { recursive: true })
writeFileSync(join(HOME, 'documents', 'deepseek-harness', 'default-workspace', 'WORKSPACE.txt'), 'M8-D-FC queue FIFO lane workspace\n')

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
function sleep(ms) { return new Promise(resolveSleep => setTimeout(resolveSleep, ms)) }
function jsonLines(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  } catch { return [] }
}

// ---------------------------------------------------------------------------
// Scripted provider steps (test-only fixture; no real provider is contacted).
// ---------------------------------------------------------------------------
const holdStep = { tool: { name: 'run_code', args: { code: "const held = await tools.bash({ command: 'sleep 240', description: 'Hold the Lead turn open for the queue evidence window', timeoutMs: 240000 })\nreturn { held: held.exitCode ?? null }", description: 'hold the Lead turn open so the native Queue and Stop surfaces can be observed' } } }
const MARKERS = {
  hold: 'FC03-HOLD',
  queueB: 'FC03-QB',
  queueC: 'FC03-QC',
  queueD: 'FC03-QD',
  release: 'FC03-RELEASE',
}
const providerScript = [
  { whenContains: MARKERS.hold, ...holdStep },
  { whenContains: MARKERS.queueB, text: 'FC03-ACK-B: queued occurrence B was claimed and executed.' },
  { whenContains: MARKERS.queueC, text: 'FC03-ACK-C: queued occurrence C was claimed and executed.' },
  { whenContains: MARKERS.queueD, text: 'FC03-ACK-D: queued occurrence D was claimed and executed.' },
  { whenContains: MARKERS.release, text: 'FC03-ACK-RELEASE: the releasing trusted send was claimed and executed.' },
  { text: 'FC03-UNMATCHED: scripted completion.' },
]
writeFileSync(SCRIPT, scriptedProviderJson(providerScript))
writeFileSync(SCRIPT_INITIAL, scriptedProviderJson(providerScript))

// ---------------------------------------------------------------------------
// Isolated composition: shipped web profile + packed artifact + test overlay.
// ---------------------------------------------------------------------------
const overlay = [
  '- insert:',
  '    - id: fc03-scripted-llm',
  '      name: ' + JSON.stringify(PROVIDER),
  '      config:',
  '        provider: mock',
  '        script: ' + JSON.stringify(SCRIPT),
  '        capture: ' + JSON.stringify(CAPTURE),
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
check('pack.install-exit', packed.code === 0, { sha256: packed.sha256, bytes: packed.bytes, members: packed.members.length })
if (packed.code !== 0) {
  writeFileSync(join(EVIDENCE, 'run-report.json'), JSON.stringify({ runId, startedAt, passed: false, failures, checks, notRun, evidence: EVIDENCE }, null, 2))
  process.exit(1)
}
const installed = installedPluginLocation(HOME, PROFILE, REPO)
check('pack.installed-in-isolated-home', installed.real !== null && installed.real.startsWith(HOME), { directory: installed.directory, real: installed.real })

// ---------------------------------------------------------------------------
// Real Host + real Chromium.
// ---------------------------------------------------------------------------
const browsers = createRunContext({ label: 'm8d-fc-queue-fifo', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
let host = null
let browser = null
let session = null
const consoleLines = []

let rpcCounter = 0
async function rpc(method, payload) {
  const rpcId = 'fc03-' + String(++rpcCounter)
  const bodyText = JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: payload } })
  const raw = await session.evaluate("fetch('/api/" + method + "', {method:'POST',headers:{'content-type':'application/json'},body:" + JSON.stringify(bodyText) + "}).then(async r => ({status:r.status,body:await r.text()}))")
  let body
  try { body = JSON.parse(raw.body) } catch { throw new Error(method + ' non-JSON: ' + raw.status + ' ' + String(raw.body).slice(0, 500)) }
  if (body.result?.ok !== true) throw new Error(method + ' failed: ' + String(raw.body).slice(0, 1200))
  return body.result.value
}
const sessionState = sessionId => rpc('session/state', { request: { sessionId } })

async function waitFor(label, predicate, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try { const value = await predicate(); if (value) return value; last = value } catch (error) { last = String(error) }
    await sleep(120)
  }
  throw new Error('timeout: ' + label + (last === undefined ? '' : ' — last=' + JSON.stringify(last).slice(0, 800)))
}
async function clickExpression(expression) {
  const point = await session.evaluate('(() => { const el = ' + expression + '; if (el === null || el === undefined || el.getClientRects().length === 0) return null; el.scrollIntoView({block:"center"}); const r = el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()')
  if (point === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  return true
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
  observations.focusFailure = await session.evaluate("(() => ({ active: document.activeElement === null ? null : { tag: document.activeElement.tagName, id: document.activeElement.id, cls: String(document.activeElement.className).slice(0,120), html: (document.activeElement.outerHTML || '').slice(0,400) }, dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => d.getAttribute('aria-label') ?? d.getAttribute('data-shortcut-modal') ?? d.getAttribute('role')), body: (document.body.innerText || '').slice(0, 800), composer: (() => { const el=document.querySelector('[data-composer-input]'); return el === null ? null : { editable: el.getAttribute('contenteditable'), phase: el.getAttribute('data-phase'), rect: (() => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height} })() } })() }))()")
  await capture('Q-00-focus-failure', 'native Composer focus failure diagnostic')
  throw new Error('the native Composer did not focus: ' + JSON.stringify(observations.focusFailure).slice(0, 600))
}
async function clearComposer() {
  await focusComposer()
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await sleep(200)
}
async function sendPrompt(text) {
  await clearComposer()
  await session.send('Input.insertText', { text })
  await waitFor('composer draft', () => session.evaluate('(document.querySelector("[data-composer-input]")?.innerText ?? "").length > 0'), 10_000)
  await sleep(400)
  const send = await session.evaluate("(() => { const card=document.querySelector('[data-composer-card]'); const buttons = card === null ? [] : [...card.querySelectorAll('button')]; const target = buttons.find(b => !b.disabled && /发送|Send|排队|Queue/u.test((b.getAttribute('aria-label') || '') + b.innerText)); return target === null ? null : target.outerHTML.slice(0,200) })()")
  if (send === null) throw new Error('no enabled native Send')
  const clicked = await clickExpression("[...document.querySelectorAll('[data-composer-card] button')].find(b => !b.disabled && /发送|Send|排队|Queue/u.test((b.getAttribute('aria-label') || '') + b.innerText)) ?? null")
  if (!clicked) throw new Error('native Send click failed')
  await waitFor('native send acceptance', () => session.evaluate('document.querySelector("[data-composer-input]")?.getAttribute("data-phase") !== "sending"'), 20_000)
  await sleep(300)
}
async function ensureOnboarding() {
  await session.evaluate("(() => { const b=[...document.querySelectorAll('button')].find(x => /^(继续|Continue|知道了|Got it|OK|Dismiss)$/u.test((x.innerText||'').trim())); if (b) b.click(); })()")
  await sleep(300)
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await session.evaluate("(() => { const dialogs=[...document.querySelectorAll('[role=dialog]')]; for (const d of dialogs) { const b=[...d.querySelectorAll('button')].find(x => /^(继续|Continue|知道了|Got it|OK|Dismiss|开始使用|Get started|关闭|Close)$/u.test((x.innerText||'').trim() + (x.getAttribute('aria-label')||''))); if (b) { b.click(); return true } } return false })()")
    await sleep(400)
    const opened = await clickExpression("[...document.querySelectorAll('button')].find(x => /选择工作区|Select workspace/u.test((x.getAttribute('aria-label')||x.innerText||'').trim()))")
    if (opened) {
      await sleep(400)
      await clickExpression("[...document.querySelectorAll('[role=menuitem]')].find(x => /默认工作区|Default workspace/u.test((x.innerText||'').trim()))")
      await sleep(500)
    }
    const ready = await session.evaluate("!document.body.innerText.includes('选择工作区') && document.querySelectorAll('[role=dialog]').length === 0 && document.querySelector('[data-composer-input]') !== null")
    if (ready) return
    await sleep(300)
  }
  throw new Error('the onboarding dialogs did not resolve')
}
async function currentSessionId() {
  return await session.evaluate('document.querySelector("[data-conversation-session]")?.getAttribute("data-conversation-session") ?? null')
}
async function readQueueDock() {
  // The multi-row dock ships collapsed behind its count header; expand it so
  // the FIFO rows render before they are read.
  await session.evaluate("(() => { const b=document.querySelector('[data-queue-dock] button[aria-expanded]'); if (b !== null && b.getAttribute('aria-expanded') === 'false') b.click() })()")
  await sleep(250)
  return await session.evaluate("(() => { const dock=document.querySelector('[data-queue-dock]'); if (dock===null) return null; const rows=[...dock.querySelectorAll('li')].map(row => (row.innerText||'').trim()); return { rows, text: (dock.innerText||'').slice(0,1200), count: rows.length } })()")
}
async function capture(name, surface) {
  await sleep(350)
  const file = name + '.png'
  await session.screenshot(join(EVIDENCE, file))
  const record = { name, file, capturedAt: new Date().toISOString(), surface, artifact: { sha256: packed.sha256, bytes: packed.bytes, members: packed.members.length } }
  writeFileSync(join(EVIDENCE, name + '.json'), JSON.stringify(record, null, 2))
  shots.push(record)
  return record
}
/** Durable task-decision.admitted rows written by the releasing trusted send. */
function admittedRows() {
  if (!existsSync(DATABASE)) return []
  const database = new DatabaseSync(DATABASE, { readOnly: true })
  try {
    database.exec('PRAGMA busy_timeout = 5000')
    return database.prepare("SELECT seq, event_type, payload_json FROM audit_events WHERE event_type = 'task-decision.admitted' ORDER BY seq").all().map(row => {
      try { return { seq: row.seq, ...JSON.parse(row.payload_json) } } catch { return { seq: row.seq, parseError: true } }
    })
  } finally { database.close() }
}
function readDomain() {
  if (!existsSync(DATABASE)) return null
  const db = new DatabaseSync(DATABASE, { readOnly: true })
  const tables = ['collaborations', 'control_commands', 'user_tasks', 'audit_events']
  const result = {}
  try {
    for (const table of tables) {
      try { result[table] = db.prepare('SELECT * FROM ' + table).all() } catch (error) { result[table] = { unavailable: String(error) } }
    }
  } finally { db.close() }
  return result
}
/**
 * First capture index at which each lane marker appears at the model boundary.
 * Requests carry conversation history, so a marker is attributed to the turn
 * that first introduces it, never to later requests that quote it.
 */
function markerFirstAppearances() {
  const first = {}
  for (const [index, row] of jsonLines(CAPTURE).entries()) {
    if (row.purpose !== null && row.purpose !== undefined) continue
    if (typeof row.text !== 'string') continue
    for (const marker of Object.values(MARKERS)) {
      if (first[marker] === undefined && row.text.includes(marker)) first[marker] = index
    }
  }
  return first
}

let exitCode = 1
try {
  const port = await freeTcpPort()
  host = await browsers.startHost({
    label: 'm8d-fc-queue-host',
    port,
    command: process.execPath,
    args: [DSH, '--patch', OVERLAY, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 120_000,
    cleanupPaths: [HOME],
  })
  check('host.ready', String(host.url).startsWith('http://127.0.0.1'), String(host.url).replace(/token=.*/u, 'token=…'))
  browser = await browsers.launchBrowser('drive')
  session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  session.on('Runtime.consoleAPICalled', payload => {
    consoleLines.push({ type: payload.type, text: (payload.args ?? []).map(argument => argument.value ?? argument.description ?? '').join(' ') })
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url: host.url })
  await sleep(1200)

  phaseLabel = 'session'
  await waitFor('the Web shell', () => session.evaluate("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))"), 30_000)
  await ensureOnboarding()
  await waitFor('the native Composer', () => session.evaluate("document.querySelector('[data-composer-input]') !== null"), 20_000)
  // ---- Hold the Lead turn open so the queue stays held behind a running turn.
  phaseLabel = 'hold'
  await sendPrompt(MARKERS.hold + ': hold this Lead turn open while the native Queue FIFO lane is observed.')
  await waitFor('the running Lead turn', () => session.evaluate('document.querySelector("[data-fusion-panel]")?.getAttribute("data-fusion-phase") === "lead-active"'), 60_000)
  // First send can replace the blank Hero Session. Bind observations to the active Lead.
  const sessionId = await currentSessionId()
  check('session.fusion-lead-id', sessionId !== null, sessionId)

  const runningState = await sessionState(sessionId)
  check('hold.lead-active', runningState.running === true, { running: runningState.running })

  // ---- Queue three real native user occurrences through the client seam.
  phaseLabel = 'queue'
  for (const marker of [MARKERS.queueB, MARKERS.queueC, MARKERS.queueD]) {
    await sendPrompt(marker + ': queued user occurrence for the FIFO/claim/release evidence.')
  }
  const queuedState = await waitFor('three held native queued occurrences', async () => {
    const state = await sessionState(sessionId)
    return Array.isArray(state.queue) && state.queue.length === 3 ? state : null
  }, 30_000)
  const queueRows = queuedState.queue.map(row => ({ ...row }))
  observations.queued = { queueRows }
  check('queue.three-held-occurrences', queueRows.length === 3, { queueRows })
  const queueIds = queueRows.map(row => String(row.id))
  observations.queueIds = queueIds
  check('queue.fifo-order-state', queueIds.length === 3, queueIds)
  const dockOrder = rows => {
    const order = [MARKERS.queueB, MARKERS.queueC, MARKERS.queueD].map(marker => rows.findIndex(row => row.includes(marker)))
    return order.every(index => index >= 0) && order[0] < order[1] && order[1] < order[2] ? order : null
  }
  let dock = null
  try {
    dock = await waitFor('the native Queue dock', async () => {
      const rows = await readQueueDock()
      return rows !== null && dockOrder(rows.rows) !== null ? rows : null
    }, 30_000)
  } catch (error) {
    observations.queueDockDiag = await session.evaluate("(() => ({ url: location.href, title: document.title, dock: document.querySelectorAll('[data-queue-dock]').length, card: document.querySelectorAll('[data-composer-card]').length, input: document.querySelectorAll('[data-composer-input]').length, fusion: document.querySelector('[data-fusion-panel]')?.getAttribute('data-fusion-phase') ?? null, dialogs: [...document.querySelectorAll('[role=dialog]')].map(d => (d.getAttribute('aria-label') ?? d.innerText.slice(0,60))), seat: document.querySelectorAll('[data-composer-seat]').length, docks: [...document.querySelectorAll('[data-conversation-region]')].map(d => d.getAttribute('data-conversation-region')), bodyTail: (document.body.innerText||'').slice(-1200) }))()")
    await capture('Q-00-dock-diag', 'native Queue dock absence diagnostic')
    throw error
  }
  check('queue.dock-rendered-fifo', dock !== null && dockOrder(dock.rows) !== null, dock)
  await capture('Q-01-queue-held-fifo', 'native Queue dock holding three queued user occurrences in FIFO order while the Lead turn runs')

  // ---- Trusted Global Stop aborts the held turn; the queue stays held.
  phaseLabel = 'stop'
  const stopClicked = await clickExpression('document.querySelector("[data-fusion-action=stop]")')
  check('stop.trusted-click', stopClicked === true, { stopClicked })
  await waitFor('the durable stopped projection', () => session.evaluate('document.querySelector("[data-fusion-panel]")?.getAttribute("data-fusion-phase") === "stopped"'), 60_000)
  const stoppedState = await waitFor('the held queue after the aborted turn', async () => {
    const state = await sessionState(sessionId)
    return state.running === false && Array.isArray(state.queue) && state.queue.length === 3 ? state : null
  }, 60_000)
  const stoppedIds = stoppedState.queue.map(row => String(row.id))
  observations.stoppedQueue = stoppedIds
  check('stop.queue-held-identical', JSON.stringify(stoppedIds) === JSON.stringify(queueIds), { before: queueIds, after: stoppedIds })
  const stoppedDock = await readQueueDock()
  check('stop.dock-held', stoppedDock !== null && dockOrder(stoppedDock.rows) !== null, stoppedDock)
  await capture('Q-02-stopped-queue-held', 'Fusion stopped: the native Queue still holds the same three occurrences (DEC-B3-14 lifecycle parity)')

  // ---- A new trusted native send releases the held occurrences.
  phaseLabel = 'release'
  const admittedBefore = admittedRows()
  await sendPrompt(MARKERS.release + ': new trusted user send that releases the held queued occurrences.')
  const admitted = await waitFor('the durable queue release admission', () => {
    const rows = admittedRows()
    return rows.length > admittedBefore.length ? rows : null
  }, 120_000)
  observations.admission = admitted
  check('release.admission-rows', admitted.length > admittedBefore.length, { before: admittedBefore.length, after: admitted.length, rows: admitted })

  // ---- Claim order at the model boundary: the provider capture must record
  //      the queued markers strictly in FIFO order B → C → D → release.
  const expected = [MARKERS.queueB, MARKERS.queueC, MARKERS.queueD, MARKERS.release]
  const firstAppearances = await waitFor('the four claimed markers at the provider boundary', () => {
    const first = markerFirstAppearances()
    return expected.every(marker => first[marker] !== undefined) ? first : null
  }, 240_000)
  const claimOrder = [...expected].sort((a, b) => firstAppearances[a] - firstAppearances[b])
  observations.claims = firstAppearances
  check('claim.fifo-order', JSON.stringify(claimOrder) === JSON.stringify(expected), { claimOrder, firstAppearances })

  // ---- Drain: the queue empties and the Session returns to idle.
  phaseLabel = 'drain'
  const drained = await waitFor('the drained queue and idle Session', async () => {
    const state = await sessionState(sessionId)
    return state.running === false && Array.isArray(state.queue) && state.queue.length === 0 ? state : null
  }, 240_000)
  check('release.drain-complete', drained.running === false && drained.queue.length === 0, { running: drained.running, queue: drained.queue.length })
  const drainedDock = await readQueueDock()
  check('release.dock-drained', drainedDock === null || drainedDock.count === 0, drainedDock)
  await capture('Q-03-queue-drained', 'native Queue drained after the released occurrences ran in FIFO order')

  phaseLabel = 'domain'
  const domain = readDomain()
  writeFileSync(join(EVIDENCE, 'domain.json'), JSON.stringify(domain, null, 2))
  const collaborations = Array.isArray(domain?.collaborations) ? domain.collaborations : []
  const stopCommands = (Array.isArray(domain?.control_commands) ? domain.control_commands : []).filter(row => row.kind === 'stop')
  check('domain.stop-command-accepted', stopCommands.length === 1 && stopCommands[0]?.state === 'accepted', stopCommands)
  check('domain.durable-stop-recorded', collaborations.some(row => (row.stop_requested ?? 0) === 1), collaborations.map(row => ({ phase: row.phase, epoch: row.epoch, stop: row.stop_requested })))
  const stoppedEpoch = admitted.find(row => typeof row.stoppedEpoch === 'number')?.stoppedEpoch
  check('domain.admission-stopped-epoch', stoppedEpoch !== undefined && stoppedEpoch >= 2, { stoppedEpoch, admitted })
  writeFileSync(join(EVIDENCE, 'console.json'), JSON.stringify(consoleLines, null, 2))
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
    const failure = describeCleanupFailure(report, 'drive')
    if (failure !== null) check('cleanup.browser', false, failure)
    else check('cleanup.browser', true, report?.summary ?? report ?? null)
  }
  if (host !== null) {
    const report = await browsers.stopHost(host)
    check('cleanup.host', report.ok === true, report?.summary ?? report ?? null)
    writeFileSync(join(EVIDENCE, 'web.log'), host.log())
  }
  const run = await browsers.shutdown()
  check('cleanup.run', run.ok === true, run.reports?.map(report => report.summary) ?? null)
  phaseLabel = 'report'
  writeFileSync(join(EVIDENCE, 'run-report.json'), JSON.stringify({
    runId,
    startedAt,
    finding: 'M8D-F11',
    lane: 'independent real-browser native Queue FIFO/claim/release',
    passed: exitCode === 0,
    artifact: { sha256: packed.sha256, bytes: packed.bytes, members: packed.members.length },
    checks,
    failures,
    notRun,
    observations,
    evidence: EVIDENCE,
  }, null, 2))
  console.log('[fc03] evidence: ' + EVIDENCE)
  console.log('[fc03] ' + (exitCode === 0 ? 'PASS' : 'FAIL') + ' — ' + String(checks.filter(row => row.passed === true).length) + ' checks passed, ' + String(failures.length) + ' failed')
}
process.exit(exitCode)
