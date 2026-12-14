/**
 * Sidekick approval hold admission.
 *
 * The native approval waterfall may only be held for a provable Sidekick
 * occurrence: the durable role binding, the execution generation, the native
 * ask identity and the operation facts must all agree. Every refusal here is
 * fail-closed — the native request receives `unavailable` and no hold exists —
 * while an accepted hold is exactly one in-process callback.
 *
 * @module tests/unit/m8e-service-native-approval
 */

import { describe, expect, it } from 'vitest'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

/** Private approval surface driven with recording doubles. */
interface ApprovalProbe {
  coordinatorImpl: unknown
  pendingAsks: Map<string, unknown[]>
  held: Map<string, { settle: (outcome: string) => boolean; abort: () => void; record: { approvalId: string } }>
  approvalUnavailable: Map<string, string>
  publishProjection(leadSessionId: string): void
  holdApproval(leadSessionId: string, request: unknown): Promise<string>
  observeApprovalDecided(sessionId: string, event: { readonly data: unknown }): void
}

const LEAD = 'lead-approval-hold'
const SIDEKICK = 'sidekick-approval-hold'

function ask(nativeRequestId = 'ask-1', toolName = 'bash', callId = 'call-1', seq = 2): Record<string, unknown> {
  return { nativeRequestId, toolName, callId, seq, nativeTurn: '1' }
}

function session(callArguments: unknown = JSON.stringify({ command: 'pnpm test' })): Record<string, unknown> {
  return {
    id: SIDEKICK,
    header: { cwd: '/tmp/cwd' },
    ownEvents: () => [
      { seq: 1, type: 'turn/start', data: {} },
      { seq: 2, type: 'tool/call', data: { name: 'bash', callId: 'call-1', arguments: callArguments } },
    ],
  }
}

function request(overrides: Record<string, unknown> = {}, signal?: AbortSignal): Record<string, unknown> {
  return {
    agent: { session: session() },
    toolName: 'bash',
    callId: 'call-1',
    reason: 'the fixture needs the build result',
    ...signal === undefined ? {} : { signal },
    ...overrides,
  }
}

function binding(role: 'lead' | 'sidekick' = 'sidekick'): Record<string, unknown> {
  return {
    role,
    leadSessionId: LEAD,
    activationId: role === 'sidekick' ? 'activation-1' : null,
    userTaskId: 'task-1',
    batchId: 'batch-1',
  }
}

function coordinatorDouble(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bindingOf: () => binding(),
    evaluateApprovalRequest: () => ({ allowed: true }),
    authorityOf: () => ({ epoch: 3 }),
    recordApprovalRequest: () => ({ registered: true, status: 'created', reason: null }),
    observationTokenOf: () => 'observation-token',
    ...overrides,
  }
}

describe('Sidekick approval hold admission', () => {
  it('refuses a hold with no durable domain or no RoleBinding', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishProjection
    try {
      probe.publishProjection = () => undefined
      probe.coordinatorImpl = null
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      probe.coordinatorImpl = coordinatorDouble({ bindingOf: () => undefined })
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(probe.approvalUnavailable.get(LEAD)).toContain('without a durable Sidekick binding')
      expect(probe.held.size).toBe(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishProjection = originalPublish
      await harness.dispose()
    }
  })

  it('refuses a non-Sidekick binding and every withdrawn execution generation', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishProjection
    try {
      probe.publishProjection = () => undefined
      probe.coordinatorImpl = coordinatorDouble({ bindingOf: () => binding('lead') })
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('refusing to hold a non-Sidekick approval'))).toBe(true)
      for (const eligibility of [
        { allowed: false, reason: 'withdrawn generation' },
        { allowed: false, code: 'INVALID_STATE' },
        { allowed: false },
      ]) {
        probe.coordinatorImpl = coordinatorDouble({ evaluateApprovalRequest: () => eligibility })
        await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      }
      expect(probe.approvalUnavailable.get(LEAD)).toContain('outside its legal execution generation')
      expect(probe.held.size).toBe(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishProjection = originalPublish
      await harness.dispose()
    }
  })

  it('refuses an ask with no observed occurrence, two indistinguishable asks or no operation facts', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishProjection
    try {
      probe.publishProjection = () => undefined
      probe.coordinatorImpl = coordinatorDouble()
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(probe.approvalUnavailable.get(LEAD)).toContain('could not be matched to exactly one native occurrence identity')

      probe.pendingAsks.set(SIDEKICK, [ask(), ask()])
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('indistinguishable native asks'))).toBe(true)

      probe.pendingAsks.set(SIDEKICK, [ask()])
      await expect(probe.holdApproval(LEAD, request({ agent: { session: session('not-json') } }))).resolves.toBe('unavailable')
      expect(probe.approvalUnavailable.get(LEAD)).toContain('exposes no operation facts')

      // An ask carrying no Call ID can be matched, but its operation is unprovable.
      probe.pendingAsks.set(SIDEKICK, [ask('ask-1', 'bash', null)])
      await expect(probe.holdApproval(LEAD, request({ callId: undefined }))).resolves.toBe('unavailable')

      // A recorded ask for another tool is not this waterfall occurrence.
      probe.pendingAsks.set(SIDEKICK, [ask('ask-2', 'run_code', 'call-1')])
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(probe.held.size).toBe(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishProjection = originalPublish
      await harness.dispose()
    }
  })

  it('refuses a hold whose durable association cannot be recorded', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishProjection
    try {
      probe.publishProjection = () => undefined
      probe.coordinatorImpl = coordinatorDouble({ recordApprovalRequest: () => { throw new Error('injected association failure') } })
      probe.pendingAsks.set(SIDEKICK, [ask()])
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(probe.approvalUnavailable.get(LEAD)).toContain('could not be persisted')

      for (const registration of [
        { registered: false, status: 'duplicate', reason: 'already pending' },
        { registered: false, status: 'duplicate', reason: null },
        { registered: false, status: 'conflict', reason: 'different facts' },
      ]) {
        probe.coordinatorImpl = coordinatorDouble({ recordApprovalRequest: () => registration })
        probe.pendingAsks.set(SIDEKICK, [ask()])
        await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      }
      expect(probe.approvalUnavailable.get(LEAD)).toContain('identity was reused with different facts')

      probe.coordinatorImpl = coordinatorDouble({ observationTokenOf: () => null })
      probe.pendingAsks.set(SIDEKICK, [ask()])
      await expect(probe.holdApproval(LEAD, request())).resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('without an occurrence identity'))).toBe(true)
      expect(probe.held.size).toBe(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishProjection = originalPublish
      await harness.dispose()
    }
  })

  it('holds exactly one callback for an aborted or decided native request', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishProjection
    let publications = 0
    try {
      probe.publishProjection = () => { publications += 1 }
      probe.coordinatorImpl = coordinatorDouble({ authorityOf: () => undefined })
      probe.pendingAsks.set(SIDEKICK, [ask()])
      const preAborted = new AbortController()
      preAborted.abort()
      await expect(probe.holdApproval(LEAD, request({}, preAborted.signal))).resolves.toBe('cancelled')
      expect(probe.held.size).toBe(0)

      probe.pendingAsks.set(SIDEKICK, [ask()])
      const controller = new AbortController()
      const pending = probe.holdApproval(LEAD, request({}, controller.signal))
      expect(probe.held.size).toBe(1)
      controller.abort()
      await expect(pending).resolves.toBe('cancelled')
      expect(probe.held.size).toBe(0)

      // One matching occurrence and one unrelated ask keeps the unrelated one.
      probe.pendingAsks.set(SIDEKICK, [ask('ask-1', 'bash', 'call-1'), ask('ask-unrelated', 'read', 'call-9')])
      const controllerTwo = new AbortController()
      const pendingTwo = probe.holdApproval(LEAD, request({}, controllerTwo.signal))
      expect(probe.pendingAsks.get(SIDEKICK)).toHaveLength(1)
      controllerTwo.abort()
      await expect(pendingTwo).resolves.toBe('cancelled')

      // A Sidekick binding without batch or activation still records null facts.
      probe.coordinatorImpl = coordinatorDouble({ bindingOf: () => ({ ...binding(), batchId: null, activationId: null }) })
      probe.pendingAsks.set(SIDEKICK, [ask()])
      const withoutFacts = new AbortController()
      const pendingWithoutFacts = probe.holdApproval(LEAD, request({}, withoutFacts.signal))
      expect(probe.held.size).toBe(1)
      withoutFacts.abort()
      await expect(pendingWithoutFacts).resolves.toBe('cancelled')

      probe.coordinatorImpl = coordinatorDouble()
      probe.pendingAsks.set(SIDEKICK, [ask()])
      const decided = probe.holdApproval(LEAD, request({ reason: undefined }))
      const held = [...probe.held.values()][0]!
      expect(held.record.approvalId).toBe('approval_ask-1')
      expect(held.settle('allowed-once')).toBe(true)
      expect(held.settle('allowed-once')).toBe(false)
      await expect(decided).resolves.toBe('allowed-once')
      expect(probe.held.size).toBe(0)
      expect(publications).toBeGreaterThanOrEqual(2)
    } finally {
      probe.coordinatorImpl = original
      probe.publishProjection = originalPublish
      await harness.dispose()
    }
  })
})

describe('native approval outcome observation', () => {
  it('drops the matching held callback, keeps a foreign one and ignores unreadable outcomes', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const probe = harness.service as unknown as ApprovalProbe & {
      held: Map<string, { record: { leadSessionId: string; sessionId: string; nativeRequestId: string; approvalId: string }; settle: (outcome: string) => boolean; abort: () => void }>
    }
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      probe.observeApprovalDecided(SIDEKICK, { data: { id: 'approval-decided', outcome: 'rejected' } })
      probe.coordinatorImpl = { evidenceLeadOf: () => undefined }
      probe.observeApprovalDecided(SIDEKICK, { data: { id: 'approval-decided', outcome: 4 } })

      probe.held.set('approval-decided', {
        record: { leadSessionId: LEAD, sessionId: SIDEKICK, nativeRequestId: 'ask-decided', approvalId: 'approval-decided' },
        settle: () => true,
        abort: () => undefined,
      })
      probe.held.set('approval-foreign', {
        record: { leadSessionId: LEAD, sessionId: 'sidekick-other', nativeRequestId: 'ask-other', approvalId: 'approval-foreign' },
        settle: () => true,
        abort: () => undefined,
      })
      probe.observeApprovalDecided(SIDEKICK, { data: { id: 'ask-decided', outcome: 'allowed-once' } })
      expect(probe.held.has('approval-decided')).toBe(false)
      expect(probe.held.has('approval-foreign')).toBe(true)

      probe.coordinatorImpl = { evidenceLeadOf: () => undefined }
      probe.observeApprovalDecided(SIDEKICK, { data: { id: 'ask-decided', outcome: 'future-outcome' } })
    } finally {
      probe.held.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})
