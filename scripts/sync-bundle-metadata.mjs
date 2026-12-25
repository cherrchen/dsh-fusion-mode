/**
 * sync-bundle-metadata — copy the repository-level user-facing files into
 * the published bundle and generate the NOTICE.
 *
 * `pnpm pack` can only include files under the packed directory, so the
 * single publishable package needs its own README/CHANGELOG/LICENSE copies.
 * The root files stay canonical; these are generated at build time and
 * gitignored. The NOTICE is generated here too (M8F-RDR-06): it enumerates
 * every shipped runtime dependency of the closure with its license text,
 * so the legal attribution travels inside the tarball users install.
 *
 * README/CHANGELOG links that point at repository-only paths (`docs/`,
 * `AGENTS.md`, `packages/`) are rewritten to GitHub URLs: the tarball does
 * not contain those paths, and a broken relative link on the npm page is
 * worse than no link. Links to files that ARE shipped stay relative.
 *
 * @module scripts/sync-bundle-metadata
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closureLicenses, loadRepositoryFacts, shippedClosure } from './release-closure.mjs'

export const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
export const NOTICE_GENERATOR_VERSION = 1
const COPIES = ['README.md', 'README.en.md', 'CHANGELOG.md', 'CHANGELOG.en.md']

/** Rewrite repository-only links for the packed README. */
export function rewriteLinks(text, blob, tree) {
  return text
    .replace(/\]\(\.\/docs\//g, `](${blob}/docs/`)
    .replace(/\]\(\.\/AGENTS\.md\)/g, `](${blob}/AGENTS.md)`)
    .replace(/\]\(\.\/packages\/bundle\/cordis\.patch\.yml\)/g, `](${blob}/packages/bundle/cordis.patch.yml)`)
    .replace(/\]\(\.\/packages\/bundle\)/g, `](${tree}/packages/bundle)`)
    .replace(/\]\(\.\/packages\//g, `](${tree}/packages/`)
}

const RULE = '-'.repeat(80)

/**
 * The deterministic NOTICE document: one section per shipped runtime
 * dependency in closure (sorted) order, each carrying the license text
 * exactly as the dependency published it. The closure order is already
 * sorted by name, so the output is stable across runs and machines.
 */
export function noticeText(licenses, project) {
  const sections = licenses.map(facts => [
    RULE,
    `${facts.name}@${facts.version}`,
    `License: ${facts.license}`,
    ...(facts.author === undefined ? [] : [`Author: ${facts.author}`]),
    '',
    facts.licenseText.trim(),
    '',
  ].join('\n'))
  const projectSection = [
    RULE,
    `${project.name}@${project.version}`,
    `License: ${project.license}`,
    '',
    project.licenseText.trim(),
    '',
  ].join('\n')
  return [
    'dsh-fusion-preset — DSH heterogeneous dual-agent collaboration plugin',
    'Project license: MIT (see the LICENSE file for the full text)',
    '',
    'This distribution ships the third-party runtime dependencies listed below.',
    'Each entry reproduces the license text exactly as published by its authors.',
    '',
    projectSection,
    ...sections,
  ].join('\n') + '\n'
}

/** The repository URL facts the link rewriting needs, or a hard failure. */
export function repositoryUrls(manifest) {
  const repository = String(manifest.repository?.url ?? '')
    .replace(/^git\+/u, '')
    .replace(/\.git$/u, '')
  if (!repository.includes('github.com')) throw new Error('[bundle-meta] packages/bundle repository.url must point at GitHub')
  return { blob: `${repository}/blob/main`, tree: `${repository}/tree/main` }
}

/** Perform the whole metadata sync against one repository root. */
export function syncBundleMetadata(root = REPO_ROOT, log = console.log) {
  const bundle = join(root, 'packages', 'bundle')
  const manifest = JSON.parse(readFileSync(join(bundle, 'package.json'), 'utf8'))
  const { blob, tree } = repositoryUrls(manifest)
  for (const name of COPIES) {
    writeFileSync(join(bundle, name), rewriteLinks(readFileSync(join(root, name), 'utf8'), blob, tree))
    log(`[bundle-meta] ${name}`)
  }
  writeFileSync(join(bundle, 'LICENSE'), readFileSync(join(root, 'LICENSE')))
  log('[bundle-meta] LICENSE')
  const rootManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const { lock, manifest: bundleManifest } = loadRepositoryFacts(root)
  const { closure } = shippedClosure(lock, bundleManifest)
  writeFileSync(join(bundle, 'NOTICE'), noticeText(closureLicenses(root, closure), {
    name: 'dsh-fusion-preset',
    version: String(rootManifest.version),
    license: String(rootManifest.license),
    licenseText: readFileSync(join(root, 'LICENSE'), 'utf8'),
  }))
  log('[bundle-meta] NOTICE')
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    syncBundleMetadata()
  } catch (error) {
    console.error(`[bundle-meta] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
