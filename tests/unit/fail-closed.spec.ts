import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandAs } from '../../packages/contracts/src/index.ts'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { mountCompat } from '../support/compat.ts'

const dirs: string[] = []

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

async function mountUnavailable(): Promise<Context> {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-unavailable-'))
  dirs.push(dir)
  const blocker = join(dir, 'blocker')
  writeFileSync(blocker, 'not a directory')
  const ctx = new Context()
  await mountCompat(ctx)
  await ctx.plugin(DshFusionPresetService, { sidekickPreset: null, databasePath: join(blocker, 'state.sqlite') })
  return ctx
}

describe('production fail-closed assembly (E1)', () => {
  it('reports unavailable storage and refuses collaboration commands', async () => {
    const ctx = await mountUnavailable()
    try {
      const service = ctx.dshFusionPreset
      expect(service.storageStatus.available).toBe(false)
      expect(service.storageStatus.reason).not.toBeNull()
      expect(service.coordinator).toBeNull()
      expect(service.snapshot('lead')).toBeNull()
      const actor = {
        leadSessionId: brandAs<'LeadSessionId'>('lead'),
        sessionId: brandAs<'NativeSessionId'>('lead'),
        role: 'lead' as const,
        epoch: 1,
      }
      await expect(service.communicate(actor, { content: 'NO' }, brandAs<'OperationKey'>('op'))).rejects.toThrow(/unavailable/)
      const stopped = service.stop('lead', 'user stop')
      expect(stopped.persisted).toBe(false)
      expect(stopped.failure).not.toBeNull()
      // The refusal is explicit and diagnostic, not a silent memory fallback.
      expect(service.diagnostics.length).toBeGreaterThan(0)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
