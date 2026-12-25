import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { artifactIdentity } from '../../scripts/check-pack.mjs'
import { generateInventory } from '../../scripts/coverage/canonical-registry.mjs'
import {
  admitLayer, coverageTarget, main, pilotCoverage,
} from '../../scripts/coverage/formal-evidence.mjs'
import {
  LAYER_MANIFEST, collectNodeSubprocess, convertDirectNodeReport, fileDigest,
} from '../../scripts/coverage/layers/node-subprocess.mjs'
import {
  MANIFEST_FILENAME, sealRun, sha256, startRun, verifyRunManifest,
} from '../../scripts/coverage/run-manifest.mjs'
import { loadManifest, resolveScope } from '../../scripts/coverage/scope.mjs'
import { createM2EvidenceDirectory } from '../../scripts/lib/m2-evidence-directory.mjs'
import { createM3EvidenceDirectory } from '../../scripts/lib/m3-evidence-directory.mjs'
import { makeLink } from '../fixtures/link.mjs'

// The isolated snapshot clone has to run a real provider and commit graph; under
// a loaded full-suite worker it can exceed the default 10s hook budget. Keep the
// clone and its identity assertions, only raise the time budget.
vi.setConfig({ hookTimeout: 120_000, testTimeout: 120_000 })

const browser = 'scripts/e2e/browser.mjs'
const sessionLog = 'scripts/e2e/session-log.mjs'
const temporary: string[] = []

function workspace(prefix: string): string {
  const work = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  temporary.push(work)
  return work
}

afterEach(() => {
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** Write one file of a synthetic checkout, creating its parent directories. */
function write(tree: string, name: string, content: string): void {
  const target = join(tree, name)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, content)
}

/** Build the minimal scope manifest a synthetic checkout needs for an identity. */
function scopeManifest() {
  return {
    manifestVersion: 1,
    measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
    domains: [],
    outOfLanguageScope: [],
    nonSourceContent: [],
    plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: ['v8 ignore', 'istanbul ignore'] },
    wholeRepositoryAudit: {
      executableExtensions: [],
      exclusions: [],
      categories: [{ id: 'content', label: 'Content', kind: 'both', patterns: ['**'], reason: 'synthetic checkout' }],
    },
  }
}

/** Create a scratch Git checkout whose installed DSH pin matches the formal target. */
function scratchCheckout(): string {
  const work = workspace('evidence-scratch-')
  const root = join(work, 'repo')
  mkdirSync(root)
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  write(root, 'scripts/coverage/scope.manifest.json', JSON.stringify(scopeManifest()))
  write(root, 'node_modules/@deepseek-ai/dsh/package.json', JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.4' }))
  write(root, 'tests/engineering/coverage-evidence-set.spec.ts', 'export const synthetic = true\n')
  return root
}

const counts = { testFiles: 1, testSuites: 1, total: 1, passed: 1, failed: 0, skipped: 0, todo: 0, success: true }

/** Seal one synthetic Vitest run whose report contains the given coverage object. */
function sealVitestLayer(root: string, reportDir: string, coverage: unknown) {
  const directory = join(root, reportDir)
  startRun({ repoRoot: root, reportDir, command: 'synthetic', argv: ['run', '--coverage'] })
  writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify(coverage) + '\n')
  writeFileSync(join(directory, 'coverage-summary.json'), '{}\n')
  writeFileSync(join(directory, 'vitest-results.json'), JSON.stringify({
    numTotalTestSuites: counts.testSuites, numTotalTests: counts.total, numPassedTests: counts.passed,
    numFailedTests: counts.failed, numPendingTests: counts.skipped, numTodoTests: counts.todo, success: counts.success,
    testResults: [{
      name: join(root, 'tests/engineering/coverage-evidence-set.spec.ts'),
      status: 'passed',
      assertionResults: [{ title: 'synthetic evidence', status: 'passed' }],
    }],
  }))
  return sealRun({ repoRoot: root, reportDir, exitCode: 0, counts })
}

/** Write the layer envelope that names one sealed Vitest run. */
function writeVitestLayerManifest(root: string, reportDir: string, sealed: ReturnType<typeof sealRun>, target: unknown) {
  const directory = join(root, reportDir)
  const manifest = {
    schemaVersion: 1, layerId: sealed.runId, layer: 'vitest', scenario: 'vitest', collector: 'sealed-vitest-run/v1',
    root, target, runSha256: sha256(readFileSync(join(directory, MANIFEST_FILENAME))), environment: sealed.environment,
  }
  writeFileSync(join(directory, LAYER_MANIFEST), JSON.stringify(manifest))
  return { directory, manifest, expected: fileDigest(join(directory, LAYER_MANIFEST)) }
}

/** Run one Node process over the two direct E2E scripts and collect its V8 snapshot. */
function directSnapshot(rawDirectory: string, repoRoot: string): { name: string, pid: number } {
  mkdirSync(rawDirectory, { recursive: true })
  const script = [
    'const browser = await import(' + JSON.stringify(pathToFileURL(join(repoRoot, browser)).href) + ')',
    'const log = await import(' + JSON.stringify(pathToFileURL(join(repoRoot, sessionLog)).href) + ')',
    'console.log(JSON.stringify([browser.escapeForPgrep("a.b"), log.turnBoundary([], null)]))',
  ].join('\n')
  const run = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, NODE_V8_COVERAGE: rawDirectory }, encoding: 'utf8',
  })
  expect(JSON.parse(run)).toEqual(['a\\.b', { enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] }])
  const names = readdirSync(rawDirectory)
  expect(names).toHaveLength(1)
  const name = names[0]!
  return { name, pid: Number(/^coverage-(\d+)-/.exec(name)![1]) }
}

describe('federated Vitest admission', () => {
  it('admits a sealed Vitest layer after the run seal, platform identity, report digests and test outcomes agree', async () => {
    const root = scratchCheckout()
    const target = coverageTarget(root)
    const sealed = sealVitestLayer(root, 'coverage', {})
    expect(verifyRunManifest({ repoRoot: root, reportDir: 'coverage', requireFormal: true }).formal).toBe(true)
    const { directory, manifest, expected } = writeVitestLayerManifest(root, 'coverage', sealed, target)
    const admitted = await admitLayer({ directory, expected, repoRoot: root, target, files: [], candidate: null })
    expect(admitted).toMatchObject({ complete: true, lane: 'vitest', id: sealed.runId, platform: process.platform, digest: expected })
    expect(admitted.tests).toEqual([{
      file: 'tests/engineering/coverage-evidence-set.spec.ts', title: 'synthetic evidence', status: 'passed',
    }])
    expect(admitted.report.size).toBe(0)
    expect(admitted.provenance).toMatchObject({ collector: 'sealed-vitest-run/v1', candidate: null })
    expect(manifest.root).toBe(root)
  })
})

describe('federated direct Node admission', () => {
  it('creates the standalone M2 layout and reserves exactly one fresh collector directory', () => {
    const root = workspace('evidence-m2-layout-')
    const standalone = join(root, 'evidence', 'm2', 'g2-08-09', 'verified')
    expect(createM2EvidenceDirectory(root, 'verified', undefined)).toBe(standalone)
    expect(existsSync(standalone)).toBe(true)
    const collector = join(root, 'collector')
    expect(createM2EvidenceDirectory(root, 'verified', collector)).toBe(collector)
    expect(() => createM2EvidenceDirectory(root, 'verified', collector)).toThrow(expect.objectContaining({ code: 'EEXIST' }))
  })
  it('creates the standalone M3 layout and reserves exactly one fresh collector directory', () => {
    const root = workspace('evidence-m3-layout-')
    const standalone = join(root, 'evidence', 'm3', 'pf-04-lock', 'run-verified')
    expect(createM3EvidenceDirectory(root, 'verified', undefined)).toBe(standalone)
    expect(existsSync(standalone)).toBe(true)
    const collector = join(root, 'collector')
    expect(createM3EvidenceDirectory(root, 'verified', collector)).toBe(collector)
    expect(() => createM3EvidenceDirectory(root, 'verified', collector)).toThrow(expect.objectContaining({ code: 'EEXIST' }))
  })
  it('admits a direct Node layer only for the launcher PID and its reconverted V8 snapshot', async () => {
    const repoRoot = realpathSync(process.cwd())
    const target = coverageTarget(repoRoot)
    const work = workspace('evidence-node-')
    const directory = join(work, 'layer')
    const raw = directSnapshot(join(directory, 'raw'), repoRoot)
    const coverage = await convertDirectNodeReport({
      directory, raw: { name: raw.name }, files: [browser, sessionLog], root: repoRoot, repoRoot, platform: process.platform,
    })
    expect(Object.keys(coverage)).toEqual([browser, sessionLog])
    writeFileSync(join(directory, 'coverage-final.json'), JSON.stringify(coverage) + '\n')
    const candidatePath = join(directory, 'candidate.tgz')
    writeFileSync(candidatePath, gzipSync(Buffer.alloc(1024)))
    const candidateSha256 = fileDigest(candidatePath)
    write(directory, 'runtime/checks.json', JSON.stringify({ checks: 46, failures: [], packed: { sha256: candidateSha256, file: candidatePath } }))
    write(directory, 'runtime/browser-run.json', JSON.stringify({ ok: true }))
    write(directory, 'execution.log', 'synthetic direct lane\n')
    const evidence = Object.fromEntries(['coverage-final.json', 'candidate.tgz', 'runtime/checks.json', 'runtime/browser-run.json', 'execution.log']
      .map(name => [name, fileDigest(join(directory, name))]))
    const manifest = {
      schemaVersion: 1, layerId: '21a042f2-ce2e-4ca4-8196-4bba3b75e143', layer: 'node-subprocess', scenario: 'm7-stop',
      collector: 'node-v8/direct-js/vitest-ast/v1', provider: target.identity.transformationContract, root: repoRoot, target,
      execution: {
        executable: process.execPath, argv: [join(repoRoot, 'scripts/e2e/m7-web.mjs')], pid: raw.pid, parentPid: process.pid,
        exitCode: 0, checks: 46, cleanup: 'PASS',
      },
      environment: { platform: process.platform, arch: process.arch, node: process.version, v8: process.versions.v8 },
      candidate: candidateSha256, evidence,
      raw: [{ name: raw.name, pid: raw.pid, sha256: fileDigest(join(directory, 'raw', raw.name)) }],
    }
    writeFileSync(join(directory, LAYER_MANIFEST), JSON.stringify(manifest))
    const admitted = await admitLayer({
      directory, expected: fileDigest(join(directory, LAYER_MANIFEST)), repoRoot, target,
      files: [browser, sessionLog], candidate: artifactIdentity(candidatePath),
    })
    expect(admitted).toMatchObject({ complete: false, runtime: true, lane: 'm7-stop', platform: process.platform })
    expect(admitted.report.size).toBe(2)
    expect(admitted.provenance).toMatchObject({ candidate: candidateSha256, collector: 'node-v8/direct-js/vitest-ast/v1' })
  })

  it('reads one direct V8 snapshot through the Windows path folding of its virtual checkout root', async () => {
    const repoRoot = realpathSync(process.cwd())
    const work = workspace('evidence-win32-')
    const raw = directSnapshot(join(work, 'source-raw'), repoRoot)
    const snapshot = JSON.parse(readFileSync(join(work, 'source-raw', raw.name), 'utf8'))
    const rewritten = {
      result: snapshot.result.map((script: { url: string }) => {
        const file = [browser, sessionLog].find(candidate => script.url === pathToFileURL(join(repoRoot, candidate)).href)
        return file === undefined ? script : { ...script, url: 'file:///C:/work/repo/' + file }
      }),
    }
    const directory = join(work, 'layer')
    write(directory, 'raw/coverage-1-1-1.json', JSON.stringify(rewritten))
    const coverage = await convertDirectNodeReport({
      directory, raw: { name: 'coverage-1-1-1.json' }, files: [browser, sessionLog], root: 'C:/work/repo', repoRoot, platform: 'win32',
    })
    expect(Object.keys(coverage)).toEqual([browser, sessionLog])
    await expect(convertDirectNodeReport({
      directory, raw: { name: 'coverage-1-1-1.json' }, files: [browser, sessionLog], root: 'C:/work/repo', repoRoot, platform: 'win32',
    }, async (_root: string, use: (provider: { remapCoverage: () => object }) => Promise<unknown>) =>
      use({ remapCoverage: () => ({}) }))).rejects.toThrow(/provider did not map direct source/)
  })

  it('admits a source-only Node fixture with real V8 counts and rejects a packed claim', async () => {
    const repoRoot = scratchCheckout()
    const driver = 'scripts/m2/cross-process.mjs'
    const counts = {
      checks: Array.from({ length: 19 }, (_, index) => ({ name: `fixture-${index}`, ok: true })),
      processes: ['seed', 'verify', 'crash', 'verify-uncertain', 'stop-then-crash', 'verify-stopped', 'try-open', 'hold-lock', 'try-open'].map((mode, index) => ({
        mode, pid: index + 10, exitCode: [2, 4].includes(index) ? process.platform === 'win32' ? 9 : null : 0,
        signal: [2, 4].includes(index) && process.platform !== 'win32' ? 'SIGKILL' : null,
      })),
    }
    write(repoRoot, driver, [
      "import { mkdirSync, writeFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      'const out = process.env.M2_COVERAGE_EVIDENCE',
      'mkdirSync(out)',
      `writeFileSync(join(out, 'summary.json'), ${JSON.stringify(JSON.stringify(counts))})`,
    ].join('\n'))
    const target = coverageTarget(repoRoot)
    const directory = join(workspace('evidence-source-only-'), 'result')
    const manifest = await collectNodeSubprocess({ repoRoot, directory, files: [driver], scenario: 'm2-cross-process', target })
    expect(manifest.candidate).toBeNull()
    expect(existsSync(join(directory, 'candidate.tgz'))).toBe(false)
    expect(Object.keys(manifest.evidence)).toEqual(['coverage-final.json', 'runtime/summary.json', 'execution.log'])
    const filename = join(directory, LAYER_MANIFEST)
    const admit = (candidate: string | null) => {
      writeFileSync(filename, JSON.stringify({ ...manifest, candidate }))
      return admitLayer({ directory, expected: fileDigest(filename), repoRoot, target, files: [driver], candidate: null })
    }
    const admitted = await admit(null)
    expect(admitted).toMatchObject({ lane: 'm2-cross-process', runtime: true, provenance: { candidate: null } })
    expect(Object.values(admitted.report.get(driver).s).some(n => Number(n) > 0)).toBe(true)
    await expect(admit('0'.repeat(64))).rejects.toThrow(/source-only subprocess cannot attest/)
  })

  /** Build a synthetic packed lane whose driver emits one direct V8 snapshot. */
  function collectCheckout(options: { digestFault?: boolean, dropRaw?: boolean } = {}): { scratch: string, target: object, directory: string } {
    const { digestFault = false, dropRaw = false } = options
    const realRoot = realpathSync(process.cwd())
    const scratch = join(workspace('evidence-collect-'), 'repo')
    mkdirSync(join(scratch, 'scripts', 'e2e'), { recursive: true })
    for (const name of [browser, sessionLog, 'scripts/e2e/cdp.mjs']) copyFileSync(join(realRoot, name), join(scratch, name))
    const digest = digestFault
      ? JSON.stringify('0'.repeat(64))
      : "createHash('sha256').update(readFileSync(tarball)).digest('hex')"
    const lines = [
      "import { createHash } from 'node:crypto'",
      "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      "import { gzipSync } from 'node:zlib'",
      "const browser = await import(new URL('./browser.mjs', import.meta.url).href)",
      "const log = await import(new URL('./session-log.mjs', import.meta.url).href)",
      "console.log(JSON.stringify([browser.escapeForPgrep('a.b'), log.turnBoundary([], null)]))",
      'const out = process.env.DSH_FUSION_E2E_EVIDENCE',
      'mkdirSync(out, { recursive: true })',
      "const tarball = join(out, 'candidate.tgz')",
      'writeFileSync(tarball, gzipSync(Buffer.alloc(1024)))',
      'const digest = ' + digest,
      "writeFileSync(join(out, 'checks.json'), JSON.stringify({ checks: 46, failures: [], packed: { file: tarball, sha256: digest } }))",
      "writeFileSync(join(out, 'browser-run.json'), JSON.stringify({ ok: true }))",
      '//# sourceMappingURL=synthetic.js.map',
    ]
    if (dropRaw) lines.push("const { stopCoverage } = await import('node:v8')", 'stopCoverage()')
    write(scratch, 'scripts/e2e/m7-web.mjs', lines.join('\n'))
    const target = {
      revision: null, program: 'synthetic',
      identity: {
        transformationContract: {
          provider: 'unknown', tool: 'unknown', providerVersion: 'missing', transformation: 'vite-ts-instrument',
          sourceMaps: false, includeUnloadedFiles: false, mappingContract: 'vite-ts-instrument/source-map',
        },
      },
      dsh: '0.3.0-rc.4',
    }
    mkdirSync(join(scratch, 'evidence'))
    return { scratch, target, directory: join(scratch, 'evidence', 'stop') }
  }

  it('collects one direct subprocess lane whose launcher PID owns the only admitted snapshot', async () => {
    const { scratch, target, directory } = collectCheckout()
    const manifest = await collectNodeSubprocess({ repoRoot: scratch, directory, files: [browser, sessionLog], scenario: 'm7-stop', target })
    expect(manifest).toMatchObject({
      schemaVersion: 1, layer: 'node-subprocess', scenario: 'm7-stop', collector: 'node-v8/direct-js/vitest-ast/v1',
      root: scratch, candidate: manifest.evidence['candidate.tgz'],
    })
    expect(manifest.execution).toMatchObject({ exitCode: 0, checks: 46, cleanup: 'PASS', parentPid: process.pid })
    expect(manifest.execution.pid).toBeGreaterThan(0)
    expect(manifest.raw).toHaveLength(1)
    expect(manifest.raw[0]!.pid).toBe(manifest.execution.pid)
    expect(Object.keys(manifest.evidence)).toEqual(['coverage-final.json', 'candidate.tgz', 'runtime/checks.json', 'runtime/browser-run.json', 'execution.log'])
    expect(manifest.limitations).toHaveLength(2)
    const reconverted = await convertDirectNodeReport({
      directory, raw: { name: manifest.raw[0]!.name }, files: [browser, sessionLog, 'scripts/e2e/m7-web.mjs'],
      root: scratch, repoRoot: scratch, platform: process.platform,
    })
    expect(Object.keys(reconverted)).toEqual([browser, sessionLog])
  })

  it('refuses a lane whose launcher owns no direct V8 report', async () => {
    const { scratch, target, directory } = collectCheckout({ dropRaw: true })
    await expect(collectNodeSubprocess({ repoRoot: scratch, directory, files: [browser, sessionLog], scenario: 'm7-stop', target }))
      .rejects.toThrow(/expected one direct subprocess V8 report/)
  })

  it('refuses a packed candidate whose recorded digest disagrees with the collected artifact', async () => {
    const { scratch, target, directory } = collectCheckout({ digestFault: true })
    await expect(collectNodeSubprocess({ repoRoot: scratch, directory, files: [browser, sessionLog], scenario: 'm7-stop', target }))
      .rejects.toThrow(/candidate artifact digest mismatch/)
  })

})

describe('federated evidence set evaluation', () => {
  const repoRoot = realpathSync(process.cwd())

  it('dispatches Pilot and successful publication with the correct output and exit status', async () => {
    const work = workspace('evidence-cli-success-')
    const pilotDir = join(work, 'pilot')
    const indexPath = join(work, 'inputs.json')
    const tarball = join(work, 'candidate.tgz')
    const output = join(work, 'published')
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      const summary = { [browser]: { statements: { covered: 1 } }, [sessionLog]: { statements: { covered: 2 } } }
      const proof = { eligibility: 'PILOT_ONLY', matchedCoverage: pilotCoverage(summary) }
      const pilot = vi.fn(async () => proof)
      expect(await main(['pilot', pilotDir], { pilot })).toBe(0)
      expect(pilot).toHaveBeenCalledExactlyOnceWith(pilotDir)
      expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toEqual({ ...proof, matchedCoverage: summary })

      // Test CLI dispatch and publication in isolation. Admission of real input
      // evidence is exercised separately and this directory is discarded.
      const evaluation = {
        manifest: { verdict: 'PASS', eligibility: 'ELIGIBLE' }, coverage: {}, summary: {}, changed: {},
        history: { verdict: 'PASS', coverageGate: { recorded: {} }, coverage: { unverified: [] } },
      }
      const evaluate = vi.fn(async () => evaluation)
      expect(await main(['build', indexPath, tarball, output], { evaluate })).toBe(0)
      expect(await main(['verify', indexPath, tarball, output], { evaluate })).toBe(0)
      expect(evaluate).toHaveBeenNthCalledWith(1, { indexPath, tarball })
      expect(evaluate).toHaveBeenNthCalledWith(2, { indexPath, tarball })
      expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ verdict: 'PASS', evidenceSetId: expect.stringMatching(/^[a-f0-9]{64}$/) })
    } finally {
      log.mockRestore()
    }
  })

  it('evaluates one sealed evidence set against the accepted baseline and dispatches inspect, build and verify', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const printed = () => JSON.parse(String(log.mock.calls.at(-1)![0]))
    // Seal and admit against an isolated snapshot of the committed tree: the
    // shared working tree changes under other agents, and a harness identity
    // that moves between seal and admission is not this test's subject.
    const snapshotWork = workspace('evidence-snapshot-')
    const snapshot = join(snapshotWork, 'repo')
    execFileSync('git', ['clone', '-q', '--no-hardlinks', repoRoot, snapshot], { stdio: 'ignore' })
    makeLink(join(repoRoot, 'node_modules'), join(snapshot, 'node_modules'))
    writeFileSync(join(snapshot, '.gitignore'), readFileSync(join(snapshot, '.gitignore'), 'utf8').replace(/\s*$/, '\n') + 'node_modules\n')
    cpSync(join(repoRoot, 'scripts/coverage/policies'), join(snapshot, 'scripts/coverage/policies'), { recursive: true })
    cpSync(join(repoRoot, 'scripts/coverage/scope.manifest.json'), join(snapshot, 'scripts/coverage/scope.manifest.json'))
    const work = workspace('evidence-set-')
    const target = coverageTarget(snapshot)
    const manifest = loadManifest(join(snapshot, 'scripts/coverage/scope.manifest.json'))
    const files = resolveScope({ manifest, repoRoot: snapshot }).domains.flatMap(domain => domain.included)
    const inventory = await generateInventory(snapshot)
    const reportDir = relative(snapshot, join(work, 'layer'))
    const sealed = sealVitestLayer(snapshot, reportDir, inventory)
    writeVitestLayerManifest(snapshot, reportDir, sealed, target)
    const layerDirectory = join(work, 'layer')
    const tarball = join(work, 'candidate.tgz')
    writeFileSync(tarball, gzipSync(Buffer.alloc(1024)))
    const candidate = artifactIdentity(tarball)
    const indexPath = join(work, 'input-index.json')
    writeFileSync(indexPath, JSON.stringify({
      candidateSha256: candidate.compressedSha256,
      inputs: [{ directory: layerDirectory, sha256: fileDigest(join(layerDirectory, LAYER_MANIFEST)) }],
    }))
    try {
      expect(sealed.status).toBe('sealed')
      expect(files).toHaveLength(Object.keys(inventory).length)
      expect(await main(['inspect', indexPath, tarball], { repoRoot: snapshot })).toBe(1)
      const inspected = printed()
      expect(inspected).toMatchObject({
        schemaVersion: 1, kind: 'federated-formal-evidence', eligibility: 'INCOMPLETE',
        candidate: { compressedSha256: candidate.compressedSha256 },
        gates: { inputExecution: 'PASS', evidenceIntegrity: 'PASS', sourceIdentity: 'PASS', matrix: 'INCOMPLETE' },
        historical: { verdict: 'REGRESSION-FAIL' },
      }, JSON.stringify(inspected.historical))
      expect(inspected).toHaveProperty('changedCode.incremental')

      const output = join(work, 'published')
      await expect(main(['build', indexPath, tarball, output], { repoRoot: snapshot })).rejects.toThrow(/required execution matrix is incomplete/)
      expect(existsSync(output)).toBe(false)
      await expect(main(['verify', indexPath, tarball, output], { repoRoot: snapshot })).rejects.toThrow(/ENOENT/)
      expect(existsSync(output)).toBe(false)
    } finally {
      log.mockRestore()
    }
  }, 180_000)
})
