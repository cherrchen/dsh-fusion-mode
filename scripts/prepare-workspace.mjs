/**
 * prepare-workspace — build the workspace after a local `pnpm install`.
 *
 * `dsh plugin add <abs>/packages/bundle` installs the published directory
 * straight from a checkout, so the build output must exist after install.
 * This lifecycle script runs `pnpm run build` at the repository root for
 * local workspace installs. GitHub Actions lanes build explicitly where
 * needed, so the implicit build is skipped there unless
 * `DSH_FUSION_PREPARE=1` forces it.
 *
 * @module scripts/prepare-workspace
 */

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
export const PREPARE_OVERRIDE = 'DSH_FUSION_PREPARE'

/** True when the implicit workspace build must be skipped. */
export function shouldSkipPrepare(env) {
  return env.GITHUB_ACTIONS === 'true' && env[PREPARE_OVERRIDE] !== '1'
}

/**
 * Build the workspace unless this is a GitHub Actions lane without an
 * explicit override. Returns the exit code for the caller to propagate.
 */
export function prepareWorkspace({
  env = process.env,
  spawn = spawnSync,
  platform = process.platform,
  log = console.log,
  error = console.error,
  root = REPO_ROOT,
} = {}) {
  if (shouldSkipPrepare(env)) {
    log('[prepare-workspace] skipping workspace build in GitHub Actions (set DSH_FUSION_PREPARE=1 to force)')
    return 0
  }
  const result = spawn('pnpm', ['run', 'build'], {
    cwd: root,
    stdio: 'inherit',
    shell: platform === 'win32',
  })
  if (result.error !== undefined) {
    error(`[prepare-workspace] failed to run pnpm run build: ${String(result.error)}`)
    return 1
  }
  if (result.status !== 0) {
    error(`[prepare-workspace] pnpm run build failed with exit code ${result.status ?? 'unknown'}`)
    return typeof result.status === 'number' ? result.status : 1
  }
  return 0
}

/** CLI entry: run the prepare build and return its exit code. */
export function main(options) {
  return prepareWorkspace(options)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
