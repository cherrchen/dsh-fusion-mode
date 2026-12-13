import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { decodeSessionFrames, readSessions } from '../../scripts/e2e/session-log.mjs'

describe('persisted Session log frames', () => {
  let home: string
  let file: string
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'fusion-session-frames-'))
    file = join(home, 'events.zstd')
  })
  afterEach(() => { rmSync(home, { recursive: true, force: true }) })

  it('reads plaintext and independently flushed zstd frames in order', () => {
    const first = '{"type":"turn/start","seq":1}\n'
    const second = JSON.stringify({ type: 'tool/result', seq: 2, text: '✓'.repeat(300) }) + '\n'
    writeFileSync(file, first)
    expect(decodeSessionFrames(file)).toBe(first)
    const secondFrame = zstdCompressSync(second, {
      params: { [constants.ZSTD_c_contentSizeFlag]: 0, [constants.ZSTD_c_checksumFlag]: 1 },
    })
    writeFileSync(file, Buffer.concat([zstdCompressSync(first), secondFrame]))
    expect(decodeSessionFrames(file)).toBe(first + second)
  })

  it('retains prior events when the last frame is torn and never yields the partial event', () => {
    const first = '{"type":"turn/start","seq":1}\n'
    const encoded = zstdCompressSync('{"type":"turn/end","seq":2}\n', {
      params: { [constants.ZSTD_c_checksumFlag]: 1 },
    })
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
    for (const trailing of [magic, encoded.subarray(0, 8), encoded.subarray(0, -2), magic.subarray(0, 3)]) {
      writeFileSync(file, Buffer.concat([zstdCompressSync(first), trailing]))
      expect(decodeSessionFrames(file)).toBe(first)
    }
  })

  it('reads only persisted session artifacts and retains the stable session IDs', () => {
    expect(readSessions(home)).toEqual([])
    const bucket = join(home, 'sessions', '2026-12')
    const lead = join(bucket, 'lead-a')
    const orphan = join(bucket, 'orphan')
    mkdirSync(lead, { recursive: true })
    mkdirSync(orphan)
    writeFileSync(join(orphan, 'other.txt'), 'unrelated')
    writeFileSync(join(lead, 'session.v4.jsonl.zstd'), Buffer.concat([
      zstdCompressSync('{"type":"turn/start","seq":1}\n'),
      zstdCompressSync('{"type":"turn/end","seq":2}\n'),
    ]))

    expect(readSessions(home)).toEqual([{ id: 'lead-a', events: [
      { type: 'turn/start', seq: 1 },
      { type: 'turn/end', seq: 2 },
    ] }])
  })
})
