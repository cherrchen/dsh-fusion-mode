/**
 * M7-IRF Recovery Presenter E3 driver.
 *
 * Phase 1 opens a real Fusion Session, delegates, and leaves the Sidekick
 * approval pending; the orchestrator then restarts the Host. Phase 2 reloads the
 * real Web client, opens the existing Lead Session, and settles the durable
 * Recovery Case through the Fusion-owned presenter: the panel shows the state
 * version the user observed and submits it verbatim; there is no manual version
 * input. After the confirmation the page is reloaded and the settled case must
 * stay settled. Phase 3 restarts the Host again and must observe the same
 * durable result with no replayed decision and no model request.
 *
 * @module scripts/e2e/drive-m7-recovery
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launchChrome, waitForTarget, CdpSession } from './cdp.mjs'

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m7/recovery-web'
const phase = process.argv[4] ?? '1'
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

async function clickElement(session, expression) {
  const rect = await session.evaluate(`(() => { const el = ${expression}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
  if (rect === null) return false
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  return true
}

async function clickAction(session, action) {
  return await clickElement(session, `document.querySelector('[data-fusion-action="${action}"]')`)
}

async function waitFor(session, expression, label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await session.evaluate(expression)) return true
    await sleep(500)
  }
  throw new Error('timed out waiting for ' + label)
}

/**
 * Read the status strip together with the Recovery panel it currently offers.
 * @param session - CDP page session.
 * @returns the observation, or null without a Fusion panel.
 */
async function readPanel(session) {
  return await session.evaluate(`(() => {
    const panel = document.querySelector('[data-fusion-panel]')
    if (!panel) return null
    const recovery = panel.querySelector('[data-fusion-recovery]')
    const button = (action) => {
      const el = panel.querySelector('[data-fusion-action="' + action + '"]')
      return el === null ? null : { disabled: el.disabled === true, text: el.innerText }
    }
    return {
      lead: panel.getAttribute('data-fusion-lead'),
      phase: panel.getAttribute('data-fusion-phase'),
      stateVersion: Number(panel.getAttribute('data-fusion-state-version')),
      approvals: Number(panel.getAttribute('data-fusion-approvals')),
      recovery: recovery?.getAttribute('data-fusion-recovery') ?? null,
      recoveryStale: recovery?.getAttribute('data-fusion-recovery-stale') ?? null,
      recoveryObserved: recovery?.getAttribute('data-fusion-recovery-observed') ?? null,
      recoverySummary: panel.querySelector('[data-fusion-recovery-summary]')?.innerText ?? null,
      recoveryObservedLabel: panel.querySelector('[data-fusion-recovery-observed-label]')?.innerText ?? null,
      staleNotice: panel.querySelector('[data-fusion-recovery-stale-notice]')?.innerText ?? null,
      manualVersionInput: panel.querySelector('[data-fusion-recovery-version]') !== null
        || panel.querySelector('[data-fusion-recovery] input') !== null,
      recoveryInputs: recovery === null ? 0 : recovery.querySelectorAll('input').length,
      confirm: button('recover'),
      refresh: button('recover-refresh'),
      message: panel.querySelector('[data-fusion-message]')?.innerText ?? null,
      text: panel.innerText,
    }
  })()`)
}

async function enterFusion(session) {
  await session.clickText('继续').catch(() => undefined)
  await sleep(400)
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const opened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>((x.getAttribute('aria-label')||x.innerText||'').trim()==='选择工作区'))")
    await sleep(500)
    if (opened) {
      await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>(x.innerText||'').trim()==='默认工作区')")
      await sleep(700)
    }
    if (!(await session.evaluate("document.body.innerText.includes('选择工作区')"))) break
  }
  await session.waitFor("document.body.innerText.includes('描述你想要构建的内容') || document.body.innerText.includes('发消息或创建任务')", 'an active composer', 20_000)
  await sleep(1000)
  const items = await session.evaluate("[...document.querySelectorAll('[role=menuitem]')].map(x => x.innerText)")
  if (items.length === 0) {
    await clickElement(session, "document.querySelector('[data-fusion-hero-preset]')")
    await sleep(800)
    await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x => /^Fusion\\b|^融合/u.test((x.innerText||'').trim()))")
    await sleep(500)
  }
}

/** Open the existing Lead Session from the native sidebar row. */
async function openExistingSession(session, leadSessionId) {
  // A restarted Host streams the Session list after the shell is up; wait for a
  // real row instead of racing the first render.
  await waitFor(session, "document.querySelectorAll('[data-row-key^=session]').length > 0", 'the native Session list', 60_000)
  let opened = false
  if (typeof leadSessionId === 'string' && leadSessionId.length > 0) {
    opened = await clickElement(session, `document.querySelector('[data-row-key="session:${leadSessionId}"]')`)
  }
  if (opened !== true) opened = await session.clickText('Scripted title').catch(() => false)
  if (opened !== true) opened = await clickElement(session, "document.querySelector('[data-row-key^=session]')")
  await sleep(2200)
  return opened
}

async function submitPrompt(session, text) {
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
  await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"]')")
  await sleep(800)
}

const scenario = JSON.parse(readFileSync(process.argv[5], 'utf8'))
const capturePath = process.env.FUSION_CAPTURE_PATH
const { child, endpoint } = launchChrome({ port: Number(process.env.FUSION_CDP_PORT ?? '9546'), userDataDir: process.env.FUSION_CHROME_DIR ?? `/tmp/fusion-m7-recovery-chrome-${process.pid}` })
const observations = { phase }
try {
  const page = await waitForTarget(endpoint)
  const session = await CdpSession.connect(page)
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const consoleLines = []
  session.on('Runtime.consoleAPICalled', payload => {
    consoleLines.push((payload.args ?? []).map(arg => arg.value ?? arg.description ?? '').join(' '))
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the Web client shell', 30_000)
  await sleep(1200)

  if (phase === '1') {
    await enterFusion(session)
    await submitPrompt(session, scenario.taskText)
    await waitFor(session, "document.querySelector('[data-fusion-approval]') !== null", 'the pending approval', 120_000)
    const panel = await readPanel(session)
    writeFileSync(`${outDir}/phase1.json`, JSON.stringify({ panel, capture: readLineCount(capturePath), console: consoleLines.slice(-20) }, null, 2) + '\n')
    await session.screenshot(`${outDir}/01-pending-before-restart.png`)
    session.close()
    process.exit(0)
  }

  // Phase 2/3 open the existing Lead Session and inspect the durable Recovery Case.
  await openExistingSession(session, scenario.leadSessionId)
  if (phase === '2') {
    await waitFor(session, "document.querySelector('[data-fusion-recovery]') !== null", 'the durable Recovery Case', 60_000)
    await sleep(800)
    const before = await readPanel(session)
    const observed = Number(String(before.recoveryObserved ?? ''))
    await session.screenshot(`${outDir}/02-recovery-presented.png`)

    // The presenter submits the observed version itself: the user never types it.
    const captureAtPresentation = readLineCount(capturePath)
    const confirmClicked = await clickAction(session, 'recover')
    if (!confirmClicked) throw new Error('the Recovery confirm action was not offered')
    await waitFor(session, "document.querySelector('[data-fusion-recovery]') === null", 'the confirmed recovery', 60_000)
    await sleep(1500)
    const after = await readPanel(session)
    await session.screenshot(`${outDir}/03-recovery-confirmed.png`)

    // The settled case survives a real page refresh.
    const captureBeforeReload = readLineCount(capturePath)
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor("document.body && document.body.innerText.includes('新会话')", 'the reloaded client shell', 30_000)
    await sleep(1200)
    await openExistingSession(session)
    await waitFor(session, "document.querySelector('[data-fusion-panel]') !== null", 'the rebuilt projection after reload', 60_000)
    await sleep(1200)
    const afterReload = await readPanel(session)
    const captureAfterReload = readLineCount(capturePath)
    await session.screenshot(`${outDir}/04-after-reload.png`)

    writeFileSync(`${outDir}/phase2.json`, JSON.stringify({
      observed, before, after, afterReload,
      capture: { beforeDecision: captureAtPresentation, afterDecision: readLineCount(capturePath), beforeReload: captureBeforeReload, afterReload: captureAfterReload },
      console: consoleLines.slice(-20),
    }, null, 2) + '\n')
    session.close()
    process.exit(0)
  }

  // Phase 3: a second Host restart; the settled case must still be settled.
  await waitFor(session, "document.querySelector('[data-fusion-panel]') !== null", 'the rebuilt projection after the restart', 90_000)
  await sleep(1500)
  const panel = await readPanel(session)
  const recoveryVisible = await session.evaluate("document.querySelector('[data-fusion-recovery]') !== null")
  const body = await session.evaluate('document.body.innerText')
  await session.screenshot(`${outDir}/05-after-second-restart.png`)
  writeFileSync(`${outDir}/phase3.json`, JSON.stringify({
    panel, recoveryVisible, capture: readLineCount(capturePath), body: body.slice(0, 1500), console: consoleLines.slice(-20),
  }, null, 2) + '\n')
  session.close()
  process.exit(0)
} catch (error) {
  observations.error = String(error && error.message).slice(0, 2000)
  try {
    const list = await (await fetch(`${endpoint}/json/list`)).json()
    const page = list.find(target => target.type === 'page')
    if (page !== undefined) {
      const session = await CdpSession.connect(page)
      writeFileSync(`${outDir}/body-on-failure.txt`, await session.evaluate('document.body.innerText'))
      await session.screenshot(`${outDir}/failure-${phase}.png`)
      session.close()
    }
  } catch { /* best effort */ }
  writeFileSync(`${outDir}/observations-${phase}.json`, JSON.stringify(observations, null, 2) + '\n')
  child.kill('SIGKILL')
  throw error
}
