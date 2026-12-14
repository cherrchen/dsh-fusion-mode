/**
 * Minimal Chrome DevTools Protocol client for the real-browser evidence tiers.
 *
 * Node 24 ships a global WebSocket, so the browser tier needs no automation
 * dependency: this module only speaks CDP. Chrome process ownership, endpoint
 * verification and lifecycle live in `./browser.mjs`.
 *
 * A session owns every listener and pending request it creates: closing it
 * rejects unfinished requests, releases listeners and ignores late frames, so a
 * browser that exits mid-command never leaves an unresolved promise behind.
 *
 * @module scripts/e2e/cdp
 */

import { writeFileSync } from 'node:fs'

/** Default request timeout for one protocol command. */
export const CDP_REQUEST_TIMEOUT_MS = 20_000

/** Message for a send on a closed session. @internal */
export function closedSessionMessage(method, closeReason) {
  return 'cannot send ' + method + ': ' + (closeReason ?? 'session already closed')
}

/** Rejection used when a session is closed or the browser disappears. */
export class CdpSessionClosedError extends Error {
  /** Create the error for one session close. */
  constructor(message, options) {
    super(message, options)
    this.name = 'CdpSessionClosedError'
  }
}

/** One CDP session over a page or browser target WebSocket. */
export class CdpSession {
  #socket
  #nextId = 1
  #pending = new Map()
  #listeners = new Map()
  #closed = false
  #closeReason = null
  #onMessage = null
  #onClose = null
  #onError = null

  /**
   * Connect to one CDP target.
   * @param target - target record carrying `webSocketDebuggerUrl`.
   * @param options - connection timeout.
   * @returns the connected session.
   */
  static async connect(target, options = {}) {
    const timeoutMs = options.timeoutMs ?? 10_000
    const webSocketDebuggerUrl = target?.webSocketDebuggerUrl
    if (typeof webSocketDebuggerUrl !== 'string' || webSocketDebuggerUrl.length === 0) {
      throw new Error('CDP target has no webSocketDebuggerUrl')
    }
    const session = new CdpSession()
    let socket
    try {
      socket = new WebSocket(webSocketDebuggerUrl)
    } catch (error) {
      throw new CdpSessionClosedError('CDP socket could not be created: ' + String(error && error.message ? error.message : error), { cause: error })
    }
    session.#socket = socket
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        try { socket.close() } catch { /* already closing */ }
        reject(new CdpSessionClosedError('CDP socket connect timed out after ' + String(timeoutMs) + 'ms: ' + webSocketDebuggerUrl))
      }, timeoutMs)
      const onOpen = () => { cleanup(); resolve(undefined) }
      const onError = (event) => {
        cleanup()
        reject(new CdpSessionClosedError('CDP socket error while connecting: ' + describeEvent(event)))
      }
      const onClose = () => {
        cleanup()
        reject(new CdpSessionClosedError('CDP socket closed while connecting: ' + webSocketDebuggerUrl))
      }
      function cleanup() {
        clearTimeout(timer)
        socket.removeEventListener('open', onOpen)
        socket.removeEventListener('error', onError)
        socket.removeEventListener('close', onClose)
      }
      socket.addEventListener('open', onOpen)
      socket.addEventListener('error', onError)
      socket.addEventListener('close', onClose)
    })
    session.#onMessage = (event) => session.#handleMessage(event)
    session.#onClose = () => session.#close('the CDP socket closed')
    session.#onError = (event) => session.#close('the CDP socket failed: ' + describeEvent(event))
    socket.addEventListener('message', session.#onMessage)
    socket.addEventListener('close', session.#onClose)
    socket.addEventListener('error', session.#onError)
    return session
  }

  /** Whether this session is closed (explicitly or because its socket closed). */
  get closed() {
    return this.#closed
  }

  /** Why the session closed, if it did. */
  get closeReason() {
    return this.#closeReason
  }

  /**
   * Send one protocol command.
   * @param method - protocol method name.
   * @param params - method parameters.
   * @param options - request timeout.
   * @returns the protocol result.
   */
  send(method, params = {}, options = {}) {
    if (this.#closed) {
      return Promise.reject(new CdpSessionClosedError(closedSessionMessage(method, this.#closeReason)))
    }
    const timeoutMs = options.timeoutMs ?? CDP_REQUEST_TIMEOUT_MS
    const id = this.#nextId++
    const promise = new Promise((resolve, reject) => {
      const timer = timeoutMs > 0
        ? setTimeout(() => {
          this.#pending.delete(id)
          reject(new Error('CDP request timed out after ' + String(timeoutMs) + 'ms: ' + method))
        }, timeoutMs)
        : null
      this.#pending.set(id, {
        resolve: value => { if (timer !== null) clearTimeout(timer); resolve(value) },
        reject: error => { if (timer !== null) clearTimeout(timer); reject(error) },
      })
      try {
        this.#socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        this.#pending.delete(id)
        if (timer !== null) clearTimeout(timer)
        reject(new CdpSessionClosedError('cannot send ' + method + ': ' + String(error && error.message ? error.message : error), { cause: error }))
      }
    })
    // A caller that stops awaiting a command (for example because the page
    // navigated) must not turn the session close into an unhandled rejection.
    promise.catch(() => undefined)
    return promise
  }

  /**
   * Subscribe to one protocol event.
   * @param method - event method name.
   * @param listener - event listener.
   * @returns a disposer removing this listener.
   */
  on(method, listener) {
    const listeners = this.#listeners.get(method) ?? []
    listeners.push(listener)
    this.#listeners.set(method, listeners)
    return () => {
      const current = this.#listeners.get(method) ?? []
      const index = current.indexOf(listener)
      if (index >= 0) current.splice(index, 1)
      if (current.length === 0) this.#listeners.delete(method)
    }
  }

  /**
   * Stop listening for one protocol event.
   * @param method - event method name.
   * @param listener - previously registered listener.
   */
  off(method, listener) {
    const current = this.#listeners.get(method) ?? []
    const index = current.indexOf(listener)
    if (index >= 0) current.splice(index, 1)
    if (current.length === 0) this.#listeners.delete(method)
  }

  /**
   * Close this session and reject every unfinished request.
   * @param reason - short reason recorded on the close error.
   */
  close(reason = 'the session was closed') {
    this.#close(reason)
  }

  #close(reason) {
    if (this.#closed) return
    this.#closed = true
    this.#closeReason = reason
    const pending = [...this.#pending.values()]
    this.#pending.clear()
    for (const entry of pending) entry.reject(new CdpSessionClosedError(reason))
    this.#listeners.clear()
    const socket = this.#socket
    if (socket !== undefined) {
      try { socket.removeEventListener('message', this.#onMessage) } catch { /* socket from another realm */ }
      try { socket.removeEventListener('close', this.#onClose) } catch { /* socket from another realm */ }
      try { socket.removeEventListener('error', this.#onError) } catch { /* socket from another realm */ }
      try { socket.close() } catch { /* already closing */ }
    }
  }

  #handleMessage(event) {
    if (this.#closed) return
    const raw = event.data
    let text
    if (typeof raw === 'string') text = raw
    else if (raw instanceof ArrayBuffer) text = Buffer.from(raw).toString('utf8')
    else if (ArrayBuffer.isView(raw)) text = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8')
    else text = String(raw)
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      // A malformed frame cannot be matched to a request; CDP has no error
      // channel for it, so drop it rather than breaking the session.
      return
    }
    if (payload === null || typeof payload !== 'object') return
    if (payload.id !== undefined) {
      const pending = this.#pending.get(payload.id)
      if (pending === undefined) return
      this.#pending.delete(payload.id)
      if (payload.error !== undefined) pending.reject(new Error('CDP ' + String(payload.method ?? 'error') + ': ' + JSON.stringify(payload.error)))
      else pending.resolve(payload.result)
      return
    }
    const listeners = this.#listeners.get(payload.method)
    if (listeners === undefined) return
    for (const listener of [...listeners]) {
      try {
        listener(payload.params)
      } catch {
        // A listener failure must not break delivery to the other listeners.
      }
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
      throw new Error('page evaluation failed: ' + JSON.stringify(result.exceptionDetails))
    }
    return result.result.value
  }

  /**
   * Click an on-screen element by its exact visible text, using real input
   * events so React handlers observe a pointer interaction.
   * @param text - exact trimmed innerText of the target, or localized equivalents.
   * @returns whether a target was found.
   */
  async clickText(text) {
    const wanted = Array.isArray(text) ? text : [text]
    const rect = await this.evaluate(`(() => {
      const matches = [...document.querySelectorAll('button,[role=menuitem],[role=option],a,div,span')]
        .filter(element => ${JSON.stringify(wanted)}.includes((element.innerText || '').trim()))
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
      } catch (error) {
        if (this.#closed) throw error
        // The app may still be booting; retry until the deadline.
      }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('timed out waiting for ' + label)
  }

  /**
   * Capture a PNG screenshot.
   * @param path - destination file.
   */
  async screenshot(path) {
    const result = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(path, Buffer.from(result.data, 'base64'))
  }
}

/** Describe one DOM event without assuming a specific event class. */
function describeEvent(event) {
  if (event === undefined || event === null) return 'unknown event'
  if (typeof event.message === 'string') return event.message
  try { return JSON.stringify(event) } catch { return String(event) }
}
