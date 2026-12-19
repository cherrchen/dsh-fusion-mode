import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertValidBaseline, buildCandidateBaseline, diffBaselines, main, normalizeCoverageKey, renderBaselineDiff, validateBaseline,
  validateFileCoverage,
} from '../../scripts/coverage/baseline.mjs'

const temporary: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

const span = (line: number) => ({ start: { line, column: 0 }, end: { line, column: 1 } })

/** One valid Istanbul entry. */
function entry() {
  return {
    path: 'src/a.ts',
    statementMap: { 0: span(1) }, s: { 0: 1 },
    branchMap: {}, b: {},
    fnMap: { 0: { name: 'f', decl: span(1), loc: span(1), line: 1 } }, f: { 0: 1 },
  }
}

/** One provider summary entry matching the entry above. */
function summary() {
  return {
    statements: { covered: 1, total: 1, skipped: 0 }, branches: { covered: 0, total: 0, skipped: 0 },
    functions: { covered: 1, total: 1, skipped: 0 }, lines: { covered: 1, total: 1, skipped: 0 },
  }
}

/** A structurally valid sealed run manifest. */
function sealed(overrides: Record<string, unknown> = {}) {
  return {
    manifestVersion: 1,
    status: 'sealed',
    runId: 'run-1',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:01:00.000Z',
    execution: { formalBaselineEligibility: 'PASS', testExecutionGate: 'PASS', testSuiteCompleteness: 'PASS', coverageEvidenceIntegrity: 'PASS', plan: { kind: 'full-suite' } },
    identity: { coverageSourceFingerprint: 'f', tool: {}, fileCounts: {} },
    reports: { 'coverage-final.json': {}, 'coverage-summary.json': {} },
    ...overrides,
  }
}

/** A scratch checkout with one source file. */
function checkout(): { root: string, coverage: Record<string, unknown>, providerFiles: Map<string, unknown>, scope: Record<string, unknown> } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-cli-')))
  temporary.push(root)
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\n')
  return {
    root,
    coverage: { [join(root, 'src/a.ts')]: entry() },
    providerFiles: new Map([['src/a.ts', summary()]]),
    scope: { domains: [{ id: 'product', label: 'Product', included: ['src/a.ts'], excluded: [] }] },
  }
}

/** A structurally valid candidate baseline. */
function candidate(overrides: Record<string, unknown> = {}) {
  const metric = { covered: 1, total: 1 }
  const base = {
    baselineVersion: 2,
    kind: 'candidate',
    diagnosticOnly: false,
    testExecutionGate: 'PASS',
    formalBaselineEligibility: 'PASS',
    measurementContext: {
      runId: 'run-1', startedAt: 's', finishedAt: 'f',
      execution: { formalBaselineEligibility: 'PASS' }, environment: {}, identity: { coverageSourceFingerprint: 'f' },
    },
    domains: {
      product: {
        label: 'Product', fileCount: 1, measuredFileCount: 1, notMeasured: [], excluded: [],
        totals: { statements: metric, branches: metric, functions: metric, lines: metric },
        files: {
          'src/a.ts': {
            file: 'src/a.ts', sourceSha256: 'a'.repeat(64),
            totals: { statements: metric, branches: metric, functions: metric, lines: metric },
            objects: { covered: { statements: ['1:0:1:1'], branches: [], functions: [], lines: ['1'] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' } },
          },
        },
      },
    },
    ...overrides,
  }
  return base
}

describe('candidate baseline derivation refusals', () => {
  it('refuses missing, unsupported, unsealed and ineligible manifests', () => {
    const { root, scope, coverage, providerFiles } = checkout()
    const build = (manifest: unknown) => buildCandidateBaseline({ manifest: manifest as never, scope: scope as never, coverage, providerFiles: providerFiles as never, repoRoot: root })
    expect(() => build(null)).toThrow(expect.objectContaining({ code: 'run-manifest-missing' }))
    expect(() => build('manifest')).toThrow(expect.objectContaining({ code: 'run-manifest-missing' }))
    expect(() => build(sealed({ manifestVersion: 2 }))).toThrow(expect.objectContaining({ code: 'run-manifest-version' }))
    expect(() => build(sealed({ status: 'started' }))).toThrow(expect.objectContaining({ code: 'run-not-sealed' }))
    expect(() => build(sealed({ execution: { formalBaselineEligibility: 'FAIL' } }))).toThrow(expect.objectContaining({ code: 'not-formal-run' }))
    const diagnostic = buildCandidateBaseline({
      manifest: sealed({ execution: { formalBaselineEligibility: 'FAIL' } }) as never,
      scope: scope as never, coverage, providerFiles: providerFiles as never, repoRoot: root, allowDiagnostic: true,
    })
    expect(diagnostic.diagnosticOnly).toBe(true)
    const missingExecution = buildCandidateBaseline({
      manifest: sealed({ execution: undefined }) as never,
      scope: scope as never, coverage, providerFiles: providerFiles as never, repoRoot: root, allowDiagnostic: true,
    })
    expect(missingExecution.formalBaselineEligibility).toBe('NOT_RUN')
    expect(missingExecution.diagnosticOnly).toBe(true)
    expect(() => build(sealed({ identity: null }))).toThrow(expect.objectContaining({ code: 'run-identity-missing' }))
    expect(() => build(sealed({ reports: {} }))).toThrow(expect.objectContaining({ code: 'report-digest-missing' }))
  })

  it('refuses an invalid report, inconsistent summaries and unmeasured or missing files', () => {
    const { root, scope, coverage, providerFiles } = checkout()
    const build = (options: Record<string, unknown>) => buildCandidateBaseline({
      manifest: sealed() as never, scope: scope as never, coverage, providerFiles: providerFiles as never, repoRoot: root, ...options,
    } as never)
    expect(() => build({ coverage: { '/outside/a.ts': entry() } })).toThrow(expect.objectContaining({ code: 'invalid-report' }))
    const mismatched = new Map([['src/a.ts', { ...summary(), statements: { covered: 0, total: 1, skipped: 0 } }]])
    expect(() => build({ providerFiles: mismatched })).toThrow(expect.objectContaining({ code: 'invalid-report' }))

    const missingFileScope = { domains: [{ id: 'product', label: 'Product', included: ['src/absent.ts'], excluded: [] }] }
    const missingCoverage = { [`${root}/src/absent.ts`]: { ...entry(), path: 'src/absent.ts' } }
    expect(() => build({
      scope: missingFileScope,
      coverage: missingCoverage,
      providerFiles: new Map([['src/absent.ts', summary()]]),
    })).toThrow(expect.objectContaining({ code: 'invalid-scope-measurement' }))

    const notMeasuredScope = { domains: [{ id: 'product', label: 'Product', included: ['src/a.ts', 'src/other.ts'], excluded: [] }] }
    expect(() => build({ scope: notMeasuredScope })).toThrow(expect.objectContaining({ code: 'invalid-scope-measurement' }))
  })
})

describe('baseline validation and acceptance refusals', () => {
  it('validates context identity, fingerprints and assertValidBaseline', () => {
    const identityNull = candidate()
    identityNull.measurementContext = { ...identityNull.measurementContext, identity: null }
    expect(validateBaseline(identityNull)).toContainEqual(expect.objectContaining({ code: 'measurement-identity-missing' }))
    const badCounter = candidate()
    badCounter.domains.product.files['src/a.ts']!.objects = { covered: { statements: ['1:0:1:1'], branches: [], functions: [], lines: ['1'] }, fingerprints: { statements: 'h', branches: 'h', functions: 'h' }, totals: {} }
    expect(validateBaseline(badCounter)).toEqual([])
    const branchCounter = {
      ...entry(),
      branchMap: { 0: { type: 'if', line: 1, loc: span(1), locations: [span(1), span(1)] } },
      b: { 0: 5 },
    }
    expect(validateFileCoverage('a.ts', branchCounter)).toContainEqual(expect.objectContaining({ code: 'incomplete-branch-counts', actual: null }))
    const fingerprints = candidate()
    fingerprints.domains.product.files['src/a.ts']!.objects.fingerprints = { statements: 1, branches: 'h', functions: 'h' }
    expect(validateBaseline(fingerprints)).toContainEqual(expect.objectContaining({ code: 'baseline-file-fingerprints-invalid' }))
    expect(() => assertValidBaseline({})).toThrow(expect.objectContaining({ code: 'baseline-invalid' }))
    const repo = (process.platform === 'win32' ? 'C:\\repo' : '/repo') + sep
    expect(normalizeCoverageKey(join(repo, 'src', 'a.ts'), repo)).toBe('src/a.ts')
  })

  it('refuses a non-formal candidate on acceptance', async () => {
    const { acceptCandidateBaseline } = await import('../../scripts/coverage/baseline.mjs')
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-accept-')))
    temporary.push(root)
    const path = join(root, 'candidate.json')
    const accepted = join(root, 'accepted.json')
    const nonFormal = candidate({ formalBaselineEligibility: 'FAIL' })
    nonFormal.measurementContext.execution.formalBaselineEligibility = 'FAIL'
    writeFileSync(path, JSON.stringify(nonFormal))
    expect(() => acceptCandidateBaseline({ candidatePath: path, acceptedPath: accepted, reference: 'ref' }))
      .toThrow(expect.objectContaining({ code: 'not-formal-candidate' }))
    // A corrupt existing accepted baseline is simply reported as not replacing
    // any readable run when a deliberate replacement is requested.
    writeFileSync(accepted, '{')
    writeFileSync(path, JSON.stringify(candidate()))
    expect(() => acceptCandidateBaseline({ candidatePath: path, acceptedPath: accepted, reference: 'ref' }))
      .toThrow(expect.objectContaining({ code: 'accepted-baseline-exists' }))
    const replaced = acceptCandidateBaseline({ candidatePath: path, acceptedPath: accepted, reference: 'ref', replace: true })
    expect(replaced.approval.replaces).toEqual({ runId: null, approvedAt: null, reference: null })
  })

  it('diffs a domain present on only one side and renders negative deltas', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-diff-domain-')))
    temporary.push(root)
    const basePath = join(root, 'base.json')
    const candidatePath = join(root, 'candidate.json')
    const base = candidate()
    const next = candidate()
    next.domains = { other: structuredClone(base.domains.product) }
    next.domains.other.label = 'Other'
    delete next.domains.other.files['src/a.ts']
    next.domains.other.fileCount = 0
    next.domains.other.measuredFileCount = 0
    writeFileSync(basePath, JSON.stringify(base))
    writeFileSync(candidatePath, JSON.stringify(next))
    const diff = diffBaselines(basePath, candidatePath)
    expect(diff.domains.other).toMatchObject({ filesAdded: [], filesRemoved: [] })
    expect(diff.domains.product).toMatchObject({ filesRemoved: ['src/a.ts'] })
    expect(diff.summary.filesRemoved).toBe(1)
    const removedPath = join(root, 'removed.json')
    const removed = candidate()
    removed.domains.product.files = {}
    removed.domains.product.fileCount = 0
    removed.domains.product.measuredFileCount = 0
    for (const metric of ['statements', 'branches', 'functions', 'lines']) removed.domains.product.totals[metric] = { covered: 0, total: 0 }
    writeFileSync(removedPath, JSON.stringify(removed))
    const removedDiff = diffBaselines(basePath, removedPath)
    expect(removedDiff.summary.filesRemoved).toBe(1)
    const removedText = renderBaselineDiff(removedDiff).join('\n')
    expect(removedText).toContain('total -1')
    expect(removedText).toContain('covered -1')

    const lowerPath = join(root, 'lower.json')
    const lower = candidate()
    for (const metric of ['statements', 'branches', 'functions', 'lines']) {
      lower.domains.product.totals[metric] = { covered: 0, total: 1 }
      lower.domains.product.files['src/a.ts']!.totals[metric] = { covered: 0, total: 1 }
      lower.domains.product.files['src/a.ts']!.objects.covered[metric] = []
    }
    writeFileSync(lowerPath, JSON.stringify(lower))
    const negative = diffBaselines(basePath, lowerPath)
    expect(negative.summary.totals.statements.covered).toBe(-1)
    expect(renderBaselineDiff(negative).join('\n')).toContain('covered -1')
  })

  it('diffs an unchanged baseline without file changes', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-diff-same-')))
    temporary.push(root)
    const path = join(root, 'same.json')
    writeFileSync(path, JSON.stringify(candidate()))
    const diff = diffBaselines(path, path)
    expect(diff.summary).toMatchObject({ filesAdded: 0, filesRemoved: 0, objectsLost: 0, objectsGained: 0 })
    expect(diff.domains.product.fileChanges).toEqual([])
  })
})

describe('baseline command line', () => {
  it('prints usage and refuses an unknown command', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(main([])).toBe(1)
      expect(String(log.mock.calls[0]?.[0])).toContain('usage: node scripts/coverage/baseline.mjs')
      expect(main(['--help'])).toBe(0)
      expect(main(['bogus'])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('unknown baseline command')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('diffs and accepts with explicit temporary paths', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-main-')))
    temporary.push(root)
    const base = join(root, 'base.json')
    const candidatePath = join(root, 'candidate.json')
    const acceptedPath = join(root, 'accepted.json')
    writeFileSync(base, JSON.stringify(candidate()))
    writeFileSync(candidatePath, JSON.stringify(candidate()))
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(main(['diff', '--base', base, '--candidate', candidatePath])).toBe(0)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('baseline diff')
      expect(main(['diff', '--base', base, '--candidate', candidatePath, '--json'])).toBe(0)
      expect(() => JSON.parse(String(log.mock.calls.at(-1)?.[0]))).not.toThrow()

      expect(main(['accept', '--reference', 'M8-E approval', '--candidate', candidatePath, '--accepted', acceptedPath])).toBe(0)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('accepted baseline written')
      expect(main(['accept', '--reference', 'again', '--candidate', candidatePath, '--accepted', acceptedPath, '--replace'])).toBe(0)
      expect(log.mock.calls.map(call => String(call[0])).join('\n')).toContain('replaces:')
      expect(main(['accept', '--reference', 'third', '--candidate', candidatePath, '--accepted', acceptedPath, '--replace', '--json'])).toBe(0)
      const accepted = JSON.parse(String(log.mock.calls.at(-1)?.[0]))
      expect(accepted.approval).toMatchObject({ reference: 'third', approvedBy: 'maintainer' })
      expect(accepted.approval.replaces).toMatchObject({ reference: 'again' })

      expect(main(['accept', '--reference', 'x', '--candidate', join(root, 'absent.json')])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('[baseline-missing]')
      expect(main(['diff', '--base'])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('[argument-value-missing]')
      expect(main(['diff', '--base', '--candidate', candidatePath])).toBe(1)
      // A structurally invalid candidate carries structured detail into the guard.
      const invalidCandidate = join(root, 'invalid-candidate.json')
      writeFileSync(invalidCandidate, JSON.stringify({}))
      expect(main(['accept', '--reference', 'x', '--candidate', invalidCandidate, '--accepted', join(root, 'never.json')])).toBe(1)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('[baseline-invalid]')
      // A candidate without the top-level eligibility field uses the recorded run gate.
      const contextOnly = join(root, 'context-only.json')
      const contextOnlyBaseline = candidate()
      delete contextOnlyBaseline.formalBaselineEligibility
      contextOnlyBaseline.measurementContext.execution.formalBaselineEligibility = 'FAIL'
      writeFileSync(contextOnly, JSON.stringify(contextOnlyBaseline))
      expect(main(['accept', '--reference', 'x', '--candidate', contextOnly, '--accepted', join(root, 'never2.json')])).toBe(1)
      expect(error.mock.calls.map(call => String(call[0])).join('\n')).toContain('not-formal-candidate')

      // Default paths are read-only for diff; accept targets an explicit tmp file.
      expect([0, 1]).toContain(main(['diff']))
      expect([0, 1]).toContain(main(['accept', '--reference', 'default-candidate-probe', '--accepted', join(root, 'default-accepted.json')]))
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('reports a generic non-coded failure through the CLI guard', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'baseline-guard-')))
    temporary.push(root)
    const path = join(root, 'base.json')
    writeFileSync(path, JSON.stringify(candidate()))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementationOnce(() => { throw new Error('synthetic print failure') })
      // eslint-disable-next-line no-throw-literal -- deliberately exercises the non-Error guard arm
      .mockImplementationOnce(() => { throw 'synthetic string failure' })
    try {
      expect(main(['diff', '--base', path, '--candidate', path])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('[baseline-error]')
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('synthetic print failure')
      expect(main(['diff', '--base', path, '--candidate', path])).toBe(1)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('synthetic string failure')
    } finally {
      error.mockRestore()
      log.mockRestore()
    }
  })

  it('runs the module guard in-process', async () => {
    const modulePath = new URL('../../scripts/coverage/baseline.mjs', import.meta.url)
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, fileURLToPath(modulePath), '--help']
      vi.resetModules()
      await import('../../scripts/coverage/baseline.mjs')
      expect(process.exitCode).toBe(0)
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      log.mockRestore()
    }
  })
})
