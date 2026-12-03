#!/usr/bin/env node
/**
 * FC-03 layered collection experiment: real Chromium precise coverage.
 *
 * The experiment launches the real system Chrome headless through the owned
 * ManagedBrowser, waits for a real page to execute, records coverage with
 * Profiler.enable / startPreciseCoverage / takePreciseCoverage /
 * stopPreciseCoverage / disable, and converts the CDP result:
 *
 *   - a plain page script covers one branch and leaves the other unexecuted;
 *   - a TypeScript sample compiled at experiment time with the repository's
 *     TypeScript dependency is mapped back through its real Source Map v3, so
 *     the executed and unexecuted TypeScript lines are distinguished and the
 *     bundle line numbers are never reported as TypeScript line numbers;
 *   - a generated bundle without a source map is recorded as generated-bundle
 *     evidence and kept out of the source coverage domain.
 *
 * Every owned resource is released: the CDP session, the managed browser
 * (whose disposal report is the authoritative CleanupOutcome), the local HTTP
 * server and every temporary directory. A blocked environment is recorded with
 * the exact error and reported as BLOCKED, never as a positive result.
 *
 * Usage: node scripts/coverage/experiments/chromium-coverage.mjs
 *
 * @module scripts/coverage/experiments/chromium-coverage
 */

import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { CleanupOutcome, summarizeCleanupReport, withManagedBrowser } from '../../e2e/browser.mjs'
import { GENERATED_BUNDLE_MAPPING_CONTRACT } from '../layers/contract.mjs'
import { convertChromiumPreciseCoverage } from '../layers/chromium-cdp.mjs'
import { parseSourceMap } from '../layers/source-map.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const FIXTURES = 'scripts/coverage/experiments/fixtures/browser'
const BRANCH_FILE = FIXTURES + '/branch.js'
const BUNDLE_FILE = FIXTURES + '/bundle.js'
const SAMPLE_TS = FIXTURES + '/sample.ts'
const COMPILED_FILE = FIXTURES + '/sample.compiled.js'
const EVIDENCE_DIR = join(REPO_ROOT, 'evidence', 'm8-a-foundation-closure', 'fc-03', 'chromium')

const checks = []
const temporary = []

function check(name, passed, observed, expected) {
  checks.push({ name, pass: passed === true, observed, expected })
  return passed === true
}

function lineOf(source, token) {
  const index = source.indexOf(token)
  if (index === -1) throw new Error('token not found: ' + token)
  return source.slice(0, index).split('\n').length
}

function entryStateAt(entry, line) {
  const entries = Object.entries(entry.statementMap)
  const covers = entries
    .filter(([, location]) => location.start.line <= line && line <= (location.end.column === 0 ? location.end.line - 1 : location.end.line))
    .map(([id]) => entry.s[id] ?? 0)
  return { covers, covered: covers.some(count => count > 0) }
}

/** Compile the committed TypeScript sample with the repository TypeScript dependency. */
function compileSample() {
  const source = readFileSync(join(REPO_ROOT, SAMPLE_TS), 'utf8')
  const result = ts.transpileModule(source, {
    fileName: 'sample.ts',
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, sourceMap: true, inlineSources: true },
  })
  const output = (result.outputText ?? '').replace(/\n\/\/# sourceMappingURL=.*\n?/u, '\n')
  const mapText = result.sourceMapText ?? ''
  return { source, output, mapText, map: parseSourceMap(mapText) }
}

/** Build the temporary static site and serve it from a loopback HTTP server. */
function serveSite(compiled) {
  const serveDir = mkdtempSync(join(tmpdir(), 'fc03-chromium-'))
  temporary.push(serveDir)
  for (const file of [BRANCH_FILE, BUNDLE_FILE]) {
    writeFileSync(join(serveDir, file.split('/').pop()), readFileSync(join(REPO_ROOT, file)))
  }
  writeFileSync(join(serveDir, 'sample.compiled.js'), compiled.output + '\n//# sourceMappingURL=sample.compiled.js.map\n')
  writeFileSync(join(serveDir, 'sample.compiled.js.map'), compiled.mapText)
  writeFileSync(join(serveDir, 'index.html'), readFileSync(join(REPO_ROOT, FIXTURES, 'index.html')))
  const server = createServer((request, response) => {
    let pathname = '/'
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
    } catch {
      response.statusCode = 400
      response.end('bad request')
      return
    }
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\//u, '')
    if (relative.includes('..')) {
      response.statusCode = 403
      response.end('forbidden')
      return
    }
    const absolute = join(serveDir, relative)
    if (!existsSync(absolute)) {
      response.statusCode = 404
      response.end('not found')
      return
    }
    const type = absolute.endsWith('.html') ? 'text/html; charset=utf-8' : absolute.endsWith('.map') ? 'application/json' : 'text/javascript; charset=utf-8'
    response.setHeader('content-type', type)
    response.end(readFileSync(absolute))
  })
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      resolve({ server, serveDir, url: 'http://127.0.0.1:' + String(port) + '/index.html', port })
    })
  })
}

/** Close one HTTP server and report whether it closed. */
async function closeServer(server) {
  return await new Promise(resolve => {
    try {
      server.close(() => resolve(true))
    } catch {
      resolve(false)
    }
  })
}

/** Path component of one script URL, or null for a non-URL script. */
function scriptPathname(url) {
  if (typeof url !== 'string' || url.length === 0) return null
  try {
    return new URL(url).pathname
  } catch {
    return null
  }
}

/** Classify one served script path. */
function scriptKind(pathname) {
  if (pathname === null) return null
  if (pathname.endsWith('/branch.js')) return 'plain'
  if (pathname.endsWith('/bundle.js')) return 'generated'
  if (pathname.endsWith('/sample.compiled.js')) return 'mapped'
  return null
}

/** Record the real coverage of one page execution. */
async function collectBrowserCoverage(browser, pageUrl) {
  const session = await browser.connectPage({ timeoutMs: 30000 })
  try {
    await session.send('Page.enable')
    await session.send('Debugger.enable')
    await session.send('Profiler.enable')
    await session.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
    await session.send('Page.navigate', { url: pageUrl })
    await session.waitFor("document.readyState === 'complete' && globalThis.__fc03Ready === true && globalThis.__fc03PlainResult !== undefined && globalThis.__fc03SampleResult !== undefined && globalThis.__fc03Bundle !== undefined", 'the experiment page to execute', 30000)
    const pageState = await session.evaluate('({ plain: globalThis.__fc03PlainResult, sample: globalThis.__fc03SampleResult, bundle: globalThis.__fc03Bundle })')
    const coverage = await session.send('Profiler.takePreciseCoverage')
    await session.send('Profiler.stopPreciseCoverage')
    await session.send('Profiler.disable')
    const version = await session.send('Browser.getVersion')
    const scriptSources = new Map()
    for (const script of coverage.result) {
      const kind = scriptKind(scriptPathname(script.url))
      if (kind === null) continue
      const source = await session.send('Debugger.getScriptSource', { scriptId: script.scriptId })
      scriptSources.set(String(script.scriptId), source.scriptSource)
    }
    return {
      pageState,
      coverage,
      chromeVersion: typeof version.product === 'string' ? version.product : null,
      protocolVersion: typeof version.protocolVersion === 'string' ? version.protocolVersion : null,
      scriptSources,
    }
  } finally {
    session.close('experiment finished')
  }
}

/** Remove every owned temporary directory and report whether cleanup is proven. */
function cleanUpTemporary() {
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
  return errors
}

/** Run the experiment; returns `{ status, evidence }`. */
async function run() {
  const compiled = compileSample()
  const site = await serveSite(compiled)
  let browserReport = null
  let collected = null
  let browserError = null
  try {
    const outcome = await withManagedBrowser({ label: 'fc03-chromium', timeoutMs: 30000 }, async browser => {
      return await collectBrowserCoverage(browser, site.url)
    })
    collected = outcome.result
    browserReport = outcome.report
  } catch (error) {
    browserError = error
    browserReport = error?.browserCleanup ?? null
  }
  const serverClosed = await closeServer(site.server)
  const temporaryErrors = cleanUpTemporary()
  const cleanupErrors = [...temporaryErrors]
  let cleanupOutcome = CleanupOutcome.VERIFIED_CLEAN
  if (browserReport === null) cleanupOutcome = CleanupOutcome.UNVERIFIABLE
  else if (browserReport.outcome !== CleanupOutcome.VERIFIED_CLEAN) cleanupOutcome = browserReport.outcome
  else if (!serverClosed) cleanupOutcome = CleanupOutcome.RESIDUAL
  else if (cleanupErrors.length > 0) cleanupOutcome = CleanupOutcome.CLEANUP_ERROR
  if (browserError !== null) {
    return {
      status: 'BLOCKED',
      evidence: {
        experiment: 'fc-03-chromium-coverage',
        status: 'BLOCKED',
        generatedAt: new Date().toISOString(),
        blockingError: String(browserError instanceof Error ? browserError.stack ?? browserError.message : browserError),
        browserCleanup: browserReport === null ? null : summarizeCleanupReport(browserReport),
        cleanup: { outcome: cleanupOutcome, serverClosed, errors: cleanupErrors },
        checks,
      },
    }
  }
  const branchSource = readFileSync(join(REPO_ROOT, BRANCH_FILE), 'utf8')
  const bundleSource = readFileSync(join(REPO_ROOT, BUNDLE_FILE), 'utf8')
  const sampleSource = compiled.source
  const generatedSet = new Set()
  const sourceMaps = new Map()
  let mappedScriptId = null
  for (const script of collected.coverage.result) {
    const kind = scriptKind(scriptPathname(script.url))
    if (kind === 'generated') generatedSet.add(String(script.scriptId))
    if (kind === 'mapped') {
      mappedScriptId = String(script.scriptId)
      sourceMaps.set(mappedScriptId, { map: compiled.map, mapPath: join(site.serveDir, 'sample.compiled.js.map'), resolveSource: () => SAMPLE_TS })
    }
  }
  const converted = convertChromiumPreciseCoverage({
    coverage: collected.coverage,
    scriptSources: collected.scriptSources,
    resolveScriptPath: url => {
      const kind = scriptKind(scriptPathname(url))
      if (kind === 'plain') return { file: BRANCH_FILE, absolutePath: join(REPO_ROOT, BRANCH_FILE) }
      if (kind === 'generated') return { file: BUNDLE_FILE, absolutePath: join(REPO_ROOT, BUNDLE_FILE) }
      if (kind === 'mapped') return { file: COMPILED_FILE, absolutePath: join(site.serveDir, 'sample.compiled.js') }
      return null
    },
    sourceMaps,
    generatedScripts: generatedSet,
    repoRoot: REPO_ROOT,
    chromeVersion: collected.chromeVersion,
  })
  const canonicalKeys = Object.keys(converted.coverage).sort()
  const generatedKeys = Object.keys(converted.generatedCoverage).sort()
  check('real Chrome executed the experiment page', collected.pageState?.plain === 'positive' && collected.pageState?.sample === 'positive' && collected.pageState?.bundle === 'taken', collected.pageState, { plain: 'positive', sample: 'positive', bundle: 'taken' })
  check('Profiler.takePreciseCoverage returned real scripts', collected.coverage.result.length > 0, collected.coverage.result.length, 'more than zero scripts')
  check('CDP coverage conversion reports no error', converted.ok === true, converted.errors, [])
  check('source coverage contains exactly the two source scripts', canonicalKeys.join(',') === [BRANCH_FILE, SAMPLE_TS].sort().join(','), canonicalKeys, [BRANCH_FILE, SAMPLE_TS].sort())
  check('generated bundle coverage is kept apart from source coverage', generatedKeys.includes(BUNDLE_FILE) && generatedKeys.includes(COMPILED_FILE), generatedKeys, [BUNDLE_FILE, COMPILED_FILE])
  const bundleGenerated = converted.generated.find(entry => entry.file === BUNDLE_FILE)
  check('the generated bundle records its generated-bundle contract', bundleGenerated?.contract === GENERATED_BUNDLE_MAPPING_CONTRACT, bundleGenerated?.contract ?? null, GENERATED_BUNDLE_MAPPING_CONTRACT)
  const mappedGenerated = converted.generated.find(entry => entry.file === COMPILED_FILE)
  check('the source-mapped script records its original source file', Array.isArray(mappedGenerated?.mappedTo) && mappedGenerated.mappedTo.includes(SAMPLE_TS), mappedGenerated?.mappedTo ?? null, [SAMPLE_TS])
  check('source coverage never uses a bundle line number', !canonicalKeys.includes(COMPILED_FILE) && !canonicalKeys.some(key => key.endsWith('.compiled.js')), canonicalKeys, 'no generated script key in source coverage')
  const plainEntry = converted.coverage[BRANCH_FILE]
  const plainPositive = entryStateAt(plainEntry, lineOf(branchSource, "globalThis.__fc03Plain = 'positive'"))
  const plainNegative = entryStateAt(plainEntry, lineOf(branchSource, "globalThis.__fc03Plain = 'non-positive'"))
  check('plain script: the executed branch is covered', plainPositive.covered === true, plainPositive, 'a covered statement')
  check('plain script: the unexecuted branch stays uncovered', plainNegative.covers.length > 0 && plainNegative.covers.every(count => count === 0), plainNegative, 'zero-count statements')
  const tsEntry = converted.coverage[SAMPLE_TS]
  const tsPositive = entryStateAt(tsEntry, lineOf(sampleSource, "return 'positive'"))
  const tsNegative = entryStateAt(tsEntry, lineOf(sampleSource, "return 'non-positive'"))
  check('TypeScript sample: the executed source line is covered', tsPositive.covered === true, tsPositive, 'a covered statement')
  check('TypeScript sample: the unexecuted source line stays uncovered', tsNegative.covers.length > 0 && tsNegative.covers.every(count => count === 0), tsNegative, 'zero-count statements')
  const bundleEntry = converted.generatedCoverage[BUNDLE_FILE]
  const bundleTaken = entryStateAt(bundleEntry, lineOf(bundleSource, "globalThis.__fc03Bundle = 'taken'"))
  const bundleUntaken = entryStateAt(bundleEntry, lineOf(bundleSource, "globalThis.__fc03Bundle = 'not-taken'"))
  check('generated bundle evidence distinguishes taken and untaken paths', bundleTaken.covered === true && bundleUntaken.covers.length > 0 && bundleUntaken.covers.every(count => count === 0), { taken: bundleTaken, untaken: bundleUntaken }, 'taken covered, untaken zero')
  check('the real Chrome product version is recorded', typeof collected.chromeVersion === 'string' && collected.chromeVersion.includes('Chrome/'), collected.chromeVersion, 'Chrome/<version>')
  check('every owned resource was released', cleanupOutcome === CleanupOutcome.VERIFIED_CLEAN && browserReport?.outcome === CleanupOutcome.VERIFIED_CLEAN && serverClosed === true, { outcome: cleanupOutcome, browser: browserReport?.outcome ?? null, serverClosed, errors: cleanupErrors }, CleanupOutcome.VERIFIED_CLEAN)
  const passed = checks.every(entry => entry.pass)
  return {
    status: passed ? 'PASS' : 'FAIL',
    evidence: {
      experiment: 'fc-03-chromium-coverage',
      status: passed ? 'PASS' : 'FAIL',
      generatedAt: new Date().toISOString(),
      environment: { node: process.version, platform: process.platform + '-' + process.arch, chrome: collected.chromeVersion, protocol: collected.protocolVersion },
      page: { url: site.url, state: collected.pageState },
      cdp: { scripts: collected.coverage.result.length, profilerMethods: ['Profiler.enable', 'Profiler.startPreciseCoverage', 'Profiler.takePreciseCoverage', 'Profiler.stopPreciseCoverage', 'Profiler.disable'] },
      converted: {
        canonicalFiles: converted.files,
        generated: converted.generated,
        scripts: converted.scripts,
        unmappable: converted.unmappable,
        skippedCount: converted.skipped.length,
      },
      cleanup: {
        outcome: cleanupOutcome,
        browser: browserReport === null ? null : summarizeCleanupReport(browserReport),
        browserOutcome: browserReport?.outcome ?? null,
        serverClosed,
        temporaryErrors: cleanupErrors,
      },
      checks,
    },
  }
}

/** Entry point. */
async function main() {
  const outcome = await run()
  const evidence = outcome.evidence
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  writeFileSync(join(EVIDENCE_DIR, 'experiment.json'), JSON.stringify(evidence, null, 2) + '\n')
  console.log('FC-03 chromium experiment: ' + evidence.status)
  console.log('  chrome: ' + String(evidence.environment?.chrome ?? 'unavailable'))
  console.log('  page: ' + JSON.stringify(evidence.page?.state ?? null))
  console.log('  source files: ' + JSON.stringify(evidence.converted?.canonicalFiles?.map(file => ({ file: file.file, executed: file.executed, unexecuted: file.unexecuted })) ?? []))
  console.log('  generated bundle evidence: ' + JSON.stringify(evidence.converted?.generated?.map(entry => ({ file: entry.file, contract: entry.contract, executed: entry.executed, unexecuted: entry.unexecuted })) ?? []))
  console.log('  cleanup: ' + String(evidence.cleanup?.outcome ?? 'n/a'))
  console.log('  evidence: ' + join(EVIDENCE_DIR, 'experiment.json'))
  for (const entry of evidence.checks ?? []) console.log('  ' + (entry.pass ? 'PASS' : 'FAIL') + ' ' + entry.name)
  if (evidence.status === 'PASS') return 0
  return evidence.status === 'BLOCKED' ? 2 : 1
}

let exitCode = 2
try {
  exitCode = await main()
} catch (error) {
  const cleanupErrors = cleanUpTemporary()
  console.error('FC-03 chromium experiment BLOCKED or failed: ' + String(error instanceof Error ? error.stack ?? error.message : error))
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    writeFileSync(join(EVIDENCE_DIR, 'experiment.json'), JSON.stringify({
      experiment: 'fc-03-chromium-coverage',
      status: 'BLOCKED',
      generatedAt: new Date().toISOString(),
      error: String(error instanceof Error ? error.stack ?? error.message : error),
      cleanup: { outcome: cleanupErrors.length === 0 ? CleanupOutcome.VERIFIED_CLEAN : CleanupOutcome.CLEANUP_ERROR, errors: cleanupErrors },
      checks,
    }, null, 2) + '\n')
  } catch (evidenceError) {
    console.error('  evidence could not be written: ' + String(evidenceError instanceof Error ? evidenceError.message : evidenceError))
  }
  exitCode = 2
}
process.exitCode = exitCode
