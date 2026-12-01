/**
 * M7-IRF Recovery observation rules (E1).
 *
 * The panel binds the recovery case and the aggregate state version the user
 * actually observed. A later state change must make that observation stale —
 * never silently rebind it — so the user has to review the refreshed state
 * before the confirmation is offered again.
 *
 * @module tests/unit/m7-recovery
 */

import { describe, expect, it } from 'vitest'
import { nextRecoveryObservation, recoveryDecisionOf } from '../../packages/client/src/recovery.ts'

describe('M7-IRF recovery observation (E1)', () => {
  it('freezes the version observed with the case and survives a later state change', () => {
    const first = nextRecoveryObservation('case-1', 7, null)
    expect(first).toEqual({ caseId: 'case-1', stateVersion: 7 })
    // A newer projection does not upgrade the observation.
    expect(nextRecoveryObservation('case-1', 8, first)).toEqual({ caseId: 'case-1', stateVersion: 7 })
    // A different case starts a fresh observation.
    expect(nextRecoveryObservation('case-2', 9, first)).toEqual({ caseId: 'case-2', stateVersion: 9 })
    expect(nextRecoveryObservation(null, 9, first)).toBeNull()
  })

  it('offers the confirmation only for a fresh observed case while connected', () => {
    const observed = { caseId: 'case-1', stateVersion: 7 }
    expect(recoveryDecisionOf('case-1', 7, observed, true)).toEqual({ observation: observed, stale: false, canConfirm: true })
    // State moved after the observation: stale and not confirmable.
    expect(recoveryDecisionOf('case-1', 8, observed, true)).toEqual({ observation: observed, stale: true, canConfirm: false })
    // ... and an offline connection refuses it even when fresh.
    expect(recoveryDecisionOf('case-1', 7, observed, false)).toEqual({ observation: observed, stale: false, canConfirm: false })
  })

  it('never binds an old observation to a new case', () => {
    const observed = { caseId: 'case-old', stateVersion: 3 }
    expect(recoveryDecisionOf('case-new', 3, observed, true)).toEqual({ observation: observed, stale: true, canConfirm: false })
    expect(recoveryDecisionOf(null, 3, observed, true)).toEqual({ observation: null, stale: false, canConfirm: false })
    expect(recoveryDecisionOf('case-new', 3, null, true)).toEqual({ observation: null, stale: false, canConfirm: false })
  })
})
