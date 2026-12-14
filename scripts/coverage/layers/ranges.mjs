/**
 * Range to Istanbul conversion shared by the raw V8 and CDP layers.
 *
 * V8 reports block coverage as nested offset ranges: the first range of a
 * function is the whole function, later ranges are blocks whose count is how
 * often that block executed. This module flattens the range tree into disjoint
 * intervals (innermost range wins), canonicalizes them into one object per
 * non-blank source line inside a function range, and builds the Istanbul maps
 * from source positions.
 *
 * Three facts drive that canonicalization: V8 emits a block range only when
 * the block's count differs from its parent, so the interval split depends on
 * which branch a particular run took; a raw per-run statement map is therefore
 * not stable and two complementary runs could not be summed; and the set of
 * source lines inside the same function set is stable. One object per line is
 * coarser than a full statement graph, so two branches written on one line
 * share an object, but the layer never claims a branch identity it cannot
 * observe.
 *
 * @module scripts/coverage/layers/ranges
 */

import { computeLineStarts } from './source-map.mjs'

/** Return the index of the first line start at or after one offset. */
function firstLineAtOrAfter(lineStarts, offset) {
  let low = 0
  let high = lineStarts.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (lineStarts[middle] < offset) low = middle + 1
    else high = middle
  }
  return low
}

/** Return the coverage count of the interval containing one offset. */
function countAtOffset(intervals, offset) {
  if (intervals.length === 0) return 0
  let low = 0
  let high = intervals.length - 1
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const interval = intervals[middle]
    if (offset < interval.startOffset) high = middle - 1
    else if (offset >= interval.endOffset) low = middle + 1
    else return interval.count
  }
  return 0
}

/**
 * Build one canonical statement per covered source line.
 *
 * V8 emits a block range only when a block's count differs from its parent, so
 * the set of range boundaries depends on which branch the run happened to take.
 * Two complementary runs of one script therefore describe the same coverage
 * with different interval splits and could never be summed. This function
 * canonicalizes to one object per non-blank source line inside the script's
 * function ranges: the line set depends only on the script and the function set,
 * and the count of each line is the count of the innermost range containing the
 * line start. Two runs of the same script with the same function set then
 * produce byte-identical statement maps and additive counts.
 *
 * The trade-off is line granularity: two branches written on one source line
 * share one object. The layer reports this contract explicitly and never claims
 * per-branch identity it cannot observe.
 *
 * @param options - canonicalization inputs.
 * @param options.source - the script source text.
 * @param options.intervals - flattened disjoint intervals from flattenRanges.
 * @param options.functionRanges - outer function ranges from the raw coverage.
 * @returns one object per non-blank line inside a function range.
 */
export function lineObjectsFromRanges({ source, intervals, functionRanges }) {
  const lineStarts = computeLineStarts(source)
  const included = new Set()
  for (const range of functionRanges) {
    if (!Number.isInteger(range.startOffset) || !Number.isInteger(range.endOffset)) continue
    let index = firstLineAtOrAfter(lineStarts, range.startOffset)
    while (index < lineStarts.length && lineStarts[index] < range.endOffset) {
      included.add(index)
      index += 1
    }
  }
  const objects = []
  for (const line of [...included].sort((left, right) => left - right)) {
    const startOffset = lineStarts[line]
    const endOffset = line + 1 < lineStarts.length ? lineStarts[line + 1] : source.length
    const lineText = source.slice(startOffset, endOffset)
    if (!/\S/u.test(lineText)) continue
    const withoutNewline = lineText.endsWith('\n') ? lineText.slice(0, -1) : lineText
    const content = withoutNewline.endsWith('\r') ? withoutNewline.slice(0, -1) : withoutNewline
    objects.push({
      startOffset,
      endOffset,
      start: { line: line + 1, column: 0 },
      end: { line: line + 1, column: Math.max(1, content.length) },
      count: countAtOffset(intervals, startOffset),
    })
  }
  return objects
}
/** Compare two zero-based positions. */
function comparePosition(left, right) {
  if (left.line !== right.line) return left.line - right.line
  return left.column - right.column
}

/**
 * Consume one pending range at one interval boundary.
 *
 * Ranges are sorted by start offset; a candidate whose start lies before the
 * current boundary cannot contribute to it and is dropped. Otherwise an
 * extending candidate is recorded as a non-laminar overlap warning before it
 * becomes the active innermost range.
 * @param valid - ranges sorted by start offset.
 * @param next - index of the pending candidate.
 * @param start - current interval boundary.
 * @param active - active range stack.
 * @param warnings - accumulated warnings.
 * @returns the next pending index.
 */
export function consumePendingRange(valid, next, start, active, warnings) {
  const candidate = valid[next]
  const following = next + 1
  if (candidate.startOffset < start) return following
  if (active.length > 0 && candidate.endOffset > active[active.length - 1].endOffset) {
    warnings.push({ code: 'overlapping-ranges', detail: 'ranges are not laminar at offset ' + String(candidate.startOffset) })
  }
  active.push(candidate)
  return following
}

/**
 * Flatten nested V8 ranges into disjoint intervals.
 *
 * Every boundary of every range is an interval boundary; the count of an
 * interval is the count of the innermost range covering it (zero outside every
 * range). Adjacent intervals with the same count are merged so a statement is
 * a maximal executed or unexecuted span.
 *
 * @param ranges - V8 ranges with startOffset, endOffset and count.
 * @returns the disjoint intervals and any non-laminar overlap warnings.
 */
export function flattenRanges(ranges) {
  const valid = []
  const warnings = []
  for (const range of ranges ?? []) {
    if (range === null || typeof range !== 'object') continue
    const startOffset = range.startOffset
    const endOffset = range.endOffset
    const count = range.count
    if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset) || !Number.isInteger(count)) {
      warnings.push({ code: 'invalid-range', detail: 'range offsets and count must be integers: ' + JSON.stringify(range) })
      continue
    }
    if (startOffset < 0 || endOffset <= startOffset || count < 0) {
      warnings.push({ code: 'invalid-range', detail: 'range offsets must be ordered and the count non-negative: ' + JSON.stringify(range) })
      continue
    }
    valid.push({ startOffset, endOffset, count })
  }
  if (valid.length === 0) return { intervals: [], warnings }
  valid.sort((left, right) => left.startOffset - right.startOffset || right.endOffset - left.endOffset)
  const points = [...new Set(valid.flatMap(range => [range.startOffset, range.endOffset]))].sort((left, right) => left - right)
  const intervals = []
  const active = []
  let next = 0
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]
    const end = points[index + 1]
    while (active.length > 0 && active[active.length - 1].endOffset <= start) active.pop()
    while (next < valid.length && valid[next].startOffset <= start) {
      next = consumePendingRange(valid, next, start, active, warnings)
    }
    const count = active.length > 0 ? active[active.length - 1].count : 0
    // One statement per elementary interval: the interval boundaries are the
    // script's range boundaries, which are identical for every run of the same
    // script, so two runs of one file produce byte-identical statement maps and
    // their counts can be summed. Merging neighbours by count would make the
    // map depend on which branch this run happened to take.
    intervals.push({ startOffset: start, endOffset: end, count })
  }
  return { intervals, warnings }
}

/** Build the stable position key of one location pair. */
function locationKey(start, end) {
  return String(start.line) + ':' + String(start.column) + ':' + String(end.line) + ':' + String(end.column)
}

/** Compare two Istanbul location pairs. */
function compareLocations(left, right) {
  const start = comparePosition(left.start, right.start)
  if (start !== 0) return start
  return comparePosition(left.end, right.end)
}

/**
 * Build one canonical Istanbul file entry from statements and functions.
 *
 * Statements are deduplicated by source range and sorted by position, so the
 * numeric Istanbul ids are a deterministic function of the source positions and
 * two runs of the same file produce identical maps. Branch coverage is left
 * empty: raw V8 block coverage carries no branch identity, and inventing one
 * would be false precision.
 *
 * @param options - entry inputs.
 * @param options.statements - statement objects with start, end (one-based lines) and count.
 * @param options.functions - function objects with name, decl and count.
 * @returns the Istanbul file coverage entry.
 */
export function buildIstanbulEntry({ statements = [], functions = [] } = {}) {
  const statementByKey = new Map()
  for (const statement of statements) {
    if (statement === null || typeof statement !== 'object') continue
    const start = statement.start
    const end = statement.end
    if (!isPosition(start) || !isPosition(end)) continue
    const key = locationKey(start, end)
    const existing = statementByKey.get(key)
    if (existing === undefined || statement.count > existing.count) {
      statementByKey.set(key, { start: { line: start.line, column: start.column }, end: { line: end.line, column: end.column }, count: statement.count })
    }
  }
  const sortedStatements = [...statementByKey.values()].sort(compareLocations)
  const statementMap = {}
  const s = {}
  for (let index = 0; index < sortedStatements.length; index += 1) {
    const statement = sortedStatements[index]
    statementMap[String(index)] = { start: statement.start, end: statement.end }
    s[String(index)] = statement.count
  }
  const functionByKey = new Map()
  for (const fn of functions) {
    if (fn === null || typeof fn !== 'object') continue
    const decl = fn.decl
    if (!isLocation(decl)) continue
    const key = locationKey(decl.start, decl.end)
    const existing = functionByKey.get(key)
    if (existing === undefined || fn.count > existing.count) {
      functionByKey.set(key, { name: typeof fn.name === 'string' && fn.name.length > 0 ? fn.name : null, decl: { start: decl.start, end: decl.end }, count: fn.count })
    }
  }
  const sortedFunctions = [...functionByKey.values()].sort((left, right) => compareLocations(left.decl, right.decl))
  const fnMap = {}
  const f = {}
  for (let index = 0; index < sortedFunctions.length; index += 1) {
    const fn = sortedFunctions[index]
    const id = String(index)
    fnMap[id] = { name: fn.name ?? '(anonymous_' + id + ')', decl: fn.decl, loc: fn.decl, line: fn.decl.start.line }
    f[id] = fn.count
  }
  return { statementMap, s, branchMap: {}, b: {}, fnMap, f }
}

/** Whether one value is an Istanbul position. */
function isPosition(position) {
  return position !== null && typeof position === 'object' && Number.isInteger(position.line) && position.line >= 1 && Number.isInteger(position.column) && position.column >= 0
}

/** Whether one value is an Istanbul location. */
function isLocation(location) {
  return location !== null && typeof location === 'object' && isPosition(location.start) && isPosition(location.end) && comparePosition(location.start, location.end) <= 0
}

/**
 * Build one statement from generated offsets and a position mapper.
 * @param offsetToPosition - zero-based offset to zero-based position mapper.
 * @param startOffset - inclusive start offset.
 * @param endOffset - exclusive end offset.
 * @param count - hit count.
 * @returns the statement in one-based-line Istanbul coordinates.
 */
export function statementFromOffsets(offsetToPosition, startOffset, endOffset, count) {
  const start = offsetToPosition(startOffset)
  const end = offsetToPosition(endOffset)
  return { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column }, count }
}

/**
 * Map one generated interval through a source map into original coordinates.
 *
 * A range whose start or end is unmappable, whose endpoints resolve to
 * different sources, or whose source cannot be resolved is reported as
 * unmappable instead of being guessed.
 * @param options - mapping inputs.
 * @param options.map - parsed Source Map v3 document.
 * @param options.offsetToPosition - zero-based generated offset mapper.
 * @param options.startOffset - inclusive generated start offset.
 * @param options.endOffset - exclusive generated end offset.
 * @param options.count - hit count.
 * @param options.resolveSource - source index resolver returning a file or null.
 * @returns the mapped statement or an explicit unmappable reason.
 */
export function mappedStatement({ map, offsetToPosition, startOffset, endOffset, count, resolveSource }) {
  const generatedStart = offsetToPosition(startOffset)
  const lastOffset = Math.max(startOffset, endOffset - 1)
  const generatedEnd = offsetToPosition(lastOffset)
  const endpoints = resolveOriginalEndpoints(map, generatedStart, generatedEnd)
  if (!endpoints.ok) return endpoints
  const { originalStart, originalEnd } = endpoints
  if (originalStart.sourceIndex !== originalEnd.sourceIndex) return { ok: false, code: 'range-spans-sources', detail: 'a range maps across two source files' }
  const file = resolveSource(originalStart.sourceIndex)
  if (file === null) return { ok: false, code: 'unresolved-source', detail: String(originalStart.source) }
  let end = { line: originalEnd.line + 1, column: originalEnd.column + 1 }
  const start = { line: originalStart.line + 1, column: originalStart.column }
  if (comparePosition({ line: end.line - 1, column: end.column }, { line: start.line - 1, column: start.column }) < 0) {
    end = { line: start.line, column: start.column }
  }
  return { ok: true, file, statement: { start, end, count } }
}

/**
 * Resolve both original endpoints of one generated range.
 *
 * The start is resolved first so an unmappable point is reported with the exact
 * endpoint that refused it; a non-null start does not by itself prove the end
 * is mappable, so both are checked before any source is selected.
 * @param map - parsed Source Map v3 document.
 * @param generatedStart - zero-based generated start position.
 * @param generatedEnd - zero-based generated end position.
 * @returns the endpoints, or the explicit refusal reason.
 */
export function resolveOriginalEndpoints(map, generatedStart, generatedEnd) {
  const originalStart = originalForGeneratedPosition(map, generatedStart)
  if (originalStart === null) return { ok: false, code: 'unmappable-range-start', detail: 'generated ' + String(generatedStart.line) + ':' + String(generatedStart.column) }
  const originalEnd = originalForGeneratedPosition(map, generatedEnd)
  if (originalEnd === null) return { ok: false, code: 'unmappable-range-end', detail: 'generated ' + String(generatedEnd.line) + ':' + String(generatedEnd.column) }
  return { ok: true, originalStart, originalEnd }
}

/** Resolve one original position without throwing, so callers can record it. */
/**
 * Find the original position of one generated position.
 *
 * The exact Source Map v3 lookup takes the greatest mapping at or before the
 * generated column. A generated range often starts at line indentation, which
 * carries no mapping of its own; the fallback takes the first mapping on the
 * same line, then the last mapping of a previous line, so a statement that
 * starts at a token still resolves to the original token instead of being
 * discarded. A line with no mapping anywhere returns null explicitly.
 */
function originalForGeneratedPosition(map, position) {
  const segments = map.mappings.get(position.line)
  if (segments !== undefined) {
    let match = null
    for (const segment of segments) {
      if (segment.generatedColumn > position.column) break
      if (segment.sourceIndex !== undefined) match = segment
    }
    if (match !== null) return mappedOriginal(map, match)
    for (const segment of segments) {
      if (segment.sourceIndex !== undefined) return mappedOriginal(map, segment)
    }
  }
  for (let line = position.line - 1; line >= 0; line -= 1) {
    const previous = map.mappings.get(line)
    if (previous === undefined) continue
    for (let index = previous.length - 1; index >= 0; index -= 1) {
      if (previous[index].sourceIndex !== undefined) return mappedOriginal(map, previous[index])
    }
  }
  return null
}

/** Convert one decoded segment into an original position. */
function mappedOriginal(map, segment) {
  return { sourceIndex: segment.sourceIndex, source: map.sources[segment.sourceIndex], line: segment.originalLine, column: segment.originalColumn }
}

/**
 * Build the function entries of one script from its V8 function list.
 * @param functions - V8 functions array.
 * @param offsetToPosition - zero-based generated offset mapper.
 * @returns function objects with name, declaration location and count.
 */
export function functionsFromOffsets(functions, offsetToPosition) {
  const result = []
  for (const fn of functions ?? []) {
    if (fn === null || typeof fn !== 'object' || !Array.isArray(fn.ranges) || fn.ranges.length === 0) continue
    const outer = fn.ranges[0]
    if (outer === null || typeof outer !== 'object' || !Number.isInteger(outer.startOffset) || !Number.isInteger(outer.endOffset)) continue
    if (outer.endOffset <= outer.startOffset) continue
    const start = offsetToPosition(outer.startOffset)
    const end = offsetToPosition(outer.endOffset)
    result.push({
      name: typeof fn.functionName === 'string' && fn.functionName.length > 0 ? fn.functionName : null,
      decl: { start: { line: start.line + 1, column: start.column }, end: { line: end.line + 1, column: end.column } },
      count: Number.isInteger(outer.count) && outer.count >= 0 ? outer.count : 0,
    })
  }
  return result
}

/** Re-export the source-map original position lookup for callers of this module. */
export { originalPositionFor } from './source-map.mjs'
