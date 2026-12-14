import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  emptyDiffResult, judgeDiffCoverage, loadCliSourceMaps, loadReportScope, parseDiffArgs, readCoverageReport,
  renderDiffCoverage, runDiffCoverageCli,
} from '../../scripts/coverage/diff-coverage.mjs'
import { executeRun } from '../../scripts/coverage/run.mjs'
import { parseSourceMap } from '../../scripts/coverage/layers/source-map.mjs'

const temporary: string[] = []

afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

const span = (line: number, column: number) => ({ start: { line, column }, end: { line, column: column + 1 } })

/** One covered Istanbul entry over the changed lines. */
function entry(lines = [1, 2, 3]) {
  return {
    path: 'src/a.ts',
    statementMap: Object.fromEntries(lines.map((line, index) => [index, span(line, 0)])),
    s: Object.fromEntries(lines.map((_, index) => [index, 1])),
    branchMap: {}, b: {},
    fnMap: { 0: { name: 'f', decl: span(1, 0), loc: span(1, 0), line: 1 } }, f: { 0: 1 },
  }
}

/** A scratch Git checkout with a committed base and one changed file. */
function repository(): { root: string, base: string, head: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'diff-cli-')))
  temporary.push(root)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  git('init', '-q')
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\n')
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify({
    manifestVersion: 1, measurement: { provider: 'v8' },
    domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
    outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore'] },
  }))
  mkdirSync(join(root, 'tests'))
  writeFileSync(join(root, 'tests/x.spec.ts'), 'export const synthetic = true\n')
  writeFileSync(join(root, '.gitignore'), 'coverage/\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  const base = git('rev-parse', 'HEAD').trim()
  writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\nexport const b = 2\nexport const c = 3\n')
  git('add', 'src/a.ts')
  git('commit', '-q', '-m', 'change')
  return { root, base, head: git('rev-parse', 'HEAD').trim() }
}

/** Seal one synthetic run into the checkout. */
async function seal(root: string, options: { partial?: boolean } = {}) {
  const counts = {
    numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true,
    testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
  }
  return executeRun({
    repoRoot: root, reportDir: 'coverage', extraArgs: options.partial === true ? ['tests/x.spec.ts'] : [],
    spawnVitest: async ({ reportDir }) => {
      writeFileSync(join(reportDir, 'coverage-final.json'), JSON.stringify({ 'src/a.ts': entry() }))
      writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
      writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(counts))
      return { exitCode: 0, signal: null, spawnError: null }
    },
  })
}

/** Capture CLI output. */
function sinks() {
  const out: string[] = []
  const err: string[] = []
  return { out, err, stdout: (line: string) => out.push(String(line)), stderr: (line: string) => err.push(String(line)) }
}

describe('diff coverage CLI', () => {
  it('judges a verified formal run and renders human and JSON output', async () => {
    const { root, base } = repository()
    await seal(root)
    const human = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--report-dir', 'coverage'], repoRoot: root, ...human })).toBe(0)
    const text = human.out.join('\n')
    expect(text).toContain('diff coverage base=')
    expect(text).toContain('manifest=verified')
    expect(text).toContain('verdict: CLEAN (exit 0)')

    const json = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--report-dir', 'coverage', '--json'], repoRoot: root, ...json })).toBe(0)
    const payload = JSON.parse(json.out.at(-1)!)
    expect(payload).toMatchObject({ tool: 'diff-coverage', schemaVersion: 1, verdict: 'CLEAN' })
    expect(payload.manifest).toMatchObject({ ok: true, testPlan: 'full-suite' })
    expect(payload.files[0]).toMatchObject({ file: 'src/a.ts', status: 'modified' })
  })

  it('refuses a missing or unknown base revision', () => {
    const { root } = repository()
    const missing = sinks()
    expect(runDiffCoverageCli({ argv: ['--report-dir', 'coverage', '--json'], repoRoot: root, ...missing })).toBe(2)
    expect(JSON.parse(missing.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'invalid-argument' }))
    const unknown = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', 'not-a-revision', '--json'], repoRoot: root, ...unknown })).toBe(2)
    expect(JSON.parse(unknown.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'invalid-base' }))
    const parseError = sinks()
    expect(runDiffCoverageCli({ argv: ['--bogus'], repoRoot: root, stderr: parseError.stderr, stdout: parseError.stdout })).toBe(2)
    expect(parseError.err.at(-1)).toContain('diff coverage invalid')

    const humanInvalid = sinks()
    expect(runDiffCoverageCli({ argv: [], repoRoot: root, ...humanInvalid })).toBe(2)
    expect(humanInvalid.out.join('\n')).toContain('manifest=UNVERIFIED')
    const absoluteReport = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', 'HEAD', '--report-dir', join(root, 'coverage'), '--json'], repoRoot: root, ...absoluteReport })).toBe(2)
  })

  it('refuses an unverified run and permits an explicitly diagnostic partial run', async () => {
    const { root, base } = repository()
    const missing = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--json'], repoRoot: root, ...missing })).toBe(2)
    expect(JSON.parse(missing.out.at(-1)!).invalid.map((problem: { code: string }) => problem.code)).toContain('manifest-missing')

    await seal(root, { partial: true })
    const refused = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--json'], repoRoot: root, ...refused })).toBe(2)
    expect(JSON.parse(refused.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'test-gate-failed' }))
    const allowed = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--allow-diagnostic', '--json'], repoRoot: root, ...allowed })).toBe(3)
    expect(JSON.parse(allowed.out.at(-1)!)).toMatchObject({ verdict: 'DIAGNOSTIC' })
  })

  it('proves or refuses an explicit candidate revision', async () => {
    const { root, base, head } = repository()
    await seal(root)
    const mismatch = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--candidate', base, '--json'], repoRoot: root, ...mismatch })).toBe(2)
    const mismatchPayload = JSON.parse(mismatch.out.at(-1)!).invalid.map((problem: { code: string }) => problem.code)
    expect(mismatchPayload, JSON.stringify(mismatchPayload)).toContain('candidate-identity-mismatch')
    const proven = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', base, '--candidate', head, '--json'], repoRoot: root, ...proven })).toBe(0)

    const dirty = repository()
    await seal(dirty.root)
    // A sealed manifest without recorded Git state cannot prove an explicit
    // candidate revision even though its content identity is valid.
    const dirtyManifestPath = join(dirty.root, 'coverage', 'run-manifest.json')
    const dirtyManifest = JSON.parse(readFileSync(dirtyManifestPath, 'utf8'))
    delete dirtyManifest.git
    writeFileSync(dirtyManifestPath, JSON.stringify(dirtyManifest))
    const dirtyRun = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', dirty.base, '--candidate', dirty.head, '--json'], repoRoot: dirty.root, ...dirtyRun })).toBe(2)
    expect(JSON.parse(dirtyRun.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'candidate-not-provable' }))
  })

  it('refuses an unreadable manifest and an unusable source map', async () => {
    const broken = repository()
    await seal(broken.root)
    rmSync(join(broken.root, 'scripts/coverage/scope.manifest.json'))
    const unreadable = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', broken.base, '--json'], repoRoot: broken.root, ...unreadable })).toBe(2)
    expect(JSON.parse(unreadable.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'manifest-unreadable' }))

    const mapped = repository()
    await seal(mapped.root)
    const mapFailure = sinks()
    expect(runDiffCoverageCli({ argv: ['--base', mapped.base, '--source-map', 'src/a.ts=missing.map', '--json'], repoRoot: mapped.root, ...mapFailure })).toBe(2)
    expect(JSON.parse(mapFailure.out.at(-1)!).invalid).toContainEqual(expect.objectContaining({ code: 'source-map-invalid' }))
  })

  it('runs the module guard in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/diff-coverage.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--bogus']
      vi.resetModules()
      await import('../../scripts/coverage/diff-coverage.mjs')
      expect(process.exitCode).toBe(2)
      expect(String(error.mock.calls.at(-1)?.[0])).toContain('diff coverage invalid')
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      error.mockRestore()
    }
  })

  it('keeps the spawn bootstrap usable from a refused command', () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/diff-coverage.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [modulePath, '--bogus'], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('diff coverage invalid')
  })
})

describe('diff coverage loading helpers', () => {
  it('reads reports and scope with explicit problems', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'diff-load-')))
    temporary.push(root)
    expect(readCoverageReport(join(root, 'absent'))).toMatchObject({ coverage: null, problems: [{ code: 'report-missing' }] })
    mkdirSync(join(root, 'bad'))
    writeFileSync(join(root, 'bad', 'coverage-final.json'), '{')
    expect(readCoverageReport(join(root, 'bad')).problems).toEqual([expect.objectContaining({ code: 'report-invalid' })])
    expect(readCoverageReport(join(root, 'bad')).coverage).toBeNull()
    mkdirSync(join(root, 'good'))
    writeFileSync(join(root, 'good', 'coverage-final.json'), '{}')
    expect(readCoverageReport(join(root, 'good'))).toEqual({ coverage: {}, problems: [] })

    expect(loadReportScope(root).problems).toEqual([expect.objectContaining({ code: 'scope-unavailable' })])
    mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
    writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify({
      manifestVersion: 1, measurement: { provider: 'v8' },
      domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
      outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [], ignoreDirectivePolicy: { approved: [], directivePatterns: [] },
    }))
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\n')
    expect([...loadReportScope(root).scopeFiles!.keys()]).toEqual(['src/a.ts'])
  })

  it('loads CLI source maps and resolves declared sources', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'diff-maps-')))
    temporary.push(root)
    expect(loadCliSourceMaps({ repoRoot: root, specifications: [] }).size).toBe(0)
    expect(() => loadCliSourceMaps({ repoRoot: root, specifications: [{ generatedPath: 'a.js', mapPath: 'missing.map' }] })).toThrow(/source map does not exist/)
    const mapPath = join(root, 'a.js.map')
    writeFileSync(mapPath, JSON.stringify({ version: 3, sources: ['a.ts', ''], names: [], mappings: 'AAAA' }))
    const maps = loadCliSourceMaps({ repoRoot: root, specifications: [{ generatedPath: 'a.js', mapPath: 'a.js.map' }] })
    const spec = maps.get('a.js')!
    expect(spec.resolveSource(0)).toBe('a.ts')
    expect(spec.resolveSource(1)).toBeNull()
    expect(spec.resolveSource(9)).toBeNull()
    expect(spec.map.sources).toEqual(['a.ts', ''])
  })

  it('covers unmappable branches, merged mapped files and default source resolution', () => {
    const map = parseSourceMap({ version: 3, sources: ['src/a.ts'], names: [], mappings: 'AAAA,CAAC' })
    const empty = emptyDiffResult({ invalid: [] })
    expect(empty.verdict).toBe('INVALID')

    const unmappableBranch = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: {
        'dist/x.js': {
          statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 },
          branchMap: { 0: { type: 'if', line: 1, locations: [{ start: { line: 3, column: 0 }, end: { line: 3, column: 0 } }] } }, b: { 0: [1] },
          fnMap: {}, f: {},
        },
      },
      sourceMaps: new Map([['dist/x.js', { map }]]),
      scopeFiles: new Set(['dist/x.js']),
    })
    expect(unmappableBranch.unverified).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'unmappable-position' })]))

    const merged = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: {
        'dist/x.js': { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} },
        'dist/y.js': { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} },
      },
      sourceMaps: { 'dist/x.js': { map }, 'dist/y.js': { map } },
      scopeFiles: new Set(['dist/x.js', 'dist/y.js', 'src/a.ts']),
    })
    expect(merged.files[0]).toMatchObject({ file: 'src/a.ts', totals: { statements: { total: 2, covered: 2 } } })

    const badKey = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { '../escape.ts': entry() },
      repoRoot: '/repo',
    })
    expect(badKey.invalid).toContainEqual(expect.objectContaining({ code: 'path-traversal' }))

    const noAddedLines = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'modified', addedLines: [] } },
      coverage: { 'src/a.ts': entry() },
    })
    expect(noAddedLines.totals.statements.total).toBe(0)

    // A bare parsed map (no {map} wrapper) is accepted, and an empty declared
    // source resolves to null so the object is reported unmappable.
    const bareMap = { map: parseSourceMap({ version: 3, sources: [''], names: [], mappings: 'AAAA' }) }
    const emptySource = judgeDiffCoverage({
      changes: { 'src/a.ts': { status: 'added' } },
      coverage: { 'dist/z.js': { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {}, fnMap: {}, f: {} } },
      sourceMaps: new Map([['dist/z.js', bareMap.map]]),
      scopeFiles: new Set(['dist/z.js']),
    })
    expect(emptySource.unverified).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'unmappable-position' })]))

    // Renderer branches for a diagnostic judgement without a manifest and for
    // unverified entries without detail.
    const diagnostic = emptyDiffResult({ invalid: [] })
    diagnostic.verdict = 'DIAGNOSTIC'
    diagnostic.unverified.push({ file: 'src/u.ts', code: 'missing-coverage-entry' })
    const rendered = renderDiffCoverage({ ...diagnostic, manifest: undefined } as never).join('\n')
    expect(rendered).toContain('UNVERIFIED src/u.ts: missing-coverage-entry')
    expect(rendered).toContain('test execution gate NOT_RUN')
    expect(() => parseDiffArgs(['--source-map'])).toThrow(/expects <generatedPath>/)
  })
})
