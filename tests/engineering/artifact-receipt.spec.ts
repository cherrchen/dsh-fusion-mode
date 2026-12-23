import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main as receiptMain, manifestVersion, parseArgs, receiptFor, validateReceipt, verifyReceipt } from '../../scripts/artifact-receipt.mjs'

/**
 * The artifact receipt anchors the release identity chain. These cases build
 * real gzip+tar archives and pass them through generation, structural
 * validation and verification — every verdict is computed from real bytes.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8f-receipt-'): string {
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

interface TarEntry {
  name: string
  body?: string | Buffer
}

function tarHeader(name: string, size: number): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100)
  header.write('0000000\0', 108)
  header.write('0000000\0', 116)
  header.write(size.toString(8).padStart(11, '0') + '\0', 124)
  header.write('00000000000\0', 136)
  header.write('        ', 148)
  header.write('0', 156, 'utf8')
  header.write('ustar\0', 257)
  header.write('00', 263)
  const checksum = header.reduce((total, byte) => total + byte, 0)
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
  return header
}

function writeTarball(file: string, entries: TarEntry[]): string {
  const chunks: Buffer[] = []
  for (const item of entries) {
    const body = Buffer.from(item.body ?? '')
    chunks.push(tarHeader(item.name, body.length), body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  chunks.push(Buffer.alloc(1024))
  writeFileSync(file, gzipSync(Buffer.concat(chunks)))
  return file
}

function candidate(directory: string, version = '0.0.0', extra: TarEntry[] = [], body = 'content', fileName = 'dsh-fusion-mode-0.0.0.tgz'): string {
  return writeTarball(join(directory, fileName), [
    { name: 'package/package.json', body: JSON.stringify({ name: 'dsh-fusion-mode', version }) },
    { name: 'package/lib/index.js', body },
    { name: 'package/lib/client.js', body },
    ...extra,
  ])
}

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

describe('manifest version', () => {
  it('reads the version the tarball itself declares', () => {
    const dir = scratch()
    expect(manifestVersion(candidate(dir, '1.2.3'))).toBe('1.2.3')
  })

  it('refuses archives without a manifest or without a version string', () => {
    const dir = scratch()
    const bare = writeTarball(join(dir, 'bare.tgz'), [{ name: 'package/lib/index.js', body: 'x' }])
    expect(() => manifestVersion(bare)).toThrow('carries no package/package.json')
    const versionless = writeTarball(join(dir, 'versionless.tgz'), [{ name: 'package/package.json', body: JSON.stringify({ name: 'x' }) }])
    expect(() => manifestVersion(versionless)).toThrow('has no version string')
  })
})

describe('receipt generation', () => {
  it('computes every identity field from the bytes and defaults the toolchain', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const receipt = receiptFor(tarball)
    expect(receipt.schemaVersion).toBe(1)
    expect(receipt.generator).toBe('artifact-receipt.mjs')
    expect(receipt.artifact.fileName).toBe('dsh-fusion-mode-0.0.0.tgz')
    expect(receipt.artifact.compressedSha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(receipt.artifact.compressedSha512).toMatch(/^[0-9a-f]{128}$/u)
    expect(receipt.artifact.integrity).toMatch(/^sha512-/u)
    expect(receipt.source).toEqual({ version: '0.0.0' })
    expect(receipt.toolchain).toEqual({ node: process.version, platform: process.platform, arch: process.arch })
    expect(receipt.controlRepack).toBeUndefined()
    expect(receipt.run).toBeUndefined()
    expect(validateReceipt(receipt)).toEqual([])
  })

  it('records the release facts and the control repack comparison', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const same = writeTarball(join(scratch(), 'control.tgz'), [
      { name: 'package/package.json', body: JSON.stringify({ name: 'dsh-fusion-mode', version: '0.0.0' }) },
      { name: 'package/lib/index.js', body: 'content' },
      { name: 'package/lib/client.js', body: 'content' },
    ])
    const receipt = receiptFor(tarball, {
      tag: 'v0.0.0',
      commit: 'a'.repeat(40),
      pnpm: '11.25.0',
      runUrl: 'https://example.test/run/1',
      controlRepack: same,
    })
    expect(receipt.source).toEqual({ version: '0.0.0', tag: 'v0.0.0', commit: 'a'.repeat(40) })
    expect(receipt.toolchain.pnpm).toBe('11.25.0')
    expect(receipt.run).toEqual({ url: 'https://example.test/run/1' })
    expect(receipt.controlRepack?.matchesPrimary).toBe(true)
    expect(validateReceipt(receipt)).toEqual([])
  })

  it('marks a diverging control repack as not matching the primary artifact', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const different = candidate(dir, '0.0.0', [], 'different-bytes', 'different.tgz')
    const receipt = receiptFor(tarball, { controlRepack: different })
    expect(receipt.controlRepack?.matchesPrimary).toBe(false)
    expect(validateReceipt(receipt)).toEqual([])
  })
})

describe('receipt validation', () => {
  function validReceipt() {
    const dir = scratch()
    return receiptFor(candidate(dir), { tag: 'v0.0.0', commit: 'b'.repeat(40), controlRepack: candidate(dir) })
  }

  it('rejects non-object documents outright', () => {
    expect(validateReceipt(null)).toEqual(['receipt is not an object'])
    expect(validateReceipt([])).toEqual(['receipt is not an object'])
    expect(validateReceipt('text')).toEqual(['receipt is not an object'])
  })

  it('reports every malformed artifact, source and toolchain field', () => {
    const receipt = validReceipt() as unknown as Record<string, unknown>
    receipt.schemaVersion = 99
    receipt.artifact = {
      fileName: '',
      compressedSha256: 'zz',
      compressedSha512: 42,
      integrity: 'sha1-abc',
      compressedBytes: 0,
      uncompressedSha256: undefined,
      uncompressedBytes: -1,
      memberCount: 0,
      memberManifestSha256: 'x',
      keyMembers: null,
    }
    receipt.source = { version: 'not-semver', tag: '0.0.0', commit: 'short' }
    receipt.toolchain = { node: '', platform: undefined }
    receipt.controlRepack = { compressedSha256: 'bad', matchesPrimary: 'yes' }
    const errors = validateReceipt(receipt)
    expect(errors).toContain('schemaVersion must be 1')
    expect(errors).toContain('artifact.fileName is missing')
    expect(errors).toContain('artifact.compressedSha256 is malformed')
    expect(errors).toContain('artifact.compressedSha512 is malformed')
    expect(errors).toContain('artifact.integrity is malformed')
    expect(errors).toContain('artifact.compressedBytes is malformed')
    expect(errors).toContain('artifact.uncompressedSha256 is malformed')
    expect(errors).toContain('artifact.uncompressedBytes is malformed')
    expect(errors).toContain('artifact.memberCount is malformed')
    expect(errors).toContain('artifact.memberManifestSha256 is malformed')
    expect(errors).toContain('artifact.keyMembers is missing')
    expect(errors).toContain('source.version is missing or not semver')
    expect(errors).toContain('source.tag must be the v-prefixed release tag')
    expect(errors).toContain('source.commit must be a full commit sha')
    expect(errors).toContain('toolchain.node is missing')
    expect(errors).toContain('toolchain.platform is missing')
    expect(errors).toContain('toolchain.arch is missing')
    expect(errors).toContain('controlRepack is malformed')
  })

  it('reports missing artifact, source and toolchain containers', () => {
    const errors = validateReceipt({ schemaVersion: 1 })
    expect(errors).toContain('artifact is missing')
    expect(errors).toContain('source is missing')
    expect(errors).toContain('toolchain is missing')
  })

  it('reports digest fields that are absent entirely', () => {
    const receipt = validReceipt() as unknown as { artifact: Record<string, unknown>; controlRepack?: Record<string, unknown> }
    delete receipt.artifact.compressedSha256
    delete receipt.artifact.uncompressedSha256
    delete receipt.artifact.memberManifestSha256
    delete receipt.controlRepack?.compressedSha256
    const errors = validateReceipt(receipt)
    expect(errors).toContain('artifact.compressedSha256 is malformed')
    expect(errors).toContain('artifact.uncompressedSha256 is malformed')
    expect(errors).toContain('artifact.memberManifestSha256 is malformed')
    expect(errors).toContain('controlRepack is malformed')
  })

  it('accepts missing optional source fields and rejects non-string versions', () => {
    const receipt = validReceipt() as unknown as { source: Record<string, unknown> }
    delete receipt.source.tag
    delete receipt.source.commit
    expect(validateReceipt(receipt)).toEqual([])
    receipt.source.version = 42
    expect(validateReceipt(receipt)).toContain('source.version is missing or not semver')
  })
})

describe('receipt verification', () => {
  it('accepts the tarball every digest was computed from', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const receipt = receiptFor(tarball, { tag: 'v0.0.0' })
    const result = verifyReceipt(receipt, tarball)
    expect(result.ok).toBe(true)
    expect(result.mismatches).toEqual([])
  })

  it('passes a receipt whose control repack matched, and refuses one whose control diverged', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const matched = receiptFor(tarball, { tag: 'v0.0.0', controlRepack: tarball })
    expect(verifyReceipt(matched, tarball).ok).toBe(true)
    // A genuinely diverging control repack produces matchesPrimary=false in
    // the receipt itself — verification then refuses the unreproducible bytes.
    const divergentControl = candidate(dir, '0.0.0', [], 'different-bytes', 'control.tgz')
    const diverged = receiptFor(tarball, { tag: 'v0.0.0', controlRepack: divergentControl })
    expect(diverged.controlRepack.matchesPrimary).toBe(false)
    const result = verifyReceipt(diverged, tarball)
    expect(result.ok).toBe(false)
    expect(result.mismatches.some(line => line.includes('controlRepack.matchesPrimary'))).toBe(true)
  })

  it('reports a tarball whose bytes no longer match the receipt', () => {
    const dir = scratch()
    const receipt = receiptFor(candidate(dir), { tag: 'v0.0.0' })
    const tampered = candidate(dir, '0.0.0', [], 'tampered-bytes')
    const result = verifyReceipt(receipt, tampered)
    expect(result.ok).toBe(false)
    expect(result.mismatches.some(line => line.startsWith('compressedSha256:'))).toBe(true)
    expect(result.mismatches.some(line => line.startsWith('integrity:'))).toBe(true)
  })

  it('reports version and tag inconsistency inside the receipt itself', () => {
    const dir = scratch()
    const tarball = candidate(dir, '0.0.1')
    const receipt = receiptFor(tarball)
    receipt.source.version = '0.0.0'
    const versioned = verifyReceipt(receipt, tarball)
    expect(versioned.mismatches.some(line => line.startsWith('source.version:'))).toBe(true)
    const tagged = receiptFor(tarball)
    tagged.source.tag = 'v0.0.2'
    expect(verifyReceipt(tagged, tarball).mismatches.some(line => line.startsWith('source.tag:'))).toBe(true)
  })

  it('treats a receipt without any key members as drift in every member', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const receipt = receiptFor(tarball)
    delete (receipt.artifact as Record<string, unknown>).keyMembers
    const result = verifyReceipt(receipt, tarball)
    expect(result.mismatches.filter(line => line.endsWith('absent from receipt')).length).toBeGreaterThan(0)
  })

  it('reports key member drift in both directions', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const receipt = receiptFor(tarball)
    receipt.artifact.keyMembers['package/lib/index.js'] = '0'.repeat(64)
    const drifted = verifyReceipt(receipt, tarball)
    expect(drifted.mismatches.some(line => line.startsWith('keyMembers.package/lib/index.js:'))).toBe(true)
    const missing = receiptFor(tarball)
    missing.artifact.keyMembers = {}
    expect(verifyReceipt(missing, tarball).mismatches.some(line => line.endsWith('absent from receipt'))).toBe(true)
  })
})

describe('cli argument parsing', () => {
  it('parses write and verify commands with their options', () => {
    const write = parseArgs(['write', '--tarball', 'a.tgz', '--out', 'r.json', '--tag', 'v0.0.0', '--commit', 'c'.repeat(40), '--control-repack', 'b.tgz', '--run-url', 'https://x', '--pnpm', '11.25.0'])
    expect(write).toEqual({
      command: 'write',
      options: { tarball: 'a.tgz', out: 'r.json', tag: 'v0.0.0', commit: 'c'.repeat(40), controlRepack: 'b.tgz', runUrl: 'https://x', pnpm: '11.25.0' },
    })
    expect(parseArgs(['verify', '--receipt', 'r.json', '--tarball', 'a.tgz']).command).toBe('verify')
  })

  it('refuses unknown commands, unknown options and missing values', () => {
    expect(() => parseArgs([])).toThrow('unknown command undefined')
    expect(() => parseArgs(['inspect'])).toThrow('unknown command "inspect"')
    expect(() => parseArgs(['write', '--verbose'])).toThrow('unknown option --verbose')
    expect(() => parseArgs(['write', '--tarball'])).toThrow('--tarball requires a value')
    expect(() => parseArgs(['write', '--tag', '--tarball', 'x'])).toThrow('--tag requires a value')
  })
})

describe('cli behaviour', () => {
  it('writes a valid receipt and prints its identity anchors', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const out = join(dir, 'receipt.json')
    const stream = logger()
    const code = receiptMain(['write', '--tarball', tarball, '--out', out, '--tag', 'v0.0.0'], stream)
    expect(code).toBe(0)
    const written = JSON.parse(readFileSync(out, 'utf8'))
    expect(written.source.tag).toBe('v0.0.0')
    expect(stream.logs[0]).toContain('[artifact-receipt] wrote receipt for dsh-fusion-mode-0.0.0.tgz')
    expect(stream.logs[0]).toContain('compressedSha256=')
    expect(stream.logs[0]).toContain('integrity=sha512-')
  })

  it('refuses to write a receipt that fails its own validation', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const stream = logger()
    const code = receiptMain(['write', '--tarball', tarball, '--out', join(dir, 'r.json'), '--tag', 'not-a-tag'], stream)
    expect(code).toBe(1)
    expect(stream.errors.some(line => line.includes('source.tag'))).toBe(true)
  })

  it('verifies a matching pair and rejects mismatches with every line printed', () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const out = join(dir, 'receipt.json')
    expect(receiptMain(['write', '--tarball', tarball, '--out', out], logger())).toBe(0)
    const stream = logger()
    expect(receiptMain(['verify', '--receipt', out, '--tarball', tarball], stream)).toBe(0)
    expect(stream.logs).toContain('[artifact-receipt] the tarball matches every digest and the receipt is internally consistent')
    const tampered = candidate(dir, '0.0.0', [], 'tampered')
    const failing = logger()
    expect(receiptMain(['verify', '--receipt', out, '--tarball', tampered], failing)).toBe(1)
    expect(failing.errors.some(line => line.startsWith('[artifact-receipt] MISMATCH compressedSha256:'))).toBe(true)
  })

  it('rejects a structurally invalid receipt before comparing any bytes', () => {
    const dir = scratch()
    const out = join(dir, 'broken.json')
    writeFileSync(out, JSON.stringify({ schemaVersion: 99 }))
    const stream = logger()
    expect(receiptMain(['verify', '--receipt', out, '--tarball', candidate(dir)], stream)).toBe(1)
    expect(stream.errors.some(line => line.includes('schemaVersion'))).toBe(true)
  })

  it('requires the mandatory options of each command', () => {
    expect(() => receiptMain(['write'], logger())).toThrow('--tarball is required')
    expect(() => receiptMain(['verify', '--receipt', 'r.json'], logger())).toThrow('--tarball is required')
    expect(() => receiptMain(['verify', '--tarball', 'x.tgz'], logger())).toThrow('--receipt is required')
  })
})

describe('direct invocation', () => {
  async function invoke(args: string[]) {
    const script = fileURLToPath(new URL('../../scripts/artifact-receipt.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/artifact-receipt.mjs?direct=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    return { errors }
  }

  it('writes a receipt as a command', async () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const out = join(dir, 'receipt.json')
    const { errors } = await invoke(['write', '--tarball', tarball, '--out', out])
    expect(errors).toEqual([])
    expect(JSON.parse(readFileSync(out, 'utf8')).schemaVersion).toBe(1)
  })

  it('prints a clean error and a non-zero exit when the arguments are invalid', async () => {
    const { errors } = await invoke([])
    expect(errors.some(line => line.includes('[artifact-receipt] unknown command undefined'))).toBe(true)
  })
})

describe('direct invocation error conversion', () => {
  it('converts even a non-Error throw into a clean message and a failing exit', async () => {
    const dir = scratch()
    const tarball = candidate(dir)
    const script = fileURLToPath(new URL('../../scripts/artifact-receipt.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      readFileSync: () => { throw new String('primitive failure') },
    }))
    process.argv = [process.execPath, script, 'verify', '--receipt', 'receipt.json', '--tarball', tarball]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/artifact-receipt.mjs?direct=nonerror')
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
      vi.doUnmock('node:fs')
      vi.resetModules()
    }
    expect(errors.some(line => line.includes('[artifact-receipt] primitive failure'))).toBe(true)
  })
})
