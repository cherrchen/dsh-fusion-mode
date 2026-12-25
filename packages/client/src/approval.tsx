/**
 * Native presentation of Fusion-held approval occurrences.
 *
 * The card is only a presentation adapter. Authorization and persistence stay
 * in the Fusion Host: every user action submits the same trusted `/fusion`
 * command, carrying the exact durable approval identity and observation token
 * the user observed. The UI never treats a click, a database row or a native
 * element as a settled approval.
 *
 * @module @dsh-fusion-preset/client/approval
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ApprovalCardInput } from '@deepseek-ai/dsh-client-ui-approval/client'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ApprovalView, FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { useFusionLead } from './projection.ts'
import type { CommandFeedback } from './control.tsx'

/** Injected business face of the approval dock. */
export interface FusionApprovalInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Plugin-level readiness credential. */
  readonly readiness: FusionReadiness | undefined
}

/** Full props of the approval input-dock entry. */
export type FusionApprovalsProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'fusion'>
  & PropsRenderFactories
  & FusionApprovalInjected

type Translate = PropsLocale<'fusion'>['t']

interface ApprovalDecision {
  readonly operationLines: readonly string[]
  readonly operationKnown: boolean
  readonly decidable: boolean
  readonly allow: boolean
  readonly deny: boolean
  readonly token: string | null
}

/** Derive what the current projection may lawfully offer for one occurrence. */
export function approvalDecisionOf(approval: ApprovalView, online: boolean, legalActions: readonly string[] = ['approve', 'deny']): ApprovalDecision {
  const operationLines = approval.operationSummary.split('\n').filter(line => line !== '')
  const operationKnown = operationLines.length > 0
  const token = approval.observationToken
  const hostDecision = legalActions.includes('approve') || legalActions.includes('deny')
  const decidable = online && approval.decidable && token !== null && hostDecision
  return {
    operationLines,
    operationKnown,
    token,
    decidable,
    allow: decidable && operationKnown && approval.operationComplete === true && legalActions.includes('approve'),
    deny: decidable && legalActions.includes('deny'),
  }
}

/** Build the bounded native-card input for one complete, decidable occurrence. */
function approvalCardInputOf(approval: ApprovalView, decision: ApprovalDecision, callbacks: {
  readonly allow: () => Promise<void>
  readonly reject: () => Promise<void>
}, t: Translate): ApprovalCardInput {
  const facts = decision.operationLines.join('\n')
  const source = (approval.role === 'sidekick' ? t('sidekickLabel') : t('leadLabel'))
    + (approval.batchId === null ? '' : ' · ' + t('batchLabel') + ' ' + approval.batchId)
  const reason = approval.summary === '' ? '' : t('reasonLabel') + ': ' + approval.summary
  // The facts are the decision object: they stay visible in the description
  // without hover, and inside the warning they are the last paragraph because
  // the native warning styles it as the emphasised one. The model-provided
  // reason is context in the middle, never a replacement of the facts.
  const detail = reason === '' ? source + '\n\n' + facts : source + '\n\n' + reason + '\n\n' + facts
  return {
    requestKey: approval.approvalId + ':' + String(decision.token),
    title: approval.title,
    description: t('operationLabel') + ': ' + facts,
    warning: { label: t('operationLabel'), title: t('operationLabel'), detail },
    subject: { name: approval.role === 'sidekick' ? t('sidekickLabel') : t('leadLabel') },
    // The transient connection or archive state is deliberately absent: it is
    // re-judged inside the decision itself, and the native card only resets its
    // submission latch when a rejected answer can still be answered.
    canAnswer: () => approval.decidable && decision.token !== null,
    onAllow: callbacks.allow,
    onReject: callbacks.reject,
  }
}

/** Style pieces copied as structure/token values from rc.5 ApprovalPanel for the unavoidable deny-only fallback. */
const fallbackCardStyle = {
  overflow: 'hidden',
  width: '100%',
  border: '1px solid var(--dsw-alias-state-warn-secondary)',
  borderRadius: 'var(--dsw-radius-xl)',
  background: 'var(--dsw-specific-input-major)',
  boxShadow: 'var(--dsw-shadow-lv2)',
} as const

/** Fallback card for rows the native factory cannot lawfully make actionable. */
function DenyOnlyApprovalCard({ approval, decision, online, t, decide }: {
  readonly approval: ApprovalView
  readonly decision: ApprovalDecision
  readonly online: boolean
  readonly t: Translate
  readonly decide: (approval: ApprovalView, action: 'approve' | 'deny') => Promise<void>
}): ReactNode {
  const facts = decision.operationKnown ? decision.operationLines : [t('operationUnavailable')]
  return (
    <section data-fusion-approval={approval.approvalId} data-fusion-approval-native-presentation="fallback-deny-only"
      data-fusion-approval-token={decision.token ?? ''} data-fusion-approval-decidable={String(decision.decidable)}
      data-fusion-approval-complete={String(approval.operationComplete === true)} style={fallbackCardStyle}>
      <div style={{ padding: '10px 16px', background: 'var(--dsw-alias-state-warn-tertiary)', color: 'var(--dsw-alias-state-warn-primary)', fontSize: 13, lineHeight: '18px' }}>
        {t('approvalTitle')}
      </div>
      <div style={{ display: 'grid', gap: 6, padding: '12px 16px 0' }}>
        <strong style={{ color: 'var(--dsw-alias-label-primary)', fontSize: 15, lineHeight: '24px' }}>{approval.title}</strong>
        <div data-fusion-approval-operation="" style={{ display: 'grid', gap: 2 }}>
          <span style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>{t('operationLabel')}</span>
          {facts.map((line, index) => (
            <code key={approval.approvalId + ':' + String(index)} data-fusion-approval-fact={String(index)}
              style={{ color: 'var(--dsw-alias-label-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13, lineHeight: '20px' }}>{line}</code>
          ))}
        </div>
        {approval.summary === '' ? null : (
          <span data-fusion-approval-reason="" style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>
            {t('reasonLabel')}: {approval.summary}
          </span>
        )}
        {approval.decidable && online ? null : <span style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>{t('approvalNotDecidable')}</span>}
        <span data-fusion-approval-incomplete="" style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>{t('operationIncomplete')}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 16px' }}>
        <Button size="sm" variant="outline" data-fusion-action="deny" data-fusion-approval-id={approval.approvalId}
          disabled={!decision.deny} onClick={() => { void decide(approval, 'deny').catch(() => undefined) }}>{t('deny')}</Button>
      </div>
    </section>
  )
}

/** Render the approval queue of one validated Fusion projection. */
export function FusionApprovalsView({ view, execute, t, offline, renderFactorySlot }: {
  readonly view: FusionProjectionView
  readonly execute: (line: string) => Promise<CommandFeedback>
  readonly t: Translate
  readonly offline: boolean
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
}): ReactNode {
  const [feedback, setFeedback] = useState('')
  const inFlight = useRef(new Set<string>())
  const latest = useRef({ view, offline })
  useEffect(() => {
    latest.current = { view, offline }
  }, [view, offline])
  if (view.approvals.length === 0) {
    return <span data-fusion-approvals-missing="" style={{ display: 'none' }} />
  }
  const decide = async (approval: ApprovalView, action: 'approve' | 'deny'): Promise<void> => {
    // One submission per occurrence at a time: a double click of the fallback
    // card must not become two durable control commands.
    if (inFlight.current.has(approval.approvalId)) return
    inFlight.current.add(approval.approvalId)
    try {
      // The legality is judged again at click time: a connection or archive
      // flip after the render must never silently settle into a stale click,
      // and the native card only re-enables when the answer rejects.
      const current = latest.current
      const currentApproval = current.view.approvals.find(entry => entry.approvalId === approval.approvalId)
      if (currentApproval === undefined || currentApproval.observationToken !== approval.observationToken) {
        setFeedback(t('approvalNotDecidable'))
        throw new Error(t('approvalNotDecidable'))
      }
      const decision = approvalDecisionOf(currentApproval, !current.offline && !current.view.sessionArchived, current.view.legalActions)
      if (decision.token === null || !decision.decidable || (action === 'approve' && !decision.allow) || (action === 'deny' && !decision.deny)) {
        setFeedback(t('approvalNotDecidable'))
        throw new Error(t('approvalNotDecidable'))
      }
      const result = await execute('/fusion ' + action + ' ' + currentApproval.approvalId + ' ' + decision.token)
      if (!result.ok) {
        setFeedback(result.text)
        throw new Error(result.text)
      }
      setFeedback('')
    } finally {
      inFlight.current.delete(approval.approvalId)
    }
  }
  return (
    <div data-fusion-approvals="" data-fusion-approval-count={String(view.approvals.length)}
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, padding: '0 calc(var(--dsh-composer-side-clearance) + 16px) 8px' }}>
      {view.approvals.map(approval => {
        const decision = approvalDecisionOf(approval, !offline && !view.sessionArchived, view.legalActions)
        // The presentation choice is structural: a transient connection flip
        // must not swap the native card for the fallback and back, because the
        // swap would discard the native submission state with it. The archive
        // state is a stable business fact and stays part of the structure;
        // both are judged again inside the decision itself.
        const structural = approvalDecisionOf(approval, !view.sessionArchived, view.legalActions)
        const native = structural.allow && structural.deny && structural.operationKnown && approval.operationComplete === true
        if (!native) {
          return <DenyOnlyApprovalCard key={approval.approvalId} approval={approval} decision={decision}
            online={!offline && !view.sessionArchived} t={t} decide={decide} />
        }
        const input = approvalCardInputOf(approval, decision, {
          allow: () => decide(approval, 'approve'),
          reject: () => decide(approval, 'deny'),
        }, t)
        return (
          <div key={approval.approvalId} data-fusion-approval={approval.approvalId} style={{ minWidth: 0 }}
            data-fusion-approval-native-presentation="factory"
            data-fusion-approval-token={String(decision.token)}
            data-fusion-approval-decidable={String(decision.decidable)}
            data-fusion-approval-complete="true">
            {renderFactorySlot('conversation.approval.card', input)}
            <span hidden data-fusion-approval-operation="">{decision.operationLines.join('\n')}</span>
            <span hidden data-fusion-approval-reason="">{approval.summary}</span>
          </div>
        )
      })}
      {feedback === '' ? null : <div role="status" data-fusion-message="" style={{ color: 'var(--dsw-alias-label-secondary)' }}>{feedback}</div>}
    </div>
  )
}

/** Connected approval dock entry; hidden for ordinary Sessions. */
export function FusionApprovalsDock(props: FusionApprovalsProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  if (view === null || !view.present) return <span data-fusion-approvals-missing="" style={{ display: 'none' }} />
  return <ConnectedApprovals {...props} view={view} />
}

/** Readiness-gated approval dock. */
function ConnectedApprovals(props: FusionApprovalsProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  return <FusionApprovalsView view={props.view} execute={props.execute} t={props.t}
    offline={!readiness.canWrite} renderFactorySlot={props.renderFactorySlot} />
}
