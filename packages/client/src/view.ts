/**
 * Pure presentation helpers of the Fusion client.
 *
 * These functions derive the wording of the status strip from a validated
 * projection. They are kept free of React and native UI packages so the wording
 * contract — a stopped domain never reads as an ordinary approval wait, an
 * uncertain outcome never reads as settled — is testable without a browser.
 *
 * @module @dsh-fusion-mode/client/view
 */

import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import type { en } from './locales.ts'

/** The bound translation function shape the helpers need. */
export type FusionTranslate = (key: keyof typeof en) => string

/**
 * Localized one-line state of the collaboration domain.
 * @param view - validated projection.
 * @param t - localized copy.
 * @returns the user-facing state line.
 */
export function statusTextOf(view: FusionProjectionView, t: FusionTranslate): string {
  if (view.stopRequested || view.phase === 'stopped') return t('statusStopped')
  if (view.convergence === 'uncertain' || view.phase === 'uncertain') return t('statusUncertain')
  if (view.phase === 'paused') return t('statusPaused')
  if (view.phase === 'stopping' || view.phase === 'interrupting') return t('statusInterrupting')
  if (view.approvals.length > 0) return t('statusWaitingApproval')
  if (view.recovery !== null) return t('statusUncertain')
  if (view.phase === 'handoff-pending') return t('statusHandoffPending')
  if (view.phase === 'waiting-approval') return t('statusWaitingApproval')
  if (view.phase === 'sidekick-active') return t('statusSidekickActive')
  if (view.phase === 'lead-active') return t('statusLeadActive')
  if (view.plan !== null && view.plan.total > 0 && view.plan.accepted === view.plan.total) return t('statusWaitingAcceptance')
  return t('statusIdle')
}

/**
 * State-dot semantic of the domain state.
 * @param view - validated projection.
 * @returns the native state dot semantic.
 */
export function dotStateOf(view: FusionProjectionView): 'done' | 'warning' | 'ongoing' | 'error' | 'idle' {
  if (view.stopRequested || view.phase === 'uncertain' || view.convergence === 'uncertain') return 'error'
  if (view.approvals.length > 0 || view.recovery !== null) return 'warning'
  if (view.phase === 'lead-active' || view.phase === 'sidekick-active' || view.phase === 'handoff-pending') return 'ongoing'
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
