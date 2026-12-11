/**
 * IRF-06 archive-pass browser driver: a real user archives a Fusion Lead.
 *
 * The driver opens the real Web client, opens the existing Fusion Lead Session
 * whose Sidekick is waiting for an approval, attempts a plain native archive
 * (which must be refused with the Fusion activity family named in the native
 * stop-and-archive confirmation), performs the stop-and-archive, observes the
 * client's archived state, restores the conversation through the native toast
 * / sidebar path, and proves the domain stays paused and the old approval is
 * no longer decidable.
 *
 * Chrome renders the real product; no page state is injected except the
 * MutationObserver that records the exact render window of
 * `[data-fusion-archived-notice]` (the native sidebar closes an archived main
 * view, so the notice is not steadily visible).
 *
 * Usage: node scripts/e2e/drive-m7-archive.mjs <url> <outDir> <scenario.json>
 *
 * @module scripts/e2e/drive-m7-archive
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withManagedBrowser } from './browser.mjs'

const url = process.argv[2]
const outDir = process.argv[3]
const scenarioPath = process.argv[4]
if (url === undefined || outDir === undefined || scenarioPath === undefined) throw new Error('usage: drive-m7-archive.mjs <url> <outDir> <scenario.json>')
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
const title = typeof scenario.title === 'string' ? scenario.title : 'Scripted title'
mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
const log = (message) => console.log('[drive-m7-archive] ' + message)

/** Read the number of JSONL records in a capture file. */
function readLineCount(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

/** Dispatch real pointer input at one page coordinate. */
async function realClick(session, x, y) {
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

/**
 * Click an element found by a page expression.
 *
 * Real pointer input is used when the element has a layout rect; a detached or
 * zero-size product element falls back to its DOM click handler so the evidence
 * records which input mode produced the transition.
 * @param session - CDP session.
 * @param expression - page expression resolving to one element.
 * @param label - evidence label.
 * @returns the click mode and the element rectangle.
 */
async function clickElement(session, expression, label) {
  const found = await session.evaluate(`(() => { const el = ${expression}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const box = el.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, height: box.height, text: (el.innerText || '').trim().slice(0, 80) } })()`)
  if (found === null) return { clicked: false, mode: 'missing', label }
  if (found.width > 0 && found.height > 0) {
    await realClick(session, found.x, found.y)
    return { clicked: true, mode: 'pointer', label, rect: found, text: found.text }
  }
  await session.evaluate(`(() => { const el = ${expression}; if (el) el.click() })()`)
  return { clicked: true, mode: 'dom-click', label, rect: found, text: found.text }
}

/** Click the last element whose exact visible text matches one label. */
async function clickText(session, text, label) {
  const expression = "[...document.querySelectorAll('button,[role=menuitem],a,span,div')].filter(element => (element.innerText || '').trim() === " + JSON.stringify(text) + ').at(-1)'
  return await clickElement(session, expression, label)
}

/** Wait until a page predicate is truthy. */
async function waitFor(session, expression, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await session.evaluate(expression)) return true
    } catch {
      // The page may be re-rendering; retry until the deadline.
    }
    await sleep(120)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Read the visible body text. */
async function bodyText(session) {
  return await session.evaluate('document.body.innerText')
}

/** Wait until the body text satisfies a predicate. */
async function waitForBody(session, predicate, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const body = await bodyText(session)
    if (predicate(body)) return body
    await sleep(250)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Focus the shipped composer. */
async function focusComposer(session) {
  const field = await session.evaluate("(() => { const composer = document.querySelector('[contenteditable=true]') ?? document.querySelector('textarea'); if (!composer) return null; const box = composer.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 } })()")
  if (field === null) throw new Error('no composer found')
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: field.x, y: field.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: field.x, y: field.y, button: 'left', clickCount: 1 })
}

/** Press Enter in the composer. */
async function pressEnter(session) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
}

/** Read the composer draft. */
async function composerDraft(session) {
  return await session.evaluate("(() => { const el = document.querySelector('[contenteditable=true]') ?? document.querySelector('textarea'); return el ? (el.innerText ?? el.value ?? '') : '' })()")
}

/** Clear the composer draft. */
async function clearComposer(session) {
  await focusComposer(session)
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await sleep(150)
}

/** Submit one typed `/fusion` control line through the real composer. */
async function submitCommand(session, line) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await clearComposer(session)
    await session.typeText(line)
    await sleep(650)
    await pressEnter(session)
    await sleep(900)
    if (String(await composerDraft(session)).trim() === '') return
  }
  throw new Error('the composer kept the control draft: ' + String(await composerDraft(session)).slice(0, 160))
}

/** Open the existing Lead Session row in the native sidebar. */
async function openLeadRow(session) {
  const rowExpression = "[...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(" + JSON.stringify(title) + '))'
  const row = await session.evaluate(`(() => { const row = ${rowExpression}; if (!row) return null; const span = [...row.querySelectorAll('span')].find(element => (element.innerText || '').trim() === ${JSON.stringify(title)}); const target = span ?? row; target.scrollIntoView({ block: 'center' }); const box = target.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width } })()`)
  if (row === null) return { opened: false, mode: 'missing' }
  if (row.width > 0) {
    await realClick(session, row.x, row.y)
    await sleep(1200)
    if (await session.evaluate("document.querySelectorAll('[data-fusion-panel]').length > 0")) return { opened: true, mode: 'pointer' }
  }
  await session.evaluate(`(() => { const row = ${rowExpression}; if (row) row.click() })()`)
  await sleep(1200)
  return { opened: true, mode: 'dom-click' }
}

/** Install the page-side observer that records the archived render window. */
async function installObserver(session) {
  await session.evaluate(`(() => {
    const probe = { notices: [], dialogs: [], toasts: [] }
    window.__fusionArchiveProbe = probe
    const snapshotNotice = () => {
      const notice = document.querySelector('[data-fusion-archived-notice]')
      if (notice === null || probe.notices.length >= 4) return
      const panel = document.querySelector('[data-fusion-panel]')
      const controls = document.querySelector('[data-fusion-controls]')
      probe.notices.push({
        at: new Date().toISOString(),
        noticeText: notice.innerText,
        panelAttrs: panel === null ? null : {
          phase: panel.getAttribute('data-fusion-phase'),
          approvals: panel.getAttribute('data-fusion-approvals'),
          offline: panel.getAttribute('data-fusion-offline'),
          stateVersion: panel.getAttribute('data-fusion-state-version'),
        },
        approvalCards: document.querySelectorAll('[data-fusion-approval]').length,
        panel: panel === null ? null : panel.outerHTML.slice(0, 12000),
        controls: controls === null ? null : controls.outerHTML.slice(0, 6000),
        online: controls === null ? null : controls.getAttribute('data-fusion-online'),
        actions: [...document.querySelectorAll('[data-fusion-action]')].map(button => ({ action: button.getAttribute('data-fusion-action'), disabled: button.disabled, text: (button.innerText || '').trim() })),
        controlsActions: [...document.querySelectorAll('[data-fusion-controls] [data-fusion-action]')].map(button => ({ action: button.getAttribute('data-fusion-action'), disabled: button.disabled, text: (button.innerText || '').trim() })),
        buttons: [...document.querySelectorAll('[data-fusion-panel] button')].map(button => ({ text: (button.innerText || '').trim(), disabled: button.disabled, label: button.getAttribute('aria-label') })),
        body: document.body.innerText.slice(0, 2500),
      })
    }
    const snapshotDialog = () => {
      const dialog = document.querySelector('[role=dialog]')
      if (dialog === null || probe.dialogs.length >= 4) return
      probe.dialogs.push({ at: new Date().toISOString(), text: dialog.innerText.slice(0, 2500), html: dialog.outerHTML.slice(0, 16000) })
    }
    const snapshotToast = () => {
      for (const live of document.querySelectorAll('[aria-live=polite],[role=status]')) {
        const text = (live.innerText || '').trim()
        if (text !== '' && (text.includes('已归档') || text.includes('归档') || text.includes('停止')) && !probe.toasts.includes(text)) probe.toasts.push(text)
      }
    }
    const tick = () => { snapshotNotice(); snapshotDialog(); snapshotToast() }
    new MutationObserver(tick).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
    tick()
    return true
  })()`)
}

/** Read the current observation state of one Fusion panel. */
async function readPanel(session) {
  return await session.evaluate(`(() => {
    const panel = document.querySelector('[data-fusion-panel]')
    const controls = document.querySelector('[data-fusion-controls]')
    const notice = document.querySelector('[data-fusion-archived-notice]')
    const status = document.querySelector('[data-fusion-status]')
    return {
      panels: document.querySelectorAll('[data-fusion-panel]').length,
      notices: document.querySelectorAll('[data-fusion-archived-notice]').length,
      approvals: document.querySelectorAll('[data-fusion-approval]').length,
      panel: panel === null ? null : {
        phase: panel.getAttribute('data-fusion-phase'),
        lead: panel.getAttribute('data-fusion-lead'),
        sidekick: panel.getAttribute('data-fusion-sidekick'),
        approvals: panel.getAttribute('data-fusion-approvals'),
        offline: panel.getAttribute('data-fusion-offline'),
        stateVersion: panel.getAttribute('data-fusion-state-version'),
      },
      noticeText: notice === null ? null : notice.innerText,
      statusText: status === null ? null : status.innerText,
      controlsOnline: controls === null ? null : controls.getAttribute('data-fusion-online'),
      actions: [...document.querySelectorAll('[data-fusion-action]')].map(button => ({ action: button.getAttribute('data-fusion-action'), disabled: button.disabled, text: (button.innerText || '').trim() })),
    }
  })()`)
}

/** Read whether the archived notice is currently rendered. */
async function noticePresent(session) {
  return await session.evaluate("document.querySelectorAll('[data-fusion-archived-notice]').length > 0")
}

/**
 * Wait for the archived render window and snapshot it.
 *
 * The durable archived projection can reach the panel between renders of the
 * restored conversation, so the page-side observer is the authority on whether
 * the notice was ever committed to the DOM; the live query captures the frame
 * when it is still on screen.
 * @param session - CDP session.
 * @param outDir - evidence directory.
 * @returns the captured render and when it was first seen, or nulls.
 */
async function waitForArchivedNotice(session, outDir, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await session.evaluate(`(() => {
      const probe = window.__fusionArchiveProbe ?? { notices: [] }
      const notice = document.querySelector('[data-fusion-archived-notice]')
      return {
        observed: (probe.notices ?? []).length,
        live: notice !== null,
        liveText: notice === null ? null : notice.innerText,
        liveControlsOnline: document.querySelector('[data-fusion-controls]') === null ? null : document.querySelector('[data-fusion-controls]').getAttribute('data-fusion-online'),
      }
    })()`)
    if (state.observed > 0 || state.live) {
      const windowSnapshot = await session.evaluate(`(() => {
        const probe = window.__fusionArchiveProbe ?? { notices: [] }
        const recorded = (probe.notices ?? [])[0] ?? null
        const notice = document.querySelector('[data-fusion-archived-notice]')
        const panel = document.querySelector('[data-fusion-panel]')
        const controls = document.querySelector('[data-fusion-controls]')
        return {
          source: recorded !== null ? 'observer' : 'live',
          recorded,
          live: notice === null ? null : {
            noticeText: notice.innerText,
            panelAttrs: panel === null ? null : { phase: panel.getAttribute('data-fusion-phase'), approvals: panel.getAttribute('data-fusion-approvals'), offline: panel.getAttribute('data-fusion-offline'), stateVersion: panel.getAttribute('data-fusion-state-version') },
            controlsHtml: controls === null ? null : controls.outerHTML.slice(0, 6000),
            controlsOnline: controls === null ? null : controls.getAttribute('data-fusion-online'),
            controlsActions: [...document.querySelectorAll('[data-fusion-controls] [data-fusion-action]')].map(button => ({ action: button.getAttribute('data-fusion-action'), disabled: button.disabled, text: (button.innerText || '').trim() })),
            approvalCards: document.querySelectorAll('[data-fusion-approval]').length,
            body: document.body.innerText.slice(0, 2500),
          },
        }
      })()`)
      await session.screenshot(join(outDir, '05b-archived-notice.png'))
      return windowSnapshot
    }
    await sleep(60)
  }
  return null
}

/** Open the native session row context menu and click the archive item. */
async function requestArchive(session) {
  const trigger = await session.evaluate(`(() => { const row = [...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(${JSON.stringify(title)})); if (!row) return { found: false }; const button = row.querySelector('button[data-context-menu-trigger]'); if (!button) return { found: true, menu: false }; button.scrollIntoView({ block: 'center' }); const box = button.getBoundingClientRect(); return { found: true, menu: true, x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, height: box.height } })()`)
  if (trigger.found !== true || trigger.menu !== true) return { opened: false, error: 'no row context menu trigger' }
  let mode = 'pointer'
  if (trigger.width > 0 && trigger.height > 0) {
    await realClick(session, trigger.x, trigger.y)
  } else {
    mode = 'dom-click'
    await session.evaluate(`(() => { const row = [...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(${JSON.stringify(title)})); const button = row && row.querySelector('button[data-context-menu-trigger]'); if (button) button.click() })()`)
  }
  await waitFor(session, "document.querySelector('[role=menu]') !== null", 'the session context menu', 15_000)
  const archive = await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(item => (item.innerText || '').includes('归档会话') || (item.innerText || '').includes('Archive session'))", 'archive-session menu item')
  return { opened: true, triggerMode: mode, archive }
}

/** Restore the archived Session through the native toast or the sidebar filter. */
async function unarchiveThroughUi(session) {
  // The stop-and-archive toast keeps an undo action for a short window.
  let undo = await clickText(session, '撤销', 'anchor-toast undo')
  if (!undo.clicked) undo = await clickText(session, 'Undo', 'anchor-toast undo')
  if (undo.clicked) {
    const restoreDeadline = Date.now() + 5000
    while (Date.now() < restoreDeadline) {
      const visible = await session.evaluate("[...document.querySelectorAll('[role=treeitem]')].some(row => (row.innerText || '').includes(" + JSON.stringify(title) + '))')
      if (visible) return { method: 'toast-undo', clicked: undo }
      await sleep(60)
    }
  }
  // Fallback: switch the native sidebar filter to show archived conversations.
  const options = await clickElement(session, "[...document.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || '').includes('视图选项') || (button.getAttribute('aria-label') || '').includes('View options'))", 'view options')
  if (options.clicked) {
    await sleep(700)
    const filter = await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(item => (item.innerText || '').includes('全部对话') || (item.innerText || '').includes('显示已归档') || (item.innerText || '').includes('All conversations') || (item.innerText || '').includes('Show archived'))", 'show-archived filter')
    if (filter.clicked) await sleep(1400)
  }
  const rowExpression = "[...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(" + JSON.stringify(title) + '))'
  const row = await session.evaluate("(() => { const row = " + rowExpression + "; if (!row) return null; const button = row.querySelector(\"button[data-context-menu-trigger]\"); if (!button) return null; button.click(); return true })()")
  if (row !== true) return { method: 'none', clicked: { undo, options } }
  await sleep(900)
  const unarchive = await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(item => (item.innerText || '').includes('取消归档') || (item.innerText || '').includes('Unarchive session') || (item.innerText || '').includes('Unarchive'))", 'unarchive menu item')
  await sleep(1600)
  return { method: 'sidebar-menu', clicked: undo, options, unarchive }
}

/** Reopen the restored Lead as soon as its row is back in the native sidebar. */
async function reopenAfterRestore(session) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const visible = await session.evaluate("[...document.querySelectorAll('[role=treeitem]')].some(row => (row.innerText || '').includes(" + JSON.stringify(title) + '))')
    if (visible) break
    await sleep(80)
  }
  const opened = await openLeadRow(session)
  let panel = false
  try {
    await waitFor(session, "document.querySelectorAll('[data-fusion-panel]').length > 0", 'the Fusion panel after restore', 20_000)
    panel = true
  } catch {
    // The caller records the missing panel from its own read.
  }
  return { ...opened, panel }
}

const capturePath = process.env.FUSION_CAPTURE_PATH
const observation = { title, steps: [], error: undefined }
await withManagedBrowser({ label: 'drive-m7-archive' }, async (browser) => {
try {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const consoleLines = []
  session.on('Runtime.consoleAPICalled', (payload) => { consoleLines.push((payload.args ?? []).map(argument => argument.value ?? argument.description ?? '').join(' ')) })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
  await sleep(1500)
  await session.screenshot(join(outDir, '01-client-loaded.png'))
  observation.captureAtStart = capturePath === undefined ? 0 : readLineCount(capturePath)

  const openFirst = await openLeadRow(session)
  observation.steps.push({ step: 'open-lead-row', ...openFirst })
  await waitFor(session, "document.querySelectorAll('[data-fusion-panel]').length > 0", 'the Fusion Lead panel', 20_000)
  await waitFor(session, "document.querySelectorAll('[data-fusion-approval]').length > 0", 'the pending approval card', 20_000)
  await sleep(600)
  observation.pending = await readPanel(session)
  observation.pendingBody = (await bodyText(session)).slice(0, 3000)
  await session.screenshot(join(outDir, '02-lead-pending.png'))

  await installObserver(session)
  const archiveRequest = await requestArchive(session)
  observation.steps.push({ step: 'plain-archive-request', ...archiveRequest })
  let dialogVisible = false
  try {
    await waitFor(session, "document.querySelector('[role=dialog]') !== null || document.body.innerText.includes('停止并归档此会话') || document.body.innerText.includes('Stop and archive this session')", 'the native stop-and-archive confirmation', 15_000)
    dialogVisible = true
  } catch (error) {
    observation.dialogError = String(error.message ?? error)
  }
  await sleep(500)
  observation.refusal = await session.evaluate(`(() => {
    const dialog = document.querySelector('[role=dialog]')
    const row = [...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(${JSON.stringify(title)}))
    return {
      dialogVisible: dialog !== null,
      dialogText: dialog === null ? null : dialog.innerText.slice(0, 4000),
      dialogHtml: dialog === null ? null : dialog.outerHTML.slice(0, 20000),
      sessionRowVisible: row !== undefined,
      rowArchived: row === undefined ? null : row.getAttribute('aria-description'),
      panelPresent: document.querySelectorAll('[data-fusion-panel]').length > 0,
      approvals: document.querySelectorAll('[data-fusion-approval]').length,
      stopToast: document.body.innerText.includes('已停止并归档') || /stopped and archived/i.test(document.body.innerText),
      body: document.body.innerText.slice(0, 3000),
    }
  })()`)
  observation.dialogVisible = dialogVisible
  await session.screenshot(join(outDir, '03-archive-refused.png'))
  observation.captureAfterRefusal = capturePath === undefined ? 0 : readLineCount(capturePath)

  // Confirm the stop-and-archive through the native dialog action.
  const confirm = await clickElement(session, "[...document.querySelectorAll('[role=dialog] button')].find(button => (button.innerText || '').includes('停止并归档') || (button.innerText || '').includes('Stop and archive')) ?? [...document.querySelectorAll('button')].find(button => (button.innerText || '').trim() === '停止并归档' || (button.innerText || '').trim() === 'Stop and archive')", 'stop-and-archive action')
  observation.steps.push({ step: 'stop-and-archive', ...confirm })
  if (!confirm.clicked) throw new Error('the native stop-and-archive action was not found')
  const archiveStarted = Date.now()
  let observedNotice = false
  try {
    await waitFor(session, "document.querySelectorAll('[data-fusion-archived-notice]').length > 0 || document.body.innerText.includes('已停止并归档') || /stopped and archived/i.test(document.body.innerText) || document.querySelectorAll('[data-fusion-panel]').length === 0", 'the stop-and-archive transition', 25_000)
    observedNotice = await session.evaluate("document.querySelectorAll('[data-fusion-archived-notice]').length > 0")
  } catch (error) {
    observation.archiveTransitionError = String(error.message ?? error)
  }
  await sleep(250)
  observation.noticeAtTransition = observedNotice
  try {
    await waitFor(session, "document.body.innerText.includes('已停止并归档') || /stopped and archived/i.test(document.body.innerText)", 'the stopped-and-archived toast', 20_000)
  } catch (error) {
    observation.toastError = String(error.message ?? error)
  }
  await sleep(500)
  observation.afterArchive = await session.evaluate(`(() => {
    const probe = window.__fusionArchiveProbe ?? { notices: [], dialogs: [], toasts: [] }
    const row = [...document.querySelectorAll('[role=treeitem]')].find(row => (row.innerText || '').includes(${JSON.stringify(title)}))
    return {
      notices: probe.notices,
      dialogs: probe.dialogs,
      toasts: probe.toasts,
      panelCount: document.querySelectorAll('[data-fusion-panel]').length,
      noticeCount: document.querySelectorAll('[data-fusion-archived-notice]').length,
      rowVisible: row !== undefined,
      body: document.body.innerText.slice(0, 3000),
    }
  })()`)
  observation.archiveMs = Date.now() - archiveStarted
  await session.screenshot(join(outDir, '04-stopped-and-archived.png'))
  observation.captureAfterArchive = capturePath === undefined ? 0 : readLineCount(capturePath)
  if (observation.afterArchive.notices.length > 0) writeFileSync(join(outDir, 'archived-notice.json'), JSON.stringify(observation.afterArchive.notices, null, 2) + '\n')

  // Restore the conversation as a user would. While the Session is archived the
  // rc.5 native client refuses to open it, so the archived banner cannot be a
  // steady view; the Host republishes the projection on a bounded schedule after
  // `workspace/session-unarchiving` and the restored panel must stop claiming
  // the Session is archived within that window.
  observation.unarchive = await unarchiveThroughUi(session)
  const restoreStarted = Date.now()
  const reopened = await reopenAfterRestore(session)
  observation.steps.push({ step: 'reopen-after-unarchive', ...reopened })
  // Best effort: the durable archived projection may still reach the panel for a
  // frame; record it when it does, but the contract below is the bounded flip.
  const transientNotice = await waitForArchivedNotice(session, outDir, 1200)
  let settled = null
  const settleDeadline = Date.now() + 10_000
  while (Date.now() < settleDeadline) {
    const state = await session.evaluate(`(() => {
      const panel = document.querySelector('[data-fusion-panel]')
      const offline = panel === null ? null : panel.getAttribute('data-fusion-offline')
      return {
        at: new Date().toISOString(),
        notice: document.querySelectorAll('[data-fusion-archived-notice]').length,
        online: offline === null ? null : String(offline === 'false'),
        phase: panel === null ? null : panel.getAttribute('data-fusion-phase'),
      }
    })()`)
    if (state.notice === 0 && state.online === 'true') {
      settled = { ...state, elapsedMs: Date.now() - restoreStarted }
      break
    }
    await sleep(60)
  }
  observation.restore = {
    settled,
    transientNotice,
    unarchive: observation.unarchive,
    reopened,
    elapsedLimitMs: 10_000,
  }
  observation.archivedNoticeWindow = transientNotice
  await sleep(300)
  observation.unarchivedPanel = await readPanel(session)
  await session.screenshot(join(outDir, '05-after-unarchive.png'))

  await focusComposer(session)
  await submitCommand(session, '/fusion status')
  await sleep(900)
  const statusBody = await bodyText(session)
  observation.statusAfterUnarchive = statusBody.slice(-3500)
  observation.statusPaused = /phase=paused/u.test(statusBody) && /pauseRequested=true/u.test(statusBody)
  observation.statusHasPendingApproval = /pendingApprovals:\s*\n?\s*- approval_/u.test(statusBody)
  observation.liveNoticeAfterStatus = await noticePresent(session)
  if (observation.archivedNoticeWindow === null) observation.archivedNoticeWindow = await waitForArchivedNotice(session, outDir)
  await session.screenshot(join(outDir, '06-status-after-unarchive.png'))

  let oldDecision = 'unverified'
  if (typeof scenario.approvalId === 'string' && scenario.approvalId !== '') {
    await submitCommand(session, '/fusion approve ' + scenario.approvalId + ' ' + String(scenario.approvalToken ?? ''))
    try {
      const decisionBody = await waitForBody(session, body => body.includes('no pending approval') || body.includes('approval allowed once') || body.includes('archived'), 'the old-decision result', 20_000)
      oldDecision = decisionBody.includes('approval allowed once') ? 'REPLAYED' : decisionBody.includes('archived') ? 'refused-archived' : 'refused'
      observation.decisionBody = decisionBody.slice(-2000)
    } catch (error) {
      oldDecision = 'TIMEOUT: ' + String(error.message ?? error).slice(0, 160)
    }
  }
  observation.oldDecision = oldDecision
  observation.liveNoticeAfterDecision = await noticePresent(session)
  if (observation.archivedNoticeWindow === null) observation.archivedNoticeWindow = await waitForArchivedNotice(session, outDir)
  await session.screenshot(join(outDir, '07-old-decision-refused.png'))
  observation.observerAtEnd = await session.evaluate('window.__fusionArchiveProbe ?? null')
  observation.finalBody = (await bodyText(session)).slice(0, 4000)
  observation.captureAtEnd = capturePath === undefined ? 0 : readLineCount(capturePath)
  observation.console = consoleLines.slice(-80)
  writeFileSync(join(outDir, 'archive-driver.json'), JSON.stringify(observation, null, 2) + '\n')
  log('notice-observed=' + String(observation.afterArchive.notices.length > 0) + ' status-paused=' + String(observation.statusPaused) + ' old-decision=' + oldDecision)
  session.close()
} catch (error) {
  observation.error = String(error && error.stack ? error.stack : error).slice(0, 4000)
  try { writeFileSync(join(outDir, 'archive-driver.json'), JSON.stringify(observation, null, 2) + '\n') } catch {}
  console.log('[drive-m7-archive] FAILED: ' + String(error && error.message ? error.message : error))
  process.exitCode = 1
}
})
