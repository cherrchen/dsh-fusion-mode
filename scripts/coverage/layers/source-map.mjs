/**
 * Minimal Source Map v3 decoder.
 *
 * Coverage collected in generated coordinates (a transpiled module, a browser
 * bundle) is only comparable with source coverage after every position is
 * mapped back through the map the build actually emitted. This module decodes
 * the real map format rather than assuming a mapping: it parses the VLQ
 * mappings, rejects malformed input explicitly, and answers the generated
 * position to original position question with an explicit "unmappable" answer
 * instead of guessing.
 *
 * All positions handled here are zero-based line and column pairs, matching the
 * Source Map v3 and Chrome DevTools Protocol conventions. Istanbul locations
 * are one-based lines; consumers convert at the layer boundary.
 *
 * @module scripts/coverage/layers/source-map
 */

/** Source Map v3 is the only revision this decoder accepts. */
export const SOURCE_MAP_VERSION = 3

/** Base64 characters used by the VLQ encoding, in value order. */
const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Reverse lookup for one base64 character. */
const BASE64_VALUES = new Map([...BASE64_CHARS].map((character, index) => [character, index]))

/**
 * Error raised for a malformed source map or an unmappable position.
 *
 * The code is machine-readable so a coverage consumer can report the exact
 * reason instead of silently treating a failed mapping as uncovered code.
 */
export class SourceMapError extends Error {
  /**
   * @param code - machine-readable failure code.
   * @param message - human-readable detail.
   * @param details - extra bounded context.
   */
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'SourceMapError'
    this.code = code
    this.details = details
  }
}

/**
 * Decode one VLQ segment into its signed integer fields.
 *
 * A segment is a concatenation of base64 digits; every value carries a
 * continuation bit and a sign bit. The decoder rejects a truncated value, an
 * invalid character and an implausibly large value rather than producing a
 * position from malformed bytes.
 *
 * @param segment - segment text without the separating comma.
 * @returns the signed values in field order.
 */
export function decodeVlqSegment(segment) {
  const values = []
  let index = 0
  while (index < segment.length) {
    let magnitude = 0
    let shift = 0
    let continuation = true
    while (continuation) {
      if (index >= segment.length) {
        throw new SourceMapError('invalid-vlq', 'truncated VLQ value in segment "' + segment + '"')
      }
      const digit = BASE64_VALUES.get(segment[index])
      index += 1
      if (digit === undefined) {
        throw new SourceMapError('invalid-vlq', 'invalid base64 character "' + segment[index - 1] + '" in segment "' + segment + '"')
      }
      continuation = (digit & 32) !== 0
      magnitude += (digit & 31) * Math.pow(2, shift)
      shift += 5
      if (shift > 60) throw new SourceMapError('invalid-vlq', 'VLQ value exceeds the supported range in segment "' + segment + '"')
    }
    const negative = magnitude % 2 === 1
    const value = Math.floor(magnitude / 2)
    values.push(negative ? -value : value)
  }
  return values
}

/**
 * Reject one decoded mapping segment that cannot be a real source position.
 * @param segment - decoded segment fields.
 * @param line - zero-based generated line number.
 * @param sources - declared sources, used to validate the source index.
 * @param names - declared names, used to validate the name index.
 */
export function validateSegment(segment, line, sources, names) {
  if (segment.generatedColumn < 0) {
    throw new SourceMapError('invalid-mappings', 'negative generated column on generated line ' + String(line))
  }
  if (segment.sourceIndex === undefined) return
  if (!Number.isInteger(segment.sourceIndex) || segment.sourceIndex < 0 || segment.sourceIndex >= sources.length) {
    throw new SourceMapError('invalid-mappings', 'segment source index ' + String(segment.sourceIndex) + ' is outside the declared sources')
  }
  if (segment.originalLine < 0 || segment.originalColumn < 0) {
    throw new SourceMapError('invalid-mappings', 'negative original position on generated line ' + String(line))
  }
  if (segment.nameIndex !== null && (segment.nameIndex < 0 || segment.nameIndex >= names.length)) {
    throw new SourceMapError('invalid-mappings', 'segment name index ' + String(segment.nameIndex) + ' is outside the declared names')
  }
}

/**
 * Decode a complete mappings string into generated lines.
 *
 * @param mappings - the raw mappings field of a Source Map v3 document.
 * @param sources - declared sources, used to validate source indexes.
 * @param names - declared names, used to validate name indexes.
 * @returns a map from zero-based generated line to its sorted segments.
 */
export function parseMappings(mappings, sources = [], names = []) {
  if (typeof mappings !== 'string') {
    throw new SourceMapError('invalid-mappings', 'mappings must be a string')
  }
  const lines = new Map()
  let sourceIndex = 0
  let originalLine = 0
  let originalColumn = 0
  let nameIndex = 0
  const lineTexts = mappings.split(';')
  for (let generatedLine = 0; generatedLine < lineTexts.length; generatedLine += 1) {
    const lineText = lineTexts[generatedLine]
    let generatedColumn = 0
    const segments = []
    if (lineText.length > 0) {
      for (const segmentText of lineText.split(',')) {
        if (segmentText.length === 0) {
          throw new SourceMapError('invalid-mappings', 'empty segment on generated line ' + String(generatedLine))
        }
        const values = decodeVlqSegment(segmentText)
        if (values.length !== 1 && values.length !== 4 && values.length !== 5) {
          throw new SourceMapError('invalid-mappings', 'segment "' + segmentText + '" carries ' + String(values.length) + ' fields; expected 1, 4 or 5')
        }
        generatedColumn += values[0]
        if (values.length === 1) {
          segments.push({ generatedColumn, sourceIndex: undefined, originalLine: undefined, originalColumn: undefined, nameIndex: null })
          continue
        }
        sourceIndex += values[1]
        originalLine += values[2]
        originalColumn += values[3]
        let resolvedName = null
        if (values.length === 5) {
          nameIndex += values[4]
          resolvedName = nameIndex
        }
        const segment = { generatedColumn, sourceIndex, originalLine, originalColumn, nameIndex: resolvedName }
        validateSegment(segment, generatedLine, sources, names)
        segments.push(segment)
      }
      segments.sort((left, right) => left.generatedColumn - right.generatedColumn)
      storeLineSegments(lines, generatedLine, segments)
    }
  }
  return lines
}

/**
 * Record one generated line's decoded segments when the line carried any.
 * @param lines - generated line map.
 * @param generatedLine - zero-based generated line number.
 * @param segments - decoded segments of that line.
 */
export function storeLineSegments(lines, generatedLine, segments) {
  if (segments.length > 0) lines.set(generatedLine, segments)
}

/** Read one array field of a source map, rejecting a wrong type. */
function arrayField(value, field) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new SourceMapError('invalid-source-map', field + ' must be an array')
  return value
}

/**
 * Parse one Source Map v3 document.
 *
 * @param raw - JSON string or an already parsed object.
 * @returns the decoded map.
 */
export function parseSourceMap(raw) {
  let document
  if (typeof raw === 'string') {
    try {
      document = JSON.parse(raw)
    } catch (error) {
      throw new SourceMapError('invalid-source-map', 'source map is not valid JSON: ' + String(error instanceof Error ? error.message : error))
    }
  } else {
    document = raw
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new SourceMapError('invalid-source-map', 'source map must be a JSON object')
  }
  if (document.sections !== undefined) {
    throw new SourceMapError('unsupported-index-map', 'index maps (sections) are not supported by this decoder')
  }
  if (document.version !== SOURCE_MAP_VERSION) {
    throw new SourceMapError('unsupported-source-map-version', 'expected version ' + String(SOURCE_MAP_VERSION) + ', found ' + String(document.version))
  }
  const sources = arrayField(document.sources, 'sources')
  for (const source of sources) {
    if (typeof source !== 'string') throw new SourceMapError('invalid-source-map', 'every source must be a string')
  }
  const names = arrayField(document.names, 'names')
  for (const name of names) {
    if (typeof name !== 'string') throw new SourceMapError('invalid-source-map', 'every name must be a string')
  }
  const sourcesContent = arrayField(document.sourcesContent, 'sourcesContent')
  if (sourcesContent.length > 0 && sourcesContent.length !== sources.length) {
    throw new SourceMapError('invalid-source-map', 'sourcesContent must be omitted or carry one entry per source')
  }
  const sourceRoot = typeof document.sourceRoot === 'string' ? document.sourceRoot : null
  const file = typeof document.file === 'string' ? document.file : null
  return {
    version: SOURCE_MAP_VERSION,
    file,
    sourceRoot,
    sources: [...sources],
    sourcesContent: sourcesContent.length > 0 ? [...sourcesContent] : null,
    names: [...names],
    mappings: parseMappings(document.mappings, sources, names),
  }
}

/**
 * Resolve the declared source path of one decoded segment.
 *
 * @param map - parsed map.
 * @param sourceIndex - index into the map sources.
 * @param resolveSource - optional resolver; returning null refuses the source.
 * @returns the resolved path, or null when the resolver refuses it.
 */
export function sourcePathFor(map, sourceIndex, resolveSource = undefined) {
  const source = map.sources[sourceIndex]
  if (source === undefined) return null
  if (typeof resolveSource === 'function') {
    const resolved = resolveSource(source, map)
    return typeof resolved === 'string' && resolved.length > 0 ? resolved : null
  }
  if (map.sourceRoot === null || map.sourceRoot.length === 0) return source
  return map.sourceRoot.endsWith('/') ? map.sourceRoot + source : map.sourceRoot + '/' + source
}

/**
 * Find the original position of one generated position.
 *
 * The lookup uses the greatest mapping whose generated column is not after the
 * queried column on the queried line, which is the Source Map v3 lookup rule.
 *
 * @param map - parsed map.
 * @param position - zero-based generated line and column.
 * @returns the original position (zero-based), or null when unmappable.
 */
export function originalPositionFor(map, position) {
  if (position === null || typeof position !== 'object') {
    throw new SourceMapError('invalid-position', 'a generated position is required')
  }
  const line = position.line
  const column = position.column
  if (!Number.isInteger(line) || line < 0) throw new SourceMapError('invalid-position', 'generated line must be a non-negative integer')
  if (!Number.isInteger(column) || column < 0) throw new SourceMapError('invalid-position', 'generated column must be a non-negative integer')
  const segments = map.mappings.get(line)
  if (segments === undefined) return null
  let match = null
  for (const segment of segments) {
    if (segment.generatedColumn > column) break
    match = segment
  }
  if (match === null || match.sourceIndex === undefined) return null
  const name = match.nameIndex === null ? null : (map.names[match.nameIndex] ?? null)
  return {
    sourceIndex: match.sourceIndex,
    source: map.sources[match.sourceIndex],
    line: match.originalLine,
    column: match.originalColumn,
    name,
  }
}

/**
 * Require an original position, throwing an explicit error when unmappable.
 * @param map - parsed map.
 * @param position - zero-based generated position.
 * @returns the original position.
 */
export function requireOriginalPosition(map, position) {
  const original = originalPositionFor(map, position)
  if (original === null) {
    throw new SourceMapError('unmappable-position', 'generated position ' + String(position.line) + ':' + String(position.column) + ' has no source mapping')
  }
  return original
}

/**
 * Compute the offset at which every source line starts.
 * @param source - source text.
 * @returns one zero-based offset per line.
 */
export function computeLineStarts(source) {
  const starts = [0]
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') starts.push(index + 1)
  }
  return starts
}

/**
 * Convert a zero-based offset into a zero-based line/column position.
 *
 * @param lineStarts - line start offsets from computeLineStarts.
 * @param sourceLength - total source length, so the end offset is accepted.
 * @param offset - zero-based offset; sourceLength means just after the last character.
 * @returns the zero-based position.
 */
export function positionAtOffset(lineStarts, sourceLength, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset > sourceLength) {
    throw new SourceMapError('invalid-offset', 'offset ' + String(offset) + ' is outside the source range 0..' + String(sourceLength))
  }
  let low = 0
  let high = lineStarts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (lineStarts[middle] <= offset) low = middle
    else high = middle - 1
  }
  return { line: low, column: offset - lineStarts[low] }
}

/**
 * Build a reusable offset to position mapper for one source text.
 *
 * @param source - source text.
 * @returns a function converting a zero-based offset into a zero-based position.
 */
export function createOffsetMapper(source) {
  const lineStarts = computeLineStarts(source)
  return offset => positionAtOffset(lineStarts, source.length, offset)
}

/**
 * Convert one zero-based offset into a zero-based position.
 * @param source - source text.
 * @param offset - zero-based offset.
 * @returns the zero-based position.
 */
export function offsetToPosition(source, offset) {
  return createOffsetMapper(source)(offset)
}
