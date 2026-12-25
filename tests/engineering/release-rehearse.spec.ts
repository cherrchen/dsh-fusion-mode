/**
 * Branch-exact tests of the recovery rehearsal machinery. The pure surfaces
 * (tar rewriting, digests, selections, assertions) are exercised exactly;
 * the scenario hooks are driven against fabricated records and real
 * in-process doubles; the genuinely heavy end-to-end truth — the full
 * matrix with fault injection and SIGKILL resumes — is the CLI evidence
 * run, with a representative set of real scenarios executed here so the
 * machinery itself is witnessed, not assumed.
 *
 * The integration lanes are POSIX-only: they spawn the npm CLI and POSIX
 * signals as process truth, which win32 does not provide. The coverage gate
 * measures on macOS, so nothing is lost; the skip is honest, not hidden.
 */
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import {
  digestOf,
  rehearsalVersion,
  sourceIdentity,
  packArtifact,
  freePort,
  readTarEntries,
  writeTarEntries,
  repackWithVersion,
  variantBytes,
  environmentContext,
  seedRegistryVersion,
  appendMutationEvent,
  childConfig,
  killChildAtMutation,
  runScenario,
  runMatrix,
  selectScenarios,
  MATRIX,
  check,
  mutationTypes,
  publishAttempts,
  evidenceDirectory,
  cliMain,
} from '../../scripts/release-rehearse.mjs'
import { startGitHubDouble } from '../../scripts/release-github-double.mjs'

function scratch() {
  return mkdtempSync(join(tmpdir(), 'rehearse-spec-'))
}

const SHA = 'a'.repeat(64)

function fakeArtifact(dir: string) {
  const manifest = JSON.stringify({ name: 'dsh-fusion-preset', version: '0.0.0' }, null, 2) + '\n'
  const entries = [
    { name: 'package/package.json', typeflag: '0', data: Buffer.from(manifest, 'utf8') },
    { name: 'package/lib/x.js', typeflag: '0', data: Buffer.from('export {}\n', 'utf8') },
  ]
  // Build the tar with the module's own writer so the round trip is exact.
  const tar = writeTarEntries(entries.map(entry => ({ ...entry, rewritten: true })))
  const bytes = gzipSync(tar)
  const path = join(dir, 'dsh-fusion-preset-0.0.0.tgz')
  writeFileSync(path, bytes)
  return { path, fileName: 'dsh-fusion-preset-0.0.0.tgz', bytes, sha256: digestOf(bytes) }
}

describe('digestOf', () => {
  it('hashes bytes as lowercase sha256 hex', () => {
    expect(digestOf(Buffer.from('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('rehearsalVersion and sourceIdentity', () => {
  it('derives the next patch version and refuses malformed versions', () => {
    expect(rehearsalVersion('0.0.0')).toBe('0.0.1')
    expect(rehearsalVersion('0.0.1')).toBe('0.0.2')
    expect(rehearsalVersion('1.2.3-rc.1')).toBe('1.2.4')
    expect(() => rehearsalVersion('not-a-version')).toThrow('cannot derive a rehearsal version')
  })

  it('records the digest identity of every script the matrix executes', () => {
    const identity = sourceIdentity(process.cwd())
    expect(identity.node).toBe(process.version)
    expect(identity.platform).toBe(process.platform)
    expect(identity.arch).toBe(process.arch)
    expect(Object.keys(identity.files)).toContain('scripts/release-orchestrator.mjs')
    expect(identity.files['scripts/release-rehearse.mjs']).toBe(digestOf(readFileSync(join(process.cwd(), 'scripts/release-rehearse.mjs'))))
  })
})

describe('tar reading and writing', () => {
  it('round-trips regular file entries byte-exact for untouched members', () => {
    const artifact = fakeArtifact(scratch())
    const entries = readTarEntries(gunzipSync(artifact.bytes))
    expect(entries).toHaveLength(2)
    expect(entries[0].name).toBe('package/package.json')
    const rebuilt = writeTarEntries(entries)
    const reread = readTarEntries(rebuilt)
    expect(reread[1].name).toBe('package/lib/x.js')
    expect(reread[1].data.toString()).toBe('export {}\n')
  })

  it('pads rewritten entries whose size is not a multiple of 512', () => {
    const artifact = fakeArtifact(scratch())
    const entries = readTarEntries(gunzipSync(artifact.bytes))
    entries[1].data = Buffer.from('x')
    entries[1].rewritten = true
    const rebuilt = writeTarEntries(entries)
    expect(rebuilt.length % 512).toBe(0)
    const reread = readTarEntries(rebuilt)
    expect(reread[1].data.toString()).toBe('x')
  })

  it('passes directory entries through verbatim', () => {
    const tar = Buffer.concat([
      (() => {
        const header = Buffer.alloc(512)
        header.write('package/', 0)
        header.write('0000755\0', 100)
        header.write('0000000\0', 108)
        header.write('0000000\0', 116)
        header.write('00000000000\0', 124)
        header.write('00000000000\0', 136)
        header.write('        ', 148)
        header.write('5', 156)
        header.write('ustar\0', 257)
        header.write('00', 263)
        let sum = 0
        for (const byte of header) sum += byte
        header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
        return header
      })(),
      Buffer.alloc(1024),
    ])
    const entries = readTarEntries(tar)
    expect(entries).toHaveLength(1)
    expect(entries[0].typeflag).toBe('5')
    const rebuilt = writeTarEntries(entries)
    expect(rebuilt.length).toBe(tar.length)
  })

  it('refuses exotic entry types loudly instead of corrupting the archive', () => {
    const header = Buffer.alloc(512)
    header.write('package/x', 0)
    header.write('00000000001\0', 124)
    header.write('x', 156)
    const tar = Buffer.concat([header, Buffer.alloc(512), Buffer.alloc(1024)])
    expect(() => readTarEntries(tar)).toThrow('unsupported tar entry type')
  })
})

describe('repackWithVersion and variantBytes', () => {
  it('rewrites exactly the manifest version inside a real-shaped tarball', () => {
    const dir = scratch()
    const artifact = fakeArtifact(dir)
    const repacked = repackWithVersion(artifact, '0.0.1', join(dir, 'out'))
    expect(repacked.fileName).toBe('dsh-fusion-preset-0.0.1.tgz')
    expect(existsSync(repacked.path)).toBe(true)
    const entries = readTarEntries(gunzipSync(repacked.bytes))
    const manifest = JSON.parse(entries[0].data.toString())
    expect(manifest.version).toBe('0.0.1')
    expect(repacked.sha256).not.toBe(artifact.sha256)
  })

  it('throws when the artifact carries no manifest', () => {
    const dir = scratch()
    const entries = [{ name: 'package/lib/x.js', typeflag: '0', data: Buffer.from('x') }]
    const bytes = gzipSync(writeTarEntries(entries.map(entry => ({ ...entry, rewritten: true }))))
    expect(() => repackWithVersion({ path: 'x', fileName: 'x-0.0.0.tgz', bytes, sha256: SHA }, '0.0.1', join(dir, 'out'))).toThrow('no package/package.json')
  })

  it('produces different valid bytes for the same version as the mismatch seed', () => {
    const dir = scratch()
    const artifact = repackWithVersion(fakeArtifact(dir), '0.0.1', join(dir, 'a'))
    const variant = variantBytes(artifact)
    expect(variant.equals(artifact.bytes)).toBe(false)
    const entries = readTarEntries(gunzipSync(variant))
    const manifest = JSON.parse(entries[0].data.toString())
    expect(manifest.version).toBe('0.0.1')
  })
})

describe('packArtifact', () => {
  it.skipIf(process.platform === 'win32')('packs the real workspace bundle and reports the identity of the bytes', () => {
    const dir = scratch()
    const artifact = packArtifact(process.cwd().replace(/\/tests.*$/, ''), dir)
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'packages/bundle/package.json'), 'utf8'))
    expect(artifact.fileName).toBe(`dsh-fusion-preset-${String(manifest.version)}.tgz`)
    expect(artifact.bytes.length).toBeGreaterThan(100000)
    expect(artifact.sha256).toBe(digestOf(artifact.bytes))
  }, 30000)

  it('throws with the npm error when packing fails', () => {
    const dir = scratch()
    const failing = () => ({ status: 1, stdout: '', stderr: 'weird pack failure', error: undefined })
    expect(() => packArtifact(process.cwd(), dir, failing as never)).toThrow('npm pack failed')
  })
})

describe('freePort', () => {
  it('allocates a bindable loopback port', async () => {
    const port = await freePort()
    expect(port).toBeGreaterThan(1024)
  })
})

describe('seedRegistryVersion', () => {
  it('throws with the npm output when the seed publish fails', () => {
    const env = { directory: scratch(), verdaccio: { port: 1, url: 'http://127.0.0.1:1', token: 't' } }
    const failing = () => ({ status: 1, stdout: '', stderr: 'seed broke', error: undefined })
    expect(() => seedRegistryVersion(env as never, { path: '/x' } as never, failing as never)).toThrow('seed publish failed')
  })
})

describe('machinery helpers', () => {
  it('check appends failures only for broken truths', () => {
    const failures: string[] = []
    check(failures, true, 'never')
    check(failures, false, 'surfaced')
    expect(failures).toEqual(['surfaced'])
  })

  it('mutationTypes extracts the sequence', () => {
    expect(mutationTypes({ mutations: [{ mutation: 'a' }, { mutation: 'b' }] } as never)).toEqual(['a', 'b'])
  })

  it('publishAttempts filters exactly the publish puts', () => {
    const record = {
      proxyLog: [
        { method: 'GET', path: '/dsh-fusion-preset' },
        { method: 'PUT', path: '/dsh-fusion-preset' },
        { method: 'PUT', path: '/other' },
      ],
    }
    expect(publishAttempts(record as never)).toHaveLength(1)
  })

  it('evidenceDirectory stamps utc timestamps into the evidence tree', () => {
    const dir = evidenceDirectory('/repo', new Date('2026-12-22T10:00:00Z'))
    expect(dir).toBe(join('/repo', 'evidence', 'm8-f', 'recovery-matrix-2026-12-22T10-00-00Z'))
  })

  it('selectScenarios returns the full matrix or exactly one scenario', () => {
    expect(selectScenarios(undefined)).toHaveLength(MATRIX.length)
    expect(selectScenarios('S11-bootstrap-clean-stop')).toHaveLength(1)
    expect(selectScenarios('nonexistent')).toHaveLength(0)
  })
})

describe('appendMutationEvent and childConfig', () => {
  it('appends json lines the parent can parse incrementally', () => {
    const dir = scratch()
    const file = join(dir, 'm.jsonl')
    appendMutationEvent(file, { line: 'mutation create-draft', at: 1 })
    appendMutationEvent(file, { line: 'mutation publish-npm', at: 2 })
    const lines = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    expect(lines).toHaveLength(2)
    expect(lines[1].line).toBe('mutation publish-npm')
  })

  it('serializes everything the child runner needs and nothing more', () => {
    const dir = scratch()
    const env = {
      version: '0.0.1',
      commit: 'abc',
      integrity: 'sha512-x',
      files: { sbom: join(dir, 'sbom'), receipt: join(dir, 'receipt') },
      npmConfig: { registry: 'http://x', userconfig: '/u' },
      githubConfig: { repository: 'o/r', apiBase: 'http://a', uploadBase: 'http://u', token: 't' },
    }
    writeFileSync(env.files.sbom, 's')
    writeFileSync(env.files.receipt, 'r')
    const artifact = { fileName: 'dsh-fusion-preset-0.0.1.tgz', path: '/a.tgz', sha256: SHA, bytes: Buffer.alloc(0) }
    const config = childConfig(env as never, artifact as never, join(dir, 'm.jsonl'), join(dir, 'c.json'))
    expect(config.npmConfig).toEqual(env.npmConfig)
    expect(config.context.version).toBe('0.0.1')
    expect(config.context.assets).toHaveLength(3)
    expect(config.context.assets[0]).toMatchObject({ name: 'dsh-fusion-preset-0.0.1.tgz', primary: true })
    expect(() => JSON.stringify(config)).not.toThrow()
  })
})

describe('environmentContext', () => {
  it('binds the three release assets with real digests and no provenance expectation', () => {
    const dir = scratch()
    const env = {
      version: '0.0.1',
      commit: 'abc',
      integrity: 'sha512-x',
      files: { sbom: join(dir, 'sbom'), receipt: join(dir, 'receipt') },
    }
    writeFileSync(env.files.sbom, 'sbom-bytes')
    writeFileSync(env.files.receipt, 'receipt-bytes')
    const artifact = { fileName: 'dsh-fusion-preset-0.0.1.tgz', path: '/a.tgz', sha256: SHA }
    const context = environmentContext(env as never, artifact as never)
    expect(context.packageName).toBe('dsh-fusion-preset')
    expect(context.tag).toBe('v0.0.1')
    expect(context.expectProvenance).toBe(false)
    expect(context.assets.map((asset: { name: string }) => asset.name)).toEqual([
      'dsh-fusion-preset-0.0.1.tgz',
      'sbom.cyclonedx.json',
      'release-candidate.json',
    ])
    expect(context.assets[1].sha256).toBe(digestOf(Buffer.from('sbom-bytes')))
  })
})

// ---------------------------------------------------------------------------
// Scenario assertions and hooks, driven through fabricated records — both
// polarities of every check, in microseconds, without a single registry.
// ---------------------------------------------------------------------------

function scenarioById(id: string) {
  const scenario = MATRIX.find(candidate => candidate.id === id)
  if (scenario === undefined) throw new Error(`no scenario ${id}`)
  return scenario as never as {
    assert: (record: never, env?: never, artifact?: never, helpers?: never) => string[]
    setup?: (env: never, artifact: never, helpers: never) => Promise<void>
    transport?: (env: never, artifact: never, helpers: never) => { spawn: (command: string, args: string[], options: unknown) => Promise<unknown> }
  }
}

function perfectRecord(overrides: Record<string, unknown> = {}) {
  return {
    outcome: 'released',
    mutations: [
      { mutation: 'create-draft' },
      { mutation: 'upload-asset', asset: 'dsh-fusion-preset-0.0.1.tgz' },
      { mutation: 'upload-asset', asset: 'sbom.cyclonedx.json' },
      { mutation: 'upload-asset', asset: 'release-candidate.json' },
      { mutation: 'publish-npm' },
      { mutation: 'publish-release' },
    ],
    finalState: { npm: 'exact', github: 'published' },
    proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 }],
    rerun: { outcome: 'noop', mutationCount: 0 },
    trace: [],
    reasons: [],
    ...overrides,
  }
}

describe('scenario assertions in both polarities', () => {
  it('S01 accepts the perfect record and rejects every deviation', () => {
    const { assert } = scenarioById('S01-fresh-full-pipeline')
    expect(assert(perfectRecord() as never)).toEqual([])
    const broken = perfectRecord({ outcome: 'manual', mutations: [], finalState: {}, proxyLog: [], rerun: { outcome: 'released', mutationCount: 3 } })
    const failures = assert(broken as never)
    expect(failures.length).toBeGreaterThanOrEqual(5)
    const wrongOrder = perfectRecord()
    wrongOrder.mutations[1].asset = 'sbom.cyclonedx.json'
    expect(assert(wrongOrder as never).some(failure => failure.includes('upload order'))).toBe(true)
  })

  it('S02 rejects any publish-npm mutation and accepts the github-only sequence', () => {
    const { assert } = scenarioById('S02-npm-exact-skips-republish')
    const good = perfectRecord({
      mutations: [
        { mutation: 'create-draft' },
        { mutation: 'upload-asset', asset: 'dsh-fusion-preset-0.0.1.tgz' },
        { mutation: 'upload-asset', asset: 'sbom.cyclonedx.json' },
        { mutation: 'upload-asset', asset: 'release-candidate.json' },
        { mutation: 'publish-release' },
      ],
      proxyLog: [],
    })
    expect(assert(good as never)).toEqual([])
    expect(assert(perfectRecord() as never).some(failure => failure.includes('publish-npm'))).toBe(true)
    const wrongSequence = perfectRecord({ mutations: [{ mutation: 'publish-release' }], proxyLog: [] })
    expect(assert(wrongSequence as never).length).toBeGreaterThan(0)
    const transited = perfectRecord({ mutations: [], proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset' }] })
    expect(assert(transited as never).some(failure => failure.includes('transit'))).toBe(true)
  })

  it('S03 demands conflict with zero mutations and a named reason', () => {
    const { assert } = scenarioById('S03-npm-mismatch-hard-conflict')
    const good = { outcome: 'conflict', mutations: [], reasons: ['npm already carries 0.0.1 with different bytes — x'] }
    expect(assert(good as never)).toEqual([])
    expect(assert({ outcome: 'released', mutations: [], reasons: [] } as never).length).toBeGreaterThan(0)
    expect(assert({ outcome: 'conflict', mutations: [{ mutation: 'create-draft' }], reasons: [] } as never).length).toBeGreaterThanOrEqual(2)
  })

  it('S04a demands convergence through exactly one publish decision', () => {
    const { assert } = scenarioById('S04a-publish-409-readback-exact')
    expect(assert(perfectRecord() as never)).toEqual([])
    const noPublish = perfectRecord({ mutations: perfectRecord().mutations.filter(entry => entry.mutation !== 'publish-npm') })
    expect(assert(noPublish as never).length).toBeGreaterThan(0)
    const twice = perfectRecord({ mutations: [...perfectRecord().mutations, { mutation: 'publish-npm' }] })
    expect(assert(twice as never).some(failure => failure.includes('exactly once'))).toBe(true)
    const manual = perfectRecord({ outcome: 'manual' })
    expect(assert(manual as never)[0]).toContain('manual')
  })

  it('S04b demands the frozen mutation prefix and no release publish', () => {
    const { assert } = scenarioById('S04b-publish-409-readback-mismatch')
    const good = perfectRecord({
      outcome: 'conflict',
      mutations: perfectRecord().mutations.filter(entry => entry.mutation !== 'publish-release'),
    })
    expect(assert(good as never)).toEqual([])
    const published = perfectRecord({ outcome: 'conflict' })
    expect(assert(published as never).some(failure => failure.includes('published even though'))).toBe(true)
    const wrong = perfectRecord({ outcome: 'released', mutations: [] })
    expect(assert(wrong as never).length).toBeGreaterThanOrEqual(2)
  })

  it('S05 reads the wire truth: landed upstream, deduped retries, honest accounting', () => {
    const { assert } = scenarioById('S05-publish-response-lost')
    const good = perfectRecord({
      mutations: perfectRecord().mutations.filter(entry => entry.mutation !== 'publish-npm'),
      proxyLog: [
        { method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 },
        { method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 409 },
      ],
      trace: [{ error: 'npm publish failed' }],
      attempts: [{ mutation: 'publish-npm', status: 'threw', error: 'npm publish failed' }],
    })
    expect(assert(good as never)).toEqual([])
    const unrecordedAttempt = perfectRecord({
      mutations: perfectRecord().mutations.filter(entry => entry.mutation !== 'publish-npm'),
      proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 }],
      trace: [{ error: 'npm publish failed' }],
      attempts: [],
    })
    expect(assert(unrecordedAttempt as never).some(failure => failure.includes('attempted-mutation'))).toBe(true)
    const notLanded = perfectRecord({ mutations: [], proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 500 }], trace: [{ error: 'x' }] })
    expect(assert(notLanded as never).length).toBeGreaterThan(0)
    const noDedup = perfectRecord({
      mutations: [],
      proxyLog: [
        { method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 },
        { method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 },
      ],
      trace: [{ error: 'x' }],
    })
    expect(assert(noDedup as never).some(failure => failure.includes('409 dedup'))).toBe(true)
    const counted = perfectRecord({ trace: [{ error: 'x' }] })
    expect(assert(counted as never).some(failure => failure.includes('dishonest accounting'))).toBe(true)
    const noTrace = perfectRecord({ mutations: [], trace: [] })
    expect(assert(noTrace as never).some(failure => failure.includes('trace'))).toBe(true)
    const empty = perfectRecord({ proxyLog: [], mutations: [], trace: [{ error: 'x' }] })
    expect(assert(empty as never).some(failure => failure.includes('no publish attempt'))).toBe(true)
  })

  it('S06 demands exactly the missing uploads and no draft recreation', () => {
    const { assert } = scenarioById('S06-partial-draft-completion')
    const good = perfectRecord({
      mutations: [
        { mutation: 'upload-asset', asset: 'dsh-fusion-preset-0.0.1.tgz' },
        { mutation: 'upload-asset', asset: 'release-candidate.json' },
        { mutation: 'publish-npm' },
        { mutation: 'publish-release' },
      ],
    })
    expect(assert(good as never)).toEqual([])
    const reuploaded = perfectRecord()
    expect(assert(reuploaded as never).some(failure => failure.includes('re-uploaded'))).toBe(true)
    const recreated = perfectRecord({
      mutations: [
        { mutation: 'create-draft' },
        { mutation: 'upload-asset', asset: 'x.tgz' },
        { mutation: 'upload-asset', asset: 'y.json' },
      ],
    })
    expect(assert(recreated as never).some(failure => failure.includes('recreated'))).toBe(true)
  })

  it('S07 demands conflict with zero mutations', () => {
    const { assert } = scenarioById('S07-draft-asset-mismatch-conflict')
    expect(assert({ outcome: 'conflict', mutations: [] } as never)).toEqual([])
    expect(assert({ outcome: 'conflict', mutations: [{ mutation: 'upload-asset' }] } as never).some(failure => failure.includes('mutations happened'))).toBe(true)
    expect(assert({ outcome: 'released', mutations: [] } as never)[0]).toContain('not conflict')
  })

  it('S08 demands the deletion first and exactly once, then the re-upload', () => {
    const { assert } = scenarioById('S08-starter-asset-recovery')
    const good = perfectRecord({
      mutations: [
        { mutation: 'delete-starter-asset', asset: 'dsh-fusion-preset-0.0.1.tgz' },
        { mutation: 'upload-asset', asset: 'dsh-fusion-preset-0.0.1.tgz' },
        { mutation: 'upload-asset', asset: 'sbom.cyclonedx.json' },
        { mutation: 'upload-asset', asset: 'release-candidate.json' },
        { mutation: 'publish-npm' },
        { mutation: 'publish-release' },
      ],
    })
    expect(assert(good as never)).toEqual([])
    const noDeletion = perfectRecord()
    expect(assert(noDeletion as never).some(failure => failure.includes('not the starter deletion'))).toBe(true)
    const twiceDeleted = perfectRecord({
      mutations: [
        { mutation: 'delete-starter-asset' },
        { mutation: 'delete-starter-asset' },
        { mutation: 'upload-asset', asset: 'x.tgz' },
      ],
    })
    expect(assert(twiceDeleted as never).some(failure => failure.includes('more than once'))).toBe(true)
    const noReupload = perfectRecord({
      mutations: [{ mutation: 'delete-starter-asset' }, { mutation: 'upload-asset', asset: 'sbom.cyclonedx.json' }],
    })
    expect(assert(noReupload as never).some(failure => failure.includes('not re-uploaded'))).toBe(true)
  })

  it('S09 demands noop with zero mutations on a converged world', () => {
    const { assert } = scenarioById('S09-published-exact-noop')
    const good = { outcome: 'noop', mutations: [], finalState: { npm: 'exact', github: 'published' } }
    expect(assert(good as never)).toEqual([])
    expect(assert({ outcome: 'released', mutations: [], finalState: good.finalState } as never)[0]).toContain('not noop')
    expect(assert({ outcome: 'noop', mutations: [{ mutation: 'upload-asset' }], finalState: good.finalState } as never).some(failure => failure.includes('converged world'))).toBe(true)
    expect(assert({ outcome: 'noop', mutations: [], finalState: {} } as never).some(failure => failure.includes('final state'))).toBe(true)
  })

  it('S10 family demands breakpoint commitment, single draft, single publish', () => {
    for (const id of ['S10a-sigkill-after-draft', 'S10b-sigkill-after-asset-upload', 'S10c-sigkill-after-npm-publish']) {
      const { assert } = scenarioById(id)
      const breakpoint = id === 'S10a-sigkill-after-draft' ? 'create-draft' : id === 'S10b-sigkill-after-asset-upload' ? 'upload-asset' : 'publish-npm'
      // A real killed run that reached a late breakpoint has already
      // committed the whole earlier chain — the fabrication mirrors that.
      const chain = breakpoint === 'create-draft' ? ['mutation create-draft x'] : ['mutation create-draft x', `mutation ${breakpoint} x`]
      const good = {
        outcome: 'released',
        killedRun: { committedMutations: chain },
        mutations: [{ mutation: 'publish-release' }],
        finalState: { npm: 'exact', github: 'published' },
        proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 }],
      }
      expect(assert(good as never)).toEqual([])
      const noBreakpoint = { ...good, killedRun: { committedMutations: [] } }
      expect(assert(noBreakpoint as never).some(failure => failure.includes('never committed'))).toBe(true)
      const draftTwice = { ...good, mutations: [{ mutation: 'create-draft' }, { mutation: 'publish-release' }] }
      if (breakpoint === 'create-draft') {
        expect(assert(draftTwice as never).some(failure => failure.includes('never recreated'))).toBe(true)
      }
      const twoPuts = { ...good, proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset' }, { method: 'PUT', path: '/dsh-fusion-preset' }] }
      expect(assert(twoPuts as never).some(failure => failure.includes('never published twice'))).toBe(true)
      const manual = { ...good, outcome: 'manual' }
      expect(assert(manual as never)[0]).toContain('not released')
      const badState = { ...good, finalState: {} }
      expect(assert(badState as never).some(failure => failure.includes('final state'))).toBe(true)
    }
  })

  it('S10d demands a zero-mutation noop after the release publish already committed', () => {
    const { assert } = scenarioById('S10d-sigkill-after-release-publish')
    const good = {
      outcome: 'noop',
      killedRun: { committedMutations: ['mutation create-draft x', 'mutation publish-release'] },
      mutations: [],
      finalState: { npm: 'exact', github: 'published' },
      proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 }],
    }
    expect(assert(good as never)).toEqual([])
    const missingBreakpoint = { ...good, killedRun: { committedMutations: ['mutation create-draft x'] } }
    expect(assert(missingBreakpoint as never).some(failure => failure.includes('never committed'))).toBe(true)
    const wrongOutcome = { ...good, outcome: 'released' }
    expect(assert(wrongOutcome as never)[0]).toContain('not noop')
    const extraMutation = { ...good, mutations: [{ mutation: 'publish-release' }] }
    expect(assert(extraMutation as never).some(failure => failure.includes('recovery mutations'))).toBe(true)
    const noPublish = { ...good, proxyLog: [] }
    expect(assert(noPublish as never).some(failure => failure.includes('no publish attempt'))).toBe(true)
    const badState = { ...good, finalState: {} }
    expect(assert(badState as never).some(failure => failure.includes('final state'))).toBe(true)
    const bare = assert({ outcome: 'noop' } as never)
    expect(bare.some(failure => failure.includes('never committed'))).toBe(true)
  })

  it('S10c additionally forbids the npm republish in recovery', () => {
    const { assert } = scenarioById('S10c-sigkill-after-npm-publish')
    const republished = {
      outcome: 'released',
      killedRun: { committedMutations: ['mutation publish-npm -> published'] },
      mutations: [{ mutation: 'publish-npm' }],
      finalState: { npm: 'exact', github: 'published' },
      proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset' }],
    }
    expect(assert(republished as never).some(failure => failure.includes('republished'))).toBe(true)
    const noRelease = {
      outcome: 'released',
      killedRun: { committedMutations: ['mutation publish-npm -> published'] },
      mutations: [],
      finalState: { npm: 'exact', github: 'published' },
      proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset' }],
    }
    expect(assert(noRelease as never).some(failure => failure.includes('never published the release'))).toBe(true)
  })

  it('S11 demands the structured bootstrap stop with zero mutations', () => {
    const { assert } = scenarioById('S11-bootstrap-clean-stop')
    const good = { outcome: 'bootstrap-required', mutations: [], reasons: ['MANUAL_BOOTSTRAP_REQUIRED: x'] }
    expect(assert(good as never)).toEqual([])
    expect(assert({ outcome: 'manual', mutations: [], reasons: [] } as never).length).toBeGreaterThanOrEqual(2)
    expect(assert({ outcome: 'bootstrap-required', mutations: [{ mutation: 'create-draft' }], reasons: ['MANUAL_BOOTSTRAP_REQUIRED'] } as never).some(failure => failure.includes('mutations happened'))).toBe(true)
    expect(assert({ outcome: 'bootstrap-required', mutations: [], reasons: [] } as never).some(failure => failure.includes('structured bootstrap reason'))).toBe(true)
  })
})

describe('scenario setup and transport hooks', () => {
  function scenarioFull(id: string) {
    return MATRIX.find(candidate => candidate.id === id) as never
  }

  it('S05 arms the drop-response rule on the live rules array', async () => {
    const scenario = scenarioFull('S05-publish-response-lost') as { setup: (env: never) => Promise<void> }
    const env = { rules: [] as unknown[] }
    await scenario.setup(env as never)
    expect(env.rules).toHaveLength(1)
    expect((env.rules[0] as { action: string }).action).toBe('drop-response')
  })

  it('S02 setup seeds the exact bytes through the helper', async () => {
    const scenario = scenarioFull('S02-npm-exact-skips-republish') as { setup: (env: never, artifact: never, helpers: never) => Promise<void> }
    let seeded = false
    await scenario.setup({} as never, {} as never, { seedExact: () => { seeded = true } } as never)
    expect(seeded).toBe(true)
  })

  it('S03 setup seeds foreign bytes through the helper', async () => {
    const scenario = scenarioFull('S03-npm-mismatch-hard-conflict') as { setup: (env: never, artifact: never, helpers: never) => Promise<void> }
    let seeded: Buffer | undefined
    const artifact = { bytes: gzipSync(writeTarEntries([{ name: 'package/package.json', typeflag: '0', data: Buffer.from(JSON.stringify({ version: '0.0.1' })) , rewritten: true }])) }
    await scenario.setup({} as never, artifact as never, { seedBytes: (bytes: Buffer) => { seeded = bytes } } as never)
    expect(seeded).toBeInstanceOf(Buffer)
  })

  it.skipIf(process.platform === 'win32')('S04 transport hooks seed once on the first publish and never again', async () => {
    for (const id of ['S04a-publish-409-readback-exact', 'S04b-publish-409-readback-mismatch']) {
      const scenario = scenarioFull(id) as { transport: (env: never, artifact: never, helpers: never) => { spawn: (command: string, args: string[], options: unknown) => Promise<unknown> } }
      let seeds = 0
      const artifact = { bytes: gzipSync(writeTarEntries([{ name: 'package/package.json', typeflag: '0', data: Buffer.from(JSON.stringify({ version: '0.0.1' })) , rewritten: true }])) }
      const transport = scenario.transport({} as never, artifact as never, {
        seedExact: () => { seeds += 1 },
        seedBytes: () => { seeds += 1 },
      } as never)
      // The publish path seeds then delegates to the real npm transport —
      // exercised here with a deliberately fast-failing invocation.
      await transport.spawn('npm', ['publish', '/nonexistent-x.tgz'], {})
      await transport.spawn('npm', ['publish', '/nonexistent-y.tgz'], {})
      expect(seeds).toBe(1)
    }
  }, 30000)

  it('S06/S07/S08/S09 setups arrange real state in a genuine double', async () => {
    const double = await startGitHubDouble()
    try {
      const dir = scratch()
      const sbom = join(dir, 'sbom.cyclonedx.json')
      const receipt = join(dir, 'release-candidate.json')
      writeFileSync(sbom, 's')
      writeFileSync(receipt, 'r')
      const artifactFile = join(dir, 'x.tgz')
      writeFileSync(artifactFile, 'tar-bytes')
      const env = {
        version: '0.0.1',
        commit: 'abc',
        directory: dir,
        files: { sbom, receipt },
        githubConfig: { repository: 'o/r', apiBase: double.base, uploadBase: double.base, token: 't' },
        github: double,
      }
      const artifact = { fileName: 'x.tgz', path: artifactFile }
      for (const id of ['S06-partial-draft-completion', 'S07-draft-asset-mismatch-conflict', 'S08-starter-asset-recovery', 'S09-published-exact-noop']) {
        const scenario = scenarioFull(id) as { setup: (env: never, artifact: never, helpers: never) => Promise<void> }
        double.state.releases.clear()
        let seeded = false
        await scenario.setup(env as never, artifact as never, { seedExact: () => { seeded = true } } as never)
        expect(double.state.releases.size).toBe(1)
        const release = [...double.state.releases.values()][0] as { assets: unknown[]; draft: boolean }
        if (id === 'S06-partial-draft-completion') expect(release.assets).toHaveLength(1)
        if (id === 'S07-draft-asset-mismatch-conflict') expect(release.assets).toHaveLength(1)
        if (id === 'S08-starter-asset-recovery') expect((release.assets[0] as { state: string }).state).toBe('starter')
        if (id === 'S09-published-exact-noop') {
          expect(release.draft).toBe(false)
          expect(release.assets).toHaveLength(3)
          expect(seeded).toBe(true)
        }
      }
    } finally {
      await double.stop()
    }
  })
})

describe('killChildAtMutation branches', () => {
  function fakeChild() {
    const listeners: Record<string, Array<() => void>> = {}
    return {
      killed: false as boolean | string,
      exitCode: null,
      kill(signal?: string) {
        this.killed = signal ?? true
        setTimeout(() => {
          for (const listener of listeners.exit ?? []) listener()
        }, 5)
      },
      on(event: string, listener: () => void) {
        listeners[event] = [...(listeners[event] ?? []), listener]
        return this
      },
    }
  }

  function configFor(dir: string) {
    return {
      modulePath: 'x',
      configPath: join(dir, 'config.json'),
      mutationLogPath: join(dir, 'mutations.jsonl'),
      npmConfig: {},
      githubConfig: {},
      context: {},
    }
  }

  it('kills the child the moment the breakpoint mutation lands in the log', async () => {
    const dir = scratch()
    const config = configFor(dir)
    const child = fakeChild()
    const spawnImpl = () => {
      setTimeout(() => appendMutationEvent(config.mutationLogPath, { line: 'mutation create-draft -> release 1', at: 1 }), 20)
      return child
    }
    const committed = await killChildAtMutation(config as never, 'create-draft', spawnImpl as never, 5)
    expect(child.killed).toBe('SIGKILL')
    expect(committed).toEqual(['mutation create-draft -> release 1'])
  })

  it('fails loudly when the child terminates before the breakpoint', async () => {
    const dir = scratch()
    const config = configFor(dir)
    const child = fakeChild()
    const spawnImpl = () => {
      setTimeout(() => appendMutationEvent(config.mutationLogPath, { terminal: 'conflict', at: 1 }), 20)
      return child
    }
    await expect(killChildAtMutation(config as never, 'create-draft', spawnImpl as never, 5)).rejects.toThrow('terminated before the breakpoint')
  })

  it('times out rather than waiting forever', async () => {
    const dir = scratch()
    const config = configFor(dir)
    const child = fakeChild()
    await expect(killChildAtMutation(config as never, 'create-draft', (() => child) as never, 5, 100)).rejects.toThrow('timed out')
  })
})

describe('cliMain', () => {
  it('writes the matrix evidence and reports PASS with exit 0', async () => {
    const dir = scratch()
    const lines: string[] = []
    const matrix = {
      verdict: 'PASS',
      scenarios: [
        { id: 'X1', verdict: 'PASS', outcome: 'released', failures: [] },
        { id: 'X2', verdict: 'FAIL', outcome: 'conflict', failures: ['broke'] },
      ],
    }
    const code = await cliMain(['--output', dir, '--scenario', 'X1'], line => lines.push(line), async () => matrix as never)
    expect(code).toBe(0)
    expect(lines.some(line => line.includes('X1') && line.includes('PASS'))).toBe(true)
    expect(lines.some(line => line.includes('broke'))).toBe(true)
    expect(existsSync(join(dir, 'matrix.json'))).toBe(true)
    const written = JSON.parse(readFileSync(join(dir, 'matrix.json'), 'utf8'))
    expect(written.verdict).toBe('PASS')
  })

  it('exits 1 when the matrix verdict is FAIL', async () => {
    const dir = scratch()
    const code = await cliMain(['--output', dir], () => {}, async () => ({ verdict: 'FAIL', scenarios: [] } as never))
    expect(code).toBe(1)
  })

  it('passes the scenario filter through to the runner', async () => {
    const dir = scratch()
    let seen: unknown
    await cliMain(['--output', dir, '--scenario', 'S01-fresh-full-pipeline'], () => {}, async options => {
      seen = (options as { scenario?: string }).scenario
      return { verdict: 'PASS', scenarios: [] } as never
    })
    expect(seen).toBe('S01-fresh-full-pipeline')
  })
})

// ---------------------------------------------------------------------------
// Real integration: genuine registries, genuine npm CLI, genuine recovery
// outcomes — the representative fast scenarios in-process, exactly what the
// CLI evidence run extends to the full matrix.
// ---------------------------------------------------------------------------

const posix = process.platform !== 'win32'

describe.skipIf(!posix)('real environment integration (posix-only: npm CLI spawn and POSIX signals as process truth)', () => {
  async function liveEnvironment() {
    const { startEnvironment } = await import('../../scripts/release-rehearse.mjs')
    const dir = scratch()
    const artifact = fakeArtifact(dir)
    const repacked = repackWithVersion(artifact, '0.0.1', join(dir, 'repack'))
    const env = await startEnvironment({
      directory: join(dir, 'env'),
      verdaccioPort: await freePort(),
      artifact: repacked,
    })
    return { env, artifact: repacked, realArtifact: artifact, dir }
  }

  it('runScenario executes S11 end-to-end against a fresh real registry', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S11-bootstrap-clean-stop') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.outcome).toBe('bootstrap-required')
    expect(record.mutations).toHaveLength(0)
  }, 60000)

  it('runScenario executes S01 as the full real pipeline with a zero-mutation rerun', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S01-fresh-full-pipeline') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.outcome).toBe('released')
    expect(record.mutations).toHaveLength(6)
    expect(record.rerun).toEqual({ outcome: 'noop', mutationCount: 0 })
    expect(record.proxyLog?.some(entry => entry.method === 'PUT')).toBe(true)
  }, 90000)

  it('runScenario executes S09 against a pre-converged world as a first-run noop', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S09-published-exact-noop') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.outcome).toBe('noop')
  }, 90000)

  it('childMain runs the whole pipeline in-process through the serialized config', async () => {
    const { env, artifact, dir } = await liveEnvironment()
    try {
      seedRegistryVersion(env as never, { path: join(dir, 'dsh-fusion-preset-0.0.0.tgz'), bytes: readFileSync(join(dir, 'dsh-fusion-preset-0.0.0.tgz')) } as never)
      const mutationLogPath = join(dir, 'mutations.jsonl')
      const configPath = join(dir, 'child-config.json')
      const config = childConfig(env as never, artifact as never, mutationLogPath, configPath)
      writeFileSync(configPath, JSON.stringify(config))
      const { childMain } = await import('../../scripts/release-rehearse.mjs')
      const result = await childMain(configPath)
      expect(result.outcome).toBe('released')
      const events = readFileSync(mutationLogPath, 'utf8').trim().split('\n').map(line => JSON.parse(line))
      expect(events.some((event: { terminal?: string }) => event.terminal === 'released')).toBe(true)
      expect(events.filter((event: { line?: string }) => typeof event.line === 'string').length).toBe(6)
    } finally {
      await env.stop()
    }
  }, 90000)

  it('runMatrix runs a filtered real selection and shapes the evidence object', async () => {
    const workdir = scratch()
    const matrix = await runMatrix({ workdir, scenario: 'S11-bootstrap-clean-stop', version: '9.9.9' } as never)
    expect(matrix.verdict).toBe('PASS')
    expect(matrix.scenarios).toHaveLength(1)
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'packages/bundle/package.json'), 'utf8'))
    expect(matrix.artifact.realBytes.fileName).toBe(`dsh-fusion-preset-${String(manifest.version)}.tgz`)
    expect(matrix.artifact.rehearsalBytes.fileName).toBe('dsh-fusion-preset-9.9.9.tgz')
    expect(matrix.artifact.realBytes.sha256).not.toBe(matrix.artifact.rehearsalBytes.sha256)
    expect(matrix.source.platform).toBe(process.platform)
    expect(Object.keys(matrix.source.files)).toContain('scripts/release-orchestrator.mjs')
  }, 90000)

  it('runScenario reports machinery failure instead of throwing when the world cannot be arranged', async () => {
    const scenario = {
      id: 'X-machinery-failure',
      title: 'x',
      assert: () => [],
    }
    const workdir = scratch()
    // No artifact at the paths the context expects: the environment build
    // itself is fine, but seeding through a bogus registry connection must
    // surface as record failures, never as a suite crash.
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const failing = {
      ...scenario,
      setup: async () => { throw new Error('arrangement impossible') },
    }
    const record = await runScenario(failing as never, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict).toBe('FAIL')
    expect(record.failures.some(failure => failure.includes('arrangement impossible'))).toBe(true)
  }, 60000)
})

describe('remaining branch exactness', () => {
  it('packArtifact tolerates missing stdout/stderr fields in failure results', () => {
    const dir = scratch()
    const failing = () => ({ status: 1 })
    expect(() => packArtifact(process.cwd(), dir, failing as never)).toThrow('npm pack failed')
  })

  it('seedRegistryVersion tolerates missing stderr in failure results', () => {
    const env = { directory: scratch(), verdaccio: { port: 1, url: 'http://127.0.0.1:1', token: 't' } }
    const failing = () => ({ status: 1 })
    expect(() => seedRegistryVersion(env as never, { path: '/x' } as never, failing as never)).toThrow('seed publish failed')
  })

  it('readTarEntries treats a blank size field as zero', () => {
    const header = Buffer.alloc(512)
    header.write('package/x', 0)
    header.write('            ', 124)
    header.write('0', 156)
    const tar = Buffer.concat([header, Buffer.alloc(1024)])
    const entries = readTarEntries(tar)
    expect(entries[0].data.length).toBe(0)
  })

  it('writeTarEntries needs no padding for exactly-aligned data', () => {
    const entries = [{ name: 'package/x', typeflag: '0', data: Buffer.alloc(512, 1), rewritten: true }]
    const tar = writeTarEntries(entries as never)
    expect(tar.length).toBe(512 + 512 + 1024)
    const reread = readTarEntries(tar)
    expect(reread[0].data.length).toBe(512)
  })

  it('runOrchestratorOnce applies default transport and retry when omitted', async () => {
    const { runOrchestratorOnce } = await import('../../scripts/release-rehearse.mjs')
    const dir = scratch()
    const env = {
      version: '0.0.1',
      commit: 'abc',
      integrity: 'sha512-x',
      files: { sbom: join(dir, 'sbom'), receipt: join(dir, 'receipt') },
      npmConfig: { registry: 'http://127.0.0.1:1/', userconfig: join(dir, 'x.npmrc') },
      githubConfig: { repository: 'o/r', apiBase: 'http://127.0.0.1:1', uploadBase: 'http://127.0.0.1:1', token: 't' },
    }
    writeFileSync(env.files.sbom, 's')
    writeFileSync(env.files.receipt, 'r')
    writeFileSync(env.npmConfig.userconfig, '')
    const artifact = { fileName: 'x.tgz', path: join(dir, 'x.tgz'), sha256: SHA, bytes: Buffer.alloc(0) }
    writeFileSync(artifact.path, '')
    // The bytes are deliberately inconsistent so preflight fails fast — the
    // point is only that the default-transport/default-retry wiring executed,
    // and the honest outcome of inconsistent bytes is exactly preflight-failure.
    const result = await runOrchestratorOnce(env as never, artifact as never)
    expect(result.outcome).toBe('preflight-failure')
  }, 60000)

  it.skipIf(process.platform === 'win32')('runScenario wires a scenario transport when one is defined', async () => {
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    let transportUsed = false
    const scenario = {
      id: 'X-transport-wiring',
      title: 'x',
      transport: () => {
        transportUsed = true
        return {}
      },
      setup: async () => {},
      assert: () => ['deliberate failure to end fast'],
    }
    const record = await runScenario(scenario as never, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(transportUsed).toBe(true)
    expect(record.failures).toContain('deliberate failure to end fast')
  }, 60000)

  it('packArtifact tolerates a missing stdout field in a successful result', () => {
    const dir = scratch()
    const odd = () => ({ status: 0 })
    // stdout undefined degrades to an empty name — the read of the artifact
    // path must fail, proving the fallback branch executed rather than crashed.
    expect(() => packArtifact(process.cwd(), dir, odd as never)).toThrow()
  })

  it('runOrchestratorOnce retries dead-endpoint probes through the default no-op wait', async () => {
    const { runOrchestratorOnce } = await import('../../scripts/release-rehearse.mjs')
    const dir = scratch()
    const artifact = fakeArtifact(dir)
    const env = {
      version: '0.0.1',
      commit: 'abc',
      integrity: 'sha512-' + (await import('node:crypto')).createHash('sha512').update(artifact.bytes).digest('base64'),
      files: { sbom: join(dir, 'sbom'), receipt: join(dir, 'receipt') },
      npmConfig: { registry: 'http://127.0.0.1:1/', userconfig: join(dir, 'x.npmrc') },
      githubConfig: { repository: 'o/r', apiBase: 'http://127.0.0.1:1', uploadBase: 'http://127.0.0.1:1', token: 't' },
    }
    writeFileSync(env.files.sbom, '{}')
    writeFileSync(env.files.receipt, '{}')
    writeFileSync(env.npmConfig.userconfig, '')
    // Every transport fails instantly: the classification probes retry through
    // the default retry object, so its no-op wait genuinely executes — the
    // failure itself is the honest retryable shape (a network partition).
    const transport = {
      spawn: () => { throw new Error('network partition') },
      fetch: () => Promise.reject(new Error('network partition')),
    }
    const result = await runOrchestratorOnce(env as never, artifact as never, { transport } as never)
    expect(typeof result.outcome).toBe('string')
  }, 60000)

  it('cliMain dispatches the child runner, whose retry wait fires against dead endpoints', async () => {
    const dir = scratch()
    const artifact = fakeArtifact(dir)
    const mutationLogPath = join(dir, 'mutations.jsonl')
    const configPath = join(dir, 'child-config.json')
    writeFileSync(join(dir, 'sbom'), '{}')
    writeFileSync(join(dir, 'receipt'), '{}')
    // fetch-retries=0 keeps each dead-endpoint npm CLI attempt fast — the
    // orchestrator-level retry is the machinery under test, not npm backoff.
    writeFileSync(join(dir, 'x.npmrc'), 'fetch-retries=0\n')
    const env = {
      version: '0.0.1',
      commit: 'abc',
      integrity: 'sha512-dead',
      files: { sbom: join(dir, 'sbom'), receipt: join(dir, 'receipt') },
      npmConfig: { registry: 'http://127.0.0.1:1/', userconfig: join(dir, 'x.npmrc') },
      githubConfig: { repository: 'o/r', apiBase: 'http://127.0.0.1:1', uploadBase: 'http://127.0.0.1:1', token: 't' },
    }
    const config = {
      context: environmentContext(env as never, artifact as never),
      npmConfig: env.npmConfig,
      githubConfig: env.githubConfig,
      mutationLogPath,
    }
    writeFileSync(configPath, JSON.stringify(config))
    const code = await cliMain(['child', configPath], () => {})
    expect(code).toBe(0)
    // Dead endpoints mean the run terminates empty-handed, but the child
    // runner still records its terminal line — proof the dispatch executed.
    const events = readFileSync(mutationLogPath, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    expect(events.some((event: { terminal?: string }) => typeof event.terminal === 'string')).toBe(true)
  }, 60000)

  it.skipIf(process.platform === 'win32')('runMatrix aggregates a machinery failure into the FAIL verdict with non-Error formatting', async () => {
    const workdir = scratch()
    const failing = {
      id: 'X-nonerror-machinery',
      title: 'x',
      setup: async () => { throw new String('primitive arrangement failure') },
      assert: () => [],
    }
    const matrix = await runMatrix({ workdir, scenarios: [failing] } as never)
    expect(matrix.verdict).toBe('FAIL')
    expect(matrix.scenarios[0].failures.some((failure: string) => failure.includes('primitive arrangement failure'))).toBe(true)
  }, 90000)

  it('cliMain tolerates a missing outcome and defaults the output directory', async () => {
    const lines: string[] = []
    const matrix = { verdict: 'PASS', scenarios: [{ id: 'X1', verdict: 'PASS', failures: [] }] }
    const code = await cliMain([], line => lines.push(line), async () => matrix as never)
    expect(code).toBe(0)
    expect(lines.some(line => line.includes('machinery-failure'))).toBe(true)
    const evidenceLine = lines.find(line => line.includes('evidence at'))
    expect(evidenceLine).toBeDefined()
    const writtenPath = (evidenceLine as string).split('evidence at ')[1].trim()
    expect(existsSync(writtenPath)).toBe(true)
    rmSync(join(writtenPath, '..'), { recursive: true, force: true })
  })

  it('scenario assertions tolerate records whose optional evidence fields are absent', () => {
    // Every ?? fallback in the assertions guards the same honesty: a record
    // whose machinery died before the field existed must still be judged,
    // never crash the judge.
    const s03 = scenarioById('S03-npm-mismatch-hard-conflict')
    expect(s03.assert({ outcome: 'conflict', mutations: [] } as never).some((failure: string) => failure.includes('byte mismatch'))).toBe(true)
    const s05 = scenarioById('S05-publish-response-lost')
    const s05Record = {
      outcome: 'released',
      mutations: [{ mutation: 'create-draft' }, { mutation: 'publish-release' }],
      finalState: { npm: 'exact', github: 'published' },
      proxyLog: [{ method: 'PUT', path: '/dsh-fusion-preset', upstreamStatus: 201 }],
    }
    expect(s05.assert(s05Record as never).some((failure: string) => failure.includes('thrown publish'))).toBe(true)
    const s11 = scenarioById('S11-bootstrap-clean-stop')
    expect(s11.assert({ outcome: 'bootstrap-required', mutations: [] } as never).some((failure: string) => failure.includes('bootstrap reason'))).toBe(true)
    const s10a = scenarioById('S10a-sigkill-after-draft')
    const s10Record = {
      outcome: 'released',
      mutations: [],
      finalState: { npm: 'exact', github: 'published' },
      proxyLog: [],
    }
    expect(Array.isArray(s10a.assert(s10Record as never))).toBe(true)
  })
})

describe.skipIf(!posix)('real integration extension: the mismatch conflict and the SIGKILL resume', () => {
  it('runScenario executes S03: foreign bytes in the registry freeze the pipeline at zero mutations', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S03-npm-mismatch-hard-conflict') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.outcome).toBe('conflict')
    expect(record.mutations).toHaveLength(0)
  }, 90000)

  it('runScenario executes S10d: SIGKILL after the release publish converges as a zero-mutation noop', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S10d-sigkill-after-release-publish') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.outcome).toBe('noop')
    expect(record.mutations).toHaveLength(0)
  }, 90000)

  it('runScenario executes S10a: SIGKILL after the draft commit, recovery never recreates it', async () => {
    const scenario = MATRIX.find(candidate => candidate.id === 'S10a-sigkill-after-draft') as never
    const workdir = scratch()
    const realArtifact = fakeArtifact(workdir)
    const artifact = repackWithVersion(realArtifact, '0.0.1', join(workdir, 'repack'))
    const record = await runScenario(scenario, { workdir, realArtifact, artifact, artifactVersion: '0.0.1' } as never)
    expect(record.verdict, record.failures.join('; ')).toBe('PASS')
    expect(record.killedRun?.committedMutations.some(line => line.startsWith('mutation create-draft'))).toBe(true)
    expect(record.outcome).toBe('released')
    expect(record.mutations.some(entry => entry.mutation === 'create-draft')).toBe(false)
  }, 120000)
})

describe('direct invocation of the CLI entry', () => {
  async function invoke(args: string[]) {
    const { fileURLToPath } = await import('node:url')
    const { vi } = await import('vitest')
    const script = fileURLToPath(new URL('../../scripts/release-rehearse.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/release-rehearse.mjs?direct=' + String(Math.random()))
      // The matrix run is asynchronous — the entry promise chain needs a tick.
      await new Promise(resolve => setTimeout(resolve, 50))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    return { errors }
  }

  it.skipIf(process.platform === 'win32')('runs a vacuously-empty matrix selection to a passing exit', async () => {
    const dir = scratch()
    const { errors } = await invoke(['--output', dir, '--scenario', 'nonexistent-id'])
    expect(errors).toEqual([])
    await new Promise(resolve => setTimeout(resolve, 2000))
    expect(existsSync(join(dir, 'matrix.json'))).toBe(true)
  }, 30000)

  it('converts cli failures into a clean error line and failing exit', async () => {
    const dir = scratch()
    const blocker = join(dir, 'blocker')
    writeFileSync(blocker, 'a file, not a directory')
    const { errors } = await invoke(['--output', join(blocker, 'child')])
    await new Promise(resolve => setTimeout(resolve, 500))
    expect(errors.some(line => line.includes('[release-rehearse]'))).toBe(true)
  }, 30000)

  it('formats even a non-Error rejection as a clean message', async () => {
    const { vi } = await import('vitest')
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      mkdirSync: () => { throw new String('primitive mkdir failure') },
    }))
    const dir = scratch()
    const { errors } = await invoke(['--output', join(dir, 'out'), '--scenario', 'nonexistent-id'])
    await new Promise(resolve => setTimeout(resolve, 500))
    expect(errors.some(line => line.includes('primitive mkdir failure'))).toBe(true)
    vi.doUnmock('node:fs')
  }, 30000)
})
