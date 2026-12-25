#!/usr/bin/env node
/**
 * SP-01 isolated PoC runner.
 *
 * Boots a real DSH 0.2.2-rc.5 Web Host from an isolated DSH_HOME with a
 * scripted provider (zero real provider requests), installs the exact
 * reference Fusion tarball through the real dsh plugin add path, installs the
 * committed PoC bundle the same way, and drives a real managed Chromium
 * through the M7 browser resource harness.
 *
 * Two compositions run serially, each in its own isolated home so a blank
 * Session recorded by one composition can never leak into the other:
 *   standard - default preset standard: the registered PoC entries must not
 *              render in an ordinary Session.
 *   fusion   - default preset fusion: entries, panel, independent role routing,
 *              keyboard, permission semantics, other-plugin extension; then the
 *              PoC bundle is removed live and the native menu must be restored.
 *
 * Usage: node scripts/poc/sp01/run.mjs
 *
 * Environment:
 *   SP01_FUSION_TARBALL  explicit Fusion tarball (defaults to the M8-A reference
 *                        /tmp/m8a-pack/dsh-fusion-preset-0.0.0.tgz when present,
 *                        otherwise the current built bundle is packed).
 *   SP01_EVIDENCE_ROOT   evidence root (default evidence/m8-a/sp01).
 *
 * Evidence: <evidence root>/<runId>/ (gitignored).
 *
 * @module scripts/poc/sp01/run
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createRunContext, describeCleanupFailure, runChildProcess } from '../../e2e/browser.mjs'
import { installPluginProfile } from '../../lib/dsh-runtime.mjs'
import { packTarball, readTarGz } from '../../check-pack.mjs'

const REPO = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const DSH_BIN = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const DRIVER = join(REPO, 'scripts', 'poc', 'sp01', 'drive.mjs')
const POC_DIR = join(REPO, 'scripts', 'poc', 'sp01', 'poc-bundle')
const PROFILE = 'web'
const DSH_VERSION = '0.2.2-rc.5'
const REFERENCE_SHA = '9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e'
const REFERENCE_TARBALL = '/tmp/m8a-pack/dsh-fusion-preset-0.0.0.tgz'
const EVIDENCE_ROOT = process.env.SP01_EVIDENCE_ROOT ?? join(REPO, 'evidence', 'm8-a', 'sp01')

const startedAt = new Date().toISOString()
const runId = startedAt.replace(/[:.]/g, '-')
const EVIDENCE = join(EVIDENCE_ROOT, runId)
mkdirSync(EVIDENCE, { recursive: true })

const failures = []
let checksRun = 0
const phases = {}

/** Record one assertion with its observed detail. */
function check(id, passed, detail) {
  checksRun += 1
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + id + (detail === undefined ? '' : ' — ' + detail))
  if (!passed) failures.push({ id, detail: detail === undefined ? null : detail })
}

/** Reserve a free loopback port. */
function freePort() {
  return new Promise(resolvePort => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

/** Run one dsh CLI command against the isolated home. */
function runDsh(home, args) {
  return new Promise(resolveRun => {
    const child = spawn(process.execPath, [DSH_BIN, ...args], {
      cwd: REPO,
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk) })
    child.stderr.on('data', chunk => { output += String(chunk) })
    child.on('exit', code => resolveRun({ code, output }))
  })
}

/** Resolve the Fusion artifact and its identity. */
function resolveFusionArtifact() {
  const explicit = process.env.SP01_FUSION_TARBALL
  if (explicit !== undefined) {
    if (!existsSync(explicit)) throw new Error('SP01_FUSION_TARBALL does not exist: ' + explicit)
    return { tarball: explicit, source: 'SP01_FUSION_TARBALL' }
  }
  if (existsSync(REFERENCE_TARBALL)) return { tarball: REFERENCE_TARBALL, source: 'm8a-reference' }
  const packed = packTarball(join(tmpdir(), 'sp01-pack-' + String(process.pid)))
  return { tarball: packed.tarball, source: 'packed-from-current-build' }
}

/** Create one isolated DSH home and its workspace. */
function prepareHome(name) {
  const home = join(tmpdir(), 'sp01-home-' + name + '-' + String(process.pid))
  mkdirSync(join(home, 'documents', 'deepseek-harness', 'default-workspace'), { recursive: true })
  writeFileSync(join(home, 'script.json'), JSON.stringify([{ text: 'SP01-POC: no request is expected in this harness.' }], null, 2))
  return home
}

/** Compose the launch overlay for one default preset. */
function writeOverlay(home, name, defaultPreset) {
  const path = join(home, 'overlay-' + name + '.yml')
  writeFileSync(path, [
    '- insert:',
    '    - id: sp01-scripted-llm',
    '      name: ' + JSON.stringify(join(REPO, 'tests', 'fixtures', 'scripted-llm', 'plugin.mjs')),
    '      config:',
    '        provider: mock',
    '        script: ' + join(home, 'script.json'),
    '        capture: ' + join(home, 'capture.jsonl'),
    '- id: agent-default-model',
    '  config:',
    '    provider: mock',
    '    model: mock-lead',
    '- id: agent-preset-registry',
    '  config:',
    '    default: ' + defaultPreset,
    '- id: workspace-controller',
    '  config:',
    '    documentsDirectory: ' + join(home, 'documents'),
    '- id: sandbox-policy',
    '  config:',
    '    mode: danger-full-access',
    '    workspaceRoot: ' + join(home, 'documents', 'deepseek-harness', 'default-workspace'),
    '- id: approval',
    '  config:',
    '    policy: ask',
    '- id: permission',
    '  config:',
    '    defaultPreset: workspace-write',
    '    presets:',
    '      read-only:',
    '        sandbox: read-only',
    '        approval: ask',
    '      workspace-write:',
    '        sandbox: workspace-write',
    '        approval: ask',
    '      danger-full-access:',
    '        sandbox: danger-full-access',
    '        approval: never',
    '',
  ].join('\n'))
  return path
}

/** Start one real Web Host for a phase. */
async function startHost(browsers, home, label, overlay) {
  const port = await freePort()
  const host = await browsers.startHost({
    label: label,
    port: port,
    command: process.execPath,
    args: [DSH_BIN, '--patch', overlay, '--profile', PROFILE, '--no-open', '--port', String(port)],
    cwd: REPO,
    env: { ...process.env, DSH_HOME: home },
    readyTimeoutMs: 90_000,
    cleanupPaths: [home],
  })
  writeFileSync(join(EVIDENCE, label + '-host.log'), host.log())
  check(label + '.host-ready', String(host.url).startsWith('http://127.0.0.1'), String(host.url).replace(/token=.*/u, 'token=…'))
  const log = host.log()
  for (const warning of ['client-modules:', 'did not activate', 'cannot get property']) {
    check(label + '.composition-clean:' + warning, !log.includes(warning), log.includes(warning) ? 'host log contains: ' + warning : 'absent')
  }
  return host
}

/** Run the driver in a child process attached to the parent-owned browser. */
async function runDriver(browsers, label, phase, hostUrl, browser, capturePath, timeoutMs = 8 * 60 * 1000) {
  const out = join(EVIDENCE, phase)
  mkdirSync(out, { recursive: true })
  const result = await runChildProcess(browsers, {
    label: label,
    command: process.execPath,
    args: [DRIVER, phase, hostUrl, out, capturePath],
    cwd: REPO,
    env: browsers.envForBrowser(browser),
    timeoutMs: timeoutMs,
  })
  check(label + '.driver-exit', result.code === 0, 'exit ' + String(result.code))
  writeFileSync(join(out, 'driver.stdout.log'), result.stdout ?? '')
  writeFileSync(join(out, 'driver.stderr.log'), result.stderr ?? '')
  const checksPath = join(out, 'checks-' + phase + '.json')
  if (!existsSync(checksPath)) {
    check(label + '.driver-checks-present', false, 'missing ' + checksPath)
    return null
  }
  const parsed = JSON.parse(readFileSync(checksPath, 'utf8'))
  for (const row of parsed.checks ?? []) check('driver:' + row.id, row.passed === true, row.detail === null ? undefined : String(row.detail).slice(0, 400))
  return parsed
}

/** Run one isolated composition with its own home, host and browser. */
async function withPhase(browsers, name, defaultPreset, body) {
  const home = prepareHome(name)
  try {
    const fusionCode = await installPluginProfile(PROFILE, home, artifactInfo.tarball)
    check(name + '.install.fusion', fusionCode === 0, 'exit ' + String(fusionCode))
    const pocCode = await installPluginProfile(PROFILE, home, pocTarball)
    check(name + '.install.poc-bundle', pocCode === 0, 'exit ' + String(pocCode))
    const profileManifest = JSON.parse(readFileSync(join(home, 'profiles', PROFILE, 'package.json'), 'utf8'))
    writeFileSync(join(EVIDENCE, name + '-profile-package.json'), JSON.stringify(profileManifest, null, 2) + '\n')
    const bundles = profileManifest.dsh && profileManifest.dsh.profile && profileManifest.dsh.profile.bundles
    check(name + '.profile-bundles', Array.isArray(bundles) && bundles.includes('dsh-fusion-preset') && bundles.includes('dsh-fusion-sp01-poc'),
      JSON.stringify(bundles))
    const capture = join(home, 'capture.jsonl')
    const host = await startHost(browsers, home, name, writeOverlay(home, name, defaultPreset))
    const browser = await browsers.launchBrowser(name + '-browser', { profileDir: join(home, 'chrome-' + name) })
    try {
      await body({ home: home, host: host, browser: browser, capture: capture })
      if (existsSync(capture) && readFileSync(capture, 'utf8').trim() !== '') {
        writeFileSync(join(EVIDENCE, name + '-capture.jsonl'), readFileSync(capture, 'utf8'))
      }
    } finally {
      const report = await browser.dispose()
      const failure = describeCleanupFailure(report, name + '-browser')
      check(name + '.browser-cleanup', failure === null, failure ?? report.summary)
      phases[name] = Object.assign({}, phases[name] ?? {}, { browserCleanup: report.summary })
      const hostReport = await browsers.stopHost(host)
      phases[name] = Object.assign({}, phases[name] ?? {}, { hostCleanup: hostReport.summary })
      check(name + '.host-cleanup', hostReport.ok === true, hostReport.summary)
      writeFileSync(join(EVIDENCE, name + '-host.log'), host.log())
    }
  } finally {
    try {
      rmSync(home, { recursive: true, force: true })
      check(name + '.isolated-home-removed', !existsSync(home), home)
    } catch (error) {
      check(name + '.isolated-home-removed', false, String(error))
    }
  }
}

const browsers = createRunContext({ label: 'sp01-poc', summaryPath: join(EVIDENCE, 'browser-run.json') })
browsers.installSignalHandlers()
let cleanup = null
let artifactInfo = null
let pocTarball = null
try {
  // ---------------------------------------------------------------- preflight
  const dshPackage = JSON.parse(readFileSync(join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), 'utf8'))
  check('preflight.dsh-version', dshPackage.version === DSH_VERSION, String(dshPackage.version))
  check('preflight.node-version', process.versions.node.startsWith('24.'), process.versions.node)
  check('preflight.chrome-present', existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), '/Applications/Google Chrome.app')

  const resolved = resolveFusionArtifact()
  const artifactBytes = readFileSync(resolved.tarball)
  const artifactSha = createHash('sha256').update(artifactBytes).digest('hex')
  const members = [...readTarGz(resolved.tarball).keys()].sort()
  artifactInfo = {
    source: resolved.source,
    tarball: resolved.tarball,
    sha256: artifactSha,
    bytes: artifactBytes.length,
    members: members.length,
    matchesM8aReference: artifactSha === REFERENCE_SHA,
  }
  writeFileSync(join(EVIDENCE, 'fusion-artifact.json'), JSON.stringify(artifactInfo, null, 2) + '\n')
  check('preflight.fusion-artifact', artifactInfo.matchesM8aReference || artifactInfo.source === 'packed-from-current-build',
    artifactSha + ' / ' + String(artifactBytes.length) + ' B / ' + String(members.length) + ' members (' + artifactInfo.source + ')')

  const pocPacked = packTarball(join(tmpdir(), 'sp01-poc-pack-' + String(process.pid)), POC_DIR)
  const pocBytes = readFileSync(pocPacked.tarball)
  const pocIdentity = { sha256: createHash('sha256').update(pocBytes).digest('hex'), bytes: pocBytes.length, tarball: pocPacked.tarball }
  writeFileSync(join(EVIDENCE, 'poc-artifact.json'), JSON.stringify(pocIdentity, null, 2) + '\n')
  pocTarball = pocPacked.tarball

  // ---------------------------------------------------------------- standard composition
  await withPhase(browsers, 'standard', 'standard', async context => {
    const standard = await runDriver(browsers, 'standard-driver', 'standard', context.host.url, context.browser, context.capture)
    phases.standard = Object.assign({}, phases.standard ?? {}, { driverChecks: standard === null ? null : standard.checks.length })
  })

  // ---------------------------------------------------------------- fusion composition
  await withPhase(browsers, 'fusion', 'fusion', async context => {
    const fusion = await runDriver(browsers, 'fusion-driver', 'fusion', context.host.url, context.browser, context.capture)
    phases.fusion = Object.assign({}, phases.fusion ?? {}, { driverChecks: fusion === null ? null : fusion.checks.length })
    // Remove the PoC bundle from the live profile: the web profile applies a
    // package change through its HMR recompose; the driver observes the unload.
    const removal = await runDsh(context.home, ['plugin', '--profile', PROFILE, 'remove', 'dsh-fusion-sp01-poc'])
    writeFileSync(join(EVIDENCE, 'poc-remove.log'), removal.output)
    check('dispose.plugin-remove', removal.code === 0, 'exit ' + String(removal.code))
    const afterRemoveManifest = JSON.parse(readFileSync(join(context.home, 'profiles', PROFILE, 'package.json'), 'utf8'))
    const afterBundles = afterRemoveManifest.dsh && afterRemoveManifest.dsh.profile && afterRemoveManifest.dsh.profile.bundles
    check('dispose.profile-no-poc', !(afterRemoveManifest.dependencies ?? {})['dsh-fusion-sp01-poc']
      && Array.isArray(afterBundles) && !afterBundles.includes('dsh-fusion-sp01-poc'), JSON.stringify(afterBundles))
    writeFileSync(join(EVIDENCE, 'fusion-profile-after-remove.json'), JSON.stringify(afterRemoveManifest, null, 2) + '\n')
    const afterRemove = await runDriver(browsers, 'after-remove-driver', 'after-remove', context.host.url, context.browser, context.capture)
    phases.fusion = Object.assign({}, phases.fusion ?? {}, { afterRemoveChecks: afterRemove === null ? null : afterRemove.checks.length })
  })

  // ---------------------------------------------------------------- capture + shutdown
  const capturedRequests = ['standard', 'fusion', 'after-remove']
    .map(phaseName => join(EVIDENCE, phaseName, 'checks-' + phaseName + '.json'))
    .filter(path => existsSync(path))
    .map(path => JSON.parse(readFileSync(path, 'utf8')).capturedRequests)
  check('provider.zero-real-requests', capturedRequests.length > 0 && capturedRequests.every(count => count === 0),
    'per-phase capturedRequests=' + JSON.stringify(capturedRequests))
  cleanup = await browsers.shutdown()
  check('cleanup.browser-run', cleanup.ok === true, JSON.stringify(cleanup.reports.map(report => report.summary)))
} finally {
  if (cleanup === null) {
    try { cleanup = await browsers.shutdown() } catch (error) { cleanup = { ok: false, reports: [], error: String(error) } }
  }
  // CleanupOutcome answers the resource question, never the product-check one.
  const cleanupFailed = failures.some(failure => /cleanup|isolated-home-removed/.test(failure.id))
  const cleanupOutcome = cleanup === null || cleanup.ok !== true ? 'CLEANUP_ERROR'
    : cleanupFailed ? 'RESIDUAL' : 'VERIFIED_CLEAN'
  const result = {
    runId: runId,
    startedAt: startedAt,
    finishedAt: new Date().toISOString(),
    environment: {
      node: process.versions.node,
      platform: process.platform + ' ' + process.arch,
      dshVersion: DSH_VERSION,
      host: 'real DSH Web Host (dsh --profile web --no-open, isolated DSH_HOME per composition)',
      browser: 'real Chrome through the M7 Managed Browser / RunContext / Lease harness',
      provider: 'scripted LLM fixture (tests/fixtures/scripted-llm); zero real provider requests',
    },
    artifact: artifactInfo,
    phases: phases,
    checks: checksRun,
    failures: failures,
    cleanupOutcome: cleanupOutcome,
    evidenceDir: EVIDENCE,
  }
  writeFileSync(join(EVIDENCE, 'run.json'), JSON.stringify(result, null, 2) + '\n')
  console.log('\n[SP01] ' + String(checksRun - failures.length) + '/' + String(checksRun) + ' checks passed; cleanup=' + cleanupOutcome)
  console.log('[SP01] evidence: ' + EVIDENCE)
  if (failures.length > 0) {
    for (const failure of failures) console.log('  FAILED: ' + failure.id + ' — ' + String(failure.detail))
  }
  process.exitCode = failures.length === 0 ? 0 : 1
}
