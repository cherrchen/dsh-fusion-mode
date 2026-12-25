/**
 * Versioned acceptance criteria.
 *
 * A criterion is a business condition, never an executable instruction: the
 * runtime validates identity, coverage and evidence, while the Lead judges
 * whether the real work satisfies it. Criteria are snapshotted with the plan
 * and batch revision that introduced them, so an acceptance conclusion never
 * silently migrates to a later set of conditions.
 *
 * @module @dsh-fusion-preset/contracts/criteria
 */

/** One criterion as stored in a plan, task or batch snapshot. */
export interface CriterionRecord {
  /** Stable identity inside its owning set. */
  readonly criterionId: string
  /** The business condition that must hold. */
  readonly description: string
  /** Whether the condition is mandatory for a pass. */
  readonly required: boolean
  /**
   * Whether a `pass` result needs raw tool evidence.
   *
   * `false` is reserved for requirements no tool can prove (for example a
   * documentation check the Lead performs); such a pass must carry an explicit
   * explanation instead.
   */
  readonly evidenceRequired: boolean
  /** How the condition is meant to be verified, stated as a hint only. */
  readonly verificationHint?: string
}

/** One criterion supplied by a model when creating or revising a plan or batch. */
export interface CriterionInput {
  /** Identity to keep when revising an existing criterion; omitted for a new one. */
  readonly criterionId?: string
  /** The business condition that must hold. */
  readonly description: string
  /** Whether the condition is mandatory. Defaults to true. */
  readonly required?: boolean
  /** Whether a pass needs raw tool evidence. Defaults to true. */
  readonly evidenceRequired?: boolean
  /** Suggested verification method. Never executed by the runtime. */
  readonly verificationHint?: string
}

/** One criterion result accepted in an acceptance conclusion. */
export const CRITERION_RESULTS = ['pass', 'fail', 'unverified', 'not-applicable'] as const

/** Result of one criterion in an acceptance conclusion. */
export type CriterionResult = typeof CRITERION_RESULTS[number]

/** One model-supplied criterion result. */
export interface CriterionResultInput {
  /** Criterion this result answers; must exist in the accepted snapshot. */
  readonly criterionId: string
  /** Observed result. */
  readonly result: CriterionResult
  /** Raw tool evidence of this domain backing a pass or a failure. */
  readonly evidenceRefs?: readonly string[]
  /** Why a criterion is not applicable, or how a non-tool requirement was checked. */
  readonly explanation?: string
}

/** One durable criterion result bound to the acceptance that recorded it. */
export interface CriterionResultRecord {
  /** Criterion this result answers. */
  readonly criterionId: string
  /** Observed result. */
  readonly result: CriterionResult
  /** Scope-bound raw tool evidence references. */
  readonly evidenceRefs: readonly string[]
  /** Free-text explanation, when one was supplied. */
  readonly explanation: string | null
}

/** Identity of the criterion a lightweight (no-plan) delegation synthesizes. */
export const MINIMAL_BATCH_CRITERION_ID = 'exit'

/** Identity of the criterion a lightweight (no-plan) global acceptance synthesizes. */
export const MINIMAL_GLOBAL_CRITERION_ID = 'delivery'

/** Longest accepted criterion description, in UTF-8 bytes. */
export const MAX_CRITERION_DESCRIPTION_BYTES = 1024

/** Most criteria one plan, task or batch may carry. */
export const MAX_CRITERIA_PER_SET = 50
