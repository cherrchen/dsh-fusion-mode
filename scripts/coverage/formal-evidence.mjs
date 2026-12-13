#!/usr/bin/env node
/** Federated evidence is deliberately separate from baseline-eligible Run manifests. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { artifactIdentity } from '../check-pack.mjs'
import { CANONICAL_POLICY, createRegistry, generateInventory, mergeIntoRegistry, normalizeLayerReport } from './canonical-registry.mjs'
import { evaluateCoverageHistory } from './check.mjs'
import { judgeDiffCoverage } from './diff-coverage.mjs'
import { ACCEPTED_BASELINE_SHA, CHANGED_BASES, MATRIX, OBLIGATIONS, PLATFORMS, SKIPS, evaluateObligations } from './federated-policy.mjs'
import { buildCoverageSummary } from './merge.mjs'
import { MANIFEST_FILENAME, REPO_ROOT, TEST_RESULTS_FILE, captureGitState, computeRunIdentity, digestReportFiles, fingerprintFiles, historicalObjectUniverseFingerprint, identityChanges, installedVersion, sha256, verifyRunManifest } from './run-manifest.mjs'
import { auditRepositoryScope, listRepositoryFiles, loadManifest, resolveScope } from './scope.mjs'
import { collectSourceChanges } from './source-diff.mjs'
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
  requireEvidence(recorded.dsh === actual.dsh && actual.dsh === '0.2.2-rc.5', 'DSH runtime identity mismatch')
}

function scopeContext(repoRoot) {
  const manifest = loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json'))
  const scope = resolveScope({ manifest, repoRoot })
  const audit = auditRepositoryScope({ manifest, repoRoot })
  requireEvidence(scope.problems.length === 0 && audit.problems.length === 0, 'coverage scope audit failed')
  return { manifest, files: scope.domains.flatMap(domain => domain.included) }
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

/** Record the producing checkout and candidate before and after collection. */
export async function collectFederatedLayer({ lane, directory, repoRoot = REPO_ROOT }) {
  repoRoot = realpathSync(repoRoot)
  const target = coverageTarget(repoRoot)
  const { files } = scopeContext(repoRoot)
  requireEvidence(lane === 'vitest' || Object.hasOwn(NODE_SCENARIOS, lane), 'unknown federated lane')
  const manifest = lane === 'vitest'
    ? await runVitestLayer(repoRoot, directory, target)
    : await collectNodeSubprocess({ repoRoot, directory, files, scenario: lane, target })
  assertSameTarget(target, coverageTarget(repoRoot))
  writeJson(join(directory, LAYER_MANIFEST), manifest)
  return manifest
}

function checkEnvironment(environment) {
  requireEvidence(PLATFORMS.includes(environment.platform) && /^[a-z0-9]+$/.test(environment.arch) && /^v24\.\d+\.\d+$/.test(environment.node),
    'invalid platform/runtime evidence')
}

export function testResults(directory, root, platform) {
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
    const authorized = SKIPS.some(([file, title, platforms]) => file === test.file && title === test.title && platforms.includes(platform))
    requireEvidence(test.status === 'passed' || (test.status === 'skipped' && authorized), 'unapproved test outcome: ' + test.file + ' / ' + test.title)
  }
  return tests
}

function verifyVitest({ directory, repoRoot, manifest }) {
  const verification = verifyRunManifest({ repoRoot, reportDir: relative(repoRoot, directory), requireFormal: true })
  const run = verification.manifest
  requireEvidence(verification.formal && run.runId === manifest.layerId && run.git.commit === manifest.target.revision
    && run.execution.exitCode === 0 && run.layers.length === 1 && run.layers[0] === 'vitest', 'ineligible sealed Vitest run')
  requireEvidence(digest(manifest.environment) === digest(run.environment)
    && run.environment.platform === run.identity.tool.platform && run.environment.arch === run.identity.tool.arch, 'Vitest platform identity mismatch')
  requireEvidence(digest(digestReportFiles(directory)) === digest(run.reports), 'Vitest report manifest mismatch')
  const tests = testResults(directory, manifest.root, manifest.environment.platform)
  return { tests, runtime: false }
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

export async function admitLayer({ directory, expected, repoRoot, target, files, candidate }) {
  const path = join(directory, LAYER_MANIFEST)
  const manifestBytes = readFileSync(path)
  requireEvidence(sha256(manifestBytes) === expected, 'layer manifest digest mismatch')
  const manifest = JSON.parse(manifestBytes)
  requireEvidence(manifest.schemaVersion === 1 && /^[a-f0-9-]{36}$/.test(manifest.layerId), 'invalid layer identity')
  assertSameTarget(manifest.target, target)
  checkEnvironment(manifest.environment)
  const coverageBytes = readFileSync(join(directory, 'coverage-final.json'))
  const coverageSha = sha256(coverageBytes)
  const coverage = JSON.parse(coverageBytes)
  const isVitest = manifest.layer === 'vitest'
  let details
  if (isVitest) {
    requireEvidence(manifest.scenario === 'vitest' && manifest.collector === 'sealed-vitest-run/v1'
      && fileDigest(join(directory, MANIFEST_FILENAME)) === manifest.runSha256, 'unexpected Vitest collector or run seal')
    details = verifyVitest({ directory, repoRoot, manifest })
    requireEvidence(readJson(join(directory, MANIFEST_FILENAME)).reports['coverage-final.json'].sha256 === coverageSha, 'Vitest coverage digest mismatch')
  } else {
    requireEvidence(manifest.layer === NODE_LAYER && manifest.collector === NODE_CONTRACT, 'unknown formal collector')
    requireEvidence(manifest.evidence['coverage-final.json'] === coverageSha, 'subprocess coverage digest mismatch')
    details = await verifyNode({ directory, repoRoot, manifest, files, candidate, coverage })
  }
  const report = normalizeLayerReport(coverage, { root: manifest.root, platform: manifest.environment.platform, files })
  return {
    ...details, report, complete: isVitest, digest: expected, id: manifest.layerId,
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

export function executionMatrix(inputs, required = MATRIX) {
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

/** Individual gate outcomes can be verified before a candidate reaches the complete matrix. */
export function gradeEvidenceSet({ matrix, obligations, changed, history }) {
  const gates = {
    inputExecution: 'PASS', evidenceIntegrity: 'PASS', sourceIdentity: 'PASS', mappingCompatibility: 'PASS', mergeIntegrity: 'PASS',
    matrix: aggregateRows(matrix),
    platformObligations: aggregateRows(obligations),
    changedCode: Object.values(changed).every(row => row.exact) ? 'PASS' : 'FAIL',
    historical: history.verdict === 'PASS' && history.coverageGate.recorded.exactHistoricalMappings === 11 ? 'PASS' : 'FAIL',
  }
  const eligibility = gates.matrix === 'PASS' ? 'ELIGIBLE' : 'INCOMPLETE'
  const verdict = eligibility === 'INCOMPLETE' ? 'INCOMPLETE' : Object.values(gates).every(gate => gate === 'PASS') ? 'PASS' : 'FAIL'
  return { gates, eligibility, verdict }
}

function evaluateCoverage(coverage, context, target, registry, candidate, inputs, repoRoot, baselinePath) {
  const summary = buildCoverageSummary(coverage)
  const history = evaluateCoverageHistory({
    repoRoot, acceptedBaselinePath: baselinePath,
    verification: { ok: true, formal: true, problems: [], manifest: { identity: target.identity } },
    admittedReport: { coverage, providerFiles: new Map(Object.entries(summary).filter(([file]) => file !== 'total')) },
  })
  const changed = Object.fromEntries(Object.entries(CHANGED_BASES).map(([name, base]) => {
    const scopeFiles = new Set(context.files)
    const result = judgeDiffCoverage({ repoRoot, changes: collectSourceChanges({ repoRoot, base }), coverage, scopeFiles })
    return [name, { exact: changedCodeIsExact(result), ...result }]
  }))
  const matrix = executionMatrix(inputs)
  const obligations = evaluateObligations(inputs)
  const baseline = readJson(baselinePath)
  const source = { ...target, identity: { ...target.identity } }
  delete source.identity.tool
  return {
    summary, history, changed,
    manifest: {
      schemaVersion: SET_SCHEMA, kind: 'federated-formal-evidence', target: source, candidate,
      canonicalRegistry: { digest: registry.digest, files: registry.entries.size, metrics: summary.total },
      mappingPolicy: digest([CANONICAL_POLICY, NODE_CONTRACT, target.identity.transformationContract]),
      obligationPolicy: digest([MATRIX, OBLIGATIONS]), approvedSkips: digest(SKIPS),
      inputs: inputs.map(({ id, digest, lane, platform, provenance, report }) => ({
        id, digest, lane, platform, provenance, summary: buildCoverageSummary(Object.fromEntries(report)).total,
      })),
      matrix, obligations, baseline: { sha256: ACCEPTED_BASELINE_SHA, historicalUniverse: historicalObjectUniverseFingerprint(baseline) },
      bases: CHANGED_BASES, baselineAcceptance: 'NOT_ELIGIBLE',
      ...gradeEvidenceSet({ matrix, obligations, changed, history }),
    },
  }
}

export async function evaluateEvidenceSet({ indexPath, tarball, repoRoot = REPO_ROOT }) {
  repoRoot = realpathSync(repoRoot)
  const target = coverageTarget(repoRoot)
  const context = scopeContext(repoRoot)
  const baselinePath = join(repoRoot, 'scripts', 'coverage', 'baseline.accepted.json')
  requireEvidence(fileDigest(baselinePath) === ACCEPTED_BASELINE_SHA, 'Accepted Baseline digest mismatch')
  const candidate = artifactIdentity(tarball)
  const index = readJson(indexPath)
  requireEvidence(index.candidateSha256 === candidate.compressedSha256 && index.inputs.length > 0, 'candidate mismatch or missing evidence index inputs')
  const inventory = await generateInventory(repoRoot)
  const registry = createRegistry({ inventory, files: context.files, repoRoot, mappingContract: target.identity.transformationContract })
  const inputs = uniqueInputs(await Promise.all(index.inputs.map(({ directory, sha256: expected }) => admitLayer({
    directory: resolve(dirname(indexPath), directory), expected, repoRoot, target, files: context.files, candidate,
  }))))
  const coverage = mergeIntoRegistry(registry, inputs)
  const result = evaluateCoverage(coverage, context, target, registry, candidate, inputs, repoRoot, baselinePath)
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
    localObligations: evaluateObligations([{ lane: 'vitest', platform: node.environment.platform, tests,
      digest: diagnostic.runSha256, report }, nodeInput]),
  }
  assertSameTarget(target, coverageTarget(repoRoot))
  writeJson(join(directory, 'pilot.json'), proof)
  return proof
}

export async function main([command, ...args], { pilot = runPlatformPilot, evaluate = evaluateEvidenceSet } = {}) {
  if (command === 'pilot' && args.length === 1) {
    const proof = await pilot(resolve(args[0]))
    console.log(JSON.stringify(proof, null, 2))
    return 0
  }
  if (command === 'collect' && args.length === 2) {
    const manifest = await collectFederatedLayer({ lane: args[0], directory: resolve(args[1]) })
    console.log(JSON.stringify({ layerId: manifest.layerId, sha256: fileDigest(join(resolve(args[1]), LAYER_MANIFEST)), environment: manifest.environment }))
    return 0
  }
  requireEvidence(['inspect', 'build', 'verify'].includes(command) && args.length === (command === 'inspect' ? 2 : 3),
    'usage: pilot <new-dir> | collect <vitest|m7-stop|m6-sandbox|m2-cross-process|m3-lock> <new-layer-dir> | inspect <input-index.json> <candidate.tgz> | build|verify <input-index.json> <candidate.tgz> <set-dir>')
  const result = await evaluate({ indexPath: resolve(args[0]), tarball: resolve(args[1]) })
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
