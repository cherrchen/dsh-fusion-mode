/**
 * Shared contract for coverage collection layers.
 *
 * A layer is one collector that observes real execution and hands back
 * canonical Istanbul file coverage keyed by source positions. Merge accepts a
 * layer only when its identity declares the same source fingerprint as the
 * target AND a mapping contract that is semantically compatible; this module
 * builds that identity from file content so a layer can never claim a source
 * identity a later consumer cannot verify.
 *
 * Mapping contracts:
 * - canonical-source-position/v1: counts refer to positions in the repository
 *   source file itself (plain JavaScript, or generated code mapped through its
 *   real source map).
 * - generated-bundle/v1: counts refer to positions in a generated bundle and
 *   are NOT source coverage; they may be reported as evidence but never merged
 *   into the source coverage domain.
 *
 * @module scripts/coverage/layers/contract
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, posix, sep } from 'node:path'

/** Mapping contract of counts keyed by repository source positions. */
export const CANONICAL_MAPPING_CONTRACT = 'canonical-source-position/v1'

/** Mapping contract of counts keyed by generated (bundle) positions. */
export const GENERATED_BUNDLE_MAPPING_CONTRACT = 'generated-bundle/v1'

/** Mapping contract the vitest v8 provider declares for instrumented source. */
export const VITEST_MAPPING_CONTRACT = 'vite-ts-instrument/source-map'

/** Version of the layer report-identity sidecar written by this module. */
export const LAYER_IDENTITY_VERSION = 1

/** Hash one buffer or string with sha256. */
function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

/** Hash one JSON-serialisable value. */
function hashJson(value) {
  return sha256Hex(JSON.stringify(value))
}

/**
 * Convert one path to the repository-relative posix form.
 * @param file - absolute or already relative path.
 * @param repoRoot - repository root.
 * @returns the repository-relative posix path.
 */
export function toRepoRelative(file, repoRoot) {
  const root = repoRoot.split(sep).join(posix.sep)
  const normalized = file.split(sep).join(posix.sep)
  const prefix = root.endsWith('/') ? root : root + '/'
  return normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized
}

/**
 * Fingerprint a set of repository files by path and byte content.
 *
 * Sorting makes the digest order-independent and NUL separators keep the
 * path/content boundary unambiguous. This is the same algorithm
 * buildReportIdentity uses, so a layer identity and the target identity are
 * directly comparable.
 * @param files - repository-relative posix paths.
 * @param repoRoot - repository root.
 * @returns the sha256 hex digest.
 */
export function layerSourceFingerprint(files, repoRoot) {
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    hash.update(file)
    hash.update('\u0000')
    hash.update(readFileSync(join(repoRoot, file)))
    hash.update('\u0000')
  }
  return hash.digest('hex')
}

/**
 * Read one repository file and return its content identity.
 * @param file - repository-relative posix path.
 * @param repoRoot - repository root.
 * @returns the file name, sha256 digest and byte length.
 */
export function fileContentIdentity(file, repoRoot) {
  const bytes = readFileSync(join(repoRoot, file))
  return { file, sha256: sha256Hex(bytes), bytes: bytes.length }
}

/** Write one JSON file at its final path through a rename. */
function writeJsonAtomic(path, value) {
  mkdirSync(join(path, '..'), { recursive: true })
  const temporary = path + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
  renameSync(temporary, path)
}

/**
 * Build the report-identity sidecar of one collection layer.
 *
 * The identity carries the source fingerprint of every file whose positions
 * the coverage counts describe, the mapping contract, and the collector
 * provenance. Merge compares the source fingerprint against the target and
 * refuses a layer whose mapping contract is not compatible.
 *
 * @param options - identity inputs.
 * @param options.files - repository-relative source files the layer measured.
 * @param options.repoRoot - repository root.
 * @param options.layer - layer name (for example node-v8).
 * @param options.provider - collector provider id (for example node-v8).
 * @param options.providerVersion - collector or runtime version.
 * @param options.transformation - collector transformation description.
 * @param options.mappingContract - mapping contract declared by the collector.
 * @param options.sourceMaps - whether source maps were applied.
 * @param options.includeUnloadedFiles - whether unloaded source files were included.
 * @param options.scopeManifestFingerprint - fingerprint of the declared file set.
 * @param options.metadata - extra bounded provenance recorded on the layer input.
 * @returns the report-identity sidecar.
 */
export function buildLayerIdentity(options) {
  const {
    files,
    repoRoot,
    layer,
    provider,
    providerVersion,
    transformation,
    mappingContract,
    sourceMaps = false,
    includeUnloadedFiles = false,
    scopeManifestFingerprint = null,
    metadata = {},
  } = options
  const transformationContract = {
    provider,
    providerVersion,
    transformation,
    sourceMaps,
    includeUnloadedFiles,
    mappingContract,
  }
  return {
    identityVersion: LAYER_IDENTITY_VERSION,
    sourceFingerprint: layerSourceFingerprint(files, repoRoot),
    scopeManifestFingerprint: scopeManifestFingerprint ?? hashJson(files),
    provider,
    providerVersion,
    transformation,
    mappingContract,
    sourceMaps,
    includeUnloadedFiles,
    transformationContract,
    layer,
    platform: process.platform + '-' + process.arch,
    node: process.version,
    harness: layer,
    producedBy: 'scripts/coverage/layers/' + String(layer),
    metadata,
  }
}

/**
 * Write one layer bundle into a report directory.
 *
 * The bundle is the exact downstream form merge consumes: coverage-final.json
 * plus the report-identity.json sidecar. Each file is written through a rename
 * so a failed layer write never leaves a half-written JSON document.
 *
 * @param options - bundle inputs.
 * @param options.reportDir - destination directory.
 * @param options.coverage - Istanbul coverage keyed by repository-relative path.
 * @param options.identity - report-identity sidecar.
 * @returns the list of written file names.
 */
export function writeLayerBundle({ reportDir, coverage, identity }) {
  mkdirSync(reportDir, { recursive: true })
  writeJsonAtomic(join(reportDir, 'coverage-final.json'), coverage)
  writeJsonAtomic(join(reportDir, 'report-identity.json'), identity)
  return ['coverage-final.json', 'report-identity.json']
}

/**
 * Read and parse the report identity of one report directory.
 * @param reportDir - report directory.
 * @returns the identity, or null when absent or unreadable.
 */
export function readLayerIdentity(reportDir) {
  const path = join(reportDir, 'report-identity.json')
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}
