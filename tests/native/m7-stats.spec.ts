/**
 * M7 GAP-07 native statistics Probe (E2).
 *
 * The test reads the shipped `sessionStats` and `tokenUsage` projections of the
 * Lead and its historical Sidekick. It proves the raw cumulative fields are
 * available per Native Session, that a naive sum and a cache ratio use the
 * original numerator/denominator, and that two Lead domains never accumulate
 * into each other.
 *
 * @module tests/native/m7-stats
 */

import { describe, expect, it } from 'vitest'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import * as SessionStats from '@deepseek-ai/dsh-session-stats'
import { assembledText, mountFusionHarness, ask, until } from './support/fusion-harness.ts'

/** One text completion with provider-reported cache traffic. */
function cachedTextResponse(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 4, cacheReadTokens: 30, cacheWriteTokens: 2 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** One tool call completion with provider-reported cache traffic. */
function cachedToolResponse(id: string, name: string, args: unknown): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: id as never, name, arguments: JSON.stringify(args) } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 4, cacheReadTokens: 30, cacheWriteTokens: 2 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

/** One token-usage projection as the native meter publishes it. */
interface Usage {
  readonly totals: { uncachedInputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }
}

/** Read one projection value of one live Session through the native registry. */
function projectionOf(ctx: never, session: never, key: string): unknown {
  return (ctx as unknown as { sessionProjections: { stateOf(session: unknown, key: string): unknown } })
    .sessionProjections.stateOf(session, key)
}

describe('M7-GAP07 statistics aggregation (E2)', () => {
  it('exposes per-Session cumulative statistics and keeps two domains independent', async () => {
    const harness = await mountFusionHarness({
      script: [
        cachedToolResponse('call-delegate', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'collect statistics' })",
          description: 'delegate',
        }),
        cachedToolResponse('call-complete', 'run_code', {
          code: "return await tools.collab_handoff({ kind: 'complete', message: 'statistics collected' })",
          description: 'complete',
        }),
        cachedTextResponse('lead statistics'),
        cachedTextResponse('second domain statistics'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      await harness.ctx.plugin(SessionStats, {})
      await harness.ctx.plugin(TokenMeter, {})
      const first = await harness.createLead('lead-stats-one')
      ask(first, 'run the first statistics task')
      await until(() => harness.service.snapshot('lead-stats-one')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'first completion delivered', 30_000)
      await until(() => first.status === 'idle', 'first Lead idle', 30_000)
      await new Promise(resolve => setTimeout(resolve, 50))
      const firstStats = projectionOf(harness.ctx as never, first.session as never, 'sessionStats') as { turns: number; steps: number }
      const firstUsage = projectionOf(harness.ctx as never, first.session as never, 'tokenUsage') as Usage
      // The Lead consumed two scripted responses, each reporting the exact
      // buckets below; cumulative counters must equal the sum, not a threshold.
      expect(firstStats).toMatchObject({ turns: 2, steps: 2 })
      expect(firstUsage.totals).toEqual({
        uncachedInputTokens: 20, outputTokens: 8, cacheReadTokens: 60, cacheWriteTokens: 4,
      })
      // The ratio is recomputed from independent literals, then compared with
      // the projection-derived buckets.
      const expectedCacheRate = 60 / (60 + 20)
      const cacheRate = firstUsage.totals.cacheReadTokens
        / (firstUsage.totals.cacheReadTokens + firstUsage.totals.uncachedInputTokens)
      expect(cacheRate).toBe(expectedCacheRate)
      expect(expectedCacheRate).toBe(0.75)

      // The Sidekick's own Session keeps its own cumulative figures.
      const sidekickSessionId = String(harness.service.snapshot('lead-stats-one')!.activations[0]!.nativeSessionId)
      const resumed = await harness.ctx.agents.resume({ resumeSessionId: sidekickSessionId as never })
      let sideStats: { turns: number } | null = null
      let sideUsage: Usage | null = null
      try {
        sideStats = projectionOf(harness.ctx as never, resumed.agent.session as never, 'sessionStats') as { turns: number }
        sideUsage = projectionOf(harness.ctx as never, resumed.agent.session as never, 'tokenUsage') as Usage
      } finally {
        await resumed.dispose()
      }
      expect(sideStats).toMatchObject({ turns: 1, steps: 1 })
      expect(sideUsage?.totals).toEqual({
        uncachedInputTokens: 10, outputTokens: 4, cacheReadTokens: 30, cacheWriteTokens: 2,
      })
      // Two scripted responses total 90 cache-read tokens across the domain; the
      // literal sum stays independent of the projection under test.
      const aggregateTokens = 60 + 30
      expect(aggregateTokens).toBe(firstUsage.totals.cacheReadTokens + sideUsage!.totals.cacheReadTokens)
      expect(aggregateTokens).toBe(90)

      // A second Lead starts from zero and never accumulates the first domain.
      const second = await harness.createLead('lead-stats-two')
      const emptyUsage = projectionOf(harness.ctx as never, second.session as never, 'tokenUsage') as Usage
      expect(emptyUsage.totals.uncachedInputTokens).toBe(0)
      ask(second, 'run the second statistics task')
      await until(() => projectionOf(harness.ctx as never, second.session as never, 'sessionStats') !== undefined, 'second stats', 10_000)
      await until(() => second.status === 'idle', 'second Lead idle', 30_000)
      const secondStats = projectionOf(harness.ctx as never, second.session as never, 'sessionStats') as { turns: number; steps: number }
      expect(secondStats).toMatchObject({ turns: 1, steps: 1 })
      const secondUsage = projectionOf(harness.ctx as never, second.session as never, 'tokenUsage') as Usage
      expect(secondUsage.totals).toEqual({
        uncachedInputTokens: 10, outputTokens: 4, cacheReadTokens: 30, cacheWriteTokens: 2,
      })
      // The first domain's figures did not move with the second Lead's work.
      const firstUsageAfter = projectionOf(harness.ctx as never, first.session as never, 'tokenUsage') as Usage
      expect(firstUsageAfter.totals.uncachedInputTokens).toBe(firstUsage.totals.uncachedInputTokens)
      expect(assembledText(harness.adapter.requests.at(-1)!)).not.toContain('lead-stats-one')
    } finally {
      await harness.dispose()
    }
  })
})
