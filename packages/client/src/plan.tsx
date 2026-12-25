/**
 * Fusion-owned read-only Global Plan dock entry.
 *
 * The structure and tokens are a bounded P3 replication of the exact rc.5
 * native `TodoPanel` (`dsh-client-ui-conversation`, MIT). Only presentation is
 * replicated: the data remain the Fusion Host's Global Plan projection and no
 * native Todo storage, mutation or business lifecycle is used.
 *
 * @module @dsh-fusion-preset/client/plan
 */

import { useState, type CSSProperties, type ReactNode } from 'react'
import { IconChecklistOutlineRegular, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionPlanTaskView, FusionProjectionView } from '@dsh-fusion-preset/contracts'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { useFusionLead } from './projection.ts'

/** Injected business face of the plan dock. */
export interface FusionPlanInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
}

/** Full props of the Global Plan input-dock entry. */
export type FusionPlanProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'fusion'>
  & FusionPlanInjected

type Translate = PropsLocale<'fusion'>['t']

export const inputDockPanelStyle: CSSProperties = {
  boxSizing: 'border-box',
  flex: 'none',
  overflow: 'hidden',
  margin: '0 auto',
  width: 'calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset))',
  maxWidth: 'calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset))',
  border: 0,
  borderRadius: 'var(--dsw-radius-lg)',
  background: 'var(--dsw-specific-menu)',
  backdropFilter: 'var(--dsw-menu-backdrop-filter)',
  boxShadow: 'var(--dsw-elevation-panel)',
  '--dsw-elevation-stroke-color': 'var(--dsw-alias-border-l1)',
  '--dsh-scrollbar-thumb': 'var(--dsw-alias-scrollbar-bg-l2)',
  '--dsh-scrollbar-thumb-hover': 'var(--dsw-alias-scrollbar-hover-l2)',
} as CSSProperties

/** Label one durable Plan status without inventing a new state machine. */
function planStatusLabel(status: FusionPlanTaskView['status'], t: Translate): string {
  if (status === 'accepted') return t('planAccepted')
  if (status === 'implemented') return t('planImplemented')
  if (status === 'running') return t('planRunning')
  if (status === 'blocked') return t('planBlocked')
  if (status === 'cancelled') return t('planCancelled')
  if (status === 'superseded') return t('planSuperseded')
  return t('planPending')
}

/** Map the Fusion task lifecycle onto the native TodoPanel's three-state dot vocabulary. */
function dotOf(status: FusionPlanTaskView['status']): 'done' | 'ongoing' | 'idle' {
  if (status === 'accepted') return 'done'
  if (status === 'running' || status === 'implemented') return 'ongoing'
  return 'idle'
}

/** Read-only Global Plan panel; absent or empty effective Plans render no 0/0 shell. */
export function FusionGlobalPlanPanel({ view, t }: {
  readonly view: FusionProjectionView
  readonly t: Translate
}): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const plan = view.plan
  if (plan === null || plan.total === 0) return <span data-fusion-global-plan-missing="" style={{ display: 'none' }} />
  // The pending-global wording is honest only while the user task is still
  // active: the Host clears activeUserTaskId when the accepted task is finally
  // delivered, but the durable plan rows stay readable afterwards.
  const awaitingGlobal = plan.accepted === plan.total && plan.total > 0 && view.userTaskId !== null
  return (
    <section data-fusion-global-plan="" data-fusion-plan-accepted={String(plan.accepted)}
      data-fusion-plan-total={String(plan.total)} data-fusion-plan-revision={String(plan.revision)}
      data-fusion-plan-expanded={String(expanded)} style={inputDockPanelStyle}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '6px 12px' }}>
        <button type="button" data-fusion-action="toggle-plan" aria-expanded={expanded}
          onClick={() => { setExpanded(current => !current) }}
          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: 0, border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}>
          <span style={{ display: 'grid', flex: 'none', placeItems: 'center', color: 'var(--dsw-alias-label-tertiary)' }}>
            <IconChecklistOutlineRegular />
          </span>
          <span style={{ flex: 'none', fontSize: 13, lineHeight: '24px', fontWeight: 500, color: 'var(--dsw-alias-label-primary)' }}>
            {t('plan')}
          </span>
          <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', fontSize: 13, lineHeight: '20px', fontWeight: 400, color: 'var(--dsw-alias-label-tertiary)', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {plan.accepted}/{plan.total} {t('planCompleted')}{awaitingGlobal ? ' · ' + t('planAwaitingGlobal') : ''}
          </span>
          <span style={{ display: 'grid', flex: 'none', placeItems: 'center', color: 'var(--dsw-alias-label-tertiary)' }}>
            {expanded ? <IconChevronDownOutlineRegular /> : <IconChevronUpOutlineRegular />}
          </span>
        </button>
        {expanded ? (
          <ul data-fusion-plan-tasks="" style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, listStyle: 'none', maxHeight: 180, overflowY: 'auto' }}>
            {plan.tasks.map(task => (
              <li key={task.taskId} data-fusion-plan-task={task.taskId} data-fusion-plan-task-status={task.status}
                style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' }}>
                <span style={{ display: 'grid', flex: 'none', placeItems: 'center', width: 16, height: 16 }}>
                  <StateDot state={dotOf(task.status)} />
                </span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {task.title} — {planStatusLabel(task.status, t)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

/** Connected Global Plan dock entry; hidden for ordinary Sessions and blank Hero state. */
export function FusionGlobalPlanDock(props: FusionPlanProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  if (view === null || !view.present || view.plan === null || view.plan.total === 0) {
    return <span data-fusion-global-plan-missing="" style={{ display: 'none' }} />
  }
  return <FusionGlobalPlanPanel view={view} t={props.t} />
}
