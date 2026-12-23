/**
 * release-adapters — the real npm registry and GitHub release
 * implementations of the orchestrator's adapter interfaces.
 *
 * The npm adapter treats the CLI as the transport layer and the packument
 * as the oracle: one `npm view` of the whole package document answers
 * package-absent / version-absent / present deterministically, and the
 * tarball bytes themselves answer exactness — never a success/failure
 * boolean. The GitHub adapter is a thin honest REST client: no retry
 * policy of its own (the orchestrator owns bounded retries), no swallowing
 * of server truth, and the upload host kept separate because GitHub
 * uploads never go to the API host.
 *
 * Both adapters take their transport seams (spawn, fetch) as injectable
 * dependencies — the unit tests drive them through scripted transports
 * (a synchronous fake returned from an awaited call is transparently
 * compatible), while the Verdaccio and GitHub-double rehearsals drive the
 * same code over real HTTP. The real npm transport is asynchronous because
 * the fault-injection proxy lives inside the rehearsing process: a blocking
 * spawn would freeze the event loop that serves the proxy's sockets.
 *
 * @module scripts/release-adapters
 */

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * The default npm CLI transport: an async spawn mirroring the spawnSync
 * result shape ({status, stdout, stderr}). It must be async — the fault
 * injection proxy and the registry doubles live in the rehearsing process,
 * and a synchronous spawn would freeze the event loop that serves them.
 */
export function spawnNpmAsync(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', chunk => { stdout += chunk.toString() })
    child.stderr?.on('data', chunk => { stderr += chunk.toString() })
    child.on('error', reject)
    child.on('close', code => resolve({ status: code, stdout, stderr }))
  })
}

/**
 * Run one npm CLI invocation and capture everything. The CLI speaks its
 * errors in structured ways — E404 for absent, EPUBLISHCONFLICT/409 for
 * already-published — and this adapter surfaces them as classification
 * facts, never as exceptions.
 */
export async function runNpmCli(args, options, transport = spawnNpmAsync) {
  const result = await transport('npm', args, { ...options })
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

/** The package document of one package as npm sees it, or a typed absence. */
export async function fetchPackument(packageName, config, transport = spawnNpmAsync) {
  const args = ['view', packageName, '--json', '--registry', config.registry]
  if (config.userconfig !== undefined) args.push('--userconfig', config.userconfig)
  const result = await runNpmCli(args, config.spawnOptions ?? {}, transport)
  if (result.status !== 0) {
    const output = `${result.stdout}\n${result.stderr}`
    if (output.includes('E404')) return { status: 'package-absent' }
    throw new Error(`npm view ${packageName} failed (exit ${String(result.status)}): ${output.trim().slice(0, 300)}`)
  }
  const document = JSON.parse(result.stdout)
  return { status: 'present', document }
}

/**
 * Extract the provenance structure the read-back oracle verifies, from the
 * fields `npm view` provably exposes (probe-verified against the real
 * registry): the trusted publisher identity, the signatures array and the
 * attestations predicate type. The workflow repository/ref live inside the
 * sigstore bundle behind the attestations URL — that deep extraction is
 * pipeline-wiring scope, so the fields stay absent here and the oracle's
 * verification of them simply does not engage yet.
 */
export function provenanceOf(fields) {
  const publisher = fields['_npmUser.trustedPublisher']
  const signatures = fields['dist.signatures']
  const attestations = fields['dist.attestations']
  if (publisher === undefined && signatures === undefined && attestations === undefined) return undefined
  return {
    trustedPublisher: publisher?.id,
    signaturesPresent: Array.isArray(signatures) && signatures.length > 0,
    attestationsPredicate: attestations?.provenance?.predicateType,
    attestationsUrl: attestations?.url,
  }
}

/**
 * The deep trusted-publishing facts inside one sigstore attestation bundle,
 * probe-verified against the real registry: the SLSA v1 provenance payload
 * carries the artifact subject digest and the GitHub workflow identity in
 * `buildDefinition.externalParameters.workflow` plus the commit in
 * `resolvedDependencies[0].digest.gitCommit`. Anything structurally absent
 * stays undefined — absence is the assessor's finding, not the extractor's
 * invention. Malformed JSON inside the envelope throws: a bundle the
 * registry serves but nobody can read is a classification-level anomaly.
 */
export function extractProvenanceBundle(bundle) {
  const attestations = bundle?.attestations
  if (!Array.isArray(attestations)) return {}
  const provenance = attestations.find(attestation => attestation?.predicateType === 'https://slsa.dev/provenance/v1')
  if (provenance === undefined) return {}
  const envelope = provenance.bundle?.dsseEnvelope
  if (typeof envelope?.payload !== 'string') return {}
  const statement = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8'))
  const workflow = statement?.predicate?.buildDefinition?.externalParameters?.workflow
  const dependencies = statement?.predicate?.buildDefinition?.resolvedDependencies
  const subjects = statement?.subject
  return {
    subjectSha512: Array.isArray(subjects) ? subjects[0]?.digest?.sha512 : undefined,
    workflowRepository: workflow?.repository,
    workflowPath: workflow?.path,
    workflowRef: workflow?.ref,
    gitCommit: Array.isArray(dependencies) ? dependencies[0]?.digest?.gitCommit : undefined,
  }
}

/**
 * The npm registry adapter of the orchestrator contract. `config` carries
 * the registry URL and the npmrc path the CLI authenticates with.
 */
export function npmRegistryAdapter(config, transport = {}) {
  const npmTransport = transport.spawn ?? spawnNpmAsync
  const fetchImpl = transport.fetch ?? fetch
  return {
    async viewVersion(packageName, version) {
      const packument = await fetchPackument(packageName, config, npmTransport)
      if (packument.status === 'package-absent') return { status: 'package-absent' }
      const document = packument.document
      const versions = document.versions ?? []
      if (!versions.includes(version)) return { status: 'version-absent' }
      const args = ['view', `${packageName}@${version}`, 'dist.integrity', 'dist.tarball', '_npmUser.trustedPublisher', 'dist.signatures', 'dist.attestations', '--json', '--registry', config.registry]
      if (config.userconfig !== undefined) args.push('--userconfig', config.userconfig)
      const meta = await runNpmCli(args, config.spawnOptions ?? {}, npmTransport)
      if (meta.status !== 0) throw new Error(`npm view ${packageName}@${version} dist failed: ${meta.stderr.trim().slice(0, 200)}`)
      const fields = JSON.parse(meta.stdout)
      const provenance = provenanceOf(fields)
      // The deep oracle: npmjs serves the sigstore attestation bundle at the
      // URL inside dist.attestations. Fetching it is part of the read-back —
      // a bundle that cannot be fetched or parsed throws into the bounded
      // classification retry, never silently degrading the verification.
      if (provenance?.attestationsUrl !== undefined) {
        const response = await fetchImpl(provenance.attestationsUrl)
        if (!response.ok) throw new Error(`attestations fetch failed with HTTP ${String(response.status)}`)
        Object.assign(provenance, extractProvenanceBundle(await response.json()))
        delete provenance.attestationsUrl
      }
      return {
        status: 'present',
        integrity: fields['dist.integrity'],
        tarballUrl: fields['dist.tarball'],
        distTagLatest: document['dist-tags']?.latest,
        provenance,
      }
    },
    async download(url) {
      const response = await fetchImpl(url)
      if (!response.ok) throw new Error(`tarball download failed with HTTP ${String(response.status)}`)
      return Buffer.from(await response.arrayBuffer())
    },
    async publish(tarballPath) {
      const args = ['publish', tarballPath, '--registry', config.registry]
      if (config.userconfig !== undefined) args.push('--userconfig', config.userconfig)
      const result = await runNpmCli(args, config.spawnOptions ?? {}, npmTransport)
      if (result.status === 0) return { status: 'published' }
      const output = `${result.stdout}\n${result.stderr}`
      if (output.includes('409') || output.includes('EPUBLISHCONFLICT') || output.includes('cannot publish over')) {
        return { status: 'conflict-409' }
      }
      throw new Error(`npm publish failed (exit ${String(result.status)}): ${output.trim().slice(0, 300)}`)
    },
  }
}

/**
 * The GitHub releases adapter of the orchestrator contract. `config`
 * carries the owner/repo, the API base, the upload base and the token.
 * Every call is one honest HTTP request; failures throw and the
 * orchestrator's bounded classification retries decide what they mean.
 */
export function githubReleasesAdapter(config, transport = {}) {
  const fetchImpl = transport.fetch ?? fetch
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${config.token}`,
    'x-github-api-version': '2022-11-28',
  }
  const api = async (method, path, body) => {
    const response = await fetchImpl(`${config.apiBase}${path}`, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 404) return { status: 404, body: null }
    const text = await response.text()
    if (!response.ok) {
      throw new Error(`github ${method} ${path} failed with HTTP ${String(response.status)}: ${text.slice(0, 200)}`)
    }
    // 204 deletions and other empty-body successes carry no JSON at all.
    return { status: response.status, body: text === '' ? null : JSON.parse(text) }
  }
  const mapRelease = release => ({
    id: String(release.id),
    draft: release.draft,
    tagName: release.tag_name,
    assets: (release.assets ?? []).map(asset => ({
      id: String(asset.id),
      name: asset.name,
      state: asset.state,
      digest: asset.digest ?? undefined,
    })),
  })
  const releaseListPerPage = 100
  const releaseListMaxPages = 5
  return {
    async getRelease(tag) {
      // GitHub's /releases/tags/{tag} endpoint only resolves published
      // releases (drafts answer 404). The authenticated list endpoint
      // returns drafts too, so reconciliation walks it page by page.
      for (let page = 1; page <= releaseListMaxPages; page += 1) {
        const result = await api('GET', `/repos/${config.repository}/releases?per_page=${String(releaseListPerPage)}&page=${String(page)}`)
        if (!Array.isArray(result.body)) throw new Error(`github release list for ${tag} did not return an array`)
        const match = result.body.find(candidate => candidate.tag_name === tag)
        if (match !== undefined) return mapRelease(match)
        if (result.body.length < releaseListPerPage) return null
      }
      throw new Error(`github release lookup for ${tag} exceeded ${String(releaseListMaxPages)} pages of ${String(releaseListPerPage)} results`)
    },
    async createRelease(input) {
      const result = await api('POST', `/repos/${config.repository}/releases`, {
        tag_name: input.tag,
        target_commitish: input.commit,
        name: input.tag,
        body: input.body ?? '',
        draft: input.draft === true,
        prerelease: false,
      })
      return mapRelease(result.body)
    },
    async deleteAsset(releaseId, name) {
      const release = await api('GET', `/repos/${config.repository}/releases/${releaseId}`)
      if (release.status === 404) throw new Error(`github release ${releaseId} does not exist`)
      const asset = (release.body.assets ?? []).find(candidate => candidate.name === name)
      if (asset === undefined) throw new Error(`release ${releaseId} carries no asset ${name}`)
      await api('DELETE', `/repos/${config.repository}/releases/assets/${String(asset.id)}`)
    },
    async uploadAsset(releaseId, path, name) {
      const bytes = readFileSync(path)
      const response = await fetchImpl(`${config.uploadBase}/repos/${config.repository}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: bytes,
      })
      if (!response.ok) {
        const text = await response.text()
        throw new Error(`github asset upload failed with HTTP ${String(response.status)}: ${text.slice(0, 200)}`)
      }
    },
    async publishRelease(releaseId) {
      const result = await api('PATCH', `/repos/${config.repository}/releases/${releaseId}`, { draft: false })
      if (result.status === 404) throw new Error(`github release ${releaseId} does not exist`)
    },
  }
}
