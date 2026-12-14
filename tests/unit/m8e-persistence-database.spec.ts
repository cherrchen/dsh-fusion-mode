/**
 * Fail-closed behaviour of the private database's lock and handle lifecycle.
 *
 * Every database, lock, backup and quarantine below is a real file. Only the
 * filesystem seams a healthy disk never produces — a raced hard link, a denied
 * inspection, a replaced witness — are injected through `node:fs`, so the
 * production decision, the published records and the remaining files stay real.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FUSION_APPLICATION_ID,
  FusionDatabase,
  StorageUnavailableError,
  assertFusionDatabase,
  assertQuickCheck,
  processAlive,
} from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'

const fsState = vi.hoisted(() => ({
  /** Value-returning overrides keyed by predicate; undefined delegates to the real call. */
  exists: null as null | ((path: string) => boolean | undefined),
  read: null as null | ((path: string) => string | Buffer | undefined),
  link: null as null | ((from: string, to: string) => 'handled' | undefined),
  open: null as null | ((path: string, flags: string | number) => void),
  unlink: null as null | ((path: string) => 'handled' | 'delete-then-fail' | undefined),
  stat: null as null | ((path: string) => void),
  lstat: null as null | ((path: string) => void),
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    existsSync: (path: string) => fsState.exists?.(path) ?? actual.existsSync(path),
    readFileSync: (path: string, options?: unknown) => fsState.read?.(path) ?? (actual.readFileSync as (path: string, options?: unknown) => string | Buffer)(path, options),
    linkSync: (from: string, to: string) => {
      const outcome = fsState.link?.(from, to)
      if (outcome === 'handled') return
      actual.linkSync(from, to)
    },
    openSync: (path: string, flags: string | number, mode?: number) => {
      fsState.open?.(path, flags)
      return actual.openSync(path, flags, mode)
    },
    unlinkSync: (path: string) => {
      const outcome = fsState.unlink?.(path)
      if (outcome === 'handled') return
      if (outcome === 'delete-then-fail') {
        // The inode disappears, but the caller never observes its own success.
        actual.unlinkSync(path)
        throw Object.assign(new Error('race'), { code: 'ENOENT' })
      }
      actual.unlinkSync(path)
    },
    statSync: (path: string, options?: unknown) => {
      fsState.stat?.(path)
      return actual.statSync(path, options as never)
    },
    lstatSync: (path: string, options?: unknown) => {
      fsState.lstat?.(path)
      return actual.lstatSync(path, options as never)
    },
  }
})

const dirs: string[] = []
const handles: FusionDatabase[] = []
const realProcessKill = process.kill

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-db-m8e-'))
  dirs.push(dir)
  return dir
}

function open(path: string, logger?: { warn(message: string): void; info(message: string): void }): FusionDatabase {
  const database = FusionDatabase.open({ path, logger })
  handles.push(database)
  return database
}

function createV1(path: string): void {
  const raw = new DatabaseSync(path)
  try {
    raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)').run('2026-11-28T00:00:00.000Z')
  } finally {
    raw.close()
  }
}

function staleLock(path: string, nonce = 'stale-nonce', extra: Record<string, unknown> = {}): void {
  writeFileSync(`${path}.lock`, JSON.stringify({ pid: 999999, nonce, startedAt: '2026-11-28T00:00:00.000Z', databasePath: path, ...extra }))
}

function failureOf(run: () => unknown): StorageUnavailableError {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(StorageUnavailableError)
    return error as StorageUnavailableError
  }
  throw new Error('expected the open to fail closed')
}

afterEach(() => {
  fsState.exists = null
  fsState.read = null
  fsState.link = null
  fsState.open = null
  fsState.unlink = null
  fsState.stat = null
  fsState.lstat = null
  Object.defineProperty(process, 'kill', { value: realProcessKill, configurable: true, writable: true, enumerable: true })
  vi.restoreAllMocks()
  while (handles.length > 0) {
    try {
      handles.pop()!.close()
    } catch {
      // already closed
    }
  }
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('lock observation', () => {
  it('refuses every unreadable ownership record instead of assuming its owner exited', () => {
    const variants: Array<[string, (path: string) => void]> = [
      ['', () => undefined],
      ['42', () => undefined],
      ['{"pid":"x"}', () => undefined],
      ['{"pid":0}', () => undefined],
      ['{"pid":1}', (path) => {
        const valid = `${path}.lock`
        writeFileSync(valid, JSON.stringify({ pid: 1, nonce: 'live', startedAt: 'x', databasePath: path }))
        fsState.read = candidate => candidate === valid ? (() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }) })() : undefined
      }],
    ]
    for (const [content, prepare] of variants) {
      const dir = tempDir()
      const path = join(dir, 'state.sqlite')
      writeFileSync(`${path}.lock`, content)
      prepare(path)
      const failure = failureOf(() => FusionDatabase.open({ path }))
      expect(failure.reason).toBe('locked')
      expect(failure.message).toMatch(/unreadable/)
      expect(existsSync(`${path}.lock`)).toBe(true)
      fsState.read = null
    }
  })

  it('treats a legacy lock without an instance identity as its live owner', () => {
    const path = join(tempDir(), 'state.sqlite')
    writeFileSync(`${path}.lock`, JSON.stringify({ pid: process.pid, nonce: 'legacy-live', startedAt: 'x', databasePath: path }))
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(failure.message).toMatch(/live process/)
    expect(JSON.parse(readFileSync(`${path}.lock`, 'utf8'))).toMatchObject({ nonce: 'legacy-live' })
  })

  it('refuses to reap a legacy lock record that carries no ownership nonce', () => {
    const path = join(tempDir(), 'state.sqlite')
    const record = JSON.stringify({ pid: 999999 })
    writeFileSync(`${path}.lock`, record)
    const failure = failureOf(() => FusionDatabase.open({ path }))
    // The record is readable but cannot prove it was observed, so cleanup fails closed.
    expect(failure.reason).toBe('locked')
    expect(readFileSync(`${path}.lock`, 'utf8')).toBe(record)
  })

  it('treats an unclassifiable liveness probe as alive', () => {
    Object.defineProperty(process, 'kill', {
      value: () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }) },
      configurable: true, writable: true, enumerable: true,
    })
    const path = join(tempDir(), 'state.sqlite')
    const database = open(path)
    expect(database.schemaVersion()).toBe(12)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { pid: number; processInstanceId?: string }
    expect(held.pid).toBe(process.pid)
    expect(held.processInstanceId).toBeTruthy()
  })

  it('fails closed when a takeover marker cannot be staged', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    fsState.open = candidate => {
      if (candidate.includes('.takeover.tmp-')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
  })

  it('fails the migration when a backup temporary cannot be opened', () => {
    const path = join(tempDir(), 'state.sqlite')
    createV1(path)
    fsState.open = candidate => {
      if (candidate.includes('backups') && candidate.includes('.tmp-')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('migration-failed')
  })

  it('wraps a lock publication failure that is not an ownership conflict', () => {
    fsState.open = candidate => {
      if (candidate.includes('.lock.tmp-')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    const failure = failureOf(() => FusionDatabase.open({ path: join(tempDir(), 'state.sqlite') }))
    expect(failure.reason).toBe('open-failed')
    expect(failure.message).toMatch(/cannot create the fusion-mode write lock/)
  })

  it('reports contention when every publication attempt loses the race', () => {
    fsState.link = (_from, to) => {
      if (to.endsWith('.lock')) throw Object.assign(new Error('exists'), { code: 'EEXIST' })
      return undefined
    }
    const failure = failureOf(() => FusionDatabase.open({ path: join(tempDir(), 'state.sqlite') }))
    expect(failure.reason).toBe('locked')
    expect(failure.message).toMatch(/cannot acquire the fusion-mode write lock/)
  })

  it('fails closed when the private directory cannot be inspected', () => {
    const dir = tempDir()
    fsState.lstat = candidate => {
      if (candidate === dir) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    const failure = failureOf(() => FusionDatabase.open({ path: join(dir, 'state.sqlite') }))
    expect(failure.reason).toBe('directory-unavailable')
    expect(failure.cause).toBeDefined()
  })
})

describe('stale-lock takeover reaping', () => {
  it('never deletes a lock it cannot witness', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    fsState.link = (from, to) => {
      if (to.includes('.witness-')) throw Object.assign(new Error('no witness'), { code: 'EMLINK' })
      return undefined
    }
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(failure.message).toMatch(/changed owner during takeover/)
    expect(existsSync(`${path}.lock`)).toBe(true)
  })

  it('never deletes a lock whose witnessed record changed', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    fsState.read = candidate => candidate.includes('.witness-') ? JSON.stringify({ pid: 4242, nonce: 'someone-else' }) : undefined
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(existsSync(`${path}.lock`)).toBe(true)
  })

  it('never deletes a lock whose inode cannot be compared', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    const lockPath = `${path}.lock`
    fsState.stat = candidate => {
      if (candidate === lockPath) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(existsSync(lockPath)).toBe(true)
  })

  it('reports a failed unlink as a raced owner instead of success', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    const lockPath = `${path}.lock`
    fsState.unlink = candidate => candidate === lockPath ? 'delete-then-fail' : undefined
    const database = open(path)
    expect(database.schemaVersion()).toBe(12)
    fsState.unlink = null
    expect(JSON.parse(readFileSync(lockPath, 'utf8'))).toMatchObject({ pid: process.pid })
  })

  it('stops cleanup cleanly when the marker was already released', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    staleLock(path)
    const database = FusionDatabase.open({
      path,
      faultInjection: {
        afterStaleLockReap: candidate => rmSync(`${candidate}.takeover`),
      },
    })
    handles.push(database)
    expect(database.schemaVersion()).toBe(12)
    expect(existsSync(`${path}.lock.takeover`)).toBe(false)
  })

  it('ignores a takeover marker that is no longer a complete ownership record', () => {
    const variants = ['{', '5', '{"pid":0,"nonce":"x"}', '{"pid":1}']
    for (const variant of variants) {
      const path = join(tempDir(), 'state.sqlite')
      staleLock(path)
      const database = FusionDatabase.open({
        path,
        faultInjection: {
          afterStaleLockReap: candidate => writeFileSync(`${candidate}.takeover`, variant),
        },
      })
      handles.push(database)
      expect(database.schemaVersion()).toBe(12)
    }
  })

  it('retries when the lock disappears between claim and re-observation', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    const lockPath = `${path}.lock`
    let observations = 0
    fsState.exists = candidate => {
      if (candidate !== lockPath) return undefined
      observations += 1
      return observations === 2 ? false : undefined
    }
    const database = open(path)
    expect(database.schemaVersion()).toBe(12)
    expect(observations).toBeGreaterThanOrEqual(3)
  })

  it('refuses a stale lock whose takeover marker already exists', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    writeFileSync(`${path}.lock.takeover`, JSON.stringify({ pid: 4242, nonce: 'another-cleaner', startedAt: 'x' }))
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(failure.message).toMatch(/takeover marker/)
    expect(existsSync(`${path}.lock`)).toBe(true)
    expect(existsSync(`${path}.lock.takeover`)).toBe(true)
  })

  it('refuses to reason about a lock that becomes unreadable during takeover', () => {
    const path = join(tempDir(), 'state.sqlite')
    staleLock(path)
    const lockPath = `${path}.lock`
    let reads = 0
    fsState.read = candidate => {
      if (candidate !== lockPath) return undefined
      reads += 1
      return reads === 1 ? undefined : ''
    }
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('locked')
    expect(existsSync(lockPath)).toBe(true)
  })
})

describe('open-protocol guards', () => {
  const fakeDatabase = (row: unknown): DatabaseSync => ({ prepare: () => ({ get: () => row }) }) as unknown as DatabaseSync

  it('answers liveness only for a positive integer pid', () => {
    expect(processAlive(0)).toBe(false)
    expect(processAlive(-1)).toBe(false)
    expect(processAlive(1.5)).toBe(false)
    expect(processAlive(process.pid)).toBe(true)
  })

  it('refuses a database whose quick_check row is missing or not ok', () => {
    let failure: StorageUnavailableError | undefined
    try {
      assertQuickCheck(fakeDatabase(undefined))
    } catch (error) {
      failure = error as StorageUnavailableError
    }
    expect(failure?.reason).toBe('corrupt')
    expect(failure?.message).toContain('no result')
    expect(() => assertQuickCheck(fakeDatabase({ quick_check: 'bad' }))).toThrow(StorageUnavailableError)
    expect(() => assertQuickCheck(fakeDatabase({ quick_check: 'ok' }))).not.toThrow()
  })

  it('refuses a foreign application id and accepts an unset or own id', () => {
    let failure: StorageUnavailableError | undefined
    try {
      assertFusionDatabase(fakeDatabase({ application_id: 123 }))
    } catch (error) {
      failure = error as StorageUnavailableError
    }
    expect(failure?.reason).toBe('not-a-fusion-database')
    expect(() => assertFusionDatabase(fakeDatabase(undefined))).not.toThrow()
    expect(() => assertFusionDatabase(fakeDatabase({ application_id: 0 }))).not.toThrow()
    expect(() => assertFusionDatabase(fakeDatabase({ application_id: FUSION_APPLICATION_ID }))).not.toThrow()
  })
})

describe('corruption and handle lifecycle', () => {
  it('refuses a database whose quick_check reports structural damage', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const first = open(path)
    first.close()
    handles.pop()
    const bytes = readFileSync(path)
    for (let index = 4096; index < 8192; index += 1) bytes[index] = 0
    writeFileSync(path, bytes)
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('corrupt')
    expect(failure.message).toMatch(/quick_check/)
  })

  it('reports a path that cannot even be opened as a database', () => {
    const path = join(tempDir(), 'state.sqlite')
    mkdirSync(path, { recursive: true })
    const failure = failureOf(() => FusionDatabase.open({ path }))
    expect(failure.reason).toBe('migration-failed')
  })

  it('logs a close failure of a rejected handle and still releases the lock', () => {
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const raw = new DatabaseSync(path)
    raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(99, 'x')
    raw.close()
    const warnings: string[] = []
    const close = vi.spyOn(DatabaseSync.prototype, 'close').mockImplementationOnce(() => { throw new Error('close refused') })
    try {
      const failure = failureOf(() => FusionDatabase.open({
        path,
        logger: { warn: message => { warnings.push(message) }, info: () => undefined },
      }))
      expect(failure.reason).toBe('schema-too-new')
    } finally {
      close.mockRestore()
    }
    expect(warnings.some(message => message.includes('close refused'))).toBe(true)
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('guards use-after-close and exposes open state', () => {
    const database = open(join(tempDir(), 'state.sqlite'))
    expect(database.isOpen).toBe(true)
    database.exec('SELECT 1')
    database.close()
    handles.pop()
    expect(database.isOpen).toBe(false)
    for (const use of [
      () => database.exec('SELECT 1'),
      () => database.prepare('SELECT 1'),
      () => database.transaction(() => undefined),
    ]) expect(() => use()).toThrow(StorageUnavailableError)
    // A second close is an idempotent no-op.
    expect(() => database.close()).not.toThrow()
  })

  it('does not remove a lock another acquisition now owns', () => {
    const path = join(tempDir(), 'state.sqlite')
    const database = open(path)
    writeFileSync(`${path}.lock`, JSON.stringify({ pid: process.pid, nonce: 'replacement-nonce', startedAt: 'x', databasePath: path }))
    database.close()
    handles.pop()
    expect(existsSync(`${path}.lock`)).toBe(true)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { nonce: string }
    expect(held.nonce).toBe('replacement-nonce')
  })

  it('tolerates a lock that already disappeared before close', () => {
    const path = join(tempDir(), 'state.sqlite')
    const database = open(path)
    unlinkSync(`${path}.lock`)
    expect(() => database.close()).not.toThrow()
    handles.pop()
  })
})
