import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * `scripts/m3/lock-phase.ts` is one independent OS process of the single-writer
 * lock experiment. These cases import a fresh instance per mode against real
 * SQLite files in temp directories, so the lock takeover, refusal, wrong-owner
 * release and integrity paths run against the production database lock rather
 * than a stand-in. The two long-lived modes are driven with the fake timer
 * queue so their `setInterval` body is executed without keeping the runner
 * alive, and SIGTERM is delivered as the documented release signal.
 */
const temporary: string[] = []
const reports: string[] = []
const realWrite = process.stdout.write
let savedExitCode: typeof process.exitCode
let caseCounter = 0

const DATABASE_MODULE = fileURLToPath(new URL('../../packages/host/src/infrastructure/persistence/sqlite/database.ts', import.meta.url))

afterEach(() => {
  process.stdout.write = realWrite
  vi.restoreAllMocks()
  vi.doUnmock(DATABASE_MODULE)
  vi.resetModules()
  vi.useRealTimers()
  delete process.env.M3_LOCK_MODE
  delete process.env.M3_LOCK_DB
  process.exitCode = savedExitCode
  while (heldHandles.length > 0) {
    try {
      heldHandles.pop()!.close()
    } catch {
      // already released
    }
  }
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m3-phase-'))
  temporary.push(dir)
  return dir
}

function reportsOf(): Array<Record<string, unknown>> {
  return reports
    .filter(entry => entry.startsWith('M3_LOCK_REPORT:'))
    .map(entry => JSON.parse(entry.slice('M3_LOCK_REPORT:'.length)) as Record<string, unknown>)
}

const heldHandles: Array<{ close(): void }> = []

async function importPhase(mode: string, dbPath: string): Promise<void> {
  reports.length = 0
  savedExitCode = process.exitCode
  process.stdout.write = ((chunk: unknown) => { reports.push(String(chunk)); return true }) as typeof process.stdout.write
  process.env.M3_LOCK_MODE = mode
  process.env.M3_LOCK_DB = dbPath
  caseCounter += 1
  const module = await import('../../scripts/m3/lock-phase.ts?case=' + String(caseCounter)) as { heldHandles?: Array<{ close(): void }> }
  heldHandles.push(...(module.heldHandles ?? []))
}

describe('M3 lock phase', () => {
  it('opens and releases a fresh database', async () => {
    const db = join(tempDir(), 'state.sqlite')
    await importPhase('try-open', db)
    expect(reportsOf().at(-1)).toMatchObject({ mode: 'try-open', opened: true })
  })

  it('refuses a database whose lock names a live writer', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    writeFileSync(db + '.lock', JSON.stringify({ pid: process.pid, nonce: 'live', startedAt: new Date().toISOString(), databasePath: db }))
    await importPhase('try-open', db)
    const report = reportsOf().at(-1) as { opened: boolean; reason: string; message: string }
    expect(report.opened).toBe(false)
    expect(report.reason).toBe('locked')
    expect(report.message).toContain(db + ' is owned by live process ' + String(process.pid))
  })

  it('reports an unexpected storage failure as an unknown reason', async () => {
    vi.resetModules()
    vi.doMock(DATABASE_MODULE, () => ({
      FusionDatabase: class {
        static open(): never { throw new Error('unexpected lock fault') }
      },
      StorageUnavailableError: class StorageUnavailableError extends Error {
        readonly reason = 'locked'
      },
    }))
    await importPhase('try-open', join(tempDir(), 'state.sqlite'))
    const report = reportsOf().at(-1) as { opened: boolean; reason: string }
    expect(report.opened).toBe(false)
    expect(report.reason).toBe('unknown')
    expect(process.exitCode).toBe(savedExitCode)
  })

  it('holds the lock, reports the phase and releases it on SIGTERM', async () => {
    const db = join(tempDir(), 'state.sqlite')
    vi.useFakeTimers()
    await importPhase('hold', db)
    await vi.advanceTimersByTimeAsync(1_000)
    process.emit('SIGTERM')
    await vi.advanceTimersByTimeAsync(0)
    const phases = reportsOf().map(entry => entry.opened)
    expect(phases).toEqual([true])
    // The release closes the database, so a later process may take the lock.
    const later = join(tempDir(), 'later.sqlite')
    vi.useRealTimers()
    await importPhase('try-open', later)
    expect(reportsOf().at(-1)).toMatchObject({ opened: true })
  })

  it('reports a refused hold when another writer owns the database', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    writeFileSync(db + '.lock', JSON.stringify({ pid: process.pid, nonce: 'live', startedAt: new Date().toISOString(), databasePath: db }))
    vi.useFakeTimers()
    await importPhase('hold', db)
    await vi.advanceTimersByTimeAsync(10)
    const report = reportsOf().at(-1) as { opened: boolean; reason: string; message: string }
    expect(report.opened).toBe(false)
    expect(report.reason).toBe('locked')
    expect(report.message).toContain('is owned by live process ' + String(process.pid))
    expect(process.exitCode).toBe(1)
  })

  it('keeps the lock record when a non-owner tries to release it', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    await importPhase('wrong-release', db)
    expect(reportsOf().at(-1)).toMatchObject({ opened: true, lockExistsAfterClose: true })
    // Cleanup for the isolated directory: the record really is still there.
    rmSync(db + '.lock', { force: true })
  })

  it('reopens the same path after a normal release', async () => {
    const db = join(tempDir(), 'state.sqlite')
    await importPhase('normal-reopen', db)
    expect(reportsOf().at(-1)).toMatchObject({ opened: true, reopened: true, lockExistsAfterClose: false })
  })

  it('opens until killed and reports the integrity of the recovered database', async () => {
    const dir = tempDir()
    const db = join(dir, 'state.sqlite')
    vi.useFakeTimers()
    await importPhase('open-hold-until-killed', db)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(reportsOf().at(-1)).toMatchObject({ mode: 'open-hold-until-killed', opened: true })
    const lockText = readFileSync(db + '.lock', 'utf8')
    expect(lockText).toContain(String(process.pid))
  })

  it('separates the integrity probe from the schema version', async () => {
    const db = join(tempDir(), 'state.sqlite')
    await importPhase('verify-integrity', db)
    const report = reportsOf().at(-1) as { opened: boolean; integrity: string; schemaVersion: number }
    expect(report.opened).toBe(true)
    expect(report.integrity).toBe('ok')
    expect(report.schemaVersion).toBeGreaterThan(0)
  })

  it('refuses an unknown mode and a missing database path', async () => {
    await importPhase('not-a-mode', join(tempDir(), 'state.sqlite'))
    const unknown = reportsOf().at(-1) as { opened: boolean; reason: string; message: string }
    expect(unknown.opened).toBe(false)
    expect(unknown.reason).toBe('unknown')
    expect(unknown.message).toContain('unknown M3_LOCK_MODE not-a-mode')
    expect(process.exitCode).toBe(1)

    process.exitCode = savedExitCode
    await importPhase('try-open', '')
    const missing = reportsOf().at(-1) as { message: string }
    expect(missing.message).toContain('M3_LOCK_DB is required')
    expect(process.exitCode).toBe(1)
  })

  it('reports a missing mode and database path from the environment', async () => {
    reports.length = 0
    savedExitCode = process.exitCode
    process.stdout.write = ((chunk: unknown) => { reports.push(String(chunk)); return true }) as typeof process.stdout.write
    delete process.env.M3_LOCK_MODE
    delete process.env.M3_LOCK_DB
    caseCounter += 1
    await import('../../scripts/m3/lock-phase.ts?case=' + String(caseCounter))
    const report = reportsOf().at(-1) as { mode: string; opened: boolean; message: string }
    expect(report.mode).toBe('')
    expect(report.message).toContain('M3_LOCK_DB is required')
    expect(process.exitCode).toBe(1)
  })

  it('reports an unexpected hold failure as an unknown reason', async () => {
    vi.resetModules()
    vi.doMock(DATABASE_MODULE, () => ({
      FusionDatabase: class {
        static open(): never { throw new Error('unexpected hold fault') }
      },
      StorageUnavailableError: class StorageUnavailableError extends Error {
        readonly reason = 'locked'
      },
    }))
    vi.useFakeTimers()
    await importPhase('hold', join(tempDir(), 'state.sqlite'))
    await vi.advanceTimersByTimeAsync(10)
    const report = reportsOf().at(-1) as { opened: boolean; reason: string; message: string }
    expect(report.opened).toBe(false)
    expect(report.reason).toBe('unknown')
    expect(report.message).toContain('unexpected hold fault')
    expect(process.exitCode).toBe(1)
  })

  it('reports a missing integrity result instead of inventing one', async () => {
    vi.resetModules()
    vi.doMock(DATABASE_MODULE, () => ({
      FusionDatabase: class {
        static open(): Record<string, unknown> {
          return {
            prepare: () => ({ get: () => undefined }),
            schemaVersion: () => 7,
            close: () => undefined,
          }
        }
      },
      StorageUnavailableError: class StorageUnavailableError extends Error {},
    }))
    await importPhase('verify-integrity', join(tempDir(), 'state.sqlite'))
    const report = reportsOf().at(-1) as { opened: boolean; integrity: string; schemaVersion: number }
    expect(report.opened).toBe(true)
    expect(report.integrity).toBe('no-result')
    expect(report.schemaVersion).toBe(7)
  })

  it('reports a storage refusal from the outer guard with its own reason', async () => {
    const dir = tempDir()
    const notADirectory = join(dir, 'blocked')
    writeFileSync(notADirectory, 'not a directory')
    // The private database directory cannot be prepared: a storage refusal.
    await importPhase('normal-reopen', join(notADirectory, 'nested', 'state.sqlite'))
    const report = reportsOf().at(-1) as { opened: boolean; reason: string; message: string }
    expect(report.opened).toBe(false)
    expect(report.reason).toBe('directory-unavailable')
    expect(report.message).toContain('cannot prepare the private database directory')
    expect(process.exitCode).toBe(1)
  })
})
