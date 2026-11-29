/**
 * clean-artifacts — remove every generated build output before a build.
 *
 * A build must never read a stale `dist` or `lib` from an earlier run: the
 * declaration assembly copies whatever the workspace `tsc` passes produced, and
 * the JS faces write content-hashed chunks. This script removes only generated
 * directories; it never touches sources, tests or evidence.
 *
 * @module scripts/clean-artifacts
 */

import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const TARGETS = [
  'packages/contracts/dist',
  'packages/host/dist',
  'packages/client/dist',
  'packages/bundle/lib',
]

for (const target of TARGETS) {
  rmSync(new URL(target + '/', 'file://' + REPO), { recursive: true, force: true })
  console.log('[clean-artifacts] removed ' + target)
}
