/**
 * Criterion-level re-verification rules (PF-07).
 *
 * A failed or unverified criterion must be genuinely verified again before a
 * later pass may claim it. "Verified again" is an evidence identity question,
 * not a timestamp comparison: evidence proves new work only when the native
 * call itself occurred after the failed conclusion, when that call is
 * attributable to the re-verified scope, and when the call's occurrence was
 * actually observed. A successful call made before the failure whose result
 * settled afterwards — or a row completed later — never proves the retry.
 *
 * The boundaries are derived from the persisted acceptance history, so the rule
 * is reconstructible from the single acceptance authority instead of a second
 * bookkeeping table.
 *
 * @module @dsh-fusion-preset/host/domain/reverification
 */

import type { AcceptanceRecord, CriterionRecord, CriterionResultRecord, ToolEvidenceRecord } from '@dsh-fusion-preset/contracts'

/** One criterion whose earlier conclusion requires a fresh verification. */
export interface CriterionReverificationBoundary {
  /** Criterion identity inside the judged snapshot. */
  readonly criterionId: string
  /** UTC ISO time of the latest conclusion that failed or left it unverified. */
  readonly failedAt: string
  /** Identity of that conclusion, retained for audit references. */
  readonly acceptanceId: string
  /** Revision the failed conclusion judged, when the snapshot carried one. */
  readonly revision: number | null
}

/**
 * Derive the per-criterion re-verification boundaries of one judged scope.
 *
 * Only conclusions of the same kind participate: a batch acceptance is
 * re-verified against earlier batch conclusions of that batch, and a global
 * acceptance against earlier global conclusions of that user task. The latest
 * failing conclusion of each criterion wins. A run of failed conclusions never
 * shrinks a boundary back in time.
 * @param acceptances - conclusions of the scope, in creation order.
 * @param kind - the scope being judged.
 * @param batchId - the judged batch, required when `kind` is `batch`.
 * @returns the boundaries keyed by criterion identity; unaffected criteria are absent.
 */
export function criterionReverificationBoundaries(
  acceptances: readonly AcceptanceRecord[],
  kind: 'batch' | 'global',
  batchId?: string,
): Map<string, CriterionReverificationBoundary> {
  const boundaries = new Map<string, CriterionReverificationBoundary>()
  for (const acceptance of acceptances) {
    if (acceptance.kind !== kind) continue
    if (kind === 'batch' && (batchId === undefined || acceptance.batchId === null || String(acceptance.batchId) !== batchId)) continue
    if (acceptance.verdict !== 'fail') continue
    const revision = kind === 'batch' ? acceptance.batchRevision : acceptance.planRevision
    for (const result of acceptance.criteria) {
      if (result.result !== 'fail' && result.result !== 'unverified') continue
      const previous = boundaries.get(result.criterionId)
      if (previous !== undefined && previous.failedAt >= acceptance.createdAt) continue
      boundaries.set(result.criterionId, {
        criterionId: result.criterionId,
        failedAt: acceptance.createdAt,
        acceptanceId: acceptance.acceptanceId,
        revision,
      })
    }
  }
  return boundaries
}

/**
 * Whether one evidence record proves work that happened after a boundary.
 *
 * The call-occurrence time is the only admissible clock. A record whose row was
 * created by a late result — no call event was ever observed — cannot prove
 * when the work happened and is refused rather than assumed fresh. The row's
 * `updatedAt` is deliberately not consulted: completing or re-recording a
 * record does not make its work newer.
 * @param evidence - raw work evidence record.
 * @param boundary - the failed criterion conclusion it must answer.
 * @returns whether the call provably occurred after the failed conclusion.
 */
export function evidenceOccurredAfter(evidence: ToolEvidenceRecord, boundary: CriterionReverificationBoundary): boolean {
  if (evidence.callEventSeq === null) return false
  return evidence.createdAt > boundary.failedAt
}

/**
 * Whether one evidence record may answer a batch criterion's re-verification.
 *
 * Evidence produced inside the judged batch is directly attributable. Work the
 * Lead produced itself in the same user task is attributable to the Lead's own
 * repair. Evidence of another batch of the same user task is a fact the Lead may
 * read, but sharing a user task does not make it work done for this batch.
 * @param evidence - raw work evidence record.
 * @param batchId - judged batch identity.
 * @param leadSessionId - Lead Session of the collaboration domain.
 * @returns whether the record can prove this batch's re-verification.
 */
export function evidenceBelongsToBatchReverification(
  evidence: ToolEvidenceRecord,
  batchId: string,
  leadSessionId: string,
): boolean {
  if (evidence.batchId !== null && String(evidence.batchId) === batchId) return true
  return evidence.sourceRole === 'lead' && String(evidence.nativeSessionId) === leadSessionId
}

/**
 * List the passing criteria that still lack their required fresh verification.
 *
 * Only tool-proven criteria are machine-checked: a criterion that is verified by
 * an honest Lead statement carries no raw evidence to time, and inventing one is
 * worse than accepting the statement the acceptance already requires.
 * @param criteria - criteria of the judged snapshot.
 * @param results - normalized criterion results of the conclusion being written.
 * @param boundaries - re-verification boundaries of the judged scope.
 * @param reverified - criterion identities proven by fresh attributable evidence.
 * @returns the criterion identities a pass cannot claim yet.
 */
export function unverifiedAfterFailure(
  criteria: readonly CriterionRecord[],
  results: readonly CriterionResultRecord[],
  boundaries: ReadonlyMap<string, CriterionReverificationBoundary>,
  reverified: ReadonlySet<string>,
): readonly string[] {
  const unverified: string[] = []
  const byId = new Map(criteria.map(criterion => [criterion.criterionId, criterion]))
  for (const result of results) {
    if (result.result !== 'pass') continue
    if (!boundaries.has(result.criterionId)) continue
    const criterion = byId.get(result.criterionId)
    if (criterion === undefined || !criterion.evidenceRequired) continue
    if (!reverified.has(result.criterionId)) unverified.push(result.criterionId)
  }
  return unverified
}
