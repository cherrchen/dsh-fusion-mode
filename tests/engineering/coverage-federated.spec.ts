import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRegistry, mergeIntoRegistry, normalizeLayerReport } from '../../scripts/coverage/canonical-registry.mjs'
import { admitLayer, assertSameTarget, changedCodeIsExact, executionMatrix, gradeEvidenceSet, main, optionalPolicySections, publishEvidenceSet, testResults, uniqueInputs, verifyEvidenceSet } from '../../scripts/coverage/formal-evidence.mjs'
import { compareCoverageObjects, extractCoverageObjects } from '../../scripts/coverage/coverage-objects.mjs'
import { evaluateObligations } from '../../scripts/coverage/federated-policy.mjs'
import { fileDigest } from '../../scripts/coverage/layers/node-subprocess.mjs'

const file = 'scripts/sample.mjs'
const other = 'scripts/other.mjs'
const span = (column: number) => ({ start: { line: 1, column }, end: { line: 1, column: column + 1 } })
const fileEntry = (path = file) => ({
  path,
  statementMap: { 0: span(0), 1: span(2) },
  s: { 0: 0, 1: 0 },
  fnMap: { 0: { name: 'fn', decl: span(0), loc: span(0), line: 1 } },
  f: { 0: 0 },
  branchMap: { 0: { type: 'if', line: 1, loc: span(0), locations: [span(1), span(3)] } },
  b: { 0: [0, 0] },
})

describe('federated coverage contract', () => {
  it('defaults omitted optional policy sections to empty arrays', () => {
    expect(optionalPolicySections({ skips: [['a', 'b', ['darwin']]], obligations: [{ id: 'x' }] })).toEqual({ skips: [['a', 'b', ['darwin']]], obligations: [{ id: 'x' }] })
    expect(optionalPolicySections({})).toEqual({ skips: [], obligations: [] })
    expect(optionalPolicySections({ skips: [] })).toEqual({ skips: [], obligations: [] })
    expect(optionalPolicySections({ obligations: [] })).toEqual({ skips: [], obligations: [] })
  })

  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'coverage-federated-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  function registry(inventory: Record<string, unknown>, files: string[]) {
    return createRegistry({ inventory, files, repoRoot: process.cwd(), mappingContract: 'provider-v1' })
  }

  it('preserves the canonical denominator while joining exact independently numbered objects', () => {
    const existing = 'scripts/coverage/canonical-registry.mjs'
    const second = 'scripts/coverage/federated-policy.mjs'
    const objects = registry({ [existing]: fileEntry(existing), [second]: fileEntry(second) }, [existing, second])
    const entry = fileEntry(existing)
    const reordered = {
      ...entry,
      statementMap: { 32: span(2), 99: span(0) },
      s: { 32: 4, 99: 0 },
      branchMap: { 7: { ...entry.branchMap[0], locations: [span(3), span(1)] } },
      b: { 7: [9, 0] },
    }
    const reports = [
      { report: new Map([[existing, reordered]]), complete: false },
      { report: new Map([[existing, { ...entry, s: { 0: 3, 1: 2 }, f: { 0: 2 }, b: { 0: [5, 0] } }]]), complete: false },
    ]
    const result = mergeIntoRegistry(objects, reports)
    expect(result[existing]).toMatchObject({ s: { 0: 3, 1: 4 }, f: { 0: 2 }, b: { 0: [5, 9] } })
    expect(result[second]).toEqual(fileEntry(second))
    expect(mergeIntoRegistry(objects, [...reports].reverse().concat(reports))).toEqual(result)
    expect(() => mergeIntoRegistry(objects, [{ ...reports[0]!, complete: true }])).toThrow(/incomplete layer/)
  })

  it('rejects altered or ambiguous branch groups and an incomplete or positive inventory', () => {
    const existing = 'scripts/coverage/canonical-registry.mjs'
    const entry = fileEntry(existing)
    const inv = { [existing]: entry }
    const objects = registry(inv, [existing])
    const mismatched = { ...entry, branchMap: { 0: { ...entry.branchMap[0], locations: [span(1), span(2)] } } }
    expect(() => mergeIntoRegistry(objects, [{ report: new Map([[existing, mismatched]]) }])).toThrow(/mapping mismatch/)
    const ambiguous = { ...entry, branchMap: { 0: { ...entry.branchMap[0], locations: [span(1), span(1)] } } }
    expect(() => registry({ [existing]: ambiguous }, [existing])).toThrow(/ambiguous branch arms/)
    expect(() => registry(inv, [existing, other])).toThrow(/incomplete provider inventory/)
    expect(() => registry({ [existing]: { ...entry, s: { 0: 1, 1: 0 } } }, [existing])).toThrow(/inventory records execution/)
    expect(() => mergeIntoRegistry(objects, [{ report: new Map([[existing, { ...entry, s: { 0: -1, 1: 0 } }]]) }])).toThrow(/invalid provider entry/)
  })

  it('resolves recorded checkout paths and rejects casing collisions, outside roots and duplicate entries', () => {
    const options = { files: [file], root: 'C:\\Case sensitive\u0099', platform: 'win32' }
    const url = 'file:///c:/case%20sensitive%C2%99/Scripts/Sample.mjs'
    expect(normalizeLayerReport({ [url]: fileEntry('C:\\CASE SENSITIVE\u0099\\scripts\\SAMPLE.MJS') }, options).get(file)?.path).toBe(file)
    expect(() => normalizeLayerReport({ [url]: fileEntry(), [file]: fileEntry() }, options)).toThrow(/ambiguous coverage file entry/)
    expect(() => normalizeLayerReport({ [url]: fileEntry() }, { ...options, files: [file, file.toUpperCase()] })).toThrow(/absent or ambiguous/)
    expect(() => normalizeLayerReport({ '/outside/scripts/sample.mjs': fileEntry() }, options)).toThrow(/outside recorded checkout/)
    expect(() => normalizeLayerReport({ [url]: fileEntry(other) }, options)).toThrow(/absent or ambiguous/)
  })

  it('blocks mismatched revisions, dirty sources, tool versions and DSH pins independently', () => {
    const identity = { coverageSourceFingerprint: 'one', transformationContract: { providerVersion: '4.1.12' } }
    const target = { revision: 'one', program: 'program', identity, dsh: '0.3.0-rc.4' }
    expect(() => assertSameTarget(target, target)).not.toThrow()
    const other = { ...target, dsh: '0.3.0-rc.1' }
    expect(() => assertSameTarget(other, other)).not.toThrow()
    expect(() => assertSameTarget(other, target)).toThrow(/DSH runtime/)
    const unknown = { ...target, dsh: '0.3.0-rc.6' }
    expect(() => assertSameTarget(unknown, unknown)).toThrow(/DSH runtime/)
    expect(() => assertSameTarget({ ...target, revision: 'different' }, target)).toThrow(/source revision/)
    expect(() => assertSameTarget({ ...target, program: 'different' }, target)).toThrow(/source or transformation identity/)
    expect(() => assertSameTarget({ ...target, identity: { ...identity, transformationContract: { providerVersion: 'other' } } }, target)).toThrow(/source or transformation identity/)
    expect(() => assertSameTarget({ ...target, dsh: 'other' }, target)).toThrow(/DSH runtime/)
  })

  it('deduplicates exact imports and rejects conflicting IDs', () => {
    const first = { id: 'one', digest: 'a' }
    const second = { id: 'two', digest: 'b' }
    expect(uniqueInputs([second, first, second])).toEqual([first, second])
    expect(() => uniqueInputs([first, { ...first, digest: 'b' }])).toThrow(/conflicting layer identity/)
  })

  it('rejects corrupted, mislabeled, or foreign layer envelopes before admitting any counts', async () => {
    const target = { revision: 'local', program: 'program', identity: {}, dsh: '0.3.0-rc.4' }
    const manifest = {
      schemaVersion: 1,
      layerId: '21a042f2-ce2e-4ca4-8196-4bba3b75e143',
      layer: 'vitest',
      scenario: 'vitest',
      collector: 'sealed-vitest-run/v1',
      environment: { platform: process.platform, arch: process.arch, node: process.version },
      target,
    }
    const path = join(dir, 'layer-manifest.json')
    const check = (envelope: object, digest?: string) => {
      writeFileSync(path, JSON.stringify(envelope))
      return admitLayer({
        directory: dir, expected: digest ?? fileDigest(path), target,
        repoRoot: process.cwd(), files: [], candidate: null,
      })
    }

    writeFileSync(join(dir, 'coverage-final.json'), '{}')
    writeFileSync(join(dir, 'run-manifest.json'), '{}')
    await expect(check(manifest, 'different digest')).rejects.toThrow(/layer manifest digest mismatch/)
    await expect(check({ ...manifest, layerId: 'invalid' })).rejects.toThrow(/invalid layer identity/)
    await expect(check({ ...manifest, target: { ...target, revision: 'foreign' } })).rejects.toThrow(/source revision mismatch/)
    await expect(check({ ...manifest, environment: { ...manifest.environment, node: 'v23.12.0' } })).rejects.toThrow(/invalid platform\/runtime evidence/)
    await expect(check({ ...manifest, scenario: 'm7-stop' })).rejects.toThrow(/unexpected Vitest collector or run seal/)
    await expect(check({ ...manifest, runSha256: 'different digest' })).rejects.toThrow(/unexpected Vitest collector or run seal/)
    await expect(check({ ...manifest, layer: 'chromium' })).rejects.toThrow(/unknown formal collector/)
  })

  it('rejects malformed commands and unknown collection lanes without creating an output directory', async () => {
    const output = join(dir, 'unused')
    await expect(main(['inspect', output])).rejects.toThrow(/usage: pilot/)
    await expect(main(['pilot', output, 'unexpected'])).rejects.toThrow(/usage: pilot/)
    await expect(main(['collect', 'unknown', output])).rejects.toThrow(/unknown federated lane/)
    expect(existsSync(output)).toBe(false)
  })

  it('preserves historical lines whose current statement count has fallen to zero', () => {
    const previous = extractCoverageObjects({ ...fileEntry(), s: { 0: 1, 1: 0 } })
    const current = extractCoverageObjects(fileEntry())
    expect(current.lines).toMatchObject({ total: 1, covered: 0, objects: [{ key: '1', count: 0 }] })
    const covered = { statements: new Set<string>(), branches: new Set<string>(), functions: new Set<string>(), lines: new Set(previous.lines.objects.map(line => line.key)) }
    const result = compareCoverageObjects({ baseline: new Map([[file, { covered }]]), current: new Map([[file, current]]) })
    expect(result.unverified).toEqual([])
    expect(result.regressions).toMatchObject([{ file, metric: 'lines', key: '1' }])
  })

  it('requires native platform and layer independently of global counters', () => {
    const linux = { platform: 'linux', lane: 'm7-stop', digest: 'a', runtime: true }
    const windows = { platform: 'win32', lane: 'vitest', digest: 'b', runtime: false }
    expect(executionMatrix([linux, windows], [{ platform: 'win32', lane: 'm7-stop' }])[0]?.verdict).toBe('INCOMPLETE')
    const obligation = { id: 'native', platforms: ['win32'], lane: 'm7-stop', quantifier: 'PLATFORM_SPECIFIC' }
    expect(evaluateObligations([linux, windows], [obligation])[0]?.verdict).toBe('INCOMPLETE')
    expect(evaluateObligations([{ ...windows, lane: 'm7-stop' }], [obligation])[0]?.verdict).toBe('FAIL')
    expect(evaluateObligations([{ ...linux, platform: 'win32' }], [obligation])[0]?.verdict).toBe('PASS')
  })

  it('grades exact changes, native obligations and historical status independently', () => {
    const pass = { verdict: 'PASS' }
    const fail = { verdict: 'FAIL' }
    const incomplete = { verdict: 'INCOMPLETE' }
    const clean = { verdict: 'CLEAN', totals: { statements: { total: 2, covered: 2 } } }
    expect(changedCodeIsExact(clean)).toBe(true)
    expect(changedCodeIsExact({ ...clean, totals: { statements: { total: 2, covered: 1 } } })).toBe(false)
    expect(changedCodeIsExact({ ...clean, verdict: 'UNCOVERED' })).toBe(false)
    const inputs = {
      matrix: [pass], obligations: [pass], changed: { incremental: { exact: true }, cumulative: { exact: true } },
      history: { verdict: 'PASS', coverageGate: { recorded: { exactHistoricalMappings: 11 } } },
    }
    expect(gradeEvidenceSet(inputs)).toMatchObject({ verdict: 'PASS', eligibility: 'ELIGIBLE' })
    expect(gradeEvidenceSet({ ...inputs, matrix: [incomplete] })).toMatchObject({ verdict: 'INCOMPLETE', eligibility: 'INCOMPLETE' })
    expect(gradeEvidenceSet({ ...inputs, obligations: [fail] })).toMatchObject({ verdict: 'FAIL', gates: { platformObligations: 'FAIL' } })
    expect(gradeEvidenceSet({ ...inputs, obligations: [incomplete] })).toMatchObject({ verdict: 'FAIL', gates: { platformObligations: 'INCOMPLETE' } })
    expect(gradeEvidenceSet({ ...inputs, history: { ...inputs.history, verdict: 'REGRESSION-FAIL' } })).toMatchObject({ verdict: 'FAIL', gates: { historical: 'FAIL' } })
    expect(gradeEvidenceSet({ ...inputs, changed: { ...inputs.changed, cumulative: { exact: false } } })).toMatchObject({ verdict: 'FAIL', gates: { changedCode: 'FAIL' } })
  })

  it('refuses unauthorized skips and failed assertions', () => {
    const results = (title: string, status: string) => {
      writeFileSync(join(dir, 'vitest-results.json'), JSON.stringify({ testResults: [{
        name: '/checkout/tests/compat.spec.ts', assertionResults: [{ title, status }],
      }] }))
    }
    results('is a candidate the warn mode deliberately let through', 'skipped')
    expect(testResults(dir, '/checkout', 'darwin')).toHaveLength(1)
    results('unapproved', 'skipped')
    expect(() => testResults(dir, '/checkout', 'darwin')).toThrow(/unapproved test outcome/)
    results('real assertion', 'failed')
    expect(() => testResults(dir, '/checkout', 'darwin')).toThrow(/unapproved test outcome/)
  })

  it('publishes eligible evaluations atomically and verifies every sealed report', () => {
    const output = join(dir, 'formal')
    const result = {
      manifest: { eligibility: 'INCOMPLETE', verdict: 'INCOMPLETE' }, coverage: {}, summary: {},
      history: { verdict: 'REGRESSION-FAIL', coverageGate: { recorded: { regressions: 1 } }, coverage: { unverified: [] } }, changed: {},
    }
    expect(() => publishEvidenceSet(output, result)).toThrow(/matrix is incomplete/)
    expect(existsSync(output)).toBe(false)
    result.manifest = { eligibility: 'ELIGIBLE', verdict: 'FAIL' }
    const sealed = publishEvidenceSet(output, result)
    expect(verifyEvidenceSet(output, result)).toEqual(sealed)
    expect(() => publishEvidenceSet(output, result)).toThrow(/already exists/)
    const report = join(output, 'coverage-final.json')
    const original = readFileSync(report)
    writeFileSync(report, '{ "tampered": true }')
    expect(() => verifyEvidenceSet(output, result)).toThrow(/output digest mismatch/)
    writeFileSync(report, original)
    writeFileSync(join(output, 'formal-evidence-set.json'), JSON.stringify({ ...sealed, verdict: 'PASS' }))
    expect(() => verifyEvidenceSet(output, result)).toThrow(/seal mismatch/)
  })
})
