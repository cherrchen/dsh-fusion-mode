/**
 * Structured client projection of one Fusion collaboration domain (M7-A).
 *
 * This is the wire contract the Host publishes and the browser reads. It is a
 * bounded, read-only view of the durable authoritative state — never a token,
 * never a source of execution authority, and never a substitute for the Host
 * control transaction. It carries no communication pool, continuation prompt,
 * effect journal or raw tool payload.
 *
 * @module @dsh-fusion-preset/contracts/projection
 */

import type { ApprovalView, RecoveryCaseView } from './control.ts'
import type { ConvergenceStatus, ExecutionPhase, HandoffKind, HandoffPhase, ModelRoute } from './domain.ts'

/** Activity of one role as the Host actually observes it. */
export type FusionRoleActivity = 'idle' | 'running' | 'waiting-approval' | 'ended' | 'unknown'

/** Bounded read-only summary of one handoff occurrence. */
export interface FusionHandoffSummary {
  /** Handoff identity. */
  readonly handoffId: string
  /** Handoff kind. */
  readonly kind: HandoffKind
  /** Durable handoff phase. */
  readonly phase: HandoffPhase
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** One Sidekick identity the domain really created, in creation order. */
export interface FusionSidekickEntry {
  /** Native Session of the Sidekick. */
  readonly sessionId: string
  /** Batch the Sidekick executed, when known. */
  readonly batchId: string | null
  /** Durable binding lifecycle at publication time. */
  readonly state: 'created' | 'live' | 'retained' | 'ended'
  /** UTC ISO time the binding was created. */
  readonly boundAt: string
  /** UTC ISO time the binding ended, when it did. */
  readonly endedAt: string | null
}

/** One read-only task of the active Global Plan. */
export interface FusionPlanTaskView {
  /** Plan task identity. */
  readonly taskId: string
  /** Task title as the Lead stated it. */
  readonly title: string
  /** Durable task lifecycle. */
  readonly status: 'pending' | 'running' | 'implemented' | 'accepted' | 'blocked' | 'cancelled' | 'superseded'
}

/** Read-only completion counts of the active Global Plan. */
export interface FusionPlanSummary {
  /** Plan identity. */
  readonly planId: string
  /** Plan content revision the counts were taken from. */
  readonly revision: number
  /** Tasks formally accepted under this plan revision. */
  readonly accepted: number
  /** Active tasks counted in the denominator. */
  readonly total: number
  /** Bounded active tasks in presentation order, for an expanded read-only view. */
  readonly tasks: readonly FusionPlanTaskView[]
}

/** Routing the Host would use for the next legal request of each role. */
export interface FusionRoutingView {
  /** Lead route derived from the native Session model selection, or null when cold/unknown. */
  readonly lead: ModelRoute | null
  /** Sidekick route, when one is known. */
  readonly sidekick: ModelRoute | null
}

/**
 * One bounded sum of per-Session counters.
 *
 * A counter the native data never exposed stays null instead of becoming zero:
 * a fold over counters with mixed coverage must not present a partial sum as a
 * complete total.
 */
export interface FusionStatsTotals {
  /** Completed native turns. */
  readonly turns: number | null
  /** Native tool steps. */
  readonly steps: number | null
  /** Uncached input tokens. */
  readonly inputTokens: number | null
  /** Output tokens. */
  readonly outputTokens: number | null
  /** Cache read tokens. */
  readonly cacheReadTokens: number | null
  /** Cache write tokens. */
  readonly cacheWriteTokens: number | null
  /** Decoded output tokens. */
  readonly decodeTokens: number | null
  /** Decode time in milliseconds. */
  readonly decodeMs: number | null
  /** Model execution time in milliseconds, when the native counter exists. */
  readonly llmMs?: number | null
  /** Tool execution time in milliseconds, when the native counter exists. */
  readonly toolMs?: number | null
  /** Total first-token latency in milliseconds, when its paired step count exists. */
  readonly ttftMs?: number | null
  /** Number of first-token latency observations, when its paired duration exists. */
  readonly ttftSteps?: number | null
}

/**
 * Host-folded statistics of the Sidekick Sessions that are older than the
 * bounded navigation list.
 *
 * The navigation list is bounded and a reloaded page holds no projection face
 * for an ended Sidekick, so the client cannot read those counters itself. The
 * Host folds the durable native projection rows of every Sidekick that no live
 * Agent owns, and publishes the bounded totals with their coverage, so the
 * client never presents a partial sum as a complete one. A live Sidekick is
 * excluded here because the client reads it directly; the two scopes are
 * disjoint, so a total is never counted twice.
 */
export interface FusionStatsAggregate {
  /** Sidekick Sessions folded into this aggregate. */
  readonly sessions: number
  /** How many of them contributed at least one real counter. */
  readonly counted: number
  /** Whether the native per-Session statistics projection was readable. */
  readonly sessionStats: boolean
  /**
   * Whether every folded Session contributed its session-statistics counters.
   *
   * {@link sessionStats} only says that at least one Session was readable, so it
   * cannot distinguish a complete turn/step/decode sum from a partial one.
   * A record published before this field existed reads as incomplete.
   */
  readonly statsComplete: boolean
  /** Whether every folded Session contributed its token counters. */
  readonly tokensComplete: boolean
  /** Sums over the counters that were available; a missing counter stays null. */
  readonly totals: FusionStatsTotals
  /**
   * Per-metric inclusion counts of the optional timing counters.
   *
   * TTFT is one paired metric: a Session is included only when both its native
   * duration and step counters exist. Records published before this field
   * existed omit it, so their totals remain readable but cannot prove complete
   * timing coverage.
   */
  readonly timingCoverage?: Readonly<Record<'llmMs' | 'toolMs' | 'ttft', number>>
  /** Model ids observed in the folded Sessions, bounded and deduplicated. */
  readonly models: readonly string[]
}

/** One legal trusted control action the current domain state admits. */
export type FusionLegalAction = 'status' | 'stop' | 'pause' | 'resume' | 'approve' | 'deny' | 'recover'

/**
 * Bounded read-only facts about the task decision retained after Stop.
 *
 * This describes native queue admission only; it grants no execution authority
 * and cannot release or reorder an occurrence. `blockingOccurrenceId` names an
 * older, non-admitted native inbox head that prevents the next claim.
 */
export interface FusionTaskDecisionView {
  /** Conservative durable task-decision status. */
  readonly status: 'stopped' | 'awaiting' | 'selected' | 'invalid'
  /** Native occurrence ids admitted for the restricted task decision, bounded. */
  readonly admittedOccurrenceIds: readonly string[]
  /** Older non-admitted native inbox head blocking the claim, when present. */
  readonly blockingOccurrenceId: string | null
}

/**
 * The whole client-facing projection of one collaboration domain.
 *
 * `present` is false for a Session that is not a Fusion Lead: the projection key
 * exists on every Session, so the view must say "not a Fusion domain" instead of
 * being absent.
 */
export interface FusionProjectionView {
  /** Wire schema version of this view. */
  readonly schemaVersion: 2
  /** Whether this Session is a Fusion Lead with a durable domain. */
  readonly present: boolean
  /** Lead Session the domain is scoped to. */
  readonly leadSessionId: string
  /**
   * Monotonic publication revision of this projection.
   *
   * It is independent of the business aggregate {@link stateVersion}: several
   * native runtime observations may publish under one aggregate version, and a
   * late frame is ordered by this revision. It is restored from the durable
   * projection record on restart, never from wall-clock time.
   */
  readonly projectionRevision: number
  /** Aggregate state version of the durable domain. */
  readonly stateVersion: number
  /** Durable execution phase. */
  readonly phase: ExecutionPhase
  /** Native convergence of the last control action. */
  readonly convergence: ConvergenceStatus
  /** Whether the permanent Stop latch is set. */
  readonly stopRequested: boolean
  /**
   * Whether the native workspace currently holds this Lead Session in its
   * archive set. An archived Session gets no execution eligibility from the
   * native pre-step gate; the client shows the state and refuses to submit.
   */
  readonly sessionArchived: boolean
  /** Whether the reversible Pause latch is set. */
  readonly pauseRequested: boolean
  /** Execution generation. */
  readonly epoch: number
  /** Active user task, when one is open. */
  readonly userTaskId: string | null
  /**
   * Authoritative completion of the latest user task, present only when no
   * user task is active. Records published before this field existed omit it.
   */
  readonly userTaskCompleted?: true
  /** Active batch, when one is delegated. */
  readonly batchId: string | null
  /** Native Session of the current Sidekick, when one exists. */
  readonly sidekickSessionId: string | null
  /** Activation of the current Sidekick, when one exists. */
  readonly activationId: string | null
  /**
   * Every Sidekick identity this domain really created, oldest first and
   * bounded by the Host. A client may open one of these Sessions read-only;
   * a native child relation alone never proves Fusion ownership.
   */
  readonly sidekickHistory: readonly FusionSidekickEntry[]
  /**
   * Exact number of durable Sidekick identities in the domain, independent of
   * the bounded navigation history. Records published before this field existed
   * omit it; a present zero is a real empty scope.
   */
  readonly sidekickIdentityCount?: number
  /** Activity of the Lead role. */
  readonly leadActivity: FusionRoleActivity
  /** Activity of the Sidekick role, when one exists. */
  readonly sidekickActivity: FusionRoleActivity | null
  /** Pending approval occurrences of this domain, in creation order. */
  readonly approvals: readonly ApprovalView[]
  /** The open recovery case the user must resolve, when one exists. */
  readonly recovery: RecoveryCaseView | null
  /** Read-only task admission facts while stopped or awaiting selection. */
  readonly taskDecision?: FusionTaskDecisionView
  /** Read-only Global Plan counts, when a plan exists. */
  readonly plan: FusionPlanSummary | null
  /** Most recent handoff occurrences, oldest first, bounded by the Host. */
  readonly handoffs: readonly FusionHandoffSummary[]
  /** Trusted actions the current durable state admits. */
  readonly legalActions: readonly FusionLegalAction[]
  /** Routing of the next legal request of each role. */
  readonly routing: FusionRoutingView
  /**
   * Host-folded statistics of the Sidekick Sessions outside the bounded
   * sidebar list, or null while the fold has not produced a value yet.
   *
   * The client adds only the live Sidekick it has open; this value covers every
   * other Sidekick Session of the domain, so neither a reload nor a long history
   * changes the totals and nothing is counted twice.
   */
  readonly statsAggregate: FusionStatsAggregate | null
  /**
   * Deployment-level default routing a new Session inherits.
   *
   * It never changes an existing Session's routing: the Session's own override
   * or its creation-time snapshot stays authoritative.
   */
  readonly defaultRouting: FusionRoutingView
  /** UTC ISO time the Host published this view. */
  readonly updatedAt: string
}

const PROJECTION_PHASES = [
  'idle', 'lead-active', 'handoff-pending', 'sidekick-active', 'waiting-approval',
  'interrupting', 'stopping', 'stopped', 'paused', 'uncertain',
] as const
const PROJECTION_CONVERGENCES = ['idle', 'cancel-requested', 'settled', 'uncertain'] as const
const PROJECTION_ACTIVITIES = ['idle', 'running', 'waiting-approval', 'ended', 'unknown'] as const
const PROJECTION_ACTIONS = ['status', 'stop', 'pause', 'resume', 'approve', 'deny', 'recover'] as const
const PROJECTION_HANDOFF_KINDS = [
  'delegate', 'escalate', 'return_to_batch', 'rework', 'complete', 'interrupt', 'forced',
] as const
const PROJECTION_HANDOFF_PHASES = [
  'prepared', 'committed', 'delivered', 'rejected', 'cancelled', 'uncertain',
] as const
const PROJECTION_APPROVAL_STATES = [
  'pending', 'resolving', 'allowed', 'denied', 'cancelled', 'expired', 'uncertain',
] as const
const PROJECTION_RECOVERY_STATES = ['open', 'awaiting-user', 'confirmed', 'withdrawn', 'superseded'] as const
const PROJECTION_TASK_DECISION_STATUSES = ['stopped', 'awaiting', 'selected', 'invalid'] as const
const PROJECTION_TASK_DECISION_ID_LIMIT = 32
const PROJECTION_TASK_DECISION_ID_MAX_LENGTH = 256

/** Whether a value is one plain JSON object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a value is one of a closed string vocabulary. */
function isMember<T extends string>(value: unknown, vocabulary: readonly T[]): value is T {
  return typeof value === 'string' && (vocabulary as readonly string[]).includes(value)
}

/** Whether a value is a nullable string. */
function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

/** Whether a value is a finite non-negative integer. */
function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/** Validate one bounded, read-only task-decision summary. */
function isTaskDecision(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!isMember(value.status, PROJECTION_TASK_DECISION_STATUSES)) return false
  if (!isNullableString(value.blockingOccurrenceId)) return false
  if (value.blockingOccurrenceId !== null
    && (value.blockingOccurrenceId.length === 0 || value.blockingOccurrenceId.length > PROJECTION_TASK_DECISION_ID_MAX_LENGTH)) return false
  const admitted = value.admittedOccurrenceIds
  if (!Array.isArray(admitted) || admitted.length > PROJECTION_TASK_DECISION_ID_LIMIT) return false
  if (!admitted.every(id => typeof id === 'string' && id.length > 0 && id.length <= PROJECTION_TASK_DECISION_ID_MAX_LENGTH)) return false
  return new Set(admitted).size === admitted.length && (value.blockingOccurrenceId === null || !admitted.includes(value.blockingOccurrenceId))
}

/** Validate one routing value. */
function isRoute(value: unknown): boolean {
  if (value === null) return true
  if (!isRecord(value)) return false
  if (typeof value.provider !== 'string' || value.provider.length === 0) return false
  if (typeof value.model !== 'string' || value.model.length === 0) return false
  return value.reasoningEffort === undefined || typeof value.reasoningEffort === 'string'
}

/** Validate one approval entry. */
function isApproval(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.approvalId !== 'string' || value.approvalId.length === 0) return false
  if (!isNullableString(value.nativeRequestId)) return false
  if (!isNullableString(value.observationToken)) return false
  if (typeof value.decidable !== 'boolean') return false
  if (value.operationComplete !== undefined && typeof value.operationComplete !== 'boolean') return false
  if (!isNullableString(value.activationId)) return false
  if (typeof value.toolName !== 'string') return false
  if (!isMember(value.role, ['lead', 'sidekick'] as const)) return false
  if (typeof value.sessionId !== 'string' || value.sessionId.length === 0) return false
  if (!isNullableString(value.batchId)) return false
  if (!isVersion(value.epoch)) return false
  if (typeof value.title !== 'string' || typeof value.operationSummary !== 'string' || typeof value.summary !== 'string') return false
  if (!isMember(value.state, PROJECTION_APPROVAL_STATES)) return false
  return typeof value.createdAt === 'string'
}

/** Validate one recovery entry. */
function isRecovery(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.caseId !== 'string' || value.caseId.length === 0) return false
  if (!isVersion(value.stateVersion)) return false
  if (!isMember(value.phase, PROJECTION_PHASES)) return false
  if (!isMember(value.convergence, PROJECTION_CONVERGENCES)) return false
  if (typeof value.reasonCode !== 'string' || typeof value.summary !== 'string') return false
  if (!isMember(value.state, PROJECTION_RECOVERY_STATES)) return false
  return typeof value.createdAt === 'string'
}

/** Validate one optional counter: a finite non-negative number or null. */
function isNullableCount(value: unknown): boolean {
  return value === null || isPresentCount(value)
}

/** Validate one present counter: a finite non-negative number. */
function isPresentCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

const STATS_TOTAL_KEYS = [
  'turns', 'steps', 'inputTokens', 'outputTokens',
  'cacheReadTokens', 'cacheWriteTokens', 'decodeTokens', 'decodeMs',
] as const
const STATS_TIMING_KEYS = ['llmMs', 'toolMs', 'ttftMs', 'ttftSteps'] as const

/** Validate one bounded statistics aggregate. */
function isStatsAggregate(value: unknown): boolean {
  if (!isRecord(value)) return false
  const sessions = value.sessions
  if (!isVersion(sessions) || !isVersion(value.counted)) return false
  if (typeof value.sessionStats !== 'boolean' || typeof value.tokensComplete !== 'boolean') return false
  // Records published before the per-Session statistics completeness flag existed
  // are still readable; they are normalized to "incomplete" below.
  if (value.statsComplete !== undefined && typeof value.statsComplete !== 'boolean') return false
  if (!isRecord(value.totals)) return false
  for (const key of STATS_TOTAL_KEYS) {
    if (!isNullableCount(value.totals[key])) return false
  }
  for (const key of STATS_TIMING_KEYS) {
    if (value.totals[key] !== undefined && !isNullableCount(value.totals[key])) return false
  }
  if (value.timingCoverage !== undefined) {
    if (!isRecord(value.timingCoverage)) return false
    const llmMsCoverage = value.timingCoverage.llmMs
    const toolMsCoverage = value.timingCoverage.toolMs
    const ttftCoverage = value.timingCoverage.ttft
    if (!isVersion(llmMsCoverage) || !Number.isSafeInteger(llmMsCoverage) || llmMsCoverage > sessions) return false
    if (!isVersion(toolMsCoverage) || !Number.isSafeInteger(toolMsCoverage) || toolMsCoverage > sessions) return false
    if (!isVersion(ttftCoverage) || !Number.isSafeInteger(ttftCoverage) || ttftCoverage > sessions) return false
    if (llmMsCoverage > 0 && !isPresentCount(value.totals.llmMs)) return false
    if (toolMsCoverage > 0 && !isPresentCount(value.totals.toolMs)) return false
    if (ttftCoverage > 0 && (!isPresentCount(value.totals.ttftMs) || !isPresentCount(value.totals.ttftSteps))) return false
  }
  if (!Array.isArray(value.models) || !value.models.every(model => typeof model === 'string')) return false
  return value.models.length <= 32
}

const PROJECTION_TASK_STATUSES = ['pending', 'running', 'implemented', 'accepted', 'blocked', 'cancelled', 'superseded'] as const

/** Validate one read-only plan task. */
function isPlanTask(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.taskId !== 'string' || value.taskId.length === 0) return false
  if (typeof value.title !== 'string') return false
  return isMember(value.status, PROJECTION_TASK_STATUSES)
}

/** Validate one plan summary. */
function isPlan(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.planId !== 'string' || value.planId.length === 0) return false
  if (!isVersion(value.revision) || !isVersion(value.accepted) || !isVersion(value.total)) return false
  const tasks = value.tasks ?? []
  return Array.isArray(tasks) && tasks.every(isPlanTask)
}

const PROJECTION_SIDEKICK_STATES = ['created', 'live', 'retained', 'ended'] as const

/** Validate one Sidekick identity entry. */
function isSidekickEntry(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.sessionId !== 'string' || value.sessionId.length === 0) return false
  if (!isNullableString(value.batchId)) return false
  if (!isMember(value.state, PROJECTION_SIDEKICK_STATES)) return false
  if (typeof value.boundAt !== 'string') return false
  return isNullableString(value.endedAt)
}

/** Validate one handoff summary. */
function isHandoff(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.handoffId !== 'string' || value.handoffId.length === 0) return false
  if (!isMember(value.kind, PROJECTION_HANDOFF_KINDS)) return false
  if (!isMember(value.phase, PROJECTION_HANDOFF_PHASES)) return false
  return typeof value.createdAt === 'string'
}

/**
 * Validate one Fusion projection value against the shared wire contract.
 *
 * The Host uses this before it publishes and when a replayed record seeds a
 * fold; the client uses the same function before it renders. A structurally
 * valid value that belongs to another Lead or an older revision is refused by
 * the caller, which owns the accepted revision for its Session.
 * @param value - candidate value.
 * @param expectedLeadSessionId - Lead Session the value must belong to, when known.
 * @returns the validated view, or null when any field is not trustworthy.
 */
export function parseFusionProjectionView(value: unknown, expectedLeadSessionId?: string): FusionProjectionView | null {
  if (!isRecord(value)) return null
  if (value.schemaVersion !== 2 || typeof value.present !== 'boolean') return null
  if (typeof value.leadSessionId !== 'string' || value.leadSessionId.length === 0) return null
  if (expectedLeadSessionId !== undefined && value.leadSessionId !== expectedLeadSessionId) return null
  if (!isVersion(value.stateVersion) || !isVersion(value.projectionRevision) || !isVersion(value.epoch)) return null
  if (!isMember(value.phase, PROJECTION_PHASES) || !isMember(value.convergence, PROJECTION_CONVERGENCES)) return null
  if (typeof value.stopRequested !== 'boolean' || typeof value.pauseRequested !== 'boolean') return null
  // Older wire-v2 records predate the archive field; an absent value means the
  // Session was not archived when the record was published.
  const sessionArchived = value.sessionArchived ?? false
  if (typeof sessionArchived !== 'boolean') return null
  if (!isMember(value.leadActivity, PROJECTION_ACTIVITIES)) return null
  if (value.sidekickActivity !== null && !isMember(value.sidekickActivity, PROJECTION_ACTIVITIES)) return null
  for (const key of ['userTaskId', 'batchId', 'sidekickSessionId', 'activationId'] as const) {
    if (!isNullableString(value[key])) return null
  }
  if (value.userTaskCompleted !== undefined && (value.userTaskCompleted !== true || value.userTaskId !== null)) return null
  if (!Array.isArray(value.approvals) || !value.approvals.every(isApproval)) return null
  if (new Set(value.approvals.map(entry => entry.approvalId)).size !== value.approvals.length) return null
  if (value.recovery !== null && !isRecovery(value.recovery)) return null
  if (value.taskDecision !== undefined && !isTaskDecision(value.taskDecision)) return null
  if (value.plan !== null && !isPlan(value.plan)) return null
  // Older wire-v2 records predate the deployment defaults field; an absent value
  // is read as "no global default", never as another Session's routing.
  const defaultRouting = value.defaultRouting ?? { lead: null, sidekick: null }
  if (!isRecord(defaultRouting) || !isRoute(defaultRouting.lead) || !isRoute(defaultRouting.sidekick)) return null
  if (!Array.isArray(value.handoffs) || !value.handoffs.every(isHandoff)) return null
  if (new Set(value.handoffs.map(entry => entry.handoffId)).size !== value.handoffs.length) return null
  // Wire v2 predates the Sidekick history field; a replayed record without it is
  // read as an empty history, never as a foreign identity. A present value must
  // be well formed and name each Session once.
  const historyRaw = value.sidekickHistory ?? []
  if (!Array.isArray(historyRaw) || !historyRaw.every(isSidekickEntry)) return null
  if (new Set(historyRaw.map(entry => entry.sessionId)).size !== historyRaw.length) return null
  if (value.sidekickIdentityCount !== undefined
    && (!isVersion(value.sidekickIdentityCount) || !Number.isSafeInteger(value.sidekickIdentityCount))) return null
  if (!Array.isArray(value.legalActions) || !value.legalActions.every(entry => isMember(entry, PROJECTION_ACTIONS))) return null
  if (!isRecord(value.routing) || !isRoute(value.routing.lead) || !isRoute(value.routing.sidekick)) return null
  // Older wire-v2 records predate the Host-folded statistics; an absent value is
  // read as "not computed yet", never as a zero total.
  const statsAggregate = value.statsAggregate ?? null
  if (statsAggregate !== null && !isStatsAggregate(statsAggregate)) return null
  if (typeof value.updatedAt !== 'string') return null
  return {
    ...(value as unknown as FusionProjectionView),
    sidekickHistory: historyRaw as readonly FusionSidekickEntry[],
    plan: value.plan === null ? null : {
      ...(value.plan as unknown as FusionPlanSummary),
      tasks: ((value.plan as Record<string, unknown>).tasks ?? []) as readonly FusionPlanTaskView[],
    },
    defaultRouting: defaultRouting as unknown as FusionRoutingView,
    statsAggregate: statsAggregate === null ? null : {
      ...(statsAggregate as unknown as FusionStatsAggregate),
      // A legacy record that predates the flag cannot prove complete coverage.
      statsComplete: (statsAggregate as Record<string, unknown>).statsComplete === true,
    },
    sessionArchived,
  }
}

/**
 * One durable handoff occurrence published into the Lead conversation.
 *
 * The record is a bounded, log-only projection of the durable handoff at a
 * safety boundary. It is not a system message, never enters model context, and
 * carries no execution authority; the client renders it as an independent
 * collaboration event card keyed by {@link handoffId}.
 */
export interface FusionHandoffEvent {
  /** Wire schema version of this record. */
  readonly schemaVersion: 1
  /** Durable handoff identity. */
  readonly handoffId: string
  /** Handoff kind. */
  readonly kind: HandoffKind
  /** Durable phase at publication time. */
  readonly phase: HandoffPhase
  /** Batch attribution, when the handoff belongs to one. */
  readonly batchId: string | null
  /** User task attribution, when one is open. */
  readonly userTaskId: string | null
  /** Bounded objective/message excerpt; never model authority. */
  readonly summary: string
  /** UTC ISO creation time of the handoff. */
  readonly createdAt: string
  /** UTC ISO time this record was published. */
  readonly updatedAt: string
}
