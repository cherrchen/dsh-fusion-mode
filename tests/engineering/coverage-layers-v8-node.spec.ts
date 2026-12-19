import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildNodeV8Identity, convertNodeV8Coverage, convertNodeV8Directory, mapPathForMapping, readNodeV8CoverageDirectory,
} from '../../scripts/coverage/layers/v8-node.mjs'

const temporary: string[] = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

function write(root: string, name: string, content: string): string {
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return path
}

afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function rawDocument(scripts: unknown[]): { result: unknown[] } {
  return { result: scripts }
}

function scriptEntry(url: unknown, functions: unknown = []): { scriptId: string; url: unknown; functions: unknown } {
  return { scriptId: '1', url, functions }
}

function functionRange(startOffset: number, endOffset: number, count: number, functionName = ''): unknown {
  return { functionName, isBlockCoverage: true, ranges: [{ startOffset, endOffset, count }] }
}

const PLAIN = 'const a = 1\nconst b = 2\n'

describe('node v8 map location helper', () => {
  it('falls back to the script path only when the map declares no location', () => {
    expect(mapPathForMapping({ mapPath: '/tmp/a.js.map' }, '/tmp/a.js')).toBe('/tmp/a.js.map')
    expect(mapPathForMapping({}, '/tmp/a.js')).toBe('/tmp/a.js')
  })
})

describe('node v8 raw coverage directory reading', () => {
  it('refuses a missing directory and a path that is not a directory', () => {
    const root = scratch('v8-read-guard-')
    expect(() => readNodeV8CoverageDirectory(join(root, 'absent'))).toThrow(/does not exist/)
    const file = write(root, 'file.txt', 'not a directory\n')
    expect(() => readNodeV8CoverageDirectory(file)).toThrow(/does not exist/)
  })

  it('reads every JSON document in sorted order and records malformed entries', () => {
    const root = scratch('v8-read-')
    write(root, 'b.json', JSON.stringify({ result: [] }))
    write(root, 'a.json', JSON.stringify({ result: [{ scriptId: '1', url: 'node:internal' }] }))
    write(root, 'c.json', '{')
    write(root, 'd.json', JSON.stringify({ result: 'not-an-array' }))
    write(root, 'ignored.txt', '{}')
    const read = readNodeV8CoverageDirectory(root)
    expect(read.documents.map(entry => entry.file.split(/[\\/]/).pop())).toEqual(['a.json', 'b.json'])
    expect(read.problems).toHaveLength(2)
    expect(read.problems.map(problem => problem.code)).toEqual(['invalid-coverage-document', 'invalid-coverage-document'])
    expect(read.problems.every(problem => problem.file.endsWith('.json'))).toBe(true)
  })

  it('keeps a non-Error parser failure as its own detail', () => {
    const root = scratch('v8-read-nonerror-')
    write(root, 'x.json', '{}')
    const parse = vi.spyOn(JSON, 'parse').mockImplementationOnce(() => {
      // oxlint-disable-next-line no-throw-literal
      throw 'invalid document'
    })
    try {
      const read = readNodeV8CoverageDirectory(root)
      expect(read.documents).toEqual([])
      expect(read.problems).toEqual([{ code: 'invalid-coverage-document', file: join(root, 'x.json'), detail: 'invalid document' }])
    } finally {
      parse.mockRestore()
    }
  })
})

describe('node v8 script selection and conversion', () => {
  it('requires an explicit document array', () => {
    const root = scratch('v8-documents-')
    expect(() => convertNodeV8Coverage({ documents: undefined as never, repoRoot: root })).toThrow(/documents must be an array/)
  })

  it('records every non-file, unparseable and out-of-root script as skipped', () => {
    const root = scratch('v8-skip-')
    write(root, 'inside.js', PLAIN)
    const document = rawDocument([
      null,
      { scriptId: 'missing-url', functions: [] },
      { scriptId: 'non-array-functions', url: pathToFileURL(join(root, 'inside.js')).href, functions: 'not-an-array' },
      scriptEntry(42),
      scriptEntry('file://%'),
      scriptEntry('node:internal/bootstrap'),
      scriptEntry(pathToFileURL(root).href),
      scriptEntry(pathToFileURL(join(root, '..', 'outside.js')).href),
      scriptEntry('/absolute/outside.js'),
      scriptEntry(pathToFileURL(join(root, 'inside.js')).href, [functionRange(0, PLAIN.length, 1)]),
    ])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.skipped.map(entry => entry.reason)).toEqual([
      'non-file-script', 'non-file-script', 'non-file-script', 'non-file-script', 'outside-source-root', 'outside-source-root', 'outside-source-root',
    ])
    expect(result.skipped[0]).toMatchObject({ url: null })
    expect(Object.keys(result.coverage)).toEqual(['inside.js'])
  })

  it('honours the include list and sorts multiple converted files', () => {
    const root = scratch('v8-include-')
    write(root, 'a.js', 'const a = 1\n')
    write(root, 'b.js', 'const b = 2\n')
    const document = rawDocument([
      scriptEntry(pathToFileURL(join(root, 'b.js')).href, [functionRange(0, 12, 1)]),
      scriptEntry(pathToFileURL(join(root, 'a.js')).href, [functionRange(0, 12, 2)]),
      scriptEntry(pathToFileURL(join(root, 'excluded.js')).href, [functionRange(0, 4, 1)]),
    ])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root, include: ['a.js', 'b.js'] })
    expect(Object.keys(result.coverage)).toEqual(['a.js', 'b.js'])
    expect(result.skipped).toEqual([{ url: pathToFileURL(join(root, 'excluded.js')).href, file: 'excluded.js', reason: 'not-in-include-list' }])
    expect(result.files.map(file => file.executed)).toEqual([1, 1])
  })

  it('refuses a source whose bytes do not match the declared hash', () => {
    const root = scratch('v8-hash-')
    write(root, 'a.js', 'const a = 1\n')
    write(root, 'b.js', 'const b = 2\n')
    const document = rawDocument([
      scriptEntry(pathToFileURL(join(root, 'a.js')).href, [functionRange(0, 12, 1)]),
      scriptEntry(pathToFileURL(join(root, 'b.js')).href, [functionRange(0, 12, 1)]),
    ])
    const result = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document }],
      repoRoot: root,
      expectedSourceHashes: { 'a.js': '0'.repeat(64) },
    })
    expect(result.ok).toBe(false)
    expect(result.errors).toEqual([expect.objectContaining({ code: 'source-content-mismatch', file: 'a.js', expected: '0'.repeat(64) })])
    expect(Object.keys(result.coverage)).toEqual(['b.js'])
  })

  it('sums nested ranges and records invalid ranges without dropping valid objects', () => {
    const root = scratch('v8-duplicates-')
    write(root, 'dup.js', PLAIN)
    const ranges = [functionRange(0, PLAIN.length, 1), functionRange(0, PLAIN.length, 2, 'dup')]
    const noisy = [
      null,
      { functionName: 'bad', ranges: 'not-an-array' },
      { functionName: 'invalid', ranges: [{ startOffset: 'x', endOffset: 2, count: 1 }] },
      { functionName: 'dup', ranges: [{ startOffset: 0, endOffset: PLAIN.length, count: 4 }] },
      { functionName: 42, ranges: [{ startOffset: 0, endOffset: PLAIN.length, count: -1 }] },
      { functionName: 'inner', ranges: [{ startOffset: 0, endOffset: 12, count: 0 }] },
    ]
    const document = rawDocument([
      scriptEntry(pathToFileURL(join(root, 'dup.js')).href, [...ranges, ...noisy]),
      scriptEntry(pathToFileURL(join(root, 'dup.js')).href, ranges),
      scriptEntry(pathToFileURL(join(root, 'dup.js')).href, [functionRange(0, PLAIN.length, 5)]),
    ])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.errors).toEqual([])
    const entry = result.coverage['dup.js']
    expect(Object.keys(entry.statementMap)).toHaveLength(2)
    expect(Object.values(entry.s).every(count => count > 0)).toBe(true)
    expect(Object.keys(entry.f)).toHaveLength(2)
    expect(result.warnings.map(warning => warning.code)).toEqual(['invalid-range', 'invalid-range'])
    expect(result.files[0]).toMatchObject({ statements: 2, executed: 2, unexecuted: 0 })
  })

  it('sums the same position span produced by two generated scripts', () => {
    const root = scratch('v8-shared-source-')
    write(root, 'src/shared.ts', PLAIN)
    const create = (name: string, count: number) => {
      const map = Buffer.from(JSON.stringify({ version: 3, sources: ['src/shared.ts'], names: [], mappings: 'AAAA;AACA' })).toString('base64')
      write(root, name, PLAIN + '\n//# sourceMappingURL=data:application/json;base64,' + map)
      return scriptEntry(pathToFileURL(join(root, name)).href, [functionRange(0, PLAIN.length, count)])
    }
    const document = rawDocument([create('one.js', 1), create('two.js', 3)])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.errors).toEqual([])
    const entry = result.coverage['src/shared.ts']
    expect(Object.keys(entry.statementMap)).toHaveLength(2)
    expect(Object.values(entry.s)).toEqual([4, 4])
    expect(entry.f['0']).toBe(4)
  })

  it('keeps a mapped source line that carries no function declaration', () => {
    const root = scratch('v8-mapped-mixed-')
    write(root, 'a.ts', PLAIN)
    write(root, 'b.ts', PLAIN)
    const map = Buffer.from(JSON.stringify({ version: 3, sources: ['a.ts', 'b.ts'], names: [], mappings: 'AAAA;ACAA' })).toString('base64')
    write(root, 'mixed.js', PLAIN + '\n//# sourceMappingURL=data:application/json;base64,' + map)
    const result = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'mixed.js')).href, [functionRange(0, PLAIN.length, 1)])]) }],
      repoRoot: root,
    })
    expect(result.errors).toEqual([])
    expect(Object.keys(result.coverage).sort()).toEqual(['a.ts', 'b.ts'])
    expect(result.files.find(file => file.file === 'b.ts')).toMatchObject({ statements: 1, functions: 0 })
  })

  it('reports unreadable sources and unreadable mapped files at the fs boundary', async () => {
    const root = scratch('v8-unreadable-')
    const stringFailure = write(root, 'unreadable.js', 'const a = 1\n')
    const errorFailure = write(root, 'unreadable-error.js', 'const b = 2\n')
    const real = await vi.importActual<typeof NodeFs>('node:fs')
    const reads = new Map<string, number>()
    vi.doMock('node:fs', () => ({
      ...real,
      readFileSync: (path: unknown, ...rest: unknown[]) => {
        const name = String(path)
        if (name === stringFailure) {
          const count = (reads.get(name) ?? 0) + 1
          reads.set(name, count)
          // oxlint-disable-next-line no-throw-literal
          if (count > 1) throw 'permission denied'
        }
        if (name === errorFailure) {
          const count = (reads.get(name) ?? 0) + 1
          reads.set(name, count)
          if (count > 1) throw new Error('EACCES: permission denied')
        }
        // oxlint-disable-next-line no-throw-literal
        if (name === join(root, 'missing.ts')) throw 'missing mapped source'
        return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
      },
    }))
    vi.resetModules()
    try {
      // The layer is re-imported so its static node:fs binding is the mocked one;
      // a static import cannot exercise the readFileSync failure boundary.
      const layer = await import('../../scripts/coverage/layers/v8-node.mjs')
      const document = rawDocument([
        scriptEntry(pathToFileURL(stringFailure).href, [functionRange(0, 12, 1)]),
        scriptEntry(pathToFileURL(errorFailure).href, [functionRange(0, 12, 1)]),
      ])
      const result = layer.convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
      expect(result.errors).toEqual([
        expect.objectContaining({ code: 'script-source-unreadable', file: 'unreadable-error.js', detail: 'EACCES: permission denied' }),
        expect.objectContaining({ code: 'script-source-unreadable', file: 'unreadable.js', detail: 'permission denied' }),
      ])
      expect(result.coverage).toEqual({})

      const map = Buffer.from(JSON.stringify({ version: 3, sources: ['missing.ts'], names: [], mappings: 'AAAA' })).toString('base64')
      write(root, 'mapped.js', 'const c = 1\n//# sourceMappingURL=data:application/json;base64,' + map)
      const mapped = layer.convertNodeV8Coverage({
        documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'mapped.js')).href, [functionRange(0, 12, 1)])]) }],
        repoRoot: root,
      })
      expect(mapped.errors).toEqual([expect.objectContaining({ code: 'mapped-source-missing', file: 'missing.ts', detail: 'missing mapped source' })])
    } finally {
      vi.doUnmock('node:fs')
      vi.resetModules()
    }
  })
})

describe('node v8 source map conversion', () => {
  const GENERATED = 'const a = 1\nconst b = 2\n'

  function mappedDocument(root: string, map: Record<string, unknown>, generated = GENERATED): { result: unknown[] } {
    const inline = Buffer.from(JSON.stringify(map)).toString('base64')
    write(root, 'gen.js', generated + '\n//# sourceMappingURL=data:application/json;base64,' + inline)
    return rawDocument([scriptEntry(pathToFileURL(join(root, 'gen.js')).href, [functionRange(0, generated.length, 1)])])
  }

  it('maps a plain script through its discovered inline source map', () => {
    const root = scratch('v8-inline-map-')
    write(root, 'src/original.ts', GENERATED)
    const document = mappedDocument(root, {
      version: 3, sources: ['src/original.ts'], names: [], mappings: 'AAAA;AACA',
    })
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.errors).toEqual([])
    expect(Object.keys(result.coverage)).toEqual(['src/original.ts'])
    expect(result.scripts).toEqual([
      expect.objectContaining({ file: 'gen.js', mapped: true, generatedFile: 'gen.js' }),
    ])
    expect(result.scripts[0].mapPath).toBe(join(root, 'gen.js'))
    expect(result.sourceMaps).toBe(true)
    expect(result.files[0]).toMatchObject({ file: 'src/original.ts', mapped: true, statements: 2, executed: 2 })
  })

  it('maps a compiled script only through its declared source map', () => {
    const root = scratch('v8-compiled-')
    write(root, 'src/original.ts', GENERATED)
    const mapped = Buffer.from(JSON.stringify({ version: 3, sources: ['src/original.ts'], names: [], mappings: 'AAAA;AACA' })).toString('base64')
    write(root, 'compiled.ts', GENERATED + '\n//# sourceMappingURL=data:application/json;base64,' + mapped)
    const success = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'compiled.ts')).href, [functionRange(0, GENERATED.length, 1)])]) }],
      repoRoot: root,
    })
    expect(success.errors).toEqual([])
    expect(Object.keys(success.coverage)).toEqual(['src/original.ts'])

    write(root, 'missing-map.ts', GENERATED)
    const missing = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'missing-map.ts')).href, [functionRange(0, GENERATED.length, 1)])]) }],
      repoRoot: root,
    })
    expect(missing.errors).toEqual([expect.objectContaining({ code: 'ts-source-without-map', file: 'missing-map.ts' })])

    write(root, 'invalid-map.ts', GENERATED + '\n//# sourceMappingURL=data:application/json;base64,%%%\n')
    const invalid = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'invalid-map.ts')).href, [functionRange(0, GENERATED.length, 1)])]) }],
      repoRoot: root,
    })
    expect(invalid.errors).toEqual([expect.objectContaining({ code: 'source-map-invalid', file: 'invalid-map.ts' })])
  })

  it('refuses a plain script whose declared map is missing or invalid', () => {
    const root = scratch('v8-declared-map-')
    write(root, 'missing.js', GENERATED + '\n//# sourceMappingURL=missing.js.map\n')
    const missing = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'missing.js')).href, [functionRange(0, GENERATED.length, 1)])]) }],
      repoRoot: root,
    })
    expect(missing.errors).toEqual([expect.objectContaining({ code: 'source-map-missing', file: 'missing.js' })])
    write(root, 'broken.js.map', '{')
    write(root, 'broken.js', GENERATED + '\n//# sourceMappingURL=broken.js.map\n')
    const broken = convertNodeV8Coverage({
      documents: [{ file: 'raw.json', document: rawDocument([scriptEntry(pathToFileURL(join(root, 'broken.js')).href, [functionRange(0, GENERATED.length, 1)])]) }],
      repoRoot: root,
    })
    expect(broken.errors).toEqual([expect.objectContaining({ code: 'source-map-invalid', file: 'broken.js' })])
  })

  it('warns when embedded sourcesContent differs from the file on disk', () => {
    const root = scratch('v8-sources-content-')
    write(root, 'src/original.ts', GENERATED)
    const document = mappedDocument(root, {
      version: 3, sources: ['src/original.ts'], sourcesContent: ['different\n'], names: [], mappings: 'AAAA;AACA',
    })
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.ok).toBe(true)
    expect(result.warnings).toHaveLength(3)
    expect(result.warnings).toEqual(Array.from({ length: 3 }, () => expect.objectContaining({ code: 'sources-content-mismatch', file: 'src/original.ts' })))
    expect(Object.keys(result.coverage)).toEqual(['src/original.ts'])
  })

  it('refuses ranges whose source cannot be resolved to a repository file', () => {
    const root = scratch('v8-scheme-')
    const scheme = mappedDocument(root, { version: 3, sources: ['webpack://x.ts'], names: [], mappings: 'AAAA;AACA' })
    const schemeResult = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document: scheme }], repoRoot: root })
    expect(schemeResult.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range', file: 'gen.js' })])
    expect(schemeResult.unmappable).toHaveLength(2)
    expect(schemeResult.unmappable).toEqual([
      expect.objectContaining({ code: 'unresolved-source', file: 'gen.js', detail: 'webpack://x.ts' }),
      expect.objectContaining({ code: 'unresolved-source', file: 'gen.js', detail: 'webpack://x.ts' }),
    ])

    const outside = scratch('v8-outside-map-')
    const outsideDocument = mappedDocument(outside, { version: 3, sources: ['../outside.ts'], names: [], mappings: 'AAAA;AACA' })
    const outsideResult = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document: outsideDocument }], repoRoot: outside })
    expect(outsideResult.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range', file: 'gen.js' })])
    expect(outsideResult.unmappable).toHaveLength(2)
    expect(outsideResult.unmappable[0]).toMatchObject({ code: 'unresolved-source', detail: '../outside.ts' })
  })

  it('refuses a range whose generated start has no mapping at all', () => {
    const root = scratch('v8-unmappable-')
    write(root, 'src/original.ts', GENERATED)
    const document = mappedDocument(root, { version: 3, sources: ['src/original.ts'], names: [], mappings: '' })
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range', file: 'gen.js' })])
    expect(result.unmappable).toEqual([
      expect.objectContaining({ code: 'unmappable-range-start' }),
      expect.objectContaining({ code: 'unmappable-range-start' }),
    ])
  })

  it('records a missing mapped source and keeps its statements with an unknown identity', () => {
    const root = scratch('v8-mapped-missing-')
    const document = mappedDocument(root, { version: 3, sources: ['missing.ts'], names: [], mappings: 'AAAA;AACA' })
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.ok).toBe(false)
    expect(result.errors).toEqual([expect.objectContaining({ code: 'mapped-source-missing', file: 'missing.ts' })])
    expect(result.coverage['missing.ts']).toBeDefined()
    expect(result.files).toEqual([expect.objectContaining({ file: 'missing.ts', sha256: null, bytes: null, mapped: false })])
  })

  it('refuses an embedded source that cannot be read for comparison', () => {
    const root = scratch('v8-content-read-')
    const document = mappedDocument(root, {
      version: 3, sources: ['absent.ts'], sourcesContent: ['const absent = 1\n'], names: [], mappings: 'AAAA;AACA',
    })
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    expect(result.unmappable[0]).toMatchObject({ code: 'unresolved-source', detail: 'absent.ts' })
    expect(result.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range', file: 'gen.js' })])
  })
})

describe('node v8 directory conversion and identity', () => {
  it('converts one directory and reports unreadable documents beside it', () => {
    const root = scratch('v8-directory-')
    write(root, 'inside.js', 'const a = 1\n')
    const raw = join(root, 'raw')
    mkdirSync(raw)
    writeFileSync(join(raw, 'a.json'), JSON.stringify(rawDocument([
      scriptEntry(pathToFileURL(join(root, 'inside.js')).href, [functionRange(0, 12, 3)]),
    ])))
    writeFileSync(join(raw, 'b.json'), '{')
    writeFileSync(join(raw, 'ignored.log'), '')
    const result = convertNodeV8Directory({ directory: raw, repoRoot: root })
    expect(Object.keys(result.coverage)).toEqual(['inside.js'])
    expect(result.problems).toEqual([expect.objectContaining({ code: 'invalid-coverage-document', file: join(raw, 'b.json') })])
    expect(result.documents).toEqual([join(raw, 'a.json')])
  })

  it('builds the layer identity with default and explicit scope', () => {
    const root = scratch('v8-identity-')
    write(root, 'inside.js', 'const a = 1\n')
    const document = rawDocument([scriptEntry(pathToFileURL(join(root, 'inside.js')).href, [functionRange(0, 12, 1)])])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: root })
    const identity = buildNodeV8Identity({ result, repoRoot: root })
    expect(identity).toMatchObject({
      identityVersion: 1,
      layer: 'node-v8',
      provider: 'node-v8',
      providerVersion: process.versions.v8,
      transformation: 'node-v8-raw-block-ranges',
      mappingContract: 'canonical-source-position/v1',
      sourceMaps: false,
      includeUnloadedFiles: false,
      scopeManifestFingerprint: null,
      metadata: {},
      producedBy: 'scripts/coverage/layers/v8-node.mjs',
    })
    expect(identity.sourceFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(identity.transformationContract).toEqual({
      provider: 'node-v8',
      providerVersion: process.versions.v8,
      transformation: 'node-v8-raw-block-ranges',
      sourceMaps: false,
      includeUnloadedFiles: false,
      mappingContract: 'canonical-source-position/v1',
    })
    const explicit = buildNodeV8Identity({
      result, repoRoot: root, files: ['inside.js'], scopeManifestFingerprint: 'f'.repeat(64), metadata: { lane: 'node-v8' },
    })
    expect(explicit).toMatchObject({ scopeManifestFingerprint: 'f'.repeat(64), metadata: { lane: 'node-v8' } })
    expect(explicit.sourceFingerprint).toBe(identity.sourceFingerprint)
  })
})
