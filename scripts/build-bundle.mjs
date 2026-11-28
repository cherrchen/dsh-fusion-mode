/**
 * Build the published bundle with a declaration-generation heap budget.
 *
 * The host face bundles its TypeScript declarations from five workspace
 * packages while leaving the DSH peer type graphs external, and rolldown's
 * declaration pass over that graph exceeds Node's default old-space limit.
 * Raising the limit here keeps the fix in one place and keeps the build
 * portable (a bare `NODE_OPTIONS=…` prefix in a package script is not).
 *
 * @module scripts/build-bundle
 */

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const BUNDLE_DIR = fileURLToPath(new URL('../packages/bundle/', import.meta.url))
const HEAP_MB = 8192

const clean = spawnSync(process.execPath, [fileURLToPath(new URL('./clean-bundle-lib.mjs', import.meta.url))], {
  cwd: BUNDLE_DIR,
  stdio: 'inherit',
})
if (clean.status !== 0) process.exit(clean.status ?? 1)

const tsdown = spawnSync(process.execPath, [fileURLToPath(new URL('../node_modules/tsdown/dist/run.mjs', import.meta.url))], {
  cwd: BUNDLE_DIR,
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${HEAP_MB}` },
})
process.exit(tsdown.status ?? 1)
