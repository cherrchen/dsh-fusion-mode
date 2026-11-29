/**
 * build-bundle — low-memory orchestrator for the published bundle.
 *
 * The bundle has two JS faces and one declaration assembly step. They run as
 * separate child processes, strictly sequentially, so no two memory-hungry
 * stages overlap on a small machine. Declarations are assembled from the
 * workspace `tsc` outputs instead of being bundled, which removes the
 * multi-gigabyte declaration-graph pass entirely.
 *
 * `DSH_FUSION_BUILD_HEAP_MB` overrides the child heap budget (default 1536 MB,
 * the value verified on an 8 GB machine); every phase prints its wall clock so
 * a slow phase is visible in CI logs.
 *
 * @module scripts/build-bundle
 */

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const BUNDLE_DIR = fileURLToPath(new URL('../packages/bundle/', import.meta.url))
const HEAP_MB = Number(process.env.DSH_FUSION_BUILD_HEAP_MB ?? 1536)
const TSDOWN = fileURLToPath(new URL('../node_modules/tsdown/dist/run.mjs', import.meta.url))

/**
 * Run one build phase as its own child process.
 * @param {string} label - phase name used in the log.
 * @param {string} script - absolute child entry path.
 * @param {readonly string[]} args - child arguments.
 * @param {NodeJS.ProcessEnv} extraEnv - per-phase environment.
 */
function phase(label, script, args, extraEnv = {}) {
  const started = Date.now()
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: BUNDLE_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_OPTIONS: '--max-old-space-size=' + String(HEAP_MB),
      ...extraEnv,
    },
  })
  const elapsed = Date.now() - started
  const exit = result.status === null ? 'signal:' + String(result.signal) : String(result.status)
  console.log('[build-bundle] phase=' + label + ' ms=' + String(elapsed) + ' exit=' + exit)
  if (result.status !== 0) {
    console.error('[build-bundle] phase ' + label + ' failed; stopping before the next phase')
    process.exit(result.status ?? 1)
  }
}

const startedAll = Date.now()
phase('clean', fileURLToPath(new URL('./clean-bundle-lib.mjs', import.meta.url)), [])
phase('js-host', TSDOWN, [], { DSH_BUNDLE_FACE: 'host' })
phase('js-client', TSDOWN, [], { DSH_BUNDLE_FACE: 'client' })
phase('declarations', fileURLToPath(new URL('./assemble-declarations.mjs', import.meta.url)), [])
console.log('[build-bundle] complete ms=' + String(Date.now() - startedAll) + ' heapMB=' + String(HEAP_MB))
