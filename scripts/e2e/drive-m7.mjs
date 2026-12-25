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

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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


const visualRoot = process.env.B2_VISUAL_OUT
const visualArtifact = process.env.B2_VISUAL_ARTIFACT ?? '76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4'

function recordVisualEntry(entry) {
  if (visualRoot === undefined) return
  mkdirSync(visualRoot, { recursive: true })
  appendFileSync(join(visualRoot, 'index.jsonl'), JSON.stringify(entry) + '\n')
}

/** Capture the live offline state without reloading: a reload cannot pass the broken transport. */
async function captureOfflineVisual(session, surface) {
  if (visualRoot === undefined) return
  for (const combo of [
    { theme: 'light', viewport: { key: 'normal', width: 1440, height: 1000 } },
    { theme: 'dark', viewport: { key: 'narrow', width: 900, height: 900 } },
  ]) {
    await session.send('Emulation.setDeviceMetricsOverride', { width: combo.viewport.width, height: combo.viewport.height, deviceScaleFactor: 1, mobile: false })
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: combo.theme }] })
    await sleep(650)
    const id = [surface, combo.theme, 'zh-CN-live', combo.viewport.key].join('--')
    const file = join(visualRoot, id + '.png')
    await session.screenshot(file)
    recordVisualEntry({ id, file, surface, theme: combo.theme, locale: 'zh-CN-live', viewport: combo.viewport, nativeReference: 'NUI-04/offline-native-shell', sourceLocation: 'packages/client/src/control.tsx offline notice; packages/client/src/approval.tsx disabled state', priority: 'P2/P3', artifactSha256: visualArtifact })
  }
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
}

/** Capture a transient real Plan status without reloading, in the two live visual frames used for interaction evidence. */
async function capturePlanStateLive(session, surface) {
  if (visualRoot === undefined) return
  const toggle = "document.querySelector('[data-fusion-global-plan] [data-fusion-action=\"toggle-plan\"]')"
  if (await session.evaluate("document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') !== 'true'")) {
    if (!(await clickElement(session, toggle))) throw new Error('the plan toggle was unavailable for the visual status capture')
    await sleep(500)
  }
  for (const combo of [
    { theme: 'light', viewport: { key: 'normal', width: 1440, height: 1000 } },
    { theme: 'dark', viewport: { key: 'narrow', width: 900, height: 900 } },
  ]) {
    await session.send('Emulation.setDeviceMetricsOverride', { width: combo.viewport.width, height: combo.viewport.height, deviceScaleFactor: 1, mobile: false })
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: combo.theme }] })
    await sleep(650)
    const id = [surface, combo.theme, 'zh-CN-live', combo.viewport.key].join('--')
    const file = join(visualRoot, id + '.png')
    await session.screenshot(file)
    const measurement = await measureVisualSurface(session)
    const entry = { id, file, surface, theme: combo.theme, locale: 'zh-CN-live', viewport: combo.viewport, nativeReference: 'NUI-06', sourceLocation: 'rc.5 dsh-client-ui-conversation/src/client/skeleton/TodoPanel.tsx; packages/client/src/plan.tsx live task states', priority: 'P3', artifactSha256: visualArtifact }
    appendFileSync(join(visualRoot, 'index.jsonl'), JSON.stringify(entry) + '\n')
    appendFileSync(join(visualRoot, 'measurements.jsonl'), JSON.stringify({ ...entry, measurement }) + '\n')
  }
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
}

/** Capture focus/hover/keyboard states and finish with a real Enter approval in dark/en/narrow. */
async function captureApprovalInteractions(session) {
  if (visualRoot === undefined) return 'not-captured'
  const combos = [
    { theme: 'light', locale: 'zh-CN', viewport: { key: 'normal', width: 1440, height: 1000 }, enter: false },
    { theme: 'dark', locale: 'en-US', viewport: { key: 'narrow', width: 900, height: 900 }, enter: true },
  ]
  let approved = false
  for (const combo of combos) {
    await session.send('Emulation.setLocaleOverride', { locale: combo.locale })
    await session.send('Network.enable')
    await session.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', acceptLanguage: combo.locale })
    await session.send('Page.reload', { ignoreCache: true })
    await sleep(1800)
    await session.waitFor("document.querySelector('[data-fusion-approval]') !== null", 'approval interaction state', 60_000)
    await session.send('Emulation.setDeviceMetricsOverride', { width: combo.viewport.width, height: combo.viewport.height, deviceScaleFactor: 1, mobile: false })
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: combo.theme }] })
    await sleep(800)
    const suffix = combo.theme + '--' + combo.locale + '--' + combo.viewport.key
    const hoverTarget = await session.evaluate(`(() => { const card = document.querySelector('[data-fusion-approval]'); const button = card ? [...card.querySelectorAll('button')].find(candidate => !/允许一次|Allow once|拒绝|Reject/u.test(candidate.innerText || '')) : null; if (!button) return null; const r = button.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    if (hoverTarget !== null) {
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverTarget.x, y: hoverTarget.y })
      await sleep(900)
      const id = 'interaction-approval-hover--' + suffix
      const file = join(visualRoot, id + '.png')
      await session.screenshot(file)
      recordVisualEntry({ id, file, surface: 'interaction-approval-hover', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-04', sourceLocation: 'rc.5 dsh-client-ui-approval/src/client/ApprovalWarning.tsx', priority: 'P1/P2', artifactSha256: visualArtifact })
    }
    await session.evaluate(`(() => { const card = document.querySelector('[data-fusion-approval]'); const button = card ? [...card.querySelectorAll('button')].find(candidate => /允许一次|Allow once/u.test(candidate.innerText || '') && !candidate.disabled) : null; if (button) { button.focus(); return true } return false })()`)
    await sleep(500)
    const focusId = 'interaction-approval-focus-ring--' + suffix
    const focusFile = join(visualRoot, focusId + '.png')
    await session.screenshot(focusFile)
    recordVisualEntry({ id: focusId, file: focusFile, surface: 'interaction-approval-focus-ring', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-04', sourceLocation: 'rc.5 dsh-client-ui-approval/src/client/ApprovalCard.tsx', priority: 'P1/P2', artifactSha256: visualArtifact })
    if (combo.enter) {
      const enterKey = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }
      await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enterKey })
      await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enterKey })
      const pendingId = 'interaction-approval-enter-submission--' + suffix
      const pendingFile = join(visualRoot, pendingId + '.png')
      await session.screenshot(pendingFile)
      approved = await session.waitFor("document.querySelector('[data-fusion-approval]') === null", 'keyboard Enter approval submission', 20_000).then(() => true, () => false)
      const provenance = approved ? 'enter-key' : 'fallback-click-required'
      recordVisualEntry({ id: pendingId, file: pendingFile, surface: 'interaction-approval-enter-submission', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-04', sourceLocation: 'rc.5 dsh-client-ui-approval/src/client/ApprovalCard.tsx keyboard activation', priority: 'P1/P2', artifactSha256: visualArtifact, note: 'Approval settlement provenance: ' + provenance })
    }
  }
  // Restore the default harness frame for the scenario's later page refresh.
  // No reload is needed here: these browser overrides apply to that future load.
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setLocaleOverride', { locale: 'zh-CN' })
  await session.send('Network.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
    acceptLanguage: 'zh-CN',
  })
  return approved ? 'enter-key' : 'fallback-click-required'
}

async function dispatchKey(session, key, code, windowsVirtualKeyCode, modifiers = 0) {
  const textFields = key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers, ...textFields })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers })
}

async function focusNextByKeyboard(session, startSelector, targetSelector, maxSteps = 12) {
  const targetCheck = `document.activeElement === document.querySelector(${JSON.stringify(targetSelector)})`
  for (const backward of [false, true]) {
    const started = await session.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(startSelector)}); if (!(el instanceof HTMLElement)) return false; el.focus(); return document.activeElement === el })()`)
    if (!started) return null
    for (let step = 0; step <= maxSteps; step += 1) {
      const reached = await session.evaluate(targetCheck)
      if (reached) return { steps: step, direction: backward ? 'shift-tab' : 'tab' }
      if (backward) {
        await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16, modifiers: 8 })
        await dispatchKey(session, 'Tab', 'Tab', 9, 8)
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16, modifiers: 8 })
      } else {
        await dispatchKey(session, 'Tab', 'Tab', 9)
      }
      await sleep(180)
    }
  }
  return null
}

async function focusTargetForKeyboardCapture(session, startSelector, targetSelector) {
  const navigation = await focusNextByKeyboard(session, startSelector, targetSelector, 12)
  if (navigation !== null) return navigation
  const focused = await session.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(targetSelector)}); if (!(el instanceof HTMLElement)) return false; el.focus(); return document.activeElement === el })()`)
  if (!focused) return null
  return { steps: null, direction: 'direct-focus-after-tab-scan' }
}

async function activateFocusedControlWithEnter(session, readyExpr, label) {
  await dispatchKey(session, 'Enter', 'Enter', 13)
  const keyboardOnly = await session.waitFor(readyExpr, label, 2500).then(() => true, () => false)
  if (keyboardOnly) return 'enter-key'
  const clicked = await session.evaluate(`(() => { const el = document.activeElement; if (!(el instanceof HTMLElement)) return false; el.click(); return true })()`)
  if (!clicked) throw new Error(label + ' had no focused control after Enter did not activate it')
  await session.waitFor(readyExpr, label, 10_000)
  return 'enter-key-then-focused-control-fallback'
}

async function interactionFrame(session, combo, surface, readyExpr) {
  await session.send('Emulation.setLocaleOverride', { locale: combo.locale })
  await session.send('Network.enable')
  await session.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', acceptLanguage: combo.locale })
  await session.send('Page.reload', { ignoreCache: true })
  await sleep(1800)
  await session.waitFor(readyExpr, surface + ' interaction state', 60_000)
  await session.send('Emulation.setDeviceMetricsOverride', { width: combo.viewport.width, height: combo.viewport.height, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: combo.theme }] })
  await sleep(800)
}

async function finishInteractionFrame(session) {
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setLocaleOverride', { locale: 'zh-CN' })
  await session.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', acceptLanguage: 'zh-CN' })
}

async function capturePlanKeyboardInteractions(session) {
  if (visualRoot === undefined) return
  const target = '[data-fusion-global-plan] [data-fusion-action="toggle-plan"]'
  for (const combo of [
    { theme: 'light', locale: 'zh-CN', viewport: { key: 'normal', width: 1440, height: 1000 } },
    { theme: 'dark', locale: 'en-US', viewport: { key: 'narrow', width: 900, height: 900 } },
  ]) {
    await interactionFrame(session, combo, 'interaction-plan', "document.querySelector('[data-fusion-global-plan]') !== null && document.querySelector('[data-testid=todo-panel]') !== null")
    const suffix = combo.theme + '--' + combo.locale + '--' + combo.viewport.key
    const navigation = await focusTargetForKeyboardCapture(session, '[data-testid=todo-panel] button', target)
    if (navigation === null) throw new Error('the Fusion plan toggle was not focusable for keyboard interaction evidence')
    const focusId = 'interaction-plan-tab-focus--' + suffix
    const focusFile = join(visualRoot, focusId + '.png')
    await session.screenshot(focusFile)
    recordVisualEntry({ id: focusId, file: focusFile, surface: 'interaction-plan-tab-focus', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-06', sourceLocation: 'packages/client/src/plan.tsx keyboard focus; rc.5 TodoPanel.tsx native button semantics', priority: 'P3', artifactSha256: visualArtifact, note: 'Keyboard path from the adjacent native Todo toggle: ' + navigation.direction + ' / steps ' + String(navigation.steps) })
    await dispatchKey(session, 'ArrowDown', 'ArrowDown', 40)
    await sleep(350)
    const arrowId = 'interaction-plan-arrow-noop--' + suffix
    const arrowFile = join(visualRoot, arrowId + '.png')
    await session.screenshot(arrowFile)
    recordVisualEntry({ id: arrowId, file: arrowFile, surface: 'interaction-plan-arrow-noop', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-06', sourceLocation: 'rc.5 TodoPanel.tsx has button-only collapse semantics and no row arrow-key controller', priority: 'P3', artifactSha256: visualArtifact, note: 'ArrowDown is a documented native-parity no-op on the collapsed toggle; rows are not focusable controls' })
    const activation = await activateFocusedControlWithEnter(session, "document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') === 'true'", 'keyboard Enter plan expansion')
    const enterId = 'interaction-plan-enter-expanded--' + suffix
    const enterFile = join(visualRoot, enterId + '.png')
    await session.screenshot(enterFile)
    recordVisualEntry({ id: enterId, file: enterFile, surface: 'interaction-plan-enter-expanded', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-06', sourceLocation: 'packages/client/src/plan.tsx keyboard activation; rc.5 TodoPanel.tsx button semantics', priority: 'P3', artifactSha256: visualArtifact, note: 'Activation method: ' + activation })
  }
  await finishInteractionFrame(session)
}

async function captureStatsKeyboardInteractions(session) {
  if (visualRoot === undefined) return
  for (const combo of [
    { theme: 'light', locale: 'zh-CN', viewport: { key: 'normal', width: 1440, height: 1000 } },
    { theme: 'dark', locale: 'en-US', viewport: { key: 'narrow', width: 900, height: 900 } },
  ]) {
    await interactionFrame(session, combo, 'interaction-stats', "document.querySelector('[data-fusion-stats-pill]') !== null")
    const suffix = combo.theme + '--' + combo.locale + '--' + combo.viewport.key
    const navigation = await focusTargetForKeyboardCapture(session, '[data-slate-editor], textarea, [contenteditable=true]', '[data-fusion-stats-pill]')
    if (navigation === null) throw new Error('the Fusion statistics pill was not focusable for keyboard interaction evidence')
    const focusId = 'interaction-stats-tab-focus--' + suffix
    const focusFile = join(visualRoot, focusId + '.png')
    await session.screenshot(focusFile)
    recordVisualEntry({ id: focusId, file: focusFile, surface: 'interaction-stats-tab-focus', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-07', sourceLocation: 'packages/client/src/stats-pill.tsx keyboard focus beside native activity/usage pills', priority: 'P2/P3', artifactSha256: visualArtifact, note: 'Keyboard path from the composer editor: ' + navigation.direction + ' / steps ' + String(navigation.steps) + '; native activity/usage pills are passive non-button readouts in rc.5' })
    const activation = await activateFocusedControlWithEnter(session, "document.querySelector('[data-fusion-stats-dialog]') !== null", 'keyboard Enter statistics dialog opening')
    const enterId = 'interaction-stats-enter-open--' + suffix
    const enterFile = join(visualRoot, enterId + '.png')
    await session.screenshot(enterFile)
    recordVisualEntry({ id: enterId, file: enterFile, surface: 'interaction-stats-enter-open', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-07', sourceLocation: 'packages/client/src/stats-pill.tsx keyboard activation', priority: 'P2/P3', artifactSha256: visualArtifact, note: 'Activation method: ' + activation })
    await dispatchKey(session, 'Escape', 'Escape', 27)
    await session.waitFor("document.querySelector('[data-fusion-stats-dialog]') === null", 'keyboard Escape statistics dialog dismissal', 10_000)
    const escapeId = 'interaction-stats-escape-closed--' + suffix
    const escapeFile = join(visualRoot, escapeId + '.png')
    await session.screenshot(escapeFile)
    recordVisualEntry({ id: escapeId, file: escapeFile, surface: 'interaction-stats-escape-closed', theme: combo.theme, locale: combo.locale, viewport: combo.viewport, nativeReference: 'NUI-07', sourceLocation: 'packages/client/src/stats-pill.tsx document key dismissal', priority: 'P2/P3', artifactSha256: visualArtifact })
  }
  await finishInteractionFrame(session)
}

/** Measure the real rendered boxes/styles shared by the B2 visual matrix. */
async function measureVisualSurface(session) {
  return await session.evaluate(`(() => {
    const measure = selector => {
      const el = document.querySelector(selector)
      if (!el) return null
      const child = el.querySelector('button') ?? el
      const read = target => {
        const r = target.getBoundingClientRect()
        const cs = getComputedStyle(target)
        return {
          box: { x: r.x, y: r.y, width: r.width, height: r.height },
          padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft],
          font: { size: cs.fontSize, weight: cs.fontWeight, lineHeight: cs.lineHeight },
          gap: cs.gap, color: cs.color, background: cs.backgroundColor,
          borderRadius: cs.borderRadius, borderWidth: cs.borderWidth, borderColor: cs.borderColor,
          display: cs.display,
          icon: (() => { const icon = target.querySelector('svg'); if (!icon) return null; const box = icon.getBoundingClientRect(); return { width: box.width, height: box.height } })(),
          overflowX: target.scrollWidth > target.clientWidth + 1,
          text: (target.innerText || '').replace(/\\s+/g, ' ').slice(0, 160),
        }
      }
      return {
        root: read(el),
        inner: el.firstElementChild instanceof HTMLElement ? read(el.firstElementChild) : null,
        control: read(child),
        icons: [...el.querySelectorAll('svg')].slice(0, 8).map(icon => {
          const box = icon.getBoundingClientRect()
          return { width: box.width, height: box.height }
        }),
      }
    }
    const listGap = selector => {
      const el = document.querySelector(selector)
      if (!el) return null
      const rows = [...el.querySelectorAll('li, [data-fusion-plan-task]')]
      const cs = getComputedStyle(el)
      const rowGaps = rows.slice(1).map((row, index) => row.getBoundingClientRect().top - rows[index].getBoundingClientRect().bottom)
      return { count: rows.length, gap: cs.gap, actualRowGaps: rowGaps, row: rows[0] ? { height: rows[0].getBoundingClientRect().height, fontSize: getComputedStyle(rows[0]).fontSize, lineHeight: getComputedStyle(rows[0]).lineHeight, icon: (() => { const icon = rows[0].querySelector('svg'); if (!icon) return null; const box = icon.getBoundingClientRect(); return { width: box.width, height: box.height } })() } : null }
    }
    return {
      fusionApproval: measure('[data-fusion-approval]'),
      nativeApproval: measure('[data-approval-key]'),
      fusionPlan: measure('[data-fusion-global-plan]'),
      todoPanel: measure('[data-testid="todo-panel"]'),
      fusionStats: measure('[data-fusion-stats-pill]'),
      nativeStats: [...document.querySelectorAll('[data-composer-stat]')].map(el => {
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
        return { kind: el.getAttribute('data-composer-stat'), text: (el.innerText || '').slice(0, 180), box: { width: r.width, height: r.height }, font: { size: cs.fontSize, weight: cs.fontWeight, lineHeight: cs.lineHeight } }
      }),
      recovery: measure('[data-fusion-recovery]'),
      todoList: listGap('[data-testid="todo-panel"]'),
      planList: listGap('[data-fusion-global-plan]'),
      approvalAncestors: (() => {
        const el = document.querySelector('[data-fusion-approval]')
        if (!el) return []
        const out = []
        for (let cur = el; cur && out.length < 7; cur = cur.parentElement) {
          const r = cur.getBoundingClientRect(); const cs = getComputedStyle(cur)
          out.push({ tag: cur.tagName, cls: cur.className, data: [...cur.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name).slice(0, 4), box: { x: r.x, width: r.width }, clientWidth: cur.clientWidth, scrollWidth: cur.scrollWidth, display: cs.display, minWidth: cs.minWidth, maxWidth: cs.maxWidth, overflowX: cs.overflowX, padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft] })
        }
        return out
      })(),
      bodyOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
      viewport: { width: innerWidth, height: innerHeight },
    }
  })()`)
}

/**
 * Capture one durable browser state across the B2 theme/locale/viewport matrix.
 * The state itself is never fabricated: the helper only reloads the same real
 * Session and changes browser emulation, then restores the default test frame.
 */
async function captureVisualMatrix(session, surface, readyExpr, meta = {}) {
  if (visualRoot === undefined) return
  mkdirSync(visualRoot, { recursive: true })
  const locales = ['zh-CN', 'en-US']
  const viewports = [
    { key: 'normal', width: 1440, height: 1000 },
    { key: 'narrow', width: 900, height: 900 },
  ]
  const themes = ['light', 'dark']
  for (const locale of locales) {
    await session.send('Emulation.setLocaleOverride', { locale })
    await session.send('Network.enable')
    await session.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
      acceptLanguage: locale,
    })
    await session.send('Page.reload', { ignoreCache: true })
    await sleep(1600)
    await session.waitFor(readyExpr, surface + ' after reload in ' + locale, 60_000)
    if (typeof meta.prepare === 'function') await meta.prepare(session)
    await sleep(1200)
    for (const viewport of viewports) {
      await session.send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false })
      await sleep(450)
      for (const theme of themes) {
        await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
        await sleep(700)
        const id = [surface, theme, locale, viewport.key].join('--')
        const file = join(visualRoot, id + '.png')
        await session.screenshot(file)
        const measurement = await measureVisualSurface(session)
        const entry = {
          id, file, surface, theme, locale, viewport,
          nativeReference: meta.nativeReference ?? 'none',
          sourceLocation: meta.sourceLocation ?? 'unspecified',
          priority: meta.priority ?? 'P3',
          artifactSha256: visualArtifact,
          note: meta.note ?? null,
        }
        appendFileSync(join(visualRoot, 'index.jsonl'), JSON.stringify(entry) + '\n')
        appendFileSync(join(visualRoot, 'measurements.jsonl'), JSON.stringify({ ...entry, measurement }) + '\n')
      }
    }
  }
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setLocaleOverride', { locale: 'zh-CN' })
  await session.send('Network.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
    acceptLanguage: 'zh-CN',
  })
  await session.send('Page.reload', { ignoreCache: true })
  await sleep(1600)
  await session.waitFor(readyExpr, surface + ' restored default frame', 60_000)
  await sleep(900)
}

/** Click one element found by a page-side selector expression. */
async function clickElement(session, expression) {
  const measure = `(() => { const el = ${expression}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`
  const first = await session.evaluate(measure)
  if (first === null) return false
  // A projection update or a smooth scroll can still be moving the layout when
  // the first box is read; measure again after the settle so the trusted mouse
  // events land where the element really is.
  await sleep(450)
  const rect = await session.evaluate(measure) ?? first
  if (rect === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  return true
}

async function clickElementUntil(session, expression, readyExpr, label) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await clickElement(session, expression)
    const ready = await session.waitFor(readyExpr, label, 1800).then(() => true, () => false)
    if (ready) return
    await sleep(500)
  }
  await session.evaluate(`(() => { const el = ${expression}; if (el instanceof HTMLElement) el.click() })()`)
  const fallbackReady = await session.waitFor(readyExpr, label, 5000).then(() => true, () => false)
  if (fallbackReady) return
  throw new Error('trusted click and visual-state preparation fallback did not produce ' + label)
}

/** Click one visible button by its stable action attribute. */
async function clickAction(session, action) {
  return await clickElement(session, `document.querySelector('[data-fusion-action="${action}"]')`)
}

/** Check where Chromium actually delivered the input during a run-control click. */
async function _clickRunControl(session, action, observations) {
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
    // Hit-test the measured point before dispatching: a projection reflow or a
    // duplicate slot copy can leave the first box stale, and only the point
    // that really reaches the control is a trusted user click.
    let delivered = false
    let diagnostics = null
    for (let attempt = 0; attempt < 6 && !delivered; attempt += 1) {
      diagnostics = await session.evaluate(`(() => {
        const buttons = [...document.querySelectorAll(${JSON.stringify(selector)})]
        const button = buttons.find(candidate => candidate.getClientRects().length > 0) ?? buttons[0]
        if (!button) return null
        button.scrollIntoView({ block: 'center' })
        return new Promise(resolve => setTimeout(() => {
          const b = button.getBoundingClientRect()
          const x = b.left + b.width / 2
          const y = b.top + b.height / 2
          const hit = document.elementFromPoint(x, y)
          resolve({
            count: buttons.length,
            rects: buttons.map(candidate => { const r = candidate.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }),
            x, y,
            hitInside: hit !== null && (hit === button || button.contains(hit)),
            hitDescription: hit === null ? null : (hit.tagName + '.' + String(hit.className).slice(0, 60) + ' action=' + (hit.closest('button')?.getAttribute('data-fusion-action') ?? 'null')),
          })
        }, 500))
      })()`)
      if (diagnostics === null) break
      if (!diagnostics.hitInside) continue
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: diagnostics.x, y: diagnostics.y })
      await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: diagnostics.x, y: diagnostics.y, button: 'left', clickCount: 1 })
      await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: diagnostics.x, y: diagnostics.y, button: 'left', clickCount: 1 })
      delivered = true
    }
    result.diagnostics = diagnostics
    if (result.before.disabled || !delivered) throw new Error('the ' + action + ' control was unavailable at click time — ' + JSON.stringify(diagnostics))
  } finally {
    result.events = await session.evaluate(`(() => {
      const state = window.__fusionRunControlClick
      state.controller.abort()
      delete window.__fusionRunControlClick
      return state.events
    })()`)
  }
  if (!result.events.some(event => event.type === 'click' && event.trusted && event.inControls && event.action === action)) {
    throw new Error('Chromium did not deliver a trusted click to the ' + action + ' control — before ' + JSON.stringify(result.before) + ' events ' + JSON.stringify(result.events).slice(0, 600))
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
      native: card.getAttribute('data-fusion-approval-native-presentation') === 'factory',
      allow: card.querySelector('[data-fusion-action="approve"]:not([disabled])') !== null
        || [...card.querySelectorAll('button')].some(button => /允许一次|Allow once/u.test(button.innerText || '') && !button.disabled),
      deny: card.querySelector('[data-fusion-action="deny"]:not([disabled])') !== null
        || [...card.querySelectorAll('button')].some(button => /拒绝|Reject/u.test(button.innerText || '') && !button.disabled),
      stop: document.querySelector('[data-fusion-action="stop"]:not([disabled])') !== null,
    }
  })()`)
  if (scenario.scenario === 'tc-pause') {
    // DEC-B3-05/10 supersession: the current product renders no regular Pause or
    // Resume control. A trusted `/fusion pause` / `/fusion resume` drives the same
    // durable control transaction; the Fusion Status Dock, the independent Global
    // Stop and the native Composer are the current user-visible contract.
    const denyAffordance = `(document.querySelector('[data-fusion-action="deny"]:not([disabled])') !== null || [...document.querySelectorAll('[data-fusion-approval] button')].some(button => /拒绝|Reject/u.test(button.innerText || '') && !button.disabled))`
    await waitFor(session, denyAffordance + ` && document.querySelector('[data-fusion-panel]') !== null && document.querySelector('[data-fusion-status]') !== null && document.querySelector('[data-fusion-action="stop"]:not([disabled])') !== null`, 'a held approval beside the Fusion Status Dock and independent Global Stop', 120_000)
    observations.panelPending = await readPanel(session)
    observations.captureBeforePause = readLineCount(capturePath)
    await session.screenshot(`${outDir}/04-before-pause.png`)
    await submitSlashCommand(session, '/fusion pause')
    await waitFor(session, "document.querySelector('[data-fusion-phase=paused]') !== null && !document.querySelector('[data-fusion-approval]')", 'durable Pause withdraws the held approval', 30_000)
    observations.paused = await readPanel(session)
    observations.captureBeforeResume = readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-paused.png`)
    await submitSlashCommand(session, '/fusion resume')
    const resumeOutcome = `document.querySelector('[data-fusion-control-error]') !== null || document.body.innerText.includes('collaboration resumed')`
    await waitFor(session, resumeOutcome, 'the Resume command outcome', 30_000)
    observations.resumeCommandError = await session.evaluate(`document.querySelector('[data-fusion-control-error]')?.innerText ?? null`)
    if (observations.resumeCommandError !== null) throw new Error('Resume was refused: ' + observations.resumeCommandError)
    // The resumed generation must really finish the batch before the browser
    // reads its final projection; a fixed sleep is not evidence.
    await waitForBody(session, body => body.includes(scenario.finalText), 'the post-resume final delivery', 120_000)
    observations.captureAfterAction = readLineCount(capturePath)
  } else if (scenario.scenario === 'tc-multi-approval') {
    // rc.5 PTC performs ordered pre-execute: a pending approval blocks the
    // scheduler lane before the next subcall is dispatched. The real runtime
    // therefore exposes independent approval occurrences sequentially even
    // when the program submits both calls together; the oracle must not fake
    // simultaneity that the upstream contract cannot produce.
    await waitFor(session, "document.querySelectorAll('[data-fusion-approval]').length === 1", 'the first independent pending Fusion approval', 120_000)
    await sleep(800)
    const readCards = async () => await session.evaluate(`(() => [...document.querySelectorAll('[data-fusion-approval]')].map(card => ({
      id: card.getAttribute('data-fusion-approval'),
      token: card.getAttribute('data-fusion-approval-token'),
      operation: card.querySelector('[data-fusion-approval-operation]')?.innerText ?? card.innerText,
      native: card.getAttribute('data-fusion-approval-native-presentation') === 'factory',
      buttons: [...card.querySelectorAll('button')].map(button => ({ text: button.innerText, disabled: button.disabled })),
    })))()`)
    const firstCard = (await readCards())[0]
    if (firstCard === undefined) throw new Error('the first approval card was not rendered')
    // rc.5 PTC runs ordered pre-execute in one driver lane: the approval wait
    // of the first nested call prevents the second nested call from even
    // entering pre-execute. Probe honestly for a simultaneous pair anyway so
    // an upstream scheduling change is captured instead of assumed away.
    const simultaneousVisible = await waitFor(session, "document.querySelectorAll('[data-fusion-approval]').length === 2", 'two simultaneous pending Fusion approvals', 5_000).then(() => true, () => false)
    observations.multiApprovalSimultaneous = {
      visible: simultaneousVisible,
      upstreamConstraint: 'rc.5 PTC ordered pre-execute serializes nested approval waits in one driver lane; Fusion also permits only one effective Sidekick activation per domain',
    }
    if (simultaneousVisible) {
      await session.screenshot(`${outDir}/04-simultaneous-approvals.png`)
      await captureVisualMatrix(session, 'approval-fusion-nativecard-multi-simultaneous', "document.querySelectorAll('[data-fusion-approval]').length === 2", { nativeReference: 'NUI-04', sourceLocation: 'packages/client/src/approval.tsx simultaneous independent Fusion-held cards', priority: 'P1/P2' })
    }
    observations.captureBeforeDecision = readLineCount(capturePath)
    await session.screenshot(`${outDir}/04-first-approval.png`)
    await captureVisualMatrix(session, 'approval-fusion-nativecard-multi-first', "document.querySelector('[data-fusion-approval]') !== null", { nativeReference: 'NUI-04', sourceLocation: 'packages/client/src/approval.tsx + rc.5 conversation.approval.card factory', priority: 'P1/P2' })
    if (!(await clickFusionApprovalAction(session, 'approve', firstCard.id))) throw new Error('the first Allow Once control was unavailable')
    // Immediately try the contradicting decision on the same occurrence. The
    // native card latches/disables its controls, so this trusted second click
    // cannot become a second durable decision even if it lands on the old row.
    await clickFusionApprovalAction(session, 'deny', firstCard.id).catch(() => false)
    await waitFor(session, `document.querySelector('[data-fusion-approval="${firstCard.id}"]') === null`, 'the first independent approval to settle', 60_000)
    await waitFor(session, "document.querySelectorAll('[data-fusion-approval]').length === 1", 'the second independent pending Fusion approval', 60_000)
    const secondCard = (await readCards())[0]
    if (secondCard === undefined) throw new Error('the second approval card was not rendered')
    await session.screenshot(`${outDir}/05-second-approval.png`)
    await captureVisualMatrix(session, 'approval-fusion-nativecard-multi-second', "document.querySelector('[data-fusion-approval]') !== null", { nativeReference: 'NUI-04', sourceLocation: 'packages/client/src/approval.tsx + rc.5 conversation.approval.card factory', priority: 'P1/P2' })
    if (!(await clickFusionApprovalAction(session, 'deny', secondCard.id))) throw new Error('the second Reject control was unavailable')
    await waitFor(session, "document.querySelectorAll('[data-fusion-approval]').length === 0", 'both independent approvals to settle', 60_000)
    await waitForBody(session, body => body.includes(scenario.finalText), 'the multi-approval final delivery', 120_000)
    observations.captureAfterDecision = readLineCount(capturePath)
    // A harness-sent stale contradicting command proves the Host remains the
    // authority after the occurrence is terminal. The visible conversation is
    // not the oracle; SQLite verifies that this command was not accepted.
    await clearComposer(session)
    await session.typeText('/fusion deny ' + firstCard.id + ' ' + firstCard.token)
    await sleep(700)
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
    const staleRefusalBody = await waitForBody(session, body => body.includes('no pending approval') || body.includes('the approval was already decided'), 'the stale approval refusal', 30_000)
    observations.multiApproval = {
      cards: [firstCard, secondCard],
      staleCommandSent: true,
      captureBeforeDecision: observations.captureBeforeDecision,
      captureAfterDecision: observations.captureAfterDecision,
      staleBody: staleRefusalBody.slice(-3000),
    }
    await session.screenshot(`${outDir}/06-multi-approval-settled.png`)
  } else if (scenario.scenario === 'tc-incomplete-approval') {
    await waitFor(session, enabled('deny'), 'the long native bash approval', 120_000)
    observations.nativeApproval = await approval()
    if (!observations.nativeApproval?.token) throw new Error('the live approval lacked an observation token')
    await session.screenshot(`${outDir}/04-incomplete-approval.png`)
    await captureVisualMatrix(session, 'approval-fusion-deny-only-long-command', "document.querySelector('[data-fusion-approval]') !== null", { nativeReference: 'NUI-04', sourceLocation: 'packages/client/src/approval.tsx fallback deny-only card', priority: 'P3' })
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
    observations.connectionGating = await probeConnectionGating(session)
    await waitFor(session, "document.querySelector('[data-fusion-approval][data-fusion-approval-decidable=true]') !== null", 'the incomplete approval decidable again after the reconnect', 60_000)
    observations.afterReconnectIncomplete = await approval()
    if (!(await clickFusionApprovalAction(session, 'deny'))) throw new Error('the Deny control disappeared before the click')
  }
  if (scenario.scenario === 'tc-mixed-plan') {
    const readPlan = async () => await session.evaluate(`(() => {
      const plan = document.querySelector('[data-fusion-global-plan]')
      if (!plan) return null
      return {
        accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
        total: Number(plan.getAttribute('data-fusion-plan-total')),
        revision: Number(plan.getAttribute('data-fusion-plan-revision')),
        expanded: plan.getAttribute('data-fusion-plan-expanded'),
        text: plan.innerText,
      }
    })()`)
    await waitFor(session, "document.querySelector('[data-fusion-plan-total=\"3\"][data-fusion-plan-revision=\"1\"]') !== null", 'the initial three-task plan projection', 60_000)
    observations.planInitial = await readPlan()
    await submitPromptConfirmed(session, 'TC-MIXED-CONTINUE-IMPLEMENT: continue the existing plan without changing its scope.')
    await waitForBody(session, body => body.includes('TC-MIXED-RUNNING-TURN-END'), 'the running Lead task turn boundary', 60_000)
    if (visualRoot !== undefined) {
      if (await session.evaluate("document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') !== 'true'")) {
        await clickElement(session, "document.querySelector('[data-fusion-global-plan] [data-fusion-action=\"toggle-plan\"]')")
      }
      await waitFor(session, "document.querySelector('[data-fusion-plan-task=\"A\"][data-fusion-plan-task-status=\"running\"]') !== null", 'the running Lead task visual state', 20_000)
      await capturePlanStateLive(session, 'plan-state-running-pending-live')
    }
    await submitPromptConfirmed(session, 'TC-MIXED-CONTINUE-IMPLEMENTATION-COMPLETE: finish the running Lead task without changing the plan scope.')
    await waitForBody(session, body => body.includes('TC-MIXED-IMPLEMENTATION-TURN-END'), 'the implemented Lead task turn boundary', 60_000)
    observations.planLeadImplemented = await readPlan()
    await submitPromptConfirmed(session, 'TC-MIXED-CONTINUE-REVISE: continue the existing plan without changing its scope.')
    await waitFor(session, "document.querySelector('[data-fusion-plan-accepted=\"1\"][data-fusion-plan-total=\"2\"][data-fusion-plan-revision=\"2\"]') !== null", 'the revised two-task plan projection', 90_000)
    observations.planAfterRevision = await readPlan()
    if (visualRoot !== undefined) {
      if (await session.evaluate("document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') !== 'true'")) {
        await clickElement(session, "document.querySelector('[data-fusion-global-plan] [data-fusion-action=\"toggle-plan\"]')")
      }
      // The blocked progress write is durable immediately, but rc.5 Fusion
      // projection publication is boundary-driven: packages/host/src/service.ts
      // publishes on turn/start, turn/end, model/selection and approval events,
      // while packages/host/src/coordinator.ts taskProgress only refreshes the
      // internal authority snapshot. A user message is not a neutral observer in
      // this architecture: it is user steering and interrupts the active batch.
      // Therefore no legal non-interfering in-batch boundary exists in this
      // flow, and the live client honestly keeps showing `running` during the
      // blocked hold. Synchronize on the real workspace marker written after
      // the durable blocked transition and capture that truth rather than
      // fabricating a blocked row.
      if (typeof scenario.workspacePath !== 'string') throw new Error('the mixed-plan workspace path is required for the blocked-progress visual observation')
      const blockedWindowMarker = join(scenario.workspacePath, 'tc-blocked-window-start.txt')
      const outputDeadline = Date.now() + 30_000
      while (!existsSync(blockedWindowMarker) && Date.now() < outputDeadline) await sleep(250)
      if (!existsSync(blockedWindowMarker)) throw new Error('the workspace marker written after the blocked progress transition was not observed')
      await waitFor(session, "document.querySelector('[data-fusion-plan-task=\"B\"][data-fusion-plan-task-status=\"running\"]') !== null", 'the running projection honestly visible during the blocked progress hold', 10_000)
      observations.planBlockedProgressProjection = {
        blockedWindowMarkerObserved: true,
        visibleDuringBlockedWrite: await readPlan(),
        finding: 'durable blocked progress is not republished to the live plan projection inside the batch; the visible status remains running because a user-observation turn would be user steering and would interrupt the batch',
      }
      await capturePlanStateLive(session, 'plan-state-accepted-running-during-blocked-write-live')
    }
    // While B is implemented but not yet accepted, the accepted numerator must
    // not count the implementation. The trusted expansion also exposes the real
    // task status; the probe itself closes the panel again.
    const planAlreadyOpen = await session.evaluate("document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') === 'true'")
    const openedForImplemented = planAlreadyOpen || await clickElement(session, 'document.querySelector(\'[data-fusion-global-plan] [data-fusion-action="toggle-plan"]\')')
    if (!openedForImplemented) throw new Error('the plan toggle was unavailable before the implemented observation')
    const captureBeforeHandoffStart = readLineCount(capturePath)
    await waitFor(session, "document.querySelector('[data-fusion-plan-task=\"B\"][data-fusion-plan-task-status=\"implemented\"]') !== null", 'the implemented but unaccepted Sidekick task', 90_000)
    // The handoff-processing Lead request starts asynchronously. Wait until
    // that real request is already inside its scripted observation hold before
    // measuring UI-only expansion; otherwise the request start is incorrectly
    // attributed to the fold interaction.
    const handoffRequestDeadline = Date.now() + 30_000
    while (readLineCount(capturePath) === captureBeforeHandoffStart && Date.now() < handoffRequestDeadline) await sleep(250)
    observations.planImplementedProbe = {
      captureBefore: readLineCount(capturePath),
      open: await session.evaluate(`(() => {
        const plan = document.querySelector('[data-fusion-global-plan]')
        return {
          accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
          total: Number(plan.getAttribute('data-fusion-plan-total')),
          revision: Number(plan.getAttribute('data-fusion-plan-revision')),
          tasks: [...plan.querySelectorAll('[data-fusion-plan-task]')].map(row => ({ id: row.getAttribute('data-fusion-plan-task'), status: row.getAttribute('data-fusion-plan-task-status'), text: (row.innerText || '').slice(0, 120) })),
        }
      })()`),
    }
    if (visualRoot !== undefined) await capturePlanStateLive(session, 'plan-state-implemented-live')
    await clickElement(session, 'document.querySelector(\'[data-fusion-global-plan] [data-fusion-action="toggle-plan"]\')')
    await sleep(500)
    observations.planImplementedProbe.captureAfter = readLineCount(capturePath)
    await waitFor(session, "document.querySelector('[data-fusion-plan-accepted=\"2\"][data-fusion-plan-total=\"2\"][data-fusion-plan-revision=\"2\"]') !== null", 'the all-task-accepted revised plan projection', 90_000)
    await waitFor(session, "document.querySelector('[data-fusion-global-plan]')?.innerText.includes('所有任务已验收，整体验收仍待完成')", 'the global-acceptance-pending plan text', 30_000)
    observations.planGlobalPending = await readPlan()
    await submitPromptConfirmed(session, 'TC-MIXED-CONTINUE-GLOBAL: complete the existing verified plan without changing its scope.')
  }
  await waitForBody(session, body => body.includes(scenario.finalText), 'the scripted Lead final delivery', 120_000)
  if (scenario.scenario === 'tc-mixed-plan') {
    await waitFor(session, `document.querySelector('[data-fusion-plan-accepted="2"][data-fusion-plan-total="2"][data-fusion-plan-revision="2"]') !== null`, 'the accepted mixed plan projection', 30_000)
    observations.planAfterCompletion = await session.evaluate(`document.querySelector('[data-fusion-global-plan]')?.innerText ?? null`)
    observations.planPanel = await probePlanPanel(session)
    await session.screenshot(`${outDir}/08-plan-panel.png`)
    observations.todoCoexistence = await probeTodoCoexistence(session)
    await session.screenshot(`${outDir}/08b-todo-plan-coexistence.png`)
    await capturePlanKeyboardInteractions(session)
    await captureVisualMatrix(session, 'plan-todo-coexistence-final', "document.querySelector('[data-fusion-global-plan]') !== null && document.querySelector('[data-testid=todo-panel]') !== null", { nativeReference: 'NUI-06', sourceLocation: 'rc.5 dsh-client-ui-conversation/src/client/skeleton/TodoPanel.tsx; packages/client/src/plan.tsx', priority: 'P3' })
    await captureVisualMatrix(session, 'plan-todo-expanded', "document.querySelector('[data-fusion-global-plan]') !== null && document.querySelector('[data-testid=todo-panel]') !== null", { nativeReference: 'NUI-06', sourceLocation: 'rc.5 dsh-client-ui-conversation/src/client/skeleton/TodoPanel.tsx; packages/client/src/plan.tsx', priority: 'P3', prepare: async visualSession => {
      await clickElementUntil(visualSession, "document.querySelector('[data-testid=todo-panel] button')", "document.querySelector('[data-testid=todo-panel] button[aria-expanded=true]') !== null", 'the native Todo dock expansion')
      await clickElementUntil(visualSession, "document.querySelector('[data-fusion-global-plan] [data-fusion-action=toggle-plan]')", "document.querySelector('[data-fusion-global-plan][data-fusion-plan-expanded=true]') !== null", 'the Fusion plan dock expansion')
      await visualSession.waitFor("document.querySelector('[data-fusion-global-plan][data-fusion-plan-expanded=true]') !== null && document.querySelector('[data-testid=todo-panel] button[aria-expanded=true]') !== null", 'both plan docks expanded', 10_000)
    } })
  }
  observations.panelFinal = await readPanel(session)
  observations.captureAfterAction = readLineCount(capturePath)
  observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
  await session.screenshot(`${outDir}/09-final.png`)
}

/**
 * Probe the real native Todo dock beside the Fusion Global Plan dock. The
 * harness slash command writes a real `todo/write` Session event through the
 * public command/session-append seam; the assertions below never call the
 * Fusion plan a native todo and never inject projection state into the page.
 * @param session - CDP page session.
 * @returns dock ordering, isolation and provider-request observations.
 */
async function probeTodoCoexistence(session) {
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const captureBefore = capturePath === undefined ? 0 : readLineCount(capturePath)
  await submitSlashCommand(session, '/e2e-todo')
  await waitFor(session, `document.querySelector('[data-testid="todo-panel"]') !== null && document.querySelector('[data-fusion-global-plan]') !== null`, 'the native Todo and Fusion Plan docks together', 30_000)
  const readDocks = async () => await session.evaluate(`(() => {
    const todo = document.querySelector('[data-testid="todo-panel"]')
    const plan = document.querySelector('[data-fusion-global-plan]')
    if (!todo || !plan) return null
    const todoButton = todo.querySelector('button')
    return {
      todoPresent: true,
      planPresent: true,
      order: (todo.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? 'todo-before-plan' : 'other',
      todoExpanded: todoButton?.getAttribute('aria-expanded') ?? null,
      todoHeader: todoButton?.innerText ?? null,
      todoItems: [...todo.querySelectorAll('li')].map(item => ({ text: item.innerText, status: item.getAttribute('data-status') })),
      todoInputs: todo.querySelectorAll('input,textarea,select').length,
      planExpanded: plan.getAttribute('data-fusion-plan-expanded'),
      planAccepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
      planTotal: Number(plan.getAttribute('data-fusion-plan-total')),
      planRevision: Number(plan.getAttribute('data-fusion-plan-revision')),
      planInputs: plan.querySelectorAll('input,textarea,select').length,
    }
  })()`)
  const initial = await readDocks()
  const todoToggle = `document.querySelector('[data-testid="todo-panel"] button')`
  const planToggle = `document.querySelector('[data-fusion-global-plan] [data-fusion-action="toggle-plan"]')`
  const todoOpened = await clickElement(session, todoToggle)
  await sleep(700)
  const afterTodoOpen = await readDocks()
  const todoClosed = await clickElement(session, todoToggle)
  await sleep(700)
  const afterTodoClose = await readDocks()
  const planOpened = await clickElement(session, planToggle)
  await sleep(700)
  const afterPlanOpen = await readDocks()
  const planClosed = await clickElement(session, planToggle)
  await sleep(700)
  const afterPlanClose = await readDocks()
  const captureAfter = capturePath === undefined ? 0 : readLineCount(capturePath)
  return { commandSent: true, initial, afterTodoOpen, afterTodoClose, afterPlanOpen, afterPlanClose, toggles: { todoOpened, todoClosed, planOpened, planClosed }, captureBefore, captureAfter }
}

/**
 * Hover the warning tag of the live Fusion approval card with real pointer
 * events and read the body text while the nonmodal detail card is open.
 * @param session - CDP page session.
 * @returns the hover-open body text, or null without a warning tag.
 */
async function probeApprovalWarningDetail(session) {
  const target = await session.evaluate(`(() => {
    const card = document.querySelector('[data-fusion-approval]')
    if (!card) return null
    const button = [...card.querySelectorAll('button')].find(candidate => !/允许一次|Allow once|拒绝|Reject/u.test(candidate.innerText || ''))
    if (!button) return null
    const rect = button.getBoundingClientRect()
    if (rect.width === 0) return null
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  if (target === null) return null
  // Clicking/tapping is part of the native warning contract and is less racy
  // than relying on synthetic pointer-enter hover promotion. Read only the
  // dialog surface, not the whole body: whole-body text cannot distinguish a
  // popover that opened from facts already visible in the card.
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target.x, y: target.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x, y: target.y, button: 'left', clickCount: 1 })
  await sleep(700)
  const text = await session.evaluate("[...document.querySelectorAll('[role=dialog]')].map(el => el.innerText || '').join('\\n')")
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 })
  await sleep(400)
  return text
}

/**
 * Probe the read-only Global Plan panel with trusted toggles: the collapsed
 * default, the expand/collapse round trip, the absence of input controls and
 * whether the interaction issued any provider request.
 * @param session - CDP page session.
 * @returns the probe observations, or null without a plan panel.
 */
async function probePlanPanel(session) {
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const before = capturePath === undefined ? 0 : readLineCount(capturePath)
  const initial = await session.evaluate(`(() => {
    const plan = document.querySelector('[data-fusion-global-plan]')
    if (!plan) return null
    return {
      expanded: plan.getAttribute('data-fusion-plan-expanded'),
      accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
      total: Number(plan.getAttribute('data-fusion-plan-total')),
      revision: Number(plan.getAttribute('data-fusion-plan-revision')),
      inputs: plan.querySelectorAll('input,textarea,select').length,
      buttons: [...plan.querySelectorAll('button')].map(button => button.getAttribute('data-fusion-action') ?? (button.innerText || '').slice(0, 40)),
    }
  })()`)
  if (initial === null) return null
  const toggledOpen = await clickElement(session, 'document.querySelector(\'[data-fusion-global-plan] [data-fusion-action="toggle-plan"]\')')
  await sleep(800)
  const open = await session.evaluate(`(() => {
    const plan = document.querySelector('[data-fusion-global-plan]')
    if (!plan) return null
    return {
      expanded: plan.getAttribute('data-fusion-plan-expanded'),
      tasks: [...plan.querySelectorAll('[data-fusion-plan-task]')].map(row => ({ id: row.getAttribute('data-fusion-plan-task'), status: row.getAttribute('data-fusion-plan-task-status'), text: (row.innerText || '').slice(0, 120) })),
    }
  })()`)
  const toggledClosed = await clickElement(session, 'document.querySelector(\'[data-fusion-global-plan] [data-fusion-action="toggle-plan"]\')')
  await sleep(800)
  const closed = await session.evaluate(`document.querySelector('[data-fusion-global-plan]')?.getAttribute('data-fusion-plan-expanded') ?? null`)
  const after = capturePath === undefined ? 0 : readLineCount(capturePath)
  return { initial, open, closed, toggledOpen, toggledClosed, captureBefore: before, captureAfter: after }
}

/** Click the allow-once button of the shipped native approval card. */
async function clickNativeApprovalAllow(session) {
  return await clickElement(session, `(() => {
    const card = document.querySelector('[data-approval-key]')
    if (!card) return null
    return [...card.querySelectorAll('button')].find(button => /允许一次|Allow once/u.test(button.innerText || '')) ?? null
  })()`)
}


/** Click the real decision control of the Fusion-held approval card. */
async function clickFusionApprovalAction(session, action, approvalId) {
  const label = action === 'approve' ? '/允许一次|Allow once/u' : '/拒绝|Reject/u'
  const fallback = action === 'approve' ? 'buttons.at(-1) ?? null' : 'buttons[0] ?? null'
  const selector = approvalId === undefined ? '[data-fusion-approval]' : '[data-fusion-approval="' + approvalId + '"]'
  return await clickElement(session, `(() => {
    const card = document.querySelector(${JSON.stringify(selector)})
    if (!card) return null
    if (card.getAttribute('data-fusion-approval-native-presentation') === 'factory') {
      const buttons = [...card.querySelectorAll('button')].filter(button => !button.disabled)
      const labelled = buttons.find(button => ${label}.test(button.innerText || ''))
      if (labelled !== undefined) return labelled
      // The shipped native decision row is Reject followed by Allow once. Use
      // that public visual order rather than re-implementing the authorization.
      return ${fallback}
    }
    return card.querySelector('[data-fusion-action="${action}"]:not([disabled])')
  })()`)
}

/** Read one Fusion panel observation. */
async function readPanel(session) {
  return await session.evaluate(`(() => {
    const panel = document.querySelector('[data-fusion-panel]')
    if (!panel) return null
    const approval = document.querySelector('[data-fusion-approval]')
    const plan = document.querySelector('[data-fusion-global-plan]')
    const stats = document.querySelector('[data-fusion-stats]')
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
      recovery: document.querySelector('[data-fusion-recovery]')?.getAttribute('data-fusion-recovery') ?? null,
      approvalId: approval?.getAttribute('data-fusion-approval') ?? null,
      approvalToken: approval?.getAttribute('data-fusion-approval-token') ?? null,
      approvalDecidable: approval?.getAttribute('data-fusion-approval-decidable') ?? null,
      approvalOperation: approval?.querySelector('[data-fusion-approval-operation]')?.innerText ?? null,
      approvalReason: approval?.querySelector('[data-fusion-approval-reason]')?.innerText ?? null,
      plan: plan === null ? null : {
        accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
        total: Number(plan.getAttribute('data-fusion-plan-total')),
        revision: Number(plan.getAttribute('data-fusion-plan-revision')),
        tasks: [...plan.querySelectorAll('[data-fusion-plan-task]')].map(x => ({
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
        roles: [...stats.ownerDocument.querySelectorAll('[data-fusion-stats-role]')].map(role => role.textContent),
        text: stats.innerText,
      },
      statusDock: panel.querySelector('[data-fusion-status]') !== null,
      composer: document.querySelector('[contenteditable=true]') !== null || document.querySelector('textarea') !== null,
      // The current product renders no data-fusion-controls wrapper: the only
      // run control is the independent Global Stop inside the Status Dock.
      stop: button(panel, 'stop'),
      nativeModel: (() => { const trigger = ${NATIVE_MODEL_TRIGGER}; return trigger === null ? null : { disabled: trigger.disabled === true } })(),
      pauseResumeControls: panel.ownerDocument.querySelectorAll('[data-fusion-action="pause"], [data-fusion-action="resume"]').length,
      controls: controls === null ? null : {
        online: controls.getAttribute('data-fusion-online') === 'true',
        stop: button(controls, 'stop'),
        pause: button(controls, 'pause'),
        resume: button(controls, 'resume'),
        model: (() => { const trigger = ${NATIVE_MODEL_TRIGGER}; return trigger === null ? null : { disabled: trigger.disabled === true } })(),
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
      recoveryObserved: document.querySelector('[data-fusion-recovery-observed]')?.getAttribute('data-fusion-recovery-observed') ?? null,
      recoveryStale: document.querySelector('[data-fusion-recovery-stale]')?.getAttribute('data-fusion-recovery-stale') ?? null,
      message: panel.querySelector('[data-fusion-message]')?.innerText ?? null,
      recover: document.querySelector('[data-fusion-recovery]') === null ? null : {
        confirm: button(document, 'recover'),
        refresh: button(document, 'recover-refresh'),
        manualVersionInput: document.querySelector('[data-fusion-recovery-version]') !== null || document.querySelectorAll('[data-fusion-recovery] input').length > 0,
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
  const offlineSurface = 'approval-offline-' + String(scenario.scenario ?? 'fusion').replace(/[^a-z0-9-]+/giu, '-') + '-live'
  await captureOfflineVisual(session, offlineSurface)
  const offlineMenu = await probeNativeModelMenu(session, false)
  if (!(await waitFile(restored, 30_000))) return { available: true, before, offlinePanel, offlineBody, offlineMenu, error: 'the transport was not restored' }
  let onlinePanel = null
  for (let attempt = 0; attempt < 90; attempt += 1) {
    await sleep(500)
    onlinePanel = await readPanel(session)
    if (onlinePanel?.offline === false && onlinePanel?.controls?.online === true) break
  }
  // The reconnect must re-confirm the same authoritative projection and must not
  // queue or replay any command; only real requests/commands can change these.
  await sleep(800)
  const onlineMenu = await probeNativeModelMenu(session, false)
  const captureAfter = capturePath === undefined ? 0 : readLineCount(capturePath)
  return {
    available: true, before, diagnostics,
    offlinePanel, offlineBody: offlineBody.slice(0, 1200), onlinePanel, offlineMenu, onlineMenu,
    captureBefore, captureAfter,
    stateVersionBefore: before?.stateVersion ?? null,
    stateVersionOffline: offlinePanel?.stateVersion ?? null,
    stateVersionOnline: onlinePanel?.stateVersion ?? null,
  }
}


/**
 * Page expression of the native Model Selector trigger (rc.5 owns it; Fusion
 * only contributes Sidekick rows to its options slot). Matches the same visible
 * trigger the B1 real-Host driver uses.
 */
const NATIVE_MODEL_TRIGGER = `[...document.querySelectorAll('button')].find(b => b.getClientRects().length > 0 && b.getAttribute('aria-haspopup') === 'menu' && /选择模型|Select model|模型|Model/u.test((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || ''))) ?? null`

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
  return await session.evaluate("[...document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option]')].map(x => ({ text: x.innerText, disabled: x.disabled === true || x.getAttribute('aria-disabled') === 'true', popup: x.getAttribute('aria-haspopup') }))")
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

/** Open the native Model Selector and read its first layer. */
async function openModelMenu(session) {
  const opened = await clickElement(session, NATIVE_MODEL_TRIGGER)
  if (!opened) throw new Error('the native model menu trigger was not found')
  await waitFor(session, "document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option]').length >= 1", 'the native model menu first layer', 20_000)
  await sleep(500)
  return await readMenuItems(session)
}

/**
 * Read the Fusion Sidekick rows the native Model Selector currently renders.
 * A row is a write affordance only while it is not marked disabled.
 */
async function readSidekickRows(session) {
  return await session.evaluate(`(() => {
    const vis = el => el.getClientRects().length > 0
    const rows = [...document.querySelectorAll('[data-fusion-sidekick-model],[data-fusion-sidekick-effort],[data-fusion-sidekick-reset]')].filter(vis).map(el => ({
      kind: el.hasAttribute('data-fusion-sidekick-model') ? 'model' : el.hasAttribute('data-fusion-sidekick-effort') ? 'effort' : 'reset',
      text: (el.innerText || '').trim().slice(0, 160),
      disabled: el.getAttribute('data-fusion-sidekick-disabled') === 'true',
      value: el.querySelector('[data-fusion-sidekick-value]') === null ? null : (el.querySelector('[data-fusion-sidekick-value]').innerText || '').trim(),
    }))
    const native = [...document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option]')].filter(vis)
      .filter(el => el.closest('[data-fusion-sidekick-model],[data-fusion-sidekick-effort],[data-fusion-sidekick-reset]') === null)
      .map(el => (el.innerText || '').trim().slice(0, 120))
    return { rows, native }
  })()`)
}

/**
 * Probe the native Model Selector composition without choosing anything:
 * native root rows, the Fusion Sidekick rows and their enablement, and (when
 * the Sidekick model row is enabled) the second-level catalog list.
 * @param session - CDP page session.
 * @param openSecondLevel - whether to open the second-level model list.
 * @returns the observation, or { error } when the menu could not be opened.
 */
async function probeNativeModelMenu(session, openSecondLevel) {
  try {
    await closeMenusIfOpen(session)
    await openModelMenu(session)
    const root = await readSidekickRows(session)
    let models = null
    const modelRow = root.rows.find(row => row.kind === 'model')
    if (openSecondLevel && modelRow !== undefined && !modelRow.disabled) {
      const clicked = await clickElement(session, "[...document.querySelectorAll('[data-fusion-sidekick-model]')].find(el => el.getClientRects().length > 0)?.querySelector('button,[role=menuitem]') ?? null")
      if (clicked) {
        try {
          await waitFor(session, "document.querySelectorAll('.fusion-sidekick-menu [role=menuitem]').length > 0", 'the Sidekick model second-level menu', 20_000)
        } catch (error) {
          const diagnostics = await session.evaluate(`(() => {
            const host = [...document.querySelectorAll('[data-fusion-sidekick-menu-host]')].map(el => el.getAttribute('data-fusion-sidekick-menu-open')).join(',')
            return 'host=' + host + ';fusionMenuNodes=' + String(document.querySelectorAll('.fusion-sidekick-menu').length)
              + ';fusionMenuItems=' + String(document.querySelectorAll('.fusion-sidekick-menu [role=menuitem]').length)
              + ';menuItems=' + String(document.querySelectorAll('[role=menuitem]').length)
              + ';sidekickRows=' + String(document.querySelectorAll('[data-fusion-sidekick-model]').length)
              + ';bodyTail=' + document.body.innerText.slice(-180).replaceAll('\\n', ' | ')
          })()`)
          throw new Error(String(error && error.message) + ' — ' + JSON.stringify(diagnostics))
        }
        // The loading placeholder row satisfies the presence wait long before
        // the Host catalog arrives; only a real (or a failed) catalog row ends
        // this wait, never the placeholder itself.
        await waitFor(session, "[...document.querySelectorAll('.fusion-sidekick-menu [role=menuitem]')].some(el => !/正在读取|Reading/u.test(el.innerText || ''))", 'the Sidekick model catalog rows beyond the loading placeholder', 20_000)
        models = await session.evaluate("[...document.querySelectorAll('.fusion-sidekick-menu [role=menuitem]')].map(el => (el.innerText || '').trim())")
      }
    }
    await closeMenusIfOpen(session)
    return { root, models }
  } catch (error) {
    await closeMenusIfOpen(session).catch(() => undefined)
    return { error: String(error && error.message).slice(0, 1200) }
  }
}

/** Click one submenu parent and read the resulting menu rows. */
async function openMenuSubmenu(session, labelPrefix) {
  const opened = await clickElement(session, `[...document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option]')].find(x => (x.innerText || '').startsWith(${JSON.stringify(labelPrefix)}) && !x.innerText.startsWith('协作'))`)
  if (!opened) throw new Error('the submenu parent was not found: ' + labelPrefix)
  await sleep(700)
  return await readMenuItems(session)
}

/** Click the menuitem whose text includes (or exactly equals) the given label. */
async function selectMenuEntry(session, label, exact = false) {
  const predicate = exact
    ? `(x.innerText || '').trim() === ${JSON.stringify(label)}`
    : `(x.innerText || '').includes(${JSON.stringify(label)})`
  const clicked = await clickElement(session, `[...document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option]')].find(x => ${predicate})`)
  if (!clicked) throw new Error('the menu entry was not found: ' + label)
  await sleep(800)
  return clicked
}

/**
 * Close every open menu, sending Escape only while a menu is really open: the
 * native approval card also reacts to Escape, so a stray key must never reach it.
 */
async function closeMenusIfOpen(session) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const open = await session.evaluate("[...document.querySelectorAll('[role=menu],[role=menuitem],[role=menuitemradio],[role=option]')].some(el => el.getClientRects().length > 0)")
    if (!open) return
    await closeMenu(session)
  }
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
  if (await session.evaluate("document.querySelector('[data-plugin-detail=\"dsh-fusion-preset\"]') !== null")) {
    await waitFor(session, "document.querySelector('[data-fusion-settings]') !== null", 'the Fusion settings section', 60_000)
    await sleep(400)
    return
  }
  await waitFor(session, "document.querySelector('[data-plugin-package=\"dsh-fusion-preset\"]') !== null", 'the Fusion bundle card', 60_000)
  const opened = await clickElement(session, "document.querySelector('[data-plugin-package=\"dsh-fusion-preset\"] button')")
  if (!opened) throw new Error('the Fusion bundle card did not open')
  await waitFor(session, "document.querySelector('[data-plugin-detail=\"dsh-fusion-preset\"]') !== null", 'the Fusion bundle page', 60_000)
  await waitFor(session, "document.querySelector('[data-fusion-settings]') !== null", 'the Fusion settings section', 60_000)
  await sleep(800)
}

/** Read the Fusion settings page state and the native save control. */
async function readSettings(session) {
  return await session.evaluate(`(() => {
    const section = document.querySelector('[data-plugin-detail="dsh-fusion-preset"] section[data-plugin-config]')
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
  const clicked = await clickElement(session, "[...document.querySelectorAll('[data-plugin-detail=\"dsh-fusion-preset\"] section[data-plugin-config] button')].filter(button => button.type === 'button').at(-1)")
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
  await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"],button[aria-label*=\"Send\"],button[aria-label*=\"send\"]')")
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
  await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'the new-session composer', 30_000)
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
  const sent = await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"],button[aria-label*=\"Send\"],button[aria-label*=\"send\"]')")
  if (!sent) throw new Error('the send button was not found')
  await sleep(600)
}

/** Submit one slash command through the real composer keyboard path. */
async function submitSlashCommand(session, text) {
  await clearComposer(session)
  await session.typeText(text)
  await sleep(700)
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
  await sleep(800)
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
  if (!(body.includes('工作区文件') || body.includes('Workspace files') || body.includes('Workspace Files') || body.includes('Files'))) {
    await clickElement(session, "[...document.querySelectorAll('button')].find(x => ((x.getAttribute('aria-label')||'') + (x.innerText||'')).includes('打开右侧边栏') || ((x.getAttribute('aria-label')||'') + (x.innerText||'')).includes('Open right sidebar') || ((x.getAttribute('aria-label')||'') + (x.innerText||'')).includes('Open sidebar'))")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  if (!(body.includes('工作区文件') || body.includes('Workspace files') || body.includes('Workspace Files') || body.includes('Files'))) {
    await clickElement(session, "[...document.querySelectorAll('button')].find(x => /新标签页|New tab/u.test((x.getAttribute('aria-label')||x.innerText||'')))")
    await sleep(900)
    body = await session.evaluate('document.body.innerText')
  }
  const guideVisible = (body.includes('工作区文件') || body.includes('Workspace files') || body.includes('Workspace Files') || body.includes('Files'))
  const filesLabel = body.includes('工作区文件') ? '工作区文件'
    : body.includes('Workspace files') ? 'Workspace files'
      : body.includes('Workspace Files') ? 'Workspace Files' : 'Files'
  const clicked = guideVisible ? await clickTextContains(session, filesLabel) : false
  await sleep(1800)
  const after = await session.evaluate('document.body.innerText')
  return { guideVisible, clicked, readmeVisible: after.includes('README.md'), bodyTail: after.slice(-400) }
}

/** Onboard and select one agent preset through the Fusion Hero chip. */
async function enterPreset(session, pattern) {
  const notice = "[...document.querySelectorAll('button')].find(x => ['继续','Continue'].includes((x.innerText || '').trim()))"
  let picked = false
  for (let attempt = 0; attempt < 6 && !picked; attempt += 1) {
    if (await clickElement(session, notice)) await sleep(400)
    const opened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].includes((x.getAttribute('aria-label')||x.innerText||'').trim()))")
    await sleep(500)
    if (opened) {
      await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>['默认工作区','Default workspace','Default Workspace'].includes((x.innerText||'').trim()))")
      await sleep(700)
    }
    const body = await session.evaluate('document.body.innerText')
    picked = !['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].some(text => body.includes(text))
      && !await session.evaluate(notice + ' !== undefined')
  }
  await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'an active composer', 20_000)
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
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
  await sleep(1200)
  await session.screenshot(`${outDir}/01-client-loaded.png`)

  // Phase 2 of the settings scenario only reads the persisted settings and
  // creates one new Session; it must not replay the phase-1 baseline task.
  const skipBaselineTask = (scenario.scenario === 'settings' || scenario.scenario === 'stats' || scenario.scenario === 'tc-mixed-plan') && drivePhase === '2'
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
    if (scenario.scenario === 'tc-mixed-plan' && drivePhase === '2') {
      await openSessionRow(session, scenario.leadSessionId ?? null)
      await waitFor(session, "document.querySelector('[data-fusion-plan-accepted=\"2\"][data-fusion-plan-total=\"2\"][data-fusion-plan-revision=\"2\"]') !== null", 'the rebuilt revised plan after the Host restart', 90_000)
      await sleep(2000)
      observations.panelFinal = await readPanel(session)
      observations.planAfterRestart = await session.evaluate(`(() => {
        const plan = document.querySelector('[data-fusion-global-plan]')
        return plan === null ? null : {
          accepted: Number(plan.getAttribute('data-fusion-plan-accepted')),
          total: Number(plan.getAttribute('data-fusion-plan-total')),
          revision: Number(plan.getAttribute('data-fusion-plan-revision')),
          text: plan.innerText,
        }
      })()`)
      observations.captureAfterAction = readLineCount(String(process.env.FUSION_CAPTURE_PATH))
      observations.handoffCards = await session.evaluate("[...document.querySelectorAll('[data-fusion-handoff-card]')].map(x => ({ id: x.getAttribute('data-fusion-handoff-id'), kind: x.getAttribute('data-fusion-handoff-kind'), phase: x.getAttribute('data-fusion-handoff-phase') }))")
      await session.screenshot(`${outDir}/11-plan-after-host-restart.png`)
    } else {
      await exerciseTargeted(session, observations)
    }
  } else if (scenario.scenario === 'nonfusion-approval') {
    // An ordinary Session must keep the shipped native approval card and must
    // never create a Fusion panel, Sidekick pane or Fusion approval row.
    await waitFor(session, "document.querySelector('[data-approval-key]') !== null", 'the native non-Fusion approval card', 120_000)
    observations.nativeApprovalBody = await session.evaluate('document.body.innerText')
    await session.screenshot(`${outDir}/04-nonfusion-native-approval.png`)
    await captureVisualMatrix(session, 'approval-native-reference', "document.querySelector('[data-approval-key]') !== null", { nativeReference: 'NUI-04', sourceLocation: 'rc.5 native approval card (conversation approval surface)', priority: 'P1' })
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
    // Layer two of both role rows comes from the native catalog. Mapping A:
    // the Lead rows are the native 模型/推理等级 rows and the Fusion Sidekick
    // rows are the 协作* rows; the native second level lists the catalog.
    await openModelMenu(session)
    observations.menuLayerModels = await openMenuSubmenu(session, '模型')
    await closeMenusIfOpen(session)
    await openModelMenu(session)
    observations.menuLayerEfforts = await openMenuSubmenu(session, '推理等级')
    await closeMenusIfOpen(session)

    // A different Lead model: the next Lead request must use it.
    await openModelMenu(session)
    await openMenuSubmenu(session, '模型')
    await selectMenuEntry(session, tasks.modelLabel)
    await sleep(1200)
    observations.menuAfterModel = await waitForMenuRole(session, '模型', tasks.modelLabel)
    await submitPrompt(session, tasks.secondTaskText)
    await waitForBody(session, body => body.includes(tasks.secondFinalText), 'the second menu task completion', 120_000)
    await sleep(1000)

    // An independent Lead effort: the next Lead request must carry it.
    await openModelMenu(session)
    observations.menuLeadEfforts = await openMenuSubmenu(session, '推理等级')
    await selectMenuEntry(session, tasks.effortLabel, true)
    await sleep(1200)
    observations.menuAfterEffort = await waitForMenuRole(session, '推理等级', tasks.effortLabel)
    await submitPrompt(session, tasks.thirdTaskText)
    await waitForBody(session, body => body.includes(tasks.thirdFinalText), 'the third menu task completion', 120_000)
    await sleep(1000)

    // Mapping A retired the one-click Session reset row for the Lead: the
    // user-level equivalent is re-selecting the deployment default model and
    // effort through the same native rows, which must return the next request
    // to the frozen deployment default. The one-click reset affordance now
    // exists only for the Sidekick rows (重置协作模型, proven by B1 evidence).
    await openModelMenu(session)
    await openMenuSubmenu(session, '模型')
    await selectMenuEntry(session, 'Mock Lead')
    await sleep(1200)
    await openModelMenu(session)
    await openMenuSubmenu(session, '推理等级')
    await selectMenuEntry(session, 'Medium', true)
    await sleep(1200)
    observations.menuAfterReset = await waitForMenuRole(session, '模型', 'Mock Lead')
    observations.menuSidekickRows = (await probeNativeModelMenu(session))?.root ?? null
    await submitPrompt(session, tasks.fourthTaskText)
    await waitForBody(session, body => body.includes(tasks.fourthFinalText), 'the fourth menu task completion', 120_000)
    await sleep(1500)
    observations.panelFinal = await readPanel(session)
    observations.rowsFinal = await readRows(session)
    observations.handoffCards = []
    observations.capture = readCapture(process.env.FUSION_CAPTURE_PATH)
    await session.screenshot(`${outDir}/06-menu-final.png`)
  } else if (scenario.scenario === 'stats') {
    if (drivePhase === '2') {
      // Phase 2 runs after a real Host restart: open the existing Lead Session
      // and compare the rebuilt fold without submitting any new task.
      await openSessionRow(session, scenario.leadSessionId ?? null)
      await waitFor(session, "document.querySelector('[data-fusion-stats]') !== null", 'the rebuilt statistics pill after the Host restart', 90_000)
      await sleep(2500)
      observations.panelAfterRestart = await readPanel(session)
      observations.statsAfterRestart = observations.panelAfterRestart?.stats ?? null
      observations.captureAfterRestart = readLineCount(process.env.FUSION_CAPTURE_PATH)
      await session.screenshot(`${outDir}/10-stats-after-restart.png`)
    } else {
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
    await captureVisualMatrix(session, 'stats-composer-dock-row', "document.querySelector('[data-fusion-stats-pill]') !== null", { nativeReference: 'NUI-07', sourceLocation: 'packages/client/src/stats-pill.tsx beside rc.5 native activity/usage pills', priority: 'P2/P3' })

    // Change only the current Sidekick configuration before reading the
    // historical statistics. The command is a real trusted Fusion control and
    // must not rewrite the historical request model used by completed turns.
    const capturePathStats = process.env.FUSION_CAPTURE_PATH
    observations.captureBeforeStatsDialog = capturePathStats === undefined ? 0 : readLineCount(capturePathStats)
    await submitSlashCommand(session, '/fusion route sidekick mock mock-sidekick medium')
    observations.sidekickRouteChange = await waitForBody(session, body => body.includes('Session sidekick configuration saved: mock/mock-sidekick'), 'the current Sidekick route change', 30_000)
    // The pill dialog is a pure read surface: a trusted click opens the scope
    // caption and the per-role rows, the native usage/activity pills keep their
    // Lead-only meaning beside it, and neither open nor close issues a request.
    await captureStatsKeyboardInteractions(session)
    const pillClicked = await clickElement(session, "document.querySelector('[data-fusion-stats-pill]')")
    if (!pillClicked) throw new Error('the Fusion statistics pill was not clickable')
    await waitFor(session, "document.querySelector('[data-fusion-stats-dialog]') !== null", 'the statistics dialog', 10_000)
    observations.statsDialog = await session.evaluate(`(() => {
      const dialog = document.querySelector('[data-fusion-stats-dialog]')
      return {
        scope: dialog.querySelector('[data-fusion-stats-scope]')?.innerText ?? null,
        text: (dialog.innerText || '').slice(0, 600),
        roles: [...dialog.querySelectorAll('[data-fusion-stats-role]')].map(el => ({ role: el.getAttribute('data-fusion-stats-role'), text: el.innerText })),
      }
    })()`)
    observations.nativePills = await session.evaluate(`[...document.querySelectorAll('[data-composer-stat]')].map(el => ({ kind: el.getAttribute('data-composer-stat'), text: (el.innerText || '').slice(0, 160) }))`)
    await session.screenshot(`${outDir}/07-stats-dialog.png`)
    await captureVisualMatrix(session, 'stats-dialog-open', "document.querySelector('[data-fusion-stats-pill]') !== null", { nativeReference: 'NUI-07', sourceLocation: 'packages/client/src/stats-pill.tsx dialog', priority: 'P2/P3', prepare: async visualSession => {
      if (!(await visualSession.evaluate("document.querySelector('[data-fusion-stats-dialog]') !== null"))) await clickElementUntil(visualSession, "document.querySelector('[data-fusion-stats-pill]')", "document.querySelector('[data-fusion-stats-dialog]') !== null", 'the visual statistics dialog')
      await visualSession.waitFor("document.querySelector('[data-fusion-stats-dialog]') !== null", 'visual statistics dialog', 10_000)
    } })
    if (!(await session.evaluate("document.querySelector('[data-fusion-stats-dialog]') !== null"))) {
      await clickElementUntil(session, "document.querySelector('[data-fusion-stats-pill]')", "document.querySelector('[data-fusion-stats-dialog]') !== null", 'the statistics dialog restored for dismissal evidence')
    }
    // Escape closes the dialog; reopening it and clicking outside closes it
    // through the real document-level dismissal path.
    const escapeKey = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...escapeKey })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...escapeKey })
    await waitFor(session, "document.querySelector('[data-fusion-stats-dialog]') === null", 'the statistics dialog to close with Escape', 10_000)
    observations.statsDialogClosedEscape = true
    await clickElementUntil(session, "document.querySelector('[data-fusion-stats-pill]')", "document.querySelector('[data-fusion-stats-dialog]') !== null", 'the statistics dialog reopening')
    await waitFor(session, "document.querySelector('[data-fusion-stats-dialog]') !== null", 'the statistics dialog to reopen', 10_000)
    await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 })
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 500, button: 'left', clickCount: 1 })
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 500, button: 'left', clickCount: 1 })
    await waitFor(session, "document.querySelector('[data-fusion-stats-dialog]') === null", 'the statistics dialog to close after an outside click', 10_000)
    observations.statsDialogClosedOutside = true
    observations.statsDialogClosed = true
    await sleep(600)
    observations.captureAfterStatsDialog = capturePathStats === undefined ? 0 : readLineCount(capturePathStats)
    await session.screenshot(`${outDir}/08-stats-dialog-closed.png`)
    }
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
      await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the reloaded client shell', 30_000)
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
    // DSH renders the activation relay inside a collapsed native turn trigger.
    // Expand it before checking the actual delegated text.
    const relay = "document.querySelector('[data-fusion-sidekick-pane] [data-turn-trigger] button[aria-expanded]')"
    await waitFor(session, relay + ' !== null', 'the delegated turn trigger', Number(process.env.M7_PANE_TIMEOUT_MS ?? 60_000))
    if (await session.evaluate(relay + ".getAttribute('aria-expanded') === 'false'")) await clickElement(session, relay)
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
    await captureVisualMatrix(session, 'approval-fusion-nativecard-normal', "document.querySelector('[data-fusion-approval]') !== null", { nativeReference: 'NUI-04', sourceLocation: 'packages/client/src/approval.tsx + rc.5 conversation.approval.card factory', priority: 'P1/P2' })

    // The stale-state and connection-gating affordance is observed while a real
    // approval is pending: a decision must be disabled while disconnected.
    observations.connectionGating = await probeConnectionGating(session)
    await session.screenshot(`${outDir}/05b-after-reconnect-pending.png`)
    await waitFor(session, "document.querySelector('[data-fusion-approval][data-fusion-approval-decidable=true]') !== null", 'the approval decidable again after the reconnect', 60_000)

    // Native Model Selector composition (ADR-0037 / Mapping A): the native
    // menu owns the Lead Model/Effort; Fusion contributes the Sidekick rows.
    // No selection is made here, so the scenario state is unchanged.
    observations.modelMenu = await probeNativeModelMenu(session, true)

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
    observations.approvalDecisionButtons = await session.evaluate(`(() => { const card = document.querySelector('[data-fusion-approval]'); return card === null ? null : { native: card.getAttribute('data-fusion-approval-native-presentation'), count: card.querySelectorAll('button').length, buttons: [...card.querySelectorAll('button')].map(button => ({ text: button.innerText, disabled: button.disabled, visible: button.getBoundingClientRect().width > 0 })) } })()`)
    // The operation facts must be visible card text without any hover: the
    // visible innerText is compared with the hidden fact/reason mirror spans.
    observations.approvalCardSurface = await session.evaluate(`(() => { const card = document.querySelector('[data-fusion-approval]'); return card === null ? null : { visible: card.innerText || '', facts: card.querySelector('[data-fusion-approval-operation]')?.textContent ?? null, reason: card.querySelector('[data-fusion-approval-reason]')?.textContent ?? null } })()`)
    // A real pointer hover over the warning tag opens the nonmodal detail card;
    // the model reason lives there, separately from the visible facts.
    observations.approvalWarningDetail = await probeApprovalWarningDetail(session)
    if (scenario.scenario === 'deny') {
      if (!(await clickFusionApprovalAction(session, 'deny'))) throw new Error('the Fusion Deny control was unavailable')
    } else if (scenario.scenario === 'stop') {
      await clickAction(session, 'stop')
    } else {
      const approvalKeyboardProvenance = scenario.scenario === 'allow' ? await captureApprovalInteractions(session) : 'not-applicable'
      observations.approvalKeyboardProvenance = approvalKeyboardProvenance
      if (approvalKeyboardProvenance !== 'enter-key' && !(await clickFusionApprovalAction(session, 'approve'))) throw new Error('the Fusion Allow Once control was unavailable')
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
      const plan = document.querySelector('[data-fusion-global-plan]')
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
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the reloaded client shell', 30_000)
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
    await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'the second new-session composer', 20_000)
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
