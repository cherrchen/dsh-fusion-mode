/**
 * M7 Foundation E3 browser driver: the real Fusion client surfaces.
 *
 * The browser user creates a Fusion Session through the Hero chip, sends the
 * task, watches the read-only Sidekick pane and the Lead control strip, opens
 * the native Files pane beside it, hides and restores the Sidekick, decides the
 * real approval through the Fusion control strip, and refreshes the page.
 *
 * Nothing here calls a Host API, the testkit or the plugin database, and no
 * fallback path is used: the buttons execute the same `/fusion` command the
 * shipped composer would.
 *
 * Usage: node scripts/e2e/drive-m7.mjs <url> <outDir> <scenario.json>
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launchChrome, waitForTarget, CdpSession } from './cdp.mjs'

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m7/e2e-web'
const scenarioPath = process.argv[4]
if (scenarioPath === undefined) throw new Error('a scenario JSON path is required')
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Count the records currently in the provider capture file. */
function readLineCount(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

/** Click one element found by a page-side selector expression. */
async function clickElement(session, expression) {
  const rect = await session.evaluate(`(() => { const el = ${expression}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
  if (rect === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  return true
}

/** Click one visible button by its stable action attribute. */
async function clickAction(session, action) {
  return await clickElement(session, `document.querySelector('[data-fusion-action="${action}"]')`)
}

/** Click the allow-once button of the shipped native approval card. */
async function clickNativeApprovalAllow(session) {
  return await clickElement(session, `(() => {
    const card = document.querySelector('[data-approval-key]')
    if (!card) return null
    return [...card.querySelectorAll('button')].find(button => /允许一次|Allow once/u.test(button.innerText || '')) ?? null
  })()`)
}

/** Read one Fusion panel observation. */
async function readPanel(session) {
  return await session.evaluate(`(() => {
    const panel = document.querySelector('[data-fusion-panel]')
    if (!panel) return null
    const approval = panel.querySelector('[data-fusion-approval]')
    const plan = panel.querySelector('[data-fusion-plan]')
    const stats = panel.querySelector('[data-fusion-stats]')
    const controls = document.querySelector('[data-fusion-controls]')
    const header = document.querySelector('[data-fusion-workbench-header]')
    const button = (root, action) => {
      if (!root) return null
      const el = root.querySelector('[data-fusion-action="' + action + '"]')
      if (!el) return null
      return { disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true' }
    }
    return {
      lead: panel.getAttribute('data-fusion-lead'),
      sidekick: panel.getAttribute('data-fusion-sidekick'),
      phase: panel.getAttribute('data-fusion-phase'),
      stateVersion: Number(panel.getAttribute('data-fusion-state-version')),
      approvals: Number(panel.getAttribute('data-fusion-approvals')),
      offline: panel.getAttribute('data-fusion-offline') === 'true',
      status: panel.querySelector('[data-fusion-status]')?.innerText ?? null,
      onlineText: panel.innerText,
      recovery: panel.querySelector('[data-fusion-recovery]')?.getAttribute('data-fusion-recovery') ?? null,
      approvalId: approval?.getAttribute('data-fusion-approval') ?? null,
      approvalToken: approval?.getAttribute('data-fusion-approval-token') ?? null,
      approvalDecidable: approval?.getAttribute('data-fusion-approval-decidable') ?? null,
      approvalOperation: panel.querySelector('[data-fusion-approval-operation]')?.innerText ?? null,
      approvalReason: panel.querySelector('[data-fusion-approval-reason]')?.innerText ?? null,
      plan: plan === null ? null : {
        accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
        total: Number(plan.getAttribute('data-fusion-plan-total')),
        revision: Number(plan.getAttribute('data-fusion-plan-revision')),
        tasks: [...panel.querySelectorAll('[data-fusion-plan-task]')].map(x => ({
          id: x.getAttribute('data-fusion-plan-task'),
          status: x.getAttribute('data-fusion-plan-task-status'),
          text: x.innerText,
        })),
        text: plan.innerText,
      },
      stats: stats === null ? null : {
        cache: stats.getAttribute('data-fusion-stats-cache'),
        rate: stats.getAttribute('data-fusion-stats-rate'),
        turns: stats.getAttribute('data-fusion-stats-turns'),
        tokens: stats.getAttribute('data-fusion-stats-tokens'),
        sidekickSessions: Number(stats.getAttribute('data-fusion-stats-sidekick-sessions')),
        text: stats.innerText,
      },
      controls: controls === null ? null : {
        online: controls.getAttribute('data-fusion-online') === 'true',
        stop: button(controls, 'stop'),
        pause: button(controls, 'pause'),
        resume: button(controls, 'resume'),
        model: button(controls, 'model'),
      },
      workbench: header === null ? null : {
        viewingHistory: header.getAttribute('data-fusion-viewing-history') === 'true',
        text: header.innerText,
        historyButton: header.querySelector('[data-fusion-action="sidekick-history"]') !== null,
        returnButton: header.querySelector('[data-fusion-action="return-current"]') !== null,
      },
      handoffAcceptance: [...panel.ownerDocument.querySelectorAll('[data-fusion-handoff-acceptance]')].map(x => x.getAttribute('data-fusion-handoff-acceptance')),
      text: panel.innerText,
    }
  })()`)
}

/**
 * Probe the connection gating: drop the real transport, read the stale-state
 * affordance, restore the transport and read the recovered state.
 * @param session - CDP page session.
 * @returns the before/offline/online observations.
 */
async function probeConnectionGating(session) {
  const before = await readPanel(session)
  const diagnostics = await session.evaluate(`(() => ({
    origin: location.origin,
    transport: typeof globalThis.__DSH_TRANSPORT__ === 'object' && globalThis.__DSH_TRANSPORT__ !== null ? Object.keys(globalThis.__DSH_TRANSPORT__) : null,
    onLine: navigator.onLine,
  }))()`)
  const controlDir = process.env.FUSION_TRANSPORT_DIR
  if (controlDir === undefined || controlDir === '') {
    // No transport breaker is composed (for example a scenario that only proves
    // layout): report the observation as unavailable rather than faking one.
    return { available: false, before, diagnostics }
  }
  const request = controlDir + '/disconnect.request'
  const killed = controlDir + '/disconnect.killed'
  const restored = controlDir + '/disconnect.restored'
  writeFileSync(request, String(Date.now()))
  const waitFile = async (path, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (existsSync(path)) return true
      await sleep(200)
    }
    return false
  }
  if (!(await waitFile(killed, 15_000))) return { available: false, before, error: 'the transport breaker did not acknowledge the request' }
  let offlinePanel = null
  for (let attempt = 0; attempt < 70; attempt += 1) {
    await sleep(500)
    offlinePanel = await readPanel(session)
    if (offlinePanel?.offline === true) break
  }
  const offlineBody = await session.evaluate('document.body.innerText')
  await session.screenshot(outDir + '/05c-transport-lost.png')
  if (!(await waitFile(restored, 30_000))) return { available: true, before, offlinePanel, offlineBody, error: 'the transport was not restored' }
  let onlinePanel = null
  for (let attempt = 0; attempt < 90; attempt += 1) {
    await sleep(500)
    onlinePanel = await readPanel(session)
    if (onlinePanel?.offline === false && onlinePanel?.controls?.online === true) break
  }
  return { available: true, before, diagnostics, offlinePanel, offlineBody: offlineBody.slice(0, 1200), onlinePanel }
}

/**
 * Read the Sidekick history selector, open the first historical entry, read the
 * read-only view and return to the current Sidekick.
 * @param session - CDP page session.
 * @param outDir - evidence directory.
 * @returns the navigation observations.
 */
async function probeHistory(session, outDir) {
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const paneAddress = async () => await session.evaluate("document.querySelector('[data-fusion-sidekick-pane]')?.getAttribute('data-fusion-pane-address') ?? null")
  const before = capturePath === undefined ? 0 : readLineCount(capturePath)
  const currentAddress = await paneAddress()
  const opened = await clickAction(session, 'sidekick-history')
  await sleep(900)
  const entries = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => ({ text: x.innerText, disabled: (x.getAttribute('aria-disabled') || '') === 'true' }))")
  const clicked = await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x => (x.getAttribute('aria-disabled') || '') !== 'true' && x.getAttribute('role') === 'menuitem')")
  await sleep(2600)
  const historicalAddress = await paneAddress()
  const historicalPanel = await readPanel(session)
  const historicalBody = await session.evaluate('document.body.innerText')
  await session.screenshot(outDir + '/12a-history.png')
  const returned = await clickAction(session, 'return-current')
  await sleep(2600)
  const returnedAddress = await paneAddress()
  const returnedPanel = await readPanel(session)
  const after = capturePath === undefined ? 0 : readLineCount(capturePath)
  await session.screenshot(outDir + '/12b-returned-current.png')
  return {
    opened, clicked, entries, currentAddress, historicalAddress, returnedAddress,
    historicalPanel, returnedPanel, historicalBody: historicalBody.slice(0, 1200),
    captureBefore: before, captureAfter: after, returned,
  }
}

/** Read the current session rows' text and keys. */
async function readRows(session) {
  return await session.evaluate("[...document.querySelectorAll('[data-row-key^=session]')].map(x => ({ key: x.getAttribute('data-row-key'), text: x.innerText }))")
}

/** Whether any Session row currently shows a native warning dot. */
function hasWarningDot(rows) {
  return rows.some(row => /待审批|等待审批|Approval|Waiting for approval/u.test(row.text))
}

/** Focus the composer editor. */
async function focusComposer(session) {
  const field = await session.evaluate(`(() => {
    const composer = document.querySelector('[contenteditable=true]') ?? document.querySelector('textarea')
    if (!composer) return null
    const b = composer.getBoundingClientRect()
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  })()`)
  if (field === null) throw new Error('no composer found')
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: field.x, y: field.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: field.x, y: field.y, button: 'left', clickCount: 1 })
}

/** Clear the composer draft. */
async function clearComposer(session) {
  await focusComposer(session)
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await sleep(200)
}

/** Submit one plain prompt through the real composer send button. */
async function submitPrompt(session, text) {
  await clearComposer(session)
  await session.typeText(text)
  await sleep(400)
  const sent = await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"]')")
  if (!sent) throw new Error('the send button was not found')
  await sleep(600)
}

/** Wait until a predicate over the visible conversation body holds. */
async function waitForBody(session, predicate, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const body = await session.evaluate('document.body.innerText')
    if (predicate(body)) return body
    await sleep(700)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Wait until one page predicate holds. */
async function waitFor(session, expression, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await session.evaluate(expression)) return true
    await sleep(500)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Click the smallest element containing the given text. */
async function clickTextContains(session, text) {
  return await clickElement(session, `(() => {
    const candidates = [...document.querySelectorAll('button,a,[role=button],[role=menuitem],div,span')]
      .filter(element => (element.innerText || '').includes(${JSON.stringify(text)}))
    candidates.sort((left, right) => (left.innerText || '').length - (right.innerText || '').length)
    return candidates[0] ?? null
  })()`)
}

/** Open the native Files pane in the right column, before any Sidekick exists. */
async function openFiles(session) {
  let body = await session.evaluate('document.body.innerText')
  if (!body.includes('工作区文件')) {
    await clickElement(session, "[...document.querySelectorAll('button')].find(x => ((x.getAttribute('aria-label')||'') + (x.innerText||'')).includes('打开右侧边栏'))")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  if (!body.includes('工作区文件')) {
    await clickElement(session, "[...document.querySelectorAll('button')].find(x => /新标签页|New tab/u.test((x.getAttribute('aria-label')||x.innerText||'')))")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  const guideVisible = body.includes('工作区文件')
  const clicked = guideVisible ? await clickTextContains(session, '工作区文件') : false
  await sleep(1800)
  const after = await session.evaluate('document.body.innerText')
  return { guideVisible, clicked, readmeVisible: after.includes('README.md'), bodyTail: after.slice(-400) }
}

/** Onboard and select one agent preset through the Fusion Hero chip. */
async function enterPreset(session, pattern) {
  await session.clickText('继续').catch(() => undefined)
  await sleep(400)
  let picked = false
  for (let attempt = 0; attempt < 6 && !picked; attempt += 1) {
    const opened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>((x.getAttribute('aria-label')||x.innerText||'').trim()==='选择工作区'))")
    await sleep(500)
    if (opened) {
      await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>(x.innerText||'').trim()==='默认工作区')")
      await sleep(700)
    }
    const body = await session.evaluate('document.body.innerText')
    picked = !body.includes('选择工作区')
  }
  await session.waitFor("document.body.innerText.includes('描述你想要构建的内容') || document.body.innerText.includes('发消息或创建任务')", 'an active composer', 20_000)
  await sleep(1200)
  let menuObserved = false
  let items = []
  for (let attempt = 0; attempt < 4 && items.length === 0; attempt += 1) {
    menuObserved = await clickElement(session, "document.querySelector('[data-fusion-hero-preset]')") || menuObserved
    await sleep(900)
    items = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => x.innerText)")
    if (items.length === 0) {
      await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await sleep(700)
    }
  }
  let selected = false
  if (items.length > 0) {
    selected = await clickElement(session, `[...document.querySelectorAll('[role=menuitem]')].find(x => ${pattern}.test((x.innerText||'').trim()))`)
    await sleep(500)
  }
  return { menuObserved, items, selected }
}

/** Onboard and select the Fusion mode through the Fusion Hero chip. */
async function enterFusion(session) {
  return enterPreset(session, /^Fusion\b|^融合/u)
}

const { child, endpoint } = launchChrome({ port: Number(process.env.FUSION_CDP_PORT ?? '9446'), userDataDir: process.env.FUSION_CHROME_DIR ?? `/tmp/fusion-m7-chrome-${process.pid}` })
const observations = { scenario: scenario.scenario, rows: [], panels: [], steps: [] }
const consoleLines = []
try {
  const page = await waitForTarget(endpoint)
  const session = await CdpSession.connect(page)
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  session.on('Runtime.consoleAPICalled', payload => {
    consoleLines.push((payload.args ?? []).map(arg => arg.value ?? arg.description ?? '').join(' '))
  })
  session.on('Runtime.exceptionThrown', payload => {
    consoleLines.push('EXCEPTION ' + String(payload.exceptionDetails?.exception?.description ?? payload.exceptionDetails?.text).slice(0, 800))
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the Web client shell', 30_000)
  await sleep(1200)
  await session.screenshot(`${outDir}/01-client-loaded.png`)

  observations.hero = scenario.scenario === 'nonfusion-approval'
    ? await enterPreset(session, /^standard\b|^标准/u)
    : await enterFusion(session)
  observations.rowsAtEntry = await readRows(session)
  observations.filesBeforeTask = await openFiles(session)
  await session.screenshot(`${outDir}/02-fusion-selected.png`)

  console.log('task:', scenario.taskText)
  await submitPrompt(session, scenario.taskText)
  await session.screenshot(`${outDir}/03-task-sent.png`)

  if (scenario.scenario === 'nonfusion-approval') {
    // An ordinary Session must keep the shipped native approval card and must
    // never create a Fusion panel, Sidekick pane or Fusion approval row.
    await waitFor(session, "document.querySelector('[data-approval-key]') !== null", 'the native non-Fusion approval card', 120_000)
    observations.nativeApprovalBody = await session.evaluate('document.body.innerText')
    await session.screenshot(`${outDir}/04-nonfusion-native-approval.png`)
    const nativeClicked = await clickNativeApprovalAllow(session)
    if (!nativeClicked) throw new Error('the native approval allow-once button was not found')
    await waitForBody(session, body => body.includes(scenario.finalText), 'the non-Fusion native approval completion', 120_000)
    await sleep(1200)
    observations.panel = await readPanel(session)
    observations.fusionPanelPresent = await session.evaluate("document.querySelector('[data-fusion-panel]') !== null")
    observations.paneCount = await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length")
    observations.rows = await readRows(session)
    observations.marker = scenario.markerPath === undefined || !existsSync(scenario.markerPath)
      ? null
      : readFileSync(scenario.markerPath, 'utf8').trim()
    await session.screenshot(`${outDir}/05-nonfusion-final.png`)
  } else if (scenario.scenario === 'simple') {
    await waitForBody(session, body => body.includes(scenario.finalText), 'the simple Lead completion', 120_000)
    await sleep(1500)
    observations.panel = await readPanel(session)
    observations.paneCount = await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length")
    observations.rows = await readRows(session)
    await session.screenshot(`${outDir}/04-simple-final.png`)
  } else if (scenario.scenario === 'lead-approval') {
    // The Lead's own approval must stay on the shipped native approval card.
    await waitFor(session, "document.querySelector('[data-approval-key]') !== null", 'the native Lead approval card', 180_000)
    observations.nativeApprovalBody = await session.evaluate('document.body.innerText')
    observations.panelAtStart = await readPanel(session)
    await session.screenshot(`${outDir}/04-lead-native-approval.png`)
    const nativeClicked = await clickNativeApprovalAllow(session)
    if (!nativeClicked) throw new Error('the native approval allow-once button was not found')
    await waitForBody(session, body => body.includes(scenario.finalText), 'the Lead native approval completion', 120_000)
    await sleep(1200)
    observations.panel = await readPanel(session)
    observations.paneCount = await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length")
    observations.rows = await readRows(session)
    observations.marker = scenario.markerPath === undefined || !existsSync(scenario.markerPath)
      ? null
      : readFileSync(scenario.markerPath, 'utf8').trim()
    await session.screenshot(`${outDir}/05-lead-approval-final.png`)
  } else {
    await waitFor(session, "document.querySelector('[data-fusion-panel]') !== null", 'the Fusion control strip', Number(process.env.M7_PANEL_TIMEOUT_MS ?? 60_000))
    observations.panelAtStart = await readPanel(session)
    await waitFor(session, "document.querySelector('[data-fusion-sidekick-pane]') !== null", 'the Sidekick pane', Number(process.env.M7_PANE_TIMEOUT_MS ?? 60_000))
    await sleep(800)
    observations.paneText = await session.evaluate("document.querySelector('[data-fusion-sidekick-pane]')?.innerText ?? ''")
    observations.readOnly = await session.evaluate("document.querySelector('[data-fusion-sidekick-pane] [data-fusion-readonly]')?.innerText ?? ''")
    observations.paneAddress = await session.evaluate("document.querySelector('[data-fusion-sidekick-pane]')?.getAttribute('data-fusion-pane-address') ?? null")
    await session.screenshot(`${outDir}/04-sidekick-pane.png`)
    await waitFor(session, "document.querySelector('[data-fusion-approval]') !== null", 'the pending Sidekick approval in the Lead strip', 120_000)
    await sleep(800)
    observations.panelPending = await readPanel(session)
    observations.rowsPending = await readRows(session)
    observations.treeDot = hasWarningDot(observations.rowsPending)
    await session.screenshot(`${outDir}/05-approval-pending.png`)

    // The stale-state and connection-gating affordance is observed while a real
    // approval is pending: a decision must be disabled while disconnected.
    observations.connectionGating = await probeConnectionGating(session)
    await session.screenshot(`${outDir}/05b-after-reconnect-pending.png`)
    await waitFor(session, "document.querySelector('[data-fusion-approval][data-fusion-approval-decidable=true]') !== null", 'the approval decidable again after the reconnect', 60_000)

    // Two-layer model menu Probe: role -> model -> effort, from the native
    // catalog. No selection is made here, so the scenario state is unchanged.
    try {
      await clickAction(session, 'model')
      await sleep(900)
      const top = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => x.innerText)")
      const leadItem = await clickTextContains(session, top.some(item => item.trim() === '主导') ? '主导' : 'Lead')
      await sleep(300)
      await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
      await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
      await sleep(700)
      const models = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => x.innerText)")
      await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await sleep(300)
      observations.modelMenu = { top, leadItem, models }
    } catch (error) {
      observations.modelMenu = { error: String(error && error.message).slice(0, 300) }
    }

    // The Files pane was opened before the delegation; the Sidekick pane must
    // have split beside it instead of replacing it.
    const filesBody = await session.evaluate('document.body.innerText')
    observations.files = {
      guideVisible: observations.filesBeforeTask?.guideVisible === true,
      readmeVisible: filesBody.includes('README.md'),
      panePresent: await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length"),
    }
    await session.screenshot(`${outDir}/06-sidekick-and-files.png`)

    // Hide/show the Sidekick from the Lead strip; the approval stays actionable.
    if (observations.files.panePresent > 0) {
      await clickAction(session, 'hide-sidekick')
      await waitFor(session, "document.querySelectorAll('[data-fusion-sidekick-pane]').length === 0", 'the hidden Sidekick pane', 20_000)
      await sleep(500)
      observations.afterHide = {
        paneCount: await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length"),
        panel: await readPanel(session),
        filesVisible: (await session.evaluate('document.body.innerText')).includes('README.md'),
        rows: await readRows(session),
      }
      await session.screenshot(`${outDir}/07-sidekick-hidden.png`)
      await clickAction(session, 'open-sidekick')
      await waitFor(session, "document.querySelectorAll('[data-fusion-sidekick-pane]').length > 0", 'the restored Sidekick pane', 20_000)
      await sleep(500)
      observations.afterShow = { paneCount: await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length") }
    }

    if (scenario.scenario === 'lifecycle') {
      // A historical Sidekick is visible while the current one waits for an
      // approval: the history selector must open it read-only and return.
      observations.history = await probeHistory(session, outDir)
    }

    const capturePath = process.env.FUSION_CAPTURE_PATH
    observations.captureBeforeDecision = capturePath === undefined ? 0 : readLineCount(capturePath)
    if (scenario.scenario === 'deny') {
      await clickAction(session, 'deny')
    } else if (scenario.scenario === 'stop') {
      await clickAction(session, 'stop')
    } else {
      await clickAction(session, 'approve')
    }
    await sleep(1200)
    observations.panelAfterDecision = await readPanel(session)
    await waitFor(session, "document.querySelector('[data-fusion-approval]') === null", 'the approval to leave the strip', 60_000)
    await session.screenshot(`${outDir}/08-approval-decided.png`)

    if (scenario.scenario !== 'stop') {
      await waitForBody(session, body => body.includes(scenario.finalText), 'the final Lead delivery', 180_000)
    } else {
      await waitForBody(session, body => /stopped|已停止/u.test(body), 'the Stop result', 60_000)
    }
    await sleep(1500)
    observations.panelFinal = await readPanel(session)
    observations.controlsFinal = await session.evaluate(`(() => {
      const controls = document.querySelector('[data-fusion-controls]')
      const read = (action) => {
        const el = controls?.querySelector('[data-fusion-action="' + action + '"]')
        return el === null || el === undefined ? null : { disabled: el.disabled === true }
      }
      return { online: controls?.getAttribute('data-fusion-online') === 'true', stop: read('stop'), pause: read('pause'), resume: read('resume') }
    })()`)
    observations.planFinal = await session.evaluate(`(() => {
      const plan = document.querySelector('[data-fusion-plan]')
      return plan === null ? null : {
        accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
        total: Number(plan.getAttribute('data-fusion-plan-total')),
        text: plan.innerText,
      }
    })()`)
    observations.statsFinal = await session.evaluate(`(() => {
      const stats = document.querySelector('[data-fusion-stats]')
      return stats === null ? null : { text: stats.innerText, text2: stats.innerText }
    })()`)
    observations.workbenchFinal = await session.evaluate(`(() => {
      const header = document.querySelector('[data-fusion-workbench-header]')
      return header === null ? null : { text: header.innerText, viewingHistory: header.getAttribute('data-fusion-viewing-history') }
    })()`)
    observations.rowsFinal = await readRows(session)
    observations.treeDotFinal = hasWarningDot(observations.rowsFinal)
    observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
    await session.screenshot(`${outDir}/09-final.png`)
  }

  // Actual transport interruption, not a page reload: the browser loses its
  // connection while the Host stays alive, then reconnects to the same Session.
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const captureBeforeReconnect = capturePath === undefined ? 0 : readLineCount(capturePath)
  if (scenario.scenario !== 'simple' && scenario.scenario !== 'lead-approval' && scenario.scenario !== 'nonfusion-approval') {
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    })
    await sleep(2500)
    observations.offlineBody = await session.evaluate('document.body.innerText')
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    })
    await sleep(6500)
    observations.reconnect = {
      captureBefore: captureBeforeReconnect,
      captureAfter: capturePath === undefined ? 0 : readLineCount(capturePath),
      panel: await readPanel(session),
      rows: await readRows(session),
      body: await session.evaluate('document.body.innerText'),
    }
    await session.screenshot(`${outDir}/10a-after-reconnect.png`)
  }

  // Refresh: the projection and layout rebuild, and no model request is issued
  // by the refresh itself.
  const captureBeforeRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
  const bodyBeforeRefresh = await session.evaluate('document.body.innerText')
  await session.send('Page.reload', { ignoreCache: false })
  await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the reloaded client shell', 30_000)
  await sleep(3000)
  const captureAfterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
  observations.captureBeforeRefresh = captureBeforeRefresh
  observations.captureAfterRefresh = captureAfterRefresh
  observations.rowsAfterRefresh = await readRows(session)
  observations.panelAfterRefresh = await readPanel(session)
  observations.handoffCardsAfterRefresh = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
  await session.screenshot(`${outDir}/10-after-refresh.png`)
  writeFileSync(`${outDir}/body-before-refresh.txt`, bodyBeforeRefresh)
  writeFileSync(`${outDir}/body-after-refresh.txt`, await session.evaluate('document.body.innerText'))

  if (scenario.scenario === 'dual') {
    // A second Fusion Session through the native new-session control.
    await clickElement(session, "[...document.querySelectorAll('button')].find(x => /新建会话|New session in/u.test(x.getAttribute('aria-label')||''))")
    await sleep(1800)
    await session.waitFor("document.body.innerText.includes('描述你想要构建的内容') || document.body.innerText.includes('发消息或创建任务')", 'the second new-session composer', 20_000)
    await sleep(700)
    await submitPrompt(session, scenario.secondTaskText)
    await waitForBody(session, body => body.includes(scenario.secondFinalText), 'the second domain completion', 120_000)
    await sleep(1500)
    observations.rowsTwoDomains = await readRows(session)
    const rowKeys = observations.rowsTwoDomains.map(row => row.key)
    for (const [index, key] of rowKeys.entries()) {
      await clickElement(session, `document.querySelector('[data-row-key="${key.replaceAll('"', '\\"')}"]')`)
      await sleep(1200)
      observations['panelRow' + String(index)] = await readPanel(session)
    }
    await session.screenshot(`${outDir}/11-two-domains.png`)
  }

  observations.console = consoleLines.slice(-60)
  observations.diagnostics = await session.evaluate(`(() => {
    const missing = document.querySelector('[data-fusion-panel-missing]')
    return {
      missing: missing === null ? null : {
        version: missing.getAttribute('data-fusion-raw-version'),
        lead: missing.getAttribute('data-fusion-raw-lead'),
      },
      client: globalThis.__dshFusionClient ?? null,
    }
  })()`)
  writeFileSync(`${outDir}/ui.json`, JSON.stringify(observations, null, 2) + '\n')
  session.close()
  process.exit(0)
} catch (error) {
  observations.error = String(error && error.message).slice(0, 2000)
  observations.console = consoleLines.slice(-60)
  try {
    if (existsSync(outDir)) {
      const list = await (await fetch(`${endpoint}/json/list`)).json().catch(() => [])
      if (Array.isArray(list)) {
        const page = list.find(target => target.type === 'page')
        if (page !== undefined) {
          const session = await CdpSession.connect(page)
          observations.diagnostics = await session.evaluate(`(() => {
            const missing = document.querySelector('[data-fusion-panel-missing]')
            return {
              missing: missing === null ? null : { version: missing.getAttribute('data-fusion-raw-version'), lead: missing.getAttribute('data-fusion-raw-lead') },
              client: globalThis.__dshFusionClient ?? null,
              dock: document.querySelectorAll('[data-fusion-panel]').length,
            }
          })()`)
          writeFileSync(`${outDir}/body-on-failure.txt`, await session.evaluate('document.body.innerText'))
          await session.screenshot(`${outDir}/failure.png`)
          session.close()
        }
      }
    }
  } catch { /* best-effort failure evidence */ }
  writeFileSync(`${outDir}/ui.json`, JSON.stringify(observations, null, 2) + '\n')
  child.kill('SIGKILL')
  throw error
}
