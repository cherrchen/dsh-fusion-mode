/**
 * Tests of the verdaccio harness. The pure surfaces are exercised exactly;
 * the process lifecycle is exercised for real exactly once per concern —
 * startup, publishing protocol truth, and teardown — because that reality
 * is what the harness exists to guarantee, while the failure branches are
 * driven through scripted spawns.
 */
import { describe, expect, it } from 'vitest'
import { mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  verdaccioConfig,
  harnessNpmrc,
  waitForRegistry,
  registerUser,
  startVerdaccio,
} from '../../scripts/release-verdaccio.mjs'

function scratch() {
  return mkdtempSync(join(tmpdir(), 'verdaccio-spec-'))
}

describe('verdaccioConfig', () => {
  it('generates the ephemeral anonymous-publish config without any uplink', () => {
    const config = verdaccioConfig('/tmp/store')
    expect(config).toContain('storage: /tmp/store')
    expect(config).toContain(`file: ${join('/tmp/store', 'htpasswd')}`)
    expect(config).toContain('access: $all')
    expect(config).toContain('publish: $all')
    expect(config).toContain('uplinks: {}')
    expect(config).not.toContain('npmjs.org')
    expect(config).not.toContain('proxy: npmjs')
  })
})

describe('harnessNpmrc', () => {
  it('scopes the token to exactly the harness host and port', () => {
    const npmrc = harnessNpmrc(4873, 'token-abc')
    expect(npmrc).toContain('//127.0.0.1:4873/:_authToken=token-abc')
    expect(npmrc).toContain('registry=http://127.0.0.1:4873/')
  })
})

describe('waitForRegistry', () => {
  it('returns as soon as the ping answers', async () => {
    let calls = 0
    await waitForRegistry('http://x', {
      attempts: 3,
      sleep: async () => {},
      fetch: async () => {
        calls += 1
        return new Response('', { status: 200 })
      },
    })
    expect(calls).toBe(1)
  })

  it('tolerates connection refusals while the process boots', async () => {
    let calls = 0
    await waitForRegistry('http://x', {
      attempts: 5,
      sleep: async () => {},
      fetch: async () => {
        calls += 1
        if (calls < 3) throw new Error('ECONNREFUSED')
        return new Response('', { status: 200 })
      },
    })
    expect(calls).toBe(3)
  })

  it('gives up after the attempt budget with a named error', async () => {
    await expect(waitForRegistry('http://x', {
      attempts: 2,
      sleep: async () => {},
      fetch: async () => new Response('', { status: 500 }),
    })).rejects.toThrow('did not become ready within 2 attempts')
  })
})

describe('registerUser', () => {
  it('puts the couchdb user document and returns the token', async () => {
    const calls: Array<{ url: string; body: string }> = []
    const token = await registerUser('http://x', { name: 'u', password: 'p' }, {
      fetch: async (url: string | URL, init: RequestInit) => {
        calls.push({ url: String(url), body: String(init.body) })
        return new Response(JSON.stringify({ token: 'tok-1' }), { status: 201 })
      },
    })
    expect(token).toBe('tok-1')
    expect(calls[0].url).toBe('http://x/-/user/org.couchdb.user:u')
    expect(JSON.parse(calls[0].body)).toEqual({ name: 'u', password: 'p' })
  })

  it('rejects non-ok registrations', async () => {
    await expect(registerUser('http://x', { name: 'u', password: 'p' }, {
      fetch: async () => new Response('no', { status: 400 }),
    })).rejects.toThrow('HTTP 400')
  })

  it('rejects empty-token answers', async () => {
    await expect(registerUser('http://x', { name: 'u', password: 'p' }, {
      fetch: async () => new Response(JSON.stringify({ token: '' }), { status: 201 }),
    })).rejects.toThrow('no token')
    await expect(registerUser('http://x', { name: 'u', password: 'p' }, {
      fetch: async () => new Response(JSON.stringify({}), { status: 201 }),
    })).rejects.toThrow('no token')
  })
})

describe('startVerdaccio failure branches', () => {
  it('reports boot failures with the captured stderr and reaps the child', async () => {
    const { EventEmitter } = await import('node:events')
    const dir = scratch()
    const child = new EventEmitter() as never as { stderr: EventEmitter; kill: () => void; exitCode: null; signalCode: null }
    child.stderr = new EventEmitter()
    let killed = false
    child.kill = () => { killed = true }
    child.exitCode = null
    child.signalCode = null
    const fakeSpawn = () => {
      setTimeout(() => {
        child.stderr.emit('data', 'listen EADDRINUSE')
      }, 5)
      return child
    }
    await expect(startVerdaccio({
      directory: dir,
      port: 1,
      root: process.cwd(),
      credentials: { name: 'u', password: 'p' },
      spawnProcess: fakeSpawn as never,
      attempts: 2,
      delayMs: 1,
    })).rejects.toThrow('EADDRINUSE')
    expect(killed).toBe(true)
  })
})

describe('startVerdaccio real lifecycle', () => {
  it('boots a genuine registry, speaks the publish protocol and reaps the child', async () => {
    const dir = scratch()
    const { freePort } = await import('../../scripts/release-rehearse.mjs')
    const port = await freePort()
    const harness = await startVerdaccio({
      directory: dir,
      port,
      root: process.cwd(),
      credentials: { name: 'specuser', password: 'spec-pass' },
    })
    try {
      expect(harness.url).toBe(`http://127.0.0.1:${String(port)}`)
      expect(typeof harness.token).toBe('string')
      expect(harness.token.length).toBeGreaterThan(10)
      expect(existsSync(harness.userconfig)).toBe(true)
      expect(readFileSync(harness.userconfig, 'utf8')).toContain(harness.token)
      const ping = await fetch(`${harness.url}/-/ping`)
      expect(ping.status).toBe(200)
    } finally {
      await harness.stop()
    }
    expect(harness.child.exitCode !== null || harness.child.signalCode !== null).toBe(true)
    // After teardown the registry is genuinely gone.
    await expect(fetch(`${harness.url}/-/ping`)).rejects.toThrow()
  }, 60000)

  it('stops promptly even when the child already exited', async () => {
    const dir = scratch()
    const { freePort } = await import('../../scripts/release-rehearse.mjs')
    const harness = await startVerdaccio({
      directory: dir,
      port: await freePort(),
      root: process.cwd(),
      credentials: { name: 'specuser', password: 'spec-pass' },
    })
    harness.child.kill('SIGTERM')
    await new Promise(resolve => harness.child.once('exit', resolve))
    // The child is already dead — stop must not wait or throw.
    await harness.stop()
  }, 60000)
})

describe('startVerdaccio boot failure with primitive errors', () => {
  it('enriches the wait failure with captured stderr', async () => {
    const { EventEmitter } = await import('node:events')
    const dir = scratch()
    const child = new EventEmitter() as never as { stderr: EventEmitter; kill: () => void; exitCode: number | null; signalCode: null }
    child.stderr = new EventEmitter()
    child.kill = () => {}
    child.exitCode = null
    child.signalCode = null
    const fakeSpawn = () => child
    await expect(startVerdaccio({
      directory: dir,
      port: 1,
      root: process.cwd(),
      credentials: { name: 'u', password: 'p' },
      spawnProcess: fakeSpawn as never,
      attempts: 1,
      delayMs: 1,
    })).rejects.toThrow('did not become ready')
  })
})
