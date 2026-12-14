/**
 * Coverage for the CDP session: connection timeouts, request lifecycle,
 * event delivery, close semantics and the page helpers.
 *
 * A fake `WebSocket` stands in for the browser socket, so every branch of the
 * protocol client runs in-process without a real Chrome. The fake records what
 * the session sends and lets each case decide which frames the browser returns.
 *
 * @module tests/engineering/m8e-eng-cdp-session
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CDP_REQUEST_TIMEOUT_MS, CdpSession, CdpSessionClosedError } from '../../scripts/e2e/cdp.mjs'

type Listener = (event: unknown) => void

class FakeSocket {
  static instances: FakeSocket[] = []
  static mode: 'auto-open' | 'manual' | 'throw' = 'auto-open'
  static throwValue: unknown = new Error('socket refused')

  url: string
  sent: string[] = []
  closed = false
  throwOnSend: unknown = null
  removeListenerError: string | null = null
  closeThrows = false
  listeners = new Map<string, Set<Listener>>()

  constructor(url: string) {
    if (FakeSocket.mode === 'throw') throw FakeSocket.throwValue
    this.url = url
    FakeSocket.instances.push(this)
    if (FakeSocket.mode === 'auto-open') queueMicrotask(() => this.emit('open', {}))
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: Listener): void {
    if (this.removeListenerError === type) throw new Error('foreign realm socket')
    this.listeners.get(type)?.delete(listener)
  }

  send(data: string): void {
    if (this.throwOnSend !== null) throw this.throwOnSend
    this.sent.push(data)
    this.onSend?.(JSON.parse(data))
  }

  close(): void {
    if (this.closeThrows) throw new Error('already closing')
    this.closed = true
  }

  emit(type: string, event: unknown): void {
    const set = this.listeners.get(type)
    if (set === undefined) return
    for (const listener of [...set]) listener(event)
  }

  onSend: ((message: any) => void) | null = null
}

/** The socket the last connect() created. */
function lastSocket(): FakeSocket {
  const socket = FakeSocket.instances.at(-1)
  if (socket === undefined) throw new Error('no fake socket was created')
  return socket
}

/** Parse one recorded client frame. */
function sentMessage(socket: FakeSocket, index = -1): any {
  const text = socket.sent.at(index)
  if (text === undefined) throw new Error('no frame was sent')
  return JSON.parse(text)
}

/** Deliver one protocol frame to the connected session. */
function deliver(socket: FakeSocket, payload: unknown): void {
  socket.emit('message', { data: typeof payload === 'string' ? payload : JSON.stringify(payload) })
}

/** Connect one session over a fresh fake socket. */
async function connect(options: Record<string, unknown> = {}) {
  return await CdpSession.connect({ webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }, options)
}

beforeEach(() => {
  FakeSocket.instances = []
  FakeSocket.mode = 'auto-open'
  vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('CdpSession.connect', () => {
  it('refuses a target without a usable debugger URL', async () => {
    await expect(CdpSession.connect(undefined as any)).rejects.toThrow('CDP target has no webSocketDebuggerUrl')
    await expect(CdpSession.connect({} as any)).rejects.toThrow('CDP target has no webSocketDebuggerUrl')
    await expect(CdpSession.connect({ webSocketDebuggerUrl: '' } as any)).rejects.toThrow('CDP target has no webSocketDebuggerUrl')
    await expect(CdpSession.connect({ webSocketDebuggerUrl: 7 } as any)).rejects.toThrow('CDP target has no webSocketDebuggerUrl')
  })

  it('wraps a synchronous constructor failure with the socket error', async () => {
    FakeSocket.mode = 'throw'
    FakeSocket.throwValue = new Error('constructor exploded')
    const failure = await connect().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(CdpSessionClosedError)
    expect(String((failure as Error).message)).toContain('constructor exploded')
    FakeSocket.throwValue = 'a string failure'
    const second = await connect().catch((error: unknown) => error)
    expect(String((second as Error).message)).toContain('a string failure')
  })

  it('rejects and closes the socket when the open handshake times out', async () => {
    FakeSocket.mode = 'manual'
    const started = Date.now()
    const failure = await connect({ timeoutMs: 30 }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(CdpSessionClosedError)
    expect(String((failure as Error).message)).toContain('timed out after 30ms')
    expect(lastSocket().closed).toBe(true)
    expect(Date.now() - started).toBeGreaterThanOrEqual(20)
  })

  it('reports an error frame and a close frame during the handshake', async () => {
    FakeSocket.mode = 'manual'
    const errored = connect({ timeoutMs: 200 }).catch((error: unknown) => error)
    await new Promise(resolve => setTimeout(resolve, 0))
    lastSocket().emit('error', { message: 'upgrade refused' })
    const failure = await errored
    expect(failure).toBeInstanceOf(CdpSessionClosedError)
    expect(String((failure as Error).message)).toContain('upgrade refused')

    FakeSocket.instances = []
    const closed = connect({ timeoutMs: 200 }).catch((error: unknown) => error)
    await new Promise(resolve => setTimeout(resolve, 0))
    lastSocket().emit('close', {})
    const closeFailure = await closed
    expect(closeFailure).toBeInstanceOf(CdpSessionClosedError)
    expect(String((closeFailure as Error).message)).toContain('closed while connecting')
  })

  it('connects with a default timeout and reports an open session', async () => {
    const session = await connect()
    expect(session.closed).toBe(false)
    expect(session.closeReason).toBeNull()
    expect(FakeSocket.instances).toHaveLength(1)
    expect(session.send).toBeTypeOf('function')
  })
})

describe('CdpSession request lifecycle', () => {
  it('resolves a response by request id and sends the serialized command', async () => {
    const session = await connect()
    const pending = session.send('Page.enable', { a: 1 })
    const message = sentMessage(lastSocket())
    expect(message).toEqual({ id: 1, method: 'Page.enable', params: { a: 1 } })
    deliver(lastSocket(), { id: message.id, result: { ok: true } })
    await expect(pending).resolves.toEqual({ ok: true })

    const second = session.send('Runtime.evaluate', {})
    expect(sentMessage(lastSocket()).id).toBe(2)
    deliver(lastSocket(), { id: 2, error: { code: 2, message: 'nope' }, method: 'Runtime.evaluate' })
    await expect(second).rejects.toThrow('CDP Runtime.evaluate: {"code":2,"message":"nope"}')
    const third = session.send('Browser.close')
    deliver(lastSocket(), { id: 3, error: { code: 3 } })
    await expect(third).rejects.toThrow('CDP error: {"code":3}')
  })

  it('ignores malformed, non-object, unknown-id and unsubscribed frames', async () => {
    const session = await connect()
    const pending = session.send('Page.enable')
    const socket = lastSocket()
    socket.emit('message', { data: 'not json' })
    socket.emit('message', { data: 'null' })
    deliver(socket, '42')
    deliver(socket, { id: 999, result: {} })
    deliver(socket, { method: 'Page.loadEventFired', params: {} })
    deliver(socket, { id: 1, result: { done: true } })
    await expect(pending).resolves.toEqual({ done: true })
  })

  it('accepts ArrayBuffer, typed-array and other message payloads', async () => {
    const session = await connect()
    const socket = lastSocket()
    const pending = [session.send('A'), session.send('B'), session.send('C')]
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8')
    const buffer = encode({ id: 1, result: 'buffer' })
    socket.emit('message', { data: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) })
    const view = encode({ id: 2, result: 'view' })
    socket.emit('message', { data: new Uint8Array(view.buffer, view.byteOffset, view.byteLength) })
    socket.emit('message', { data: { toString: () => encode({ id: 3, result: 'string' }).toString('utf8') } })
    await expect(Promise.all(pending)).resolves.toEqual(['buffer', 'view', 'string'])
  })

  it('times out one request and clears its pending entry', async () => {
    const session = await connect()
    const failure = await session.send('Page.enable', {}, { timeoutMs: 20 }).catch((error: unknown) => error)
    expect(String((failure as Error).message)).toContain('CDP request timed out after 20ms: Page.enable')
    // A late response to the expired id must not resolve anything.
    deliver(lastSocket(), { id: 1, result: {} })
    const zero = session.send('Page.enable', {}, { timeoutMs: 0 })
    deliver(lastSocket(), { id: 2, result: { ok: true } })
    await expect(zero).resolves.toEqual({ ok: true })
  })

  it('rejects once the session is closed, with and without a reason', async () => {
    const session = await connect()
    session.close('called off')
    expect(session.closed).toBe(true)
    expect(session.closeReason).toBe('called off')
    await expect(session.send('Page.enable')).rejects.toThrow('cannot send Page.enable: called off')
    await expect(session.send('Page.enable')).rejects.toBeInstanceOf(CdpSessionClosedError)

    const socketClosed = await connect()
    lastSocket().emit('close', {})
    expect(socketClosed.closed).toBe(true)
    expect(socketClosed.closeReason).toBe('the CDP socket closed')
    await expect(socketClosed.send('x')).rejects.toThrow('the CDP socket closed')
  })

  it('rejects a request whose write throws, for Error and non-Error values', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.throwOnSend = new Error('write failed')
    await expect(session.send('Page.enable')).rejects.toThrow('cannot send Page.enable: write failed')
    socket.throwOnSend = 'string write failure'
    await expect(session.send('Page.enable')).rejects.toThrow('cannot send Page.enable: string write failure')
    // An untimed request whose write throws has no timer to clear.
    await expect(session.send('Page.enable', {}, { timeoutMs: 0 })).rejects.toThrow('string write failure')
    socket.throwOnSend = null
    const pending = session.send('Page.enable')
    deliver(socket, { id: sentMessage(socket).id, result: { ok: true } })
    await expect(pending).resolves.toEqual({ ok: true })
  })

  it('rejects an untimed pending request on close without a timer', async () => {
    const session = await connect()
    const pending = session.send('Page.enable', {}, { timeoutMs: 0 })
    session.close('no timer')
    await expect(pending).rejects.toThrow('no timer')
  })

  it('closes a session that was never connected and has no socket', async () => {
    const session = new CdpSession()
    session.close('never connected')
    expect(session.closed).toBe(true)
    expect(session.closeReason).toBe('never connected')
    await expect(session.send('x')).rejects.toThrow('never connected')
  })

  it('rejects unfinished requests and clears listeners when the socket closes', async () => {
    const session = await connect()
    const pending = session.send('Page.enable')
    let observed = 0
    session.on('Page.loadEventFired', () => { observed += 1 })
    lastSocket().emit('close', {})
    await expect(pending).rejects.toBeInstanceOf(CdpSessionClosedError)
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(observed).toBe(0)
  })

  it('records a socket error event through describeEvent', async () => {
    const session = await connect()
    lastSocket().emit('error', { message: 'transport down' })
    expect(session.closed).toBe(true)
    expect(session.closeReason).toBe('the CDP socket failed: transport down')

    for (const [event, expected] of [
      [undefined, 'the CDP socket failed: unknown event'],
      [null, 'the CDP socket failed: unknown event'],
      [{}, 'the CDP socket failed: {}'],
      [((): unknown => { try { throw new Error('no') } catch { return { toJSON: () => { throw new Error('cannot serialize') } } } })(), 'the CDP socket failed: [object Object]'],
    ] as const) {
      const next = await connect()
      lastSocket().emit('error', event)
      expect(next.closeReason, String(expected)).toBe(expected)
    }
  })

  it('swallows close and listener-removal failures on a foreign-realm socket', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.closeThrows = true
    socket.removeListenerError = 'close'
    session.close('still closed')
    session.close('a second close is a no-op')
    expect(session.closed).toBe(true)
    expect(session.closeReason).toBe('still closed')
  })

  it('ignores a late message when the socket keeps a listener from another realm', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.removeListenerError = 'message'
    session.close('closed before the frame arrived')
    let observed = 0
    const dispose = session.on('Page.loadEventFired', () => { observed += 1 })
    deliver(socket, { method: 'Page.loadEventFired' })
    expect(observed).toBe(0)
    // A disposer that runs after close sees an already-empty subscription.
    dispose()
    dispose()
    expect(observed).toBe(0)
  })
})

describe('CdpSession events', () => {
  it('delivers events to every listener and isolates listener failures', async () => {
    const session = await connect()
    const seen: unknown[] = []
    const first = (params: unknown) => seen.push(params)
    const second = (params: unknown) => seen.push(params)
    session.on('Page.loadEventFired', first)
    session.on('Page.loadEventFired', second)
    session.on('Page.loadEventFired', () => { throw new Error('listener exploded') })
    deliver(lastSocket(), { method: 'Page.loadEventFired', params: { timestamp: 1 } })
    expect(seen).toEqual([{ timestamp: 1 }, { timestamp: 1 }])
  })

  it('removes one listener, then the whole subscription, and tolerates unknown removals', async () => {
    const session = await connect()
    const seen: string[] = []
    const first = () => seen.push('first')
    const second = () => seen.push('second')
    const disposeFirst = session.on('Page.loadEventFired', first)
    session.on('Page.loadEventFired', second)
    disposeFirst()
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(seen).toEqual(['second'])
    session.off('Page.loadEventFired', second)
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(seen).toEqual(['second'])
    // Removing an unknown method or listener is a no-op.
    session.off('Page.loadEventFired', first)
    session.off('never-registered', first)
    const third = () => seen.push('third')
    const disposeThird = session.on('Page.loadEventFired', third)
    session.off('Page.loadEventFired', first)
    disposeThird()
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(seen).toEqual(['second'])
  })

  it('does not notify a listener added after the frame was read', async () => {
    const session = await connect()
    const seen: string[] = []
    session.on('Page.loadEventFired', () => {
      seen.push('first')
      session.on('Page.loadEventFired', () => seen.push('late'))
    })
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(seen).toEqual(['first'])
    deliver(lastSocket(), { method: 'Page.loadEventFired' })
    expect(seen).toEqual(['first', 'first', 'late'])
  })
})

describe('CdpSession page helpers', () => {
  it('rebuilds a page evaluation result and rejects an exceptionDetails payload', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.onSend = (message) => {
      if (message.method === 'Runtime.evaluate') {
        deliver(socket, message.params.expression === 'fail'
          ? { id: message.id, result: { exceptionDetails: { text: 'page died' } } }
          : { id: message.id, result: { result: { value: 42 } } })
      }
    }
    await expect(session.evaluate('1 + 1')).resolves.toBe(42)
    expect(socket.sent.map((frame) => JSON.parse(frame))[0]).toMatchObject({
      method: 'Runtime.evaluate',
      params: { expression: '1 + 1', awaitPromise: true, returnByValue: true, userGesture: true },
    })
    await expect(session.evaluate('fail')).rejects.toThrow('page evaluation failed: {"text":"page died"}')
  })

  it('clicks the last element by exact text and reports a missing target', async () => {
    const session = await connect()
    const socket = lastSocket()
    let rect: unknown = { x: 10, y: 20 }
    socket.onSend = (message) => {
      if (message.method === 'Runtime.evaluate') deliver(socket, { id: message.id, result: { result: { value: rect } } })
      else deliver(socket, { id: message.id, result: {} })
    }
    await expect(session.clickText(['继续', 'Continue'])).resolves.toBe(true)
    const methods = socket.sent.map((frame) => {
      const message = JSON.parse(frame)
      return message.method === 'Input.dispatchMouseEvent' ? message.params.type : message.method
    })
    expect(methods).toEqual([
      'Runtime.evaluate',
      'mouseMoved',
      'mousePressed',
      'mouseReleased',
    ])
    rect = null
    await expect(session.clickText('missing')).resolves.toBe(false)
    expect(socket.sent.map((frame) => {
      const message = JSON.parse(frame)
      return message.method === 'Input.dispatchMouseEvent' ? message.params.type : message.method
    })).toEqual([
      'Runtime.evaluate',
      'mouseMoved',
      'mousePressed',
      'mouseReleased',
      'Runtime.evaluate',
    ])
  })

  it('types text with key down/up pairs', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.onSend = (message) => deliver(socket, { id: message.id, result: {} })
    await session.typeText('ok')
    const frames = socket.sent.map((frame) => JSON.parse(frame))
    expect(frames).toHaveLength(4)
    expect(frames[0]).toMatchObject({ method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', text: 'o' } })
    expect(frames[1]).toMatchObject({ method: 'Input.dispatchKeyEvent', params: { type: 'keyUp' } })
  })

  it('waits until a predicate is truthy', async () => {
    const session = await connect()
    const socket = lastSocket()
    let calls = 0
    socket.onSend = (message) => {
      if (message.method === 'Runtime.evaluate') {
        calls += 1
        deliver(socket, { id: message.id, result: { result: { value: calls >= 2 } } })
      }
    }
    await expect(session.waitFor('ready', 'the page', 2000)).resolves.toBeUndefined()
    expect(calls).toBe(2)
  })

  it('retries evaluation errors until the deadline, then throws', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.onSend = (message) => {
      if (message.method !== 'Runtime.evaluate') return
      deliver(socket, { id: message.id, result: { exceptionDetails: { text: 'still booting' } } })
    }
    await expect(session.waitFor('ready', 'the shell', 40)).rejects.toThrow('timed out waiting for the shell')
  })

  it('rethrows immediately when the session closes during a wait', async () => {
    const session = await connect()
    const socket = lastSocket()
    socket.onSend = (message) => {
      if (message.method !== 'Runtime.evaluate') return
      session.close('gone')
      deliver(socket, { id: message.id, result: { result: { value: false } } })
    }
    await expect(session.waitFor('ready', 'the shell', 5000)).rejects.toThrow('gone')
  })

  it('writes a screenshot with decoded base64 data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdp-shot-'))
    try {
      const session = await connect()
      const socket = lastSocket()
      socket.onSend = (message) => deliver(socket, { id: message.id, result: { data: Buffer.from('PNGDATA').toString('base64') } })
      const file = join(dir, 'shot.png')
      await session.screenshot(file)
      expect(readFileSync(file, 'utf8')).toBe('PNGDATA')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('uses the documented default request timeout', () => {
    expect(CDP_REQUEST_TIMEOUT_MS).toBe(20_000)
  })
})
