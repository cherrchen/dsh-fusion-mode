/**
 * The plugin-private SQLite store (M1-D).
 *
 * The target Node runtime ships `node:sqlite`, so the plugin needs no native
 * dependency: this module owns its own database file under the DSH private data
 * directory, versions its schema with a monotonic counter, fails closed on an
 * unknown newer schema, and keeps every write in one short synchronous
 * transaction. M2 replaces the placeholder table with the domain schema; the
 * migration mechanics and the storage contract are what M1 fixes.
 *
 * @module @dsh-fusion-mode/host/sqlite
 */

import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { PtcToolCallEvidence } from './evidence.ts'

/** Highest schema version this build understands. */
export const EVIDENCE_SCHEMA_VERSION = 1

/** Raised when the database was written by a newer schema than this build knows. */
export class SqliteSchemaError extends Error {
  constructor(readonly found: number, readonly supported: number) {
    super(`fusion-mode database schema v${found} is newer than the supported v${supported}; refusing to modify it`)
    this.name = 'SqliteSchemaError'
  }
}

/** One durable evidence row, as stored. */
interface EvidenceRow {
  readonly session_id: string
  readonly sub_call_id: string
}

/**
 * A single-writer SQLite store for the M1 evidence index.
 *
 * Opening creates the private data directory (0700) and the database file
 * (0600) when absent, applies pending migrations, and verifies the recorded
 * schema version. Every mutation is one `BEGIN IMMEDIATE` transaction.
 */
export class EvidenceSqliteStore {
  private readonly db: DatabaseSync

  private constructor(database: DatabaseSync) {
    this.db = database
  }

  /**
   * Open (and migrate) the store at one private path.
   * @param path - absolute database file path.
   * @returns the opened store.
   * @throws {SqliteSchemaError} when the file records a newer schema version.
   */
  static open(path: string): EvidenceSqliteStore {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(path)
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('PRAGMA busy_timeout = 5000')
    // The parent directory is private; make the database itself owner-only even
    // when SQLite created it under a wider umask.
    chmodSync(path, 0o600)
    const store = new EvidenceSqliteStore(db)
    store.migrate()
    return store
  }

  /** Apply pending migrations and refuse a newer schema. */
  private migrate(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )`)
    const row = this.db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null } | undefined
    const current = row?.version ?? 0
    if (current > EVIDENCE_SCHEMA_VERSION) throw new SqliteSchemaError(current, EVIDENCE_SCHEMA_VERSION)
    if (current === 0) {
      this.transaction(() => {
        this.db.exec(`CREATE TABLE ptc_tool_calls (
          session_id TEXT NOT NULL,
          sub_call_id TEXT NOT NULL,
          root_call_id TEXT NOT NULL,
          parent_call_id TEXT NOT NULL,
          tool_name TEXT NOT NULL,
          status TEXT NOT NULL,
          arguments_json TEXT,
          content_json TEXT,
          error_text TEXT,
          started_seq INTEGER NOT NULL,
          settled_seq INTEGER,
          PRIMARY KEY (session_id, sub_call_id)
        )`)
        this.db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(EVIDENCE_SCHEMA_VERSION, new Date().toISOString())
      })
    }
  }

  /** Run one synchronous short transaction. */
  private transaction<T>(body: () => T): T {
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
   * Insert or update one paired evidence record.
   * @param record - normalized evidence.
   */
  upsert(record: PtcToolCallEvidence): void {
    this.transaction(() => {
      this.db.prepare(`INSERT INTO ptc_tool_calls (
          session_id, sub_call_id, root_call_id, parent_call_id, tool_name, status,
          arguments_json, content_json, error_text, started_seq, settled_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (session_id, sub_call_id) DO UPDATE SET
          status = excluded.status,
          content_json = excluded.content_json,
          error_text = excluded.error_text,
          settled_seq = excluded.settled_seq`).run(
        record.sessionId,
        record.subCallId,
        record.rootCallId,
        record.parentCallId,
        record.toolName,
        record.status,
        record.arguments === undefined ? null : JSON.stringify(record.arguments),
        record.content === undefined ? null : JSON.stringify(record.content),
        record.errorText ?? null,
        record.startedSeq,
        record.settledSeq ?? null,
      )
    })
  }

  /**
   * List one Session's stored calls in start order.
   * @param sessionId - Session to read.
   * @returns stored rows as plain objects.
   */
  list(sessionId: string): EvidenceRow[] {
    return this.db.prepare(`SELECT session_id, sub_call_id, tool_name, status, started_seq, settled_seq
      FROM ptc_tool_calls WHERE session_id = ? ORDER BY started_seq ASC`).all(sessionId) as unknown as EvidenceRow[]
  }

  /** Stored row count. */
  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM ptc_tool_calls').get() as { count: number }
    return row.count
  }

  /** Recorded schema version. */
  schemaVersion(): number {
    const row = this.db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null } | undefined
    return row?.version ?? 0
  }

  /** Close the database handle. */
  close(): void {
    this.db.close()
  }
}