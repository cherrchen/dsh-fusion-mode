/**
 * release-closure — what does the published artifact actually ship?
 *
 * The supply-chain assets (SBOM, NOTICE, vulnerability audit attribution)
 * all need one authoritative answer, derived from the bundle manifest and
 * the pnpm lockfile alone: the shipped runtime closure (the packages npm
 * installs alongside the plugin), the peer contract surface (the host
 * interface, never shipped), and the license metadata of every shipped
 * package. Everything here fails closed: a missing lockfile record, an
 * ambiguous peer resolution or an unknown license is an error, never a
 * silent omission.
 *
 * @module scripts/release-closure
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'

export const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** The version part of a lockfile resolution, without any peer suffix. */
export function stripPeerSuffix(resolved) {
  const index = resolved.indexOf('(')
  return index < 0 ? resolved : resolved.slice(0, index)
}

/**
 * The exact `name@version` key inside the lockfile packages/snapshots maps.
 * Peer-resolved variants carry a `(...)` suffix; exact matches win, a single
 * suffixed variant is accepted, and ambiguity is an error — guessing which
 * peer instance the artifact ships would make the closure meaningless.
 */
export function snapshotKey(packages, name, version) {
  const exact = `${name}@${version}`
  if (packages[exact] !== undefined) return exact
  const variants = Object.keys(packages).filter(key => key.startsWith(`${exact}(`))
  if (variants.length === 0) throw new Error(`no lockfile record for ${exact}`)
  if (variants.length > 1) throw new Error(`ambiguous lockfile records for ${exact}: ${variants.join(', ')}`)
  return variants[0]
}

/**
 * Walk the transitive runtime dependency closure of the bundle's own
 * `dependencies` through the lockfile graph. The importer records the exact
 * resolved versions of the direct dependencies; every further edge comes
 * from the snapshots section. Returns the direct seeds and the full closure
 * (seeds included), sorted by name for deterministic output.
 */
export function shippedClosure(lock, manifest) {
  const importer = lock.importers?.['packages/bundle']?.dependencies
  if (importer === undefined) throw new Error('the lockfile carries no packages/bundle importer')
  const seeds = Object.keys(manifest.dependencies ?? {}).sort()
  if (seeds.length === 0) throw new Error('packages/bundle declares no runtime dependencies')
  const byName = new Map()
  const visit = (name, version) => {
    const key = snapshotKey(lock.packages, name, version)
    if (byName.has(name)) {
      if (byName.get(name).version !== version) throw new Error(`conflicting versions of ${name} in the shipped closure`)
      return
    }
    const integrity = lock.packages[key].resolution?.integrity
    if (typeof integrity !== 'string' || integrity === '') throw new Error(`no integrity recorded for ${key}`)
    byName.set(name, { name, version, integrity })
    const snapshot = lock.snapshots[key]
    if (snapshot === undefined) throw new Error(`no snapshot recorded for ${key}`)
    // Optional dependencies are part of the installed runtime closure too.
    const edges = { ...(snapshot.optionalDependencies ?? {}), ...(snapshot.dependencies ?? {}) }
    for (const [dependency, resolved] of Object.entries(edges)) {
      visit(dependency, stripPeerSuffix(String(resolved)))
    }
  }
  const direct = seeds.map(name => {
    const record = importer[name]
    if (record === undefined) throw new Error(`the lockfile importer does not resolve bundle dependency ${name}`)
    return { name, specifier: String(manifest.dependencies[name]), version: stripPeerSuffix(String(record.version)) }
  })
  for (const seed of direct) visit(seed.name, seed.version)
  return { direct, closure: [...byName.values()].sort((left, right) => left.name.localeCompare(right.name)) }
}

/** The peer contract surface: host interface packages, never shipped. */
export function peerContracts(manifest) {
  return Object.entries(manifest.peerDependencies ?? {})
    .map(([name, specifier]) => ({ name, specifier: String(specifier) }))
    .sort((left, right) => left.name.localeCompare(right.name))
}

/** The `.pnpm` store directory name a package version occupies. */
export function storeDirectoryName(name, version) {
  return `${name.replace(/\//gu, '+')}@${version}`
}

/**
 * Resolve the installed directory of one closure package inside the pnpm
 * store layout. Peer-suffixed variants share the `name@version` prefix;
 * ambiguity is an error for the same reason as in the lockfile walk.
 */
export function installedPackageDir(root, name, version) {
  const store = join(root, 'node_modules', '.pnpm')
  const plain = storeDirectoryName(name, version)
  const candidates = [plain, ...readdirSync(store).filter(entry => entry.startsWith(`${plain}_`) || entry.startsWith(`${plain}(`))]
  const matches = candidates.filter(entry => existsSync(join(store, entry, 'node_modules', name, 'package.json')))
  if (matches.length === 0) throw new Error(`${name}@${version} is not installed under node_modules/.pnpm — run pnpm install first`)
  if (matches.length > 1) throw new Error(`ambiguous installations of ${name}@${version}: ${matches.join(', ')}`)
  return join(store, matches[0], 'node_modules', name)
}

const SPDX_ID = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u
const SPDX_OPERATORS = new Set(['AND', 'OR', 'WITH'])

/**
 * Validate the shape of an SPDX license expression. `UNLICENSED`/`NONE` and
 * free-form text are refused so an unknown license can never slip into the
 * NOTICE or SBOM as if it were an identifier.
 */
export function isSpdxExpression(value) {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text === '') return false
  const tokens = text.replace(/[()]/gu, ' ').trim().split(/\s+/u).filter(token => token !== '')
  if (tokens.length === 0) return false
  let expectId = true
  for (const token of tokens) {
    if (expectId) {
      if (SPDX_OPERATORS.has(token) || token === 'UNLICENSED' || token === 'NONE' || !SPDX_ID.test(token)) return false
      expectId = false
    } else {
      if (!SPDX_OPERATORS.has(token)) return false
      expectId = true
    }
  }
  return !expectId
}

/**
 * The license facts of one installed package: the declared expression, the
 * license text when the package carries a LICENSE file, and the author or
 * copyright holder attribution. Anything missing or invalid fails closed.
 */
export function licenseFacts(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  const license = manifest.license
  if (typeof license !== 'string' || license.trim() === '') {
    throw new Error(`${String(manifest.name)}@${String(manifest.version)} declares no license expression`)
  }
  if (!isSpdxExpression(license)) {
    throw new Error(`${String(manifest.name)}@${String(manifest.version)} declares an invalid license expression ${JSON.stringify(license)}`)
  }
  const file = readdirSync(directory).find(entry => /^(licen[cs]e|copying)(\.|$)/iu.test(entry))
  if (file === undefined) throw new Error(`${String(manifest.name)}@${String(manifest.version)} carries no license text file`)
  const text = readFileSync(join(directory, file), 'utf8')
  const author = manifest.author === undefined
    ? undefined
    : typeof manifest.author === 'string'
      ? manifest.author
      : `${String(manifest.author.name ?? '')}${manifest.author.email === undefined ? '' : ` <${String(manifest.author.email)}>`}`.trim()
  return { name: String(manifest.name), version: String(manifest.version), license, licenseFile: file, licenseText: text, author }
}

/** License facts for every package of the shipped closure, in closure order. */
export function closureLicenses(root, closure) {
  return closure.map(entry => licenseFacts(installedPackageDir(root, entry.name, entry.version)))
}

/** Read and parse the repository lockfile and bundle manifest. */
export function loadRepositoryFacts(root = REPO_ROOT) {
  const lock = YAML.parse(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(root, 'packages', 'bundle', 'package.json'), 'utf8'))
  return { lock, manifest }
}
