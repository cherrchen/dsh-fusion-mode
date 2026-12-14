import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  approvalOccurrence,
  decodeSessionFrames,
  readSession,
  readSessions,
  toolOccurrence,
  turnBoundary,
  waitForSessionEvents,
} from '../../scripts/e2e/session-log.mjs'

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

describe('session log frame boundaries', () => {
  let home: string
  let file: string
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'fusion-session-boundaries-'))
    file = join(home, 'events.zstd')
  })
  afterEach(() => { rmSync(home, { recursive: true, force: true }) })

  /** One minimal raw-block zstd frame carrying text. */
  function rawFrame(text: string, options: { singleSegment?: boolean; checksumBytes?: boolean; dictionaryFlag?: number; contentSizeFlag?: number } = {}): Buffer {
    const payload = Buffer.from(text, 'utf8')
    const parts: number[] = [0x28, 0xb5, 0x2f, 0xfd]
    let descriptor = 0
    if (options.singleSegment !== false) descriptor |= 0x20
    if (options.checksumBytes === true) descriptor |= 0x04
    descriptor |= (options.contentSizeFlag ?? 0) << 6
    descriptor |= options.dictionaryFlag ?? 0
    parts.push(descriptor)
    if (options.singleSegment === false) parts.push(0)
    const dictionaryBytes = [0, 1, 2, 4][options.dictionaryFlag ?? 0]
    for (let index = 0; index < dictionaryBytes; index += 1) parts.push(0)
    const sizeFlag = options.contentSizeFlag ?? 0
    if (sizeFlag === 0) {
      if (options.singleSegment !== false) parts.push(payload.length)
    } else {
      const width = sizeFlag === 1 ? 2 : sizeFlag === 2 ? 4 : 8
      for (let index = 0; index < width; index += 1) parts.push(index === 0 ? payload.length : 0)
    }
    const header = 1 | (0 << 1) | (payload.length << 3)
    parts.push(header & 0xff, (header >> 8) & 0xff, (header >> 16) & 0xff)
    parts.push(...payload)
    return Buffer.from(parts)
  }

  it('decodes raw-block frames for every content-size and dictionary header shape', () => {
    for (const flags of [
      {},
      { singleSegment: false },
      { contentSizeFlag: 1 },
      { contentSizeFlag: 2 },
      { contentSizeFlag: 3 },
      { dictionaryFlag: 1 },
      { dictionaryFlag: 2 },
      { dictionaryFlag: 3 },
    ]) {
      const frame = rawFrame('raw:' + JSON.stringify(flags) + '\n', flags)
      writeFileSync(file, frame)
      // A dictionary-flagged frame cannot decode without its dictionary, so
      // the reader treats it as torn; the header parser still had to walk it.
      const shaped = flags as { dictionaryFlag?: number; contentSizeFlag?: number }
      // A 2-byte content-size field carries an implicit +256 offset, so this
      // short payload cannot be represented; the frame is still parsed and the
      // decoder then rejects it as torn. A zero dictionary id means no
      // dictionary, so those frames still decode.
      const expected = shaped.contentSizeFlag === 1 ? '' : 'raw:' + JSON.stringify(flags) + '\n'
      expect(decodeSessionFrames(file), JSON.stringify(flags)).toBe(expected)
    }
  })

  it('walks RLE and multi-block frames through their block headers', () => {
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
    // Single-segment frame: descriptor, one-byte content size, then one RLE
    // block of three 'a' bytes.
    const rle = Buffer.concat([magic, Buffer.from([0x20, 0x03]), Buffer.from([1 | (1 << 1) | (3 << 3), 0x00, 0x00, 0x61])])
    writeFileSync(file, rle)
    expect(decodeSessionFrames(file)).toBe('aaa')
    // One non-last raw block followed by a last raw block.
    const firstHeader = 0 | (0 << 1) | (2 << 3)
    const lastHeader = 1 | (0 << 1) | (1 << 3)
    const multi = Buffer.concat([
      magic,
      Buffer.from([0x20, 0x03]),
      Buffer.from([firstHeader & 0xff, (firstHeader >> 8) & 0xff, 0]),
      Buffer.from('ab'),
      Buffer.from([lastHeader & 0xff, 0, 0]),
      Buffer.from('c'),
    ])
    writeFileSync(file, multi)
    expect(decodeSessionFrames(file)).toBe('abc')
  })

  it('skips foreign bytes before a frame and decodes the frame after them', () => {
    writeFileSync(file, Buffer.concat([Buffer.from('not a frame\n'), rawFrame('{"seq":1}\n')]))
    expect(decodeSessionFrames(file)).toBe('{"seq":1}\n')
  })

  it('rejects malformed frame headers without emitting their payloads', () => {
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
    const cases = [
      magic, // truncated: the descriptor and first block header are absent
      Buffer.concat([magic, Buffer.from([0x20, 0x00, 0x07, 0x00, 0x00])]), // reserved block type
      Buffer.concat([magic, Buffer.from([0x20, 0x05, 0x01 | (5 << 3), 0x00, 0x00, 0x61])]), // truncated raw block
      Buffer.concat([magic, Buffer.from([0x24, 0x00, 0x01, 0x00, 0x00])]), // block present but checksum truncated
    ]
    for (const bytes of cases) {
      writeFileSync(file, bytes)
      expect(decodeSessionFrames(file), bytes.toString('hex')).toBe('')
    }
  })
})

describe('session log event interpretation', () => {
  it('resolves approval occurrences and their enclosing turn boundary', () => {
    const events = [
      { type: 'turn/start', seq: 1 },
      { type: 'approval/asked', seq: 2, data: { id: 'r1' } },
      { type: 'approval/decided', seq: 3, data: { id: 'r1', outcome: 'allow' } },
      { type: 'turn/end', seq: 4 },
      { type: 'turn/start', seq: 5 },
      { type: 'approval/asked', seq: 6, data: null },
      { type: 'approval/decided', seq: 7, data: { id: 'r1', outcome: 'deny' } },
    ]
    expect(approvalOccurrence(events, 'r1')).toEqual({
      asked: [2],
      decided: [
        { seq: 3, outcome: 'allow' },
        { seq: 7, outcome: 'deny' },
      ],
      enclosingTurnStart: 1,
      turnEndAfter: 4,
      turnStartsAfterEnd: [5],
    })
    expect(approvalOccurrence(events, 'missing')).toMatchObject({ asked: [], decided: [], enclosingTurnStart: null })
  })

  it('resolves a null or absent turn boundary sequence to empty facts', () => {
    expect(turnBoundary([{ type: 'turn/start', seq: 1 }], null)).toEqual({ enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] })
    expect(turnBoundary([{ type: 'turn/start', seq: 1 }], undefined as any)).toEqual({ enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] })
    expect(turnBoundary([], 5)).toEqual({ enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] })
    // A turn/end that precedes the sequence is not "after" it.
    expect(turnBoundary([
      { type: 'turn/end', seq: 1 },
      { type: 'turn/start', seq: 2 },
      { type: 'turn/end', seq: 9 },
      { type: 'turn/end', seq: 12 },
    ], 5)).toEqual({ enclosingTurnStart: 2, turnEndAfter: 9, turnStartsAfterEnd: [] })
  })

  it('renders tool calls and results including dispatch events and error details', () => {
    const events = [
      { type: 'tool/call', seq: 1, data: { name: 'inspect', isError: false } },
      { type: 'tool/ptc-dispatch-start', seq: 2, data: { name: 'inspect' } },
      { type: 'tool/call', seq: 3, data: null },
      { type: 'tool/result', seq: 4, data: { name: 'inspect', isError: true, error: { code: 'E_FAIL' }, content: [{ type: 'text', text: 'first' }, { type: 'image', data: 'x' }, null, { type: 'text' }] } },
      { type: 'tool/ptc-dispatch', seq: 5, data: { name: 'inspect', content: [{ type: 'text', text: 'second' }] } },
      { type: 'tool/result', seq: 6, data: { name: 'inspect', isError: false, error: null, content: 'not-an-array' } },
      { type: 'tool/result', seq: 7, data: { name: 'inspect', content: [] } },
      { type: 'tool/result', seq: 8, data: { name: 'inspect', error: {}, content: [] } },
    ]
    expect(toolOccurrence(events, 'inspect')).toEqual({
      calls: [
        { type: 'tool/call', seq: 1 },
        { type: 'tool/ptc-dispatch-start', seq: 2 },
      ],
      results: [
        { type: 'tool/result', seq: 4, isError: true, errorCode: 'E_FAIL', text: 'first' },
        { type: 'tool/ptc-dispatch', seq: 5, isError: false, errorCode: '', text: 'second' },
        { type: 'tool/result', seq: 6, isError: false, errorCode: '', text: '' },
        { type: 'tool/result', seq: 7, isError: false, errorCode: '', text: '' },
        { type: 'tool/result', seq: 8, isError: false, errorCode: '', text: '' },
      ],
    })
    expect(toolOccurrence(events, 'absent')).toEqual({ calls: [], results: [] })
  })
})

describe('persisted Session queries', () => {
  let home: string
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'fusion-session-query-')) })
  afterEach(() => { rmSync(home, { recursive: true, force: true }) })

  it('reads one Session by id and an absent Session as empty', () => {
    const session = join(home, 'sessions', 'bucket', 'session-a')
    mkdirSync(session, { recursive: true })
    writeFileSync(join(session, 'session.v4.jsonl.zstd'), zstdCompressSync('{"type":"turn/start","seq":1}\n'))
    expect(readSession(home, 'session-a')).toEqual([{ type: 'turn/start', seq: 1 }])
    expect(readSession(home, 'missing')).toEqual([])
  })

  it('waits for a matching persisted event and returns the last observation on timeout', async () => {
    const session = join(home, 'sessions', 'bucket', 'session-b')
    mkdirSync(session, { recursive: true })
    writeFileSync(join(session, 'session.v4.jsonl.zstd'), zstdCompressSync('{"type":"turn/start","seq":1}\n'))
    await expect(waitForSessionEvents(home, 'session-b', events => events.length === 1, 2000)).resolves.toEqual([{ type: 'turn/start', seq: 1 }])
    await expect(waitForSessionEvents(home, 'session-b', () => false, 0)).resolves.toEqual([])
    await expect(waitForSessionEvents(home, 'absent', () => true, 50)).resolves.toEqual([])
    // A predicate that stays false past the first poll returns the last
    // observation after the bounded wait.
    await expect(waitForSessionEvents(home, 'session-b', () => false, 400)).resolves.toEqual([{ type: 'turn/start', seq: 1 }])
  })
})
