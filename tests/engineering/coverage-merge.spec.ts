import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildCoverageSummary, buildMergeManifest, loadReportBundle, mergeReportBundles, normalizePathKey,
  normalizeReportForMerge, publishMergedReport, validateCoverageEntry,
} from '../../scripts/coverage/merge.mjs'
import { verifyRunManifest } from '../../scripts/coverage/run-manifest.mjs'
import { loadProviderReport, summarizeDomain } from '../../scripts/coverage/collect.mjs'
import {
  decodeVlqSegment, offsetToPosition, originalPositionFor, parseSourceMap, requireOriginalPosition,
} from '../../scripts/coverage/layers/source-map.mjs'
import { convertNodeV8Coverage } from '../../scripts/coverage/layers/v8-node.mjs'
import { convertChromiumPreciseCoverage } from '../../scripts/coverage/layers/chromium-cdp.mjs'
import {
  CANONICAL_MAPPING_CONTRACT, GENERATED_BUNDLE_MAPPING_CONTRACT,
} from '../../scripts/coverage/layers/contract.mjs'

const temporary: string[] = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** Write a file inside a scratch tree, creating parent directories. */
function write(tree: string, relativePath: string, content: string): string {
  const target = join(tree, relativePath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  return target
}

/** Minimal Istanbul file entry with one statement, one branch and one function. */
function fileEntry(statementHits: number, branchHits: number[], functionHits: number) {
  return {
    path: 'x',
    statementMap: { '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } } },
    s: { '0': statementHits },
    branchMap: {
      '0': { line: 1, type: 'if', locations: [{ start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, { start: { line: 1, column: 6 }, end: { line: 1, column: 10 } }] },
    },
    b: { '0': branchHits },
    fnMap: { '0': { name: 'f', decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } }, loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } }, line: 1 } },
    f: { '0': functionHits },
  }
}

/** Istanbul entry with one statement per supplied `[line, count]` pair. */
function lineEntry(pairs: Array<[number, number]>) {
  const statementMap: Record<string, unknown> = {}
  const s: Record<string, number> = {}
  pairs.forEach(([line, count], index) => {
    statementMap[String(index)] = { start: { line, column: 0 }, end: { line, column: 10 } }
    s[String(index)] = count
  })
  return { statementMap, s, branchMap: {}, b: {}, fnMap: {}, f: {} }
}

/** Build a complete report identity carrying a verified transformation contract. */
function reportIdentity(overrides: Record<string, unknown> = {}) {
  const contract = {
    provider: 'v8',
    providerVersion: '4.1.12',
    transformation: 'vite-ts-instrument',
    sourceMaps: true,
    includeUnloadedFiles: true,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
  }
  return {
    identityVersion: 1,
    sourceFingerprint: 'fingerprint-a',
    scopeManifestFingerprint: 'manifest-a',
    ...contract,
    transformationContract: contract,
    platform: 'darwin-arm64',
    node: 'v24.18.0',
    harness: 'vitest',
    producedBy: 'test',
    layer: 'vitest',
    ...overrides,
  }
}

/** Write one report bundle (coverage-final.json plus report-identity.json). */
function bundle(tree: string, name: string, coverage: object, identity: object): string {
  const directory = join(tree, name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify(coverage))
  writeFileSync(join(directory, 'report-identity.json'), JSON.stringify(identity))
  return directory
}

describe('verified merge target identity', () => {
  it('refuses inputs that agree with each other but not with the target source identity', () => {
    const tree = scratch('merge-target-')
    const stale = reportIdentity({ sourceFingerprint: 'stale-fingerprint' })
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, stale)
    const right = bundle(tree, 'right', { 'a.ts': fileEntry(0, [0, 1], 0) }, stale)
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors.map(error => error.code)).toContain('identity-mismatch')
    expect(merged.inputs).toEqual([])
    expect(merged.target).toMatchObject({ verified: true })
  })

  it('merges when every input proves the target source identity', () => {
    const tree = scratch('merge-target-ok-')
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const right = bundle(tree, 'right', { 'a.ts': fileEntry(1, [0, 1], 0) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors).toEqual([])
    expect(merged.identity.mergedFrom).toBe(2)
    expect(merged.identity.sourceFingerprint).toBe('fingerprint-a')
  })

  it('verifies against a sealed run manifest identity and refuses an unsealed one', () => {
    const tree = scratch('merge-manifest-')
    const directory = bundle(tree, 'input', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const runIdentity = {
      coverageSourceFingerprint: 'fingerprint-a',
      scopeManifestFingerprint: 'manifest-a',
      transformationContract: { provider: 'v8', providerVersion: '4.1.12', transformation: 'vite-ts-instrument', sourceMaps: true, includeUnloadedFiles: true, mappingContract: CANONICAL_MAPPING_CONTRACT },
      tool: { platform: 'darwin-arm64', node: 'v24.18.0', harness: 'vitest' },
    }
    const sealed = mergeReportBundles({
      bundles: [loadReportBundle(directory)],
      targetManifest: { manifestVersion: 1, status: 'sealed', identity: runIdentity },
      repoRoot: tree,
      knownFiles: ['a.ts'],
    })
    expect(sealed.errors).toEqual([])
    expect(sealed.target).toMatchObject({ kind: 'run-manifest', verified: true })
    const unsealed = mergeReportBundles({
      bundles: [loadReportBundle(directory)],
      targetManifest: { manifestVersion: 1, status: 'started', identity: runIdentity },
      repoRoot: tree,
      knownFiles: ['a.ts'],
    })
    expect(unsealed.errors.map(error => error.code)).toContain('target-manifest-not-sealed')
  })

  it('refuses a bundle whose identity cannot be read', () => {
    const tree = scratch('merge-noidentity-')
    const directory = bundle(tree, 'input', { 'a.ts': fileEntry(1, [1, 0], 1) }, {})
    const merged = mergeReportBundles({ bundles: [loadReportBundle(directory)], targetIdentity: reportIdentity(), repoRoot: tree })
    expect(merged.errors.map(error => error.code)).toContain('identity-missing')
  })

  it('refuses a collector whose mapping contract is incompatible with the target', () => {
    const tree = scratch('merge-collector-')
    const generated = reportIdentity({})
    generated.transformationContract = { ...(generated.transformationContract as object), mappingContract: GENERATED_BUNDLE_MAPPING_CONTRACT }
    const directory = bundle(tree, 'input', { 'a.ts': fileEntry(1, [1, 0], 1) }, generated)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(directory)], targetIdentity: reportIdentity(), repoRoot: tree })
    expect(merged.errors.map(error => error.code)).toContain('incompatible-collector')
    expect(merged.errors.find(error => error.code === 'incompatible-collector')).toMatchObject({ field: 'mappingContract' })
  })

  it('refuses an incomplete transformation contract when a target is supplied', () => {
    const tree = scratch('merge-contract-')
    const incomplete = {
      identityVersion: 1,
      sourceFingerprint: 'fingerprint-a',
      scopeManifestFingerprint: 'manifest-a',
      provider: 'v8',
      providerVersion: '4.1.12',
      transformation: 'vite-ts-instrument',
      mappingContract: CANONICAL_MAPPING_CONTRACT,
    }
    const directory = bundle(tree, 'input', { 'a.ts': fileEntry(1, [1, 0], 1) }, incomplete)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(directory)], targetIdentity: reportIdentity(), repoRoot: tree })
    expect(merged.errors.map(error => error.code)).toContain('transformation-contract-invalid')
  })

  it('refuses a same-provider version mismatch', () => {
    const tree = scratch('merge-version-')
    const other = reportIdentity({})
    other.transformationContract = { ...(other.transformationContract as object), providerVersion: '4.0.0' }
    const directory = bundle(tree, 'input', { 'a.ts': fileEntry(1, [1, 0], 1) }, other)
    const merged = mergeReportBundles({ bundles: [loadReportBundle(directory)], targetIdentity: reportIdentity(), repoRoot: tree })
    expect(merged.errors.map(error => error.code)).toContain('incompatible-collector')
  })
})

describe('report path normalization', () => {
  it('resolves an absolute Key from a different checkout root through known files', () => {
    expect(normalizePathKey('/other/checkout/packages/host/src/a.ts', { repoRoot: '/repo', knownFiles: ['packages/host/src/a.ts'] }))
      .toEqual({ ok: true, path: 'packages/host/src/a.ts' })
  })

  it('normalizes Windows separators and a drive letter', () => {
    expect(normalizePathKey('C:\\checkout\\repo\\packages\\a.ts', { repoRoot: 'D:\\work', knownFiles: ['packages/a.ts'] }))
      .toEqual({ ok: true, path: 'packages/a.ts' })
  })

  it('strips the current checkout root from an absolute POSIX key', () => {
    expect(normalizePathKey('/repo/packages/a.ts', { repoRoot: '/repo' })).toEqual({ ok: true, path: 'packages/a.ts' })
  })

  it('refuses an absolute key that belongs to neither the root nor a known file', () => {
    const result = normalizePathKey('/elsewhere/unrelated/b.ts', { repoRoot: '/repo', knownFiles: ['packages/a.ts'] })
    expect(result.ok).toBe(false)
    expect((result as { code: string }).code).toBe('absolute-outside-root')
  })

  it('refuses path traversal and an unrecognizable key', () => {
    expect((normalizePathKey('../outside.ts', { repoRoot: '/repo' }) as { code: string }).code).toBe('path-traversal')
    expect((normalizePathKey('', { repoRoot: '/repo' }) as { code: string }).code).toBe('unrecognizable-path')
    expect((normalizePathKey('//server/share/a.ts', { repoRoot: '/repo' }) as { code: string }).code).toBe('unrecognizable-path')
  })

  it('refuses two raw keys that normalize to one repository path', () => {
    const normalized = normalizeReportForMerge({
      '/repo/a.ts': fileEntry(1, [1, 0], 1),
      'a.ts': fileEntry(1, [1, 0], 1),
    }, { repoRoot: '/repo', knownFiles: ['a.ts'] })
    expect(normalized.files.size).toBe(1)
    expect(normalized.problems.map(problem => problem.code)).toEqual(['duplicate-file-entry'])
  })

  it('refuses a merged file that the scope does not allow', () => {
    const tree = scratch('merge-scope-')
    const directory = bundle(tree, 'input', { 'outside.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(directory)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors.map(error => error.code)).toContain('out-of-scope-file')
  })
})

describe('count structure validation', () => {
  it('accepts a consistent file entry', () => {
    expect(validateCoverageEntry('a.ts', fileEntry(1, [1, 0], 1))).toEqual([])
  })

  it('refuses a counter with no map entry', () => {
    const entry = fileEntry(1, [1, 0], 1) as Record<string, Record<string, unknown>>
    entry.s['9'] = 1
    expect(validateCoverageEntry('a.ts', entry).map(problem => problem.code)).toContain('invalid-count-structure')
  })

  it('refuses a map entry with no counter', () => {
    const entry = fileEntry(1, [1, 0], 1) as Record<string, Record<string, unknown>>
    entry.statementMap['1'] = { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } }
    expect(validateCoverageEntry('a.ts', entry).map(problem => problem.code)).toContain('invalid-count-structure')
  })

  it('refuses negative, non-integer and infinite counts', () => {
    const negative = fileEntry(-1, [1, 0], 1)
    expect(validateCoverageEntry('a.ts', negative).map(problem => problem.code)).toContain('invalid-count-structure')
    const fractional = fileEntry(0.5, [1, 0], 1)
    expect(validateCoverageEntry('a.ts', fractional).map(problem => problem.code)).toContain('invalid-count-structure')
    const infinite = fileEntry(1, [1, 0], 1) as Record<string, Record<string, unknown>>
    infinite.f['0'] = Number.POSITIVE_INFINITY
    expect(validateCoverageEntry('a.ts', infinite).map(problem => problem.code)).toContain('invalid-count-structure')
  })

  it('refuses a branch counter whose length does not match its locations', () => {
    const entry = fileEntry(1, [1, 0], 1) as Record<string, Record<string, unknown>>
    entry.b['0'] = [1]
    const problems = validateCoverageEntry('a.ts', entry)
    expect(problems.map(problem => problem.code)).toContain('invalid-count-structure')
    expect(problems.find(problem => problem.code === 'invalid-count-structure')?.detail).toContain('does not match')
  })

  it('refuses an invalid location', () => {
    const entry = fileEntry(1, [1, 0], 1) as Record<string, Record<string, Record<string, unknown>>>
    entry.statementMap['0'].start = { line: 0, column: 0 }
    expect(validateCoverageEntry('a.ts', entry).map(problem => problem.code)).toContain('invalid-location')
  })

  it('refuses a merge that would sum malformed counters', () => {
    const tree = scratch('merge-counts-')
    const malformed = fileEntry(1, [1, 0], 1) as Record<string, Record<string, unknown>>
    malformed.b['0'] = [1]
    const directory = bundle(tree, 'input', { 'a.ts': malformed }, reportIdentity())
    const merged = mergeReportBundles({ bundles: [loadReportBundle(directory)], targetIdentity: reportIdentity(), repoRoot: tree })
    expect(merged.errors.some(error => error.code === 'invalid-count-structure')).toBe(true)
    expect(merged.inputs).toEqual([])
  })
})

describe('real v8-to-istanbul location shapes', () => {
  it('accepts a statement whose end column is null', () => {
    const entry = {
      statementMap: { '0': { start: { line: 12, column: 36 }, end: { line: 12, column: null } } },
      s: { '0': 1 },
      branchMap: {},
      b: {},
      fnMap: {},
      f: {},
    }
    expect(validateCoverageEntry('a.ts', entry)).toEqual([])
  })

  it('accepts a branch location v8-to-istanbul could not resolve and a function decl with a null end column', () => {
    const entry = {
      statementMap: { '0': { start: { line: 1, column: 0 }, end: { line: 1, column: null } } },
      s: { '0': 1 },
      branchMap: { '0': { line: 53, type: 'if', locations: [{}, { start: { line: 53, column: 10 }, end: { line: 53, column: null } }, { start: { line: 53, column: 4 }, end: { line: 53, column: 8 } }] } },
      b: { '0': [1, 0, 1] },
      fnMap: { '0': { name: 'f', decl: { start: { line: 576, column: 11 }, end: { line: 576, column: null } }, loc: { start: { line: 577, column: 12 }, end: { line: 577, column: null } }, line: 577 } },
      f: { '0': 1 },
    }
    expect(validateCoverageEntry('a.ts', entry)).toEqual([])
  })

  it('still refuses a missing start, a non-finite value and an inverted range', () => {
    const missingStart = {
      statementMap: { '0': { end: { line: 1, column: 5 } } }, s: { '0': 1 },
      branchMap: {}, b: {}, fnMap: {}, f: {},
    }
    expect(validateCoverageEntry('a.ts', missingStart).map(problem => problem.code)).toContain('invalid-location')
    const nonFinite = {
      statementMap: { '0': { start: { line: 1, column: Number.NaN }, end: { line: 1, column: null } } }, s: { '0': 1 },
      branchMap: {}, b: {}, fnMap: {}, f: {},
    }
    expect(validateCoverageEntry('a.ts', nonFinite).map(problem => problem.code)).toContain('invalid-location')
    const inverted = {
      statementMap: { '0': { start: { line: 5, column: 0 }, end: { line: 2, column: 0 } } }, s: { '0': 1 },
      branchMap: {}, b: {}, fnMap: {}, f: {},
    }
    expect(validateCoverageEntry('a.ts', inverted).map(problem => problem.code)).toContain('invalid-location')
  })

  it('merges a real-shaped v8 report instead of refusing it', () => {
    const tree = scratch('merge-real-shape-')
    const realShaped = {
      statementMap: { '0': { start: { line: 12, column: 36 }, end: { line: 12, column: null } } },
      s: { '0': 1 },
      branchMap: { '0': { line: 12, type: 'if', locations: [{}, { start: { line: 12, column: 36 }, end: { line: 12, column: null } }] } },
      b: { '0': [1, 0] },
      fnMap: { '0': { name: 'f', decl: { start: { line: 10, column: 0 }, end: { line: 14, column: null } }, loc: { start: { line: 10, column: 0 }, end: { line: 14, column: null } }, line: 10 } },
      f: { '0': 1 },
    }
    const first = bundle(tree, 'first', { 'a.ts': realShaped }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(first)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors).toEqual([])
    expect(merged.coverage['a.ts'].statementMap['0'].end.column).toBeNull()
  })
})
describe('verified merge result', () => {
  it('sums complementary runs into complete coverage and never averages percentages', () => {
    const tree = scratch('merge-sum-')
    const left = bundle(tree, 'left', { 'a.ts': lineEntry([[1, 1], [2, 0]]) }, reportIdentity())
    const right = bundle(tree, 'right', { 'a.ts': lineEntry([[1, 0], [2, 1]]) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors).toEqual([])
    expect(merged.coverage['a.ts'].s).toEqual({ '0': 1, '1': 1 })
    const summary = buildCoverageSummary(merged.coverage)
    expect(summary.total.statements).toMatchObject({ covered: 2, total: 2, pct: 100 })
    expect(summary.total.statements.pct).not.toBe(50)
    const publication = publishMergedReport({ merged, outputDir: join(tree, 'published', 'nested') })
    expect(publication.published).toBe(true)
    for (const file of ['coverage-final.json', 'coverage-summary.json', 'merge-manifest.json']) {
      expect(existsSync(join(tree, 'published', 'nested', file))).toBe(true)
    }
  })

  it('publishes a downstream-consumable summary computed from counts', () => {
    const tree = scratch('merge-downstream-')
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const right = bundle(tree, 'right', { 'a.ts': fileEntry(1, [0, 1], 0) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    const outputDir = join(tree, 'out')
    publishMergedReport({ merged, outputDir })
    const providerFiles = loadProviderReport(outputDir, '/repo')
    expect(providerFiles.get('a.ts')).toMatchObject({
      statements: { covered: 1, total: 1 },
      branches: { covered: 2, total: 2 },
      functions: { covered: 1, total: 1 },
    })
    const domain = summarizeDomain({ id: 'product', label: 'Product', included: ['a.ts'], excluded: [] }, providerFiles)
    expect(domain.statements).toMatchObject({ covered: 1, total: 1, complete: true })
  })

  it('records identity, inputs and layers in the merge manifest', () => {
    const tree = scratch('merge-manifest-out-')
    const nodeIdentity = reportIdentity({})
    nodeIdentity.transformationContract = { ...(nodeIdentity.transformationContract as object), provider: 'node-v8', providerVersion: '11.3', transformation: 'node-v8-raw-block-ranges' }
    delete (nodeIdentity as Record<string, unknown>).layer
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, { ...reportIdentity(), layer: 'vitest' })
    const right = bundle(tree, 'right', { 'a.ts': fileEntry(0, [0, 1], 0) }, { ...nodeIdentity, layer: 'node-v8' })
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors).toEqual([])
    expect(merged.layers.map(layer => layer.name).sort()).toEqual(['node-v8', 'vitest'])
    const outputDir = join(tree, 'out')
    publishMergedReport({ merged, outputDir, mergedAt: '2026-12-03T00:00:00.000Z' })
    const manifest = JSON.parse(readFileSync(join(outputDir, 'merge-manifest.json'), 'utf8'))
    expect(manifest.mergeManifestVersion).toBe(1)
    expect(manifest.target).toMatchObject({ kind: 'explicit', verified: true })
    expect(manifest.identity.sourceFingerprint).toBe('fingerprint-a')
    expect(manifest.inputs.map((input: { layer: string }) => input.layer).sort()).toEqual(['node-v8', 'vitest'])
    expect(manifest.layers.map((layer: { name: string }) => layer.name).sort()).toEqual(['node-v8', 'vitest'])
    expect(manifest.reports['coverage-final.json'].sha256).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('imports an identical report once and keeps the counts', () => {
    const tree = scratch('merge-dupe-')
    const only = bundle(tree, 'only', { 'a.ts': fileEntry(1, [1, 1], 1) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(only), loadReportBundle(only)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
    })
    expect(merged.errors).toEqual([])
    expect(merged.identity.mergedFrom).toBe(1)
    expect(merged.warnings.map(warning => warning.code)).toContain('duplicate-report')
    expect(merged.coverage['a.ts'].s['0']).toBe(1)
  })

  it('never infers the coverage of a missing collector layer', () => {
    const tree = scratch('merge-missing-layer-')
    const only = bundle(tree, 'only', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(only)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts', 'b.ts'],
      expectedLayers: ['node-v8'],
    })
    expect(merged.errors.map(error => error.code)).toContain('missing-layer')
    expect(Object.keys(merged.coverage)).toEqual(['a.ts'])
  })

  it('refuses to publish a merge that has errors and leaves no final report', () => {
    const tree = scratch('merge-refuse-')
    const outputDir = join(tree, 'out')
    const publication = publishMergedReport({
      merged: { coverage: {}, identity: {}, errors: [{ code: 'identity-mismatch' }] },
      outputDir,
    })
    expect(publication.published).toBe(false)
    expect(existsSync(outputDir)).toBe(false)
  })

  it('keeps a previously published report when a new merge is refused', () => {
    const tree = scratch('merge-previous-')
    const only = bundle(tree, 'only', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const merged = mergeReportBundles({ bundles: [loadReportBundle(only)], targetIdentity: reportIdentity(), repoRoot: tree, knownFiles: ['a.ts'] })
    const outputDir = join(tree, 'out')
    expect(publishMergedReport({ merged, outputDir }).published).toBe(true)
    const refusal = publishMergedReport({ merged: { coverage: {}, identity: {}, errors: [{ code: 'out-of-scope-file' }] }, outputDir })
    expect(refusal.published).toBe(false)
    expect(existsSync(join(outputDir, 'coverage-final.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(outputDir, 'merge-manifest.json'), 'utf8')).errors).toEqual([])
  })

  it('publishes atomically so a failed write leaves no final report', () => {
    const tree = scratch('merge-atomic-')
    const blocker = write(tree, 'blocker', 'not a directory\n')
    const merged = { coverage: { 'a.ts': fileEntry(1, [1, 0], 1) }, identity: {}, errors: [] }
    expect(() => publishMergedReport({ merged, outputDir: join(blocker, 'out') })).toThrow()
    expect(existsSync(join(blocker, 'out'))).toBe(false)
  })
})


// ---------------------------------------------------------------------------
// Source Map v3

const TS_SAMPLE = "export function classify(value: number): string {\n  if (value > 0) {\n    return 'positive'\n  }\n  return 'non-positive'\n}\nexport const result = classify(1)\n"

/** Compile the TypeScript sample and return the generated text plus its real map. */
function compileSample() {
  const result = ts.transpileModule(TS_SAMPLE, {
    fileName: 'sample.ts',
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, sourceMap: true },
  })
  const output = (result.outputText ?? '').replace(/\n\/\/# sourceMappingURL=.*\n?/u, '\n')
  const mapText = result.sourceMapText ?? ''
  return { output, mapText, map: parseSourceMap(mapText) }
}

/** Derive the one-based original line of one token in the compiled output. */
function originalLineOf(map: ReturnType<typeof parseSourceMap>, generatedText: string, token: string): number {
  const offset = generatedText.indexOf(token)
  expect(offset).toBeGreaterThanOrEqual(0)
  const original = originalPositionFor(map, offsetToPosition(generatedText, offset))
  expect(original).not.toBeNull()
  return (original as { line: number }).line + 1
}

/** Statements covering (range) and starting at (line) one converted source line. */
function statementStateAt(entry: { statementMap: Record<string, { start: { line: number; column: number }; end: { line: number; column: number } }>; s: Record<string, number> }, line: number) {
  const entries = Object.entries(entry.statementMap)
  const covers = entries
    .filter(([, location]) => location.start.line <= line && line <= (location.end.column === 0 ? location.end.line - 1 : location.end.line))
    .map(([id]) => entry.s[id] ?? 0)
  const starts = entries.filter(([, location]) => location.start.line === line).map(([id]) => entry.s[id] ?? 0)
  return { covers, starts, covered: covers.some(count => count > 0) }
}

describe('source map v3 decoding', () => {
  it('decodes signed and multi-digit VLQ values', () => {
    expect(decodeVlqSegment('A')).toEqual([0])
    expect(decodeVlqSegment('C')).toEqual([1])
    expect(decodeVlqSegment('D')).toEqual([-1])
    expect(decodeVlqSegment('K')).toEqual([5])
    expect(decodeVlqSegment('V')).toEqual([-10])
    expect(decodeVlqSegment('gB')).toEqual([16])
  })

  it('refuses a truncated or invalid VLQ value', () => {
    expect(() => decodeVlqSegment('g')).toThrow()
    expect(() => decodeVlqSegment('!')).toThrow()
  })

  it('refuses a non-v3 document, an index map and malformed mappings', () => {
    expect(() => parseSourceMap({ version: 2, sources: [], names: [], mappings: '' })).toThrow()
    expect(() => parseSourceMap({ version: 3, sections: [], mappings: '' })).toThrow()
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AA' })).toThrow()
    expect(() => parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AA/AA' })).toThrow()
  })

  it('maps real TypeScript generated positions back to the source lines', () => {
    const { output, map } = compileSample()
    const positiveLine = originalLineOf(map, output, "'positive'")
    const negativeLine = originalLineOf(map, output, "'non-positive'")
    expect(positiveLine).toBe(3)
    expect(negativeLine).toBe(5)
  })

  it('answers an unmappable position explicitly', () => {
    const map = parseSourceMap({ version: 3, sources: ['a.ts'], names: [], mappings: 'AAAA' })
    expect(originalPositionFor(map, { line: 5, column: 0 })).toBeNull()
    expect(() => requireOriginalPosition(map, { line: 5, column: 0 })).toThrow()
    try {
      requireOriginalPosition(map, { line: 5, column: 0 })
      throw new Error('the unmappable position was accepted')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('unmappable-position')
    }
  })

  it('converts offsets to zero-based positions across newlines', () => {
    const source = 'ab\ncd\n'
    expect(offsetToPosition(source, 0)).toEqual({ line: 0, column: 0 })
    expect(offsetToPosition(source, 2)).toEqual({ line: 0, column: 2 })
    expect(offsetToPosition(source, 3)).toEqual({ line: 1, column: 0 })
    expect(offsetToPosition(source, 6)).toEqual({ line: 2, column: 0 })
  })
})

// ---------------------------------------------------------------------------
// Node raw V8 layer

/** Build one V8 raw coverage document for one script. */
function v8Document(scriptUrl: string, ranges: Array<{ startOffset: number; endOffset: number; count: number }>) {
  return { result: [{ scriptId: '1', url: scriptUrl, functions: [{ functionName: '', isBlockCoverage: true, ranges }] }] }
}

/** Offsets of one full generated line. */
function generatedLineRange(source: string, token: string) {
  const index = source.indexOf(token)
  const start = source.lastIndexOf('\n', index) + 1
  const newline = source.indexOf('\n', index)
  return { start, end: newline === -1 ? source.length : newline + 1 }
}

const BRANCHING_JS = "export function classify(value) {\n  if (value > 0) {\n    return 'positive'\n  }\n  return 'non-positive'\n}\nclassify(1)\n"

describe('node raw V8 conversion', () => {
  it('converts a real raw document into executed and unexecuted statements', () => {
    const tree = scratch('v8-node-')
    const scriptPath = write(tree, 'branching.mjs', BRANCHING_JS)
    const positive = generatedLineRange(BRANCHING_JS, "'positive'")
    const negative = generatedLineRange(BRANCHING_JS, "'non-positive'")
    const document = v8Document(pathToFileURL(scriptPath).href, [
      { startOffset: 0, endOffset: BRANCHING_JS.length, count: 1 },
      { startOffset: positive.start, endOffset: positive.end, count: 1 },
      { startOffset: negative.start, endOffset: negative.end, count: 0 },
    ])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: tree, include: ['branching.mjs'] })
    expect(result.ok).toBe(true)
    const entry = result.coverage['branching.mjs']
    expect(entry).toBeDefined()
    const positiveLine = BRANCHING_JS.slice(0, positive.start).split('\n').length
    const negativeLine = BRANCHING_JS.slice(0, negative.start).split('\n').length
    expect(statementStateAt(entry, positiveLine).covered).toBe(true)
    const negativeState = statementStateAt(entry, negativeLine)
    expect(negativeState.starts.length).toBeGreaterThan(0)
    expect(negativeState.starts.every(count => count === 0)).toBe(true)
    expect(result.files[0].sha256).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('refuses a TypeScript script whose source map is unavailable', () => {
    const tree = scratch('v8-ts-')
    const scriptPath = write(tree, 'sample.ts', 'export const a: number = 1\n')
    const document = v8Document(pathToFileURL(scriptPath).href, [{ startOffset: 0, endOffset: 27, count: 1 }])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: tree, include: ['sample.ts'] })
    expect(result.ok).toBe(false)
    expect(result.errors.map(error => error.code)).toContain('ts-source-without-map')
    expect(result.coverage).toEqual({})
  })

  it('refuses a declared but missing source map instead of guessing positions', () => {
    const tree = scratch('v8-missing-map-')
    const script = 'const a = 1\n//# sourceMappingURL=missing.js.map\n'
    const scriptPath = write(tree, 'compiled.js', script)
    const document = v8Document(pathToFileURL(scriptPath).href, [{ startOffset: 0, endOffset: script.length, count: 1 }])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: tree })
    expect(result.errors.map(error => error.code)).toContain('source-map-missing')
    expect(result.coverage).toEqual({})
  })

  it('maps a compiled script back to its TypeScript source', () => {
    const tree = scratch('v8-mapped-')
    const compiled = compileSample()
    write(tree, 'sample.ts', TS_SAMPLE)
    write(tree, 'sample.compiled.js', compiled.output + '\n//# sourceMappingURL=data:application/json;base64,' + Buffer.from(compiled.mapText).toString('base64') + '\n')
    const positive = generatedLineRange(compiled.output, "'positive'")
    const negative = generatedLineRange(compiled.output, "'non-positive'")
    const document = v8Document(pathToFileURL(join(tree, 'sample.compiled.js')).href, [
      { startOffset: 0, endOffset: compiled.output.length, count: 1 },
      { startOffset: positive.start, endOffset: positive.end, count: 1 },
      { startOffset: negative.start, endOffset: negative.end, count: 0 },
    ])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document }], repoRoot: tree, include: ['sample.compiled.js'] })
    expect(result.errors).toEqual([])
    expect(Object.keys(result.coverage)).toEqual(['sample.ts'])
    const entry = result.coverage['sample.ts']
    expect(statementStateAt(entry, 3).covered).toBe(true)
    const unexecuted = statementStateAt(entry, 5)
    expect(unexecuted.starts.length).toBeGreaterThan(0)
    expect(unexecuted.starts.every(count => count === 0)).toBe(true)
    expect(result.files[0].mapped).toBe(true)
  })

  it('records non-file scripts as skipped instead of inventing coverage', () => {
    const tree = scratch('v8-skip-')
    const internal = v8Document('node:internal/bootstrap', [{ startOffset: 0, endOffset: 10, count: 1 }])
    const result = convertNodeV8Coverage({ documents: [{ file: 'raw.json', document: internal }], repoRoot: tree })
    expect(result.coverage).toEqual({})
    expect(result.skipped.map(entry => entry.reason)).toContain('non-file-script')
  })
})

// ---------------------------------------------------------------------------
// Chromium CDP layer

describe('chromium cdp precise coverage', () => {
  it('converts a plain script and distinguishes executed from unexecuted code', () => {
    const tree = scratch('chromium-plain-')
    write(tree, 'page.js', BRANCHING_JS)
    const positive = generatedLineRange(BRANCHING_JS, "'positive'")
    const negative = generatedLineRange(BRANCHING_JS, "'non-positive'")
    const result = convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '7', url: 'http://127.0.0.1:1/page.js', functions: [{ functionName: '', ranges: [
        { startOffset: 0, endOffset: BRANCHING_JS.length, count: 1 },
        { startOffset: positive.start, endOffset: positive.end, count: 1 },
        { startOffset: negative.start, endOffset: negative.end, count: 0 },
      ] }] }] },
      scriptSources: new Map([['7', BRANCHING_JS]]),
      resolveScriptPath: (url: string) => (url.endsWith('/page.js') ? { file: 'page.js', absolutePath: join(tree, 'page.js') } : null),
      repoRoot: tree,
      chromeVersion: 'test-version',
    })
    expect(result.errors).toEqual([])
    expect(Object.keys(result.coverage)).toEqual(['page.js'])
    const entry = result.coverage['page.js']
    const positiveLine = BRANCHING_JS.slice(0, positive.start).split('\n').length
    const negativeLine = BRANCHING_JS.slice(0, negative.start).split('\n').length
    expect(statementStateAt(entry, positiveLine).covered).toBe(true)
    const negativeState = statementStateAt(entry, negativeLine)
    expect(negativeState.starts.length).toBeGreaterThan(0)
    expect(negativeState.starts.every(count => count === 0)).toBe(true)
  })

  it('keeps generated bundle coverage out of the source domain', () => {
    const tree = scratch('chromium-bundle-')
    const bundleSource = 'var a=1;if(a){globalThis.x=1}else{globalThis.x=2}\n'
    write(tree, 'bundle.js', bundleSource)
    const result = convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '3', url: 'http://127.0.0.1:1/bundle.js', functions: [{ functionName: '', ranges: [
        { startOffset: 0, endOffset: bundleSource.length, count: 1 },
      ] }] }] },
      scriptSources: new Map([['3', bundleSource]]),
      resolveScriptPath: () => ({ file: 'bundle.js', absolutePath: join(tree, 'bundle.js') }),
      generatedScripts: new Set(['3']),
      repoRoot: tree,
      chromeVersion: 'test-version',
    })
    expect(result.errors).toEqual([])
    expect(result.coverage).toEqual({})
    expect(result.generated.map((entry: { contract: string }) => entry.contract)).toContain(GENERATED_BUNDLE_MAPPING_CONTRACT)
    expect(Object.keys(result.generatedCoverage)).toEqual(['bundle.js'])
  })

  it('maps a compiled script back to TypeScript and never keys coverage by the bundle', () => {
    const tree = scratch('chromium-mapped-')
    const compiled = compileSample()
    write(tree, 'sample.ts', TS_SAMPLE)
    write(tree, 'sample.compiled.js', compiled.output)
    const positive = generatedLineRange(compiled.output, "'positive'")
    const negative = generatedLineRange(compiled.output, "'non-positive'")
    const result = convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '11', url: 'http://127.0.0.1:1/sample.compiled.js', functions: [{ functionName: '', ranges: [
        { startOffset: 0, endOffset: compiled.output.length, count: 1 },
        { startOffset: positive.start, endOffset: positive.end, count: 1 },
        { startOffset: negative.start, endOffset: negative.end, count: 0 },
      ] }] }] },
      scriptSources: new Map([['11', compiled.output]]),
      resolveScriptPath: () => ({ file: 'sample.compiled.js', absolutePath: join(tree, 'sample.compiled.js') }),
      sourceMaps: new Map([['11', { map: compiled.map, mapPath: join(tree, 'sample.compiled.js'), resolveSource: (index: number) => compiled.map.sources[index] }]]),
      repoRoot: tree,
      chromeVersion: 'test-version',
    })
    expect(result.errors).toEqual([])
    expect(Object.keys(result.coverage)).toEqual(['sample.ts'])
    expect(result.coverage['sample.compiled.js']).toBeUndefined()
    expect(result.generatedCoverage['sample.compiled.js']).toBeDefined()
    const entry = result.coverage['sample.ts']
    expect(statementStateAt(entry, 3).covered).toBe(true)
    const unexecuted = statementStateAt(entry, 5)
    expect(unexecuted.starts.length).toBeGreaterThan(0)
    expect(unexecuted.starts.every(count => count === 0)).toBe(true)
    expect(result.sourceMaps).toBe(true)
    expect(result.scripts[0]).toMatchObject({ mapped: true, file: 'sample.compiled.js' })
  })

  it('reports an unmappable range instead of attributing it to a guessed line', () => {
    const tree = scratch('chromium-unmappable-')
    write(tree, 'sample.compiled.js', 'const a = 1\n')
    const emptyMap = parseSourceMap({ version: 3, sources: ['sample.ts'], names: [], mappings: '' })
    const result = convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '12', url: 'http://127.0.0.1:1/sample.compiled.js', functions: [{ functionName: '', ranges: [{ startOffset: 0, endOffset: 12, count: 1 }] }] }] },
      scriptSources: new Map([['12', 'const a = 1\n']]),
      resolveScriptPath: () => ({ file: 'sample.compiled.js', absolutePath: join(tree, 'sample.compiled.js') }),
      sourceMaps: new Map([['12', { map: emptyMap, mapPath: join(tree, 'sample.compiled.js') }]]),
      repoRoot: tree,
      chromeVersion: 'test-version',
    })
    expect(result.unmappable.length).toBeGreaterThan(0)
    expect(result.errors.map((error: { code: string }) => error.code)).toContain('no-mappable-range')
  })

  it('refuses a repository script whose source was not supplied', () => {
    const tree = scratch('chromium-nosource-')
    const result = convertChromiumPreciseCoverage({
      coverage: { result: [{ scriptId: '13', url: 'http://127.0.0.1:1/page.js', functions: [{ functionName: '', ranges: [{ startOffset: 0, endOffset: 5, count: 1 }] }] }] },
      scriptSources: new Map(),
      resolveScriptPath: () => ({ file: 'page.js', absolutePath: join(tree, 'page.js') }),
      repoRoot: tree,
    })
    expect(result.errors.map((error: { code: string }) => error.code)).toContain('script-source-unavailable')
  })
})

describe('formal baseline eligibility in merged reports', () => {
  function withRunManifest(directory: string, eligibility: string, planKind: string): void {
    writeFileSync(join(directory, 'run-manifest.json'), JSON.stringify({
      manifestVersion: 1,
      runId: 'run-' + planKind + '-' + eligibility,
      status: 'sealed',
      execution: {
        testExecutionGate: eligibility === 'PASS' ? 'PASS' : 'FAIL',
        testSuiteCompleteness: eligibility === 'PASS' ? 'PASS' : 'FAIL',
        coverageEvidenceIntegrity: 'PASS',
        formalBaselineEligibility: eligibility,
        plan: { kind: planKind },
      },
    }))
  }

  it('records each input eligibility and never labels the merged report formal', () => {
    const tree = scratch('merge-eligibility-')
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    const right = bundle(tree, 'right', { 'a.ts': fileEntry(0, [0, 1], 0) }, reportIdentity())
    withRunManifest(left, 'PASS', 'full-suite')
    withRunManifest(right, 'FAIL', 'partial')
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left), loadReportBundle(right)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    expect(merged.errors).toEqual([])
    expect(merged.identity.formalBaselineEligibility).toBe('NOT_ELIGIBLE')
    expect(merged.inputs.map(entry => entry.formalBaselineEligibility)).toEqual(['PASS', 'FAIL'])
    expect(merged.inputs.map(entry => entry.testPlan)).toEqual(['full-suite', 'partial'])
    const manifest = buildMergeManifest({ merged, outputDir: join(tree, 'merged') })
    expect(manifest.formalBaselineEligibility).toBe('NOT_ELIGIBLE')
    expect(manifest.inputsFormalBaselineEligibility).toHaveLength(2)
  })

  it('refuses a published merged report as a sealed run', () => {
    const tree = scratch('merge-not-sealed-')
    const left = bundle(tree, 'left', { 'a.ts': fileEntry(1, [1, 0], 1) }, reportIdentity())
    withRunManifest(left, 'PASS', 'full-suite')
    const merged = mergeReportBundles({
      bundles: [loadReportBundle(left)],
      targetIdentity: reportIdentity(),
      repoRoot: tree,
      knownFiles: ['a.ts'],
      scopeFiles: new Set(['a.ts']),
    })
    publishMergedReport({ merged, outputDir: join(tree, 'merged') })
    const verification = verifyRunManifest({ repoRoot: tree, reportDir: 'merged' })
    expect(verification.ok).toBe(false)
    expect(verification.usable).toBe(false)
    expect(verification.problems.map(problem => problem.code)).toContain('manifest-missing')
    expect(verification.formal).toBe(false)
  })
})
