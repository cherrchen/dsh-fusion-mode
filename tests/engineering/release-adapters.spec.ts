/**
 * Branch-exact tests of the real registry adapters. The transports are
 * scripted here — a synchronous fake returned inside an awaited call is
 * transparently compatible with the async seam — while the rehearsal
 * matrix drives the same code over real HTTP against Verdaccio and the
 * GitHub double.
 */
import { describe, expect, it } from 'vitest'
import {
  spawnNpmAsync,
  runNpmCli,
  fetchPackument,
  provenanceOf,
  extractProvenanceBundle,
  npmRegistryAdapter,
  githubReleasesAdapter,
} from '../../scripts/release-adapters.mjs'

const CONFIG = { registry: 'http://127.0.0.1:4873/', userconfig: '/tmp/x.npmrc' }

function scripted(handlers: Array<{ match: (args: string[]) => boolean; result: { status: number; stdout?: string; stderr?: string } }>) {
  const calls: string[][] = []
  const transport = (command: string, args: string[]) => {
    calls.push(args)
    const handler = handlers.find(candidate => candidate.match(args))
    if (handler === undefined) throw new Error(`unscripted npm invocation: ${args.join(' ')}`)
    return handler.result
  }
  return { transport, calls }
}

describe('spawnNpmAsync', () => {
  it('resolves the captured output of a real command', async () => {
    const result = await spawnNpmAsync(process.execPath, ['-e', 'process.stdout.write("out");process.stderr.write("err")'], {})
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('out')
    expect(result.stderr).toBe('err')
  })

  it('rejects when the command cannot be spawned', async () => {
    await expect(spawnNpmAsync('definitely-not-a-real-binary-xyz', [], {})).rejects.toThrow()
  })

  it('survives inherited stdio with empty captures', async () => {
    const result = await spawnNpmAsync(process.execPath, ['-e', ''], { stdio: 'ignore' })
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('')
  })
})

describe('runNpmCli', () => {
  it('returns normalized output fields', async () => {
    const result = await runNpmCli(['view'], {}, async () => ({ status: 0, stdout: 'a', stderr: 'b' }))
    expect(result).toEqual({ status: 0, stdout: 'a', stderr: 'b' })
  })

  it('tolerates missing output fields', async () => {
    const result = await runNpmCli(['view'], {}, async () => ({ status: 1 }))
    expect(result.stdout).toBe('')
    expect(result.stderr).toBe('')
  })
})

describe('fetchPackument', () => {
  it('returns the parsed document when present', async () => {
    const { transport, calls } = scripted([
      { match: args => args[0] === 'view', result: { status: 0, stdout: '{"versions":["0.0.1"]}' } },
    ])
    const result = await fetchPackument('pkg', CONFIG, transport as never)
    expect(result.status).toBe('present')
    expect((result as never as { document: { versions: string[] } }).document.versions).toEqual(['0.0.1'])
    expect(calls[0]).toContain('--userconfig')
    expect(calls[0]).toContain('/tmp/x.npmrc')
  })

  it('omits the userconfig flag when unconfigured', async () => {
    const { transport, calls } = scripted([
      { match: () => true, result: { status: 0, stdout: '{}' } },
    ])
    await fetchPackument('pkg', { registry: 'http://x' }, transport as never)
    expect(calls[0]).not.toContain('--userconfig')
  })

  it('classifies E404 output as package-absent', async () => {
    const { transport } = scripted([
      { match: () => true, result: { status: 1, stderr: 'npm error code E404' } },
    ])
    const result = await fetchPackument('pkg', CONFIG, transport as never)
    expect(result.status).toBe('package-absent')
  })

  it('throws on non-404 failures with the output trimmed', async () => {
    const { transport } = scripted([
      { match: () => true, result: { status: 1, stderr: `  ${'x'.repeat(400)}  ` } },
    ])
    await expect(fetchPackument('pkg', CONFIG, transport as never)).rejects.toThrow('npm view pkg failed (exit 1)')
  })
})

describe('provenanceOf', () => {
  it('returns undefined when no provenance fields exist at all', () => {
    expect(provenanceOf({})).toBeUndefined()
  })

  it('extracts the trusted publisher, signatures and attestation predicate', () => {
    const result = provenanceOf({
      '_npmUser.trustedPublisher': { id: 'github' },
      'dist.signatures': [{ keyid: 'x' }],
      'dist.attestations': { provenance: { predicateType: 'https://slsa.dev/provenance/v1' } },
    })
    expect(result?.trustedPublisher).toBe('github')
    expect(result?.signaturesPresent).toBe(true)
    expect(result?.attestationsPredicate).toBe('https://slsa.dev/provenance/v1')
    expect(result?.workflowRepository).toBeUndefined()
  })

  it('reports absent signatures honestly', () => {
    const result = provenanceOf({ 'dist.signatures': 'not-an-array' })
    expect(result?.signaturesPresent).toBe(false)
  })

  it('tolerates partial structures', () => {
    const result = provenanceOf({ '_npmUser.trustedPublisher': null })
    expect(result?.trustedPublisher).toBeUndefined()
    expect(result?.attestationsPredicate).toBeUndefined()
  })
})

describe('npmRegistryAdapter', () => {
  const packumentWith = (version: string) => ({ status: 0, stdout: JSON.stringify({ versions: [version] }) })

  it('reports package-absent when the packument is absent', async () => {
    const { transport } = scripted([
      { match: args => args[1] === 'pkg', result: { status: 1, stderr: 'E404' } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    expect(await adapter.viewVersion('pkg', '0.0.1')).toEqual({ status: 'package-absent' })
  })

  it('reports version-absent when the version is not in the packument', async () => {
    const { transport } = scripted([
      { match: () => true, result: packumentWith('9.9.9') },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    expect(await adapter.viewVersion('pkg', '0.0.1')).toEqual({ status: 'version-absent' })
  })

  it('treats a missing versions array as version-absent', async () => {
    const { transport } = scripted([
      { match: () => true, result: { status: 0, stdout: '{}' } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    expect(await adapter.viewVersion('pkg', '0.0.1')).toEqual({ status: 'version-absent' })
  })

  it('returns integrity, tarball url and provenance for a present version', async () => {
    const { transport, calls } = scripted([
      { match: args => args[1] === 'pkg', result: packumentWith('0.0.1') },
      {
        match: args => args[1] === 'pkg@0.0.1',
        result: { status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-x', 'dist.tarball': 'http://t', '_npmUser.trustedPublisher': { id: 'github' } }) },
      },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    const view = await adapter.viewVersion('pkg', '0.0.1')
    expect(view).toMatchObject({ status: 'present', integrity: 'sha512-x', tarballUrl: 'http://t' })
    expect((view as never as { provenance: { trustedPublisher: string } }).provenance.trustedPublisher).toBe('github')
    expect(calls[1]).toContain('--userconfig')
  })

  it('omits the userconfig flag on the version query when unconfigured', async () => {
    const { transport, calls } = scripted([
      { match: args => args[1] === 'pkg', result: packumentWith('0.0.1') },
      { match: () => true, result: { status: 0, stdout: '{}' } },
    ])
    const adapter = npmRegistryAdapter({ registry: 'http://x' }, { spawn: transport as never })
    await adapter.viewVersion('pkg', '0.0.1')
    expect(calls[1]).not.toContain('--userconfig')
  })

  it('throws when the version metadata query fails', async () => {
    const { transport } = scripted([
      { match: args => args[1] === 'pkg', result: packumentWith('0.0.1') },
      { match: args => args[1] === 'pkg@0.0.1', result: { status: 1, stderr: 'boom' } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    await expect(adapter.viewVersion('pkg', '0.0.1')).rejects.toThrow('npm view pkg@0.0.1 dist failed')
  })

  it('downloads tarball bytes through fetch', async () => {
    const adapter = npmRegistryAdapter(CONFIG, {
      fetch: async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
    } as never)
    const bytes = await adapter.download('http://x/t.tgz')
    expect([...bytes]).toEqual([1, 2, 3])
  })

  it('throws on failed downloads', async () => {
    const adapter = npmRegistryAdapter(CONFIG, {
      fetch: async () => new Response('nope', { status: 404 }),
    } as never)
    await expect(adapter.download('http://x/t.tgz')).rejects.toThrow('HTTP 404')
  })

  it('reports a clean publish as published', async () => {
    const { transport, calls } = scripted([
      { match: args => args[0] === 'publish', result: { status: 0, stdout: 'ok' } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    expect(await adapter.publish('/tmp/x.tgz')).toEqual({ status: 'published' })
    expect(calls[0]).toContain('/tmp/x.tgz')
    expect(calls[0]).toContain('--userconfig')
  })

  it('omits the userconfig flag on publish when unconfigured', async () => {
    const { transport, calls } = scripted([
      { match: () => true, result: { status: 0, stdout: 'ok' } },
    ])
    const adapter = npmRegistryAdapter({ registry: 'http://x' }, { spawn: transport as never })
    await adapter.publish('/tmp/x.tgz')
    expect(calls[0]).not.toContain('--userconfig')
  })

  it('classifies the duplicate-publish shapes as conflict-409, never as failure', async () => {
    for (const stderr of ['npm error code EPUBLISHCONFLICT', 'cannot publish over previously published versions', '409 Conflict']) {
      const { transport } = scripted([
        { match: () => true, result: { status: 1, stderr } },
      ])
      const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
      expect(await adapter.publish('/tmp/x.tgz')).toEqual({ status: 'conflict-409' })
    }
  })

  it('throws on publish failures that are not duplicates', async () => {
    const { transport } = scripted([
      { match: () => true, result: { status: 1, stderr: 'ECONNRESET socket' } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    await expect(adapter.publish('/tmp/x.tgz')).rejects.toThrow('npm publish failed (exit 1)')
  })
})

describe('githubReleasesAdapter', () => {
  const CONFIG_GH = { repository: 'o/r', apiBase: 'http://api', uploadBase: 'http://up', token: 't' }

  function scriptedFetch(handlers: Array<{ match: (url: string, init: RequestInit) => boolean; response: () => Response }>) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const fetchImpl = async (url: string | URL, init: RequestInit) => {
      calls.push({ url: String(url), init })
      const handler = handlers.find(candidate => candidate.match(String(url), init))
      if (handler === undefined) throw new Error(`unscripted fetch: ${String(url)}`)
      return handler.response()
    }
    return { fetchImpl, calls }
  }

  const releaseJson = (overrides: Record<string, unknown> = {}) => ({ id: 7, draft: true, assets: [], ...overrides })

  it('maps a release found by tag through the authenticated list endpoint', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: url => url.includes('/releases?per_page=100&page=1'), response: () => new Response(JSON.stringify([releaseJson({ tag_name: 'v1', assets: [{ id: 3, name: 'a', state: 'uploaded', digest: 'sha256:x' }] })]), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    const release = await adapter.getRelease('v1')
    expect(release).toMatchObject({ id: '7', draft: true, tagName: 'v1' })
    expect(release?.assets[0]).toEqual({ id: '3', name: 'a', state: 'uploaded', digest: 'sha256:x' })
  })

  it('returns null when the list ends without a matching tag', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response('[]', { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    expect(await adapter.getRelease('v1')).toBeNull()
  })

  it('walks past a full page of other releases to find the tag', async () => {
    const page = (tag?: string, count = 100) => Array.from({ length: count }, (_, index) => ({ id: index + 1, draft: true, tag_name: index === count - 1 && tag !== undefined ? tag : `other-${String(index)}`, assets: [] }))
    const { fetchImpl, calls } = scriptedFetch([
      { match: url => url.endsWith('page=1'), response: () => new Response(JSON.stringify(page()), { status: 200 }) },
      { match: url => url.endsWith('page=2'), response: () => new Response(JSON.stringify(page('v1', 3)), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    const release = await adapter.getRelease('v1')
    expect(release?.id).toBe('3')
    expect(calls).toHaveLength(2)
  })

  it('refuses a non-array list response and an exhausted page budget', async () => {
    const nonArray = scriptedFetch([
      { match: () => true, response: () => new Response('{}', { status: 200 }) },
    ])
    await expect(githubReleasesAdapter(CONFIG_GH, { fetch: nonArray.fetchImpl as never }).getRelease('v1')).rejects.toThrow('did not return an array')
    const fullPage = JSON.stringify(Array.from({ length: 100 }, (_, index) => ({ id: index, tag_name: `other-${String(index)}`, assets: [] })))
    const exhausted = scriptedFetch([
      { match: () => true, response: () => new Response(fullPage, { status: 200 }) },
    ])
    await expect(githubReleasesAdapter(CONFIG_GH, { fetch: exhausted.fetchImpl as never }).getRelease('v1')).rejects.toThrow('exceeded 5 pages')
  })

  it('throws on lookup failures with the server message', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response('server exploded', { status: 500 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await expect(adapter.getRelease('v1')).rejects.toThrow('HTTP 500')
  })

  it('creates a draft release with the authorization headers', async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { match: (url, init) => init.method === 'POST', response: () => new Response(JSON.stringify(releaseJson()), { status: 201 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    const release = await adapter.createRelease({ tag: 'v1', commit: 'abc', draft: true, body: 'notes' })
    expect(release.id).toBe('7')
    const body = JSON.parse(String(calls[0].init.body))
    expect(body).toMatchObject({ tag_name: 'v1', target_commitish: 'abc', draft: true, prerelease: false })
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer t')
  })

  it('creates a non-draft release when asked', async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { match: () => true, response: () => new Response(JSON.stringify(releaseJson({ draft: false })), { status: 201 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await adapter.createRelease({ tag: 'v1', commit: 'abc' })
    const body = JSON.parse(String(calls[0].init.body))
    expect(body.draft).toBe(false)
    expect(body.body).toBe('')
  })

  it('handles releases without an assets array', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response(JSON.stringify([{ id: 7, draft: true, tag_name: 'v1' }]), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    const release = await adapter.getRelease('v1')
    expect(release?.assets).toEqual([])
  })

  it('keeps a missing asset digest undefined', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response(JSON.stringify([releaseJson({ tag_name: 'v1', assets: [{ id: 3, name: 'a', state: 'uploaded' }] })]), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    const release = await adapter.getRelease('v1')
    expect(release?.assets[0].digest).toBeUndefined()
  })

  it('deletes the named asset by resolving it inside the release', async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { match: (url, init) => init.method === undefined || init.method === 'GET', response: () => new Response(JSON.stringify(releaseJson({ assets: [{ id: 3, name: 'a', state: 'uploaded' }] })), { status: 200 }) },
      { match: (url, init) => init.method === 'DELETE', response: () => new Response(null, { status: 204 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await adapter.deleteAsset('7', 'a')
    expect(calls[1].url).toBe('http://api/repos/o/r/releases/assets/3')
  })

  it('throws when the asset to delete does not exist', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response(JSON.stringify(releaseJson()), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await expect(adapter.deleteAsset('7', 'missing')).rejects.toThrow('carries no asset missing')
  })

  it('uploads asset bytes to the upload host, not the api host', async () => {
    const { writeFileSync } = await import('node:fs')
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'adapter-upload-'))
    const file = join(dir, 'x.tgz')
    writeFileSync(file, 'bytes')
    const { fetchImpl, calls } = scriptedFetch([
      { match: () => true, response: () => new Response('{}', { status: 201 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await adapter.uploadAsset('7', file, 'x.tgz')
    expect(calls[0].url).toBe('http://up/repos/o/r/releases/7/assets?name=x.tgz')
    expect((calls[0].init.headers as Record<string, string>)['content-type']).toBe('application/octet-stream')
  })

  it('throws on failed uploads', async () => {
    const { writeFileSync, mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const file = join(mkdtempSync(join(tmpdir(), 'adapter-upload-')), 'x.tgz')
    writeFileSync(file, 'bytes')
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response('bad', { status: 422 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await expect(adapter.uploadAsset('7', file, 'x')).rejects.toThrow('HTTP 422')
  })

  it('publishes the release with a draft:false patch', async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { match: () => true, response: () => new Response(JSON.stringify(releaseJson({ draft: false })), { status: 200 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await adapter.publishRelease('7')
    expect(calls[0].init.method).toBe('PATCH')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ draft: false })
  })

  it('fails loudly when deleting an asset or publishing a missing release (404)', async () => {
    const { fetchImpl } = scriptedFetch([
      { match: () => true, response: () => new Response('{}', { status: 404 }) },
    ])
    const adapter = githubReleasesAdapter(CONFIG_GH, { fetch: fetchImpl as never })
    await expect(adapter.deleteAsset('9', 'x')).rejects.toThrow('github release 9 does not exist')
    await expect(adapter.publishRelease('9')).rejects.toThrow('github release 9 does not exist')
  })
})

describe('deleteAsset with degraded release bodies', () => {
  it('treats a release body without an assets array as carrying nothing', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ id: 7, draft: true }), { status: 200 })
    const adapter = githubReleasesAdapter({ repository: 'o/r', apiBase: 'http://api', uploadBase: 'http://up', token: 't' }, { fetch: fetchImpl as never })
    await expect(adapter.deleteAsset('7', 'x')).rejects.toThrow('carries no asset x')
  })
})

/** Build the sigstore bundle shape the real registry serves, with the in-toto statement as the DSSE payload. */
function bundleFixture(statement: unknown, predicateType = 'https://slsa.dev/provenance/v1') {
  return {
    attestations: [
      {
        predicateType,
        bundle: {
          dsseEnvelope: {
            payload: Buffer.from(JSON.stringify(statement), 'utf8').toString('base64'),
          },
        },
      },
    ],
  }
}

function slsaStatement(overrides: Record<string, unknown> = {}) {
  return {
    subject: [{ name: 'pkg:npm/dsh-fusion-preset@0.0.1', digest: { sha512: 'ab12' } }],
    predicate: {
      buildDefinition: {
        externalParameters: {
          workflow: {
            repository: 'https://github.com/cherrchen/dsh-fusion-preset',
            path: '.github/workflows/release.yml',
            ref: 'refs/tags/v0.0.1',
          },
        },
        resolvedDependencies: [
          { uri: 'git+https://github.com/cherrchen/dsh-fusion-preset@refs/tags/v0.0.1', digest: { gitCommit: 'commitsha' } },
        ],
      },
    },
    ...overrides,
  }
}

describe('extractProvenanceBundle', () => {
  it('extracts the deep oracle facts from the probe-verified bundle structure', () => {
    const facts = extractProvenanceBundle(bundleFixture(slsaStatement()))
    expect(facts).toEqual({
      subjectSha512: 'ab12',
      workflowRepository: 'https://github.com/cherrchen/dsh-fusion-preset',
      workflowPath: '.github/workflows/release.yml',
      workflowRef: 'refs/tags/v0.0.1',
      gitCommit: 'commitsha',
    })
  })

  it('returns empty facts when the attestations array is absent or carries no slsa provenance', () => {
    expect(extractProvenanceBundle({})).toEqual({})
    expect(extractProvenanceBundle(null)).toEqual({})
    expect(extractProvenanceBundle({ attestations: 'nope' })).toEqual({})
    expect(extractProvenanceBundle(bundleFixture(slsaStatement(), 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1'))).toEqual({})
  })

  it('returns empty facts when the dsse payload is structurally absent', () => {
    expect(extractProvenanceBundle({ attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: {} }] })).toEqual({})
    expect(extractProvenanceBundle({ attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: 42 } } }] })).toEqual({})
  })

  it('leaves unverifiable fields undefined rather than inventing them', () => {
    const facts = extractProvenanceBundle(bundleFixture({ predicate: {} }))
    expect(facts.subjectSha512).toBeUndefined()
    expect(facts.workflowRepository).toBeUndefined()
    expect(facts.gitCommit).toBeUndefined()
  })

  it('throws on a payload that is not JSON — a malformed registry bundle is a classification anomaly', () => {
    const malformed = {
      attestations: [
        { predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: Buffer.from('not json').toString('base64') } } },
      ],
    }
    expect(() => extractProvenanceBundle(malformed)).toThrow()
  })
})

describe('viewVersion deep oracle wiring', () => {
  const deepMeta = {
    'dist.integrity': 'sha512-x',
    'dist.tarball': 'http://t',
    '_npmUser.trustedPublisher': { id: 'github' },
    'dist.signatures': [{ keyid: 'k' }],
    'dist.attestations': { url: 'http://registry.test/-/attestations/pkg@0.0.1', provenance: { predicateType: 'https://slsa.dev/provenance/v1' } },
  }

  function scriptedDeep(fetchResult: (url: string) => Promise<Response>) {
    const { transport } = scripted([
      { match: args => args[1] === 'pkg', result: { status: 0, stdout: JSON.stringify({ versions: ['0.0.1'], 'dist-tags': { latest: '0.0.1' } }) } },
      { match: args => args[1] === 'pkg@0.0.1', result: { status: 0, stdout: JSON.stringify(deepMeta) } },
    ])
    return { transport, fetchImpl: fetchResult }
  }

  it('fetches the attestation bundle and merges the deep facts into provenance', async () => {
    const { transport, fetchImpl } = scriptedDeep(async () => new Response(JSON.stringify(bundleFixture(slsaStatement())), { status: 200 }))
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never, fetch: fetchImpl as never })
    const view = await adapter.viewVersion('pkg', '0.0.1')
    expect((view as never as { distTagLatest: string }).distTagLatest).toBe('0.0.1')
    const provenance = (view as never as { provenance: Record<string, unknown> }).provenance
    expect(provenance.subjectSha512).toBe('ab12')
    expect(provenance.workflowPath).toBe('.github/workflows/release.yml')
    expect(provenance.gitCommit).toBe('commitsha')
    expect(provenance.attestationsUrl).toBeUndefined()
  })

  it('throws when the attestation fetch fails — the read-back never degrades silently', async () => {
    const { transport, fetchImpl } = scriptedDeep(async () => new Response('nope', { status: 500 }))
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never, fetch: fetchImpl as never })
    await expect(adapter.viewVersion('pkg', '0.0.1')).rejects.toThrow('attestations fetch failed with HTTP 500')
  })

  it('reports undefined distTagLatest when the packument carries no dist-tags', async () => {
    const { transport } = scripted([
      { match: args => args[1] === 'pkg', result: { status: 0, stdout: JSON.stringify({ versions: ['0.0.1'] }) } },
      { match: args => args[1] === 'pkg@0.0.1', result: { status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-x' }) } },
    ])
    const adapter = npmRegistryAdapter(CONFIG, { spawn: transport as never })
    const view = await adapter.viewVersion('pkg', '0.0.1')
    expect((view as never as { distTagLatest: unknown }).distTagLatest).toBeUndefined()
  })
})
