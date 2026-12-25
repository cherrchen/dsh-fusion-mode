/**
 * Deployment defaults and UI preferences of the Fusion service row.
 *
 * These fields are the plugin's own configuration in the profile patch, which
 * the native settings surface edits and the cordis loader keeps live: a change
 * commits into the running config references without remounting the plugin. The
 * schema marks only the user-editable fields volatile, so the native Plugins
 * page never exposes the security-relevant or internal settings
 * (`approvalBridge`, `databasePath`, test composition fields).
 *
 * A configured default is deployment-level intent for Sessions created later; it
 * is never applied to an existing Session, whose own frozen configuration stays
 * authoritative.
 *
 * @module dsh-fusion-preset/route-config
 */

import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ModelRoute } from '@dsh-fusion-preset/contracts'

/** One role's deployment default selection as the loader config carries it. */
export interface DeploymentRouteConfig {
  /** Registered provider route. */
  readonly provider?: string | Volatile<string | undefined>
  /** Provider-owned model id. */
  readonly model?: string | Volatile<string | undefined>
  /** Adapter-owned reasoning effort; omission follows the model default. */
  readonly reasoningEffort?: string | Volatile<string | undefined>
}

/** Deployment defaults of both roles; a new Fusion Lead Session inherits them. */
export interface DeploymentDefaultsConfig {
  /** Default configuration of the Lead role. */
  readonly lead?: DeploymentRouteConfig
  /** Default configuration of the Sidekick role. */
  readonly sidekick?: DeploymentRouteConfig
}

/** User-visible preferences of the Fusion UI. */
export interface FusionUiConfig {
  /** Open the Sidekick workbench on the first Sidekick of a Lead. Defaults to true. */
  readonly autoOpenSidekick?: boolean | Volatile<boolean>
}

/** Whether a value is a cordis volatile config reference. */
function isVolatileReference(value: unknown): value is { get(): unknown } {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'get') === 'function'
}

/**
 * Read one config value that the loader may hold as a live volatile reference.
 * @param value - plain value, volatile reference, or undefined.
 * @returns the current plain value, or undefined when unset.
 */
export function readConfigValue<T>(value: T | Volatile<T | undefined> | undefined): T | undefined {
  if (value === undefined) return undefined
  if (isVolatileReference(value)) {
    const current: unknown = value.get()
    return current === undefined ? undefined : current as T
  }
  return value as T
}

/** Read one non-empty configured string. */
function configured(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/**
 * Read one role's configured default route.
 * @param config - that role's config block, when the deployment declared one.
 * @returns the complete route, or undefined while a required field is unset.
 */
export function deploymentRouteOf(config: DeploymentRouteConfig | undefined): ModelRoute | undefined {
  if (config === undefined) return undefined
  const provider = configured(readConfigValue(config.provider))
  const model = configured(readConfigValue(config.model))
  if (provider === undefined || model === undefined) return undefined
  const reasoningEffort = configured(readConfigValue(config.reasoningEffort))
  return {
    provider,
    model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  }
}

/**
 * Read the deployment defaults of both roles.
 * @param config - deployment defaults config block.
 * @returns each role's configured route; an incomplete role stays undefined.
 */
export function deploymentDefaultsOf(config: DeploymentDefaultsConfig | undefined): { lead?: ModelRoute; sidekick?: ModelRoute } {
  const lead = deploymentRouteOf(config?.lead)
  const sidekick = deploymentRouteOf(config?.sidekick)
  return {
    ...lead === undefined ? {} : { lead },
    ...sidekick === undefined ? {} : { sidekick },
  }
}

/**
 * Read the first-Sidekick auto-open preference.
 * @param config - UI preference config block.
 * @returns the configured preference; true when unset.
 */
export function autoOpenSidekickOf(config: FusionUiConfig | undefined): boolean {
  return readConfigValue(config?.autoOpenSidekick) ?? true
}

/** Schema of one role's default selection; every field is user-editable. */
const deploymentRouteSchema = z.object({
  provider: z.string().volatile(),
  model: z.string().volatile(),
  reasoningEffort: z.string().volatile(),
})

/**
 * Schema of the deployment-level fields the native settings surface may edit.
 *
 * Only these leaf fields are volatile: the native form exposes exactly the
 * volatile subtree, so internal and security settings stay out of it.
 */
export const deploymentDefaultsSchema = z.object({
  lead: deploymentRouteSchema,
  sidekick: deploymentRouteSchema,
})

/** Schema of the user-visible UI preferences. */
export const fusionUiSchema = z.object({
  autoOpenSidekick: z.boolean().default(true).volatile(),
})
