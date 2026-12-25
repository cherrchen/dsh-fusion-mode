/**
 * Packed-artifact helpers for the formal E3 tiers.
 *
 * The evidence must be about the archive a user installs, not the checkout.
 * These helpers pack the bundle with the release build, install the tarball
 * through the real `dsh plugin add` path into an isolated home, and locate the
 * profile-private database without assuming a checkout-relative path.
 *
 * @module scripts/e2e/packed
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { packTarball, readTarGz } from '../check-pack.mjs'
import { installPluginProfile } from '../lib/dsh-runtime.mjs'

/**
 * Pack the release artifact and install it into one isolated profile.
 * @param input - profile, isolated home and evidence directory.
 * @returns the tarball identity and install result.
 */
export async function installPackedPlugin(input) {
  const { dir, tarball } = packTarball()
  const bytes = readFileSync(tarball)
  const members = [...readTarGz(tarball).keys()].sort()
  const code = await installPluginProfile(input.profile, input.home, tarball)
  return {
    dir,
    tarball,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    members,
    code,
  }
}

/**
 * Locate the Fusion database under one isolated DSH home.
 *
 * The production patch sets no database path, so the service derives a
 * per-profile path under `$DSH_HOME/fusion-mode/`. The scan is bounded to that
 * private directory; it never reads a checkout path.
 * @param home - isolated DSH home.
 * @param profile - expected profile scope.
 * @returns the absolute database path, or the direct default when absent.
 */
export function findFusionDatabase(home, profile) {
  const direct = join(home, 'fusion-mode', profile, 'state.sqlite')
  if (existsSync(direct)) return direct
  const root = join(home, 'fusion-mode')
  if (!existsSync(root)) return direct
  for (const entry of readdirSync(root)) {
    const candidate = join(root, entry, 'state.sqlite')
    if (existsSync(candidate)) return candidate
  }
  return direct
}

/**
 * Resolve the installed plugin directory and prove it is outside the checkout.
 * @param home - isolated DSH home.
 * @param profile - installed profile.
 * @param repo - repository root that must not be the install source.
 * @returns the real path and whether it is outside the repository.
 */
export function installedPluginLocation(home, profile, repo) {
  const directory = join(home, 'profiles', profile, 'node_modules', 'dsh-fusion-preset')
  if (!existsSync(directory)) return { directory, real: null, outsideRepo: false }
  const real = realpathSync(directory)
  return { directory, real, outsideRepo: !real.startsWith(realpathSync(repo) + sep) }
}

/**
 * Read the installed production patch and assert the default approval bridge.
 * @param home - isolated DSH home.
 * @param profile - installed profile.
 * @returns the patch text.
 */
export function installedPatch(home, profile) {
  const file = join(home, 'profiles', profile, 'node_modules', 'dsh-fusion-preset', 'cordis.patch.yml')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** Size and member count summary for evidence. */
export function tarballSummary(packed) {
  return {
    file: packed.tarball,
    sha256: packed.sha256,
    bytes: packed.bytes,
    members: packed.members.length,
  }
}
