/**
 * Resolution of the plugin-private storage path.
 *
 * The database must live in DSH user data, never in the user's workspace and
 * never relative to the current working directory, and it must have a stable
 * profile/Host identity so two Host processes on different profiles do not
 * fight over one collaboration state file. The path therefore follows the DSH
 * home precedence documented by the public path helper (`$DSH_HOME`, then
 * `~/.dsh`): an explicit deployment path wins, otherwise the profile directory
 * the loader mounted this plugin in selects a per-profile subdirectory.
 *
 * @module @dsh-fusion-preset/host/storage-path
 */

import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

/** Directory name of the default DSH home under the OS home. */
const DSH_HOME_DIR_NAME = '.dsh'

/** Environment variable that overrides the DSH home. */
const DSH_HOME_ENV = 'DSH_HOME'

/** Directory that holds plugin-private databases under the DSH home. */
const PRIVATE_DIR_NAME = 'fusion-mode'

/** Expand a leading `~` against the OS home. */
function expandHome(value: string): string {
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
  return value
}

/**
 * Resolve the DSH home with the documented precedence: a non-blank
 * `$DSH_HOME` wins, otherwise `~/.dsh`.
 * @returns the normalized absolute DSH home.
 */
export function resolveDshHome(): string {
  const configured = process.env[DSH_HOME_ENV]
  const selected = configured !== undefined && configured.trim().length > 0 ? configured : join(homedir(), DSH_HOME_DIR_NAME)
  return resolve(expandHome(selected))
}

/**
 * Resolve the per-profile storage identity from the loader base URL.
 *
 * A profile-mounted row reports the profile directory (for example
 * `$DSH_HOME/profiles/web`); its directory name scopes the database to that
 * profile. Any other composition uses the shared `default` scope.
 * @param baseUrl - loader base URL of the plugin row, when available.
 * @returns a filesystem-safe scope name.
 */
export function profileScopeOf(baseUrl: string | undefined): string {
  if (baseUrl === undefined) return 'default'
  const normalized = resolve(baseUrl)
  const parent = basename(dirname(normalized))
  const name = basename(normalized)
  if (parent !== 'profiles' || name.length === 0 || name === '.' || name === '..') return 'default'
  return name.replace(/[^A-Za-z0-9._-]/g, '_')
}

/**
 * Resolve the database file path of this Host.
 * @param configured - explicit deployment path; relative paths resolve against the DSH home.
 * @param baseUrl - loader base URL used to derive the profile scope.
 * @returns the normalized absolute database path.
 */
export function resolveFusionDatabasePath(configured: string | undefined, baseUrl: string | undefined): string {
  if (configured !== undefined && configured.length > 0) {
    return isAbsolute(configured) ? resolve(configured) : resolve(join(resolveDshHome(), configured))
  }
  return join(resolveDshHome(), PRIVATE_DIR_NAME, profileScopeOf(baseUrl), 'state.sqlite')
}
