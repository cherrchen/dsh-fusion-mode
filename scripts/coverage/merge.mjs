#!/usr/bin/env node
/**
 * Verified coverage merge and layered report assembly.
 *
 * A coverage number is only evidence for the exact source identity it was
 * produced from. This module makes that identity a hard precondition of every
 * merge:
 *
 *   - every input is verified against the TARGET source fingerprint, not
 *     merely against the other inputs, so two independently stale reports
 *     cannot combine into a plausible-looking result;
 *   - the transformation and mapping contract of every input is validated, and
 *     collectors whose position semantics are incompatible are refused;
 *   - report keys are normalized to repository-relative posix paths across
 *     checkout roots and Windows/POSIX forms, and unrecognizable, traversing,
 *     duplicate or out-of-scope paths are refused;
 *   - count structures are validated against their maps (ids, integer counts,
 *     branch concatenation), so a malformed counter can never enter the
 *     merged report;
 *   - identical reports are imported once, layer provenance is preserved, and
 *     only hit counts are summed - percentages are always recomputed from the
 *     summed counts and never averaged.
 *
 * The published result is a staging directory atomically renamed into place and
 * contains coverage-final.json, coverage-summary.json and merge-manifest.json;
 * a failed merge leaves no final report behind.
 *
 * Usage:
 *   node scripts/coverage/merge.mjs <reportDir>... [--out <dir>] [--target <dir>]
 *     [--target-identity <file>] [--input <layer>=<dir>] [--allow-platform-merge] [--json]
 *
 * @module scripts/coverage/merge
 */

import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, loadManifest, resolveScope } from './scope.mjs'
import { computeRunIdentity, readRunManifest, sha256, verifyRunManifest } from './run-manifest.mjs'
import { VITEST_MAPPING_CONTRACT } from './layers/contract.mjs'

/** Version of the merge manifest written next to the merged report. */
export const MERGE_MANIFEST_VERSION = 1

/** Files a published merge always contains. */
export const MERGED_REPORT_FILES = ['coverage-final.json', 'coverage-summary.json', 'merge-manifest.json']

/** Metric maps carried by one Istanbul file coverage entry. */
const MAP_FIELDS = { statements: ['s', 'statementMap'], branches: ['b', 'branchMap'], functions: ['f', 'fnMap'] }

/** Metric names in report order. */
const METRICS = ['statements', 'branches', 'functions', 'lines']

/** Identity fields whose equality made a legacy merge safe. */
const LEGACY_STRICT_FIELDS = ['sourceFingerprint', 'scopeManifestFingerprint', 'provider', 'providerVersion', 'transformation']

/** Hash one JSON-serialisable value with stable key order. */
function hashJson(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

/** Whether one value is a plain object. */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// ---------------------------------------------------------------------------
// Report identity

/**
 * Build the identity sidecar for one coverage run.
 *
 * The sidecar carries the source fingerprint of every in-scope file, the scope
 * manifest fingerprint, the collector transformation and the mapping contract.
 * Extra fields are additive; older consumers key on the five legacy fields.
 *
 * @param options - identity inputs.
 * @param options.manifest - parsed scope manifest.
 * @param options.scope - resolved scope classification.
 * @param options.tool - tool identity (vitest, coverage provider, node, platform).
 * @param options.repoRoot - repository root.
 * @param options.manifestPath - scope manifest file whose bytes are fingerprinted.
 * @returns the identity object.
 */
export function buildReportIdentity({ manifest, scope, tool, repoRoot = REPO_ROOT, manifestPath = join(REPO_ROOT, 'scripts', 'coverage', 'scope.manifest.json') }) {
  const files = scope.domains.flatMap(domain => domain.included)
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    hash.update(file)
    hash.update('\u0000')
    hash.update(readFileSync(join(repoRoot, file)))
    hash.update('\u0000')
  }
  const manifestRaw = readFileSync(manifestPath)
  const measurement = manifest.measurement ?? {}
  const transformationContract = {
    provider: measurement.provider ?? 'unknown',
    providerVersion: tool.coverageProvider ?? 'unknown',
    transformation: 'vite-ts-instrument',
    sourceMaps: measurement.sourceMaps === true,
    includeUnloadedFiles: measurement.includeUnloadedFiles === true,
    mappingContract: VITEST_MAPPING_CONTRACT,
  }
  return {
    identityVersion: 1,
    sourceFingerprint: hash.digest('hex'),
    scopeManifestFingerprint: createHash('sha256').update(manifestRaw).digest('hex'),
    provider: transformationContract.provider,
    providerVersion: transformationContract.providerVersion,
    transformation: transformationContract.transformation,
    mappingContract: transformationContract.mappingContract,
    sourceMaps: transformationContract.sourceMaps,
    includeUnloadedFiles: transformationContract.includeUnloadedFiles,
    transformationContract,
    platform: tool.platform ?? process.platform + '-' + process.arch,
    node: tool.node ?? process.version,
    harness: tool.harness ?? 'vitest',
    producedBy: tool.producedBy ?? 'pnpm test:coverage',
    fileCount: files.length,
    layer: tool.layer ?? 'vitest',
  }
}

/**
 * Normalize the transformation contract of one report identity.
 *
 * A report identity may carry a nested contract (new collectors) or the legacy
 * flat provider/transformation fields. A legacy identity without a declared
 * mapping contract gets an explicit legacy marker so two different legacy
 * collectors can never be treated as compatible by accident.
 *
 * @param identity - report identity sidecar.
 * @returns the normalized contract, with null for undeclared fields.
 */
export function reportTransformationContract(identity) {
  if (identity !== null && typeof identity === 'object' && isPlainObject(identity.transformationContract)) {
    const contract = identity.transformationContract
    return {
      provider: typeof contract.provider === 'string' ? contract.provider : null,
      providerVersion: typeof contract.providerVersion === 'string' ? contract.providerVersion : null,
      transformation: typeof contract.transformation === 'string' ? contract.transformation : null,
      sourceMaps: typeof contract.sourceMaps === 'boolean' ? contract.sourceMaps : null,
      includeUnloadedFiles: typeof contract.includeUnloadedFiles === 'boolean' ? contract.includeUnloadedFiles : null,
      mappingContract: typeof contract.mappingContract === 'string' && contract.mappingContract.length > 0 ? contract.mappingContract : null,
    }
  }
  const provider = typeof identity?.provider === 'string' ? identity.provider : null
  const providerVersion = typeof identity?.providerVersion === 'string' ? identity.providerVersion : null
  const transformation = typeof identity?.transformation === 'string' ? identity.transformation : null
  const declared = typeof identity?.mappingContract === 'string' && identity.mappingContract.length > 0 ? identity.mappingContract : null
  const mappingContract = declared ?? (provider !== null && transformation !== null ? 'legacy/' + provider + '/' + transformation : null)
  return {
    provider,
    providerVersion,
    transformation,
    sourceMaps: typeof identity?.sourceMaps === 'boolean' ? identity.sourceMaps : null,
    includeUnloadedFiles: typeof identity?.includeUnloadedFiles === 'boolean' ? identity.includeUnloadedFiles : null,
    mappingContract,
  }
}

/**
 * Normalize a report identity or a run identity into the comparable view.
 *
 * Both forms describe the same thing: the exact source content that produced a
 * set of counts plus the collector mapping contract. The run-manifest form
 * names the source fingerprint coverageSourceFingerprint and nests the
 * contract under transformationContract.
 *
 * @param identity - report identity sidecar or run identity block.
 * @returns the comparable view, or null when the value is not an identity.
 */
export function reportIdentityView(identity) {
  if (identity === null || typeof identity !== 'object') return null
  if (typeof identity.sourceFingerprint === 'string') {
    return {
      form: 'report',
      sourceFingerprint: identity.sourceFingerprint,
      scopeManifestFingerprint: typeof identity.scopeManifestFingerprint === 'string' ? identity.scopeManifestFingerprint : null,
      transformationContract: reportTransformationContract(identity),
      platform: typeof identity.platform === 'string' ? identity.platform : null,
      node: typeof identity.node === 'string' ? identity.node : null,
      harness: typeof identity.harness === 'string' ? identity.harness : null,
      layer: typeof identity.layer === 'string' ? identity.layer : null,
    }
  }
  if (typeof identity.coverageSourceFingerprint === 'string') {
    const contract = reportTransformationContract({ transformationContract: identity.transformationContract ?? {} })
    const tool = isPlainObject(identity.tool) ? identity.tool : {}
    return {
      form: 'run',
      sourceFingerprint: identity.coverageSourceFingerprint,
      scopeManifestFingerprint: typeof identity.scopeManifestFingerprint === 'string' ? identity.scopeManifestFingerprint : null,
      transformationContract: contract,
      platform: typeof tool.platform === 'string' ? tool.platform : null,
      node: typeof tool.node === 'string' ? tool.node : null,
      harness: typeof tool.harness === 'string' ? tool.harness : null,
      layer: null,
    }
  }
  return null
}

/** Describe the fields of one transformation contract that are missing or invalid. */
function transformationContractProblems(view, requireComplete) {
  const problems = []
  if (view === null) return [{ code: 'transformation-contract-invalid', detail: 'no readable identity' }]
  const contract = view.transformationContract
  for (const field of ['provider', 'providerVersion', 'transformation', 'mappingContract']) {
    if (typeof contract[field] !== 'string' || contract[field].length === 0) {
      problems.push({ code: 'transformation-contract-invalid', field, detail: 'the ' + field + ' is required to verify the collector' })
    }
  }
  if (requireComplete === true) {
    for (const field of ['sourceMaps', 'includeUnloadedFiles']) {
      if (typeof contract[field] !== 'boolean') {
        problems.push({ code: 'transformation-contract-invalid', field, detail: 'the ' + field + ' flag is required to verify the mapping semantics' })
      }
    }
  }
  return problems
}

// ---------------------------------------------------------------------------
// Report paths

/** Convert one raw path to posix separators. */
function toPosixPath(value) {
  return String(value).split('\\').join('/')
}

/**
 * Normalize one report key into a repository-relative posix path.
 *
 * Absolute keys produced by a provider are accepted when they live under the
 * current checkout root or when exactly one known in-scope file is their path
 * suffix; the suffix rule is what makes a report from a different checkout root
 * comparable without trusting its absolute prefix. Windows drive letters and
 * backslashes are normalized first. Traversing, empty, ambiguous and
 * out-of-root keys are refused with a machine-readable code.
 *
 * @param rawKey - the key as it appears in the report.
 * @param options - normalization inputs.
 * @param options.repoRoot - repository root.
 * @param options.knownFiles - in-scope repository-relative files used for suffix resolution.
 * @param options.strict - refuse absolute keys that cannot be resolved (default true).
 * @returns the normalized path or a machine-readable failure.
 */
export function normalizePathKey(rawKey, options = {}) {
  const { repoRoot = REPO_ROOT, knownFiles = undefined, strict = true } = options
  if (typeof rawKey !== 'string' || rawKey.length === 0) {
    return { ok: false, code: 'unrecognizable-path', detail: 'report keys must be non-empty strings' }
  }
  if (rawKey.includes('\u0000')) return { ok: false, code: 'unrecognizable-path', detail: 'a report key carries a NUL byte' }
  const posixKey = toPosixPath(rawKey)
  if (posixKey.startsWith('//')) {
    return { ok: false, code: 'unrecognizable-path', detail: 'a UNC path cannot be proven to belong to this checkout: ' + rawKey }
  }
  if (rawKey.split('/').includes('..') || rawKey.split('\\').includes('..')) {
    return { ok: false, code: 'path-traversal', detail: 'path traversal is not a repository-relative path: ' + rawKey }
  }
  const absoluteLike = posixKey.startsWith('/') || /^[A-Za-z]:\//u.test(posixKey)
  let candidate
  if (absoluteLike) {
    const withoutDrive = /^[A-Za-z]:\//u.test(posixKey) ? posixKey.slice(2) : posixKey
    const rootWithPossibleDrive = toPosixPath(resolve(repoRoot)).replace(/\/+$/u, '')
    // Compare drive-less absolute forms. On Windows both `C:\repo` and a
    // rooted test/report key `\repo` denote the same absolute checkout-root
    // shape after separators are normalized; retaining the drive only on one
    // side makes every legitimate in-root key look outside the root.
    const root = /^[A-Za-z]:\//u.test(rootWithPossibleDrive) ? rootWithPossibleDrive.slice(2) : rootWithPossibleDrive
    if (withoutDrive === root || withoutDrive === root + '/') {
      return { ok: false, code: 'unrecognizable-path', detail: 'the checkout root is not a file: ' + rawKey }
    }
    if (withoutDrive.startsWith(root + '/')) {
      candidate = withoutDrive.slice(root.length + 1)
    } else if (knownFiles === undefined) {
      if (strict) return { ok: false, code: 'absolute-outside-root', detail: 'absolute key outside the checkout root: ' + rawKey }
      candidate = withoutDrive.replace(/^\//u, '')
    } else {
      const known = [...knownFiles].map(file => toPosixPath(file))
      const matches = known.filter(file => withoutDrive === '/' + file || withoutDrive.endsWith('/' + file))
      if (matches.length === 1) candidate = matches[0]
      else if (matches.length > 1) return { ok: false, code: 'ambiguous-path', detail: 'key ' + rawKey + ' matches several in-scope files: ' + matches.join(', ') }
      else return { ok: false, code: 'absolute-outside-root', detail: 'absolute key outside the checkout root and not a known in-scope file: ' + rawKey }
    }
  } else {
    candidate = posixKey
  }
  const segments = []
  for (const segment of candidate.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') return { ok: false, code: 'path-traversal', detail: 'path traversal is not a repository-relative path: ' + rawKey }
    segments.push(segment)
  }
  if (segments.length === 0) return { ok: false, code: 'unrecognizable-path', detail: 'the key normalizes to no file: ' + rawKey }
  const path = segments.join('/')
  if (/^[A-Za-z]:/u.test(path)) return { ok: false, code: 'unrecognizable-path', detail: 'a drive letter survived normalization: ' + rawKey }
  return { ok: true, path }
}

/**
 * Normalize every file key of one report.
 *
 * Two raw keys that normalize to the same repository path are a duplicate entry
 * and are refused: silently adding them would double-count the same counts.
 *
 * @param coverage - raw Istanbul coverage object.
 * @param options - normalization inputs.
 * @param options.repoRoot - repository root.
 * @param options.knownFiles - in-scope files used for suffix resolution.
 * @param options.strict - refuse absolute keys that cannot be resolved.
 * @returns the normalized file map and the problems.
 */
export function normalizeReportForMerge(coverage, options = {}) {
  const { repoRoot = REPO_ROOT, knownFiles = undefined, strict = true } = options
  const files = new Map()
  const rawKeys = new Map()
  const problems = []
  if (!isPlainObject(coverage)) {
    problems.push({ code: 'invalid-coverage-report', detail: 'the coverage report must be a JSON object' })
    return { files, problems }
  }
  for (const [key, value] of Object.entries(coverage)) {
    if (key === 'total') continue
    const normalized = normalizePathKey(key, { repoRoot, knownFiles, strict })
    if (!normalized.ok) {
      problems.push({ code: normalized.code, file: key, detail: normalized.detail })
      continue
    }
    if (files.has(normalized.path)) {
      problems.push({ code: 'duplicate-file-entry', file: normalized.path, detail: 'both "' + rawKeys.get(normalized.path) + '" and "' + key + '" normalize to this file' })
      continue
    }
    files.set(normalized.path, value)
    rawKeys.set(normalized.path, key)
  }
  return { files, problems }
}

/**
 * Normalize report file keys to repository-relative posix paths.
 *
 * Kept for backward compatibility with the original consumer contract: an
 * absolute key outside the given root is preserved rather than refused. New
 * consumers that must prove path ownership use normalizeReportForMerge.
 * @param coverage - raw Istanbul coverage object.
 * @param repoRoot - repository root used to strip the prefix.
 * @returns a map from repository-relative path to file coverage.
 */
export function normalizeReport(coverage, repoRoot = REPO_ROOT) {
  const normalized = new Map()
  const prefix = repoRoot.endsWith('/') ? repoRoot : repoRoot + '/'
  for (const [key, value] of Object.entries(coverage)) {
    if (key === 'total') continue
    const file = key.startsWith(prefix) ? key.slice(prefix.length) : key
    if (normalized.has(file)) throw new Error('duplicate file entry after normalization: ' + file)
    normalized.set(file, value)
  }
  return normalized
}

// ---------------------------------------------------------------------------
// Count structure validation

/** Whether one value is a finite non-negative integer count. */
function isValidCount(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * Validate one Istanbul position and report every structural problem.
 *
 * A generated position may legitimately carry a null or missing column, and a
 * range end may be incomplete at all (`{}` or absent) in real v8-to-istanbul
 * output. The line, when present, must still be a positive finite integer, and
 * a present column must be a finite non-negative integer, so a non-finite or
 * non-numeric value is refused rather than silently coerced.
 */
function validatePosition(position, file, metric, id, field, problems, requireLine) {
  if (!isPlainObject(position)) {
    if (!requireLine) return { ok: false, line: null, column: null }
    problems.push({ code: 'invalid-location', file, metric, id, field, detail: 'a position must be an object' })
    return { ok: false, line: null, column: null }
  }
  const line = position.line
  if (line === null || line === undefined) {
    if (requireLine) problems.push({ code: 'invalid-location', file, metric, id, field: field + '.line', detail: 'a start line is required' })
    return { ok: !requireLine, line: null, column: null }
  }
  if (!Number.isInteger(line) || line < 1) {
    problems.push({ code: 'invalid-location', file, metric, id, field: field + '.line', detail: 'line numbers are finite one-based integers' })
    return { ok: false, line: null, column: null }
  }
  let column = null
  if (position.column !== null && position.column !== undefined) {
    if (!Number.isInteger(position.column) || position.column < 0) {
      problems.push({ code: 'invalid-location', file, metric, id, field: field + '.column', detail: 'columns are finite non-negative integers or null' })
      return { ok: false, line, column: null }
    }
    column = position.column
  }
  return { ok: true, line, column }
}

/**
 * Validate one Istanbul location pair and record every problem.
 *
 * `requireStart` is true for statement locations and function declarations,
 * where a start position is the identity of the object. Branch locations are
 * provider-generated and may be an empty object when the instrumenter could
 * not resolve them; those are accepted as unknown locations, not as malformed
 * ones. Inverted ranges are refused whenever both endpoints carry a line.
 */
function validateLocation(location, file, metric, id, field, problems, requireStart = true) {
  if (!isPlainObject(location)) {
    problems.push({ code: 'invalid-location', file, metric, id, field, detail: 'a location must be an object' })
    return
  }
  const startPosition = validatePosition(location.start, file, metric, id, field + '.start', problems, requireStart)
  const hasEnd = isPlainObject(location.end)
  if (!hasEnd) return
  const endPosition = validatePosition(location.end, file, metric, id, field + '.end', problems, false)
  if (startPosition.line === null || endPosition.line === null) return
  if (endPosition.line < startPosition.line) {
    problems.push({ code: 'invalid-location', file, metric, id, field: field + '.end', detail: 'the end line precedes the start line' })
    return
  }
  if (endPosition.line === startPosition.line && startPosition.column !== null && endPosition.column !== null && endPosition.column < startPosition.column) {
    problems.push({ code: 'invalid-location', file, metric, id, field: field + '.end', detail: 'the end column precedes the start column on the same line' })
  }
}

/**
 * Validate the count structure of one Istanbul file coverage entry.
 *
 * Every count key must exist in its map and every map id must carry a count;
 * counts must be finite non-negative integers; a branch count array must have
 * exactly one entry per declared location. A violation is reported per field so
 * a consumer can name the broken counter instead of failing on a later sum.
 *
 * @param file - repository-relative file path.
 * @param entry - one file coverage entry.
 * @returns the list of problems (empty when the entry is structurally valid).
 */
export function validateCoverageEntry(file, entry) {
  const problems = []
  if (!isPlainObject(entry)) return [{ code: 'invalid-count-structure', file, detail: 'a file coverage entry must be an object' }]
  for (const metric of ['statements', 'branches', 'functions']) {
    const countField = MAP_FIELDS[metric][0]
    const mapField = MAP_FIELDS[metric][1]
    const map = entry[mapField]
    const counts = entry[countField]
    if (!isPlainObject(map)) {
      problems.push({ code: 'invalid-count-structure', file, metric, field: mapField, detail: 'the map is missing or is not an object' })
      continue
    }
    if (!isPlainObject(counts)) {
      problems.push({ code: 'invalid-count-structure', file, metric, field: countField, detail: 'the counters are missing or are not an object' })
      continue
    }
    const mapIds = Object.keys(map)
    const countIdSet = new Set(Object.keys(counts))
    for (const id of mapIds) {
      if (!countIdSet.has(id)) {
        problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'map entry ' + id + ' has no counter' })
      }
      const mapEntry = map[id]
      if (metric === 'statements') {
        validateLocation(mapEntry, file, metric, id, 'location', problems)
      } else if (metric === 'branches') {
        if (!isPlainObject(mapEntry)) {
          problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'the branch entry must be an object' })
          continue
        }
        if (!Number.isInteger(mapEntry.line) || mapEntry.line < 1) problems.push({ code: 'invalid-location', file, metric, id, field: 'line', detail: 'the branch line is a one-based integer' })
        if (typeof mapEntry.type !== 'string' || mapEntry.type.length === 0) problems.push({ code: 'invalid-location', file, metric, id, field: 'type', detail: 'the branch type is a non-empty string' })
        if (!Array.isArray(mapEntry.locations)) {
          problems.push({ code: 'invalid-location', file, metric, id, field: 'locations', detail: 'the branch locations must be an array' })
        } else {
          for (let index = 0; index < mapEntry.locations.length; index += 1) {
            validateLocation(mapEntry.locations[index], file, metric, id, 'locations[' + String(index) + ']', problems, false)
          }
        }
      } else if (isPlainObject(mapEntry)) {
        validateLocation(mapEntry.decl, file, metric, id, 'decl', problems)
      } else {
        problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'the function entry must be an object' })
      }
    }
    for (const id of Object.keys(counts)) {
      if (!(id in map)) {
        problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'counter ' + id + ' has no map entry' })
        continue
      }
      const count = counts[id]
      if (metric === 'branches') {
        if (!Array.isArray(count)) {
          problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'a branch counter must be an array of per-location counts' })
          continue
        }
        const locations = isPlainObject(map[id]) && Array.isArray(map[id].locations) ? map[id].locations : []
        if (count.length !== locations.length) {
          problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'branch counter length ' + String(count.length) + ' does not match ' + String(locations.length) + ' locations' })
        }
        for (let index = 0; index < count.length; index += 1) {
          if (!isValidCount(count[index])) {
            problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'branch location ' + String(index) + ' count must be a finite non-negative integer, found ' + JSON.stringify(count[index]) })
          }
        }
        continue
      }
      if (!isValidCount(count)) {
        problems.push({ code: 'invalid-count-structure', file, metric, id, detail: 'count must be a finite non-negative integer, found ' + JSON.stringify(count) })
      }
    }
  }
  return problems
}

// ---------------------------------------------------------------------------
// Merging

/**
 * Prove that two file coverage entries describe the same mapping.
 *
 * The counts of two runs are only additive when both runs observed the same
 * statement, branch and function map. Comparing a digest of every map is the
 * cheapest complete test; a mismatch is a hard rejection rather than a silent
 * union of unrelated counters.
 * @param left - one file coverage entry.
 * @param right - the other file coverage entry.
 * @returns a list of mismatched map names (empty when compatible).
 */
export function mappingMismatches(left, right) {
  const mismatches = []
  for (const metric of ['statements', 'branches', 'functions']) {
    const countField = MAP_FIELDS[metric][0]
    const mapField = MAP_FIELDS[metric][1]
    const leftKeys = Object.keys(left[countField] ?? {}).sort()
    const rightKeys = Object.keys(right[countField] ?? {}).sort()
    if (leftKeys.join(',') !== rightKeys.join(',')) {
      mismatches.push(metric + ':count-keys')
      continue
    }
    if (hashJson(left[mapField]) !== hashJson(right[mapField])) mismatches.push(metric + ':map')
  }
  return mismatches
}

/** Sum one incoming count structure into the existing entry in place. */
function addCounts(target, source) {
  for (const metric of ['statements', 'branches', 'functions']) {
    const countField = MAP_FIELDS[metric][0]
    for (const key of Object.keys(source[countField] ?? {})) {
      const incoming = source[countField][key]
      const current = target[countField][key]
      target[countField][key] = Array.isArray(incoming)
        ? incoming.map((value, position) => (current?.[position] ?? 0) + value)
        : (current ?? 0) + incoming
    }
  }
}

/**
 * Resolve the target source identity of one merge.
 *
 * The target is what the inputs must match: an explicit identity object, a
 * sealed run manifest identity (a started or invalidated manifest is refused),
 * or nothing (legacy relative merge, only valid for diagnosis).
 *
 * @param options - target inputs.
 * @param options.targetIdentity - explicit report or run identity object.
 * @param options.targetManifest - parsed run manifest.
 * @param options.kind - provenance kind recorded on the result.
 * @returns the resolved target or the problems that prevent verification.
 */
export function resolveTargetIdentity({ targetIdentity = undefined, targetManifest = undefined, kind = undefined } = {}) {
  if (targetManifest !== undefined && targetManifest !== null) {
    const problems = []
    if (targetManifest.manifestVersion !== undefined && targetManifest.status !== 'sealed') {
      problems.push({ code: 'target-manifest-not-sealed', detail: 'the target run manifest status is ' + String(targetManifest.status) })
    }
    const view = reportIdentityView(targetManifest.identity)
    if (view === null) problems.push({ code: 'target-identity-invalid', detail: 'the run manifest carries no readable identity' })
    if (problems.length > 0) return { ok: false, problems }
    return { ok: true, view, identity: targetManifest.identity, kind: kind ?? 'run-manifest', runId: targetManifest.runId ?? null }
  }
  if (targetIdentity !== undefined && targetIdentity !== null) {
    const view = reportIdentityView(targetIdentity)
    if (view === null) return { ok: false, problems: [{ code: 'target-identity-invalid', detail: 'the provided target identity is not readable' }] }
    return { ok: true, view, identity: targetIdentity, kind: kind ?? 'explicit', runId: null }
  }
  return { ok: false, problems: [{ code: 'target-identity-missing', detail: 'a target source identity is required to verify the inputs' }] }
}

/** Compare one input view against the resolved target view. */
function compareToTarget(view, target, reportDir, requireComplete) {
  const problems = []
  if (view.sourceFingerprint !== target.sourceFingerprint) {
    problems.push({ code: 'identity-mismatch', field: 'sourceFingerprint', expected: target.sourceFingerprint, actual: view.sourceFingerprint, report: reportDir })
  }
  if (target.scopeManifestFingerprint !== null && view.scopeManifestFingerprint !== target.scopeManifestFingerprint) {
    problems.push({ code: 'identity-mismatch', field: 'scopeManifestFingerprint', expected: target.scopeManifestFingerprint, actual: view.scopeManifestFingerprint, report: reportDir })
  }
  problems.push(...transformationContractProblems(view, requireComplete))
  const inputContract = view.transformationContract
  const targetContract = target.transformationContract
  if (inputContract.mappingContract !== targetContract.mappingContract) {
    problems.push({ code: 'incompatible-collector', field: 'mappingContract', expected: targetContract.mappingContract, actual: inputContract.mappingContract, report: reportDir })
  }
  if (typeof inputContract.sourceMaps === 'boolean' && typeof targetContract.sourceMaps === 'boolean' && inputContract.sourceMaps !== targetContract.sourceMaps) {
    problems.push({ code: 'incompatible-collector', field: 'sourceMaps', expected: targetContract.sourceMaps, actual: inputContract.sourceMaps, report: reportDir })
  }
  if (typeof inputContract.includeUnloadedFiles === 'boolean' && typeof targetContract.includeUnloadedFiles === 'boolean' && inputContract.includeUnloadedFiles !== targetContract.includeUnloadedFiles) {
    problems.push({ code: 'incompatible-collector', field: 'includeUnloadedFiles', expected: targetContract.includeUnloadedFiles, actual: inputContract.includeUnloadedFiles, report: reportDir })
  }
  if (inputContract.provider !== null && inputContract.provider === targetContract.provider) {
    if (inputContract.providerVersion !== targetContract.providerVersion) {
      problems.push({ code: 'incompatible-collector', field: 'providerVersion', expected: targetContract.providerVersion, actual: inputContract.providerVersion, report: reportDir })
    }
    if (inputContract.transformation !== targetContract.transformation) {
      problems.push({ code: 'incompatible-collector', field: 'transformation', expected: targetContract.transformation, actual: inputContract.transformation, report: reportDir })
    }
  }
  return problems
}

/** Compare one input view against the first input's view (legacy mode). */
function compareToReference(view, reference, reportDir) {
  const problems = []
  for (const field of LEGACY_STRICT_FIELDS) {
    if (view[field] !== reference[field]) {
      problems.push({ code: 'identity-mismatch', field, expected: reference[field], actual: view[field], report: reportDir })
    }
  }
  const left = view.transformationContract
  const right = reference.transformationContract
  if (left.mappingContract !== null && right.mappingContract !== null && left.mappingContract !== right.mappingContract) {
    problems.push({ code: 'incompatible-collector', field: 'mappingContract', expected: right.mappingContract, actual: left.mappingContract, report: reportDir })
  }
  return problems
}

/**
 * Merge several report bundles under target identity verification.
 *
 * When a target identity is supplied every input must prove that exact source
 * content and a compatible mapping contract, even when all inputs happen to
 * agree with each other. Without a target identity the legacy relative check
 * is performed and a warning records that the result is diagnostic only.
 *
 * @param options - merge inputs.
 * @param options.bundles - report bundles produced by loadReportBundle.
 * @param options.targetIdentity - explicit target report or run identity.
 * @param options.targetManifest - parsed sealed run manifest used as the target.
 * @param options.allowPlatformMerge - accept reports from more than one platform.
 * @param options.repoRoot - repository root.
 * @param options.knownFiles - in-scope files used for path suffix resolution.
 * @param options.scopeFiles - files the merged report may describe.
 * @param options.expectedLayers - layers the caller declares as required.
 * @param options.strictPaths - refuse unresolvable absolute keys (default true).
 * @returns the merged coverage object, identity, layers, inputs, errors and warnings.
 */
export function mergeReportBundles({
  bundles,
  targetIdentity = undefined,
  targetManifest = undefined,
  allowPlatformMerge = false,
  repoRoot = REPO_ROOT,
  knownFiles = undefined,
  scopeFiles = undefined,
  expectedLayers = undefined,
  strictPaths = true,
} = {}) {
  if (!Array.isArray(bundles) || bundles.length === 0) throw new Error('no coverage reports to merge')
  const errors = []
  const warnings = []
  const duplicateInputs = []
  const contributed = []
  const layers = new Map()
  const seen = new Set()
  const merged = new Map()
  const platforms = new Set()
  const resolvedKnown = knownFiles !== undefined ? [...knownFiles] : (scopeFiles !== undefined ? [...scopeFiles] : undefined)
  const targetResult = resolveTargetIdentity({ targetIdentity, targetManifest, kind: targetManifest !== undefined ? 'run-manifest' : 'explicit' })
  const target = targetResult.ok ? targetResult : null
  if (!targetResult.ok) {
    if (targetIdentity !== undefined || targetManifest !== undefined) errors.push(...targetResult.problems)
    else warnings.push({ code: 'target-identity-not-supplied', detail: 'legacy relative-identity merge; this result is diagnostic only because no target source identity was verified' })
  } else {
    errors.push(...transformationContractProblems(target.view, true))
  }
  const referenceView = target !== null ? target.view : reportIdentityView(bundles[0].identity)
  for (const bundle of bundles) {
    const reportDir = bundle.reportDir ?? '<memory>'
    const view = reportIdentityView(bundle.identity)
    const problemsBefore = errors.length
    if (view === null) {
      errors.push({ code: 'identity-missing', report: reportDir, detail: 'the report bundle carries no readable identity' })
      continue
    }
    if (target !== null) errors.push(...compareToTarget(view, target.view, reportDir, true))
    else if (referenceView !== null) errors.push(...compareToReference(view, referenceView, reportDir))
    if (view.platform !== null) platforms.add(view.platform)
    if (errors.length > problemsBefore) continue
    if (seen.has(bundle.digest)) {
      warnings.push({ code: 'duplicate-report', detail: reportDir, digest: bundle.digest })
      duplicateInputs.push({ reportDir, digest: bundle.digest })
      continue
    }
    seen.add(bundle.digest)
    const normalized = normalizeReportForMerge(bundle.coverage, { repoRoot, knownFiles: resolvedKnown, strict: strictPaths })
    if (normalized.problems.length > 0) {
      for (const problem of normalized.problems) errors.push({ ...problem, report: reportDir })
      continue
    }
    let validationFailed = false
    for (const [file, entry] of normalized.files) {
      const problems = validateCoverageEntry(file, entry)
      if (problems.length > 0) {
        validationFailed = true
        for (const problem of problems) errors.push({ ...problem, report: reportDir })
      }
    }
    if (validationFailed) continue
    let mismatch = false
    for (const [file, entry] of normalized.files) {
      const existing = merged.get(file)
      if (existing === undefined) {
        merged.set(file, structuredClone(entry))
        continue
      }
      const mismatches = mappingMismatches(existing, entry)
      if (mismatches.length > 0) {
        errors.push({ code: 'mapping-mismatch', file, mismatches, report: reportDir })
        mismatch = true
        continue
      }
      addCounts(existing, entry)
    }
    if (mismatch) continue
    const layerName = typeof bundle.layer === 'string' && bundle.layer.length > 0 ? bundle.layer : (view.layer ?? 'unspecified')
    if (!layers.has(layerName)) layers.set(layerName, { name: layerName, reports: 0, files: [] })
    const layerRecord = layers.get(layerName)
    layerRecord.reports += 1
    layerRecord.files.push({ reportDir, files: normalized.files.size })
    contributed.push({
      reportDir,
      layer: layerName,
      digest: bundle.digest,
      metadata: bundle.metadata ?? null,
      formalBaselineEligibility: bundle.manifest?.execution?.formalBaselineEligibility ?? 'NOT_RECORDED',
      testPlan: bundle.manifest?.execution?.plan?.kind ?? 'unclassified',
      identity: {
        form: view.form,
        sourceFingerprint: view.sourceFingerprint,
        scopeManifestFingerprint: view.scopeManifestFingerprint,
        mappingContract: view.transformationContract.mappingContract,
        provider: view.transformationContract.provider,
        providerVersion: view.transformationContract.providerVersion,
        transformation: view.transformationContract.transformation,
        platform: view.platform,
        node: view.node,
        harness: view.harness,
      },
      files: normalized.files.size,
      totals: summarizeCoverage(Object.fromEntries(normalized.files)),
    })
  }
  for (const file of merged.keys()) {
    if (scopeFiles !== undefined && !scopeFiles.has(file)) errors.push({ code: 'out-of-scope-file', file })
  }
  if (expectedLayers !== undefined) {
    for (const layerName of expectedLayers) {
      if (!layers.has(layerName)) errors.push({ code: 'missing-layer', layer: layerName, detail: 'a declared layer produced no report; its code coverage is not inferred' })
    }
  }
  if (platforms.size > 1 && !allowPlatformMerge) errors.push({ code: 'cross-platform-merge-refused', platforms: [...platforms] })
  if (platforms.size > 1) warnings.push({ code: 'cross-platform-merge', platforms: [...platforms], detail: 'each contributing platform is recorded in the merged identity' })
  const coverage = Object.fromEntries(merged)
  const mergedTotals = summarizeCoverage(coverage)
  const variable = Object.fromEntries(
    ['platform', 'node', 'harness'].map(field => [field, [...new Set(contributed.map(entry => entry.identity[field]).filter(value => value !== null))]]),
  )
  const referenceContract = referenceView === null ? {} : referenceView.transformationContract
  const identity = {
    identityVersion: 1,
    sourceFingerprint: referenceView === null ? null : referenceView.sourceFingerprint,
    scopeManifestFingerprint: referenceView === null ? null : referenceView.scopeManifestFingerprint,
    provider: referenceContract.provider ?? null,
    providerVersion: referenceContract.providerVersion ?? null,
    transformation: referenceContract.transformation ?? null,
    mappingContract: referenceContract.mappingContract ?? null,
    sourceMaps: referenceContract.sourceMaps ?? null,
    includeUnloadedFiles: referenceContract.includeUnloadedFiles ?? null,
    transformationContract: referenceContract,
    ...Object.fromEntries(Object.entries(variable).map(([field, values]) => [field, values.length === 1 ? values[0] : values.length === 0 ? null : values])),
    producedBy: 'scripts/coverage/merge.mjs',
    mergedFrom: contributed.length,
    layers: [...layers.keys()],
    // A merged report is not one sealed run: it may describe legitimate layered
    // or batched collection, but it can never be treated as a formal baseline.
    formalBaselineEligibility: 'NOT_ELIGIBLE',
    formalBaselineEligibilityReason: 'a merged report is not one sealed run; it cannot seed a formal baseline',
    inputsFormalBaselineEligibility: contributed.map(entry => ({ reportDir: entry.reportDir, formalBaselineEligibility: entry.formalBaselineEligibility, testPlan: entry.testPlan })),
    target: target === null ? null : { kind: target.kind, runId: target.runId },
  }
  return {
    coverage,
    identity,
    totals: mergedTotals,
    errors,
    warnings,
    layers: [...layers.values()],
    inputs: contributed,
    duplicates: duplicateInputs,
    target: target === null ? { kind: 'relative-only', verified: false } : { kind: target.kind, runId: target.runId, verified: true },
    scope: {
      supplied: scopeFiles !== undefined,
      fileCount: scopeFiles === undefined ? null : scopeFiles.size,
      outOfScope: errors.filter(error => error.code === 'out-of-scope-file').map(error => error.file),
    },
  }
}

// ---------------------------------------------------------------------------
// Coverage summary

/** Empty metric accumulator. */
function emptyTotals() {
  return { statements: { covered: 0, total: 0 }, branches: { covered: 0, total: 0 }, functions: { covered: 0, total: 0 }, lines: { covered: 0, total: 0 } }
}

/** Render one accumulated metric as an Istanbul-compatible summary entry. */
function metricSummary(metric) {
  const pct = metric.total === 0 ? 100 : Math.round((metric.covered / metric.total) * 1000000) / 10000
  return { total: metric.total, covered: metric.covered, skipped: 0, pct, complete: metric.covered === metric.total, zeroDenominator: metric.total === 0 }
}

/**
 * Summarize one file coverage entry from its summed counts.
 *
 * Percentages are recomputed from exact covered/total counts, never averaged
 * from input percentages. Line coverage follows Istanbul line semantics: a line
 * is executable when a statement starts there.
 * @param entry - one Istanbul file coverage entry.
 * @returns the four metric summaries.
 */
export function summarizeFileEntry(entry) {
  const statements = Object.values(entry?.s ?? {})
  const branchCounts = Object.values(entry?.b ?? {}).flat()
  const functions = Object.values(entry?.f ?? {})
  const lineCounts = new Map()
  for (const [id, statementMapEntry] of Object.entries(entry?.statementMap ?? {})) {
    const line = statementMapEntry?.start?.line
    if (!Number.isInteger(line)) continue
    const count = typeof entry.s?.[id] === 'number' ? entry.s[id] : 0
    lineCounts.set(line, Math.max(lineCounts.get(line) ?? 0, count))
  }
  return {
    statements: { covered: statements.filter(count => count > 0).length, total: statements.length },
    branches: { covered: branchCounts.filter(count => count > 0).length, total: branchCounts.length },
    functions: { covered: functions.filter(count => count > 0).length, total: functions.length },
    lines: { covered: [...lineCounts.values()].filter(count => count > 0).length, total: lineCounts.size },
  }
}

/** Summarize a whole coverage object. */
function summarizeCoverage(coverage) {
  const totals = emptyTotals()
  for (const entry of Object.values(coverage)) {
    const metrics = summarizeFileEntry(entry)
    for (const metric of METRICS) {
      totals[metric].covered += metrics[metric].covered
      totals[metric].total += metrics[metric].total
    }
  }
  return totals
}

/**
 * Build a machine-readable coverage summary from summed counts.
 *
 * The result follows the Istanbul json-summary layout (a total entry plus one
 * entry per file) but uses repository-relative keys and carries the exact
 * covered/total counts so a consumer can recompute every percentage itself.
 * @param coverage - merged Istanbul coverage keyed by repository-relative path.
 * @returns the summary document.
 */
export function buildCoverageSummary(coverage) {
  const totals = emptyTotals()
  const files = {}
  for (const file of Object.keys(coverage).sort()) {
    const metrics = summarizeFileEntry(coverage[file])
    for (const metric of METRICS) {
      totals[metric].covered += metrics[metric].covered
      totals[metric].total += metrics[metric].total
    }
    files[file] = Object.fromEntries(METRICS.map(metric => [metric, metricSummary(metrics[metric])]))
  }
  return { total: Object.fromEntries(METRICS.map(metric => [metric, metricSummary(totals[metric])])), ...files }
}

// ---------------------------------------------------------------------------
// Report bundles and atomic publication

/**
 * Load one Istanbul coverage report and its identity.
 *
 * The identity may come from the report-identity.json sidecar (the report
 * contract), an explicit option, or a run manifest written into the same
 * report directory. A bundle with no provable identity is refused.
 * @param reportDir - directory holding coverage-final.json.
 * @param options - identity and provenance overrides.
 * @param options.identity - explicit identity object.
 * @param options.layer - layer name recorded for this input.
 * @param options.metadata - extra provenance recorded on this input.
 * @returns the report, its identity, content digest and provenance.
 */
export function loadReportBundle(reportDir, options = {}) {
  const coveragePath = join(reportDir, 'coverage-final.json')
  if (!existsSync(coveragePath)) throw new Error('missing coverage report: ' + coveragePath)
  const raw = readFileSync(coveragePath, 'utf8')
  let coverage
  try {
    coverage = JSON.parse(raw)
  } catch (error) {
    throw new Error('coverage report is not valid JSON: ' + coveragePath + ': ' + String(error instanceof Error ? error.message : error))
  }
  let identity = options.identity ?? null
  let identitySource = identity === null ? null : 'explicit'
  let manifest = null
  if (identity === null) {
    const identityPath = join(reportDir, 'report-identity.json')
    if (existsSync(identityPath)) {
      try {
        identity = JSON.parse(readFileSync(identityPath, 'utf8'))
      } catch (error) {
        throw new Error('report identity is not valid JSON: ' + identityPath + ': ' + String(error instanceof Error ? error.message : error))
      }
      identitySource = 'report-identity'
    }
  }
  if (manifest === null) manifest = readRunManifest(reportDir)
  if (identity === null && manifest !== null && manifest.identity !== undefined) {
    identity = manifest.identity
    identitySource = 'run-manifest'
  }
  if (identity === null) throw new Error('missing report identity sidecar: ' + join(reportDir, 'report-identity.json'))
  const identityLayer = typeof identity.layer === 'string' ? identity.layer : null
  const manifestLayer = manifest !== null && Array.isArray(manifest.layers) && typeof manifest.layers[0] === 'string' ? manifest.layers[0] : null
  return {
    reportDir,
    coverage,
    identity,
    identitySource,
    digest: sha256(raw),
    layer: options.layer ?? identityLayer ?? manifestLayer ?? (typeof identity.harness === 'string' ? identity.harness : null),
    metadata: options.metadata ?? (isPlainObject(identity.metadata) ? identity.metadata : null),
    manifest,
  }
}

/**
 * Build the manifest that records exactly which inputs produced a merged report.
 * @param options - manifest inputs.
 * @param options.merged - result of mergeReportBundles.
 * @param options.outputDir - published report directory.
 * @param options.reportDigests - digests of the written report files.
 * @param options.mergedAt - publication timestamp.
 * @returns the merge manifest document.
 */
export function buildMergeManifest({ merged, outputDir, reportDigests = {}, mergedAt = new Date().toISOString() }) {
  return {
    mergeManifestVersion: MERGE_MANIFEST_VERSION,
    mergedAt,
    outputDir,
    tool: { node: process.version, platform: process.platform, arch: process.arch, script: 'scripts/coverage/merge.mjs' },
    target: merged.target,
    identity: merged.identity,
    formalBaselineEligibility: 'NOT_ELIGIBLE',
    formalBaselineEligibilityReason: 'a merged report is not one sealed run; it cannot seed a formal baseline',
    inputsFormalBaselineEligibility: merged.identity?.inputsFormalBaselineEligibility ?? [],
    inputs: merged.inputs,
    layers: merged.layers,
    duplicates: merged.duplicates,
    scope: merged.scope,
    totals: merged.totals,
    warnings: merged.warnings,
    errors: merged.errors,
    reports: reportDigests,
  }
}

/**
 * Publish one merged report atomically.
 *
 * The three report files are written into a staging directory first, then the
 * directory is renamed into place; an existing report is kept aside and
 * restored if the rename fails. A refused merge publishes nothing, so a failed
 * merge never leaves a final report a consumer could mistake for success.
 * @param options - publication inputs.
 * @param options.merged - result of mergeReportBundles.
 * @param options.outputDir - destination report directory.
 * @param options.mergedAt - publication timestamp.
 * @returns whether the report was published, its files and digests.
 */
export function publishMergedReport({ merged, outputDir, mergedAt = new Date().toISOString() }) {
  if (merged === null || typeof merged !== 'object' || !isPlainObject(merged.coverage)) {
    return { published: false, outputDir, errors: [{ code: 'invalid-merge-result', detail: 'no merged coverage object to publish' }] }
  }
  if (Array.isArray(merged.errors) && merged.errors.length > 0) {
    return { published: false, outputDir, errors: merged.errors }
  }
  const absoluteOutput = resolve(outputDir)
  const parent = dirname(absoluteOutput)
  const staging = join(parent, '.' + basename(absoluteOutput) + '.staging-' + String(process.pid) + '-' + randomUUID())
  let backup = null
  try {
    mkdirSync(parent, { recursive: true })
    mkdirSync(staging)
    const coverageText = JSON.stringify(merged.coverage) + '\n'
    const summaryText = JSON.stringify(buildCoverageSummary(merged.coverage), null, 2) + '\n'
    writeFileSync(join(staging, 'coverage-final.json'), coverageText)
    writeFileSync(join(staging, 'coverage-summary.json'), summaryText)
    const reportDigests = {
      'coverage-final.json': { sha256: sha256(coverageText), bytes: Buffer.byteLength(coverageText) },
      'coverage-summary.json': { sha256: sha256(summaryText), bytes: Buffer.byteLength(summaryText) },
    }
    const manifestText = JSON.stringify(buildMergeManifest({ merged, outputDir: absoluteOutput, reportDigests, mergedAt }), null, 2) + '\n'
    writeFileSync(join(staging, 'merge-manifest.json'), manifestText)
    reportDigests['merge-manifest.json'] = { sha256: sha256(manifestText), bytes: Buffer.byteLength(manifestText) }
    if (existsSync(absoluteOutput)) {
      backup = join(parent, '.' + basename(absoluteOutput) + '.backup-' + String(process.pid) + '-' + randomUUID())
      renameSync(absoluteOutput, backup)
    }
    try {
      renameSync(staging, absoluteOutput)
    } catch (error) {
      if (backup !== null) renameSync(backup, absoluteOutput)
      backup = null
      throw error
    }
    if (backup !== null) {
      rmSync(backup, { recursive: true, force: true })
      backup = null
    }
    return { published: true, outputDir: absoluteOutput, files: [...MERGED_REPORT_FILES], digests: reportDigests, mergedAt }
  } catch (error) {
    try { rmSync(staging, { recursive: true, force: true }) } catch { /* staging is already gone */ }
    try { if (backup !== null && !existsSync(absoluteOutput)) renameSync(backup, absoluteOutput) } catch { /* the original error is authoritative */ }
    throw error
  }
}

/**
 * Merge report directories and publish the verified result.
 * @param options - merge and publication inputs.
 * @param options.inputDirs - report directories to merge.
 * @param options.inputLayers - optional layer name per input directory.
 * @param options.outputDir - destination directory.
 * @param options.targetIdentity - explicit target identity.
 * @param options.targetManifest - sealed target run manifest.
 * @param options.allowPlatformMerge - accept reports from more than one platform.
 * @param options.repoRoot - repository root.
 * @param options.knownFiles - in-scope files used for path resolution.
 * @param options.scopeFiles - files the merged report may describe.
 * @param options.expectedLayers - required layers.
 * @returns the merge result and the publication result.
 */
export function mergeReportDirectories({ inputDirs, inputLayers = undefined, outputDir, ...mergeOptions }) {
  const bundles = inputDirs.map((reportDir, index) => loadReportBundle(reportDir, {
    layer: inputLayers === undefined ? undefined : inputLayers[index],
  }))
  const merged = mergeReportBundles({ bundles, ...mergeOptions })
  const publication = publishMergedReport({ merged, outputDir })
  return { merged, publication }
}

// ---------------------------------------------------------------------------
// Command line

/**
 * Parse the merge command line.
 * @param argv - arguments after the script path.
 * @returns the parsed options; `inputs` is an ordered list of layer and directory pairs.
 */
export function parseMergeArgs(argv) {
  const options = { inputs: [], outputDir: join(REPO_ROOT, 'coverage', 'merged'), targetDir: null, targetIdentityPath: null, allowPlatformMerge: false, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--out') {
      options.outputDir = argv[index + 1]
      index += 1
      continue
    }
    if (argument === '--target') {
      options.targetDir = argv[index + 1] ?? null
      index += 1
      continue
    }
    if (argument === '--target-identity') {
      options.targetIdentityPath = argv[index + 1] ?? null
      index += 1
      continue
    }
    if (argument === '--input') {
      options.inputs.push({ specification: argv[index + 1] ?? '' })
      index += 1
      continue
    }
    if (argument === '--allow-platform-merge') {
      options.allowPlatformMerge = true
      continue
    }
    if (argument === '--json') {
      options.json = true
      continue
    }
    if (argument.startsWith('--')) throw new Error('unknown argument: ' + argument)
    options.inputs.push({ specification: argument })
  }
  return options
}

/** Split one `layer=directory` input specification. */
function parseInputSpecification(specification, repoRoot) {
  const separator = specification.indexOf('=')
  const layer = separator === -1 ? null : specification.slice(0, separator)
  const directory = separator === -1 ? specification : specification.slice(separator + 1)
  if (directory.length === 0) throw new Error('input report directory is empty: ' + specification)
  return { layer, reportDir: resolve(repoRoot, directory) }
}

/** Resolve the target identity for the CLI. */
function resolveCliTarget({ repoRoot, targetDir, targetIdentityPath }) {
  if (targetIdentityPath !== null) {
    const parsed = JSON.parse(readFileSync(resolve(repoRoot, targetIdentityPath), 'utf8'))
    if (isPlainObject(parsed) && parsed.manifestVersion !== undefined && parsed.identity !== undefined) {
      return resolveTargetIdentity({ targetManifest: parsed, kind: 'run-manifest' })
    }
    return resolveTargetIdentity({ targetIdentity: parsed, kind: 'explicit' })
  }
  if (targetDir !== null) {
    const directory = resolve(repoRoot, targetDir)
    const manifest = readRunManifest(directory)
    if (manifest !== null) {
      const verification = verifyRunManifest({ repoRoot, reportDir: directory, manifest })
      if (!verification.ok) return { ok: false, problems: verification.problems }
      return resolveTargetIdentity({ targetManifest: manifest, kind: 'run-manifest' })
    }
    const identityPath = join(directory, 'report-identity.json')
    if (existsSync(identityPath)) {
      return resolveTargetIdentity({ targetIdentity: JSON.parse(readFileSync(identityPath, 'utf8')), kind: 'report-identity' })
    }
    return { ok: false, problems: [{ code: 'target-unreadable', detail: 'no run manifest and no report identity in ' + directory }] }
  }
  return resolveTargetIdentity({ targetIdentity: computeRunIdentity({ repoRoot }), kind: 'live-identity' })
}

/**
 * Run the merge command line.
 *
 * Exit codes: 0 published, 2 refused or unverifiable. A refused merge never
 * writes the output directory.
 * @param options - execution inputs.
 * @param options.argv - arguments after the script path.
 * @param options.repoRoot - repository root.
 * @param options.stdout - human-readable sink.
 * @param options.stderr - diagnostic sink.
 * @returns the process exit code.
 */
export function runMergeCli({ argv = process.argv.slice(2), repoRoot = process.cwd(), stdout = console.log, stderr = console.error } = {}) {
  let options
  try {
    options = parseMergeArgs(argv)
  } catch (error) {
    stderr('merge refused: ' + String(error instanceof Error ? error.message : error))
    return 2
  }
  if (options.inputs.length === 0) {
    stderr('merge refused: at least one input report directory is required')
    return 2
  }
  let target
  let scopeFiles
  try {
    target = resolveCliTarget({ repoRoot, targetDir: options.targetDir, targetIdentityPath: options.targetIdentityPath })
    const manifest = loadManifest(join(repoRoot, 'scripts', 'coverage', 'scope.manifest.json'))
    const scope = resolveScope({ manifest, repoRoot })
    scopeFiles = new Set(scope.domains.flatMap(domain => domain.included))
  } catch (error) {
    stderr('merge refused: ' + String(error instanceof Error ? error.message : error))
    return 2
  }
  if (!target.ok) {
    const output = { published: false, errors: target.problems }
    if (options.json) stdout(JSON.stringify(output, null, 2))
    else stderr('merge refused: ' + JSON.stringify(target.problems, null, 2))
    return 2
  }
  let bundles
  try {
    bundles = options.inputs.map(input => {
      const parsed = parseInputSpecification(input.specification, repoRoot)
      return loadReportBundle(parsed.reportDir, { layer: parsed.layer ?? undefined })
    })
  } catch (error) {
    stderr('merge refused: ' + String(error instanceof Error ? error.message : error))
    return 2
  }
  const merged = mergeReportBundles({
    bundles,
    targetIdentity: target.identity,
    allowPlatformMerge: options.allowPlatformMerge,
    repoRoot,
    knownFiles: [...scopeFiles],
    scopeFiles,
  })
  if (merged.errors.length > 0) {
    const output = { published: false, errors: merged.errors, warnings: merged.warnings }
    if (options.json) stdout(JSON.stringify(output, null, 2))
    else stderr('merge refused: ' + JSON.stringify(merged.errors, null, 2))
    return 2
  }
  const publication = publishMergedReport({ merged, outputDir: resolve(repoRoot, options.outputDir) })
  const output = {
    published: publication.published,
    outputDir: publication.outputDir,
    files: publication.files ?? [],
    target: merged.target,
    identity: merged.identity,
    inputs: merged.inputs,
    layers: merged.layers,
    totals: merged.totals,
    warnings: merged.warnings,
    errors: merged.errors,
  }
  if (options.json) {
    stdout(JSON.stringify(output, null, 2))
  } else {
    for (const warning of merged.warnings) stdout('merge warning: ' + JSON.stringify(warning))
    stdout('merged ' + String(merged.inputs.length) + ' report(s) from ' + String(merged.layers.length) + ' layer(s) into ' + String(publication.outputDir))
    for (const input of merged.inputs) stdout('  input ' + input.layer + ': ' + input.reportDir + ' files=' + String(input.files))
    for (const metric of METRICS.slice(0, 3)) {
      const value = merged.totals[metric]
      stdout('  ' + metric + ': ' + String(value.covered) + '/' + String(value.total))
    }
  }
  return publication.published ? 0 : 2
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runMergeCli()
}
