/**
 * Tool-surface oracle for the continuation read and the Lead-only batch
 * abandonment entries (E-06 WO-11/F14).
 *
 * The model-visible schema is not the authority: the tool body derives the
 * caller from the trusted native context and validates every argument before
 * the durable layer. These tests execute the real definitions and assert the
 * stable refusal code and the untouched durable domain instead of message text.
 *
 * @module tests/unit/m8e-service-tool-surfaces
 */

import { describe, expect, it } from 'vitest'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_QUERY_CONTINUATION_TOOL,
  scopeTagOf,
  type FusionErrorCode,
} from '../../packages/contracts/src/index.ts'
import { collabToolDefinitions } from '../../packages/host/src/tools.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** Stable code of the Fusion refusal `call` raised. */
async function refusalCodeOf(call: () => unknown): Promise<FusionErrorCode> {
  try {
    await call()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  throw new Error('expected the tool body to refuse')
}

/** One registered definition by its contract name. */
function definitionOf(definitions: readonly ToolDefinition[], name: string): ToolDefinition {
  const definition = definitions.find(candidate => candidate.name === name)
  if (definition === undefined) throw new Error('missing tool definition ' + name)
  return definition
}

describe('collaboration tool surfaces', () => {
  it('offers abandonment and continuation to the Lead, withholds abandonment from the Sidekick', () => {
    const harness = { service: {} as never }
    const lead = collabToolDefinitions(harness.service, { role: 'lead' }).map(definition => definition.name)
    expect(lead).toContain(COLLAB_BATCH_ABANDON_TOOL)
    expect(lead).toContain(COLLAB_QUERY_CONTINUATION_TOOL)
    const sidekick = collabToolDefinitions(harness.service, { role: 'sidekick' }).map(definition => definition.name)
    expect(sidekick).not.toContain(COLLAB_BATCH_ABANDON_TOOL)
    expect(sidekick).toContain(COLLAB_QUERY_CONTINUATION_TOOL)
  })

  it('refuses malformed continuation arguments, a role-mismatched caller, and an unknown batch without changing the domain', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const lead = await harness.createLead('lead-tool-surface')
      const definitions = collabToolDefinitions(harness.service, { role: 'lead' })
      const continuation = definitionOf(definitions, COLLAB_QUERY_CONTINUATION_TOOL)
      const abandon = definitionOf(definitions, COLLAB_BATCH_ABANDON_TOOL)
      const exec = { agent: lead, rootCallId: 'root-tool-surface', callId: 'call-tool-surface' } as never

      // Invalid argument: an empty reference never reaches the durable layer.
      await expect(refusalCodeOf(() => continuation.execute({ ref: '  ' }, exec))).resolves.toBe('INVALID_ARGUMENT')
      // Wrong record family: an argument refusal before any read.
      await expect(refusalCodeOf(() => continuation.execute({ ref: 'comm_not-a-continuation' }, exec))).resolves.toBe('INVALID_ARGUMENT')
      // Right family but no provable scope: the domain never guesses a miss.
      await expect(refusalCodeOf(() => continuation.execute({ ref: 'cont_missing' }, exec))).resolves.toBe('NOT_AUTHORIZED')
      // Proven in-domain identity with no record: the read reports its own absence.
      await expect(refusalCodeOf(() => continuation.execute({ ref: scopeTagOf('lead-tool-surface') + '~cont_missing' }, exec))).resolves.toBe('EVIDENCE_UNAVAILABLE')
      // The read-only surface leaves the durable domain exactly as it was.
      expect(harness.service.snapshot('lead-tool-surface')!.collaboration!.phase).toBe('idle')

      // Invalid arguments of the abandonment entry.
      await expect(refusalCodeOf(() => abandon.execute({ batchId: '', reason: 'why' }, exec))).resolves.toBe('INVALID_ARGUMENT')
      await expect(refusalCodeOf(() => abandon.execute({ batchId: 'batch-tool-surface', reason: ' ' }, exec))).resolves.toBe('INVALID_ARGUMENT')
      // Valid shape, but this domain has no active user task: the durable phase
      // gate refuses before any batch lookup can succeed.
      await expect(refusalCodeOf(() => abandon.execute({ batchId: 'batch-tool-surface', reason: 'why' }, exec))).resolves.toBe('INVALID_STATE')
      expect(harness.service.snapshot('lead-tool-surface')!.collaboration!.activeBatchId ?? null).toBeNull()

      // Role gating: a Sidekick-preset Session cannot drive the Lead-only entry.
      const impostor = await harness.createSidekickImpostor('sidekick-tool-surface')
      const sidekickExec = { agent: impostor, rootCallId: 'root-sidekick', callId: 'call-sidekick' } as never
      await expect(refusalCodeOf(() => abandon.execute({ batchId: 'batch-tool-surface', reason: 'why' }, sidekickExec))).resolves.toBe('NOT_AUTHORIZED')
      // Nothing the refused calls touched wrote a durable effect.
      expect(harness.service.snapshot('lead-tool-surface')!.collaboration!.activeBatchId ?? null).toBeNull()
    } finally {
      await harness.dispose()
    }
  })
})
