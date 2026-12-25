import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { artifactIdentity, main as checkPack, readTarGz } from '../../scripts/check-pack.mjs'
import { decodeSessionFrames, executionSessions } from '../../scripts/e2e/session-log.mjs'
import { exitProvesRequestedTerminate } from '../../scripts/lib/m8-b3-task-crash-process.mjs'

/** Zstandard frame magic number (little-endian 0xFD2FB528). */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd]

/** Bytes of a little-endian integer written with an exact field width. */
function littleEndian(value: number, width: number): number[] {
  const bytes: number[] = []
  let remaining = value
  for (let index = 0; index < width; index += 1) {
    bytes.push(remaining & 0xff)
    remaining = Math.floor(remaining / 256)
  }
  return bytes
}

/**
 * Build a frame header whose Frame_Content_Size uses the requested encoding.
 *
 * The zstd format has four content-size encodings: absent (or one byte when the
 * frame is single-segment), two bytes (value plus 256), four bytes and eight
 * bytes.
 */
function frameHeader(contentSize: number, singleSegment: boolean, contentSizeFlag: number): number[] {
  const descriptor = (contentSizeFlag << 6) | (singleSegment ? 0x20 : 0)
  const header = [...ZSTD_MAGIC, descriptor]
  if (!singleSegment) header.push(0x00)
  const length = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : contentSizeFlag === 1 ? 2 : contentSizeFlag === 2 ? 4 : 8
  header.push(...littleEndian(length === 2 ? contentSize - 256 : contentSize, length))
  return header
}

/** One valid frame made of a single raw block. */
function rawFrame(text: string, singleSegment = true, contentSizeFlag = 0): Buffer {
  const data = [...Buffer.from(text)]
  const header = frameHeader(data.length, singleSegment, contentSizeFlag)
  header.push(...littleEndian((data.length << 3) | 1, 3))
  return Buffer.from([...header, ...data])
}

/** One valid frame made of a single run-length-encoded block. */
function rleFrame(byte: number, size: number, singleSegment = true, contentSizeFlag = 0): Buffer {
  const header = frameHeader(size, singleSegment, contentSizeFlag)
  header.push(...littleEndian((size << 3) | (1 << 1) | 1, 3))
  header.push(byte)
  return Buffer.from(header)
}

/** One frame whose single block declares the reserved block type. */
function reservedBlockFrame(): Buffer {
  const header = frameHeader(0, true, 0)
  header.push(...littleEndian((0 << 3) | (3 << 1) | 1, 3))
  return Buffer.from(header)
}

/** One frame whose last block claims more payload bytes than the buffer holds. */
function truncatedBlockFrame(): Buffer {
  const header = frameHeader(0, true, 0)
  header.push(...littleEndian((0x1000 << 3) | 1, 3))
  return Buffer.from(header)
}

const temporaryDirectories: string[] = []

function scratchDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'fusion-long-tail-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('persisted Session zstd frame scanning', () => {
  it('decodes concatenated frames that carry every content-size encoding', () => {
    const directory = scratchDirectory()
    const cases: { text: string; singleSegment: boolean; contentSizeFlag: number }[] = []
    for (const singleSegment of [true, false]) {
      for (const contentSizeFlag of [0, 1, 2, 3]) {
        // The two-byte content-size encoding stores the length offset by 256, so
        // that frame needs at least 256 payload bytes.
        const text = 'frame-' + String(contentSizeFlag) + '-' + String(singleSegment) + ':' + 'x'.repeat(contentSizeFlag === 1 ? 256 : 16)
        cases.push({ text, singleSegment, contentSizeFlag })
      }
    }
    const file = join(directory, 'every-encoding.zstd')
    writeFileSync(file, Buffer.concat(cases.map(entry => rawFrame(entry.text, entry.singleSegment, entry.contentSizeFlag))))
    expect(decodeSessionFrames(file)).toBe(cases.map(entry => entry.text).join(''))
  })

  it('decodes a run-length-encoded block and keeps the frame boundary exact', () => {
    const directory = scratchDirectory()
    const first = '{"type":"turn/start","seq":1}\n'
    const repeated = 'A'.repeat(96)
    const file = join(directory, 'rle.zstd')
    writeFileSync(file, Buffer.concat([rawFrame(first), rleFrame('A'.charCodeAt(0), repeated.length)]))
    expect(decodeSessionFrames(file)).toBe(first + repeated)
  })

  it('stops at a reserved block type instead of trusting later bytes', () => {
    const directory = scratchDirectory()
    const first = '{"type":"turn/start","seq":1}\n'
    const later = '{"type":"turn/end","seq":2}\n'
    const file = join(directory, 'reserved.zstd')
    writeFileSync(file, Buffer.concat([rawFrame(first), reservedBlockFrame(), rawFrame(later)]))
    // The reserved block is not durable evidence: scanning stops there, so the
    // earlier frame is still returned and the later frame is never trusted.
    expect(decodeSessionFrames(file)).toBe(first)
  })

  it('stops at a block size that overruns the buffer instead of yielding a partial event', () => {
    const directory = scratchDirectory()
    const first = '{"type":"turn/start","seq":1}\n'
    const later = '{"type":"turn/end","seq":2}\n'
    const file = join(directory, 'truncated.zstd')
    writeFileSync(file, Buffer.concat([rawFrame(first), truncatedBlockFrame(), rawFrame(later)]))
    expect(decodeSessionFrames(file)).toBe(first)
  })

  it('falls back to plain JSONL when no frame magic is present', () => {
    const directory = scratchDirectory()
    const plain = '{"type":"turn/start","seq":1}\n{"type":"turn/end","seq":2}\n'
    const file = join(directory, 'plain.jsonl.zstd')
    writeFileSync(file, Buffer.from(plain))
    expect(decodeSessionFrames(file)).toBe(plain)
  })
})

describe('crash harness exit classification', () => {
  const originalPlatform = process.platform

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  })

  it('rejects an exit record that never proves a terminate request', () => {
    expect(exitProvesRequestedTerminate(null)).toBe(false)
    expect(exitProvesRequestedTerminate(undefined)).toBe(false)
    expect(exitProvesRequestedTerminate({ timeout: true })).toBe(false)
  })

  it('requires the POSIX SIGKILL signal with no ordinary exit code', () => {
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    expect(exitProvesRequestedTerminate({ code: null, signal: 'SIGKILL' })).toBe(true)
    expect(exitProvesRequestedTerminate({ code: 0, signal: null })).toBe(false)
    expect(exitProvesRequestedTerminate({ code: null, signal: 'SIGTERM' })).toBe(false)
    expect(exitProvesRequestedTerminate({ code: 137, signal: 'SIGKILL' })).toBe(false)
  })

  it('accepts only a non-zero coded exit as Windows termination evidence', () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    expect(exitProvesRequestedTerminate({ code: 1, signal: null })).toBe(true)
    expect(exitProvesRequestedTerminate({ code: 0, signal: null })).toBe(false)
    expect(exitProvesRequestedTerminate({ code: null, signal: 'SIGKILL' })).toBe(false)
    expect(exitProvesRequestedTerminate({ code: null, signal: null })).toBe(false)
  })
})

/** One 512-byte ustar header; the fields the reader inspects are filled in. */
function tarHeader(name: string, size: number, type: string, prefix = ''): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write(size.toString(8).padStart(11, '0') + ' ', 124, 12, 'ascii')
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write(prefix, 345, 155, 'utf8')
  return header
}

/** One tar member: header plus padded body. */
function tarMember(name: string, body: Buffer, type = '0', prefix = ''): Buffer {
  const padding = Buffer.alloc((512 - (body.length % 512)) % 512)
  return Buffer.concat([tarHeader(name, body.length, type, prefix), body, padding])
}

/** One pax extended header body that records the next member's full path. */
function paxPathBody(path: string): Buffer {
  let digits = 1
  for (;;) {
    const total = path.length + 7 + digits
    if (String(total).length === digits) return Buffer.from(String(total) + ' path=' + path + '\n')
    digits = String(total).length
  }
}

/** Build one gzip-compressed tar archive from prepared member blocks. */
function tarGz(members: Buffer[]): Buffer {
  return gzipSync(Buffer.concat([...members, Buffer.alloc(1024)]))
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

describe('packed artifact identity', () => {
  it('runs the direct CLI and reports missing members from the packed archive', async () => {
    const dir = scratchDirectory()
    const source = join(dir, 'incomplete.tgz')
    const pack = join(dir, 'fixture-pack.mjs')
    writeFileSync(source, tarGz([tarMember('package/package.json', Buffer.from('{}'))]))
    writeFileSync(pack, [
      "import { copyFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      "const directory = process.argv[process.argv.indexOf('--pack-destination') + 1]",
      "copyFileSync(process.env.FUSION_TEST_PACK, join(directory, 'bundle.tgz'))",
    ].join('\n'))
    const originalArgv = process.argv
    const originalExit = process.exitCode
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('npm_execpath', pack)
    vi.stubEnv('FUSION_TEST_PACK', source)
    try {
      process.argv = [process.execPath, fileURLToPath(new URL('../../scripts/check-pack.mjs', import.meta.url))]
      vi.resetModules()
      await import('../../scripts/check-pack.mjs')
      expect(process.exitCode).toBe(1)
      expect(error).toHaveBeenCalledWith('[pack:check] FAIL missing required member package/lib/index.js')
      expect(existsSync(source)).toBe(true)
    } finally {
      process.exitCode = originalExit
      process.argv = originalArgv
      vi.unstubAllEnvs()
      log.mockRestore()
      error.mockRestore()
    }
  })
  it('prints the checked archive identity and disposes owned archives on success and failure', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      for (const manifest of [undefined, '{}']) {
        const dir = scratchDirectory()
        const tarball = join(dir, 'fixture.tgz')
        const members = manifest === undefined ? [] : [
          tarMember('package/package.json', Buffer.from(manifest)),
          tarMember('package/cordis.patch.yml', Buffer.from('{}')),
          ...['README.md', 'README.en.md', 'CHANGELOG.md', 'CHANGELOG.en.md', 'LICENSE', 'NOTICE', 'lib/index.js', 'lib/client.js',
            'lib/index.d.ts', 'lib/client.d.ts', ...Array.from({ length: 6 }, (_, index) => `lib/extra-${index}.d.ts`)]
            .map(name => tarMember('package/' + name, Buffer.from(''))),
        ]
        writeFileSync(tarball, tarGz(members))
        expect(checkPack(() => ({ dir, tarball }))).toBe(manifest === undefined ? 1 : 0)
        expect(log).toHaveBeenCalledWith(expect.stringContaining('[pack:check] artifact identity:'))
        expect(existsSync(dir)).toBe(false)
      }
      expect(error).toHaveBeenCalledWith(expect.stringContaining('no package/package.json'))
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })
  it('derives identity digests over pax, GNU long-name, prefixed and ordinary members', () => {
    const directory = scratchDirectory()
    const manifest = Buffer.from('{"name":"dsh-fusion-preset"}\n')
    const index = Buffer.from('export {};\n')
    const paxPath = 'package/' + 'deep/'.repeat(30) + 'member.json'
    const longName = 'package/lib/' + 'x'.repeat(120) + '.js'
    const prefixed = 'package/prefix/member.txt'
    const prefixedBody = Buffer.from('prefixed body')
    const file = join(directory, 'bundle.tgz')
    const archive = tarGz([
      // The pax header renames the member that follows it.
      tarMember('././@PaxHeader', paxPathBody(paxPath), 'x'),
      tarMember('package/truncated', manifest),
      // The GNU long-name header does the same for names past the 100-byte field.
      tarMember('././@LongLink', Buffer.from(longName + '\0'), 'L'),
      tarMember('package/long-name', index),
      // The ustar prefix (splits the path at 155 bytes) is the third encoding.
      tarMember('member.txt', prefixedBody, '0', 'package/prefix'),
      tarMember('package/package.json', manifest),
      tarMember('package/lib/index.js', index),
    ])
    writeFileSync(file, archive)

    const members = readTarGz(file)
    expect([...members.keys()].sort()).toEqual([paxPath, longName, prefixed, 'package/package.json', 'package/lib/index.js'].sort())
    expect(members.get(prefixed)?.toString('utf8')).toBe('prefixed body')

    const identity = artifactIdentity(file)
    expect(identity.compressedBytes).toBe(archive.length)
    expect(identity.compressedSha256).toBe(sha256(archive))
    const uncompressed = gunzipSync(archive)
    expect(identity.uncompressedBytes).toBe(uncompressed.length)
    expect(identity.uncompressedSha256).toBe(sha256(uncompressed))
    expect(identity.memberCount).toBe(members.size)
    const manifestText = [...members.keys()].sort()
      .map(name => sha256(members.get(name) as Buffer) + '  ' + name)
      .join('\n') + '\n'
    expect(identity.memberManifestSha256).toBe(sha256(Buffer.from(manifestText)))
    expect(Object.keys(identity.keyMembers).sort()).toEqual(['package/lib/index.js', 'package/package.json'])
    expect(identity.keyMembers['package/package.json']).toBe(sha256(manifest))
    expect(artifactIdentity(file)).toEqual(identity)
  })

  it('omits key members an archive does not ship', () => {
    const directory = scratchDirectory()
    const file = join(directory, 'partial.tgz')
    writeFileSync(file, tarGz([tarMember('package/client-only.js', Buffer.from('client'))]))
    const identity = artifactIdentity(file)
    expect(identity.memberCount).toBe(1)
    expect(identity.keyMembers).toEqual({})
  })
})

it('excludes only blank Hero configuration from native execution counts', () => {
  const draft = { id: 'hero', events: [{ type: 'session' }, { type: 'permission/preset' }] }
  const lead = { id: 'lead', events: [...draft.events, { type: 'agent/inbox/spliced' }] }
  const child = { ...draft, id: 'fusion-sidekick-one' }
  const empty = { id: 'unreadable', events: [] }
  expect(executionSessions([draft, lead, child, empty])).toEqual([lead, child, empty])
})
