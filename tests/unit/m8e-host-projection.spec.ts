/**
 * Durable publication of the Fusion projection and handoff records.
 *
 * Both records are log-only ignorable events: the fold above consumes them, the
 * model never sees them, and a refresh rebuilds the client card from the log.
 * The oracles read the committed event back through the native plugin-record
 * reader instead of trusting the writer's arguments.
 *
 * @module tests/unit/m8e-host-projection
 */

import { describe, expect, it } from 'vitest'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import {
  appendFusionHandoff,
  appendFusionProjection,
  emptyProjection,
  fusionProjectionDefinition,
  registerFusionProjection,
  FUSION_HANDOFF_RECORD,
  FUSION_PROJECTION_RECORD,
} from '../../packages/host/src/projection.ts'
import type { FusionHandoffEvent } from '../../packages/contracts/src/index.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

describe('projection publication records', () => {
  it('commits the projection and handoff as distinct ignorable plugin records', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const lead = await harness.createLead('lead-projection-record')
      const view = { ...emptyProjection(lead.session.header as never), present: true, projectionRevision: 3 }
      appendFusionProjection(lead.session, view)
      const projectionRecord = pluginRecordOf(lead.session.ownEvents().at(-1)!)
      expect(projectionRecord?.type).toBe(FUSION_PROJECTION_RECORD)
      expect(projectionRecord?.data).toEqual(view)

      const handoff = {
        handoffId: 'handoff-record-1',
        kind: 'delegate',
        batchId: null,
        sidekickSessionId: null,
        activationId: null,
        summary: 'objective report',
        createdAt: new Date(0).toISOString(),
      } as unknown as FusionHandoffEvent
      appendFusionHandoff(lead.session, handoff)
      const handoffRecord = pluginRecordOf(lead.session.ownEvents().at(-1)!)
      expect(handoffRecord?.type).toBe(FUSION_HANDOFF_RECORD)
      expect(handoffRecord?.data).toEqual(handoff)
      // The two record families never collide on one event.
      expect(projectionRecord?.type).not.toBe(handoffRecord?.type)
    } finally {
      await harness.dispose()
    }
  })

  it('registers the Definition itself under the plugin key', async () => {
    const registered: unknown[] = []
    const handle = await registerFusionProjection({
      register: async (definition: unknown) => {
        registered.push(definition)
        return { key: 'fusion' } as never
      },
    } as never)
    expect(registered).toEqual([fusionProjectionDefinition])
    expect(fusionProjectionDefinition.key).toBe('fusion')
    expect(handle).toEqual({ key: 'fusion' })
  })
})
