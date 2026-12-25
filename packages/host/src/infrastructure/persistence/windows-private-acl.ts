/**
 * Windows owner-only DACL hardening for plugin-private storage.
 *
 * POSIX `chmod` mode bits are not access-control evidence on Windows. The
 * supported privacy contract is therefore explicit: a private file/directory
 * gets a non-inherited DACL containing exactly one full-control allow rule for
 * the current user SID. Administrators can always take ownership through the
 * OS, just as root can read a POSIX `0600` file; the contract is prevention of
 * accidental or ordinary cross-user disclosure, not an anti-admin boundary.
 *
 * Paths travel through an environment variable as JSON, never string-spliced
 * into the script. Failure throws: private storage must fail closed rather
 * than silently remain broadly readable.
 *
 * @module @dsh-fusion-preset/host/infrastructure/persistence/windows-private-acl
 */

import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const POWERSHELL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$paths = $env:FUSION_WINDOWS_PRIVATE_PATHS | ConvertFrom-Json
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
foreach ($path in $paths) {
  if (-not (Test-Path -LiteralPath $path)) { continue }
  $item = Get-Item -LiteralPath $path -Force
  if ($item.PSIsContainer) {
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $inheritance = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
  } else {
    $acl = New-Object System.Security.AccessControl.FileSecurity
    $inheritance = [System.Security.AccessControl.InheritanceFlags]::None
  }
  $acl.SetAccessRuleProtection($true, $false)
  $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    $sid,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    $inheritance,
    [System.Security.AccessControl.PropagationFlags]::None,
    [System.Security.AccessControl.AccessControlType]::Allow
  )
  $acl.SetAccessRule($rule)
  # Set-Acl also writes the (empty) SACL section, which standard users cannot
  # do without SeSecurityPrivilege. The .NET API applies the DACL alone.
  if ($item.PSIsContainer) {
    [System.IO.Directory]::SetAccessControl($path, $acl)
  } else {
    [System.IO.File]::SetAccessControl($path, $acl)
  }
}
`

let cachedCurrentUserSid: string | null | undefined

/**
 * The Windows accessory binaries are resolved through System32 explicitly:
 * a same-named tool earlier in PATH (for example MSYS whoami) must not shadow
 * the native utility whose output format this parsing relies on.
 */
function system32(name: string): string {
  return join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name)
}

/** Read the current user's SID through the fast native whoami utility. */
function currentUserSid(): string | null {
  if (cachedCurrentUserSid !== undefined) return cachedCurrentUserSid
  try {
    const output = execFileSync(system32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const match = /,"(S-1-5-[^"]+)"\s*$/u.exec(output.trim())
    cachedCurrentUserSid = match?.[1] ?? null
  } catch {
    cachedCurrentUserSid = null
  }
  return cachedCurrentUserSid
}

/**
 * Replace every target DACL with an owner-only descriptor through icacls /restore.
 *
 * The previous `/reset` then `/grant` sequence left a real exposure window:
 * between the two invocations the object carried the inherited parent DACL
 * (e.g. `BUILTIN\Users:(I)(M)` on a broadly shared parent), and a process that
 * died between them left that broad state behind permanently. `/restore`
 * instead applies each entry's complete SDDL descriptor in a single
 * SetSecurityInfo call, so no path ever carries a broadened intermediate ACL —
 * and a foreign explicit ACE is removed by the replacement, matching the old
 * reset+grant end state exactly.
 */
function hardenWithIcacls(paths: readonly string[]): boolean {
  const sid = currentUserSid()
  if (sid === null) return false
  const existing: { path: string; directory: boolean }[] = []
  try {
    const byParent = new Map<string, { name: string; directory: boolean }[]>()
    for (const path of paths) {
      let stats: ReturnType<typeof statSync>
      try {
        stats = statSync(path)
      } catch {
        continue // missing paths are skipped, exactly like the fallback's Test-Path
      }
      const name = basename(path)
      // A restore file entry is one text line; names that could not round-trip
      // through it go through the PowerShell fallback instead.
      // oxlint-disable-next-line no-control-regex -- the aclfile is a line format; control characters must be rejected.
      if (name === '' || name !== name.trim() || /[\x00-\x1f]/u.test(name)) return false
      const list = byParent.get(dirname(path)) ?? []
      list.push({ name, directory: stats.isDirectory() })
      byParent.set(dirname(path), list)
      existing.push({ path, directory: stats.isDirectory() })
    }
    for (const [parent, entries] of byParent) {
      const lines: string[] = []
      const seen = new Set<string>()
      for (const entry of entries) {
        if (seen.has(entry.name)) continue
        seen.add(entry.name)
        lines.push(entry.name, entry.directory ? `D:PAR(A;OICI;FA;;;${sid})` : `D:P(A;;FA;;;${sid})`)
      }
      const aclPath = join(tmpdir(), `fusion-private-acl-${randomUUID()}.acl`)
      // icacls /restore expects the UTF-16LE encoding signature its own
      // /save output carries; without the BOM the file fails to parse.
      writeFileSync(aclPath, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf16le')
      try {
        execFileSync(system32('icacls.exe'), [parent, '/restore', aclPath, '/Q'], { stdio: ['ignore', 'pipe', 'pipe'] })
      } finally {
        rmSync(aclPath, { force: true })
      }
    }
    return true
  } catch {
    // icacls /restore opens each object with access rights a standard user
    // cannot satisfy (ERROR_NOT_ALL_ASSIGNED 1300), so on ordinary worker
    // accounts it always fails. Fall through to the grant sequence below.
  }
  try {
    // `/inheritance:r` strips inherited entries first, so the transient state
    // is an empty DACL — fail-closed, never the broadened intermediate the old
    // /reset sequence produced — and the owner grant lands inside the same
    // invocation. A foreign explicit entry survives this replacement where
    // /restore would remove it, but the hardened parent chain already denies
    // the ordinary cross-user write needed to plant one.
    for (const entry of existing) {
      const grant = `*${sid}:${entry.directory ? '(OI)(CI)F' : 'F'}`
      execFileSync(system32('icacls.exe'), [entry.path, '/inheritance:r', '/grant:r', grant, '/Q'], { stdio: ['ignore', 'pipe', 'pipe'] })
    }
    return true
  } catch {
    return false
  }
}

/** Apply owner-only DACLs to existing private paths; no-op on non-Windows platforms. */
export function hardenWindowsPrivatePaths(paths: readonly string[]): void {
  if (process.platform !== 'win32' || paths.length === 0) return
  // icacls performs the same exact replacement without a PowerShell process per
  // storage operation. The PowerShell implementation remains the compatibility
  // fallback; any failure still throws rather than leaving storage untreated.
  if (hardenWithIcacls(paths)) return
  const encoded = Buffer.from(POWERSHELL_SCRIPT, 'utf16le').toString('base64')
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand',
    encoded,
  ], {
    env: { ...process.env, FUSION_WINDOWS_PRIVATE_PATHS: JSON.stringify(paths) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}
