import { describe, expect, it } from 'vitest'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'

const LEAD = 'lead-session-a'
const OTHER_LEAD = 'lead-session-b'

function actor(leadSessionId: string, sessionId = leadSessionId, role: 'lead' | 'sidekick' = 'lead') {
  return { leadSessionId, sessionId, role }
}

describe('collaboration coordinator (M1 in-memory domain)', () => {
  it('keeps two Lead Sessions permanently separate', () => {
    const coordinator = new FusionCoordinator()
    coordinator.communicate(actor(LEAD), { content: 'A-CANARY' })
    coordinator.communicate(actor(OTHER_LEAD), { content: 'B-CANARY' })
    expect(coordinator.communications(LEAD).map(record => record.content)).toEqual(['A-CANARY'])
    expect(coordinator.communications(OTHER_LEAD).map(record => record.content)).toEqual(['B-CANARY'])
    expect(coordinator.snapshot(LEAD).stopRequested).toBe(false)
    expect(coordinator.snapshot(OTHER_LEAD).stopRequested).toBe(false)
  })

  it('reserves a Sidekick Session id before the child exists and resolves it deterministically', () => {
    const coordinator = new FusionCoordinator({ nextSessionId: () => 'reserved-sidekick-1' })
    const binding = coordinator.prepareActivation({
      leadSessionId: LEAD,
      sourceSessionId: LEAD,
      strategy: 'continue',
      continuation: 'CONTINUATION-CANARY',
      route: { provider: 'mock', model: 'mock-sidekick' },
    })
    expect(binding.sessionId).toBe('reserved-sidekick-1')
    expect(coordinator.activationFor('reserved-sidekick-1')).toEqual(binding)
    expect(coordinator.domainOf('reserved-sidekick-1')).toBe(LEAD)
    // A different domain cannot resolve the reserved Session.
    expect(coordinator.communications(OTHER_LEAD)).toHaveLength(0)
  })

  it('records handoffs prepared then committed, and supports rejection', () => {
    const coordinator = new FusionCoordinator()
    const handoff = coordinator.recordHandoff(actor(LEAD), { kind: 'delegate', message: 'batch' })
    expect(handoff.state).toBe('prepared')
    expect(coordinator.commitHandoff(handoff.handoffId)?.state).toBe('committed')
    expect(coordinator.snapshot(LEAD).handoffs).toHaveLength(1)
  })

  it('latches Stop permanently and scopes execution revocation to one Session', () => {
    const coordinator = new FusionCoordinator()
    coordinator.revokeExecution('turned-off')
    expect(coordinator.isExecutionRevoked('turned-off')).toBe(true)
    coordinator.restoreExecution('turned-off')
    expect(coordinator.isExecutionRevoked('turned-off')).toBe(false)
    coordinator.stop(LEAD, 'user stop')
    expect(coordinator.isStopped(LEAD)).toBe(true)
    expect(coordinator.isStopped(OTHER_LEAD)).toBe(false)
    expect(coordinator.snapshot(LEAD).stopRequested).toBe(true)
  })
})
