/**
 * Tests of the controlled failure injector. Every fault class is exercised
 * against a real upstream server over real TCP — the timing truth is the
 * entire point of the proxy, so no part of these tests is simulated.
 */
import { describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { ruleMatches, startFaultProxy } from '../../scripts/release-fault-proxy.mjs'

async function upstream() {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      if (request.url === '/mutate') {
        response.writeHead(201, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ mutated: true, bytes: Buffer.concat(chunks).length }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('upstream-answer')
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return { server, base: `http://127.0.0.1:${String(port)}` }
}

describe('ruleMatches', () => {
  it('matches exactly on method and by prefix on path', () => {
    expect(ruleMatches({ method: 'PUT', pathPrefix: '/pkg' }, 'PUT', '/pkg/sub')).toBe(true)
    expect(ruleMatches({ method: 'PUT', pathPrefix: '/pkg' }, 'GET', '/pkg')).toBe(false)
    expect(ruleMatches({ method: 'PUT', pathPrefix: '/pkg' }, 'PUT', '/other')).toBe(false)
  })

  it('treats absent constraints as wildcards', () => {
    expect(ruleMatches({}, 'DELETE', '/anything')).toBe(true)
    expect(ruleMatches({ method: 'GET' }, 'GET', '/x')).toBe(true)
    expect(ruleMatches({ pathPrefix: '/x' }, 'POST', '/x/y')).toBe(true)
  })
})

describe('startFaultProxy over real TCP', () => {
  it('passes requests through honestly when no rule matches', async () => {
    const up = await upstream()
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => [] })
    try {
      const response = await fetch(`${proxy.base}/plain`)
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('upstream-answer')
      expect(proxy.log).toHaveLength(1)
      expect(proxy.log[0]).toMatchObject({ method: 'GET', path: '/plain', rule: 'pass', upstreamStatus: 200 })
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('forwards request bodies and upstream statuses faithfully', async () => {
    const up = await upstream()
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => [] })
    try {
      const response = await fetch(`${proxy.base}/mutate`, { method: 'PUT', body: 'payload-bytes' })
      expect(response.status).toBe(201)
      const body = await response.json() as { mutated: boolean; bytes: number }
      expect(body.mutated).toBe(true)
      expect(body.bytes).toBe('payload-bytes'.length)
      expect(proxy.log[0].bytes).toBe('payload-bytes'.length)
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('drop-response delivers the mutation upstream but destroys the client answer', async () => {
    const up = await upstream()
    const rules = [{ method: 'PUT', pathPrefix: '/mutate', action: 'drop-response' as const }]
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => rules })
    try {
      await expect(fetch(`${proxy.base}/mutate`, { method: 'PUT', body: 'x' })).rejects.toThrow()
      // The upstream still answered — the mutation landed, the response vanished.
      expect(proxy.log[0].rule).toBe('drop-response')
      expect(proxy.log[0].upstreamStatus).toBe(201)
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('drop-request never lets anything reach the upstream', async () => {
    const up = await upstream()
    const rules = [{ action: 'drop-request' as const }]
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => rules })
    try {
      await expect(fetch(`${proxy.base}/mutate`, { method: 'PUT', body: 'x' })).rejects.toThrow()
      expect(proxy.log[0].rule).toBe('drop-request')
      expect(proxy.log[0].upstreamStatus).toBeUndefined()
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('first matching rule wins and later rules never engage', async () => {
    const up = await upstream()
    const rules = [
      { method: 'GET', action: 'pass' as const },
      { action: 'drop-request' as const },
    ]
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => rules })
    try {
      const response = await fetch(`${proxy.base}/x`)
      expect(response.status).toBe(200)
      expect(proxy.log[0].rule).toBe('pass')
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('answers 502 when the upstream is unreachable', async () => {
    const dead = await upstream()
    const base = dead.base
    await new Promise(resolve => dead.server.close(resolve))
    const proxy = await startFaultProxy({ upstream: base, rules: () => [] })
    try {
      const response = await fetch(`${proxy.base}/x`)
      expect(response.status).toBe(502)
      expect(await response.text()).toBe('upstream error')
    } finally {
      await proxy.stop()
    }
  })

  it('evaluates rules live so scenarios can arm faults mid-run', async () => {
    const up = await upstream()
    const rules: Array<{ action: 'drop-request' }> = []
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => rules })
    try {
      expect((await fetch(`${proxy.base}/x`)).status).toBe(200)
      rules.push({ action: 'drop-request' })
      await expect(fetch(`${proxy.base}/x`)).rejects.toThrow()
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })

  it('tolerates an undefined rules provider result', async () => {
    const up = await upstream()
    const proxy = await startFaultProxy({ upstream: up.base, rules: () => undefined as never })
    try {
      expect((await fetch(`${proxy.base}/x`)).status).toBe(200)
    } finally {
      await proxy.stop()
      await new Promise(resolve => up.server.close(resolve))
    }
  })
})
