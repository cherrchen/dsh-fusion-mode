#!/usr/bin/env node
/**
 * Changed-code coverage.
 *
 * A whole-repository percentage cannot prove that the code this change added is
 * executed. This command judges the change itself: it intersects the added
 * lines of the base to candidate diff with the canonical coverage objects of a
 * verified run and reports four independent verdicts:
 *
 *   - Changed Statements: statements whose range intersects an added line, so
 *     a multi-line expression or function is judged as a range and not by its
 *     start line alone;
 *   - Changed Branch Locations: every branch location is judged separately, so
 *     two locations of one branch on the same line are two obligations;
 *   - Changed Functions: function declarations whose range intersects added
 *     lines;
 *   - Changed Executable Lines: executable lines (statement start lines) among
 *     the added lines.
 *
 * Added files owe their whole object set. Deleted files are recorded as a
 * deletion fact and never produce an uncovered object. A changed file could
 * not be judged (no coverage entry, an unmappable source-map position, a
 * report whose identity cannot be verified) is reported as UNVERIFIED and
 * blocks a clean verdict instead of passing silently. A zero denominator is
 * reported as no obligations, never as 100%.
 *
 * Usage:
 *   node scripts/coverage/diff-coverage.mjs --base <rev> [--candidate <rev|worktree>]
 *     [--report-dir coverage] [--json] [--source-map <generated>=<mapFile>]
 *
 * Exit codes: 0 clean, 1 uncovered, 2 invalid or unverifiable, 3 diagnostic-only
 * (a non-formal run may be judged only with --allow-diagnostic and never passes).
 *
 * @module scripts/coverage/diff-coverage
 */

import { existsSync, readFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { extractCoverageObjects, statementKey, branchKey, functionKey } from './coverage-objects.mjs'
import { validateCoverageEntry, normalizeReportForMerge } from './merge.mjs'
import { collectSourceChanges, WORKTREE } from './source-diff.mjs'
import { verifyRunManifest } from './run-manifest.mjs'
import { loadManifest, resolveScope } from './scope.mjs'
import { originalPositionFor, parseSourceMap } from './layers/source-map.mjs'

/** Verdict names of one changed-code coverage judgement. */
export const DIFF_VERDICTS = Object.freeze({
  CLEAN: 'CLEAN',
  UNCOVERED: 'UNCOVERED',
  UNVERIFIED: 'UNVERIFIED',
  INVALID: 'INVALID',
  DIAGNOSTIC: 'DIAGNOSTIC',
})

/** Process exit code per verdict: 0 clean, 1 uncovered, 2 invalid or unverifiable, 3 diagnostic-only. */
export const DIFF_EXIT_CODES = Object.freeze({
  CLEAN: 0,
  UNCOVERED: 1,
  UNVERIFIED: 2,
  INVALID: 2,
  DIAGNOSTIC: 3,
})

/** The four independent judgement objects. */
export const DIFF_METRICS = ['statements', 'branches', 'functions', 'lines']

/** Executable source extensions a changed file must have to be judged. */
const EXECUTABLE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])

/** Whether one changed file is executable source. */
function isExecutableSource(file) {
  return EXECUTABLE_EXTENSIONS.has(extname(file).toLowerCase())
}

/** Whether a source range touches any of the added lines. */
/** Last line actually included by one range; an end at column 0 is exclusive. */
function lastIncludedLine(end) {
  return end.column === 0 ? end.line - 1 : end.line
}

/** Whether a source range touches any of the added lines. */
function rangeIntersectsLines(start, end, lines) {
  if (lines.size === 0) return false
  const first = start.line
  const last = Math.max(first, lastIncludedLine(end))
  for (const line of lines) {
    if (line >= first && line <= last) return true
  }
  return false
}

/** Coerce a line collection into a set of positive integers. */
function lineSet(value) {
  const lines = new Set()
  if (value === undefined || value === null) return lines
  for (const raw of value) {
    const line = Number(raw)
    if (Number.isInteger(line) && line > 0) lines.add(line)
  }
  return lines
}

/**
 * Normalize any supported change representation into one map.
 *
 * Accepts a map from file to change evidence, the result of
 * collectSourceChanges, or a plain object. Kept separate from Git so tests can
 * inject synthetic changes without a repository.
 * @param changes - change evidence.
 * @returns a map from candidate path to normalized change evidence.
 */
export function normalizeChanges(changes) {
  const result = new Map()
  let entries
  if (changes instanceof Map) entries = [...changes.entries()]
  else if (changes !== null && typeof changes === 'object' && changes.files instanceof Map) entries = [...changes.files.entries()]
  else if (changes !== null && typeof changes === 'object') entries = Object.entries(changes)
  else throw new Error('change evidence must be a map, a collectSourceChanges result or a plain object')
  for (const [file, entry] of entries) {
    if (typeof file !== 'string' || file.length === 0) continue
    const status = entry?.status
    result.set(file, {
      file,
      status: typeof status === 'string' ? status : 'modified',
      basePath: typeof entry?.basePath === 'string' ? entry.basePath : null,
      addedLines: lineSet(entry?.addedLines),
      deletedLines: lineSet(entry?.deletedLines),
      hunks: Array.isArray(entry?.hunks) ? entry.hunks : [],
    })
  }
  return result
}

/** Build the unified object view of one Istanbul file entry. */
function objectsFromEntry(entry) {
  const extracted = extractCoverageObjects(entry)
  return {
    statements: extracted.statements.objects.map(object => ({ key: object.key, start: object.start, end: object.end, count: object.count, covered: object.covered })),
    branches: extracted.branches.objects.map(object => ({ key: object.key, line: object.line, type: object.type, location: object.location, count: object.count, covered: object.covered })),
    functions: extracted.functions.objects.map(object => ({ key: object.key, start: object.start, end: object.end, count: object.count, covered: object.covered })),
  }
}

/** Derive executable line objects from statement objects. */
function linesFromStatements(statements) {
  const byLine = new Map()
  for (const statement of statements) {
    const line = statement.start.line
    const count = statement.count
    byLine.set(line, Math.max(byLine.get(line) ?? 0, count))
  }
  return [...byLine.entries()].sort((left, right) => left[0] - right[0]).map(([line, count]) => ({ key: String(line), line, count, covered: count > 0 }))
}

/** Merge one object view into a per-file object map. */
function mergeObjectView(target, source) {
  target.statements.push(...source.statements)
  target.branches.push(...source.branches)
  target.functions.push(...source.functions)
}

/** Convert one Istanbul position (one-based line) into a Source Map position. */
function toGeneratedPosition(position) {
  return { line: position.line - 1, column: Number.isInteger(position.column) ? position.column : 0 }
}

/**
 * Map one coverage entry expressed in generated coordinates into source objects.
 *
 * Every statement, branch location and function declaration is mapped through
 * the real Source Map v3 document. An object whose start or end has no reliable
 * original position, or whose endpoints land in different source files, is
 * reported as unmappable instead of being attributed to a guessed line.
 * @param options - mapping inputs.
 * @param options.generatedKey - report key of the generated file.
 * @param options.entry - file coverage entry in generated coordinates.
 * @param options.map - parsed Source Map v3 document.
 * @param options.resolveSource - maps a source index to a repository-relative file or null.
 * @returns per-file object views and the unmappable objects.
 */
export function mapEntryToOriginal({ generatedKey, entry, map, resolveSource }) {
  const files = new Map()
  const unmappable = []
  const viewFor = file => {
    if (!files.has(file)) files.set(file, { statements: [], branches: [], functions: [] })
    return files.get(file)
  }
  const mapPosition = position => {
    const original = originalPositionFor(map, toGeneratedPosition(position))
    if (original === null) return null
    const file = resolveSource(original.sourceIndex, original)
    if (file === null) return null
    return { file, line: original.line + 1, column: original.column }
  }
  const mapRange = (start, end) => {
    const mappedStart = mapPosition(start)
    const mappedEnd = mapPosition(end)
    if (mappedStart === null || mappedEnd === null) return null
    if (mappedStart.file !== mappedEnd.file) return null
    return { file: mappedStart.file, start: { line: mappedStart.line, column: mappedStart.column }, end: { line: mappedEnd.line, column: mappedEnd.column } }
  }
  for (const [id, mapEntry] of Object.entries(entry.statementMap ?? {})) {
    const mapped = mapRange(mapEntry.start, mapEntry.end)
    if (mapped === null) {
      unmappable.push({ generatedKey, kind: 'statement', id, reason: 'no-reliable-original-range' })
      continue
    }
    const count = entry.s?.[id] ?? 0
    viewFor(mapped.file).statements.push({ key: statementKey(mapEntry), start: mapped.start, end: mapped.end, count, covered: count > 0 })
  }
  for (const [id, mapEntry] of Object.entries(entry.branchMap ?? {})) {
    const counts = entry.b?.[id] ?? []
    const locations = Array.isArray(mapEntry.locations) ? mapEntry.locations : []
    for (let index = 0; index < locations.length; index += 1) {
      const mapped = mapRange(locations[index].start, locations[index].end)
      if (mapped === null) {
        unmappable.push({ generatedKey, kind: 'branch-location', id, locationIndex: index, reason: 'no-reliable-original-range' })
        continue
      }
      const count = counts[index] ?? 0
      viewFor(mapped.file).branches.push({ key: branchKey(mapEntry, index, locations[index]), line: mapped.start.line, type: mapEntry.type, location: { start: mapped.start, end: mapped.end }, count, covered: count > 0 })
    }
  }
  for (const [id, mapEntry] of Object.entries(entry.fnMap ?? {})) {
    const declaration = mapEntry.decl
    if (declaration === undefined) continue
    const mapped = mapRange(declaration.start, declaration.end)
    if (mapped === null) {
      unmappable.push({ generatedKey, kind: 'function', id, reason: 'no-reliable-original-range' })
      continue
    }
    const count = entry.f?.[id] ?? 0
    viewFor(mapped.file).functions.push({ key: functionKey(mapEntry), start: mapped.start, end: mapped.end, count, covered: count > 0 })
  }
  for (const view of files.values()) view.lines = linesFromStatements(view.statements)
  return { files, unmappable }
}

/** Judge one file's objects against its change evidence. */
function judgeFileObjects({ file, change, objects }) {
  const addedLines = change.addedLines
  const isAdded = change.status === 'added'
  const select = (start, end) => isAdded || rangeIntersectsLines(start, end, addedLines)
  const obligations = {
    statements: objects.statements.filter(object => select(object.start, object.end)),
    branches: objects.branches.filter(object => select(object.location.start, object.location.end)),
    functions: objects.functions.filter(object => select(object.start, object.end)),
    lines: objects.lines.filter(object => isAdded || addedLines.has(object.line)),
  }
  const uncovered = {}
  const totals = {}
  for (const metric of DIFF_METRICS) {
    uncovered[metric] = obligations[metric].filter(object => !object.covered)
    totals[metric] = { total: obligations[metric].length, covered: obligations[metric].length - uncovered[metric].length }
  }
  return { file, status: change.status, basePath: change.basePath, addedLines: [...addedLines].length, obligations, uncovered, totals }
}

/**
 * Judge changed-code coverage from synthetic or collected change evidence.
 *
 * This function is the whole judgement and has no Git dependency, so tests can
 * inject exact change evidence. The CLI feeds it the result of
 * collectSourceChanges and a run-manifest-verified coverage report.
 * @param options - judgement inputs.
 * @param options.changes - change evidence map or collectSourceChanges result.
 * @param options.coverage - Istanbul coverage object keyed by absolute or repository-relative paths.
 * @param options.repoRoot - repository root.
 * @param options.scopeFiles - files the coverage domain may describe; others are skipped.
 * @param options.sourceMaps - map from generated coverage key to `{map, resolveSource}`.
 * @param options.identityProblems - report identity problems that invalidate the judgement.
 * @returns the judgement result.
 */
export function judgeDiffCoverage({ changes, coverage, repoRoot = process.cwd(), scopeFiles = undefined, sourceMaps = new Map(), identityProblems = [], forceDiagnostic = false }) {
  const invalid = [...identityProblems]
  const unverified = []
  const unmappable = []
  const normalChanges = normalizeChanges(changes)
  const normalizedCoverage = normalizeReportForMerge(coverage, {
    repoRoot,
    knownFiles: scopeFiles === undefined ? undefined : [...scopeFiles],
    strict: true,
  })
  for (const problem of normalizedCoverage.problems) invalid.push(problem)
  const objectsByFile = new Map()
  for (const [key, entry] of normalizedCoverage.files) {
    const structureProblems = validateCoverageEntry(key, entry)
    if (structureProblems.length > 0) {
      for (const problem of structureProblems) invalid.push(problem)
      continue
    }
    const mapSpec = sourceMaps instanceof Map ? sourceMaps.get(key) : sourceMaps[key]
    if (mapSpec !== undefined && mapSpec !== null) {
      const map = mapSpec.map ?? mapSpec
      const resolveSource = mapSpec.resolveSource ?? ((sourceIndex) => {
        const source = map.sources[sourceIndex]
        return typeof source === 'string' && source.length > 0 ? source : null
      })
      const mapped = mapEntryToOriginal({ generatedKey: key, entry, map, resolveSource })
      unmappable.push(...mapped.unmappable)
      for (const [file, view] of mapped.files) {
        const existing = objectsByFile.get(file)
        if (existing === undefined) objectsByFile.set(file, view)
        else mergeObjectView(existing, view)
      }
      continue
    }
    objectsByFile.set(key, objectsFromEntry(entry))
  }
  for (const view of objectsByFile.values()) {
    if (view.lines === undefined) view.lines = linesFromStatements(view.statements)
  }
  const files = []
  const deletions = []
  const skipped = []
  const seenDeleted = new Set()
  for (const [file, change] of normalChanges) {
    if (change.status === 'deleted') {
      deletions.push({ file, basePath: change.basePath, deletedLines: change.deletedLines.size })
      seenDeleted.add(file)
      if (objectsByFile.has(file)) invalid.push({ code: 'deleted-file-present-in-report', file, detail: 'the coverage report still measures a file the candidate deleted' })
      continue
    }
    if (!['added', 'modified', 'renamed', 'copied'].includes(change.status)) {
      invalid.push({ code: 'unknown-change-status', file, status: change.status })
      continue
    }
    if (scopeFiles !== undefined && !scopeFiles.has(file)) {
      skipped.push({ file, reason: 'out-of-scope-file' })
      continue
    }
    if (!isExecutableSource(file)) {
      skipped.push({ file, reason: 'non-executable-file' })
      continue
    }
    const objects = objectsByFile.get(file)
    if (objects === undefined) {
      unverified.push({ file, code: 'missing-coverage-entry', detail: 'a changed executable file has no coverage entry to judge' })
      continue
    }
    files.push(judgeFileObjects({ file, change, objects }))
  }
  for (const unmapped of unmappable) unverified.push({ file: unmapped.generatedKey, code: 'unmappable-position', detail: 'a ' + unmapped.kind + ' could not be mapped: ' + unmapped.reason })
  const totals = {}
  const uncovered = {}
  for (const metric of DIFF_METRICS) {
    let total = 0
    let covered = 0
    const list = []
    for (const file of files) {
      total += file.totals[metric].total
      covered += file.totals[metric].covered
      for (const object of file.uncovered[metric]) list.push({ file: file.file, metric, ...object })
    }
    totals[metric] = { total, covered, uncovered: total - covered }
    uncovered[metric] = list
  }
  const hasUncovered = DIFF_METRICS.some(metric => uncovered[metric].length > 0)
  const zeroDenominator = DIFF_METRICS.every(metric => totals[metric].total === 0)
  let verdict = DIFF_VERDICTS.CLEAN
  if (invalid.length > 0) verdict = DIFF_VERDICTS.INVALID
  else if (forceDiagnostic) verdict = DIFF_VERDICTS.DIAGNOSTIC
  else if (unverified.length > 0) verdict = DIFF_VERDICTS.UNVERIFIED
  else if (hasUncovered) verdict = DIFF_VERDICTS.UNCOVERED
  const percentages = {}
  for (const metric of DIFF_METRICS) {
    const total = totals[metric].total
    percentages[metric] = total === 0 ? null : Math.round((totals[metric].covered / total) * 1000000) / 10000
  }
  return {
    verdict,
    exitCode: DIFF_EXIT_CODES[verdict],
    zeroDenominator,
    totals,
    percentages,
    uncovered,
    files,
    deletions,
    unverified,
    unmappable,
    invalid,
    skipped,
    changeCounts: {
      added: [...normalChanges.values()].filter(change => change.status === 'added').length,
      modified: [...normalChanges.values()].filter(change => change.status === 'modified').length,
      renamed: [...normalChanges.values()].filter(change => change.status === 'renamed' || change.status === 'copied').length,
      deleted: deletions.length,
      skipped: skipped.length,
    },
  }
}

/**
 * Build a well-formed empty judgement for the invalid / unreadable path.
 *
 * The renderer and the JSON consumer both require the four metric totals, so an
 * invalid run still reports zero obligations instead of a malformed object.
 * @param options - invalid evidence.
 * @param options.invalid - invalid findings.
 * @returns the empty judgement.
 */
export function emptyDiffResult({ invalid = [] } = {}) {
  const totals = {}
  const percentages = {}
  const uncovered = {}
  for (const metric of DIFF_METRICS) {
    totals[metric] = { total: 0, covered: 0, uncovered: 0 }
    percentages[metric] = null
    uncovered[metric] = []
  }
  return {
    verdict: DIFF_VERDICTS.INVALID,
    exitCode: DIFF_EXIT_CODES.INVALID,
    zeroDenominator: false,
    totals,
    percentages,
    uncovered,
    files: [],
    deletions: [],
    unverified: [],
    unmappable: [],
    invalid,
    skipped: [],
    changeCounts: { added: 0, modified: 0, renamed: 0, deleted: 0, skipped: 0 },
  }
}

/**
 * Render one judgement payload as human-readable lines.
 *
 * The payload is the same object the JSON contract serialises, so the
 * diagnostic branch reads the verified manifest from it instead of a second,
 * possibly stale, source.
 * @param result - diff coverage payload (judgement fields plus `manifest`).
 * @returns human-readable lines.
 */
export function renderDiffCoverage(result) {
  const lines = []
  lines.push('changed-code coverage')
  lines.push('  changed files: ' + String(result.changeCounts.added) + ' added, ' + String(result.changeCounts.modified) + ' modified, ' + String(result.changeCounts.renamed) + ' renamed, ' + String(result.changeCounts.deleted) + ' deleted')
  for (const metric of DIFF_METRICS) {
    const total = result.totals[metric].total
    const covered = result.totals[metric].covered
    const pct = result.percentages[metric]
    lines.push('  ' + metric + ': ' + String(covered) + '/' + String(total) + (pct === null ? ' (no obligations)' : ' (' + pct.toFixed(2) + '%)'))
    for (const object of result.uncovered[metric].slice(0, 50)) {
      lines.push('    UNCOVERED ' + object.file + ' ' + String(object.key) + (object.line === undefined ? '' : ' line ' + String(object.line)))
    }
    if (result.uncovered[metric].length > 50) lines.push('    ... ' + String(result.uncovered[metric].length - 50) + ' more')
  }
  for (const deletion of result.deletions) lines.push('  DELETED ' + deletion.file + ' (' + String(deletion.deletedLines) + ' lines removed; no coverage obligation)')
  for (const entry of result.unverified) lines.push('  UNVERIFIED ' + entry.file + ': ' + String(entry.code) + (entry.detail === undefined ? '' : ' — ' + entry.detail))
  for (const entry of result.invalid) lines.push('  INVALID ' + JSON.stringify(entry))
  for (const entry of result.skipped) lines.push('  SKIPPED ' + entry.file + ': ' + entry.reason)
  if (result.verdict === DIFF_VERDICTS.DIAGNOSTIC) {
    const manifest = result.manifest ?? {}
    lines.push('diagnostic only: the coverage run is not formal-baseline eligible (test execution gate ' + String(manifest.testExecutionGate ?? 'NOT_RUN') + ', test suite completeness ' + String(manifest.testSuiteCompleteness ?? 'NOT_RUN') + ', coverage evidence integrity ' + String(manifest.coverageEvidenceIntegrity ?? 'NOT_RUN') + ', formal baseline eligibility ' + String(manifest.formalBaselineEligibility ?? 'NOT_RUN') + '); this judgement can never be reported as a clean gate')
  }
  lines.push('verdict: ' + result.verdict + ' (exit ' + String(result.exitCode) + ')')
  return lines
}

/**
 * Parse the diff coverage command line.
 * @param argv - arguments after the script path.
 * @returns the parsed options.
 */
export function parseDiffArgs(argv) {
  const options = { base: null, candidate: WORKTREE, reportDir: 'coverage', json: false, sourceMaps: [], allowDiagnostic: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--base') {
      options.base = argv[index + 1] ?? null
      index += 1
      continue
    }
    if (argument === '--candidate') {
      options.candidate = argv[index + 1] ?? WORKTREE
      index += 1
      continue
    }
    if (argument === '--report-dir') {
      options.reportDir = argv[index + 1] ?? 'coverage'
      index += 1
      continue
    }
    if (argument === '--source-map') {
      const specification = argv[index + 1] ?? ''
      const separator = specification.indexOf('=')
      if (separator <= 0) throw new Error('--source-map expects <generatedPath>=<mapFile>')
      options.sourceMaps.push({ generatedPath: specification.slice(0, separator), mapPath: specification.slice(separator + 1) })
      index += 1
      continue
    }
    if (argument === '--json') {
      options.json = true
      continue
    }
    if (argument === '--allow-diagnostic') {
      options.allowDiagnostic = true
      continue
    }
    throw new Error('unknown argument: ' + argument)
  }
  return options
}

/**
 * Load the coverage report of a verified run directory.
 * @param reportDir - absolute report directory.
 * @returns the parsed coverage and any read problem.
 */
export function readCoverageReport(reportDir) {
  const coveragePath = join(reportDir, 'coverage-final.json')
  if (!existsSync(coveragePath)) return { coverage: null, problems: [{ code: 'report-missing', file: coveragePath }] }
  try {
    return { coverage: JSON.parse(readFileSync(coveragePath, 'utf8')), problems: [] }
  } catch (error) {
    return { coverage: null, problems: [{ code: 'report-invalid', detail: String(error) }] }
  }
}

/**
 * Resolve the coverage scope of one repository.
 * @param repoRoot - repository root.
 * @returns the in-scope file set and any scope problem.
 */
export function loadReportScope(repoRoot) {
  try {
    const manifest = loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json'))
    const scope = resolveScope({ manifest, repoRoot })
    return { scopeFiles: new Set(scope.domains.flatMap(domain => domain.included)), problems: [] }
  } catch (error) {
    return { scopeFiles: null, problems: [{ code: 'scope-unavailable', detail: String(error) }] }
  }
}

/** Resolve the supplied source maps of one CLI run. */
export function loadCliSourceMaps({ repoRoot, specifications }) {
  const sourceMaps = new Map()
  if (specifications.length === 0) return sourceMaps
  for (const specification of specifications) {
    const mapFile = resolve(repoRoot, specification.mapPath)
    if (!existsSync(mapFile)) throw new Error('source map does not exist: ' + mapFile)
    const map = parseSourceMap(readFileSync(mapFile, 'utf8'))
    const resolveSource = sourceIndex => {
      const source = map.sources[sourceIndex]
      if (typeof source !== 'string' || source.length === 0) return null
      return source
    }
    sourceMaps.set(specification.generatedPath, { map, resolveSource })
  }
  return sourceMaps
}

/**
 * Run the changed-code coverage command line.
 *
 * The coverage report is consumed only through a verified run manifest: a
 * missing, invalidated, digest-mismatched or identity-stale manifest makes the
 * judgement invalid. The diff itself is read from Git; the candidate defaults
 * to the working tree.
 * @param options - execution inputs.
 * @param options.argv - arguments after the script path.
 * @param options.repoRoot - repository root (the command runs against this tree).
 * @param options.stdout - human-readable sink.
 * @param options.stderr - diagnostic sink.
 * @returns the process exit code.
 */
export function runDiffCoverageCli({ argv = process.argv.slice(2), repoRoot = process.cwd(), stdout = console.log, stderr = console.error } = {}) {
  let options
  try {
    options = parseDiffArgs(argv)
  } catch (error) {
    stderr('diff coverage invalid: ' + String(error))
    return 2
  }
  const invalid = []
  if (typeof options.base !== 'string' || options.base.length === 0) invalid.push({ code: 'invalid-argument', detail: '--base <revision> is required' })
  let changes
  if (invalid.length === 0) {
    try {
      changes = collectSourceChanges({ repoRoot, base: options.base, candidate: options.candidate })
    } catch (error) {
      invalid.push({ code: 'invalid-base', detail: String(error) })
    }
  }
  const reportDir = resolve(repoRoot, options.reportDir)
  let verification = null
  if (invalid.length === 0) {
    try {
      const relativeReportDir = relative(repoRoot, reportDir)
      verification = verifyRunManifest({ repoRoot, reportDir: relativeReportDir, requireFormal: false })
    } catch (error) {
      invalid.push({ code: 'manifest-unreadable', detail: String(error) })
    }
  }
  const diagnosticRun = verification !== null && verification.ok === true && verification.formal !== true && options.allowDiagnostic === true
  if (verification !== null && verification.ok !== true) {
    for (const problem of verification.problems) invalid.push(problem)
  } else if (verification !== null && verification.formal !== true && options.allowDiagnostic !== true) {
    invalid.push({
      code: 'test-gate-failed',
      detail: 'the coverage run is not formal-baseline eligible (test execution gate ' + String(verification.testExecutionGate) + ', test suite completeness ' + String(verification.testSuiteCompleteness) + ', formal baseline eligibility ' + String(verification.formalBaselineEligibility) + '); pass --allow-diagnostic to judge it as diagnostic evidence that can never pass',
    })
  }
  if (verification !== null && verification.ok === true && options.candidate !== WORKTREE) {
    const git = verification.manifest?.git ?? null
    if (git === null || git.dirty === true) invalid.push({ code: 'candidate-not-provable', detail: 'the verified report was produced from a dirty worktree, so it cannot prove an explicit candidate revision' })
    else if (typeof git.commit === 'string' && git.commit !== changes?.candidate) invalid.push({ code: 'candidate-identity-mismatch', detail: 'the verified report commit differs from the candidate revision' })
  }
  let coverage = null
  if (invalid.length === 0) {
    const report = readCoverageReport(reportDir)
    coverage = report.coverage
    invalid.push(...report.problems)
  }
  let scopeFiles
  let sourceMaps = new Map()
  if (invalid.length === 0) {
    const scope = loadReportScope(repoRoot)
    scopeFiles = scope.scopeFiles
    invalid.push(...scope.problems)
    try {
      sourceMaps = loadCliSourceMaps({ repoRoot, specifications: options.sourceMaps })
    } catch (error) {
      invalid.push({ code: 'source-map-invalid', detail: String(error) })
    }
  }
  const result = invalid.length > 0
    ? emptyDiffResult({ invalid })
    : judgeDiffCoverage({ changes, coverage, repoRoot, scopeFiles, sourceMaps, forceDiagnostic: diagnosticRun })
  const payload = {
    tool: 'diff-coverage',
    schemaVersion: 1,
    base: changes?.base ?? null,
    candidate: changes?.candidate ?? options.candidate,
    reportDir,
    manifest: verification === null ? null : { ok: verification.ok, formal: verification.formal, runId: verification.manifest?.runId ?? null, testExecutionGate: verification.testExecutionGate, testSuiteCompleteness: verification.testSuiteCompleteness, coverageEvidenceIntegrity: verification.coverageEvidenceIntegrity, formalBaselineEligibility: verification.formalBaselineEligibility, testPlan: verification.plan?.kind ?? 'unclassified', problems: verification.problems, formalProblems: verification.formalProblems ?? [] },
    ...result,
  }
  if (options.json) stdout(JSON.stringify(payload, null, 2))
  else {
    stdout('diff coverage base=' + String(payload.base) + ' candidate=' + String(payload.candidate))
    stdout('report: ' + reportDir + ' manifest=' + (verification !== null && verification.ok ? 'verified' : 'UNVERIFIED') + ' testExecutionGate=' + String(verification?.testExecutionGate ?? 'NOT_RUN'))
    for (const line of renderDiffCoverage(payload)) stdout(line)
  }
  return result.exitCode
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runDiffCoverageCli()
}
