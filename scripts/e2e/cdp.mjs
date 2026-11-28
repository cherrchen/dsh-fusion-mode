/**
 * Minimal Chrome DevTools Protocol client for the M1 real-browser evidence runs.
 *
 * Node 24 ships a global WebSocket, so the browser tier needs no automation
 * dependency: this module launches the installed Chrome in headless mode, opens
 * the tokenized Web URL, evaluates page script, and captures screenshots.
 *
 * @module scripts/e2e/cdp
 */

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/**
 * Launch a headless Chrome with the DevTools endpoint enabled.
 * @param options - debugging port and profile directory.
 * @returns the child process and the DevTools HTTP endpoint.
 */
export function launchChrome(options) {
  const userDataDir = options.userDataDir
  mkdirSync(userDataDir, { recursive: true })
  const child = spawn(CHROME, [
    // The legacy headless implementation is the stable one inside a nested
    // macOS sandbox; the new headless browser process aborts its page target.
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-crash-reporter',
    '--remote-allow-origins=*',
    '--disable-extensions',
    `--remote-debugging-port=${options.port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  return { child, endpoint: `http://127.0.0.1:${options.port}` }
}

/**
 * Wait until the DevTools endpoint answers.
 * @param endpoint - DevTools HTTP endpoint.
 * @param timeoutMs - deadline.
 * @returns the page target.
 */
export async function waitForTarget(endpoint, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${endpoint}/json/list`)
      const targets = await response.json()
      const page = targets.find(target => target.type === 'page')
      if (page !== undefined) return page
    } catch {
      // Chrome is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error('timed out waiting for the Chrome DevTools page target')
}

/** One CDP session over the page target's WebSocket. */
export class CdpSession {
  #socket
  #nextId = 1
  #pending = new Map()
  #listeners = new Map()

  /**
   * Connect to the page target.
   * @param page - DevTools page target record.
   * @returns the connected session.
   */
  static async connect(page) {
    const session = new CdpSession()
    session.#socket = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      session.#socket.addEventListener('open', () => resolve(undefined), { once: true })
      session.#socket.addEventListener('error', event => reject(new Error(`CDP socket error: ${String(event)}`)), { once: true })
    })
    session.#socket.addEventListener('message', (event) => {
      const raw = event.data
      const text = typeof raw === 'string'
        ? raw
        : raw instanceof ArrayBuffer
          ? Buffer.from(raw).toString('utf8')
          : String(raw)
      const payload = JSON.parse(text)
      if (payload.id !== undefined) {
        const pending = session.#pending.get(payload.id)
        if (pending !== undefined) {
          session.#pending.delete(payload.id)
          if (payload.error !== undefined) pending.reject(new Error(JSON.stringify(payload.error)))
          else pending.resolve(payload.result)
        }
        return
      }
      for (const listener of session.#listeners.get(payload.method) ?? []) listener(payload.params)
    })
    return session
  }

  /**
   * Send one protocol command.
   * @param method - protocol method.
   * @param params - method parameters.
   * @returns the result.
   */
  send(method, params = {}) {
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject })
      this.#socket.send(JSON.stringify({ id, method, params }))
    })
  }

  /**
   * Subscribe to one protocol event.
   * @param method - event method.
   * @param listener - event listener.
   */
  on(method, listener) {
    const listeners = this.#listeners.get(method) ?? []
    listeners.push(listener)
    this.#listeners.set(method, listeners)
  }

  /**
   * Click an on-screen element by its exact visible text, using real input
   * events so React handlers observe a pointer interaction.
   * @param text - exact trimmed innerText of the target.
   * @returns whether a target was found.
   */
  async clickText(text) {
    const rect = await this.evaluate(`(() => {
      const matches = [...document.querySelectorAll('button,[role=menuitem],[role=option],a,div,span')]
        .filter(element => (element.innerText || '').trim() === ${JSON.stringify(text)})
      const target = matches[matches.length - 1]
      if (target === undefined) return null
      target.scrollIntoView({ block: 'center' })
      const box = target.getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    })()`)
    if (rect === null) return false
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
    return true
  }

  /** Type text into the focused element through real key events. */
  async typeText(text) {
    for (const character of text) {
      await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: character })
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp' })
      await new Promise(resolve => setTimeout(resolve, 8))
    }
  }

  /**
   * Evaluate an expression in the page and return its JSON value.
   * @param expression - page script.
   * @returns the evaluated value.
   */
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails !== undefined) {
      throw new Error(`page evaluation failed: ${JSON.stringify(result.exceptionDetails)}`)
    }
    return result.result.value
  }

  /**
   * Wait until a page predicate is truthy.
   * @param expression - page script returning a truthy value.
   * @param label - failure label.
   * @param timeoutMs - deadline.
   */
  async waitFor(expression, label, timeoutMs = 30_000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      try {
        if (await this.evaluate(expression)) return
      } catch {
        // The app may still be booting; retry until the deadline.
      }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error(`timed out waiting for ${label}`)
  }

  /**
   * Capture a PNG screenshot.
   * @param path - destination file.
   */
  async screenshot(path) {
    const result = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(path, Buffer.from(result.data, 'base64'))
  }

  /** Close the DevTools socket. */
  close() {
    this.#socket.close()
  }
}