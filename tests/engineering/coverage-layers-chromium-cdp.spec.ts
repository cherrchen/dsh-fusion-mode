import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildChromiumIdentity, convertChromiumPreciseCoverage, entryCounts, scriptRanges,
} from '../../scripts/coverage/layers/chromium-cdp.mjs'
import { parseSourceMap } from '../../scripts/coverage/layers/source-map.mjs'

const temporary: string[] = []
const PLAIN = 'const a = 1\nconst b = 2\n'

describe('chromium range and count helpers', () => {
  it('builds empty script ranges when the script reports no functions', () => {
    expect(scriptRanges(undefined)).toEqual({ ranges: [], outerRanges: [] })
  })

  it('counts an entry that carries no statement map', () => {
    expect(entryCounts({})).toEqual({ statements: 0, executed: 0, unexecuted: 0 })
  })
})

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

function functionsFor(startOffset: number, endOffset: number, count: number, functionName = ''): unknown[] {
  return [{ functionName, ranges: [{ startOffset, endOffset, count }] }]
}

function plainScript(url = 'http://x/page.js', scriptId: string | undefined = '7'): Record<string, unknown> {
  return { scriptId, url, functions: functionsFor(0, PLAIN.length, 1) }
}

function convert(root: string, options: Record<string, unknown> = {}) {
  return convertChromiumPreciseCoverage({
    coverage: { result: [plainScript()] },
    scriptSources: new Map([['7', PLAIN]]),
    resolveScriptPath: () => ({ file: 'page.js', absolutePath: join(root, 'page.js') }),
    repoRoot: root,
    ...options,
  } as never)
}

describe('chromium precise coverage validation', () => {
  it('requires a result array and a script path resolver', () => {
    expect(() => convertChromiumPreciseCoverage({ coverage: null as never, resolveScriptPath: () => null })).toThrow(/result array/)
    expect(() => convertChromiumPreciseCoverage({ coverage: { result: 'x' } as never, resolveScriptPath: () => null })).toThrow(/result array/)
    expect(() => convertChromiumPreciseCoverage({ coverage: { result: [] } } as never)).toThrow(/resolveScriptPath is required/)
  })

  it('records skips and refusals instead of inventing coverage', () => {
    const root = scratch('chromium-select-')
    write(root, 'numeric-url.js', PLAIN)
    const result = convertChromiumPreciseCoverage({
      coverage: {
        result: [
          null,
          'not-a-script',
          { url: 'http://x/unresolved.js', functions: [] },
          { scriptId: '2', url: 'http://x/empty.js', functions: [] },
          { scriptId: '3', url: 'http://x/excluded.js', functions: [] },
          { scriptId: '4', url: 'http://x/page.js', functions: [] },
          { scriptId: '5', url: 'http://x/badfunc.js', functions: 'not-an-array' },
          { scriptId: '6', url: 42, functions: functionsFor(0, PLAIN.length, 1) },
        ],
      } as never,
      scriptSources: new Map([['6', PLAIN], ['http://x/badfunc.js', PLAIN]]),
      resolveScriptPath: (url: string, scriptId: string) => {
        if (url.endsWith('unresolved.js')) return null
        if (url.endsWith('empty.js')) return {}
        if (scriptId === '6') return { file: 'numeric-url.js' }
        return { file: url.split('/').pop() as string, absolutePath: join(root, url.split('/').pop() as string) }
      },
      include: ['page.js', 'badfunc.js', 'numeric-url.js'],
      repoRoot: root,
    })
    expect(result.skipped).toEqual([
      { scriptId: '', url: 'http://x/unresolved.js', reason: 'not-a-repository-script' },
      { scriptId: '3', url: 'http://x/excluded.js', file: 'excluded.js', reason: 'not-in-include-list' },
    ])
    expect(result.errors).toEqual([
      { code: 'script-path-unresolved', scriptId: '2', url: 'http://x/empty.js' },
      { code: 'script-source-unavailable', scriptId: '4', url: 'http://x/page.js', file: 'page.js', detail: 'the CDP script source was not supplied' },
      { code: 'invalid-script-functions', scriptId: '5', url: 'http://x/badfunc.js', file: 'badfunc.js' },
    ])
    expect(result.coverage['numeric-url.js']).toBeDefined()
  })
})

describe('chromium script source and map lookup', () => {
  it('accepts both Map and object script source registries', () => {
    const root = scratch('chromium-sources-')
    write(root, 'page.js', PLAIN)
    const url = 'http://x/page.js'
    const cases: Array<Record<string, unknown>> = [
      new Map([['7', PLAIN]]),
      new Map([['7', { source: PLAIN }]]),
      new Map([[url, PLAIN]]),
      new Map([[url, { source: PLAIN }]]),
      { '7': PLAIN },
      { '7': { source: PLAIN } },
      { [url]: PLAIN },
      { [url]: { source: PLAIN } },
    ]
    for (const scriptSources of cases) {
      const result = convert(root, { scriptSources })
      expect(result.errors).toEqual([])
      expect(result.coverage['page.js']).toBeDefined()
      expect(result.scripts[0]).toMatchObject({ scriptId: '7', file: 'page.js', mapped: false })
    }
    expect(convert(root, { scriptSources: null }).errors).toEqual([
      expect.objectContaining({ code: 'script-source-unavailable', scriptId: '7', file: 'page.js' }),
    ])
    expect(convert(root, { scriptSources: new Map() }).errors[0].code).toBe('script-source-unavailable')
    expect(convert(root, { resolveScriptPath: () => 'page.js' }).coverage['page.js']).toBeDefined()
  })

  it('recognizes generated scripts from a Set or an array by id or url', () => {
    const root = scratch('chromium-generated-')
    write(root, 'bundle.js', PLAIN)
    const url = 'http://x/bundle.js'
    const generated = (scripts: unknown) => convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '9', url, functions: functionsFor(0, PLAIN.length, 1) }] },
      scriptSources: new Map([['9', PLAIN]]),
      resolveScriptPath: () => ({ file: 'bundle.js', absolutePath: join(root, 'bundle.js') }),
      generatedScripts: scripts as never,
      repoRoot: root,
    })
    for (const scripts of [new Set(['9']), new Set([url]), ['9'], [url]]) {
      const result = generated(scripts)
      expect(result.generated).toEqual([expect.objectContaining({ scriptId: '9', file: 'bundle.js', contract: 'generated-bundle/v1' })])
      expect(result.generatedCoverage['bundle.js']).toBeDefined()
      expect(result.coverage).toEqual({})
    }
    for (const scripts of [[], null]) {
      const result = generated(scripts)
      expect(result.generated).toEqual([])
      expect(result.coverage['bundle.js']).toBeDefined()
    }
  })

  it('accepts object and Map source map registries', () => {
    const root = scratch('chromium-map-lookup-')
    write(root, 'page.js', PLAIN)
    write(root, 'src/original.ts', PLAIN)
    const map = parseSourceMap({ version: 3, sources: ['src/original.ts'], names: [], mappings: 'AAAA;AACA' })
    const url = 'http://x/page.js'
    const supplied = { map, mapPath: join(root, 'page.js.map'), resolveSource: (index: number) => map.sources[index] }
    for (const sourceMaps of [new Map([['7', supplied]]), new Map([[url, supplied]]), { '7': supplied }, { [url]: supplied }]) {
      const result = convert(root, { sourceMaps })
      expect(result.errors).toEqual([])
      expect(result.coverage['src/original.ts']).toBeDefined()
    }
    expect(convert(root, { sourceMaps: null }).coverage['page.js']).toBeDefined()
    expect(convert(root, { sourceMaps: new Map() }).coverage['page.js']).toBeDefined()
    expect(convert(root, { sourceMaps: {} }).coverage['page.js']).toBeDefined()
    expect(convert(root, { scriptSources: {} }).errors[0].code).toBe('script-source-unavailable')
  })
})

describe('chromium function metadata and accumulation', () => {
  it('skips invalid function entries and records invalid ranges as warnings', () => {
    const root = scratch('chromium-functions-')
    write(root, 'page.js', PLAIN)
    const result = convert(root, {
      coverage: {
        result: [{
          scriptId: '7',
          url: 'http://x/page.js',
          functions: [
            null,
            { ranges: 'not-an-array' },
            { functionName: 'negative', ranges: [{ startOffset: 0, endOffset: PLAIN.length, count: -1 }] },
            { functionName: 'invalid', ranges: [{ startOffset: 0, endOffset: PLAIN.length, count: 1 }, { startOffset: -1, endOffset: 2, count: 1 }] },
            { functionName: 42, ranges: [{ startOffset: 0, endOffset: 0, count: 1 }] },
            { functionName: 'ok', ranges: [{ startOffset: 0, endOffset: PLAIN.length, count: 2 }] },
          ],
        }],
      } as never,
    })
    expect(result.errors).toEqual([])
    expect(result.warnings.map(warning => warning.code)).toEqual(['invalid-range', 'invalid-range', 'invalid-range'])
    expect(result.warnings.every(warning => warning.scriptId === '7')).toBe(true)
    expect(Object.keys(result.coverage['page.js'].statementMap)).toHaveLength(2)
    expect(result.files[0]).toMatchObject({ file: 'page.js', statements: 2, functions: 1, executed: 2 })
  })

  it('sums identical spans and declarations from two scripts of one file', () => {
    const root = scratch('chromium-duplicates-')
    write(root, 'page.js', PLAIN)
    const result = convert(root, {
      coverage: { result: [plainScript(), plainScript()] } as never,
    })
    expect(result.errors).toEqual([])
    expect(Object.values(result.coverage['page.js'].s)).toEqual([2, 2])
    expect(Object.values(result.coverage['page.js'].f)).toEqual([2])
    expect(result.files[0]).toMatchObject({ statements: 2, functions: 1 })
  })
})

describe('chromium mapped coverage', () => {
  it('maps through a supplied map with declared, fallback and custom map locations', () => {
    const root = scratch('chromium-mapped-')
    write(root, 'page.js', PLAIN)
    write(root, 'src/original.ts', PLAIN)
    const map = parseSourceMap({ version: 3, sources: ['src/original.ts'], names: [], mappings: 'AAAA;AACA' })
    const supplied = convert(root, {
      sourceMaps: new Map([['7', { map, mapPath: join(root, 'page.js.map'), resolveSource: (index: number) => map.sources[index] }]]),
    })
    expect(supplied.errors).toEqual([])
    expect(supplied.coverage['src/original.ts']).toBeDefined()
    expect(supplied.files[0]).toMatchObject({ file: 'src/original.ts', mapped: true })

    const absolute = convert(root, { sourceMaps: new Map([['7', { map, resolveSource: (index: number) => map.sources[index] }]]) })
    expect(absolute.errors).toEqual([])
    expect(absolute.coverage['src/original.ts']).toBeDefined()

    const custom = convert(root, {
      sourceMaps: new Map([['7', { map, mapPath: '/unused/page.js.map', resolveSource: () => 'src/original.ts' }]]),
    })
    expect(custom.coverage['src/original.ts']).toBeDefined()

    const refused = convert(root, {
      sourceMaps: new Map([['7', { map, mapPath: join(root, 'page.js.map'), resolveSource: () => null }]]),
    })
    expect(refused.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range', file: 'page.js' })])
    expect(refused.unmappable).toHaveLength(2)

    const scheme = convert(root, {
      sourceMaps: new Map([['7', { map: parseSourceMap({ version: 3, sources: ['webpack://x.ts'], mappings: 'AAAA;AACA' }), mapPath: join(root, 'page.js.map') }]]),
    })
    expect(scheme.errors).toEqual([expect.objectContaining({ code: 'no-mappable-range' })])
    expect(scheme.unmappable).toHaveLength(2)
    expect(scheme.unmappable).toEqual([
      expect.objectContaining({ code: 'unresolved-source', detail: 'webpack://x.ts' }),
      expect.objectContaining({ code: 'unresolved-source', detail: 'webpack://x.ts' }),
    ])
  })

  it('resolves a relative source through a relative map location', () => {
    const root = scratch('chromium-map-relative-')
    write(root, 'page.js', PLAIN)
    write(root, 'src/original.ts', PLAIN)
    const map = parseSourceMap({ version: 3, sources: ['src/original.ts'], names: [], mappings: 'AAAA;AACA' })
    const result = convert(root, {
      resolveScriptPath: () => 'page.js',
      sourceMaps: new Map([['7', { map }]]),
    })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    expect(result.coverage['src/original.ts']).toBeDefined()
  })

  it('records a mapped source that is missing on disk and keeps its statements', () => {
    const root = scratch('chromium-mapped-missing-')
    write(root, 'page.js', PLAIN)
    const map = parseSourceMap({ version: 3, sources: ['missing.ts'], names: [], mappings: 'AAAA;AACA' })
    const result = convert(root, { sourceMaps: new Map([['7', { map, mapPath: join(root, 'page.js.map'), resolveSource: () => 'missing.ts' }]]) })
    expect(result.errors).toEqual([expect.objectContaining({ code: 'mapped-source-missing', file: 'missing.ts' })])
    expect(result.coverage['missing.ts']).toBeDefined()
    expect(result.files).toEqual([expect.objectContaining({ file: 'missing.ts', sha256: null, mapped: false })])
  })

  it('keeps a mapped statement file that has no mapped function', () => {
    const root = scratch('chromium-mapped-mixed-')
    write(root, 'page.js', PLAIN)
    write(root, 'a.ts', PLAIN)
    write(root, 'b.ts', PLAIN)
    const map = parseSourceMap({ version: 3, sources: ['a.ts', 'b.ts'], names: [], mappings: 'AAAA;ACAA' })
    const result = convert(root, { sourceMaps: new Map([['7', { map, mapPath: join(root, 'page.js.map'), resolveSource: (index: number) => map.sources[index] }]]) })
    expect(result.errors).toEqual([])
    expect(result.files.find(file => file.file === 'b.ts')).toMatchObject({ statements: 1, functions: 0 })
  })

  it('reports a repository script whose source file is missing', () => {
    const root = scratch('chromium-script-missing-')
    const result = convert(root)
    expect(result.errors).toEqual([expect.objectContaining({ code: 'script-source-missing', file: 'page.js' })])
    expect(result.errors[0].detail).toContain('ENOENT')
  })
})

describe('chromium identity', () => {
  it('builds the layer identity with default and explicit scope', () => {
    const root = scratch('chromium-identity-')
    write(root, 'page.js', PLAIN)
    const result = convert(root, { chromeVersion: 'test-chrome' })
    const identity = buildChromiumIdentity({ result, repoRoot: root })
    expect(identity).toMatchObject({
      identityVersion: 1,
      layer: 'chromium-cdp',
      provider: 'chromium-cdp',
      providerVersion: 'test-chrome',
      transformation: 'cdp-precise-coverage',
      mappingContract: 'canonical-source-position/v1',
      sourceMaps: false,
      includeUnloadedFiles: false,
      scopeManifestFingerprint: null,
      metadata: {},
      producedBy: 'scripts/coverage/layers/chromium-cdp.mjs',
    })
    expect(identity.sourceFingerprint).toMatch(/^[0-9a-f]{64}$/u)
    expect(identity.transformationContract).toEqual({
      provider: 'chromium-cdp',
      providerVersion: 'test-chrome',
      transformation: 'cdp-precise-coverage',
      sourceMaps: false,
      includeUnloadedFiles: false,
      mappingContract: 'canonical-source-position/v1',
    })
    const explicit = buildChromiumIdentity({
      result, repoRoot: root, files: ['page.js'], scopeManifestFingerprint: 'f'.repeat(64), metadata: { browser: 'test' },
    })
    expect(explicit).toMatchObject({ scopeManifestFingerprint: 'f'.repeat(64), metadata: { browser: 'test' } })
    expect(explicit.sourceFingerprint).toBe(identity.sourceFingerprint)
    const unknownVersion = convert(root)
    expect(buildChromiumIdentity({ result: unknownVersion, repoRoot: root }).providerVersion).toBeNull()
  })
})

describe('chromium fs boundary failures', () => {
  it('keeps a non-Error read failure as its own detail', async () => {
    const root = scratch('chromium-fs-')
    const scriptPath = write(root, 'page.js', PLAIN)
    const real = await vi.importActual<typeof NodeFs>('node:fs')
    vi.doMock('node:fs', () => ({
      ...real,
      readFileSync: (path: unknown, ...rest: unknown[]) => {
        // oxlint-disable-next-line no-throw-literal
        if (String(path) === scriptPath) throw 'permission denied'
        // oxlint-disable-next-line no-throw-literal
        if (String(path) === join(root, 'missing.ts')) throw 'missing mapped source'
        return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
      },
    }))
    vi.resetModules()
    try {
      // The layer is re-imported so its static node:fs binding is the mocked one;
      // a static import cannot exercise the readFileSync failure boundary.
      const layer = await import('../../scripts/coverage/layers/chromium-cdp.mjs')
      const result = layer.convertChromiumPreciseCoverage({
        coverage: { result: [plainScript()] },
        scriptSources: new Map([['7', PLAIN]]),
        resolveScriptPath: () => ({ file: 'page.js', absolutePath: scriptPath }),
        repoRoot: root,
      })
      expect(result.errors).toEqual([expect.objectContaining({ code: 'script-source-missing', file: 'page.js', detail: 'permission denied' })])

      const map = parseSourceMap({ version: 3, sources: ['missing.ts'], names: [], mappings: 'AAAA;AACA' })
      const mapped = layer.convertChromiumPreciseCoverage({
        coverage: { result: [plainScript()] },
        scriptSources: new Map([['7', PLAIN]]),
        resolveScriptPath: () => ({ file: 'page.js', absolutePath: scriptPath }),
        sourceMaps: new Map([['7', { map, mapPath: join(root, 'page.js.map'), resolveSource: () => 'missing.ts' }]]),
        repoRoot: root,
      })
      expect(mapped.errors).toEqual([expect.objectContaining({ code: 'mapped-source-missing', file: 'missing.ts', detail: 'missing mapped source' })])
    } finally {
      vi.doUnmock('node:fs')
      vi.resetModules()
    }
  })
})
