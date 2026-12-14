/**
 * Behavioural contract oracles for the collaboration wire vocabulary.
 *
 * The contracts package is the only shape both halves of the product agree on,
 * so every parser, merge rule and lifecycle table is exercised here directly:
 * valid values must be accepted, and every structurally untrustworthy value
 * must be refused rather than normalized into a plausible-looking default.
 */

import { describe, expect, it } from 'vitest'
import {
  BATCH_TRANSITIONS,
  FUSION_BUDGET,
  FUSION_HANDOFF_KINDS,
  HANDOFF_KINDS_BY_ROLE,
  LEAD_HANDOFF_KINDS,
  SIDEKICK_HANDOFF_KINDS,
  TERMINAL_BATCH_STATUSES,
  TOKEN_COUNTER_KEYS,
  assertRoutingConfig,
  brandAs,
  deriveReportText,
  formatScopedRef,
  handoffInputMatchesRole,
  hasTrustworthyScope,
  isCompleteRoute,
  isLegalBatchTransition,
  isLegalHandoffTransition,
  isLegalPlanTaskTransition,
  isLegalPlanTransition,
  isLegalRoleLifecycleTransition,
  isLegalUserTaskTransition,
  isTerminalBatchStatus,
  isTerminalPlanTaskStatus,
  leadSessionIdOf,
  mergeRoutes,
  nativeSessionIdOf,
  normalizeTokenUsage,
  parseFusionProjectionView,
  parseFusionRef,
  refKindOf,
  resolveSearchLimit,
  roleMayEmitHandoff,
  routeLabel,
  routesEqual,
  scopeTagOf,
  utf8ByteLength,
} from '../../packages/contracts/src/index.ts'

describe('branded identities', () => {
  it('brands a string without changing its runtime value', () => {
    const raw = 'session-1'
    expect(brandAs<'UserTaskId'>(raw)).toBe(raw)
    expect(leadSessionIdOf('lead-1')).toBe('lead-1')
    expect(nativeSessionIdOf('native-1')).toBe('native-1')
  })
})

describe('token usage normalization', () => {
  it('reads the nested projection state and the flat wire view with one rule', () => {
    expect(normalizeTokenUsage({ totals: { uncachedInputTokens: 10, outputTokens: 4, cacheReadTokens: 0 } }))
      .toEqual({ uncachedInputTokens: 10, outputTokens: 4, cacheReadTokens: 0 })
    expect(normalizeTokenUsage({ uncachedInputTokens: 10, outputTokens: 4 })).toEqual({ uncachedInputTokens: 10, outputTokens: 4 })
    expect(normalizeTokenUsage({ totals: { cacheWriteTokens: 7 } })).toEqual({ cacheWriteTokens: 7 })
  })

  it('keeps unknown counters absent instead of inventing zeros and refuses non-usage values', () => {
    expect(normalizeTokenUsage(null)).toBeNull()
    expect(normalizeTokenUsage([1, 2])).toBeNull()
    expect(normalizeTokenUsage('usage')).toBeNull()
    expect(normalizeTokenUsage({})).toBeNull()
    expect(normalizeTokenUsage({ totals: { unrelated: 1 } })).toBeNull()
    // Negative, non-finite and non-numeric counters are not observations.
    expect(normalizeTokenUsage({ totals: { outputTokens: -1 } })).toBeNull()
    expect(normalizeTokenUsage({ totals: { outputTokens: Number.NaN } })).toBeNull()
    expect(normalizeTokenUsage({ totals: { outputTokens: '4' } })).toBeNull()
    expect(normalizeTokenUsage({ totals: { outputTokens: -1 }, outputTokens: 9 })).toBeNull()
    expect(TOKEN_COUNTER_KEYS).toEqual(['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'])
  })
})

describe('byte budgets', () => {
  it('measures UTF-8 bytes rather than UTF-16 code units for every encoded width', () => {
    expect(utf8ByteLength('abc')).toBe(3)
    expect(utf8ByteLength('é')).toBe(2)
    expect(utf8ByteLength('你')).toBe(3)
    expect(utf8ByteLength('😀')).toBe(4)
    // A lone high surrogate is replaced by U+FFFD, which encodes in three bytes.
    expect(utf8ByteLength('\uD800')).toBe(3)
    expect(utf8ByteLength('\uD800a')).toBe(4)
  })

  it('clamps a requested page size into the configured legal range', () => {
    expect(resolveSearchLimit(undefined)).toBe(FUSION_BUDGET.searchDefaultLimit)
    expect(resolveSearchLimit(Number.NaN)).toBe(FUSION_BUDGET.searchDefaultLimit)
    expect(resolveSearchLimit(Number.POSITIVE_INFINITY)).toBe(FUSION_BUDGET.searchDefaultLimit)
    expect(resolveSearchLimit(0)).toBe(1)
    expect(resolveSearchLimit(-5)).toBe(1)
    expect(resolveSearchLimit(2.9)).toBe(2)
    expect(resolveSearchLimit(1_000)).toBe(FUSION_BUDGET.searchMaxLimit)
    expect(resolveSearchLimit(undefined, { ...FUSION_BUDGET, searchDefaultLimit: 3, searchMaxLimit: 5 })).toBe(3)
    expect(resolveSearchLimit(99, { ...FUSION_BUDGET, searchDefaultLimit: 3, searchMaxLimit: 5 })).toBe(5)
  })
})

describe('lifecycle law', () => {
  it('answers the fixed batch transition table instead of echoing its own data', () => {
    // Independent literal expectation: dropping any legal target (for example
    // `cancelled`) from the production table must fail this assertion.
    expect(BATCH_TRANSITIONS).toEqual({
      planned: ['delegating', 'cancelled', 'abandoned'],
      delegating: ['active', 'cancelled', 'abandoned'],
      active: ['awaiting-decision', 'awaiting-review', 'interrupted', 'cancelled', 'abandoned'],
      'awaiting-decision': ['active', 'awaiting-review', 'abandoned', 'cancelled'],
      interrupted: ['active', 'abandoned', 'cancelled'],
      'awaiting-review': ['rework', 'accepted', 'abandoned', 'cancelled'],
      rework: ['active', 'cancelled', 'abandoned'],
      accepted: [],
      abandoned: [],
      cancelled: [],
    })
    expect(isLegalBatchTransition('active', 'cancelled')).toBe(true)
    expect(isLegalBatchTransition('planned', 'cancelled')).toBe(true)
    expect(isLegalBatchTransition('active', 'active')).toBe(true)
    expect(isLegalBatchTransition('accepted', 'active')).toBe(false)
    expect(isLegalBatchTransition('cancelled', 'planned')).toBe(false)

    expect(isLegalUserTaskTransition('active', 'awaiting-acceptance')).toBe(true)
    expect(isLegalUserTaskTransition('active', 'active')).toBe(true)
    expect(isLegalUserTaskTransition('accepted', 'cancelled')).toBe(false)

    expect(isLegalRoleLifecycleTransition('created', 'live')).toBe(true)
    expect(isLegalRoleLifecycleTransition('retained', 'live')).toBe(true)
    expect(isLegalRoleLifecycleTransition('retained', 'retained')).toBe(true)
    expect(isLegalRoleLifecycleTransition('ended', 'live')).toBe(false)

    expect(isLegalHandoffTransition('prepared', 'committed')).toBe(true)
    expect(isLegalHandoffTransition('uncertain', 'cancelled')).toBe(true)
    expect(isLegalHandoffTransition('delivered', 'delivered')).toBe(true)
    expect(isLegalHandoffTransition('rejected', 'cancelled')).toBe(false)

    expect(isLegalPlanTaskTransition('pending', 'running')).toBe(true)
    expect(isLegalPlanTaskTransition('blocked', 'implemented')).toBe(true)
    expect(isLegalPlanTaskTransition('accepted', 'running')).toBe(false)
    expect(isLegalPlanTransition('draft', 'active')).toBe(true)
    expect(isLegalPlanTransition('paused', 'active')).toBe(true)
    expect(isLegalPlanTransition('paused', 'paused')).toBe(true)
    expect(isLegalPlanTransition('accepted', 'active')).toBe(false)
  })

  it('classifies the fixed terminal sets and role handoff authority', () => {
    // Independent literal set: removing `cancelled` from the production list
    // would leave a terminated batch looking resumable and must fail here.
    expect([...TERMINAL_BATCH_STATUSES]).toEqual(['accepted', 'abandoned', 'cancelled'])
    expect(isTerminalBatchStatus('accepted')).toBe(true)
    expect(isTerminalBatchStatus('abandoned')).toBe(true)
    expect(isTerminalBatchStatus('cancelled')).toBe(true)
    expect(isTerminalBatchStatus('active')).toBe(false)
    expect(isTerminalPlanTaskStatus('accepted')).toBe(true)
    expect(isTerminalPlanTaskStatus('superseded')).toBe(true)
    expect(isTerminalPlanTaskStatus('running')).toBe(false)
    expect(roleMayEmitHandoff('lead', 'delegate')).toBe(true)
    expect(roleMayEmitHandoff('lead', 'escalate')).toBe(false)
    expect(roleMayEmitHandoff('sidekick', 'escalate')).toBe(true)
    expect(roleMayEmitHandoff('sidekick', 'return_to_batch')).toBe(false)
    expect([...HANDOFF_KINDS_BY_ROLE.lead]).toEqual(['delegate', 'return_to_batch', 'rework'])
  })
})

describe('scope-bound references', () => {
  it('derives one deterministic twelve-character tag per Lead Session', () => {
    const tag = scopeTagOf('lead-1')
    expect(tag).toHaveLength(12)
    expect(tag).toMatch(/^[0-9a-f]{12}$/)
    expect(scopeTagOf('lead-1')).toBe(tag)
    expect(scopeTagOf('lead-2')).not.toBe(tag)
    expect(scopeTagOf('')).toBe('cbf29ce48422')
  })

  it('formats and classifies references by record family', () => {
    expect(formatScopedRef('abcdef012345', 'comm_1')).toBe('abcdef012345~comm_1')
    expect(refKindOf('comm_1')).toBe('comm')
    expect(refKindOf('ev_1')).toBe('ev')
    expect(refKindOf('cont_1')).toBe('cont')
    expect(refKindOf('rep_1')).toBe('repair')
    expect(refKindOf('other_1')).toBeNull()
      })

  it('parses scoped, legacy and malformed references conservatively', () => {
    expect(parseFusionRef('abcdef012345~comm_1')).toEqual({ kind: 'comm', scopeTag: 'abcdef012345', rawId: 'comm_1' })
    expect(parseFusionRef('comm_1')).toEqual({ kind: 'comm', scopeTag: null, rawId: 'comm_1' })
    expect(parseFusionRef('unknown_1')).toEqual({ kind: null, scopeTag: null, rawId: 'unknown_1' })
    expect(parseFusionRef('')).toBeNull()
    expect(parseFusionRef(42 as never)).toBeNull()
    expect(parseFusionRef('abc~comm_1')).toBeNull()
    expect(parseFusionRef('ABCDEF012345~comm_1')).toBeNull()
    expect(parseFusionRef('abcdef012345~')).toBeNull()
    expect(parseFusionRef('abcdef012345~comm_1~other')).toBeNull()
    expect(hasTrustworthyScope(parseFusionRef('abcdef012345~comm_1')!)).toBe(true)
    expect(hasTrustworthyScope(parseFusionRef('comm_1')!)).toBe(false)
  })
})

describe('routing rules', () => {
  it('merges partial routes over their base without inventing fields', () => {
    expect(mergeRoutes({ provider: 'base', model: 'base-model', reasoningEffort: 'high' }, {})).toEqual({ provider: 'base', model: 'base-model', reasoningEffort: 'high' })
    expect(mergeRoutes({ provider: 'base', model: 'base-model' }, { provider: 'override', reasoningEffort: 'low' }))
      .toEqual({ provider: 'override', model: 'base-model', reasoningEffort: 'low' })
    expect(mergeRoutes({}, { model: 'only-model' })).toEqual({ model: 'only-model' })
    expect(mergeRoutes({}, {})).toEqual({})
  })

  it('requires a complete provider/model selection and renders stable labels', () => {
    expect(isCompleteRoute({ provider: 'p', model: 'm' })).toBe(true)
    expect(isCompleteRoute({ provider: 'p' })).toBe(false)
    expect(routesEqual({ provider: 'p', model: 'm', reasoningEffort: 'high' }, { provider: 'p', model: 'm', reasoningEffort: 'high' })).toBe(true)
    expect(routesEqual({ provider: 'p', model: 'm' }, { provider: 'p', model: 'm', reasoningEffort: 'high' })).toBe(false)
    expect(routeLabel({ provider: 'p', model: 'm', reasoningEffort: 'high' })).toBe('p/m/high')
    expect(routeLabel({})).toBe('?/?/default')
  })

  it('refuses a configured route that could silently change the Sidekick selection', () => {
    expect(() => assertRoutingConfig({})).not.toThrow()
    expect(() => assertRoutingConfig({ lead: { provider: 'p', model: 'm' }, sidekick: { provider: 'p', model: 'm', reasoningEffort: 'high' } })).not.toThrow()
    expect(() => assertRoutingConfig({ lead: { provider: 'p' } })).toThrow(TypeError)
    expect(() => assertRoutingConfig({ sidekick: { model: 'm' } })).toThrow(TypeError)
    expect(() => assertRoutingConfig({ lead: { reasoningEffort: '   ' } })).toThrow(TypeError)
    expect(() => assertRoutingConfig({ sidekick: { provider: 'p', model: 'm', reasoningEffort: '' } })).toThrow(TypeError)
  })
})

describe('handoff contracts', () => {
  it('narrows model-supplied handoffs by trusted role', () => {
    for (const kind of LEAD_HANDOFF_KINDS) {
      if (kind === 'delegate') {
        expect(handoffInputMatchesRole('lead', { kind, strategy: 'fresh', message: 'x' })).toBe(true)
        expect(handoffInputMatchesRole('lead', { kind, message: 'x' })).toBe(false)
      } else {
        expect(handoffInputMatchesRole('lead', { kind, batchId: 'b', message: 'x' })).toBe(true)
        expect(handoffInputMatchesRole('lead', { kind, message: 'x' })).toBe(false)
        expect(handoffInputMatchesRole('lead', { kind, batchId: 'b', strategy: 'fresh', message: 'x' })).toBe(false)
      }
    }
    expect(handoffInputMatchesRole('lead', { kind: 'escalate', message: 'x' })).toBe(false)
    for (const kind of SIDEKICK_HANDOFF_KINDS) {
      expect(handoffInputMatchesRole('sidekick', { kind, message: 'x' })).toBe(true)
      expect(handoffInputMatchesRole('sidekick', { kind, batchId: 'b', message: 'x' })).toBe(false)
      expect(handoffInputMatchesRole('sidekick', { kind, strategy: 'continue', message: 'x' })).toBe(false)
    }
    expect(handoffInputMatchesRole('sidekick', { kind: 'delegate', strategy: 'fresh', message: 'x' })).toBe(false)
    expect([...FUSION_HANDOFF_KINDS]).toEqual(['delegate', 'return_to_batch', 'rework', 'escalate', 'complete'])
  })

  it('renders one deterministic report text per kind with every selected reference', () => {
    const escalation = deriveReportText({ kind: 'escalate', batchId: 'b1', sessionId: 's1', message: 'need a decision' })
    expect(escalation).toContain('[Fusion escalation')
    expect(escalation).toContain('Decide the escalation')
    expect(escalation).toContain('Batch: b1')
    expect(escalation).toContain('Sidekick Session: s1')
    expect(escalation).toContain('need a decision')

    const forced = deriveReportText({ kind: 'forced', batchId: 'b1', sessionId: 's1', message: 'ended' })
    expect(forced).toContain('[Fusion runtime fallback')
    expect(forced).toContain('never an acceptance')

    const plainCompletion = deriveReportText({ kind: 'complete', batchId: 'b1', sessionId: 's1', message: 'done' })
    expect(plainCompletion).toContain('[Fusion completion')
    expect(plainCompletion).not.toContain('Continuation:')
    expect(plainCompletion).toContain('accept the batch or request rework')

    const full = deriveReportText({
      kind: 'complete',
      batchId: 'b1',
      sessionId: 's1',
      message: 'done',
      continuationRef: 'tag~cont_1',
      continuationVersion: 3,
      communicationRefs: ['tag~comm_1', 'tag~comm_2'],
      evidenceRefs: ['tag~ev_1'],
    })
    expect(full).toContain('Continuation: tag~cont_1 (version 3)')
    expect(full).toContain('Read it with collab_query_continuation')
    expect(full).toContain('Selected communication references:\n- tag~comm_1\n- tag~comm_2')
    expect(full).toContain('Selected raw tool evidence references:\n- tag~ev_1')

    const unversioned = deriveReportText({ kind: 'complete', batchId: 'b1', sessionId: 's1', message: 'done', continuationRef: 'tag~cont_1', continuationVersion: null })
    expect(unversioned).toContain('Continuation: tag~cont_1\n')
    expect(unversioned).not.toContain('(version')
  })
})

interface MutableView extends Record<string, unknown> {
  approvals: unknown[]
  handoffs: unknown[]
  sidekickHistory: unknown[]
  legalActions: unknown[]
  routing: Record<string, unknown>
  defaultRouting: Record<string, unknown>
  plan: Record<string, unknown> | null
  recovery: unknown
  statsAggregate: Record<string, unknown> | null
}

const validApproval = () => ({
  approvalId: 'approval-1',
  nativeRequestId: 'request-1',
  observationToken: null,
  decidable: true,
  operationComplete: false,
  activationId: null,
  toolName: 'bash',
  role: 'sidekick',
  sessionId: 'sk-1',
  batchId: 'b-1',
  epoch: 1,
  title: 'Approve a command',
  operationSummary: 'run tests',
  summary: 'the model asked',
  state: 'pending',
  createdAt: '2026-12-13T00:00:00.000Z',
})

const validRecovery = () => ({
  caseId: 'case-1',
  stateVersion: 2,
  phase: 'uncertain',
  convergence: 'uncertain',
  reasonCode: 'unknown-native-effect',
  summary: 'review the facts',
  state: 'open',
  createdAt: '2026-12-13T00:00:00.000Z',
})

const validStats = () => ({
  sessions: 2,
  counted: 1,
  sessionStats: true,
  statsComplete: true,
  tokensComplete: false,
  totals: {
    turns: 1, steps: 2, inputTokens: 3, outputTokens: 4,
    cacheReadTokens: 0, cacheWriteTokens: null, decodeTokens: 5, decodeMs: 6,
    llmMs: 7, toolMs: null, ttftMs: 8, ttftSteps: 9,
  },
  timingCoverage: { llmMs: 1, toolMs: 0, ttft: 1 },
  models: ['model-a'],
})

const validView = (): MutableView => ({
  schemaVersion: 2,
  present: true,
  leadSessionId: 'lead-1',
  projectionRevision: 4,
  stateVersion: 7,
  phase: 'lead-active',
  convergence: 'idle',
  stopRequested: false,
  sessionArchived: false,
  pauseRequested: false,
  epoch: 3,
  userTaskId: null,
  batchId: null,
  sidekickSessionId: null,
  activationId: null,
  sidekickHistory: [{ sessionId: 'sk-1', batchId: 'b-1', state: 'live', boundAt: '2026-12-13T00:00:00.000Z', endedAt: null }],
  sidekickIdentityCount: 1,
  leadActivity: 'running',
  sidekickActivity: 'idle',
  approvals: [validApproval()],
  recovery: validRecovery(),
  taskDecision: { status: 'awaiting', admittedOccurrenceIds: ['occ-1'], blockingOccurrenceId: null },
  plan: { planId: 'plan-1', revision: 1, accepted: 0, total: 1, tasks: [{ taskId: 'T1', title: 'one', status: 'pending' }] },
  handoffs: [{ handoffId: 'handoff-1', kind: 'delegate', phase: 'prepared', createdAt: '2026-12-13T00:00:00.000Z' }],
  legalActions: ['status', 'stop'],
  routing: { lead: { provider: 'p', model: 'm' }, sidekick: null },
  defaultRouting: { lead: null, sidekick: null },
  statsAggregate: validStats(),
  updatedAt: '2026-12-13T00:00:00.000Z',
})

/** Mutate one copy of the valid view and assert it is refused. */
function refused(mutate: (view: MutableView) => void, expectedLead: string | undefined = undefined, label = 'mutated view'): void {
  const view = validView()
  mutate(view)
  expect(parseFusionProjectionView(view, expectedLead), label).toBeNull()
}

describe('projection wire contract', () => {
  it('accepts one complete view and the legacy shapes it must stay compatible with', () => {
    const parsed = parseFusionProjectionView(validView(), 'lead-1')
    expect(parsed).not.toBeNull()
    expect(parsed!.leadSessionId).toBe('lead-1')
    expect(parsed!.plan!.tasks).toHaveLength(1)
    expect(parsed!.statsAggregate!.statsComplete).toBe(true)
    expect(parseFusionProjectionView(validView())).not.toBeNull()

    // Wire-v2 records published before the archive, history, plan-task and
    // deployment-default fields existed stay readable with conservative defaults.
    const legacy = validView()
    delete legacy.sessionArchived
    delete legacy.sidekickHistory
    delete legacy.sidekickIdentityCount
    delete legacy.defaultRouting
    delete legacy.statsAggregate
    legacy.plan = { planId: 'plan-1', revision: 1, accepted: 0, total: 0 }
    const legacyParsed = parseFusionProjectionView(legacy)!
    expect(legacyParsed.sessionArchived).toBe(false)
    expect(legacyParsed.sidekickHistory).toEqual([])
    expect(legacyParsed.defaultRouting).toEqual({ lead: null, sidekick: null })
    expect(legacyParsed.statsAggregate).toBeNull()
    expect(legacyParsed.plan!.tasks).toEqual([])

    // A stats aggregate published before the completeness flag cannot prove
    // complete coverage and is normalized to incomplete.
    const aggregate = validView()
    const stats = validStats()
    delete (stats as Record<string, unknown>).statsComplete
    aggregate.statsAggregate = stats
    expect(parseFusionProjectionView(aggregate)!.statsAggregate!.statsComplete).toBe(false)
    expect(parseFusionProjectionView(Object.assign(validView(), { plan: null }))!.plan).toBeNull()
    // A stats aggregate published before timing coverage existed stays readable.
    const untimed = validView()
    const untimedStats = validStats()
    delete (untimedStats as Record<string, unknown>).timingCoverage
    untimed.statsAggregate = untimedStats
    expect(parseFusionProjectionView(untimed)!.statsAggregate!.totals.turns).toBe(1)
  })

  it('refuses the envelope when any top-level fact is untrustworthy', () => {
    expect(parseFusionProjectionView(null)).toBeNull()
    expect(parseFusionProjectionView([])).toBeNull()
    refused(view => { view.schemaVersion = 1 }, undefined, 'view.schemaVersion = 1')
    refused(view => { view.present = 'yes' }, undefined, "view.present = 'yes'")
    refused(view => { view.leadSessionId = '' }, undefined, "view.leadSessionId = ''")
    refused(view => { view.leadSessionId = 'other-lead' }, 'lead-1')
    refused(view => { view.stateVersion = -1 }, undefined, 'view.stateVersion = -1')
    refused(view => { view.projectionRevision = 1.5 }, undefined, 'view.projectionRevision = 1.5')
    refused(view => { view.epoch = Number.NaN }, undefined, 'view.epoch = Number.NaN')
    refused(view => { view.phase = 'flying' }, undefined, "view.phase = 'flying'")
    refused(view => { view.convergence = 'unknown' }, undefined, "view.convergence = 'unknown'")
    refused(view => { view.stopRequested = 'no' }, undefined, "view.stopRequested = 'no'")
    refused(view => { view.pauseRequested = 1 }, undefined, 'view.pauseRequested = 1')
    refused(view => { view.sessionArchived = 'archived' }, undefined, "view.sessionArchived = 'archived'")
    refused(view => { view.leadActivity = 'busy' }, undefined, "view.leadActivity = 'busy'")
    refused(view => { view.sidekickActivity = 'busy' }, undefined, "view.sidekickActivity = 'busy'")
    for (const key of ['userTaskId', 'batchId', 'sidekickSessionId', 'activationId'] as const) refused(view => { view[key] = 4 }, undefined, 'view[key] = 4')
    refused(view => { view.userTaskCompleted = false }, undefined, 'view.userTaskCompleted = false')
    expect(parseFusionProjectionView(Object.assign(validView(), { userTaskCompleted: true }))!.userTaskCompleted).toBe(true)
    refused(view => { view.userTaskId = 'task-1'; view.userTaskCompleted = true }, undefined, "view.userTaskId = 'task-1'; view.userTaskCompleted = true")
    refused(view => { view.approvals = 'none' }, undefined, "view.approvals = 'none'")
    refused(view => { view.approvals = [validApproval(), validApproval()] }, undefined, 'view.approvals = [validApproval(), validApproval()]')
    refused(view => { view.recovery = { caseId: 'case-1' } }, undefined, "view.recovery = { caseId: 'case-1' }")
    refused(view => { view.taskDecision = { status: 'awaiting' } }, undefined, "view.taskDecision = { status: 'awaiting' }")
    refused(view => { view.plan = [] }, undefined, 'view.plan = []')
    refused(view => { view.defaultRouting = { lead: { provider: '', model: 'm' }, sidekick: null } }, undefined, "view.defaultRouting = { lead: { provider: '', model: 'm' }, sidekick: null }")
    refused(view => { view.handoffs = [validApproval()] }, undefined, 'view.handoffs = [validApproval()]')
    refused(view => { view.handoffs = [validView().handoffs[0], validView().handoffs[0]] }, undefined, 'view.handoffs = [validView().handoffs[0], validView().handoffs[0]]')
    refused(view => { view.sidekickHistory = [{ sessionId: 'sk-1' }] }, undefined, "view.sidekickHistory = [{ sessionId: 'sk-1' }]")
    refused(view => { view.sidekickHistory = [validView().sidekickHistory[0], validView().sidekickHistory[0]] }, undefined, 'view.sidekickHistory = [validView().sidekickHistory[0], validView().sidekickHistory[0]]')
    refused(view => { view.sidekickIdentityCount = -1 }, undefined, 'view.sidekickIdentityCount = -1')
    refused(view => { view.sidekickIdentityCount = 2.5 }, undefined, 'view.sidekickIdentityCount = 2.5')
    refused(view => { view.legalActions = ['dance'] }, undefined, "view.legalActions = ['dance']")
    refused(view => { view.routing = { lead: { provider: 'p' }, sidekick: null } }, undefined, "view.routing = { lead: { provider: 'p' }, sidekick: null }")
    refused(view => { view.routing = { lead: 5, sidekick: null } }, undefined, 'routing lead is not a record')
    refused(view => { view.routing = { lead: { provider: 'p', model: 'm', reasoningEffort: 5 }, sidekick: null } }, undefined, 'routing reasoningEffort is not a string')
    refused(view => { view.statsAggregate = { sessions: 1 } }, undefined, 'view.statsAggregate = { sessions: 1 }')
    refused(view => { view.updatedAt = 5 }, undefined, 'view.updatedAt = 5')
  })

  it('refuses an untrustworthy task-decision summary', () => {
    const base = { status: 'awaiting' as const, admittedOccurrenceIds: [] as string[], blockingOccurrenceId: null }
    const cases: unknown[] = [
      null,
      { ...base, status: 'unknown' },
      { ...base, blockingOccurrenceId: 4 },
      { ...base, blockingOccurrenceId: '' },
      { ...base, blockingOccurrenceId: 'x'.repeat(257) },
      { ...base, admittedOccurrenceIds: 'occ-1' },
      { ...base, admittedOccurrenceIds: Array.from({ length: 33 }, (_, index) => 'occ-' + String(index)) },
      { ...base, admittedOccurrenceIds: [''] },
      { ...base, admittedOccurrenceIds: ['x'.repeat(257)] },
      { ...base, admittedOccurrenceIds: ['occ-1', 'occ-1'] },
      { ...base, admittedOccurrenceIds: ['occ-1'], blockingOccurrenceId: 'occ-1' },
    ]
    for (const taskDecision of cases) refused(view => { view.taskDecision = taskDecision })
  })

  it('refuses an untrustworthy approval entry', () => {
    const cases: unknown[] = [
      null,
      { ...validApproval(), approvalId: '' },
      { ...validApproval(), nativeRequestId: 5 },
      { ...validApproval(), observationToken: 5 },
      { ...validApproval(), decidable: 'yes' },
      { ...validApproval(), operationComplete: 'yes' },
      { ...validApproval(), activationId: 5 },
      { ...validApproval(), toolName: 5 },
      { ...validApproval(), role: 'admin' },
      { ...validApproval(), sessionId: '' },
      { ...validApproval(), batchId: 5 },
      { ...validApproval(), epoch: -1 },
      { ...validApproval(), title: 5 },
      { ...validApproval(), operationSummary: 5 },
      { ...validApproval(), summary: 5 },
      { ...validApproval(), state: 'maybe' },
      { ...validApproval(), createdAt: 5 },
    ]
    for (const approval of cases) refused(view => { view.approvals = [approval] })
  })

  it('refuses an untrustworthy recovery case', () => {
    const cases: unknown[] = [
      null,
      'open',
      { ...validRecovery(), caseId: '' },
      { ...validRecovery(), stateVersion: -1 },
      { ...validRecovery(), phase: 'flying' },
      { ...validRecovery(), convergence: 'unknown' },
      { ...validRecovery(), reasonCode: 5 },
      { ...validRecovery(), summary: 5 },
      { ...validRecovery(), state: 'maybe' },
      { ...validRecovery(), createdAt: 5 },
    ]
    for (const recovery of cases.filter(candidate => candidate !== null)) refused(view => { view.recovery = recovery }, undefined, 'recovery ' + JSON.stringify(recovery))
  })

  it('refuses a stats aggregate that claims coverage its totals do not support', () => {
    const cases: unknown[] = [
      null,
      5,
      { ...validStats(), sessions: -1 },
      { ...validStats(), counted: -1 },
      { ...validStats(), sessionStats: 'yes' },
      { ...validStats(), tokensComplete: 'yes' },
      { ...validStats(), statsComplete: 'yes' },
      { ...validStats(), totals: null },
      { ...validStats(), totals: { ...validStats().totals, turns: -1 } },
      { ...validStats(), totals: { ...validStats().totals, turns: 'many' } },
      { ...validStats(), totals: { ...validStats().totals, llmMs: -1 } },
      { ...validStats(), totals: { ...validStats().totals, toolMs: {} } },
      { ...validStats(), timingCoverage: [] },
      { ...validStats(), timingCoverage: { llmMs: -1, toolMs: 0, ttft: 0 } },
      { ...validStats(), timingCoverage: { llmMs: 0, toolMs: -1, ttft: 0 } },
      { ...validStats(), sessions: 0, timingCoverage: { llmMs: 0, toolMs: 1, ttft: 0 } },
      { ...validStats(), timingCoverage: { llmMs: 0, toolMs: 0, ttft: -1 } },
      { ...validStats(), sessions: 0, timingCoverage: { llmMs: 0, toolMs: 0, ttft: 1 } },
      { ...validStats(), totals: { ...validStats().totals, toolMs: null }, timingCoverage: { llmMs: 0, toolMs: 1, ttft: 0 } },
      { ...validStats(), sessions: 0, timingCoverage: { llmMs: 1, toolMs: 0, ttft: 0 } },
      { ...validStats(), totals: { ...validStats().totals, llmMs: null } },
      { ...validStats(), totals: { ...validStats().totals, ttftMs: null } },
      { ...validStats(), totals: { ...validStats().totals, ttftSteps: null } },
      { ...validStats(), models: 'model-a' },
      { ...validStats(), models: Array.from({ length: 33 }, () => 'm') },
    ]
    for (const statsAggregate of cases.filter(candidate => candidate !== null)) refused(view => { view.statsAggregate = statsAggregate }, undefined, 'stats ' + JSON.stringify(statsAggregate))
  })

  it('refuses an untrustworthy plan summary', () => {
    const cases: unknown[] = [
      null,
      { ...validView().plan, planId: '' },
      { ...validView().plan, revision: -1 },
      { ...validView().plan, accepted: -1 },
      { ...validView().plan, total: -1 },
      { ...validView().plan, tasks: 'T1' },
      { ...validView().plan, tasks: [null] },
      { ...validView().plan, tasks: [{ taskId: '', title: 'one', status: 'pending' }] },
      { ...validView().plan, tasks: [{ taskId: 'T1', title: 5, status: 'pending' }] },
      { ...validView().plan, tasks: [{ taskId: 'T1', title: 'one', status: 'sleeping' }] },
    ]
    for (const plan of cases.filter(candidate => candidate !== null)) refused(view => { view.plan = plan }, undefined, 'plan ' + JSON.stringify(plan))
  })

  it('refuses an untrustworthy Sidekick history entry', () => {
    const cases: unknown[] = [
      null,
      { ...validView().sidekickHistory[0] as object, sessionId: '' },
      { ...validView().sidekickHistory[0] as object, batchId: 5 },
      { ...validView().sidekickHistory[0] as object, state: 'paused' },
      { ...validView().sidekickHistory[0] as object, boundAt: 5 },
      { ...validView().sidekickHistory[0] as object, endedAt: 5 },
    ]
    for (const entry of cases) refused(view => { view.sidekickHistory = [entry] })
  })

  it('refuses an untrustworthy handoff summary', () => {
    const cases: unknown[] = [
      null,
      { handoffId: '', kind: 'delegate', phase: 'prepared', createdAt: 't' },
      { handoffId: 'h', kind: 'delegate', phase: 'flying', createdAt: 't' },
      { handoffId: 'h', kind: 'dance', phase: 'prepared', createdAt: 't' },
      { handoffId: 'h', kind: 'delegate', phase: 'prepared', createdAt: 5 },
    ]
    for (const handoff of cases) refused(view => { view.handoffs = [handoff] })
  })
})
