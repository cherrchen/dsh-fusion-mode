/**
 * Test-local link-ish entry creation that works for unprivileged Windows
 * users.
 *
 * Windows refuses `symlink` creation without SeCreateSymbolicLinkPrivilege
 * (administrators or Developer Mode), while directory junctions are always
 * allowed — and `lstat` reports a junction as a symbolic link.
 *
 * The target shape decides the win32 substitute:
 *  - directory (or missing/dangling) target -> junction, same lstat semantics
 *    as a directory symlink, including dangling junctions.
 *  - file target -> a real directory at `link`. A junction on a file resolves
 *    to ENOTDIR on access (junctions only resolve for directories), which
 *    would make `existsSync` report false; every consumer here only needs
 *    "entry present but not a regular file / not plain", and a directory
 *    satisfies lstat-based not-a-file checks exactly like a file symlink does.
 *
 * @module tests/fixtures/link
 */

import { mkdirSync, statSync, symlinkSync } from 'node:fs'

/**
 * Create `link` standing in for `target` (junction or directory on win32).
 * Not named `linkSync`/`symlinkSync` so importing it next to node:fs stays
 * unambiguous.
 * @param {string} target - link target path.
 * @param {string} link - link path to create.
 */
export function makeLink(target, link) {
  if (process.platform !== 'win32') {
    symlinkSync(target, link)
    return
  }
  let targetIsFile = false
  try {
    targetIsFile = statSync(target).isFile()
  } catch {
    targetIsFile = false
  }
  if (targetIsFile) mkdirSync(link)
  else symlinkSync(target, link, 'junction')
}
