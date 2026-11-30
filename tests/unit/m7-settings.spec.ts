/**
 * M7-E deployment model defaults (E1).
 *
 * Global defaults are deployment configuration: they survive a reopen, they are
 * separate from a Session's explicit override, and clearing the override never
 * deletes the default. Schema v10 adds the key/value table monotonically.
 *
 * @module tests/unit/m7-settings
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { FUSION_SCHEMA_VERSION } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'

const dirs: string[] = []
const handles: FusionDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-settings-'))
  dirs.push(dir)
  return dir
}

function open(path: string): FusionDatabase {
  const database = FusionDatabase.open({ path })
  handles.push(database)
  return database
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

describe('M7 deployment settings (E1)', () => {
  it('persists global default routes across a reopen and keeps them separate from overrides', () => {
    const path = join(tempDir(), 'state.sqlite')
    const first = open(path)
    expect(first.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(FUSION_SCHEMA_VERSION).toBeGreaterThanOrEqual(10)
    const store = new FusionStore(first)
    expect(store.getGlobalRoute('lead')).toBeUndefined()
    store.setGlobalRoute('lead', { provider: 'mock', model: 'mock-lead-global', reasoningEffort: 'high' }, '2026-11-30T00:00:00.000Z')
    store.setGlobalRoute('sidekick', { provider: 'mock', model: 'mock-sidekick-global' }, '2026-11-30T00:00:00.000Z')
    expect(store.getGlobalRoute('lead')).toEqual({ provider: 'mock', model: 'mock-lead-global', reasoningEffort: 'high' })
    expect(store.getGlobalRoute('sidekick')).toEqual({ provider: 'mock', model: 'mock-sidekick-global' })

    // A per-Session override is a different durable record.
    const lead = brandAs<'LeadSessionId'>('lead-settings')
    store.transaction(lead, tx => {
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
        createdAt: '2026-11-30T00:00:00.000Z',
        updatedAt: '2026-11-30T00:00:00.000Z',
      })
    })
    store.transaction(lead, tx => {
      tx.upsertRouteOverride({
        leadSessionId: lead,
        role: 'lead',
        provider: 'mock',
        model: 'mock-lead-session',
        reasoningEffort: null,
        updatedAt: '2026-11-30T00:00:00.000Z',
      })
    })
    expect(store.getRouteOverride(lead, 'lead')?.model).toBe('mock-lead-session')
    handles.pop()!.close()

    // Reopen: both the default and the override survive; the schema is unchanged.
    const second = open(path)
    expect(second.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    const reopened = new FusionStore(second)
    expect(reopened.getGlobalRoute('lead')).toEqual({ provider: 'mock', model: 'mock-lead-global', reasoningEffort: 'high' })
    expect(reopened.getRouteOverride(lead, 'lead')?.model).toBe('mock-lead-session')
    // Clearing the Session override never deletes the deployment default.
    reopened.clearRouteOverrides(lead, 'lead')
    expect(reopened.getRouteOverride(lead, 'lead')).toBeUndefined()
    expect(reopened.getGlobalRoute('lead')?.model).toBe('mock-lead-global')
    expect(reopened.getGlobalRoute('sidekick')?.model).toBe('mock-sidekick-global')
  })
})
