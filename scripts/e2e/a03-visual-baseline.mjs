#!/usr/bin/env node
/**
 * M8-A / A-03 visual baseline runner.
 *
 * Boots a real DSH Web Host with a scripted provider (no model is ever called),
 * attaches a parent-owned managed Chrome, and runs the capture driver against a
 * declared plan. Two compositions exist:
 *
 *   native  — the shipped Web profile only: this is the DSH native reference.
 *   fusion  — the same profile plus the packed M7 artifact installed through the
 *             real `dsh plugin add` path: this is the Fusion reference.
 *
 * Usage: node scripts/e2e/a03-visual-baseline.mjs <native|fusion> <planName>
 *
 * Evidence: evidence/m8-a/native-ui/<run>/ (gitignored).
 *
 * @module scripts/e2e/a03-visual-baseline
 */

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRunContext, describeCleanupFailure, runChildProcess } from './browser.mjs'
import { installPackedPlugin } from './packed.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const RUN = process.argv[2]
const PLAN_NAME = process.argv[3] ?? 'discovery'
if (RUN !== 'native' && RUN !== 'fusion') throw new Error('usage: a03-visual-baseline.mjs <native|fusion> [planName]')

const EVIDENCE_ROOT = join(REPO, 'evidence', 'm8-a', 'native-ui')
const VARIANT = process.env.A03_VARIANT ?? ''
const OUT = join(EVIDENCE_ROOT, VARIANT.length > 0 ? RUN + '-' + VARIANT : RUN)
mkdirSync(OUT, { recursive: true })
const HOME = join(tmpdir(), 'fusion-a03-' + RUN + '-home-' + String(process.pid))
// The native reference boots the shipped `web` profile template; the Fusion
// reference boots the profile the real `dsh plugin add` created.
const PROFILE = 'web'
const DOCUMENTS = join(HOME, 'documents')
const WORKSPACE = join(DOCUMENTS, 'deepseek-harness', 'default-workspace')
const MARKER = join(HOME, 'a03-marker.txt')
const SCRIPT = join(HOME, 'script.json')
const CAPTURE = join(HOME, 'capture.jsonl')
const OVERLAY = join(HOME, 'overlay.yml')
const PLAN = join(HOME, 'plan.json')
const failures = []
let checksRun = 0

/** Record one assertion. */
function check(passed, label, detail) {
  checksRun += 1
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + label + (detail === undefined ? '' : ' — ' + detail))
  if (!passed) failures.push({ label, detail })
}

/** Reserve a free loopback port. */
function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

/** The provider script: one conversation that exercises todo, question, approval and a final answer. */
function scriptEntries() {
  if (RUN === 'fusion') {
    // The Fusion reference exercises the held-approval path; the native
    // reference exercises the native todo, question and approval surfaces.
    return [
      { tool: { name: 'm6_approval_probe', args: { marker: MARKER, label: 'A-03 Fusion approval probe' } } },
      { whenContains: 'A03-TASK', text: 'A03-FINAL: the Fusion workspace summary is ready and verified.' },
    ]
  }
  return [
    {
      tool: {
        name: 'todo_write',
        args: {
          todos: [
            { content: 'Inspect the workspace layout', status: 'completed' },
            { content: 'Summarize the documented modules', status: 'in_progress' },
            { content: 'Verify the summary against the source', status: 'pending' },
          ],
        },
      },
    },
    {
      tool: {
        name: 'ask_user_question',
        args: {
          questions: [
            {
              id: 'scope',
              header: 'Scope',
              question: 'Which scope should the summary cover?',
              options: [
                { label: 'Workspace only', description: 'Summarize the working directory.' },
                { label: 'Workspace and docs', description: 'Include the documentation trees.' },
              ],
            },
          ],
        },
      },
    },
    { tool: { name: 'm6_approval_probe', args: { marker: MARKER, label: 'A-03 native approval probe' } } },
    { whenContains: 'A03-TASK', text: 'A03-FINAL: the workspace summary is ready and verified.' },
  ]
}

/** Capture plans. */
const PLANS = {
  discovery: {
    run: RUN,
    viewport: { width: 1440, height: 1000 },
    readyText: null,
    steps: [
      { id: 'discovery-01-shell', do: 'shot' },
      { id: 'discovery-02-inventory', do: 'dump', name: 'shell' },
    ],
  },
  capture: {
    run: RUN,
    viewport: { width: 1440, height: 1000 },
    readyText: null,
    ...process.env.A03_LOCALE === undefined ? {} : { locale: process.env.A03_LOCALE },
    steps: [
      { id: 'cap-00-dismiss', do: 'click', expr: '(() => { const wanted = ["继续", "Continue"]; const nodes = [...document.querySelectorAll("button")]; return nodes.find(el => wanted.includes((el.innerText || "").trim())) ?? null })()', settle: 1400 },
      { id: 'nui-01a-composer-idle', do: 'shot', note: 'Native composer, empty session' },
      { id: 'act-type', do: 'click', sel: '[role=textbox]', settle: 300 },
      { id: 'act-type-text', do: 'type', sel: '[role=textbox]', text: 'A03-TASK: summarize the workspace layout.', settle: 500 },
      { id: 'nui-01b-composer-typed', do: 'shot', note: 'Native composer with drafted task' },
      { id: 'cap-01-permission', do: 'click', ariaStartsWith: '访问模式', settle: 900 },
      { id: 'nui-02-permission-selector', do: 'shot', note: 'Native permission selector menu' },
      { id: 'cap-01-esc', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 400 },
      { id: 'cap-02-model', do: 'click', ariaStartsWith: '选择模型', settle: 900 },
      { id: 'nui-03a-model-menu-root', do: 'shot', note: 'Native model selector root menu (Model row, Effort row, options slot)' },
      { id: 'cap-02-dump', do: 'dump', name: 'model-root' },
      { id: 'cap-02-model-pane', do: 'click', text: '模型', partial: true, within: '[role=menu], body', settle: 900 },
      { id: 'nui-03b-model-pane', do: 'shot', note: 'Native model catalog pane (provider group)' },
      { id: 'cap-02-esc1', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 400 },
      { id: 'cap-02-esc2', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 500 },
      { id: 'cap-03-model', do: 'click', ariaStartsWith: '选择模型', settle: 900 },
      { id: 'cap-03-effort', do: 'click', text: '推理等级', partial: true, settle: 900 },
      { id: 'nui-03c-effort-pane', do: 'shot', note: 'Native reasoning-effort pane' },
      { id: 'cap-03-esc1', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 400 },
      { id: 'cap-03-esc2', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 500 },
      { id: 'cap-04-send', do: 'click', aria: '发送消息', settle: 500 },
      { id: 'nui-07-stats-pills', do: 'shot', note: 'Native composer dock statistics pills while the turn runs', settle: 1200 },
      { id: 'cap-05-wait-todo', do: 'wait', expr: '/更新任务清单|Updated the todo list|todo list/u.test(document.body.innerText)', timeout: 120000, optional: true },
      { id: 'nui-06a-todo-in-progress', do: 'shot', note: 'Native todo presentation during the turn', settle: 900 },
      { id: 'cap-05-dump', do: 'dump', name: 'todo' },
      { id: 'cap-06-wait-question', do: 'wait', expr: 'document.body.innerText.includes("Which scope should the summary cover")', timeout: 120000 },
      { id: 'nui-05-question-composer', do: 'shot', note: 'Native ask-user question composer', settle: 900 },
      { id: 'cap-06-dump', do: 'dump', name: 'question' },
      { id: 'cap-07-answer', do: 'click', text: 'Workspace only', partial: true, settle: 700 },
      { id: 'cap-07-submit', do: 'click', text: '提交', settle: 700, optional: true },
      { id: 'cap-08-wait-approval', do: 'wait', expr: 'document.querySelector("[data-approval-key]") !== null', timeout: 120000 },
      { id: 'nui-04-native-approval', do: 'shot', note: 'Native approval card', settle: 900 },
      { id: 'cap-08-dump', do: 'dump', name: 'approval' },
      { id: 'cap-09-allow', do: 'click', expr: '(() => { const card = document.querySelector("[data-approval-key]"); if (!card) return null; return [...card.querySelectorAll("button")].find(b => /允许一次|Allow once/u.test(b.innerText || "")) ?? null })()', settle: 900 },
      { id: 'cap-10-wait-final', do: 'wait', expr: 'document.body.innerText.includes("A03-FINAL")', timeout: 120000 },
      { id: 'nui-09-conversation', do: 'shot', note: 'Native conversation with tool call and final answer', settle: 1200 },
      { id: 'cap-11-dump', do: 'dump', name: 'conversation' },
      { id: 'nui-06-todo-panel', do: 'shot', note: 'Native todo dock with the task counts after the turn', settle: 900 },
      { id: 'nui-07-stats-completed', do: 'shot', note: 'Native statistics pills after the turn', settle: 400 },
      { id: 'cap-12-dark', do: 'theme', value: 'dark', settle: 1200 },
      { id: 'nui-09b-conversation-dark', do: 'shot', note: 'Native conversation, dark theme' },
      { id: 'nui-x-dark-shell', do: 'click', text: '新建会话', settle: 1200 },
      { id: 'nui-01c-composer-dark', do: 'shot', note: 'Native composer, dark theme' },
      { id: 'cap-13-light', do: 'theme', value: 'light', settle: 800 },
      { id: 'cap-14-narrow', do: 'viewport', width: 900, height: 900, settle: 1000 },
      { id: 'nui-x-narrow-composer', do: 'shot', note: 'Native composer at a narrow viewport' },
      { id: 'cap-15-wide', do: 'viewport', width: 1440, height: 1000, settle: 800 },
    ],
  },
  fusionCapture: {
    run: RUN,
    viewport: { width: 1440, height: 1000 },
    readyText: null,
    ...process.env.A03_LOCALE === undefined ? {} : { locale: process.env.A03_LOCALE },
    steps: [
      { id: 'fcap-00-dismiss', do: 'click', expr: '(() => { const wanted = ["继续", "Continue"]; const nodes = [...document.querySelectorAll("button")]; return nodes.find(el => wanted.includes((el.innerText || "").trim())) ?? null })()', settle: 1400 },
      { id: 'fcap-01-hero', do: 'click', sel: '[data-fusion-hero-preset]', settle: 1200 },
      { id: 'fusion-01-hero-preset', do: 'shot', note: 'Native agent-preset menu with the Fusion preset listed as a peer' },
      { id: 'fcap-02-pick', do: 'click', expr: '[...document.querySelectorAll("[role=menuitem]")].find(x => /^Fusion\\b|^融合/u.test((x.innerText||"").trim())) ?? null', settle: 2200 },
      { id: 'fcap-03-wait', do: 'wait', expr: 'document.body.innerText.includes("描述你想要构建的内容")', timeout: 60000 },
      { id: 'fusion-02-composer', do: 'shot', note: 'Fusion composer: permission selector, run controls, Fusion model button and the native model selector' },
      { id: 'fcap-04-dump', do: 'dump', name: 'composer' },
      { id: 'fcap-05-permission', do: 'click', ariaStartsWith: '访问模式', settle: 900 },
      { id: 'fusion-03-permission-selector', do: 'shot', note: 'Native permission selector displaying the Fusion Probe test preset' },
      { id: 'fcap-06-esc', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 500 },
      { id: 'fcap-07-native-model', do: 'click', ariaStartsWith: '选择模型', settle: 900 },
      { id: 'fusion-04-native-model-menu', do: 'shot', note: 'Native model selector root menu in a Fusion Session' },
      { id: 'fcap-08-dump', do: 'dump', name: 'native-model-menu' },
      { id: 'fcap-09-esc', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 500 },
      { id: 'fcap-10-fusion-model', do: 'click', sel: '[data-fusion-action="model"]', settle: 1000 },
      { id: 'fusion-05-fusion-model-menu', do: 'shot', note: 'The separate Fusion model button and its own menu - the non-native entry' },
      { id: 'fcap-11-dump', do: 'dump', name: 'fusion-model-menu' },
      { id: 'fcap-12-esc', do: 'key', key: 'Escape', code: 'Escape', vk: 27, settle: 600 },
      { id: 'fcap-13-focus', do: 'click', sel: '[role=textbox]', settle: 300 },
      { id: 'fcap-14-type', do: 'type', sel: '[role=textbox]', text: 'A03-TASK: summarize the Fusion workspace layout.', settle: 500 },
      { id: 'fcap-15-send', do: 'click', aria: '发送消息', settle: 600 },
      { id: 'fusion-06-running', do: 'shot', note: 'Fusion turn running: controls, plan and statistics', settle: 2500 },
      { id: 'fcap-16-wait-approval', do: 'wait', expr: 'document.querySelector("[data-fusion-approval]") !== null', timeout: 180000 },
      { id: 'fusion-07-held-approval', do: 'shot', note: 'Fusion held approval card', settle: 900 },
      { id: 'fcap-17-dump', do: 'dump', name: 'approval' },
      { id: 'fcap-18-approve', do: 'click', expr: '(() => { const root = document.querySelector("[data-fusion-approval]"); if (!root) return null; return [...root.parentElement.querySelectorAll("button")].find(b => /允许|Approve|Allow/u.test(b.innerText || "")) ?? [...document.querySelectorAll("[data-fusion-action=approve]")][0] ?? null })()', settle: 1200, optional: true },
      { id: 'fcap-19-wait-final', do: 'wait', expr: 'document.body.innerText.includes("A03-FINAL")', timeout: 180000, optional: true },
      { id: 'fusion-08-conversation', do: 'shot', note: 'Fusion conversation after the approved tool call', settle: 1500 },
      { id: 'fcap-20-dump', do: 'dump', name: 'conversation' },
      { id: 'fcap-20b-dark', do: 'theme', value: 'dark', settle: 1200 },
      { id: 'fusion-08b-conversation-dark', do: 'shot', note: 'Fusion conversation, dark theme' },
      { id: 'fcap-20c-light', do: 'theme', value: 'light', settle: 800 },
      { id: 'fcap-21-sidekick', do: 'click', sel: '[data-sidebar-right-expand]', settle: 1500, optional: true },
      { id: 'fusion-09-sidekick-pane', do: 'shot', note: 'Sidekick workbench pane beside the conversation', settle: 900 },
      { id: 'fcap-22-plugins', do: 'click', text: '插件', settle: 1800, optional: true },
      { id: 'fusion-10-plugin-settings', do: 'shot', note: 'Native plugin settings page' },
      { id: 'fcap-23-dark', do: 'theme', value: 'dark', settle: 1200 },
      { id: 'fusion-11-plugin-settings-dark', do: 'shot', note: 'Native plugin settings page, dark theme' },
      { id: 'fcap-24-light', do: 'theme', value: 'light', settle: 800 },
      { id: 'fcap-25-narrow', do: 'viewport', width: 900, height: 900, settle: 1000 },
      { id: 'fusion-12-narrow', do: 'shot', note: 'Fusion surfaces at a narrow viewport' },
      { id: 'fcap-26-wide', do: 'viewport', width: 1440, height: 1000, settle: 600 },
    ],
  },
  fusionWalk: {
    run: RUN,
    viewport: { width: 1440, height: 1000 },
    readyText: null,
    steps: [
      { id: 'fwalk-dismiss', do: 'click', text: '继续', settle: 1200 },
      { id: 'fwalk-hero-open', do: 'click', sel: '[data-fusion-hero-preset]', settle: 1200 },
      { id: 'fwalk-01-hero-menu', do: 'shot' },
      { id: 'fwalk-inventory-hero', do: 'dump', name: 'hero' },
      { id: 'fwalk-pick-fusion', do: 'click', expr: '[...document.querySelectorAll("[role=menuitem]")].find(x => /^Fusion\\b|^融合/u.test((x.innerText||"").trim())) ?? null', settle: 2000 },
      { id: 'fwalk-wait-composer', do: 'wait', expr: 'document.body.innerText.includes("描述你想要构建的内容")', timeout: 60000 },
      { id: 'fwalk-02-fusion-composer', do: 'shot' },
      { id: 'fwalk-inventory-composer', do: 'dump', name: 'composer' },
    ],
  },
  walk: {
    run: RUN,
    viewport: { width: 1440, height: 1000 },
    readyText: null,
    steps: [
      { id: 'walk-inventory-shell', do: 'dump', name: 'shell' },
      { id: 'walk-dismiss', do: 'click', text: '继续', settle: 900 },
      { id: 'walk-01-composer', do: 'shot' },
      { id: 'walk-inventory-composer', do: 'dump', name: 'composer' },
      { id: 'walk-permission-open', do: 'click', ariaStartsWith: '访问模式', settle: 800 },
      { id: 'walk-02-permission', do: 'shot' },
      { id: 'walk-inventory-permission', do: 'dump', name: 'permission' },
      { id: 'walk-escape-1', do: 'key', key: 'Escape', code: 'Escape', vk: 27 },
      { id: 'walk-preset-open', do: 'click', ariaStartsWith: '选择新任务使用的 Agent 预设', settle: 800 },
      { id: 'walk-03-preset', do: 'shot' },
      { id: 'walk-inventory-preset', do: 'dump', name: 'preset' },
      { id: 'walk-escape-2', do: 'key', key: 'Escape', code: 'Escape', vk: 27 },
      { id: 'walk-model-open', do: 'click', ariaStartsWith: '选择模型', settle: 900 },
      { id: 'walk-04-model-root', do: 'shot' },
      { id: 'walk-inventory-model-root', do: 'dump', name: 'model-root' },
    ],
  },
}

const binaries = { hostPort: await freePort() }
mkdirSync(HOME, { recursive: true })
mkdirSync(WORKSPACE, { recursive: true })
writeFileSync(SCRIPT, JSON.stringify(scriptEntries(), null, 2))
const plan = PLANS[PLAN_NAME]
if (plan === undefined) throw new Error('unknown plan: ' + PLAN_NAME)
writeFileSync(PLAN, JSON.stringify(plan, null, 2))

const overlay = [
  '- insert:',
  '    - id: a03-scripted-llm',
  '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
  '      config:',
  '        provider: mock',
  '        script: ' + SCRIPT,
  '        capture: ' + CAPTURE,
  '    - id: a03-approval-probe',
  '      name: ' + JSON.stringify(join(REPO, 'scripts', 'e2e', 'm6-approval-probe.mjs')),
  '- id: agent-default-model',
  '  config:',
  '    provider: mock',
  '    model: mock-lead',
  '- id: agent-preset-registry',
  '  config:',
  '    default: ' + (RUN === 'fusion' ? 'fusion' : 'standard'),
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
  '    defaultPreset: ' + (RUN === 'fusion' ? 'fusion-probe' : 'workspace-write'),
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
  ...RUN === 'fusion' ? [
    '      fusion-probe:',
    '        sandbox: danger-full-access',
    '        approval: ask',
  ] : [],
].join('\n') + '\n'
writeFileSync(OVERLAY, overlay)

mkdirSync(WORKSPACE, { recursive: true })
const browsers = createRunContext({ label: 'a03-' + RUN, summaryPath: join(OUT, 'browser-run.json') })
browsers.installSignalHandlers()
let host = null
let hostLog = ''
const result = { run: RUN, plan: PLAN_NAME, checks: [], artifacts: null }

try {
  if (RUN === 'fusion') {
    const packed = await installPackedPlugin({ profile: PROFILE, home: HOME, evidence: OUT })
    result.artifacts = { sha256: packed.sha256, bytes: packed.bytes, members: packed.members.length, code: packed.code }
    check(packed.code === 0, 'the packed artifact installed through the real plugin-add path', String(packed.sha256))
  }
  host = await browsers.startHost({
    label: 'web-host',
    port: binaries.hostPort,
    command: process.execPath,
    args: [DSH, '--patch', OVERLAY, '--profile', PROFILE, '--no-open', '--port', String(binaries.hostPort)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: HOME },
    readyTimeoutMs: 90_000,
    cleanupPaths: [HOME],
  })
  hostLog += host.log()
  const url = host.url
  check(url.startsWith('http://127.0.0.1'), 'the real Web Host serves a tokenized client URL', url.replace(/token=.*/u, 'token=…'))
  for (const warning of ['did not activate', 'agent-preset/invalid', 'cannot get property']) {
    check(!hostLog.includes(warning), 'the composition activates without "' + warning + '"')
  }
  const browser = await browsers.launchBrowser('capture', { profileDir: join(HOME, 'chrome-capture') })
  try {
    const drive = await runChildProcess(browsers, {
      label: 'capture-driver',
      command: process.execPath,
      args: [join(REPO, 'scripts', 'e2e', 'drive-a03.mjs'), url, OUT, PLAN],
      cwd: REPO,
      env: browsers.envForBrowser(browser),
      timeoutMs: 15 * 60 * 1000,
    })
    check(drive.code === 0, 'the capture driver completed', 'exit ' + String(drive.code))
  } finally {
    const report = await browser.dispose()
    const failure = describeCleanupFailure(report, 'capture')
    check(failure === null, 'the managed browser released every owned process and profile', failure ?? 'VERIFIED_CLEAN')
    result.browserCleanup = report.summary
  }
} finally {
  if (host !== null) {
    const report = await browsers.stopHost(host)
    check(report.ok, 'the Web Host process, port and temporary state were released', report.summary)
    hostLog += '\n--- host (final) ---\n' + host.log()
  }
  try { writeFileSync(join(OUT, 'web.log'), hostLog) } catch { /* best effort */ }
  const run = await browsers.shutdown()
  check(run.ok, 'the browser run released every owned Chrome process and profile', JSON.stringify(run.reports.map(report => report.summary)))
  if (existsSync(CAPTURE)) copyFileSync(CAPTURE, join(OUT, 'capture.jsonl'))
  writeFileSync(join(OUT, 'run.json'), JSON.stringify({
    ...result,
    checks: checksRun,
    failures,
    url: null,
  }, null, 2) + '\n')
}

console.log(failures.length === 0
  ? '\n[A03] ' + String(checksRun) + ' checks passed; evidence in ' + OUT
  : '\n[A03] ' + String(failures.length) + ' of ' + String(checksRun) + ' check(s) failed; evidence in ' + OUT)
process.exit(failures.length === 0 ? 0 : 1)
