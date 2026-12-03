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
import { withManagedBrowser } from './browser.mjs'

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m7/e2e-web'
const scenarioPath = process.argv[4]
if (scenarioPath === undefined) throw new Error('a scenario JSON path is required')
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
/** Driver phase: the settings scenario runs a second phase after a Host restart. */
const drivePhase = process.env.M7_DRIVE_PHASE ?? scenario.phase ?? '1'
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

/** Check where Chromium actually delivered the input during a run-control click. */
async function clickRunControl(session, action, observations) {
  const selector = '[data-fusion-controls] [data-fusion-action="' + action + '"]'
  const expression = 'document.querySelector(' + JSON.stringify(selector) + ')'
  const result = { before: null, events: [] }
  observations[action + 'Click'] = result
  result.before = await session.evaluate(`(() => {
    const button = ${expression}
    if (!button) return null
    const panel = document.querySelector('[data-fusion-panel]')
    const state = { events: [], controller: new AbortController() }
    window.__fusionRunControlClick = state
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      document.addEventListener(type, event => {
        const target = event.target instanceof Element ? event.target.closest('button') : null
        state.events.push({
          type, trusted: event.isTrusted, action: target?.getAttribute('data-fusion-action') ?? null,
          inControls: target?.closest('[data-fusion-controls]') !== null && target !== null,
          x: event.clientX, y: event.clientY,
        })
      }, { capture: true, signal: state.controller.signal })
    }
    return {
      disabled: button.disabled || button.getAttribute('aria-disabled') === 'true',
      online: button.closest('[data-fusion-controls]')?.getAttribute('data-fusion-online'),
      phase: panel?.getAttribute('data-fusion-phase'),
      stateVersion: panel?.getAttribute('data-fusion-state-version'),
    }
  })()`)
  if (result.before === null) throw new Error('the ' + action + ' control disappeared before the click')
  try {
    if (result.before.disabled || !(await clickElement(session, expression))) throw new Error('the ' + action + ' control was unavailable at click time')
  } finally {
    result.events = await session.evaluate(`(() => {
      const state = window.__fusionRunControlClick
      state.controller.abort()
      delete window.__fusionRunControlClick
      return state.events
    })()`)
  }
  if (!result.events.some(event => event.type === 'click' && event.trusted && event.inControls && event.action === action)) {
    throw new Error('Chromium did not deliver a trusted click to the ' + action + ' control')
  }
}

/** Run the representative cases through the shipped composer and control strip. */
async function exerciseTargeted(session, observations) {
  const capturePath = process.env.FUSION_CAPTURE_PATH
  if (capturePath === undefined) throw new Error('the scripted provider capture is required')
  const enabled = action => `document.querySelector('[data-fusion-action="${action}"]:not([disabled])') !== null`
  const approval = () => session.evaluate(`(() => {
    const card = document.querySelector('[data-fusion-approval]')
    if (!card) return null
    return {
      id: card.getAttribute('data-fusion-approval'),
      token: card.getAttribute('data-fusion-approval-token'),
      complete: card.getAttribute('data-fusion-approval-complete'),
      incomplete: card.querySelector('[data-fusion-approval-incomplete]')?.innerText ?? null,
      operation: card.querySelector('[data-fusion-approval-operation]')?.innerText ?? null,
      allow: card.querySelector('[data-fusion-action="approve"]:not([disabled])') !== null,
      deny: card.querySelector('[data-fusion-action="deny"]:not([disabled])') !== null,
      stop: document.querySelector('[data-fusion-action="stop"]:not([disabled])') !== null,
    }
  })()`)
  if (scenario.scenario === 'tc-pause') {
    await waitFor(session, enabled('deny') + ' && ' + enabled('pause'), 'a held approval and the active Pause button', 120_000)
    observations.panelPending = await readPanel(session)
    observations.captureBeforePause = readLineCount(capturePath)
    await session.screenshot(`${outDir}/04-before-pause.png`)
    await clickRunControl(session, 'pause', observations)
    await waitFor(session, "document.querySelector('[data-fusion-phase=paused]') !== null && " + enabled('resume'), 'durable Pause with legal Resume', 30_000)
    observations.paused = await readPanel(session)
    observations.captureBeforeResume = readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-paused.png`)
    await clickRunControl(session, 'resume', observations)
    const resumeOutcome = `document.querySelector('[data-fusion-control-error]') !== null || document.body.innerText.includes('collaboration resumed')`
    await waitFor(session, resumeOutcome, 'the Resume command outcome', 30_000)
    observations.resumeCommandError = await session.evaluate(`document.querySelector('[data-fusion-control-error]')?.innerText ?? null`)
    if (observations.resumeCommandError !== null) throw new Error('Resume was refused: ' + observations.resumeCommandError)
  } else if (scenario.scenario === 'tc-incomplete-approval') {
    await waitFor(session, enabled('deny'), 'the long native bash approval', 120_000)
    observations.nativeApproval = await approval()
    if (!observations.nativeApproval?.token) throw new Error('the live approval lacked an observation token')
    await session.screenshot(`${outDir}/04-incomplete-approval.png`)
    observations.captureBeforeRefusedAllow = readLineCount(capturePath)
    await clearComposer(session)
    await session.typeText('/fusion approve ' + observations.nativeApproval.id + ' ' + observations.nativeApproval.token)
    await sleep(700)
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
    observations.refusal = await waitForBody(session, body => body.includes('the complete operation is not available; only denial or Stop is permitted'), 'the trusted completeness refusal', 30_000)
    observations.captureAfterRefusedAllow = readLineCount(capturePath)
    observations.afterRefusedAllow = await approval()
    observations.markerAfterRefusedAllow = existsSync(scenario.markerPath)
    if (!(await clickAction(session, 'deny'))) throw new Error('the Deny control disappeared before the click')
  }
  await waitForBody(session, body => body.includes(scenario.finalText), 'the scripted Lead final delivery', 120_000)
  if (scenario.scenario === 'tc-mixed-plan') {
    await waitFor(session, `document.querySelector('[data-fusion-plan-accepted="2"][data-fusion-plan-total="2"]') !== null`, 'the accepted mixed plan projection', 30_000)
  }
  observations.panelFinal = await readPanel(session)
  observations.captureAfterAction = readLineCount(capturePath)
  observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
  await session.screenshot(`${outDir}/09-final.png`)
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
        coverage: stats.getAttribute('data-fusion-stats-coverage'),
        turns: stats.getAttribute('data-fusion-stats-turns'),
        turnsNumber: stats.getAttribute('data-fusion-stats-turns') === '' ? null : Number(stats.getAttribute('data-fusion-stats-turns')),
        tokens: stats.getAttribute('data-fusion-stats-tokens'),
        tokensNumber: stats.getAttribute('data-fusion-stats-tokens') === '' ? null : Number(stats.getAttribute('data-fusion-stats-tokens')),
        sidekickSessions: Number(stats.getAttribute('data-fusion-stats-sidekick-sessions')),
        roles: [...stats.querySelectorAll('[data-fusion-stats-role]')].map(role => role.textContent),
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
      offlineNotice: (() => {
        const notice = panel.querySelector('[data-fusion-offline-notice]')
        return notice === null ? null : { readiness: notice.getAttribute('data-fusion-readiness'), text: notice.innerText }
      })(),
      recoveryObserved: panel.querySelector('[data-fusion-recovery-observed]')?.getAttribute('data-fusion-recovery-observed') ?? null,
      recoveryStale: panel.querySelector('[data-fusion-recovery-stale]')?.getAttribute('data-fusion-recovery-stale') ?? null,
      message: panel.querySelector('[data-fusion-message]')?.innerText ?? null,
      recover: panel.querySelector('[data-fusion-recovery]') === null ? null : {
        confirm: button(panel, 'recover'),
        refresh: button(panel, 'recover-refresh'),
        manualVersionInput: panel.querySelector('[data-fusion-recovery-version]') !== null || panel.querySelectorAll('[data-fusion-recovery] input').length > 0,
      },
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
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const captureBefore = capturePath === undefined ? 0 : readLineCount(capturePath)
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
  // The reconnect must re-confirm the same authoritative projection and must not
  // queue or replay any command; only real requests/commands can change these.
  await sleep(800)
  const captureAfter = capturePath === undefined ? 0 : readLineCount(capturePath)
  return {
    available: true, before, diagnostics,
    offlinePanel, offlineBody: offlineBody.slice(0, 1200), onlinePanel,
    captureBefore, captureAfter,
    stateVersionBefore: before?.stateVersion ?? null,
    stateVersionOffline: offlinePanel?.stateVersion ?? null,
    stateVersionOnline: onlinePanel?.stateVersion ?? null,
  }
}


/** Parse the provider capture file into records. */
function readCapture(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  } catch {
    return []
  }
}

/** Read the menuitem rows currently rendered by the native menu. */
async function readMenuItems(session) {
  return await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => ({ text: x.innerText, disabled: x.disabled === true, popup: x.getAttribute('aria-haspopup') }))")
}


/** Re-open the model menu until one role row shows the expected configuration. */
async function waitForMenuRole(session, labelPrefix, expected, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const items = await openModelMenu(session)
    const row = items.find(item => item.text.startsWith(labelPrefix))
    if (row !== undefined && row.text.includes(expected)) {
      await closeMenu(session)
      return items
    }
    await closeMenu(session)
    await sleep(700)
  }
  throw new Error('timed out waiting for the menu row "' + labelPrefix + '" to show ' + expected)
}

/** Open the two-layer model menu and read its first layer. */
async function openModelMenu(session) {
  const opened = await clickAction(session, 'model')
  if (!opened) throw new Error('the model menu trigger was not found')
  await waitFor(session, "document.querySelectorAll('[role=menuitem]').length >= 3", 'the model menu first layer', 20_000)
  await sleep(500)
  return await readMenuItems(session)
}

/** Click one submenu parent and read the resulting menu rows. */
async function openMenuSubmenu(session, labelPrefix) {
  const opened = await clickElement(session, `[...document.querySelectorAll('[role=menuitem]')].find(x => (x.innerText || '').startsWith(${JSON.stringify(labelPrefix)}))`)
  if (!opened) throw new Error('the submenu parent was not found: ' + labelPrefix)
  await sleep(700)
  return await readMenuItems(session)
}

/** Click the menuitem whose text includes (or exactly equals) the given label. */
async function selectMenuEntry(session, label, exact = false) {
  const predicate = exact
    ? `(x.innerText || '').trim() === ${JSON.stringify(label)}`
    : `(x.innerText || '').includes(${JSON.stringify(label)})`
  const clicked = await clickElement(session, `[...document.querySelectorAll('[role=menuitem]')].find(x => ${predicate})`)
  if (!clicked) throw new Error('the menu entry was not found: ' + label)
  await sleep(800)
  return clicked
}

/** Close the open native menu with Escape. */
async function closeMenu(session) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(400)
}

/** Open the native Plugins page from the sidebar. */
async function openPluginsPage(session) {
  const opened = await clickElement(session, "[...document.querySelectorAll('button[aria-label]')].find(x => /^(插件|Plugins)$/u.test(x.getAttribute('aria-label') || ''))")
  if (!opened) throw new Error('the Plugins sidebar entry was not found')
  await waitFor(session, "document.querySelector('[data-plugin-panel]') !== null", 'the native Plugins page', 30_000)
}

/** Open the installed Fusion bundle page and wait for its settings section. */
async function openFusionBundlePage(session) {
  // A restored panel can already show the bundle page.
  if (await session.evaluate("document.querySelector('[data-plugin-detail=\"dsh-fusion-mode\"]') !== null")) {
    await waitFor(session, "document.querySelector('[data-fusion-settings]') !== null", 'the Fusion settings section', 60_000)
    await sleep(400)
    return
  }
  await waitFor(session, "document.querySelector('[data-plugin-package=\"dsh-fusion-mode\"]') !== null", 'the Fusion bundle card', 60_000)
  const opened = await clickElement(session, "document.querySelector('[data-plugin-package=\"dsh-fusion-mode\"] button')")
  if (!opened) throw new Error('the Fusion bundle card did not open')
  await waitFor(session, "document.querySelector('[data-plugin-detail=\"dsh-fusion-mode\"]') !== null", 'the Fusion bundle page', 60_000)
  await waitFor(session, "document.querySelector('[data-fusion-settings]') !== null", 'the Fusion settings section', 60_000)
  await sleep(800)
}

/** Read the Fusion settings page state and the native save control. */
async function readSettings(session) {
  return await session.evaluate(`(() => {
    const section = document.querySelector('[data-plugin-detail="dsh-fusion-mode"] section[data-plugin-config]')
    const settings = section?.querySelector('[data-fusion-settings]')
    if (section === null || section === undefined || settings === null || settings === undefined) return null
    const selects = {}
    for (const select of section.querySelectorAll('select[data-fusion-setting]')) {
      selects[select.getAttribute('data-fusion-setting')] = {
        value: select.value,
        options: [...select.options].map(option => ({ value: option.value, label: option.text })),
      }
    }
    const buttons = [...section.querySelectorAll('button')].filter(button => button.type === 'button')
    const save = buttons.at(-1) ?? null
    return {
      status: settings.getAttribute('data-fusion-settings-status'),
      dirty: settings.getAttribute('data-fusion-settings-dirty'),
      saving: settings.getAttribute('data-fusion-settings-saving'),
      selects,
      autoOpen: section.querySelector('[data-fusion-setting="autoOpenSidekick"]')?.getAttribute('data-fusion-setting-value') ?? null,
      about: [...section.querySelectorAll('[data-fusion-about-version],[data-fusion-about-dsh]')].map(node => node.innerText),
      save: save === null ? null : { text: save.innerText, disabled: save.disabled },
      catalogFailed: /原生模型目录不可用|model catalog is unavailable/u.test(settings.innerText),
      text: settings.innerText.slice(0, 1600),
    }
  })()`)
}

/** Read the settings page, tolerating a section that is still mounting. */
async function readSettingsStable(session, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let settings = await readSettings(session)
  while (settings === null && Date.now() < deadline) {
    await sleep(600)
    settings = await readSettings(session)
  }
  return settings
}

/** Stage one settings select through the native value setter and a change event. */
async function setSettingSelect(session, setting, value) {
  return await session.evaluate(`(() => {
    const select = document.querySelector('select[data-fusion-setting="${setting}"]')
    if (select === null) return 'no select'
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
    setter.call(select, ${JSON.stringify(value)})
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })()`)
}

/** Click the settings form's footer Save and wait for the write to settle. */
async function clickSaveSettings(session) {
  const clicked = await clickElement(session, "[...document.querySelectorAll('[data-plugin-detail=\"dsh-fusion-mode\"] section[data-plugin-config] button')].filter(button => button.type === 'button').at(-1)")
  if (!clicked) throw new Error('the settings Save button was not found')
  await waitFor(session, "(() => { const s = document.querySelector('[data-fusion-settings]'); return s !== null && s.getAttribute('data-fusion-settings-saving') === 'false' && s.getAttribute('data-fusion-settings-dirty') === 'false' })()", 'the saved settings document', 30_000)
  await sleep(600)
}

/** Toggle the auto-open preference to the requested value and stage the change. */
async function setAutoOpen(session, wanted) {
  const readValue = async () => await session.evaluate("document.querySelector('[data-fusion-setting=\"autoOpenSidekick\"]')?.getAttribute('data-fusion-setting-value') ?? null")
  const current = await readValue()
  if (current === String(wanted)) return current
  await session.evaluate("(() => { const s = document.querySelector('section[data-plugin-config] button[role=switch]'); if (s !== null) s.click(); return s !== null })()")
  await sleep(500)
  return await readValue()
}

/** Wait until the provider capture holds a conversational request with one marker. */
async function waitForRequestText(marker, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const records = readCapture(process.env.FUSION_CAPTURE_PATH)
    if (records.some(record => (record.purpose === null || record.purpose === undefined) && String(record.text ?? '').includes(marker))) return true
    await sleep(400)
  }
  return false
}

/** Submit one prompt and retry the Send action when the transport dropped it. */
async function submitPromptConfirmed(session, text) {
  await submitPrompt(session, text)
  if (await waitForRequestText(text, 20_000)) return
  // The reloaded client can still be outside the write-ready window; the
  // composer keeps the text, so a real user retry is one more Send click.
  await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"]')")
  await sleep(1000)
  await waitForRequestText(text, 20_000)
}

/** Return from the Plugins page to one conversation through the native sidebar row. */
async function openSessionRow(session, sessionId) {
  await waitFor(session, "document.querySelectorAll('[data-row-key^=session]').length > 0", 'the native Session rows', 30_000)
  const clicked = sessionId === undefined || sessionId === null
    ? await clickElement(session, "document.querySelector('[data-row-key^=session]')")
    : await clickElement(session, `document.querySelector('[data-row-key="session:${sessionId}"]')`)
  await sleep(1600)
  return clicked
}

/** Create one new Session through the native new-session control and wait for its composer. */
async function createNewSession(session) {
  const clicked = await clickElement(session, "[...document.querySelectorAll('button')].find(x => /新建会话|New session in/u.test(x.getAttribute('aria-label') || ''))")
  if (!clicked) throw new Error('the new-session control was not found')
  await session.waitFor("document.body.innerText.includes('描述你想要构建的内容') || document.body.innerText.includes('发消息或创建任务')", 'the new-session composer', 30_000)
  await sleep(900)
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

const observations = { scenario: scenario.scenario, rows: [], panels: [], steps: [] }
const consoleLines = []
await withManagedBrowser({ label: 'drive-m7' }, async (browser) => {
try {
  const session = await browser.connectPage()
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

  // Phase 2 of the settings scenario only reads the persisted settings and
  // creates one new Session; it must not replay the phase-1 baseline task.
  const skipBaselineTask = scenario.scenario === 'settings' && drivePhase === '2'
  observations.hero = skipBaselineTask
    ? { skipped: 'phase-2' }
    : scenario.scenario === 'nonfusion-approval'
      ? await enterPreset(session, /^standard\b|^标准/u)
      : await enterFusion(session)
  observations.rowsAtEntry = await readRows(session)
  observations.filesBeforeTask = skipBaselineTask ? { skipped: 'phase-2' } : await openFiles(session)
  await session.screenshot(`${outDir}/02-fusion-selected.png`)

  if (!skipBaselineTask) {
    console.log('task:', scenario.taskText)
    await submitPrompt(session, scenario.taskText)
    await session.screenshot(`${outDir}/03-task-sent.png`)
  }

  if (scenario.targeted) {
    await exerciseTargeted(session, observations)
  } else if (scenario.scenario === 'nonfusion-approval') {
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
  } else if (scenario.scenario === 'menu') {
    // E3-RF-01: the frozen two-layer Session menu. Lead model/effort and Sidekick
    // model/effort are independent; Reset copies the deployment defaults; no
    // deployment-default entry exists in this menu.
    const tasks = scenario.tasks
    await waitForBody(session, body => body.includes(scenario.finalText), 'the menu baseline completion', 120_000)
    await sleep(1200)
    observations.panel = await readPanel(session)
    const initial = await openModelMenu(session)
    observations.menuInitial = {
      items: initial,
      error: await session.evaluate("document.querySelector('[data-fusion-model-error]')?.innerText ?? null"),
    }
    await closeMenu(session)
    // Layer two of both role rows comes from the native catalog.
    await openModelMenu(session)
    observations.menuLayerModels = await openMenuSubmenu(session, '主导 ·')
    await closeMenu(session)
    await openModelMenu(session)
    observations.menuLayerEfforts = await openMenuSubmenu(session, '主导推理强度')
    await closeMenu(session)

    // A different Lead model: the next Lead request must use it.
    await openModelMenu(session)
    await openMenuSubmenu(session, '主导 ·')
    await selectMenuEntry(session, tasks.modelLabel)
    await sleep(1200)
    observations.menuAfterModel = await waitForMenuRole(session, '主导 ·', 'mock/mock-sidekick')
    await submitPrompt(session, tasks.secondTaskText)
    await waitForBody(session, body => body.includes(tasks.secondFinalText), 'the second menu task completion', 120_000)
    await sleep(1000)

    // An independent Lead effort: the next Lead request must carry it.
    await openModelMenu(session)
    observations.menuLeadEfforts = await openMenuSubmenu(session, '主导推理强度')
    await selectMenuEntry(session, tasks.effortLabel, true)
    await sleep(1200)
    observations.menuAfterEffort = await waitForMenuRole(session, '主导推理强度', 'high')
    await submitPrompt(session, tasks.thirdTaskText)
    await waitForBody(session, body => body.includes(tasks.thirdFinalText), 'the third menu task completion', 120_000)
    await sleep(1000)

    // Reset copies the deployment defaults into the Session configuration.
    await openModelMenu(session)
    await selectMenuEntry(session, tasks.resetLabel, true)
    observations.menuAfterReset = await waitForMenuRole(session, '主导 ·', tasks.deploymentLeadModel)
    await submitPrompt(session, tasks.fourthTaskText)
    await waitForBody(session, body => body.includes(tasks.fourthFinalText), 'the fourth menu task completion', 120_000)
    await sleep(1500)
    observations.panelFinal = await readPanel(session)
    observations.rowsFinal = await readRows(session)
    observations.handoffCards = []
    observations.capture = readCapture(process.env.FUSION_CAPTURE_PATH)
    await session.screenshot(`${outDir}/06-menu-final.png`)
  } else if (scenario.scenario === 'stats') {
    // E3-RF-04: the folded statistics of a real Lead + two Sidekick turns.
    await waitFor(session, "document.querySelector('[data-fusion-panel]') !== null", 'the Fusion control strip', Number(process.env.M7_PANEL_TIMEOUT_MS ?? 60_000))
    await waitFor(session, "(() => { const p = document.querySelector('[data-fusion-panel]'); return p !== null && (p.getAttribute('data-fusion-sidekick') || '') !== '' })()", 'the delegated Sidekick identity', 90_000)
    // The early sample must already carry real counters: an empty statistics
    // block would make the growth assertion meaningless.
    await waitFor(session, "(() => { const s = document.querySelector('[data-fusion-stats]'); if (s === null) return false; const coverage = s.getAttribute('data-fusion-stats-coverage'); const turns = s.getAttribute('data-fusion-stats-turns') || ''; return ['complete', 'partial'].includes(String(coverage)) && turns !== '' })()", 'the early statistics counters', 90_000)
    await sleep(1500)
    observations.statsEarly = (await readPanel(session))?.stats
    await waitForBody(session, body => body.includes(scenario.finalText), 'the stats scenario completion', 240_000)
    // Let the native projection faces settle and the Host fold publish.
    await sleep(3000)
    observations.panelFinal = await readPanel(session)
    observations.statsFinal = observations.panelFinal?.stats
    observations.rowsFinal = await readRows(session)
    observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
    observations.capture = readCapture(process.env.FUSION_CAPTURE_PATH)
    await session.screenshot(`${outDir}/06-stats-final.png`)
  } else if (scenario.scenario === 'settings') {
    // E3-RF-02: the native plugins.bundle.config page is the only product entry
    // that writes deployment defaults, and the preference it stores is durable.
    const tasks = scenario.tasks
    const phase = drivePhase
    if (phase === '1') {
      await waitForBody(session, body => body.includes(scenario.finalText), 'the settings baseline completion', 120_000)
      await sleep(1200)
      observations.panel = await readPanel(session)
      observations.rows = await readRows(session)
      await openPluginsPage(session)
      await openFusionBundlePage(session)
      observations.settings = await readSettings(session)
      let modelOptions = observations.settings?.selects?.leadModel?.options?.map(option => option.value) ?? []
      if (!modelOptions.includes(tasks.model)) {
        // A form whose unconfigured provider renders no model list first needs
        // the native provider choice; record that the model list was recovered
        // this way instead of hiding it.
        await setSettingSelect(session, 'leadProvider', tasks.provider)
        await sleep(700)
        observations.settingsAfterProviderReselect = await readSettings(session)
        modelOptions = observations.settingsAfterProviderReselect?.selects?.leadModel?.options?.map(option => option.value) ?? []
      }
      if (modelOptions.includes(tasks.model)) {
        await setSettingSelect(session, 'leadModel', tasks.model)
        await sleep(700)
      }
      observations.settingsAfterModelChange = await readSettings(session)
      observations.autoOpenStaged = await setAutoOpen(session, false)
      observations.settingsDirty = await readSettings(session)
      await clickSaveSettings(session)
      observations.settingsAfterSave = await readSettings(session)
      await session.screenshot(`${outDir}/07-settings-saved.png`)

      // The saved document survives a real page reload.
      await session.send('Page.reload', { ignoreCache: false })
      await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the reloaded client shell', 30_000)
      await sleep(2500)
      await openPluginsPage(session)
      await openFusionBundlePage(session)
      observations.settingsAfterReload = await readSettingsStable(session)

      // A NEW Fusion Session freezes the new default for its first Lead request.
      await openSessionRow(session, observations.panel?.lead ?? null)
      await createNewSession(session)
      const captureBeforeNew = readLineCount(process.env.FUSION_CAPTURE_PATH)
      await submitPromptConfirmed(session, tasks.newTaskText)
      await waitForBody(session, body => body.includes(tasks.newFinalText), 'the new Session completion', 120_000)
      await sleep(1500)
      observations.panelNew = await readPanel(session)
      observations.captureNewSession = readCapture(process.env.FUSION_CAPTURE_PATH).slice(captureBeforeNew)
      // The model menu is Session-only: no deployment-default entry renders here.
      observations.menuNewSession = await openModelMenu(session)
      await closeMenu(session)
      await session.screenshot(`${outDir}/08-new-session.png`)

      // The OLD Session keeps the configuration it froze when it was created.
      await openSessionRow(session, observations.panel?.lead ?? null)
      const captureBeforeOld = readLineCount(process.env.FUSION_CAPTURE_PATH)
      await submitPromptConfirmed(session, tasks.oldTaskText)
      await waitForBody(session, body => body.includes(tasks.oldFinalText), 'the old Session completion', 120_000)
      await sleep(1500)
      observations.panelOld = await readPanel(session)
      observations.captureOldSession = readCapture(process.env.FUSION_CAPTURE_PATH).slice(captureBeforeOld)

      // With the preference off, a later new Fusion Session with a delegation
      // must not auto-open the Sidekick workbench.
      await createNewSession(session)
      await submitPromptConfirmed(session, tasks.autoOpenTaskText)
      await waitFor(session, "(() => { const p = document.querySelector('[data-fusion-panel]'); return p !== null && (p.getAttribute('data-fusion-sidekick') || '') !== '' })()", 'the delegated Sidekick identity', 120_000)
      await sleep(3500)
      observations.autoOpen = {
        paneCount: await session.evaluate("document.querySelectorAll('[data-fusion-sidekick-pane]').length"),
        panel: await readPanel(session),
      }
      observations.panelFinal = observations.autoOpen.panel
      observations.rowsFinal = await readRows(session)
      observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
      observations.capture = readCapture(process.env.FUSION_CAPTURE_PATH)
      await session.screenshot(`${outDir}/09-auto-open-off.png`)
    } else {
      // Phase 2 runs after a real Host restart on the same profile.
      await openPluginsPage(session)
      await openFusionBundlePage(session)
      observations.settingsAfterRestart = await readSettings(session)
      await openSessionRow(session, null)
      await createNewSession(session)
      const captureBefore = readLineCount(process.env.FUSION_CAPTURE_PATH)
      await submitPromptConfirmed(session, tasks.persistTaskText)
      await waitForBody(session, body => body.includes(tasks.persistFinalText), 'the restarted new Session completion', 120_000)
      await sleep(1500)
      observations.panelPersist = await readPanel(session)
      observations.capturePersistSession = readCapture(process.env.FUSION_CAPTURE_PATH).slice(captureBefore)
      observations.panelFinal = observations.panelPersist
      observations.rowsFinal = await readRows(session)
      await session.screenshot(`${outDir}/10-after-restart.png`)
    }
  } else {
    observations.panelAtStart = await readPanel(session)
    await waitFor(session, "document.querySelector('[data-fusion-sidekick-pane]') !== null", 'the Sidekick pane', Number(process.env.M7_PANE_TIMEOUT_MS ?? 60_000))
    // The pane mounts before its native conversation resource finishes loading;
    // wait for the real delegated prompt and the read-only composer notice
    // instead of a fixed sleep.
    await waitFor(session, "(() => { const pane = document.querySelector('[data-fusion-sidekick-pane]'); return pane !== null && (pane.innerText || '').includes('Execute the delegated batch now') })()", 'the Sidekick pane conversation', Number(process.env.M7_PANE_TIMEOUT_MS ?? 60_000))
    await waitFor(session, "document.querySelector('[data-fusion-sidekick-pane] [data-fusion-readonly]') !== null", 'the read-only composer notice', 30_000)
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
      // The native first layer renders one row per role ("主导 · <model>"),
      // never a bare role label, so open the role submenu by its real prefix
      // through the same helpers the dedicated menu scenario uses.
      const top = await openModelMenu(session)
      const roleItem = top.find(item => /^(主导|Lead)\s*·/u.test(item.text))
      const leadItem = roleItem !== undefined
      let models = []
      if (roleItem !== undefined) {
        const prefix = roleItem.text.startsWith('主导') ? '主导 ·' : 'Lead'
        models = (await openMenuSubmenu(session, prefix)).map(item => item.text)
        await closeMenu(session)
      }
      observations.modelMenu = { top: top.map(item => item.text), leadItem, models }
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
  if (!scenario.targeted && scenario.scenario !== 'simple' && scenario.scenario !== 'lead-approval' && scenario.scenario !== 'nonfusion-approval') {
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
  if (scenario.targeted) {
    await waitForBody(session, body => body.includes(scenario.finalText), 'the same Lead transcript after refresh', 30_000)
    const delivered = observations.handoffCards.find(card => card.kind === 'interrupt' && card.phase === 'delivered')
    if (delivered !== undefined) {
      const selector = '[data-fusion-handoff-id="' + delivered.id + '"][data-fusion-handoff-phase="delivered"]'
      await waitFor(session, 'document.querySelector(' + JSON.stringify(selector) + ') !== null', 'the delivered Interrupt card after refresh', 30_000)
    }
  } else {
    await sleep(3000)
  }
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
  return
} catch (error) {
  observations.error = String(error && error.message).slice(0, 2000)
  observations.console = consoleLines.slice(-60)
  try {
    if (existsSync(outDir)) {
          const session = await browser.connectPage({ timeoutMs: 5000, connectTimeoutMs: 3000 })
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
  } catch { /* best-effort failure evidence */ }
  writeFileSync(`${outDir}/ui.json`, JSON.stringify(observations, null, 2) + '\n')
  throw error
  }
})
