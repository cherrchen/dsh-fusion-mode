import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  collectNodeSubprocess, convertDirectNodeReport, fileDigest, nodeEvidenceFiles, readJson, verifyRawDocuments, verifyScenario, writeJson,
} from '../../scripts/coverage/layers/node-subprocess.mjs'
import { createRegistry, mergeIntoRegistry, normalizeLayerReport, withCoverageProvider } from '../../scripts/coverage/canonical-registry.mjs'
import { loadManifest, resolveScope } from '../../scripts/coverage/scope.mjs'

describe('Node coverage execution-layer evidence', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'fusion-coverage-subprocess-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('keeps real raw coverage from failed drivers isolated and leaves both runs unsealed', async () => {
    const entryDir = join(root, 'scripts', 'e2e')
    mkdirSync(entryDir, { recursive: true })
    writeFileSync(join(entryDir, 'm7-web.mjs'), [
      'console.log(JSON.stringify({ pid: process.pid, scenario: process.env.M7_SCENARIO, raw: process.env.NODE_V8_COVERAGE }))',
      'process.exitCode = 7',
    ].join('\n'))
    const directories = ['one', 'two'].map(lane => join(root, lane))
    const inputs = { repoRoot: root, files: [], scenario: 'm7-stop', target: {} }
    await Promise.all(directories.map(async directory => {
      await expect(collectNodeSubprocess({ ...inputs, directory })).rejects.toThrow(/"exitCode":7/)
      const run = readJson(join(directory, 'execution.log'))
      expect(run).toMatchObject({ scenario: 'stop', raw: join(directory, 'raw') })
      const names = readdirSync(run.raw)
      expect(names).toEqual([expect.stringMatching(new RegExp('^coverage-' + run.pid + '-'))])
      const evidence = names.map(name => ({ name, pid: run.pid, sha256: fileDigest(join(run.raw, name)) }))
      expect(verifyRawDocuments(directory, evidence)).toEqual(evidence)
      expect(existsSync(join(directory, 'layer-manifest.json'))).toBe(false)
      expect(existsSync(join(directory, 'coverage-final.json'))).toBe(false)
      writeFileSync(join(run.raw, names[0]!), '{}')
      expect(() => verifyRawDocuments(directory, evidence)).toThrow(/digest mismatch/)
      writeFileSync(join(run.raw, 'unexpected.json'), '{}')
      expect(() => verifyRawDocuments(directory, evidence)).toThrow(/unexpected V8 evidence file/)
    }))
    expect(new Set(directories.map(directory => readJson(join(directory, 'execution.log')).pid)).size).toBe(2)
  })

  it('reconverts actual V8 counts against the unloaded provider inventory without losing zero-hit objects', async () => {
    const repoRoot = realpathSync(process.cwd())
    const raw = join(root, 'raw')
    mkdirSync(raw)
    const [browser, log] = ['scripts/e2e/browser.mjs', 'scripts/e2e/session-log.mjs'] as const
    const files: string[] = [browser, log]
    const script = [
      'const browser = await import(' + JSON.stringify(pathToFileURL(join(repoRoot, browser)).href) + ')',
      'const log = await import(' + JSON.stringify(pathToFileURL(join(repoRoot, log)).href) + ')',
      'console.log(JSON.stringify([browser.escapeForPgrep("a.b"), log.turnBoundary([], null)]))',
    ].join('\n')
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, NODE_V8_COVERAGE: raw },
      encoding: 'utf8',
    })
    expect(run.status, run.stderr).toBe(0)
    expect(JSON.parse(run.stdout)).toEqual(['a\\.b', { enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] }])
    const names = readdirSync(raw)
    expect(names).toHaveLength(1)
    const name = names[0]!
    const options = { directory: root, raw: { name }, files, root: repoRoot, repoRoot, platform: process.platform }
    const normalized = await convertDirectNodeReport(options)
    expect(Object.keys(normalized)).toEqual(files)

    const scope = resolveScope({ manifest: loadManifest(), repoRoot })
    const otherFiles = scope.domains.flatMap(domain => domain.included)
      .filter((file: string) => !files.includes(file)).map((file: string) => join(repoRoot, file))
    const inventory = await withCoverageProvider(repoRoot, async provider =>
      JSON.parse(JSON.stringify((await provider.getCoverageMapForUncoveredFiles(otherFiles)).toJSON())))
    const registry = createRegistry({ inventory, files, repoRoot, mappingContract: 'vite-ts-instrument/source-map' })
    const report = normalizeLayerReport(normalized, { files, root: repoRoot, platform: process.platform })
    const merged = mergeIntoRegistry(registry, [{ report, complete: true }])
    for (const file of files) {
      const lineCounts = Object.values(merged[file].s)
      expect(lineCounts).toContain(0)
      expect(lineCounts.some(count => Number(count) > 0)).toBe(true)
    }

    const rawFile = join(raw, name)
    const snapshot = readJson(rawFile)
    const entry = snapshot.result.find(script => script.url === pathToFileURL(join(repoRoot, log)).href)
    expect(entry).toBeDefined()
    writeFileSync(rawFile, JSON.stringify({ result: [...snapshot.result, entry] }))
    await expect(convertDirectNodeReport(options)).rejects.toThrow(/duplicate script/)
    writeFileSync(rawFile, JSON.stringify({ result: [{ ...entry, functions: [] }] }))
    await expect(convertDirectNodeReport(options)).rejects.toThrow(/no function ranges/)
    writeFileSync(rawFile, JSON.stringify({ result: [entry] }))
    await expect(convertDirectNodeReport(options)).rejects.toThrow(/no in-scope direct scripts/)
  })

  it('requires healthy lifecycle and all bounded sandbox checks at admission', () => {
    const runtime = join(root, 'runtime')
    mkdirSync(runtime)
    const checksPath = join(runtime, 'checks.json')
    const browserPath = join(runtime, 'browser-run.json')
    const capturePath = join(runtime, 'capture.jsonl')
    const driverPath = join(runtime, 'sandbox-driver.json')
    const checks = { checks: 46, failures: [] }
    const markerStates = {
      outsideBeforeApproval: 'M6S-OUTSIDE-ORIGINAL\n',
      outsideAfterBeforeApproval: 'M6S-OUTSIDE-AFTER-ORIGINAL\n',
      outsideAfterApproval: 'M6S-APPROVED-ONCE\n',
      outsideAfterFinal: 'M6S-OUTSIDE-AFTER-ORIGINAL\n',
    }
    writeJson(checksPath, checks)
    writeJson(browserPath, { ok: true })
    writeJson(driverPath, markerStates)
    writeFileSync(capturePath, JSON.stringify({ text: '"enforcement": "partial"' }) + '\n')
    expect(verifyScenario(root, 'm7-stop', 'linux')).toEqual(checks)
    expect(nodeEvidenceFiles('m7-stop')).not.toContain('runtime/capture.jsonl')
    expect(nodeEvidenceFiles('m6-sandbox')).toContain('runtime/capture.jsonl')
    expect(verifyScenario(root, 'm6-sandbox', 'win32')).toEqual(checks)
    expect(() => verifyScenario(root, 'm6-sandbox', 'linux')).toThrow(/enforcement proof/)
    writeFileSync(capturePath, JSON.stringify({ text: '"enforcement": "full"' }) + '\n')
    expect(verifyScenario(root, 'm6-sandbox', 'linux')).toEqual(checks)

    for (const marker of Object.keys(markerStates)) {
      writeFileSync(driverPath, JSON.stringify({ ...markerStates, [marker]: 'unexpected' }))
      expect(() => verifyScenario(root, 'm6-sandbox', 'linux')).toThrow(/enforcement proof/)
    }
    writeFileSync(driverPath, JSON.stringify(markerStates))
    writeFileSync(checksPath, JSON.stringify({ ...checks, failures: ['oracle failure'] }))
    expect(() => verifyScenario(root, 'm6-sandbox', 'linux')).toThrow(/assertions or cleanup failed/)
    writeFileSync(checksPath, JSON.stringify({ ...checks, checks: 0 }))
    expect(() => verifyScenario(root, 'm6-sandbox', 'linux')).toThrow(/assertions or cleanup failed/)
    writeFileSync(checksPath, JSON.stringify(checks))
    writeFileSync(browserPath, JSON.stringify({ ok: false }))
    expect(() => verifyScenario(root, 'm6-sandbox', 'linux')).toThrow(/assertions or cleanup failed/)
    expect(() => writeJson(checksPath, {})).toThrow(/EEXIST/)
    expect(JSON.parse(readFileSync(checksPath, 'utf8'))).toEqual(checks)
  })

  it('requires the complete passing M3 lock scenario matrix at admission', () => {
    const runtime = join(root, 'runtime')
    mkdirSync(runtime)
    const file = join(runtime, 'summary.json')
    const scenarios = [
      'concurrent startup', 'unreadable lock record', 'stale main lock', 'wrong owner release', 'SIGKILL recovery',
      'normal release', 'stale takeover marker', 'active takeover marker', 'crash during takeover cleanup', 'absent main lock with takeover marker',
    ]
    const valid = {
      total: 41,
      failures: 0,
      passed: 41,
      checks: Array.from({ length: 41 }, (_, index) => ({ name: `m3-${index}`, ok: true })),
      scenarios,
    }
    const write = (summary: unknown) => writeFileSync(file, JSON.stringify(summary))
    write(valid)
    expect(verifyScenario(root, 'm3-lock', 'darwin')).toEqual({ checks: 41 })
    expect(nodeEvidenceFiles('m3-lock')).toEqual(['coverage-final.json', 'runtime/summary.json', 'execution.log'])

    const mutations = [
      { ...valid, total: 42 },
      { ...valid, failures: 1 },
      { ...valid, passed: 40 },
      { ...valid, checks: valid.checks.slice(1) },
      { ...valid, checks: valid.checks.map((check, index) => index === 0 ? { ...check, ok: false } : check) },
      { ...valid, scenarios: scenarios.slice(1) },
    ]
    for (const mutation of mutations) {
      write(mutation)
      expect(() => verifyScenario(root, 'm3-lock', 'darwin')).toThrow(/m3 lock assertions or scenario evidence failed/)
    }
  })

  it('requires distinct observed phase completions and native crash evidence for M2', () => {
    const runtime = join(root, 'runtime')
    mkdirSync(runtime)
    const file = join(runtime, 'summary.json')
    const checks = Array.from({ length: 19 }, (_, index) => ({ name: `fixture-${index}`, ok: true }))
    const modes = ['seed', 'verify', 'crash', 'verify-uncertain', 'stop-then-crash', 'verify-stopped', 'try-open', 'hold-lock', 'try-open']
    function summary(platform: string) {
      return { checks, processes: modes.map((mode, index) => {
        const crashed = mode === 'crash' || mode === 'stop-then-crash'
        return { mode, pid: index + 200, exitCode: crashed ? platform === 'win32' ? 1 : null : 0, signal: crashed && platform !== 'win32' ? 'SIGKILL' : null }
      }) }
    }
    for (const platform of ['darwin', 'win32']) {
      const good = summary(platform)
      writeFileSync(file, JSON.stringify(good))
      expect(verifyScenario(root, 'm2-cross-process', platform)).toEqual({ checks: 19 })
      good.processes[2] = { ...good.processes[2]!, exitCode: 0, signal: null }
      writeFileSync(file, JSON.stringify(good))
      expect(() => verifyScenario(root, 'm2-cross-process', platform)).toThrow(/process evidence/)
    }
    const duplicated = summary('darwin')
    duplicated.processes[1]!.pid = duplicated.processes[0]!.pid
    writeFileSync(file, JSON.stringify(duplicated))
    expect(() => verifyScenario(root, 'm2-cross-process', 'darwin')).toThrow(/process evidence/)
  })
})
