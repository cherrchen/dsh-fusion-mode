/**
 * M8-E direct tests of the extracted behavior-preserving coordinator helpers.
 *
 * Each helper is a pure extraction of one previously inline expression; these
 * tests exercise every arm, including the crafted/null states the public command
 * surface cannot produce. The coordinator call sites keep the identical logic.
 *
 * @module tests/unit/m8e-coordinator-helpers.spec
 */

import { describe, expect, it } from 'vitest'
import {
  brandAs,
  type PlanTaskRecord,
  type ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import {
  batchObjectiveOf,
  communicationPageCursor,
  forcedHandoffSummary,
  leadTaskContentProof,
  recordWithdrawnActivationIfLive,
  toolEvidencePageCursor,
} from '../../packages/host/src/coordinator.ts'
import { decodeCursor } from '../../packages/host/src/domain/cursor.ts'
import { referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import type { ForcedFallbackFacts } from '../../packages/host/src/coordinator-types.ts'

const SCOPE = referenceScopeOf('lead')

describe('recordWithdrawnActivationIfLive', () => {
  it('cancels and records a live activation', () => {
    const cancelled: string[] = []
    const live: { activationId: string; sessionId: string }[] = []
    recordWithdrawnActivationIfLive(
      true,
      {
        activationId: brandAs<'ActivationId'>('act-1'),
        nativeSessionId: brandAs<'NativeSessionId'>('sk-1'),
      } as never,
      live as never,
      activationId => cancelled.push(String(activationId)),
    )
    expect(cancelled).toEqual(['act-1'])
    expect(live).toEqual([{ activationId: 'act-1', sessionId: 'sk-1' }])
  })

  it('writes nothing for a non-live generation', () => {
    const cancelled: string[] = []
    const live: unknown[] = []
    recordWithdrawnActivationIfLive(false, undefined, live as never, activationId => cancelled.push(String(activationId)))
    expect(cancelled).toEqual([])
    expect(live).toEqual([])
  })
})

describe('batchObjectiveOf', () => {
  it('reads the plan objective when the request omits or blanks it', () => {
    expect(batchObjectiveOf({}, { objective: 'plan objective' })).toBe('plan objective')
    expect(batchObjectiveOf({ objective: '   ' }, { objective: 'plan objective' })).toBe('plan objective')
  })

  it('reads the explicit trimmed objective when present', () => {
    expect(batchObjectiveOf({ objective: '  explicit  ' }, { objective: 'plan objective' })).toBe('explicit')
  })

  it('falls back to the plan when a later read observes no objective', () => {
    let reads = 0
    const input = {
      get objective(): string | undefined {
        reads += 1
        return reads === 1 ? 'explicit' : undefined
      },
    }
    expect(batchObjectiveOf(input, { objective: 'plan objective' })).toBe('plan objective')
    expect(reads).toBe(2)
  })
})

describe('forcedHandoffSummary', () => {
  it('uses every default when no fallback facts exist', () => {
    const summary = forcedHandoffSummary(undefined, 'abnormal')
    expect(summary).toMatchObject({ reason: null, fault: 'abnormal-end' })
    expect(JSON.parse(summary.triggerJson)).toEqual({ stopReason: 'abnormal', errorSignature: '', evidenceRefs: [] })
  })

  it('carries the classified fault and its objective facts', () => {
    const fallback: ForcedFallbackFacts = { fault: 'rate-limit', errorSignature: '429', evidenceRefs: ['ev-1'] }
    const summary = forcedHandoffSummary(fallback, 'limited')
    expect(summary).toMatchObject({ reason: 'rate-limit', fault: 'rate-limit' })
    expect(JSON.parse(summary.triggerJson)).toEqual({ stopReason: 'limited', errorSignature: '429', evidenceRefs: ['ev-1'] })
  })

  it('falls back when a crafted fallback object omits its fields', () => {
    const crafted = {} as unknown as ForcedFallbackFacts
    const summary = forcedHandoffSummary(crafted, 'abnormal')
    expect(summary).toMatchObject({ reason: null, fault: 'abnormal-end' })
    expect(JSON.parse(summary.triggerJson)).toEqual({ stopReason: 'abnormal', errorSignature: '', evidenceRefs: [] })
  })
})

describe('page cursor helpers', () => {
  it('returns no cursor when nothing was kept', () => {
    expect(communicationPageCursor(SCOPE, 'filter', 'communication-seq', [])).toBeNull()
  })

  it('encodes the last kept communication position, not the first', () => {
    const cursor = communicationPageCursor(SCOPE, 'filter', 'communication-seq', [{ seq: 1 }, { seq: 2 }])
    expect(decodeCursor(cursor!)).toMatchObject({
      scopeTag: SCOPE.scopeTag,
      filter: 'filter',
      order: 'communication-seq',
      position: { primary: 2, secondary: '' },
    })
  })

  it('returns no evidence cursor when nothing was kept', () => {
    const rows = [evidenceOf()]
    expect(toolEvidencePageCursor(SCOPE, 'filter', 'evidence-occurrence', rows, [])).toBeNull()
  })

  it('encodes the last kept evidence position, not the first', () => {
    const rows = [evidenceOf(), evidenceOf({ evidenceId: 'ev-2', occurrenceSeq: 9 })]
    const cursor = toolEvidencePageCursor(SCOPE, 'filter', 'evidence-occurrence', rows, rows)
    expect(decodeCursor(cursor!)).toMatchObject({ position: { primary: 9, secondary: 'ev-2' } })
  })

  function evidenceOf(overrides: Partial<ToolEvidenceRecord> = {}): ToolEvidenceRecord {
    return {
      leadSessionId: brandAs<'LeadSessionId'>('lead'), evidenceId: 'ev-1', nativeSessionId: brandAs<'NativeSessionId'>('lead'),
      nativeCallId: 'call-1', rootCallId: null, parentCallId: null, subCallId: null, callEventSeq: 1,
      resultEventSeq: 2, occurrenceSeq: 3, toolName: 'fixture', category: 'work', argumentsJson: '{}',
      resultJson: '"ok"', errorText: null, resultStatus: 'success', completeness: 'full', contentHash: null,
      bytes: 2, sourceRole: 'lead', userTaskId: null, batchId: null, activationId: null, originKnown: true,
      causalVerified: true, observedPlanRevision: 1, createdAt: 'now', updatedAt: 'now',
      ...overrides,
    }
  }
})

describe('leadTaskContentProof', () => {
  function taskOf(generation: number | null | undefined): PlanTaskRecord {
    return {
      leadSessionId: brandAs<'LeadSessionId'>('lead'), planTaskId: brandAs<'PlanTaskId'>('T1'), planId: 'plan-1',
      userTaskId: brandAs<'UserTaskId'>('ut-1'), title: 'work', description: 'work', assignee: 'lead',
      dependsOn: [], criteria: [], status: 'implemented', revision: 1, contentRevision: generation,
      position: 0, supersededBy: null, updatedAt: 'now',
    }
  }

  it('projects the exact content generation proof', () => {
    expect(leadTaskContentProof(taskOf(4), 'T1')).toEqual([{ taskId: 'T1', contentRevision: 4 }])
  })

  it('returns null for a legacy row without a generation', () => {
    expect(leadTaskContentProof(taskOf(null), 'T1')).toBeNull()
    expect(leadTaskContentProof(taskOf(undefined), 'T1')).toBeNull()
  })
})
