/**
 * M7 GAP-04 Recovery Presenter E3 driver.
 *
 * Phase 1 opens a real Fusion Session, delegates, and leaves the Sidekick
 * approval pending; the orchestrator then restarts the Host. Phase 2 reloads
 * the real Web client, opens the existing Lead Session, and settles the durable
 * Recovery Case through the Fusion-owned presenter: first a stale observed
 * version is refused, then the version the user actually sees is confirmed.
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

async function readPanel(session) {
  return await session.evaluate(`(() => {
    const panel = document.querySelector('[data-fusion-panel]')
    if (!panel) return null
    return {
      lead: panel.getAttribute('data-fusion-lead'),
      phase: panel.getAttribute('data-fusion-phase'),
      stateVersion: Number(panel.getAttribute('data-fusion-state-version')),
      approvals: Number(panel.getAttribute('data-fusion-approvals')),
      recovery: panel.querySelector('[data-fusion-recovery]')?.getAttribute('data-fusion-recovery') ?? null,
      versionInput: panel.querySelector('[data-fusion-recovery-version]') !== null,
      message: panel.querySelector('[data-fusion-message]')?.innerText ?? null,
      text: panel.innerText,
    }
  })()`)
}

async function typeVersion(session, value) {
  await clickElement(session, "document.querySelector('[data-fusion-recovery-version]')")
  await session.evaluate("document.querySelector('[data-fusion-recovery-version]').focus()")
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 0 })
  for (let index = 0; index < 12; index += 1) {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  }
  await session.typeText(String(value))
  await sleep(300)
  const current = await session.evaluate("document.querySelector('[data-fusion-recovery-version]')?.value ?? null")
  if (String(current) !== String(value)) throw new Error('the recovery version input holds ' + String(current) + ' instead of ' + String(value))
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
    writeFileSync(`${outDir}/phase1.json`, JSON.stringify({ panel, console: consoleLines.slice(-20) }, null, 2) + '\n')
    await session.screenshot(`${outDir}/01-pending-before-restart.png`)
    session.close()
    process.exit(0)
  }

  // Phase 2: the Host restarted. Open the existing Lead Session and settle the
  // durable Recovery Case through the Fusion presenter.
  await session.clickText('Scripted title').catch(() => undefined)
  await sleep(1500)
  await waitFor(session, "document.querySelector('[data-fusion-recovery]') !== null", 'the durable Recovery Case', 60_000)
  await sleep(500)
  const before = await readPanel(session)
  const observed = before.stateVersion
  await session.screenshot(`${outDir}/02-recovery-presented.png`)

  // A stale observed version must be refused; the case stays.
  await typeVersion(session, Math.max(0, observed - 1))
  await clickAction(session, 'recover')
  await waitFor(session, "(() => { const m = document.querySelector('[data-fusion-message]'); return m !== null && /stale aggregate version|reload the domain state/u.test(m.innerText) })()", 'the stale-version refusal', 30_000)
  const stale = await readPanel(session)
  await session.screenshot(`${outDir}/03-stale-refused.png`)

  // The version the user observes is submitted verbatim.
  await typeVersion(session, observed)
  await clickAction(session, 'recover')
  await waitFor(session, "document.querySelector('[data-fusion-recovery]') === null", 'the confirmed recovery', 60_000)
  await sleep(1200)
  const after = await readPanel(session)
  await session.screenshot(`${outDir}/04-recovery-confirmed.png`)
  writeFileSync(`${outDir}/phase2.json`, JSON.stringify({ observed, before, stale, after, console: consoleLines.slice(-20) }, null, 2) + '\n')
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
      await session.screenshot(`${outDir}/failure.png`)
      session.close()
    }
  } catch { /* best effort */ }
  writeFileSync(`${outDir}/observations.json`, JSON.stringify(observations, null, 2) + '\n')
  child.kill('SIGKILL')
  throw error
}
