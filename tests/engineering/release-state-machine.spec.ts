/**
 * Branch-exact tests of the pure release recovery decision core. Every row
 * of the M8-F recovery decision table is exercised here in both polarities;
 * the orchestrator spec composes these decisions into end-to-end recovery.
 */
import { describe, expect, it } from 'vitest'
import { assetStatus, BOOTSTRAP_VERSION, expectedAssets, nextAction, PIPELINE_ORDER } from '../../scripts/release-state-machine.mjs'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)

function assets() {
  return [
    { name: 'dsh-fusion-preset-0.0.1.tgz', sha256: A, primary: true },
    { name: 'sbom.cyclonedx.json', sha256: B, primary: false },
    { name: 'release-candidate.json', sha256: C, primary: false },
  ]
}

function context(overrides: Record<string, unknown> = {}) {
  return { version: '0.0.1', assets: assets(), ...overrides } as never
}

function remoteAssets(entries: Array<[string, { state: string; sha256?: string }]>) {
  return new Map(entries)
}

function completeRemote() {
  return remoteAssets([
    ['dsh-fusion-preset-0.0.1.tgz', { state: 'uploaded', sha256: A }],
    ['sbom.cyclonedx.json', { state: 'uploaded', sha256: B }],
    ['release-candidate.json', { state: 'uploaded', sha256: C }],
  ])
}

describe('expectedAssets', () => {
  it('derives the three release assets with the tarball as primary', () => {
    const list = expectedAssets(
      { artifact: { fileName: 'x.tgz', compressedSha256: A } },
      { 'sbom.cyclonedx.json': B, 'release-candidate.json': C },
    )
    expect(list).toEqual([
      { name: 'x.tgz', sha256: A, primary: true },
      { name: 'sbom.cyclonedx.json', sha256: B, primary: false },
      { name: 'release-candidate.json', sha256: C, primary: false },
    ])
  })

  it('derives release assets from the receipt asset inventory when present', () => {
    const list = expectedAssets(
      {
        artifact: { fileName: 'x.tgz', compressedSha256: A },
        assets: [
          null,
          'not-an-object',
          { name: 'NOTICE', role: 'notice', releaseAsset: false, sha256: 'd'.repeat(64) },
          { name: 'x.tgz', role: 'tarball', releaseAsset: true, sha256: A },
          { name: 'sbom.cyclonedx.json', role: 'sbom', releaseAsset: true, sha256: B },
          { name: 'release-candidate.json', role: 'receipt', releaseAsset: true, selfReferential: true },
        ],
      },
      { 'release-candidate.json': C },
    )
    expect(list).toEqual([
      { name: 'x.tgz', sha256: A, primary: true },
      { name: 'sbom.cyclonedx.json', sha256: B, primary: false },
      { name: 'release-candidate.json', sha256: C, primary: false },
    ])
    expect(() => expectedAssets(
      { artifact: { fileName: 'x.tgz', compressedSha256: A }, assets: [{ name: 'release-candidate.json', role: 'receipt', releaseAsset: true, selfReferential: true }] },
      {},
    )).toThrow('no local digest computed for release-candidate.json')
    expect(() => expectedAssets(
      { artifact: { fileName: 'x.tgz', compressedSha256: A }, assets: [{ name: 'sbom.cyclonedx.json', role: 'sbom', releaseAsset: true }] },
      {},
    )).toThrow('no local digest computed for sbom.cyclonedx.json')
  })

  it('fails closed on a receipt without the artifact facts', () => {
    expect(() => expectedAssets({ artifact: {} }, {} as never)).toThrow('no artifact.fileName')
    expect(() => expectedAssets({}, {} as never)).toThrow('no artifact.fileName')
    expect(() => expectedAssets({ artifact: { fileName: 'x.tgz' } }, {} as never)).toThrow('no artifact.compressedSha256')
    expect(() => expectedAssets({ artifact: { fileName: 'x.tgz', compressedSha256: A } }, {} as never)).toThrow('no local digest computed for sbom.cyclonedx.json')
    expect(() => expectedAssets({ artifact: { fileName: 'x.tgz', compressedSha256: A } }, { 'sbom.cyclonedx.json': B } as never)).toThrow('no local digest computed for release-candidate.json')
    expect(() => expectedAssets({ artifact: {} as never }, {} as never)).toThrow('no artifact.fileName')
  })
})

describe('assetStatus', () => {
  const expected = { name: 'x', sha256: A, primary: true }

  it('classifies absent, starter, unknown, exact and mismatch', () => {
    expect(assetStatus(expected, new Map()).status).toBe('absent')
    expect(assetStatus(expected, new Map([['x', { state: 'starter' }]])).status).toBe('starter')
    expect(assetStatus(expected, new Map([['x', { state: 'uploaded' }]])).status).toBe('unknown')
    expect(assetStatus(expected, new Map([['x', { state: 'uploaded', sha256: A }]])).status).toBe('exact')
    expect(assetStatus(expected, new Map([['x', { state: 'uploaded', sha256: B }]])).status).toBe('mismatch')
  })
})

describe('nextAction zero-mutation terminals', () => {
  it('treats an npm mismatch as a hard conflict no matter what GitHub looks like', () => {
    for (const github of [
      { kind: 'absent' },
      { kind: 'unknown' },
      { kind: 'draft', assets: completeRemote() },
      { kind: 'published', assets: completeRemote() },
    ]) {
      const action = nextAction({ npm: { kind: 'mismatch' }, github: github as never }, context())
      expect(action.type).toBe('conflict')
      expect((action as { reasons: string[] }).reasons[0]).toContain('different bytes')
    }
  })

  it('treats unclassifiable remotes as manual judgment', () => {
    const npmUnknown = nextAction({ npm: { kind: 'unknown' }, github: { kind: 'absent' } }, context())
    expect(npmUnknown.type).toBe('manual')
    const ghUnknown = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'unknown' } }, context())
    expect(ghUnknown.type).toBe('manual')
    expect((ghUnknown as { reasons: string[] }).reasons[0]).toContain('GitHub')
  })

  it('never auto-publishes the bootstrap version or a never-published package', () => {
    expect(BOOTSTRAP_VERSION).toBe('0.0.0')
    for (const npm of [{ kind: 'package-absent' }, { kind: 'version-absent' }]) {
      const action = nextAction({ npm: npm as never, github: { kind: 'absent' } }, context({ version: '0.0.0' }))
      expect(action.type).toBe('bootstrap-required')
    }
    const later = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'absent' } }, context())
    expect(later.type).not.toBe('bootstrap-required')
    const absentNonBootstrap = nextAction({ npm: { kind: 'package-absent' }, github: { kind: 'absent' } }, context())
    expect(absentNonBootstrap.type).toBe('manual')
    expect((absentNonBootstrap as { reasons: string[] }).reasons[0]).toContain('only the 0.0.0 bootstrap version')
  })
})

describe('nextAction under a published release', () => {
  it('is done when npm and every asset are exact', () => {
    const action = nextAction(
      { npm: { kind: 'exact' }, github: { kind: 'published', assets: completeRemote() } },
      context(),
    )
    expect(action.type).toBe('done')
  })

  it('conflicts when npm is absent under a published release — the pipeline publishes npm first', () => {
    const action = nextAction(
      { npm: { kind: 'version-absent' }, github: { kind: 'published', assets: completeRemote() } },
      context(),
    )
    expect(action.type).toBe('conflict')
    expect((action as { reasons: string[] }).reasons[0]).toContain('external')
    const packageAbsent = nextAction(
      { npm: { kind: 'package-absent' }, github: { kind: 'published', assets: completeRemote() } },
      context({ version: '0.0.0' }),
    )
    expect(packageAbsent.type).toBe('conflict')
  })

  it('conflicts on any published asset gap because published is frozen by policy', () => {
    for (const entries of [
      [['dsh-fusion-preset-0.0.1.tgz', { state: 'uploaded', sha256: A }]],
      [
        ['dsh-fusion-preset-0.0.1.tgz', { state: 'uploaded', sha256: A }],
        ['sbom.cyclonedx.json', { state: 'uploaded', sha256: B }],
        ['release-candidate.json', { state: 'uploaded', sha256: '0'.repeat(64) }],
      ],
      [
        ['dsh-fusion-preset-0.0.1.tgz', { state: 'starter' }],
        ['sbom.cyclonedx.json', { state: 'uploaded', sha256: B }],
        ['release-candidate.json', { state: 'uploaded', sha256: C }],
      ],
      [
        ['dsh-fusion-preset-0.0.1.tgz', { state: 'uploaded' }],
        ['sbom.cyclonedx.json', { state: 'uploaded', sha256: B }],
        ['release-candidate.json', { state: 'uploaded', sha256: C }],
      ],
    ]) {
      const action = nextAction(
        { npm: { kind: 'exact' }, github: { kind: 'published', assets: remoteAssets(entries as never) } },
        context(),
      )
      expect(action.type).toBe('conflict')
      expect((action as { reasons: string[] }).reasons[0]).toContain('frozen by policy')
    }
  })
})

describe('nextAction with no release at all', () => {
  it('creates the draft first whether or not npm is already exact', () => {
    for (const npm of [{ kind: 'version-absent' }, { kind: 'exact' }]) {
      const action = nextAction({ npm: npm as never, github: { kind: 'absent' } }, context())
      expect(action.type).toBe('create-draft')
    }
  })
})

describe('nextAction inside the draft', () => {
  it('conflicts on a draft asset mismatch — never overwritten automatically', () => {
    const remote = completeRemote()
    remote.set('sbom.cyclonedx.json', { state: 'uploaded', sha256: '0'.repeat(64) })
    const action = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'draft', assets: remote } }, context())
    expect(action.type).toBe('conflict')
    expect((action as { reasons: string[] }).reasons[0]).toContain('sbom.cyclonedx.json')
  })

  it('asks for manual judgment when a draft asset cannot be digest-classified', () => {
    const remote = completeRemote()
    remote.set('sbom.cyclonedx.json', { state: 'uploaded' })
    const action = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'draft', assets: remote } }, context())
    expect(action.type).toBe('manual')
  })

  it('deletes a leftover starter before uploading anything else', () => {
    const remote = remoteAssets([
      ['dsh-fusion-preset-0.0.1.tgz', { state: 'starter' }],
    ])
    const action = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'draft', assets: remote } }, context())
    expect(action).toEqual({ type: 'delete-starter-asset', name: 'dsh-fusion-preset-0.0.1.tgz' })
  })

  it('uploads the first absent asset in deterministic order', () => {
    const remote = remoteAssets([
      ['dsh-fusion-preset-0.0.1.tgz', { state: 'uploaded', sha256: A }],
    ])
    const action = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'draft', assets: remote } }, context())
    expect(action).toEqual({ type: 'upload-asset', name: 'sbom.cyclonedx.json' })
  })

  it('publishes npm only once the draft carries every asset exactly', () => {
    const action = nextAction({ npm: { kind: 'version-absent' }, github: { kind: 'draft', assets: completeRemote() } }, context())
    expect(action.type).toBe('publish-npm')
  })

  it('publishes the release only once npm reads back exact', () => {
    const action = nextAction({ npm: { kind: 'exact' }, github: { kind: 'draft', assets: completeRemote() } }, context())
    expect(action.type).toBe('publish-release')
  })
})

describe('the pipeline order constant', () => {
  it('pins the mutation order so documentation cannot drift', () => {
    expect(PIPELINE_ORDER).toEqual(['create-draft', 'delete-starter-asset', 'upload-asset', 'publish-npm', 'publish-release'])
  })
})
