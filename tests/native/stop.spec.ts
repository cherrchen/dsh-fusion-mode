import { describe, expect, it } from 'vitest'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import { mountFusionHarness, escalationProbeTool, slowProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'stop fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the long probe' })"

/** One PTC program that stays in flight on an inner tool call. */
const LONG_PROGRAM = "const value = await tools.fixture_slow_probe({ label: 'in-flight' })\nreturn { value }"

/** Answerer standing in for the connected native client that never answers. */
function silentAnswerer(): { asks: ApprovalRequest[]; outcomes: ApprovalOutcome[]; answer(request: ApprovalRequest): Promise<ApprovalOutcome> } {
  const asks: ApprovalRequest[] = []
  const outcomes: ApprovalOutcome[] = []
  return {
    asks,
    outcomes,
    answer(request: ApprovalRequest): Promise<ApprovalOutcome> {
      asks.push(request)
      return new Promise<ApprovalOutcome>((resolve) => {
        request.signal?.addEventListener('abort', () => {
          outcomes.push('cancelled')
          resolve('cancelled')
        }, { once: true })
      })
    },
  }
}

describe('collaboration Stop propagation (E2, M2)', () => {
  it('persists the Stop latch and cancels the in-flight PTC program without re-waking either role', async () => {
    const slow = { started: 0, aborted: 0 }
    const harness = await mountFusionHarness({
      script: [runCode(DELEGATE, 'call-delegate'), runCode(LONG_PROGRAM, 'call-long'), textResponse('never reached')],
      fixtureTools: [slowProbeTool(slow)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-stop')
      ask(lead, 'delegate a long running probe')
      await until(() => slow.started === 1, 'the inner PTC tool call started')
      const activation = harness.service.snapshot('lead-stop')!.activations[0]!
      const requestsBeforeStop = harness.adapter.requests.length

      const outcome = harness.service.stop('lead-stop', 'user stop')
      expect(outcome.persisted).toBe(true)
      expect(outcome.alreadyStopped).toBe(false)
      expect(outcome.authority?.stopRequested).toBe(true)
      expect(outcome.authority?.phase).toBe('stopped')

      await until(() => slow.aborted === 1, 'the inner call observed cancellation')
      await until(() => harness.events.some(entry => entry.sessionId === String(activation.nativeSessionId)
        && entry.event.type === 'turn/end'), 'the source turn ended')

      // Give the loop a window in which a wrong implementation would re-wake someone.
      await new Promise(resolve => setTimeout(resolve, 150))
      expect(harness.adapter.requests.length).toBe(requestsBeforeStop)
      const snapshot = harness.service.snapshot('lead-stop')!
      // No replacement Sidekick was created by the stop.
      expect(snapshot.activations).toHaveLength(1)
      // The durable latch survives and the domain is frozen.
      expect(snapshot.collaboration?.stopRequested).toBe(true)
      expect(snapshot.collaboration?.phase).toBe('stopped')
      // The in-flight nested call is recorded as failed, not silently dropped.
      const dispatch = harness.events
        .filter(entry => entry.event.type === 'tool/ptc-dispatch')
        .map(entry => entry.event.data as { name: string; isError: boolean })
        .find(call => call.name === 'fixture_slow_probe')
      expect(dispatch?.isError).toBe(true)
      // The Stop is idempotent and never clears itself.
      expect(harness.service.stop('lead-stop', 'again').alreadyStopped).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('cancels a pending Sidekick approval and refuses any later decision', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const answerer = silentAnswerer()
    const program = "return await tools.fixture_escalation_probe({ justification: 'harmless' })"
    const harness = await mountFusionHarness({
      script: [runCode(DELEGATE, 'call-delegate'), runCode(program, 'call-probe'), textResponse('never reached')],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalAnswerer: request => answerer.answer(request),
    })
    try {
      const lead = await harness.createLead('lead-stop-approval')
      ask(lead, 'delegate the probe')
      await until(() => answerer.asks.length === 1, 'native approval ask pending')

      harness.service.stop('lead-stop-approval', 'user cancelled the collaboration')
      // The native ask is cancelled through its own signal, not answered late.
      await until(() => answerer.outcomes.length === 1, 'approval cancelled')
      expect(answerer.outcomes).toEqual(['cancelled'])
      await new Promise(resolve => setTimeout(resolve, 120))
      expect(effects.executed).toBe(0)
      // The native audit pair closes as `cancelled`; it is never left open and
      // never turns into a granted operation.
      const decided = harness.events
        .filter(entry => entry.event.type === 'approval/decided')
        .map(entry => entry.event.data as { outcome: string })
      expect(decided).toEqual([{ id: expect.any(String), outcome: 'cancelled' }])
    } finally {
      await harness.dispose()
    }
  })
})
