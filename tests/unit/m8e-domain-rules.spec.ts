/**
 * Pure domain-rule oracles.
 *
 * Every rule here decides legality, authorization or recovery eligibility from
 * durable facts, so each refusal path is asserted by its stable error code and
 * every "allowed" path by the exact value it derives. Nothing in this spec
 * writes to storage.
 */

import { describe, expect, it } from 'vitest'
import type {
  AcceptanceRecord,
  ActivationIntentRecord,
  ArtifactRecord,
  BatchRecord,
  CollaborationRecord,
  ContinuationRecord,
  CriterionRecord,
  PlanTaskRecord,
  RecoveryCaseRecord,
  RoleBindingRecord,
  ToolEvidenceRecord,
} from '../../packages/contracts/src/index.ts'
import { brandAs, FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID } from '../../packages/contracts/src/index.ts'
import { evaluateCriteria, criterionIds } from '../../packages/host/src/domain/acceptance.ts'
import { fusionExecutionDenial, isFusionPreset } from '../../packages/host/src/domain/admission.ts'
import {
  continuationBytes,
  isExpired,
  resolveContinuationStrategy,
} from '../../packages/host/src/domain/continuation.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from '../../packages/host/src/domain/cursor.ts'
import {
  assertCanExecuteBusinessTools,
  assertEpochCurrent,
  assertPhaseTransition,
  canExecuteBusinessTools,
  EXECUTION_PHASES,
  executionAuthorityOf,
  isFrozenPhase,
} from '../../packages/host/src/domain/execution.ts'
import {
  assertBatchAcceptsActivation,
  assertBatchTransition,
  assertHandoffKindForRole,
  assertHandoffTransition,
  assertRoleLifecycleTransition,
  assertUserTaskStatusTransition,
} from '../../packages/host/src/domain/handoff.ts'
import {
  assertAcyclic,
  normalizeCriteria,
  normalizePlanTasks,
  renderBatchBrief,
  sameTaskContent,
  snapshotsOf,
  taskContentMatchesSnapshot,
  taskStatusSurvivesRevision,
} from '../../packages/host/src/domain/plan.ts'
import { QueueOccurrenceFence, nativeUserRequestIdOf } from '../../packages/host/src/domain/queue-occurrence.ts'
import { recoveryFactsOfCase } from '../../packages/host/src/domain/recovery-facts.ts'
import {
  authorizeRef,
  authorizeRefs,
  classifyMiss,
  mintRef,
  referenceScopeOf,
} from '../../packages/host/src/domain/references.ts'
import {
  criterionReverificationBoundaries,
  evidenceBelongsToBatchReverification,
  evidenceOccurredAfter,
  unverifiedAfterFailure,
} from '../../packages/host/src/domain/reverification.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { createHash } from 'node:crypto'

const lead = brandAs<'LeadSessionId'>('lead-1')
const leadSession = brandAs<'NativeSessionId'>('lead-1')
const sidekickSession = brandAs<'NativeSessionId'>('sk-1')
const at = '2026-12-13T00:00:00.000Z'

/** Assert one FusionModeError with its stable code. */
function codeOf(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(FusionModeError)
    return (error as FusionModeError).code
  }
  throw new Error('expected a FusionModeError')
}

const criterion = (criterionId: string, over: Partial<CriterionRecord> = {}): CriterionRecord => ({
  criterionId,
  description: 'the condition holds',
  required: true,
  evidenceRequired: true,
  ...over,
})

const collaboration = (over: Partial<CollaborationRecord> = {}): CollaborationRecord => ({
  leadSessionId: lead,
  enabled: true,
  stateVersion: 4,
  seq: 9,
  epoch: 2,
  phase: 'lead-active',
  ownerSessionId: leadSession,
  activeUserTaskId: null,
  activeBatchId: null,
  pendingHandoffId: null,
  stopRequested: false,
  pauseRequested: false,
  stopReason: null,
  pauseReason: null,
  convergence: 'idle',
  convergenceReason: null,
  reasonCode: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const binding = (over: Partial<RoleBindingRecord> = {}): RoleBindingRecord => ({
  leadSessionId: lead,
  nativeSessionId: leadSession,
  role: 'lead',
  userTaskId: null,
  batchId: null,
  activationId: null,
  route: { provider: 'p', model: 'm' },
  lifecycle: 'live',
  boundAt: at,
  endedAt: null,
  ...over,
})

const batch = (over: Partial<BatchRecord> = {}): BatchRecord => ({
  leadSessionId: lead,
  batchId: brandAs<'BatchId'>('batch-1'),
  userTaskId: brandAs<'UserTaskId'>('task-1'),
  planId: null,
  planRevision: 0,
  revision: 1,
  objective: 'ship it',
  constraints: [],
  criteria: [],
  taskIds: [],
  sidekickSessionId: null,
  status: 'active',
  definitionKind: 'minimal',
  reason: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})

const continuation = (over: Partial<ContinuationRecord> = {}): ContinuationRecord => ({
  leadSessionId: lead,
  continuationId: brandAs<'ContinuationId'>('cont-1'),
  batchId: brandAs<'BatchId'>('batch-1'),
  sourceSessionId: sidekickSession,
  userTaskId: null,
  version: 1,
  prompt: 'what the successor needs',
  evidenceRefs: [],
  createdByHandoffId: null,
  state: 'valid',
  stateReason: null,
  supersededBy: null,
  promptBytes: 24,
  integrity: 'full',
  scopeTag: referenceScopeOf('lead-1').scopeTag,
  createdAt: at,
  expiresAt: null,
  ...over,
})

describe('Global Plan rules', () => {
  it('normalizes a valid criterion set and defaults its flags', () => {
    const records = normalizeCriteria([
      { criterionId: ' c1 ', description: ' one ', verificationHint: ' run it ' },
      { criterionId: 'c2', description: 'two', required: false, evidenceRequired: false, verificationHint: '   ' },
    ], 'plan')
    expect(records).toEqual([
      { criterionId: 'c1', description: 'one', required: true, evidenceRequired: true, verificationHint: 'run it' },
      { criterionId: 'c2', description: 'two', required: false, evidenceRequired: false },
    ])
  })

  it('refuses an invalid criterion set with INVALID_ARGUMENT', () => {
    const tooMany = Array.from({ length: 51 }, (_, index) => ({ criterionId: 'c' + String(index), description: 'x' }))
    expect(codeOf(() => normalizeCriteria(tooMany, 'plan'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizeCriteria([{ description: 'x' }], 'plan'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizeCriteria([{ criterionId: 'bad id', description: 'x' }], 'plan'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizeCriteria([{ criterionId: 'c1', description: 'x' }, { criterionId: 'c1', description: 'y' }], 'plan'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizeCriteria([{ criterionId: 'c1', description: '   ' }], 'plan'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizeCriteria([{ criterionId: 'c1', description: '你'.repeat(400) }], 'plan'))).toBe('INVALID_ARGUMENT')
  })

  it('validates task identity, uniqueness and the frozen title', () => {
    const tasks = normalizePlanTasks([
      { taskId: 'T1', title: ' One ', description: ' d ', assignee: 'lead', dependsOn: [' T2 ', 'T2'], criteria: [] },
      { taskId: 'T2', title: 'Two', description: '', assignee: 'lead', dependsOn: [], criteria: [] },
    ])
    expect(tasks[0]).toMatchObject({ taskId: 'T1', title: 'One', description: 'd', dependsOn: ['T2'] })
    expect(codeOf(() => normalizePlanTasks([{ taskId: '', title: 'x', description: '', assignee: 'lead', dependsOn: [], criteria: [] }]))).toBe('INVALID_ARGUMENT')
    // A JSON payload may omit the identity entirely; it is not a stable task id.
    expect(codeOf(() => normalizePlanTasks([{ taskId: undefined as never, title: 'x', description: '', assignee: 'lead', dependsOn: [], criteria: [] }]))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizePlanTasks([
      { taskId: 'T1', title: 'x', description: '', assignee: 'lead', dependsOn: [], criteria: [] },
      { taskId: 'T1', title: 'y', description: '', assignee: 'lead', dependsOn: [], criteria: [] },
    ]))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizePlanTasks([{ taskId: 'T1', title: '  ', description: '', assignee: 'lead', dependsOn: [], criteria: [] }]))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizePlanTasks([{ taskId: 'T1', title: 'x', description: '', assignee: 'lead', dependsOn: ['T1'], criteria: [] }]))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => normalizePlanTasks([{ taskId: 'T1', title: 'x', description: '', assignee: 'lead', dependsOn: ['T9'], criteria: [] }]))).toBe('INVALID_ARGUMENT')
  })

  it('visits a dependency identity that names no task without inventing an edge', () => {
    // Only a structurally invalid caller can reach this guard; the cycle walk
    // must treat the absent dependency as a leaf instead of throwing.
    expect(() => assertAcyclic([
      { taskId: 'A', title: 'a', description: '', assignee: 'lead', dependsOn: ['ABSENT'], criteria: [] },
    ])).not.toThrow()
    expect(codeOf(() => assertAcyclic([
      { taskId: 'A', title: 'a', description: '', assignee: 'lead', dependsOn: ['B'], criteria: [] },
      { taskId: 'B', title: 'b', description: '', assignee: 'lead', dependsOn: ['A'], criteria: [] },
    ]))).toBe('INVALID_ARGUMENT')
  })

  it('refuses a dependency cycle', () => {
    expect(codeOf(() => normalizePlanTasks([
      { taskId: 'A', title: 'a', description: '', assignee: 'lead', dependsOn: ['B'], criteria: [] },
      { taskId: 'B', title: 'b', description: '', assignee: 'lead', dependsOn: ['C'], criteria: [] },
      { taskId: 'C', title: 'c', description: '', assignee: 'lead', dependsOn: ['A'], criteria: [] },
    ]))).toBe('INVALID_ARGUMENT')
    // A shared dependency (diamond) is not a cycle.
    expect(normalizePlanTasks([
      { taskId: 'A', title: 'a', description: '', assignee: 'lead', dependsOn: [], criteria: [] },
      { taskId: 'B', title: 'b', description: '', assignee: 'lead', dependsOn: ['A'], criteria: [] },
      { taskId: 'C', title: 'c', description: '', assignee: 'undecided', dependsOn: ['A'], criteria: [] },
    ])).toHaveLength(3)
  })

  it('keeps only accepted statuses across a content revision', () => {
    expect(taskStatusSurvivesRevision('accepted')).toBe(true)
    expect(taskStatusSurvivesRevision('implemented')).toBe(false)
    const current: PlanTaskRecord = {
      leadSessionId: lead,
      planTaskId: brandAs<'PlanTaskId'>('T1'),
      planId: 'plan-1',
      userTaskId: brandAs<'UserTaskId'>('task-1'),
      title: 't',
      description: 'd',
      assignee: 'lead',
      dependsOn: [brandAs<'PlanTaskId'>('T2')],
      criteria: [criterion('c1')],
      status: 'running',
      revision: 2,
      contentRevision: 1,
      position: 0,
      supersededBy: null,
      updatedAt: at,
    }
    expect(sameTaskContent(current, { title: 't', description: 'd', assignee: 'lead', dependsOn: ['T2'], criteria: [criterion('c1')] })).toBe(true)
    expect(sameTaskContent(current, { title: 'u', description: 'd', assignee: 'lead', dependsOn: ['T2'], criteria: [criterion('c1')] })).toBe(false)
    expect(sameTaskContent(current, { title: 't', description: 'd', assignee: 'lead', dependsOn: ['T2', 'T3'], criteria: [criterion('c1')] })).toBe(false)
    const snapshot = snapshotsOf([current])[0]!
    expect(taskContentMatchesSnapshot(current, snapshot)).toBe(true)
    expect(taskContentMatchesSnapshot({ ...current, title: 'changed' }, snapshot)).toBe(false)
    expect(taskContentMatchesSnapshot({ ...current, criteria: [] }, snapshot)).toBe(false)
  })

  it('renders a deterministic batch brief from the frozen snapshot only', () => {
    const brief = renderBatchBrief({
      batchId: 'batch-1',
      objective: 'ship',
      constraints: ['no network'],
      tasks: [
        {
          taskId: 'T1',
          title: 'one',
          description: '',
          assignee: 'sidekick',
          dependsOn: ['T0'],
          criteria: [criterion('c1', { required: false }), criterion('c2')],
        },
        {
          taskId: 'T2',
          title: 'two',
          description: 'the second task',
          assignee: 'undecided',
          dependsOn: [],
          criteria: [],
        },
      ],
      criteria: [criterion('exit', { verificationHint: 'run the suite' }), criterion('nice', { required: false })],
    })
    expect(brief).toContain('[Fusion batch contract - batch-1]')
    expect(brief).toContain('Constraints:\n- no network')
    expect(brief).toContain('Assigned tasks:')
    expect(brief).toContain('- T1: one')
    expect(brief).toContain('- T2: two - the second task')
    expect(brief).toContain('depends on: T0')
    expect(brief).toContain('task criteria: (optional) c1: the condition holds; c2: the condition holds')
    expect(brief).toContain('Exit criteria the Lead will verify:')
    expect(brief).toContain('- exit: the condition holds [run the suite]')
    expect(brief).toContain('- nice (optional): the condition holds')

    const minimal = renderBatchBrief({ batchId: 'b2', objective: 'o', constraints: [], criteria: [], tasks: [] })
    expect(minimal).not.toContain('Constraints:')
    expect(minimal).not.toContain('Assigned tasks:')
    expect(minimal).not.toContain('Exit criteria')
    expect(minimal).toContain('implemented is not accepted')
    // The rendering is a pure function of its snapshot.
    expect(renderBatchBrief({ batchId: 'b2', objective: 'o', constraints: [], criteria: [], tasks: [] })).toBe(minimal)
  })
})

describe('acceptance structural rules', () => {
  it('normalizes a passing conclusion with evidence and explanations', () => {
    const evaluated = evaluateCriteria(
      [criterion('c1'), criterion('c2', { evidenceRequired: false })],
      [
        { criterionId: 'c1', result: 'pass', evidenceRefs: ['tag~ev_1'] },
        { criterionId: 'c2', result: 'pass', explanation: 'reviewed by hand' },
      ],
      'pass',
      'batch b1',
    )
    expect(evaluated.records).toEqual([
      { criterionId: 'c1', result: 'pass', evidenceRefs: ['tag~ev_1'], explanation: null },
      { criterionId: 'c2', result: 'pass', evidenceRefs: [], explanation: 'reviewed by hand' },
    ])
    expect(evaluated.failed).toEqual([])
    expect(evaluated.unverified).toEqual([])
    expect(criterionIds([criterion('a'), criterion('b')])).toEqual(['a', 'b'])
  })

  it('refuses a conclusion that does not answer exactly the judged criteria', () => {
    const judged = [criterion('c1')]
    expect(codeOf(() => evaluateCriteria(judged, [{ criterionId: 'c9', result: 'pass', evidenceRefs: ['e'] }], 'fail', 'batch b1'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria(judged, [
      { criterionId: 'c1', result: 'fail', explanation: 'x' },
      { criterionId: 'c1', result: 'fail', explanation: 'y' },
    ], 'fail', 'batch b1'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria([criterion('c1'), criterion('c2')], [{ criterionId: 'c1', result: 'fail', explanation: 'x' }], 'fail', 'batch b1'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria(judged, [{ criterionId: 'c1', result: 'fail', evidenceRefs: ['e', 'e'], explanation: 'x' }], 'fail', 'batch b1'))).toBe('INVALID_ARGUMENT')
    // A required condition cannot hide behind not-applicable.
    expect(codeOf(() => evaluateCriteria(judged, [{ criterionId: 'c1', result: 'not-applicable', explanation: 'x' }], 'fail', 'batch b1'))).toBe('INVALID_ARGUMENT')
  })

  it('requires evidence for a tool-proven pass and an explanation for the rest', () => {
    expect(codeOf(() => evaluateCriteria([criterion('c1')], [{ criterionId: 'c1', result: 'pass' }], 'pass', 'b'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria([criterion('c1', { evidenceRequired: false })], [{ criterionId: 'c1', result: 'pass' }], 'pass', 'b'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria([criterion('c1')], [{ criterionId: 'c1', result: 'unverified' }], 'fail', 'b'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => evaluateCriteria([criterion('c1', { required: false })], [{ criterionId: 'c1', result: 'not-applicable' }], 'fail', 'b'))).toBe('INVALID_ARGUMENT')
  })

  it('refuses a pass the recorded results do not support and a fail with nothing failed', () => {
    expect(codeOf(() => evaluateCriteria([criterion('c1')], [{ criterionId: 'c1', result: 'fail', explanation: 'x' }], 'pass', 'b'))).toBe('INVALID_STATE')
    // A non-required failed criterion blocks even a pass that answers every required one.
    expect(codeOf(() => evaluateCriteria([criterion('c1', { required: false })], [{ criterionId: 'c1', result: 'fail', explanation: 'x' }], 'pass', 'b'))).toBe('INVALID_STATE')
    expect(codeOf(() => evaluateCriteria([criterion('c1', { required: false })], [{ criterionId: 'c1', result: 'pass', evidenceRefs: ['e'] }], 'fail', 'b'))).toBe('INVALID_ARGUMENT')
    const failed = evaluateCriteria([criterion('c1'), criterion('c2')], [
      { criterionId: 'c1', result: 'fail', explanation: 'x' },
      { criterionId: 'c2', result: 'unverified', explanation: 'y' },
    ], 'fail', 'b')
    expect(failed.failed).toEqual(['c1'])
    expect(failed.unverified).toEqual(['c2'])
  })
})

describe('execution admission predicate', () => {
  const request = (over: Partial<Parameters<typeof fusionExecutionDenial>[0]> = {}) => ({
    preset: FUSION_MODE_ID,
    storageAvailable: true,
    local: { turnWithdrawn: false, domainFrozen: false, tearingDown: false },
    durable: { bound: true, decision: { allowed: true } },
    ...over,
  })

  it('identifies the two Fusion presets only', () => {
    expect(isFusionPreset(FUSION_MODE_ID)).toBe(true)
    expect(isFusionPreset(FUSION_SIDEKICK_MODE_ID)).toBe(true)
    expect(isFusionPreset('standard')).toBe(false)
    expect(isFusionPreset(undefined)).toBe(false)
  })

  it('refuses every process-local revocation before anything else', () => {
    expect(fusionExecutionDenial(request({ local: { turnWithdrawn: true, domainFrozen: true, tearingDown: true } })))
      .toMatch(/turn already handed off/)
    expect(fusionExecutionDenial(request({ local: { turnWithdrawn: false, domainFrozen: true, tearingDown: true } })))
      .toMatch(/could not be persisted/)
    expect(fusionExecutionDenial(request({ local: { turnWithdrawn: false, domainFrozen: false, tearingDown: true } })))
      .toMatch(/plugin is unloading/)
  })

  it('refuses Fusion presets while storage is unavailable and leaves an ordinary Session on its native path', () => {
    expect(fusionExecutionDenial(request({ storageAvailable: false }))).toMatch(/state database is unavailable/)
    expect(fusionExecutionDenial(request({ storageAvailable: false, preset: FUSION_SIDEKICK_MODE_ID }))).toMatch(/state database is unavailable/)
    expect(fusionExecutionDenial(request({ storageAvailable: false, preset: 'standard' }))).toBeUndefined()
  })

  it('fails closed for a trusted Fusion preset without a durable role identity', () => {
    expect(fusionExecutionDenial(request({ durable: { bound: false, decision: undefined } }))).toMatch(/no durable role binding/)
    expect(fusionExecutionDenial(request({ preset: FUSION_SIDEKICK_MODE_ID, durable: { bound: false, decision: undefined } })))
      .toMatch(/no durable activation binding/)
    expect(fusionExecutionDenial(request({ preset: undefined, durable: { bound: false, decision: undefined } }))).toBeUndefined()
  })

  it('defers to the coordinator decision for a bound Session', () => {
    expect(fusionExecutionDenial(request())).toBeUndefined()
    expect(fusionExecutionDenial(request({ durable: { bound: true, decision: { allowed: false, reason: 'stale epoch' } } }))).toBe('stale epoch')
    expect(fusionExecutionDenial(request({ durable: { bound: true, decision: { allowed: false } } }))).toBe('this Session may not execute a business tool')
    expect(fusionExecutionDenial(request({ durable: { bound: true, decision: undefined } }))).toBe('this Session may not execute a business tool')
  })
})

describe('execution-state rules', () => {
  it('asserts legal phase transitions and refuses an illegal one', () => {
    expect(() => assertPhaseTransition('idle', 'idle')).not.toThrow()
    expect(() => assertPhaseTransition('idle', 'lead-active')).not.toThrow()
    expect(() => assertPhaseTransition('stopping', 'stopped')).not.toThrow()
    expect(codeOf(() => assertPhaseTransition('idle', 'sidekick-active'))).toBe('INVALID_STATE')
    expect(EXECUTION_PHASES).toHaveLength(10)
  })

  it('treats every frozen phase as frozen and admits business only in the owner phase', () => {
    for (const phase of ['stopping', 'stopped', 'uncertain', 'paused'] as const) expect(isFrozenPhase(phase)).toBe(true)
    expect(isFrozenPhase('lead-active')).toBe(false)
    expect(canExecuteBusinessTools(collaboration(), binding())).toBe(true)
    expect(canExecuteBusinessTools(collaboration({ phase: 'sidekick-active', ownerSessionId: sidekickSession }), binding({
      role: 'sidekick', nativeSessionId: sidekickSession, activationId: brandAs<'ActivationId'>('act-1'),
    }))).toBe(true)
    expect(canExecuteBusinessTools(collaboration({ stopRequested: true }), binding())).toBe(false)
    expect(canExecuteBusinessTools(collaboration({ ownerSessionId: sidekickSession }), binding())).toBe(false)
    expect(canExecuteBusinessTools(collaboration(), binding({ lifecycle: 'retained' }))).toBe(false)
    expect(canExecuteBusinessTools(collaboration({ phase: 'paused', ownerSessionId: null }), binding())).toBe(false)
  })

  it('refuses business tools with one stable code per reason', () => {
    expect(() => assertCanExecuteBusinessTools(collaboration(), binding())).not.toThrow()
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration({ stopRequested: true }), binding()))).toBe('STOPPED')
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration({ phase: 'uncertain' }), binding()))).toBe('UNCERTAIN_EFFECT')
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration({ phase: 'paused' }), binding()))).toBe('INVALID_STATE')
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration(), binding({ lifecycle: 'retained' })))).toBe('NOT_AUTHORIZED')
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration({ ownerSessionId: sidekickSession }), binding()))).toBe('INVALID_STATE')
    // The stable code, not the interpolated owner text, is what callers branch on:
    // a different owner identity produces the same code.
    expect(codeOf(() => assertCanExecuteBusinessTools(collaboration({ ownerSessionId: null }), binding()))).toBe('INVALID_STATE')
    expect(codeOf(() => assertCanExecuteBusinessTools(
      collaboration({ phase: 'lead-active', ownerSessionId: sidekickSession }),
      binding({ role: 'sidekick', nativeSessionId: sidekickSession }),
    ))).toBe('INVALID_STATE')
  })

  it('refuses a stale execution epoch and projects the authority', () => {
    expect(() => assertEpochCurrent(2, 2)).not.toThrow()
    expect(codeOf(() => assertEpochCurrent(1, 2))).toBe('STALE_EPOCH')
    const authority = executionAuthorityOf(collaboration())
    expect(authority).toEqual({
      leadSessionId: lead,
      ownerSessionId: leadSession,
      epoch: 2,
      phase: 'lead-active',
      stopRequested: false,
      stateVersion: 4,
    })
  })
})

describe('handoff and lifecycle assertions', () => {
  it('refuses an illegal transition with INVALID_STATE', () => {
    expect(() => assertHandoffTransition('prepared', 'committed')).not.toThrow()
    expect(codeOf(() => assertHandoffTransition('rejected', 'committed'))).toBe('INVALID_STATE')
    expect(() => assertBatchTransition('active', 'awaiting-review')).not.toThrow()
    expect(codeOf(() => assertBatchTransition('accepted', 'active'))).toBe('INVALID_STATE')
    expect(() => assertUserTaskStatusTransition('active', 'accepted')).not.toThrow()
    expect(codeOf(() => assertUserTaskStatusTransition('cancelled', 'active'))).toBe('INVALID_STATE')
    expect(() => assertRoleLifecycleTransition('created', 'live')).not.toThrow()
    expect(codeOf(() => assertRoleLifecycleTransition('ended', 'live'))).toBe('INVALID_STATE')
  })

  it('refuses activation of a terminal batch and accepts every live status', () => {
    for (const status of ['planned', 'delegating', 'active', 'awaiting-decision', 'awaiting-review', 'rework', 'interrupted'] as const) {
      expect(() => assertBatchAcceptsActivation(batch({ status }))).not.toThrow()
    }
    for (const status of ['accepted', 'abandoned', 'cancelled'] as const) {
      expect(codeOf(() => assertBatchAcceptsActivation(batch({ status })))).toBe('INVALID_STATE')
    }
  })

  it('refuses a batch status outside the known activation vocabulary', () => {
    // A forward-written/corrupted status is not terminal and not activatable.
    expect(codeOf(() => assertBatchAcceptsActivation(batch({ status: 'future-status' as never })))).toBe('INVALID_STATE')
  })

  it('refuses a handoff kind the trusted role cannot emit', () => {
    expect(() => assertHandoffKindForRole(binding(), 'delegate')).not.toThrow()
    expect(() => assertHandoffKindForRole(binding({ role: 'sidekick' }), 'complete')).not.toThrow()
    expect(codeOf(() => assertHandoffKindForRole(binding({ role: 'sidekick' }), 'delegate'))).toBe('NOT_AUTHORIZED')
    expect(codeOf(() => assertHandoffKindForRole(binding(), 'escalate'))).toBe('NOT_AUTHORIZED')
  })
})

describe('continuation strategy resolution', () => {
  const scope = referenceScopeOf('lead-1')
  const resolve = (over: Partial<Parameters<typeof resolveContinuationStrategy>[0]> = {}) => resolveContinuationStrategy({
    requested: 'continue',
    ref: mintRef(scope, 'cont_1'),
    scope,
    read: rawId => rawId === 'cont_1' ? continuation() : undefined,
    now: () => new Date(at),
    ...over,
  })

  it('never lets fresh carry material and never guesses a missing reference', () => {
    expect(resolveContinuationStrategy({ requested: 'fresh', ref: undefined, scope, read: () => undefined, now: () => new Date(at) }))
      .toEqual({ requested: 'fresh', effective: 'fresh', fallbackReason: null, detail: null, continuation: null })
    expect(codeOf(() => resolveContinuationStrategy({ requested: 'fresh', ref: 'x', scope, read: () => undefined, now: () => new Date(at) }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => resolve({ ref: undefined }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => resolve({ ref: '' }))).toBe('INVALID_ARGUMENT')
  })

  it('refuses a foreign or malformed reference before reading another domain', () => {
    const reads: string[] = []
    const read = (rawId: string): ContinuationRecord | undefined => {
      reads.push(rawId)
      return undefined
    }
    expect(codeOf(() => resolve({ ref: 'wrong~cont_1', read }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => resolve({ ref: 'not a reference', read }))).toBe('NOT_AUTHORIZED')
    const foreign = mintRef(referenceScopeOf('lead-2'), 'cont_1')
    expect(codeOf(() => resolve({ ref: foreign, read }))).toBe('NOT_AUTHORIZED')
    // Neither the malformed nor the foreign reference reached the scoped reader;
    // only the legacy unscoped reference is read inside this domain, then refused.
    expect(reads).toEqual(['not a reference'])
  })

  it('classifies a miss, a pending version and a revoked material explicitly', () => {
    const missing = resolve({ read: () => undefined })
    expect(missing).toMatchObject({ effective: 'fresh', fallbackReason: 'missing', continuation: null })
    expect(codeOf(() => resolve({ ref: 'cont_1', read: () => undefined }))).toBe('NOT_AUTHORIZED')
    expect(codeOf(() => resolve({ read: () => continuation({ state: 'candidate' }) }))).toBe('CONTINUATION_PENDING')
    expect(codeOf(() => resolve({ read: () => continuation({ state: 'revoked' }) }))).toBe('NOT_AUTHORIZED')
  })

  it('falls back for superseded, expired, corrupt and unavailable material', () => {
    expect(resolve({ read: () => continuation({ state: 'superseded' }) })).toMatchObject({ effective: 'fresh', fallbackReason: 'superseded' })
    expect(resolve({ read: () => continuation({ state: 'expired' }) })).toMatchObject({ effective: 'fresh', fallbackReason: 'expired' })
    expect(resolve({ read: () => continuation({ expiresAt: '2026-12-12T00:00:00.000Z' }) })).toMatchObject({ fallbackReason: 'expired' })
    expect(resolve({ read: () => continuation({ expiresAt: 'not-a-date' }) })).toMatchObject({ fallbackReason: 'expired' })
    expect(resolve({ read: () => continuation({ integrity: 'unavailable' }) })).toMatchObject({ effective: 'fresh', fallbackReason: 'missing' })
    // A state outside the current union can only come from a corrupted or
    // forward-written row; the resolver falls back instead of consuming it.
    expect(resolve({ read: () => continuation({ state: 'future' as never }) })).toMatchObject({ effective: 'fresh', fallbackReason: 'invalid' })
  })

  it('returns the material only for a live, complete, unexpired version', () => {
    const resolved = resolve({ read: () => continuation({ expiresAt: '2026-12-14T00:00:00.000Z' }) })
    expect(resolved.effective).toBe('continue')
    expect(resolved.fallbackReason).toBeNull()
    expect(resolved.continuation?.continuationId).toBe('cont-1')
    expect(isExpired(continuation(), () => new Date(at))).toBe(false)
    expect(isExpired(continuation({ expiresAt: at }), () => new Date(at))).toBe(true)
    expect(isExpired(continuation({ expiresAt: null }), () => new Date(at))).toBe(false)
    expect(isExpired(continuation({ expiresAt: 'garbage' }), () => new Date(at))).toBe(true)
    expect(continuationBytes(continuation({ prompt: '你好' }))).toBe(6)
  })
})

describe('opaque pagination cursors', () => {
  const payload = { scopeTag: 'abcdef012345', filter: 'f1', order: 'seq-asc', position: { primary: 12, secondary: 'comm_9' } }

  it('round-trips one payload and fingerprints normalized filters', () => {
    expect(decodeCursor(encodeCursor(payload))).toEqual(payload)
    expect(filterFingerprint(['a', 1, null, undefined])).toBe(filterFingerprint(['a', 1, '', '']))
    expect(filterFingerprint(['a'])).not.toBe(filterFingerprint(['b']))
  })

  it('refuses malformed, altered and structurally wrong tokens', () => {
    const body = (value: unknown): string => JSON.stringify(value)
    const tokenFor = (raw: string): string => Buffer.from(raw, 'utf8').toString('base64url') + '.' + createHash('sha256').update(raw).digest('hex').slice(0, 16)
    expect(decodeCursor('nodot')).toBeNull()
    expect(decodeCursor('.abc')).toBeNull()
    expect(decodeCursor('abc.def')).toBeNull()
    const valid = encodeCursor(payload)
    expect(decodeCursor(valid.slice(0, -1) + '0')).toBeNull()
    expect(decodeCursor(tokenFor('not json'))).toBeNull()
    expect(decodeCursor(tokenFor('5'))).toBeNull()
    expect(decodeCursor(tokenFor('null'))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 1, f: 'f', o: 'o', p: [1, 'x'] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 1, o: 'o', p: [1, 'x'] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 1, p: [1, 'x'] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 'o', p: 'x' })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 'o', p: [1] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 'o', p: ['1', 'x'] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 'o', p: [Number.NaN, 'x'] })))).toBeNull()
    expect(decodeCursor(tokenFor(body({ s: 's', f: 'f', o: 'o', p: [1, 2] })))).toBeNull()
    // A non-string token cannot be decoded; the input-validation guard returns null.
    expect(decodeCursor({ lastIndexOf: () => 1, slice: () => undefined } as never)).toBeNull()
  })
})

describe('reference authorization', () => {
  const scope = referenceScopeOf('lead-1')

  it('mints references and authorizes proven and legacy ones', () => {
    const scoped = mintRef(scope, 'comm_1')
    expect(scoped).toBe(scope.scopeTag + '~comm_1')
    expect(authorizeRef(scoped, 'comm', scope)).toEqual({ rawId: 'comm_1', scopeProven: true })
    expect(authorizeRef('comm_1', 'comm', scope)).toEqual({ rawId: 'comm_1', scopeProven: false })
    expect(authorizeRefs(['comm_1', scoped], 'comm', scope).map(ref => ref.scopeProven)).toEqual([false, true])
    expect(classifyMiss({ rawId: 'comm_1', scopeProven: true }, scoped)).toBe('missing')
    expect(classifyMiss({ rawId: 'comm_1', scopeProven: false }, 'comm_1')).toBe('unproven')
  })

  it('refuses a malformed, foreign or wrong-family reference', () => {
    expect(codeOf(() => authorizeRef('', 'comm', scope))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => authorizeRef('abc~comm_1', 'comm', scope))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => authorizeRef(mintRef(referenceScopeOf('lead-2'), 'comm_1'), 'comm', scope))).toBe('NOT_AUTHORIZED')
    expect(codeOf(() => authorizeRef(mintRef(scope, 'ev_1'), 'comm', scope))).toBe('INVALID_ARGUMENT')
    // An unknown raw prefix is not provably another family; the scoped read decides.
    expect(authorizeRef('other_1', 'comm', scope)).toEqual({ rawId: 'other_1', scopeProven: false })
  })
})

describe('re-verification boundaries', () => {
  const acceptance = (over: Partial<AcceptanceRecord>): AcceptanceRecord => ({
    leadSessionId: lead,
    acceptanceId: 'acc-1',
    kind: 'batch',
    userTaskId: brandAs<'UserTaskId'>('task-1'),
    batchId: brandAs<'BatchId'>('batch-1'),
    planId: null,
    planRevision: null,
    batchRevision: 1,
    revision: 1,
    verdict: 'fail',
    criteria: [{ criterionId: 'c1', result: 'fail', evidenceRefs: [], explanation: 'no' }],
    note: null,
    summary: null,
    operationKey: null,
    payloadHash: null,
    sourceSessionId: leadSession,
    createdAt: at,
    ...over,
  })

  it('derives the latest failing boundary of the judged scope only', () => {
    const boundaries = criterionReverificationBoundaries([
      acceptance({ acceptanceId: 'global', kind: 'global', batchId: null, planRevision: 2, criteria: [{ criterionId: 'g', result: 'fail', evidenceRefs: [], explanation: 'x' }] }),
      acceptance({ acceptanceId: 'other-batch', batchId: brandAs<'BatchId'>('batch-2') }),
      acceptance({ acceptanceId: 'passed', verdict: 'pass' }),
      acceptance({ acceptanceId: 'first', createdAt: '2026-12-12T00:00:00.000Z' }),
      acceptance({ acceptanceId: 'later', createdAt: '2026-12-13T00:00:00.000Z', criteria: [
        { criterionId: 'c1', result: 'unverified', evidenceRefs: [], explanation: 'x' },
        { criterionId: 'c2', result: 'fail', evidenceRefs: [], explanation: 'x' },
        { criterionId: 'c3', result: 'pass', evidenceRefs: ['e'], explanation: null },
      ] }),
      // Earlier conclusion arriving later in creation order never rewinds a boundary.
      acceptance({ acceptanceId: 'earlier', createdAt: '2026-12-11T00:00:00.000Z' }),
    ], 'batch', 'batch-1')
    expect(boundaries.get('c1')).toMatchObject({ acceptanceId: 'later', failedAt: '2026-12-13T00:00:00.000Z', revision: 1 })
    expect(boundaries.get('c2')).toMatchObject({ acceptanceId: 'later' })
    expect(boundaries.has('g')).toBe(false)

    // A batch scope without its batch id matches no conclusion.
    expect(criterionReverificationBoundaries([acceptance({})], 'batch').size).toBe(0)
    // A batch conclusion with no batch attribution never matches either.
    expect(criterionReverificationBoundaries([acceptance({ batchId: null })], 'batch', 'batch-1').size).toBe(0)
    const global = criterionReverificationBoundaries([acceptance({ kind: 'global', batchId: null, planRevision: 2 })], 'global')
    expect(global.get('c1')?.revision).toBe(2)
  })

  it('accepts only evidence whose call provably occurred after the boundary', () => {
    const boundary = { criterionId: 'c1', failedAt: at, acceptanceId: 'acc-1', revision: null }
    const evidence = (over: Partial<ToolEvidenceRecord>): ToolEvidenceRecord => ({
      leadSessionId: lead,
      evidenceId: 'ev-1',
      nativeSessionId: sidekickSession,
      nativeCallId: 'call-1',
      rootCallId: null,
      parentCallId: null,
      subCallId: null,
      callEventSeq: 10,
      resultEventSeq: 11,
      occurrenceSeq: 10,
      toolName: 'bash',
      category: 'work',
      argumentsJson: '{}',
      resultJson: '{}',
      errorText: null,
      resultStatus: 'success',
      completeness: 'full',
      contentHash: null,
      bytes: 2,
      sourceRole: 'sidekick',
      userTaskId: null,
      batchId: brandAs<'BatchId'>('batch-1'),
      activationId: null,
      originKnown: true,
      causalVerified: true,
      observedPlanRevision: null,
      createdAt: at,
      updatedAt: at,
      ...over,
    })
    expect(evidenceOccurredAfter(evidence({ createdAt: '2026-12-13T00:00:01.000Z' }), boundary)).toBe(true)
    expect(evidenceOccurredAfter(evidence(), boundary)).toBe(false)
    // A late result with no observed call event cannot prove when work happened.
    expect(evidenceOccurredAfter(evidence({ createdAt: '2026-12-13T00:00:01.000Z', callEventSeq: null }), boundary)).toBe(false)
    expect(evidenceOccurredAfter(evidence({ createdAt: '2026-12-13T00:00:01.000Z', updatedAt: '2026-12-14T00:00:00.000Z' }), boundary)).toBe(true)

    expect(evidenceBelongsToBatchReverification(evidence({}), 'batch-1', 'lead-1')).toBe(true)
    expect(evidenceBelongsToBatchReverification(evidence({ batchId: null }), 'batch-1', 'lead-1')).toBe(false)
    expect(evidenceBelongsToBatchReverification(evidence({ batchId: brandAs<'BatchId'>('batch-2') }), 'batch-1', 'lead-1')).toBe(false)
    expect(evidenceBelongsToBatchReverification(evidence({ batchId: null, sourceRole: 'lead', nativeSessionId: leadSession }), 'batch-1', 'lead-1')).toBe(true)
    expect(evidenceBelongsToBatchReverification(evidence({ batchId: null, sourceRole: 'lead', nativeSessionId: sidekickSession }), 'batch-1', 'lead-1')).toBe(false)
  })

  it('lists passing tool-proven criteria that still lack fresh verification', () => {
    const boundaries = new Map([['c1', { criterionId: 'c1', failedAt: at, acceptanceId: 'a', revision: null }], ['c2', { criterionId: 'c2', failedAt: at, acceptanceId: 'a', revision: null }]])
    const results = [
      { criterionId: 'c1', result: 'pass' as const, evidenceRefs: ['e'], explanation: null },
      { criterionId: 'c2', result: 'pass' as const, evidenceRefs: ['e'], explanation: null },
      { criterionId: 'c3', result: 'pass' as const, evidenceRefs: ['e'], explanation: null },
      { criterionId: 'c1', result: 'fail' as const, evidenceRefs: [], explanation: null },
    ]
    expect(unverifiedAfterFailure(
      [criterion('c1'), criterion('c2', { evidenceRequired: false }), criterion('c3')],
      results,
      boundaries,
      new Set(['c1']),
    )).toEqual([])
    expect(unverifiedAfterFailure(
      [criterion('c1'), criterion('c2'), criterion('c3')],
      results,
      boundaries,
      new Set(),
    )).toEqual(['c1', 'c2'])
    // A criterion removed from the snapshot cannot be claimed by a stale result.
    expect(unverifiedAfterFailure([criterion('c3')], results, boundaries, new Set())).toEqual([])
  })
})

describe('recovery facts parsing', () => {
  const record = (summaryJson: string): RecoveryCaseRecord => ({
    leadSessionId: 'lead-1',
    caseId: 'case-1',
    stateVersion: 1,
    phase: 'uncertain',
    convergence: 'uncertain',
    reasonCode: 'unknown-native-effect',
    summaryJson,
    state: 'confirmed',
    confirmationCommandId: null,
    confirmationNote: null,
    createdAt: at,
    updatedAt: at,
  })

  it('reads and deduplicates the explicit identities a case names', () => {
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: { effects: ['e2', 'e1', 'e1'], activations: ['a1', 'a1'] } }))))
      .toEqual({ effects: ['e1', 'e2'], activations: ['a1'] })
  })

  it('refuses every malformed or factless summary instead of acknowledging it', () => {
    expect(recoveryFactsOfCase(record('{'))).toBeNull()
    expect(recoveryFactsOfCase(record('null'))).toBeNull()
    expect(recoveryFactsOfCase(record('{}'))).toBeNull()
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: {} })))).toBeNull()
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: { effects: 'e1', activations: [] } })))).toBeNull()
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: { effects: [], activations: 'a1' } })))).toBeNull()
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: { effects: [1], activations: [] } })))).toBeNull()
    expect(recoveryFactsOfCase(record(JSON.stringify({ occurrence: { effects: [], activations: [1] } })))).toBeNull()
  })
})

describe('post-Stop queue occurrences', () => {
  it('reads only a provenance-bearing user source as a real send', () => {
    expect(nativeUserRequestIdOf({ source: { kind: 'user', rpcId: 'rpc-1' } })).toBe('rpc-1')
    expect(nativeUserRequestIdOf(null)).toBeUndefined()
    expect(nativeUserRequestIdOf('text')).toBeUndefined()
    expect(nativeUserRequestIdOf({})).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: null })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'automation', rpcId: 'rpc-1' } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user' } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user', rpcId: '' } })).toBeUndefined()
    expect(nativeUserRequestIdOf({ source: { kind: 'user', rpcId: 4 } })).toBeUndefined()
  })

  it('classifies pre-Stop replays, queued identities and post-Stop sends', () => {
    const fence = new QueueOccurrenceFence(4)
    fence.observe('consumed')
    fence.observe('consumed')
    fence.observe('queued')
    expect(fence.has('consumed')).toBe(true)
    expect(fence.isPreStop('consumed')).toBe(false)
    expect(fence.isKnownPostStop('consumed')).toBe(true)
    expect(fence.isReplayedPreStop('consumed')).toBe(false)
    expect(fence.size).toBe(2)

    fence.snapshotStop(['queued', 'inbox-only'])
    expect(fence.isPreStop('consumed')).toBe(true)
    expect(fence.isQueuedAtStop('consumed')).toBe(false)
    expect(fence.isReplayedPreStop('consumed')).toBe(true)
    expect(fence.isReplayedPreStop('queued')).toBe(false)
    expect(fence.isQueuedAtStop('queued')).toBe(true)
    expect(fence.isQueuedAtStop('inbox-only')).toBe(true)
    expect(fence.isKnownPostStop('inbox-only')).toBe(false)
    expect(fence.isPreStop('missing')).toBe(false)

    fence.observe('fresh')
    expect(fence.has('fresh')).toBe(true)
    expect(fence.isPreStop('fresh')).toBe(false)
    expect(fence.isKnownPostStop('fresh')).toBe(true)
    expect(fence.isReplayedPreStop('fresh')).toBe(false)
  })

  it('saturates instead of evicting an identity and clears on teardown', () => {
    const fence = new QueueOccurrenceFence(2)
    fence.observe('one')
    fence.observe('two')
    expect(fence.isSaturated).toBe(false)
    fence.observe('three')
    expect(fence.isSaturated).toBe(true)
    expect(fence.size).toBe(2)
    expect(fence.has('one')).toBe(true)
    expect(fence.has('three')).toBe(false)
    fence.clear()
    expect(fence.size).toBe(0)
    expect(fence.isSaturated).toBe(false)
  })
})

describe('artifact record identity', () => {
  it('keeps a domain-scoped artifact usable through the typed record', () => {
    const artifact: ArtifactRecord = {
      leadSessionId: lead,
      artifactId: 'a'.repeat(64),
      contentHash: 'a'.repeat(64),
      bytes: 3,
      relativePath: 'sha256/aa/' + 'a'.repeat(64) + '.txt',
      mediaType: 'text/plain',
      state: 'stored',
      createdAt: at,
    }
    expect(artifact.artifactId).toBe(artifact.contentHash)
  })
})

describe('activation identity helpers', () => {
  it('keeps the reserved Sidekick identity separate from the activation identity', () => {
    const activation: ActivationIntentRecord = {
      leadSessionId: lead,
      activationId: brandAs<'ActivationId'>('act-1'),
      nativeSessionId: sidekickSession,
      sourceSessionId: leadSession,
      role: 'sidekick',
      strategy: 'fresh',
      route: { provider: 'p', model: 'm' },
      continuationId: null,
      userTaskId: null,
      batchId: null,
      handoffId: null,
      epoch: 1,
      contextSnapshotId: null,
      state: 'prepared',
      createdAt: at,
      updatedAt: at,
    }
    expect(String(activation.nativeSessionId)).not.toBe(String(activation.activationId))
  })
})
