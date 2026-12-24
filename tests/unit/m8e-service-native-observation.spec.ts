/**
 * Native observation, control correction and routing materialization.
 *
 * A user correction of running work withdraws the generation before the Lead
 * sees the words, and every observation path (tool evidence, handoff boundary,
 * resumed turn end, legacy routing) must consume trusted native facts only.
 * These oracles exercise those seams against the real mounted service, with
 * recording doubles only where the native seam itself is being denied.
 *
 * @module tests/unit/m8e-service-native-observation
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { ask, escalationProbeTool, mountFusionHarness, until, type ProbeEffects } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

/** Private observation surface used for deterministic seam denial. */
interface ObservationProbe {
  coordinatorImpl: unknown
  staged: Map<string, unknown>
  guarded: Set<string>
  quarantinedSidekicks: Set<string>
  resumed: Map<string, unknown>
  runBindings: Map<string, string>
  lastFailureSignature: Map<string, string>
  approvalUnavailable: Map<string, string>
  installGuard(agent: unknown): void
  executionDenial(agent: unknown, toolName?: string): string | undefined
  onSourceBoundary(exec: unknown, failed: boolean): void
  onSessionEvent(sessionId: string, session: unknown, event: unknown): void
  recordToolEvidenceEvent(sessionId: string, session: unknown, event: unknown): void
  observeToolFailure(leadSessionId: string, sessionId: string, occurrence: unknown, seq: number): void
  ensureExistingSessionRouting(coordinator: unknown, agent: unknown, leadId: string): unknown
  bindAgent(agent: unknown, source: string): Promise<void>
  retireQuarantinedSidekick(coordinator: unknown, leadSessionId: string, sessionId: string): Promise<void>
  leadObservation(agent: unknown, source: string): unknown
  configuredRouteOf(agent: unknown): unknown
  reconcileNativeDelegationForSession(sessionId: string): void
  resolveNewSessionRouting(agent: unknown, hadNativeSelection: boolean): Promise<unknown>
  turnLatch: Set<string>
  converging: Map<string, Set<string>>
  sidekickHistoryOf(bindings: readonly unknown[]): readonly unknown[]
  scheduleStatsFold(leadSessionId: string, bindings: readonly unknown[]): void
  statsScopeSignature(scope: readonly unknown[]): string
  durableSidekickScope(bindings: readonly unknown[]): readonly unknown[]
  requireCoordinator(): unknown
  statsObservedSignatures: Map<string, string>
  statsSignatures: Map<string, string>
  statsFoldQueued: Set<string>
  statsFoldInFlight: Map<string, { readonly generation: number; readonly signature: string }>
  verifiedSidekickHistory(agent: unknown, coordinator: unknown, leadSessionId: string): boolean
  pendingStartPrompts: Map<string, string>
  onUserMessage(sessionId: string, session: unknown, event: unknown): void
  holdStoppedLead(agent: unknown): void
  admitStoppedUserQueue(agent: unknown, triggerMessageId: string): void
  pendingUserOccurrences(agent: unknown): { nativeMessageId: string; text: string }[]
  stoppedLeadHolds: Map<string, { agent: unknown; release?: () => void }>
  observeApprovalDecided(sessionId: string, event: { readonly data: unknown }): void
  pendingAsks: Map<string, unknown[]>
  held: Map<string, { record: { leadSessionId: string }; settle: (outcome: string) => boolean; abort: () => void }>
  convergeControl(leadSessionId: string, liveActivations: readonly { readonly activationId: string; readonly sessionId: string }[], includeLeadTurn?: boolean): void
  revokeDomainRuntime(leadSessionId: string, reason: string): void
  applyRouteToAgent(agent: unknown, route: unknown): unknown
  resolveBoundary(staged: unknown, failed: boolean): Promise<void>
  controlView(leadSessionId: string): unknown
  runControlCommand(agent: Agent, input: { readonly action: string; readonly args: readonly string[] }, commandId: string): Promise<{ readonly ok: boolean; readonly text: string }>
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the steering probe' })"

function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'observation fixture' })
}

function probeProgram(): string {
  return [
    "try { const value = await tools.fixture_escalation_probe({ justification: 'inspect a harmless fixture file' })",
    "return { value } } catch (error) { return { error: String(error && error.message) } }",
  ].join('\n')
}

describe('native steering correction', () => {
  it('withdraws the running generation, settles its held approval and never runs the probe body', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(probeProgram(), 'call-probe'),
        textResponse('lead accepted the correction'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-steering')
      ask(lead, 'delegate the approval probe')
      await until(() => harness.service.pendingApprovals('lead-steering').length === 1, 'held probe approval')
      const sidekickSessionId = String(harness.service.snapshot('lead-steering')!.activations[0]!.nativeSessionId)
      const requestsBefore = harness.adapter.requests.length

      ask(lead, 'CORRECTION: stop probing and report what you have')
      await until(() => harness.service.snapshot('lead-steering')!.steering.length === 1, 'steering recorded')
      await until(() => harness.service.pendingApprovals('lead-steering').length === 0, 'held approval settled')
      await until(() => {
        const agent = harness.ctx.get('agents')?.get(sidekickSessionId as SessionId)
        return agent === undefined || agent.status !== 'running'
      }, 'withdrawn Sidekick stopped')

      expect(harness.adapter.requests.length).toBe(requestsBefore + 1)
      expect(effects.executed).toBe(0)
      const steering = harness.service.snapshot('lead-steering')!.steering[0]!
      expect(String(steering.steeringId).length).toBeGreaterThan(0)
      expect(harness.service.snapshot('lead-steering')!.collaboration!.phase).not.toBe('sidekick-active')
    } finally {
      await harness.dispose()
    }
  })
})

describe('tool evidence observation failures', () => {
  it('records a tool-result evidence read and index failure without changing authority', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode('return await tools.fixture_native_probe({ value: "evidence" })', 'call-evidence'),
        textResponse('lead reviewed'),
      ],
      fixtureTools: [{
        name: 'fixture_native_probe',
        description: 'harmless fixture',
        parameters: { value: { type: 'string', required: true } },
        output: { schema: { type: 'string' }, render: (_args: unknown, value: string) => [{ type: 'text', text: value }] },
        execute: (args: { value: string }) => Promise.resolve('native:' + args.value),
      } as never],
    })
    const probe = harness.service as unknown as ObservationProbe
    const lead = await harness.createLead('lead-evidence-errors')
    try {
      ask(lead, 'run the evidence fixture')
      await until(() => harness.events.some(entry => entry.sessionId === 'lead-evidence-errors' && entry.event.type === 'tool/ptc-dispatch'), 'inner dispatch evidence')
      await lead.whenIdle()
      const event = harness.events.find(entry => entry.sessionId === 'lead-evidence-errors' && entry.event.type === 'tool/ptc-dispatch')!.event
      const coordinator = harness.service.coordinator!
      const originalRecord = coordinator.recordToolOccurrence.bind(coordinator)
      coordinator.recordToolOccurrence = () => Promise.reject(new Error('injected evidence index failure'))
      try {
        probe.recordToolEvidenceEvent('lead-evidence-errors', { ownEvents: () => { throw new Error('injected containing-turn read failure') } }, event)
      } finally {
        coordinator.recordToolOccurrence = originalRecord
      }
      await until(() => harness.service.diagnostics.some(line => line.includes('could not read the containing turn')), 'containing turn diagnostic')
      await until(() => harness.service.diagnostics.some(line => line.includes('could not index native tool evidence')), 'evidence index diagnostic')
    } finally {
      await harness.dispose()
    }
  })

  it('derives a failure signature from structured and opaque error payloads', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = {
        bindingOf: () => ({ batchId: 'batch-1', activationId: 'activation-1' }),
        authorityOf: () => ({ epoch: 2 }),
      }
      const caseOf = (errorText: string | null, resultJson: string | null, seq: number): void => {
        probe.observeToolFailure('lead-failure-facts', 'sidekick-failure', { toolName: 'bash', argumentsJson: '{}', errorText, resultJson }, seq)
      }
      caseOf('explicit failure', null, 1)
      expect(probe.lastFailureSignature.get('lead-failure-facts')).toContain('explicit failure')
      caseOf(null, null, 2)
      caseOf(null, JSON.stringify({ text: 'result text' }), 3)
      expect(probe.lastFailureSignature.get('lead-failure-facts')).toBe('result text')
      caseOf(null, JSON.stringify({ nested: { items: [{ text: 'nested text' }, 'plain'] } }), 4)
      expect(probe.lastFailureSignature.get('lead-failure-facts')).toContain('nested text')
      caseOf(null, 'opaque non-json failure', 5)
      expect(probe.lastFailureSignature.get('lead-failure-facts')).toBe('opaque non-json failure')
      // A payload with no text signature is ignored, not rewritten as an empty one.
      probe.lastFailureSignature.delete('lead-failure-facts')
      caseOf(null, JSON.stringify({ nested: [{}] }), 6)
      expect(probe.lastFailureSignature.has('lead-failure-facts')).toBe(false)
      caseOf(null, JSON.stringify({}), 7)
      expect(probe.lastFailureSignature.has('lead-failure-facts')).toBe(false)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('handoff boundary and guard seams', () => {
  it('ignores a stale staged boundary without resolving the handoff', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    const resolved: string[] = []
    try {
      probe.coordinatorImpl = {
        bindingOf: () => ({ leadSessionId: 'lead-boundary' }),
        resolveBoundary: async (request: { handoffId: string }) => { resolved.push(request.handoffId); return { kind: 'none', reason: 'fixture' } },
      }
      const sourceAgent = { session: { id: 'source-session' } }
      const otherAgent = { session: { id: 'other-session' } }
      probe.staged.set(['lead-boundary', 'source-session', 'root-1'].join('\u0000'), {
        leadSessionId: 'lead-boundary', sourceSessionId: 'source-session', handoffId: 'handoff-1', epoch: 1, sourceAgent, rootCallId: 'root-1',
      })
      probe.onSourceBoundary({ rootCallId: 'root-2', agent: sourceAgent }, false)
      const mismatched = {
        leadSessionId: 'lead-boundary', sourceSessionId: 'source-session', handoffId: 'handoff-2', epoch: 1, sourceAgent: otherAgent, rootCallId: 'root-2',
      }
      probe.staged.set(['lead-boundary', 'source-session', 'root-2'].join('\u0000'), mismatched)
      probe.onSourceBoundary({ rootCallId: 'root-2', agent: sourceAgent }, false)
      expect(resolved).toHaveLength(0)
    } finally {
      probe.staged.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('maps one execution denial into the native tool guard refusal', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const guards: ((exec: { readonly name: string }) => unknown)[] = []
    const agent = {
      session: { id: 'guard-probe' },
      ctx: { tools: { guard: (callback: (exec: { readonly name: string }) => unknown) => { guards.push(callback) } } },
    }
    try {
      probe.executionDenial = () => 'refused by the durable execution authority'
      probe.installGuard(agent)
      expect(guards).toHaveLength(1)
      expect(guards[0]!({ name: 'bash' })).toEqual({
        reason: 'refused by the durable execution authority',
        info: { name: 'FusionModeError', code: 'INVALID_STATE' },
      })
    } finally {
      probe.guarded.delete('guard-probe')
      await harness.dispose()
    }
  })
})

describe('legacy routing materialization and binding facts', () => {
  it('materializes only recorded Lead and Sidekick routes, never a deployment default', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const frozen: unknown[] = []
    const call = (snapshot: unknown, leadRoute: unknown, sidekickRoute: unknown, native: unknown): void => {
      probe.ensureExistingSessionRouting({
        snapshot: () => snapshot,
        sessionRouteOf: (_lead: string, role: string) => role === 'lead' ? leadRoute : sidekickRoute,
        freezeSessionRoutes: (_lead: string, routes: unknown, source: string) => { frozen.push({ routes, source }) },
      }, { model: { current: () => native } }, 'lead-legacy')
    }
    try {
      call({ bindings: [{ role: 'lead', route: { provider: 'mock', model: 'recorded-binding' } }], activations: [] }, undefined, undefined, undefined)
      expect(frozen[0]).toMatchObject({ routes: { lead: { model: 'recorded-binding' } }, source: 'materialized' })

      call(
        { bindings: [], activations: [
          { createdAt: '2026-01-02T00:00:00.000Z', route: { provider: 'mock', model: 'latest' } },
          { createdAt: '2026-01-01T00:00:00.000Z', route: {} },
        ] },
        undefined,
        undefined,
        { provider: 'mock', model: 'native-live' },
      )
      expect(frozen[1]).toMatchObject({ routes: { lead: { model: 'native-live' }, sidekick: { model: 'latest' } } })

      call({ bindings: [], activations: [] }, undefined, undefined, undefined)
      expect(frozen).toHaveLength(2)
    } finally {
      await harness.dispose()
    }
  })

  it('records the trusted Lead header parent and a missing native selection', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    try {
      const observation = probe.leadObservation({
        session: {
          id: 'lead-observation',
          header: { agentPreset: 'fusion', parentSession: 'parent-session' },
          ownEvents: () => [],
        },
        model: { current: () => undefined },
      }, 'create')
      expect(observation).toMatchObject({ leadSessionId: 'lead-observation', parentSessionId: 'parent-session', route: undefined })
      expect(probe.configuredRouteOf({ model: { current: () => undefined } })).toBeUndefined()
    } finally {
      await harness.dispose()
    }
  })

  it('removes a durable routing lead default and re-evaluates a vanished Agent', async () => {
    const harness = await mountFusionHarness({
      script: [],
      routing: { lead: { provider: 'mock', model: 'mock-routed-lead' } },
      sidekickPreset: null,
    })
    const probe = harness.service as unknown as ObservationProbe
    try {
      await harness.createLead('lead-routed-default')
      await until(() => harness.service.coordinator!.routeOverrideOf('lead-routed-default' as never, 'lead')?.model === 'mock-routed-lead', 'recorded routing lead default')
      probe.reconcileNativeDelegationForSession('session-not-live')
      expect(harness.ctx.get('agents')?.get('session-not-live' as SessionId)).toBeUndefined()
    } finally {
      await harness.dispose()
    }
  })
})

describe('resumed turn observations', () => {
  it('maps every native turn end reason and ignores malformed observation payloads', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = {
        evidenceLeadOf: () => undefined,
        bindingOf: () => ({ role: 'lead' }),
        settleActivation: async () => ({ kind: 'none', reason: 'fixture' }),
        markConverged: () => undefined,
      }
      const handle = { agent: { whenIdle: async () => undefined } }
      const session = { id: 'sidekick-turn-reason', header: {}, ownEvents: () => [] }
      for (const reason of [
        undefined,
        { kind: 'completed' },
        { kind: 'aborted' },
        { kind: 'blocked' },
        { kind: 'error' },
        { kind: 'max-tokens' },
        { kind: 'interrupted' },
        { kind: 'forked' },
        { kind: 'unexpected-future-kind' },
      ]) {
        probe.resumed.set('sidekick-turn-reason', { handle, activationId: 'activation-turn-reason', leadSessionId: 'lead-turn-reason' })
        probe.onSessionEvent('sidekick-turn-reason', session, { type: 'turn/end', seq: 1, data: reason === undefined ? {} : { reason } })
        probe.resumed.delete('sidekick-turn-reason')
      }

      // Malformed assistant/user payloads never become Fusion memory.
      probe.onSessionEvent('sidekick-malformed', { id: 'sidekick-malformed', header: {}, ownEvents: () => [] }, { type: 'assistant/message', seq: 2, data: null })
      probe.onSessionEvent('sidekick-malformed', { id: 'sidekick-malformed', header: {}, ownEvents: () => [] }, { type: 'assistant/message', seq: 3, data: { message: null } })
      probe.onSessionEvent('sidekick-malformed', { id: 'sidekick-malformed', header: {}, ownEvents: () => [] }, { type: 'assistant/message', seq: 4, data: { message: { content: 'not-an-array' } } })
      probe.onSessionEvent('sidekick-malformed', { id: 'sidekick-malformed', header: {}, ownEvents: () => [] }, { type: 'user/message', seq: 5, data: null })
      probe.onSessionEvent('sidekick-malformed', { id: 'sidekick-malformed', header: {}, ownEvents: () => [] }, { type: 'user/message', seq: 6, data: { content: 'not-an-array' } })
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('malformed native observation payloads and control rendering', () => {
  it('rejects every malformed Sidekick user/assistant payload before it reaches model memory', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-malformed' }),
        evidenceLeadOf: () => undefined,
        markWaitingApproval: () => undefined,
      }
      const session = { id: 'sidekick-malformed', header: { agentPreset: 'fusion-sidekick' }, ownEvents: () => [] }
      for (const data of [null, { source: null }, { source: { kind: 3 } }, { source: { kind: 'assistant' } }]) {
        probe.onSessionEvent('sidekick-malformed', session, { type: 'user/message', seq: 1, data })
      }
      for (const data of [null, { content: 'not-an-array' }, { content: [] }, { content: [{ type: 'text', text: 'closing text' }] }]) {
        probe.onSessionEvent('sidekick-malformed', session, { type: 'assistant/message', seq: 2, data })
      }
      for (const data of [null, { content: 'not-an-array' }, { content: [] }]) {
        probe.onSessionEvent('sidekick-malformed', session, { type: 'user/message', seq: 3, data: { ...data, source: { kind: 'user' } } })
      }
      expect(harness.adapter.requests).toHaveLength(0)
      expect(probe.quarantinedSidekicks.has('sidekick-malformed')).toBe(true)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('renders every control status branch from the recorded view', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const originalView = probe.controlView
    const lead = await harness.createLead('lead-control-render')
    try {
      probe.controlView = () => null
      const unknown = await probe.runControlCommand(lead, { action: 'status', args: [] }, 'control-unknown')
      expect(unknown.ok).toBe(true)
      expect(unknown.text).toContain('the collaboration domain is unknown')

      probe.controlView = () => ({
        phase: 'stopped', convergence: 'settled', stopRequested: true, pauseRequested: false,
        epoch: 4, stateVersion: 9, userTaskId: 'task-render', batchId: 'batch-render', reasonCode: 'STOPPED',
        recoveryPending: true,
        approvals: [{
          approvalId: 'approval-render', toolName: 'bash', epoch: 4, observationToken: undefined, decidable: false, sessionId: 'sidekick-render',
        }],
      })
      const populated = await probe.runControlCommand(lead, { action: 'status', args: [] }, 'control-populated')
      expect(populated.ok).toBe(true)
      expect(populated.text).toContain('batch=batch-render')
      expect(populated.text).toContain('a recovery case still needs /fusion recover <caseId>')
      expect(populated.text).toContain('approval-render (bash, epoch 4, observationToken=none, decidable=false)')
    } finally {
      probe.controlView = originalView
      await harness.dispose()
    }
  })
})

describe('resumed Sidekick claiming and retirement', () => {
  it('quarantines a resumed Sidekick whose initial receipt or history cannot be proven', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const agent = await harness.createSidekickImpostor('sidekick-resume-unproven')
      const binding = () => ({ role: 'sidekick', leadSessionId: 'lead-resume-unproven', nativeSessionId: 'sidekick-resume-unproven', lifecycle: 'retained' })
      probe.coordinatorImpl = {
        bindingOf: binding,
        sidekickInitialMessageId: () => undefined,
        claimSidekickSession: () => undefined,
      }
      await probe.bindAgent(agent, 'resume')
      expect(probe.quarantinedSidekicks.has('sidekick-resume-unproven')).toBe(true)

      probe.quarantinedSidekicks.delete('sidekick-resume-unproven')
      probe.coordinatorImpl = {
        bindingOf: binding,
        sidekickInitialMessageId: () => { throw new Error('injected receipt read failure') },
        claimSidekickSession: () => undefined,
      }
      await probe.bindAgent(agent, 'resume')
      expect(probe.quarantinedSidekicks.has('sidekick-resume-unproven')).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('could not verify a resumed Sidekick history'))).toBe(true)
    } finally {
      probe.quarantinedSidekicks.delete('sidekick-resume-unproven')
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('keeps the quarantine fence when retirement fails during a failed activation', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    try {
      probe.quarantinedSidekicks.add('sidekick-retire-failure')
      await probe.retireQuarantinedSidekick({
        refuseSidekickInput: () => { throw new Error('injected retirement failure') },
      }, 'lead-retire-failure', 'sidekick-retire-failure')
      expect(harness.service.diagnostics.some(line => line.includes('could not retire the quarantined Sidekick Session'))).toBe(true)
      expect(probe.quarantinedSidekicks.has('sidekick-retire-failure')).toBe(true)
    } finally {
      probe.quarantinedSidekicks.delete('sidekick-retire-failure')
      await harness.dispose()
    }
  })
})

describe('stopped-Lead queue and selection admission seams', () => {
  it('accepts a user event with no content blocks without inventing text', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    const inputs: unknown[] = []
    try {
      probe.coordinatorImpl = {
        steerUserInput: () => null,
        noteUserInput: (observation: unknown) => { inputs.push(observation) },
        snapshot: () => ({ collaboration: null }),
      }
      probe.onUserMessage('lead-no-content', {
        header: { agentPreset: 'fusion' },
        ownEvents: () => [],
      }, { data: { id: 'message-no-content', source: { kind: 'user' } } })
      expect(inputs).toHaveLength(1)
      expect((inputs[0] as { text: string }).text).toBe('')
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('records a failed maintenance hold and releases the exact admitted queue occurrence', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const failing = {
        status: 'idle',
        session: { id: 'lead-hold-failure' },
        runMaintenance: async () => { throw new Error('injected maintenance failure') },
      }
      probe.holdStoppedLead(failing)
      await new Promise<void>(resolve => { setTimeout(resolve, 0) })
      expect(harness.service.diagnostics.some(line => line.includes('stopped Lead inbox hold failed'))).toBe(true)

      let released = false
      const admitted: unknown[] = []
      const agent = { status: 'idle', session: { id: 'lead-queue-admission' } }
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'lead', leadSessionId: 'lead-queue-admission', nativeSessionId: 'lead-queue-admission' }),
        noteUserInput: (observation: unknown) => { admitted.push(observation) },
        taskDecisionOf: () => ({ status: 'awaiting', requestTurn: null, nativeMessageIds: ['message-queue'] }),
      }
      probe.pendingUserOccurrences = () => [{ nativeMessageId: 'message-queue', text: 'queued user text' }]
      probe.stoppedLeadHolds.set('lead-queue-admission', { agent, release: () => { released = true } })
      probe.admitStoppedUserQueue(agent, 'message-queue')
      expect(admitted).toHaveLength(1)
      expect(released).toBe(true)
      expect(probe.stoppedLeadHolds.has('lead-queue-admission')).toBe(false)
    } finally {
      probe.stoppedLeadHolds.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('allows only collab_task_select for an awaiting task decision and ignores a foreign approval outcome', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const agent = { session: { id: 'lead-selection-request', header: { agentPreset: 'fusion' }, ownEvents: () => [] } }
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'lead', leadSessionId: 'lead-selection-request', nativeSessionId: 'lead-selection-request' }),
        evidenceLeadOf: () => 'lead-selection-request',
        taskDecisionOf: () => ({ status: 'awaiting', requestTurn: null, nativeMessageIds: [] }),
        initializationAuditOf: () => [],
        evaluateExecution: () => ({ allowed: false }),
        applyApprovalNativeOutcome: () => undefined,
        approvalQueue: () => ['still-queued'],
      }
      expect(probe.executionDenial(agent, 'collab_task_select')).toBeUndefined()
      expect(probe.executionDenial(agent, 'bash')).toContain('awaiting the Lead task decision')

      probe.pendingAsks.set('sidekick-approval-missing', [{ nativeRequestId: 'other-ask', toolName: 'bash', callId: 'call-1', seq: 1, nativeTurn: null }])
      probe.observeApprovalDecided('sidekick-approval-missing', { data: { id: 'missing-approval', outcome: 'allowed-once' } })
      expect(probe.pendingAsks.get('sidekick-approval-missing')).toHaveLength(1)
    } finally {
      probe.pendingAsks.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('steering settlement, quarantine fences and boundary failures', () => {
  it('settles only the held approvals of the corrected domain and revokes on a failed steering write', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    const settled: string[] = []
    const revoked: string[] = []
    try {
      probe.revokeDomainRuntime = (_lead, reason) => { revoked.push(reason) }
      let steered = 0
      probe.coordinatorImpl = {
        steerUserInput: () => { steered += 1; return { steeringId: 'steering-1', userTaskId: 'task-1', epoch: 2, previousEpoch: 1, liveActivations: [] } },
        noteUserInput: () => undefined,
        markConverged: () => undefined,
        snapshot: () => ({ collaboration: null }),
      }
      const aborted: string[] = []
      probe.held.set('approval-other', {
        record: { leadSessionId: 'lead-other-domain' },
        settle: (outcome) => { settled.push('other:' + outcome); return true },
        abort: () => { aborted.push('other'); probe.held.delete('approval-other') },
      })
      probe.held.set('approval-matching', {
        record: { leadSessionId: 'lead-steer-whitebox' },
        settle: (outcome) => { settled.push('matching:' + outcome); return true },
        abort: () => { aborted.push('matching'); probe.held.delete('approval-matching') },
      })
      probe.onUserMessage('lead-steer-whitebox', {
        header: { agentPreset: 'fusion' },
        ownEvents: () => [],
      }, { data: { id: 'steering-message', source: { kind: 'user' } } })
      expect(steered).toBe(1)
      // The native cancellation already aborts this domain's held callback.
      expect(aborted).toContain('matching')
      // The steering settlement loop only sees foreign-domain holds and leaves them alone.
      expect(settled).toEqual([])
      expect(probe.held.has('approval-other')).toBe(true)

      probe.coordinatorImpl = {
        steerUserInput: () => { throw new Error('injected steering write failure') },
        snapshot: () => ({ collaboration: null }),
      }
      probe.onUserMessage('lead-steer-whitebox', {
        header: { agentPreset: 'fusion' },
        ownEvents: () => [],
      }, { data: { id: 'steering-message-2', source: { kind: 'user' } } })
      expect(revoked[0]).toContain('steering correction could not be recorded')
    } finally {
      probe.held.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('refuses a quarantined Session and an incomplete route before any native work', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    try {
      const agent = { session: { id: 'sidekick-quarantined', header: { agentPreset: 'fusion-sidekick' }, ownEvents: () => [] } }
      probe.quarantinedSidekicks.add('sidekick-quarantined')
      expect(probe.executionDenial(agent, 'bash')).toContain('untrusted user input')
      expect(probe.applyRouteToAgent(agent, {})).toBeUndefined()
    } finally {
      probe.quarantinedSidekicks.delete('sidekick-quarantined')
      await harness.dispose()
    }
  })

  it('ignores a boundary without an Agent, a root mismatch or a missing domain, and reports a resolve failure', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.onSourceBoundary({ rootCallId: 'root-no-agent' }, false)
      const source = { session: { id: 'source-boundary-2' } }
      probe.coordinatorImpl = {
        bindingOf: () => ({ leadSessionId: 'lead-boundary-2' }),
        resolveBoundary: async () => { throw new Error('injected boundary resolve failure') },
      }
      probe.staged.set(['lead-boundary-2', 'source-boundary-2', 'root-boundary-2'].join(' '), {
        leadSessionId: 'lead-boundary-2', sourceSessionId: 'source-boundary-2', handoffId: 'handoff-boundary-2', epoch: 1, sourceAgent: source, rootCallId: 'stale-root',
      })
      probe.onSourceBoundary({ rootCallId: 'root-boundary-2', agent: source }, false)
      // The root mismatch returns before consuming the staged intent.
      expect(probe.staged.size).toBe(1)
      probe.staged.clear()

      probe.staged.set(['lead-boundary-2', 'source-boundary-2', 'root-boundary-3'].join(' '), {
        leadSessionId: 'lead-boundary-2', sourceSessionId: 'source-boundary-2', handoffId: 'handoff-boundary-3', epoch: 1, sourceAgent: source, rootCallId: 'root-boundary-3',
      })
      probe.onSourceBoundary({ rootCallId: 'root-boundary-3', agent: source }, false)
      await new Promise<void>(resolve => { setTimeout(resolve, 0) })
      expect(harness.service.diagnostics.some(line => line.includes('could not resolve a handoff boundary'))).toBe(true)

      probe.coordinatorImpl = null
      await probe.resolveBoundary({ leadSessionId: 'lead-boundary-2' }, false)
    } finally {
      probe.staged.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('skips the resume proof when the durable cached binding is not a Sidekick', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const agent = await harness.createSidekickImpostor('sidekick-binding-lead')
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'lead', leadSessionId: 'lead-binding-lead' }),
        claimSidekickSession: () => undefined,
      }
      await probe.bindAgent(agent, 'resume')
      expect(probe.quarantinedSidekicks.has('sidekick-binding-lead')).toBe(false)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('remaining native refusal defaults', () => {
  it('records a failed native approval outcome and completes the in-process hold fallback', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = {
        evidenceLeadOf: () => 'lead-approval-outcome',
        applyApprovalNativeOutcome: () => { throw new Error('injected outcome write failure') },
        approvalQueue: () => ['still-pending'],
      }
      probe.observeApprovalDecided('sidekick-approval-outcome', { data: { id: 'approval-outcome', outcome: 'rejected' } })
      expect(harness.service.diagnostics.some(line => line.includes('could not record the native approval outcome'))).toBe(true)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('settles a lingering same-domain hold whose abort no longer removed it', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    const settled: string[] = []
    try {
      probe.coordinatorImpl = {
        steerUserInput: () => ({ steeringId: 'steering-2', userTaskId: 'task-2', epoch: 3, previousEpoch: 2, liveActivations: [] }),
        noteUserInput: () => undefined,
        markConverged: () => undefined,
        snapshot: () => ({ collaboration: null }),
      }
      probe.held.set('approval-lingering', {
        record: { leadSessionId: 'lead-lingering' },
        settle: (outcome) => { settled.push(outcome); return true },
        abort: () => undefined,
      })
      probe.convergeControl('lead-lingering', [], false)
      probe.held.set('approval-lingering', {
        record: { leadSessionId: 'lead-lingering' },
        settle: (outcome) => { settled.push(outcome); return true },
        abort: () => undefined,
      })
      probe.onUserMessage('lead-lingering', {
        header: { agentPreset: 'fusion' },
        ownEvents: () => [],
      }, { data: { id: 'steering-message-3', source: { kind: 'user' } } })
      expect(settled).toContain('rejected')
    } finally {
      probe.held.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('keeps a hold whose Agent identity changed and an unadmitted task decision', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const failing = {
        status: 'idle',
        session: { id: 'lead-hold-race' },
        runMaintenance: async () => { throw new Error('injected race failure') },
      }
      probe.holdStoppedLead(failing)
      probe.stoppedLeadHolds.clear()
      await new Promise<void>(resolve => { setTimeout(resolve, 0) })
      expect(harness.service.diagnostics.some(line => line.includes('stopped Lead inbox hold failed'))).toBe(true)

      let released = false
      const agent = { status: 'idle', session: { id: 'lead-task-awaiting-turn' } }
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'lead', leadSessionId: 'lead-task-awaiting-turn', nativeSessionId: 'lead-task-awaiting-turn' }),
        noteUserInput: () => undefined,
        taskDecisionOf: () => ({ status: 'awaiting', requestTurn: 7, nativeMessageIds: ['message-awaiting'] }),
      }
      probe.pendingUserOccurrences = () => [{ nativeMessageId: 'message-awaiting', text: 'queued' }]
      probe.stoppedLeadHolds.set('lead-task-awaiting-turn', { agent, release: () => { released = true } })
      probe.admitStoppedUserQueue(agent, 'message-awaiting')
      expect(released).toBe(false)
    } finally {
      probe.stoppedLeadHolds.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('does not treat a latched turn as an admitted selection request', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const agent = { session: { id: 'lead-latched-selection', header: { agentPreset: 'fusion' }, ownEvents: () => [] } }
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'lead', leadSessionId: 'lead-latched-selection', nativeSessionId: 'lead-latched-selection' }),
        evidenceLeadOf: () => 'lead-latched-selection',
        taskDecisionOf: () => ({ status: 'awaiting', requestTurn: null, nativeMessageIds: [] }),
        initializationAuditOf: () => [],
        evaluateExecution: () => ({ allowed: false }),
      }
      probe.turnLatch.add('lead-latched-selection')
      expect(probe.executionDenial(agent, 'collab_task_select')).not.toBeUndefined()
      probe.turnLatch.delete('lead-latched-selection')
    } finally {
      probe.turnLatch.clear()
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('freezes the configured routing Lead during a new Session initialization', async () => {
    const harness = await mountFusionHarness({
      script: [],
      sidekickPreset: null,
      routing: { lead: { provider: 'mock', model: 'mock-routing-initialization' } },
    })
    const probe = harness.service as unknown as ObservationProbe
    try {
      const plan = await probe.resolveNewSessionRouting({
        session: { id: 'lead-routing-initialization', header: { agentPreset: 'fusion' }, ownEvents: () => [] },
        model: { current: () => undefined },
      }, false) as { leadInitializationCandidate?: { model?: string; provider?: string } }
      expect(plan.leadInitializationCandidate).toMatchObject({ provider: 'mock', model: 'mock-routing-initialization' })
    } finally {
      await harness.dispose()
    }
  })
})

describe('statistics, storage refusal and pre-step defaults', () => {
  it('renders null batch facts for a Sidekick binding without a batch', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    try {
      const history = probe.sidekickHistoryOf([{
        role: 'sidekick',
        nativeSessionId: 'sidekick-history-null-batch',
        batchId: null,
        lifecycle: 'created',
        boundAt: '2026-01-01T00:00:00.000Z',
        endedAt: null,
      }])
      expect(history).toHaveLength(1)
      expect(history[0]).toMatchObject({ batchId: null, state: 'live' })
    } finally {
      await harness.dispose()
    }
  })

  it('deduplicates an in-flight statistics fold of the same scope', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = { snapshot: () => ({ collaboration: null }) }
      const bindings: unknown[] = []
      const signature = probe.statsScopeSignature(probe.durableSidekickScope(bindings))
      probe.statsObservedSignatures.set('lead-stats-inflight', signature)
      probe.statsFoldInFlight.set('lead-stats-inflight', { generation: 1, signature })
      probe.scheduleStatsFold('lead-stats-inflight', bindings)
      expect(probe.statsFoldQueued.has('lead-stats-inflight')).toBe(false)

      // A different in-flight scope is not current: it is superseded by a fresh fold.
      probe.statsFoldInFlight.set('lead-stats-inflight', { generation: 2, signature: 'stale-scope' })
      probe.scheduleStatsFold('lead-stats-inflight', bindings)
      expect(probe.statsFoldQueued.has('lead-stats-inflight')).toBe(true)
      probe.statsFoldQueued.delete('lead-stats-inflight')
      probe.statsFoldInFlight.delete('lead-stats-inflight')
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('fails closed on the durable coordinator requirement with the recorded storage reason', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      let caught: { code?: string; message?: string } | undefined
      try {
        probe.requireCoordinator()
      } catch (error) {
        caught = error as { code?: string; message?: string }
      }
      expect(caught?.code).toBe('STORAGE_UNAVAILABLE')
      expect(caught?.message).toContain('the Fusion collaboration state database is unavailable')
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('rejects a quarantined Sidekick at the native pre-step fence', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    try {
      probe.quarantinedSidekicks.add('sidekick-pre-step')
      let nextCalled = false
      const result = await (harness.ctx as unknown as {
        waterfall(name: string, payload: unknown, next: () => Promise<unknown>): Promise<unknown>
      }).waterfall('agent/pre-step', { agent: { session: { id: 'sidekick-pre-step', header: { agentPreset: 'fusion-sidekick' }, ownEvents: () => [] } }, messages: [], turn: 1, signal: new AbortController().signal }, async () => {
        nextCalled = true
        return { kind: 'next' }
      })
      // The quarantined fence never forwards to the native step.
      expect(nextCalled).toBe(false)
      expect(result).toEqual({ kind: 'reject' })
    } finally {
      probe.quarantinedSidekicks.delete('sidekick-pre-step')
      await harness.dispose()
    }
  })
})

describe('Sidekick initial-input boundary', () => {
  const RELAY_PREFIX = 'Agent lead sent a message: '
  const STAGED = 'the exact staged activation prompt'
  const LEAD = 'lead-relay-guard'

  /** One fake bound Sidekick Session header the observer recognizes. */
  function sidekickSession(): { header: { agentPreset: string }; ownEvents: () => readonly never[] } {
    return { header: { agentPreset: 'fusion-sidekick' }, ownEvents: () => [] }
  }

  /** The durable payload of one rc.4 initial activation relay. */
  function relayPayload(mutate?: (data: Record<string, unknown>) => void): Record<string, unknown> {
    const data: Record<string, unknown> = {
      id: 'relay-message',
      role: 'user',
      content: [
        { type: 'text', text: RELAY_PREFIX },
        { type: 'text', text: STAGED },
      ],
      source: { kind: 'agent-message', form: 'relay', senderSessionId: LEAD },
    }
    mutate?.(data)
    return data
  }

  it('accepts only the exact pending activation input and quarantines every other user or relay message', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    const refused: string[] = []
    const bindings = new Map<string, { role: string; leadSessionId: string; nativeSessionId: string }>()
    const stage = (sessionId: string, withPrompt = true): void => {
      bindings.set(sessionId, { role: 'sidekick', leadSessionId: LEAD, nativeSessionId: sessionId })
      if (withPrompt) probe.pendingStartPrompts.set(sessionId, STAGED)
    }
    const deliver = (sessionId: string, data: unknown): void => {
      probe.onSessionEvent(sessionId, sidekickSession(), { type: 'user/message', seq: 1, data })
    }
    try {
      probe.coordinatorImpl = {
        bindingOf: (id: string) => bindings.get(id),
        evidenceLeadOf: (id: string) => bindings.has(id) ? LEAD : undefined,
        refuseSidekickInput: (_lead: string, sessionId: string) => {
          refused.push(sessionId)
          return { liveActivations: [], scope: 'refused' }
        },
      }

      // The exact pending relay is the legal activation input: it is consumed
      // once and never reaches the refusal path.
      stage('sidekick-relay-ok')
      deliver('sidekick-relay-ok', relayPayload())
      expect(probe.quarantinedSidekicks.has('sidekick-relay-ok')).toBe(false)
      expect(probe.pendingStartPrompts.has('sidekick-relay-ok')).toBe(false)
      expect(refused).toEqual([])

      // A relay from any other sender is a direct interaction.
      stage('sidekick-relay-wrong-sender')
      deliver('sidekick-relay-wrong-sender', relayPayload(data => {
        ;(data.source as Record<string, unknown>).senderSessionId = 'lead-impostor'
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-wrong-sender')).toBe(true)
      expect(refused).toEqual(['sidekick-relay-wrong-sender'])

      // A non-relay agent message (a notice) never passes for the activation.
      stage('sidekick-relay-notice')
      deliver('sidekick-relay-notice', relayPayload(data => {
        data.source = { kind: 'agent-message', form: 'notice', summary: 'a notice', senderSessionId: LEAD }
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-notice')).toBe(true)

      // An agent message without the relay form is refused the same way.
      stage('sidekick-relay-no-form')
      deliver('sidekick-relay-no-form', relayPayload(data => {
        data.source = { kind: 'agent-message', senderSessionId: LEAD }
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-no-form')).toBe(true)

      // Content that is not the exact staged prompt is refused.
      stage('sidekick-relay-wrong-content')
      deliver('sidekick-relay-wrong-content', relayPayload(data => {
        ;(data.content as Record<string, unknown>[])[1]!.text = 'a tampered prompt'
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-wrong-content')).toBe(true)

      // A missing or an extra content block breaks the exact shape.
      stage('sidekick-relay-missing-block')
      deliver('sidekick-relay-missing-block', relayPayload(data => {
        data.content = [{ type: 'text', text: RELAY_PREFIX }]
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-missing-block')).toBe(true)
      stage('sidekick-relay-extra-block')
      deliver('sidekick-relay-extra-block', relayPayload(data => {
        ;(data.content as unknown[]).push({ type: 'text', text: 'extra' })
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-extra-block')).toBe(true)

      // A non-text first block is not the sender prefix.
      stage('sidekick-relay-bad-prefix')
      deliver('sidekick-relay-bad-prefix', relayPayload(data => {
        data.content = [
          { type: 'reasoning', text: 'not the prefix' },
          { type: 'text', text: STAGED },
        ]
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-bad-prefix')).toBe(true)

      // A non-text second block is not the staged prompt.
      stage('sidekick-relay-bad-prompt')
      deliver('sidekick-relay-bad-prompt', relayPayload(data => {
        data.content = [
          { type: 'text', text: RELAY_PREFIX },
          { type: 'reasoning', text: STAGED },
        ]
      }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-bad-prompt')).toBe(true)

      // A second perfectly formed relay arrives after the start was consumed:
      // it is never fresh user text and is quarantined like any other input.
      stage('sidekick-relay-second')
      deliver('sidekick-relay-second', relayPayload())
      deliver('sidekick-relay-second', relayPayload(data => { data.id = 'relay-message-2' }))
      expect(probe.quarantinedSidekicks.has('sidekick-relay-second')).toBe(true)
      expect(refused).toContain('sidekick-relay-second')

      // A relay-shaped message with no pending start is refused outright.
      stage('sidekick-relay-no-pending', false)
      deliver('sidekick-relay-no-pending', relayPayload())
      expect(probe.quarantinedSidekicks.has('sidekick-relay-no-pending')).toBe(true)

      // A user-sourced message is a direct interaction even when its text
      // equals the staged prompt: the live runtime only delivers the rc.4
      // relay, and older persisted deliveries are proven at resume, not here.
      stage('sidekick-user-legacy')
      deliver('sidekick-user-legacy', {
        id: 'legacy-message',
        role: 'user',
        content: [{ type: 'text', text: STAGED }],
        source: { kind: 'user' },
      })
      expect(probe.quarantinedSidekicks.has('sidekick-user-legacy')).toBe(true)
      expect(probe.pendingStartPrompts.has('sidekick-user-legacy')).toBe(true)
      expect(refused).toContain('sidekick-user-legacy')

      // Any other user text is a direct interaction.
      stage('sidekick-user-direct')
      deliver('sidekick-user-direct', {
        id: 'direct-message',
        role: 'user',
        content: [{ type: 'text', text: 'direct user text' }],
        source: { kind: 'user' },
      })
      expect(probe.quarantinedSidekicks.has('sidekick-user-direct')).toBe(true)
      expect(refused).toContain('sidekick-user-direct')
    } finally {
      for (const sessionId of ['sidekick-relay-ok', 'sidekick-relay-wrong-sender', 'sidekick-relay-notice',
        'sidekick-relay-no-form', 'sidekick-relay-wrong-content', 'sidekick-relay-missing-block',
        'sidekick-relay-extra-block', 'sidekick-relay-bad-prefix', 'sidekick-relay-bad-prompt',
        'sidekick-relay-second', 'sidekick-relay-no-pending',
        'sidekick-user-legacy', 'sidekick-user-direct']) {
        probe.quarantinedSidekicks.delete(sessionId)
        probe.pendingStartPrompts.delete(sessionId)
      }
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('proves a resumed Sidekick history only for the exact initial receipt', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ObservationProbe
    const agentOf = (events: readonly unknown[]) => ({
      session: { id: 'sidekick-history', inheritedEventCount: 0, snapshotEvents: () => events },
    })
    const channel = (data: unknown) => ({ type: 'user/message', seq: 1, data })
    const receipt = 'receipt-message-id'
    const coordinator = { sidekickInitialMessageId: () => receipt }
    const proven = { id: receipt, role: 'user', content: [{ type: 'text', text: 'initial' }] }
    try {
      // A legacy rc.5 Session carries the initial input under a plain user source.
      expect(probe.verifiedSidekickHistory(agentOf([channel({ ...proven, source: { kind: 'user' } })]), coordinator, LEAD)).toBe(true)
      // An rc.4 relay is proven only from the bound Lead in relay form.
      expect(probe.verifiedSidekickHistory(agentOf([channel({
        ...proven,
        source: { kind: 'agent-message', form: 'relay', senderSessionId: LEAD },
      })]), coordinator, LEAD)).toBe(true)
      // A mismatched receipt id, a foreign sender, a non-relay form and a
      // missing receipt all fail the proof.
      expect(probe.verifiedSidekickHistory(agentOf([channel({ ...proven, id: 'other-id', source: { kind: 'user' } })]), coordinator, LEAD)).toBe(false)
      expect(probe.verifiedSidekickHistory(agentOf([channel({
        ...proven,
        source: { kind: 'agent-message', form: 'relay', senderSessionId: 'lead-impostor' },
      })]), coordinator, LEAD)).toBe(false)
      expect(probe.verifiedSidekickHistory(agentOf([channel({
        ...proven,
        source: { kind: 'agent-message', form: 'notice', summary: 'a notice', senderSessionId: LEAD },
      })]), coordinator, LEAD)).toBe(false)
      expect(probe.verifiedSidekickHistory(agentOf([channel({
        ...proven,
        source: { kind: 'agent-message', senderSessionId: LEAD },
      })]), coordinator, LEAD)).toBe(false)
      expect(probe.verifiedSidekickHistory(agentOf([channel({ ...proven, source: { kind: 'user' } })]), { sidekickInitialMessageId: () => undefined }, LEAD)).toBe(false)
      // A second channel message or none at all fails the count.
      expect(probe.verifiedSidekickHistory(agentOf([
        channel({ ...proven, source: { kind: 'user' } }),
        channel({ ...proven, id: 'second-id', source: { kind: 'user' } }),
      ]), coordinator, LEAD)).toBe(false)
      expect(probe.verifiedSidekickHistory(agentOf([]), coordinator, LEAD)).toBe(false)
      // A non-channel event kind does not count toward the single message.
      expect(probe.verifiedSidekickHistory(agentOf([
        { type: 'turn/start', seq: 0, data: {} },
        channel({ ...proven, source: { kind: 'agent-message', form: 'relay', senderSessionId: LEAD } }),
      ]), coordinator, LEAD)).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})

describe('disposed Sidekick convergence defaults', () => {
  it('tolerates an unreadable activation snapshot during Agent disposal', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ObservationProbe
    const original = probe.coordinatorImpl
    try {
      const agent = { session: { id: 'sidekick-disposed-null-snapshot', header: { agentPreset: 'fusion-sidekick' }, ownEvents: () => [] } }
      probe.coordinatorImpl = {
        evidenceLeadOf: () => 'lead-disposed-null-snapshot',
        snapshot: () => null,
        markConverged: () => undefined,
      }
      probe.converging.set('lead-disposed-null-snapshot', new Set(['activation-disposed']))
      await (harness.ctx as unknown as {
        parallel(name: string, payload: unknown): Promise<unknown>
      }).parallel('agent/disposed', { agent }).catch(() => undefined)
      // The unreadable snapshot adds no activation identity; the pending set
      // therefore stays until a real native end is observed.
      expect(probe.converging.has('lead-disposed-null-snapshot')).toBe(true)
    } finally {
      probe.converging.delete('lead-disposed-null-snapshot')
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})
