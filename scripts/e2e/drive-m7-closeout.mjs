/**
 * FC-05 active-tool lifecycle driver: a real browser user delegates work whose
 * Sidekick blocks inside one long native tool, then leaves the page open.
 *
 * The driver only proves the tool really started (the optional start marker
 * exists) and writes its observation; it never stops, pauses, decides or
 * reloads anything. The runner removes the plugin from the live Host while the
 * Sidekick is genuinely executing, so the removal is the only event that ends
 * the work.
 *
 * Usage: node scripts/e2e/drive-m7-closeout.mjs <url> <outDir> <scenario.json>
 *
 * @module scripts/e2e/drive-m7-closeout
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { withManagedBrowser } from './browser.mjs'

const url = process.argv[2]
const outDir = process.argv[3]
const scenarioPath = process.argv[4]
if (url === undefined || outDir === undefined || scenarioPath === undefined) {
  throw new Error('usage: drive-m7-closeout.mjs <url> <outDir> <scenario.json>')
}
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

/** Count the records currently in the scripted-provider capture file. */
function readLineCount(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

/** Click one element found by a page-side selector expression. */
async function clickElement(session, expression) {
  const rect = await session.evaluate('(() => { const el = ' + expression + '; if (!el) return null; el.scrollIntoView({ block: \'center\' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()')
  if (rect === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  return true
}

/** Focus the composer. */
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

/** Clear the composer draft (select all + delete). */
async function clearComposer(session) {
  await focusComposer(session)
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await sleep(200)
}

/** Submit a plain prompt through the real composer send button. */
async function submitPrompt(session, text) {
  await clearComposer(session)
  await session.typeText(text)
  await sleep(400)
  const sent = await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"],button[aria-label*=\"Send\"],button[aria-label*=\"send\"]')")
  if (!sent) throw new Error('the send button was not found')
  await sleep(600)
}

const observation = { scenario: { taskText: scenario.taskText, startMarkerPath: scenario.startMarkerPath, markerPath: scenario.markerPath }, steps: [] }
await withManagedBrowser({ label: 'drive-m7-closeout' }, async (browser) => {
  const session = await browser.connectPage()
  try {
    await session.send('Page.enable')
    await session.send('Runtime.enable')
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await session.send('Page.navigate', { url })
    await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
    await sleep(1200)
    await session.screenshot(outDir + '/01-client-loaded.png')

    await session.clickText(['继续','Continue'])
    await sleep(400)
    let picked = false
    for (let attempt = 0; attempt < 6 && !picked; attempt += 1) {
      const opened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].includes((x.getAttribute('aria-label')||x.innerText||'').trim()))")
      await sleep(600)
      if (opened) {
        await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>['默认工作区','Default workspace','Default Workspace'].includes((x.innerText||'').trim()))")
        await sleep(900)
      }
      const body = await session.evaluate('document.body.innerText')
      picked = !['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].some(text => body.includes(text))
    }
    observation.workspacePicked = picked
    await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'an active composer', 20_000)
    await sleep(800)
    await session.screenshot(outDir + '/02-composer-ready.png')

    const capturePath = process.env.FUSION_CAPTURE_PATH
    observation.captureAtStart = capturePath === undefined ? 0 : readLineCount(capturePath)
    let taskSent = false
    for (let attempt = 0; attempt < 4 && !taskSent; attempt += 1) {
      await submitPrompt(session, scenario.taskText)
      await sleep(2500)
      const body = await session.evaluate('document.body.innerText')
      taskSent = body.includes(scenario.taskProbe)
    }
    observation.taskSent = taskSent
    if (!taskSent) throw new Error('the workspace never accepted the task prompt')
    await session.screenshot(outDir + '/03-task-sent.png')

    const startMarkerPath = scenario.startMarkerPath
    const deadline = Date.now() + 180_000
    let started = false
    while (Date.now() < deadline && !started) {
      started = existsSync(startMarkerPath)
      if (!started) await sleep(250)
    }
    observation.startMarkerExists = started
    observation.startedAt = new Date().toISOString()
    observation.captureAtToolStart = capturePath === undefined ? 0 : readLineCount(capturePath)
    await sleep(300)
    await session.screenshot(outDir + '/04-tool-running.png')
    observation.bodyAtStart = (await session.evaluate('document.body.innerText')).slice(-2500)
    if (!started) throw new Error('the long native tool never started; start marker ' + String(startMarkerPath) + ' is absent')
    writeFileSync(outDir + '/started.json', JSON.stringify(observation, null, 2) + '\n')
    session.close()
  } catch (error) {
    observation.error = String(error && error.stack ? error.stack : error).slice(0, 4000)
    try { writeFileSync(outDir + '/started.json', JSON.stringify(observation, null, 2) + '\n') } catch { /* evidence is best effort on failure */ }
    session.close()
    throw error
  }
})
