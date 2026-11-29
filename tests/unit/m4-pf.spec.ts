/**
 * M4 follow-up fixes (E1): effect uncertainty classification, late activation
 * handles and the conservative takeover-lock protocol. PF-05 tightens that
 * protocol: an existing takeover marker is never reaped, only its publisher may
 * clean a stale main lock.
 *
 * These are unit-level proofs of the contracts the host relies on. The native
 * lanes prove the integrated behaviour; these prove the exact decision rules,
 * including the cases a native run cannot force deterministically.
 *
 * @module tests/unit/m4-pf.spec
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  KnownEffectFailure,
  dispatchNativeEffect,
  type EffectDispatch,
  type NativeReceipt,
} from '../../packages/host/src/application/effect-executor.ts'
import { ActivationHandleRegistry } from '../../packages/host/src/infrastructure/dsh/activation/handle-registry.ts'
import { FusionDatabase, StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'

/** One temp directory removed after the test. */
interface Scratch {
  readonly dir: string
  readonly path: string
}

/** Create one scratch database directory. */
function scratch(): Scratch {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-m4-pf-'))
  return { dir, path: join(dir, 'state.sqlite') }
}

/** A process id that is certainly not running: a child that already exited. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
  if (child.pid === undefined) throw new Error('the probe child never started')
  return child.pid
}

/** Directory holding one database path. */
function scratchDirOf(path: string): string {
  return dirname(path)
}

/** Write one lock record for the given owner. */
function writeLock(path: string, pid: number, nonce: string): void {
  writeFileSync(path, JSON.stringify({ pid, nonce, startedAt: new Date().toISOString(), databasePath: 'probe' }), { mode: 0o600 })
}

/** Write one takeover marker for the given owner. */
function writeTakeover(path: string, pid: number, nonce: string): void {
  writeFileSync(path, JSON.stringify({ pid, nonce, startedAt: new Date().toISOString() }), { mode: 0o600 })
}

const scratchDirs: string[] = []

afterEach(() => {
  for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Allocate one tracked scratch database. */
function trackedScratch(): Scratch {
  const created = scratch()
  scratchDirs.push(created.dir)
  return created
}

/** One dispatch whose native call is scripted by the test. */
function probeDispatch(script: {
  readonly publish: boolean
  readonly error: Error
}): { readonly dispatch: EffectDispatch<string, string>; readonly seen: { uncertain: number; failed: number } } {
  const seen = { uncertain: 0, failed: 0 }
  const dispatch: EffectDispatch<string, string> = {
    prepare: async () => 'prepared',
    finalize: () => 'validated',
    invoke: async (_validated, _prepared, publication): Promise<NativeReceipt> => {
      if (script.publish) publication.markPublished()
      throw script.error
    },
    accepted: async () => undefined,
    failed: async () => { seen.failed += 1 },
    uncertain: async () => { seen.uncertain += 1 },
  }
  return { dispatch, seen }
}

describe('M4 effect uncertainty classification (PF-01, PF-02)', () => {
  it('classifies an unpublished rejection as a known failure', async () => {
    const { dispatch, seen } = probeDispatch({ publish: false, error: new Error('the seam refused before publication') })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(seen).toEqual({ uncertain: 0, failed: 1 })
  })

  it('classifies a rejection after publication as uncertain and never as failure', async () => {
    const { dispatch, seen } = probeDispatch({ publish: true, error: new Error('the receipt was lost') })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('uncertain')
    expect(seen).toEqual({ uncertain: 1, failed: 0 })
  })

  it('keeps a proven no-delivery failure as failed even after publication', async () => {
    const { dispatch, seen } = probeDispatch({ publish: true, error: new KnownEffectFailure('the resumed instruction was not delivered') })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(seen).toEqual({ uncertain: 0, failed: 1 })
  })
})

describe('M4 late activation handles (PF-03)', () => {
  /** One registered probe handle. */
  function handle(activationId: string): { controller: AbortController; leadSessionId: string; activationId: string; sessionId: string; batchId: string; epoch: number } {
    return { leadSessionId: 'lead', activationId, sessionId: 'sidekick', batchId: 'batch', epoch: 1, controller: new AbortController() }
  }

  it('runs a disposer that arrives only after the activation was released', async () => {
    const registry = new ActivationHandleRegistry()
    const registration = registry.register(handle('act-1'))
    await registration.release()
    expect(registry.size).toBe(0)
    let disposed = 0
    registration.bind(async () => { disposed += 1 })
    await Promise.resolve()
    await Promise.resolve()
    expect(disposed).toBe(1)
    // A second late bind of the same activation never runs the disposer twice.
    registration.bind(async () => { disposed += 1 })
    await Promise.resolve()
    expect(disposed).toBe(1)
  })

  it('a late handle of an old activation never releases the newer activation', async () => {
    const registry = new ActivationHandleRegistry()
    const first = registry.register(handle('act-old'))
    await first.release()
    const second = registry.register(handle('act-new'))
    let disposed = 0
    first.bind(async () => { disposed += 1 })
    await Promise.resolve()
    await Promise.resolve()
    expect(disposed).toBe(1)
    expect(registry.liveOf('lead').map(entry => entry.activationId)).toEqual(['act-new'])
    await second.release()
    expect(registry.size).toBe(0)
  })

  it('reports a failed late cleanup instead of claiming the resource was released', async () => {
    const registry = new ActivationHandleRegistry()
    const registration = registry.register(handle('act-fail'))
    await registration.release()
    registration.bind(async () => { throw new Error('native dispose failed') })
    await Promise.resolve()
    await Promise.resolve()
    expect(registry.diagnostics).toHaveLength(1)
    expect(registry.diagnostics[0]).toContain('act-fail')
  })
})

describe('M5 takeover lock protocol (PF-04, PF-05)', () => {
  it('recovers a provably stale main lock when no takeover marker exists', () => {
    const { path } = trackedScratch()
    writeLock(path + '.lock', deadPid(), 'stale-nonce')
    const database = FusionDatabase.open({ path })
    try {
      expect(database.schemaVersion()).toBeGreaterThan(0)
    } finally {
      database.close()
    }
    // The takeover marker belonged to this acquisition and is released with it.
    expect(existsSync(path + '.lock.takeover')).toBe(false)
  })

  it('refuses to take over while another live process owns the lock', () => {
    const { path } = trackedScratch()
    writeLock(path + '.lock', process.pid, 'live-nonce')
    expect(() => FusionDatabase.open({ path })).toThrow(StorageUnavailableError)
  })

  it('refuses an unreadable lock instead of deleting it', () => {
    const { path } = trackedScratch()
    writeFileSync(path + '.lock', '{"pid":', { mode: 0o600 })
    let caught: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StorageUnavailableError)
    expect((caught as StorageUnavailableError).reason).toBe('locked')
    // The unverifiable lock is still there: refusing must not destroy evidence.
    expect(readFileSync(path + '.lock', 'utf8')).toBe('{"pid":')
  })

  it('refuses an existing takeover marker even when its cleaner is dead and keeps both records', () => {
    const { path } = trackedScratch()
    const owner = deadPid()
    writeLock(path + '.lock', owner, 'stale-nonce')
    writeTakeover(path + '.lock.takeover', owner, 'stale-takeover')
    let caught: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StorageUnavailableError)
    const error = caught as StorageUnavailableError
    expect(error.reason).toBe('locked')
    // The refusal names both records and the manual recovery step.
    expect(error.message).toContain(path + '.lock')
    expect(error.message).toContain(path + '.lock.takeover')
    expect(error.message).toMatch(/manually/)
    // Takeover ownership cannot be proven, so neither record is destroyed.
    expect(readFileSync(path + '.lock', 'utf8')).toContain('stale-nonce')
    expect(readFileSync(path + '.lock.takeover', 'utf8')).toContain('stale-takeover')
    const residue = readdirSync(scratchDirOf(path)).filter(name => name.includes('.tmp-') || name.includes('.witness-'))
    expect(residue).toEqual([])
  })

  it('refuses an unreadable takeover marker and keeps it for inspection', () => {
    const { path } = trackedScratch()
    writeLock(path + '.lock', deadPid(), 'stale-nonce')
    writeFileSync(path + '.lock.takeover', '{"pid":', { mode: 0o600 })
    let caught: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StorageUnavailableError)
    expect((caught as StorageUnavailableError).reason).toBe('locked')
    expect(readFileSync(path + '.lock.takeover', 'utf8')).toBe('{"pid":')
    expect(readFileSync(path + '.lock', 'utf8')).toContain('stale-nonce')
  })

  it('refuses to reap while a competitor holds the takeover marker and keeps that marker', () => {
    const { path } = trackedScratch()
    const stale = deadPid()
    writeLock(path + '.lock', stale, 'stale-nonce')
    writeTakeover(path + '.lock.takeover', process.pid, 'competitor-takeover')
    let caught: unknown
    try {
      FusionDatabase.open({ path })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StorageUnavailableError)
    expect((caught as StorageUnavailableError).reason).toBe('locked')
    // A live competitor's marker is never deleted by the losing cleaner.
    expect(readFileSync(path + '.lock.takeover', 'utf8')).toContain('competitor-takeover')
    expect(readFileSync(path + '.lock', 'utf8')).toContain('stale-nonce')
  })
})
