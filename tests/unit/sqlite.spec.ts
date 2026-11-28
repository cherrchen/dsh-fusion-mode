import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { EVIDENCE_SCHEMA_VERSION, EvidenceSqliteStore, SqliteSchemaError } from '../../packages/host/src/sqlite.ts'

const record = (overrides = {}) => ({
  sessionId: 'session-a',
  rootCallId: 'call-root',
  parentCallId: 'call-root',
  subCallId: 'call-root:ptc:1',
  toolName: 'collab_communicate',
  arguments: { content: 'CANARY' },
  status: 'success' as const,
  content: [{ type: 'text' as const, text: 'recorded' }],
  startedSeq: 4,
  settledSeq: 5,
  ...overrides,
})

describe('private SQLite evidence store', () => {
  it('creates its private file, migrates once, and survives a reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-sqlite-'))
    const path = join(dir, 'evidence.sqlite')
    try {
      const first = EvidenceSqliteStore.open(path)
      expect(first.schemaVersion()).toBe(EVIDENCE_SCHEMA_VERSION)
      first.upsert(record())
      first.upsert(record({ subCallId: 'call-root:ptc:2', toolName: 'collab_handoff', status: 'pending', settledSeq: undefined, content: undefined }))
      expect(first.count()).toBe(2)
      // Re-upserting the settled result of the pending call must update in place.
      first.upsert(record({ subCallId: 'call-root:ptc:2', toolName: 'collab_handoff' }))
      expect(first.list('session-a')).toHaveLength(2)
      expect(first.list('session-a').map(row => row.status)).toEqual(['success', 'success'])
      first.close()

      const reopened = EvidenceSqliteStore.open(path)
      expect(reopened.count()).toBe(2)
      expect(reopened.schemaVersion()).toBe(EVIDENCE_SCHEMA_VERSION)
      reopened.close()
      // The private database is owner-read/write only.
      expect(statSync(path).mode & 0o777).toBe(0o600)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails closed on a schema newer than this build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-sqlite-'))
    const path = join(dir, 'evidence.sqlite')
    try {
      const first = EvidenceSqliteStore.open(path)
      first.close()
      const raw = new DatabaseSync(path)
      raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(99, new Date().toISOString())
      raw.close()
      expect(() => EvidenceSqliteStore.open(path)).toThrow(SqliteSchemaError)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('ignores a corrupt pre-existing file instead of pretending success', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-sqlite-'))
    const path = join(dir, 'garbage.sqlite')
    try {
      writeFileSync(path, 'not a database')
      expect(() => EvidenceSqliteStore.open(path)).toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
