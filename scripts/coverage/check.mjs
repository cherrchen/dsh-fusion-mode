#!/usr/bin/env node
/**
 * Enforce the coverage baseline and the scope contract.
 *
 * The check answers four questions that a percentage cannot:
 *   1. Is every executable file under a declared root classified by the
 *      manifest? (scope problems)
 *   2. Did every in-scope file actually appear in the report? (a file that is
 *      silently absent would shrink the denominator)
 *   3. Does any in-scope file carry an unapproved coverage-ignore directive?
 *   4. Did any previously covered unit regress, or did the in-scope file set
 *      drift without a fresh baseline?
 *
 * Usage:
 *   node scripts/coverage/check.mjs [--report-dir <dir>] [--json]
 *
 * Exit codes: 0 pass, 1 regression, 2 scope problem.
 *
 * @module scripts/coverage/check
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, loadManifest, resolveScope } from './scope.mjs'
import { buildReport, loadProviderReport, parseArgs as parseCollectArgs } from './collect.mjs'

const METRICS = ['statements', 'branches', 'functions', 'lines']
const BASELINE_PATH = join(REPO_ROOT, 'scripts', 'coverage', 'baseline.json')

/**
 * Parse this script's command line.
 * @param argv - process arguments after the script path.
 * @returns the parsed options.
 */
export function parseArgs(argv) {
  const options = { ...parseCollectArgs(argv.filter(argument => argument !== '--json')), json: argv.includes('--json') }
  return options
}

/**
 * Scan in-scope files for coverage-ignore directives.
 *
 * @param files - repository-relative paths to scan.
 * @param manifest - parsed scope manifest holding the approved list.
 * @param repoRoot - repository root.
 * @returns the unapproved findings and the approved hits that were observed.
 */
export function scanIgnoreDirectives(files, manifest, repoRoot = REPO_ROOT) {
  const patterns = manifest.ignoreDirectivePolicy?.directivePatterns ?? []
  const approved = new Set((manifest.ignoreDirectivePolicy?.approved ?? []).map(entry => entry.file + '#' + entry.directive))
  const unapproved = []
  const observedApproved = []
  for (const file of files) {
    const text = readFileSync(join(repoRoot, file), 'utf8')
    const lines = text.split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      const hit = patterns.find(pattern => line.includes(pattern))
      if (hit === undefined) continue
      const key = file + '#' + hit
      const entry = { file, line: index + 1, directive: hit, text: line.trim() }
      if (approved.has(key)) observedApproved.push(entry)
      else unapproved.push(entry)
    }
  }
  return { unapproved, observedApproved }
}

/**
 * Compare the fresh report against the recorded baseline.
 *
 * Regression means a previously covered unit is no longer covered, or the set
 * of in-scope files changed without a refreshed baseline. Aggregate percentage
 * movement is never the criterion.
 * @param options - comparison inputs.
 * @param options.report - fresh coverage report.
 * @param options.baseline - recorded baseline, or undefined when absent.
 * @returns the findings.
 */
export function compareBaseline({ report, baseline }) {
  const findings = []
  if (baseline === undefined) {
    findings.push({ code: 'baseline-missing', detail: 'no recorded baseline at scripts/coverage/baseline.json' })
    return findings
  }
  for (const [domainId, domain] of Object.entries(report.domains)) {
    const recorded = baseline.domains?.[domainId]
    if (recorded === undefined) {
      findings.push({ code: 'baseline-domain-missing', domain: domainId })
      continue
    }
    const recordedFiles = new Set(Object.keys(recorded.files ?? {}))
    const currentFiles = new Set(domain.files.map(entry => entry.file))
    for (const file of currentFiles) {
      if (!recordedFiles.has(file)) findings.push({ code: 'file-added', domain: domainId, file, detail: 'refresh the baseline in the same change that adds a covered file' })
    }
    for (const file of recordedFiles) {
      if (!currentFiles.has(file)) findings.push({ code: 'file-removed', domain: domainId, file, detail: 'refresh the baseline in the same change that removes a file' })
    }
    for (const entry of domain.files) {
      const prior = recorded.files?.[entry.file]
      if (prior === undefined) continue
      if (!entry.measured) {
        findings.push({ code: 'file-not-measured', domain: domainId, file: entry.file })
        continue
      }
      for (const metric of METRICS) {
        if (entry[metric].covered < (prior[metric]?.covered ?? 0)) {
          findings.push({
            code: 'covered-regression',
            domain: domainId,
            file: entry.file,
            metric,
            detail: (prior[metric]?.covered ?? 0) + ' -> ' + entry[metric].covered,
          })
        }
        if (entry[metric].total < (prior[metric]?.total ?? 0)) {
          findings.push({
            code: 'denominator-shrink',
            domain: domainId,
            file: entry.file,
            metric,
            detail: (prior[metric]?.total ?? 0) + ' -> ' + entry[metric].total,
          })
        }
      }
    }
  }
  return findings
}

/**
 * Run the complete check.
 * @param options - check inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.manifestPath - scope manifest to check against.
 * @param options.baselinePath - recorded baseline to compare with.
 * @returns the verdict object.
 */
export function runCheck({ repoRoot = REPO_ROOT, reportDir = 'coverage', manifestPath = undefined, baselinePath = BASELINE_PATH } = {}) {
  const manifest = manifestPath === undefined ? loadManifest() : loadManifest(manifestPath)
  const scope = resolveScope({ manifest, repoRoot })
  const findings = []
  if (scope.problems.length > 0) {
    findings.push({ code: 'scope-problem', detail: JSON.stringify(scope.problems) })
  }
  const providerFiles = loadProviderReport(join(repoRoot, reportDir), repoRoot)
  const report = buildReport({ manifest, providerFiles, scope, repoRoot })
  for (const domain of Object.values(report.domains)) {
    for (const file of domain.notMeasured) findings.push({ code: 'file-not-measured', domain: domain.id, file })
  }
  const ignore = scanIgnoreDirectives(scope.domains.flatMap(domain => domain.included), manifest, repoRoot)
  for (const entry of ignore.unapproved) {
    findings.push({ code: 'unapproved-ignore', file: entry.file, line: entry.line, directive: entry.directive })
  }
  const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : undefined
  findings.push(...compareBaseline({ report, baseline }))
  const scopeFailure = findings.some(finding => finding.code === 'scope-problem' || finding.code === 'file-not-measured')
  return {
    verdict: findings.length === 0 ? 'PASS' : scopeFailure ? 'SCOPE-FAIL' : 'REGRESSION-FAIL',
    findings,
    report,
    observedApprovedIgnores: ignore.observedApproved,
  }
}

/** Entry point. */
function main() {
  const options = parseArgs(process.argv.slice(2))
  let verdict
  try {
    verdict = runCheck({ reportDir: options.reportDir })
  } catch (error) {
    console.error('coverage check could not run: ' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 2
    return
  }
  if (options.json) {
    console.log(JSON.stringify({
      verdict: verdict.verdict,
      gate: 'coverage-only',
      testExecutionGate: 'separate',
      findings: verdict.findings,
    }, null, 2))
  } else {
    for (const domain of Object.values(verdict.report.domains)) {
      console.log(domain.id + ': files=' + domain.fileCount + ' measured=' + domain.measuredFileCount)
      for (const metric of METRICS) {
        const value = domain[metric]
        console.log('  ' + metric + ' ' + value.covered + '/' + value.total + ' (' + value.pct.toFixed(2) + '%)' + (value.complete ? ' COMPLETE' : ''))
      }
    }
    console.log('coverage gate: measures coverage completeness and anti-regression only; test execution is a separate gate')
    console.log('verdict: ' + verdict.verdict)
    for (const finding of verdict.findings) console.log('  - ' + JSON.stringify(finding))
  }
  process.exitCode = verdict.verdict === 'PASS' ? 0 : verdict.verdict === 'SCOPE-FAIL' ? 2 : 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
