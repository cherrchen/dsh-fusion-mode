/**
 * Model-facing continuation and repair-supplement contracts.
 *
 * A continuation is material the previous Sidekick submitted with its
 * completion handoff. It belongs to one batch, has a monotonic version, and is
 * consumable only while `valid`. The Lead receives a reference, never the body
 * by default, and the runtime assembles the body into a successor Sidekick's
 * system prompt on `continue`.
 *
 * @module @dsh-fusion-preset/contracts/continuation
 */

import type { EvidenceCompleteness } from './evidence.ts'

/** Publication lifecycle of one continuation snapshot. */
export const CONTINUATION_STATES = ['candidate', 'valid', 'superseded', 'expired', 'revoked'] as const

/** One continuation lifecycle state. */
export type ContinuationLifecycleState = typeof CONTINUATION_STATES[number]

/** Why a requested `continue` could not be honoured. */
export const CONTINUATION_FALLBACK_REASONS = ['missing', 'expired', 'superseded', 'revoked', 'invalid'] as const

/** One fallback reason. */
export type ContinuationFallbackReason = typeof CONTINUATION_FALLBACK_REASONS[number]

/** Continuation body submitted with a completion handoff. */
export interface ContinuationSubmission {
  /** Implementation knowledge a successor Sidekick may receive as reference data. */
  readonly prompt: string
  /** Raw evidence of this domain the continuation points at. */
  readonly evidenceRefs?: readonly string[]
}

/** One continuation snapshot as presented to a model. */
export interface ContinuationView {
  /** Stable scope-bound reference. */
  readonly ref: string
  /** Version within its batch; monotonic and never edited in place. */
  readonly version: number
  /** Batch the material belongs to. */
  readonly batchId: string | null
  /** Native Session that produced it. */
  readonly sourceSessionId: string
  /** User task attribution. */
  readonly userTaskId: string | null
  /** Publication state. */
  readonly state: ContinuationLifecycleState
  /** Stored prompt body. */
  readonly prompt: string
  /** Selected raw evidence references. */
  readonly evidenceRefs: readonly string[]
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTC ISO expiry, or null when the material does not expire. */
  readonly expiresAt: string | null
  /** Completeness of the stored prompt. */
  readonly integrity: EvidenceCompleteness
  /** UTF-8 byte length of the stored prompt. */
  readonly bytes: number
}

/** Input of `collab_query_continuation`. */
export interface ContinuationQueryInput {
  /** Reference of one continuation of this domain. */
  readonly ref: string
}

/** Output of `collab_query_continuation`. */
export interface ContinuationQueryOutput {
  /** The requested continuation. */
  readonly continuation: ContinuationView
}

/** Repair facts a Lead records after fixing a small gap itself. */
export interface RepairSupplementSubmission {
  /** What the Lead actually changed, stated as fact. */
  readonly facts: string
  /** Raw evidence of this domain backing the facts. */
  readonly evidenceRefs?: readonly string[]
  /** Continuation the supplement refines; required for a `continue` assembly to pick it up. */
  readonly baseContinuationRef?: string
}

/** One Lead repair supplement as presented to a model. */
export interface RepairSupplementView {
  /** Stable scope-bound reference. */
  readonly ref: string
  /** Batch the supplement applies to. */
  readonly batchId: string | null
  /** Base continuation identity, when it refines one. */
  readonly baseContinuationId: string | null
  /** Monotonic revision inside the batch/base pair. */
  readonly revision: number
  /** Recorded facts. */
  readonly facts: string
  /** Evidence references. */
  readonly evidenceRefs: readonly string[]
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** UTF-8 byte length of the recorded facts. */
  readonly bytes: number
}
