/**
 * Pure acceptance-result rules.
 *
 * The runtime decides structural legality and evidence eligibility; the Lead
 * decides whether the real work satisfies a criterion. These functions cover
 * the structural half so the transaction can refuse a conclusion that does not
 * answer every criterion, answers an unknown one, hides a mandatory condition
 * behind not-applicable, or claims a pass the results do not support.
 *
 * @module @dsh-fusion-preset/host/domain/acceptance
 */

import type {
  AcceptanceVerdict,
  CriterionRecord,
  CriterionResultInput,
  CriterionResultRecord,
} from '@dsh-fusion-preset/contracts'
import { FusionModeError } from '../errors.ts'

/** One evaluated criterion set. */
export interface EvaluatedCriteria {
  /** Normalized durable results, in criterion order. */
  readonly records: readonly CriterionResultRecord[]
  /** Criteria recorded as failed. */
  readonly failed: readonly string[]
  /** Criteria recorded as unverified. */
  readonly unverified: readonly string[]
}

/**
 * Validate one model-supplied criterion result set against the snapshot it judges.
 * @param criteria - criteria of the judged plan or batch snapshot.
 * @param results - model-supplied results.
 * @param verdict - overall verdict the Lead requested.
 * @param owner - human-readable owner used in error messages.
 * @returns the normalized durable results and the failing/unverified identities.
 * @throws {FusionModeError} INVALID_ARGUMENT for a structurally illegal conclusion.
 */
export function evaluateCriteria(
  criteria: readonly CriterionRecord[],
  results: readonly CriterionResultInput[],
  verdict: AcceptanceVerdict,
  owner: string,
): EvaluatedCriteria {
  const byId = new Map(criteria.map(criterion => [criterion.criterionId, criterion]))
  const answered = new Map<string, CriterionResultInput>()
  for (const result of results) {
    const criterionId = result.criterionId.trim()
    const criterion = byId.get(criterionId)
    if (criterion === undefined) throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterionId + ' does not belong to ' + owner)
    if (answered.has(criterionId)) throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterionId + ' is reported twice')
    answered.set(criterionId, result)
  }
  const missing = criteria.filter(criterion => !answered.has(criterion.criterionId)).map(criterion => criterion.criterionId)
  if (missing.length > 0) throw new FusionModeError('INVALID_ARGUMENT', 'the conclusion does not report criteria: ' + missing.join(', '))

  const records: CriterionResultRecord[] = []
  const failed: string[] = []
  const unverified: string[] = []
  for (const criterion of criteria) {
    const result = answered.get(criterion.criterionId)!
    const evidenceRefs = result.evidenceRefs ?? []
    if (new Set(evidenceRefs).size !== evidenceRefs.length) throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterion.criterionId + ' repeats an evidence reference')
    const explanation = result.explanation?.trim() ?? ''
    if (result.result === 'not-applicable' && criterion.required) {
      throw new FusionModeError('INVALID_ARGUMENT', 'required criterion ' + criterion.criterionId + ' cannot be marked not-applicable; revise the plan or batch contract instead')
    }
    if (result.result === 'pass') {
      if (criterion.evidenceRequired && evidenceRefs.length === 0) {
        throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterion.criterionId + ' requires raw tool evidence for a pass')
      }
      if (!criterion.evidenceRequired && explanation.length === 0) {
        throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterion.criterionId + ' needs an explanation because it cannot be proven by tool evidence')
      }
    }
    if ((result.result === 'unverified' || result.result === 'not-applicable') && explanation.length === 0) {
      throw new FusionModeError('INVALID_ARGUMENT', 'criterion ' + criterion.criterionId + ' needs an explanation when it is ' + result.result)
    }
    if (result.result === 'fail') failed.push(criterion.criterionId)
    if (result.result === 'unverified') unverified.push(criterion.criterionId)
    records.push({
      criterionId: criterion.criterionId,
      result: result.result,
      evidenceRefs,
      explanation: explanation.length === 0 ? null : explanation,
    })
  }
  if (verdict === 'pass') {
    const blocked = criteria.filter(criterion => criterion.required && answered.get(criterion.criterionId)!.result !== 'pass').map(criterion => criterion.criterionId)
    if (blocked.length > 0) throw new FusionModeError('INVALID_STATE', 'a pass conclusion still has required criteria that are not passed: ' + blocked.join(', '))
    if (failed.length > 0) throw new FusionModeError('INVALID_STATE', 'a pass conclusion still reports failed criteria: ' + failed.join(', '))
  } else if (failed.length === 0 && unverified.length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', 'a fail conclusion must record at least one failed or unverified criterion; mark the condition honestly instead of failing the whole set')
  }
  return { records, failed, unverified }
}

/**
 * Read the criteria a verdict must cover, in declaration order.
 * @param criteria - judged criteria.
 * @returns the criterion identities.
 */
export function criterionIds(criteria: readonly CriterionRecord[]): readonly string[] {
  return criteria.map(criterion => criterion.criterionId)
}
