/**
 * artifact-receipt — the machine-checkable identity record of the ONE
 * release candidate tarball.
 *
 * The release pipeline packs exactly once, verifies that exact file through
 * every gate, publishes that exact file, and reconciles the remotes against
 * it. The receipt is the persistent anchor of that chain: it records every
 * identity digest of the artifact (including the SHA-512 base64 `integrity`
 * string npm reports as `dist.integrity`), where the artifact came from, and
 * the same-runner control repack comparison. `verify` recomputes the digests
 * of a candidate file and the internal consistency of the receipt itself —
 * nobody has to trust a JSON document that contradicts its own bytes.
 *
 * @module scripts/artifact-receipt
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactIdentity, readTarGz } from './check-pack.mjs'

export const SCHEMA_VERSION = 1

const SHA256 = /^[0-9a-f]{64}$/u
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u
const USAGE = `Usage:
  node scripts/artifact-receipt.mjs write --tarball <file> --out <file> [--tag <vX.Y.Z>] [--commit <sha>] [--control-repack <file>] [--run-url <url>] [--pnpm <version>]
  node scripts/artifact-receipt.mjs verify --receipt <file> --tarball <file>`

/** The version the tarball itself declares in `package/package.json`. */
export function manifestVersion(tarball) {
  const entry = readTarGz(tarball).get('package/package.json')
  if (entry === undefined) throw new Error(`${tarball} carries no package/package.json`)
  const version = JSON.parse(entry.toString('utf8')).version
  if (typeof version !== 'string') throw new Error(`${tarball} package/package.json has no version string`)
  return version
}

/**
 * Assemble the receipt for one packed tarball. `details` carries the facts
 * the artifact cannot know about itself; everything digest-shaped is computed
 * from the file, never accepted as input.
 */
export function receiptFor(tarball, details = {}) {
  const identity = artifactIdentity(tarball)
  const receipt = {
    schemaVersion: SCHEMA_VERSION,
    generator: 'artifact-receipt.mjs',
    artifact: { fileName: basename(tarball), ...identity },
    source: { version: manifestVersion(tarball) },
    toolchain: { node: process.version, platform: process.platform, arch: process.arch },
  }
  if (details.tag !== undefined) receipt.source.tag = details.tag
  if (details.commit !== undefined) receipt.source.commit = details.commit
  if (details.pnpm !== undefined) receipt.toolchain.pnpm = details.pnpm
  if (details.runUrl !== undefined) receipt.run = { url: details.runUrl }
  if (details.controlRepack !== undefined) {
    const control = artifactIdentity(details.controlRepack)
    receipt.controlRepack = {
      compressedSha256: control.compressedSha256,
      matchesPrimary: control.compressedSha256 === identity.compressedSha256,
    }
  }
  return receipt
}

/** Structural validation: every error the document carries, or an empty list. */
export function validateReceipt(value) {
  const errors = []
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['receipt is not an object']
  if (value.schemaVersion !== SCHEMA_VERSION) errors.push(`schemaVersion must be ${String(SCHEMA_VERSION)}`)
  const artifact = value.artifact
  if (artifact === null || typeof artifact !== 'object') {
    errors.push('artifact is missing')
  } else {
    if (typeof artifact.fileName !== 'string' || artifact.fileName === '') errors.push('artifact.fileName is missing')
    if (!SHA256.test(artifact.compressedSha256 ?? '')) errors.push('artifact.compressedSha256 is malformed')
    if (typeof artifact.compressedSha512 !== 'string' || !/^[0-9a-f]{128}$/u.test(artifact.compressedSha512)) errors.push('artifact.compressedSha512 is malformed')
    if (typeof artifact.integrity !== 'string' || !artifact.integrity.startsWith('sha512-')) errors.push('artifact.integrity is malformed')
    if (!Number.isInteger(artifact.compressedBytes) || artifact.compressedBytes <= 0) errors.push('artifact.compressedBytes is malformed')
    if (!SHA256.test(artifact.uncompressedSha256 ?? '')) errors.push('artifact.uncompressedSha256 is malformed')
    if (!Number.isInteger(artifact.uncompressedBytes) || artifact.uncompressedBytes <= 0) errors.push('artifact.uncompressedBytes is malformed')
    if (!Number.isInteger(artifact.memberCount) || artifact.memberCount <= 0) errors.push('artifact.memberCount is malformed')
    if (!SHA256.test(artifact.memberManifestSha256 ?? '')) errors.push('artifact.memberManifestSha256 is malformed')
    if (artifact.keyMembers === null || typeof artifact.keyMembers !== 'object') errors.push('artifact.keyMembers is missing')
  }
  const source = value.source
  if (source === null || typeof source !== 'object') {
    errors.push('source is missing')
  } else {
    if (typeof source.version !== 'string' || !SEMVER.test(source.version)) errors.push('source.version is missing or not semver')
    if (source.tag !== undefined && (typeof source.tag !== 'string' || !source.tag.startsWith('v'))) errors.push('source.tag must be the v-prefixed release tag')
    if (source.commit !== undefined && (typeof source.commit !== 'string' || !/^[0-9a-f]{40}$/u.test(source.commit))) errors.push('source.commit must be a full commit sha')
  }
  const toolchain = value.toolchain
  if (toolchain === null || typeof toolchain !== 'object') {
    errors.push('toolchain is missing')
  } else {
    for (const key of ['node', 'platform', 'arch']) {
      if (typeof toolchain[key] !== 'string' || toolchain[key] === '') errors.push(`toolchain.${key} is missing`)
    }
  }
  if (value.controlRepack !== undefined) {
    const control = value.controlRepack
    if (control === null || typeof control !== 'object' || !SHA256.test(control.compressedSha256 ?? '') || typeof control.matchesPrimary !== 'boolean') {
      errors.push('controlRepack is malformed')
    }
  }
  return errors
}

/**
 * Recompute the digests of `tarball` and report every mismatch against the
 * receipt — including the receipt's own internal consistency (the embedded
 * version/tag must agree with the bytes the tarball actually carries).
 */
export function verifyReceipt(receipt, tarball) {
  const mismatches = []
  const identity = artifactIdentity(tarball)
  for (const key of ['compressedSha256', 'compressedBytes', 'compressedSha512', 'integrity', 'uncompressedSha256', 'uncompressedBytes', 'memberCount', 'memberManifestSha256']) {
    if (receipt.artifact?.[key] !== identity[key]) mismatches.push(`${key}: receipt=${JSON.stringify(receipt.artifact?.[key])} tarball=${JSON.stringify(identity[key])}`)
  }
  const expectedKeys = receipt.artifact?.keyMembers ?? {}
  for (const [name, digest] of Object.entries(expectedKeys)) {
    if (identity.keyMembers[name] !== digest) mismatches.push(`keyMembers.${name}: receipt=${digest} tarball=${JSON.stringify(identity.keyMembers[name])}`)
  }
  for (const name of Object.keys(identity.keyMembers)) {
    if (!(name in expectedKeys)) mismatches.push(`keyMembers.${name}: absent from receipt`)
  }
  if (receipt.controlRepack !== undefined && receipt.controlRepack.matchesPrimary !== true) {
    mismatches.push('controlRepack.matchesPrimary: the control repack diverged — the pack is not reproducible and the candidate must be refused')
  }
  const version = manifestVersion(tarball)
  if (receipt.source?.version !== version) mismatches.push(`source.version: receipt=${JSON.stringify(receipt.source?.version)} manifest=${version}`)
  if (receipt.source?.tag !== undefined && receipt.source.tag !== `v${version}`) mismatches.push(`source.tag: receipt=${receipt.source.tag} does not equal v${version}`)
  return { ok: mismatches.length === 0, mismatches }
}

/** Parse the CLI into `{ command, options }` or throw a usage error. */
export function parseArgs(argv) {
  const [command, ...rest] = argv
  if (command !== 'write' && command !== 'verify') throw new Error(`unknown command ${JSON.stringify(command)}\n\n${USAGE}`)
  const options = {}
  const flags = {
    '--tarball': 'tarball',
    '--out': 'out',
    '--receipt': 'receipt',
    '--tag': 'tag',
    '--commit': 'commit',
    '--control-repack': 'controlRepack',
    '--run-url': 'runUrl',
    '--pnpm': 'pnpm',
  }
  for (let index = 0; index < rest.length; index += 1) {
    const key = flags[rest[index]]
    if (key === undefined) throw new Error(`unknown option ${rest[index]}\n\n${USAGE}`)
    const value = rest[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${rest[index]} requires a value\n\n${USAGE}`)
    options[key] = value
    index += 1
  }
  return { command, options }
}

function requireOption(options, key) {
  if (options[key] === undefined) throw new Error(`--${key} is required\n\n${USAGE}`)
  return options[key]
}

/** CLI entry: write or verify a receipt. Returns the process exit code. */
export function main(argv = process.argv.slice(2), logger = console) {
  const { command, options } = parseArgs(argv)
  if (command === 'write') {
    const tarball = resolve(requireOption(options, 'tarball'))
    const receipt = receiptFor(tarball, options)
    const errors = validateReceipt(receipt)
    if (errors.length > 0) {
      for (const error of errors) logger.error(`[artifact-receipt] invalid receipt: ${error}`)
      return 1
    }
    writeFileSync(resolve(requireOption(options, 'out')), JSON.stringify(receipt, null, 2) + '\n')
    logger.log(`[artifact-receipt] wrote receipt for ${receipt.artifact.fileName} compressedSha256=${receipt.artifact.compressedSha256} integrity=${receipt.artifact.integrity}`)
    return 0
  }
  const receiptPath = resolve(requireOption(options, 'receipt'))
  const tarballPath = resolve(requireOption(options, 'tarball'))
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  const errors = validateReceipt(receipt)
  if (errors.length > 0) {
    for (const error of errors) logger.error(`[artifact-receipt] invalid receipt: ${error}`)
    return 1
  }
  const verification = verifyReceipt(receipt, tarballPath)
  if (!verification.ok) {
    for (const mismatch of verification.mismatches) logger.error(`[artifact-receipt] MISMATCH ${mismatch}`)
    return 1
  }
  logger.log('[artifact-receipt] the tarball matches every digest and the receipt is internally consistent')
  return 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`[artifact-receipt] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
