/**
 * Chromium CDP precise coverage layer.
 *
 * A browser target instrumented with Profiler.startPreciseCoverage reports,
 * per script, functions whose ranges carry execution counts in generated
 * offsets. This layer converts a real Profiler.takePreciseCoverage result into
 * canonical Istanbul objects and keeps three kinds of evidence apart:
 *
 *   - source coverage: a plain script whose positions are its own source, or a
 *     compiled script whose ranges map through its real Source Map v3 document
 *     back to the original file. Only this kind can enter the repository
 *     coverage domain;
 *   - generated bundle coverage: positions inside a generated bundle. These are
 *     recorded as evidence with the generated-bundle mapping contract and are
 *     never merged into source coverage, so a bundle line number can never be
 *     mistaken for a TypeScript line number;
 *   - unmappable ranges: a generated range whose start/end has no reliable
 *     original position. They are reported with the exact reason instead of
 *     being attributed to a guessed source line.
 *
 * Executed and unexecuted code is always distinguished: an interval outside
 * every executed range keeps count zero and is never dropped from the map.
 *
 * @module scripts/coverage/layers/chromium-cdp
 */

import { CANONICAL_MAPPING_CONTRACT, GENERATED_BUNDLE_MAPPING_CONTRACT, fileContentIdentity, layerSourceFingerprint, LAYER_IDENTITY_VERSION, toRepoRelative } from './contract.mjs'
import { buildIstanbulEntry, flattenRanges, lineObjectsFromRanges, mappedStatement } from './ranges.mjs'
import { resolveMappedSource } from './script-source.mjs'
import { createOffsetMapper } from './source-map.mjs'

/** Layer name recorded on the converted bundle. */
export const CHROMIUM_LAYER = 'chromium-cdp'

/** Collector provider id. */
export const CHROMIUM_PROVIDER = 'chromium-cdp'

/** Collector transformation description. */
export const CHROMIUM_TRANSFORMATION = 'cdp-precise-coverage'

/** Look up one script source from the caller's map. */
function scriptSourceOf(scriptSources, scriptId, url) {
  if (scriptSources === null || scriptSources === undefined) return null
  if (typeof scriptSources.get === 'function') {
    const direct = scriptSources.get(scriptId)
    if (typeof direct === 'string') return direct
    if (direct !== undefined && typeof direct.source === 'string') return direct.source
    const byUrl = scriptSources.get(url)
    if (typeof byUrl === 'string') return byUrl
    if (byUrl !== undefined && typeof byUrl.source === 'string') return byUrl.source
    return null
  }
  const direct = scriptSources[scriptId]
  if (typeof direct === 'string') return direct
  if (direct !== undefined && typeof direct.source === 'string') return direct.source
  const byUrl = scriptSources[url]
  if (typeof byUrl === 'string') return byUrl
  if (byUrl !== undefined && typeof byUrl.source === 'string') return byUrl.source
  return null
}

/** Look up one supplied source map by script id or URL. */
function sourceMapOf(sourceMaps, scriptId, url) {
  if (sourceMaps === null || sourceMaps === undefined) return null
  if (typeof sourceMaps.get === 'function') return sourceMaps.get(scriptId) ?? sourceMaps.get(url) ?? null
  return sourceMaps[scriptId] ?? sourceMaps[url] ?? null
}

/** Whether one script was declared as a generated bundle. */
function isGeneratedScript(generatedScripts, scriptId, url) {
  if (generatedScripts === null || generatedScripts === undefined) return false
  if (typeof generatedScripts.has === 'function') return generatedScripts.has(scriptId) || generatedScripts.has(url)
  return [...generatedScripts].includes(scriptId) || [...generatedScripts].includes(url)
}

/** Add one counted span into a per-file span map, summing identical spans. */
function accumulateSpan(byFile, file, start, end, count) {
  if (!byFile.has(file)) byFile.set(file, new Map())
  const spans = byFile.get(file)
  const key = String(start.line) + ':' + String(start.column) + ':' + String(end.line) + ':' + String(end.column)
  const existing = spans.get(key)
  if (existing === undefined) spans.set(key, { start, end, count })
  else existing.count += count
}

/** Add one counted function declaration into a per-file function map. */
function accumulateFunction(byFile, file, name, decl, count) {
  if (!byFile.has(file)) byFile.set(file, new Map())
  const functions = byFile.get(file)
  const key = String(decl.start.line) + ':' + String(decl.start.column) + ':' + String(decl.end.line) + ':' + String(decl.end.column)
  const existing = functions.get(key)
  if (existing === undefined) functions.set(key, { name, decl, count })
  else existing.count += count
}

/**
 * Build the statement and function lists of one script from its V8 functions.
 * @param functions - V8 functions array, or undefined when the script reported none.
 * @returns every range and the outer function ranges.
 */
export function scriptRanges(functions) {
  const ranges = []
  const outerRanges = []
  for (const fn of functions ?? []) {
    if (fn === null || typeof fn !== 'object' || !Array.isArray(fn.ranges)) continue
    for (const range of fn.ranges) ranges.push(range)
    const outer = fn.ranges[0]
    if (outer !== null && typeof outer === 'object' && Number.isInteger(outer.startOffset) && Number.isInteger(outer.endOffset) && outer.endOffset > outer.startOffset) {
      outerRanges.push({
        name: typeof fn.functionName === 'string' && fn.functionName.length > 0 ? fn.functionName : null,
        startOffset: outer.startOffset,
        endOffset: outer.endOffset,
        count: Number.isInteger(outer.count) && outer.count >= 0 ? outer.count : 0,
      })
    }
  }
  return { ranges, outerRanges }
}

/**
 * Count executed and unexecuted statements of one entry.
 * @param entry - Istanbul file entry.
 * @returns statement totals.
 */
export function entryCounts(entry) {
  const counts = Object.values(entry.s ?? {})
  return { statements: counts.length, executed: counts.filter(count => count > 0).length, unexecuted: counts.filter(count => count === 0).length }
}

/**
 * Convert one CDP precise coverage result into canonical source coverage.
 *
 * @param options - conversion inputs.
 * @param options.coverage - the Profiler.takePreciseCoverage result object.
 * @param options.scriptSources - Map or object from script id (or URL) to source text.
 * @param options.resolveScriptPath - maps a script URL to `{file, absolutePath}` for repository scripts; null for others.
 * @param options.sourceMaps - Map or object from script id (or URL) to `{map, mapPath, resolveSource?}`.
 * @param options.generatedScripts - script ids or URLs that are generated bundles.
 * @param options.repoRoot - repository root.
 * @param options.include - optional repository-relative files to convert.
 * @param options.chromeVersion - Chrome product version recorded as the collector version.
 * @returns the canonical coverage, generated-bundle evidence and explicit refusals.
 */
export function convertChromiumPreciseCoverage({
  coverage,
  scriptSources = new Map(),
  resolveScriptPath,
  sourceMaps = new Map(),
  generatedScripts = new Set(),
  repoRoot = process.cwd(),
  include = undefined,
  chromeVersion = null,
}) {
  if (coverage === null || typeof coverage !== 'object' || !Array.isArray(coverage.result)) {
    throw new Error('a Profiler.takePreciseCoverage result with a result array is required')
  }
  if (typeof resolveScriptPath !== 'function') throw new Error('resolveScriptPath is required to prove which scripts belong to the repository')
  const errors = []
  const warnings = []
  const skipped = []
  const unmappable = []
  const scripts = []
  const generated = []
  const generatedCoverage = {}
  const included = include === undefined ? null : new Set(include)
  const statementByFile = new Map()
  const functionByFile = new Map()
  const fileIdentities = new Map()
  for (const script of coverage.result) {
    if (script === null || typeof script !== 'object') continue
    const scriptId = String(script.scriptId ?? '')
    const url = typeof script.url === 'string' ? script.url : ''
    const resolved = resolveScriptPath(url, scriptId)
    if (resolved === null || resolved === undefined) {
      skipped.push({ scriptId, url, reason: 'not-a-repository-script' })
      continue
    }
    const file = typeof resolved === 'string' ? resolved : resolved.file
    if (typeof file !== 'string' || file.length === 0) {
      errors.push({ code: 'script-path-unresolved', scriptId, url })
      continue
    }
    if (included !== null && !included.has(file)) {
      skipped.push({ scriptId, url, file, reason: 'not-in-include-list' })
      continue
    }
    const source = scriptSourceOf(scriptSources, scriptId, url)
    if (typeof source !== 'string') {
      errors.push({ code: 'script-source-unavailable', scriptId, url, file, detail: 'the CDP script source was not supplied' })
      continue
    }
    if (Array.isArray(script.functions) !== true) {
      errors.push({ code: 'invalid-script-functions', scriptId, url, file })
      continue
    }
    const offsetToPosition = createOffsetMapper(source)
    const { ranges, outerRanges } = scriptRanges(script.functions)
    const flattened = flattenRanges(ranges)
    for (const warning of flattened.warnings) warnings.push({ ...warning, scriptId, url })
    const lineObjects = lineObjectsFromRanges({ source, intervals: flattened.intervals, functionRanges: outerRanges })
    const suppliedMap = sourceMapOf(sourceMaps, scriptId, url)
    if (suppliedMap !== null && suppliedMap !== undefined) {
      const map = suppliedMap.map
      const mapPath = suppliedMap.mapPath ?? (resolved.absolutePath ?? file)
      const resolveSource = suppliedMap.resolveSource !== undefined
        ? suppliedMap.resolveSource
        : sourceIndex => {
          const absolute = resolveMappedSource({ source: map.sources[sourceIndex], sourceRoot: map.sourceRoot, mapPath })
          if (absolute === null) return null
          return toRepoRelative(absolute, repoRoot)
        }
      const mappedFiles = new Set()
      let mappedCount = 0
      for (const line of lineObjects) {
        const mapped = mappedStatement({ map, offsetToPosition, startOffset: line.startOffset, endOffset: line.endOffset, count: line.count, resolveSource })
        if (!mapped.ok) {
          unmappable.push({ scriptId, url, file, code: mapped.code, detail: mapped.detail })
          continue
        }
        accumulateSpan(statementByFile, mapped.file, mapped.statement.start, mapped.statement.end, mapped.statement.count)
        mappedFiles.add(mapped.file)
        mappedCount += 1
      }
      for (const outer of outerRanges) {
        const mapped = mappedStatement({ map, offsetToPosition, startOffset: outer.startOffset, endOffset: outer.endOffset, count: outer.count, resolveSource })
        if (mapped.ok) accumulateFunction(functionByFile, mapped.file, outer.name, { start: mapped.statement.start, end: mapped.statement.end }, mapped.statement.count)
      }
      if (mappedCount === 0) {
        errors.push({ code: 'no-mappable-range', scriptId, url, file, detail: 'the supplied source map produced no mappable range' })
        continue
      }
      for (const mappedFile of mappedFiles) {
        try {
          fileIdentities.set(mappedFile, { ...fileContentIdentity(mappedFile, repoRoot), mapped: true })
        } catch (error) {
          errors.push({ code: 'mapped-source-missing', file: mappedFile, detail: String(error instanceof Error ? error.message : error) })
        }
      }
      const generatedEntry = buildIstanbulEntry({
        statements: lineObjects.map(line => ({ start: line.start, end: line.end, count: line.count })),
        functions: outerRanges.map(outer => {
          const start = offsetToPosition(outer.startOffset)
          const end = offsetToPosition(outer.endOffset)
          return { name: outer.name, decl: { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } }, count: outer.count }
        }),
      })
      generatedCoverage[file] = generatedEntry
      const counts = entryCounts(generatedEntry)
      generated.push({ scriptId, url, file, mappedTo: [...mappedFiles], contract: GENERATED_BUNDLE_MAPPING_CONTRACT, ...counts })
      scripts.push({ scriptId, url, file, mapped: true, mapPath, generatedFile: file, ...entryCounts(generatedEntry) })
      continue
    }
    if (isGeneratedScript(generatedScripts, scriptId, url)) {
      const entry = buildIstanbulEntry({
        statements: lineObjects.map(line => ({ start: line.start, end: line.end, count: line.count })),
        functions: outerRanges.map(outer => {
          const start = offsetToPosition(outer.startOffset)
          const end = offsetToPosition(outer.endOffset)
          return { name: outer.name, decl: { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } }, count: outer.count }
        }),
      })
      generatedCoverage[file] = entry
      const counts = entryCounts(entry)
      generated.push({ scriptId, url, file, contract: GENERATED_BUNDLE_MAPPING_CONTRACT, ...counts })
      scripts.push({ scriptId, url, file, mapped: false, generated: true, ...counts })
      continue
    }
    const entryStatements = lineObjects.map(line => ({ start: line.start, end: line.end, count: line.count }))
    for (const statement of entryStatements) accumulateSpan(statementByFile, file, statement.start, statement.end, statement.count)
    for (const outer of outerRanges) {
      const start = offsetToPosition(outer.startOffset)
      const end = offsetToPosition(outer.endOffset)
      accumulateFunction(functionByFile, file, outer.name, { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } }, outer.count)
    }
    try {
      fileIdentities.set(file, { ...fileContentIdentity(file, repoRoot), mapped: false })
    } catch (error) {
      errors.push({ code: 'script-source-missing', file, detail: String(error instanceof Error ? error.message : error) })
      continue
    }
    scripts.push({ scriptId, url, file, mapped: false, statements: entryStatements.length, executed: entryStatements.filter(statement => statement.count > 0).length, unexecuted: entryStatements.filter(statement => statement.count === 0).length })
  }
  const coverageObject = {}
  const files = []
  for (const [file, spans] of [...statementByFile.entries()].sort((left, right) => left[0].localeCompare(right[0]))) {
    const statements = [...spans.values()]
    const functions = functionByFile.has(file) ? [...functionByFile.get(file).values()] : []
    const entry = buildIstanbulEntry({ statements, functions })
    coverageObject[file] = entry
    const identity = fileIdentities.get(file) ?? { file, sha256: null, bytes: null, mapped: false }
    files.push({
      file,
      sha256: identity.sha256,
      bytes: identity.bytes,
      mapped: identity.mapped === true,
      statements: statements.length,
      functions: functions.length,
      executed: statements.filter(statement => statement.count > 0).length,
      unexecuted: statements.filter(statement => statement.count === 0).length,
    })
  }
  return {
    ok: errors.length === 0,
    coverage: coverageObject,
    generatedCoverage,
    generated,
    files,
    scripts,
    skipped,
    unmappable,
    errors,
    warnings,
    layer: CHROMIUM_LAYER,
    provider: CHROMIUM_PROVIDER,
    providerVersion: chromeVersion,
    transformation: CHROMIUM_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: scripts.some(script => script.mapped === true),
    includeUnloadedFiles: false,
  }
}

/**
 * Build the report identity of one converted Chromium run.
 * @param options - identity inputs.
 * @param options.result - result of convertChromiumPreciseCoverage.
 * @param options.repoRoot - repository root.
 * @param options.files - files the run declares as its scope (defaults to converted files).
 * @param options.scopeManifestFingerprint - fingerprint of the declared file set.
 * @param options.metadata - extra provenance recorded on the bundle.
 * @returns the report-identity sidecar.
 */
export function buildChromiumIdentity({ result, repoRoot, files = undefined, scopeManifestFingerprint = undefined, metadata = {} }) {
  const declared = files ?? result.files.map(file => file.file)
  const hash = layerSourceFingerprint(declared, repoRoot)
  return {
    identityVersion: LAYER_IDENTITY_VERSION,
    sourceFingerprint: hash,
    scopeManifestFingerprint: scopeManifestFingerprint ?? null,
    provider: CHROMIUM_PROVIDER,
    providerVersion: result.providerVersion ?? null,
    transformation: CHROMIUM_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: result.sourceMaps,
    includeUnloadedFiles: false,
    transformationContract: {
      provider: CHROMIUM_PROVIDER,
      providerVersion: result.providerVersion ?? null,
      transformation: CHROMIUM_TRANSFORMATION,
      sourceMaps: result.sourceMaps,
      includeUnloadedFiles: false,
      mappingContract: CANONICAL_MAPPING_CONTRACT,
    },
    layer: CHROMIUM_LAYER,
    platform: process.platform + '-' + process.arch,
    node: process.version,
    harness: CHROMIUM_LAYER,
    producedBy: 'scripts/coverage/layers/chromium-cdp.mjs',
    metadata,
  }
}
