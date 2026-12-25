/**
 * Shared contracts for the `dsh-fusion-preset` workspace.
 *
 * This package is deliberately dependency-free: it carries only the package
 * name, the Connection channel shared by the host and client halves, the
 * Fusion Mode identity, the role/tool vocabulary both faces must agree on, the
 * durable collaboration domain model, the lifecycle/handoff/routing law, and
 * the public service shape. Node, React, and DSH SDK imports are forbidden here
 * so both faces can depend on it without pulling a runtime into the wrong side.
 *
 * @module @dsh-fusion-preset/contracts
 */

export * from './ids.ts'
export * from './criteria.ts'
export * from './domain.ts'
export * from './errors.ts'
export * from './lifecycle.ts'
export * from './handoff.ts'
export * from './routing.ts'
export * from './budget.ts'
export * from './references.ts'
export * from './communication.ts'
export * from './evidence.ts'
export * from './continuation.ts'
export * from './context.ts'
export * from './plan.ts'
export * from './task-progress.ts'
export * from './control.ts'
export * from './projection.ts'
export * from './acceptance.ts'
export * from './stats.ts'

import type { CollaborationControlView } from './control.ts'
import type { ExecutionPhase, FusionRole } from './domain.ts'

/** The single user-facing package name; the client graph anchors on it. */
export const FUSION_MODE_PACKAGE_NAME = 'dsh-fusion-preset'

/**
 * Loader entry id of the plugin's host service row, and therefore the native
 * settings namespace its deployment defaults and UI preferences live in.
 *
 * The bundle patch declares the row under this id; the client settings page
 * reads the same namespace from ctx.configForms. Changing one without the other
 * silently detaches the settings page from its host row.
 */
export const FUSION_SERVICE_ENTRY_ID = 'dsh-fusion-preset-service'

/** The Connection channel between the client half and the host service. */
export const CHANNEL = '/dsh-fusion-preset'

/**
 * The native agent-preset identity of the Fusion Mode the user selects.
 *
 * DSH modes are agent presets: the preset registry records this exact string in
 * the Session log, and the client roster lists it beside the shipped
 * `standard`, `ptc` and `minimal` presets.
 */
export const FUSION_MODE_ID = 'fusion'

/**
 * The internal agent-preset identity used for a Sidekick child Session.
 *
 * A Sidekick is a native child Agent created through the subagent seam with an
 * independent preset; it is never the user's mode selection.
 */
export const FUSION_SIDEKICK_MODE_ID = 'fusion-sidekick'

/** User-visible name of the Fusion Mode in the native client. */
export const FUSION_MODE_DISPLAY_NAME = 'Fusion'

/** One-line description shown by the native agent-preset selector. */
export const FUSION_MODE_DESCRIPTION = 'Heterogeneous Lead/Sidekick collaboration with programmatic tool calling.'

/** Roster order of the Fusion Mode; the shipped presets use 1 (standard), 2 (ptc), 3 (minimal). */
export const FUSION_MODE_ORDER = 40

/** Every role, in declaration order. */
export const FUSION_ROLES = ['lead', 'sidekick'] as const

/** System-prompt section carrying the role protocol of the mounted preset. */
export const FUSION_ROLE_SECTION = 'fusion:role-protocol'

/** System-prompt section carrying the activation material of one child Session. */
export const FUSION_ACTIVATION_SECTION = 'fusion:activation-context'

/** Section order of the role protocol; after first-party guidance, before the environment suffix. */
export const FUSION_ROLE_SECTION_ORDER = 9000

/** Section order of the activation material; immediately after the role protocol. */
export const FUSION_ACTIVATION_SECTION_ORDER = 9010

/**
 * System-prompt section carrying one objectively detected runtime nudge.
 *
 * The section provider is evaluated at each assembly and returns its text only
 * once: the reminder reaches the next normal model request of the offending
 * Session without creating a request, and later assemblies carry nothing.
 */
export const FUSION_RUNTIME_NUDGE_SECTION = 'fusion:runtime-nudge'

/** Section order of the runtime nudge; after the activation material. */
export const FUSION_RUNTIME_NUDGE_SECTION_ORDER = 9020

/** The communication tool: writes one record into the collaboration domain's pool. */
export const COLLAB_COMMUNICATE_TOOL = 'collab_communicate'

/** The handoff tool: transfers control authority and concludes the caller's turn. */
export const COLLAB_HANDOFF_TOOL = 'collab_handoff'

/** The Lead-only batch acceptance tool. */
export const COLLAB_BATCH_ACCEPT_TOOL = 'collab_batch_accept'

/** The Lead-only batch abandonment tool. */
export const COLLAB_BATCH_ABANDON_TOOL = 'collab_batch_abandon'

/** The Lead-only user-task completion entry. */
export const COLLAB_TASK_COMPLETE_TOOL = 'collab_task_complete'

/** Bounded communication-pool search. */
export const COLLAB_SEARCH_COMMUNICATIONS_TOOL = 'collab_search_communications'

/** Scope-checked communication-pool record read. */
export const COLLAB_QUERY_COMMUNICATIONS_TOOL = 'collab_query_communications'

/** Bounded raw tool evidence search. */
export const COLLAB_SEARCH_TOOL_CALLS_TOOL = 'collab_search_tool_calls'

/** Scope-checked raw tool evidence read. */
export const COLLAB_QUERY_TOOL_CALLS_TOOL = 'collab_query_tool_calls'

/** Scope-checked continuation read. */
export const COLLAB_QUERY_CONTINUATION_TOOL = 'collab_query_continuation'

/** Read the current Global Plan or the caller's delegation snapshot. */
export const COLLAB_PLAN_GET_TOOL = 'collab_plan_get'

/** Create or revise the Global Plan of the current user task (Lead only). */
export const COLLAB_PLAN_SET_TOOL = 'collab_plan_set'

/** Define or revise one batch without starting a Sidekick (Lead only). */
export const COLLAB_BATCH_DEFINE_TOOL = 'collab_batch_define'

/** Report legal task progress (both roles; a Sidekick only for its own batch). */
export const COLLAB_TASK_PROGRESS_TOOL = 'collab_task_progress'

/** Program-only binding recording an independent Lead acceptance of one Lead-owned task. */
export const COLLAB_TASK_ACCEPT_TOOL = 'collab_task_accept'

/** Record the formal whole-task acceptance conclusion (Lead only). */
export const COLLAB_GLOBAL_ACCEPT_TOOL = 'collab_global_accept'

/** The Lead-only task selection admitted after a retained Stop. */
export const COLLAB_TASK_SELECT_TOOL = 'collab_task_select'

/** Every collaboration tool this plugin may register. */
export const FUSION_COLLAB_TOOL_NAMES = [
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_TASK_COMPLETE_TOOL,
  COLLAB_SEARCH_COMMUNICATIONS_TOOL,
  COLLAB_QUERY_COMMUNICATIONS_TOOL,
  COLLAB_SEARCH_TOOL_CALLS_TOOL,
  COLLAB_QUERY_TOOL_CALLS_TOOL,
  COLLAB_QUERY_CONTINUATION_TOOL,
  COLLAB_PLAN_GET_TOOL,
  COLLAB_PLAN_SET_TOOL,
  COLLAB_BATCH_DEFINE_TOOL,
  COLLAB_TASK_PROGRESS_TOOL,
  COLLAB_TASK_ACCEPT_TOOL,
  COLLAB_GLOBAL_ACCEPT_TOOL,
  COLLAB_TASK_SELECT_TOOL,
] as const

/** One collaboration tool name. */
export type FusionCollabToolName = typeof FUSION_COLLAB_TOOL_NAMES[number]

/** Lead choice after Stop: retain the current task or open a new one. */
export interface CollabTaskSelectInput {
  /** Keep the current UserTask/Plan or cancel unaccepted A and create B. */
  readonly choice: 'continue-existing' | 'start-new'
  /** Required non-empty objective when choice is start-new. */
  readonly objective?: string
}

/** Result of the single authorized task-selection decision. */
export interface CollabTaskSelectOutput {
  /** The committed Lead choice. */
  readonly choice: CollabTaskSelectInput['choice']
  /** Current UserTask identity after the decision. */
  readonly userTaskId: string
  /** New execution generation; the stopped generation stays withdrawn. */
  readonly epoch: number
}

/** Communication-pool write accepted by `collab_communicate`. */
export interface CollabCommunicateInput {
  /** The semantic content to retain. Repeated content is allowed. */
  readonly content: string
  /** Optional free-form labels retained with the record. */
  readonly tags?: readonly string[]
}

/** Result of one communication-pool write. */
export interface CollabCommunicateOutput {
  /** Stable reference usable by `collab_handoff` and by later retrieval. */
  readonly recordRef: string
  /** Monotonic per-domain sequence of the record. */
  readonly seq: number
}

/** The role identity reported to the client for one Session. */
export interface FusionRoleView {
  /** Role of the Session. */
  readonly role: FusionRole
  /** Native Session id. */
  readonly sessionId: string
  /** Activity state derived from host events, never guessed from text. */
  readonly activity: 'idle' | 'running' | 'waiting-approval' | 'ended' | 'unknown'
}

/** One task summary of the read-only plan projection. */
export interface PlanTaskSummaryView {
  /** Task identity. */
  readonly taskId: string
  /** Short title. */
  readonly title: string
  /** Assigned role. */
  readonly assignee: string
  /** Current status. */
  readonly status: string
  /** Task content revision. */
  readonly revision: number
}

/** One batch summary of the read-only plan projection. */
export interface BatchSummaryView {
  /** Batch identity. */
  readonly batchId: string
  /** Batch content revision. */
  readonly revision: number
  /** Lifecycle status. */
  readonly status: string
  /** Objective. */
  readonly objective: string
  /** Assigned task ids. */
  readonly taskIds: readonly string[]
  /** Bound Sidekick Session, when delegated. */
  readonly sidekickSessionId: string | null
}

/** One acceptance summary of the read-only plan projection. */
export interface AcceptanceSummaryView {
  /** Acceptance identity. */
  readonly acceptanceId: string
  /** Whether the conclusion judged a batch or the whole user task. */
  readonly kind: string
  /** Batch attribution, when batch-scoped. */
  readonly batchId: string | null
  /** Recorded verdict. */
  readonly verdict: string
  /** Criteria that failed. */
  readonly failedCriteria: readonly string[]
  /** Criteria left unverified. */
  readonly unverifiedCriteria: readonly string[]
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Read-only plan projection of one collaboration domain; a derived view, never an authority. */
export interface FusionPlanView {
  /** Current user task, when one is open. */
  readonly userTaskId: string | null
  /** Current plan, when one exists. */
  readonly plan: {
    /** Plan identity. */
    readonly planId: string
    /** Plan content revision. */
    readonly revision: number
    /** Objective. */
    readonly objective: string
    /** Plan status. */
    readonly status: string
    /** Exit criteria descriptions with their requirement flag. */
    readonly criteria: readonly { readonly criterionId: string; readonly description: string; readonly required: boolean }[]
    /** Task summaries. */
    readonly tasks: readonly PlanTaskSummaryView[]
  } | null
  /** Active or latest batch summary, when one exists. */
  readonly batch: BatchSummaryView | null
  /** Latest acceptance summaries, newest first. */
  readonly acceptance: readonly AcceptanceSummaryView[]
}

/** Minimum collaboration view the client reads; expanded by later milestones. */
export interface FusionModeView {
  /** Schema version of this view. */
  readonly schemaVersion: 1
  /** Lead Session the view belongs to. */
  readonly leadSessionId: string
  /** The mode this Session runs under, or `null` outside Fusion Mode. */
  readonly modeId: typeof FUSION_MODE_ID | null
  /** Whether a Stop latch is set for this domain. */
  readonly stopRequested: boolean
  /** Current durable execution phase. */
  readonly phase: ExecutionPhase
  /** Live roles of this domain. */
  readonly roles: readonly FusionRoleView[]
  /** Read-only plan/batch/acceptance projection, when the domain has one. */
  readonly plan?: FusionPlanView | null
  /** Read-only control projection: phase, latches, approval list and convergence. */
  readonly control?: CollaborationControlView | null
}

/** One PTC-internal tool call paired with its root `run_code` call. */
export interface PtcToolCallEvidence {
  /** Session that owns the call. */
  readonly sessionId: string
  /** The root `run_code` call identity. */
  readonly rootCallId: string
  /** The nested call identity (`<root>:ptc:<n>`). */
  readonly callId: string
  /** Native tool name invoked inside the program. */
  readonly toolName: string
}

/** The public shape of the host service the browser half reaches over {@link CHANNEL}. */
export interface FusionModeReleaseInfo {
  /** The single DSH release this composition started under. */
  readonly release: string | undefined
}
