/**
 * Command mapping of the session-only model menu.
 *
 * The menu renders two layers: the role's configured model and the effort its
 * model really offers. Model and effort are separate entries, so their ids have
 * to carry different field counts; this module is the single place that turns an
 * id back into the trusted command line, which keeps the parsing rules testable
 * without a browser.
 *
 * @module @dsh-fusion-mode/client/menu
 */

import type { FusionRoutingView } from '@dsh-fusion-mode/contracts'

/** One resolved menu selection. */
export type FusionMenuCommand =
  | { readonly kind: 'command'; readonly line: string }
  | { readonly kind: 'refused'; readonly reason: 'no-model' }
  | { readonly kind: 'ignore' }

/** Build the id of one role's model entry. */
export function modelMenuItemId(role: 'lead' | 'sidekick', provider: string, model: string): string {
  return 'model|' + role + '|' + encodeURIComponent(provider) + '|' + encodeURIComponent(model)
}

/** Build the id of one role's effort entry; an empty effort means the model default. */
export function effortMenuItemId(role: 'lead' | 'sidekick', effort: string): string {
  // Five segments, so the same parser reads both entry kinds: the effort lives
  // in the last segment and provider/model stay empty.
  return 'effort|' + role + '|||' + encodeURIComponent(effort)
}

/**
 * Resolve one menu id into the trusted command line it submits.
 * @param id - stable menu entry id produced by the builders above.
 * @param routing - the Session's current configured routes.
 * @returns the command, a refusal, or an ignored id.
 */
export function modelMenuCommandOf(id: string, routing: FusionRoutingView): FusionMenuCommand {
  const [kind, role, provider, model, effortRaw] = id.split('|')
  if (kind === 'reset') return { kind: 'command', line: '/fusion route-reset' }
  if (role !== 'lead' && role !== 'sidekick') return { kind: 'ignore' }
  if (kind === 'model') {
    if (provider === undefined || model === undefined || provider === '' || model === '') return { kind: 'ignore' }
    // The Host keeps the configured effort when the new model still offers it
    // and otherwise applies the model default.
    return { kind: 'command', line: '/fusion route ' + role + ' ' + decodeURIComponent(provider) + ' ' + decodeURIComponent(model) }
  }
  if (kind === 'effort') {
    const configured = routing[role]
    if (configured === null) return { kind: 'refused', reason: 'no-model' }
    const effort = effortRaw === undefined ? '' : decodeURIComponent(effortRaw)
    // A lone '-' explicitly asks the Host for the model default effort; an
    // omitted effort would keep the current one instead.
    return {
      kind: 'command',
      line: '/fusion route ' + role + ' ' + configured.provider + ' ' + configured.model + ' ' + (effort === '' ? '-' : effort),
    }
  }
  return { kind: 'ignore' }
}
