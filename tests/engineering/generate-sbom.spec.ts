import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { gzipSync } from 'node:zlib'
import { buildSbom, closureEdges, integrityHex, main as sbomMain, packageUrl, parseArgs, validateSbom } from '../../scripts/generate-sbom.mjs'

/**
 * The SBOM is deterministic supply-chain evidence: byte-identical across
 * runs, strict-schema valid, and honest about the runtime/peer split.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8f-sbom-'): string {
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

function logger() {
  const logs: string[] = []
  const errors: string[] = []
  return {
    logs,
    errors,
    log: (...values: unknown[]) => { logs.push(values.map(String).join(' ')) },
    error: (...values: unknown[]) => { errors.push(values.map(String).join(' ')) },
  }
}

function facts(overrides: Record<string, unknown> = {}) {
  return {
    manifest: { name: 'dsh-fusion-preset', version: '0.0.0', description: 'test plugin' },
    direct: [{ name: 'zod', specifier: '4.6.6', version: '4.6.6' }],
    closure: [
      { name: '@deepseek-ai/schemastery', version: '3.19.0', integrity: 'sha512-' + Buffer.alloc(64, 2).toString('base64') },
      { name: 'zod', version: '4.6.6', integrity: 'sha512-' + Buffer.alloc(64, 1).toString('base64') },
    ],
    licenses: [
      { name: '@deepseek-ai/schemastery', version: '3.19.0', license: 'MIT', licenseFile: 'LICENSE', licenseText: 'MIT License', author: 'Shigma' },
      { name: 'zod', version: '4.6.6', license: 'MIT', licenseFile: 'LICENSE', licenseText: 'MIT License' },
    ],
    peers: [{ name: 'react', specifier: '^18.3.1' }],
    identity: { compressedSha256: 'a'.repeat(64), compressedSha512: 'b'.repeat(128) },
    edges: new Map([['@deepseek-ai/schemastery', ['zod']]]),
    artifactFile: 'dsh-fusion-preset-0.0.0.tgz',
    ...overrides,
  }
}

describe('package urls', () => {
  it('encodes scoped namespaces and passes plain names through', () => {
    expect(packageUrl('zod', '4.6.6')).toBe('pkg:npm/zod@4.6.6')
    expect(packageUrl('@deepseek-ai/schemastery', '3.19.0')).toBe('pkg:npm/%40deepseek-ai/schemastery@3.19.0')
  })
})

describe('integrity conversion', () => {
  it('converts the lockfile sha512 base64 into hex', () => {
    const base64 = Buffer.alloc(64, 1).toString('base64')
    expect(integrityHex(`sha512-${base64}`)).toBe(Buffer.alloc(64, 1).toString('hex'))
  })

  it('refuses non-sha512 or malformed integrity strings', () => {
    expect(() => integrityHex('sha1-AAAA')).toThrow('unsupported integrity format')
    expect(() => integrityHex('sha512')).toThrow('unsupported integrity format')
  })
})

describe('document assembly', () => {
  it('separates the runtime closure from the peer contract machine-readably', async () => {
    const document = buildSbom(facts())
    expect(document.bomFormat).toBe('CycloneDX')
    expect(document.specVersion).toBe('1.6')
    expect(document).not.toHaveProperty('serialNumber')
    expect(document.metadata).not.toHaveProperty('timestamp')
    const runtime = document.components.filter(component => component.scope === 'required')
    const peers = document.components.filter(component => component.scope === 'excluded')
    expect(runtime.map(component => component.name)).toEqual(['@deepseek-ai/schemastery', 'zod'])
    expect(peers).toHaveLength(1)
    expect(peers[0]?.properties).toContainEqual({ name: 'dsh-fusion-preset:closure', value: 'peer' })
    expect(runtime[0]?.properties).toContainEqual({ name: 'dsh-fusion-preset:closure', value: 'runtime' })
    expect(runtime[0]?.hashes?.[0]?.alg).toBe('SHA-512')
    expect(runtime[0]?.authors).toEqual([{ name: 'Shigma' }])
    expect(runtime[1]?.authors).toBeUndefined()
    const root = document.metadata.component
    expect(root.hashes).toEqual([
      { alg: 'SHA-256', content: 'a'.repeat(64) },
      { alg: 'SHA-512', content: 'b'.repeat(128) },
    ])
    expect(root.properties).toContainEqual({ name: 'dsh-fusion-preset:artifact-file', value: 'dsh-fusion-preset-0.0.0.tgz' })
    expect(document.dependencies).toEqual([
      { ref: 'pkg:npm/dsh-fusion-preset@0.0.0', dependsOn: ['pkg:npm/zod@4.6.6'] },
      { ref: 'pkg:npm/%40deepseek-ai/schemastery@3.19.0', dependsOn: ['pkg:npm/zod@4.6.6'] },
    ])
    expect(await validateSbom(document)).toEqual([])
  })

  it('is byte-identical across independent assemblies', () => {
    expect(JSON.stringify(buildSbom(facts()))).toBe(JSON.stringify(buildSbom(facts())))
  })

  it('refuses an edge that leaves the shipped closure', () => {
    expect(() => buildSbom(facts({ edges: new Map([['zod', ['not-in-closure']]]) })))
      .toThrow('closure edge zod -> not-in-closure leaves the shipped closure')
  })

  it('defaults a missing manifest description to the empty string', () => {
    const without = facts()
    ;(without.manifest as Record<string, unknown>).description = undefined
    expect(buildSbom(without).metadata.component.description).toBe('')
  })

  it('reports root-level schema errors with the / instance path fallback', async () => {
    const errors = await validateSbom({ specVersion: '1.6', version: 1 })
    expect(errors.some(line => line.startsWith('/:'))).toBe(true)
  })

  it('omits graph entries for leaf components', () => {
    const document = buildSbom(facts({ edges: new Map() }))
    expect(document.dependencies).toHaveLength(1)
  })
})

describe('closure edges', () => {
  it('derives edges from the lockfile snapshots and skips missing records', () => {
    const lock = {
      snapshots: {
        'zod@4.6.6': {},
        '@deepseek-ai/schemastery@3.19.0': { dependencies: { zod: '4.6.6', '@deepseek-ai/cosmokit': '1.9.0' } },
      },
    }
    const edges = closureEdges(lock, [
      { name: '@deepseek-ai/schemastery', version: '3.19.0' },
      { name: 'zod', version: '4.6.6' },
      { name: 'absent', version: '1.0.0' },
    ])
    expect(edges.get('@deepseek-ai/schemastery')).toEqual(['@deepseek-ai/cosmokit', 'zod'])
    expect(edges.get('zod')).toEqual([])
    expect(edges.has('absent')).toBe(false)
  })

  it('resolves peer-suffixed snapshot keys, merges optional edges and refuses ambiguity', () => {
    const lock = {
      snapshots: {
        'react@18.3.1(peer-a)': { dependencies: { zod: '4.6.6' }, optionalDependencies: { '@deepseek-ai/cosmokit': '1.9.0' } },
      },
    }
    const edges = closureEdges(lock, [{ name: 'react', version: '18.3.1' }])
    expect(edges.get('react')).toEqual(['@deepseek-ai/cosmokit', 'zod'])
    const ambiguous = {
      snapshots: {
        'react@18.3.1(a)': {},
        'react@18.3.1(b)': {},
      },
    }
    expect(() => closureEdges(ambiguous, [{ name: 'react', version: '18.3.1' }])).toThrow('ambiguous snapshot records for react@18.3.1')
    expect(closureEdges({}, [{ name: 'react', version: '18.3.1' }]).has('react')).toBe(false)
  })
})

describe('schema validation', () => {
  it('accepts the real generated document shape and rejects invalid ones', async () => {
    expect(await validateSbom(buildSbom(facts()))).toEqual([])
    const errors = await validateSbom({ bomFormat: 'CycloneDX', specVersion: '1.6', version: 'not-an-integer' })
    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('must be integer')
  })
})

describe('cli argument parsing', () => {
  it('parses tarball and output paths', () => {
    expect(parseArgs(['--tarball', 'a.tgz', '--out', 'bom.json'])).toEqual({ tarball: 'a.tgz', out: 'bom.json' })
  })

  it('refuses unknown options, missing values and missing mandatory options', () => {
    expect(() => parseArgs(['--verbose'])).toThrow('unknown option --verbose')
    expect(() => parseArgs(['--tarball'])).toThrow('--tarball requires a value')
    expect(() => parseArgs(['--tarball', '--out'])).toThrow('--tarball requires a value')
    expect(() => parseArgs(['--out', 'x'])).toThrow('--tarball is required')
    expect(() => parseArgs(['--tarball', 'x'])).toThrow('--out is required')
  })
})

describe('cli behaviour against the real workspace', () => {
  function tarballFixture(dir: string) {
    // A minimal gzip+tar the identity reader accepts: one member is enough
    // for the digest computation the SBOM records.
    const header = Buffer.alloc(512)
    header.write('package/x', 0, 'utf8')
    header.write('0000644\0', 100)
    header.write('00000000000\0', 136)
    header.write('        ', 148)
    header.write('0', 156, 'utf8')
    header.write('ustar\0', 257)
    header.write('00', 263)
    const checksum = header.reduce((total: number, byte: number) => total + byte, 0)
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
    const file = join(dir, 'fixture.tgz')
    writeFileSync(file, gzipSync(Buffer.concat([header, Buffer.alloc(1024)])))
    return file
  }

  it('generates a schema-valid byte-deterministic SBOM for the real closure', async () => {
    const dir = scratch()
    const tarball = tarballFixture(dir)
    const first = join(dir, 'bom1.json')
    const second = join(dir, 'bom2.json')
    const stream = logger()
    expect(await sbomMain(['--tarball', tarball, '--out', first], stream)).toBe(0)
    expect(await sbomMain(['--tarball', tarball, '--out', second], logger())).toBe(0)
    expect(readFileSync(first, 'utf8')).toBe(readFileSync(second, 'utf8'))
    const document = JSON.parse(readFileSync(first, 'utf8'))
    expect(document.components.filter((component: { scope?: string }) => component.scope === 'required')).toHaveLength(4)
    expect(await validateSbom(document)).toEqual([])
    expect(stream.logs[0]).toContain('[sbom] CycloneDX 1.6 document: 4 runtime + 36 peer components')
  })

  it('fails the run when schema validation rejects the document', async () => {
    // A shipped dependency whose license expression is not a valid SPDX id
    // must fail closed: the strict schema refuses the document.
    const dir = scratch()
    const tarball = tarballFixture(dir)
    vi.doMock('../../scripts/release-closure.mjs', async importOriginal => {
      const real = await importOriginal<typeof import('../../scripts/release-closure.mjs')>()
      return {
        ...real,
        closureLicenses: (root: string, closure: Array<{ name: string }>) => real.closureLicenses(root, closure).map(factsEntry => ({ ...factsEntry, license: 'NOT A REAL SPDX ID WITH SPACES' })),
      }
    })
    vi.resetModules()
    const { main: mockedMain } = await import('../../scripts/generate-sbom.mjs?mocked=' + String(Math.random())) as typeof import('../../scripts/generate-sbom.mjs')
    const stream = logger()
    const code = await mockedMain(['--tarball', tarball, '--out', join(dir, 'bom.json')], stream)
    expect(code).toBe(1)
    expect(stream.errors.some(line => line.startsWith('[sbom] schema validation failed:'))).toBe(true)
    vi.doUnmock('../../scripts/release-closure.mjs')
    vi.resetModules()
  })
})

function tarballFixtureDirect(dir: string) {
  const header = Buffer.alloc(512)
  header.write('package/x', 0, 'utf8')
  header.write('0000644\0', 100)
  header.write('00000000000\0', 136)
  header.write('        ', 148)
  header.write('0', 156, 'utf8')
  header.write('ustar\0', 257)
  header.write('00', 263)
  const checksum = header.reduce((total: number, byte: number) => total + byte, 0)
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
  const file = join(dir, 'fixture.tgz')
  writeFileSync(file, gzipSync(Buffer.concat([header, Buffer.alloc(1024)])))
  return file
}

describe('direct invocation', () => {
  it('prints a clean usage error for invalid arguments', async () => {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const script = fileURLToPath(new URL('../../scripts/generate-sbom.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    process.argv = [process.execPath, script]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/generate-sbom.mjs?direct=' + String(Math.random()))
      await new Promise(resolvePromise => setTimeout(resolvePromise, 50))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    expect(errors.some(line => line.includes('[sbom]'))).toBe(true)
  })

  async function invokeDirect(args: string[]) {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const script = fileURLToPath(new URL('../../scripts/generate-sbom.mjs', import.meta.url))
    const savedArgv = process.argv
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/generate-sbom.mjs?direct=' + String(Math.random()))
      await new Promise(resolvePromise => setTimeout(resolvePromise, 100))
    } finally {
      process.argv = savedArgv
      process.exitCode = undefined
    }
    return { errors }
  }

  it('generates an SBOM as a command with valid arguments', async () => {
    const dir = scratch()
    const tarball = tarballFixtureDirect(dir)
    const out = join(dir, 'bom.json')
    const { errors } = await invokeDirect(['--tarball', tarball, '--out', out])
    expect(errors).toEqual([])
    expect(JSON.parse(readFileSync(out, 'utf8')).specVersion).toBe('1.6')
  })

  it('converts even a non-Error rejection into a clean message', async () => {
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      readFileSync: () => { throw new String('primitive failure') },
    }))
    const dir = scratch()
    const { errors } = await invokeDirect(['--tarball', join(dir, 'x.tgz'), '--out', join(dir, 'o.json')])
    expect(errors.some(line => line.includes('[sbom] primitive failure'))).toBe(true)
    vi.doUnmock('node:fs')
    vi.resetModules()
  })
})
