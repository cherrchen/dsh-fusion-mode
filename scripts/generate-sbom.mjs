/**
 * generate-sbom — the deterministic CycloneDX 1.6 SBOM of the release.
 *
 * The canonical scope is the shipped runtime closure (M8F-RDR-06): the
 * packages npm installs alongside the plugin, computed from the bundle
 * manifest and the lockfile alone. The DSH peer/host contract is recorded
 * as excluded components with a machine-readable closure property — it is
 * interface surface, never shipped code, and must never masquerade as the
 * runtime closure. The document is deterministic by construction: no
 * serial number, no timestamp, stable sorting everywhere, so two runs over
 * the same repository state produce byte-identical output. The artifact
 * binding lives in metadata.component.hashes — the SBOM is generated after
 * packing and never embedded in the tarball.
 *
 * @module scripts/generate-sbom
 */

import { writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Validation } from '@cyclonedx/cyclonedx-library'
import { artifactIdentity } from './check-pack.mjs'
import { closureLicenses, loadRepositoryFacts, peerContracts, REPO_ROOT, shippedClosure } from './release-closure.mjs'

export const GENERATOR_VERSION = 1
const USAGE = 'Usage: node scripts/generate-sbom.mjs --tarball <file> --out <file>'

/** The package-url of an npm package, with the scoped namespace encoded. */
export function packageUrl(name, version) {
  if (name.startsWith('@')) {
    const [scope, rest] = name.split('/')
    return `pkg:npm/${encodeURIComponent(scope)}/${rest}@${version}`
  }
  return `pkg:npm/${name}@${version}`
}

/** The SHA-512 hex digest the lockfile integrity string records. */
export function integrityHex(integrity) {
  const [algorithm, base64] = integrity.split('-', 2)
  if (algorithm !== 'sha512' || base64 === undefined) throw new Error(`unsupported integrity format: ${integrity}`)
  return Buffer.from(base64, 'base64').toString('hex')
}

function closureProperty(closure) {
  return { name: 'dsh-fusion-preset:closure', value: closure }
}

/**
 * Assemble the CycloneDX document. `facts` carries everything the document
 * records; nothing inside the document is time- or environment-dependent.
 */
export function buildSbom({ manifest, direct, closure, licenses, peers, identity, edges, artifactFile }) {
  const version = String(manifest.version)
  const rootRef = packageUrl('dsh-fusion-preset', version)
  const components = []
  for (const entry of closure) {
    const facts = licenses.find(license => license.name === entry.name)
    components.push({
      type: 'library',
      'bom-ref': packageUrl(entry.name, entry.version),
      name: entry.name,
      version: entry.version,
      scope: 'required',
      licenses: [{ license: { id: facts.license } }],
      hashes: [{ alg: 'SHA-512', content: integrityHex(entry.integrity) }],
      purl: packageUrl(entry.name, entry.version),
      properties: [closureProperty('runtime')],
      ...(facts.author === undefined ? {} : { authors: [{ name: facts.author }] }),
    })
  }
  for (const peer of peers) {
    components.push({
      type: 'library',
      'bom-ref': `${packageUrl(peer.name, peer.specifier)}`,
      name: peer.name,
      version: peer.specifier,
      scope: 'excluded',
      purl: packageUrl(peer.name, peer.specifier),
      properties: [closureProperty('peer'), { name: 'dsh-fusion-preset:peer-specifier', value: peer.specifier }],
    })
  }
  const graph = [{ ref: rootRef, dependsOn: direct.map(seed => packageUrl(seed.name, seed.version)) }]
  for (const entry of closure) {
    const dependsOn = (edges.get(entry.name) ?? []).map(dependency => {
      const target = closure.find(candidate => candidate.name === dependency)
      if (target === undefined) throw new Error(`closure edge ${entry.name} -> ${dependency} leaves the shipped closure`)
      return packageUrl(target.name, target.version)
    })
    if (dependsOn.length > 0) graph.push({ ref: packageUrl(entry.name, entry.version), dependsOn })
  }
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    version: 1,
    metadata: {
      component: {
        type: 'library',
        'bom-ref': rootRef,
        name: 'dsh-fusion-preset',
        version,
        description: String(manifest.description ?? ''),
        licenses: [{ license: { id: 'MIT' } }],
        hashes: [
          { alg: 'SHA-256', content: identity.compressedSha256 },
          { alg: 'SHA-512', content: identity.compressedSha512 },
        ],
        purl: rootRef,
        properties: [
          closureProperty('artifact'),
          { name: 'dsh-fusion-preset:artifact-file', value: artifactFile },
        ],
      },
      tools: {
        components: [{
          type: 'application',
          name: 'generate-sbom.mjs',
          version: String(GENERATOR_VERSION),
          properties: [{ name: 'dsh-fusion-preset:generator-role', value: 'deterministic-sbom' }],
        }],
      },
    },
    components,
    dependencies: graph,
  }
}

/**
 * Derive the dependency edges of the closure from the lockfile snapshots —
 * exported separately so the graph never hard-codes package knowledge.
 */
export function closureEdges(lock, closure) {
  const edges = new Map()
  const snapshots = lock.snapshots ?? {}
  for (const entry of closure) {
    const exact = `${entry.name}@${entry.version}`
    let key = snapshots[exact] === undefined ? undefined : exact
    if (key === undefined) {
      const variants = Object.keys(snapshots).filter(candidate => candidate.startsWith(`${exact}(`))
      if (variants.length > 1) throw new Error(`ambiguous snapshot records for ${exact}: ${variants.join(', ')}`)
      key = variants[0]
    }
    if (key === undefined) continue
    const snapshot = snapshots[key]
    const dependencies = Object.keys({ ...(snapshot.optionalDependencies ?? {}), ...(snapshot.dependencies ?? {}) }).sort()
    edges.set(entry.name, dependencies)
  }
  return edges
}

/** Parse the CLI into its options or throw a usage error. */
export function parseArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const key = { '--tarball': 'tarball', '--out': 'out' }[argv[index]]
    if (key === undefined) throw new Error(`unknown option ${argv[index]}\n\n${USAGE}`)
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${argv[index]} requires a value\n\n${USAGE}`)
    options[key] = value
    index += 1
  }
  if (options.tarball === undefined) throw new Error(`--tarball is required\n\n${USAGE}`)
  if (options.out === undefined) throw new Error(`--out is required\n\n${USAGE}`)
  return options
}

/**
 * Validate the document against the strict CycloneDX 1.6 JSON schema.
 * The library resolves with null for a valid document and with the array
 * of schema errors for an invalid one.
 */
export async function validateSbom(document) {
  const validator = new Validation.JsonStrictValidator('1.6')
  const errors = await validator.validate(JSON.stringify(document))
  if (errors === null) return []
  return errors.map(error => `${error.instancePath || '/'}: ${error.message} (${error.schemaPath})`)
}

/** CLI entry: generate, validate and write the deterministic SBOM. */
export async function main(argv = process.argv.slice(2), logger = console, root = REPO_ROOT) {
  const options = parseArgs(argv)
  const { lock, manifest } = loadRepositoryFacts(root)
  const { direct, closure } = shippedClosure(lock, manifest)
  const licenses = closureLicenses(root, closure)
  const peers = peerContracts(manifest)
  const tarball = resolve(options.tarball)
  const identity = artifactIdentity(tarball)
  const document = buildSbom({
    manifest,
    direct,
    closure,
    licenses,
    peers,
    identity,
    edges: closureEdges(lock, closure),
    artifactFile: basename(tarball),
  })
  const errors = await validateSbom(document)
  if (errors.length > 0) {
    for (const error of errors) logger.error(`[sbom] schema validation failed: ${error}`)
    return 1
  }
  writeFileSync(resolve(options.out), JSON.stringify(document, null, 2) + '\n')
  logger.log(`[sbom] CycloneDX 1.6 document: ${closure.length} runtime + ${peers.length} peer components, artifact sha256=${identity.compressedSha256}`)
  return 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .then(code => { process.exitCode = code })
    .catch(error => {
      console.error(`[sbom] ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    })
}
