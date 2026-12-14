/**
 * Coverage run identity and lifecycle.
 *
 * A coverage number is only evidence for the exact source, test harness and
 * configuration that produced it. This module makes that identity a first-class
 * artefact of the measuring run instead of something a later collection step
 * reassigns:
 *
 *   capture identity -> start run -> execute the provider -> verify the
 *   identity did not move -> seal the report digests and the execution result
 *
 * Consumers (collect, check, merge, diff coverage) must verify a sealed
 * manifest before they trust a report. A report whose manifest is missing,
 * unreadable, invalidated, digest-mismatched or bound to a different source
 * identity is refused rather than silently accepted.
 *
 * The worktree may be dirty: identity is bound to the content of the measured
 * files, never to a Git SHA alone. The Git state is recorded as provenance.
 *
 * @module scripts/coverage/run-manifest
 */

import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadManifest, resolveScope } from './scope.mjs'

/** Repository root, derived from this module's location. */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** Version of the run manifest schema written by this module. */
export const MANIFEST_VERSION = 1

/** File name of the manifest inside the report directory. */
export const MANIFEST_FILENAME = 'run-manifest.json'

/** Report files a sealed run must contain; two are required, one is optional. */
export const REQUIRED_REPORT_FILES = ['coverage-final.json', 'coverage-summary.json']

/** Report files recorded when the provider produced them. */
export const OPTIONAL_REPORT_FILES = ['lcov.info', 'vitest-results.json']

/** The provider JSON test report: required evidence for a formal run. */
export const TEST_RESULTS_FILE = 'vitest-results.json'

/** A formal run executes the configured complete test plan without a forwarded selector. */
export const TEST_PLAN_FULL = 'full-suite'

/** A run that forwarded test selectors; it is real evidence, but only diagnostic. */
export const TEST_PLAN_PARTIAL = 'partial'

/** A run whose forwarded arguments cannot be classified safely; never formal. */
export const TEST_PLAN_UNSUPPORTED = 'unsupported'

/**
 * Classify the forwarded Vitest arguments as a test plan contract.
 *
 * The completeness of a formal run is decided by the argument contract, not by
 * a hard-coded count of test files or cases: an argument that can change which
 * tests execute makes the run partial, and an argument that can replace the
 * reporting or harness surface makes it unsupported. Partial and unsupported
 * runs remain legitimate diagnostic evidence; they can never become a formal
 * baseline.
 * @param forwardedArgs - Vitest arguments forwarded after the literal --.
 * @returns the plan kind, the forwarded arguments and one reason per selector.
 */
export function classifyTestPlan(forwardedArgs = []) {
  const reasons = []
  for (const argument of forwardedArgs) {
    if (typeof argument !== 'string' || argument.length === 0) {
      reasons.push({ code: 'empty-forwarded-argument', argument: String(argument) })
      continue
    }
    if (!argument.startsWith('-')) {
      reasons.push({ code: 'test-file-selection', argument })
      continue
    }
    const flag = argument.split('=')[0]
    if (flag === '-t' || flag === '--testNamePattern') reasons.push({ code: 'test-name-filter', argument })
    else if (flag === '--shard') reasons.push({ code: 'shard-selection', argument })
    else if (flag === '--project') reasons.push({ code: 'project-selection', argument })
    else if (flag === '--exclude') reasons.push({ code: 'test-exclusion', argument })
    else if (flag === '--dir') reasons.push({ code: 'directory-selection', argument })
    else if (flag === '--changed' || flag === '--related') reasons.push({ code: 'changed-only-selection', argument })
    else if (flag === '--only') reasons.push({ code: 'only-selection', argument })
    else if (flag === '--bail') reasons.push({ code: 'early-exit', argument })
    else if (flag === '-c' || flag === '--config') reasons.push({ code: 'config-replacement', argument })
    else if (flag === '--reporter' || flag === '--outputFile' || flag.startsWith('--coverage.reportsDirectory') || flag.startsWith('--coverage.include') || flag.startsWith('--coverage.exclude') || flag.startsWith('--coverage.enabled') || flag.startsWith('--coverage.all')) reasons.push({ code: 'report-control-override', argument })
    else if (flag === '--watch' || flag === '--standalone' || flag === '--ui' || flag === '--update' || flag === '-u') reasons.push({ code: 'watch-or-write-mode', argument })
    else if (flag.startsWith('--setupFiles') || flag.startsWith('--environment') || flag.startsWith('--pool') || flag.startsWith('--globalSetup')) reasons.push({ code: 'harness-override', argument })
    else reasons.push({ code: 'unclassified-forwarded-argument', argument })
  }
  const unsupported = reasons.some(reason => reason.code === 'report-control-override' || reason.code === 'watch-or-write-mode' || reason.code === 'harness-override' || reason.code === 'unclassified-forwarded-argument' || reason.code === 'empty-forwarded-argument')
  const kind = reasons.length === 0 ? TEST_PLAN_FULL : unsupported ? TEST_PLAN_UNSUPPORTED : TEST_PLAN_PARTIAL
  return { kind, forwardedArgs: [...forwardedArgs], reasons }
}


/**
 * Identity fields that must match for a report to describe the current target.
 *
 * These are compared between the start and the seal of one run (drift), and
 * between a sealed run and a later consumer (target identity).
 */
export const STRICT_IDENTITY_FIELDS = [
  'productSourceFingerprint',
  'engineeringSourceFingerprint',
  'coverageSourceFingerprint',
  'testHarnessFingerprint',
  'scopeManifestFingerprint',
  'scopePolicyFingerprint',
  'scopeResolvedFingerprint',
  'coverageConfigurationFingerprint',
  'lockfileFingerprint',
  'transformationContract',
]

/** Identity fields recorded for provenance but never required to match across platforms. */
export const VARIABLE_IDENTITY_FIELDS = ['tool']

/** Default configuration files whose bytes define the effective coverage configuration. */
const CONFIGURATION_FILES = ['vitest.config.ts', 'scripts/coverage/vitest-coverage-options.mjs', 'scripts/coverage/scope.manifest.json']

/** Default harness files: every test input plus the test runner configuration. */
const HARNESS_ROOT = 'tests'
const HARNESS_FILES = ['vitest.config.ts']

/**
 * Hash one buffer or string with sha256.
 * @param data - buffer or string to hash.
 * @returns the hex digest.
 */
export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

/** Convert one absolute path to the repository-relative posix form. */
function repoRelative(absolutePath, repoRoot) {
  return relative(repoRoot, absolutePath).split(sep).join(posix.sep)
}

/**
 * Fingerprint a set of files by path and byte content.
 *
 * Sorting makes the digest order-independent, and the NUL separators make the
 * path/content boundaries unambiguous.
 * @param files - repository-relative posix paths.
 * @param repoRoot - repository root.
 * @returns the sha256 hex digest.
 */
export function fingerprintFiles(files, repoRoot = REPO_ROOT) {
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    hash.update(file)
    hash.update('\u0000')
    hash.update(readFileSync(join(repoRoot, file)))
    hash.update('\u0000')
  }
  return hash.digest('hex')
}

/** Walk one repository-relative root and return every regular file below it. */
function walkRelativeRoot(rootRelative, repoRoot) {
  const absolute = join(repoRoot, rootRelative)
  if (!existsSync(absolute)) return []
  const stack = [absolute]
  const files = []
  while (stack.length > 0) {
    const directory = stack.pop()
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const absoluteEntry = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue
        stack.push(absoluteEntry)
        continue
      }
      if (!entry.isFile()) continue
      files.push(repoRelative(absoluteEntry, repoRoot))
    }
  }
  files.sort()
  return files
}

/**
 * Read one installed package version from the repository's node_modules.
 * @param name - package name.
 * @param repoRoot - repository root.
 * @returns the installed version, or 'missing'.
 */
export function installedVersion(name, repoRoot = REPO_ROOT) {
  try {
    return JSON.parse(readFileSync(join(repoRoot, 'node_modules', name, 'package.json'), 'utf8')).version
  } catch {
    try {
      return JSON.parse(readFileSync(join(repoRoot, 'node_modules', '.pnpm', 'node_modules', name, 'package.json'), 'utf8')).version
    } catch {
      return 'missing'
    }
  }
}

/**
 * Capture the provenance of the working tree.
 *
 * A dirty tree keeps its content identity (the fingerprints), so this is
 * recorded evidence rather than an acceptance gate.
 * @param repoRoot - repository root.
 * @returns the commit, branch, dirty flag and a digest of the porcelain status.
 */
export function captureGitState(repoRoot = REPO_ROOT) {
  const run = (args) => {
    try {
      return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return null
    }
  }
  const commit = run(['rev-parse', 'HEAD'])
  const branch = run(['rev-parse', '--abbrev-ref', 'HEAD'])
  const status = run(['status', '--porcelain=v1'])
  return {
    commit,
    branch,
    dirty: status !== null && status.length > 0,
    statusDigest: status === null ? null : sha256(status),
  }
}

/**
 * Canonical policy view of one scope manifest.
 *
 * This is the identity of the coverage *rules*: which roots, include and
 * exclude patterns, categories, planned declarations and ignore obligations the
 * manifest declares. It deliberately excludes nothing policy-relevant, so two
 * manifests with different rules never share a policy fingerprint; file bytes
 * or ordering of unrelated metadata cannot stand in for it.
 * @param manifest - parsed scope manifest.
 * @returns the canonical policy view.
 */
export function scopePolicyView(manifest) {
  const auditEntry = entry => ({
    id: entry.id ?? null,
    kind: entry.kind ?? null,
    patterns: [...(entry.patterns ?? [])],
    plannedPatterns: [...(entry.plannedPatterns ?? [])],
    statisticalDomain: entry.statisticalDomain ?? null,
    reason: entry.reason ?? null,
  })
  return {
    manifestVersion: manifest.manifestVersion ?? null,
    measurement: manifest.measurement ?? null,
    domains: (manifest.domains ?? []).map(domain => ({
      id: domain.id,
      label: domain.label ?? null,
      roots: [...(domain.roots ?? [])],
      includes: [...(domain.includes ?? [])],
      excludes: (domain.excludes ?? []).map(entry => ({ pattern: entry.pattern, reason: entry.reason ?? null })),
    })),
    outOfLanguageScope: (manifest.outOfLanguageScope ?? []).map(entry => ({ pattern: entry.pattern, language: entry.language ?? null, reason: entry.reason ?? null })),
    nonSourceContent: (manifest.nonSourceContent ?? []).map(entry => ({ pattern: entry.pattern, reason: entry.reason ?? null })),
    plannedScopeDeclarations: (manifest.plannedScopeDeclarations ?? []).map(entry => ({ kind: entry.kind, domain: entry.domain ?? null, pattern: entry.pattern, reason: entry.reason ?? null })),
    ignoreDirectivePolicy: {
      approved: (manifest.ignoreDirectivePolicy?.approved ?? []).map(entry => ({ file: entry.file ?? null, directive: entry.directive ?? null })),
      directivePatterns: [...(manifest.ignoreDirectivePolicy?.directivePatterns ?? [])],
    },
    wholeRepositoryAudit: {
      executableExtensions: [...(manifest.wholeRepositoryAudit?.executableExtensions ?? [])],
      exclusions: (manifest.wholeRepositoryAudit?.exclusions ?? []).map(auditEntry),
      categories: (manifest.wholeRepositoryAudit?.categories ?? []).map(auditEntry),
    },
    outOfScopeRoots: [...(manifest.outOfScopeRoots ?? [])],
  }
}

/**
 * Fingerprint the coverage policy of one scope manifest.
 * @param manifest - parsed scope manifest.
 * @returns the sha256 digest of the canonical policy view.
 */
export function scopePolicyFingerprint(manifest) {
  return sha256(JSON.stringify(scopePolicyView(manifest)))
}

/** Resolve the measurable file set of one scope manifest. */
function includedFilesByDomain(scope) {
  const domains = {}
  for (const domain of scope.domains) {
    domains[domain.id] = {
      included: [...domain.included].sort(),
      excluded: [...new Set(domain.excluded.map(entry => entry.file))].sort(),
    }
  }
  return domains
}

/**
 * Fingerprint the resolved scope of one target: which concrete files the current
 * policy measures in each domain.
 *
 * The policy fingerprint proves the rules; this fingerprint proves the resolved
 * file set the rules selected. A legal new file changes this fingerprint while a
 * historical comparison only needs the baseline's own file universe.
 * @param options - resolution inputs.
 * @param options.manifest - parsed scope manifest.
 * @param options.repoRoot - repository root.
 * @param options.scope - already resolved scope, when the caller has one.
 * @returns the resolved fingerprint, the per-domain file sets and scope problems.
 */
export function resolveScopeIdentity({ manifest, repoRoot = REPO_ROOT, scope = undefined } = {}) {
  const resolved = scope ?? resolveScope({ manifest, repoRoot })
  const domains = includedFilesByDomain(resolved)
  const fileCounts = {
    product: domains.product?.included.length ?? 0,
    engineering: domains.engineering?.included.length ?? 0,
  }
  return {
    fingerprint: sha256(JSON.stringify({ domains })),
    domains,
    fileCounts: { ...fileCounts, coverageSource: fileCounts.product + fileCounts.engineering },
    problems: resolved.problems,
  }
}

/** Coverage metrics recorded in a baseline object universe. */
const OBJECT_UNIVERSE_METRICS = ['statements', 'branches', 'functions', 'lines']

/**
 * Fingerprint the exact historical coverage-object universe of one baseline.
 *
 * The digest covers every measured file, its recorded source digest and every
 * covered object key of every metric, in a canonical order. It changes when a
 * baseline gains or loses an object or file, so a historical exception ledger
 * can name exactly the universe it was approved against.
 * @param baseline - parsed accepted baseline.
 * @returns the sha256 digest.
 */
export function historicalObjectUniverseFingerprint(baseline) {
  const hash = createHash('sha256')
  const domains = baseline?.domains ?? {}
  for (const domainId of Object.keys(domains).sort()) {
    const files = domains[domainId]?.files ?? {}
    for (const file of Object.keys(files).sort()) {
      const entry = files[file]
      hash.update(domainId)
      hash.update('\u0000')
      hash.update(file)
      hash.update('\u0000')
      hash.update(String(entry.sourceSha256 ?? ''))
      hash.update('\u0000')
      for (const metric of OBJECT_UNIVERSE_METRICS) {
        for (const key of [...(entry.objects?.covered?.[metric] ?? [])].sort()) {
          hash.update(metric)
          hash.update('\u0000')
          hash.update(key)
          hash.update('\u0000')
        }
      }
    }
  }
  return hash.digest('hex')
}

/**
 * Build the identity of one coverage target.
 *
 * @param options - identity inputs.
 * @param options.repoRoot - repository root.
 * @param options.manifest - parsed scope manifest, read from the manifest path when omitted.
 * @param options.manifestPath - scope manifest path.
 * @returns the identity block recorded at the start and verified at the seal.
 */
export function computeRunIdentity({ repoRoot = REPO_ROOT, manifest = undefined, manifestPath = undefined } = {}) {
  const resolvedManifest = manifest ?? (manifestPath === undefined ? loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json')) : loadManifest(manifestPath))
  const actualManifestPath = manifestPath ?? join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json')
  const scope = resolveScope({ manifest: resolvedManifest, repoRoot })
  const productFiles = scope.domains.find(domain => domain.id === 'product')?.included ?? []
  const engineeringFiles = scope.domains.find(domain => domain.id === 'engineering')?.included ?? []
  const coverageFiles = [...productFiles, ...engineeringFiles]
  const configurationFiles = CONFIGURATION_FILES.filter(file => existsSync(join(repoRoot, file)))
  const harnessFiles = [...HARNESS_FILES.filter(file => existsSync(join(repoRoot, file))), ...walkRelativeRoot(HARNESS_ROOT, repoRoot)]
  const measurement = resolvedManifest.measurement ?? {}
  const scopeIdentity = resolveScopeIdentity({ manifest: resolvedManifest, repoRoot, scope })
  return {
    productSourceFingerprint: fingerprintFiles(productFiles, repoRoot),
    engineeringSourceFingerprint: fingerprintFiles(engineeringFiles, repoRoot),
    coverageSourceFingerprint: fingerprintFiles(coverageFiles, repoRoot),
    testHarnessFingerprint: fingerprintFiles(harnessFiles, repoRoot),
    scopeManifestFingerprint: sha256(readFileSync(actualManifestPath)),
    scopePolicyFingerprint: scopePolicyFingerprint(resolvedManifest),
    scopeResolvedFingerprint: scopeIdentity.fingerprint,
    coverageConfigurationFingerprint: fingerprintFiles(configurationFiles, repoRoot),
    lockfileFingerprint: existsSync(join(repoRoot, 'pnpm-lock.yaml')) ? sha256(readFileSync(join(repoRoot, 'pnpm-lock.yaml'))) : 'missing',
    transformationContract: {
      provider: measurement.provider ?? 'unknown',
      tool: measurement.tool ?? 'unknown',
      providerVersion: installedVersion(measurement.tool ?? '@vitest/coverage-v8', repoRoot),
      transformation: 'vite-ts-instrument',
      sourceMaps: measurement.sourceMaps === true,
      includeUnloadedFiles: measurement.includeUnloadedFiles === true,
      mappingContract: 'vite-ts-instrument/source-map',
    },
    tool: {
      node: process.version,
      vitest: installedVersion('vitest', repoRoot),
      coverageProvider: installedVersion('@vitest/coverage-v8', repoRoot),
      platform: process.platform,
      arch: process.arch,
      harness: 'vitest',
    },
    fileCounts: {
      product: productFiles.length,
      engineering: engineeringFiles.length,
      coverageSource: coverageFiles.length,
      harness: harnessFiles.length,
    },
  }
}

/** Compare two identity blocks and name every strict field that moved. */
export function identityChanges(before, after) {
  const changes = []
  for (const field of STRICT_IDENTITY_FIELDS) {
    if (typeof before[field] === 'object' && before[field] !== null) {
      const left = JSON.stringify(before[field])
      const right = JSON.stringify(after[field])
      if (left !== right) changes.push({ field, expected: before[field], actual: after[field] })
      continue
    }
    if (before[field] !== after[field]) changes.push({ field, expected: before[field], actual: after[field] })
  }
  return changes
}

/** Path of the manifest inside one report directory. */
export function runManifestPath(reportDir) {
  return join(reportDir, MANIFEST_FILENAME)
}

/**
 * Write one run manifest atomically.
 * @param reportDir - report directory.
 * @param manifest - manifest object.
 */
export function writeRunManifest(reportDir, manifest) {
  mkdirSync(reportDir, { recursive: true })
  const target = runManifestPath(reportDir)
  const temporary = target + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(manifest, null, 2) + '\n')
  renameSync(temporary, target)
}

/**
 * Read one run manifest.
 * @param reportDir - report directory.
 * @returns the parsed manifest, or null when absent or unreadable.
 */
export function readRunManifest(reportDir) {
  const path = runManifestPath(reportDir)
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/**
 * Capture the initial identity and open one coverage run.
 *
 * The manifest is written with status `started` before the provider executes,
 * so a crash leaves explicit evidence that no sealed report exists.
 * @param options - start inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.command - the executed command line.
 * @param options.argv - the executed argument vector.
 * @param options.startedAt - start timestamp; defaults to now.
 * @returns the started manifest.
 */
export function startRun({ repoRoot = REPO_ROOT, reportDir = 'coverage', command = 'npx vitest run --coverage', argv = [], plan = undefined, startedAt = new Date().toISOString() } = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  const manifest = {
    manifestVersion: MANIFEST_VERSION,
    runId: randomUUID(),
    status: 'started',
    startedAt,
    finishedAt: null,
    command,
    argv,
    reportDir: reportDir.split(sep).join(posix.sep),
    git: captureGitState(repoRoot),
    identity: computeRunIdentity({ repoRoot }),
    execution: {
      exitCode: null,
      testExecutionGate: 'NOT_RUN',
      testSuiteCompleteness: 'NOT_RUN',
      coverageEvidenceIntegrity: 'NOT_RUN',
      formalBaselineEligibility: 'NOT_RUN',
      plan: plan ?? classifyTestPlan([]),
      counts: null,
      testResults: null,
      formalEligibilityProblems: [],
      durationMs: null,
    },
    reports: {},
    layers: ['vitest'],
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      ci: process.env.CI === 'true' || process.env.CI === '1',
    },
    limits: [],
    invalidatedReason: null,
  }
  writeRunManifest(absoluteReportDir, manifest)
  return manifest
}

/**
 * Digest the provider report files and record which ones exist.
 * @param reportDir - report directory.
 * @returns a map from file name to size and digest; required files are always present as entries.
 */
export function digestReportFiles(reportDir) {
  const reports = {}
  for (const file of [...REQUIRED_REPORT_FILES, ...OPTIONAL_REPORT_FILES]) {
    const path = join(reportDir, file)
    if (!existsSync(path)) continue
    const bytes = readFileSync(path)
    reports[file] = { sha256: sha256(bytes), bytes: bytes.length }
  }
  return reports
}

/**
 * Validate the normalized test counts of one provider report.
 *
 * Self-consistency is checked here, not a fixed expected number: the counts
 * must describe at least one executed test file and one executed test, the
 * outcome buckets must add up to the total, and the provider success flag must
 * agree with the failure count.
 * @param counts - counts parsed from the provider JSON test report.
 * @returns the problems; an empty array means the counts are self-consistent.
 */
export function validateTestCounts(counts) {
  if (counts === null || counts === undefined) {
    return [{ code: 'test-counts-unavailable', detail: 'the provider JSON test report is missing or unreadable' }]
  }
  const problems = []
  for (const field of ['testFiles', 'testSuites', 'total', 'passed', 'failed', 'skipped', 'todo']) {
    const value = counts[field]
    if (!Number.isInteger(value) || value < 0) problems.push({ code: 'test-counts-inconsistent', field, detail: String(field) + '=' + JSON.stringify(value) })
  }
  if (problems.length > 0) return problems
  if (counts.testFiles <= 0) problems.push({ code: 'test-counts-empty', detail: 'the provider executed no test file' })
  if (counts.total <= 0) problems.push({ code: 'test-counts-empty', detail: 'the provider executed no test' })
  const sum = counts.passed + counts.failed + counts.skipped + counts.todo
  if (sum !== counts.total) problems.push({ code: 'test-counts-inconsistent', detail: 'passed+failed+skipped+todo=' + String(sum) + ' but total=' + String(counts.total) })
  if (counts.success !== true && counts.success !== false) problems.push({ code: 'test-counts-inconsistent', detail: 'the provider success flag is not boolean' })
  else if (counts.success === false && counts.failed === 0) problems.push({ code: 'test-counts-inconsistent', detail: 'the provider reported success=false with zero failed tests' })
  return problems
}

/**
 * Read, digest-verify and parse the provider JSON test report.
 *
 * The report is the evidence that the sealed run executed a real test plan.
 * A missing file, a digest that does not match the sealed manifest, malformed
 * JSON, inconsistent counts or counts that differ from the sealed ones are all
 * recorded as problems; none of them is ever repaired.
 * @param options - evaluation inputs.
 * @param options.reportDir - absolute report directory.
 * @param options.reports - sealed report digests from the manifest.
 * @param options.counts - counts recorded on the manifest at seal time.
 * @returns the verification detail with its problems.
 */
export function evaluateTestResults({ reportDir, reports = {}, counts = null } = {}) {
  const result = { file: TEST_RESULTS_FILE, present: false, sha256: null, parsedCounts: null, problems: [] }
  const resultsPath = join(reportDir, TEST_RESULTS_FILE)
  if (!existsSync(resultsPath)) {
    result.problems.push({ code: 'test-results-missing', detail: 'no ' + TEST_RESULTS_FILE + ' in ' + reportDir })
    return result
  }
  const bytes = readFileSync(resultsPath)
  result.present = true
  result.sha256 = sha256(bytes)
  const recorded = reports[TEST_RESULTS_FILE]
  if (recorded === undefined) result.problems.push({ code: 'test-results-unsealed', detail: 'the sealed manifest has no digest for ' + TEST_RESULTS_FILE })
  else if (recorded.sha256 !== result.sha256) result.problems.push({ code: 'test-results-digest-mismatch', file: TEST_RESULTS_FILE, expected: recorded.sha256, actual: result.sha256 })
  let parsed
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    result.problems.push({ code: 'test-results-malformed', detail: 'cannot parse ' + TEST_RESULTS_FILE + ': ' + String(error) })
    return result
  }
  result.parsedCounts = {
    testFiles: Array.isArray(parsed.testResults) ? parsed.testResults.length : null,
    testSuites: typeof parsed.numTotalTestSuites === 'number' ? parsed.numTotalTestSuites : null,
    total: parsed.numTotalTests ?? null,
    passed: parsed.numPassedTests ?? null,
    failed: parsed.numFailedTests ?? null,
    skipped: parsed.numPendingTests ?? null,
    todo: parsed.numTodoTests ?? null,
    success: parsed.success,
  }
  for (const problem of validateTestCounts(result.parsedCounts)) result.problems.push({ ...problem })
  if (counts !== null && counts !== undefined) {
    for (const field of ['testFiles', 'testSuites', 'total', 'passed', 'failed', 'skipped', 'todo']) {
      if (counts[field] !== result.parsedCounts[field]) result.problems.push({ code: 'test-results-counts-mismatch', field, sealed: counts[field], report: result.parsedCounts[field] })
    }
    if (counts.success !== result.parsedCounts.success) result.problems.push({ code: 'test-results-counts-mismatch', field: 'success', sealed: counts.success, report: result.parsedCounts.success })
  }
  return result
}

/**
 * Close one coverage run: verify the target did not move and seal the reports.
 *
 * A moved identity, a missing required report or a failed provider execution is
 * recorded, never repaired: the manifest becomes `invalidated` and consumers
 * refuse it. Coverage produced by a failed test run is still sealed for
 * diagnosis, but the execution gate stays FAIL and is never reported as a
 * complete engineering verification.
 * @param options - seal inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.exitCode - provider process exit code.
 * @param options.counts - test result counts parsed from the provider output.
 * @param options.durationMs - wall duration of the executed run.
 * @param options.finishedAt - finish timestamp; defaults to now.
 * @returns the sealed manifest.
 */
export function sealRun({ repoRoot = REPO_ROOT, reportDir = 'coverage', exitCode = 1, counts = null, plan = undefined, durationMs = null, finishedAt = new Date().toISOString() } = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  const started = readRunManifest(absoluteReportDir)
  if (started === null) throw new Error('cannot seal a coverage run without its start manifest: ' + runManifestPath(absoluteReportDir))
  const after = computeRunIdentity({ repoRoot })
  const changes = identityChanges(started.identity, after)
  const reports = digestReportFiles(absoluteReportDir)
  const missingRequired = REQUIRED_REPORT_FILES.filter(file => reports[file] === undefined)
  const invalidatedReason = changes.length > 0
    ? { code: 'identity-drift', changes }
    : missingRequired.length > 0
      ? { code: 'report-missing', files: missingRequired }
      : null
  const effectivePlan = plan ?? started.execution?.plan ?? classifyTestPlan([])
  const testResults = evaluateTestResults({ reportDir: absoluteReportDir, reports, counts })
  const countProblems = validateTestCounts(counts)
  const failedTests = counts !== null && Number.isInteger(counts.failed) ? counts.failed : null
  const executionPassed = exitCode === 0 && countProblems.length === 0 && failedTests === 0 && counts.success === true
  const testExecutionGate = executionPassed ? 'PASS' : 'FAIL'
  const completenessProblems = []
  if (effectivePlan.kind !== TEST_PLAN_FULL) {
    completenessProblems.push({ code: effectivePlan.kind === TEST_PLAN_UNSUPPORTED ? 'test-plan-unsupported' : 'test-plan-partial', plan: effectivePlan })
  }
  completenessProblems.push(...testResults.problems)
  const testSuiteCompleteness = completenessProblems.length === 0 ? 'PASS' : 'FAIL'
  const coverageEvidenceIntegrity = invalidatedReason === null ? 'PASS' : 'FAIL'
  const formalEligibilityProblems = []
  if (testExecutionGate !== 'PASS') formalEligibilityProblems.push({ code: 'test-gate-failed', detail: 'the executed tests did not all pass (exit code ' + String(exitCode) + ')' })
  formalEligibilityProblems.push(...completenessProblems)
  if (coverageEvidenceIntegrity !== 'PASS') formalEligibilityProblems.push({ code: 'coverage-evidence-integrity-failed', detail: JSON.stringify(invalidatedReason) })
  const formalBaselineEligibility = formalEligibilityProblems.length === 0 ? 'PASS' : 'FAIL'
  const manifest = {
    ...started,
    status: invalidatedReason === null ? 'sealed' : 'invalidated',
    finishedAt,
    git: captureGitState(repoRoot),
    identity: after,
    execution: {
      exitCode,
      durationMs,
      plan: effectivePlan,
      testExecutionGate,
      testSuiteCompleteness,
      coverageEvidenceIntegrity,
      formalBaselineEligibility,
      formalEligibilityProblems,
      counts,
      testResults,
    },
    reports,
    invalidatedReason,
  }
  writeRunManifest(absoluteReportDir, manifest)
  return manifest
}

/**
 * Mark one started run invalidated without sealing a report (for an aborted run).
 * @param options - invalidation inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.code - machine-readable reason code.
 * @param options.detail - human-readable detail.
 * @returns the invalidated manifest, or null when no start manifest exists.
 */
export function invalidateRun({ repoRoot = REPO_ROOT, reportDir = 'coverage', code = 'aborted', detail = null } = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  const started = readRunManifest(absoluteReportDir)
  if (started === null) return null
  const manifest = {
    ...started,
    status: 'invalidated',
    finishedAt: new Date().toISOString(),
    invalidatedReason: { code, detail },
  }
  writeRunManifest(absoluteReportDir, manifest)
  return manifest
}

/**
 * Verify that a sealed manifest may be consumed for the current target.
 *
 * The result distinguishes "usable for diagnosis" from "formal evidence": a
 * sealed report produced by a failed test run can be inspected, but the test
 * execution gate stays FAIL and consumers must report it separately.
 * @param options - verification inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.manifest - an already parsed manifest; read from the report directory when omitted.
 * @param options.requireFormal - when true a failed test execution gate is a problem.
 * @returns the verdict, the problems and the manifest when it was readable.
 */
export function verifyRunManifest({ repoRoot = REPO_ROOT, reportDir = 'coverage', manifest = undefined, requireFormal = false } = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  const problems = []
  const parsed = manifest !== undefined ? manifest : readRunManifest(absoluteReportDir)
  if (parsed === null) {
    return { ok: false, usable: false, formal: false, problems: [{ code: 'manifest-missing', detail: 'no ' + MANIFEST_FILENAME + ' in ' + absoluteReportDir }], manifest: null }
  }
  if (parsed.manifestVersion !== MANIFEST_VERSION) {
    problems.push({ code: 'manifest-version-unsupported', detail: 'expected ' + String(MANIFEST_VERSION) + ', found ' + String(parsed.manifestVersion) })
  }
  if (parsed.status !== 'sealed') {
    problems.push({ code: parsed.status === 'invalidated' ? 'manifest-invalidated' : 'manifest-not-sealed', detail: JSON.stringify(parsed.invalidatedReason ?? null) })
  }
  const current = computeRunIdentity({ repoRoot })
  for (const change of identityChanges(parsed.identity ?? {}, current)) {
    problems.push({ code: 'identity-mismatch', field: change.field, expected: change.expected, actual: change.actual })
  }
  const reports = parsed.reports ?? {}
  for (const file of REQUIRED_REPORT_FILES) {
    if (reports[file] === undefined) {
      problems.push({ code: 'report-missing', file })
      continue
    }
    const path = join(absoluteReportDir, file)
    if (!existsSync(path)) {
      problems.push({ code: 'report-missing', file })
      continue
    }
    const bytes = readFileSync(path)
    if (sha256(bytes) !== reports[file].sha256) problems.push({ code: 'report-digest-mismatch', file, expected: reports[file].sha256, actual: sha256(bytes) })
  }
  const testResultsProblems = []
  const execution = parsed.execution ?? {}
  const plan = execution.plan ?? classifyTestPlan([])
  const formalProblems = []
  if (parsed.status !== 'sealed') formalProblems.push({ code: 'coverage-evidence-integrity-failed', detail: 'the manifest is not sealed' })
  if (problems.length > 0) {
    for (const problem of problems) formalProblems.push({ ...problem })
  }
  if (plan.kind !== TEST_PLAN_FULL) formalProblems.push({ code: plan.kind === TEST_PLAN_UNSUPPORTED ? 'test-plan-unsupported' : 'test-plan-partial', plan })
  if (execution.testExecutionGate !== 'PASS') formalProblems.push({ code: 'test-gate-failed', detail: 'the test execution gate is ' + String(execution.testExecutionGate ?? 'NOT_RUN') })
  const testResults = evaluateTestResults({ reportDir: absoluteReportDir, reports, counts: execution.counts ?? null })
  for (const problem of testResults.problems) testResultsProblems.push(problem)
  for (const problem of testResultsProblems) formalProblems.push(problem)
  if (execution.testSuiteCompleteness !== undefined && execution.testSuiteCompleteness !== 'PASS') formalProblems.push({ code: 'test-suite-incomplete', detail: 'the sealed run recorded testSuiteCompleteness=' + String(execution.testSuiteCompleteness) })
  if (execution.coverageEvidenceIntegrity !== undefined && execution.coverageEvidenceIntegrity !== 'PASS') formalProblems.push({ code: 'coverage-evidence-integrity-failed', detail: 'the sealed run recorded coverageEvidenceIntegrity=' + String(execution.coverageEvidenceIntegrity) })
  if (execution.formalBaselineEligibility !== undefined && execution.formalBaselineEligibility !== 'PASS') formalProblems.push({ code: 'formal-eligibility-recorded-fail', detail: 'the sealed run recorded formalBaselineEligibility=' + String(execution.formalBaselineEligibility) })
  const usable = parsed.status === 'sealed' && problems.length === 0
  const formal = usable && formalProblems.length === 0
  // Formal consumers may ask for the eligibility problems in the same list;
  // diagnostic consumers keep them separate so a sealed report stays usable.
  const reportedProblems = requireFormal && !formal ? [...problems, ...formalProblems] : problems
  return {
    ok: reportedProblems.length === 0,
    usable,
    formal,
    problems: reportedProblems,
    formalProblems,
    manifest: parsed,
    identity: parsed.identity ?? null,
    testExecutionGate: execution.testExecutionGate ?? 'NOT_RUN',
    testSuiteCompleteness: execution.testSuiteCompleteness ?? 'NOT_RUN',
    coverageEvidenceIntegrity: execution.coverageEvidenceIntegrity ?? 'NOT_RUN',
    formalBaselineEligibility: execution.formalBaselineEligibility ?? 'NOT_RUN',
    plan: plan,
    testResults,
  }
}

/**
* Render the human form of one verification verdict.
*
* The formal-problem list is optional: verifiers that return early (for
* example a missing manifest) have no formal evaluation to report.
* @param verdict - result of {@link verifyRunManifest}.
* @returns printable lines.
*/
export function renderVerifyVerdict(verdict) {
  const lines = []
  for (const problem of verdict.problems) lines.push('problem: ' + JSON.stringify(problem))
  for (const problem of verdict.formalProblems ?? []) lines.push('formal problem: ' + JSON.stringify(problem))
  lines.push('usable: ' + String(verdict.usable) + ' formal: ' + String(verdict.formal))
  lines.push('test execution gate: ' + String(verdict.testExecutionGate) + ' / test suite completeness: ' + String(verdict.testSuiteCompleteness) + ' / coverage evidence integrity: ' + String(verdict.coverageEvidenceIntegrity) + ' / formal baseline eligibility: ' + String(verdict.formalBaselineEligibility))
  return lines
}

/** CLI entry: print the current identity or verify one report directory. */
export function main(argv = process.argv.slice(2), { repoRoot = REPO_ROOT } = {}) {
  const json = argv.includes('--json')
  if (argv.includes('--print-identity')) {
    const identity = computeRunIdentity({})
    if (json) console.log(JSON.stringify(identity, null, 2))
    else for (const line of describeIdentity(identity)) console.log(line)
    return
  }
  if (argv.includes('--verify')) {
    const index = argv.indexOf('--report-dir')
    const reportDir = index === -1 ? 'coverage' : (argv[index + 1] ?? 'coverage')
    const verdict = verifyRunManifest({ repoRoot, reportDir })
    if (json) console.log(JSON.stringify(verdict, null, 2))
    else for (const line of renderVerifyVerdict(verdict)) console.log(line)
    process.exitCode = verdict.ok ? 0 : 2
    return
  }
  console.error('usage: node scripts/coverage/run-manifest.mjs --print-identity [--json] | --verify [--report-dir <dir>] [--json]')
  process.exitCode = 2
}

/**
 * Render the identity comparison as stable lines for human output.
 * @param identity - identity block.
 * @returns the lines.
 */
export function describeIdentity(identity) {
  return [
    'product source: ' + String(identity.productSourceFingerprint),
    'engineering source: ' + String(identity.engineeringSourceFingerprint),
    'coverage source: ' + String(identity.coverageSourceFingerprint),
    'test harness: ' + String(identity.testHarnessFingerprint),
    'scope manifest: ' + String(identity.scopeManifestFingerprint),
    'scope policy: ' + String(identity.scopePolicyFingerprint),
    'scope resolved: ' + String(identity.scopeResolvedFingerprint),
    'coverage configuration: ' + String(identity.coverageConfigurationFingerprint),
    'lockfile: ' + String(identity.lockfileFingerprint),
    'transformation: ' + JSON.stringify(identity.transformationContract),
  ]
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
