/**
 * M8-E coordinator option-default cleanup arms.
 *
 * @module tests/unit/m8e-coordinator-options.spec
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { ControlCommandRequest, TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { hashPayload } from '../../packages/host/src/domain/identity.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const dirs: string[] = []

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('orphan cleanup option defaults', () => {
  it('uses the default minimum age and the default artifact store factory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-m8e-options-'))
    dirs.push(dir)
    const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
    const store = new FusionStore(database)
    const coordinator = new FusionCoordinator({
      store,
      artifactRootOf: leadSessionId => join(dir, 'artifacts', String(leadSessionId)),
    })
    coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>('lead'))
    coordinator.leadTurnStarted(brandAs<'NativeSessionId'>('lead'))
    // Quiescent domain: the cleanup contract only admits idle/stopped domains.
    const record = store.getCollaboration(brandAs<'LeadSessionId'>('lead'))!
    store.transaction(brandAs<'LeadSessionId'>('lead'), tx => tx.updateCollaboration({
      ...record, phase: 'idle', ownerSessionId: null,
    }))
    const actor: TrustedActor = {
      leadSessionId: brandAs<'LeadSessionId'>('lead'),
      sessionId: brandAs<'NativeSessionId'>('lead'),
      role: 'lead',
      epoch: coordinator.authorityOf('lead')!.epoch,
    }
    const control: ControlCommandRequest = { commandId: 'preview-1', payloadHash: hashPayload({ preview: true }) }
    // No olderThanMs override and no artifactStoreOf: both defaults are used.
    const admission = await coordinator.previewOrphanArtifactCleanupForDomain({ actor, control })
    expect(admission.replayed).toBe(false)
    expect(admission.preview.kind).toBe('orphan-artifact-cleanup-preview')
    expect(admission.preview.candidates).toEqual([])
    database.close()
  })
})
