/**
 * Shared contracts for the `dsh-fusion-mode` workspace.
 *
 * This package is deliberately dependency-free: it carries only the package
 * name, the Connection channel shared by the host and client halves, the
 * Fusion Mode identity, the role/tool vocabulary both faces must agree on, and
 * the public service shape. Node, React, and DSH SDK imports are forbidden
 * here so both faces can depend on it without pulling a runtime into the wrong
 * side.
 *
 * @module @dsh-fusion-mode/contracts
 */

/** The single user-facing package name; the client graph anchors on it. */
export const FUSION_MODE_PACKAGE_NAME = 'dsh-fusion-mode'

/** The Connection channel between the client half and the host service. */
export const CHANNEL = '/dsh-fusion-mode'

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

/** The two collaboration roles. */
export type FusionRole = 'lead' | 'sidekick'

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

/** The communication tool: writes one record into the collaboration domain's pool. */
export const COLLAB_COMMUNICATE_TOOL = 'collab_communicate'

/** The handoff tool: transfers control authority and concludes the caller's turn. */
export const COLLAB_HANDOFF_TOOL = 'collab_handoff'

/** Every collaboration tool this plugin may register. */
export const FUSION_COLLAB_TOOL_NAMES = [COLLAB_COMMUNICATE_TOOL, COLLAB_HANDOFF_TOOL] as const

/** One collaboration tool name. */
export type FusionCollabToolName = typeof FUSION_COLLAB_TOOL_NAMES[number]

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

/** Handoff kinds M1 accepts. */
export const COLLAB_HANDOFF_KINDS = ['delegate', 'complete'] as const

/** One accepted handoff kind. */
export type CollabHandoffKind = typeof COLLAB_HANDOFF_KINDS[number]

/** Handoff request accepted by `collab_handoff`. */
export interface CollabHandoffInput {
  /** `delegate` starts a Sidekick; `complete` returns control to the Lead. */
  readonly kind: CollabHandoffKind
  /** Human-readable instruction or result summary retained with the intent. */
  readonly message: string
  /** Optional continuation material for the target Sidekick (delegate only). */
  readonly continuation?: string
  /** Optional communication records to carry across the boundary. */
  readonly communicationRefs?: readonly string[]
}

/** Result reported to the handing-off model. */
export interface CollabHandoffOutput {
  /** Stable identity of the committed (or prepared) handoff intent. */
  readonly handoffId: string
  /** Accepted kind. */
  readonly kind: CollabHandoffKind
  /** Whether the intent was accepted. A rejected handoff never transfers control. */
  readonly accepted: boolean
}

/** How a fresh Sidekick receives context. */
export const FUSION_ACTIVATION_STRATEGIES = ['fresh', 'continue'] as const

/** One activation strategy. */
export type FusionActivationStrategy = typeof FUSION_ACTIVATION_STRATEGIES[number]

/**
 * The deterministic first-activation binding of one Sidekick Session.
 *
 * The host creates this record BEFORE the child Agent exists and keys it by the
 * reserved Session id, so the child's first prompt assembly reads an explicit
 * binding instead of inferring a Batch from global state.
 */
export interface FusionActivation {
  /** Reserved native Session id of the Sidekick. */
  readonly sessionId: string
  /** The user-visible Lead Session this collaboration domain belongs to. */
  readonly leadSessionId: string
  /** Role of this activation. */
  readonly role: FusionRole
  /** Strategy chosen for this activation. */
  readonly strategy: FusionActivationStrategy
  /** Model route the child must run under. */
  readonly route: { readonly provider?: string; readonly model?: string; readonly reasoningEffort?: string }
  /** Optional continuation material injected as a system-prompt section. */
  readonly continuation?: string
  /** Optional task identifier this activation belongs to. */
  readonly taskId?: string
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
  /** Live roles of this domain. */
  readonly roles: readonly FusionRoleView[]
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

/** Stable failure codes of collaboration tools. */
export const FUSION_ERROR_CODES = [
  'NOT_AUTHORIZED',
  'INVALID_STATE',
  'STOPPED',
  'HANDOFF_REJECTED',
  'NATIVE_UNAVAILABLE',
] as const

/** One failure code returned by a collaboration tool. */
export type FusionErrorCode = typeof FUSION_ERROR_CODES[number]
