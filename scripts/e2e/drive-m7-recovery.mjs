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

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withManagedBrowser } from './browser.mjs'

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m7/recovery-web'
const phase = process.argv[4] ?? '1'
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const visualRoot = process.env.B2_VISUAL_OUT
const visualArtifact = process.env.B2_VISUAL_ARTIFACT ?? '76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4'

function recordVisual(entry) {
  if (visualRoot === undefined) return
  mkdirSync(visualRoot, { recursive: true })
  appendFileSync(join(visualRoot, 'index.jsonl'), JSON.stringify(entry) + '\n')
}

async function captureRecoveryMatrix(session, surface, readyExpr, meta) {
  if (visualRoot === undefined) return
  for (const locale of ['zh-CN', 'en-US']) {
    await session.send('Emulation.setLocaleOverride', { locale })
    await session.send('Network.enable')
    await session.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', acceptLanguage: locale })
    await session.send('Page.reload', { ignoreCache: true })
    await sleep(1800)
    await session.waitFor(readyExpr, surface + ' reload ' + locale, 60_000)
    for (const viewport of [{ key: 'normal', width: 1440, height: 1000 }, { key: 'narrow', width: 900, height: 900 }]) {
      await session.send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false })
      for (const theme of ['light', 'dark']) {
        await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
        await sleep(650)
        const id = [surface, theme, locale, viewport.key].join('--')
        const file = join(visualRoot, id + '.png')
        await session.screenshot(file)
        recordVisual({ id, file, surface, theme, locale, viewport, artifactSha256: visualArtifact, ...meta })
      }
    }
  }
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setLocaleOverride', { locale: 'zh-CN' })
  await session.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', acceptLanguage: 'zh-CN' })
  await session.send('Page.reload', { ignoreCache: true })
  await sleep(1600)
  await session.waitFor(readyExpr, surface + ' restored frame', 60_000)
}

async function captureRecoveryCurrent(session, surface, meta) {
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
    recordVisual({ id, file, surface, theme: combo.theme, locale: 'zh-CN-live', viewport: combo.viewport, artifactSha256: visualArtifact, ...meta })
  }
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
}

/** Probe the real offline Recovery presentation through the parent-owned TCP breaker. */
async function probeRecoveryOffline(session) {
  const controlDir = process.env.FUSION_TRANSPORT_DIR
  if (controlDir === undefined || controlDir === '') return { available: false }
  const waitFile = async (path, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (existsSync(path)) return true
      await sleep(200)
    }
    return false
  }
  rmSync(controlDir + '/disconnect.killed', { force: true })
  rmSync(controlDir + '/disconnect.restored', { force: true })
  writeFileSync(controlDir + '/disconnect.request', String(Date.now()))
  if (!(await waitFile(controlDir + '/disconnect.killed', 12_000))) return { available: false, error: 'the transport breaker did not acknowledge the request' }
  let offlinePanel = null
  const deadline = Date.now() + 6000
  while (Date.now() < deadline) {
    offlinePanel = await readPanel(session)
    if (offlinePanel?.offline === true) break
    await sleep(300)
  }
  const offlineBody = await session.evaluate('document.body.innerText')
  await session.screenshot(`${outDir}/02a-recovery-offline.png`)
  await captureRecoveryCurrent(session, 'recovery-offline-live', { nativeReference: 'NUI-05/none-exact', sourceLocation: 'packages/client/src/recovery-card.tsx offline disabled confirmation; packages/client/src/control.tsx offline notice', priority: 'P2/P3' })
  const restored = await waitFile(controlDir + '/disconnect.restored', 12_000)
  if (restored) {
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await session.send('Page.reload', { ignoreCache: true })
    await sleep(1800)
    try {
      await session.waitFor("document.querySelector('[data-fusion-recovery]') !== null", 'the reloaded Recovery transport frame', 30_000)
    } catch {}
  }
  let onlinePanel = null
  const onlineDeadline = Date.now() + 20000
  while (Date.now() < onlineDeadline) {
    onlinePanel = await readPanel(session)
    if (onlinePanel?.offline === false) break
    await sleep(400)
  }
  return { available: true, offlinePanel, offlineBody: offlineBody.slice(0, 1200), restored, onlinePanel }
}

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
    const recovery = document.querySelector('[data-fusion-recovery]')
    const button = (action) => {
      const el = document.querySelector('[data-fusion-action="' + action + '"]')
      return el === null ? null : { disabled: el.disabled === true, text: el.innerText }
    }
    return {
      lead: panel.getAttribute('data-fusion-lead'),
      phase: panel.getAttribute('data-fusion-phase'),
      stateVersion: Number(panel.getAttribute('data-fusion-state-version')),
      approvals: Number(panel.getAttribute('data-fusion-approvals')),
      offline: panel.getAttribute('data-fusion-offline') === 'true',
      recovery: recovery?.getAttribute('data-fusion-recovery') ?? null,
      recoveryStale: recovery?.getAttribute('data-fusion-recovery-stale') ?? null,
      recoveryObserved: recovery?.getAttribute('data-fusion-recovery-observed') ?? null,
      recoverySummary: document.querySelector('[data-fusion-recovery-summary]')?.innerText ?? null,
      recoveryObservedLabel: document.querySelector('[data-fusion-recovery-observed-label]')?.innerText ?? null,
      staleNotice: document.querySelector('[data-fusion-recovery-stale-notice]')?.innerText ?? null,
      manualVersionInput: document.querySelector('[data-fusion-recovery-version]') !== null
        || document.querySelector('[data-fusion-recovery] input') !== null,
      recoveryInputs: recovery === null ? 0 : recovery.querySelectorAll('input').length,
      confirm: button('recover'),
      refresh: button('recover-refresh'),
      message: document.querySelector('[data-fusion-message]')?.innerText ?? null,
      text: panel.innerText,
    }
  })()`)
}

async function enterFusion(session) {
  await session.clickText(['继续','Continue']).catch(() => undefined)
  await sleep(400)
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const opened = await clickElement(session, "[...document.querySelectorAll('button')].find(x=>['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].includes((x.getAttribute('aria-label')||x.innerText||'').trim()))")
    await sleep(500)
    if (opened) {
      await clickElement(session, "[...document.querySelectorAll('[role=menuitem]')].find(x=>['默认工作区','Default workspace','Default Workspace'].includes((x.innerText||'').trim()))")
      await sleep(700)
    }
    if (!(await session.evaluate("['选择工作区','Select workspace','Select Workspace','Choose workspace','Choose Workspace'].some(text => document.body.innerText.includes(text))"))) break
  }
  await session.waitFor("['描述你想要构建的内容','发消息或创建任务','Describe what you want to build','Send a message or create a task'].some(text => document.body.innerText.includes(text))", 'an active composer', 20_000)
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
  await clickElement(session, "document.querySelector('button[aria-label*=\"发送\"],button[aria-label*=\"Send\"],button[aria-label*=\"send\"]')")
  await sleep(800)
}

/** Submit one slash command through the real composer keyboard path. */
async function submitSlashCommand(session, text) {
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
  await sleep(700)
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
  await sleep(900)
}

const scenario = JSON.parse(readFileSync(process.argv[5], 'utf8'))
const capturePath = process.env.FUSION_CAPTURE_PATH
const observations = { phase }
await withManagedBrowser({ label: 'drive-m7-recovery' }, async (browser) => {
  try {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const consoleLines = []
  session.on('Runtime.consoleAPICalled', payload => {
    consoleLines.push((payload.args ?? []).map(arg => arg.value ?? arg.description ?? '').join(' '))
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the Web client shell', 30_000)
  await sleep(1200)

  if (phase === '1') {
    await enterFusion(session)
    await submitPrompt(session, scenario.taskText)
    await waitFor(session, "document.querySelector('[data-fusion-approval]') !== null", 'the pending approval', 120_000)
    const panel = await readPanel(session)
    writeFileSync(`${outDir}/phase1.json`, JSON.stringify({ panel, capture: readLineCount(capturePath), console: consoleLines.slice(-20) }, null, 2) + '\n')
    await session.screenshot(`${outDir}/01-pending-before-restart.png`)
    session.close()
    return
  }

  // Phase 2/3 open the existing Lead Session and inspect the durable Recovery Case.
  await openExistingSession(session, scenario.leadSessionId)
  if (phase === '2') {
    await waitFor(session, "document.querySelector('[data-fusion-recovery]') !== null", 'the durable Recovery Case', 60_000)
    await sleep(800)
    const before = await readPanel(session)
    const observed = Number(String(before.recoveryObserved ?? ''))
    await session.screenshot(`${outDir}/02-recovery-presented.png`)
    await captureRecoveryMatrix(session, 'recovery-normal', "document.querySelector('[data-fusion-recovery]') !== null", { nativeReference: 'NUI-05/none-exact', sourceLocation: 'packages/client/src/recovery-card.tsx; rc.5 dsh-client-ui-user-questions/src/client/QuestionComposer.tsx is nearest native analogue', priority: 'P3' })
    const offlineRecovery = visualRoot === undefined ? null : await probeRecoveryOffline(session)
    if (offlineRecovery?.available === true && offlineRecovery.onlinePanel?.offline !== false) throw new Error('the Recovery transport did not reconnect cleanly after the offline capture')

    // Advance the durable aggregate through a legal user control write that
    // does not alter the unresolved recovery facts. The frozen observation must
    // now be visibly stale instead of silently upgraded.
    const captureAtPresentation = readLineCount(capturePath)
    await submitSlashCommand(session, '/fusion route sidekick mock mock-lead medium')
    await waitFor(session, `Number(document.querySelector('[data-fusion-panel]')?.getAttribute('data-fusion-state-version') ?? '0') > ${JSON.stringify(observed)}`, 'the aggregate state version to advance', 30_000)
    await waitFor(session, "document.querySelector('[data-fusion-recovery][data-fusion-recovery-stale=true]') !== null", 'the stale Recovery observation notice', 30_000)
    await sleep(800)
    const stale = await readPanel(session)
    await session.screenshot(`${outDir}/02b-recovery-stale.png`)
    await captureRecoveryCurrent(session, 'recovery-stale-live', { nativeReference: 'NUI-05/none-exact', sourceLocation: 'packages/client/src/recovery-card.tsx stale observation; live capture because a page reload starts a fresh legal observation', priority: 'P3' })

    // A stale user command is still a real command when typed explicitly: the
    // Host must refuse it and leave both the durable case and runtime phase unchanged.
    await submitSlashCommand(session, '/fusion recover ' + String(before.recovery) + ' ' + String(observed))
    const refusalDeadline = Date.now() + 30_000
    let staleRefusalBody = ''
    while (Date.now() < refusalDeadline) {
      staleRefusalBody = await session.evaluate('document.body.innerText')
      if (staleRefusalBody.includes('the confirmation targets a stale aggregate version')) break
      await sleep(500)
    }
    const staleAfterRefusal = await readPanel(session)
    await session.screenshot(`${outDir}/02c-recovery-stale-refused.png`)

    // Explicit re-observation is the user's reviewed refresh action; only then
    // does the confirmation become legal at the new aggregate version.
    const refreshClicked = await clickAction(session, 'recover-refresh')
    if (!refreshClicked) throw new Error('the Recovery refresh action was not offered')
    await waitFor(session, "document.querySelector('[data-fusion-recovery][data-fusion-recovery-stale=false]') !== null", 'the refreshed Recovery observation', 30_000)
    await sleep(600)
    const refreshed = await readPanel(session)
    await session.screenshot(`${outDir}/02d-recovery-refreshed.png`)
    await captureRecoveryMatrix(session, 'recovery-legal-action', "document.querySelector('[data-fusion-recovery]') !== null", { nativeReference: 'NUI-05/none-exact', sourceLocation: 'packages/client/src/recovery-card.tsx legal confirmation action', priority: 'P3' })

    // The presenter submits the refreshed observed version itself: the user never types it.
    const confirmClicked = await clickAction(session, 'recover')
    if (!confirmClicked) throw new Error('the Recovery confirm action was not offered')
    await waitFor(session, "document.querySelector('[data-fusion-recovery]') === null", 'the confirmed recovery', 60_000)
    await sleep(1500)
    const after = await readPanel(session)
    await session.screenshot(`${outDir}/03-recovery-confirmed.png`)

    // The settled case survives a real page refresh.
    const captureBeforeReload = readLineCount(capturePath)
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor("document.body && (document.body.innerText.includes('新会话') || document.body.innerText.includes('New Session'))", 'the reloaded client shell', 30_000)
    await sleep(1200)
    await openExistingSession(session)
    await waitFor(session, "document.querySelector('[data-fusion-panel]') !== null", 'the rebuilt projection after reload', 60_000)
    await sleep(1200)
    const afterReload = await readPanel(session)
    const captureAfterReload = readLineCount(capturePath)
    await session.screenshot(`${outDir}/04-after-reload.png`)

    writeFileSync(`${outDir}/phase2.json`, JSON.stringify({
      observed, before, offlineRecovery, stale, staleRefusalBody: staleRefusalBody.slice(0, 1600), staleAfterRefusal, refreshed, after, afterReload,
      capture: { beforeDecision: captureAtPresentation, afterDecision: readLineCount(capturePath), beforeReload: captureBeforeReload, afterReload: captureAfterReload },
      console: consoleLines.slice(-20),
    }, null, 2) + '\n')
    session.close()
    return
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
  return
} catch (error) {
  observations.error = String(error && error.message).slice(0, 2000)
  try {
    const session = await browser.connectPage({ timeoutMs: 5000, connectTimeoutMs: 3000 })
    writeFileSync(`${outDir}/body-on-failure.txt`, await session.evaluate('document.body.innerText'))
    await session.screenshot(`${outDir}/failure-${phase}.png`)
    session.close()
  } catch { /* best effort */ }
  writeFileSync(`${outDir}/observations-${phase}.json`, JSON.stringify(observations, null, 2) + '\n')
  throw error
  }
})
