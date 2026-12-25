/**
 * Model-facing raw tool evidence contracts.
 *
 * Evidence describes what a native tool call actually was and what it actually
 * returned. Two independent axes are retained: the business result status
 * (`pending` is not success, `cancelled` is not success) and the content
 * completeness of the retained copy (a successful call may still have been
 * pruned). A model statement is never promoted to evidence.
 *
 * @module @dsh-fusion-preset/contracts/evidence
 */

import type { EvidenceCategory, EvidenceCompleteness, EvidenceResultStatus, FusionRole } from './domain.ts'

export type { EvidenceCategory, EvidenceCompleteness, EvidenceResultStatus } from './domain.ts'

/** Every business outcome, in declaration order. */
export const EVIDENCE_RESULT_STATUSES: readonly EvidenceResultStatus[] = ['pending', 'success', 'failure', 'cancelled', 'unknown']

/** Every completeness state, in declaration order. */
export const EVIDENCE_COMPLETENESS_STATES: readonly EvidenceCompleteness[] = ['full', 'truncated', 'pruned', 'preview', 'unavailable']

/** Every evidence category. */
export const EVIDENCE_CATEGORIES: readonly EvidenceCategory[] = ['work', 'control']

/** Filters accepted by `collab_search_tool_calls`. */
export interface ToolEvidenceSearchInput {
  /** Case-insensitive substring matched against the tool name, arguments and result text. */
  readonly query?: string
  /** Restrict to one native tool name. */
  readonly toolName?: string
  /** Restrict to one business result status. */
  readonly status?: EvidenceResultStatus
  /** Restrict to calls attributed to one batch. */
  readonly batchId?: string
  /** Restrict to calls issued by one role. */
  readonly sourceRole?: FusionRole
  /** Opaque keyset cursor returned by a previous page. */
  readonly cursor?: string
  /** Requested page size; clamped into the configured budget. */
  readonly limit?: number
}

/** One bounded search hit. */
export interface ToolEvidenceHit {
  /** Stable scope-bound evidence reference. */
  readonly ref: string
  /** Native tool name. */
  readonly toolName: string
  /** Business result status. */
  readonly status: EvidenceResultStatus
  /** Completeness of the retained copy. */
  readonly completeness: EvidenceCompleteness
  /** Role of the Session that issued the call. */
  readonly sourceRole: FusionRole | null
  /** Native Session that issued the call. */
  readonly nativeSessionId: string
  /** Batch attribution, when trustworthy. */
  readonly batchId: string | null
  /** Session sequence of the call event. */
  readonly callEventSeq: number | null
  /** Session sequence of the result event. */
  readonly resultEventSeq: number | null
  /** Bounded preview of the arguments. */
  readonly preview: string
  /** UTF-8 byte length of the retained arguments plus result. */
  readonly bytes: number
}

/** One bounded search page. */
export interface ToolEvidenceSearchOutput {
  /** Hits of this page, in stable discovery order. */
  readonly hits: readonly ToolEvidenceHit[]
  /** Cursor of the next page, or null when the view is exhausted. */
  readonly nextCursor: string | null
  /** Records examined while filling the page. */
  readonly scanned: number
}

/** Input of `collab_query_tool_calls`. */
export interface ToolEvidenceQueryInput {
  /** References to read; every one is scope-checked before any content is returned. */
  readonly refs: readonly string[]
}

/** One complete evidence record as presented to a model. */
export interface ToolEvidenceView {
  /** Stable scope-bound evidence reference. */
  readonly ref: string
  /** Native tool name. */
  readonly toolName: string
  /** Session that issued the call. */
  readonly nativeSessionId: string
  /** Native call identity inside that Session. */
  readonly nativeCallId: string
  /** Root call identity of the execution tree. */
  readonly rootCallId: string | null
  /** Parent call identity, for a nested PTC call. */
  readonly parentCallId: string | null
  /** Opaque nested call identity. */
  readonly subCallId: string | null
  /** Session sequence of the call event. */
  readonly callEventSeq: number | null
  /** Session sequence of the result event. */
  readonly resultEventSeq: number | null
  /** Raw arguments as recorded on the call event. */
  readonly argumentsJson: string | null
  /** Raw result content as the native seam recorded it. */
  readonly resultJson: string | null
  /** Native failure text, when the call failed. */
  readonly errorText: string | null
  /** Business result status. */
  readonly status: EvidenceResultStatus
  /** Completeness of the retained copy. */
  readonly completeness: EvidenceCompleteness
  /** Content hash of the retained payloads. */
  readonly contentHash: string | null
  /** UTF-8 byte length of the retained payloads. */
  readonly bytes: number
  /** Role of the Session that issued the call, when trustworthy. */
  readonly sourceRole: FusionRole | null
  /** User task attribution, when trustworthy. */
  readonly userTaskId: string | null
  /** Batch attribution, when trustworthy. */
  readonly batchId: string | null
  /** Activation attribution, when trustworthy. */
  readonly activationId: string | null
  /** Whether the historical attribution of this call could be recovered. */
  readonly originKnown: boolean
}

/** Output of `collab_query_tool_calls`. */
export interface ToolEvidenceQueryOutput {
  /** Records of this domain, in request order. */
  readonly records: readonly ToolEvidenceView[]
}
