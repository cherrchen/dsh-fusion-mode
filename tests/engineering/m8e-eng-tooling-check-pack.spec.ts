import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { artifactIdentity, barePackageName, main as checkPack, readTarGz, resolveDtsMember, tarballArgument } from '../../scripts/check-pack.mjs'

/**
 * The pack gate owns the release artifact contract. These cases build real
 * gzip+tar archives (ustar, GNU long name, pax path) and pass them through the
 * exported reader, identity and gate entry point — every verdict is a real
 * read of real bytes, and every failure is one the gate would report in CI.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8e-pack-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.doUnmock('node:child_process')
  vi.resetModules()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

interface TarEntry {
  name: string
  body?: string | Buffer
  type?: string
  prefix?: string
}

function tarHeader({ name, body = '', type = '0', prefix = '' }: TarEntry): Buffer {
  const size = Buffer.byteLength(body)
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100)
  header.write('0000000\0', 108)
  header.write('0000000\0', 116)
  header.write(size.toString(8).padStart(11, '0') + '\0', 124)
  header.write('00000000000\0', 136)
  header.write('        ', 148)
  header.write(type, 156, 'utf8')
  header.write('ustar\0', 257)
  header.write('00', 263)
  header.write(prefix, 345, 155)
  const checksum = header.reduce((total, byte) => total + byte, 0)
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
  return header
}

function tarMember(entry: TarEntry): Buffer[] {
  const body = Buffer.byteLength(entry.body ?? '')
  const padding = Buffer.alloc((512 - (body % 512)) % 512)
  return [tarHeader(entry), Buffer.from(entry.body ?? ''), padding]
}

/** One pax extended header carrying only a `path=` record. */
function paxPathEntry(path: string): Buffer[] {
  const record = 'path=' + path + '\n'
  let length = Buffer.byteLength(' ' + record) + 1
  while (String(length).length + Buffer.byteLength(' ' + record) !== length) length += 1
  return tarMember({ name: 'PaxHeaders/x', type: 'x', body: String(length) + ' ' + record })
}

function writeTarball(file: string, entries: TarEntry[], options: { terminate?: boolean } = {}): string {
  const chunks: Buffer[] = []
  for (const entry of entries) chunks.push(...tarMember(entry))
  if (options.terminate !== false) chunks.push(Buffer.alloc(1024))
  writeFileSync(file, gzipSync(Buffer.concat(chunks)))
  return file
}

function entry(name: string, body = 'content'): TarEntry {
  return { name, body }
}

/** The smallest archive the gate accepts: metadata, patch rows and a type closure. */
function validMembers(): Array<[string, string]> {
  return [
    ['package/package.json', JSON.stringify({
      name: 'dsh-fusion-preset',
      version: '0.0.0',
      main: './lib/index.js',
      exports: {
        '.': { types: './lib/index.d.ts', default: './lib/index.js' },
        './client': { types: './lib/client.d.ts', default: './lib/client.js' },
        './service': './lib/service.js',
      },
      dependencies: { yaml: '^2.0.0' },
      peerDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5' },
    })],
    ['package/cordis.patch.yml', [
      'insert:',
      '  - id: a',
      '    name: dsh-fusion-preset',
      '  - id: b',
      '    name: dsh-fusion-preset/client',
      '  - id: other',
      '    name: upstream-package',
      '  - id: sparse',
      'append:',
      '  - id: c',
      '    name: dsh-fusion-preset/service',
      'prepend:',
      '  - id: d',
      '    name: dsh-fusion-preset',
    ].join('\n')],
    ['package/README.md', '# readme'],
    ['package/README.en.md', '# readme en'],
    ['package/CHANGELOG.md', '# changelog'],
    ['package/CHANGELOG.en.md', '# changelog en'],
    ['package/LICENSE', 'MIT'],
    ['package/NOTICE', 'notice-text'],
    ['package/lib/index.js', "import './client.js'\nimport './service.js'\nexport const index = 1\n"],
    ['package/lib/client.js', "import './shared.js'\nimport 'node:fs'\nimport 'yaml'\nexport const client = 1\n"],
    ['package/lib/service.js', "import './shared.js'\nexport const service = 1\n"],
    ['package/lib/shared.js', 'export const shared = 1\n'],
    ['package/lib/index.d.ts', "export * from './a.js'"],
    ['package/lib/client.d.ts', "export * from './b.js'"],
    ['package/lib/service.d.ts', "import type { X } from 'yaml'\nexport declare const service: X"],
    ['package/lib/a.d.ts', "import { B } from './b.js'\nexport declare const a: B"],
    ['package/lib/b.d.ts', "export declare const b: number"],
    ['package/lib/c.d.ts', "export declare const c: number"],
    ['package/lib/d.d.ts', "export declare const d: number"],
    ['package/lib/e.d.ts', "export declare const e: number"],
    ['package/lib/f.d.ts', "export declare const f: number"],
    ['package/lib/g.d.ts', "export declare const g: number"],
  ]
}

function packFixture(members: Array<[string, string]>, extra: TarEntry[] = []): { dir: string; tarball: string } {
  const directory = scratch()
  const file = join(directory, 'dsh-fusion-preset-0.0.0.tgz')
  writeTarball(file, [...members.map(([name, body]) => entry(name, body)), ...extra])
  return { dir: directory, tarball: file }
}

function captureStreams() {
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  return { logs, errors }
}

function runPack(members: Array<[string, string]>, extra: TarEntry[] = []) {
  const fixture = packFixture(members, extra)
  const streams = captureStreams()
  const code = checkPack(() => fixture)
  return { code, ...streams }
}

describe('portable tar reader', () => {
  it('reads ustar members, GNU long names, pax paths, prefixes and stops at the zero block', () => {
    const directory = scratch()
    const file = join(directory, 'archive.tgz')
    const longName = 'package/' + 'nested/'.repeat(20) + 'long-name.js'
    const chunks: Buffer[] = []
    chunks.push(...tarMember({ name: 'short.txt', body: 'short' }))
    chunks.push(...tarMember({ name: 'PrefixedHeader', prefix: 'package/prefix', body: 'prefixed' }))
    chunks.push(...tarMember({ name: '././@LongLink', type: 'L', body: longName + '\0' }))
    chunks.push(...tarMember({ name: 'ignored-long-name', body: 'long-body' }))
    chunks.push(...paxPathEntry('package/pax/name.js'))
    chunks.push(...tarMember({ name: 'ignored-pax-name', body: 'pax-body' }))
    chunks.push(Buffer.alloc(1024))
    chunks.push(...tarMember({ name: 'after-end.txt', body: 'never read' }))
    writeFileSync(file, gzipSync(Buffer.concat(chunks)))
    const members = readTarGz(file)
    expect([...members.keys()]).toEqual([
      'short.txt',
      'package/prefix/PrefixedHeader',
      longName,
      'package/pax/name.js',
    ])
    expect(members.get('package/prefix/PrefixedHeader')?.toString()).toBe('prefixed')
    expect(members.get(longName)?.toString()).toBe('long-body')
  })

  it('keeps scanning non-path pax records and falls back for invalid lengths', () => {
    const directory = scratch()
    const file = join(directory, 'pax-records.tgz')
    const record = 'other=x\n'
    const recordBody = String(2 + Buffer.byteLength(record)) + ' ' + record
    const chunks: Buffer[] = [
      ...tarMember({ name: 'PaxHeaders/a', type: 'x', body: recordBody }),
      ...tarMember({ name: 'package/non-path', body: 'a' }),
      ...tarMember({ name: 'PaxHeaders/b', type: 'x', body: 'zz foo\n' }),
      ...tarMember({ name: 'package/non-numeric', body: 'b' }),
      ...tarMember({ name: 'PaxHeaders/c', type: 'x', body: '-1 foo\n' }),
      ...tarMember({ name: 'package/negative-length', body: 'c' }),
    ]
    writeFileSync(file, gzipSync(Buffer.concat(chunks)))
    expect([...readTarGz(file).keys()]).toEqual(['package/non-path', 'package/non-numeric', 'package/negative-length'])
  })

  it('reads a member whose octal size field is empty as zero bytes', () => {
    const directory = scratch()
    const file = join(directory, 'empty-size.tgz')
    const header = tarHeader({ name: 'package/empty-size', body: '' })
    header.fill(0, 124, 136)
    const checksum = header.reduce((total, byte) => total + byte, 0)
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
    writeFileSync(file, gzipSync(Buffer.concat([header, Buffer.alloc(1024)])))
    expect(readTarGz(file).get('package/empty-size')?.length).toBe(0)
  })

  it('stops pax parsing on malformed records instead of inventing a path', () => {
    const directory = scratch()
    const file = join(directory, 'pax-invalid.tgz')
    const malformedPax = tarMember({ name: 'PaxHeaders/x', type: 'x', body: 'no-space-record' })
    writeFileSync(file, gzipSync(Buffer.concat([...malformedPax, ...tarMember({ name: 'package/x', body: 'x' })])))
    expect([...readTarGz(file).keys()]).toEqual(['package/x'])
  })
})

describe('declaration edge resolution', () => {
  it('resolves a specifier that already names a declaration file', () => {
    const members = new Map<string, Buffer>([
      ['package/lib/a.d.ts', Buffer.from('')],
      ['package/lib/b.d.ts', Buffer.from('')],
    ])
    expect(resolveDtsMember('package/lib/a.d.ts', './b.d.ts', members)).toBe('package/lib/b.d.ts')
  })

  it('falls back to the whole specifier when it has no package segment', () => {
    const crafted = { startsWith: () => false, split: () => [] }
    expect(barePackageName(crafted)).toBe(crafted)
    expect(barePackageName('node:fs')).toBe('node')
    expect(barePackageName('@scope/pkg/entry')).toBe('@scope/pkg')
  })
})

describe('artifact identity', () => {
  it('records compressed and uncompressed digests, member count and key members', () => {
    const { tarball } = packFixture(validMembers())
    const identity = artifactIdentity(tarball)
    expect(identity.compressedSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(identity.compressedBytes).toBe(readFileSync(tarball).length)
    // The SHA-512 pair is the npm `dist.integrity` oracle: the remote
    // read-back compares this exact string without repacking anything.
    const compressed = readFileSync(tarball)
    expect(identity.compressedSha512).toBe(createHash('sha512').update(compressed).digest('hex'))
    expect(identity.integrity).toBe('sha512-' + createHash('sha512').update(compressed).digest('base64'))
    expect(identity.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/)
    expect(identity.uncompressedBytes).toBe(gunzipSync(readFileSync(tarball)).length)
    expect(identity.memberCount).toBe(validMembers().length)
    expect(Object.keys(identity.keyMembers)).toEqual([
      'package/package.json',
      'package/lib/index.js',
      'package/lib/client.js',
    ])
  })

  it('omits key members an archive does not carry', () => {
    const { tarball } = packFixture([['package/other.js', 'x']])
    expect(artifactIdentity(tarball).keyMembers).toEqual({})
  })
})

describe('pack gate', () => {
  it('accepts a complete artifact and prints its identity and members', () => {
    const { code, logs, errors } = runPack(validMembers())
    expect(code).toBe(0)
    expect(errors).toEqual([])
    expect(logs[0]).toMatch(/\[pack:check\] .*dsh-fusion-preset-0\.0\.0\.tgz$/)
    expect(logs[1]).toContain('[pack:check] artifact identity: {"compressedSha256"')
    expect(logs).toContain('[pack:check] the packed artifact is complete')
  })

  it('sorts members and exports the identity for the release record', () => {
    const { logs } = runPack(validMembers())
    const memberLines = logs.filter(line => line.startsWith('  package/'))
    expect(memberLines).toHaveLength(validMembers().length)
    expect([...memberLines].sort()).toEqual(memberLines)
  })

  it('fails every required member that is missing', () => {
    const members = validMembers().filter(([name]) => name !== 'package/LICENSE' && name !== 'package/README.en.md')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors).toContain('[pack:check] FAIL missing required member package/LICENSE')
    expect(errors).toContain('[pack:check] FAIL missing required member package/README.en.md')
    expect(errors).toContain('[pack:check] 2 missing member(s)')
  })

  it('stops at a manifest-less archive instead of guessing its contract', () => {
    const members = validMembers().filter(([name]) => name !== 'package/package.json')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors).toContain('[pack:check] no package/package.json — cannot continue')
  })

  it('requires every exports target the manifest advertises', () => {
    const members = validMembers()
    const manifest = JSON.parse(members[0]![1])
    manifest.exports['./ghost'] = { types: './lib/ghost.d.ts', default: './lib/ghost.js' }
    manifest.exports['./builtin'] = 'node:fs'
    members[0] = ['package/package.json', JSON.stringify(manifest)]
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors).toContain('[pack:check] FAIL exports target ./lib/ghost.d.ts is not in the tarball')
    expect(errors).toContain('[pack:check] FAIL exports target ./lib/ghost.js is not in the tarball')
    expect(errors.some(line => line.includes('./builtin'))).toBe(false)
  })

  it('resolves the main field when exports has no root entry, and refuses a root row it cannot resolve', () => {
    const members = validMembers()
    const manifest = JSON.parse(members[0]![1])
    delete manifest.exports['.']
    members[0] = ['package/package.json', JSON.stringify(manifest)]
    const accepted = runPack(members)
    expect(accepted.code).toBe(0)

    const withoutMain = validMembers()
    const bareManifest = JSON.parse(withoutMain[0]![1])
    delete bareManifest.exports['.']
    delete bareManifest.main
    withoutMain[0] = ['package/package.json', JSON.stringify(bareManifest)]
    const refused = runPack(withoutMain)
    expect(refused.code).toBe(1)
    expect(refused.errors.join('\n')).toContain('names dsh-fusion-preset, which has no resolvable exports entry')
  })

  it('refuses a patch row whose module is missing from the tarball', () => {
    const members = validMembers()
    const manifest = JSON.parse(members[0]![1])
    manifest.exports['./absent'] = { default: './lib/absent.js' }
    members[0] = ['package/package.json', JSON.stringify(manifest)]
    const patch = members.find(([name]) => name === 'package/cordis.patch.yml')!
    patch[1] = patch[1].replace('name: dsh-fusion-preset/client', 'name: dsh-fusion-preset/absent')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('cordis.patch.yml row b resolves to missing package/lib/absent.js')
  })

  it('resolves a string exports entry for a patch row', () => {
    const members = validMembers()
    const patch = members.find(([name]) => name === 'package/cordis.patch.yml')!
    patch[1] = ['insert:', '  - id: only', '    name: dsh-fusion-preset/service'].join('\n')
    const { code, errors } = runPack(members)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('resolves patch rows without an id, and refuses a subpath with no exports entry', () => {
    const members = validMembers()
    const patch = members.find(([name]) => name === 'package/cordis.patch.yml')!
    patch[1] = ['append:', '  - name: dsh-fusion-preset/client'].join('\n')
    const accepted = runPack(members)
    expect(accepted.errors).toEqual([])
    expect(accepted.code).toBe(0)

    const refusedMembers = validMembers()
    const refusedPatch = refusedMembers.find(([name]) => name === 'package/cordis.patch.yml')!
    refusedPatch[1] = ['append:', '  - name: dsh-fusion-preset/unknown'].join('\n')
    const refused = runPack(refusedMembers)
    expect(refused.code).toBe(1)
    expect(refused.errors.join('\n')).toContain('cordis.patch.yml row dsh-fusion-preset/unknown names dsh-fusion-preset/unknown, which has no resolvable exports entry')
  })

  it('skips export targets that are not file paths and ignores null or numeric export values', () => {
    const members = validMembers()
    const manifest = JSON.parse(members[0]![1])
    manifest.exports['./builtin'] = { default: 'node:fs' }
    manifest.exports['./weird'] = 42
    manifest.exports['./nullish'] = null
    members[0] = ['package/package.json', JSON.stringify(manifest)]
    const { code } = runPack(members)
    expect(code).toBe(0)
  })

  it('ignores patch rows that belong to other packages or have no name', () => {
    const members = validMembers()
    const patch = members.find(([name]) => name === 'package/cordis.patch.yml')!
    patch[1] = [
      'insert:',
      '  - id: foreign',
      '    name: upstream-package',
      '  - id: nameless',
      '    disabled: true',
      '  - id: tagged',
      '    name: dsh-fusion-preset',
      '    module: dsh-fusion-preset/client',
    ].join('\n')
    const { code } = runPack(members)
    expect(code).toBe(0)
  })

  it('recognises dynamic import and require specifiers in packed JavaScript', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.js')!
    index[1] = [
      "const lazy = import('yaml')",
      "const legacy = require('node:fs')",
      "export { client } from './client.js'",
      'export const index = [lazy, legacy]',
    ].join('\n')
    const { code, errors } = runPack(members)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('fails a lib entry that imports a private workspace package', () => {
    const members = validMembers()
    const client = members.find(([name]) => name === 'package/lib/client.js')!
    client[1] = "import { x } from '@dsh-fusion-preset/contracts'\nexport const client = x\n"
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('package/lib/client.js imports private workspace package @dsh-fusion-preset/contracts')
  })

  it('follows the import graph through json, index and duplicate edges', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.js')!
    index[1] = [
      "import data from './data'",
      "import './nested'",
      "import './client.js'",
      "export { client } from './client.js'",
      'export const index = data',
    ].join('\n')
    members.push(['package/lib/data.json', '{"x":1}'])
    members.push(['package/lib/nested/index.js', 'export const nested = 1\n'])
    const { code } = runPack(members)
    expect(code).toBe(0)
  })

  it('tolerates a patch file with only one lifecycle list and unnamed rows', () => {
    const members = validMembers()
    const patch = members.find(([name]) => name === 'package/cordis.patch.yml')!
    patch[1] = ['insert:', '  - null', '  - id: no-name', '    disabled: true'].join('\n')
    const { code } = runPack(members)
    expect(code).toBe(0)
  })

  it('fails a chunk the bundler emitted but files dropped', () => {
    const members = validMembers()
    const shared = members.find(([name]) => name === 'package/lib/shared.js')!
    shared[1] = "import './dropped-chunk.js'\nexport const shared = 1\n"
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('package/lib/shared.js imports ./dropped-chunk.js, which is not in the tarball')
  })

  it('fails an archive that ships too few declaration files', () => {
    const members = validMembers().filter(([name]) => !/\/[c-g]\.d\.ts$/u.test(name))
    const remaining = members.filter(([name]) => name.endsWith('.d.ts')).length
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain(`declaration files are missing from the tarball (found ${String(remaining)})`)
  })

  it('fails a declaration referencing a private package or an absolute path', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.d.ts')!
    index[1] = [
      "export * from '@dsh-fusion-preset/contracts'",
      "export type T = ' /tmp/leaked'",
    ].join('\n')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('package/lib/index.d.ts references a private workspace package')
    expect(errors.join('\n')).toContain('package/lib/index.d.ts contains an absolute filesystem path')
  })

  it('scans side-effect imports and whitespace-separated import type expressions in declarations', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.d.ts')!
    index[1] = [
      "import './b.js'",
      "export type Spaced = import ('./c.js').C",
      "export declare const value: Spaced",
    ].join('\n')
    const { code, errors } = runPack(members)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('fails a declaration that keeps a source extension', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.d.ts')!
    index[1] = "export * from './a.ts'"
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('package/lib/index.d.ts keeps a source extension in a published declaration: ./a.ts')
  })

  it('fails an unresolved declaration reference and an undeclared external type dependency', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.d.ts')!
    index[1] = [
      "export * from './missing.js'",
      "import type { X } from '@scope/unlisted'",
      "import type { Y } from 'unlisted-runtime'",
      "import type { Z } from 'node:fs'",
      'export declare const value: X | Y | Z',
    ].join('\n')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('package/lib/index.d.ts references ./missing.js, which is not in the tarball')
    expect(errors.join('\n')).toContain('package/lib/index.d.ts references undeclared external type dependency @scope/unlisted')
    expect(errors.join('\n')).toContain('package/lib/index.d.ts references undeclared external type dependency unlisted-runtime')
    expect(errors.join('\n')).not.toContain('node')
  })

  it('resolves declaration edges through index files and import() types', () => {
    const members = validMembers()
    const index = members.find(([name]) => name === 'package/lib/index.d.ts')!
    index[1] = [
      "export * from './nested'",
      "export type Lazy = import('./b.js').B",
      "import type { X } from 'yaml'",
      'export declare const value: Lazy & X',
    ].join('\n')
    members.push(['package/lib/nested/index.d.ts', 'export declare const nested: number'])
    const { code, errors } = runPack(members)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('declares the package allowlist from whichever dependency blocks exist', () => {
    const members = validMembers()
    const manifest = JSON.parse(members[0]![1])
    delete manifest.dependencies
    delete manifest.peerDependencies
    manifest.optionalDependencies = { yaml: '^2.0.0' }
    members[0] = ['package/package.json', JSON.stringify(manifest)]
    const { code, errors } = runPack(members)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('accepts an archive without a patch file while still failing the required member', () => {
    const members = validMembers().filter(([name]) => name !== 'package/cordis.patch.yml')
    const { code, errors } = runPack(members)
    expect(code).toBe(1)
    expect(errors).toContain('[pack:check] FAIL missing required member package/cordis.patch.yml')
  })
})

describe('pack invocation', () => {
  interface SpawnCall { command: string; args: string[]; options: Record<string, unknown> }

  function mockSpawn(result: { status: number | null; stdout?: string; stderr?: string; error?: Error }, onCall?: (dir: string) => void) {
    const calls: SpawnCall[] = []
    vi.doMock('node:child_process', () => ({
      spawnSync: (command: string, args: string[], options: Record<string, unknown>) => {
        calls.push({ command, args: [...args], options })
        const destination = args[args.indexOf('--pack-destination') + 1]
        onCall?.(destination)
        return {
          status: result.status,
          ...(result.stdout === undefined ? {} : { stdout: result.stdout }),
          ...(result.stderr === undefined ? {} : { stderr: result.stderr }),
          error: result.error,
        }
      },
    }))
    return calls
  }

  it('runs the package-manager entry through node when pnpm exported a JavaScript entry', async () => {
    const destination = scratch()
    const calls = mockSpawn({ status: 0 }, dir => writeFileSync(join(dir, 'dsh-fusion-preset-1.0.0.tgz'), 'bytes'))
    const saved = process.env.npm_execpath
    process.env.npm_execpath = '/opt/pnpm/bin/pnpm.cjs'
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=node-entry')
      const packed = module.packTarball(destination)
      expect(packed.tarball).toBe(join(destination, 'dsh-fusion-preset-1.0.0.tgz'))
    } finally {
      if (saved === undefined) delete process.env.npm_execpath
      else process.env.npm_execpath = saved
    }
    expect(calls[0]?.command).toBe(process.execPath)
    expect(calls[0]?.args[0]).toBe('/opt/pnpm/bin/pnpm.cjs')
    expect(calls[0]?.args.slice(1)).toEqual(['pack', '--pack-destination', destination])
  })

  it('executes a non-JavaScript npm_execpath directly without a shell', async () => {
    const destination = scratch()
    const calls = mockSpawn({ status: 0 }, dir => writeFileSync(join(dir, 'x.tgz'), 'bytes'))
    const saved = process.env.npm_execpath
    process.env.npm_execpath = '/usr/local/bin/pnpm'
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=direct')
      module.packTarball(destination)
    } finally {
      if (saved === undefined) delete process.env.npm_execpath
      else process.env.npm_execpath = saved
    }
    expect(calls[0]?.command).toBe('/usr/local/bin/pnpm')
    expect(calls[0]?.options.shell).toBeUndefined()
  })

  it('falls back to pnpm on PATH and uses a shell on Windows', async () => {
    const destination = scratch()
    const calls = mockSpawn({ status: 0 }, dir => writeFileSync(join(dir, 'x.tgz'), 'bytes'))
    const saved = process.env.npm_execpath
    delete process.env.npm_execpath
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=path')
      module.packTarball(destination)
    } finally {
      Object.defineProperty(process, 'platform', platform)
      if (saved !== undefined) process.env.npm_execpath = saved
    }
    expect(calls[0]?.command).toBe('pnpm')
    expect(calls[0]?.options.shell).toBe(true)
  })

  it('reports a failed pack with the captured output and the spawn error', async () => {
    mockSpawn({ status: 3, stdout: 'stdout-detail', stderr: 'stderr-detail', error: new Error('spawn exploded') })
    const saved = process.env.npm_execpath
    delete process.env.npm_execpath
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=failure')
      expect(() => module.packTarball(scratch())).toThrow(/pnpm pack failed \(exit 3, spawn exploded\):\n.*stdout-detail.*stderr-detail/s)
    } finally {
      if (saved !== undefined) process.env.npm_execpath = saved
    }
  })

  it('reports a failed pack without a spawn error using the exit status alone', async () => {
    mockSpawn({ status: 2, stdout: 'out', stderr: 'err' })
    const saved = process.env.npm_execpath
    delete process.env.npm_execpath
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=plain-failure')
      expect(() => module.packTarball(scratch())).toThrow('pnpm pack failed (exit 2):\nouterr')
    } finally {
      if (saved !== undefined) process.env.npm_execpath = saved
    }
  })

  it('treats a spawn result without captured streams as empty output', async () => {
    mockSpawn({ status: 4 })
    const saved = process.env.npm_execpath
    delete process.env.npm_execpath
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=no-streams')
      expect(() => module.packTarball(scratch())).toThrow('pnpm pack failed (exit 4):\n')
    } finally {
      if (saved !== undefined) process.env.npm_execpath = saved
    }
  })

  it('reports a successful pack that produced no tarball', async () => {
    mockSpawn({ status: 0, stdout: 'packed-output', stderr: '' })
    const saved = process.env.npm_execpath
    delete process.env.npm_execpath
    try {
      const module = await import('../../scripts/check-pack.mjs?pack=empty')
      expect(() => module.packTarball(scratch())).toThrow(/pnpm pack produced no \.tgz/)
    } finally {
      if (saved !== undefined) process.env.npm_execpath = saved
    }
  })
})

describe('direct invocation', () => {
  it('runs the gate as a command and leaves a clean exit code behind', async () => {
    const bundle = packFixture(validMembers())
    const fakePnpm = join(scratch(), 'fake-pnpm.mjs')
    writeFileSync(fakePnpm, [
      "import { readFileSync, writeFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      'const args = process.argv.slice(2)',
      "const destination = args[args.indexOf('--pack-destination') + 1]",
      "writeFileSync(join(destination, 'dsh-fusion-preset-0.0.0.tgz'), readFileSync(process.env.FAKE_PACK_SOURCE))",
    ].join('\n'))
    const streams = captureStreams()
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const savedExecPath = process.env.npm_execpath
    const savedSource = process.env.FAKE_PACK_SOURCE
    process.argv = [process.execPath, fileURLToPath(new URL('../../scripts/check-pack.mjs', import.meta.url))]
    process.exitCode = undefined
    process.env.npm_execpath = fakePnpm
    process.env.FAKE_PACK_SOURCE = bundle.tarball
    vi.resetModules()
    try {
      await import('../../scripts/check-pack.mjs?direct=invocation')
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
      if (savedExecPath === undefined) delete process.env.npm_execpath
      else process.env.npm_execpath = savedExecPath
      if (savedSource === undefined) delete process.env.FAKE_PACK_SOURCE
      else process.env.FAKE_PACK_SOURCE = savedSource
    }
    expect(streams.logs).toContain('[pack:check] the packed artifact is complete')
    expect(process.exitCode).toBe(savedExitCode)
  })
})

describe('tarball argument', () => {
  it('returns undefined when the flag is absent, so the gate packs its own copy', () => {
    expect(tarballArgument(['node', 'script'])).toBeUndefined()
    expect(tarballArgument(['node', 'script', '--other', '--tarballer'])).toBeUndefined()
  })

  it('returns the explicit candidate path the release pipeline verified', () => {
    expect(tarballArgument(['node', 'script', '--tarball', 'candidate.tgz'])).toBe('candidate.tgz')
    expect(tarballArgument(['--tarball', '/tmp/candidate.tgz'])).toBe('/tmp/candidate.tgz')
  })

  it('refuses a missing value and a value that is another flag', () => {
    expect(() => tarballArgument(['node', 'script', '--tarball'])).toThrow('--tarball requires a tarball path')
    expect(() => tarballArgument(['--tarball', '--verbose'])).toThrow('--tarball requires a tarball path')
  })
})

describe('borrowed candidate tarball', () => {
  it('checks a pre-packed tarball without removing it or its directory', () => {
    const fixture = packFixture(validMembers())
    const streams = captureStreams()
    const code = checkPack(() => ({ dir: undefined, tarball: fixture.tarball }))
    expect(code).toBe(0)
    expect(streams.logs).toContain('[pack:check] the packed artifact is complete')
    // The borrowed-candidate branch must not delete evidence the release
    // pipeline owns: the tarball and every member byte survive the gate.
    expect(existsSync(fixture.tarball)).toBe(true)
    expect(readFileSync(fixture.tarball).length).toBeGreaterThan(0)
  })
})

describe('borrowed candidate negative case', () => {
  it('fails an incomplete borrowed tarball and still preserves the evidence', () => {
    const members = validMembers().filter(([name]) => name !== 'package/LICENSE')
    const fixture = packFixture(members)
    const streams = captureStreams()
    const code = checkPack(() => ({ dir: undefined, tarball: fixture.tarball }))
    expect(code).toBe(1)
    expect(streams.errors.some(line => line.includes('missing required member package/LICENSE'))).toBe(true)
    expect(existsSync(fixture.tarball)).toBe(true)
  })
})

describe('direct invocation with --tarball', () => {
  it('checks the exact candidate file the command line names', async () => {
    const bundle = packFixture(validMembers())
    const streams = captureStreams()
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const script = fileURLToPath(new URL('../../scripts/check-pack.mjs', import.meta.url))
    process.argv = [process.execPath, script, '--tarball', bundle.tarball]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/check-pack.mjs?direct=tarball')
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    expect(streams.logs).toContain('[pack:check] the packed artifact is complete')
    expect(existsSync(bundle.tarball)).toBe(true)
    expect(process.exitCode).toBe(savedExitCode)
  })
})
