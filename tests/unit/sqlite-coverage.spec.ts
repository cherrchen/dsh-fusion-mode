/**
 * Fail-closed paths of the private SQLite authority.
 *
 * The shipped spec covers a normal open on the host platform. This spec drives
 * the branches that host cannot reach on macOS: the platform process-instance
 * decoders (Linux /proc, Windows WMIC and CIM, darwin's ps status mapping), the
 * Windows owner-only ACL hardening, stale-lock takeover races, and the staged
 * backup publication / static-restore rollback paths.
 *
 * Every database, lock file, backup and quarantine is real. Three seams are
 * substituted because the host platform cannot produce them:
 * - the pid-to-creation-time probe (Linux /proc, WMIC, CIM, ps) is answered for
 *   the platform under test, so the decoders and the lock decisions are real;
 * - the Windows ACL utilities are answered with the argv/output they ship;
 * - single fs operations (chmod, rename) are denied to inject the publication
 *   failures that a healthy filesystem never produces.
 * The committed state, error reasons and remaining files are asserted.
 *
 * @module tests/unit/sqlite-coverage
 */

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface ExecCall {
  readonly command: string
  readonly args: readonly string[]
  readonly options: unknown
}

const state = vi.hoisted(() => ({
  /** Read overrides keyed by the exact path the product code opens. */
  readFile: new Map<string, () => string | Buffer>(),
  /** One-shot chmod/rename hooks used to inject publication failures. */
  chmod: null as null | ((path: string) => void),
  rename: null as null | ((from: string, to: string) => void),
  /** Fake for execFileSync; null delegates to the real command. */
  exec: null as null | ((command: string, args: readonly string[]) => string | Buffer),
  calls: [] as ExecCall[],
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const readFile = actual.readFileSync as unknown as (path: string | URL, options?: unknown) => string | Buffer
  return {
    ...actual,
    readFileSync: (path: string | URL, options?: unknown) => {
      const override = state.readFile.get(String(path))
      if (override !== undefined) return override()
      return readFile(path, options)
    },
    chmodSync: (path: string | URL, mode: number) => {
      state.chmod?.(String(path))
      actual.chmodSync(path, mode)
    },
    renameSync: (from: string | URL, to: string | URL) => {
      state.rename?.(String(from), String(to))
      actual.renameSync(from, to)
    },
  }
})

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const realExec = actual.execFileSync as unknown as (command: string, args: readonly string[], options?: unknown) => string | Buffer
  return {
    ...actual,
    execFileSync: (command: string, args?: readonly string[], options?: unknown) => {
      state.calls.push({ command: String(command), args: args ?? [], options })
      if (state.exec === null) return realExec(String(command), args ?? [], options)
      return state.exec(String(command), args ?? [])
    },
  }
})

import { FusionDatabase, resetProcessInstanceIdentityForTest, RESTORE_OVERWRITE_CONFIRMATION, restorePreMigrationBackup, StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FUSION_SCHEMA_VERSION, MIGRATIONS } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'

const dirs: string[] = []
const handles: FusionDatabase[] = []
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const realProcessKill = process.kill

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-sqlite-cov-'))
  dirs.push(dir)
  return dir
}

function open(path: string): FusionDatabase {
  const database = FusionDatabase.open({ path })
  handles.push(database)
  return database
}

function setPlatform(value: string): void {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}

function missingFile(): never {
  throw Object.assign(new Error('injected ENOENT'), { code: 'ENOENT' })
}

/** Create the M1 v1 evidence database exactly as M1 shipped it. */
function createV1Database(path: string): void {
  const raw = new DatabaseSync(path)
  try {
    raw.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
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

/** Migrate a v1 database and return its verified pre-migration backup path. */
function backupOf(path: string): string {
  const database = open(path)
  database.close()
  handles.pop()
  const backupDir = join(dirname(path), 'backups')
  return join(backupDir, readdirSync(backupDir).find(name => name.endsWith('.sqlite'))!)
}

/** A /proc/<pid>/stat line whose 20th post-comm field is `ticks`. */
function procStat(ticks: string): string {
  const fields = ['S', ...Array.from({ length: 18 }, (_, index) => String(index + 1)), ticks, '21', '22']
  return '4242 (node) ' + fields.join(' ')
}

const PROC_STAT = '/proc/' + String(process.pid) + '/stat'
const PROC_BOOT = '/proc/sys/kernel/random/boot_id'

function linuxProc(stat: () => string = () => procStat('42'), boot: () => string = () => 'boot-abc\n'): void {
  state.readFile.set(PROC_STAT, stat)
  state.readFile.set(PROC_BOOT, boot)
}

/** Shape of one WMIC CreationDate line (a real CIM datetime). */
const CIM_DATE = '20261201123456.789012+480'

/** The .NET-style tick identity `windowsCimDateTimeTicks` must derive. */
function win32Ticks(cimDateTime: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{6})([+-]\d{3})$/u.exec(cimDateTime)!
  const [, year, month, day, hour, minute, second, microsecond, offsetText] = match
  const localMs = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
  const utcMs = localMs - Number(offsetText) * 60_000
  return ((BigInt(utcMs) + 62135596800000n) * 10000n + BigInt(microsecond!) * 10n).toString()
}

interface Win32Routes {
  readonly wmic?: () => string | Buffer
  readonly whoami?: () => string | Buffer
  readonly icacls?: (args: readonly string[]) => string | Buffer
  readonly powershell?: (args?: readonly string[]) => string | Buffer
}

/** SDDL lines captured from the aclfile of each mocked icacls /restore call. */
const restoreDescriptors: string[] = []

/** Answer the Windows identity and ACL utilities with the given outputs. */
function routeWin32(routes: Win32Routes): void {
  restoreDescriptors.length = 0
  state.exec = (command, args) => {
    if (command === 'wmic.exe') return routes.wmic !== undefined ? routes.wmic() : Buffer.from('CreationDate=' + CIM_DATE + '\r\n')
    if (command.endsWith('whoami.exe')) return routes.whoami !== undefined ? routes.whoami() : '"desktop\\user","S-1-5-21-77"\r\n'
    if (command.endsWith('icacls.exe')) {
      const restoreIndex = args.indexOf('/restore')
      if (restoreIndex >= 0) restoreDescriptors.push(readFileSync(args[restoreIndex + 1]!, 'utf16le'))
      return routes.icacls !== undefined ? routes.icacls(args) : ''
    }
    if (command === 'powershell.exe') return routes.powershell !== undefined ? routes.powershell(args) : ''
    return missingFile()
  }
}

afterEach(() => {
  Object.defineProperty(process, 'platform', originalPlatform)
  Object.defineProperty(process, 'kill', { value: realProcessKill, configurable: true, writable: true, enumerable: true })
  resetProcessInstanceIdentityForTest()
  state.readFile.clear()
  state.chmod = null
  state.rename = null
  state.exec = null
  state.calls.length = 0
  while (handles.length > 0) {
    try {
      handles.pop()!.close()
    } catch {
      // already closed by the test
    }
  }
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('pre-migration backup publication', () => {
  it('fails the migration when the published backup image reports a different schema', () => {
    setPlatform('win32')
    routeWin32({})
    const path = join(tempDir(), 'state.sqlite')
    createV1Database(path)
    state.rename = (from, to) => {
      if (from.includes('.tmp-') && to.endsWith('.sqlite') && to !== path) changeImageVersion(from)
    }
    expect(() => FusionDatabase.open({ path })).toThrow(expect.objectContaining({
      reason: 'migration-failed',
      cause: expect.objectContaining({ message: expect.stringMatching(/backup schema version 2 does not match source schema version 1/) }),
    }))
    const source = new DatabaseSync(path, { readOnly: true })
    try {
      expect(source.prepare('SELECT version FROM schema_migrations').get()).toEqual({ version: 1 })
    } finally {
      source.close()
    }
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('removes every staged backup file when hardening the published image fails', () => {
    setPlatform('linux')
    linuxProc()
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    state.chmod = candidate => {
      // Only the staged backup publication is denied; the live database keeps
      // the private mode it needs to serve.
      if (candidate.includes('backups') && candidate.endsWith('.sqlite')) throw new Error('injected hardening failure')
    }
    let failure: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('migration-failed')
    // Neither the published backup nor its manifest nor a temporary survives.
    const backups = readdirSync(join(dir, 'backups'))
    expect(backups.filter(name => name.endsWith('.sqlite') || name.endsWith('.sqlite.json'))).toEqual([])
    expect(existsSync(`${path}.lock`)).toBe(false)
    // A failed publication leaves the source database exactly at its old version.
    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
    } finally {
      verify.close()
    }
  })
})

describe('single-writer lock takeover', () => {
  it('refuses a lock replaced by another owner between observation and reaping', () => {
    setPlatform('linux')
    linuxProc()
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const lockPath = `${path}.lock`
    const stale = JSON.stringify({ pid: 999999, nonce: 'stale-nonce', startedAt: '2026-11-28T00:00:00.000Z', databasePath: path })
    const replaced = JSON.stringify({ pid: 999998, nonce: 'replaced-nonce', startedAt: '2026-11-28T00:00:00.000Z', databasePath: path })
    writeFileSync(lockPath, stale)
    let lockReads = 0
    state.readFile.set(lockPath, () => {
      lockReads += 1
      return lockReads === 2 ? replaced : stale
    })
    const database = open(path)
    // The first takeover observation sees a different owner record and removes
    // nothing; the next consistent observation may then reap the stale lock.
    expect(lockReads).toBeGreaterThanOrEqual(4)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    state.readFile.delete(lockPath)
    const held = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid: number; nonce: string }
    expect(held.pid).toBe(process.pid)
    expect(held.nonce).not.toBe('stale-nonce')
  })

  it('refuses to reap a lock whose owner becomes provably live again during takeover', () => {
    setPlatform('linux')
    let statReads = 0
    state.readFile.set(PROC_STAT, () => {
      statReads += 1
      // The first identity probe cannot prove the instance dead or alive; the
      // re-check inside the takeover then identifies the recorded instance.
      if (statReads === 1) missingFile()
      return procStat('42')
    })
    state.readFile.set(PROC_BOOT, () => 'boot-abc\n')
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const lockPath = `${path}.lock`
    const stale = JSON.stringify({
      pid: process.pid,
      nonce: 'stale-nonce',
      startedAt: '2026-11-28T00:00:00.000Z',
      databasePath: path,
      processInstanceId: 'linux:boot-abc:42',
    })
    writeFileSync(lockPath, stale)
    let failure: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('locked')
    expect((failure as StorageUnavailableError).message).toMatch(/live process/)
    expect(statReads).toBeGreaterThanOrEqual(2)
    expect(readFileSync(lockPath, 'utf8')).toBe(stale)
  })

  it('runs the deterministic takeover hook after the exact stale-lock unlink and completes release when it returns', () => {
    setPlatform('linux')
    linuxProc()
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const lockPath = `${path}.lock`
    writeFileSync(lockPath, JSON.stringify({ pid: 999999, nonce: 'hooked-stale-nonce', startedAt: '2026-11-28T00:00:00.000Z', databasePath: path }))
    const calls: string[] = []
    const database = FusionDatabase.open({
      path,
      faultInjection: {
        afterStaleLockReap: candidate => {
          calls.push(candidate)
          expect(existsSync(candidate)).toBe(false)
          expect(existsSync(`${candidate}.takeover`)).toBe(true)
        },
      },
    })
    handles.push(database)
    expect(calls).toEqual([lockPath])
    expect(readdirSync(dir).filter(name => name.includes('.witness-') || name.endsWith('.takeover'))).toEqual([])
    const held = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid: number; nonce: string }
    expect(held.pid).toBe(process.pid)
    expect(held.nonce).not.toBe('hooked-stale-nonce')
  })

  it('takes over a lock whose live pid reports a dead process instance', () => {
    setPlatform('linux')
    let statReads = 0
    state.readFile.set(PROC_STAT, () => {
      statReads += 1
      if (statReads <= 2) missingFile()
      return procStat('42')
    })
    state.readFile.set(PROC_BOOT, () => 'boot-abc\n')
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const lockPath = `${path}.lock`
    writeFileSync(lockPath, JSON.stringify({
      pid: process.pid,
      nonce: 'unprovable-instance-nonce',
      startedAt: '2026-11-28T00:00:00.000Z',
      databasePath: path,
      processInstanceId: 'not-the-current-instance',
    }))
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(statReads).toBeGreaterThanOrEqual(3)
    const held = JSON.parse(readFileSync(lockPath, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('linux:boot-abc:42')
  })
})

function changeImageVersion(path: string): void {
  const image = new DatabaseSync(path)
  try {
    image.exec('UPDATE schema_migrations SET version = 2 WHERE version = 1')
  } finally {
    image.close()
  }
}

describe('static restore rollback', () => {
  it('puts the quarantined image back when publishing the restored database fails', () => {
    setPlatform('win32')
    routeWin32({})
    const dir = tempDir()
    const path = join(dir, 'state.pre-restore-original.sqlite')
    createV1Database(path)
    const backupPath = backupOf(path)
    state.rename = (from, to) => {
      if (from.includes('.tmp-') && to === path) throw new Error('injected publication failure')
    }
    let failure: unknown
    try {
      restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('migration-failed')
    // The previous image — already migrated by the open above — is back in
    // place and readable; a failed restore never leaves the target missing.
    expect(existsSync(path)).toBe(true)
    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(FUSION_SCHEMA_VERSION)
    } finally {
      verify.close()
    }
    expect(existsSync(`${path}.lock`)).toBe(false)
    expect(readdirSync(dir).filter(name => /\.sqlite(?:-wal|-shm)?\.pre-restore-/.test(name))).toEqual([])
  })

  it('reports the original quarantine when the restored image has an unexpected schema', () => {
    setPlatform('win32')
    routeWin32({})
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const backupPath = backupOf(path)
    const original = readFileSync(path)
    state.rename = (from, to) => {
      if (from.includes('.tmp-') && to === path) changeImageVersion(from)
    }
    expect(() => restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION }))
      .toThrow(/restored database schema v2 does not match the backup schema v1/)
    const names = readdirSync(dir).filter(name => name.startsWith('state.sqlite.pre-restore-'))
    expect(names).toHaveLength(1)
    expect(readFileSync(join(dir, names[0]!))).toEqual(original)
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('reports a failure that happens after the restored image was published', () => {
    setPlatform('win32')
    routeWin32({})
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const backupPath = backupOf(path)
    const logger = {
      info: () => {
        throw new Error('injected logger failure')
      },
      warn: () => undefined,
    }
    let failure: unknown
    try {
      restorePreMigrationBackup({ backupPath, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION, logger })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('migration-failed')
    // Publication already completed, so the restored image stays authoritative.
    const verify = new DatabaseSync(path, { readOnly: true })
    try {
      expect((verify.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number }).version).toBe(1)
    } finally {
      verify.close()
    }
    expect(existsSync(`${path}.lock`)).toBe(false)
  })

  it('normalizes paths before comparing the restore target on win32', () => {
    setPlatform('win32')
    routeWin32({})
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    createV1Database(path)
    const backupPath = backupOf(path)
    const result = restorePreMigrationBackup({ backupPath, targetPath: path, confirmOverwrite: RESTORE_OVERWRITE_CONFIRMATION })
    expect(result.targetPath).toBe(path)
    expect(result.restoredSchemaVersion).toBe(1)
  })
})

describe('darwin process-instance observation', () => {
  it('treats empty ps output as a dead process', () => {
    setPlatform('darwin')
    state.exec = command => {
      if (command === '/bin/ps') return '  \n'
      return missingFile()
    }
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('maps ps exit status 1 to a dead process and any other failure to unavailable', () => {
    setPlatform('darwin')
    let thrown = 0
    state.exec = command => {
      if (command !== '/bin/ps') missingFile()
      thrown += 1
      if (thrown === 1) throw Object.assign(new Error('ps exited with status 1'), { status: 1 })
      throw new Error('ps cannot be inspected')
    }
    // The first attempt proves the owner dead; the second cannot prove either
    // way, and both fail closed before a lock is published.
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
    expect(thrown).toBeGreaterThanOrEqual(2)
  })
})

describe('linux process-instance observation', () => {
  it('publishes a boot-id and start-tick identity into the writer lock', () => {
    setPlatform('linux')
    linuxProc()
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('linux:boot-abc:42')
  })

  it('refuses an identity whose start ticks are not an integer or are not positive', () => {
    setPlatform('linux')
    for (const ticks of ['not-a-number', '0']) {
      linuxProc(() => procStat(ticks))
      const dir = tempDir()
      const path = join(dir, 'state.sqlite')
      let failure: unknown
      try {
        FusionDatabase.open({ path })
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(StorageUnavailableError)
      expect((failure as StorageUnavailableError).reason).toBe('locked')
    }
  })

  it('refuses an identity when the boot id is empty', () => {
    setPlatform('linux')
    linuxProc(() => procStat('42'), () => '\n')
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    let failure: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('locked')
  })

  it('maps a missing /proc entry to a dead process and a permission error to unavailable', () => {
    setPlatform('linux')
    for (const thrown of [
      Object.assign(new Error('injected ENOENT'), { code: 'ENOENT' }),
      Object.assign(new Error('injected EACCES'), { code: 'EACCES' }),
    ]) {
      state.readFile.set(PROC_STAT, () => {
        throw thrown
      })
      const dir = tempDir()
      const path = join(dir, 'state.sqlite')
      expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
    }
  })

  it('refuses a lock whose owner is unreachable on a platform without an identity probe', () => {
    setPlatform('freebsd')
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    writeFileSync(`${path}.lock`, JSON.stringify({
      pid: process.pid,
      nonce: 'foreign-platform-nonce',
      startedAt: '2026-11-28T00:00:00.000Z',
      databasePath: path,
      processInstanceId: 'cannot-be-verified',
    }))
    let failure: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(StorageUnavailableError)
    expect((failure as StorageUnavailableError).reason).toBe('locked')
    expect((failure as StorageUnavailableError).message).toMatch(/live process/)
  })

  it('fails closed when the platform cannot prove the current process identity', () => {
    setPlatform('freebsd')
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('fails closed when the current process is not observable as alive', () => {
    setPlatform('linux')
    linuxProc()
    Object.defineProperty(process, 'kill', {
      value: () => {
        throw Object.assign(new Error('injected ESRCH'), { code: 'ESRCH' })
      },
      configurable: true,
      writable: true,
      enumerable: true,
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
    expect(existsSync(`${path}.lock`)).toBe(false)
  })
})

describe('win32 process-instance observation', () => {
  it('publishes the WMIC creation ticks and hardens private paths with owner-only ACLs', () => {
    setPlatform('win32')
    routeWin32({})
    const dir = tempDir()
    const path = join(dir, 'private', 'state.sqlite')
    const database = open(path)
    expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(database.appliedMigrations).toEqual(MIGRATIONS.map(migration => migration.version))
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:' + win32Ticks(CIM_DATE))
    const restores = state.calls.filter(call => call.command.endsWith('icacls.exe') && call.args.includes('/restore'))
    expect(restores.length).toBeGreaterThan(0)
    // Every hardened object gets one atomic SDDL descriptor through /restore;
    // the intermediate /reset window must not exist.
    expect(state.calls.some(call => call.command.endsWith('icacls.exe') && call.args.includes('/reset'))).toBe(false)
    expect(restoreDescriptors.join('\n')).toContain('D:PAR(A;OICI;FA;;;S-1-5-21-77)')
    expect(restoreDescriptors.join('\n')).toContain('D:P(A;;FA;;;S-1-5-21-77)')
  })

  it('decodes a UTF-16LE WMIC output without a byte-order mark', () => {
    setPlatform('win32')
    routeWin32({ wmic: () => Buffer.from('CreationDate=' + CIM_DATE + '\r\n', 'utf16le') })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:' + win32Ticks(CIM_DATE))
  })

  it('decodes a UTF-16LE WMIC output that carries a byte-order mark', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('CreationDate=' + CIM_DATE + '\r\n', 'utf16le')]),
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:' + win32Ticks(CIM_DATE))
  })

  it('identifies the process through the unprivileged Get-Process probe before any WMI query', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => '638000000000000010',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:638000000000000010')
    // The numeric answer satisfies the first probe: no WMIC process query is
    // ever spawned for the identity.
    expect(state.calls.some(call => call.command === 'wmic.exe')).toBe(false)
  })

  it('falls back to WMIC when the Get-Process probe itself fails', () => {
    setPlatform('win32')
    routeWin32({
      powershell: () => {
        missingFile()
      },
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:' + win32Ticks(CIM_DATE))
    expect(state.calls.some(call => call.command === 'wmic.exe')).toBe(true)
  })

  it('falls back to the PowerShell CIM query when WMIC is unavailable', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => '{"creationTicks":"638000000000000000"}',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    open(path)
    const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
    expect(held.processInstanceId).toBe('win32:638000000000000000')
    expect(state.calls.some(call => call.command === 'powershell.exe' && call.args.includes('-Command'))).toBe(true)
  })

  it('falls back to the CIM query when the WMIC creation time is empty or unparseable', () => {
    setPlatform('win32')
    for (const creationDate of ['', 'not-a-cim-datetime']) {
      // Each iteration must re-probe: the own-process identity is cached per
      // process on win32, and iteration one already produced a valid one.
      resetProcessInstanceIdentityForTest()
      routeWin32({
        wmic: () => Buffer.from('CreationDate=' + creationDate + '\r\n'),
        powershell: () => '{"creationTicks":"111"}',
      })
      const dir = tempDir()
      const path = join(dir, 'state.sqlite')
      open(path)
      const held = JSON.parse(readFileSync(`${path}.lock`, 'utf8')) as { processInstanceId?: string }
      expect(held.processInstanceId).toBe('win32:111')
    }
  })

  it('refuses an identity when WMIC has no CreationDate line at all', () => {
    setPlatform('win32')
    routeWin32({ wmic: () => Buffer.from('CommandLine=node.exe\r\n') })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('treats a literal null answer from the CIM fallback as a dead process', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: args => {
        // The unprivileged Get-Process probe must not identify anything here;
        // only the CIM fallback answers the literal null payload.
        return args !== undefined && args.join(' ').includes('Get-CimInstance') ? 'null' : '{}'
      },
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock|instance identity cannot be proven/)
  })

  it('refuses an identity when the CIM fallback carries an empty creation-ticks string', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => '{"creationTicks":""}',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('refuses an identity when the CIM fallback cannot find the process', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => 'null',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('refuses an identity when the CIM fallback carries no creation ticks', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => '{}',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })

  it('refuses an identity when the CIM fallback output is not JSON', () => {
    setPlatform('win32')
    routeWin32({
      wmic: () => {
        missingFile()
      },
      powershell: () => 'not json',
    })
    const dir = tempDir()
    const path = join(dir, 'state.sqlite')
    expect(() => FusionDatabase.open({ path })).toThrow(/cannot acquire the fusion-mode write lock/)
  })
})

describe('windows private ACL hardening', () => {
  /** Load a freshly evaluated ACL module so its cached SID starts unset. */
  async function freshHarden(): Promise<(paths: readonly string[]) => void> {
    vi.resetModules()
    const module = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    return module.hardenWindowsPrivatePaths
  }

  it('is a no-op on a non-Windows platform even when paths are supplied', async () => {
    setPlatform('linux')
    const harden = await freshHarden()
    const dir = tempDir()
    harden([dir])
    expect(state.calls).toEqual([])
  })

  it('is a no-op on Windows when no path is supplied', async () => {
    setPlatform('win32')
    routeWin32({})
    const harden = await freshHarden()
    harden([])
    expect(state.calls.some(call => call.command.endsWith('whoami.exe') || call.command.endsWith('icacls.exe'))).toBe(false)
  })

  it('falls back to the encoded PowerShell script when whoami cannot report the user SID', async () => {
    setPlatform('win32')
    routeWin32({
      whoami: () => {
        missingFile()
      },
    })
    const harden = await freshHarden()
    const dir = tempDir()
    const file = join(dir, 'secret.txt')
    writeFileSync(file, 'x')
    harden([dir, file])
    const powershell = state.calls.filter(call => call.command === 'powershell.exe')
    expect(powershell).toHaveLength(1)
    expect(powershell[0]!.args).toContain('-EncodedCommand')
    const options = powershell[0]!.options as { env?: Record<string, string> }
    // Paths travel as JSON data, never spliced into the script text.
    expect(JSON.parse(options.env!.FUSION_WINDOWS_PRIVATE_PATHS!)).toEqual([dir, file])
  })

  it('falls back to PowerShell when whoami output carries no SID', async () => {
    setPlatform('win32')
    routeWin32({ whoami: () => 'USER INFORMATION\r\n' })
    const harden = await freshHarden()
    harden([tempDir()])
    expect(state.calls.some(call => call.command === 'powershell.exe')).toBe(true)
  })

  it('grants exactly the current user on directories and files and caches the SID', async () => {
    setPlatform('win32')
    routeWin32({})
    const harden = await freshHarden()
    const dir = tempDir()
    const file = join(dir, 'secret.txt')
    writeFileSync(file, 'x')
    harden([dir, file])
    expect(state.calls.filter(call => call.command.endsWith('whoami.exe'))).toHaveLength(1)
    const restores = state.calls.filter(call => call.command.endsWith('icacls.exe') && call.args.includes('/restore'))
    expect(restores.length).toBeGreaterThan(0)
    const descriptors = restoreDescriptors.join('\n')
    expect(descriptors).toContain('D:PAR(A;OICI;FA;;;S-1-5-21-77)')
    expect(descriptors).toContain('D:P(A;;FA;;;S-1-5-21-77)')
    expect(state.calls.some(call => call.command.endsWith('icacls.exe') && call.args.includes('/reset'))).toBe(false)
    const beforeSecondCall = state.calls.filter(call => call.command.endsWith('whoami.exe')).length
    harden([file])
    // The user SID is read once per process, not once per storage operation.
    expect(state.calls.filter(call => call.command.endsWith('whoami.exe'))).toHaveLength(beforeSecondCall)
  })

  it('falls back to PowerShell when the icacls restore fails', async () => {
    setPlatform('win32')
    routeWin32({
      icacls: () => {
        missingFile()
      },
    })
    const harden = await freshHarden()
    harden([tempDir()])
    expect(state.calls.some(call => call.command === 'powershell.exe')).toBe(true)
  })

  it('hardens through the grant sequence when icacls restore is denied but grants succeed', async () => {
    setPlatform('win32')
    routeWin32({
      icacls: args => {
        if (args.includes('/restore')) missingFile()
        return ''
      },
    })
    const harden = await freshHarden()
    const dir = tempDir()
    const file = join(dir, 'secret.txt')
    writeFileSync(file, 'x')
    harden([dir, file])
    expect(state.calls.some(call => call.command === 'powershell.exe')).toBe(false)
    const grants = state.calls.filter(call => call.command.endsWith('icacls.exe') && call.args.includes('/grant:r'))
    // Each object gets its own invocation — icacls rejects multiple paths in
    // one call — with inheritance flags only on directories.
    expect(grants).toHaveLength(2)
    expect(grants[0]!.args).toEqual([dir, '/inheritance:r', '/grant:r', '*S-1-5-21-77:(OI)(CI)F', '/Q'])
    expect(grants[1]!.args).toEqual([file, '/inheritance:r', '/grant:r', '*S-1-5-21-77:F', '/Q'])
  })

  it('skips the grant sequence for missing paths exactly like the restore batch', async () => {
    setPlatform('win32')
    routeWin32({
      icacls: args => {
        if (args.includes('/restore')) missingFile()
        return ''
      },
    })
    const harden = await freshHarden()
    const dir = tempDir()
    const file = join(dir, 'secret.txt')
    writeFileSync(file, 'x')
    harden([file, join(dir, 'missing.txt')])
    const grants = state.calls.filter(call => call.command.endsWith('icacls.exe') && call.args.includes('/grant:r'))
    expect(grants).toHaveLength(1)
    expect(grants[0]!.args[0]).toBe(file)
    expect(state.calls.some(call => call.command === 'powershell.exe')).toBe(false)
  })

  it('skips missing paths inside the atomic icacls restore batch', async () => {
    setPlatform('win32')
    routeWin32({})
    const harden = await freshHarden()
    const dir = tempDir()
    const file = join(dir, 'secret.txt')
    writeFileSync(file, 'x')
    harden([file, join(dir, 'missing.txt')])
    const restores = state.calls.filter(call => call.command.endsWith('icacls.exe') && call.args.includes('/restore'))
    expect(restores.length).toBeGreaterThan(0)
    expect(state.calls.some(call => call.command === 'powershell.exe')).toBe(false)
    expect(restoreDescriptors.join('\n')).toContain('secret.txt')
    expect(restoreDescriptors.join('\n')).not.toContain('missing.txt')
  })

  it('propagates a PowerShell fallback failure instead of leaving storage untreated', async () => {
    setPlatform('win32')
    routeWin32({
      whoami: () => {
        missingFile()
      },
      powershell: () => {
        throw new Error('injected powershell failure')
      },
    })
    const harden = await freshHarden()
    expect(() => harden([tempDir()])).toThrow(/injected powershell failure/)
  })
})
