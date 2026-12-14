#!/usr/bin/env node
/**
 * Collect the coverage domain report from one identified run.
 *
 * A coverage report is evidence only for the run that produced it. This step
 * therefore consumes a verified sealed run manifest and refuses to build a
 * report without one; the identity sidecar it writes is derived from the run
 * manifest identity, never recomputed here. Reassigning identity during
 * collection would make a report look like it belongs to source it never
 * measured.
 *
 * The statistical domains are emitted separately (Product / Engineering), with
 * exact counts and per-file detail, and the test execution gate is reported
 * next to - never instead of - the coverage evidence identity.
 *
 * Usage:
 *   node scripts/coverage/collect.mjs [--report-dir <dir>] [--write-baseline]
 *   node scripts/coverage/collect.mjs --scope-only
 *
 * `--write-baseline` requires a sealed formal run (test execution gate PASS)
 * and writes the CANDIDATE baseline; it never writes the accepted baseline and
 * never touches the historical `baseline.json`.
 *
 * @module scripts/coverage/collect
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadManifest, REPO_ROOT, resolveScope } from './scope.mjs'
import { verifyRunManifest } from './run-manifest.mjs'
import { HISTORICAL_BASELINE_STATUS, buildCandidateBaseline, writeCandidateBaseline } from './baseline.mjs'

const METRICS = ['statements', 'branches', 'functions', 'lines']
const DEFAULT_REPORT_DIR = 'coverage'
const IDENTITY_EXIT_CODE = 3
const ERROR_EXIT_CODE = 2

/**
 * Build one coded error for a refused collection.
 * @param code - machine-readable code.
 * @param message - human-readable detail.
 * @param detail - optional structured detail.
 * @returns the error.
 */
export function collectionError(code, message, detail = undefined) {
  const error = new Error(message)
  error.name = 'CoverageCollectionError'
  error.code = code
  if (detail !== undefined) error.detail = detail
  return error
}

/**
 * Parse the small command line this script accepts.
 * @param argv - process arguments after the script path.
 * @returns the parsed options.
 */
export function parseArgs(argv) {
  const options = { reportDir: DEFAULT_REPORT_DIR, writeBaseline: false, scopeOnly: false, allowDiagnostic: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--write-baseline') {
      options.writeBaseline = true
      continue
    }
    if (argument === '--allow-diagnostic') {
      options.allowDiagnostic = true
      continue
    }
    if (argument === '--scope-only') {
      options.scopeOnly = true
      continue
    }
    if (argument === '--report-dir') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error('--report-dir requires a value')
      options.reportDir = value
      index += 1
      continue
    }
    if (argument.startsWith('--report-dir=')) {
      options.reportDir = argument.slice('--report-dir='.length)
      continue
    }
    throw new Error('unknown argument: ' + argument)
  }
  return options
}

/** Build an empty metric accumulator. */
function emptyMetric() {
  return { covered: 0, total: 0, skipped: 0 }
}

/** Add one Istanbul per-file metric entry into an accumulator. */
function addMetric(target, entry) {
  if (entry === undefined) return
  target.covered += entry.covered ?? 0
  target.total += entry.total ?? 0
  target.skipped += entry.skipped ?? 0
}

/**
 * Compute the exact completion state of one metric.
 *
 * A metric is complete only when the covered count equals the total count.
 * No percentage rounding can turn an incomplete metric into a complete one.
 * @param metric - accumulated covered/total counts.
 * @returns the metric with derived percentage fields.
 */
export function summarizeMetric(metric) {
  const pct = metric.total === 0 ? 100 : (metric.covered / metric.total) * 100
  return {
    covered: metric.covered,
    total: metric.total,
    skipped: metric.skipped,
    uncovered: metric.total - metric.covered,
    pct: Math.round(pct * 10000) / 10000,
    complete: metric.covered === metric.total,
  }
}

/**
 * Load the provider's per-file summary report.
 * @param reportDir - absolute report directory.
 * @param repoRoot - repository root stripped from the provider's absolute keys.
 * @returns a map from repository-relative path to its raw metric entries.
 */
export function loadProviderReport(reportDir, repoRoot = REPO_ROOT) {
  const path = join(reportDir, 'coverage-summary.json')
  if (!existsSync(path)) {
    throw collectionError('report-missing', 'missing coverage summary report: ' + path + ' (run the identified coverage run first)')
  }
  let raw
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw collectionError('report-unreadable', 'cannot parse ' + path + ': ' + String(error))
  }
  const files = new Map()
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'total') continue
    const file = key.startsWith(repoRoot) ? key.slice(repoRoot.length).split('\\').join('/').replace(/^\//u, '') : key
    files.set(file, value)
  }
  return files
}

/**
 * Fingerprint the exact source identity of a set of files.
 *
 * The fingerprint covers the declared path and the byte content of every file,
 * so a report produced from different source can never be compared with it.
 * @param files - repository-relative paths.
 * @param repoRoot - repository root.
 * @returns a sha256 hex digest.
 */
export function sourceFingerprint(files, repoRoot = REPO_ROOT) {
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    hash.update(file)
    hash.update('\u0000')
    hash.update(readFileSync(join(repoRoot, file)))
    hash.update('\u0000')
  }
  return hash.digest('hex')
}

/**
 * Build one domain's aggregate report.
 * @param domain - resolved domain from the scope report.
 * @param providerFiles - provider per-file metrics.
 * @returns the domain report with exact counts and per-file detail.
 */
export function summarizeDomain(domain, providerFiles) {
  const totals = Object.fromEntries(METRICS.map(metric => [metric, emptyMetric()]))
  const files = []
  const notMeasured = []
  for (const file of domain.included) {
    const entry = providerFiles.get(file)
    if (entry === undefined) {
      notMeasured.push(file)
      files.push({
        file,
        measured: false,
        statements: summarizeMetric(emptyMetric()),
        branches: summarizeMetric(emptyMetric()),
        functions: summarizeMetric(emptyMetric()),
        lines: summarizeMetric(emptyMetric()),
      })
      continue
    }
    const fileMetrics = Object.fromEntries(METRICS.map(metric => [metric, emptyMetric()]))
    for (const metric of METRICS) {
      addMetric(totals[metric], entry[metric])
      addMetric(fileMetrics[metric], entry[metric])
    }
    files.push({
      file,
      measured: true,
      ...Object.fromEntries(METRICS.map(metric => [metric, summarizeMetric(fileMetrics[metric])])),
    })
  }
  return {
    id: domain.id,
    label: domain.label,
    fileCount: domain.included.length,
    measuredFileCount: domain.included.length - notMeasured.length,
    excluded: domain.excluded,
    notMeasured,
    ...Object.fromEntries(METRICS.map(metric => [metric, summarizeMetric(totals[metric])])),
    files,
  }
}

/**
 * Build the complete coverage report from a provider report and the scope manifest.
 * @param options - report inputs.
 * @param options.manifest - parsed scope manifest.
 * @param options.providerFiles - provider per-file metrics.
 * @param options.scope - resolved scope classification.
 * @param options.repoRoot - repository root.
 * @param options.tool - tool identity block recorded in the report.
 * @param options.sourceFingerprint - source fingerprint taken from the run manifest; computed only when omitted.
 * @param options.run - run identity context recorded in the report.
 * @returns the report object.
 */
export function buildReport({ manifest, providerFiles, scope, repoRoot = REPO_ROOT, tool = {}, sourceFingerprint: fingerprint = undefined, run = {} }) {
  const domains = {}
  for (const domain of scope.domains) {
    domains[domain.id] = summarizeDomain(domain, providerFiles)
  }
  const allIncluded = scope.domains.flatMap(domain => domain.included)
  return {
    reportVersion: 1,
    manifestVersion: manifest.manifestVersion,
    tool,
    run,
    sourceFingerprint: fingerprint ?? sourceFingerprint(allIncluded, repoRoot),
    scopeProblems: scope.problems,
    outOfLanguage: scope.outOfLanguage,
    domains,
  }
}

/**
 * Derive the report identity sidecar from a verified sealed run manifest.
 *
 * Every identity field is copied from the run manifest; nothing here inspects
 * the source tree again. The returned object stays compatible with the merge
 * contract (sourceFingerprint, scopeManifestFingerprint, provider,
 * providerVersion, transformation, platform, node, harness) while adding the
 * run binding and the separate test execution gate.
 * @param options - identity inputs.
 * @param options.manifest - verified sealed run manifest.
 * @param options.scope - resolved scope classification.
 * @param options.repoRoot - repository root used only to bind the manifest path.
 * @returns the report identity sidecar.
 */
export function buildReportIdentityFromManifest({ manifest, scope, repoRoot = REPO_ROOT }) {
  const identity = manifest.identity
  if (identity === null || typeof identity !== 'object' || typeof identity.coverageSourceFingerprint !== 'string') {
    throw collectionError('run-identity-missing', 'the sealed run manifest carries no source identity')
  }
  const scopeFileCount = scope.domains.reduce((total, domain) => total + domain.included.length, 0)
  const recordedFileCount = identity.fileCounts?.coverageSource
  if (typeof recordedFileCount === 'number' && recordedFileCount !== scopeFileCount) {
    throw collectionError('scope-drift', 'the sealed run measured ' + String(recordedFileCount) + ' source files but the current scope has ' + String(scopeFileCount), {
      recordedFileCount,
      scopeFileCount,
    })
  }
  const transformation = identity.transformationContract ?? {}
  return {
    identityVersion: 1,
    producedBy: 'scripts/coverage/run.mjs',
    harness: identity.tool?.harness ?? 'vitest',
    runId: manifest.runId,
    manifestVersion: manifest.manifestVersion,
    runManifestStatus: manifest.status,
    runManifestPath: join(repoRoot, manifest.reportDir ?? 'coverage', 'run-manifest.json'),
    sealedAt: manifest.finishedAt,
    testExecutionGate: manifest.execution?.testExecutionGate ?? 'NOT_RUN',
    sourceFingerprint: identity.coverageSourceFingerprint,
    coverageSourceFingerprint: identity.coverageSourceFingerprint,
    productSourceFingerprint: identity.productSourceFingerprint,
    engineeringSourceFingerprint: identity.engineeringSourceFingerprint,
    testHarnessFingerprint: identity.testHarnessFingerprint,
    scopeManifestFingerprint: identity.scopeManifestFingerprint,
    scopePolicyFingerprint: identity.scopePolicyFingerprint ?? null,
    scopeResolvedFingerprint: identity.scopeResolvedFingerprint ?? null,
    coverageConfigurationFingerprint: identity.coverageConfigurationFingerprint,
    lockfileFingerprint: identity.lockfileFingerprint,
    provider: transformation.provider ?? 'unknown',
    providerVersion: transformation.providerVersion ?? 'unknown',
    transformation: transformation.transformation ?? 'unknown',
    sourceMaps: transformation.sourceMaps === true,
    includeUnloadedFiles: transformation.includeUnloadedFiles === true,
    mappingContract: transformation.mappingContract ?? 'unknown',
    transformationContract: transformation,
    platform: String(identity.tool?.platform ?? 'unknown') + '-' + String(identity.tool?.arch ?? 'unknown'),
    node: identity.tool?.node ?? 'unknown',
    tool: identity.tool ?? {},
    fileCount: scopeFileCount,
  }
}

/** Render one metric row as markdown. */
function metricRow(name, metric) {
  return '| ' + name + ' | ' + metric.covered + ' | ' + metric.total + ' | ' + metric.uncovered + ' | ' + metric.pct.toFixed(2) + '% | ' + (metric.complete ? 'yes' : 'no') + ' |'
}

/**
 * Render the domain summary as markdown.
 * @param report - coverage report.
 * @returns the markdown document.
 */
export function renderSummaryMarkdown(report) {
  const lines = ['# Coverage summary', '', 'Source fingerprint: `' + report.sourceFingerprint + '`', '']
  for (const domain of Object.values(report.domains)) {
    lines.push('## ' + domain.label + ' (' + domain.id + ')', '')
    lines.push('Files in scope: ' + domain.fileCount + ' (measured ' + domain.measuredFileCount + ')', '')
    lines.push('| Metric | Covered | Total | Uncovered | Percent | Complete |')
    lines.push('| --- | ---: | ---: | ---: | ---: | :---: |')
    for (const metric of METRICS) lines.push(metricRow(metric, domain[metric]))
    lines.push('')
    if (domain.notMeasured.length > 0) {
      lines.push('NOT MEASURED (' + domain.notMeasured.length + '):', '')
      for (const file of domain.notMeasured) lines.push('- ' + file)
      lines.push('')
    }
  }
  return lines.join('\n') + '\n'
}

/**
 * Read the raw Istanbul report (`coverage-final.json`) if present.
 * @param reportDir - absolute report directory.
 * @returns the parsed report and any read problem.
 */
export function readCoverageFinal(reportDir) {
  const path = join(reportDir, 'coverage-final.json')
  if (!existsSync(path)) return { coverage: null, error: 'missing coverage-final.json in ' + reportDir }
  try {
    return { coverage: JSON.parse(readFileSync(path, 'utf8')), error: null }
  } catch (error) {
    return { coverage: null, error: 'cannot parse coverage-final.json: ' + String(error) }
  }
}

/**
 * Read one required coverage report, throwing the exact collection problem.
 * @param reportDir - absolute report directory.
 * @returns the parsed report.
 */
export function readCoverageFinalOrThrow(reportDir) {
  const { coverage, error } = readCoverageFinal(reportDir)
  if (coverage === null) throw collectionError('report-missing', String(error))
  return coverage
}

/** Resolve the scope manifest a collection run classifies with. */
export function resolveCollectionManifest({ scopeManifestPath = undefined, repoRoot = REPO_ROOT } = {}) {
  return scopeManifestPath === undefined ? loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json')) : loadManifest(scopeManifestPath)
}

/**
 * Build the tool and run context of one collected report from its sealed run.
 * @param sealed - verified sealed run manifest.
 * @param manifest - parsed scope manifest.
 * @param absoluteReportDir - report directory used for the manifest path.
 * @returns the tool identity and run context recorded on the report.
 */
export function collectionReportContext(sealed, manifest, absoluteReportDir) {
  const identityTool = sealed.identity?.tool ?? {}
  return {
    tool: {
      vitest: identityTool.vitest ?? 'unknown',
      coverageProvider: identityTool.coverageProvider ?? 'unknown',
      provider: sealed.identity?.transformationContract?.provider ?? manifest.measurement.provider,
      node: identityTool.node ?? process.version,
      platform: String(identityTool.platform ?? process.platform) + '-' + String(identityTool.arch ?? process.arch),
    },
    run: {
      runId: sealed.runId,
      status: sealed.status,
      startedAt: sealed.startedAt,
      finishedAt: sealed.finishedAt,
      testExecutionGate: sealed.execution?.testExecutionGate ?? 'NOT_RUN',
      testSuiteCompleteness: sealed.execution?.testSuiteCompleteness ?? 'NOT_RUN',
      coverageEvidenceIntegrity: sealed.execution?.coverageEvidenceIntegrity ?? 'NOT_RUN',
      formalBaselineEligibility: sealed.execution?.formalBaselineEligibility ?? 'NOT_RUN',
      testPlan: sealed.execution?.plan?.kind ?? 'unclassified',
      manifestPath: join(absoluteReportDir, 'run-manifest.json'),
    },
  }
}

/**
 * Describe one refused collection for the command line.
 * @param error - the thrown value.
 * @returns the stable code, message and optional structured detail.
 */
export function collectionFailure(error) {
  return {
    code: error instanceof Error && typeof error.code === 'string' ? error.code : 'collection-error',
    message: error instanceof Error ? error.message : String(error),
    detail: error instanceof Error ? error.detail : undefined,
  }
}

/** Build the structured detail recorded when a baseline write is refused. */
export function collectionRefusalDetail(collected) {
  return {
    testExecutionGate: collected.verification.testExecutionGate,
    testSuiteCompleteness: collected.verification.testSuiteCompleteness,
    coverageEvidenceIntegrity: collected.verification.coverageEvidenceIntegrity,
    formalBaselineEligibility: collected.verification.formalBaselineEligibility,
    testPlan: collected.manifest.execution?.plan ?? null,
    formalProblems: collected.verification.formalProblems ?? [],
    counts: collected.manifest.execution?.counts ?? null,
  }
}

/**
 * Collect one coverage report without writing anything yet.
 *
 * A report is built only from a verified sealed run manifest. A sealed report
 * whose test execution gate failed can still be collected for diagnosis, but
 * it can never seed a baseline: `writeBaseline` requires the formal gate.
 * @param options - collection inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.scopeManifestPath - scope manifest to classify with.
 * @param options.producedAt - report generation timestamp.
 * @returns the verified run, report, identity sidecar and any candidate baseline.
 */
export function collectCoverage({
  repoRoot = REPO_ROOT,
  reportDir = DEFAULT_REPORT_DIR,
  scopeManifestPath = undefined,
  producedAt = new Date().toISOString(),
} = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  const manifest = resolveCollectionManifest({ scopeManifestPath, repoRoot })
  const scope = resolveScope({ manifest, repoRoot })
  if (scope.problems.length > 0) {
    throw collectionError('scope-problem', 'the scope manifest does not classify every executable file', scope.problems)
  }
  const verification = verifyRunManifest({ repoRoot, reportDir })
  if (!verification.ok || verification.manifest === null) {
    throw collectionError('identity-fail', 'the coverage report is not backed by a verified sealed run manifest', verification.problems)
  }
  const sealed = verification.manifest
  const providerFiles = loadProviderReport(absoluteReportDir, repoRoot)
  const context = collectionReportContext(sealed, manifest, absoluteReportDir)
  const report = buildReport({
    manifest,
    providerFiles,
    scope,
    repoRoot,
    tool: context.tool,
    sourceFingerprint: sealed.identity.coverageSourceFingerprint,
    run: context.run,
  })
  const identity = buildReportIdentityFromManifest({ manifest: sealed, scope, repoRoot })
  return { verification, manifest: sealed, report, identity, providerFiles, absoluteReportDir, scope, producedAt }
}

/**
 * Collect and persist the domain report, the manifest-derived identity sidecar
 * and, on request, the candidate baseline.
 * @param options - collection inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.scopeManifestPath - scope manifest to classify with.
 * @param options.writeBaseline - write the candidate baseline (formal run only).
 * @param options.candidateBaselinePath - candidate baseline destination.
 * @returns the collection result with the written paths.
 */
export function runCollection({
  repoRoot = REPO_ROOT,
  reportDir = DEFAULT_REPORT_DIR,
  scopeManifestPath = undefined,
  writeBaseline = false,
  candidateBaselinePath = undefined,
  producedAt = new Date().toISOString(),
  allowDiagnostic = false,
} = {}) {
  const collected = collectCoverage({ repoRoot, reportDir, scopeManifestPath, producedAt })
  const absoluteReportDir = collected.absoluteReportDir
  mkdirSync(absoluteReportDir, { recursive: true })
  writeFileSync(join(absoluteReportDir, 'domain-summary.json'), JSON.stringify(collected.report, null, 2) + '\n')
  writeFileSync(join(absoluteReportDir, 'domain-summary.md'), renderSummaryMarkdown(collected.report))
  const identityPath = join(absoluteReportDir, 'report-identity.json')
  writeFileSync(identityPath, JSON.stringify(collected.identity, null, 2) + '\n')
  let baseline = null
  if (writeBaseline) {
    if (collected.verification.formal !== true && !allowDiagnostic) {
      throw collectionError(
        'not-formal-run',
        'refusing to write a baseline from a run that is not formal-baseline eligible: test execution gate ' + String(collected.verification.testExecutionGate)
          + ', test suite completeness ' + String(collected.verification.testSuiteCompleteness)
          + ', coverage evidence integrity ' + String(collected.verification.coverageEvidenceIntegrity)
          + ', formal baseline eligibility ' + String(collected.verification.formalBaselineEligibility)
          + ' (pass --allow-diagnostic only for a diagnostic candidate that can never be accepted)',
        collectionRefusalDetail(collected),
      )
    }
    const coverage = readCoverageFinalOrThrow(absoluteReportDir)
    const candidate = buildCandidateBaseline({
      manifest: collected.manifest,
      scope: collected.scope,
      coverage,
      providerFiles: collected.providerFiles,
      repoRoot,
      generatedAt: producedAt,
      allowDiagnostic,
    })
    // The candidate path is repository-relative by default: a synthetic
    // checkout must never write the real repository's baseline files.
    const destination = candidateBaselinePath ?? join(repoRoot, 'scripts', 'coverage', 'baseline.candidate.json')
    const path = writeCandidateBaseline(candidate, { path: destination })
    baseline = { path, runId: candidate.measurementContext.runId, candidate }
  }
  return { ...collected, identityPath, baseline }
}

/**
 * Render the collected domains and the separately reported gates.
 * @param result - result of {@link runCollection}.
 * @returns the summary lines.
 */
export function renderCollectionSummary(result) {
  const lines = []
  for (const domain of Object.values(result.report.domains)) {
    lines.push(domain.id + ': files=' + domain.fileCount + '/' + domain.measuredFileCount + ' measured')
    for (const metric of METRICS) {
      const value = domain[metric]
      lines.push('  ' + metric + ': ' + value.covered + '/' + value.total + ' (' + value.pct.toFixed(2) + '%)' + (value.complete ? ' COMPLETE' : ''))
    }
  }
  const execution = result.manifest.execution ?? {}
  lines.push('coverage evidence identity: SEALED runId=' + String(result.manifest.runId))
  lines.push('  source fingerprint: ' + String(result.identity.sourceFingerprint))
  lines.push('  manifest: ' + join(result.absoluteReportDir, 'run-manifest.json'))
  lines.push('  report identity: ' + result.identityPath + ' (derived from the run manifest, not recomputed)')
  lines.push('test plan: ' + String(execution.plan?.kind ?? 'unclassified'))
  lines.push('test execution gate: ' + String(execution.testExecutionGate ?? 'NOT_RUN')
    + ' (exit code ' + String(execution.exitCode) + '; ' + JSON.stringify(execution.counts ?? null) + ')')
  lines.push('test suite completeness: ' + String(execution.testSuiteCompleteness ?? 'NOT_RUN'))
  lines.push('coverage evidence integrity: ' + String(execution.coverageEvidenceIntegrity ?? 'NOT_RUN'))
  lines.push('formal baseline eligibility: ' + String(execution.formalBaselineEligibility ?? 'NOT_RUN'))
  for (const problem of execution.formalEligibilityProblems ?? []) lines.push('  formal eligibility problem: ' + JSON.stringify(problem))
  lines.push('test execution success, test suite completeness, coverage evidence integrity and formal baseline eligibility are reported separately; none substitutes for another')
  if (result.baseline !== null) {
    lines.push('baseline: CANDIDATE written to ' + result.baseline.path)
    lines.push('  BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED) runId=' + result.baseline.runId)
    lines.push('  accept only through scripts/coverage/baseline.mjs accept --reference <approval>; ' + HISTORICAL_BASELINE_STATUS)
  } else if (!result.writeBaselineRequested) {
    lines.push('baseline: none written (pass --write-baseline to generate the CANDIDATE baseline; ' + HISTORICAL_BASELINE_STATUS + ')')
  }
  return lines
}

/**
 * Run the command line.
 *
 * `repoRoot` and `manifestPath` exist so the command path can be exercised
 * against a synthetic checkout; production calls use the module defaults.
 * @param argv - process arguments after the script path.
 * @param options - execution overrides.
 * @param options.repoRoot - repository root; defaults to the module root.
 * @param options.manifestPath - scope manifest path override.
 * @returns the process exit code.
 */
export function main(argv = process.argv.slice(2), { repoRoot = REPO_ROOT, manifestPath = undefined } = {}) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error('coverage collect refused: ' + String(error))
    return ERROR_EXIT_CODE
  }
  if (options.scopeOnly) {
    const manifest = resolveCollectionManifest({ scopeManifestPath: manifestPath, repoRoot })
    const scope = resolveScope({ manifest, repoRoot })
    if (scope.problems.length > 0) {
      console.error('scope problems: ' + JSON.stringify(scope.problems, null, 2))
      return ERROR_EXIT_CODE
    }
    for (const domain of scope.domains) {
      console.log(domain.id + ': in-scope=' + domain.included.length + ' excluded=' + domain.excluded.length)
      for (const entry of domain.excluded) console.log('  excluded ' + entry.file + ' — ' + entry.reason)
    }
    for (const entry of scope.outOfLanguage) console.log('out-of-language ' + entry.file + ' [' + entry.language + ']')
    for (const entry of scope.nonSource) console.log('non-source ' + entry.file)
    console.log('scope: OK (' + scope.candidates.length + ' files under declared roots)')
    return 0
  }
  let result
  try {
    result = runCollection({
      repoRoot,
      reportDir: options.reportDir,
      writeBaseline: options.writeBaseline,
      allowDiagnostic: options.allowDiagnostic,
      scopeManifestPath: manifestPath,
    })
  } catch (error) {
    const failure = collectionFailure(error)
    console.error('coverage collection refused [' + failure.code + ']: ' + failure.message)
    if (failure.detail !== undefined) console.error(JSON.stringify(failure.detail, null, 2))
    if (failure.code === 'identity-fail') return IDENTITY_EXIT_CODE
    return ERROR_EXIT_CODE
  }
  result.writeBaselineRequested = options.writeBaseline
  for (const line of renderCollectionSummary(result)) console.log(line)
  if (result.baseline?.candidate?.diagnosticOnly === true) {
    console.log('WARNING: diagnostic candidate written; the test execution gate is ' + String(result.baseline.candidate.testExecutionGate) + ' and this candidate can never be accepted. Regenerate it from a formal sealed run.')
  }
  return 0
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main()
