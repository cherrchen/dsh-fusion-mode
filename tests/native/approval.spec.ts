import { describe, expect, it } from 'vitest'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import { mountFusionHarness, escalationProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'approval fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the approval probe' })"

/** Program that calls the escalating fixture tool and reports its model-facing value. */
function probeProgram(): string {
  return [
    "try { const value = await tools.fixture_escalation_probe({ justification: 'inspect a harmless fixture file' })",
    "return { value } } catch (error) { return { error: String(error && error.message) } }",
  ].join('\n')
}

/** One request a native client answerer would receive and settle. */
interface HeldAsk {
  readonly request: ApprovalRequest
  resolve(outcome: ApprovalOutcome): void
  readonly settled: Promise<ApprovalOutcome>
}

/**
 * Stand-in for the composed native client answerer: it holds each request until
 * the test decides, exactly as the Web Gateway holds one until the user clicks.
 */
function nativeAnswerer(): { asks: HeldAsk[]; answer(request: ApprovalRequest): Promise<ApprovalOutcome> } {
  const asks: HeldAsk[] = []
  return {
    asks,
    answer(request: ApprovalRequest): Promise<ApprovalOutcome> {
      let settle!: (outcome: ApprovalOutcome) => void
      const settled = new Promise<ApprovalOutcome>((resolve) => { settle = resolve })
      const ask: HeldAsk = { request, settled, resolve: (outcome) => settle(outcome) }
      asks.push(ask)
      request.signal?.addEventListener('abort', () => settle('cancelled'), { once: true })
      return settled
    },
  }
}

describe('Sidekick independent approval (E2, M2 regression of M1-A)', () => {
  it('routes the native ask to the Sidekick Session and executes only after allow-once', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const answerer = nativeAnswerer()
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(probeProgram(), 'call-probe'),
        textResponse('sidekick handled the decision'),
        textResponse('lead resumed'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalAnswerer: request => answerer.answer(request),
    })
    try {
      const lead = await harness.createLead('lead-approval')
      ask(lead, 'delegate the approval probe')
      await until(() => answerer.asks.length === 1, 'native approval ask')

      const activation = harness.service.snapshot('lead-approval')!.activations[0]!
      const heldAsk = answerer.asks[0]!
      // The ask is attributed to the Sidekick Agent/Session, not to the Lead.
      expect(String(heldAsk.request.agent.session.id)).toBe(String(activation.nativeSessionId))
      expect(String(heldAsk.request.agent.session.id)).not.toBe('lead-approval')
      expect(heldAsk.request.toolName).toBe('fixture_escalation_probe')
      expect(heldAsk.request.reason).toContain('escalate sandbox')

      // The delegated child was pinned to `never` by the subagent seam; the
      // Fusion host restored the native `ask` policy for its own Session.
      expect(harness.ctx.get('approval')?.overrideOf(heldAsk.request.agent.session)).toBe('ask')

      // The durable execution state records the approval wait on the Sidekick.
      await until(() => harness.service.snapshot('lead-approval')?.collaboration?.phase === 'waiting-approval', 'waiting-approval phase')
      const leadRequestsWhileWaiting = harness.adapter.requests.filter(request => request.model === 'mock-lead').length
      expect(effects.executed).toBe(0)
      await new Promise(resolve => setTimeout(resolve, 120))
      // Waiting for the decision does not wake the Lead: zero extra requests.
      expect(harness.adapter.requests.filter(request => request.model === 'mock-lead').length).toBe(leadRequestsWhileWaiting)
      expect(effects.executed).toBe(0)

      heldAsk.resolve('allowed-once')
      await until(() => effects.executed === 1, 'probe executed after allow-once')
      await until(() => harness.service.snapshot('lead-approval')?.collaboration?.phase === 'sidekick-active', 'sidekick-active after the decision')
      await until(() => harness.adapter.requests.length >= 3, 'child handled the decision')
      const probeDispatch = harness.events
        .filter(entry => entry.event.type === 'tool/ptc-dispatch')
        .map(entry => entry.event.data as { name: string; isError: boolean })
        .find(call => call.name === 'fixture_escalation_probe')
      expect(probeDispatch?.isError).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('denies the original operation without side effects when the user rejects it', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const answerer = nativeAnswerer()
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(probeProgram(), 'call-probe'),
        textResponse('sidekick handled the denial'),
        textResponse('lead resumed'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalAnswerer: request => answerer.answer(request),
    })
    try {
      const lead = await harness.createLead('lead-deny')
      ask(lead, 'delegate the approval probe')
      await until(() => answerer.asks.length === 1, 'native approval ask')
      answerer.asks[0]!.resolve('rejected')
      await until(() => harness.adapter.requests.length >= 3, 'child continues after denial')
      expect(effects.executed).toBe(0)
      const probeDispatch = harness.events
        .filter(entry => entry.event.type === 'tool/ptc-dispatch')
        .map(entry => entry.event.data as { name: string; isError: boolean })
        .find(call => call.name === 'fixture_escalation_probe')
      expect(probeDispatch?.isError).toBe(true)
      // The raw ask/outcome pair is audited on the Sidekick's own Session log.
      const decided = harness.events
        .filter(entry => entry.event.type === 'approval/decided')
        .map(entry => entry.event.data as { outcome: string })
      expect(decided.map(entry => entry.outcome)).toEqual(['rejected'])
    } finally {
      await harness.dispose()
    }
  })

  it('can claim the ask for the host bridge channel when a deployment opts in', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(probeProgram(), 'call-probe'),
        textResponse('sidekick handled the decision'),
        textResponse('lead resumed'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-hold')
      ask(lead, 'delegate the approval probe')
      await until(() => harness.service.pendingApprovals('lead-hold').length === 1, 'held approval')
      const [held] = harness.service.pendingApprovals('lead-hold')
      const activation = harness.service.snapshot('lead-hold')!.activations[0]!
      expect(held?.sessionId).toBe(String(activation.nativeSessionId))
      expect(harness.service.decideApproval('lead-hold', held!.approvalId, held!.observationToken, 'allow-once')).toBe(true)
      await until(() => effects.executed === 1, 'probe executed after allow')
    } finally {
      await harness.dispose()
    }
  })
})
