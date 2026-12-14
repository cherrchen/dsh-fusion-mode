/**
 * Coverage for the loopback port probe timeout and settle-once semantics.
 * The TCP socket is a deterministic double; no network connection is opened.
 *
 * @module tests/engineering/m8e-eng-browser-net
 */

import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  socket: null as FakeSocket | null,
}))

class FakeSocket extends EventEmitter {
  destroyed = false
  timerCallback: (() => void) | null = null
  setTimeout(_ms: number, callback: () => void): void { this.timerCallback = callback }
  destroy(): void { this.destroyed = true }
}

vi.mock('node:net', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:net')>()
  return {
    ...actual,
    connect: () => {
      state.socket = new FakeSocket()
      return state.socket
    },
  }
})

import { isPortListening } from '../../scripts/e2e/browser.mjs'

afterEach(() => {
  state.socket = null
  vi.restoreAllMocks()
})

describe('isPortListening socket lifecycle', () => {
  it('settles once on connect and ignores a later error', async () => {
    const probe = isPortListening(1, 10)
    await new Promise(resolve => setTimeout(resolve, 0))
    state.socket!.emit('connect')
    await expect(probe).resolves.toBe(true)
    expect(state.socket!.destroyed).toBe(true)
    state.socket!.emit('error')
    state.socket!.emit('connect')
  })

  it('treats a socket timeout as a live listener', async () => {
    const probe = isPortListening(1, 10)
    await new Promise(resolve => setTimeout(resolve, 0))
    state.socket!.timerCallback!()
    await expect(probe).resolves.toBe(true)
    expect(state.socket!.destroyed).toBe(true)
  })

  it('reports a connection error as not listening', async () => {
    const probe = isPortListening(1, 10)
    await new Promise(resolve => setTimeout(resolve, 0))
    state.socket!.emit('error')
    await expect(probe).resolves.toBe(false)
  })
})
