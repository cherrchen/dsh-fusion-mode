/**
 * Node.js raw V8 coverage layer.
 *
 * A child process started with NODE_V8_COVERAGE writes one JSON document per
 * process whose result entries describe executed scripts by block ranges in
 * generated offset coordinates. This layer converts those real documents into
 * canonical Istanbul file coverage keyed by source positions:
 *
 *   - the source is read from disk and its content is recorded (and, when the
 *     caller supplies expected hashes, verified) so counts are bound to the
 *     exact file bytes they describe;
 *   - nested V8 ranges are flattened into disjoint executed/unexecuted spans;
 *   - a plain JavaScript script maps offsets directly to its own source
 *     positions, while a compiled script or a TypeScript source is converted
 *     only through its real source map. A TypeScript or compiled script whose
 *     source map is unavailable, missing or invalid is refused explicitly
 *     rather than reported as coverage of the wrong lines;
 *   - scripts outside the repository, internal Node modules and files outside
 *     the declared include list are recorded as skipped, never converted.
 *
 * @module scripts/coverage/layers/v8-node
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CANONICAL_MAPPING_CONTRACT, fileContentIdentity, layerSourceFingerprint, LAYER_IDENTITY_VERSION } from './contract.mjs'
import { buildIstanbulEntry, flattenRanges, lineObjectsFromRanges, mappedStatement } from './ranges.mjs'
import { COMPILED_EXTENSIONS, loadScriptSourceMap, resolveMappedSource } from './script-source.mjs'
import { createOffsetMapper } from './source-map.mjs'

/** Layer name recorded on the converted bundle. */
export const NODE_V8_LAYER = 'node-v8'

/** Collector provider id. */
export const NODE_V8_PROVIDER = 'node-v8'

/** Collector transformation description. */
export const NODE_V8_TRANSFORMATION = 'node-v8-raw-block-ranges'

/** Version of the V8 engine that produced the raw ranges. */
export const NODE_V8_PROVIDER_VERSION = process.versions.v8

/** Map one absolute path to a repository-relative posix path, or null outside the root. */
function repoRelativePath(absolutePath, repoRoot) {
  const rel = relative(repoRoot, absolutePath)
  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

/** Resolve one V8 script URL to an absolute file path, or null for a non-file script. */
function scriptPathFromUrl(url) {
  if (typeof url !== 'string' || url.length === 0) return null
  if (url.startsWith('file://')) {
    try {
      return fileURLToPath(url)
    } catch {
      return null
    }
  }
  if (url.startsWith('/')) return url
  return null
}

/**
 * Resolve the map location used to resolve one script's source entries.
 *
 * A discovered map always reports where it was loaded from; the script path is
 * the fallback for a map that declares no location.
 * @param mapping - discovered source map result.
 * @param fallbackPath - script path used when the map declares no location.
 * @returns the absolute map location.
 */
export function mapPathForMapping(mapping, fallbackPath) {
  return mapping.mapPath ?? fallbackPath
}

/**
 * Read every raw V8 coverage document in one NODE_V8_COVERAGE directory.
 * @param directory - directory the child process wrote its coverage into.
 * @returns the parsed documents and any unreadable entries.
 */
export function readNodeV8CoverageDirectory(directory) {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) {
    throw new Error('NODE_V8_COVERAGE directory does not exist: ' + directory)
  }
  const documents = []
  const problems = []
  const fileNames = readdirSync(directory).filter(file => file.endsWith('.json')).sort()
  for (const file of fileNames) {
    const path = join(directory, file)
    try {
      const document = JSON.parse(readFileSync(path, 'utf8'))
      if (document === null || typeof document !== 'object' || !Array.isArray(document.result)) {
        problems.push({ code: 'invalid-coverage-document', file: path, detail: 'the document has no result array' })
        continue
      }
      documents.push({ file: path, document })
    } catch (error) {
      problems.push({ code: 'invalid-coverage-document', file: path, detail: String(error instanceof Error ? error.message : error) })
    }
  }
  return { documents, problems }
}

/** Collect one raw script entry per result item with its originating document. */
function rawScripts(documents) {
  const scripts = []
  for (const { file, document } of documents) {
    for (const script of document.result) {
      if (script === null || typeof script !== 'object') continue
      scripts.push({ documentFile: file, scriptId: script.scriptId, url: script.url, functions: Array.isArray(script.functions) ? script.functions : [] })
    }
  }
  return scripts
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

/** Convert one per-file span map into statement arrays. */
function statementsByFile(byFile) {
  const result = new Map()
  for (const [file, spans] of byFile) result.set(file, [...spans.values()])
  return result
}

/** Add one counted function span into a per-file function map, summing identical declarations. */
function accumulateFunction(byFile, file, name, decl, count) {
  if (!byFile.has(file)) byFile.set(file, new Map())
  const functions = byFile.get(file)
  const key = String(decl.start.line) + ':' + String(decl.start.column) + ':' + String(decl.end.line) + ':' + String(decl.end.column)
  const existing = functions.get(key)
  if (existing === undefined) functions.set(key, { name, decl, count })
  else existing.count += count
}

/**
 * Convert raw Node V8 coverage into canonical Istanbul source coverage.
 *
 * @param options - conversion inputs.
 * @param options.documents - raw documents from readNodeV8CoverageDirectory.
 * @param options.repoRoot - repository root.
 * @param options.include - optional repository-relative files to convert; others are skipped.
 * @param options.expectedSourceHashes - optional map from file to expected content sha256.
 * @returns the converted coverage, per-file content identity, scripts and explicit refusals.
 */
export function convertNodeV8Coverage({ documents, repoRoot, include = undefined, expectedSourceHashes = undefined }) {
  if (!Array.isArray(documents)) throw new Error('documents must be an array from readNodeV8CoverageDirectory')
  const errors = []
  const warnings = []
  const skipped = []
  const scripts = []
  const unmappable = []
  const fileIdentities = new Map()
  const included = include === undefined ? null : new Set(include)
  const groups = new Map()
  for (const entry of rawScripts(documents)) {
    const scriptPath = scriptPathFromUrl(entry.url)
    if (scriptPath === null) {
      skipped.push({ url: entry.url ?? null, reason: 'non-file-script' })
      continue
    }
    const file = repoRelativePath(scriptPath, repoRoot)
    if (file === null) {
      skipped.push({ url: entry.url, path: scriptPath, reason: 'outside-source-root' })
      continue
    }
    if (included !== null && !included.has(file)) {
      skipped.push({ url: entry.url, file, reason: 'not-in-include-list' })
      continue
    }
    if (!groups.has(file)) groups.set(file, { file, scriptPath, occurrences: [] })
    groups.get(file).occurrences.push(entry)
  }
  const statementByFile = new Map()
  const functionByFile = new Map()
  for (const group of [...groups.values()].sort((left, right) => left.file.localeCompare(right.file))) {
    const file = group.file
    const identity = fileContentIdentity(file, repoRoot)
    if (expectedSourceHashes !== undefined && expectedSourceHashes[file] !== undefined && expectedSourceHashes[file] !== identity.sha256) {
      errors.push({ code: 'source-content-mismatch', file, expected: expectedSourceHashes[file], actual: identity.sha256 })
      continue
    }
    let source
    try {
      source = readFileSync(group.scriptPath, 'utf8')
    } catch (error) {
      errors.push({ code: 'script-source-unreadable', file, detail: String(error instanceof Error ? error.message : error) })
      continue
    }
    const extension = extname(group.scriptPath).toLowerCase()
    let mapping = null
    const discovered = loadScriptSourceMap({ scriptPath: group.scriptPath, source })
    if (COMPILED_EXTENSIONS.includes(extension)) {
      if (!discovered.ok) {
        errors.push({ code: discovered.code === 'no-source-map' ? 'ts-source-without-map' : discovered.code, file, scriptPath: group.scriptPath, detail: discovered.detail })
        continue
      }
      mapping = discovered
    } else if (discovered.ok) {
      mapping = discovered
    } else if (discovered.code === 'source-map-missing' || discovered.code === 'source-map-invalid') {
      errors.push({ code: discovered.code, file, scriptPath: group.scriptPath, detail: discovered.detail })
      continue
    }
    const offsetToPosition = createOffsetMapper(source)
    const intervalByKey = new Map()
    const functionRangeByKey = new Map()
    for (const occurrence of group.occurrences) {
      const allRanges = []
      for (const fn of occurrence.functions) {
        if (fn === null || typeof fn !== 'object' || !Array.isArray(fn.ranges)) continue
        for (const range of fn.ranges) allRanges.push(range)
        const outer = fn.ranges[0]
        if (outer !== null && typeof outer === 'object' && Number.isInteger(outer.startOffset) && Number.isInteger(outer.endOffset) && outer.endOffset > outer.startOffset) {
          const key = String(outer.startOffset) + ':' + String(outer.endOffset) + ':' + String(typeof fn.functionName === 'string' ? fn.functionName : '')
          const existing = functionRangeByKey.get(key)
          const count = Number.isInteger(outer.count) && outer.count >= 0 ? outer.count : 0
          if (existing === undefined) functionRangeByKey.set(key, { name: typeof fn.functionName === 'string' && fn.functionName.length > 0 ? fn.functionName : null, startOffset: outer.startOffset, endOffset: outer.endOffset, count })
          else existing.count += count
        }
      }
      const flattened = flattenRanges(allRanges)
      for (const warning of flattened.warnings) warnings.push({ ...warning, file })
      for (const interval of flattened.intervals) {
        const key = String(interval.startOffset) + ':' + String(interval.endOffset)
        const existing = intervalByKey.get(key)
        if (existing === undefined) intervalByKey.set(key, { startOffset: interval.startOffset, endOffset: interval.endOffset, count: interval.count })
        else existing.count += interval.count
      }
    }
    const functionRanges = [...functionRangeByKey.values()]
    const sortedIntervals = [...intervalByKey.values()].sort((left, right) => left.startOffset - right.startOffset)
    const lineObjects = lineObjectsFromRanges({ source, intervals: sortedIntervals, functionRanges })
    if (mapping === null) {
      for (const line of lineObjects) accumulateSpan(statementByFile, file, line.start, line.end, line.count)
      for (const fn of functionRanges) {
        const start = offsetToPosition(fn.startOffset)
        const end = offsetToPosition(fn.endOffset)
        accumulateFunction(functionByFile, file, fn.name, { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } }, fn.count)
      }
      fileIdentities.set(file, { ...identity, mapped: false })
      scripts.push({ url: group.occurrences[0].url, file, mapped: false, generatedFile: file })
      continue
    }
    const map = mapping.map
    const mapPath = mapPathForMapping(mapping, group.scriptPath)
    const mappedFiles = new Set()
    const resolveSource = sourceIndex => {
      const absolute = resolveMappedSource({ source: map.sources[sourceIndex], sourceRoot: map.sourceRoot, mapPath })
      if (absolute === null) return null
      const mappedFile = repoRelativePath(absolute, repoRoot)
      if (mappedFile === null) return null
      if (Array.isArray(map.sourcesContent) && typeof map.sourcesContent[sourceIndex] === 'string') {
        try {
          if (readFileSync(absolute, 'utf8') !== map.sourcesContent[sourceIndex]) {
            warnings.push({ code: 'sources-content-mismatch', file: mappedFile, detail: 'the source map embeds different source text than the file on disk' })
          }
        } catch {
          return null
        }
      }
      mappedFiles.add(mappedFile)
      return mappedFile
    }
    let mappedCount = 0
    for (const line of lineObjects) {
      const mapped = mappedStatement({ map, offsetToPosition, startOffset: line.startOffset, endOffset: line.endOffset, count: line.count, resolveSource })
      if (!mapped.ok) {
        unmappable.push({ file, scriptPath: group.scriptPath, code: mapped.code, detail: mapped.detail })
        continue
      }
      accumulateSpan(statementByFile, mapped.file, mapped.statement.start, mapped.statement.end, mapped.statement.count)
      mappedCount += 1
    }
    for (const fn of functionRanges) {
      const mapped = mappedStatement({ map, offsetToPosition, startOffset: fn.startOffset, endOffset: fn.endOffset, count: fn.count, resolveSource })
      if (mapped.ok) accumulateFunction(functionByFile, mapped.file, fn.name, { start: mapped.statement.start, end: mapped.statement.end }, mapped.statement.count)
    }
    if (mappedCount === 0) {
      errors.push({ code: 'no-mappable-range', file, scriptPath: group.scriptPath, detail: 'the source map produced no mappable range' })
      continue
    }
    for (const mappedFile of mappedFiles) {
      try {
        fileIdentities.set(mappedFile, { ...fileContentIdentity(mappedFile, repoRoot), mapped: true })
      } catch (error) {
        errors.push({ code: 'mapped-source-missing', file: mappedFile, detail: String(error instanceof Error ? error.message : error) })
      }
    }
    scripts.push({ url: group.occurrences[0].url, file, mapped: true, mapPath, generatedFile: file })
    void identity
  }
  const coverage = {}
  const convertedFiles = []
  const statementFiles = statementsByFile(statementByFile)
  for (const [file, statements] of [...statementFiles.entries()].sort((left, right) => left[0].localeCompare(right[0]))) {
    const functions = functionByFile.has(file) ? [...functionByFile.get(file).values()] : []
    coverage[file] = buildIstanbulEntry({ statements, functions })
    const fileIdentity = fileIdentities.get(file) ?? { file, sha256: null, bytes: null, mapped: false }
    convertedFiles.push({
      file,
      sha256: fileIdentity.sha256,
      bytes: fileIdentity.bytes,
      statements: statements.length,
      functions: functions.length,
      executed: statements.filter(statement => statement.count > 0).length,
      unexecuted: statements.filter(statement => statement.count === 0).length,
      mapped: fileIdentity.mapped === true,
    })
  }
  return {
    ok: errors.length === 0,
    coverage,
    files: convertedFiles,
    scripts,
    skipped,
    unmappable,
    errors,
    warnings,
    layer: NODE_V8_LAYER,
    provider: NODE_V8_PROVIDER,
    providerVersion: NODE_V8_PROVIDER_VERSION,
    transformation: NODE_V8_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: scripts.some(script => script.mapped === true),
    includeUnloadedFiles: false,
  }
}

/**
 * Build the report identity of one converted Node V8 run.
 * @param options - identity inputs.
 * @param options.result - result of convertNodeV8Coverage.
 * @param options.repoRoot - repository root.
 * @param options.files - files the run declares as its scope (defaults to converted files).
 * @param options.scopeManifestFingerprint - fingerprint of the declared file set.
 * @param options.metadata - extra provenance recorded on the bundle.
 * @returns the report-identity sidecar.
 */
export function buildNodeV8Identity({ result, repoRoot, files = undefined, scopeManifestFingerprint = undefined, metadata = {} }) {
  const declared = files ?? result.files.map(file => file.file)
  return {
    identityVersion: LAYER_IDENTITY_VERSION,
    sourceFingerprint: layerSourceFingerprint(declared, repoRoot),
    scopeManifestFingerprint: scopeManifestFingerprint ?? null,
    provider: NODE_V8_PROVIDER,
    providerVersion: NODE_V8_PROVIDER_VERSION,
    transformation: NODE_V8_TRANSFORMATION,
    mappingContract: CANONICAL_MAPPING_CONTRACT,
    sourceMaps: result.sourceMaps,
    includeUnloadedFiles: false,
    transformationContract: {
      provider: NODE_V8_PROVIDER,
      providerVersion: NODE_V8_PROVIDER_VERSION,
      transformation: NODE_V8_TRANSFORMATION,
      sourceMaps: result.sourceMaps,
      includeUnloadedFiles: false,
      mappingContract: CANONICAL_MAPPING_CONTRACT,
    },
    layer: NODE_V8_LAYER,
    platform: process.platform + '-' + process.arch,
    node: process.version,
    harness: NODE_V8_LAYER,
    producedBy: 'scripts/coverage/layers/v8-node.mjs',
    metadata,
  }
}

/**
 * Read and convert one NODE_V8_COVERAGE directory.
 * @param options - read and convert inputs.
 * @param options.directory - coverage directory.
 * @param options.repoRoot - repository root.
 * @param options.include - files to convert.
 * @param options.expectedSourceHashes - expected content hashes.
 * @returns the read result merged with the conversion result.
 */
export function convertNodeV8Directory({ directory, repoRoot, include = undefined, expectedSourceHashes = undefined }) {
  const read = readNodeV8CoverageDirectory(directory)
  const result = convertNodeV8Coverage({ documents: read.documents, repoRoot, include, expectedSourceHashes })
  return { ...result, problems: read.problems, documents: read.documents.map(document => document.file) }
}
