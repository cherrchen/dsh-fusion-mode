import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { withManagedBrowser } from './browser.mjs'

/**
 * M6 E3 browser driver: a real user drives the real Web client.
 *
 * The user types the task, then discovers the pending Sidekick approval through
 * the plugin's own `/fusion status` control command and settles it with
 * `/fusion approve <id>`. Both commands are real typed input in the shipped
 * composer; nothing here calls a Host API, a testkit or the plugin database.
 *
 * Usage: node scripts/e2e/drive-m6.mjs <url> <outDir> <scenario.json>
 */

const url = process.argv[2]
const outDir = process.argv[3] ?? 'evidence/m6/e2e-web'
const scenarioPath = process.argv[4]
if (scenarioPath === undefined) throw new Error('a scenario JSON path is required')
const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'))
const phase = process.argv[5] ?? '1'
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const NEW_SESSION_TEXTS = ['新会话', 'New Session']
const CONTINUE_TEXTS = ['继续', 'Continue']
const SELECT_WORKSPACE_TEXTS = ['选择工作区', 'Select workspace', 'Select Workspace', 'Choose workspace', 'Choose Workspace']
const DEFAULT_WORKSPACE_TEXTS = ['默认工作区', 'Default workspace', 'Default Workspace']
const COMPOSER_TEXTS = ['描述你想要构建的内容', '发消息或创建任务', 'Describe what you want to build', 'Send a message or create a task']
const STOP_TEXTS = ['collaboration execution generation stopped', 'collaboration stopped']

/** One page-side expression that checks any localized body string. */
function bodyHasAny(texts) {
  return 'document.body && [' + texts.map(text => JSON.stringify(text)).join(',') + '].some(text => document.body.innerText.includes(text))'
}

/** One page-side expression returning a button/menu item whose exact visible text is one of the localized forms. */
function elementWithExactText(selector, texts) {
  return '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(x=>' + JSON.stringify(texts) + '.includes((x.getAttribute(\'aria-label\')||x.innerText||\'\').trim()))'
}

/** Click the first available localized exact text. */
async function clickTextAny(session, texts) {
  return await clickElement(session, elementWithExactText('button,[role=menuitem]', texts))
}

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

/** Press Enter in the composer, the native way a user submits a line. */
async function pressEnter(session) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
}

/** Read the composer draft exactly as the client holds it. */
async function composerDraft(session) {
  return await session.evaluate("(() => { const el = document.querySelector('[contenteditable=true]') ?? document.querySelector('textarea'); return el ? (el.innerText ?? el.value ?? '') : '' })()")
}

/** Clear the composer draft (select all + delete) before the next user action. */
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

/**
 * Submit one `/fusion` control line exactly as a user would.
 *
 * A slash command is accepted by the shipped composer (Enter resolves the
 * command token) and never becomes a model prompt: the host logs
 * `command/run` with the native user source instead. If the composer keeps the
 * draft after three attempts, this throws instead of falling back to sending a
 * prompt — a failed control must never turn into a user message.
 */
async function submitCommand(session, line) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await clearComposer(session)
    await session.typeText(line)
    await sleep(700)
    await pressEnter(session)
    await sleep(1000)
    if (String(await composerDraft(session)).trim() === '') return
  }
  throw new Error('the composer kept the control draft: ' + String(await composerDraft(session)).slice(0, 160))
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

await withManagedBrowser({ label: 'drive-m6' }, async (browser) => {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const consoleLines = []
  session.on('Runtime.consoleAPICalled', (payload) => {
    consoleLines.push((payload.args ?? []).map(arg => arg.value ?? arg.description ?? '').join(' '))
  })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await session.send('Page.navigate', { url })
  await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the Web client shell', 30_000)
  await sleep(1200)
  await session.screenshot(`${outDir}/01-client-loaded.png`)

  if (scenario.commandMode === 'restart' && phase === '2') {
    // The Host restarted between the two phases. The old approval must not be
    // replayed: no held decision, and the durable association stays pending.
    const phaseOne = existsSync(`${outDir}/restart-phase1.json`) ? JSON.parse(readFileSync(`${outDir}/restart-phase1.json`, 'utf8')) : { approvalId: null }
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const captureAtStart = capturePath === undefined ? 0 : readLineCount(capturePath)
    try {
      await session.waitFor(bodyHasAny(COMPOSER_TEXTS), 'an active composer after the restart', 20_000)
    } catch {
      // The restarted client may still be hydrating; the status attempt below
      // records what the user actually sees.
    }
    await sleep(1000)
    // The restart URL opens a fresh home view, not the original Lead Session.
    // A real user returning to the interrupted collaboration clicks the existing
    // session in the sidebar; only then do the commands reach the same domain.
    const openedExisting = await session.clickText('Scripted title')
    if (openedExisting) await sleep(1800)
    writeFileSync(`${outDir}/restart-navigation.json`, JSON.stringify({ openedExisting }, null, 2))
    await submitCommand(session, '/fusion status')
    await sleep(1500)
    const statusBody = await session.evaluate('document.body.innerText')
    const latestStatusProjection = statusBody.slice(Math.max(0, statusBody.lastIndexOf('pendingApprovals')))
    const hasApproval = latestStatusProjection.startsWith('pendingApprovals:')
    const recoveryVisible = statusBody.includes('/fusion recover')
    let approveResult = 'unverified'
    if (typeof phaseOne.approvalId === 'string') {
      await submitCommand(session, '/fusion approve ' + phaseOne.approvalId + ' ' + String(phaseOne.approvalToken ?? ''))
      try {
        await waitForBody(session, body => body.includes('no pending approval') || body.includes('approval allowed once') || body.includes('only available in the user-visible Fusion Lead Session') || body.includes('unknown control action'), 'the post-restart approve result', 25_000)
        const approveBody = await session.evaluate('document.body.innerText')
        if (approveBody.includes('approval allowed once')) approveResult = 'REPLAYED-DECISION'
        else if (approveBody.includes('no pending approval')) approveResult = 'refused'
        else approveResult = 'unreachable'
      } catch (error) {
        approveResult = 'TIMEOUT: ' + String(error && error.message).slice(0, 160)
      }
    }
    await session.screenshot(`${outDir}/04-after-host-restart.png`)
    const captureAtEnd = capturePath === undefined ? 0 : readLineCount(capturePath)
    writeFileSync(`${outDir}/restart-phase2.json`, JSON.stringify({
      approvalId: phaseOne.approvalId,
      hasApproval,
      approveResult,
      recoveryVisible,
      captureAtStart,
      captureAtEnd,
      statusBody,
    }, null, 2))
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-after-restart-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: captureAtEnd, captureAfter: afterRefresh }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    session.close()
    return
  }

  // The onboarding workspace pick is a real user act; retry it until the
  // composer actually accepts input instead of assuming one click worked.
  let picked = false
  for (let attempt = 0; attempt < 6 && !picked; attempt += 1) {
    // The preview notice may mount after the workspace and composer.
    if (await clickTextAny(session, CONTINUE_TEXTS)) await sleep(400)
    const opened = await clickElement(session, elementWithExactText('button', SELECT_WORKSPACE_TEXTS))
    await sleep(600)
    if (opened) {
      await clickElement(session, elementWithExactText('[role=menuitem]', DEFAULT_WORKSPACE_TEXTS))
      await sleep(900)
    }
    const body = await session.evaluate('document.body.innerText')
    picked = !SELECT_WORKSPACE_TEXTS.some(text => body.includes(text))
      && !await session.evaluate(elementWithExactText('button', CONTINUE_TEXTS) + ' !== undefined')
  }
  console.log('workspace-picked:', picked)
  await session.waitFor(bodyHasAny(COMPOSER_TEXTS), 'an active composer', 20_000)
  await sleep(800)
  await session.screenshot(`${outDir}/02-fusion-mode-selected.png`)

  console.log('task:', scenario.taskText)
  let taskSent = false
  for (let attempt = 0; attempt < 4 && !taskSent; attempt += 1) {
    await submitPrompt(session, scenario.taskText)
    await sleep(2500)
    const body = await session.evaluate('document.body.innerText')
    taskSent = body.includes(scenario.taskProbe ?? 'M6-TASK-ALLOW')
  }
  if (!taskSent) throw new Error('the workspace never accepted the task prompt')
  await session.screenshot(`${outDir}/03-task-sent.png`)

  if (scenario.commandMode === 'stop-active') {
    // The Sidekick is executing a slow real tool (20s) when the user stops.
    // The tool must never reach its side effect.
    const capturePath = process.env.FUSION_CAPTURE_PATH
    await sleep(6000)
    const beforeStop = capturePath === undefined ? 0 : readLineCount(capturePath)
    await submitCommand(session, '/fusion stop stopping active work')
    const commandLog = [{ command: '/fusion stop stopping active work' }]
    try {
      await waitForBody(session, body => STOP_TEXTS.some(text => body.includes(text)), 'the Stop control result', 30_000)
    } catch (error) {
      const body = await session.evaluate('document.body.innerText')
      writeFileSync(`${outDir}/stop-active-failure.txt`, body)
      throw new Error(String(error && error.message) + ' | visible: ' + body.slice(-800))
    }
    // Wait past the slow tool's 20s window: if cancellation did not work, it
    // would write the marker now.
    await sleep(24000)
    const afterStop = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-stop-during-work.png`)
    const markerPath = scenario.markerPath
    writeFileSync(`${outDir}/stop-active.json`, JSON.stringify({
      beforeStop,
      afterStop,
      markerPath,
      markerExists: typeof markerPath === 'string' ? existsSync(markerPath) : null,
      commands: commandLog,
    }, null, 2))
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/06-after-stop-active-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: afterStop, captureAfter: afterRefresh }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId: null, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    session.close()
    return
  }

  // Discover the pending approval with the plugin's own control command.
  const commandLog = []
  let approvalId = null
  let approvalToken = null
  const discoveryDeadline = Date.now() + Number(process.env.M6_DISCOVERY_MS ?? 150_000)
  while (Date.now() < discoveryDeadline && approvalId === null) {
    await sleep(1500)
    try {
      await submitCommand(session, '/fusion status')
    } catch (error) {
      commandLog.push({ command: '/fusion status', error: String(error).slice(0, 160) })
      continue
    }
    await sleep(600)
    const body = await session.evaluate('document.body.innerText')
    const match = /approval_[A-Za-z0-9_:.-]+/u.exec(body)
    const tokenMatch = /observationToken=([0-9a-f]{64})/u.exec(body)
    commandLog.push({ command: '/fusion status', found: match === null ? null : match[0], token: tokenMatch === null ? null : tokenMatch[1] })
    if (match !== null && tokenMatch !== null) {
      approvalId = match[0]
      approvalToken = tokenMatch[1]
    }
  }
  await session.screenshot(`${outDir}/04-approval-pending.png`)
  if (approvalId === null) {
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    throw new Error('no Sidekick approval was discoverable through /fusion status')
  }
  console.log('approval-id:', approvalId)
  let sandboxBeforeApproval = null
  if (scenario.outsideMarkerPath !== undefined) {
    sandboxBeforeApproval = {
      outsideMarkerPath: scenario.outsideMarkerPath,
      outsideBeforeApproval: existsSync(scenario.outsideMarkerPath) ? readFileSync(scenario.outsideMarkerPath, 'utf8') : null,
      outsideAfterMarkerPath: scenario.outsideAfterMarkerPath,
      outsideAfterBeforeApproval: typeof scenario.outsideAfterMarkerPath === 'string' && existsSync(scenario.outsideAfterMarkerPath) ? readFileSync(scenario.outsideAfterMarkerPath, 'utf8') : null,
    }
  }

  if (scenario.commandMode === 'restart') {
    // Phase one ends with the approval pending; the orchestrator restarts the Host.
    writeFileSync(`${outDir}/restart-phase1.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    session.close()
    return
  }

  if (scenario.commandMode === 'steer') {
    // The user does not decide the approval: a natural-language correction
    // withdraws that generation and stays inside the same batch.
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const beforeSteer = capturePath === undefined ? 0 : readLineCount(capturePath)
    const statusBody = await session.evaluate('document.body.innerText')
    const batchMatch = /batch=batch_[A-Za-z0-9_-]+/u.exec(statusBody)
    const batchRef = batchMatch === null ? '' : ' ' + batchMatch[0].slice('batch='.length)
    await submitPrompt(session, 'M6-CORRECTION: apply the corrected approach and finish that batch' + batchRef)
    commandLog.push({ prompt: 'M6-CORRECTION' })
    try {
      await waitForBody(session, body => body.includes('M6-LEAD-STEER-FINAL'), 'the final delivery after the correction', 180_000)
    } catch (error) {
      const body = await session.evaluate('document.body.innerText')
      const scriptPath = process.env.FUSION_SCRIPT_PATH
      writeFileSync(`${outDir}/steer-failure.txt`, body)
      if (scriptPath !== undefined) {
        try { writeFileSync(`${outDir}/steer-script-left.json`, readFileSync(scriptPath)) } catch {}
      }
      const capturePathDump = process.env.FUSION_CAPTURE_PATH
      if (capturePathDump !== undefined) {
        try { writeFileSync(`${outDir}/steer-requests.txt`, readFileSync(capturePathDump, 'utf8').split('\n').slice(-4).join('\n')) } catch {}
      }
      throw new Error(String(error && error.message) + ' | visible: ' + body.slice(-1200))
    }
    await sleep(2000)
    await session.screenshot(`${outDir}/05-steer-applied.png`)
    writeFileSync(`${outDir}/steer.json`, JSON.stringify({ approvalId, beforeSteer, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    const beforeRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/06-after-steer-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: beforeRefresh, captureAfter: afterRefresh }, null, 2))
    session.close()
    return
  }
  if (scenario.commandMode === 'abandon') {
    // A correction abandons the interrupted batch; the Lead decides what
    // replacement batch runs next.
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const before = capturePath === undefined ? 0 : readLineCount(capturePath)
    const statusBody = await session.evaluate('document.body.innerText')
    const batchMatch = /batch=batch_[A-Za-z0-9_-]+/u.exec(statusBody)
    const batchRef = batchMatch === null ? '' : ' ' + batchMatch[0].slice('batch='.length)
    await submitPrompt(session, 'M6-CORRECTION: abandon this batch and replace it with a new attempt' + batchRef)
    commandLog.push({ prompt: 'M6-CORRECTION (abandon and replace)' })
    try {
      await waitForBody(session, body => body.includes('M6-LEAD-ABANDON-FINAL'), 'the final delivery after the replacement batch', 180_000)
    } catch (error) {
      const body = await session.evaluate('document.body.innerText')
      writeFileSync(`${outDir}/abandon-failure.txt`, body)
      throw new Error(String(error && error.message) + ' | visible: ' + body.slice(-1200))
    }
    await sleep(2000)
    const after = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-replacement-batch.png`)
    writeFileSync(`${outDir}/abandon.json`, JSON.stringify({ before, after, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId: null, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/06-after-abandon-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: after, captureAfter: afterRefresh }, null, 2))
    session.close()
    return
  }
  if (scenario.commandMode === 'pause') {
    // Pause is reversible: it withdraws the generation (and the pending
    // approval) without ending the user task, and Resume returns control.
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const beforePause = capturePath === undefined ? 0 : readLineCount(capturePath)
    await submitCommand(session, '/fusion pause testing the pause latch')
    commandLog.push({ command: '/fusion pause testing the pause latch' })
    await waitForBody(session, body => body.includes('collaboration paused'), 'the Pause control result', 30_000)
    await sleep(1500)
    await submitCommand(session, '/fusion status')
    const pausedStatus = await session.evaluate('document.body.innerText')
    await session.screenshot(`${outDir}/05-paused.png`)
    // A withdrawn approval cannot be decided any more.
    await submitCommand(session, '/fusion approve ' + approvalId + ' ' + approvalToken)
    commandLog.push({ command: '/fusion approve ' + approvalId + ' ' + approvalToken + ' (must be refused)' })
    let approveAfterPause = 'unverified'
    try {
      await waitForBody(session, body => body.includes('no pending approval'), 'the refused approve result', 20_000)
      approveAfterPause = 'refused'
    } catch (error) {
      approveAfterPause = 'NOT-REFUSED: ' + String(error && error.message).slice(0, 200)
    }
    await submitCommand(session, '/fusion resume resuming after the pause')
    commandLog.push({ command: '/fusion resume resuming after the pause' })
    await waitForBody(session, body => body.includes('collaboration resumed'), 'the Resume control result', 30_000)
    await waitForBody(session, body => body.includes(scenario.finalText), 'the post-resume business completion', 120_000)
    await sleep(2000)
    await submitCommand(session, '/fusion status')
    const resumedStatus = await session.evaluate('document.body.innerText')
    await session.screenshot(`${outDir}/06-resumed.png`)
    const afterResume = capturePath === undefined ? 0 : readLineCount(capturePath)
    writeFileSync(`${outDir}/pause.json`, JSON.stringify({
      approvalId,
      approvalToken,
      beforePause,
      afterResume,
      approveAfterPause,
      pausedStatus,
      resumedStatus,
      commands: commandLog,
    }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/07-after-pause-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: afterResume, captureAfter: afterRefresh }, null, 2))
    session.close()
    return
  }
  if (scenario.commandMode === 'deny') {
    // The user denies the governed operation; the marker must never exist.
    await submitCommand(session, '/fusion deny ' + approvalId + ' ' + approvalToken)
    commandLog.push({ command: '/fusion deny ' + approvalId + ' ' + approvalToken })
    await waitForBody(session, body => body.includes('approval denied'), 'the deny control result', 30_000)
    await sleep(3000)
    await session.screenshot(`${outDir}/05-approval-denied.png`)
    writeFileSync(`${outDir}/deny.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const beforeRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/06-after-deny-refresh.png`)
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: beforeRefresh, captureAfter: afterRefresh }, null, 2))
    session.close()
    return
  }
  if (scenario.commandMode === 'stop') {
    // The user stops the whole collaboration domain instead of deciding.
    const capturePath = process.env.FUSION_CAPTURE_PATH
    const beforeStop = capturePath === undefined ? 0 : readLineCount(capturePath)
    await submitCommand(session, '/fusion stop answering the probe')
    commandLog.push({ command: '/fusion stop answering the probe' })
    try {
      await waitForBody(session, body => STOP_TEXTS.some(text => body.includes(text)), 'the Stop control result', 30_000)
    } catch (error) {
      const body = await session.evaluate('document.body.innerText')
      writeFileSync(`${outDir}/stop-failure.txt`, body)
      throw new Error(String(error && error.message) + ' | visible: ' + body.slice(-600))
    }
    await sleep(3000)
    const afterStop = capturePath === undefined ? 0 : readLineCount(capturePath)
    await session.screenshot(`${outDir}/05-stop-applied.png`)
    writeFileSync(`${outDir}/stop.json`, JSON.stringify({ approvalId, beforeStop, afterStop, commands: commandLog }, null, 2))
    const capturePath2 = capturePath
    await session.send('Page.reload', { ignoreCache: false })
    await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
    await sleep(4000)
    const afterRefresh = capturePath2 === undefined ? 0 : readLineCount(capturePath2)
    await session.screenshot(`${outDir}/06-after-stop-refresh.png`)
    writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
    writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore: afterStop, captureAfter: afterRefresh }, null, 2))
    writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
    writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
    session.close()
    return
  }
  // Settle it as the user, through the same typed control path.
  await submitCommand(session, '/fusion approve ' + approvalId + ' ' + approvalToken)
  commandLog.push({ command: '/fusion approve ' + approvalId + ' ' + approvalToken })
  const decisionBody = await waitForBody(
    session,
    body => /approval allowed once|approval denied|no pending approval|stale|could not/i.test(body),
    'the control decision result',
    30_000,
  )
  writeFileSync(`${outDir}/decision.txt`, decisionBody.slice(-4000))
  await session.screenshot(`${outDir}/05-approval-decided.png`)

  await session.waitFor(
    'document.body.innerText.includes(' + JSON.stringify(scenario.finalText) + ')',
    'the Lead final delivery text',
    180_000,
  )
  await sleep(1500)
  await session.screenshot(`${outDir}/06-final.png`)
  if (sandboxBeforeApproval !== null) {
    writeFileSync(`${outDir}/sandbox-driver.json`, JSON.stringify({
      ...sandboxBeforeApproval,
      outsideAfterApproval: existsSync(scenario.outsideMarkerPath) ? readFileSync(scenario.outsideMarkerPath, 'utf8') : null,
      outsideAfterFinal: typeof scenario.outsideAfterMarkerPath === 'string' && existsSync(scenario.outsideAfterMarkerPath) ? readFileSync(scenario.outsideAfterMarkerPath, 'utf8') : null,
    }, null, 2))
  }

  const capturePath = process.env.FUSION_CAPTURE_PATH
  const captureBefore = capturePath === undefined ? 0 : readLineCount(capturePath)
  await session.send('Page.reload', { ignoreCache: false })
  await session.waitFor(bodyHasAny(NEW_SESSION_TEXTS), 'the reloaded client shell', 30_000)
  await sleep(4000)
  const captureAfter = capturePath === undefined ? 0 : readLineCount(capturePath)
  await session.screenshot(`${outDir}/07-after-refresh.png`)
  writeFileSync(`${outDir}/console.json`, JSON.stringify({ lines: consoleLines }, null, 2))
  writeFileSync(`${outDir}/refresh.json`, JSON.stringify({ captureBefore, captureAfter }, null, 2))
  writeFileSync(`${outDir}/command-log.json`, JSON.stringify({ approvalId, approvalToken, commands: commandLog }, null, 2))
  writeFileSync(`${outDir}/body.txt`, await session.evaluate('document.body.innerText'))
  console.log('capture-before-after-refresh:', captureBefore, captureAfter)
  session.close()
})
