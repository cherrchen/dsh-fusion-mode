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
 *                                   [--require-complete] [--policy <id|path>]
 *                                   [--repo-root <dir>] [--manifest <path>]
 *
 * `--repo-root` and `--manifest` exist so the exact gate can be exercised
 * against a synthetic checkout (the CI dry run); production invocations use
 * the module's own repository.
 *
 * `--require-complete` adds the exact 100% gate: every declared domain and file
 * must have covered == total for statements, branches, functions and lines, a
 * domain metric with an empty denominator is invalid, and every lane the
 * selected policy declares required must be present in the sealed run. A
 * partial run (non-formal test plan) can never satisfy it.
 *
 * Exit codes: 0 PASS / PASS-CANDIDATE, 1 REGRESSION-FAIL or COMPLETION-FAIL,
 * 2 SCOPE-FAIL (or the check could not run), 3 IDENTITY-FAIL, 4 DIAGNOSTIC-ONLY.
 *
 * @module scripts/coverage/check
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, globToRegExp, loadManifest, resolveScope, scanIgnoreDirectives } from './scope.mjs'
import { buildReport, loadProviderReport, parseArgs as parseCollectArgs } from './collect.mjs'
import {
  historicalObjectUniverseFingerprint,
  runManifestPath,
  scopePolicyFingerprint,
  sha256,
  verifyRunManifest,
} from './run-manifest.mjs'
import { COVERAGE_METRICS, compareCoverageObjects } from './coverage-objects.mjs'
import { evaluateCompletion } from './completion.mjs'
import { applyExactHistoricalMappings } from './historical-mapping.mjs'
import { DEFAULT_POLICY_ID, loadPolicySync } from './policy.mjs'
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
  'COMPLETION-FAIL': 1,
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
  const options = { json: false, baseRevision: undefined, baselinePath: undefined, requireComplete: false, policySpec: undefined, repoRoot: undefined, manifestPath: undefined }
  const forwarded = []
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--json') {
      options.json = true
      continue
    }
    if (argument === '--require-complete') {
      options.requireComplete = true
      continue
    }
    if (argument === '--policy') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--policy requires an id or a path')
      options.policySpec = value
      index += 1
      continue
    }
    if (argument.startsWith('--policy=')) {
      options.policySpec = argument.slice('--policy='.length)
      continue
    }
    if (argument === '--repo-root') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--repo-root requires a path')
      options.repoRoot = value
      index += 1
      continue
    }
    if (argument === '--manifest') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--manifest requires a path')
      options.manifestPath = value
      index += 1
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
  return {
    ...parseCollectArgs(forwarded),
    json: options.json,
    baseRevision: options.baseRevision,
    baselinePath: options.baselinePath,
    requireComplete: options.requireComplete,
    policySpec: options.policySpec,
    repoRoot: options.repoRoot,
    manifestPath: options.manifestPath,
  }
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
          findings.push({ code: 'covered-regression', domain: domainId, file: entry.file, metric, detail: prior[metric].covered + ' -> ' + entry[metric].covered })
        }
        if (entry[metric].total < (prior[metric]?.total ?? 0)) {
          findings.push({ code: 'denominator-shrink', domain: domainId, file: entry.file, metric, detail: prior[metric].total + ' -> ' + entry[metric].total })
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
    return { digest: null, error: String(error) }
  }
}

/** Read the scope manifest bytes at one revision; null when the revision has none. */
function readManifestAtRevision(repoRoot, revision, manifestRelativePath) {
  try {
    const bytes = execFileSync('git', ['show', revision + ':' + manifestRelativePath], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
    return { bytes, error: null }
  } catch (error) {
    return { bytes: null, error: error.message }
  }
}

/** The scope-manifest fingerprint a baseline records for the run it measured. */
export function baselineScopeManifestFingerprint(baseline) {
  return baseline?.sourceIdentity?.scopeManifestFingerprint
    ?? baseline?.measurementContext?.identity?.scopeManifestFingerprint
    ?? baseline?.scope?.scopeManifestFingerprint
    ?? null
}

/** The scope-policy fingerprint a baseline records, when its run format carries one. */
export function baselineScopePolicyFingerprint(baseline) {
  return baseline?.sourceIdentity?.scopePolicyFingerprint
    ?? baseline?.measurementContext?.identity?.scopePolicyFingerprint
    ?? baseline?.scope?.scopePolicyFingerprint
    ?? null
}

/** Find one measured file entry in one baseline. */
export function findBaselineFileEntry(baseline, file) {
  for (const domain of Object.values(baseline.domains ?? {})) {
    const entry = domain.files?.[file]
    if (entry !== undefined) return { domain, entry }
  }
  return null
}

/** The sorted measured file paths of one baseline domain. */
function baselineDomainFiles(baseline, domainId) {
  return Object.keys(baseline.domains?.[domainId]?.files ?? {}).sort()
}

/**
 * Compare the historical object universe of an accepted baseline with the
 * current scope policy.
 *
 * DEC-B3-16 splits the old single scope-manifest fingerprint into three
 * identities: the policy rules (what the manifest declares), the resolved file
 * set (what the current worktree measures) and the historical object universe
 * (the exact baseline files and their recorded source digests). A legal new
 * file changes the resolved identity but never the historical universe; a rule
 * that no longer covers a historical file, a new exclusion that hides one, a
 * newly approved ignore directive or a removed historical file is reported as
 * an identity problem instead of being absorbed by a byte-level fingerprint
 * mismatch.
 * @param options - analysis inputs.
 * @param options.baseline - parsed accepted baseline.
 * @param options.baselineManifest - scope manifest as it was at the baseline revision.
 * @param options.currentManifest - current scope manifest.
 * @param options.currentScope - current resolved scope.
 * @param options.sourceChanges - collected base-to-candidate source changes, when known.
 * @returns the problems, notes, policy identities and historical universe facts.
 */
export function analyzeHistoricalScope({ baseline, baselineManifest, currentManifest, currentScope, sourceChanges = null }) {
  const problems = []
  const notes = []
  const baselinePolicy = scopePolicyFingerprint(baselineManifest)
  const currentPolicy = scopePolicyFingerprint(currentManifest)
  const changes = sourceChanges?.files ?? new Map()
  const renameTargets = new Map()
  for (const [candidateFile, change] of changes) {
    if (change.status === 'renamed' && typeof change.basePath === 'string') renameTargets.set(change.basePath, candidateFile)
  }
  const includedByFile = new Map()
  for (const domain of currentScope.domains) for (const file of domain.included) includedByFile.set(file, domain.id)
  const excludedByFile = new Map()
  for (const domain of currentScope.domains) for (const entry of domain.excluded) excludedByFile.set(entry.file, domain.id)
  const historical = {
    universeFingerprint: historicalObjectUniverseFingerprint(baseline),
    files: 0,
    present: 0,
    provenDeleted: [],
    provenRenamed: [],
    missing: [],
  }
  for (const domainId of Object.keys(baseline.domains ?? {})) {
    for (const file of baselineDomainFiles(baseline, domainId)) {
      historical.files += 1
      const change = changes.get(file)
      if (change?.status === 'deleted') {
        historical.provenDeleted.push(file)
        continue
      }
      const renameTarget = renameTargets.get(file)
      const candidateFile = renameTarget ?? file
      if (renameTarget !== undefined) historical.provenRenamed.push({ from: file, to: renameTarget })
      if (includedByFile.get(candidateFile) === domainId) {
        historical.present += 1
        continue
      }
      historical.missing.push({ domain: domainId, file })
      if (excludedByFile.has(candidateFile)) {
        problems.push({ code: 'historical-file-excluded', domain: domainId, file, detail: 'the current scope policy excludes a file the accepted baseline measured' })
      } else {
        problems.push({ code: 'historical-file-out-of-scope', domain: domainId, file, detail: 'the current scope policy no longer includes a file the accepted baseline measured' })
      }
    }
  }
  const additive = { includes: [], excludes: [], planned: [], audit: [], ignore: [] }
  const provenDeleted = new Set(historical.provenDeleted)
  if (baselinePolicy !== currentPolicy) {
    for (const domain of baselineManifest.domains ?? []) {
      const currentDomain = (currentManifest.domains ?? []).find(entry => entry.id === domain.id)
      // A rule may legitimately disappear together with every historical file it
      // covered; it is only a removed obligation while a still-present
      // historical file depended on it.
      const historicalFiles = baselineDomainFiles(baseline, domain.id).filter(file => !provenDeleted.has(file))
      for (const pattern of domain.includes ?? []) {
        const regExp = globToRegExp(pattern)
        const matched = historicalFiles.filter(file => regExp.test(file))
        if (matched.length === 0) continue
        if (currentDomain === undefined || !(currentDomain.includes ?? []).includes(pattern)) {
          problems.push({ code: 'scope-policy-rule-removed', domain: domain.id, pattern, matchedFiles: matched.length, detail: 'the include rule that covered historical files is no longer declared' })
        }
      }
      for (const pattern of currentDomain?.includes ?? []) {
        if (!(domain.includes ?? []).includes(pattern)) additive.includes.push({ domain: domain.id, pattern })
      }
      for (const entry of currentDomain?.excludes ?? []) {
        if (!(domain.excludes ?? []).some(base => base.pattern === entry.pattern)) additive.excludes.push({ domain: domain.id, pattern: entry.pattern })
      }
    }
    for (const entry of currentManifest.plannedScopeDeclarations ?? []) {
      const known = (baselineManifest.plannedScopeDeclarations ?? []).some(base => base.kind === entry.kind && (base.domain ?? null) === (entry.domain ?? null) && base.pattern === entry.pattern)
      if (!known) additive.planned.push(entry.pattern)
    }
    const baselineApproved = baselineManifest.ignoreDirectivePolicy?.approved ?? []
    for (const entry of currentManifest.ignoreDirectivePolicy?.approved ?? []) {
      if (!baselineApproved.some(base => base.file === entry.file && base.directive === entry.directive)) {
        problems.push({ code: 'scope-ignore-policy-expanded', file: entry.file, directive: entry.directive, detail: 'a newly approved coverage ignore weakens the historical coverage obligation' })
      }
    }
    const currentPatterns = new Set(currentManifest.ignoreDirectivePolicy?.directivePatterns ?? [])
    for (const pattern of baselineManifest.ignoreDirectivePolicy?.directivePatterns ?? []) {
      if (!currentPatterns.has(pattern)) problems.push({ code: 'scope-ignore-pattern-removed', pattern, detail: 'the ignore directive detection contract lost a directive pattern' })
    }
    const baselineAuditPatterns = new Set((baselineManifest.wholeRepositoryAudit?.categories ?? []).flatMap(entry => entry.patterns ?? []))
    for (const entry of currentManifest.wholeRepositoryAudit?.categories ?? []) {
      for (const pattern of entry.patterns ?? []) if (!baselineAuditPatterns.has(pattern)) additive.audit.push(pattern)
    }
    if (problems.length === 0) {
      notes.push({
        code: 'scope-policy-additive-change',
        baselinePolicyFingerprint: baselinePolicy,
        currentPolicyFingerprint: currentPolicy,
        addedIncludes: additive.includes.length,
        addedExcludes: additive.excludes.length,
        addedPlannedDeclarations: additive.planned.length,
        addedAuditPatterns: additive.audit.length,
        detail: 'the scope policy gained declarations for new files but lost no declaration that covered a historical file',
      })
    }
  }
  return {
    problems,
    notes,
    policy: {
      baselineFingerprint: baselinePolicy,
      currentFingerprint: currentPolicy,
      same: baselinePolicy === currentPolicy,
      additive,
    },
    historical,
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
export function verifyBaselinePairing({
  baseline,
  manifest,
  repoRoot = REPO_ROOT,
  baseRevision = undefined,
  scopeManifest = undefined,
  scopeManifestPath = undefined,
  currentScope = undefined,
}) {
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
  if (JSON.stringify(baseIdentity.transformationContract) !== JSON.stringify(currentIdentity.transformationContract)) {
    problems.push({ code: 'mapping-contract-drift', expected: baseIdentity.transformationContract, actual: currentIdentity.transformationContract })
  }
  if (problems.length > 0) return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
  if (baseIdentity.coverageSourceFingerprint === currentIdentity.coverageSourceFingerprint) {
    return { mode: 'strict', verified: true, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
  }
  const requested = baseRevision ?? baseContext.git?.commit
  if (typeof requested !== 'string' || requested.length === 0) {
    problems.push({ code: 'baseline-base-unknown', detail: 'the source changed but the baseline records no Git commit to diff against; pass --base <rev>' })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
  }
  const resolved = gitText(repoRoot, ['rev-parse', '--verify', requested + '^{commit}'])
  if (resolved === null) {
    problems.push({ code: 'base-unresolvable', revision: requested })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
  }
  const head = gitText(repoRoot, ['rev-parse', 'HEAD'])
  if (head === null) {
    problems.push({ code: 'git-unavailable', detail: 'cannot resolve HEAD to prove the base revision belongs to the current lineage' })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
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
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
  }
  let sourceChanges
  try {
    sourceChanges = collectSourceChanges({ repoRoot, base: resolved, candidate: WORKTREE })
  } catch (error) {
    problems.push({ code: 'source-diff-unavailable', detail: String(error) })
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: null }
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
  const manifestRelativePath = scopeManifestPath === undefined
    ? 'scripts/coverage/scope.manifest.json'
    : relative(repoRoot, scopeManifestPath).split(sep).join(posix.sep)
  const recordedScopeManifest = baselineScopeManifestFingerprint(baseline)
  const recordedPolicy = baselineScopePolicyFingerprint(baseline)
  const effectiveManifestPath = scopeManifestPath === undefined ? join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json') : scopeManifestPath
  const effectiveManifest = scopeManifest ?? loadManifest(effectiveManifestPath)
  const currentManifestDigest = existsSync(effectiveManifestPath) ? sha256(readFileSync(effectiveManifestPath)) : null
  const baseManifestRead = readManifestAtRevision(repoRoot, resolved, manifestRelativePath)
  let scopeAnalysis = null
  let baseManifest = null
  if (recordedScopeManifest === null) {
    problems.push({ code: 'baseline-scope-identity-unproven', detail: 'the baseline records no scope-manifest fingerprint, so its historical scope obligations cannot be bound' })
  } else if (baseManifestRead.bytes !== null && sha256(baseManifestRead.bytes) !== recordedScopeManifest) {
    problems.push({ code: 'baseline-scope-manifest-tampered', expected: recordedScopeManifest, actual: sha256(baseManifestRead.bytes), revision: resolved })
  } else if (baseManifestRead.bytes !== null) {
    try {
      baseManifest = JSON.parse(baseManifestRead.bytes.toString('utf8'))
    } catch (error) {
      problems.push({ code: 'baseline-scope-manifest-unreadable', revision: resolved, detail: error.message })
    }
  } else if (currentManifestDigest === recordedScopeManifest) {
    // The revision does not carry the manifest (for example when a local
    // ignore rule kept it untracked), but the current bytes reproduce the
    // fingerprint the baseline measured: the policy provably did not change.
    baseManifest = effectiveManifest
    notes.push({ code: 'baseline-scope-manifest-proven-by-current-bytes' })
  } else {
    problems.push({ code: 'baseline-scope-manifest-missing', revision: resolved, manifest: manifestRelativePath, detail: 'the baseline revision contains no scope manifest and the current bytes do not reproduce the recorded policy fingerprint', error: baseManifestRead.error })
  }
  if (baseManifest !== null) {
    if (recordedPolicy !== null && scopePolicyFingerprint(baseManifest) !== recordedPolicy) {
      problems.push({ code: 'baseline-scope-policy-unproven', expected: recordedPolicy, actual: scopePolicyFingerprint(baseManifest), detail: 'the baseline records a scope-policy fingerprint that its revision manifest does not reproduce' })
    }
    const effectiveScope = currentScope ?? resolveScope({ manifest: effectiveManifest, repoRoot })
    scopeAnalysis = analyzeHistoricalScope({ baseline, baselineManifest: baseManifest, currentManifest: effectiveManifest, currentScope: effectiveScope, sourceChanges })
    appendPairingProblems(problems, scopeAnalysis.problems)
    appendPairingNotes(notes, scopeAnalysis.notes)
  }
  if (problems.length > 0) {
    return { mode: 'refused', verified: false, problems, notes, diagnostic, base: null, fileProblems, changes: null, scope: scopeAnalysis }
  }
  return { mode: 'changed', verified: true, problems, notes, diagnostic, base: resolved, fileProblems, changes: sourceChanges, scope: scopeAnalysis }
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
    // rangeRewritten already proved both endpoints are outside every non-empty
    // (rewritten) hunk, so the translation always has a candidate position.
    const mappedStart = mapBaseLineToCandidate(hunks, startLine)
    const mappedEnd = mapBaseLineToCandidate(hunks, endLine)
    return { mapped: true, key: String(mappedStart) + ':' + parts[1] + ':' + String(mappedEnd) + ':' + parts[3] }
  }
  if (metric === 'branches') {
    if (parts.length !== 5) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
    const branchLine = numeric[0]
    const locationLine = numeric[3]
    const hasLocationLine = Number.isFinite(locationLine)
    if (rangeRewritten(hunks, branchLine, branchLine)) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    const mappedBranch = mapBaseLineToCandidate(hunks, branchLine)
    if (!hasLocationLine) {
      // Implicit branch locations (else arms) carry no position of their own;
      // only the branch line identifies them, so keep the remaining key parts.
      return { mapped: true, key: String(mappedBranch) + ':' + parts[1] + ':' + parts[2] + ':' + parts[3] + ':' + parts[4] }
    }
    if (rangeRewritten(hunks, locationLine, locationLine)) return { mapped: false, rewritten: true, reason: 'branch-inside-rewritten-code' }
    const mappedLocation = mapBaseLineToCandidate(hunks, locationLine)
    return { mapped: true, key: String(mappedBranch) + ':' + parts[1] + ':' + parts[2] + ':' + String(mappedLocation) + ':' + parts[4] }
  }
  if (metric === 'lines') {
    if (parts.length !== 1) return { mapped: false, rewritten: false, reason: 'key-unparsable' }
    const line = numeric[0]
    if (rangeRewritten(hunks, line, line)) return { mapped: false, rewritten: true, reason: 'line-inside-rewritten-code' }
    const mapped = mapBaseLineToCandidate(hunks, line)
    return { mapped: true, key: String(mapped) }
  }
  return { mapped: false, rewritten: false, reason: 'unknown-metric' }
}

/**
* Index the current per-file provider totals by file.
*
* Unmeasured files carry zeroed metrics that cannot be compared with a
* baseline; admitting them as 0/0 would fabricate covered-regressions.
* @param report - fresh provider report summary.
* @returns measured files only, keyed by file.
*/
export function currentTotalsByFile(report) {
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

/**
* Compare the aggregate totals of every unchanged baseline file with its
* current totals. A file absent from the current totals contributes nothing;
* a metric the baseline did not record starts from zero.
* @param options - comparison inputs.
* @param options.totalsPairs - unchanged baseline/current file pairs.
* @param options.currentTotals - current per-file totals.
* @returns covered-regression and denominator-shrink findings.
*/
export function compareTotalsPairs({ totalsPairs, currentTotals }) {
  const findings = []
  for (const pair of totalsPairs) {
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
  return findings
}

/** Append pairing problems without changing their order. */
function appendPairingProblems(target, source) {
  for (const problem of source) target.push({ ...problem })
}

/** Append pairing notes without changing their order. */
function appendPairingNotes(target, source) {
  for (const note of source) target.push({ ...note })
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
  requireComplete = false,
  policySpec = undefined,
} = {}) {
  const verification = verifyRunManifest({ repoRoot, reportDir })
  return evaluateCoverageHistory({
    repoRoot, reportDir, manifestPath, baselinePath, acceptedBaselinePath, candidateBaselinePath, baseRevision, verification,
    requireComplete, policySpec,
  })
}

function readCoverageReport(repoRoot, reportDir) {
  const coveragePath = join(repoRoot, reportDir, 'coverage-final.json')
  if (!existsSync(coveragePath)) throw new Error('missing coverage-final.json in ' + join(repoRoot, reportDir))
  return JSON.parse(readFileSync(coveragePath, 'utf8'))
}

/** Apply the existing baseline comparison to data admitted by an evidence verifier. */
export function evaluateCoverageHistory({
  repoRoot, reportDir, manifestPath, baselinePath, acceptedBaselinePath, candidateBaselinePath, baseRevision,
  verification, admittedReport, requireComplete = false, policySpec = undefined,
}) {
  const manifest = manifestPath === undefined ? loadManifest() : loadManifest(manifestPath)
  const scope = resolveScope({ manifest, repoRoot })
  const policy = loadPolicySync({ spec: policySpec ?? DEFAULT_POLICY_ID, repoRoot })
  const findings = []
  const identityProblems = []
  if (scope.problems.length > 0) findings.push({ code: 'scope-problem', detail: JSON.stringify(scope.problems) })
  appendFindings(identityProblems, verification.problems)
  const sealed = verification.manifest
  let completion = null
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
    providerFiles = admittedReport?.providerFiles ?? loadProviderReport(join(repoRoot, reportDir), repoRoot)
    report = buildReport({ manifest, providerFiles, scope, repoRoot })
  } catch (error) {
    identityProblems.push({ code: 'report-unreadable', detail: String(error) })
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
  if (requireComplete) {
    completion = evaluateCompletion({
      report,
      requiredLanes: policy.requiredLanes,
      layers: Array.isArray(sealed.layers) ? sealed.layers : [],
      zeroDenominator: policy.completion.zeroDenominator,
    })
    for (const problem of completion.problems) {
      findings.push({ ...problem, code: 'completion-' + problem.code })
    }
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
    const coverage = admittedReport?.coverage ?? readCoverageReport(repoRoot, reportDir)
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
    // Report the read failure even when an earlier problem (for example
    // invalid-report-data) already explains why no objects were admitted.
    identityProblems.push({ code: 'report-unreadable', detail: String(error) })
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
    identityProblems.push({ code: 'baseline-invalid', path: selection.path, detail: String(error) })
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
  const pairing = verifyBaselinePairing({
    baseline,
    manifest: sealed,
    repoRoot,
    baseRevision,
    scopeManifest: manifest,
    scopeManifestPath: manifestPath,
    currentScope: scope,
  })
  const currentTotals = currentTotalsByFile(report)
  const plane = buildComparisonPlane({ baseline, currentObjects, pairing, currentTotals })
  appendFindings(findings, plane.findings)
  appendFindings(findings, pairing.notes.map(note => ({ ...note })))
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
        scope: pairing.scope ?? null,
      },
      coverage: emptyCoverageFacts(),
      report,
      observedApprovedIgnores: ignore.observedApproved,
      baselineRunId: baseline.measurementContext.runId,
      baselineLabel: selection.accepted ? 'ACCEPTED' : selection.label,
      formal: verification.formal === true,
    })
  }
  const raw = compareCoverageObjects({ baseline: plane.comparable, current: currentObjects, changes: plane.changes })
  const rawUnverifiedCount = plane.unverified.length + raw.unverified.length
  const unverifiedBeforeMapping = plane.unverified.length
  const historicalMappings = selection.accepted
    ? applyExactHistoricalMappings({ repoRoot, baseline, baselinePath: selection.path, pairing, plane, currentObjects, translateObjectKey })
    : []
  const comparison = historicalMappings.length === 0 && plane.unverified.length === unverifiedBeforeMapping ? raw
    : compareCoverageObjects({ baseline: plane.comparable, current: currentObjects, changes: plane.changes })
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
  findings.push(...compareTotalsPairs({ totalsPairs: plane.totalsPairs, currentTotals }))
  coverage.rawUnverifiedCount = rawUnverifiedCount
  const unverifiedCount = coverage.unverified.length
  const formal = verification.formal === true && pairing.diagnostic !== true
  const verdict = decideVerdict({
    identityProblems,
    findings,
    formal,
    unverifiedCount,
    accepted: selection.accepted === true,
    completionFailed: completion !== null && completion.verdict !== 'PASS',
  })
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
      notes: pairing.notes,
      unverifiedFiles: [...pairing.fileProblems.keys()],
      unverified: unverifiedCount,
      scope: pairing.scope ?? null,
    },
    coverage,
    report,
    observedApprovedIgnores: ignore.observedApproved,
    baselineRunId: baseline.measurementContext.runId,
    baselineLabel: selection.accepted ? 'ACCEPTED' : selection.label,
    formal,
    historicalMappings,
    completion,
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
 * @param options.completionFailed - whether `--require-complete` found any deficit.
 * @returns the verdict string.
 */
export function decideVerdict({ identityProblems, findings, formal, unverifiedCount, accepted, completionFailed = false }) {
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
  // The completion gate is evaluated only on request; when it fails it must
  // never fall through to a PASS or be masked by a diagnostic label.
  if (completionFailed) return 'COMPLETION-FAIL'
  if (!formal) return 'DIAGNOSTIC-ONLY'
  if (unverifiedCount > 0) return 'DIAGNOSTIC-ONLY'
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
export function buildResult({
  verdict,
  baseline,
  identityProblems,
  findings,
  verification,
  pairing,
  coverage,
  report,
  observedApprovedIgnores,
  baselineRunId = null,
  baselineLabel = null,
  formal = false,
  historicalMappings = [],
  completion = null,
}) {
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
        rawUnverified: coverage.rawUnverifiedCount ?? coverage.unverified.length,
        exactHistoricalMappings: historicalMappings.length,
        acceptedInvalidHistoricalAnchors: 0,
        unresolvedHistoricalObjects: coverage.unverified.length,
        anomalies: coverage.anomalies.length,
        deletedFiles: coverage.deletedFiles.length,
        addedFiles: coverage.addedFiles.length,
      },
    },
    historicalMappings,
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
    completionGate: completion === null ? null : {
      verdict: completion.verdict,
      gate: 'exact 100% completion (covered == total per domain and per file)',
      zeroDenominator: completion.zeroDenominator,
      requiredLanes: completion.lanes.required,
      presentLanes: completion.lanes.present,
      missingLanes: completion.lanes.missing,
      domains: completion.domains,
      problems: completion.problems,
      reportedSeparately: true,
      neverSubstituted: true,
    },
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
        lines.push('  ' + metric + ' ' + value.covered + '/' + value.total + ' (' + value.pct.toFixed(2) + '%)' + (value.complete ? ' COMPLETE' : ' INCOMPLETE'))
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
  if (result.completionGate !== null && result.completionGate !== undefined) {
    const gate = result.completionGate
    lines.push('completion gate (exact 100%): ' + gate.verdict
      + '  lanes required=' + JSON.stringify(gate.requiredLanes) + ' present=' + JSON.stringify(gate.presentLanes))
    for (const domain of gate.domains) {
      const metrics = Object.entries(domain.metrics).map(([name, metric]) => name + ' ' + metric.covered + '/' + metric.total)
      lines.push('  ' + domain.id + ': files=' + domain.files.measured + '/' + domain.files.total + '  ' + metrics.join('  '))
    }
    for (const problem of gate.problems.slice(0, 20)) lines.push('  completion ' + problem.code + ' ' + JSON.stringify(problem))
  }
  lines.push('the coverage gate, the completion gate and the test execution gate are reported separately; none substitutes for another')
  if (result.pairing.mode !== 'not-run') {
    lines.push('baseline pairing: ' + String(result.pairing.mode)
      + (result.pairing.base === null ? '' : ' base=' + String(result.pairing.base))
      + (result.pairing.unverifiedFiles.length === 0 ? '' : ' unverifiedFiles=' + String(result.pairing.unverifiedFiles.length)))
  }
  if (result.pairing && result.pairing.scope !== undefined && result.pairing.scope !== null) {
    const scope = result.pairing.scope
    lines.push('scope policy identity: ' + (scope.policy.same ? 'UNCHANGED' : 'ADDITIVE CHANGE') + '  policy=' + String(scope.policy.currentFingerprint) + '  historicalUniverse=' + String(scope.historical.universeFingerprint))
    lines.push('historical object universe: files=' + String(scope.historical.files) + ' present=' + String(scope.historical.present) + ' deleted=' + String(scope.historical.provenDeleted.length) + ' renamed=' + String(scope.historical.provenRenamed.length) + ' missing=' + String(scope.historical.missing.length))
  }
  if (result.coverage.unverified.length > 0) {
    lines.push('UNVERIFIED objects: ' + String(result.coverage.unverified.length) + ' (cannot be reliably mapped; a PASS is not possible)')
    for (const entry of result.coverage.unverified.slice(0, 20)) lines.push('  unverified ' + entry.file + ' ' + entry.metric + ' ' + entry.key + ' (' + entry.reason + ')')
  }
  if (result.historicalMappings?.length > 0) {
    lines.push('exact historical mappings: ' + String(result.historicalMappings.length))
    for (const item of result.historicalMappings) lines.push('  ' + item.file + ' ' + item.metric + ' ' + item.baselineKey + ' -> ' + item.targetKey + ' hits=' + String(item.count))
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
    completionGate: result.completionGate ?? null,
    testExecutionGate: result.testExecutionGate,
    identity: result.identity,
    pairing: result.pairing,
    coverageCounts: result.coverageGate.recorded,
    unverified: result.coverage.unverified,
    acceptedInvalidHistoricalAnchors: [],
    historicalMappings: result.historicalMappings,
    findings: result.findings,
  }, null, 2)
}

/**
 * Run the coverage check command line.
 *
 * The exit code is recorded on `process.exitCode` exactly as the CLI guard
 * expects; `argv` and `repoRoot` exist so the command path can be exercised
 * against a synthetic tree.
 * @param argv - process arguments after the script path.
 * @param options - execution overrides.
 * @param options.repoRoot - repository root; defaults to the module root.
 * @param options.manifestPath - scope manifest path override; defaults to the repository manifest.
 */
export function main(argv = process.argv.slice(2), { repoRoot = REPO_ROOT, manifestPath = undefined } = {}) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error('coverage check refused: ' + String(error))
    process.exitCode = 2
    return
  }
  const effectiveRoot = options.repoRoot === undefined ? repoRoot : resolve(options.repoRoot)
  const effectiveManifest = options.manifestPath === undefined ? manifestPath : options.manifestPath
  let result
  try {
    result = runCheck({
      repoRoot: effectiveRoot,
      manifestPath: effectiveManifest,
      reportDir: options.reportDir,
      baselinePath: options.baselinePath,
      baseRevision: options.baseRevision,
      requireComplete: options.requireComplete,
      policySpec: options.policySpec,
    })
  } catch (error) {
    console.error('coverage check could not run: ' + String(error))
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
