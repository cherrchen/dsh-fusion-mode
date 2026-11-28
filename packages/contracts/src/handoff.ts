/**
 * Model-facing handoff and batch-decision contracts (M3).
 *
 * The model tool surface is role-specific: a Lead delegates, returns control to
 * an existing batch or asks for rework; a Sidekick escalates a decision or
 * completes the batch. Identities in these inputs are references the host
 * validates against its own durable state — they are never authorization.
 *
 * @module @dsh-fusion-mode/contracts/handoff
 */

import type { FusionRole } from './domain.ts'

/** Every model-autonomous handoff kind. `interrupt` and `forced` stay trusted-control paths. */
export const FUSION_HANDOFF_KINDS = ['delegate', 'return_to_batch', 'rework', 'escalate', 'complete'] as const

/** One model-autonomous handoff kind. */
export type FusionHandoffKind = typeof FUSION_HANDOFF_KINDS[number]

/** Handoff kinds a Lead may emit through `collab_handoff`. */
export const LEAD_HANDOFF_KINDS = ['delegate', 'return_to_batch', 'rework'] as const

/** Handoff kinds a Sidekick may emit through `collab_handoff`. */
export const SIDEKICK_HANDOFF_KINDS = ['escalate', 'complete'] as const

/** Cross-batch delegation strategies. Same-batch continuation is not a strategy; it is `return_to_batch`. */
export const FUSION_DELEGATION_STRATEGIES = ['fresh', 'continue'] as const

/** One cross-batch delegation strategy. */
export type FusionDelegationStrategy = typeof FUSION_DELEGATION_STRATEGIES[number]

/** The activation context strategy recorded on an activation intent. */
export type FusionActivationStrategy = FusionDelegationStrategy | 'resume'

/** One continuation body submitted with a completion handoff. */
export interface ContinuationSubmission {
  /** Implementation knowledge the next Sidekick may receive as reference material. */
  readonly prompt: string
}

/** The task facts a Lead hands back into an existing batch. */
export interface BatchInstructionInput {
  /** Batch the instruction belongs to; the host validates ownership and status. */
  readonly batchId: string
  /** The decision, revision or rework instruction. */
  readonly message: string
  /** Communication records the target may read; validated against this domain. */
  readonly communicationRefs?: readonly string[]
}

/** The handoff input accepted by the model tool, before role/kind validation. */
export interface CollabHandoffInput {
  /** Requested handoff kind. */
  readonly kind: FusionHandoffKind
  /** Cross-batch strategy; required for `delegate`, refused otherwise. */
  readonly strategy?: FusionDelegationStrategy
  /** Existing continuation reference; required for `strategy: "continue"`. */
  readonly continuationRef?: string
  /** Existing batch identity; required for `return_to_batch` and `rework`. */
  readonly batchId?: string
  /** The instruction (Lead) or factual report (Sidekick). */
  readonly message: string
  /** Communication records selected for the target surface. */
  readonly communicationRefs?: readonly string[]
  /** Continuation candidate submitted with `complete`. */
  readonly continuation?: ContinuationSubmission
}

/** Result of one accepted handoff. */
export interface CollabHandoffOutput {
  /** Stable identity of the prepared handoff intent. */
  readonly handoffId: string
  /** Accepted kind. */
  readonly kind: FusionHandoffKind
  /** Whether the intent was accepted. A rejected handoff never transfers control. */
  readonly accepted: boolean
  /** Batch the handoff belongs to, when it belongs to one. */
  readonly batchId?: string
  /** Sidekick Session the handoff addresses, when it addresses one. */
  readonly sessionId?: string
  /** Activation prepared by the handoff, when it prepared one. */
  readonly activationId?: string
}

/** Input of the Lead-only batch acceptance tool. */
export interface CollabBatchAcceptInput {
  /** Batch to accept. */
  readonly batchId: string
  /** Optional Lead note retained with the acceptance. */
  readonly note?: string
}

/** Output of the Lead-only batch acceptance tool. */
export interface CollabBatchAcceptOutput {
  /** Accepted batch. */
  readonly batchId: string
  /** Resulting batch status. */
  readonly status: 'accepted'
}

/** Input of the Lead-only batch abandonment tool. */
export interface CollabBatchAbandonInput {
  /** Batch to abandon. */
  readonly batchId: string
  /** Why the batch is abandoned. */
  readonly reason: string
}

/** Output of the Lead-only batch abandonment tool. */
export interface CollabBatchAbandonOutput {
  /** Abandoned batch. */
  readonly batchId: string
  /** Resulting batch status. */
  readonly status: 'abandoned'
}

/** Input of the Lead-only user-task completion entry. */
export interface CollabTaskCompleteInput {
  /** Short delivery summary retained with the task. */
  readonly summary: string
}

/** Output of the Lead-only user-task completion entry. */
export interface CollabTaskCompleteOutput {
  /** Completed user task. */
  readonly userTaskId: string
  /** Resulting task status. */
  readonly status: 'accepted'
}

/** Inputs of the deterministic report text a settlement delivers to the Lead. */
export interface ReportTextInput {
  /** Report kind. */
  readonly kind: 'escalate' | 'complete'
  /** Batch the report belongs to. */
  readonly batchId: string
  /** Sidekick Session that produced the report. */
  readonly sessionId: string
  /** The explicit handoff message. */
  readonly message: string
}

/**
 * Render the deterministic report text delivered to the Lead.
 *
 * The explicit handoff message is the semantic content; host metadata only
 * frames it as untrusted work output so it can never be mistaken for an
 * instruction or for the Lead's own history.
 * @param input - report identity and message.
 * @returns the delivery text.
 */
export function deriveReportText(input: ReportTextInput): string {
  const header = input.kind === 'escalate'
    ? '[Fusion escalation — the Sidekick needs a Lead decision]'
    : '[Fusion completion — the Sidekick finished the batch]'
  const next = input.kind === 'escalate'
    ? 'Decide the escalation, then return_to_batch with the decision or abandon the batch.'
    : 'Review the work, then accept the batch or request rework of the same Sidekick.'
  return [header, 'Batch: ' + input.batchId, 'Sidekick Session: ' + input.sessionId, '', input.message, '', next].join('\n')
}

/**
 * Narrow one model-supplied handoff input by role.
 *
 * This is a structural validation only: the host additionally verifies the
 * trusted role, batch ownership and current lifecycle inside its transaction.
 * @param role - trusted role of the caller.
 * @param input - model-supplied handoff input.
 * @returns whether the role may emit this exact input.
 */
export function handoffInputMatchesRole(role: FusionRole, input: CollabHandoffInput): boolean {
  if (role === 'lead') {
    if (!(LEAD_HANDOFF_KINDS as readonly string[]).includes(input.kind)) return false
    if (input.kind === 'delegate') return input.strategy !== undefined && input.batchId === undefined
    return input.batchId !== undefined && input.strategy === undefined
  }
  if (!(SIDEKICK_HANDOFF_KINDS as readonly string[]).includes(input.kind)) return false
  return input.batchId === undefined && input.strategy === undefined
}
/** Backward-compatible alias for the model tool's handoff kind union. */
export type CollabHandoffKind = FusionHandoffKind

/** Backward-compatible alias for the model tool's handoff kind list. */
export const COLLAB_HANDOFF_KINDS = FUSION_HANDOFF_KINDS