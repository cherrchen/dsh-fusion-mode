/**
 * Recovery observation rules of the Fusion client.
 *
 * A recovery confirmation must carry the exact state version the user observed
 * with the case. The client freezes that observation when the case appears: a
 * later state change makes it stale instead of silently rebinding it to the
 * newer version, and the user has to review the refreshed state before the
 * confirmation is offered again.
 *
 * @module @dsh-fusion-preset/client/recovery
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

/**
 * Module-level frozen recovery observations, keyed by Fusion Lead Session.
 *
 * The observation is user-facing evidence, not component state: the dock may
 * unmount the card whenever the projection is momentarily absent, and a fresh
 * component must never silently re-observe a newer state version for the same
 * case. The store keeps one observation per Lead across remounts, replaces it
 * only for a different case or an explicit user refresh, and drops it when the
 * case itself is gone.
 */
export class RecoveryObservationStore {
  private readonly entries = new Map<string, FusionRecoveryObservation>()

  private readonly listeners = new Set<() => void>()

  /**
   * Subscribe to observation changes.
   * @param listener - called after every accepted change.
   * @returns the unsubscribe function.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Read the frozen observation of one Lead.
   * @param leadSessionId - Fusion Lead Session identity.
   * @returns the frozen observation, or null.
   */
  getSnapshot = (leadSessionId: string): FusionRecoveryObservation | null => this.entries.get(leadSessionId) ?? null

  /**
   * Advance the observation of one Lead with the observation rules.
   *
   * The same case keeps its frozen version; a different case starts a fresh
   * observation; no case clears the entry so a later independent case can never
   * inherit a stale freeze.
   * @param leadSessionId - Fusion Lead Session identity.
   * @param caseId - current recovery case identity, or null when none is open.
   * @param stateVersion - aggregate state version of the current projection.
   */
  observe(leadSessionId: string, caseId: string | null, stateVersion: number): void {
    if (caseId === null) {
      if (!this.entries.delete(leadSessionId)) return
      this.notify()
      return
    }
    // A non-null case always yields an observation, so the entry is written
    // unless it already carries exactly this freeze.
    const next = nextRecoveryObservation(caseId, stateVersion, this.entries.get(leadSessionId) ?? null) as FusionRecoveryObservation
    const current = this.entries.get(leadSessionId)
    if (current !== undefined && current.caseId === next.caseId && current.stateVersion === next.stateVersion) return
    this.entries.set(leadSessionId, next)
    this.notify()
  }

  /**
   * Re-freeze the observation of one case at the version the user just reviewed.
   * @param leadSessionId - Fusion Lead Session identity.
   * @param caseId - recovery case the user reviewed.
   * @param stateVersion - aggregate state version the user reviewed.
   */
  refresh(leadSessionId: string, caseId: string, stateVersion: number): void {
    const current = this.entries.get(leadSessionId)
    if (current !== undefined && current.caseId === caseId && current.stateVersion === stateVersion) return
    this.entries.set(leadSessionId, { caseId, stateVersion })
    this.notify()
  }

  /** Discard every observation; used when the owning plugin unmounts. */
  dispose(): void {
    this.entries.clear()
    this.listeners.clear()
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/** Plugin-wide frozen recovery observations. */
export const recoveryObservationStore = new RecoveryObservationStore()
