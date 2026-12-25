#!/usr/bin/env node
/**
 * Federated Formal Evidence Set engine (ADR-0040), milestone-independent.
 *
 * Federated evidence is deliberately separate from baseline-eligible Run
 * manifests. One evidence set is the union of independently produced layers;
 * every layer is re-derived from its directory and every gate is decided from
 * a policy descriptor instead of a milestone-specific constant list.
 *
 * Usage:
 *   node scripts/coverage/formal-evidence.mjs pilot <new-dir>
 *   node scripts/coverage/formal-evidence.mjs collect <lane> <new-layer-dir>
 *        [--descriptor <lane.json>] [--policy <id|path>]
 *   node scripts/coverage/formal-evidence.mjs inspect <index.json> <candidate.tgz> [--policy <id|path>]
 *   node scripts/coverage/formal-evidence.mjs build|verify <index.json> <candidate.tgz> <set-dir> [--policy <id|path>]
 *
 * `collect` dispatch: `vitest` runs the sealed single run, a layer directory
 * that carries `lane.json` (or an explicit `--descriptor`) runs the generic
 * node-command lane under any lane name, and the archived M8-D scenario ids
 * keep their packed drivers.
 *
 * Evidence index schema (input JSON, paths relative to the index file):
 * {
 *   "candidateSha256": "<compressed artifact sha256>",
 *   "inputs": [
 *     { "directory": "lane-dir", "sha256": "<layer-manifest.json sha256>", "lane": "optional lane cross-check" }
 *   ]
 * }
 *
 * Policy selection defaults to the archived `m8-d` descriptor; `m8-e` requires
 * the sealed Vitest lane per platform, allows descriptor-driven node-command
 * lanes and makes the exact 100% completion gate part of the verdict.
 *
 * @module scripts/coverage/formal-evidence
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SUPPORTED_DSH_RELEASES } from '../../packages/host/src/compat/dsh-version.ts'
import { artifactIdentity } from '../check-pack.mjs'
import { CANONICAL_POLICY, createRegistry, generateInventory, mergeIntoRegistry, normalizeLayerReport } from './canonical-registry.mjs'
import { evaluateCoverageHistory } from './check.mjs'
import { summarizeDomain } from './collect.mjs'
import { evaluateCompletion, summarizeCompletion } from './completion.mjs'
import { judgeDiffCoverage } from './diff-coverage.mjs'
import { buildCoverageSummary } from './merge.mjs'
import { DEFAULT_POLICY_ID, evaluateObligations, laneAllowed, loadPolicy, loadPolicySync, policyDigest } from './policy.mjs'
import { MANIFEST_FILENAME, REPO_ROOT, TEST_RESULTS_FILE, captureGitState, computeRunIdentity, digestReportFiles, fingerprintFiles, historicalObjectUniverseFingerprint, identityChanges, installedVersion, sha256, verifyRunManifest } from './run-manifest.mjs'
import { auditRepositoryScope, listRepositoryFiles, loadManifest, resolveScope } from './scope.mjs'
import { collectSourceChanges } from './source-diff.mjs'
import {
  LANE_DESCRIPTOR_FILE, NODE_COMMAND_CONTRACT, NODE_COMMAND_LAYER, admitRawDocuments, assertRequiredSources,
  collectNodeCommand, convertDirectCommandReport, expandLaneSources, mergeCommandReports, readPidRecords, validateLaneDescriptor,
} from './layers/node-command.mjs'
import { LAYER_MANIFEST, NODE_CONTRACT, NODE_LAYER, NODE_SCENARIOS, collectNodeSubprocess, convertDirectNodeReport, fileDigest, nodeEvidenceFiles, readJson, verifyRawDocuments, verifyScenario, writeJson } from './layers/node-subprocess.mjs'

export const SET_MANIFEST = 'formal-evidence-set.json'
const SET_SCHEMA = 1
const digest = object => sha256(JSON.stringify(object))
const order = (a, b) => a.localeCompare(b, 'en')
const requireEvidence = (condition, message) => {
  if (!condition) throw new Error(message)
}

export function coverageTarget(repoRoot) {
  // Document-only evidence integration is recorded by its revision. Contents
  // affecting execution include excluded scenario drivers and process fixtures.
  const program = listRepositoryFiles({ repoRoot }).filter(file => file.startsWith('scripts/') || file.startsWith('tests/')
    || file.startsWith('packages/') || /^(?:[^/]+\.(?:json|[cm]?ts|[cm]?js|yaml|yml)|LICENSE|README(?:\.en)?\.md|CHANGELOG(?:\.en)?\.md)$/.test(file))
  return {
    revision: captureGitState(repoRoot).commit,
    program: fingerprintFiles(program, repoRoot),
    identity: computeRunIdentity({ repoRoot }),
    dsh: installedVersion('@deepseek-ai/dsh', repoRoot),
  }
}

export function assertSameTarget(recorded, actual) {
  requireEvidence(recorded.revision === actual.revision, 'source revision mismatch')
  requireEvidence(recorded.program === actual.program && identityChanges(recorded.identity, actual.identity).length === 0, 'source or transformation identity mismatch')
  requireEvidence(recorded.dsh === actual.dsh && SUPPORTED_DSH_RELEASES.includes(actual.dsh), 'DSH runtime identity mismatch')
}

function scopeContext(repoRoot) {
  const manifest = loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json'))
  const scope = resolveScope({ manifest, repoRoot })
  const audit = auditRepositoryScope({ manifest, repoRoot })
  requireEvidence(scope.problems.length === 0 && audit.problems.length === 0, 'coverage scope audit failed')
  return { manifest, domains: scope.domains, files: scope.domains.flatMap(domain => domain.included) }
}

async function runVitestLayer(repoRoot, directory, target, selectors = []) {
  mkdirSync(directory)
  const reportDir = relative(repoRoot, directory)
  requireEvidence(!isAbsolute(reportDir) && !reportDir.startsWith('..'), 'Vitest evidence must be within the repository')
  const options = selectors.length === 0 ? ['--require-formal'] : ['--', ...selectors]
  const command = [join(repoRoot, 'scripts', 'coverage', 'run.mjs'), '--report-dir', reportDir, ...options]
  const child = spawn(process.execPath, command, { cwd: repoRoot, stdio: ['ignore', 'inherit', 'inherit'] })
  const [exit, signal] = await once(child, 'close')
  requireEvidence(exit === 0 && signal === null, 'sealed Vitest execution failed')
  const run = readJson(join(directory, MANIFEST_FILENAME))
  return {
    schemaVersion: 1, layerId: run.runId, layer: 'vitest', scenario: 'vitest', collector: 'sealed-vitest-run/v1',
    root: repoRoot, target, runSha256: fileDigest(join(directory, MANIFEST_FILENAME)), environment: run.environment,
  }
}

/**
 * Collect one federated layer.
 *
 * Lane dispatch is data-driven: `vitest` runs the sealed single run, a lane
 * with a layer descriptor (`<directory>/lane.json` or `--descriptor`) runs the
 * generic node-command collector, and the archived M8-D scenario lanes keep
 * their packed drivers. A lane name is arbitrary for node-command lanes; the
 * descriptor is authoritative for the admitted sources and commands.
 *
 * @param options - collection inputs.
 * @param options.lane - lane name (`vitest`, a scenario id, or a descriptor lane name).
 * @param options.directory - new layer directory.
 * @param options.repoRoot - repository root.
 * @param options.descriptorPath - node-command lane descriptor path.
 * @returns the layer manifest.
 */
export async function collectFederatedLayer({ lane, directory, repoRoot = REPO_ROOT, descriptorPath = undefined }) {
  repoRoot = realpathSync(repoRoot)
  const target = coverageTarget(repoRoot)
  const { files } = scopeContext(repoRoot)
  const descriptorPresent = descriptorPath !== undefined || existsSync(join(directory, LANE_DESCRIPTOR_FILE))
  let manifest
  if (lane === 'vitest') {
    requireEvidence(!descriptorPresent, 'the sealed Vitest lane does not take a lane descriptor')
    manifest = await runVitestLayer(repoRoot, directory, target)
  } else if (descriptorPresent) {
    manifest = await collectNodeCommand({ repoRoot, directory, descriptorPath, files, target })
    requireEvidence(manifest.lane === lane, 'the lane descriptor declares ' + manifest.lane + ', not ' + lane)
  } else if (Object.hasOwn(NODE_SCENARIOS, lane)) {
    manifest = await collectNodeSubprocess({ repoRoot, directory, files, scenario: lane, target })
  } else {
    throw new Error('unknown federated lane: ' + String(lane))
  }
  assertSameTarget(target, coverageTarget(repoRoot))
  if (!existsSync(join(directory, LAYER_MANIFEST))) writeJson(join(directory, LAYER_MANIFEST), manifest)
  return manifest
}

/**
* Read the two optional policy sections as arrays.
*
* Validation permits descriptors to omit `skips` and `obligations`; every
* consumer uses the same empty-array default so a policy never leaks
* `undefined` into a digest or an evaluator.
* @param policy - validated policy descriptor.
* @returns the optional sections with empty-array defaults.
*/
export function optionalPolicySections(policy) {
  const skips = policy.skips === undefined ? [] : policy.skips
  const obligations = policy.obligations === undefined ? [] : policy.obligations
  return { skips, obligations }
}

/** Platforms of the archived policy, used when a caller does not select one. */
const DEFAULT_PLATFORMS = Object.freeze(loadPolicySync({ spec: DEFAULT_POLICY_ID }).platforms)

/** Skips of the archived policy, used when a caller does not select one. */
const DEFAULT_SKIPS = Object.freeze(optionalPolicySections(loadPolicySync({ spec: DEFAULT_POLICY_ID })).skips)

function checkEnvironment(environment, platforms = DEFAULT_PLATFORMS) {
  requireEvidence(platforms.includes(environment.platform) && /^[a-z0-9]+$/.test(environment.arch) && /^v24\.\d+\.\d+$/.test(environment.node),
    'invalid platform/runtime evidence')
}

/**
 * Read and authorize the provider's JSON test report.
 * @param directory - layer directory.
 * @param root - recorded checkout root.
 * @param platform - producing platform.
 * @param skips - authorized `[file, title, platforms, reason]` tuples of the policy.
 * @returns every recorded test with its outcome.
 */
export function testResults(directory, root, platform, skips = DEFAULT_SKIPS) {
  const results = readJson(join(directory, TEST_RESULTS_FILE))
  const paths = new Map()
  for (const suite of results.testResults) {
    const normalized = suite.name.replaceAll('\\', '/')
    const prefix = root.replaceAll('\\', '/').replace(/\/$/, '') + '/'
    const fold = value => platform === 'win32' ? value.toLowerCase() : value
    requireEvidence(fold(normalized).startsWith(fold(prefix + 'tests/')), 'Vitest test outside recorded checkout')
    const file = normalized.slice(prefix.length)
    const lookup = fold(file)
    requireEvidence(!paths.has(lookup), 'duplicate Vitest result file: ' + file)
    paths.set(lookup, suite.assertionResults.map(test => ({ file, title: test.title, status: test.status })))
  }
  const tests = [...paths.values()].flat()
  for (const test of tests) {
    const authorized = skips.some(([file, title, platforms]) => file === test.file && title === test.title && platforms.includes(platform))
    requireEvidence(test.status === 'passed' || (test.status === 'skipped' && authorized), 'unapproved test outcome: ' + test.file + ' / ' + test.title)
  }
  return tests
}

function verifyVitest({ directory, repoRoot, manifest, skips = DEFAULT_SKIPS }) {
  const verification = verifyRunManifest({ repoRoot, reportDir: relative(repoRoot, directory), requireFormal: true })
  const run = verification.manifest
  requireEvidence(verification.formal && run.runId === manifest.layerId && run.git.commit === manifest.target.revision
    && run.execution.exitCode === 0 && run.layers.length === 1 && run.layers[0] === 'vitest',
  'ineligible sealed Vitest run: ' + JSON.stringify({
    problems: verification.problems,
    runId: run.runId,
    layerId: manifest.layerId,
    commit: run.git?.commit ?? null,
    revision: manifest.target.revision,
    exitCode: run.execution?.exitCode,
    layers: run.layers,
  }))
  requireEvidence(digest(manifest.environment) === digest(run.environment)
    && run.environment.platform === run.identity.tool.platform && run.environment.arch === run.identity.tool.arch, 'Vitest platform identity mismatch')
  requireEvidence(digest(digestReportFiles(directory)) === digest(run.reports), 'Vitest report manifest mismatch')
  const tests = testResults(directory, manifest.root, manifest.environment.platform, skips)
  return { tests, runtime: false, kind: 'sealed-run' }
}

async function verifyNode({ directory, repoRoot, manifest, files, candidate, coverage }) {
  const scenario = NODE_SCENARIOS[manifest.scenario]
  requireEvidence(scenario !== undefined && manifest.provider.providerVersion === manifest.target.identity.transformationContract.providerVersion
    && digest(manifest.provider) === digest(manifest.target.identity.transformationContract)
    && /^\d+\.\d+\.\d+/.test(manifest.environment.v8), 'incompatible subprocess provider')
  const runner = manifest.execution
  const commandPath = runner.argv[0]?.replaceAll('\\', '/')
  const expectedPath = manifest.root.replaceAll('\\', '/').replace(/\/$/, '') + '/' + scenario.driver
  requireEvidence(runner.argv.length === 1 && commandPath === expectedPath && runner.executable
    && runner.pid > 0 && runner.parentPid > 0 && runner.pid !== runner.parentPid && runner.exitCode === 0 && runner.cleanup === 'PASS',
  'subprocess execution identity mismatch')
  for (const file of nodeEvidenceFiles(manifest.scenario)) {
    requireEvidence(manifest.evidence[file] === fileDigest(join(directory, file)), 'subprocess evidence digest mismatch: ' + file)
  }
  const checks = verifyScenario(directory, manifest.scenario, manifest.environment.platform)
  requireEvidence(runner.checks === checks.checks, 'subprocess check count mismatch')
  if (scenario.packed) {
    requireEvidence(manifest.candidate === checks.packed.sha256
      && artifactIdentity(join(directory, 'candidate.tgz')).memberManifestSha256 === candidate.memberManifestSha256
      && fileDigest(join(directory, 'candidate.tgz')) === checks.packed.sha256, 'packed candidate identity mismatch')
  } else {
    requireEvidence(manifest.candidate === null, 'source-only subprocess cannot attest to a packed candidate')
  }
  const owned = verifyRawDocuments(directory, manifest.raw).filter(entry => entry.pid === runner.pid)
  requireEvidence(owned.length === 1, 'missing direct subprocess evidence')
  const reconverted = await convertDirectNodeReport({
    directory, raw: owned[0], files, root: manifest.root, repoRoot, platform: manifest.environment.platform, required: scenario.required,
  })
  requireEvidence(digest(coverage) === digest(reconverted), 'subprocess normalization mismatch')
  return { tests: [], runtime: true }
}

/**
 * Re-derive one node-command layer from its descriptor, raw reports and
 * recorded direct-child processes before any count is admitted.
 * @param options - verification inputs.
 * @param options.directory - layer directory.
 * @param options.repoRoot - repository root.
 * @param options.manifest - parsed layer manifest.
 * @param options.files - in-scope repository-relative files.
 * @param options.coverage - the layer's coverage-final.json.
 * @returns admission detail for the evidence set.
 */
export async function verifyNodeCommand({ directory, repoRoot, manifest, files, coverage }) {
  requireEvidence(manifest.layer === NODE_COMMAND_LAYER && manifest.collector === NODE_COMMAND_CONTRACT, 'unknown formal collector')
  requireEvidence(typeof manifest.lane === 'string' && manifest.scenario === manifest.lane, 'node-command lane identity mismatch')
  requireEvidence(manifest.provider.providerVersion === manifest.target.identity.transformationContract.providerVersion
    && digest(manifest.provider) === digest(manifest.target.identity.transformationContract)
    && /^\d+\.\d+\.\d+/.test(manifest.environment.v8), 'incompatible node-command provider')
  requireEvidence(manifest.candidate === null, 'a node-command lane cannot attest to a packed candidate')
  const descriptorPath = join(directory, LANE_DESCRIPTOR_FILE)
  requireEvidence(existsSync(descriptorPath), 'node-command descriptor is missing')
  requireEvidence(fileDigest(descriptorPath) === manifest.descriptor.sha256, 'node-command descriptor digest mismatch')
  const descriptor = validateLaneDescriptor(readJson(descriptorPath), { source: LANE_DESCRIPTOR_FILE })
  requireEvidence(descriptor.name === manifest.lane, 'node-command descriptor name mismatch')
  const expanded = expandLaneSources(descriptor, { repoRoot, files })
  requireEvidence(digest(expanded.admittedFiles) === digest(manifest.descriptor.admittedFiles), 'node-command admitted source list mismatch')
  requireEvidence(digest(expanded.requiredSources) === digest(manifest.descriptor.requiredSources), 'node-command required source list mismatch')
  for (const [file, recorded] of Object.entries(manifest.evidence)) {
    requireEvidence(existsSync(join(directory, file)) && fileDigest(join(directory, file)) === recorded, 'node-command evidence digest mismatch: ' + file)
  }
  const execution = manifest.execution
  requireEvidence(execution !== null && typeof execution === 'object' && ['direct', 'driver'].includes(execution.mode), 'node-command execution mode mismatch')
  const driver = execution.driver === null ? null : execution.driver
  requireEvidence(execution.mode === 'driver' ? driver !== null && driver.driver === true : driver === null, 'node-command driver identity mismatch')
  const pids = readPidRecords({ directory, lane: manifest.lane })
  requireEvidence(digest(pids) === digest(execution.commands), 'node-command process record mismatch')
  const recorded = driver === null ? pids : [driver, ...pids]
  const admitted = admitRawDocuments({ directory, recorded, rejectUnrecorded: descriptor.rejectUnrecorded })
  requireEvidence(digest(admitted.raw) === digest(manifest.raw), 'node-command raw evidence digest mismatch')
  const reports = []
  for (const document of admitted.admitted) {
    reports.push(await convertDirectCommandReport({
      directory, raw: document, files, admittedFiles: expanded.admittedFiles, repoRoot, root: manifest.root,
      platform: manifest.environment.platform,
    }))
  }
  const reconverted = mergeCommandReports(reports)
  assertRequiredSources({ coverage: reconverted, requiredSources: expanded.requiredSources })
  requireEvidence(digest(reconverted) === digest(coverage), 'node-command normalization mismatch')
  return {
    tests: [], runtime: true, kind: 'node-command',
    commands: execution.commands.map(command => ({ name: command.name, exitCode: command.exitCode })),
  }
}

/**
 * Admit one layer directory into an evidence set.
 *
 * The caller's index may name the expected lane; a manifest whose lane differs
 * is refused before its counts are read.
 * @param options - admission inputs.
 * @param options.directory - layer directory.
 * @param options.expected - sha256 digest of the layer manifest named by the index.
 * @param options.repoRoot - repository root.
 * @param options.target - current coverage target.
 * @param options.files - in-scope repository-relative files.
 * @param options.candidate - packed candidate identity.
 * @param options.expectedLane - optional lane name the index declares.
 * @returns the admitted input.
 */
export async function admitLayer({
  directory, expected, repoRoot, target, files, candidate, expectedLane = undefined,
  platforms = DEFAULT_PLATFORMS, skips = DEFAULT_SKIPS,
}) {
  const path = join(directory, LAYER_MANIFEST)
  const manifestBytes = readFileSync(path)
  requireEvidence(sha256(manifestBytes) === expected, 'layer manifest digest mismatch')
  const manifest = JSON.parse(manifestBytes)
  requireEvidence(manifest.schemaVersion === 1 && /^[a-f0-9-]{36}$/.test(manifest.layerId), 'invalid layer identity')
  if (expectedLane !== undefined) requireEvidence(manifest.scenario === expectedLane, 'input index lane mismatch: ' + String(expectedLane))
  assertSameTarget(manifest.target, target)
  checkEnvironment(manifest.environment, platforms)
  const coverageBytes = readFileSync(join(directory, 'coverage-final.json'))
  const coverageSha = sha256(coverageBytes)
  const coverage = JSON.parse(coverageBytes)
  const isVitest = manifest.layer === 'vitest'
  const isNodeCommand = manifest.layer === NODE_COMMAND_LAYER
  let details
  let kind
  if (isVitest) {
    requireEvidence(manifest.scenario === 'vitest' && manifest.collector === 'sealed-vitest-run/v1'
      && fileDigest(join(directory, MANIFEST_FILENAME)) === manifest.runSha256, 'unexpected Vitest collector or run seal')
    details = verifyVitest({ directory, repoRoot, manifest, skips })
    requireEvidence(readJson(join(directory, MANIFEST_FILENAME)).reports['coverage-final.json'].sha256 === coverageSha, 'Vitest coverage digest mismatch')
    kind = 'sealed-run'
  } else if (isNodeCommand) {
    details = await verifyNodeCommand({ directory, repoRoot, manifest, files, coverage })
    kind = 'node-command'
  } else {
    requireEvidence(manifest.layer === NODE_LAYER && manifest.collector === NODE_CONTRACT, 'unknown formal collector')
    requireEvidence(manifest.evidence['coverage-final.json'] === coverageSha, 'subprocess coverage digest mismatch')
    details = await verifyNode({ directory, repoRoot, manifest, files, candidate, coverage })
    kind = 'node-scenario'
  }
  const report = normalizeLayerReport(coverage, { root: manifest.root, platform: manifest.environment.platform, files })
  return {
    ...details, report, complete: isVitest, digest: expected, id: manifest.layerId, kind,
    lane: manifest.scenario, platform: manifest.environment.platform,
    provenance: { environment: manifest.environment, candidate: manifest.candidate ?? null, collector: manifest.collector,
      reportSha256: coverageSha },
  }
}

export function uniqueInputs(inputs) {
  const ids = new Map()
  for (const input of inputs) {
    requireEvidence(!ids.has(input.id) || ids.get(input.id).digest === input.digest, 'conflicting layer identity: ' + input.id)
    ids.set(input.id, input)
  }
  return [...ids.values()].sort((a, b) => order(a.digest, b.digest))
}

export function executionMatrix(inputs, required) {
  return required.map(row => {
    const evidence = inputs.filter(input => input.lane === row.lane && input.platform === row.platform).map(input => input.digest)
    return { ...row, verdict: evidence.length > 0 ? 'PASS' : 'INCOMPLETE', evidence }
  })
}

export function changedCodeIsExact(result) {
  return result.verdict === 'CLEAN' && Object.values(result.totals).every(metric => metric.total === metric.covered)
}

function aggregateRows(rows) {
  if (rows.every(row => row.verdict === 'PASS')) return 'PASS'
  return rows.some(row => row.verdict === 'FAIL') ? 'FAIL' : 'INCOMPLETE'
}

/**
 * Grade the independent gates of one evidence set.
 *
 * `complete` carries the exact-100% decision (`{verdict, required}`). Its gate
 * is `NOT_REQUIRED` when the selected policy does not require completion, but
 * the underlying verdict is still recorded in the evidence manifest so a
 * deficit can never be hidden.
 * @param options - gate inputs.
 * @returns the gates, eligibility and the verdict.
 */
export function gradeEvidenceSet({ matrix, obligations, changed, history, complete = undefined }) {
  const completeGate = complete === undefined || complete.required !== true
    ? (complete?.verdict === 'PASS' ? 'PASS' : 'NOT_REQUIRED')
    : complete.verdict
  const gates = {
    inputExecution: 'PASS', evidenceIntegrity: 'PASS', sourceIdentity: 'PASS', mappingCompatibility: 'PASS', mergeIntegrity: 'PASS',
    matrix: aggregateRows(matrix),
    platformObligations: aggregateRows(obligations),
    changedCode: Object.values(changed).every(row => row.exact) ? 'PASS' : 'FAIL',
    complete: completeGate,
    historical: history.verdict === 'PASS' && history.coverageGate.recorded.exactHistoricalMappings === 11 ? 'PASS' : 'FAIL',
  }
  const eligibility = gates.matrix === 'PASS' ? 'ELIGIBLE' : 'INCOMPLETE'
  const verdict = eligibility === 'INCOMPLETE' ? 'INCOMPLETE'
    : Object.values(gates).every(gate => gate === 'PASS' || gate === 'NOT_REQUIRED') ? 'PASS' : 'FAIL'
  return { gates, eligibility, verdict }
}

/** Build the domain report a completion decision is expressed against. */
function completionReport(context, summary) {
  const providerFiles = new Map(Object.entries(summary).filter(([file]) => file !== 'total'))
  return { domains: Object.fromEntries(context.domains.map(domain => [domain.id, summarizeDomain(domain, providerFiles)])) }
}

function evaluateCoverage(coverage, context, target, registry, candidate, inputs, repoRoot, baselinePath, policy) {
  const summary = buildCoverageSummary(coverage)
  const history = evaluateCoverageHistory({
    repoRoot, acceptedBaselinePath: baselinePath,
    verification: { ok: true, formal: true, problems: [], manifest: { identity: target.identity } },
    admittedReport: { coverage, providerFiles: new Map(Object.entries(summary).filter(([file]) => file !== 'total')) },
  })
  const changed = Object.fromEntries(Object.entries(policy.baseline.changedBases).map(([name, base]) => {
    const scopeFiles = new Set(context.files)
    const result = judgeDiffCoverage({ repoRoot, changes: collectSourceChanges({ repoRoot, base }), coverage, scopeFiles })
    return [name, { exact: changedCodeIsExact(result), ...result }]
  }))
  const matrix = executionMatrix(inputs, policy.matrix)
  const optional = optionalPolicySections(policy)
  const obligations = evaluateObligations(inputs, optional.obligations)
  const completion = evaluateCompletion({
    report: completionReport(context, summary),
    requiredLanes: policy.requiredLanes,
    layers: [...new Set(inputs.map(input => input.lane))],
    zeroDenominator: policy.completion.zeroDenominator,
  })
  const baseline = readJson(baselinePath)
  const source = { ...target, identity: { ...target.identity } }
  delete source.identity.tool
  return {
    summary, history, changed, completion,
    manifest: {
      schemaVersion: SET_SCHEMA, kind: 'federated-formal-evidence', target: source, candidate,
      policy: { id: policy.id, digest: policyDigest(policy), completionRequired: policy.completion.required === true },
      canonicalRegistry: { digest: registry.digest, files: registry.entries.size, metrics: summary.total },
      mappingPolicy: digest([CANONICAL_POLICY, NODE_CONTRACT, NODE_COMMAND_CONTRACT, target.identity.transformationContract]),
      obligationPolicy: digest([policy.matrix, optional.obligations]), approvedSkips: digest(optional.skips),
      inputs: inputs.map(({ id, digest, lane, kind, platform, provenance, report }) => ({
        id, digest, lane, kind, platform, provenance, summary: buildCoverageSummary(Object.fromEntries(report)).total,
      })),
      completion: summarizeCompletion(completion),
      matrix, obligations, baseline: { sha256: policy.baseline.acceptedSha, historicalUniverse: historicalObjectUniverseFingerprint(baseline) },
      bases: policy.baseline.changedBases, baselineAcceptance: 'NOT_ELIGIBLE',
      ...gradeEvidenceSet({ matrix, obligations, changed, history, complete: { verdict: completion.verdict, required: policy.completion.required === true } }),
    },
  }
}

/**
 * Evaluate one formal evidence set against the selected policy.
 *
 * Every input is re-derived from its layer directory, lane names come from the
 * layer manifests (an index `lane` is a cross-check, not a substitute), and the
 * required matrix/obligations/completion gates come from the policy descriptor.
 * @param options - evaluation inputs.
 * @param options.indexPath - evidence index JSON.
 * @param options.tarball - packed candidate artifact.
 * @param options.repoRoot - repository root.
 * @param options.policySpec - policy id or descriptor path; defaults to `m8-d`.
 * @returns the merged coverage plus the graded manifest.
 */
export async function evaluateEvidenceSet({ indexPath, tarball, repoRoot = REPO_ROOT, policySpec = undefined }) {
  repoRoot = realpathSync(repoRoot)
  const policy = await loadPolicy({ spec: policySpec ?? DEFAULT_POLICY_ID, repoRoot })
  const target = coverageTarget(repoRoot)
  const context = scopeContext(repoRoot)
  const baselinePath = join(repoRoot, 'scripts', 'coverage', 'baseline.accepted.json')
  requireEvidence(fileDigest(baselinePath) === policy.baseline.acceptedSha, 'Accepted Baseline digest mismatch')
  const candidate = artifactIdentity(tarball)
  const index = readJson(indexPath)
  requireEvidence(index.candidateSha256 === candidate.compressedSha256 && index.inputs.length > 0, 'candidate mismatch or missing evidence index inputs')
  const inventory = await generateInventory(repoRoot)
  const registry = createRegistry({ inventory, files: context.files, repoRoot, mappingContract: target.identity.transformationContract })
  const inputs = uniqueInputs(await Promise.all(index.inputs.map(({ directory, sha256: expected, lane }) => admitLayer({
    directory: resolve(dirname(indexPath), directory), expected, repoRoot, target, files: context.files, candidate, expectedLane: lane,
    platforms: policy.platforms, skips: optionalPolicySections(policy).skips,
  }))))
  for (const input of inputs) requireEvidence(laneAllowed(policy, input.kind), 'the policy ' + policy.id + ' does not allow lane kind ' + input.kind)
  const coverage = mergeIntoRegistry(registry, inputs)
  const result = evaluateCoverage(coverage, context, target, registry, candidate, inputs, repoRoot, baselinePath, policy)
  assertSameTarget(target, coverageTarget(repoRoot))
  return { coverage, ...result }
}

function seal(result) {
  const { coverage, summary, history, changed } = result
  const files = {
    'coverage-final.json': coverage, 'coverage-summary.json': summary,
    'historical.json': { verdict: history.verdict, counts: history.coverageGate.recorded, findings: history.findings, unverified: history.coverage.unverified, mappings: history.historicalMappings },
    'changed-code.json': changed,
  }
  const manifest = { ...result.manifest, reports: Object.fromEntries(Object.entries(files).map(([name, data]) => [name, sha256(JSON.stringify(data) + '\n')])) }
  return { files, manifest: { ...manifest, evidenceSetId: digest(manifest) } }
}

export function publishEvidenceSet(output, result) {
  requireEvidence(result.manifest.eligibility === 'ELIGIBLE', 'required execution matrix is incomplete')
  requireEvidence(!existsSync(output), 'evidence output already exists')
  const staging = mkdtempSync(join(dirname(output), '.' + basename(output) + '-'))
  try {
    const { files, manifest } = seal(result)
    for (const [file, data] of Object.entries(files)) writeJson(join(staging, file), data)
    writeJson(join(staging, SET_MANIFEST), manifest)
    renameSync(staging, output)
    return manifest
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

export function verifyEvidenceSet(output, result) {
  const { manifest } = seal(result)
  const recorded = readJson(join(output, SET_MANIFEST))
  requireEvidence(digest(manifest) === digest(recorded) && recorded.eligibility === 'ELIGIBLE', 'formal evidence seal mismatch')
  for (const [file, sha] of Object.entries(manifest.reports)) requireEvidence(fileDigest(join(output, file)) === sha, 'formal evidence output digest mismatch: ' + file)
  return recorded
}

const PILOT_SELECTORS = [
  'tests/engineering/coverage-federated.spec.ts', 'tests/unit/e2e-browser-lifecycle.spec.ts',
  'tests/unit/e2e-host-lifecycle.spec.ts', 'tests/unit/e2e-process-ownership.spec.ts',
  'tests/unit/m8-b1-model-options.spec.ts', 'tests/unit/m8-b3-native-task-decision-queue.spec.ts',
  'tests/unit/m4-artifact-store.spec.ts', 'tests/unit/sqlite.spec.ts',
]

export function pilotCoverage(summary) {
  return Object.fromEntries(['scripts/e2e/browser.mjs', 'scripts/e2e/session-log.mjs',
    'packages/host/src/infrastructure/persistence/windows-private-acl.ts',
    'packages/client/src/model-options.tsx'].map(file => [file, summary[file]]))
}

/** A curated native platform pilot. Its filtered run is ineligible for formal import. */
export async function runPlatformPilot(directory, repoRoot = REPO_ROOT) {
  repoRoot = realpathSync(repoRoot)
  const target = coverageTarget(repoRoot)
  const { files } = scopeContext(repoRoot)
  mkdirSync(directory)
  const vitestDir = join(directory, 'vitest')
  const diagnostic = await runVitestLayer(repoRoot, vitestDir, target, PILOT_SELECTORS)
  const verification = verifyRunManifest({ repoRoot, reportDir: relative(repoRoot, vitestDir) })
  requireEvidence(verification.usable && !verification.formal && verification.testExecutionGate === 'PASS'
    && verification.plan.kind === 'partial', 'pilot must have a successful partial run')
  const tests = testResults(vitestDir, diagnostic.root, diagnostic.environment.platform)
  const nodeDir = join(directory, 'stop')
  const node = await collectFederatedLayer({ lane: 'm7-stop', directory: nodeDir, repoRoot })
  const artifacts = artifactIdentity(join(nodeDir, 'candidate.tgz'))
  const nodeInput = await admitLayer({
    directory: nodeDir, expected: fileDigest(join(nodeDir, LAYER_MANIFEST)), repoRoot, target, files, candidate: artifacts,
  })
  const inventory = await generateInventory(repoRoot)
  const registry = createRegistry({ inventory, files, repoRoot, mappingContract: target.identity.transformationContract })
  const vitestCoverage = readJson(join(vitestDir, 'coverage-final.json'))
  const report = normalizeLayerReport(vitestCoverage, { files, root: diagnostic.root, platform: diagnostic.environment.platform })
  const coverage = mergeIntoRegistry(registry, [{ report, complete: false }, nodeInput])
  const summary = buildCoverageSummary(coverage)
  const proof = {
    schemaVersion: 1, kind: 'federated-coverage-pilot', eligibility: 'PILOT_ONLY', target,
    platform: node.environment, candidate: artifacts, registry: registry.digest,
    inputs: { vitest: diagnostic.runSha256, node: nodeInput.digest }, selectors: PILOT_SELECTORS,
    matchedCoverage: pilotCoverage(summary),
    localObligations: evaluateObligations(
      [{ lane: 'vitest', platform: node.environment.platform, tests, digest: diagnostic.runSha256, report }, nodeInput],
      optionalPolicySections(loadPolicySync({ spec: DEFAULT_POLICY_ID, repoRoot })).obligations,
    ),
  }
  assertSameTarget(target, coverageTarget(repoRoot))
  writeJson(join(directory, 'pilot.json'), proof)
  return proof
}

/**
 * Extract the engine-wide options from one argument vector.
 *
 * `--policy` selects the policy descriptor (`m8-d`, `m8-e` or a path) and
 * `--descriptor` names a node-command lane descriptor for `collect`. Both keep
 * the positional grammar unchanged, so a lane name never has to appear here.
 * @param argv - command line after the script path.
 * @returns the positional arguments and the extracted options.
 */
export function parseMainOptions(argv) {
  const positionals = []
  const options = { policySpec: undefined, descriptorPath: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--policy' || argument === '--descriptor') {
      const value = argv[index + 1]
      requireEvidence(value !== undefined && value.length > 0 && !value.startsWith('--'), argument + ' requires a value')
      if (argument === '--policy') options.policySpec = value
      else options.descriptorPath = value
      index += 1
      continue
    }
    if (argument.startsWith('--policy=')) {
      options.policySpec = argument.slice('--policy='.length)
      requireEvidence(options.policySpec.length > 0, '--policy requires a value')
      continue
    }
    if (argument.startsWith('--descriptor=')) {
      options.descriptorPath = argument.slice('--descriptor='.length)
      requireEvidence(options.descriptorPath.length > 0, '--descriptor requires a value')
      continue
    }
    positionals.push(argument)
  }
  return { positionals, ...options }
}

export async function main(argv, { pilot = runPlatformPilot, evaluate = evaluateEvidenceSet, repoRoot = undefined } = {}) {
  const { positionals, policySpec, descriptorPath } = parseMainOptions(argv)
  const [command, ...args] = positionals
  if (command === 'pilot' && args.length === 1) {
    const proof = await pilot(resolve(args[0]))
    console.log(JSON.stringify(proof, null, 2))
    return 0
  }
  if (command === 'collect' && args.length === 2) {
    const manifest = await collectFederatedLayer({ lane: args[0], directory: resolve(args[1]), descriptorPath })
    console.log(JSON.stringify({ layerId: manifest.layerId, sha256: fileDigest(join(resolve(args[1]), LAYER_MANIFEST)), environment: manifest.environment }))
    return 0
  }
  requireEvidence(['inspect', 'build', 'verify'].includes(command) && args.length === (command === 'inspect' ? 2 : 3),
    'usage: pilot <new-dir> | collect <lane> <new-layer-dir> [--descriptor <path>] | inspect <input-index.json> <candidate.tgz> | build|verify <input-index.json> <candidate.tgz> <set-dir> [--policy <id|path>]')
  const input = { indexPath: resolve(args[0]), tarball: resolve(args[1]) }
  if (policySpec !== undefined) input.policySpec = policySpec
  if (repoRoot !== undefined) input.repoRoot = repoRoot
  const result = await evaluate(input)
  const manifest = command === 'inspect' ? result.manifest
    : command === 'build' ? publishEvidenceSet(resolve(args[2]), result) : verifyEvidenceSet(resolve(args[2]), result)
  const findings = result.history.coverageGate
  console.log(JSON.stringify(command === 'inspect'
    ? { ...manifest, historical: { verdict: findings.verdict, counts: findings.recorded, findings: findings.findings, mappings: result.history.historicalMappings },
      changedCode: result.changed } : manifest, null, 2))
  return manifest.verdict === 'PASS' ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code }).catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  })
}
