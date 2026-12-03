/**
 * Script source and source-map discovery for the process and browser layers.
 *
 * A collected script is only usable source coverage when its executed ranges
 * can be expressed in source positions. Plain JavaScript already is; a
 * transpiled or bundled script needs the real map it was built with. This
 * module finds that map the way the runtime would (inline data URL or a
 * sibling file), rejects a missing map explicitly, and resolves the map's
 * source entries back to repository files.
 *
 * @module scripts/coverage/layers/script-source
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSourceMap } from './source-map.mjs'

/** Extensions whose source is not the executable source and needs a map. */
export const COMPILED_EXTENSIONS = ['.ts', '.tsx', '.jsx', '.mts', '.cts']

/** Error raised when a script cannot be converted without guessing a mapping. */
export class ScriptSourceError extends Error {
  /**
   * @param code - machine-readable failure code.
   * @param message - human-readable detail.
   */
  constructor(code, message) {
    super(message)
    this.name = 'ScriptSourceError'
    this.code = code
  }
}

/**
 * Find the last sourceMappingURL reference of one script.
 * @param source - script text.
 * @returns the referenced URL, or null when the script declares none.
 */
export function findSourceMappingUrl(source) {
  if (typeof source !== 'string') return null
  const pattern = /[#@][ \t]*sourceMappingURL[ \t]*=[ \t]*([^\s'"*]+)[ \t]*(?:\*\/)?[ \t]*$/gmu
  let match = null
  let found = null
  while (true) {
    match = pattern.exec(source)
    if (match === null) break
    found = match[1]
  }
  return found
}

/** Strip a query string or fragment from one reference. */
function stripQuery(reference) {
  const query = reference.indexOf('?')
  const hash = reference.indexOf('#')
  const cut = [query, hash].filter(index => index >= 0).sort((left, right) => left - right)[0]
  return cut === undefined ? reference : reference.slice(0, cut)
}

/** Decode one inline data URL source map. */
function parseInlineMap(reference) {
  const comma = reference.indexOf(',')
  if (comma === -1) throw new ScriptSourceError('source-map-invalid', 'the inline source map data URL has no payload')
  const header = reference.slice(0, comma)
  const payload = reference.slice(comma + 1)
  let text
  if (header.includes(';base64')) text = Buffer.from(payload, 'base64').toString('utf8')
  else text = decodeURIComponent(payload)
  return parseSourceMap(text)
}

/**
 * Load the real source map of one script.
 *
 * The map is either embedded in a data URL or a sibling file named by the
 * script's sourceMappingURL comment. A declared but missing map is an explicit
 * failure: silently treating generated positions as source positions would
 * attribute coverage to the wrong lines.
 * @param options - discovery inputs.
 * @param options.scriptPath - absolute script path.
 * @param options.source - script text.
 * @returns the parsed map with its origin, or an explicit failure code.
 */
export function loadScriptSourceMap({ scriptPath, source }) {
  const reference = findSourceMappingUrl(source)
  if (reference === null) return { ok: false, code: 'no-source-map', detail: 'the script declares no sourceMappingURL' }
  if (reference.startsWith('data:')) {
    try {
      return { ok: true, map: parseInlineMap(reference), mapPath: scriptPath, inline: true, reference }
    } catch (error) {
      return { ok: false, code: 'source-map-invalid', detail: String(error instanceof Error ? error.message : error) }
    }
  }
  const referencePath = reference.startsWith('file://') ? fileURLToPath(stripQuery(reference)) : resolve(dirname(scriptPath), stripQuery(reference))
  if (!existsSync(referencePath)) return { ok: false, code: 'source-map-missing', detail: 'the map ' + referencePath + ' does not exist', mapPath: referencePath }
  try {
    return { ok: true, map: parseSourceMap(readFileSync(referencePath, 'utf8')), mapPath: referencePath, inline: false, reference }
  } catch (error) {
    return { ok: false, code: 'source-map-invalid', detail: String(error instanceof Error ? error.message : error), mapPath: referencePath }
  }
}

/**
 * Resolve one source-map source entry to an absolute file path.
 *
 * Sources may be absolute paths, file URLs, or paths relative to the map
 * location (with an optional sourceRoot). A scheme that cannot be resolved to a
 * local file returns null so the caller records an unmappable position.
 * @param options - resolution inputs.
 * @param options.source - source entry from the map.
 * @param options.sourceRoot - map sourceRoot, when declared.
 * @param options.mapPath - absolute path of the map document.
 * @returns the absolute path, or null when it cannot be resolved.
 */
export function resolveMappedSource({ source, sourceRoot = null, mapPath }) {
  if (typeof source !== 'string' || source.length === 0) return null
  if (source.startsWith('file://')) {
    try {
      return fileURLToPath(source)
    } catch {
      return null
    }
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\//u.test(source)) return null
  if (isAbsolute(source)) return source
  const root = typeof sourceRoot === 'string' && sourceRoot.length > 0 ? sourceRoot : null
  if (root !== null && root.startsWith('file://')) {
    try {
      return resolve(fileURLToPath(root), source)
    } catch {
      return null
    }
  }
  const base = root === null ? dirname(mapPath) : resolve(dirname(mapPath), root)
  return join(base, source)
}
