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
  readonly pid: number
  readonly startedAt: string
  readonly databasePath: string
}

/** Whether a process with this id exists. */
function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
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

  private closed = false

  private constructor(db: DatabaseSync, path: string, lockPath: string, applied: readonly number[]) {
    this.db = db
    this.path = path
    this.lockPath = lockPath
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
    acquireLock(lockPath, path, now)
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
      return new FusionDatabase(db, path, lockPath, applied)
    } catch (error) {
      if (db !== undefined) {
        try {
          db.close()
        } catch (closeError) {
          options.logger?.warn(`fusion mode: failed to close a rejected database handle: ${String(closeError)}`)
        }
      }
      releaseLock(lockPath)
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
    releaseLock(this.lockPath)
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

/** Take the single-writer lock, taking over only a provably stale lock. */
function acquireLock(lockPath: string, databasePath: string, now: () => Date): void {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockPath, 'wx', 0o600)
      try {
        const record: LockRecord = { pid: process.pid, startedAt: now().toISOString(), databasePath }
        writeSync(fd, JSON.stringify(record))
      } finally {
        closeSync(fd)
      }
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EEXIST') {
        throw new StorageUnavailableError('open-failed', `cannot create the fusion-mode write lock at ${lockPath}`, { cause: error })
      }
      const existing = readLock(lockPath)
      if (existing !== undefined && processAlive(existing.pid)) {
        throw new StorageUnavailableError(
          'locked',
          `the fusion-mode database at ${databasePath} is owned by live process ${existing.pid}; refusing to become a second writer`,
        )
      }
      // The owner is gone: the lock is stale. Removing it is safe because the
      // previous process can no longer write.
      try {
        unlinkSync(lockPath)
      } catch (unlinkError) {
        throw new StorageUnavailableError('locked', `cannot clear the stale fusion-mode write lock at ${lockPath}`, { cause: unlinkError })
      }
    }
  }
  throw new StorageUnavailableError('locked', `cannot acquire the fusion-mode write lock at ${lockPath}`)
}

/** Read a lock record, treating a malformed file as stale. */
function readLock(lockPath: string): LockRecord | undefined {
  try {
    const parsed = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<LockRecord>
    if (typeof parsed.pid !== 'number') return undefined
    return { pid: parsed.pid, startedAt: String(parsed.startedAt ?? ''), databasePath: String(parsed.databasePath ?? '') }
  } catch {
    return undefined
  }
}

/** Release the lock only when this process still owns it. */
function releaseLock(lockPath: string): void {
  const existing = readLock(lockPath)
  if (existing !== undefined && existing.pid !== process.pid) return
  try {
    unlinkSync(lockPath)
  } catch {
    // A missing lock file means the release already happened.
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
