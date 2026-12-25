/**
 * Native-style presentation of one durable Fusion Recovery case.
 *
 * Recovery is a persistent business object, not a native model question. This
 * card only presents the authoritative case and submits the exact observed
 * case/state-version pair through the trusted Host command path.
 *
 * @module @dsh-fusion-preset/client/recovery-card
 */

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { useFusionLead } from './projection.ts'
import { recoveryDecisionOf, recoveryObservationStore } from './recovery.ts'
import type { CommandFeedback } from './control.tsx'

/** Injected business face of the Recovery dock. */
export interface FusionRecoveryInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Plugin-level readiness credential. */
  readonly readiness: FusionReadiness | undefined
}

/** Full props of the Recovery input-dock entry. */
export type FusionRecoveryProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'fusion'>
  & FusionRecoveryInjected

type Translate = PropsLocale<'fusion'>['t']

/** Render one durable Recovery case in the native action-card hierarchy. */
export function FusionRecoveryCard({ view, execute, t, offline }: {
  readonly view: FusionProjectionView
  readonly execute: (line: string) => Promise<CommandFeedback>
  readonly t: Translate
  readonly offline: boolean
}): ReactNode {
  const recovery = view.recovery
  // The frozen observation is evidence of what the user saw, not component
  // state: it lives in the module-level store so an unmounting dock cannot
  // silently rebind a stale confirmation to a newer state version.
  const getSnapshot = useCallback(() => recoveryObservationStore.getSnapshot(view.leadSessionId), [view.leadSessionId])
  const observedRecovery = useSyncExternalStore(recoveryObservationStore.subscribe, getSnapshot, getSnapshot)
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    recoveryObservationStore.observe(view.leadSessionId, recovery?.caseId ?? null, view.stateVersion)
  }, [view.leadSessionId, recovery?.caseId, view.stateVersion])
  if (recovery === null) return <span data-fusion-recovery-missing="" style={{ display: 'none' }} />
  const recoveryDecision = recoveryDecisionOf(recovery.caseId, view.stateVersion, observedRecovery, !offline && !view.sessionArchived && view.legalActions.includes('recover'))
  const confirm = async (): Promise<void> => {
    if (!recoveryDecision.canConfirm || recoveryDecision.observation === null) return
    const result = await execute('/fusion recover ' + recoveryDecision.observation.caseId + ' ' + String(recoveryDecision.observation.stateVersion))
    setFeedback(result.ok ? '' : result.text)
  }
  return (
    <section data-fusion-recovery={recovery.caseId} data-fusion-recovery-stale={String(recoveryDecision.stale)}
      data-fusion-recovery-observed={String(observedRecovery?.stateVersion ?? '')} style={{
        overflow: 'hidden', width: '100%', border: '1px solid var(--dsw-alias-state-warn-secondary)',
        borderRadius: 'var(--dsw-radius-xl)', background: 'var(--dsw-specific-input-major)', boxShadow: 'var(--dsw-shadow-lv2)',
      }}>
      <div style={{ padding: '10px 16px', background: 'var(--dsw-alias-state-warn-tertiary)', color: 'var(--dsw-alias-state-warn-primary)', fontSize: 13, lineHeight: '18px' }}>
        {t('recoveryTitle')}
      </div>
      <div style={{ display: 'grid', gap: 6, padding: '12px 16px 0' }}>
        <strong style={{ color: 'var(--dsw-alias-label-primary)', fontSize: 15, lineHeight: '24px', minWidth: 0, overflowWrap: 'anywhere' }}>{recovery.summary}</strong>
        <span data-fusion-recovery-summary="" style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: '20px' }}>
          {recovery.reasonCode}
        </span>
        <span data-fusion-recovery-observed-label="" style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>
          {t('recoveryObserved')} {observedRecovery === null ? t('unknown') : observedRecovery.stateVersion}
        </span>
        {recoveryDecision.stale ? (
          <span role="status" data-fusion-recovery-stale-notice="" style={{ color: 'var(--dsw-alias-state-warn-primary)', fontSize: 13 }}>
            {t('recoveryStale')}
          </span>
        ) : null}
        <span style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>{t('recoveryHint')}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 16px' }}>
        {recoveryDecision.stale ? (
          <Button size="sm" variant="outline" data-fusion-action="recover-refresh" disabled={offline || view.sessionArchived}
            onClick={() => { recoveryObservationStore.refresh(view.leadSessionId, recovery.caseId, view.stateVersion) }}>
            {t('recoveryRefresh')}
          </Button>
        ) : null}
        <Button size="sm" variant="primary" data-fusion-action="recover" disabled={!recoveryDecision.canConfirm}
          onClick={() => { void confirm() }}>{t('confirmRecovery')}</Button>
      </div>
      {feedback === '' ? null : <div role="status" data-fusion-message="" style={{ padding: '0 16px 12px', color: 'var(--dsw-alias-label-secondary)' }}>{feedback}</div>}
    </section>
  )
}

/** Connected Recovery dock entry; hidden for ordinary Sessions and when no case exists. */
export function FusionRecoveryDock(props: FusionRecoveryProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  // A case that is gone clears its frozen observation even while the card
  // itself is unmounted, so no later case can inherit the freeze.
  useEffect(() => {
    if (view !== null && view.recovery === null) recoveryObservationStore.observe(view.leadSessionId, null, view.stateVersion)
  }, [view])
  if (view === null || !view.present || view.recovery === null) return <span data-fusion-recovery-missing="" style={{ display: 'none' }} />
  return <ConnectedRecovery {...props} view={view} />
}

/** Readiness-gated Recovery surface. */
function ConnectedRecovery(props: FusionRecoveryProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  return (
    <div style={{ padding: '0 calc(var(--dsh-composer-side-clearance) + 16px) 8px' }}>
      <FusionRecoveryCard view={props.view} execute={props.execute} t={props.t} offline={!readiness.canWrite} />
    </div>
  )
}
