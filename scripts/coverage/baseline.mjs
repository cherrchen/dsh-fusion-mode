#!/usr/bin/env node
/**
 * Object-level coverage baseline lifecycle.
 *
 * A per-file covered/total pair cannot tell a real improvement from a swap:
 * two covered units can lose coverage while two other units gain it, leaving
 * the aggregate unchanged. Baseline format v2 therefore stores, for every
 * measured file, the positions of the covered coverage objects (statement,
 * branch location, function, line) plus the per-file provider totals, the
 * object-map fingerprints and the bytes digest of the measured source.
 *
 * The lifecycle is:
 *
 *   sealed formal run -> CANDIDATE baseline (baseline.candidate.json)
 *                    -> maintainer accept(reference) -> ACCEPTED baseline
 *                       (baseline.accepted.json, explicit approval recorded)
 *
 * The candidate step requires a verified sealed run whose test execution gate
 * is PASS. Nothing here ever writes the accepted baseline implicitly: an
 * existing accepted baseline is never silently overwritten.
 * `baseline.json` is the historical initial measurement from d0ccc47; it is
 * kept byte-identical as historical material and is not an accepted baseline.
 *
 * @module scripts/coverage/baseline
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, sha256 } from './run-manifest.mjs'
import { COVERAGE_METRICS, extractCoverageIndex, serializeFileObjects } from './coverage-objects.mjs'

/** Version of the object-level baseline format written by this module. */
export const BASELINE_VERSION = 2

/** File names inside `scripts/coverage`. */
export const CANDIDATE_BASELINE_FILENAME = 'baseline.candidate.json'
export const ACCEPTED_BASELINE_FILENAME = 'baseline.accepted.json'
export const HISTORICAL_BASELINE_FILENAME = 'baseline.json'

/** Default candidate baseline path. */
export const CANDIDATE_BASELINE_PATH = join(REPO_ROOT, 'scripts', 'coverage', CANDIDATE_BASELINE_FILENAME)

/** Default accepted baseline path. */
export const ACCEPTED_BASELINE_PATH = join(REPO_ROOT, 'scripts', 'coverage', ACCEPTED_BASELINE_FILENAME)

/** Historical baseline path: the initial M8-A measurement; never accepted here. */
export const HISTORICAL_BASELINE_PATH = join(REPO_ROOT, 'scripts', 'coverage', HISTORICAL_BASELINE_FILENAME)

/** Human-readable status of the historical baseline. */
export const HISTORICAL_BASELINE_STATUS = 'historical initial measurement from d0ccc47, NOT an accepted baseline'

/**
 * Build one coded error for a refused baseline operation.
 * @param code - machine-readable error code.
 * @param message - human-readable detail.
 * @param detail - optional structured detail.
 * @returns the error.
 */
export function baselineError(code, message, detail = undefined) {
  const error = new Error(message)
  error.name = 'BaselineError'
  error.code = code
  if (detail !== undefined) error.detail = detail
  return error
}

/**
 * Normalize one provider report key to a repository-relative posix path.
 *
 * Absolute keys inside the repository are relativized; every other key only
 * has its separators normalized so a foreign absolute path cannot be silently
 * adopted as an in-repository file.
 * @param key - raw provider key.
 * @param repoRoot - repository root.
 * @returns the normalized path.
 */
export function normalizeCoverageKey(key, repoRoot = REPO_ROOT) {
  const prefix = repoRoot.endsWith(sep) ? repoRoot : repoRoot + sep
  if (key.startsWith(prefix)) return relative(repoRoot, key).split(sep).join(posix.sep)
  return key.split(sep).join(posix.sep)
}

/** Whether one value is a non-negative finite integer count. */
function isCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

/**
 * Whether one mapped line number is present.
 *
 * Istanbul-v8 locations use `null` or a missing column for synthetic ends and
 * can carry empty start/end objects for implicit branch locations, so only the
 * line numbers that identify an object are required.
 * @param value - candidate line number.
 * @returns true when the value is a mapped line.
 */
function isLine(value) {
  return isCount(value)
}

/** Whether one statement or function span carries both mapped lines. */
function isSpan(span) {
  return span !== null && typeof span === 'object' && isLine(span.start?.line) && isLine(span.end?.line)
}

/**
 * Validate one Istanbul file entry for object extraction.
 *
 * A report whose count keys do not describe its own maps, whose branch
 * counters are shorter than the branch locations, or whose counts are not
 * non-negative integers is refused: silently defaulting a missing counter to
 * zero would manufacture coverage evidence.
 * @param file - repository-relative file path.
 * @param entry - one Istanbul file coverage entry.
 * @returns the problems found (empty when valid).
 */
export function validateFileCoverage(file, entry) {
  const problems = []
  if (entry === null || typeof entry !== 'object') return [{ code: 'invalid-file-entry', file, detail: 'not an object' }]
  const tables = [
    { metric: 'statements', counts: 's', map: 'statementMap' },
    { metric: 'branches', counts: 'b', map: 'branchMap' },
    { metric: 'functions', counts: 'f', map: 'fnMap' },
  ]
  for (const table of tables) {
    const map = entry[table.map]
    const counts = entry[table.counts]
    if (map === null || typeof map !== 'object' || counts === null || typeof counts !== 'object') {
      problems.push({ code: 'incomplete-map', file, metric: table.metric })
      continue
    }
    const mapKeys = Object.keys(map).sort()
    const countKeys = Object.keys(counts).sort()
    if (mapKeys.join(',') !== countKeys.join(',')) {
      problems.push({ code: 'count-map-key-mismatch', file, metric: table.metric, mapKeys, countKeys })
    }
    for (const id of mapKeys) {
      const mapEntry = map[id]
      if (table.metric === 'branches') {
        if (!Array.isArray(mapEntry?.locations) || mapEntry.locations.some(location => location === null || typeof location !== 'object')) {
          problems.push({ code: 'invalid-branch-locations', file, id })
          continue
        }
        if (!isLine(mapEntry.line)) {
          problems.push({ code: 'invalid-location', file, metric: 'branches', id, detail: 'branch line missing' })
          continue
        }
        const counter = counts[id]
        if (!Array.isArray(counter) || counter.length !== mapEntry.locations.length) {
          problems.push({
            code: 'incomplete-branch-counts',
            file,
            id,
            expected: mapEntry.locations.length,
            actual: Array.isArray(counter) ? counter.length : null,
          })
          continue
        }
        for (const value of counter) if (!isCount(value)) problems.push({ code: 'invalid-count', file, metric: 'branches', id, value })
        continue
      }
      const span = table.metric === 'functions' ? mapEntry?.decl : mapEntry
      if (!isSpan(span)) {
        problems.push({ code: 'invalid-location', file, metric: table.metric, id })
        continue
      }
      const count = counts[id]
      if (!isCount(count)) problems.push({ code: 'invalid-count', file, metric: table.metric, id, value: count })
    }
  }
  return problems
}

/**
 * Convert one provider per-file summary entry into exact metric totals.
 * @param entry - `coverage-summary.json` per-file entry.
 * @returns the four totals objects.
 */
export function summaryTotals(entry) {
  const totals = {}
  for (const metric of COVERAGE_METRICS) {
    totals[metric] = { covered: entry[metric]?.covered ?? 0, total: entry[metric]?.total ?? 0 }
  }
  return totals
}

/**
 * Extract canonical objects from one Istanbul report.
 *
 * @param options - extraction inputs.
 * @param options.coverage - raw Istanbul report.
 * @param options.repoRoot - repository root used to normalize keys.
 * @returns the normalized file entries, the extracted object index and any problems.
 */
export function prepareCoverage({ coverage, repoRoot = REPO_ROOT }) {
  const problems = []
  const entries = new Map()
  for (const [rawKey, entry] of Object.entries(coverage)) {
    if (rawKey === 'total') continue
    const file = normalizeCoverageKey(rawKey, repoRoot)
    if (file.startsWith('/') || file.startsWith('..')) {
      problems.push({ code: 'out-of-scope-file', file, detail: 'report key is outside the repository root' })
      continue
    }
    if (entries.has(file)) {
      problems.push({ code: 'duplicate-file-entry', file })
      continue
    }
    problems.push(...validateFileCoverage(file, entry))
    entries.set(file, entry)
  }
  const objects = extractCoverageIndex(Object.fromEntries(entries), (key) => key)
  return { entries, objects, problems }
}

/**
 * Prove that the provider summary and the object report describe the same counts.
 *
 * Statements, branch locations and functions must agree exactly. Lines follow
 * Istanbul's provider semantics, which can count more executable lines than the
 * statement-start lines the object model keys on, so the object count may be
 * below the summary but never above it.
 * @param options - consistency inputs.
 * @param options.objects - extracted object index.
 * @param options.providerFiles - provider per-file summary map.
 * @returns the problems found (empty when consistent).
 */
export function validateReportConsistency({ objects, providerFiles }) {
  const problems = []
  for (const [file, extracted] of objects) {
    const summary = providerFiles.get(file)
    if (summary === undefined) continue
    for (const metric of ['statements', 'branches', 'functions']) {
      const expected = summary[metric]
      const actual = extracted[metric]
      if (expected === undefined) continue
      if (expected.covered !== actual.covered || expected.total !== actual.total) {
        problems.push({
          code: 'summary-object-mismatch',
          file,
          metric,
          summary: { covered: expected.covered, total: expected.total },
          objects: { covered: actual.covered, total: actual.total },
        })
      }
    }
    const summaryLines = summary.lines
    const objectLines = extracted.lines
    if (summaryLines !== undefined) {
      if (summaryLines.covered < objectLines.covered || summaryLines.total < objectLines.total) {
        problems.push({
          code: 'summary-object-mismatch',
          file,
          metric: 'lines',
          summary: { covered: summaryLines.covered, total: summaryLines.total },
          objects: { covered: objectLines.covered, total: objectLines.total },
        })
      }
    }
  }
  return problems
}

/**
 * Require a sealed run manifest before a baseline may be derived from it.
 *
 * Only a formal run (test execution gate PASS) may seed a baseline by default.
 * An explicit diagnostic derivation is allowed so an environment-blocked
 * machine can record a real measurement as a candidate; the candidate is
 * marked diagnostic and can never be accepted until a formal run replaces it.
 * @param manifest - sealed run manifest.
 * @param options - derivation options.
 * @param options.allowDiagnostic - permit a failed test execution gate.
 */
function requireFormalRun(manifest, { allowDiagnostic = false } = {}) {
  if (manifest === null || typeof manifest !== 'object') throw baselineError('run-manifest-missing', 'a baseline requires a sealed run manifest')
  if (manifest.manifestVersion !== 1) throw baselineError('run-manifest-version', 'unsupported run manifest version: ' + String(manifest.manifestVersion))
  if (manifest.status !== 'sealed') throw baselineError('run-not-sealed', 'a baseline requires a sealed run, found ' + String(manifest.status))
  if (manifest.execution?.formalBaselineEligibility !== 'PASS' && !allowDiagnostic) {
    throw baselineError(
      'not-formal-run',
      'a baseline requires a formal-baseline-eligible run: test execution gate ' + String(manifest.execution?.testExecutionGate)
        + ', test suite completeness ' + String(manifest.execution?.testSuiteCompleteness)
        + ', coverage evidence integrity ' + String(manifest.execution?.coverageEvidenceIntegrity)
        + ', formal baseline eligibility ' + String(manifest.execution?.formalBaselineEligibility),
    )
  }
  const identity = manifest.identity
  if (identity === null || typeof identity !== 'object' || typeof identity.coverageSourceFingerprint !== 'string') {
    throw baselineError('run-identity-missing', 'the sealed manifest carries no coverage source identity')
  }
}

/** Read one required digest entry for a provider report file. */
function reportDigest(manifest, file) {
  const report = manifest.reports?.[file]
  if (report === undefined) throw baselineError('report-digest-missing', 'the sealed manifest does not record ' + file)
  return report
}

/**
 * Build a candidate baseline from one sealed formal run.
 *
 * The measurement context is copied from the run manifest, never recomputed:
 * the baseline must report the real run identity that produced its counts.
 * @param options - baseline inputs.
 * @param options.manifest - sealed formal run manifest.
 * @param options.scope - resolved scope classification.
 * @param options.coverage - raw Istanbul report (`coverage-final.json`).
 * @param options.providerFiles - provider per-file summary map.
 * @param options.repoRoot - repository root.
 * @param options.generatedAt - generation timestamp; defaults to now.
 * @returns the candidate baseline object.
 */
export function buildCandidateBaseline({ manifest, scope, coverage, providerFiles, repoRoot = REPO_ROOT, generatedAt = new Date().toISOString(), allowDiagnostic = false }) {
  requireFormalRun(manifest, { allowDiagnostic })
  reportDigest(manifest, 'coverage-final.json')
  reportDigest(manifest, 'coverage-summary.json')
  const prepared = prepareCoverage({ coverage, repoRoot })
  if (prepared.problems.length > 0) {
    throw baselineError('invalid-report', 'the coverage report is not object-complete', prepared.problems)
  }
  const consistency = validateReportConsistency({ objects: prepared.objects, providerFiles })
  if (consistency.length > 0) {
    throw baselineError('invalid-report', 'the provider summary and the object report disagree', consistency)
  }
  const domains = {}
  const domainProblems = []
  for (const domain of scope.domains) {
    const files = {}
    const totals = Object.fromEntries(COVERAGE_METRICS.map(metric => [metric, { covered: 0, total: 0 }]))
    const notMeasured = []
    const excluded = domain.excluded
    for (const file of domain.included) {
      const summary = providerFiles.get(file)
      const objects = prepared.objects.get(file)
      if (summary === undefined || objects === undefined) {
        notMeasured.push(file)
        continue
      }
      const absolute = join(repoRoot, file)
      if (!existsSync(absolute)) {
        domainProblems.push({ code: 'file-missing', domain: domain.id, file })
        continue
      }
      const fileTotals = summaryTotals(summary)
      for (const metric of COVERAGE_METRICS) {
        totals[metric].covered += fileTotals[metric].covered
        totals[metric].total += fileTotals[metric].total
      }
      files[file] = {
        file,
        sourceSha256: sha256(readFileSync(absolute)),
        totals: fileTotals,
        objects: serializeFileObjects(objects),
      }
    }
    if (notMeasured.length > 0) domainProblems.push({ code: 'file-not-measured', domain: domain.id, files: notMeasured })
    domains[domain.id] = {
      label: domain.label,
      fileCount: domain.included.length,
      measuredFileCount: Object.keys(files).length,
      notMeasured,
      excluded,
      totals,
      files,
    }
  }
  if (domainProblems.length > 0) {
    throw baselineError('invalid-scope-measurement', 'a formal run must measure every in-scope file', domainProblems)
  }
  const identity = manifest.identity
  const formalBaselineEligibility = manifest.execution?.formalBaselineEligibility ?? 'NOT_RUN'
  const diagnosticOnly = formalBaselineEligibility !== 'PASS'
  return {
    baselineVersion: BASELINE_VERSION,
    kind: 'candidate',
    note: diagnosticOnly
      ? 'Object-level CANDIDATE baseline derived from one sealed run whose test execution gate is not PASS (diagnostic evidence only). It can never be accepted; regenerate it from a formal sealed run.'
      : 'Object-level candidate baseline derived from one sealed formal coverage run. Not maintainer-accepted until acceptCandidateBaseline records an explicit approval reference.',
    diagnosticOnly,
    testExecutionGate: manifest.execution?.testExecutionGate ?? 'NOT_RUN',
    testSuiteCompleteness: manifest.execution?.testSuiteCompleteness ?? 'NOT_RUN',
    coverageEvidenceIntegrity: manifest.execution?.coverageEvidenceIntegrity ?? 'NOT_RUN',
    formalBaselineEligibility,
    testPlan: manifest.execution?.plan?.kind ?? 'unclassified',
    producedBy: 'scripts/coverage/baseline.mjs',
    generatedAt,
    measurementContext: {
      runId: manifest.runId,
      manifestVersion: manifest.manifestVersion,
      status: manifest.status,
      startedAt: manifest.startedAt,
      finishedAt: manifest.finishedAt,
      command: manifest.command,
      argv: manifest.argv,
      git: manifest.git,
      execution: manifest.execution,
      environment: manifest.environment,
      identity,
      tool: identity.tool,
      fileCounts: identity.fileCounts,
      transformationContract: identity.transformationContract,
      reports: manifest.reports,
      layers: manifest.layers,
      limits: manifest.limits,
    },
    sourceIdentity: {
      coverageSourceFingerprint: identity.coverageSourceFingerprint,
      productSourceFingerprint: identity.productSourceFingerprint,
      engineeringSourceFingerprint: identity.engineeringSourceFingerprint,
      testHarnessFingerprint: identity.testHarnessFingerprint,
      scopeManifestFingerprint: identity.scopeManifestFingerprint,
      scopePolicyFingerprint: identity.scopePolicyFingerprint ?? null,
      scopeResolvedFingerprint: identity.scopeResolvedFingerprint ?? null,
      coverageConfigurationFingerprint: identity.coverageConfigurationFingerprint,
      lockfileFingerprint: identity.lockfileFingerprint,
    },
    scope: {
      scopeManifestFingerprint: identity.scopeManifestFingerprint,
      scopePolicyFingerprint: identity.scopePolicyFingerprint ?? null,
      scopeResolvedFingerprint: identity.scopeResolvedFingerprint ?? null,
      fileCounts: identity.fileCounts,
    },
    domains,
  }
}

/** Whether one metric totals object is well formed. */
function isTotals(totals) {
  if (totals === null || typeof totals !== 'object') return false
  return COVERAGE_METRICS.every(metric => isCount(totals[metric]?.covered) && isCount(totals[metric]?.total) && totals[metric].covered <= totals[metric].total)
}

/**
 * Validate the complete structure of one v2 baseline.
 * @param baseline - parsed baseline.
 * @returns the problems found (empty when valid).
 */
export function validateBaseline(baseline) {
  const problems = []
  if (baseline === null || typeof baseline !== 'object') return [{ code: 'baseline-not-an-object' }]
  if (baseline.baselineVersion !== BASELINE_VERSION) problems.push({ code: 'baseline-version-unsupported', expected: BASELINE_VERSION, actual: baseline.baselineVersion })
  if (baseline.kind !== 'candidate' && baseline.kind !== 'accepted') problems.push({ code: 'baseline-kind-invalid', actual: baseline.kind })
  const context = baseline.measurementContext
  if (context === null || typeof context !== 'object') {
    problems.push({ code: 'measurement-context-missing' })
  } else {
    if (typeof context.runId !== 'string' || context.runId.length === 0) problems.push({ code: 'measurement-run-id-missing' })
    if (typeof context.startedAt !== 'string') problems.push({ code: 'measurement-start-missing' })
    if (typeof context.finishedAt !== 'string') problems.push({ code: 'measurement-finish-missing' })
    if (context.execution === null || typeof context.execution !== 'object') problems.push({ code: 'measurement-execution-missing' })
    if (context.environment === null || typeof context.environment !== 'object') problems.push({ code: 'measurement-environment-missing' })
    if (context.identity === null || typeof context.identity !== 'object') problems.push({ code: 'measurement-identity-missing' })
    else if (typeof context.identity.coverageSourceFingerprint !== 'string') problems.push({ code: 'measurement-source-fingerprint-missing' })
  }
  if (baseline.kind === 'accepted') {
    const approval = baseline.approval
    if (approval === null || typeof approval !== 'object' || typeof approval.reference !== 'string' || approval.reference.length === 0) {
      problems.push({ code: 'accepted-baseline-approval-missing' })
    }
  }
  const domains = baseline.domains
  if (domains === null || typeof domains !== 'object') {
    problems.push({ code: 'baseline-domains-missing' })
    return problems
  }
  for (const [domainId, domain] of Object.entries(domains)) {
    if (domain === null || typeof domain !== 'object' || domain.files === null || typeof domain.files !== 'object') {
      problems.push({ code: 'baseline-domain-invalid', domain: domainId })
      continue
    }
    if (!isTotals(domain.totals)) problems.push({ code: 'baseline-domain-totals-invalid', domain: domainId })
    for (const [file, entry] of Object.entries(domain.files)) {
      if (entry === null || typeof entry !== 'object') {
        problems.push({ code: 'baseline-file-invalid', domain: domainId, file })
        continue
      }
      if (typeof entry.sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(entry.sourceSha256)) problems.push({ code: 'baseline-file-source-digest-invalid', domain: domainId, file })
      if (!isTotals(entry.totals)) problems.push({ code: 'baseline-file-totals-invalid', domain: domainId, file })
      const objects = entry.objects
      if (objects === null || typeof objects !== 'object' || objects.covered === null || typeof objects.covered !== 'object') {
        problems.push({ code: 'baseline-file-objects-invalid', domain: domainId, file })
        continue
      }
      for (const metric of COVERAGE_METRICS) {
        if (!Array.isArray(objects.covered[metric]) || !objects.covered[metric].every(key => typeof key === 'string')) {
          problems.push({ code: 'baseline-covered-keys-invalid', domain: domainId, file, metric })
        }
      }
      if (objects.fingerprints === null || typeof objects.fingerprints !== 'object') problems.push({ code: 'baseline-file-fingerprints-missing', domain: domainId, file })
      else if (COVERAGE_METRICS.slice(0, 3).some(metric => typeof objects.fingerprints[metric] !== 'string')) problems.push({ code: 'baseline-file-fingerprints-invalid', domain: domainId, file })
    }
  }
  return problems
}

/**
 * Throw when one v2 baseline is invalid.
 * @param baseline - parsed baseline.
 * @param source - label used in the error message.
 * @returns the validated baseline.
 */
export function assertValidBaseline(baseline, source = 'baseline') {
  const problems = validateBaseline(baseline)
  if (problems.length > 0) throw baselineError('baseline-invalid', source + ' is not a valid v2 baseline', problems)
  return baseline
}

/**
 * Read and validate one baseline file.
 * @param path - baseline file path.
 * @param source - human-readable label.
 * @returns the parsed baseline.
 */
export function readBaselineFile(path, source = path) {
  if (!existsSync(path)) throw baselineError('baseline-missing', 'no baseline at ' + path)
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw baselineError('baseline-unreadable', 'cannot parse ' + path + ': ' + (error instanceof Error ? error.message : String(error)))
  }
  return assertValidBaseline(parsed, source)
}

/** Write one JSON document atomically: staging file then rename. */
export function writeJsonAtomic(path, value) {
  mkdirSync(join(path, '..'), { recursive: true })
  const temporary = path + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
  renameSync(temporary, path)
}

/**
 * Write a candidate baseline.
 *
 * The accepted baseline path is protected: a candidate can never be written
 * over it, and an existing accepted baseline is left untouched.
 * @param baseline - candidate baseline object.
 * @param options - write options.
 * @param options.path - destination path; defaults to the candidate path.
 * @returns the written path.
 */
export function writeCandidateBaseline(baseline, { path = CANDIDATE_BASELINE_PATH } = {}) {
  const resolved = path
  if (resolved === ACCEPTED_BASELINE_PATH || resolved.endsWith(ACCEPTED_BASELINE_FILENAME)) {
    throw baselineError('accepted-baseline-protected', 'a candidate baseline can never be written to the accepted baseline path: ' + resolved)
  }
  if (baseline?.kind !== 'candidate') throw baselineError('not-a-candidate', 'only a candidate baseline may be written here')
  assertValidBaseline(baseline, 'candidate baseline')
  writeJsonAtomic(resolved, baseline)
  return resolved
}

/**
 * Promote one candidate baseline to the accepted baseline.
 *
 * An explicit maintainer approval reference is mandatory, and an existing
 * accepted baseline is never overwritten silently: it must be replaced
 * deliberately, and the replacement records the previous run.
 * @param options - acceptance inputs.
 * @param options.candidatePath - candidate baseline path.
 * @param options.acceptedPath - accepted baseline destination.
 * @param options.reference - explicit maintainer approval reference.
 * @param options.approvedBy - approver identity recorded with the approval.
 * @param options.approvedAt - approval timestamp; defaults to now.
 * @param options.replace - deliberately replace an existing accepted baseline.
 * @returns the accepted baseline object.
 */
export function acceptCandidateBaseline({
  candidatePath = CANDIDATE_BASELINE_PATH,
  acceptedPath = ACCEPTED_BASELINE_PATH,
  reference,
  approvedBy = 'maintainer',
  approvedAt = new Date().toISOString(),
  replace = false,
} = {}) {
  if (typeof reference !== 'string' || reference.trim().length === 0) {
    throw baselineError('approval-reference-required', 'accepting a baseline requires an explicit maintainer approval reference')
  }
  if (typeof approvedBy !== 'string' || approvedBy.trim().length === 0) {
    throw baselineError('approver-required', 'accepting a baseline requires the approver identity')
  }
  if (candidatePath === acceptedPath) throw baselineError('baseline-path-conflict', 'candidate and accepted baseline paths must differ')
  const candidate = readBaselineFile(candidatePath, 'candidate baseline')
  if (candidate.kind !== 'candidate') throw baselineError('not-a-candidate', 'only a candidate baseline may be accepted: ' + candidatePath)
  if (candidate.diagnosticOnly === true) {
    throw baselineError('diagnostic-candidate-not-acceptable', 'a diagnostic candidate (test execution gate ' + String(candidate.testExecutionGate) + ', formal baseline eligibility ' + String(candidate.formalBaselineEligibility) + ') can never be accepted; regenerate it from a formal sealed run')
  }
  if (candidate.formalBaselineEligibility !== 'PASS' || candidate.measurementContext?.execution?.formalBaselineEligibility !== 'PASS') {
    throw baselineError(
      'not-formal-candidate',
      'accepting a baseline requires a formal-baseline-eligible candidate: recorded formal baseline eligibility is ' + String(candidate.formalBaselineEligibility ?? candidate.measurementContext?.execution?.formalBaselineEligibility),
    )
  }
  let replaced = null
  if (existsSync(acceptedPath)) {
    let existing = null
    try {
      existing = readBaselineFile(acceptedPath, 'accepted baseline')
    } catch {
      existing = null
    }
    if (!replace) {
      throw baselineError('accepted-baseline-exists', 'an accepted baseline already exists and is never silently overwritten: ' + acceptedPath, {
        existingRunId: existing?.measurementContext?.runId ?? null,
      })
    }
    replaced = {
      runId: existing?.measurementContext?.runId ?? null,
      approvedAt: existing?.approval?.approvedAt ?? null,
      reference: existing?.approval?.reference ?? null,
    }
  }
  const accepted = {
    ...candidate,
    kind: 'accepted',
    approval: {
      reference: reference.trim(),
      approvedBy: approvedBy.trim(),
      approvedAt,
      candidateRunId: candidate.measurementContext.runId,
      ...(replaced === null ? {} : { replaces: replaced }),
    },
  }
  assertValidBaseline(accepted, 'accepted baseline')
  writeJsonAtomic(acceptedPath, accepted)
  return accepted
}

/** Load one baseline input that may be a path or an already parsed object. */
function resolveBaselineInput(input) {
  return typeof input === 'string' ? readBaselineFile(input) : assertValidBaseline(input, 'baseline')
}

/** Compare one metric's provider totals and report the delta. */
function totalsDelta(baseTotals, candidateTotals, metric) {
  const base = baseTotals?.[metric] ?? { covered: 0, total: 0 }
  const candidate = candidateTotals?.[metric] ?? { covered: 0, total: 0 }
  return {
    covered: { base: base.covered, candidate: candidate.covered, delta: candidate.covered - base.covered },
    total: { base: base.total, candidate: candidate.total, delta: candidate.total - base.total },
  }
}

/** Compare the covered object keys of two metrics. */
function objectKeyDelta(baseKeys, candidateKeys) {
  const base = new Set(baseKeys ?? [])
  const candidate = new Set(candidateKeys ?? [])
  return {
    lost: [...base].filter(key => !candidate.has(key)),
    gained: [...candidate].filter(key => !base.has(key)),
  }
}

/**
 * Produce a reviewable per-file and per-object diff between two baselines.
 *
 * The diff answers what a maintainer reviews before accepting a candidate:
 * which run produced each side, which files were added or removed, which
 * covered objects were lost or gained, and which totals or map fingerprints
 * moved. It never rewrites either input.
 * @param baseInput - accepted (or older) baseline object or path.
 * @param candidateInput - candidate baseline object or path.
 * @returns the reviewable diff.
 */
export function diffBaselines(baseInput, candidateInput) {
  const base = resolveBaselineInput(baseInput)
  const candidate = resolveBaselineInput(candidateInput)
  const domains = {}
  const summary = { filesAdded: 0, filesRemoved: 0, objectsLost: 0, objectsGained: 0, totals: {} }
  for (const metric of COVERAGE_METRICS) summary.totals[metric] = { covered: 0, total: 0 }
  const domainIds = [...new Set([...Object.keys(base.domains), ...Object.keys(candidate.domains)])].sort()
  for (const domainId of domainIds) {
    const baseDomain = base.domains[domainId]
    const candidateDomain = candidate.domains[domainId]
    const baseFiles = baseDomain?.files ?? {}
    const candidateFiles = candidateDomain?.files ?? {}
    const filesAdded = Object.keys(candidateFiles).filter(file => baseFiles[file] === undefined).sort()
    const filesRemoved = Object.keys(baseFiles).filter(file => candidateFiles[file] === undefined).sort()
    const objectsLost = []
    const objectsGained = []
    const fileChanges = []
    for (const file of Object.keys(baseFiles).filter(name => candidateFiles[name] !== undefined).sort()) {
      const before = baseFiles[file]
      const after = candidateFiles[file]
      const lost = []
      const gained = []
      for (const metric of COVERAGE_METRICS) {
        const delta = objectKeyDelta(before.objects?.covered?.[metric], after.objects?.covered?.[metric])
        lost.push(...delta.lost.map(key => ({ metric, key })))
        gained.push(...delta.gained.map(key => ({ metric, key })))
      }
      objectsLost.push(...lost.map(entry => ({ file, ...entry })))
      objectsGained.push(...gained.map(entry => ({ file, ...entry })))
      const totals = Object.fromEntries(COVERAGE_METRICS.map(metric => [metric, totalsDelta(before.totals, after.totals, metric)]))
      const fingerprintsChanged = COVERAGE_METRICS.slice(0, 3).filter(metric => before.objects?.fingerprints?.[metric] !== after.objects?.fingerprints?.[metric])
      const sourceChanged = before.sourceSha256 !== after.sourceSha256
      if (lost.length > 0 || gained.length > 0 || fingerprintsChanged.length > 0 || sourceChanged || Object.values(totals).some(delta => delta.covered.delta !== 0 || delta.total.delta !== 0)) {
        fileChanges.push({ file, sourceChanged, fingerprintsChanged, lost, gained, totals })
      }
    }
    summary.filesAdded += filesAdded.length
    summary.filesRemoved += filesRemoved.length
    summary.objectsLost += objectsLost.length
    summary.objectsGained += objectsGained.length
    for (const metric of COVERAGE_METRICS) {
      const delta = totalsDelta(baseDomain?.totals, candidateDomain?.totals, metric)
      summary.totals[metric].covered += delta.covered.delta
      summary.totals[metric].total += delta.total.delta
    }
    domains[domainId] = {
      baseRunId: base.measurementContext.runId,
      candidateRunId: candidate.measurementContext.runId,
      totals: Object.fromEntries(COVERAGE_METRICS.map(metric => [metric, totalsDelta(baseDomain?.totals, candidateDomain?.totals, metric)])),
      filesAdded,
      filesRemoved,
      fileChanges,
      objectsLost,
      objectsGained,
    }
  }
  return {
    base: {
      kind: base.kind,
      runId: base.measurementContext.runId,
      startedAt: base.measurementContext.startedAt,
      finishedAt: base.measurementContext.finishedAt,
      sourceFingerprint: base.measurementContext.identity?.coverageSourceFingerprint ?? null,
      approval: base.approval ?? null,
    },
    candidate: {
      kind: candidate.kind,
      runId: candidate.measurementContext.runId,
      startedAt: candidate.measurementContext.startedAt,
      finishedAt: candidate.measurementContext.finishedAt,
      sourceFingerprint: candidate.measurementContext.identity?.coverageSourceFingerprint ?? null,
      approval: candidate.approval ?? null,
    },
    summary,
    domains,
  }
}

/**
 * Render a baseline diff as stable review lines.
 * @param diff - result of {@link diffBaselines}.
 * @returns the lines.
 */
export function renderBaselineDiff(diff) {
  const lines = [
    'baseline diff',
    '  base:      ' + diff.base.kind + ' run ' + diff.base.runId + ' (' + diff.base.startedAt + ' -> ' + diff.base.finishedAt + ')',
    '  candidate: ' + diff.candidate.kind + ' run ' + diff.candidate.runId + ' (' + diff.candidate.startedAt + ' -> ' + diff.candidate.finishedAt + ')',
    '  files: +' + diff.summary.filesAdded + ' / -' + diff.summary.filesRemoved,
    '  objects: +' + diff.summary.objectsGained + ' gained / -' + diff.summary.objectsLost + ' lost',
  ]
  for (const metric of COVERAGE_METRICS) {
    const totals = diff.summary.totals[metric]
    lines.push('  ' + metric + ': covered ' + (totals.covered >= 0 ? '+' : '') + totals.covered + ', total ' + (totals.total >= 0 ? '+' : '') + totals.total)
  }
  for (const [domainId, domain] of Object.entries(diff.domains)) {
    lines.push(domainId + ':')
    if (domain.filesAdded.length > 0) lines.push('  added files: ' + domain.filesAdded.join(', '))
    if (domain.filesRemoved.length > 0) lines.push('  removed files: ' + domain.filesRemoved.join(', '))
    for (const change of domain.fileChanges) {
      const pieces = []
      if (change.sourceChanged) pieces.push('source changed')
      if (change.fingerprintsChanged.length > 0) pieces.push('map changed: ' + change.fingerprintsChanged.join(','))
      if (change.lost.length > 0) pieces.push('lost ' + String(change.lost.length) + ' objects')
      if (change.gained.length > 0) pieces.push('gained ' + String(change.gained.length) + ' objects')
      lines.push('  ' + change.file + ': ' + pieces.join('; '))
    }
  }
  return lines
}

/** Read a baseline path argument from a small command line. */
function optionValue(argv, name) {
  const index = argv.indexOf(name)
  if (index === -1) return undefined
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--')) throw baselineError('argument-value-missing', name + ' requires a value')
  return value
}

/**
 * Run the baseline command line.
 *
 * Commands:
 *   diff   [--base <path>] [--candidate <path>] [--json]
 *   accept --reference <ref> [--approved-by <name>] [--candidate <path>]
 *          [--accepted <path>] [--replace] [--json]
 * @param argv - process arguments after the script path.
 * @returns the process exit code.
 */
export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv
  if (command === undefined || command === '--help' || command === '-h') {
    console.log('usage: node scripts/coverage/baseline.mjs <diff|accept> [options]')
    console.log('  diff   [--base <path>] [--candidate <path>] [--json]')
    console.log('  accept --reference <ref> [--approved-by <name>] [--candidate <path>] [--accepted <path>] [--replace] [--json]')
    return command === undefined ? 1 : 0
  }
  try {
    if (command === 'diff') {
      const basePath = optionValue(rest, '--base') ?? ACCEPTED_BASELINE_PATH
      const candidatePath = optionValue(rest, '--candidate') ?? CANDIDATE_BASELINE_PATH
      const diff = diffBaselines(basePath, candidatePath)
      if (rest.includes('--json')) console.log(JSON.stringify(diff, null, 2))
      else for (const line of renderBaselineDiff(diff)) console.log(line)
      return 0
    }
    if (command === 'accept') {
      const acceptedPath = optionValue(rest, '--accepted') ?? ACCEPTED_BASELINE_PATH
      const accepted = acceptCandidateBaseline({
        candidatePath: optionValue(rest, '--candidate') ?? CANDIDATE_BASELINE_PATH,
        acceptedPath,
        reference: optionValue(rest, '--reference'),
        approvedBy: optionValue(rest, '--approved-by') ?? 'maintainer',
        replace: rest.includes('--replace'),
      })
      if (rest.includes('--json')) console.log(JSON.stringify(accepted, null, 2))
      else {
        console.log('accepted baseline written: ' + acceptedPath)
        console.log('  runId: ' + accepted.measurementContext.runId)
        console.log('  reference: ' + accepted.approval.reference + ' (' + accepted.approval.approvedBy + ', ' + accepted.approval.approvedAt + ')')
        if (accepted.approval.replaces !== undefined) console.log('  replaces: ' + JSON.stringify(accepted.approval.replaces))
      }
      return 0
    }
    console.error('unknown baseline command: ' + command)
    return 1
  } catch (error) {
    const code = error instanceof Error && typeof error.code === 'string' ? error.code : 'baseline-error'
    console.error('baseline ' + command + ' refused [' + code + ']: ' + (error instanceof Error ? error.message : String(error)))
    if (error instanceof Error && error.detail !== undefined) console.error(JSON.stringify(error.detail, null, 2))
    return 1
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main()
