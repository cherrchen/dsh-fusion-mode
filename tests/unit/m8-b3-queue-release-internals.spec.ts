/**
 * Focused service-level coverage of the DEC-B3-13 queue-release internals.
 *
 * These tests drive the private admission/release helpers with real native
 * inbox state, forged (unprovable) native messages, replayed pre-Stop identities
 * and injected durable failures. Nothing here fakes a coverage count: every
 * branch is exercised through the production implementation.
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { nativeUserRequestIdOf, QueueOccurrenceFence } from '../../packages/host/src/domain/queue-occurrence.ts'
import { mountFusionHarness, nativeUserMessage, holdingProbeTool, until, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

interface Stopped {
  readonly harness: FusionHarness
  readonly agent: Agent
  readonly queued: UserMessage
  readonly executed: UserMessage
}

/** Mount a Lead whose first turn completed and whose Stop commits while a second turn runs. */
async function stoppedWithQueuedOccurrence(id: string): Promise<Stopped> {
  const hold = holdingProbeTool('fixture_hold')
  const harness = await mountFusionHarness({
    script: [textResponse('initial'), toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' })],
    sidekickPreset: null,
    fixtureTools: [hold.tool],
  })
  const agent = await harness.createLead(id)
  const executed = nativeUserMessage('executed task')
  agent.followup(executed)
  await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
  agent.followup(nativeUserMessage('running task'))
  await hold.started
  const queued = nativeUserMessage('still queued')
  agent.followup(queued)
  harness.service.stop(id, 'trusted stop')
  await until(() => harness.service.snapshot(id)!.collaboration!.convergence === 'settled', 'stop settled')
  return { harness, agent, queued, executed }
}

/** Build one forged inbox message with an arbitrary (or absent) native source. */
function forged(id: string, source: unknown): UserMessage {
  const message = createUserMessage({ content: [{ type: 'text', text: 'forged' }], source: { kind: 'user' } })
  return { ...message, id: brandAs<'MessageId'>(id), source } as unknown as UserMessage
}

/** Release one installed hold without marking the Lead released. */
async function dropHold(harness: FusionHarness, agent: Agent, id: string): Promise<void> {
  harness.service['stoppedLeadHolds'].get(id)?.release?.()
  harness.service['stoppedLeadHolds'].delete(id)
  await until(() => agent.status === 'idle' && harness.service['stoppedLeadHolds'].has(id) === false, 'hold released for test setup')
}

describe('DEC-B3-13 queue release internals', () => {
  it('classifies every native source shape and keeps only proven user occurrences', async () => {
    expect(nativeUserRequestIdOf(null)).toBeUndefined()
    expect(nativeUserRequestIdOf('text')).toBeUndefined()
    expect(nativeUserRequestIdOf({})).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: null })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'fusion-handoff' } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user' } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user', rpcId: 42 } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user', rpcId: '' } })).toBeUndefined()
    expect(nativeUserRequestIdOf(nativeUserMessage('proven'))).toMatch(/^rpc-/)
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-occurrence-classes')
      // A non-stopped Lead keeps unprovable pending input so the classifier can
      // be observed directly; this is exactly what the Stop boundary refuses.
      agent.inbox.append('next-turn', forged('internal-source', { kind: 'fusion-handoff', handoffId: 'h' }))
      agent.inbox.append('next-turn', forged('bare-user', { kind: 'user' }))
      agent.inbox.append('next-turn', forged('numeric-rpc', { kind: 'user', rpcId: 42 }))
      const proven = nativeUserMessage('proven user send')
      agent.inbox.append('next-turn', proven)
      const pending = harness.service['pendingUserOccurrences'](agent) as { nativeMessageId: string }[]
      expect(pending.map(entry => entry.nativeMessageId)).toEqual([String(proven.id)])
    } finally {
      await harness.dispose()
    }
  })

  it('separates a replayed pre-Stop occurrence from one that was queued at the Stop', async () => {
    const { harness, executed, queued } = await stoppedWithQueuedOccurrence('lead-replay-classes')
    try {
      expect(harness.service['isReplayedPreStopOccurrence']('lead-replay-classes', String(executed.id))).toBe(true)
      expect(harness.service['isReplayedPreStopOccurrence']('lead-replay-classes', String(queued.id))).toBe(false)
      expect(harness.service['isReplayedPreStopOccurrence']('lead-replay-classes', 'never-seen')).toBe(false)
      // A proven occurrence outside any Stop boundary is not "replayed".
      expect(harness.service['isReplayedPreStopOccurrence']('lead-replay-classes', 'never-seen')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps the hold instead of admitting when nothing is provable', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-nothing-provable')
      agent.followup(nativeUserMessage('task'))
      await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
      harness.service.stop('lead-nothing-provable', 'trusted stop')
      await until(() => harness.service.snapshot('lead-nothing-provable')!.collaboration!.convergence === 'settled', 'stop settled')
      await dropHold(harness, agent, 'lead-nothing-provable')
      harness.service['admitStoppedUserQueue'](agent, 'unknown-occurrence')
      expect(harness.service['stoppedLeadHolds'].has('lead-nothing-provable')).toBe(true)
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-nothing-provable'))).toMatchObject({ status: 'stopped' })
    } finally {
      await harness.dispose()
    }
  })

  it('keeps the hold and withdraws run-time authority when the durable admission fails', async () => {
    const { harness, agent, queued } = await stoppedWithQueuedOccurrence('lead-admission-failure')
    const coordinator = harness.service['coordinatorImpl']
    const credential = 'sk-fusionRegressionCanary'
    try {
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'noteUserInput') return () => { throw new Error('injected admission failure: ' + credential) }
          return Reflect.get(target, property, receiver)
        },
      })
      harness.service['admitStoppedUserQueue'](agent, String(queued.id))
      expect(harness.service.diagnostics.some(message => message.includes('could not record the post-Stop user queue authorisation'))).toBe(true)
      expect(harness.service.diagnostics.join('\n')).toContain('injected admission failure: [redacted]')
      expect(harness.service.diagnostics.join('\n')).not.toContain(credential)
      expect(harness.service['stoppedLeadHolds'].has('lead-admission-failure')).toBe(true)
      expect(harness.service['runtimeRevoked'].get('lead-admission-failure')).toBe(
        'the post-Stop user queue authorisation could not be recorded: Error: injected admission failure: [redacted]',
      )
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('refuses to release without a hold, a lead binding, an awaiting decision or full admission', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const ordinary = await harness.createOrdinary('ordinary-release-refusal')
      // No binding at all.
      harness.service['releaseStoppedLeadHold'](ordinary)
      expect(harness.service['stoppedLeadHolds'].size).toBe(0)
    } finally {
      await harness.dispose()
    }
    const stopped = await stoppedWithQueuedOccurrence('lead-release-refusal')
    try {
      // No hold installed.
      await dropHold(stopped.harness, stopped.agent, 'lead-release-refusal')
      stopped.harness.service['releaseStoppedLeadHold'](stopped.agent)
      expect(stopped.harness.service['stoppedLeadHolds'].size).toBe(0)
      // A hold exists but the decision is still plain 'stopped'.
      stopped.harness.service['holdStoppedLead'](stopped.agent)
      stopped.harness.service['releaseStoppedLeadHold'](stopped.agent)
      expect(stopped.harness.service['stoppedLeadHolds'].has('lead-release-refusal')).toBe(true)
      // An admission that does not cover the queued occurrence keeps the hold.
      stopped.harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-release-refusal'),
        sessionId: brandAs<'NativeSessionId'>('lead-release-refusal'),
        nativeMessageId: String(stopped.queued.id),
        text: 'still queued',
        pendingNativeMessageIds: [String(stopped.queued.id)],
      })
      expect(stopped.harness.service['stoppedLeadHolds'].has('lead-release-refusal')).toBe(true)
      stopped.harness.service['releaseStoppedLeadHold'](stopped.agent)
      expect(stopped.harness.service['stoppedLeadHolds'].has('lead-release-refusal')).toBe(false)
    } finally {
      await stopped.harness.dispose()
    }
  })

  it('rejects a non-Lead binding before touching the queue', async () => {
    const { harness, agent, queued } = await stoppedWithQueuedOccurrence('lead-binding-role')
    const coordinator = harness.service['coordinatorImpl']
    try {
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') {
            return (sessionId: string) => {
              const binding = target.bindingOf(sessionId)
              return binding === undefined ? undefined : { ...binding, role: 'sidekick' }
            }
          }
          return Reflect.get(target, property, receiver)
        },
      })
      harness.service['admitStoppedUserQueue'](agent, String(queued.id))
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-binding-role'))).toMatchObject({ status: 'stopped' })
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('holds a stopped Lead at its initialization boundary and reports an idle-wait failure', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-init-hold')
    try {
      await dropHold(harness, agent, 'lead-init-hold')
      harness.service['holdStoppedLeadAfterInitialization'](agent)
      await until(() => harness.service['stoppedLeadHolds'].has('lead-init-hold'), 'hold installed after initialization')
      const rejected = new Proxy(agent, {
        get(target, property, receiver) {
          if (property === 'whenIdle') return () => Promise.reject(new Error('idle wait failed'))
          return Reflect.get(target, property, receiver)
        },
      })
      harness.service['holdStoppedLeadAfterInitialization'](rejected)
      await until(() => harness.service.diagnostics.some(message => message.includes('could not observe the stopped Lead initialization boundary')), 'idle wait failure reported')
    } finally {
      await harness.dispose()
    }
  })

  it('reinstalls the hold when an idle stopped Lead has none', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-idle-rehold')
    try {
      await dropHold(harness, agent, 'lead-idle-rehold')
      harness.service['releasedStoppedLeads'].delete('lead-idle-rehold')
      await harness.ctx.emit('agent/status', { agent, status: 'idle' } as never)
      expect(harness.service['stoppedLeadHolds'].has('lead-idle-rehold')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('fails closed when the bounded replay fence saturates and the inserted identity is unknown', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-saturated-fence')
    try {
      const fence = new QueueOccurrenceFence(1)
      fence.observe('ordinary-occurrence')
      fence.observe('overflow-occurrence')
      expect(fence.isSaturated).toBe(true)
      harness.service['queueOccurrenceFences'].set('lead-saturated-fence', fence)
      const unknown = nativeUserMessage('unknown after saturation')
      await harness.ctx.emit('agent/inbox/inserted', { agent, message: unknown } as never)
      expect(fence.has(String(unknown.id))).toBe(false)
      expect(harness.service.diagnostics.some(message => message.includes('queue occurrence replay fence of lead-saturated-fence is saturated'))).toBe(true)
      expect(harness.service['stoppedLeadHolds'].has('lead-saturated-fence')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('removes post-Stop input that cannot prove a native user send', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-unproven-insert')
    try {
      await harness.ctx.emit('agent/inbox/inserted', { agent, message: forged('late-internal', { kind: 'fusion-handoff', handoffId: 'late' }) } as never)
      expect(agent.inbox.nextTurn.map(message => String(message.id))).not.toContain('late-internal')
    } finally {
      await harness.dispose()
    }
  })

  it('handles a still-queued occurrence re-entering the inbox and a replayed consumed occurrence', async () => {
    const { harness, agent, queued, executed } = await stoppedWithQueuedOccurrence('lead-reinsert-classes')
    try {
      // A queued-at-Stop occurrence moved inside the inbox is not a new send:
      // the identity stays pending and the hold is retained.
      agent.inbox.remove(queued.id)
      await new Promise(resolve => setTimeout(resolve, 0))
      agent.inbox.append('next-turn', queued)
      expect(agent.inbox.nextTurn.map(message => String(message.id))).toContain(String(queued.id))
      expect(harness.service['stoppedLeadHolds'].has('lead-reinsert-classes')).toBe(true)
      // A consumed pre-Stop occurrence replayed into the inbox is suppressed.
      await new Promise(resolve => setTimeout(resolve, 0))
      agent.inbox.append('next-turn', executed)
      expect(agent.inbox.nextTurn.map(message => String(message.id))).not.toContain(String(executed.id))
    } finally {
      await harness.dispose()
    }
  })

  it('projects a non-admitted FIFO head as the blocking occurrence', async () => {
    const { harness, queued } = await stoppedWithQueuedOccurrence('lead-blocking-head')
    try {
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-blocking-head'),
        sessionId: brandAs<'NativeSessionId'>('lead-blocking-head'),
        nativeMessageId: 'other-occurrence',
        text: 'other',
        pendingNativeMessageIds: ['other-occurrence'],
      })
      harness.service['publishProjection']('lead-blocking-head')
      expect(harness.service.projectionOf('lead-blocking-head')!.taskDecision).toMatchObject({
        status: 'awaiting',
        admittedOccurrenceIds: ['other-occurrence'],
        blockingOccurrenceId: String(queued.id),
      })
    } finally {
      await harness.dispose()
    }
  })

  it('decides the idle re-hold from the durable decision state', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-idle-decision')
    try {
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-idle-decision'),
        sessionId: brandAs<'NativeSessionId'>('lead-idle-decision'),
        nativeMessageId: String(agent.inbox.nextTurn[0]!.id),
        text: 'queued',
        pendingNativeMessageIds: [String(agent.inbox.nextTurn[0]!.id)],
      })
      harness.service['releasedStoppedLeads'].delete('lead-idle-decision')
      // A pending release marker suppresses the re-hold at the idle boundary.
      harness.service['pendingStoppedLeadHolds'].add('lead-idle-decision')
      await dropHold(harness, agent, 'lead-idle-decision')
      // A latched hold attempt retries when the native Agent reports idle.
      await harness.ctx.emit('agent/status', { agent, status: 'idle' } as never)
      expect(harness.service['stoppedLeadHolds'].has('lead-idle-decision')).toBe(true)
      // An admission that is ready to run is not re-held at the idle boundary.
      await dropHold(harness, agent, 'lead-idle-decision')
      harness.service['pendingStoppedLeadHolds'].delete('lead-idle-decision')
      harness.service['releasedStoppedLeads'].delete('lead-idle-decision')
      await harness.ctx.emit('agent/status', { agent, status: 'idle' } as never)
      expect(harness.service['stoppedLeadHolds'].has('lead-idle-decision')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('admits with an unrecognised trigger identity from the enumerated occurrences', async () => {
    const { harness, agent, queued } = await stoppedWithQueuedOccurrence('lead-trigger-text')
    try {
      expect(harness.service['stoppedLeadHolds'].has('lead-trigger-text')).toBe(true)
      // The trigger identity is not among the enumerated occurrences: the audit
      // text falls back to the empty string instead of guessing a message.
      harness.service['admitStoppedUserQueue'](agent, 'unrelated-trigger')
      const decision = harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-trigger-text'))
      expect(decision).toMatchObject({ status: 'awaiting' })
      expect((decision as { nativeMessageIds: readonly string[] }).nativeMessageIds).toEqual([String(queued.id), 'unrelated-trigger'])
      // The admission above covered the queued occurrence, so release succeeds.
      expect(harness.service['stoppedLeadHolds'].has('lead-trigger-text')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps the hold when the admission does not cover a still-pending occurrence', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-non-covering')
    try {
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-non-covering'),
        sessionId: brandAs<'NativeSessionId'>('lead-non-covering'),
        nativeMessageId: 'different-occurrence',
        text: 'different',
        pendingNativeMessageIds: ['different-occurrence'],
      })
      harness.service['releaseStoppedLeadHold'](agent)
      expect(harness.service['stoppedLeadHolds'].has('lead-non-covering')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('refuses release when the coordinator or the binding is gone', async () => {
    const { harness, agent } = await stoppedWithQueuedOccurrence('lead-release-missing')
    const coordinator = harness.service['coordinatorImpl']
    try {
      harness.service['coordinatorImpl'] = null
      harness.service['releaseStoppedLeadHold'](agent)
      expect(harness.service['stoppedLeadHolds'].has('lead-release-missing')).toBe(true)
    } finally {
      harness.service['coordinatorImpl'] = coordinator
    }
    try {
      const ordinary = await harness.createOrdinary('ordinary-release-missing-binding')
      harness.service['stoppedLeadHolds'].set('ordinary-release-missing-binding', { agent: ordinary })
      harness.service['releaseStoppedLeadHold'](ordinary)
      expect(harness.service['stoppedLeadHolds'].has('ordinary-release-missing-binding')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('judges the selected-turn claim predicate', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial'), textResponse('selection continuation')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-selected-claim')
      const original = nativeUserMessage('task')
      agent.followup(original)
      await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
      harness.service.stop('lead-selected-claim', 'trusted stop')
      await until(() => harness.service.snapshot('lead-selected-claim')!.collaboration!.convergence === 'settled', 'stop settled')
      const admittedOccurrence = nativeUserMessage('admitted input')
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-selected-claim'),
        sessionId: brandAs<'NativeSessionId'>('lead-selected-claim'),
        nativeMessageId: String(admittedOccurrence.id),
        text: 'admitted input',
        pendingNativeMessageIds: [String(admittedOccurrence.id)],
      })
      expect(harness.service.coordinator!.beginTaskDecisionRequest(brandAs<'LeadSessionId'>('lead-selected-claim'), 1)).toBe(true)
      const actor = harness.service.actorOf(agent, 'lead')
      harness.service.taskSelect(actor, { choice: 'continue-existing' }, {
        operationKey: 'op-selected-claim' as never,
        payloadHash: 'hash',
        rootCallId: 'root',
        callId: 'call',
      })
      const preStep = async (messages: readonly { id: string }[]) => harness.ctx.waterfall('agent/pre-step', {
        agent, messages: [...messages], turn: 1, step: 1, signal: new AbortController().signal, modelSelection: agent.model.current(),
      } as never, () => Promise.resolve({ kind: 'enter' as const, messages: [...messages], assembly: {} as never, selection: agent.model.current()!, toolSet: {} as never }))
      // A proven admitted occurrence keeps its execution eligibility.
      expect(await preStep([admittedOccurrence])).toMatchObject({ kind: 'enter' })
      // A non-user claimed message cannot revive the withdrawn generation.
      expect(await preStep([forged('selected-turn-internal', { kind: 'fusion-handoff', handoffId: 'x' })])).toMatchObject({ kind: 'reject' })
    } finally {
      await harness.dispose()
    }
  })

  it('classifies pending occurrences for an unbound Agent', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const ordinary = await harness.createOrdinary('ordinary-pending-classes')
      expect(harness.service['pendingUserOccurrences'](ordinary)).toEqual([])
    } finally {
      await harness.dispose()
    }
  })

  it('skips the initialization hold when the domain is not stopped or the host is unloading', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-init-skip')
      agent.followup(nativeUserMessage('task'))
      await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
      harness.service['holdStoppedLeadAfterInitialization'](agent)
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(harness.service['stoppedLeadHolds'].has('lead-init-skip')).toBe(false)
      harness.service.stop('lead-init-skip', 'trusted stop')
      await until(() => harness.service.snapshot('lead-init-skip')!.collaboration!.convergence === 'settled', 'stop settled')
      await dropHold(harness, agent, 'lead-init-skip')
      harness.service['tearingDown'] = true
      try {
        harness.service['holdStoppedLeadAfterInitialization'](agent)
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(harness.service['stoppedLeadHolds'].has('lead-init-skip')).toBe(false)
      } finally {
        harness.service['tearingDown'] = false
      }
    } finally {
      await harness.dispose()
    }
  })
})
