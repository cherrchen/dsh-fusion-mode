/**
 * Copy the repository-level user-facing files into the published bundle.
 *
 * `pnpm pack` can only include files under the packed directory, so the single
 * publishable package needs its own README/CHANGELOG/LICENSE copies. The root
 * files stay canonical; these are generated at build time and gitignored.
 *
 * README/CHANGELOG links that point at repository-only paths (`docs/`,
 * `AGENTS.md`, `packages/`) are rewritten to GitHub URLs: the tarball does not
 * contain those paths, and a broken relative link on the npm page is worse than
 * no link. Links to files that ARE shipped (LICENSE, CHANGELOG, README.en) stay
 * relative.
 *
 * @module scripts/sync-bundle-metadata
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BUNDLE = fileURLToPath(new URL('../packages/bundle/', import.meta.url))

const manifest = JSON.parse(readFileSync(`${BUNDLE}package.json`, 'utf8'))
const repository = String(manifest.repository?.url ?? '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '')
if (!repository.includes('github.com')) throw new Error('[bundle-meta] packages/bundle repository.url must point at GitHub')
const blob = `${repository}/blob/main`
const tree = `${repository}/tree/main`

/** Rewrite repository-only links for the packed README. */
function rewriteLinks(text) {
  return text
    .replace(/\]\(\.\/docs\//g, `](${blob}/docs/`)
    .replace(/\]\(\.\/AGENTS\.md\)/g, `](${blob}/AGENTS.md)`)
    .replace(/\]\(\.\/packages\/bundle\/cordis\.patch\.yml\)/g, `](${blob}/packages/bundle/cordis.patch.yml)`)
    .replace(/\]\(\.\/packages\/bundle\)/g, `](${tree}/packages/bundle)`)
    .replace(/\]\(\.\/packages\//g, `](${tree}/packages/`)
}

for (const name of ['README.md', 'README.en.md', 'CHANGELOG.md', 'CHANGELOG.en.md']) {
  writeFileSync(`${BUNDLE}${name}`, rewriteLinks(readFileSync(`${ROOT}${name}`, 'utf8')))
  console.log(`[bundle-meta] ${name}`)
}
writeFileSync(`${BUNDLE}LICENSE`, readFileSync(`${ROOT}LICENSE`))
console.log('[bundle-meta] LICENSE')
