#!/usr/bin/env node
/**
 * SP-01 isolated PoC browser driver.
 *
 * Drives a real DSH 0.2.2-rc.5 Web client over CDP. It only observes and clicks
 * the real rendered DOM: no Host API, no testkit, no fabricated markup. The
 * parent runner owns the Host and the managed browser; this process attaches
 * through the browser lease the runner passes in the environment.
 *
 * Phases:
 *   standard      - default-preset Standard Session: the PoC entries are
 *                   registered but must not render.
 *   fusion        - default-preset Fusion Session: menu entries, panel, routing,
 *                   keyboard, permission, other-plugin extension.
 *   after-remove  - the PoC bundle was removed live: entries and diagnostics
 *                   must disappear and the native menu must be restored.
 *
 * Usage: node scripts/poc/sp01/drive.mjs <phase> <url> <outDir> [capturePath]
 *
 * @module scripts/poc/sp01/drive
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withManagedBrowser } from '../../e2e/browser.mjs'

const phase = process.argv[2]
const url = process.argv[3]
const outDir = process.argv[4]
const capturePath = process.argv[5]
if (phase !== 'standard' && phase !== 'fusion' && phase !== 'after-remove') {
  throw new Error('usage: drive.mjs <standard|fusion|after-remove> <url> <outDir> [capturePath]')
}
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const checks = []
const observations = []

/** Record one assertion with its observed detail. */
function check(id, passed, detail) {
  checks.push({ id, passed, detail: detail === undefined ? null : detail })
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + id + (detail === undefined ? '' : ' — ' + detail))
}

/** Record one raw observation (never a pass/fail judgement). */
function observe(id, data) {
  observations.push({ id, data })
  console.log('[OBS] ' + id + ' — ' + JSON.stringify(data).slice(0, 900))
}

/** Evaluate one page expression and return its JSON value. */
async function evalJson(session, expression) {
  return await session.evaluate(expression)
}

/** Wait for a DOM predicate, with a readable failure. */
async function waitFor(session, expression, label, timeoutMs = 60000) {
  try {
    await session.waitFor(expression, label, timeoutMs)
  } catch (error) {
    throw new Error('wait failed for ' + label + ': ' + String(error && error.message ? error.message : error))
  }
}

/** Take one screenshot after a short settle. */
async function shot(session, name, settle = 600) {
  await sleep(settle)
  await session.screenshot(join(outDir, name + '.png'))
}

/** Click an element resolved by one page expression through real mouse events. */
async function clickExpression(session, expression) {
  const rect = await evalJson(session, '(() => { const el = ' + expression + '; if (!el) return null;'
    + ' el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect();'
    + ' return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height } })()')
  if (rect === null || rect.w === 0 || rect.h === 0) return false
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await session.send('Input.dispatchMouseEvent', {
      type, x: rect.x, y: rect.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1,
    })
  }
  return true
}

/** Click one selector. */
async function clickSelector(session, selector) {
  return await clickExpression(session, 'document.querySelector(' + JSON.stringify(selector) + ')')
}

/** Click a button-like element by exact visible text inside one scope. */
async function clickByText(session, text, scope = 'document') {
  const expression = '(() => { const scope = ' + scope + '; if (!scope) return null;'
    + ' const nodes = [...scope.querySelectorAll("button, [role=menuitem], [role=menuitemradio], [role=option], [role=button]")];'
    + ' return nodes.find(el => (el.innerText || el.textContent || "").trim() === ' + JSON.stringify(text) + ') ?? null })()'
  return await clickExpression(session, expression)
}

/** Press one key through CDP input. */
async function pressKey(session, key, vk = 0, code = key) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk })
  await sleep(250)
}

/** Page expression: the native model trigger identity. */
function triggerExpression() {
  return [
    '(() => {',
    '  const nodes = [...document.querySelectorAll("button[aria-haspopup=\\"menu\\"]")];',
    '  const trigger = nodes.find(el => ((el.getAttribute("aria-label") || "") + " " + (el.title || "")).match(/选择模型|Select model|model/i)) ?? nodes[0] ?? null;',
    '  if (trigger === null) return null;',
    '  return {',
    '    ariaLabel: trigger.getAttribute("aria-label"),',
    '    title: trigger.getAttribute("title"),',
    '    expanded: trigger.getAttribute("aria-expanded"),',
    '    text: (trigger.innerText || "").trim().replace(/\\s+/g, " "),',
    '    disabled: trigger.disabled === true,',
    '  };',
    '})()',
  ].join('\n')
}

/** Page expression: the open native menu rows. */
function menuExpression() {
  return [
    '(() => {',
    '  const menus = [...document.querySelectorAll("[role=\\"menu\\"]")].filter(el => el.getClientRects().length > 0);',
    '  const menu = menus[0] ?? null;',
    '  if (menu === null) return null;',
    '  const rows = [...menu.querySelectorAll("button, [role=menuitem], [role=menuitemradio], [role=switch]")]',
    '    .filter(el => el.getClientRects().length > 0)',
    '    .map(el => ({',
    '      role: el.getAttribute("role"),',
    '      text: (el.innerText || "").trim().replace(/\\s+/g, " ").slice(0, 120),',
    '      aria: el.getAttribute("aria-label"),',
    '      checked: el.getAttribute("aria-checked"),',
    '      sp01: el.getAttribute("data-sp01-model-option"),',
    '      sp01Value: el.querySelector("[data-sp01-option-value]") === null ? null : (el.querySelector("[data-sp01-option-value]").innerText || "").trim(),',
    '      disabled: el.disabled === true,',
    '    }));',
    '  return { text: (menu.innerText || "").trim().replace(/\\s+/g, " ").slice(0, 1500), rows };',
    '})()',
  ].join('\n')
}

/** Page expression: the PoC diagnostics face. */
function pocExpression() {
  return [
    '(() => {',
    '  if (typeof window.__SP01_POC__ !== "object" || window.__SP01_POC__ === null) return null;',
    '  const poc = window.__SP01_POC__;',
    '  return {',
    '    version: poc.version,',
    '    occupants: typeof poc.optionsOccupants === "function" ? poc.optionsOccupants() : null,',
    '    panel: typeof poc.panelState === "function" ? poc.panelState() : null,',
    '    routing: typeof poc.currentRouting === "function" ? poc.currentRouting() : null,',
    '    nativeTrigger: typeof poc.nativeTrigger === "function" ? poc.nativeTrigger() : null,',
    '    observations: Array.isArray(poc.observations) ? poc.observations.slice(-40) : [],',
    '    activeSessionId: typeof poc.activeSessionId === "string" ? poc.activeSessionId : null,',
    '    composition: typeof poc.composition === "function" ? poc.composition() : null,',
    '  };',
    '})()',
  ].join('\n')
}

/** Page expression: the open PoC panel. */
function panelExpression() {
  return [
    '(() => {',
    '  const panel = document.querySelector("[data-sp01-panel]");',
    '  if (panel === null) return null;',
    '  const q = selector => panel.querySelector(selector);',
    '  return {',
    '    role: panel.getAttribute("data-sp01-panel"),',
    '    title: (q("[data-sp01-panel-title]")?.innerText || "").trim(),',
    '    route: (q("[data-sp01-panel-route]")?.innerText || "").trim(),',
    '    models: [...panel.querySelectorAll("[data-sp01-panel-model]")].map(el => ({ id: el.getAttribute("data-sp01-panel-model"), checked: el.getAttribute("aria-checked") })),',
    '    efforts: [...panel.querySelectorAll("[data-sp01-panel-effort]")].map(el => ({ id: el.getAttribute("data-sp01-panel-effort"), checked: el.getAttribute("aria-checked") })),',
    '    result: (q("[data-sp01-panel-result]")?.innerText || "").trim(),',
    '    search: panel.querySelector("[data-sp01-panel-search]") !== null,',
    '  };',
    '})()',
  ].join('\n')
}

/** Read one DOM expression into JSON. */
async function triggerState(session) { return await evalJson(session, triggerExpression()) }
async function menuState(session) { return await evalJson(session, menuExpression()) }
async function pocState(session) { return await evalJson(session, pocExpression()) }
async function panelState(session) { return await evalJson(session, panelExpression()) }

/** Evaluate a simple expression against the PoC state snapshot. */
function stateMatches(expression, state) {
  try {
    return Boolean(Function('state', 'return (' + expression + ')')(state))
  } catch {
    return false
  }
}

/** Wait for a PoC projection value to satisfy one predicate expression. */
async function waitRouting(session, expression, label, timeoutMs = 20000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const state = await pocState(session)
    if (state !== null && stateMatches(expression, state)) return state
    await sleep(300)
  }
  throw new Error('routing did not reach ' + label)
}

/** Wait for the Web client shell and the composer's model trigger. */
async function waitForShell(session) {
  await waitFor(session, "document.body && document.body.innerText.includes('新会话')", 'the Web client shell', 90000)
  await waitFor(session, 'document.querySelector(\'button[aria-haspopup="menu"]\') !== null', 'the native model selector trigger', 60000)
}

/** Open the native model menu from the trigger. */
async function openModelMenu(session) {
  const opened = await evalJson(session, [
    '(() => {',
    '  const nodes = [...document.querySelectorAll("button[aria-haspopup=\\"menu\\"]")];',
    '  const trigger = nodes.find(el => ((el.getAttribute("aria-label") || "") + " " + (el.title || "")).match(/选择模型|Select model/i)) ?? nodes[0] ?? null;',
    '  if (trigger === null) return false;',
    '  trigger.click();',
    '  return true;',
    '})()',
  ].join('\n'))
  if (opened !== true) throw new Error('the native model trigger was not clickable')
  await waitFor(session, 'document.querySelector(\'[role="menu"]\') !== null', 'the native model menu', 15000)
  await sleep(500)
}

/**
 * Open the composer's native permission selector menu.
 *
 * The rc.5 composer permission seat renders the PermissionSelect trigger: its
 * accessible name is the localized "access mode, current: <preset>" label and
 * the button itself carries no aria-haspopup.
 */
async function openPermissionMenu(session) {
  return await evalJson(session, [
    '(() => {',
    '  const card = document.querySelector("[data-composer-card]") ?? document;',
    '  const buttons = [...card.querySelectorAll("button")];',
    '  const trigger = buttons.find(el => /访问模式|Access mode/i.test(el.getAttribute("aria-label") || ""));',
    '  if (trigger === undefined) return null;',
    '  trigger.click();',
    '  return { aria: trigger.getAttribute("aria-label"), text: (trigger.innerText || "").trim() };',
    '})()',
  ].join('\n'))
}

/** Whether one menu text carries the native permission preset labels. */
function isPermissionMenuText(text) {
  return /仅可查看|工作区内修改|完全权限|Read Only|Workspace Write|Full access/.test(String(text ?? ''))
}

/** Read whether any Session in the client list carries a present Fusion projection. */
async function projectionPresent(session) {
  return await evalJson(session, 'Boolean(window.__SP01_POC__ && typeof window.__SP01_POC__.projectionProbe === "function"'
    + ' && Array.isArray(window.__SP01_POC__.projectionProbe()) && window.__SP01_POC__.projectionProbe().some(row => row && row.value === true))')
}

/** Wait until the Fusion projection is present for the current Session. */
async function waitForFusionProjection(session, timeoutMs = 30000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await projectionPresent(session)) return true
    await sleep(500)
  }
  return false
}

/** Close the native model menu with Escape when it is open. */
async function closeMenuWithEscape(session) {
  await pressKey(session, 'Escape', 27)
  await sleep(300)
}

/** Read the number of captured provider requests (0 proves no model request). */
function capturedRequests() {
  if (capturePath === undefined || !existsSync(capturePath)) return 0
  const text = readFileSync(capturePath, 'utf8').trim()
  return text === '' ? 0 : text.split('\n').filter(Boolean).length
}

await withManagedBrowser({ label: 'sp01-driver-' + phase }, async browser => {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  try {
  if (phase === 'after-remove') {
    // The page from the fusion phase is still open: observe the live unload
    // first, then reload to prove the profile no longer serves the bundle.
    const liveStarted = Date.now()
    let diagnosticsAfterRemoval = null
    while (Date.now() - liveStarted < 30000) {
      diagnosticsAfterRemoval = await evalJson(session, "typeof window.__SP01_POC__ === 'object' ? 'present' : typeof window.__SP01_POC__")
      if (diagnosticsAfterRemoval === 'undefined') break
      await sleep(500)
    }
    const liveMs = Date.now() - liveStarted
    observe('live-unload', { diagnosticsAfterRemoval: diagnosticsAfterRemoval, waitedMs: liveMs })
    check('dispose.live-ledger-gone', diagnosticsAfterRemoval === 'undefined', 'diagnostics=' + String(diagnosticsAfterRemoval) + ' after ' + String(liveMs) + 'ms')
    const liveDom = await evalJson(session, '(() => ({ options: document.querySelectorAll("[data-sp01-model-option]").length, panel: document.querySelectorAll("[data-sp01-panel]").length }))()')
    check('dispose.live-entries-gone', liveDom.options === 0 && liveDom.panel === 0, JSON.stringify(liveDom))
    const fusionBeforeReload = await evalJson(session, 'document.querySelectorAll("[data-fusion-action]").length')
    if (fusionBeforeReload > 0) {
      try { await openModelMenu(session) } catch { /* the composer may be mid-rerender */ }
      const liveMenu = await menuState(session)
      observe('live-unload-menu', liveMenu)
      check('dispose.live-native-menu-restored', liveMenu !== null && liveMenu.rows.every(row => row.sp01 === null),
        liveMenu === null ? 'menu did not open' : JSON.stringify(liveMenu.rows.map(row => ({ text: row.text, sp01: row.sp01 }))))
      if (liveMenu !== null) await closeMenuWithEscape(session)
    }
    await shot(session, 'after-remove-live', 400)
    // Reload: the served client graph must no longer carry the PoC bundle.
    await session.send('Page.navigate', { url })
    await waitForShell(session)
    await sleep(1200)
    const afterReload = await pocState(session)
    check('dispose.reload-diagnostics-gone', afterReload === null, afterReload === null ? 'absent' : JSON.stringify(afterReload.version))
    await openModelMenu(session)
    const reloadedMenu = await menuState(session)
    observe('reload-menu', reloadedMenu)
    check('dispose.reload-native-menu-restored', reloadedMenu !== null
      && reloadedMenu.rows.every(row => row.sp01 === null)
      && /模型/.test(reloadedMenu.text || ''), reloadedMenu === null ? 'menu did not open' : JSON.stringify(reloadedMenu.rows.map(row => row.text)))
    check('dispose.reload-agent-team-extension-present', reloadedMenu !== null && /智能体团队协作/.test(reloadedMenu.text || ''),
      String(reloadedMenu === null ? null : reloadedMenu.text.slice(0, 200)))
    await closeMenuWithEscape(session)
    const fusionAfterReload = await evalJson(session, 'document.querySelectorAll("[data-fusion-action]").length')
    observe('fusion-after-poc-removal', { fusionActionNodes: fusionAfterReload })
    await shot(session, 'after-remove-reload', 400)
    check('no-real-provider-request', capturedRequests() === 0, 'capturedRequests=' + String(capturedRequests()))
  } else {
    await session.send('Page.navigate', { url })
    await waitForShell(session)
    // Dismiss the first-run dialog when it is present.
    await evalJson(session, "(() => { const wanted = ['继续', 'Continue']; const button = [...document.querySelectorAll('button')].find(el => wanted.includes((el.innerText || '').trim())); if (button) { button.click(); return true } return false })()")
    await sleep(1200)
    const diag = await pocState(session)
    check('native-registration.mounted', diag !== null, diag === null ? 'window.__SP01_POC__ absent' : diag.version)
    const occupants = diag === null ? [] : (diag.occupants || [])
    const occupantIds = occupants.map(row => row && row.id)
    check('native-registration.options-occupants', occupantIds.includes('agent-team')
      && occupantIds.includes('sp01-lead-model') && occupantIds.includes('sp01-sidekick-model') && occupantIds.includes('sp01-model-reset'),
      JSON.stringify(occupantIds))
    observe('options-occupants', occupants)

    if (phase === 'standard') {
      await openModelMenu(session)
      const menu = await menuState(session)
      observe('standard-root-menu', menu)
      await shot(session, 'standard-root-menu')
      check('standard-menu.native-rows', menu !== null && /模型/.test(menu.text || '') && /推理等级/.test(menu.text || ''),
        menu === null ? 'menu did not open' : (menu.text || '').slice(0, 200))
      check('standard-menu.zero-fusion-entries', menu !== null && menu.rows.every(row => row.sp01 === null),
        JSON.stringify(menu === null ? null : menu.rows.filter(row => row.sp01 !== null)))
      check('standard-menu.agent-team-extension-present', menu !== null && /智能体团队协作/.test(menu.text || ''),
        String(menu === null ? null : menu.text.slice(0, 200)))
      await closeMenuWithEscape(session)
      // Native permission selector: unchanged semantics.
      const permissionTrigger = await openPermissionMenu(session)
      let permissionMenu = null
      try {
        await waitFor(session, 'document.querySelector(\'[role="menu"]\') !== null', 'the native permission menu', 15000)
        await sleep(600)
        permissionMenu = await menuState(session)
      } catch (error) {
        observe('standard-permission-error', String(error && error.message ? error.message : error))
      }
      observe('standard-permission-menu', permissionMenu)
      await shot(session, 'standard-permission-menu', 400)
      check('standard-permission.native-menu', permissionMenu !== null && isPermissionMenuText(permissionMenu.text),
        permissionTrigger === null ? 'permission trigger not found' : JSON.stringify({ trigger: permissionTrigger, menu: permissionMenu === null ? null : permissionMenu.text.slice(0, 240) }))
      check('standard-permission.no-model-copy', permissionMenu === null || !/Mock Lead|Mock Sidekick/.test(permissionMenu.text || ''),
        String(permissionMenu === null ? null : permissionMenu.text.slice(0, 240)))
      await pressKey(session, 'Escape', 27)
      await sleep(300)
    }

    if (phase === 'fusion') {
      const heroPreset = await evalJson(session, 'document.querySelector("[data-fusion-hero-preset]") !== null')
      check('fusion-session.hero-present', heroPreset === true, String(heroPreset))
      // The composition defaults this scenario to the Fusion preset; the Host
      // publishes the Fusion projection for the bound Session. Wait for the
      // authoritative projection before reading the menu so the check is not a
      // timing race against the first projection frame.
      const projections = await evalJson(session, 'window.__SP01_POC__ && typeof window.__SP01_POC__.projectionProbe === "function" ? window.__SP01_POC__.projectionProbe() : null')
      observe('fusion-projection-probe-initial', projections)
      const fusionBound = await waitForFusionProjection(session, 30000)
      check('fusion-session.projection-present', fusionBound === true, JSON.stringify(projections))
      await openModelMenu(session)
      const menu = await menuState(session)
      observe('fusion-root-menu', menu)
      await shot(session, 'fusion-root-menu')
      const sp01Rows = menu === null ? [] : menu.rows.filter(row => row.sp01 !== null)
      check('fusion-menu.three-entries', sp01Rows.length === 3, JSON.stringify(sp01Rows.map(row => ({ role: row.sp01, text: row.text }))))
      check('fusion-menu.lead-and-sidekick-present', sp01Rows.some(row => row.sp01 === 'lead') && sp01Rows.some(row => row.sp01 === 'sidekick'),
        JSON.stringify(sp01Rows.map(row => row.sp01)))
      check('fusion-menu.native-rows-unchanged', menu !== null && /模型/.test(menu.text || '') && /推理等级/.test(menu.text || ''),
        menu === null ? 'menu did not open' : (menu.text || '').slice(0, 240))
      check('fusion-menu.agent-team-extension-present', menu !== null && /智能体团队协作/.test(menu.text || ''),
        String(menu === null ? null : menu.text.slice(0, 240)))
      const nativeModelRows = menu === null ? [] : menu.rows.filter(row => /^模型$|^推理等级$/.test(row.text) || /^模型/.test(row.text))
      observe('native-menu-rows', nativeModelRows)

      // Keyboard navigation must include the injected entries.
      const focusTrail = []
      await pressKey(session, 'ArrowDown', 40)
      for (let index = 0; index < 6; index += 1) {
        const focused = await evalJson(session, [
          '(() => {',
          '  const el = document.activeElement;',
          '  if (el === null) return null;',
          '  return { tag: el.tagName, role: el.getAttribute("role"), sp01: el.getAttribute("data-sp01-model-option"),',
          '    text: (el.innerText || "").trim().replace(/\\s+/g, " ").slice(0, 80), aria: el.getAttribute("aria-label") };',
          '})()',
        ].join('\n'))
        focusTrail.push(focused)
        await pressKey(session, 'ArrowDown', 40)
      }
      observe('keyboard-focus-trail', focusTrail)
      check('keyboard.reaches-injected-entries', focusTrail.some(row => row !== null && row.sp01 !== null),
        JSON.stringify(focusTrail.map(row => row === null ? null : (row.sp01 === null ? row.text : 'sp01:' + row.sp01))))
      await pressKey(session, 'Escape', 27)
      await sleep(400)
      const afterEscape = await evalJson(session, [
        '(() => ({',
        '  menu: document.querySelector("[role=\\"menu\\"]") !== null,',
        '  focused: document.activeElement === null ? null : { aria: document.activeElement.getAttribute("aria-label"), tag: document.activeElement.tagName },',
        '}))()',
      ].join('\n'))
      observe('escape-close', afterEscape)
      check('keyboard.escape-closes-menu', afterEscape.menu === false, JSON.stringify(afterEscape))
      check('keyboard.escape-restores-trigger-focus', afterEscape.focused !== null && /选择模型|Select model/i.test(afterEscape.focused.aria || ''),
        JSON.stringify(afterEscape.focused))

      // Lead panel, selection and native label semantics.
      const triggerBefore = await triggerState(session)
      await openModelMenu(session)
      const leadClicked = await clickSelector(session, '[data-sp01-model-option="lead"]')
      await waitFor(session, 'document.querySelector(\'[data-sp01-panel="lead"]\') !== null', 'the Fusion Lead panel', 15000)
      await sleep(600)
      const leadPanel = await panelState(session)
      observe('lead-panel', leadPanel)
      await shot(session, 'fusion-lead-panel')
      const freshDiag = await pocState(session)
      const dismissObservation = (freshDiag === null ? [] : (freshDiag.observations || [])).filter(entry => entry.name === 'dismiss')
      check('panel.dismiss-focus-observation', dismissObservation.length > 0
        && /选择模型|Select model/i.test(String(dismissObservation[dismissObservation.length - 1].data.activeAria || '')), JSON.stringify(dismissObservation))
      check('panel.lead-renders', leadClicked === true && leadPanel !== null && leadPanel.role === 'lead',
        JSON.stringify(leadPanel === null ? null : { role: leadPanel.role, route: leadPanel.route }))
      check('panel.catalog-from-native-directory', leadPanel !== null && leadPanel.models.length === 2,
        JSON.stringify(leadPanel === null ? null : leadPanel.models))
      const leadBeforeRouting = await waitRouting(session, "state.routing && state.routing.lead && state.routing.lead.model === 'mock-lead'", 'lead=mock-lead')
      observe('lead-initial-routing', leadBeforeRouting.routing)
      const leadSelected = await clickSelector(session, '[data-sp01-panel-model="mock/mock-sidekick"]')
      const leadAfter = await waitRouting(session, "state.routing && state.routing.lead && state.routing.lead.model === 'mock-sidekick'", 'lead=mock-sidekick')
      await sleep(800)
      const triggerAfterLead = await triggerState(session)
      observe('lead-routing-after', { routing: leadAfter.routing, triggerBefore: triggerBefore, triggerAfterLead: triggerAfterLead, panel: leadAfter.panel })
      check('panel.lead-selection-applies', leadSelected === true && leadAfter.routing.lead.model === 'mock-sidekick', JSON.stringify(leadAfter.routing.lead))
      check('native-label.reflects-fusion-lead-route', triggerAfterLead !== null
        && /Mock Sidekick/.test(String(triggerAfterLead.ariaLabel) + ' ' + String(triggerAfterLead.title) + ' ' + String(triggerAfterLead.text)),
        JSON.stringify(triggerAfterLead))
      await shot(session, 'fusion-lead-selected', 400)
      await pressKey(session, 'Escape', 27)
      await sleep(400)
      const panelGone = await evalJson(session, 'document.querySelector("[data-sp01-panel]") === null')
      check('panel.escape-restores-state', panelGone === true, String(panelGone))

      // Sidekick panel: independent configuration.
      await openModelMenu(session)
      await clickSelector(session, '[data-sp01-model-option="sidekick"]')
      await waitFor(session, 'document.querySelector(\'[data-sp01-panel="sidekick"]\') !== null', 'the Fusion Sidekick panel', 15000)
      await sleep(600)
      const sidePanel = await panelState(session)
      observe('sidekick-panel', sidePanel)
      await shot(session, 'fusion-sidekick-panel')
      check('panel.sidekick-renders', sidePanel !== null && sidePanel.role === 'sidekick',
        JSON.stringify(sidePanel === null ? null : { role: sidePanel.role, route: sidePanel.route }))
      await clickSelector(session, '[data-sp01-panel-model="mock/mock-lead"]')
      const sideAfter = await waitRouting(session, "state.routing && state.routing.sidekick && state.routing.sidekick.model === 'mock-lead'", 'sidekick=mock-lead')
      await sleep(600)
      observe('sidekick-routing-after', sideAfter)
      check('panel.sidekick-selection-applies', sideAfter.routing.sidekick.model === 'mock-lead', JSON.stringify(sideAfter.routing.sidekick))
      check('panel.roles-independent', sideAfter.routing.lead.model === 'mock-sidekick' && sideAfter.routing.sidekick.model === 'mock-lead',
        JSON.stringify({ lead: sideAfter.routing.lead, sidekick: sideAfter.routing.sidekick }))
      await shot(session, 'fusion-sidekick-selected', 400)
      // Reasoning effort of the Lead row.
      await pressKey(session, 'Escape', 27)
      await sleep(400)
      await openModelMenu(session)
      await clickSelector(session, '[data-sp01-model-option="lead"]')
      await waitFor(session, 'document.querySelector(\'[data-sp01-panel="lead"]\') !== null', 'the Fusion Lead panel', 15000)
      await sleep(600)
      const effortPanel = await panelState(session)
      observe('lead-effort-panel', effortPanel)
      await clickSelector(session, '[data-sp01-panel-effort="high"]')
      const effortAfter = await waitRouting(session, "state.routing && state.routing.lead && state.routing.lead.reasoningEffort === 'high'", 'lead effort=high')
      observe('lead-effort-after', effortAfter.routing)
      check('panel.effort-selection-applies', effortAfter.routing.lead.reasoningEffort === 'high', JSON.stringify(effortAfter.routing.lead))
      await pressKey(session, 'Escape', 27)
      await sleep(400)

      // Configuration-authority observation: the native Model row and the
      // Fusion Lead row are two writers of the same Native Session model.
      const beforeNative = { trigger: await triggerState(session), routing: (await pocState(session)).routing }
      await openModelMenu(session)
      const nativeModelClicked = await evalJson(session, [
        '(() => {',
        '  const rows = [...document.querySelectorAll("[role=\\"menuitem\\"]")];',
        '  const row = rows.find(el => el.getAttribute("data-sp01-model-option") === null && /^模型/.test((el.innerText || "").trim()));',
        '  if (row === undefined) return false;',
        '  row.click();',
        '  return true;',
        '})()',
      ].join('\n'))
      await waitFor(session, 'document.querySelector(\'[role="menuitemradio"]\') !== null', 'the native model pane', 15000)
      await sleep(700)
      await clickByText(session, 'Mock Lead', 'document')
      await sleep(1500)
      const afterNative = { trigger: await triggerState(session), routing: (await pocState(session)).routing }
      observe('config-authority-native-selection', { beforeNative: beforeNative, afterNative: afterNative })
      check('config-authority.native-row-changes-lead-live-state', nativeModelClicked === true && afterNative.trigger !== null
        && /Mock Lead/.test(String(afterNative.trigger.ariaLabel) + ' ' + String(afterNative.trigger.title)),
        JSON.stringify(afterNative.trigger))
      check('config-authority.fusion-snapshot-does-not-follow-native-row', afterNative.routing !== null
        && afterNative.routing.lead !== null && afterNative.routing.lead.model === 'mock-sidekick',
        JSON.stringify(afterNative.routing === null ? null : afterNative.routing.lead))
      // The Fusion route action overwrites the native live choice again.
      await openModelMenu(session)
      await clickSelector(session, '[data-sp01-model-option="lead"]')
      await waitFor(session, 'document.querySelector(\'[data-sp01-panel="lead"]\') !== null', 'the Fusion Lead panel', 15000)
      await sleep(500)
      await clickSelector(session, '[data-sp01-panel-model="mock/mock-sidekick"]')
      let restoreResult = null
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const snapshot = await pocState(session)
        if (snapshot !== null && snapshot.panel !== null && snapshot.panel.lastResult !== null) {
          restoreResult = snapshot.panel.lastResult
          break
        }
        await sleep(250)
      }
      observe('config-authority-restore-command', restoreResult)
      const restored = await waitRouting(session, "state.routing && state.routing.lead && state.routing.lead.model === 'mock-sidekick'", 'lead=mock-sidekick')
      let triggerRestored = await triggerState(session)
      for (let attempt = 0; attempt < 40 && !/Mock Sidekick/.test(String(triggerRestored === null ? '' : triggerRestored.ariaLabel) + ' ' + String(triggerRestored === null ? '' : triggerRestored.title)); attempt += 1) {
        await sleep(250)
        triggerRestored = await triggerState(session)
      }
      observe('config-authority-fusion-route-restores', { routing: restored.routing, trigger: triggerRestored, command: restoreResult })
      check('config-authority.fusion-route-overrides-live-native-selection', restoreResult !== null && restoreResult.ok === true
        && triggerRestored !== null && /Mock Sidekick/.test(String(triggerRestored.ariaLabel) + ' ' + String(triggerRestored.title)),
        JSON.stringify({ trigger: triggerRestored, command: restoreResult }))
      await pressKey(session, 'Escape', 27)
      await sleep(400)

      // Native permission selector semantics unchanged in the Fusion Session.
      const permissionTrigger = await openPermissionMenu(session)
      let fusionPermissionMenu = null
      try {
        await waitFor(session, 'document.querySelector(\'[role="menu"]\') !== null', 'the native permission menu', 15000)
        await sleep(600)
        fusionPermissionMenu = await menuState(session)
      } catch (error) {
        observe('fusion-permission-error', String(error && error.message ? error.message : error))
      }
      observe('fusion-permission-menu', fusionPermissionMenu)
      await shot(session, 'fusion-permission-menu', 400)
      check('fusion-permission.native-menu', fusionPermissionMenu !== null && isPermissionMenuText(fusionPermissionMenu.text),
        permissionTrigger === null ? 'permission trigger not found' : JSON.stringify({ trigger: permissionTrigger, menu: fusionPermissionMenu === null ? null : fusionPermissionMenu.text.slice(0, 240) }))
      check('fusion-permission.no-model-copy', fusionPermissionMenu === null || !/Mock Lead|Mock Sidekick/.test(fusionPermissionMenu.text || ''),
        String(fusionPermissionMenu === null ? null : fusionPermissionMenu.text.slice(0, 240)))
      await pressKey(session, 'Escape', 27)
      await sleep(400)
      // The Fusion client's own products are still mounted: the PoC does not
      // remove or shadow them.
      const fusionActions = await evalJson(session, '(() => ({ controls: document.querySelectorAll("[data-fusion-action]").length, modelButton: document.querySelectorAll("[data-fusion-action=\\"model\\"]").length }))()')
      observe('fusion-surfaces', fusionActions)
      check('other-plugin.fusion-surfaces-intact', fusionActions.controls > 0, JSON.stringify(fusionActions))
      check('no-real-provider-request', capturedRequests() === 0, 'capturedRequests=' + String(capturedRequests()))
      const finalState = await pocState(session)
      observe('fusion-final-poc-state', finalState === null ? null : { panel: finalState.panel, routing: finalState.routing, occupants: finalState.occupants })
      check('projection.authority-read-path', finalState !== null && finalState.routing !== null, finalState === null ? 'diagnostics absent' : JSON.stringify(finalState.routing))
    }

    if (phase === 'standard') {
      check('no-real-provider-request', capturedRequests() === 0, 'capturedRequests=' + String(capturedRequests()))
    }
  }
  } finally {
    // Evidence is written even when a phase throws: a failed observation is
    // still an observation, and the parent runner must not lose it.
    writeFileSync(join(outDir, 'checks-' + phase + '.json'), JSON.stringify({ phase, checks, observations, capturedRequests: capturedRequests() }, null, 2) + '\n')
    const failed = checks.filter(row => row.passed !== true)
    console.log('\n[' + phase + '] ' + String(checks.length - failed.length) + '/' + String(checks.length) + ' checks passed')
    if (failed.length > 0) {
      for (const row of failed) console.log('  FAILED: ' + row.id + ' — ' + String(row.detail))
      process.exitCode = 1
    }
  }
})
