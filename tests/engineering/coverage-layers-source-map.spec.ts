import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  buildIstanbulEntry, consumePendingRange, flattenRanges, functionsFromOffsets, lineObjectsFromRanges,
  mappedStatement, resolveOriginalEndpoints,
} from '../../scripts/coverage/layers/ranges.mjs'
import type * as SourceMapModule from '../../scripts/coverage/layers/source-map.mjs'
import {
  computeLineStarts, createOffsetMapper, originalPositionFor, parseSourceMap, positionAtOffset,
  requireOriginalPosition, sourcePathFor, storeLineSegments, validateSegment,
} from '../../scripts/coverage/layers/source-map.mjs'

describe('source map segment helpers', () => {
  it('accepts a generated-only segment that carries no source index', () => {
    expect(() => validateSegment(
      { generatedColumn: 0, sourceIndex: undefined, originalLine: undefined, originalColumn: undefined, nameIndex: null },
      0, [], [],
    )).not.toThrow()
  })

  it('records a line only when it produced a segment', () => {
    const lines = new Map<number, unknown[]>()
    storeLineSegments(lines, 0, [])
    expect(lines.has(0)).toBe(false)
    storeLineSegments(lines, 1, [{ generatedColumn: 0 }])
    expect(lines.get(1)).toEqual([{ generatedColumn: 0 }])
  })
})

describe('script source map failure diagnostics', () => {
  it('keeps a non-Error inline map failure as its diagnostic text', async () => {
    const sourceMapModule = await vi.importActual<typeof SourceMapModule>('../../scripts/coverage/layers/source-map.mjs')
    vi.doMock('../../scripts/coverage/layers/source-map.mjs', () => ({
      ...sourceMapModule,
      parseSourceMap: () => {
        // oxlint-disable-next-line no-throw-literal
        throw 'inline map exploded'
      },
    }))
    vi.resetModules()
    try {
      // script-source is re-imported so its static source-map binding is the mock;
      // a static import cannot exercise the inline parse failure boundary.
      const { loadScriptSourceMap } = await import('../../scripts/coverage/layers/script-source.mjs')
      const result = loadScriptSourceMap({
        scriptPath: '/repo/a.mjs',
        source: '//# sourceMappingURL=data:application/json;base64,e30=',
      })
      expect(result).toEqual({ ok: false, code: 'source-map-invalid', detail: 'inline map exploded' })
    } finally {
      vi.doUnmock('../../scripts/coverage/layers/source-map.mjs')
      vi.resetModules()
    }
  })

  it('keeps a non-Error sibling map read failure as its diagnostic text', async () => {
    const root = mkdtempSync(join(tmpdir(), 'script-source-nonerror-'))
    const scriptPath = join(root, 'a.mjs')
    const mapPath = join(root, 'a.js.map')
    writeFileSync(mapPath, '{}')
    const real = await vi.importActual<typeof NodeFs>('node:fs')
    vi.doMock('node:fs', () => ({
      ...real,
      readFileSync: (path: unknown, ...rest: unknown[]) => {
        if (String(path) === mapPath) {
          // oxlint-disable-next-line no-throw-literal
          throw 'sibling map exploded'
        }
        return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
      },
    }))
    vi.resetModules()
    try {
      // script-source is re-imported so its static node:fs binding is the mock;
      // a static import cannot exercise the sibling read failure boundary.
      const { loadScriptSourceMap } = await import('../../scripts/coverage/layers/script-source.mjs')
      const result = loadScriptSourceMap({ scriptPath, source: '//# sourceMappingURL=a.js.map' })
      expect(result).toEqual({
        ok: false, code: 'source-map-invalid', detail: 'sibling map exploded', mapPath,
      })
    } finally {
      vi.doUnmock('node:fs')
      vi.resetModules()
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('source map document parsing', () => {
  it('refuses mapping segments that cannot describe a real source position', () => {
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'DAAA' })).toThrow(/negative generated column/)
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'ADAA' })).toThrow(/outside the declared sources/)
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAAA' })).toThrow(/outside the declared names/)
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], names: ['n'], mappings: 'AAAAD' })).toThrow(/outside the declared names/)
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA,' })).toThrow(/empty segment/)
  })

  it('validates the declared arrays instead of coercing them', () => {
    expect(() => parseSourceMap({ version: 3, sources: 'a.ts' })).toThrow(/sources must be an array/)
    expect(() => parseSourceMap({ version: 3, sources: [], names: 'n' })).toThrow(/names must be an array/)
    expect(() => parseSourceMap({ version: 3, sources: [], sourcesContent: 'x' })).toThrow(/sourcesContent must be an array/)
  })

  it('decodes one-field and named segments', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], names: ['local'], mappings: 'AAAAA' })
    expect(originalPositionFor(map, { line: 0, column: 0 })).toEqual({
      sourceIndex: 0, source: 'a.ts', line: 0, column: 0, name: 'local',
    })
    const positional = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'A,CAAA' })
    expect(originalPositionFor(positional, { line: 0, column: 0 })).toBeNull()
    expect(originalPositionFor(positional, { line: 0, column: 1 })).toMatchObject({ source: 'a.ts' })
    expect(positional.mappings.get(0)).toHaveLength(2)
  })

  it('stringifies a non-Error thrown by the JSON parser', () => {
    const parse = vi.spyOn(JSON, 'parse').mockImplementationOnce(() => {
      // oxlint-disable-next-line no-throw-literal
      throw 'broken json'
    })
    try {
      expect(() => parseSourceMap('{}')).toThrow(/broken json/)
    } finally {
      parse.mockRestore()
    }
  })
})

describe('source map position lookups', () => {
  it('refuses a missing or malformed generated position', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA' })
    expect(() => originalPositionFor(map, null as never)).toThrow(/generated position is required/)
    expect(() => originalPositionFor(map, 1 as never)).toThrow(/generated position is required/)
    expect(() => originalPositionFor(map, { line: -1, column: 0 })).toThrow(/non-negative integer/)
    expect(() => originalPositionFor(map, { line: 0.5, column: 0 })).toThrow(/non-negative integer/)
    expect(() => originalPositionFor(map, { line: 0, column: -1 })).toThrow(/non-negative integer/)
    expect(() => originalPositionFor(map, { line: 0, column: 'x' as never })).toThrow(/non-negative integer/)
  })

  it('answers an unmapped line, an early column and a source-less segment explicitly', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'CAAA' })
    expect(originalPositionFor(map, { line: 0, column: 0 })).toBeNull()
    expect(originalPositionFor(map, { line: 4, column: 0 })).toBeNull()
    const segmentOnly = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'A' })
    expect(originalPositionFor(segmentOnly, { line: 0, column: 0 })).toBeNull()
  })

  it('resolves a name that the map does not declare to null', () => {
    const map = {
      sources: ['a.ts'],
      names: [],
      mappings: new Map([[0, [{ generatedColumn: 0, sourceIndex: 0, originalLine: 0, originalColumn: 0, nameIndex: 4 }]]]),
    }
    expect(originalPositionFor(map as never, { line: 0, column: 0 })).toEqual({
      sourceIndex: 0, source: 'a.ts', line: 0, column: 0, name: null,
    })
  })

  it('requires a mappable position or throws with its own code', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA' })
    expect(requireOriginalPosition(map, { line: 0, column: 0 })).toMatchObject({ source: 'a.ts' })
    try {
      requireOriginalPosition(map, { line: 2, column: 0 })
      throw new Error('the unmappable position was accepted')
    } catch (error) {
      expect(error instanceof Error && 'code' in error ? error.code : null).toBe('unmappable-position')
    }
  })
})

describe('source path resolution', () => {
  it('joins the declared root and refuses an undeclared source', () => {
    const plain = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA' })
    expect(sourcePathFor(plain, 4)).toBeNull()
    expect(sourcePathFor(plain, 0)).toBe('a.ts')
    const rooted = parseSourceMap({ version: 3, sources: ['a.ts'], sourceRoot: '/root', mappings: 'AAAA' })
    expect(sourcePathFor(rooted, 0)).toBe('/root/a.ts')
    const trailing = parseSourceMap({ version: 3, sources: ['a.ts'], sourceRoot: '/root/', mappings: 'AAAA' })
    expect(sourcePathFor(trailing, 0)).toBe('/root/a.ts')
    const empty = parseSourceMap({ version: 3, sources: ['a.ts'], sourceRoot: '', mappings: 'AAAA' })
    expect(sourcePathFor(empty, 0)).toBe('a.ts')
  })

  it('delegates to a resolver and rejects every non-path answer', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA' })
    expect(sourcePathFor(map, 0, source => '/resolved/' + source)).toBe('/resolved/a.ts')
    expect(sourcePathFor(map, 0, () => '')).toBeNull()
    expect(sourcePathFor(map, 0, () => 42 as never)).toBeNull()
  })
})

describe('offset positions and range canonicalization edges', () => {
  it('searches later line starts and counts offsets outside every interval', () => {
    const source = 'a\nb\nc\nd\n'
    const lineStarts = computeLineStarts(source)
    expect(lineStarts).toEqual([0, 2, 4, 6, 8])
    expect(positionAtOffset(lineStarts, source.length, 4)).toEqual({ line: 2, column: 0 })
    const objects = lineObjectsFromRanges({
      source,
      intervals: [{ startOffset: 0, endOffset: 2, count: 3 }],
      functionRanges: [{ startOffset: 4, endOffset: source.length }],
    })
    expect(objects.map(object => object.start.line)).toEqual([3, 4])
    expect(objects.map(object => object.count)).toEqual([0, 0])
    const empty = lineObjectsFromRanges({
      source, intervals: [], functionRanges: [{ startOffset: 6, endOffset: 7 }],
    })
    expect(empty).toEqual([expect.objectContaining({ start: { line: 4, column: 0 }, count: 0 })])
  })

  it('orders equal starts by their longer range and keeps disjoint gaps at zero', () => {
    const sameStart = flattenRanges([{ startOffset: 0, endOffset: 4, count: 1 }, { startOffset: 0, endOffset: 10, count: 2 }])
    expect(sameStart.intervals).toEqual([
      { startOffset: 0, endOffset: 4, count: 1 },
      { startOffset: 4, endOffset: 10, count: 2 },
    ])
    const disjoint = flattenRanges([{ startOffset: 0, endOffset: 2, count: 1 }, { startOffset: 5, endOffset: 7, count: 2 }])
    expect(disjoint.intervals).toEqual([
      { startOffset: 0, endOffset: 2, count: 1 },
      { startOffset: 2, endOffset: 5, count: 0 },
      { startOffset: 5, endOffset: 7, count: 2 },
    ])
  })

  it('keeps the higher count for duplicate objects and orders equal starts by end', () => {
    const entry = buildIstanbulEntry({
      statements: [
        { start: { line: 1, column: 0 }, end: { line: 1, column: 9 }, count: 2 },
        { start: { line: 1, column: 0 }, end: { line: 1, column: 5 }, count: 5 },
        { start: { line: 1, column: 0 }, end: { line: 1, column: 5 }, count: 3 },
      ],
      functions: [
        { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 9 } }, count: 2 },
        { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, count: 5 },
        { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, count: 3 },
      ],
    })
    expect(Object.keys(entry.statementMap).map(key => entry.statementMap[key].end.column)).toEqual([5, 9])
    expect(Object.values(entry.s)).toEqual([5, 2])
    expect(Object.values(entry.f)).toEqual([5, 2])
  })

  it('normalizes a function count that is not a non-negative integer', () => {
    const mapper = createOffsetMapper('abcd')
    const functions = functionsFromOffsets([
      { functionName: 'negative', ranges: [{ startOffset: 0, endOffset: 4, count: -1 }] },
      { functionName: 'string', ranges: [{ startOffset: 0, endOffset: 4, count: '2' }] },
    ], mapper)
    expect(functions).toEqual([
      { name: 'negative', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 4 } }, count: 0 },
      { name: 'string', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 4 } }, count: 0 },
    ])
  })
})

describe('range boundary and endpoint helpers', () => {
  it('drops a pending range that begins before the current boundary', () => {
    const valid = [{ startOffset: 0, endOffset: 4, count: 1 }]
    const active: unknown[] = []
    const warnings: unknown[] = []
    expect(consumePendingRange(valid, 0, 2, active, warnings)).toBe(1)
    expect(active).toEqual([])
    expect(warnings).toEqual([])
    expect(consumePendingRange(valid, 0, 0, active, warnings)).toBe(1)
    expect(active).toEqual(valid)
  })

  it('records a non-laminar extension while consuming a pending range', () => {
    const active = [{ startOffset: 0, endOffset: 2, count: 1 }]
    const warnings: unknown[] = []
    expect(consumePendingRange([{ startOffset: 0, endOffset: 5, count: 2 }], 0, 0, active, warnings)).toBe(1)
    expect(warnings).toEqual([expect.objectContaining({ code: 'overlapping-ranges' })])
    expect(active).toHaveLength(2)
  })

  it('resolves both endpoints and names the endpoint that cannot map', () => {
    const unmapped = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: '' })
    expect(resolveOriginalEndpoints(unmapped, { line: 0, column: 0 }, { line: 0, column: 0 }))
      .toEqual({ ok: false, code: 'unmappable-range-start', detail: 'generated 0:0' })
    const mapped = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: ';;AAAA' })
    expect(resolveOriginalEndpoints(mapped, { line: 2, column: 0 }, { line: 2, column: 0 })).toMatchObject({ ok: true })
    expect(resolveOriginalEndpoints(mapped, { line: 2, column: 0 }, { line: 0, column: 0 }))
      .toEqual({ ok: false, code: 'unmappable-range-end', detail: 'generated 0:0' })
  })
})

describe('mapped statement fallbacks', () => {
  const resolve = (map: { sources: string[] }) => (index: number) => map.sources[index] ?? null

  it('falls back to the first mapping of the line when the column precedes it', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'CAAA' })
    const mapped = mappedStatement({
      map, offsetToPosition: createOffsetMapper('x'), startOffset: 0, endOffset: 1, count: 1, resolveSource: resolve(map),
    })
    expect(mapped).toMatchObject({ ok: true, file: 'a.ts', statement: { start: { line: 1, column: 0 } } })
  })

  it('falls back to the first source-bearing segment of the line', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'A,CAAA' })
    const mapped = mappedStatement({
      map, offsetToPosition: createOffsetMapper('xx'), startOffset: 0, endOffset: 2, count: 0, resolveSource: resolve(map),
    })
    expect(mapped).toMatchObject({ ok: true, file: 'a.ts' })
  })

  it('falls back to the last mapping of an earlier line', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'A,CAAA;' })
    const mapped = mappedStatement({
      map, offsetToPosition: createOffsetMapper('x\ny'), startOffset: 2, endOffset: 3, count: 1, resolveSource: resolve(map),
    })
    expect(mapped).toMatchObject({ ok: true, file: 'a.ts' })
  })

  it('refuses a line whose earlier mappings carry no source', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'A;' })
    const mapped = mappedStatement({
      map, offsetToPosition: createOffsetMapper('x\ny'), startOffset: 2, endOffset: 3, count: 1, resolveSource: resolve(map),
    })
    expect(mapped).toMatchObject({ ok: false, code: 'unmappable-range-start' })
    const empty = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: '' })
    expect(mappedStatement({
      map: empty, offsetToPosition: createOffsetMapper('x'), startOffset: 0, endOffset: 1, count: 1, resolveSource: resolve(empty),
    })).toMatchObject({ ok: false, code: 'unmappable-range-start' })
  })

  it('normalizes an end position that maps before its start', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAEK,CAFL' })
    const mapped = mappedStatement({
      map, offsetToPosition: createOffsetMapper('xy'), startOffset: 0, endOffset: 2, count: 0, resolveSource: resolve(map),
    })
    expect(mapped).toEqual({
      ok: true,
      file: 'a.ts',
      statement: { start: { line: 3, column: 5 }, end: { line: 3, column: 5 }, count: 0 },
    })
  })

  it('refuses a range whose sources resolve to nothing', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], mappings: 'AAAA' })
    expect(mappedStatement({
      map, offsetToPosition: createOffsetMapper('x'), startOffset: 0, endOffset: 1, count: 0, resolveSource: () => null,
    })).toMatchObject({ ok: false, code: 'unresolved-source' })
  })
})
