/**
 * The Sidekick approval hold at its exact trust boundaries.
 *
 * A held approval is a live native callback. Before one is exposed to the
 * client it must be bound to a durable Sidekick RoleBinding, an eligible
 * execution generation, exactly one observed native ask and a complete set of
 * native operation facts. Each refusal path is asserted on the real
 * implementation: the returned native outcome, the recorded operator
 * diagnostic, and the absence of any held occurrence.
 *
 * @module tests/unit/m8e-service-teardown-approval-hold
 */

import { describe, expect, it } from 'vitest'
import DshFusionPresetService from '../../packages/host/src/service.ts'

/** One observed native ask the hold may claim. */
const ASK = { nativeRequestId: 'request-1', toolName: 'bash', callId: 'call-1', seq: 3, nativeTurn: null }

/** Native events proving one bash operation facts record. */
const EVENTS = [
  { type: 'turn/start', seq: 1, data: {} },
  { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: 'echo ok' }) } },
]

interface HoldOptions {
  readonly coordinator?: unknown
  readonly binding?: unknown
  readonly takeAsk?: () => unknown
  readonly request?: Record<string, unknown>
  readonly evaluate?: () => unknown
}

/** Invoke the real hold against one crafted dependency set. */
function hold(options: HoldOptions = {}) {
  const published: string[] = []
  const failures: string[] = []
  const unavailable = new Map<string, string>()
  const held = new Map<string, unknown>()
  const binding = options.binding === undefined
    ? { role: 'sidekick', leadSessionId: 'lead-hold', activationId: 'activation-1', userTaskId: 'task-1', batchId: 'batch-1' }
    : options.binding
  const coordinator = options.coordinator === undefined
    ? {
        bindingOf: () => binding,
        evaluateApprovalRequest: options.evaluate ?? (() => ({ allowed: true })),
        authorityOf: () => ({ epoch: 7 }),
        recordApprovalRequest: () => ({ registered: true }),
        observationTokenOf: () => 'occurrence-token',
      }
    : options.coordinator
  const service = {
    coordinatorImpl: coordinator,
    approvalUnavailable: unavailable,
    note(message: string) {
      failures.push(message)
    },
    takeAsk: options.takeAsk ?? (() => ASK),
    held,
    publishProjection: (leadSessionId: string) => published.push(leadSessionId),
  }
  const request = {
    agent: { session: { id: 'sidekick-hold', header: { cwd: '/tmp/project' }, ownEvents: () => EVENTS } },
    toolName: 'bash',
    callId: 'call-1',
    reason: 'the user asked for it',
    ...options.request,
  }
  const holdApproval = (DshFusionPresetService.prototype as unknown as Record<string, unknown>).holdApproval as (
    this: unknown, leadSessionId: string, request: unknown,
  ) => Promise<string>
  return { promise: holdApproval.call(service, 'lead-hold', request), service, published, failures, unavailable, held }
}

describe('approval hold admission', () => {
  it('refuses a request with no coordinator and one with no durable RoleBinding', async () => {
    const noCoordinator = hold({ coordinator: null })
    await expect(noCoordinator.promise).resolves.toBe('unavailable')
    expect(noCoordinator.failures[0]).toContain('no durable RoleBinding')
    expect(noCoordinator.unavailable.get('lead-hold')).toContain('without a durable Sidekick binding')

    const noBinding = hold({ coordinator: {
      bindingOf: () => undefined,
      evaluateApprovalRequest: () => ({ allowed: true }),
    } })
    await expect(noBinding.promise).resolves.toBe('unavailable')
    expect(noBinding.unavailable.get('lead-hold')).toContain('without a durable Sidekick binding')
  })

  it('refuses a non-Sidekick binding without claiming the approval channel is unavailable', async () => {
    const { promise, failures, unavailable, held } = hold({ binding: { role: 'lead', leadSessionId: 'lead-hold' } })
    await expect(promise).resolves.toBe('unavailable')
    expect(failures[0]).toContain('refusing to hold a non-Sidekick approval')
    expect(unavailable.size).toBe(0)
    expect(held.size).toBe(0)
  })

  it('refuses a withdrawn generation and names whichever diagnostic the coordinator could prove', async () => {
    for (const eligibility of [
      { allowed: false, reason: 'the generation was withdrawn' },
      { allowed: false, code: 'TRANSITION_FAILED' },
      { allowed: false },
    ]) {
      const { promise, failures, unavailable } = hold({ evaluate: () => eligibility })
      await expect(promise).resolves.toBe('unavailable')
      expect(failures[0]).toContain('refusing to hold a withdrawn Sidekick approval')
      expect(unavailable.get('lead-hold')).toContain('outside its legal execution generation')
    }
    const reasonFailure = hold({ evaluate: () => ({ allowed: false, reason: 'reason-visible' }) })
    await expect(reasonFailure.promise).resolves.toBe('unavailable')
    expect(reasonFailure.failures[0]).toContain('reason-visible')
    const reasonless = hold({ evaluate: () => ({ allowed: false }) })
    await expect(reasonless.promise).resolves.toBe('unavailable')
    expect(reasonless.failures[0]).toContain('not eligible')
  })

  it('refuses an approval whose native occurrence was never observed', async () => {
    const { promise, failures, unavailable, held } = hold({ takeAsk: () => undefined })
    await expect(promise).resolves.toBe('unavailable')
    expect(failures[0]).toContain('native occurrence identity was not observed')
    expect(unavailable.get('lead-hold')).toContain('could not be matched to exactly one native occurrence identity')
    expect(held.size).toBe(0)
  })

  it('refuses an approval whose operation facts cannot be proven, including a request without a Call ID', async () => {
    const mismatch = hold({ takeAsk: () => ({ ...ASK, callId: 'other-call' }) })
    await expect(mismatch.promise).resolves.toBe('unavailable')
    expect(mismatch.failures[0]).toContain('operation facts are unavailable')
    expect(mismatch.unavailable.get('lead-hold')).toContain('exposes no operation facts')

    // A request that carries no Call ID is bound through the observed ask's
    // occurrence identity; the card keeps the neutral `request` native id.
    const noCallId = hold({ request: { callId: undefined } })
    const [bare] = [...noCallId.held.values()] as [{ record: Record<string, unknown>; settle(outcome: string): boolean }]
    expect(bare.record).toMatchObject({ nativeApprovalId: 'request', nativeRequestId: 'request-1' })
    expect('callId' in bare.record).toBe(false)
    bare.settle('allowed-once')
    await expect(noCallId.promise).resolves.toBe('allowed-once')
  })
})

describe('approval hold registration', () => {
  it('fails closed when the durable association cannot be written', async () => {
    const { promise, failures, unavailable, held } = hold({ coordinator: {
      bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-hold', activationId: null, userTaskId: null, batchId: null }),
      evaluateApprovalRequest: () => ({ allowed: true }),
      authorityOf: () => undefined,
      recordApprovalRequest: () => { throw new Error('database is locked') },
    } })
    await expect(promise).resolves.toBe('unavailable')
    expect(failures[0]).toContain('could not record a Sidekick approval association')
    expect(unavailable.get('lead-hold')).toContain('could not be persisted')
    expect(held.size).toBe(0)
  })

  it('refuses a conflicting occurrence identity and reports a terminal one without inventing a second callback', async () => {
    for (const registration of [
      { registered: false, status: 'conflict', reason: 'the same identity names different facts' },
      { registered: false, status: 'terminal', reason: null },
    ]) {
      const { promise, failures, unavailable, held } = hold({ coordinator: {
        bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-hold', activationId: null, userTaskId: null, batchId: null }),
        evaluateApprovalRequest: () => ({ allowed: true }),
        authorityOf: () => ({ epoch: 1 }),
        recordApprovalRequest: () => registration,
      } })
      await expect(promise).resolves.toBe('unavailable')
      expect(failures[0]).toContain('refused an approval registration')
      expect(held.size).toBe(0)
      if (registration.status === 'conflict') expect(unavailable.get('lead-hold')).toContain('reused with different facts')
      else expect(unavailable.size).toBe(0)
    }
  })

  it('refuses to expose an approval without a stable occurrence token', async () => {
    const { promise, failures, held } = hold({ coordinator: {
      bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-hold', activationId: null, userTaskId: null, batchId: null }),
      evaluateApprovalRequest: () => ({ allowed: true }),
      authorityOf: () => ({ epoch: 1 }),
      recordApprovalRequest: () => ({ registered: true }),
      observationTokenOf: () => null,
    } })
    await expect(promise).resolves.toBe('unavailable')
    expect(failures[0]).toContain('without an occurrence identity')
    expect(held.size).toBe(0)
  })
})

describe('approval hold settlement', () => {
  it('records the exact operation and settles allow, deny and abort exactly once', async () => {
    const allowed = hold()
    const outcome = allowed.promise
    expect(allowed.held.size).toBe(1)
    const [approvalId, entry] = [...allowed.held.entries()][0] as [string, {
      record: Record<string, unknown>
      settle(outcome: string): boolean
      abort(): void
    }]
    expect(entry.record).toMatchObject({
      callId: 'call-1',
      reason: 'the user asked for it',
      epoch: 7,
      batchId: 'batch-1',
      activationId: 'activation-1',
      nativeApprovalId: 'call-1',
      observationToken: 'occurrence-token',
    })
    expect(entry.record.operationComplete).toBe(true)
    expect(allowed.published).toEqual(['lead-hold'])
    expect(entry.settle('allowed-once')).toBe(true)
    expect(entry.settle('allowed-once')).toBe(false)
    await expect(outcome).resolves.toBe('allowed-once')
    expect(allowed.held.has(approvalId)).toBe(false)
  })

  it('keeps null batch, activation and reason identities on a proven bare-tool request', async () => {
    const { promise, held } = hold({
      request: { reason: undefined },
      coordinator: {
        bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-hold', activationId: null, userTaskId: null, batchId: null }),
        evaluateApprovalRequest: () => ({ allowed: true }),
        authorityOf: () => undefined,
        recordApprovalRequest: () => ({ registered: true }),
        observationTokenOf: () => 'token',
      },
    })
    const [entry] = [...held.values()] as [{ record: Record<string, unknown>; settle(outcome: string): boolean }]
    expect(entry.record).toMatchObject({ callId: 'call-1', epoch: 0, batchId: null, activationId: null, nativeApprovalId: 'call-1' })
    expect('reason' in entry.record).toBe(false)
    expect(entry.settle('rejected')).toBe(true)
    await expect(promise).resolves.toBe('rejected')
  })

  it('settles a signal that was already aborted without publishing a decidable occurrence', async () => {
    const controller = new AbortController()
    controller.abort()
    const { promise, held, published } = hold({ request: { signal: controller.signal } })
    await expect(promise).resolves.toBe('cancelled')
    expect(held.size).toBe(0)
    expect(published).toEqual([])
  })

  it('settles an occurrence cancelled by the native signal after it became decidable', async () => {
    const controller = new AbortController()
    const { promise, held, published } = hold({ request: { signal: controller.signal } })
    expect(held.size).toBe(1)
    expect(published).toEqual(['lead-hold'])
    controller.abort()
    await expect(promise).resolves.toBe('cancelled')
    expect(held.size).toBe(0)
    expect(published).toEqual(['lead-hold', 'lead-hold'])
  })
})
