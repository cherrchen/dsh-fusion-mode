import { describe, expect, it } from 'vitest'
import {
  buildIstanbulEntry, flattenRanges, functionsFromOffsets, lineObjectsFromRanges, mappedStatement, statementFromOffsets,
} from '../../scripts/coverage/layers/ranges.mjs'
import {
  computeLineStarts, createOffsetMapper, offsetToPosition, parseSourceMap, positionAtOffset,
} from '../../scripts/coverage/layers/source-map.mjs'

describe('source positions', () => {
  it('converts offsets to zero-based positions and refuses out-of-range offsets', () => {
    const source = 'ab\ncd\n'
    const starts = computeLineStarts(source)
    expect(starts).toEqual([0, 3, 6])
    expect(positionAtOffset(starts, source.length, 0)).toEqual({ line: 0, column: 0 })
    expect(positionAtOffset(starts, source.length, 4)).toEqual({ line: 1, column: 1 })
    expect(positionAtOffset(starts, source.length, 6)).toEqual({ line: 2, column: 0 })
    expect(() => positionAtOffset(starts, source.length, -1)).toThrow(/outside the source range/)
    expect(() => positionAtOffset(starts, source.length, 7)).toThrow(/outside the source range/)
    expect(offsetToPosition(source, 3)).toEqual({ line: 1, column: 0 })
    const mapper = createOffsetMapper(source)
    expect(mapper(5)).toEqual({ line: 1, column: 2 })
  })
})

describe('range canonicalization', () => {
  it('flattens nested ranges to disjoint intervals with the innermost count', () => {
    const { intervals, warnings } = flattenRanges([{ startOffset: 0, endOffset: 10, count: 1 }, { startOffset: 2, endOffset: 5, count: 0 }])
    expect(intervals).toEqual([
      { startOffset: 0, endOffset: 2, count: 1 },
      { startOffset: 2, endOffset: 5, count: 0 },
      { startOffset: 5, endOffset: 10, count: 1 },
    ])
    expect(warnings).toEqual([])
  })

  it('keeps identical adjacent counts as separate elementary intervals', () => {
    const { intervals } = flattenRanges([{ startOffset: 0, endOffset: 2, count: 1 }, { startOffset: 2, endOffset: 4, count: 1 }])
    expect(intervals).toHaveLength(2)
  })

  it('records invalid and non-laminar ranges instead of guessing', () => {
    const invalid = flattenRanges([null, {}, { startOffset: -1, endOffset: 2, count: 1 }, { startOffset: 3, endOffset: 3, count: 1 }, { startOffset: 0, endOffset: 2, count: -1 }, { startOffset: 0, endOffset: 2, count: 1.5 }])
    expect(invalid.intervals).toEqual([])
    expect(invalid.warnings).toHaveLength(5)
    expect(flattenRanges(null)).toEqual({ intervals: [], warnings: [] })
    expect(flattenRanges(undefined)).toEqual({ intervals: [], warnings: [] })
    const overlapping = flattenRanges([{ startOffset: 0, endOffset: 10, count: 1 }, { startOffset: 2, endOffset: 5, count: 0 }, { startOffset: 4, endOffset: 12, count: 1 }])
    expect(overlapping.warnings).toContainEqual(expect.objectContaining({ code: 'overlapping-ranges' }))
  })

  it('builds one object per non-blank line inside function ranges', () => {
    const source = 'const a = 1\n\nconst b = 2\r\nconst c = 3'
    const { intervals } = flattenRanges([{ startOffset: 0, endOffset: source.length, count: 2 }])
    const objects = lineObjectsFromRanges({ source, intervals, functionRanges: [{ startOffset: 0, endOffset: source.length }] })
    expect(objects.map(object => object.start.line)).toEqual([1, 3, 4])
    expect(objects[0]).toMatchObject({ count: 2, start: { line: 1, column: 0 }, end: { line: 1, column: 11 } })
    expect(objects[1]!.end.column).toBe(11)
    expect(objects[2]!.end.column).toBe(11)
    const partial = lineObjectsFromRanges({ source, intervals, functionRanges: [{ startOffset: 0, endOffset: 12 }, { startOffset: 'x', endOffset: 2 } as never] })
    expect(partial.map(object => object.start.line)).toEqual([1])
  })

  it('builds a deterministic Istanbul entry with deduplicated objects', () => {
    const entry = buildIstanbulEntry({
      statements: [
        { start: { line: 2, column: 0 }, end: { line: 2, column: 5 }, count: 1 },
        { start: { line: 1, column: 0 }, end: { line: 1, column: 5 }, count: 0 },
        { start: { line: 1, column: 0 }, end: { line: 1, column: 5 }, count: 3 },
        { start: { line: 0, column: 0 }, end: { line: 1, column: 1 }, count: 1 },
        null,
      ],
      functions: [
        { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, count: 1 },
        { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, count: 4 },
        { decl: { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } }, count: 0 },
        { name: 'bad', decl: { start: { line: 2, column: 5 }, end: { line: 2, column: 1 } }, count: 0 },
        null,
      ],
    })
    expect(entry.statementMap).toEqual({ 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, 1: { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } } })
    expect(entry.s).toEqual({ 0: 3, 1: 1 })
    expect(entry.fnMap).toEqual({
      0: { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, line: 1 },
      1: { name: '(anonymous_1)', decl: { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } }, loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } }, line: 2 },
    })
    expect(entry.f).toEqual({ 0: 4, 1: 0 })
    expect(entry.branchMap).toEqual({})
    expect(buildIstanbulEntry()).toMatchObject({ statementMap: {}, fnMap: {} })
  })

  it('builds statements and functions from generated offsets', () => {
    const source = 'abc\ndef\n'
    const mapper = createOffsetMapper(source)
    expect(statementFromOffsets(mapper, 0, 3, 2)).toEqual({
      start: { line: 1, column: 0 }, end: { line: 1, column: 3 }, count: 2,
    })
    const functions = functionsFromOffsets([
      { functionName: 'f', ranges: [{ startOffset: 0, endOffset: 4, count: 1 }] },
      { functionName: '', ranges: [{ startOffset: 4, endOffset: 8, count: 2 }] },
      { functionName: 'empty', ranges: [] },
      { functionName: 'inverted', ranges: [{ startOffset: 4, endOffset: 4, count: 1 }] },
      { functionName: 'bad', ranges: [{ startOffset: 'x', endOffset: 4, count: 1 }] },
      null,
    ], mapper)
    expect(functions).toEqual([
      { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 2, column: 0 } }, count: 1 },
      { name: null, decl: { start: { line: 2, column: 0 }, end: { line: 3, column: 0 } }, count: 2 },
    ])
    expect(functionsFromOffsets(undefined, mapper)).toEqual([])
  })

  it('maps generated ranges through a real source map and names every refusal', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts', 'b.ts'], names: [], mappings: 'AAAA,CAAC' })
    const generated = 'xy'
    const mapper = createOffsetMapper(generated)
    expect(mappedStatement({ map, offsetToPosition: mapper, startOffset: 0, endOffset: 1, count: 1, resolveSource: index => map.sources[index] ?? null }))
      .toEqual({ ok: true, file: 'a.ts', statement: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 }, count: 1 } })
    expect(mappedStatement({ map, offsetToPosition: mapper, startOffset: 0, endOffset: 1, count: 1, resolveSource: () => null }))
      .toMatchObject({ ok: false, code: 'unresolved-source' })
    const cross = parseSourceMap({ version: 3, sources: ['a.ts', 'b.ts'], names: [], mappings: 'AAAA,CCAA' })
    expect(mappedStatement({ map: cross, offsetToPosition: createOffsetMapper('xyz'), startOffset: 0, endOffset: 2, count: 0, resolveSource: index => cross.sources[index] ?? null }))
      .toMatchObject({ ok: false, code: 'range-spans-sources' })
    const late = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA;AACA' })
    expect(mappedStatement({ map: late, offsetToPosition: createOffsetMapper('x'), startOffset: 0, endOffset: 1, count: 0, resolveSource: () => 'a.ts' }))
      .toMatchObject({ ok: true })
  })
})
