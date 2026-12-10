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
 * @module @dsh-fusion-mode/host/infrastructure/persistence/windows-private-acl
 */

import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'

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
  Set-Acl -LiteralPath $path -AclObject $acl
}
`

let cachedCurrentUserSid: string | null | undefined

/** Read the current user's SID through the fast native whoami utility. */
function currentUserSid(): string | null {
  if (cachedCurrentUserSid !== undefined) return cachedCurrentUserSid
  try {
    const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const match = /,"(S-1-5-[^"]+)"\s*$/u.exec(output.trim())
    cachedCurrentUserSid = match?.[1] ?? null
  } catch {
    cachedCurrentUserSid = null
  }
  return cachedCurrentUserSid
}

/** Reset inherited defaults, remove them, then grant exactly the current user. */
function hardenWithIcacls(paths: readonly string[]): boolean {
  const sid = currentUserSid()
  if (sid === null) return false
  try {
    for (const path of paths) {
      execFileSync('icacls.exe', [path, '/reset', '/Q'], { stdio: ['ignore', 'pipe', 'pipe'] })
    }
    for (const path of paths) {
      const permission = statSync(path).isDirectory() ? `*${sid}:(OI)(CI)F` : `*${sid}:F`
      execFileSync('icacls.exe', [path, '/inheritance:r', '/grant:r', permission, '/Q'], { stdio: ['ignore', 'pipe', 'pipe'] })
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
