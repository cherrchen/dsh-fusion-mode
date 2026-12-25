/**
 * Model-facing communication-pool query contracts.
 *
 * The pool is a per-Lead-Session record store: semantic duplicates are allowed,
 * retrieval is bounded and deterministic, and nothing here can reach another
 * domain. A search page is ordered by the domain sequence, which is stable under
 * concurrent appends, so keyset paging never repeats or skips a record of the
 * same view.
 *
 * @module @dsh-fusion-preset/contracts/communication
 */

import type { FusionRole } from './domain.ts'
import type { EvidenceCompleteness } from './evidence.ts'

/** Filters accepted by `collab_search_communications`. */
export interface CommunicationSearchInput {
  /** Case-insensitive substring matched against retained content and tags. */
  readonly query?: string
  /** Restrict to records attributed to one batch. */
  readonly batchId?: string
  /** Restrict to records attributed to one user task. */
  readonly userTaskId?: string
  /** Restrict to records written by one role. */
  readonly sourceRole?: FusionRole
  /** Opaque keyset cursor returned by a previous page. */
  readonly cursor?: string
  /** Requested page size; clamped into the configured budget. */
  readonly limit?: number
}

/** One communication record as presented to a model. */
export interface CommunicationRecordView {
  /** Stable scope-bound reference. */
  readonly ref: string
  /** Monotonic per-domain sequence. */
  readonly seq: number
  /** Role that wrote the record. */
  readonly sourceRole: FusionRole
  /** Native Session that wrote the record. */
  readonly sourceSessionId: string
  /** User task attribution, when known. */
  readonly userTaskId: string | null
  /** Batch attribution, when known. */
  readonly batchId: string | null
  /** Retained content, or a bounded preview when the record is a search hit. */
  readonly content: string
  /** Retained labels. */
  readonly tags: readonly string[]
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** Content integrity of the retained copy. */
  readonly integrity: EvidenceCompleteness
  /** UTF-8 byte length of the retained content. */
  readonly bytes: number
  /** Whether `content` is the whole record (`full`) or a preview. */
  readonly contentComplete: boolean
}

/** One bounded search page. */
export interface CommunicationSearchOutput {
  /** Records of this page, in ascending domain sequence. */
  readonly records: readonly CommunicationRecordView[]
  /** Cursor of the next page, or null when the view is exhausted. */
  readonly nextCursor: string | null
  /** Records examined while filling the page. */
  readonly scanned: number
}

/** Input of `collab_query_communications`. */
export interface CommunicationQueryInput {
  /** References to read; every one is scope-checked before any content is returned. */
  readonly refs: readonly string[]
}

/** Output of `collab_query_communications`. */
export interface CommunicationQueryOutput {
  /** Records of this domain, in request order. */
  readonly records: readonly CommunicationRecordView[]
}
