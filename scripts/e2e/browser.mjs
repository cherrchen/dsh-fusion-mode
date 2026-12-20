/**
 * Managed Chrome and managed Host lifecycle for the E2E tiers.
 *
 * Every real browser this repository starts is owned by exactly one
 * ManagedBrowser: a unique Run ID, a unique temporary user-data-dir, a
 * kernel-assigned DevTools port discovered through DevToolsActivePort, and a
 * process group created by spawn({ detached: true }). Disposal is graceful
 * first (CDP Browser.close), then a bounded SIGTERM and SIGKILL escalation on
 * the recorded process instances that still prove their identity (signals are
 * always per-pid, never group-wide), and it always ends with positive evidence:
 * the main process exited, no owned or foreign member remains in the recorded
 * process group, no owned or unknown listener remains on the recorded port, the
 * CDP endpoint no longer serves this browser's WebSocket path, and this run's
 * profile directory is gone.
 *
 * The parent runner owns the browser and hands its verified endpoint to a
 * driver child (FUSION_E2E_BROWSER_ENDPOINT + FUSION_E2E_BROWSER_LEASE); the
 * driver only attaches. A run-scoped lease registry makes a driver that dies
 * abnormally, and even a parent killed with SIGKILL, recoverable: the next run
 * or reap-browsers.mjs proves ownership from the lease (Run ID marker,
 * --user-data-dir command line, recorded process identity, process group,
 * DevToolsActivePort) before it signals anything, and only reports
 * unverifiable leftovers.
 *
 * Ownership is a process *instance*, never a numeric pid. Every process record
 * stores the pid together with the identity the platform exposed when it was
 * observed: the creation time and parent pid from `ps -o ppid=,lstart=` and the
 * native argv boundaries (/proc/<pid>/cmdline on Linux, KERN_PROCARGS2 on
 * Darwin) that must carry this run's exact `--user-data-dir` for the durable
 * root. Flattened `ps`/`pgrep` text is observation only and never authorizes a
 * signal. The identity is re-verified before every TERM/KILL escalation, and a
 * record whose identity cannot be re-proven is never signalled. A record that
 * only carries a pid (for example a historical lease written before identity
 * snapshots existed) is treated as unproven, not as ownership; descendant
 * entries from a schema < 3 lease are census material only and are never
 * signalled at all.
 *
 * Cleanup reports an explicit outcome. Only CleanupOutcome.VERIFIED_CLEAN may
 * delete ownership material (lease, profile directory, run directory); RESIDUAL,
 * UNVERIFIABLE and CLEANUP_ERROR preserve the minimal ownership proof and the
 * diagnostic so a later re-verified reap can finish the job.
 *
 * Safety: no name matching, no killall/pkill, no signalling outside the process
 * group this run created or a record whose instance identity was re-verified. A
 * foreign listener or a foreign process is never terminated, only reported.
 *
 * @module scripts/e2e/browser
 */

import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, connect as connectTcp } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CdpSession } from './cdp.mjs'

/** Platform conventional Chrome executable; CHROME_PATH remains the explicit override. */
export const DEFAULT_CHROME_PATH = process.platform === 'win32'
  ? 'C:\\devin\\chrome\\chrome-win64\\chrome.exe'
  : process.platform === 'linux'
    ? '/usr/bin/google-chrome'
    : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** Environment variable naming the run registry root (defaults under tmpdir). */
export const REGISTRY_ROOT_ENV = 'FUSION_E2E_REGISTRY_ROOT'
/** Environment variable naming the Chrome profile root (defaults under tmpdir). */
export const CHROME_ROOT_ENV = 'FUSION_E2E_CHROME_ROOT'
/** Environment variable carrying the verified CDP endpoint to a driver child. */
export const ENDPOINT_ENV = 'FUSION_E2E_BROWSER_ENDPOINT'
/** Environment variable carrying the ownership lease path to a driver child. */
export const LEASE_ENV = 'FUSION_E2E_BROWSER_LEASE'
/** Environment variable carrying the browser Run ID to a driver child. */
export const BROWSER_RUN_ID_ENV = 'FUSION_E2E_BROWSER_RUN_ID'
/** Environment variable carrying the parent run ID to a driver child. */
export const RUN_ID_ENV = 'FUSION_E2E_ROOT_RUN_ID'
/** Environment variable carrying the parent run directory to a driver child. */
export const RUN_DIR_ENV = 'FUSION_E2E_ROOT_RUN_DIR'
/** Environment variable carrying the parent process id to a driver child. */
export const OWNER_PID_ENV = 'FUSION_E2E_OWNER_PID'

const OWNER_MARKER = '.fusion-e2e-owner.json'
const LEASE_SUFFIX = '.lease.json'
const LEASE_SCHEMA_VERSION = 3
const DIAGNOSTIC_LIMIT = 16 * 1024
const REGEXP_SPECIALS = '[]{}()<>*+?.^$|\\'

/** Error raised when a browser could not be launched or its endpoint verified. */
export class BrowserLaunchError extends Error {
  /**
   * @param message - human-readable reason.
   * @param details - bounded launch details, including any cleanup report.
   */
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'BrowserLaunchError'
    this.details = details
  }
}

/** Error raised when a cleanup could not prove that the owned browser is gone. */
export class BrowserCleanupError extends Error {
  /**
   * @param message - human-readable reason.
   * @param report - the cleanup report proving which guarantee failed.
   */
  constructor(message, report) {
    super(message)
    this.name = 'BrowserCleanupError'
    this.report = report
  }
}

/** Sleep helper. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** One bounded stdout/stderr tail for diagnostics. */
class BoundedTail {
  #text = ''

  /** Append one chunk, keeping only the newest bytes. */
  push(chunk) {
    this.#text = (this.#text + String(chunk)).slice(-DIAGNOSTIC_LIMIT)
  }

  /** Return at most limit trailing characters. */
  tail(limit = 2048) {
    return this.#text.slice(-limit)
  }

  /** Return the whole bounded tail. */
  get text() {
    return this.#text
  }
}


/**
 * Render one caught error value, including non-Error throws.
 * @internal
 */
export function errorText(error) {
  return String(error && error.message ? error.message : error)
}

/** Append one pid once to a report list. @internal */
export function addUniquePid(list, pid) {
  if (!list.includes(pid)) list.push(pid)
  return list
}

/** Port of a net server address, or 0 when the address is not an object. @internal */
export function serverPortOf(address) {
  return typeof address === 'object' && address !== null ? address.port : 0
}

/** Clear one timeout only when it was armed. @internal */
export function clearTimerIfSet(timer) {
  if (timer !== null) clearTimeout(timer)
}

/** Clear one interval only when it was armed. @internal */
export function clearIntervalIfSet(poll) {
  if (poll !== null) clearInterval(poll)
}

/** Chrome command recorded in a lease. @internal */
export function leaseChromeCommand(launcher) {
  return launcher?.command ?? null
}

/** Message for an unexpected post-spawn launch failure. @internal */
export function launchFailureMessage(label, error) {
  return 'the managed Chrome for ' + label + ' failed to start: ' + errorText(error)
}

/** Message for a browser-level CDP socket connect failure. @internal */
export function cdpConnectFailureReason(error) {
  return 'the browser-level CDP socket could not connect: ' + errorText(error)
}

/** Merge a Host start failure with its release report. @internal */
export function mergeHostFailureDetails(error, report) {
  return {
    ...(error.details ?? {}),
    report,
    outcome: report.outcome,
  }
}

/** Label of a terminated Host entry. @internal */
export function hostEntryLabel(report, meta) {
  return report.label ?? meta.label
}

/** Why a recorded main instance cannot be re-proven. @internal */
export function mainProofProblem(reason) {
  return reason ?? 'the recorded process instance cannot be re-proven'
}

/** Nullable pid/port rendering for evidence. @internal */
export function nullableValue(value) {
  return value ?? null
}

/** Registry root selected by one options object. @internal */
export function registryRootOf(options) {
  return options.registryRoot ?? defaultRegistryRoot()
}

/** Discard one pending pid already captured during the pass. @internal */
export function pendingSnapshotRecorded(pending, records, pid) {
  if (records.has(pid)) {
    pending.delete(pid)
    return true
  }
  return false
}

/** Record one unverified escalation reason when the platform supplied it. @internal */
export function pushUnverifiedReason(decision, label, pid, result) {
  decision.unverifiedPids.push(pid)
  if (result.reason !== null) decision.warnings.push('[' + label + '] refusing to signal pid ' + String(pid) + ': ' + result.reason)
}

/** Run one Host-ready finish action at most once. @internal */
export function runHostReadyFinish(state, action) {
  if (state.finished) return
  state.finished = true
  action()
}

/** Run one Host-ready poll scan only while the wait is unfinished. @internal */
export function runHostReadyScan(state, action) {
  if (state.finished) return
  action()
}

/** Record the Host liveness error when the process survived TERM/KILL. @internal */
export function appendHostLivenessError(report, host) {
  if (!report.processExited) report.errors.push('the ' + host.label + ' Host process ' + String(host.pid) + ' is still alive after TERM and KILL')
}

/** Whether one reaped entry proves a clean status. @internal */
export function reapedStatusClean(status) {
  return status === 'reaped' || status === 'metadata-only'
}

/** Audit status of the recorded main instance. @internal */
export function auditMainStatus(states, mainPid) {
  const main = states.get(mainPid)
  return main?.status ?? UNKNOWN
}

/** Decision for a browser that never produced a pid. @internal */
export function signalDecisionFor(signal, pid, escalate) {
  if (pid === undefined) {
    return { signal, mode: 'none', groupSignalled: false, signalledPids: [], unknownPids: [], unverifiedPids: [], exitedPids: [], enumerationAvailable: true, warnings: [], errors: [] }
  }
  return escalate(signal)
}

/** Attempt record for one ownership decision. @internal */
export function attemptForDecision(decision, pgid) {
  if (decision.groupSignalled) {
    return { signal: decision.signal, mode: 'process-group', pgid }
  }
  return {
    signal: decision.signal,
    mode: decision.mode,
    pids: decision.signalledPids,
    unknownPids: decision.unknownPids,
    unverifiedPids: decision.unverifiedPids,
    enumerationAvailable: decision.enumerationAvailable,
  }
}

/** Classify the endpoint residual at the verification deadline. @internal */
export function endpointReleaseFailure(report, port, listener, servedPath, endpointHeld) {
  if (listener.verifiedPids.length > 0 || endpointHeld === true) {
    for (const pid of listener.unverifiedPids) {
      addUniquePid(report.unknownPids, pid)
    }
    report.errors.push('cleanup verification timed out: the owned DevTools endpoint is still held on port ' + String(port) + (listener.verifiedPids.length > 0 ? ' by pid(s) ' + listener.verifiedPids.join(',') : ' (the original WebSocket path still answers)'))
    return false
  }
  if (listener.available === false) {
    report.enumerationAvailable = false
    report.errors.push('cleanup verification timed out: the listeners of port ' + String(port) + ' could not be enumerated (' + String(listener.reason) + '); the endpoint release cannot be proven')
    return false
  }
  for (const pid of listener.unverifiedPids) {
    addUniquePid(report.unverifiedPids, pid)
  }
  if (listener.unverifiedPids.length > 0) {
    report.errors.push('cleanup verification timed out: unrecognized pid(s) ' + listener.unverifiedPids.join(',') + ' listen on the recorded DevTools port ' + String(port))
    return false
  }
  report.errors.push('cleanup verification timed out: the owned CDP endpoint still serves ' + String(servedPath) + ' on port ' + String(port))
  return false
}

/** Recorded DevTools port from the profile when the endpoint field is unset. @internal */
export function recordedDevToolsPort(port, profileDir, readPort) {
  return port > 0
    ? null
    : (typeof profileDir === 'string' && profileDir.length > 0 ? readPort(profileDir) : null)
}

// ---------------------------------------------------------------------------
// Cleanup outcomes

/**
 * Cleanup outcome of one owned resource release.
 *
 * Only `VERIFIED_CLEAN` may delete ownership material (lease, profile directory
 * and run directory). Every other outcome preserves the minimal proof and the
 * diagnostic so a later re-verified reap can target the remaining resources.
 */
export const CleanupOutcome = Object.freeze({
  /** Every owned process instance, endpoint and temporary path was proven gone. */
  VERIFIED_CLEAN: 'VERIFIED_CLEAN',
  /** An owned resource provably remains: the process group, the endpoint or the profile. */
  RESIDUAL: 'RESIDUAL',
  /** The platform could not enumerate processes or re-prove an instance identity, so residue cannot be ruled out. */
  UNVERIFIABLE: 'UNVERIFIABLE',
  /** An unexpected error interrupted the cleanup itself, or a removal failed. */
  CLEANUP_ERROR: 'CLEANUP_ERROR',
})

// ---------------------------------------------------------------------------
// Process inspection and signalling

/** One inspection command run without throwing, keeping its exit status. */
function execProbe(command, args, encoding = 'utf8') {
  try {
    const output = execFileSync(command, args, { encoding, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
    return { ok: true, status: 0, output, error: null }
  } catch (error) {
    return {
      ok: false,
      status: typeof error.status === 'number' ? error.status : null,
      output: typeof error.stdout === 'string' ? error.stdout : '',
      error,
    }
  }
}

/** Parse one pid-per-line command output. */
function parsePidLines(output) {
  return output.trim().split('\n').filter(Boolean)
    .map(line => Number(line.trim()))
    .filter(pid => Number.isInteger(pid) && pid > 0)
}

/** Parse one `pid command line`-per-line command output. */
function parseCommandLines(output) {
  const matches = []
  for (const line of output.trim().split('\n')) {
    if (!line) continue
    const space = line.indexOf(' ')
    const pid = Number(space < 0 ? line : line.slice(0, space))
    if (!Number.isInteger(pid) || pid <= 0) continue
    matches.push({ pid, commandLine: space < 0 ? '' : line.slice(space + 1) })
  }
  return matches
}

/** Why one inspection channel is unavailable, rendered for a report. */
function probeFailureReason(label, probe) {
  const code = probe.error !== null && typeof probe.error.code === 'string' ? probe.error.code : null
  if (code === 'ENOENT') return label + ' is not installed'
  if (code === 'EACCES' || code === 'EPERM') return label + ' is not permitted in this sandbox'
  if (probe.status !== null) return label + ' exited with status ' + String(probe.status)
  return label + ' failed: ' + String(probe.error !== null && probe.error.message !== undefined ? probe.error.message : probe.error)
}

/**
 * Extract the exact `--user-data-dir` value from one native argv.
 *
 * Both `--user-data-dir=<path>` and `--user-data-dir <path>` forms are
 * accepted; argument boundaries are never fuzzed, so a similar string inside
 * another argument never counts. A duplicate flag, a missing or empty value,
 * a value that itself looks like a flag, or a `--` terminator reached first
 * makes the result unknown — an ambiguous argv proves nothing.
 *
 * @returns {{known: boolean, value: string | null}} `known:false` for an
 *   ambiguous argv; `known:true, value:null` for an argv carrying no
 *   --user-data-dir at all.
 */
function profileArgument(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return { known: false, value: null }
  // Some Chrome builds rewrite /proc/<pid>/cmdline into one joined string, so
  // the whole command line arrives as a single argv element; splitting that
  // element restores the real flag boundaries while a plain executable path
  // (no spaces) still scans as exactly itself.
  const args = argv.length === 1 ? argv[0].split(/\s+/) : argv
  let value = null
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--') break
    if (arg !== '--user-data-dir' && !arg.startsWith('--user-data-dir=')) continue
    const next = arg === '--user-data-dir' ? args[++i] : arg.slice('--user-data-dir='.length)
    if (value !== null || next === undefined || next === '' || (arg === '--user-data-dir' && next.startsWith('--'))) return { known: false, value: null }
    value = next
  }
  return { known: true, value }
}

/** Absolute path of the KERN_PROCARGS2 helper used to read argv on macOS. */
const DARWIN_ARGV_HELPER = fileURLToPath(new URL('./darwin-process-argv.py', import.meta.url))

/**
 * Run one Windows PowerShell command and parse its single JSON payload.
 * The command is passed as one argv element without a shell; PowerShell itself
 * is only the system inspection API, never an authorization oracle.
 */
function windowsPowerShellJson(script) {
  const probe = execProbe('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-Command',
    "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); $ErrorActionPreference='Stop'; " + script,
  ])
  if (probe.ok !== true) return { ok: false, value: null, reason: probeFailureReason('Windows PowerShell process inspection', probe) }
  try {
    return { ok: true, value: JSON.parse(probe.output.trim()), reason: null }
  } catch {
    return { ok: false, value: null, reason: 'Windows PowerShell did not return a parseable JSON payload' }
  }
}

/**
 * Parse a Windows command line using the Microsoft C-runtime quoting rules.
 * Windows has no argv system call boundary exposed through WMI; this parser is
 * used only after the process instance identity has been proven stable. It
 * never treats fuzzy substring matches as ownership evidence.
 */
function parseWindowsCommandLine(commandLine) {
  if (typeof commandLine !== 'string' || commandLine.length === 0) return null
  const argv = []
  let current = ''
  let inQuotes = false
  let backslashes = 0
  let hasCurrent = false
  const flushBackslashes = (count) => {
    current += '\\'.repeat(count)
    if (count > 0) hasCurrent = true
  }
  const flushArgument = () => {
    if (hasCurrent || current.length > 0) argv.push(current)
    current = ''
    inQuotes = false
    backslashes = 0
    hasCurrent = false
  }
  for (let index = 0; index < commandLine.length; index += 1) {
    const character = commandLine[index]
    if (character === '\\') {
      backslashes += 1
      continue
    }
    if (character === '"') {
      flushBackslashes(Math.floor(backslashes / 2))
      if (backslashes % 2 === 0) {
        if (inQuotes && commandLine[index + 1] === '"') {
          current += '"'
          index += 1
        } else {
          inQuotes = !inQuotes
        }
        hasCurrent = true
      } else {
        current += '"'
        hasCurrent = true
      }
      backslashes = 0
      continue
    }
    flushBackslashes(backslashes)
    backslashes = 0
    if ((character === ' ' || character === '\t') && inQuotes !== true) {
      flushArgument()
      continue
    }
    current += character
    hasCurrent = true
  }
  flushBackslashes(backslashes)
  flushArgument()
  return argv.length > 0 ? argv : null
}

/** Convert one Win32_Process row into the strong process identity shape. */
function windowsIdentityFromRow(value) {
  if (value?.alive !== true) return null
  const parentPid = Number.isInteger(value.parentProcessId) && value.parentProcessId > 0 ? value.parentProcessId : null
  if (parentPid === null) return null
  if (typeof value.creationTicks !== 'string' || value.creationTicks.length === 0) return null
  const argv = parseWindowsCommandLine(value.commandLine)
  return {
    argv,
    instanceId: 'win32:' + value.creationTicks,
    parentPid,
    startTime: value.creationTicks,
    commandLine: typeof value.commandLine === 'string' ? value.commandLine : null,
  }
}

/** Convert a WMI CIM datetime string to the same UTC tick identity .NET exposes. */
export function windowsCimDateTimeTicks(value) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{6})([+-]\d{3})$/u.exec(String(value ?? ''))
  if (match === null) return null
  const [, year, month, day, hour, minute, second, microsecond, offsetText] = match
  const localMs = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
  const offsetMinutes = Number(offsetText)
  const utcMs = localMs - offsetMinutes * 60_000
  const ticks = (BigInt(utcMs) + 62135596800000n) * 10000n + BigInt(microsecond) * 10n
  return ticks.toString()
}

/**
 * Decode WMIC stdout. WMIC writes UTF-16LE (normally with a BOM) when its
 * output is redirected or piped, while interactive/code-page output may still
 * be UTF-8-compatible ASCII.
 */
export function decodeWmicOutput(output) {
  if (typeof output === 'string') return output.replace(/^\uFEFF/u, '')
  if (Buffer.isBuffer(output) !== true) return String(output ?? '')
  if (output.length >= 2 && output[0] === 0xff && output[1] === 0xfe) {
    return output.subarray(2).toString('utf16le')
  }
  const prefix = output.subarray(0, Math.min(output.length, 64))
  let zeroes = 0
  for (let index = 1; index < prefix.length; index += 2) if (prefix[index] === 0) zeroes += 1
  if (zeroes >= 8) return output.toString('utf16le').replace(/^\uFEFF/u, '')
  return output.toString('utf8').replace(/^\uFEFF/u, '')
}

/** Parse `wmic ... /format:list` output into Win32_Process-like rows. */
export function parseWmicProcessList(output) {
  const rows = []
  let current = {}
  const flush = () => {
    if (Number.isInteger(current.processId)) rows.push(current)
    current = {}
  }
  for (const rawLine of output.split(/\r?\n/u)) {
    const line = rawLine.trimEnd()
    if (line.trim() === '') {
      flush()
      continue
    }
    const equals = line.indexOf('=')
    if (equals <= 0) continue
    const key = line.slice(0, equals)
    const value = line.slice(equals + 1)
    if (key === 'CommandLine') current.commandLine = value.length === 0 ? null : value
    else if (key === 'CreationDate') current.creationTicks = windowsCimDateTimeTicks(value)
    else if (key === 'ParentProcessId') current.parentProcessId = Number(value)
    else if (key === 'ProcessId') current.processId = Number(value)
  }
  flush()
  return rows
    .filter(row => Number.isInteger(row.processId) && row.processId > 0)
    .map(row => ({
      alive: true,
      processId: row.processId,
      parentProcessId: row.parentProcessId,
      commandLine: row.commandLine,
      creationTicks: row.creationTicks,
    }))
}

/**
 * Read Windows process rows through ntdll/kernel32 under
 * PROCESS_QUERY_LIMITED_INFORMATION. Same-user processes expose their basic
 * information, creation FILETIME and command line to any owner without the
 * elevated WMI access that WMIC and Win32_Process queries require. The
 * returned rows keep the Win32_Process shape so every downstream identity
 * conversion stays identical regardless of which channel answered.
 */
function readWindowsProcessRowsNt(pids) {
  const pidExpr = pids === null
    ? '@(Get-Process -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.Id })'
    : '@(' + pids.map(pid => String(pid)).join(',') + ')'
  const script = `
$source = @'
using System;
using System.Runtime.InteropServices;
public static class NtProcessInfo {
  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_BASIC_INFORMATION {
    public IntPtr Reserved1;
    public IntPtr PebBaseAddress;
    public IntPtr Reserved2a;
    public IntPtr Reserved2b;
    public IntPtr UniqueProcessId;
    public IntPtr InheritedFromUniqueProcessId;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct UNICODE_STRING {
    public ushort Length;
    public ushort MaximumLength;
    public IntPtr Buffer;
  }
  [DllImport("ntdll.dll")]
  public static extern int NtQueryInformationProcess(IntPtr handle, int infoClass, IntPtr buffer, int length, ref int returnLength);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern IntPtr OpenProcess(int access, bool inheritHandle, int processId);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool GetProcessTimes(IntPtr handle, out long creation, out long exit, out long kernel, out long user);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool ReadProcessMemory(IntPtr handle, IntPtr baseAddress, IntPtr buffer, int size, ref int bytesRead);
  [DllImport("kernel32.dll")]
  public static extern bool CloseHandle(IntPtr handle);
}
'@
Add-Type -TypeDefinition $source -ErrorAction Stop
$pids = ${pidExpr}
$rows = @(
foreach ($pidValue in $pids) {
  $row = $null
  $handle = [NtProcessInfo]::OpenProcess(0x1010, $false, $pidValue)
  if ($handle -ne [IntPtr]::Zero) {
    try {
      $parent = $null
      $ticks = $null
      $command = $null
      $pbiSize = [Runtime.InteropServices.Marshal]::SizeOf([type][NtProcessInfo+PROCESS_BASIC_INFORMATION])
      $pbiBuffer = [Runtime.InteropServices.Marshal]::AllocHGlobal($pbiSize)
      try {
        $returned = 0
        if ([NtProcessInfo]::NtQueryInformationProcess($handle, 0, $pbiBuffer, $pbiSize, [ref]$returned) -eq 0) {
          $pbi = [Runtime.InteropServices.Marshal]::PtrToStructure($pbiBuffer, [type][NtProcessInfo+PROCESS_BASIC_INFORMATION])
          $parent = $pbi.InheritedFromUniqueProcessId.ToInt64()
        }
      } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($pbiBuffer) }
      $creation = 0L; $exitT = 0L; $kernelT = 0L; $userT = 0L
      if ([NtProcessInfo]::GetProcessTimes($handle, [ref]$creation, [ref]$exitT, [ref]$kernelT, [ref]$userT)) {
        $ticks = [string]($creation - ($creation % 10))
      }
      $usSize = [Runtime.InteropServices.Marshal]::SizeOf([type][NtProcessInfo+UNICODE_STRING])
      $usBuffer = [Runtime.InteropServices.Marshal]::AllocHGlobal($usSize)
      try {
        $returned = 0
        if ([NtProcessInfo]::NtQueryInformationProcess($handle, 60, $usBuffer, $usSize, [ref]$returned) -eq 0) {
          $us = [Runtime.InteropServices.Marshal]::PtrToStructure($usBuffer, [type][NtProcessInfo+UNICODE_STRING])
          // The returned buffer pointer lives in the TARGET process's address
          // space — dereferencing it locally yields garbage, so the string
          // bytes must be copied out through ReadProcessMemory.
          if ($us.Buffer -ne [IntPtr]::Zero -and $us.Length -gt 0) {
            $strBuffer = [Runtime.InteropServices.Marshal]::AllocHGlobal([int]$us.Length)
            try {
              $bytesRead = 0
              if ([NtProcessInfo]::ReadProcessMemory($handle, $us.Buffer, $strBuffer, [int]$us.Length, [ref]$bytesRead) -and $bytesRead -gt 0) {
                $command = [Runtime.InteropServices.Marshal]::PtrToStringUni($strBuffer, [int]($bytesRead / 2))
              }
            } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($strBuffer) }
          }
        }
      } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($usBuffer) }
      if ($null -ne $ticks) {
        $row = [pscustomobject]@{
          alive = $true
          processId = $pidValue
          parentProcessId = $parent
          commandLine = $command
          creationTicks = $ticks
        }
      }
    } finally { [void][NtProcessInfo]::CloseHandle($handle) }
  }
  if ($null -ne $row) { $row }
})
[pscustomobject]@{ rows = $rows } | ConvertTo-Json -Compress -Depth 4`
  const result = windowsPowerShellJson(script)
  if (result.ok !== true || Array.isArray(result.value?.rows) !== true) {
    return { ok: false, value: null, reason: result.reason ?? 'Windows ntdll process identity query failed' }
  }
  return { ok: true, value: result.value.rows, reason: null }
}

/** Try the fast native WMIC process query before the PowerShell/CIM fallback. */
function readWindowsProcessInfosWmic(pids) {
  const filter = pids.map(pid => 'ProcessId=' + String(pid)).join(' OR ')
  const probe = execProbe('wmic.exe', [
    'process', 'where', '(' + filter + ')',
    'get', 'CommandLine,CreationDate,ParentProcessId,ProcessId', '/format:list',
  ], 'buffer')
  if (probe.ok !== true) return { ok: false, value: null, reason: probeFailureReason('WMIC process inspection', probe) }
  const rows = parseWmicProcessList(decodeWmicOutput(probe.output))
  if (rows.length === 0) return { ok: false, value: null, reason: 'WMIC returned no parseable process rows' }
  const identities = new Map()
  for (const row of rows) identities.set(row.processId, windowsIdentityFromRow(row))
  return { ok: true, value: identities, reason: null }
}

/** Convert one optional native Windows identity into the inspector result shape. */
function windowsIdentityResult(pid, native) {
  if (!isPidAlive(pid)) {
    return { available: true, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }
  }
  if (native === null) {
    return {
      available: true,
      alive: true,
      startTime: null,
      parentPid: null,
      instanceId: null,
      argv: null,
      commandLine: null,
      reason: 'Windows process identity could not be read or was unstable; the process identity changed while it was being read; the native argv of the process could not be read',
    }
  }
  const reasons = []
  if (native.argv === null) reasons.push('the native argv of the process could not be read')
  return {
    available: true,
    alive: true,
    startTime: native.startTime,
    parentPid: native.parentPid,
    instanceId: native.instanceId,
    argv: native.argv,
    commandLine: native.commandLine,
    reason: reasons.length === 0 ? null : reasons.join('; '),
  }
}

/** Read a batch of Windows process rows in one PowerShell/CIM process. */
function readWindowsProcessInfos(pids) {
  const unique = [...new Set(pids.filter(pid => Number.isInteger(pid) && pid > 0))]
  const live = unique.filter(pid => isPidAlive(pid))
  if (live.length === 0) return { ok: true, value: new Map(), reason: null }
  const filter = live.map(pid => 'ProcessId = ' + String(pid)).join(' OR ')
  const script = `
$rows = @(Get-CimInstance Win32_Process -Filter "${filter}" -ErrorAction Stop | ForEach-Object {
  $creationTicks = $null
  if ($null -ne $_.CreationDate) { $creationTicks = [string]$_.CreationDate.ToUniversalTime().Ticks }
  [pscustomobject]@{
    alive = $true
    processId = [int]$_.ProcessId
    parentProcessId = [int]$_.ParentProcessId
    commandLine = if ($null -eq $_.CommandLine) { $null } else { [string]$_.CommandLine }
    creationTicks = $creationTicks
  }
})
[pscustomobject]@{ rows = $rows } | ConvertTo-Json -Compress -Depth 4`
  const unprivileged = readWindowsProcessRowsNt(live)
  if (unprivileged.ok === true) {
    const identities = new Map()
    for (const row of unprivileged.value) {
      if (Number.isInteger(row?.processId)) identities.set(row.processId, windowsIdentityFromRow(row))
    }
    return { ok: true, value: identities, reason: null }
  }
  const fast = readWindowsProcessInfosWmic(live)
  if (fast.ok === true) return fast
  const result = windowsPowerShellJson(script)
  if (result.ok !== true || Array.isArray(result.value?.rows) !== true) {
    return { ok: false, value: null, reason: result.reason ?? 'Windows batched process identity query failed' }
  }
  const identities = new Map()
  for (const row of result.value.rows) {
    if (Number.isInteger(row?.processId)) identities.set(row.processId, windowsIdentityFromRow(row))
  }
  return { ok: true, value: identities, reason: null }
}

/**
 * Query one Windows process row inside one PowerShell process. The row binds
 * pid, parent, CreationDate and CommandLine as one point-in-time object. The
 * strong instance id is the Win32 CreationDate in 100 ns ticks, scoped by the
 * numeric pid at the caller. This is substantially stronger than PID liveness
 * but still not a kernel object handle.
 */
function readWindowsProcessInfo(pid) {
  const unprivileged = readWindowsProcessRowsNt([pid])
  if (unprivileged.ok === true) {
    const row = unprivileged.value.find(entry => Number.isInteger(entry?.processId) && entry.processId === pid)
    if (row !== undefined) return windowsIdentityFromRow(row)
    return null
  }
  const fast = readWindowsProcessInfosWmic([pid])
  if (fast.ok === true) return fast.value.get(pid) ?? null
  // One Win32_Process row is a point-in-time process object: pid, parent,
  // CreationDate and CommandLine are read as the same instance. A second WMI
  // sample cannot remove the fundamental reuse race after the read, but it did
  // double the already high PowerShell/CIM cost of every browser-tree probe.
  // Ownership verification therefore uses the strong creation-ticks identity
  // from this single row and re-reads immediately before any signal decision.
  const script = `
$item = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $item) { [pscustomobject]@{ alive = $false } | ConvertTo-Json -Compress; exit 0 }
$creation = $null
$creationTicks = $null
if ($null -ne $item.CreationDate) {
  $creation = $item.CreationDate.ToUniversalTime().ToString('o')
  $creationTicks = [string]$item.CreationDate.ToUniversalTime().Ticks
}
[pscustomobject]@{
  alive = $true
  stable = $true
  processId = [int]$item.ProcessId
  parentProcessId = [int]$item.ParentProcessId
  commandLine = if ($null -eq $item.CommandLine) { $null } else { [string]$item.CommandLine }
  creationDateUtc = $creation
  creationTicks = $creationTicks
} | ConvertTo-Json -Compress`
  const result = windowsPowerShellJson(script)
  if (result.ok !== true) return null
  return windowsIdentityFromRow(result.value)
}

/** Enumerate Windows process ids/parents as structured records. */
function readWindowsProcessTable() {
  const unprivileged = readWindowsProcessRowsNt(null)
  // An empty table is never a proven answer — the querying process itself is
  // always a row — so fall through to the privileged probes like an empty
  // WMIC listing does.
  if (unprivileged.ok === true && unprivileged.value.length > 0) {
    return { ok: true, value: { rows: unprivileged.value }, reason: null }
  }
  const fast = execProbe('wmic.exe', [
    'process', 'get', 'CommandLine,ParentProcessId,ProcessId', '/format:list',
  ], 'buffer')
  if (fast.ok === true) {
    const rows = parseWmicProcessList(decodeWmicOutput(fast.output))
      .map(row => ({ processId: row.processId, parentProcessId: row.parentProcessId, commandLine: row.commandLine }))
    if (rows.length > 0) return { ok: true, value: { rows }, reason: null }
  }
  const script = `
$rows = @(Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ processId = [int]$_.ProcessId; parentProcessId = [int]$_.ParentProcessId; commandLine = if ($null -eq $_.CommandLine) { $null } else { [string]$_.CommandLine } } })
[pscustomobject]@{ rows = $rows } | ConvertTo-Json -Compress -Depth 4`
  const result = windowsPowerShellJson(script)
  if (result.ok === true && !Array.isArray(result.value?.rows)) {
    return { ok: false, value: null, reason: 'Windows process table response did not contain rows' }
  }
  return result
}

/**
 * Read the exact native argv boundaries and the strong instance identity of
 * one process. Returns null whenever the argv cannot be proven: an
 * unsupported platform, a dead or recycled pid, a missing helper, or
 * undecodable bytes. A flattened `ps`/`pgrep` command line is never
 * substituted: it is observation only, never authorization.
 *
 * The strong instance id is `linux:<bootId>:<startTicks>` — /proc/<pid>/stat
 * field 22 plus /proc/sys/kernel/random/boot_id — or
 * `darwin:<startSec>:<startUsec>` from proc_pidinfo(PROC_PIDTBSDINFO), which
 * the helper samples on both sides of KERN_PROCARGS2 and requires identical.
 * `parentPid` is the natively observed parent so the caller can reject
 * identity reads that disagree with the ps sample.
 *
 * @returns {{argv: string[] | null, instanceId: string | null, parentPid: number | null} | null}
 */
function readNativeProcessInfo(pid) {
  if (process.platform === 'linux') {
    try {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(
        readFileSync('/proc/' + String(pid) + '/cmdline'),
      )
      const argv = raw.endsWith('\0') ? raw.slice(0, -1).split('\0') : null
      const stat = readFileSync('/proc/' + String(pid) + '/stat', 'utf8')
      const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)
      // After the comm field: fields[0] is state (field 3), fields[1] is ppid
      // (field 4) and fields[19] is starttime in clock ticks (field 22).
      const parentPid = Number(fields[1])
      if (!Number.isInteger(parentPid) || parentPid <= 0) return null
      const startTicks = Number(fields[19])
      let instanceId = null
      if (Number.isInteger(startTicks) && startTicks > 0) {
        const bootId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
        if (bootId.length > 0) instanceId = 'linux:' + bootId + ':' + String(startTicks)
      }
      return { argv, instanceId, parentPid }
    } catch {
      return null
    }
  }
  if (process.platform === 'darwin') {
    const probe = execProbe('/usr/bin/python3', [DARWIN_ARGV_HELPER, String(pid)])
    if (probe.ok !== true) return null
    try {
      const parsed = JSON.parse(probe.output)
      const argv = Array.isArray(parsed?.argv) && parsed.argv.length > 0 && parsed.argv.every(argument => typeof argument === 'string') ? parsed.argv : null
      const instanceId = typeof parsed?.instanceId === 'string' && parsed.instanceId.length > 0 ? parsed.instanceId : null
      const parentPid = Number.isInteger(parsed?.parentPid) && parsed.parentPid > 0 ? parsed.parentPid : null
      if (argv === null || instanceId === null || parentPid === null) return null
      return { argv, instanceId, parentPid }
    } catch {
      return null
    }
  }
  if (process.platform === 'win32') return readWindowsProcessInfo(pid)
  return null
}

/**
 * Read the creation time and the parent pid of one process in a single
 * `ps -o ppid=,lstart=` call parsed with an anchored capture, so argv reads
 * can be bracketed by two comparable identity samples.
 */
function readProcessIdentityFields(pid) {
  const probe = execProbe('ps', ['-o', 'ppid=,lstart=', '-p', String(pid)])
  if (probe.ok !== true) {
    return { startTime: null, parentPid: null, reason: probeFailureReason('ps process identity', probe) }
  }
  const match = /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s*$/.exec(probe.output)
  if (match === null) {
    return { startTime: null, parentPid: null, reason: 'the process identity line could not be parsed' }
  }
  return { startTime: match[2], parentPid: Number(match[1]), reason: null }
}

/**
 * Parse numeric `netstat -ano -p tcp` output without depending on localized
 * state names. A TCP listener is identified by its peer port being zero.
 */
export function parseWindowsNetstatTcpListeners(output, port) {
  const pids = []
  let parseableRows = 0
  for (const line of String(output).split(/\r?\n/u)) {
    const fields = line.trim().split(/\s+/u)
    if (fields.length < 5 || fields[0].toUpperCase() !== 'TCP') continue
    const local = fields[1]
    const remote = fields[2]
    const localColon = local.lastIndexOf(':')
    const remoteColon = remote.lastIndexOf(':')
    const pid = Number(fields[fields.length - 1])
    if (localColon < 0 || remoteColon < 0 || !Number.isInteger(pid) || pid <= 0) continue
    if (Number(remote.slice(remoteColon + 1)) !== 0) continue
    parseableRows += 1
    if (Number(local.slice(localColon + 1)) === port) pids.push(pid)
  }
  return { parseableRows, pids: [...new Set(pids)] }
}

/**
 * The real OS process inspector.
 *
 * Every observation returns the identity the platform exposes. The creation
 * time and the parent pid come from one `ps -o ppid=,lstart=` call; the exact
 * argument vector comes from `/proc/<pid>/cmdline` on Linux, KERN_PROCARGS2
 * (scripts/e2e/darwin-process-argv.py) on Darwin, and the Win32 ProcessBasicInformation +
 * ProcessCommandLineInformation ntdll pair (with WMIC/CIM as fallback) parsed with Windows
 * argv rules on Windows. The flattened
 * `ps -o command=` line stays available for diagnostics only; it is never
 * used to prove ownership, and no `pgrep` text match is ever authorization.
 *
 * @returns a process inspector: isAlive, readIdentity, listGroup, listMatching
 *   and listeningPids. Every enumerating call distinguishes "unavailable" from
 *   "genuinely empty" so a caller can never mistake one for the other.
 */
export function createSystemProcessInspector() {
  // Windows process reads cost a whole PowerShell process each (~2 s); the same
  // pid's creation identity is immutable while it stays alive, so bursts of
  // verification reads inside one decision round are answered from a short
  // window. Liveness itself is always re-checked with kill(0) before any
  // cached row is used, and a new decision round pays a fresh read.
  const windowsMemo = { identities: new Map(), table: null }
  const MEMO_MS = 250
  return {
    /** Whether one pid exists; EPERM still means alive. */
    isAlive(pid) {
      return isPidAlive(pid)
    },
    /**
     * Read one process instance identity.
     * @param pid - process id.
     * @returns {{available: boolean, alive: boolean, startTime: string | null, parentPid: number | null, argv: string[] | null, commandLine: string | null, reason: string | null}}
     *   `available:false` means the platform could not be asked at all;
     *   `available:true, alive:false` means the process is provably gone.
     *   `argv` is the native argument vector only when the same instance was
     *   alive under the same parent before and after it was read; any other
     *   outcome is null, with no flattened-command-line fallback.
     */
    readIdentity(pid) {
      if (!Number.isInteger(pid) || pid <= 0) {
        return { available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: 'invalid pid ' + String(pid) }
      }
      if (!isPidAlive(pid)) {
        return { available: true, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }
      }
      if (process.platform === 'win32') {
        const cached = windowsMemo.identities.get(pid)
        if (cached !== undefined && Date.now() - cached.at < MEMO_MS) return cached.result
        const result = windowsIdentityResult(pid, readNativeProcessInfo(pid))
        windowsMemo.identities.set(pid, { at: Date.now(), result })
        return result
      }
      const before = readProcessIdentityFields(pid)
      const native = readNativeProcessInfo(pid)
      const after = readProcessIdentityFields(pid)
      if (!isPidAlive(pid)) {
        return { available: true, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }
      }
      const reasons = []
      for (const fields of [before, after]) {
        if (fields.reason !== null) reasons.push(fields.reason)
      }
      // The argv only proves this instance when the identical instance was
      // still alive under the same parent before and after it was read.
      const stable = before.startTime !== null && before.startTime === after.startTime
        && before.parentPid !== null && before.parentPid === after.parentPid
      if (stable !== true) reasons.push('the process identity changed while it was being read')
      // Native identity is accepted only when the parent it observed agrees
      // with the identity sample; a disagreement means the reads raced a recycle.
      const nativeOk = native !== null && stable === true && native.parentPid === before.parentPid
      if (native !== null && nativeOk !== true) reasons.push('the native process parent does not agree with the identity sample')
      const argv = nativeOk === true ? native.argv : null
      if (argv === null) reasons.push('the native argv of the process could not be read')
      const instanceId = nativeOk === true ? native.instanceId : null
      let commandLine = native?.commandLine ?? null
      if (process.platform !== 'win32') {
        const command = execProbe('ps', ['-o', 'command=', '-p', String(pid)])
        commandLine = command.ok === true && command.output.trim().length > 0 ? command.output.trim() : null
        if (command.ok !== true) reasons.push(probeFailureReason('ps command line', command))
      }
      return {
        available: true,
        alive: true,
        startTime: stable === true ? before.startTime : null,
        parentPid: stable === true ? before.parentPid : null,
        instanceId,
        argv,
        commandLine,
        reason: reasons.length === 0 ? null : reasons.join('; '),
      }
    },
    /**
     * Read multiple Windows process identities with one shared ntdll/CIM query.
     * Non-Windows platforms fall back to the native per-pid fast path.
     */
    readIdentities(pids) {
      const unique = [...new Set(pids.filter(pid => Number.isInteger(pid) && pid > 0))]
      const results = new Map()
      if (process.platform !== 'win32') {
        for (const pid of unique) results.set(pid, this.readIdentity(pid))
        return results
      }
      const missing = unique.filter(pid => {
        const cached = windowsMemo.identities.get(pid)
        if (cached !== undefined && Date.now() - cached.at < MEMO_MS) {
          results.set(pid, cached.result)
          return false
        }
        return true
      })
      if (missing.length === 0) return results
      const batch = readWindowsProcessInfos(missing)
      for (const pid of missing) {
        const result = batch.ok !== true
          ? { available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: batch.reason }
          : windowsIdentityResult(pid, batch.value.get(pid) ?? null)
        results.set(pid, result)
        windowsMemo.identities.set(pid, { at: Date.now(), result })
      }
      return results
    },
    /**
     * Enumerate one process group.
     * @param pgid - process group id.
     * @returns {{available: boolean, pids: number[], reason: string | null}} an
     *   unavailable enumeration is never reported as an empty group.
     */
    listGroup(pgid) {
      if (!Number.isInteger(pgid) || pgid <= 0) return { available: true, pids: [], reason: null }
      if (process.platform === 'win32') {
        const table = windowsMemo.table !== null && Date.now() - windowsMemo.table.at < MEMO_MS
          ? windowsMemo.table.result
          : (windowsMemo.table = { at: Date.now(), result: readWindowsProcessTable() }).result
        if (table.ok !== true) return { available: false, pids: [], reason: table.reason }
        const rows = table.value.rows.filter(row => Number.isInteger(row.processId) && Number.isInteger(row.parentProcessId))
        // Unlike POSIX process groups, Windows has no portable group object
        // here; this inspector approximates the owned tree through persistent
        // parent links. Those links remain in children after the root exits,
        // so requiring the root pid itself to be alive would hide exactly the
        // parent-dead orphans cleanup is responsible for reporting.
        const present = new Set(rows.map(row => row.processId))
        const members = new Set([pgid])
        let progressed = true
        while (progressed === true) {
          progressed = false
          for (const row of rows) {
            if (members.has(row.processId) !== true && members.has(row.parentProcessId) === true) {
              members.add(row.processId)
              progressed = true
            }
          }
        }
        const liveMembers = [...members].filter(pid => present.has(pid)).sort((left, right) => left - right)
        return { available: true, pids: liveMembers, reason: null }
      }
      const probe = execProbe('pgrep', ['-g', String(pgid)])
      if (probe.ok) return { available: true, pids: parsePidLines(probe.output), reason: null }
      if (probe.status === 1) return { available: true, pids: [], reason: null }
      return { available: false, pids: [], reason: probeFailureReason('pgrep process group enumeration', probe) }
    },
    /**
     * Enumerate every process whose command line matches one literal token.
     * @param token - the unique Run ID/profile marker.
     * @returns {{available: boolean, matches: Array<{pid: number, commandLine: string}>, reason: string | null}}
     */
    listMatching(token) {
      if (typeof token !== 'string' || token.length === 0) return { available: false, matches: [], reason: 'empty run marker' }
      if (process.platform === 'win32') {
        const table = readWindowsProcessTable()
        if (table.ok !== true) return { available: false, matches: [], reason: table.reason }
        const matches = table.value.rows
          .filter(row => Number.isInteger(row.processId) && typeof row.commandLine === 'string' && row.commandLine.includes(token))
          .map(row => ({ pid: row.processId, commandLine: row.commandLine }))
        return { available: true, matches, reason: null }
      }
      const probe = execProbe('pgrep', ['-fl', escapeForPgrep(token)])
      if (probe.ok) return { available: true, matches: parseCommandLines(probe.output), reason: null }
      if (probe.status === 1) return { available: true, matches: [], reason: null }
      return { available: false, matches: [], reason: probeFailureReason('pgrep command line matching', probe) }
    },
    /**
     * Enumerate the pids listening on one loopback TCP port.
     * @param port - TCP port.
     * @returns {{available: boolean, pids: number[], reason: string | null}}
     */
    listeningPids(port) {
      if (!Number.isInteger(port) || port <= 0 || port > 65535) return { available: false, pids: [], reason: 'invalid TCP port ' + String(port) }
      if (process.platform === 'win32') {
        // netstat is the fast native first choice: it avoids a multi-second
        // PowerShell process for every listener audit. PowerShell/CIM remains
        // the fallback because netstat output/state wording is a platform
        // contract rather than a stable API.
        const netstat = execProbe('netstat.exe', ['-ano', '-p', 'tcp'])
        if (netstat.ok === true) {
          const parsed = parseWindowsNetstatTcpListeners(netstat.output, port)
          if (parsed.parseableRows > 0) return { available: true, pids: parsed.pids, reason: null }
        }
        const script = `
try {
  # Do not use -LocalPort as a CIM filter: on Windows PowerShell 5.1 a
  # successful query with no matching rows is surfaced as a terminating
  # "No matching MSFT_NetTCPConnection objects" error. Enumerating Listen
  # sockets and filtering client-side keeps "proven empty" distinct from an
  # enumeration failure.
  $pids = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -eq ${port} } | ForEach-Object { [int]$_.OwningProcess } | Sort-Object -Unique)
  [pscustomobject]@{ ok = $true; pids = $pids } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}`
        const result = windowsPowerShellJson(script)
        if (result.ok !== true) return { available: false, pids: [], reason: result.reason }
        if (result.value?.ok !== true) return { available: false, pids: [], reason: String(result.value?.error ?? 'Get-NetTCPConnection failed') }
        const raw = Array.isArray(result.value?.pids) ? result.value.pids : []
        const pids = raw.map(Number).filter(pid => Number.isInteger(pid) && pid > 0)
        return { available: true, pids: [...new Set(pids)], reason: null }
      }
      const probe = execProbe('lsof', ['-nP', '-a', '-iTCP:' + String(port), '-sTCP:LISTEN', '-Fp'])
      if (probe.ok) {
        const pids = []
        for (const line of probe.output.split('\n')) {
          const match = /^p(\d+)$/u.exec(line.trim())
          if (match !== null) pids.push(Number(match[1]))
        }
        return { available: true, pids, reason: null }
      }
      if (probe.status === 1) return { available: true, pids: [], reason: null }
      return { available: false, pids: [], reason: probeFailureReason('lsof listener enumeration', probe) }
    },
  }
}

/**
 * The real signal sink. The caller decides what to signal; this sink only sends
 * and reports the OS result. ESRCH is success: the process is already gone.
 *
 * @returns a signal sink: sendPid and sendGroup.
 */
export function createSystemSignalSink() {
  const send = (target, signal, negative) => {
    try {
      process.kill(negative ? -target : target, signal)
      return { ok: true, code: null, message: null }
    } catch (error) {
      const code = typeof error.code === 'string' ? error.code : 'UNKNOWN'
      return { ok: code === 'ESRCH', code, message: String(error.message ?? error) }
    }
  }
  return {
    /** Signal one process. */
    sendPid(pid, signal) {
      return send(pid, signal, false)
    },
    /** Signal one whole process group. */
    sendGroup(pgid, signal) {
      return send(pgid, signal, true)
    },
  }
}

/** Status strings used by the ownership verifier. */
const VERIFIED = 'verified'
const EXITED = 'exited'
const UNVERIFIED = 'unverified'
const UNVERIFIABLE = 'unverifiable'
const UNKNOWN = 'unknown'

/**
 * Re-verifiable process instance records for one owned process group.
 *
 * A record is `{ pid, startTime, token, origin, proof }`:
 * - `origin: 'child'` is the ChildProcess this run spawned. While that handle
 *   is unreaped the kernel cannot reuse its pid, so the handle itself proves the
 *   instance; the observed creation time is still compared when both sides have
 *   one. A bare `observeChild` record without a live handle must re-prove the
 *   matching creation time and the exact `--user-data-dir` in its native argv.
 * - `origin: 'main'` is the durable root adopted from a lease. It must re-prove
 *   a non-null equal creation id plus a readable native argv that carries this
 *   run's exact `--user-data-dir`.
 * - `origin: 'descendant'` with `proof: 'lineage'` is a group member whose
 *   parent↔child link was captured live while a verified parent still ran
 *   (snapshotVerified). Helpers carry no `--user-data-dir`, which is fine; a
 *   different one refuses, and an unreadable argv is unverifiable.
 * - `origin: 'descendant'` with `proof: null` is a census-only entry adopted
 *   from a schema < 3 lease: it is reported while it lives but is never
 *   signal-authorized.
 *
 * `escalate()` re-verifies every record immediately before signalling and
 * signals per-pid only — deliberately no process-group signal at all, because
 * group membership can change between the observation and the kill. It never
 * signals a pid whose instance cannot be re-proven, never adopts an
 * unverified group member, and never falls back to a bare numeric pid from a
 * historical record.
 *
 * Residual race: the kernel can recycle a pid between the final identity read
 * and the signal syscall. A recycled instance would have to carry the identical
 * creation id plus an exact `--user-data-dir`, which the OS does not guarantee
 * impossible. That window is a few microseconds wide and is not closed by any
 * portable Node API; it is the documented residual risk.
 */
export class ProcessOwnership {
  #inspector
  #signalSink
  #records = new Map()
  #pgid
  #token
  #label
  #isMainChildExited
  #mainPid = null

  /**
   * @param options - inspector, signal sink, process group id, run marker,
   *   label, main pid and a direct-child exit probe.
   */
  constructor(options = {}) {
    this.#inspector = options.inspector ?? createSystemProcessInspector()
    this.#signalSink = options.signalSink ?? createSystemSignalSink()
    this.#pgid = Number.isInteger(options.pgid) ? options.pgid : null
    this.#token = typeof options.token === 'string' && options.token.length > 0 ? options.token : null
    this.#label = options.label ?? 'processes'
    this.#isMainChildExited = typeof options.isMainChildExited === 'function' ? options.isMainChildExited : null
    this.#mainPid = Number.isInteger(options.mainPid) ? options.mainPid : null
  }

  /** The process inspector this tracker uses. */
  get inspector() {
    return this.#inspector
  }

  /** The recorded main pid, or null. */
  get mainPid() {
    return this.#mainPid
  }

  /** Every recorded process instance, main first. */
  get records() {
    return [...this.#records.values()].sort((left, right) => (left.origin === 'child' ? -1 : right.origin === 'child' ? 1 : left.pid - right.pid))
  }

  /** Adopt a durable record (a lease entry) without trusting a bare pid. */
  adopt(record, origin = 'descendant') {
    if (record === null || record === undefined) return null
    const pid = record.pid
    if (!Number.isInteger(pid) || pid <= 0) return null
    const adopted = {
      pid,
      startTime: typeof record.startTime === 'string' ? record.startTime : null,
      instanceId: typeof record.instanceId === 'string' && record.instanceId.length > 0 ? record.instanceId : null,
      token: typeof record.token === 'string' && record.token.length > 0 ? record.token : this.#token,
      origin,
      proof: record.proof === 'lineage' ? 'lineage' : null,
    }
    this.#records.set(pid, adopted)
    return adopted
  }

  /** Adopt the durable main record (the persisted root). */
  adoptMain(record) {
    const adopted = this.adopt(record, 'main')
    if (adopted !== null) this.#mainPid = adopted.pid
    return adopted
  }

  /** Observe the spawned direct child and snapshot its identity. */
  observeChild(pid) {
    const identity = this.#inspector.readIdentity(pid)
    const record = {
      pid,
      startTime: identity.available === true && identity.alive === true ? identity.startTime : null,
      instanceId: identity.available === true && identity.alive === true && typeof identity.instanceId === 'string' && identity.instanceId.length > 0
        ? identity.instanceId
        : null,
      token: this.#token,
      origin: 'child',
      proof: null,
    }
    this.#records.set(pid, record)
    this.#mainPid = pid
    return record
  }

  /** Re-verify one recorded pid right now. */
  verify(pid) {
    const record = this.#records.get(pid)
    if (record === undefined) {
      return { status: UNKNOWN, record: null, reason: 'pid ' + String(pid) + ' has no ownership record' }
    }
    const ownedHandle = record.origin === 'child' && this.#isMainChildExited !== null
    if (ownedHandle && this.#isMainChildExited()) {
      return { status: EXITED, record, reason: null }
    }
    const identity = this.#inspector.readIdentity(pid)
    return this.#verifyWithIdentity(record, identity, ownedHandle)
  }

  /** Verify one record against an already observed identity. */
  #verifyWithIdentity(record, identity, ownedHandle) {
    if (identity.available === false) {
      return { status: UNVERIFIABLE, record, reason: identity.reason ?? 'the process could not be inspected' }
    }
    if (identity.alive !== true) return { status: EXITED, record, reason: null }
    if (ownedHandle) {
      // An unreaped ChildProcess handle reserves the pid, so the handle itself
      // proves the instance; the observed creation id still has to agree when
      // both sides carry one.
      if (record.startTime !== null && identity.startTime !== null && record.startTime !== identity.startTime) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(record.pid) + ' now names a different process instance (creation time changed)',
        }
      }
      if (record.instanceId !== null && identity.instanceId !== null && record.instanceId !== identity.instanceId) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(record.pid) + ' now names a different process instance (instance id changed)',
        }
      }
      return { status: VERIFIED, record, reason: null }
    }
    // Every record without a live handle re-proves its instance: a non-null
    // creation id captured at record time must equal the one the platform
    // reports now. Missing is unverifiable, different is unverified.
    if (record.startTime === null || identity.startTime === null) {
      return { status: UNVERIFIABLE, record, reason: 'no creation time proves pid ' + String(record.pid) }
    }
    if (record.startTime !== identity.startTime) {
      return {
        status: UNVERIFIED,
        record,
        reason: 'pid ' + String(record.pid) + ' now names a different process instance (creation time changed)',
      }
    }
    if (record.instanceId !== null) {
      // A recorded strong instance id (boot-scoped creation stamp) is the real
      // proof; the one-second lstart precision is only the legacy floor.
      if (identity.instanceId === null) {
        return { status: UNVERIFIABLE, record, reason: 'no strong instance id is observable for pid ' + String(record.pid) }
      }
      if (record.instanceId !== identity.instanceId) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(record.pid) + ' now names a different process instance (instance id changed)',
        }
      }
    }
    if (record.origin === 'descendant' && record.proof !== 'lineage') {
      // A descendant adopted from a schema < 3 lease is census material only:
      // it is reported while it lives and is never signal-authorized.
      return {
        status: UNKNOWN,
        record,
        reason: 'pid ' + String(record.pid) + ' is a legacy descendant record without lineage proof',
      }
    }
    if (record.origin === 'descendant' && record.instanceId === null) {
      // A lineage descendant is authorized by its recorded strong instance id
      // alone: the one-second creation time can collide across recycles, so
      // without it the record refuses even when the old start time matches.
      return {
        status: UNVERIFIED,
        record,
        reason: 'the lineage descendant ' + String(record.pid) + ' has no recorded strong instance id',
      }
    }
    // The durable root and a handle-less child always need a readable native
    // argv; a proven lineage does too.
    const argvRequired = record.origin === 'main' || record.origin === 'descendant' || record.token !== null
    if (argvRequired && identity.argv === null) {
      return { status: UNVERIFIABLE, record, reason: 'the native argv of pid ' + String(record.pid) + ' cannot be read' }
    }
    if (record.origin === 'main' || record.origin === 'child') {
      if (record.token === null) return { status: VERIFIED, record, reason: null }
      const argument = profileArgument(identity.argv)
      if (argument.known !== true || argument.value !== record.token) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(record.pid) + ' does not carry the exact --user-data-dir for this run',
        }
      }
      return { status: VERIFIED, record, reason: null }
    }
    // A lineage-proven descendant: helpers carry no --user-data-dir, which is
    // fine; a different flag refuses, an ambiguous argv cannot prove anything.
    const argument = profileArgument(identity.argv)
    if (argument.known !== true) {
      return {
        status: UNVERIFIED,
        record,
        reason: 'the argv of pid ' + String(record.pid) + ' carries an ambiguous --user-data-dir',
      }
    }
    if (argument.value !== null && argument.value !== record.token) {
      return {
        status: UNVERIFIED,
        record,
        reason: 'pid ' + String(record.pid) + ' carries a different --user-data-dir',
      }
    }
    return { status: VERIFIED, record, reason: null }
  }


  /** Probe one unrecorded group member against an already observed identity. */
  #probeMemberWithIdentity(pid, identity) {
    if (identity.available === false) {
      return { status: UNVERIFIABLE, reason: identity.reason ?? 'the process could not be inspected' }
    }
    if (identity.alive !== true) return { status: EXITED, reason: null }
    return {
      status: UNKNOWN,
      reason: 'pid ' + String(pid) + ' is in the owned process group but was never captured as an owned instance',
    }
  }

  /**
   * Evaluate many records/members with one batched identity query where the
   * platform supports it. This preserves the same decision logic as verify()
   * while avoiding one PowerShell process per pid on Windows.
   */
  #evaluateMany(pids) {
    const unique = [...new Set(pids.filter(pid => Number.isInteger(pid) && pid > 0))]
    const states = new Map()
    const needsIdentity = []
    for (const pid of unique) {
      const record = this.#records.get(pid)
      if (record !== undefined) {
        const ownedHandle = record.origin === 'child' && this.#isMainChildExited !== null
        if (ownedHandle && this.#isMainChildExited()) {
          states.set(pid, { status: EXITED, record, reason: null })
          continue
        }
      }
      needsIdentity.push(pid)
    }
    const identities = typeof this.#inspector.readIdentities === 'function'
      ? this.#inspector.readIdentities(needsIdentity)
      : new Map(needsIdentity.map(pid => [pid, this.#inspector.readIdentity(pid)]))
    for (const pid of needsIdentity) {
      const record = this.#records.get(pid)
      const identity = identities.get(pid) ?? { available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: 'the batched identity query returned no result for pid ' + String(pid) }
      if (record === undefined) states.set(pid, this.#probeMemberWithIdentity(pid, identity))
      else {
        const ownedHandle = record.origin === 'child' && this.#isMainChildExited !== null
        states.set(pid, this.#verifyWithIdentity(record, identity, ownedHandle))
      }
    }
    return states
  }

  /** Enumerate the owned process group, keeping "unavailable" distinct from empty. */
  listGroup() {
    if (this.#pgid === null) return { available: true, pids: [], reason: null }
    return this.#inspector.listGroup(this.#pgid)
  }

  /**
   * Re-verify every recorded process and the current group, then signal the
   * proven subset. Signals are always per-pid — deliberately never a group
   * signal — because group membership can change between the observation and
   * the kill. Never signals an unverified pid or an unknown group member, and
   * every pid is re-verified once more immediately before the syscall on both
   * the TERM and the KILL round.
   *
   * @param signal - SIGTERM or SIGKILL.
   * @returns the bounded escalation decision.
   */
  escalate(signal) {
    const decision = {
      signal,
      mode: 'none',
      groupSignalled: false,
      signalledPids: [],
      unknownPids: [],
      unverifiedPids: [],
      exitedPids: [],
      enumerationAvailable: true,
      enumerationReason: null,
      warnings: [],
      errors: [],
    }
    const group = this.listGroup()
    decision.enumerationAvailable = group.available
    decision.enumerationReason = group.reason ?? null
    if (group.available === false) {
      decision.warnings.push('[' + this.#label + '] process group ' + String(this.#pgid) + ' could not be enumerated (' + String(group.reason) + '); the remaining members cannot be proven')
    }
    const members = group.available ? group.pids : []
    const states = this.#evaluateMany([...members, ...this.#records.keys()])
    const verifiedPids = []
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) verifiedPids.push(pid)
      else if (result.status === EXITED) decision.exitedPids.push(pid)
      else if (result.status === UNKNOWN) decision.unknownPids.push(pid)
      else {
        pushUnverifiedReason(decision, this.#label, pid, result)
      }
    }
    const individually = group.available
      ? verifiedPids.filter(pid => members.includes(pid) || this.#records.has(pid))
      : verifiedPids
    const finalStates = this.#evaluateMany(individually)
    for (const pid of individually) {
      if (finalStates.get(pid)?.status !== VERIFIED) continue
      const result = this.#signalSink.sendPid(pid, signal)
      if (result.ok) decision.signalledPids.push(pid)
      else decision.errors.push('signal ' + signal + ' to pid ' + String(pid) + ' failed: ' + String(result.code))
    }
    if (decision.signalledPids.length > 0) {
      decision.mode = group.available && members.length > 0 ? 'known-pids-partial-group' : 'known-pids'
    }
    if (decision.unknownPids.length > 0) {
      decision.warnings.push('[' + this.#label + '] process group ' + String(this.#pgid) + ' holds unowned member(s) ' + decision.unknownPids.join(',') + '; they are reported but never signalled')
    }
    return decision
  }

  /**
   * Classify the current residue without signalling anything.
   * @returns enumeration availability plus verified/unverified/exited members.
   */
  audit() {
    const group = this.listGroup()
    const audit = {
      enumerationAvailable: group.available,
      enumerationReason: group.reason ?? null,
      groupPids: group.available ? group.pids : [],
      verifiedPids: [],
      unknownPids: [],
      unverifiedPids: [],
      exitedPids: [],
      mainStatus: UNKNOWN,
      mainAlive: false,
    }
    const states = this.#evaluateMany([...audit.groupPids, ...this.#records.keys()])
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) audit.verifiedPids.push(pid)
      else if (result.status === EXITED) audit.exitedPids.push(pid)
      else if (result.status === UNKNOWN) audit.unknownPids.push(pid)
      else audit.unverifiedPids.push(pid)
    }
    if (this.#mainPid !== null) {
      audit.mainStatus = auditMainStatus(states, this.#mainPid)
      audit.mainAlive = audit.mainStatus === VERIFIED || audit.mainStatus === UNVERIFIED || audit.mainStatus === UNVERIFIABLE
    }
    return audit
  }

  /**
   * Snapshot the process instances that prove their identity right now.
   *
   * This is also the only place live lineage is captured: a group member
   * becomes a proven descendant only while an already verified parent still
   * runs, when its CreationDate/CommandLine row can be read and its argv
   * carries no foreign `--user-data-dir`. Capture repeats until no progress so
   * deeper helpers are covered; known records are never overwritten.
   */
  snapshotVerified() {
    const group = this.listGroup()
    if (group.available === false) return []
    const pending = new Set(group.pids.filter(pid => !this.#records.has(pid)))
    let progress = true
    while (progress === true && pending.size > 0) {
      progress = false
      const pendingIdentities = process.platform === 'win32' && typeof this.#inspector.readIdentities === 'function'
        ? this.#inspector.readIdentities([...pending])
        : new Map()
      const parentStates = this.#evaluateMany([...this.#records.keys()])
      const candidates = [...pending].filter(pid => !pendingSnapshotRecorded(pending, this.#records, pid))
      for (const pid of candidates) {
        const before = pendingIdentities.get(pid) ?? this.#inspector.readIdentity(pid)
        if (before.available !== true || before.alive !== true
          || before.startTime === null || before.parentPid === null || before.argv === null
          || before.instanceId === null) continue
        const argument = profileArgument(before.argv)
        if (argument.known !== true || (argument.value !== null && argument.value !== this.#token)) continue
        if (!this.#records.has(before.parentPid)) continue
        if (parentStates.get(before.parentPid)?.status !== VERIFIED) continue
        // Windows already reads pid/parent/CreationDate/CommandLine as one
        // point-in-time Win32 row; repeating the same row read adds cost but no
        // additional stability proof. POSIX keeps the before/after bracket.
        const after = process.platform === 'win32' ? before : this.#inspector.readIdentity(pid)
        if (after.available !== true || after.alive !== true
          || after.startTime !== before.startTime || after.parentPid !== before.parentPid
          || after.instanceId !== before.instanceId) continue
        this.#records.set(pid, {
          pid,
          startTime: before.startTime,
          instanceId: before.instanceId,
          token: this.#token,
          origin: 'descendant',
          proof: 'lineage',
        })
        pending.delete(pid)
        progress = true
      }
    }
    const verified = []
    const states = this.#evaluateMany([...group.pids, ...this.#records.keys()])
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) verified.push(this.#records.get(pid))
    }
    return verified
  }
}

/**
 * Audit the listeners of one known historical port against one ownership set.
 *
 * A non-positive or missing port has nothing to audit. An unavailable
 * enumeration is never "released". A listening pid that verifies against the
 * recorded ownership is residual; every other listener is unrecognized and
 * stays unverified — it is reported, never signalled.
 */
function auditListener(inspector, ownership, port) {
  if (!Number.isInteger(port) || port <= 0) return { released: true, available: true, verifiedPids: [], unverifiedPids: [] }
  const listeners = inspector.listeningPids(port)
  if (!listeners.available) return { released: false, available: false, verifiedPids: [], unverifiedPids: [], reason: listeners.reason }
  const verifiedPids = listeners.pids.filter(pid => ownership.verify(pid).status === VERIFIED)
  const unverifiedPids = listeners.pids.filter(pid => !verifiedPids.includes(pid))
  return { released: listeners.pids.length === 0, available: true, verifiedPids, unverifiedPids }
}

/** The cleanup outcome implied by an inspection result set. */
export function outcomeForEvidence(options) {
  if (options.unexpected === true) return CleanupOutcome.CLEANUP_ERROR
  if (options.enumerationAvailable === false) return CleanupOutcome.UNVERIFIABLE
  if (options.unverifiedPids.length > 0) return CleanupOutcome.UNVERIFIABLE
  if (options.mainExited !== true) return CleanupOutcome.RESIDUAL
  if (options.groupPids.length > 0) return CleanupOutcome.RESIDUAL
  if (options.endpointReleased !== true) return CleanupOutcome.RESIDUAL
  if (options.timedOut === true) return CleanupOutcome.RESIDUAL
  if (options.removalFailed === true) return CleanupOutcome.CLEANUP_ERROR
  return CleanupOutcome.VERIFIED_CLEAN
}

/** Escape one literal string for use inside a pgrep ERE pattern. */
export function escapeForPgrep(value) {
  let escaped = ''
  for (const character of String(value)) {
    if (REGEXP_SPECIALS.includes(character)) escaped += '\\'
    escaped += character
  }
  return escaped
}

/** Whether a pid currently exists (EPERM still means alive). */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/**
 * Enumerate one process group with an explicit availability result.
 *
 * @param pgid - process group id.
 * @returns {{available: boolean, pids: number[], reason: string | null}} an
 *   unavailable enumeration is never reported as an empty group.
 */
export function listProcessGroup(pgid) {
  return createSystemProcessInspector().listGroup(pgid)
}

/**
 * Legacy pid-only process group view.
 *
 * Lossy by construction: an enumeration failure and an empty group both return
 * [] so old callers keep working. New cleanup code must use listProcessGroup()
 * and the ProcessOwnership tracker, which distinguish the two.
 *
 * @param pgid - process group id.
 * @returns the pids of the group, or [] when empty or unavailable.
 */
export function pidsInGroup(pgid) {
  return listProcessGroup(pgid).pids
}

/**
 * Legacy command-line token match.
 *
 * Lossy by construction: an enumeration failure and no match both return [].
 * New code must use ProcessOwnership, which treats an unavailable enumeration
 * as UNVERIFIABLE.
 *
 * @param token - literal run marker.
 * @returns every matching pid with its command line.
 */
export function pidsMatchingToken(token) {
  return createSystemProcessInspector().listMatching(token).matches
}


/**
 * Reserve one free loopback TCP port.
 * @returns the port number.
 */
export async function freeTcpPort() {
  return await new Promise((resolvePort, rejectPort) => {
    const server = createServer()
    server.once('error', rejectPort)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = serverPortOf(address)
      server.close(() => resolvePort(port))
    })
  })
}

/**
 * Whether one loopback TCP port currently accepts connections.
 * @param port - TCP port.
 * @param timeoutMs - bounded connect timeout.
 * @returns true when something is listening.
 */
export async function isPortListening(port, timeoutMs = 300) {
  if (!Number.isInteger(port) || port <= 0) return false
  return await new Promise(resolveListening => {
    let settled = false
    const socket = connectTcp({ port, host: '127.0.0.1' })
    const finish = (listening) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolveListening(listening)
    }
    socket.setTimeout(Math.max(50, timeoutMs), () => finish(true))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

/**
 * Wait until one loopback TCP port refuses connections.
 * @param port - TCP port.
 * @param timeoutMs - bounded wait.
 * @returns whether the port was released.
 */
export async function waitForPortReleased(port, timeoutMs = 3000) {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  while (true) {
    if (!await isPortListening(port, 200)) return true
    if (Date.now() >= deadline) return false
    await sleep(50)
  }
}

/** Parse the two DevToolsActivePort lines. @internal */
export function parseDevToolsActivePortParts(portLine, wsLine, raw) {
  const port = Number((portLine ?? '').trim())
  const browserWsPath = (wsLine ?? '').trim()
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
  if (!browserWsPath.startsWith('/devtools/browser/')) return null
  return { port, browserWsPath, raw }
}

/** Read and parse DevToolsActivePort; returns null when missing or malformed. */
export function readDevToolsActivePort(profileDir) {
  const file = join(profileDir, 'DevToolsActivePort')
  if (!existsSync(file)) return null
  try {
    const raw = readFileSync(file, 'utf8')
    const [portLine, wsLine] = raw.split('\n')
    return parseDevToolsActivePortParts(portLine, wsLine, raw)
  } catch {
    return null
  }
}

/** Fetch JSON with a bounded timeout; returns null on any network failure. */
async function fetchJson(url, timeoutMs) {
  if (typeof fetch !== 'function') return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

/** Extract the path component of one WebSocket URL, tolerating malformed input. */
function webSocketPath(url) {
  try {
    return new URL(String(url)).pathname
  } catch {
    return null
  }
}

/** Generate a unique, path-safe Run ID. */
export function newRunId(label = 'browser') {
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 32) || 'browser'
  return safeLabel + '-' + Date.now().toString(36) + '-' + String(process.pid) + '-' + randomBytes(4).toString('hex')
}

/** Default registry root. */
function defaultRegistryRoot() {
  return process.env[REGISTRY_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-runs')
}

/** Default Chrome profile root. */
function defaultChromeRoot() {
  return process.env[CHROME_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-chrome')
}

/** Build the Chrome argument list for one managed profile. */
function buildChromeArgs(profileDir) {
  return [
    // The legacy headless implementation is the stable one inside a nested
    // macOS sandbox; the new headless browser process aborts its page target.
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-crash-reporter',
    '--remote-allow-origins=*',
    '--disable-extensions',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    'about:blank',
  ]
}

/** Default launcher descriptor (the real installed Chrome). */
export function defaultChromeLauncher() {
  return { command: process.env.CHROME_PATH ?? DEFAULT_CHROME_PATH, args: [] }
}

/** Write one JSON file atomically. */
function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
  renameSync(temporary, file)
}

/** Read one JSON file, returning null when missing or malformed. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * Verify that the DevTools endpoint belongs to the expected Chrome process.
 *
 * The ownership token is the browser WebSocket path Chrome wrote into this
 * profile's DevToolsActivePort: /json/version must serve exactly that path, the
 * listening socket must belong to a pid in the expected group when lsof is
 * available, and the spawned pid's command line must carry this profile
 * directory. A reachable /json/list alone never proves ownership.
 *
 * @param options - profile directory, port, expected WebSocket path and pids.
 * @returns the verification result with a bounded reason.
 */
export async function verifyDevToolsOwnership(options) {
  const warnings = []
  const deadline = Date.now() + (options.timeoutMs ?? 10000)
  let version = null
  while (Date.now() < deadline) {
    version = await fetchJson(options.endpoint + '/json/version', 1500)
    if (version !== null) break
    await sleep(100)
  }
  if (version === null) return { ok: false, reason: 'the endpoint did not answer /json/version', warnings }
  const servedPath = webSocketPath(version.webSocketDebuggerUrl)
  const servedPort = webSocketPort(version.webSocketDebuggerUrl)
  if (servedPath === null) return { ok: false, reason: 'the endpoint returned no usable webSocketDebuggerUrl', warnings, version }
  if (options.browserWsPath !== undefined && servedPath !== options.browserWsPath) {
    return {
      ok: false,
      reason: 'the endpoint serves WebSocket path ' + servedPath + ' but this profile wrote ' + options.browserWsPath,
      warnings,
      version,
    }
  }
  if (typeof options.port === 'number' && servedPort !== options.port) {
    return { ok: false, reason: 'the endpoint WebSocket URL does not carry the expected port ' + String(options.port), warnings, version }
  }
  const inspector = options.processInspector ?? createSystemProcessInspector()
  const listeners = inspector.listeningPids(options.port)
  // The expected listeners are the recorded pids of this run, never the
  // currently enumerated group membership: a foreign member that joined after
  // the observation must fail the check, not enter it.
  const expected = Array.isArray(options.expectedPids) && options.expectedPids.length > 0
    ? options.expectedPids
    : (typeof options.expectedPid === 'number' ? [options.expectedPid] : [])
  let expectedListening = false
  if (listeners.available === false) {
    warnings.push('lsof is unavailable (' + String(listeners.reason) + '); endpoint ownership rests on the DevToolsActivePort token')
  } else if (listeners.pids.length === 0) {
    warnings.push('lsof reported no listener for the verified DevTools port (race tolerated)')
  } else {
    const foreign = listeners.pids.filter(pid => !expected.includes(pid))
    if (foreign.length > 0) {
      return {
        ok: false,
        reason: 'the listening socket on port ' + String(options.port) + ' belongs to pid(s) ' + foreign.join(',') + ' outside this run',
        warnings,
        version,
      }
    }
    expectedListening = listeners.pids.some(pid => expected.includes(pid))
  }
  if (typeof options.profileDir === 'string' && options.profileDir.length > 0 && typeof options.expectedPid === 'number') {
    const identity = inspector.readIdentity(options.expectedPid)
    const argument = identity.alive === true && Array.isArray(identity.argv) ? profileArgument(identity.argv) : null
    if (argument !== null && argument.known === true) {
      if (argument.value !== options.profileDir) {
        return {
          ok: false,
          reason: 'the spawned pid ' + String(options.expectedPid) + ' does not carry the exact --user-data-dir=' + options.profileDir,
          warnings,
          version,
        }
      }
    } else if (expectedListening) {
      // An unreadable or ambiguous argv can only fall back for readiness on an
      // already verified socket path plus the expected listener — never for
      // escalation or removal decisions.
      warnings.push('the native argv of pid ' + String(options.expectedPid) + ' is unreadable; launch readiness rests on the verified socket path and the expected listener')
    } else {
      return {
        ok: false,
        reason: 'the spawned pid ' + String(options.expectedPid) + ' cannot prove --user-data-dir=' + options.profileDir + ' (its native argv is unreadable and no expected listener is on the port)',
        warnings,
        version,
      }
    }
  }
  return { ok: true, reason: null, warnings, version }
}

/** Port component of one WebSocket URL, or null. */
function webSocketPort(url) {
  try {
    const parsed = new URL(String(url))
    return parsed.port === '' ? null : Number(parsed.port)
  } catch {
    return null
  }
}

/** Wait until the DevTools HTTP endpoint of one browser exposes a page target. */
export async function waitForPageTarget(endpoint, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000
  const isAborted = options.isAborted ?? (() => false)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (isAborted()) throw new Error('the browser exited before a page target appeared at ' + endpoint)
    const list = await fetchJson(endpoint + '/json/list', 1500)
    if (Array.isArray(list)) {
      const page = list.find(target => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
      if (page !== undefined) return page
    }
    await sleep(150)
  }
  throw new Error('timed out waiting for the Chrome DevTools page target at ' + endpoint)
}

/**
 * One browser endpoint: ownership record, endpoint verification and CDP page
 * sessions. ManagedBrowser owns the OS process; AttachedBrowser is a driver's
 * view of a browser the parent runner owns.
 */
class BrowserEndpoint {
  #sessions = new Set()

  /** @param state - endpoint identity and ownership fields. */
  constructor(state) {
    this.label = state.label
    this.runId = state.runId
    this.port = state.port
    this.endpoint = state.endpoint
    this.profileDir = state.profileDir
    this.browserWsPath = state.browserWsPath
    this.pid = state.pid
    this.pgid = state.pgid ?? state.pid
    this.owned = state.owned === true
    this.leasePath = state.leasePath ?? null
    this.browserInfo = state.browserInfo ?? null
    this.ownerPidForVerification = state.ownerPidForVerification ?? null
    this.closed = false
  }

  /** Verify that the endpoint still serves this run's browser. */
  async verifyOwnership(options = {}) {
    return await verifyDevToolsOwnership({
      endpoint: this.endpoint,
      port: this.port,
      browserWsPath: this.browserWsPath,
      profileDir: this.profileDir,
      expectedPid: this.ownerPidForVerification ?? this.pid,
      expectedPgid: this.pgid,
      timeoutMs: options.timeoutMs ?? 10000,
    })
  }

  /**
   * Open one CDP page session on this endpoint.
   * @param options - page target and socket timeouts.
   * @returns the connected session.
   */
  async connectPage(options = {}) {
    if (this.closed) throw new Error('browser endpoint ' + this.label + ' is already disposed')
    const verification = await this.verifyOwnership({ timeoutMs: options.ownershipTimeoutMs ?? 10000 })
    if (!verification.ok) throw new BrowserLaunchError('refusing to use an unverified CDP endpoint for ' + this.label + ': ' + verification.reason, { verification })
    const target = await waitForPageTarget(this.endpoint, {
      timeoutMs: options.timeoutMs ?? 20000,
      isAborted: options.isAborted ?? (() => this.closed),
    })
    const session = await CdpSession.connect(target, { timeoutMs: options.connectTimeoutMs ?? 10000 })
    this.#sessions.add(session)
    return session
  }

  /** Close every CDP session this endpoint handed out. */
  releaseSessions(reason) {
    for (const session of this.#sessions) {
      try { session.close(reason) } catch { /* a session close never throws */ }
    }
    this.#sessions.clear()
  }

  /** Number of CDP sessions still tracked (diagnostics). */
  get sessionCount() {
    return this.#sessions.size
  }

  /** Fetch /json/version for the endpoint; null when it no longer answers. */
  async fetchVersion(timeoutMs = 1500) {
    return await fetchJson(this.endpoint + '/json/version', timeoutMs)
  }
}

/** A browser owned by this process. */
export class ManagedBrowser extends BrowserEndpoint {
  #stdout = new BoundedTail()
  #stderr = new BoundedTail()
  #exitInfo = null
  #spawnError = null
  #exitPromise
  #resolveExit = null
  #disposePromise = null
  #disposing = false
  #ownership
  #inspector
  #signalSink
  #report = null
  #warningsAtLaunch = []
  #ownerStartedAt

  /** @param state - launch state produced by launchManagedBrowser. */
  constructor(state) {
    super(state)
    this.owned = true
    this.leasePath = state.leasePath ?? null
    this.chromeLauncher = state.chromeLauncher
    this.cleanupTimeoutMs = state.cleanupTimeoutMs
    this.gracefulTimeoutMs = state.gracefulTimeoutMs
    this.termTimeoutMs = state.termTimeoutMs
    this.killTimeoutMs = state.killTimeoutMs
    this.verifyTimeoutMs = state.verifyTimeoutMs
    this.rootRunId = state.rootRunId
    this.rootRunDir = state.rootRunDir
    this.ownerPid = state.ownerPid
    this.child = state.child
    this.pid = state.child.pid
    this.pgid = this.pid
    this.spawned = this.pid !== undefined
    this.leaseWritten = false
    this.ownsRunDir = state.ownsRunDir === true
    this.#ownerStartedAt = state.ownerStartedAt ?? new Date().toISOString()
    this.#inspector = state.processInspector ?? createSystemProcessInspector()
    this.#signalSink = state.signalSink ?? createSystemSignalSink()
    this.#ownership = new ProcessOwnership({
      inspector: this.#inspector,
      signalSink: this.#signalSink,
      pgid: this.pgid,
      token: this.profileDir,
      label: this.label,
      isMainChildExited: () => this.hasExited(),
    })
    this.#exitPromise = new Promise(resolve => { this.#resolveExit = resolve })
    const child = state.child
    child.stdout?.on('data', chunk => this.#stdout.push(chunk))
    child.stderr?.on('data', chunk => this.#stderr.push(chunk))
    child.once('exit', (code, signal) => {
      this.#exitInfo = { code, signal }
      this.#resolveExit()
    })
    child.once('error', (error) => {
      this.#spawnError = error
      this.#resolveExit()
    })
    if (this.pid !== undefined) this.#ownership.observeChild(this.pid)
  }

  /** Release the Chrome process, its process group, CDP endpoint and profile. */
  async dispose(options = {}) {
    if (this.#disposePromise !== null) return await this.#disposePromise
    this.#disposePromise = this.#disposeInternal(options)
    return await this.#disposePromise
  }

  /** Final cleanup report, or null before disposal. */
  get report() { return this.#report }

  /** Whether disposal has started. */
  get disposing() { return this.#disposing }

  /** The process inspector this browser uses. */
  get processInspector() { return this.#inspector }

  /** Every re-verifiable process record this browser currently holds. */
  get processRecords() { return this.#ownership.records }

  /** Bounded captured stdout tail. */
  stdoutTail(limit = 2048) { return this.#stdout.tail(limit) }

  /** Bounded captured stderr tail. */
  stderrTail(limit = 2048) { return this.#stderr.tail(limit) }

  /** Env vars a driver child needs to attach to this browser. */
  envForChild(extra = {}) {
    return {
      ...extra,
      [ENDPOINT_ENV]: this.endpoint,
      [LEASE_ENV]: this.leasePath,
      [BROWSER_RUN_ID_ENV]: this.runId,
    }
  }

  /**
   * The durable ownership record for the current state.
   *
   * A lease is the minimal proof a later reaper needs: the Run ID, the profile
   * directory (the run marker), the recorded process instances with the identity
   * observed when they were taken, and the process group. A bare pid is never
   * the only ownership fact.
   */
  #leaseFields() {
    const records = this.#ownership.records
    const main = records.find(record => record.origin === 'child') ?? null
    return {
      schemaVersion: LEASE_SCHEMA_VERSION,
      runId: this.runId,
      label: this.label,
      rootRunId: this.rootRunId,
      rootRunDir: this.rootRunDir,
      ownerPid: this.ownerPid,
      ownerStartedAt: this.#ownerStartedAt,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port > 0 ? this.port : null,
      endpoint: this.endpoint === '' ? null : this.endpoint,
      profileDir: this.profileDir,
      browserWsPath: this.browserWsPath === '' ? null : this.browserWsPath,
      chromeCommand: this.chromeLauncher?.command ?? null,
      mainProcess: main,
      processes: records,
      knownPids: records.map(record => record.pid),
    }
  }

  /**
   * Persist one lease state atomically.
   *
   * @param state - launching, spawned or ready.
   * @param extra - additional lease fields (port, endpoint, browser path).
   * @returns whether the lease was written.
   * @throws when the lease cannot be written: a launch without durable
   *   ownership is not a launch this runner can recover.
   */
  persistLeaseState(state, extra = {}) {
    if (this.leasePath === null) return false
    const record = { ...this.#leaseFields(), ...extra, state, updatedAt: new Date().toISOString() }
    writeJsonAtomic(this.leasePath, record)
    this.leaseWritten = true
    return true
  }

  /** Snapshot the process instances that prove their identity right now. */
  snapshotOwnedProcesses() {
    return this.#ownership.snapshotVerified()
  }

  /** Rewrite the lease with the newest recorded instances (state preserved). */
  #refreshLeaseRecords() {
    if (this.leasePath === null || this.leaseWritten !== true) return
    try {
      const existing = readJson(this.leasePath)
      if (existing === null || typeof existing !== 'object') return
      this.persistLeaseState(typeof existing.state === 'string' ? existing.state : 'ready')
    } catch {
      // The final preserved lease still carries the audit trail.
    }
  }

  /** Begin the launch flow: record the durable intent, spawn Chrome, prove the endpoint. */
  static async launch(options = {}) {
    const label = options.label ?? 'browser'
    const runId = options.runId ?? newRunId(label)
    const chromeLauncher = options.chromeLauncher ?? defaultChromeLauncher()
    const rootRunId = options.rootRunId ?? runId
    const rootRunDir = options.rootRunDir ?? defaultStandaloneRunDir(runId, options.registryRoot)
    const ownerPid = options.ownerPid ?? process.pid
    const cleanupTimeoutMs = options.cleanupTimeoutMs ?? 30000
    const startupTimeoutMs = options.startupTimeoutMs ?? 30000
    const profileDir = options.profileDir ?? join(options.chromeRoot ?? defaultChromeRoot(), runId)
    const registryRoot = registryRootOf(options)
    const processInspector = options.processInspector ?? createSystemProcessInspector()
    const signalSink = options.signalSink ?? createSystemSignalSink()
    mkdirSync(rootRunDir, { recursive: true })
    writeJsonAtomic(join(rootRunDir, 'run.json'), {
      schemaVersion: 1,
      runId: rootRunId,
      ownerPid,
      label,
      startedAt: new Date().toISOString(),
    })

    assertProfileReusable(profileDir, { registryRoot })
    mkdirSync(profileDir, { recursive: true })
    writeJsonAtomic(join(profileDir, OWNER_MARKER), {
      schemaVersion: 1,
      runId,
      rootRunId,
      ownerPid,
      label,
      createdAt: new Date().toISOString(),
    })

    const leasePath = join(rootRunDir, sanitizeFileLabel(label) + '-' + runId + LEASE_SUFFIX)
    const ownerStartedAt = new Date().toISOString()
    // Durable launch intent BEFORE the spawn: a Runner SIGKILL between the spawn
    // and the identity registration leaves this intent behind and a reaper then
    // reports UNVERIFIABLE instead of guessing. The unrecoverable window is the
    // syscall gap between spawn() returning in memory and the 'spawned' update
    // below; nothing durable can name that pid during the gap.
    writeJsonAtomic(leasePath, {
      schemaVersion: LEASE_SCHEMA_VERSION,
      state: 'launching',
      runId,
      label,
      rootRunId,
      rootRunDir,
      ownerPid,
      ownerStartedAt,
      pid: null,
      pgid: null,
      port: null,
      endpoint: null,
      profileDir,
      browserWsPath: null,
      chromeCommand: leaseChromeCommand(chromeLauncher),
      mainProcess: null,
      processes: [],
      knownPids: [],
      createdAt: ownerStartedAt,
      updatedAt: ownerStartedAt,
    })

    const args = [...buildChromeArgs(profileDir), ...(options.extraChromeArgs ?? [])]
    let child
    try {
      child = spawn(chromeLauncher.command, [...(chromeLauncher.args ?? []), ...args], {
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...(options.env ?? {}) },
      })
    } catch (error) {
      removeLaunchMaterial(leasePath, profileDir)
      if (options.rootRunDir === undefined) {
        try { rmSync(rootRunDir, { recursive: true, force: true }) } catch { /* the launch error is the report */ }
      }
      throw new BrowserLaunchError('Chrome could not be spawned: ' + errorText(error), { cause: error, label })
    }

    const browser = new ManagedBrowser({
      label,
      runId,
      rootRunId,
      rootRunDir,
      ownerPid,
      ownerStartedAt,
      chromeLauncher,
      cleanupTimeoutMs,
      gracefulTimeoutMs: options.gracefulTimeoutMs ?? 5000,
      termTimeoutMs: options.termTimeoutMs ?? 3000,
      killTimeoutMs: options.killTimeoutMs ?? 3000,
      verifyTimeoutMs: options.verifyTimeoutMs ?? 5000,
      profileDir,
      leasePath,
      child,
      ownsRunDir: options.rootRunDir === undefined,
      port: 0,
      endpoint: '',
      browserWsPath: '',
      pid: child.pid,
      processInspector,
      signalSink,
    })

    try {
      // Register the real process instance as soon as the ChildProcess exists;
      // the intent above only names the profile, this update names the process.
      browser.persistLeaseState('spawned')
      const discovered = await discoverDevToolsPort(browser, startupTimeoutMs)
      browser.port = discovered.port
      browser.endpoint = 'http://127.0.0.1:' + String(discovered.port)
      browser.browserWsPath = discovered.browserWsPath
      const verification = await verifyDevToolsOwnership({
        endpoint: browser.endpoint,
        port: browser.port,
        browserWsPath: browser.browserWsPath,
        profileDir,
        expectedPid: browser.pid,
        expectedPgid: browser.pgid,
        timeoutMs: Math.min(10000, Math.max(1000, startupTimeoutMs)),
        processInspector,
      })
      if (!verification.ok) {
        // A Chrome that exits while the endpoint is being verified stops carrying
        // its command line (an unreaped zombie has none), so the ownership check
        // can only see a vanished pid. Give the exit a bounded moment to surface
        // before classifying the failure as an ownership problem.
        if (browser.hasExited() || await browser.waitForExit(500)) {
          const exitInfo = browser.exitInfo
          throw new BrowserLaunchError('Chrome exited before the managed endpoint could be verified (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
        }
        throw new BrowserLaunchError('the managed Chrome endpoint failed ownership verification: ' + verification.reason, { verification })
      }
      for (const warning of verification.warnings) browser.#warningsAtLaunch.push(warning)
      browser.browserInfo = verification.version
      browser.persistLeaseState('ready', {
        port: browser.port,
        endpoint: browser.endpoint,
        browserWsPath: browser.browserWsPath,
        processes: browser.snapshotOwnedProcesses(),
      })
      // The endpoint can disappear between the ownership verification and the
      // lease write. A launch only succeeds for a browser whose endpoint is still
      // answering; otherwise the exit must surface here, with cleanup attached,
      // instead of later as an unexplained CDP failure.
      if (browser.hasExited() || await browser.fetchVersion(1000) === null) {
        const exitInfo = browser.exitInfo
        throw new BrowserLaunchError('Chrome exited before the managed endpoint was ready (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
      }
      browser.leaseWritten = true
      return browser
    } catch (error) {
      const report = await browser.dispose({ launchFailed: true })
      if (report.outcome === CleanupOutcome.VERIFIED_CLEAN && browser.pid === undefined && options.rootRunDir === undefined) {
        try { rmSync(rootRunDir, { recursive: true, force: true }) } catch { /* the launch error is the report */ }
      }
      if (error instanceof BrowserLaunchError) {
        error.details.report = report
        error.details.outcome = report.outcome
        error.details.diagnostics = { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() }
        throw error
      }
      throw new BrowserLaunchError(launchFailureMessage(label, error), {
        cause: error,
        report,
        outcome: report.outcome,
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
  }

  /** Whether the main Chrome process has exited. */
  hasExited() {
    return this.#exitInfo !== null || this.#spawnError !== null || this.pid === undefined
  }

  /** Wait for the main process to exit, up to a timeout. */
  async waitForExit(timeoutMs) {
    if (this.hasExited()) return true
    await Promise.race([this.#exitPromise, sleep(Math.max(0, timeoutMs))])
    return this.hasExited()
  }

  /** The final exit status of the main process, if known. */
  get exitInfo() { return this.#exitInfo }

  /** The spawn error, if the process never started. */
  get spawnError() { return this.#spawnError }

  /** Try the browser-level CDP Browser.close; returns whether the command was sent. */
  async #requestBrowserClose(timeoutMs) {
    const version = await this.fetchVersion(Math.min(1500, Math.max(200, timeoutMs)))
    if (version === null) return { sent: false, reason: 'the endpoint does not answer /json/version' }
    const servedPath = webSocketPath(version.webSocketDebuggerUrl)
    if (servedPath !== this.browserWsPath) return { sent: false, reason: 'the endpoint serves a different browser WebSocket path' }
    let session
    try {
      session = await CdpSession.connect({ webSocketDebuggerUrl: version.webSocketDebuggerUrl }, { timeoutMs: Math.max(500, Math.min(3000, timeoutMs)) })
    } catch (error) {
      return { sent: false, reason: cdpConnectFailureReason(error) }
    }
    const sent = session.send('Browser.close', {}, { timeoutMs: 2000 }).then(() => 'acknowledged', () => 'socket-closed')
    await Promise.race([sent, sleep(Math.max(150, Math.min(1000, timeoutMs)))])
    session.close('Browser.close was sent')
    return { sent: true, reason: null }
  }

  /**
   * Re-verify the owned process instances and signal the proven subset.
   *
   * The ownership tracker re-reads every identity immediately before the signal;
   * a record whose instance changed, an unknown group member or an unavailable
   * enumeration is reported and never signalled.
   *
   * @returns the escalation decision.
   */
  #signalOwnedProcesses(signal, report) {
    const decision = signalDecisionFor(signal, this.pid, () => this.#ownership.escalate(signal))
    report.enumerationAvailable = decision.enumerationAvailable
    for (const warning of decision.warnings) if (!report.warnings.includes(warning)) report.warnings.push(warning)
    for (const error of decision.errors) report.errors.push(error)
    for (const pid of decision.unverifiedPids) addUniquePid(report.unverifiedPids, pid)
    for (const pid of decision.unknownPids) addUniquePid(report.unknownPids, pid)
    report.attempts.push(attemptForDecision(decision, this.pgid))
    return decision
  }

  /**
   * Joint proof that the owned endpoint is released.
   *
   * Every observation audits the listeners of the recorded port AND the
   * original CDP WebSocket path independently: the endpoint is clean only
   * when the listener set is proven empty and the original path no longer
   * answers; a different browser serving the port alone never proves release.
   * A listener still verified as owned — or the owned WebSocket path still
   * answering — is residual even while another observation says nothing; an
   * unrecognized listener is unverifiable and is never signalled.
   */
  async #verifyEndpointReleased(budgetMs, report) {
    // The recorded port is audited even when the endpoint URL was never
    // established: a listener on it cannot be waved through.
    const recorded = recordedDevToolsPort(this.port, this.profileDir, readDevToolsActivePort)
    const port = this.port > 0 ? this.port : (recorded !== null ? recorded.port : 0)
    const deadline = Date.now() + Math.max(0, budgetMs)
    while (true) {
      const version = this.endpoint === '' ? null : await this.fetchVersion(1200)
      const listener = auditListener(this.#inspector, this.#ownership, port)
      const servedPath = version === null ? null : webSocketPath(version.webSocketDebuggerUrl)
      const endpointHeld = servedPath !== null && servedPath === this.browserWsPath
      const clean = listener.available === true && listener.released === true && endpointHeld !== true
      if (clean === true) return true
      if (Date.now() >= deadline) {
        // Positive residual evidence outranks enumeration gaps: a listener
        // still proven owned or the owned path still answering is residual.
        return endpointReleaseFailure(report, port, listener, servedPath, endpointHeld)
      }
      await sleep(150)
    }
  }

  /** Keep the minimal ownership proof and the diagnostic for a later re-verified reap. */
  #preserveOwnershipEvidence(report, outcome) {
    const state = outcome === CleanupOutcome.UNVERIFIABLE
      ? 'unverifiable'
      : outcome === CleanupOutcome.CLEANUP_ERROR
        ? 'cleanup-error'
        : 'residual'
    try {
      if (this.leasePath !== null) {
        const existing = readJson(this.leasePath)
        const base = existing !== null && typeof existing === 'object' ? existing : {}
        writeJsonAtomic(this.leasePath, {
          ...base,
          ...this.#leaseFields(),
          state,
          processes: this.#ownership.records,
          cleanup: {
            outcome,
            at: new Date().toISOString(),
            enumerationAvailable: report.enumerationAvailable,
            residualPids: report.residualPids,
            unverifiedPids: report.unverifiedPids,
            attempts: report.attempts,
            warnings: report.warnings,
            errors: report.errors,
            diagnostics: {
              stdoutTail: this.#stdout.tail(4000),
              stderrTail: this.#stderr.tail(4000),
            },
          },
          updatedAt: new Date().toISOString(),
        })
      }
      report.preserved = {
        leasePath: this.leasePath,
        profileDir: this.profileDir,
        runDir: this.ownsRunDir ? this.rootRunDir : null,
      }
      report.remaining = {
        pids: report.residualPids,
        unverifiedPids: report.unverifiedPids,
        endpointOwned: report.endpointReleased === false,
        profileDir: existsSync(this.profileDir),
        leasePath: this.leasePath !== null && existsSync(this.leasePath),
      }
      report.pending = {
        state,
        leasePath: this.leasePath,
        reap: 'node scripts/e2e/reap-browsers.mjs --root <registryRoot> --max-age-ms 0',
      }
    } catch (error) {
      report.errors.push('the ownership evidence could not be preserved: ' + errorText(error))
    }
  }

  /** The actual bounded disposal pipeline. */
  async #disposeInternal(options) {
    this.#disposing = true
    const startedAt = Date.now()
    const deadline = startedAt + (options.cleanupTimeoutMs ?? this.cleanupTimeoutMs)
    const report = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.rootRunId,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port || null,
      endpoint: this.endpoint || null,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: this.spawned,
      owned: true,
      outcome: null,
      strategy: null,
      attempts: [],
      warnings: [...this.#warningsAtLaunch],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      enumerationAvailable: true,
      processGroupEmpty: false,
      residualPids: [],
      unverifiedPids: [],
      unknownPids: [],
      endpointReleased: false,
      profileRemoved: false,
      leaseRemoved: false,
      timedOut: false,
      preserved: null,
      remaining: null,
      pending: null,
      durationMs: 0,
      diagnostics: null,
      ok: false,
    }
    const remaining = () => Math.max(0, deadline - Date.now())
    let unexpected = null
    try {
      this.releaseSessions('the owned browser is being disposed')
      if (this.spawnError !== null) {
        report.strategy = 'launch-failed'
        report.processGroupEmpty = true
      } else if (this.pid !== undefined) {
        if (this.hasExited()) {
          report.strategy = 'already-exited'
        } else {
          // Capture live launch lineage once before the graceful close so a
          // mid-dispose loss leaves the newest proof on disk; escalation
          // itself never captures new records.
          this.#ownership.snapshotVerified()
          this.#refreshLeaseRecords()
          const close = await this.#requestBrowserClose(Math.min(2500, Math.max(500, remaining())))
          if (close.sent) {
            report.attempts.push({ step: 'browser-close' })
            const closed = await this.waitForExit(Math.min(this.gracefulTimeoutMs, remaining()))
            if (closed) report.strategy = 'browser-close'
          } else {
            report.attempts.push({ step: 'browser-close-unavailable', reason: close.reason })
          }
        }
        if (!this.hasExited() && remaining() > 0) {
          this.#signalOwnedProcesses('SIGTERM', report)
          await this.waitForExit(Math.min(this.termTimeoutMs, remaining()))
          if (this.hasExited()) report.strategy = 'sigterm'
        }
        if (!this.hasExited()) {
          this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(this.killTimeoutMs, remaining()))
          report.strategy = 'sigkill'
        }
        if (!this.hasExited() && remaining() <= 0) {
          report.timedOut = true
          report.errors.push('cleanup exceeded its ' + String(options.cleanupTimeoutMs ?? this.cleanupTimeoutMs) + 'ms budget before the main process exited')
        }
        // Residual escalation. An enumerated member is never added to the owned
        // set before its identity is verified: unknown members are reported and
        // left alone, recorded instances that still verify are signalled even
        // outside the recorded group, and an unavailable enumeration stops the
        // loop as UNVERIFIABLE instead of spinning.
        for (let round = 0; round < 4 && remaining() > 0; round += 1) {
          const audit = this.#ownership.audit()
          report.enumerationAvailable = audit.enumerationAvailable
          if (audit.enumerationAvailable === false) {
            report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' could not be enumerated (' + String(audit.enumerationReason) + '); residue cannot be confirmed')
            break
          }
          if (audit.groupPids.length === 0 && audit.verifiedPids.length === 0) break
          const decision = this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(500, remaining()))
          if (decision.signalledPids.length === 0) {
            report.errors.push('cleanup verification failed: pid(s) ' + [...new Set([...audit.groupPids, ...audit.verifiedPids])].join(',') + ' cannot be re-proven')
            break
          }
        }
        const audit = this.#ownership.audit()
        report.enumerationAvailable = audit.enumerationAvailable
        // An empty process group alone is never the clean proof: recorded
        // instances that still verify outside it count as residue too.
        report.residualPids = [...new Set([...audit.groupPids, ...audit.verifiedPids])]
        // Registered members classifiable only as unknown (a census-only
        // legacy descendant outside its group) cannot prove the absence of
        // residue either; they join the unverified set instead of vanishing.
        // An unrecorded group member already counts as residue via groupPids.
        report.unverifiedPids = [...new Set([...audit.unverifiedPids,
          ...audit.unknownPids.filter(pid => this.#ownership.records.some(record => record.pid === pid))])]
        for (const pid of audit.unknownPids) addUniquePid(report.unknownPids, pid)
        report.processGroupEmpty = audit.enumerationAvailable && audit.groupPids.length === 0
        if (audit.enumerationAvailable === false) {
          report.errors.push('cleanup verification failed: the owned process group could not be enumerated; zero residue cannot be proven')
        } else if (audit.groupPids.length > 0) {
          report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' still holds pid(s) ' + audit.groupPids.join(','))
        }
        if (audit.groupPids.length === 0 && audit.verifiedPids.length > 0) {
          report.errors.push('cleanup verification failed: recorded owned pid(s) ' + audit.verifiedPids.join(',') + ' escaped the process group and are still alive')
        }
        if (audit.unverifiedPids.length > 0) {
          report.errors.push('cleanup verification failed: ownership of pid(s) ' + audit.unverifiedPids.join(',') + ' cannot be re-proven')
        }
        if (!this.hasExited()) {
          report.errors.push('cleanup verification failed: the Chrome main process ' + String(this.pid) + ' is still alive')
        }
      } else {
        report.strategy = 'launch-failed'
        report.processGroupEmpty = true
      }
      report.mainExited = this.hasExited()
      const exitInfo = this.#exitInfo
      if (exitInfo !== null) {
        report.exitCode = exitInfo.code
        report.exitSignal = exitInfo.signal
      }
      report.endpointReleased = await this.#verifyEndpointReleased(Math.min(this.verifyTimeoutMs, remaining()), report)
    } catch (error) {
      unexpected = error
      report.errors.push('cleanup failed unexpectedly: ' + String(error && error.stack ? error.stack : error))
    }

    let outcome = outcomeForEvidence({
      unexpected: unexpected !== null,
      enumerationAvailable: report.enumerationAvailable,
      unverifiedPids: report.unverifiedPids,
      mainExited: report.mainExited,
      groupPids: report.residualPids,
      endpointReleased: report.endpointReleased,
      timedOut: report.timedOut,
      removalFailed: false,
    })
    if (outcome === CleanupOutcome.VERIFIED_CLEAN) {
      // Only positive evidence may delete ownership material. The lease is
      // removed last so an interrupted removal keeps the proof a reaper needs.
      if (this.leasePath !== null) {
        try {
          if (existsSync(this.profileDir)) rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        } catch (error) {
          report.errors.push('the Chrome profile directory could not be removed: ' + errorText(error))
        }
        report.profileRemoved = !existsSync(this.profileDir)
        if (!report.profileRemoved) report.errors.push('cleanup verification failed: the Chrome profile directory ' + this.profileDir + ' still exists')
        if (report.profileRemoved) {
          try {
            rmSync(this.leasePath, { force: true })
          } catch (error) {
            report.errors.push('the ownership lease could not be removed: ' + errorText(error))
          }
        }
        report.leaseRemoved = !existsSync(this.leasePath)
        if (!report.leaseRemoved) report.errors.push('cleanup verification failed: the ownership lease ' + this.leasePath + ' still exists')
        if (report.profileRemoved && report.leaseRemoved && this.ownsRunDir) {
          try {
            const leftovers = existsSync(this.rootRunDir) ? readdirSync(this.rootRunDir) : []
            if (!leftovers.some(entry => entry.endsWith(LEASE_SUFFIX))) rmSync(this.rootRunDir, { recursive: true, force: true })
          } catch {
            // The run directory is best-effort registry metadata, not a resource guarantee.
          }
        }
        if (!report.profileRemoved || !report.leaseRemoved) outcome = CleanupOutcome.CLEANUP_ERROR
      } else {
        try {
          if (existsSync(this.profileDir)) rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        } catch (error) {
          report.errors.push('the Chrome profile directory could not be removed: ' + errorText(error))
        }
        report.profileRemoved = !existsSync(this.profileDir)
        report.leaseRemoved = true
        if (!report.profileRemoved) outcome = CleanupOutcome.CLEANUP_ERROR
      }
    } else {
      report.profileRemoved = !existsSync(this.profileDir)
      report.leaseRemoved = this.leasePath === null || !existsSync(this.leasePath)
      this.#preserveOwnershipEvidence(report, outcome)
    }
    report.outcome = outcome
    report.ok = outcome === CleanupOutcome.VERIFIED_CLEAN
    report.durationMs = Date.now() - startedAt
    report.diagnostics = {
      stdoutTail: this.#stdout.tail(1500),
      stderrTail: this.#stderr.tail(1500),
    }
    report.summary = summarizeCleanupReport(report)
    this.closed = true
    this.#report = report
    if (options.throwOnFailure === true && !report.ok) {
      throw new BrowserCleanupError('managed browser cleanup failed for ' + this.label + ': ' + report.summary, report)
    }
    return report
  }
}

/** Remove launch material when Chrome never started (no process owns it yet). */
function removeLaunchMaterial(leasePath, profileDir) {
  try { rmSync(leasePath, { force: true }) } catch { /* the profile removal below is the guarantee */ }
  try { rmSync(profileDir, { recursive: true, force: true }) } catch { /* best effort before the launch error surfaces */ }
}

/** A driver's view of a parent-owned browser. */
export class AttachedBrowser extends BrowserEndpoint {
  #attachedReport = null

  /** @param state - lease-derived endpoint identity. */
  constructor(state) {
    super(state)
    this.owned = false
    this.lease = state.lease ?? null
  }

  /** Release only this driver's CDP sessions; the parent runner owns the Chrome. */
  async dispose() {
    if (this.#attachedReport !== null) return this.#attachedReport
    this.releaseSessions('the driver is releasing its CDP sessions')
    this.closed = true
    this.#attachedReport = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.lease?.rootRunId ?? null,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port ?? null,
      endpoint: this.endpoint,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: false,
      owned: false,
      outcome: CleanupOutcome.VERIFIED_CLEAN,
      strategy: 'attached',
      attempts: [],
      warnings: [],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      processGroupEmpty: true,
      residualPids: [],
      endpointReleased: true,
      profileRemoved: false,
      leaseRemoved: true,
      timedOut: false,
      durationMs: 0,
      diagnostics: null,
      ok: true,
      summary: 'attached browser: the driver released its CDP sessions and the parent runner owns the browser',
    }
    return this.#attachedReport
  }
}

/**
 * Find the first durable lease that names one profile directory.
 *
 * @param profileDir - explicit profile directory.
 * @param registryRoot - run registry root.
 * @returns the parsed lease with its path, or null.
 */
function findLeaseForProfile(profileDir, registryRoot) {
  if (!existsSync(registryRoot)) return null
  let entries
  try {
    entries = readdirSync(registryRoot)
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    const runDir = join(registryRoot, entry)
    let files
    try {
      files = readdirSync(runDir)
    } catch {
      continue
    }
    for (const fileName of files) {
      if (!fileName.endsWith(LEASE_SUFFIX)) continue
      const leasePath = join(runDir, fileName)
      const lease = readJson(leasePath)
      if (lease === null || lease.profileDir !== profileDir) continue
      return { ...lease, __leasePath: leasePath }
    }
  }
  return null
}

/**
 * Validate that an explicit profile directory can be reused by a new run.
 *
 * A preserved lease means the profile is ownership evidence for a run that was
 * not proven clean; the new run must not reuse the profile or its DevTools
 * endpoint before that lease is reaped. An existing path is accepted only when
 * it is a real, empty directory: an owner marker or any other content not
 * represented by a valid clean lease is refused outright, never recursively
 * removed on the basis of a stale owner pid or a `pgrep` token.
 *
 * @param profileDir - explicit profile directory.
 * @param options - registry root used to look for preserved leases.
 */
function assertProfileReusable(profileDir, options = {}) {
  const registryRoot = registryRootOf(options)
  const lease = findLeaseForProfile(profileDir, registryRoot)
  if (lease !== null) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' is preserved as ownership evidence for run ' + String(lease.runId) + ' (state=' + String(lease.state) + '); refusing to reuse it before it is reaped')
  }
  if (!existsSync(profileDir)) return
  let stat = null
  try { stat = lstatSync(profileDir) } catch { stat = null }
  if (stat === null || stat.isDirectory() !== true || stat.isSymbolicLink() === true) {
    throw new BrowserLaunchError('the Chrome profile path ' + profileDir + ' exists and is not a plain directory; refusing to reuse it')
  }
  if (readdirSync(profileDir).length > 0) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' has existing content that is not represented by a valid clean lease; refusing to reuse it')
  }
}

/** Create the default run directory for a standalone (driver self-launched) browser. */
function defaultStandaloneRunDir(runId, registryRoot) {
  return join(registryRoot ?? defaultRegistryRoot(), 'standalone-' + runId)
}

/** Sanitize one label for use in a file name. */
function sanitizeFileLabel(label) {
  return String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 48) || 'browser'
}

/**
 * Whether one path is inside the platform temporary root.
 *
 * Uses `relative` containment, not a `startsWith` prefix: a sibling path that
 * merely shares the tmpdir prefix never counts. When the path exists it must
 * be a real, non-symlink directory whose resolved path still lands inside the
 * resolved temporary root — a symlinked ancestor can otherwise redirect an
 * otherwise lexical child outward before a deletion.
 */
function isInsideTemporaryRoot(pathname) {
  const rel = relative(tmpdir(), pathname)
  if (rel.length === 0 || rel === '..' || rel.startsWith('..' + sep)) return false
  let stat = null
  try { stat = lstatSync(pathname) } catch { stat = null }
  if (stat === null) return true
  if (stat.isSymbolicLink() || !stat.isDirectory()) return false
  return realpathInsideTemporaryRoot(tmpdir(), pathname, realpathSync)
}

/** Resolve one existing path against the temporary root. @internal */
export function realpathInsideTemporaryRoot(tempRoot, pathname, realpath) {
  try {
    const resolved = relative(realpath(tempRoot), realpath(pathname))
    return resolved.length > 0 && resolved !== '..' && !resolved.startsWith('..' + sep)
  } catch {
    return false
  }
}

/** Wait for DevToolsActivePort and return its parsed content. */
async function discoverDevToolsPort(browser, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (browser.spawnError !== null) {
      throw new BrowserLaunchError('Chrome could not be spawned: ' + String(browser.spawnError.message ?? browser.spawnError), { cause: browser.spawnError })
    }
    if (browser.pid === undefined) {
      // spawn() returns a ChildProcess even when the executable is missing; the
      // 'error' event with the real reason arrives asynchronously.
      await sleep(50)
      if (browser.spawnError !== null) {
        throw new BrowserLaunchError('Chrome could not be spawned: ' + String(browser.spawnError.message ?? browser.spawnError), {
          cause: browser.spawnError,
          diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
        })
      }
      throw new BrowserLaunchError('Chrome could not be spawned: the launcher did not produce a process id', {
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
    if (browser.hasExited()) {
      const exitInfo = browser.exitInfo
      throw new BrowserLaunchError('Chrome exited before exposing its DevTools endpoint (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', {
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
    const parsed = readDevToolsActivePort(browser.profileDir)
    if (parsed !== null) return parsed
    await sleep(100)
  }
  throw new BrowserLaunchError('Chrome did not expose a DevTools endpoint within ' + String(timeoutMs) + 'ms', {
    diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
  })
}

/**
 * Launch one managed Chrome with a unique profile and a kernel-assigned
 * DevTools port, and verify endpoint ownership before returning.
 *
 * @param options - label, launcher, profile directory, timeouts and env.
 * @returns the ready managed browser.
 */
export async function launchManagedBrowser(options = {}) {
  return await ManagedBrowser.launch(options)
}

/** Read and validate the lease a parent runner passed to this driver. */
export async function attachBrowserFromEnv(options = {}) {
  const env = options.env ?? process.env
  const endpoint = env[ENDPOINT_ENV]
  if (typeof endpoint !== 'string' || endpoint.length === 0) return null
  const leasePath = env[LEASE_ENV]
  if (typeof leasePath !== 'string' || !existsSync(leasePath)) {
    throw new BrowserLaunchError('the parent runner passed ' + ENDPOINT_ENV + ' without a readable ownership lease (' + LEASE_ENV + ')')
  }
  const lease = readJson(leasePath)
  if (lease === null) throw new BrowserLaunchError('the browser ownership lease ' + leasePath + ' is not valid JSON')
  const expectedRunId = env[BROWSER_RUN_ID_ENV]
  if (typeof expectedRunId === 'string' && expectedRunId !== lease.runId) {
    throw new BrowserLaunchError('the browser lease run id ' + String(lease.runId) + ' does not match ' + BROWSER_RUN_ID_ENV + '=' + expectedRunId)
  }
  if (lease.endpoint !== endpoint) {
    throw new BrowserLaunchError('the passed endpoint ' + endpoint + ' does not match the lease endpoint ' + String(lease.endpoint))
  }
  const verification = await verifyDevToolsOwnership({
    endpoint: lease.endpoint,
    port: lease.port,
    browserWsPath: lease.browserWsPath,
    profileDir: lease.profileDir,
    expectedPid: lease.pid,
    expectedPgid: lease.pgid,
    timeoutMs: options.ownershipTimeoutMs ?? 10000,
  })
  if (!verification.ok) {
    throw new BrowserLaunchError('refusing the parent-provided CDP endpoint: ' + verification.reason, { verification, lease })
  }
  return new AttachedBrowser({
    label: options.label ?? 'driver',
    runId: lease.runId,
    port: lease.port,
    endpoint: lease.endpoint,
    profileDir: lease.profileDir,
    browserWsPath: lease.browserWsPath,
    pid: lease.pid,
    pgid: lease.pgid,
    ownerPidForVerification: lease.pid,
    leasePath,
    lease,
  })
}

/**
 * Acquire a browser for a driver: attach to the parent-owned endpoint when the
 * parent passed one, otherwise launch an owned browser (standalone driver runs).
 *
 * @param options - browser options; the ambient environment selects attach mode.
 * @returns the browser endpoint.
 */
export async function acquireBrowser(options = {}) {
  const attached = await attachBrowserFromEnv({ env: options.env ?? process.env, label: options.label, ownershipTimeoutMs: options.ownershipTimeoutMs })
  if (attached !== null) return attached
  return await launchManagedBrowser(options)
}

/**
 * Run one driver body with a browser that is always disposed afterwards.
 *
 * The original failure is preserved: a cleanup failure is appended to it, and
 * only a cleanup failure without an earlier error becomes a
 * BrowserCleanupError. Cleanup is never silently ignored.
 *
 * @param options - browser options.
 * @param main - driver body receiving the browser endpoint.
 * @returns the body result and the cleanup report.
 */
export async function withManagedBrowser(options, main) {
  const browser = await acquireBrowser(options)
  let failure = null
  let result
  try {
    result = await main(browser)
  } catch (error) {
    failure = error
  }
  const report = await browser.dispose()
  if (!report.ok) {
    const message = 'managed browser cleanup failed for ' + browser.label + ': ' + summarizeCleanupReport(report)
    if (failure !== null) {
      const original = String(failure && failure.message ? failure.message : failure)
      if (failure instanceof Error) {
        failure.message = original + '\n' + message
        failure.browserCleanup = report
        throw failure
      }
      throw new BrowserCleanupError(original + '\n' + message, report)
    }
    throw new BrowserCleanupError(message, report)
  }
  if (failure !== null) throw failure
  return { result, report }
}

/** Render one cleanup report as a short, machine-greppable line. */
export function summarizeCleanupReport(report) {
  if (report === null || report === undefined) return 'no cleanup report'
  const parts = [
    'outcome=' + String(report.outcome ?? CleanupOutcome.UNVERIFIABLE),
    'strategy=' + String(report.strategy),
    'mainExited=' + String(report.mainExited),
    'groupEmpty=' + String(report.processGroupEmpty),
    'endpointReleased=' + String(report.endpointReleased),
    'profileRemoved=' + String(report.profileRemoved),
    'leaseRemoved=' + String(report.leaseRemoved),
    'durationMs=' + String(report.durationMs),
  ]
  if (report.enumerationAvailable === false) parts.push('enumerationAvailable=false')
  if (report.exitCode !== null) parts.push('exitCode=' + String(report.exitCode))
  if (report.exitSignal !== null) parts.push('exitSignal=' + String(report.exitSignal))
  if (Array.isArray(report.residualPids) && report.residualPids.length > 0) parts.push('residualPids=' + report.residualPids.join('|'))
  if (Array.isArray(report.unverifiedPids) && report.unverifiedPids.length > 0) parts.push('unverifiedPids=' + report.unverifiedPids.join('|'))
  if (report.warnings.length > 0) parts.push('warnings=' + String(report.warnings.length))
  if (report.errors.length > 0) parts.push('errors=' + report.errors.join(' ; '))
  return parts.join(' ')
}

/**
 * Throw when one cleanup report does not prove a full release.
 * @param report - cleanup report.
 * @param label - resource label used in the error.
 */
export function assertCleanReport(report, label = 'browser') {
  if (report === null || report === undefined) throw new BrowserCleanupError(label + ': no cleanup report was produced', report)
  if (report.ok && report.outcome === CleanupOutcome.VERIFIED_CLEAN) return
  throw new BrowserCleanupError(label + ': ' + summarizeCleanupReport(report), report)
}

/** Terminate one tracked child process with a bounded TERM then KILL escalation. */
export async function terminateTrackedChild(child, options = {}) {
  const label = options.label ?? 'child'
  const timeoutMs = options.timeoutMs ?? 10000
  if (child === null || child === undefined) return { label, exited: true, forced: false, code: null }
  if (child.pid === undefined) return { label, exited: true, forced: false, code: null, signal: null, spawnFailed: true }
  if (child.exitCode !== null || child.signalCode !== null) {
    return { label, exited: true, forced: false, code: child.exitCode, signal: child.signalCode }
  }
  let settled = false
  let onExit = null
  const exited = new Promise(resolve => {
    onExit = (code, signal) => {
      settled = true
      resolve({ code, signal })
    }
    child.once('exit', onExit)
  })
  /**
   * Wait for the exit event with a bounded timer that is always cleared, so a
   * successful termination never leaves a live timer behind.
   */
  const waitForExit = async (budgetMs) => {
    let timer = null
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), Math.max(0, budgetMs))
    })
    const result = await Promise.race([exited, timeout])
    clearTimerIfSet(timer)
    return result
  }
  try { child.kill('SIGTERM') } catch { /* already gone */ }
  await waitForExit(Math.min(2000, timeoutMs))
  if (!settled) {
    try { child.kill('SIGKILL') } catch { /* already gone */ }
    await waitForExit(Math.min(2000, Math.max(0, timeoutMs - 2000)))
  }
  if (!settled && onExit !== null) child.removeListener('exit', onExit)
  return { label, exited: child.exitCode !== null || child.signalCode !== null, forced: !settled, code: child.exitCode, signal: child.signalCode }
}

/** The tokenized client URL every real Web Host prints once it is ready. */
export const HOST_READY_PATTERN = /https?:\/\/[^\s]+[?&]token=[^\s]+/u

/** Error raised when a run-owned Host child cannot be spawn or does not become ready. */
export class HostStartError extends Error {
  /**
   * @param message - human-readable reason.
   * @param details - bounded host details, including the release report.
   */
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'HostStartError'
    this.details = details
  }
}

/**
 * One Host child owned by a RunContext.
 *
 * The ChildProcess is registered with the run context immediately after spawn,
 * so a SIGINT/SIGTERM during the ready wait still terminates it. stdout/stderr
 * are consumed into bounded tails so a chatty or stuck Host can never block on a
 * full pipe, and the ready timer and poll timer are always released.
 */
export class ManagedHost {
  #stdout
  #stderr
  #exitInfo = null
  #error = null

  /**
   * @param state - label, ChildProcess, port and log limit.
   */
  constructor(state) {
    this.label = state.label ?? 'host'
    this.child = state.child
    this.pid = this.child.pid
    this.port = state.port ?? null
    this.url = null
    this.startedAt = Date.now()
    this.logLimit = state.logLimit ?? 128 * 1024
    this.#stdout = new BoundedTail()
    this.#stderr = new BoundedTail()
    const child = state.child
    child.stdout?.on('data', chunk => this.#stdout.push(chunk))
    child.stderr?.on('data', chunk => this.#stderr.push(chunk))
    child.once('exit', (code, signal) => {
      this.#exitInfo = { code, signal }
    })
    child.once('error', (error) => {
      this.#error = error
    })
  }

  /** Whether the Host child has been observed exiting or failing to spawn. */
  get exited() {
    return this.#exitInfo !== null || this.#error !== null || this.pid === undefined
  }

  /** The final exit status, when observed. */
  get exitInfo() {
    return this.#exitInfo
  }

  /** The spawn error, when the process never started. */
  get spawnError() {
    return this.#error
  }

  /** Bounded captured stdout tail. */
  stdoutTail(limit = 4096) {
    return this.#stdout.tail(limit)
  }

  /** Bounded captured stderr tail. */
  stderrTail(limit = 4096) {
    return this.#stderr.tail(limit)
  }

  /** Bounded combined log used for evidence and diagnostics. */
  log() {
    const combined = this.#stdout.text + this.#stderr.text
    return combined.length <= this.logLimit ? combined : combined.slice(-this.logLimit)
  }

  /**
   * Wait for the tokenized client URL, with every timer released on all paths.
   *
   * @param options - ready pattern, timeout, poll interval and abort probe.
   * @returns the ready URL.
   * @throws HostStartError when the Host exits, fails to spawn, the run is
   *   interrupted or the timeout expires.
   */
  waitForReady(options = {}) {
    const pattern = options.pattern ?? HOST_READY_PATTERN
    const timeoutMs = Math.max(100, options.timeoutMs ?? 60000)
    const pollIntervalMs = Math.max(20, options.pollIntervalMs ?? 100)
    const isAborted = typeof options.isAborted === 'function' ? options.isAborted : () => false
    const label = this.label
    const self = this
    if (this.exited) {
      const exit = this.#exitInfo
      return Promise.reject(new HostStartError(
        'the ' + label + ' Host exited before printing its tokenized URL' + (exit === null ? '' : ' (code=' + String(exit.code) + ' signal=' + String(exit.signal) + ')'),
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
    }
    return new Promise((resolveReady, rejectReady) => {
      const finishState = { finished: false }
      let timer = null
      let poll = null
      const finish = (fn, value) => runHostReadyFinish(finishState, () => {
        clearTimerIfSet(timer)
        clearIntervalIfSet(poll)
        this.child.removeListener('exit', onExit)
        this.child.removeListener('error', onError)
        fn(value)
      })
      const onExit = (code, signal) => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host exited before printing its tokenized URL (code=' + String(code) + ' signal=' + String(signal) + ')',
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
      const onError = (error) => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host could not be spawned: ' + errorText(error),
        { cause: error, diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
      const scan = () => runHostReadyScan(finishState, () => {
        if (isAborted()) {
          finish(rejectReady, new HostStartError('the run was interrupted before the ' + label + ' Host printed its tokenized URL'))
          return
        }
        const match = pattern.exec(self.log())
        if (match !== null) finish(resolveReady, match[0].trim())
      })
      this.child.once('exit', onExit)
      this.child.once('error', onError)
      poll = setInterval(scan, pollIntervalMs)
      // The timeout is armed before the first synchronous scan so a URL that
      // is already in the log still clears it — otherwise finish() would run
      // while `timer` is still null and leave a live timer behind.
      timer = setTimeout(() => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host did not print a tokenized URL within ' + String(timeoutMs) + 'ms',
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      )), timeoutMs)
      scan()
    })
  }
}

/** One runner-owned browser run: registry, browser list and bounded shutdown. */
export class RunContext {
  #browsers = new Set()
  #children = new Map()
  #shutdownPromise = null
  #signalHandlerDisposer = null
  #shuttingDown = false
  #hosts = new Map()
  #hostReports = new WeakMap()
  #processInspector

  /** @param options - label, registry root, evidence summary path and process inspector. */
  constructor(options = {}) {
    this.label = options.label ?? 'e2e'
    this.runId = options.runId ?? newRunId(this.label)
    this.registryRoot = options.registryRoot ?? defaultRegistryRoot()
    this.runDir = join(this.registryRoot, 'run-' + this.runId)
    this.summaryPath = options.summaryPath ?? null
    this.startedAt = new Date().toISOString()
    this.closed = false
    this.#processInspector = options.processInspector ?? createSystemProcessInspector()
    mkdirSync(this.runDir, { recursive: true })
    writeJsonAtomic(join(this.runDir, 'run.json'), {
      schemaVersion: 1,
      runId: this.runId,
      ownerPid: process.pid,
      label: this.label,
      startedAt: this.startedAt,
    })
  }

  /** Environment every child of this runner should inherit. */
  childEnv(extra = {}) {
    return {
      ...extra,
      [RUN_ID_ENV]: this.runId,
      [RUN_DIR_ENV]: this.runDir,
      [OWNER_PID_ENV]: String(process.pid),
      [REGISTRY_ROOT_ENV]: this.registryRoot,
    }
  }

  /**
   * Launch one browser owned by this run.
   * @param label - phase label.
   * @param options - launch options (profileDir, env, timeouts).
   * @returns the managed browser.
   */
  async launchBrowser(label, options = {}) {
    if (this.closed) throw new Error('run context ' + this.runId + ' is already shut down')
    const browser = await launchManagedBrowser({
      label,
      registryRoot: this.registryRoot,
      rootRunId: this.runId,
      rootRunDir: this.runDir,
      ownerPid: process.pid,
      ...options,
    })
    this.#browsers.add(browser)
    return browser
  }

  /** Build the child environment that attaches a driver to one owned browser. */
  envForBrowser(browser, extra = {}) {
    return { ...this.childEnv(extra), ...browser.envForChild() }
  }

  /** Track one child process so shutdown can terminate it if it outlives its phase. */
  trackChild(child, label = 'child') {
    this.#children.set(child, { label, startedAt: Date.now() })
    child.once('exit', () => this.#children.delete(child))
    return child
  }

  /** Stop tracking one child that was awaited normally. */
  untrackChild(child) {
    this.#children.delete(child)
  }


  /**
   * Spawn one Host child owned by this run and wait for its tokenized URL.
   *
   * The context must exist before the spawn: the ChildProcess is registered
   * immediately, so the installed SIGINT/SIGTERM handler covers the ready wait.
   * On any failure the Host is terminated (TERM then KILL), the port release is
   * probed, the requested temporary paths are removed and a release report is
   * attached to the thrown error. Only this run's Host is ever touched.
   *
   * @param options - label, command, args, cwd, env, port, ready pattern,
   *   readyTimeoutMs, cleanupPaths and stop timeout.
   * @returns the ready managed Host.
   * @throws HostStartError when the Host never becomes ready.
   */
  async startHost(options = {}) {
    if (this.closed) throw new Error('run context ' + this.runId + ' is already shut down')
    const label = options.label ?? 'host'
    const port = options.port ?? await freeTcpPort()
    let child
    try {
      child = spawn(options.command, options.args ?? [], {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
      })
    } catch (error) {
      throw new HostStartError('the ' + label + ' Host could not be spawned: ' + errorText(error), { cause: error })
    }
    const host = new ManagedHost({ label, child, port, logLimit: options.logLimit })
    // Register before any await: a signal during the ready wait must own it.
    this.trackChild(child, label)
    this.#hosts.set(child, { host, cleanupPaths: [...(options.cleanupPaths ?? [])] })
    try {
      host.url = await host.waitForReady({
        pattern: options.readyPattern,
        timeoutMs: options.readyTimeoutMs,
        pollIntervalMs: options.pollIntervalMs,
        isAborted: () => this.#shuttingDown,
      })
      return host
    } catch (error) {
      if (this.#shuttingDown) {
        // The signal-driven shutdown already owns this Host; racing it here
        // could exit the process between termination and temporary-path removal.
        throw error
      }
      const report = await this.#releaseHost(host, {
        cleanupPaths: options.cleanupPaths,
        timeoutMs: options.stopTimeoutMs,
      })
      error.details = mergeHostFailureDetails(error, report)
      throw error
    }
  }

  /**
   * Stop one run-owned Host, confirm its port and process release, and stop
   * tracking it. A Host this context does not own is never touched, and a
   * failed release keeps its registration and temporary paths so a later call
   * can retry; a successful release is idempotent through the terminal report.
   * A normal stop preserves its DSH Home for restart and for reading SQLite,
   * Session logs and marker evidence. An explicit cleanupPaths subset is
   * terminal.
   *
   * @param host - the managed Host returned by startHost.
   * @param options - cleanup paths and stop timeout.
   * @returns the bounded release report.
   */
  async stopHost(host, options = {}) {
    if (host === null || host === undefined) {
      return { label: null, pid: null, processExited: true, portReleased: true, removedPaths: [], errors: [], outcome: CleanupOutcome.VERIFIED_CLEAN }
    }
    const report = await this.#releaseHost(host, {
      cleanupPaths: options.cleanupPaths ?? [],
      timeoutMs: options.stopTimeoutMs,
    })
    return report
  }

  /**
   * Terminate one owned Host, prove its port released and only then remove
   * temporary paths. Port release is joint: the socket must refuse connections
   * AND the platform must no longer enumerate any listener on it; an
   * unavailable enumeration is UNVERIFIABLE and a remaining listener is
   * RESIDUAL. On any non-clean outcome the registration and every registered
   * path stay in place so the same Host can be released again.
   */
  async #releaseHost(host, options = {}) {
    const previous = this.#hostReports.get(host)
    if (previous !== undefined) return previous
    const recorded = this.#hosts.get(host.child)
    if (recorded === undefined || recorded.host !== host) {
      return {
        label: host.label,
        pid: host.pid ?? null,
        port: nullableValue(host.port),
        processExited: false,
        exitCode: null,
        exitSignal: null,
        portReleased: false,
        removedPaths: [],
        errors: ['the Host is not owned by this run'],
        diagnostics: null,
        outcome: CleanupOutcome.UNVERIFIABLE,
        ok: false,
        summary: 'host=' + String(host.label) + ' outcome=' + CleanupOutcome.UNVERIFIABLE + ' unowned',
      }
    }
    const report = {
      label: host.label,
      pid: host.pid ?? null,
      port: nullableValue(host.port),
      processExited: false,
      exitCode: null,
      exitSignal: null,
      portReleased: true,
      removedPaths: [],
      errors: [],
      diagnostics: null,
      outcome: CleanupOutcome.VERIFIED_CLEAN,
    }
    const termination = await terminateTrackedChild(host.child, { label: host.label, timeoutMs: options.timeoutMs ?? 10000 })
    report.processExited = termination.exited
    report.exitCode = termination.code ?? null
    report.exitSignal = termination.signal ?? null
    appendHostLivenessError(report, host)
    let enumerationOk = true
    if (host.port !== null && host.port !== undefined) {
      report.portReleased = await waitForPortReleased(host.port, Math.min(5000, Math.max(1000, options.timeoutMs ?? 5000)))
      if (!report.portReleased) report.errors.push('the ' + host.label + ' Host port ' + String(host.port) + ' still accepts connections')
      const listeners = this.#processInspector.listeningPids(host.port)
      if (listeners.available !== true) {
        enumerationOk = false
        report.errors.push('the ' + host.label + ' Host port ' + String(host.port) + ' listener enumeration is unavailable: ' + String(listeners.reason))
      } else if (listeners.pids.length > 0) {
        report.portReleased = false
        report.errors.push('the ' + host.label + ' Host port ' + String(host.port) + ' still has listener pid(s) ' + listeners.pids.join(','))
      }
    }
    report.diagnostics = { stdoutTail: host.stdoutTail(2000), stderrTail: host.stderrTail(2000) }
    report.outcome = enumerationOk !== true
      ? CleanupOutcome.UNVERIFIABLE
      : report.processExited && report.portReleased && report.errors.length === 0
        ? CleanupOutcome.VERIFIED_CLEAN
        : CleanupOutcome.RESIDUAL
    if (report.outcome === CleanupOutcome.VERIFIED_CLEAN) {
      // Paths are removed only after the joint release proof, and only ones
      // this run registered — a caller may narrow the list, never widen it.
      const requested = options.cleanupPaths ?? recorded.cleanupPaths
      for (const path of requested) {
        if (!recorded.cleanupPaths.includes(path)) {
          report.errors.push('the temporary path ' + path + ' is not registered with this run')
          report.outcome = CleanupOutcome.RESIDUAL
          continue
        }
        try {
          rmSync(path, { recursive: true, force: true })
          report.removedPaths.push(path)
        } catch (error) {
          report.errors.push('the temporary path ' + path + ' could not be removed: ' + errorText(error))
          report.outcome = CleanupOutcome.RESIDUAL
        }
      }
    }
    report.ok = report.outcome === CleanupOutcome.VERIFIED_CLEAN
    report.summary = 'host=' + host.label + ' outcome=' + report.outcome + ' pid=' + String(host.pid) + ' port=' + String(host.port) + ' portReleased=' + String(report.portReleased)
    if (report.ok === true) {
      this.#hosts.delete(host.child)
      this.untrackChild(host.child)
      this.#hostReports.set(host, report)
    }
    return report
  }

  /** Reap the leases of this run directory (used at shutdown). */
  async reapRun(options = {}) {
    return await reapRunDir(this.runDir, { force: true, ...options })
  }

  /** Dispose owned browsers, terminate leftover children, reap leases and remove the run dir. */
  async shutdown(options = {}) {
    if (this.#shutdownPromise !== null) return await this.#shutdownPromise
    this.#shutdownPromise = this.#shutdownInternal(options)
    return await this.#shutdownPromise
  }

  /** The bounded shutdown pipeline. */
  async #shutdownInternal(options) {
    this.#shuttingDown = true
    const reports = []
    for (const browser of [...this.#browsers].reverse()) {
      reports.push(await browser.dispose({ cleanupTimeoutMs: options.cleanupTimeoutMs }))
    }
    this.#browsers.clear()
    const terminated = []
    for (const [child, meta] of [...this.#children]) {
      const hostEntry = this.#hosts.get(child)
      if (hostEntry !== undefined) {
        // A registered Host owns a port and temporary paths: route it through
        // the joint release proof instead of a bare child termination.
        const hostReport = await this.#releaseHost(hostEntry.host, { timeoutMs: options.childTimeoutMs ?? 5000 })
        const entry = {
          label: hostEntryLabel(hostReport, meta),
          pid: hostReport.pid,
          exited: hostReport.processExited === true,
          forced: false,
          code: hostReport.exitCode,
          signal: hostReport.exitSignal,
          outcome: hostReport.outcome,
        }
        if (hostReport.ok !== true) entry.cleanupError = hostReport.errors.join('; ')
        if (hostReport.removedPaths.length > 0) entry.removedPaths = hostReport.removedPaths
        terminated.push(entry)
        continue
      }
      const entry = await terminateTrackedChild(child, { label: meta.label, timeoutMs: options.childTimeoutMs ?? 5000 })
      terminated.push(entry)
    }
    this.#children.clear()
    this.#hosts.clear()
    const reaped = await this.reapRun({ maxAgeMs: 0, force: true })
    const result = {
      label: this.label,
      runId: this.runId,
      runDir: this.runDir,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      reports,
      terminated,
      reaped,
      ok: reports.every(report => report.ok)
        && terminated.every(entry => entry.exited && entry.cleanupError === undefined)
        && reaped.every(entry => reapedStatusClean(entry.status)),
    }
    if (this.summaryPath !== null) {
      try {
        writeJsonAtomic(this.summaryPath, { ...result, reports: reports.map(boundedReport) })
      } catch {
        // Evidence writing is best effort; cleanup evidence also goes to stderr.
      }
    }
    try {
      const leftover = readdirSync(this.runDir)
      const leasesLeft = leftover.some(entry => entry.endsWith(LEASE_SUFFIX))
      // An unverified child outcome keeps the run directory as the evidence a
      // later re-verified cleanup needs; only a fully clean shutdown removes it.
      if (!leasesLeft && result.ok === true) rmSync(this.runDir, { recursive: true, force: true })
    } catch {
      // The directory may already be gone; that is the desired state.
    }
    this.closed = true
    this.removeSignalHandlers()
    return result
  }

  /** Install bounded SIGINT/SIGTERM cleanup for this run. */
  installSignalHandlers(options = {}) {
    if (this.#signalHandlerDisposer !== null) return this.#signalHandlerDisposer
    const onSignal = (signal) => {
      if (this.#shuttingDown) return
      this.#shuttingDown = true
      // A pending startHost/waitForReady rejection is expected while this
      // handler tears the run down; the process exit code stays authoritative.
      process.on('unhandledRejection', () => {})
      console.error('[e2e-browser] received ' + signal + '; releasing run ' + this.runId + ' (browsers, children, profiles)')
      this.shutdown({ cleanupTimeoutMs: options.cleanupTimeoutMs ?? 15000, childTimeoutMs: options.childTimeoutMs ?? 5000 }).then((result) => {
        console.error('[e2e-browser] signal cleanup ' + this.runId + ': ' + (result.ok ? 'PASS' : 'FAIL') + ' ' + JSON.stringify({
          reports: result.reports.map(report => report.summary),
          terminated: result.terminated,
          reaped: result.reaped.map(entry => ({ runId: entry.runId, status: entry.status })),
        }))
        process.exit(signal === 'SIGINT' ? 130 : 143)
      }, (error) => {
        console.error('[e2e-browser] signal cleanup failed: ' + String(error && error.stack ? error.stack : error))
        process.exit(1)
      })
    }
    const onInt = () => onSignal('SIGINT')
    const onTerm = () => onSignal('SIGTERM')
    process.once('SIGINT', onInt)
    process.once('SIGTERM', onTerm)
    this.#signalHandlerDisposer = () => {
      process.removeListener('SIGINT', onInt)
      process.removeListener('SIGTERM', onTerm)
      this.#signalHandlerDisposer = null
    }
    return this.#signalHandlerDisposer
  }

  /** Remove the signal handlers without shutting the run down. */
  removeSignalHandlers() {
    if (this.#signalHandlerDisposer !== null) this.#signalHandlerDisposer()
  }

  /** Whether a shutdown is currently in progress. */
  get shuttingDown() {
    return this.#shuttingDown
  }
}

/** Build the bounded view of one report stored as evidence. */
function boundedReport(report) {
  if (report === null || report === undefined) return null
  return {
    label: report.label,
    runId: report.runId,
    rootRunId: report.rootRunId,
    pid: report.pid,
    pgid: report.pgid,
    port: report.port,
    endpoint: report.endpoint,
    profileDir: report.profileDir,
    outcome: report.outcome,
    strategy: report.strategy,
    enumerationAvailable: report.enumerationAvailable,
    unverifiedPids: report.unverifiedPids,
    attempts: report.attempts,
    warnings: report.warnings,
    errors: report.errors,
    mainExited: report.mainExited,
    exitCode: report.exitCode,
    exitSignal: report.exitSignal,
    processGroupEmpty: report.processGroupEmpty,
    residualPids: report.residualPids,
    endpointReleased: report.endpointReleased,
    profileRemoved: report.profileRemoved,
    leaseRemoved: report.leaseRemoved,
    timedOut: report.timedOut,
    durationMs: report.durationMs,
    preserved: report.preserved ?? null,
    remaining: report.remaining ?? null,
    ok: report.ok,
    summary: report.summary,
    diagnostics: report.diagnostics,
  }
}

/** Export the bounded report helper for evidence bundles. */
export function cleanupReportForEvidence(report) {
  return boundedReport(report)
}

/**
 * Adopt the durable process records of one lease.
 *
 * A schema v3 lease distinguishes the fresh root and descendants captured with
 * live lineage proof (`proof: 'lineage'`) from earlier entries. Descendants of
 * a schema < 3 lease are adopted with `proof: null`: they remain census
 * material, are reported while they live, and are never signal-authorized. A
 * legacy schema v1 lease (or a preserved lease written before identity
 * snapshots) only carries a pid; that record is adopted with a null creation
 * id and therefore stays unverifiable until the platform can re-prove it.
 *
 * @param lease - parsed lease record.
 * @returns the process records, main first.
 */
function leaseProcessRecords(lease) {
  const token = typeof lease.profileDir === 'string' && lease.profileDir.length > 0 ? lease.profileDir : null
  const lineage = lease.schemaVersion === LEASE_SCHEMA_VERSION
  const records = []
  const main = lease.mainProcess
  if (main !== null && typeof main === 'object' && Number.isInteger(main.pid) && main.pid > 0) {
    records.push({
      pid: main.pid,
      startTime: typeof main.startTime === 'string' ? main.startTime : null,
      instanceId: typeof main.instanceId === 'string' && main.instanceId.length > 0 ? main.instanceId : null,
      token,
      origin: 'main',
      proof: lineage === true && main.proof === 'lineage' ? 'lineage' : null,
    })
  } else if (Number.isInteger(lease.pid) && lease.pid > 0) {
    records.push({ pid: lease.pid, startTime: null, instanceId: null, token, origin: 'main', proof: null })
  }
  for (const entry of Array.isArray(lease.processes) ? lease.processes : []) {
    if (entry === null || typeof entry !== 'object') continue
    if (!Number.isInteger(entry.pid) || entry.pid <= 0) continue
    if (records.some(record => record.pid === entry.pid)) continue
    records.push({
      pid: entry.pid,
      startTime: typeof entry.startTime === 'string' ? entry.startTime : null,
      instanceId: typeof entry.instanceId === 'string' && entry.instanceId.length > 0 ? entry.instanceId : null,
      token,
      origin: 'descendant',
      proof: lineage === true && entry.proof === 'lineage' ? 'lineage' : null,
    })
  }
  return records
}

/**
 * Prove that one lease still describes a browser this repository owns.
 *
 * The proof is the Run ID marker, the recorded process instance identities
 * (creation time and/or run marker in the command line), the recorded process
 * group and the DevToolsActivePort. A bare pid from a historical lease never
 * proves ownership: if the recorded instance cannot be re-proven, or the
 * platform cannot enumerate processes, the result is not ok and the reaper only
 * reports it.
 *
 * @param lease - the parsed lease record with `__leasePath` set.
 * @param options - process inspector.
 * @returns the ownership proof used by every reaper.
 */
export function proveLeaseOwnership(lease, options = {}) {
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const problems = []
  const unavailable = []
  if (lease.schemaVersion !== 1 && lease.schemaVersion !== 2 && lease.schemaVersion !== LEASE_SCHEMA_VERSION) {
    problems.push('unsupported lease schema version ' + String(lease.schemaVersion))
  }
  const profileDir = typeof lease.profileDir === 'string' ? lease.profileDir : ''
  const pgid = Number.isInteger(lease.pgid) && lease.pgid > 0 ? lease.pgid : lease.pid
  const group = inspector.listGroup(pgid)
  if (!Number.isInteger(lease.pid) || lease.pid <= 0) problems.push('the lease has no recorded process identity yet (launch intent)')
  // The persisted main record and the recorded process group must name the
  // lease pid itself (the detached launch contract): a lease describing a
  // different root or a different group is not this run's browser.
  const recordedMain = lease.mainProcess
  if (recordedMain !== null && typeof recordedMain === 'object'
    && Number.isInteger(recordedMain.pid) && recordedMain.pid > 0 && recordedMain.pid !== lease.pid) {
    problems.push('the recorded main process pid ' + String(recordedMain.pid) + ' disagrees with the lease pid ' + String(lease.pid))
  }
  if (lease.pgid !== undefined && lease.pgid !== null && lease.pgid !== lease.pid) {
    problems.push('the recorded process group ' + String(lease.pgid) + ' is not the detached lease pid ' + String(lease.pid))
  }
  const devtools = profileDir.length > 0 ? readDevToolsActivePort(profileDir) : null
  const recordedPort = Number.isInteger(lease.port) && lease.port > 0 ? lease.port : null
  const recordedWsPath = typeof lease.browserWsPath === 'string' && lease.browserWsPath.length > 0 ? lease.browserWsPath : null
  // DevToolsActivePort may fill an absent recorded port, but two recorded
  // positive facts that disagree always fail the proof.
  const effectivePort = recordedPort ?? (devtools !== null ? devtools.port : null)
  const expectsEndpoint = lease.state === undefined || lease.state === 'ready'
  if (expectsEndpoint && effectivePort === null) problems.push('lease has no valid DevTools port')
  if (recordedPort !== null && devtools !== null && devtools.port !== recordedPort) {
    problems.push('DevToolsActivePort names port ' + String(devtools.port) + ' but the lease says ' + String(recordedPort))
  }
  if (recordedWsPath !== null && devtools !== null && devtools.browserWsPath !== recordedWsPath) {
    problems.push('DevToolsActivePort names WebSocket path ' + String(devtools.browserWsPath) + ' but the lease says ' + recordedWsPath)
  }
  if (profileDir.length === 0 || !isInsideTemporaryRoot(profileDir)) problems.push('profile directory is outside the temporary root')
  if (typeof lease.rootRunDir === 'string' && typeof lease.__leasePath === 'string' && dirname(lease.__leasePath) !== lease.rootRunDir) {
    problems.push('the lease is registered outside its root run directory')
  }
  const marker = profileDir.length > 0 ? readJson(join(profileDir, OWNER_MARKER)) : null
  if (marker === null) problems.push('the ownership marker is missing from the profile directory')
  else if (marker.runId !== lease.runId) problems.push('the ownership marker names a different run id')
  if (group.available === false) unavailable.push(group.reason ?? 'process group enumeration is unavailable')
  const ownership = new ProcessOwnership({
    inspector,
    signalSink: options.signalSink,
    pgid: Number.isInteger(pgid) && pgid > 0 ? pgid : null,
    token: profileDir.length > 0 ? profileDir : null,
    label: 'lease ' + String(lease.runId),
  })
  let main = null
  for (const record of leaseProcessRecords(lease)) {
    if (record.origin === 'main' && main === null) main = ownership.adoptMain(record)
    else ownership.adopt(record)
  }
  const mainVerification = main === null
    ? { status: UNKNOWN, record: null, reason: 'the lease has no main process record' }
    : ownership.verify(main.pid)
  const mainAlive = mainVerification.status === VERIFIED || mainVerification.status === UNVERIFIED || mainVerification.status === UNVERIFIABLE
  if (mainVerification.status === UNVERIFIED || mainVerification.status === UNVERIFIABLE) {
    problems.push(mainProofProblem(mainVerification.reason))
  }
  // A live recorded main must lead the recorded process group: an exit before
  // the proof makes the pid's whole group foreign.
  if (mainAlive === true && main !== null && group.available === true && !group.pids.includes(main.pid)) {
    problems.push('the lease pid is not the recorded process group leader')
  }
  if (!mainAlive && group.available && group.pids.length > 0) {
    // With the root gone the recorded group must only contain members the
    // lease already recorded: verified lineage or census-known descendants —
    // an unrecognized member makes the whole proof fail.
    const groupProven = group.pids.every(pid => {
      const state = ownership.verify(pid)
      return state.status === VERIFIED || (state.status === UNKNOWN && ownership.records.some(record => record.pid === pid))
    })
    if (!groupProven) problems.push('no process group member proves this profile directory')
  }
  return {
    ok: problems.length === 0 && unavailable.length === 0,
    mainAlive,
    mainVerification,
    groupAvailable: group.available,
    groupPids: group.available ? group.pids : [],
    port: effectivePort,
    browserWsPath: recordedWsPath ?? (devtools !== null ? devtools.browserWsPath : null),
    problems,
    unavailableProblems: unavailable,
    devToolsActivePort: devtools,
    ownership,
  }
}

/**
 * Remove one lease file and its profile directory after a verified clean reap.
 *
 * The lease is only unlinked after the profile is gone: a failed profile
 * removal keeps the lease as the ownership proof and reports CLEANUP_ERROR.
 */
export function cleanReapedArtifacts(lease) {
  const errors = []
  if (typeof lease.profileDir === 'string' && existsSync(lease.profileDir)) {
    // Re-validate immediately before deleting: the path may have been swapped
    // for a symlink or its marker replaced between the proof and now, and a
    // removal must never act on anything the proof did not cover.
    const stillInside = isInsideTemporaryRoot(lease.profileDir)
    const marker = stillInside === true ? readJson(join(lease.profileDir, OWNER_MARKER)) : null
    if (stillInside !== true) {
      errors.push('the profile directory ' + lease.profileDir + ' is no longer provably inside the temporary root')
    } else if (marker === null || marker.runId !== lease.runId) {
      errors.push('the ownership marker inside ' + lease.profileDir + ' no longer names run ' + String(lease.runId))
    } else {
      try {
        rmSync(lease.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      } catch (error) {
        errors.push(errorText(error))
      }
    }
  }
  if (typeof lease.profileDir === 'string' && existsSync(lease.profileDir)) {
    errors.push('the profile directory ' + lease.profileDir + ' still exists after its removal was attempted')
    return errors
  }
  if (typeof lease.__leasePath === 'string') {
    try { rmSync(lease.__leasePath, { force: true }) } catch (error) { errors.push(errorText(error)) }
  }
  return errors
}

/** Keep a lease as the ownership proof when a reap did not verify clean. */
export function preserveLeaseCleanup(lease, details) {
  if (typeof lease.__leasePath !== 'string') return
  try {
    const existing = readJson(lease.__leasePath)
    if (existing === null || typeof existing !== 'object') return
    const state = details.outcome === CleanupOutcome.UNVERIFIABLE
      ? 'unverifiable'
      : details.outcome === CleanupOutcome.CLEANUP_ERROR
        ? 'cleanup-error'
        : 'residual'
    writeJsonAtomic(lease.__leasePath, {
      ...existing,
      state,
      cleanup: {
        ...(existing.cleanup ?? {}),
        outcome: details.outcome,
        at: new Date().toISOString(),
        reason: details.reason ?? null,
        residualPids: details.residualPids ?? [],
        unverifiedPids: details.unverifiedPids ?? [],
        attempts: details.attempts ?? [],
        errors: details.errors ?? [],
      },
      updatedAt: new Date().toISOString(),
    })
  } catch {
    // The previous lease file remains the last durable ownership proof.
  }
}

/**
 * Joint closure proof for one reaped browser.
 *
 * The recorded process instances, the recorded port's listeners and the
 * original CDP WebSocket path are independently re-observed until every one
 * of them is provably released: an owned instance still alive, a listener
 * still verified as owned, or the original WebSocket path still answering all
 * mean residual even while another observation says empty. An enumeration
 * that cannot be performed, or a process or listener whose identity cannot be
 * re-proven, makes the result unverifiable — never "clean". The loopback URL
 * is constructed from the recorded port only; the lease endpoint URL is never
 * trusted for this check. The first sample is always taken, even at
 * timeoutMs 0.
 *
 * @param ownership - the ProcessOwnership adopted from the lease.
 * @param inspector - the process inspector.
 * @param port - the proven DevTools port (lease port or DevToolsActivePort).
 * @param expectedPath - the recorded browser WebSocket path ('' to skip).
 * @param timeoutMs - bounded wait for the release.
 */
async function waitForClosure(ownership, inspector, port, expectedPath, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  let last = null
  while (true) {
    const process = ownership.audit()
    const listener = auditListener(inspector, ownership, port)
    const endpoint = typeof expectedPath === 'string' && expectedPath.length > 0 && Number.isInteger(port) && port > 0
      ? await fetchJson('http://127.0.0.1:' + String(port) + '/json/version', 400)
      : null
    const servedPath = endpoint === null ? null : webSocketPath(endpoint.webSocketDebuggerUrl)
    const matchingCdp = servedPath !== null && servedPath === expectedPath
    const residualPids = [...new Set([...process.groupPids, ...process.verifiedPids, ...listener.verifiedPids])]
    // A recorded member that can only be classified as unknown — a census-only
    // legacy descendant that escaped its group, for example — cannot prove the
    // absence of residue, so it counts as unverified rather than disappearing.
    // An unrecorded group member already counts as residue via groupPids.
    const recordedUnknowns = process.unknownPids.filter(pid => ownership.records.some(record => record.pid === pid))
    const unverifiedPids = [...new Set([...process.unverifiedPids, ...recordedUnknowns, ...listener.unverifiedPids])]
    const enumerationAvailable = process.enumerationAvailable !== false && listener.available === true
    last = { process, listener, residualPids, unverifiedPids, matchingCdp, enumerationAvailable }
    // The recorded main must be provably gone: "not verified alive" is not
    // proof of exit.
    const clean = enumerationAvailable === true
      && process.mainStatus === EXITED
      && unverifiedPids.length === 0
      && residualPids.length === 0
      && matchingCdp !== true
      && listener.released === true
    if (clean === true) return { clean: true, ...last }
    if (Date.now() >= deadline) return { clean: false, ...last }
    await sleep(100)
  }
}

/** The cleanup outcome implied by one joint closure sample. */
export function closureOutcome(closure) {
  if (closure.enumerationAvailable === false || closure.unverifiedPids.length > 0) {
    return CleanupOutcome.UNVERIFIABLE
  }
  // A main process whose fate cannot be proved — never inspected, or beyond
  // what the platform can observe — may not prove a clean cleanup: unknown or
  // unverifiable is UNVERIFIABLE, and anything short of a proven exit keeps
  // the residue classification. Only the clean sample itself may be
  // VERIFIED_CLEAN; a timed-out wait with nothing residual is still not proof.
  if (closure.process.mainStatus === UNKNOWN || closure.process.mainStatus === UNVERIFIABLE) {
    return CleanupOutcome.UNVERIFIABLE
  }
  if (closure.process.mainStatus !== EXITED || closure.clean !== true) {
    return CleanupOutcome.RESIDUAL
  }
  if (closure.residualPids.length > 0 || closure.matchingCdp === true || closure.listener.released !== true) {
    return CleanupOutcome.RESIDUAL
  }
  return CleanupOutcome.VERIFIED_CLEAN
}

/**
 * Reap one run directory: every lease whose browser is provably this
 * repository's is terminated (TERM then KILL on the recorded process group, with
 * the process instance identity re-verified immediately before each escalation)
 * and its profile removed. Unverifiable leases are reported, never killed, and
 * keep their lease, profile and diagnostic as the proof a later reap needs.
 *
 * @param runDir - run registry directory.
 * @param options - age guard, force flag, process inspector and signal sink.
 * @returns one result entry per lease.
 */
export async function reapRunDir(runDir, options = {}) {
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const signalSink = options.signalSink ?? createSystemSignalSink()
  const results = []
  if (!existsSync(runDir)) return results
  let entries
  try {
    entries = readdirSync(runDir)
  } catch {
    return results
  }
  for (const entry of entries) {
    if (!entry.endsWith(LEASE_SUFFIX)) continue
    const leasePath = join(runDir, entry)
    const lease = readJson(leasePath)
    if (lease === null) {
      results.push({ leasePath, runId: null, status: 'unverified', outcome: CleanupOutcome.UNVERIFIABLE, reason: 'the lease file is not valid JSON' })
      continue
    }
    lease.__leasePath = leasePath
    const createdAt = Date.parse(lease.createdAt ?? '') || 0
    if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && Date.now() - createdAt < options.maxAgeMs) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', outcome: null, reason: 'younger than maxAgeMs' })
      continue
    }
    const ownerPid = lease.ownerPid
    if (!options.force && isPidAlive(ownerPid)) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', outcome: null, reason: 'owning run ' + String(ownerPid) + ' is still alive' })
      continue
    }
    const proof = proveLeaseOwnership(lease, { inspector, signalSink })
    if (!proof.ok) {
      // A failed proof is never bypassed: the lease stays the ownership proof
      // and the diagnostic a later re-verified reap needs. A recorded instance
      // that now names a different process keeps the prior external outcome —
      // RESIDUAL or UNVERIFIABLE — never a positive cleanup.
      const outcome = proof.unavailableProblems.length > 0 ? CleanupOutcome.UNVERIFIABLE : CleanupOutcome.RESIDUAL
      const reason = [...proof.problems, ...proof.unavailableProblems].join('; ')
      preserveLeaseCleanup(lease, { outcome, reason, residualPids: proof.groupPids })
      results.push({
        leasePath,
        runId: lease.runId,
        status: 'unverified',
        outcome,
        reason,
        pid: lease.pid,
        profileDir: lease.profileDir,
        residualPids: proof.groupPids,
        unavailableProblems: proof.unavailableProblems,
      })
      continue
    }
    const pgid = Number.isInteger(lease.pgid) && lease.pgid > 0 ? lease.pgid : lease.pid
    const ownership = proof.ownership
    const attempts = []
    const signal = (name) => {
      const decision = ownership.escalate(name)
      attempts.push({
        signal: name,
        mode: decision.mode,
        pids: decision.signalledPids,
        unknownPids: decision.unknownPids,
        unverifiedPids: decision.unverifiedPids,
        enumerationAvailable: decision.enumerationAvailable,
      })
      return decision
    }
    signal('SIGTERM')
    let closure = await waitForClosure(ownership, inspector, proof.port, proof.browserWsPath ?? '', options.termTimeoutMs ?? 2000)
    // Escalate to KILL only while a proven recorded target remains — never
    // because the group is merely non-empty or an unknown listener exists.
    if (closure.clean !== true && closure.process.verifiedPids.length > 0) {
      signal('SIGKILL')
      closure = await waitForClosure(ownership, inspector, proof.port, proof.browserWsPath ?? '', options.killTimeoutMs ?? 2000)
    }
    let errors = []
    let status = 'residual'
    let outcome = closureOutcome(closure)
    if (outcome === CleanupOutcome.VERIFIED_CLEAN) {
      errors = cleanReapedArtifacts(lease)
      if (errors.length === 0) {
        status = 'reaped'
      } else {
        outcome = CleanupOutcome.CLEANUP_ERROR
      }
    }
    if (outcome !== CleanupOutcome.VERIFIED_CLEAN) {
      preserveLeaseCleanup(lease, { outcome, residualPids: closure.residualPids, unverifiedPids: closure.unverifiedPids, attempts, errors })
    }
    results.push({
      leasePath,
      runId: lease.runId,
      status,
      outcome,
      pid: lease.pid,
      pgid,
      profileDir: lease.profileDir,
      attempts,
      residualPids: closure.residualPids,
      unverifiedPids: closure.unverifiedPids,
      errors,
    })
  }
  return results
}

/**
 * Reap every stale run under a registry root (the targeted recovery for a
 * parent killed with SIGKILL). Runs whose owner is alive are skipped unless
 * force; only provably owned browsers are signalled and only a verified clean
 * reap deletes the profile and the lease.
 *
 * @param options - registry root, age guard, force flag, process inspector and signal sink.
 * @returns a bounded summary of every run and lease considered.
 */
export async function reapStaleBrowserRuns(options = {}) {
  const registryRoot = registryRootOf(options)
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const signalSink = options.signalSink ?? createSystemSignalSink()
  const summary = {
    registryRoot,
    scannedRuns: 0,
    reaped: [],
    skipped: [],
    unverified: [],
    removedRunDirs: [],
    outcomes: {
      [CleanupOutcome.VERIFIED_CLEAN]: 0,
      [CleanupOutcome.RESIDUAL]: 0,
      [CleanupOutcome.UNVERIFIABLE]: 0,
      [CleanupOutcome.CLEANUP_ERROR]: 0,
    },
    ok: true,
  }
  if (!existsSync(registryRoot)) return summary
  let entries
  try {
    entries = readdirSync(registryRoot)
  } catch {
    return summary
  }
  for (const entry of entries) {
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    const runDir = join(registryRoot, entry)
    const meta = readJson(join(runDir, 'run.json'))
    summary.scannedRuns += 1
    if (meta !== null) {
      const age = Date.now() - (Date.parse(meta.startedAt ?? '') || 0)
      if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && age < options.maxAgeMs) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'younger than maxAgeMs' })
        continue
      }
      if (!options.force && isPidAlive(meta.ownerPid)) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'owning run ' + String(meta.ownerPid) + ' is alive' })
        continue
      }
    }
    const results = await reapRunDir(runDir, { ...options, inspector, signalSink })
    for (const result of results) {
      if (result.outcome !== null && result.outcome !== undefined) summary.outcomes[result.outcome] += 1
      if (result.status === 'reaped' || result.status === 'metadata-only') summary.reaped.push(result)
      else if (result.status === 'unverified' || result.status === 'residual') summary.unverified.push(result)
      else summary.skipped.push(result)
    }
    try {
      const leftover = readdirSync(runDir)
      const leasesLeft = leftover.some(item => item.endsWith(LEASE_SUFFIX))
      const ownerGone = meta === null || !isPidAlive(meta.ownerPid) || options.force === true
      if (!leasesLeft && ownerGone) {
        rmSync(runDir, { recursive: true, force: true })
        summary.removedRunDirs.push(runDir)
      }
    } catch {
      // Directory already gone; nothing to remove.
    }
  }
  summary.ok = summary.unverified.length === 0
  return summary
}

/** Spawn one child process tracked by a run context; awaits its exit with an optional timeout. */
function spawnTracked(context, options) {
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    stdio: options.stdio ?? 'inherit',
  })
  if (context !== null && context !== undefined) context.trackChild(child, options.label ?? 'child')
  return child
}

/** Wait for one child process, optionally enforcing a timeout and killing it on expiry. */
async function waitForTrackedChild(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return { code: child.exitCode, signal: child.signalCode, timedOut: false }
  }
  const exit = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal, timedOut: false }))
  })
  if (!timeoutMs || timeoutMs <= 0) return await exit
  let timer = null
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ code: null, signal: null, timedOut: true }), timeoutMs)
  })
  const result = await Promise.race([exit, timeout])
  clearTimerIfSet(timer)
  return result
}

/**
 * Run one child of a runner with bounded lifetime and cleanup.
 *
 * The child is registered with the run context so a runner-level SIGINT or
 * SIGTERM terminates it even while it is awaited; on a timeout it is escalated
 * to SIGKILL and the call rejects with the timeout reason instead of hanging.
 *
 * @param context - the owning run context (or null).
 * @param options - command, args, cwd, env, stdio, label and timeout.
 * @returns the exit status.
 */
export async function runChildProcess(context, options) {
  const label = options.label ?? 'child'
  const child = spawnTracked(context, options)
  const result = await waitForTrackedChild(child, options.timeoutMs ?? 0)
  if (context !== null && context !== undefined) context.untrackChild(child)
  if (result.timedOut === true) {
    await terminateTrackedChild(child, { label, timeoutMs: 5000 })
    throw new Error(label + ' exceeded its ' + String(options.timeoutMs) + 'ms timeout and was terminated')
  }
  return result
}

/** Return a failure description when a cleanup report does not prove a full release. */
export function describeCleanupFailure(report, label = 'browser') {
  if (report !== null && report !== undefined && report.ok === true) return null
  return 'the managed browser resources are fully released (' + label + '): false — ' + summarizeCleanupReport(report)
}

/** Create one runner-owned browser run. */
export function createRunContext(options = {}) {
  return new RunContext(options)
}
