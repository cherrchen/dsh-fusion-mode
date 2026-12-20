/**
 * Force filesystem mutations under one directory to fail for a bounded span.
 *
 * POSIX revokes write permission on `directory`, so removals and rewrites
 * inside it fail with EACCES while reads keep working. Windows ignores
 * directory permission bits, and a plain `openSync` handle still shares
 * delete access, so the fixture holds `lockedFile` open through PowerShell
 * with `FileShare.Read` — reads stay allowed exactly like the POSIX case,
 * while unlink and rewrite both fail EPERM — and binds `directory` as a
 * child process working directory (Windows refuses to remove a running
 * process's cwd).
 *
 * @module tests/fixtures/mutation-block
 */

import { execFile } from 'node:child_process'
import { chmodSync, closeSync, openSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Launch the blocking helper through execFile rather than spawn: specs that
 * mock `child_process` route `spawn` to their own fixture factories, and these
 * holds must keep working through the real process layer.
 */
function launchHold(file, args, options) {
  const child = execFile(file, args, options)
  child.on('error', () => {})
  return child
}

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
  const child = launchHold('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `[System.IO.File]::Open('${quoted}', 'Open', 'ReadWrite', 'Read'); Start-Sleep -Seconds 3600`,
  ], { stdio: 'ignore' })
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      // Read-write access is refused while the helper holds FileShare.Read —
      // a plain read open would still succeed and the hold would look absent.
      closeSync(openSync(path, 'r+'))
    } catch {
      return child
    }
    if (child.exitCode !== null) return child
    spinWait(25)
  }
  return child
}

/**
 * Block mutations inside `directory`; on win32 `lockedFile` is held non-shared
 * and its containing directory is pinned as a child cwd (Windows refuses to
 * remove a running process's cwd; a pin on `directory` would not protect the
 * removal target when `lockedFile` sits deeper). Returns the restore function.
 * @param options - block target.
 * @param options.directory - directory made read-only on POSIX.
 * @param options.lockedFile - existing file kept open on win32.
 * @returns the restore function.
 */
export function blockMutations({ directory, lockedFile }) {
  if (process.platform === 'win32') {
    const children = []
    // The cwd pin binds at CreateProcess time, so it holds as soon as the
    // child has a pid.
    children.push(launchHold(process.execPath, ['-e', 'setInterval(function () { return undefined }, 1000)'], { cwd: dirname(lockedFile), stdio: 'ignore' }))
    children.push(holdFileLocked(lockedFile))
    return () => {
      for (const child of children) child.kill()
      spinWait(100)
    }
  }
  chmodSync(directory, 0o500)
  return () => chmodSync(directory, 0o755)
}
