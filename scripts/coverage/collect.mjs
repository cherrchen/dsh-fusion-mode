#!/usr/bin/env node
/**
 * Collect the coverage baseline.
 *
 * Reads the provider's machine-readable report, joins it with the scope
 * manifest, and emits the two statistical domains separately. The emitted
 * baseline records exact counts (never a rounded percentage), a per-file
 * breakdown for gap tracking, and a source fingerprint so that a report can
 * only ever be compared with the source identity it was produced from.
 *
 * Usage:
 *   node scripts/coverage/collect.mjs [--report-dir <dir>] [--write-baseline]
 *
 * @module scripts/coverage/collect
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, resolveScope, loadManifest } from './scope.mjs'
import { buildReportIdentity } from './merge.mjs'

const METRICS = ['statements', 'branches', 'functions', 'lines']
const DEFAULT_REPORT_DIR = 'coverage'
const BASELINE_PATH = join(REPO_ROOT, 'scripts', 'coverage', 'baseline.json')

/**
 * Parse the small command line this script accepts.
 * @param argv - process arguments after the script path.
 * @returns the parsed options.
 */
export function parseArgs(argv) {
  const options = { reportDir: DEFAULT_REPORT_DIR, writeBaseline: false, scopeOnly: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--write-baseline') {
      options.writeBaseline = true
      continue
    }
    if (argument === '--scope-only') {
      options.scopeOnly = true
      continue
    }
    if (argument === '--report-dir') {
      options.reportDir = argv[index + 1] ?? DEFAULT_REPORT_DIR
      index += 1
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
    throw new Error('missing coverage summary report: ' + path + ' (run pnpm test:coverage first)')
  }
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  const files = new Map()
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'total') continue
    const file = key.startsWith(repoRoot) ? key.slice(repoRoot.length).split('\\').join('/').replace(/^\//, '') : key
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
 * @returns the report object.
 */
export function buildReport({ manifest, providerFiles, scope, repoRoot = REPO_ROOT, tool = {} }) {
  const domains = {}
  for (const domain of scope.domains) {
    domains[domain.id] = summarizeDomain(domain, providerFiles)
  }
  const allIncluded = scope.domains.flatMap(domain => domain.included)
  return {
    reportVersion: 1,
    manifestVersion: manifest.manifestVersion,
    tool,
    sourceFingerprint: sourceFingerprint(allIncluded, repoRoot),
    scopeProblems: scope.problems,
    outOfLanguage: scope.outOfLanguage,
    domains,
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
 * Read one installed package version.
 * @param name - package name resolved from the repository root.
 * @returns the installed version, or 'missing' when it cannot be read.
 */
function installedVersion(name) {
  try {
    return JSON.parse(readFileSync(join(REPO_ROOT, 'node_modules', name, 'package.json'), 'utf8')).version
  } catch {
    return 'missing'
  }
}

/** Entry point. */
function main() {
  const options = parseArgs(process.argv.slice(2))
  const reportDir = join(REPO_ROOT, options.reportDir)
  mkdirSync(reportDir, { recursive: true })
  const manifest = loadManifest()
  const scope = resolveScope({ manifest })
  if (scope.problems.length > 0) {
    console.error('scope problems: ' + JSON.stringify(scope.problems, null, 2))
    process.exitCode = 2
    return
  }
  if (options.scopeOnly) {
    for (const domain of scope.domains) {
      console.log(domain.id + ': in-scope=' + domain.included.length + ' excluded=' + domain.excluded.length)
      for (const entry of domain.excluded) console.log('  excluded ' + entry.file + ' — ' + entry.reason)
    }
    for (const entry of scope.outOfLanguage) console.log('out-of-language ' + entry.file + ' [' + entry.language + ']')
    for (const entry of scope.nonSource) console.log('non-source ' + entry.file)
    console.log('scope: OK (' + scope.candidates.length + ' files under declared roots)')
    return
  }
  const providerFiles = loadProviderReport(reportDir)
  const tool = {
    vitest: installedVersion('vitest'),
    coverageProvider: installedVersion('@vitest/coverage-v8'),
    provider: manifest.measurement.provider,
    node: process.version,
    platform: process.platform + '-' + process.arch,
  }
  const report = buildReport({ manifest, providerFiles, scope, tool })
  writeFileSync(join(reportDir, 'domain-summary.json'), JSON.stringify(report, null, 2) + '\n')
  writeFileSync(join(reportDir, 'domain-summary.md'), renderSummaryMarkdown(report))
  // The identity sidecar is what makes this report mergeable: it binds the
  // counts to one exact source identity and one exact scope manifest.
  const identity = buildReportIdentity({ manifest, scope, tool: { ...tool, harness: 'vitest' } })
  writeFileSync(join(reportDir, 'report-identity.json'), JSON.stringify(identity, null, 2) + '\n')
  if (options.writeBaseline) {
    const baseline = {
      baselineVersion: 1,
      note: 'Machine-readable coverage baseline. Update only with fresh measurements of the same source identity.',
      measurementContext: manifest.measurement.initialBaselineRecord ?? null,
      gateSeparation: manifest.measurement.gateSeparation ?? null,
      tool,
      sourceFingerprint: report.sourceFingerprint,
      domains: Object.fromEntries(
        Object.entries(report.domains).map(([id, domain]) => [
          id,
          {
            fileCount: domain.fileCount,
            excludedCount: domain.excluded.length,
            ...Object.fromEntries(METRICS.map(metric => [metric, { covered: domain[metric].covered, total: domain[metric].total, uncovered: domain[metric].uncovered }])),
            files: Object.fromEntries(
              domain.files.map(entry => [
                entry.file,
                Object.fromEntries(METRICS.map(metric => [metric, { covered: entry[metric].covered, total: entry[metric].total }])),
              ]),
            ),
          },
        ]),
      ),
    }
    writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n')
  }
  for (const domain of Object.values(report.domains)) {
    console.log(domain.id + ': files=' + domain.fileCount + '/' + domain.measuredFileCount + ' measured')
    for (const metric of METRICS) {
      const value = domain[metric]
      console.log('  ' + metric + ': ' + value.covered + '/' + value.total + ' (' + value.pct.toFixed(2) + '%)' + (value.complete ? ' COMPLETE' : ''))
    }
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
