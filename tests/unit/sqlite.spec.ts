import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import { FusionDatabase, FUSION_APPLICATION_ID, StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { FUSION_SCHEMA_VERSION } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'

const dirs: string[] = []
const handles: FusionDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-sqlite-'))
  dirs.push(dir)
  return dir
}

function open(path: string): FusionDatabase {
  const database = FusionDatabase.open({ path })
  handles.push(database)
  return database
}

/** Create the M1 v1 evidence database exactly as M1 shipped it. */
function createV1Database(path: string): void {
  const raw = new DatabaseSync(path)
  try {
    raw.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`)
    raw.exec(`CREATE TABLE ptc_tool_calls (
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
    raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)').run('2026-11-28T00:00:00.000Z')
    raw.prepare(`INSERT INTO ptc_tool_calls (
        session_id, sub_call_id, root_call_id, parent_call_id, tool_name, status,
        arguments_json, content_json, error_text, started_seq, settled_seq
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      'legacy-session', 'call-root:ptc:1', 'call-root', 'call-root', 'collab_communicate',
      'success', '{"content":"M1-CANARY"}', '[{"type":"text","text":"recorded"}]', null, 4, 5,
    )
  } finally {
    raw.close()
  }
}

afterEach(() => {
  while (handles.length > 0) {
    try {
      handles.pop()!.close()
    } catch {
      // already closed by the test
    }
  }
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('private durable database (E1)', () => {
  it('creates its private directory, file and full schema on first open', () => {
    const dir = join(tempDir(), 'private')
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual([1, 2])
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    // The domain tables are queried through the scoped store only.
    const store = new FusionStore(database)
    expect(store.listCollaborations()).toHaveLength(0)
    expect(store.listEvidence(brandAs<'LeadSessionId'>('anyone'))).toHaveLength(0)
  })

  it('migrates an M1 v1 database without losing retained PTC evidence', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual([2])
    const row = database.prepare('SELECT COUNT(*) AS count FROM ptc_tool_calls').get() as { count: number }
    expect(row.count).toBe(1)
    const legacy = database.prepare('SELECT session_id, lead_session_id FROM ptc_tool_calls').get() as { session_id: string; lead_session_id: string | null }
    expect(legacy.session_id).toBe('legacy-session')
    // The old row has no trustworthy domain and is not exposed to any domain.
    expect(legacy.lead_session_id).toBeNull()
    const store = new FusionStore(database)
    expect(store.listEvidence(brandAs<'LeadSessionId'>('legacy-session'))).toHaveLength(0)
  })

  it('does not re-run migrations when reopened', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = FusionDatabase.open({ path })
    expect(first.appliedMigrations).toEqual([1, 2])
    first.close()
    const second = open(path)
    expect(second.appliedMigrations).toEqual([])
    expect(second.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('refuses a schema newer than this build before any write', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = open(path)
    first.close()
    handles.pop()
    const raw = new DatabaseSync(path)
    raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(99, '2027-01-01T00:00:00.000Z')
    raw.close()
    expect(() => FusionDatabase.open({ path })).toThrow(StorageUnavailableError)
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      expect((error as StorageUnavailableError).reason).toBe('schema-too-new')
    }
    const verify = new DatabaseSync(path)
    const version = verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }
    verify.close()
    expect(version.version).toBe(99)
  })

  it('refuses a corrupt file instead of recreating it', () => {
    const dir = tempDir()
    const path = join(dir, 'garbage.sqlite')
    writeFileSync(path, 'not a database')
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the corrupt file to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect(['corrupt', 'open-failed', 'migration-failed']).toContain((error as StorageUnavailableError).reason)
    }
    expect(() => new DatabaseSync(path).prepare('SELECT 1').get()).toThrow()
  })

  it('refuses a SQLite file that belongs to another application', () => {
    const dir = tempDir()
    const path = join(dir, 'other.sqlite')
    const raw = new DatabaseSync(path)
    raw.exec('PRAGMA application_id = 12345')
    raw.exec('CREATE TABLE unrelated (id INTEGER)')
    raw.close()
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the foreign database to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('not-a-fusion-database')
    }
  })

  it('refuses a second live writer and takes over a provably stale lock', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = open(path)
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the second writer to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('locked')
    }
    first.close()
    handles.pop()
    const second = open(path)
    expect(second.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('rolls a failed migration back and leaves the previous version intact', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    // Pre-existing column makes the v2 ALTER TABLE fail mid-migration.
    const raw = new DatabaseSync(path)
    raw.exec('ALTER TABLE ptc_tool_calls ADD COLUMN lead_session_id TEXT')
    raw.close()
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the migration to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('migration-failed')
    }
    const verify = new DatabaseSync(path)
    try {
      const version = verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }
      expect(version.version).toBe(1)
      const tables = verify.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'collaborations'").all()
      expect(tables).toHaveLength(0)
      expect(verify.prepare('PRAGMA application_id').get()).toMatchObject({ application_id: 0 })
    } finally {
      verify.close()
    }
  })

  it('rolls back a scoped transaction that throws after its first write', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    const store = new FusionStore(database)
    const lead = brandAs<'LeadSessionId'>('lead-tx')
    expect(() => store.transaction(lead, tx => {
      tx.insertCollaboration({
        leadSessionId: lead,
        enabled: true,
        stateVersion: 1,
        seq: 1,
        epoch: 1,
        phase: 'idle',
        ownerSessionId: null,
        activeUserTaskId: null,
        activeBatchId: null,
        pendingHandoffId: null,
        stopRequested: false,
        stopReason: null,
        reasonCode: null,
        createdAt: 'now',
        updatedAt: 'now',
      })
      throw new Error('injected failure after the first write')
    })).toThrow(/injected failure/)
    expect(store.getCollaboration(lead)).toBeUndefined()
    expect(store.listCollaborations()).toHaveLength(0)
  })

  it('records the fusion application id and never exposes another domain', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    expect(database.prepare('PRAGMA application_id').get()).toMatchObject({ application_id: FUSION_APPLICATION_ID })
    const store = new FusionStore(database)
    expect(store.listRoleBindings('lead-x' as LeadSessionId)).toHaveLength(0)
    expect(store.listHandoffs('lead-x' as LeadSessionId)).toHaveLength(0)
    expect(store.listAuditEvents('lead-x' as LeadSessionId)).toHaveLength(0)
  })
})
