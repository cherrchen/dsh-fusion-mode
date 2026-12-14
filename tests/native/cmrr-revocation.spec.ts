/**
 * CMRR AUTH-04 run-time revocation after a failed durable transition (E2).
 *
 * When a durable Stop/Pause cannot be written, SQLite still describes a domain
 * that may execute. The process must then withdraw the domain's run-time
 * execution authority instead of trusting the stale rows: a tool call of the
 * withdrawn generation is refused, an approval of it is never held, and
 * restoring the database does not silently restore the old eligibility.
 *
 * @module tests/native/cmrr-revocation
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, mountFusionHarness, nativeProbeTool, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** A fixture tool whose body stays in flight until the test releases it. */
interface Gate {
  readonly tool: ToolDefinition
  readonly started: Promise<void>
  readonly calls: number
  release(): void
}

/**
 * Build a gating probe that ignores its abort signal on purpose.
 *
 * The gate models work already admitted before the withdrawal: the process must
 * still refuse the *next* admitted operation of that generation, so the fixture
 * cannot rely on the native cancellation to stop it.
 * @returns the gating probe.
 */
function gatedProbeTool(): Gate {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const state = { calls: 0 }
  const tool = defineTool({
    name: 'fixture_gated_probe',
    description: 'Stays in flight until the test releases it and ignores cancellation.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      state.calls += 1
      started.resolve()
      await release.promise
      return 'released'
    },
  })
  return {
    tool,
    started: started.promise,
    get calls() { return state.calls },
    release: () => { release.resolve() },
  }
}

/** Program that runs the gated probe and then attempts a second, ordinary tool. */
const GATED_PROGRAM = [
  "const first = await tools.fixture_gated_probe({})",
  'let second',
  "try { second = await tools.fixture_native_probe({ value: 'AFTER-REVOCATION' }) }",
  'catch (error) { second = String(error && error.message) }',
  'return { first, second }',
].join('\n')

/**
 * The service's own admission decision for one tool of `agent`.
 * @param service - mounted host service.
 * @param agent - native caller.
 * @param toolName - tool about to run.
 * @returns the refusal reason, or undefined.
 */
function serviceDenial(service: unknown, agent: Agent, toolName: string): string | undefined {
  const seam = service as { executionDenial(candidate: Agent, name?: string): string | undefined }
  return seam.executionDenial.call(service, agent, toolName)
}

/** Read the durable collaboration phase straight from SQLite. */
async function durablePhase(path: string): Promise<string | undefined> {
  const { DatabaseSync } = await import('node:sqlite')
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    const row = database.prepare('SELECT phase FROM collaborations LIMIT 1').get() as { readonly phase?: string } | undefined
    return row?.phase
  } finally {
    database.close()
  }
}

describe('CMRR AUTH-04 — a failed durable Pause withdraws run-time execution authority (E2)', () => {
  it('refuses the next tool of the withdrawn generation and never restores it', async () => {
    const probe = { calls: [] as unknown[] }
    const gate = gatedProbeTool()
    const harness: FusionHarness = await mountFusionHarness({
      script: [
        toolCallResponse('call-gated', 'run_code', { code: GATED_PROGRAM, description: 'gated program' }),
        textResponse('turn settled'),
      ],
      fixtureTools: [gate.tool, nativeProbeTool(probe)],
    })
    const coordinator = harness.service.coordinator
    if (coordinator === null) throw new Error('the production coordinator must be mounted')
    const originalPause = coordinator.pause
    try {
      const lead = await harness.createLead('lead-revoked')
      ask(lead, 'run the gated program')
      await gate.started
      // Deterministic durability failure at the production seam.
      coordinator.pause = () => ({
        persisted: false,
        alreadyPaused: false,
        stopped: false,
        authority: null,
        liveActivations: [],
        failure: 'injected: the durable Pause could not be persisted',
      })
      const paused = harness.service.pause('lead-revoked', 'user pause')
      expect(paused.persisted).toBe(false)
      expect(harness.service.diagnostics.some(line => line.includes('withdrew the execution authority'))).toBe(true)
      // Direct oracle: the service's own admission predicate refuses the
      // withdrawn generation now, before any native cancellation can mask it.
      // Removing the runtime revocation makes this undefined and lets a fresh
      // program reach its tool body.
      expect(serviceDenial(harness.service, lead, 'run_code')).toBe(
        'an unknown native effect could not be persisted for this collaboration domain; it is frozen until the host is restarted',
      )
      // The durable row still says the domain is executable: the withdrawal is
      // process-local, honest and never written as a latch.
      expect(await durablePhase(harness.databasePath)).not.toBe('paused')

      gate.release()
      await until(() => lead.status === 'idle', 'the gated turn settled')
      // The first, already-admitted call completed; the next admitted operation of
      // the withdrawn generation never reached its tool body.
      expect(gate.calls).toBe(1)
      expect(probe.calls).toHaveLength(0)

      // The same predicate still refuses after the turn settled, so native turn
      // cancellation cannot be what kept the second program out.
      expect(serviceDenial(harness.service, lead, 'run_code')).toBe(
        'an unknown native effect could not be persisted for this collaboration domain; it is frozen until the host is restarted',
      )

      // Restoring the database does not restore the old eligibility.
      coordinator.pause = originalPause
      const second = toolCallResponse('call-after', 'run_code', {
        code: "return await tools.fixture_native_probe({ value: 'AFTER' })",
        description: 'program after the database recovered',
      })
      harness.adapter.append(second)
      harness.adapter.append(textResponse('settled again'))
      ask(lead, 'run the probe again')
      await until(() => lead.status === 'idle', 'the follow-up turn settled')
      expect(probe.calls).toHaveLength(0)
      // The durable authority was never rewritten as a pause.
      expect(harness.service.snapshot('lead-revoked')!.collaboration?.pauseRequested).toBe(false)
    } finally {
      coordinator.pause = originalPause
      gate.release()
      await harness.dispose()
    }
  })

  it('keeps an ordinary Agent and another Fusion domain fully executable', async () => {
    const probe = { calls: [] as unknown[] }
    // Every turn is one tool-call request followed by one text request; the
    // producer keeps that shape regardless of which Agent is asking.
    let requests = 0
    const generator = () => {
      requests += 1
      return requests % 2 === 1
        ? toolCallResponse('call-probe-' + String(requests), 'run_code', { code: "return await tools.fixture_native_probe({ value: 'PROBE' })", description: 'probe' })
        : textResponse('turn settled')
    }
    const harness: FusionHarness = await mountFusionHarness({
      script: Array.from({ length: 12 }, () => generator),
      fixtureTools: [nativeProbeTool(probe)],
    })
    const coordinator = harness.service.coordinator
    if (coordinator === null) throw new Error('the production coordinator must be mounted')
    const originalStop = coordinator.stop
    try {
      const leadA = await harness.createLead('revoke-domain-a')
      ask(leadA, 'run the probe')
      await until(() => probe.calls.length === 1 && leadA.status === 'idle', 'lead A probe')
      coordinator.stop = () => ({ persisted: false, alreadyStopped: false, authority: null, liveActivations: [], failure: 'injected: the durable Stop could not be persisted' })
      const stop = harness.service.stop('revoke-domain-a', 'user stop')
      expect(stop.persisted).toBe(false)
      expect(harness.service.diagnostics.some(line => line.includes('withdrew the execution authority'))).toBe(true)

      // An ordinary Session keeps the native path.
      const ordinary = await harness.createOrdinary('revoke-ordinary')
      ask(ordinary, 'run the probe')
      await until(() => probe.calls.length === 2 && ordinary.status === 'idle', 'ordinary probe')
      // A second Fusion domain is untouched by the first domain's withdrawal.
      const leadB = await harness.createLead('revoke-domain-b')
      ask(leadB, 'run the probe')
      await until(() => probe.calls.length === 3 && leadB.status === 'idle', 'lead B probe')
    } finally {
      coordinator.stop = originalStop
      await harness.dispose()
    }
  })
})
