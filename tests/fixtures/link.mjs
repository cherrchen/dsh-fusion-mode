/**
 * Test-local symlink creation that works for unprivileged Windows users.
 *
 * Windows refuses `symlink` creation without SeCreateSymbolicLinkPrivilege
 * (administrators or Developer Mode), while directory junctions are always
 * allowed. Every fixture here only needs "the entry is a link" semantics —
 * `lstat` reports a junction as a symbolic link and dangling junctions resolve
 * like dangling symlinks — so win32 uses junctions unconditionally.
 *
 * @module tests/fixtures/link
 */

import { symlinkSync } from 'node:fs'

/**
 * Create `link` pointing at `target` (a junction on win32). Not named
 * `linkSync`/`symlinkSync` so importing it next to node:fs stays unambiguous.
 * @param {string} target - link target path.
 * @param {string} link - link path to create.
 */
export function makeLink(target, link) {
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : undefined)
}
