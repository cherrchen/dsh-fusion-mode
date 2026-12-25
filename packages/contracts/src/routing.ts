/**
 * Model-route rules shared by the host service, the coordinator and the tests.
 *
 * A route is a partial selection: an omitted field means "inherit from the base
 * route of the role". Resolution is explicit and happens once per activation; a
 * missing provider or model is a configuration error, never a silent fallback to
 * another provider. The snapshot recorded at delegation is what a same-batch
 * resume runs under, so routing never changes in the middle of a batch.
 *
 * @module @dsh-fusion-preset/contracts/routing
 */

import type { ModelRoute } from './domain.ts'

/** The declared routing configuration of the two roles. */
export interface FusionRoutingConfig {
  /** Lead route derived from the native Session model selection when one is known; never an independent Fusion authority. */
  readonly lead?: ModelRoute
  /** Sidekick route; omitted fields inherit the resolved Lead snapshot. */
  readonly sidekick?: ModelRoute
}

/**
 * Merge a partial route over a base route.
 * @param base - route whose values are inherited.
 * @param override - route whose defined fields win.
 * @returns the merged route.
 */
export function mergeRoutes(base: ModelRoute, override: ModelRoute): ModelRoute {
  return {
    ...base.provider === undefined ? {} : { provider: base.provider },
    ...base.model === undefined ? {} : { model: base.model },
    ...base.reasoningEffort === undefined ? {} : { reasoningEffort: base.reasoningEffort },
    ...override.provider === undefined ? {} : { provider: override.provider },
    ...override.model === undefined ? {} : { model: override.model },
    ...override.reasoningEffort === undefined ? {} : { reasoningEffort: override.reasoningEffort },
  }
}

/**
 * Whether a route names both a provider and a model.
 * @param route - route to test.
 * @returns whether the route is a complete native selection.
 */
export function isCompleteRoute(route: ModelRoute): boolean {
  return route.provider !== undefined && route.model !== undefined
}

/**
 * Structural equality of two routes.
 * @param left - first route.
 * @param right - second route.
 * @returns whether every field is equal.
 */
export function routesEqual(left: ModelRoute, right: ModelRoute): boolean {
  return left.provider === right.provider && left.model === right.model && left.reasoningEffort === right.reasoningEffort
}

/**
 * Render a route as a stable one-line label for audit and evidence.
 * @param route - route to render.
 * @returns the label.
 */
export function routeLabel(route: ModelRoute): string {
  return [route.provider ?? '?', route.model ?? '?', route.reasoningEffort ?? 'default'].join('/')
}

/**
 * Validate the declared routing configuration at load time.
 *
 * A partly-specified route is a deployment error: the Sidekick would otherwise
 * silently run under a different route than the one the operator wrote.
 * @param config - the parsed routing configuration.
 * @throws {TypeError} when a route names a field set that cannot be a native selection.
 */
export function assertRoutingConfig(config: FusionRoutingConfig): void {
  for (const key of ['lead', 'sidekick'] as const) {
    const route = config[key]
    if (route === undefined) continue
    const named = route.provider !== undefined || route.model !== undefined
    if (named && (route.provider === undefined || route.model === undefined)) {
      throw new TypeError(`fusion routing: ${key} must name both provider and model when either is set`)
    }
    if (route.reasoningEffort !== undefined && route.reasoningEffort.trim().length === 0) {
      throw new TypeError(`fusion routing: ${key}.reasoningEffort must be a non-empty string`)
    }
  }
}
