/**
 * Recovery observation rules of the Fusion client.
 *
 * A recovery confirmation must carry the exact state version the user observed
 * with the case. The client freezes that observation when the case appears: a
 * later state change makes it stale instead of silently rebinding it to the
 * newer version, and the user has to review the refreshed state before the
 * confirmation is offered again.
 *
 * @module @dsh-fusion-mode/client/recovery
 */

/** The case and state version one user actually observed. */
export interface FusionRecoveryObservation {
  /** Recovery case identity the user saw. */
  readonly caseId: string
  /** Aggregate state version the projection carried when it was observed. */
  readonly stateVersion: number
}

/** What the confirmation control may do right now. */
export interface FusionRecoveryDecision {
  /** The frozen observation, or null when there is no case. */
  readonly observation: FusionRecoveryObservation | null
  /** Whether the collaboration state changed after the observation. */
  readonly stale: boolean
  /** Whether the confirmation may be submitted. */
  readonly canConfirm: boolean
}

/**
 * Keep or replace the frozen observation of one recovery case.
 *
 * A different case starts a new observation; the same case keeps the version
 * the user saw even when the projection moves on, which is what makes a stale
 * observation detectable instead of silently upgraded.
 * @param caseId - current recovery case identity, or null when none is open.
 * @param stateVersion - aggregate state version of the current projection.
 * @param observed - observation already frozen for this surface.
 * @returns the observation to keep, a fresh one for a new case, or null.
 */
export function nextRecoveryObservation(
  caseId: string | null,
  stateVersion: number,
  observed: FusionRecoveryObservation | null,
): FusionRecoveryObservation | null {
  if (caseId === null) return null
  if (observed !== null && observed.caseId === caseId) return observed
  return { caseId, stateVersion }
}

/**
 * Decide what the recovery confirmation may do with the frozen observation.
 * @param caseId - current recovery case identity, or null when none is open.
 * @param stateVersion - aggregate state version of the current projection.
 * @param observed - observation frozen when the case appeared.
 * @param canDecide - whether the connection currently admits a decision.
 * @returns the observation, its staleness and whether confirmation is offered.
 */
export function recoveryDecisionOf(
  caseId: string | null,
  stateVersion: number,
  observed: FusionRecoveryObservation | null,
  canDecide: boolean,
): FusionRecoveryDecision {
  if (caseId === null || observed === null) return { observation: null, stale: false, canConfirm: false }
  const stale = observed.caseId !== caseId || observed.stateVersion !== stateVersion
  return { observation: observed, stale, canConfirm: canDecide && !stale }
}
