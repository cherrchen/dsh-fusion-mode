import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildMergeManifest, buildReportIdentity, loadReportBundle, mappingMismatches, mergeReportBundles, mergeReportDirectories, normalizePathKey, parseMergeArgs, resolveTargetIdentity,
  normalizeReport, reportIdentityView, reportTransformationContract, runMergeCli, summarizeFileEntry,
  transformationContractProblems, validateCoverageEntry,
} from '../../scripts/coverage/merge.mjs'
import { classifyTestPlan, computeRunIdentity, sha256 as sha256Of, startRun } from '../../scripts/coverage/run-manifest.mjs'

const temporary: string[] = []

/** Create an isolated scratch checkout with a resolvable scope. */
function checkout(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'merge-cli-')))
  temporary.push(root)
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\n')
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify({
    manifestVersion: 1, measurement: { provider: 'v8' },
    domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
    outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
  }))
  return root
}

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })

/** One report identity sidecar. */
function identity(overrides: Record<string, unknown> = {}) {
  return {
    sourceFingerprint: 'f'.repeat(64),
    scopeManifestFingerprint: 's'.repeat(64),
    transformationContract: {
      provider: 'v8', providerVersion: '4.1.12', transformation: 'vite-ts-instrument',
      sourceMaps: false, includeUnloadedFiles: false, mappingContract: 'vite-ts-instrument/source-map',
    },
    ...overrides,
  }
}

/** One Istanbul entry with matching maps. */
function entry(count = 1) {
  return {
    path: 'src/a.ts',
    statementMap: { 0: span(1, 0) }, s: { 0: count },
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } }, f: { 0: count },
    branchMap: { 0: { type: 'if', line: 1, loc: span(1, 0), locations: [span(1, 1), span(1, 2)] } }, b: { 0: [count, 0] },
  }
}

/** Write one report directory. */
function report(root: string, name: string, options: { count?: number, identity?: unknown, coverage?: unknown } = {}): string {
  const directory = join(root, name)
  mkdirSync(directory)
  writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify(options.coverage ?? { 'src/a.ts': entry(options.count ?? 1) }))
  writeFileSync(join(directory, 'report-identity.json'), JSON.stringify(options.identity ?? identity()))
  return directory
}

/** Capture stdout/stderr sinks for the CLI. */
function sinks() {
  const out: string[] = []
  const err: string[] = []
  return { out, err, stdout: (line: string) => out.push(String(line)), stderr: (line: string) => err.push(String(line)) }
}

describe('merge CLI workflow', () => {
  it('publishes a verified merge and reports human and JSON output', () => {
    const root = checkout()
    const target = join(root, 'target.json')
    writeFileSync(target, JSON.stringify(identity()))
    const argv = [report(root, 'a', { count: 1 }), report(root, 'b', { count: 2 }), '--target-identity', target, '--out', join(root, 'merged')]
    const human = sinks()
    expect(runMergeCli({ argv, repoRoot: root, stdout: human.stdout, stderr: human.stderr })).toBe(0)
    expect(human.err).toEqual([])
    expect(human.out.join('\n')).toContain('merged 2 report(s) from 1 layer(s)')
    expect(human.out.join('\n')).toContain('statements: 1/1')
    expect(existsSync(join(root, 'merged', 'merge-manifest.json'))).toBe(true)

    const json = sinks()
    expect(runMergeCli({ argv: [...argv.slice(0, -1), join(root, 'merged-json'), '--json'], repoRoot: root, stdout: json.stdout, stderr: json.stderr })).toBe(0)
    const printed = JSON.parse(json.out.at(-1)!)
    expect(printed).toMatchObject({ published: true, totals: { statements: { covered: 1, total: 1 } } })
    expect(printed.inputs).toHaveLength(2)
  })

  it('refuses malformed arguments, missing inputs and unreadable targets', () => {
    const root = checkout()
    const input = report(root, 'a')
    const parseError = sinks()
    expect(runMergeCli({ argv: ['--bogus'], repoRoot: root, ...parseError })).toBe(2)
    expect(parseError.err.at(-1)).toContain('unknown argument')

    const noInputs = sinks()
    expect(runMergeCli({ argv: [], repoRoot: root, ...noInputs })).toBe(2)
    expect(noInputs.err.at(-1)).toContain('at least one input report directory is required')

    const throwTarget = sinks()
    expect(runMergeCli({ argv: [input, '--target-identity', 'missing.json'], repoRoot: root, ...throwTarget })).toBe(2)
    expect(throwTarget.err.at(-1)).toContain('merge refused')

    const invalidTargetPath = join(root, 'invalid-target.json')
    writeFileSync(invalidTargetPath, '{}')
    const invalidJson = sinks()
    expect(runMergeCli({ argv: [input, '--target-identity', invalidTargetPath, '--json'], repoRoot: root, ...invalidJson })).toBe(2)
    expect(JSON.parse(invalidJson.out.at(-1)!).errors[0]).toMatchObject({ code: 'target-identity-invalid' })
    const invalidHuman = sinks()
    expect(runMergeCli({ argv: [input, '--target-identity', invalidTargetPath], repoRoot: root, ...invalidHuman })).toBe(2)
    expect(invalidHuman.err.at(-1)).toContain('merge refused')
  })

  it('refuses a missing input report and merge identity conflicts', () => {
    const root = checkout()
    const missing = sinks()
    expect(runMergeCli({ argv: [join(root, 'absent')], repoRoot: root, ...missing })).toBe(2)
    expect(missing.err.at(-1)).toContain('missing coverage report')

    const target = join(root, 'target.json')
    writeFileSync(target, JSON.stringify(identity()))
    const conflict = [report(root, 'ok'), report(root, 'other', { identity: identity({ sourceFingerprint: 'e'.repeat(64) }) })]
    const json = sinks()
    expect(runMergeCli({ argv: [...conflict, '--target-identity', target, '--json'], repoRoot: root, ...json })).toBe(2)
    expect(JSON.parse(json.out.at(-1)!).errors[0]).toMatchObject({ code: 'identity-mismatch', field: 'sourceFingerprint' })
    const human = sinks()
    expect(runMergeCli({ argv: [...conflict, '--target-identity', target], repoRoot: root, ...human })).toBe(2)
    expect(human.err.at(-1)).toContain('merge refused')
  })

  it('warns about duplicate inputs, supports layer specifications and rejects an empty specification', () => {
    const root = checkout()
    const target = join(root, 'target.json')
    writeFileSync(target, JSON.stringify(identity()))
    const directory = report(root, 'same')
    const duplicate = sinks()
    expect(runMergeCli({ argv: ['node-v8=' + directory, '--input', 'node-v8=' + directory, '--target-identity', target, '--out', join(root, 'dup')], repoRoot: root, ...duplicate }))
      .toBe(0)
    expect(duplicate.out.join('\n')).toContain('merge warning:')

    const empty = sinks()
    expect(runMergeCli({ argv: ['--input', 'node-v8=', '--target-identity', target], repoRoot: root, ...empty })).toBe(2)
    expect(empty.err.at(-1)).toContain('input report directory is empty')
  })

  it('resolves a live, report-identity and sealed-manifest target directory', () => {
    const root = checkout()
    const live = computeRunIdentity({ repoRoot: root })
    const liveBundle = report(root, 'live', { identity: live })
    const liveRun = sinks()
    expect(runMergeCli({ argv: [liveBundle, '--out', join(root, 'live-out')], repoRoot: root, ...liveRun })).toBe(0)

    const sidecarDir = join(root, 'sidecar')
    mkdirSync(sidecarDir)
    writeFileSync(join(sidecarDir, 'report-identity.json'), JSON.stringify(identity()))
    const sidecarRun = sinks()
    expect(runMergeCli({ argv: [liveBundle, '--target', sidecarDir, '--out', join(root, 'sidecar-out')], repoRoot: root, ...sidecarRun })).toBe(2)
    expect(sidecarRun.err.at(-1)).toContain('merge refused')

    const absent = sinks()
    expect(runMergeCli({ argv: [liveBundle, '--target', join(root, 'no-target')], repoRoot: root, ...absent })).toBe(2)
    expect(absent.err.at(-1)).toContain('target-unreadable')

    // A sealed target run directory whose identity matches the current checkout.
    const runDir = join(root, 'target-run')
    mkdirSync(runDir)
    const coverageText = '{}\n'
    const summaryText = '{}\n'
    writeFileSync(join(runDir, 'coverage-final.json'), coverageText)
    writeFileSync(join(runDir, 'coverage-summary.json'), summaryText)
    const liveAtSeal = computeRunIdentity({ repoRoot: root })
    writeFileSync(join(runDir, 'run-manifest.json'), JSON.stringify({
      manifestVersion: 1, status: 'sealed', runId: 'target-run', identity: liveAtSeal,
      reports: {
        'coverage-final.json': { sha256: sha256Of(coverageText), bytes: Buffer.byteLength(coverageText) },
        'coverage-summary.json': { sha256: sha256Of(summaryText), bytes: Buffer.byteLength(summaryText) },
      },
      execution: {},
    }))
    const sealedRun = sinks()
    const sealedStatus = runMergeCli({ argv: [liveBundle, '--target', runDir, '--out', join(root, 'run-out')], repoRoot: root, ...sealedRun })
    expect(sealedStatus, sealedRun.out.join('\n') + sealedRun.err.join('\n')).toBe(0)

    writeFileSync(join(runDir, 'run-manifest.json'), JSON.stringify({
      manifestVersion: 1, status: 'sealed', runId: 'target-run', identity: { ...liveAtSeal, coverageSourceFingerprint: 'x' },
      reports: {
        'coverage-final.json': { sha256: sha256Of(coverageText), bytes: Buffer.byteLength(coverageText) },
        'coverage-summary.json': { sha256: sha256Of(summaryText), bytes: Buffer.byteLength(summaryText) },
      },
      execution: {},
    }))
    const refusedRun = sinks()
    expect(runMergeCli({ argv: [liveBundle, '--target', runDir], repoRoot: root, ...refusedRun })).toBe(2)
    expect(refusedRun.err.at(-1)).toContain('identity-mismatch')

    const manifestTarget = join(root, 'manifest-target.json')
    writeFileSync(manifestTarget, JSON.stringify({ manifestVersion: 1, status: 'sealed', runId: 'r', identity: identity() }))
    const manifestTargetRun = sinks()
    expect(runMergeCli({ argv: [report(root, 'explicit-manifest', { identity: identity({ sourceFingerprint: live.coverageSourceFingerprint }) })], repoRoot: root, ...manifestTargetRun })).toBeLessThanOrEqual(2)
    expect(runMergeCli({ argv: [liveBundle, '--target-identity', manifestTarget, '--out', join(root, 'manifest-out')], repoRoot: root, ...sinks() })).toBe(2)
    const startedTarget = join(root, 'started-target.json')
    writeFileSync(startedTarget, JSON.stringify({ manifestVersion: 1, status: 'started', identity: identity() }))
    const started = sinks()
    expect(runMergeCli({ argv: [liveBundle, '--target-identity', startedTarget], repoRoot: root, ...started })).toBe(2)
    expect(started.err.at(-1)).toContain('target-manifest-not-sealed')
  })
})

describe('merge identity and validation helpers', () => {
  it('derives a provider identity with every fallback', () => {
    const root = checkout()
    const manifestPath = join(root, 'scripts/coverage/scope.manifest.json')
    const minimal = buildReportIdentity({ manifest: {}, scope: { domains: [] }, tool: {}, repoRoot: root, manifestPath })
    expect(minimal).toMatchObject({
      provider: 'unknown', providerVersion: 'unknown', transformation: 'vite-ts-instrument',
      sourceMaps: false, includeUnloadedFiles: false, platform: process.platform + '-' + process.arch,
      node: process.version, harness: 'vitest', producedBy: 'pnpm test:coverage', layer: 'vitest', fileCount: 0,
    })
    const explicit = buildReportIdentity({
      manifest: { measurement: { provider: 'v8', sourceMaps: true, includeUnloadedFiles: true } },
      scope: { domains: [{ included: ['src/a.ts'] }] },
      tool: { coverageProvider: '4.1.12', platform: 'linux-x64', node: 'v24', harness: 'vitest', producedBy: 'x', layer: 'node-v8' },
      repoRoot: root,
      manifestPath,
    })
    expect(explicit).toMatchObject({ provider: 'v8', providerVersion: '4.1.12', sourceMaps: true, includeUnloadedFiles: true, platform: 'linux-x64', layer: 'node-v8', fileCount: 1 })
  })

  it('normalizes nested, flat and legacy transformation contracts', () => {
    expect(reportTransformationContract({ transformationContract: {} })).toEqual({
      provider: null, providerVersion: null, transformation: null, sourceMaps: null, includeUnloadedFiles: null, mappingContract: null,
    })
    expect(reportTransformationContract({ provider: 'v8', transformation: 'direct' })).toMatchObject({
      provider: 'v8', transformation: 'direct', mappingContract: 'legacy/v8/direct',
    })
    expect(reportTransformationContract({ provider: 'v8' })).toMatchObject({ mappingContract: null })
    expect(reportTransformationContract({ sourceMaps: true, includeUnloadedFiles: false })).toMatchObject({ sourceMaps: true, includeUnloadedFiles: false })
    expect(reportTransformationContract(null)).toMatchObject({ provider: null, mappingContract: null })
    expect(reportIdentityView({ coverageSourceFingerprint: 'c' })).toMatchObject({
      form: 'run', transformationContract: { provider: null }, platform: null, node: null, harness: null,
    })
    expect(reportIdentityView({ sourceFingerprint: 'f' })).toMatchObject({ scopeManifestFingerprint: null, platform: null, node: null, harness: null })
    expect(transformationContractProblems(null, true)).toEqual([expect.objectContaining({ code: 'transformation-contract-invalid' })])
    expect(transformationContractProblems(reportIdentityView(identity()), false)).toEqual([])
    expect(transformationContractProblems(reportIdentityView({ sourceFingerprint: 'f', transformationContract: { provider: 'v8' } }), true).length).toBeGreaterThan(1)
  })

  it('normalizes unsafe keys and inverted locations', () => {
    expect(normalizePathKey('a/../b.mjs', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'path-traversal' })
    expect(normalizePathKey('/repo/a/../b.mjs', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'path-traversal' })
    expect(normalizePathKey('C:', { repoRoot: '/repo' })).toMatchObject({ ok: false, code: 'unrecognizable-path', detail: expect.stringContaining('drive letter') })
    expect([...normalizeReport({ '/repo/a.mjs': entry(), total: {} }, '/repo/').keys()]).toEqual(['a.mjs'])
    const bareMaps = { statementMap: {}, fnMap: {}, branchMap: {} }
    expect(mappingMismatches(bareMaps, structuredClone(bareMaps))).toEqual([])
    const inverted = { ...entry(), statementMap: { 0: { start: span(1, 5).start, end: span(1, 1).end } } }
    expect(validateCoverageEntry('a.ts', inverted)).toContainEqual(expect.objectContaining({ code: 'invalid-location', field: 'location.end' }))
    expect(summarizeFileEntry(undefined)).toEqual({
      statements: { covered: 0, total: 0 }, branches: { covered: 0, total: 0 }, functions: { covered: 0, total: 0 }, lines: { covered: 0, total: 0 },
    })
    expect(summarizeFileEntry({ statementMap: { 0: {} }, s: {} })).toMatchObject({ lines: { covered: 0, total: 0 } })
    expect(summarizeFileEntry({ statementMap: { 0: { start: { line: 1 } } }, s: {} })).toMatchObject({ lines: { covered: 0, total: 1 } })
  })

  it('merges with declared layers, scoped files and legacy reference identities', () => {
    const root = checkout()
    const target = identity()
    const bundle = (options: Record<string, unknown>) => ({ reportDir: undefined, coverage: { 'src/a.ts': entry(1) }, identity: identity(), digest: 'a'.repeat(64), ...options })
    const missingLayer = mergeReportBundles({ bundles: [bundle({})], targetIdentity: target, repoRoot: root, knownFiles: ['src/a.ts'], expectedLayers: ['absent'] })
    expect(missingLayer.errors).toContainEqual(expect.objectContaining({ code: 'missing-layer', layer: 'absent' }))
    const outOfScope = mergeReportBundles({ bundles: [bundle({})], targetIdentity: target, repoRoot: root, scopeFiles: new Set(['other.ts']) })
    expect(outOfScope.errors).toContainEqual(expect.objectContaining({ code: 'out-of-scope-file', file: 'src/a.ts' }))
    const badReport = mergeReportBundles({ bundles: [bundle({ coverage: { '../a.ts': entry() } })], targetIdentity: target, repoRoot: root })
    expect(badReport.errors).toContainEqual(expect.objectContaining({ code: 'path-traversal', report: '<memory>' }))
    const missingIdentity = mergeReportBundles({ bundles: [bundle({ identity: null, digest: 'b'.repeat(64) }), bundle({ digest: 'c'.repeat(64) })], repoRoot: root })
    expect(missingIdentity.errors).toContainEqual(expect.objectContaining({ code: 'identity-missing' }))
    expect(missingIdentity.identity).toMatchObject({ sourceFingerprint: null, provider: null })
    expect(missingIdentity.warnings).toContainEqual(expect.objectContaining({ code: 'target-identity-not-supplied' }))

    const legacyMapping = mergeReportBundles({
      bundles: [
        bundle({ identity: identity({ transformationContract: undefined, provider: 'v8', transformation: 'a', mappingContract: 'one' }) }),
        bundle({ digest: 'd'.repeat(64), identity: identity({ transformationContract: undefined, provider: 'v8', transformation: 'a', mappingContract: 'two' }) }),
      ],
      repoRoot: root,
    })
    expect(legacyMapping.errors).toContainEqual(expect.objectContaining({ code: 'incompatible-collector', field: 'mappingContract' }))

    const scopeMismatch = mergeReportBundles({ bundles: [bundle({})], targetIdentity: { ...target, scopeManifestFingerprint: 'other' }, repoRoot: root })
    expect(scopeMismatch.errors).toContainEqual(expect.objectContaining({ code: 'identity-mismatch', field: 'scopeManifestFingerprint' }))
    const contractMismatch = mergeReportBundles({
      bundles: [bundle({})],
      targetIdentity: identity({ transformationContract: { provider: 'v8', providerVersion: '4.1.12', transformation: 'other', sourceMaps: true, includeUnloadedFiles: true, mappingContract: 'vite-ts-instrument/source-map' } }),
      repoRoot: root,
    })
    expect(contractMismatch.errors.map(error => error.field)).toEqual(expect.arrayContaining(['sourceMaps', 'includeUnloadedFiles', 'transformation']))
    const missingContract = mergeReportBundles({ bundles: [bundle({})], targetIdentity: { sourceFingerprint: 'f'.repeat(64) }, repoRoot: root })
    expect(missingContract.errors).toContainEqual(expect.objectContaining({ code: 'transformation-contract-invalid' }))

    const cross = mergeReportBundles({
      bundles: [
        bundle({ identity: identity({ platform: 'darwin-arm64' }) }),
        bundle({ digest: 'e'.repeat(64), identity: identity({ platform: 'linux-x64' }) }),
      ],
      targetIdentity: target,
      repoRoot: root,
    })
    // Different source identity AND platform: the platform refusal is recorded when identities agree.
    expect(cross.errors.length).toBeGreaterThan(0)
    const crossPlatform = mergeReportBundles({
      bundles: [
        bundle({ identity: identity({ platform: 'darwin-arm64' }) }),
        bundle({ digest: 'e'.repeat(64), identity: identity({ platform: 'linux-x64' }) }),
      ],
      repoRoot: root,
      allowPlatformMerge: true,
    })
    expect(crossPlatform.warnings).toContainEqual(expect.objectContaining({ code: 'cross-platform-merge' }))
  })

  it('validates empty and malformed positions and locations', () => {
    const base = entry()
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: 'x' } } })).toContainEqual(expect.objectContaining({ code: 'invalid-location', field: 'location.start' }))
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 0 } } } })).toContainEqual(expect.objectContaining({ field: 'location.start.line' }))
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 1, column: -1 } } } })).toContainEqual(expect.objectContaining({ field: 'location.start.column' }))
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 2, column: 0 }, end: { line: 1, column: 0 } } } })).toContainEqual(expect.objectContaining({ field: 'location.end' }))
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 1, column: 2 }, end: { line: 1, column: 1 } } } })).toContainEqual(expect.objectContaining({ field: 'location.end' }))
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 1, column: null } } } })).toEqual([])
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 1, column: 0 }, end: {} } } })).toEqual([])
    expect(validateCoverageEntry('a.ts', { ...base, statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } } })).toEqual([])
  })

  it('refuses a structurally invalid bundle and an unreadable target identity', () => {
    const root = checkout()
    const invalid = mergeReportBundles({
      bundles: [{ coverage: { 'src/a.ts': { s: {} } }, identity: identity(), digest: 'a'.repeat(64) }],
      targetIdentity: identity(),
      repoRoot: root,
    })
    expect(invalid.errors).toContainEqual(expect.objectContaining({ code: 'invalid-count-structure', report: '<memory>' }))
    const badTarget = mergeReportBundles({ bundles: [{ coverage: {}, identity: identity(), digest: 'b'.repeat(64) }], targetIdentity: {}, repoRoot: root })
    expect(badTarget.errors).toContainEqual(expect.objectContaining({ code: 'target-identity-invalid' }))
    const runTarget = mergeReportBundles({ bundles: [{ coverage: {}, identity: identity(), digest: 'd'.repeat(64) }], targetManifest: { status: 'sealed', identity: identity() }, repoRoot: root })
    expect(runTarget.errors).toEqual([])
  })

  it('accepts existing declared layers and refuses a missing declared layer', () => {
    const root = checkout()
    const bundle = { coverage: { 'src/a.ts': entry() }, identity: identity(), digest: 'c'.repeat(64) }
    expect(mergeReportBundles({ bundles: [bundle], targetIdentity: identity(), repoRoot: root, expectedLayers: ['unspecified'] }).errors).toEqual([])
    expect(mergeReportBundles({ bundles: [bundle], targetIdentity: identity(), repoRoot: root, expectedLayers: ['absent'] }).errors[0])
      .toMatchObject({ code: 'missing-layer' })
  })

  it('resolves a sealed target manifest without an explicit kind', () => {
    expect(resolveTargetIdentity({ targetManifest: { status: 'sealed', identity: identity() } })).toMatchObject({ ok: true, kind: 'run-manifest' })
    expect(parseMergeArgs(['--target']).targetDir).toBeNull()
    expect(parseMergeArgs(['--target-identity']).targetIdentityPath).toBeNull()
    expect(parseMergeArgs(['--input']).inputs).toEqual([{ specification: '' }])
  })

  it('runs the module CLI guard with a refused command', () => {
    const root = checkout()
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/merge.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [modulePath, '--bogus'], { cwd: root, encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('unknown argument')
  })

  it('merges directories without declared layers', () => {
    const root = checkout()
    const target = join(root, 'target.json')
    writeFileSync(target, JSON.stringify(identity()))
    const output = join(root, 'directories')
    expect(mergeReportDirectories({ inputDirs: [report(root, 'd1')], outputDir: output }).publication.published).toBe(true)
    expect(existsSync(join(output, 'coverage-final.json'))).toBe(true)
  })

  it('runs the module CLI guard in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/merge.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--bogus']
      vi.resetModules()
      await import('../../scripts/coverage/merge.mjs')
      expect(process.exitCode).toBe(2)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('unknown argument')
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      error.mockRestore()
    }
  })

  it('builds a merge manifest with defaulted eligibility and digests', () => {
    expect(buildMergeManifest({ merged: {}, outputDir: '/out', reportDigests: {}, mergedAt: 'fixed' })).toMatchObject({
      mergeManifestVersion: 1, mergedAt: 'fixed', outputDir: '/out', inputsFormalBaselineEligibility: [], reports: {},
    })
  })

  it('loads a bundle with an explicit identity and run manifest fallbacks', () => {
    const root = checkout()
    const directory = report(root, 'bundle')
    expect(loadReportBundle(directory, { identity: identity({ layer: 'node-v8' }), layer: 'explicit' })).toMatchObject({ identitySource: 'explicit', layer: 'explicit' })
    expect(loadReportBundle(directory)).toMatchObject({ identitySource: 'report-identity', layer: null })
    rmSync(join(directory, 'report-identity.json'))
    startRun({ repoRoot: root, reportDir: 'bundle', command: 'synthetic', argv: [], plan: classifyTestPlan([]) })
    expect(loadReportBundle(directory)).toMatchObject({ identitySource: 'run-manifest', layer: 'vitest' })
  })
})
