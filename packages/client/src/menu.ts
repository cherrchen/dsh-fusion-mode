/**
 * Trusted command mapping of the Sidekick rows inside the native Model Selector.
 *
 * ADR-0037 keeps the native Session Model Selection as the Lead's only
 * configuration authority and gives the Fusion Host the Sidekick authority.
 * These helpers therefore produce only Sidekick commands: a model choice
 * writes `/fusion route sidekick`, an effort choice writes the same route with
 * the chosen effort, and Reset names the Sidekick explicitly. The Lead has no
 * Fusion command here at all; the native Model/Effort rows own it.
 *
 * @module @dsh-fusion-preset/client/menu
 */

import type { ModelRoute } from '@dsh-fusion-preset/contracts'

/** A complete configured Sidekick route the command builders need. */
export type ConfiguredSidekickRoute = ModelRoute & { readonly provider: string; readonly model: string }

/**
 * Build the command that selects one Sidekick model.
 *
 * The Host owns provider/model validation and keeps the configured effort when
 * the new model still offers it; the client never substitutes a route.
 * @param provider - native catalog provider route key.
 * @param model - native catalog model id.
 * @returns the trusted command line.
 */
export function sidekickModelCommand(provider: string, model: string): string {
  return '/fusion route sidekick ' + provider + ' ' + model
}

/**
 * Build the command that selects one Sidekick effort.
 *
 * `undefined` asks the Host for the model's own default effort (the `-` marker);
 * an omitted effort would instead keep the previously configured one. The
 * caller only offers this choice once a complete Sidekick model is configured.
 * @param route - complete configured Sidekick route.
 * @param effort - chosen effort id, or undefined for the model default.
 * @returns the trusted command line.
 */
export function sidekickEffortCommand(route: ConfiguredSidekickRoute, effort: string | undefined): string {
  return '/fusion route sidekick ' + route.provider + ' ' + route.model + ' ' + (effort === undefined ? '-' : effort)
}

/**
 * Build the command that resets the Sidekick to the deployment default.
 * @returns the trusted command line.
 */
export function sidekickResetCommand(): string {
  return '/fusion route-reset sidekick'
}
