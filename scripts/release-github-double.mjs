/**
 * release-github-double — the in-process GitHub Releases API double.
 *
 * Evidence level E2, honestly labeled: the client side is the real HTTP
 * adapter speaking real REST, but the server semantics are implemented
 * here — this is not GitHub and must never be cited as GitHub behavior.
 * What it does implement faithfully is the contract surface the recovery
 * state machine depends on: authenticated release listing that includes
 * drafts (real pagination), the /releases/tags/{tag} endpoint answering 404
 * for drafts exactly like GitHub's published-release-only contract, draft
 * creation, asset upload with sha256 digest computation over the actual
 * bytes, starter-state simulation for killed-upload recovery, asset
 * deletion, and the draft-to-published transition after which the double
 * itself enforces nothing — immutability is the orchestrator's policy,
 * not the platform's (RDR-04), so the double deliberately allows what
 * GitHub would allow.
 *
 * @module scripts/release-github-double
 */

import { createServer } from 'node:http'
import { createHash } from 'node:crypto'

/** Parse one request body fully, binary-safe. */
export async function readBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/** The route table of the double, returning [status, object] tuples. */
export function routeRequest(state, method, segments, query, body) {
  const releasesIndex = segments.indexOf('releases')
  const tagsIndex = segments.indexOf('tags')
  const assetsIndex = segments.indexOf('assets')
  if (method === 'GET' && releasesIndex >= 0 && assetsIndex < 0 && tagsIndex < 0 && segments[releasesIndex + 1] === undefined) {
    const perPage = Number(query.get('per_page') ?? '30')
    const page = Math.max(1, Number(query.get('page') ?? '1'))
    const all = [...state.releases.values()].reverse()
    const start = (page - 1) * perPage
    return [200, all.slice(start, start + perPage).map(releaseView)]
  }
  if (method === 'GET' && tagsIndex >= 0 && releasesIndex >= 0) {
    const tag = decodeURIComponent(segments[tagsIndex + 1] ?? '')
    const release = [...state.releases.values()].find(candidate => candidate.tag === tag && candidate.draft === false)
    if (release === undefined) return [404, { message: 'Not Found' }]
    return [200, releaseView(release)]
  }
  if (method === 'POST' && releasesIndex >= 0 && assetsIndex < 0 && segments[releasesIndex + 1] === undefined) {
    const input = JSON.parse(body.toString('utf8'))
    const id = String(state.nextReleaseId++)
    const release = {
      id,
      tag: String(input.tag_name),
      commit: String(input.target_commitish ?? ''),
      draft: input.draft === true,
      body: String(input.body ?? ''),
      assets: [],
    }
    state.releases.set(id, release)
    return [201, releaseView(release)]
  }
  if (releasesIndex >= 0 && assetsIndex < 0) {
    const id = segments[releasesIndex + 1]
    const release = state.releases.get(id)
    if (release === undefined) return [404, { message: 'Not Found' }]
    if (method === 'GET') return [200, releaseView(release)]
    if (method === 'PATCH') {
      const input = JSON.parse(body.toString('utf8'))
      if (input.draft === false) release.draft = false
      return [200, releaseView(release)]
    }
  }
  if (assetsIndex >= 0 && method === 'DELETE') {
    const assetId = segments[assetsIndex + 1]
    for (const release of state.releases.values()) {
      const index = release.assets.findIndex(asset => asset.id === assetId)
      if (index >= 0) {
        release.assets.splice(index, 1)
        return [204, null]
      }
    }
    return [404, { message: 'Not Found' }]
  }
  if (assetsIndex >= 0 && method === 'POST') {
    const releaseId = segments[releasesIndex + 1]
    const release = state.releases.get(releaseId)
    if (release === undefined) return [404, { message: 'Not Found' }]
    const name = query.get('name') ?? 'asset'
    const digest = 'sha256:' + createHash('sha256').update(body).digest('hex')
    const asset = {
      id: String(state.nextAssetId++),
      name,
      state: state.starterUploads ? 'starter' : 'uploaded',
      digest,
      bytes: body,
    }
    release.assets.push(asset)
    const view = { ...publicAsset(asset) }
    // The bytes never leave the double — they exist so the control surface
    // can flip a starter asset into its final honest state.
    delete view.bytes
    return [201, view]
  }
  return [404, { message: 'Not Found' }]
}

function publicAsset(asset) {
  return { id: asset.id, name: asset.name, state: asset.state, digest: asset.digest, bytes: asset.bytes }
}

function releaseView(release) {
  return {
    id: Number(release.id),
    draft: release.draft,
    tag_name: release.tag,
    assets: release.assets.map(asset => {
      const view = publicAsset(asset)
      delete view.bytes
      return { ...view, id: Number(asset.id) }
    }),
  }
}

/**
 * Start the double on an ephemeral loopback port. The returned `control`
 * surface is how tests steer the semantics: `starterUploads` makes every
 * upload stick in starter until `finishStarterUploads()` flips it honest.
 */
export async function startGitHubDouble() {
  const state = { releases: new Map(), nextReleaseId: 1, nextAssetId: 1, starterUploads: false }
  const server = createServer((request, response) => {
    void (async () => {
      try {
        // node guarantees method and url on every valid HTTP request.
        const url = new URL(request.url, 'http://127.0.0.1')
        const segments = url.pathname.split('/').filter(segment => segment !== '')
        const body = await readBody(request)
        const [status, payload] = routeRequest(state, request.method, segments, url.searchParams, body)
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(payload === null ? '' : JSON.stringify(payload))
      } catch (error) {
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ message: String(error) }))
      }
    })()
  })
  await new Promise(resolvePromise => server.listen(0, '127.0.0.1', resolvePromise))
  const address = server.address()
  const base = `http://127.0.0.1:${String(address.port)}`
  return {
    base,
    state,
    server,
    control: {
      setStarterUploads(value) { state.starterUploads = value },
      finishStarterUploads() {
        state.starterUploads = false
        for (const release of state.releases.values()) {
          for (const asset of release.assets) {
            if (asset.state === 'starter') asset.state = 'uploaded'
          }
        }
      },
    },
    async stop() {
      await new Promise(resolvePromise => server.close(resolvePromise))
    },
  }
}
