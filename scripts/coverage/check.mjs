#!/usr/bin/env node
/**
 * Enforce the object-level coverage baseline, the run identity and the scope contract.
 *
 * The check answers the questions a percentage cannot:
 *   1. Does this report belong to a verified sealed run of the current target?
 *      (run manifest identity, digests and sealed status)
 *   2. Is every executable file under a declared root classified, measured and
 *      free of unapproved coverage-ignore directives? (scope contract)
 *   3. Did any previously covered coverage OBJECT regress, did a denominator
 *      shrink, or did a file disappear without change evidence?
 *
 * The comparison is object-level when the baseline and the current run share
 * the same source identity (strict), and uses Git diff hunk evidence when the
 * source changed: reliably mapped unchanged objects are checked, objects inside
 * rewritten code or deleted files are recorded, and objects that cannot be
 * reliably mapped are reported as UNVERIFIED. A PASS additionally requires the
 * test execution gate to be PASS; the coverage gate and the test execution gate
 * are always reported separately and never substitute for one another.
 *
 * The accepted baseline is used when present. Otherwise the candidate baseline
 * is used with the explicit label `BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED)`.
 * The historical `baseline.json` is never consulted as an accepted baseline.
 *
 * Usage:
 *   node scripts/coverage/check.mjs [--report-dir <dir>] [--base <rev>]
 *                                   [--baseline <path>] [--json]
 *
 * Exit codes: 0 PASS / PASS-CANDIDATE, 1 REGRESSION-FAIL, 2 SCOPE-FAIL
 * (or the check could not run), 3 IDENTITY-FAIL, 4 DIAGNOSTIC-ONLY.
 *
 * @module scripts/coverage/check
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, loadManifest, resolveScope, scanIgnoreDirectives } from './scope.mjs'
import { buildReport, loadProviderReport, parseArgs as parseCollectArgs } from './collect.mjs'
import { sha256, verifyRunManifest, runManifestPath } from './run-manifest.mjs'
import { COVERAGE_METRICS, compareCoverageObjects } from './coverage-objects.mjs'
import { WORKTREE, collectSourceChanges, mapBaseLineToCandidate } from './source-diff.mjs'
import {
  ACCEPTED_BASELINE_FILENAME, CANDIDATE_BASELINE_FILENAME, prepareCoverage, readBaselineFile, validateReportConsistency,
} from './baseline.mjs'

const METRICS = COVERAGE_METRICS

/** Label used when no maintainer-accepted baseline exists. */
export const CANDIDATE_BASELINE_LABEL = 'CANDIDATE (NOT MAINTAINER-ACCEPTED)'

/** Process exit code per verdict. */
export const VERDICT_EXIT_CODES = Object.freeze({
  PASS: 0,
  'PASS-CANDIDATE': 0,
  'REGRESSION-FAIL': 1,
  'SCOPE-FAIL': 2,
  'IDENTITY-FAIL': 3,
  'DIAGNOSTIC-ONLY': 4,
})

/**
 * Parse this script's command line.
 *
 * The historical collect options stay supported; `--json` requests machine
 * output, `--base` names the revision a changed-source baseline was measured
 * from, and `--baseline` overrides the baseline discovery order.
 * @param argv - process arguments after the script path.
 * @returns the parsed options.
 */
export function parseArgs(argv) {
  const options = { json: false, baseRevision: undefined, baselinePath: undefined }
  const forwarded = []
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--json') {
      options.json = true
      continue
    }
    if (argument === '--base') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--base requires a revision')
      options.baseRevision = value
      index += 1
      continue
    }
    if (argument.startsWith('--base=')) {
      options.baseRevision = argument.slice('--base='.length)
      continue
    }
    if (argument === '--baseline') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--baseline requires a path')
      options.baselinePath = value
      index += 1
      continue
    }
    if (argument.startsWith('--baseline=')) {
      options.baselinePath = argument.slice('--baseline='.length)
      continue
    }
    forwarded.push(argument)
  }
  return { ...parseCollectArgs(forwarded), json: options.json, baseRevision: options.baseRevision, baselinePath: options.baselinePath }
}

// The ignore scan is owned by scope.mjs so a documented or quoted directive is
// never a finding; the check re-exports it for backward-compatible consumers.
export { scanIgnoreDirectives }

/**
 * Compare a fresh per-file report against the recorded per-file baseline.
 *
 * This legacy aggregate comparison is kept for callers that only have counts.
 * The anti-regression gate itself compares coverage objects; this function
 * never establishes a PASS on its own.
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
          findings.push({ code: 'covered-regression', domain: domainId, file: entry.file, metric, detail: (prior[metric]?.covered ?? 0) + ' -> ' + entry[metric].covered })
        }
        if (entry[metric].total < (prior[metric]?.total ?? 0)) {
          findings.push({ code: 'denominator-shrink', domain: domainId, file: entry.file, metric, detail: (prior[metric]?.total ?? 0) + ' -> ' + entry[metric].total })
        }
      }
    }
  }
  return findings
}

/**
 * Select the baseline a check must run against.
 *
 * The accepted baseline wins when present; otherwise the candidate baseline is
 * used with its explicit NOT MAINTAINER-ACCEPTED label. `baseline.json` is
 * historical material and is deliberately never selected as a gate baseline.
 * @param options - selection inputs.
 * @param options.repoRoot - repository root.
 * @param options.baselinePath - explicit baseline override.
 * @param options.acceptedBaselinePath - accepted baseline path override.
 * @param options.candidateBaselinePath - candidate baseline path override.
 * @returns the selected baseline, or null when none exists.
 */
export function selectBaseline({ repoRoot = REPO_ROOT, baselinePath = undefined, acceptedBaselinePath = undefined, candidateBaselinePath = undefined } = {}) {
  if (baselinePath !== undefined) return { path: baselinePath, label: 'EXPLICIT', accepted: false }
  const acceptedPath = acceptedBaselinePath ?? join(repoRoot, 'scripts', 'coverage', ACCEPTED_BASELINE_FILENAME)
  if (existsSync(acceptedPath)) return { path: acceptedPath, label: 'ACCEPTED', accepted: true }
  const candidatePath = candidateBaselinePath ?? join(repoRoot, 'scripts', 'coverage', CANDIDATE_BASELINE_FILENAME)
  if (existsSync(candidatePath)) return { path: candidatePath, label: CANDIDATE_BASELINE_LABEL, accepted: false }
  return null
}

/** Run one Git command and return its trimmed stdout, or null on failure. */
function gitText(repoRoot, args) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim()
  } catch {
    return null
  }
}

/** Read one file's bytes at one revision; returns a digest or an error. */
function revisionFileDigest(repoRoot, revision, file) {
  try {
    const bytes = execFileSync('git', ['show', revision + ':' + file], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
    return { digest: sha256(bytes), error: null }
  } catch (error) {
    return { digest: null, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Verify that a baseline may be compared with the current run.
 *
 * Strict mode requires the same measured source identity and the same mapping
 * contract. Changed-source mode additionally requires a resolvable base
 * revision in the current lineage whose measured files match the baseline's
 * per-file source digests; files that cannot be proven at the base are reported
 * per-file and their objects are marked unverified instead of being paired.
 * @param options - pairing inputs.
 * @param options.baseline - parsed baseline.
 * @param options.manifest - current sealed run manifest.
 * @param options.repoRoot - repository root.
 * @param options.baseRevision - explicit base revision override.
 * @returns the pairing verdict.
 */
export function verifyBaselinePairing({ baseline, manifest, repoRoot = REPO_ROOT, baseRevision = undefined }) {
  const problems = []
  const notes = []
  const fileProblems = new Map()
  const baseContext = baseline.measurementContext
  const currentIdentity = manifest.identity ?? {}
  const baseIdentity = baseContext.identity ?? {}
  // A baseline derived from a run whose test execution gate did not pass stays
  // usable for a diagnostic comparison, but it can never yield a PASS: the
  // verdict is forced to DIAGNOSTIC-ONLY instead of refusing the comparison.
  const diagnostic = baseContext.execution?.formalBaselineEligibility !== 'PASS'
  if (diagnostic) {
    notes.push({ code: 'baseline-diagnostic', detail: 'the baseline was not derived from a formal-baseline-eligible run: test execution gate ' + String(baseContext.execution?.testExecutionGate) + ', formal baseline eligibility ' + String(baseContext.execution?.formalBaselineEligibility) + '; a comparison is diagnostic only and can never be PASS' })
  }
  if (baseIdentity.scopeManifestFingerprint !== currentIdentity.scopeManifestFingerprint) {
    problems.push({ code: 'scope-manifest-drift', expected: baseIdentity.scopeManifestFingerprint, actual: currentIdentity.scopeManifestFingerprint })
  }
  if (JSON.stringify(baseIdentity.transformationContract) !== JSON.stringify(currentIdentity.transformationContract)) {
    problems.push({ code: 'mapping-contract-drift', expected: baseIdentity.transformationContract, actual: currentIdentity.transformationContract })
  }
  if (problems.length > 0) return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  if (baseIdentity.coverageSourceFingerprint === currentIdentity.coverageSourceFingerprint) {
    return { mode: 'strict', verified: true, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  const requested = baseRevision ?? baseContext.git?.commit
  if (typeof requested !== 'string' || requested.length === 0) {
    problems.push({ code: 'baseline-base-unknown', detail: 'the source changed but the baseline records no Git commit to diff against; pass --base <rev>' })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  const resolved = gitText(repoRoot, ['rev-parse', '--verify', requested + '^{commit}'])
  if (resolved === null) {
    problems.push({ code: 'base-unresolvable', revision: requested })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  const head = gitText(repoRoot, ['rev-parse', 'HEAD'])
  if (head === null) {
    problems.push({ code: 'git-unavailable', detail: 'cannot resolve HEAD to prove the base revision belongs to the current lineage' })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  let ancestor = false
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', resolved, head], { cwd: repoRoot, stdio: 'ignore' })
    ancestor = true
  } catch {
    ancestor = false
  }
  if (!ancestor) {
    problems.push({ code: 'base-not-ancestor', base: resolved, head, detail: 'the baseline base is not an ancestor of the current HEAD; the pairing would compare unrelated source lineages' })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  let sourceChanges
  try {
    sourceChanges = collectSourceChanges({ repoRoot, base: resolved, candidate: WORKTREE })
  } catch (error) {
    problems.push({ code: 'source-diff-unavailable', detail: error instanceof Error ? error.message : String(error) })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null }
  }
  for (const domain of Object.values(baseline.domains)) {
    for (const [file, entry] of Object.entries(domain.files)) {
      const { digest, error } = revisionFileDigest(repoRoot, resolved, file)
      if (digest !== entry.sourceSha256) {
        fileProblems.set(file, {
          code: 'baseline-source-not-at-base',
          expected: entry.sourceSha256,
          actual: digest,
          error,
          detail: 'the base revision does not contain the source this baseline measured for this file; its object positions cannot be mapped into the candidate',
        })
      }
    }
  }
  return { mode: 'changed', verified: true, problems, notes, diagnostic, base: resolved, fileProblems, changes: sourceChanges }
}

/** Whether one base line range intersects a rewritten (non-insertion) hunk. */
function rangeRewritten(hunks, startLine, endLine) {
  for (const hunk of hunks) {
    if (hunk.oldCount <= 0) continue
    if (hunk.oldStart <= endLine && hunk.oldStart + hunk.oldCount - 1 >= startLine) return true
  }
  return false
}

/** Parse one serialized object key for translation; returns null when unparsable. */
function keyParts(key) {
  const parts = String(key).split(':')
  const numeric = parts.map(part => Number(part))
  if (!Number.isFinite(numeric[0])) return null
  return { parts, numeric }
}

/**
 * Translate one baseline object key into candidate coordinates through the file's hunks.
 *
 * @param key - serialized baseline object key.
 * @param metric - coverage metric the key belongs to.
 * @param hunks - the file's Git hunks (base -> candidate).
 * @returns `{mapped, key?, rewritten?, reason?}`; a rewritten object sits inside changed code
 *   and its position cannot be proven in the candidate.
 */
export function translateObjectKey(key, metric, hunks) {
  const parsed = keyParts(key)
  if (parsed === null) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
  const { parts, numeric } = parsed
  if (metric === 'statements' || metric === 'functions') {
    if (parts.length !== 4 || !Number.isFinite(numeric[2])) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
    const startLine = numeric[0]
    const endLine = numeric[2]
    if (rangeRewritten(hunks, startLine, endLine)) return { mapped: false, rewritten: true, reason: 'object-inside-rewritten-code' }
    const mappedStart = mapBaseLineToCandidate(hunks, startLine)
    const mappedEnd = mapBaseLineToCandidate(hunks, endLine)
    if (mappedStart === null || mappedEnd === null) return { mapped: false, rewritten: true, reason: 'object-inside-rewritten-code' }
    return { mapped: true, key: String(mappedStart) + ':' + parts[1] + ':' + String(mappedEnd) + ':' + parts[3] }
  }
  if (metric === 'branches') {
    if (parts.length !== 5) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
    const branchLine = numeric[0]
    const locationLine = numeric[3]
    const hasLocationLine = Number.isFinite(locationLine)
    if (rangeRewritten(hunks, branchLine, branchLine)) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    const mappedBranch = mapBaseLineToCandidate(hunks, branchLine)
    if (mappedBranch === null) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    if (!hasLocationLine) {
      // Implicit branch locations (else arms) carry no position of their own;
      // only the branch line identifies them, so keep the remaining key parts.
      return { mapped: true, key: String(mappedBranch) + ':' + parts[1] + ':' + parts[2] + ':' + parts[3] + ':' + parts[4] }
    }
    if (rangeRewritten(hunks, locationLine, locationLine)) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    const mappedLocation = mapBaseLineToCandidate(hunks, locationLine)
    if (mappedLocation === null) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    return { mapped: true, key: String(mappedBranch) + ':' + parts[1] + ':' + parts[2] + ':' + String(mappedLocation) + ':' + parts[4] }
  }
  if (metric === 'lines') {
    if (parts.length !== 1) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
    const line = numeric[0]
    if (rangeRewritten(hunks, line, line)) return { mapped: false, rewritten: true, reason: 'line-inside-rewritten-code' }
    const mapped = mapBaseLineToCandidate(hunks, line)
    if (mapped === null) return { mapped: false, rewritten: true, reason: 'line-inside-rewritten-code' }
    return { mapped: true, key: String(mapped) }
  }
  return { mapped: false, rewritten: false, reason: 'unknown-metric' }
}

/** Index the current per-file provider totals by file. */
function currentTotalsByFile(report) {
  const totals = new Map()
  for (const domain of Object.values(report.domains)) {
    for (const entry of domain.files) {
      if (!entry.measured) continue
      totals.set(entry.file, Object.fromEntries(METRICS.map(metric => [metric, { covered: entry[metric].covered, total: entry[metric].total }])))
    }
  }
  return totals
}

/**
 * Build the comparison plane between the baseline objects and the current objects.
 *
 * Reliably mapped baseline objects are translated into candidate coordinates;
 * objects inside rewritten code and objects of deleted files are recorded as
 * deleted facts; objects whose file cannot be proven at the base revision are
 * reported as unverified. Nothing is guessed into a match.
 * @param options - comparison inputs.
 * @param options.baseline - parsed baseline.
 * @param options.currentObjects - current extracted object index.
 * @param options.pairing - result of {@link verifyBaselinePairing}.
 * @param options.currentTotals - current provider totals by file.
 * @returns the comparable baseline index and the recorded facts/findings.
 */
export function buildComparisonPlane({ baseline, currentObjects, pairing, currentTotals }) {
  const comparable = new Map()
  const changesForComparison = new Map()
  const deletedObjects = []
  const unverified = []
  const deletedFiles = []
  const addedFiles = []
  const findings = []
  const totalsPairs = []
  const changes = pairing.changes
  const sourceFiles = changes?.files ?? new Map()
  for (const [file, change] of sourceFiles) {
    // A copy is a new file for anti-regression purposes: its content must never
    // be paired with the object obligations of the file it was copied from.
    const copied = change.status === 'copied'
    changesForComparison.set(file, {
      status: copied ? 'added' : change.status,
      basePath: copied ? null : change.basePath,
      addedLines: change.addedLines,
    })
  }
  const renameTargets = new Map()
  for (const [file, change] of sourceFiles) {
    if (change.status === 'renamed' && typeof change.basePath === 'string') renameTargets.set(change.basePath, file)
  }
  const currentFiles = new Set(currentObjects.keys())
  for (const [domainId, domain] of Object.entries(baseline.domains)) {
    for (const [file, entry] of Object.entries(domain.files)) {
      const change = sourceFiles.get(file)
      if (change?.status === 'deleted') {
        deletedFiles.push({ domain: domainId, file })
        for (const metric of METRICS) {
          for (const key of entry.objects.covered[metric]) deletedObjects.push({ domain: domainId, file, metric, key, detail: 'the whole file was deleted' })
        }
        continue
      }
      const candidateFile = renameTargets.get(file) ?? file
      if (!currentFiles.has(candidateFile)) {
        findings.push({ code: 'file-removed-unproven', domain: domainId, file, detail: 'the baseline file is absent from the current report and no delete or rename record proves why' })
        for (const metric of METRICS) {
          for (const key of entry.objects.covered[metric]) unverified.push({ domain: domainId, file, metric, key, reason: 'file-absent-without-change-record' })
        }
        continue
      }
      const fileProblem = pairing.fileProblems.get(file)
      if (fileProblem !== undefined) {
        findings.push({ code: 'baseline-file-unverified', domain: domainId, file, detail: fileProblem.detail })
        for (const metric of METRICS) {
          for (const key of entry.objects.covered[metric]) unverified.push({ domain: domainId, file, metric, key, reason: 'baseline-source-not-proven-at-base' })
        }
        continue
      }
      const fileChange = sourceFiles.get(candidateFile)
      const hunks = fileChange?.hunks ?? []
      const translated = Object.fromEntries(METRICS.map(metric => [metric, new Set()]))
      for (const metric of METRICS) {
        for (const key of entry.objects.covered[metric]) {
          const translation = translateObjectKey(key, metric, hunks)
          if (translation.mapped === true) translated[metric].add(translation.key)
          else if (translation.rewritten === true) deletedObjects.push({ domain: domainId, file: candidateFile, metric, key, detail: 'the object sits inside rewritten code and is absent from the current map; changed-code coverage owns the new obligation' })
          else unverified.push({ domain: domainId, file, metric, key, reason: translation.reason })
        }
      }
      // Key the comparable entry by the baseline path: compareCoverageObjects
      // resolves a rename through the change record's `basePath`.
      comparable.set(file, {
        covered: translated,
        totals: entry.totals,
        fingerprints: entry.objects.fingerprints,
      })
      const unchanged = fileChange === undefined || (fileChange.status === 'renamed' && hunks.length === 0)
      if (unchanged && currentTotals.has(candidateFile)) totalsPairs.push({ domain: domainId, baselineFile: file, candidateFile, entry })
    }
  }
  for (const [file, change] of sourceFiles) {
    if (change.status === 'added' && currentFiles.has(file)) addedFiles.push({ file })
  }
  return {
    comparable,
    changes: changesForComparison,
    deletedObjects,
    unverified,
    deletedFiles,
    addedFiles: [...new Map(addedFiles.map(item => [item.file, item])).values()],
    findings,
    totalsPairs,
  }
}

/** Merge findings lists without changing their order. */
function appendFindings(target, source) {
  for (const finding of source) target.push(finding)
}

/**
 * Run the complete check.
 * @param options - check inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - report directory relative to the repository root.
 * @param options.manifestPath - scope manifest to check against.
 * @param options.baselinePath - explicit baseline override.
 * @param options.acceptedBaselinePath - accepted baseline path override.
 * @param options.candidateBaselinePath - candidate baseline path override.
 * @param options.baseRevision - explicit base revision for a changed-source baseline.
 * @returns the verdict object.
 */
export function runCheck({
  repoRoot = REPO_ROOT,
  reportDir = 'coverage',
  manifestPath = undefined,
  baselinePath = undefined,
  acceptedBaselinePath = undefined,
  candidateBaselinePath = undefined,
  baseRevision = undefined,
} = {}) {
  const manifest = manifestPath === undefined ? loadManifest() : loadManifest(manifestPath)
  const scope = resolveScope({ manifest, repoRoot })
  const findings = []
  const identityProblems = []
  if (scope.problems.length > 0) findings.push({ code: 'scope-problem', detail: JSON.stringify(scope.problems) })
  const verification = verifyRunManifest({ repoRoot, reportDir })
  appendFindings(identityProblems, verification.problems)
  const sealed = verification.manifest
  if (!verification.ok || sealed === null) {
    return buildResult({
      verdict: 'IDENTITY-FAIL',
      baseline: null,
      identityProblems,
      findings,
      verification,
      pairing: { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: [] },
      coverage: emptyCoverageFacts(),
      report: null,
      observedApprovedIgnores: [],
    })
  }
  let providerFiles
  let report
  try {
    providerFiles = loadProviderReport(join(repoRoot, reportDir), repoRoot)
    report = buildReport({ manifest, providerFiles, scope, repoRoot })
  } catch (error) {
    identityProblems.push({ code: 'report-unreadable', detail: error instanceof Error ? error.message : String(error) })
    return buildResult({
      verdict: 'IDENTITY-FAIL',
      baseline: null,
      identityProblems,
      findings,
      verification,
      pairing: { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: [] },
      coverage: emptyCoverageFacts(),
      report: null,
      observedApprovedIgnores: [],
    })
  }
  for (const domain of Object.values(report.domains)) {
    for (const file of domain.notMeasured) findings.push({ code: 'file-not-measured', domain: domain.id, file })
  }
  const ignore = scanIgnoreDirectives(scope.domains.flatMap(domain => domain.included), manifest, repoRoot)
  for (const entry of ignore.unapproved) findings.push({ code: 'unapproved-ignore', file: entry.file, line: entry.line, directive: entry.directive })
  const scopeFiles = new Set(scope.domains.flatMap(domain => domain.included))
  for (const file of providerFiles.keys()) {
    if (!scopeFiles.has(file)) findings.push({ code: 'out-of-scope-file', file, detail: 'the report measured a file outside the declared scope' })
  }
  let currentObjects
  try {
    const coveragePath = join(repoRoot, reportDir, 'coverage-final.json')
    if (!existsSync(coveragePath)) throw new Error('missing coverage-final.json in ' + join(repoRoot, reportDir))
    const coverage = JSON.parse(readFileSync(coveragePath, 'utf8'))
    const prepared = prepareCoverage({ coverage, repoRoot })
    if (prepared.problems.length > 0) {
      identityProblems.push({ code: 'invalid-report-data', detail: 'the coverage report has invalid counts or incomplete maps', problems: prepared.problems })
      throw new Error('invalid coverage report data')
    }
    const consistency = validateReportConsistency({ objects: prepared.objects, providerFiles })
    if (consistency.length > 0) {
      identityProblems.push({ code: 'invalid-report-data', detail: 'the provider summary and the object report disagree', problems: consistency })
      throw new Error('inconsistent coverage report data')
    }
    currentObjects = prepared.objects
  } catch (error) {
    if (identityProblems.length === 0) identityProblems.push({ code: 'report-unreadable', detail: error instanceof Error ? error.message : String(error) })
    return buildResult({
      verdict: 'IDENTITY-FAIL',
      baseline: null,
      identityProblems,
      findings,
      verification,
      pairing: { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: [] },
      coverage: emptyCoverageFacts(),
      report,
      observedApprovedIgnores: ignore.observedApproved,
    })
  }
  const selection = selectBaseline({ repoRoot, baselinePath, acceptedBaselinePath, candidateBaselinePath })
  if (selection === null) {
    findings.push({ code: 'baseline-missing', detail: 'no accepted or candidate baseline at scripts/coverage/baseline.accepted.json / baseline.candidate.json; run the identified coverage run and write the candidate baseline' })
    const verdict = decideVerdict({ identityProblems, findings, formal: verification.formal === true, unverifiedCount: 0, accepted: false })
    return buildResult({
      verdict,
      baseline: null,
      identityProblems,
      findings,
      verification,
      pairing: { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: [] },
      coverage: emptyCoverageFacts(),
      report,
      observedApprovedIgnores: ignore.observedApproved,
    })
  }
  let baseline
  try {
    baseline = readBaselineFile(selection.path, selection.label + ' baseline')
  } catch (error) {
    identityProblems.push({ code: 'baseline-invalid', path: selection.path, detail: error instanceof Error ? error.message : String(error) })
    return buildResult({
      verdict: decideVerdict({ identityProblems, findings, formal: verification.formal === true, unverifiedCount: 0, accepted: selection.accepted === true }),
      baseline: selection,
      identityProblems,
      findings,
      verification,
      pairing: { mode: 'not-run', verified: false, problems: [], base: null, unverifiedFiles: [], unverified: [] },
      coverage: emptyCoverageFacts(),
      report,
      observedApprovedIgnores: ignore.observedApproved,
    })
  }
  const pairing = verifyBaselinePairing({ baseline, manifest: sealed, repoRoot, baseRevision })
  const currentTotals = currentTotalsByFile(report)
  const plane = buildComparisonPlane({ baseline, currentObjects, pairing, currentTotals })
  appendFindings(findings, plane.findings)
  appendFindings(findings, (pairing.notes ?? []).map(note => ({ ...note })))
  appendFindings(identityProblems, pairing.problems.map(problem => ({ ...problem, code: 'pairing-' + problem.code })))
  if (pairing.mode === 'refused') {
    return buildResult({
      verdict: 'IDENTITY-FAIL',
      baseline: selection,
      identityProblems,
      findings,
      verification,
      pairing: {
        mode: pairing.mode,
        verified: false,
        base: pairing.base,
        problems: pairing.problems,
        unverifiedFiles: [...pairing.fileProblems.keys()],
        unverified: 0,
      },
      coverage: emptyCoverageFacts(),
      report,
      observedApprovedIgnores: ignore.observedApproved,
      baselineRunId: baseline.measurementContext.runId,
      baselineLabel: selection.accepted ? 'ACCEPTED' : selection.label,
      formal: verification.formal === true,
    })
  }
  const comparison = compareCoverageObjects({ baseline: plane.comparable, current: currentObjects, changes: plane.changes })
  // The baseline stores covered keys only, so unchanged files always "add" their
  // uncovered objects. Only additions in changed or added files are informative.
  const changedFiles = new Set(plane.changes.keys())
  const coverage = {
    regressions: comparison.regressions,
    deletedObjects: [...plane.deletedObjects, ...comparison.deletedObjects],
    addedObjects: comparison.addedObjects.filter(entry => changedFiles.has(entry.file)),
    unverified: [...plane.unverified, ...comparison.unverified],
    anomalies: comparison.anomalies,
    deletedFiles: [...plane.deletedFiles, ...comparison.deletedFiles],
    addedFiles: [...plane.addedFiles, ...comparison.addedFiles],
  }
  for (const regression of coverage.regressions) {
    findings.push({ code: 'object-regression', file: regression.file, metric: regression.metric, key: regression.key, detail: regression.detail })
  }
  for (const anomaly of coverage.anomalies) {
    findings.push({ code: 'mapping-anomaly', file: anomaly.file, metric: anomaly.metric ?? null, key: anomaly.key ?? null, detail: anomaly.code + ': ' + anomaly.detail })
  }
  for (const pair of plane.totalsPairs) {
    const current = currentTotals.get(pair.candidateFile)
    if (current === undefined) continue
    for (const metric of METRICS) {
      const before = pair.entry.totals?.[metric] ?? { covered: 0, total: 0 }
      const after = current[metric]
      if (after.covered < before.covered) {
        findings.push({ code: 'covered-regression', domain: pair.domain, file: pair.candidateFile, metric, detail: before.covered + ' -> ' + after.covered })
      }
      if (after.total < before.total) {
        findings.push({ code: 'denominator-shrink', domain: pair.domain, file: pair.candidateFile, metric, detail: before.total + ' -> ' + after.total })
      }
    }
  }
  const unverifiedCount = coverage.unverified.length
  const formal = verification.formal === true && pairing.diagnostic !== true
  const verdict = decideVerdict({ identityProblems, findings, formal, unverifiedCount, accepted: selection.accepted === true })
  return buildResult({
    verdict,
    baseline: selection,
    identityProblems,
    findings,
    verification,
    pairing: {
      mode: pairing.mode,
      verified: pairing.verified,
      base: pairing.base,
      problems: pairing.problems,
      unverifiedFiles: [...pairing.fileProblems.keys()],
      unverified: unverifiedCount,
    },
    coverage,
    report,
    observedApprovedIgnores: ignore.observedApproved,
    baselineRunId: baseline.measurementContext.runId,
    baselineLabel: selection.accepted ? 'ACCEPTED' : selection.label,
    formal,
  })
}

/**
 * Decide the single coverage-gate verdict from the collected evidence.
 *
 * Precedence: identity problems make every number untrusted; scope problems
 * make the denominator untrusted; then object/aggregate regressions; then an
 * unverified mapping or a non-formal test gate turns the result into a
 * diagnostic-only outcome that is never reported as PASS.
 * @param options - verdict inputs.
 * @param options.identityProblems - hard run identity / report problems.
 * @param options.findings - coverage findings.
 * @param options.formal - whether the test execution gate is PASS.
 * @param options.unverifiedCount - objects that could not be reliably mapped.
 * @param options.accepted - whether the baseline is maintainer-accepted.
 * @returns the verdict string.
 */
export function decideVerdict({ identityProblems, findings, formal, unverifiedCount, accepted }) {
  const scopeFailed = findings.some(finding => finding.code === 'scope-problem' || finding.code === 'file-not-measured' || finding.code === 'unapproved-ignore')
  const regressionFailed = findings.some(finding => finding.code === 'object-regression'
    || finding.code === 'mapping-anomaly'
    || finding.code === 'covered-regression'
    || finding.code === 'denominator-shrink'
    || finding.code === 'file-removed-unproven'
    || finding.code === 'baseline-missing')
  if (identityProblems.length > 0) return 'IDENTITY-FAIL'
  if (scopeFailed) return 'SCOPE-FAIL'
  if (regressionFailed) return 'REGRESSION-FAIL'
  if (!formal || unverifiedCount > 0) return 'DIAGNOSTIC-ONLY'
  return accepted ? 'PASS' : 'PASS-CANDIDATE'
}

/** Empty coverage facts block. */
function emptyCoverageFacts() {
  return { regressions: [], deletedObjects: [], addedObjects: [], unverified: [], anomalies: [], deletedFiles: [], addedFiles: [] }
}

/**
 * Assemble the machine-readable check result.
 *
 * The two gates stay distinct: `coverageGate` carries the object-level
 * anti-regression verdict and `testExecutionGate` carries the provider's test
 * result. A coverage PASS never implies the test gate passed.
 * @param options - result inputs.
 * @returns the verdict object.
 */
export function buildResult({ verdict, baseline, identityProblems, findings, verification, pairing, coverage, report, observedApprovedIgnores, baselineRunId = null, baselineLabel = null, formal = false }) {
  const execution = verification.manifest?.execution ?? {}
  return {
    verdict,
    exitCode: VERDICT_EXIT_CODES[verdict] ?? 1,
    baseline: baseline === null ? null : {
      path: baseline.path,
      label: baselineLabel ?? baseline.label,
      accepted: baseline.accepted === true,
      runId: baselineRunId,
      display: baseline.accepted === true ? 'BASELINE = ACCEPTED' : 'BASELINE = ' + (baselineLabel ?? baseline.label),
    },
    coverageGate: {
      verdict,
      gate: 'object-level anti-regression and scope completeness only',
      findings,
      recorded: {
        regressions: coverage.regressions.length,
        deletedObjects: coverage.deletedObjects.length,
        addedObjects: coverage.addedObjects.length,
        unverified: coverage.unverified.length,
        anomalies: coverage.anomalies.length,
        deletedFiles: coverage.deletedFiles.length,
        addedFiles: coverage.addedFiles.length,
      },
    },
    testExecutionGate: {
      status: execution.testExecutionGate ?? 'NOT_RUN',
      exitCode: execution.exitCode ?? null,
      counts: execution.counts ?? null,
      formal,
      reportedSeparately: true,
      neverSubstituted: true,
    },
    identity: {
      status: verification.manifest?.status ?? 'missing',
      runId: verification.manifest?.runId ?? null,
      manifestPath: runManifestPath(reportDirPathOf(verification)),
      problems: identityProblems,
    },
    pairing,
    coverage,
    findings,
    observedApprovedIgnores,
    report,
  }
}

/** Best-effort report directory for display when the manifest could not be read. */
function reportDirPathOf(verification) {
  return verification.manifest?.reportDir ?? 'coverage'
}

/** Render one check result for humans, reporting the two gates separately. */
export function renderVerdict(result) {
  const lines = []
  if (result.report !== null && result.report !== undefined) {
    for (const domain of Object.values(result.report.domains)) {
      lines.push(domain.id + ': files=' + domain.fileCount + ' measured=' + domain.measuredFileCount)
      for (const metric of METRICS) {
        const value = domain[metric]
        lines.push('  ' + metric + ' ' + value.covered + '/' + value.total + ' (' + value.pct.toFixed(2) + '%)' + (value.complete ? ' COMPLETE' : ''))
      }
    }
  }
  if (result.baseline !== null) {
    lines.push(result.baseline.display + '  runId=' + String(result.baseline.runId) + '  path=' + result.baseline.path)
  } else {
    lines.push('BASELINE = NONE')
  }
  lines.push('coverage gate (object-level anti-regression): ' + result.coverageGate.verdict
    + '  recorded: ' + JSON.stringify(result.coverageGate.recorded))
  lines.push('coverage evidence identity: ' + String(result.identity.status) + '  runId=' + String(result.identity.runId))
  lines.push('test execution gate: ' + String(result.testExecutionGate.status)
    + ' (exit code ' + String(result.testExecutionGate.exitCode) + '; ' + JSON.stringify(result.testExecutionGate.counts ?? null) + ')')
  lines.push('the coverage gate and the test execution gate are reported separately; neither substitutes for the other')
  if (result.pairing.mode !== 'not-run') {
    lines.push('baseline pairing: ' + String(result.pairing.mode)
      + (result.pairing.base === null ? '' : ' base=' + String(result.pairing.base))
      + (result.pairing.unverifiedFiles.length === 0 ? '' : ' unverifiedFiles=' + String(result.pairing.unverifiedFiles.length)))
  }
  if (result.coverage.unverified.length > 0) {
    lines.push('UNVERIFIED objects: ' + String(result.coverage.unverified.length) + ' (cannot be reliably mapped; a PASS is not possible)')
    for (const entry of result.coverage.unverified.slice(0, 20)) lines.push('  unverified ' + entry.file + ' ' + entry.metric + ' ' + entry.key + ' (' + entry.reason + ')')
  }
  for (const entry of result.coverage.deletedFiles.slice(0, 20)) lines.push('recorded deletion: file ' + entry.file)
  if (result.coverage.deletedObjects.length > 0) lines.push('recorded deleted/rewritten objects: ' + String(result.coverage.deletedObjects.length))
  if (result.coverage.addedFiles.length > 0) lines.push('recorded added files: ' + result.coverage.addedFiles.map(entry => entry.file).join(', '))
  for (const problem of result.identity.problems) lines.push('identity problem: ' + JSON.stringify(problem))
  for (const problem of result.pairing.problems) lines.push('pairing problem: ' + JSON.stringify(problem))
  for (const finding of result.findings) lines.push('  - ' + JSON.stringify(finding))
  lines.push('verdict: ' + result.verdict + ' (exit ' + String(result.exitCode) + ')')
  return lines
}

/** Render the machine-readable JSON form without the full domain report. */
export function renderJson(result) {
  return JSON.stringify({
    verdict: result.verdict,
    exitCode: result.exitCode,
    baseline: result.baseline,
    coverageGate: result.coverageGate,
    testExecutionGate: result.testExecutionGate,
    identity: result.identity,
    pairing: result.pairing,
    coverageCounts: result.coverageGate.recorded,
    findings: result.findings,
  }, null, 2)
}

/** Entry point. */
function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error('coverage check refused: ' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 2
    return
  }
  let result
  try {
    result = runCheck({
      reportDir: options.reportDir,
      baselinePath: options.baselinePath,
      baseRevision: options.baseRevision,
    })
  } catch (error) {
    console.error('coverage check could not run: ' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 2
    return
  }
  if (options.json) {
    console.log(renderJson(result))
  } else {
    for (const line of renderVerdict(result)) console.log(line)
  }
  process.exitCode = result.exitCode
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
