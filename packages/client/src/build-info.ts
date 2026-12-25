/**
 * Build facts the published browser bundle carries.
 *
 * The release build substitutes the constant from the bundle manifest, so the
 * About section of the settings page reports the version actually installed and
 * the DSH release range the package was published against. A source-level test
 * run has no substitution: it reports a development build instead of inventing
 * a version number that could silently drift from the package.
 *
 * @module @dsh-fusion-preset/client/build-info
 */

/** Facts the release build injects; absent in a source-level test run. */
declare const __DSH_FUSION_BUILD__: { readonly pluginVersion: string; readonly dshSupport: string } | undefined

/** Version and compatibility facts the settings page shows. */
export interface FusionBuildInfo {
  /** Installed plugin version, from the published package manifest. */
  readonly pluginVersion: string
  /** DSH release range the package declares as its peer support. */
  readonly dshSupport: string
}

/**
 * Read the build facts of the running browser bundle.
 * @returns the injected release facts, or a development marker in a source run.
 */
export function fusionBuildInfo(): FusionBuildInfo {
  // A typeof check on an unreplaced identifier is safe at run time; it is the
  // only way to read a build-time constant from a module tests import unbuilt.
  if (typeof __DSH_FUSION_BUILD__ === 'undefined') {
    return { pluginVersion: 'development build', dshSupport: 'development build' }
  }
  return { pluginVersion: __DSH_FUSION_BUILD__.pluginVersion, dshSupport: __DSH_FUSION_BUILD__.dshSupport }
}
