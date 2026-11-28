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
 * @module @dsh-fusion-mode/host/infrastructure/persistence/sqlite/database
 */

import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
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

/** Acquire the takeover file that makes stale cleanup single-writer. */
function claimTakeover(lockPath: string, now: () => Date): void {
  const takeoverPath = `${lockPath}.takeover`
  const record: TakeoverRecord = { pid: process.pid, nonce: randomUUID(), startedAt: now().toISOString() }
  let fd: number | undefined
  try {
    fd = openSync(takeoverPath, 'wx', 0o600)
    writeSync(fd, JSON.stringify(record))
    fsyncSync(fd)
    return
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EEXIST') {
      throw new StorageUnavailableError('locked', `cannot claim the stale-lock cleanup at ${takeoverPath}`, { cause: error })
    }
    // Another process is cleaning the same stale lock. If its record says it is
    // gone and is parseable, this attempt clears its marker; anything unclear
    // must be reported instead of guessed.
    let prior: TakeoverRecord | undefined
    try {
      const parsed = JSON.parse(readFileSync(takeoverPath, 'utf8')) as Partial<TakeoverRecord>
      if (typeof parsed.pid === 'number' && typeof parsed.nonce === 'string') {
        prior = { pid: parsed.pid, nonce: parsed.nonce, startedAt: String(parsed.startedAt ?? '') }
      }
    } catch {
      prior = undefined
    }
    if (prior !== undefined && !processAlive(prior.pid)) {
      try {
        unlinkSync(takeoverPath)
      } catch {
        // A concurrent cleaner already removed the marker; the caller retries.
      }
      throw new StorageUnavailableError('locked', `another process is clearing the stale fusion-mode lock at ${lockPath}; retry the open`)
    }
    throw new StorageUnavailableError('locked', `another process is clearing the stale fusion-mode lock at ${lockPath}; retry the open`)
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // The record is written; a close failure is reported by the next observation.
      }
    }
  }
}

/** Clear one provably stale lock through the single-writer takeover protocol. */
function takeOverStaleLock(lockPath: string, stale: LockRecord, now: () => Date): void {
  claimTakeover(lockPath, now)
  try {
    const current = observeLock(lockPath)
    if (current.kind === 'absent') return
    if (current.kind === 'unreadable') {
      throw new StorageUnavailableError(
        'locked',
        `the fusion-mode lock at ${lockPath} cannot be interpreted (${current.detail}); refusing to take it over. Remove it manually only when no Host process is running`,
      )
    }
    if (current.record.nonce !== stale.nonce || current.record.pid !== stale.pid) {
      // Another process replaced the lock while this one prepared the cleanup.
      throw new StorageUnavailableError('locked', `the fusion-mode lock at ${lockPath} changed owner during takeover; retry the open`)
    }
    unlinkSync(lockPath)
  } finally {
    try {
      unlinkSync(`${lockPath}.takeover`)
    } catch {
      // Another process may have cleared the marker after this cleanup settled.
    }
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
