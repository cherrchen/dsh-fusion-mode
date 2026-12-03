#!/usr/bin/env node
/**
 * Coverage report identity and merge.
 *
 * A coverage number is only meaningful together with the source identity it
 * was produced from. This module makes that identity explicit and refuses to
 * combine reports that cannot prove it:
 *
 *   - every input carries a sidecar identity (source fingerprint, scope
 *     manifest fingerprint, provider and provider version, transformation);
 *   - every input's file structures must be byte-identical for the maps the
 *     counts refer to, so two different mappings can never be added;
 *   - an identical report imported twice contributes once;
 *   - the merged output records which platforms and harnesses contributed.
 *
 * Percentages are never averaged and never added: only hit counts are summed,
 * and the report layer derives every percentage from the summed counts.
 *
 * @module scripts/coverage/merge
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT, loadManifest, resolveScope } from './scope.mjs'

/** Identity fields that must match exactly for any merge. */
const STRICT_IDENTITY_FIELDS = [
  'sourceFingerprint',
  'scopeManifestFingerprint',
  'provider',
  'providerVersion',
  'transformation',
]

/** Identity fields that may differ but must then be recorded. */
const VARIABLE_IDENTITY_FIELDS = ['platform', 'node', 'harness', 'producedBy']

/** Metric maps carried by one Istanbul file coverage entry. */
const MAP_FIELDS = { statements: ['s', 'statementMap'], branches: ['b', 'branchMap'], functions: ['f', 'fnMap'] }

/** Hash one JSON-serialisable value with stable key order. */
function hashJson(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

/**
 * Build the identity sidecar for one coverage run.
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
  return {
    identityVersion: 1,
    sourceFingerprint: hash.digest('hex'),
    scopeManifestFingerprint: createHash('sha256').update(manifestRaw).digest('hex'),
    provider: manifest.measurement.provider,
    providerVersion: tool.coverageProvider ?? 'unknown',
    transformation: 'vite-ts-instrument',
    platform: tool.platform ?? process.platform + '-' + process.arch,
    node: tool.node ?? process.version,
    harness: tool.harness ?? 'vitest',
    producedBy: tool.producedBy ?? 'pnpm test:coverage',
    fileCount: files.length,
  }
}

/**
 * Load one Istanbul coverage report and its identity sidecar.
 * @param reportDir - directory holding `coverage-final.json` and `report-identity.json`.
 * @returns the report, its identity, and its content digest.
 */
export function loadReportBundle(reportDir) {
  const coveragePath = join(reportDir, 'coverage-final.json')
  const identityPath = join(reportDir, 'report-identity.json')
  if (!existsSync(coveragePath)) throw new Error('missing coverage report: ' + coveragePath)
  if (!existsSync(identityPath)) throw new Error('missing report identity sidecar: ' + identityPath)
  const raw = readFileSync(coveragePath, 'utf8')
  return {
    reportDir,
    coverage: JSON.parse(raw),
    identity: JSON.parse(readFileSync(identityPath, 'utf8')),
    digest: createHash('sha256').update(raw).digest('hex'),
  }
}

/**
 * Normalize report file keys to repository-relative posix paths.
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
  for (const [metric, [countField, mapField]] of Object.entries(MAP_FIELDS)) {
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

/**
 * Merge several report bundles under identity verification.
 *
 * @param options - merge inputs.
 * @param options.bundles - report bundles produced by {@link loadReportBundle}.
 * @param options.allowPlatformMerge - accept reports from more than one platform.
 * @param options.repoRoot - repository root.
 * @returns the merged coverage object, the contributing identity set and any warnings.
 */
export function mergeReportBundles({ bundles, allowPlatformMerge = false, repoRoot = REPO_ROOT }) {
  if (bundles.length === 0) throw new Error('no coverage reports to merge')
  const reference = bundles[0].identity
  const errors = []
  const warnings = []
  const platforms = new Set()
  const seen = new Set()
  const merged = new Map()
  const contributed = []
  for (const bundle of bundles) {
    const identityErrorsBefore = errors.length
    for (const field of STRICT_IDENTITY_FIELDS) {
      if (bundle.identity[field] !== reference[field]) {
        errors.push({ code: 'identity-mismatch', field, expected: reference[field], actual: bundle.identity[field], report: bundle.reportDir })
      }
    }
    platforms.add(bundle.identity.platform)
    if (errors.length > identityErrorsBefore) continue
    if (seen.has(bundle.digest)) {
      warnings.push({ code: 'duplicate-report', detail: bundle.reportDir })
      continue
    }
    seen.add(bundle.digest)
    const files = normalizeReport(bundle.coverage, repoRoot)
    for (const [file, entry] of files) {
      const existing = merged.get(file)
      if (existing === undefined) {
        merged.set(file, structuredClone(entry))
        continue
      }
      const mismatches = mappingMismatches(existing, entry)
      if (mismatches.length > 0) {
        errors.push({ code: 'mapping-mismatch', file, mismatches, report: bundle.reportDir })
        continue
      }
      for (const [countField] of Object.values(MAP_FIELDS)) {
        for (const key of Object.keys(entry[countField] ?? {})) {
          const current = existing[countField][key]
          const incoming = entry[countField][key]
          // Branch counters are per-location arrays; statement and function
          // counters are scalars. Sum position by position either way.
          existing[countField][key] = Array.isArray(incoming)
            ? incoming.map((value, position) => (current?.[position] ?? 0) + value)
            : (current ?? 0) + incoming
        }
      }
    }
    contributed.push({ reportDir: bundle.reportDir, identity: bundle.identity })
  }
  if (platforms.size > 1 && !allowPlatformMerge) {
    errors.push({ code: 'cross-platform-merge-refused', platforms: [...platforms] })
  }
  if (platforms.size > 1) {
    warnings.push({ code: 'cross-platform-merge', platforms: [...platforms], detail: 'each contributing platform is recorded in the merged identity' })
  }
  const variable = Object.fromEntries(
    VARIABLE_IDENTITY_FIELDS.map(field => [field, [...new Set(contributed.map(entry => entry.identity[field]))]]),
  )
  return {
    coverage: Object.fromEntries(merged),
    identity: {
      ...reference,
      ...Object.fromEntries(Object.entries(variable).map(([field, values]) => [field, values.length === 1 ? values[0] : values])),
      mergedFrom: contributed.length,
    },
    errors,
    warnings,
  }
}

/** Entry point: merge two or more report directories into one output directory. */
function main() {
  const argv = process.argv.slice(2)
  const outputIndex = argv.indexOf('--out')
  const output = outputIndex === -1 ? join(REPO_ROOT, 'coverage', 'merged') : argv[outputIndex + 1]
  const inputs = argv.filter((argument, index) => !argument.startsWith('--') && index !== outputIndex + 1)
  const allowPlatformMerge = argv.includes('--allow-platform-merge')
  const bundles = inputs.map(directory => loadReportBundle(directory))
  const manifest = loadManifest()
  const scope = resolveScope({ manifest })
  const inScope = new Set(scope.domains.flatMap(domain => domain.included))
  const merged = mergeReportBundles({ bundles, allowPlatformMerge })
  // A merged report may only describe files the scope manifest declares; an
  // out-of-scope file would silently change the denominator.
  for (const file of Object.keys(merged.coverage)) {
    if (!inScope.has(file)) merged.errors.push({ code: 'out-of-scope-file', file })
  }
  if (merged.errors.length > 0) {
    console.error('merge refused: ' + JSON.stringify(merged.errors, null, 2))
    process.exitCode = 2
    return
  }
  for (const warning of merged.warnings) console.warn('merge warning: ' + JSON.stringify(warning))
  writeFileSync(join(output, 'coverage-final.json'), JSON.stringify(merged.coverage) + '\n')
  writeFileSync(join(output, 'report-identity.json'), JSON.stringify(merged.identity, null, 2) + '\n')
  console.log('merged ' + merged.identity.mergedFrom + ' report(s) into ' + output)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
