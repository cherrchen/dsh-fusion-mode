/**
 * M8-D trusted `/fusion` orphan-cleanup control-entry evidence.
 *
 * The coordinator unit matrix proves the durable state machine. This native
 * composition proves the user-facing trusted command path itself: the model is
 * not involved, the exact digest is copied back with the explicit confirmation
 * token, a replay returns the recorded outcome, and only the per-domain artifact
 * object is removed.
 *
 * @module tests/native/m8-d-cleanup-control
 */

import { access, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { artifactRootForDomain, ArtifactStore, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION } from '../../packages/host/src/infrastructure/artifacts/index.ts'
import { mountFusionHarness } from './support/fusion-harness.ts'
import { textResponse } from './support/mock-adapter.ts'

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

describe('M8-D orphan cleanup trusted control entry', () => {
  it('requires the exact digest and confirmation token through /fusion and deletes only the previewed orphan', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('ready')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-cleanup-control')
      const root = artifactRootForDomain(harness.databasePath, 'lead-cleanup-control')
      const store = new ArtifactStore({ root })
      const artifact = await store.put(new TextEncoder().encode('user authorized cleanup control evidence'), 'text/plain')
      const old = new Date('2000-01-01T00:00:00.000Z')
      const path = join(root, ...artifact.relativePath.split('/'))
      await utimes(path, old, old)

      const missingArgs = await harness.service.runControlCommand(lead, { action: 'cleanup-confirm', args: [] }, 'cmd-cleanup-missing')
      expect(missingArgs.ok).toBe(false)
      expect(missingArgs.text).toContain('usage: /fusion cleanup-confirm')
      expect(await exists(path)).toBe(true)

      const preview = await harness.service.runControlCommand(lead, { action: 'cleanup-preview', args: [] }, 'cmd-cleanup-preview')
      expect(preview.ok).toBe(true)
      expect(preview.text).toContain('1 candidate file(s) selected')
      expect(preview.text).toContain('authoritative SQLite history is not deleted')
      const digest = /digest ([0-9a-f]{64})/u.exec(preview.text)?.[1]
      expect(digest).toBeDefined()

      const wrongToken = await harness.service.runControlCommand(lead, {
        action: 'cleanup-confirm', args: [digest!, 'DELETE_EVERYTHING'],
      }, 'cmd-cleanup-wrong-token')
      expect(wrongToken.ok).toBe(false)
      expect(wrongToken.text).toContain(ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION)
      expect(await exists(path)).toBe(true)

      const confirmed = await harness.service.runControlCommand(lead, {
        action: 'cleanup-confirm', args: [digest!, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION],
      }, 'cmd-cleanup-confirm')
      expect(confirmed.ok).toBe(true)
      expect(confirmed.text).toContain('1 deleted')
      expect(confirmed.text).toContain('approvals, recovery state and other domains were not deleted')
      expect(await exists(path)).toBe(false)

      const replayed = await harness.service.runControlCommand(lead, {
        action: 'cleanup-confirm', args: [digest!, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION],
      }, 'cmd-cleanup-confirm')
      expect(replayed.ok).toBe(true)
      expect(replayed.text).toContain('already applied')
    } finally {
      await harness.dispose()
    }
  })
})
