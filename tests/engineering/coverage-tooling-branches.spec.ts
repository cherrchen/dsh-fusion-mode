import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeHistoricalScope,
  baselineScopeManifestFingerprint,
  baselineScopePolicyFingerprint,
  findBaselineFileEntry,
  main,
  parseArgs,
  renderJson,
  renderVerdict,
  runCheck,
  verifyBaselinePairing,
} from '../../scripts/coverage/check.mjs'
import {
  acceptCandidateBaseline, buildCandidateBaseline, writeCandidateBaseline,
} from '../../scripts/coverage/baseline.mjs'
import { buildReportIdentityFromManifest } from '../../scripts/coverage/collect.mjs'
import { extractCoverageObjects } from '../../scripts/coverage/coverage-objects.mjs'
import * as historicalMapping from '../../scripts/coverage/historical-mapping.mjs'
import {
  classifyTestPlan,
  historicalObjectUniverseFingerprint,
  resolveScopeIdentity,
  scopePolicyFingerprint,
  scopePolicyView,
  sealRun,
  sha256,
  startRun,
} from '../../scripts/coverage/run-manifest.mjs'
import { loadManifest, resolveScope } from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []
const MANIFEST_PATH = 'scripts/coverage/scope.manifest.json'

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
function write(tree: string, relativePath: string, content: string): void {
  const target = join(tree, relativePath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}

function git(tree: string, args: string[]): string {
  return execFileSync('git', args, { cwd: tree, encoding: 'utf8' }).trim()
}

const TRANSFORMATION = {
  provider: 'v8',
  providerVersion: '4.1.12',
  transformation: 'vite-ts-instrument',
  sourceMaps: true,
  includeUnloadedFiles: true,
  mappingContract: 'vite-ts-instrument/source-map',
}

/** One valid transformation contract identity block. */
function contract(): Record<string, unknown> {
  return { ...TRANSFORMATION, tool: '@vitest/coverage-v8' }
}

function span(startLine: number, endLine = startLine, startColumn = 0, endColumn = 10) {
  return { start: { line: startLine, column: startColumn }, end: { line: endLine, column: endColumn } }
}

interface CoverageSpec {
  statements?: Array<{ span: ReturnType<typeof span>, count: number }>
  branches?: Array<{ line: number, type?: string, locations: Array<{ span: ReturnType<typeof span>, count: number }> }>
}

/** Build one synthetic Istanbul file entry. */
function fileCoverage(spec: CoverageSpec = {}) {
  const statementMap: Record<string, unknown> = {}
  const s: Record<string, number> = {}
  for (const [index, statement] of (spec.statements ?? []).entries()) {
    statementMap[String(index)] = statement.span
    s[String(index)] = statement.count
  }
  const branchMap: Record<string, unknown> = {}
  const b: Record<string, number[]> = {}
  for (const [index, branch] of (spec.branches ?? []).entries()) {
    branchMap[String(index)] = { line: branch.line, type: branch.type ?? 'binary-expr', locations: branch.locations.map(location => location.span) }
    b[String(index)] = branch.locations.map(location => location.count)
  }
  return { path: 'synthetic', statementMap, s, branchMap, b, fnMap: {}, f: {} }
}

/** Derive a provider summary entry from one synthetic file entry. */
function summaryOf(entry: ReturnType<typeof fileCoverage>) {
  const statementIds = Object.keys(entry.statementMap)
  const branchIds = Object.keys(entry.branchMap)
  const lines = new Map<number, number>()
  for (const id of statementIds) {
    const line = (entry.statementMap[id] as ReturnType<typeof span>).start.line
    lines.set(line, Math.max(lines.get(line) ?? 0, entry.s[id] ?? 0))
  }
  let branchCovered = 0
  let branchTotal = 0
  for (const id of branchIds) {
    const branch = entry.branchMap[id] as { locations: unknown[] }
    const counts = entry.b[id] ?? []
    branchTotal += branch.locations.length
    branchCovered += counts.filter(count => count > 0).length
  }
  return {
    statements: { covered: statementIds.filter(id => (entry.s[id] ?? 0) > 0).length, total: statementIds.length, skipped: 0 },
    branches: { covered: branchCovered, total: branchTotal, skipped: 0 },
    functions: { covered: 0, total: 0, skipped: 0 },
    lines: { covered: [...lines.values()].filter(count => count > 0).length, total: lines.size, skipped: 0 },
  }
}

const COUNTS = { testFiles: 1, testSuites: 1, total: 4, passed: 4, failed: 0, skipped: 0, todo: 0, success: true }

const SCOPE_MANIFEST = {
  manifestVersion: 2,
  description: 'synthetic tooling branch scope',
  domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
  outOfLanguageScope: [],
  nonSourceContent: [],
  ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore', 'c8 ignore'] },
}

/** Create one scratch coverage target with a committed base revision. */
function createTree(source: string, options: { manifest?: Record<string, unknown>, git?: boolean } = {}): { tree: string, base: string | null } {
  const tree = scratch('coverage-tooling-branches-')
  write(tree, MANIFEST_PATH, JSON.stringify(options.manifest ?? SCOPE_MANIFEST, null, 2))
  write(tree, '.gitignore', '/coverage/\n')
  write(tree, 'src/a.ts', source)
  if (options.git === false) return { tree, base: null }
  git(tree, ['init', '-q', '-b', 'main'])
  git(tree, ['config', 'user.email', 'branches@example.com'])
  git(tree, ['config', 'user.name', 'Branches Test'])
  git(tree, ['add', '-A'])
  git(tree, ['commit', '-q', '-m', 'base'])
  return { tree, base: git(tree, ['rev-parse', 'HEAD']) }
}

/** Open and seal one synthetic formal run. */
function sealTreeRun(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>) {
  const plan = classifyTestPlan([])
  startRun({ repoRoot: tree, reportDir: 'coverage', command: 'synthetic vitest', argv: ['run', '--coverage'], plan })
  const reportDir = join(tree, 'coverage')
  mkdirSync(reportDir, { recursive: true })
  const final: Record<string, unknown> = {}
  const summary: Record<string, unknown> = {}
  for (const [file, entry] of Object.entries(files)) {
    final[join(tree, file)] = entry
    summary[join(tree, file)] = summaryOf(entry)
  }
  writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify(final))
  writeFileSync(join(reportDir, 'coverage-summary.json'), JSON.stringify(summary))
  writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify({
    numTotalTestSuites: 1,
    numTotalTests: 4,
    numPassedTests: 4,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    success: true,
    testResults: [{ name: 'synthetic.spec.ts', status: 'passed' }],
  }))
  return sealRun({ repoRoot: tree, reportDir: 'coverage', exitCode: 0, counts: COUNTS, plan })
}

const candidatePath = (tree: string): string => join(tree, 'scripts/coverage/baseline.candidate.json')
const acceptedPath = (tree: string): string => join(tree, 'scripts/coverage/baseline.accepted.json')

/** Seal a baseline run and accept its object-level baseline. */
function acceptBaseline(tree: string, files: Record<string, ReturnType<typeof fileCoverage>>) {
  const manifest = sealTreeRun(tree, files)
  const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
  const coverage = Object.fromEntries(Object.entries(files).map(([file, entry]) => [join(tree, file), entry]))
  const providerFiles = new Map(Object.entries(files).map(([file, entry]) => [file, summaryOf(entry)]))
  const baseline = buildCandidateBaseline({ manifest, scope, coverage, providerFiles, repoRoot: tree, generatedAt: '2026-12-03T00:00:00.000Z' })
  writeCandidateBaseline(baseline, { path: candidatePath(tree) })
  acceptCandidateBaseline({
    candidatePath: candidatePath(tree),
    acceptedPath: acceptedPath(tree),
    reference: 'SYNTHETIC-MAINTAINER-APPROVAL',
    approvedBy: 'maintainer',
    approvedAt: '2026-12-03T00:00:00.000Z',
  })
  return { manifest, baseline }
}

/** Build one baseline-shaped object for direct pairing/validation probes. */
function baselineFixture(overrides: {
  runId?: string
  commit?: string | null
  sourceFingerprint?: string
  scopeManifestFingerprint?: string | null
  scopePolicyFingerprint?: string | null
  files?: Record<string, string>
  covered?: Partial<Record<'statements' | 'branches' | 'functions' | 'lines', string[]>>
  identityExtras?: Record<string, unknown>
  contracts?: Record<string, unknown>
} = {}) {
  const sourceFingerprint = overrides.sourceFingerprint ?? 'base-source'
  const fileEntries: Record<string, unknown> = {}
  const covered = {
    statements: overrides.covered?.statements ?? [],
    branches: overrides.covered?.branches ?? [],
    functions: overrides.covered?.functions ?? [],
    lines: overrides.covered?.lines ?? [],
  }
  for (const [file, digest] of Object.entries(overrides.files ?? {})) fileEntries[file] = { sourceSha256: digest, totals: {}, objects: { covered } }
  const measurementIdentity: Record<string, unknown> = { coverageSourceFingerprint: sourceFingerprint, transformationContract: overrides.contracts ?? contract(), ...overrides.identityExtras }
  if (overrides.scopeManifestFingerprint !== null) measurementIdentity.scopeManifestFingerprint = overrides.scopeManifestFingerprint ?? 'scope-manifest'
  const sourceIdentity: Record<string, unknown> = { coverageSourceFingerprint: sourceFingerprint }
  if (overrides.scopeManifestFingerprint !== null) sourceIdentity.scopeManifestFingerprint = overrides.scopeManifestFingerprint ?? 'scope-manifest'
  if (overrides.scopePolicyFingerprint !== undefined && overrides.scopePolicyFingerprint !== null) sourceIdentity.scopePolicyFingerprint = overrides.scopePolicyFingerprint
  return {
    kind: 'accepted',
    measurementContext: {
      runId: overrides.runId ?? 'base-run',
      git: { commit: overrides.commit === undefined ? null : overrides.commit },
      identity: measurementIdentity,
      execution: { formalBaselineEligibility: 'PASS', testExecutionGate: 'PASS' },
    },
    sourceIdentity,
    domains: { product: { files: fileEntries } },
  }
}

describe('coverage tooling changed-branch coverage', () => {
  it('rejects the retired historical-exception CLI option', () => {
    expect(() => parseArgs(['--historical-exceptions=ledger.json'])).toThrow('unknown argument')
  })

  it('canonicalizes a full and an empty scope policy', () => {
    const full = {
      manifestVersion: 2,
      measurement: { provider: 'v8' },
      domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [{ pattern: 'src/x.ts' }, { pattern: 'src/y.ts', reason: 'generated' }] }],
      outOfLanguageScope: [{ pattern: 'scripts/*.py', language: 'python', reason: 'other language' }, { pattern: 'scripts/*.sh' }],
      nonSourceContent: [{ pattern: 'data/**', reason: 'data' }, { pattern: 'docs/**' }],
      plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/planned/*.ts', reason: 'planned' }, { kind: 'exclude', pattern: 'src/later/*.ts' }],
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }, { file: 'src/b.ts' }], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: {
        executableExtensions: ['.ts'],
        exclusions: [{ id: 'excluded', kind: 'executable', patterns: ['scripts/x.mjs'], plannedPatterns: [], statisticalDomain: { domain: 'engineering', role: 'excluded' }, reason: 'scenario' }, { patterns: ['scripts/y.mjs'] }],
        categories: [{ id: 'product-source', kind: 'executable', patterns: ['src/**'], plannedPatterns: ['src/planned/**'], statisticalDomain: { domain: 'product', role: 'included' }, reason: 'product' }, { patterns: ['data/**'] }],
      },
      outOfScopeRoots: [{ root: 'tests', reason: 'instrument' }],
    }
    const view = scopePolicyView(full as never)
    expect(view.domains[0].excludes).toEqual([{ pattern: 'src/x.ts', reason: null }, { pattern: 'src/y.ts', reason: 'generated' }])
    expect(view.outOfLanguageScope[0]).toEqual({ pattern: 'scripts/*.py', language: 'python', reason: 'other language' })
    expect(view.wholeRepositoryAudit.categories[0]).toMatchObject({ id: 'product-source', kind: 'executable', statisticalDomain: { domain: 'product', role: 'included' } })
    expect(view.wholeRepositoryAudit.categories[1]).toMatchObject({ id: null, kind: null, patterns: ['data/**'], plannedPatterns: [], statisticalDomain: null, reason: null })
    expect(scopePolicyFingerprint(full as never)).toMatch(/^[0-9a-f]{64}$/u)
    expect(scopePolicyFingerprint(full as never)).not.toBe(scopePolicyFingerprint({} as never))

    const empty = scopePolicyView({} as never)
    expect(empty).toMatchObject({ manifestVersion: null, measurement: null, domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [] })
    expect(empty.ignoreDirectivePolicy).toEqual({ approved: [], directivePatterns: [] })
    expect(empty.wholeRepositoryAudit).toEqual({ executableExtensions: [], exclusions: [], categories: [] })
    expect(empty.outOfScopeRoots).toEqual([])
  })

  it('resolves the scope identity from a resolved scope or from the manifest', () => {
    const tree = scratch('scope-identity-branches-')
    write(tree, 'src/a.ts', 'alpha\n')
    const manifest = SCOPE_MANIFEST as never
    const fromManifest = resolveScopeIdentity({ manifest, repoRoot: tree })
    expect(fromManifest.fileCounts.product).toBe(1)
    const provided = resolveScopeIdentity({
      manifest,
      repoRoot: tree,
      scope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [{ file: 'src/b.ts' }] }, { id: 'other', included: [], excluded: [] }], problems: [] } as never,
    })
    expect(provided.fileCounts).toEqual({ product: 1, engineering: 0, coverageSource: 1 })
    expect(provided.domains.other.included).toEqual([])
    const noDomains = resolveScopeIdentity({ manifest, repoRoot: tree, scope: { domains: [], problems: [] } as never })
    expect(noDomains.fileCounts).toEqual({ product: 0, engineering: 0, coverageSource: 0 })
  })

  it('hashes empty, partial and full historical object universes', () => {
    expect(historicalObjectUniverseFingerprint({} as never)).toMatch(/^[0-9a-f]{64}$/u)
    expect(historicalObjectUniverseFingerprint({ domains: { product: { files: { 'src/a.ts': {} } } } } as never)).toMatch(/^[0-9a-f]{64}$/u)
    const full = { domains: { product: { files: { 'src/a.ts': { sourceSha256: 'digest', objects: { covered: { statements: ['1:0:1:10'], branches: [], functions: [], lines: ['1'] } } } } }, engineering: { files: {} } } }
    expect(historicalObjectUniverseFingerprint(full as never)).toBe(historicalObjectUniverseFingerprint(full as never))
    expect(historicalObjectUniverseFingerprint(full as never)).not.toBe(historicalObjectUniverseFingerprint({ domains: {} } as never))
  })

  it('records null scope fingerprints for a legacy baseline identity', () => {
    const { tree } = createTree('alpha\n')
    const entry = fileCoverage({ statements: [{ span: span(1), count: 1 }] })
    const scope = resolveScope({ manifest: loadManifest(join(tree, MANIFEST_PATH)), repoRoot: tree })
    const legacyManifest = {
      manifestVersion: 1,
      runId: 'legacy-run',
      status: 'sealed',
      startedAt: '2026-12-03T00:00:00.000Z',
      finishedAt: '2026-12-03T00:00:01.000Z',
      git: { commit: null },
      identity: {
        coverageSourceFingerprint: 'legacy-source',
        productSourceFingerprint: 'p',
        engineeringSourceFingerprint: 'e',
        testHarnessFingerprint: 't',
        scopeManifestFingerprint: 'scope-manifest',
        coverageConfigurationFingerprint: 'c',
        lockfileFingerprint: 'l',
        transformationContract: contract(),
        fileCounts: { coverageSource: 1 },
      },
      execution: { formalBaselineEligibility: 'PASS', testExecutionGate: 'PASS', testSuiteCompleteness: 'PASS', coverageEvidenceIntegrity: 'PASS', plan: { kind: 'full-suite' } },
      reports: { 'coverage-final.json': { sha256: 'a', bytes: 1 }, 'coverage-summary.json': { sha256: 'b', bytes: 1 } },
    }
    const baseline = buildCandidateBaseline({
      manifest: legacyManifest as never,
      scope,
      coverage: { [join(tree, 'src/a.ts')]: entry },
      providerFiles: new Map([['src/a.ts', summaryOf(entry)]]),
      repoRoot: tree,
      generatedAt: '2026-12-03T00:00:00.000Z',
    })
    expect(baseline.sourceIdentity.scopePolicyFingerprint).toBeNull()
    expect(baseline.sourceIdentity.scopeResolvedFingerprint).toBeNull()
    expect(baseline.scope.scopePolicyFingerprint).toBeNull()
    expect(baseline.scope.scopeResolvedFingerprint).toBeNull()
  })

  it('records null policy fingerprints for a legacy report identity and keeps defined ones', () => {
    const scope = { domains: [{ included: ['src/a.ts'] }] }
    const legacy = buildReportIdentityFromManifest({
      manifest: {
        runId: 'r', manifestVersion: 1, status: 'sealed', finishedAt: 'x', reportDir: 'coverage',
        identity: { coverageSourceFingerprint: 's', scopeManifestFingerprint: 'm' },
        execution: { testExecutionGate: 'PASS' },
      } as never,
      scope: scope as never,
      repoRoot: '/repo',
    })
    expect(legacy.scopePolicyFingerprint).toBeNull()
    expect(legacy.scopeResolvedFingerprint).toBeNull()
    const defined = buildReportIdentityFromManifest({
      manifest: {
        runId: 'r', manifestVersion: 1, status: 'sealed', finishedAt: 'x', reportDir: 'coverage',
        identity: { coverageSourceFingerprint: 's', scopeManifestFingerprint: 'm', scopePolicyFingerprint: 'policy', scopeResolvedFingerprint: 'resolved' },
        execution: { testExecutionGate: 'PASS' },
      } as never,
      scope: scope as never,
      repoRoot: '/repo',
    })
    expect(defined.scopePolicyFingerprint).toBe('policy')
    expect(defined.scopeResolvedFingerprint).toBe('resolved')
  })

  it('reads the recorded scope fingerprints from every legacy location', () => {
    expect(baselineScopeManifestFingerprint({ sourceIdentity: { scopeManifestFingerprint: 'source' } } as never)).toBe('source')
    expect(baselineScopeManifestFingerprint({ measurementContext: { identity: { scopeManifestFingerprint: 'measurement' } } } as never)).toBe('measurement')
    expect(baselineScopeManifestFingerprint({ scope: { scopeManifestFingerprint: 'scope' } } as never)).toBe('scope')
    expect(baselineScopeManifestFingerprint({} as never)).toBeNull()
    expect(baselineScopePolicyFingerprint({ sourceIdentity: { scopePolicyFingerprint: 'source' } } as never)).toBe('source')
    expect(baselineScopePolicyFingerprint({ measurementContext: { identity: { scopePolicyFingerprint: 'measurement' } } } as never)).toBe('measurement')
    expect(baselineScopePolicyFingerprint({ scope: { scopePolicyFingerprint: 'scope' } } as never)).toBe('scope')
    expect(baselineScopePolicyFingerprint({} as never)).toBeNull()
    expect(findBaselineFileEntry({ domains: {} } as never, 'src/a.ts')).toBeNull()
    expect(findBaselineFileEntry({} as never, 'src/a.ts')).toBeNull()
    expect(findBaselineFileEntry({ domains: { product: {} } } as never, 'src/a.ts')).toBeNull()
    expect(findBaselineFileEntry(baselineFixture({ files: { 'src/a.ts': 'digest' } }) as never, 'src/a.ts')).toMatchObject({ entry: { sourceSha256: 'digest' } })
  })
})


describe('historical scope analysis branch coverage', () => {
  it('records a renamed historical file, an excluded file and an out-of-scope file', () => {
    const baseline = {
      domains: {
        product: {
          files: {
            'src/renamed-old.ts': { sourceSha256: 'r', objects: { covered: { statements: [], branches: [], functions: [], lines: [] } } },
            'src/gone.ts': { sourceSha256: 'g', objects: { covered: { statements: [], branches: [], functions: [], lines: [] } } },
            'src/moved-to-excluded.ts': { sourceSha256: 'e', objects: { covered: { statements: [], branches: [], functions: [], lines: [] } } },
          },
        },
      },
    }
    const baselineManifest = {
      domains: [{ id: 'product', roots: ['src'], includes: ['src/**/*.ts', 'src/none/*.ts'], excludes: [] }],
      plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/**/*.ts' }],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
      wholeRepositoryAudit: { categories: [{ id: 'product-source', patterns: ['src/**/*.ts'] }] },
    }
    const currentManifest = {
      domains: [
        { id: 'product', roots: ['src'], includes: ['src/new/**/*.ts', 'src/extra/*.ts'], excludes: [{ pattern: 'src/old.ts', reason: 'legacy' }] },
        { id: 'other', roots: ['other'], includes: [] },
      ],
      outOfLanguageScope: [],
      nonSourceContent: [],
      plannedScopeDeclarations: [{ kind: 'exclude', pattern: 'src/drop/*.ts' }],
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: { categories: [{ id: 'product-source', patterns: ['src/**/*.ts', 'src/extra/*.ts'] }] },
    }
    const currentScope = {
      domains: [
        { id: 'product', included: ['src/new.ts'], excluded: [{ file: 'src/moved-to-excluded.ts' }] },
      ],
      problems: [],
    }
    const sourceChanges = {
      files: new Map([
        ['src/new.ts', { status: 'renamed', basePath: 'src/renamed-old.ts', hunks: [] }],
      ]),
    }
    const analysis = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: baselineManifest as never,
      currentManifest: currentManifest as never,
      currentScope: currentScope as never,
      sourceChanges: sourceChanges as never,
    })
    expect(analysis.historical.provenRenamed).toEqual([{ from: 'src/renamed-old.ts', to: 'src/new.ts' }])
    const codes = analysis.problems.map(problem => problem.code)
    expect(codes).toContain('historical-file-excluded')
    expect(codes).toContain('historical-file-out-of-scope')
    expect(codes).toContain('scope-policy-rule-removed')
    expect(codes).toContain('scope-ignore-policy-expanded')
    expect(codes).toContain('scope-ignore-pattern-removed')
  })

  it('accepts additive include, exclude, planned and audit declarations', () => {
    const baseline = {
      domains: { product: { files: { 'src/a.ts': { sourceSha256: 'a', objects: { covered: { statements: [], branches: [], functions: [], lines: [] } } } } } },
    }
    const baselineManifest = {
      domains: [{ id: 'product', includes: ['src/**/*.ts'] }],
      plannedScopeDeclarations: [{ kind: 'exclude', pattern: 'src/legacy/*.ts' }],
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: { categories: [{ patterns: ['src/**'] }] },
    }
    const currentManifest = {
      domains: [{ id: 'product', includes: ['src/**/*.ts', 'src/extra/*.ts'], excludes: [{ pattern: 'src/generated/*.ts' }] }],
      plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/planned/*.ts' }, { kind: 'exclude', pattern: 'src/later/*.ts' }],
      ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: { categories: [{ patterns: ['src/**', 'src/extra/**'] }, { patterns: ['data/**'] }] },
    }
    const analysis = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: baselineManifest as never,
      currentManifest: currentManifest as never,
      currentScope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [] }], problems: [] } as never,
      sourceChanges: { files: new Map() } as never,
    })
    expect(analysis.problems).toEqual([])
    expect(analysis.notes.map(note => note.code)).toEqual(['scope-policy-additive-change'])
    expect(analysis.policy.additive.includes).toEqual([{ domain: 'product', pattern: 'src/extra/*.ts' }])
    expect(analysis.policy.additive.excludes).toEqual([{ domain: 'product', pattern: 'src/generated/*.ts' }])
    expect(analysis.policy.additive.planned).toEqual(['src/planned/*.ts', 'src/later/*.ts'])
    expect(analysis.policy.additive.audit).toEqual(['src/extra/**', 'data/**'])
  })

  it('handles manifests without domains, policies or patterns', () => {
    const baseline = { domains: {} }
    const analysis = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: {} as never,
      currentManifest: { outOfScopeRoots: [{ root: 'tests', reason: 'instrument' }] } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(analysis.problems).toEqual([])
    expect(analysis.historical.files).toBe(0)
    expect(analysis.notes.map(note => note.code)).toEqual(['scope-policy-additive-change'])

    const noIncludes = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: { domains: [{ id: 'product' }] } as never,
      currentManifest: { domains: [{ id: 'product' }] } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(noIncludes.problems).toEqual([])

    const noBaselineDomains = analyzeHistoricalScope({
      baseline: {} as never,
      baselineManifest: {} as never,
      currentManifest: { outOfScopeRoots: [{ root: 'tests', reason: 'instrument' }] } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(noBaselineDomains.problems).toEqual([])
    expect(noBaselineDomains.notes.map(note => note.code)).toEqual(['scope-policy-additive-change'])
  })
})

describe('baseline pairing branch coverage', () => {
  it('refuses a mapping-contract drift before any Git work', () => {
    const baseline = baselineFixture({ contracts: { ...contract(), mappingContract: 'other' } })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: scratch('pairing-contract-'),
    })
    expect(pairing.mode).toBe('refused')
    expect(pairing.problems.map(problem => problem.code)).toEqual(['mapping-contract-drift'])
  })

  it('reports a baseline with no recorded Git revision', () => {
    const tree = scratch('pairing-no-base-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    const baseline = baselineFixture({ runId: 'run', commit: null, scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toEqual(['baseline-base-unknown'])
  })

  it('reports an unresolvable base revision', () => {
    const tree = scratch('pairing-bad-base-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const baseline = baselineFixture({ runId: 'run', commit: 'f'.repeat(40), scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toEqual(['base-unresolvable'])
  })

  it('reports a baseline that records no scope identity', () => {
    const tree = scratch('pairing-no-scope-identity-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    const baseline = baselineFixture({ runId: 'run', commit: base, scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.mode).toBe('refused')
    expect(pairing.problems.map(problem => problem.code)).toContain('baseline-scope-identity-unproven')
  })

  it('reports an unreadable baseline-revision scope manifest', () => {
    const tree = scratch('pairing-unreadable-manifest-')
    write(tree, MANIFEST_PATH, '{ not json')
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    const invalidBytes = readFileSync(join(tree, MANIFEST_PATH))
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    const baseline = baselineFixture({
      runId: 'run',
      commit: base,
      scopeManifestFingerprint: sha256(invalidBytes),
    })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toContain('baseline-scope-manifest-unreadable')
  })

  it('reports a recorded policy that its revision manifest does not reproduce', () => {
    const tree = scratch('pairing-policy-mismatch-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    const manifestBytes = readFileSync(join(tree, MANIFEST_PATH))
    const baseline = baselineFixture({
      runId: 'run',
      commit: base,
      scopeManifestFingerprint: sha256(manifestBytes),
      scopePolicyFingerprint: '0'.repeat(64),
    })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toContain('baseline-scope-policy-unproven')
  })

  it('reports a missing current manifest path without crashing', () => {
    const tree = scratch('pairing-missing-current-manifest-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    const baseline = baselineFixture({ runId: 'run', commit: base, scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
      scopeManifest: {} as never,
      scopeManifestPath: join(tree, 'missing.json'),
    })
    expect(pairing.mode).toBe('refused')
    expect(pairing.problems.map(problem => problem.code)).toContain('baseline-scope-identity-unproven')
  })
})

describe('check command line and renderer coverage', () => {
  it('renders a scope and exact-mapping aware verdict and the JSON fallback', () => {
    const result = {
      report: null,
      baseline: { display: 'BASELINE = ACCEPTED', runId: 'r', path: 'p' },
      coverageGate: { verdict: 'PASS', recorded: {} },
      identity: { status: 'sealed', runId: 'r', problems: [] },
      testExecutionGate: { status: 'PASS', exitCode: 0, counts: null },
      pairing: {
        mode: 'changed',
        base: 'abc',
        unverifiedFiles: [],
        problems: [],
        scope: {
          policy: { same: false, currentFingerprint: 'policy' },
          historical: { universeFingerprint: 'universe', files: 1, present: 1, provenDeleted: [], provenRenamed: [], missing: [] },
        },
      },
      coverage: { unverified: [], deletedFiles: [], deletedObjects: [], addedFiles: [], regressions: [], anomalies: [] },
      findings: [],
      historicalMappings: [{ file: 'src/a.ts', metric: 'statements', baselineKey: '1:0:1:10', oldKey: '2:0:2:10', targetKey: '3:0:3:10', count: 2 }],
    }
    const lines = renderVerdict(result as never).join('\n')
    expect(lines).toContain('scope policy identity: ADDITIVE CHANGE')
    expect(lines).toContain('historical object universe: files=1')
    expect(lines).toContain('exact historical mappings: 1')
    expect(lines).toContain('src/a.ts statements 1:0:1:10 -> 3:0:3:10 hits=2')
    expect(JSON.parse(renderJson(result as never)).acceptedInvalidHistoricalAnchors).toEqual([])

    const sparse = { ...result, pairing: { ...result.pairing, scope: null }, historicalMappings: [] }
    const sparseLines = renderVerdict(sparse as never).join('\n')
    expect(sparseLines).not.toContain('scope policy identity')
    expect(sparseLines).not.toContain('exact historical mappings')
    expect(JSON.parse(renderJson(sparse as never)).acceptedInvalidHistoricalAnchors).toEqual([])
  })

  it('runs the command line in JSON, plain, parse-error and check-error modes', () => {
    const tree = scratch('check-cli-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const previousExitCode = process.exitCode
    try {
      main(['--json', '--report-dir', 'coverage'], { repoRoot: tree })
      expect(process.exitCode).toBe(3)
      expect(String(log.mock.calls.at(-1)?.[0])).toContain('"verdict": "IDENTITY-FAIL"')

      process.exitCode = undefined
      main([], { repoRoot: tree })
      expect(process.exitCode).toBe(3)
      expect(log.mock.calls.flat().join('\n')).toContain('verdict: IDENTITY-FAIL')

      process.exitCode = undefined
      main(['--base'], { repoRoot: tree })
      expect(process.exitCode).toBe(2)
      expect(error.mock.calls.flat().join('\n')).toContain('coverage check refused')

      process.exitCode = undefined
      main(['--json'], { repoRoot: scratch('check-cli-missing-manifest-'), manifestPath: join(tmpdir(), 'missing-scope-manifest.json') })
      expect(process.exitCode).toBe(2)
      expect(error.mock.calls.flat().join('\n')).toContain('coverage check could not run')
    } finally {
      process.exitCode = previousExitCode
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('ignores the superseded exception ledger', () => {
    const tree = createTree('alpha\nbeta\ngamma\ndelta\nepsilon\nzeta\n').tree
    const files = { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }] }) }
    const { baseline } = acceptBaseline(tree, files)
    write(tree, 'src/a.ts', 'alpha\nbeta\nnew-one\nnew-two\ngamma\ndelta\nepsilon\nzeta\n')
    sealTreeRun(tree, { 'src/a.ts': fileCoverage({ statements: [{ span: span(1), count: 1 }, { span: span(5, 9), count: 1 }] }) })
    const acceptedBytes = readFileSync(acceptedPath(tree))
    const ledger = {
      schemaVersion: 1,
      kind: 'historical-unverified-exceptions',
      decision: 'DEC-B3-15',
      status: 'ACCEPTED',
      baseline: {
        label: 'ACCEPTED',
        path: 'scripts/coverage/baseline.accepted.json',
        sha256: sha256(acceptedBytes),
        runId: baseline.measurementContext.runId,
        baseRevision: baseline.measurementContext.git.commit,
        coverageSourceFingerprint: baseline.sourceIdentity.coverageSourceFingerprint,
        scopeManifestFingerprint: baseline.sourceIdentity.scopeManifestFingerprint,
        historicalObjectUniverseFingerprint: historicalObjectUniverseFingerprint(baseline),
        fileSha256: { 'src/a.ts': baseline.domains.product.files['src/a.ts'].sourceSha256 },
      },
      counts: { exceptions: 1 },
      exceptions: [{ file: 'src/a.ts', metric: 'statements', key: '1:0:1:10', baselineKey: '1:0:1:10', classification: 'control', evidence: 'still covered' }],
    }
    write(tree, 'scripts/coverage/historical-exceptions.json', JSON.stringify(ledger, null, 2))
    const result = runCheck({ repoRoot: tree, manifestPath: join(tree, MANIFEST_PATH) })
    expect(result.verdict).toBe('PASS')
    expect(result.coverageGate.recorded.acceptedInvalidHistoricalAnchors).toBe(0)
    expect(result.historicalMappings).toEqual([])
  })

  it('uses the real provider counts of exact replacements in the sealed verdict', () => {
    const file = 'src/a.ts'
    const { tree, base } = createTree('alpha\nbeta\ngamma\n')
    const { manifest, baseline } = acceptBaseline(tree, {
      [file]: fileCoverage({ statements: [{ span: span(1, 2), count: 1 }] }),
    })
    const source = 'alpha\nbeta\ninserted\ngamma\n'
    write(tree, file, source)
    const current = fileCoverage({ statements: [{ span: span(1, 3), count: 0 }, { span: span(4), count: 1 }] })
    sealTreeRun(tree, { [file]: current })
    const apply = historicalMapping.applyExactHistoricalMappings
    const spy = vi.spyOn(historicalMapping, 'applyExactHistoricalMappings').mockImplementation(input => apply({
      ...input,
      binding: {
        file, base, runId: manifest.runId,
        baselineSha: sha256(readFileSync(acceptedPath(tree))),
        universe: historicalObjectUniverseFingerprint(baseline),
        originalSource: baseline.domains.product.files[file].sourceSha256,
        candidateSource: sha256(source),
        provider: extractCoverageObjects(current).fingerprints,
        objects: [['statements', '1:0:2:10', '1:0:2:10', '1:0:3:10']],
      },
    }))
    try {
      const result = runCheck({ repoRoot: tree, manifestPath: join(tree, MANIFEST_PATH) })
      expect(result.historicalMappings).toMatchObject([{ file, targetKey: '1:0:3:10', count: 0 }])
      expect(result.coverageGate.recorded.regressions).toBe(2)
      expect(result.findings.filter(finding => finding.code === 'object-regression')).toMatchObject([
        { file, metric: 'statements', key: '1:0:3:10' },
        { file, metric: 'lines', key: '1' },
      ])
      expect(result.verdict).toBe('REGRESSION-FAIL')
    } finally {
      spy.mockRestore()
    }
  })
})



describe('coverage tooling remaining branch closure', () => {
  it('analyzes historical scope with partially declared policies', () => {
    const empty = {
      baseline: { domains: { product: { files: { 'src/a.ts': { sourceSha256: 'a', objects: { covered: { statements: [], branches: [], functions: [], lines: [] } } } } } } },
      sourceChanges: null,
    }
    // Current manifest without domains: find() default and every optional
    // policy default are exercised while the policy fingerprints differ.
    const noCurrentDomains = analyzeHistoricalScope({
      baseline: empty.baseline as never,
      baselineManifest: { domains: [{ id: 'product', includes: ['src/a.ts'] }] } as never,
      currentManifest: {} as never,
      currentScope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [] }], problems: [] } as never,
      sourceChanges: empty.sourceChanges as never,
    })
    expect(noCurrentDomains.problems.map(problem => problem.code)).toContain('scope-policy-rule-removed')

    // Current domain without includes/excludes: the optional collection arms.
    const noCurrentRules = analyzeHistoricalScope({
      baseline: empty.baseline as never,
      baselineManifest: { domains: [{ id: 'product', includes: ['src/a.ts'] }] } as never,
      currentManifest: { domains: [{ id: 'product' }] } as never,
      currentScope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [] }], problems: [] } as never,
      sourceChanges: empty.sourceChanges as never,
    })
    expect(noCurrentRules.problems.map(problem => problem.code)).toContain('scope-policy-rule-removed')

    // Baseline domain without includes: the current include list is compared
    // against an empty baseline rule set.
    const noBaselineIncludes = analyzeHistoricalScope({
      baseline: empty.baseline as never,
      baselineManifest: { domains: [{ id: 'product' }] } as never,
      currentManifest: { domains: [{ id: 'product', includes: ['src/extra/*.ts'] }] } as never,
      currentScope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [] }], problems: [] } as never,
      sourceChanges: empty.sourceChanges as never,
    })
    expect(noBaselineIncludes.policy.additive.includes).toEqual([{ domain: 'product', pattern: 'src/extra/*.ts' }])

    // Baseline domain without excludes: the current exclusion is new, and the
    // historical exclusion comparison callback runs at least once.
    const noBaselineExcludes = analyzeHistoricalScope({
      baseline: empty.baseline as never,
      baselineManifest: { domains: [{ id: 'product', includes: [], excludes: [{ pattern: 'src/keep.ts' }] }] } as never,
      currentManifest: { domains: [{ id: 'product', includes: [], excludes: [{ pattern: 'src/generated/*.ts' }] }] } as never,
      currentScope: { domains: [{ id: 'product', included: ['src/a.ts'], excluded: [] }], problems: [] } as never,
      sourceChanges: empty.sourceChanges as never,
    })
    expect(noBaselineExcludes.policy.additive.excludes).toEqual([{ domain: 'product', pattern: 'src/generated/*.ts' }])
  })

  it('analyzes planned declarations, audit patterns and ignore policies precisely', () => {
    const baseline = { domains: {} }
    const planned = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: { domains: [{ id: 'product' }], plannedScopeDeclarations: [{ kind: 'include', pattern: 'src/planned/*.ts' }] } as never,
      currentManifest: {
        domains: [{ id: 'other' }],
        plannedScopeDeclarations: [
          { kind: 'include', domain: 'product', pattern: 'src/planned/*.ts' },
          { kind: 'exclude', pattern: 'src/dropped/*.ts' },
          { kind: 'include', pattern: 'src/other/*.ts' },
        ],
      } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(planned.policy.additive.planned).toEqual(['src/planned/*.ts', 'src/dropped/*.ts', 'src/other/*.ts'])

    const plannedWithoutBaselineRules = analyzeHistoricalScope({
      baseline: { domains: {} } as never,
      baselineManifest: { domains: [{ id: 'product' }] } as never,
      currentManifest: { domains: [{ id: 'other' }], plannedScopeDeclarations: [{ kind: 'include', pattern: 'src/new/*.ts' }] } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(plannedWithoutBaselineRules.policy.additive.planned).toEqual(['src/new/*.ts'])

    const audit = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: { domains: [{ id: 'product' }], wholeRepositoryAudit: { categories: [{ id: 'legacy' }] } } as never,
      currentManifest: {
        domains: [{ id: 'other' }],
        wholeRepositoryAudit: { categories: [{ id: 'legacy', patterns: ['src/legacy/**'] }, { id: 'added', patterns: ['src/added/**'] }, { id: 'patternless' }] },
      } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    expect(audit.policy.additive.audit).toEqual(['src/legacy/**', 'src/added/**'])

    const ignore = analyzeHistoricalScope({
      baseline: baseline as never,
      baselineManifest: {
        domains: [{ id: 'product' }],
        ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'v8 ignore' }], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
      } as never,
      currentManifest: {
        domains: [{ id: 'other' }],
        ignoreDirectivePolicy: { approved: [{ file: 'src/a.ts', directive: 'istanbul ignore' }], directivePatterns: ['v8 ignore'] },
      } as never,
      currentScope: { domains: [], problems: [] } as never,
      sourceChanges: null as never,
    })
    const codes = ignore.problems.map(problem => problem.code)
    expect(codes).toContain('scope-ignore-policy-expanded')
    expect(codes).toContain('scope-ignore-pattern-removed')
  })



  it('canonicalizes audit entries and ignore approvals without optional fields', () => {
    const manifest = {
      domains: [],
      outOfLanguageScope: [],
      nonSourceContent: [],
      plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [{}], directivePatterns: [] },
      wholeRepositoryAudit: { exclusions: [{}], categories: [{ id: 'empty' }] },
    }
    const view = scopePolicyView(manifest as never)
    expect(view.ignoreDirectivePolicy.approved).toEqual([{ file: null, directive: null }])
    expect(view.wholeRepositoryAudit.exclusions[0]).toMatchObject({ id: null, patterns: [], plannedPatterns: [] })
    expect(view.wholeRepositoryAudit.categories[0]).toMatchObject({ id: 'empty', patterns: [] })
    expect(historicalObjectUniverseFingerprint({ domains: { product: {} } } as never)).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('reports git-unavailable when HEAD cannot prove the lineage', () => {
    const tree = scratch('pairing-unborn-head-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    write(tree, 'src/a.ts', 'alpha\n')
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    git(tree, ['checkout', '-q', '--orphan', 'orphan'])
    const baseline = baselineFixture({ runId: 'run', commit: base, scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toEqual(['git-unavailable'])
  })

  it('reports source-diff-unavailable when the worktree diff cannot run', () => {
    const tree = scratch('pairing-corrupt-index-')
    write(tree, MANIFEST_PATH, JSON.stringify(SCOPE_MANIFEST, null, 2))
    write(tree, 'src/a.ts', 'alpha\n')
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'pairing@example.com'])
    git(tree, ['config', 'user.name', 'Pairing Test'])
    git(tree, ['add', '-A'])
    git(tree, ['commit', '-q', '-m', 'base'])
    const base = git(tree, ['rev-parse', 'HEAD'])
    writeFileSync(join(tree, '.git', 'index'), 'corrupt index bytes')
    const baseline = baselineFixture({ runId: 'run', commit: base, scopeManifestFingerprint: null })
    const pairing = verifyBaselinePairing({
      baseline: baseline as never,
      manifest: { identity: { coverageSourceFingerprint: 'candidate', transformationContract: contract() } },
      repoRoot: tree,
    })
    expect(pairing.problems.map(problem => problem.code)).toEqual(['source-diff-unavailable'])
  })

  it('renders an unchanged scope policy as UNCHANGED', () => {
    const result = {
      report: null,
      baseline: null,
      coverageGate: { verdict: 'PASS', recorded: {} },
      identity: { status: 'sealed', runId: 'r', problems: [] },
      testExecutionGate: { status: 'PASS', exitCode: 0, counts: null },
      pairing: {
        mode: 'changed',
        base: 'abc',
        unverifiedFiles: [],
        problems: [],
        scope: {
          policy: { same: true, currentFingerprint: 'policy' },
          historical: { universeFingerprint: 'universe', files: 0, present: 0, provenDeleted: [], provenRenamed: [], missing: [] },
        },
      },
      coverage: { unverified: [], deletedFiles: [], deletedObjects: [], addedFiles: [], regressions: [], anomalies: [] },
      findings: [],
      historicalExceptions: null,
    }
    const lines = renderVerdict(result as never).join('\n')
    expect(lines).toContain('scope policy identity: UNCHANGED')
    expect(lines).toContain('BASELINE = NONE')
  })
})
