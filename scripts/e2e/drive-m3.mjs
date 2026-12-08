import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { withManagedBrowser } from './browser.mjs'

/**
 * M3 E3 driver: runs a multi-batch conversation in the real Web client.
 *
 * Usage: node scripts/e2e/drive-m3.mjs <url> <outDir> <scenario.json>
 * Scenario: { prompts: [{ text, awaitText, screenshot }] }
 */

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m3/e3-web'
const scenarioPath = process.argv[4]
if (scenarioPath === undefined) throw new Error('a scenario JSON path is required')
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Count the records currently in a capture file. */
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

/** Type one prompt into the composer and send it. */
async function sendPrompt(session, text) {
  const field = await session.evaluate(`(() => {
    const composer = document.querySelector('[contenteditable=true]') ?? document.querySelector('textarea')
    if (!composer) return null
    const b = composer.getBoundingClientRect()
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  })()`)
  if (field === null) throw new Error('no composer found')
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: field.x, y: field.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: field.x, y: field.y, button: 'left', clickCount: 1 })
  await session.typeText(text)
  await sleep(400)
  const sent = await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"],button[aria-label*=\"Send\"],button[aria-label*=\"send\"]')")
  if (!sent) throw new Error('the send button was not found')
}

await withManagedBrowser({ label: 'drive-m3' }, async (browser) => {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const consoleLines = []
  session.on('Runtime.consoleAPICalled', (payload) => {
    consoleLines.push((payload.args ?? []).map(arg => arg.value ?? arg.description ?? '').join(' '))
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
  await sleep(1200)
  await session.screenshot(`${outDir}/01-client-loaded.png`)

  await session.clickText(['继续','Continue'])
  await sleep(400)
  const menuOpened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].includes((x.getAttribute('aria-label')||x.innerText||'').trim()))")
  await sleep(600)
  const picked = menuOpened
    && await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>['默认工作区','Default workspace','Default Workspace'].includes((x.innerText||'').trim()))")
  console.log('workspace-picked:', picked)
  await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'an active composer', 20_000)
  await sleep(800)
  await session.screenshot(`${outDir}/02-fusion-mode-selected.png`)
  const modeLabel = await session.evaluate("(() => { const text = document.body.innerText; return /\\bFusion\\b/.test(text) ? 'Fusion' : null })()")
  console.log('mode-label:', modeLabel)

  for (const [index, prompt] of scenario.prompts.entries()) {
    console.log('prompt-' + String(index + 1) + ':', prompt.text)
    await sendPrompt(session, prompt.text)
    if (typeof prompt.awaitText === 'string') {
      await session.waitFor(
        `document.body.innerText.includes(${JSON.stringify(prompt.awaitText)})`,
        'the scripted conversation step "' + prompt.awaitText + '"',
        90_000,
      )
    }
    await sleep(1200)
    await session.screenshot(`${outDir}/${prompt.screenshot ?? 'prompt-' + String(index + 1) + '.png'}`)
  }
  console.log('=== BODY ===')
  console.log((await session.evaluate('document.body.innerText')).slice(0, 4000))

  // Refresh the page: reconnection must only re-read projections and must not
  // wake an Agent or create a new one.
  const capturePath = process.env.FUSION_CAPTURE_PATH
  const captureBefore = capturePath === undefined ? 0 : readLineCount(capturePath)
  await session.send('Page.reload', { ignoreCache: false })
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the reloaded client shell', 30_000)
  await sleep(4000)
  const captureAfter = capturePath === undefined ? 0 : readLineCount(capturePath)
  await session.screenshot(`${outDir}/05-after-refresh.png`)
  writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
  writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore, captureAfter }, null, 2))
  writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
  console.log('console-lines:', consoleLines.length)
  console.log('capture-before-after-refresh:', captureBefore, captureAfter)
  session.close()
})
