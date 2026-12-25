/**
 * The plugin-private SQLite database of the durable collaboration domain.
 *
 * One instance owns one database file, its private directory, its write lock,
 * and its schema migrations. The store is synchronous by design: every
 * mutation is one short `BEGIN IMMEDIATE` transaction with no asynchronous
 * work inside it, so SQLite write serialization is honest and the domain
 * command queue never holds the database while waiting on native effects.
 *
 * Opening fails closed. A missing directory, permission failure, corrupt file,
 * a database that belongs to something else, a newer schema, a lock held by a
 * live process, or a failed migration all produce
 * {@link StorageUnavailableError}; the caller must refuse Fusion business
 * operations instead of degrading to an in-memory collaboration domain. No code
 * path here deletes or recreates a database that could not be read.
 *
 * Stale cleanup is single-writer: only the process that published the exclusive
 * takeover marker may remove a stale main lock. An existing takeover marker is
 * never removed automatically, because it cannot be attributed to a later
 * acquisition; the open fails closed and reports the manual recovery path.
 *
 * @module @dsh-fusion-preset/host/infrastructure/persistence/sqlite/database
 */

import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { fsyncSync, linkSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import type { StatementSync } from 'node:sqlite'
import { FUSION_SCHEMA_VERSION, FusionSchemaTooNewError, readSchemaVersion, runMigrations } from './migrations.ts'
import { hardenWindowsPrivatePaths } from '../windows-private-acl.ts'

/** Stable identity stored in `PRAGMA application_id` (ASCII "FUSM"). */
export const FUSION_APPLICATION_ID = 0x4655534d

/** Why durable storage is unavailable. */
export type StorageFailureReason =
  | 'directory-unavailable'
  | 'open-failed'
  | 'locked'
  | 'corrupt'
  | 'not-a-fusion-database'
  | 'schema-too-new'
  | 'migration-failed'

/** Raised when the plugin-private database cannot serve as the domain authority. */
export class StorageUnavailableError extends Error {
  /** Stable failure code the service surfaces to callers. */
  readonly code = 'STORAGE_UNAVAILABLE' as const

  constructor(readonly reason: StorageFailureReason, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageUnavailableError'
  }
}

/** Logger the database uses for lifecycle diagnostics. */
export interface StorageLogger {
  /** Record a non-fatal lifecycle fact. */
  warn(message: string): void
  /** Record an informational lifecycle fact. */
  info(message: string): void
}

/** Options of one database open. */
export interface FusionDatabaseOptions {
  /** Absolute database file path inside a plugin-private directory. */
  readonly path: string
  /** Clock used for migration timestamps. */
  readonly now?: () => Date
  /** Optional logger; absence keeps the database silent. */
  readonly logger?: StorageLogger
  /** Deterministic lock fault-injection hooks used only by engineering lanes. */
  readonly faultInjection?: LockFaultInjectionHooks | undefined
}

/** Deterministic takeover fault-injection hooks. */
export interface LockFaultInjectionHooks {
  /** Runs after the stale main-lock unlink and before witness/takeover release. */
  readonly afterStaleLockReap?: ((lockPath: string) => void) | undefined
}

/** Contents of the single-writer lock file. */
interface LockRecord {
  /** Owning process id. */
  readonly pid: number
  /** Random per-acquisition identity; a stale takeover never publishes a different nonce. */
  readonly nonce: string
  /** UTC ISO acquisition time. */
  readonly startedAt: string
  /** Database path this lock protects. */
  readonly databasePath: string
  /** Platform process-instance identity captured at acquisition time; absent only in legacy locks. */
  readonly processInstanceId?: string | undefined
}

/** How one lock path may be interpreted. */
type LockObservation =
  | { readonly kind: 'absent' }
  | { readonly kind: 'valid'; readonly record: LockRecord }
  /** Present but not a complete, parseable ownership record: never evidence of an exited process. */
  | { readonly kind: 'unreadable'; readonly detail: string }

/** Takeover-file contents, used while clearing one provably stale lock. */
interface TakeoverRecord {
  /** Process attempting the cleanup. */
  readonly pid: number
  /** Cleanup identity. */
  readonly nonce: string
  /** UTC ISO cleanup start. */
  readonly startedAt: string
}

/** Process-instance observation used to distinguish a live owner from a reused pid. */
type ProcessInstanceObservation =
  | { readonly kind: 'dead' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'identified'; readonly instanceId: string }

function parseLinuxProcessInstance(pid: number): ProcessInstanceObservation {
  try {
    const stat = readFileSync('/proc/' + String(pid) + '/stat', 'utf8')
    const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)
    const startTicks = Number(fields[19])
    if (!Number.isInteger(startTicks) || startTicks <= 0) return { kind: 'unavailable' }
    const bootId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
    if (bootId.length === 0) return { kind: 'unavailable' }
    return { kind: 'identified', instanceId: 'linux:' + bootId + ':' + String(startTicks) }
  } catch (error) {
    return { kind: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'dead' : 'unavailable' }
  }
}

function parseDarwinProcessInstance(pid: number): ProcessInstanceObservation {
  try {
    const output = execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const start = output.trim().replace(/\s+/g, ' ')
    if (start.length === 0) return { kind: 'dead' }
    // macOS exposes one-second lstart through the stable system ps interface.
    // This is weaker than Linux/Windows creation ticks but strictly stronger
    // than pid-only liveness; the residual same-second reuse window is documented.
    return { kind: 'identified', instanceId: 'darwin-ps:' + start }
  } catch (error) {
    const status = (error as { status?: unknown }).status
    return { kind: status === 1 ? 'dead' : 'unavailable' }
  }
}

/** Decode WMIC output, which is UTF-16LE when redirected or piped. */
function decodeWmicOutput(output: Buffer): string {
  if (output.length >= 2 && output[0] === 0xff && output[1] === 0xfe) return output.subarray(2).toString('utf16le')
  const prefix = output.subarray(0, Math.min(output.length, 64))
  let zeroes = 0
  for (let index = 1; index < prefix.length; index += 2) if (prefix[index] === 0) zeroes += 1
  if (zeroes >= 8) return output.toString('utf16le').replace(/^\uFEFF/u, '')
  return output.toString('utf8').replace(/^\uFEFF/u, '')
}

/** Convert a WMI CIM datetime to the same UTC tick identity .NET exposes. */
function windowsCimDateTimeTicks(value: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{6})([+-]\d{3})$/u.exec(value)
  if (match === null) return null
  const [, year, month, day, hour, minute, second, microsecond, offsetText] = match
  const localMs = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
  const utcMs = localMs - Number(offsetText) * 60_000
  return ((BigInt(utcMs) + 62135596800000n) * 10000n + BigInt(microsecond!) * 10n).toString()
}

/** Try the low-cost native WMIC identity query before the PowerShell/CIM fallback. */
function parseWindowsProcessInstanceWmic(pid: number): ProcessInstanceObservation | null {
  try {
    const output = execFileSync('wmic.exe', [
      'process', 'where', '(ProcessId=' + String(pid) + ')',
      'get', 'CreationDate', '/format:list',
    ], { encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'] })
    const text = decodeWmicOutput(output)
    if (!/^CreationDate=/imu.test(text)) return { kind: 'dead' }
    const match = /^CreationDate=([^\r\n]+)$/imu.exec(text)
    if (match === null) return null
    const ticks = windowsCimDateTimeTicks(match[1]!.trim())
    return ticks === null ? null : { kind: 'identified', instanceId: 'win32:' + ticks }
  } catch {
    return null
  }
}

/**
 * Unprivileged identity probe: `Get-Process` answers with only the default
 * process-query right, so it works for standard users where WMI/CIM is denied.
 * The tick count is truncated to whole microseconds so the emitted identity
 * string matches the wmic/CIM probes for the same process.
 */
function parseWindowsProcessInstanceGetProcess(pid: number): ProcessInstanceObservation | null {
  const script = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($null -eq $p) { 'null' } else { try { $t = $p.StartTime.ToUniversalTime().Ticks; [string]($t - $t % 10) } catch { 'unavailable' } }`
  try {
    const output = execFileSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-Command',
      script,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (output === 'null') return { kind: 'dead' }
    if (output === 'unavailable' || !/^\d+$/u.test(output)) return null
    return { kind: 'identified', instanceId: 'win32:' + output }
  } catch {
    return null
  }
}

function parseWindowsProcessInstance(pid: number): ProcessInstanceObservation {
  const native = parseWindowsProcessInstanceGetProcess(pid)
  if (native !== null) return native
  const fast = parseWindowsProcessInstanceWmic(pid)
  if (fast !== null) return fast
  const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue | Select-Object -First 1; if ($null -eq $p) { 'null' } else { [pscustomobject]@{ creationTicks = [string]$p.CreationDate.ToUniversalTime().Ticks } | ConvertTo-Json -Compress }`
  try {
    const output = execFileSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-Command',
      script,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const parsed = JSON.parse(output.trim()) as { creationTicks?: unknown } | null
    if (parsed === null) return { kind: 'dead' }
    return typeof parsed.creationTicks === 'string' && parsed.creationTicks.length > 0
      ? { kind: 'identified', instanceId: 'win32:' + parsed.creationTicks }
      : { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** Read the strongest process-instance identity the supported platform exposes. */
function observeProcessInstance(pid: number): ProcessInstanceObservation {
  if (!processAlive(pid)) return { kind: 'dead' }
  if (process.platform === 'linux') return parseLinuxProcessInstance(pid)
  if (process.platform === 'darwin') return parseDarwinProcessInstance(pid)
  if (process.platform === 'win32') return parseWindowsProcessInstance(pid)
  return { kind: 'unavailable' }
}

/**
 * The own instance identity cannot change over the process lifetime, so the
 * win32 result — a ~2 s PowerShell spawn per probe — is cached for the whole
 * process. POSIX probes are plain file reads and stay uncached so simulated
 * process tables keep per-open semantics. Tests that swap the simulated
 * platform or probe routes reset through {@link resetProcessInstanceIdentityForTest}.
 */
let ownProcessInstanceId: string | undefined

/** @internal Test hook: clear the cached own-process identity between platform simulations. */
export function resetProcessInstanceIdentityForTest(): void {
  ownProcessInstanceId = undefined
}

/** The current process must be strongly identifiable before it may publish a lock. */
function currentProcessInstanceId(): string {
  if (process.platform === 'win32' && ownProcessInstanceId !== undefined) return ownProcessInstanceId
  const observation = observeProcessInstance(process.pid)
  if (observation.kind !== 'identified') {
    throw new StorageUnavailableError('open-failed', 'the current process instance identity cannot be proven on this platform; refusing to publish a pid-only writer lock')
  }
  if (process.platform === 'win32') ownProcessInstanceId = observation.instanceId
  return observation.instanceId
}

/**
 * Whether a valid lock record still names the same live process instance.
 * Legacy pid-only records and unavailable identity probes are both treated as
 * live: availability may suffer, but a possibly active writer is never stolen.
 */
function lockRecordNamesLiveOwner(record: LockRecord): boolean {
  if (!processAlive(record.pid)) return false
  if (record.processInstanceId === undefined) return true
  const observation = observeProcessInstance(record.pid)
  if (observation.kind === 'dead') return false
  if (observation.kind === 'unavailable') return true
  return observation.instanceId === record.processInstanceId
}

/** Whether a process with this id exists; unknown errors are treated as alive. */
/** @internal Testability guard; behavior is part of the lock protocol. */
export function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return false
    // EPERM and anything unclassifiable: conservatively treat the owner as alive.
    return true
  }
}

/** Read the lock state without modifying it. */
function observeLock(lockPath: string): LockObservation {
  if (!existsSync(lockPath)) return { kind: 'absent' }
  let raw: string
  try {
    raw = readFileSync(lockPath, 'utf8')
  } catch (error) {
    return { kind: 'unreadable', detail: 'the lock file could not be read: ' + String(error) }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { kind: 'unreadable', detail: 'the lock file is empty or is not complete JSON' }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { kind: 'unreadable', detail: 'the lock file does not contain an ownership object' }
  }
  const record = parsed as Partial<LockRecord>
  if (typeof record.pid !== 'number' || !Number.isInteger(record.pid) || record.pid <= 0) {
    return { kind: 'unreadable', detail: 'the lock file has no valid owner pid' }
  }
  return {
    kind: 'valid',
    record: {
      pid: record.pid,
      nonce: typeof record.nonce === 'string' && record.nonce.length > 0 ? record.nonce : '',
      startedAt: String(record.startedAt ?? ''),
      databasePath: String(record.databasePath ?? ''),
      processInstanceId: typeof record.processInstanceId === 'string' && record.processInstanceId.length > 0 ? record.processInstanceId : undefined,
    },
  }
}

/** Write one complete lock record to a private temporary file and publish it atomically. */
function publishLock(lockPath: string, record: LockRecord): void {
  const temporary = `${lockPath}.tmp-${record.nonce}`
  let fd: number | undefined
  try {
    fd = openSync(temporary, 'wx', 0o600)
    writeSync(fd, JSON.stringify(record))
    fsyncSync(fd)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  try {
    linkSync(temporary, lockPath)
  } catch (error) {
    throw new StorageUnavailableError('locked', `the fusion-mode database is already owned by another writer (lock at ${lockPath})`, { cause: error })
  } finally {
    try {
      unlinkSync(temporary)
    } catch {
      // A leftover private temp file is not an ownership record; the next open ignores it.
    }
  }
}

/** One ownership record read back from a marker file. */
interface OwnershipRecord {
  /** Owning process id. */
  readonly pid: number
  /** Per-acquisition identity. */
  readonly nonce: string
}

/** Read one marker file without modifying it. */
function observeRecord(path: string): OwnershipRecord | undefined {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const record = parsed as Partial<OwnershipRecord>
  if (typeof record.pid !== 'number' || !Number.isInteger(record.pid) || record.pid <= 0) return undefined
  if (typeof record.nonce !== 'string' || record.nonce.length === 0) return undefined
  return { pid: record.pid, nonce: record.nonce }
}

/** The takeover marker path of one lock path. */
function takeoverOf(lockPath: string): string {
  return lockPath + '.takeover'
}

/**
 * Publish one complete marker record through a private temporary file and an
 * atomic hard link, so a partially written record is never observable.
 * @param path - destination marker path.
 * @param record - record to publish.
 * @param onExists - error to throw when the destination already exists.
 */
function publishRecord(path: string, record: object, onExists: () => StorageUnavailableError): void {
  const temporary = path + '.tmp-' + randomUUID()
  let fd: number | undefined
  try {
    fd = openSync(temporary, 'wx', 0o600)
    writeSync(fd, JSON.stringify(record))
    fsyncSync(fd)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  try {
    linkSync(temporary, path)
  } catch {
    throw onExists()
  } finally {
    try {
      unlinkSync(temporary)
    } catch {
      // A leftover private temp file is not an ownership record; the next open ignores it.
    }
  }
}

/**
 * Take a private witness link to one file so its content can be read without
 * ever freeing the observed path.
 *
 * The path keeps its record for the whole verification, so a competing
 * publisher never loses an ownership record to a late cleaner: the cleaner
 * holds a second name for the exact inode it is about to judge.
 * @param path - file path.
 * @returns the witness path, or null when the file was already gone.
 */
function witness(path: string): string | null {
  const witnessed = path + '.witness-' + randomUUID()
  try {
    linkSync(path, witnessed)
    return witnessed
  } catch {
    return null
  }
}

/** Remove one private witness name. */
function releaseWitness(witnessed: string): void {
  try {
    unlinkSync(witnessed)
  } catch {
    // The witness name is already gone; this release is a no-op.
  }
}

/**
 * Clear one lock file that this process proved stale, without ever deleting a
 * record it did not observe.
 *
 * The protocol is witness, verify, then a single unlink:
 * 1. a hard link gives this process a second name for the current inode while
 *    the lock path keeps its own;
 * 2. the witnessed content must still be the record observed as stale;
 * 3. the witnessed inode must still be the one the lock path holds at that
 *    instant, and only then is the lock path removed by one unlink.
 *
 * A record replaced between observation and reaping therefore never leaves the
 * path: the mismatch is detected before any unlink and only the witness name is
 * dropped. POSIX offers no compare-and-unlink, so the residual exposure is the
 * single unlink syscall after the inode check, never an I/O or parse window.
 * @param path - lock path.
 * @param expected - record this process observed as stale.
 * @returns whether the lock file was cleared.
 */
function reapObserved(path: string, expected: OwnershipRecord, faultInjection?: LockFaultInjectionHooks): boolean {
  const witnessed = witness(path)
  if (witnessed === null) return false
  const moved = observeRecord(witnessed)
  const stillObserved = moved !== undefined && moved.pid === expected.pid && moved.nonce === expected.nonce
  if (!stillObserved) {
    releaseWitness(witnessed)
    return false
  }
  let same = false
  try {
    same = statSync(witnessed).ino === statSync(path).ino
  } catch {
    same = false
  }
  if (!same) {
    releaseWitness(witnessed)
    return false
  }
  try {
    unlinkSync(path)
  } catch {
    releaseWitness(witnessed)
    return false
  }
  faultInjection?.afterStaleLockReap?.(path)
  releaseWitness(witnessed)
  return true
}
/** Build the refusal reported when an existing takeover marker blocks cleanup. */
function refuseTakeover(lockPath: string): StorageUnavailableError {
  const takeoverPath = takeoverOf(lockPath)
  return new StorageUnavailableError(
    'locked',
    'the fusion-mode lock at ' + lockPath + ' is stale but its takeover marker ' + takeoverPath +
      ' already exists, so this process cannot own the stale cleanup. Confirm that no Host process is running, then remove ' +
      lockPath + ' and ' + takeoverPath + ' manually',
  )
}

/**
 * Acquire the exclusive takeover marker that makes stale cleanup single-writer.
 *
 * An existing marker is never observed, reaped or replaced: it was published by
 * another acquisition and this process cannot prove that cleanup is its own.
 * @param lockPath - path of the stale main lock to clean.
 * @param now - clock used for the marker timestamp.
 * @returns the marker record this acquisition owns and must release.
 * @throws {StorageUnavailableError} when a marker already exists; the reason is 'locked'.
 */
function claimTakeover(lockPath: string, now: () => Date): TakeoverRecord {
  const takeoverPath = takeoverOf(lockPath)
  const record: TakeoverRecord = { pid: process.pid, nonce: randomUUID(), startedAt: now().toISOString() }
  publishRecord(takeoverPath, record, () => refuseTakeover(lockPath))
  return record
}

/** Release the takeover marker only while this process still owns it. */
function releaseTakeover(lockPath: string, nonce: string): void {
  const takeoverPath = takeoverOf(lockPath)
  const current = observeRecord(takeoverPath)
  if (current === undefined || current.nonce !== nonce || current.pid !== process.pid) return
  try {
    unlinkSync(takeoverPath)
  } catch {
    // The marker was already gone; this release is a no-op.
  }
}

/**
 * Clear one provably stale lock through the single-writer takeover protocol.
 *
 * Only the process that published the takeover marker may reach the removal.
 * That ownership makes the residual removal window unreachable: while the
 * marker exists, a process that observes the stale main lock must first publish
 * the same marker and is refused, so no competing publisher can replace the
 * record while it is re-verified. Immediately before removal the recorded owner
 * is re-read and its pid re-checked; a lock that changed owner or became live is
 * never deleted. POSIX has no compare-and-unlink, so the exposure is the single
 * unlink syscall after the inode check, never an I/O or parse window.
 * @param lockPath - main lock path.
 * @param stale - record observed as stale by the acquisition loop.
 * @param now - clock used for the takeover marker.
 */
function takeOverStaleLock(lockPath: string, stale: LockRecord, now: () => Date, faultInjection?: LockFaultInjectionHooks): void {
  const takeover = claimTakeover(lockPath, now)
  try {
    const current = observeLock(lockPath)
    if (current.kind === 'absent') return
    if (current.kind === 'unreadable') {
      throw new StorageUnavailableError(
        'locked',
        'the fusion-mode lock at ' + lockPath + ' cannot be interpreted (' + current.detail + '); refusing to take it over. Remove it manually only when no Host process is running',
      )
    }
    if (current.record.nonce !== stale.nonce || current.record.pid !== stale.pid) {
      // Another process replaced the lock while this one prepared the cleanup.
      throw new StorageUnavailableError('locked', 'the fusion-mode lock at ' + lockPath + ' changed owner during takeover; retry the open')
    }
    if (lockRecordNamesLiveOwner(current.record)) {
      // The recorded owner is reachable again (or identity cannot be disproved);
      // never delete a lock while its owner may still hold it.
      throw new StorageUnavailableError('locked', 'the fusion-mode lock at ' + lockPath + ' is still recorded to live process ' + current.record.pid + '; refusing to take it over')
    }
    if (reapObserved(lockPath, { pid: stale.pid, nonce: stale.nonce }, faultInjection)) return
    if (observeLock(lockPath).kind === 'absent') return
    throw new StorageUnavailableError('locked', 'the fusion-mode lock at ' + lockPath + ' changed owner during takeover; retry the open')
  } finally {
    releaseTakeover(lockPath, takeover.nonce)
  }
}

/** Reject symlink or hardlink aliases for SQLite-owned storage files. */
function assertUnaliasedStorageFile(path: string, label: string): void {
  let stat
  try {
    stat = lstatSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw new StorageUnavailableError('open-failed', `cannot inspect the ${label} at ${path}`, { cause: error })
  }
  if (stat.isSymbolicLink()) {
    throw new StorageUnavailableError('open-failed', `the ${label} at ${path} is a symbolic link; refusing to follow it as durable storage`)
  }
  if (stat.isFile() && stat.nlink > 1) {
    throw new StorageUnavailableError('open-failed', `the ${label} at ${path} has ${stat.nlink} hard links; refusing shared-inode durable storage`)
  }
}

/** One non-mutating read of the recorded schema version. */
function peekSchemaVersion(db: DatabaseSync): number {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get() as { name?: string } | undefined
  if (table?.name !== 'schema_migrations') return 0
  const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null } | undefined
  return row?.version ?? 0
}

/** Manifest binding one pre-migration backup to its source database identity. */
export interface PreMigrationBackupManifest {
  /** Stable manifest kind. */
  readonly kind: 'fusion-pre-migration-backup'
  /** Manifest format version. */
  readonly manifestVersion: 1
  /** UTC creation time. */
  readonly createdAt: string
  /** Database path that was about to migrate. */
  readonly databasePath: string
  /** Absolute backup file path. */
  readonly backupPath: string
  /** Schema version contained in the backup. */
  readonly sourceSchemaVersion: number
  /** Schema version the opening binary was about to apply. */
  readonly targetSchemaVersion: number
  /** SQLite application id. */
  readonly applicationId: number
  /** Exact backup bytes. */
  readonly bytes: number
  /** SHA-256 of the exact backup bytes. */
  readonly sha256: string
}

/** Harden one private directory according to the platform privacy contract. */
function hardenPrivateDirectory(path: string): void {
  if (process.platform === 'win32') hardenWindowsPrivatePaths([path])
  else chmodSync(path, 0o700)
}

/** Harden private files according to the platform privacy contract. */
function hardenPrivateFiles(paths: readonly string[]): readonly string[] {
  const existing = paths.filter(path => existsSync(path))
  if (existing.length === 0) return []
  if (process.platform === 'win32') hardenWindowsPrivatePaths(existing)
  else for (const path of existing) chmodSync(path, 0o600)
  return existing
}

/** Write bytes atomically into private destinations, then harden them in one platform batch. */
function publishPrivateFiles(entries: readonly { readonly path: string; readonly bytes: Uint8Array }[]): void {
  const published: string[] = []
  const temporaries: string[] = []
  try {
    for (const entry of entries) {
      const temporary = `${entry.path}.tmp-${randomUUID()}`
      temporaries.push(temporary)
      let fd: number | undefined
      try {
        fd = openSync(temporary, 'wx', 0o600)
        writeSync(fd, entry.bytes)
        fsyncSync(fd)
      } finally {
        if (fd !== undefined) closeSync(fd)
      }
    }
    for (const [index, entry] of entries.entries()) {
      renameSync(temporaries[index] as string, entry.path)
      published.push(entry.path)
    }
    hardenPrivateFiles(published)
  } catch (error) {
    for (const path of published) {
      try {
        unlinkSync(path)
      } catch {
        // Preserve the original publication failure.
      }
    }
    for (const path of temporaries) {
      try {
        unlinkSync(path)
      } catch {
        // Preserve the original publication failure.
      }
    }
    throw error
  }
}

/** Write bytes atomically into one private destination with owner-only platform permissions. */
function publishPrivateFile(path: string, bytes: Uint8Array): void {
  publishPrivateFiles([{ path, bytes }])
}

/**
 * Serialize the current database image as the mandatory pre-migration backup.
 *
 * The single-writer lock is already held, so this snapshot cannot race another
 * Fusion writer. `DatabaseSync.serialize()` is SQLite's consistent database
 * image rather than a byte copy of a live file. Backup publication and an
 * independent quick_check both have to succeed before any migration may write;
 * failure blocks migration and leaves the source database untouched.
 */
function createPreMigrationBackup(db: DatabaseSync, path: string, sourceSchemaVersion: number, now: () => Date): PreMigrationBackupManifest {
  const bytes = (db as DatabaseSync & { serialize(): Uint8Array }).serialize()
  const backupRoot = join(dirname(path), 'backups')
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  hardenPrivateDirectory(backupRoot)
  const stamp = now().toISOString().replace(/[:.]/g, '-')
  const backupPath = join(backupRoot, `${basename(path)}.pre-v${sourceSchemaVersion}-to-v${FUSION_SCHEMA_VERSION}.${stamp}.${randomUUID()}.sqlite`)
  const manifest: PreMigrationBackupManifest = {
    kind: 'fusion-pre-migration-backup',
    manifestVersion: 1,
    createdAt: now().toISOString(),
    databasePath: path,
    backupPath,
    sourceSchemaVersion,
    targetSchemaVersion: FUSION_SCHEMA_VERSION,
    applicationId: FUSION_APPLICATION_ID,
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  publishPrivateFiles([
    { path: backupPath, bytes },
    { path: `${backupPath}.json`, bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n') },
  ])
  const verify = new DatabaseSync(backupPath, { readOnly: true })
  try {
    assertQuickCheck(verify)
    assertFusionDatabase(verify)
    const backupVersion = peekSchemaVersion(verify)
    if (backupVersion !== sourceSchemaVersion) {
      throw new Error(`backup schema version ${backupVersion} does not match source schema version ${sourceSchemaVersion}`)
    }
  } finally {
    verify.close()
  }
  return manifest
}

/** Run SQLite's fast integrity check and refuse a corrupt file. */
/** @internal Testability guard; behavior is part of the open protocol. */
export function assertQuickCheck(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined
  if (row?.quick_check !== 'ok') {
    throw new StorageUnavailableError('corrupt', `the fusion-mode database failed SQLite quick_check: ${String(row?.quick_check ?? 'no result')}`)
  }
}

/** Refuse a SQLite file that belongs to another application. */
/** @internal Testability guard; behavior is part of the open protocol. */
export function assertFusionDatabase(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA application_id').get() as { application_id?: number } | undefined
  const applicationId = row?.application_id ?? 0
  if (applicationId !== 0 && applicationId !== FUSION_APPLICATION_ID) {
    throw new StorageUnavailableError('not-a-fusion-database', `the file at this path is a SQLite database of application ${applicationId}, not fusion-mode`)
  }
}

/** Map an internal failure onto the stable fail-closed surface. */
function asStorageFailure(error: unknown, path: string): StorageUnavailableError {
  if (error instanceof StorageUnavailableError) return error
  if (error instanceof FusionSchemaTooNewError) {
    return new StorageUnavailableError('schema-too-new', error.message, { cause: error })
  }
  return new StorageUnavailableError('migration-failed', `the fusion-mode database at ${path} could not be opened or migrated`, { cause: error })
}

/** Convenience re-export for callers that compare versions without importing migrations. */
export { FUSION_SCHEMA_VERSION }
/** Take the single-writer lock, taking over only a provably stale lock. */
function acquireLock(lockPath: string, databasePath: string, now: () => Date, faultInjection?: LockFaultInjectionHooks): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const observation = observeLock(lockPath)
    if (observation.kind === 'absent') {
      const nonce = randomUUID()
      try {
        publishLock(lockPath, { pid: process.pid, nonce, startedAt: now().toISOString(), databasePath, processInstanceId: currentProcessInstanceId() })
        return nonce
      } catch (error) {
        if (error instanceof StorageUnavailableError) {
          pauseBetweenLockAttempts()
          continue
        }
        throw new StorageUnavailableError('open-failed', `cannot create the fusion-mode write lock at ${lockPath}`, { cause: error })
      }
    }
    if (observation.kind === 'unreadable') {
      // Empty, partial or otherwise unverifiable ownership is not evidence that
      // the previous owner exited. Never delete it automatically.
      throw new StorageUnavailableError(
        'locked',
        `the fusion-mode lock at ${lockPath} is unreadable (${observation.detail}); refusing to take it over. Remove the lock file manually only when no Host process is running`,
      )
    }
    if (lockRecordNamesLiveOwner(observation.record)) {
      throw new StorageUnavailableError(
        'locked',
        `the fusion-mode database at ${databasePath} is owned by live process ${observation.record.pid}; refusing to become a second writer`,
      )
    }
    try {
      takeOverStaleLock(lockPath, observation.record, now, faultInjection)
    } catch (error) {
      if (error instanceof StorageUnavailableError && error.reason === 'locked' && attempt >= 2) throw error
      // A concurrent cleaner may have won; retry the observation loop.
      pauseBetweenLockAttempts()
    }
  }
  throw new StorageUnavailableError('locked', `cannot acquire the fusion-mode write lock at ${lockPath}`)
}

/** Small synchronous pause so concurrent stale-lock cleaners do not spin hot. */
function pauseBetweenLockAttempts(): void {
  const shared = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(shared), 0, 0, 5)
}

/** Release the lock only when this acquisition still owns it. */
function releaseLock(lockPath: string, nonce: string): void {
  const observation = observeLock(lockPath)
  if (observation.kind !== 'valid') return
  if (observation.record.pid !== process.pid || observation.record.nonce !== nonce) return
  try {
    unlinkSync(lockPath)
  } catch {
    // A missing lock file means the release already happened.
  }
}

/** Required explicit token for replacing a database with a backup. */
export const RESTORE_OVERWRITE_CONFIRMATION = 'REPLACE_EXISTING_FUSION_DATABASE' as const

/** Options of one static pre-migration backup restore. */
export interface RestorePreMigrationBackupOptions {
  /** Absolute path of the backup file whose sibling `.json` manifest is authoritative. */
  readonly backupPath: string
  /** Target database path; when present it must be the manifest's original database path. */
  readonly targetPath?: string
  /** Explicit overwrite token. Static restore is never implicit. */
  readonly confirmOverwrite: typeof RESTORE_OVERWRITE_CONFIRMATION
  /** Clock used for quarantine names. */
  readonly now?: () => Date
  /** Optional logger. */
  readonly logger?: StorageLogger
}

/** Result of one successful static restore. */
export interface StaticRestoreResult {
  /** Restored database path. */
  readonly targetPath: string
  /** Backup file that was restored. */
  readonly backupPath: string
  /** Schema version contained in the restored image. */
  readonly restoredSchemaVersion: number
  /** Previous database files moved aside rather than deleted. */
  readonly quarantinedPaths: readonly string[]
}

function samePath(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const resolved = resolve(value)
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  return normalize(left) === normalize(right)
}

function readBackupManifest(backupPath: string): PreMigrationBackupManifest {
  const manifestPath = `${backupPath}.json`
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    throw new StorageUnavailableError('open-failed', `the pre-migration backup manifest at ${manifestPath} could not be read`, { cause: error })
  }
  const manifest = parsed as Partial<PreMigrationBackupManifest>
  if (manifest.kind !== 'fusion-pre-migration-backup' || manifest.manifestVersion !== 1
    || typeof manifest.databasePath !== 'string' || typeof manifest.backupPath !== 'string'
    || typeof manifest.createdAt !== 'string' || typeof manifest.sha256 !== 'string'
    || typeof manifest.bytes !== 'number' || typeof manifest.sourceSchemaVersion !== 'number'
    || typeof manifest.targetSchemaVersion !== 'number' || manifest.applicationId !== FUSION_APPLICATION_ID) {
    throw new StorageUnavailableError('open-failed', `the pre-migration backup manifest at ${manifestPath} is incomplete or not a fusion backup`)
  }
  if (!samePath(manifest.backupPath, backupPath)) {
    throw new StorageUnavailableError('open-failed', `the pre-migration backup manifest at ${manifestPath} does not match the requested backup path`)
  }
  return manifest as PreMigrationBackupManifest
}

function validateBackupBytes(backupPath: string, manifest: PreMigrationBackupManifest): Uint8Array {
  const bytes = readFileSync(backupPath)
  if (bytes.byteLength !== manifest.bytes) {
    throw new StorageUnavailableError('corrupt', `the pre-migration backup at ${backupPath} has ${bytes.byteLength} bytes, not the manifest's ${manifest.bytes}`)
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== manifest.sha256) {
    throw new StorageUnavailableError('corrupt', `the pre-migration backup at ${backupPath} does not match its manifest SHA-256`)
  }
  const verify = new DatabaseSync(backupPath, { readOnly: true })
  try {
    assertQuickCheck(verify)
    assertFusionDatabase(verify)
    const version = peekSchemaVersion(verify)
    if (version !== manifest.sourceSchemaVersion) {
      throw new StorageUnavailableError('corrupt', `the pre-migration backup schema v${version} does not match its manifest schema v${manifest.sourceSchemaVersion}`)
    }
  } finally {
    verify.close()
  }
  return bytes
}

/**
 * Restore one verified pre-migration backup into its original database path.
 *
 * This is a static disaster-recovery primitive, not a hot rollback mechanism:
 * it requires the explicit overwrite token, acquires the normal single-writer
 * lock, refuses a live writer, moves the current database and WAL/SHM sidecars
 * aside instead of deleting them, publishes the verified image atomically, and
 * validates the result before releasing the lock. No business operation calls
 * this automatically.
 */
export function restorePreMigrationBackup(options: RestorePreMigrationBackupOptions): StaticRestoreResult {
  if (options.confirmOverwrite !== RESTORE_OVERWRITE_CONFIRMATION) {
    throw new StorageUnavailableError('open-failed', 'static restore requires the explicit REPLACE_EXISTING_FUSION_DATABASE confirmation token')
  }
  const backupPath = resolve(options.backupPath)
  const manifest = readBackupManifest(backupPath)
  const targetPath = resolve(options.targetPath ?? manifest.databasePath)
  if (!samePath(targetPath, manifest.databasePath)) {
    throw new StorageUnavailableError('open-failed', 'static restore currently requires the backup to be restored to its original database path')
  }
  const bytes = validateBackupBytes(backupPath, manifest)
  const now = options.now ?? (() => new Date())
  mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 })
  const lockPath = `${targetPath}.lock`
  const lockNonce = acquireLock(lockPath, targetPath, now)
  const quarantined: { original: string; path: string }[] = []
  let restorePublished = false
  try {
    const stamp = now().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID()
    for (const suffix of ['', '-wal', '-shm']) {
      const current = `${targetPath}${suffix}`
      if (!existsSync(current)) continue
      const quarantine = `${current}.pre-restore-${stamp}${suffix === '' ? '.sqlite' : ''}`
      renameSync(current, quarantine)
      quarantined.push({ original: current, path: quarantine })
    }
    publishPrivateFile(targetPath, bytes)
    restorePublished = true
    const verify = new DatabaseSync(targetPath, { readOnly: true })
    try {
      assertQuickCheck(verify)
      assertFusionDatabase(verify)
      const version = peekSchemaVersion(verify)
      if (version !== manifest.sourceSchemaVersion) {
        throw new StorageUnavailableError('corrupt', `the restored database schema v${version} does not match the backup schema v${manifest.sourceSchemaVersion}`)
      }
    } finally {
      verify.close()
    }
    options.logger?.info(`fusion mode: restored pre-migration backup ${backupPath} to ${targetPath}`)
    return {
      targetPath,
      backupPath,
      restoredSchemaVersion: manifest.sourceSchemaVersion,
      quarantinedPaths: quarantined.map(entry => entry.path),
    }
  } catch (error) {
    // Conservative rollback: if publication never completed and the previous
    // files are still quarantined, put them back. A partial restored target is
    // never silently treated as authoritative.
    if (restorePublished !== true && !existsSync(targetPath)) {
      for (const { original, path } of quarantined.reverse()) {
        try {
          renameSync(path, original)
        } catch {
          // Preserve the original restore failure; manual recovery evidence remains.
        }
      }
    }
    throw asStorageFailure(error, targetPath)
  } finally {
    releaseLock(lockPath, lockNonce)
  }
}

/**
 * The opened plugin database. Call {@link FusionDatabase.close} exactly once
 * from the owning plugin effect so WAL files are checkpointed and the write
 * lock released.
 */
export class FusionDatabase {
  /** Absolute database file path. */
  readonly path: string

  /** Versions applied by this particular open. */
  readonly appliedMigrations: readonly number[]

  private readonly db: DatabaseSync

  private readonly lockPath: string

  private readonly lockNonce: string

  private closed = false

  private constructor(db: DatabaseSync, path: string, lockPath: string, lockNonce: string, applied: readonly number[]) {
    this.db = db
    this.path = path
    this.lockPath = lockPath
    this.lockNonce = lockNonce
    this.appliedMigrations = applied
  }

  /**
   * Open (and migrate) the plugin database at one private path.
   * @param options - target path, clock and optional logger.
   * @returns the opened database.
   * @throws {StorageUnavailableError} for every fail-closed condition.
   */
  static open(options: FusionDatabaseOptions): FusionDatabase {
    const { path } = options
    const now = options.now ?? (() => new Date())
    try {
      const directory = dirname(path)
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      const directoryStat = lstatSync(directory)
      if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
        throw new StorageUnavailableError('directory-unavailable', `the private database directory ${directory} is a symbolic link or not a directory`)
      }
      hardenPrivateDirectory(directory)
      assertUnaliasedStorageFile(path, 'database file')
      assertUnaliasedStorageFile(`${path}-wal`, 'SQLite WAL file')
      assertUnaliasedStorageFile(`${path}-shm`, 'SQLite SHM file')
    } catch (error) {
      if (error instanceof StorageUnavailableError) throw error
      throw new StorageUnavailableError('directory-unavailable', `cannot prepare the private database directory for ${path}`, { cause: error })
    }
    const lockPath = `${path}.lock`
    const preOpenSize = existsSync(path) ? statSync(path).size : 0
    const lockNonce = acquireLock(lockPath, path, now, options.faultInjection)
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(path)
      db.exec('PRAGMA journal_mode = WAL')
      db.exec('PRAGMA synchronous = FULL')
      db.exec('PRAGMA foreign_keys = ON')
      db.exec('PRAGMA busy_timeout = 5000')
      const hardenedAtOpen = hardenPrivateFiles([path, `${path}-wal`, `${path}-shm`])
      assertUnaliasedStorageFile(path, 'database file')
      assertUnaliasedStorageFile(`${path}-wal`, 'SQLite WAL file')
      assertUnaliasedStorageFile(`${path}-shm`, 'SQLite SHM file')
      assertQuickCheck(db)
      assertFusionDatabase(db)
      const sourceSchemaVersion = peekSchemaVersion(db)
      if (sourceSchemaVersion > FUSION_SCHEMA_VERSION) throw new FusionSchemaTooNewError(sourceSchemaVersion, FUSION_SCHEMA_VERSION)
      if (preOpenSize > 0 && sourceSchemaVersion < FUSION_SCHEMA_VERSION) {
        const backup = createPreMigrationBackup(db, path, sourceSchemaVersion, now)
        options.logger?.info(`fusion mode: pre-migration backup written to ${backup.backupPath} (schema v${sourceSchemaVersion}, sha256 ${backup.sha256})`)
      }
      const applied = runMigrations(db, now)
      db.exec(`PRAGMA application_id = ${FUSION_APPLICATION_ID}`)
      hardenPrivateFiles([path, `${path}-wal`, `${path}-shm`].filter(candidate => !hardenedAtOpen.includes(candidate)))
      if (applied.length > 0) options.logger?.info(`fusion mode: applied schema migrations ${applied.join(', ')} at ${path}`)
      return new FusionDatabase(db, path, lockPath, lockNonce, applied)
    } catch (error) {
      if (db !== undefined) {
        try {
          db.close()
        } catch (closeError) {
          options.logger?.warn(`fusion mode: failed to close a rejected database handle: ${String(closeError)}`)
          try {
            db.close()
          } catch {
            // A close that refuses twice leaves the handle to process teardown.
          }
        }
      }
      releaseLock(lockPath, lockNonce)
      throw asStorageFailure(error, path)
    }
  }

  /** Recorded schema version. */
  schemaVersion(): number {
    return readSchemaVersion(this.db)
  }

  /**
   * Run one synchronous short transaction.
   * @param body - synchronous state changes; must not await or perform native effects.
   * @returns the body's value after the commit succeeded.
   */
  transaction<T>(body: () => T): T {
    this.assertOpen()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = body()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Prepare one statement. Only the persistence layer may call this; the raw
   * handle never leaves the infrastructure module.
   * @param sql - statement text.
   * @returns the prepared synchronous statement.
   */
  prepare(sql: string): StatementSync {
    this.assertOpen()
    return this.db.prepare(sql)
  }

  /**
   * Execute one statement batch.
   * @param sql - SQL text.
   */
  exec(sql: string): void {
    this.assertOpen()
    this.db.exec(sql)
  }

  /** Close the handle, checkpoint the WAL and release the write lock. */
  close(): void {
    if (this.closed) return
    this.closed = true
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      // A failed checkpoint on a closing handle must not mask the shutdown path;
      // SQLite recovers the WAL on the next open.
    }
    this.db.close()
    releaseLock(this.lockPath, this.lockNonce)
  }

  /** Whether the handle is still open. */
  get isOpen(): boolean {
    return !this.closed
  }

  /** Guard every public access against use-after-close. */
  private assertOpen(): void {
    if (this.closed) throw new StorageUnavailableError('open-failed', 'the fusion-mode database handle is closed')
  }
}
