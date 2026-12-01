/**
 * FC-05 Phase A: live plugin unload and archive-stop failure safety (E2).
 *
 * Both contracts run on the real testkit composition — the production service,
 * the real agent loop, the real approval service and the real subagent runtime;
 * only the model provider is scripted.
 *
 * 1. Unloading the plugin fiber settles every approval the Fusion hold still
 *    owns as `cancelled`, so the native approval service records an outcome
 *    that authorizes nothing and no governed operation executes after the
 *    plugin is gone.
 * 2. When the native archive flow's stop request cannot persist its durable
 *    Pause, the archived domain's runtime is still withdrawn conservatively:
 *    the Lead and Sidekick are cancelled, held approvals are settled, staged
 *    handoffs and nudges are dropped, the projection never claims a durable
 *    pause or a settled cancellation, and unarchiving never resumes execution
 *    on its own.
 *
 * @module tests/native/m7-unload-safety
 */

import { describe, expect, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, escalationProbeTool, mountFusionHarness, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'
import { FUSION_PROJECTION_RECORD } from '../../packages/host/src/projection.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'unload safety fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the approval probe' })"

/** Program that calls the escalating fixture tool and reports its model-facing value. */
function probeProgram(): string {
  return [
    "try { const value = await tools.fixture_escalation_probe({ justification: 'inspect a harmless fixture file' })",
    'return { value } } catch (error) { return { error: String(error && error.message) } }',
  ].join('\n')
}

/**
 * Escalating fixture whose native approval request rides a detached signal.
 *
 * The unload contract must not depend on the native side aborting the request
 * signal: this probe models a request whose callback the Host itself has to
 * settle when the plugin fiber unloads.
 * @param effects - probe accounting.
 * @returns the tool definition.
 */
function detachedEscalationProbe(effects: ProbeEffects): ToolDefinition {
  const detached = new AbortController()
  return defineTool({
    name: 'fixture_unload_escalation_probe',
    description: 'Harmless probe whose approval request signal is never aborted natively.',
    parameters: { justification: { type: 'string', required: true } },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('fixture_unload_escalation_probe requires an agent')
      const { approveEscalation } = await import('@deepseek-ai/dsh-sandbox')
      const granted = await approveEscalation(
        {
          requestedMode: 'danger-full-access',
          justification: args.justification,
          effectiveMode: 'workspace-write',
          subject: 'probe operation',
        },
        {
          approver: agent.ctx.get('approval'),
          agent,
          callId: String(exec.callId),
          toolName: exec.name,
          signal: detached.signal,
        },
      )
      effects.executed += 1
      return 'granted:' + granted
    },
  })
}

/** Program that calls the detached-signal probe and reports its model-facing value. */
function detachedProbeProgram(): string {
  return [
    "try { const value = await tools.fixture_unload_escalation_probe({ justification: 'inspect a harmless fixture file' })",
    'return { value } } catch (error) { return { error: String(error && error.message) } }',
  ].join('\n')
}

/** Read the last published Fusion projection of one Session. */
function lastProjection(harness: FusionHarness, sessionId: string): Record<string, unknown> | undefined {
  const events = harness.eventsOf(sessionId).filter(event => event.type === FUSION_PROJECTION_RECORD)
  const last = events.at(-1)
  return last === undefined ? undefined : last.data as Record<string, unknown>
}

/** Every native `approval/decided` audit event of one occurrence. */
function decidedOf(harness: FusionHarness, nativeRequestId: string): { readonly outcome?: unknown }[] {
  return harness.events
    .filter(entry => entry.event.type === 'approval/decided')
    .map(entry => entry.event.data as { readonly id?: unknown; readonly outcome?: unknown })
    .filter(entry => entry.id === nativeRequestId)
}

/** Wait long enough for a negative assertion to be meaningful. */
async function quiet(ms = 250): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms))
}

describe('FC-05 live unload and archive-stop failure safety (E2)', () => {
  it('settles a held approval as cancelled when the plugin fiber unloads', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(detachedProbeProgram(), 'call-probe'),
        textResponse('sidekick handled the decision'),
        textResponse('lead resumed'),
      ],
      fixtureTools: [detachedEscalationProbe(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-unload')
      ask(lead, 'delegate the approval probe')
      await until(() => harness.service.pendingApprovals('lead-unload').length === 1, 'held approval')
      const [held] = harness.service.pendingApprovals('lead-unload')
      expect(held).toBeDefined()
      const sidekickSessionId = held!.sessionId
      const turnsBefore = harness.eventsOf(sidekickSessionId).filter(event => event.type === 'turn/start').length
      const requestsBefore = harness.adapter.requests.length
      expect(effects.executed).toBe(0)

      // The live-unload shape of `dsh plugin remove`: the plugin fiber unwinds
      // while the Host and its native services keep running.
      await harness.disposeService()

      // No in-process occurrence survives the unload, and the native approval
      // service records a non-authorizing outcome for exactly that occurrence.
      expect(harness.service.pendingApprovals('lead-unload')).toHaveLength(0)
      await until(() => decidedOf(harness, held!.nativeRequestId).length > 0, 'native approval decision')
      const decided = decidedOf(harness, held!.nativeRequestId)
      expect(decided).toHaveLength(1)
      expect(decided[0]!.outcome).toBe('cancelled')

      // The unload itself writes no durable decision: the association stays a
      // non-decided record for startup recovery to resolve explicitly.
      const { DatabaseSync } = await import('node:sqlite')
      const durable = new DatabaseSync(harness.databasePath)
      try {
        const row = durable.prepare('SELECT state FROM approvals WHERE approval_id = ?').get(held!.approvalId) as { readonly state?: string } | undefined
        expect(row?.state).toBe('pending')
      } finally {
        durable.close()
      }

      // The governed operation never ran, no later turn started and no new
      // model request was issued after the unload.
      await quiet()
      expect(effects.executed).toBe(0)
      expect(harness.eventsOf(sidekickSessionId).filter(event => event.type === 'turn/start').length).toBe(turnsBefore)
      expect(harness.adapter.requests.length).toBe(requestsBefore)

      // The old callback cannot be settled through the unloaded service.
      expect(harness.service.decideApproval('lead-unload', held!.approvalId, held!.observationToken, 'allow-once')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('withdraws an archived domain conservatively when its durable Pause cannot persist', async () => {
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
    const coordinator = harness.service.coordinator
    if (coordinator === null) throw new Error('the production coordinator must be mounted')
    const originalPause = coordinator.pause
    try {
      const lead = await harness.createLead('lead-archive-fail')
      ask(lead, 'delegate the approval probe')
      await until(() => harness.service.pendingApprovals('lead-archive-fail').length === 1, 'held approval')
      const [held] = harness.service.pendingApprovals('lead-archive-fail')
      expect(held).toBeDefined()
      const activation = harness.service.snapshot('lead-archive-fail')!.activations[0]!
      const sidekickSessionId = String(activation.nativeSessionId)

      // Deterministic failure injection at the production seam: the durable
      // Pause transaction reports a persistence failure exactly as an
      // unwritable database does, while every other production path stays real.
      let pauseCalls = 0
      const injectedPause: typeof coordinator.pause = () => {
        pauseCalls += 1
        return {
          persisted: false,
          alreadyPaused: false,
          stopped: false,
          authority: null,
          liveActivations: [],
          failure: 'injected: the durable Pause could not be persisted',
        }
      }
      coordinator.pause = injectedPause

      const requestsBefore = harness.adapter.requests.length
      // The native archive flow dispatches this after the durable archive write.
      await harness.ctx.parallel('workspace/session-stop', { sessionId: lead.session.id as SessionId })

      // The runtime was withdrawn even though the durable latch was not written.
      expect(pauseCalls).toBe(1)
      await until(() => harness.service.pendingApprovals('lead-archive-fail').length === 0, 'held approval settled')
      await until(() => {
        const agent = harness.ctx.get('agents')?.get(sidekickSessionId as SessionId)
        return agent === undefined || agent.status !== 'running'
      }, 'sidekick no longer running')
      await until(() => decidedOf(harness, held!.nativeRequestId).length > 0, 'native approval decision')
      expect(decidedOf(harness, held!.nativeRequestId)[0]!.outcome).toBe('cancelled')
      expect(harness.service.decideApproval('lead-archive-fail', held!.approvalId, held!.observationToken, 'allow-once')).toBe(false)

      // The projection never claims a durable pause or a settled cancellation.
      await until(() => {
        const projection = lastProjection(harness, 'lead-archive-fail')
        return projection !== undefined && Array.isArray(projection.approvals) && projection.approvals.length === 0
      }, 'post-withdrawal projection')
      const projection = lastProjection(harness, 'lead-archive-fail')!
      expect(projection.pauseRequested).toBe(false)
      expect(projection.stopRequested).toBe(false)
      expect(projection.convergence).not.toBe('settled')
      expect(harness.service.diagnostics.some(line => line.includes('injected: the durable Pause could not be persisted'))).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('withdrawn without a durable pause'))).toBe(true)

      // The withdrawal and the native end created no model request and no tool
      // execution, and the Sidekick is not an orphan execution surface.
      await quiet()
      expect(harness.adapter.requests.length).toBe(requestsBefore)
      expect(effects.executed).toBe(0)
      expect(harness.ctx.get('agents')?.get(sidekickSessionId as SessionId)?.status).not.toBe('running')

      // Unarchiving republishes the projection but never resumes execution.
      await harness.ctx.parallel('workspace/session-unarchiving', { sessionId: lead.session.id as SessionId })
      await quiet(300)
      expect(harness.adapter.requests.length).toBe(requestsBefore)
      expect(harness.ctx.get('agents')?.get(sidekickSessionId as SessionId)).toBeUndefined()
      expect(harness.service.snapshot('lead-archive-fail')!.collaboration?.pauseRequested).not.toBe(true)
      expect(harness.service.pendingApprovals('lead-archive-fail')).toHaveLength(0)
    } finally {
      coordinator.pause = originalPause
      await harness.dispose()
    }
  })
})
