/**
 * M8-E recovery-case identity collision oracle.
 *
 * Dependency-level mock only: `node:crypto.randomUUID` is forced to repeat one
 * value so the coordinator's duplicate-case guard is exercised. The coordinator
 * and the real SQLite store stay real.
 *
 * @module tests/unit/m8e-coordinator-crypto.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

let uuidCalls = 0
const UUID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
vi.mock('node:crypto', async importOriginal => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, randomUUID: () => { uuidCalls += 1; return UUID } }
})

let FusionCoordinatorClass: typeof import('../../packages/host/src/coordinator.ts').FusionCoordinator | undefined

const dirs: string[] = []

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('recovery case collision guard', () => {
  it('does not insert a second case when the generated identity already exists', async () => {
    if (FusionCoordinatorClass === undefined) {
      FusionCoordinatorClass = (await import('../../packages/host/src/coordinator.ts')).FusionCoordinator
    }
    const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-crypto-'))
    dirs.push(dir)
    const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
    const store = new FusionStore(database)
    const lead = brandAs<'LeadSessionId'>('lead')
    const coordinator = new FusionCoordinatorClass({ store, generateId: prefix => prefix + '-x', nextSessionId: () => 'sk-x' })
    coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
    coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    const first = coordinator.openStartupRecoveryCase(lead, 'uncertain', ['first observation'])
    expect(first).toBe('recovery-' + UUID)
    // A new unresolved fact changes the occurrence, but the generated id collides.
    store.transaction(lead, tx => tx.insertEffect({
      leadSessionId: lead, effectId: brandAs<'EffectId'>('effect-uncertain'), operationKey: brandAs<'OperationKey'>('op-uncertain'),
      handoffId: null, activationId: null, effectType: 'start-activation', targetSessionId: brandAs<'NativeSessionId'>('sk-x'),
      expectedEpoch: 1, payloadHash: 'h', payloadText: null, state: 'uncertain', nativeReceipt: null, failureReason: null,
      createdAt: 'now', updatedAt: 'now',
    }))
    const second = coordinator.openStartupRecoveryCase(lead, 'uncertain', ['second observation'])
    expect(second).toBe(first)
    expect(uuidCalls).toBeGreaterThanOrEqual(2)
    const cases = store.listRecoveryCases(lead)
    expect(cases.filter(entry => entry.caseId === first)).toHaveLength(1)
    database.close()
  })
})
