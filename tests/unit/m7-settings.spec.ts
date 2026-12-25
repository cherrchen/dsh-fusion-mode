/**
 * M7-IRF deployment defaults and Session configuration snapshot (E1).
 *
 * Deployment defaults are the native plugin's own configuration: they are
 * parsed from the loader config (including its live volatile references), never
 * from a second durable copy. A Session's configuration is a per-Session
 * durable row that survives a Host restart and is never rewritten by a later
 * default change.
 *
 * @module tests/unit/m7-settings
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { deploymentDefaultsOf, autoOpenSidekickOf, readConfigValue } from '../../packages/host/src/route-config.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { FUSION_SCHEMA_VERSION } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'
import { FUSION_SERVICE_ENTRY_ID } from '../../packages/contracts/src/index.ts'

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

describe('M7-IRF deployment defaults come from the native plugin configuration (E1)', () => {
  it('reads complete, incomplete and volatile configured defaults', () => {
    expect(deploymentDefaultsOf(undefined)).toEqual({})
    expect(deploymentDefaultsOf({ lead: { provider: 'mock' } })).toEqual({})
    expect(deploymentDefaultsOf({
      lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' },
      sidekick: { provider: 'mock', model: 'mock-sidekick' },
    })).toEqual({
      lead: { provider: 'mock', model: 'mock-lead', reasoningEffort: 'high' },
      sidekick: { provider: 'mock', model: 'mock-sidekick' },
    })
    // A live volatile reference reads the current committed value, which is what
    // makes a native settings save visible without a second durable copy.
    let current = 'mock-lead-before'
    const live = { get: () => current }
    const config = { lead: { provider: 'mock', model: live as never } }
    expect(deploymentDefaultsOf(config).lead?.model).toBe('mock-lead-before')
    current = 'mock-lead-after'
    expect(deploymentDefaultsOf(config).lead?.model).toBe('mock-lead-after')
    expect(readConfigValue(live as never)).toBe('mock-lead-after')
  })

  it('reads the auto-open preference with the documented default', () => {
    expect(autoOpenSidekickOf(undefined)).toBe(true)
    expect(autoOpenSidekickOf({ autoOpenSidekick: false })).toBe(false)
    expect(autoOpenSidekickOf({ autoOpenSidekick: { get: () => false } as never })).toBe(false)
  })

  it('persists a Session configuration snapshot across a reopen', () => {
    const path = join(tempDir(), 'state.sqlite')
    const first = open(path)
    expect(first.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
    expect(FUSION_SCHEMA_VERSION).toBeGreaterThanOrEqual(10)
    const store = new FusionStore(first)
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
      tx.upsertRouteOverride({ leadSessionId: lead, role: 'lead', provider: 'mock', model: 'frozen-lead', reasoningEffort: 'high', updatedAt: '2026-11-30T00:00:01.000Z' })
      tx.upsertRouteOverride({ leadSessionId: lead, role: 'sidekick', provider: 'mock', model: 'frozen-sidekick', reasoningEffort: null, updatedAt: '2026-11-30T00:00:02.000Z' })
    })
    expect(store.getRouteOverride(lead, 'lead')).toMatchObject({ model: 'frozen-lead', reasoningEffort: 'high' })
    first.close()
    handles.pop()

    // A Host restart re-reads the same frozen configuration; it is not derived
    // from the deployment defaults at read time.
    const reopened = open(path)
    const second = new FusionStore(reopened)
    expect(second.getRouteOverride(lead, 'lead')).toMatchObject({ provider: 'mock', model: 'frozen-lead', reasoningEffort: 'high' })
    expect(second.getRouteOverride(lead, 'sidekick')).toMatchObject({ model: 'frozen-sidekick', reasoningEffort: null })
  })

  it('mounts the settings namespace on the service entry the bundle patch declares', () => {
    const patch = readFileSync(new URL('../../packages/bundle/cordis.patch.yml', import.meta.url), 'utf8')
    expect(patch).toContain('id: ' + FUSION_SERVICE_ENTRY_ID)
    expect(FUSION_SERVICE_ENTRY_ID).toBe('dsh-fusion-preset-service')
  })
})
