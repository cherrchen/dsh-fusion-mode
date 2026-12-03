/**
 * Compact run controls of the Fusion Lead composer.
 *
 * They sit immediately before the native submit action, so overall Stop and the
 * native Send stay independent operations: the user can always correct the Lead
 * while a Sidekick runs. Every button is a trusted `/fusion` command and is
 * enabled only for the action set the Host's validated projection admits; the
 * client never infers execution eligibility.
 *
 * @module @dsh-fusion-mode/client/controls
 */

import { useRef, useState, type ReactNode } from 'react'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FusionProjectionView } from '@dsh-fusion-mode/contracts'
import { useFusionReadiness, type FusionReadiness } from './connection.ts'
import { useFusionLead } from './projection.ts'
import type { FusionModelCatalogLike } from './catalog.ts'
import { FusionModelMenu, type CommandFeedback } from './control.tsx'

/** Business face of the compact run controls. */
export interface FusionControlsInjected {
  /** Client Session controller. */
  readonly sessions: ISessions
  /** Execute one trusted `/fusion` line in the Lead Session. */
  readonly execute: (line: string) => Promise<CommandFeedback>
  /** Plugin-level readiness: transport, generation and authoritative projection sync. */
  readonly readiness: FusionReadiness | undefined
  /** Load the native model catalog. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
}

/** Full props of the compact controls. */
export type FusionControlsProps =
  PropsRuntime<'conversation.input.right'>
  & PropsLocale<'fusion'>
  & FusionControlsInjected

/**
 * Render the compact Stop / Pause / Resume controls plus the model menu.
 * @param props - composed slot props.
 * @returns the controls, or null for a non-Fusion Session.
 */
export function FusionControls(props: FusionControlsProps): ReactNode {
  const view = useFusionLead(props.sessions, String(props.sessionId))
  if (view === null || !view.present) return null
  return <FusionControlsView key={String(props.sessionId)} {...props} view={view} />
}

/**
 * Connected controls view; the connection hook only runs for a real Fusion Lead.
 * @param props - composed slot props plus the validated view.
 * @returns the controls.
 */
function FusionControlsView(props: FusionControlsProps & { readonly view: FusionProjectionView }): ReactNode {
  const readiness = useFusionReadiness(props.readiness, String(props.sessionId))
  const [error, setError] = useState<string | null>(null)
  const latestCommand = useRef(0)
  // Only a current generation with an authoritative projection sync may write.
  const online = readiness.canWrite && !props.view.sessionArchived
  const can = (action: string): boolean => online && (props.view.legalActions as readonly string[]).includes(action)
  const submit = (line: string): Promise<CommandFeedback> => props.execute(line)
  const submitControl = async (action: 'pause' | 'resume' | 'stop'): Promise<void> => {
    const command = ++latestCommand.current
    setError(null)
    let feedback: CommandFeedback
    try {
      feedback = await submit('/fusion ' + action)
    } catch {
      feedback = { ok: false, text: '' }
    }
    if (!feedback.ok && command === latestCommand.current) setError(feedback.text || props.t('commandFailed'))
  }
  const status = props.view.stopRequested
    ? props.t('statusStopped')
    : props.view.pauseRequested ? props.t('statusPaused') : props.t('statusIdle')
  const hasControls = can('stop') || can('pause') || can('resume')
  return (
    <div data-fusion-controls="" data-fusion-online={String(online)} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {hasControls ? null : <span style={{ fontSize: 11, color: 'var(--dsw-alias-text-secondary)' }}>{status}</span>}
      {can('pause') ? (
        <Tooltip side="top" label={props.t('pause')}>
          <Button size="sm" variant="ghost" data-fusion-action="pause" aria-label={props.t('pause')}
            onClick={() => { void submitControl('pause') }}>❙❙</Button>
        </Tooltip>
      ) : null}
      {can('resume') ? (
        <Tooltip side="top" label={props.t('resume')}>
          <Button size="sm" variant="outline" data-fusion-action="resume" aria-label={props.t('resume')}
            onClick={() => { void submitControl('resume') }}>▶</Button>
        </Tooltip>
      ) : null}
      {can('stop') && !props.view.stopRequested ? (
        <Tooltip side="top" label={props.t('stop')}>
          <Button size="sm" variant="toolbar" data-fusion-action="stop" aria-label={props.t('stop')}
            onClick={() => { void submitControl('stop') }}>■</Button>
        </Tooltip>
      ) : null}
      <FusionModelMenu view={props.view} catalog={props.catalog}
        submit={submit} t={props.t} disabled={!online} />
      {error === null ? null : (
        <span data-fusion-control-error="" role="status" style={{
          position: 'absolute', insetInlineEnd: 0, bottom: 'calc(100% + 6px)', width: 'max-content',
          maxWidth: 'min(24rem, 65vw)', zIndex: 1, pointerEvents: 'none', overflowWrap: 'anywhere',
          padding: '4px 8px', borderRadius: 6, fontSize: 11, border: '1px solid var(--dsw-alias-border-subtle)',
          background: 'var(--dsw-alias-bg-surface)', color: 'var(--dsw-alias-text-primary)',
        }}>{error}</span>
      )}
    </div>
  )
}
