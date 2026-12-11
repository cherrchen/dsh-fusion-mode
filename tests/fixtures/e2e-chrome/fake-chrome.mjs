#!/usr/bin/env node
/**
 * Deterministic Chrome stand-in for the managed-browser lifecycle tests.
 *
 * It speaks the slices of the DevTools HTTP + WebSocket protocol the lifecycle
 * module touches, writes a real DevToolsActivePort file, and can misbehave on
 * demand so every cleanup branch is testable without a real browser:
 *
 *   FAKE_CHROME_MODE=normal            Browser.close exits 0 (graceful path)
 *   FAKE_CHROME_MODE=exit-early        exits before writing DevToolsActivePort
 *   FAKE_CHROME_MODE=no-devtools       stays alive without DevToolsActivePort
 *   FAKE_CHROME_MODE=wrong-ws          serves a different browser WebSocket path
 *   FAKE_CHROME_MODE=bad-ws            refuses WebSocket upgrades
 *   FAKE_CHROME_MODE=fail-close        Browser.close answers with an error
 *   FAKE_CHROME_MODE=ignore-close      ignores Browser.close, exits on SIGTERM
 *   FAKE_CHROME_MODE=ignore-term       ignores Browser.close and SIGTERM
 *   FAKE_CHROME_MODE=close-after-version
 *                                      closes the DevTools listener after the
 *                                      first /json/version answer while the
 *                                      process stays alive
 *   FAKE_CHROME_MODE=orphan-endpoint   spawns a detached endpoint owner that
 *                                      outlives the process group (cleanup can
 *                                      never prove the endpoint is gone)
 *
 * @module tests/fixtures/e2e-chrome/fake-chrome
 */

import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, openSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const argv = process.argv.slice(2)
const option = (prefix) => {
  const match = argv.find(argument => argument.startsWith(prefix))
  return match === undefined ? undefined : match.slice(prefix.length)
}
const userDataDir = option('--user-data-dir=')
const mode = process.env.FAKE_CHROME_MODE ?? 'normal'
const browserPath = '/devtools/browser/' + randomUUID()
const pagePath = '/devtools/page/page-1'
const reportedBrowserPath = mode === 'wrong-ws' ? '/devtools/browser/' + randomUUID() : browserPath
const partPort = Number(option('--port=') ?? '0')
const orphanWsPath = option('--ws-path=')
const orphanProfile = option('--profile=')

/** Write one WebSocket frame. */
function sendFrame(socket, opcode, payload) {
  const body = Buffer.from(payload)
  let header
  if (body.length < 126) {
    header = Buffer.from([0x80 | opcode, body.length])
  } else if (body.length < 65_536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(body.length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(body.length), 2)
  }
  socket.write(Buffer.concat([header, body]))
}

/** Read masked client frames from one socket. */
function readFrames(socket, handlers) {
  let buffer = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    while (true) {
      if (buffer.length < 2) return
      const opcode = buffer[0] & 0x0f
      const masked = (buffer[1] & 0x80) !== 0
      let length = buffer[1] & 0x7f
      let offset = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        length = Number(buffer.readBigUInt64BE(2))
        offset = 10
      }
      const maskLength = masked ? 4 : 0
      if (buffer.length < offset + maskLength + length) return
      let payload = buffer.subarray(offset + maskLength, offset + maskLength + length)
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4)
        payload = Buffer.from(payload)
        for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4]
      }
      buffer = buffer.subarray(offset + maskLength + length)
      if (opcode === 0x8) {
        handlers.onClose()
        try { socket.end() } catch { /* already closed */ }
        return
      }
      if (opcode === 0x9) {
        sendFrame(socket, 0xa, payload)
        continue
      }
      if (opcode === 0x1) handlers.onMessage(payload.toString('utf8'))
    }
  })
  socket.on('close', handlers.onClose)
}

let activeServer = null
let orphanTransferStarted = false

/** Move the DevTools port to the detached owner, then exit the main fixture. */
function transferEndpointToOrphan() {
  if (orphanTransferStarted) return
  orphanTransferStarted = true
  const orphanPort = activeServer?.address()?.port
  if (!Number.isInteger(orphanPort) || orphanPort <= 0) {
    shutdown(0)
    return
  }
  try { activeServer.close() } catch { /* already closed */ }
  spawnOrphan(orphanPort)
  const deadline = Date.now() + 5000
  const wait = setInterval(() => {
    if (existsSync(userDataDir + '.orphan.ready') || Date.now() > deadline) {
      clearInterval(wait)
      shutdown(0)
    }
  }, 30)
}

/** Answer one DevTools command for the browser or page target. */
function handleCommand(pathname, socket, text) {
  let message
  try {
    message = JSON.parse(text)
  } catch {
    return
  }
  if (message === null || typeof message !== 'object' || message.id === undefined) return
  const id = message.id
  const respond = (result) => sendFrame(socket, 0x1, JSON.stringify({ id, result }))
  const respondError = (messageText) => sendFrame(socket, 0x1, JSON.stringify({ id, error: { code: 1, message: messageText } }))
  if (pathname === browserPath) {
    if (message.method === 'Browser.close') {
      if (mode === 'normal') {
        respond({})
        setTimeout(() => shutdown(0), 20)
        return
      }
      if (mode === 'orphan-endpoint') {
        respond({})
        setTimeout(() => transferEndpointToOrphan(), 20)
        return
      }
      if (mode === 'fail-close') {
        respondError('the fake browser refuses to close')
        return
      }
      return
    }
    respond({})
    return
  }
  if (pathname === pagePath) {
    if (message.method === 'Runtime.evaluate') {
      respond({ result: { type: 'number', value: 2 } })
      return
    }
    respond({})
    return
  }
  respondError('unknown target')
}

/** Write the DevToolsActivePort file Chrome writes once its endpoint listens. */
function writeDevToolsFile(port) {
  if (userDataDir === undefined) return
  writeFileSync(join(userDataDir, 'DevToolsActivePort'), String(port) + '\n' + browserPath + '\n')
}

/** Spawn the detached endpoint owner used by the orphan-endpoint mode. */
function spawnOrphan(port) {
  if (userDataDir === undefined) return
  const logFd = (() => {
    try {
      return openSync(userDataDir + '.orphan.log', 'a')
    } catch {
      return 'ignore'
    }
  })()
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--fake-orphan', '--port=' + String(port), '--ws-path=' + browserPath, '--profile=' + userDataDir], {
    detached: true,
    stdio: ['ignore', logFd, logFd],
    env: process.env,
  })
  child.unref()
  writeFileSync(userDataDir + '.orphan.pid', String(child.pid))
  const readyFile = userDataDir + '.orphan.ready'
  const deadline = Date.now() + 5000
  const poll = setInterval(() => {
    if (existsSync(readyFile) || Date.now() > deadline) clearInterval(poll)
  }, 30)
}

/** Stop serving and exit with one code. */
function shutdown(code) {
  try { server.close() } catch { /* not listening yet */ }
  process.exit(code)
}

// ------------------------------------------------------------------ orphan mode
if (argv.includes('--fake-orphan')) {
  process.on('SIGTERM', () => { /* the orphan never gives up its endpoint */ })
  process.on('SIGINT', () => { /* the orphan never gives up its endpoint */ })
  const server = createServer((request, response) => {
    if (request.url === '/json/version') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({
        Browser: 'FakeChrome/1.0',
        'Protocol-Version': '1.3',
        webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(partPort) + orphanWsPath,
      }))
      return
    }
    if (request.url === '/json/list') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify([{ type: 'page', id: 'page-1', webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(partPort) + '/devtools/page/page-1' }]))
      return
    }
    response.writeHead(404)
    response.end()
  })
  if (orphanProfile !== undefined) writeFileSync(orphanProfile + '.orphan.ready', 'ready')
  const listen = () => {
    server.once('error', () => setTimeout(listen, 50))
    server.listen(partPort, '127.0.0.1', () => {
      setInterval(() => { /* keep the orphan alive */ }, 1000)
    })
  }
  listen()
} else {
  // --------------------------------------------------------------- normal modes
  process.stderr.write('[fake-chrome] mode=' + mode + '\n')
  if (mode === 'exit-early') {
    setTimeout(() => process.exit(3), 40)
  }
  process.on('SIGTERM', () => {
    if (mode === 'ignore-term') return
    if (mode === 'orphan-endpoint') {
      transferEndpointToOrphan()
      return
    }
    shutdown(0)
  })
  process.on('SIGINT', () => {
    if (mode === 'ignore-term') return
    shutdown(0)
  })

  let closeAfterVersionKeepAlive = null
  const server = createServer((request, response) => {
    if (request.url === '/json/version') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({
        Browser: 'FakeChrome/1.0',
        'Protocol-Version': '1.3',
        webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(server.address().port) + reportedBrowserPath,
      }))
      if (mode === 'close-after-version') {
        setTimeout(() => {
          try { server.close() } catch { /* already closed */ }
          closeAfterVersionKeepAlive ??= setInterval(() => { /* keep the live process observable */ }, 1000)
        }, 20)
      }
      return
    }
    if (request.url === '/json/list') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify([{ type: 'page', id: 'page-1', title: 'about:blank', url: 'about:blank', webSocketDebuggerUrl: 'ws://127.0.0.1:' + String(server.address().port) + pagePath }]))
      return
    }
    response.writeHead(404)
    response.end()
  })
  server.on('upgrade', (request, socket) => {
    if (mode === 'bad-ws') {
      socket.destroy()
      return
    }
    const key = request.headers['sec-websocket-key']
    if (typeof key !== 'string') {
      socket.destroy()
      return
    }
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n')
    // A driver that is deliberately SIGKILLed leaves its CDP socket half-open.
    // Windows reports that reset asynchronously; it is expected lifecycle input,
    // not a browser crash, so the fixture must survive it and stay reaper-testable.
    socket.on('error', () => { /* peer reset is normal when a test kills its driver */ })
    readFrames(socket, {
      onMessage: text => handleCommand(request.url, socket, text),
      onClose: () => { /* nothing to release per socket */ },
    })
  })
  activeServer = server
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port
    if (mode !== 'no-devtools') writeDevToolsFile(port)
  })
}
