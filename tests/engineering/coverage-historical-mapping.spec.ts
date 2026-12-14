import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildComparisonPlane, translateObjectKey } from '../../scripts/coverage/check.mjs'
import { compareCoverageObjects, extractCoverageObjects } from '../../scripts/coverage/coverage-objects.mjs'
import { applyExactHistoricalMappings, STATS_MAPPING } from '../../scripts/coverage/historical-mapping.mjs'
import { collectSourceChanges } from '../../scripts/coverage/source-diff.mjs'
import { historicalObjectUniverseFingerprint, sha256 } from '../../scripts/coverage/run-manifest.mjs'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixture(count = 7) {
  const repoRoot = mkdtempSync(join(tmpdir(), 'exact-historical-mapping-'))
  dirs.push(repoRoot)
  const file = 'source.ts'
  const baselinePath = join(repoRoot, 'accepted.json')
  const source = 'return left\n  || inserted\n  || right\n  || extra\n'
  writeFileSync(join(repoRoot, file), source)
  const originalSource = sha256('return left\n  || right\n')
  const baseline = {
    measurementContext: { runId: 'baseline' },
    domains: {
      product: {
        files: {
          [file]: {
            sourceSha256: originalSource,
            objects: { covered: { statements: ['1:0:2:null'], branches: ['1:binary-expr:0:1:7', '1:binary-expr:1:2:5'], functions: [], lines: [] } },
          },
        },
      },
    },
  }
  const bytes = JSON.stringify(baseline)
  writeFileSync(baselinePath, bytes)
  const at = (line: number, column: number, end: number | null = null) => ({ start: { line, column }, end: { line, column: end } })
  const current = extractCoverageObjects({
    statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 4, column: null } } },
    s: { 0: count },
    branchMap: { 0: { type: 'binary-expr', line: 1, locations: [at(1, 7), at(2, 5), at(3, 5), at(4, 5)] } },
    b: { 0: [1, 2, count, 1] },
  })
  const currentObjects = new Map([[file, current]])
  const pairing = {
    mode: 'changed',
    base: 'base',
    fileProblems: new Map(),
    changes: { files: new Map([[file, {
      status: 'modified', basePath: file, addedLines: new Set([2, 4]),
      hunks: [{ oldStart: 1, oldCount: 0, newStart: 2, newCount: 1 }, { oldStart: 2, oldCount: 0, newStart: 4, newCount: 1 }],
    }]]) },
  }
  const plane = buildComparisonPlane({ baseline, currentObjects, pairing, currentTotals: new Map() })
  const binding = {
    file, base: 'base', runId: 'baseline', baselineSha: sha256(bytes),
    universe: historicalObjectUniverseFingerprint(baseline), originalSource, candidateSource: sha256(source),
    provider: current.fingerprints,
    objects: [
      ['statements', '1:0:2:null', '1:0:3:null', '1:0:4:null'],
      ['branches', '1:binary-expr:1:2:5', '1:binary-expr:1:3:5', '1:binary-expr:2:3:5'],
    ],
  }
  return {
    repoRoot, baseline, baselinePath, pairing, plane, currentObjects, translateObjectKey, binding,
    compare: () => compareCoverageObjects({ baseline: plane.comparable, current: currentObjects, changes: plane.changes }),
  }
}

/**
 * Load the frozen post-M8E-RDR-06 stats.ts provider entry.
 *
 * The fixture is a committed snapshot of the sealed run's stats.ts entry, so
 * this regression is independent of the mutable in-tree coverage/ directory.
 * M8E_STATS_REPORT may point at a fresh sealed report for re-verification.
 */
function reanchoredReport() {
  if (process.env.M8E_STATS_REPORT !== undefined) {
    const coverage = JSON.parse(readFileSync(process.env.M8E_STATS_REPORT, 'utf8'))
    const key = Object.keys(coverage).find(file => file.endsWith(STATS_MAPPING.file))
    if (key !== undefined) {
      const objects = extractCoverageObjects(coverage[key])
      if (objects.fingerprints.statements === STATS_MAPPING.provider.statements
        && objects.fingerprints.branches === STATS_MAPPING.provider.branches) {
        return { path: process.env.M8E_STATS_REPORT, objects }
      }
    }
  }
  const fixture = 'tests/fixtures/coverage/stats-provider-post-rdr06.json'
  const objects = extractCoverageObjects(JSON.parse(readFileSync(fixture, 'utf8')))
  if (objects.fingerprints.statements !== STATS_MAPPING.provider.statements
    || objects.fingerprints.branches !== STATS_MAPPING.provider.branches) {
    throw new Error('the committed stats provider fixture does not match the mapping fingerprints')
  }
  return { path: fixture, objects }
}

describe('M8E-RDR-06 stats re-anchor', () => {
  it('maps all 11 tuples against the current report and refuses a changed candidate source', () => {
    const { objects } = reanchoredReport()
    const repoRoot = realpathSync(process.cwd())
    const baselinePath = 'scripts/coverage/baseline.accepted.json'
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    const changes = collectSourceChanges({ repoRoot, base: STATS_MAPPING.base, candidate: 'worktree' })
    const pairing = { mode: 'changed', base: STATS_MAPPING.base, changes, fileProblems: new Map() }
    const currentObjects = new Map([[STATS_MAPPING.file, objects]])
    const plane = buildComparisonPlane({ baseline, currentObjects, pairing, currentTotals: new Map() })
    const rows = applyExactHistoricalMappings({ repoRoot, baseline, baselinePath, pairing, plane, currentObjects, translateObjectKey })
    expect(rows).toHaveLength(11)
    expect(rows.map(row => row.targetKey)).toEqual(STATS_MAPPING.objects.map(row => row[3]))
    expect(rows.every(row => row.count > 0)).toBe(true)
    const changedObjects = new Map([[STATS_MAPPING.file, objects]])
    const changedPlane = buildComparisonPlane({ baseline, currentObjects: changedObjects, pairing, currentTotals: new Map() })
    expect(applyExactHistoricalMappings({
      repoRoot, baseline, baselinePath, pairing, plane: changedPlane, currentObjects: changedObjects, translateObjectKey,
      binding: { ...STATS_MAPPING, candidateSource: '0'.repeat(64) },
    })).toEqual([])
  })
})

describe('FR exact historical identity correction', () => {
  it('replaces only the two unverified anchors and preserves unrelated normal mappings', () => {
    const run = fixture()
    expect(run.compare().unverified).toMatchObject([{ metric: 'branches', key: '1:binary-expr:1:3:5' }])
    expect(run.compare().deletedObjects).toMatchObject([{ metric: 'statements', key: '1:0:3:null' }])
    expect(applyExactHistoricalMappings(run).map(item => [item.targetKey, item.count])).toEqual([
      ['1:0:4:null', 7], ['1:binary-expr:2:3:5', 7],
    ])
    expect(run.compare()).toMatchObject({ unverified: [], regressions: [], anomalies: [] })
    expect(run.plane.comparable.get(run.binding.file)?.covered.branches).toEqual(new Set(['1:binary-expr:0:1:7', '1:binary-expr:2:3:5']))
  })

  it('sends real zero counts through the normal regression comparator', () => {
    const run = fixture(0)
    expect(applyExactHistoricalMappings(run).map(item => item.count)).toEqual([0, 0])
    expect(run.compare().regressions.map(item => item.key)).toEqual(['1:0:4:null', '1:binary-expr:2:3:5'])
  })

  it.each(['missing target', 'ambiguous target', 'same-looking target in a different source', 'drifted provider map', 'shared target', 'existing obligation', 'changed translation'])('does not waive a mapping when faced with %s', (defect) => {
    const run = fixture()
    const current = run.currentObjects.get(run.binding.file)!
    const target = current.branches.objects[2]!
    if (defect === 'missing target') current.branches.objects.splice(2, 1)
    if (defect === 'ambiguous target') current.branches.objects.push(target)
    if (defect === 'same-looking target in a different source') writeFileSync(join(run.repoRoot, run.binding.file), '// changed operator\n')
    if (defect === 'drifted provider map') current.fingerprints = { ...current.fingerprints, branches: 'drifted' }
    if (defect === 'shared target') run.binding.objects.push(run.binding.objects[1]!)
    if (defect === 'existing obligation') run.plane.comparable.get(run.binding.file)?.covered.branches.add(target.key)
    if (defect === 'changed translation') run.binding.objects[1]![2] = '1:binary-expr:42:3:5'
    expect(applyExactHistoricalMappings(run).some(item => item.metric === 'branches')).toBe(false)
    expect(run.plane.unverified).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: 'branches', key: '1:binary-expr:1:2:5', reason: 'exact-historical-mapping-not-proven' }),
    ]))
  })

  it.each(['base', 'runId', 'baselineSha', 'universe'] as const)('does not use the registry with a different %s', (id) => {
    const run = fixture()
    run.binding[id] = 'different'
    expect(applyExactHistoricalMappings(run)).toEqual([])
    expect(run.compare().unverified).toHaveLength(1)
  })

  it('does not manufacture coverage where the comparison plane excluded the file', () => {
    const run = fixture()
    run.plane.comparable.delete(run.binding.file)
    expect(applyExactHistoricalMappings(run)).toEqual([])
  })

  it('refuses an uncovered baseline key and a target with no corresponding source diff', () => {
    const run = fixture()
    run.binding.objects.push(['branches', '1:binary-expr:3:4:5', '1:binary-expr:3:4:5', '1:binary-expr:3:4:5'])
    run.pairing.changes.files.clear()
    expect(applyExactHistoricalMappings(run)).toEqual([])
    expect(run.plane.unverified.map(({ key }) => key)).not.toContain('1:binary-expr:3:4:5')
  })

  it('refuses two distinct historical objects claiming the same current target', () => {
    const run = fixture()
    run.binding.objects.push(['branches', '1:binary-expr:0:1:7', '1:binary-expr:0:1:7', '1:binary-expr:2:3:5'])
    expect(applyExactHistoricalMappings(run).map(({ metric }) => metric)).toEqual(['statements'])
  })

  it('binds every FR registry entry to a distinct, covered object in the actual accepted baseline', () => {
    const bytes = readFileSync(new URL('../../scripts/coverage/baseline.accepted.json', import.meta.url))
    const baseline = JSON.parse(bytes.toString('utf8'))
    const entry = baseline.domains.product.files[STATS_MAPPING.file]
    expect(sha256(bytes)).toBe(STATS_MAPPING.baselineSha)
    expect(entry.sourceSha256).toBe(STATS_MAPPING.originalSource)
    expect(historicalObjectUniverseFingerprint(baseline)).toBe(STATS_MAPPING.universe)
    expect(new Set(STATS_MAPPING.objects.map(([metric, , , target]) => `${metric}:${target}`)).size).toBe(11)
    for (const [metric, baselineKey] of STATS_MAPPING.objects) expect(entry.objects.covered[metric]).toContain(baselineKey)
  })
})
