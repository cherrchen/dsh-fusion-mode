/**
 * Branch-exact tests of the release reconcile loop. The stateful fake
 * adapters play the registry and the release API honestly: bytes in, bytes
 * out, state transitions the remotes would really perform. The end-to-end
 * scenarios double as the unit-level rehearsal of the recovery matrix; the
 * Verdaccio/GitHub-double evidence of Phase 4 re-proves them against real
 * protocol peers.
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assessDistTag,
  assessProvenance,
  bindAction,
  classifyGitHub,
  classifyNpm,
  executeAction,
  orchestrate,
  preflight,
  sha256hex,
} from '../../scripts/release-orchestrator.mjs'

const scratches: string[] = []
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'orch-spec-'))
  scratches.push(dir)
  return dir
}
afterEach(() => {
  while (scratches.length > 0) rmSync(scratches.pop() as string, { recursive: true, force: true })
})

function sha512base64(bytes: Buffer) {
  return 'sha512-' + createHash('sha512').update(bytes).digest('base64')
}

/** Write the three release assets into a scratch dir and build the context. */
function assetContext(dir: string, overrides: Record<string, unknown> = {}) {
  const tarball = Buffer.from('the exact verified tarball bytes')
  const sbom = Buffer.from('{"sbom":true}\n')
  const receipt = Buffer.from('{"receipt":true}\n')
  const paths = {
    tgz: join(dir, 'dsh-fusion-preset-0.0.1.tgz'),
    sbom: join(dir, 'sbom.cyclonedx.json'),
    rc: join(dir, 'release-candidate.json'),
  }
  writeFileSync(paths.tgz, tarball)
  writeFileSync(paths.sbom, sbom)
  writeFileSync(paths.rc, receipt)
  const context = {
    packageName: 'dsh-fusion-preset',
    version: '0.0.1',
    tag: 'v0.0.1',
    commit: 'commitsha',
    repository: 'cherrchen/dsh-fusion-preset',
    workflowPath: '.github/workflows/release.yml',
    integrity: sha512base64(tarball),
    assets: [
      { name: 'dsh-fusion-preset-0.0.1.tgz', path: paths.tgz, sha256: sha256hex(tarball), primary: true },
      { name: 'sbom.cyclonedx.json', path: paths.sbom, sha256: sha256hex(sbom), primary: false },
      { name: 'release-candidate.json', path: paths.rc, sha256: sha256hex(receipt), primary: false },
    ],
    ...overrides,
  }
  return { context, tarballBytes: tarball, paths }
}

const noWait = { attempts: 3, wait: async () => {} }

/** A stateful fake npm registry speaking bytes, not scripts. */
function npmWorld(initial: { packageExists: boolean; bytes?: Buffer; provenance?: Record<string, unknown>; distTagLatest?: string }) {
  const world = {
    published: initial.bytes === undefined ? undefined as Buffer | undefined : initial.bytes,
    packageExists: initial.packageExists,
    provenance: initial.provenance as Record<string, unknown> | undefined,
    distTagLatest: initial.distTagLatest as string | undefined,
    calls: [] as unknown[][],
    publishStatus: 'published',
    async viewVersion(name: string, version: string) {
      world.calls.push(['viewVersion', name, version])
      if (!world.packageExists) return { status: 'package-absent' }
      if (world.published === undefined) return { status: 'version-absent' }
      return {
        status: 'present',
        integrity: sha512base64(world.published),
        tarballUrl: 'https://registry.test/dsh-fusion-preset/-/dsh-fusion-preset-0.0.1.tgz',
        provenance: world.provenance,
        // The fake writes latest on every publish exactly like a real
        // registry; scenarios override it to rehearse the divergence oracle.
        distTagLatest: world.distTagLatest ?? version,
      }
    },
    async download(url: string) {
      world.calls.push(['download', url])
      if (world.published === undefined) throw new Error('nothing published')
      return world.published
    },
    async publish(path: string) {
      world.calls.push(['publish', path])
      if (world.publishStatus === 'conflict-409') return { status: 'conflict-409' }
      const bytes = (await import('node:fs')).readFileSync(path)
      if (world.published !== undefined) return { status: 'conflict-409' }
      world.published = bytes
      return { status: 'published' }
    },
  }
  return world
}

interface FakeAsset { id: string; name: string; state: string; digest?: string }
interface FakeRelease { id: string; draft: boolean; assets: FakeAsset[] }

/** A stateful fake GitHub releases API with honest asset state transitions. */
function gitHubWorld(initial: FakeRelease | null = null) {
  const world = {
    release: initial,
    nextAssetId: 1,
    calls: [] as unknown[][],
    starterPollsLeft: 0,
    async getRelease(tag: string) {
      world.calls.push(['getRelease', tag])
      if (world.release !== null && world.starterPollsLeft > 0) {
        world.starterPollsLeft -= 1
        if (world.starterPollsLeft === 0) {
          for (const asset of world.release.assets) {
            if (asset.state === 'starter') asset.state = 'uploaded'
          }
        }
      }
      return world.release
    },
    async createRelease(input: Record<string, unknown>) {
      world.calls.push(['createRelease', input])
      world.release = { id: 'rel-1', draft: true, assets: [] }
      return world.release
    },
    async deleteAsset(releaseId: string, name: string) {
      world.calls.push(['deleteAsset', releaseId, name])
      if (world.release !== null) world.release.assets = world.release.assets.filter(asset => asset.name !== name)
    },
    async uploadAsset(releaseId: string, path: string, name: string) {
      world.calls.push(['uploadAsset', releaseId, name])
      const bytes = (await import('node:fs')).readFileSync(path)
      const asset: FakeAsset = {
        id: `asset-${world.nextAssetId++}`,
        name,
        state: world.starterPollsLeft > 0 ? 'starter' : 'uploaded',
        digest: 'sha256:' + sha256hex(bytes),
      }
      world.release?.assets.push(asset)
    },
    async publishRelease(id: string) {
      world.calls.push(['publishRelease', id])
      if (world.release !== null) world.release.draft = false
    },
  }
  return world
}

function harness(context: ReturnType<typeof assetContext>['context'], npm: ReturnType<typeof npmWorld>, github: ReturnType<typeof gitHubWorld>, extra: Record<string, unknown> = {}) {
  return orchestrate({
    context: { expectProvenance: false, ...context },
    adapters: { npm, github },
    retry: noWait,
    log: () => {},
    ...extra,
  } as never)
}

describe('preflight', () => {
  it('accepts a consistent context', () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    expect(preflight(context as never)).toEqual([])
  })

  it('rejects tag/commit/digest/primary inconsistencies before any remote read', () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    expect(preflight({ ...context, tag: 'v9.9.9' } as never)).toEqual(['tag v9.9.9 does not equal v0.0.1'])
    expect(preflight({ ...context, tagCommit: 'other' } as never)[0]).toContain('does not equal the tag commit')
    expect(preflight({ ...context, assets: context.assets.map(a => ({ ...a, sha256: '0'.repeat(64) })) } as never).some(line => line.includes('does not match the digest'))).toBe(true)
    expect(preflight({ ...context, assets: context.assets.map(a => ({ ...a, primary: false })) } as never).some(line => line.includes('exactly one primary'))).toBe(true)
    expect(preflight({ ...context, assets: [...context.assets, { ...context.assets[0], name: 'dupe.tgz' }] } as never).some(line => line.includes('exactly one primary'))).toBe(true)
    const missing = { ...context, assets: context.assets.map(a => ({ ...a, path: join(dir, 'nope-' + a.name) })) }
    const errors = preflight(missing as never)
    expect(errors.some(line => line.includes('cannot be read'))).toBe(true)
  })

  it('renders even a non-Error read failure as a clean message', () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const errors = preflight(context as never, (() => { throw new String('primitive read failure') }) as never)
    expect(errors.some(line => line.includes('primitive read failure'))).toBe(true)
  })
})

describe('classifyNpm', () => {
  const query = { packageName: 'x', version: '1.0.0', integrity: '', compressedSha256: '' }

  it('returns package-absent and version-absent without retrying', async () => {
    const absent = npmWorld({ packageExists: false })
    expect((await classifyNpm(absent, query, noWait)).kind).toBe('package-absent')
    expect(absent.calls.length).toBe(1)
    const noVersion = npmWorld({ packageExists: true })
    expect((await classifyNpm(noVersion, query, noWait)).kind).toBe('version-absent')
  })

  it('classifies exact bytes through metadata and download', async () => {
    const bytes = Buffer.from('real bytes')
    const world = npmWorld({ packageExists: true, bytes })
    const result = await classifyNpm(world, { ...query, integrity: sha512base64(bytes), compressedSha256: sha256hex(bytes) }, noWait)
    expect(result.kind).toBe('exact')
  })

  it('treats differing metadata or differing download bytes as mismatch without retrying', async () => {
    const bytes = Buffer.from('real bytes')
    const world = npmWorld({ packageExists: true, bytes })
    const meta = await classifyNpm(world, { ...query, integrity: 'sha512-wrong', compressedSha256: sha256hex(bytes) }, noWait)
    expect(meta.kind).toBe('mismatch')
    expect(world.calls.filter(call => call[0] === 'download').length).toBe(0)
    const dl = await classifyNpm(world, { ...query, integrity: sha512base64(bytes), compressedSha256: '0'.repeat(64) }, noWait)
    expect(dl.kind).toBe('mismatch')
  })

  it('treats missing metadata integrity as retryable, never as exact', async () => {
    const bytes = Buffer.from('real bytes')
    const world = npmWorld({ packageExists: true, bytes })
    const original = world.viewVersion.bind(world)
    world.viewVersion = async (name: string, version: string) => ({ ...(await original(name, version)), integrity: undefined })
    expect((await classifyNpm(world as never, { ...query, compressedSha256: sha256hex(bytes) }, noWait)).kind).toBe('unknown')
    // Missing integrity on one attempt, present and matching on the next.
    let missingOnce = true
    const recovering = npmWorld({ packageExists: true, bytes })
    const originalRecover = recovering.viewVersion.bind(recovering)
    recovering.viewVersion = async (name: string, version: string) => {
      const view = await originalRecover(name, version)
      if (missingOnce) {
        missingOnce = false
        return { ...view, integrity: undefined }
      }
      return view
    }
    const recovered = await classifyNpm(recovering as never, { ...query, integrity: sha512base64(bytes), compressedSha256: sha256hex(bytes) }, noWait)
    expect(recovered.kind).toBe('exact')
  })

  it('retries transient failures and reports unknown after exhaustion', async () => {
    let failures = 1
    const bytes = Buffer.from('real bytes')
    const world = npmWorld({ packageExists: true, bytes })
    const original = world.viewVersion.bind(world)
    world.viewVersion = async (name: string, version: string) => {
      if (failures > 0) {
        failures -= 1
        throw new Error('transient network')
      }
      return original(name, version)
    }
    const recovered = await classifyNpm(world as never, { ...query, integrity: sha512base64(bytes), compressedSha256: sha256hex(bytes) }, noWait)
    expect(recovered.kind).toBe('exact')

    const alwaysDown = npmWorld({ packageExists: true, bytes })
    alwaysDown.viewVersion = async () => { throw new Error('down') }
    expect((await classifyNpm(alwaysDown as never, query, noWait)).kind).toBe('unknown')

    const downloadDown = npmWorld({ packageExists: true, bytes })
    downloadDown.download = async () => { throw new Error('down') }
    expect((await classifyNpm(downloadDown as never, { ...query, integrity: sha512base64(bytes), compressedSha256: sha256hex(bytes) }, noWait)).kind).toBe('unknown')
  })
})

describe('classifyGitHub', () => {
  it('classifies absent, draft and published with digest parsing', async () => {
    const empty = gitHubWorld()
    expect((await classifyGitHub(empty, 'v1', noWait)).kind).toBe('absent')
    const draft = gitHubWorld({ id: 'r', draft: true, assets: [{ id: 'a1', name: 'x', state: 'uploaded', digest: 'sha256:' + 'a'.repeat(64) }] })
    const result = await classifyGitHub(draft, 'v1', noWait)
    expect(result.kind).toBe('draft')
    expect((result as { assets: Map<string, { sha256?: string }> }).assets.get('x')?.sha256).toBe('a'.repeat(64))
    const published = gitHubWorld({ id: 'r', draft: false, assets: [] })
    expect((await classifyGitHub(published, 'v1', noWait)).kind).toBe('published')
  })

  it('handles missing assets arrays, missing digests and foreign digest schemes', async () => {
    const noAssets = gitHubWorld({ id: 'r', draft: true, assets: undefined as never })
    expect((await classifyGitHub(noAssets, 'v1', noWait)).kind).toBe('draft')
    const noDigest = gitHubWorld({ id: 'r', draft: true, assets: [{ id: 'a', name: 'x', state: 'uploaded' }] })
    const result = await classifyGitHub(noDigest, 'v1', noWait)
    expect((result as { assets: Map<string, { sha256?: string }> }).assets.get('x')?.sha256).toBeUndefined()
    const foreign = gitHubWorld({ id: 'r', draft: true, assets: [{ id: 'a', name: 'x', state: 'uploaded', digest: 'md5:abc' }] })
    expect(((await classifyGitHub(foreign, 'v1', noWait)) as { assets: Map<string, { sha256?: string }> }).assets.get('x')?.sha256).toBeUndefined()
  })

  it('retries transient failures and reports unknown after exhaustion', async () => {
    let failures = 1
    const world = gitHubWorld()
    const original = world.getRelease.bind(world)
    world.getRelease = async (tag: string) => {
      if (failures > 0) {
        failures -= 1
        throw new Error('transient')
      }
      return original(tag)
    }
    expect((await classifyGitHub(world as never, 'v1', noWait)).kind).toBe('absent')
    world.getRelease = async () => { throw new Error('down') }
    expect((await classifyGitHub(world as never, 'v1', noWait)).kind).toBe('unknown')
  })

  it('rejects a release whose reported tag name is not the requested tag', async () => {
    let calls = 0
    const adapter = {
      async getRelease() {
        calls += 1
        if (calls === 1) return { id: 'r', draft: true, tagName: 'v9', assets: [] }
        return { id: 'r', draft: true, tagName: 'v1', assets: [] }
      },
    }
    const result = await classifyGitHub(adapter as never, 'v1', noWait)
    expect(result.kind).toBe('draft')
    expect(calls).toBe(2)
  })
})

/** The complete valid deep oracle structure for one context — what npm's real attestation chain proves. */
function validProvenance(context: { integrity: string; repository: string; tag: string; workflowPath: string; commit: string }) {
  return {
    trustedPublisher: 'github',
    signaturesPresent: true,
    attestationsPredicate: 'https://slsa.dev/provenance/v1',
    subjectSha512: Buffer.from(context.integrity.replace(/^sha512-/, ''), 'base64').toString('hex'),
    workflowRepository: `https://github.com/${context.repository}`,
    workflowRef: `refs/tags/${context.tag}`,
    workflowPath: context.workflowPath,
    gitCommit: context.commit,
  }
}

describe('assessProvenance', () => {
  const integrity = 'sha512-' + Buffer.alloc(64, 7).toString('base64')
  const context = { version: '0.0.1', repository: 'cherrchen/dsh-fusion-preset', tag: 'v0.0.1', integrity, commit: 'commitsha', workflowPath: '.github/workflows/release.yml' }

  it('exempts the bootstrap version unconditionally', () => {
    expect(assessProvenance(undefined, { ...context, version: '0.0.0' })).toEqual([])
    expect(assessProvenance(null, { ...context, version: '0.0.0' })).toEqual([])
  })

  it('accepts the complete valid deep structure without a single finding', () => {
    expect(assessProvenance({ provenance: validProvenance(context) }, context)).toEqual([])
  })

  it('flags missing provenance and structural contradictions', () => {
    expect(assessProvenance(undefined, context)[0]).toContain('no trusted-publishing provenance')
    expect(assessProvenance(null, context)[0]).toContain('no trusted-publishing provenance')
    const wrong = {
      ...validProvenance(context),
      trustedPublisher: 'elsewhere',
      workflowRepository: 'https://github.com/evil/repo',
      workflowRef: 'refs/tags/v9',
    }
    const findings = assessProvenance({ provenance: wrong }, context)
    expect(findings.some(line => line.includes('not github'))).toBe(true)
    expect(findings.some(line => line.includes('evil/repo'))).toBe(true)
    expect(findings.some(line => line.includes('refs/tags/v9'))).toBe(true)
  })

  it('fails closed on every missing deep field — absence and divergence are the same verdict', () => {
    const shallow = { trustedPublisher: 'github', signaturesPresent: true }
    const findings = assessProvenance({ provenance: shallow }, context)
    expect(findings.some(line => line.includes('subject sha512'))).toBe(true)
    expect(findings.some(line => line.includes('workflow repository'))).toBe(true)
    expect(findings.some(line => line.includes('workflow ref'))).toBe(true)
    expect(findings.some(line => line.includes('workflow path'))).toBe(true)
    expect(findings.some(line => line.includes('gitCommit'))).toBe(true)
  })

  it('flags absent signatures, a foreign artifact digest, a foreign workflow path and a foreign commit', () => {
    const wrong = {
      ...validProvenance(context),
      signaturesPresent: false,
      subjectSha512: 'deadbeef',
      workflowPath: '.github/workflows/evil.yml',
      gitCommit: 'foreigncommit',
    }
    const findings = assessProvenance({ provenance: wrong }, context)
    expect(findings.some(line => line.includes('signatures'))).toBe(true)
    expect(findings.some(line => line.includes('subject sha512'))).toBe(true)
    expect(findings.some(line => line.includes('evil.yml'))).toBe(true)
    expect(findings.some(line => line.includes('foreigncommit'))).toBe(true)
  })
})

describe('assessDistTag', () => {
  it('passes when latest points at the released version', () => {
    expect(assessDistTag({ distTagLatest: '0.0.1' }, { version: '0.0.1' })).toEqual([])
  })

  it('flags a latest pointing anywhere else as manual judgment, never silent passage', () => {
    const findings = assessDistTag({ distTagLatest: '0.0.2' }, { version: '0.0.1' })
    expect(findings[0]).toContain('0.0.2')
    expect(findings[0]).toContain('0.0.1')
    expect(assessDistTag({}, { version: '0.0.1' })[0]).toContain('undefined')
  })
})

describe('executeAction and bindAction', () => {
  it('executes every mutation type through the adapters', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld({ id: 'rel-1', draft: true, assets: [] })
    const logs: string[] = []
    const adapters = { npm, github }
    await executeAction({ type: 'create-draft' }, adapters, context, noWait, line => logs.push(line))
    expect(github.calls.some(call => call[0] === 'createRelease')).toBe(true)
    await executeAction({ type: 'delete-starter-asset', name: 'x.tgz', releaseId: 'rel-1' }, adapters, context, noWait, () => {})
    expect(github.calls.some(call => call[0] === 'deleteAsset')).toBe(true)
    await executeAction({ type: 'upload-asset', name: 'sbom.cyclonedx.json', releaseId: 'rel-1' }, adapters, context, noWait, () => {})
    expect(github.calls.some(call => call[0] === 'uploadAsset')).toBe(true)
    await executeAction({ type: 'publish-npm' }, adapters, context, noWait, () => {})
    expect(npm.calls.some(call => call[0] === 'publish')).toBe(true)
    await executeAction({ type: 'publish-release', releaseId: 'rel-1' }, adapters, context, noWait, () => {})
    expect(github.release?.draft).toBe(false)
    expect(logs.length).toBeGreaterThan(0)
  })

  it('tolerates starter-then-uploaded polling, poll exhaustion and poll API failure', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    // The asset stays starter for two polls and then flips uploaded.
    const github = gitHubWorld({ id: 'rel-1', draft: true, assets: [] })
    github.starterPollsLeft = 2
    await executeAction({ type: 'upload-asset', name: 'sbom.cyclonedx.json', releaseId: 'rel-1' }, { github } as never, context, noWait, () => {})
    expect(github.release?.assets[0]?.state).toBe('uploaded')
    // Never leaving starter simply ends the bounded poll.
    const stuck = gitHubWorld({ id: 'rel-1', draft: true, assets: [] })
    stuck.starterPollsLeft = 99
    await executeAction({ type: 'upload-asset', name: 'sbom.cyclonedx.json', releaseId: 'rel-1' }, { github: stuck } as never, context, noWait, () => {})
    // A throwing poll aborts polling; the reconcile loop reclassifies.
    const broken = gitHubWorld({ id: 'rel-1', draft: true, assets: [] })
    broken.getRelease = async () => { throw new Error('api down') }
    await executeAction({ type: 'upload-asset', name: 'sbom.cyclonedx.json', releaseId: 'rel-1' }, { github: broken } as never, context, noWait, () => {})
    // A release that vanished mid-poll is tolerated the same way.
    const vanished = gitHubWorld(null)
    await executeAction({ type: 'upload-asset', name: 'sbom.cyclonedx.json', releaseId: 'rel-1' }, { github: vanished } as never, context, noWait, () => {})
  })

  it('refuses an action it has no executor for', async () => {
    await expect(executeAction({ type: 'teleport' } as never, {} as never, {} as never, noWait, () => {})).rejects.toThrow('no executor')
  })

  it('binds release ids onto the mutations that need them and leaves the rest untouched', () => {
    const state = { id: 'rel-9', assets: new Map() }
    expect(bindAction({ type: 'upload-asset', name: 'x' }, state as never)).toEqual({ type: 'upload-asset', name: 'x', releaseId: 'rel-9' })
    expect(bindAction({ type: 'delete-starter-asset', name: 'x' }, state as never)).toEqual({ type: 'delete-starter-asset', name: 'x', releaseId: 'rel-9' })
    expect(bindAction({ type: 'publish-release' }, state as never)).toEqual({ type: 'publish-release', releaseId: 'rel-9' })
    expect(bindAction({ type: 'create-draft' }, state as never)).toEqual({ type: 'create-draft' })
    expect(bindAction({ type: 'publish-npm' }, state as never)).toEqual({ type: 'publish-npm' })
  })
})

describe('orchestrate end-to-end', () => {
  it('drives a fresh release through the whole pipeline order', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('released')
    expect(result.mutations.map((mutation: { mutation: string }) => mutation.mutation)).toEqual([
      'create-draft', 'upload-asset', 'upload-asset', 'upload-asset', 'publish-npm', 'publish-release',
    ])
    expect(github.release?.draft).toBe(false)
    expect(npm.published).toBeDefined()
  })

  it('is a zero-mutation no-op on a repeated run against the terminal state', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir)
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    const github = gitHubWorld({ id: 'rel-1', draft: false, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('noop')
    expect(result.mutations).toEqual([])
  })

  it('stops structured and mutation-free when the package has never been published', async () => {
    const dir = scratch()
    const { context } = assetContext(dir, { version: '0.0.0', tag: 'v0.0.0' })
    const npm = npmWorld({ packageExists: false })
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('bootstrap-required')
    expect(result.mutations).toEqual([])
    expect(result.reasons[0]).toContain('MANUAL_BOOTSTRAP_REQUIRED')
  })

  it('hard-conflicts on an npm mismatch before touching anything', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true, bytes: Buffer.from('foreign bytes') })
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('conflict')
    expect(result.mutations).toEqual([])
  })

  it('fails the preflight before a single remote read', async () => {
    const dir = scratch()
    const { context } = assetContext(dir, { tag: 'v9.9.9' })
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('preflight-failure')
    expect(npm.calls).toEqual([])
    expect(github.calls).toEqual([])
  })

  it('recovers a killed upload by deleting the starter asset and re-uploading', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld({
      id: 'rel-1',
      draft: true,
      assets: [{ id: 'stale', name: 'dsh-fusion-preset-0.0.1.tgz', state: 'starter', digest: undefined }],
    })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('released')
    expect(result.mutations.some((mutation: { mutation: string }) => mutation.mutation === 'delete-starter-asset')).toBe(true)
    expect(github.calls.some(call => call[0] === 'deleteAsset')).toBe(true)
  })

  it('recovers the bootstrap completion path: npm exact by manual publish, release built after', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir, { version: '0.0.0', tag: 'v0.0.0' })
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('released')
    expect(result.mutations.some((mutation: { mutation: string }) => mutation.mutation === 'publish-npm')).toBe(false)
    expect(github.release?.draft).toBe(false)
  })

  it('treats a publish 409 as neither success nor failure — the bytes decide next', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir)
    // The 409 happened because an earlier killed run actually did publish.
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    npm.publishStatus = 'conflict-409'
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('released')
    expect(result.mutations.some((mutation: { mutation: string }) => mutation.mutation === 'publish-release')).toBe(true)
  })

  it('conflicts on a published release with absent npm — external ordering', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld({ id: 'rel-1', draft: false, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('conflict')
    expect(result.mutations).toEqual([])
  })

  it('conflicts on a draft asset mismatch without overwriting', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld({
      id: 'rel-1',
      draft: true,
      assets: [{ id: 'x', name: 'dsh-fusion-preset-0.0.1.tgz', state: 'uploaded', digest: 'sha256:' + '0'.repeat(64) }],
    })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('conflict')
    expect(result.mutations).toEqual([])
  })

  it('recovers in-loop from a lost mutation response: one throw, read-back, convergence', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir)
    let publishCalls = 0
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    // The first publish attempt throws exactly like a dropped response — but
    // the mutation landed server-side: the world now carries the exact bytes.
    const underlying = npm.publish.bind(npm)
    npm.publish = async (...args: never[]) => {
      publishCalls += 1
      if (publishCalls === 1) {
        npm.published = tarballBytes
        throw new Error('socket hangup — response never arrived')
      }
      return underlying(...args)
    }
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('released')
    // No second publish attempt: the read-back classified exact bytes.
    expect(publishCalls).toBe(1)
    expect(result.mutations.map((mutation: { mutation: string }) => mutation.mutation)).not.toContain('publish-npm')
    expect(result.trace.some((entry: { error?: string }) => typeof entry.error === 'string' && entry.error.includes('socket hangup'))).toBe(true)
  })

  it('records an asset name on a thrown upload attempt', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    github.uploadAsset = async () => { throw new Error('upload dropped') }
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('manual')
    expect(result.attempts.some((entry: { mutation: string; status: string; asset?: string }) => entry.mutation === 'upload-asset' && entry.status === 'threw' && entry.asset === 'dsh-fusion-preset-0.0.1.tgz')).toBe(true)
  })

  it('turns mutation failures into manual outcomes instead of throwing', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    github.createRelease = async () => { throw new Error('api exploded') }
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('manual')
    expect(result.reasons[0]).toContain('create-draft failed')
    // Even a non-Error throw surfaces as a clean message.
    const primitive = gitHubWorld()
    primitive.createRelease = async () => { throw new String('primitive explosion') }
    const second = await harness(context, npmWorld({ packageExists: true }), primitive)
    expect(second.reasons[0]).toContain('primitive explosion')
  })

  it('runs quietly with the default logger when none is injected', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    const result = await orchestrate({
      context: { expectProvenance: false, ...context },
      adapters: { npm, github },
      retry: noWait,
    } as never)
    expect(result.outcome).toBe('released')
  })

  it('stops at the mutation budget rather than risking a storm', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    const result = await harness(context, npm, github, { maxMutations: 2 })
    expect(result.outcome).toBe('manual')
    expect(result.reasons[0]).toContain('mutation budget')
    expect(result.mutations.length).toBe(2)
  })

  it('stops when the loop does not converge within the iteration bound', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    const github = gitHubWorld()
    const result = await harness(context, npm, github, { maxIterations: 1 })
    expect(result.outcome).toBe('manual')
    expect(result.reasons[0]).toContain('did not converge')
  })

  it('stops before publish-release when provenance or dist-tag readback fails on exact bytes', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir, { expectProvenance: true })
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    const github = gitHubWorld({ id: 'rel-1', draft: true, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('manual')
    expect(result.mutations).toEqual([])
    expect(github.release?.draft).toBe(true)
    expect(result.reasons.some((line: string) => line.includes('provenance'))).toBe(true)
    // A wrong latest dist-tag also freezes the public commit point.
    const { context: plain } = assetContext(dir, { expectProvenance: false })
    const npmTag = npmWorld({ packageExists: true, bytes: tarballBytes, distTagLatest: '9.9.9' })
    const ghTag = gitHubWorld({ id: 'rel-1', draft: true, assets: plain.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const tagResult = await harness(plain, npmTag, ghTag)
    expect(tagResult.outcome).toBe('manual')
    expect(tagResult.mutations).toEqual([])
    expect(tagResult.reasons.some((line: string) => line.includes('dist-tags.latest'))).toBe(true)
  })

  it('records completed and thrown attempts and the provenance expectation in every report', async () => {
    const dir = scratch()
    const { context } = assetContext(dir, { expectProvenance: true })
    const npm = npmWorld({ packageExists: true, provenance: validProvenance(context as never) })
    const github = gitHubWorld()
    const released = await harness(context, npm, github)
    expect(released.outcome).toBe('released')
    expect(released.expectedProvenance).toBe(true)
    expect(released.provenanceExemption).toBeNull()
    expect(released.attempts.every((entry: { status: string }) => entry.status === 'completed')).toBe(true)
    expect(released.attempts).toHaveLength(6)
    const bootstrapContext = { ...context, version: '0.0.0', tag: 'v0.0.0', expectProvenance: false }
    const bootstrap = await harness(bootstrapContext, npmWorld({ packageExists: false }), gitHubWorld())
    expect(bootstrap.outcome).toBe('bootstrap-required')
    expect(bootstrap.expectedProvenance).toBe(false)
    expect(bootstrap.provenanceExemption).toBe('v0.0.0-manual-bootstrap')
    // A thrown mutation is recorded as attempted, never silently dropped.
    const lostDir = scratch()
    const lost = assetContext(lostDir)
    const lostNpm = npmWorld({ packageExists: true })
    const lostGithub = gitHubWorld({ id: 'rel-1', draft: true, assets: lost.context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    lostNpm.publish = async () => { lostNpm.published = lost.tarballBytes; throw new Error('response lost') }
    const thrown = await harness(lost.context, lostNpm, lostGithub)
    expect(thrown.outcome).toBe('released')
    expect(thrown.attempts.some((entry: { mutation: string; status: string; error?: string }) => entry.mutation === 'publish-npm' && entry.status === 'threw' && entry.error === 'response lost')).toBe(true)
  })

  it('flags missing provenance on a post-bootstrap release as manual even when bytes are exact', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir, { expectProvenance: true })
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    const github = gitHubWorld({ id: 'rel-1', draft: false, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('manual')
    expect(result.reasons.some((line: string) => line.includes('provenance'))).toBe(true)
  })

  it('accepts structurally correct provenance as a clean noop', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir, { expectProvenance: true })
    const npm = npmWorld({
      packageExists: true,
      bytes: tarballBytes,
      provenance: validProvenance(context as never),
    })
    const github = gitHubWorld({ id: 'rel-1', draft: false, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('noop')
  })

  it('writes the machine-checkable publish report when a path is given', async () => {
    const dir = scratch()
    const { context, tarballBytes } = assetContext(dir)
    const npm = npmWorld({ packageExists: true, bytes: tarballBytes })
    const github = gitHubWorld({ id: 'rel-1', draft: false, assets: context.assets.map((asset, index) => ({ id: `a${index}`, name: asset.name, state: 'uploaded', digest: 'sha256:' + asset.sha256 })) })
    const reportPath = join(dir, 'publish-report.json')
    const result = await orchestrate({
      context: { expectProvenance: false, ...context },
      adapters: { npm, github },
      retry: noWait,
      reportPath,
    } as never)
    expect(result.outcome).toBe('noop')
    const report = JSON.parse((await import('node:fs')).readFileSync(reportPath, 'utf8'))
    expect(report.outcome).toBe('noop')
    expect(report.finalState).toEqual({ npm: 'exact', github: 'published' })
    expect(report.mutations).toEqual([])
    expect(Array.isArray(report.trace)).toBe(true)
    // A failing run is reported exactly the same way.
    const secondReport = join(dir, 'second-report.json')
    const failing = await orchestrate({
      context: { expectProvenance: false, ...context, tag: 'v9.9.9' },
      adapters: { npm, github },
      retry: noWait,
      reportPath: secondReport,
    } as never)
    expect(failing.outcome).toBe('preflight-failure')
    expect(JSON.parse((await import('node:fs')).readFileSync(secondReport, 'utf8')).outcome).toBe('preflight-failure')
  })

  it('reports manual judgment when the npm state never classifies', async () => {
    const dir = scratch()
    const { context } = assetContext(dir)
    const npm = npmWorld({ packageExists: true })
    npm.viewVersion = async () => { throw new Error('registry down') }
    const github = gitHubWorld()
    const result = await harness(context, npm, github)
    expect(result.outcome).toBe('manual')
    expect(result.mutations).toEqual([])
  })
})
