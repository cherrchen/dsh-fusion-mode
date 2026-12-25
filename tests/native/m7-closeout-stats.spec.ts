/**
 * M7 Final Closeout FC-03: the Host statistics fold is fenced by its real scope
 * (E2, deterministic).
 *
 * The fold reads durable native projection rows asynchronously, so the scope it
 * started with may change while it waits. This suite controls that read with
 * explicit deferred promises (no sleep stands in for a race) and proves the Host
 * commits nothing for a superseded scope: a retained-scope fold that resolves
 * after the Sidekick resumed and settled again never overwrites the newer
 * aggregate, a pending fold publishes no stale value, and a disposed plugin
 * publishes nothing at all.
 *
 * @module tests/native/m7-closeout-stats
 */

import { describe, expect, it, vi } from 'vitest'
import type { FusionHarness } from './support/fusion-harness.ts'
import { ask, assembledText, holdingProbeTool, mountFusionHarness, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'closeout statistics fixture' })
}

/** Build one delegation program. */
const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the statistics race batch' })"

/** Build one complete-handoff program. */
const COMPLETE = "return await tools.collab_handoff({ kind: 'complete', message: 'statistics race batch finished' })"

/** Read the batch id a Fusion delivery carried. */
function batchIdOf(request: unknown): string {
  const matches = [...assembledText(request as never).matchAll(/Batch: (\S+)/g)]
  const last = matches.at(-1)
  if (last === undefined) throw new Error('the delivery carried no batch id')
  return last[1]!
}

/** One durable-scope read the test settles explicitly. */
interface HeldRead {
  /** Native Session ids the fold asked about. */
  readonly ids: readonly string[]
  /** Resolve the read with one record per requested id. */
  settle(): void
}

/** Controllable durable statistics services for one mounted harness. */
interface FakeDurableScope {
  readonly reads: HeldRead[]
  /** Projection values the next cache read returns, in call order. */
  readonly cacheValues: unknown[]
}

/**
 * Replace the native durable statistics read with a controlled one.
 *
 * The production fold reads Session summaries through `sessionQuery` and the
 * persisted projection states through `sessionData.getStatesFromCache`;
 * providing the query service and spying on the data read lets a test hold a
 * fold at its exact await and settle it in any order.
 */
function installFakeDurableScope(harness: FusionHarness): FakeDurableScope {
  const reads: HeldRead[] = []
  const cacheValues: unknown[] = []
  harness.ctx.provide('sessionQuery' as never, {
    filterSessions: (filters: readonly { readonly values?: readonly string[] }[]) => {
      const deferred = Promise.withResolvers<readonly unknown[]>()
      const ids = [...filters[0]?.values ?? []]
      reads.push({
        ids,
        settle: () => { deferred.resolve(ids.map(id => ({ header: { id } }))) },
      })
      return deferred.promise
    },
  } as never)
  vi.spyOn(harness.ctx.sessionData, 'getStatesFromCache').mockImplementation(
    () => ({ states: cacheValues.shift() } as never),
  )
  return { reads, cacheValues }
}

/** One readable native projection value block for the fake cache. */
function readableValues(model: string, turns: number, timed = false): Record<string, unknown> {
  return {
    sessionStats: {
      turns,
      steps: turns,
      decodeTokens: turns * 10,
      decodeMs: turns * 100,
      ...(timed ? { llmMs: 70, toolMs: 14, ttftMs: 25, ttftSteps: 2 } : {}),
    },
    // The real rc.5 durable projection wire is the flattened totals object
    // (`wire: state => state.totals`), not the nested projection state. A fixture
    // with the nested wrapper made the fold look correct while the shipped wire
    // was unreadable.
    tokenUsage: {
      uncachedInputTokens: turns * 5,
      outputTokens: turns,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    modelSelection: { lastUsed: { provider: 'mock', model }, next: null },
  }
}

describe('FC-03 Host statistics scope fencing (E2)', () => {
  it('never commits a superseded scope, however late it resolves', async () => {
    const firstHold = holdingProbeTool('fixture_hold_one')
    const secondHold = holdingProbeTool('fixture_hold_two')
    const leadReturn = ((request: unknown): ReturnType<typeof runCode> => {
      const batchId = batchIdOf(request)
      return runCode("return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'continue after the direction' })", 'call-return')
    }) as unknown as ScriptStep
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode('return await tools.fixture_hold_one({})', 'call-hold-one'),
        runCode("return await tools.collab_handoff({ kind: 'escalate', message: 'need the next direction' })", 'call-escalate'),
        textResponse('lead waits'),
        leadReturn,
        runCode('return await tools.fixture_hold_two({})', 'call-hold-two'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('lead reviews'),
      ],
      fixtureTools: [firstHold.tool, secondHold.tool],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-closeout-stats-race')
      const leadId = 'lead-closeout-stats-race'
      const fake = installFakeDurableScope(harness)
      // The initial empty fold must be committed before the race starts.
      await until(() => harness.service.projectionOf(leadId)?.statsAggregate?.sessions === 0, 'the initial empty aggregate', 30_000)
      expect(harness.service.projectionOf(leadId)?.sidekickIdentityCount).toBe(0)

      ask(lead, 'delegate the statistics race batch')
      await firstHold.started
      const sidekickSessionId = String(harness.service.snapshot(leadId)!.activations[0]!.nativeSessionId)
      firstHold.release()
      await until(() => fake.reads.length === 1, 'the retained-scope fold', 30_000)
      expect(fake.reads[0]!.ids).toEqual([sidekickSessionId])
      // A new aggregate is being folded: the Host publishes no stale value, so
      // the client reports partial coverage instead of mixing two scopes.
      await until(() => harness.service.projectionOf(leadId)?.statsAggregate === null, 'the pending aggregate', 30_000)
      expect(harness.service.projectionOf(leadId)?.sidekickIdentityCount).toBe(1)

      await until(() => harness.service.snapshot(leadId)!.handoffs.some(handoff => handoff.kind === 'escalate' && handoff.phase === 'delivered'),
        'the escalation delivered', 30_000)
      await until(() => lead.status === 'idle', 'the Lead report settles', 30_000)

      // The Lead resumes the same Sidekick Session; it is live again with the
      // old retained-scope fold still in flight. The live scope is folded
      // independently and never inherits the pending retained-scope value.
      ask(lead, 'continue the same batch')
      await secondHold.started
      await until(() => harness.service.projectionOf(leadId)?.statsAggregate?.sessions === 0, 'the live-scope aggregate', 30_000)
      expect(harness.service.projectionOf(leadId)?.sidekickIdentityCount).toBe(1)
      expect(fake.reads).toHaveLength(1)

      // The resumed Sidekick settles again, so the current scope is retained
      // once more: the pending old fold has the same signature but an older
      // generation and must still be discarded.
      secondHold.release()
      await until(() => fake.reads.length === 2, 'the settled-scope fold', 30_000)
      // Let the newer fold resolve first.
      fake.cacheValues.push(readableValues('new-model', 7, true))
      fake.reads[1]!.settle()
      await until(() => harness.service.projectionOf(leadId)?.statsAggregate?.totals.turns === 7, 'the newer aggregate commits', 30_000)
      // The superseded fold resolves last with different figures. Without the
      // generation fence it would overwrite the newer aggregate.
      fake.cacheValues.push(readableValues('old-model', 99))
      fake.reads[0]!.settle()
      await new Promise(resolve => setTimeout(resolve, 50))
      const settled = harness.service.projectionOf(leadId)!.statsAggregate!
      expect(settled.sessions).toBe(1)
      expect(settled.counted).toBe(1)
      expect(settled.totals.turns).toBe(7)
      expect(settled.totals.llmMs).toBe(70)
      expect(settled.totals.toolMs).toBe(14)
      expect(settled.totals.ttftMs).toBe(25)
      expect(settled.totals.ttftSteps).toBe(2)
      expect(settled.timingCoverage).toEqual({ llmMs: 1, toolMs: 1, ttft: 1 })
      expect(harness.service.projectionOf(leadId)?.sidekickIdentityCount).toBe(1)
      expect(settled.models).toEqual(['mock/new-model'])
      expect(settled.statsComplete).toBe(true)
      expect(settled.tokensComplete).toBe(true)
    } finally {
      firstHold.release()
      secondHold.release()
      await harness.dispose()
    }
  })

  it('publishes no aggregate when the fold resolves after disposal', async () => {
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(COMPLETE, 'call-complete'),
        textResponse('lead reviews'),
      ],
      sidekickPreset: null,
    })
    const fake = installFakeDurableScope(harness)
    const lead = await harness.createLead('lead-closeout-stats-dispose')
    const leadId = 'lead-closeout-stats-dispose'
    ask(lead, 'delegate the disposal batch')
    await until(() => fake.reads.length === 1, 'the retained-scope fold', 30_000)
    const projectionsBefore = harness.eventsOf(leadId).filter(event => event.type === 'plugin:fusion/projection').length
    await harness.dispose()
    // The late read settles after the plugin fiber is gone; the fold must drop
    // it instead of appending to a Session that no longer runs.
    fake.reads[0]!.settle()
    await new Promise(resolve => setTimeout(resolve, 50))
    const projectionsAfter = harness.eventsOf(leadId).filter(event => event.type === 'plugin:fusion/projection').length
    expect(projectionsAfter).toBe(projectionsBefore)
    expect(harness.service.projectionOf(leadId)).toBeNull()
  })
})
