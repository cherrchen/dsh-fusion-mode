/**
 * Remove the published bundle's `lib/` before a build.
 *
 * Both build faces share `lib/`, and content-hashed chunks from an earlier
 * build would otherwise remain in the tarball as dead files. The directory is
 * generated, so a whole-directory clean is safe.
 *
 * @module scripts/clean-bundle-lib
 */

import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const OUT_DIR = fileURLToPath(new URL('../packages/bundle/lib/', import.meta.url))
rmSync(OUT_DIR, { recursive: true, force: true })
console.log(`[clean-bundle-lib] removed ${OUT_DIR}`)
