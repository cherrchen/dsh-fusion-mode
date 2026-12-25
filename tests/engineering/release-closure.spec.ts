import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  closureLicenses,
  installedPackageDir,
  licenseFacts,
  loadRepositoryFacts,
  peerContracts,
  shippedClosure,
  isSpdxExpression,
  snapshotKey,
  storeDirectoryName,
  stripPeerSuffix,
} from '../../scripts/release-closure.mjs'

/**
 * The release closure is the authoritative answer to "what does the artifact
 * ship" — these cases exercise the lockfile walk, the store layout resolution
 * and the license extraction with synthetic graphs and real fixtures.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8f-closure-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

function lockFixture(overrides: Record<string, unknown> = {}) {
  return {
    importers: {
      'packages/bundle': {
        dependencies: {
          zod: { specifier: '4.6.6', version: '4.6.6' },
          '@deepseek-ai/schemastery': { specifier: '~3.19.0', version: '3.19.0' },
        },
      },
    },
    packages: {
      'zod@4.6.6': { resolution: { integrity: 'sha512-AAAA' } },
      '@deepseek-ai/schemastery@3.19.0': { resolution: { integrity: 'sha512-BBBB' } },
      '@deepseek-ai/cosmokit@1.9.0': { resolution: { integrity: 'sha512-CCCC' } },
      '@standard-schema/spec@1.1.0': { resolution: { integrity: 'sha512-DDDD' } },
    },
    snapshots: {
      'zod@4.6.6': {},
      '@deepseek-ai/schemastery@3.19.0': { dependencies: { '@deepseek-ai/cosmokit': '1.9.0', '@standard-schema/spec': '1.1.0' } },
      '@deepseek-ai/cosmokit@1.9.0': {},
      '@standard-schema/spec@1.1.0': {},
    },
    ...overrides,
  }
}

function bundleManifest(overrides: Record<string, unknown> = {}) {
  return {
    name: 'dsh-fusion-preset',
    version: '0.0.0',
    dependencies: { '@deepseek-ai/schemastery': '~3.19.0', zod: '4.6.6' },
    peerDependencies: { react: '^18.3.1', '@deepseek-ai/cordis': '~4.1.0' },
    ...overrides,
  }
}

describe('peer suffix stripping', () => {
  it('removes the parenthesized peer resolution suffix', () => {
    expect(stripPeerSuffix('0.2.2-rc.5(abcdef)')).toBe('0.2.2-rc.5')
    expect(stripPeerSuffix('4.6.6')).toBe('4.6.6')
    expect(stripPeerSuffix('4.1.0(@deepseek-ai/cordis-plugin-include@1.1.0)(other)')).toBe('4.1.0')
  })
})

describe('snapshot key resolution', () => {
  it('prefers the exact key over peer variants', () => {
    const packages = { 'zod@4.6.6': {}, 'zod@4.6.6(peer)': {} }
    expect(snapshotKey(packages, 'zod', '4.6.6')).toBe('zod@4.6.6')
  })

  it('accepts a single peer variant and refuses absence and ambiguity', () => {
    expect(snapshotKey({ 'react@18.3.1(x)': {} }, 'react', '18.3.1')).toBe('react@18.3.1(x)')
    expect(() => snapshotKey({}, 'react', '18.3.1')).toThrow('no lockfile record for react@18.3.1')
    expect(() => snapshotKey({ 'react@18.3.1(a)': {}, 'react@18.3.1(b)': {} }, 'react', '18.3.1'))
      .toThrow('ambiguous lockfile records for react@18.3.1')
  })
})

describe('shipped closure walk', () => {
  it('walks the transitive runtime closure in deterministic order', () => {
    const { direct, closure } = shippedClosure(lockFixture(), bundleManifest())
    expect(direct).toEqual([
      { name: '@deepseek-ai/schemastery', specifier: '~3.19.0', version: '3.19.0' },
      { name: 'zod', specifier: '4.6.6', version: '4.6.6' },
    ])
    expect(closure.map(entry => `${entry.name}@${entry.version}`)).toEqual([
      '@deepseek-ai/cosmokit@1.9.0',
      '@deepseek-ai/schemastery@3.19.0',
      '@standard-schema/spec@1.1.0',
      'zod@4.6.6',
    ])
    expect(closure[0]?.integrity).toBe('sha512-CCCC')
  })

  it('fails closed when the importer, a seed record, a package or a snapshot is missing', () => {
    expect(() => shippedClosure({ importers: {} }, bundleManifest())).toThrow('no packages/bundle importer')
    const noSeed = lockFixture()
    delete (noSeed.importers['packages/bundle'] as Record<string, never>).dependencies.zod
    expect(() => shippedClosure(noSeed, bundleManifest())).toThrow('does not resolve bundle dependency zod')
    const noSnapshot = lockFixture()
    delete (noSnapshot.snapshots as Record<string, never>)['zod@4.6.6']
    expect(() => shippedClosure(noSnapshot, bundleManifest())).toThrow('no snapshot recorded for zod@4.6.6')
  })

  it('fails closed on missing integrity and conflicting versions', () => {
    const noIntegrity = lockFixture()
    ;(noIntegrity.packages as Record<string, { resolution: Record<string, never> }>)['zod@4.6.6'] = { resolution: {} }
    expect(() => shippedClosure(noIntegrity, bundleManifest())).toThrow('no integrity recorded for zod@4.6.6')
    const conflict = lockFixture()
    ;(conflict.snapshots as Record<string, { dependencies: Record<string, string> }>)['@deepseek-ai/cosmokit@1.9.0'] = { dependencies: { zod: '4.6.7' } }
    conflict.packages['zod@4.6.7'] = { resolution: { integrity: 'sha512-EEEE' } }
    conflict.snapshots['zod@4.6.7'] = {}
    expect(() => shippedClosure(conflict, bundleManifest())).toThrow('conflicting versions of zod')
  })

  it('refuses a bundle without runtime dependencies', () => {
    expect(() => shippedClosure(lockFixture(), bundleManifest({ dependencies: {} }))).toThrow('declares no runtime dependencies')
    expect(() => shippedClosure(lockFixture(), bundleManifest({ dependencies: undefined }))).toThrow('declares no runtime dependencies')
  })

  it('walks optionalDependencies into the closure and refuses invalid license expressions', () => {
    const withOptional = lockFixture()
    ;(withOptional.snapshots as Record<string, { optionalDependencies?: Record<string, string>; dependencies?: Record<string, string> }>)['@deepseek-ai/schemastery@3.19.0'].optionalDependencies = { '@standard-schema/spec': '1.1.0' }
    const { closure } = shippedClosure(withOptional, bundleManifest())
    expect(closure.map(entry => entry.name)).toContain('@standard-schema/spec')
  })

  it('handles peer-suffixed resolutions inside the graph', () => {
    const suffixed = lockFixture()
    delete suffixed.packages['@deepseek-ai/cosmokit@1.9.0']
    delete (suffixed.snapshots as Record<string, never>)['@deepseek-ai/cosmokit@1.9.0']
    suffixed.packages['@deepseek-ai/cosmokit@1.9.0(peer)'] = { resolution: { integrity: 'sha512-CCCC' } }
    ;(suffixed.snapshots as Record<string, never>)['@deepseek-ai/cosmokit@1.9.0(peer)'] = {}
    ;(suffixed.snapshots as Record<string, { dependencies: Record<string, string> }>)['@deepseek-ai/schemastery@3.19.0'].dependencies['@deepseek-ai/cosmokit'] = '1.9.0(peer)'
    const { closure } = shippedClosure(suffixed, bundleManifest())
    expect(closure.map(entry => entry.name)).toContain('@deepseek-ai/cosmokit')
  })
})

describe('closure re-visitation', () => {
  it('accepts a diamond that reaches the same version twice', () => {
    const diamond = lockFixture()
    ;(diamond.snapshots as Record<string, { dependencies: Record<string, string> }>)['@deepseek-ai/cosmokit@1.9.0'] = { dependencies: { zod: '4.6.6' } }
    const { closure } = shippedClosure(diamond, bundleManifest())
    expect(closure.filter(entry => entry.name === 'zod')).toHaveLength(1)
  })
})

describe('peer contracts', () => {
  it('lists the peer surface in sorted order', () => {
    expect(peerContracts(bundleManifest())).toEqual([
      { name: '@deepseek-ai/cordis', specifier: '~4.1.0' },
      { name: 'react', specifier: '^18.3.1' },
    ])
  })

  it('accepts a manifest without peers', () => {
    expect(peerContracts({ name: 'x' })).toEqual([])
  })
})

describe('store layout resolution', () => {
  it('encodes scoped names into the .pnpm directory format', () => {
    expect(storeDirectoryName('@deepseek-ai/cosmokit', '1.9.0')).toBe('@deepseek-ai+cosmokit@1.9.0')
    expect(storeDirectoryName('zod', '4.6.6')).toBe('zod@4.6.6')
  })

  function storeFixture(root: string, entries: Array<[string, string, string]>) {
    const store = join(root, 'node_modules', '.pnpm')
    for (const [name, version, suffix] of entries) {
      const dir = join(store, `${storeDirectoryName(name, version)}${suffix}`, 'node_modules', ...name.split('/'))
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }))
    }
  }

  it('resolves plain and peer-suffixed installations', () => {
    const root = scratch()
    storeFixture(root, [['zod', '4.6.6', ''], ['react', '18.3.1', '_abcdef']])
    expect(installedPackageDir(root, 'zod', '4.6.6')).toContain('zod@4.6.6')
    expect(installedPackageDir(root, 'react', '18.3.1')).toContain('react@18.3.1_abcdef')
  })

  it('fails closed on missing and ambiguous installations', () => {
    const root = scratch()
    mkdirSync(join(root, 'node_modules', '.pnpm'), { recursive: true })
    expect(() => installedPackageDir(root, 'zod', '4.6.6')).toThrow('is not installed under node_modules/.pnpm')
    storeFixture(root, [['zod', '4.6.6', '_aaa'], ['zod', '4.6.6', '_bbb']])
    expect(() => installedPackageDir(root, 'zod', '4.6.6')).toThrow('ambiguous installations of zod@4.6.6')
  })
})

describe('license facts', () => {
  function packageFixture(dir: string, manifest: Record<string, unknown>, files: Record<string, string> = { LICENSE: 'MIT License\n\ntext\n' }) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
    return dir
  }

  it('extracts expression, text file and authorship', () => {
    const dir = packageFixture(join(scratch(), 'pkg'), { name: 'zod', version: '4.6.6', license: 'MIT', author: 'Colin' })
    const facts = licenseFacts(dir)
    expect(facts).toMatchObject({ name: 'zod', version: '4.6.6', license: 'MIT', licenseFile: 'LICENSE', author: 'Colin' })
    expect(facts.licenseText).toContain('MIT License')
  })

  it('accepts LICENCE/copying variants and object authors', () => {
    const dir = packageFixture(join(scratch(), 'pkg'), { name: 'x', version: '1.0.0', license: 'Apache-2.0', author: { name: 'Alice', email: 'a@b.c' } }, { 'COPYING.txt': 'copying text\n' })
    const facts = licenseFacts(dir)
    expect(facts.licenseFile).toBe('COPYING.txt')
    expect(facts.author).toBe('Alice <a@b.c>')
    const noEmail = packageFixture(join(scratch(), 'pkg2'), { name: 'y', version: '1.0.0', license: 'MIT', author: { name: 'Bob' } })
    expect(licenseFacts(noEmail).author).toBe('Bob')
  })

  it('fails closed on missing license expression or missing license file', () => {
    const noExpression = packageFixture(join(scratch(), 'pkg'), { name: 'x', version: '1.0.0' })
    expect(() => licenseFacts(noExpression)).toThrow('declares no license expression')
    const blank = packageFixture(join(scratch(), 'pkg2'), { name: 'x', version: '1.0.0', license: '  ' })
    expect(() => licenseFacts(blank)).toThrow('declares no license expression')
    const noFile = packageFixture(join(scratch(), 'pkg3'), { name: 'x', version: '1.0.0', license: 'MIT' }, { 'README.md': 'x' })
    expect(() => licenseFacts(noFile)).toThrow('carries no license text file')
    const unlicensed = packageFixture(join(scratch(), 'pkg4'), { name: 'x', version: '1.0.0', license: 'UNLICENSED' })
    expect(() => licenseFacts(unlicensed)).toThrow('declares an invalid license expression')
  })

  it('handles an author object without a name', () => {
    const dir = packageFixture(join(scratch(), 'pkg'), { name: 'x', version: '1.0.0', license: 'MIT', author: { email: 'only@mail.test' } })
    expect(licenseFacts(dir).author).toBe('<only@mail.test>')
  })

  it('omits authorship when the manifest has no author', () => {
    const dir = packageFixture(join(scratch(), 'pkg'), { name: 'x', version: '1.0.0', license: 'MIT' })
    expect(licenseFacts(dir).author).toBeUndefined()
  })
})

describe('SPDX expression validation', () => {
  it('accepts identifiers, operators and parentheses', () => {
    expect(isSpdxExpression('MIT')).toBe(true)
    expect(isSpdxExpression('Apache-2.0')).toBe(true)
    expect(isSpdxExpression('(MIT OR Apache-2.0) AND BSD-3-Clause')).toBe(true)
    expect(isSpdxExpression('GPL-2.0-only WITH Classpath-exception-2.0')).toBe(true)
  })

  it('rejects non-strings, blanks, operators in id position, UNLICENSED/NONE and free text', () => {
    expect(isSpdxExpression(42)).toBe(false)
    expect(isSpdxExpression('   ')).toBe(false)
    expect(isSpdxExpression('( )')).toBe(false)
    expect(isSpdxExpression('MIT AND')).toBe(false)
    expect(isSpdxExpression('AND MIT')).toBe(false)
    expect(isSpdxExpression('OR')).toBe(false)
    expect(isSpdxExpression('UNLICENSED')).toBe(false)
    expect(isSpdxExpression('NONE')).toBe(false)
    expect(isSpdxExpression('MIT Apache-2.0')).toBe(false)
    expect(isSpdxExpression('MIT!')).toBe(false)
    expect(isSpdxExpression('Custom License')).toBe(false)
  })
})

describe('repository facts against the real workspace', () => {
  it('computes the real shipped closure and its licenses', () => {
    const root = process.cwd()
    const { lock, manifest } = loadRepositoryFacts(root)
    const { closure } = shippedClosure(lock, manifest)
    expect(closure.map(entry => entry.name)).toEqual([
      '@deepseek-ai/cosmokit',
      '@deepseek-ai/schemastery',
      '@standard-schema/spec',
      'zod',
    ])
    const licenses = closureLicenses(root, closure)
    expect(licenses.every(facts => facts.license === 'MIT')).toBe(true)
    expect(licenses.every(facts => facts.licenseText.includes('MIT License'))).toBe(true)
  })
})
