#!/usr/bin/env node
/**
 * FC-03 layered collection experiment: real independent Node child process.
 *
 * The experiment starts a real Node process with NODE_V8_COVERAGE pointing at
 * a temporary directory, executes one scenario that takes one branch and leaves
 * another unexecuted, converts the raw V8 documents into canonical Istanbul
 * objects, verifies the executed/unexecuted truth against the fixture source,
 * and then merges two complementary runs of the same file through merge.mjs to
 * prove the merged result is complete. It also proves that a duplicate import
 * is idempotent and that an incompatible collector or a stale target identity
 * is refused.
 *
 * Every owned temporary directory is removed and the evidence is written under
 * the gitignored evidence tree. A blocked environment is reported as BLOCKED
 * with the exact error, never as a positive result.
 *
 * Usage: node scripts/coverage/experiments/node-child-coverage.mjs
 *
 * @module scripts/coverage/experiments/node-child-coverage
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CleanupOutcome } from '../../e2e/browser.mjs'
import {
  CANONICAL_MAPPING_CONTRACT, GENERATED_BUNDLE_MAPPING_CONTRACT, buildLayerIdentity, writeLayerBundle,
} from '../layers/contract.mjs'
import {
  NODE_V8_LAYER, NODE_V8_PROVIDER, NODE_V8_PROVIDER_VERSION, NODE_V8_TRANSFORMATION, convertNodeV8Directory,
} from '../layers/v8-node.mjs'
import { buildCoverageSummary, loadReportBundle, mergeReportBundles, publishMergedReport } from '../merge.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const FIXTURE = 'scripts/coverage/experiments/fixtures/branching.mjs'
const RUNNER = 'scripts/coverage/experiments/fixtures/node-child-runner.mjs'
const EVIDENCE_DIR = join(REPO_ROOT, 'evidence', 'm8-a-foundation-closure', 'fc-03', 'node-child')

const checks = []
const temporary = []

/** Record one observed expectation. */
function check(name, passed, observed, expected) {
  checks.push({ name, pass: passed === true, observed, expected })
  return passed === true
}

/** Line of the first occurrence of one token in a source string. */
function lineOf(source, token) {
  const index = source.indexOf(token)
  if (index === -1) throw new Error('token not found in fixture source: ' + token)
  return source.slice(0, index).split('\n').length
}

/** Statements that cover and that start on one converted source line. */
function statementStateAt(entry, line) {
  const entries = Object.entries(entry.statementMap)
  const covers = entries
    .filter(([, location]) => location.start.line <= line && line <= (location.end.column === 0 ? location.end.line - 1 : location.end.line))
    .map(([id]) => entry.s[id] ?? 0)
  const starts = entries.filter(([, location]) => location.start.line === line).map(([id]) => entry.s[id] ?? 0)
  return { covers, starts }
}

/** Run one scenario in a real independent child process and convert its raw V8 output. */
function runScenario(scenario) {
  const directory = mkdtempSync(join(tmpdir(), 'fc03-node-' + scenario + '-'))
  temporary.push(directory)
  const coverageDirectory = join(directory, 'v8')
  const stdout = execFileSync(process.execPath, [join(REPO_ROOT, RUNNER), scenario], {
    env: { ...process.env, NODE_V8_COVERAGE: coverageDirectory },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const result = convertNodeV8Directory({ directory: coverageDirectory, repoRoot: REPO_ROOT, include: [FIXTURE] })
  const reportDir = join(directory, 'report')
  const identity = buildLayerIdentity({
    files: [FIXTURE],
    repoRoot: REPO_ROOT,
    layer: NODE_V8_LAYER,
    provider: NODE_V8_PROVIDER,
    providerVersion: NODE_V8_PROVIDER_VERSION,
    transformation: NODE_V8_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: result.sourceMaps,
    includeUnloadedFiles: false,
    scopeManifestFingerprint: scopeFingerprint(),
    metadata: { scenario, documents: result.documents },
  })
  writeLayerBundle({ reportDir, coverage: result.coverage, identity })
  return { scenario, result, reportDir, identity, coverageDirectory, stdout: stdout.trim() }
}

/** Fingerprint of the experiment's declared scope (one fixture file). */
function scopeFingerprint() {
  const { createHash } = createHashModule()
  return createHash('sha256').update(JSON.stringify([FIXTURE])).digest('hex')
}

/** Load the node:crypto namespace lazily for one call. */
function createHashModule() {
  return cryptoNamespace
}

import * as cryptoNamespace from 'node:crypto'

/** Build the target identity independently from the fixture content on disk. */
function targetIdentity() {
  return buildLayerIdentity({
    files: [FIXTURE],
    repoRoot: REPO_ROOT,
    layer: NODE_V8_LAYER,
    provider: NODE_V8_PROVIDER,
    providerVersion: NODE_V8_PROVIDER_VERSION,
    transformation: NODE_V8_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: false,
    includeUnloadedFiles: false,
    scopeManifestFingerprint: scopeFingerprint(),
    metadata: { role: 'target' },
  })
}

/** Merge two report directories against the target identity. */
function mergeDirectories(reportDirs, target) {
  return mergeReportBundles({
    bundles: reportDirs.map(reportDir => loadReportBundle(reportDir)),
    targetIdentity: target,
    repoRoot: REPO_ROOT,
    knownFiles: [FIXTURE],
    scopeFiles: new Set([FIXTURE]),
    expectedLayers: [NODE_V8_LAYER],
  })
}

/** Remove every owned temporary directory and report whether cleanup is proven. */
function cleanUp() {
  const errors = []
  while (temporary.length > 0) {
    const directory = temporary.pop()
    try {
      rmSync(directory, { recursive: true, force: true })
      if (existsSync(directory)) errors.push('temporary directory still exists: ' + directory)
    } catch (error) {
      errors.push('temporary directory removal failed: ' + String(error instanceof Error ? error.message : error))
    }
  }
  if (errors.length > 0) return { outcome: CleanupOutcome.CLEANUP_ERROR, errors }
  return { outcome: CleanupOutcome.VERIFIED_CLEAN, errors: [] }
}

/** Run the complete experiment. */
function main() {
  const source = readFileSync(join(REPO_ROOT, FIXTURE), 'utf8')
  const positiveLine = lineOf(source, "return 'positive'")
  const negativeLine = lineOf(source, "return 'non-positive'")
  const positiveRun = runScenario('positive')
  const negativeRun = runScenario('negative')

  check('child process exited and wrote raw V8 coverage', positiveRun.result.documents.length > 0, positiveRun.result.documents, 'at least one raw coverage document')
  check('conversion reports no error', positiveRun.result.ok === true && negativeRun.result.ok === true, { positive: positiveRun.result.errors, negative: negativeRun.result.errors }, 'no conversion errors')
  check('conversion keeps only the declared fixture', Object.keys(positiveRun.result.coverage).length === 1 && Object.keys(positiveRun.result.coverage)[0] === FIXTURE, Object.keys(positiveRun.result.coverage), [FIXTURE])

  const positiveEntry = positiveRun.result.coverage[FIXTURE]
  const negativeEntry = negativeRun.result.coverage[FIXTURE]
  const positiveTaken = statementStateAt(positiveEntry, positiveLine)
  const positiveSkipped = statementStateAt(positiveEntry, negativeLine)
  const negativeTaken = statementStateAt(negativeEntry, negativeLine)
  const negativeSkipped = statementStateAt(negativeEntry, positiveLine)
  check('positive scenario executes the positive branch', positiveTaken.covers.some(count => count > 0), positiveTaken, 'a covered statement on the positive line')
  check('positive scenario leaves the negative branch unexecuted', positiveSkipped.covers.length > 0 && positiveSkipped.covers.every(count => count === 0), positiveSkipped, 'zero-count statements covering the negative line')
  check('negative scenario executes the negative branch', negativeTaken.covers.some(count => count > 0), negativeTaken, 'a covered statement on the negative line')
  check('negative scenario leaves the positive branch unexecuted', negativeSkipped.covers.length > 0 && negativeSkipped.covers.every(count => count === 0), negativeSkipped, 'zero-count statements covering the positive line')
  check('single run is intentionally incomplete', positiveEntry.s && Object.values(positiveEntry.s).some(count => count === 0), summarizeEntry(positiveEntry), 'at least one unexecuted statement')

  const target = targetIdentity()
  const merged = mergeDirectories([positiveRun.reportDir, negativeRun.reportDir], target)
  check('merge verifies both inputs against the target source identity', merged.errors.length === 0, merged.errors, [])
  check('merge records both inputs and the node-v8 layer', merged.inputs.length === 2 && merged.layers.map(layer => layer.name).join(',') === NODE_V8_LAYER, { inputs: merged.inputs.length, layers: merged.layers.map(layer => layer.name) }, { inputs: 2, layers: [NODE_V8_LAYER] })
  const mergedEntry = merged.coverage[FIXTURE]
  const mergedCounts = mergedEntry === undefined ? [] : Object.values(mergedEntry.s)
  check('complementary runs merge into complete statement coverage', mergedCounts.length > 0 && mergedCounts.every(count => count > 0), mergedCounts, 'every merged statement has a positive count')
  const summary = buildCoverageSummary(merged.coverage)
  check('merged summary is complete from summed counts', summary.total.statements.total > 0 && summary.total.statements.covered === summary.total.statements.total, summary.total.statements, 'covered equals total')

  const outputDir = join(temporary[0], 'merged')
  const publication = publishMergedReport({ merged, outputDir })
  check('merged report is published atomically', publication.published === true, publication, { published: true })
  const publishedSummary = JSON.parse(readFileSync(join(outputDir, 'coverage-summary.json'), 'utf8'))
  const publishedManifest = JSON.parse(readFileSync(join(outputDir, 'merge-manifest.json'), 'utf8'))
  check('published summary carries the summed counts', publishedSummary.total.statements.covered === summary.total.statements.covered && publishedSummary.total.statements.total === summary.total.statements.total, publishedSummary.total.statements, summary.total.statements)
  check('merge manifest records target, inputs and layers', publishedManifest.target.verified === true && publishedManifest.inputs.length === 2 && Array.isArray(publishedManifest.layers) && publishedManifest.layers.length === 1, { target: publishedManifest.target, inputs: publishedManifest.inputs.length, layers: publishedManifest.layers.length }, 'verified target, two inputs, one layer')

  const duplicated = mergeDirectories([positiveRun.reportDir, negativeRun.reportDir, positiveRun.reportDir], target)
  check('duplicate import is idempotent', duplicated.errors.length === 0 && duplicated.identity.mergedFrom === 2 && duplicated.warnings.some(warning => warning.code === 'duplicate-report'), { mergedFrom: duplicated.identity.mergedFrom, warnings: duplicated.warnings.map(warning => warning.code) }, { mergedFrom: 2, warnings: ['duplicate-report'] })
  check('duplicate import does not change counts', JSON.stringify(duplicated.coverage[FIXTURE].s) === JSON.stringify(merged.coverage[FIXTURE].s), duplicated.coverage[FIXTURE].s, merged.coverage[FIXTURE].s)

  const incompatibleDirectory = join(temporary[0], 'incompatible')
  const incompatibleIdentity = { ...positiveRun.identity, mappingContract: GENERATED_BUNDLE_MAPPING_CONTRACT }
  incompatibleIdentity.transformationContract = { ...incompatibleIdentity.transformationContract, mappingContract: GENERATED_BUNDLE_MAPPING_CONTRACT }
  writeLayerBundle({ reportDir: incompatibleDirectory, coverage: positiveRun.result.coverage, identity: incompatibleIdentity })
  const incompatible = mergeDirectories([positiveRun.reportDir, incompatibleDirectory], target)
  check('incompatible collector mapping is refused', incompatible.errors.some(error => error.code === 'incompatible-collector'), incompatible.errors.map(error => error.code), ['incompatible-collector'])

  const staleTarget = { ...target, sourceFingerprint: '0'.repeat(64) }
  const stale = mergeDirectories([positiveRun.reportDir, negativeRun.reportDir], staleTarget)
  check('a target identity that does not describe the source is refused', stale.errors.some(error => error.code === 'identity-mismatch'), stale.errors.map(error => error.code), ['identity-mismatch'])

  const cleanup = cleanUp()
  const passed = checks.every(entry => entry.pass)
  const evidence = {
    experiment: 'fc-03-node-child-coverage',
    status: passed ? 'PASS' : 'FAIL',
    generatedAt: new Date().toISOString(),
    environment: { node: process.version, platform: process.platform + '-' + process.arch },
    fixture: FIXTURE,
    childProcess: { executable: process.execPath, scenarios: [positiveRun.scenario, negativeRun.scenario], stdout: [positiveRun.stdout, negativeRun.stdout] },
    converted: [
      { scenario: positiveRun.scenario, file: FIXTURE, statements: summarizeEntry(positiveEntry).statements, executed: summarizeEntry(positiveEntry).executed, unexecuted: summarizeEntry(positiveEntry).unexecuted, sha256: positiveRun.result.files[0]?.sha256 ?? null },
      { scenario: negativeRun.scenario, file: FIXTURE, statements: summarizeEntry(negativeEntry).statements, executed: summarizeEntry(negativeEntry).executed, unexecuted: summarizeEntry(negativeEntry).unexecuted, sha256: negativeRun.result.files[0]?.sha256 ?? null },
    ],
    merged: { totals: merged.totals, inputs: merged.inputs.length, layers: merged.layers.map(layer => layer.name), target: merged.target },
    checks,
    cleanup,
  }
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  writeFileSync(join(EVIDENCE_DIR, 'experiment.json'), JSON.stringify(evidence, null, 2) + '\n')
  console.log('FC-03 node-child experiment: ' + evidence.status)
  console.log('  child process: ' + process.execPath + ' scenarios positive,negative')
  console.log('  positive run: ' + JSON.stringify(summarizeEntry(positiveEntry)))
  console.log('  negative run: ' + JSON.stringify(summarizeEntry(negativeEntry)))
  console.log('  merged: statements ' + merged.totals.statements.covered + '/' + merged.totals.statements.total + ', layers ' + merged.layers.map(layer => layer.name).join(','))
  console.log('  cleanup: ' + cleanup.outcome)
  console.log('  evidence: ' + join(EVIDENCE_DIR, 'experiment.json'))
  for (const entry of checks) console.log('  ' + (entry.pass ? 'PASS' : 'FAIL') + ' ' + entry.name)
  return passed && cleanup.outcome === CleanupOutcome.VERIFIED_CLEAN ? 0 : 1
}

/** Summarize one converted entry. */
function summarizeEntry(entry) {
  const counts = Object.values(entry.s ?? {})
  return { statements: counts.length, executed: counts.filter(count => count > 0).length, unexecuted: counts.filter(count => count === 0).length }
}

let exitCode = 2
try {
  exitCode = main()
} catch (error) {
  const cleanup = cleanUp()
  console.error('FC-03 node-child experiment BLOCKED or failed: ' + String(error instanceof Error ? error.stack ?? error.message : error))
  console.error('  cleanup: ' + cleanup.outcome)
  console.error('  checks: ' + JSON.stringify(checks, null, 2))
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    writeFileSync(join(EVIDENCE_DIR, 'experiment.json'), JSON.stringify({
      experiment: 'fc-03-node-child-coverage',
      status: 'BLOCKED',
      generatedAt: new Date().toISOString(),
      error: String(error instanceof Error ? error.stack ?? error.message : error),
      checks,
      cleanup,
    }, null, 2) + '\n')
  } catch (evidenceError) {
    console.error('  evidence could not be written: ' + String(evidenceError instanceof Error ? evidenceError.message : evidenceError))
  }
  exitCode = 2
}
process.exitCode = exitCode
