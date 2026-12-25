/**
 * Pure presentation helpers of the Fusion client.
 *
 * These functions derive the wording of the status strip from a validated
 * projection. They are kept free of React and native UI packages so the wording
 * contract — a stopped domain never reads as an ordinary approval wait, an
 * uncertain outcome never reads as settled — is testable without a browser.
 *
 * @module @dsh-fusion-preset/client/view
 */

import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { en } from './locales.ts'

/** The bound translation function shape the helpers need. */
export type FusionTranslate = (key: keyof typeof en) => string

/**
 * Canonical status key of the collaboration domain.
 *
 * Wording and the StateDot both derive from this single precedence chain, so
 * they can never describe two different states.
 * @param view - validated projection.
 * @returns the localization key of the current status.
 */
export function statusKeyOf(view: FusionProjectionView): keyof typeof en {
  if (view.convergence === 'uncertain' || view.phase === 'uncertain' || view.recovery !== null) return 'statusUncertain'
  if (view.phase === 'stopping' || view.phase === 'interrupting' || (view.stopRequested && view.convergence === 'cancel-requested')) return 'statusInterrupting'
  if (view.stopRequested || view.phase === 'stopped') return 'statusStopped'
  if (view.phase === 'paused') return 'statusPaused'
  if (view.approvals.length > 0 || view.phase === 'waiting-approval' || view.sidekickActivity === 'waiting-approval') return 'statusWaitingApproval'
  if (view.phase === 'handoff-pending') return 'statusHandoffPending'
  if (view.sidekickActivity === 'running') return 'statusSidekickActive'
  if (view.leadActivity === 'running') return 'statusLeadActive'
  if (view.userTaskId !== null) {
    if (view.leadActivity === 'unknown' || view.sidekickActivity === 'unknown') return 'statusUnknown'
    if (view.plan !== null && view.plan.total > 0 && view.plan.accepted === view.plan.total) return 'statusWaitingAcceptance'
    return 'statusTaskPending'
  }
  return view.userTaskCompleted === true ? 'statusTaskCompleted' : 'statusIdle'
}

/**
 * Localized one-line state of the collaboration domain.
 * @param view - validated projection.
 * @param t - localized copy.
 * @returns the user-facing state line.
 */
export function statusTextOf(view: FusionProjectionView, t: FusionTranslate): string {
  return t(statusKeyOf(view))
}

/**
 * State-dot semantic of the domain state.
 * @param view - validated projection.
 * @returns the native state dot semantic.
 */
export function dotStateOf(view: FusionProjectionView): 'done' | 'warning' | 'ongoing' | 'error' | 'idle' {
  const key = statusKeyOf(view)
  if (key === 'statusLeadActive' || key === 'statusSidekickActive' || key === 'statusHandoffPending' || key === 'statusInterrupting') return 'ongoing'
  if (key === 'statusWaitingApproval' || key === 'statusUncertain' || key === 'statusUnknown') return 'warning'
  if (key === 'statusTaskCompleted') return 'done'
  return 'idle'
}

/**
 * Localized role label of one native activity value.
 * @param activity - projection activity.
 * @param t - localized copy.
 * @returns the user-facing activity label.
 */
export function activityLabelOf(activity: string | null, t: FusionTranslate): string {
  if (activity === 'running') return t('statusRunning')
  if (activity === 'idle') return t('statusIdle')
  if (activity === 'waiting-approval') return t('statusWaitingApproval')
  if (activity === 'ended') return t('statusEnded')
  return t('statusUnknown')
}
