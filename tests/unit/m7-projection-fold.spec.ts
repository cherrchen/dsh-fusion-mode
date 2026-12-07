/**
 * Host projection fold: scope, revision and nested wire validation (E1).
 *
 * The fold is the restart and reconnect authority for the client view. A
 * replayed record that belongs to another Lead, moves backward, reuses a
 * revision with different content, or carries a malformed nested approval must
 * be ignored rather than installed.
 *
 * @module tests/unit/m7-projection-fold
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { emptyProjection, fusionProjectionDefinition } from '../../packages/host/src/projection.ts'

function view(leadSessionId: string, revision: number, overrides: Partial<FusionProjectionView> = {}): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: revision,
    stateVersion: 7,
    phase: 'lead-active',
    convergence: 'settled',
    stopRequested: false,
    pauseRequested: false,
    epoch: 2,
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
    legalActions: ['status', 'stop'],
    routing: { lead: null, sidekick: null },
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function initial(leadSessionId: string): FusionProjectionView {
  return emptyProjection({ id: leadSessionId } as never)
}

function apply(state: FusionProjectionView, data: unknown): FusionProjectionView {
  return fusionProjectionDefinition.apply(state, { type: 'plugin:fusion/projection', data })
}

describe('M7 projection fold (E1)', () => {
  it('accepts a newer revision and rejects a foreign Lead', () => {
    const base = apply(initial('lead-fold'), view('lead-fold', 1))
    expect(base.present).toBe(true)
    expect(base.projectionRevision).toBe(1)
    expect(apply(base, view('lead-other', 2))).toBe(base)
    expect(apply(base, view('lead-fold', 0))).toBe(base)
    const newer = apply(base, view('lead-fold', 2, { stateVersion: 9 }))
    expect(newer.projectionRevision).toBe(2)
    expect(newer.stateVersion).toBe(9)
  })

  it('rejects a same-revision conflict and a regression to not-present', () => {
    const base = apply(initial('lead-fold-conflict'), view('lead-fold-conflict', 2, { stateVersion: 3 }))
    expect(base.stateVersion).toBe(3)
    const conflict = apply(base, view('lead-fold-conflict', 2, { stateVersion: 4 }))
    expect(conflict).toBe(base)
    const absent = apply(base, view('lead-fold-conflict', 3, { present: false }))
    expect(absent).toBe(base)
  })

  it('reads a legacy wire-v2 record without the Sidekick history as an empty history', () => {
    const legacy: Record<string, unknown> = { ...view('lead-fold-legacy', 4) }
    delete legacy.sidekickHistory
    const folded = apply(initial('lead-fold-legacy'), legacy)
    expect(folded.projectionRevision).toBe(4)
    expect(folded.sidekickHistory).toEqual([])
    // A present but malformed history is refused as a whole value.
    const malformed = apply(folded, view('lead-fold-legacy', 5, {
      sidekickHistory: [{ sessionId: 'sk-1', batchId: null, state: 'bogus', boundAt: 'x', endedAt: null } as never],
    }))
    expect(malformed).toBe(folded)
  })

  it('reads a replayed statistics aggregate without the completeness flag as incomplete', () => {
    const base = apply(initial('lead-fold-stats'), view('lead-fold-stats', 1))
    const aggregate = {
      sessions: 1,
      counted: 1,
      sessionStats: true,
      tokensComplete: true,
      totals: {
        turns: 1, steps: 1, inputTokens: 1, outputTokens: 1,
        cacheReadTokens: 1, cacheWriteTokens: 1, decodeTokens: 1, decodeMs: 1,
      },
      models: [],
    }
    const folded = apply(base, view('lead-fold-stats', 2, { statsAggregate: aggregate } as never))
    expect(folded.projectionRevision).toBe(2)
    expect(folded.statsAggregate!.statsComplete).toBe(false)
    const complete = apply(base, view('lead-fold-stats', 3, {
      statsAggregate: { ...aggregate, statsComplete: true },
    } as never))
    expect(complete.statsAggregate!.statsComplete).toBe(true)
    // A malformed value is refused as a whole.
    expect(apply(complete, view('lead-fold-stats', 4, {
      statsAggregate: { ...aggregate, statsComplete: 'yes' },
    } as never))).toBe(complete)
  })

  it('reads legacy wire-v2 records without task decision facts', () => {
    const legacy: Record<string, unknown> = { ...view('lead-fold-legacy-decision', 1) }
    const folded = apply(initial('lead-fold-legacy-decision'), legacy)
    expect(folded.projectionRevision).toBe(1)
    expect(folded.taskDecision).toBeUndefined()
  })

  it('accepts bounded task decision facts including the admitted head case', () => {
    const base = apply(initial('lead-fold-decision'), view('lead-fold-decision', 1))
    const waiting = apply(base, view('lead-fold-decision', 2, {
      stopRequested: true,
      phase: 'stopped',
      taskDecision: { status: 'awaiting', admittedOccurrenceIds: ['new-1', 'new-2'], blockingOccurrenceId: 'old-1' },
    }))
    expect(waiting.taskDecision).toEqual({ status: 'awaiting', admittedOccurrenceIds: ['new-1', 'new-2'], blockingOccurrenceId: 'old-1' })
    const admittedHead = apply(waiting, view('lead-fold-decision', 3, {
      taskDecision: { status: 'awaiting', admittedOccurrenceIds: ['new-1'], blockingOccurrenceId: null },
    }))
    expect(admittedHead.taskDecision?.blockingOccurrenceId).toBeNull()
    const selected = apply(admittedHead, view('lead-fold-decision', 4, {
      stopRequested: false,
      phase: 'lead-active',
      taskDecision: { status: 'selected', admittedOccurrenceIds: ['new-1'], blockingOccurrenceId: null },
    }))
    expect(selected.taskDecision?.status).toBe('selected')
  })

  it('rejects malformed and contradictory task decision facts', () => {
    const base = apply(initial('lead-fold-decision-guard'), view('lead-fold-decision-guard', 1))
    const invalid: unknown[] = [
      null,
      {},
      { status: 'running', admittedOccurrenceIds: [], blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: 'new-1', blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: [1], blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: [''], blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: ['new-1', 'new-1'], blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: [], blockingOccurrenceId: '' },
      { status: 'awaiting', admittedOccurrenceIds: [], blockingOccurrenceId: 'x'.repeat(257) },
      { status: 'awaiting', admittedOccurrenceIds: [], blockingOccurrenceId: 1 },
      { status: 'awaiting', admittedOccurrenceIds: ['x'.repeat(257)], blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: Array.from({ length: 33 }, (_, index) => `new-${index}`), blockingOccurrenceId: null },
      { status: 'awaiting', admittedOccurrenceIds: ['old-1'], blockingOccurrenceId: 'old-1' },
    ]
    for (const taskDecision of invalid) {
      expect(apply(base, view('lead-fold-decision-guard', 2, { taskDecision } as never))).toBe(base)
    }
  })

  it('rejects malformed nested approvals and recovery values', () => {
    const base = apply(initial('lead-fold-nested'), view('lead-fold-nested', 1))
    const malformedApproval = view('lead-fold-nested', 2, {
      approvals: [{
        approvalId: 'approval-1',
        nativeRequestId: 'request-1',
        activationId: null,
        toolName: 'bash',
        role: 'sidekick',
        sessionId: 'sk-1',
        batchId: null,
        epoch: 1,
        title: 'approval',
        operationSummary: 'bash | command: true',
        summary: 'probe',
        observationToken: 'token',
        decidable: true,
        state: 'bogus',
        createdAt: '2026-01-01T00:00:00.000Z',
      }],
    })
    expect(apply(base, malformedApproval).projectionRevision).toBe(1)
    const duplicateApprovals = view('lead-fold-nested', 2, {
      approvals: [
        { ...malformedApproval.approvals[0]!, state: 'pending', observationToken: null, decidable: false },
        { ...malformedApproval.approvals[0]!, state: 'pending', observationToken: null, decidable: false },
      ],
    })
    expect(apply(base, duplicateApprovals)).toBe(base)
    const malformedRecovery = view('lead-fold-nested', 2, {
      recovery: { caseId: 'case', stateVersion: -1 } as never,
    })
    expect(apply(base, malformedRecovery)).toBe(base)
  })

  it('keeps legacy completion absence and rejects malformed or active-task completion facts', () => {
    const base = apply(initial('lead-fold-completion'), view('lead-fold-completion', 1))
    expect(base.userTaskCompleted).toBeUndefined()
    const completed = apply(base, view('lead-fold-completion', 2, { userTaskCompleted: true }))
    expect(completed.userTaskCompleted).toBe(true)
    for (const userTaskCompleted of [false, 'yes', 1]) {
      expect(apply(base, view('lead-fold-completion', 3, { userTaskCompleted } as never))).toBe(base)
    }
    expect(apply(base, view('lead-fold-completion', 3, {
      userTaskId: 'task-active', userTaskCompleted: true,
    } as never))).toBe(base)
  })
})
