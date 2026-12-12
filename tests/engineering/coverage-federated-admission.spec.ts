import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { createRegistry, mergeIntoRegistry, normalizeLayerReport } from '../../scripts/coverage/canonical-registry.mjs'
import { evaluateCoverageHistory } from '../../scripts/coverage/check.mjs'
import { evaluateObligations } from '../../scripts/coverage/federated-policy.mjs'
import { collectFederatedLayer, executionMatrix, main, runPlatformPilot, testResults } from '../../scripts/coverage/formal-evidence.mjs'
import { fileDigest } from '../../scripts/coverage/layers/node-subprocess.mjs'
import { MANIFEST_FILENAME } from '../../scripts/coverage/run-manifest.mjs'

const repoRoot = realpathSync(process.cwd())
const file = 'scripts/sample.mjs'
const temporary: string[] = []

function workspace(prefix: string): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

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

/** Write one file of a synthetic checkout, creating its parent directories. */
function write(tree: string, name: string, content: string): void {
  const target = join(tree, name)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, content)
}

/** Build the minimal scope manifest a synthetic checkout needs for an identity. */
function scopeManifest() {
  return {
    manifestVersion: 1,
    measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
    domains: [],
    outOfLanguageScope: [],
    nonSourceContent: [],
    plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
    wholeRepositoryAudit: {
      executableExtensions: [],
      exclusions: [],
      categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
    },
  }
}

/**
 * Create a scratch Git checkout with a sealed-run stand-in runner and one legacy
 * packed-lane driver that fails, so federated collection stops before a real run.
 */
function scratchCheckout(): string {
  const work = workspace('federated-admission-')
  const root = join(work, 'repo')
  mkdirSync(root)
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(scopeManifest()))
  write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }))
  write(root, 'tests/engineering/coverage-federated-admission.spec.ts', 'export const synthetic = true\n')
  write(root, 'scripts/coverage/run.mjs', [
    "import { mkdirSync, writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    'import { classifyTestPlan, sealRun, startRun } from ' + JSON.stringify(pathToFileURL(join(repoRoot, 'scripts/coverage/run-manifest.mjs')).href),
    'const root = process.cwd()',
    'const argv = process.argv.slice(2)',
    'const reportDir = argv[argv.indexOf("--report-dir") + 1]',
    'const directory = join(root, reportDir)',
    'mkdirSync(directory, { recursive: true })',
    "const plan = classifyTestPlan(['tests/engineering/coverage-federated-admission.spec.ts'])",
    "startRun({ repoRoot: root, reportDir, command: 'synthetic', argv: [], plan })",
    'writeFileSync(join(directory, "coverage-final.json"), ' + JSON.stringify('{}\n') + ')',
    'writeFileSync(join(directory, "coverage-summary.json"), ' + JSON.stringify('{}\n') + ')',
    'const counts = { testFiles: 1, testSuites: 1, total: 1, passed: 1, failed: 0, skipped: 0, todo: 0, success: true }',
    'const results = ' + JSON.stringify({
      numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
      numPendingTests: 0, numTodoTests: 0, success: true,
      testResults: [{ name: 'SYNTHETIC_SUITE', status: 'passed', assertionResults: [{ title: 'synthetic', status: 'passed' }] }],
    }),
    'results.testResults[0].name = join(root, "tests/engineering/coverage-federated-admission.spec.ts")',
    'writeFileSync(join(directory, "vitest-results.json"), JSON.stringify(results))',
    'sealRun({ repoRoot: root, reportDir, exitCode: 0, counts, plan })',
  ].join('\n'))
  write(root, 'scripts/e2e/m7-web.mjs', 'process.exitCode = 7\n')
  mkdirSync(join(root, 'evidence'))
  return root
}


/** Build the rich scope manifest a scratch pilot checkout needs. */
function pilotManifest() {
  return {
    manifestVersion: 1,
    measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
    domains: [{
      id: 'engineering', label: 'Engineering', roots: ['scripts', 'tests'],
      includes: ['scripts/**/*.mjs', 'tests/**/*.ts'],
      excludes: [{ pattern: 'scripts/e2e/m7-web.mjs', reason: 'synthetic packed-lane driver' }],
    }],
    outOfLanguageScope: [],
    nonSourceContent: [{ pattern: 'scripts/coverage/*.json', reason: 'fixture configuration' }],
    plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
    wholeRepositoryAudit: {
      exclusions: [{
        id: 'driver', label: 'Driver', kind: 'both', patterns: ['scripts/e2e/m7-web.mjs'], reason: 'synthetic packed-lane driver',
        statisticalDomain: { domain: 'engineering', role: 'excluded' },
      }],
      categories: [{
        id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'fixture',
        statisticalDomain: { domain: 'engineering', role: 'included' },
      }],
    },
  }
}

/**
 * Create a scratch checkout whose packed lane succeeds, so a pilot reaches the
 * provider inventory with a real node layer and an incomplete coverage inventory.
 */
function pilotCheckout(): string {
  const root = scratchCheckout()
  write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(pilotManifest()))
  write(root, 'tests/a.spec.ts', 'export const a = 1\n')
  for (const module of ['browser.mjs', 'cdp.mjs', 'session-log.mjs']) {
    mkdirSync(join(root, 'scripts', 'e2e'), { recursive: true })
    writeFileSync(join(root, 'scripts', 'e2e', module), readFileSync(join(repoRoot, 'scripts', 'e2e', module)))
  }
  write(root, 'scripts/e2e/m7-web.mjs', [
    "import { createHash } from 'node:crypto'",
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    "import { gzipSync } from 'node:zlib'",
    "const browser = await import(new URL('./browser.mjs', import.meta.url).href)",
    "const log = await import(new URL('./session-log.mjs', import.meta.url).href)",
    "console.log(JSON.stringify([browser.escapeForPgrep('a.b'), log.turnBoundary([], null)]))",
    'const out = process.env.DSH_FUSION_E2E_EVIDENCE',
    'mkdirSync(out, { recursive: true })',
    "const tarball = join(out, 'candidate.tgz')",
    'writeFileSync(tarball, gzipSync(Buffer.alloc(1024)))',
    "const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')",
    "writeFileSync(join(out, 'checks.json'), JSON.stringify({ checks: 46, failures: [], packed: { file: tarball, sha256: digest } }))",
    "writeFileSync(join(out, 'browser-run.json'), JSON.stringify({ ok: true }))",
  ].join('\n'))
  return root
}

describe('federated obligations and execution matrix', () => {
  const namedTest = { file: 'tests/x.spec.ts', title: 'runs', status: 'passed' }

  it('satisfies platform obligations from named tests, source statement counts and any-quantifiers', () => {
    const named = { id: 'T', platforms: ['darwin'], lane: 'vitest', quantifier: 'PLATFORM_SPECIFIC', test: [namedTest.file, namedTest.title] }
    expect(evaluateObligations([{ platform: 'darwin', lane: 'vitest', digest: 'a', tests: [namedTest] }], [named])[0]).toMatchObject({ id: 'T', verdict: 'PASS' })
    expect(evaluateObligations([{ platform: 'darwin', lane: 'vitest', digest: 'a', tests: [{ ...namedTest, status: 'failed' }] }], [named])[0]?.verdict).toBe('FAIL')
    expect(evaluateObligations([{ platform: 'linux', lane: 'vitest', digest: 'b', tests: [namedTest] }], [named])[0]?.verdict).toBe('INCOMPLETE')

    const source = 'packages/host/src/x.ts'
    const sourceRule = { id: 'S', platforms: ['win32'], lane: 'vitest', quantifier: 'PLATFORM_SPECIFIC', source }
    const covered = new Map([[source, { s: { 0: 0, 1: 2 } }]])
    const uncovered = new Map([[source, { s: { 0: 0, 1: 0 } }]])
    expect(evaluateObligations([{ platform: 'win32', lane: 'vitest', digest: 'c', report: covered }], [sourceRule])[0]?.verdict).toBe('PASS')
    expect(evaluateObligations([{ platform: 'win32', lane: 'vitest', digest: 'c', report: uncovered }], [sourceRule])[0]?.verdict).toBe('FAIL')
    expect(evaluateObligations([{ platform: 'win32', lane: 'vitest', digest: 'c', report: new Map() }], [sourceRule])[0]?.verdict).toBe('FAIL')

    const anyRule = { id: 'A', platforms: ['darwin', 'linux'], lane: 'vitest', quantifier: 'PLATFORM_ANY', source }
    expect(evaluateObligations([{ platform: 'darwin', lane: 'vitest', digest: 'd', report: covered }], [anyRule])[0]?.verdict).toBe('PASS')
  })

  it('records the digests of the inputs that satisfy each required matrix row', () => {
    const inputs = [{ platform: 'darwin', lane: 'vitest', digest: 'a' }, { platform: 'linux', lane: 'm7-stop', digest: 'b' }]
    const rows = executionMatrix(inputs, [{ platform: 'darwin', lane: 'vitest' }, { platform: 'win32', lane: 'vitest' }])
    expect(rows[0]).toEqual({ platform: 'darwin', lane: 'vitest', verdict: 'PASS', evidence: ['a'] })
    expect(rows[1]).toEqual({ platform: 'win32', lane: 'vitest', verdict: 'INCOMPLETE', evidence: [] })
  })
})

describe('federated test-result admission', () => {
  it('folds recorded suite paths on Windows and refuses a duplicated suite', () => {
    const directory = workspace('federated-results-')
    const results = (names: string[]) => writeFileSync(join(directory, 'vitest-results.json'), JSON.stringify({
      testResults: names.map(name => ({ name, assertionResults: [{ title: 'ok', status: 'passed' }] })),
    }))
    results(['C:\\Checkout\\tests\\a.spec.ts'])
    expect(testResults(directory, 'C:\\Checkout', 'win32')).toEqual([{ file: 'tests/a.spec.ts', title: 'ok', status: 'passed' }])
    results(['C:\\Checkout\\tests\\a.spec.ts', 'c:\\checkout\\tests\\A.spec.ts'])
    expect(() => testResults(directory, 'C:\\Checkout', 'win32')).toThrow(/duplicate Vitest result file/)
  })
})

describe('canonical registry admission', () => {
  it('refuses a file URL that carries a host, query or fragment', () => {
    const options = { files: [file], root: '/repo', platform: 'linux' }
    expect(() => normalizeLayerReport({ 'file://host/repo/scripts/sample.mjs': fileEntry() }, options)).toThrow(/unrecognized file URL/)
    expect(() => normalizeLayerReport({ 'file:///repo/scripts/sample.mjs?raw=1': fileEntry() }, options)).toThrow(/unrecognized file URL/)
  })

  it('folds a Windows drive letter and keeps POSIX file URLs untouched', () => {
    expect(normalizeLayerReport({ 'file:///C:/Repo/scripts/sample.mjs': fileEntry() }, { files: [file], root: 'C:/Repo', platform: 'win32' }).get(file)?.path).toBe(file)
    expect(normalizeLayerReport({ 'file:///tmp/repo/scripts/sample.mjs': fileEntry() }, { files: [file], root: '/tmp/repo', platform: 'linux' }).get(file)?.path).toBe(file)
  })

  it('refuses counts for a file outside the canonical registry', () => {
    const existing = 'scripts/coverage/canonical-registry.mjs'
    const registry = createRegistry({ inventory: { [existing]: fileEntry(existing) }, files: [existing], repoRoot, mappingContract: 'provider-v1' })
    expect(() => mergeIntoRegistry(registry, [{ report: new Map([['scripts/coverage/merge.mjs', fileEntry('scripts/coverage/merge.mjs')]]) }]))
      .toThrow(/coverage outside registry/)
    const extended = { ...fileEntry(existing), statementMap: { ...fileEntry(existing).statementMap, 2: span(4) }, s: { 0: 0, 1: 0, 2: 0 } }
    expect(() => mergeIntoRegistry(registry, [{ report: new Map([[existing, extended]]), complete: true }]))
      .toThrow(/incomplete object inventory/)
  })
})

describe('federated check admission', () => {
  it('fails the identity gate when a sealed runner claims a missing coverage report', () => {
    const repository = workspace('federated-check-')
    const result = evaluateCoverageHistory({
      repoRoot: repository,
      reportDir: 'coverage',
      verification: { ok: true, formal: true, problems: [], manifest: { identity: {} } },
      admittedReport: { providerFiles: new Map() },
    })
    expect(result.verdict).toBe('IDENTITY-FAIL')
    expect(result.identity.problems).toContainEqual(expect.objectContaining({ code: 'report-unreadable' }))
  })
})

describe('federated scratch collection', () => {
  it('writes one federated layer manifest from a sealed scratch checkout and refuses both invalid lanes', async () => {
    const scratch = scratchCheckout()
    const directory = join(scratch, 'evidence', 'vitest')
    const manifest = await collectFederatedLayer({ lane: 'vitest', directory, repoRoot: scratch })
    expect(manifest).toMatchObject({ schemaVersion: 1, layer: 'vitest', scenario: 'vitest', collector: 'sealed-vitest-run/v1', root: scratch })
    const sealed = JSON.parse(readFileSync(join(directory, MANIFEST_FILENAME), 'utf8'))
    expect(manifest.layerId).toBe(sealed.runId)
    expect(manifest.runSha256).toBe(fileDigest(join(directory, MANIFEST_FILENAME)))
    expect(manifest.environment).toEqual(sealed.environment)
    await expect(collectFederatedLayer({ lane: 'm6-sandbox', directory: join(scratch, 'evidence', 'stop'), repoRoot: scratch }))
      .rejects.toThrow(/E2E execution failed/)
    await expect(collectFederatedLayer({ lane: 'chromium', directory: join(scratch, 'evidence', 'none'), repoRoot: scratch }))
      .rejects.toThrow(/unknown federated lane/)
  })

  it('stops a scratch pilot when its provider inventory cannot describe the scope', async () => {
    const scratch = pilotCheckout()
    await expect(runPlatformPilot(join(scratch, 'evidence', 'pilot'), scratch)).rejects.toThrow(/incomplete provider inventory/)
  })

  it('stops a scratch pilot at the packed lane and refuses evidence outside the recorded checkout', async () => {
    const scratch = scratchCheckout()
    await expect(runPlatformPilot(join(scratch, 'evidence', 'pilot'), scratch)).rejects.toThrow(/E2E execution failed/)
    const work = workspace('federated-pilot-outside-')
    await expect(main(['pilot', join(work, 'outside')])).rejects.toThrow(/Vitest evidence must be within the repository/)
  })

  it('validates the argument arity of the remaining subcommands', async () => {
    await expect(main(['build', 'only-index'])).rejects.toThrow(/usage: pilot/)
    await expect(main(['verify', 'index', 'tarball', 'set', 'extra'])).rejects.toThrow(/usage: pilot/)
  })
})
