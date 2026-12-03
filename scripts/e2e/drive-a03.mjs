/**
 * M8-A / A-03 generic visual capture driver.
 *
 * Drives a real DSH Web client through a declared capture plan and writes one
 * PNG per step plus a DOM inventory. It talks only to the real page over CDP:
 * no Host API, no testkit, no fabricated markup.
 *
 * Usage: node scripts/e2e/drive-a03.mjs <url> <outDir> <plan.json>
 *
 * Plan shape:
 *   { "run": "native", "viewport": {w,h}, "readyText": "...",
 *     "steps": [ { "id": "...", "do": "shot|click|type|key|hover|wait|eval|dump|theme|viewport", ... } ] }
 *
 * @module scripts/e2e/drive-a03
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withManagedBrowser } from './browser.mjs'

const url = process.argv[2]
const outDir = process.argv[3]
const planPath = process.argv[4]
if (url === undefined || outDir === undefined || planPath === undefined) {
  throw new Error('usage: drive-a03.mjs <url> <outDir> <plan.json>')
}
const plan = JSON.parse(readFileSync(planPath, 'utf8'))
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const observations = []
const shots = []

/** Resolve one element expression from a step target. */
function targetExpression(target) {
  if (target.sel !== undefined) return 'document.querySelector(' + JSON.stringify(target.sel) + ')'
  if (target.aria !== undefined) {
    return 'document.querySelector(' + JSON.stringify('[aria-label="' + target.aria.replaceAll('"', '\\"') + '"]') + ')'
  }
  if (target.ariaStartsWith !== undefined) {
    return '[...document.querySelectorAll("[aria-label]")].find(el => (el.getAttribute("aria-label") || "").startsWith(' + JSON.stringify(target.ariaStartsWith) + ')) ?? null'
  }
  throw new Error('a step target needs sel, aria or ariaStartsWith')
}

/** Build a page expression that finds a clickable element by visible text. */
function byText(target) {
  const wanted = JSON.stringify(target.text)
  const scope = target.within === undefined ? 'document' : 'document.querySelector(' + JSON.stringify(target.within) + ')'
  return '(() => { const scope = ' + scope + '; if (!scope) return null;'
    + ' const nodes = [...scope.querySelectorAll("button, [role=menuitem], [role=option], [role=tab], a, [role=button]")];'
    + ' const exact = nodes.find(el => (el.innerText || el.textContent || "").trim() === ' + wanted + ');'
    + ' if (exact) return exact;'
    + (target.partial === true
      ? ' return nodes.find(el => (el.innerText || el.textContent || "").includes(' + wanted + ')) ?? null;'
      : ' return null;')
    + ' })()'
}

/** Click an element resolved by a page expression. */
async function clickExpression(session, expression) {
  const rect = await session.evaluate('(() => { const el = ' + expression + '; if (!el) return null;'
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

/** Build a DOM inventory that later plan steps can be written against. */
async function dumpInventory(session, name) {
  const inventory = await session.evaluate(`(() => {
    const describe = (el) => {
      const rect = el.getBoundingClientRect()
      const text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80)
      return {
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role'),
        ariaLabel: el.getAttribute('aria-label'),
        title: el.getAttribute('title'),
        testid: el.getAttribute('data-testid') ?? el.getAttribute('data-test-id'),
        dataAttrs: [...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name + '=' + a.value.slice(0, 60)).slice(0, 6),
        text,
        visible: rect.width > 0 && rect.height > 0,
        box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
      }
    }
    const nodes = [...document.querySelectorAll('button, [role=menuitem], [role=option], [role=tab], [role=button], input, textarea, [contenteditable=true]')]
      .map(describe).filter(node => node.visible)
    return {
      url: location.href.replace(/token=[^&]+/, 'token=...'),
      bodyText: document.body.innerText.slice(0, 4000),
      viewport: { width: innerWidth, height: innerHeight },
      theme: document.documentElement.getAttribute('data-theme')
        ?? document.body.getAttribute('data-theme')
        ?? getComputedStyle(document.documentElement).colorScheme,
      nodes,
    }
  })()`)
  writeFileSync(join(outDir, 'inventory-' + name + '.json'), JSON.stringify(inventory, null, 2) + '\n')
  return inventory
}

await withManagedBrowser({ label: 'drive-a03' }, async (browser) => {
  const session = await browser.connectPage()
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const viewport = plan.viewport ?? { width: 1440, height: 1000 }
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false,
  })
  if (typeof plan.locale === 'string' && plan.locale.length > 0) {
    await session.send('Emulation.setLocaleOverride', { locale: plan.locale })
    await session.send('Network.enable')
    await session.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
      acceptLanguage: plan.locale,
    })
  }
  await session.send('Page.navigate', { url })
  await session.waitFor('document.body && document.body.innerText.length > 0', 'the Web client shell', 60_000)
  if (typeof plan.readyText === 'string' && plan.readyText.length > 0) {
    await session.waitFor('document.body.innerText.includes(' + JSON.stringify(plan.readyText) + ')', 'the client ready text', 60_000)
  } else {
    await session.waitFor('document.body.innerText.trim().length > 20', 'the client shell content', 60_000)
  }
  await session.waitFor('document.querySelectorAll("button").length > 3', 'the client interactive shell', 60_000)
  await sleep(plan.settleMs ?? 2500)

  for (const step of plan.steps) {
    const record = { id: step.id, action: step.do }
    try {
      switch (step.do) {
        case 'shot': {
          await sleep(step.settle ?? 600)
          const file = join(outDir, step.id + '.png')
          await session.screenshot(file)
          shots.push({ id: step.id, file, note: step.note ?? null })
          break
        }
        case 'click': {
          const expression = step.text !== undefined
            ? byText(step)
            : step.expr !== undefined ? step.expr : targetExpression(step)
          const clicked = await clickExpression(session, expression)
          record.clicked = clicked
          await sleep(step.settle ?? 700)
          break
        }
        case 'type': {
          const expression = step.sel === undefined
            ? 'document.activeElement'
            : 'document.querySelector(' + JSON.stringify(step.sel) + ')'
          await session.evaluate('(() => { const el = ' + expression + '; if (!el) return false; el.focus(); return true })()')
          for (const char of step.text) {
            await session.send('Input.insertText', { text: char })
            await sleep(step.perCharMs ?? 8)
          }
          await sleep(step.settle ?? 400)
          break
        }
        case 'key': {
          await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: step.key, code: step.code ?? step.key, windowsVirtualKeyCode: step.vk ?? 0 })
          await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: step.key, code: step.code ?? step.key, windowsVirtualKeyCode: step.vk ?? 0 })
          await sleep(step.settle ?? 400)
          break
        }
        case 'hover': {
          const rect = await session.evaluate('(() => { const el = ' + targetExpression(step) + '; if (!el) return null;'
            + ' const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()')
          if (rect !== null) await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
          await sleep(step.settle ?? 900)
          break
        }
        case 'wait': {
          if (step.expr !== undefined) await session.waitFor(step.expr, step.id, step.timeout ?? 120_000)
          else await sleep(step.ms ?? 500)
          break
        }
        case 'eval': {
          record.value = await session.evaluate(step.expr)
          break
        }
        case 'dump': {
          const inventory = await dumpInventory(session, step.name ?? step.id)
          record.nodeCount = inventory.nodes.length
          record.theme = inventory.theme
          break
        }
        case 'theme': {
          await session.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-color-scheme', value: step.value }],
          })
          await sleep(step.settle ?? 800)
          record.theme = step.value
          break
        }
        case 'viewport': {
          await session.send('Emulation.setDeviceMetricsOverride', {
            width: step.width, height: step.height, deviceScaleFactor: 1, mobile: false,
          })
          await sleep(step.settle ?? 800)
          break
        }
        default:
          throw new Error('unknown step action: ' + String(step.do))
      }
    } catch (error) {
      record.error = String(error && error.message ? error.message : error)
      if (step.optional !== true) {
        throw Object.assign(new Error('step ' + step.id + ' failed: ' + record.error), { record })
      }
      observations.push(record)
      continue
    }
    observations.push(record)
  }

  await dumpInventory(session, plan.run + '-final')
  writeFileSync(join(outDir, 'observations-' + plan.run + '.json'), JSON.stringify({ run: plan.run, shots, observations }, null, 2) + '\n')
})
