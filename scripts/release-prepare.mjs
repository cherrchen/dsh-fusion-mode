/**
 * release-prepare — is this tag a coherent release of this repository?
 *
 * The release workflow's only authorization fact is the pushed tag itself
 * (M8F-RDR-03): before anything may mutate a remote, the candidate must prove
 * the tag, the workspace manifests and the bilingual changelog agree with each
 * other. All consistency logic lives in the pure exported core; the CLI is a
 * thin shell that reads the repository and prints the verdict.
 *
 * @module scripts/release-prepare
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.[0-9a-zA-Z-]+)*))?(?:\+[0-9a-zA-Z-]+)?$/u
const USAGE = 'Usage: node scripts/release-prepare.mjs --tag <vX.Y.Z>'

/** The semver a `v`-prefixed release tag names, or undefined when malformed. */
export function parseTagVersion(tag) {
  if (typeof tag !== 'string' || !tag.startsWith('v')) return undefined
  const version = tag.slice(1)
  return SEMVER.test(version) ? version : undefined
}

/** Does the changelog carry a `## [version]` section for the release? */
export function changelogHasVersion(text, version) {
  const heading = new RegExp(`^## \\[${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'mu')
  return heading.test(text)
}

/**
 * Every consistency fact a release tag must satisfy. `workspaceVersions` maps
 * manifest paths to their version strings; the release bumps every workspace
 * manifest in lockstep, so any drift means the tag does not name one coherent
 * repository state.
 */
export function validateReleaseInputs({ tag, bundleVersion, workspaceVersions, changelogZh, changelogEn }) {
  const errors = []
  const tagVersion = parseTagVersion(tag)
  if (tagVersion === undefined) {
    errors.push(`tag ${JSON.stringify(tag)} is not a v-prefixed semver release tag`)
    return errors
  }
  if (tagVersion !== bundleVersion) errors.push(`tag ${tag} names ${tagVersion} but packages/bundle/package.json is ${bundleVersion}`)
  for (const [manifest, version] of Object.entries(workspaceVersions)) {
    if (version !== bundleVersion) errors.push(`${manifest} is ${version}, out of lockstep with the bundle ${bundleVersion}`)
  }
  if (!changelogHasVersion(changelogZh, tagVersion)) errors.push(`CHANGELOG.md has no ## [${tagVersion}] section`)
  if (!changelogHasVersion(changelogEn, tagVersion)) errors.push(`CHANGELOG.en.md has no ## [${tagVersion}] section`)
  return errors
}

/** The version strings of the root and every workspace package manifest. */
export function workspaceVersions(root = REPO_ROOT) {
  const versions = { 'package.json': JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version }
  for (const entry of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    versions[`packages/${entry.name}/package.json`] = JSON.parse(readFileSync(join(root, 'packages', entry.name, 'package.json'), 'utf8')).version
  }
  return versions
}

/** Parse the CLI into its tag or throw a usage error. */
export function parseArgs(argv) {
  let tag
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== '--tag') throw new Error(`unknown option ${argv[index]}\n\n${USAGE}`)
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`--tag requires a value\n\n${USAGE}`)
    if (tag !== undefined) throw new Error(`--tag may only be given once\n\n${USAGE}`)
    tag = value
    index += 1
  }
  if (tag === undefined) throw new Error(`--tag is required\n\n${USAGE}`)
  return { tag }
}

/** CLI entry: validate the release inputs of this repository. */
export function main(argv = process.argv.slice(2), logger = console, root = REPO_ROOT) {
  const { tag } = parseArgs(argv)
  const errors = validateReleaseInputs({
    tag,
    bundleVersion: JSON.parse(readFileSync(join(root, 'packages', 'bundle', 'package.json'), 'utf8')).version,
    workspaceVersions: workspaceVersions(root),
    changelogZh: readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
    changelogEn: readFileSync(join(root, 'CHANGELOG.en.md'), 'utf8'),
  })
  if (errors.length > 0) {
    for (const error of errors) logger.error(`[release-prepare] FAIL ${error}`)
    return 1
  }
  logger.log(`[release-prepare] ${tag} is coherent with every workspace manifest and both changelogs`)
  return 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`[release-prepare] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
