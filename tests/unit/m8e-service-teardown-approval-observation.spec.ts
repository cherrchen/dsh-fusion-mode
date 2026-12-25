/**
 * Approval observation, decision admission and the native request gate.
 *
 * The durable approval association follows the native `approval/asked` /
 * `approval/decided` audit pair, never the submitted user decision. These
 * tests drive that observation seam, the single-occurrence matching rule, the
 * post-unload decision fence and the `approvalBridge: 'hold'` waterfall gate.
 *
 * @module tests/unit/m8e-service-teardown-approval-observation
 */

import { describe, expect, it } from 'vitest'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID } from '../../packages/contracts/src/index.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

type AnyRecord = Record<string, unknown>

/** Invoke one real private method with a crafted receiver. */
function invoke(thisArg: unknown, name: string, ...args: unknown[]): unknown {
  const method = (DshFusionPresetService.prototype as unknown as Record<string, unknown>)[name] as (
    this: unknown, ...rest: unknown[]
  ) => unknown
  return method.call(thisArg, ...args)
}

describe('native approval observation', () => {
  it('records exactly the two audit fields it can prove and bounds the pending list', () => {
    const pendingAsks = new Map<string, AnyRecord[]>()
    const turnSeqOf = new Map<string, number>([['session-observed', 11]])
    const waits: string[] = []
    const service = {
      pendingAsks,
      turnSeqOf,
      coordinatorImpl: { markWaitingApproval: (id: string) => waits.push(id) },
    }
    // A malformed audit event proves no occurrence identity and is ignored.
    invoke(service, 'observeApprovalAsked', 'session-observed', { seq: 1, data: { toolName: 'bash' } })
    invoke(service, 'observeApprovalAsked', 'session-observed', { seq: 1, data: { id: 'r', toolName: 7 } })
    expect(pendingAsks.size).toBe(0)

    invoke(service, 'observeApprovalAsked', 'session-observed', {
      seq: 2,
      data: { id: 'request-a', toolName: 'bash', callId: 'call-a' },
    })
    invoke(service, 'observeApprovalAsked', 'session-observed', {
      seq: 3,
      data: { id: 'request-b', toolName: 'run_code' },
    })
    expect(pendingAsks.get('session-observed')).toEqual([
      { nativeRequestId: 'request-a', toolName: 'bash', callId: 'call-a', seq: 2, nativeTurn: '11' },
      { nativeRequestId: 'request-b', toolName: 'run_code', callId: null, seq: 3, nativeTurn: '11' },
    ])
    expect(waits).toEqual(['session-observed', 'session-observed'])

    // A Session outside a turn has no turn identity; the resolver then uses the
    // committed turn boundary instead of guessing one.
    invoke(service, 'observeApprovalAsked', 'session-outside-turn', { seq: 4, data: { id: 'request-c', toolName: 'bash' } })
    expect(pendingAsks.get('session-outside-turn')?.[0]?.nativeTurn).toBeNull()

    for (let index = 0; index < 34; index += 1) {
      invoke(service, 'observeApprovalAsked', 'session-observed', {
        seq: 10 + index,
        data: { id: 'bounded-' + String(index), toolName: 'bash' },
      })
    }
    // Only the 32 most recent asks remain: an ask that never reached the
    // waterfall is dead weight, and the oldest one is evicted deliberately.
    expect(pendingAsks.get('session-observed')).toHaveLength(32)
    expect(pendingAsks.get('session-observed')?.[0]?.nativeRequestId).toBe('bounded-2')
  })

  it('applies the authoritative native outcome and drops the occurrence from every in-process set', () => {
    const pendingAsks = new Map<string, AnyRecord[]>([['session-decided', [
      { nativeRequestId: 'request-1' },
      { nativeRequestId: 'request-2' },
    ]]])
    const held = new Map<string, { record: AnyRecord }>([
      ['approval-foreign-session', { record: { sessionId: 'session-other', nativeRequestId: 'request-1' } }],
      ['approval-foreign-request', { record: { sessionId: 'session-decided', nativeRequestId: 'request-other' } }],
      ['approval-owned', { record: { sessionId: 'session-decided', nativeRequestId: 'request-1' } }],
    ])
    const failures: string[] = []
    const applied: unknown[] = []
    const settled: string[] = []
    const service = {
      pendingAsks,
      held,
      note: (message: string) => failures.push(message),
      coordinatorImpl: {
        evidenceLeadOf: () => 'lead-decided',
        applyApprovalNativeOutcome: (...args: unknown[]) => applied.push(args),
        approvalQueue: () => [{ approvalId: 'still-pending' }],
        markApprovalSettled: (sessionId: string) => settled.push(sessionId),
      },
    }
    // A malformed decided event proves no identity.
    invoke(service, 'observeApprovalDecided', 'session-decided', { data: {} })
    expect(pendingAsks.get('session-decided')).toHaveLength(2)

    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-1', outcome: 'allowed-once' } })
    expect(pendingAsks.get('session-decided')).toEqual([{ nativeRequestId: 'request-2' }])
    expect([...held.keys()]).toEqual(['approval-foreign-session', 'approval-foreign-request'])
    expect(applied).toEqual([['lead-decided', 'request-1', 'allowed-once', 'native approval audit outcome']])
    // Another occurrence is still outstanding: the phase must not claim the
    // Session returned to `sidekick-active`.
    expect(settled).toEqual([])

    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-2', outcome: 'unavailable' } })
    expect(pendingAsks.has('session-decided')).toBe(false)
    expect(applied).toHaveLength(2)

    // An outcome the native audit never emits cannot advance durable state.
    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-2', outcome: 'invented' } })
    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-2', outcome: 7 } })
    expect(applied).toHaveLength(2)

    // Once the queue drains, the exact Sidekick Session is marked settled.
    service.coordinatorImpl.approvalQueue = () => []
    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-2', outcome: 'rejected' } })
    expect(settled).toEqual(['session-decided'])
    expect(applied).toHaveLength(3)

    // A recording failure is reported, never hidden.
    service.coordinatorImpl.applyApprovalNativeOutcome = () => { throw new Error('durable write failed') }
    invoke(service, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-2', outcome: 'cancelled' } })
    expect(failures.some(message => message.includes('could not record the native approval outcome'))).toBe(true)

    // No coordinator: the in-process occurrence is still withdrawn.
    const withoutCoordinator = {
      pendingAsks: new Map([['session-decided', [{ nativeRequestId: 'request-9' }]]]),
      held: new Map(),
      note: () => undefined,
      coordinatorImpl: null,
    }
    invoke(withoutCoordinator, 'observeApprovalDecided', 'session-decided', { data: { id: 'request-9', outcome: 'rejected' } })
    expect(withoutCoordinator.pendingAsks.has('session-decided')).toBe(false)
  })

  it('matches one waterfall request to exactly one observed ask, or fails closed', () => {
    const failures: string[] = []
    const service = {
      note: (message: string) => failures.push(message),
      turnSeqOf: new Map<string, number>([['session-ask', 4]]),
      pendingAsks: new Map<string, AnyRecord[]>(),
    }
    expect(invoke(service, 'takeAsk', 'session-unknown', 'bash', 'call-1')).toBeUndefined()

    service.pendingAsks.set('session-ask', [
      { nativeRequestId: 'earlier-turn', toolName: 'bash', callId: 'call-1', nativeTurn: '2' },
      { nativeRequestId: 'this-turn', toolName: 'bash', callId: 'call-1', nativeTurn: '4' },
    ])
    // The ask left from an earlier turn is not this waterfall's request.
    expect(invoke(service, 'takeAsk', 'session-ask', 'bash', 'call-1')).toMatchObject({ nativeRequestId: 'this-turn' })
    expect(service.pendingAsks.get('session-ask')).toHaveLength(1)

    // Two indistinguishable current asks cannot be attributed safely.
    service.pendingAsks.set('session-ask', [
      { nativeRequestId: 'duplicate-a', toolName: 'bash', callId: 'call-1', nativeTurn: '4' },
      { nativeRequestId: 'duplicate-b', toolName: 'bash', callId: 'call-1', nativeTurn: '4' },
    ])
    expect(invoke(service, 'takeAsk', 'session-ask', 'bash', 'call-1')).toBeUndefined()
    expect(failures.some(message => message.includes('indistinguishable native asks'))).toBe(true)
    expect(service.pendingAsks.get('session-ask')).toHaveLength(2)

    // A different tool or Call ID is not this request.
    expect(invoke(service, 'takeAsk', 'session-ask', 'run_code', 'call-1')).toBeUndefined()
    expect(invoke(service, 'takeAsk', 'session-ask', 'bash', 'call-2')).toBeUndefined()

    // An ask with no turn identity is accepted while the Session has no
    // recorded turn (the aa form the Host itself writes outside a turn).
    service.pendingAsks.set('session-ask', [{ nativeRequestId: 'turnless', toolName: 'bash', callId: null, nativeTurn: null }])
    service.turnSeqOf.delete('session-ask')
    expect(invoke(service, 'takeAsk', 'session-ask', 'bash', null)).toMatchObject({ nativeRequestId: 'turnless' })
    expect(service.pendingAsks.has('session-ask')).toBe(false)
  })
})

describe('approval decision admission after withdrawal', () => {
  it('refuses a decision while unloading, without a resident Lead, and after a run-time revocation', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-decision-fence')
      const held = harness.service['held']
      const make = (approvalId: string, sessionId: string, leadSessionId = 'lead-decision-fence') => ({
        record: { approvalId, sessionId, leadSessionId, nativeRequestId: approvalId },
        settle: () => { throw new Error('the native request must not settle on a refused decision') },
        abort: () => undefined,
      })

      // A held occurrence of an unknown Lead cannot name a resident agent.
      held.set('approval-no-agent', make('approval-no-agent', 'sidekick-fence', 'lead-not-resident'))
      expect(harness.service.decideApproval('lead-not-resident', 'approval-no-agent', 'token', 'deny')).toBe(false)
      expect(held.has('approval-no-agent')).toBe(true)
      held.delete('approval-no-agent')

      // A matching durable occurrence whose Lead is not resident cannot be
      // decided in this process.
      held.set('approval-command-no-agent', make('approval-command-no-agent', 'sidekick-fence', 'lead-command-no-agent'))
      const commandOutcome = await harness.service['decideApprovalByCommand'](
        'lead-command-no-agent', 'approval-command-no-agent', 'token', 'deny', { commandId: 'command-no-agent' },
      ) as { ok: boolean; text: string }
      expect(commandOutcome).toEqual({ ok: false, text: 'the Lead Agent is not resident in this Host process' })
      held.delete('approval-command-no-agent')

      // A revocation latch refuses the decision before any durable transaction.
      harness.service['runtimeRevoked'].set('lead-decision-fence', 'injected run-time withdrawal')
      held.set('approval-revoked', make('approval-revoked', 'sidekick-fence'))
      expect(harness.service.decideApproval('lead-decision-fence', 'approval-revoked', 'token', 'allow-once')).toBe(false)
      expect(held.has('approval-revoked')).toBe(true)
      held.delete('approval-revoked')
      harness.service['runtimeRevoked'].delete('lead-decision-fence')

      // Plugin unload settles every held native callback as cancelled; a
      // settle that throws is reported and never blocks the teardown.
      held.set('approval-unloading', make('approval-unloading', 'sidekick-fence'))
      await harness.disposeService()
      expect(harness.service.diagnostics.some(line => line.includes('could not settle a held approval during plugin unload'))).toBe(true)
      expect(harness.service['teardownDenial']()).toContain('plugin is unloading')
      // An occurrence still present after teardown may not be decided on stale
      // durable eligibility; the pending row stays for startup recovery.
      held.set('approval-unloading', make('approval-unloading', 'sidekick-fence'))
      expect(harness.service.decideApproval('lead-decision-fence', 'approval-unloading', 'token', 'deny')).toBe(false)
      expect(held.has('approval-unloading')).toBe(true)
      void lead
    } finally {
      await harness.dispose()
    }
  })

  it('refuses an Allow for a quarantined Sidekick while still allowing the safe Deny settlement', () => {
    const held = {
      record: {
        approvalId: 'approval-quarantined',
        sessionId: 'sidekick-quarantined',
        nativeRequestId: 'request-quarantined',
        epoch: 3,
        operationComplete: true,
      },
    }
    const calls: unknown[] = []
    const coordinator = {
      beginApprovalDecision: (input: unknown) => {
        calls.push(input)
        return { settle: true, replayed: false, state: 'pending' }
      },
    }
    const service = {
      quarantinedSidekicks: new Set(['sidekick-quarantined']),
      held: new Map(),
    }
    const denied = invoke(service, 'beginApprovalDecision', coordinator, { leadSessionId: 'lead' }, held, 'token', 'allow-once', { commandId: 'c1' })
    expect(denied).toMatchObject({ settle: false, replayed: false, state: 'pending', reason: expect.stringContaining('untrusted user input') })
    expect(calls).toHaveLength(0)

    const allowedDeny = invoke(service, 'beginApprovalDecision', coordinator, { leadSessionId: 'lead' }, held, 'token', 'deny', { commandId: 'c2' })
    expect(allowedDeny).toMatchObject({ settle: true })
    expect(calls).toEqual([{
      actor: { leadSessionId: 'lead' },
      approvalId: 'approval-quarantined',
      observationToken: 'token',
      nativeRequestId: 'request-quarantined',
      decision: 'deny',
      expectedState: 'pending',
      expectedEpoch: 3,
      command: { commandId: 'c2' },
    }])
  })
})

describe('Sidekick direct input and steering', () => {
  it('aborts only the asking Session\'s held approvals and interrupts its live activations', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')] })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const aborted: string[] = []
      const held = harness.service['held']
      held.set('approval-direct', { record: { sessionId: 'sidekick-direct', leadSessionId: 'lead-direct' }, settle: () => true, abort: () => { aborted.push('approval-direct') } })
      held.set('approval-other', { record: { sessionId: 'sidekick-other', leadSessionId: 'lead-direct' }, settle: () => true, abort: () => { aborted.push('approval-other') } })
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return (sessionId: string) => sessionId === 'sidekick-direct' ? { role: 'sidekick', leadSessionId: 'lead-direct' } : target.bindingOf(sessionId as never)
          if (property === 'evidenceLeadOf') return (sessionId: string) => sessionId === 'sidekick-direct' ? 'lead-direct' : target.evidenceLeadOf(sessionId as never)
          if (property === 'refuseSidekickInput') return () => ({ scope: 'session', liveActivations: [{ activationId: 'activation-direct', sessionId: 'sidekick-direct' }] })
          return Reflect.get(target, property, receiver)
        },
      })
      const session = {
        id: 'sidekick-direct',
        header: { agentPreset: FUSION_SIDEKICK_MODE_ID },
        ownEvents: () => [],
      }
      harness.service['onSessionEvent']('sidekick-direct', session, {
        type: 'user/message', seq: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'inject directly' }] },
      })
      expect(aborted).toEqual(['approval-direct'])
      expect(harness.service['quarantinedSidekicks'].has('sidekick-direct')).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('refused a direct user message to a Sidekick Session'))).toBe(true)
      void held
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('withdraws the generation and rejects the exact held approvals when a steering correction is recorded', () => {
    const failures: string[] = []
    const rejected: string[] = []
    const service = {
      queueOccurrenceFence: () => ({ isPreStop: () => false }),
      held: new Map<string, { record: { leadSessionId: string }; settle: (outcome: string) => boolean; abort: () => void }>([
        ['approval-owned', { record: { leadSessionId: 'lead-steer' }, settle: (outcome) => { rejected.push(outcome); return true }, abort: () => undefined }],
        ['approval-foreign', { record: { leadSessionId: 'lead-other' }, settle: (outcome) => { rejected.push('foreign-' + outcome); return true }, abort: () => undefined }],
      ]),
      coordinatorImpl: {
        steerUserInput: () => ({ steeringId: 'steering-1', previousEpoch: 2, liveActivations: [{ activationId: 'a', sessionId: 's' }] }),
      },
      note: (message: string) => failures.push(message),
      clearDomainNudges: () => undefined,
      convergeControl: () => undefined,
      revokeDomainRuntime: () => { throw new Error('steering must not be treated as a failure') },
    }
    invoke(service, 'onUserMessage', 'lead-steer', {
      header: { agentPreset: FUSION_MODE_ID },
      ownEvents: () => [],
    }, { data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'correct the running work' }] } })
    expect(rejected).toEqual(['rejected'])
    expect(failures[0]).toContain('steering steering-1 withdrew generation 2')
    expect([...service.held.keys()]).toEqual(['approval-foreign'])
  })

  it('revokes run-time authority when the steering transaction cannot be recorded', () => {
    const revoked: string[] = []
    const service = {
      queueOccurrenceFence: () => ({ isPreStop: () => false }),
      held: new Map(),
      coordinatorImpl: {
        steerUserInput: () => { throw new Error('the steering transaction failed') },
      },
      note: () => undefined,
      clearDomainNudges: () => undefined,
      convergeControl: () => undefined,
      revokeDomainRuntime: (leadSessionId: string, reason: string) => { revoked.push(leadSessionId + ': ' + reason) },
    }
    invoke(service, 'onUserMessage', 'lead-steer-failure', {
      header: { agentPreset: FUSION_MODE_ID },
      ownEvents: () => [],
    }, { data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'correct the running work' }] } })
    expect(revoked).toHaveLength(1)
    expect(revoked[0]).toContain('lead-steer-failure')
    expect(revoked[0]).toContain('steering correction could not be recorded')
  })
})

describe('approval bridge gate', () => {
  it('refuses quarantined, unbound, withdrawn and ineligible Sidekick requests before any hold', async () => {
    const harness: FusionHarness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      approvalBridge: 'hold',
    })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const next = async () => 'allowed-once' as const
      const request = (sessionId: string, preset?: string) => ({
        agent: { session: { id: sessionId, header: preset === undefined ? {} : { agentPreset: preset } } },
        toolName: 'bash',
        callId: 'call-gate',
      })

      harness.service['quarantinedSidekicks'].add('sidekick-quarantined')
      await expect(harness.ctx.waterfall('approval/request', request('sidekick-quarantined'), next)).resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('quarantined Sidekick'))).toBe(true)

      // The internal Sidekick preset without a durable binding is never a legal
      // Fusion Sidekick, and must not fall back to the native answerer.
      await expect(harness.ctx.waterfall('approval/request', request('sidekick-unbound', FUSION_SIDEKICK_MODE_ID), next))
        .resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('unbound internal Sidekick'))).toBe(true)

      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return () => ({ role: 'sidekick', leadSessionId: 'lead-bridge-gate' })
          return Reflect.get(target, property, receiver)
        },
      })
      harness.service['runtimeRevoked'].set('lead-bridge-gate', 'injected withdrawal')
      await expect(harness.ctx.waterfall('approval/request', request('sidekick-revoked'), next)).resolves.toBe('unavailable')
      expect(harness.service.diagnostics.some(line => line.includes('lost its run-time authority'))).toBe(true)
      harness.service['runtimeRevoked'].delete('lead-bridge-gate')

      for (const eligibility of [undefined, { allowed: false, reason: 'generation withdrawn' }, { allowed: false }]) {
        harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            if (property === 'bindingOf') return () => ({ role: 'sidekick', leadSessionId: 'lead-bridge-gate' })
            if (property === 'evaluateApprovalRequest') return () => eligibility
            return Reflect.get(target, property, receiver)
          },
        })
        await expect(harness.ctx.waterfall('approval/request', request('sidekick-ineligible'), next)).resolves.toBe('unavailable')
      }
      expect(harness.service.diagnostics.filter(line => line.includes('outside its legal generation')).length).toBeGreaterThanOrEqual(3)

      // A Lead or other non-Sidekick binding keeps the native approval path.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return () => ({ role: 'lead', leadSessionId: 'lead-bridge-gate' })
          return Reflect.get(target, property, receiver)
        },
      })
      await expect(harness.ctx.waterfall('approval/request', request('lead-bridge-gate', undefined), next)).resolves.toBe('allowed-once')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})
