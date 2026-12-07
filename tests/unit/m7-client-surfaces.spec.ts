/**
 * Pure Fusion client surfaces (E1).
 *
 * The status wording, connection gating and statistics folding are the parts of
 * the client that must stay honest without a browser: a disconnected view never
 * admits a decision, a stopped domain reads as stopped even while an approval is
 * still listed, missing native counters stay unavailable instead of becoming
 * zero, and cache/rate aggregates are recomputed from raw counters.
 *
 * @module tests/unit/m7-client-surfaces
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { connectionAllowsDecisions } from '../../packages/client/src/connection.ts'
import { cacheHitRatioOf, figuresOf, foldFigures, generationRateOf } from '../../packages/client/src/stats.ts'
import { dotStateOf, statusKeyOf, statusTextOf } from '../../packages/client/src/view.ts'
import { en } from '../../packages/client/src/locales.ts'

/** Build one projection with the fields a status test needs. */
function view(overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId: 'lead-1',
    projectionRevision: 1,
    stateVersion: 1,
    phase: 'idle',
    convergence: 'idle',
    stopRequested: false,
    pauseRequested: false,
    epoch: 1,
    userTaskId: null,
    batchId: null,
    sidekickSessionId: null,
    activationId: null,
    sidekickHistory: [],
    leadActivity: 'idle',
    sidekickActivity: null,
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: ['status'],
    routing: { lead: null, sidekick: null },
    defaultRouting: { lead: null, sidekick: null },
    statsAggregate: null,
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  }
}

/** The resolved translation function of the English dictionary. */
const t = ((key: keyof typeof en) => en[key]) as never

const APPROVAL = {
  approvalId: 'approval-1',
  nativeRequestId: 'request-1',
  activationId: 'activation-1',
  toolName: 'bash',
  role: 'sidekick' as const,
  sessionId: 'sidekick-1',
  batchId: null,
  epoch: 1,
  title: 'approval',
  operationSummary: 'bash | command: true',
  summary: 'model reason',
  observationToken: 'token',
  decidable: true,
  state: 'pending' as const,
  createdAt: '2026-11-30T00:00:00.000Z',
}

describe('M7 client surfaces (E1)', () => {
  it('gates decisions on a live connection generation', () => {
    expect(connectionAllowsDecisions('connected')).toBe(true)
    expect(connectionAllowsDecisions('connecting')).toBe(false)
    expect(connectionAllowsDecisions('disconnected')).toBe(false)
    expect(connectionAllowsDecisions(undefined)).toBe(false)
  })

  it('never lets a stop latch read as an ordinary approval wait', () => {
    expect(statusTextOf(view({ stopRequested: true, convergence: 'settled', approvals: [APPROVAL] }), t)).toBe(en.statusStopped)
    expect(statusTextOf(view({ phase: 'stopped' }), t)).toBe(en.statusStopped)
    expect(statusTextOf(view({ convergence: 'uncertain' }), t)).toBe(en.statusUncertain)
    expect(statusTextOf(view({ phase: 'paused' }), t)).toBe(en.statusPaused)
    expect(statusTextOf(view({ approvals: [APPROVAL] }), t)).toBe(en.statusWaitingApproval)
    expect(statusTextOf(view({ phase: 'sidekick-active', sidekickActivity: 'running' }), t)).toBe(en.statusSidekickActive)
    expect(statusTextOf(view(), t)).toBe(en.statusIdle)
  })

  it('orders stop convergence before settled stop and uncertainty before both', () => {
    expect(statusKeyOf(view({ stopRequested: true, convergence: 'cancel-requested' }))).toBe('statusInterrupting')
    expect(statusKeyOf(view({ stopRequested: true, convergence: 'settled' }))).toBe('statusStopped')
    expect(statusKeyOf(view({ stopRequested: true, convergence: 'uncertain' }))).toBe('statusUncertain')
    expect(statusKeyOf(view({ phase: 'stopping', convergence: 'uncertain' }))).toBe('statusUncertain')
  })

  it('uses observed role activity instead of phase-only activity', () => {
    const handoff = view({ phase: 'handoff-pending', leadActivity: 'running' })
    expect(statusKeyOf(handoff)).toBe('statusHandoffPending')
    expect(dotStateOf(handoff)).toBe('ongoing')
    expect(statusKeyOf(view({ phase: 'sidekick-active', sidekickActivity: 'running', leadActivity: 'running' }))).toBe('statusSidekickActive')
    expect(statusKeyOf(view({ phase: 'lead-active', leadActivity: 'running' }))).toBe('statusLeadActive')
    expect(statusKeyOf(view({ phase: 'sidekick-active', sidekickActivity: 'idle' }))).toBe('statusIdle')
    expect(statusKeyOf(view({ phase: 'lead-active', leadActivity: 'ended' }))).toBe('statusIdle')
  })

  it('distinguishes approval, pending continuation, acceptance and authoritative completion', () => {
    expect(statusKeyOf(view({ approvals: [APPROVAL], sidekickActivity: 'running' }))).toBe('statusWaitingApproval')
    expect(statusKeyOf(view({ userTaskId: 'task-1' }))).toBe('statusTaskPending')
    expect(statusKeyOf(view({
      userTaskId: 'task-1',
      plan: { planId: 'plan-1', revision: 1, accepted: 1, total: 1, tasks: [] },
    }))).toBe('statusWaitingAcceptance')
    expect(statusKeyOf(view({ userTaskCompleted: true }))).toBe('statusTaskCompleted')
    expect(statusTextOf(view({ userTaskId: 'task-1' }), t)).toBe(en.statusTaskPending)
    expect(statusTextOf(view({ userTaskCompleted: true }), t)).toBe(en.statusTaskCompleted)
  })

  it('reports unknown role activity only inside an open task and derives the dot from the same key', () => {
    const unknown = view({ userTaskId: 'task-1', leadActivity: 'unknown' })
    expect(statusKeyOf(unknown)).toBe('statusUnknown')
    expect(dotStateOf(unknown)).toBe('warning')
    expect(dotStateOf(view({ userTaskId: 'task-1', leadActivity: 'running' }))).toBe('ongoing')
    expect(dotStateOf(view({ userTaskCompleted: true }))).toBe('done')
    expect(dotStateOf(view({ userTaskId: 'task-1' }))).toBe('idle')
    expect(statusKeyOf(view({ userTaskId: 'task-1', leadActivity: 'running', sidekickActivity: 'unknown' }))).toBe('statusLeadActive')
  })

  it('keeps missing native counters unavailable instead of zero', () => {
    const empty = figuresOf(null, null, null)
    expect(empty.hasData).toBe(false)
    expect(empty.turns).toBeUndefined()
    expect(cacheHitRatioOf(empty.cacheReadTokens, empty.inputTokens, empty.cacheWriteTokens)).toBeNull()
    expect(generationRateOf(empty.decodeTokens, empty.decodeMs)).toBeNull()

    const figures = figuresOf(
      { turns: 3, steps: 7, decodeTokens: 200, decodeMs: 4000 },
      { totals: { uncachedInputTokens: 100, outputTokens: 50, cacheReadTokens: 300, cacheWriteTokens: 0 } },
      { provider: 'mock', model: 'mock-lead' },
    )
    expect(figures).toMatchObject({ turns: 3, steps: 7, inputTokens: 100, outputTokens: 50, cacheReadTokens: 300, model: 'mock/mock-lead', hasData: true })
  })

  it('weights cache and generation aggregates instead of averaging role ratios', () => {
    const lead = figuresOf(
      { turns: 1, decodeTokens: 100, decodeMs: 1000 },
      { totals: { uncachedInputTokens: 100, outputTokens: 10, cacheReadTokens: 300, cacheWriteTokens: 0 } },
      null,
    )
    const sidekick = figuresOf(
      { turns: 2, decodeTokens: 300, decodeMs: 1000 },
      { totals: { uncachedInputTokens: 900, outputTokens: 20, cacheReadTokens: 100, cacheWriteTokens: 0 } },
      null,
    )
    const overall = foldFigures(lead, sidekick)
    // cache read 400 over (400 + 1000) input tokens: the raw-counter ratio, not
    // the mean of 75% and 10%.
    expect(cacheHitRatioOf(overall.cacheReadTokens, overall.inputTokens, overall.cacheWriteTokens)).toBeCloseTo(400 / 1400, 10)
    // 400 decoded tokens over 2000 ms, not (100/s + 300/s).
    expect(generationRateOf(overall.decodeTokens, overall.decodeMs)).toBeCloseTo(200, 10)
    expect(overall.turns).toBe(3)
  })

  it('folds a role that has no data without inventing counters for it', () => {
    const withData = figuresOf(
      { turns: 2 },
      { totals: { uncachedInputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } },
      null,
    )
    const empty = figuresOf(null, null, null)
    const folded = foldFigures(withData, empty)
    expect(folded.turns).toBe(2)
    expect(folded.inputTokens).toBe(10)
    expect(folded.hasData).toBe(true)
    expect(foldFigures(empty, empty).hasData).toBe(false)
  })
})
