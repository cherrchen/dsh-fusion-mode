/**
 * Native delegation activation and resume guards.
 *
 * The native activation seam is the only place a committed handoff becomes a
 * real child Agent. These oracles fail the seam closed at every guard: a
 * missing native service, a missing resident Lead, an incomplete route, a
 * stale generation, a teardown, a withdrawn runtime or a quarantined Session
 * must produce a recorded known failure and no model request, tool execution or
 * child turn.
 *
 * @module tests/unit/m8e-service-native-activation
 */

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { ask, mountFusionHarness, until } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

/** Private production surface used only for deterministic guard injection. */
interface ActivationProbe {
  ctx: Context
  coordinatorImpl: unknown
  tearingDown: boolean
  pendingStarts: Map<string, string>
  pendingStartPrompts: Map<string, string>
  quarantinedSidekicks: Set<string>
  startActivation(plan: unknown): Promise<void>
  resumeActivation(plan: unknown): Promise<void>
  revokeDomainRuntime(leadSessionId: string, reason: string): void
  restoreApprovalPolicy(agent: unknown, leadSessionId: string): Promise<void>
  approvalUnavailable: Map<string, string>
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'start the fixture child' })"

function delegateStep(id = 'call-delegate'): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code: DELEGATE, description: 'delegation fixture' })
}

function startPlan(leadSessionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'start',
    leadSessionId,
    activationId: 'activation-fixture',
    handoffId: 'handoff-fixture',
    effectId: 'effect-fixture',
    expectedEpoch: 1,
    sessionId: 'sidekick-fixture',
    sourceSessionId: leadSessionId,
    route: { provider: 'mock', model: 'mock-sidekick' },
    continuation: null,
    batchId: null,
    strategy: 'fresh',
    objective: 'fixture objective',
    batchBrief: null,
    materials: [],
    context: { sections: [] },
    ...overrides,
  }
}

function resumePlan(leadSessionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'resume',
    leadSessionId,
    activationId: 'activation-resume-fixture',
    handoffId: 'handoff-resume-fixture',
    effectId: 'effect-resume-fixture',
    expectedEpoch: 2,
    sessionId: 'sidekick-resume-fixture',
    preset: null,
    route: { provider: 'mock', model: 'mock-sidekick' },
    batchId: null,
    handoffKind: 'return_to_batch',
    instruction: 'continue the fixture',
    materials: [],
    ...overrides,
  }
}

function hideServices(service: unknown, hidden: readonly string[]): () => void {
  const ctx = (service as { ctx: Context }).ctx
  const original = ctx.get.bind(ctx) as (name: string, ...rest: unknown[]) => unknown
  ;(ctx as unknown as { get: (name: string, ...rest: unknown[]) => unknown }).get = (name, ...rest) =>
    hidden.includes(name) ? undefined : original(name, ...rest)
  return () => { ;(ctx as unknown as { get: unknown }).get = original }
}

describe('activation start guards', () => {
  it('fails a start for a Lead that is not resident in this Host', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ActivationProbe
    try {
      await expect(probe.startActivation(startPlan('lead-not-resident'))).rejects.toThrow()
      expect(harness.adapter.requests).toHaveLength(0)
      // The stale pending marker is process-local only; no native effect exists.
      probe.pendingStarts.clear()
    } finally {
      await harness.dispose()
    }
  })

  it('records a known start failure for a missing native service, route or startable activation', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: null })
    const probe = harness.service as unknown as ActivationProbe
    try {
      const lead = await harness.createLead('lead-start-guards')
      const coordinator = harness.service.coordinator!
      const originalFailed = coordinator.activationStartFailed.bind(coordinator)
      const reasons: string[] = []
      coordinator.activationStartFailed = async (request) => {
        reasons.push(request.reason)
        await originalFailed(request)
      }
      try {
        const restore = hideServices(harness.service, ['subagents'])
        try {
          await probe.startActivation(startPlan('lead-start-guards'))
        } finally {
          restore()
        }
        await probe.startActivation(startPlan('lead-start-guards', { route: {} }))
        await probe.startActivation(startPlan('lead-start-guards'))
      } finally {
        coordinator.activationStartFailed = originalFailed
      }
      expect(reasons).toEqual([
        'the subagent service is not composed; the Sidekick cannot start',
        'the committed activation has no complete model route',
        'the activation is no longer startable',
      ])
      expect(harness.adapter.requests).toHaveLength(0)
      expect(probe.pendingStarts.size).toBe(0)
      expect(probe.pendingStartPrompts.has('sidekick-fixture')).toBe(false)
      expect(harness.adapter.requests).toHaveLength(0)
      expect(harness.service.snapshot('lead-start-guards')!.activations).toHaveLength(0)
      expect(lead.status).not.toBe('running')
    } finally {
      await harness.dispose()
    }
  })

  it('refuses a preset-bound start when the native agent-presets service is missing', async () => {
    const harness = await mountFusionHarness({ script: [], sidekickPreset: 'fusion-sidekick' })
    const probe = harness.service as unknown as ActivationProbe
    try {
      await harness.createLead('lead-preset-guard')
      const coordinator = harness.service.coordinator!
      const originalFailed = coordinator.activationStartFailed.bind(coordinator)
      const reasons: string[] = []
      coordinator.activationStartFailed = async (request) => {
        reasons.push(request.reason)
        await originalFailed(request)
      }
      try {
        const restore = hideServices(harness.service, ['agentPresets'])
        try {
          await probe.startActivation(startPlan('lead-preset-guard'))
        } finally {
          restore()
        }
      } finally {
        coordinator.activationStartFailed = originalFailed
      }
      expect(reasons).toEqual(['selecting a Sidekick agent preset requires the agent-presets service'])
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('admits a start only when nothing withdrew the generation, and records a teardown refusal', async () => {
    const harness = await mountFusionHarness({ script: [delegateStep()] })
    const probe = harness.service as unknown as ActivationProbe
    const originalStart = probe.startActivation
    let captured: unknown
    try {
      probe.startActivation = async (plan) => { captured = plan }
      const lead = await harness.createLead('lead-teardown-refusal')
      ask(lead, 'delegate the guarded start')
      await until(() => captured !== undefined, 'the committed start plan')
      probe.startActivation = originalStart
      expect(probe.pendingStarts.size).toBe(0)

      probe.tearingDown = true
      await originalStart.call(harness.service, captured)
      const snapshot = harness.service.snapshot('lead-teardown-refusal')!
      expect(snapshot.activations[0]!.state).toBe('failed')
      expect(harness.adapter.requests).toHaveLength(1)
      expect(harness.adapter.requests[0]!.model).toBe('mock-lead')
    } finally {
      probe.startActivation = originalStart
      await harness.dispose()
    }
  })

  it('fails a start whose effect is already withdrawn by a runtime revocation', async () => {
    const harness = await mountFusionHarness({ script: [delegateStep()] })
    const probe = harness.service as unknown as ActivationProbe
    const originalStart = probe.startActivation
    let captured: unknown
    try {
      probe.startActivation = async (plan) => { captured = plan }
      const lead = await harness.createLead('lead-runtime-refusal')
      ask(lead, 'delegate the guarded start')
      await until(() => captured !== undefined, 'the committed start plan')
      probe.startActivation = originalStart
      probe.revokeDomainRuntime('lead-runtime-refusal', 'injected runtime revocation')
      await originalStart.call(harness.service, captured)
      const snapshot = harness.service.snapshot('lead-runtime-refusal')!
      expect(snapshot.activations[0]!.state).toBe('failed')
      expect(harness.adapter.requests).toHaveLength(1)
    } finally {
      probe.startActivation = originalStart
      await harness.dispose()
    }
  })
})

describe('resume guards', () => {
  it('returns immediately without a durable collaboration domain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ActivationProbe
    const coordinator = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      await probe.startActivation(startPlan('closed-lead'))
      await probe.resumeActivation(resumePlan('closed-lead'))
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = coordinator
      await harness.dispose()
    }
  })

  it('records a known resume failure for a missing registry, a live Session or a missing persistence backend', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ActivationProbe
    try {
      const lead = await harness.createLead('lead-resume-guards')
      const coordinator = harness.service.coordinator!
      const originalFailed = coordinator.activationStartFailed.bind(coordinator)
      const reasons: string[] = []
      coordinator.activationStartFailed = async (request) => {
        reasons.push(request.reason)
        await originalFailed(request)
      }
      try {
        const outer = hideServices(harness.service, ['agents'])
        try {
          await probe.resumeActivation(resumePlan('lead-resume-guards'))
        } finally {
          outer()
        }
        await probe.resumeActivation(resumePlan('lead-resume-guards', { sessionId: 'lead-resume-guards' }))
        const restore = hideServices(harness.service, ['sessionPersistence'])
        try {
          await probe.resumeActivation(resumePlan('lead-resume-guards'))
        } finally {
          restore()
        }
      } finally {
        coordinator.activationStartFailed = originalFailed
      }
      expect(reasons).toEqual([
        'the agent registry is not composed',
        'the Sidekick Session is already live in this Host process',
        'the Sidekick Session cannot be resumed without a session-persistence backend',
      ])
      expect(harness.adapter.requests).toHaveLength(0)
      expect(lead.status).not.toBe('running')
    } finally {
      await harness.dispose()
    }
  })

  it('refuses a resume before finalization when the Session is quarantined or the runtime was withdrawn', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ActivationProbe
    try {
      await harness.createLead('lead-resume-admission')
      // A sparse route proves the optional route projection without a native call:
      // finalization refuses the uncommitted activation, so no resume is sent.
      await probe.resumeActivation(resumePlan('lead-resume-admission', { route: {} }))

      const coordinator = harness.service.coordinator!
      const originalFailed = coordinator.activationStartFailed.bind(coordinator)
      const reasons: string[] = []
      coordinator.activationStartFailed = async (request) => {
        reasons.push(request.reason)
        await originalFailed(request)
      }
      try {
        probe.quarantinedSidekicks.add('sidekick-resume-fixture')
        await probe.resumeActivation(resumePlan('lead-resume-admission'))
        probe.quarantinedSidekicks.delete('sidekick-resume-fixture')

        probe.tearingDown = true
        await probe.resumeActivation(resumePlan('lead-resume-admission'))
        probe.tearingDown = false

        probe.revokeDomainRuntime('lead-resume-admission', 'injected resume runtime revocation')
        await probe.resumeActivation(resumePlan('lead-resume-admission'))
      } finally {
        coordinator.activationStartFailed = originalFailed
      }
      expect(reasons).toEqual([
        'the Sidekick Session contains untrusted user input or its initial native message cannot be verified',
        'the Fusion plugin is unloading; the native effect is not published',
        expect.stringContaining('injected resume runtime revocation'),
      ])
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects a resume whose restored history cannot be proven, after creating the native handle', async () => {
    const delegate = delegateStep()
    const escalate = toolCallResponse('call-escalate', 'run_code', {
      code: "return await tools.collab_handoff({ kind: 'escalate', message: 'decision needed' })",
      description: 'escalate fixture',
    })
    const leadReturn = ((request: never): ReturnType<typeof textResponse> => {
      const text = (request as { messages?: readonly { content?: readonly { text?: string }[] }[] }).messages
        ?.flatMap(message => message.content ?? []).map(block => block.text ?? '').join('\n') ?? ''
      const batchId = [...text.matchAll(/Batch: (\S+)/g)].at(-1)?.[1] ?? ''
      return toolCallResponse('call-return', 'run_code', {
        code: "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'continue' })",
        description: 'return fixture',
      })
    }) as never
    const harness = await mountFusionHarness({
      script: [delegate, escalate, leadReturn],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    const probe = harness.service as unknown as ActivationProbe
    const originalResume = probe.resumeActivation
    const coordinator = harness.service.coordinator!
    let captured: unknown
    let requestsBefore = 0
    try {
      probe.resumeActivation = async (plan) => { captured = plan }
      const lead = await harness.createLead('lead-resume-history')
      ask(lead, 'delegate the resume fixture')
      await until(() => harness.service.snapshot('lead-resume-history')?.batches[0]?.status === 'awaiting-decision', 'escalation delivered')
      await until(() => captured !== undefined, 'the committed resume plan')
      probe.resumeActivation = originalResume
      requestsBefore = harness.adapter.requests.length
      const sidekickSessionId = String(harness.service.snapshot('lead-resume-history')!.activations[0]!.nativeSessionId)

      const originalInitial = coordinator.sidekickInitialMessageId.bind(coordinator)
      coordinator.sidekickInitialMessageId = () => { throw new Error('injected history read failure') }
      try {
        await originalResume.call(harness.service, captured)
      } finally {
        coordinator.sidekickInitialMessageId = originalInitial
      }
      expect(probe.quarantinedSidekicks.has(sidekickSessionId)).toBe(true)
      expect(harness.service.snapshot('lead-resume-history')!.activations[1]!.state).toBe('failed')
      expect(harness.adapter.requests).toHaveLength(requestsBefore)
    } finally {
      probe.resumeActivation = originalResume
      await harness.dispose()
    }
  })

  it('rejects a resume whose generation is no longer authorized at the delivery boundary', async () => {
    const delegate = delegateStep()
    const escalate = toolCallResponse('call-escalate', 'run_code', {
      code: "return await tools.collab_handoff({ kind: 'escalate', message: 'decision needed' })",
      description: 'escalate fixture',
    })
    const leadReturn = ((request: never): ReturnType<typeof textResponse> => {
      const text = (request as { messages?: readonly { content?: readonly { text?: string }[] }[] }).messages
        ?.flatMap(message => message.content ?? []).map(block => block.text ?? '').join('\n') ?? ''
      const batchId = [...text.matchAll(/Batch: (\S+)/g)].at(-1)?.[1] ?? ''
      return toolCallResponse('call-return', 'run_code', {
        code: "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'continue' })",
        description: 'return fixture',
      })
    }) as never
    const harness = await mountFusionHarness({
      script: [delegate, escalate, leadReturn],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    const probe = harness.service as unknown as ActivationProbe
    const originalResume = probe.resumeActivation
    const coordinator = harness.service.coordinator!
    let captured: unknown
    let requestsBefore = 0
    try {
      probe.resumeActivation = async (plan) => { captured = plan }
      const lead = await harness.createLead('lead-resume-denied')
      ask(lead, 'delegate the resume fixture')
      await until(() => harness.service.snapshot('lead-resume-denied')?.batches[0]?.status === 'awaiting-decision', 'escalation delivered')
      await until(() => captured !== undefined, 'the committed resume plan')
      probe.resumeActivation = originalResume
      requestsBefore = harness.adapter.requests.length

      const originalConfirm = coordinator.confirmResumeDeliverySync.bind(coordinator)
      coordinator.confirmResumeDeliverySync = () => ({ allowed: false, reason: 'injected stale generation' })
      try {
        await originalResume.call(harness.service, captured)
      } finally {
        coordinator.confirmResumeDeliverySync = originalConfirm
      }
      expect(harness.service.snapshot('lead-resume-denied')!.activations[1]!.state).toBe('failed')
      expect(harness.adapter.requests).toHaveLength(requestsBefore)
    } finally {
      probe.resumeActivation = originalResume
      await harness.dispose()
    }
  })
})

describe('native service guards on the binding path', () => {
  it('fails the approval-policy restore closed when the native approval service is absent', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as ActivationProbe
    try {
      const agent = {
        session: {
          id: 'policy-probe',
          ownEvents: () => [{ type: 'approval/policy', data: { policy: 'never', source: 'delegation' } }],
        },
      }
      const restore = hideServices(harness.service, ['approval'])
      try {
        await probe.restoreApprovalPolicy(agent, 'lead-policy-missing')
      } finally {
        restore()
      }
      expect(probe.approvalUnavailable.get('lead-policy-missing')).toContain('no native ApprovalService')
      // A non-Error thrown while reading the history still records a visible reason.
      const failure = new String('injected string failure')
      const throwing = { session: { id: 'policy-probe-2', ownEvents: () => { throw failure } } }
      await probe.restoreApprovalPolicy(throwing, 'lead-policy-throw')
      expect(probe.approvalUnavailable.get('lead-policy-throw')).toContain('injected string failure')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })
})
