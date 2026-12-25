/**
 * artifact-receipt — the machine-checkable identity record of the ONE
 * release candidate tarball.
 *
 * The release pipeline packs exactly once, verifies that exact file through
 * every gate, publishes that exact file, and reconciles the remotes against
 * it. The receipt is the persistent anchor of that chain: it records every
 * identity digest of the artifact (including the SHA-512 base64 `integrity`
 * string npm reports as `dist.integrity`), where the artifact came from, the
 * same-runner control repack comparison, the release asset inventory with
 * the SBOM and NOTICE digests and generator versions, the verification and
 * audit summary, and the provenance expectation (including the exact v0.0.0
 * manual-bootstrap exemption). `verify` recomputes the digests of a
 * candidate file and the internal consistency of the receipt itself —
 * nobody has to trust a JSON document that contradicts its own bytes.
 *
 * @module scripts/artifact-receipt
 */

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactIdentity, readTarGz } from './artifact-identity.mjs'

export const SCHEMA_VERSION = 1
export const RECEIPT_ASSET_NAME = 'release-candidate.json'

/** Generator versions recorded for the companion release assets. */
export const GENERATORS = Object.freeze({
  sbom: Object.freeze({ name: 'generate-sbom.mjs', version: '1' }),
  notice: Object.freeze({ name: 'sync-bundle-metadata.mjs', version: '1' }),
})

const SHA256 = /^[0-9a-f]{64}$/u
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u
const USAGE = `Usage:
  node scripts/artifact-receipt.mjs write --tarball <file> --out <file> [--tag <vX.Y.Z>] [--commit <sha>] [--control-repack <file>] [--run-url <url>] [--pnpm <version>] [--sbom <file>] [--notice <file>] [--gates <csv>] [--security-audit-report <file>] [--workflow-path <path>] [--repository <owner/repo>]
  node scripts/artifact-receipt.mjs verify --receipt <file> --tarball <file> [--sbom <file>]`

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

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
  const version = manifestVersion(tarball)
  const provenanceExpectation = {
    expectProvenance: version !== '0.0.0',
    exemption: version === '0.0.0' ? 'v0.0.0-manual-bootstrap' : null,
    workflowPath: details.workflowPath ?? '.github/workflows/release.yml',
    repository: details.repository ?? 'cherrchen/dsh-fusion-preset',
  }
  const assets = [
    { name: basename(tarball), role: 'tarball', primary: true, releaseAsset: true, sha256: identity.compressedSha256 },
  ]
  if (details.sbom !== undefined) {
    assets.push({
      name: basename(details.sbom),
      role: 'sbom',
      primary: false,
      releaseAsset: true,
      sha256: sha256Bytes(readFileSync(details.sbom)),
      generator: { ...GENERATORS.sbom },
    })
  }
  if (details.notice !== undefined) {
    assets.push({
      name: basename(details.notice),
      role: 'notice',
      primary: false,
      releaseAsset: false,
      sha256: sha256Bytes(readFileSync(details.notice)),
      generator: { ...GENERATORS.notice },
    })
  }
  assets.push({
    name: details.receiptName ?? RECEIPT_ASSET_NAME,
    role: 'receipt',
    primary: false,
    releaseAsset: true,
    selfReferential: true,
  })
  const receipt = {
    schemaVersion: SCHEMA_VERSION,
    generator: 'artifact-receipt.mjs',
    artifact: { fileName: basename(tarball), ...identity },
    source: { version },
    toolchain: { node: process.version, platform: process.platform, arch: process.arch },
    assets,
    provenanceExpectation,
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
  const verification = {}
  if (details.gates !== undefined) {
    const gates = details.gates.split(',').map(gate => gate.trim()).filter(gate => gate !== '')
    if (gates.length === 0) throw new Error('gates must name at least one gate')
    verification.gates = gates
  }
  if (details.securityAuditReport !== undefined) {
    const report = JSON.parse(readFileSync(details.securityAuditReport, 'utf8'))
    if (report === null || typeof report !== 'object' || typeof report.verdict !== 'string' || report.summary === null || typeof report.summary !== 'object') {
      throw new Error('security audit report must carry a verdict and a summary object')
    }
    verification.securityAudit = { verdict: report.verdict, summary: report.summary }
  }
  if (Object.keys(verification).length > 0) receipt.verification = verification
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
  if (value.assets !== undefined) {
    if (!Array.isArray(value.assets) || value.assets.length === 0) {
      errors.push('assets must be a non-empty array')
    } else {
      let tarballCount = 0
      for (const asset of value.assets) {
        if (asset === null || typeof asset !== 'object' || Array.isArray(asset)) {
          errors.push('asset entry is not an object')
          continue
        }
        if (typeof asset.name !== 'string' || asset.name === '') errors.push('asset entry has no name')
        if (typeof asset.role !== 'string' || asset.role === '') errors.push('asset entry has no role')
        if (asset.selfReferential === true) {
          if (asset.sha256 !== undefined) errors.push(`self-referential asset ${String(asset.name)} must not carry a sha256`)
        } else if (!SHA256.test(asset.sha256 ?? '')) {
          errors.push(`asset ${String(asset.name)} sha256 is malformed`)
        }
        if (asset.generator !== undefined) {
          const generator = asset.generator
          if (generator === null || typeof generator !== 'object' || typeof generator.name !== 'string' || generator.name === '' || typeof generator.version !== 'string' || generator.version === '') {
            errors.push(`asset ${String(asset.name)} generator is malformed`)
          }
        }
        if (asset.role === 'tarball') {
          tarballCount += 1
          if (asset.primary !== true) errors.push('tarball asset must be primary')
          if (asset.sha256 !== artifact?.compressedSha256) errors.push('tarball asset sha256 disagrees with artifact.compressedSha256')
        }
      }
      if (tarballCount !== 1) errors.push('assets must carry exactly one tarball entry')
    }
  }
  if (value.controlRepack !== undefined) {
    const control = value.controlRepack
    if (control === null || typeof control !== 'object' || !SHA256.test(control.compressedSha256 ?? '') || typeof control.matchesPrimary !== 'boolean') {
      errors.push('controlRepack is malformed')
    } else if (control.matchesPrimary !== (control.compressedSha256 === artifact?.compressedSha256)) {
      errors.push('controlRepack.matchesPrimary disagrees with the recorded digests')
    }
  }
  if (value.provenanceExpectation !== undefined) {
    const expectation = value.provenanceExpectation
    if (expectation === null || typeof expectation !== 'object' || Array.isArray(expectation)) {
      errors.push('provenanceExpectation is malformed')
    } else {
      if (typeof expectation.expectProvenance !== 'boolean') errors.push('provenanceExpectation.expectProvenance must be boolean')
      if (expectation.exemption !== null && typeof expectation.exemption !== 'string') errors.push('provenanceExpectation.exemption must be a string or null')
      if (typeof expectation.workflowPath !== 'string' || expectation.workflowPath === '') errors.push('provenanceExpectation.workflowPath is missing')
      if (typeof expectation.repository !== 'string' || expectation.repository === '') errors.push('provenanceExpectation.repository is missing')
      if (source?.version === '0.0.0') {
        if (expectation.expectProvenance !== false || expectation.exemption !== 'v0.0.0-manual-bootstrap') errors.push('provenanceExpectation must exempt the v0.0.0 bootstrap version')
      } else if (typeof source?.version === 'string') {
        if (expectation.expectProvenance !== true || expectation.exemption !== null) errors.push('provenanceExpectation must expect provenance after the bootstrap version')
      }
    }
  }
  if (value.verification !== undefined) {
    const verification = value.verification
    if (verification === null || typeof verification !== 'object' || Array.isArray(verification)) {
      errors.push('verification is malformed')
    } else {
      if (verification.gates !== undefined && (!Array.isArray(verification.gates) || verification.gates.length === 0 || verification.gates.some(gate => typeof gate !== 'string' || gate === ''))) {
        errors.push('verification.gates must be non-empty strings')
      }
      if (verification.securityAudit !== undefined) {
        const audit = verification.securityAudit
        if (audit === null || typeof audit !== 'object' || typeof audit.verdict !== 'string' || audit.summary === null || typeof audit.summary !== 'object') errors.push('verification.securityAudit is malformed')
      }
      if (verification.gates === undefined && verification.securityAudit === undefined) errors.push('verification carries no verification facts')
    }
  }
  return errors
}

/**
 * Recompute the digests of `tarball` and report every mismatch against the
 * receipt — including the receipt's own internal consistency (the embedded
 * version/tag must agree with the bytes the tarball actually carries, the
 * asset inventory must agree with the tarball and provided companions).
 */
export function verifyReceipt(receipt, tarball, companions = {}) {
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
  if (Array.isArray(receipt.assets)) {
    const tarballAsset = receipt.assets.find(asset => asset.role === 'tarball')
    if (tarballAsset !== undefined && (tarballAsset.name !== receipt.artifact?.fileName || tarballAsset.sha256 !== identity.compressedSha256)) {
      mismatches.push(`assets.tarball: receipt=${JSON.stringify(tarballAsset)} does not match the tarball`)
    }
    const noticeAsset = receipt.assets.find(asset => asset.role === 'notice')
    if (noticeAsset !== undefined) {
      const member = readTarGz(tarball).get('package/NOTICE')
      if (member === undefined) mismatches.push('assets.notice: the tarball carries no package/NOTICE member')
      else if (sha256Bytes(member) !== noticeAsset.sha256) mismatches.push(`assets.notice: receipt=${String(noticeAsset.sha256)} tarball=${sha256Bytes(member)}`)
    }
    const sbomAsset = receipt.assets.find(asset => asset.role === 'sbom')
    if (sbomAsset !== undefined && companions.sbom !== undefined) {
      const digest = sha256Bytes(readFileSync(companions.sbom))
      if (digest !== sbomAsset.sha256) mismatches.push(`assets.sbom: receipt=${String(sbomAsset.sha256)} file=${digest}`)
    }
  }
  if (receipt.controlRepack !== undefined) {
    const supposed = receipt.controlRepack.compressedSha256 === identity.compressedSha256
    if (receipt.controlRepack.matchesPrimary !== supposed) mismatches.push(`controlRepack: matchesPrimary=${String(receipt.controlRepack.matchesPrimary)} disagrees with the recorded bytes`)
    if (receipt.controlRepack.matchesPrimary !== true) mismatches.push('controlRepack.matchesPrimary: the control repack diverged — the pack is not reproducible and the candidate must be refused')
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
    '--sbom': 'sbom',
    '--notice': 'notice',
    '--gates': 'gates',
    '--security-audit-report': 'securityAuditReport',
    '--workflow-path': 'workflowPath',
    '--repository': 'repository',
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
    const out = resolve(requireOption(options, 'out'))
    const receipt = receiptFor(tarball, { ...options, receiptName: basename(out) })
    const errors = validateReceipt(receipt)
    if (errors.length > 0) {
      for (const error of errors) logger.error(`[artifact-receipt] invalid receipt: ${error}`)
      return 1
    }
    writeFileSync(out, JSON.stringify(receipt, null, 2) + '\n')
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
  const companions = options.sbom === undefined ? {} : { sbom: resolve(options.sbom) }
  const verification = verifyReceipt(receipt, tarballPath, companions)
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
