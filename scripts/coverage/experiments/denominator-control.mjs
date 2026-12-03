#!/usr/bin/env node
/**
 * Coverage denominator control experiment.
 *
 * Proves the property the coverage scope depends on: a production file that no
 * test imports still appears in the report denominator at 0%, moves to real
 * execution counts when a test imports it, and returns to 0% in a later run
 * (coverage is measured per run and never accumulated).
 *
 * The experiment creates one temporary file in the Product domain and one
 * temporary test, runs the real provider against a temporary report directory,
 * and always restores the tree. It never touches the committed coverage
 * report, the run manifest or the candidate baseline.
 *
 * This program is committed so the experiment does not live only in the
 * gitignored evidence directory. Historical raw logs remain historical.
 *
 * Usage: node scripts/coverage/experiments/denominator-control.mjs [--json]
 *
 * Exit codes: 0 all three controls hold, 1 a control failed, 2 the experiment
 * could not run (for example a missing report).
 *
 * @module scripts/coverage/experiments/denominator-control
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Repository root, derived from this module's location. */
export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** Temporary production control file (Product domain, valid TypeScript). */
const CONTROL_SOURCE = 'packages/contracts/src/__coverage_denominator_control__.ts'

/** Temporary test that imports and partially executes the control file. */
const CONTROL_TEST = 'tests/unit/__coverage_denominator_control__.spec.ts'

/** Temporary baseline test used for the positive/paired runs. */
const NEUTRAL_TEST = 'tests/unit/contracts.spec.ts'

const SOURCE_TEXT = [
  'export function coverageDenominatorControl(value: number): number {',
  '  if (value > 0) return value',
  '  return -1',
  '}',
  '',
].join('\n')

const TEST_TEXT = [
  "import { expect, it } from 'vitest'",
  "import { coverageDenominatorControl } from '../../packages/contracts/src/__coverage_denominator_control__.ts'",
  '',
  "it('executes the control file through the true branch only', () => {",
  '  expect(coverageDenominatorControl(2)).toBe(2)',
  '})',
  '',
].join('\n')

/** Run one command synchronously from the repository root. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: REPO_ROOT, encoding: 'utf8', timeout: 180000, ...options })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

/** Read one file's per-file metrics from a json-summary report. */
function readSummaryEntry(reportDir, absoluteFile) {
  const path = join(reportDir, 'coverage-summary.json')
  if (!existsSync(path)) return { entry: null, error: 'missing coverage-summary.json at ' + path }
  try {
    const summary = JSON.parse(readFileSync(path, 'utf8'))
    return { entry: summary[absoluteFile] ?? null, error: null }
  } catch (error) {
    return { entry: null, error: 'cannot parse coverage-summary.json: ' + String(error instanceof Error ? error.message : error) }
  }
}

/** Run one focused test with the real provider into a temporary report directory. */
function runCoverage(testFile, reportDir) {
  const vitest = join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs')
  const result = run(process.execPath, [
    vitest, 'run', testFile,
    '--coverage',
    '--coverage.reportsDirectory=' + reportDir,
    '--coverage.reporter=json-summary',
    '--coverage.reporter=text-summary',
    '--coverage.clean=true',
  ])
  return result
}

/**
 * Execute the three controls.
 * @returns the observation record.
 */
export function runDenominatorControl() {
  const reportDir = mkdtempSync(join(tmpdir(), 'dsh-denominator-control-'))
  const absoluteSource = join(REPO_ROOT, CONTROL_SOURCE)
  const absoluteTest = join(REPO_ROOT, CONTROL_TEST)
  const observations = []
  const cleanup = () => {
    for (const path of [absoluteSource, absoluteTest]) {
      try { rmSync(path, { force: true }) } catch { /* the finally block below reports the single failure */ }
    }
    try { rmSync(reportDir, { recursive: true, force: true }) } catch { /* temporary directory */ }
  }
  try {
    writeFileSync(absoluteSource, SOURCE_TEXT)
    // Positive control: no test imports the file, so it must stay in the
    // denominator with zero covered statements.
    let result = runCoverage(NEUTRAL_TEST, reportDir)
    if (result.status !== 0) return { ok: false, observations, error: 'positive run failed: ' + result.stderr.slice(-2000) }
    let { entry, error } = readSummaryEntry(reportDir, absoluteSource)
    if (error !== null) return { ok: false, observations, error }
    if (entry === null) return { ok: false, observations, error: 'the never-imported control file is absent from the report denominator' }
    observations.push({ step: 'positive', file: CONTROL_SOURCE, statements: entry.statements, branches: entry.branches, functions: entry.functions, lines: entry.lines })
    if (entry.statements.total === 0 || entry.statements.covered !== 0) {
      return { ok: false, observations, error: 'the never-imported file must be measured at 0%, got ' + JSON.stringify(entry.statements) }
    }
    // Negative control: importing and partially executing the file moves the
    // counts, while the unreached branch stays uncovered.
    writeFileSync(absoluteTest, TEST_TEXT)
    result = runCoverage(CONTROL_TEST, reportDir)
    if (result.status !== 0) return { ok: false, observations, error: 'negative run failed: ' + result.stderr.slice(-2000) }
    ;({ entry, error } = readSummaryEntry(reportDir, absoluteSource))
    if (error !== null || entry === null) return { ok: false, observations, error: error ?? 'the executed control file is absent from the report' }
    observations.push({ step: 'negative', file: CONTROL_SOURCE, statements: entry.statements, branches: entry.branches, functions: entry.functions, lines: entry.lines })
    if (entry.statements.covered <= 0) return { ok: false, observations, error: 'the executed file must gain covered statements' }
    if (entry.branches.covered >= entry.branches.total) {
      return { ok: false, observations, error: 'the unreached branch must stay uncovered, got ' + JSON.stringify(entry.branches) }
    }
    // Paired control: a later run that no longer imports the file returns to 0%.
    rmSync(absoluteTest, { force: true })
    result = runCoverage(NEUTRAL_TEST, reportDir)
    if (result.status !== 0) return { ok: false, observations, error: 'paired run failed: ' + result.stderr.slice(-2000) }
    ;({ entry, error } = readSummaryEntry(reportDir, absoluteSource))
    if (error !== null || entry === null) return { ok: false, observations, error: error ?? 'the paired control file is absent from the report' }
    observations.push({ step: 'paired', file: CONTROL_SOURCE, statements: entry.statements, branches: entry.branches, functions: entry.functions, lines: entry.lines })
    if (entry.statements.covered !== 0) return { ok: false, observations, error: 'coverage must not accumulate across runs, got ' + JSON.stringify(entry.statements) }
    return { ok: true, observations, error: null }
  } finally {
    cleanup()
  }
}

/** Run the command line. */
function main() {
  const json = process.argv.includes('--json')
  const result = runDenominatorControl()
  const payload = { tool: 'denominator-control', generatedAt: new Date().toISOString(), ok: result.ok, error: result.error, observations: result.observations }
  if (json) console.log(JSON.stringify(payload, null, 2))
  else {
    console.log('coverage denominator control')
    for (const observation of result.observations) {
      console.log('  ' + observation.step + ': statements ' + String(observation.statements.covered) + '/' + String(observation.statements.total)
        + ' branches ' + String(observation.branches.covered) + '/' + String(observation.branches.total)
        + ' functions ' + String(observation.functions.covered) + '/' + String(observation.functions.total)
        + ' lines ' + String(observation.lines.covered) + '/' + String(observation.lines.total))
    }
    if (result.error !== null) console.log('  FAILED: ' + result.error)
    console.log('verdict: ' + (result.ok ? 'PASS (denominator complete, counts real, no accumulation)' : 'FAIL'))
  }
  process.exitCode = result.ok ? 0 : 1
}

if (process.argv[1] !== undefined && import.meta.url === fileURLToPath(import.meta.url) === false) {
  // no-op: the entry check below uses the real module URL comparison
}

if (process.argv[1] !== undefined && (await import('node:url')).pathToFileURL(process.argv[1]).href === import.meta.url) main()
