import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_POLICY_ID, LANE_KINDS, POLICY_IDS, POLICY_SCHEMA_VERSION, evaluateObligations, laneAllowed, laneDeclaration,
  loadPolicy, loadPolicySync, policyDigest, requiredLanesFor, validatePolicy,
} from '../../scripts/coverage/policy.mjs'
import {
  ACCEPTED_BASELINE_SHA, CHANGED_BASES, MATRIX, OBLIGATIONS, PLATFORMS, SKIPS,
} from '../../scripts/coverage/federated-policy.mjs'
import m8d from '../../scripts/coverage/policies/m8-d.mjs'

const temporary: string[] = []

/** Create an isolated scratch directory removed after the test. */
function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** Minimal valid policy descriptor used as the mutation base. */
function descriptor() {
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    id: 'test-policy',
    label: 'Test policy',
    baseline: { acceptedSha: 'a'.repeat(64), changedBases: { incremental: 'abcdef0' } },
    platforms: ['darwin'],
    lanes: { vitest: { kind: 'sealed-run' }, build: { kind: 'node-command' } },
    allowedLaneKinds: ['sealed-run', 'node-command'],
    requiredLanes: ['vitest'],
    matrix: [{ platform: 'darwin', lane: 'vitest' }],
    skips: [],
    obligations: [{ id: 'OBL-1', platforms: ['darwin'], lane: 'vitest', quantifier: 'PLATFORM_ALL' }],
    completion: { required: true, metrics: ['statements', 'branches', 'functions', 'lines'], zeroDenominator: 'domain' },
  }
}

describe('coverage policy descriptors', () => {
  it('keeps the archived M8-D policy as the default and preserves its exported constants', () => {
    const policy = loadPolicySync()
    expect(policy.id).toBe(DEFAULT_POLICY_ID)
    expect(policy.id).toBe('m8-d')
    expect(POLICY_IDS).toEqual(['m8-d', 'm8-e'])
    expect(ACCEPTED_BASELINE_SHA).toBe(policy.baseline.acceptedSha)
    expect(CHANGED_BASES).toEqual(policy.baseline.changedBases)
    expect(PLATFORMS).toEqual(policy.platforms)
    expect(MATRIX).toHaveLength(9)
    expect(OBLIGATIONS).toHaveLength(7)
    expect(SKIPS).toHaveLength(6)
    expect(policy.completion.required).toBe(false)
    expect(policy.allowedLaneKinds).toEqual(['sealed-run', 'node-scenario'])
  })

  it('declares the M8-E policy independently of M8-D lane constants', () => {
    const policy = loadPolicySync({ spec: 'm8-e' })
    expect(policy.id).toBe('m8-e')
    expect(policy.completion.required).toBe(true)
    expect(policy.allowedLaneKinds).toEqual(['sealed-run', 'node-scenario', 'node-command'])
    expect(policy.matrix).toEqual([
      { platform: 'darwin', lane: 'vitest' },
      { platform: 'linux', lane: 'vitest' },
      { platform: 'win32', lane: 'vitest' },
    ])
    expect(policy.requiredLanes).toEqual(['vitest'])
    expect(policy.obligations).toHaveLength(7)
    expect(policy.lanes['node-command']).toEqual({ kind: 'node-command' })
    expect(laneAllowed(policy, 'node-command')).toBe(true)
    expect(laneAllowed(loadPolicySync({ spec: 'm8-d' }), 'node-command')).toBe(false)
  })

  it('validates packaged and inline descriptors without mutating them', () => {
    expect(validatePolicy(m8d).id).toBe('m8-d')
    const policy = validatePolicy(descriptor())
    expect(LANE_KINDS).toContain(policy.lanes.build.kind)
    expect(laneDeclaration(policy, 'build')).toEqual({ kind: 'node-command' })
    expect(laneDeclaration(policy, 'unknown')).toBeNull()
    expect(requiredLanesFor(policy, 'darwin')).toEqual(['vitest'])
    expect(() => requiredLanesFor(policy, 'freebsd')).toThrow(/unknown policy platform/)
    const implicit = { ...descriptor() }
    delete implicit.allowedLaneKinds
    expect(laneAllowed(validatePolicy(implicit), 'node-command')).toBe(true)
    expect(laneAllowed(validatePolicy(implicit), 'sealed-run')).toBe(true)
    const minimal = { ...descriptor() }
    delete minimal.obligations
    delete minimal.baseline
    expect(validatePolicy(minimal).obligations).toBeUndefined()
  })

  it('refuses every structurally invalid descriptor before it can grade evidence', () => {
    const cases: [string, (value: Record<string, unknown>) => void, RegExp][] = [
      ['schema version', value => { value.schemaVersion = 1 }, /schemaVersion/],
      ['id', value => { value.id = '' }, /id must be a non-empty string/],
      ['empty platforms', value => { value.platforms = [] }, /platforms must be/],
      ['duplicate platform', value => { value.platforms = ['darwin', 'darwin'] }, /platforms must be unique/],
      ['non-string platform', value => { value.platforms = ['darwin', 7] }, /every platform/],
      ['empty lanes', value => { value.lanes = {} }, /lanes must be/],
      ['lane token', value => { value.lanes = { Vitest: { kind: 'sealed-run' } } }, /lane name/],
      ['lane kind', value => { value.lanes = { vitest: { kind: 'browser' } } }, /must declare one of/],
      ['allowed kinds', value => { value.allowedLaneKinds = ['browser'] }, /unknown allowed lane kind/],
      ['empty allowed kinds', value => { value.allowedLaneKinds = [] }, /allowedLaneKinds must be a non-empty array/],
      ['kind not allowed', value => { value.allowedLaneKinds = ['sealed-run'] }, /declared but not allowed/],
      ['required lane', value => { value.requiredLanes = ['missing'] }, /required lane is not declared/],
      ['required lanes type', value => { value.requiredLanes = 'vitest' }, /requiredLanes must be an array/],
      ['matrix type', value => { value.matrix = {} }, /matrix must be an array/],
      ['matrix row', value => { value.matrix = ['vitest'] }, /every matrix row/],
      ['matrix platform', value => { value.matrix = [{ platform: 'linux', lane: 'vitest' }] }, /matrix platform is not declared/],
      ['matrix lane', value => { value.matrix = [{ platform: 'darwin', lane: 'absent' }] }, /matrix lane is not declared/],
      ['duplicate matrix', value => { value.matrix = [{ platform: 'darwin', lane: 'vitest' }, { platform: 'darwin', lane: 'vitest' }] }, /duplicate matrix row/],
      ['skips type', value => { value.skips = 'none' }, /skips must be an array/],
      ['obligation id', value => { value.obligations = [{}] }, /obligation needs an id/],
      ['obligation platforms', value => { value.obligations = [{ id: 'X', platforms: [], lane: 'vitest' }] }, /needs platforms/],
      ['obligation platform', value => { value.obligations = [{ id: 'X', platforms: ['linux'], lane: 'vitest' }] }, /undeclared platform/],
      ['obligation lane', value => { value.obligations = [{ id: 'X', platforms: ['darwin'], lane: 'nope' }] }, /undeclared lane/],
      ['obligation quantifier', value => { value.obligations = [{ id: 'X', platforms: ['darwin'], lane: 'vitest', quantifier: 'SOME' }] }, /unknown quantifier/],
      ['completion missing', value => { value.completion = null }, /completion must be an object/],
      ['completion required', value => { value.completion = { required: 'yes', metrics: ['statements'], zeroDenominator: 'domain' } }, /completion.required must be boolean/],
      ['completion metrics', value => { value.completion = { required: true, metrics: [], zeroDenominator: 'domain' } }, /completion.metrics must be/],
      ['completion metric name', value => { value.completion = { required: true, metrics: ['statements', 'props'], zeroDenominator: 'domain' } }, /unknown completion metric/],
      ['completion denominator', value => { value.completion = { required: true, metrics: ['statements'], zeroDenominator: 'partial' } }, /zeroDenominator/],
      ['baseline type', value => { value.baseline = 'x' }, /baseline must be an object/],
      ['baseline sha', value => { value.baseline = { acceptedSha: 'short', changedBases: {} } }, /acceptedSha/],
      ['baseline bases', value => { value.baseline = { acceptedSha: 'a'.repeat(64), changedBases: [] } }, /changedBases must be an object/],
      ['baseline revision', value => { value.baseline = { acceptedSha: 'a'.repeat(64), changedBases: { incremental: 'zzz' } } }, /must be a revision/],
    ]
    for (const [label, mutate, pattern] of cases) {
      const value = descriptor() as Record<string, unknown>
      mutate(value)
      expect(() => validatePolicy(value), label).toThrow(pattern)
    }
    expect(() => validatePolicy([])).toThrow(/must be an object/)
  })

  it('loads JSON and module descriptors from paths and refuses unknown or unreadable specs', async () => {
    const directory = scratch('policy-load-')
    const jsonPath = join(directory, 'policy.json')
    writeFileSync(jsonPath, JSON.stringify({ ...descriptor(), nameUnused: true }))
    expect(loadPolicySync({ spec: jsonPath }).id).toBe('test-policy')
    expect((await loadPolicy({ spec: jsonPath })).id).toBe('test-policy')
    expect(loadPolicySync({ spec: descriptor() }).id).toBe('test-policy')
    expect((await loadPolicy({ spec: descriptor() })).id).toBe('test-policy')
    await expect(loadPolicy({ spec: 42 as unknown as string })).rejects.toThrow(/a policy spec must be/)

    const modulePath = join(directory, 'policy.mjs')
    writeFileSync(modulePath, 'export default ' + JSON.stringify(descriptor()) + '\n')
    expect((await loadPolicy({ spec: modulePath })).id).toBe('test-policy')
    writeFileSync(join(directory, 'relative.mjs'), 'export default ' + JSON.stringify(descriptor()) + '\n')
    expect((await loadPolicy({ spec: 'relative.mjs', repoRoot: directory })).id).toBe('test-policy')
    expect(() => loadPolicySync({ spec: modulePath })).toThrow(/synchronous consumer accepts/)
    expect(() => loadPolicySync({ spec: join(directory, 'absent.json') })).toThrow(/no policy descriptor/)
    await expect(loadPolicy({ spec: join(directory, 'absent.mjs') })).rejects.toThrow(/no policy descriptor/)
    expect(() => loadPolicySync({ spec: '' })).toThrow(/a policy spec must be/)
    expect(() => loadPolicySync({ spec: 42 as unknown as string })).toThrow(/a policy spec must be/)
    writeFileSync(join(directory, 'relative.json'), JSON.stringify(descriptor()))
    expect(loadPolicySync({ spec: 'relative.json', repoRoot: directory }).id).toBe('test-policy')
    expect((await loadPolicy({ spec: 'relative.json', repoRoot: directory })).id).toBe('test-policy')
  })

  it('refuses a JSON descriptor that is not JSON', () => {
    const directory = scratch('policy-json-')
    const path = join(directory, 'broken.json')
    writeFileSync(path, '{')
    expect(() => loadPolicySync({ spec: path })).toThrow(/cannot read the policy descriptor/)
  })

  it('derives a stable digest per policy', () => {
    const first = loadPolicySync({ spec: 'm8-e' })
    const second = loadPolicySync({ spec: 'm8-e' })
    expect(policyDigest(first)).toBe(policyDigest(second))
    expect(policyDigest(first)).not.toBe(policyDigest(loadPolicySync({ spec: 'm8-d' })))
    expect(policyDigest(first)).toMatch(/^[a-f0-9]{64}$/)
    const changed = { ...first, requiredLanes: [] }
    expect(policyDigest(changed)).not.toBe(policyDigest(first))
  })
})

describe('policy obligation evaluation', () => {
  it('satisfies named test, positive source, runtime and exit-zero command criteria', () => {
    const test = { file: 'tests/x.spec.ts', title: 'runs', status: 'passed' }
    const rules = [
      { id: 'TEST', platforms: ['darwin'], lane: 'vitest', quantifier: 'PLATFORM_ALL', test: ['tests/x.spec.ts', 'runs'] },
      { id: 'SOURCE', platforms: ['darwin'], lane: 'vitest', quantifier: 'PLATFORM_ALL', source: 'src/a.ts' },
      { id: 'COMMAND', platforms: ['darwin'], lane: 'build', quantifier: 'PLATFORM_ALL', command: 'pack' },
      { id: 'RUNTIME', platforms: ['darwin'], lane: 'm7-stop', quantifier: 'PLATFORM_ALL' },
      { id: 'GLOBAL', platforms: ['darwin', 'linux'], lane: 'vitest', quantifier: 'GLOBAL', test: ['tests/x.spec.ts', 'runs'] },
    ]
    const inputs = [
      {
        platform: 'darwin', lane: 'vitest', digest: 'a', tests: [test], runtime: false,
        report: new Map([['src/a.ts', { s: { 0: 0, 1: 3 } }]]),
      },
      { platform: 'darwin', lane: 'build', digest: 'b', runtime: true, commands: [{ name: 'pack', exitCode: 0 }, { name: 'build', exitCode: 1 }] },
      { platform: 'darwin', lane: 'm7-stop', digest: 'c', runtime: true },
    ]
    expect(evaluateObligations(inputs, rules)).toEqual([
      { id: 'TEST', verdict: 'PASS', platforms: [{ platform: 'darwin', verdict: 'PASS', evidence: ['a'] }] },
      { id: 'SOURCE', verdict: 'PASS', platforms: [{ platform: 'darwin', verdict: 'PASS', evidence: ['a'] }] },
      { id: 'COMMAND', verdict: 'PASS', platforms: [{ platform: 'darwin', verdict: 'PASS', evidence: ['b'] }] },
      { id: 'RUNTIME', verdict: 'PASS', platforms: [{ platform: 'darwin', verdict: 'PASS', evidence: ['c'] }] },
      {
        id: 'GLOBAL', verdict: 'PASS',
        platforms: [
          { platform: 'darwin', verdict: 'PASS', evidence: ['a'] },
          { platform: 'linux', verdict: 'INCOMPLETE', evidence: [] },
        ],
      },
    ])
  })

  it('records FAIL for an eligible platform without a match and INCOMPLETE when no evidence exists', () => {
    const rule = { id: 'C', platforms: ['darwin', 'linux'], lane: 'build', quantifier: 'PLATFORM_ALL', command: 'pack' }
    const verdict = evaluateObligations([
      { platform: 'darwin', lane: 'build', digest: 'x', runtime: true, commands: [{ name: 'pack', exitCode: 1 }] },
      { platform: 'linux', lane: 'other', digest: 'y' },
    ], [rule])
    expect(evaluateObligations([{ platform: 'darwin', lane: 'build', digest: 'z', runtime: true }], [rule])[0]?.verdict).toBe('FAIL')
    const sourceRule = { id: 'S', platforms: ['darwin'], lane: 'vitest', source: 'src/a.ts' }
    expect(evaluateObligations([{ platform: 'darwin', lane: 'vitest', digest: 'q', report: new Map() }], [sourceRule])[0]?.verdict).toBe('FAIL')
    expect(verdict[0]).toMatchObject({ verdict: 'FAIL', platforms: [{ platform: 'darwin', verdict: 'FAIL' }, { platform: 'linux', verdict: 'INCOMPLETE' }] })
    expect(evaluateObligations([], [rule])[0]).toMatchObject({ verdict: 'INCOMPLETE' })
  })
})
