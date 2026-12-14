#!/usr/bin/env node
/**
 * Execute one identified coverage run.
 *
 * A coverage number is evidence only when the measuring run created it. This
 * entry therefore owns the whole lifecycle instead of leaving identity to a
 * later collection step:
 *
 *   startRun -> spawn the installed Vitest with coverage and a JSON test report
 *   -> parse the test counts -> seal the report digests and the execution result
 *
 * The test execution gate (the provider exit status) and the coverage evidence
 * identity (the sealed run manifest) are printed as two separate gates; one is
 * never substituted for the other. Consumers (collect, check, merge, diff)
 * refuse a report without a verified sealed manifest.
 *
 * Usage:
 *   node scripts/coverage/run.mjs [--report-dir coverage] [-- <extra vitest args>]
 *   node scripts/coverage/run.mjs --print-identity [--report-dir coverage] [--require-formal]
 *
 * @module scripts/coverage/run
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, relative, sep, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  REPO_ROOT, classifyTestPlan, describeIdentity, invalidateRun, runManifestPath, sealRun, startRun, verifyRunManifest,
} from './run-manifest.mjs'

/** Default coverage report directory, matching the scope manifest. */
export const DEFAULT_REPORT_DIR = 'coverage'

/** Exit code used when the coverage evidence identity cannot be verified. */
export const IDENTITY_EXIT_CODE = 3

/** Exit code used when a run is sealed but the test execution gate is not PASS. */
export const DIAGNOSTIC_EXIT_CODE = 4

/** Exit code used for a usage or spawn failure. */
export const USAGE_EXIT_CODE = 1

/** Read one installed Vitest entry point. */
function vitestEntry(repoRoot) {
  return join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs')
}

/**
 * Validate one report directory: it must stay inside the repository.
 * @param reportDir - repository-relative report directory.
 * @returns the validated report directory.
 */
function validateReportDir(reportDir) {
  if (typeof reportDir !== 'string' || reportDir.length === 0) throw new Error('--report-dir requires a non-empty value')
  if (isAbsolute(reportDir)) throw new Error('--report-dir must be relative to the repository root: ' + reportDir)
  const normalized = reportDir.split(sep).join('/')
  if (normalized === '..' || normalized.startsWith('../')) throw new Error('--report-dir must not escape the repository root: ' + reportDir)
  return normalized
}

/**
 * Parse the small command line this script accepts.
 *
 * Everything after a literal `--` is forwarded to Vitest unchanged.
 * @param argv - process arguments after the script path.
 * @returns the parsed options.
 */
export function parseRunArgs(argv) {
  const options = { reportDir: DEFAULT_REPORT_DIR, extraArgs: [], printIdentity: false, requireFormal: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--') {
      options.extraArgs = argv.slice(index + 1)
      break
    }
    if (argument === '--help' || argument === '-h') {
      options.help = true
      continue
    }
    if (argument === '--print-identity') {
      options.printIdentity = true
      continue
    }
    if (argument === '--require-formal') {
      options.requireFormal = true
      continue
    }
    if (argument === '--report-dir') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--report-dir requires a value')
      options.reportDir = validateReportDir(value)
      index += 1
      continue
    }
    if (argument.startsWith('--report-dir=')) {
      options.reportDir = validateReportDir(argument.slice('--report-dir='.length))
      continue
    }
    throw new Error('unknown argument: ' + argument + ' (forward Vitest arguments after --)')
  }
  return options
}

/**
 * Build the Vitest argument vector for one identified coverage run.
 *
 * Coverage is enabled explicitly, the report directory is redirected to the
 * run's report directory (never post-hoc), and the JSON test report is written
 * there for the execution-gate counts.
 * @param options - argument inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - repository-relative report directory.
 * @param options.extraArgs - extra Vitest arguments.
 * @returns the argument vector.
 */
export function buildVitestArgs({ repoRoot = REPO_ROOT, reportDir = DEFAULT_REPORT_DIR, extraArgs = [] } = {}) {
  const absoluteReportDir = join(repoRoot, reportDir)
  // Forwarded arguments come first so the coverage, reporter and output flags
  // that make this run verifiable are always the effective ones; a forwarded
  // selector still changes which tests run and is classified as partial.
  return [
    'run',
    ...extraArgs,
    '--coverage',
    '--coverage.clean=false',
    '--coverage.reportsDirectory=' + absoluteReportDir,
    '--reporter=default',
    '--reporter=json',
    '--outputFile=' + join(absoluteReportDir, 'vitest-results.json'),
  ]
}

/**
 * Remove stale report files before a run opens its manifest.
 *
 * The run manifest lives in the report directory, so it must be written before
 * the provider executes while the provider must not delete it. The reset is
 * therefore owned here (the provider runs with `--coverage.clean=false`), and
 * it also prevents a previous run's report from being sealed as this run's.
 * @param absoluteReportDir - absolute report directory.
 */
export function resetReportDir(absoluteReportDir) {
  mkdirSync(absoluteReportDir, { recursive: true })
  for (const entry of readdirSync(absoluteReportDir)) rmSync(join(absoluteReportDir, entry), { recursive: true, force: true })
}

/**
 * Parse the Vitest JSON test report into execution-gate counts.
 *
 * @param resultsPath - path of `vitest-results.json`.
 * @returns the counts, or null with a parse error when the report is absent or malformed.
 */
export function readTestResultCounts(resultsPath) {
  if (!existsSync(resultsPath)) return { counts: null, error: null }
  try {
    const parsed = JSON.parse(readFileSync(resultsPath, 'utf8'))
    const counts = {
      testFiles: Array.isArray(parsed.testResults) ? parsed.testResults.length : null,
      testSuites: typeof parsed.numTotalTestSuites === 'number' ? parsed.numTotalTestSuites : null,
      total: parsed.numTotalTests ?? null,
      passed: parsed.numPassedTests ?? null,
      failed: parsed.numFailedTests ?? null,
      skipped: parsed.numPendingTests ?? null,
      todo: parsed.numTodoTests ?? null,
      success: parsed.success,
    }
    for (const field of ['total', 'passed', 'failed', 'skipped', 'todo']) {
      if (counts[field] !== null && (typeof counts[field] !== 'number' || !Number.isFinite(counts[field]) || counts[field] < 0)) {
        return { counts: null, error: 'invalid test count in ' + resultsPath + ': ' + String(field) + '=' + JSON.stringify(parsed[field]) }
      }
    }
    return { counts, error: null }
  } catch (error) {
    return { counts: null, error: 'cannot parse the Vitest JSON test report: ' + String(error) }
  }
}

/**
 * Spawn the installed Vitest as a child process.
 *
 * The installed package is used directly (through the current Node executable)
 * so the run does not depend on a shell lookup or on npx resolution.
 * @param options - spawn inputs.
 * @param options.repoRoot - repository root.
 * @param options.args - Vitest arguments.
 * @param options.stdio - child stdio mode.
 * @returns the exit code, signal and any spawn error.
 */
export function spawnInstalledVitest({ repoRoot = REPO_ROOT, args, stdio = 'inherit' }) {
  const entry = vitestEntry(repoRoot)
  if (!existsSync(entry)) {
    return Promise.resolve({ exitCode: USAGE_EXIT_CODE, signal: null, spawnError: new Error('the installed Vitest entry point is missing: ' + entry) })
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let child
    try {
      child = spawn(process.execPath, [entry, ...args], { cwd: repoRoot, stdio, env: process.env })
    } catch (error) {
      finish({ exitCode: USAGE_EXIT_CODE, signal: null, spawnError: error instanceof Error ? error : new Error(String(error)) })
      return
    }
    child.on('error', error => finish({ exitCode: USAGE_EXIT_CODE, signal: null, spawnError: error }))
    child.on('close', (code, signal) => finish({ exitCode: code === null ? USAGE_EXIT_CODE : code, signal }))
  })
}

/**
 * Execute one complete identified coverage run.
 *
 * On a spawn failure the started manifest is invalidated instead of sealed; on
 * a provider exit the report digests and counts are sealed and a re-verification
 * runs so the caller reports the real outcome, never an assumed one.
 * @param options - run inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - repository-relative report directory.
 * @param options.extraArgs - extra Vitest arguments.
 * @param options.spawnVitest - spawn implementation (injectable for tests).
 * @param options.now - timestamp provider (injectable for tests).
 * @returns the run result.
 */
export async function executeRun({
  repoRoot = REPO_ROOT,
  reportDir = DEFAULT_REPORT_DIR,
  extraArgs = [],
  spawnVitest = spawnInstalledVitest,
  now = () => new Date().toISOString(),
} = {}) {
  const validatedReportDir = validateReportDir(reportDir)
  const absoluteReportDir = join(repoRoot, validatedReportDir)
  const args = buildVitestArgs({ repoRoot, reportDir: validatedReportDir, extraArgs })
  const plan = classifyTestPlan(extraArgs)
  const entry = relative(repoRoot, vitestEntry(repoRoot)).split(sep).join('/')
  const command = 'node ' + entry + ' ' + args.join(' ')
  resetReportDir(absoluteReportDir)
  const startedAt = now()
  const startedMonotonic = Date.now()
  const started = startRun({ repoRoot, reportDir: validatedReportDir, command, argv: args, plan, startedAt })
  const spawnResult = await spawnVitest({ repoRoot, args, reportDir: absoluteReportDir })
  const durationMs = Date.now() - startedMonotonic
  if (spawnResult.spawnError !== undefined && spawnResult.spawnError !== null) {
    const detail = spawnResult.spawnError instanceof Error ? spawnResult.spawnError.message : String(spawnResult.spawnError)
    const invalidated = invalidateRun({ repoRoot, reportDir: validatedReportDir, code: 'spawn-failed', detail })
    return {
      exitCode: USAGE_EXIT_CODE,
      reportDir: validatedReportDir,
      reportManifest: runManifestPath(absoluteReportDir),
      started,
      manifest: invalidated,
      verification: null,
      counts: null,
      countsError: null,
      durationMs,
      spawnError: detail,
    }
  }
  const { counts, error: countsError } = readTestResultCounts(join(absoluteReportDir, 'vitest-results.json'))
  const manifest = sealRun({ repoRoot, reportDir: validatedReportDir, exitCode: spawnResult.exitCode, counts, plan, durationMs, finishedAt: now() })
  const verification = verifyRunManifest({ repoRoot, reportDir: validatedReportDir, requireFormal: false })
  return {
    exitCode: spawnResult.exitCode,
    reportDir: validatedReportDir,
    reportManifest: runManifestPath(absoluteReportDir),
    started,
    manifest,
    verification,
    counts,
    countsError,
    plan,
    durationMs,
    spawnError: null,
  }
}

/**
 * Verify the sealed manifest without running anything.
 * @param options - verification inputs.
 * @param options.repoRoot - repository root.
 * @param options.reportDir - repository-relative report directory.
 * @param options.requireFormal - require the test execution gate to be PASS.
 * @returns the verification, the manifest and the process exit code.
 */
export function verifyIdentity({ repoRoot = REPO_ROOT, reportDir = DEFAULT_REPORT_DIR, requireFormal = false } = {}) {
  const verification = verifyRunManifest({ repoRoot, reportDir: validateReportDir(reportDir) })
  let exitCode = 0
  if (!verification.ok) exitCode = IDENTITY_EXIT_CODE
  else if (!verification.formal) exitCode = DIAGNOSTIC_EXIT_CODE
  return { verification, manifest: verification.manifest, exitCode, requireFormal }
}

/**
* Formal verification problems, or an empty list when there are none.
* @param verification - verification result from {@link verifyIdentity} or executeRun.
* @returns the formal problem list.
*/
export function verificationProblems(verification) {
  return verification?.formalProblems ?? []
}

/** Describe the test counts for human output. */
function describeCounts(counts) {
  if (counts === null || counts === undefined) return 'counts unavailable (exit status only)'
  return String(counts.testFiles ?? '?') + ' files / ' + String(counts.total ?? '?') + ' tests: '
    + String(counts.passed ?? '?') + ' passed, ' + String(counts.failed ?? '?') + ' failed, '
    + String(counts.skipped ?? '?') + ' skipped, ' + String(counts.todo ?? '?') + ' todo'
}

/**
 * Render one executed run as the two separately reported gates.
 * @param result - result of {@link executeRun}.
 * @returns the output lines.
 */
export function renderRunSummary(result) {
  const manifest = result.manifest
  const identityStatus = manifest?.status === 'sealed' ? 'SEALED' : 'INVALIDATED'
  const lines = [
    'coverage evidence identity: ' + identityStatus,
    '  runId: ' + String(manifest?.runId),
    '  manifest: ' + result.reportManifest,
    '  startedAt: ' + String(manifest?.startedAt) + '  finishedAt: ' + String(manifest?.finishedAt),
  ]
  if (result.spawnError !== null) lines.push('  spawn failure: ' + result.spawnError)
  if (manifest?.status !== 'sealed' && manifest?.invalidatedReason !== null && manifest?.invalidatedReason !== undefined) {
    lines.push('  invalidation: ' + JSON.stringify(manifest.invalidatedReason))
  }
  if (manifest?.status === 'sealed' || manifest?.status === 'invalidated') {
    for (const line of describeIdentity(manifest.identity ?? {})) lines.push('  ' + line)
    const reports = manifest.reports ?? {}
    for (const [file, digest] of Object.entries(reports)) lines.push('  report ' + file + ': ' + String(digest.bytes) + ' B sha256=' + String(digest.sha256))
  }
  const execution = manifest?.execution ?? {}
  lines.push('test plan: ' + String(execution.plan?.kind ?? 'unclassified'))
  for (const reason of execution.plan?.reasons ?? []) lines.push('  plan selector: ' + JSON.stringify(reason))
  lines.push(
    'test execution gate: ' + String(execution.testExecutionGate ?? 'NOT_RUN')
      + ' (exit code ' + String(execution.exitCode) + '; ' + describeCounts(execution.counts) + ')',
  )
  lines.push('test suite completeness: ' + String(execution.testSuiteCompleteness ?? 'NOT_RUN'))
  lines.push('coverage evidence integrity: ' + String(execution.coverageEvidenceIntegrity ?? 'NOT_RUN'))
  lines.push('formal baseline eligibility: ' + String(execution.formalBaselineEligibility ?? 'NOT_RUN'))
  for (const problem of execution.formalEligibilityProblems ?? []) lines.push('  formal eligibility problem: ' + JSON.stringify(problem))
  if (result.countsError !== null && result.countsError !== undefined) lines.push('  WARNING: ' + result.countsError)
  const formalProblems = verificationProblems(result.verification)
  for (const problem of formalProblems) lines.push('  verification problem: ' + JSON.stringify(problem))
  lines.push('test execution success, test suite completeness, coverage evidence integrity and formal baseline eligibility are reported separately; none substitutes for another')
  return lines
}

/**
 * Render a verification-only (no provider execution) report.
 * @param result - result of {@link verifyIdentity}.
 * @returns the output lines.
 */
export function renderIdentitySummary(result) {
  const verification = result.verification
  const manifest = result.manifest
  const lines = [
    'coverage evidence identity: ' + (verification.ok ? 'SEALED' : 'REFUSED'),
    '  manifest: ' + (manifest === null ? 'missing' : runManifestPath(manifest.reportDir ?? '.')),
  ]
  if (manifest !== null) {
    lines.push('  runId: ' + String(manifest.runId))
    lines.push('  status: ' + String(manifest.status))
    lines.push('  finishedAt: ' + String(manifest.finishedAt))
    for (const line of describeIdentity(manifest.identity ?? {})) lines.push('  ' + line)
    lines.push('  sealed reports: ' + Object.keys(manifest.reports ?? {}).join(', '))
  }
  lines.push('test execution gate: ' + String(verification.testExecutionGate ?? 'NOT_RUN'))
  lines.push('test suite completeness: ' + String(verification.testSuiteCompleteness ?? 'NOT_RUN'))
  lines.push('coverage evidence integrity: ' + String(verification.coverageEvidenceIntegrity ?? 'NOT_RUN'))
  lines.push('formal baseline eligibility: ' + String(verification.formalBaselineEligibility ?? 'NOT_RUN') + ' (formal: ' + String(verification.formal) + ')')
  for (const problem of verification.problems) lines.push('  problem: ' + JSON.stringify(problem))
  for (const problem of verification.formalProblems ?? []) lines.push('  formal problem: ' + JSON.stringify(problem))
  return lines
}

/** Print the script usage. */
function printUsage() {
  console.log('usage: node scripts/coverage/run.mjs [--report-dir coverage] [-- <extra vitest args>]')
  console.log('       node scripts/coverage/run.mjs --print-identity [--report-dir coverage] [--require-formal]')
}

/**
 * Run the command line.
 * @param argv - process arguments after the script path.
 * @param options - execution overrides.
 * @param options.execute - run executor (injectable for tests).
 * @param options.repoRoot - repository root override for hermetic callers.
 * @returns the process exit code.
 */
export async function main(argv = process.argv.slice(2), { execute = executeRun, repoRoot = undefined } = {}) {
  let options
  try {
    options = parseRunArgs(argv)
  } catch (error) {
    console.error('coverage run refused: ' + String(error))
    return USAGE_EXIT_CODE
  }
  if (options.help) {
    printUsage()
    return 0
  }
  if (options.printIdentity) {
    const result = verifyIdentity({ reportDir: options.reportDir, requireFormal: options.requireFormal, repoRoot })
    const lines = renderIdentitySummary({ ...result, requireFormal: options.requireFormal })
    for (const line of lines) console.log(line)
    return result.exitCode
  }
  let result
  try {
    result = await execute({ reportDir: options.reportDir, extraArgs: options.extraArgs, repoRoot })
  } catch (error) {
    console.error('coverage run could not start: ' + String(error))
    return USAGE_EXIT_CODE
  }
  for (const line of renderRunSummary(result)) console.log(line)
  return result.exitCode
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main()
