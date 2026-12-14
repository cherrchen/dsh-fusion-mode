import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MERGED_REPORT_FILES, buildMergeManifest, loadReportBundle, mergeReportBundles, mergeReportDirectories, parseMergeArgs,
  publishMergedReport,
} from '../../scripts/coverage/merge.mjs'
import {
  acceptCandidateBaseline, diffBaselines, renderBaselineDiff, validateBaseline,
} from '../../scripts/coverage/baseline.mjs'
import { runCollection } from '../../scripts/coverage/collect.mjs'
import { executeRun } from '../../scripts/coverage/run.mjs'

const temporary: string[] = []

/** Create an isolated scratch directory removed after the test. */
function scratch(prefix: string): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** Write one file of the scratch tree. */
function write(root: string, name: string, content: string): void {
  const path = join(root, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })

/** A report identity sidecar accepted by the legacy relative merge path. */
function identity() {
  return {
    sourceFingerprint: 'f'.repeat(64),
    scopeManifestFingerprint: 's'.repeat(64),
    transformationContract: {
      provider: 'v8', providerVersion: '4.1.12', transformation: 'vite-ts-instrument',
      sourceMaps: false, includeUnloadedFiles: false, mappingContract: 'vite-ts-instrument/source-map',
    },
    provider: 'v8', providerVersion: '4.1.12', transformation: 'vite-ts-instrument', mappingContract: 'vite-ts-instrument/source-map',
  }
}

/** One Istanbul file entry with a stable map. */
function entry(count: number) {
  return {
    path: 'src/a.ts',
    statementMap: { 0: span(1, 0) },
    s: { 0: count },
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } },
    f: { 0: count },
    branchMap: {},
    b: {},
  }
}

/** Write one report directory with coverage and identity. */
function reportDirectory(root: string, name: string, count: number): string {
  const directory = join(root, name)
  mkdirSync(directory)
  writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify({ 'src/a.ts': entry(count) }))
  writeFileSync(join(directory, 'report-identity.json'), JSON.stringify(identity()))
  return directory
}

describe('merge publication', () => {
  it('merges two relative report directories and publishes three atomic files', () => {
    const root = scratch('merge-publish-')
    const bundles = [loadReportBundle(reportDirectory(root, 'left', 1)), loadReportBundle(reportDirectory(root, 'right', 2))]
    const merged = mergeReportBundles({ bundles, repoRoot: root })
    expect(merged.coverage['src/a.ts'].s['0']).toBe(3)
    const output = join(root, 'published')
    const publication = publishMergedReport({ merged, outputDir: output, mergedAt: '2026-01-01T00:00:00.000Z' })
    expect(publication).toMatchObject({ published: true, outputDir: output, files: MERGED_REPORT_FILES, mergedAt: '2026-01-01T00:00:00.000Z' })
    expect(Object.keys(publication.digests ?? {})).toEqual(MERGED_REPORT_FILES)
    for (const file of MERGED_REPORT_FILES) expect(existsSync(join(output, file))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(output, 'merge-manifest.json'), 'utf8'))
    expect(manifest).toMatchObject({
      mergeManifestVersion: 1, outputDir: output, formalBaselineEligibility: 'NOT_ELIGIBLE',
      tool: { script: 'scripts/coverage/merge.mjs' },
    })
    expect(manifest.inputs).toHaveLength(2)

    const mergedManifest = buildMergeManifest({ merged, outputDir: output, reportDigests: {}, mergedAt: 'fixed' })
    expect(mergedManifest).toMatchObject({ mergedAt: 'fixed', reports: {}, errors: [] })
  })

  it('replaces an existing publication without leaving backups', () => {
    const root = scratch('merge-replace-')
    const merged = mergeReportBundles({ bundles: [loadReportBundle(reportDirectory(root, 'only', 1))], repoRoot: root })
    const output = join(root, 'published')
    mkdirSync(output)
    writeFileSync(join(output, 'old.json'), '{}')
    expect(publishMergedReport({ merged, outputDir: output }).published).toBe(true)
    expect(existsSync(join(output, 'old.json'))).toBe(false)
    expect(readdirSync(root).filter(name => name.includes('.backup-'))).toEqual([])
  })

  it('publishes nothing for an invalid or refused merge result', () => {
    const root = scratch('merge-refuse-')
    const output = join(root, 'published')
    expect(publishMergedReport({ merged: null, outputDir: output })).toMatchObject({ published: false, errors: [{ code: 'invalid-merge-result' }] })
    expect(publishMergedReport({ merged: { coverage: [] }, outputDir: output }).published).toBe(false)
    const refused = publishMergedReport({ merged: { coverage: {}, errors: [{ code: 'mapping-mismatch' }] }, outputDir: output })
    expect(refused).toMatchObject({ published: false, errors: [{ code: 'mapping-mismatch' }] })
    expect(existsSync(output)).toBe(false)
  })

  it('merges report directories through the publication helper', () => {
    const root = scratch('merge-directories-')
    const output = join(root, 'merged')
    const result = mergeReportDirectories({
      inputDirs: [reportDirectory(root, 'a', 1), reportDirectory(root, 'b', 2)],
      inputLayers: ['node-v8', 'chromium'],
      outputDir: output,
      repoRoot: root,
    })
    expect(result.publication.published).toBe(true)
    const manifest = JSON.parse(readFileSync(join(output, 'merge-manifest.json'), 'utf8'))
    expect(manifest.layers.flatMap((layer: { files: unknown[] }) => layer.files)).toHaveLength(2)
    expect(manifest.identity).toBeTruthy()
  })

  it('parses the merge command line including layer specifications', () => {
    const parsed = parseMergeArgs(['node-v8=left', '--input', 'chromium=right', '--out', 'merged', '--target', 'target', '--target-identity', 'identity.json', '--allow-platform-merge', '--json'])
    expect(parsed).toMatchObject({
      inputs: [{ specification: 'node-v8=left' }, { specification: 'chromium=right' }],
      outputDir: 'merged', targetDir: 'target', targetIdentityPath: 'identity.json', allowPlatformMerge: true, json: true,
    })
    expect(parseMergeArgs([]).inputs).toEqual([])
    expect(() => parseMergeArgs(['--bogus'])).toThrow(/unknown argument/)
  })
})

describe('baseline acceptance and diff', () => {
  /** A minimal structurally valid candidate baseline. */
  function baselineTemplate(overrides: { coveredStatement?: string[], sourceSha?: string, fingerprint?: string } = {}) {
    const covered = overrides.coveredStatement ?? ['1:0:1:1']
    const metric = (value: number) => ({ covered: value, total: 1 })
    return {
      baselineVersion: 2,
      kind: 'candidate',
      diagnosticOnly: false,
      testExecutionGate: 'PASS',
      testSuiteCompleteness: 'PASS',
      coverageEvidenceIntegrity: 'PASS',
      formalBaselineEligibility: 'PASS',
      measurementContext: {
        runId: 'run-' + (overrides.sourceSha ?? 'a').slice(0, 4),
        startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:00.000Z',
        execution: { formalBaselineEligibility: 'PASS' }, environment: {},
        identity: { coverageSourceFingerprint: 'f' },
      },
      domains: {
        product: {
          label: 'Product', fileCount: 1, measuredFileCount: 1, notMeasured: [], excluded: [],
          totals: { statements: metric(covered.length > 0 ? 1 : 0), branches: metric(1), functions: metric(1), lines: metric(covered.length > 0 ? 1 : 0) },
          files: {
            'src/a.ts': {
              file: 'src/a.ts', sourceSha256: overrides.sourceSha ?? 'a'.repeat(64),
              totals: { statements: metric(covered.length > 0 ? 1 : 0), branches: metric(1), functions: metric(1), lines: metric(covered.length > 0 ? 1 : 0) },
              objects: {
                totals: { statements: { covered: 1, total: 1 } },
                covered: { statements: covered, branches: [], functions: [], lines: covered },
                fingerprints: { statements: overrides.fingerprint ?? 'h', branches: 'h', functions: 'h' },
              },
            },
          },
        },
      },
    }
  }

  it('validates a baseline structurally and names every defect', () => {
    expect(validateBaseline(baselineTemplate())).toEqual([])
    expect(validateBaseline(null)).toEqual([{ code: 'baseline-not-an-object' }])
    expect(validateBaseline({})).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'baseline-version-unsupported' }),
      expect.objectContaining({ code: 'baseline-kind-invalid' }),
      expect.objectContaining({ code: 'measurement-context-missing' }),
      expect.objectContaining({ code: 'baseline-domains-missing' }),
    ]))
    const acceptedWithoutApproval = { ...baselineTemplate(), kind: 'accepted' }
    expect(validateBaseline(acceptedWithoutApproval)).toContainEqual(expect.objectContaining({ code: 'accepted-baseline-approval-missing' }))
    const brokenContext = baselineTemplate()
    brokenContext.measurementContext = { runId: '', startedAt: 1, finishedAt: 2, execution: null, environment: null, identity: {} }
    expect(validateBaseline(brokenContext)).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'measurement-run-id-missing' }),
      expect.objectContaining({ code: 'measurement-start-missing' }),
      expect.objectContaining({ code: 'measurement-finish-missing' }),
      expect.objectContaining({ code: 'measurement-execution-missing' }),
      expect.objectContaining({ code: 'measurement-environment-missing' }),
      expect.objectContaining({ code: 'measurement-source-fingerprint-missing' }),
    ]))
    const broken = baselineTemplate()
    broken.domains = {
      product: {
        label: 'P', fileCount: 1, measuredFileCount: 1, notMeasured: [], excluded: [],
        totals: null as never, files: { 'src/a.ts': { file: 'a', totals: null, objects: null } as never, 'src/b.ts': null as never },
      },
      empty: null as never,
    }
    const problems = validateBaseline(broken).map(problem => problem.code)
    expect(problems).toEqual(expect.arrayContaining([
      'baseline-domain-invalid', 'baseline-domain-totals-invalid', 'baseline-file-totals-invalid',
      'baseline-file-objects-invalid', 'baseline-file-invalid',
    ]))
    const badKeys = baselineTemplate()
    badKeys.domains.product.files['src/a.ts']!.objects.covered.statements = [1] as never
    expect(validateBaseline(badKeys)).toContainEqual(expect.objectContaining({ code: 'baseline-covered-keys-invalid', metric: 'statements' }))
    const badDigest = baselineTemplate()
    badDigest.domains.product.files['src/a.ts']!.sourceSha256 = 'short'
    expect(validateBaseline(badDigest)).toContainEqual(expect.objectContaining({ code: 'baseline-file-source-digest-invalid' }))
    const badFingerprint = baselineTemplate()
    badFingerprint.domains.product.files['src/a.ts']!.objects.fingerprints = null as never
    expect(validateBaseline(badFingerprint)).toContainEqual(expect.objectContaining({ code: 'baseline-file-fingerprints-missing' }))
  })

  it('accepts a candidate only with an explicit reference and records replacement', () => {
    const root = scratch('baseline-accept-')
    const candidatePath = join(root, 'candidate.json')
    const acceptedPath = join(root, 'accepted.json')
    writeFileSync(candidatePath, JSON.stringify(baselineTemplate()))
    expect(() => acceptCandidateBaseline({ candidatePath, acceptedPath, reference: '   ' })).toThrow(/explicit maintainer approval reference/)
    expect(() => acceptCandidateBaseline({ candidatePath, acceptedPath, reference: 'ref', approvedBy: '' })).toThrow(/approver identity/)
    expect(() => acceptCandidateBaseline({ candidatePath, acceptedPath: candidatePath, reference: 'ref' })).toThrow(/must differ/)
    const accepted = acceptCandidateBaseline({ candidatePath, acceptedPath, reference: ' M8-E signoff ', approvedAt: '2026-02-02T00:00:00.000Z' })
    expect(accepted).toMatchObject({
      kind: 'accepted',
      approval: { reference: 'M8-E signoff', approvedBy: 'maintainer', approvedAt: '2026-02-02T00:00:00.000Z', candidateRunId: 'run-a' },
    })
    expect(validateBaseline(accepted)).toEqual([])
    expect(() => acceptCandidateBaseline({ candidatePath, acceptedPath, reference: 'again' })).toThrow(/already exists/)
    const replaced = acceptCandidateBaseline({ candidatePath, acceptedPath, reference: 'again', replace: true })
    expect(replaced.approval.replaces).toMatchObject({ reference: 'M8-E signoff', approvedAt: '2026-02-02T00:00:00.000Z' })

    writeFileSync(join(root, 'diagnostic.json'), JSON.stringify({ ...baselineTemplate(), diagnosticOnly: true }))
    expect(() => acceptCandidateBaseline({ candidatePath: join(root, 'diagnostic.json'), acceptedPath, reference: 'ref' })).toThrow(/can never be accepted/)
    expect(() => acceptCandidateBaseline({ candidatePath: acceptedPath, acceptedPath: join(root, 'other.json'), reference: 'ref' })).toThrow(/only a candidate/)
  })

  it('diffs baselines by file, object, fingerprint and totals and renders the review', () => {
    const root = scratch('baseline-diff-')
    const base = baselineTemplate()
    const candidate = baselineTemplate({ coveredStatement: [], sourceSha: 'b'.repeat(64), fingerprint: 'k' })
    candidate.measurementContext.runId = 'run-candidate'
    candidate.domains.product.files['src/b.ts'] = structuredClone(candidate.domains.product.files['src/a.ts']!)
    candidate.domains.product.fileCount = 2
    candidate.domains.product.measuredFileCount = 2
    const beforePath = join(root, 'before.json')
    const afterPath = join(root, 'after.json')
    writeFileSync(beforePath, JSON.stringify(base))
    writeFileSync(afterPath, JSON.stringify(candidate))

    const diff = diffBaselines(beforePath, afterPath)
    expect(diff).toMatchObject({ base: { runId: 'run-a' }, candidate: { runId: 'run-candidate', sourceFingerprint: 'f' } })
    expect(diff.summary.filesAdded).toBe(1)
    expect(diff.summary.objectsLost).toBeGreaterThan(0)
    expect(diff.domains.product).toMatchObject({ filesAdded: ['src/b.ts'], filesRemoved: [] })
    const change = diff.domains.product.fileChanges.find(item => item.file === 'src/a.ts')!
    expect(change.sourceChanged).toBe(true)
    expect(change.fingerprintsChanged).toEqual(['statements'])
    expect(change.lost).toContainEqual({ metric: 'statements', key: '1:0:1:1' })

    const text = renderBaselineDiff(diff).join('\n')
    expect(text).toContain('baseline diff')
    expect(text).toContain('files: +1 / -0')
    expect(text).toContain('added files: src/b.ts')
    expect(text).toContain('src/a.ts: source changed; map changed: statements; lost')
    expect(text).toContain('statements: covered')
    const reverse = diffBaselines(afterPath, beforePath)
    expect(reverse.summary.filesRemoved).toBe(1)
    expect(renderBaselineDiff(reverse).join('\n')).toContain('removed files: src/b.ts')
  })

  it('collects a real candidate baseline from a sealed run and diffs it against itself', async () => {
    const root = scratch('baseline-collect-')
    execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
    const manifest = {
      manifestVersion: 1, measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
      domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
      ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
      wholeRepositoryAudit: { executableExtensions: [], exclusions: [], categories: [{ id: 'c', label: 'C', kind: 'both', patterns: ['**'], reason: 'fixture' }] },
    }
    write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(manifest))
    write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
    write(root, 'tests/x.spec.ts', 'export const synthetic = true\n')
    const counts = {
      numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true,
      testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
    }
    await executeRun({
      repoRoot: root, reportDir: 'coverage',
      spawnVitest: async ({ reportDir }) => {
        writeFileSync(join(reportDir, 'coverage-final.json'), '{}\n')
        writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
        writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(counts))
        return { exitCode: 0, signal: null, spawnError: null }
      },
    })
    const candidatePath = join(root, 'scripts/coverage/baseline.candidate.json')
    runCollection({ repoRoot: root, reportDir: 'coverage', scopeManifestPath: join(root, 'scripts/coverage/scope.manifest.json'), writeBaseline: true, candidateBaselinePath: candidatePath })
    const candidate = JSON.parse(readFileSync(candidatePath, 'utf8'))
    expect(validateBaseline(candidate)).toEqual([])
    const diff = diffBaselines(candidatePath, candidatePath)
    expect(diff.summary).toMatchObject({ filesAdded: 0, filesRemoved: 0, objectsLost: 0 })
    expect(renderBaselineDiff(diff).join('\n')).toContain('objects: +0 gained / -0 lost')
  })
})
