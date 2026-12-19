/**
 * Force filesystem mutations under one directory to fail for a bounded span.
 *
 * POSIX revokes write permission on `directory`, so removals and rewrites
 * inside it fail with EACCES. Windows ignores directory permission bits, so
 * the fixture instead keeps `lockedFile` open: Windows refuses to unlink or
 * rename over a file another handle holds, which fails recursive removal of
 * the tree and atomic rewrites of the file itself with EPERM.
 *
 * @module tests/fixtures/mutation-block
 */

import { chmodSync, closeSync, openSync } from 'node:fs'

/**
 * Block mutations inside `directory`; on win32 `lockedFile` is the file held
 * open instead. Returns the function that restores access.
 * @param options - block target.
 * @param options.directory - directory made read-only on POSIX.
 * @param options.lockedFile - existing file kept open on win32.
 * @returns the restore function.
 */
export function blockMutations({ directory, lockedFile }) {
  if (process.platform === 'win32') {
    const handle = openSync(lockedFile, 'r')
    return () => closeSync(handle)
  }
  chmodSync(directory, 0o500)
  return () => chmodSync(directory, 0o755)
}
