/**
 * Shape of the native model catalog the model menu and the settings page read.
 *
 * The browser gets it from the shipped model-catalog Remote call; this module
 * names only the fields those two surfaces render, so neither invents a model,
 * a provider or a reasoning effort.
 *
 * @module @dsh-fusion-preset/client/catalog
 */

/** One reasoning effort a model advertises. */
export interface FusionCatalogEffort {
  /** Effort id sent to the Host. */
  readonly id: string
  /** Display name from the native catalog. */
  readonly name: string
}

/** One model the native catalog lists under a provider group. */
export interface FusionCatalogModel {
  /** Provider-owned model id. */
  readonly id: string
  /** Display name from the native catalog. */
  readonly name: string
  /** Reasoning capabilities, when the model advertises any. */
  readonly reasoning?: {
    /** Legal efforts, in presentation order. */
    readonly efforts: readonly FusionCatalogEffort[]
    /** Effort the adapter uses when none is selected. */
    readonly defaultEffort?: string
  }
}

/** One provider group of the native model catalog. */
export interface FusionCatalogGroup {
  /** Provider route key. */
  readonly id: string
  /** Provider display name. */
  readonly name: string
  /** Models the provider serves in this deployment. */
  readonly models: readonly FusionCatalogModel[]
}

/** The native model catalog value both surfaces render. */
export interface FusionModelCatalogLike {
  /** Provider groups in presentation order. */
  readonly groups: readonly FusionCatalogGroup[]
}

/**
 * Find one model in the catalog.
 * @param catalog - native model catalog.
 * @param provider - provider route key.
 * @param model - model id.
 * @returns the model entry, or undefined when the deployment no longer lists it.
 */
export function catalogModelOf(catalog: FusionModelCatalogLike, provider: string | undefined, model: string | undefined): FusionCatalogModel | undefined {
  if (provider === undefined || model === undefined) return undefined
  return catalog.groups.find(group => group.id === provider)?.models.find(entry => entry.id === model)
}

/**
 * Read the provider of one model id, when the catalog lists it under exactly one.
 * @param catalog - native model catalog.
 * @param model - model id.
 * @returns the provider route key, or undefined when it is ambiguous or absent.
 */
export function providerOfModel(catalog: FusionModelCatalogLike, model: string): string | undefined {
  const providers = catalog.groups.filter(group => group.models.some(entry => entry.id === model)).map(group => group.id)
  return providers.length === 1 ? providers[0] : undefined
}
/** One role's resolved catalog selection, derived from the currently staged text. */
export interface FusionCatalogSelection {
  /** Provider group the model list belongs to. */
  readonly group: FusionCatalogGroup | undefined
  /** Models the select may offer. */
  readonly models: readonly FusionCatalogModel[]
  /** The currently selected model entry, when the catalog still lists it. */
  readonly model: FusionCatalogModel | undefined
  /** Efforts the selected model advertises. */
  readonly efforts: readonly FusionCatalogEffort[]
}

/**
 * Resolve one role's catalog selection from the settings form's staged text.
 *
 * An unconfigured deployment stages an empty provider and model. The model list
 * still comes from the first provider the catalog offers, so the first model can
 * be chosen without re-selecting an already visible provider; an empty model
 * leaves the effort list empty until a model is chosen.
 * @param catalog - native model catalog.
 * @param provider - staged provider id (empty while unset).
 * @param model - staged model id (empty while unset).
 * @returns the resolved group, models, model entry and efforts.
 */
export function catalogSelectionOf(catalog: FusionModelCatalogLike, provider: string, model: string): FusionCatalogSelection {
  const group = catalog.groups.find(entry => entry.id === provider)
    ?? (provider === '' ? catalog.groups[0] : undefined)
  const models = group?.models ?? []
  const modelEntry = group === undefined || model === '' ? undefined : models.find(entry => entry.id === model)
  return {
    group,
    models,
    model: modelEntry,
    efforts: modelEntry?.reasoning?.efforts ?? [],
  }
}
