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
 * @module @dsh-fusion-mode/host/infrastructure/persistence/sqlite/database
 */

import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { fsyncSync, linkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { StatementSync } from 'node:sqlite'
import { FUSION_SCHEMA_VERSION, FusionSchemaTooNewError, readSchemaVersion, runMigrations } from './migrations.ts'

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

/** Whether a process with this id exists; unknown errors are treated as alive. */
function processAlive(pid: number): boolean {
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
function reapObserved(path: string, expected: OwnershipRecord): boolean {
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
function takeOverStaleLock(lockPath: string, stale: LockRecord, now: () => Date): void {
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
    if (processAlive(current.record.pid)) {
      // The recorded owner is reachable again (or the pid was reused); never
      // delete a lock while its owner may still hold it.
      throw new StorageUnavailableError('locked', 'the fusion-mode lock at ' + lockPath + ' is still recorded to live process ' + current.record.pid + '; refusing to take it over')
    }
    if (reapObserved(lockPath, { pid: stale.pid, nonce: stale.nonce })) return
    if (observeLock(lockPath).kind === 'absent') return
    throw new StorageUnavailableError('locked', 'the fusion-mode lock at ' + lockPath + ' changed owner during takeover; retry the open')
  } finally {
    releaseTakeover(lockPath, takeover.nonce)
  }
}

/** Run SQLite's fast integrity check and refuse a corrupt file. */
function assertQuickCheck(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined
  if (row?.quick_check !== 'ok') {
    throw new StorageUnavailableError('corrupt', `the fusion-mode database failed SQLite quick_check: ${String(row?.quick_check ?? 'no result')}`)
  }
}

/** Refuse a SQLite file that belongs to another application. */
function assertFusionDatabase(db: DatabaseSync): void {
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
function acquireLock(lockPath: string, databasePath: string, now: () => Date): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const observation = observeLock(lockPath)
    if (observation.kind === 'absent') {
      const nonce = randomUUID()
      try {
        publishLock(lockPath, { pid: process.pid, nonce, startedAt: now().toISOString(), databasePath })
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
    if (processAlive(observation.record.pid)) {
      throw new StorageUnavailableError(
        'locked',
        `the fusion-mode database at ${databasePath} is owned by live process ${observation.record.pid}; refusing to become a second writer`,
      )
    }
    try {
      takeOverStaleLock(lockPath, observation.record, now)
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
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      chmodSync(dirname(path), 0o700)
    } catch (error) {
      throw new StorageUnavailableError('directory-unavailable', `cannot prepare the private database directory for ${path}`, { cause: error })
    }
    const lockPath = `${path}.lock`
    const lockNonce = acquireLock(lockPath, path, now)
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(path)
      db.exec('PRAGMA journal_mode = WAL')
      db.exec('PRAGMA synchronous = FULL')
      db.exec('PRAGMA foreign_keys = ON')
      db.exec('PRAGMA busy_timeout = 5000')
      chmodSync(path, 0o600)
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${path}${suffix}`
        if (existsSync(sidecar)) chmodSync(sidecar, 0o600)
      }
      assertQuickCheck(db)
      assertFusionDatabase(db)
      const applied = runMigrations(db, now)
      db.exec(`PRAGMA application_id = ${FUSION_APPLICATION_ID}`)
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${path}${suffix}`
        if (existsSync(sidecar)) chmodSync(sidecar, 0o600)
      }
      if (applied.length > 0) options.logger?.info(`fusion mode: applied schema migrations ${applied.join(', ')} at ${path}`)
      return new FusionDatabase(db, path, lockPath, lockNonce, applied)
    } catch (error) {
      if (db !== undefined) {
        try {
          db.close()
        } catch (closeError) {
          options.logger?.warn(`fusion mode: failed to close a rejected database handle: ${String(closeError)}`)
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
