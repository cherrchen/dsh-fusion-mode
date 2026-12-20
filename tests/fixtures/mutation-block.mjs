/**
 * Force filesystem mutations under one directory to fail for a bounded span.
 *
 * POSIX revokes write permission on `directory`, so removals and rewrites
 * inside it fail with EACCES. Windows ignores directory permission bits, and
 * a plain `openSync` handle still shares delete access, so the fixture holds
 * `lockedFile` open through PowerShell with `FileShare.None` (unlink and
 * rewrite both fail EPERM) and binds `directory` as a child process working
 * directory (Windows refuses to remove a running process's cwd).
 *
 * @module tests/fixtures/mutation-block
 */

import { spawn } from 'node:child_process'
import { chmodSync, closeSync, openSync } from 'node:fs'

/** Spin-wait helper so a blocking child has time to take its lock. */
function spinWait(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

/**
 * Keep `path` open with no sharing; returns once the handle is held (or the
 * helper failed to start, in which case mutations simply are not blocked).
 */
function holdFileLocked(path) {
  const quoted = path.replace(/'/g, "''")
  const child = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `[System.IO.File]::Open('${quoted}', 'Open', 'ReadWrite', 'None'); Start-Sleep -Seconds 3600`,
  ], { stdio: 'ignore' })
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      closeSync(openSync(path, 'r'))
    } catch {
      return child
    }
    if (child.exitCode !== null) return child
    spinWait(25)
  }
  return child
}

/**
 * Block mutations inside `directory`; on win32 `lockedFile` is also held
 * non-shared and `directory` is pinned as a child cwd. Returns the function
 * that restores access.
 * @param options - block target.
 * @param options.directory - directory made read-only on POSIX.
 * @param options.lockedFile - existing file kept open on win32.
 * @returns the restore function.
 */
export function blockMutations({ directory, lockedFile }) {
  if (process.platform === 'win32') {
    const children = []
    children.push(spawn(process.execPath, ['-e', 'setInterval(function () { return undefined }, 1000)'], { cwd: directory, stdio: 'ignore' }))
    children.push(holdFileLocked(lockedFile))
    return () => {
      for (const child of children) child.kill()
      spinWait(100)
    }
  }
  chmodSync(directory, 0o500)
  return () => chmodSync(directory, 0o755)
}
