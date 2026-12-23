/**
 * Tests of the in-process GitHub Releases API double. The double is driven
 * over real loopback HTTP here — the same wire surface the rehearsal matrix
 * exercises — because its value is exactly the honesty of its HTTP semantics.
 */
import { describe, expect, it } from 'vitest'
import { readBody, routeRequest, startGitHubDouble } from '../../scripts/release-github-double.mjs'

async function post(url: string, body: unknown, method = 'POST') {
  return fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function makeRelease(base: string, tag = 'v0.0.1') {
  const response = await post(`${base}/repos/o/r/releases`, { tag_name: tag, target_commitish: 'abc', draft: true, body: 'notes' })
  expect(response.status).toBe(201)
  return response.json()
}

describe('readBody', () => {
  it('concatenates a streamed request body binary-safe', async () => {
    const { Readable } = await import('node:stream')
    const stream = Readable.from([Buffer.from([0, 1]), Buffer.from([2, 255])])
    const body = await readBody(stream as never)
    expect([...body]).toEqual([0, 1, 2, 255])
  })
})

describe('routeRequest pure surface', () => {
  function state() {
    return { releases: new Map(), nextReleaseId: 1, nextAssetId: 1, starterUploads: false }
  }

  it('routes unknown paths to 404', () => {
    const [status] = routeRequest(state() as never, 'GET', ['wrong'], new URLSearchParams(), Buffer.alloc(0))
    expect(status).toBe(404)
  })

  it('creates releases with defaulted fields', () => {
    const fresh = state()
    const [status, body] = routeRequest(fresh as never, 'POST', ['repos', 'o', 'r', 'releases'], new URLSearchParams(), Buffer.from('{"tag_name":"v1"}'))
    expect(status).toBe(201)
    expect((body as never as { tag_name: string }).tag_name).toBe('v1')
    const release = [...fresh.releases.values()][0]
    expect(release.commit).toBe('')
    expect(release.body).toBe('')
    expect(release.draft).toBe(false)
  })

  it('returns 404 for tags that do not exist', () => {
    const [status] = routeRequest(state() as never, 'GET', ['repos', 'o', 'r', 'releases', 'tags', 'v9'], new URLSearchParams(), Buffer.alloc(0))
    expect(status).toBe(404)
  })

  it('returns 404 for release operations on unknown ids', () => {
    const [status] = routeRequest(state() as never, 'GET', ['repos', 'o', 'r', 'releases', '99'], new URLSearchParams(), Buffer.alloc(0))
    expect(status).toBe(404)
  })

  it('returns 404 for uploads to unknown releases', () => {
    const [status] = routeRequest(state() as never, 'POST', ['repos', 'o', 'r', 'releases', '99', 'assets'], new URLSearchParams('name=x'), Buffer.from('x'))
    expect(status).toBe(404)
  })

  it('returns 404 when deleting an asset that exists nowhere', () => {
    const [status] = routeRequest(state() as never, 'DELETE', ['repos', 'o', 'r', 'releases', 'assets', '77'], new URLSearchParams(), Buffer.alloc(0))
    expect(status).toBe(404)
  })
})

describe('startGitHubDouble over real HTTP', () => {
  it('serves the full release lifecycle and stops cleanly', async () => {
    const double = await startGitHubDouble()
    try {
      const created = await makeRelease(double.base)
      expect(created.id).toBe(1)
      expect(created.draft).toBe(true)

      // Real GitHub /releases/tags/{tag} only resolves published releases.
      const draftByTag = await fetch(`${double.base}/repos/o/r/releases/tags/v0.0.1`)
      expect(draftByTag.status).toBe(404)
      // The authenticated list endpoint includes drafts.
      const listed = await (await fetch(`${double.base}/repos/o/r/releases?per_page=10&page=1`)).json()
      expect(listed).toHaveLength(1)
      expect(listed[0].tag_name).toBe('v0.0.1')
      expect(listed[0].draft).toBe(true)

      const byId = await fetch(`${double.base}/repos/o/r/releases/1`)
      expect(byId.status).toBe(200)

      const upload = await post(`${double.base}/repos/o/r/releases/1/assets?name=x.tgz`, 'raw-bytes')
      expect(upload.status).toBe(201)
      const asset = await upload.json()
      expect(asset.state).toBe('uploaded')
      expect(asset.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
      expect(asset.bytes).toBeUndefined()

      const release = await (await fetch(`${double.base}/repos/o/r/releases/1`)).json()
      expect(release.assets).toHaveLength(1)
      expect(release.assets[0].digest).toBe(asset.digest)

      const publish = await post(`${double.base}/repos/o/r/releases/1`, { draft: false }, 'PATCH')
      expect(publish.status).toBe(200)
      expect((await publish.json()).draft).toBe(false)
      const byTag = await fetch(`${double.base}/repos/o/r/releases/tags/v0.0.1`)
      expect(byTag.status).toBe(200)
      expect((await byTag.json()).tag_name).toBe('v0.0.1')

      const deletion = await fetch(`${double.base}/repos/o/r/releases/assets/1`, { method: 'DELETE' })
      expect(deletion.status).toBe(204)
      const after = await (await fetch(`${double.base}/repos/o/r/releases/1`)).json()
      expect(after.assets).toHaveLength(0)
    } finally {
      await double.stop()
    }
  })

  it('uploads assets under a default name when the query is absent', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base)
      const upload = await post(`${double.base}/repos/o/r/releases/1/assets`, 'x')
      const asset = await upload.json()
      expect(asset.name).toBe('asset')
    } finally {
      await double.stop()
    }
  })

  it('simulates starter uploads and flips them honest on control command', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base)
      double.control.setStarterUploads(true)
      const upload = await post(`${double.base}/repos/o/r/releases/1/assets?name=x.tgz`, 'x')
      expect((await upload.json()).state).toBe('starter')
      double.control.finishStarterUploads()
      const release = await (await fetch(`${double.base}/repos/o/r/releases/1`)).json()
      expect(release.assets[0].state).toBe('uploaded')
    } finally {
      await double.stop()
    }
  })

  it('lists drafts newest-first with per_page/page slicing and defaults', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base, 'v1.0.0')
      await makeRelease(double.base, 'v2.0.0')
      await makeRelease(double.base, 'v3.0.0')
      const first = await (await fetch(`${double.base}/repos/o/r/releases?per_page=2&page=1`)).json()
      expect(first.map((release: { tag_name: string }) => release.tag_name)).toEqual(['v3.0.0', 'v2.0.0'])
      const second = await (await fetch(`${double.base}/repos/o/r/releases?per_page=2&page=2`)).json()
      expect(second.map((release: { tag_name: string }) => release.tag_name)).toEqual(['v1.0.0'])
      const defaults = await (await fetch(`${double.base}/repos/o/r/releases`)).json()
      expect(defaults).toHaveLength(3)
      const beyond = await (await fetch(`${double.base}/repos/o/r/releases?page=9&per_page=2`)).json()
      expect(beyond).toEqual([])
    } finally {
      await double.stop()
    }
  })

  it('answers malformed json bodies with a 500 carrying the parser message', async () => {
    const double = await startGitHubDouble()
    try {
      const response = await fetch(`${double.base}/repos/o/r/releases`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not json',
      })
      expect(response.status).toBe(500)
      const body = await response.json()
      expect(typeof body.message).toBe('string')
    } finally {
      await double.stop()
    }
  })

  it('honors draft true on creation and never mutates it on unrelated patches', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base, 'v9.9.9')
      const patch = await post(`${double.base}/repos/o/r/releases/1`, { body: 'edited' }, 'PATCH')
      expect((await patch.json()).draft).toBe(true)
    } finally {
      await double.stop()
    }
  })
})

describe('remaining route branches', () => {
  it('treats a tag path without a tag as an empty-tag lookup', async () => {
    const double = await startGitHubDouble()
    try {
      const response = await fetch(`${double.base}/repos/o/r/releases/tags`)
      expect(response.status).toBe(404)
    } finally {
      await double.stop()
    }
  })

  it('returns 404 for methods outside the release contract on a known release', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base)
      const response = await fetch(`${double.base}/repos/o/r/releases/1`, { method: 'DELETE' })
      expect(response.status).toBe(404)
    } finally {
      await double.stop()
    }
  })

  it('continues scanning when the asset lives in no release and answers 404', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base)
      await post(`${double.base}/repos/o/r/releases/1/assets?name=x.tgz`, 'x')
      const response = await fetch(`${double.base}/repos/o/r/releases/assets/999`, { method: 'DELETE' })
      expect(response.status).toBe(404)
    } finally {
      await double.stop()
    }
  })

  it('finishStarterUploads leaves already-uploaded assets untouched', async () => {
    const double = await startGitHubDouble()
    try {
      await makeRelease(double.base)
      await post(`${double.base}/repos/o/r/releases/1/assets?name=x.tgz`, 'x')
      // No starter assets at all — the flip is a no-op scan.
      double.control.finishStarterUploads()
      const release = await (await fetch(`${double.base}/repos/o/r/releases/1`)).json()
      expect(release.assets[0].state).toBe('uploaded')
    } finally {
      await double.stop()
    }
  })
})
