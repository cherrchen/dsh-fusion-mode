import { existsSync, writeFileSync } from 'node:fs'
import { FusionDatabase, StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'

interface Report {
  readonly mode: string
  readonly pid: number
  readonly opened: boolean
  readonly reason?: string
  readonly message?: string
  readonly lockExistsAfterClose?: boolean
  readonly reopened?: boolean
  readonly integrity?: string
  readonly schemaVersion?: number
}

function report(value: Report): void {
  process.stdout.write('M3_LOCK_REPORT:' + JSON.stringify(value) + '\n')
}

/** Handles a phase mode keeps open until externally killed; tests close them. */
export const heldHandles: Array<{ close(): void }> = []

async function hold(dbPath: string): Promise<void> {
  const database = FusionDatabase.open({ path: dbPath })
  report({ mode: 'hold', pid: process.pid, opened: true })
  await new Promise<void>((resolve) => {
    process.once('SIGTERM', resolve)
    setInterval(() => undefined, 1000)
  })
  database.close()
}

function main(): void {
  const mode = process.env.M3_LOCK_MODE ?? ''
  const dbPath = process.env.M3_LOCK_DB ?? ''
  if (dbPath === '') throw new Error('M3_LOCK_DB is required')
  const lockPath = dbPath + '.lock'
  switch (mode) {
    case 'hold': {
      hold(dbPath).catch((error: unknown) => {
        report({ mode, pid: process.pid, opened: false, reason: error instanceof StorageUnavailableError ? error.reason : 'unknown', message: String(error) })
        process.exitCode = 1
      })
      return
    }
    case 'try-open': {
      try {
        const database = FusionDatabase.open({ path: dbPath })
        database.close()
        report({ mode, pid: process.pid, opened: true })
      } catch (error) {
        report({
          mode,
          pid: process.pid,
          opened: false,
          ...error instanceof StorageUnavailableError ? { reason: error.reason, message: error.message } : { reason: 'unknown', message: String(error) },
        })
      }
      return
    }
    case 'open-hold-until-killed': {
      const database = FusionDatabase.open({ path: dbPath })
      heldHandles.push(database)
      report({ mode, pid: process.pid, opened: true })
      setInterval(() => undefined, 1000)
      return
    }
    case 'wrong-release': {
      const database = FusionDatabase.open({ path: dbPath })
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, nonce: 'someone-else', startedAt: new Date().toISOString(), databasePath: dbPath }))
      database.close()
      report({ mode, pid: process.pid, opened: true, lockExistsAfterClose: existsSync(lockPath) })
      return
    }
    case 'normal-reopen': {
      const first = FusionDatabase.open({ path: dbPath })
      first.close()
      const second = FusionDatabase.open({ path: dbPath })
      second.close()
      report({ mode, pid: process.pid, opened: true, reopened: true, lockExistsAfterClose: existsSync(lockPath) })
      return
    }
    case 'verify-integrity': {
      const database = FusionDatabase.open({ path: dbPath })
      try {
        const row = database.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined
        report({
          mode,
          pid: process.pid,
          opened: true,
          integrity: String(row?.integrity_check ?? 'no-result'),
          schemaVersion: database.schemaVersion(),
        })
      } finally {
        database.close()
      }
      return
    }
    default:
      throw new Error('unknown M3_LOCK_MODE ' + mode)
  }
}

try {
  main()
} catch (error) {
  report({
    mode: process.env.M3_LOCK_MODE ?? '',
    pid: process.pid,
    opened: false,
    reason: error instanceof StorageUnavailableError ? error.reason : 'unknown',
    message: String(error),
  })
  process.exitCode = 1
}