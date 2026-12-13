import { createHash } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import { FusionDatabase, FUSION_APPLICATION_ID, RESTORE_OVERWRITE_CONFIRMATION, restorePreMigrationBackup, StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { FUSION_SCHEMA_VERSION, FusionSchemaTooNewError, MIGRATIONS, runMigrations } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'
import { recoverFusionState } from '../../packages/host/src/infrastructure/persistence/sqlite/recovery.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'

const dirs: string[] = []
const handles: FusionDatabase[] = []
const lstatOverrides = vi.hoisted(() => new Map<string, () => { isSymbolicLink(): boolean }>())

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    lstatSync: (path: string, ...options: unknown[]) => {
      const override = lstatOverrides.get(path)
      return override === undefined ? Reflect.apply(fs.lstatSync, undefined, [path, ...options]) : override()
    },
  }
})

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

function fixtureFileSymlink(target: string, path: string): void {
  try {
    symlinkSync(target, path, 'file')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EACCES')) throw error
    // Windows standard users may lack file-symlink creation rights. Exercise
    // the same lstat refusal for this exact pathname without elevating the test.
    lstatOverrides.set(path, () => ({ isSymbolicLink: () => true }))
  }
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
  lstatOverrides.clear()
  while (handles.length > 0) {
    try {
      handles.pop()!.close()
    } catch {
      // already closed by the test
    }
  }
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

/** Create a schema-v8 database with one v7 occurrence row and one legacy row. */
function createV8DatabaseWithApprovals(path: string): void {
  const raw = new DatabaseSync(path)
  try {
    raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    for (const migration of MIGRATIONS) {
      if (migration.version > 8) continue
      migration.apply(raw)
      raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, '2026-11-30T00:00:00.000Z')
    }
    raw.prepare(`INSERT INTO collaborations (
      lead_session_id, state_version, seq, epoch, phase, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`).run('lead-v8', 3, 3, 2, 'waiting-approval', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z')
    const insert = raw.prepare(`INSERT INTO approvals (
      lead_session_id, approval_id, native_approval_id, source_session_id, role, epoch,
      operation_fingerprint, state, title, summary, created_at, activation_id, tool_name,
      call_id, native_turn, state_updated_at, decision_command_id, decided_at,
      native_request_id, request_seq
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    insert.run('lead-v8', 'approval-v8', 'call-v8', 'sk-v8', 'sidekick', 2, 'fingerprint-v8', 'pending', 'v8 approval', 'v8 reason', '2026-11-30T00:00:00.000Z', 'act-v8', 'bash', 'call-v8', '1', '2026-11-30T00:00:00.000Z', null, null, 'request-v8', 10)
    insert.run('lead-v8', 'approval-legacy', 'call-legacy', 'sk-v8', 'sidekick', 2, 'fingerprint-legacy', 'pending', 'legacy approval', 'legacy reason', '2026-11-30T00:00:00.000Z', null, 'bash', 'call-legacy', null, '2026-11-30T00:00:00.000Z', null, null, null, null)
  } finally {
    raw.close()
  }
}

describe('private durable database (E1)', () => {
  it('creates its private directory, file and full schema on first open', () => {
    const dir = join(tempDir(), 'private')
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
      expect(statSync(dir).mode & 0o777).toBe(0o700)
    }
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
    expect(database.appliedMigrations).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const row = database.prepare('SELECT COUNT(*) AS count FROM ptc_tool_calls').get() as { count: number }
    expect(row.count).toBe(1)
    const legacy = database.prepare('SELECT session_id, lead_session_id FROM ptc_tool_calls').get() as { session_id: string; lead_session_id: string | null }
    expect(legacy.session_id).toBe('legacy-session')
    // The old row has no trustworthy domain and is not exposed to any domain.
    expect(legacy.lead_session_id).toBeNull()
    const store = new FusionStore(database)
    expect(store.listEvidence(brandAs<'LeadSessionId'>('legacy-session'))).toHaveLength(0)
  })

  it('writes a verified pre-migration backup before applying pending migrations', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    expect(database.appliedMigrations).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const backupDir = join(dir, 'backups')
    const names = readdirSync(backupDir)
    const backupName = names.find(name => name.endsWith('.sqlite'))
    const manifestName = names.find(name => name.endsWith('.sqlite.json'))
    expect(backupName).toBeDefined()
    expect(manifestName).toBe(backupName + '.json')
    const backupPath = join(backupDir, backupName!)
    const manifest = JSON.parse(readFileSync(join(backupDir, manifestName!), 'utf8'))
    const bytes = readFileSync(backupPath)
    expect(manifest.kind).toBe('fusion-pre-migration-backup')
    expect(manifest.databasePath).toBe(path)
    expect(manifest.backupPath).toBe(backupPath)
    expect(manifest.sourceSchemaVersion).toBe(1)
    expect(manifest.targetSchemaVersion).toBe(FUSION_SCHEMA_VERSION)
    expect(manifest.applicationId).toBe(FUSION_APPLICATION_ID)
    expect(manifest.bytes).toBe(bytes.length)
    expect(manifest.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    if (process.platform !== 'win32') expect(statSync(backupPath).mode & 0o777).toBe(0o600)
    const verify = new DatabaseSync(backupPath, { readOnly: true })
    try {
      expect((verify.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check).toBe('ok')
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
      expect((verify.prepare('SELECT COUNT(*) AS count FROM ptc_tool_calls').get() as { count: number }).count).toBe(1)
    } finally {
      verify.close()
    }
  })

  it('blocks migration when pre-migration backup publication fails and leaves the source database untouched', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    // A regular file at the backup-root path makes backup publication fail on
    // every supported platform without requiring a real full filesystem.
    writeFileSync(join(dir, 'backups'), 'backup root is not a directory')

    let failure: unknown
    try {
      FusionDatabase.open({ path }).close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('migration-failed')

    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
      expect((verify.prepare('SELECT COUNT(*) AS count FROM ptc_tool_calls').get() as { count: number }).count).toBe(1)
      expect((verify.prepare('SELECT arguments_json FROM ptc_tool_calls').get() as { arguments_json: string }).arguments_json).toBe('{"content":"M1-CANARY"}')
    } finally {
      verify.close()
    }
  })

  it('restores a verified pre-migration backup only with explicit confirmation', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    database.close()
    handles.pop()
    const backupDir = join(dir, 'backups')
    const backupName = readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!
    const backupPath = join(backupDir, backupName)

    const raw = new DatabaseSync(path)
    raw.prepare(`INSERT INTO ptc_tool_calls (
      session_id, sub_call_id, root_call_id, parent_call_id, tool_name, status,
      arguments_json, content_json, error_text, started_seq, settled_seq
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      'legacy-session', 'post-restore-canary', 'post-root', 'post-root', 'collab_communicate',
      'success', '{}', '[]', null, 20, 21,
    )
    raw.close()

    expect(() => restorePreMigrationBackup({ backupPath, confirmOverwrite: 'wrong' as never })).toThrow(StorageUnavailableError)
    const result = restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })
    expect(result.restoredSchemaVersion).toBe(1)
    expect(result.quarantinedPaths.length).toBeGreaterThan(0)
    expect(result.quarantinedPaths.every(quarantine => existsSync(quarantine))).toBe(true)

    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
      const rows = verify.prepare('SELECT sub_call_id FROM ptc_tool_calls ORDER BY sub_call_id').all() as Array<{ sub_call_id: string }>
      expect(rows.map(row => row.sub_call_id)).toEqual(['call-root:ptc:1'])
    } finally {
      verify.close()
    }

    const reopened = open(path)
    expect(reopened.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(reopened.appliedMigrations).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  it('refuses a static restore while a live writer owns the target', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    const backupDir = join(dir, 'backups')
    const backupPath = join(backupDir, readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!)
    try {
      restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })
      throw new Error('expected the live writer to block static restore')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('locked')
    }
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('refuses a tampered pre-migration backup before touching the target', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    database.close()
    handles.pop()
    const before = readFileSync(path)
    const backupDir = join(dir, 'backups')
    const backupPath = join(backupDir, readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!)
    const bytes = readFileSync(backupPath)
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0xff
    writeFileSync(backupPath, bytes)
    expect(() => restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })).toThrow(StorageUnavailableError)
    expect(readFileSync(path)).toEqual(before)
  })

  it('rejects mismatched backup metadata without touching or locking the destination', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    FusionDatabase.open({ path }).close()
    const before = readFileSync(path)
    const backupDir = join(dir, 'backups')
    const backupPath = join(backupDir, readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!)
    const manifestPath = `${backupPath}.json`
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const options = { backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION }

    const otherPath = join(dir, 'other.sqlite')
    expect(() => restorePreMigrationBackup({ ...options, targetPath: otherPath })).toThrow(/original database path/)
    expect(existsSync(otherPath)).toBe(false)

    writeFileSync(manifestPath, '{')
    expect(() => restorePreMigrationBackup(options)).toThrow(/manifest .* could not be read/)
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, kind: 'other' }))
    expect(() => restorePreMigrationBackup(options)).toThrow(/incomplete or not a fusion backup/)
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, backupPath: otherPath }))
    expect(() => restorePreMigrationBackup(options)).toThrow(/does not match the requested backup path/)
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, bytes: manifest.bytes + 1 }))
    expect(() => restorePreMigrationBackup(options)).toThrow(/not the manifest's/)
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, sourceSchemaVersion: manifest.sourceSchemaVersion + 1 }))
    expect(() => restorePreMigrationBackup(options)).toThrow(/does not match its manifest schema/)

    expect(readFileSync(path)).toEqual(before)
    expect(existsSync(`${path}.lock`)).toBe(false)
    expect(readdirSync(dir).some(name => name.includes('.pre-restore-'))).toBe(false)
  })

  it('migrates v8 approvals through v9, v10 and v11 and conservatively freezes undecidable rows', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV8DatabaseWithApprovals(path)
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual([9, 10, 11, 12])
    const store = new FusionStore(database)
    const before = store.listApprovals(brandAs<'LeadSessionId'>('lead-v8'))
    expect(before).toHaveLength(2)
    expect(before.every(row => row.operationSummary === '')).toBe(true)
    const coordinator = new FusionCoordinator({ store })
    const v8 = before.find(row => row.approvalId === 'approval-v8')!
    const legacy = before.find(row => row.approvalId === 'approval-legacy')!
    expect(coordinator.observationTokenOf(v8)).not.toBeNull()
    expect(coordinator.observationTokenOf(legacy)).toBeNull()
    recoverFusionState(store, { now: () => new Date('2026-11-30T00:00:00.000Z') })
    const after = store.listApprovals(brandAs<'LeadSessionId'>('lead-v8'))
    expect(after.every(row => row.state === 'uncertain')).toBe(true)
  })

  it('migrates a v10 database through v11 and v12 without losing historical task progress', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    // Build a real v10 database by applying every migration up to v10.
    const raw = new DatabaseSync(path)
    try {
      raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
      for (const migration of MIGRATIONS) {
        if (migration.version > 10) continue
        migration.apply(raw)
        raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, '2026-12-01T00:00:00.000Z')
      }
      raw.prepare('INSERT INTO collaborations (lead_session_id, state_version, seq, epoch, phase, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('lead-v10', 2, 2, 1, 'lead-active', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')
      raw.prepare(`INSERT INTO task_progress (
        lead_session_id, operation_key, plan_id, plan_task_id, batch_id, from_status, to_status,
        actor_session_id, actor_role, note, evidence_refs_json, batch_revision, payload_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        'lead-v10', 'op-v10', 'plan-v10', 'T1', null, 'pending', 'implemented',
        'lead-v10', 'lead', null, '[]', null, 'payload-v10', '2026-12-01T00:00:00.000Z',
      )
      raw.prepare(`INSERT INTO tool_evidence (
        lead_session_id, evidence_id, native_session_id, native_call_id, root_call_id, parent_call_id, sub_call_id,
        call_event_seq, result_event_seq, occurrence_seq, tool_name, category, arguments_json, result_json, error_text,
        result_status, completeness, content_hash, bytes, source_role, user_task_id, batch_id, activation_id,
        origin_known, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        'lead-v10', 'ev-v10', 'lead-v10', 'call-v10', 'root-v10', null, 'call-v10',
        10, 11, 1, 'bash', 'work', '{"command":"pnpm test"}', '{"exitCode":0}', null,
        'success', 'full', null, 32, 'lead', null, null, null,
        1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z',
      )
    } finally {
      raw.close()
    }
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual([11, 12])
    const store = new FusionStore(database)
    const row = store.transaction(brandAs<'LeadSessionId'>('lead-v10'), tx => tx.taskProgressByOperationKey('op-v10'))
    expect(row?.toStatus).toBe('implemented')
    // The original result of a historical row is unknown; it is never invented.
    expect(row?.taskRevision).toBeNull()
    // v12 provenance stays empty on every historical row: no content
    // generation, no causal proof and no observed plan revision is ever
    // backfilled by a migration guess.
    expect(row?.contentRevision ?? null).toBeNull()
    const evidence = store.transaction(brandAs<'LeadSessionId'>('lead-v10'), tx => tx.toolEvidenceByRefs(['ev-v10'])[0])
    expect(evidence).toBeDefined()
    expect(evidence?.originKnown).toBe(true)
    expect(evidence?.causalVerified).toBe(false)
    expect(evidence?.observedPlanRevision ?? null).toBeNull()
    database.close()
    handles.pop()
    // A reopened database is already current: no migration runs twice.
    const reopened = open(path)
    expect(reopened.appliedMigrations).toEqual([])
    expect(reopened.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('does not re-run migrations when reopened', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = FusionDatabase.open({ path })
    expect(first.appliedMigrations).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    first.close()
    const second = open(path)
    expect(second.appliedMigrations).toEqual([])
    expect(second.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('rejects a future schema at the migration entry point before applying any migration', () => {
    const db = new DatabaseSync(':memory:')
    const futureVersion = FUSION_SCHEMA_VERSION + 1
    try {
      db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
      db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(futureVersion, '2026-12-11T00:00:00.000Z')
      const before = db.prepare('SELECT name, sql FROM sqlite_schema ORDER BY name').all()

      expect(() => runMigrations(db)).toThrow(FusionSchemaTooNewError)
      expect(db.prepare('SELECT * FROM schema_migrations').all()).toEqual([
        { version: futureVersion, applied_at: '2026-12-11T00:00:00.000Z' },
      ])
      expect(db.prepare('SELECT name, sql FROM sqlite_schema ORDER BY name').all()).toEqual(before)
    } finally {
      db.close()
    }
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
    const probe = new DatabaseSync(path)
    try {
      expect(() => probe.prepare('SELECT 1').get()).toThrow()
    } finally {
      probe.close()
    }
  })

  it('refuses a database symlink instead of following it as the durable authority', () => {
    const dir = tempDir()
    const outside = join(dir, 'outside.sqlite')
    const path = join(dir, 'state.sqlite')
    const raw = new DatabaseSync(outside)
    raw.close()
    fixtureFileSymlink(outside, path)
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the database symlink to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('open-failed')
      expect((error as StorageUnavailableError).message).toMatch(/symbolic link/)
    }
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('refuses a symlinked final private directory instead of trusting replaceable path identity', () => {
    const dir = tempDir()
    const realDir = join(dir, 'real-private')
    const linkDir = join(dir, 'linked-private')
    mkdirSync(realDir, { recursive: true })
    symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      FusionDatabase.open({ path: join(linkDir, 'state.sqlite') })
      throw new Error('expected the symlinked private directory to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('directory-unavailable')
    }
  })

  it('refuses dangling database symlinks and hardlinked database files', () => {
    const dir = tempDir()
    const dangling = join(dir, 'dangling.sqlite')
    fixtureFileSymlink(join(dir, 'missing-target.sqlite'), dangling)
    try {
      FusionDatabase.open({ path: dangling })
      throw new Error('expected the dangling symlink to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('open-failed')
      expect((error as StorageUnavailableError).message).toMatch(/symbolic link/)
    }
    expect(existsSync(`${dangling}.lock`)).toBe(false)

    const original = join(dir, 'original.sqlite')
    const raw = new DatabaseSync(original)
    raw.close()
    const alias = join(dir, 'alias.sqlite')
    linkSync(original, alias)
    try {
      FusionDatabase.open({ path: alias })
      throw new Error('expected the hardlinked database to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('open-failed')
    }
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

  it('records process-instance identity and refuses a live matching owner even when the nonce is unknown', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { pid: number; processInstanceId?: string }
    expect(held.pid).toBe(process.pid)
    expect(typeof held.processInstanceId).toBe('string')
    expect(held.processInstanceId!.length).toBeGreaterThan(0)
    first.close()
    handles.pop()
    writeFileSync(`${path}.lock`, JSON.stringify({
      pid: process.pid,
      nonce: 'fabricated-live-nonce',
      startedAt: '2026-11-28T00:00:00.000Z',
      databasePath: path,
      processInstanceId: held.processInstanceId,
    }))
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the live matching process instance to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('locked')
    }
    writeFileSync(`${path}.lock`, JSON.stringify({
      pid: process.pid,
      nonce: 'stale-reused-pid-nonce',
      startedAt: '2026-11-28T00:00:00.000Z',
      databasePath: path,
      processInstanceId: 'definitely-not-the-current-process-instance',
    }))
    const second = open(path)
    expect(second.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
  })

  it('decouples native Sessions from a single activation in schema v3', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    const indexes = database.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'activation_intents'").all() as { name: string }[]
    expect(indexes.map(row => row.name)).toContain('activation_intents_active_unique')
    // The M2 global uniqueness is gone; the partial index admits history but
    // refuses two simultaneously effective activations of one Session.
    database.prepare(`INSERT INTO collaborations (
        lead_session_id, enabled, state_version, seq, epoch, phase, owner_session_id,
        active_user_task_id, active_batch_id, pending_handoff_id, stop_requested, stop_reason,
        reason_code, created_at, updated_at
      ) VALUES ('lead-v3', 1, 1, 1, 1, 'idle', NULL, NULL, NULL, NULL, 0, NULL, NULL, ?, ?)`).run(
      '2026-11-28T00:00:00.000Z', '2026-11-28T00:00:00.000Z',
    )
    const insert = (activationId: string, state: string): void => {
      database.prepare(`INSERT INTO activation_intents (
          lead_session_id, activation_id, native_session_id, source_session_id, role, strategy,
          route_json, continuation_id, user_task_id, batch_id, handoff_id, epoch, state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'sidekick', 'fresh', '{}', NULL, NULL, NULL, NULL, 1, ?, ?, ?)`).run(
        'lead-v3', activationId, 'sk-shared', 'lead-v3', state, '2026-11-28T00:00:00.000Z', '2026-11-28T00:00:00.000Z',
      )
    }
    insert('act-1', 'delivered')
    insert('act-2', 'delivered')
    insert('act-3', 'started')
    expect(() => insert('act-4', 'prepared')).toThrow()
  })

  it('refuses a lock whose ownership cannot be confirmed and takes over only a provably stale lock', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const lockPath = `${path}.lock`
    // An empty or partial write is not evidence that the previous owner exited.
    writeFileSync(lockPath, '')
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the unreadable lock to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('locked')
      expect((error as StorageUnavailableError).message).toMatch(/unreadable/)
    }
    expect(existsSync(lockPath)).toBe(true)
    // A parseable record naming a dead process is provably stale and may be
    // taken over; the record carries a per-acquisition nonce.
    writeFileSync(lockPath, JSON.stringify({ pid: 999999, nonce: 'stale-nonce', startedAt: '2026-11-28T00:00:00.000Z', databasePath: path }))
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    const held = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid: number; nonce: string }
    expect(held.pid).toBe(process.pid)
    expect(held.nonce).not.toBe('stale-nonce')
    database.close()
    handles.pop()
    // Normal release removes the lock so a later open succeeds.
    expect(existsSync(lockPath)).toBe(false)
    expect(() => FusionDatabase.open({ path }).close()).not.toThrow()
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
        pauseRequested: false,
        stopReason: null,
        pauseReason: null,
        convergence: 'idle',
        convergenceReason: null,
        reasonCode: null,
        createdAt: 'now',
        updatedAt: 'now',
      })
      throw new Error('injected failure after the first write')
    })).toThrow(/injected failure/)
    expect(store.getCollaboration(lead)).toBeUndefined()
    expect(store.listCollaborations()).toHaveLength(0)
  })

  it('refuses a database path whose inspection fails for a reason other than ENOENT', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const cause = Object.assign(new Error('test fixture denies database inspection'), { code: 'EACCES' })
    lstatOverrides.set(path, () => { throw cause })
    try {
      FusionDatabase.open({ path })
      throw new Error('expected the uninspectable database path to be refused')
    } catch (error) {
      expect(error).toBeInstanceOf(StorageUnavailableError)
      expect((error as StorageUnavailableError).reason).toBe('open-failed')
      expect((error as StorageUnavailableError).message).toMatch(/cannot inspect the database file/)
      expect((error as StorageUnavailableError).cause).toBe(cause)
    }
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('treats an existing empty schema_migrations table as schema zero and backs it up', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const raw = new DatabaseSync(path)
    try {
      raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    } finally {
      raw.close()
    }
    const database = open(path)
    expect(database.appliedMigrations).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    const backups = readdirSync(join(dir, 'backups'))
    const manifestName = backups.find(name => name.endsWith('.sqlite.json'))!
    const manifest = JSON.parse(readFileSync(join(dir, 'backups', manifestName), 'utf8'))
    // An empty version table is version zero, so the pre-migration image is
    // taken from the empty schema rather than from a later, guessed version.
    expect(manifest.sourceSchemaVersion).toBe(0)
    expect(manifest.targetSchemaVersion).toBe(FUSION_SCHEMA_VERSION)
  })

  it('quarantines WAL and SHM sidecars instead of deleting the previous image', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const database = open(path)
    database.close()
    handles.pop()
    const backupDir = join(dir, 'backups')
    const backupPath = join(backupDir, readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!)
    writeFileSync(`${path}-wal`, 'stray write-ahead log')
    writeFileSync(`${path}-shm`, 'stray shared-memory index')
    const result = restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })
    expect(result.quarantinedPaths).toHaveLength(3)
    const walQuarantine = result.quarantinedPaths.find(quarantine => quarantine.includes('-wal.pre-restore-'))
    const shmQuarantine = result.quarantinedPaths.find(quarantine => quarantine.includes('-shm.pre-restore-'))
    expect(walQuarantine).toBeDefined()
    expect(shmQuarantine).toBeDefined()
    expect(result.quarantinedPaths.every(quarantine => existsSync(quarantine))).toBe(true)
    // The previous sidecars are moved aside byte for byte, never deleted.
    expect(readFileSync(walQuarantine!, 'utf8')).toBe('stray write-ahead log')
    expect(readFileSync(shmQuarantine!, 'utf8')).toBe('stray shared-memory index')
    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
    } finally {
      verify.close()
    }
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
