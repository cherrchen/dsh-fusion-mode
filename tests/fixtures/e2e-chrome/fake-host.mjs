#!/usr/bin/env node
/**
 * Deterministic Web Host stand-in for the run-owned Host lifecycle tests.
 *
 * It only prints a tokenized loopback URL (or misbehaves on demand) and never
 * touches a real DSH installation, so the tests prove the Runner-side ownership
 * rules without booting a Host:
 *
 *   FAKE_HOST_MODE=ready        listen and print the tokenized URL
 *   FAKE_HOST_MODE=ready-late   wait FAKE_HOST_DELAY_MS, then print it
 *   FAKE_HOST_MODE=never-ready  listen but never print the URL
 *   FAKE_HOST_MODE=exit-early   exit before printing anything
 *   FAKE_HOST_MODE=ignore-term  never ready, ignore SIGTERM (KILL fallback)
 *
 * FAKE_HOST_STATE_DIR/host.json records the real pid, port and readiness so the
 * test can confirm the process and port were released.
 *
 * @module tests/fixtures/e2e-chrome/fake-host
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const mode = process.env.FAKE_HOST_MODE ?? 'ready'
const stateDir = process.env.FAKE_HOST_STATE_DIR
const delayMs = Number(process.env.FAKE_HOST_DELAY_MS ?? '0')
const portArgument = process.argv.find(argument => argument.startsWith('--port='))
const requestedPort = Number(portArgument === undefined ? '0' : portArgument.slice('--port='.length))
const token = randomUUID()
let server = null

/** Write the machine-readable host state file. */
function writeState(ready) {
  if (stateDir === undefined) return
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(join(stateDir, 'host.json'), JSON.stringify({
    pid: process.pid,
    port: server !== null && server.listening ? server.address().port : requestedPort,
    ready,
    mode,
  }))
}

/** Stop serving and exit with one code. */
function shutdown(code, signal) {
  if (signal !== undefined) process.removeAllListeners(signal)
  try { if (server !== null) server.close() } catch { /* not listening yet */ }
  process.exit(code)
}

if (mode === 'exit-early') {
  setTimeout(() => process.exit(3), 25)
} else {
  server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' })
    response.end('fake host')
  })
  server.listen(requestedPort, '127.0.0.1', () => {
    writeState(false)
    const print = () => {
      writeState(true)
      console.log('[fake-host] ready http://127.0.0.1:' + String(server.address().port) + '/?token=' + token)
    }
    if (mode === 'ready') print()
    else if (mode === 'ready-late') setTimeout(print, delayMs)
  })
}

process.on('SIGTERM', () => {
  if (mode === 'ignore-term') return
  shutdown(0, 'SIGTERM')
})
process.on('SIGINT', () => {
  if (mode === 'ignore-term') return
  shutdown(0, 'SIGINT')
})
